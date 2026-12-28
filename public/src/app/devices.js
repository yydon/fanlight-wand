import { t } from "../i18n/index.js";
import { zonesUsingDevice } from "../domain/rules.js";
import { toRgb } from "../domain/color.js";
import { createConnection, ConnectionError } from "../bluetooth/connection.js";

export class DeviceInUseError extends Error {
  constructor(zones) {
    super(t("deviceInUse", { zones: zones.map(zone => zone.name).join(t("separator")) }));
    this.name = "DeviceInUseError";
    this.zones = zones.map(({ id, name }) => ({ id, name }));
  }
}

// Owns committed connections by device ID. An editor's connection stays private
// until storage succeeds, even after an explicit candidate test has enabled it.
export function createDevices({ repository, adapter, registry }) {
  const entries = new Map(), events = new EventTarget();
  let busy = false, editor = null;
  let lifecycle = 0, pendingOperation = null;
  const preparing = new Set();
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
  function adopt(device, connection) {
    entries.get(device.id)?.unsubscribe();
    const entry = { device, connection, unsubscribe: connection.subscribe(() => emit()) };
    entries.set(device.id, entry);
  }
  async function retire(connection) {
    try { await connection?.disconnect(); } catch (error) { emit(error); }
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

  async function prepare(device, correction = false, token = lifecycle) {
    checkLifecycle(token);
    const record = repository.load().devices.find(item => item.deviceId === device.id);
    if (correction && !record) throw new Error(t("deviceRemoved"));
    const previous = entries.get(device.id);
    const wasConnected = previous?.connection.getState().status === "connected";
    if (wasConnected && !correction && previous.connection.getState().profileId === record?.profileId) {
      return { reused: true, deviceId: device.id };
    }
    await retire(previous?.connection);
    checkLifecycle(token);
    let connection = make(device, record?.profileId, correction);
    preparing.add(connection);
    let state;
    try { state = await connection.connect(); checkLifecycle(token); }
    catch (error) {
      await retire(connection);
      if (wasConnected && token === lifecycle) await previous.connection.connect().catch(emit);
      throw error;
    } finally { preparing.delete(connection); }
    if (record && !correction && state.status === "connected") {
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
    const draft = {
      kind: "device", deviceId: device.id, value, candidates, needsConfirmation, correcting: !!record,
      get dirty() { return !closed; }, // Leaving also releases the temporary connection.
      get testing() { return testing; },
      get tested() { return tested === value.profileId; },
      get canSave() {
        return !closed && !testing && connection.getState().status === "connected" &&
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
        const rgb = toRgb(hex);
        const profileId = value.profileId;
        if (!candidates.some(profile => profile.id === profileId)) throw new Error(t("bleInvalidCandidate"));
        value.confirmed = false;
        tested = null;
        testing = true;
        working = (async () => {
          try {
            if (connection.getState().status !== "connected" || connection.getState().profileId !== profileId) {
              await retire(connection);
              check();
              connection = make(device, null, true);
              await connection.connect();
              check();
              await connection.confirmProfile(profileId);
            }
            check();
            const session = connection.getSession();
            const packet = await session.protocol.encodeColor(rgb);
            check();
            await session.channel.write(packet);
            check();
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
        if (!draft.canSave) throw new Error(t("testAndConfirm"));
        const data = repository.load();
        const current = data.devices.find(item => item.deviceId === device.id);
        // Do not resurrect a deleted record or overwrite a concurrent model/name edit.
        if (baseline ? !current || current.profileId !== baseline.profileId || current.name !== baseline.name : current) {
          throw new Error(t("deviceChanged"));
        }
        const next = { deviceId: device.id, profileId: value.profileId,
          bluetoothName: device.name ?? null, name: current ? current.name : value.name };
        if (current) Object.assign(current, next);
        else data.devices.push(next);
        const saved = repository.save(data); // Failure leaves editor and original data intact.
        closed = true;
        editor = null;
        adopt(device, connection);
        emit();
        return saved;
      },
      discard() {
        if (closed) return discarding ?? Promise.resolve();
        closed = true;
        busy = true;
        // Invalidate the active attempt immediately, then wait for a pending test
        // before restoring the old owner. No two owners can connect concurrently.
        const closing = retire(connection);
        discarding = (async () => {
          try {
            await Promise.all([closing, working?.catch(() => {})]);
            await retire(connection);
            const current = repository.load().devices.find(item => item.deviceId === device.id);
            if (token === lifecycle && wasConnected && current?.profileId === baseline?.profileId) {
              await previous.connection.connect();
            }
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
    get supported() { return adapter.supported; },
    get busy() { return busy || !!editor; },
    subscribe(listener) {
      const handler = event => listener(event.detail);
      events.addEventListener("change", handler);
      return () => events.removeEventListener("change", handler);
    },
    state(id) { return entries.get(id)?.connection.getState() ?? { status: "disconnected" }; },
    add() {
      return operation(async token => {
        // No await before requestDevice, to retain the click's user activation.
        const device = await adapter.requestDevice(registry.requestOptions());
        checkLifecycle(token);
        return device ? prepare(device, false, token) : null;
      });
    },
    reconnect(id, manual = false) {
      return operation(async token => {
        find(repository.load(), id);
        const device = manual ? await adapter.requestDevice(registry.requestOptions()) : await adapter.restore(id);
        checkLifecycle(token);
        if (!device) return null;
        if (device.id !== id) throw new Error(t("selectSameDevice"));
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
    async forget(id) {
      available();
      const data = repository.load();
      find(data, id);
      const zones = zonesUsingDevice(data.zones, id);
      if (zones.length) throw new DeviceInUseError(zones);
      data.devices = data.devices.filter(item => item.deviceId !== id);
      repository.save(data);
      const entry = entries.get(id);
      entry?.unsubscribe();
      entries.delete(id);
      emit();
      await retire(entry?.connection);
    },
    async disconnect(id) { await retire(entries.get(id)?.connection); emit(); },
    async disconnectAll() {
      lifecycle++;
      const closing = [editor?.discard(), ...[...preparing].map(retire),
        ...[...entries.values()].map(entry => retire(entry.connection))];
      await Promise.all([...closing, pendingOperation?.catch(() => {})]);
    }
  };
}
