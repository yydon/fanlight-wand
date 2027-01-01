import { t } from "../src/i18n/index.js";
import { startFrame, colorFrame } from "../src/bluetooth/protocols/kbx5.js";
import kbx5 from "../src/bluetooth/profiles/kbx5.js";
import { createRegistry } from "../src/bluetooth/registry.js";
import { createDetector } from "../src/bluetooth/detector.js";
import { createBluetoothAdapter } from "../src/bluetooth/adapter.js";
const registry = createRegistry();
export function choose(bluetooth) {
  // Service UUIDs can be shared by unknown devices; require a known name here.
  const prefixes = new Set(registry.listProfiles().flatMap(profile => profile.discovery.namePrefixes));
  return bluetooth.requestDevice({ filters: [...prefixes].map(namePrefix => ({ namePrefix })),
    optionalServices: registry.requestOptions().optionalServices });
}
export async function restore(bluetooth, id) {
  if (!id || typeof bluetooth.getDevices !== "function") return null;
  return (await bluetooth.getDevices()).find(device => device.id === id) ?? null;
}

export async function connect(device, isCurrent = () => true) {
  const adapter = createBluetoothAdapter({ bluetooth: { requestDevice() {} }, secureContext: true });
  const server = await adapter.connect(device);
  const result = await createDetector({ adapter, registry })({ device, server });
  if (result.status !== "matched") throw new Error(t("probeUnknown"));
  if (!isCurrent()) throw new Error(t("disconnected"));
  const { profile, characteristic: channel } = result.selected;
  if (profile.id === kbx5.id) await writeFrame(channel, startFrame());
  return { channel, model: profile.name };
}

async function frame(model, blue) {
  if (model === kbx5.name) return colorFrame([0, 0, blue]);
  if (model === "QWER") return Uint8Array.of(1, 0, 0, 0, 0, blue, 0, 0);
  const bytes = Uint8Array.from("2174516473A1F5351004A13E6B716AB9".match(/../g), pair => parseInt(pair, 16));
  const key = await crypto.subtle.importKey("raw", bytes, "AES-CBC", false, ["encrypt"]);
  const data = Uint8Array.of(0x82, 1, 0, 0, blue, 0, 0, 0, 0, 0, 0xfd, 71, 82, 65, 86, 69);
  const result = await crypto.subtle.encrypt({ name: "AES-CBC", iv: new Uint8Array(16) }, key, data);
  return new Uint8Array(result, 0, 16);
}

export async function send(channel, model, blue) {
  return writeFrame(channel, await frame(model, blue));
}

async function writeFrame(channel, data) {
  if (channel.properties.write && channel.writeValueWithResponse) {
    return channel.writeValueWithResponse(data);
  }
  if (channel.properties.writeWithoutResponse && channel.writeValueWithoutResponse) {
    return channel.writeValueWithoutResponse(data);
  }
  return channel.writeValue(data);
}
