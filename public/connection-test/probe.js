import { addCredits } from "../src/ui/credits.js";
import { t, setupLanguage } from "../src/i18n/index.js";
import { choose, restore, connect, send, describe } from "./ble.js";

const el = id => document.getElementById(id);
const bluetooth = navigator.bluetooth;
const supported = window.isSecureContext && typeof bluetooth?.requestDevice === "function";
const storageKey = () => "fanlight-wand.a02." + model;
const lastKey = "fanlight-wand.a02.last";
let device, channel, model = "", details = null, busy = false;
let generation = 0;

const messages = [];
function log(key, model, detail) {
  const item = document.createElement("li");
  const update = () => {
    item.textContent = detail ? [model, detail, key && t(key)].filter(Boolean).join(" ") : t(key, { model });
  };
  messages.push(update);
  update();
  el("log").prepend(item);
}

function render() {
  el("connection").textContent = channel ? t("connected", { model }) :
    busy ? t("busy") : t("disconnected");
  for (const id of ["choose", "restore"]) el(id).disabled = !supported || busy || !!device;
  for (const id of ["blue", "off"]) el(id).disabled = busy || !channel;
  el("disconnect").disabled = !device;
  el("clear").disabled = busy || !!device;
  el("device-details").hidden = !details;
  if (details) el("device-details").textContent = [
    t("probeDeviceName") + ": " + (details.name || t("probeUnavailable")),
    ...(details.services.length ? details.services.flatMap(service => [
      "Service UUID: " + service.uuid,
      "  Characteristic UUID: " + (service.characteristics?.join(", ") || t("probeUnavailable"))
    ]) : ["Service UUID: " + t("probeUnavailable"),
      "Characteristic UUID: " + t("probeUnavailable")]),
    t("probeUuidHelp")
  ].join("\n");
}

function disconnect() {
  generation++;
  const previous = device;
  device = channel = null;
  busy = false;
  previous?.removeEventListener("gattserverdisconnected", disconnect);
  previous?.gatt?.disconnect();
  render();
}

function storedId() {
  try {
    return localStorage.getItem(lastKey);
  } catch {
    log("readId");
    return null;
  }
}

async function run(action) {
  if (busy) return;
  const token = ++generation;

  busy = true;
  render();
  try {
    if (action === "blue" || action === "off") {
      await send(channel, model, action === "blue" ? 255 : 0);
      if (token === generation) log(action === "blue" ? "sentBlue" : "sentOff", model);
      return;
    }
    model = "";
    const baseline = storedId();
    const selected = action === "choose" ? await choose(bluetooth) : await restore(bluetooth, baseline);
    if (token !== generation) return;
    if (!selected) {
      log("noRecord", model);
      return;
    }
    details = { name: selected.name, services: [] };
    device = selected;
    device.addEventListener("gattserverdisconnected", disconnect);
    render();
    if (baseline) log(baseline === device.id ? "same" : "different", selected.name || "");
    let ready;
    try {
      ready = await connect(selected, () => token === generation);
    } catch (error) {
      if (token === generation) {
        const info = await describe(selected);
        if (token === generation) details = info;
      }
      throw error;
    }
    if (token !== generation) {
      if (device !== selected) selected.gatt.disconnect();
      return;
    }
    channel = ready.channel;
    model = ready.model;
    details = null;
    log(action === "choose" ? "chosen" : "restored", model);
    if (device.id) {
      try {
        if (!localStorage.getItem(storageKey())) localStorage.setItem(storageKey(), device.id);
        if (!baseline) {
          localStorage.setItem(lastKey, device.id);
          log("saved", model);
        }
      } catch {
        log("failedSave");
      }
    }
  } catch (error) {
    if (token !== generation) return;
    if (!(action === "choose" && !device && error.name === "NotFoundError")) {
      log(action === "restore" ? "manual" : null, model, error.message);
    }
    if (!channel) disconnect();
  } finally {
    if (token === generation) {
      busy = false;
      render();
    }
  }
}

for (const id of ["choose", "restore", "blue", "off"]) el(id).onclick = () => run(id);
el("disconnect").onclick = disconnect;
el("clear").onclick = () => {
  try {
    localStorage.removeItem(lastKey);
    log("cleared", "");
  } catch {
    log("failedClear");
  }
};
window.addEventListener("pagehide", disconnect);
addCredits(document.querySelector("footer"));
setupLanguage(() => {
  render();
  for (const update of messages) update();
});
if (!supported) log("checkSupport");
log(typeof bluetooth?.getDevices === "function" ? "lookup" : "noLookup");

async function prepareOffline() {
  try {
    await navigator.serviceWorker.register("./sw.js");
    await navigator.serviceWorker.ready;
    el("cache").dataset.i18n = "ready";
  } catch {
    el("cache").dataset.i18n = "unavailable";
  }
  el("cache").textContent = t(el("cache").dataset.i18n);
}
prepareOffline();
