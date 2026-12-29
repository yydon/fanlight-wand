import chinese from "./zh-Hant.js";
import english from "./en.js";

const locales = new Map([
  ["zh-Hant", { label: "正體中文", messages: chinese }],
  ["en", { label: "English", messages: english }]
]);
const preference = "fanlight-wand.language";
let language = "zh-Hant";

export const getLanguage = () => language;

export function t(key, values = {}) {
  const message = locales.get(language).messages[key] ?? chinese[key];
  if (typeof message !== "string") throw new Error("Missing translation: " + key);
  return message.replace(/\{(\w+)\}/g, (_, name) => values[name]);
}

export function setupLanguage(refresh) {
  const select = document.querySelector(".language");
  const note = document.getElementById("language-note");
  for (const [code, { label }] of locales) {
    const option = new Option(label, code);
    option.lang = code;
    select.add(option);
  }

  function apply(code) {
    language = locales.has(code) ? code : "zh-Hant";
    document.documentElement.lang = select.value = language;
    for (const el of document.querySelectorAll("[data-i18n]")) {
      el.textContent = t(el.dataset.i18n);
    }
    for (const el of document.querySelectorAll("[data-label]")) {
      el.setAttribute("aria-label", t(el.dataset.label));
    }
    refresh();
  }

  function restore(initial = false) {
    let saved;
    try {
      saved = localStorage.getItem(preference);
    } catch {
      // Keep the selector usable even if storage is blocked.
    }
    // A retained page already has its form values, focus and scroll position.
    if (initial || (locales.has(saved) && saved !== language)) apply(saved);
  }

  select.onchange = () => {
    apply(select.value);
    try {
      localStorage.setItem(preference, language);
      note.textContent = "";
    } catch {
      note.textContent = t("volatile");
    }
  };
  window.addEventListener("pageshow", event => {
    if (event.persisted) restore();
  });
  restore(true);
}
