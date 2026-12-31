import { createPreview } from "../../public/src/app/preview.js";
import test from "node:test";
import assert from "node:assert/strict";
import { createSession } from "../../public/src/app/session.js";
import { createDevices } from "../../public/src/app/devices.js";
import { createSettings } from "../../public/src/app/settings.js";
import { createSettingsRepository } from "../../public/src/storage/repository.js";
import { createRegistry } from "../../public/src/bluetooth/registry.js";
import { createBluetoothAdapter } from "../../public/src/bluetooth/adapter.js";
import { FakeBluetooth, FakeDevice } from "../fakes/bluetooth.mjs";
import { FakeClock } from "../fakes/clock.mjs";
import { FakeStorage } from "../fakes/storage.mjs";

async function setup(ids, delay = 0) {
  const clock = new FakeClock(), bluetooth = new FakeBluetooth(), registry = createRegistry();
  const adapter = createBluetoothAdapter({ bluetooth, secureContext: true });
  const repository = createSettingsRepository({ storage: new FakeStorage() });
  const settings = createSettings(repository);
  const devices = createDevices({ repository, adapter, registry, settings, clock });
  const sticks = {};
  const records = [];
  for (const id of ["a", "b", "c"]) {
    const profile = registry.getProfile(id === "b" ? "nmixx" : "qwer");
    const device = new FakeDevice(clock, { id, name: profile.name, service: profile.service,
      characteristic: profile.characteristic, connectMs: id === "a" ? delay : 0 });
    sticks[id] = device;
    bluetooth.choices.push(device);
    await bluetooth.requestDevice({});
    records.push({ deviceId: id, name: id, profileId: profile.id });
  }
  bluetooth.requests.length = 0;
  repository.save({ schemaVersion: 1, devices: records, zones: [
    { id: "z", name: "Live", deviceIds: ids, presets: [
      { id: "blue", name: "Blue", hex: "#0000ff", brightness: 100 },
      { id: "dim", name: "", hex: "#ff8000", brightness: 50 }
    ] }
  ] });
  const enter = () => createSession({ devices, settings, zone: settings.load().zones[0] });
  return { clock, bluetooth, devices, settings, enter, ...sticks };
}

test("T05: entering mid-hint finishes the home pulses once, reentry stays dark", async () => {
  const { a, enter, devices, clock } = await setup(["a"]);
  await devices.reconnect("a");
  await clock.advance(150);
  const session = enter();
  await clock.advance(1200);
  assert.deepEqual(a.writes.map(w => [w.at, ...w.bytes.slice(3, 6)]), [
    [0, 128, 128, 128], [300, 0, 0, 0], [600, 128, 128, 128], [900, 0, 0, 0]
  ]);
  session.leave();
  const next = enter();
  await clock.advance(1500);
  assert.equal(a.attempts.length, 1);
  assert.deepEqual(a.writes.slice(4).map(w => [...w.bytes.slice(3, 6)]), [[0, 0, 0]]);
  next.leave();
});

test("T15: retained and restored models get the same command, outside stick released", async () => {
  const { a, b, c, enter, devices, clock, bluetooth } = await setup(["a", "b"]);
  await devices.reconnect("a");
  await devices.reconnect("c");
  await clock.advance(1200);
  for (const device of [a, c]) {
    assert.deepEqual(device.writes.map(w => [w.at, ...w.bytes.slice(3, 6)]), [
      [0, 128, 128, 128], [300, 0, 0, 0], [600, 128, 128, 128], [900, 0, 0, 0]
    ]);
    device.writes.length = 0;
  }
  const session = enter();
  session.off();
  await clock.advance(0);
  assert.equal(c.gatt.connected, false);
  assert.equal(c.writes.length, 0);
  assert.equal(a.attempts.length, 1);
  assert.equal(b.attempts.length, 1);
  assert.equal(bluetooth.requests.length, 0);
  // Web Crypto completes independently of the simulated timer queue.
  async function sent(count) {
    for (let i = 0; i < 100 && b.writes.length < count; i++) {
      await new Promise(resolve => setTimeout(resolve, 5));
    }
    assert.equal(b.writes.length, count);
  }
  await sent(1);
  session.select("blue");
  await clock.advance(80);
  await sent(2);
  session.off();
  await clock.advance(80);
  await sent(3);
  const packets = device => device.writes.map(write => Buffer.from(write.bytes).toString("hex"));
  assert.deepEqual(packets(a), ["0100000000000000", "0100000000ff0000", "0100000000000000"]);
  assert.deepEqual(packets(b), ["ed3823c3d92e1b9d69000194db6c5244", "847f6d09abe341f384b8de8736b40833",
    "ed3823c3d92e1b9d69000194db6c5244"]);
  assert.ok(a.gatt.connected && b.gatt.connected);
  await session.leave();
  assert.ok(a.gatt.connected && b.gatt.connected);
  assert.equal(a.writes.length, 3);
  assert.equal(b.writes.length, 3);
});

test("T19: latest preselection survives edits, deleting the preset only clears its marker", async () => {
  const { enter, a, settings, clock } = await setup(["a"], 100);
  const session = enter();
  session.select("blue");
  session.select("dim");
  assert.equal(session.selectedId, "dim");
  const edit = settings.editZone("z", "presets");
  edit.value.pop();
  edit.save();
  session.update(settings.load().zones[0]);
  assert.equal(session.selectedId, null);
  assert.deepEqual(session.target, { kind: "color", hex: "#FF8000", brightness: 50 });
  await clock.advance(1300);
  assert.equal(a.writes.length, 5);
  assert.deepEqual([...a.writes.at(-1).bytes.slice(3, 6)], [128, 64, 0]);
  await session.leave();
  const next = enter();
  assert.equal(next.target.kind, "idle");
  next.off();
  await clock.advance(1500);
  assert.equal(a.writes.length, 6);
  assert.deepEqual([...a.writes.at(-1).bytes.slice(3, 6)], [0, 0, 0]);
  await next.leave();
});

test("membership edits apply only on save and unaffected sticks stay usable", async () => {
  const { enter, a, c, settings, clock } = await setup(["a"], 500);
  const session = enter();
  await clock.advance(10);
  const draft = settings.editZone("z", "deviceIds");
  draft.value.push("c");
  draft.discard();
  assert.equal(c.attempts.length, 0);
  const edit = settings.editZone("z", "deviceIds");
  edit.value.push("c");
  edit.save();
  await clock.advance(100);
  session.select("dim");
  await clock.advance(100);
  assert.deepEqual([...c.writes.at(-1).bytes.slice(3, 6)], [128, 64, 0]);
  assert.equal(a.gatt.connected, false);
  const remove = settings.editZone("z", "deviceIds");
  remove.value = ["c"];
  remove.save();
  await clock.advance(1000);
  assert.equal(a.gatt.connected, false);
  assert.equal(a.writes.length, 0);
  assert.equal(c.attempts.length, 1);
  assert.equal(c.writes.length, 2);
  await session.leave();
});

test("missing authorization never opens a chooser and manual connection applies pending off", async () => {
  const { enter, a, devices, bluetooth, clock } = await setup(["a"]);
  bluetooth.revoke("a");
  const session = enter();
  session.off();
  await clock.advance(0);
  assert.equal(devices.state("a").error.code, "notAuthorized");
  assert.equal(bluetooth.requests.length, 0);
  bluetooth.choices.push(a);
  await devices.reconnect("a", true, "z");
  await clock.advance(0);
  assert.equal(a.writes.length, 1);
  assert.deepEqual([...a.writes[0].bytes.slice(3, 6)], [0, 0, 0]);
  await session.leave();
});

test("rapid exit and reentry serialize the same device and drop the old visit", async () => {
  const { enter, a, clock } = await setup(["a"], 100);
  const old = enter();
  old.select("dim");
  await clock.advance(5);
  await old.leave();
  const current = enter();
  current.off();
  await clock.advance(300);
  assert.equal(a.gatt.connected, true);
  assert.equal(a.writes.length, 1);
  assert.deepEqual([...a.writes[0].bytes.slice(3, 6)], [0, 0, 0]);
  await current.leave();
});

const networkFailure = () => new DOMException("Out of range", "NetworkError");

test("T06: unexpected disconnect restores latest brightness without replaying the hint", async () => {
  const { enter, devices, clock, a } = await setup(["a"]);
  await devices.reconnect("a"); // Retained on entry, still monitored.
  const session = enter();
  session.select("blue");
  await clock.advance(1500);
  const count = a.writes.length;
  a.connectMs = 200;
  a.disconnect();
  assert.equal(devices.state("a").status, "connecting");
  await clock.advance(100);
  session.select("dim");
  await clock.advance(2000);
  assert.deepEqual(a.attempts, [0, 1500]);
  assert.equal(a.writes.length, count + 1);
  assert.deepEqual([...a.writes.at(-1).bytes.slice(3, 6)], [128, 64, 0]);
  await session.leave();
});

test("T13: independent countdown, four attempts, manual reset and reset after success", async () => {
  const { enter, devices, clock, a, c } = await setup(["a", "c"]);
  a.connectErrors.push(...Array.from({ length: 5 }, networkFailure));
  const session = enter();
  await clock.advance(0);
  assert.deepEqual(devices.state("a"), { status: "waiting", retry: 1, seconds: 3, due: 3000 });
  await clock.advance(1000);
  assert.equal(devices.state("a").seconds, 2);
  session.select("dim");
  await clock.advance(1000);
  assert.equal(devices.state("a").seconds, 1);
  assert.deepEqual([...c.writes.at(-1).bytes.slice(3, 6)], [128, 64, 0]);
  await clock.advance(4000);
  assert.equal(devices.state("a").retry, 3);
  await clock.advance(30000);
  assert.deepEqual(a.attempts, [0, 3000, 6000, 9000]);
  assert.equal(devices.state("a").status, "failed");
  assert.ok(devices.state("a").exhausted);
  devices.retry("a");
  devices.retry("a");
  await clock.advance(0);
  assert.equal(devices.state("a").retry, 1);
  await clock.advance(3000);
  assert.equal(devices.state("a").status, "connected");
  assert.equal(a.attempts.length, 6);
  a.connectErrors.push(networkFailure());
  a.disconnect();
  await clock.advance(0);
  assert.equal(devices.state("a").retry, 1);
  await session.leave();
});

test("T16: returning home retains connected sticks and cancels retries", async () => {
  const { enter, clock, a, c } = await setup(["a", "c"]);
  a.connectErrors.push(networkFailure());
  const session = enter();
  session.select("blue");
  await clock.advance(1400);
  const count = c.writes.length;
  assert.equal(c.writes.at(-1).bytes[5], 255);
  await session.leave();
  await clock.advance(60000);
  assert.equal(c.gatt.connected, true);
  assert.equal(c.writes.length, count);
  assert.deepEqual(a.attempts, [0]);
});

test("T16: disconnect all on home releases connections without changing settings or sending off", async () => {
  const { enter, clock, a, c, devices, settings } = await setup(["a", "c"]);
  const session = enter();
  session.select("blue");
  await clock.advance(1400);
  const saved = settings.load();
  await session.leave();
  assert.ok(a.gatt.connected && c.gatt.connected);
  const counts = [a.writes.length, c.writes.length];
  await devices.disconnectAll();
  await clock.advance(60000);
  assert.ok(!a.gatt.connected && !c.gatt.connected);
  assert.deepEqual([a.writes.length, c.writes.length], counts);
  assert.deepEqual(settings.load(), saved);
  assert.deepEqual(a.attempts, [0]);
  assert.deepEqual(c.attempts, [0]);
});

test("10 second timeout ignores late GATT success, never overlaps or replays it", async () => {
  const { enter, devices, clock, a } = await setup(["a"], 14000);
  // Simulate a browser that cannot abort an in-progress native connection.
  const disconnect = a.gatt.disconnect;
  a.gatt.disconnect = () => { if (a.gatt.connected) disconnect(); };
  const session = enter();
  await clock.advance(9999);
  assert.equal(devices.state("a").status, "connecting");
  await clock.advance(1);
  assert.equal(devices.state("a").seconds, 3);
  a.connectMs = 100;
  await clock.advance(3999);
  assert.deepEqual(a.attempts, [0]);
  await clock.advance(1);
  assert.equal(a.gatt.connected, false);
  assert.equal(a.writes.length, 0);
  assert.deepEqual(a.attempts, [0, 14000]);
  await clock.advance(100);
  assert.equal(devices.state("a").status, "connected");
  assert.equal(a.writes.length, 1);
  await session.leave();
});

test("removal and explicit disconnect suppress automatic retries", async () => {
  const { enter, clock, a, c, devices, settings } = await setup(["a", "c"]);
  a.connectErrors.push(networkFailure());
  const session = enter();
  await clock.advance(1000);
  const edit = settings.editZone("z", "deviceIds");
  edit.value = ["c"];
  edit.save();
  await clock.advance(0);
  await devices.disconnect("c");
  await clock.advance(30000);
  assert.equal(a.attempts.length, 1);
  assert.equal(c.attempts.length, 1);
  assert.equal(devices.state("a").status, "disconnected");
  assert.equal(devices.state("c").status, "disconnected");
  await session.leave();
});

test("permanent Bluetooth errors never enter timed retry or trigger a chooser", async () => {
  for (const code of ["bluetoothOff", "unsupportedDevice", "uncontrollable", "notAuthorized"]) {
    const { enter, clock, a, devices, bluetooth } = await setup(["a"]);
    if (code === "bluetoothOff") a.connectErrors.push(new DOMException("Bluetooth adapter is powered off", "NetworkError"));
    if (code === "unsupportedDevice") a.service = "other";
    if (code === "uncontrollable") a.properties = {};
    if (code === "notAuthorized") bluetooth.revoke("a");
    const session = enter();
    await clock.advance(60000);
    assert.equal(devices.state("a").error.code, code);
    assert.equal(devices.state("a").exhausted, false);
    assert.equal(a.attempts.length, code === "notAuthorized" ? 0 : 1);
    assert.equal(bluetooth.requests.length, 0);
    await session.leave();
  }
});

test("stalled authorization lookup has bounded attempts and cannot resurrect a closed visit", async () => {
  const { enter, devices, clock, a, bluetooth } = await setup(["a"]);
  const lookups = [];
  bluetooth.getDevices = () => new Promise(resolve => lookups.push({ at: clock.now(), resolve }));
  const session = enter();
  await clock.advance(49000);
  assert.deepEqual(lookups.map(item => item.at), [0, 13000, 26000, 39000]);
  assert.ok(devices.state("a").exhausted);
  await session.leave();
  for (const lookup of lookups) lookup.resolve([a]);
  await clock.advance(60000);
  assert.equal(devices.state("a").status, "disconnected");
  assert.equal(a.attempts.length, 0);
});

test("a new visit never adopts a late native connection from a cancelled retry", async () => {
  const { enter, clock, a } = await setup(["a"]);
  a.connectErrors.push(networkFailure());
  const session = enter();
  await clock.advance(1000);
  const disconnect = a.gatt.disconnect;
  a.gatt.disconnect = () => { if (a.gatt.connected) disconnect(); };
  a.connectMs = 1500;
  await clock.advance(2500);
  await session.leave();
  a.connectMs = 100;
  const next = enter();
  next.off();
  await clock.advance(2000);
  assert.deepEqual(a.attempts, [0, 3000, 4500]);
  assert.equal(a.gatt.connected, true);
  assert.equal(a.writes.length, 1);
  assert.deepEqual([...a.writes[0].bytes.slice(3, 6)], [0, 0, 0]);
  await next.leave();
});

async function failThree(session, clock, device) {
  device.writeErrors.push(networkFailure(), networkFailure(), networkFailure());
  for (let i = 0; i < 3; i++) {
    session.select("dim");
    await clock.advance(80);
  }
}

test("T21: only three consecutive failures rebuild, peers keep their own connection", async () => {
  const { enter, clock, a, c, devices } = await setup(["a", "c"]);
  const session = enter();
  session.off();
  await clock.advance(80);
  const changes = [];
  devices.subscribe(({ error }) => changes.push(error));
  a.writeErrors.push(networkFailure(), networkFailure());
  for (const id of ["blue", "dim", "blue"]) {
    session.select(id);
    await clock.advance(80);
  }
  assert.deepEqual(a.writes.slice(1).map(w => w.status), ["failed", "failed", "ok"]);
  assert.deepEqual(changes, []);
  await failThree(session, clock, a);
  assert.deepEqual(a.attempts, [0, 480]);
  assert.equal(a.writes.length, 8);
  assert.equal(a.writes.at(-1).status, "ok");
  assert.deepEqual([...a.writes.at(-1).bytes.slice(3, 6)], [128, 64, 0]);
  assert.equal(devices.state("a").status, "connected");
  assert.deepEqual(c.attempts, [0]);
  assert.equal(c.writes.length, 7);
  assert.ok(c.writes.every(w => w.status === "ok"));
  assert.ok(changes.every(error => !error));
  await session.leave();
});

test("T22: four unsuccessful writebacks stop even when every rebuild connects", async () => {
  const { enter, clock, a, devices } = await setup(["a"]);
  const session = enter();
  session.off();
  await clock.advance(80);
  a.writeErrors.push(...Array.from({ length: 4 }, networkFailure));
  await failThree(session, clock, a);
  assert.equal(devices.state("a").retry, 1);
  session.select("blue");
  await clock.advance(3000);
  assert.equal(devices.state("a").retry, 2);
  assert.deepEqual([...a.writes.at(-1).bytes.slice(3, 6)], [0, 0, 255]);
  session.off();
  await clock.advance(3000);
  assert.equal(devices.state("a").retry, 3);
  await clock.advance(60000);
  assert.deepEqual(a.attempts, [0, 240, 3240, 6240, 9240]);
  assert.equal(a.writes.length, 8);
  assert.equal(devices.state("a").status, "failed");
  assert.equal(devices.state("a").recovery, true);
  assert.equal(a.gatt.connected, false);
  devices.retry("a");
  await clock.advance(0);
  assert.equal(devices.state("a").status, "connected");
  assert.equal(a.writes.length, 9);
  assert.deepEqual([...a.writes.at(-1).bytes.slice(3, 6)], [0, 0, 0]);
  await session.leave();
});

test("rebuild errors, interrupted writes and write failures share one recovery budget", async () => {
  const { enter, clock, a, devices } = await setup(["a"]);
  const session = enter();
  session.off();
  await clock.advance(80);
  a.connectErrors.push(networkFailure());
  await failThree(session, clock, a);
  assert.equal(devices.state("a").retry, 1);
  a.writeMs = 500;
  await clock.advance(3000);
  assert.equal(devices.state("a").status, "connecting");
  a.disconnect();
  await clock.advance(0);
  assert.equal(devices.state("a").retry, 2);
  a.writeMs = 0;
  a.writeErrors.push(networkFailure());
  await clock.advance(3000);
  assert.equal(devices.state("a").retry, 3);
  a.connectErrors.push(networkFailure());
  await clock.advance(30000);
  assert.equal(devices.state("a").exhausted, true);
  assert.equal(a.attempts.length, 5);
  await session.leave();
});

test("recovery waits for a changed selection and sends no duplicate after adoption", async () => {
  const { enter, clock, a, devices } = await setup(["a"]);
  const session = enter();
  session.off();
  await clock.advance(80);
  a.connectErrors.push(networkFailure());
  await failThree(session, clock, a);
  a.writeMs = 500;
  await clock.advance(3000);
  session.select("blue");
  await clock.advance(500);
  assert.equal(devices.state("a").status, "connecting");
  await clock.advance(1000);
  assert.equal(devices.state("a").status, "connected");
  assert.deepEqual(a.writes.slice(4).map(w => [...w.bytes.slice(3, 6)]), [[128, 64, 0], [0, 0, 255]]);
  await session.leave();
});

test("leaving during recovery or removing a waiting member cancels all retries", async () => {
  for (const remove of [true, false]) {
    const { enter, clock, a, settings, devices } = await setup(["a", "c"]);
    const session = enter();
    session.off();
    await clock.advance(80);
    a.connectErrors.push(networkFailure());
    await failThree(session, clock, a);
    if (remove) {
      const edit = settings.editZone("z", "deviceIds");
      edit.value = ["c"];
      edit.save();
    } else {
      a.writeMs = 500;
      await clock.advance(3000);
      await session.leave();
    }
    const attempts = a.attempts.length;
    await clock.advance(60000);
    assert.equal(a.attempts.length, attempts);
    assert.equal(devices.state("a").status, "disconnected");
    assert.equal(a.gatt.connected, false);
    await session.leave();
  }
});

test("a writeback timeout counts once and a late result cannot change the next attempt", async () => {
  const { enter, clock, a, devices } = await setup(["a"]);
  const session = enter();
  session.off();
  await clock.advance(80);
  a.connectErrors.push(networkFailure());
  await failThree(session, clock, a);
  a.writeMs = 15000;
  await clock.advance(13000);
  assert.equal(devices.state("a").retry, 2);
  a.writeMs = 0;
  session.off();
  await clock.advance(6000);
  assert.equal(devices.state("a").status, "connected");
  assert.equal(a.attempts.length, 4);
  assert.deepEqual([...a.writes.at(-1).bytes.slice(3, 6)], [0, 0, 0]);
  assert.equal(a.writes.at(-1).status, "ok");
  await session.leave();
});

test("T20: deleting the selected preset keeps the active color through a D04 retry", async () => {
  const { enter, clock, settings, a, devices } = await setup(["a"]);
  const session = enter();
  session.select("dim");
  await clock.advance(1500);
  const before = a.writes.length;
  const edit = settings.editZone("z", "presets");
  edit.value.pop();
  assert.equal(session.selectedId, "dim");
  edit.save();
  session.update(settings.load().zones[0]);
  assert.equal(session.selectedId, null);
  assert.deepEqual(session.target, { kind: "color", hex: "#FF8000", brightness: 50 });
  await clock.advance(1000);
  assert.equal(a.writes.length, before);
  a.connectErrors.push(networkFailure());
  a.disconnect();
  await clock.advance(0);
  assert.equal(devices.state("a").status, "waiting");
  await clock.advance(5000);
  assert.equal(devices.state("a").status, "connected");
  assert.equal(a.writes.length, before + 1);
  assert.deepEqual([...a.writes.at(-1).bytes.slice(3, 6)], [128, 64, 0]);
  assert.equal(session.selectedId, null);
  await session.leave();
});

test("T14: resume repairs only silent GATT loss and keeps the original visit", async () => {
  const { enter, devices, clock, a, c } = await setup(["a", "c"]);
  const session = enter();
  session.select("dim");
  await clock.advance(1500);
  const before = a.writes.length;
  devices.suspend();
  assert.ok(a.gatt.connected && c.gatt.connected);
  a.gatt.connected = false; // No gattserverdisconnected event during sleep.
  await clock.advance(60000);
  devices.resume();
  devices.resume();
  await clock.advance(2000);
  assert.equal(c.attempts.length, 1);
  assert.equal(c.writes.length, before);
  assert.equal(a.attempts.length, 2);
  assert.equal(a.writes.length, before + 1);
  assert.deepEqual([...a.writes.at(-1).bytes.slice(3, 6)], [128, 64, 0]);
  assert.equal(session.selectedId, "dim");
  await session.leave();
});

test("T14: background disconnect defers retry, no restart for explicit disconnect or lost permission", async () => {
  const { enter, devices, clock, bluetooth, a, b, c } = await setup(["a", "b", "c"]);
  bluetooth.revoke("b");
  const session = enter();
  session.off();
  await clock.advance(100);
  await devices.disconnect("c");
  devices.suspend();
  a.disconnect();
  bluetooth.choices.push(b);
  await bluetooth.requestDevice({});
  await clock.advance(15000);
  assert.equal(a.attempts.length, 1);
  devices.resume();
  devices.resume();
  await clock.advance(100);
  assert.equal(a.attempts.length, 2);
  assert.equal(c.attempts.length, 1);
  assert.equal(b.attempts.length, 0);
  assert.equal(devices.state("b").error.code, "notAuthorized");
  await session.leave();
});

test("T14: countdown keeps its deadline, skips missed ticks and respects exhausted budget", async () => {
  const { enter, devices, clock, a } = await setup(["a"]);
  a.connectErrors.push(...Array.from({ length: 4 }, networkFailure));
  const session = enter();
  await clock.advance(500);
  devices.suspend();
  await clock.advance(1700);
  devices.resume();
  assert.deepEqual(devices.state("a"), { status: "waiting", retry: 1, seconds: 1, due: 3000 });
  await clock.advance(800);
  assert.equal(devices.state("a").retry, 2);
  devices.suspend();
  await clock.advance(60000);
  assert.deepEqual(a.attempts, [0, 3000]);
  devices.resume();
  devices.resume();
  await clock.advance(0);
  assert.equal(devices.state("a").retry, 3);
  await clock.advance(3000);
  assert.ok(devices.state("a").exhausted);
  devices.suspend();
  devices.resume();
  await clock.advance(30000);
  assert.deepEqual(a.attempts, [0, 3000, 63000, 66000]);
  await session.leave();
});

test("T14: a pending connection keeps its original timeout across background transitions", async () => {
  const { enter, devices, clock, a } = await setup(["a"], 15000);
  const session = enter();
  await clock.advance(500);
  devices.suspend();
  await clock.advance(11000);
  devices.resume();
  assert.equal(devices.state("a").due, 13000);
  assert.equal(devices.state("a").seconds, 2);
  a.connectMs = 0;
  await clock.advance(1500);
  devices.resume();
  await clock.advance(2200);
  assert.deepEqual(a.attempts, [0, 15000]);
  assert.equal(devices.state("a").status, "connected");
  await session.leave();
});

test("T14: cancel first flash and queued previews, restore once without changing the draft", async () => {
  const { enter, devices, clock, a, settings } = await setup(["a"]);
  const session = enter();
  session.select("blue");
  await clock.advance(100);
  devices.suspend();
  await clock.advance(30000);
  assert.equal(a.writes.length, 1);
  devices.resume();
  devices.resume();
  await clock.advance(2000);
  assert.deepEqual(a.writes.map(w => [...w.bytes.slice(3, 6)]), [[128, 128, 128], [0, 0, 255]]);
  const draft = settings.editZone("z", "presets");
  const preview = createPreview({ devices, session, draft, ids: ["a"] });
  const p = draft.value[1];
  preview.show(p);
  await clock.advance(10);
  p.hex = "#00FF00";
  preview.show(p);
  devices.suspend();
  await clock.advance(30000);
  assert.equal(a.writes.length, 3);
  devices.resume();
  preview.commit();
  await clock.advance(500);
  assert.equal(a.writes.length, 4);
  assert.deepEqual([...a.writes.at(-1).bytes.slice(3, 6)], [0, 0, 255]);
  assert.equal(session.selectedId, "blue");
  assert.equal(p.hex, "#00FF00");
  await session.leave();
});

test("T14: write recovery keeps its shared retry budget during sleep", async () => {
  const { enter, devices, clock, a } = await setup(["a"]);
  const session = enter();
  session.off();
  await clock.advance(80);
  a.writeErrors.push(...Array.from({ length: 4 }, networkFailure));
  await failThree(session, clock, a);
  assert.equal(devices.state("a").retry, 1);
  devices.suspend();
  await clock.advance(10000);
  devices.resume();
  await clock.advance(0);
  assert.equal(devices.state("a").retry, 2);
  await clock.advance(10000);
  assert.equal(devices.state("a").recovery, true);
  assert.equal(a.attempts.length, 5);
  await session.leave();
});

test("cycle follows preset IDs across off, reorder and removal, and resets on entry", async () => {
  const { enter, settings } = await setup([]);
  const session = enter();
  const zone = settings.load().zones[0];
  session.nextPreset();
  assert.equal(session.selectedId, "blue");
  session.off();
  assert.equal(session.selectedId, null);
  session.nextPreset();
  assert.deepEqual(session.target, { kind: "color", hex: "#FF8000", brightness: 50 });
  session.select("blue");
  const [blue, dim] = zone.presets;
  const green = { ...blue, id: "green", hex: "#00FF00" };
  session.update({ ...zone, presets: [dim, blue, green] });
  session.nextPreset();
  assert.equal(session.selectedId, "green");
  session.update({ ...zone, presets: [] });
  session.nextPreset();
  assert.equal(session.selectedId, null);
  session.update(zone);
  session.nextPreset();
  assert.equal(session.selectedId, "blue");
  session.leave();
  const fresh = enter();
  fresh.nextPreset();
  assert.equal(fresh.selectedId, "blue");
  fresh.leave();
});
