import test from "node:test";
import assert from "node:assert/strict";
import { createSettings } from "../../public/src/app/settings.js";
import { createNavigation } from "../../public/src/app/navigation.js";
import { createSettingsRepository } from "../../public/src/storage/repository.js";
import { availableZoneName } from "../../public/src/domain/rules.js";
import { catalog, createCatalog } from "../../public/src/templates/catalog.js";
import { FakeStorage } from "../fakes/storage.mjs";

function setup(templates = catalog) {
  const storage = new FakeStorage();
  const repo = createSettingsRepository({ storage });
  repo.save({ schemaVersion: 1, devices: [
    { deviceId: "a", profileId: "qwer", name: "A" },
    { deviceId: "b", profileId: "nmixx", name: "B" }
  ], zones: [] });
  const settings = createSettings(repo, { templates });
  return { storage, repo, settings };
}

test("G02/T33–T34: copies get independent IDs, keep ordered colors and persist as ordinary zones", () => {
  const { settings, repo } = setup();
  const original = settings.load();
  const first = settings.newZoneFromTemplate("qwer");
  const second = settings.newZoneFromTemplate("qwer", "en");
  const ids = [first, second].flatMap(draft => [draft.value.id, ...draft.value.presets.map(p => p.id)]);
  assert.equal(new Set(ids).size, 10);
  assert.deepEqual(first.value.deviceIds, []);
  assert.deepEqual(settings.load(), original);
  assert.deepEqual(first.value.presets.map(p => [p.name, p.hex, p.brightness]),
    catalog[0].presets.map(p => [p.name["zh-Hant"], p.hex, p.brightness]));
  first.value.presets[0].hex = "#000000";
  assert.equal(second.value.presets[0].hex, "#FFFFFF");
  assert.equal(catalog[0].presets[0].hex, "#FFFFFF");
  first.value.deviceIds = ["b"]; // Template names do not restrict hardware models.
  first.save();
  second.value.name = "Another";
  second.value.deviceIds = ["a"];
  second.save();
  assert.equal(settings.load().schemaVersion, 1);
  assert.deepEqual(settings.load().zones.map(z => z.name), ["QWER", "Another"]);
  assert.equal(createSettings(repo, { templates: [] }).load().zones.length, 2);
  assert.throws(() => first.save(), /結束/);
  assert.equal(settings.load().zones.length, 2);
});

test("G02/T35: available names use the first free suffix, ASCII case folding and grapheme truncation", () => {
  const zones = ["qwer", "QWER (2)", "QWER (4)"].map(name => ({ name }));
  assert.equal(availableZoneName(" QWER ", zones), "QWER (3)");
  const long = "👩‍🎤".repeat(30);
  assert.equal(availableZoneName(long, [{ name: long }]), "👩‍🎤".repeat(26) + " (2)");
  const { settings } = setup();
  const first = settings.newZoneFromTemplate("nmixx");
  first.value.deviceIds = ["a"];
  first.save();
  assert.equal(settings.newZoneFromTemplate("nmixx").value.name, "NMIXX (2)");
});

test("G02/T35: stale names and forgotten members preserve user input and expose current choices", () => {
  const { settings } = setup();
  const draft = settings.newZoneFromTemplate("qwer");
  const other = settings.newZoneFromTemplate("qwer");
  other.value.deviceIds = ["b"];
  other.save();
  draft.value.deviceIds = ["a"];
  const before = structuredClone(draft.value);
  assert.throws(() => draft.save(), /重複/);
  assert.ok(draft.error);
  assert.deepEqual(draft.value, before);
  draft.value.name = "Mine";
  settings.forgetDevice("a");
  assert.throws(() => draft.save(), /未記憶/);
  assert.deepEqual(draft.availableDevices.map(d => d.deviceId), ["b"]);
  assert.deepEqual(draft.invalidDeviceIds, ["a"]);
  assert.deepEqual(draft.value.deviceIds, ["a"]);
  assert.deepEqual(draft.value.presets, before.presets);
  draft.value.deviceIds = ["b"];
  draft.save();
  assert.equal(draft.error, null);
  assert.deepEqual(settings.load().zones.map(z => z.name), ["QWER", "Mine"]);
});

test("G02/T36: untouched template drafts require discard confirmation and return to the preview", () => {
  const { settings } = setup();
  const prompts = [false, true];
  const nav = createNavigation({ confirmDiscard: () => prompts.shift() });
  nav.open({ type: "home" });
  const preview = { type: "template", id: "qwer" };
  nav.open(preview);
  const draft = settings.newZoneFromTemplate("qwer");
  nav.open({ type: "new" }, draft);
  assert.equal(draft.dirty, true);
  assert.equal(nav.back(), false);
  assert.equal(nav.current.draft, draft);
  assert.equal(nav.back(), true);
  assert.equal(nav.current.screen, preview);
  assert.equal(settings.load().zones.length, 0);
  assert.throws(() => draft.save(), /結束/);
});

test("G02/T36: child edits stay in the parent; storage failure preserves IDs and retries exactly once", () => {
  const { settings, storage } = setup();
  const draft = settings.newZoneFromTemplate("nmixx");
  assert.throws(() => draft.save(), /至少/);
  const child = draft.editField("presets");
  child.value.reverse();
  child.value[0].brightness = 42;
  child.save();
  assert.equal(settings.load().zones.length, 0);
  const cancelled = draft.editField("presets");
  cancelled.value.length = 0;
  cancelled.discard();
  assert.equal(draft.value.presets.length, 6);
  draft.value.deviceIds = ["a"];
  const before = structuredClone(draft.value);
  const changes = [];
  settings.onMembersChanged(change => changes.push(change));
  storage.failNext("setItem");
  assert.throws(() => draft.save(), { code: "write" });
  assert.equal(draft.error.code, "write");
  assert.equal(draft.dirty, true);
  assert.deepEqual(draft.value, before);
  assert.deepEqual(changes, []);
  draft.save();
  assert.deepEqual(settings.load().zones, [before]);
  assert.equal(changes.length, 1);
  assert.equal(draft.dirty, false);
  assert.throws(() => draft.save(), /結束/);
});

test("G02: each draft resolves localized names independently at creation", () => {
  const source = structuredClone(catalog);
  source[0].name = { "zh-Hant": "中文範本", en: "English template" };
  source[0].presets[0].name = { "zh-Hant": "白色", en: "White" };
  const { settings } = setup(createCatalog(source));
  const chinese = settings.newZoneFromTemplate("qwer");
  const before = structuredClone(chinese.value);
  const english = settings.newZoneFromTemplate("qwer", "en");
  assert.equal(english.value.name, "English template");
  assert.equal(english.value.presets[0].name, "White");
  assert.equal(chinese.value.name, "中文範本");
  assert.equal(chinese.value.presets[0].name, "白色");
  assert.deepEqual(chinese.value, before);
});

test("G02: no remembered hardware or an invalid template cannot create a draft", () => {
  const { settings } = setup();
  assert.throws(() => settings.newZoneFromTemplate("missing"), /範本/);
  assert.throws(() => settings.newZoneFromTemplate("qwer", "invalid"), /language/);
  settings.forgetDevice("a");
  settings.forgetDevice("b");
  assert.throws(() => settings.newZoneFromTemplate("qwer"), /尚未記憶/);
  assert.deepEqual(settings.load().zones, []);
});

test("G03: save-to-home keeps the full navigation stack on failure and clears template screens on success", () => {
  const { settings } = setup();
  const nav = createNavigation();
  const home = { type: "home" };
  nav.open(home);
  nav.open({ type: "templates" });
  nav.open({ type: "template", id: "qwer" });
  const draft = settings.newZoneFromTemplate("qwer");
  nav.open({ type: "new", templateId: "qwer" }, draft);
  assert.throws(() => nav.save({ toRoot: true }), /至少/);
  assert.equal(nav.current.draft, draft);
  draft.value.deviceIds = ["a"];
  nav.save({ toRoot: true });
  assert.equal(nav.current.screen, home);
  nav.back();
  assert.equal(nav.current, undefined);
  assert.equal(settings.load().zones.length, 1);
});
