import { hasAdGuard } from "./content-filter.js";

// Registration can resolve before installation fails. Only report an active worker.
export async function prepareOffline() {
  if (!window.isSecureContext || !navigator.serviceWorker) return false;
  try {
    if (hasAdGuard()) {
      // Keep an existing offline installation; register() could start an update.
      const existing = await navigator.serviceWorker.getRegistration("./");
      return existing?.active?.state === "activated" ? existing : false;
    }
    const registration = await navigator.serviceWorker.register("./sw.js", { updateViaCache: "none" });
    const worker = registration.active ?? registration.installing ?? registration.waiting;
    if (!worker) return false;
    return await new Promise(resolve => {
      function check() {
        if (!["activated", "redundant"].includes(worker.state)) return;
        worker.removeEventListener("statechange", check);
        resolve(worker.state === "activated" ? registration : false);
      }
      worker.addEventListener("statechange", check);
      check();
    });
  } catch {
    // Online controls still work when the browser blocks offline storage.
    return false;
  }
}
