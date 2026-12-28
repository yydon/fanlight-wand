import { BluetoothError, writeMethod } from "./adapter.js";

// Inspect only authorized GATT data; never create a protocol or send a packet.
export function createDetector({ adapter, registry }) {
  return async function detect({ device, server, rememberedProfileId = null, forceConfirmation = false }) {
    const services = new Map(), channels = new Map();
    const rejected = [];
    let hasService = false;
    async function inspect(profile) {
      try {
        if (!services.has(profile.service)) {
          services.set(profile.service, adapter.getPrimaryService(server, profile.service));
        }
        const service = await services.get(profile.service);
        hasService = true;
        const key = profile.service + "/" + profile.characteristic;
        if (!channels.has(key)) channels.set(key, adapter.getCharacteristic(service, profile.characteristic));
        const characteristic = await channels.get(key);
        writeMethod(characteristic, profile.write.mode);
        return Object.freeze({ profile, characteristic,
          nameMatches: profile.discovery.namePrefixes.some(prefix => device.name?.startsWith(prefix)) });
      } catch (error) {
        if (!["unsupportedDevice", "uncontrollable"].includes(error.code)) throw error;
        rejected.push(Object.freeze({ profileId: profile.id, reason: error.code }));
        return null;
      }
    }
    const remembered = registry.getProfile(rememberedProfileId);
    if (remembered && !forceConfirmation) {
      const candidate = await inspect(remembered);
      if (candidate) return Object.freeze({ status: "matched", reason: "remembered",
        selected: candidate, candidates: Object.freeze([candidate]), rejected: Object.freeze(rejected) });
    }
    const candidates = [];
    for (const profile of registry.listProfiles()) {
      if (!forceConfirmation && profile.id === remembered?.id) continue;
      const candidate = await inspect(profile);
      if (candidate) candidates.push(candidate);
    }
    if (!candidates.length) throw new BluetoothError(hasService ? "uncontrollable" : "unsupportedDevice");
    // Names rank candidates only; a name match never resolves an ambiguity.
    candidates.sort((a, b) => Number(b.nameMatches) - Number(a.nameMatches) ||
      (a.profile.id < b.profile.id ? -1 : a.profile.id > b.profile.id ? 1 : 0));
    const stale = rememberedProfileId !== null && rememberedProfileId !== undefined;
    const matched = !forceConfirmation && !stale && candidates.length === 1;
    return Object.freeze({ status: matched ? "matched" : "confirmation",
      reason: forceConfirmation ? "manualReview" : stale ? "staleProfile" : matched ? "unique" : "ambiguous",
      selected: matched ? candidates[0] : null,
      candidates: Object.freeze(candidates), rejected: Object.freeze(rejected) });
  };
}
