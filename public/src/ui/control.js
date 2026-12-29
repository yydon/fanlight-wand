import { t } from "../i18n/index.js";
import { presetLabel } from "../domain/rules.js";
import { button } from "./home.js";

export function renderControl(root, zone, session, actions) {
  root.innerHTML = `
    <div class="bar"><h1></h1><span class="connection-count" role="status"></span></div>
    <section><h2>${t("presets")}</h2><div class="preset-grid"></div></section>
    <section class="members"><h2>${t("members")}</h2><div class="zone-devices"></div></section>
    <div class="actions"></div><div class="off-bar"></div>`;
  root.querySelector("h1").textContent = zone.name;
  root.prepend(button(t("back"), actions.back, "quiet"));
  const grid = root.querySelector(".preset-grid");
  if (!zone.presets.length) grid.textContent = t("none");
  const off = button(t("allOff"), () => {
    session.off();
    highlight();
  });
  root.querySelector(".off-bar").append(off);
  const buttons = zone.presets.map(preset => {
    const control = button("", () => {
      session.select(preset.id);
      highlight();
    });
    control.style.setProperty("--color", preset.hex);
    const name = document.createElement("strong");
    name.textContent = presetLabel(preset);
    const brightness = document.createElement("small");
    brightness.textContent = preset.brightness + "%";
    control.append(name, brightness);
    grid.append(control);
    return control;
  });
  function highlight() {
    buttons.forEach((control, i) => control.setAttribute("aria-pressed", session.selectedId === zone.presets[i].id));
    off.setAttribute("aria-pressed", session.target.kind === "off");
  }
  highlight();

  const controls = root.querySelector(".actions");
  controls.append(button(t("rename"), actions.rename));
  if (!zone.deviceIds.length) {
    const section = root.querySelector(".members");
    const hint = document.createElement("p");
    hint.textContent = t(actions.hasDevices ? "selectForGroup" : "addForGroup");
    section.append(hint);
    if (!actions.hasDevices) {
      const add = button(t("addDevice"), actions.addDevice, "primary");
      add.dataset.bluetooth = "true";
      section.append(add);
    }
  }
  if (actions.hasDevices) controls.append(button(t("editMembers"), actions.members));
}
