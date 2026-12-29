import { normalizeHex, validateBrightness } from "../domain/color.js";

const languages = ["zh-Hant", "en"];
const segmenter = typeof Intl.Segmenter === "function"
  ? new Intl.Segmenter("zh-Hant", { granularity: "grapheme" }) : null;

function localized(value, path, limit = Infinity, allowEmpty = false) {
  const result = {};
  for (const language of languages) {
    const text = value?.[language];
    if (typeof text !== "string" || (!allowEmpty && !text.trim())) {
      throw new TypeError(`${path}.${language}: expected ${allowEmpty ? "text" : "nonempty text"}`);
    }
    const trimmed = text.trim();
    const length = Array.from(segmenter ? segmenter.segment(trimmed) : trimmed).length;
    if (length > limit) throw new RangeError(`${path}.${language}: maximum ${limit} characters`);
    result[language] = trimmed;
  }
  return Object.freeze(result);
}

// Validate the entire catalog before exposing an immutable, independent snapshot.
// Templates contain no device references or persistent zone/preset IDs.
export function createCatalog(templates) {
  if (!Array.isArray(templates) || !templates.length) throw new TypeError("Expected a nonempty template catalog");
  const ids = new Set();
  return Object.freeze(Array.from(templates, (template, index) => {
    const path = `templates[${index}]`;
    if (!template || typeof template.id !== "string" || !/^[a-z0-9]+(?:[-_][a-z0-9]+)*$/.test(template.id)) {
      throw new TypeError(`${path}.id: invalid template ID`);
    }
    if (ids.has(template.id)) throw new TypeError(`${path}.id: duplicate ${template.id}`);
    ids.add(template.id);
    if (!Array.isArray(template.presets) || !template.presets.length) {
      throw new TypeError(`${path}.presets: expected at least one preset`);
    }
    return Object.freeze({
      id: template.id,
      name: localized(template.name, `${path}.name`, 30),
      description: localized(template.description, `${path}.description`),
      presets: Object.freeze(Array.from(template.presets, (preset, presetIndex) => {
        const presetPath = `${path}.presets[${presetIndex}]`;
        if (!preset) throw new TypeError(`${presetPath}: expected a preset`);
        try {
          return Object.freeze({
            name: localized(preset.name, `${presetPath}.name`, 20, true),
            hex: normalizeHex(preset.hex),
            brightness: validateBrightness(preset.brightness)
          });
        } catch (cause) {
          throw new TypeError(`${presetPath}: ${cause.message}`, { cause });
        }
      }))
    });
  }));
}

const name = text => ({ "zh-Hant": text, en: text });
const preset = (label, hex) => ({ name: name(label), hex, brightness: 100 });

// Project color choices supplied in doc/req.md; not official color specifications.
export const catalog = createCatalog([
  {
    id: "qwer",
    name: name("QWER"),
    description: { "zh-Hant": "4 位成員的配色快速按鈕", en: "Color presets for 4 members" },
    presets: [
      preset("Chodan", "#FFFFFF"),
      preset("Magenta", "#FF0040"),
      preset("Hina", "#0000FF"),
      preset("Siyeon", "#00FF00")
    ]
  },
  {
    id: "nmixx",
    name: name("NMIXX"),
    description: { "zh-Hant": "6 位成員的配色快速按鈕", en: "Color presets for 6 members" },
    presets: [
      preset("Lily", "#89CFF0"),
      preset("Haewon", "#FFFFFF"),
      preset("Sullyoon", "#00008B"),
      preset("Bae", "#FFFF00"),
      preset("Jiwoo", "#FF0000"),
      preset("Kyujin", "#FF4D6A")
    ]
  }
]);
