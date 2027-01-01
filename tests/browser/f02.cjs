// Real service worker on loopback. No route interception or physical radio.
const assert = require("node:assert/strict");
const { readFile, readdir } = require("node:fs/promises");
const { createServer } = require("node:http");
const path = require("node:path");
const { chromium } = require("playwright");

const root = path.join(__dirname, "../../public");
const types = { ".js": "text/javascript", ".css": "text/css", ".html": "text/html",
  ".webmanifest": "application/manifest+json", ".svg": "image/svg+xml", ".png": "image/png" };
const { createHash } = require("node:crypto");
const upgraded = new Set();
const server = createServer(async (req, res) => {
  const url = new URL(req.url, "http://localhost");
  const [, base, ...parts] = url.pathname.split("/");
  const file = parts.join("/") || "index.html";
  if (!["wand", "broken", "update", "defer", "manual"].includes(base) || !types[path.extname(file)] ||
      (base === "broken" && file === "icons/wand-512.png")) {
    res.writeHead(404).end();
    return;
  }
  try {
    if (base === "manual" && upgraded.has(base) && file === "src/release.js") {
      await new Promise(resolve => setTimeout(resolve, 500));
    }
    let data = await readFile(path.join(root, file));
    if (upgraded.has(base) && ["src/release.js", "sw.js"].includes(file)) {
      const notes = '<h3>New features</h3><ul><li><strong onclick="bad()">Offline</strong></li></ul>' +
        '<a href="https://example.com/">Guide</a><a href="javascript:bad()">Invalid</a>' +
        '<script>bad()</script><img src="missing" onerror="bad()">';
      const release = "export default " + JSON.stringify({
        version: "9.8.7", date: "2030-01-02", notes: { en: notes, "zh-Hant": "新功能" }
      });
      const hash = createHash("sha256").update(release).digest("base64");
      data = file === "src/release.js" ? release : data.toString()
        .replace(/const version = "[^"]+";/, 'const version = "second-release";')
        .replace(/"src\/release.js": "sha256-[^"]+"/, '"src/release.js": "sha256-' + hash + '"');
    }
    // Hold the replacement worker in waiting state throughout the manual test.
    if (base === "manual" && upgraded.has(base) && file === "sw.js") {
      data = data.toString().replaceAll("self.skipWaiting()", "Promise.resolve()");
    }
    res.writeHead(200, { "Content-Type": types[path.extname(file)], "Cache-Control": "no-store" });
    res.end(data);
  } catch { res.writeHead(404).end(); }
});

function fakeRadio() {
  const device = new EventTarget();
  device.id = "stick";
  device.name = "BLS-QWER";
  window.packets = [];
  device.gatt = {
    connected: false,
    async connect() { this.connected = true; return this; },
    disconnect() { this.connected = false; },
    async getPrimaryService() {
      return { async getCharacteristic() {
        return { properties: { write: true },
          async writeValueWithResponse(bytes) { window.packets.push([...bytes]); } };
      } };
    }
  };
  Object.defineProperty(navigator, "bluetooth", { value: {
    async getDevices() { return [device]; },
    async requestDevice() { throw new Error("Unexpected chooser"); }
  } });
}

async function updateTest(browser, reopen) {
  const base = reopen ? "defer" : "update";
  const app = "http://127.0.0.1:" + server.address().port + "/" + base + "/";
  const context = await browser.newContext({ viewport: { width: 375, height: 812 } });
  context.setDefaultTimeout(7000);
  await context.addInitScript(fakeRadio);
  const errors = [];
  context.on("page", page => page.on("pageerror", e => errors.push(e.message)));
  let page = await context.newPage();
  await page.goto(app);
  await page.waitForSelector('#offline[data-ok="true"]', { state: "attached" });
  const { default: current } = await import("../../public/src/release.js");
  const originalHash = (await readFile(path.join(root, "sw.js"), "utf8")).match(/const version = "([a-f0-9]+)"/)[1];
  const originalInfo = `v${current.version} (${originalHash.slice(0, 6)}) · ${current.date}`;
  assert.equal(await page.locator("#app-version").innerText(), originalInfo);
  const chinese = await page.evaluate(html => {
    const template = document.createElement("template");
    template.innerHTML = html;
    return template.content.textContent;
  }, current.notes["zh-Hant"]);
  assert.equal(await page.locator("#release-notes").textContent(), chinese);
  const saved = await page.evaluate(async () => {
    await caches.open("fanlight-wand-a02-v5");
    await caches.open("fanlight-wand-app:https://other.test/:unrelated");
    const data = JSON.stringify({ schemaVersion: 1,
      devices: [{ deviceId: "stick", name: "Left", profileId: "qwer" }],
      zones: [{ id: "z", name: "Live", deviceIds: ["stick"],
        presets: [{ id: "red", name: "Rose", hex: "#FF8000", brightness: 50 }] }] });
    localStorage.setItem("fanlight-wand.settings", data);
    return data;
  });
  await page.reload();
  await page.locator(".language").selectOption("en");
  await page.locator(".zone").click();
  await page.getByText("1 / 1 connected").waitFor();
  await page.locator(".preset-grid button").click();
  await page.waitForFunction(() => window.packets.at(-1)?.[3] === 128);
  const names = () => page.evaluate(() => caches.keys());
  const original = (await names()).find(name => name.startsWith("fanlight-wand-app:" + app));
  assert.ok(original);
  let peer;
  if (!reopen) {
    peer = await context.newPage();
    await peer.goto(app);
    await peer.locator(".zone").click();
    await peer.getByText("1 / 1 connected").waitFor();
    await peer.locator(".preset-grid button").click();
    await peer.waitForFunction(() => window.packets.at(-1)?.[3] === 128);
  }
  upgraded.add(base);
  await page.bringToFront();
  await page.evaluate(() => window.dispatchEvent(new Event("online")));
  await page.locator("#update").waitFor();
  assert.equal(await page.locator(".preset-grid button").getAttribute("aria-pressed"), "true");
  assert.ok((await names()).includes(original));
  await page.locator("#later").click();
  await page.locator(".all-off").click();
  await page.waitForFunction(() => window.packets.at(-1)?.[3] === 0);
  assert.equal(await page.locator("#update").isVisible(), false);
  if (reopen) {
    await page.close();
    await context.setOffline(true);
    page = await context.newPage();
    await page.goto(app);
    await page.locator("#update").waitFor();
    assert.equal(await page.locator("#app-version").textContent(), originalInfo);
    assert.ok((await names()).includes(original));
  } else {
    await page.locator(".quiet").click();
    await page.locator("#checks summary").click();
    await page.locator("#check-update").click();
    await page.locator(".zone").click();
    await page.getByRole("button", { name: "Rename", exact: true }).click();
    await page.getByRole("textbox").fill("unsaved");
    page.once("dialog", dialog => dialog.dismiss());
    await page.locator("#apply-update").click();
    assert.equal(await page.getByRole("textbox").inputValue(), "unsaved");
    assert.ok((await names()).includes(original));
    page.once("dialog", dialog => dialog.accept());
  }
  await page.locator("#apply-update").click();
  await page.locator("#announcement[open]").waitFor();
  assert.equal(await page.locator("main").isVisible(), false);
  assert.equal(await page.locator("#app h1").count(), 0);
  assert.equal(await page.locator("#release-title").textContent(), "What’s new");
  const announcement = page.locator("#release-notes");
  assert.equal(await announcement.locator("h3").innerText(), "New features");
  assert.equal(await announcement.locator("ul li strong").innerText(), "Offline");
  assert.equal(await announcement.locator("script, img, [onclick]").count(), 0);
  assert.equal(await announcement.locator("a[href]").getAttribute("href"), "https://example.com/");
  if (reopen) {
    // Closing the page before dismissing the notice must not mark it as read.
    await page.reload();
    await page.locator("#announcement[open]").waitFor();
    assert.equal(await page.locator("main").isVisible(), false);
  }
  assert.equal(await page.locator("#announcement small").innerText(), "v9.8.7 · 2030-01-02");
  assert.equal(await page.evaluate(() => localStorage.getItem("fanlight-wand.settings")), saved);
  const remaining = await names();
  assert.ok(!remaining.includes(original));
  assert.ok(remaining.includes("fanlight-wand-a02-v5"));
  assert.ok(remaining.includes("fanlight-wand-app:https://other.test/:unrelated"));
  if (peer) {
    assert.equal(await peer.locator("#app-version").textContent(), originalInfo);
    assert.equal(await peer.locator(".preset-grid button").getAttribute("aria-pressed"), "true");
    await peer.locator(".all-off").click();
    await peer.waitForFunction(() => window.packets.at(-1)?.[3] === 0);
    await peer.close();
  }
  await page.locator("#announcement button").click();
  await page.locator(".zone").waitFor();
  await page.waitForFunction(async () => {
    const key = (await caches.keys()).find(name => name.startsWith("fanlight-wand-state:"));
    const response = await (await caches.open(key)).match(new URL(".app-version", location.href));
    return !(await response.json()).notice;
  });
  await page.reload();
  await page.locator(".zone").waitFor();
  assert.equal(await page.locator("#announcement").isVisible(), false);
  const activeHash = await page.evaluate(async () => {
    const key = (await caches.keys()).find(name => name.startsWith("fanlight-wand-state:"));
    return (await (await (await caches.open(key)).match(new URL(".app-version", location.href))).json()).current;
  });
  assert.equal(await page.locator("#app-version").innerText(), `v9.8.7 (${activeHash.slice(0, 6)}) · 2030-01-02`);
  assert.deepEqual(errors, []);
  console.log("T25 passed:", reopen ? "offline reopening after deferral" : "active control and unsaved drafts");
  await context.close();
}

async function run(browser) {
  const origin = "http://127.0.0.1:" + server.address().port;
  const context = await browser.newContext({ viewport: { width: 375, height: 812 } });
  context.setDefaultTimeout(6000);
  await context.addInitScript(fakeRadio);
  const errors = [];
  context.on("page", page => page.on("pageerror", e => errors.push(e.message)));
  const page = await context.newPage();
  await page.goto(origin + "/broken/");
  await page.waitForSelector('#offline[data-ok="false"]', { state: "attached" });
  assert.equal(await page.evaluate(() => !!navigator.serviceWorker.controller), false);
  assert.ok(await page.locator("h1").isVisible());
  const app = origin + "/wand/";
  await page.goto(app);
  await page.waitForSelector('#offline[data-ok="true"]', { state: "attached" });
  assert.equal(await page.evaluate(() => navigator.serviceWorker.controller.scriptURL), app + "sw.js");
  const expected = (await readdir(root, { recursive: true })).filter(file =>
    file !== "sw.js" && !file.startsWith("connection-test/") && types[path.extname(file)]).sort();
  const cached = await page.evaluate(async () => {
    const key = (await caches.keys()).find(name => name.includes("/wand/:"));
    const requests = await (await caches.open(key)).keys();
    return requests.map(r => r.url).sort();
  });
  assert.deepEqual(cached, expected.map(file => app + file));
  const key = "fanlight-wand.settings";
  await page.evaluate(key => {
    const devices = [{ deviceId: "stick", name: "Left", profileId: "qwer" }];
    const zones = ["Live", "Encore"].map((name, i) => ({
      id: String(i), name, deviceIds: ["stick"],
      presets: [{ id: "red", name: "Rose", hex: "#FF8000", brightness: 50 }]
    }));
    localStorage.setItem(key, JSON.stringify({ schemaVersion: 1, devices, zones }));
  }, key);
  await page.reload();
  const click = (view, name) => view.getByRole("button", { name, exact: true }).click();
  await click(page, "管理");
  await click(page, "上移 Encore");
  await click(page, "儲存");
  await page.locator(".zone").first().waitFor();
  await page.locator(".language").selectOption("en");
  const saved = await page.evaluate(key => localStorage.getItem(key), key);
  assert.deepEqual(JSON.parse(saved).zones.map(z => z.name), ["Encore", "Live"]);
  await page.close();

  await context.setOffline(true);
  server.close();
  const offline = await context.newPage();
  const response = await offline.goto(app + "?launch=offline");
  assert.ok(response.fromServiceWorker());
  await offline.waitForSelector('#offline[data-ok="true"]', { state: "attached" });
  assert.equal(await offline.evaluate(key => localStorage.getItem(key), key), saved);
  assert.equal(await offline.locator("h1").textContent(), "My groups");
  await click(offline, "User guide");
  await offline.locator(".faq summary").last().click();
  assert.match(await offline.locator(".faq details[open]").innerText(), /Bluetooth/);
  await offline.goBack();
  await offline.locator(".zone").first().waitFor();
  assert.equal(await offline.evaluate(key => localStorage.getItem(key), key), saved);
  await offline.evaluate(async files => {
    for (const file of files) {
      const res = await fetch(file);
      if (!res.ok) throw new Error(file);
      if (file.endsWith(".js")) await import("./" + file);
    }
    const manifest = await (await fetch("manifest.webmanifest")).json();
    for (const { src, sizes } of manifest.icons) {
      const img = new Image();
      img.src = src;
      await img.decode();
      if (sizes !== img.width + "x" + img.height) throw new Error(src);
    }
  }, expected);
  await offline.locator(".zone").first().click();
  await offline.getByText("1 / 1 connected").waitFor();
  await offline.locator(".preset-grid button").first().click();
  await offline.waitForFunction(() => window.packets.at(-1)?.slice(3, 6).join() === "128,64,0");
  await click(offline, "All off");
  await offline.waitForFunction(() => window.packets.at(-1)?.slice(3, 6).join() === "0,0,0");
  await click(offline, "Rename");
  await offline.getByRole("textbox").fill("Offline edit");
  await click(offline, "Save");
  await offline.getByRole("heading", { name: "Offline edit" }).waitFor();
  await offline.close();
  const reopened = await context.newPage();
  assert.ok((await reopened.goto(app + "index.html")).fromServiceWorker());
  await reopened.locator(".zone").first().waitFor();
  assert.equal(await reopened.locator(".zone strong").first().textContent(), "Offline edit");
  assert.deepEqual(errors, []);
  console.log("T11 and T12 passed with server stopped,", expected.length, "cached files");
  await context.close();
}

(async () => {
  const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH });
  try {
    await new Promise(resolve => server.listen(0, "127.0.0.1", resolve));
    const page = await browser.newPage({ viewport: { width: 375, height: 600 } });
    page.setDefaultTimeout(20000);
    await page.goto("http://127.0.0.1:" + server.address().port + "/manual/");
    await page.locator("#checks summary").click();
    const check = page.locator("#check-update");
    await check.waitFor();
    upgraded.add("manual");
    await check.click();
    await page.getByText(/正在下載新版/).waitFor();
    assert.ok(await check.isDisabled());
    await page.waitForFunction(() => !document.querySelector("#check-update").disabled);
    const apply = page.locator("#apply-update");
    await apply.waitFor();
    assert.ok(await apply.evaluate(el => el.getBoundingClientRect().top >= 0 &&
      el.getBoundingClientRect().bottom <= innerHeight));
    // A missing file must not leave this installed worker permanently unusable.
    await page.evaluate(async () => {
      const name = (await caches.keys()).find(key => key.endsWith("/manual/:second-release"));
      const cache = await caches.open(name);
      if (!await cache.delete("./src/main.js")) throw Error("Missing test asset");
    });
    await apply.click();
    await page.waitForFunction(() => document.querySelector("#announcement").open ||
      document.querySelector("#error").textContent.length > 0);
    assert.equal(await page.locator("#error").textContent(), "");
    await page.locator("#announcement[open]").waitFor();
    assert.equal(await page.evaluate(async () =>
      (await navigator.serviceWorker.getRegistration()).waiting?.state), "installed");
    assert.equal(await page.locator("#announcement small").innerText(), "v9.8.7 · 2030-01-02");
    await page.close();
    console.log("Manual update repairs missing assets and reloads even before worker activation");
    await updateTest(browser, false);
    await updateTest(browser, true);
    await run(browser);
  } finally {
    if (server.listening) server.close();
    await browser.close();
  }
})();
