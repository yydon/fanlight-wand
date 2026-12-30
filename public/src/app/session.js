import { createGroupLights } from "../lighting/controller.js";

// A visit outlives its child editors. Never store selection state in the zone.
export function createSession({ devices, settings, zone }) {
  const lights = createGroupLights();
  let members = new Set(), selectedId = null, closed = false;

  // Keep the cycle position when All off clears the visible selection.
  let lastPresetId = null;

  function select(id) {
    if (closed) return;
    const preset = zone.presets.find(item => item.id === id);
    if (!preset) return;
    lights.color(preset.hex, preset.brightness);
    selectedId = lastPresetId = id;
  }

  function sync() {
    if (closed) return;
    const connected = new Map();
    for (const id of members) {
      const light = devices.light(id);
      if (light) connected.set(id, light);
    }
    lights.reconcile(connected);
  }

  function update(next) {
    if (closed || next.id !== zone.id) return;
    const previous = members;
    members = new Set(next.deviceIds);
    if (!next.presets.some(item => item.id === lastPresetId)) selectedId = lastPresetId = null;
    zone = next;
    sync();
    for (const id of previous) {
      if (!members.has(id)) void devices.disconnect(id);
    }
    for (const id of members) {
      if (!previous.has(id)) devices.monitor(id, lights.restore);
    }
  }

  devices.retain(new Set(zone.deviceIds));
  const stop = devices.subscribe(sync);
  const stopMembers = settings.onMembersChanged((changes, saved) => {
    if (!changes.some(change => change.zoneId === zone.id)) return;
    // Replacement commits membership before adopting its provisional connection.
    queueMicrotask(() => {
      if (closed) return;
      const latest = saved.zones.find(item => item.id === zone.id);
      if (latest) update(latest);
    });
  });
  update(zone);

  return {
    get selectedId() { return selectedId; },
    get target() { return lights.target; },
    update,
    keepPreview(preset) {
      if (closed) return;
      lights.keepPreview(preset);
      selectedId = lastPresetId = preset.id;
    },
    select,
    nextPreset() {
      if (closed || !zone.presets.length) return;
      const index = zone.presets.findIndex(item => item.id === lastPresetId);
      select(zone.presets[(index + 1) % zone.presets.length].id);
    },
    off() {
      if (closed) return;
      lights.off();
      selectedId = null;
    },
    leave() {
      if (closed) return;
      closed = true;
      stop();
      stopMembers();
      lights.leave();
      selectedId = null;
      devices.stopMonitoring();
    }
  };
}
