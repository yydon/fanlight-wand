const assert = require("node:assert/strict");
const { readFile } = require("node:fs/promises");
const path = require("node:path");
const { chromium } = require("playwright");

async function run(browser, { injected, existing }) {
  const context = await browser.newContext({ serviceWorkers: "block" });
  const page = await context.newPage();
  page.setDefaultTimeout(5000);
  const errors = [];
  page.on("pageerror", error => errors.push(error.message));
  await page.addInitScript(existing => {
    window.calls = { register: 0, update: 0, messages: 0 };
    const worker = new EventTarget();
    worker.state = "activated";
    worker.postMessage = (message, ports) => {
      calls.messages++;
      ports[0].postMessage({ version: "current", current: "current", notice: false });
    };
    const registration = new EventTarget();
    registration.active = worker;
    registration.update = async () => { calls.update++; };
    Object.defineProperty(navigator, "serviceWorker", { configurable: true, value: {
      controller: null,
      getRegistration: async () => existing ? registration : undefined,
      register: async () => { calls.register++; return registration; }
    } });
  }, existing);
  await page.route("https://wand.test/**", async route => {
    const file = new URL(route.request().url()).pathname.slice(1) || "index.html";
    const location = path.join(__dirname, "../../public", file);
    if (file === "index.html") {
      let html = await readFile(location, "utf8");
      if (injected) html = html.replace("<head>", '<head><script type="application/json" src="//local.adguard.org?test"></script>');
      return route.fulfill({ body: html, contentType: "text/html" });
    }
    return route.fulfill({ path: location });
  });
  await page.goto("https://wand.test/");
  await page.locator("#checks summary").click();
  await page.locator("#check-update").waitFor();
  if (!injected) {
    await page.locator("#check-update").click();
    await page.waitForFunction(() => calls.update === 1);
    assert.equal(await page.evaluate(() => calls.register), 1);
    await page.evaluate(() => {
      const script = document.createElement("script");
      script.type = "application/json";
      script.src = "https://local.adguard.org?late";
      document.head.append(script);
    });
  } else {
    assert.deepEqual(await page.evaluate(() => ({ ...calls })), { register: 0, update: 0, messages: 0 });
    assert.equal(await page.locator("#offline").getAttribute("data-ok"), String(existing));
  }
  const baseline = await page.evaluate(() => ({ ...calls }));
  await page.evaluate(() => {
    window.dispatchEvent(new Event("online"));
    document.dispatchEvent(new Event("visibilitychange"));
  });
  await page.locator("#check-update").click();
  assert.match(await page.locator("#update-result").innerText(), /AdGuard.*無法更新/);
  assert.equal(await page.locator("#update").isVisible(), false);
  assert.deepEqual(await page.evaluate(() => ({ ...calls })), baseline);
  await page.locator(".language").selectOption("en");
  await page.locator("#check-update").click();
  assert.match(await page.locator("#update-result").innerText(), /AdGuard.*Updates are unavailable/);
  // Removing the element does not undo content filtering in this document.
  await page.evaluate(() => document.querySelectorAll('script[src*="local.adguard.org"]').forEach(script => script.remove()));
  await page.locator("#check-update").click();
  assert.match(await page.locator("#update-result").innerText(), /AdGuard/);
  assert.deepEqual(await page.evaluate(() => ({ ...calls })), baseline);
  assert.deepEqual(errors, []);
  await context.close();
}

(async () => {
  const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH });
  try {
    await run(browser, { injected: true, existing: false });
    await run(browser, { injected: true, existing: true });
    await run(browser, { injected: false, existing: true });
    console.log("AdGuard checks passed: first install, existing cache, late injection and bilingual manual feedback");
  } finally { await browser.close(); }
})();
