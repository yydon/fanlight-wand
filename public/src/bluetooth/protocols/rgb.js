// Input is already scaled by domain/color.js. Do not round or scale it again.
export function rgbBytes(rgb) {
  if ((!Array.isArray(rgb) && !(rgb instanceof Uint8Array)) || rgb.length !== 3 ||
      !Array.from(rgb).every(value => Number.isInteger(value) && value >= 0 && value <= 255)) {
    throw new TypeError("RGB must contain exactly three integer bytes");
  }
  return Array.from(rgb);
}
