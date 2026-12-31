import { t } from "../i18n/index.js";
import { button, iconButton } from "./home.js";

export function renderDeviceList(root, devices, manager, registry, actions) {
  root.replaceChildren();
  for (const device of devices) {
    const row = document.createElement("section");
    row.className = "device-card";
    row.setAttribute("aria-label", device.name);
    const title = document.createElement("h3");
    title.textContent = device.name;
    const heading = document.createElement("div");
    heading.className = "device-heading";
    heading.append(title);
    const summary = document.createElement("p");
    const state = manager.state(device.deviceId);
    summary.dataset.state = state.status;
    const label = registry.getProfile(device.profileId)?.name ?? device.profileId;
    summary.textContent = label + " · " + t("deviceState_" + state.status);
    if (state.status === "waiting") summary.textContent += " · " + t("retryCountdown", state);
    if (state.exhausted) summary.textContent += " · " + t(state.recovery ? "bleUncontrollable" : "checkPower");
    else if (state.error) summary.textContent += " · " + state.error.message;
    const controls = document.createElement("div");
    controls.className = "device-actions";
    function add(key, action, requiresBluetooth = false) {
      const control = button(t(key), action);
      control.disabled = manager.busy || (requiresBluetooth && (!manager.supported || state.status === "connecting"));
      controls.append(control);
      return control;
    }
    const identify = add("identify", () => actions.identify(device.deviceId));
    identify.disabled ||= state.status !== "connected";
    if (actions.disconnect && state.status === "connected") {
      add("disconnect", () => actions.disconnect(device.deviceId));
    } else {
      if (actions.retry && state.status === "failed" &&
          !["permission", "notAuthorized", "lookupUnavailable", "unsupported"].includes(state.error?.code)) {
        add("deviceReconnect", () => actions.retry(device.deviceId), true);
      }
      if (actions.reconnect) add("deviceReconnect", () => actions.reconnect(device.deviceId), true);
      add("deviceManual", () => actions.manual(device.deviceId), true);
    }
    if (actions.rename) {
      const rename = iconButton("pencil", t("rename"), () => actions.rename(device.deviceId));
      const forget = iconButton("trash", t("forgetDevice"), () => actions.forget(device));
      const correct = iconButton("wrench", t("correctModel"), () => actions.correct(device.deviceId));
      rename.disabled = forget.disabled = manager.busy;
      correct.disabled = manager.busy || !manager.supported || state.status === "connecting";
      heading.append(rename, forget, correct);
    }
    row.append(heading, summary, controls);
    root.append(row);
  }
}

export function renderDeviceEditor(root, draft, actions) {
  root.innerHTML = `<h1></h1><form><section><label></label></section><div class="actions"></div></form>`;
  if (draft.kind === "forget") {
    root.querySelector("h1").textContent = t("forgetDevice");
    const label = root.querySelector("label");
    const prompt = document.createElement("p");
    prompt.textContent = t("forgetPrompt", { name: draft.name });
    label.before(prompt);
    const confirm = document.createElement("input");
    confirm.type = "checkbox";
    confirm.checked = draft.confirmed;
    label.append(confirm, t("confirmForget"));
    const save = button(t("save"), actions.save, "danger");
    save.disabled = !draft.confirmed;
    confirm.onchange = () => {
      draft.confirmed = confirm.checked;
      save.disabled = !draft.confirmed;
    };
    root.querySelector(".actions").append(button(t("cancel"), actions.back), save);
    return;
  }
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
    info.textContent = t(draft.disconnected ? "testDisconnected" : draft.needsConfirmation ? "candidateHint" : "uniqueModelHint");
    const colorLabel = document.createElement("label");
    colorLabel.append(t("testColorLabel"));
    const color = document.createElement("input");
    color.type = "color";
    color.value = draft.testHex ?? "#0000ff";
    color.oninput = () => {
      draft.testHex = color.value;
      confirm.checked = draft.value.confirmed;
      confirm.disabled = !draft.tested;
      if (!draft.tested) result.textContent = "";
      update();
    };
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
  if (draft.replacement) {
    root.querySelector("h1").textContent = t("replaceDevice");
    const summary = document.createElement("section");
    const message = document.createElement("p");
    message.textContent = t("replacementSummary", draft.replacement);
    summary.append(message);
    form.prepend(summary);
    const label = document.createElement("label");
    const confirm = document.createElement("input");
    confirm.type = "checkbox";
    confirm.checked = draft.replaceConfirmed;
    confirm.onchange = () => { draft.replaceConfirmed = confirm.checked; update(); };
    label.append(confirm, t("confirmReplacement"));
    form.querySelector(".actions").before(label);
    if (draft.correcting) hint.textContent = t("reuseDevice");
  }
  form.querySelector(".actions").append(button(t("cancel"), actions.back), save);
  form.onsubmit = event => { event.preventDefault(); if (!save.disabled) actions.save(); };
  update();
}
