import { t } from "../i18n/index.js";
import { createDetector } from "./detector.js";

const messages = { cancelled: "bleCancelled", notReady: "bleNotReady", invalidCandidate: "bleInvalidCandidate" };
export class ConnectionError extends Error {
  constructor(code) {
    super(t(messages[code]));
    this.name = "ConnectionError";
    this.code = code;
    this.retryable = false;
  }
}

// One owner per physical device. The application shares this instance by ID.
// No chooser, persistence, automatic retries, color effects or write scheduling.
export function createConnection({ device, adapter, registry, rememberedProfileId = null,
  protocolContext = {}, forceConfirmation = false }) {
  const detect = createDetector({ adapter, registry });
  const events = new EventTarget();
  let generation = 0, pending = null, unsubscribe = null, resource = null, session = null;
  let detection = null, cleanup = Promise.resolve();
  let state = Object.freeze({ deviceId: device.id, status: "disconnected", profileId: null,
    candidates: Object.freeze([]), reason: null, error: null });

  function publish(status, detail = {}) {
    state = Object.freeze({ deviceId: device.id, status, profileId: null,
      candidates: Object.freeze([]), reason: null, error: null, ...detail });
    events.dispatchEvent(new CustomEvent("state", { detail: state }));
  }
  function check(token) {
    if (token !== generation) throw new ConnectionError("cancelled");
  }
  function dispose(item) {
    if (!item) return Promise.resolve();
    // Initialization may still be allocating resources. Dispose after it settles,
    // with all transport access already invalidated by the generation check.
    item.disposal ??= Promise.resolve(item.initializing).catch(() => {}).then(() => item.protocol.dispose?.());
    return item.disposal;
  }
  function release() {
    unsubscribe?.();
    unsubscribe = null;
    session = detection = null;
    const item = resource;
    resource = null;
    adapter.disconnect(device);
    const previous = cleanup;
    cleanup = previous.catch(() => {}).then(() => dispose(item));
    return cleanup;
  }
  async function activate(candidate, token) {
    check(token);
    const { profile, characteristic } = candidate;
    const channel = Object.freeze({
      async read() {
        check(token);
        const result = await adapter.read(characteristic);
        check(token);
        return result;
      },
      async write(data) {
        check(token);
        const result = await adapter.write(characteristic, data, profile.write.mode);
        check(token);
        return result;
      }
    });
    const protocol = registry.createProtocol(profile.id, { ...protocolContext, channel });
    const item = { protocol, initializing: null, disposal: null };
    resource = item;
    item.initializing = Promise.resolve().then(() => { check(token); return protocol.initialize?.(); });
    await item.initializing;
    check(token);
    session = Object.freeze({ deviceId: device.id, profile, protocol, channel });
    publish("connected", { profileId: profile.id });
    check(token);
    return state;
  }
  function execute(token, action) {
    // Assign the promise before notifying subscribers, including reentrant ones.
    pending = Promise.resolve().then(async () => {
      try { return await action(); }
      catch (error) {
        if (token !== generation) throw new ConnectionError("cancelled");
        generation++;
        const failedToken = generation;
        let cleanupError;
        try { await release(); } catch (cause) { cleanupError = cause; }
        if (generation === failedToken) publish("failed", { error, cleanupError });
        throw error;
      }
    }).finally(() => { pending = null; });
    return pending;
  }

  const connection = {
    getState: () => state,
    getSession() {
      if (state.status !== "connected" || !session) throw new ConnectionError("notReady");
      return session;
    },
    subscribe(listener) {
      const handler = event => listener(event.detail);
      events.addEventListener("state", handler);
      return () => events.removeEventListener("state", handler);
    },
    connect() {
      if (pending) return pending;
      if (["connected", "confirmation"].includes(state.status)) return Promise.resolve(state);
      const token = ++generation;
      return execute(token, async () => {
        // A previous disposal error is reported to its caller, but must not
        // permanently prevent a later explicit connection attempt.
        await cleanup.catch(() => {});
        check(token);
        publish("connecting");
        check(token);
        unsubscribe = adapter.onDisconnected(device, () => {
          const closedToken = generation + 1;
          connection.disconnect().catch(error => {
            if (generation === closedToken) publish("failed", { error });
          });
        });
        const server = await adapter.connect(device);
        // No newer connect can start while this promise is outstanding.
        if (token !== generation) { adapter.disconnect(device); check(token); }
        const result = await detect({ device, server, rememberedProfileId, forceConfirmation });
        check(token);
        detection = result;
        if (detection.status === "matched") return activate(detection.selected, token);
        publish("confirmation", { reason: detection.reason,
          candidates: Object.freeze(detection.candidates.map(({ profile, nameMatches }) =>
            Object.freeze({ profile, nameMatches }))) });
        check(token);
        return state;
      });
    },
    // Caller invokes only after explicit user confirmation. It does not persist
    // a model change; C04 owns candidate testing, confirmation UI and saving.
    confirmProfile(profileId) {
      if (pending || state.status !== "confirmation") return Promise.reject(new ConnectionError("notReady"));
      const candidate = detection.candidates.find(item => item.profile.id === profileId);
      if (!candidate) return Promise.reject(new ConnectionError("invalidCandidate"));
      const token = generation;
      return execute(token, () => activate(candidate, token));
    },
    disconnect() {
      generation++;
      const released = release();
      publish("disconnected");
      return released;
    }
  };
  return connection;
}
