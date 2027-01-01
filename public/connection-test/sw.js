// This worker controls only /connection-test/ and never caches Bluetooth data.
const name = `fanlight-wand-connection-test-v10:${self.registration.scope}`;
const url = path => new URL(path, self.registration.scope).href;
const assets = ["./index.html", "./probe.js", "./ble.js", "../styles/base.css", "../src/ui/credits.js",
  "../src/bluetooth/registry.js", "../src/bluetooth/detector.js", "../src/bluetooth/adapter.js",
  "../src/bluetooth/profiles/qwer.js", "../src/bluetooth/profiles/nmixx.js",
  "../src/bluetooth/protocols/rgb8.js", "../src/bluetooth/protocols/nmixx.js",
  "../src/bluetooth/profiles/kbx5.js", "../src/bluetooth/protocols/kbx5.js", "../src/bluetooth/protocols/rgb.js",
  "../src/i18n/index.js", "../src/i18n/en.js", "../src/i18n/zh-Hant.js"].map(url);

self.addEventListener("install", event => {
  event.waitUntil(caches.open(name).then(cache => cache.addAll(assets)));
});

self.addEventListener("fetch", event => {
  const request = event.request;
  const key = request.url === url("./") ? assets[0] : request.url;
  if (request.method !== "GET" || !assets.includes(key)) return;
  event.respondWith(fetch(request).catch(async () => {
    const cached = await (await caches.open(name)).match(key);
    if (!cached) return Response.error();
    if (key !== assets[0]) return cached;
    const html = (await cached.text()).replace('data-i18n="network"', 'data-i18n="offline"');
    return new Response(html, { headers: { "Content-Type": "text/html; charset=utf-8" } });
  }));
});
