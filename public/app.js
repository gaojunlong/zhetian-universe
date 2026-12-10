import { logger } from './core/logger.js?v=1.0.6';
import { setupPersonaModal } from './ui/persona-modal.js?v=1.0.6';
import { kvStore } from './core/storage-idb.js?v=1.0.6';
import { rescueOrphanedChunkSavesAsync } from './core/chat-cold-store.js?v=1.0.6';
import { platform } from './core/platform.js?v=1.0.6';
import { initDlseAppCompat } from './compat/dlse-app-compat.js?v=1.0.6';
import { initAotAppCompat } from './compat/aot-app-compat.js?v=1.0.6';
import { initNyBaguAppCompat } from './compat/nybagu-app-compat.js?v=1.0.6';
import { initChatu8AppCompat, closeTopChatu8Layer } from './compat/chatu8-app-compat.js?v=1.0.6';
import { initTwintailAppCompat, closeTopTwintailLayer } from './compat/twintail-app-compat.js?v=1.0.6';
import { initBaibaiAppCompat, closeTopBaibaiLayer } from './compat/baibai-app-compat.js?v=1.0.6';
import { initJjkAppCompat, closeTopJjkLayer } from './compat/jjk-app-compat.js?v=1.0.6';
import { initZhetianAppCompat, closeTopZhetianLayer } from './compat/zhetian-app-compat.js?v=1.0.6';
/**
 * 「斗罗宇宙」轻量独立版主入口（Shim 1.0.6）
 * - 底部单排输入栏（自动增高输入框 + 发送/继续/重演同排对齐）
 * - 顶部横幅脚本快捷按钮栏独立开关（记住折叠状态）
 * - 完整 SillyTavern OpenAI 预设管理器（导入/导出 JSON、条目开关与排序、采样参数、预设正则/脚本与发送预览）
 * - 内置按需加载的世界书编辑器、实时流式渲染、原子防重入楼层刷新与多存档切换
 */

window.__dlBootStarted = true;

// 修复部分 Android WebView 中 (pointer: coarse) 误判，并联动省电模式向所有角色卡/拓展广播 (prefers-reduced-motion: reduce) + ShadowDOM/空闲休眠治理
(function setupDisplayAndPowerRuntimeHooks() {
  const reducedMotionListeners = new Set();
  const trackedShadows = [];
  let sharedPowerSheet = null;
  try {
    if (typeof CSSStyleSheet !== 'undefined') {
      sharedPowerSheet = new CSSStyleSheet();
    }
  } catch (_) {
    sharedPowerSheet = null;
  }

  const computeShadowPowerCss = () => {
    const de = typeof document !== 'undefined' ? document.documentElement : null;
    const ds = de?.dataset || {};
    if (ds.dlPowersave === '1') {
      return '*, *::before, *::after { backdrop-filter: none !important; -webkit-backdrop-filter: none !important; animation-duration: 0.001ms !important; animation-delay: 0s !important; animation-iteration-count: 1 !important; scroll-behavior: auto !important; }';
    }
    if (ds.dlBg === '1' || ds.dlIdle === '1') {
      return '*, *::before, *::after { animation-play-state: paused !important; }';
    }
    return '';
  };

  const syncShadowPowerState = () => {
    const css = computeShadowPowerCss();
    if (sharedPowerSheet && typeof sharedPowerSheet.replaceSync === 'function') {
      try { sharedPowerSheet.replaceSync(css); } catch (_) {}
    }
    for (let i = trackedShadows.length - 1; i >= 0; i--) {
      const sr = typeof trackedShadows[i]?.deref === 'function' ? trackedShadows[i].deref() : trackedShadows[i];
      if (!sr) {
        trackedShadows.splice(i, 1);
        continue;
      }
      if (sharedPowerSheet && Array.isArray(sr.adoptedStyleSheets)) continue;
      try {
        let styleEl = sr.querySelector?.('style[data-dl-power-style="1"]');
        if (css) {
          if (!styleEl && typeof document !== 'undefined') {
            styleEl = document.createElement('style');
            styleEl.setAttribute('data-dl-power-style', '1');
            sr.appendChild(styleEl);
          }
          if (styleEl && styleEl.textContent !== css) styleEl.textContent = css;
        } else if (styleEl) {
          styleEl.textContent = '';
        }
      } catch (_) {}
    }
  };
  window.__dlSyncShadowPowerState = syncShadowPowerState;

  const isWorkshopShadowHost = (el) => {
    try {
      return Boolean(el?.hasAttribute?.('data-dl-workshop') || el?.hasAttribute?.('data-cygf-workshop'));
    } catch (_) {
      return false;
    }
  };

  try {
    if (typeof Element !== 'undefined' && Element.prototype && typeof Element.prototype.attachShadow === 'function' && !Element.prototype.__dlPowerPatched) {
      const origAttachShadow = Element.prototype.attachShadow;
      Element.prototype.attachShadow = function (init) {
        const sr = origAttachShadow.call(this, init);
        try {
          if (!isWorkshopShadowHost(this)) {
            if (sharedPowerSheet && Array.isArray(sr.adoptedStyleSheets)) {
              if (!sr.adoptedStyleSheets.includes(sharedPowerSheet)) {
                sr.adoptedStyleSheets = [...sr.adoptedStyleSheets, sharedPowerSheet];
              }
              const detachIfWorkshop = () => {
                try {
                  if (isWorkshopShadowHost(this) && Array.isArray(sr.adoptedStyleSheets) && sr.adoptedStyleSheets.includes(sharedPowerSheet)) {
                    sr.adoptedStyleSheets = sr.adoptedStyleSheets.filter((s) => s !== sharedPowerSheet);
                  }
                } catch (_) {}
              };
              if (typeof queueMicrotask === 'function') queueMicrotask(detachIfWorkshop);
              else Promise.resolve().then(detachIfWorkshop);
            } else {
              const ref = typeof WeakRef !== 'undefined' ? new WeakRef(sr) : sr;
              trackedShadows.push(ref);
              const syncOrDetach = () => {
                try {
                  if (isWorkshopShadowHost(this)) {
                    const idx = trackedShadows.indexOf(ref);
                    if (idx >= 0) trackedShadows.splice(idx, 1);
                    const st = sr.querySelector?.('style[data-dl-power-style="1"]');
                    if (st) st.textContent = '';
                    return;
                  }
                } catch (_) {}
                syncShadowPowerState();
              };
              if (typeof queueMicrotask === 'function') queueMicrotask(syncOrDetach);
              else Promise.resolve().then(syncOrDetach);
            }
          }
        } catch (_) {}
        return sr;
      };
      Element.prototype.__dlPowerPatched = true;
    }
  } catch (_) {}

  try {
    if (typeof window.matchMedia === 'function') {
      const origMatchMedia = window.matchMedia.bind(window);
      const isTouch = 'ontouchstart' in window || (navigator.maxTouchPoints || 0) > 0;
      const needCoarseFix = isTouch && !origMatchMedia('(pointer: coarse)').matches;

      window.matchMedia = (query) => {
        const qStr = typeof query === 'string' ? query : String(query || '');
        if (/prefers-reduced-motion\s*:\s*reduce/i.test(qStr)) {
          const baseMql = origMatchMedia(qStr);
          const isReducedNow = () => Boolean(document.documentElement?.dataset?.dlPowersave === '1' || baseMql.matches);
          const localHandlers = new Set();
          const notifyAll = () => {
            const ev = { matches: isReducedNow(), media: qStr, type: 'change' };
            for (const fn of localHandlers) {
              try {
                if (typeof fn === 'function') fn.call(wrapper, ev);
                else if (fn && typeof fn.handleEvent === 'function') fn.handleEvent(ev);
              } catch (_) {}
            }
            if (typeof wrapper.onchange === 'function') {
              try { wrapper.onchange(ev); } catch (_) {}
            }
          };
          reducedMotionListeners.add(notifyAll);
          baseMql.addEventListener?.('change', notifyAll);
          const wrapper = {
            get matches() { return isReducedNow(); },
            get media() { return baseMql.media || qStr; },
            onchange: null,
            addEventListener(type, cb) { if (type === 'change' && cb) localHandlers.add(cb); },
            removeEventListener(type, cb) { if (type === 'change' && cb) localHandlers.delete(cb); },
            addListener(cb) { if (cb) localHandlers.add(cb); },
            removeListener(cb) { if (cb) localHandlers.delete(cb); },
            dispatchEvent(ev) { return baseMql.dispatchEvent ? baseMql.dispatchEvent(ev) : true; },
          };
          return wrapper;
        }
        if (needCoarseFix && /pointer\s*:\s*coarse/i.test(qStr)) {
          const rewritten = qStr.replace(/pointer\s*:\s*coarse/gi, 'any-pointer: coarse');
          const mql = origMatchMedia(rewritten);
          if (mql.matches) return mql;
          const stripped = qStr
            .replace(/\(\s*pointer\s*:\s*coarse\s*\)\s*and\s*/gi, '')
            .replace(/\s*and\s*\(\s*pointer\s*:\s*coarse\s*\)/gi, '')
            .replace(/\(\s*pointer\s*:\s*coarse\s*\)/gi, 'all');
          return origMatchMedia(stripped || 'all');
        }
        return origMatchMedia(qStr);
      };
    }
  } catch (_) {}

  window.__dlNotifyPowerSaveChanged = (enabled) => {
    syncShadowPowerState();
    try {
      const de = document.documentElement;
      if (de?.dataset && de.dataset.gzMotion !== 'off') {
        if (enabled) de.dataset.gzMotion = 'reduced';
        else if (de.dataset.gzMotion === 'reduced') delete de.dataset.gzMotion;
      }
    } catch (_) {}
    for (const fn of reducedMotionListeners) {
      try { fn(); } catch (_) {}
    }
    try {
      window.dispatchEvent(new CustomEvent('dl-powersave-changed', { detail: { powerSaveMode: Boolean(enabled) } }));
      window.dispatchEvent(new Event('dl-settings-changed'));
    } catch (_) {}
  };

  // 静态阅读智能空闲休眠：无触控/滚轮/按键满 4 秒自动暂停背景常驻 infinite 动画，释放手机 LTPO 自适应低刷；一碰屏幕立即唤醒
  try {
    const IDLE_FREEZE_MS = 4000;
    let idleTimer = null;
    let lastScheduleAt = 0;
    const syncIframeIdleAttr = (isIdle) => {
      try {
        document.querySelectorAll?.('iframe.dl-th-iframe')?.forEach?.((f) => {
          try {
            const ide = f.contentDocument?.documentElement;
            if (ide?.dataset) {
              if (isIdle) ide.dataset.dlIdle = '1';
              else delete ide.dataset.dlIdle;
            }
          } catch (_) {}
        });
      } catch (_) {}
    };
    const enterIdle = () => {
      idleTimer = null;
      const de = document.documentElement;
      if (!de?.dataset) return;
      if (de.dataset.dlIdle !== '1') {
        de.dataset.dlIdle = '1';
        syncIframeIdleAttr(true);
        syncShadowPowerState();
      }
    };
    const markUserActive = () => {
      const de = document.documentElement;
      if (de?.dataset?.dlIdle === '1') {
        delete de.dataset.dlIdle;
        syncIframeIdleAttr(false);
        syncShadowPowerState();
      }
      const now = Date.now();
      if (idleTimer && now - lastScheduleAt < 500) return;
      lastScheduleAt = now;
      if (idleTimer) clearTimeout(idleTimer);
      idleTimer = setTimeout(enterIdle, IDLE_FREEZE_MS);
    };
    ['pointerdown', 'touchstart', 'touchmove', 'wheel', 'keydown', 'scroll'].forEach((ev) => {
      window.addEventListener(ev, markUserActive, { capture: true, passive: true });
    });
    window.addEventListener('message', (ev) => {
      try {
        const fromChildOrCrossOrigin = Boolean(ev && ev.source && ev.source !== window);
        const isWorkshopMsg = Boolean(ev?.data && typeof ev.data === 'object' && ev.data.cygf != null);
        if (fromChildOrCrossOrigin || isWorkshopMsg) {
          markUserActive();
        }
      } catch (_) {}
    }, { passive: true });
    idleTimer = setTimeout(enterIdle, IDLE_FREEZE_MS);
  } catch (_) {}
})();

// 实时同步 16 套角色卡主题（含丛雨·刀魂手札）到页面 theme-color 元信息，并兜底监听状态栏设置变更
(function setupCardThemeSync() {
  const VALID_THEMES = new Set([
    'shouzha', 'zhongduan', 'senlin', 'hai', 'xing',
    'liu', 'bing', 'lei', 'sheng', 'haishen',
    'liuli', 'huangjin', 'yuexuan', 'eclipse', 'platinum', 'congyu',
  ]);
  const syncThemeColor = () => {
    try {
      const meta = document.querySelector('meta[name="theme-color"]');
      if (!meta) return;
      const surface = getComputedStyle(document.documentElement).getPropertyValue('--surface').trim();
      if (surface) meta.setAttribute('content', surface);
    } catch (_) {}
  };
  const syncFromStorage = () => {
    try {
      const raw = localStorage.getItem('dl-statusbar:v1');
      if (!raw) return;
      const st = JSON.parse(raw);
      const activeId = (() => { try { return localStorage.getItem('dl_app_active_card_id') || ''; } catch (_) { return ''; } })();
      if (activeId && activeId !== 'douluo_default') return;
      if (st?.theme && VALID_THEMES.has(st.theme) && document.documentElement.dataset.dlTheme !== st.theme) {
        document.documentElement.dataset.dlTheme = st.theme;
      }
    } catch (_) {}
    syncThemeColor();
  };
  if (typeof MutationObserver !== 'undefined') {
    new MutationObserver(syncThemeColor).observe(document.documentElement, {
      attributes: true,
      attributeFilter: ['data-dl-theme'],
    });
  }
  window.addEventListener('dl-settings-changed', syncFromStorage);
  window.addEventListener('storage', (ev) => {
    if (ev.key === 'dl-statusbar:v1') syncFromStorage();
  });
  syncFromStorage();
})();

import * as zodMod from './vendor/zod-v4.mjs';
import { bus, installEventGlobals, TAVERN_EVENTS } from './shim/event-bus.js?v=1.0.6';
import { LazyWorldbookEngine } from './shim/worldbook-engine.js?v=1.0.6';
import { PresetEngine } from './shim/preset-engine.js?v=1.0.6';
import { TavernShimRuntime } from './shim/tavern-shim.js?v=1.0.6';
import { ExtensionEngine } from './shim/extension-engine.js?v=1.0.6';
import { initSaveManagerUI, initScriptManagerUI, initExtensionManagerUI } from './shim/managers-ui.js?v=1.0.6';
import { setupWorldbookEditor } from './ui/worldbook-modal.js?v=1.0.6';
import { setupPresetManager } from './ui/preset-modal.js?v=1.0.6';
import { setupApiModal, applyReadingPrefs } from './ui/api-modal.js?v=1.0.6';
import { setupLogModal } from './ui/log-modal.js?v=1.0.6';
import { setupRegexManager } from './ui/regex-modal.js?v=1.0.6';
import { CardManager, DEFAULT_CARD_ID, BUNDLED_HUOYING_CARD_ID, BUNDLED_JINJI_CARD_ID, BUNDLED_YIREN_CARD_ID, BUNDLED_GUIMIE_CARD_ID, BUNDLED_ZHOUSHU_CARD_ID, BUNDLED_ZHETIAN_CARD_ID, BUNDLED_EXTRA_CARDS, getBundledExtraCard, rewriteScriptVendorImports, migrateBuiltinCardDataIfNeeded, migrateExtraBuiltinCardDataIfNeeded, cleanupLegacyLongzuCache } from './core/card-manager.js?v=1.0.6';
import { setupCardManager } from './ui/card-modal.js?v=1.0.6';

const zRoot = zodMod.z || zodMod.default || zodMod;
window.z = Object.assign({}, zodMod, zRoot, { z: zRoot });
window.zod = window.z;

import {
  installToastr,
  listSavedChatIds,
} from './app/helpers.js?v=1.0.6';
import { createChatRenderer } from './app/chat-renderer.js?v=1.0.6';
import { initQuickBar } from './app/quick-bar.js?v=1.0.6';
import { initGenerationController } from './app/generation-controller.js?v=1.0.6';

// Android 端本地服务端口漂移防呆护栏：防止 18925 短暂冲突回退随机端口后用户误以为丢档而卸载重装
function guardAndroidStorageOrigin() {
  try {
    if (!platform.isNativeAndroid()) return;
    const host = String(window.location.hostname || '');
    const port = String(window.location.port || '');
    if ((host !== '127.0.0.1' && host !== 'localhost') || !port || port === '18925') return;
    console.warn(`[ZhetianApp] 检测到临时端口 ${port}（主存档端口为 18925），原存档与设置未丢失`);
    const banner = document.createElement('div');
    banner.id = 'dl-origin-drift-banner';
    banner.style.cssText = 'position:fixed;top:0;left:0;right:0;z-index:2147483640;background:#b91c1c;color:#fff;padding:10px 14px;font-size:13px;line-height:1.5;display:flex;align-items:center;justify-content:space-between;gap:10px;box-shadow:0 4px 16px rgba(0,0,0,.45);';
    banner.innerHTML = `<span><strong>检测到临时端口 (${port})：</strong>你的原存档和设置安全保留在主端口 (18925) 中，<b>请勿卸载重装</b>，彻底划掉后台重新打开 App 即可恢复！</span><button type="button" style="flex:0 0 auto;background:rgba(255,255,255,.18);color:#fff;border:1px solid rgba(255,255,255,.35);border-radius:6px;padding:4px 10px;font-size:12px;">知道了</button>`;
    banner.querySelector('button')?.addEventListener('click', () => banner.remove());
    (document.body || document.documentElement).appendChild(banner);
    setTimeout(() => {
      try {
        window.alert(`检测到本次启动使用了临时端口 (${port})，你的原存档和设置完整保留在主端口 (18925)，并未丢失。\n\n请勿卸载或重装 App，直接彻底划掉后台重新打开即可恢复！`);
      } catch (_) {}
    }, 300);
  } catch (_) {}
}

async function bootstrap() {
  guardAndroidStorageOrigin();
  applyReadingPrefs();
  installToastr();
  installEventGlobals(window);

  window.__dlKvStore = kvStore;
  await kvStore.init();
  logger.attachStore(kvStore);
  const rescueReport = await rescueOrphanedChunkSavesAsync(kvStore);
  if (rescueReport.rescuedCount > 0) {
    console.info('[SaveRescue] 已自动抢救回退受损分片存档:', rescueReport);
    window.toastr?.success?.(
      `已从本地分片库自动找回并恢复 ${rescueReport.rescuedCount} 个受版本回退影响的存档`,
      '存档自动恢复',
      { timeOut: 8000 }
    );
  }
  const cardManager = new CardManager(kvStore);
  cleanupLegacyLongzuCache(cardManager);
  const activeCardId = cardManager.getActiveCardId();
  if (activeCardId !== DEFAULT_CARD_ID) {
    try { delete document.documentElement.dataset.dlTheme; } catch (_) {}
  }
  const activeExtraBuiltin = getBundledExtraCard(activeCardId);
  if (activeCardId === 'builtin_guzhenren' && typeof window !== 'undefined' && (window.innerWidth <= 820 || Boolean(window.DouluoAndroid))) {
    try {
      if (!localStorage.getItem('gz-motion:v1') && !document.documentElement.dataset.gzMotion) {
        localStorage.setItem('gz-motion:v1', 'reduced');
        document.documentElement.dataset.gzMotion = 'reduced';
      }
    } catch (_) {}
  }
  if (activeCardId === 'builtin_huyao' && typeof window !== 'undefined' && (window.innerWidth <= 820 || Boolean(window.DouluoAndroid))) {
    try {
      if (!localStorage.getItem('hyx.statusbar.v1')) {
        localStorage.setItem('hyx.statusbar.v1', JSON.stringify({ motion: 'reduced' }));
      }
    } catch (_) {}
  }
  if (activeCardId === BUNDLED_HUOYING_CARD_ID && typeof window !== 'undefined' && (window.innerWidth <= 820 || Boolean(window.DouluoAndroid))) {
    try {
      if (!localStorage.getItem('naruto-statusbar:v1')) {
        localStorage.setItem('naruto-statusbar:v1', JSON.stringify({ motion: 'low' }));
      }
    } catch (_) {}
  }
  if (activeCardId === BUNDLED_JINJI_CARD_ID && typeof window !== 'undefined') {
    initAotAppCompat(window);
    if (window.innerWidth <= 820 || Boolean(window.DouluoAndroid)) {
      try {
        if (!localStorage.getItem('aot-statusbar:v1')) {
          localStorage.setItem('aot-statusbar:v1', JSON.stringify({ motion: 'reduced' }));
        }
      } catch (_) {}
    }
    if (Boolean(window.DouluoAndroid) || (typeof navigator !== 'undefined' && navigator.onLine === false)) {
      try {
        for (const fontId of ['aot-font-serif-700', 'aot-font-serif-900', 'aot-font-type']) {
          if (!document.getElementById(fontId)) {
            const st = document.createElement('style');
            st.id = fontId;
            (document.head || document.documentElement).appendChild(st);
          }
        }
      } catch (_) {}
    }
  }
  if (activeCardId === BUNDLED_YIREN_CARD_ID && typeof window !== 'undefined' && (window.innerWidth <= 820 || Boolean(window.DouluoAndroid))) {
    try {
      if (!localStorage.getItem('yr-statusbar:v1')) {
        localStorage.setItem('yr-statusbar:v1', JSON.stringify({ motion: 'off' }));
      }
    } catch (_) {}
  }
  if (activeCardId === BUNDLED_GUIMIE_CARD_ID && typeof window !== 'undefined' && (window.innerWidth <= 820 || Boolean(window.DouluoAndroid))) {
    try {
      if (!localStorage.getItem('km-statusbar:v1')) {
        localStorage.setItem('km-statusbar:v1', JSON.stringify({ motion: 'low' }));
      }
    } catch (_) {}
  }
  const activeRegexUrl = activeExtraBuiltin ? `${activeExtraBuiltin.dataDir}/regex_scripts.json` : './data/regex_scripts.json';
  const [builtinCardMeta, extraBuiltinMetasRaw, activeBuiltinRegex] = await Promise.all([
    fetch('./data/card_meta.json', { cache: 'no-store' }).then((r) => r.json()),
    Promise.all(
      BUNDLED_EXTRA_CARDS.map((c) =>
        fetch(`${c.dataDir}/card_meta.json`, { cache: 'no-store' })
          .then((r) => (r.ok ? r.json() : null))
          .catch(() => null)
      )
    ),
    fetch(activeRegexUrl, { cache: 'no-store' }).then((r) => r.json()),
  ]);
  const extraBuiltinMetas = extraBuiltinMetasRaw.filter(Boolean);
  const activeExtraMeta = activeExtraBuiltin
    ? (extraBuiltinMetas.find((m) => m.cardId === activeExtraBuiltin.cardId) || null)
    : null;
  const upgradeInfo = migrateBuiltinCardDataIfNeeded(kvStore, builtinCardMeta);
  if (upgradeInfo.migrated && upgradeInfo.removedCount > 0 && window.toastr) {
    window.toastr.info(
      `内置「${builtinCardMeta?.name || '斗罗宇宙'}」已升级至 ${upgradeInfo.toVersion}，已自动清理 ${upgradeInfo.removedCount} 项旧版世界书/脚本/正则缓存`,
      '版本升级',
      { timeOut: 6000 }
    );
  }
  if (activeExtraBuiltin && activeExtraMeta) {
    const extraRegexNames = Array.isArray(activeBuiltinRegex)
      ? activeBuiltinRegex.map((r) => String(r?.script_name || r?.scriptName || '').trim()).filter(Boolean)
      : [];
    const extraUpgradeInfo = await migrateExtraBuiltinCardDataIfNeeded(kvStore, activeExtraMeta, {
      regexNames: extraRegexNames,
    });
    if (extraUpgradeInfo.migrated && extraUpgradeInfo.removedCount > 0 && window.toastr) {
      window.toastr.info(
        `内置「${activeExtraMeta?.name || activeExtraBuiltin.cardId}」已升级，已自动清理 ${extraUpgradeInfo.removedCount} 项旧版世界书/脚本/正则缓存`,
        '版本升级',
        { timeOut: 6000 }
      );
    }
  }
  const customPayload = (!activeExtraBuiltin && activeCardId !== DEFAULT_CARD_ID) ? cardManager.getCardPayload(activeCardId) : null;
  const cardMeta = activeExtraBuiltin
    ? (activeExtraMeta || builtinCardMeta)
    : (customPayload?.cardMeta || builtinCardMeta);
  const rawRegex = customPayload ? (customPayload.regexScripts || []) : activeBuiltinRegex;

  const titleStrong = document.querySelector('.dl-topbar-title strong');
  if (titleStrong && cardMeta?.name) titleStrong.textContent = cardMeta.name;
  if (cardMeta?.name) document.title = `${cardMeta.name} · 轻量独立版 (Shim 4.12.2)`;

  const worldbook = new LazyWorldbookEngine(
    activeExtraBuiltin
      ? {
          metaUrl: `${activeExtraBuiltin.dataDir}/wb_meta.json`,
          chunkBaseUrl: `${activeExtraBuiltin.dataDir}/wb_chunks`,
          cardId: activeExtraBuiltin.cardId,
        }
      : {
          cardId: activeCardId,
          inMemoryBook: customPayload ? (customPayload.characterBook || { name: cardMeta.worldbookName || `${cardMeta.name}·世界书`, entries: [] }) : null,
        }
  );
  const presetEngine = new PresetEngine();
  await Promise.all([worldbook.init(), presetEngine.init()]);
  setupCardManager({
    cardManager,
    activeCardId,
    builtinMeta: { ...builtinCardMeta, regexCount: activeExtraBuiltin ? (builtinCardMeta?.regexCount || 0) : (Array.isArray(activeBuiltinRegex) ? activeBuiltinRegex.length : 0) },
    extraBuiltins: extraBuiltinMetas,
  });


  const chatEl = document.getElementById('chat');
  const sheldMainEl = document.getElementById('sheld');
  let runtime = null;
  let generationController = null;

  const chatRenderer = createChatRenderer({
    chatEl,
    sheldMainEl,
    getRuntime: () => runtime,
    getRunAiGeneration: () => generationController?.runAiGeneration,
    cardMeta,
    bus,
    TAVERN_EVENTS,
  });
  const { renderAllMessages } = chatRenderer;

  runtime = new TavernShimRuntime({
    cardId: activeCardId,
    cardMeta,
    rawRegexes: rawRegex,
    worldbook,
    presetEngine,
    onRenderChat: renderAllMessages,
  });
  runtime.installGlobals(window);
  const existingSaveIds = listSavedChatIds(activeCardId);
  const lastChatId = runtime.getLastChatId?.() || '';
  const initialChatId = (lastChatId && existingSaveIds.includes(lastChatId))
    ? lastChatId
    : (existingSaveIds[0] || 'save_default');
  await runtime.loadChatAsync(initialChatId);

  // 存档管理弹窗（替代顶部大号下拉框，释放手机顶栏空间）
  const { refreshSaveSelect } = initSaveManagerUI({
    runtime,
    listSavedChatIds,
    renderAllMessages,
    bus,
    TAVERN_EVENTS,
  });
  window.__dlReloadCurrentChat = renderAllMessages;
  window.__dlDoNewChat = async () => {
    const id = `save_${Date.now()}`;
    await runtime.loadChatAsync(id);
    refreshSaveSelect();
    await renderAllMessages();
    await bus.emit(TAVERN_EVENTS.CHAT_CHANGED, id);
  };

  // 酒馆助手脚本管理 & SillyTavern 拓展程序引擎
  const extEngine = new ExtensionEngine();
  runtime.extensionEngine = extEngine;
  await extEngine.init();
  initScriptManagerUI({ runtime, cardMeta, bus });
  const { renderList: refreshExtList } = initExtensionManagerUI({ extEngine });


  const { renderScriptButtons } = initQuickBar({
    runtime,
    cardMeta,
    bus,
    chatRenderer,
    preferredBuiltinOrder: activeCardId === DEFAULT_CARD_ID
      ? ['天机道卷', '剧情窗口', '头像工坊', '重新开局', '重绘楼层']
      : [],
  });

  // 顶部状态徽章（世界书 + 当前生效预设）
  const badge = document.getElementById('dl-mem-badge');
  const refreshBadge = () => {
    const st = worldbook.getStats();
    const prName = presetEngine.getLoadedPresetName();
    const prPart = prName && prName !== '默认预设' ? ` · 预设: ${prName}` : '';
    badge.textContent = `Shim ${window.getTavernHelperVersion()} · 世界书 ${st.bookCount} 本 (${st.totalEntries} 条)${prPart}`;
  };

  // 初始化世界书编辑器 & 预设管理器弹窗
  setupWorldbookEditor({ worldbook, runtime });
  setupRegexManager({ runtime, presetEngine });
  setupPresetManager({
    presetEngine,
    runtime,
    onChatRerender: renderAllMessages,
    onBadgeRefresh: refreshBadge,
  });

  // 底部单排输入框自动增高 + 草稿自动保存恢复

  generationController = initGenerationController({
    chatEl,
    runtime,
    cardMeta,
    bus,
    TAVERN_EVENTS,
    chatRenderer,
  });

  setupApiModal({ runtime, presetEngine });
  setupPersonaModal({ runtime, personaManager: runtime.personaManager });
  initDlseAppCompat({ runtime, bus });
  initNyBaguAppCompat({ runtime, extEngine });
  const syncScriptBarVisibilitySafe = () => {
    const bar = document.getElementById('script-buttons-bar');
    if (!bar) return;
    const hasVisibleBtn = Array.from(bar.children || []).some((el) => {
      if (!el || el.hidden || el.classList?.contains('dl-hidden')) return false;
      if (el.style?.display === 'none' || el.style?.visibility === 'hidden') return false;
      return true;
    });
    const userExpanded = (() => {
      try { return localStorage.getItem('dl_app_show_script_bar') !== 'false'; } catch (_) { return true; }
    })();
    const shouldShow = hasVisibleBtn && userExpanded;
    bar.classList.toggle('dl-hidden', !shouldShow);
    const toggleBtn = document.getElementById('btn-toggle-scripts');
    if (toggleBtn) {
      toggleBtn.setAttribute('aria-expanded', shouldShow ? 'true' : 'false');
      toggleBtn.textContent = shouldShow ? '快捷栏 ▾' : '快捷栏 ▸';
      toggleBtn.classList.toggle('dl-btn-active', shouldShow);
    }
  };
  initChatu8AppCompat({
    onQuickBarSync: syncScriptBarVisibilitySafe,
  });
  initTwintailAppCompat({
    onQuickBarSync: syncScriptBarVisibilitySafe,
  });
  initBaibaiAppCompat();
  initJjkAppCompat();
  initZhetianAppCompat({ bus });

  // 全局委托 SillyTavern 标准 .inline-drawer 折叠面板开关，供所有第三方拓展设置面板开箱即用
  document.addEventListener('click', (ev) => {
    const toggle = ev.target?.closest?.('.inline-drawer-toggle');
    if (!toggle) return;
    const drawer = toggle.closest('.inline-drawer');
    if (!drawer) return;
    const content = drawer.querySelector(':scope > .inline-drawer-content') || drawer.querySelector('.inline-drawer-content');
    if (!content) return;
    const isOpen = content.classList.toggle('open');
    drawer.classList.toggle('open', isOpen);
    const icon = toggle.querySelector('.inline-drawer-icon');
    if (icon) {
      icon.classList.toggle('up', isOpen);
      icon.classList.toggle('down', !isOpen);
    }
  });

  setupLogModal({ appVersion: '1.0.6' });
  // 点击弹窗遮罩或按 Esc 关闭弹窗（覆盖全部 .dl-modal）
  const CLOSABLE_MODAL_IDS = [
    'api-modal', 'card-modal', 'preset-modal', 'wb-modal', 'save-modal',
    'script-modal', 'ext-modal', 'log-modal', 'persona-modal', 'regex-modal',
    'script-btn-filter-modal', 'send-floors-modal', 'ota-update-prompt-modal',
  ];
  CLOSABLE_MODAL_IDS.forEach((id) => {
    const m = document.getElementById(id);
    m?.addEventListener('click', (ev) => {
      if (ev.target === m) m.classList.add('dl-hidden');
    });
  });
  document.addEventListener('keydown', (ev) => {
    if (ev.key !== 'Escape') return;
    CLOSABLE_MODAL_IDS.forEach((id) => {
      document.getElementById(id)?.classList.add('dl-hidden');
    });
  });

  // 新建存档逻辑已移入 initSaveManagerUI

  // 初始渲染 0 楼并顺序加载 22 个原卡脚本
  await chatRenderer.renderAllMessages({ scrollBottom: true });
  refreshBadge();
  bus.on(TAVERN_EVENTS.WORLDINFO_UPDATED, refreshBadge);

  let loadedCount = 0;
  const treeById = new Map();
  const walkTree = (nodes) => {
    for (const n of nodes || []) {
      if (!n) continue;
      if (n.type === 'folder' && Array.isArray(n.scripts)) walkTree(n.scripts);
      else if (n.id) treeById.set(n.id, n);
    }
  };
  walkTree(runtime.scriptTrees);

  const isMvuSc = (s) => {
    const n = String(s?.name || '').trim().toLowerCase();
    const c = String(s?.content || '');
    return n === 'mvu' || /MagVarUpdate|mvu-bundle\.js/i.test(c);
  };
  const orderedScripts = [...(cardMeta.scripts || [])].sort(
    (a, b) => (isMvuSc(b) ? 1 : 0) - (isMvuSc(a) ? 1 : 0)
  );
  // 确保 #tavern_helper 内存在与 getScriptId() 匹配的节点，否则 mvu-bundle.js 会将 should_enable 判为 false 导致 window.Mvu=undefined
  try {
    const mvuId = String(window.getScriptId?.() || 'script_mvu_0');
    let thHost = document.getElementById('tavern_helper');
    if (!thHost) {
      thHost = document.createElement('div');
      thHost.id = 'tavern_helper';
      thHost.style.display = 'none';
      document.body.appendChild(thHost);
    }
    if (!thHost.querySelector(`div[data-script-id="${mvuId}"]`)) {
      const slot = document.createElement('div');
      slot.setAttribute('data-script-id', mvuId);
      thHost.appendChild(slot);
    }
  } catch (_) {}
  for (const sc of orderedScripts) {
    const customNode = treeById.get(sc.id) || treeById.get(`script_${sc.index}`);
    if (!sc.enabled || !runtime.isCardScriptEnabled(sc.name) || customNode?.enabled === false) continue;
    runtime.setCurrentScript(sc);
    const _scT0 = typeof performance !== "undefined" ? performance.now() : Date.now();
    try {
      const hasCustomEdit = Boolean(
        customNode?.content &&
        String(customNode.content).trim() &&
        !(sc.file && customNode._builtinMirror)
      );
      const inlineCode = hasCustomEdit
        ? String(customNode.content)
        : (sc.content && String(sc.content).trim() ? String(sc.content) : '');
      if (inlineCode) {
        if (customNode) customNode._staticLoaded = true;
        const key = `${customNode?.id || sc.id || sc.name}:${inlineCode.length}`;
        runtime.loadedWorkshopScriptIds.add(key);
        const srcTag = `https://dl-script.local/character/${encodeURIComponent(String(customNode?.id || sc.id || sc.name || `script_${sc.index}`))}.js`;
        const rewritten = `${rewriteScriptVendorImports(inlineCode)}
//# sourceURL=${srcTag}`;
        const blob = new Blob([rewritten], { type: 'application/javascript' });
        const bUrl = URL.createObjectURL(blob);
        try { await import(bUrl); } finally { URL.revokeObjectURL(bUrl); }
      } else if (sc.file) {
        if (customNode) customNode._staticLoaded = true;
        try {
          await import(`./${sc.file}`);
        } catch (_firstImportErr) {
          await new Promise((r) => setTimeout(r, 120));
          await import(`./${sc.file}?retry=${Date.now()}`);
        }
        runtime.markBuiltinScriptFileLoaded?.(sc.file);
        if (customNode && !customNode.content && Boolean(activeExtraBuiltin)) {
          fetch(`./${sc.file}`, { cache: 'force-cache' }).then((r) => (r.ok ? r.text() : '')).then((txt) => {
            if (txt && !customNode.content) {
              customNode.content = txt;
              customNode._builtinMirror = true;
              runtime.loadedWorkshopScriptIds.add(`${customNode.id || sc.id || sc.name}:${txt.length}`);
            }
          }).catch(() => {});
        }
      } else {
        console.warn(`[Loader] script "${sc.name}" has neither inline content nor file path, skipped.`);
        continue;
      }
      loadedCount++;
      const _scDt = Math.round((typeof performance !== "undefined" ? performance.now() : Date.now()) - _scT0);
      if (_scDt >= 200) {
        globalThis.__dlLogger?.audit?.("Perf", `slow script load name="${sc.name}" dt=${_scDt}ms`, "warn");
      }
      if ((sc.index === 0 || isMvuSc(sc)) && !window.Mvu) {
        await Promise.race([
          window.waitGlobalInitialized('Mvu'),
          new Promise((r) => setTimeout(r, 2000)),
        ]);
      }
    } catch (err) {
      console.error(`[Loader] script "${sc.name}" (${sc.file}) failed:`, err);
    } finally {
      runtime.setCurrentScript(null);
    }
  }
  runtime.markStaticBootCompleted?.();
  console.info(
    `[DouluoApp] Shim ${window.getTavernHelperVersion()} 已加载 ${loadedCount}/${cardMeta.scripts.length} 个脚本 | Mvu=${typeof window.Mvu}`
  );
  await runtime.loadGlobalScripts();
  await runtime.loadWorkshopScripts();
  await runtime.loadPresetScripts();
  bus.on('dl_preset_updated', () => { runtime.loadPresetScripts(); });
  renderScriptButtons();
  await extEngine.loadAllEnabled();
  refreshExtList();
  let douluoStateRefreshEmitting = false;
  bus.on(TAVERN_EVENTS.CHAT_CHANGED, async (changedId) => {
    chatRenderer.resetVisibleFloorLimit();
    chatRenderer.scrollToLatestFloor();
    if (!douluoStateRefreshEmitting && typeof runtime.repairDouluoChatStateIfDamaged === 'function') {
      try {
        const res = await runtime.repairDouluoChatStateIfDamaged();
        if (res?.repaired) {
          douluoStateRefreshEmitting = true;
          try {
            await bus.emit(TAVERN_EVENTS.CHAT_CHANGED, changedId ?? runtime.chatId);
          } finally {
            douluoStateRefreshEmitting = false;
          }
        }
      } catch (err) {
        console.warn('[DouluoApp] 自动修复历史删楼受损成就状态失败:', err);
      }
    }
  });

  // 宿主壳层桥接（Android 原生 / 纯网页统一收口于 core/platform.js）
  platform.installNativeShellHooks({
    onFlushStorage: () => {
      if (window.__dlMigrationReloading) return;
      try { runtime.flushExtensionSettings?.(); } catch (_) {}
      try { presetEngine.flushPendingInUse?.(); } catch (_) {}
      try { runtime.flushChatSave?.(); } catch (_) {}
      try { kvStore.flushPending(); } catch (_) {}
    },
    onBack: () => {
      // 0. 双马尾插件浮层（z-index: 2147483644–2147483647 处于最高层）
      if (closeTopTwintailLayer()) return true;
      // 1. 优先关闭最顶层宿主弹窗 (.dl-modal: 2147483000)，其次斗罗状态栏编辑器及内嵌子对话框 (#dlse-modal: 2147482960)
      const topOpenModals = Array.from(document.querySelectorAll('.dl-modal:not(.dl-hidden)'));
      if (topOpenModals.length > 0) {
        topOpenModals[topOpenModals.length - 1].classList.add('dl-hidden');
        return true;
      }
      try {
        if (typeof window.DLStatusEditor?.handleBack === 'function' && window.DLStatusEditor.handleBack()) {
          return true;
        }
      } catch (_) {}
      const topDlseModal = document.getElementById('dlse-modal');
      if (topDlseModal) {
        try { window.DLStatusEditor?.close?.(); } catch (_) {}
        if (document.getElementById('dlse-modal')) topDlseModal.remove();
        return true;
      }
      // 智绘姬第三方拓展浮层（优先于角色卡内置浮层响应返回键）
      if (closeTopChatu8Layer()) return true;
      // 预设绘本悬浮抽屉 (#erii-storybook-v3) 与柏宝书 Shadow DOM 浮窗 (#bbs-app-host)
      try {
        const eriiRoot = document.getElementById('erii-storybook-v3');
        if (eriiRoot?.classList.contains('esb-open')) {
          const closeBtn = eriiRoot.querySelector('.esb-close');
          if (closeBtn) closeBtn.click();
          else eriiRoot.classList.remove('esb-open');
          return true;
        }
      } catch (_) {}
      try {
        if (closeTopBaibaiLayer()) return true;
      } catch (_) {}
      try {
        if (closeTopJjkLayer(document)) return true;
      } catch (_) {}
      try {
        if (closeTopZhetianLayer(document)) return true;
      } catch (_) {}
      // 2. 斗罗创意工坊浮层与内部导入/卸载确认框 (06_斗罗创意工坊)
      try {
        if (typeof window.__TAURITAVERN_HANDLE_BACK__ === 'function' && window.__TAURITAVERN_HANDLE_BACK__()) {
          return true;
        }
      } catch (_) {}
      // 3. 斗罗开局向导与开局读档弹窗 (04_斗罗开局)
      try {
        const dloModal = document.querySelector('.dlo-root.dlo-modal, .dlo-saves-mask');
        if (window.DLOpening?.isOpen?.() || (dloModal && getComputedStyle(dloModal).display !== 'none')) {
          if (typeof window.DLOpening?.close === 'function') window.DLOpening.close();
          else dloModal?.remove();
          return true;
        }
      } catch (_) {}
      // 4. 斗罗小手机及内部红包弹窗/发红包抽屉/群友抽屉/子页面栈 (07_斗罗小手机)
      try {
        const dlphHost = document.getElementById('dlph-host');
        const dlphWrap = dlphHost?.shadowRoot?.querySelector('.ph-wrap[data-open="1"]');
        if (dlphWrap) {
          const dlphPhone = dlphWrap.querySelector('.dp-phone');
          if (dlphPhone) {
            dlphPhone.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
          } else {
            window.DLPhone?.close?.();
          }
          return true;
        }
      } catch (_) {}
      // 5. 斗罗剧情窗口面板 (03_斗罗剧情窗口)
      try {
        const dlwLayer = document.getElementById('dlw-layer');
        if (dlwLayer && !dlwLayer.hidden && getComputedStyle(dlwLayer).display !== 'none') {
          const dlwPanel = document.getElementById('dlw-panel') || dlwLayer;
          dlwPanel.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
          if (!dlwLayer.hidden) dlwLayer.hidden = true;
          return true;
        }
      } catch (_) {}
      // 6. 斗罗状态栏展开抽屉 (08_斗罗状态栏)
      try {
        const dlRoot = document.getElementById('dl-root');
        if (dlRoot && dlRoot.getAttribute('data-open') === 'true') {
          if (typeof window.DLStatusBar?.close === 'function') window.DLStatusBar.close();
          else dlRoot.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
          return true;
        }
      } catch (_) {}
      const cygfOv = document.querySelector('[data-cygf-overlay], .cygf-ov');
      if (cygfOv && getComputedStyle(cygfOv).display !== 'none' && getComputedStyle(cygfOv).visibility !== 'hidden') {
        const closeBtn = cygfOv.querySelector('.x, [data-close]');
        if (closeBtn) { closeBtn.click(); return true; }
      }
      try {
        if (window.__LONGZU_WHITE_PHONE_RUNTIME__?.isOpen?.()) {
          window.LongzuWhitePhone?.close?.();
          return true;
        }
      } catch (_) {}
      try {
        const gzoModal = document.querySelector('.gzo-root.gzo-modal');
        if (window.GZOpening?.isOpen?.() || (gzoModal && getComputedStyle(gzoModal).display !== 'none')) {
          if (typeof window.GZOpening?.close === 'function') window.GZOpening.close();
          else gzoModal?.remove();
          return true;
        }
      } catch (_) {}
      try {
        if (window.GZTreasure?.state?.()?.open) {
          window.GZTreasure.close();
          return true;
        }
      } catch (_) {}
      try {
        const gzOverlay = document.querySelector('.gz-excl-mask, .gzw-mask');
        if (gzOverlay && getComputedStyle(gzOverlay).display !== 'none') {
          const closeBtn = gzOverlay.querySelector('button[data-close], .gzw-x, .gz-excl-x, [aria-label="关闭"]');
          if (closeBtn) closeBtn.click();
          else gzOverlay.click();
          return true;
        }
      } catch (_) {}
      try {
        const gzDrawer = document.querySelector('#gz-bar-host .gz-drawer, .gz-drawer');
        if (gzDrawer && getComputedStyle(gzDrawer).display !== 'none') {
          if (typeof window.GZStatusBar?.setOpen === 'function') window.GZStatusBar.setOpen(false);
          else if (typeof window.GZStatusBar?.close === 'function') window.GZStatusBar.close();
          else gzDrawer.click();
          return true;
        }
      } catch (_) {}
      try {
        const re0WbPanel = document.getElementById('re0-worldbook-orb-root-panel');
        if (re0WbPanel && !re0WbPanel.hidden) {
          const closeBtn = re0WbPanel.querySelector('.re0-close, [data-action="close"]');
          if (closeBtn) closeBtn.click();
          else re0WbPanel.hidden = true;
          return true;
        }
      } catch (_) {}
      try {
        const re0Overlay = document.getElementById('re0-eidolon-overlay');
        if (re0Overlay && !re0Overlay.hidden) {
          document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
          return true;
        }
      } catch (_) {}
      try {
        for (const id of ['hyx-overlay', 'hyx-panel-host', 'hyo-overlay']) {
          const el = document.getElementById(id);
          if (!el || el.hidden) continue;
          const cs = getComputedStyle(el);
          if (cs.display === 'none' || cs.visibility === 'hidden' || cs.opacity === '0') continue;
          const closeBtn = el.querySelector('.hyx-close, .hyo-close, [data-close], [aria-label*="关闭"], [aria-label*="收起"]');
          if (closeBtn) { closeBtn.click(); return true; }
          document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
          return true;
        }
      } catch (_) {}
      // 火影忍者 (builtin_huoying / NR* 引擎)：按开局全屏层 -> 通灵传书 -> 排除渲染弹窗 -> 剧情窗口 -> 状态栏抽屉顺序响应返回键
      try {
        const nrOpenLayer = document.getElementById('nr-open-layer');
        if (nrOpenLayer && !nrOpenLayer.hidden && nrOpenLayer.childElementCount > 0 && getComputedStyle(nrOpenLayer).display !== 'none') {
          const closeBtn = nrOpenLayer.querySelector('.nro-x, [aria-label*="关闭建档"], [aria-label*="关闭存档"]');
          if (closeBtn) closeBtn.click();
          else {
            const dlg = nrOpenLayer.querySelector('.nro-cr, .nro-sv') || nrOpenLayer;
            dlg.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
            if (!nrOpenLayer.hidden) nrOpenLayer.hidden = true;
          }
          return true;
        }
      } catch (_) {}
      try {
        const nrlPanel = document.querySelector('.nrl-layer .nrl');
        if (nrlPanel && !nrlPanel.hidden && getComputedStyle(nrlPanel).display !== 'none') {
          nrlPanel.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
          return true;
        }
      } catch (_) {}
      try {
        const nrEx = document.getElementById('nr-ex');
        if (nrEx && (nrEx.open || nrEx.hasAttribute('open'))) {
          const cancelBtn = Array.from(nrEx.querySelectorAll('footer button[type="button"]')).find((b) => b.textContent?.trim() === '取消');
          if (cancelBtn) cancelBtn.click();
          else {
            try { nrEx.close(); } catch (_) {}
            nrEx.remove();
          }
          return true;
        }
      } catch (_) {}
      try {
        const nrwLayer = document.getElementById('nrw-layer');
        if (nrwLayer && !nrwLayer.hidden && getComputedStyle(nrwLayer).display !== 'none') {
          const closeBtn = nrwLayer.querySelector('#nrw-panel header button.x, [aria-label="关闭"]');
          if (closeBtn) closeBtn.click();
          else {
            const nrwPanel = document.getElementById('nrw-panel') || nrwLayer;
            nrwPanel.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
            if (!nrwLayer.hidden) nrwLayer.hidden = true;
          }
          return true;
        }
      } catch (_) {}
      try {
        const nrBar = document.querySelector('#nr-bar-host .nr-bar[data-open="1"], .nr-bar[data-open="1"]');
        if (nrBar && getComputedStyle(nrBar).display !== 'none') {
          nrBar.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
          return true;
        }
      } catch (_) {}
      // 进击的巨人 (builtin_jinji / AOT* 引擎)：按开局预览抽屉 -> 开局全屏层 -> 排除渲染弹窗 -> 剧情窗口 -> 状态栏面板顺序响应返回键
      try {
        const aotRoot = document.querySelector('.aoto-root');
        if (aotRoot && getComputedStyle(aotRoot).display !== 'none') {
          if (aotRoot.hasAttribute('data-drawer')) {
            const scrim = aotRoot.querySelector('.aoto-scrim');
            if (scrim) scrim.click();
            else aotRoot.removeAttribute('data-drawer');
            return true;
          }
          if (window.AOTOpening && typeof window.AOTOpening.close === 'function' && window.AOTOpening.isOpen?.()) {
            window.AOTOpening.close();
          } else {
            const closeBtn = aotRoot.querySelector('.aoto-top button[aria-label*="关闭"]');
            if (closeBtn) closeBtn.click();
            else aotRoot.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
          }
          return true;
        }
      } catch (_) {}
      try {
        const aotEx = document.getElementById('aot-ex');
        if (aotEx && (aotEx.open || aotEx.hasAttribute('open'))) {
          const cancelBtn = Array.from(aotEx.querySelectorAll('footer button[type="button"]')).find((b) => b.textContent?.trim() === '取消');
          if (cancelBtn) cancelBtn.click();
          else {
            try { aotEx.close(); } catch (_) {}
            aotEx.remove();
          }
          return true;
        }
      } catch (_) {}
      try {
        const aotwLayer = document.getElementById('aotw-layer');
        if (aotwLayer && !aotwLayer.hidden && getComputedStyle(aotwLayer).display !== 'none') {
          if (window.__AOT_WINDOW__ && typeof window.__AOT_WINDOW__.close === 'function') {
            window.__AOT_WINDOW__.close();
          } else {
            const closeBtn = aotwLayer.querySelector('#aotw-panel header button.x, [aria-label="关闭"]');
            if (closeBtn) closeBtn.click();
            else {
              const aotwPanel = document.getElementById('aotw-panel') || aotwLayer;
              aotwPanel.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
              if (!aotwLayer.hidden) aotwLayer.hidden = true;
            }
          }
          return true;
        }
      } catch (_) {}
      try {
        const aotBar = document.querySelector('#aot-bar-host #aot-root[data-open="true"], #aot-root[data-open="true"]');
        if (aotBar && getComputedStyle(aotBar).display !== 'none') {
          if (window.AOTStatusBar && typeof window.AOTStatusBar.close === 'function') {
            window.AOTStatusBar.close();
          } else {
            aotBar.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
          }
          return true;
        }
      } catch (_) {}
      // 一人之下 (builtin_yiren / YR* 引擎)：按开局确认/存档/全屏层 -> 异人通讯 -> 排除渲染弹窗 -> 剧情窗口 -> 展开态状态栏顺序响应返回键
      try {
        const yrAsk = document.querySelector('.yro-ask, .yro-sv');
        if (yrAsk && getComputedStyle(yrAsk).display !== 'none') {
          const closeBtn = yrAsk.querySelector('[data-close], [aria-label*="关闭"], .yro-x');
          if (closeBtn) closeBtn.click();
          else yrAsk.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
          return true;
        }
        const yrOpen = document.querySelector('.yro-root');
        if (yrOpen && getComputedStyle(yrOpen).display !== 'none') {
          if (window.YROpening && typeof window.YROpening.close === 'function' && window.YROpening.isOpen?.()) {
            window.YROpening.close();
          } else {
            const closeBtn = yrOpen.querySelector('.yro-top button[aria-label*="关闭"], [data-close], .yro-x');
            if (closeBtn) closeBtn.click();
            else yrOpen.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
          }
          return true;
        }
      } catch (_) {}
      try {
        const yrphHost = document.getElementById('yrph-host');
        const yrphRoot = yrphHost?.shadowRoot;
        const yrphStatsOpen = Boolean(window.YRPhone?.stats?.()?.open || window.__YR_PHONE__?.stats?.()?.open);
        const yrphOpenEl = yrphRoot?.querySelector('.yrp-wrap[data-open="1"], .yrp-wrap[data-open="true"], .yrp-stage:not([hidden])')
          || document.querySelector('.yrp-wrap[data-open="1"], .yrp-wrap[data-open="true"], .yrp-stage:not([hidden])');
        const yrphDomOpen = Boolean(yrphOpenEl && getComputedStyle(yrphOpenEl).display !== 'none');
        if (yrphStatsOpen || yrphDomOpen) {
          if (typeof window.__YR_PHONE__?.close === 'function') window.__YR_PHONE__.close();
          else if (typeof window.YRPhone?.close === 'function') window.YRPhone.close();
          else {
            const yrphClose = yrphOpenEl?.querySelector?.('.yrp-close') || yrphRoot?.querySelector?.('.yrp-close');
            if (yrphClose) yrphClose.click();
          }
          return true;
        }
      } catch (_) {}
      try {
        const yrEx = document.getElementById('yr-ex');
        if (yrEx && (yrEx.open || yrEx.hasAttribute('open'))) {
          const cancelBtn = Array.from(yrEx.querySelectorAll('footer button[type="button"]')).find((b) => b.textContent?.trim() === '取消');
          if (cancelBtn) cancelBtn.click();
          else {
            try { yrEx.close(); } catch (_) {}
            yrEx.remove();
          }
          return true;
        }
      } catch (_) {}
      try {
        const yrwLayer = document.getElementById('yrw-layer');
        const yrwPanel = document.getElementById('yrw-panel');
        const yrwLayerVisible = Boolean(yrwLayer && !yrwLayer.hidden && getComputedStyle(yrwLayer).display !== 'none');
        const yrwPanelVisible = Boolean(yrwPanel && !yrwPanel.hidden && getComputedStyle(yrwPanel).display !== 'none');
        if (yrwLayerVisible || yrwPanelVisible) {
          const activeContainer = yrwPanelVisible ? yrwPanel : yrwLayer;
          const closeBtn = activeContainer.querySelector('#yrw-panel header button.x, header button.x, [aria-label="关闭"]')
            || (yrwLayerVisible && yrwLayer !== activeContainer ? yrwLayer.querySelector('#yrw-panel header button.x, [aria-label="关闭"]') : null);
          if (closeBtn) closeBtn.click();
          else {
            activeContainer.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
            if (yrwPanelVisible && !yrwPanel.hidden) yrwPanel.hidden = true;
            if (yrwLayerVisible && !yrwLayer.hidden) yrwLayer.hidden = true;
          }
          return true;
        }
      } catch (_) {}
      try {
        const yrBar = document.querySelector('#yr-bar-host #yr-root[data-open="true"], #yr-root[data-open="true"]');
        if (yrBar && getComputedStyle(yrBar).display !== 'none') {
          const closeBtn = yrBar.querySelector('.yr-close');
          if (closeBtn) closeBtn.click();
          else yrBar.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
          return true;
        }
      } catch (_) {}
      // 鬼灭之刃 (builtin_guimie / KM* 引擎)：按全屏开局层 -> 传书 -> 排除渲染弹窗 -> 剧情窗口 -> 展开态状态栏顺序响应返回键
      try {
        const kmOv = document.querySelector('.kmo-ov');
        const kmOpenActive = Boolean(window.KMOpening?.isOpen?.()) || Boolean(kmOv && getComputedStyle(kmOv).display !== 'none');
        if (kmOpenActive) {
          if (typeof window.KMOpening?.close === 'function') {
            window.KMOpening.close();
          } else if (kmOv) {
            const closeBtn = kmOv.querySelector('[data-close], [aria-label*="关闭"], .kmo-x');
            if (closeBtn) closeBtn.click();
            else kmOv.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
          }
          return true;
        }
      } catch (_) {}
      try {
        const kmLetterHost = document.getElementById('kmletter-host');
        const kmLetterOpen = kmLetterHost?.shadowRoot?.querySelector?.('.kl-wrap[data-open="1"], .kl-wrap[data-open="true"]');
        if (kmLetterOpen && getComputedStyle(kmLetterOpen).display !== 'none') {
          if (typeof window.__KM_LETTERS__?.close === 'function') {
            window.__KM_LETTERS__.close();
          } else {
            const closeBtn = kmLetterOpen.querySelector('.kl-close, [aria-label*="关闭"]');
            if (closeBtn) closeBtn.click();
          }
          return true;
        }
      } catch (_) {}
      try {
        const kmEx = document.querySelector('dialog#km-ex[open]');
        if (kmEx) {
          try { kmEx.close(); } catch (_) { kmEx.removeAttribute('open'); }
          return true;
        }
      } catch (_) {}
      try {
        const kmwLayer = document.querySelector('#kmw-layer:not([hidden])');
        const kmwPanel = document.querySelector('#kmw-panel:not([hidden])');
        if ((kmwLayer && getComputedStyle(kmwLayer).display !== 'none') || (kmwPanel && getComputedStyle(kmwPanel).display !== 'none')) {
          const closeBtn = (kmwPanel || kmwLayer).querySelector('.x, [aria-label="关闭"]');
          if (closeBtn) closeBtn.click();
          else {
            if (kmwPanel) kmwPanel.hidden = true;
            if (kmwLayer) kmwLayer.hidden = true;
          }
          return true;
        }
      } catch (_) {}
      try {
        const kmBar = document.querySelector('#km-bar-host #km-root[data-open="1"], #km-root[data-open="1"]');
        if (kmBar && getComputedStyle(kmBar).display !== 'none') {
          if (typeof window.KMStatusBar?.close === 'function') {
            window.KMStatusBar.close();
          } else {
            const closeBtn = kmBar.querySelector('.km-close, [aria-label*="收起"], [aria-label*="关闭"]');
            if (closeBtn) closeBtn.click();
            else kmBar.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
          }
          return true;
        }
      } catch (_) {}
      const extDialogs = Array.from(document.querySelectorAll('#dialogue_popup:not(.dl-hidden), .popup_overlay:not(.dl-hidden)'));
      if (extDialogs.length > 0) {
        const topDlg = extDialogs[extDialogs.length - 1];
        const closeBtn = topDlg.querySelector('[data-close], .popup-button-cancel, .popup-button-close');
        if (closeBtn) closeBtn.click();
        else topDlg.classList.add('dl-hidden');
        return true;
      }
      return false;
    },
  });

  await bus.emit(TAVERN_EVENTS.APP_READY);
  await bus.emit(TAVERN_EVENTS.CHAT_CHANGED, runtime.chatId);
  chatRenderer.scrollToLatestFloor();
}

bootstrap().catch((err) => {
  console.error('[DouluoApp] Bootstrap failed:', err);
  const badge = document.getElementById('dl-mem-badge');
  if (badge) badge.textContent = `启动失败：${err.message}`;
});
