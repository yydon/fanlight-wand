// Render the existing vector mark at install sizes, including a mask-safe variant.
const { chromium } = require("playwright");
const { readFile, writeFile } = require("node:fs/promises");
const path = require("node:path");

(async () => {
  const icons = path.join(__dirname, "../public/icons");
  const svg = await readFile(path.join(icons, "wand.svg"), "utf8");
  const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH });
  try {
    const page = await browser.newPage();
    for (const [file, size, scale] of [
      ["wand-180.png", 180, .84], ["wand-192.png", 192, .84],
      ["wand-512.png", 512, .84], ["wand-maskable.png", 512, .74]
    ]) {
      const png = await page.evaluate(async ({ svg, size, scale }) => {
        const mark = new Image();
        mark.src = "data:image/svg+xml," + encodeURIComponent(svg);
        await mark.decode();
        const canvas = document.createElement("canvas");
        canvas.width = canvas.height = size;
        const ctx = canvas.getContext("2d");
        const glow = ctx.createRadialGradient(size * .6, size * .35, 0, size * .6, size * .35, size * .65);
        glow.addColorStop(0, "#483578");
        glow.addColorStop(1, "#101122");
        ctx.fillStyle = glow;
        ctx.fillRect(0, 0, size, size);
        const inset = size * (1 - scale) / 2;
        ctx.drawImage(mark, inset, inset, size * scale, size * scale);
        return canvas.toDataURL().split(",")[1];
      }, { svg, size, scale });
      await writeFile(path.join(icons, file), Buffer.from(png, "base64"));
    }
  } finally { await browser.close(); }
})();
