import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { runInNewContext } from "node:vm";
import { FakeClock } from "../fakes/clock.mjs";
import { FakeBluetooth, FakeDevice } from "../fakes/bluetooth.mjs";
import { choose, restore, connect, send, describe } from "../../public/connection-test/ble.js";

test("restore only by exact ID, without opening chooser", async () => {
  const device = { id: "saved" };
  const api = { getDevices: async () => [{ id: "other" }, device] };
  assert.equal(await restore(api, "saved"), device);
  assert.equal(await restore(api, "missing"), null);
  assert.equal(await restore({}, "saved"), null);
});

for (const [model, method, expected] of [
  ["KING BLADE X10 V", "writeValueWithResponse", ["41000000000000000000", "000000ff000000000000", "00000000000000000000"]],
  ["QWER", "writeValueWithoutResponse", ["0100000000ff0000", "0100000000000000"]],
  ["NMIXX", "writeValueWithResponse", ["847f6d09abe341f384b8de8736b40833", "ed3823c3d92e1b9d69000194db6c5244"]]
]) {
  test(model + " automatic identification, blue and off", async () => {
    const api = new FakeBluetooth();
    const device = new FakeDevice(new FakeClock(), {
      id: model,
      name: model === "KING BLADE X10 V" ? "KBX5_test" : model,
      service: model === "QWER" ? "8ec91001-f315-4f60-9fb8-838830daea50" : "00000000-0000-1000-8000-00805f9b34fb",
      characteristic: model === "QWER" ? "8ec91002-f315-4f60-9fb8-838830daea50" : "00000000-0000-1000-8000-00805f9b34fb",
      properties: { write: method === "writeValueWithResponse", writeWithoutResponse: method === "writeValueWithoutResponse" }
    });
    api.choices.push(device);
    const ready = await connect(await choose(api));
    assert.equal(ready.model, model);
    assert.ok(api.requests[0].optionalServices.includes(device.service));
    assert.equal(api.requests[0].acceptAllDevices, true);
    assert.equal(await restore(api, model), device);
    assert.equal(device.writes.length, model === "KING BLADE X10 V" ? 1 : 0);
    await send(ready.channel, ready.model, 255);
    await send(ready.channel, ready.model, 0);
    assert.deepEqual(device.writes.map(w => Buffer.from(w.bytes).toString("hex")), expected);
  });
}

test("offline fallback serves only the probe assets", async () => {
  const scope = "https://example.org/site/connection-test/";
  const listeners = {};
  const files = new Map();
  const cache = {
    async addAll(urls) {
      for (const url of urls) {
        const path = new URL(url).pathname.slice("/site/".length);
        files.set(url, await readFile(new URL("../../public/" + path, import.meta.url)));
      }
    },
    match: key => new Response(files.get(key))
  };
  runInNewContext(await readFile(new URL("../../public/connection-test/sw.js", import.meta.url), "utf8"), {
    self: { registration: { scope }, addEventListener: (type, fn) => listeners[type] = fn },
    caches: { open: async () => cache }, URL, Response, fetch: async () => { throw Error("offline"); }
  });
  let pending;
  listeners.install({ waitUntil: promise => pending = promise });
  await pending;
  function offline(path) {
    let response;
    listeners.fetch({ request: new Request(new URL(path, scope)), respondWith: p => response = p });
    return response;
  }
  assert.match(await (await offline("./")).text(), /data-i18n="offline"/);
  for (const path of ["../src/bluetooth/registry.js", "../src/bluetooth/detector.js", "../src/bluetooth/adapter.js", "../src/bluetooth/profiles/qwer.js", "../src/bluetooth/profiles/nmixx.js", "../src/bluetooth/protocols/rgb8.js", "../src/bluetooth/protocols/nmixx.js", "probe.js", "ble.js", "../src/bluetooth/profiles/kbx5.js", "../src/bluetooth/protocols/kbx5.js", "../src/bluetooth/protocols/rgb.js", "../styles/base.css", "../src/ui/credits.js", "../src/i18n/index.js", "../src/i18n/en.js", "../src/i18n/zh-Hant.js"]) {
    assert.ok((await (await offline(path)).text()).length);
  }
  assert.equal(offline("../"), undefined);
});

for (const service of ["unknown-service", "00000000-0000-1000-8000-00805f9b34fb"]) {
  test("unrecognized or ambiguous device never receives writes: " + service, async () => {
    const device = new FakeDevice(new FakeClock(), {
      id: "unknown-id", name: "Unknown lamp", service, characteristic: service
    });
    await assert.rejects(connect(device));
    assert.equal(device.writes.length, 0);
    device.gatt.getPrimaryServices = async () => [{ uuid: service,
      getCharacteristics: async () => [{ uuid: "characteristic-1" }, { uuid: "characteristic-2" }] }];
    assert.deepEqual(await describe(device), { name: "Unknown lamp", services: [{ uuid: service, characteristics: ["characteristic-1", "characteristic-2"] }] });
    device.gatt.getPrimaryServices = async () => { throw new DOMException("Denied", "SecurityError"); };
    assert.deepEqual((await describe(device)).services, []);
  });
}
test("cancelled identification does not initialize KING BLADE", async () => {
  const device = new FakeDevice(new FakeClock(), {
    id: "cancelled", name: "KBX5", service: "00000000-0000-1000-8000-00805f9b34fb",
    characteristic: "00000000-0000-1000-8000-00805f9b34fb"
  });
  await assert.rejects(connect(device, () => false));
  assert.equal(device.writes.length, 0);
});

test("diagnostics retain service IDs when characteristics cannot be read", async () => {
  const device = { name: "Unknown", gatt: { getPrimaryServices: async () => [
    { uuid: "service-1", getCharacteristics: async () => { throw new DOMException("Denied", "SecurityError"); } },
    { uuid: "service-2", getCharacteristics: async () => [{ uuid: "characteristic-2" }] }
  ] } };
  assert.deepEqual(await describe(device), { name: "Unknown", services: [
    { uuid: "service-1", characteristics: null },
    { uuid: "service-2", characteristics: ["characteristic-2"] }
  ] });
});
