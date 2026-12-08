// SillyTavern /scripts/extensions.js ESM 兼容层
const ctx = () => window.SillyTavern?.getContext?.() || {};

function liveObjProxy(getter) {
  return new Proxy({}, {
    get: (_, k) => (getter() || {})[k],
    set: (_, k, v) => {
      const obj = getter();
      if (obj) obj[k] = v;
      return true;
    },
    has: (_, k) => Boolean(getter() && k in getter()),
    deleteProperty: (_, k) => {
      const obj = getter();
      if (obj && k in obj) delete obj[k];
      return true;
    },
    ownKeys: () => Reflect.ownKeys(getter() || {}),
    getOwnPropertyDescriptor: (_, k) => {
      const obj = getter();
      if (!obj || !(k in obj)) return undefined;
      return { enumerable: true, configurable: true, value: obj[k], writable: true };
    },
  });
}

export const getContext = () => ctx();
export const extension_settings = liveObjProxy(() => ctx().extensionSettings);
export const chat_metadata = liveObjProxy(() => ctx().chatMetadata);
export const modules = [];
function _getInstalledExtList() {
  try {
    return window.__dlExtEngine?.list?.() || window.__dlShim?.extensionEngine?.list?.() || [];
  } catch (_) {
    return [];
  }
}
export const extensionNames = new Proxy([], {
  get(target, prop) {
    const names = _getInstalledExtList().map((x) => `third-party/${x.id}`);
    const v = names[prop];
    return typeof v === 'function' ? v.bind(names) : v;
  },
  ownKeys() {
    const names = _getInstalledExtList().map((x) => `third-party/${x.id}`);
    return Reflect.ownKeys(names);
  },
  getOwnPropertyDescriptor(_, prop) {
    const names = _getInstalledExtList().map((x) => `third-party/${x.id}`);
    const d = Reflect.getOwnPropertyDescriptor(names, prop);
    return d ? { ...d, configurable: true } : undefined;
  },
});

export function findExtension(name) {
  const clean = String(name || '').trim().replace(/^third-party\//i, '').toLowerCase();
  if (!clean) return null;
  const hit = _getInstalledExtList().find(
    (x) => String(x?.id || '').toLowerCase() === clean || String(x?.displayName || '').toLowerCase() === clean
  );
  if (!hit) return null;
  return {
    name: `third-party/${hit.id}`,
    enabled: hit.enabled !== false,
  };
}

export function getExtensionManifest(name) {
  const clean = String(name || '').trim().replace(/^third-party\//i, '').toLowerCase();
  if (!clean) return null;
  const eng = window.__dlExtEngine || window.__dlShim?.extensionEngine;
  if (!eng?.extensions) return null;
  for (const [id, rec] of eng.extensions.entries()) {
    if (id.toLowerCase() === clean || String(rec?.manifest?.display_name || '').toLowerCase() === clean) {
      return rec?.manifest ? structuredClone(rec.manifest) : null;
    }
  }
  return null;
}

const _customExtensionTypes = Object.create(null);
function _collectExtensionTypes() {
  const out = { ..._customExtensionTypes };
  try {
    const list = window.__dlExtEngine?.list?.() || [];
    for (const item of list) {
      if (item?.id) {
        out[`third-party/${item.id}`] = 'local';
      }
    }
  } catch (_) {}
  return out;
}
export const extensionTypes = new Proxy({}, {
  get: (_, k) => {
    if (typeof k === 'symbol') return undefined;
    const map = _collectExtensionTypes();
    return map[k];
  },
  set: (_, k, v) => {
    if (typeof k === 'string') _customExtensionTypes[k] = v;
    return true;
  },
  has: (_, k) => typeof k === 'string' && k in _collectExtensionTypes(),
  deleteProperty: (_, k) => {
    if (typeof k === 'string') delete _customExtensionTypes[k];
    return true;
  },
  ownKeys: () => Object.keys(_collectExtensionTypes()),
  getOwnPropertyDescriptor: (_, k) => {
    if (typeof k !== 'string') return undefined;
    const map = _collectExtensionTypes();
    if (!(k in map)) return undefined;
    return { enumerable: true, configurable: true, value: map[k], writable: true };
  },
});

export const saveMetadata = async () => ctx().saveMetadata?.() ?? ctx().saveChat?.();
export const saveMetadataDebounced = () => ctx().saveMetadataDebounced?.();
export const getApiUrl = () => window.location.origin;
export const doExtrasFetch = async (...a) => fetch(...a);
export const renderExtensionTemplateAsync = async (extName, templateName) => {
  const cleanExt = String(extName || '').replace(/^third-party\//, '');
  const relHtml = String(templateName || '').endsWith('.html') ? String(templateName) : `${templateName}.html`;
  try {
    const eng = window.__dlExtEngine || window.__dlShim?.extensionEngine;
    const hit = eng?.getVirtualFileRecord?.(cleanExt, relHtml);
    if (hit?.data !== undefined) {
      return typeof hit.data === 'string'
        ? hit.data
        : new TextDecoder('utf-8').decode(hit.data instanceof ArrayBuffer ? new Uint8Array(hit.data) : hit.data);
    }
  } catch (_) {}
  const url = `/scripts/extensions/third-party/${encodeURIComponent(cleanExt)}/${relHtml}`;
  const res = await fetch(url);
  return res.ok ? res.text() : '';
};
