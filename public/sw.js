// sw-rev: 20261128-stage-c
// Service Worker (v1.0.0):
// 1. 将 IndexedDB 中已安装的 SillyTavern 第三方拓展挂载到 /scripts/extensions/third-party/<id>/...
//    带内存缓存 + IDB 句柄失效自动重连重试，避免 Android WebView 下连续加载 30+ 模块时触发 500/加载失败。
// 2. 对拓展动态/静态导入的未命中本地文件的 /scripts/*.js，按扫描到的具名导入符号动态生成安全兜底 ESM 模块，避免 404 崩溃。

const DB_NAME = 'dl_st_extensions_v1';
const STORE_NAME = 'extensions';
const EXT_PREFIX = '/scripts/extensions/third-party/';
const SCRIPTS_PREFIX = '/scripts/';

const IMG_DB_NAME = 'dl_local_images_v1';
const IMG_STORE_NAME = 'images';
const USER_IMAGES_PREFIX = '/user/images/';
const USER_FILES_PREFIX = '/user/files/';
let imgDbPromise = null;

function openImgDB() {
  if (imgDbPromise) return imgDbPromise;
  imgDbPromise = new Promise((resolve) => {
    try {
      const req = indexedDB.open(IMG_DB_NAME, 1);
      req.onupgradeneeded = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains(IMG_STORE_NAME)) {
          db.createObjectStore(IMG_STORE_NAME, { keyPath: 'path' });
        }
      };
      req.onsuccess = () => {
        const db = req.result;
        db.onclose = () => { imgDbPromise = null; };
        db.onversionchange = () => {
          try { db.close(); } catch (_) {}
          imgDbPromise = null;
        };
        resolve(db);
      };
      req.onerror = () => { imgDbPromise = null; resolve(null); };
    } catch (_) {
      imgDbPromise = null;
      resolve(null);
    }
  });
  return imgDbPromise;
}

async function readLocalImage(normPath) {
  const db = await openImgDB();
  if (!db) return null;
  return new Promise((resolve) => {
    try {
      const tx = db.transaction(IMG_STORE_NAME, 'readonly');
      const req = tx.objectStore(IMG_STORE_NAME).get(normPath);
      req.onsuccess = () => resolve(req.result || null);
      req.onerror = () => resolve(null);
    } catch (_) {
      resolve(null);
    }
  });
}

function dataUrlToBinaryResponse(dataUrl, headOnly) {
  const m = /^data:([^;,]+);base64,(.*)$/i.exec(String(dataUrl || ''));
  const mime = m ? m[1] : 'application/octet-stream';
  if (headOnly) {
    return new Response(null, { status: 200, headers: { 'Content-Type': mime } });
  }
  const bin = atob(m ? m[2] : '');
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  return new Response(bytes, {
    status: 200,
    headers: { 'Content-Type': mime, 'Cache-Control': 'no-store' },
  });
}


let dbPromise = null;
// extId -> { files, cachedAt }（LRU 上限 12，防止多拓展长期驻留撑爆内存）
const MAX_EXT_CACHE = 12;
const extRecordCache = new Map();
const inFlightLoads = new Map();
// path -> Set<symbolName>（由 extension-engine 扫描拓展源码后通过 postMessage 注册）
const compatSymbolsByPath = new Map();
const JS_RESERVED_WORDS = new Set([
  'default', 'break', 'case', 'catch', 'class', 'const', 'continue', 'debugger',
  'delete', 'do', 'else', 'enum', 'export', 'extends', 'false', 'finally', 'for',
  'function', 'if', 'import', 'in', 'instanceof', 'let', 'new', 'null', 'return',
  'static', 'super', 'switch', 'this', 'throw', 'true', 'try', 'typeof', 'var',
  'void', 'while', 'with', 'yield', 'await', 'implements', 'interface', 'package',
  'private', 'protected', 'public',
]);

self.addEventListener('install', () => {
  self.skipWaiting();
});

self.addEventListener('activate', (event) => {
  event.waitUntil(self.clients.claim());
});

self.addEventListener('message', (event) => {
  const data = event.data;
  const replyPort = event.ports?.[0] || null;
  const ack = (payload = { ok: true }) => {
    try { replyPort?.postMessage(payload); } catch (_) {}
  };
  if (!data || typeof data !== 'object') {
    ack({ ok: false });
    return;
  }
  if (data.type === 'dl_ext_cache_invalidate') {
    extRecordCache.clear();
    ack({ ok: true });
    return;
  }
  if (data.type === 'dl_register_compat_imports' && data.map && typeof data.map === 'object') {
    for (const [path, syms] of Object.entries(data.map)) {
      if (!compatSymbolsByPath.has(path)) compatSymbolsByPath.set(path, new Set());
      const set = compatSymbolsByPath.get(path);
      if (Array.isArray(syms)) {
        for (const s of syms) {
          if (typeof s === 'string' && /^[a-zA-Z_$][a-zA-Z0-9_$]*$/.test(s)) set.add(s);
        }
      }
    }
    ack({ ok: true });
    return;
  }
  ack({ ok: true });
});

function openExtDB(forceReopen = false) {
  if (forceReopen) dbPromise = null;
  if (dbPromise) return dbPromise;
  dbPromise = new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, 1);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(STORE_NAME)) {
        db.createObjectStore(STORE_NAME, { keyPath: 'id' });
      }
    };
    req.onsuccess = () => {
      const db = req.result;
      db.onclose = () => { dbPromise = null; };
      db.onversionchange = () => {
        try { db.close(); } catch (_) {}
        dbPromise = null;
      };
      resolve(db);
    };
    req.onerror = () => {
      dbPromise = null;
      reject(req.error);
    };
  });
  return dbPromise;
}

function extractRepoSlugFromUrl(rawUrl) {
  const s = String(rawUrl || '').trim();
  if (!s) return '';
  const gh = s.match(/github\.com\/[^/\s]+\/([^/\s#?]+?)(?:\.git)?(?:[/?#]|$)/i);
  if (gh) return gh[1];
  const rawGh = s.match(/raw\.githubusercontent\.com\/[^/\s]+\/([^/\s#?]+)/i);
  if (rawGh) return rawGh[1];
  const jsd = s.match(/cdn\.jsdelivr\.net\/gh\/[^/\s]+\/([^/\s@#?]+)/i);
  if (jsd) return jsd[1];
  const shortGh = s.match(/^[A-Za-z0-9_.-]+\/([A-Za-z0-9_.-]+?)(?:\.git)?$/);
  if (shortGh) return shortGh[1];
  return '';
}

async function loadExtRecord(extId, retry = true) {
  const cached = extRecordCache.get(extId);
  if (cached && cached.files) {
    // LRU touch
    extRecordCache.delete(extId);
    extRecordCache.set(extId, cached);
    return cached.files;
  }
  if (retry && inFlightLoads.has(extId)) {
    return inFlightLoads.get(extId);
  }
  const run = (async () => {
    try {
      const db = await openExtDB(false);
      const rec = await new Promise((resolve, reject) => {
        try {
          const tx = db.transaction(STORE_NAME, 'readonly');
          const store = tx.objectStore(STORE_NAME);
          const req = store.get(extId);
          req.onsuccess = () => {
            if (req.result) {
              resolve(req.result);
              return;
            }
            // 兼容拓展硬编码目录名与仓库/ZIP 目录大小写、版本后缀或自定义归档名不一致
            const allReq = store.getAll();
            allReq.onsuccess = () => {
              const all = allReq.result || [];
              const norm = (s) => String(s || '').toLowerCase().replace(/[-_.]?(main|master|v?\d+(?:\.\d+)*)$/i, '');
              const targetLower = String(extId || '').toLowerCase();
              const targetNorm = norm(extId);
              const matchRepoSlug = (r) => {
                for (const u of [r?.sourceUrl, r?.manifest?.homePage]) {
                  const slug = extractRepoSlugFromUrl(u);
                  if (!slug) continue;
                  if (slug.toLowerCase() === targetLower || (targetNorm && norm(slug) === targetNorm)) {
                    return true;
                  }
                }
                return false;
              };
              const matched =
                all.find((r) => String(r?.id || '').toLowerCase() === targetLower) ||
                all.find((r) => norm(r?.id) && norm(r?.id) === targetNorm) ||
                all.find(matchRepoSlug) ||
                null;
              resolve(matched);
            };
            allReq.onerror = () => resolve(null);
          };
          req.onerror = () => reject(req.error);
        } catch (err) {
          reject(err);
        }
      });
      if (rec && rec.files) {
        extRecordCache.delete(extId);
        extRecordCache.set(extId, { files: rec.files, cachedAt: Date.now() });
        while (extRecordCache.size > MAX_EXT_CACHE) {
          const oldestKey = extRecordCache.keys().next().value;
          extRecordCache.delete(oldestKey);
        }
        return rec.files;
      }
      return null;
    } catch (err) {
      dbPromise = null;
      if (retry) {
        await openExtDB(true);
        return loadExtRecord(extId, false);
      }
      throw err;
    }
  })();
  if (retry) {
    inFlightLoads.set(extId, run);
    run.finally(() => {
      if (inFlightLoads.get(extId) === run) inFlightLoads.delete(extId);
    });
  }
  return run;
}

async function readExtFile(extId, relPath) {
  const files = await loadExtRecord(extId, true);
  if (!files) return null;
  const clean = relPath.replace(/^\.?\/+/, '').replace(/^\/+/, '').replace(/\/+/g, '/');
  let decoded = clean;
  try { decoded = decodeURIComponent(clean); } catch (_) {}
  if (files[clean]) return files[clean];
  if (files[decoded]) return files[decoded];
  const lowerTarget = decoded.toLowerCase();
  for (const k of Object.keys(files)) {
    if (k.toLowerCase() === lowerTarget) return files[k];
  }
  return null;
}

function buildFallbackEsm(pathname) {
  const syms = Array.from(compatSymbolsByPath.get(pathname) || []);
  const lines = [
    `// Auto-generated SillyTavern compatibility fallback for ${pathname}`,
    `const __noop = new Proxy(function () { return undefined; }, {`,
    `  get(_t, p) { if (p === Symbol.toPrimitive) return () => ''; if (p === 'then') return undefined; return __noop; },`,
    `  apply() { return undefined; },`,
    `  construct() { return __noop; },`,
    `});`,
    `export default __noop;`,
  ];
  for (const s of syms) {
    if (/^[A-Za-z_$][A-Za-z0-9_$]*$/.test(s) && !JS_RESERVED_WORDS.has(s)) {
      lines.push(`export const ${s} = __noop;`);
    }
  }
  return { code: lines.join('\n'), syms };
}

function extractExportedSymbols(code) {
  const names = new Set();
  const src = String(code || '');
  for (const m of src.matchAll(/\bexport\s+(?:async\s+)?(?:function|class|const|let|var)\s+([A-Za-z_$][\w$]*)/g)) {
    names.add(m[1]);
  }
  for (const m of src.matchAll(/\bexport\s*\{([^}]+)\}/g)) {
    for (const part of m[1].split(',')) {
      const cleaned = part.trim();
      if (!cleaned) continue;
      const asMatch = cleaned.match(/\bas\s+([A-Za-z_$][\w$]*)$/);
      names.add(asMatch ? asMatch[1] : cleaned);
    }
  }
  return names;
}

function appendMissingExports(code, pathname) {
  const reqSyms = Array.from(compatSymbolsByPath.get(pathname) || []);
  if (reqSyms.length === 0) return { code, added: [] };
  const existing = extractExportedSymbols(code);
  const missing = reqSyms.filter(
    (s) => !existing.has(s) && /^[A-Za-z_$][A-Za-z0-9_$]*$/.test(s) && !JS_RESERVED_WORDS.has(s)
  );
  if (missing.length === 0) return { code, added: [] };
  const patchLines = [
    '',
    `// [ST-Compat] Auto-patched missing exports for ${pathname}: ${missing.join(', ')}`,
    `const __dlAutoNoop = new Proxy(function () { return undefined; }, {`,
    `  get(_t, p) { if (p === Symbol.toPrimitive) return () => ''; if (p === 'then') return undefined; return __dlAutoNoop; },`,
    `  apply() { return undefined; },`,
    `  construct() { return __dlAutoNoop; },`,
    `});`,
    ...missing.map((s) => `export const ${s} = __dlAutoNoop;`),
    '',
  ];
  return { code: String(code || '') + patchLines.join('\n'), added: missing };
}

async function notifyClientsFallback(pathname, syms, msgType = 'dl_compat_fallback') {
  try {
    const clients = await self.clients.matchAll({ type: 'window' });
    for (const c of clients) {
      c.postMessage({ type: msgType, path: pathname, symbols: syms });
    }
  } catch (_) {}
}

self.addEventListener('fetch', (event) => {
  const url = new URL(event.request.url);
  if (url.origin !== self.location.origin) return;

  // 0. 本地 IndexedDB 虚拟图片挂载 (/user/images/...)
  if (url.pathname.startsWith(USER_IMAGES_PREFIX) || url.pathname.startsWith(USER_FILES_PREFIX)) {
    let normPath = '';
    try {
      normPath = decodeURIComponent(url.pathname.replace(/^\/+/, ''));
    } catch (_) {
      normPath = url.pathname.replace(/^\/+/, '');
    }
    const isHead = event.request.method === 'HEAD';
    event.respondWith(
      readLocalImage(normPath).then((rec) => {
        if (rec?.dataUrl) return dataUrlToBinaryResponse(rec.dataUrl, isHead);
        return fetch(event.request);
      }).catch(() => fetch(event.request))
    );
    return;
  }

  // 1. 第三方拓展虚拟文件挂载
  if (url.pathname.startsWith(EXT_PREFIX)) {
    const rest = url.pathname.slice(EXT_PREFIX.length);
    const slashIdx = rest.indexOf('/');
    if (slashIdx <= 0) return;

    let extId;
    let relPath;
    try {
      extId = decodeURIComponent(rest.slice(0, slashIdx));
      relPath = decodeURIComponent(rest.slice(slashIdx + 1));
    } catch (_) {
      event.respondWith(new Response('Malformed extension asset URL', {
        status: 400,
        headers: { 'Content-Type': 'text/plain; charset=utf-8' },
      }));
      return;
    }

    event.respondWith(
      readExtFile(extId, relPath)
        .then((file) => {
          if (!file) {
            self.clients.matchAll({ type: 'window' }).then((clients) => {
              for (const c of clients) {
                c.postMessage({ type: 'dl_ext_404', extId, relPath, url: event.request.url });
              }
            }).catch(() => {});
            return new Response('Extension asset not found: ' + relPath, {
              status: 404,
              headers: { 'Content-Type': 'text/plain; charset=utf-8' },
            });
          }
          const isHeadReq = event.request.method === 'HEAD';
          const byteLen = file.data?.byteLength ?? file.data?.length ?? 0;
          return new Response(isHeadReq ? null : file.data, {
            status: 200,
            headers: {
              'Content-Type': file.mime || 'application/octet-stream',
              'Content-Length': String(byteLen),
              'Cache-Control': 'no-store',
            },
          });
        })
        .catch((err) =>
          new Response('Extension SW error: ' + String(err), {
            status: 500,
            headers: { 'Content-Type': 'text/plain; charset=utf-8' },
          })
        )
    );
    return;
  }

  // 2. SillyTavern 核心 /script.js 与 /scripts/*.js 动态 ESM 兜底 + 200 响应缺失导出自动补全
  const isCoreCompatScript =
    event.request.method === 'GET' &&
    url.pathname.endsWith('.js') &&
    (url.pathname === '/script.js' ||
      url.pathname === '/lib.js' ||
      url.pathname.startsWith('/lib/') ||
      (url.pathname.startsWith(SCRIPTS_PREFIX) &&
        !url.pathname.startsWith(EXT_PREFIX) &&
        !/^\/scripts\/(?:\d{2}_|s\d{2,3}\.js$)/.test(url.pathname)));
  if (isCoreCompatScript) {
    event.respondWith(
      fetch(event.request).then(async (res) => {
        if (res.status === 404) {
          const { code, syms } = buildFallbackEsm(url.pathname);
          notifyClientsFallback(url.pathname, syms, 'dl_compat_fallback');
          return new Response(code, {
            status: 200,
            headers: {
              'Content-Type': 'application/javascript; charset=utf-8',
              'Cache-Control': 'no-store',
            },
          });
        }
        if (res.ok && compatSymbolsByPath.has(url.pathname)) {
          const rawCode = await res.text();
          const { code, added } = appendMissingExports(rawCode, url.pathname);
          if (added.length > 0) {
            notifyClientsFallback(url.pathname, added, 'dl_compat_patched');
          }
          return new Response(code, {
            status: 200,
            headers: {
              'Content-Type': 'application/javascript; charset=utf-8',
              'Cache-Control': 'no-store',
            },
          });
        }
        return res;
      }).catch((err) => new Response('// Script fetch failed: ' + String(err?.message || err), {
        status: 503,
        headers: { 'Content-Type': 'application/javascript; charset=utf-8' },
      }))
    );
  }
});
