// Mobile layout and touchscreen regression checks. Local files, no radio access.
const assert = require("node:assert/strict");
const { chromium } = require("playwright");
const path = require("node:path");

async function run(browser, width, height, lang) {
  const page = await browser.newPage({ viewport: { width, height }, isMobile: true,
    hasTouch: true, colorScheme: "dark", deviceScaleFactor: 2 });
  page.setDefaultTimeout(4000);
  const errors = [];
  page.on("pageerror", error => errors.push(error.message));
  await page.route("https://wand.test/**", route => {
    const file = new URL(route.request().url()).pathname.slice(1) || "index.html";
    return route.fulfill({ path: path.join(__dirname, "../../public", file) });
  });
  await page.addInitScript(() => {
    const devices = Array.from({ length: 12 }, (_, i) => ({
      deviceId: String(i), name: "Light".repeat(5) + i, profileId: "qwer"
    }));
    const presets = Array.from({ length: 36 }, (_, i) => ({
      id: String(i), name: "Color".repeat(3) + i, hex: i % 2 ? "#FFFFFF" : "#000000", brightness: i
    }));
    const zones = Array.from({ length: 24 }, (_, i) => ({
      id: String(i), name: "Concert".repeat(4) + i, deviceIds: devices.map(d => d.deviceId), presets
    }));
    localStorage.setItem("fanlight-wand.settings", JSON.stringify({ schemaVersion: 1, devices, zones }));
    Object.defineProperty(navigator, "bluetooth", { value: { requestDevice() {}, async getDevices() { return []; } } });
  });
  await page.goto("https://wand.test/");
  await page.locator(".language").selectOption(lang);
  const app = page.locator("#app");
  const tap = selector => app.locator(selector).first().tap();
  const check = async screen => {
    const issues = await page.evaluate(expectedWidth => {
      const bad = [];
      if (innerWidth !== expectedWidth || document.documentElement.scrollWidth > expectedWidth) bad.push(["width", document.documentElement.scrollWidth, innerWidth]);
      for (const node of document.querySelectorAll("button,select,.handle,label:has(input[type=checkbox])")) {
        const r = node.getBoundingClientRect();
        if (!r.height) continue;
        if (r.left < -1 || r.right > innerWidth + 1 || r.width < 43.9 || r.height < 43.9)
          bad.push([node.className || node.textContent.slice(0, 20), r.x, r.width, r.height]);
      }
      return bad.slice(0, 4);
    }, width);
    assert.deepEqual(issues, [], screen + " " + width + " " + lang + JSON.stringify(issues));
  };
  await app.locator(".zone").first().waitFor();
  await check("home");
  const [add, disconnect] = await app.locator(".device-toolbar button").evaluateAll(buttons =>
    buttons.map(button => button.getBoundingClientRect().toJSON()));
  assert.ok(disconnect.left > add.right || disconnect.top > add.bottom, "device buttons need a gap");
  await tap(".help-link");
  await tap(".faq summary");
  await check("guide");
  await tap(".quiet");
  await app.locator(".zone").first().waitFor();
  assert.equal(await page.evaluate(() => getComputedStyle(document.documentElement).colorScheme), "dark");
  const homeCard = app.locator(".device-card").first();
  const en = lang === "en";
  for (const action of en ? ["Rename", "Forget light stick", "Connect manually"] : ["修改名稱", "忘記手燈", "手動連線"]) {
    assert.ok(await homeCard.getByRole("button", { name: action, exact: true }).isVisible());
  }
  await tap(".zone");
  await app.locator(".zone-devices .device-card").last().waitFor();
  await check("control");
  assert.deepEqual(await app.locator(".device-card").first().locator("button").allTextContents(),
    en ? ["Identify", "Connect manually"] : ["辨識", "手動連線"]);
  const off = app.locator(".all-off");
  const pos = await off.boundingBox();
  assert.ok(pos.y + pos.height <= height && pos.y >= height - 105);
  const next = app.locator(".control-dock .next-color");
  const presets = app.locator(".preset-grid button");
  await next.tap();
  assert.equal(await presets.first().getAttribute("aria-pressed"), "true");
  await presets.nth(2).tap();
  await next.tap();
  assert.equal(await presets.nth(3).getAttribute("aria-pressed"), "true");
  const last = presets.last();
  await last.tap();
  assert.equal(await last.getAttribute("aria-pressed"), "true");
  assert.equal(await app.locator(".preset-grid [aria-pressed=true]").count(), 1);
  assert.deepEqual(await off.boundingBox(), pos);
  assert.equal(await last.evaluate(el => getComputedStyle(el, "::after").content.includes("✓")), true);
  assert.ok(await last.evaluate(el => el.getBoundingClientRect().bottom <= document.querySelector(".off-bar").getBoundingClientRect().top));
  await next.tap();
  assert.equal(await presets.first().getAttribute("aria-pressed"), "true");
  await off.tap();
  assert.equal(await off.getAttribute("aria-pressed"), "true");
  assert.equal(await last.getAttribute("aria-pressed"), "false");
  await tap(".connection-count");
  assert.equal(await app.locator(".zone-devices .device-card").count(), 12);
  assert.ok(await app.locator(".members h2").evaluate(el => el.getBoundingClientRect().top < innerHeight / 2));
  assert.match(await app.locator(".connection-count").textContent(), /0 \/ 12/);
  await tap(".back-presets");
  assert.ok(await app.locator(".palette h2").evaluate(el => el.getBoundingClientRect().top < innerHeight / 2));
  await page.evaluate(() => scrollTo(0, document.documentElement.scrollHeight));
  const manage = app.locator(".members h2 + button");
  await manage.scrollIntoViewIfNeeded();
  assert.ok(await manage.evaluate(el => el.getBoundingClientRect().bottom <= document.querySelector(".off-bar").getBoundingClientRect().top));
  await manage.tap();
  await app.locator("[data-identify]").first().waitFor();
  await check("members");
  assert.equal(await app.locator("[data-identify]").count(), 12);
  assert.equal(await app.locator(".device-actions").count(), 0);
  assert.equal(await app.locator("input[type=checkbox]").count(), 12);
  assert.equal(await app.locator(".off-bar").count(), 0);
  await app.locator("input[type=checkbox]").last().tap();
  assert.ok(await app.locator(".actions .primary").isEnabled());
  await app.locator("input[type=checkbox]").last().tap();
  await tap(".actions button");
  await tap(".manage-presets");
  await check("preset list");
  await drag(page, ".preset-list", height);
  await tap(".edit-preset");
  await check("preset editor");
  await app.locator(".preset-actions .primary").tap();
  await tap(".quiet");
  await tap(".bar button");
  await check("zone order");
  await drag(page, ".list", height);
  await app.locator(".primary").tap();
  await app.locator(".zone").first().waitFor();
  assert.deepEqual(errors, []);
  await page.close();
  console.log("Mobile checks passed", width, height, lang);
}

async function drag(page, selector, height) {
  const list = page.locator(selector);
  await list.locator(".handle").first().evaluate(el => el.scrollIntoView({ block: "start" }));
  const start = await list.locator(".handle").first().boundingBox();
  const original = await list.locator("strong").first().textContent();
  const y = await page.evaluate(() => scrollY);
  const client = await page.context().newCDPSession(page);
  const touch = (type, top) => client.send("Input.dispatchTouchEvent", {
    type, touchPoints: top === undefined ? [] : [{ x: start.x + 15, y: top }]
  });
  await touch("touchStart", start.y + 15);
  await touch("touchMove", height - 24);
  await page.waitForFunction(initial => scrollY > initial + innerHeight, y);
  await touch("touchEnd");
  await page.waitForFunction(name => document.querySelector(".order strong").textContent !== name, original);
  await client.detach();
}

(async () => {
  const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH });
  try {
    for (const size of [[320, 568, "en"], [390, 844, "zh-Hant"], [740, 360, "en"]]) await run(browser, ...size);
  } finally { await browser.close(); }
})();
