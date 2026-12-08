/**
 * 柏宝书 (ST-BaiBai-Book v1.3.5+) 宿主兼容与移动端适配层
 * 负责：
 * 1. Android 物理返回键按 3 级 Shadow DOM 视觉层级关闭最顶层柏宝书浮层（closeTopBaibaiLayer）
 *    ① 最顶层弹窗 .bbs-modal-mask-top
 *    ② 普通子弹窗 .bbs-modal-mask（排除 .bbs-modal-mask-top）
 *    ③ 主面板 .bbs-overlay
 * 2. Shadow DOM 样式兜底注入（ensureBaibaiShadowStyles / initBaibaiAppCompat）：
 *    当 Service Worker 未接管或 <link> 路径受阻时，直接从 ExtensionEngine 内存/IDB 取出 dist/index.css
 *    注入 #bbs-app-host 与各楼层 .bbs-fp-host 的 shadowRoot，防止楼层折叠抽屉无样式展开占据正文。
 */

function getOwnerWindow(el, doc) {
  return el?.ownerDocument?.defaultView
    || doc?.defaultView
    || (typeof window !== 'undefined' ? window : null);
}

function isElementVisible(el, doc) {
  if (!el) return false;
  if (el.isConnected === false) return false;
  if (el.hidden) return false;
  if (
    el.style?.display === 'none'
    || el.style?.visibility === 'hidden'
    || el.style?.opacity === '0'
  ) {
    return false;
  }
  const win = getOwnerWindow(el, doc);
  const getCS = win?.getComputedStyle || (typeof getComputedStyle === 'function' ? getComputedStyle : null);
  if (typeof getCS === 'function') {
    try {
      const cs = getCS(el);
      if (cs && (cs.display === 'none' || cs.visibility === 'hidden' || cs.opacity === '0')) {
        return false;
      }
    } catch (_) {}
  }
  return true;
}

function findTopVisible(root, selector, doc, predicate = null) {
  if (!root || typeof root.querySelectorAll !== 'function') return null;
  const list = Array.from(root.querySelectorAll(selector));
  for (let i = list.length - 1; i >= 0; i--) {
    const el = list[i];
    if (predicate && !predicate(el)) continue;
    if (isElementVisible(el, doc)) return el;
  }
  return null;
}

function findVisibleButton(container, selectors, doc, matchCancelText = false) {
  if (!container || typeof container.querySelectorAll !== 'function') return null;
  for (const sel of selectors) {
    const candidates = Array.from(container.querySelectorAll(sel));
    for (let i = candidates.length - 1; i >= 0; i--) {
      const btn = candidates[i];
      if (btn && typeof btn.click === 'function' && isElementVisible(btn, doc)) {
        return btn;
      }
    }
  }
  if (matchCancelText) {
    const buttons = Array.from(container.querySelectorAll('button, [role="button"]'));
    for (let i = buttons.length - 1; i >= 0; i--) {
      const btn = buttons[i];
      if (!btn || typeof btn.click !== 'function' || !isElementVisible(btn, doc)) continue;
      const text = String(btn.textContent || '').replace(/\s+/g, '').trim();
      if (text === '取消' || text === '关闭' || text === '×' || text === '✕') {
        return btn;
      }
    }
  }
  return null;
}

function dispatchMouseDownSelf(el, doc) {
  if (!el || typeof el.dispatchEvent !== 'function') return false;
  const win = getOwnerWindow(el, doc);
  const MouseEv = win?.MouseEvent || (typeof MouseEvent === 'function' ? MouseEvent : null);
  const BaseEv = win?.Event || (typeof Event === 'function' ? Event : null);
  try {
    const ev = MouseEv
      ? new MouseEv('mousedown', { bubbles: true, cancelable: true, composed: true })
      : (BaseEv ? new BaseEv('mousedown', { bubbles: true, cancelable: true, composed: true }) : null);
    if (!ev) return false;
    el.dispatchEvent(ev);
    return true;
  } catch (_) {
    return false;
  }
}

function dispatchEscapeKey(el, doc) {
  if (!el || typeof el.dispatchEvent !== 'function') return false;
  const win = getOwnerWindow(el, doc);
  const KeyEv = win?.KeyboardEvent || (typeof KeyboardEvent === 'function' ? KeyboardEvent : null);
  const BaseEv = win?.Event || (typeof Event === 'function' ? Event : null);
  try {
    const ev = KeyEv
      ? new KeyEv('keydown', {
        key: 'Escape',
        code: 'Escape',
        keyCode: 27,
        which: 27,
        bubbles: true,
        cancelable: true,
        composed: true,
      })
      : (BaseEv ? new BaseEv('keydown', { bubbles: true, cancelable: true, composed: true }) : null);
    if (!ev) return false;
    el.dispatchEvent(ev);
    return true;
  } catch (_) {
    return false;
  }
}

function closeModalMask(mask, doc) {
  const closeBtn = findVisibleButton(
    mask,
    [
      '.bbs-icon-btn[title="关闭"]',
      '.bbs-icon-btn[aria-label="关闭"]',
      '.bbs-modal-close',
      '.bbs-btn-cancel',
      '.bbs-close-btn',
      '[data-close]',
    ],
    doc,
    true
  );
  if (closeBtn) {
    closeBtn.click();
    return true;
  }
  if (dispatchMouseDownSelf(mask, doc)) {
    return true;
  }
  dispatchEscapeKey(mask, doc);
  return true;
}

/**
 * 按 3 级 Shadow DOM 视觉层级从高到低关闭最顶层可见的柏宝书浮层。
 * 每次调用仅关闭最顶层一层并返回 true；无可见浮层时返回 false。
 */
export function closeTopBaibaiLayer(doc = typeof document !== 'undefined' ? document : null) {
  const rootDoc = doc || (typeof document !== 'undefined' ? document : null);
  if (!rootDoc || typeof rootDoc.getElementById !== 'function') return false;

  const host = rootDoc.getElementById('bbs-app-host');
  const sr = host?.shadowRoot;
  if (!sr) return false;

  // 1) 最顶层弹窗 .bbs-modal-mask-top
  const topModal = findTopVisible(sr, '.bbs-modal-mask-top', rootDoc);
  if (topModal) {
    return closeModalMask(topModal, rootDoc);
  }

  // 2) 普通子弹窗 .bbs-modal-mask（排除 .bbs-modal-mask-top）
  const subModal = findTopVisible(
    sr,
    '.bbs-modal-mask',
    rootDoc,
    (el) => !el.classList?.contains?.('bbs-modal-mask-top')
  );
  if (subModal) {
    return closeModalMask(subModal, rootDoc);
  }

  // 3) 主面板 .bbs-overlay
  const overlay = findTopVisible(sr, '.bbs-overlay', rootDoc);
  if (overlay) {
    const closeBtn = findVisibleButton(
      overlay,
      [
        '.bbs-head .bbs-icon-btn[title="关闭"]',
        '.bbs-head .bbs-icon-btn[aria-label="关闭"]',
        '.bbs-head .bbs-close-btn',
        '.bbs-icon-btn[title="关闭"]',
        '.bbs-close-btn',
        '[data-close]',
      ],
      rootDoc,
      false
    );
    if (closeBtn) {
      closeBtn.click();
      return true;
    }
    dispatchEscapeKey(overlay, rootDoc);
    return true;
  }

  return false;
}

const BAIBAI_EXT_CANDIDATES = ['ST-BaiBai-Book', 'st-baibai-book'];
const BAIBAI_CSS_PATHS = ['dist/index.css', 'index.css'];
const FALLBACK_STYLE_ATTR = 'data-dl-bbs-css-fallback';
const BAIBAI_SHEET_MARK = '__dlBaibaiShadowCssSheet';

let cachedBaibaiCssText = '';
let cachedBaibaiSheet = null;
let pendingCssRead = null;
let observedFallbackShadows = new WeakSet();
let boundErrorLinks = new WeakSet();

function decodeFileDataToText(data) {
  if (typeof data === 'string') return data;
  if (!data) return '';
  try {
    const bytes = data instanceof Uint8Array
      ? data
      : (data instanceof ArrayBuffer ? new Uint8Array(data) : (ArrayBuffer.isView(data) ? new Uint8Array(data.buffer, data.byteOffset, data.byteLength) : null));
    if (!bytes) return '';
    return new TextDecoder('utf-8').decode(bytes);
  } catch (_) {
    return '';
  }
}

function getExtEngine(doc) {
  const win = getOwnerWindow(null, doc);
  return win?.__dlExtEngine || globalThis.__dlExtEngine || null;
}

function getHostShadowRoot(el, doc) {
  if (!el || typeof el !== 'object') return null;
  if (el.shadowRoot) return el.shadowRoot;
  const win = getOwnerWindow(el, doc);
  const getter = win?.__dlGetShadowRoot || globalThis.__dlGetShadowRoot;
  if (typeof getter === 'function') {
    try {
      return getter(el) || null;
    } catch (_) {}
  }
  return null;
}

function isBaibaiHostElement(el) {
  if (!el || typeof el !== 'object') return false;
  if (el.id === 'bbs-app-host') return true;
  if (el.classList?.contains?.('bbs-fp-host')) return true;
  if (typeof el.className === 'string' && /\bbbs-fp-host\b/.test(el.className)) return true;
  return false;
}

function hasBaibaiCssSignature(cssText) {
  const s = String(cssText || '');
  return s.includes('.bbs-fp-') || s.includes('.bbs-overlay') || s.includes('.bbs-modal-mask');
}

function isBaibaiExtensionRecord(rec) {
  if (!rec || typeof rec !== 'object') return false;
  const id = String(rec.id || '');
  const displayName = String(rec.manifest?.display_name || '');
  const sourceUrl = String(rec.sourceUrl || '');
  const homePage = String(rec.manifest?.homePage || '');
  if (/baibai/i.test(id)) return true;
  if (displayName.includes('柏宝书') || /baibai/i.test(displayName)) return true;
  if (/st-baibai-book|baibai-book/i.test(sourceUrl) || /st-baibai-book|baibai-book/i.test(homePage)) return true;
  const files = rec.files;
  if (files && typeof files === 'object') {
    for (const [k, v] of Object.entries(files)) {
      if (!/\.css$/i.test(k) || !v?.data) continue;
      const text = decodeFileDataToText(v.data);
      if (hasBaibaiCssSignature(text)) return true;
    }
  }
  return false;
}

function findBaibaiExtensionRecord(eng) {
  if (!eng || !(eng.extensions instanceof Map)) return null;
  for (const extId of BAIBAI_EXT_CANDIDATES) {
    const direct = eng.extensions.get(extId);
    if (direct) return direct;
  }
  for (const rec of eng.extensions.values()) {
    if (isBaibaiExtensionRecord(rec)) return rec;
  }
  return null;
}

function extractCssFromRecord(rec) {
  const files = rec?.files;
  if (!files || typeof files !== 'object') return '';
  const manifestCss = rec?.manifest?.css
    ? String(rec.manifest.css).split(/[?#]/)[0].replace(/^\.?\/+/, '')
    : '';
  const preferredPaths = ['dist/index.css', manifestCss, 'index.css'].filter(Boolean);
  const fileKeys = Object.keys(files);
  for (const target of preferredPaths) {
    const lowerTarget = target.toLowerCase();
    const matchedKey = files[target]
      ? target
      : fileKeys.find((k) => k.toLowerCase() === lowerTarget);
    if (matchedKey && files[matchedKey]?.data) {
      const text = decodeFileDataToText(files[matchedKey].data);
      if (text) return text;
    }
  }
  for (const k of fileKeys) {
    if (!/\.css$/i.test(k) || !files[k]?.data) continue;
    const text = decodeFileDataToText(files[k].data);
    if (text && hasBaibaiCssSignature(text)) return text;
  }
  return '';
}

function readBaibaiCssFromDocument(doc) {
  if (!doc) return '';
  try {
    const headStyles = typeof doc.head?.querySelectorAll === 'function'
      ? Array.from(doc.head.querySelectorAll('style[data-dl-ext], style[id^="dl-ext-css-"]'))
      : [];
    for (const st of headStyles) {
      const extAttr = String(st.getAttribute?.('data-dl-ext') || st.id || '');
      const text = String(st.textContent || '');
      if (text && (/baibai/i.test(extAttr) || hasBaibaiCssSignature(text))) {
        return text;
      }
    }
  } catch (_) {}
  try {
    const mainHost = typeof doc.getElementById === 'function' ? doc.getElementById('bbs-app-host') : null;
    const mainSr = getHostShadowRoot(mainHost, doc);
    if (mainSr) {
      const styles = typeof mainSr.querySelectorAll === 'function' ? Array.from(mainSr.querySelectorAll('style')) : [];
      for (const st of styles) {
        const text = String(st.textContent || '');
        if (text && hasBaibaiCssSignature(text)) return text;
      }
    }
  } catch (_) {}
  return '';
}

function readBaibaiCssSync(doc) {
  if (cachedBaibaiCssText) return cachedBaibaiCssText;
  const eng = getExtEngine(doc);
  if (eng && typeof eng.getVirtualFileRecord === 'function') {
    for (const extId of BAIBAI_EXT_CANDIDATES) {
      for (const rel of BAIBAI_CSS_PATHS) {
        try {
          const hit = eng.getVirtualFileRecord(extId, rel);
          if (hit?.data) {
            const text = decodeFileDataToText(hit.data);
            if (text) {
              cachedBaibaiCssText = text;
              return text;
            }
          }
        } catch (_) {}
      }
    }
  }
  const matchedRec = findBaibaiExtensionRecord(eng);
  if (matchedRec) {
    const text = extractCssFromRecord(matchedRec);
    if (text) {
      cachedBaibaiCssText = text;
      return text;
    }
  }
  const docCss = readBaibaiCssFromDocument(doc);
  if (docCss) {
    cachedBaibaiCssText = docCss;
    return docCss;
  }
  return '';
}

async function readBaibaiCssAsync(doc) {
  const syncHit = readBaibaiCssSync(doc);
  if (syncHit) return syncHit;
  if (pendingCssRead) return pendingCssRead;
  const eng = getExtEngine(doc);
  pendingCssRead = (async () => {
    if (eng && typeof eng.readExtensionFile === 'function') {
      for (const extId of BAIBAI_EXT_CANDIDATES) {
        for (const rel of BAIBAI_CSS_PATHS) {
          try {
            const hit = await eng.readExtensionFile(extId, rel);
            if (hit?.bytes) {
              const text = decodeFileDataToText(hit.bytes);
              if (text) {
                cachedBaibaiCssText = text;
                return text;
              }
            }
          } catch (_) {}
        }
      }
    }
    const matchedRec = findBaibaiExtensionRecord(eng);
    if (matchedRec) {
      const localText = extractCssFromRecord(matchedRec);
      if (localText) {
        cachedBaibaiCssText = localText;
        return localText;
      }
      if (typeof eng?.ensureExtensionAsset === 'function') {
        try {
          const healed = await eng.ensureExtensionAsset(matchedRec.id, 'dist/index.css');
          const text = decodeFileDataToText(healed?.bytes || healed?.data) || extractCssFromRecord(matchedRec);
          if (text) {
            cachedBaibaiCssText = text;
            return text;
          }
        } catch (_) {}
      }
    } else if (typeof eng?.ensureExtensionAsset === 'function') {
      for (const extId of BAIBAI_EXT_CANDIDATES) {
        try {
          const healed = await eng.ensureExtensionAsset(extId, 'dist/index.css');
          const text = decodeFileDataToText(healed?.bytes || healed?.data);
          if (text) {
            cachedBaibaiCssText = text;
            return text;
          }
        } catch (_) {}
      }
    }
    const docCss = readBaibaiCssFromDocument(doc);
    if (docCss) {
      cachedBaibaiCssText = docCss;
      return docCss;
    }
    return '';
  })().finally(() => {
    pendingCssRead = null;
  });
  return pendingCssRead;
}

function getSharedBaibaiSheet(cssText, doc) {
  if (!cssText) return null;
  if (cachedBaibaiSheet && cachedBaibaiCssText === cssText) return cachedBaibaiSheet;
  const win = getOwnerWindow(null, doc);
  const SheetCtor = win?.CSSStyleSheet || (typeof CSSStyleSheet === 'function' ? CSSStyleSheet : null);
  if (!SheetCtor) return null;
  try {
    const sheet = new SheetCtor();
    if (typeof sheet.replaceSync === 'function') {
      sheet.replaceSync(cssText);
      try { sheet[BAIBAI_SHEET_MARK] = true; } catch (_) {}
      cachedBaibaiSheet = sheet;
      return sheet;
    }
  } catch (_) {}
  return null;
}

function bindBaibaiLinkErrorRecovery(sr, doc) {
  if (!sr || typeof sr.querySelectorAll !== 'function') return;
  try {
    const links = Array.from(sr.querySelectorAll('link[rel="stylesheet"], link'));
    for (const link of links) {
      if (!link || typeof link !== 'object' || boundErrorLinks.has(link)) continue;
      const href = String(link.getAttribute?.('href') || link.href || '');
      if (!/st-baibai-book|baibai-book|dist\/index\.css/i.test(href)) continue;
      boundErrorLinks.add(link);
      if (typeof link.addEventListener === 'function') {
        link.addEventListener('error', () => {
          ensureBaibaiShadowStyles(doc, [sr]);
        }, { once: true });
      }
    }
  } catch (_) {}
}

function insertFallbackStyleAtHead(sr, cssText, doc) {
  if (!sr || !cssText || !doc || typeof doc.createElement !== 'function') return false;
  if (typeof sr.querySelector === 'function' && sr.querySelector(`style[${FALLBACK_STYLE_ATTR}="1"]`)) {
    return false;
  }
  const styleEl = doc.createElement('style');
  styleEl.setAttribute(FALLBACK_STYLE_ATTR, '1');
  styleEl.textContent = cssText;
  if (typeof sr.prepend === 'function') {
    sr.prepend(styleEl);
    return true;
  }
  if (sr.firstChild && typeof sr.insertBefore === 'function') {
    sr.insertBefore(styleEl, sr.firstChild);
    return true;
  }
  if (typeof sr.appendChild === 'function') {
    sr.appendChild(styleEl);
    return true;
  }
  return false;
}

function guardFallbackShadowStyle(sr, doc) {
  if (!sr || typeof sr !== 'object' || observedFallbackShadows.has(sr)) return;
  const win = getOwnerWindow(null, doc);
  const MO = win?.MutationObserver || (typeof MutationObserver === 'function' ? MutationObserver : null);
  if (typeof MO !== 'function') return;
  observedFallbackShadows.add(sr);
  try {
    const mo = new MO(() => {
      if (typeof sr.querySelector === 'function' && !sr.querySelector(`style[${FALLBACK_STYLE_ATTR}="1"]`)) {
        const css = cachedBaibaiCssText || readBaibaiCssSync(doc);
        if (css) insertFallbackStyleAtHead(sr, css, doc);
      }
    });
    mo.observe(sr, { childList: true });
  } catch (_) {}
}

function injectCssIntoShadowRoot(sr, cssText, doc) {
  if (!sr) return false;
  bindBaibaiLinkErrorRecovery(sr, doc);
  if (!cssText) return false;
  const hasAdopted = Boolean(sr.adoptedStyleSheets && (Array.isArray(sr.adoptedStyleSheets) || typeof sr.adoptedStyleSheets.length === 'number'));
  const sheet = hasAdopted ? getSharedBaibaiSheet(cssText, doc) : null;
  if (hasAdopted && sheet) {
    const existing = Array.from(sr.adoptedStyleSheets);
    if (existing.some((s) => s === sheet || Boolean(s?.[BAIBAI_SHEET_MARK]))) {
      return false;
    }
    try {
      sr.adoptedStyleSheets = [sheet, ...existing];
      return true;
    } catch (_) {}
  }
  if (typeof sr.querySelector === 'function' && sr.querySelector(`style[${FALLBACK_STYLE_ATTR}="1"]`)) {
    guardFallbackShadowStyle(sr, doc);
    return false;
  }
  if (insertFallbackStyleAtHead(sr, cssText, doc)) {
    guardFallbackShadowStyle(sr, doc);
    return true;
  }
  return false;
}

/**
 * 为柏宝书主面板 (#bbs-app-host) 与楼层界面 (.bbs-fp-host) 的 Shadow DOM 兜底注入 dist/index.css。
 * 返回本次实际补注样式的 ShadowRoot 数量。
 */
export function ensureBaibaiShadowStyles(doc = typeof document !== 'undefined' ? document : null, extraRoots = null) {
  const rootDoc = doc || (typeof document !== 'undefined' ? document : null);
  if (!rootDoc) return 0;

  const shadowRoots = [];
  const pushRoot = (sr) => {
    if (sr && !shadowRoots.includes(sr)) shadowRoots.push(sr);
  };
  if (Array.isArray(extraRoots)) {
    for (const item of extraRoots) {
      if (!item) continue;
      if (item.shadowRoot || typeof item.tagName === 'string') {
        pushRoot(getHostShadowRoot(item, rootDoc));
      } else {
        pushRoot(item);
      }
    }
  }
  const mainHost = typeof rootDoc.getElementById === 'function' ? rootDoc.getElementById('bbs-app-host') : null;
  pushRoot(getHostShadowRoot(mainHost, rootDoc));
  if (typeof rootDoc.querySelectorAll === 'function') {
    for (const el of rootDoc.querySelectorAll('.bbs-fp-host')) {
      pushRoot(getHostShadowRoot(el, rootDoc));
    }
  }
  if (shadowRoots.length === 0) return 0;

  for (const sr of shadowRoots) {
    bindBaibaiLinkErrorRecovery(sr, rootDoc);
  }

  const cssText = readBaibaiCssSync(rootDoc);
  if (!cssText) {
    readBaibaiCssAsync(rootDoc).then((loaded) => {
      if (loaded) ensureBaibaiShadowStyles(rootDoc, shadowRoots);
    }).catch(() => {});
    return 0;
  }

  let injected = 0;
  for (const sr of shadowRoots) {
    if (injectCssIntoShadowRoot(sr, cssText, rootDoc)) {
      injected += 1;
    }
  }
  return injected;
}

export function resetBaibaiStyleCacheForTest() {
  cachedBaibaiCssText = '';
  cachedBaibaiSheet = null;
  pendingCssRead = null;
  observedFallbackShadows = new WeakSet();
  boundErrorLinks = new WeakSet();
}

export function initBaibaiAppCompat(doc = typeof document !== 'undefined' ? document : null) {
  const rootDoc = doc || (typeof document !== 'undefined' ? document : null);
  if (!rootDoc) return () => {};
  const win = getOwnerWindow(null, rootDoc);
  if (win) {
    win.__dlEnsureBaibaiShadowStyles = (extraRoots) => ensureBaibaiShadowStyles(rootDoc, extraRoots);
  }

  let timer = null;
  const scheduleEnsure = (extraRoots = null) => {
    if (extraRoots) {
      ensureBaibaiShadowStyles(rootDoc, extraRoots);
    }
    if (timer) return;
    timer = setTimeout(() => {
      timer = null;
      ensureBaibaiShadowStyles(rootDoc);
    }, 80);
  };

  let unregisterShadowHook = null;
  if (win) {
    const onShadowAttached = (hostEl, sr, hookDoc) => {
      if (isBaibaiHostElement(hostEl)) {
        ensureBaibaiShadowStyles(hookDoc || rootDoc, [sr]);
      }
    };
    if (typeof win.__dlRegisterShadowHook === 'function') {
      unregisterShadowHook = win.__dlRegisterShadowHook(onShadowAttached);
    } else {
      if (!Array.isArray(win.__dlShadowAttachedHooks)) {
        win.__dlShadowAttachedHooks = [];
      }
      if (!win.__dlShadowAttachedHooks.includes(onShadowAttached)) {
        win.__dlShadowAttachedHooks.push(onShadowAttached);
      }
      unregisterShadowHook = () => {
        const idx = win.__dlShadowAttachedHooks?.indexOf?.(onShadowAttached) ?? -1;
        if (idx >= 0) win.__dlShadowAttachedHooks.splice(idx, 1);
      };
    }
  }

  const onSwMessage = (ev) => {
    if (ev?.data?.type === 'dl_ext_404') {
      const hint = `${ev.data.extId || ''}/${ev.data.relPath || ''}`;
      if (/baibai|dist\/index\.css/i.test(hint)) {
        if (!cachedBaibaiCssText) pendingCssRead = null;
        scheduleEnsure();
      }
    }
  };
  const swContainer = win?.navigator?.serviceWorker || (typeof navigator !== 'undefined' ? navigator.serviceWorker : null);
  if (swContainer && typeof swContainer.addEventListener === 'function') {
    swContainer.addEventListener('message', onSwMessage);
  }

  const onExtLoaded = (ev) => {
    const id = String(ev?.detail?.id || '');
    const name = String(ev?.detail?.displayName || '');
    if (!id || /baibai/i.test(id) || name.includes('柏宝书') || /baibai/i.test(name)) {
      scheduleEnsure();
    }
  };
  if (win && typeof win.addEventListener === 'function') {
    win.addEventListener('dl_extension_loaded', onExtLoaded);
  }

  ensureBaibaiShadowStyles(rootDoc);

  const observers = [];
  const MO = win?.MutationObserver || (typeof MutationObserver === 'function' ? MutationObserver : null);
  if (MO) {
    const chatEl = typeof rootDoc.getElementById === 'function' ? rootDoc.getElementById('chat') : null;
    if (chatEl) {
      const chatObs = new MO((records) => {
        for (const rec of records) {
          if (rec.type === 'attributes') {
            if (isBaibaiHostElement(rec.target)) {
              scheduleEnsure();
              return;
            }
            continue;
          }
          for (const node of rec.addedNodes || []) {
            if (isBaibaiHostElement(node) || node?.querySelector?.('.bbs-fp-host')) {
              scheduleEnsure();
              return;
            }
          }
        }
      });
      chatObs.observe(chatEl, { childList: true, subtree: true, attributes: true, attributeFilter: ['class'] });
      observers.push(chatObs);
    }
    if (rootDoc.body) {
      const bodyObs = new MO((records) => {
        for (const rec of records) {
          if (rec.type === 'attributes') {
            if (isBaibaiHostElement(rec.target)) {
              scheduleEnsure();
              return;
            }
            continue;
          }
          for (const node of rec.addedNodes || []) {
            if (
              isBaibaiHostElement(node)
              || (!chatEl && node?.querySelector?.('.bbs-fp-host'))
              || node?.querySelector?.('#bbs-app-host')
            ) {
              scheduleEnsure();
              return;
            }
          }
        }
      });
      bodyObs.observe(rootDoc.body, { childList: true, subtree: true, attributes: true, attributeFilter: ['class', 'id'] });
      observers.push(bodyObs);
    }
  }

  return () => {
    if (timer) {
      clearTimeout(timer);
      timer = null;
    }
    if (typeof unregisterShadowHook === 'function') {
      try { unregisterShadowHook(); } catch (_) {}
      unregisterShadowHook = null;
    }
    if (swContainer && typeof swContainer.removeEventListener === 'function') {
      try { swContainer.removeEventListener('message', onSwMessage); } catch (_) {}
    }
    if (win && typeof win.removeEventListener === 'function') {
      try { win.removeEventListener('dl_extension_loaded', onExtLoaded); } catch (_) {}
    }
    for (const obs of observers) {
      try { obs.disconnect(); } catch (_) {}
    }
  };
}
