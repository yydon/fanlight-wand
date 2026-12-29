import { t } from "../i18n/index.js";
import { button } from "./home.js";

export function renderZoneEditor(root, field, draft, devices, actions) {
  const creating = field === "new";
  if (creating && draft.availableDevices) devices = draft.availableDevices;
  const invalidIds = creating ? (draft.invalidDeviceIds ?? []) : [];
  root.innerHTML = `<h1></h1><form>
    <section><label>${t("groupName")}<input type="text" placeholder="${t("example")}" required></label></section>
    <section><h2>${t("chooseMembers")}</h2><p>${t("chooseHint")}</p></section>
    <div class="actions"></div></form>`;
  root.querySelector("h1").textContent = creating ? t("newGroup") : field === "name" ? t("rename") : t("editMembers");
  const [nameArea, memberArea] = root.querySelectorAll("section");
  const input = nameArea.querySelector("input");
  const members = creating ? draft.value.deviceIds : draft.value;
  const save = button(t("save"), null, "primary");
  save.type = "submit";
  const form = root.querySelector("form");
  form.querySelector(".actions").append(button(t("cancel"), actions.back), save);
  if (creating) {
    const count = draft.value.presets.length;
    const label = t(count === 1 ? "presetsOne" : "presetsOther", { count });
    const section = document.createElement("section");
    const summary = document.createElement("p");
    summary.textContent = label;
    section.append(summary, button(t(count ? "editPresets" : "addPreset"), actions.presets, "manage-presets"));
    memberArea.after(section);
  }
  function update() {
    save.disabled = !draft.dirty || (field !== "deviceIds" && !input.value.trim()) ||
      (field !== "name" && (!members.length || members.some(id => invalidIds.includes(id))));
  }
  if (field === "deviceIds") nameArea.remove();
  else {
    input.value = creating ? draft.value.name : draft.value;
    input.oninput = () => {
      if (creating) draft.value.name = input.value;
      else draft.value = input.value;
      update();
    };
  }
  if (field === "name") memberArea.remove();
  else {
    if (!devices.length) memberArea.querySelector("p").textContent =
      t("noDevices");
    for (const device of devices) {
      const label = document.createElement("label");
      const check = document.createElement("input");
      check.type = "checkbox";
      check.checked = members.includes(device.deviceId);
      check.onchange = () => {
        const index = members.indexOf(device.deviceId);
        if (check.checked && index < 0) members.push(device.deviceId);
        if (!check.checked && index >= 0) members.splice(index, 1);
        update();
      };
      label.append(check, device.name);
      memberArea.append(label);
      if (!creating) {
        const identify = button(t("identify"), () => actions.identify(device.deviceId));
        identify.dataset.identify = device.deviceId;
        identify.setAttribute("aria-label", t("identify") + " " + device.name);
        memberArea.append(identify);
      }
    }
    for (const id of invalidIds) {
      const row = document.createElement("div");
      row.className = "invalid-member";
      const message = document.createElement("p");
      message.textContent = t("templateInvalidMember", { id });
      row.append(message, button(t("removeInvalidMember"), () => {
        const index = members.indexOf(id);
        if (index >= 0) members.splice(index, 1);
        row.remove();
        update();
      }));
      memberArea.append(row);
    }
  }
  form.onsubmit = event => {
    event.preventDefault();
    if (!save.disabled) actions.save();
  };
  update();
}
