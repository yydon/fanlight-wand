import { rgbBytes } from "./rgb.js";

// Existing A02 protocol parameters, used only to encode device commands.
const keyBytes = Uint8Array.from("2174516473A1F5351004A13E6B716AB9".match(/../g), pair => parseInt(pair, 16));

export function createNmixxProtocol({ crypto = globalThis.crypto } = {}) {
  let keyPromise;
  async function encodeColor(rgb) {
    const [r, g, b] = rgbBytes(rgb); // Snapshot input before asynchronous work.
    if (!crypto?.subtle) throw new Error("NMIXX requires Web Crypto in a secure context");
    // A separate key cache for each connection; a failed import can be retried.
    keyPromise ??= crypto.subtle.importKey("raw", keyBytes.slice(), "AES-CBC", false, ["encrypt"])
      .catch(error => { keyPromise = undefined; throw error; });
    const key = await keyPromise;
    const data = Uint8Array.of(0x82, 1, r, g, b, 0, 0, 0, 0, 0, 0xfd, 71, 82, 65, 86, 69);
    const result = await crypto.subtle.encrypt({ name: "AES-CBC", iv: new Uint8Array(16) }, key, data);
    // Web Crypto appends a padding block; the device expects only the first block.
    return new Uint8Array(result).slice(0, 16);
  }
  return { encodeColor, encodeOff: () => encodeColor([0, 0, 0]) };
}

export default { id: "nmixx", create: createNmixxProtocol };
