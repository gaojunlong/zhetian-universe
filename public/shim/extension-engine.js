/**
 * SillyTavern 第三方拓展程序管理器与加载引擎 (ExtensionEngine)
 * 支持从标准 SillyTavern 拓展 ZIP（含 manifest.json）导入、持久化到 IndexedDB、
 * 通过 Service Worker 挂载至 /scripts/extensions/third-party/<id>/...（并自带 Blob URL 降级方案），
 * 完整支持 CSS 注入、ESM 动态加载、generate_interceptor 生成拦截器与启用/禁用/卸载管理。
 */

const EXT_DB_NAME = 'dl_st_extensions_v1';
const EXT_STORE = 'extensions';

function guessMime(path) {
  const lower = String(path || '').toLowerCase().split('?')[0];
  if (lower.endsWith('.js') || lower.endsWith('.mjs')) return 'application/javascript; charset=utf-8';
  if (lower.endsWith('.css')) return 'text/css; charset=utf-8';
  if (lower.endsWith('.json')) return 'application/json; charset=utf-8';
  if (lower.endsWith('.html') || lower.endsWith('.htm')) return 'text/html; charset=utf-8';
  if (lower.endsWith('.md') || lower.endsWith('.txt')) return 'text/plain; charset=utf-8';
  if (lower.endsWith('.svg')) return 'image/svg+xml';
  if (lower.endsWith('.png')) return 'image/png';
  if (lower.endsWith('.jpg') || lower.endsWith('.jpeg')) return 'image/jpeg';
  if (lower.endsWith('.webp')) return 'image/webp';
  if (lower.endsWith('.gif')) return 'image/gif';
  if (lower.endsWith('.woff2')) return 'font/woff2';
  if (lower.endsWith('.woff')) return 'font/woff';
  if (lower.endsWith('.ttf')) return 'font/ttf';
  return 'application/octet-stream';
}

function fnv1a32Hex(str) {
  const bytes = new TextEncoder().encode(String(str || ''));
  let h = 0x811c9dc5;
  for (let i = 0; i < bytes.length; i++) {
    h ^= bytes[i];
    h = Math.imul(h, 0x01000193);
  }
  return (h >>> 0).toString(16).padStart(8, '0');
}

function normalizeExtensionRelPath(rawPath) {
  if (rawPath === null || rawPath === undefined) return null;
  const noQuery = String(rawPath).split(/[?#]/)[0];
  let decoded;
  try {
    decoded = decodeURIComponent(noQuery);
  } catch (_) {
    return null;
  }
  const slashNorm = decoded.replace(/\\/g, '/').replace(/\/+/g, '/').replace(/^\/+/, '');
  if (!slashNorm) return null;
  const rawSegs = slashNorm.split('/');
  const outSegs = [];
  for (const seg of rawSegs) {
    if (!seg || seg === '.') continue;
    if (seg === '..') return null;
    outSegs.push(seg);
  }
  return outSegs.length > 0 ? outSegs.join('/') : null;
}

export function sanitizeExtId(raw) {
  const source = String(raw || 'ext').trim();
  const cleaned = source
    .replace(/-main$|-master$/i, '')
    .replace(/[^a-zA-Z0-9._-]+/g, '-')
    .replace(/^-+|-+$/g, '');
  if (!cleaned || cleaned === '.' || cleaned === '..' || /^\.+$/.test(cleaned)) {
    return 'ext_' + fnv1a32Hex(source || 'ext');
  }
  return cleaned;
}

function shouldUseDataUrlForModuleFallback() {
  return (
    typeof navigator === 'undefined' ||
    typeof URL?.createObjectURL !== 'function' ||
    Boolean(globalThis.process?.versions?.node)
  );
}

export function parseExtensionSourceUrl(rawInput) {
  let s = String(rawInput || '').trim();
  if (!s) return null;
  // 容错：去掉小白顺手复制的 `git clone ` 前缀或首尾引号/尖括号
  s = s.replace(/^git\s+clone\s+/i, '').trim().replace(/^["'`<]+|["'`>]+$/g, '').trim();
  const embeddedUrl = s.match(/https?:\/\/[^\s"'<>]+/i);
  if (embeddedUrl && /\s/.test(s)) {
    s = embeddedUrl[0];
  }
  if (!s) return null;

  // 1. 直接 .zip 链接（含各类镜像代理包裹的 .zip）
  if (/\.zip(?:\?.*)?$/i.test(s) && /^https?:\/\//i.test(s)) {
    return { kind: 'zip', url: s };
  }

  // 2. 常见 GitHub 镜像/代理前缀包裹的仓库地址，例如：
  //    https://gh-proxy.org/https://github.com/owner/repo.git
  //    https://ghproxy.net/https://github.com/owner/repo/tree/main
  //    https://gh-proxy.org/github.com/owner/repo
  const wrappedGh = s.match(
    /^(https?:\/\/[^/\s]+\/(?:[^/\s]+\/)*?)(?:https?:\/\/)?(?:www\.)?github\.com\/([^/\s]+)\/([^/\s#?]+?)(?:\.git)?(?:\/(?:tree|blob)\/([^/\s#?]+))?(?:\/.*)?$/i
  );
  if (wrappedGh && !/^https?:\/\/(?:www\.)?github\.com\//i.test(wrappedGh[1])) {
    const rawPrefix = wrappedGh[1];
    const proxyPrefix = rawPrefix.endsWith('/') ? rawPrefix : rawPrefix + '/';
    return {
      kind: 'github',
      owner: wrappedGh[2],
      repo: wrappedGh[3],
      branch: wrappedGh[4] || '',
      proxyPrefix,
    };
  }

  // 3. SSH 格式 git@github.com:owner/repo.git
  const sshGh = s.match(/^git@github\.com:([^/\s]+)\/([^/\s#?]+?)(?:\.git)?$/i);
  if (sshGh) {
    return { kind: 'github', owner: sshGh[1], repo: sshGh[2], branch: '', proxyPrefix: '' };
  }

  // 4. 标准 GitHub 或常见替代镜像域名（github.com / kkgithub.com / bgithub.xyz）
  const stdGh = s.match(
    /^(?:https?:\/\/)?(?:www\.)?(?:github\.com|kkgithub\.com|bgithub\.xyz)\/([^/\s]+)\/([^/\s#?]+?)(?:\.git)?(?:\/(?:tree|blob)\/([^/\s#?]+))?(?:\/.*)?$/i
  );
  if (stdGh) {
    return { kind: 'github', owner: stdGh[1], repo: stdGh[2], branch: stdGh[3] || '', proxyPrefix: '' };
  }

  // 5. raw.githubusercontent.com（支持带代理前缀）
  const rawGh = s.match(
    /^(?:(https?:\/\/[^/\s]+\/(?:[^/\s]+\/)*?))?(?:https?:\/\/)?raw\.githubusercontent\.com\/([^/\s]+)\/([^/\s]+)\/(?:refs\/heads\/)?([^/\s#?]+)/i
  );
  if (rawGh) {
    const p = rawGh[1] && !/^https?:\/\/raw\.githubusercontent\.com\//i.test(rawGh[1]) ? rawGh[1] : '';
    return {
      kind: 'github',
      owner: rawGh[2],
      repo: rawGh[3],
      branch: rawGh[4] || '',
      proxyPrefix: p ? (p.endsWith('/') ? p : p + '/') : '',
    };
  }

  // 6. jsDelivr CDN 地址
  const jsd = s.match(
    /^https?:\/\/(?:cdn|fastly|testingcf|gcore)\.jsdelivr\.net\/gh\/([^/\s]+)\/([^/\s@#?]+?)(?:@([^/\s#?]+))?(?:\/.*)?$/i
  );
  if (jsd) {
    return { kind: 'github', owner: jsd[1], repo: jsd[2], branch: jsd[3] || '', proxyPrefix: '' };
  }

  // 7. 简写 owner/repo
  const shortGh = s.match(/^([A-Za-z0-9_.-]+)\/([A-Za-z0-9_.-]+?)(?:\.git)?$/);
  if (shortGh) {
    return { kind: 'github', owner: shortGh[1], repo: shortGh[2], branch: '', proxyPrefix: '' };
  }

  return null;
}

export class ExtensionEngine {
  constructor() {
    this.db = null;
    this.extensions = new Map(); // id -> metadata + files
    this.loadedIds = new Set();
    this.loadErrors = new Map();
    this.swReady = false;
    this._blobUrls = new Map();
    this._inFlightAssetRepairs = new Map();
    globalThis.__dlExtEngine = this;
  }

  async _openDB(forceReopen = false) {
    if (forceReopen && this.db) {
      try { this.db.close(); } catch (_) {}
      this.db = null;
    }
    if (this.db) return this.db;
    return new Promise((resolve, reject) => {
      const req = indexedDB.open(EXT_DB_NAME, 1);
      req.onupgradeneeded = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains(EXT_STORE)) {
          db.createObjectStore(EXT_STORE, { keyPath: 'id' });
        }
      };
      req.onsuccess = () => {
        const db = req.result;
        db.onclose = () => { if (this.db === db) this.db = null; };
        db.onversionchange = () => {
          try { db.close(); } catch (_) {}
          if (this.db === db) this.db = null;
        };
        this.db = db;
        resolve(db);
      };
      req.onerror = () => reject(req.error);
    });
  }

  async _runDbOp(mode, fn, retry = true) {
    try {
      const db = await this._openDB(false);
      return await new Promise((resolve, reject) => {
        let tx;
        try {
          tx = db.transaction(EXT_STORE, mode);
        } catch (err) {
          reject(err);
          return;
        }
        fn(tx, tx.objectStore(EXT_STORE), resolve, reject);
      });
    } catch (err) {
      this.db = null;
      if (retry) {
        await this._openDB(true);
        return this._runDbOp(mode, fn, false);
      }
      throw err;
    }
  }

  async _dbGetAll() {
    return this._runDbOp('readonly', (_tx, store, resolve, reject) => {
      const req = store.getAll();
      req.onsuccess = () => resolve(req.result || []);
      req.onerror = () => reject(req.error);
    });
  }

  async _dbPut(record) {
    return this._runDbOp('readwrite', (tx, store, resolve, reject) => {
      store.put(record);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
  }

  async _dbDelete(id) {
    return this._runDbOp('readwrite', (tx, store, resolve, reject) => {
      store.delete(id);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
  }

  async _postSwMessage(payload, timeoutMs = 300) {
    const ctrl = navigator.serviceWorker?.controller;
    if (!ctrl) return false;
    if (typeof MessageChannel === 'undefined') {
      try { ctrl.postMessage(payload); } catch (_) {}
      return true;
    }
    return new Promise((resolve) => {
      let settled = false;
      const done = (ok) => {
        if (settled) return;
        settled = true;
        resolve(ok);
      };
      try {
        const ch = new MessageChannel();
        const timer = setTimeout(() => done(false), timeoutMs);
        ch.port1.onmessage = () => {
          clearTimeout(timer);
          done(true);
        };
        ctrl.postMessage(payload, [ch.port2]);
      } catch (_) {
        try { ctrl.postMessage(payload); } catch (_) {}
        done(false);
      }
    });
  }

  async init() {
    globalThis.__dlExtEngine = this;
    if (typeof window !== 'undefined') {
      window.__dlExtEngine = this;
      this._installXhrAssetFallback();
    }
    if (typeof window !== 'undefined' && !window.__dlSwCompatListenerBound && typeof navigator !== 'undefined' && navigator.serviceWorker) {
      window.__dlSwCompatListenerBound = true;
      navigator.serviceWorker.addEventListener('message', (ev) => {
        if (ev?.data?.type === 'dl_compat_fallback') {
          const syms = Array.isArray(ev.data.symbols) && ev.data.symbols.length ? ` (${ev.data.symbols.join(', ')})` : '';
          console.info(`[ST-Compat] 动态兜底缺失模块: ${ev.data.path}${syms}`);
        } else if (ev?.data?.type === 'dl_compat_patched') {
          const syms = Array.isArray(ev.data.symbols) && ev.data.symbols.length ? ` (+${ev.data.symbols.join(', +')})` : '';
          console.info(`[ST-Compat] 自动补全缺失导出: ${ev.data.path}${syms}`);
        } else if (ev?.data?.type === 'dl_ext_404') {
          console.warn(`[Ext-404] 找不到拓展资源 (${ev.data.extId}): ${ev.data.relPath} [${ev.data.url || ''}]`);
        }
      });
    }
    const all = await this._dbGetAll();
    this.extensions.clear();
    for (const rec of all) {
      this.extensions.set(rec.id, rec);
    }
    if (this.extensions.size > 0) {
      await this._initServiceWorker();
    } else {
      // 未安装任何拓展时不阻塞冷启动，后台静默注册 SW
      this._initServiceWorker().catch(() => {});
    }
    return this.list();
  }

  async _initServiceWorker() {
    if (typeof navigator === 'undefined' || !('serviceWorker' in navigator)) {
      this.swReady = false;
      return;
    }
    try {
      const reg = await navigator.serviceWorker.register('./sw.js', { scope: './' });
      if (navigator.serviceWorker.controller) {
        const pong = await this._postSwMessage({ type: 'dl_ping' }, 350);
        this.swReady = Boolean(pong);
        if (this.swReady) {
          this._swBypassed = false;
          return;
        }
      }
      // 等待 SW 接管（最多 1200ms，超时则自动降级 Blob 模式）
      await new Promise((resolve) => {
        let done = false;
        const finish = () => {
          if (done) return;
          done = true;
          this.swReady = Boolean(navigator.serviceWorker.controller);
          resolve();
        };
        navigator.serviceWorker.addEventListener('controllerchange', finish, { once: true });
        if (reg.active) {
          setTimeout(finish, 300);
        }
        setTimeout(finish, 1200);
      });
    } catch (e) {
      console.warn('[ExtensionEngine] ServiceWorker 注册失败，将使用 Blob 降级加载:', e);
      this.swReady = false;
    }
  }

  list() {
    return Array.from(this.extensions.values())
      .sort((a, b) => (a.manifest?.loading_order ?? 100) - (b.manifest?.loading_order ?? 100))
      .map((rec) => ({
        id: rec.id,
        displayName: rec.manifest?.display_name || rec.id,
        version: rec.manifest?.version || '',
        author: rec.manifest?.author || '',
        homePage: rec.manifest?.homePage || '',
        sourceUrl: rec.sourceUrl || '',
        js: rec.manifest?.js || '',
        css: rec.manifest?.css || '',
        generateInterceptor: rec.manifest?.generate_interceptor || '',
        loadingOrder: rec.manifest?.loading_order ?? 100,
        enabled: rec.enabled !== false,
        loaded: this.loadedIds.has(rec.id),
        error: this.loadErrors.get(rec.id) || '',
        fileCount: rec.files ? Object.keys(rec.files).length : 0,
        installedAt: rec.installedAt || 0,
      }));
  }

  async installFromZip(file, onProgress) {
    if (!window.JSZip) throw new Error('JSZip 未加载，无法解压拓展包');
    onProgress?.(`正在读取压缩包 (${(file.size / 1024 / 1024).toFixed(1)} MB)...`);
    const buf = await file.arrayBuffer();
    onProgress?.('正在解析压缩包索引...');
    const zip = await window.JSZip.loadAsync(buf);

    // 查找 manifest.json（兼容根目录或单层仓库目录如 repo-main/manifest.json）
    let manifestPath = null;
    for (const name of Object.keys(zip.files)) {
      const f = zip.files[name];
      if (f.dir) continue;
      if (name === 'manifest.json' || name.endsWith('/manifest.json')) {
        if (!manifestPath || name.length < manifestPath.length) {
          manifestPath = name;
        }
      }
    }
    if (!manifestPath) {
      throw new Error('压缩包中未找到 manifest.json，不是有效的 SillyTavern 拓展包');
    }

    const prefix = manifestPath.slice(0, manifestPath.length - 'manifest.json'.length);
    const manifestText = await zip.files[manifestPath].async('string');
    const manifest = JSON.parse(manifestText);
    if (!manifest.js) {
      throw new Error('manifest.json 缺少入口字段 js');
    }

    const rawBaseName = prefix
      ? prefix.replace(/\/+$/, '').split('/').pop()
      : file.name.replace(/\.zip$/i, '');
    const id = sanitizeExtId(rawBaseName || manifest.display_name);

    const files = {};
    const jsInDistZip = /^\.?\/?dist\//i.test(String(manifest.js || '').trim());
    const skipRe = jsInDistZip
      ? /(^|\/)(\.git|node_modules|__MACOSX|\.github)(\/|$)|\.map$|\.DS_Store$|\.tsx?$|\.vue$/i
      : /(^|\/)(\.git|node_modules|__MACOSX)(\/|$)|\.map$|\.DS_Store$/i;
    const targetEntries = [];
    for (const fullName of Object.keys(zip.files)) {
      const entry = zip.files[fullName];
      if (entry.dir) continue;
      if (prefix && !fullName.startsWith(prefix)) continue;
      const rel = fullName.slice(prefix.length).replace(/^\/+/, '');
      if (!rel || skipRe.test(rel)) continue;
      targetEntries.push({ entry, rel });
    }
    const totalCount = targetEntries.length;
    let doneCount = 0;
    let totalBytes = 0;
    const chunkSize = 8;
    for (let i = 0; i < totalCount; i += chunkSize) {
      const slice = targetEntries.slice(i, i + chunkSize);
      await Promise.all(slice.map(async ({ entry, rel }) => {
        const u8 = await entry.async('uint8array');
        const ab = u8.buffer.slice(u8.byteOffset, u8.byteOffset + u8.byteLength);
        totalBytes += ab.byteLength;
        files[rel] = { mime: guessMime(rel), data: ab };
        doneCount++;
      }));
      onProgress?.(`正在解压 ${manifest.display_name || id}（${doneCount}/${totalCount}）...`);
      await new Promise((r) => setTimeout(r, 0));
    }

    onProgress?.(`正在写入本地存储 (${(totalBytes / 1024 / 1024).toFixed(1)} MB)...`);
    const compatImports = this._scanCompatImports(id, files);
    const record = {
      id,
      manifest,
      enabled: true,
      files,
      compatImports,
      compatScanVer: 2,
      installedAt: Date.now(),
    };
    await this._dbPut(record);
    this.extensions.set(id, record);
    this.loadedIds.delete(id);
    this.loadErrors.delete(id);
    await this._invalidateSwCache(id);

    // 立即尝试加载
    onProgress?.(`正在启动拓展 ${manifest.display_name || id}...`);
    await this.loadExtension(id);
    return this.list().find((x) => x.id === id);
  }

  async installFromUrl(rawUrl, onProgress) {
    const urlStr = String(rawUrl || '').trim();
    const parsed = parseExtensionSourceUrl(urlStr);
    if (!parsed) {
      throw new Error('无法识别该拓展链接，请粘贴 GitHub 仓库地址、常见 GitHub 镜像加速链接或 .zip 下载地址');
    }

    // 直接 .zip 链接（含镜像代理包裹的 .zip）
    if (parsed.kind === 'zip') {
      onProgress?.('正在下载拓展压缩包...');
      const ctrl = new AbortController();
      const timer = setTimeout(() => ctrl.abort(), 45000);
      let res;
      try {
        res = await fetch(parsed.url, { cache: 'no-store', signal: ctrl.signal });
      } catch (err) {
        if (err?.name === 'AbortError') throw new Error('下载拓展压缩包超时 (45s)，请检查网络或更换镜像源');
        throw err;
      } finally {
        clearTimeout(timer);
      }
      if (!res.ok) throw new Error(`下载失败 (HTTP ${res.status})`);
      const blob = await res.blob();
      const fname = parsed.url.split('?')[0].split('/').pop() || 'extension.zip';
      return this.installFromZip(new File([blob], fname, { type: 'application/zip' }), onProgress);
    }

    const { owner, repo, proxyPrefix } = parsed;
    let branch = parsed.branch || '';

    // 优先直接拉取 GitHub 仓库整包归档 ZIP（单请求、无 jsDelivr 旧文件树缓存、不漏任何 HTML/资源文件）
    if (window.JSZip) {
      const archiveBranches = branch ? [branch] : ['main', 'master'];
      for (const br of archiveBranches) {
        const rawZipUrl = `https://github.com/${owner}/${repo}/archive/refs/heads/${br}.zip`;
        const zipCandidates = proxyPrefix
          ? [`${proxyPrefix}${rawZipUrl}`, rawZipUrl]
          : [rawZipUrl, `https://gh-proxy.org/${rawZipUrl}`];
        for (const zUrl of zipCandidates) {
          try {
            onProgress?.(`正在下载 ${repo} 整包归档 (${br})...`);
            const ctrl = new AbortController();
            const timer = setTimeout(() => ctrl.abort(), 45000);
            let res;
            try {
              res = await fetch(zUrl, { cache: 'no-store', signal: ctrl.signal });
            } finally {
              clearTimeout(timer);
            }
            if (!res.ok) continue;
            const blob = await res.blob();
            if (!blob || blob.size < 256) continue;
            const installed = await this.installFromZip(
              new File([blob], `${repo}-${br}.zip`, { type: 'application/zip' }),
              onProgress
            );
            // 保留用户原始 sourceUrl，确保「一键更新」可继续复用镜像链接
            if (installed?.id && this.extensions.has(installed.id)) {
              const rec = this.extensions.get(installed.id);
              rec.sourceUrl = urlStr;
              await this._dbPut(rec);
            }
            return this.list().find((x) => x.id === installed?.id) || installed;
          } catch (_) {}
        }
      }
    }

    const fetchWithTimeout = async (url, timeoutMs = 8000) => {
      const ctrl = new AbortController();
      const timer = setTimeout(() => ctrl.abort(), timeoutMs);
      try {
        return await fetch(url, { cache: 'no-store', signal: ctrl.signal });
      } finally {
        clearTimeout(timer);
      }
    };

    const fetchWithMirrors = async (br, relPath) => {
      const cleanRel = String(relPath || '').replace(/^\/+/, '');
      const rawGhUrl = `https://raw.githubusercontent.com/${owner}/${repo}/${br}/${cleanRel}`;
      const candidates = proxyPrefix
        ? [
            `${proxyPrefix}${rawGhUrl}`,
            `https://fastly.jsdelivr.net/gh/${owner}/${repo}@${br}/${cleanRel}`,
            `https://testingcf.jsdelivr.net/gh/${owner}/${repo}@${br}/${cleanRel}`,
            rawGhUrl,
          ]
        : [
            rawGhUrl,
            `https://fastly.jsdelivr.net/gh/${owner}/${repo}@${br}/${cleanRel}`,
            `https://testingcf.jsdelivr.net/gh/${owner}/${repo}@${br}/${cleanRel}`,
          ];
      let lastErr = null;
      for (const u of candidates) {
        try {
          const r = await fetchWithTimeout(u, 25000);
          if (r.ok) return r;
          lastErr = new Error(`HTTP ${r.status}`);
        } catch (e) {
          lastErr = e;
        }
      }
      throw lastErr || new Error(`无法拉取 ${cleanRel}`);
    };

    onProgress?.(`正在连接 ${owner}/${repo}...`);
    if (!branch) {
      try {
        const metaRes = await fetchWithTimeout(`https://api.github.com/repos/${owner}/${repo}`, 4500);
        if (metaRes.ok) {
          const metaJson = await metaRes.json();
          if (metaJson?.default_branch) branch = metaJson.default_branch;
        }
      } catch (_) {}
    }

    // 拉取 manifest.json（若未拿到分支则依次尝试 main / master）
    let manifest = null;
    const tryBranches = branch ? [branch] : ['main', 'master'];
    for (const br of tryBranches) {
      try {
        const mRes = await fetchWithMirrors(br, 'manifest.json');
        manifest = await mRes.json();
        branch = br;
        break;
      } catch (_) {}
    }
    if (!manifest || !manifest.js) {
      throw new Error('无法从该仓库读取有效的 manifest.json（请检查地址或网络）');
    }

    const jsEntryRel = String(manifest.js).split('?')[0].replace(/^\.\//, '');
    const cssEntryRel = manifest.css ? String(manifest.css).split('?')[0].replace(/^\.\//, '') : '';
    const jsInDist = jsEntryRel.startsWith('dist/');

    // 列出仓库完整文件树：优先走实时无缓存的 GitHub 官方 Trees API，若限流/失败再回退 jsDelivr 文件树接口
    let relPaths = [];
    const skipRe = /(^|\/)(\.git|node_modules|__MACOSX|\.github|tests?|docs?)(\/|$)|\.map$|\.DS_Store$|\.ts$|\.vue$|\.tsx$|\.lock$/i;
    const pushRelPath = (rawPath) => {
      const p = String(rawPath || '').replace(/^\.?\/+/, '').replace(/^\/+/, '');
      if (!p || p.startsWith('..') || skipRe.test(p)) return;
      if (jsInDist && p.startsWith('src/')) return;
      if (!relPaths.includes(p)) relPaths.push(p);
    };
    try {
      const treeRes = await fetchWithTimeout(`https://api.github.com/repos/${owner}/${repo}/git/trees/${branch}?recursive=1`, 5000);
      if (treeRes.ok) {
        const treeData = await treeRes.json();
        for (const item of treeData.tree || []) {
          if (item.type === 'blob' && item.path) pushRelPath(item.path);
        }
      }
    } catch (_) {}
    if (relPaths.length === 0) {
      try {
        const jsdRes = await fetchWithTimeout(`https://data.jsdelivr.com/v1/packages/gh/${owner}/${repo}@${branch}?structure=flat`, 8000);
        if (jsdRes.ok) {
          const jsdData = await jsdRes.json();
          for (const f of jsdData?.files || []) {
            if (f?.name) pushRelPath(f.name);
          }
        }
      } catch (_) {}
    }

    // 兜底：补齐 manifest 必需入口
    const mustSet = new Set(['manifest.json', jsEntryRel]);
    if (cssEntryRel) mustSet.add(cssEntryRel);
    const jsDir = jsEntryRel.includes('/') ? jsEntryRel.slice(0, jsEntryRel.lastIndexOf('/') + 1) : '';
    const siblingCssRel = jsDir ? `${jsDir}index.css` : '';
    const requiredCssSet = new Set();
    if (cssEntryRel) requiredCssSet.add(cssEntryRel);
    if (siblingCssRel && relPaths.includes(siblingCssRel)) {
      requiredCssSet.add(siblingCssRel);
    }
    if (siblingCssRel) mustSet.add(siblingCssRel);
    if (relPaths.length === 0) {
      console.warn(`[ExtensionEngine] 无法获取 ${owner}/${repo}@${branch} 完整文件树，将结合入口脚本静态扫描补齐子模块`);
      relPaths = Array.from(mustSet);
    } else {
      for (const m of mustSet) {
        if (!relPaths.includes(m)) relPaths.push(m);
      }
    }

    const files = {};
    const downloadBatch = async (paths, label = '') => {
      const batchSize = 6;
      let finished = 0;
      for (let i = 0; i < paths.length; i += batchSize) {
        const slice = paths.slice(i, i + batchSize);
        await Promise.all(
          slice.map(async (rel) => {
            if (files[rel]) { finished++; return; }
            const isCritical = rel === jsEntryRel || rel === 'manifest.json' || requiredCssSet.has(rel);
            const isSiblingCssRetry = Boolean(siblingCssRel && rel === siblingCssRel);
            const maxAttempts = (isCritical || isSiblingCssRetry) ? 2 : 1;
            let lastErr = null;
            for (let attempt = 0; attempt < maxAttempts; attempt++) {
              try {
                const r = await fetchWithMirrors(branch, rel);
                const buf = await r.arrayBuffer();
                files[rel] = { mime: guessMime(rel), data: buf };
                lastErr = null;
                break;
              } catch (e) {
                lastErr = e;
              }
            }
            if (lastErr && isCritical) {
              throw lastErr;
            }
            if (lastErr && isSiblingCssRetry) {
              console.warn(`[ExtensionEngine] 同级样式 ${rel} 下载失败，将保留运行时补拉能力:`, lastErr?.message || lastErr);
            }
            finished++;
          })
        );
        if (label) onProgress?.(`正在下载 ${label}（${Math.min(finished, paths.length)}/${paths.length}）...`);
      }
    };

    onProgress?.(`正在下载 ${manifest.display_name || repo}（0/${relPaths.length}）...`);
    await downloadBatch(relPaths, manifest.display_name || repo);

    // 入口脚本静态子模块补齐：扫描所有已下载脚本/样式中声明的相对子模块与静态图片（如 'ui/extension-toggle.js'、'ui/xftb1.png'、'./index.css'），
    // 防止 CDN 文件树缓存滞后或 API 限流导致新增子模块或图标资源漏下
    const scanAndFetchMissing = async (passLabel) => {
      const dec = new TextDecoder('utf-8');
      const extraMissing = [];
      const relAssetRe = /['"]((?:\.\/)?(?:[A-Za-z0-9._-]+\/)*[A-Za-z0-9._-]+\.(?:m?js|css|html|png|jpe?g|webp|gif|svg))(?:\?[^'"]*)?['"]/gi;
      for (const [fPath, entry] of Object.entries(files)) {
        if (!/\.(?:m?js|css)$/i.test(fPath) || !entry?.data || (relPaths.length > 10 && entry.data.byteLength > 1500000)) continue;
        let text = '';
        try { text = dec.decode(entry.data); } catch (_) { continue; }
        let m;
        while ((m = relAssetRe.exec(text)) !== null) {
          const rawRef = m[1];
          if (/^(?:https?:|data:|blob:|\/)/.test(rawRef) || rawRef.includes('..')) continue;
          const cleanRef = (jsDir + rawRef.replace(/^\.\//, '')).replace(/\/+/g, '/');
          if (!files[cleanRef] && !skipRe.test(cleanRef) && !extraMissing.includes(cleanRef)) {
            extraMissing.push(cleanRef);
          }
        }
      }
      if (extraMissing.length > 0) {
        onProgress?.(`正在补齐 ${extraMissing.length} 个${passLabel}...`);
        await downloadBatch(extraMissing);
      }
      return extraMissing.length;
    };
    const addedPass1 = await scanAndFetchMissing('新增子模块与资源');
    if (addedPass1 > 0) {
      await scanAndFetchMissing('关联图标与资源');
    }

    const id = sanitizeExtId(repo || manifest.display_name);
    const record = {
      id,
      manifest,
      enabled: true,
      files,
      sourceUrl: urlStr,
      installedAt: Date.now(),
    };
    await this._dbPut(record);
    this.extensions.set(id, record);
    this.loadedIds.delete(id);
    this.loadErrors.delete(id);
    await this._invalidateSwCache(id);
    await this.loadExtension(id);
    return this.list().find((x) => x.id === id);
  }

  async loadAllEnabled() {
    const ordered = Array.from(this.extensions.values())
      .filter((r) => r.enabled !== false)
      .sort((a, b) => (a.manifest?.loading_order ?? 100) - (b.manifest?.loading_order ?? 100));

    // 先为全部已启用拓展预注册具名导入清单，确保浏览器首次加载核心垫片时即包含所有缺失导出补全
    if (ordered.length > 0 && (!this.swReady || !navigator.serviceWorker?.controller)) {
      await this._initServiceWorker();
    }
    for (const rec of ordered) {
      await this._registerCompatImportsForRecord(rec);
    }
    for (const rec of ordered) {
      await this.loadExtension(rec.id);
    }
  }


  _scanCompatImports(extId, files = {}) {
    const map = {};
    const dec = new TextDecoder('utf-8');
    const baseOrigin = window.location.origin || 'http://127.0.0.1:18923';
    for (const [relPath, entry] of Object.entries(files || {})) {
      if (!/\.(m?js)$/i.test(relPath) || !entry?.data) continue;
      let code = '';
      try {
        code = typeof entry.data === 'string'
          ? entry.data
          : dec.decode(entry.data instanceof ArrayBuffer ? new Uint8Array(entry.data) : entry.data);
      } catch (_) { continue; }
      const fileUrl = `${baseOrigin}/scripts/extensions/third-party/${encodeURIComponent(extId)}/${relPath.replace(/^\/+/, '')}`;
      // 静态具名导入（兼容多行以及 Vite/Rollup 压缩后的无空格 import{a as b}from"..."）
      const staticRe = /(?:^|[\r\n;}])\s*import(?:\s+|(?=\{))(?:[a-zA-Z_$][a-zA-Z0-9_$]*\s*,\s*)?(\{[^}]{1,12000}\})\s*from\s*['"]([^'"]+)['"]/g;
      let m;
      while ((m = staticRe.exec(code)) !== null) {
        const clause = m[1];
        const spec = m[2];
        if (!clause.includes('{')) continue;
        let resolvedPath = '';
        try {
          const u = new URL(spec, fileUrl);
          const isTarget =
            u.origin === baseOrigin &&
            (u.pathname === '/script.js' ||
              u.pathname === '/lib.js' ||
              u.pathname.startsWith('/lib/') ||
              (u.pathname.startsWith('/scripts/') && !u.pathname.startsWith('/scripts/extensions/third-party/')));
          if (!isTarget) continue;
          resolvedPath = u.pathname;
        } catch (_) { continue; }
        const syms = map[resolvedPath] || (map[resolvedPath] = []);
        for (const grp of clause.matchAll(/\{([\s\S]*?)\}/g)) {
          for (const part of grp[1].split(',')) {
            const orig = part.trim().split(/\s+as\s+/)[0].trim();
            if (orig && /^[a-zA-Z_$][a-zA-Z0-9_$]*$/.test(orig) && !syms.includes(orig)) syms.push(orig);
          }
        }
      }
    }
    return map;
  }

  async _registerCompatImportsForRecord(rec) {
    if (!rec || !rec.files) return;
    try {
      let map;
      if (rec.compatScanVer >= 2 && rec.compatImports && typeof rec.compatImports === 'object') {
        map = rec.compatImports;
      } else {
        map = this._scanCompatImports(rec.id, rec.files);
        rec.compatImports = map;
        rec.compatScanVer = 2;
      }
      if (Object.keys(map).length > 0) {
        await this._postSwMessage({ type: 'dl_register_compat_imports', map });
      }
    } catch (_) {}
  }

  _extractRepoSlug(rec) {
    if (!rec || typeof rec !== 'object') return '';
    for (const raw of [rec.sourceUrl, rec.manifest?.homePage]) {
      const parsed = parseExtensionSourceUrl(raw);
      if (parsed?.kind === 'github' && parsed.repo) {
        return parsed.repo;
      }
    }
    return '';
  }

  _matchRecordByAlias(decodedExtId, records) {
    if (!decodedExtId || !records) return null;
    const normExt = (s) => sanitizeExtId(s).toLowerCase().replace(/[-_.]?(main|master|v?\d+(?:\.\d+)*)$/i, '');
    const sanitizedId = sanitizeExtId(decodedExtId);
    const targetLower = decodedExtId.toLowerCase();
    const targetSanitized = sanitizedId.toLowerCase();
    const targetNorm = normExt(decodedExtId);
    const list = Array.isArray(records) ? records : Array.from(records);

    for (const r of list) {
      if (String(r?.id || '') === decodedExtId) return r;
    }
    for (const r of list) {
      const idL = String(r?.id || '').toLowerCase();
      if (idL === targetLower || idL === targetSanitized || (targetNorm && normExt(r?.id) === targetNorm)) {
        return r;
      }
    }
    for (const r of list) {
      const slug = this._extractRepoSlug(r);
      if (!slug) continue;
      const slugL = slug.toLowerCase();
      if (slugL === targetLower || slugL === targetSanitized || (targetNorm && normExt(slug) === targetNorm)) {
        return r;
      }
    }
    return null;
  }

  getVirtualFileRecord(extId, relPath) {
    if (!extId || !relPath) return null;
    let decodedExtId = String(extId);
    try {
      decodedExtId = decodeURIComponent(decodedExtId);
    } catch (_) {
      return null;
    }
    if (!decodedExtId || decodedExtId === '.' || decodedExtId === '..' || /[\\/]/.test(decodedExtId)) {
      return null;
    }
    const normRel = normalizeExtensionRelPath(relPath);
    if (!normRel) return null;
    const rec = this.extensions.get(decodedExtId)
      || this._matchRecordByAlias(decodedExtId, this.extensions.values());
    const files = rec?.files;
    if (!files) return null;
    if (files[normRel]) return files[normRel];
    const lowerFile = normRel.toLowerCase();
    for (const k of Object.keys(files)) {
      if (k.toLowerCase() === lowerFile) return files[k];
    }
    return null;
  }

  async readExtensionFile(extId, relPath) {
    if (!extId || !relPath) return null;
    let decodedExtId = String(extId);
    try {
      decodedExtId = decodeURIComponent(decodedExtId);
    } catch (_) {
      return null;
    }
    if (!decodedExtId || decodedExtId === '.' || decodedExtId === '..' || /[\\/]/.test(decodedExtId)) {
      return null;
    }
    const decodedRel = normalizeExtensionRelPath(relPath);
    if (!decodedRel) return null;

    const toResult = (entry) => {
      if (!entry || entry.data === undefined || entry.data === null) return null;
      let bytes;
      if (entry.data instanceof Uint8Array) {
        bytes = entry.data;
      } else if (entry.data instanceof ArrayBuffer) {
        bytes = new Uint8Array(entry.data);
      } else if (ArrayBuffer.isView(entry.data)) {
        bytes = new Uint8Array(entry.data.buffer, entry.data.byteOffset, entry.data.byteLength);
      } else if (typeof entry.data === 'string') {
        bytes = new TextEncoder().encode(entry.data);
      } else {
        return null;
      }
      return {
        bytes,
        mime: entry.mime || guessMime(decodedRel),
        path: decodedRel,
      };
    };

    const sanitizedId = sanitizeExtId(decodedExtId);
    const memHit = this.getVirtualFileRecord(decodedExtId, decodedRel)
      || (sanitizedId !== decodedExtId ? this.getVirtualFileRecord(sanitizedId, decodedRel) : null);
    if (memHit) return toResult(memHit);

    if (typeof indexedDB !== 'undefined') {
      try {
        const all = await this._dbGetAll();
        const rec = this._matchRecordByAlias(decodedExtId, all);
        if (rec?.files) {
          if (rec.enabled !== false) {
            this.extensions.set(rec.id, rec);
          }
          let dbHit = rec.files[decodedRel] || null;
          if (!dbHit) {
            const lowerFile = decodedRel.toLowerCase();
            for (const k of Object.keys(rec.files)) {
              if (k.toLowerCase() === lowerFile) {
                dbHit = rec.files[k];
                break;
              }
            }
          }
          if (dbHit) return toResult(dbHit);
        }
      } catch (_) {}
    }
    return null;
  }

  async ensureExtensionAsset(extId, relPath) {
    if (!extId || !relPath) return null;
    let decodedExtId = String(extId);
    try {
      decodedExtId = decodeURIComponent(decodedExtId);
    } catch (_) {
      return null;
    }
    if (!decodedExtId || decodedExtId === '.' || decodedExtId === '..' || /[\\/]/.test(decodedExtId)) {
      return null;
    }
    const normRel = normalizeExtensionRelPath(relPath);
    if (!normRel) return null;

    const existing = await this.readExtensionFile(decodedExtId, normRel);
    if (existing?.bytes) return existing;

    let rec = this.extensions.get(decodedExtId)
      || this._matchRecordByAlias(decodedExtId, this.extensions.values());
    if (!rec && typeof indexedDB !== 'undefined') {
      try {
        const all = await this._dbGetAll();
        rec = this._matchRecordByAlias(decodedExtId, all);
        if (rec && rec.enabled !== false) this.extensions.set(rec.id, rec);
      } catch (_) {}
    }
    if (!rec) return null;

    const repairKey = `${rec.id}::${normRel.toLowerCase()}`;
    if (this._inFlightAssetRepairs.has(repairKey)) {
      return this._inFlightAssetRepairs.get(repairKey);
    }

    const task = (async () => {
      const sourceRaw = rec.sourceUrl || rec.manifest?.homePage || '';
      const parsed = parseExtensionSourceUrl(sourceRaw);
      if (!parsed || parsed.kind !== 'github' || !parsed.owner || !parsed.repo) {
        return null;
      }
      const fetchFn = (typeof window !== 'undefined' && typeof window.fetch === 'function')
        ? window.fetch.bind(window)
        : (typeof fetch === 'function' ? fetch : null);
      if (!fetchFn) return null;

      const { owner, repo, proxyPrefix } = parsed;
      const branches = parsed.branch ? [parsed.branch] : ['main', 'master'];
      const cleanRel = normRel.replace(/^\/+/, '');
      for (const br of branches) {
        const rawGhUrl = `https://raw.githubusercontent.com/${owner}/${repo}/${br}/${cleanRel}`;
        const candidates = proxyPrefix
          ? [
              `${proxyPrefix}${rawGhUrl}`,
              `https://fastly.jsdelivr.net/gh/${owner}/${repo}@${br}/${cleanRel}`,
              `https://testingcf.jsdelivr.net/gh/${owner}/${repo}@${br}/${cleanRel}`,
              rawGhUrl,
            ]
          : [
              rawGhUrl,
              `https://fastly.jsdelivr.net/gh/${owner}/${repo}@${br}/${cleanRel}`,
              `https://testingcf.jsdelivr.net/gh/${owner}/${repo}@${br}/${cleanRel}`,
            ];
        for (const url of candidates) {
          try {
            const ctrl = typeof AbortController === 'function' ? new AbortController() : null;
            const timer = ctrl ? setTimeout(() => ctrl.abort(), 12000) : null;
            let res;
            try {
              res = await fetchFn(url, ctrl ? { signal: ctrl.signal, cache: 'no-store' } : { cache: 'no-store' });
            } finally {
              if (timer) clearTimeout(timer);
            }
            if (!res || !res.ok) continue;
            const ct = String(res.headers?.get?.('content-type') || '').toLowerCase();
            if (/\.css$/i.test(cleanRel) && ct.includes('text/html')) continue;
            const buf = await res.arrayBuffer();
            if (!buf || buf.byteLength === 0) continue;
            const mime = guessMime(cleanRel);
            rec.files = rec.files || {};
            rec.files[normRel] = { mime, data: buf };
            this.extensions.set(rec.id, rec);
            try { await this._dbPut(rec); } catch (_) {}
            try { await this._invalidateSwCache(rec.id); } catch (_) {}
            return {
              bytes: new Uint8Array(buf),
              mime,
              path: normRel,
              healed: true,
            };
          } catch (_) {}
        }
      }
      return null;
    })().finally(() => {
      this._inFlightAssetRepairs.delete(repairKey);
    });

    this._inFlightAssetRepairs.set(repairKey, task);
    return task;
  }

  _installXhrAssetFallback() {
    if (typeof window === 'undefined' || typeof XMLHttpRequest === 'undefined' || window.__dlExtXhrPatched) return;
    window.__dlExtXhrPatched = true;
    const origOpen = XMLHttpRequest.prototype.open;
    const origSend = XMLHttpRequest.prototype.send;
    const prefix = '/scripts/extensions/third-party/';
    XMLHttpRequest.prototype.open = function (method, url, ...rest) {
      this.__dlExtHit = null;
      try {
        const m = String(method || 'GET').toUpperCase();
        if (m === 'GET' || m === 'HEAD') {
          const u = new URL(String(url || ''), window.location?.href || 'http://127.0.0.1:18923/');
          if (u.origin === (window.location?.origin || u.origin) && u.pathname.startsWith(prefix)) {
            const tail = u.pathname.slice(prefix.length);
            const slash = tail.indexOf('/');
            if (slash > 0) {
              const extId = decodeURIComponent(tail.slice(0, slash));
              const relPath = tail.slice(slash + 1);
              const eng = window.__dlExtEngine;
              const sanitizedId = sanitizeExtId(extId);
              const hit = eng?.getVirtualFileRecord?.(extId, relPath)
                || (sanitizedId !== extId ? eng?.getVirtualFileRecord?.(sanitizedId, relPath) : null);
              if (hit) this.__dlExtHit = { hit, headOnly: m === 'HEAD', url: u.href };
            }
          }
        }
      } catch (_) {}
      return origOpen.call(this, method, url, ...rest);
    };
    XMLHttpRequest.prototype.send = function (body) {
      if (this.__dlExtHit) {
        const { hit, headOnly, url } = this.__dlExtHit;
        const finish = () => {
          try {
            const dec = new TextDecoder('utf-8');
            const bytes = typeof hit.data === 'string'
              ? new TextEncoder().encode(hit.data)
              : (hit.data instanceof ArrayBuffer ? new Uint8Array(hit.data) : hit.data);
            const text = headOnly ? '' : (typeof hit.data === 'string' ? hit.data : dec.decode(bytes));
            const respVal = this.responseType === 'arraybuffer'
              ? bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength)
              : (this.responseType === 'json' ? JSON.parse(text || 'null') : text);
            Object.defineProperty(this, 'readyState', { configurable: true, value: 4 });
            Object.defineProperty(this, 'status', { configurable: true, value: 200 });
            Object.defineProperty(this, 'statusText', { configurable: true, value: 'OK' });
            Object.defineProperty(this, 'responseURL', { configurable: true, value: url });
            Object.defineProperty(this, 'response', { configurable: true, value: respVal });
            if (!this.responseType || this.responseType === 'text') {
              Object.defineProperty(this, 'responseText', { configurable: true, value: text });
            }
            this.onreadystatechange?.(new Event('readystatechange'));
            this.onload?.(new ProgressEvent('load'));
            this.onloadend?.(new ProgressEvent('loadend'));
            this.dispatchEvent?.(new Event('readystatechange'));
            this.dispatchEvent?.(new ProgressEvent('load'));
            this.dispatchEvent?.(new ProgressEvent('loadend'));
          } catch (_) {}
        };
        setTimeout(finish, 0);
        return;
      }
      return origSend.call(this, body);
    };
  }

  _injectExtensionCssFromMemory(id, files, cssPath) {
    if (!cssPath || typeof document === 'undefined' || !document.head) return;
    const cssEntry = files?.[cssPath];
    if (!cssEntry?.data) return;
    const dec = new TextDecoder('utf-8');
    let cssText = typeof cssEntry.data === 'string'
      ? cssEntry.data
      : dec.decode(cssEntry.data instanceof ArrayBuffer ? new Uint8Array(cssEntry.data) : cssEntry.data);
    const cssDir = cssPath.includes('/') ? cssPath.slice(0, cssPath.lastIndexOf('/') + 1) : '';
    cssText = cssText.replace(/url\(\s*(['"]?)([^'")]+)\1\s*\)/gi, (full, q, rawUrl) => {
      const trimmed = String(rawUrl || '').trim();
      if (!trimmed || /^(?:data:|blob:|https?:|\/|#)/i.test(trimmed)) return full;
      try {
        const u = new URL(trimmed, `http://ext.local/${cssDir}`);
        const rel = decodeURIComponent(u.pathname.replace(/^\/+/, '')).split(/[?#]/)[0];
        const asset = files[rel];
        if (asset?.data && typeof URL?.createObjectURL === 'function') {
          const bUrl = URL.createObjectURL(new Blob([asset.data], { type: asset.mime || 'application/octet-stream' }));
          this._trackBlobUrl(id, bUrl);
          return `url("${bUrl}")`;
        }
      } catch (_) {}
      return full;
    });
    const prevEl = document.getElementById(`dl-ext-css-${id}`);
    if (prevEl) prevEl.remove();
    const styleEl = document.createElement('style');
    styleEl.id = `dl-ext-css-${id}`;
    styleEl.setAttribute('data-dl-ext', id);
    styleEl.textContent = cssText;
    document.head.appendChild(styleEl);
  }

  async _buildCompatHostBlobMap(id, compatImports, origin) {
    const out = new Map();
    if (!compatImports || typeof compatImports !== 'object' || typeof fetch !== 'function') return out;
    const entries = Object.entries(compatImports);
    if (entries.length === 0) return out;
    const extractExports = (code) => {
      const names = new Set();
      const s = String(code || '');
      for (const m of s.matchAll(/\bexport\s+(?:async\s+)?(?:function|class|const|let|var)\s+([A-Za-z_$][\w$]*)/g)) {
        names.add(m[1]);
      }
      for (const m of s.matchAll(/\bexport\s*\{([^}]+)\}/g)) {
        for (const part of m[1].split(',')) {
          const cleaned = part.trim();
          if (!cleaned) continue;
          const asM = cleaned.match(/\bas\s+([A-Za-z_$][\w$]*)$/);
          names.add(asM ? asM[1] : cleaned);
        }
      }
      return names;
    };
    const makeModUrl = (code) => {
      if (shouldUseDataUrlForModuleFallback()) {
        return `data:text/javascript;charset=utf-8,${encodeURIComponent(code)}`;
      }
      const bUrl = URL.createObjectURL(new Blob([code], { type: 'application/javascript' }));
      this._trackBlobUrl(id, bUrl);
      return bUrl;
    };
    const noopSnippet = [
      'const __dlAutoNoop = new Proxy(function () { return undefined; }, {',
      '  get(_t, p) { if (p === Symbol.toPrimitive) return () => ""; if (p === "then") return undefined; return __dlAutoNoop; },',
      '  apply() { return undefined; },',
      '  construct() { return __dlAutoNoop; },',
      '});',
    ].join('\n');

    await Promise.all(entries.map(async ([pathname, syms]) => {
      if (!Array.isArray(syms) || syms.length === 0) return;
      const fullUrl = `${origin}${pathname}`;
      try {
        const res = await fetch(fullUrl, { cache: 'no-store' });
        if (res.status === 404) {
          const validSyms = syms.filter((s) => /^[A-Za-z_$][A-Za-z0-9_$]*$/.test(s));
          const fallbackCode = [
            noopSnippet,
            'export default __dlAutoNoop;',
            ...validSyms.map((s) => `export const ${s} = __dlAutoNoop;`),
          ].join('\n');
          out.set(pathname, makeModUrl(fallbackCode));
          return;
        }
        if (res.ok) {
          const rawCode = await res.text();
          const existing = extractExports(rawCode);
          const missing = syms.filter((s) => !existing.has(s) && /^[A-Za-z_$][A-Za-z0-9_$]*$/.test(s));
          if (missing.length > 0) {
            const wrapperCode = [
              `export * from ${JSON.stringify(fullUrl)};`,
              noopSnippet,
              ...missing.map((s) => `export const ${s} = __dlAutoNoop;`),
            ].join('\n');
            out.set(pathname, makeModUrl(wrapperCode));
          }
        }
      } catch (_) {}
    }));
    return out;
  }

  _shouldFallbackToBlobOnSwImportError(swErr, id) {
    const msg = String(swErr?.message || swErr || '');
    const code = String(swErr?.code || '');
    const stack = String(swErr?.stack || '');
    if (
      code === 'ERR_MODULE_NOT_FOUND'
      || code === 'ERR_UNSUPPORTED_ESM_URL_SCHEME'
      || /Failed to fetch dynamically imported module|error loading dynamically imported module|Importing a module script failed|Failed to resolve module specifier|Unable to resolve specifier|does not provide an export named|Expected a JavaScript(?:-or-Wasm)? module script|MIME type|Cannot find module|NetworkError|Load failed/i.test(msg)
    ) {
      return true;
    }
    const encodedId = encodeURIComponent(String(id || ''));
    const rawId = String(id || '');
    if (
      stack.includes(`/scripts/extensions/third-party/${encodedId}/`)
      || (rawId && stack.includes(`/scripts/extensions/third-party/${rawId}/`))
    ) {
      return false;
    }
    return true;
  }

  async loadExtension(id) {
    const rec = this.extensions.get(id);
    if (!rec || rec.enabled === false) return false;
    if (!this._swBypassed && (!this.swReady || typeof navigator === 'undefined' || !navigator.serviceWorker?.controller)) {
      await this._initServiceWorker();
    }
    await this._registerCompatImportsForRecord(rec);
    if (this.loadedIds.has(id)) return true;

    const manifest = rec.manifest || {};
    const jsPath = String(manifest.js || '').split('?')[0].replace(/^\.\//, '');
    const cssPath = manifest.css ? String(manifest.css).split('?')[0].replace(/^\.\//, '') : '';

    try {
      if (/ny[-_]?bagu/i.test(String(id || '')) || String(manifest.display_name || '').includes('八股')) {
        try { globalThis.__dlEnsureNyBaguCompat?.(); } catch (_) {}
      }
      // 样式表始终直接从内存记录内联注入 <style>，彻底消除 clearCache/SW 切换导致的 CSS 404
      this._injectExtensionCssFromMemory(id, rec.files, cssPath);

      let extMod = null;
      let loadedViaSw = false;

      if (!this._swBypassed && this.swReady && typeof navigator !== 'undefined' && navigator.serviceWorker?.controller) {
        const base = `/scripts/extensions/third-party/${encodeURIComponent(id)}/`;
        const verQ = rec.installedAt ? `?t=${rec.installedAt}` : '';
        const rawJs = base + String(manifest.js || '').replace(/^\.\//, '');
        const jsUrl = rawJs.includes('?') ? `${rawJs}&t=${rec.installedAt || 0}` : `${rawJs}${verQ}`;
        try {
          extMod = await import(/* @vite-ignore */ jsUrl);
          loadedViaSw = true;
        } catch (swErr) {
          if (!this._shouldFallbackToBlobOnSwImportError(swErr, id)) {
            throw swErr;
          }
          this._swBypassed = true;
          this.swReady = false;
          console.warn(
            `[ExtensionEngine] SW 动态导入不可用，已无缝切换离线 Blob 沙箱加载拓展 ${id}:`,
            swErr?.message || swErr
          );
          try { navigator.serviceWorker?.register?.('./sw.js', { scope: './' })?.catch?.(() => {}); } catch (_) {}
        }
      }

      if (!loadedViaSw) {
        extMod = await this._loadViaBlobFallback(rec, jsPath, cssPath);
      }

      this._extModules = this._extModules || new Map();
      if (extMod) this._extModules.set(id, extMod);
      const entryHook = manifest?.hooks?.activate || manifest?.hooks?.enable;
      if (typeof entryHook === 'string' && typeof extMod?.[entryHook] === 'function') {
        try { await extMod[entryHook](); } catch (hookErr) {
          console.warn(`[ExtensionEngine] 拓展 ${id} ${entryHook} 钩子执行异常:`, hookErr);
        }
      }

      this.loadedIds.add(id);
      this.loadErrors.delete(id);
      if (typeof window !== 'undefined' && typeof window.dispatchEvent === 'function' && typeof CustomEvent === 'function') {
        try {
          window.dispatchEvent(new CustomEvent('dl_extension_loaded', {
            detail: { id, displayName: manifest.display_name || id },
          }));
        } catch (_) {}
      }
      console.log(`[ExtensionEngine] 已加载拓展: ${manifest.display_name || id} (${manifest.version || ''})`);
      return true;
    } catch (err) {
      const msg = err?.message || String(err);
      this.loadErrors.set(id, msg);
      console.error(`[ExtensionEngine] 加载拓展 ${id} 失败:`, err);
      return false;
    }
  }

  async _loadViaBlobFallback(rec, jsPath, cssPath) {
    const id = rec.id;
    const files = rec.files || {};

    this._injectExtensionCssFromMemory(id, files, cssPath);

    const jsEntry = files[jsPath];
    if (!jsEntry) throw new Error(`找不到拓展入口文件: ${jsPath}`);

    const origin = (typeof window !== 'undefined' && window.location?.origin && /^https?:/i.test(window.location.origin))
      ? window.location.origin
      : 'http://127.0.0.1:18923';
    const extRootPath = `/scripts/extensions/third-party/${encodeURIComponent(id)}/`;
    const dec = new TextDecoder('utf-8');

    const compatMap = (rec.compatScanVer >= 2 && rec.compatImports)
      ? rec.compatImports
      : this._scanCompatImports(id, files);
    const hostCompatBlobMap = await this._buildCompatHostBlobMap(id, compatMap, origin);

    const assetBlobCache = new Map();
    const getAssetBlobUrl = (relFile) => {
      const cleanRel = String(relFile || '').split(/[?#]/)[0].replace(/^\.?\/+/, '');
      if (assetBlobCache.has(cleanRel)) return assetBlobCache.get(cleanRel);
      const entry = files[cleanRel];
      if (!entry?.data) return null;
      const isCssAsset = /\.css$/i.test(cleanRel) || /^text\/css\b/i.test(String(entry.mime || ''));
      let assetUrl;
      // CSS 资产统一使用 data:text/css URL，避免拓展运行时通过 URL.searchParams.set('ver', ...) 给 blob: URL 追加查询参数导致 Chromium/WebView 下 Blob 查找失效
      if (isCssAsset || shouldUseDataUrlForModuleFallback()) {
        const rawTxt = typeof entry.data === 'string'
          ? entry.data
          : dec.decode(entry.data instanceof ArrayBuffer ? new Uint8Array(entry.data) : entry.data);
        assetUrl = `data:${isCssAsset ? 'text/css' : (entry.mime || 'text/plain')};charset=utf-8,${encodeURIComponent(rawTxt)}`;
      } else {
        assetUrl = URL.createObjectURL(new Blob([entry.data], { type: entry.mime || 'application/octet-stream' }));
        this._trackBlobUrl(id, assetUrl);
      }
      assetBlobCache.set(cleanRel, assetUrl);
      return assetUrl;
    };

    // 将同级 CSS（如 dist/index.css）映射为 Blob URL，确保 Shadow DOM 内样式可加载
    const jsDir = jsPath.includes('/') ? jsPath.slice(0, jsPath.lastIndexOf('/') + 1) : '';
    const siblingCssKey = jsDir + 'index.css';
    const siblingCssBlobUrl = files[siblingCssKey]
      ? getAssetBlobUrl(siblingCssKey)
      : (files['dist/index.css']
        ? getAssetBlobUrl('dist/index.css')
        : (files['index.css'] ? getAssetBlobUrl('index.css') : ''));

    // 递归构建拓展内部相对子模块（如 Auto-Rewrite 的 ./ui.js）与宿主相对路径（如 ../../../extensions.js）的 Blob URL 映射
    const blobByRelPath = new Map();
    const buildingSet = new Set();

    const buildModuleBlobUrl = (relFile) => {
      const cleanRel = String(relFile || '').replace(/^\.?\/+/, '');
      if (blobByRelPath.has(cleanRel)) return blobByRelPath.get(cleanRel);
      const entry = files[cleanRel];
      if (!entry || buildingSet.has(cleanRel)) return null;
      buildingSet.add(cleanRel);

      let src = typeof entry.data === 'string'
        ? entry.data
        : dec.decode(entry.data instanceof ArrayBuffer ? new Uint8Array(entry.data) : entry.data);

      if (siblingCssBlobUrl && cleanRel === jsPath) {
        src = src.replace(/(['"])\.\/index\.css(?:\?[^'"]*)?\1/g, () => JSON.stringify(siblingCssBlobUrl));
        const slugAliases = [id, this._extractRepoSlug(rec)]
          .filter(Boolean)
          .map((s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'));
        if (slugAliases.length > 0) {
          const absCssRe = new RegExp(
            `(['"])\\/scripts\\/extensions\\/third-party\\/(?:${slugAliases.join('|')})\\/dist\\/index\\.css(?:[?#][^'"]*)?\\1`,
            'gi'
          );
          src = src.replace(absCssRe, () => JSON.stringify(siblingCssBlobUrl));
        }
      }

      const virtualFileUrl = `${origin}${extRootPath}${cleanRel}`;
      const resolveHostOrExtUrl = (u) => {
        if (u.origin !== origin) return null;
        if (hostCompatBlobMap.has(u.pathname)) {
          return hostCompatBlobMap.get(u.pathname);
        }
        if (u.pathname.startsWith(extRootPath)) {
          const innerRel = decodeURIComponent(u.pathname.slice(extRootPath.length)).split('?')[0];
          if (files[innerRel]) {
            if (/\.m?js$/i.test(innerRel)) {
              return buildModuleBlobUrl(innerRel) || `${origin}${u.pathname}${u.search}`;
            }
            const assetBlob = getAssetBlobUrl(innerRel);
            if (assetBlob) return assetBlob;
          }
        }
        return `${origin}${u.pathname}${u.search}`;
      };

      const resolveSpec = (spec) => {
        const raw = String(spec || '').trim();
        if (!raw || /^(?:https?:|blob:|data:)/i.test(raw)) return null;
        if (raw === '/script.js' || raw === '/lib.js' || raw.startsWith('/lib/') || raw.startsWith('/scripts/') || raw.startsWith('/vendor/')) {
          try {
            return resolveHostOrExtUrl(new URL(raw, origin));
          } catch (_) {
            return `${origin}${raw}`;
          }
        }
        if (raw.startsWith('./') || raw.startsWith('../')) {
          try {
            return resolveHostOrExtUrl(new URL(raw, virtualFileUrl));
          } catch (_) {
            return null;
          }
        }
        return null;
      };

      // 先将 new URL('./xxx', import.meta.url) 中的拓展包内相对静态资源直接映射为离线 Blob，
      // 再将剩余非赋值的 import.meta.url 安全替换为虚拟 HTTP URL，杜绝 Vite 构建产物在 blob: 下构造相对 URL 抛 Invalid URL
      src = src
        .replace(/new\s+URL\(\s*(['"])([^'"]+)\1\s*,\s*import\.meta\.url\s*\)/g, (full, _q, relAsset) => {
          try {
            const u = new URL(relAsset, virtualFileUrl);
            if (u.origin === origin && u.pathname.startsWith(extRootPath)) {
              const innerRel = decodeURIComponent(u.pathname.slice(extRootPath.length)).split('?')[0];
              if (files[innerRel] && !/\.m?js$/i.test(innerRel)) {
                const bUrl = getAssetBlobUrl(innerRel);
                if (bUrl) return `new URL(${JSON.stringify(bUrl)})`;
              }
            }
          } catch (_) {}
          return `new URL(${JSON.stringify(relAsset)}, ${JSON.stringify(virtualFileUrl)})`;
        })
        .replace(/(\bfrom\s*)(['"])([^'"]+)\2/g, (full, kw, _q, spec) => {
          const next = resolveSpec(spec);
          return next ? `${kw}${JSON.stringify(next)}` : full;
        })
        .replace(/((?:^|[\r\n;{}])\s*import\s*)(['"])([^'"]+)\2/g, (full, kw, _q, spec) => {
          const next = resolveSpec(spec);
          return next ? `${kw}${JSON.stringify(next)}` : full;
        })
        .replace(/(\bimport\s*\(\s*)(['"])([^'"]+)\2(\s*\))/g, (full, pre, _q, spec, post) => {
          const next = resolveSpec(spec);
          return next ? `${pre}${JSON.stringify(next)}${post}` : full;
        })
        .replace(/\bimport\.meta\.url\b(?!\s*=)/g, () => JSON.stringify(virtualFileUrl));

      buildingSet.delete(cleanRel);
      let modUrl;
      if (shouldUseDataUrlForModuleFallback()) {
        modUrl = `data:text/javascript;charset=utf-8,${encodeURIComponent(src)}`;
      } else {
        const blob = new Blob([src], { type: 'application/javascript' });
        modUrl = URL.createObjectURL(blob);
        this._trackBlobUrl(id, modUrl);
      }
      blobByRelPath.set(cleanRel, modUrl);
      return modUrl;
    };

    const entryBlobUrl = buildModuleBlobUrl(jsPath);
    if (!entryBlobUrl) throw new Error(`构建拓展入口 Blob 失败: ${jsPath}`);
    return import(/* @vite-ignore */ entryBlobUrl);
  }

  async setEnabled(id, enabled) {
    const rec = this.extensions.get(id);
    if (!rec) return false;
    rec.enabled = Boolean(enabled);
    await this._dbPut(rec);
    const extMod = this._extModules?.get(id);
    if (rec.enabled) {
      if (!this.loadedIds.has(id)) {
        await this.loadExtension(id);
      } else {
        const enableHook = rec.manifest?.hooks?.enable || rec.manifest?.hooks?.activate;
        if (typeof enableHook === 'string' && typeof extMod?.[enableHook] === 'function') {
          try { await extMod[enableHook](); } catch (_) {}
        }
      }
    } else if (extMod) {
      const disableHook = rec.manifest?.hooks?.disable || rec.manifest?.hooks?.deactivate;
      if (typeof disableHook === 'string' && typeof extMod?.[disableHook] === 'function') {
        try { await extMod[disableHook](); } catch (_) {}
      }
    }
    return true;
  }

  _trackBlobUrl(id, url) {
    const arr = this._blobUrls.get(id) || [];
    arr.push(url);
    this._blobUrls.set(id, arr);
  }

  async uninstall(id) {
    this.extensions.delete(id);
    this.loadedIds.delete(id);
    this.loadErrors.delete(id);
    const urls = this._blobUrls.get(id);
    if (urls) {
      for (const u of urls) {
        try { URL.revokeObjectURL(u); } catch (_) {}
      }
      this._blobUrls.delete(id);
    }
    document.getElementById(`dl-ext-css-${id}`)?.remove();
    await this._invalidateSwCache(id);
    await this._dbDelete(id);
    return true;
  }

  async _invalidateSwCache(id) {
    await this._postSwMessage({ type: 'dl_ext_cache_invalidate', id });
  }

  async runGenerateInterceptors(chat, maxContext, type) {
    let aborted = false;
    let abortImmediately = false;
    let abortedBy = '';
    const ordered = Array.from(this.extensions.values())
      .filter((r) => r.enabled !== false && r.manifest?.generate_interceptor)
      .sort((a, b) => (a.manifest?.loading_order ?? 100) - (b.manifest?.loading_order ?? 100));

    for (const rec of ordered) {
      const fnName = rec.manifest.generate_interceptor;
      const fn = globalThis[fnName];
      if (typeof fn === 'function') {
        const abort = (immediately = true) => {
          aborted = true;
          if (!abortedBy) abortedBy = rec.manifest.display_name || rec.id;
          if (immediately !== false) abortImmediately = true;
        };
        try {
          await fn(chat, maxContext, abort, type);
          if (abortImmediately) return { aborted: true, by: abortedBy };
        } catch (err) {
          console.error(`[ExtensionEngine] 拦截器 ${fnName} 执行异常:`, err);
        }
      }
    }
    return aborted ? { aborted: true, by: abortedBy } : { aborted: false };
  }
}
