import { t } from "../i18n/index.js";
import { normalizeHex, validateBrightness } from "./color.js";

const segmenter = typeof Intl.Segmenter === "function"
  ? new Intl.Segmenter("zh-Hant", { granularity: "grapheme" })
  : null;

function cleanName(value, label, limit) {
  if (typeof value !== "string") throw new TypeError(t("nameText", { label }));
  const name = value.trim();
  const characters = segmenter ? segmenter.segment(name) : name;
  let count = 0;
  for (const _ of characters) {
    if (++count > limit) throw new RangeError(t("length", { label, limit }));
  }
  return name;
}

function nameKey(name) {
  return name.replace(/[A-Z]/g, letter => letter.toLowerCase());
}

export function availableZoneName(name, zones) {
  const base = cleanName(name, t("group"), 30);
  if (!base) throw new Error(t("required"));
  const used = new Set(zones.map(zone => nameKey(zone.name.trim())));
  if (!used.has(nameKey(base))) return base;
  const characters = segmenter
    ? Array.from(segmenter.segment(base), item => item.segment) : Array.from(base);
  for (let index = 2; ; index++) {
    const suffix = ` (${index})`;
    const candidate = characters.slice(0, 30 - suffix.length).join("") + suffix;
    if (!used.has(nameKey(candidate))) return candidate;
  }
}

function requireId(value, label) {
  if (typeof value !== "string" || !value.trim()) throw new TypeError(t("invalidId", { label }));
}

function reserve(set, key, label) {
  if (set.has(key)) throw new Error(t("duplicate", { label }));
  set.add(key);
}

function normalizeDevices(devices, profileName) {
  const ids = new Set();
  const names = new Set();
  const result = devices.map(device => {
    requireId(device.deviceId, t("device"));
    requireId(device.profileId, t("profile"));
    reserve(ids, device.deviceId, t("deviceId"));
    if (device.bluetoothName != null && typeof device.bluetoothName !== "string") {
      throw new TypeError(t("btName"));
    }
    const name = cleanName(device.name === undefined ? "" : device.name, t("device"), 30);
    if (name) reserve(names, nameKey(name), t("deviceName"));
    return { ...device, name };
  });

  // Reserve all explicit names first, including devices later in the list.
  const next = new Map();
  for (const device of result) {
    if (device.name) continue;
    const prefix = cleanName(profileName(device.profileId), t("profile"), 30);
    if (!prefix) throw new Error(t("profileRequired"));
    let index = next.get(prefix) ?? 1;
    do {
      device.name = cleanName(prefix + " " + String(index++).padStart(2, "0"), t("device"), 30);
    } while (names.has(nameKey(device.name)));
    names.add(nameKey(device.name));
    next.set(prefix, index);
  }
  return result;
}

export function normalizePresets(presets) {
  if (!Array.isArray(presets)) throw new TypeError(t("presetList"));
  const ids = new Set();
  return presets.map(preset => {
    requireId(preset.id, t("presets"));
    reserve(ids, preset.id, t("presetId"));
    return {
      ...preset,
      name: cleanName(preset.name === undefined ? "" : preset.name, t("presets"), 20),
      hex: normalizeHex(preset.hex),
      brightness: validateBrightness(preset.brightness)
    };
  });
}

export function presetLabel(preset) {
  return preset.name?.trim() || normalizeHex(preset.hex);
}

export function zonesUsingDevice(zones, deviceId) {
  return zones.filter(zone => zone.deviceIds.includes(deviceId));
}

// Validate a complete candidate before saving. Version handling belongs to the repository.
export function normalizeSettings(settings, profileName = id => id.toUpperCase()) {
  if (!Array.isArray(settings?.devices) || !Array.isArray(settings.zones)) {
    throw new TypeError(t("lists"));
  }
  const devices = normalizeDevices(settings.devices, profileName);
  const deviceIds = new Set(devices.map(device => device.deviceId));
  const zoneIds = new Set();
  const names = new Set();
  const zones = settings.zones.map(zone => {
    requireId(zone.id, t("group"));
    reserve(zoneIds, zone.id, t("groupId"));
    const name = cleanName(zone.name, t("group"), 30);
    if (!name) throw new Error(t("required"));
    reserve(names, nameKey(name), t("groupNames"));
    if (!Array.isArray(zone.deviceIds)) {
      throw new Error(t("atLeastOne"));
    }
    const members = new Set();
    for (const id of zone.deviceIds) {
      if (!deviceIds.has(id)) throw new Error(t("unknownDevice"));
      reserve(members, id, t("member"));
    }
    return { ...zone, name, deviceIds: [...members], presets: normalizePresets(zone.presets) };
  });
  return { ...settings, devices, zones };
}
