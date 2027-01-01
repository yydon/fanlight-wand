import { t } from "../i18n/index.js";
import { hasAdGuard } from "./content-filter.js";

function request(worker, type, expected) {
  return new Promise((resolve, reject) => {
    const { port1, port2 } = new MessageChannel();
    const timeout = setTimeout(() => finish(null), type === "apply" ? 30000 : 8000);
    function finish(value) {
      clearTimeout(timeout);
      port1.close();
      if (value) resolve(value);
      else reject(new Error(t("updateError")));
    }
    port1.onmessage = event => finish(event.data);
    worker.postMessage({ type, expected }, [port2]);
  });
}

// update() can resolve while the worker is still downloading its assets.
function waitForInstall(worker) {
  return new Promise((resolve, reject) => {
    const timeout = setTimeout(() => finish(false), 60000);
    function finish(ok) {
      clearTimeout(timeout);
      worker.removeEventListener("statechange", changed);
      if (ok) resolve();
      else reject(new Error(t("updateError")));
    }
    function changed() {
      if (worker.state !== "installing") finish(worker.state !== "redundant");
    }
    worker.addEventListener("statechange", changed);
    changed();
  });
}

// Ask the worker serving this page before rendering any home controls.
export async function showReleaseNotice() {
  const worker = navigator.serviceWorker?.controller;
  if (!worker) return;
  const state = await request(worker, "status");
  if (!state.notice) return state.current;
  const notice = document.getElementById("announcement");
  await new Promise(resolve => {
    notice.addEventListener("close", resolve, { once: true });
    notice.showModal();
  });
  await request(worker, "acknowledge", state.current);
  return state.current;
}

export async function currentVersionHash(registration) {
  const worker = navigator.serviceWorker?.controller ?? registration?.active;
  if (!worker) return null;
  const state = await request(worker, "status");
  return state.current;
}

export function watchUpdates(registration, leave) {
  const banner = document.getElementById("update");
  const check = document.getElementById("check-update");
  const apply = document.getElementById("apply-update");
  const later = document.getElementById("later");
  const result = document.getElementById("update-result");
  const main = document.querySelector("main");
  let offer, deferred, applying = false;
  check.hidden = false;

  function blocked(showMessage = false) {
    if (!hasAdGuard()) return false;
    offer = null;
    banner.hidden = true;
    if (showMessage) result.textContent = t("adGuardUpdateBlocked");
    return true;
  }
  const observer = new MutationObserver(() => blocked());
  observer.observe(document.documentElement, { childList: true, subtree: true, attributes: true, attributeFilter: ["src"] });

  function failed() {
    document.getElementById("error").textContent = t("updateError");
  }

  async function inspect() {
    if (blocked() || !registration) return;
    const worker = registration.waiting ?? registration.active;
    if (!worker || applying) return;
    const state = await request(worker, "status");
    if (blocked() || applying || worker !== (registration.waiting ?? registration.active)) return;
    offer = state.version !== state.current ? { worker, version: state.version } : null;
    banner.hidden = !offer || deferred === offer.version;
    if (offer) result.textContent = "";
  }

  function installing() {
    if (blocked() || !registration) return;
    const worker = registration.installing;
    if (!worker) return;
    worker.addEventListener("statechange", () => {
      if (worker.state === "installed") inspect().catch(failed);
    });
  }
  // A show may last for hours without a navigation. Background checks must
  // never surface network errors over the controls or interrupt a draft.
  function checkWhenVisible() {
    if (blocked() || !registration) return;
    if (document.hidden || !navigator.onLine || applying || registration.installing) return;
    registration.update().catch(() => {});
  }
  window.addEventListener("online", checkWhenVisible);
  document.addEventListener("visibilitychange", checkWhenVisible);
  registration?.addEventListener("updatefound", installing);
  installing();
  inspect().catch(failed);

  later.onclick = () => {
    if (!offer) return;
    deferred = offer.version;
    banner.hidden = true;
  };
  check.onclick = async () => {
    if (blocked(true)) return;
    check.disabled = true;
    deferred = null;
    result.textContent = t("checkingUpdate");
    try {
      if (!registration) throw new Error(t("updateError"));
      if (!registration.installing && (!offer || navigator.onLine)) {
        try { await registration.update(); }
        catch (error) {
          // An already downloaded release remains usable without the server.
          if (!offer) throw error;
        }
      }
      const pending = registration.installing;
      if (pending) {
        result.textContent = t("downloadingUpdate");
        await waitForInstall(pending);
      }
      await inspect();
      if (blocked(true)) return;
      if (applying) return;
      if (!offer) result.textContent = t("noUpdate");
      else if (!banner.hidden && check.getClientRects().length) {
        banner.scrollIntoView({ block: "center" });
      }
    } catch {
      result.textContent = t(hasAdGuard() ? "adGuardUpdateBlocked" : "updateError");
    }
    finally { check.disabled = false; }
  };
  apply.onclick = async () => {
    if (blocked(true)) return;
    if (!offer || applying) return;
    if (offer.worker !== (registration.waiting ?? registration.active) || offer.worker.state === "redundant") {
      await inspect().catch(failed);
      return;
    }
    if (!leave()) return;
    applying = true;
    main.inert = true;
    apply.textContent = t("applyingUpdate");
    const { worker, version } = offer;
    try {
      // Both workers serve the approved cache. Commit through the worker
      // that downloaded it without blocking on Chrome's activation lifecycle.
      const state = await request(worker, "apply", version);
      if (state.current !== version) throw new Error(t("updateError"));
      // Only the tab whose user confirmed the update may reload.
      location.reload();
    } catch {
      applying = false;
      main.inert = false;
      apply.textContent = t("applyUpdate");
      document.getElementById("error").textContent = t("applyError");
      await inspect().catch(() => {});
    }
  };
}
