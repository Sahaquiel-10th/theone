(() => {
  const byId = id => document.getElementById(id);
  const form = byId("pair"), input = byId("code"), button = form.querySelector("button");
  const pairId = location.hash.slice(1);
  history.replaceState(null, "", location.pathname);
  const finish = (title, intro, notice) => {
    input.value = "";
    form.hidden = true;
    byId("title").textContent = title;
    byId("intro").textContent = intro;
    byId("notice").textContent = notice;
  };
  const expired = () => finish("这次授权链接已失效", "请回到「ONE 制作器」查看授权状态。", "若尚未授权，请重新申请。");
  if (!/^[A-Za-z0-9_-]{24}$/.test(pairId)) return expired();
  form.hidden = false;
  input.focus();
  form.addEventListener("submit", async event => {
    event.preventDefault();
    if (button.disabled || !/^[0-9]{6}$/.test(input.value)) return;
    input.disabled = button.disabled = true;
    button.textContent = "正在核对…";
    byId("error").textContent = "";
    try {
      const response = await fetch("/api/factory/approve", {
        method: "POST", credentials: "same-origin", redirect: "error", cache: "no-store",
        signal: AbortSignal.timeout(12000),
        headers: {"Content-Type":"application/json","X-ONE-Factory-Confirm":"yes"},
        body: JSON.stringify({ pairId, displayCode: input.value })
      });
      const result = await response.json();
      if (response.ok && result.status === "approved") {
        finish("这台 Mac 已获授权", "请回到「ONE 制作器」。看到已授权后，先安全弹出管理员 Key，再插入一只空盘。",
          "本次授权到 " + new Date(result.expiresAt).toLocaleString("zh-CN", {month:"numeric",day:"numeric",hour:"2-digit",minute:"2-digit"}) + "。");
        return;
      }
      if (result.code === "EXPIRED") return expired();
      if ([401,403,428].includes(response.status)) {
        byId("error").textContent = "请插入管理员 Key，用它打开 ONE 登录，再回到此页确认。";
      } else {
        byId("error").textContent = result.error || "请核对授权码后再试。";
      }
    } catch {
      byId("error").textContent = "暂时没收到结果。请先查看制作器，仍未授权时再重试。";
    } finally {
      input.disabled = button.disabled = false;
      button.textContent = "确认授权";
      if (!form.hidden) input.select();
    }
  });
})();
