import test from "node:test";
import assert from "node:assert/strict";
import { createRegistry, RegistryError } from "../../public/src/bluetooth/registry.js";
import qwer from "../../public/src/bluetooth/profiles/qwer.js";
import nmixx from "../../public/src/bluetooth/profiles/nmixx.js";

const errorCode = code => error => error instanceof RegistryError && error.code === code;
const copy = () => structuredClone(qwer);

test("built-ins expose stable IDs and OR discovery filters with all services authorized", () => {
  const registry = createRegistry();
  assert.deepEqual(registry.listProfiles().map(p => [p.id, p.name, p.protocolId]),
    [["qwer", "QWER", "rgb8"], ["nmixx", "NMIXX", "nmixx"], ["kbx5", "KING BLADE X10 V", "kbx5"]]);
  assert.deepEqual(registry.requestOptions(), {
    filters: [{ namePrefix: "BLS-QWER" }, { namePrefix: "NMIXX" }, { namePrefix: "KBX5" },
      { services: [qwer.service] }, { services: [nmixx.service] }],
    optionalServices: [qwer.service, nmixx.service]
  });
  assert.equal(registry.getProfile("removed"), undefined);
  assert.throws(() => registry.createProtocol("removed"), errorCode("unknownProfile"));
});

test("shared names, UUIDs and protocols retain all models and deduplicate only discovery", () => {
  const twin = { ...copy(), id: "qwer-v2", name: "Other model",
    write: { ...qwer.write, mode: "withoutResponse", minIntervalMs: 120 } };
  const registry = createRegistry({ profiles: [qwer, twin] });
  assert.equal(registry.listProfiles().length, 2);
  assert.deepEqual(registry.requestOptions(), {
    filters: [{ namePrefix: "BLS-QWER" }, { services: [qwer.service] }], optionalServices: [qwer.service]
  });
  assert.equal(registry.getProfile("qwer-v2").write.mode, "withoutResponse");
  assert.equal(registry.getProfile("qwer").write.mode, "auto");
  assert.notEqual(registry.createProtocol("qwer"), registry.createProtocol("qwer-v2"));
});

test("name-only discovery still requests service access; service-only discovery is valid", () => {
  const byName = copy();
  byName.discovery.matchService = false;
  assert.deepEqual(createRegistry({ profiles: [byName] }).requestOptions(), {
    filters: [{ namePrefix: "BLS-QWER" }], optionalServices: [qwer.service]
  });
  byName.discovery = { namePrefixes: [], matchService: true };
  assert.deepEqual(createRegistry({ profiles: [byName] }).requestOptions().filters, [{ services: [qwer.service] }]);
});

test("registry owns immutable snapshots and fresh request options", () => {
  const profile = copy();
  profile.service = profile.service.toUpperCase();
  const registry = createRegistry({ profiles: [profile] });
  profile.write.minIntervalMs = -1;
  profile.discovery.namePrefixes.push("Unwanted");
  assert.equal(registry.getProfile("qwer").service, qwer.service);
  assert.equal(registry.getProfile("qwer").write.minIntervalMs, 80);
  assert.throws(() => registry.getProfile("qwer").discovery.namePrefixes.push("x"), TypeError);
  assert.throws(() => { registry.getProfile("qwer").write.mode = "bad"; }, TypeError);
  registry.listProfiles().pop();
  const options = registry.requestOptions();
  options.filters[1].services[0] = "changed";
  options.optionalServices.length = 0;
  assert.equal(registry.listProfiles().length, 1);
  assert.equal(registry.requestOptions().filters[1].services[0], qwer.service);
  assert.deepEqual(registry.requestOptions().optionalServices, [qwer.service]);
});

test("duplicate IDs, missing protocols and malformed factories fail before use", () => {
  assert.throws(() => createRegistry({ profiles: [qwer, copy()] }), errorCode("duplicateProfile"));
  const factory = { id: "rgb8", create: () => ({ encodeColor() {} }) };
  assert.throws(() => createRegistry({ protocols: [factory, factory] }), errorCode("duplicateProtocol"));
  assert.throws(() => createRegistry({ protocols: [] }), errorCode("unknownProtocol"));
  assert.throws(() => createRegistry({ profiles: [{ ...copy(), protocolId: "missing" }] }), errorCode("unknownProtocol"));
  assert.throws(() => createRegistry({ protocols: [{ id: "rgb8" }] }), errorCode("invalidProtocol"));
  assert.throws(() => createRegistry({ profiles: null }), errorCode("invalidRegistry"));
  assert.throws(() => createRegistry({ profiles: [] }).requestOptions(), errorCode("emptyRegistry"));
});

test("invalid intervals, modes and flags are rejected at registration", () => {
  for (const patch of [
    ...[-1, NaN, Infinity, 0.5, "80", 2147483648].map(minIntervalMs => ({ minIntervalMs })),
    ...[-1, 0, 79, NaN, Infinity, 1.5, "100", undefined].map(repeatIntervalMs => ({ repeatIntervalMs })),
    ...[-1, 0, NaN, Infinity, 0.5, "100", null].map(writeTimeoutMs => ({ writeTimeoutMs })),
    { mode: "fast" }, { deduplicate: 1 }
  ]) {
    assert.throws(() => createRegistry({ profiles: [{ ...copy(), write: { ...qwer.write, ...patch } }] }),
      errorCode("invalidWrite"), JSON.stringify(patch));
  }
  const write = { mode: "withResponse", minIntervalMs: 0, deduplicate: true,
    repeatIntervalMs: 1, writeTimeoutMs: 1000 };
  assert.deepEqual(createRegistry({ profiles: [{ ...copy(), write }] }).getProfile("qwer").write, write);
});

test("malformed identifiers, discovery and capabilities fail at registration", () => {
  for (const patch of [{ id: "" }, { id: " bad" }, { name: " " }, { service: "invalid" },
    { characteristic: null }]) {
    assert.throws(() => createRegistry({ profiles: [{ ...copy(), ...patch }] }), errorCode("invalidProfile"));
  }
  for (const discovery of [{ namePrefixes: [], matchService: false },
    { namePrefixes: [""], matchService: true }, { namePrefixes: [null], matchService: true },
    { namePrefixes: new Array(1), matchService: true },
    { namePrefixes: "QWER", matchService: true }, { namePrefixes: ["QWER"], matchService: "yes" }]) {
    assert.throws(() => createRegistry({ profiles: [{ ...copy(), discovery }] }), errorCode("invalidDiscovery"));
  }
  assert.throws(() => createRegistry({ profiles: [{ ...copy(), capabilities: { color: true } }] }),
    errorCode("invalidCapabilities"));
});

test("custom protocol instances receive channels, keep independent state, and are not auto-initialized", async () => {
  let created = 0;
  const protocol = { id: "custom", create({ channel }) {
    created++;
    let count = 0;
    return { async encodeColor() { return Uint8Array.of(++count); },
      initialize: () => channel.write(), dispose() {}, readBattery() {} };
  } };
  const registry = createRegistry({ profiles: [{ ...copy(), protocolId: "custom" }], protocols: [protocol] });
  assert.equal(created, 0);
  let writes = 0;
  const context = { channel: { write() { writes++; } } };
  const a = registry.createProtocol("qwer", context), b = registry.createProtocol("qwer", context);
  assert.notEqual(a, b);
  assert.equal(created, 2);
  assert.equal(writes, 0);
  a.initialize();
  assert.equal(writes, 1);
  assert.deepEqual(await a.encodeColor(), Uint8Array.of(1));
  assert.deepEqual(await a.encodeColor(), Uint8Array.of(2));
  assert.deepEqual(await b.encodeColor(), Uint8Array.of(1));
});

test("invalid protocol instance interfaces are rejected", () => {
  for (const result of [null, {}, { encodeColor: 1 }, { encodeColor() {}, dispose: true }]) {
    const registry = createRegistry({ profiles: [qwer], protocols: [{ id: "rgb8", create: () => result }] });
    assert.throws(() => registry.createProtocol("qwer"), errorCode("invalidProtocol"));
  }
});
