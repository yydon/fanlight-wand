import { normalizeHex, toRgb, validateBrightness } from "../domain/color.js";
import { createWriter } from "./writer.js";

const idle = Object.freeze({ kind: "idle" });
const off = Object.freeze({ kind: "off" });
const transient = { force: true, repeat: false };

function color(hex, brightness = 100) {
  return Object.freeze({ kind: "color", hex: normalizeHex(hex), brightness: validateBrightness(brightness) });
}

// One controller per live connection. Temporary flashes never replace the target.
export function createController(connection, { clock } = {}) {
  const writer = createWriter(connection, { clock });
  const { limitRgb } = connection.getSession().protocol;
  const rgb = (hex, brightness) => toRgb(hex, brightness, limitRgb);
  const white = rgb("#FFFFFF", 50);
  const timers = clock ?? globalThis;
  let target = idle, generation = 0, timer = null;
  let pendingHint = true;
  let temporary = false, suspended = false, restoreOnResume = false;
  const unsubscribe = connection.subscribe(state => {
    if (state.status !== "connected") {
      cancel();
      unsubscribe();
    }
  });

  function cancel() {
    generation++;
    temporary = restoreOnResume = false;
    timers.clearTimeout(timer);
    timer = null;
    writer.cancelPending();
  }

  function apply(force) {
    return target.kind === "color"
      ? writer.color(rgb(target.hex, target.brightness), { force })
      : writer.off({ force });
  }

  function flash(count) {
    cancel();
    if (suspended) {
      restoreOnResume = true;
      return;
    }
    temporary = true;
    const token = generation;
    async function step(index) {
      if (token !== generation) return;
      if (index === count * 2) {
        temporary = false;
        // The last dark phase already leaves an unknown or off target dark.
        if (target.kind === "color") await apply(true);
        return;
      }
      const result = await (index % 2 ? writer.off(transient) : writer.color(white, transient));
      if (token !== generation || result.status === "cancelled") return;
      if (result.status !== "written") {
        temporary = false;
        await apply(true);
        return;
      }
      timer = timers.setTimeout(() => step(index + 1), 300);
    }
    void step(0);
  }

  function set(command, force = false) {
    cancel();
    target = command;
    return apply(force);
  }

  return {
    get target() { return target; },
    color: (hex, brightness) => set(color(hex, brightness)),
    off: () => set(off),
    suspend() {
      suspended = true;
      if (!temporary) return;
      cancel();
      restoreOnResume = true;
    },
    resume() {
      suspended = false;
      if (restoreOnResume) void set(target, true);
    },
    preview({ hex, brightness }, previous) {
      const command = color(hex, brightness);
      cancel();
      const token = generation;
      temporary = true;
      void writer.color(rgb(command.hex, command.brightness), transient);
      return {
        pause() {
          if (token === generation) writer.cancelPending();
        },
        restore() {
          if (token === generation) void set(previous, true);
        },
        keep() {
          if (token !== generation) return false;
          temporary = false;
          target = command;
          return true;
        }
      };
    },
    async test(hex) {
      const command = color(hex);
      cancel();
      const token = generation;
      const result = await writer.color(rgb(command.hex), transient);
      if (token === generation && result.status === "written") target = command;
      return result;
    },
    skipConnectionHint() { pendingHint = false; },
    sync(command = idle, automatic = false) {
      const first = pendingHint;
      pendingHint = false;
      // An existing connection can still be finishing its home hint.
      if (!first && command.kind === "idle" && temporary && !automatic) return;
      if (first && !automatic && command.kind !== "off") {
        target = command;
        flash(2);
      } else {
        return set(command, true);
      }
    },
    identify: () => flash(3),
    cancel,
    subscribe: writer.subscribe
  };
}

// One instance per visit. The connection owns its hint across visits.
export function createGroupLights() {
  const active = new Map(), restored = new WeakMap();
  let target = idle;

  function update(command) {
    target = command;
    for (const light of active.values()) {
      if (target.kind === "color") void light.color(target.hex, target.brightness);
      else void light.off();
    }
  }

  return {
    get target() { return target; },
    color: (hex, brightness) => update(color(hex, brightness)),
    off: () => update(off),
    keepPreview({ hex, brightness }) {
      target = color(hex, brightness);
    },
    // Keep the new channel private until it has applied the current snapshot.
    async restore(light) {
      while (true) {
        const command = target;
        const result = await light.sync(command, true);
        if (result.status !== "written") return false;
        if (command === target) {
          restored.set(light, command);
          return true;
        }
      }
    },
    reconcile(connected) {
      for (const [id, light] of active) {
        if (connected.get(id) !== light) {
          light.cancel();
          active.delete(id);
        }
      }
      for (const [id, light] of connected) {
        if (active.get(id) === light) continue;
        active.set(id, light);
        if (restored.get(light) !== target) light.sync(target);
        restored.delete(light);
      }
    },
    leave() {
      for (const light of active.values()) light.cancel();
      active.clear();
      target = idle;
    }
  };
}
