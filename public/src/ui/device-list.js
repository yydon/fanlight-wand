import { t } from "../i18n/index.js";
import { button } from "./home.js";

export function renderDeviceList(root, devices, manager, registry, actions) {
  root.replaceChildren();
  for (const device of devices) {
    const row = document.createElement("section");
    row.className = "device-card";
    row.setAttribute("aria-label", device.name);
    const title = document.createElement("h3");
    title.textContent = device.name;
    const summary = document.createElement("p");
    const state = manager.state(device.deviceId);
    const label = registry.getProfile(device.profileId)?.name ?? device.profileId;
    summary.textContent = label + " · " + t("deviceState_" + state.status);
    const controls = document.createElement("div");
    controls.className = "device-actions";
    function add(key, action, requiresBluetooth = false) {
      const control = button(t(key), action);
      control.disabled = manager.busy || (requiresBluetooth && !manager.supported);
      controls.append(control);
    }
    if (state.status === "connected") add("disconnect", () => actions.disconnect(device.deviceId));
    else {
      add("deviceReconnect", () => actions.reconnect(device.deviceId), true);
      add("deviceManual", () => actions.manual(device.deviceId), true);
    }
    add("rename", () => actions.rename(device.deviceId));
    add("correctModel", () => actions.correct(device.deviceId), true);
    add("forgetDevice", () => actions.forget(device));
    row.append(title, summary, controls);
    root.append(row);
  }
}

export function renderDeviceEditor(root, draft, actions) {
  root.innerHTML = `<h1></h1><form><section><label></label></section><div class="actions"></div></form>`;
  const renaming = draft.kind === "deviceName";
  root.querySelector("h1").textContent = t(renaming ? "renameDevice" : "setupDevice");
  const form = root.querySelector("form");
  const nameLabel = form.querySelector("label");
  nameLabel.append(t("displayName"));
  const name = document.createElement("input");
  name.type = "text";
  name.autocomplete = "off";
  name.value = renaming ? draft.value : draft.value.name;
  name.disabled = !renaming && draft.correcting;
  nameLabel.append(name);
  const hint = document.createElement("p");
  hint.textContent = t("autoDeviceName");
  nameLabel.after(hint);
  const save = button(t("save"), null, "primary");
  save.type = "submit";
  const update = () => { save.disabled = renaming ? !draft.dirty : !draft.canSave; };
  name.oninput = () => {
    if (renaming) draft.value = name.value;
    else draft.value.name = name.value;
    update();
  };
  if (!renaming) {
    const section = document.createElement("section");
    const label = document.createElement("label");
    label.append(t("model"));
    const select = document.createElement("select");
    const blank = new Option(t("chooseModel"), "");
    blank.disabled = true;
    select.add(blank);
    for (const profile of draft.candidates) select.add(new Option(profile.name, profile.id));
    select.value = draft.value.profileId;
    select.disabled = !draft.needsConfirmation || draft.testing;
    label.append(select);
    const info = document.createElement("p");
    info.textContent = t(draft.needsConfirmation ? "candidateHint" : "uniqueModelHint");
    const colorLabel = document.createElement("label");
    colorLabel.append(t("testColorLabel"));
    const color = document.createElement("input");
    color.type = "color";
    color.value = draft.testHex ?? "#0000ff";
    color.oninput = () => { draft.testHex = color.value; };
    color.disabled = draft.testing;
    colorLabel.append(color);
    const test = button(t(draft.testing ? "busy" : "testColor"), () => actions.test(color.value));
    test.disabled = draft.testing || !draft.value.profileId;
    const result = document.createElement("p");
    result.setAttribute("role", "status");
    result.textContent = draft.tested ? t("testColorSent") : "";
    const confirmLabel = document.createElement("label");
    const confirm = document.createElement("input");
    confirm.type = "checkbox";
    confirm.checked = draft.value.confirmed;
    confirm.disabled = !draft.tested || draft.testing;
    confirm.onchange = () => { draft.value.confirmed = confirm.checked; update(); };
    confirmLabel.append(confirm, t("confirmModel"));
    confirmLabel.hidden = !draft.needsConfirmation;
    select.onchange = () => { draft.select(select.value); actions.refresh(); };
    section.append(label, info, colorLabel, test, result, confirmLabel);
    form.querySelector(".actions").before(section);
  }
  form.querySelector(".actions").append(button(t("cancel"), actions.back), save);
  form.onsubmit = event => { event.preventDefault(); if (!save.disabled) actions.save(); };
  update();
}
