/**
 * 跨端宿主平台适配层 (Platform Adapter)
 * 统一收口 Android 原生壳 (DouluoAndroid) 与纯网页 (Web / PWA) 环境差异：
 * - 宿主检测、文件导出（含 Android Blob/DataURL 防竞态拦截）、切后台刷盘、返回键处理
 * - 生成态原生保活/悬浮球表情差分通知、权限与保活状态查询
 * - 原生 OTA 热更新与外部链接跳转
 * - 预留网页端自定义 CORS 代理地址配置
 */

const WEB_CORS_PROXY_KEY = 'dl_web_cors_proxy_url';
const MAX_CACHED_BLOBS = 30;
const MAX_CACHED_BLOB_BYTES = 25 * 1024 * 1024;

export function getNativeBridge() {
  return typeof window !== 'undefined' ? (window.DouluoAndroid || null) : null;
}

export function isNativeAndroid() {
  return Boolean(getNativeBridge());
}

export function getPlatformName() {
  return isNativeAndroid() ? 'android' : 'web';
}

export function shouldBypassServerUploadFallback() {
  return isNativeAndroid();
}

export function setGenerationState(state) {
  try {
    getNativeBridge()?.setGenerationState?.(state);
  } catch (err) {
    console.warn('[Platform] setGenerationState failed:', err);
  }
}

export function openExternalUrl(url) {
  const target = String(url || '').trim();
  if (!target) return false;
  const bridge = getNativeBridge();
  if (bridge && typeof bridge.openExternalUrl === 'function') {
    bridge.openExternalUrl(target);
    return true;
  }
  if (typeof window !== 'undefined' && typeof window.open === 'function') {
    window.open(target, '_blank', 'noopener,noreferrer');
    return true;
  }
  return false;
}

export function saveFile(filename, mime = 'application/octet-stream', base64Data = '') {
  const bridge = getNativeBridge();
  if (bridge && typeof bridge.saveFile === 'function') {
    bridge.saveFile(String(filename || 'download.bin'), String(mime || 'application/octet-stream'), String(base64Data || ''));
    return true;
  }
  if (typeof document !== 'undefined') {
    const a = document.createElement('a');
    a.href = `data:${mime || 'application/octet-stream'};base64,${base64Data || ''}`;
    a.download = String(filename || 'download.bin');
    document.body.appendChild(a);
    a.click();
    a.remove();
    return true;
  }
  return false;
}

// --- 保活与权限（仅 Android 壳生效）---

export function supportsKeepAlive() {
  return typeof getNativeBridge()?.getKeepAliveStatus === 'function';
}

export function getKeepAliveStatus() {
  const defaults = {
    keepAliveEnabled: true,
    floatingEnabled: true,
    hasOverlayPermission: false,
    hasNotificationPermission: true,
  };
  const bridge = getNativeBridge();
  if (!bridge || typeof bridge.getKeepAliveStatus !== 'function') return defaults;
  try {
    return { ...defaults, ...JSON.parse(bridge.getKeepAliveStatus() || '{}') };
  } catch (err) {
    console.warn('[Platform] parse getKeepAliveStatus failed:', err);
    return defaults;
  }
}

export function setKeepAliveOptions(keepAliveEnabled, floatingEnabled) {
  const bridge = getNativeBridge();
  if (!bridge || typeof bridge.setKeepAliveOptions !== 'function') return false;
  try {
    bridge.setKeepAliveOptions(Boolean(keepAliveEnabled), Boolean(floatingEnabled));
    return true;
  } catch (err) {
    console.warn('[Platform] setKeepAliveOptions failed:', err);
    return false;
  }
}

export function setPowerSaveMode(enabled) {
  const bridge = getNativeBridge();
  if (!bridge || typeof bridge.setPowerSaveMode !== 'function') return false;
  try {
    bridge.setPowerSaveMode(Boolean(enabled));
    return true;
  } catch (err) {
    console.warn('[Platform] setPowerSaveMode failed:', err);
    return false;
  }
}

let nativeAppBackgrounded = false;
const appVisibilityListeners = new Set();
const nativeResumeListeners = new Set();

function syncDocumentBgAttr(inBg) {
  try {
    if (typeof document === 'undefined' || !document.documentElement) return;
    const de = document.documentElement;
    if (de.dataset) {
      if (inBg) de.dataset.dlBg = '1';
      else delete de.dataset.dlBg;
    }
    document.querySelectorAll?.('iframe.dl-th-iframe')?.forEach?.((f) => {
      try {
        const ide = f.contentDocument?.documentElement;
        if (ide?.dataset) {
          if (inBg) ide.dataset.dlBg = '1';
          else delete ide.dataset.dlBg;
        }
      } catch (_) {}
    });
    if (typeof window !== 'undefined') {
      window.__dlSyncShadowPowerState?.();
    }
  } catch (_) {}
}

function emitAppVisibilityIfChanged(prevBg) {
  const nextBg = isAppInBackground();
  syncDocumentBgAttr(nextBg);
  if (nextBg === prevBg) return;
  for (const fn of appVisibilityListeners) {
    try { fn(nextBg); } catch (_) {}
  }
}

export function isAppInBackground() {
  if (nativeAppBackgrounded) return true;
  if (typeof document !== 'undefined' && document.visibilityState === 'hidden') return true;
  return false;
}

export function onAppVisibilityChange(listener) {
  if (typeof listener !== 'function') return () => {};
  appVisibilityListeners.add(listener);
  return () => appVisibilityListeners.delete(listener);
}

export function onNativeResume(listener) {
  if (typeof listener !== 'function') return () => {};
  nativeResumeListeners.add(listener);
  return () => nativeResumeListeners.delete(listener);
}

export function __setAppBackgroundForTest(inBg) {
  const prev = isAppInBackground();
  nativeAppBackgrounded = Boolean(inBg);
  emitAppVisibilityIfChanged(prev);
}

export function requestOverlayPermission() {
  try {
    getNativeBridge()?.requestOverlayPermission?.();
  } catch (err) {
    console.warn('[Platform] requestOverlayPermission failed:', err);
  }
}

export function requestNotificationPermission() {
  try {
    getNativeBridge()?.requestNotificationPermission?.();
  } catch (err) {
    console.warn('[Platform] requestNotificationPermission failed:', err);
  }
}

// --- 原生 OTA 热更新（仅 Android 壳生效）---

export function supportsOta() {
  return typeof getNativeBridge()?.getOtaStatus === 'function';
}

export function canCheckOta() {
  return typeof getNativeBridge()?.checkOtaUpdate === 'function';
}

export function canApplyOta() {
  return typeof getNativeBridge()?.applyWebOtaUpdate === 'function';
}

export function getOtaStatus() {
  const defaults = {
    baseUrl: 'https://gaojunlong.github.io/zhetian-universe/ota/',
    builtinVersion: '2.1.6',
    usingOta: false,
  };
  const bridge = getNativeBridge();
  if (!bridge || typeof bridge.getOtaStatus !== 'function') return defaults;
  try {
    return { ...defaults, ...JSON.parse(bridge.getOtaStatus() || '{}') };
  } catch (err) {
    console.warn('[Platform] parse getOtaStatus failed:', err);
    return defaults;
  }
}

export function setOtaBaseUrl(url) {
  const bridge = getNativeBridge();
  if (!bridge || typeof bridge.setOtaBaseUrl !== 'function') return String(url || '');
  try {
    return bridge.setOtaBaseUrl(String(url || '')) || String(url || '');
  } catch (err) {
    console.warn('[Platform] setOtaBaseUrl failed:', err);
    return String(url || '');
  }
}

export function checkOtaUpdate() {
  const bridge = getNativeBridge();
  if (!bridge || typeof bridge.checkOtaUpdate !== 'function') return false;
  bridge.checkOtaUpdate();
  return true;
}

export function applyWebOtaUpdate(bundleUrl, sha256 = '', webVersion = '', webBuild = '') {
  const bridge = getNativeBridge();
  if (!bridge || typeof bridge.applyWebOtaUpdate !== 'function') {
    throw new Error('当前客户端不支持原生热更新');
  }
  bridge.applyWebOtaUpdate(
    String(bundleUrl || ''),
    String(sha256 || ''),
    String(webVersion || ''),
    String(webBuild || '')
  );
  return true;
}

export function resetOtaToBuiltin() {
  try {
    getNativeBridge()?.resetOtaToBuiltin?.();
    return true;
  } catch (err) {
    console.warn('[Platform] resetOtaToBuiltin failed:', err);
    return false;
  }
}

// --- 纯网页端 CORS 代理预留配置 ---

export function getWebCorsProxyUrl() {
  if (isNativeAndroid()) return '';
  try {
    return String(localStorage.getItem(WEB_CORS_PROXY_KEY) || '').trim();
  } catch (_) {
    return '';
  }
}

export function setWebCorsProxyUrl(url) {
  const clean = String(url || '').trim().replace(/\/+$/, '');
  try {
    if (clean) localStorage.setItem(WEB_CORS_PROXY_KEY, clean);
    else localStorage.removeItem(WEB_CORS_PROXY_KEY);
  } catch (_) {}
  return clean;
}

// --- 壳层生命周期与 Android 导出拦截安装 ---

export function installNativeShellHooks({ onFlushStorage, onBack } = {}) {
  if (typeof window === 'undefined') return;

  window.__dlFlushStorage = () => {
    const prev = isAppInBackground();
    if (isNativeAndroid()) nativeAppBackgrounded = true;
    emitAppVisibilityIfChanged(prev);
    try { onFlushStorage?.(); } catch (err) {
      console.warn('[Platform] flushStorage hook error:', err);
    }
  };
  window.__dlOnNativeResume = () => {
    const prev = isAppInBackground();
    nativeAppBackgrounded = false;
    emitAppVisibilityIfChanged(prev);
    for (const fn of nativeResumeListeners) {
      try { fn(); } catch (err) {
        console.warn('[Platform] onNativeResume listener error:', err);
      }
    }
  };
  const clearNativeBgOnUserFocus = () => {
    if (!nativeAppBackgrounded) return;
    const prev = isAppInBackground();
    nativeAppBackgrounded = false;
    emitAppVisibilityIfChanged(prev);
  };
  window.addEventListener('focus', clearNativeBgOnUserFocus, { passive: true });
  window.addEventListener('pointerdown', clearNativeBgOnUserFocus, { passive: true });
  window.addEventListener('touchstart', clearNativeBgOnUserFocus, { passive: true });
  if (typeof document !== 'undefined') {
    document.addEventListener('visibilitychange', () => {
      const hidden = document.visibilityState === 'hidden';
      if (!hidden) nativeAppBackgrounded = false;
      syncDocumentBgAttr(isAppInBackground());
      for (const fn of appVisibilityListeners) {
        try { fn(isAppInBackground()); } catch (_) {}
      }
    });
  }
  window.addEventListener('pagehide', () => {
    try { onFlushStorage?.(); } catch (_) {}
  });

  window.__dlHandleBack = () => {
    try {
      return Boolean(onBack?.());
    } catch (_) {
      return false;
    }
  };

  const bridge = getNativeBridge();
  if (bridge && typeof bridge.saveFile === 'function' && !window.__dlBlobDownloadPatched) {
    window.__dlBlobDownloadPatched = true;
    const blobRegistry = new Map();
    const origCreateObjectURL = URL.createObjectURL.bind(URL);
    const origRevokeObjectURL = URL.revokeObjectURL.bind(URL);

    URL.createObjectURL = function (obj) {
      const url = origCreateObjectURL(obj);
      if (obj instanceof Blob && obj.size <= MAX_CACHED_BLOB_BYTES) {
        if (blobRegistry.size >= MAX_CACHED_BLOBS) {
          const oldestKey = blobRegistry.keys().next().value;
          if (oldestKey) blobRegistry.delete(oldestKey);
        }
        blobRegistry.set(url, obj);
      }
      return url;
    };

    URL.revokeObjectURL = function (url) {
      if (blobRegistry.has(url)) {
        setTimeout(() => {
          blobRegistry.delete(url);
          try { origRevokeObjectURL(url); } catch (_) {}
        }, 8000);
        return;
      }
      return origRevokeObjectURL(url);
    };

    const readBlobAsBase64 = (blob) => new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onloadend = () => {
        const dataUrl = String(reader.result || '');
        const idx = dataUrl.indexOf(',');
        resolve({ b64: idx >= 0 ? dataUrl.slice(idx + 1) : '', mime: blob.type || 'application/octet-stream' });
      };
      reader.onerror = reject;
      reader.readAsDataURL(blob);
    });

    const fetchBlobDirect = (url) => new Promise((resolve, reject) => {
      const xhr = new XMLHttpRequest();
      xhr.open('GET', url, true);
      xhr.responseType = 'blob';
      xhr.onload = () => {
        if (xhr.status === 200 || xhr.status === 0) resolve(xhr.response);
        else reject(new Error(`HTTP ${xhr.status}`));
      };
      xhr.onerror = () => reject(new Error('Failed to read blob'));
      xhr.send();
    });

    const origAnchorClick = HTMLAnchorElement.prototype.click;
    HTMLAnchorElement.prototype.click = function (...args) {
      const href = this.getAttribute('href') || '';
      const dlName = this.getAttribute('download');
      if (dlName && href.startsWith('data:')) {
        try {
          const commaIdx = href.indexOf(',');
          const header = commaIdx >= 0 ? href.slice(5, commaIdx) : '';
          const payload = commaIdx >= 0 ? href.slice(commaIdx + 1) : '';
          const isBase64 = /;base64/i.test(header);
          const mime = (header.split(';')[0] || 'application/octet-stream').trim();
          const b64 = isBase64 ? payload : btoa(unescape(encodeURIComponent(decodeURIComponent(payload))));
          saveFile(dlName, mime, b64);
        } catch (err) {
          console.error('[AndroidExport] data url save failed:', err);
          window.toastr?.error?.('导出失败：' + (err?.message || err));
        }
        return;
      }
      if (dlName && (href.startsWith('blob:') || href.startsWith('/user/images/') || href.startsWith('user/images/'))) {
        const cachedBlob = blobRegistry.get(href);
        const blobPromise = cachedBlob
          ? Promise.resolve(cachedBlob)
          : (href.startsWith('blob:') ? fetchBlobDirect(href) : fetch(href).then((r) => r.blob()));
        blobPromise
          .then(readBlobAsBase64)
          .then(({ b64, mime }) => {
            saveFile(dlName, mime, b64);
          })
          .catch((err) => {
            console.error('[AndroidExport] blob save failed:', err);
            window.toastr?.error?.('导出失败：' + (err?.message || err));
          });
        return;
      }
      return origAnchorClick.apply(this, args);
    };
  }
}

export const platform = {
  getNativeBridge,
  isNativeAndroid,
  getPlatformName,
  shouldBypassServerUploadFallback,
  setGenerationState,
  openExternalUrl,
  saveFile,
  supportsKeepAlive,
  getKeepAliveStatus,
  setKeepAliveOptions,
  setPowerSaveMode,
  isAppInBackground,
  onAppVisibilityChange,
  onNativeResume,
  __setAppBackgroundForTest,
  requestOverlayPermission,
  requestNotificationPermission,
  supportsOta,
  canCheckOta,
  canApplyOta,
  getOtaStatus,
  setOtaBaseUrl,
  checkOtaUpdate,
  applyWebOtaUpdate,
  resetOtaToBuiltin,
  getWebCorsProxyUrl,
  setWebCorsProxyUrl,
  installNativeShellHooks,
};

export default platform;
