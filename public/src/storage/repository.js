import { t } from "../i18n/index.js";
import { normalizeSettings } from "../domain/rules.js";

export const SETTINGS_KEY = "fanlight-wand.settings";
export const SCHEMA_VERSION = 1;

export class SettingsError extends Error {
  constructor(code, message, cause) {
    super(message, { cause });
    this.name = "SettingsError";
    this.code = code;
  }
}

// Only persist settings fields. Drafts can also contain UI and Bluetooth state.
function snapshot(candidate, profileName) {
  const version = candidate?.schemaVersion;
  if (!Number.isInteger(version)) {
    throw new SettingsError("invalid", t("invalidVersion"));
  }
  if (version !== SCHEMA_VERSION) {
    throw new SettingsError("version", t("version", { version }));
  }

  const { devices, zones } = normalizeSettings(candidate, profileName);
  return {
    schemaVersion: version,
    devices: devices.map(({ deviceId, profileId, bluetoothName = null, name }) =>
      ({ deviceId, profileId, bluetoothName, name })),
    zones: zones.map(({ id, name, deviceIds, presets }) => ({
      id, name, deviceIds,
      presets: presets.map(({ id, name, hex, brightness }) => ({ id, name, hex, brightness }))
    }))
  };
}

export function createSettingsRepository({ storage, profileName } = {}) {
  // Accessing window.localStorage itself may throw when storage is blocked.
  function load() {
    let raw;
    try {
      raw = (storage ?? globalThis.localStorage).getItem(SETTINGS_KEY);
    } catch (cause) {
      throw new SettingsError("read", t("read"), cause);
    }
    if (raw === null) return { schemaVersion: SCHEMA_VERSION, devices: [], zones: [] };

    try {
      return snapshot(JSON.parse(raw), profileName);
    } catch (cause) {
      if (cause instanceof SettingsError) throw cause;
      throw new SettingsError("invalid", t("invalid"), cause);
    }
  }

  function save(candidate) {
    const settings = snapshot(candidate, profileName);
    // Recheck the stored format before replacing it, even if another tab changed it.
    load();
    try {
      (storage ?? globalThis.localStorage).setItem(SETTINGS_KEY, JSON.stringify(settings));
    } catch (cause) {
      const message = cause.name === "QuotaExceededError"
        ? t("quota")
        : t("write");
      throw new SettingsError("write", message, cause);
    }
    return settings;
  }

  return { load, save };
}
