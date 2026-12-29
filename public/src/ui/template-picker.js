import { t, getLanguage } from "../i18n/index.js";
import { catalog } from "../templates/catalog.js";
import { button } from "./home.js";

export function renderTemplatePicker(root, templateId, { back, select, use, home, hasDevices }) {
  const language = getLanguage();
  root.innerHTML = "<h1></h1>";
  root.prepend(button(t(templateId == null ? "back" : "backToTemplates"), back, "quiet"));
  const template = templateId == null ? null : catalog.find(item => item.id === templateId);
  if (templateId != null && !template) throw new Error(t("templateNotFound"));
  root.querySelector("h1").textContent = template ? template.name[language] : t("fromTemplate");
  if (!template) {
    const list = document.createElement("div");
    list.className = "zones";
    for (const item of catalog) {
      const card = button("", () => select(item.id), "zone");
      const title = document.createElement("strong");
      title.textContent = item.name[language];
      const description = document.createElement("small");
      description.textContent = item.description[language] + " · " + t("presetsOther", { count: item.presets.length });
      card.append(title, description);
      list.append(card);
    }
    root.append(list);
  } else {
    const description = document.createElement("p");
    description.textContent = template.description[language];
    const hint = document.createElement("p");
    hint.textContent = t("templatePreviewHint");
    const list = document.createElement("ol");
    list.className = "template-presets";
    for (const preset of template.presets) {
      const row = document.createElement("li");
      const swatch = document.createElement("span");
      swatch.className = "template-swatch";
      swatch.style.backgroundColor = preset.hex;
      swatch.setAttribute("aria-hidden", "true");
      const label = document.createElement("span");
      label.textContent = `${preset.name[language] || preset.hex} · ${preset.hex} · ${preset.brightness}%`;
      row.append(swatch, label);
      list.append(row);
    }
    const copy = button(t("useTemplate"), () => use(template.id), "primary");
    copy.disabled = !hasDevices;
    root.append(description, hint, list, copy);
  }
  if (!hasDevices) {
    const notice = document.createElement("p");
    notice.textContent = t("noDevices");
    root.append(notice, button(t("templateHome"), home));
  }
}
