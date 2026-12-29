// Isolated browser test: mock Bluetooth, local files, no physical devices.
const assert = require("node:assert/strict");
const { readFile } = require("node:fs/promises");
const { chromium } = require("playwright");
const path = require("node:path");

async function run(browser) {
  const page = await browser.newPage({ viewport: { width: 375, height: 812 }, hasTouch: true });
  page.setDefaultTimeout(5000);
  const errors = [];
  page.on("pageerror", error => errors.push(error.message));
  await page.route("https://wand.test/**", async route => {
    const file = new URL(route.request().url()).pathname.slice(1) || "index.html";
    const location = path.join(__dirname, "../../public", file);
    if (file === "src/bluetooth/registry.js") {
      // Simulate two models sharing name/UUID but using different packet formats.
      const source = (await readFile(location, "utf8")).replace("profiles = [qwer, nmixx]",
        'profiles = [qwer, { ...qwer, id: "qwer-alt", name: "QWER Alt", protocolId: "nmixx" }]');
      return route.fulfill({ body: source, contentType: "text/javascript" });
    }
    return route.fulfill({ path: location });
  });
  await page.addInitScript(() => {
    const service = "8ec91001-f315-4f60-9fb8-838830daea50";
    const characteristic = "8ec91002-f315-4f60-9fb8-838830daea50";
    const devices = new Map(), authorized = new Set();
    window.bt = { choices: [], writes: [], failSave: false };
    class Device extends EventTarget {
      constructor(id) {
        super(); this.id = id; this.name = "BLS-QWER";
        this.gatt = {
          connected: false,
          connect: async () => { this.gatt.connected = true; return this.gatt; },
          disconnect: () => {
            if (!this.gatt.connected) return;
            this.gatt.connected = false;
            this.dispatchEvent(new Event("gattserverdisconnected"));
          },
          getPrimaryService: async uuid => {
            if (uuid !== service) throw new DOMException("Missing service", "NotFoundError");
            return { getCharacteristic: async uuid => {
              if (uuid !== characteristic) throw new DOMException("Missing channel", "NotFoundError");
              return { properties: { write: true }, writeValueWithResponse: async bytes => {
                if (!this.gatt.connected) throw new DOMException("Disconnected", "NetworkError");
                window.bt.writes.push({ id: this.id, bytes: [...bytes] });
              } };
            } };
          }
        };
      }
    }
    Object.defineProperty(navigator, "bluetooth", { configurable: true, value: {
      async requestDevice() {
        const id = window.bt.choices.shift();
        if (!id) throw new DOMException("Cancelled", "NotFoundError");
        if (!devices.has(id)) devices.set(id, new Device(id));
        authorized.add(id);
        return devices.get(id);
      },
      async getDevices() { return [...authorized].map(id => devices.get(id)); }
    } });
    const set = Storage.prototype.setItem;
    Storage.prototype.setItem = function(key, value) {
      if (key === "fanlight-wand.settings" && window.bt.failSave) {
        window.bt.failSave = false;
        throw new DOMException("Full", "QuotaExceededError");
      }
      return set.call(this, key, value);
    };
  });
  const button = name => page.getByRole("button", { name, exact: true });
  const click = name => button(name).click();
  const heading = name => page.getByRole("heading", { name, exact: true }).waitFor();
  const stored = () => page.evaluate(() => JSON.parse(localStorage.getItem("fanlight-wand.settings")));
  const pick = id => page.evaluate(id => window.bt.choices.push(id), id);
  const confirm = () => page.once("dialog", dialog => dialog.accept());
  const model = () => page.getByRole("combobox", { name: "手燈型號", exact: true });
  const checked = () => page.getByRole("checkbox", { name: "已目視確認顏色與型號正確" });

  await page.goto("https://wand.test/");
  await heading("我的快選區");
  await click("新增手燈"); // Cancelled chooser.
  assert.equal(await stored(), null);
  for (const id of ["a", "b"]) {
    await pick(id);
    await click("新增手燈");
    await heading("設定手燈");
    assert.ok(await button("儲存").isDisabled());
    await model().selectOption("qwer");
    assert.ok(await checked().isDisabled());
    await click("送出測試色");
    await page.getByText("測試色已送出，請目視確認手燈顏色。").waitFor();
    await checked().check();
    await page.locator('input[type="color"]').fill("#00ff00");
    assert.ok(await checked().isDisabled());
    assert.ok(await button("儲存").isDisabled());
    await click("送出測試色");
    await checked().check();
    await click("儲存");
    await heading("我的快選區");
  }
  assert.deepEqual((await stored()).devices.map(d => d.name), ["QWER 01", "QWER 02"]);
  await pick("a");
  await click("新增手燈");
  await heading("我的快選區");
  assert.equal((await stored()).devices.length, 2);
  const first = () => page.getByRole("region", { name: "QWER 01", exact: true });
  await first().getByRole("button", { name: "修改名稱" }).click();
  await page.getByRole("textbox").fill("qwer 02");
  await click("儲存");
  await page.getByText("手燈名稱不可重複").waitFor();
  await page.getByRole("textbox").fill("左手 <script>");
  await page.locator(".language").selectOption("en");
  assert.equal(await page.getByRole("textbox").inputValue(), "左手 <script>");
  await click("Save");
  await heading("My groups");
  await page.locator(".language").selectOption("zh-Hant");
  const left = () => page.getByRole("region", { name: "左手 <script>", exact: true });
  for (const name of ["第一區", "第二區"]) {
    await click("＋ 新增快選區");
    await page.getByRole("textbox").fill(name);
    await page.getByRole("checkbox", { name: "左手 <script>", exact: true }).check();
    await click("儲存");
    await heading("我的快選區");
  }
  await left().getByRole("button", { name: "忘記手燈" }).click();
  await heading("忘記手燈");
  await click("取消");
  await heading("我的快選區");
  assert.equal((await stored()).devices.length, 2);
  const before = await stored();
  await left().getByRole("button", { name: "修正型號" }).click();
  await heading("設定手燈");
  assert.ok(await page.getByRole("textbox", { name: "顯示名稱", exact: true }).isDisabled());
  await model().selectOption("qwer-alt");
  await click("送出測試色");
  await checked().check();
  confirm();
  await click("取消");
  await heading("我的快選區");
  assert.deepEqual(await stored(), before);
  await left().getByRole("button", { name: "修正型號" }).click();
  await heading("設定手燈");
  await model().selectOption("qwer-alt");
  await click("送出測試色");
  await checked().check();
  await page.evaluate(() => { window.bt.failSave = true; });
  await click("儲存");
  await heading("設定手燈");
  assert.deepEqual(await stored(), before);
  assert.ok(await checked().isChecked());
  await click("儲存");
  await heading("我的快選區");
  const after = await stored();
  assert.equal(after.devices[0].profileId, "qwer-alt");
  assert.equal(after.devices[0].name, "左手 <script>");
  assert.deepEqual(after.zones, before.zones);
  await page.getByRole("region", { name: "QWER 02", exact: true }).getByRole("button", { name: "忘記手燈" }).click();
  await heading("忘記手燈");
  assert.ok(await button("儲存").isDisabled());
  await page.getByRole("checkbox").check();
  assert.equal((await stored()).devices.length, 2);
  await click("儲存");
  await page.waitForFunction(() => JSON.parse(localStorage.getItem("fanlight-wand.settings")).devices.length === 1);
  assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
  assert.deepEqual(errors, []);
  await page.screenshot({ path: path.join(require("node:os").tmpdir(), "fanlight-c04-mobile.png"), fullPage: true });
  // C05: a manual choice belongs only to the open group.
  await page.locator(".zone").first().click();
  await heading("第一區");
  await pick("a");
  await click("手動連線");
  await page.getByText(/QWER Alt · 已連線/).waitFor();
  const previous = await stored();
  await pick("c");
  await click("手動連線");
  await heading("替換手燈");
  await page.getByText(/第一區.*左手 <script>.*BLS-QWER/).waitFor();
  assert.ok(await button("儲存").isDisabled());
  confirm();
  await click("取消");
  await heading("第一區");
  assert.deepEqual(await stored(), previous);
  await pick("c");
  await click("手動連線");
  await heading("替換手燈");
  await model().selectOption("qwer");
  await page.locator("input[type=text]").fill("右手");
  await click("送出測試色");
  await checked().check();
  assert.ok(await button("儲存").isDisabled());
  await page.locator(".language").selectOption("en");
  await page.getByRole("checkbox", { name: "Replace the light stick in this group only" }).check();
  await page.evaluate(() => { window.bt.failSave = true; });
  await click("Save");
  await heading("Replace light stick");
  assert.deepEqual(await stored(), previous);
  await click("Save");
  await heading("第一區");
  await page.getByRole("region", { name: "右手" }).waitFor();
  assert.deepEqual((await stored()).zones[0].deviceIds, ["c"]);
  assert.deepEqual((await stored()).zones[1], previous.zones[1]);
  await pick("a");
  await click("Connect manually");
  await heading("Replace light stick");
  assert.ok(await page.locator("input[type=text]").isDisabled());
  await page.getByRole("checkbox", { name: "Replace the light stick in this group only" }).check();
  await click("Save");
  await heading("第一區");
  assert.deepEqual((await stored()).zones, previous.zones);
  assert.equal((await stored()).devices.length, 2);
  assert.deepEqual(errors, []);
  await page.locator(".language").selectOption("zh-Hant");
  await click("‹ 返回首頁");
  await heading("我的快選區");
  for (const name of ["左手 <script>", "右手"]) {
    await page.getByRole("region", { name, exact: true }).getByRole("button", { name: "忘記手燈" }).click();
    await page.getByRole("checkbox").check();
    await click("儲存");
    await heading("我的快選區");
  }
  assert.deepEqual((await stored()).zones.map(zone => zone.deviceIds), [[], []]);
  await page.locator(".zone").first().click();
  await page.getByText(/請先新增手燈/).waitFor();
  assert.ok(await button("新增手燈").isEnabled());
  assert.deepEqual(errors, []);
  console.log("C04 and C05 browser checks passed");
}

(async () => {
  const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH });
  try { await run(browser); } finally { await browser.close(); }
})();
