(() => {
  "use strict";
  const byId = id => document.getElementById(id);
  const qr = byId("qr");
  const wechat = byId("wechat");
  const finish = byId("finish");
  const retry = byId("retry");
  const storageKey = "one.activation.request";
  const validFragment = /^#([A-Za-z0-9_-]{24})\.(\d{4})$/;
  const reopening = "请重新打开 U 盘里的 ONE，或回到个人设置重新绑定微信。";
  let proof = takeRequest();
  let kind, poll, clock, expires, offset = 0;
  let busy = false, ended = false, hasQR = false, confirmRequested = false;

  // Keep the short-lived request only for a reload of this tab's history entry.
  function takeRequest() {
    let fragment = location.hash;
    const existing = history.state?.activation;
    if (!fragment && existing) {
      try {
        const saved = JSON.parse(sessionStorage.getItem(storageKey));
        if (saved?.entry === existing && saved.until > Date.now()) fragment = saved.fragment;
      } catch { /* Storage can be disabled by the browser. */ }
    }
    const match = validFragment.exec(fragment);
    if (location.hash) {
      const entry = crypto.randomUUID?.() || String(Date.now());
      history.replaceState({ activation: entry }, "", location.pathname);
      try {
        sessionStorage.removeItem(storageKey);
        if (match) sessionStorage.setItem(storageKey, JSON.stringify({ entry, fragment, until: Date.now() + 300000 }));
      } catch { /* A direct launch still works without storage. */ }
    }
    return match ? { scene: match[1], displayCode: match[2] } : null;
  }

  function clearRequest() {
    ended = true;
    proof = null;
    clearTimeout(poll);
    clearInterval(clock);
    try { sessionStorage.removeItem(storageKey); } catch { /* No session storage. */ }
    history.replaceState(null, "", location.pathname);
  }

  function display(state, heading, message, hint = "") {
    if (document.body.dataset.state === state) return;
    document.body.dataset.state = state;
    const firstUse = state === "pending" && kind === "device";
    document.body.toggleAttribute("data-guide", firstUse);
    byId("entry").hidden = !firstUse;
    if (firstUse && !wechat.hasAttribute("src")) wechat.src = "/one-activation-wechat.jpg";
    document.title = heading + " · ONE";
    byId("title").textContent = heading;
    byId("message").replaceChildren(...(Array.isArray(message) ? message : [message]));
    byId("hint").textContent = hint;
    byId("verify").hidden = byId("scan").hidden = state !== "pending";
    byId("decision").hidden = state !== "confirm";
    retry.hidden = state !== "offline";
    if (state !== "pending") {
      hasQR = false;
      qr.removeAttribute("src");
      byId("digits").replaceChildren();
      clearInterval(clock);
    }
  }

  function terminal(status, keyGift = false) {
    const link = kind === "link", computer = kind === "computer";
    const restart = !kind ? reopening : link ? "请回到个人设置，重新发起微信绑定。" : "请保持 ONE Key 插在电脑上，重新打开盘里的 ONE。";
    const copy = {
      invalid: ["这个链接已失效", restart],
      expired: ["二维码已过期", restart],
      revoked: [link ? "这次绑定已取消" : computer ? "本次电脑授权已取消" : "这次激活已取消", restart],
      signin: ["需要重新登录", "请先登录原来的 ONE 账号，再从个人设置发起微信绑定。"],
      conflict: ["暂时无法绑定微信", "请确认当前 ONE 账号和微信属于你本人。如需帮助，请联系管理员。"],
      active: link
        ? ["微信已绑定", "以后用这个微信激活新设备，就能继续使用当前账号。"]
        : [computer ? "已授权这台电脑" : "激活成功", "ONE 会自动打开工作台，请保持 ONE Key 插在电脑上。",
            keyGift && kind === "device" ? "已赠送 1 个月普通会员。已有会员到期后自动接续，生效日期可在「设置 → 会员与额度」查看。" : ""]
    };
    clearRequest();
    display(status, ...copy[status]);
    byId("back").hidden = !link;
  }

  function countdown() {
    const seconds = Math.ceil((expires - (Date.now() + offset)) / 1000);
    if (seconds <= 0) {
      // Only the server decides whether a confirmation won the race with expiry.
      display("checking", "正在核对结果…", "请稍候，先不要重新扫码。");
      return;
    }
    const mm = String(Math.floor(seconds / 60)).padStart(2, "0");
    const ss = String(seconds % 60).padStart(2, "0");
    byId("remaining").textContent = Number.isFinite(seconds) ? `二维码将在 ${mm}:${ss} 后过期` : "等待扫码";
  }

  function pending(data) {
    expires = Date.parse(data.expiresAt);
    if (!hasQR) {
      if (typeof data.qrDataUrl !== "string" || data.qrDataUrl.length > 512000 ||
          !/^data:image\/png;base64,iVBORw0KGgo[A-Za-z0-9+/]+=*$/.test(data.qrDataUrl)) throw new Error();
      if (kind === "device") {
        display("pending", "首次激活 ONE Key", "请保持 ONE Key 连接，激活后工作台会自动打开。");
      } else {
        const open = document.createElement("strong");
        open.textContent = "呆猫小程序";
        const scan = document.createElement("strong");
        scan.textContent = "「扫一扫」";
        display("pending", kind === "link" ? "为 ONE 绑定微信" : "允许在这台电脑上使用 ONE？",
          ["打开", open, "，进入 ONE 激活页。", document.createElement("br"), "点", scan, "，对准这个二维码。"],
          kind === "link" ? "请用自己的微信扫码。扫码后，还需在这台电脑上确认绑定。" : "请用原来绑定的微信确认。只在信任的电脑上授权，以后插入这把 Key 就能登录。");
      }
      byId("digits").replaceChildren(...Array.from(proof.displayCode, char => {
        const digit = document.createElement("span");
        digit.textContent = char;
        return digit;
      }));
      qr.src = data.qrDataUrl;
      hasQR = true;
      clock = setInterval(countdown, 1000);
    }
    countdown();
  }

  async function update(binding = false) {
    if (ended || !proof) return;
    if (binding && (kind !== "link" || document.body.dataset.state !== "confirm")) return;
    if (busy) {
      if (binding && !finish.disabled) confirmRequested = true;
      return;
    }
    busy = true;
    clearTimeout(poll);
    const controller = new AbortController();
    const requestQR = !binding && !hasQR && !["confirm", "waiting"].includes(document.body.dataset.state);
    const timeout = setTimeout(() => controller.abort(), 9500);
    if (binding) {
      finish.disabled = true;
      finish.textContent = "正在绑定…";
      byId("failure").textContent = "";
    }
    retry.disabled = true;
    try {
      const response = await fetch("/api/one-key/activation/" + (binding ? "link/finish" : "screen"), {
        method: "POST",
        credentials: "same-origin",
        cache: "no-store",
        redirect: "error",
        signal: controller.signal,
        headers: { "Content-Type": "application/json", ...(binding ? { "X-ONE-Link-Confirm": "yes" } : {}) },
        body: JSON.stringify(requestQR ? { ...proof, includeQR: true } : proof)
      });
      const serverTime = Date.parse(response.headers.get("Date"));
      if (Number.isFinite(serverTime)) offset = serverTime - Date.now();
      const data = await response.json();
      if (!response.ok) {
        if (data.code === "SCENE_EXPIRED" || response.status === 410) return terminal("expired");
        if (data.code === "IDENTITY_CONFLICT") return terminal("conflict");
        if (response.status === 401 || data.code === "SESSION_CHANGED" || (binding && response.status === 403)) return terminal("signin");
        if (binding && response.status === 428) {
          byId("failure").textContent = "请插入原来登录的 ONE Key，打开 ONE 后再确认。";
          return;
        }
        if (binding && response.status === 409) return terminal("conflict");
        if ([400, 403, 404].includes(response.status)) return terminal("invalid");
        throw new Error();
      }
      if (data.status === "expired" || data.status === "revoked") {
        if (!kind && ["link", "device", "computer"].includes(data.kind)) kind = data.kind;
        return terminal(data.status);
      }
      if (!binding) {
        if (!["link", "device", "computer"].includes(data.kind) || (kind && kind !== data.kind)) return terminal("invalid");
        kind = data.kind;
        byId("purpose").textContent = kind === "link" ? "绑定微信" : kind === "computer" ? "授权新电脑" : "激活 ONE Key";
      }
      if (data.status === "active") return terminal("active", data.keyGift === true);
      if (binding) throw new Error();
      if (data.status === "pending") return pending(data);
      if (data.status !== "confirmed") throw new Error();
      if (kind === "link") {
        display("confirm", "确认绑定这个微信？",
          ["只有刚才用自己的微信扫码并确认过，才可绑定。", document.createElement("br"), "若扫码的人不是你，请直接关闭本页。"]);
      } else {
        display("waiting", "微信已确认", kind === "computer" ? "正在核对这台电脑，请保持 ONE Key 连接。" : "ONE 正在完成激活，请保持设备连接，稍后会自动打开工作台。");
      }
    } catch {
      if (binding) {
        byId("failure").textContent = "暂时没收到绑定结果。页面会自动核对，稍后仍未绑定可重试。";
      } else {
        display("offline", "暂时连不上 ONE", "正在自动重试。请检查网络，保持此页面打开。");
      }
    } finally {
      clearTimeout(timeout);
      busy = false;
      retry.disabled = false;
      finish.disabled = false;
      finish.textContent = "确认绑定微信";
      if (confirmRequested) {
        confirmRequested = false;
        if (document.body.dataset.state === "confirm") return update(true);
      }
      if (!ended) poll = setTimeout(update, 2500);
    }
  }

  // The public mini-program entrance can fail independently of the live Key code.
  wechat.addEventListener("error", () => {
    byId("entry-frame").hidden = true;
    byId("manual").open = true;
  });
  qr.addEventListener("error", () => {
    if (hasQR && !ended) display("offline", "二维码加载失败", "请检查网络，稍后会自动重试。");
  });
  finish.addEventListener("click", () => update(true));
  retry.addEventListener("click", () => update());
  window.addEventListener("online", () => update());
  // Browsers can reuse this page when the launcher opens another Key.
  window.addEventListener("hashchange", () => location.reload());
  window.addEventListener("pageshow", event => { if (event.persisted) location.reload(); });
  if (proof) update();
  else terminal("invalid");
})();
