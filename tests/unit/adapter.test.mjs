import test from "node:test";
import assert from "node:assert/strict";
import { createBluetoothAdapter, BluetoothError, writeMethod } from "../../public/src/bluetooth/adapter.js";
import { FakeBluetooth, FakeDevice } from "../fakes/bluetooth.mjs";
import { FakeClock } from "../fakes/clock.mjs";

const profile = { service: "s", characteristic: "c" };
function setup(options = {}) {
  const clock = new FakeClock();
  const bluetooth = new FakeBluetooth();
  const adapter = createBluetoothAdapter({ bluetooth, secureContext: true });
  const device = new FakeDevice(clock, { id: "a", name: "Twin", ...profile, ...options });
  return { clock, bluetooth, adapter, device };
}
const failure = (code, retryable = false) => error => {
  assert.ok(error instanceof BluetoothError);
  assert.equal(error.code, code);
  assert.equal(error.retryable, retryable);
  return true;
};

test("unsupported and insecure contexts never open a chooser", async () => {
  for (const options of [{ bluetooth: null, secureContext: true },
    { bluetooth: new FakeBluetooth(), secureContext: false }]) {
    const adapter = createBluetoothAdapter(options);
    assert.equal(adapter.supported, false);
    assert.equal(adapter.canQueryDevices, false);
    await assert.rejects(adapter.requestDevice({}), failure("unsupported"));
    await assert.rejects(adapter.getDevices(), failure("unsupported"));
    assert.deepEqual(options.bluetooth?.requests ?? [], []);
  }
});

test("selection invokes browser synchronously, passes filters, and quietly cancels", async () => {
  const { bluetooth, adapter, device } = setup();
  const options = { filters: [{ namePrefix: "Twin" }], optionalServices: ["s"] };
  bluetooth.choices.push(null, device);
  const cancelled = adapter.requestDevice(options);
  assert.equal(bluetooth.requests.length, 1); // Before any await; preserve user activation.
  assert.equal(await cancelled, null);
  assert.deepEqual(await adapter.getDevices(), []);
  assert.equal(await adapter.requestDevice(options), device);
  assert.equal(bluetooth.requests[1], options);
  assert.equal(device.gatt.connected, false);
  assert.deepEqual(device.writes, []);
});

test("T23: explicit adapter-off error is distinct from cancellation and network failure", async () => {
  const { bluetooth, adapter, device } = setup();
  const off = new DOMException("Bluetooth adapter not available.", "NotFoundError");
  bluetooth.requestDevice = async () => { throw off; };
  await assert.rejects(adapter.requestDevice({}), error => {
    failure("bluetoothOff")(error);
    assert.match(error.message, /請開啟藍牙/);
    assert.equal(error.cause, off);
    return true;
  });
  device.connectErrors.push(new DOMException("Bluetooth adapter is powered off.", "NetworkError"));
  await assert.rejects(adapter.connect(device), failure("bluetoothOff"));
  device.connectErrors.push(new DOMException("Out of range", "NetworkError"));
  await assert.rejects(adapter.connect(device), failure("connection", true));
  assert.equal(device.attempts.length, 2); // Transport never retries on its own.
});

test("availability is optional and does not preflight or block the chooser", async () => {
  const { bluetooth, adapter, device } = setup();
  assert.equal(await adapter.getAvailability(), null);
  bluetooth.getAvailability = async () => false;
  assert.equal(await adapter.getAvailability(), false);
  bluetooth.choices.push(device);
  assert.equal(await adapter.requestDevice({}), device);
  bluetooth.getAvailability = async () => true;
  assert.equal(await adapter.getAvailability(), true);
});

test("restore matches ID, not name; distinguishes unavailable query and missing authorization", async () => {
  const { bluetooth, adapter, device, clock } = setup();
  const other = new FakeDevice(clock, { id: "b", name: "Twin", ...profile });
  bluetooth.choices.push(device, other);
  await adapter.requestDevice({});
  await adapter.requestDevice({});
  assert.equal(await adapter.restore("b"), other);
  bluetooth.revoke("a");
  await assert.rejects(adapter.restore("a"), failure("notAuthorized"));
  assert.equal(bluetooth.requests.length, 2);
  const unavailable = createBluetoothAdapter({ secureContext: true,
    bluetooth: { requestDevice: () => assert.fail("must not open chooser") } });
  assert.equal(unavailable.canQueryDevices, false);
  await assert.rejects(unavailable.restore("a"), failure("lookupUnavailable"));
});

test("permission failures are preserved and never reported as cancellation or missing service", async () => {
  const { bluetooth, adapter } = setup();
  const denied = new DOMException("Denied", "SecurityError");
  bluetooth.requestDevice = () => { throw denied; };
  bluetooth.getDevices = async () => { throw denied; };
  await assert.rejects(adapter.requestDevice({}), failure("permission"));
  await assert.rejects(adapter.restore("a"), failure("permission"));
  await assert.rejects(adapter.getPrimaryService({ getPrimaryService: () => { throw denied; } }, "s"),
    failure("permission"));
});

test("T23: missing service, missing characteristic and non-writable channel have distinct prompts", async () => {
  const { adapter, device } = setup();
  const server = await adapter.connect(device);
  await assert.rejects(adapter.discover(server, { ...profile, service: "missing" }), error => {
    failure("unsupportedDevice")(error);
    assert.equal(error.message, "不支援的手燈");
    return true;
  });
  await assert.rejects(adapter.discover(server, { ...profile, characteristic: "missing" }),
    failure("uncontrollable"));
  device.properties = { read: true };
  await assert.rejects(adapter.discover(server, profile), error => {
    failure("uncontrollable")(error);
    assert.equal(error.message, "無法控制");
    return true;
  });
  assert.deepEqual(device.writes, []);
  assert.equal(device.gatt.connected, true); // Caller owns cleanup / other candidate discovery.
  adapter.disconnect(device);
  assert.equal(device.gatt.connected, false);
});

for (const [properties, mode, expected] of [
  [{ write: true }, "auto", "write"],
  [{ writeWithoutResponse: true }, "auto", "writeWithoutResponse"],
  [{ write: true, writeWithoutResponse: true }, "withResponse", "write"],
  [{ write: true, writeWithoutResponse: true }, "withoutResponse", "writeWithoutResponse"]
]) {
  test(`discovery and ${mode} write respect capabilities: ${expected}`, async () => {
    const { adapter, device } = setup({ properties });
    const channel = await adapter.discover(await adapter.connect(device), { ...profile, write: { mode } });
    assert.deepEqual(device.writes, []);
    const data = new DataView(Uint8Array.of(99, 1, 2, 99).buffer, 1, 2);
    await adapter.write(channel, data, mode);
    assert.deepEqual(device.writes[0].bytes, Uint8Array.of(1, 2));
    assert.equal(device.writes[0].mode, expected);
  });
}

test("explicit write modes cannot silently change; legacy writes are auto-only", async () => {
  const { adapter, device } = setup({ properties: { writeWithoutResponse: true } });
  const server = await adapter.connect(device);
  await assert.rejects(adapter.discover(server, { ...profile, write: { mode: "withResponse" } }),
    failure("uncontrollable"));
  const calls = [];
  const legacy = { properties: { write: true }, writeValue(data) { calls.push(data); } };
  await adapter.write(legacy, Uint8Array.of(7));
  await assert.rejects(adapter.write(legacy, Uint8Array.of(8), "withResponse"), failure("uncontrollable"));
  assert.equal(calls.length, 1);
  assert.throws(() => writeMethod(legacy, "invalid"), TypeError);
  assert.throws(() => writeMethod({ properties: { write: true } }), failure("uncontrollable"));
});

test("read returns DataView and preserves read failures without writing", async () => {
  const { adapter } = setup();
  const value = new DataView(Uint8Array.of(42).buffer);
  const channel = { properties: { read: true }, readValue: async () => value };
  assert.equal(await adapter.read(channel), value);
  await assert.rejects(adapter.read({ properties: { read: false },
    readValue: () => assert.fail("not readable") }), failure("unreadable"));
  channel.readValue = async () => { throw new DOMException("Disconnected", "NetworkError"); };
  await assert.rejects(adapter.read(channel), failure("read", true));
});

test("write errors preserve cause and never retry using another write method", async () => {
  const { adapter, device } = setup({ properties: { write: true, writeWithoutResponse: true } });
  const channel = await adapter.discover(await adapter.connect(device), profile);
  const cause = new DOMException("Busy", "NetworkError");
  device.writeErrors.push(cause);
  await assert.rejects(adapter.write(channel, Uint8Array.of(1)), error => {
    failure("write", true)(error);
    assert.equal(error.cause, cause);
    return true;
  });
  assert.equal(device.writes.length, 1);
  assert.equal(device.writes[0].mode, "write");
});

test("disconnect events are per-device, unsubscribe works, and stale channels fail", async () => {
  const { adapter, device, clock } = setup({ writeMs: 20 });
  const other = new FakeDevice(clock, { id: "b", ...profile });
  const events = [];
  const stop = adapter.onDisconnected(device, selected => events.push(selected.id));
  const channel = await adapter.discover(await adapter.connect(device), profile);
  const otherChannel = await adapter.discover(await adapter.connect(other), profile);
  const pending = assert.rejects(adapter.write(channel, Uint8Array.of(1)), failure("write", true));
  device.disconnect(); // Simulated remote disconnect.
  await adapter.write(otherChannel, Uint8Array.of(2));
  await clock.advance(20);
  await pending;
  await adapter.connect(device);
  await assert.rejects(adapter.write(channel, Uint8Array.of(3)), failure("write", true));
  stop();
  stop();
  adapter.disconnect(device);
  adapter.disconnect(device);
  assert.deepEqual(events, ["a"]);
  assert.equal(other.gatt.connected, true);
  assert.equal(other.writes.length, 1);
});
