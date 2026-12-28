import test from "node:test";
import assert from "node:assert/strict";
import { FakeClock } from "../fakes/clock.mjs";
import { FakeStorage } from "../fakes/storage.mjs";
import { FakeBluetooth, FakeDevice } from "../fakes/bluetooth.mjs";

function stick(clock, id, options = {}) {
  return new FakeDevice(clock, { id, name: "Twin", service: "s", characteristic: "c", ...options });
}

async function open(device) {
  const server = await device.gatt.connect();
  const service = await server.getPrimaryService("s");
  return service.getCharacteristic("c");
}

test("clock runs timers in deadline and registration order including nested promises", async () => {
  const clock = new FakeClock();
  const calls = [];
  const cancelled = clock.setTimeout(() => calls.push("cancelled"), 1);
  clock.clearTimeout(cancelled);
  clock.setTimeout(() => calls.push("last"), 20);
  clock.sleep(5).then(() => clock.setTimeout(() => calls.push(clock.now()), 5));
  clock.setTimeout(() => calls.push("first"), 10);
  await clock.advance(20);
  assert.deepEqual(calls, ["first", 10, "last"]);
  assert.equal(clock.now(), 20);
  await assert.rejects(clock.advance(-1), RangeError);
});

test("storage preserves data across read/write errors and allows retry", () => {
  const storage = new FakeStorage();
  storage.setItem("x", 1);
  storage.failNext("setItem", new DOMException("full", "QuotaExceededError"));
  assert.throws(() => storage.setItem("x", 2), { name: "QuotaExceededError" });
  storage.failNext("getItem");
  assert.throws(() => storage.getItem("x"), { name: "SecurityError" });
  assert.equal(storage.getItem("x"), "1");
  storage.setItem("x", 2);
  assert.equal(storage.getItem("x"), "2");
  storage.removeItem("x");
  assert.equal(storage.getItem("x"), null);
});

test("same-name devices have independent permissions and chooser cancellation", async () => {
  const clock = new FakeClock();
  const api = new FakeBluetooth();
  const a = stick(clock, "a"), b = stick(clock, "b");
  api.choices.push(a, null, b);
  assert.equal(await api.requestDevice({}), a);
  await assert.rejects(api.requestDevice({}), { name: "NotFoundError" });
  assert.equal(await api.requestDevice({}), b);
  api.revoke(a.id);
  assert.deepEqual((await api.getDevices()).map(d => d.id), ["b"]);
});

test("slow connect and failed writes never block the other stick", async () => {
  const clock = new FakeClock();
  const slow = stick(clock, "a", { connectMs: 10000, writeMs: 30 });
  const fast = stick(clock, "b");
  const pending = open(slow);
  const other = await open(fast);
  await clock.advance(9999);
  assert.equal(slow.gatt.connected, false);
  await clock.advance(1);
  const channel = await pending;
  slow.writeErrors.push(new Error("busy"));
  const bytes = Uint8Array.of(1, 2, 3);
  const failed = assert.rejects(channel.writeValueWithResponse(bytes), /busy/);
  bytes.fill(0);
  await other.writeValueWithResponse(bytes);
  assert.equal(slow.writes[0].status, "pending");
  assert.equal(fast.writes[0].status, "ok");
  await clock.advance(30);
  await failed;
  assert.deepEqual(slow.writes[0], {
    at: 10000, finishedAt: 10030, mode: "write", bytes: Uint8Array.of(1, 2, 3), status: "failed"
  });
  const retry = channel.writeValueWithResponse(bytes);
  await clock.advance(30);
  await retry;
  assert.equal(slow.writes[1].status, "ok");
  assert.equal(fast.writes.length, 1);
});

test("disconnect invalidates pending writes and old channels after reconnect", async () => {
  const clock = new FakeClock();
  const device = stick(clock, "a", { writeMs: 50 });
  let events = 0;
  device.addEventListener("gattserverdisconnected", () => events++);
  const old = await open(device);
  const write = () => old.writeValueWithResponse(Uint8Array.of(1));
  const failed = assert.rejects(write(), { name: "NetworkError" });
  clock.setTimeout(() => device.disconnect(), 10);
  await clock.advance(10);
  await open(device);
  await clock.advance(40);
  await failed;
  await assert.rejects(write(), { name: "NetworkError" });
  assert.equal(events, 1);
  assert.equal(device.writes[0].status, "failed");
  assert.deepEqual(device.attempts, [0, 10]);
});

test("cancelled delayed connect cannot revive a device", async () => {
  const clock = new FakeClock();
  const device = stick(clock, "a", { connectMs: 50 });
  const failed = assert.rejects(open(device), { name: "NetworkError" });
  device.gatt.disconnect();
  await clock.advance(50);
  await failed;
  assert.equal(device.gatt.connected, false);
  device.connectErrors.push(new Error("unreachable"));
  const retry = assert.rejects(open(device), /unreachable/);
  await clock.advance(50);
  await retry;
});
