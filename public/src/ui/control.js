import { t } from "../i18n/index.js";
import { presetLabel } from "../domain/rules.js";
import { button, iconButton } from "./home.js";

export function renderControl(root, zone, session, actions) {
  root.innerHTML = `
    <div class="control-heading"><h1></h1></div>
    <section class="palette"><h2 tabindex="-1">${t("presets")}</h2><div class="preset-grid"></div></section>
    <section class="members"><div class="control-heading"><h2 tabindex="-1">${t("members")}</h2></div><div class="zone-devices"></div></section>
    <div class="off-bar"><div class="control-dock"></div></div>`;
  root.querySelector("h1").textContent = zone.name;
  root.prepend(button(t("back"), actions.back, "quiet"));
  const grid = root.querySelector(".preset-grid");
  if (!zone.presets.length) grid.textContent = t("none");
  grid.after(button(t(zone.presets.length ? "editPresets" : "addPreset"), actions.presets, "manage-presets"));
  const off = button(t("allOff"), () => {
    session.off();
    highlight();
  });
  function jump(selector) {
    const heading = root.querySelector(selector);
    heading.focus({ preventScroll: true });
    heading.scrollIntoView({ block: "start" });
  }
  const status = button("", () => jump(".members h2"), "status-link");
  status.innerHTML = '<span class="connection-count" role="status"></span>';
  status.title = t("members");
  off.className = "all-off";
  const next = button(t("nextColor"), () => {
    session.nextPreset();
    highlight();
  }, "next-color");
  next.disabled = !zone.presets.length;
  root.querySelector(".control-dock").append(status, next, off);
  const returnToColors = button(t("backToPresets"), () => jump(".palette h2"), "back-presets");
  root.querySelector(".members .control-heading").after(returnToColors);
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

  root.querySelector("h1").after(iconButton("pencil", t("rename"), actions.rename));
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
  if (actions.hasDevices) root.querySelector(".members h2").after(iconButton("wrench", t("editMembers"), actions.members));
}
