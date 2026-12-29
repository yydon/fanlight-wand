import test from "node:test";
import assert from "node:assert/strict";
import { createConnection } from "../../public/src/bluetooth/connection.js";
import { createRegistry } from "../../public/src/bluetooth/registry.js";
import { createBluetoothAdapter } from "../../public/src/bluetooth/adapter.js";
import qwer from "../../public/src/bluetooth/profiles/qwer.js";
import { FakeBluetooth, FakeDevice } from "../fakes/bluetooth.mjs";
import { FakeClock } from "../fakes/clock.mjs";

function deferred() {
  let resolve, reject;
  const promise = new Promise((yes, no) => { resolve = yes; reject = no; });
  return { promise, resolve, reject };
}
function setup({ profiles, protocols, rememberedProfileId, ...options } = {}) {
  const clock = new FakeClock();
  const device = new FakeDevice(clock, { id: "a", name: "BLS-QWER",
    service: qwer.service, characteristic: qwer.characteristic, ...options });
  const bluetooth = new FakeBluetooth();
  const adapter = createBluetoothAdapter({ bluetooth, secureContext: true });
  const registry = createRegistry({ profiles, protocols });
  const connection = createConnection({ device, adapter, registry, rememberedProfileId });
  return { clock, device, bluetooth, adapter, registry, connection };
}
const twin = { ...qwer, id: "twin", name: "Twin" };

test("unique model becomes connected without sending color, duplicate connect joins the same attempt", async () => {
  const { connection, device, bluetooth } = setup();
  const states = [];
  const stop = connection.subscribe(state => states.push(state.status));
  const first = connection.connect();
  assert.equal(connection.connect(), first);
  assert.equal((await first).profileId, "qwer");
  assert.equal(device.attempts.length, 1);
  assert.deepEqual(device.writes, []);
  assert.deepEqual(bluetooth.requests, []);
  assert.deepEqual(states, ["connecting", "connected"]);
  const session = connection.getSession();
  await session.channel.write(await session.protocol.encodeColor([1, 2, 3]));
  assert.deepEqual(device.writes[0].bytes, Uint8Array.of(1, 0, 0, 1, 2, 3, 0, 0));
  stop();
  await connection.disconnect();
  assert.deepEqual(states, ["connecting", "connected"]);
  assert.equal(device.writes.length, 1); // Disconnect never sends off.
  await assert.rejects(session.channel.write(Uint8Array.of(9)), { code: "cancelled" });
});

test("ambiguous or stale model blocks protocol creation and all normal control until explicit confirmation", async () => {
  for (const rememberedProfileId of [undefined, "removed"]) {
    let created = 0, initialized = 0;
    const protocols = [{ id: "rgb8", create: () => {
      created++;
      return { async encodeColor() { return Uint8Array.of(1); }, initialize() { initialized++; } };
    } }];
    const { connection, device } = setup({ profiles: [qwer, twin], protocols, rememberedProfileId });
    const state = await connection.connect();
    assert.equal(state.status, "confirmation");
    assert.equal(state.reason, rememberedProfileId ? "staleProfile" : "ambiguous");
    assert.equal(state.candidates.length, 2);
    assert.equal(created, 0);
    assert.equal(initialized, 0);
    assert.throws(() => connection.getSession(), { code: "notReady" });
    await assert.rejects(connection.confirmProfile("wrong"), { code: "invalidCandidate" });
    assert.equal(connection.getState().status, "confirmation");
    assert.deepEqual(device.writes, []);
    await connection.confirmProfile("twin");
    assert.equal(connection.getSession().profile.id, "twin");
    assert.equal(created, 1);
    assert.equal(initialized, 1);
    await connection.disconnect();
  }
});

test("saved matching model is reused; cancelling confirmation preserves the supplied record", async () => {
  const remembered = { profileId: "twin", name: "My light" };
  const known = setup({ profiles: [qwer, twin], rememberedProfileId: remembered.profileId });
  assert.equal((await known.connection.connect()).profileId, "twin");
  await known.connection.disconnect();
  const stale = setup({ rememberedProfileId: remembered.profileId });
  assert.equal((await stale.connection.connect()).reason, "staleProfile");
  await stale.connection.disconnect();
  assert.deepEqual(remembered, { profileId: "twin", name: "My light" });
  assert.equal(stale.device.gatt.connected, false);
  assert.equal(stale.device.writes.length, 0);
});

test("T30: profiles sharing a protocol retain separate required write modes", async () => {
  const profiles = [
    { ...qwer, write: { ...qwer.write, mode: "withResponse" } },
    { ...twin, write: { ...twin.write, mode: "withoutResponse" } }
  ];
  for (const [id, name, mode] of [
    ["qwer", "QWER", "write"],
    ["twin", "Twin", "writeWithoutResponse"]
  ]) {
    const { connection, device } = setup({ profiles, rememberedProfileId: id,
      properties: { write: true, writeWithoutResponse: true } });
    await connection.connect();
    const session = connection.getSession();
    assert.equal(session.profile.id, id);
    assert.equal(session.profile.name, name);
    assert.equal(session.profile.protocolId, "rgb8");
    await session.channel.write(await session.protocol.encodeColor([0, 0, 255]));
    assert.equal(device.writes[0].mode, mode);
    await connection.disconnect();
  }
});

test("missing service or writable channel disconnects and reports the classified failure", async () => {
  for (const [options, code] of [[{ service: "missing" }, "unsupportedDevice"],
    [{ properties: {} }, "uncontrollable"]]) {
    const { connection, device } = setup(options);
    await assert.rejects(connection.connect(), { code });
    assert.equal(connection.getState().status, "failed");
    assert.equal(connection.getState().error.code, code);
    assert.equal(device.gatt.connected, false);
    assert.equal(device.writes.length, 0);
  }
});

test("initializer completes before connected, disposes once, and old channels cannot write after reconnect", async () => {
  const initialized = deferred();
  let created = 0, disposed = 0;
  const protocols = [{ id: "rgb8", create: ({ channel }) => {
    created++;
    return { async encodeColor() { return Uint8Array.of(5); },
      async initialize() { await initialized.promise; await channel.write(Uint8Array.of(7)); },
      dispose() { disposed++; } };
  } }];
  const { connection, device, clock } = setup({ profiles: [qwer], protocols });
  const opening = connection.connect();
  await clock.advance(0);
  assert.equal(created, 1);
  assert.equal(connection.getState().status, "connecting");
  assert.throws(() => connection.getSession(), { code: "notReady" });
  initialized.resolve();
  await opening;
  const old = connection.getSession();
  await connection.disconnect();
  await connection.disconnect();
  assert.equal(disposed, 1);
  await connection.connect();
  assert.equal(created, 2);
  assert.notEqual(connection.getSession().protocol, old.protocol);
  await assert.rejects(old.channel.write(Uint8Array.of(8)), { code: "cancelled" });
  assert.equal(device.writes.length, 2);
  await connection.disconnect();
});

test("initializer failure releases GATT and protocol resources, allowing a manual retry", async () => {
  let fail = true, disposed = 0;
  const protocols = [{ id: "rgb8", create: () => ({ async encodeColor() {},
    initialize() { if (fail) throw new Error("Init failed"); }, dispose() { disposed++; } }) }];
  const { connection, device } = setup({ profiles: [qwer], protocols });
  await assert.rejects(connection.connect(), /Init failed/);
  assert.equal(connection.getState().status, "failed");
  assert.equal(device.gatt.connected, false);
  assert.equal(disposed, 1);
  fail = false;
  await connection.connect();
  assert.equal(connection.getState().status, "connected");
  await connection.disconnect();
  assert.equal(disposed, 2);
});

test("late successful connection is disconnected after cancellation and cannot publish connected", async () => {
  const { connection, device, clock } = setup();
  const delayed = deferred();
  device.gatt.connect = async () => {
    await delayed.promise;
    device.gatt.connected = true; // Simulate a browser that cannot abort connect.
    return device.gatt;
  };
  const opening = connection.connect();
  const cancelled = assert.rejects(opening, { code: "cancelled" });
  await clock.advance(0);
  await connection.disconnect();
  assert.equal(connection.connect(), opening); // Never overlaps the unresolved attempt.
  delayed.resolve();
  await cancelled;
  assert.equal(device.gatt.connected, false);
  assert.equal(connection.getState().status, "disconnected");
  assert.equal(device.writes.length, 0);
  await connection.connect();
  assert.equal(connection.getState().status, "connected");
  await connection.disconnect();
});

test("cancellation during initialization blocks late writes and disposes after initialization settles", async () => {
  const delayed = deferred();
  let disposed = 0;
  const protocols = [{ id: "rgb8", create: ({ channel }) => ({ async encodeColor() {},
    async initialize() { await delayed.promise; await channel.write(Uint8Array.of(1)); },
    dispose() { disposed++; } }) }];
  const { connection, device, clock } = setup({ profiles: [qwer], protocols });
  const rejected = assert.rejects(connection.connect(), { code: "cancelled" });
  await clock.advance(0);
  const closing = connection.disconnect();
  assert.equal(disposed, 0);
  delayed.resolve();
  await rejected;
  await closing;
  assert.equal(disposed, 1);
  assert.equal(connection.getState().status, "disconnected");
  assert.equal(device.writes.length, 0);
});

test("remote disconnect invalidates the session without auto-retrying; other devices continue", async () => {
  const a = setup(), b = setup({ id: "b" });
  await Promise.all([a.connection.connect(), b.connection.connect()]);
  const old = a.connection.getSession();
  a.device.disconnect();
  assert.equal(a.connection.getState().status, "disconnected");
  await assert.rejects(old.channel.write(Uint8Array.of(1)), { code: "cancelled" });
  const live = b.connection.getSession();
  await live.channel.write(await live.protocol.encodeOff());
  assert.equal(b.device.writes.length, 1);
  assert.equal(a.device.attempts.length, 1);
  await a.connection.connect();
  assert.equal(a.device.attempts.length, 2);
  await Promise.all([a.connection.disconnect(), b.connection.disconnect()]);
});

test("a synchronous subscriber can cancel connecting without starting GATT", async () => {
  const { connection, device } = setup();
  connection.subscribe(state => { if (state.status === "connecting") void connection.disconnect(); });
  await assert.rejects(connection.connect(), { code: "cancelled" });
  assert.equal(device.attempts.length, 0);
  assert.equal(connection.getState().status, "disconnected");
});

test("cancelling during discovery prevents protocol initialization and late state changes", async () => {
  const { connection, adapter, device, clock } = setup();
  const delayed = deferred();
  const getCharacteristic = adapter.getCharacteristic;
  adapter.getCharacteristic = async (...args) => {
    const channel = await getCharacteristic(...args);
    await delayed.promise;
    return channel;
  };
  const cancelled = assert.rejects(connection.connect(), { code: "cancelled" });
  await clock.advance(0);
  await connection.disconnect();
  delayed.resolve();
  await cancelled;
  assert.equal(connection.getState().status, "disconnected");
  assert.equal(device.gatt.connected, false);
  assert.equal(device.writes.length, 0);
  assert.throws(() => connection.getSession(), { code: "notReady" });
});

test("late successful transport writes cannot report success into a later session", async () => {
  const { connection, adapter } = setup();
  const delayed = deferred();
  adapter.write = () => delayed.promise;
  await connection.connect();
  const old = connection.getSession();
  const cancelled = assert.rejects(old.channel.write(Uint8Array.of(1)), { code: "cancelled" });
  await connection.disconnect();
  await connection.connect();
  const current = connection.getSession();
  delayed.resolve();
  await cancelled;
  assert.equal(connection.getSession(), current);
  await connection.disconnect();
});

test("disposal failures are reported, do not retain GATT, and permit a fresh manual connection", async () => {
  let fail = true;
  const protocols = [{ id: "rgb8", create: () => ({ async encodeColor() {},
    dispose() { if (fail) throw new Error("Dispose failed"); } }) }];
  const { connection, device } = setup({ profiles: [qwer], protocols });
  await connection.connect();
  await assert.rejects(connection.disconnect(), /Dispose failed/);
  assert.equal(device.gatt.connected, false);
  assert.equal(connection.getState().status, "disconnected");
  fail = false;
  await connection.connect();
  assert.equal(connection.getState().status, "connected");
  await connection.disconnect();
});
