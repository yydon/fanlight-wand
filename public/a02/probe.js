import { choose, restore, connect, send } from "./ble.js";

const el = id => document.getElementById(id);
const bluetooth = navigator.bluetooth;
const supported = window.isSecureContext && typeof bluetooth?.requestDevice === "function";
const storageKey = () => "fanlight-wand.a02." + el("model").value;
let device, channel, busy = false;
let generation = 0;

function log(message) {
  const item = document.createElement("li");
  item.textContent = message;
  el("log").prepend(item);
}

function render() {
  el("connection").textContent = channel ? el("model").value + " 已連線" :
    busy ? "處理中…" : "尚未連線";
  for (const id of ["choose", "restore"]) el(id).disabled = !supported || busy || !!device;
  for (const id of ["blue", "off"]) el(id).disabled = busy || !channel;
  el("disconnect").disabled = !device;
  el("model").disabled = el("clear").disabled = busy || !!device;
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
    return localStorage.getItem(storageKey());
  } catch {
    log("無法讀取本機 ID，請手動選取。");
    return null;
  }
}

async function run(action) {
  if (busy) return;
  const token = ++generation;
  const model = el("model").value;
  busy = true;
  render();
  try {
    if (action === "blue" || action === "off") {
      await send(channel, model, action === "blue" ? 255 : 0);
      if (token === generation) log(model + (action === "blue" ? " 藍光" : " 熄燈") + "寫入完成，請目視確認。");
      return;
    }
    const baseline = storedId();
    const selected = action === "choose" ? await choose(bluetooth, model) : await restore(bluetooth, baseline);
    if (token !== generation) return;
    if (!selected) {
      log(model + " 無法取回或未有紀錄，請手動選取。");
      return;
    }
    device = selected;
    device.addEventListener("gattserverdisconnected", disconnect);
    render();
    if (baseline) log(model + (baseline === device.id ? " ID 相同" : " ID 不同，保留原紀錄"));
    const ready = await connect(selected, model);
    if (token !== generation) {
      if (device !== selected) selected.gatt.disconnect();
      return;
    }
    channel = ready;
    log(model + (action === "choose" ? " 手動選取成功" : " 已授權裝置取回成功"));
    if (!baseline && device.id) {
      try {
        localStorage.setItem(storageKey(), device.id);
        log(model + " 測試 ID 已保存");
      } catch {
        log("無法保存測試 ID");
      }
    }
  } catch (error) {
    if (token !== generation) return;
    if (!(action === "choose" && !device && error.name === "NotFoundError")) {
      log(model + " " + error.message + (action === "restore" ? "，請改用手動選取。" : ""));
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
    localStorage.removeItem(storageKey());
    log(el("model").value + " 測試 ID 已清除");
  } catch {
    log("無法清除測試 ID");
  }
};
window.addEventListener("pagehide", disconnect);
render();
if (!supported) log("請確認 HTTPS 與 Web Bluetooth 支援。");
log(typeof bluetooth?.getDevices === "function" ? "支援查詢授權裝置" : "無查詢介面，請手動選取。");

async function prepareOffline() {
  try {
    await navigator.serviceWorker.register("./sw.js");
    await navigator.serviceWorker.ready;
    el("cache").textContent = "準備完成";
  } catch {
    el("cache").textContent = "無法啟用";
  }
}
prepareOffline();
