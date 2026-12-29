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
    const file = new URL(route.request().url()).pathname.slice(1) || "index.html";
    return route.fulfill({ path: path.join(__dirname, "../../public", file) });
  });
  const button = name => page.getByRole("button", { name, exact: true });
  const click = name => button(name).click();
  const heading = name => page.getByRole("heading", { name, exact: true }).waitFor();
  const stored = () => page.evaluate(() => JSON.parse(localStorage.getItem("fanlight-wand.settings")));
  const nameInput = page.getByRole("textbox");
  const box = page.getByRole("checkbox").first();
  const confirm = (accept = true) => page.once("dialog", d => accept ? d.accept() : d.dismiss());

  await page.goto("https://wand.test/");
  await heading("我的快選區");
  assert.equal(await stored(), null);
  await page.getByRole("button", { name: "連接第一支手燈 →" }).waitFor();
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
  assert.deepEqual(errors, []);
}

(async () => {
  const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH });
  try { await run(browser); console.log("B04 browser checks passed"); }
  finally { await browser.close(); }
})();
