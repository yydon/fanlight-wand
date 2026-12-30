import test from "node:test";
import assert from "node:assert/strict";
import { createDetector } from "../../public/src/bluetooth/detector.js";
import { createRegistry } from "../../public/src/bluetooth/registry.js";
import { createBluetoothAdapter } from "../../public/src/bluetooth/adapter.js";
import qwer from "../../public/src/bluetooth/profiles/qwer.js";
import { FakeBluetooth, FakeDevice } from "../fakes/bluetooth.mjs";
import { FakeClock } from "../fakes/clock.mjs";

async function setup({ profiles, properties, name = "BLS-QWER", service = qwer.service,
  characteristic = qwer.characteristic } = {}) {
  const device = new FakeDevice(new FakeClock(), { id: "a", name, service, characteristic, properties });
  const adapter = createBluetoothAdapter({ bluetooth: new FakeBluetooth(), secureContext: true });
  const registry = createRegistry(profiles ? { profiles } : {});
  const server = await adapter.connect(device);
  return { device, server, adapter, registry, detect: createDetector({ adapter, registry }) };
}
const twin = { ...qwer, id: "twin", name: "Twin", discovery: { namePrefixes: ["Other"], matchService: true } };

test("unique writable candidate is selected despite a nonmatching or missing name", async () => {
  for (const name of ["Unrelated", null]) {
    const context = await setup({ name });
    const result = await context.detect(context);
    assert.equal(result.status, "matched");
    assert.equal(result.reason, "unique");
    assert.equal(result.selected.profile.id, "qwer");
    assert.equal(result.selected.nameMatches, false);
    assert.deepEqual(context.device.writes, []);
  }
});

test("remembered compatible model wins over another name match without inspecting unrelated services", async () => {
  const context = await setup({ profiles: [qwer, twin], name: "Other" });
  let reads = 0;
  const original = context.adapter.getPrimaryService;
  context.adapter.getPrimaryService = (...args) => { reads++; return original(...args); };
  const result = await context.detect({ ...context, rememberedProfileId: "qwer" });
  assert.equal(result.reason, "remembered");
  assert.equal(result.selected.profile.id, "qwer");
  assert.equal(reads, 1);
  assert.deepEqual(context.device.writes, []);
});

test("a unique prefix selects a writable model independent of registration order", async () => {
  for (const profiles of [[qwer, twin], [twin, qwer]]) {
    const context = await setup({ profiles, name: "Other" });
    let serviceReads = 0, channelReads = 0;
    const getService = context.adapter.getPrimaryService, getChannel = context.adapter.getCharacteristic;
    context.adapter.getPrimaryService = (...args) => { serviceReads++; return getService(...args); };
    context.adapter.getCharacteristic = (...args) => { channelReads++; return getChannel(...args); };
    const result = await context.detect(context);
    assert.equal(result.status, "matched");
    assert.equal(result.reason, "namePrefix");
    assert.equal(result.selected.profile.id, "twin");
    assert.deepEqual(result.candidates.map(c => c.profile.id), ["twin", "qwer"]);
    assert.equal(serviceReads, 1);
    assert.equal(channelReads, 1);
    assert.deepEqual(context.device.writes, []);
  }
});

test("removed or incompatible remembered model requires confirmation even for one remaining candidate", async () => {
  const context = await setup();
  for (const rememberedProfileId of ["removed", "nmixx"]) {
    const result = await context.detect({ ...context, rememberedProfileId });
    assert.equal(result.status, "confirmation");
    assert.equal(result.reason, "staleProfile");
    assert.equal(result.selected, null);
    assert.deepEqual(result.candidates.map(c => c.profile.id), ["qwer"]);
  }
});

test("write-mode mismatch invalidates a remembered profile without silently replacing it", async () => {
  const response = { ...qwer, write: { ...qwer.write, mode: "withResponse" } };
  const context = await setup({ profiles: [response, twin], properties: { writeWithoutResponse: true } });
  const result = await context.detect({ ...context, rememberedProfileId: "qwer" });
  assert.equal(result.reason, "staleProfile");
  assert.equal(result.selected, null);
  assert.deepEqual(result.rejected, [{ profileId: "qwer", reason: "uncontrollable" }]);
  assert.deepEqual(result.candidates.map(c => c.profile.id), ["twin"]);
});

test("missing services differ from missing or non-writable control characteristics", async () => {
  for (const [options, code] of [
    [{ service: "missing" }, "unsupportedDevice"],
    [{ characteristic: "missing" }, "uncontrollable"],
    [{ properties: { read: true } }, "uncontrollable"]
  ]) {
    const context = await setup(options);
    await assert.rejects(context.detect(context), { code });
    assert.equal(context.device.writes.length, 0);
  }
});

test("permission and transient discovery failures cannot be hidden as a unique candidate", async () => {
  const context = await setup();
  const original = context.server.getPrimaryService;
  for (const [name, code] of [["SecurityError", "permission"], ["NetworkError", "operation"]]) {
    context.server.getPrimaryService = uuid => {
      if (uuid === qwer.service) return original(uuid);
      throw new DOMException("Discovery failed", name);
    };
    await assert.rejects(context.detect(context), { code });
  }
});

test("shared service still requires confirmation for missing, unknown or overlapping prefixes and manual review", async () => {
  for (const name of [null, "Unknown", "BLS-QWER"]) {
    const context = await setup({ profiles: [qwer, { ...twin, discovery: qwer.discovery }], name });
    assert.equal((await context.detect(context)).reason, "ambiguous");
  }
  const context = await setup({ profiles: [qwer, twin], name: "Other-01" });
  for (const options of [{ forceConfirmation: true }, { rememberedProfileId: "removed" }]) {
    const result = await context.detect({ ...context, ...options });
    assert.equal(result.status, "confirmation");
    assert.equal(result.selected, null);
    assert.equal(result.candidates.length, 2);
  }
});
