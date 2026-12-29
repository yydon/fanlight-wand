import { normalizeHex, validateBrightness } from "../domain/color.js";

// Each editor owns only the commands it issued on the original live channels.
export function createPreview({ devices, ids, session, draft }) {
  const before = new Map(draft.value.map(p => [p.id, { ...p }]));
  const snapshots = new Map(), active = new Map();
  let latest = null;

  for (const id of ids) {
    const light = devices.light(id);
    if (light) snapshots.set(light, light.target);
  }

  function cancel() {
    for (const handle of active.values()) handle.restore();
    active.clear();
    latest = null;
  }

  function show(preset) {
    let hex;
    try {
      hex = normalizeHex(preset.hex);
      validateBrightness(preset.brightness);
    } catch {
      for (const handle of active.values()) handle.pause();
      latest = null;
      return;
    }
    latest = { id: preset.id, hex, brightness: preset.brightness };
    for (const id of ids) {
      const light = devices.light(id);
      if (!light) continue;
      if (!snapshots.has(light)) snapshots.set(light, light.target);
      active.set(light, light.preview(latest, snapshots.get(light)));
    }
  }

  function commit() {
    const preset = latest && draft.value.find(item => item.id === latest.id);
    const original = preset && before.get(preset.id);
    if (!session || !preset ||
        (original?.hex === latest.hex && original.brightness === latest.brightness)) {
      cancel();
      return;
    }
    let kept = false;
    for (const handle of active.values()) {
      if (handle.keep()) kept = true;
    }
    if (kept) session.keepPreview(latest);
    active.clear();
    latest = null;
  }

  return {
    get connected() { return ids.filter(id => devices.light(id)).length; },
    show,
    remove(id) { if (latest?.id === id) cancel(); },
    cancel,
    commit
  };
}
