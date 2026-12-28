import { rgbBytes } from "./rgb.js";

// Same frame layout as the A02 QWER probe; each call owns its output buffer.
export function createRgb8Protocol() {
  async function encodeColor(rgb) {
    const [r, g, b] = rgbBytes(rgb);
    return Uint8Array.of(1, 0, 0, r, g, b, 0, 0);
  }
  return { encodeColor, encodeOff: () => encodeColor([0, 0, 0]) };
}

export default { id: "rgb8", create: createRgb8Protocol };
