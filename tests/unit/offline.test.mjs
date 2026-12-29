import test from "node:test";
import assert from "node:assert/strict";
import { checkInventory } from "../../scripts/cache-assets.mjs";
import { readFile } from "node:fs/promises";

const root = new URL("../../", import.meta.url);

test("offline inventory matches all current application assets", checkInventory);

test("manifest launches within its installation folder and references correctly sized PNGs", async () => {
  const manifest = JSON.parse(await readFile(new URL("public/manifest.webmanifest", root), "utf8"));
  const base = new URL("https://wand.test/apps/live/");
  for (const field of ["scope", "start_url", "id"]) assert.equal(new URL(manifest[field], base).href, base.href);
  assert.equal(manifest.display, "standalone");
  const sizes = manifest.icons.filter(icon => !icon.purpose || icon.purpose === "any").map(icon => icon.sizes);
  assert.ok(sizes.includes("192x192") && sizes.includes("512x512"));
  assert.ok(manifest.icons.some(icon => icon.purpose === "maskable"));
  for (const icon of [...manifest.icons, { src: "icons/wand-180.png", sizes: "180x180" }]) {
    const bytes = await readFile(new URL("public/" + icon.src, root));
    assert.equal(bytes.subarray(1, 4).toString(), "PNG");
    assert.equal(icon.sizes, bytes.readUInt32BE(16) + "x" + bytes.readUInt32BE(20));
  }
});
