import test from "node:test";
import assert from "node:assert/strict";
import zh from "../../public/src/i18n/zh-Hant.js";
import en from "../../public/src/i18n/en.js";
import { t } from "../../public/src/i18n/index.js";

test("English and Traditional Chinese have matching keys and parameters", () => {
  assert.deepEqual(Object.keys(en).sort(), Object.keys(zh).sort());
  const placeholders = message => (message.match(/\{\w+\}/g) ?? []).sort();
  for (const key of Object.keys(zh)) {
    assert.ok(en[key].trim() && zh[key].trim(), key);
    assert.deepEqual(placeholders(en[key]), placeholders(zh[key]), key);
  }
});

test("translated prompts preserve names containing template syntax", () => {
  assert.equal(t("deletePrompt", { name: "$& {name}" }), "刪除「$& {name}」？儲存後才會生效。");
});
