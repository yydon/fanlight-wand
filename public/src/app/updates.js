import { t } from "../i18n/index.js";

function request(worker, type, expected) {
  return new Promise((resolve, reject) => {
    const { port1, port2 } = new MessageChannel();
    const timeout = setTimeout(() => finish(null), 8000);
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

function activate(worker, version) {
  if (worker.state === "activated") return Promise.resolve();
  return new Promise((resolve, reject) => {
    const timeout = setTimeout(() => finish(false), 10000);
    function finish(ok) {
      clearTimeout(timeout);
      worker.removeEventListener("statechange", changed);
      if (ok) resolve();
      else reject(new Error(t("updateError")));
    }
    function changed() {
      if (worker.state === "activated") finish(true);
      if (worker.state === "redundant") finish(false);
    }
    worker.addEventListener("statechange", changed);
    worker.postMessage({ type: "activate", expected: version });
  });
}

// Ask the worker serving this page before rendering any home controls.
export async function showReleaseNotice() {
  const worker = navigator.serviceWorker?.controller;
  if (!worker) return;
  const state = await request(worker, "status");
  if (!state.notice) return;
  const notice = document.getElementById("announcement");
  await new Promise(resolve => {
    notice.addEventListener("close", resolve, { once: true });
    notice.showModal();
  });
  await request(worker, "acknowledge", state.current);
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

  function failed() {
    document.getElementById("error").textContent = t("updateError");
  }

  async function inspect() {
    const worker = registration.waiting ?? registration.active;
    if (!worker || applying) return;
    const state = await request(worker, "status");
    if (applying || worker !== (registration.waiting ?? registration.active)) return;
    offer = state.version !== state.current ? { worker, version: state.version } : null;
    banner.hidden = !offer || deferred === offer.version;
    if (offer) result.textContent = "";
  }

  function installing() {
    const worker = registration.installing;
    if (!worker) return;
    worker.addEventListener("statechange", () => {
      if (worker.state === "installed") inspect().catch(failed);
    });
  }
  // A show may last for hours without a navigation. Background checks must
  // never surface network errors over the controls or interrupt a draft.
  function checkWhenVisible() {
    if (document.hidden || !navigator.onLine || applying || registration.installing) return;
    registration.update().catch(() => {});
  }
  window.addEventListener("online", checkWhenVisible);
  document.addEventListener("visibilitychange", checkWhenVisible);
  registration.addEventListener("updatefound", installing);
  installing();
  inspect().catch(failed);

  later.onclick = () => {
    deferred = offer.version;
    banner.hidden = true;
  };
  check.onclick = async () => {
    check.disabled = true;
    deferred = null;
    result.textContent = "";
    try {
      if (!offer) await registration.update();
      await inspect();
      if (offer) banner.scrollIntoView({ block: "center" });
      else if (!registration.installing) result.textContent = t("noUpdate");
    } catch { failed(); }
    finally { check.disabled = false; }
  };
  apply.onclick = async () => {
    if (!offer || applying || !leave()) return;
    applying = true;
    main.inert = true;
    const { worker, version } = offer;
    try {
      await activate(worker, version);
      const state = await request(worker, "apply", version);
      if (state.current !== version) throw new Error(t("updateError"));
      // Only the tab whose user confirmed the update may reload.
      location.reload();
    } catch {
      applying = false;
      main.inert = false;
      failed();
    }
  };
}
