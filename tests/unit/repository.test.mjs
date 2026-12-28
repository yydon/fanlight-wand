import test from "node:test";
import assert from "node:assert/strict";
import { createSettingsRepository, SETTINGS_KEY, SettingsError } from "../../public/src/storage/repository.js";
import { FakeStorage } from "../fakes/storage.mjs";

function sample() {
  return {
    schemaVersion: 1,
    devices: [
      { deviceId: "a", profileId: "qwer", bluetoothName: "BLS-QWER", name: "左手" },
      { deviceId: "b", profileId: "nmixx", bluetoothName: null, name: "右手" }
    ],
    zones: [{
      id: "concert", name: "演唱會", deviceIds: ["b", "a"],
      presets: [
        { id: "pink", name: "粉紅", hex: "#FF80C0", brightness: 50 },
        { id: "off", name: "", hex: "#FFFFFF", brightness: 0 }
      ]
    }]
  };
}

test("first launch returns fresh defaults without writing or touching A02 keys", () => {
  const storage = new FakeStorage();
  storage.setItem("fanlight-wand.a02.QWER", "device");
  const repo = createSettingsRepository({ storage });
  repo.load().devices.push({});
  assert.deepEqual(repo.load(), { schemaVersion: 1, devices: [], zones: [] });
  assert.equal(storage.length, 1);
  repo.save(sample());
  assert.equal(storage.getItem("fanlight-wand.a02.QWER"), "device");
  assert.deepEqual(JSON.parse(storage.getItem("fanlight-wand.settings")), sample());
});

test("save normalizes an isolated snapshot, retaining order and excluding runtime state", () => {
  const storage = new FakeStorage();
  const repo = createSettingsRepository({ storage });
  const draft = sample();
  draft.devices[0].channel = draft;
  draft.devices[0].name = " 左手 ";
  draft.zones[0].currentColor = "blue";
  draft.zones[0].presets[0].hex = "ff80c0";
  draft.zones[0].presets[0].selected = true;
  draft.dirty = true;
  const saved = repo.save(draft);
  assert.deepEqual(saved, sample());
  saved.zones[0].deviceIds.reverse();
  assert.deepEqual(createSettingsRepository({ storage }).load(), sample());
  assert.equal(draft.devices[0].name, " 左手 ");
});

test("missing profiles retain their ID and name without rewriting during load", () => {
  const storage = new FakeStorage();
  const existing = sample();
  existing.devices[0].profileId = "retired";
  const raw = JSON.stringify(existing, null, 2);
  storage.setItem(SETTINGS_KEY, raw);
  assert.deepEqual(createSettingsRepository({ storage }).load(), existing);
  assert.equal(storage.getItem(SETTINGS_KEY), raw);
});

test("invalid JSON, versions and dangling references block both load and overwrite", () => {
  const storage = new FakeStorage();
  const repo = createSettingsRepository({ storage });
  const broken = sample();
  broken.devices = [];
  for (const raw of ["", "{", "null", "{}", '{"schemaVersion":"1"}', JSON.stringify(broken)]) {
    storage.setItem(SETTINGS_KEY, raw);
    assert.throws(repo.load, { code: "invalid" });
    assert.throws(() => repo.save(sample()), { code: "invalid" });
    assert.equal(storage.getItem(SETTINGS_KEY), raw);
  }
  for (const schemaVersion of [0, 2]) {
    const raw = JSON.stringify({ ...sample(), schemaVersion });
    storage.setItem(SETTINGS_KEY, raw);
    assert.throws(repo.load, { code: "version" });
    assert.throws(() => repo.save(sample()), { code: "version" });
    assert.equal(storage.getItem(SETTINGS_KEY), raw);
  }
});

test("invalid candidates never replace the previous valid settings", () => {
  const storage = new FakeStorage();
  const repo = createSettingsRepository({ storage });
  repo.save(sample());
  assert.throws(() => repo.save({ ...sample(), schemaVersion: 2 }), { code: "version" });
  assert.throws(() => repo.save({ ...sample(), devices: [] }), /未記憶/);
  assert.deepEqual(repo.load(), sample());
});

test("read permission failures do not become empty settings or allow a failed preflight write", () => {
  const storage = new FakeStorage();
  const repo = createSettingsRepository({ storage });
  repo.save(sample());
  storage.failNext("getItem");
  assert.throws(repo.load, { code: "read" });
  storage.failNext("getItem");
  assert.throws(() => repo.save({ ...sample(), zones: [] }), { code: "read" });
  assert.deepEqual(repo.load(), sample());
});

test("T24: quota failure preserves original and draft, retry returns committed settings", () => {
  const storage = new FakeStorage();
  const repo = createSettingsRepository({ storage });
  const previous = repo.save(sample());
  const draft = repo.load();
  draft.zones[0].name = " 新名稱 ";
  const before = structuredClone(draft);
  const quota = new DOMException("full", "QuotaExceededError");
  storage.failNext("setItem", quota);
  assert.throws(() => repo.save(draft), error =>
    error instanceof SettingsError && error.code === "write" && error.cause === quota);
  assert.deepEqual(repo.load(), previous);
  assert.deepEqual(draft, before);
  const saved = repo.save(draft);
  assert.equal(saved.zones[0].name, "新名稱");
  assert.deepEqual(repo.load(), saved);
});

test("unnamed devices use the profile label and round-trip without a Bluetooth name", () => {
  const storage = new FakeStorage();
  const repo = createSettingsRepository({ storage, profileName: () => "Model X" });
  const draft = sample();
  draft.devices[0] = { deviceId: "a", profileId: "x" };
  const saved = repo.save(draft);
  assert.equal(saved.devices[0].name, "Model X 01");
  assert.equal(saved.devices[0].bluetoothName, null);
  assert.deepEqual(repo.load(), saved);
});
