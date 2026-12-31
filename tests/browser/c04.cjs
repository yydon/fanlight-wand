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
      const source = (await readFile(location, "utf8")).replace("profiles = [qwer, nmixx, kbx5]",
        'profiles = [qwer, { ...qwer, id: "qwer-alt", name: "QWER Alt", protocolId: "nmixx" }]');
      return route.fulfill({ body: source, contentType: "text/javascript" });
    }
    return route.fulfill({ path: location });
  });
  await page.addInitScript(() => {
    const service = "8ec91001-f315-4f60-9fb8-838830daea50";
    const characteristic = "8ec91002-f315-4f60-9fb8-838830daea50";
    const devices = new Map(), authorized = new Set();
    window.bt = { choices: [], writes: [], failSave: false, failures: 0,
      attempts: 0, link: id => devices.get(id).gatt,
      drop: id => devices.get(id).gatt.disconnect() };
    class Device extends EventTarget {
      constructor(id) {
        super(); this.id = id; this.name = "BLS-QWER";
        this.gatt = {
          connected: false,
          connect: async () => {
            window.bt.attempts++;
            if (window.bt.failures > 0) {
              window.bt.failures--;
              throw new DOMException("Out of range", "NetworkError");
            }
            this.gatt.connected = true;
            return this.gatt;
          },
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
                if (window.bt.writeFailures > 0) {
                  window.bt.writeFailures--;
                  throw new DOMException("Write failed", "NetworkError");
                }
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
  await page.waitForFunction(() => window.bt.writes.filter(w => w.id === "a").length >= 6);
  // T27: nested drafts never connect missing members or write partial HEX.
  await page.evaluate(() => { window.bt.drop("b"); window.bt.writes.length = 0; });
  await click("＋ 新增快選區");
  await page.getByRole("checkbox").first().check();
  await page.getByRole("checkbox").last().check();
  await click("新增快速按鈕");
  const hexField = page.getByLabel("HEX", { exact: true });
  const level = page.getByRole("slider");
  const written = () => page.evaluate(() => window.bt.writes.map(w => [w.id, ...w.bytes.slice(3, 6)]));
  await hexField.fill("ff8");
  await level.fill("50");
  assert.deepEqual(await written(), []);
  await hexField.fill("ff8000");
  await page.waitForFunction(() => window.bt.writes.length === 1);
  assert.deepEqual(await written(), [["a", 128, 64, 0]]);
  await click("儲存");
  await heading("新增快選區");
  await page.waitForFunction(() => window.bt.writes.length === 2);
  assert.deepEqual((await written())[1], ["a", 0, 0, 0]);
  assert.deepEqual((await stored()).zones, []);
  confirm();
  await click("取消");
  await heading("我的快選區");
  await page.getByRole("region", { name: "QWER 02", exact: true }).getByRole("button", { name: "重新連線" }).click();
  await page.getByRole("region", { name: "QWER 02", exact: true }).getByText(/已連線/).waitFor();
  await page.waitForFunction(() => window.bt.writes.filter(w => w.id === "b").length >= 4);
  assert.deepEqual((await written()).filter(w => w[0] === "b"), [
    ["b", 128, 128, 128], ["b", 0, 0, 0], ["b", 128, 128, 128], ["b", 0, 0, 0]
  ]);
  // T01: identical Bluetooth names must not cause a broadcast.
  await page.evaluate(() => { window.bt.writes.length = 0; });
  await first().getByRole("button", { name: "辨識" }).click();
  await page.waitForFunction(() => window.bt.writes.length >= 6);
  const flashes = await page.evaluate(() => window.bt.writes.map(w => [w.id, ...w.bytes.slice(3, 6)]));
  assert.deepEqual(flashes, [
    ["a", 128, 128, 128], ["a", 0, 0, 0], ["a", 128, 128, 128],
    ["a", 0, 0, 0], ["a", 128, 128, 128], ["a", 0, 0, 0]
  ]);
  const icons = first().locator(".device-heading h3 ~ button");
  assert.deepEqual(await icons.allTextContents(), ["", "", ""]);
  assert.equal(await icons.locator("svg").count(), 3);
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
  // T05: a retained connection does not replay the home hint.
  await page.waitForTimeout(1300);
  await page.evaluate(() => { window.bt.writes.length = 0; });
  await page.locator(".zone").first().click();
  await heading("第一區");
  await page.waitForTimeout(1300);
  assert.ok((await written()).length <= 1);
  // C05: a manual choice belongs only to the open group.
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
  // D03: use existing authorized devices and a long preset list on mobile.
  await click("‹ 返回首頁");
  await heading("我的快選區");
  await page.evaluate(() => {
    const key = "fanlight-wand.settings";
    const data = JSON.parse(localStorage.getItem(key));
    data.devices = [{ deviceId: "a", name: "Left", profileId: "qwer" }];
    data.zones[0].deviceIds = ["a"];
    data.zones[0].presets = Array.from({ length: 24 }, (_, i) => ({
      id: String(i), name: i ? "Color " + i : "", hex: "#FF8000", brightness: 50
    }));
    localStorage.setItem(key, JSON.stringify(data));
    window.bt.writes.length = 0;
  });
  const baseline = await stored();
  await page.locator(".zone").first().click();
  await page.getByText("已連線 1 / 1").waitFor();
  const grid = page.locator(".preset-grid button");
  assert.equal(await grid.count(), 24);
  await grid.first().click();
  assert.equal(await grid.first().getAttribute("aria-pressed"), "true");
  await page.waitForFunction(() => window.bt.writes.at(-1)?.bytes.slice(3, 6).join() === "128,64,0");
  const off = button("全部熄燈");
  const position = await off.boundingBox();
  await click("修改手燈");
  await click("取消");
  await heading("第一區");
  assert.equal(await grid.first().getAttribute("aria-pressed"), "true");
  await grid.last().scrollIntoViewIfNeeded();
  assert.deepEqual(await off.boundingBox(), position);
  await off.click();
  await page.waitForFunction(() => window.bt.writes.at(-1)?.bytes.slice(3, 6).join() === "0,0,0");
  assert.equal(await off.getAttribute("aria-pressed"), "true");
  assert.equal(await grid.first().getAttribute("aria-pressed"), "false");
  await click("‹ 返回首頁");
  await heading("我的快選區");
  assert.equal(await page.locator("#error").textContent(), "");
  assert.deepEqual(await stored(), baseline);
  await page.locator(".zone").first().click();
  assert.equal(await off.getAttribute("aria-pressed"), "false");
  assert.deepEqual(errors, []);
  // D04: the failed stick can be retried without reopening a chooser.
  await page.getByText("已連線 1 / 1").waitFor();
  await off.click();
  await page.waitForFunction(() => window.bt.writes.at(-1)?.bytes.slice(3, 6).join() === "0,0,0");
  await page.evaluate(() => {
    window.bt.failures = 4;
    window.bt.writes.length = 0;
    window.bt.drop("a");
  });
  await page.getByText(/等待重試.*第 1\/3 次重試，剩餘 3 秒/).waitFor();
  await page.getByText("已連線 0 / 1").waitFor();
  await grid.first().click();
  await page.getByText(/剩餘 2 秒/).waitFor();
  await page.getByText(/請檢查手燈電源及距離/).waitFor({ timeout: 13000 });
  await click("重新連線");
  await page.getByText("已連線 1 / 1").waitFor();
  await page.waitForFunction(() => window.bt.writes.length >= 5);
  assert.deepEqual(await page.evaluate(() => window.bt.writes.map(w => w.bytes.slice(3, 6))), [
    [128, 128, 128], [0, 0, 0], [128, 128, 128], [0, 0, 0], [128, 64, 0]
  ]);
  await page.evaluate(() => { window.bt.writes.length = 0; });
  assert.deepEqual(errors, []);
  // D05: two silent failures, then four failed writebacks and a manual recovery.
  await page.evaluate(() => { window.bt.writeFailures = 7; });
  for (const remaining of [6, 5]) {
    await grid.first().click();
    await page.waitForFunction(n => window.bt.writeFailures === n, remaining);
    assert.equal(await page.locator("#error").textContent(), "");
    assert.equal(await page.locator(".connection-count").textContent(), "已連線 1 / 1");
  }
  await grid.first().click();
  await page.getByText(/等待重試.*第 1\/3 次重試/).waitFor();
  await off.click();
  await page.getByText(/無法控制/).waitFor({ timeout: 13000 });
  assert.equal(await page.evaluate(() => window.bt.writeFailures), 0);
  await click("重新連線");
  await page.getByText("已連線 1 / 1").waitFor();
  assert.deepEqual(await page.evaluate(() => window.bt.writes.map(w => w.bytes.slice(3, 6))),
    [[0, 0, 0]]);
  assert.deepEqual(errors, []);
  // E01 / T20: a rejected save keeps the draft. A successful deletion
  // clears only the highlight and a reconnect restores the original RGB.
  await grid.first().click();
  await page.waitForFunction(() => window.bt.writes.at(-1)?.bytes.slice(3, 6).join() === "128,64,0");
  await click("修改快速按鈕");
  confirm();
  await page.getByRole("button", { name: "刪除", exact: true }).first().click();
  await page.evaluate(() => { window.bt.failSave = true; window.bt.writes.length = 0; });
  await click("儲存");
  await heading("修改快速按鈕");
  assert.equal(await page.locator(".preset-row").count(), 23);
  assert.deepEqual(await stored(), baseline);
  await click("儲存");
  await heading("第一區");
  assert.equal(await grid.count(), 23);
  assert.equal(await page.locator(".preset-grid [aria-pressed=true]").count(), 0);
  assert.equal(await off.getAttribute("aria-pressed"), "false");
  assert.equal(await page.evaluate(() => window.bt.writes.length), 0);
  await page.evaluate(() => window.bt.drop("a"));
  await page.waitForFunction(() => window.bt.writes.length > 0);
  assert.deepEqual(await page.evaluate(() => window.bt.writes.map(w => w.bytes.slice(3, 6))), [[128, 64, 0]]);
  assert.deepEqual(errors, []);
  // T09: preview, reject discard once, then restore the previous target.
  const savedBeforePreview = await stored();
  await click("修改快速按鈕");
  await page.locator(".edit-preset").first().click();
  await page.locator("input[type=color]").fill("#00ffff");
  await page.waitForFunction(() => window.bt.writes.at(-1).bytes.slice(3, 6).join() === "0,128,128");
  await level.fill("25");
  await page.waitForFunction(() => window.bt.writes.at(-1).bytes.slice(3, 6).join() === "0,64,64");
  await hexField.fill("0000ff");
  await page.waitForFunction(() => window.bt.writes.at(-1).bytes.slice(3, 6).join() === "0,0,64");
  assert.deepEqual(await stored(), savedBeforePreview);
  page.once("dialog", dialog => dialog.dismiss());
  await click("取消");
  await page.waitForFunction(() => history.state.depth === 2);
  await heading("修改快速按鈕");
  assert.deepEqual((await written()).at(-1), ["a", 0, 0, 64]);
  confirm();
  await click("取消");
  await heading("第一區");
  await page.waitForFunction(() => window.bt.writes.at(-1).bytes.slice(3, 6).join() === "128,64,0");
  await click("修改快速按鈕");
  await page.locator(".edit-preset").first().click();
  await hexField.fill("00ff00");
  await page.waitForFunction(() => window.bt.writes.at(-1).bytes.slice(3, 6).join() === "0,128,0");
  await click("儲存");
  await heading("第一區");
  assert.equal(await grid.first().getAttribute("aria-pressed"), "true");
  await page.evaluate(() => { window.bt.writes.length = 0; window.bt.drop("a"); });
  await page.waitForFunction(() => window.bt.writes.length > 0);
  assert.deepEqual(await written(), [["a", 0, 128, 0]]);
  assert.deepEqual(errors, []);
  // T14: simulate retained page lifecycle events and missing disconnect notifications.
  const attempts = await page.evaluate(() => window.bt.attempts);
  await click("修改快速按鈕");
  await page.locator(".edit-preset").first().click();
  await hexField.fill("ff0000");
  await page.waitForFunction(() => window.bt.writes.at(-1).bytes.slice(3, 6).join() === "128,0,0");
  const linked = await page.evaluate(() => {
    window.bt.writes.length = 0;
    window.dispatchEvent(new PageTransitionEvent("pagehide", { persisted: true }));
    document.dispatchEvent(new Event("freeze"));
    return window.bt.link("a").connected;
  });
  assert.ok(linked);
  await page.evaluate(() => {
    document.dispatchEvent(new Event("resume"));
    window.dispatchEvent(new PageTransitionEvent("pageshow", { persisted: true }));
    window.dispatchEvent(new Event("focus"));
  });
  await page.waitForFunction(() => window.bt.writes.length > 0);
  assert.deepEqual(await written(), [["a", 0, 128, 0]]);
  assert.equal(await hexField.inputValue(), "ff0000");
  assert.equal(await page.evaluate(() => window.bt.attempts), attempts);
  confirm();
  await click("取消");
  await heading("第一區");
  await page.evaluate(() => {
    window.bt.writes.length = 0;
    Object.defineProperty(document, "hidden", { value: true, configurable: true });
    document.dispatchEvent(new Event("visibilitychange"));
    window.bt.link("a").connected = false;
    delete document.hidden;
    document.dispatchEvent(new Event("visibilitychange"));
    window.dispatchEvent(new Event("focus"));
  });
  await page.waitForFunction(() => window.bt.writes.length > 0);
  assert.equal(await page.evaluate(() => window.bt.attempts), attempts + 1);
  assert.deepEqual(await written(), [["a", 0, 128, 0]]);
  assert.equal(await grid.first().getAttribute("aria-pressed"), "true");
  await page.reload();
  await heading("我的快選區");
  assert.deepEqual(errors, []);
  console.log("C04, C05, D03–D05, E01–E02 and F01 browser checks passed");
}

(async () => {
  const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH });
  try { await run(browser); } finally { await browser.close(); }
})();
