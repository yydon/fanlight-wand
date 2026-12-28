import test from "node:test";
import assert from "node:assert/strict";
import { createSettings } from "../../public/src/app/settings.js";
import { createNavigation } from "../../public/src/app/navigation.js";
import { createSettingsRepository } from "../../public/src/storage/repository.js";
import { FakeStorage } from "../fakes/storage.mjs";

const pink = { id: "p", name: "粉", hex: "ff80c0", brightness: 50 };

function setup() {
  const storage = new FakeStorage();
  const repo = createSettingsRepository({ storage });
  const original = repo.save({
    schemaVersion: 1,
    devices: ["a", "b"].map(deviceId => ({ deviceId, profileId: "qwer", name: deviceId })),
    zones: ["x", "y"].map(id => ({ id, name: id, deviceIds: ["a"], presets: [] }))
  });
  const settings = createSettings(repo);
  const changes = [];
  const stop = settings.onMembersChanged(diff => changes.push({ diff, stored: repo.load() }));
  const prompts = [], cancelled = [], screens = [];
  const nav = createNavigation({
    confirmDiscard: () => prompts.shift() ?? assert.fail("unexpected prompt"),
    cancelPreview: draft => cancelled.push(draft),
    render: page => screens.push(page?.screen)
  });
  nav.open("home");
  return { storage, original, settings, changes, stop, prompts, cancelled, screens, nav };
}

test("T10: child save edits only the new zone draft; declining discard preserves the screen", () => {
  const { settings, nav, original, prompts, changes, cancelled, screens } = setup();
  const zone = settings.newZone("z");
  nav.open("new", zone);
  const presets = zone.editField("presets");
  nav.open("colors", presets);
  presets.value.push(pink);
  nav.save();
  assert.equal(zone.value.presets[0].hex, "#FF80C0");
  assert.deepEqual(settings.load(), original);
  prompts.push(false, true);
  assert.equal(nav.back(), false);
  assert.equal(nav.current.draft, zone);
  assert.deepEqual(cancelled, []);
  assert.equal(nav.cancel(), true);
  assert.deepEqual(cancelled, [zone]);
  assert.deepEqual(screens, ["home", "new", "colors", "new", "home"]);
  assert.deepEqual(settings.load(), original);
  assert.deepEqual(changes, []);
  assert.throws(() => zone.save(), /結束/);
});

test("outer save validates all fields and publishes new members once", () => {
  const { nav, settings, changes } = setup();
  const zone = settings.newZone("z");
  nav.open("new", zone);
  zone.value.name = " ZONE ";
  assert.throws(() => nav.save(), /至少/);
  assert.equal(nav.current.draft, zone);
  const members = zone.editField("deviceIds");
  nav.open("members", members);
  members.value.push("b");
  nav.save();
  assert.deepEqual(changes, []);
  const saved = nav.save();
  assert.equal(saved.zones.at(-1).name, "ZONE");
  assert.deepEqual(changes, [{ diff: [{ zoneId: "z", added: ["b"], removed: [] }], stored: saved }]);
});

test("child cancellation preserves the parent; reverting an edit needs no prompt", () => {
  const { settings, nav, prompts } = setup();
  const parent = settings.newZone("z");
  parent.value.name = "draft";
  nav.open("zone", parent);
  const child = parent.editField("presets");
  child.value.push({ ...pink, hex: "bad" });
  nav.open("colors", child);
  assert.throws(() => nav.save(), /HEX/);
  prompts.push(true);
  nav.cancel();
  assert.deepEqual(parent.value.presets, []);
  assert.equal(parent.value.name, "draft");
  parent.value.name = "";
  assert.equal(nav.back(), true);
});

test("independent edits merge only their field into the latest saved zone", () => {
  const { settings, changes } = setup();
  const name = settings.editZone("x", "name");
  const presets = settings.editZone("x", "presets");
  const members = settings.editZone("x", "deviceIds");
  members.value.push("b");
  members.save();
  name.value = "新的名稱";
  name.save();
  presets.value.push(pink);
  presets.save();
  const zone = settings.load().zones[0];
  assert.equal(zone.name, "新的名稱");
  assert.deepEqual(zone.deviceIds, ["a", "b"]);
  assert.equal(zone.presets[0].hex, "#FF80C0");
  assert.equal(changes.length, 1);
});

test("T24: validation and storage failures keep editor open without notifying members", () => {
  const { settings, storage, changes, nav, original, stop } = setup();
  const members = settings.editZone("x", "deviceIds");
  nav.open("members", members);
  members.value = [];
  assert.throws(() => nav.save(), /至少/);
  members.value = ["b"];
  storage.failNext("setItem");
  assert.throws(() => nav.save(), { code: "write" });
  assert.equal(nav.current.draft, members);
  assert.equal(members.dirty, true);
  assert.deepEqual(settings.load(), original);
  assert.deepEqual(changes, []);
  const saved = nav.save();
  assert.deepEqual(changes, [{ diff: [{ zoneId: "x", added: ["b"], removed: ["a"] }], stored: saved }]);
  stop();
  const reset = settings.editZone("x", "deviceIds");
  reset.value = ["a"];
  reset.save();
  assert.equal(changes.length, 1);
});

test("T17: discarding sort keeps independently saved name; deletion reports only removed members", () => {
  const { settings, nav, prompts, changes } = setup();
  const list = settings.editZoneList();
  nav.open("order", list);
  list.value.reverse();
  const name = settings.editZone("x", "name");
  nav.open("name", name);
  name.value = "first";
  nav.save();
  prompts.push(true);
  nav.back();
  assert.deepEqual(settings.load().zones.map(z => z.name), ["first", "y"]);
  const deletion = settings.editZoneList();
  deletion.value.pop();
  assert.deepEqual(changes, []);
  deletion.save();
  assert.deepEqual(changes[0].diff, [{ zoneId: "y", added: [], removed: ["a"] }]);
  assert.equal(settings.load().devices.length, 2);
});

test("leaveAll prompts once for the entire stack before cancelling previews inside out", () => {
  const { settings, nav, prompts, cancelled } = setup();
  const parent = settings.newZone("z");
  parent.value.name = "new";
  const child = parent.editField("presets");
  child.value.push(pink);
  nav.open("zone", parent);
  nav.open("colors", child);
  prompts.push(false, true);
  assert.equal(nav.leaveAll(), false);
  assert.equal(nav.current.draft, child);
  assert.deepEqual(cancelled, []);
  assert.equal(nav.leaveAll(), true);
  assert.equal(nav.current, undefined);
  assert.deepEqual(cancelled, [child, parent]);
});

test("stale editors cannot restore deleted zones or overwrite a newer list", () => {
  const { settings, changes } = setup();
  const staleOrder = settings.editZoneList();
  staleOrder.value.reverse();
  const staleName = settings.editZone("x", "name");
  staleName.value = "removed";
  const deletion = settings.editZoneList();
  deletion.value.shift();
  deletion.save();
  assert.throws(() => staleName.save(), /找不到快選區/);
  assert.throws(() => staleOrder.save(), /清單已變更/);
  assert.equal(staleName.dirty, true);
  assert.deepEqual(settings.load().zones.map(zone => zone.id), ["y"]);
  assert.equal(changes.length, 1);
});

test("member order alone is saved without triggering a reconnect", () => {
  const { settings, changes } = setup();
  const members = settings.editZone("x", "deviceIds");
  members.value.push("b");
  members.save();
  const reorder = settings.editZone("x", "deviceIds");
  reorder.value.reverse();
  reorder.save();
  assert.deepEqual(settings.load().zones[0].deviceIds, ["b", "a"]);
  assert.equal(changes.length, 1);
});

test("T02 and T04: shared device keeps separate presets and cannot be selected twice", () => {
  const { settings, changes } = setup();
  const colors = settings.editZone("x", "presets");
  colors.value.push(pink);
  colors.save();
  const members = settings.editZone("y", "deviceIds");
  members.value.push("a");
  assert.throws(() => members.save(), /不可重複/);
  const [x, y] = settings.load().zones;
  assert.equal(x.presets[0].hex, "#FF80C0");
  assert.deepEqual(y.presets, []);
  assert.deepEqual(y.deviceIds, ["a"]);
  assert.deepEqual(changes, []);
});
