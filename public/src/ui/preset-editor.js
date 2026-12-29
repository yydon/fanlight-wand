import { DEFAULT_COLOR, normalizeHex, toRgb } from "../domain/color.js";
import { normalizePresets } from "../domain/rules.js";
import { t } from "../i18n/index.js";
import { button, orderControls } from "./home.js";

function appendPreset(screen, draft) {
  const id = crypto.randomUUID();
  draft.value.push({ id, name: "", ...DEFAULT_COLOR });
  screen.editing = id;
}

export function presetScreen(draft) {
  const screen = { type: "presets" };
  if (!draft.value.length) appendPreset(screen, draft);
  return screen;
}

export function refreshPreview(root, preview) {
  const hint = root.querySelector(".preview-hint");
  if (!hint) return;
  const count = preview.connected;
  hint.textContent = t(count ? "livePreview" : "screenPreview", { count });
}

export function renderPresetEditor(root, screen, draft, actions) {
  const presets = draft.value;
  root.innerHTML = `<h1>${t("editPresets")}</h1><p>${t("presetHint")}</p>
    <p class="preview-hint" role="status"></p>
    <div class="list preset-list"></div><div class="actions preset-actions"></div>`;
  refreshPreview(root, screen.preview);
  const list = root.querySelector(".list");
  const save = button(t("save"), actions.save, "primary");
  const invalid = new Set();
  const add = button(t("addPreset"), () => {
    appendPreset(screen, draft);
    draw();
    list.lastElementChild.querySelector("input").focus();
  }, "manage-presets");
  list.after(add);
  root.querySelector(".actions").append(button(t("cancel"), actions.back), save);

  function move(from, to) {
    if (from === to) return;
    presets.splice(to, 0, presets.splice(from, 1)[0]);
    draw();
    list.children[to].querySelector(".handle").focus();
  }

  function draw() {
    list.replaceChildren();
    invalid.clear();
    let drawing = true;
    if (!presets.length) list.textContent = t("none");
    presets.forEach((preset, i) => {
      const row = document.createElement("div");
      row.className = "order preset-row";
      const title = document.createElement("strong");
      const swatch = document.createElement("span");
      swatch.className = "swatch";
      const error = document.createElement("div");
      error.className = "danger";
      error.setAttribute("role", "alert");
      const { handle, up, down } = orderControls(list, i, presets.length, "", move);
      const expanded = screen.editing === preset.id;
      const edit = button(t("editPreset"), () => {
        screen.editing = expanded ? null : preset.id;
        draw();
        const current = list.children[i];
        current.querySelector(expanded ? ".edit-preset" : "input").focus();
      }, "edit-preset");
      edit.setAttribute("aria-expanded", expanded);
      const remove = button(t("delete"), () => {
        if (!window.confirm(t("deletePrompt", { name: title.textContent }))) return;
        screen.preview.remove(preset.id);
        presets.splice(i, 1);
        if (expanded) screen.editing = null;
        draw();
      }, "danger");
      row.append(handle, swatch, title, up, down, edit, remove, error);
      list.append(row);

      let sample;
      function update() {
        title.textContent = preset.name.trim() || preset.hex || t("preset");
        up.setAttribute("aria-label", t("up", { name: title.textContent }));
        down.setAttribute("aria-label", t("down", { name: title.textContent }));
        swatch.style.background = "";
        if (sample) sample.style.background = "";
        try {
          const [valid] = normalizePresets([preset]);
          swatch.style.background = "rgb(" + toRgb(valid.hex, valid.brightness).join(",") + ")";
          if (sample) sample.style.background = swatch.style.background;
          error.textContent = "";
          invalid.delete(preset.id);
        } catch (cause) {
          invalid.add(preset.id);
          error.textContent = cause.message;
        }
        if (!drawing) save.disabled = invalid.size > 0 || !draft.dirty;
      }

      if (expanded) {
        const fields = document.createElement("div");
        fields.className = "preset-fields";
        fields.innerHTML = `<label>${t("presetName")}<input type="text" placeholder="#RRGGBB"></label>
          <label>${t("presetColor")}<input type="color"></label>
          <label>HEX<input type="text" spellcheck="false" autocomplete="off"></label>
          <label>${t("presetBrightness")} <output></output>
            <input type="range" min="0" max="100" step="1"></label>`;
        const [name, picker, hex, brightness] = fields.querySelectorAll("input");
        sample = document.createElement("div");
        sample.className = "preview-sample";
        fields.prepend(sample);
        const output = fields.querySelector("output");
        name.value = preset.name;
        name.oninput = () => { preset.name = name.value; update(); };
        hex.value = preset.hex;
        function readHex() {
          try {
            preset.hex = normalizeHex(hex.value);
            picker.value = preset.hex.toLowerCase();
          } catch {
            preset.hex = hex.value;
          }
          update();
        }
        hex.oninput = () => {
          readHex();
          screen.preview.show(preset);
        };
        hex.onblur = () => { hex.value = preset.hex; };
        picker.oninput = () => {
          hex.value = picker.value.toUpperCase();
          hex.oninput();
        };
        brightness.value = preset.brightness;
        output.value = preset.brightness + "%";
        brightness.oninput = () => {
          preset.brightness = brightness.valueAsNumber;
          output.value = preset.brightness + "%";
          update();
          screen.preview.show(preset);
        };
        row.append(fields);
        readHex();
      } else update();
    });
    drawing = false;
    save.disabled = invalid.size > 0 || !draft.dirty;
  }

  draw();
}
