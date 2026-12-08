// SillyTavern /lib.js ESM 兼容层（供 LittleWhiteBox 等拓展导入 DOMPurify / lodash）
const _fallbackDOMPurify = {
  sanitize: (html) => String(html ?? '').replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi, ''),
  addHook: () => {},
  removeHook: () => {},
  removeAllHooks: () => {},
  setConfig: () => {},
  clearConfig: () => {},
  isSupported: true,
};

const _fallbackLodash = {
  cloneDeep: (v) => {
    try { return structuredClone(v); } catch (_) {
      try { return JSON.parse(JSON.stringify(v)); } catch (__) { return v; }
    }
  },
  isEqual: (a, b) => {
    if (a === b) return true;
    try { return JSON.stringify(a) === JSON.stringify(b); } catch (_) { return false; }
  },
  debounce: (fn, wait = 0) => {
    let t = null;
    const wrapped = (...args) => {
      clearTimeout(t);
      t = setTimeout(() => fn(...args), wait);
    };
    wrapped.cancel = () => clearTimeout(t);
    return wrapped;
  },
  throttle: (fn, wait = 0) => {
    let last = 0;
    return (...args) => {
      const now = Date.now();
      if (now - last >= wait) { last = now; return fn(...args); }
    };
  },
  get: (obj, path, def) => {
    const parts = Array.isArray(path) ? path : String(path || '').split('.').filter(Boolean);
    let cur = obj;
    for (const p of parts) {
      if (cur == null) return def;
      cur = cur[p];
    }
    return cur === undefined ? def : cur;
  },
  set: (obj, path, val) => {
    if (!obj || typeof obj !== 'object') return obj;
    const parts = Array.isArray(path) ? path : String(path || '').split('.').filter(Boolean);
    let cur = obj;
    for (let i = 0; i < parts.length - 1; i++) {
      if (!cur[parts[i]] || typeof cur[parts[i]] !== 'object') cur[parts[i]] = {};
      cur = cur[parts[i]];
    }
    if (parts.length) cur[parts[parts.length - 1]] = val;
    return obj;
  },
  merge: (target, ...sources) => Object.assign(target || {}, ...sources),
  uniq: (arr) => Array.from(new Set(Array.isArray(arr) ? arr : [])),
  escape: (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c])),
};

function _liveProxy(getter, fallback) {
  return new Proxy({}, {
    get: (_, k) => {
      const target = getter() || fallback;
      const v = target[k];
      return typeof v === 'function' ? v.bind(target) : v;
    },
    has: (_, k) => k in (getter() || fallback),
  });
}

export const DOMPurify = _liveProxy(() => window.DOMPurify, _fallbackDOMPurify);
export const lodash = _liveProxy(() => window._, _fallbackLodash);
export const marked = _liveProxy(() => window.marked, { parse: (s) => String(s ?? '') });
export const hljs = _liveProxy(() => window.hljs, { highlightAuto: (s) => ({ value: String(s ?? '') }) });
export const Fuse = window.Fuse || class FuseStub { constructor(list = []) { this._list = list; } search() { return []; } };
export const moment = window.moment || ((d) => ({ format: () => new Date(d || Date.now()).toISOString(), valueOf: () => Date.now() }));
export default { DOMPurify, lodash, marked, hljs, Fuse, moment };
