// Optional browser suite. See README for the isolated Playwright installation.
const assert = require("node:assert/strict");
const { chromium } = require("playwright");
const path = require("node:path");

async function run(browser) {
  const page = await browser.newPage({ viewport: { width: 375, height: 812 }, hasTouch: true });
  page.setDefaultTimeout(3000);
  const errors = [];
  page.on("pageerror", error => errors.push(error.message));
  await page.route("https://wand.test/**", route => {
    const file = new URL(route.request().url()).pathname.replace(/\/$/, "/index.html").slice(1);
    return route.fulfill({ path: path.join(__dirname, "../../public", file) });
  });
  const button = name => page.getByRole("button", { name, exact: true });
  const click = name => button(name).click();
  const heading = name => page.getByRole("heading", { name, exact: true }).waitFor();
  const stored = () => page.evaluate(() => JSON.parse(localStorage.getItem("fanlight-wand.settings")));
  const nameInput = page.getByRole("textbox");
  const box = page.getByRole("checkbox").first();
  const confirm = (accept = true) => page.once("dialog", d => accept ? d.accept() : d.dismiss());

  async function checkCredits() {
    const credits = page.locator(".credits");
    assert.match(await credits.innerText(), /與藝人團體、其經紀公司及手燈製造商均無關聯/);
    assert.equal(await credits.locator('p:has([data-i18n="creditsSource"]) a').count(), 4);
    assert.deepEqual(await credits.locator("a").evaluateAll(links => links.map(link => link.href)), [
      "https://lightstick.1yeol.fans/",
      "https://github.com/Midknight88/The-Front-Row-Experience",
      "https://github.com/tshih5/lightstick-control",
      "https://marron-glaces.hatenablog.com/entry/2024/05/18/191514"
    ]);
  }
  const bounds = () => page.locator("main").evaluate(el => {
    const { x, width } = el.getBoundingClientRect();
    return { x, width, overflow: document.documentElement.scrollWidth > innerWidth };
  });
  await page.goto("https://wand.test/");
  await checkCredits();
  const widths = [320, 390, 1280];
  const home = [];
  for (const width of widths) {
    await page.setViewportSize({ width, height: 812 });
    home.push(await bounds());
  }
  await page.locator(".devices a").click();
  await heading("手燈連線測試");
  await page.locator("#model").selectOption("KING BLADE X10 V");
  await checkCredits();
  for (const [i, width] of widths.entries()) {
    await page.setViewportSize({ width, height: 812 });
    assert.deepEqual(await bounds(), { ...home[i], overflow: false });
  }
  await page.setViewportSize({ width: 375, height: 812 });
  await page.goto("https://wand.test/");
  await heading("我的快選區");
  assert.equal(await page.locator('a[href="./connection-test/"]').count(), 2);
  assert.equal(await page.locator("h1").evaluate(el => getComputedStyle(el).outlineStyle), "none");
  await page.keyboard.press("Tab");
  assert.equal(await page.locator(".help-link:focus-visible").evaluate(el => getComputedStyle(el).outlineStyle), "solid");
  await click("使用說明");
  await heading("使用說明");
  await page.getByText("KING BLADE X10 V (KBX5)", { exact: true }).waitFor();
  assert.equal(await page.locator(".help-content > section:first-child p").count(), 0);
  assert.equal(await page.locator(".guide li").count(), 4);
  const pwa = page.locator(".pwa-guide");
  assert.match(await pwa.innerText(), /安裝並建立捷徑/);
  assert.equal(await pwa.locator("h3").first().innerText(), "iPhone · Bluefy");
  assert.match(await pwa.innerText(), /請用 Bluefy 連接與控制手燈/);
  await page.locator(".faq summary").first().click();
  assert.equal(await page.locator(".faq details[open] p").count(), 2);
  assert.ok(await page.locator(".help-content p + p").evaluateAll(nodes =>
    nodes.length > 10 && nodes.every(node => parseFloat(getComputedStyle(node).marginTop) > 0)));
  const flags = page.locator(".faq details").filter({ hasText: "chrome://flags" });
  await flags.locator("summary").click();
  assert.deepEqual(await flags.locator("code").allTextContents(), [
    "chrome://flags/#enable-experimental-web-platform-features",
    "chrome://flags/#enable-web-bluetooth-new-permissions-backend"
  ]);
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth), false);
  const storeLinks = page.getByRole("link", { name: /Bluefy/ });
  assert.equal(await storeLinks.count(), 2);
  assert.equal(await storeLinks.first().getAttribute("href"), "https://apps.apple.com/app/id1492822055");
  await page.locator(".language").selectOption("en");
  await heading("User guide");
  await flags.locator("summary").click();
  assert.match(await flags.innerText(), /Relaunch/);
  assert.match(await pwa.innerText(), /Use Bluefy to connect/);
  assert.match(await pwa.innerText(), /Add to Home screen/);
  assert.equal(await storeLinks.count(), 1);
  await click("‹ Home");
  await heading("My groups");
  await heading("References and credits");
  await page.locator(".language").selectOption("zh-Hant");
  assert.equal(await stored(), null);
  await page.getByRole("button", { name: "連接第一支手燈 →" }).waitFor();
  assert.equal(await page.locator(".zones > button + .empty h2").textContent(), "建立第一個快選區");
  await page.evaluate(() => localStorage.setItem("fanlight-wand.a02.QWER", "test-device"));
  await page.reload();
  await click("儲存");
  for (const name of ["First", "第二區"]) {
    await click("＋ 新增快選區");
    await nameInput.fill(name);
    assert.ok(await button("儲存").isDisabled());
    await box.check();
    await box.uncheck();
    await box.check();
    await click("儲存");
    await heading("我的快選區");
  }
  assert.deepEqual((await stored()).zones.map(z => z.deviceIds), [["test-device"], ["test-device"]]);
  await page.locator(".zone").first().click();
  await page.getByText("尚未設定快速按鈕").waitFor();
  assert.ok(await button("辨識").isDisabled());
  const icons = page.locator(".control-heading :is(h1, h2) + button");
  assert.deepEqual(await icons.allTextContents(), ["", ""]);
  assert.equal(await icons.locator("svg").count(), 2);
  await click("修改手燈");
  assert.ok(await page.locator("[data-identify]").first().isDisabled());
  await box.uncheck();
  assert.ok(await button("儲存").isDisabled());
  confirm(false);
  await page.goBack();
  await page.waitForFunction(() => history.state.depth === 2);
  assert.ok(!await box.isChecked());
  confirm();
  await click("取消");
  await click("修改名稱");
  await nameInput.fill("第二區");
  await click("儲存");
  await page.getByText("快選區名稱不可重複").waitFor();
  await nameInput.fill("改名");
  await click("儲存");
  await heading("改名");
  await click("‹ 返回首頁");
  await click("管理");
  const handle = await page.locator(".handle").first().boundingBox();
  await page.mouse.move(handle.x + 10, handle.y + 10);
  await page.mouse.down();
  await page.mouse.move(handle.x + 10, handle.y + 90, { steps: 5 });
  await page.mouse.up();
  assert.equal(await page.locator(".order strong").first().textContent(), "第二區");
  confirm();
  await page.goBack();
  await heading("我的快選區");
  assert.deepEqual((await stored()).zones.map(z => z.name), ["改名", "第二區"]);
  await click("管理");
  const client = await page.context().newCDPSession(page);
  const touch = (type, y) => client.send("Input.dispatchTouchEvent", {
    type, touchPoints: y ? [{ x: handle.x + 12, y: handle.y + y }] : []
  });
  await touch("touchStart", 12);
  await touch("touchMove", 87);
  await touch("touchEnd");
  await page.waitForFunction(() => document.querySelector(".order strong").textContent === "第二區");
  await click("上移 改名");
  await click("下移 改名");
  await click("儲存");
  await heading("我的快選區");
  assert.equal((await stored()).zones[0].name, "第二區");
  await click("管理");
  confirm();
  await button("刪除").first().click();
  assert.equal((await stored()).zones.length, 2);
  await click("儲存");
  await heading("我的快選區");
  await page.reload();
  await heading("我的快選區");
  assert.deepEqual((await stored()).zones.map(z => z.name), ["改名"]);
  assert.equal((await stored()).devices.length, 1);
  await page.evaluate(() => localStorage.setItem("fanlight-wand.a02.NMIXX", "second-device"));
  await page.reload();
  await click("儲存");
  await page.locator(".zone").click();
  await click("修改手燈");
  await page.getByRole("checkbox", { name: "NMIXX 01" }).check();
  await box.uncheck();
  await click("儲存");
  await heading("改名");
  await page.getByText("NMIXX 01", { exact: true }).waitFor();
  assert.deepEqual((await stored()).zones[0].deviceIds, ["second-device"]);
  assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
  const language = page.locator(".language");
  await click("修改名稱");
  await nameInput.fill("東京 Live");
  await language.selectOption("en");
  await heading("Rename");
  assert.equal(await nameInput.inputValue(), "東京 Live");
  assert.equal(await page.locator("html").getAttribute("lang"), "en");
  assert.equal((await stored()).zones[0].name, "改名");
  await click("Save");
  await heading("東京 Live");
  await click("‹ Home");
  await heading("My groups");
  await page.reload();
  await heading("My groups");
  assert.equal(await page.locator(".zone small").textContent(), "1 light stick · 0 presets");
  await click("＋ New group");
  await nameInput.fill("東京 live");
  await box.check();
  await click("Save");
  await page.getByText("Group names must be unique.").waitFor();
  await language.selectOption("zh-Hant");
  assert.ok(await box.isChecked());
  assert.equal(await nameInput.inputValue(), "東京 live");
  confirm();
  await click("取消");
  await heading("我的快選區");
  // Nested editing only updates the unsaved parent.
  const beforePresets = await stored();
  await click("＋ 新增快選區");
  await nameInput.fill("舞台");
  await box.check();
  await click("新增快速按鈕");
  await heading("修改快速按鈕");
  const hex = page.getByLabel("HEX", { exact: true });
  const slider = page.getByRole("slider");
  const presetName = page.getByLabel("按鈕名稱（選填）");
  assert.equal(await hex.inputValue(), "#FFFFFF");
  assert.equal(await slider.inputValue(), "100");
  await hex.fill("ff80");
  assert.ok(await button("儲存").isDisabled());
  await page.getByText(/請輸入六位 HEX/).waitFor();
  await language.selectOption("en");
  assert.equal(await hex.inputValue(), "ff80");
  await language.selectOption("zh-Hant");
  await hex.fill("ff80c0");
  await slider.fill("0");
  await presetName.fill("名".repeat(21));
  assert.ok(await button("儲存").isDisabled());
  await presetName.fill("  粉紅  ");
  await click("新增快速按鈕");
  await page.locator("input[type=color]").fill("#123456");
  assert.equal(await hex.inputValue(), "#123456");
  await slider.fill("37");
  await click("上移 #123456");
  await click("儲存");
  await heading("新增快選區");
  assert.deepEqual(await stored(), beforePresets);
  await click("儲存");
  await heading("我的快選區");
  const created = (await stored()).zones.at(-1);
  assert.deepEqual(created.presets.map(p => [p.name, p.hex, p.brightness]),
    [["", "#123456", 37], ["粉紅", "#FF80C0", 0]]);
  await page.locator(".zone").last().click();
  await page.getByText("#123456", { exact: true }).waitFor();
  await click("修改快速按鈕");
  await page.locator(".edit-preset").first().click();
  await hex.fill("ff80c0");
  await presetName.fill("粉紅");
  const handles = page.locator(".preset-row .handle");
  const start = await handles.first().boundingBox();
  const end = await handles.last().boundingBox();
  await page.mouse.move(start.x + 8, start.y + 8);
  await page.mouse.down();
  await page.mouse.move(end.x + 8, end.y + 8, { steps: 5 });
  await page.mouse.up();
  await click("儲存");
  await heading("舞台");
  const reordered = (await stored()).zones.at(-1);
  assert.deepEqual(reordered.presets.map(p => p.id), created.presets.map(p => p.id).reverse());
  assert.deepEqual(reordered.presets.map(p => p.name), ["粉紅", "粉紅"]);
  await click("修改快速按鈕");
  const remove = () => page.getByRole("button", { name: "刪除", exact: true }).first().click();
  confirm();
  await remove();
  confirm();
  await click("取消");
  await heading("舞台");
  assert.deepEqual((await stored()).zones.at(-1), reordered);
  await click("修改快速按鈕");
  for (let i = 0; i < 2; i++) { confirm(); await remove(); }
  assert.deepEqual((await stored()).zones.at(-1), reordered);
  await click("儲存");
  await heading("舞台");
  assert.ok(await button("全部熄燈").isVisible());
  assert.ok(await button("下一色").isDisabled());
  assert.ok(await button("新增快速按鈕").isVisible());
  assert.deepEqual((await stored()).zones.at(-1).presets, []);
  assert.deepEqual(errors, []);
}

(async () => {
  const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH });
  try { await run(browser); console.log("B04 browser checks passed"); }
  finally { await browser.close(); }
})();
