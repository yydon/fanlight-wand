// This worker controls only /a02/ and never caches Bluetooth data.
const name = "fanlight-wand-a02-v1";
const url = path => new URL(path, self.registration.scope).href;
const assets = ["./index.html", "./probe.js", "./ble.js", "../styles/base.css"].map(url);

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
    const html = (await cached.text()).replace("網路或瀏覽器", "離線快取");
    return new Response(html, { headers: { "Content-Type": "text/html; charset=utf-8" } });
  }));
});
