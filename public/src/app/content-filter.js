// Detect the injected script observed during offline integrity checks.
// This does not probe extensions, installed software or external services.
const detectedDocuments = new WeakSet();

export function hasAdGuard(document = globalThis.document) {
  if (!document) return false;
  if (detectedDocuments.has(document)) return true;
  const detected = [...document.querySelectorAll("script[src]")].some(script => {
    try {
      const url = new URL(script.getAttribute("src"), document.baseURI);
      return ["http:", "https:"].includes(url.protocol) && url.hostname === "local.adguard.org";
    } catch { return false; }
  });
  if (detected) detectedDocuments.add(document);
  return detected;
}
