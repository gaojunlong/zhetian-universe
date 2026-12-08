/**
 * 智绘姬 (st-chatu8 v3.2.4+) 宿主兼容与移动端适配层
 * 负责：
 * 1. 快捷栏一键打开「智绘姬」设置兜底（即使隐藏 #st-chatu8-fab 也能进入设置）
 * 2. 移动端 #st-chatu8-fab 视口安全区防出屏钳位
 * 3. Android 物理返回键分级关闭最顶层智绘姬浮层（closeTopChatu8Layer）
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

function isOffscreenAiDialog(el) {
  const inlineTop = String(el?.style?.top || '').trim();
  if (inlineTop === '-9999px') return true;
  if (typeof getComputedStyle === 'function') {
    try {
      const topVal = parseFloat(getComputedStyle(el).top);
      if (Number.isFinite(topVal) && topVal <= -9000) return true;
    } catch (_) {}
  }
  if (typeof el?.getBoundingClientRect === 'function') {
    try {
      const rect = el.getBoundingClientRect();
      if (rect && (rect.top <= -9000 || (rect.width === 0 && rect.height === 0))) {
        return true;
      }
    } catch (_) {}
  }
  return false;
}

function findTopVisible(selectors) {
  if (typeof document === 'undefined') return null;
  for (const sel of selectors) {
    const list = Array.from(document.querySelectorAll(sel));
    for (let i = list.length - 1; i >= 0; i--) {
      if (isElementVisible(list[i])) return list[i];
    }
  }
  return null;
}

function dismissLayer(el, closeBtnSelectors = [], hideOnly = false) {
  if (!el) return false;
  for (const sel of closeBtnSelectors) {
    const btn = el.querySelector?.(sel);
    if (btn && typeof btn.click === 'function') {
      btn.click();
      return true;
    }
  }
  if (hideOnly) {
    if (el.style) el.style.display = 'none';
  } else if (typeof el.remove === 'function') {
    el.remove();
  } else if (el.style) {
    el.style.display = 'none';
  }
  return true;
}

/**
 * 按视觉层级从高到低关闭最顶层可见的智绘姬浮层。
 * 返回 true 表示已拦截并关闭一层；false 表示当前无可见智绘姬浮层。
 */
export function closeTopChatu8Layer() {
  if (typeof document === 'undefined') return false;

  // 1) 帮助气泡 / Tooltip
  const helpLayer = findTopVisible(['.st-chatu8-help-tooltip', '.st-chatu8-help-bubble']);
  if (helpLayer) {
    return dismissLayer(helpLayer, ['.st-chatu8-help-close', '[data-close]'], false);
  }

  // 2) 全屏图库/图片预览
  const previewLayer = findTopVisible([
    '.vag-preview-modal',
    '.st-chatu8-ai-image-fullscreen-overlay',
    '.st-chatu8-preview-backdrop',
  ]);
  if (previewLayer) {
    return dismissLayer(previewLayer, [
      '.vag-preview-close',
      '.st-chatu8-preview-close',
      '.st-chatu8-close-btn',
      '[data-close]',
    ], false);
  }

  // 3) VA 工具链弹窗（Picker -> Merger -> Extractor）
  for (const vaSel of ['.va-picker-backdrop', '.va-merger-backdrop', '.va-extractor-backdrop']) {
    const vaEl = findTopVisible([vaSel]);
    if (vaEl) {
      return dismissLayer(vaEl, [
        '.va-picker-close',
        '.va-merger-close',
        '.va-extractor-close',
        '.va-close-btn',
        '[data-close]',
      ], false);
    }
  }

  // 4) 条目编辑 / 确认框 / 内容弹窗
  const entryLayer = findTopVisible([
    '.st-chatu8-entry-edit-modal-backdrop',
    '#ch-entry-edit-modal',
    '.st-chatu8-confirm-backdrop',
    '.st-chatu8-content-modal',
    '.st-chatu8-entry-content-backdrop',
  ]);
  if (entryLayer) {
    const hideOnly = entryLayer.id === 'ch-entry-edit-modal';
    return dismissLayer(entryLayer, [
      '.st-chatu8-confirm-cancel',
      '.st-chatu8-modal-close',
      '.st-chatu8-close-btn',
      '[data-close]',
    ], hideOnly);
  }

  // 5) 摘要详情 / 点击触发气泡 / 分组下拉 / 摘要管理器 / 通用浮层
  const popupLayer = findTopVisible([
    '.summary-detail-panel',
    '.summary-detail-overlay',
    '.st-chatu8-click-trigger-bubble',
    '.st-chatu8-group-dropdown-panel',
    '.st-chatu8-group-tag-panel',
    '.st-chatu8-summary-manager',
    '.st-chatu8-summary-overlay',
    '.st-chatu8-click-trigger-overlay',
    '.st-chatu8-popup-overlay',
  ]);
  if (popupLayer) {
    return dismissLayer(popupLayer, [
      '.summary-detail-close',
      '.st-chatu8-summary-close',
      '.st-chatu8-popup-close',
      '.st-chatu8-close-btn',
      '[data-close]',
    ], false);
  }

  // 6) 提示词编辑 / ComfyUI 工作流可视化
  const editLayer = findTopVisible([
    '.st-chatu8-edit-backdrop',
    '.st-chatu8-workflow-viz-backdrop',
  ]);
  if (editLayer) {
    return dismissLayer(editLayer, [
      '.st-chatu8-workflow-viz-close',
      '.st-chatu8-edit-close',
      '.st-chatu8-close-btn',
      '[data-close]',
    ], false);
  }

  // 7) AI 辅助生图对话窗（仅在视口内可见且非 top:-9999px 停泊态时关闭）
  const aiDialogs = Array.from(document.querySelectorAll('.st-chatu8-ai-dialog'));
  for (let i = aiDialogs.length - 1; i >= 0; i--) {
    const dlg = aiDialogs[i];
    if (isElementVisible(dlg) && !isOffscreenAiDialog(dlg)) {
      const closeBtnSelectors = [
        '.st-chatu8-ai-dialog-close',
        '.st-chatu8-ai-close',
        '[data-close]',
      ];
      let closeBtn = null;
      for (const sel of closeBtnSelectors) {
        const candidate = dlg.querySelector?.(sel);
        if (candidate && typeof candidate.click === 'function') {
          closeBtn = candidate;
          break;
        }
      }
      if (closeBtn) {
        closeBtn.click();
        if (dlg.style && isElementVisible(dlg) && !isOffscreenAiDialog(dlg)) {
          dlg.style.top = '-9999px';
        }
      } else if (dlg.style) {
        dlg.style.top = '-9999px';
      }
      return true;
    }
  }

  // 8) 智绘姬主设置模态框
  const settingsModal = document.getElementById('ch-settings-modal');
  if (settingsModal && isElementVisible(settingsModal)) {
    const closeBtn = document.getElementById('ch-settings-modal-close')
      || settingsModal.querySelector?.('#ch-settings-modal-close, .st-chatu8-modal-close');
    if (closeBtn && typeof closeBtn.click === 'function') {
      closeBtn.click();
    } else if (settingsModal.style) {
      settingsModal.style.display = 'none';
    }
    return true;
  }

  return false;
}

export function initChatu8AppCompat({ onQuickBarSync } = {}) {
  if (typeof window !== 'undefined' && window.__dlChatu8CompatHandle) {
    if (typeof onQuickBarSync === 'function' && typeof window.__dlChatu8CompatHandle._setOnQuickBarSync === 'function') {
      window.__dlChatu8CompatHandle._setOnQuickBarSync(onQuickBarSync);
    }
    return window.__dlChatu8CompatHandle;
  }

  let currentOnQuickBarSync = typeof onQuickBarSync === 'function' ? onQuickBarSync : null;
  let isDraggingFab = false;

  const openChatu8Settings = () => {
    if (typeof document === 'undefined') return false;
    const menuTrigger = document.getElementById('option_toggle_AN88');
    if (menuTrigger && typeof menuTrigger.click === 'function') {
      menuTrigger.click();
      return true;
    }
    const modal = document.getElementById('ch-settings-modal');
    if (modal) {
      if (modal.style) modal.style.display = 'flex';
      return true;
    }
    return false;
  };

  const hasOtherOptionTriggerButton = (bar) => {
    if (!bar) return false;
    if (bar.querySelector?.('[data-target-id="option_toggle_AN88"], [data-target="#option_toggle_AN88"], [data-wand-target="option_toggle_AN88"], [aria-controls="option_toggle_AN88"]')) {
      return true;
    }
    const menuTrigger = document.getElementById('option_toggle_AN88');
    const menuLabel = String(menuTrigger?.textContent || '').replace(/\s+/g, ' ').trim();
    const children = Array.from(bar.children || bar.querySelectorAll?.('button') || []);
    return children.some((child) => {
      if (!child || child.id === 'dl-chatu8-quick-btn') return false;
      if (child.getAttribute?.('data-chatu8-quick') === '1') return true;
      const ds = child.dataset || {};
      if (ds.targetId === 'option_toggle_AN88' || ds.target === '#option_toggle_AN88' || ds.wandTarget === 'option_toggle_AN88') {
        return true;
      }
      if (menuLabel) {
        const text = String(child.textContent || '').replace(/\s+/g, ' ').trim();
        const title = String(child.title || '');
        if (text === menuLabel && (title.includes('拓展入口') || title.includes(menuLabel))) {
          return true;
        }
      }
      return false;
    });
  };

  const ensureQuickBarButton = () => {
    if (typeof document === 'undefined') return false;
    const bar = document.getElementById('script-buttons-bar');
    const existing = document.getElementById('dl-chatu8-quick-btn')
      || bar?.querySelector?.('[data-chatu8-quick="1"]');
    const hasChatu8 = Boolean(
      document.getElementById('ch-settings-modal') || document.getElementById('option_toggle_AN88')
    );
    if (!hasChatu8) {
      if (existing) {
        if (typeof existing.remove === 'function') existing.remove();
        else if (existing.parentNode && typeof existing.parentNode.removeChild === 'function') {
          existing.parentNode.removeChild(existing);
        }
        try { currentOnQuickBarSync?.(); } catch (_) {}
      }
      return false;
    }

    if (!bar) return false;
    if (existing) return false;
    if (hasOtherOptionTriggerButton(bar)) return false;

    const btn = document.createElement('button');
    btn.id = 'dl-chatu8-quick-btn';
    btn.type = 'button';
    btn.className = 'dl-btn dl-script-btn';
    btn.setAttribute('data-chatu8-quick', '1');
    btn.title = '打开智绘姬设置';
    btn.textContent = '智绘姬';
    btn.addEventListener('click', (ev) => {
      ev.preventDefault();
      openChatu8Settings();
    });
    bar.appendChild(btn);
    try { currentOnQuickBarSync?.(); } catch (_) {}
    return true;
  };

  const clampFabToViewport = () => {
    if (typeof document === 'undefined' || typeof window === 'undefined') return false;
    if (isDraggingFab) return false;
    const fab = document.getElementById('st-chatu8-fab');
    if (!fab || !fab.style || !isElementVisible(fab)) return false;
    if (
      fab.dataset?.dragging === '1'
      || fab.dataset?.dragging === 'true'
      || fab.classList?.contains?.('dragging')
      || fab.classList?.contains?.('is-dragging')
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

    const fabW = Math.max(32, Math.min(rect.width || 48, vw - 16));
    const fabH = Math.max(32, Math.min(rect.height || 48, vh - 120));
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

  ensureQuickBarButton();
  clampFabToViewport();

  const onFabDragStart = (ev) => {
    const fab = typeof document !== 'undefined' ? document.getElementById('st-chatu8-fab') : null;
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
    window.addEventListener('resize', clampFabToViewport, { passive: true });
    window.addEventListener('orientationchange', clampFabToViewport, { passive: true });
  }
  if (vv && typeof vv.addEventListener === 'function') {
    vv.addEventListener('resize', clampFabToViewport, { passive: true });
  }

  const isChatu8Node = (node) => {
    if (!node || node.nodeType !== 1) return false;
    const id = node.id || '';
    if (
      id === 'st-chatu8-fab'
      || id === 'ch-settings-modal'
      || id === 'option_toggle_AN88'
      || id === 'st-chatu8-settings'
      || id === 'script-buttons-bar'
      || id === 'dl-chatu8-quick-btn'
    ) {
      return true;
    }
    if (typeof node.querySelector === 'function') {
      return Boolean(node.querySelector('#st-chatu8-fab, #ch-settings-modal, #option_toggle_AN88, #dl-chatu8-quick-btn'));
    }
    return false;
  };

  const isFabNode = (node) => {
    if (!node || node.nodeType !== 1) return false;
    if (node.id === 'st-chatu8-fab') return true;
    return typeof node.querySelector === 'function' && Boolean(node.querySelector('#st-chatu8-fab'));
  };

  let observer = null;
  if (typeof document !== 'undefined' && document.body && typeof MutationObserver === 'function') {
    let scheduled = false;
    let pendingQuickSync = false;
    let pendingFabClamp = false;
    const scheduleCheck = (quickSync, fabClamp) => {
      if (quickSync) pendingQuickSync = true;
      if (fabClamp) pendingFabClamp = true;
      if (scheduled) return;
      scheduled = true;
      Promise.resolve().then(() => {
        const doQuick = pendingQuickSync;
        const doFab = pendingFabClamp;
        scheduled = false;
        pendingQuickSync = false;
        pendingFabClamp = false;
        if (doQuick) ensureQuickBarButton();
        if (doFab && !isDraggingFab) clampFabToViewport();
      });
    };
    observer = new MutationObserver((muts) => {
      let needQuick = false;
      let needFab = false;
      for (const m of muts) {
        if (m.target?.id === 'script-buttons-bar') {
          needQuick = true;
        }
        for (const n of m.addedNodes || []) {
          if (isChatu8Node(n)) needQuick = true;
          if (isFabNode(n)) needFab = true;
        }
        for (const n of m.removedNodes || []) {
          if (isChatu8Node(n)) needQuick = true;
        }
        if (needQuick && needFab) break;
      }
      if (needQuick || needFab) {
        scheduleCheck(needQuick, needFab);
      }
    });
    observer.observe(document.body, { childList: true, subtree: true });
  }

  const handle = {
    ensureQuickBarButton,
    clampFabToViewport,
    closeTopChatu8Layer,
    openChatu8Settings,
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
        window.removeEventListener('resize', clampFabToViewport);
        window.removeEventListener('orientationchange', clampFabToViewport);
      }
      if (vv && typeof vv.removeEventListener === 'function') {
        vv.removeEventListener('resize', clampFabToViewport);
      }
      if (typeof window !== 'undefined' && window.__dlChatu8CompatHandle === handle) {
        delete window.__dlChatu8CompatHandle;
      }
    },
  };

  if (typeof window !== 'undefined') {
    window.__dlChatu8CompatHandle = handle;
  }
  return handle;
}
