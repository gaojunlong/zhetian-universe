import { isNativeAndroid, shouldBypassServerUploadFallback } from './platform.js?v=1.0.2';
import { kvStore } from './storage-idb.js?v=1.0.2';
import {
  MVU_HOT_WINDOW_FLOORS,
  coldVarsStore,
  archiveColdMvuFloorsAsync,
  saveChatChunkedAsync,
  hydrateFullChatRecordAsync,
} from './chat-cold-store.js?v=1.0.2';
/**
 * 独立本地 API Fetch 拦截层（解耦自 tavern-shim.js）
 * 负责拦截并路由 /version、/api/chats/export、/api/worldinfo/get、
 * /api/images/upload & delete、/api/backends/chat-completions/status & generate。
 */

function stringifyPreservingWireUnicode(obj, rawBodyStr) {
  const json = JSON.stringify(obj);
  if (typeof rawBodyStr === 'string' && /\\u[0-9a-fA-F]{4}/.test(rawBodyStr)) {
    return json.replace(/[\u0080-\uffff]/g, (ch) => '\\u' + ch.charCodeAt(0).toString(16).padStart(4, '0'));
  }
  return json;
}


const SECRETS_KV_KEY = 'dl_app_st_secrets_v1';
const COMFY_WF_KV_KEY = 'dl_app_comfy_workflows_v1';

const PROVIDER_BASE_URLS = {
  openai: 'https://api.openai.com/v1',
  openrouter: 'https://openrouter.ai/api/v1',
  deepseek: 'https://api.deepseek.com/v1',
  groq: 'https://api.groq.com/openai/v1',
  mistralai: 'https://api.mistral.ai/v1',
  xai: 'https://api.x.ai/v1',
  moonshot: 'https://api.moonshot.cn/v1',
  fireworks: 'https://api.fireworks.ai/inference/v1',
  siliconflow: 'https://api.siliconflow.cn/v1',
  minimax: 'https://api.minimax.chat/v1',
  zai: 'https://open.bigmodel.cn/api/paas/v4',
  pollinations: 'https://text.pollinations.ai/openai',
  chutes: 'https://llm.chutes.ai/v1',
  aimlapi: 'https://api.aimlapi.com/v1',
  electronhub: 'https://api.electronhub.ai/v1',
  nanogpt: 'https://nano-gpt.com/api/v1',
};

function _bytesToBase64(bytes) {
  const u8 = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
  const chunk = 0x8000;
  let bin = '';
  for (let i = 0; i < u8.length; i += chunk) {
    bin += String.fromCharCode(...u8.subarray(i, i + chunk));
  }
  return btoa(bin);
}

export function sanitizeImageFolder(name) {
  const raw = String(name || '')
    .trim()
    .replace(/\\/g, '/')
    .replace(/^\/+|\/+$/g, '')
    .replace(/^user\/images\//i, '')
    .replace(/^\/+|\/+$/g, '');
  if (!raw) return '';
  return raw.replace(/[^a-zA-Z0-9_-]/g, '_');
}

function _safeNormalizeRelPath(rawPath) {
  let decoded;
  try {
    decoded = decodeURIComponent(String(rawPath || ''));
  } catch (_) {
    return { ok: false, reason: 'bad_encoding', path: '' };
  }
  const slashNorm = decoded.replace(/\\/g, '/').replace(/\/+/g, '/').replace(/^\/+/, '');
  const rawSegs = slashNorm.split('/');
  const outSegs = [];
  for (const seg of rawSegs) {
    if (!seg || seg === '.') continue;
    if (seg === '..') return { ok: false, reason: 'traversal', path: '' };
    outSegs.push(seg);
  }
  return { ok: true, reason: '', path: outSegs.join('/') };
}

function _extractLastCompletePngFromBytes(u8) {
  if (!(u8 instanceof Uint8Array) || u8.length < 20) return null;
  const isPngSigAt = (idx) =>
    idx + 8 <= u8.length
    && u8[idx] === 0x89 && u8[idx + 1] === 0x50 && u8[idx + 2] === 0x4e && u8[idx + 3] === 0x47
    && u8[idx + 4] === 0x0d && u8[idx + 5] === 0x0a && u8[idx + 6] === 0x1a && u8[idx + 7] === 0x0a;
  const isIend12At = (idx) =>
    idx + 12 <= u8.length
    && u8[idx] === 0x00 && u8[idx + 1] === 0x00 && u8[idx + 2] === 0x00 && u8[idx + 3] === 0x00
    && u8[idx + 4] === 0x49 && u8[idx + 5] === 0x45 && u8[idx + 6] === 0x4e && u8[idx + 7] === 0x44
    && u8[idx + 8] === 0xae && u8[idx + 9] === 0x42 && u8[idx + 10] === 0x60 && u8[idx + 11] === 0x82;
  const isAsciiLetter = (b) => (b >= 0x41 && b <= 0x5a) || (b >= 0x61 && b <= 0x7a);

  let lastStart = -1;
  let lastEnd = -1;
  for (let i = 0; i <= u8.length - 20; i++) {
    if (!isPngSigAt(i)) continue;
    let frameEnd = -1;
    let pos = i + 8;
    while (pos + 12 <= u8.length) {
      const len = ((u8[pos] << 24) | (u8[pos + 1] << 16) | (u8[pos + 2] << 8) | u8[pos + 3]) >>> 0;
      const t0 = u8[pos + 4];
      const t1 = u8[pos + 5];
      const t2 = u8[pos + 6];
      const t3 = u8[pos + 7];
      if (!isAsciiLetter(t0) || !isAsciiLetter(t1) || !isAsciiLetter(t2) || !isAsciiLetter(t3)) break;
      if (len > u8.length - pos - 12) break;
      const nextPos = pos + 12 + len;
      if (t0 === 0x49 && t1 === 0x45 && t2 === 0x4e && t3 === 0x44 && len === 0) {
        frameEnd = nextPos;
        break;
      }
      pos = nextPos;
    }
    if (frameEnd < 0) {
      for (let j = i + 8; j <= u8.length - 12; j++) {
        if (isIend12At(j)) {
          frameEnd = j + 12;
          break;
        }
      }
    }
    if (frameEnd > i + 8) {
      lastStart = i;
      lastEnd = frameEnd;
      i = frameEnd - 1;
    }
  }
  return lastStart >= 0 && lastEnd > lastStart ? u8.subarray(lastStart, lastEnd) : null;
}

async function _extractFirstImageFromZipBuffer(arrayBuf) {
  if (typeof globalThis.JSZip !== 'undefined' && globalThis.JSZip?.loadAsync) {
    const zip = await globalThis.JSZip.loadAsync(arrayBuf);
    for (const [name, entry] of Object.entries(zip.files)) {
      if (!entry.dir && /\.(?:png|webp|jpe?g)$/i.test(name)) {
        const u8 = await entry.async('uint8array');
        return _bytesToBase64(u8);
      }
    }
  }
  // 零依赖兜底：解析 ZIP Local File Header（支持 Store=0 与 Deflate=8 DecompressionStream）
  const view = new DataView(arrayBuf);
  const u8 = new Uint8Array(arrayBuf);
  let off = 0;
  while (off + 30 <= u8.length && view.getUint32(off, true) === 0x04034b50) {
    const method = view.getUint16(off + 8, true);
    const compSize = view.getUint32(off + 18, true);
    const nameLen = view.getUint16(off + 26, true);
    const extraLen = view.getUint16(off + 28, true);
    const dataStart = off + 30 + nameLen + extraLen;
    const fname = new TextDecoder().decode(u8.subarray(off + 30, off + 30 + nameLen));
    if (/\.(?:png|webp|jpe?g)$/i.test(fname) && compSize > 0 && dataStart + compSize <= u8.length) {
      const compBytes = u8.subarray(dataStart, dataStart + compSize);
      if (method === 0) return _bytesToBase64(compBytes);
      if (method === 8 && typeof DecompressionStream !== 'undefined') {
        const ds = new DecompressionStream('deflate-raw');
        const writer = ds.writable.getWriter();
        writer.write(compBytes);
        writer.close();
        const rawBuf = await new Response(ds.readable).arrayBuffer();
        return _bytesToBase64(new Uint8Array(rawBuf));
      }
    }
    if (compSize === 0) break;
    off = dataStart + compSize;
  }
  return null;
}

const IMG_IDB_NAME = 'dl_local_images_v1';
const IMG_IDB_STORE = 'images';
let _imgDbPromise = null;
const _memImgMap = new Map();

function _openImgDb() {
  if (typeof indexedDB === 'undefined') return Promise.resolve(null);
  if (_imgDbPromise) return _imgDbPromise;
  _imgDbPromise = new Promise((resolve) => {
    try {
      const req = indexedDB.open(IMG_IDB_NAME, 1);
      req.onupgradeneeded = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains(IMG_IDB_STORE)) {
          db.createObjectStore(IMG_IDB_STORE, { keyPath: 'path' });
        }
      };
      req.onsuccess = () => {
        const db = req.result;
        db.onclose = () => { _imgDbPromise = null; };
        db.onversionchange = () => {
          try { db.close(); } catch (_) {}
          _imgDbPromise = null;
        };
        resolve(db);
      };
      req.onerror = () => { _imgDbPromise = null; resolve(null); };
    } catch (_) {
      _imgDbPromise = null;
      resolve(null);
    }
  });
  return _imgDbPromise;
}

async function _idbPutImage(rec) {
  const db = await _openImgDb();
  if (!db) {
    if (rec?.path) {
      _memImgMap.set(String(rec.path), rec);
      if (typeof localStorage === 'undefined') return true;
    }
    return false;
  }
  return new Promise((resolve) => {
    try {
      const tx = db.transaction(IMG_IDB_STORE, 'readwrite');
      tx.objectStore(IMG_IDB_STORE).put(rec);
      tx.oncomplete = () => resolve(true);
      tx.onerror = () => resolve(false);
    } catch (_) { resolve(false); }
  });
}

async function _idbGetImage(path) {
  const db = await _openImgDb();
  if (!db) return _memImgMap.get(String(path || '')) || null;
  return new Promise((resolve) => {
    try {
      const tx = db.transaction(IMG_IDB_STORE, 'readonly');
      const req = tx.objectStore(IMG_IDB_STORE).get(path);
      req.onsuccess = () => resolve(req.result || _memImgMap.get(String(path || '')) || null);
      req.onerror = () => resolve(_memImgMap.get(String(path || '')) || null);
    } catch (_) { resolve(_memImgMap.get(String(path || '')) || null); }
  });
}

async function _idbDeleteImage(path) {
  _memImgMap.delete(String(path || ''));
  const db = await _openImgDb();
  if (!db) return true;
  return new Promise((resolve) => {
    try {
      const tx = db.transaction(IMG_IDB_STORE, 'readwrite');
      tx.objectStore(IMG_IDB_STORE).delete(path);
      tx.oncomplete = () => resolve(true);
      tx.onerror = () => resolve(false);
    } catch (_) { resolve(false); }
  });
}

async function _idbListImages(folderPrefix) {
  const memMatched = [];
  for (const k of _memImgMap.keys()) {
    if (!folderPrefix || k.startsWith(folderPrefix)) {
      const name = folderPrefix ? k.slice(folderPrefix.length) : k;
      if (name && !name.includes('/')) memMatched.push(name);
    }
  }
  const db = await _openImgDb();
  if (!db) return memMatched;
  return new Promise((resolve) => {
    try {
      const tx = db.transaction(IMG_IDB_STORE, 'readonly');
      const req = tx.objectStore(IMG_IDB_STORE).getAllKeys();
      req.onsuccess = () => {
        const keys = Array.isArray(req.result) ? req.result : [];
        const matched = new Set(memMatched);
        for (const k of keys) {
          const s = String(k || '');
          if (!folderPrefix || s.startsWith(folderPrefix)) {
            const name = folderPrefix ? s.slice(folderPrefix.length) : s;
            if (name && !name.includes('/')) matched.add(name);
          }
        }
        resolve([...matched]);
      };
      req.onerror = () => resolve(memMatched);
    } catch (_) { resolve(memMatched); }
  });
}

function _dataUrlToResponse(dataUrl, headOnly = false) {
  const m = /^data:([^;,]+);base64,(.*)$/i.exec(String(dataUrl || ''));
  const mime = m ? m[1] : 'application/octet-stream';
  if (headOnly) {
    return new Response(null, { status: 200, headers: { 'Content-Type': mime } });
  }
  const b64 = m ? m[2] : '';
  const bin = atob(b64);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  return new Response(bytes, { status: 200, headers: { 'Content-Type': mime, 'Cache-Control': 'no-store' } });
}

function _estimateOpenAiTokens(payload) {
  const countText = (txt) => {
    const s = String(txt || '');
    if (!s) return 0;
    let cjk = 0;
    for (let i = 0; i < s.length; i++) {
      if (s.charCodeAt(i) >= 0x2e80) cjk++;
    }
    const other = s.length - cjk;
    return Math.ceil(cjk * 1.15 + other * 0.28);
  };
  if (Array.isArray(payload)) {
    let total = 3;
    for (const msg of payload) {
      total += 4;
      if (typeof msg?.content === 'string') {
        total += countText(msg.content);
      } else if (Array.isArray(msg?.content)) {
        for (const part of msg.content) {
          if (part?.type === 'text') total += countText(part.text);
          else if (part?.type === 'image_url') total += 256;
        }
      }
      if (msg?.name) total += countText(msg.name) + 1;
    }
    return total;
  }
  if (payload && typeof payload === 'object') {
    return countText(payload.text || payload.prompt || JSON.stringify(payload));
  }
  return countText(payload);
}

async function _safeReadJsonBody(input, init, fallback = {}) {
  try {
    let raw = typeof init?.body === 'string' ? init.body : '';
    if (!raw && input instanceof Request) {
      raw = await input.clone().text();
    }
    return raw ? JSON.parse(raw) : fallback;
  } catch (_) {
    return fallback;
  }
}

function _extractHeader(headers, targetName) {
  if (!headers) return '';
  const want = String(targetName || '').toLowerCase();
  try {
    if (typeof Headers !== 'undefined' && headers instanceof Headers) {
      return headers.get(targetName) || '';
    }
    if (Array.isArray(headers)) {
      const hit = headers.find((p) => Array.isArray(p) && String(p[0] || '').toLowerCase() === want);
      return hit ? String(hit[1] || '') : '';
    }
    if (typeof headers === 'object') {
      const k = Object.keys(headers).find((x) => x.toLowerCase() === want);
      return k ? String(headers[k] || '') : '';
    }
  } catch (_) {}
  return '';
}

function _parseCustomIncludeHeaders(raw) {
  if (!raw) return {};
  if (typeof raw === 'object' && !Array.isArray(raw)) {
    const out = {};
    for (const [k, v] of Object.entries(raw)) {
      if (k && v !== undefined && v !== null && String(v).trim() !== '') out[String(k).trim()] = String(v).trim();
    }
    return out;
  }
  const s = String(raw).trim();
  if (!s) return {};
  if (s.startsWith('{')) {
    try {
      const obj = JSON.parse(s);
      if (obj && typeof obj === 'object' && !Array.isArray(obj)) return _parseCustomIncludeHeaders(obj);
    } catch (_) {}
  }
  const out = {};
  for (const line of s.split(/\r?\n/)) {
    const t = line.trim();
    if (!t || t.startsWith('#')) continue;
    const colon = t.indexOf(':');
    if (colon <= 0) continue;
    const k = t.slice(0, colon).trim().replace(/^["']|["']$/g, '');
    let v = t.slice(colon + 1).trim();
    if ((v.startsWith('"') && v.endsWith('"')) || (v.startsWith("'") && v.endsWith("'"))) {
      v = v.slice(1, -1).replace(/\\"/g, '"').replace(/\\'/g, "'");
    }
    if (k && v) out[k] = v;
  }
  return out;
}

function _parseCustomIncludeBody(raw) {
  if (!raw) return {};
  if (typeof raw === 'object' && !Array.isArray(raw)) {
    const out = {};
    for (const [k, v] of Object.entries(raw)) {
      if (!k || k === '__proto__' || k === 'constructor' || k === 'prototype') continue;
      if (v !== undefined) out[k] = v;
    }
    return out;
  }
  const s = String(raw).trim();
  if (!s) return {};
  if (s.startsWith('{')) {
    try {
      const obj = JSON.parse(s);
      if (obj && typeof obj === 'object' && !Array.isArray(obj)) {
        return _parseCustomIncludeBody(obj);
      }
    } catch (_) {}
  }
  const out = {};
  for (const line of s.split(/\r?\n/)) {
    const t = line.trim();
    if (!t || t.startsWith('#')) continue;
    const colon = t.indexOf(':');
    if (colon <= 0) continue;
    const k = t.slice(0, colon).trim().replace(/^["']|["']$/g, '');
    if (!k || k === '__proto__' || k === 'constructor' || k === 'prototype') continue;
    let rawVal = t.slice(colon + 1).trim();
    if (!rawVal) continue;
    const isQuotedOrJson =
      rawVal.startsWith('"') ||
      rawVal.startsWith("'") ||
      rawVal.startsWith('{') ||
      rawVal.startsWith('[');
    if (!isQuotedOrJson) {
      rawVal = rawVal.replace(/\s+#.*$/, '').trim();
      if (!rawVal) continue;
    }
    let val;
    if (rawVal === 'true') {
      val = true;
    } else if (rawVal === 'false') {
      val = false;
    } else if (rawVal === 'null') {
      val = null;
    } else if (/^-?(?:0|[1-9]\d*)(?:\.\d+)?(?:[eE][+-]?\d+)?$/.test(rawVal)) {
      val = Number(rawVal);
    } else if (
      (rawVal.startsWith('{') && rawVal.endsWith('}')) ||
      (rawVal.startsWith('[') && rawVal.endsWith(']'))
    ) {
      try {
        val = JSON.parse(rawVal);
      } catch (_) {
        val = rawVal;
      }
    } else if (rawVal.startsWith('"') && rawVal.endsWith('"') && rawVal.length >= 2) {
      try {
        val = JSON.parse(rawVal);
      } catch (_) {
        val = rawVal.slice(1, -1).replace(/\\"/g, '"');
      }
    } else if (rawVal.startsWith("'") && rawVal.endsWith("'") && rawVal.length >= 2) {
      val = rawVal.slice(1, -1).replace(/\\'/g, "'");
    } else {
      val = rawVal;
    }
    out[k] = val;
  }
  return out;
}

export function installLocalApiFetchInterceptor(self, target, IMAGE_STORE_PREFIX = 'dl_app_img:') {
    if (target.__dlFetchPatched) return;
    target.__dlFetchPatched = true;
    target.__dlGetLocalImageDataUrl = async (rawPath) => {
      const cleaned = String(rawPath || '').trim().split(/[?#]/)[0];
      if (!cleaned) return null;
      const normRes = _safeNormalizeRelPath(cleaned);
      if (!normRes.ok || !normRes.path) return null;
      const normPath = normRes.path;
      const idbRec = await _idbGetImage(normPath);
      if (idbRec?.dataUrl) return idbRec.dataUrl;
      try {
        const lsData = localStorage.getItem(IMAGE_STORE_PREFIX + normPath);
        if (lsData) return lsData;
      } catch (_) {}
      return null;
    };
    const origFetch = target.fetch.bind(target);

    const _isBackendChatGenerateUrl = (input) => {
      const u = input instanceof URL ? input.href : (typeof input === 'string' ? input : input?.url || String(input || ''));
      return /\/api\/backends\/(?:chat|text)-completions\/generate(?:\?|$)/.test(u);
    };
    const _isLocalVirtualApiRoute = (input) => {
      const urlStr = input instanceof URL ? input.href : (typeof input === 'string' ? input : input?.url || String(input || ''));
      let pathname = '';
      let isSameOrigin = false;
      try {
        const parsed = new URL(urlStr, target.location.href);
        pathname = parsed.pathname;
        isSameOrigin = parsed.origin === target.location.origin;
      } catch (_) {}
      if (!isSameOrigin) return false;
      if (pathname === '/csrf-token' || pathname === '/version') return true;
      if (pathname.startsWith('/scripts/extensions/third-party/')) return true;
      if (pathname.startsWith('/user/images/') || pathname.startsWith('/user/avatars/') || pathname.startsWith('/user/files/')) return true;
      if (pathname.startsWith('/User Avatars/') || pathname.startsWith('/User%20Avatars/')) return true;
      if (pathname.startsWith('/characters/chatu8_config/')) return true;
      if (pathname.startsWith('/api/')) {
        return !/^\/api\/backends\/(?:chat|text)-completions\/generate$/.test(pathname);
      }
      return false;
    };
    const _isExplicitMainGenRequest = (input, init) => {
      if (_extractHeader(init?.headers, 'x-douluo-main-gen') === '1') return true;
      if (typeof Request !== 'undefined' && input instanceof Request && _extractHeader(input.headers, 'x-douluo-main-gen') === '1') {
        return true;
      }
      if (typeof init?.body === 'string' && init.body.includes('"_dl_main_gen":true')) return true;
      return false;
    };

    const proxyFetch = async (input, init) => {
      const urlStr = input instanceof URL ? input.href : (typeof input === 'string' ? input : input?.url || String(input || ''));
      let pathname = '';
      let isSameOrigin = false;
      try {
        const parsed = new URL(urlStr, target.location.href);
        pathname = parsed.pathname;
        isSameOrigin = parsed.origin === target.location.origin;
      } catch (_) {}

      if (isSameOrigin && pathname === '/version') {
        return new Response(
          JSON.stringify({ pkgVersion: '1.19.1', gitBranch: 'release', commitHash: 'local', isLatest: true }),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        );
      }

      if (isSameOrigin && pathname === '/csrf-token') {
        return new Response(JSON.stringify({ token: 'dl-local-csrf-token' }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        });
      }

      if (isSameOrigin && pathname.startsWith('/scripts/extensions/third-party/')) {
        const tail = pathname.slice('/scripts/extensions/third-party/'.length);
        const tailNorm = _safeNormalizeRelPath(tail);
        if (!tailNorm.ok) {
          return new Response('Invalid extension path', { status: 400 });
        }
        const slashIdx = tailNorm.path.indexOf('/');
        const extId = slashIdx > 0 ? tailNorm.path.slice(0, slashIdx) : '';
        const relPath = slashIdx > 0 ? tailNorm.path.slice(slashIdx + 1) : '';
        const eng = self.extensionEngine || target.__dlExtEngine || globalThis.__dlExtEngine || (typeof window !== 'undefined' ? window.__dlExtEngine : null);
        const methodU = String(init?.method || (input instanceof Request ? input.method : 'GET')).toUpperCase();
        const serveFromExtEngine = async () => {
          if (!extId || !relPath || !eng) return null;
          try {
            if (typeof eng.readExtensionFile === 'function') {
              const hit = await eng.readExtensionFile(extId, relPath);
              if (hit?.bytes) {
                return new Response(methodU === 'HEAD' ? null : hit.bytes, {
                  status: 200,
                  headers: {
                    'Content-Type': hit.mime || 'application/octet-stream',
                    'Cache-Control': 'no-store',
                  },
                });
              }
            } else if (typeof eng.getVirtualFileRecord === 'function') {
              const fileRec = eng.getVirtualFileRecord(extId, relPath);
              if (fileRec && fileRec.data !== undefined) {
                return new Response(methodU === 'HEAD' ? null : fileRec.data, {
                  status: 200,
                  headers: {
                    'Content-Type': fileRec.mime || 'application/octet-stream',
                    'Cache-Control': 'no-store',
                  },
                });
              }
            }
          } catch (_) {}
          return null;
        };

        const swControlled = typeof navigator !== 'undefined' && Boolean(navigator?.serviceWorker?.controller);
        if (!swControlled) {
          const directRes = await serveFromExtEngine();
          if (directRes) return directRes;
        } else if (eng && (typeof eng.readExtensionFile === 'function' || typeof eng.getVirtualFileRecord === 'function')) {
          let lastSwRes = null;
          try {
            const swRes = await origFetch(input, init);
            if (![404, 500, 502, 503].includes(swRes.status)) return swRes;
            lastSwRes = swRes;
          } catch (_) {}
          const fallbackRes = await serveFromExtEngine();
          if (fallbackRes) return fallbackRes;
          if (lastSwRes) return lastSwRes;
        }
      }

      if (isSameOrigin && pathname === '/api/extensions/discover') {
        const list = (self.extensionEngine?.list?.() || []).map((ext) => ({
          type: 'local',
          name: `third-party/${ext.id}`,
          version: ext.version || '',
          display_name: ext.displayName || ext.id,
        }));
        return new Response(JSON.stringify(list), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        });
      }

      if (isSameOrigin && pathname === '/api/extensions/version') {
        const body = await _safeReadJsonBody(input, init, {});
        const rawName = String(body?.extensionName || '')
          .trim()
          .replace(/^\/+/, '')
          .replace(/^scripts\/extensions\//i, '')
          .replace(/^third-party\//i, '')
          .replace(/^\/+|\/+$/g, '');
        const eng = self.extensionEngine || target.__dlExtEngine || (typeof window !== 'undefined' ? window.__dlExtEngine : null);
        let rec = rawName ? eng?.extensions?.get?.(rawName) : null;
        if (!rec && rawName && eng?.extensions) {
          const norm = (x) => String(x || '').toLowerCase().replace(/[-_.]?(main|master|v?\d+(?:\.\d+)*)$/i, '');
          const lower = rawName.toLowerCase();
          const normTarget = norm(rawName);
          for (const [k, v] of eng.extensions.entries()) {
            if (String(k).toLowerCase() === lower || (normTarget && norm(k) === normTarget)) {
              rec = v;
              break;
            }
          }
        }
        return new Response(
          JSON.stringify({
            isUpToDate: true,
            currentBranchName: 'main',
            currentCommitHash: 'local',
            shortCommitHash: 'local',
            version: rec?.manifest?.version || '',
            remoteUrl: rec?.sourceUrl || rec?.manifest?.homePage || '',
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        );
      }

      // ST-BaiBai-Book (柏宝书) 每 15 秒探测本地后端插件状态，静默返回不可用态避免 404 噪声
      if (isSameOrigin && pathname === '/api/plugins/baibaoku/v1/status') {
        const reqMethod = String(init?.method || (typeof Request !== 'undefined' && input instanceof Request ? input.method : 'GET')).toUpperCase();
        if (reqMethod === 'GET' || reqMethod === 'HEAD') {
          return new Response(
            reqMethod === 'HEAD' ? null : JSON.stringify({ ok: true, data: { driver: { available: false } } }),
            { status: 200, headers: { 'Content-Type': 'application/json' } }
          );
        }
      }

      if (isSameOrigin && pathname === '/api/extensions/update') {
        try {
          const body = await _safeReadJsonBody(input, init, {});
          const rawName = String(body?.extensionName || '')
            .trim()
            .replace(/^\/+/, '')
            .replace(/^scripts\/extensions\//i, '')
            .replace(/^third-party\//i, '')
            .replace(/^\/+|\/+$/g, '');
          const eng = self.extensionEngine;
          if (!eng || !rawName) {
            return new Response(JSON.stringify({ error: '缺少拓展名称' }), {
              status: 400,
              headers: { 'Content-Type': 'application/json' },
            });
          }
          let rec = eng.extensions.get(rawName);
          if (!rec) {
            const norm = (x) => String(x || '').toLowerCase().replace(/[-_.]?(main|master|v?\d+(?:\.\d+)*)$/i, '');
            const lower = rawName.toLowerCase();
            const normTarget = norm(rawName);
            for (const [k, v] of eng.extensions.entries()) {
              if (k.toLowerCase() === lower || (normTarget && norm(k) === normTarget)) { rec = v; break; }
            }
          }
          if (!rec) {
            return new Response(JSON.stringify({ error: `未找到已安装拓展：${rawName}` }), {
              status: 404,
              headers: { 'Content-Type': 'application/json' },
            });
          }
          const updateUrl = String(rec.sourceUrl || rec.manifest?.homePage || '').trim();
          if (!updateUrl) {
            return new Response(
              JSON.stringify({ error: '该拓展通过本地压缩包安装且未记录仓库地址，请用 URL 安装一次后再使用一键更新' }),
              { status: 400, headers: { 'Content-Type': 'application/json' } }
            );
          }
          const entryKey = String(rec.manifest?.js || 'index.js').split('?')[0].replace(/^\.\//, '');
          const prevVer = String(rec.manifest?.version || '');
          const prevSize = rec.files?.[entryKey]?.data?.byteLength || 0;
          const updated = await eng.installFromUrl(updateUrl);
          const nextRec = eng.extensions.get(updated?.id || rec.id);
          const nextEntry = String(nextRec?.manifest?.js || entryKey).split('?')[0].replace(/^\.\//, '');
          const nextVer = String(nextRec?.manifest?.version || updated?.version || '');
          const nextSize = nextRec?.files?.[nextEntry]?.data?.byteLength || 0;
          const isUpToDate = Boolean(prevVer && nextVer && prevVer === nextVer && prevSize === nextSize);
          return new Response(
            JSON.stringify({ isUpToDate, shortCommitHash: 'ota', version: nextVer, extensionName: rec.id }),
            { status: 200, headers: { 'Content-Type': 'application/json' } }
          );
        } catch (err) {
          return new Response(
            JSON.stringify({ error: err?.message || String(err) }),
            { status: 500, headers: { 'Content-Type': 'application/json' } }
          );
        }
      }

      if (isSameOrigin && pathname === '/api/backends/chat-completions/status') {
        const reqBody = await _safeReadJsonBody(input, init, null);
        if (reqBody && (reqBody.reverse_proxy || reqBody.custom_url)) {
          const base = String(reqBody.reverse_proxy || reqBody.custom_url || '').trim().replace(/\/+$/, '').replace(/\/chat\/completions$/i, '');
          const parsedCustomHdrs = _parseCustomIncludeHeaders(reqBody.custom_include_headers);
          const secretProf = reqBody.secret_id ? self.getApiProfileById?.(reqBody.secret_id) : null;
          let statusKey = secretProf ? String(secretProf.apiKey || '').trim() : String(reqBody.proxy_password || '').trim();
          if (!statusKey && !secretProf && self.apiConfig.baseUrl) {
            try {
              if (new URL(base).origin === new URL(String(self.apiConfig.baseUrl).trim()).origin) {
                statusKey = String(self.apiConfig.apiKey || '').trim();
              }
            } catch (_) {}
          }
          const needNormHdrs = typeof reqBody.custom_include_headers === 'string' && !reqBody.custom_include_headers.trim().startsWith('{') && Object.keys(parsedCustomHdrs).length > 0;
          const needInjectKey = Boolean(reqBody.secret_id) || (Boolean(statusKey) && !reqBody.proxy_password);
          let forwardInit = init;
          if (needNormHdrs || needInjectKey) {
            const normBody = { ...reqBody };
            if (needNormHdrs) normBody.custom_include_headers = JSON.stringify(parsedCustomHdrs);
            if (statusKey) normBody.proxy_password = statusKey;
            else if (secretProf) delete normBody.proxy_password;
            delete normBody.secret_id;
            forwardInit = { ...(init || {}), body: JSON.stringify(normBody) };
          }
          try {
            const serverRes = await origFetch(input, forwardInit);
            if (serverRes.status !== 404 && serverRes.status !== 405) return serverRes;
          } catch (err) {
            if (err?.name === 'AbortError' || init?.signal?.aborted) throw err;
          }
          const hdrs = { Accept: 'application/json' };
          if (statusKey) hdrs.Authorization = `Bearer ${statusKey}`;
          if (Object.keys(parsedCustomHdrs).length > 0) Object.assign(hdrs, parsedCustomHdrs);
          return origFetch(`${base}/models`, { method: 'GET', headers: hdrs, signal: init?.signal });
        }
        return new Response(
          JSON.stringify({ result: 'ok', online: Boolean(self.apiConfig.apiKey) }),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        );
      }

      if (isSameOrigin && pathname === '/api/backends/chat-completions/generate') {
        const _t0 = typeof performance !== "undefined" ? performance.now() : Date.now();
        let rawBodyText = typeof init?.body === 'string' ? init.body : '';
        if (!rawBodyText && input instanceof Request) {
          try { rawBodyText = await input.clone().text(); } catch (_) {}
        }
        const reqBody = rawBodyText ? JSON.parse(rawBodyText) : {};
        const srcType = String(reqBody.chat_completion_source || '').trim().toLowerCase();
        const endpointBySource = srcType === 'siliconflow'
          ? (reqBody.siliconflow_endpoint || PROVIDER_BASE_URLS.siliconflow)
          : srcType === 'minimax'
            ? (reqBody.minimax_endpoint || PROVIDER_BASE_URLS.minimax)
            : srcType === 'zai'
              ? (reqBody.zai_endpoint || PROVIDER_BASE_URLS.zai)
              : srcType === 'pollinations'
                ? (reqBody.pollinations_endpoint || PROVIDER_BASE_URLS.pollinations)
                : (PROVIDER_BASE_URLS[srcType] || '');
        const customOverride = String(
          reqBody.reverse_proxy ||
          (srcType && srcType !== 'custom' && endpointBySource ? endpointBySource : '') ||
          reqBody.custom_url ||
          ''
        ).trim();
        const rawBase = String(customOverride || self.apiConfig.baseUrl || '').trim().replace(/\/+$/, '');
        const isPrivateUpstream = /^https?:\/\/(localhost|127\.0\.0\.1|0\.0\.0\.0|\[::1\]|10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.)/i.test(rawBase);
        const parsedCustomHdrs = _parseCustomIncludeHeaders(reqBody.custom_include_headers);
        // 安全防线：若请求体指定了与主接口不同源的自定义 URL，严禁回退注入主 apiConfig.apiKey
        let canFallbackMainKey = !customOverride;
        if (customOverride && self.apiConfig.baseUrl) {
          try {
            canFallbackMainKey = new URL(rawBase).origin === new URL(String(self.apiConfig.baseUrl).trim()).origin;
          } catch (_) {
            canFallbackMainKey = false;
          }
        }
        const secretProf = reqBody.secret_id ? self.getApiProfileById?.(reqBody.secret_id) : null;
        const key = secretProf
          ? String(secretProf.apiKey || '').trim()
          : (reqBody.proxy_password || (canFallbackMainKey ? (self.apiConfig.apiKey || '') : ''));
        const parsedCustomBody = reqBody.use_custom_include_body !== false
          ? _parseCustomIncludeBody(reqBody.custom_include_body)
          : {};
        const needNormHdrs = typeof reqBody.custom_include_headers === 'string' && !reqBody.custom_include_headers.trim().startsWith('{') && Object.keys(parsedCustomHdrs).length > 0;
        const needNormBody = typeof reqBody.custom_include_body === 'string' && !reqBody.custom_include_body.trim().startsWith('{') && Object.keys(parsedCustomBody).length > 0;
        const needSecretRewrite = Boolean(reqBody.secret_id) || (Boolean(key) && !reqBody.proxy_password);
        let forwardInit = init;
        if (needNormHdrs || needNormBody || needSecretRewrite) {
          const normBody = { ...reqBody };
          if (needNormHdrs) normBody.custom_include_headers = JSON.stringify(parsedCustomHdrs);
          if (needNormBody) normBody.custom_include_body = JSON.stringify(parsedCustomBody);
          if (key) normBody.proxy_password = key;
          else if (secretProf) delete normBody.proxy_password;
          delete normBody.secret_id;
          forwardInit = { ...(init || {}), body: stringifyPreservingWireUnicode(normBody, rawBodyText) };
        }
        if (!isPrivateUpstream) {
          try {
            const serverRes = await origFetch(input, forwardInit);
            if (serverRes.status !== 404 && serverRes.status !== 405) return serverRes;
          } catch (err) {
            if (err?.name === 'AbortError' || init?.signal?.aborted) {
              const _dt = Math.round((typeof performance !== "undefined" ? performance.now() : Date.now()) - _t0);
              globalThis.__dlLogger?.audit?.("Proxy", `generate aborted after ${_dt}ms (signal/user)`, "warn");
              throw err;
            }
          }
        }
        const endpoint = /\/chat\/completions$/i.test(rawBase) ? rawBase : `${rawBase}/chat/completions`;
        const hdrs = { 'Content-Type': 'application/json' };
        const initAuth = _extractHeader(init?.headers, 'authorization') || (input instanceof Request ? _extractHeader(input.headers, 'authorization') : '');
        if (key) hdrs.Authorization = `Bearer ${key}`;
        else if (!secretProf && initAuth) hdrs.Authorization = initAuth;
        if (Object.keys(parsedCustomHdrs).length > 0) Object.assign(hdrs, parsedCustomHdrs);
        const upstream = { ...reqBody };
        if (srcType && srcType !== 'custom') {
          const mField = srcType === 'makersuite' ? 'google_model' : `${srcType}_model`;
          if (reqBody[mField]) upstream.model = String(reqBody[mField]);
        } else if (reqBody.custom_model && (!reqBody.model || reqBody._dl_main_gen)) {
          upstream.model = String(reqBody.custom_model);
        }
        for (const k of [
          'chat_completion_source', 'reverse_proxy', 'proxy_password', 'secret_id',
          'custom_url', 'custom_model', 'custom_include_headers', 'custom_include_body', 'use_custom_include_body', 'custom_exclude_body',
          'custom_prompt_post_processing', 'custom_model_id', 'stream_openai', 'type', '_dl_main_gen',
          'openai_model', 'claude_model', 'openrouter_model', 'google_model', 'vertexai_model',
          'deepseek_model', 'xai_model', 'groq_model', 'mistralai_model', 'cohere_model',
          'perplexity_model', 'chutes_model', 'siliconflow_model', 'siliconflow_endpoint',
          'minimax_model', 'minimax_endpoint', 'moonshot_model', 'fireworks_model', 'aimlapi_model',
          'electronhub_model', 'nanogpt_model', 'pollinations_model', 'pollinations_endpoint',
          'zai_model', 'zai_endpoint', 'workers_ai_model', 'workers_ai_account_id',
          'azure_base_url', 'azure_deployment_name', 'azure_api_version', 'azure_openai_model',
          'vertexai_auth_mode', 'vertexai_region', 'vertexai_express_project_id',
        ]) {
          delete upstream[k];
        }
        if (!Array.isArray(upstream.tools) || upstream.tools.length === 0) delete upstream.tool_choice;
        if (Object.keys(parsedCustomBody).length > 0) {
          Object.assign(upstream, parsedCustomBody);
        }
        delete upstream.custom_include_body;
        delete upstream.use_custom_include_body;
        if (typeof reqBody.custom_exclude_body === 'string' && reqBody.custom_exclude_body.trim()) {
          for (const exKey of reqBody.custom_exclude_body.split(/[,\r\n]+/).map((s) => s.trim()).filter(Boolean)) {
            delete upstream[exKey];
          }
        }
        globalThis.__dlLogger?.audit?.("Proxy", `generate fallback=direct endpoint=${endpoint} model=${upstream.model || ""} stream=${Boolean(upstream.stream)}`);
        return origFetch(endpoint, { method: 'POST', headers: hdrs, body: stringifyPreservingWireUnicode(upstream, rawBodyText), signal: init?.signal });
      }

      if (isSameOrigin && pathname === '/api/chats/export') {
        return new Response(
          JSON.stringify({ result: self.chat }),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        );
      }

      if (isSameOrigin && pathname === '/api/worldinfo/get') {
        const body = await _safeReadJsonBody(input, init, {});
        const data = await self.worldbook.exportWorldInfo(body.name);
        return new Response(JSON.stringify(data), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        });
      }

      if (isSameOrigin && pathname === '/api/worldinfo/edit') {
        const body = await _safeReadJsonBody(input, init, {});
        const name = body.name || self.worldbook.getCharWorldbookNames().primary;
        if (name && body.data) {
          const ctx = window.SillyTavern?.getContext?.();
          if (typeof ctx?.saveWorldInfo === 'function') {
            await ctx.saveWorldInfo(name, body.data);
          }
        }
        return new Response(JSON.stringify({ ok: true }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        });
      }

      if (isSameOrigin && pathname === '/api/characters/chats') {
        const prefix = `${self._ns || ''}dl_app_chat:`;
        const seen = new Set();
        const rows = [];
        const pushChatSummary = (chatId, summaryOrPayload) => {
          const cid = String(chatId || '').trim();
          if (!cid || seen.has(cid) || !summaryOrPayload) return;
          seen.add(cid);
          const msgs = Array.isArray(summaryOrPayload?.chat) ? summaryOrPayload.chat : null;
          const totalFloors = Number.isFinite(Number(summaryOrPayload?.totalFloors))
            ? Number(summaryOrPayload.totalFloors)
            : (msgs ? msgs.length : 0);
          const lastMes = typeof summaryOrPayload?.lastMes === 'string'
            ? summaryOrPayload.lastMes
            : (msgs && msgs.length > 0 && msgs[msgs.length - 1]?.mes ? String(msgs[msgs.length - 1].mes).slice(0, 200) : '');
          const fileName = cid.endsWith('.jsonl') ? cid : `${cid}.jsonl`;
          rows.push({
            file_name: fileName,
            file_id: cid,
            file_size: '',
            chat_items: totalFloors,
            mes: lastMes,
            last_mes: summaryOrPayload?.updatedAt ? new Date(summaryOrPayload.updatedAt).toISOString() : '',
          });
        };
        try {
          const store = target.__dlKvStore || self._kvStore || (typeof window !== 'undefined' ? window.__dlKvStore : null) || kvStore;
          const matchedKeys = typeof store?.keysWithPrefix === 'function'
            ? store.keysWithPrefix(prefix)
            : (typeof store?.keys === 'function' ? store.keys().filter((k) => typeof k === 'string' && k.startsWith(prefix)) : []);
          for (const k of matchedKeys) {
            const cid = k.slice(prefix.length);
            if (cid === self.chatId && Array.isArray(self.chat)) {
              pushChatSummary(cid, { chat: self.chat, updatedAt: Date.now() });
            } else {
              const summary = typeof store?.getChatSummary === 'function'
                ? store.getChatSummary(k)
                : store?.getSync?.(k, null);
              pushChatSummary(cid, summary);
            }
          }
        } catch (_) {}
        if (self.chatId) {
          pushChatSummary(self.chatId, { chat: self.chat, updatedAt: Date.now() });
        }
        return new Response(JSON.stringify(rows), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        });
      }

      if (isSameOrigin && (pathname === '/api/chats/get' || pathname === '/api/chats/group/get')) {
        const reqBody = await _safeReadJsonBody(input, init, {});
        const reqFile = String(reqBody?.file_name || '').trim().replace(/\.jsonl$/i, '');
        if (reqFile && reqFile !== self.chatId) {
          const store = target.__dlKvStore || self._kvStore || (typeof window !== 'undefined' ? window.__dlKvStore : null) || kvStore;
          const otherRec = typeof self.getHydratedChatRecord === 'function'
            ? await self.getHydratedChatRecord(reqFile)
            : await hydrateFullChatRecordAsync(store, `${self._ns || ''}dl_app_chat:${reqFile}`, {
                coldStore: self._coldVarsStore || coldVarsStore,
              });
          if (!otherRec || !Array.isArray(otherRec.chat)) {
            return new Response(JSON.stringify([]), {
              status: 200,
              headers: { 'Content-Type': 'application/json' },
            });
          }
          const otherHeader = {
            user_name: self.getUserName?.() || '你',
            character_name: self.charName || '斗罗宇宙',
            chat_metadata: {
              ...(otherRec.chatMetadata || {}),
              variables: otherRec.chatVariables || otherRec.chatMetadata?.variables || {},
            },
          };
          return new Response(JSON.stringify([otherHeader, ...otherRec.chat]), {
            status: 200,
            headers: { 'Content-Type': 'application/json' },
          });
        }
        const savedHeader = (self._lastSavedChatHeader && typeof self._lastSavedChatHeader === 'object')
          ? self._lastSavedChatHeader
          : {};
        const header = {
          ...savedHeader,
          user_name: savedHeader.user_name ?? (self.getUserName?.() || '你'),
          character_name: savedHeader.character_name ?? (self.charName || '斗罗宇宙'),
          chat_metadata: { ...(self.chatMetadata || {}), variables: self.chatVariables || {} },
        };
        const list = [header, ...(Array.isArray(self.chat) ? self.chat : [])];
        return new Response(JSON.stringify(list), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        });
      }

      if (isSameOrigin && pathname === '/api/chats/save') {
        try {
          const body = await _safeReadJsonBody(input, init, {});
          const arr = Array.isArray(body?.chat) ? body.chat : null;
          if (!arr) {
            return new Response(JSON.stringify({ error: "The request's body.chat is not an array." }), {
              status: 400,
              headers: { 'Content-Type': 'application/json' },
            });
          }
          const targetChatId = String(body?.file_name || '').trim().replace(/\.jsonl$/i, '');
          const hasHeader = arr.length > 0 && arr[0] && typeof arr[0] === 'object' && !('mes' in arr[0]);
          const headerObj = hasHeader ? arr[0] : {};
          const rawMsgs = hasHeader ? arr.slice(1) : arr;

          // 独立目标文件名（如故事神谕 Story Oracle 将小剧场 IF 平行线另存为新聊天）：
          // 严禁污染当前正在游玩的主存档 self.chat / self.chatMetadata，独立序列化写入 kvStore
          if (targetChatId && targetChatId !== self.chatId) {
            const store = target.__dlKvStore || self._kvStore || (typeof window !== 'undefined' ? window.__dlKvStore : null) || kvStore;
            const coldStore = self._coldVarsStore || coldVarsStore;
            const targetFullKey = `${self._ns || ''}dl_app_chat:${targetChatId}`;
            const normMsgs = rawMsgs.filter((m) => m && typeof m === 'object').map((m) => {
              const mes = String(m.mes ?? '');
              const swipes = Array.isArray(m.swipes) && m.swipes.length ? m.swipes.map((s) => String(s ?? '')) : [mes];
              const sId = Number.isInteger(Number(m.swipe_id)) && Number(m.swipe_id) >= 0 && Number(m.swipe_id) < swipes.length
                ? Number(m.swipe_id)
                : 0;
              return {
                ...m,
                name: String(m.name || (m.is_user ? (self.getUserName?.() || '你') : (self.charName || 'Assistant'))),
                is_user: Boolean(m.is_user),
                is_system: Boolean(m.is_system),
                mes,
                swipes,
                swipe_id: sId,
                variables: Array.isArray(m.variables) && m.variables.length
                  ? JSON.parse(JSON.stringify(m.variables))
                  : swipes.map(() => ({})),
                extra: m.extra && typeof m.extra === 'object' ? JSON.parse(JSON.stringify(m.extra)) : {},
              };
            });
            const metaCopy = headerObj.chat_metadata && typeof headerObj.chat_metadata === 'object'
              ? JSON.parse(JSON.stringify(headerObj.chat_metadata))
              : {};
            const varsCopy = metaCopy.variables && typeof metaCopy.variables === 'object'
              ? JSON.parse(JSON.stringify(metaCopy.variables))
              : {};
            if (typeof store?.putRawBatchAsync === 'function') {
              if (normMsgs.length > MVU_HOT_WINDOW_FLOORS) {
                await archiveColdMvuFloorsAsync(targetFullKey, normMsgs, coldStore);
              }
              await saveChatChunkedAsync(store, targetFullKey, {
                chat: normMsgs,
                chatVariables: varsCopy,
                chatMetadata: metaCopy,
                name: targetChatId,
                updatedAt: Date.now(),
              });
            } else {
              store?.set?.(targetFullKey, {
                chat: normMsgs,
                chatVariables: varsCopy,
                chatMetadata: metaCopy,
                name: targetChatId,
                updatedAt: Date.now(),
              }, 0);
            }
            await store?.flush?.();
            return new Response(JSON.stringify({ ok: true, result: 'ok' }), {
              status: 200,
              headers: { 'Content-Type': 'application/json' },
            });
          }

          if (hasHeader) {
            self._lastSavedChatHeader = { ...headerObj };
            const incomingMeta = headerObj.chat_metadata;
            if (incomingMeta && typeof incomingMeta === 'object') {
              if (!self.chatMetadata || typeof self.chatMetadata !== 'object') {
                self.chatMetadata = {};
              }
              for (const k of Object.keys(self.chatMetadata)) {
                if (k !== 'variables' && !(k in incomingMeta)) delete self.chatMetadata[k];
              }
              for (const [k, v] of Object.entries(incomingMeta)) {
                if (k === 'variables') {
                  if (v && typeof v === 'object') self.chatVariables = v;
                } else {
                  self.chatMetadata[k] = v;
                }
              }
              self._ensureChatMetadataBridge?.();
            }
          }
          self.saveChat?.();
          return new Response(JSON.stringify({ ok: true, result: 'ok' }), {
            status: 200,
            headers: { 'Content-Type': 'application/json' },
          });
        } catch (err) {
          return new Response(JSON.stringify({ ok: false, error: err?.message || String(err) }), {
            status: 500,
            headers: { 'Content-Type': 'application/json' },
          });
        }
      }

      if (isSameOrigin && pathname === '/api/settings/get') {
        const worldNames = typeof self.worldbook?.getWorldbookNames === 'function'
          ? self.worldbook.getWorldbookNames()
          : (typeof self.worldbook?.listWorldbooks === 'function' ? self.worldbook.listWorldbooks() : []);
        return new Response(
          JSON.stringify({
            world_names: Array.isArray(worldNames) ? worldNames.map(String) : [],
            settings: JSON.stringify({ extension_settings: self.extensionSettings || {} }),
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        );
      }

      if (isSameOrigin && pathname === '/api/settings/save') {
        const body = await _safeReadJsonBody(input, init, {});
        if (body?.extension_settings && typeof body.extension_settings === 'object') {
          if (!self.extensionSettings || typeof self.extensionSettings !== 'object') {
            self.extensionSettings = {};
          }
          Object.assign(self.extensionSettings, body.extension_settings);
        }
        try { target.saveSettingsDebounced?.(); } catch (_) {}
        return new Response(JSON.stringify({ ok: true, result: 'ok' }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        });
      }

      if (isSameOrigin && pathname === '/api/images/upload') {
        const body = await _safeReadJsonBody(input, init, {});
        const bypassFallback = shouldBypassServerUploadFallback();
        const dir = sanitizeImageFolder(body.ch_name) || 'douluo';
        const rawFmt = String(body.format || 'webp').toLowerCase().trim();
        const fmt = ['webp', 'png', 'jpeg', 'jpg', 'gif', 'avif', 'mp4', 'webm'].includes(rawFmt) ? rawFmt : 'webp';
        const rawFname = String(body.filename || `img_${Date.now()}`).replace(/[\\/:*?"<>|\x00-\x1f]/g, '_').replace(/\.{2,}/g, '_').replace(/^\.+|\.+$/g, '') || `img_${Date.now()}`;
        const fname = rawFname.replace(new RegExp(`\\.${fmt}$`, 'i'), '') || `img_${Date.now()}`;
        const isVideoFmt = fmt === 'mp4' || fmt === 'webm';
        const mime = isVideoFmt ? `video/${fmt}` : `image/${fmt === 'jpg' ? 'jpeg' : fmt}`;
        const rawImg = String(body.image || '');
        let cleanB64 = rawImg;
        if (/^data:/i.test(rawImg)) {
          const commaIdx = rawImg.indexOf(',');
          if (commaIdx < 0) {
            return new Response(JSON.stringify({ error: 'Invalid data URL: missing comma separator' }), {
              status: 400,
              headers: { 'Content-Type': 'application/json' },
            });
          }
          cleanB64 = rawImg.slice(commaIdx + 1);
        }
        const dataUrl = `data:${mime};base64,${cleanB64}`;
        const virtualPath = `user/images/${dir}/${fname}.${fmt}`;
        const storedInIdb = await _idbPutImage({
          path: virtualPath,
          folder: dir,
          filename: `${fname}.${fmt}`,
          mime,
          dataUrl,
          updatedAt: Date.now(),
        });
        if (!storedInIdb) {
          try {
            localStorage.setItem(IMAGE_STORE_PREFIX + virtualPath, dataUrl);
          } catch (lsErr) {
            console.warn('[LocalApiProxy] fallback localStorage image write failed:', virtualPath, lsErr);
          }
        }
        // 在外部酒馆后端（!bypassFallback）或 Android 原生 LocalAssetServer（isNativeAndroid）时同步落盘，
        // 避免 Service Worker 未就绪或未拦截 <img> 子资源时 /user/images/... 返回 404
        if (!bypassFallback || isNativeAndroid()) {
          try {
            const serverRes = await origFetch(input instanceof Request ? input.clone() : input, {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({ image: cleanB64, format: fmt, ch_name: dir, filename: fname }),
            });
            if (serverRes.ok && !bypassFallback) return serverRes;
          } catch (_) {}
        }
        return new Response(JSON.stringify({ path: virtualPath }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        });
      }

      if (isSameOrigin && pathname === '/api/images/list') {
        const body = await _safeReadJsonBody(input, init, {});
        if (!shouldBypassServerUploadFallback()) {
          try {
            const serverRes = await origFetch(input instanceof Request ? input.clone() : input, init);
            if (serverRes.ok) return serverRes;
          } catch (_) {}
        }
        const cleanFolder = sanitizeImageFolder(body.folder);
        const prefix = cleanFolder ? `user/images/${cleanFolder}/` : 'user/images/';
        const nameSet = new Set(await _idbListImages(prefix));
        try {
          const lsPrefix = IMAGE_STORE_PREFIX + prefix;
          for (let i = 0; i < localStorage.length; i++) {
            const k = localStorage.key(i);
            if (k && k.startsWith(lsPrefix)) {
              const name = k.slice(lsPrefix.length);
              if (name && !name.includes('/')) nameSet.add(name);
            }
          }
        } catch (_) {}
        return new Response(JSON.stringify([...nameSet]), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        });
      }

      if (isSameOrigin && pathname === '/api/images/delete') {
        try {
          const body = init?.body ? JSON.parse(init.body) : {};
          if (body?.path) {
            const normPath = String(body.path).replace(/^\/+/, '');
            await _idbDeleteImage(normPath);
            try { localStorage.removeItem(IMAGE_STORE_PREFIX + normPath); } catch (_) {}
          }
        } catch (_) {}
        try {
          const serverRes = await origFetch(input, init);
          if (serverRes.ok) return serverRes;
        } catch (_) {}
        return new Response(JSON.stringify({ ok: true }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        });
      }

      if (isSameOrigin && pathname.startsWith('/user/images/')) {
        const normRes = _safeNormalizeRelPath(pathname);
        if (!normRes.ok || !normRes.path.startsWith('user/images/')) {
          return new Response('Invalid image path', { status: 400 });
        }
        const normPath = normRes.path;
        const methodU = String(init?.method || (input instanceof Request ? input.method : 'GET')).toUpperCase();
        const idbRec = await _idbGetImage(normPath);
        if (idbRec?.dataUrl) {
          return _dataUrlToResponse(idbRec.dataUrl, methodU === 'HEAD');
        }
        try {
          const lsData = localStorage.getItem(IMAGE_STORE_PREFIX + normPath);
          if (lsData) return _dataUrlToResponse(lsData, methodU === 'HEAD');
        } catch (_) {}
        if (shouldBypassServerUploadFallback()) {
          return new Response('Image not found', { status: 404 });
        }
      }

      if (isSameOrigin && pathname === '/api/files/upload') {
        const body = await _safeReadJsonBody(input, init, {});
        if (!shouldBypassServerUploadFallback()) {
          try {
            const serverRes = await origFetch(input instanceof Request ? input.clone() : input, init);
            if (serverRes.ok) return serverRes;
          } catch (_) {}
        }
        const rawName = String(body.name || `file_${Date.now()}.bin`).replace(/[^a-zA-Z0-9_.-]/g, '_').replace(/\.{2,}/g, '_').replace(/^\.+|\.+$/g, '') || `file_${Date.now()}.bin`;
        const virtualPath = `user/files/${rawName}`;
        const rawData = typeof body.data === 'string' ? body.data : '';
        const dataUrl = rawData.startsWith('data:') ? rawData : `data:application/octet-stream;base64,${rawData}`;
        const storedInIdb = await _idbPutImage({
          path: virtualPath,
          folder: 'files',
          filename: rawName,
          mime: 'application/octet-stream',
          dataUrl,
          updatedAt: Date.now(),
        });
        if (!storedInIdb) {
          try { localStorage.setItem(IMAGE_STORE_PREFIX + virtualPath, dataUrl); } catch (lsErr) {
            console.warn('[LocalApiProxy] fallback localStorage file write failed:', virtualPath, lsErr);
          }
        }
        return new Response(JSON.stringify({ path: `/${virtualPath}`, name: rawName }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        });
      }

      if (isSameOrigin && pathname === '/api/files/delete') {
        const body = await _safeReadJsonBody(input, init, {});
        if (!shouldBypassServerUploadFallback()) {
          try {
            const serverRes = await origFetch(input instanceof Request ? input.clone() : input, init);
            if (serverRes.ok) return serverRes;
          } catch (_) {}
        }
        const rawPath = String(body.path || body.name || '').replace(/^\/+/, '');
        const normPath = rawPath.startsWith('user/files/') ? rawPath : `user/files/${rawPath}`;
        await _idbDeleteImage(normPath);
        try { localStorage.removeItem(IMAGE_STORE_PREFIX + normPath); } catch (_) {}
        return new Response(JSON.stringify({ ok: true }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        });
      }

      if (isSameOrigin && pathname === '/api/files/sanitize-filename') {
        const body = await _safeReadJsonBody(input, init, {});
        const safeName = String(body.fileName || '')
          .replace(/[\\/:*?"<>|\x00-\x1f]/g, '_')
          .replace(/\.{2,}/g, '_')
          .replace(/^\.+|\.+$/g, '');
        return new Response(JSON.stringify({ fileName: safeName }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        });
      }

      if (isSameOrigin && pathname === '/api/files/verify') {
        const body = await _safeReadJsonBody(input, init, {});
        if (!Array.isArray(body?.urls)) {
          return new Response('No URLs specified', { status: 400 });
        }
        const verified = {};
        for (const rawUrl of body.urls) {
          const cleaned = String(rawUrl || '').trim().split(/[?#]/)[0].replace(/^\/+/, '');
          const normPath = cleaned.startsWith('user/files/') ? cleaned : `user/files/${cleaned}`;
          const idbRec = await _idbGetImage(normPath);
          let exists = Boolean(idbRec?.dataUrl);
          if (!exists) {
            try {
              exists = Boolean(localStorage.getItem(IMAGE_STORE_PREFIX + normPath));
            } catch (_) {}
          }
          verified[rawUrl] = exists;
        }
        return new Response(JSON.stringify(verified), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        });
      }

      if (isSameOrigin && pathname === '/api/avatars/get') {
        const names = await _idbListImages('user/avatars/');
        return new Response(JSON.stringify(names), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        });
      }

      if (isSameOrigin && pathname === '/api/avatars/upload') {
        try {
          let filename = `avatar_${Date.now()}.png`;
          let dataUrl = '';
          const rawBody = init?.body;
          if (typeof FormData !== 'undefined' && rawBody instanceof FormData) {
            const overwrite = rawBody.get('overwrite_name');
            const fileObj = rawBody.get('avatar') || rawBody.get('file');
            if (overwrite) filename = String(overwrite).replace(/[\\/:*?"<>|]/g, '_');
            else if (fileObj?.name) filename = String(fileObj.name).replace(/[\\/:*?"<>|]/g, '_');
            if (fileObj && typeof fileObj.arrayBuffer === 'function') {
              const ab = await fileObj.arrayBuffer();
              const mime = fileObj.type || 'image/png';
              dataUrl = `data:${mime};base64,${_bytesToBase64(new Uint8Array(ab))}`;
            }
          } else {
            const jBody = await _safeReadJsonBody(input, init, {});
            if (jBody.overwrite_name || jBody.name) {
              filename = String(jBody.overwrite_name || jBody.name).replace(/[\\/:*?"<>|]/g, '_');
            }
            const rawImg = String(jBody.avatar || jBody.data || jBody.image || '');
            if (rawImg) {
              dataUrl = rawImg.startsWith('data:') ? rawImg : `data:image/png;base64,${rawImg}`;
            }
          }
          if (!dataUrl) return new Response('Is not a valid image', { status: 400 });
          const virtualPath = `user/avatars/${filename}`;
          await _idbPutImage({
            path: virtualPath,
            folder: 'avatars',
            filename,
            mime: 'image/png',
            dataUrl,
            updatedAt: Date.now(),
          });
          return new Response(JSON.stringify({ path: filename }), {
            status: 200,
            headers: { 'Content-Type': 'application/json' },
          });
        } catch (err) {
          return new Response(err?.message || 'Avatar upload error', { status: 400 });
        }
      }

      if (isSameOrigin && pathname === '/api/avatars/delete') {
        const body = await _safeReadJsonBody(input, init, {});
        const av = String(body?.avatar || '').replace(/[\\/:*?"<>|]/g, '_');
        if (!av) return new Response('', { status: 400 });
        await _idbDeleteImage(`user/avatars/${av}`);
        return new Response(JSON.stringify({ result: 'ok' }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        });
      }

      if (isSameOrigin && (pathname.startsWith('/User Avatars/') || pathname.startsWith('/User%20Avatars/') || pathname.startsWith('/user/avatars/'))) {
        const fname = decodeURIComponent(pathname.split('/').pop() || '');
        const rec = fname ? await _idbGetImage(`user/avatars/${fname}`) : null;
        if (rec?.dataUrl) return _dataUrlToResponse(rec.dataUrl, false);
      }

      // SillyTavern 1.19.1 /api/secrets/* 兼容层（供智绘姬 st-chatu8 等插件存取密钥状态）
      if (isSameOrigin && pathname.startsWith('/api/secrets/')) {
        const store = target.__dlKvStore || (typeof window !== 'undefined' ? window.__dlKvStore : null) || kvStore;
        const readAllSecrets = () => {
          const raw = store?.getSync?.(SECRETS_KV_KEY, null);
          return (raw && typeof raw === 'object') ? JSON.parse(JSON.stringify(raw)) : {};
        };
        const writeAllSecrets = (obj) => {
          store?.set?.(SECRETS_KV_KEY, obj, 50);
        };
        const sub = pathname.slice('/api/secrets/'.length);
        const body = await _safeReadJsonBody(input, init, {});
        const secrets = readAllSecrets();

        if (sub === 'settings') {
          return new Response(JSON.stringify({ allowKeysExposure: true }), {
            status: 200,
            headers: { 'Content-Type': 'application/json' },
          });
        }
        if (sub === 'read') {
          const masked = {};
          for (const [k, list] of Object.entries(secrets)) {
            if (!Array.isArray(list) || !list.length) continue;
            masked[k] = list.map((item) => ({
              id: item.id,
              value: item.value ? '*'.repeat(Math.max(3, String(item.value).length - 3)) + String(item.value).slice(-3) : '',
              label: item.label || k,
              active: Boolean(item.active),
            }));
          }
          return new Response(JSON.stringify(masked), {
            status: 200,
            headers: { 'Content-Type': 'application/json' },
          });
        }
        if (sub === 'write') {
          const { key, value, label } = body;
          if (!key || typeof value !== 'string') return new Response('Invalid key or value', { status: 400 });
          const list = Array.isArray(secrets[key]) ? secrets[key] : [];
          for (const item of list) item.active = false;
          const id = `sec_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 7)}`;
          list.push({ id, value, label: label || key, active: true });
          secrets[key] = list;
          writeAllSecrets(secrets);
          return new Response(JSON.stringify({ id }), {
            status: 200,
            headers: { 'Content-Type': 'application/json' },
          });
        }
        if (sub === 'find') {
          const list = Array.isArray(secrets[body?.key]) ? secrets[body.key] : [];
          const hit = body?.id ? list.find((x) => x.id === body.id) : (list.find((x) => x.active) || list[0]);
          if (!hit) return new Response('', { status: 404 });
          return new Response(JSON.stringify({ value: hit.value }), {
            status: 200,
            headers: { 'Content-Type': 'application/json' },
          });
        }
        if (sub === 'view') {
          const flat = {};
          for (const [k, list] of Object.entries(secrets)) {
            const hit = Array.isArray(list) ? (list.find((x) => x.active) || list[0]) : null;
            if (hit) flat[k] = hit.value;
          }
          return new Response(JSON.stringify(flat), {
            status: 200,
            headers: { 'Content-Type': 'application/json' },
          });
        }
        if (sub === 'delete') {
          const { key, id } = body;
          if (!key) return new Response('Key required', { status: 400 });
          if (Array.isArray(secrets[key])) {
            secrets[key] = id ? secrets[key].filter((x) => x.id !== id) : [];
            if (secrets[key].length && !secrets[key].some((x) => x.active)) secrets[key][0].active = true;
            writeAllSecrets(secrets);
          }
          return new Response(null, { status: 204 });
        }
        if (sub === 'rotate') {
          const list = Array.isArray(secrets[body?.key]) ? secrets[body.key] : [];
          for (const item of list) item.active = item.id === body?.id;
          writeAllSecrets(secrets);
          return new Response(null, { status: 204 });
        }
        if (sub === 'rename') {
          const list = Array.isArray(secrets[body?.key]) ? secrets[body.key] : [];
          const hit = list.find((x) => x.id === body?.id);
          if (hit && body?.label) hit.label = String(body.label);
          writeAllSecrets(secrets);
          return new Response(null, { status: 204 });
        }
      }

      // SillyTavern 1.19.1 /api/novelai/* 兼容代理（智绘姬酒馆端模式生图与 ZIP 自动解包）
      if (isSameOrigin && (pathname === '/api/novelai/status' || pathname === '/api/novelai/generate-image')) {
        const store = target.__dlKvStore || (typeof window !== 'undefined' ? window.__dlKvStore : null) || kvStore;
        const body = await _safeReadJsonBody(input, init, {});
        const secrets = store?.getSync?.(SECRETS_KV_KEY, null) || {};
        const naiList = Array.isArray(secrets.api_key_novel) ? secrets.api_key_novel : [];
        const naiKey = String(body?.key || body?.token || (naiList.find((x) => x.active) || naiList[0])?.value || '').trim();
        if (!naiKey) {
          return new Response('NovelAI Access Token is missing.', { status: 400 });
        }
        if (pathname === '/api/novelai/status') {
          try {
            const stRes = await origFetch('https://api.novelai.net/user/subscription', {
              method: 'GET',
              headers: { Authorization: `Bearer ${naiKey}` },
              signal: init?.signal,
            });
            return stRes;
          } catch (err) {
            return new Response(
              JSON.stringify({ error: err?.message || String(err) || 'NovelAI status request failed' }),
              { status: 502, headers: { 'Content-Type': 'application/json' } }
            );
          }
        }
        try {
          const model = body.model ?? 'nai-diffusion-3';
          const isV4Plus = /nai-diffusion-(?:4|5)/i.test(model);
          const parameters = {
            params_version: 3,
            prefer_brownian: true,
            negative_prompt: body.negative_prompt ?? '',
            height: body.height ?? 1024,
            width: body.width ?? 1024,
            scale: body.scale ?? 6,
            seed: Number(body.seed) >= 0 ? Number(body.seed) : Math.floor(Math.random() * 9999999999),
            sampler: body.sampler ?? 'k_euler_ancestral',
            steps: body.steps ?? 28,
            n_samples: 1,
            ucPreset: body.ucPreset ?? 0,
            qualityToggle: Boolean(body.qualityToggle),
            add_original_image: Boolean(body.add_original_image),
            controlnet_strength: body.controlnet_strength ?? 1,
            dynamic_thresholding: Boolean(body.decrisper ?? body.dynamic_thresholding),
            legacy: false,
            sm: Boolean(body.sm),
            sm_dyn: Boolean(body.sm_dyn),
            uncond_scale: 1,
          };
          const noiseSchedule = body.noise_schedule || body.scheduler;
          if (typeof noiseSchedule === 'string' && noiseSchedule.trim()) {
            parameters.noise_schedule = noiseSchedule.trim();
          }
          for (const extraKey of [
            'v4_prompt', 'v4_negative_prompt', 'characterPrompts', 'use_coords',
            'reference_image_multiple', 'reference_information_extracted_multiple', 'reference_strength_multiple',
            'director_reference_images', 'director_reference_descriptions', 'director_reference_information_extracted',
            'director_reference_strength_values', 'director_reference_secondary_strength_values',
            'image', 'mask', 'strength', 'noise', 'extra_noise_seed',
            'tag_hint_uc_preset', 'tag_hint_qt', 'straight_alpha', 'use_new_shared_trial', 'stream',
          ]) {
            if (body[extraKey] !== undefined) parameters[extraKey] = body[extraKey];
          }
          if (isV4Plus && !parameters.v4_prompt) {
            parameters.v4_prompt = {
              caption: { base_caption: body.prompt ?? '', char_captions: [] },
              use_coords: false,
              use_order: true,
            };
            parameters.v4_negative_prompt = {
              caption: { base_caption: body.negative_prompt ?? '', char_captions: [] },
            };
          }
          const rawNaiBase = String(body.api_url || 'https://image.novelai.net').trim().replace(/\/+$/, '');
          const naiEndpoint = /\/ai\/generate-image$/i.test(rawNaiBase)
            ? rawNaiBase
            : `${rawNaiBase}/ai/generate-image`;
          const genRes = await origFetch(naiEndpoint, {
            method: 'POST',
            headers: {
              Authorization: `Bearer ${naiKey}`,
              'Content-Type': 'application/json',
            },
            body: JSON.stringify({
              action: body.action || 'generate',
              input: body.prompt ?? '',
              model,
              parameters,
            }),
            signal: init?.signal,
          });
          if (!genRes.ok) {
            const errTxt = await genRes.text().catch(() => '');
            return new Response(errTxt || 'NovelAI error', { status: genRes.status });
          }
          const resCt = String(genRes.headers?.get?.('content-type') || '').toLowerCase();
          const rawBuf = await genRes.arrayBuffer();
          const u8 = new Uint8Array(rawBuf);

          // 1) JSON 响应（如中转返回 { images: [...] }）直接透传
          if (resCt.includes('application/json') || (u8.length > 1 && (u8[0] === 0x7b || u8[0] === 0x5b))) {
            const rawText = new TextDecoder('utf-8').decode(u8);
            try {
              const parsedJson = JSON.parse(rawText);
              if (parsedJson && typeof parsedJson === 'object') {
                return new Response(rawText, {
                  status: 200,
                  headers: { 'Content-Type': 'application/json; charset=utf-8' },
                });
              }
            } catch (_) {}
          }

          // 2) ZIP 压缩包（PK\x03\x04 魔数）走解包
          let imgB64 = null;
          if (u8.length >= 4 && u8[0] === 0x50 && u8[1] === 0x4b && u8[2] === 0x03 && u8[3] === 0x04) {
            imgB64 = await _extractFirstImageFromZipBuffer(rawBuf);
          } else {
            // 3) 原始二进制图像（PNG / JPEG / WebP）直接转 base64
            const isRawPng = u8.length >= 8 && u8[0] === 0x89 && u8[1] === 0x50 && u8[2] === 0x4e && u8[3] === 0x47;
            const isRawJpeg = u8.length >= 3 && u8[0] === 0xff && u8[1] === 0xd8 && u8[2] === 0xff;
            const isRawWebp = u8.length >= 12
              && u8[0] === 0x52 && u8[1] === 0x49 && u8[2] === 0x46 && u8[3] === 0x46
              && u8[8] === 0x57 && u8[9] === 0x45 && u8[10] === 0x42 && u8[11] === 0x50;
            if (isRawPng || isRawJpeg || isRawWebp) {
              imgB64 = _bytesToBase64(u8);
            } else {
              // 4) msgpack 流内嵌 PNG / WebP 魔数扫描提取（多帧流式响应取最后一帧完整 PNG）
              const lastPng = _extractLastCompletePngFromBytes(u8);
              if (lastPng) {
                imgB64 = _bytesToBase64(lastPng);
              } else {
                for (let i = 0; i <= u8.length - 12; i++) {
                  if (
                    u8[i] === 0x52 && u8[i + 1] === 0x49 && u8[i + 2] === 0x46 && u8[i + 3] === 0x46
                    && u8[i + 8] === 0x57 && u8[i + 9] === 0x45 && u8[i + 10] === 0x42 && u8[i + 11] === 0x50
                  ) {
                    const riffSize = (u8[i + 4] | (u8[i + 5] << 8) | (u8[i + 6] << 16) | (u8[i + 7] << 24)) >>> 0;
                    const webpEnd = Math.min(u8.length, i + 8 + riffSize);
                    imgB64 = _bytesToBase64(u8.subarray(i, webpEnd > i + 12 ? webpEnd : u8.length));
                    break;
                  }
                }
              }
            }
          }
          if (!imgB64) {
            return new Response('NovelAI response contained no image', { status: 500 });
          }
          return new Response(imgB64, {
            status: 200,
            headers: { 'Content-Type': 'text/plain; charset=utf-8' },
          });
        } catch (err) {
          return new Response(err?.message || String(err), { status: 500 });
        }
      }

      // SillyTavern 1.19.1 /api/sd/comfy/* 与 /api/sd/* 兼容层（支持 ComfyUI / SD WebUI 直连转发与工作流存储）
      if (isSameOrigin && pathname.startsWith('/api/sd/comfy/')) {
        const sub = pathname.slice('/api/sd/comfy/'.length);
        const body = await _safeReadJsonBody(input, init, {});
        const store = target.__dlKvStore || (typeof window !== 'undefined' ? window.__dlKvStore : null) || kvStore;
        const getWfs = () => {
          const raw = store?.getSync?.(COMFY_WF_KV_KEY, null);
          return (raw && typeof raw === 'object') ? { ...raw } : {};
        };
        if (sub === 'workflows') {
          return new Response(JSON.stringify(Object.keys(getWfs()).sort()), {
            status: 200, headers: { 'Content-Type': 'application/json' },
          });
        }
        if (sub === 'workflow') {
          const wfs = getWfs();
          const wf = wfs[String(body.file_name || '')] || '{}';
          return new Response(JSON.stringify(wf), {
            status: 200, headers: { 'Content-Type': 'application/json' },
          });
        }
        if (sub === 'save-workflow') {
          const wfs = getWfs();
          const fn = String(body.file_name || 'Default_Comfy_Workflow.json');
          wfs[fn] = typeof body.workflow === 'string' ? body.workflow : JSON.stringify(body.workflow || {});
          store?.set?.(COMFY_WF_KV_KEY, wfs, 50);
          return new Response(JSON.stringify(Object.keys(wfs).sort()), {
            status: 200, headers: { 'Content-Type': 'application/json' },
          });
        }
        if (sub === 'delete-workflow') {
          const wfs = getWfs();
          delete wfs[String(body.file_name || '')];
          store?.set?.(COMFY_WF_KV_KEY, wfs, 50);
          return new Response('', { status: 200 });
        }
        const comfyBase = String(body.url || '').trim().replace(/\/+$/, '');
        if (!comfyBase) return new Response('Missing ComfyUI URL', { status: 400 });
        try {
          if (sub === 'ping') {
            const r = await origFetch(`${comfyBase}/system_stats`, { signal: init?.signal });
            return new Response('', { status: r.ok ? 200 : 500 });
          }
          if (sub === 'samplers' || sub === 'schedulers' || sub === 'models' || sub === 'vaes') {
            const r = await origFetch(`${comfyBase}/object_info`, { signal: init?.signal });
            if (!r.ok) return new Response('', { status: 500 });
            const data = await r.json();
            let out = [];
            if (sub === 'samplers') out = data?.KSampler?.input?.required?.sampler_name?.[0] || [];
            else if (sub === 'schedulers') out = data?.KSampler?.input?.required?.scheduler?.[0] || [];
            else if (sub === 'vaes') out = data?.VAELoader?.input?.required?.vae_name?.[0] || [];
            else if (sub === 'models') {
              const ckpts = (data?.CheckpointLoaderSimple?.input?.required?.ckpt_name?.[0] || []).map((it) => ({ value: it, text: it }));
              const unets = (data?.UNETLoader?.input?.required?.unet_name?.[0] || []).map((it) => ({ value: it, text: `UNet: ${it}` }));
              const ggufs = (data?.UnetLoaderGGUF?.input?.required?.unet_name?.[0] || []).map((it) => ({ value: it, text: `GGUF: ${it}` }));
              out = [...ckpts, ...unets, ...ggufs];
            }
            return new Response(JSON.stringify(out), {
              status: 200, headers: { 'Content-Type': 'application/json' },
            });
          }
          if (sub === 'generate') {
            let parsedPrompt = body.prompt;
            if (typeof parsedPrompt === 'string') {
              try { parsedPrompt = JSON.parse(parsedPrompt); } catch (_) {}
            }
            let comfyBodyStr;
            if (parsedPrompt && typeof parsedPrompt === 'object' && !Array.isArray(parsedPrompt)) {
              comfyBodyStr = Object.prototype.hasOwnProperty.call(parsedPrompt, 'prompt')
                ? JSON.stringify(parsedPrompt)
                : JSON.stringify({ prompt: parsedPrompt });
            } else {
              comfyBodyStr = typeof body.prompt === 'string' ? body.prompt : JSON.stringify({ prompt: {} });
            }
            const pRes = await origFetch(`${comfyBase}/prompt`, {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: comfyBodyStr,
              signal: init?.signal,
            });
            if (!pRes.ok) {
              const t = await pRes.text().catch(() => '');
              return new Response(t || 'ComfyUI prompt failed', { status: 500 });
            }
            const pData = await pRes.json().catch(() => null);
            if (!pData || typeof pData.prompt_id !== 'string' || !pData.prompt_id.trim()) {
              return new Response(
                JSON.stringify({
                  error: pData?.error || 'ComfyUI /prompt response missing prompt_id',
                  ...(pData?.node_errors !== undefined ? { node_errors: pData.node_errors } : {}),
                }),
                { status: 502, headers: { 'Content-Type': 'application/json' } }
              );
            }
            const pid = pData.prompt_id.trim();
            let item = null;
            for (let poll = 0; poll < 1800; poll++) {
              if (init?.signal?.aborted) throw new DOMException('Aborted', 'AbortError');
              const hRes = await origFetch(`${comfyBase}/history/${pid}`, { signal: init?.signal });
              if (hRes.ok) {
                const hJson = await hRes.json();
                if (hJson && hJson[pid]) { item = hJson[pid]; break; }
              }
              await new Promise((r) => setTimeout(r, 200));
            }
            if (!item || item.status?.status_str === 'error') {
              return new Response('ComfyUI generation did not succeed.', { status: 500 });
            }
            const outputs = Object.values(item.outputs || {});
            const imgInfo = outputs.flatMap((o) => o?.images || []).concat(outputs.flatMap((o) => o?.gifs || [])).concat(outputs.flatMap((o) => o?.videos || []))[0];
            if (!imgInfo) return new Response('ComfyUI returned no media output.', { status: 500 });
            const qs = new URLSearchParams({
              filename: imgInfo.filename || '',
              subfolder: imgInfo.subfolder || '',
              type: imgInfo.type || 'output',
            });
            const vRes = await origFetch(`${comfyBase}/view?${qs.toString()}`, { signal: init?.signal });
            if (!vRes.ok) return new Response('ComfyUI view failed', { status: 500 });
            const buf = await vRes.arrayBuffer();
            const rawFilename = String(imgInfo.filename || '').trim();
            const dotIdx = rawFilename.lastIndexOf('.');
            const ext = (dotIdx > 0 && dotIdx < rawFilename.length - 1)
              ? rawFilename.slice(dotIdx + 1).toLowerCase()
              : 'png';
            return new Response(JSON.stringify({ format: ext, data: _bytesToBase64(new Uint8Array(buf)) }), {
              status: 200, headers: { 'Content-Type': 'application/json' },
            });
          }
        } catch (err) {
          return new Response(err?.message || String(err), { status: 500 });
        }
      }

      if (isSameOrigin && pathname.startsWith('/api/sd/')) {
        const sub = pathname.slice('/api/sd/'.length);
        const body = await _safeReadJsonBody(input, init, {});
        const sdBase = String(body.url || '').trim().replace(/\/+$/, '');
        if (!sdBase) return new Response('Missing SD WebUI URL', { status: 400 });
        const hdrs = { 'Content-Type': 'application/json' };
        if (body.auth) {
          hdrs.Authorization = `Basic ${_bytesToBase64(new TextEncoder().encode(String(body.auth)))}`;
        }
        try {
          if (sub === 'ping') {
            const r = await origFetch(`${sdBase}/sdapi/v1/options`, { headers: hdrs, signal: init?.signal });
            return new Response('', { status: r.ok ? 200 : 500 });
          }
          if (sub === 'get-model') {
            const r = await origFetch(`${sdBase}/sdapi/v1/options`, { headers: hdrs, signal: init?.signal });
            const d = await r.json();
            return new Response(d?.sd_model_checkpoint || '', { status: 200 });
          }
          if (sub === 'set-model') {
            const r = await origFetch(`${sdBase}/sdapi/v1/options`, {
              method: 'POST', headers: hdrs, body: JSON.stringify({ sd_model_checkpoint: body.model }), signal: init?.signal,
            });
            return new Response('', { status: r.ok ? 200 : 500 });
          }
          const mapEndpoint = {
            models: '/sdapi/v1/sd-models',
            samplers: '/sdapi/v1/samplers',
            schedulers: '/sdapi/v1/schedulers',
            vaes: '/sdapi/v1/sd-vae',
            upscalers: '/sdapi/v1/upscalers',
          }[sub];
          if (mapEndpoint) {
            const r = await origFetch(`${sdBase}${mapEndpoint}`, { headers: hdrs, signal: init?.signal });
            const d = await r.json();
            const mapped = sub === 'models'
              ? (d || []).map((x) => ({ value: x.title, text: x.model_name || x.title }))
              : (d || []).map((x) => x.model_name || x.label || x.name || x);
            return new Response(JSON.stringify(mapped), {
              status: 200, headers: { 'Content-Type': 'application/json' },
            });
          }
          if (sub === 'generate') {
            const r = await origFetch(`${sdBase}/sdapi/v1/txt2img`, {
              method: 'POST', headers: hdrs, body: JSON.stringify(body), signal: init?.signal,
            });
            return r;
          }
        } catch (err) {
          return new Response(err?.message || String(err), { status: 500 });
        }
      }

      if (isSameOrigin && pathname.startsWith('/characters/chatu8_config/')) {
        return new Response('', { status: 404, statusText: 'Not Found' });
      }

      if (isSameOrigin && pathname.startsWith('/user/files/')) {
        const normPath = decodeURIComponent(pathname.replace(/^\/+/, ''));
        const methodU = String(init?.method || (input instanceof Request ? input.method : 'GET')).toUpperCase();
        const idbRec = await _idbGetImage(normPath);
        if (idbRec?.dataUrl) {
          return _dataUrlToResponse(idbRec.dataUrl, methodU === 'HEAD');
        }
        try {
          const lsData = localStorage.getItem(IMAGE_STORE_PREFIX + normPath);
          if (lsData) return _dataUrlToResponse(lsData, methodU === 'HEAD');
        } catch (_) {}
        if (shouldBypassServerUploadFallback()) {
          return new Response('File not found', { status: 404 });
        }
      }

      if (isSameOrigin && pathname === '/api/tokenizers/openai/count') {
        let payload = [];
        try {
          const rawBody = typeof init?.body === 'string' ? init.body : (input instanceof Request ? await input.clone().text() : '');
          if (rawBody) payload = JSON.parse(rawBody);
        } catch (_) {}
        const tokenCount = _estimateOpenAiTokens(payload);
        return new Response(JSON.stringify({ token_count: tokenCount, ids: [] }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        });
      }

      // 剥离仅用于插件侧识别正文/续写/重演的 SillyTavern 内部 type 字段，避免上游 OpenAI 接口报未知参数错
      const methodUpper = String(init?.method || (input instanceof Request ? input.method : 'GET')).toUpperCase();
      if (methodUpper === 'POST' && /(?:\/v1)?\/chat\/completions(?:\?|$)/i.test(urlStr)) {
        try {
          let rawBody = typeof init?.body === 'string' ? init.body : null;
          if (rawBody === null && input instanceof Request) {
            rawBody = await input.clone().text();
          }
          if (rawBody) {
            const parsed = JSON.parse(rawBody);
            if (parsed && typeof parsed === 'object') {
              let mutated = false;
              if (typeof parsed.type === 'string' && ['normal', 'continue', 'swipe', 'regenerate', 'appendfinal', 'quiet'].includes(parsed.type.trim().toLowerCase())) {
                globalThis.__dlLogger?.audit?.("Proxy", `stripped ST internal type="${parsed.type}" before upstream POST`);
                delete parsed.type;
                mutated = true;
              }
              if ('reasoning_effort' in parsed) {
                const validEfforts = new Set(['none', 'minimal', 'low', 'medium', 'high', 'xhigh', 'max']);
                const rawEff = typeof parsed.reasoning_effort === 'string' ? parsed.reasoning_effort.trim().toLowerCase() : '';
                if (rawEff === 'min') {
                  parsed.reasoning_effort = 'minimal';
                  mutated = true;
                } else if (!validEfforts.has(rawEff)) {
                  globalThis.__dlLogger?.audit?.("Proxy", `stripped invalid reasoning_effort="${String(parsed.reasoning_effort)}" before upstream POST`);
                  delete parsed.reasoning_effort;
                  mutated = true;
                }
              }
              if (mutated) {
                const cleanedStr = stringifyPreservingWireUnicode(parsed, rawBody);
                if (input instanceof Request && !init?.body) {
                  return origFetch(new Request(input, { body: cleanedStr }), init);
                }
                return origFetch(input, { ...init, body: cleanedStr });
              }
            }
          }
        } catch (_) {}
      }

      // 内置《斗罗宇宙》v2.2.0 离线世界书版本自检兜底：断网或镜像不可达时瞬时返回与内置书一致的版本清单，避免开局页 45s 超时或报错
      if (!isSameOrigin && /1798547983tt\/douluo-card-scripts/.test(urlStr)) {
        if (/\/channels\.json(?:\?|$)/.test(urlStr)) {
          try {
            return await origFetch(input, init);
          } catch (_) {
            return new Response(JSON.stringify({ '1': '1.1.0', '2': '2.2.0' }), {
              status: 200,
              headers: { 'Content-Type': 'application/json' },
            });
          }
        }
        if (/\/dist\/book\/manifest\.json(?:\?|$)/.test(urlStr)) {
          try {
            return await origFetch(input, init);
          } catch (_) {
            return new Response(JSON.stringify({
              名: '斗罗宇宙',
              书版本: '44ad7ca3510d',
              标签: '2.2.0',
              条数: 1395,
              字节: 17056588,
              传输字节: 4612000,
              分片: [{ 文件: 'part-01.json', 条数: 1395, 字节: 17056588, h53: '00000000000000' }],
              已知原版: {},
            }), {
              status: 200,
              headers: { 'Content-Type': 'application/json' },
            });
          }
        }
      }

      return origFetch(input, init);
    };

    const wrapExternalFetch = (extFn) => {
      if (typeof extFn !== 'function' || extFn === proxyFetch || extFn.__dlMainGenIsolated) return extFn;
      const isolated = async function (input, init) {
        if (_isLocalVirtualApiRoute(input)) {
          // 同源虚拟酒馆 API（/csrf-token、/api/chats/*、/api/images/*、/scripts/extensions/third-party/* 等）
          // 始终直通宿主 proxyFetch，防止外层脚本（如双马尾未知守卫回环保护走隐藏 iframe 原生 fetch）将其绕过直打静态 AssetServer 导致 404/405
          return proxyFetch(input, init);
        }
        if (_isBackendChatGenerateUrl(input) && !_isExplicitMainGenRequest(input, init)) {
          // 隔离预设脚本外层拦截器（如绘梨衣的故事本 guardFetch）：柏宝书自动摘要、Ny八股去除器 AI 优化等后台副请求直通宿主代理，禁止被改签或注入工具
          return proxyFetch(input, init);
        }
        const res = await extFn.apply(this, arguments);
        const sig = init?.signal;
        if (sig && res?.body && typeof res.body.cancel === 'function') {
          const cancelBody = () => {
            try {
              if (!res.body.locked) Promise.resolve(res.body.cancel()).catch(() => {});
            } catch (_) {}
          };
          if (sig.aborted) cancelBody();
          else sig.addEventListener?.('abort', cancelBody, { once: true });
        }
        return res;
      };
      try {
        for (const k of Object.keys(extFn)) isolated[k] = extFn[k];
      } catch (_) {}
      isolated.__dlMainGenIsolated = true;
      isolated.__dlRawExternalFetch = extFn;
      return isolated;
    };

    let activeFetch = proxyFetch;
    try {
      Object.defineProperty(target, 'fetch', {
        configurable: true,
        enumerable: true,
        get() {
          return activeFetch;
        },
        set(nextFn) {
          if (typeof nextFn !== 'function') return;
          if (nextFn === proxyFetch || nextFn.__twintailFetchWrapper__ === true) {
            // 双马尾插件（v5.2.3+ / v5.3.x）挂载后会严格校验 win.fetch === interceptor；
            // 若在此处二次包装成新函数引用，会触发其 entry.absorbed = 'unknown' 并改走隐藏 iframe 原生 fetch，
            // 从而绕过宿主 proxyFetch（导致 /csrf-token 404、/api/chats/* 405、代理转发穿透）。
            // 双马尾自身具备正文/插件分流与白名单，允许其原样落位以保持 entry.base === proxyFetch 的正常委托链。
            activeFetch = nextFn;
            return;
          }
          activeFetch = wrapExternalFetch(nextFn);
        },
      });
    } catch (_) {
      target.fetch = proxyFetch;
    }
  }

