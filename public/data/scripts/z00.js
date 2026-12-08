// 国内源；打包器据此选择唯一默认运行项。
export const packaging = Object.freeze({ enabled: true, delivery: 'embedded_required' });
export const bundleUrl = '../../vendor/mvu-bundle.js';
export const fallbackBundleUrl = '../../vendor/mvu-bundle.js';

export function startLoader(frame, load = url => import(url)) {
  let W = frame;
  try { if (frame.parent && frame.parent !== frame && frame.parent.document) W = frame.parent; } catch {}
  if (W.document?.body?.dataset?.agentMode === 'true') return;
  // 交由 MVU 内置 th_unique_check 仲裁多实例；若检测到同 scriptId 旧实例尚未完成异步 pagehide 注销，先等其释放再加载。
  let active = true, loadedOk = false, primaryTimedOut = false, timer, primaryTimer, waitTimer, waitFlush, poll, notice;
  const hadInitialMvu = Boolean((frame.Mvu || W.Mvu)?.events);
  const runtime = { url:bundleUrl, failed:false, destroy };
  W.__ZT_MVU_LOADER__ = runtime;
  function stopNoticeTimers() {
    if (timer !== undefined) { frame.clearTimeout(timer); timer = undefined; }
    if (poll !== undefined) { frame.clearInterval(poll); poll = undefined; }
  }
  function stopTimers() {
    stopNoticeTimers();
    if (primaryTimer !== undefined) { frame.clearTimeout(primaryTimer); primaryTimer = undefined; }
    if (waitFlush !== undefined) { frame.clearTimeout(waitFlush); waitFlush = undefined; }
    if (waitTimer !== undefined) { frame.clearInterval(waitTimer); waitTimer = undefined; }
  }
  function destroy() {
    active = false; stopTimers(); notice?.remove();
    frame.removeEventListener('pagehide',destroy);
    if (W.__ZT_MVU_LOADER__ === runtime) delete W.__ZT_MVU_LOADER__;
  }
  function fallback(force = false) {
    if (!active || runtime.failed || loadedOk || (!force && (frame.Mvu || W.Mvu)?.events)) return;
    runtime.failed = true; stopTimers();
    const message = '变量引擎暂未就绪，可以继续纯文字游玩。需要变量面板时，请在酒馆助手中切换 MVU 来源并重载。';
    if (W.toastr?.info) W.toastr.info(message);
    else if (W.document?.body) {
      notice = W.document.createElement('p'); notice.className = 'zt-mvu-notice';
      notice.setAttribute('role','status'); notice.textContent = message; W.document.body.append(notice);
    }
  }
  const sid = (typeof frame.getScriptId === 'function' ? frame.getScriptId() : '')
    || frame.__TH_SCRIPT_ID || frame.frameElement?.dataset?.scriptId || frame.name?.match(/([0-9a-f-]{36})$/i)?.[1] || '';
  const uniqueSet = () => W.th_unique_check?.['MVU变量框架'] ?? W['th_unique_check.MVU变量框架'];
  const hasOldSameId = () => Boolean(sid && uniqueSet()?.has?.(sid));
  function waitOldSameId() {
    if (!hasOldSameId()) return Promise.resolve();
    return new Promise((resolve) => {
      const start = Date.now();
      waitTimer = frame.setInterval(() => {
        if (!active || !hasOldSameId() || Date.now() - start >= 2500) {
          frame.clearInterval(waitTimer); waitTimer = undefined;
          waitFlush = frame.setTimeout(() => { if (waitFlush !== undefined) { frame.clearTimeout(waitFlush); waitFlush = undefined; } resolve(); }, 0);
        }
      }, 25);
    });
  }
  function loadPrimary() {
    if (!active) return Promise.resolve();
    if (!fallbackBundleUrl || fallbackBundleUrl === bundleUrl) return Promise.resolve(load(bundleUrl)).then((r) => { loadedOk = true; return r; });
    return new Promise((resolve, reject) => {
      primaryTimer = frame.setTimeout(() => {
        if (primaryTimer !== undefined) { frame.clearTimeout(primaryTimer); primaryTimer = undefined; }
        primaryTimedOut = true; reject(new Error('primary timeout'));
      }, 10000);
      Promise.resolve(load(bundleUrl)).then(
        (r) => {
          if (primaryTimedOut) return;
          if (primaryTimer !== undefined) { frame.clearTimeout(primaryTimer); primaryTimer = undefined; }
          loadedOk = true; resolve(r);
        },
        (e) => {
          if (primaryTimedOut) return;
          if (primaryTimer !== undefined) { frame.clearTimeout(primaryTimer); primaryTimer = undefined; }
          reject(e);
        },
      );
    });
  }
  timer = frame.setTimeout(() => { if (timer !== undefined) { frame.clearTimeout(timer); timer = undefined; } fallback(false); }, 15000);
  poll = frame.setInterval(() => {
    if (loadedOk) { stopTimers(); notice?.remove(); }
    else if (!hadInitialMvu && (frame.Mvu || W.Mvu)?.events) { stopNoticeTimers(); notice?.remove(); }
  }, 200);
  frame.addEventListener('pagehide',destroy,{ once:true });
  (hasOldSameId() ? waitOldSameId().then(() => loadPrimary()) : loadPrimary())
    .catch((err) => {
      if (!active) return undefined;
      if (fallbackBundleUrl && fallbackBundleUrl !== bundleUrl) {
        return Promise.resolve(load(fallbackBundleUrl)).then((r) => { loadedOk = true; return r; });
      }
      throw err;
    })
    .catch(() => fallback(true));
  return runtime;
}
if (typeof window !== 'undefined') startLoader(window);

