import { t } from "../i18n/index.js";
import { parseKingBladeQR } from "../domain/kingblade-qr.js";
import { button } from "./home.js";

export function renderQrImport(root, screen, { back, hasDevices, use }) {
  root.innerHTML = `<h1>${t("qrImport")}</h1><p>${t("qrHint")}</p>
    <div class="qr-tools"><video muted playsinline hidden></video>
      <input type="file" accept="image/*" hidden>
      <p role="status"></p>
    </div><section class="qr-preview" hidden></section>`;
  root.prepend(button(t("back"), back, "quiet"));
  const tools = root.querySelector(".qr-tools");
  const video = tools.querySelector("video");
  const file = tools.querySelector("input");
  const status = tools.querySelector("p");
  const preview = root.querySelector(".qr-preview");
  const camera = button(t("qrCamera"), start, "primary");
  const pick = button(t("qrFile"), () => file.click());
  tools.insertBefore(camera, status);
  tools.insertBefore(pick, status);
  const canvas = document.createElement("canvas");
  const context = canvas.getContext("2d", { willReadFrequently: true });
  let generation = 0, timer;

  function stop() {
    generation++;
    clearTimeout(timer);
    video.srcObject?.getTracks().forEach(track => track.stop());
    video.srcObject = null;
    video.hidden = true;
    camera.onclick = start;
    camera.textContent = t("qrCamera");
    status.textContent = "";
  }

  function show(palette) {
    screen.palette = palette;
    const title = document.createElement("h2");
    title.textContent = palette.name;
    const list = document.createElement("ol");
    list.className = "template-presets";
    for (const { hex } of palette.presets) {
      const row = document.createElement("li");
      const swatch = document.createElement("span");
      swatch.className = "template-swatch";
      swatch.style.backgroundColor = hex;
      row.append(swatch, hex);
      list.append(row);
    }
    const next = button(t("newGroup"), () => use(palette), "primary");
    next.disabled = !hasDevices;
    preview.replaceChildren(title, list, next);
    if (!hasDevices) {
      const notice = document.createElement("p");
      notice.textContent = t("noDevices");
      preview.append(notice);
    }
    preview.hidden = false;
  }

  function begin() {
    stop();
    screen.palette = null;
    preview.hidden = true;
    status.textContent = t("qrScanning");
    return generation;
  }

  function scan(decode, image, width, height, maxSize) {
    const scale = Math.min(1, maxSize / Math.max(width, height));
    canvas.width = Math.round(width * scale);
    canvas.height = Math.round(height * scale);
    context.drawImage(image, 0, 0, canvas.width, canvas.height);
    const pixels = context.getImageData(0, 0, canvas.width, canvas.height);
    const result = decode(pixels.data, pixels.width, pixels.height);
    if (!result) return false;
    stop();
    try { show(parseKingBladeQR(result.data)); }
    catch (error) { status.textContent = error.message; }
    return true;
  }

  async function start() {
    const token = begin();
    camera.textContent = t("qrStop");
    camera.onclick = stop;
    function failed() {
      if (token !== generation) return;
      stop();
      status.textContent = t("qrDenied");
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: { ideal: "environment" } }, audio: false
      });
      if (token !== generation) {
        stream.getTracks().forEach(track => track.stop());
        return;
      }
      video.srcObject = stream;
      video.hidden = false;
      const [{ default: decode }] = await Promise.all([import("../vendor/jsqr.js"), video.play()]);
      function frame() {
        if (token !== generation) return;
        try {
          if (video.readyState >= 2 && scan(decode, video, video.videoWidth, video.videoHeight, 800)) return;
          timer = setTimeout(frame, 250);
        } catch { failed(); }
      }
      frame();
    } catch { failed(); }
  }

  file.onchange = async () => {
    const [image] = file.files;
    if (!image) return;
    file.value = "";
    const token = begin();
    const url = URL.createObjectURL(image);
    try {
      const img = new Image();
      img.src = url;
      const [{ default: decode }] = await Promise.all([import("../vendor/jsqr.js"), img.decode()]);
      if (token === generation && !scan(decode, img, img.naturalWidth, img.naturalHeight, 1800)) {
        status.textContent = t("qrMissing");
      }
    } catch {
      if (token === generation) status.textContent = t("qrMissing");
    } finally { URL.revokeObjectURL(url); }
  };
  if (screen.palette) show(screen.palette);
  return stop;
}
