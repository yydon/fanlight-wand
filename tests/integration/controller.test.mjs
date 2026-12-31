import { createPreview } from "../../public/src/app/preview.js";
import test from "node:test";
import assert from "node:assert/strict";
import { createController, createGroupLights } from "../../public/src/lighting/controller.js";
import { createConnection } from "../../public/src/bluetooth/connection.js";
import { createBluetoothAdapter } from "../../public/src/bluetooth/adapter.js";
import { createRegistry } from "../../public/src/bluetooth/registry.js";
import qwer from "../../public/src/bluetooth/profiles/qwer.js";
import { FakeBluetooth, FakeDevice } from "../fakes/bluetooth.mjs";
import { FakeClock } from "../fakes/clock.mjs";

async function stick(clock, id = "a") {
  const device = new FakeDevice(clock, { id, name: "BLS-QWER", service: qwer.service,
    characteristic: qwer.characteristic });
  const adapter = createBluetoothAdapter({ bluetooth: new FakeBluetooth(), secureContext: true });
  const connection = createConnection({ device, adapter, registry: createRegistry() });
  await connection.connect();
  const light = createController(connection, { clock });
  const frames = () => device.writes.map(({ at, bytes }) => [at, ...bytes.slice(3, 6)]);
  return { light, device, frames };
}

const white = [128, 128, 128], black = [0, 0, 0];

test("T01: identify only the requested ID and restore its scaled color after three pulses", async () => {
  const clock = new FakeClock();
  const a = await stick(clock), b = await stick(clock, "b");
  await a.light.color("#FF8000", 50);
  await clock.advance(100);
  a.light.identify();
  await clock.advance(1800);
  assert.deepEqual(a.frames(), [
    [0, 128, 64, 0], [100, ...white], [400, ...black], [700, ...white],
    [1000, ...black], [1300, ...white], [1600, ...black], [1900, 128, 64, 0]
  ]);
  assert.deepEqual(b.frames(), []);
  b.light.identify();
  await clock.advance(2000);
  assert.equal(b.frames().length, 6);
  assert.deepEqual(b.frames().at(-1), [3400, ...black]);
});

test("T05: two first-connection pulses per ID, no replay on refresh or reconnect", async () => {
  const clock = new FakeClock(), group = createGroupLights();
  const a = await stick(clock), b = await stick(clock, "b");
  const members = new Map([["a", a.light], ["b", b.light]]);
  group.reconcile(members);
  await clock.advance(150);
  group.reconcile(members);
  await clock.advance(1200);
  const expected = [[0, ...white], [300, ...black], [600, ...white], [900, ...black]];
  assert.deepEqual(a.frames(), expected);
  assert.deepEqual(b.frames(), expected);
  assert.equal(group.target.kind, "idle");
  a.device.disconnect();
  const next = await stick(clock);
  next.light.skipConnectionHint();
  members.set("a", next.light);
  group.reconcile(members);
  await clock.advance(1500);
  assert.deepEqual(next.frames(), [[1350, ...black]]);
  assert.deepEqual(b.frames(), expected);
});

test("T08: off interrupts first flash, new color cancels identification and its restore", async () => {
  const clock = new FakeClock(), group = createGroupLights();
  const a = await stick(clock);
  group.reconcile(new Map([["a", a.light]]));
  await clock.advance(100);
  group.off();
  await clock.advance(100);
  group.color("#00ff00");
  await clock.advance(100);
  a.light.identify();
  await clock.advance(120);
  group.color("#0000ff", 25);
  await clock.advance(2000);
  assert.deepEqual(a.frames(), [[0, ...white], [100, ...black], [200, 0, 255, 0],
    [300, ...white], [420, 0, 0, 64]]);
});

test("preselection survives the first hint, explicit off skips it, leave resets the visit", async () => {
  const clock = new FakeClock(), group = createGroupLights();
  const a = await stick(clock);
  const members = new Map([["a", a.light]]);
  group.color("#ff0000", 20);
  group.reconcile(members);
  await clock.advance(1200);
  assert.deepEqual(a.frames().at(-1), [1200, 51, 0, 0]);
  group.leave();
  assert.equal(group.target.kind, "idle");
  group.off();
  group.reconcile(members);
  await clock.advance(1500);
  assert.deepEqual(a.frames().slice(5), [[1280, ...black]]);
  group.leave();
  group.reconcile(members);
  await clock.advance(100);
  group.leave();
  await clock.advance(2000);
  assert.deepEqual(a.frames().slice(6), [[2700, ...black]]);
});

test("a delayed flash cannot enqueue stale steps after a new command or disconnect", async () => {
  const clock = new FakeClock(), a = await stick(clock);
  a.device.writeMs = 400;
  a.light.identify();
  await clock.advance(10);
  a.light.off();
  await clock.advance(20);
  a.light.color("#123456");
  await clock.advance(2000);
  assert.deepEqual(a.frames(), [[0, ...white], [400, 18, 52, 86]]);
  a.light.identify();
  await clock.advance(450);
  a.device.disconnect();
  await clock.advance(2000);
  assert.equal(a.frames().length, 3);
});

function editor(sticks, ids, session) {
  const devices = { light: id => sticks[id]?.light };
  const preset = { id: "p", hex: "#FF0000", brightness: 100 };
  const draft = { value: [preset] };
  const preview = createPreview({ devices, ids, session, draft });
  const show = (hex, brightness = 100) => {
    Object.assign(preset, { hex, brightness });
    preview.show(preset);
  };
  return { preview, show };
}

test("T09: restore each original target independently and turn off an unknown stick", async () => {
  const clock = new FakeClock(), a = await stick(clock), b = await stick(clock, "b");
  await a.light.color("#00FF00", 50);
  await clock.advance(100);
  const { preview, show } = editor({ a, b }, ["a", "b"]);
  show("0000ff", 25);
  await clock.advance(100);
  show("#ff8800", 50);
  await clock.advance(100);
  preview.cancel();
  await clock.advance(100);
  assert.deepEqual(a.frames().slice(1), [[100, 0, 0, 64], [200, 128, 68, 0], [300, 0, 128, 0]]);
  assert.deepEqual(b.frames(), [[100, 0, 0, 64], [200, 128, 68, 0], [300, ...black]]);
});

test("T27: preview excludes unselected sticks and invalid HEX cancels pending writes", async () => {
  const clock = new FakeClock(), a = await stick(clock), b = await stick(clock, "b");
  const { preview, show } = editor({ a, b }, ["a", "missing"]);
  assert.equal(preview.connected, 1);
  show("00ff");
  await clock.advance(100);
  assert.deepEqual(a.frames(), []);
  show("00ff00");
  await clock.advance(10);
  show("0000ff");
  show("#0");
  await clock.advance(200);
  assert.deepEqual(a.frames(), [[100, 0, 255, 0]]);
  show("#0000ff", 0);
  await clock.advance(100);
  assert.deepEqual(a.frames().at(-1), [310, ...black]);
  assert.deepEqual(b.frames(), []);
  preview.cancel();
});

test("cancel during a slow preview drops the queued color, a newer action wins per stick", async () => {
  const clock = new FakeClock(), a = await stick(clock), b = await stick(clock, "b");
  a.device.writeMs = 200;
  const { preview, show } = editor({ a, b }, ["a", "b"]);
  show("#123456");
  await clock.advance(10);
  show("#abcdef");
  b.light.color("#00ff00");
  preview.cancel();
  await clock.advance(500);
  assert.deepEqual(a.frames(), [[0, 18, 52, 86], [200, ...black]]);
  assert.deepEqual(b.frames(), [[0, 18, 52, 86], [80, 0, 255, 0]]);
});

test("a superseded preview cannot replace an explicit off on save", async () => {
  const clock = new FakeClock(), a = await stick(clock);
  const session = { keepPreview: () => assert.fail("stale preview") };
  const { preview, show } = editor({ a }, ["a"], session);
  show("#0000ff");
  await clock.advance(100);
  a.light.off();
  preview.commit();
  await clock.advance(200);
  assert.equal(a.light.target.kind, "off");
  assert.deepEqual(a.frames(), [[0, 0, 0, 255], [100, ...black]]);
});
