import { renderReleaseNotes } from "./ui/release-notes.js";
import { addCredits } from "./ui/credits.js";
import release from "./release.js";
import { showReleaseNotice, watchUpdates, currentVersionHash } from "./app/updates.js";
import { prepareOffline } from "./app/offline.js";
import { hasAdGuard } from "./app/content-filter.js";
import { t, setupLanguage } from "./i18n/index.js";
import { createSettingsRepository } from "./storage/repository.js";
import { createSettings } from "./app/settings.js";
import { createNavigation } from "./app/navigation.js";
import { renderHelp, renderHome, renderOrder } from "./ui/home.js";
import { renderQrImport } from "./ui/qr-import.js";
import { renderTemplatePicker } from "./ui/template-picker.js";
import { renderZoneEditor } from "./ui/zone-editor.js";
import { renderDeviceList, renderDeviceEditor } from "./ui/device-list.js";
import { createBluetoothAdapter } from "./bluetooth/adapter.js";
import { createRegistry } from "./bluetooth/registry.js";
import { createSession } from "./app/session.js";
import { createPreview } from "./app/preview.js";
import { presetScreen, refreshPreview, renderPresetEditor } from "./ui/preset-editor.js";
import { renderControl } from "./ui/control.js";
import { createDevices } from "./app/devices.js";

function showCheck(id, passed, label) {
  const result = document.getElementById(id);
  result.dataset.ok = String(passed);
  result.textContent = label;
}

const secure = window.isSecureContext;
const hasBluetooth = typeof navigator.bluetooth?.requestDevice === "function";

function renderChecks() {
  showCheck("secure", secure, secure ? t("enabled") : t("disabled"));
  showCheck("bluetooth", hasBluetooth, hasBluetooth ? t("available") : t("missing"));

  const statusElement = document.getElementById("status");
  if (!secure) {
    statusElement.textContent = t("insecure");
  } else if (!hasBluetooth) {
    statusElement.textContent = t("unsupported");
  } else {
    statusElement.textContent = t("detected");
  }
}

const root = document.getElementById("app");
const errorBox = document.getElementById("error");
const registry = createRegistry();
const adapter = createBluetoothAdapter();
const repository = createSettingsRepository({ profileName: id => registry.getProfile(id)?.name ?? id.toUpperCase() });
const settings = createSettings(repository);
const deviceManager = createDevices({ repository, adapter, registry, settings });
const navigation = createNavigation({ render: page => page && attempt(() => render(page)) });

function attempt(action) {
  errorBox.textContent = "";
  function failed(error) {
    if (error.code === "cancelled") return;
    errorBox.textContent = error.message;
    errorBox.scrollIntoView({ block: "nearest" });
  }
  try {
    const result = action();
    if (result?.then) return result.catch(failed);
    return result;
  } catch (error) {
    failed(error);
  }
}

function deviceAction(action) {
  const page = navigation.current;
  return attempt(async () => {
    const result = await action();
    if (result?.kind === "device") {
      if (navigation.current !== page) { await result.discard(); return; }
      openScreen({ type: "device" }, result);
    } else if (navigation.current === page) render(page);
  });
}

let session = null;
const identify = id => attempt(() => deviceManager.light(id)?.identify());

function refreshDeviceList() {
  const screen = navigation.current?.screen;
  if (screen?.type === "presets") return refreshPreview(root, screen.preview);
  for (const button of root.querySelectorAll("[data-identify]")) {
    const state = deviceManager.state(button.dataset.identify);
    button.disabled = deviceManager.busy || state.status !== "connected";
    button.textContent = t("identify") + " · " + t("deviceState_" + state.status);
  }
  if (screen?.type === "zone") {
    if (!root.querySelector(".zone-devices")) return;
    const { devices, zones } = settings.load();
    const zone = zones.find(item => item.id === screen.id);
    if (!zone) return;
    const add = root.querySelector('[data-bluetooth="true"]');
    if (add) add.disabled = !adapter.supported || deviceManager.busy;
    const connected = zone.deviceIds.filter(id => deviceManager.state(id).status === "connected");
    root.querySelector(".connection-count").textContent = t("connectionCount", {
      count: connected.length, total: zone.deviceIds.length
    });
    const members = zone.deviceIds.map(id => devices.find(device => device.deviceId === id));
    renderDeviceList(root.querySelector(".zone-devices"), members, deviceManager, registry, {
      identify,
      retry: id => deviceManager.retry(id),
      manual: id => deviceAction(() => deviceManager.reconnect(id, true, zone.id))
    });
    return;
  }
  if (screen?.type !== "home" || !root.querySelector(".saved-devices")) return;
  renderDeviceList(root.querySelector(".saved-devices"), settings.load().devices, deviceManager, registry, {
    identify,
    reconnect: id => deviceAction(() => deviceManager.reconnect(id)),
    manual: id => deviceAction(() => deviceManager.reconnect(id, true)),
    correct: id => deviceAction(() => deviceManager.correct(id)),
    rename: id => attempt(() => openScreen({ type: "deviceName" }, deviceManager.rename(id))),
    disconnect: id => attempt(() => deviceManager.disconnect(id)),
    forget: device => attempt(() => openScreen({ type: "forget" }, deviceManager.prepareForget(device.deviceId)))
  });
  for (const control of root.querySelectorAll('[data-bluetooth="true"]')) {
    control.disabled = !adapter.supported || deviceManager.busy;
  }
  const disconnectAll = root.querySelector('[data-disconnect-all]');
  if (disconnectAll) disconnectAll.disabled = deviceManager.busy ||
    !settings.load().devices.some(device => deviceManager.state(device.deviceId).status === "connected");
}
deviceManager.subscribe(({ error }) => {
  if (error) errorBox.textContent = error.message;
  const page = navigation.current;
  if (page?.screen.type === "device" && page.draft.disconnected && !page.draft.testing) {
    attempt(() => render(page));
  }
  try { refreshDeviceList(); } catch (cause) { errorBox.textContent = cause.message; }
});
function resumePage() {
  if (document.hidden) return;
  try { deviceManager.resume(); } catch (error) { errorBox.textContent = error.message; }
}
if (document.hidden) deviceManager.suspend();
document.addEventListener("visibilitychange", () => {
  if (document.hidden) { stopScanner?.(); deviceManager.suspend(); }
  else resumePage();
});
document.addEventListener("freeze", () => deviceManager.suspend());
document.addEventListener("resume", resumePage);
window.addEventListener("focus", resumePage);
window.addEventListener("pageshow", resumePage);
window.addEventListener("pagehide", event => {
  stopScanner?.();
  if (event.persisted) return deviceManager.suspend();
  if (session) session.leave();
  void deviceManager.disconnectAll();
  session = null;
});

// The probe keeps one baseline per model. Only an explicit save imports it.
function probeCandidates(devices) {
  return registry.listProfiles().flatMap(({ id, name: model }) => {
    const deviceId = localStorage.getItem("fanlight-wand.a02." + model);
    if (!deviceId || devices.some(device => device.deviceId === deviceId)) return [];
    return [{ deviceId, profileId: id }];
  });
}

function remember(candidate) {
  attempt(() => {
    const data = settings.load();
    if (!probeCandidates(data.devices).some(d =>
      d.deviceId === candidate.deviceId && d.profileId === candidate.profileId)) {
      throw new Error(t("changed"));
    }
    data.devices.push(candidate);
    repository.save(data);
    render(navigation.current);
  });
}

function openScreen(screen, draft) {
  history.pushState({ depth: depth + 1 }, "");
  depth++;
  navigation.open(screen, draft);
}

function editPresets(draft, ids) {
  const preview = createPreview({ devices: deviceManager, ids, session, draft });
  const screen = presetScreen(draft);
  screen.preview = preview;
  openScreen(screen, {
    value: draft.value,
    get dirty() { return draft.dirty; },
    save() {
      const result = draft.save();
      preview.commit();
      return result;
    },
    discard() {
      preview.cancel();
      draft.discard();
    }
  });
}

function save() {
  attempt(() => {
    const page = navigation.current;
    const imported = page.screen.type === "new" && page.screen.imported;
    try {
      navigation.save({ toRoot: !!imported });
    } catch (error) {
      if (imported) render(page);
      throw error;
    }
    if (imported) {
      const distance = depth;
      depth = 0;
      history.go(-distance);
      return;
    }
    // The draft has already been popped by save().
    depth--;
    history.back();
  });
}

let stopScanner;
function render({ screen, draft }) {
  stopScanner?.();
  stopScanner = null;
  const { devices, zones } = settings.load();
  const back = () => history.back();
  const actions = { back, save, identify };
  if (screen.type === "home") {
    session?.leave();
    session = null;
    renderHome(root, { devices, zones }, {
      help: () => openScreen({ type: "help" }),
      remember,
      addDevice: () => deviceAction(() => deviceManager.add()),
      canConnect: adapter.supported && !deviceManager.busy,
      disconnectAll: () => attempt(() => deviceManager.disconnectAll()),
      manage: () => attempt(() => openScreen({ type: "order" }, settings.editZoneList())),
      create: () => attempt(() => openScreen({ type: "new" }, settings.newZone())),
      qr: () => openScreen({ type: "qr" }),
      templates: () => openScreen({ type: "templates" }),
      select: id => openScreen({ type: "zone", id })
    }, probeCandidates(devices), registry);
    refreshDeviceList();
  } else if (screen.type === "qr") {
    stopScanner = renderQrImport(root, screen, {
      back, hasDevices: devices.length > 0,
      use: palette => attempt(() => {
        const draft = settings.newZoneFromQR(palette);
        openScreen({ type: "new", imported: true }, draft);
      })
    });
  } else if (screen.type === "templates" || screen.type === "template") {
    renderTemplatePicker(root, screen.id, {
      back, hasDevices: devices.length > 0,
      select: id => openScreen({ type: "template", id }),
      use: id => attempt(() => {
        if (navigation.current.screen !== screen) return;
        try {
          const draft = settings.newZoneFromTemplate(id);
          openScreen({ type: "new", imported: true }, draft);
        } catch (error) {
          render(navigation.current);
          throw error;
        }
      }),
      home: () => history.go(-depth)
    });
  } else if (screen.type === "help") {
    renderHelp(root, back);
  } else if (screen.type === "order") {
    renderOrder(root, zones, draft, actions);
  } else if (screen.type === "zone") {
    const zone = zones.find(z => z.id === screen.id);
    if (!zone) throw new Error(t("removed"));
    const edit = field => attempt(() => openScreen({ type: field }, settings.editZone(zone.id, field)));
    if (session) session.update(zone);
    else session = createSession({ devices: deviceManager, settings, zone });
    renderControl(root, zone, session, {
      hasDevices: devices.length > 0,
      addDevice: () => deviceAction(() => deviceManager.add()),
      back, rename: () => edit("name"), members: () => edit("deviceIds"),
      presets: () => attempt(() => editPresets(settings.editZone(zone.id, "presets"), zone.deviceIds)) });
    refreshDeviceList();
  } else if (screen.type === "presets") {
    renderPresetEditor(root, screen, draft, actions);
  } else if (["device", "deviceName", "forget"].includes(screen.type)) {
    renderDeviceEditor(root, draft, { ...actions,
      refresh: () => render(navigation.current),
      test: hex => attempt(async () => {
        const page = navigation.current;
        const pending = draft.test(hex);
        render(page);
        try { await pending; }
        finally { if (navigation.current === page) render(page); }
      })
    });
  } else {
    renderZoneEditor(root, screen.type, draft, devices, {
      ...actions, presets: () => editPresets(draft.editField("presets"), draft.value.deviceIds)
    });
    refreshDeviceList();
  }
  document.getElementById("home-footer").hidden = screen.type !== "home";
  document.getElementById("checks").hidden = screen.type !== "home";
  root.querySelector("h1").tabIndex = -1;
  root.querySelector("h1").focus({ preventScroll: true });
  window.scrollTo(0, 0);
}

let depth = 0;
history.replaceState({ depth }, "");
for (const element of document.querySelectorAll("[data-release-info]")) {
  element.textContent = `v${release.version} · ${release.date}`;
}
addCredits(document.getElementById("home-footer"));
setupLanguage(() => {
  renderReleaseNotes(document.getElementById("release-notes"), release.notes[document.documentElement.lang]);
  renderChecks();
  if (navigation.current) attempt(() => render(navigation.current));
});

function leaveForUpdate() {
  if (!navigation.leaveAll()) return false;
  session?.leave();
  session = null;
  void deviceManager.disconnectAll();
  depth = 0;
  history.replaceState({ depth }, "");
  navigation.open({ type: "home" });
  return true;
}

async function start() {
  let hash;
  function showHash() {
    if (typeof hash === "string" && /^[a-f0-9]{6,}$/.test(hash)) {
      document.getElementById("app-version").textContent =
        `v${release.version} (${hash.slice(0, 6)}) · ${release.date}`;
    }
  }
  try {
    hash = await showReleaseNotice();
    showHash();
  } catch {
    errorBox.textContent = t("updateError");
  }
  document.querySelector("main").hidden = false;
  navigation.open({ type: "home" });

  const registration = await prepareOffline();
  if (!hash) {
    try {
      hash = await currentVersionHash(registration);
      showHash();
    } catch { /* Keep release information visible when the worker is unavailable. */ }
  }
  const ready = !!registration;
  const key = ready ? "ready" : "unavailable";
  document.getElementById("offline").dataset.i18n = key;
  showCheck("offline", ready, t(key));
  if (ready || hasAdGuard()) watchUpdates(registration || null, leaveForUpdate);
}
start();

window.addEventListener("popstate", event => {
  const target = event.state?.depth ?? 0;
  if (target > depth) {
    // Discarded editors must not be resurrected by Forward.
    history.back();
    return;
  }
  while (depth > target) {
    if (!navigation.back()) {
      history.pushState({ depth }, "");
      break;
    }
    depth--;
  }
});
