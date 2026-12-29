import test from "node:test";
import assert from "node:assert/strict";
import { DEFAULT_COLOR, normalizeHex, toRgb } from "../../public/src/domain/color.js";
import { normalizeSettings, presetLabel, zonesUsingDevice } from "../../public/src/domain/rules.js";

const device = (deviceId, name, profileId = "qwer") =>
  ({ deviceId, profileId, name, bluetoothName: "Twin" });
const zone = (id, name, deviceIds = ["a"], presets = []) => ({ id, name, deviceIds, presets });
const settings = (zones, devices = [device("a", "左手")]) => ({ schemaVersion: 1, devices, zones });

test("T26: trim and preserve case, reject duplicates, regenerate a cleared name", () => {
  const input = settings([], [device("a", " Left "), device("b", "lEFT")]);
  assert.throws(() => normalizeSettings(input), /手燈名稱不可重複/);
  input.devices[1].name = "  ";
  assert.deepEqual(normalizeSettings(input).devices.map(d => d.name), ["Left", "QWER 01"]);
  assert.equal(input.devices[1].name, "  ");
});

test("automatic names fill gaps while reserving explicit names in any order", () => {
  const input = settings([], [
    device("a"), device("b", "qwer 01"), device("c", "QWER 03"),
    device("d", ""), device("e", "", "nmixx")
  ]);
  const saved = normalizeSettings(input);
  assert.deepEqual(saved.devices.map(d => d.name), ["QWER 02", "qwer 01", "QWER 03", "QWER 04", "NMIXX 01"]);
  assert.deepEqual(normalizeSettings(saved), saved);
  assert.equal(normalizeSettings(input, () => "Model X").devices[0].name, "Model X 01");
});

test("names respect user-visible character limits and zone uniqueness", () => {
  const name = "👩‍🎤".repeat(30);
  const input = settings([zone("z", "  한국語演唱會  ")], [device("a", name)]);
  assert.equal(normalizeSettings(input).zones[0].name, "한국語演唱會");
  input.devices[0].name += "x";
  assert.throws(() => normalizeSettings(input), /30/);
  assert.throws(() => normalizeSettings(settings([zone("z", name + "x")])), /30/);
  assert.throws(() => normalizeSettings(settings([zone("z", " ")])), /填寫/);
  assert.throws(() => normalizeSettings(settings([zone("x", "A"), zone("y", " a ")])), /名稱不可重複/);
});

test("one device can serve several zones with independent preset lists", () => {
  const input = settings([zone("x", "X"), zone("y", "Y")]);
  const result = normalizeSettings(input);
  assert.deepEqual(zonesUsingDevice(result.zones, "a").map(z => z.id), ["x", "y"]);
  assert.deepEqual(zonesUsingDevice(result.zones, "b"), []);
  result.zones[0].deviceIds.push("b");
  assert.deepEqual(input.zones[0].deviceIds, ["a"]);
  assert.deepEqual(normalizeSettings(settings([], [])), settings([], []));
});

test("allow empty groups but reject duplicate and dangling references", () => {
  assert.deepEqual(normalizeSettings(settings([zone("z", "Z", [])])).zones[0].deviceIds, []);
  for (const ids of [["a", "a"], ["missing"]]) {
    assert.throws(() => normalizeSettings(settings([zone("z", "Z", ids)])), /快選區/);
  }
  assert.throws(() => normalizeSettings(settings([], [device("a"), device("a")])), /手燈 ID/);
  assert.throws(() => normalizeSettings(settings([zone("x", "A"), zone("x", "B")])), /快選區 ID/);
});

test("preset names and colors may repeat, empty labels follow the current HEX", () => {
  const presets = ["1", "2", "3"].map(id => ({
    id, name: id === "1" ? " " : " 藍 ", hex: "0000ff", brightness: 50
  }));
  const input = settings([zone("z", "Z", ["a"], presets)]);
  const saved = normalizeSettings(input).zones[0].presets;
  assert.deepEqual(saved.map(presetLabel), ["#0000FF", "藍", "藍"]);
  saved[0].hex = "#112233";
  assert.equal(presetLabel(saved[0]), "#112233");
  presets[0].name = "字".repeat(21);
  assert.throws(() => normalizeSettings(input), /20/);
  presets[0].name = "字".repeat(20);
  presets[1].id = "1";
  assert.throws(() => normalizeSettings(input), /快速按鈕 ID/);
});

test("HEX requires exactly six digits and normalizes to uppercase", () => {
  assert.equal(normalizeHex(" #aB10ef "), "#AB10EF");
  for (const bad of ["", "123", "##123456", "#12345678", "12 3456", "ZZ1122", 123456]) {
    assert.throws(() => normalizeHex(bad), /HEX/);
  }
});

test("brightness scales each channel once, rounding halves up", () => {
  assert.deepEqual(DEFAULT_COLOR, { hex: "#FFFFFF", brightness: 100 });
  assert.deepEqual(toRgb("ff0103", 50), [128, 1, 2]);
  assert.deepEqual(toRgb("#FF80C0", 0), [0, 0, 0]);
  assert.deepEqual(toRgb("#FF80C0"), [255, 128, 192]);
  for (const bad of [-1, 101, 0.5, "50", null, NaN]) {
    assert.throws(() => toRgb("#FFFFFF", bad), /亮度/);
  }
});
