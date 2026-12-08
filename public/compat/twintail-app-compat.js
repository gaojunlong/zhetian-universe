/**
 * 双马尾插件 (Twintail v5.3.0+) 宿主兼容与移动端适配层
 * 负责：
 * 1. Android 物理返回键按 4 级视觉层级关闭最顶层双马尾浮层（closeTopTwintailLayer）
 * 2. 移动端 #twintail-floating-fab 视口安全区防出屏钳位（clampTwintailFabToViewport）
 * 3. 仅观察 document.body 直接子节点的轻量 MutationObserver，避免干扰拖拽与聊天 DOM 渲染
 */

function isElementVisible(el) {
  if (!el) return false;
  if (el.hidden) return false;
  if (el.style?.display === 'none' || el.style?.visibility === 'hidden' || el.style?.opacity === '0') {
    return false;
  }
  if (typeof getComputedStyle === 'function') {
    try {
      const cs = getComputedStyle(el);
      if (cs.display === 'none' || cs.visibility === 'hidden' || cs.opacity === '0') {
        return false;
      }
    } catch (_) {}
  }
  if (typeof el.getClientRects === 'function') {
    try {
      const rects = el.getClientRects();
      if (!rects || rects.length === 0) return false;
    } catch (_) {}
  }
  return true;
}

function isLayerActive(el, activeClass) {
  if (!el || !isElementVisible(el)) return false;
  if (activeClass && el.classList?.contains?.(activeClass)) return true;
  const disp = String(el.style?.display || '').trim();
  if (disp && disp !== 'none') return true;
  return false;
}

/**
 * 按 4 级视觉层级（对应双马尾 z-index: 2147483644–2147483647）从高到低关闭最顶层可见浮层。
 * 返回 true 表示已拦截并关闭一层；false 表示当前无可见双马尾浮层。
 */
export function closeTopTwintailLayer() {
  if (typeof document === 'undefined') return false;

  // 1) 悬浮球展开菜单 (#twintail-floating-fab-menu.open)
  const fabMenu = document.querySelector?.('#twintail-floating-fab-menu.open')
    || (() => {
      const el = document.getElementById?.('twintail-floating-fab-menu');
      return el?.classList?.contains?.('open') ? el : null;
    })();
  if (fabMenu && isElementVisible(fabMenu)) {
    fabMenu.classList?.remove?.('open');
    fabMenu.setAttribute?.('aria-hidden', 'true');
    return true;
  }

  // 2) 升级提示弹窗 (#twintail-upgrade-modal)
  const upgradeModal = document.getElementById?.('twintail-upgrade-modal')
    || document.querySelector?.('#twintail-upgrade-modal');
  if (upgradeModal && isElementVisible(upgradeModal)) {
    for (const sel of ['[data-upgrade-action="keep"]', '[data-action="cancel"]', '.ufi-close']) {
      const btn = upgradeModal.querySelector?.(sel);
      if (btn && typeof btn.click === 'function') {
        btn.click();
        return true;
      }
    }
    upgradeModal.classList?.remove?.('visible');
    if (upgradeModal.style) upgradeModal.style.display = 'none';
    return true;
  }

  // 3) 控制台内三红强开确认警告层 ([data-role="taForceWarn"]) 与 4) 控制台主面板 (#twintail-console-panel)
  const consolePanel = document.getElementById?.('twintail-console-panel')
    || document.querySelector?.('#twintail-console-panel');
  if (consolePanel && isLayerActive(consolePanel, 'visible')) {
    const taForceWarn = consolePanel.querySelector?.('[data-role="taForceWarn"]');
    if (taForceWarn && isLayerActive(taForceWarn, 'show')) {
      const cancelBtn = taForceWarn.querySelector?.('[data-ta-force="cancel"]');
      if (cancelBtn && typeof cancelBtn.click === 'function') {
        cancelBtn.click();
        return true;
      }
      taForceWarn.classList?.remove?.('show');
      if (taForceWarn.style) taForceWarn.style.display = 'none';
      return true;
    }

    const closeBtn = consolePanel.querySelector?.('.ufi-close');
    if (closeBtn && typeof closeBtn.click === 'function') {
      closeBtn.click();
      return true;
    }
    consolePanel.classList?.remove?.('visible');
    if (consolePanel.style && consolePanel.style.display && consolePanel.style.display !== 'none') {
      consolePanel.style.display = 'none';
    }
    return true;
  }

  return false;
}

export function initTwintailAppCompat({ onQuickBarSync } = {}) {
  if (typeof window !== 'undefined' && window.__dlTwintailCompatHandle) {
    if (typeof onQuickBarSync === 'function' && typeof window.__dlTwintailCompatHandle._setOnQuickBarSync === 'function') {
      window.__dlTwintailCompatHandle._setOnQuickBarSync(onQuickBarSync);
    }
    return window.__dlTwintailCompatHandle;
  }

  let currentOnQuickBarSync = typeof onQuickBarSync === 'function' ? onQuickBarSync : null;
  let isDraggingFab = false;

  const clampTwintailFabToViewport = () => {
    if (typeof document === 'undefined' || typeof window === 'undefined') return false;
    if (isDraggingFab) return false;
    const fab = document.getElementById?.('twintail-floating-fab');
    if (!fab || !fab.style || !isElementVisible(fab)) return false;
    if (
      fab.classList?.contains?.('ufi-dragging')
      || fab.classList?.contains?.('dragging')
      || fab.classList?.contains?.('is-dragging')
      || fab.dataset?.dragging === '1'
      || fab.dataset?.dragging === 'true'
    ) {
      return false;
    }

    const vw = window.visualViewport?.width || window.innerWidth || document.documentElement?.clientWidth || 0;
    const vh = window.visualViewport?.height || window.innerHeight || document.documentElement?.clientHeight || 0;
    if (vw <= 0 || vh <= 0) return false;

    const hasRectFn = typeof fab.getBoundingClientRect === 'function';
    const rect = hasRectFn
      ? fab.getBoundingClientRect()
      : { left: parseFloat(fab.style.left) || 0, top: parseFloat(fab.style.top) || 0, width: 48, height: 48 };
    if (hasRectFn && (!rect || rect.width <= 0 || rect.height <= 0)) return false;

    const fabW = Math.max(24, Math.min(rect.width || 48, vw - 16));
    const fabH = Math.max(24, Math.min(rect.height || 48, vh - 128));
    const minX = 8;
    const maxX = Math.max(minX, vw - fabW - 8);
    const minY = 52;
    const maxY = Math.max(minY, vh - fabH - 76);

    const curLeft = Number.isFinite(parseFloat(fab.style.left)) ? parseFloat(fab.style.left) : rect.left;
    const curTop = Number.isFinite(parseFloat(fab.style.top)) ? parseFloat(fab.style.top) : rect.top;
    if (!Number.isFinite(curLeft) || !Number.isFinite(curTop)) return false;

    const nextLeft = Math.min(maxX, Math.max(minX, curLeft));
    const nextTop = Math.min(maxY, Math.max(minY, curTop));
    let changed = false;
    if (Math.abs(nextLeft - curLeft) >= 1) {
      fab.style.left = `${Math.round(nextLeft)}px`;
      fab.style.right = 'auto';
      changed = true;
    }
    if (Math.abs(nextTop - curTop) >= 1) {
      fab.style.top = `${Math.round(nextTop)}px`;
      fab.style.bottom = 'auto';
      changed = true;
    }
    return changed;
  };

  clampTwintailFabToViewport();

  const onFabDragStart = (ev) => {
    const fab = typeof document !== 'undefined' ? document.getElementById?.('twintail-floating-fab') : null;
    if (!fab) return;
    const target = ev?.target;
    if (target === fab || fab.contains?.(target)) {
      isDraggingFab = true;
    }
  };
  const onFabDragEnd = () => {
    isDraggingFab = false;
  };

  if (typeof document !== 'undefined' && typeof document.addEventListener === 'function') {
    document.addEventListener('pointerdown', onFabDragStart, { passive: true });
    document.addEventListener('pointerup', onFabDragEnd, { passive: true });
    document.addEventListener('pointercancel', onFabDragEnd, { passive: true });
    document.addEventListener('touchstart', onFabDragStart, { passive: true });
    document.addEventListener('touchend', onFabDragEnd, { passive: true });
    document.addEventListener('touchcancel', onFabDragEnd, { passive: true });
  }

  const vv = typeof window !== 'undefined' ? window.visualViewport : null;
  if (typeof window !== 'undefined' && typeof window.addEventListener === 'function') {
    window.addEventListener('resize', clampTwintailFabToViewport, { passive: true });
    window.addEventListener('orientationchange', clampTwintailFabToViewport, { passive: true });
  }
  if (vv && typeof vv.addEventListener === 'function') {
    vv.addEventListener('resize', clampTwintailFabToViewport, { passive: true });
  }

  let observer = null;
  if (typeof document !== 'undefined' && document.body && typeof MutationObserver === 'function') {
    let scheduled = false;
    let pendingClamp = false;
    let pendingSync = false;
    const schedule = (doClamp, doSync) => {
      if (doClamp) pendingClamp = true;
      if (doSync) pendingSync = true;
      if (scheduled) return;
      scheduled = true;
      Promise.resolve().then(() => {
        const runClamp = pendingClamp;
        const runSync = pendingSync;
        scheduled = false;
        pendingClamp = false;
        pendingSync = false;
        if (runClamp && !isDraggingFab) clampTwintailFabToViewport();
        if (runSync) {
          try { currentOnQuickBarSync?.(); } catch (_) {}
        }
      });
    };
    observer = new MutationObserver((muts) => {
      let needClamp = false;
      let needSync = false;
      for (const m of muts) {
        for (const n of m.addedNodes || []) {
          if (n && n.nodeType === 1 && n.id === 'twintail-floating-fab') {
            needClamp = true;
            needSync = true;
          }
        }
        for (const n of m.removedNodes || []) {
          if (n && n.nodeType === 1 && n.id === 'twintail-floating-fab') {
            needSync = true;
          }
        }
        if (needClamp && needSync) break;
      }
      if (needClamp || needSync) {
        schedule(needClamp, needSync);
      }
    });
    observer.observe(document.body, { childList: true, subtree: false });
  }

  const handle = {
    closeTopTwintailLayer,
    clampTwintailFabToViewport,
    _setOnQuickBarSync: (fn) => {
      currentOnQuickBarSync = typeof fn === 'function' ? fn : null;
    },
    dispose: () => {
      try { observer?.disconnect?.(); } catch (_) {}
      if (typeof document !== 'undefined' && typeof document.removeEventListener === 'function') {
        document.removeEventListener('pointerdown', onFabDragStart);
        document.removeEventListener('pointerup', onFabDragEnd);
        document.removeEventListener('pointercancel', onFabDragEnd);
        document.removeEventListener('touchstart', onFabDragStart);
        document.removeEventListener('touchend', onFabDragEnd);
        document.removeEventListener('touchcancel', onFabDragEnd);
      }
      if (typeof window !== 'undefined' && typeof window.removeEventListener === 'function') {
        window.removeEventListener('resize', clampTwintailFabToViewport);
        window.removeEventListener('orientationchange', clampTwintailFabToViewport);
      }
      if (vv && typeof vv.removeEventListener === 'function') {
        vv.removeEventListener('resize', clampTwintailFabToViewport);
      }
      if (typeof window !== 'undefined' && window.__dlTwintailCompatHandle === handle) {
        delete window.__dlTwintailCompatHandle;
      }
    },
  };

  if (typeof window !== 'undefined') {
    window.__dlTwintailCompatHandle = handle;
  }
  return handle;
}
