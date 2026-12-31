import { createReconnect } from "../bluetooth/reconnect.js";
import { BluetoothError } from "../bluetooth/adapter.js";
import { createController } from "../lighting/controller.js";
import { createSettings } from "./settings.js";
import { t } from "../i18n/index.js";
import { normalizeHex } from "../domain/color.js";
import { createConnection, ConnectionError } from "../bluetooth/connection.js";

// Owns committed connections by device ID. An editor's connection stays private
// until storage succeeds, even after an explicit candidate test has enabled it.
export function createDevices({ repository, adapter, registry, settings = createSettings(repository), clock }) {
  const entries = new Map(), events = new EventTarget();
  let busy = false, editor = null, suspended = false;
  let lifecycle = 0, pendingOperation = null;
  const preparing = new Set();
  const monitored = new Map(), draining = new Map();
  const retiring = new WeakSet();
  const retries = createReconnect({ connect: connectMember, adopt, emit: () => emit(), clock });
  const lights = new WeakMap();
  function controller(connection) {
    const session = connection.getSession();
    if (!lights.has(session)) {
      const light = createController(connection, { clock });
      if (suspended) light.suspend();
      lights.set(session, light);
      light.subscribe(({ deviceId, status }) => {
        const member = monitored.get(deviceId);
        // Candidate tests and recovery writes have their own completion paths.
        if (!member || entries.get(deviceId)?.connection !== connection) return;
        if (status === "written") member.failures = 0;
        else if (++member.failures === 3) {
          member.recovering = true;
          void retire(connection);
          restoreMember(deviceId);
        }
      });
    }
    return lights.get(session);
  }
  const checkLifecycle = token => { if (token !== lifecycle) throw new ConnectionError("cancelled"); };
  const emit = error => events.dispatchEvent(new CustomEvent("change", { detail: { error } }));
  const find = (data, id) => {
    const record = data.devices.find(item => item.deviceId === id);
    if (!record) throw new Error(t("deviceRemoved"));
    return record;
  };
  function available() {
    if (busy || editor) throw new Error(t("deviceBusy"));
  }
  function make(device, profileId, forceConfirmation = false) {
    return createConnection({ device, adapter, registry, rememberedProfileId: profileId, forceConfirmation });
  }
  function restoreMember(id, device) {
    const member = monitored.get(id);
    if (!member || suspended) return;
    const verify = member.recovering
      ? connection => member.restore(controller(connection))
      : null;
    retries.start(id, device, verify);
  }

  function adopt(device, connection, replacement = false) {
    const member = monitored.get(device.id);
    if (member?.recovering) {
      member.failures = 0;
      member.recovering = false;
    }
    retries.cancel(device.id);
    entries.get(device.id)?.unsubscribe();
    const unsubscribe = connection.subscribe(state => {
      if (state.status === "disconnected" && monitored.has(device.id) && !retiring.has(connection)) {
        if (suspended) emit();
        else restoreMember(device.id);
      } else emit();
    });
    const entry = { device, connection, unsubscribe };
    entries.set(device.id, entry);
    if (connection.getState().status === "connected") {
      if (member) {
        if (member.automatic) controller(connection).skipConnectionHint();
        member.automatic = true;
      } else if (!replacement) controller(connection).sync();
    }
  }
  async function retire(connection) {
    if (connection) retiring.add(connection);
    try { await connection?.disconnect(); } catch (error) { emit(error); }
  }
  // A timed-out GATT connect can still resolve and disconnect the device.
  // Serialize physical owners while allowing the logical deadline to expire.
  async function connectMember(id, signal, selected) {
    const record = find(repository.load(), id);
    const device = selected ?? await adapter.restore(id);
    if (draining.has(id)) await draining.get(id);
    signal.throwIfAborted();
    const connection = make(device, record.profileId);
    signal.addEventListener("abort", () => { void retire(connection); }, { once: true });
    const pending = connection.connect();
    const barrier = pending.catch(() => {});
    draining.set(id, barrier);
    try {
      const state = await pending;
      signal.throwIfAborted();
      if (state.status !== "connected") throw new Error(t("correctBeforeReplace"));
      return { device, connection };
    } catch (error) {
      if (error.code === "cancelled" && !signal.aborted) {
        throw new BluetoothError("connection", error, true);
      }
      throw error;
    } finally {
      if (draining.get(id) === barrier) draining.delete(id);
    }
  }

  function cancelRestore(id) {
    monitored.delete(id);
    retries.cancel(id);
  }

  async function operation(action) {
    available();
    busy = true;
    emit();
    const token = lifecycle;
    try {
      pendingOperation = action(token);
      return await pendingOperation;
    } finally { pendingOperation = null; busy = false; emit(); }
  }

  // Validate and persist synchronously so navigation stays open on failure.
  // Only the Bluetooth cleanup runs asynchronously.
  function commitForget(id, baseline) {
    available();
    const saved = settings.forgetDevice(id, baseline);
    cancelRestore(id);
    const entry = entries.get(id);
    entry?.unsubscribe();
    entries.delete(id);
    const cleanup = operation(() => retire(entry?.connection));
    return { saved, cleanup };
  }

  async function prepare(device, correction = false, token = lifecycle, replacement = null) {
    checkLifecycle(token);
    retries.cancel(device.id);
    if (draining.has(device.id)) {
      await draining.get(device.id);
      checkLifecycle(token);
    }
    const record = repository.load().devices.find(item => item.deviceId === device.id);
    if (correction && !record) throw new Error(t("deviceRemoved"));
    const previous = entries.get(device.id);
    const wasConnected = previous?.connection.getState().status === "connected";
    let reuse = wasConnected && !correction && previous.connection.getState().profileId === record?.profileId;
    if (reuse && !replacement) {
      return { reused: true, deviceId: device.id };
    }
    // A previously adopted test connection may still have forceConfirmation set.
    // Rebuild from the persisted profile instead of reopening that test session.
    async function restorePrevious() {
      if (!wasConnected || token !== lifecycle || !record) return;
      const current = repository.load().devices.find(item => item.deviceId === device.id);
      if (current?.profileId !== record.profileId) return;
      const restored = make(previous.device, current.profileId);
      adopt(previous.device, restored);
      await restored.connect();
    }
    if (!reuse) await retire(previous?.connection);
    checkLifecycle(token);
    let connection = reuse ? previous.connection : make(device, record?.profileId, correction);
    preparing.add(connection);
    let state;
    try { state = await connection.connect(); checkLifecycle(token); }
    catch (error) {
      await retire(connection);
      await restorePrevious().catch(emit);
      throw error;
    } finally { preparing.delete(connection); }
    if (replacement && record && state.status === "confirmation") {
      await retire(connection);
      throw new Error(t("correctBeforeReplace"));
    }
    if (!replacement && record && !correction && state.status === "connected") {
      adopt(device, connection);
      return { reused: true, deviceId: device.id };
    }
    const needsConfirmation = state.status === "confirmation";
    const candidates = needsConfirmation ? state.candidates.map(item => item.profile) : [connection.getSession().profile];
    const baseline = record && { ...record };
    let closed = false, tested = null, testing = false, working = null, discarding = null;
    const value = { name: record?.name ?? "", profileId: needsConfirmation ? "" : state.profileId, confirmed: false };
    function check() {
      if (closed) throw new ConnectionError("cancelled");
    }
    let testHex = "#0000ff";
    function watchConnection() {
      return connection.subscribe(state => {
        if (!closed && state.status === "disconnected") {
          tested = null;
          value.confirmed = false;
          emit();
        }
      });
    }
    let unwatch = watchConnection();
    const draft = {
      kind: "device", deviceId: device.id, value, candidates, needsConfirmation, correcting: !!record,
      replacement: replacement && {
        zoneName: replacement.zoneName, originalName: replacement.originalName,
        selectedName: record?.name || device.name || device.id
      },
      replaceConfirmed: false,
      get dirty() { return !closed; }, // Leaving also releases the temporary connection.
      get testHex() { return testHex; },
      set testHex(hex) {
        check();
        if (testing) throw new Error(t("deviceBusy"));
        if (testHex !== hex) {
          testHex = hex;
          tested = null;
          value.confirmed = false;
        }
      },
      checkLink() {
        if (!closed && device.gatt?.connected === false &&
            ["connected", "confirmation"].includes(connection.getState().status)) void retire(connection);
      },
      get disconnected() { return connection.getState().status === "disconnected"; },
      get testing() { return testing; },
      get tested() { return tested === value.profileId; },
      get canSave() {
        return !closed && !testing && (!replacement || draft.replaceConfirmed) && connection.getState().status === "connected" &&
          connection.getState().profileId === value.profileId &&
          (!needsConfirmation || (tested === value.profileId && value.confirmed));
      },
      select(profileId) {
        check();
        if (testing) throw new Error(t("deviceBusy"));
        if (!candidates.some(profile => profile.id === profileId)) throw new Error(t("bleInvalidCandidate"));
        value.profileId = profileId;
        value.confirmed = false;
        tested = null;
      },
      test(hex) {
        check();
        if (testing) return working;
        hex = normalizeHex(hex);
        draft.testHex = hex;
        const profileId = value.profileId;
        if (!candidates.some(profile => profile.id === profileId)) throw new Error(t("bleInvalidCandidate"));
        value.confirmed = false;
        tested = null;
        testing = true;
        working = (async () => {
          try {
            const current = connection.getState();
            const ready = current.status === "connected" && current.profileId === profileId;
            if (!ready && current.status !== "confirmation") {
              unwatch();
              await retire(connection);
              check();
              reuse = false;
              connection = make(device, null, true);
              unwatch = watchConnection();
              await connection.connect();
              check();
            }
            if (connection.getState().status === "confirmation") {
              await connection.confirmProfile(profileId);
            }
            check();
            const session = connection.getSession();
            const result = await controller(connection).test(hex);
            check();
            if (result.status !== "written") throw result.error ?? new ConnectionError("notReady");
            if (connection.getSession() !== session) throw new ConnectionError("notReady");
            tested = profileId;
          } catch (error) {
            check();
            throw error;
          } finally { testing = false; emit(); }
        })();
        return working;
      },
      save() {
        check();
        if (replacement && !draft.replaceConfirmed) throw new Error(t("confirmReplacement"));
        if (!draft.canSave) throw new Error(t("testAndConfirm"));
        const next = { deviceId: device.id, profileId: value.profileId,
          bluetoothName: device.name ?? null, name: baseline ? baseline.name : value.name };
        let saved;
        if (replacement) {
          saved = replacement.save(next);
        } else {
          const data = repository.load();
          const current = data.devices.find(item => item.deviceId === device.id);
          if (baseline ? !current || current.profileId !== baseline.profileId || current.name !== baseline.name : current) {
            throw new Error(t("deviceChanged"));
          }
          if (current) Object.assign(current, next);
          else data.devices.push(next);
          saved = repository.save(data);
        }
        closed = true;
        unwatch();
        editor = null;
        if (!reuse) adopt(device, connection, !!replacement);
        if (replacement) {
          cancelRestore(replacement.originalId);
          void retire(entries.get(replacement.originalId)?.connection);
        }
        emit();
        return saved;
      },
      discard() {
        if (closed) return discarding ?? Promise.resolve();
        closed = true;
        unwatch();
        if (reuse) {
          editor = null;
          emit();
          return Promise.resolve();
        }
        busy = true;
        // Invalidate the active attempt immediately, then wait for a pending test
        // before restoring the old owner. No two owners can connect concurrently.
        const closing = retire(connection);
        discarding = (async () => {
          try {
            await Promise.all([closing, working?.catch(() => {})]);
            await retire(connection);
            await restorePrevious();
          } catch (error) { emit(error); }
          finally { editor = null; busy = false; emit(); }
        })();
        return discarding;
      }
    };
    editor = draft;
    return draft;
  }

  return {
    suspend() {
      if (suspended) return;
      suspended = true;
      retries.suspend();
      for (const { connection } of entries.values()) {
        if (connection.getState().status === "connected") lights.get(connection.getSession())?.suspend();
      }
    },
    resume() {
      // Some browsers miss gattserverdisconnected while the screen is locked.
      for (const { device, connection } of entries.values()) {
        if (connection.getState().status !== "connected") continue;
        if (device.gatt?.connected === false) void retire(connection);
        else lights.get(connection.getSession())?.resume();
      }
      editor?.checkLink();
      suspended = false;
      retries.resume();
      for (const id of monitored.keys()) {
        if (retries.state(id)) continue;
        const state = entries.get(id)?.connection.getState().status;
        if (!state || state === "disconnected") restoreMember(id);
      }
    },
    get supported() { return adapter.supported; },
    get busy() { return busy || !!editor; },
    subscribe(listener) {
      const handler = event => listener(event.detail);
      events.addEventListener("change", handler);
      return () => events.removeEventListener("change", handler);
    },
    light(id) {
      const connection = entries.get(id)?.connection;
      return connection?.getState().status === "connected" ? controller(connection) : null;
    },
    state(id) {
      return retries.state(id) ?? entries.get(id)?.connection.getState() ?? { status: "disconnected" };
    },
    monitor(id, restore) {
      const connected = entries.get(id)?.connection.getState().status === "connected";
      monitored.set(id, { restore, failures: 0, recovering: false, automatic: connected });
      if (!connected) restoreMember(id);
    },
    stopMonitoring() {
      monitored.clear();
      retries.clear();
    },
    retry(id) {
      if (monitored.has(id) && retries.state(id)?.status === "failed") {
        monitored.get(id).automatic = false;
        restoreMember(id);
      }
    },
    retain(ids) {
      for (const id of new Set([...entries.keys(), ...monitored.keys()])) {
        if (!ids.has(id)) {
          cancelRestore(id);
          const connection = entries.get(id)?.connection;
          if (connection && connection.getState().status !== "disconnected") void retire(connection);
        }
      }
    },
    add() {
      return operation(async token => {
        // No await before requestDevice, to retain the click's user activation.
        const device = await adapter.requestDevice(registry.requestOptions());
        checkLifecycle(token);
        return device ? prepare(device, false, token) : null;
      });
    },
    reconnect(id, manual = false, zoneId = null) {
      return operation(async token => {
        find(repository.load(), id);
        const device = manual ? await adapter.requestDevice(registry.requestOptions()) : await adapter.restore(id);
        checkLifecycle(token);
        if (!device) return null;
        if (device.id !== id) {
          if (!manual || zoneId === null) throw new Error(t("selectSameDevice"));
          const replacement = settings.prepareReplacement(zoneId, id, device.id);
          return prepare(device, false, token, replacement);
        }
        if (monitored.has(id) && entries.get(id)?.connection.getState().status !== "connected") {
          monitored.get(id).automatic = false;
          restoreMember(id, device);
          return;
        }
        return prepare(device, false, token);
      });
    },
    correct(id) {
      return operation(async token => {
        find(repository.load(), id);
        const device = entries.get(id)?.device ?? await adapter.restore(id);
        return prepare(device, true, token);
      });
    },
    rename(id) {
      available();
      const baseline = find(repository.load(), id).name;
      let closed = false;
      return {
        kind: "deviceName", value: baseline,
        get dirty() { return this.value !== baseline; },
        save() {
          if (closed) throw new Error(t("closed"));
          const data = repository.load();
          const record = find(data, id);
          if (record.name !== baseline) throw new Error(t("deviceChanged"));
          record.name = this.value;
          const saved = repository.save(data);
          closed = true;
          emit();
          return saved;
        },
        discard() { closed = true; }
      };
    },
    prepareForget(id) {
      available();
      const baseline = find(repository.load(), id);
      let closed = false;
      return {
        kind: "forget", name: baseline.name, confirmed: false,
        get dirty() { return !closed && this.confirmed; },
        save() {
          if (closed) throw new Error(t("closed"));
          if (!this.confirmed) throw new Error(t("confirmForget"));
          const { saved } = commitForget(id, baseline);
          closed = true;
          return saved;
        },
        discard() { closed = true; }
      };
    },
    async forget(id) {
      await commitForget(id).cleanup;
    },
    async disconnect(id) { cancelRestore(id); await retire(entries.get(id)?.connection); emit(); },
    async disconnectAll() {
      lifecycle++;
      monitored.clear();
      retries.clear();
      const closing = [editor?.discard(), ...[...preparing].map(retire),
        ...[...entries.values()].map(entry => retire(entry.connection))];
      await Promise.all([...closing, pendingOperation?.catch(() => {})]);
    }
  };
}
