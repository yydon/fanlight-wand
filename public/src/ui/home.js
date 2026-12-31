import { t } from "../i18n/index.js";
// Keep user names out of markup, including in the sortable list.
export function button(label, action, className = "") {
  const node = document.createElement("button");
  node.type = "button";
  node.textContent = label;
  node.className = className;
  node.onclick = action;
  return node;
}

const iconPaths = {
  pencil: "M4 16 17 3a2.83 2.83 0 0 1 4 4L8 20l-5 1z M15 5l4 4",
  trash: "M3 6h18 M9 6V3h6v3 M5 6l1 15h12l1-15 M10 10v7 M14 10v7",
  wrench: "M21 5.5 17 9l-3-3 3.5-4a6 6 0 0 0-7.4 7.6L3 16.7a3 3 0 0 0 4.3 4.3l7.1-7.1A6 6 0 0 0 21 5.5Z",
};

export function iconButton(icon, label, action) {
  const control = button("", action);
  control.setAttribute("aria-label", label);
  control.innerHTML = `<svg aria-hidden="true" viewBox="0 0 24 24" width="20" height="20"
    fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"
    stroke-linejoin="round"><path d="${iconPaths[icon]}"/></svg>`;
  return control;
}

export function renderHome(root, { zones, devices }, actions, candidates, registry) {
  root.innerHTML = `
    <div class="bar home-title"><h1>${t("groups")}</h1></div>
    <div class="zones"></div>
    <section class="devices">
      <div class="bar"><h2>${t("devices")}</h2><a href="./connection-test/">${t("probeLinkShort")}</a></div>
      <div class="device-toolbar"></div><div class="saved-devices"></div>
      <div class="list"></div>
    </section>`;
  const bar = root.querySelector(".bar");
  if (zones.length) bar.append(button(t("manage"), actions.manage));
  bar.append(button(t("help"), actions.help, "help-link"));
  const list = root.querySelector(".zones");
  for (const zone of zones) {
    const card = button("", () => actions.select(zone.id), "zone");
    card.innerHTML = '<strong></strong><small></small><span aria-hidden="true">›</span>';
    card.querySelector("strong").textContent = zone.name;
    card.querySelector("small").textContent = [
      t(zone.deviceIds.length === 1 ? "sticksOne" : "sticksOther", { count: zone.deviceIds.length }),
      t(zone.presets.length === 1 ? "presetsOne" : "presetsOther", { count: zone.presets.length })
    ].join(" · ");
    list.append(card);
  }
  if (!zones.length) {
    list.innerHTML = `<div class="empty">
      <div class="art" aria-hidden="true"><img src="./icons/wand.svg" alt=""></div>
      <h2>${t("first")}</h2>
      <p>${t("intro")}</p>
    </div>`;
  }
  if (devices.length) {
    list.append(button(t("add"), actions.create, "primary"));
  } else if (!candidates.length) {
    const connect = button(t("connectFirst"), actions.addDevice, "primary");
    connect.dataset.bluetooth = "true";
    connect.disabled = !actions.canConnect;
    list.insertBefore(connect, list.querySelector(".empty"));
  }
  const devicesList = root.querySelector(".list");
  list.append(button(t("fromTemplate"), actions.templates), button(t("qrImport"), actions.qr));
  if (!devices.length && !candidates.length) {
    devicesList.innerHTML = `<p>${t("instructions")}</p>`;
  }
  const addDevice = button(t("addDevice"), actions.addDevice);
  addDevice.dataset.bluetooth = "true";
  addDevice.disabled = !actions.canConnect;
  root.querySelector(".device-toolbar").append(addDevice);
  const disconnectAll = button(t("disconnectAll"), actions.disconnectAll);
  disconnectAll.dataset.disconnectAll = "true";
  root.querySelector(".device-toolbar").append(disconnectAll);
  for (const candidate of candidates) {
    const row = document.createElement("div");
    row.className = "bar";
    row.append(t("record", { model: registry.getProfile(candidate.profileId).name }),
      button(t("save"), () => actions.remember(candidate)));
    devicesList.append(row);
  }
}

export function renderHelp(root, back) {
  const flag = id => `<code>chrome://flags/#${id}</code>`;
  const paragraphs = key => t(key, {
    bluefy,
    experimental: flag("enable-experimental-web-platform-features"),
    permissions: flag("enable-web-bluetooth-new-permissions-backend")
  }).split("\n\n").map(text => `<p>${text}</p>`).join("");
  const steps = ["addDevice", "newGroup", "editPresets", "helpControl"];
  const bluefy = '<a href="https://apps.apple.com/app/id1492822055" target="_blank" rel="noopener noreferrer">Bluefy (App Store) ↗</a>';
  const topics = ["helpConnect", "helpFlags", "helpForget", "helpOffline", "helpAdGuard"];
  root.innerHTML = `
    <h1>${t("help")}</h1>
    <div class="help-content">
      <section>
        <h2>${t("helpSupportedModels")}</h2>
        <ul>
          <li>QWER</li>
          <li>NMIXX</li>
          <li>KING BLADE X10 V (KBX5)</li>
        </ul>
      </section>
      <section class="pwa-guide">
        <h2>${t("helpPwa")}</h2>
        <h3>iPhone · Bluefy</h3>
        ${paragraphs("helpPwaIphone")}
        <h3>Android · Chrome</h3>
        ${paragraphs("helpPwaAndroid")}
        <h3>${t("helpPwaFirst")}</h3>
        ${paragraphs("helpPwaLaunch")}
      </section>
      <ol class="guide">${steps.map(key => `
        <li><h2>${t(key)}</h2>${paragraphs(key + "Guide")}</li>`).join("")}
      </ol>
      <section class="template-guide">
        <h2>${t("fromTemplate")}</h2>
        ${paragraphs("templateGuide")}
        ${paragraphs("templateCopyGuide")}
      </section>
      <section>
        <h2>${t("qrImport")}</h2>
        ${paragraphs("qrGuide")}
      </section>
      <section class="faq">
        <h2>${t("helpFAQ")}</h2>
        ${topics.map(key => `
          <details><summary>${t(key)}</summary>${paragraphs(key + "Guide")}</details>`).join("")}
      </section>
    </div>`;
  root.prepend(button(t("back"), back, "quiet"));
}

export function orderControls(list, i, length, name, move) {
  const up = button("↑", () => move(i, i - 1));
  const down = button("↓", () => move(i, i + 1));
  up.disabled = i === 0;
  down.disabled = i === length - 1;
  up.setAttribute("aria-label", t("up", { name }));
  down.setAttribute("aria-label", t("down", { name }));
  const handle = document.createElement("span");
  handle.tabIndex = -1;
  handle.className = "handle";
  handle.textContent = "⠿";
  handle.onpointerdown = event => {
    if (!event.isPrimary || event.button !== 0) return;
    handle.setPointerCapture(event.pointerId);
    let target = i, frame, x, y;
    const footer = list.parentElement.querySelector(".actions");
    function track() {
      if (!handle.isConnected || !handle.hasPointerCapture(event.pointerId)) return;
      const bottom = Math.min(innerHeight, footer.getBoundingClientRect().top);
      const edge = Math.min(64, bottom / 4);
      const speed = y < edge ? -1 : y > bottom - edge ? 1 : 0;
      const before = scrollY;
      if (speed) window.scrollBy(0, speed * 10);
      // Hit-test at the visible list edge when the thumb covers the save bar.
      const hit = document.elementFromPoint(x, Math.max(0, Math.min(y, bottom - 6)))?.closest(".order");
      if (hit && list.contains(hit)) {
        target = [...list.children].indexOf(hit);
        list.querySelector(".target")?.classList.remove("target");
        if (target !== i) hit.classList.add("target");
      }
      if (speed && scrollY !== before) frame = requestAnimationFrame(track);
    }
    handle.onpointermove = e => {
      if (e.pointerId !== event.pointerId) return;
      x = e.clientX;
      y = e.clientY;
      cancelAnimationFrame(frame);
      track();
    };
    handle.onlostpointercapture = () => {
      cancelAnimationFrame(frame);
      list.querySelector(".target")?.classList.remove("target");
      handle.onpointermove = handle.onpointerup = null;
    };
    handle.onpointerup = () => {
      cancelAnimationFrame(frame);
      move(i, target);
    };
  };
  return { handle, up, down };
}

export function renderOrder(root, zones, draft, actions) {
  root.innerHTML = `<h1>${t("order")}</h1><p>${t("orderHint")}</p>
    <div class="list"></div><div class="actions"></div>`;
  const list = root.querySelector(".list");
  const names = new Map(zones.map(zone => [zone.id, zone.name]));
  const order = draft.value;
  const save = button(t("save"), actions.save, "primary");
  root.querySelector(".actions").append(button(t("cancel"), actions.back), save);

  function move(from, to) {
    if (from === to) return;
    order.splice(to, 0, order.splice(from, 1)[0]);
    draw();
    list.children[to].querySelector(".handle").focus({ preventScroll: true });
  }

  function draw() {
    list.replaceChildren();
    save.disabled = !draft.dirty;
    if (!order.length) list.textContent = t("emptyOrder");
    order.forEach((id, i) => {
      const name = names.get(id);
      const row = document.createElement("div");
      row.className = "order";
      const title = document.createElement("strong");
      title.textContent = name;
      const { handle, up, down } = orderControls(list, i, order.length, name, move);
      const remove = button(t("delete"), () => {
        if (!window.confirm(t("deletePrompt", { name }))) return;
        order.splice(i, 1);
        draw();
      }, "danger");
      row.append(handle, title, up, down, remove);
      list.append(row);
    });
  }
  draw();
}
