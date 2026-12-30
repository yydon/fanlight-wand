import kbx5 from "./profiles/kbx5.js";
import kbx5Protocol from "./protocols/kbx5.js";
import qwer from "./profiles/qwer.js";
import nmixx from "./profiles/nmixx.js";
import rgb8Protocol from "./protocols/rgb8.js";
import nmixxProtocol from "./protocols/nmixx.js";

export class RegistryError extends TypeError {
  constructor(code, detail) {
    super(`${code}: ${detail}`);
    this.name = "RegistryError";
    this.code = code;
  }
}

const fail = (code, detail) => { throw new RegistryError(code, detail); };
const validId = value => typeof value === "string" && /^[a-z0-9]+(?:[-_][a-z0-9]+)*$/.test(value);
const uuid = value => typeof value === "string" &&
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(value);
const interval = value => Number.isSafeInteger(value) && value >= 0 && value <= 2147483647;

function snapshot(profile, protocols) {
  if (!profile || !validId(profile.id)) fail("invalidProfile", "Invalid profile ID");
  const { id, name, discovery, service, characteristic, protocolId, write, capabilities } = profile;
  if (typeof name !== "string" || !name.trim() || !uuid(service) || !uuid(characteristic)) {
    fail("invalidProfile", id);
  }
  if (!protocols.has(protocolId)) fail("unknownProtocol", `${id}: ${protocolId}`);
  if (!discovery || !Array.isArray(discovery.namePrefixes) ||
      !Array.from(discovery.namePrefixes).every(prefix => typeof prefix === "string" && prefix.trim().length > 0) ||
      typeof discovery.matchService !== "boolean" ||
      (!discovery.matchService && discovery.namePrefixes.length === 0)) fail("invalidDiscovery", id);
  if (!write || !["auto", "withResponse", "withoutResponse"].includes(write.mode) ||
      !interval(write.minIntervalMs) || typeof write.deduplicate !== "boolean" ||
      (write.repeatIntervalMs !== null && (!interval(write.repeatIntervalMs) ||
        write.repeatIntervalMs === 0 || write.repeatIntervalMs < write.minIntervalMs)) ||
      (write.writeTimeoutMs !== undefined && (!interval(write.writeTimeoutMs) || write.writeTimeoutMs === 0))) {
    fail("invalidWrite", id);
  }
  if (!capabilities || !["color", "battery", "hardwareEffects"].every(key =>
    typeof capabilities[key] === "boolean")) fail("invalidCapabilities", id);
  return Object.freeze({
    id, name: name.trim(), service: service.toLowerCase(), characteristic: characteristic.toLowerCase(), protocolId,
    discovery: Object.freeze({ namePrefixes: Object.freeze([...new Set(discovery.namePrefixes)]),
      matchService: discovery.matchService }),
    write: Object.freeze({ mode: write.mode, minIntervalMs: write.minIntervalMs,
      deduplicate: write.deduplicate, repeatIntervalMs: write.repeatIntervalMs,
      ...(write.writeTimeoutMs === undefined ? {} : { writeTimeoutMs: write.writeTimeoutMs }) }),
    capabilities: Object.freeze({ color: capabilities.color, battery: capabilities.battery,
      hardwareEffects: capabilities.hardwareEffects })
  });
}

// Build once at startup. Entries remain separate even when names/UUIDs/protocols
// are shared. No Bluetooth operation or protocol initialization runs here.
export function createRegistry({ profiles = [qwer, nmixx, kbx5], protocols = [rgb8Protocol, nmixxProtocol, kbx5Protocol] } = {}) {
  if (!Array.isArray(profiles) || !Array.isArray(protocols)) fail("invalidRegistry", "Expected arrays");
  const factories = new Map();
  for (const protocol of protocols) {
    if (!protocol || !validId(protocol.id) || typeof protocol.create !== "function") {
      fail("invalidProtocol", "Expected an ID and create function");
    }
    if (factories.has(protocol.id)) fail("duplicateProtocol", protocol.id);
    factories.set(protocol.id, protocol.create);
  }
  const entries = new Map();
  for (const profile of profiles) {
    if (entries.has(profile?.id)) fail("duplicateProfile", profile.id);
    const entry = snapshot(profile, factories);
    entries.set(entry.id, entry);
  }

  return Object.freeze({
    getProfile: id => entries.get(id),
    listProfiles: () => [...entries.values()],
    requestOptions() {
      if (!entries.size) fail("emptyRegistry", "No profiles to discover");
      const prefixes = new Set(), services = new Set(), matchedServices = new Set();
      for (const profile of entries.values()) {
        for (const prefix of profile.discovery.namePrefixes) prefixes.add(prefix);
        services.add(profile.service);
        if (profile.discovery.matchService) matchedServices.add(profile.service);
      }
      // Separate filters are ORed, preserving name-only and service-only discovery.
      return { filters: [...prefixes].map(namePrefix => ({ namePrefix })).concat(
        [...matchedServices].map(service => ({ services: [service] }))),
      optionalServices: [...services] };
    },
    createProtocol(profileId, context = {}) {
      const profile = entries.get(profileId);
      if (!profile) fail("unknownProfile", profileId);
      const instance = factories.get(profile.protocolId)(context);
      if (!instance || typeof instance.encodeColor !== "function" ||
          ["limitRgb", "encodeOff", "initialize", "dispose", "readBattery"].some(key =>
            instance[key] !== undefined && typeof instance[key] !== "function")) {
        fail("invalidProtocol", profile.protocolId);
      }
      return instance;
    }
  });
}
