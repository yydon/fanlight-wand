import { t } from "../i18n/index.js";
import { normalizePresets } from "../domain/rules.js";

const zoneFields = ["name", "deviceIds", "presets"];

function zoneById(settings, id) {
  const zone = settings.zones.find(item => item.id === id);
  if (!zone) throw new Error(t("notFound"));
  return zone;
}

function memberChanges(before, after) {
  const members = zones => new Map(zones.map(zone => [zone.id, new Set(zone.deviceIds)]));
  const previous = members(before.zones);
  const current = members(after.zones);
  const changes = [];
  for (const zoneId of new Set([...previous.keys(), ...current.keys()])) {
    const oldIds = previous.get(zoneId) ?? new Set();
    const newIds = current.get(zoneId) ?? new Set();
    const added = [...newIds].filter(id => !oldIds.has(id));
    const removed = [...oldIds].filter(id => !newIds.has(id));
    if (added.length || removed.length) changes.push({ zoneId, added, removed });
  }
  return changes;
}

// Forms edit plain settings data. A failed commit leaves the same draft open.
function createDraft(initial, commit) {
  const baseline = JSON.stringify(initial);
  let closed = false;
  function checkOpen() {
    if (closed) throw new Error(t("closed"));
  }
  return {
    value: structuredClone(initial),
    get dirty() { return !closed && JSON.stringify(this.value) !== baseline; },
    save() {
      checkOpen();
      const result = commit(this.value);
      closed = true;
      return result;
    },
    discard() { closed = true; },
    editField(field) {
      checkOpen();
      if (!zoneFields.includes(field) || !Object.hasOwn(this.value, field)) {
        throw new Error(t("badField"));
      }
      return createDraft(this.value[field], value => {
        checkOpen();
        this.value[field] = field === "presets" ? normalizePresets(value) : structuredClone(value);
      });
    }
  };
}

export function createSettings(repository) {
  const events = new EventTarget();

  function commit(apply) {
    const previous = repository.load();
    const candidate = structuredClone(previous);
    apply(candidate);
    const saved = repository.save(candidate);
    const changes = memberChanges(previous, saved);
    if (changes.length) {
      events.dispatchEvent(new CustomEvent("members", { detail: { changes, saved } }));
    }
    return saved;
  }

  return {
    load: () => repository.load(),
    onMembersChanged(listener) {
      const notify = event => listener(event.detail.changes, event.detail.saved);
      events.addEventListener("members", notify);
      return () => events.removeEventListener("members", notify);
    },
    forgetDevice(id, baseline) {
      return commit(data => {
        const current = data.devices.find(item => item.deviceId === id);
        if (!current) throw new Error(t("deviceRemoved"));
        if (baseline && (current.name !== baseline.name || current.profileId !== baseline.profileId)) {
          throw new Error(t("deviceChanged"));
        }
        data.devices = data.devices.filter(item => item.deviceId !== id);
        for (const zone of data.zones) {
          zone.deviceIds = zone.deviceIds.filter(member => member !== id);
        }
      });
    },
    // Treat registration and membership replacement as one settings write.
    prepareReplacement(zoneId, originalId, selectedId) {
      function inspect(data) {
        const zone = zoneById(data, zoneId);
        const original = data.devices.find(d => d.deviceId === originalId);
        if (!original || !zone.deviceIds.includes(originalId)) throw new Error(t("deviceChanged"));
        if (zone.deviceIds.includes(selectedId)) throw new Error(t("alreadyMember"));
        const selected = data.devices.find(d => d.deviceId === selectedId);
        return { zone, original, selected };
      }
      const before = inspect(repository.load());
      return {
        originalId, zoneName: before.zone.name,
        originalName: before.original.name,
        save(next) {
          return commit(data => {
            const { zone, original, selected } = inspect(data);
            if (next.deviceId !== selectedId || zone.name !== before.zone.name ||
                original.name !== before.original.name || original.profileId !== before.original.profileId ||
                selected?.name !== before.selected?.name || selected?.profileId !== before.selected?.profileId) {
              throw new Error(t("deviceChanged"));
            }
            if (!selected) data.devices.push(next);
            zone.deviceIds[zone.deviceIds.indexOf(originalId)] = selectedId;
          });
        }
      };
    },
    newZone(id = crypto.randomUUID()) {
      const zone = { id, name: "", deviceIds: [], presets: [] };
      return createDraft(zone, value => commit(settings => {
        if (!value.deviceIds.length) throw new Error(t("atLeastOne"));
        settings.zones.push(value);
      }));
    },
    editZone(id, field) {
      if (!zoneFields.includes(field)) throw new Error(t("badField"));
      const zone = zoneById(repository.load(), id);
      return createDraft(zone[field], value => commit(settings => {
        if (field === "deviceIds" && !value.length) throw new Error(t("atLeastOne"));
        zoneById(settings, id)[field] = value;
      }));
    },
    // The homepage edits order and deletions only. Preserve newer zone contents.
    editZoneList() {
      const ids = repository.load().zones.map(zone => zone.id);
      return createDraft(ids, order => commit(settings => {
        if (settings.zones.length !== ids.length || settings.zones.some(zone => !ids.includes(zone.id))) {
          throw new Error(t("listChanged"));
        }
        settings.zones = order.map(id => zoneById(settings, id));
      }));
    }
  };
}
