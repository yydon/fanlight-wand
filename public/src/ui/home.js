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

export function renderHome(root, { zones, devices }, actions, candidates) {
  root.innerHTML = `
    <div class="bar"><h1>${t("groups")}</h1></div>
    <div class="zones"></div>
    <section class="devices">
      <div class="bar"><h2>${t("devices")}</h2><a href="./a02/">${t("probeLinkShort")}</a></div>
      <div class="device-toolbar"></div><div class="saved-devices"></div>
      <div class="list"></div>
    </section>`;
  const bar = root.querySelector(".bar");
  if (zones.length) bar.append(button(t("manage"), actions.manage));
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
    list.append(connect);
  }
  const devicesList = root.querySelector(".list");
  if (!devices.length && !candidates.length) {
    devicesList.innerHTML = `<p>${t("instructions")}</p>`;
  }
  const addDevice = button(t("addDevice"), actions.addDevice);
  addDevice.dataset.bluetooth = "true";
  addDevice.disabled = !actions.canConnect;
  root.querySelector(".device-toolbar").append(addDevice);
  for (const candidate of candidates) {
    const row = document.createElement("div");
    row.className = "bar";
    row.append(t("record", { model: candidate.profileId.toUpperCase() }),
      button(t("save"), () => actions.remember(candidate)));
    devicesList.append(row);
  }
}

export function renderZone(root, zone, actions) {
  root.innerHTML = `<h1></h1><section><h2>${t("members")}</h2><div class="zone-devices"></div></section>
    <section><h2>${t("presets")}</h2><p></p></section><div class="actions"></div>`;
  root.querySelector("h1").textContent = zone.name;
  const presets = root.querySelector("p");
  presets.textContent = zone.presets.map(p => p.name || p.hex).join(t("separator")) || t("none");
  const controls = root.querySelector(".actions");
  controls.append(button(t("rename"), actions.rename));
  if (!zone.deviceIds.length) {
    const hint = document.createElement("p");
    hint.textContent = t(actions.hasDevices ? "selectForGroup" : "addForGroup");
    const section = root.querySelector("section");
    section.append(hint);
    if (!actions.hasDevices) {
      const add = button(t("addDevice"), actions.addDevice, "primary");
      add.dataset.bluetooth = "true";
      section.append(add);
    }
  }
  if (actions.hasDevices) controls.append(button(t("editMembers"), actions.members));
  root.prepend(button(t("back"), actions.back, "quiet"));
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
      const up = button("↑", () => move(i, i - 1));
      const down = button("↓", () => move(i, i + 1));
      up.disabled = i === 0;
      down.disabled = i === order.length - 1;
      up.setAttribute("aria-label", t("up", { name }));
      down.setAttribute("aria-label", t("down", { name }));
      const remove = button(t("delete"), () => {
        if (!window.confirm(t("deletePrompt", { name }))) return;
        order.splice(i, 1);
        draw();
      }, "danger");
      const handle = document.createElement("span");
      handle.tabIndex = -1;
      handle.className = "handle";
      handle.textContent = "⠿";
      handle.onpointerdown = event => {
        if (!event.isPrimary || event.button !== 0) return;
        handle.setPointerCapture(event.pointerId);
        let target = i;
        handle.onpointermove = e => {
          const hit = document.elementFromPoint(e.clientX, e.clientY)?.closest(".order");
          if (!hit || !list.contains(hit)) return;
          target = [...list.children].indexOf(hit);
          list.querySelector(".target")?.classList.remove("target");
          if (target !== i) hit.classList.add("target");
        };
        handle.onlostpointercapture = () => {
          list.querySelector(".target")?.classList.remove("target");
          handle.onpointermove = handle.onpointerup = null;
        };
        handle.onpointerup = () => move(i, target);
      };
      row.append(handle, title, up, down, remove);
      list.append(row);
    });
  }
  draw();
}
