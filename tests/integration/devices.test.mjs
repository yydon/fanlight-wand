import test from "node:test";
import assert from "node:assert/strict";
import { createSettings } from "../../public/src/app/settings.js";
import { createDevices } from "../../public/src/app/devices.js";
import { createSettingsRepository, SETTINGS_KEY } from "../../public/src/storage/repository.js";
import { createRegistry } from "../../public/src/bluetooth/registry.js";
import { createBluetoothAdapter } from "../../public/src/bluetooth/adapter.js";
import qwer from "../../public/src/bluetooth/profiles/qwer.js";
import { FakeBluetooth, FakeDevice } from "../fakes/bluetooth.mjs";
import { FakeClock } from "../fakes/clock.mjs";
import { FakeStorage } from "../fakes/storage.mjs";

const alternate = { ...qwer, id: "alternate", name: "Alternate", protocolId: "alternate" };
function setup(ambiguous = false) {
  const clock = new FakeClock(), storage = new FakeStorage(), bluetooth = new FakeBluetooth();
  const protocols = ambiguous ? [
    { id: "rgb8", create: () => ({ async encodeColor(rgb) { return Uint8Array.of(1, ...rgb); } }) },
    { id: "alternate", create: () => ({ async encodeColor(rgb) { return Uint8Array.of(2, ...rgb); } }) }
  ] : undefined;
  const registry = createRegistry({ profiles: ambiguous ? [qwer, alternate] : undefined, protocols });
  const repository = createSettingsRepository({ storage, profileName: id => registry.getProfile(id)?.name ?? id });
  const adapter = createBluetoothAdapter({ bluetooth, secureContext: true });
  const settings = createSettings(repository);
  const manager = createDevices({ repository, adapter, registry, settings });
  const device = new FakeDevice(clock, { id: "a", name: "BLS-QWER", service: qwer.service, characteristic: qwer.characteristic });
  async function add() { bluetooth.choices.push(device); return manager.add(); }
  function seed() {
    repository.save({ schemaVersion: 1,
      devices: [{ deviceId: "a", profileId: "qwer", name: "Original", bluetoothName: "BLS-QWER" }],
      zones: ["First", "Second"].map((name, index) => ({ id: String(index), name, deviceIds: ["a"], presets: [] })) });
  }
  return { clock, storage, bluetooth, repository, adapter, manager, device, add, seed, settings };
}

test("new device is not persisted before save; cancellation closes its connection without sending off", async () => {
  const { add, manager, repository, device } = setup();
  const draft = await add();
  assert.equal(draft.value.profileId, "qwer");
  assert.equal(draft.canSave, true);
  assert.equal(repository.load().devices.length, 0);
  assert.equal(manager.state("a").status, "disconnected");
  assert.equal(device.writes.length, 0);
  await draft.discard();
  assert.equal(device.gatt.connected, false);
  assert.equal(repository.load().devices.length, 0);
  assert.equal(manager.busy, false);
});

test("save assigns a model-based name and adding the same ID never duplicates or renames it", async () => {
  const { add, manager, repository, device } = setup();
  (await add()).save();
  assert.equal(repository.load().devices[0].name, "QWER 01");
  assert.equal(manager.state("a").status, "connected");
  const reused = await add();
  assert.equal(reused.reused, true);
  assert.equal(repository.load().devices.length, 1);
  assert.equal(device.attempts.length, 1);
  await manager.disconnectAll();
});

test("chooser cancellation does not change saved data or disconnect a current device", async () => {
  const { add, manager, repository, bluetooth, device } = setup();
  (await add()).save();
  const before = repository.load();
  bluetooth.choices.push(null);
  assert.equal(await manager.add(), null);
  assert.deepEqual(repository.load(), before);
  assert.equal(device.gatt.connected, true);
  await manager.disconnectAll();
});

test("T28: ambiguous devices send only the selected protocol on explicit test and require confirmation", async () => {
  const { add, repository, device, manager } = setup(true);
  const draft = await add();
  assert.equal(draft.needsConfirmation, true);
  assert.equal(draft.canSave, false);
  draft.select("alternate");
  assert.equal(device.writes.length, 0);
  assert.throws(() => draft.save(), /確認/);
  await draft.test("#123456");
  assert.deepEqual(device.writes.map(w => [...w.bytes]), [[2, 18, 52, 86]]);
  assert.equal(draft.canSave, false);
  draft.value.confirmed = true;
  assert.equal(draft.canSave, true);
  draft.select("qwer");
  assert.equal(draft.canSave, false);
  assert.equal(device.writes.length, 1);
  await draft.test("#0000FF");
  draft.value.confirmed = true;
  draft.save();
  assert.equal(repository.load().devices[0].profileId, "qwer");
  assert.deepEqual([...device.writes[1].bytes], [1, 0, 0, 255]);
  await manager.disconnectAll();
  assert.equal((await manager.reconnect("a")).reused, true);
  assert.equal(manager.state("a").profileId, "qwer");
  assert.deepEqual([...device.writes[2].bytes], [1, 128, 128, 128]);
  await manager.disconnectAll();
});

test("T29: correction cancellation restores the original model and connection across two zones", async () => {
  const { seed, add, manager, repository, device } = setup(true);
  seed();
  await add();
  const before = repository.load();
  const draft = await manager.correct("a");
  assert.equal(draft.candidates.length, 2); // Even a valid remembered model can be corrected.
  assert.deepEqual([...device.writes[0].bytes], [1, 128, 128, 128]);
  draft.select("alternate");
  await draft.test("#FF0000");
  draft.value.confirmed = true;
  await draft.discard();
  assert.deepEqual(repository.load(), before);
  assert.equal(manager.state("a").status, "connected");
  assert.equal(manager.state("a").profileId, "qwer");
  assert.equal(device.writes.length, 2);
  await manager.disconnectAll();
});

test("T29: failed correction save preserves original data and tested draft; retry updates only global model", async () => {
  const { seed, add, manager, repository, storage } = setup(true);
  seed();
  await add();
  const before = repository.load();
  const draft = await manager.correct("a");
  draft.select("alternate");
  await draft.test("#00FF00");
  draft.value.confirmed = true;
  draft.value.name = "Must not replace the global name";
  storage.failNext("setItem", new DOMException("Full", "QuotaExceededError"));
  assert.throws(() => draft.save(), { code: "write" });
  assert.deepEqual(repository.load(), before);
  assert.equal(draft.canSave, true);
  assert.notEqual(manager.state("a").profileId, "alternate");
  draft.save();
  const after = repository.load();
  assert.equal(after.devices[0].profileId, "alternate");
  assert.equal(after.devices[0].name, "Original");
  assert.deepEqual(after.zones, before.zones);
  assert.equal(manager.state("a").profileId, "alternate");
  await manager.disconnectAll();
});

test("T03: forget removes shared memberships while preserving groups and other sticks", async () => {
  const { seed, manager, repository } = setup();
  seed();
  const data = repository.load();
  data.devices.push({ deviceId: "b", profileId: "qwer", name: "Other" });
  data.zones[1].deviceIds.push("b");
  const expected = repository.save(data);
  expected.devices.shift();
  for (const zone of expected.zones) zone.deviceIds.shift();
  await manager.forget("a");
  assert.deepEqual(repository.load(), expected);
});

test("forget disconnects only after successful save; failed storage keeps the record and connection", async () => {
  const { add, manager, device, storage, repository } = setup();
  (await add()).save();
  storage.failNext("setItem");
  await assert.rejects(manager.forget("a"), { code: "write" });
  assert.equal(device.gatt.connected, true);
  assert.equal(repository.load().devices.length, 1);
  await manager.forget("a");
  assert.equal(device.gatt.connected, false);
  assert.equal(repository.load().devices.length, 0);
  assert.deepEqual(device.writes.map(w => [...w.bytes.slice(3, 6)]), [[128, 128, 128]]);
});

test("rename is global, cancellation is inert, duplicate names fail, and blank regenerates a name", async () => {
  const { seed, manager, repository } = setup();
  seed();
  const cancelled = manager.rename("a");
  cancelled.value = "Cancelled";
  cancelled.discard();
  assert.equal(repository.load().devices[0].name, "Original");
  const data = repository.load();
  data.devices.push({ deviceId: "b", profileId: "qwer", name: "Other" });
  repository.save(data);
  const draft = manager.rename("a");
  draft.value = "other";
  assert.throws(() => draft.save(), /不可重複/);
  draft.value = "Renamed";
  draft.save();
  assert.equal(repository.load().devices[0].name, "Renamed");
  assert.ok(repository.load().zones.every(z => z.deviceIds[0] === "a"));
  const blank = manager.rename("a");
  blank.value = " ";
  blank.save();
  assert.equal(repository.load().devices[0].name, "QWER 01");
});

test("manual reconnect refuses a different ID without overwriting or adding records", async () => {
  const { seed, manager, bluetooth, repository, clock } = setup();
  seed();
  const before = repository.load();
  bluetooth.choices.push(new FakeDevice(clock, { id: "other", name: "BLS-QWER",
    service: qwer.service, characteristic: qwer.characteristic }));
  await assert.rejects(manager.reconnect("a", true), /不同/);
  assert.deepEqual(repository.load(), before);
});

test("new save failure keeps draft and allows retry; concurrent deletion cannot be resurrected by correction", async () => {
  const { add, storage, repository, manager } = setup();
  const draft = await add();
  draft.value.name = "My light";
  storage.failNext("setItem");
  assert.throws(() => draft.save(), { code: "write" });
  assert.equal(draft.value.name, "My light");
  assert.equal(repository.load().devices.length, 0);
  draft.save();
  const correction = await manager.correct("a");
  correction.select("qwer");
  await correction.test("#0000FF");
  correction.value.confirmed = true;
  storage.setItem(SETTINGS_KEY, JSON.stringify({ schemaVersion: 1, devices: [], zones: [] }));
  assert.throws(() => correction.save(), /已變更/);
  await correction.discard();
  assert.equal(repository.load().devices.length, 0);
});

test("cancel during delayed candidate write prevents late confirmation and disconnects the test device", async () => {
  const { add, device, clock, manager, repository } = setup(true);
  const draft = await add();
  draft.select("qwer");
  device.writeMs = 50;
  const testing = assert.rejects(draft.test("#0000FF"), { code: "cancelled" });
  await clock.advance(0);
  const cancelling = draft.discard();
  await clock.advance(50);
  await testing;
  await cancelling;
  assert.equal(draft.canSave, false);
  assert.equal(manager.busy, false);
  assert.equal(device.gatt.connected, false);
  assert.equal(repository.load().devices.length, 0);
});

test("page shutdown during delayed connect cancels the attempt and cannot create an editor later", async () => {
  const { add, manager, device, clock, repository } = setup();
  device.connectMs = 50;
  const opening = assert.rejects(add(), { code: "cancelled" });
  await clock.advance(0);
  const closing = manager.disconnectAll();
  await clock.advance(50);
  await opening;
  await closing;
  assert.equal(device.gatt.connected, false);
  assert.equal(manager.busy, false);
  assert.equal(repository.load().devices.length, 0);
});

test("page shutdown while chooser is open never connects a late selection", async () => {
  const { manager, adapter, device } = setup();
  let choose;
  adapter.requestDevice = () => new Promise(resolve => { choose = resolve; });
  const opening = assert.rejects(manager.add(), { code: "cancelled" });
  const closing = manager.disconnectAll();
  choose(device);
  await opening;
  await closing;
  assert.equal(device.attempts.length, 0);
  assert.equal(manager.busy, false);
});

test("T03: forget draft requires confirmation and rechecks all zones at save", async () => {
  const { manager, repository, add } = setup();
  (await add()).save();
  const draft = manager.prepareForget("a");
  assert.throws(() => draft.save(), /確認/);
  draft.confirmed = true;
  const data = repository.load();
  data.zones.push({ id: "x", name: "Live", deviceIds: ["a"], presets: [] });
  repository.save(data);
  draft.save();
  assert.deepEqual(repository.load().zones, [{ ...data.zones[0], deviceIds: [] }]);
  assert.deepEqual(repository.load().devices, []);
  await manager.disconnectAll();
});

test("T28: a new color or disconnect invalidates visual confirmation until retested", async () => {
  const { add, device } = setup(true);
  const draft = await add();
  draft.select("qwer");
  await draft.test("#0000ff");
  draft.value.confirmed = true;
  assert.equal(draft.canSave, true);
  draft.testHex = "#00ff00";
  assert.equal(draft.canSave, false);
  assert.equal(draft.tested, false);
  assert.equal(device.writes.length, 1);
  await draft.test(draft.testHex);
  draft.value.confirmed = true;
  device.gatt.disconnect();
  assert.equal(draft.tested, false);
  assert.equal(draft.canSave, false);
  await draft.test(draft.testHex);
  assert.equal(draft.value.confirmed, false);
  assert.equal(device.writes.length, 3);
  await draft.discard();
});

test("T29: cancelling a later correction restores the last confirmed model without retesting", async () => {
  const { add, manager, device } = setup(true);
  const draft = await add();
  draft.select("alternate");
  await draft.test("#00ff00");
  draft.value.confirmed = true;
  draft.save();
  const correction = await manager.correct("a");
  correction.select("qwer");
  await correction.test("#0000ff");
  await correction.discard();
  assert.equal(manager.state("a").status, "connected");
  assert.equal(manager.state("a").profileId, "alternate");
  assert.equal(device.writes.length, 2);
  await manager.disconnectAll();
});

function replacementSetup(ambiguous = false) {
  const context = setup(ambiguous);
  context.seed();
  const other = new FakeDevice(context.clock, { id: "b", name: "BLS-QWER",
    service: qwer.service, characteristic: qwer.characteristic });
  const changes = [];
  context.settings.onMembersChanged(diff => changes.push(diff));
  function pick(device = other) {
    context.bluetooth.choices.push(device);
    return context.manager.reconnect("a", true, "0");
  }
  return { ...context, other, changes, pick };
}

test("T18: cancellation and same-ID selection never edit memberships", async () => {
  const { pick, repository, device, manager, changes } = replacementSetup();
  const before = repository.load();
  assert.equal(await pick(null), null);
  assert.equal((await pick(device)).reused, true);
  assert.equal(device.gatt.connected, true);
  assert.deepEqual(repository.load(), before);
  assert.deepEqual(changes, []);
  await manager.disconnectAll();
});

test("T18: cancelling a new replacement releases only its provisional connection", async () => {
  const { pick, repository, device, other, manager } = replacementSetup();
  await pick(device);
  const before = repository.load();
  const draft = await pick();
  assert.equal(draft.replacement.zoneName, "First");
  assert.equal(draft.replacement.originalName, "Original");
  assert.equal(draft.canSave, false);
  assert.throws(() => draft.save(), /確認/);
  draft.replaceConfirmed = true;
  await draft.discard();
  assert.equal(other.gatt.connected, false);
  assert.equal(device.gatt.connected, true);
  assert.deepEqual(repository.load(), before);
  await manager.disconnectAll();
});

test("T18: retry atomically registers new device and replaces only one group", async () => {
  const { pick, device, other, repository, storage, changes, manager } = replacementSetup(true);
  await pick(device);
  const before = repository.load();
  const draft = await pick();
  draft.value.name = "Right";
  draft.replaceConfirmed = true;
  draft.select("alternate");
  assert.equal(draft.canSave, false);
  await draft.test("#ff0000");
  assert.equal(draft.canSave, false);
  draft.value.confirmed = true;
  storage.failNext("setItem");
  assert.throws(() => draft.save(), { code: "write" });
  assert.deepEqual(repository.load(), before);
  assert.equal(device.gatt.connected, true);
  assert.deepEqual(changes, []);
  assert.equal(draft.canSave, true);
  draft.save();
  const saved = repository.load();
  assert.deepEqual(saved.devices[0], before.devices[0]);
  assert.equal(saved.devices[1].name, "Right");
  assert.equal(saved.devices[1].profileId, "alternate");
  assert.deepEqual(saved.zones[1], before.zones[1]);
  assert.deepEqual(saved.zones[0].deviceIds, ["b"]);
  assert.deepEqual(changes, [[{zoneId: "0", added: ["b"], removed: ["a"]}]]);
  assert.equal(other.gatt.connected, true);
  assert.equal(device.gatt.connected, false);
  await manager.disconnectAll();
});

test("T18: reuse a remembered stick without reconnecting, renaming or changing its other groups", async () => {
  const { pick, bluetooth, manager, repository, other } = replacementSetup();
  bluetooth.choices.push(other);
  (await manager.add()).save();
  const data = repository.load();
  data.zones[1].deviceIds.push("b");
  repository.save(data);
  await (await pick()).discard();
  assert.equal(other.gatt.connected, true);
  const draft = await pick();
  draft.value.name = "ignored";
  draft.replaceConfirmed = true;
  draft.save();
  assert.equal(other.attempts.length, 1);
  assert.deepEqual(repository.load().devices, data.devices);
  assert.deepEqual(repository.load().zones[1], data.zones[1]);
  assert.deepEqual(repository.load().zones[0].deviceIds, ["b"]);
  await manager.disconnectAll();
});

test("T18: reject duplicate membership both before connect and after a concurrent edit", async () => {
  const { pick, other, repository, changes } = replacementSetup();
  const draft = await pick();
  draft.replaceConfirmed = true;
  const data = repository.load();
  data.devices.push({ deviceId: "b", name: "New", profileId: "qwer" });
  data.zones[0].deviceIds.push("b");
  const saved = repository.save(data);
  assert.throws(() => draft.save(), /已在/);
  await draft.discard();
  await assert.rejects(pick(), /已在/);
  assert.equal(other.attempts.length, 1);
  assert.deepEqual(repository.load(), saved);
  assert.deepEqual(changes, []);
});

test("T18: an unsupported replacement is disconnected, original data stays intact", async () => {
  const { pick, other, repository } = replacementSetup();
  const before = repository.load();
  other.service = "unsupported";
  await assert.rejects(pick(), { code: "unsupportedDevice" });
  assert.equal(other.gatt.connected, false);
  assert.deepEqual(repository.load(), before);
});

test("Unnamed KBX5 waits for an explicit test, then initializes once per connection and dims normalized RGB", async () => {
  const { manager, bluetooth, clock, repository } = setup();
  const uuid = "00000000-0000-1000-8000-00805f9b34fb";
  const stick = new FakeDevice(clock, { id: "king", name: null, service: uuid, characteristic: uuid });
  const frames = () => stick.writes.map(w => Buffer.from(w.bytes).toString("hex"));
  bluetooth.choices.push(stick);
  const draft = await manager.add();
  assert.deepEqual(draft.candidates.map(p => p.id), ["kbx5", "nmixx"]);
  draft.select("kbx5");
  assert.deepEqual(frames(), []);
  await draft.test("#ff0000");
  assert.deepEqual(frames(), ["41000000000000000000", "00ff0000000000000000"]);
  draft.value.confirmed = true;
  draft.save();
  assert.equal(repository.load().devices[0].profileId, "kbx5");
  await manager.disconnectAll();
  await manager.reconnect("king");
  assert.equal(manager.state("king").profileId, "kbx5");
  const light = manager.light("king");
  await light.color("#ffffff", 100);
  await light.color("#ffffff", 50);
  await light.off();
  assert.deepEqual(frames().slice(2), [
    "41000000000000000000", "002b2b2b000000000000", "00555555000000000000", "002b2b2b000000000000", "00000000000000000000"
  ]);
  await manager.disconnectAll();
});

test("NMIXX and KBX5 prefixes pick the correct protocol on the shared service without a color test", async () => {
  const uuid = "00000000-0000-1000-8000-00805f9b34fb";
  for (const [name, id] of [["KBX5-01", "kbx5"], ["NMIXX Light Stick", "nmixx"]]) {
    const { manager, bluetooth, clock, repository } = setup();
    const stick = new FakeDevice(clock, { id, name, service: uuid, characteristic: uuid });
    bluetooth.choices.push(stick);
    const draft = await manager.add();
    assert.equal(draft.needsConfirmation, false);
    assert.equal(draft.value.profileId, id);
    assert.deepEqual(stick.writes.map(w => w.bytes[0]), id === "kbx5" ? [0x41] : []);
    draft.save();
    assert.equal(repository.load().devices[0].profileId, id);
    await manager.disconnectAll();
  }
});
