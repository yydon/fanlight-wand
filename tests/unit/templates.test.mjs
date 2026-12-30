import test from "node:test";
import assert from "node:assert/strict";
import { catalog, createCatalog } from "../../public/src/templates/catalog.js";

test("G01: launch templates preserve the specified order, bilingual names, colors and brightness", () => {
  assert.deepEqual(catalog.map(template => template.id), ["qwer", "nmixx"]);
  const expected = [
    [["Chodan", "#FFFFFF"], ["Magenta", "#FF0040"], ["Hina", "#0000FF"], ["Siyeon", "#00FF00"]],
    [["Lily", "#89CFF0"], ["Haewon", "#FFFFFF"], ["Sullyoon", "#00008B"],
      ["Bae", "#FFFF00"], ["Jiwoo", "#FF0000"], ["Kyujin", "#FF4D6A"]]
  ];
  for (const [index, template] of catalog.entries()) {
    for (const language of ["zh-Hant", "en"]) {
      assert.equal(template.name[language], template.id.toUpperCase());
      assert.ok(template.description[language].trim());
      assert.deepEqual(template.presets.map(p => [p.name[language], p.hex]), expected[index]);
    }
    assert.ok(template.presets.every(p => p.brightness === 100));
  }
});

test("G01: invalid catalogs fail as a whole, including missing translations and sparse entries", () => {
  for (const input of [null, {}, [], new Array(1)]) assert.throws(() => createCatalog(input));
  const invalid = [
    data => data.push(structuredClone(data[0])),
    data => { data[0].id = " "; },
    data => { data[0].name.en = " "; },
    data => { delete data[0].name["zh-Hant"]; },
    data => { data[0].name.en = "a".repeat(31); },
    data => { data[0].description.en = ""; },
    data => { delete data[0].description["zh-Hant"]; },
    data => { data[0].presets = []; },
    data => { data[0].presets = new Array(1); },
    data => { delete data[0].presets[0].name.en; },
    data => { data[0].presets[0].name.en = "a".repeat(21); },
    data => { data[0].presets[0].hex = "#GGGGGG"; },
    ...[-1, 101, 0.5, "100", null, NaN].map(value => data => { data[0].presets[0].brightness = value; })
  ];
  for (const mutate of invalid) {
    const data = structuredClone(catalog);
    mutate(data);
    assert.throws(() => createCatalog(data));
  }
});

test("G01: valid boundaries, empty preset names and grapheme lengths follow existing name rules", () => {
  const data = structuredClone(catalog);
  data[0].name.en = "👩‍🎤".repeat(30);
  data[0].presets[0].name.en = "👩‍🎤".repeat(20);
  data[0].presets[0].name["zh-Hant"] = "  ";
  data[0].presets[0].hex = " aabbcc ";
  data[0].presets[0].brightness = 0;
  const result = createCatalog(data);
  assert.equal(result[0].presets[0].name["zh-Hant"], "");
  assert.equal(result[0].presets[0].hex, "#AABBCC");
  assert.equal(result[0].presets[0].brightness, 0);
  data[0].name.en += "👩‍🎤";
  assert.throws(() => createCatalog(data));
});

test("G01: catalog snapshots cannot be mutated through source data or consumers", () => {
  const data = structuredClone(catalog);
  const result = createCatalog(data);
  data[0].presets[0].hex = "#000000";
  assert.equal(result[0].presets[0].hex, "#FFFFFF");
  for (const mutate of [
    () => result.push(data[0]),
    () => { result[0].id = "other"; },
    () => { result[0].name.en = "Other"; },
    () => { result[0].description.en = "Other"; },
    () => result[0].presets.reverse(),
    () => { result[0].presets[0].hex = "#000000"; },
    () => { result[0].presets[0].name.en = "Other"; }
  ]) assert.throws(mutate, TypeError);
});
