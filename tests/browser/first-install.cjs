// Fresh registrations must not inherit an obsolete approved-version marker.
const assert = require("node:assert/strict");
const { readFile } = require("node:fs/promises");
const { createServer } = require("node:http");
const path = require("node:path");
const { chromium } = require("playwright");
const root = path.resolve(__dirname, "../../public");
const types = { ".js": "text/javascript", ".html": "text/html", ".css": "text/css",
  ".png": "image/png", ".svg": "image/svg+xml", ".webmanifest": "application/manifest+json" };
let upgraded = false;
const server = createServer(async (req, res) => {
  const filename = path.resolve(root, "." + new URL(req.url, "http://localhost").pathname.replace(/\/$/, "/index.html"));
  if (!filename.startsWith(root + path.sep) || !types[path.extname(filename)]) return res.writeHead(404).end();
  try {
    let body = await readFile(filename);
    if (upgraded && filename.endsWith(path.sep + "sw.js")) {
      body = body.toString().replace(/const version = "[^"]+";/, 'const version = "next-release";');
    }
    res.writeHead(200, { "Content-Type": types[path.extname(filename)], "Cache-Control": "no-store" }).end(body);
  } catch { res.writeHead(404).end(); }
});

async function run(browser, stale, failInstall = false) {
  upgraded = false;
  const context = await browser.newContext();
  context.setDefaultTimeout(15000);
  // Serve exact HTML bytes so local content filters cannot invalidate its SRI.
  await context.route(url => url.pathname === "/seed", route => route.fulfill({ body: "Seed", contentType: "text/html" }));
  await context.route(url => ["/", "/index.html"].includes(url.pathname), route => route.fulfill({ path: path.join(root, "index.html"), contentType: "text/html" }));
  let page = await context.newPage();
  const app = `http://127.0.0.1:${server.address().port}/`;
  if (stale) {
    await page.goto(app + "seed");
    await page.evaluate(async app => {
      const cache = await caches.open("fanlight-wand-state:" + app);
      await cache.put(new URL(".app-version", app), Response.json({ current: "obsolete", notice: true }));
      await caches.open("fanlight-wand-app:" + app + ":obsolete");
    }, app);
  }
  if (failInstall) await context.route("**/icons/wand-512.png", route => route.fulfill({ status: 404, body: "Missing asset" }));
  await page.goto(app);
  if (failInstall) {
    await page.waitForSelector('#offline[data-ok="false"]', { state: "attached" });
    assert.deepEqual(await page.evaluate(async app => (await (await caches.open("fanlight-wand-state:" + app))
      .match(new URL(".app-version", app))).json(), app), { current: "obsolete", notice: true });
    await context.close();
    console.log("Failed installation preserves existing version metadata");
    return;
  }
  await page.waitForSelector('#offline[data-ok="true"]', { state: "attached" });
  await page.locator("#checks summary").click();
  await page.locator("#check-update").click();
  await page.waitForFunction(() => !document.querySelector("#check-update").disabled);
  assert.equal(await page.locator("#update").isVisible(), false, "first installation must not offer itself as an update");
  const state = await page.evaluate(async app => (await (await caches.open("fanlight-wand-state:" + app))
    .match(new URL(".app-version", app))).json(), app);
  assert.notEqual(state.current, "obsolete");
  assert.equal(state.notice, false);
  await page.reload();
  await page.locator("#app h1").waitFor();
  assert.equal(await page.locator("#announcement").isVisible(), false);
  // Installing a subsequent release must still require explicit approval.
  upgraded = true;
  await page.locator("#checks summary").click();
  await page.locator("#check-update").click();
  await page.locator("#update").waitFor();
  await page.locator("#later").click();
  await page.close();
  page = await context.newPage();
  await page.goto(app);
  await page.locator("#app h1").waitFor();
  assert.equal(await page.evaluate(async app => (await (await caches.open("fanlight-wand-state:" + app))
    .match(new URL(".app-version", app))).json().then(state => state.current), app), state.current);
  await page.locator("#checks summary").click();
  await page.locator("#check-update").click();
  await page.locator("#update").waitFor();
  await page.locator("#apply-update").click();
  await page.locator("#announcement[open]").waitFor();
  await page.locator("#announcement button").click();
  await page.locator("#app h1").waitFor();
  await page.locator("#checks summary").click();
  await page.locator("#check-update").click();
  await page.waitForFunction(() => !document.querySelector("#check-update").disabled);
  assert.equal(await page.locator("#update").isVisible(), false);
  await context.close();
  console.log("First-install checks passed:", stale ? "orphaned metadata" : "clean storage");
}

(async () => {
  await new Promise(resolve => server.listen(0, "127.0.0.1", resolve));
  const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH });
  try { await run(browser, false); await run(browser, true); await run(browser, true, true); }
  finally { await browser.close(); await new Promise(resolve => server.close(resolve)); }
})();
