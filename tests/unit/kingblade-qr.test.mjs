import test from "node:test";
import assert from "node:assert/strict";
import { parseKingBladeQR } from "../../public/src/domain/kingblade-qr.js";
import { createSettings } from "../../public/src/app/settings.js";
import { createSettingsRepository } from "../../public/src/storage/repository.js";
import { FakeStorage } from "../fakes/storage.mjs";

const header = "Copyright RUIFAN:KBX5\n";
test("KBX5 parses ordered RGBW records with duplicates and an optional trailing newline", () => {
  const data = parseKingBladeQR(header + "演出 Live\r\nFF00000000\r\n0000006400\r\nff10102000\r\nff00000000\n");
  assert.equal(data.name, "演出 Live");
  assert.deepEqual(data.presets.map(p => p.hex), ["#FF0000", "#646464", "#FF3030", "#FF0000"]);
  assert.equal(parseKingBladeQR(header + "\n0000000000").name, "KING BLADE X10 V");
  assert.equal(parseKingBladeQR(header + "a\n" + "0102030000\n".repeat(30)).presets.length, 30);
});

test("reject unrelated codes, empty palettes and malformed records without partial imports", () => {
  for (const code of ["https://example.org", header + "Empty", header + "a\n123456", header + "a\n0000000000\n11111111gg",
    header + "a\n" + "0102030000\n".repeat(31)]) assert.throws(() => parseKingBladeQR(code));
});

test("QR groups are independent editable drafts with fresh IDs and unique names", () => {
  const repo = createSettingsRepository({ storage: new FakeStorage() });
  const settings = createSettings(repo);
  const data = parseKingBladeQR(header + "Live\n0000ff0000");
  assert.throws(() => settings.newZoneFromQR(data));
  repo.save({ schemaVersion: 1, devices: [{ deviceId: "a", profileId: "kbx5", name: "Stick" }], zones: [] });
  const first = settings.newZoneFromQR(data);
  assert.throws(() => first.save());
  assert.equal(settings.load().zones.length, 0);
  first.value.deviceIds.push("a");
  first.save();
  const second = settings.newZoneFromQR(data);
  assert.equal(second.value.name, "Live (2)");
  assert.notEqual(second.value.presets[0].id, first.value.presets[0].id);
  second.discard();
  assert.equal(settings.load().zones.length, 1);
});
