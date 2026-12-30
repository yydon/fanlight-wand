import { rgbBytes } from "./rgb.js";

// https://marron-glaces.hatenablog.com/entry/2024/05/18/191514
// Limit combined RGB output before dimming. Cumulative rounding keeps the
// total within 255, including equal channels such as yellow and white.
export function limitRgb(rgb) {
  const bytes = rgbBytes(rgb);
  const sum = bytes[0] + bytes[1] + bytes[2];
  if (sum <= 255) return bytes;
  let total = 0, previous = 0;
  return bytes.map(value => {
    total += value;
    const next = Math.round(total * 255 / sum);
    const channel = next - previous;
    previous = next;
    return channel;
  });
}

export function startFrame() {
  const frame = new Uint8Array(10);
  frame[0] = 0x41;
  return frame;
}

// Live RGB only. White LED and padding stay zero. Never commit memory A/B.
export function colorFrame(rgb) {
  const frame = new Uint8Array(10);
  frame.set(limitRgb(rgb), 1);
  return frame;
}

export default {
  id: "kbx5",
  create({ channel }) {
    return {
      initialize: () => channel.write(startFrame()),
      limitRgb,
      async encodeColor(rgb) { return colorFrame(rgb); },
      async encodeOff() { return new Uint8Array(10); }
    };
  }
};
