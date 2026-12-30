import { t } from "../src/i18n/index.js";
import { startFrame, colorFrame } from "../src/bluetooth/protocols/kbx5.js";
import kbx5 from "../src/bluetooth/profiles/kbx5.js";
// Based on the control frames in ref/lightstick.1yeol.fans.har.
const shared = "00000000-0000-1000-8000-00805f9b34fb";
const profiles = {
  [kbx5.name]: { prefix: kbx5.discovery.namePrefixes[0], service: kbx5.service, characteristic: kbx5.characteristic },
  NMIXX: { prefix: "NMIXX", service: shared, characteristic: shared },
  QWER: {
    prefix: "BLS-QWER",
    service: "8ec91001-f315-4f60-9fb8-838830daea50",
    characteristic: "8ec91002-f315-4f60-9fb8-838830daea50"
  }
};

export function choose(bluetooth, model) {
  const { prefix, service } = profiles[model];
  return bluetooth.requestDevice({
    // The probe initializes KBX5 immediately, so exclude service-only NMIXX matches.
    filters: model === kbx5.name ? [{ namePrefix: prefix }] : [{ namePrefix: prefix }, { services: [service] }],
    optionalServices: [service]
  });
}

export async function restore(bluetooth, id) {
  if (!id || typeof bluetooth.getDevices !== "function") return null;
  return (await bluetooth.getDevices()).find(device => device.id === id) ?? null;
}

export async function connect(device, model) {
  const profile = profiles[model];
  const server = await device.gatt.connect();
  const service = await server.getPrimaryService(profile.service);
  const channel = await service.getCharacteristic(profile.characteristic);
  const { write, writeWithoutResponse } = channel.properties;
  if (!write && !writeWithoutResponse) throw new Error(t("notWritable"));
  if (model === kbx5.name) await writeFrame(channel, startFrame());
  return channel;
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
