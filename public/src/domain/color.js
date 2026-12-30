import { t } from "../i18n/index.js";
export const DEFAULT_COLOR = Object.freeze({ hex: "#FFFFFF", brightness: 100 });

export function normalizeHex(value) {
  if (typeof value !== "string" || !/^#?[0-9a-f]{6}$/i.test(value.trim())) {
    throw new TypeError(t("hex"));
  }
  return "#" + value.trim().slice(-6).toUpperCase();
}

export function validateBrightness(value) {
  if (!Number.isInteger(value) || value < 0 || value > 100) {
    throw new RangeError(t("brightness"));
  }
  return value;
}

// Keep the stored color unscaled. Apply brightness exactly once before encoding.
export function toRgb(hex, brightness = DEFAULT_COLOR.brightness, limitRgb) {
  const color = normalizeHex(hex);
  validateBrightness(brightness);
  const rgb = [1, 3, 5].map(i => parseInt(color.slice(i, i + 2), 16));
  return (limitRgb ? limitRgb(rgb) : rgb).map(value => Math.round(value * brightness / 100));
}
