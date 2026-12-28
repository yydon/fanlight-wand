import { t } from "../src/i18n/index.js";
// Based on the control frames in ref/lightstick.1yeol.fans.har.
const shared = "00000000-0000-1000-8000-00805f9b34fb";
const profiles = {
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
    filters: [{ namePrefix: prefix }, { services: [service] }],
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
  return channel;
}

async function frame(model, blue) {
  if (model === "QWER") return Uint8Array.of(1, 0, 0, 0, 0, blue, 0, 0);
  const bytes = Uint8Array.from("2174516473A1F5351004A13E6B716AB9".match(/../g), pair => parseInt(pair, 16));
  const key = await crypto.subtle.importKey("raw", bytes, "AES-CBC", false, ["encrypt"]);
  const data = Uint8Array.of(0x82, 1, 0, 0, blue, 0, 0, 0, 0, 0, 0xfd, 71, 82, 65, 86, 69);
  const result = await crypto.subtle.encrypt({ name: "AES-CBC", iv: new Uint8Array(16) }, key, data);
  return new Uint8Array(result, 0, 16);
}

export async function send(channel, model, blue) {
  const data = await frame(model, blue);
  if (channel.properties.write && channel.writeValueWithResponse) {
    return channel.writeValueWithResponse(data);
  }
  if (channel.properties.writeWithoutResponse && channel.writeValueWithoutResponse) {
    return channel.writeValueWithoutResponse(data);
  }
  return channel.writeValue(data);
}
