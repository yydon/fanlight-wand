import { t } from "../i18n/index.js";

// KingBladeBLE X10 V exports one RRGGBBWWxx record per line.
export function parseKingBladeQR(text) {
  const invalid = () => new Error(t("qrInvalid"));
  if (typeof text !== "string" || text.length > 4096) throw invalid();
  const [header, title, ...rows] = text.trim().split(/\r\n?|\n/);
  if (header !== "Copyright RUIFAN:KBX5" || !rows.length || rows.length > 30) throw invalid();
  const name = title.trim() || "KING BLADE X10 V";
  const presets = rows.map(line => {
    const value = line.trim();
    if (!/^[\da-f]{10}$/i.test(value)) throw invalid();
    const [r, g, b, white] = value.match(/../g).map(pair => parseInt(pair, 16));
    // The app stores RGB only. Mix the white LED into each channel.
    const hex = [r, g, b].map(c => Math.min(255, c + white).toString(16).padStart(2, "0")).join("");
    return { name: "", hex: "#" + hex.toUpperCase(), brightness: 100 };
  });
  return { name, presets };
}
