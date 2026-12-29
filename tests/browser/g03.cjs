// Isolated local assets and mock Bluetooth; no physical device required.
const assert = require("node:assert/strict");
const path = require("node:path");
const { chromium } = require("playwright");

async function run(browser) {
  const page = await browser.newPage({ viewport: { width: 375, height: 812 }, hasTouch: true, serviceWorkers: "block" });
  page.setDefaultTimeout(5000);
  const errors = [];
  page.on("pageerror", error => errors.push(error.message));
  await page.route("https://wand.test/**", route => new URL(route.request().url()).pathname === "/before"
    ? route.fulfill({ body: "<h1>Before app</h1>", contentType: "text/html" }) : route.fulfill({
    path: path.join(__dirname, "../../public", new URL(route.request().url()).pathname.slice(1) || "index.html")
  }));
  await page.addInitScript(() => {
    window.bt = { writes: 0, requests: 0, connects: 0, disconnects: 0 };
    const device = new EventTarget();
    device.id = "a"; device.name = "BLS-QWER";
    device.gatt = {
      connected: false,
      async connect() { bt.connects++; this.connected = true; return this; },
      disconnect() {
        if (this.connected) { bt.disconnects++; this.connected = false; device.dispatchEvent(new Event("gattserverdisconnected")); }
      },
      async getPrimaryService(uuid) {
        if (uuid !== "8ec91001-f315-4f60-9fb8-838830daea50") throw new DOMException("Missing", "NotFoundError");
        return { getCharacteristic: async () => ({ properties: { write: true },
          writeValueWithResponse: async () => { bt.writes++; } }) };
      }
    };
    Object.defineProperty(navigator, "bluetooth", { value: {
      async requestDevice() { bt.requests++; return device; },
      async getDevices() { return [device]; }
    } });
    const set = Storage.prototype.setItem;
    Storage.prototype.setItem = function(key, value) {
      if (window.failSave && key === "fanlight-wand.settings") {
        window.failSave = false;
        throw new DOMException("Full", "QuotaExceededError");
      }
      return set.call(this, key, value);
    };
  });
  const button = name => page.getByRole("button", { name, exact: true });
  const click = name => button(name).click();
  const heading = name => page.getByRole("heading", { name, exact: true }).waitFor();
  const stored = () => page.evaluate(() => JSON.parse(localStorage.getItem("fanlight-wand.settings")));
  const choose = async (model = "QWER") => {
    await click("從範本建立");
    await page.getByRole("button", { name: new RegExp("^" + model) }).click();
    await heading(model);
  };
  await page.goto("https://wand.test/before");
  await page.goto("https://wand.test/");
  await choose();
  assert.equal(await page.locator(".template-presets li").count(), 4);
  assert.ok(await button("使用此範本").isDisabled());
  await click("回首頁新增手燈");
  await heading("我的快選區");
  await page.evaluate(() => localStorage.setItem("fanlight-wand.settings", JSON.stringify({
    schemaVersion: 1, devices: [{ deviceId: "a", profileId: "qwer", name: "A" }], zones: []
  })));
  await page.reload();
  await click("重新連線");
  await page.locator('[data-state="connected"]').waitFor();
  const baseline = await page.evaluate(() => ({ ...bt }));
  await choose();
  for (const width of [320, 390, 1280]) {
    await page.setViewportSize({ width, height: 812 });
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth), false);
  }
  await page.setViewportSize({ width: 375, height: 812 });
  assert.match(await page.locator(".template-presets").innerText(), /Chodan.*#FFFFFF.*100%/);
  await click("使用此範本");
  await heading("新增快選區");
  assert.equal(await page.getByRole("textbox").inputValue(), "QWER");
  page.once("dialog", dialog => dialog.dismiss());
  await click("取消");
  await heading("新增快選區");
  page.once("dialog", dialog => dialog.accept());
  await page.goBack();
  await heading("QWER");
  assert.equal((await stored()).zones.length, 0);
  await click("‹ 返回範本清單");
  await page.getByRole("button", { name: /^NMIXX/ }).click();
  assert.equal(await page.locator(".template-presets li").count(), 6);
  await click("使用此範本");
  await page.getByRole("checkbox", { name: "A", exact: true }).check();
  await click("修改快速按鈕");
  await heading("修改快速按鈕");
  await click("取消");
  await heading("新增快選區");
  assert.deepEqual(await page.evaluate(() => ({ ...bt })), baseline);
  await page.evaluate(() => { window.failSave = true; });
  await click("儲存");
  await heading("新增快選區");
  assert.equal((await stored()).zones.length, 0);
  assert.ok((await page.locator("#error").innerText()).length > 0);
  await click("儲存");
  await heading("我的快選區");
  await page.waitForFunction(() => history.state.depth === 0);
  assert.equal((await stored()).zones.length, 1);
  assert.equal((await stored()).zones[0].presets.length, 6);
  assert.deepEqual(await page.evaluate(() => ({ ...bt })), baseline);
  await page.goForward(); // Saved drafts cannot be resurrected through browser history.
  await page.waitForFunction(() => history.state.depth === 0);
  await heading("我的快選區");
  await choose();
  await click("使用此範本");
  await page.getByRole("checkbox", { name: "A", exact: true }).check();
  await page.evaluate(() => {
    const data = JSON.parse(localStorage.getItem("fanlight-wand.settings"));
    data.devices = [{ deviceId: "b", profileId: "qwer", name: "B" }];
    data.zones[0].deviceIds = [];
    localStorage.setItem("fanlight-wand.settings", JSON.stringify(data));
  });
  await click("儲存");
  assert.equal(await page.getByRole("textbox").inputValue(), "QWER");
  await page.locator(".invalid-member").waitFor();
  assert.ok(await button("儲存").isDisabled());
  await click("移除失效選取");
  await page.getByRole("checkbox", { name: "B", exact: true }).check();
  await page.getByRole("textbox").fill("NMIXX");
  await click("儲存");
  assert.match(await page.locator("#error").innerText(), /重複/);
  assert.equal(await page.getByRole("textbox").inputValue(), "NMIXX");
  assert.ok(await page.getByRole("checkbox", { name: "B", exact: true }).isChecked());
  await page.getByRole("textbox").fill("Mine");
  await click("儲存");
  await heading("我的快選區");
  assert.deepEqual((await stored()).zones.map(zone => zone.name), ["NMIXX", "Mine"]);
  await page.waitForFunction(() => history.state.depth === 0);
  await page.goBack();
  await heading("Before app");
  await page.goForward();
  await heading("我的快選區");
  assert.equal((await stored()).zones.length, 2);
  assert.deepEqual(errors, []);
  await page.close();
}

(async () => {
  const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH });
  try { await run(browser); console.log("G03 browser checks passed"); }
  finally { await browser.close(); }
})();
