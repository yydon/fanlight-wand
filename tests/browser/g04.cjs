// Real Service Worker, local assets and two releases. No physical radio required.
const assert = require("node:assert/strict");
const { readFile } = require("node:fs/promises");
const { createServer } = require("node:http");
const { createHash } = require("node:crypto");
const path = require("node:path");
const { chromium } = require("playwright");
const root = path.resolve(__dirname, "../../public");
const types = { ".js": "text/javascript", ".css": "text/css", ".html": "text/html",
  ".webmanifest": "application/manifest+json", ".svg": "image/svg+xml", ".png": "image/png" };
let upgraded = false;
const server = createServer(async (req, res) => {
  const file = path.resolve(root, "." + new URL(req.url, "http://localhost").pathname.replace(/\/$/, "/index.html"));
  if (!file.startsWith(root + path.sep) || !types[path.extname(file)]) return res.writeHead(404).end();
  try {
    let data = await readFile(file);
    if (upgraded && ["catalog.js", "sw.js"].includes(path.basename(file))) {
      const catalog = (await readFile(path.join(root, "src/templates/catalog.js"), "utf8"))
        .replace('preset("Chodan", "#FFFFFF")', 'preset("Chodan", "#123456")');
      data = path.basename(file) === "catalog.js" ? catalog : data.toString()
        .replace(/const version = "[^"]+";/, 'const version = "g04-updated-template";')
        .replace(/"src\/templates\/catalog.js": "sha256-[^"]+"/,
          '"src/templates/catalog.js": "sha256-' + createHash("sha256").update(catalog).digest("base64") + '"');
    }
    res.writeHead(200, { "Content-Type": types[path.extname(file)], "Cache-Control": "no-store" }).end(data);
  } catch { res.writeHead(404).end(); }
});

async function run(browser) {
  const context = await browser.newContext({ viewport: { width: 390, height: 844 }, hasTouch: true });
  context.setDefaultTimeout(10000);
  // Keep local content filters from injecting HTML that would invalidate SRI.
  // Offline requests must use the real Service Worker cache, never this fixture.
  let networkOffline = false;
  await context.route(url => ["/", "/index.html"].includes(url.pathname), route =>
    networkOffline ? route.abort() : route.fulfill({ path: path.join(root, "index.html"), contentType: "text/html" }));
  if (process.env.DEBUG_G04) context.on("console", message => console.log(message.type(), message.text()));
  await context.addInitScript(() => {
    Object.defineProperty(navigator, "bluetooth", { value: {
      requestDevice() { throw new Error("Unexpected Bluetooth chooser"); },
      getDevices() { throw new Error("Unexpected Bluetooth lookup"); }
    } });
  });
  const errors = [];
  context.on("page", page => page.on("pageerror", error => errors.push(error.message)));
  let page = await context.newPage();
  const app = `http://127.0.0.1:${server.address().port}/`;
  const click = name => page.getByRole("button", { name, exact: true }).click();
  const heading = name => page.getByRole("heading", { name, exact: true }).waitFor();
  const stored = () => page.evaluate(() => JSON.parse(localStorage.getItem("fanlight-wand.settings")));
  const language = code => page.locator(".language").selectOption(code);
  await page.goto(app);
  await page.waitForSelector('#offline[data-ok="true"]', { state: "attached", timeout: 30000 });
  await page.evaluate(() => localStorage.setItem("fanlight-wand.settings", JSON.stringify({ schemaVersion: 1,
    devices: [{ deviceId: "a", profileId: "qwer", name: "My light" }], zones: [] })));
  await page.reload();
  await click("使用說明");
  assert.match(await page.locator(".template-guide").innerText(), /離線/);
  await language("en");
  assert.match(await page.locator(".template-guide").innerText(), /without internet/);
  await page.locator(".quiet").click();
  await click("Create from template");
  assert.match(await page.locator(".zones").innerText(), /Color presets for 4 members/);
  await language("zh-Hant");
  assert.match(await page.locator(".zones").innerText(), /4 位成員/);
  await page.getByRole("button", { name: /^QWER/ }).click();
  await click("使用此範本");
  await page.getByRole("textbox").fill("我的舞台 🎤");
  await page.getByRole("checkbox", { name: "My light", exact: true }).check();
  await click("修改快速按鈕");
  await page.locator(".edit-preset").first().click();
  await page.locator('.preset-fields input[type="text"]').first().fill("我的白光");
  await language("en");
  assert.equal(await page.locator('.preset-fields input[type="text"]').first().inputValue(), "我的白光");
  await page.getByLabel("HEX", { exact: true }).fill("#ABCDEF");
  await click("Save");
  assert.equal(await page.getByRole("textbox").inputValue(), "我的舞台 🎤");
  assert.ok(await page.getByRole("checkbox", { name: "My light", exact: true }).isChecked());
  await click("Save");
  await heading("My groups");
  await page.waitForFunction(() => history.state.depth === 0);
  const saved = await stored();
  assert.equal(saved.zones[0].presets[0].hex, "#ABCDEF");
  assert.equal(saved.zones[0].presets[0].name, "我的白光");
  upgraded = true;
  await page.evaluate(async () => (await navigator.serviceWorker.getRegistration()).update());
  await page.locator("#update").waitFor({ timeout: 30000 });
  await page.locator("#apply-update").click();
  await page.locator("#announcement[open]").waitFor();
  await page.locator("#announcement button").click();
  await heading("My groups");
  assert.deepEqual(await stored(), saved);
  await click("Create from template");
  await page.getByRole("button", { name: /^QWER/ }).click();
  assert.match(await page.locator(".template-presets li").first().innerText(), /#123456/);
  await click("Use this template");
  await page.getByRole("checkbox", { name: "My light", exact: true }).check();
  await click("Save");
  await heading("My groups");
  const updated = await stored();
  assert.deepEqual(updated.zones[0], saved.zones[0]);
  assert.equal(updated.zones[1].presets[0].hex, "#123456");
  await page.close();
  networkOffline = true;
  await context.setOffline(true);
  await new Promise(resolve => server.close(resolve));
  page = await context.newPage();
  await page.goto(app);
  await heading("My groups");
  assert.deepEqual(await stored(), updated);
  await click("Create from template");
  await page.getByRole("button", { name: /^NMIXX/ }).click();
  for (const width of [320, 390, 1280]) {
    await page.setViewportSize({ width, height: 844 });
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth), false);
  }
  await language("zh-Hant");
  assert.match(await page.locator(".template-presets").innerText(), /Lily.*#89CFF0/);
  await click("使用此範本");
  await page.getByRole("checkbox", { name: "My light", exact: true }).check();
  await click("儲存");
  await heading("我的快選區");
  const offline = await stored();
  assert.equal(offline.zones.length, 3);
  assert.equal(offline.zones[2].presets.length, 6);
  assert.deepEqual(offline.zones.slice(0, 2), updated.zones);
  await page.reload();
  await heading("我的快選區");
  assert.deepEqual(await stored(), offline);
  await click("掃描 KING BLADE QR Code");
  await page.evaluate(() => {
    navigator.mediaDevices.getUserMedia = async () => { throw new DOMException("Denied", "NotAllowedError"); };
  });
  await click("開啟相機");
  await page.getByText(/無法使用相機/).waitFor();
  const image = path.resolve(__dirname, "../fixtures/kbx5.png");
  const picker = page.locator('.qr-tools input');
  await picker.setInputFiles(path.join(root, "icons/wand-192.png"));
  await page.getByText(/未讀到 QR Code/).waitFor();
  await picker.setInputFiles(image);
  await heading("演出 Live");
  assert.deepEqual(await page.locator(".qr-preview li").allTextContents(), ["#FF0000", "#646464", "#001EFF", "#FF0000"]);
  assert.deepEqual(await stored(), offline);
  await language("en");
  await heading("演出 Live");
  await page.evaluate(async data => {
    const img = new Image();
    img.src = "data:image/png;base64," + data;
    await img.decode();
    const canvas = document.createElement("canvas");
    canvas.width = img.width;
    canvas.height = img.height;
    const ctx = canvas.getContext("2d");
    navigator.mediaDevices.getUserMedia = async () => {
      const stream = canvas.captureStream(10);
      window.cameraTrack = stream.getVideoTracks()[0];
      setTimeout(() => ctx.drawImage(img, 0, 0), 100);
      return stream;
    };
  }, (await readFile(image)).toString("base64"));
  await click("Open camera");
  await page.waitForFunction(() => window.cameraTrack?.readyState === "ended");
  await heading("演出 Live");
  await click("New group");
  assert.equal(await page.getByRole("textbox").inputValue(), "演出 Live");
  await page.getByRole("checkbox", { name: "My light", exact: true }).check();
  await click("Save");
  await heading("My groups");
  const imported = (await stored()).zones.at(-1);
  assert.deepEqual(imported.presets.map(p => p.hex), ["#FF0000", "#646464", "#001EFF", "#FF0000"]);
  assert.deepEqual(imported.deviceIds, ["a"]);
  await language("zh-Hant");

  await click("使用說明");
  assert.match(await page.locator(".template-guide").innerText(), /範本更新/);
  assert.deepEqual(errors, []);
  console.log("G04 passed: bilingual drafts, template update isolation, offline QR image and camera import, responsive preview");
  await context.close();
}

(async () => {
  await new Promise(resolve => server.listen(0, "127.0.0.1", resolve));
  let browser;
  try {
    browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH });
    await run(browser);
  } finally {
    await browser?.close();
    if (server.listening) await new Promise(resolve => server.close(resolve));
  }
})();
