import test from "node:test";
import assert from "node:assert/strict";
import { createRegistry } from "../../public/src/bluetooth/registry.js";
import { createBluetoothAdapter } from "../../public/src/bluetooth/adapter.js";
import { FakeBluetooth, FakeDevice } from "../fakes/bluetooth.mjs";
import { FakeClock } from "../fakes/clock.mjs";

for (const [id, properties, mode, frames] of [
  ["qwer", { writeWithoutResponse: true }, "writeWithoutResponse", ["0100000000ff0000", "0100000000000000"]],
  ["nmixx", { write: true }, "write", ["847f6d09abe341f384b8de8736b40833", "ed3823c3d92e1b9d69000194db6c5244"]]
]) {
  test(`${id}: registry, protocol and adapter send known packets only on explicit write`, async () => {
    const registry = createRegistry();
    const profile = registry.getProfile(id);
    const bluetooth = new FakeBluetooth();
    const adapter = createBluetoothAdapter({ bluetooth, secureContext: true });
    const device = new FakeDevice(new FakeClock(), { id, name: profile.name,
      service: profile.service, characteristic: profile.characteristic, properties });
    bluetooth.choices.push(device);
    const selected = await adapter.requestDevice(registry.requestOptions());
    assert.ok(bluetooth.requests[0].optionalServices.includes(profile.service));
    const channel = await adapter.discover(await adapter.connect(selected), profile);
    const protocol = registry.createProtocol(profile.id);
    const blue = await protocol.encodeColor([0, 0, 255]);
    assert.equal(device.writes.length, 0);
    await adapter.write(channel, blue, profile.write.mode);
    await adapter.write(channel, await protocol.encodeOff(), profile.write.mode);
    assert.deepEqual(device.writes.map(write => Buffer.from(write.bytes).toString("hex")), frames);
    assert.ok(device.writes.every(write => write.mode === mode && write.status === "ok"));
    adapter.disconnect(device);
  });
}
