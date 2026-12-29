import { rgbBytes } from "../bluetooth/protocols/rgb.js";
import { t } from "../i18n/index.js";

const systemClock = {
  now: () => performance.now(),
  setTimeout: (fn, ms) => setTimeout(fn, ms),
  clearTimeout: id => clearTimeout(id)
};

// One owner per connected session. A command stays replaceable until channel.write.
export function createWriter(connection, { clock = systemClock, repeat = true } = {}) {
  const { deviceId, profile, protocol, channel } = connection.getSession();
  const { minIntervalMs, deduplicate, repeatIntervalMs, writeTimeoutMs = 10000 } = profile.write;
  const events = new EventTarget();
  let pending = null, writing = null, busy = false, closed = false;
  let nextStart = 0, lastKey = null, lastSuccess = 0;
  let wake = null, deadline = null;
  const unsubscribe = connection.subscribe(state => {
    if (state.status !== "connected") dispose();
  });

  function cancelPending() {
    if (writing) writing.stopRepeat = true;
    clock.clearTimeout(wake);
    wake = null;
    pending?.resolve({ status: "cancelled" });
    pending = null;
  }

  function dispose() {
    if (closed) return;
    closed = true;
    unsubscribe();
    cancelPending();
    clock.clearTimeout(deadline);
    writing?.resolve({ status: "cancelled" });
    writing = null;
  }

  function enqueue(rgb, force, allowRepeat = true) {
    if (closed) return Promise.resolve({ status: "cancelled" });
    clock.clearTimeout(wake);
    wake = null;
    pending?.resolve({ status: "superseded" });
    return new Promise(resolve => {
      pending = { rgb, key: rgb === null ? "off" : rgb.join(","), force, resolve, stopRepeat: !allowRepeat };
      pump();
    });
  }

  function scheduleRepeat(command) {
    if (command.stopRepeat || !repeat || !repeatIntervalMs || pending || closed) return;
    const delay = Math.max(0, lastSuccess + repeatIntervalMs - clock.now());
    wake = clock.setTimeout(() => enqueue(command.rgb, true), delay);
  }

  function finish(command, status, error) {
    if (writing !== command) return; // Timed out or disconnected.
    writing = null;
    clock.clearTimeout(deadline);
    deadline = null;
    if (status === "written") {
      lastKey = command.key;
      lastSuccess = clock.now();
      scheduleRepeat(command);
    } else {
      // A failed transport can leave the peripheral in an unknown state.
      lastKey = null;
    }
    const result = { deviceId, status, error };
    command.resolve(result);
    events.dispatchEvent(new CustomEvent("result", { detail: result }));
  }

  async function pump() {
    if (busy || !pending || closed) return;
    const command = pending;
    if (deduplicate && !command.force && command.key === lastKey) {
      pending = null;
      command.resolve({ status: "duplicate" });
      scheduleRepeat(command);
      return;
    }
    const delay = nextStart - clock.now();
    if (delay > 0) {
      wake = clock.setTimeout(pump, Math.ceil(delay));
      return;
    }

    busy = true;
    try {
      const packet = command.rgb === null && protocol.encodeOff
        ? await protocol.encodeOff()
        : await protocol.encodeColor(command.rgb ?? [0, 0, 0]);
      if (pending !== command) return;
      pending = null;
      writing = command;
      deadline = clock.setTimeout(() => {
        finish(command, "timeout", new Error(t("bleWrite")));
      }, writeTimeoutMs);
      nextStart = clock.now() + minIntervalMs;
      // Timeout reports failure but cannot release the physical channel.
      await channel.write(packet);
      finish(command, "written");
    } catch (error) {
      if (pending === command) {
        pending = null;
        command.resolve({ status: "encodeFailed", error });
      } else {
        finish(command, "failed", error);
      }
    } finally {
      busy = false;
      pump();
    }
  }

  return {
    color: (rgb, { force = false, repeat } = {}) => enqueue(rgbBytes(rgb), force, repeat),
    off: ({ force = false, repeat } = {}) => enqueue(null, force, repeat),
    cancelPending,
    dispose,
    subscribe(listener) {
      const notify = event => listener(event.detail);
      events.addEventListener("result", notify);
      return () => events.removeEventListener("result", notify);
    }
  };
}
