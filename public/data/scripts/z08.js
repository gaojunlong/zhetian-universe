/* 《遮天宇宙》本地图包。构建时写入原始清单字节的 SHA-256。 */

(() => {

  'use strict';

  const W = (() => {

    try { if (window.parent !== window && window.parent.document) return window.parent; } catch (_) {}

    return window;

  })();

  const pin = '261e42fc5019a5282c1591035ec64adca4aa5cb56021b7e0ba1607b5bcc007e7';

  const registry = W.__ZTLocalArtPools || (W.__ZTLocalArtPools = new W.Map());

  let pool = registry.get(pin);

  if (!pool) {

    // 只让父窗口持有纯数据。每个脚本框离开时都从工厂表撤下，浏览器可释放失活的执行环境。

    pool = new W.Object();

    pool.members = new W.Map();

    pool.urls = new W.Map();

    registry.set(pin, pool);

  }

  if (pool.members.has(window)) return;

  const member = { start, stop: null };

  pool.members.set(window, member);

  window.addEventListener('pagehide', leave, { once: true });

  function leave(event) {

    if (event.persisted) {

      window.addEventListener('pagehide', leave, { once: true });

      return;

    }

    pool.members.delete(window);

    if (pool.job && typeof pool.job.progress === 'function' && pool.job.progress instanceof window.Function) pool.job.progress = null;

    if (pool.owner !== member) return;

    member.stop();

    pool.owner = null;

    const next = pool.members.values().next().value;

    if (next && W !== window) next.start();

  }

  if (!pool.owner) start();

  function start() {

    pool.owner = member;



    const database = 'zt_local_art_packages_v1';

    const maxAssets = 2048;

    const maxImageBytes = 64 * 1024 * 1024;

    const maxManifestBytes = 2 * 1024 * 1024;

    const maxDirectoryBytes = 4 * 1024 * 1024;

    const decoder = new TextDecoder('utf-8', { fatal: true });

    const urls = pool.urls;

    const state = { supported: false, installed: false, installing: false, done: 0, total: 0, version: '', error: '' };

    let db, current, channel, writeTxn;

    let retired = false;

    const status = () => ({ ...state });

    const notify = type => W.dispatchEvent(new W.CustomEvent(type, { detail: status() }));

    function requireThat(condition, message) {

      if (!condition) throw new Error(message);

    }

    function errorText(error) {

      if (error && error.name === 'QuotaExceededError') return '浏览器存储空间不足，未安装这份图包。';

      if (error && ['NotReadableError', 'NotFoundError'].includes(error.name)) return '图包文件无法继续读取，请重新选择完整的压缩包。';

      if (error && ['SecurityError', 'InvalidStateError'].includes(error.name)) return '当前浏览器环境无法使用本地图包存储。';

      return error instanceof Error ? error.message : '本地图包读写失败，请重新选择图包。';

    }

    async function bytes(file, start, size) {

      requireThat(!retired, '图包校验已交给新的聊天页面。');

      requireThat(Number.isSafeInteger(start) && Number.isSafeInteger(size) && start >= 0 && size >= 0 && start + size <= file.size,

        '压缩包记录超出文件范围，文件可能未下载完整。');

      const data = new Uint8Array(await file.slice(start, start + size).arrayBuffer());

      requireThat(data.length === size, '图包读取不完整，请重新选择文件。');

      return data;

    }

    const view = data => new DataView(data.buffer, data.byteOffset, data.byteLength);

    const u16 = (v, n) => v.getUint16(n, true);

    const u32 = (v, n) => v.getUint32(n, true);

    const crcTable = Uint32Array.from({ length: 256 }, (_, n) => {

      for (let i = 0; i < 8; i++) n = (n >>> 1) ^ ((n & 1) ? 0xedb88320 : 0);

      return n >>> 0;

    });

    function crc32(data) {

      let value = 0xffffffff;

      for (let i = 0; i < data.length; i++) value = crcTable[(value ^ data[i]) & 255] ^ (value >>> 8);

      return (value ^ 0xffffffff) >>> 0;

    }

    // 局域网 HTTP 可能有 IndexedDB 而没有 SubtleCrypto。按 FIPS 180-4 处理每个 512 位分组。

    const shaRound = new Uint32Array([

      0x428a2f98,0x71374491,0xb5c0fbcf,0xe9b5dba5,0x3956c25b,0x59f111f1,0x923f82a4,0xab1c5ed5,

      0xd807aa98,0x12835b01,0x243185be,0x550c7dc3,0x72be5d74,0x80deb1fe,0x9bdc06a7,0xc19bf174,

      0xe49b69c1,0xefbe4786,0x0fc19dc6,0x240ca1cc,0x2de92c6f,0x4a7484aa,0x5cb0a9dc,0x76f988da,

      0x983e5152,0xa831c66d,0xb00327c8,0xbf597fc7,0xc6e00bf3,0xd5a79147,0x06ca6351,0x14292967,

      0x27b70a85,0x2e1b2138,0x4d2c6dfc,0x53380d13,0x650a7354,0x766a0abb,0x81c2c92e,0x92722c85,

      0xa2bfe8a1,0xa81a664b,0xc24b8b70,0xc76c51a3,0xd192e819,0xd6990624,0xf40e3585,0x106aa070,

      0x19a4c116,0x1e376c08,0x2748774c,0x34b0bcb5,0x391c0cb3,0x4ed8aa4a,0x5b9cca4f,0x682e6ff3,

      0x748f82ee,0x78a5636f,0x84c87814,0x8cc70208,0x90befffa,0xa4506ceb,0xbef9a3f7,0xc67178f2

    ]);

    function sha256Fallback(data) {

      const state = new Uint32Array([0x6a09e667,0xbb67ae85,0x3c6ef372,0xa54ff53a,0x510e527f,0x9b05688c,0x1f83d9ab,0x5be0cd19]);

      const words = new Uint32Array(64);

      const rotate = (x, n) => (x >>> n) | (x << (32 - n));

      function compress(block, offset) {

        for (let n = 0; n < 16; n++) words[n] = block.getUint32(offset + n * 4, false);

        for (let n = 16; n < 64; n++) {

          const x = words[n - 15], y = words[n - 2];

          const s0 = rotate(x, 7) ^ rotate(x, 18) ^ (x >>> 3);

          const s1 = rotate(y, 17) ^ rotate(y, 19) ^ (y >>> 10);

          words[n] = words[n - 16] + s0 + words[n - 7] + s1;

        }

        let [a,b,c,d,e,f,g,h] = state;

        for (let n = 0; n < 64; n++) {

          const s1 = rotate(e, 6) ^ rotate(e, 11) ^ rotate(e, 25);

          const t1 = (h + s1 + ((e & f) ^ (~e & g)) + shaRound[n] + words[n]) >>> 0;

          const s0 = rotate(a, 2) ^ rotate(a, 13) ^ rotate(a, 22);

          const t2 = (s0 + ((a & b) ^ (a & c) ^ (b & c))) >>> 0;

          h=g; g=f; f=e; e=(d+t1)>>>0; d=c; c=b; b=a; a=(t1+t2)>>>0;

        }

        state[0]+=a; state[1]+=b; state[2]+=c; state[3]+=d;

        state[4]+=e; state[5]+=f; state[6]+=g; state[7]+=h;

      }

      const full = data.length - data.length % 64;

      const v = view(data);

      for (let i = 0; i < full; i += 64) compress(v, i);

      const extra = data.length - full;

      const last = new Uint8Array(extra < 56 ? 64 : 128);

      last.set(data.subarray(full)); last[extra] = 0x80;

      const end = view(last);

      end.setUint32(last.length - 8, Math.floor(data.length / 0x20000000), false);

      end.setUint32(last.length - 4, data.length * 8, false);

      for (let i = 0; i < last.length; i += 64) compress(end, i);

      return Array.from(state, n => n.toString(16).padStart(8, '0')).join('');

    }

    async function hash(data) {

      if (!W.crypto || !W.crypto.subtle) return sha256Fallback(data);

      const result = new Uint8Array(await W.crypto.subtle.digest('SHA-256', data));

      return Array.from(result, n => n.toString(16).padStart(2, '0')).join('');

    }

    function fileName(raw) {

      try { return decoder.decode(raw); }

      catch (_) { throw new Error('图包文件名不是有效的 UTF-8 文本。'); }

    }

    async function directory(file) {

      requireThat(file && typeof file.slice === 'function' && file.size >= 22 && file.size < 0xffffffff, '请选择完整的本地图包 ZIP 文件。');

      const tail = await bytes(file, file.size - 22, 22);

      const end = view(tail);

      requireThat(u32(end, 0) === 0x06054b50 && u16(end, 4) === 0 && u16(end, 6) === 0 && u16(end, 20) === 0,

        '图包格式不符或尚未下载完整，请选用随卡提供的原始 ZIP。');

      const count = u16(end, 10), size = u32(end, 12), start = u32(end, 16);

      requireThat(count === u16(end, 8) && count >= 2 && count <= maxAssets + 1 && size <= maxDirectoryBytes && start + size === file.size - 22,

        '图包目录大小或文件数量不正确。');

      const central = await bytes(file, start, size), v = view(central);

      const entries = new Map();

      let pos = 0;

      for (let i = 0; i < count; i++) {

        requireThat(pos + 46 <= size && u32(v, pos) === 0x02014b50, '图包目录有缺损。');

        const flags = u16(v, pos + 8), crc = u32(v, pos + 16), length = u32(v, pos + 24);

        const namesize = u16(v, pos + 28), offset = u32(v, pos + 42);

        const next = pos + 46 + namesize + u16(v, pos + 30) + u16(v, pos + 32);

        requireThat(next <= size && namesize > 0 && namesize <= 1024 && u16(v, pos + 34) === 0 &&

          (flags & ~0x800) === 0 && u16(v, pos + 10) === 0 && u32(v, pos + 20) === length,

          '需要标准的无压缩、无加密图包。');

        const name = fileName(central.subarray(pos + 46, pos + 46 + namesize));

        requireThat(!entries.has(name) && offset + 30 <= start && length > 0 && length <= maxImageBytes, '图包有重复、超大或无效的成员。');

        entries.set(name, { name, namesize, flags, crc, length, offset });

        pos = next;

      }

      requireThat(pos === size && entries.has('manifest.json'), '图包缺少清单或包含未声明记录。');

      let cursor = 0;

      for (const entry of Array.from(entries.values()).sort((a, b) => a.offset - b.offset)) {

        requireThat(entry.offset === cursor, '图包出现重叠或未登记的数据。');

        const header = await bytes(file, cursor, 30 + entry.namesize), h = view(header);

        requireThat(u32(h, 0) === 0x04034b50 && u16(h, 6) === entry.flags && u16(h, 8) === 0 &&

          u32(h, 14) === entry.crc && u32(h, 18) === entry.length && u32(h, 22) === entry.length &&

          u16(h, 26) === entry.namesize && fileName(header.subarray(30)) === entry.name,

          '图包目录与文件头不一致。');

        entry.data = cursor + header.length + u16(h, 28);

        cursor = entry.data + entry.length;

        requireThat(cursor <= start, '图包内的图片超出文件范围。');

      }

      requireThat(cursor === start, '图包中的文件没有完整对齐。');

      return entries;

    }

    async function validate(file, progress) {

      requireThat(/^[0-9a-f]{64}$/.test(pin), '这张卡尚未配置配套图包的校验值。');

      const entries = await directory(file), manifest = entries.get('manifest.json');

      requireThat(manifest.length <= maxManifestBytes, '图包清单过大。');

      const data = await bytes(file, manifest.data, manifest.length);

      requireThat(await hash(data) === pin && crc32(data) === manifest.crc, '这份图包与当前卡不匹配，或清单已损坏。');

      let parsed;

      try { parsed = JSON.parse(decoder.decode(data)); } catch (_) { throw new Error('图包清单无法解析。'); }

      requireThat(parsed && parsed.format === 'zt-local-art-v1' && parsed.family === 'zhetian-cosmos' &&

        typeof parsed.version === 'string' && !!parsed.version && Array.isArray(parsed.assets) &&

        parsed.assets.length === entries.size - 1, '图包清单的类型、版本或图片数量不正确。');

      const spans = new Map();

      state.total = parsed.assets.length;

      progress();

      for (const asset of parsed.assets) {

        requireThat(asset && typeof asset.key === 'string' && /^(?:art|portraits\/(?:AB|C))\/[^/\\\x00-\x1f]+$/u.test(asset.key) &&

          !['.', '..'].includes(asset.key.split('/').pop()) && asset.path === asset.key + '.webp' &&

          !spans.has(asset.key) && /^[a-f0-9]{64}$/.test(asset.sha256), '图包清单含重复或无效的图片键。');

        const entry = entries.get(asset.path);

        requireThat(entry && entry.length === asset.bytes, '图包缺少图片或图片大小不符：' + asset.key);

        const raw = await bytes(file, entry.data, entry.length);

        requireThat(raw.length >= 20 && u32(view(raw), 0) === 0x46464952 && u32(view(raw), 8) === 0x50424557 &&

          crc32(raw) === entry.crc && await hash(raw) === asset.sha256, '图片校验未通过：' + asset.key);

        spans.set(asset.key, { start: entry.data, bytes: entry.length });

        state.done++;

        progress();

      }

      // Blob.slice 保留原文件快照。逐个校验期间只读一张图片，提交时保存一份原包与索引。

      return { version: parsed.version, spans, archive: file.slice(0, file.size, 'application/zip') };

    }

    function openDB() {

      return new Promise((resolve, reject) => {

        const req = W.indexedDB.open(database, 1);

        req.onupgradeneeded = () => { req.result.createObjectStore('packages'); };

        req.onsuccess = () => resolve(req.result);

        req.onerror = () => reject(req.error);

      });

    }

    function storage(mode, operation) {

      return new Promise((resolve, reject) => {

        const tx = db.transaction('packages', mode);

        if (mode === 'readwrite') writeTxn = tx;

        const result = operation(tx.objectStore('packages'));

        tx.oncomplete = () => { if (writeTxn === tx) writeTxn = null; resolve(result.result); };

        tx.onerror = tx.onabort = () => { if (writeTxn === tx) writeTxn = null; reject(tx.error || new Error('写入浏览器图包数据库失败。')); };

      });

    }

    function select(record) {

      if (!record || !record.archive || typeof record.archive.slice !== 'function' ||

        !record.spans || typeof record.spans.get !== 'function' || !record.spans.size) return false;

      current = record;

      Object.assign(state, { installed: true, version: record.version, total: record.spans.size, done: record.spans.size, error: '' });

      return true;

    }

    async function refresh() {

      if (retired || !db || state.installing) return;

      const record = await storage('readonly', store => store.get(pin));

      if (!retired && select(record)) notify('zt-local-art-changed');

    }

    const onFocus = () => { if (!current) refresh().catch(() => {}); };

    async function init() {

      if (retired) return status();

      try {

        requireThat(W.indexedDB && W.URL && W.URL.createObjectURL,

          '当前环境没有开放本地图包需要的浏览器存储或图片网址功能。');

        db = await openDB();

        if (retired) { db.close(); return status(); }

        state.supported = true;

        db.onversionchange = () => { db.close(); db = null; state.supported = false; };

        if (W.BroadcastChannel) {

          channel = new W.BroadcastChannel(database);

          channel.onmessage = event => { if (event.data === pin && !current) refresh().catch(() => {}); };

        } else {

          W.addEventListener('focus', onFocus);

        }

        const saved = await storage('readonly', store => store.get(pin));

        if (retired) return status();

        select(saved);

      } catch (error) { state.error = errorText(error); }

      if (retired) return status();

      if (pool.job && state.supported) runInstall(pool.job);

      else if (pool.job && !state.supported) { const previous = pool.job; pool.job = null; previous.reject(new Error(state.error)); }

      notify('zt-local-art-ready');

      return status();

    }

    function install(file, onProgress) {

      if (retired && W.ZTLocalArt && W.ZTLocalArt !== api) return W.ZTLocalArt.install(file, onProgress);

      if (retired) return W.Promise.reject(new Error('聊天已切换，请在新页面选择图包。'));

      if (!state.supported && !state.error) return api.ready.then(() => install(file, onProgress));

      if (!state.supported || !db) return W.Promise.reject(new Error(state.error || '当前环境无法使用本地图包数据库。'));

      if (pool.job) return W.Promise.reject(new Error('本页正在安装图包，请等这次安装结束。'));

      if (!file || typeof file.slice !== 'function' || !Number.isSafeInteger(file.size))

        return W.Promise.reject(new Error('请选择完整的本地图包 ZIP 文件。'));

      const job = new W.Object();

      job.file = new W.Blob([file]);

      job.progress = onProgress;

      const promise = new W.Promise((resolve, reject) => { job.resolve = resolve; job.reject = reject; });

      pool.job = job;

      runInstall(job);

      return promise;

    }

    async function runInstall(job) {

      Object.assign(state, { installing: true, done: 0, total: 0, error: '' });

      let lastUpdate = 0;

      const progress = () => {

        if (retired || pool.job !== job) return;

        if (typeof job.progress === 'function') { try { job.progress(status()); } catch (_) {} }

        if (!retired && (!state.installing || Date.now() - lastUpdate >= 120)) {

          lastUpdate = Date.now();

          notify('zt-local-art-progress');

        }

      };

      progress();

      try {

        const record = await validate(job.file, progress);

        if (retired) return;

        // 同一版本的并发提交具有相同清单与逐项哈希。旧版卡仍可按自己的清单键读取已验证的归档。

        await storage('readwrite', store => { store.put(record, pin); return store.put(pin, 'active'); });

        if (retired) return;

        select(record);

      } catch (error) {

        if (retired) return;

        state.error = errorText(error);

      } finally {

        if (!retired) {

          state.installing = false;

          if (current) { state.total = current.spans.size; state.done = current.spans.size; }

          progress();

        }

      }

      if (retired) return;

      pool.job = null;

      if (state.error) { job.reject(new Error(state.error)); return; }

      if (channel) channel.postMessage(pin);

      notify('zt-local-art-changed');

      job.resolve(status());

    }

    function url(key) {

      if (urls.has(key)) return urls.get(key);

      if (!current || !current.spans.has(key)) return '';

      const span = current.spans.get(key);

      urls.set(key, W.URL.createObjectURL(current.archive.slice(span.start, span.start + span.bytes, 'image/webp')));

      return urls.get(key);

    }

    async function loadUrl(key) { await api.ready; return url(key); }

    // 每个受信清单键至多保留一个切片网址。画布、样式表和暂时折起的头像可在当前页面继续使用原网址。

    function parentHide(event) {

      if (event.persisted) return;

      for (const value of urls.values()) W.URL.revokeObjectURL(value);

      urls.clear();

    }

    W.addEventListener('pagehide', parentHide);

    member.stop = () => {

      retired = true;

      if (pool.job) pool.job.progress = null;

      if (writeTxn) { try { writeTxn.abort(); } catch (_) {} }

      if (channel) channel.close();

      if (db) db.close();

      W.removeEventListener('focus', onFocus);

      W.removeEventListener('pagehide', parentHide);

      if (W.ZTLocalArt === api) delete W.ZTLocalArt;

      member.stop = null;

    };

    const api = { fingerprint: pin, status, install, url, loadUrl, ready: null };

    W.ZTLocalArt = api;

    api.ready = Promise.resolve().then(init);

  }

})();


;
/* ============================================================================
 * 遮天道卷状态栏.js —— 《遮天宇宙·卡+重制版》常驻青铜横梁 + 五卷道卷面板（BP-04）
 * 契约：docs/runtime-interface-contract.md（冻结版）
 *   - 样式只写在 #zt-dock-root / #zt-root / .zt-* / [data-zt-skin] 下，不碰酒馆全局样式
 *   - 所有按钮只调用 fillTavernInput 把文字填进 #send_textarea，绝不代发
 *   - 模型 / 玩家文本一律 createElement + textContent，不拼 innerHTML
 *   - 星图 Canvas 按需重绘：只有拖拽、缩放、切层、点选时画一帧；静止与收卷时没有帧循环
 * 对外：W.ZTStatusBar = { mount(hostEl, opts), refresh(statData), openTab(tabId), setSkin(skin), destroy() }
 * ========================================================================== */
(() => {
  'use strict';

  // ─────────────────────────── 1. 宿主窗口与旧实例清理 ───────────────────────────
  const W = (() => {
    try {
      if (window.parent && window.parent !== window && window.parent.document) return window.parent;
    } catch (_) {}
    return window;
  })();
  const D = W.document;
function __ztArt(name) { return 'data:image/gif;base64,R0lGODlhAQABAAD/ACwAAAAAAQABAAACADs=#zt-art-'+name; }
function __ztReleasePictures() {}

  const LOCAL_ART_EDITION = true;
// BEGIN LOCAL ART UI
const localArtUI = LOCAL_ART_EDITION ? (() => {
  // 同一张卡的开局和状态栏可能处于分别销毁的酒馆助手 iframe。
  const owner = 'zt' + Math.random().toString(36).slice(2);
  const own = '[data-zt-ui-owner="' + owner + '"]';
  let active = true;
  const transparent = 'data:image/gif;base64,R0lGODlhAQABAAD/ACwAAAAAAQABAAACADs=';
  const prefix = transparent + '#zt-art-';
  const cssKeys = new Set();
  const loads = new Map();
  let generation = 0;
  let latestProgress = null;
  let skipPrompt = false;
  try { skipPrompt = W.localStorage.getItem('zt_local_art_skip_v1') === '1'; } catch (_) {}

  function keyOf(src) {
    if (typeof src !== 'string' || !src.startsWith(prefix)) return '';
    const key = src.slice(prefix.length);
    return /^[a-z0-9-]+$/i.test(key) ? key : '';
  }
  function current(key) { return W.ZTLocalArt?.url('art/' + key) || ''; }
  function load(key) {
    const art = W.ZTLocalArt;
    if (!active || !art?.status().installed) return Promise.resolve('');
    if (loads.has(key)) return loads.get(key);
    const rev = generation;
    const task = Promise.resolve(art.loadUrl('art/' + key)).then(url => rev === generation ? url : '', () => '').finally(() => {
      if (loads.get(key) === task) loads.delete(key);
    });
    loads.set(key, task);
    return task;
  }
  function bind(el, src, attr = 'src') {
    const key = keyOf(src);
    if (!key) return false;
    el.setAttribute('data-zt-ui-owner', owner);
    el.setAttribute('data-zt-ui-art', key);
    el.setAttribute('data-zt-ui-attr', attr);
    const apply = url => {
      if (active && url && el.getAttribute('data-zt-ui-owner') === owner && el.getAttribute('data-zt-ui-art') === key && el.getAttribute(attr) !== url) el.setAttribute(attr, url);
    };
    const hit = current(key);
    if (hit) apply(hit);
    else if (el.hasAttribute(attr)) el.removeAttribute(attr);
    if (!hit) load(key).then(apply);
    return true;
  }
  function setCssKey(key) {
    const apply = url => {
      if (!active) return;
      if (url) D.documentElement.style.setProperty('--' + owner + '-art-' + key, 'url("' + url + '")');
      else D.documentElement.style.removeProperty('--' + owner + '-art-' + key);
    };
    const hit = current(key);
    apply(hit);
    if (!hit) load(key).then(url => { if (url) apply(url); });
  }
  function css(raw) {
    if (typeof raw !== 'string' || !raw.includes(prefix)) return raw;
    return raw.replace(/url\((["']?)([^)]+?)\1\)/g, (original, quote, src) => {
      const key = keyOf(src);
      if (!key) return original;
      if (!cssKeys.has(key)) { cssKeys.add(key); setCssKey(key); }
      return 'var(--' + owner + '-art-' + key + ', none)';
    });
  }
  let floorEvent = 0;
  function refreshFloor() {
    if (!active || floorEvent) return;
    floorEvent = W.setTimeout(() => {
      floorEvent = 0;
      W.dispatchEvent(new W.CustomEvent('zt-art-ready'));
    }, 20);
  }
  function floor(key) {
    const hit = current(key);
    if (!hit && W.ZTLocalArt?.status().installed) load(key).then(url => { if (url) refreshFloor(); });
    return hit;
  }
  function paint(section) {
    const stat = latestProgress || W.ZTLocalArt?.status();
    const opening = section.dataset.ztArtControls === 'opening';
    if (opening && (skipPrompt || stat?.installed && !stat.installing && !stat.error)) { section.hidden = true; return; }
    section.hidden = false;
    const choose = section.querySelector('[data-art-choose]');
    const info = section.querySelector('[role="status"]');
    const disabled = !stat || stat.supported === false || !!stat.installing;
    choose.disabled = disabled;
    choose.textContent = stat?.error ? '重试装入美术包' : stat?.installed ? '重新装入美术包' : '装入美术包';
    info.textContent = !stat ? '正在读取本地图库…' : stat.supported === false ? '此环境无法保存美术包，可以继续文字开局。' : stat.installing ? '正在装入 ' + (stat.done || 0) + ' / ' + (stat.total || 0) : stat.error ? String(stat.error) : stat.installed ? '美术包已存入本机。' : '选择随卡的美术包 ZIP，稍后也可在天枢匣补装。';
    section.setAttribute('aria-busy', stat?.installing ? 'true' : 'false');
  }
  function controls(placement) {
    const section = D.createElement('section');
    section.dataset.ztArtControls = placement;
    section.setAttribute('data-zt-ui-owner', owner);
    section.className = placement === 'opening' ? 'zt-art-import zt-art-import-opening' : 'zt-tool-well zt-art-import';
    section.setAttribute('aria-label', '本地美术包');
    const choose = D.createElement('button');
    choose.type = 'button';
    choose.className = placement === 'opening' ? 'zt-altar-secondary' : 'zt-btn';
    choose.dataset.artChoose = '';
    const input = D.createElement('input');
    input.type = 'file'; input.accept = '.zip,application/zip,application/x-zip-compressed';
    input.hidden = true; input.setAttribute('aria-label', '选择美术包 ZIP');
    const info = D.createElement('div');
    info.setAttribute('role', 'status'); info.setAttribute('aria-live', 'polite');
    info.className = 'zt-art-message';
    section.append(choose, input);
    if (placement === 'opening') {
      const skip = D.createElement('button'); skip.type = 'button'; skip.textContent = '暂时跳过'; skip.className = 'zt-altar-secondary';
      skip.addEventListener('click', () => {
        skipPrompt = true;
        try { W.localStorage.setItem('zt_local_art_skip_v1', '1'); } catch (_) {}
        section.closest('.zt-altar-menu')?.querySelector('[data-zt-action]')?.focus();
        paintAll();
      });
      section.append(skip);
    }
    section.append(info);
    choose.addEventListener('click', () => { if (!choose.disabled) input.click(); });
    input.addEventListener('change', async () => {
      const file = input.files?.[0];
      input.value = '';
      if (!file || !W.ZTLocalArt || W.ZTLocalArt.status().installing) return;
      const progress = state => {
        if (!active) return;
        latestProgress = state;
        W.dispatchEvent(new W.Event('zt-local-art-ui-progress'));
      };
      try {
        progress({ ...W.ZTLocalArt.status(), installing: true, error: '', done: 0, total: 0 });
        await W.ZTLocalArt.install(file, progress);
        if (!active) return;
        latestProgress = null;
      } catch (err) {
        if (!active) return;
        latestProgress = { ...W.ZTLocalArt.status(), installing: false, error: err?.message || '装入失败，请重新选择美术包。' };
      }
      W.dispatchEvent(new W.Event('zt-local-art-ui-progress'));
    });
    paint(section);
    return section;
  }
  function paintAll() { if (active) D.querySelectorAll(own + '[data-zt-art-controls]').forEach(paint); }
  function refresh() {
    if (!active) return;
    generation++;
    loads.clear();
    latestProgress = null;
    cssKeys.forEach(setCssKey);
    D.querySelectorAll(own + '[data-zt-ui-art]').forEach(el => bind(el, prefix + el.getAttribute('data-zt-ui-art'), el.getAttribute('data-zt-ui-attr') || 'src'));
    paintAll();
    refreshFloor();
  }
  function dispose() {
    if (!active) return;
    active = false;
    generation++;
    loads.clear();
    latestProgress = null;
    if (floorEvent) W.clearTimeout(floorEvent);
    W.removeEventListener('zt-local-art-ready', refresh);
    W.removeEventListener('zt-local-art-changed', refresh);
    W.removeEventListener('zt-local-art-ui-progress', paintAll);
    cssKeys.forEach(key => D.documentElement.style.removeProperty('--' + owner + '-art-' + key));
    cssKeys.clear();
  }
  W.addEventListener('zt-local-art-ready', refresh);
  W.addEventListener('zt-local-art-changed', refresh);
  W.addEventListener('zt-local-art-ui-progress', paintAll);
  return { bind, css, floor, controls, dispose };
})() : null;
// END LOCAL ART UI

  // BEGIN DISPLAY LABELS
  function cleanActTitle(value) {
    const text = String(value ?? '').trim();
    const id = /^(?:([ZWS])(\d{2})(?:-(\d{2}))?|(DL|XG|SH|TG|HG|DC)(?:-(\d{2}))?)(?=\s|$)\s*/i.exec(text);
    if (!id) return text;
    if (text.length > id[0].length) return text.slice(id[0].length);
    const books = { Z:'遮天', W:'乱古', S:'圣墟', DL:'帝落', XG:'仙古', SH:'神话', TG:'太古', HG:'荒古', DC:'断层' };
    return books[(id[1] || id[4]).toUpperCase()] + (id[2] ? '·第'+Number(id[2])+'卷' : '') + (id[3] || id[5] ? '·第'+Number(id[3] || id[5])+'幕' : '');
  }
  function formatChapCode(value) {
    const books = { 'Z-C':'遮天', 'W-C':'乱古', 'S-C':'圣墟', 'DL-S':'帝落', 'XG-S':'仙古', 'SH-S':'神话', 'TG-S':'太古', 'HG-S':'荒古', 'DC-S':'断层' };
    const label = (prefix,number) => books[prefix]+'·第'+Number(number)+(prefix.endsWith('C') ? '章' : '节');
    return String(value ?? '').replace(/\b([ZWS]-C|(?:DL|XG|SH|TG|HG|DC)-S)(\d+)(?:\s*(?:\.\.|[–—~～至-])\s*(?:([ZWS]-C|(?:DL|XG|SH|TG|HG|DC)-S))?(\d+))?(?![A-Za-z0-9])/g,
      (_,prefix,first,other,last) => !last ? label(prefix,first) : other && other !== prefix ? label(prefix,first)+'–'+label(other,last) : books[prefix]+'·第'+Number(first)+'–'+Number(last)+(prefix.endsWith('C') ? '章' : '节'));
  }
  function cleanRankLabel(value) {
    const names = ['超脱路尽','路尽仙帝','准仙帝境','无上仙王','红尘真仙','极道至尊','准帝九重','圣道横渡','仙台王者','筑基秘境'];
    return String(value ?? '').replace(/\bR([0-9])\b/gi, (_,n)=>names[n]);
  }
  function formatErasText(value) {
    const names = ['帝落','仙古','乱古','神话','太古','荒古','遮天','断层','圣墟'];
    return String(value ?? '').replace(/\bE0\s*[–—~-]\s*E8\b/g,'九大纪元')
      .replace(/\bE([0-8])\b(?:[ \t]+(?=E[0-8]\b))?/g,(match,n)=>names[n]+(/\s$/.test(match) ? ' · ' : ''));
  }
  function cnLevel(value) {
    return ['零重','一重','二重','三重','四重'][Math.min(4,Math.max(0,Math.trunc(Number(value) || 0)))];
  }
  // 只格式化呈现给读者的字符串。存档值、筛选键、补丁原文和调试标题由各调用处保留。
  function formatSceneText(value, resolveRole) {
    const text = String(value ?? '');
    if (!/[A-Za-z]/.test(text)) return text;
    const volBooks = { Z:'遮天', W:'乱古', S:'圣墟' };
    return cleanRankLabel(formatErasText(formatChapCode(text)))
      .replace(/\b([ZWS])(\d{2})\s*([\/–—~-])\s*(?:(\1)(\d{2})|(\d{2}))\b/g, (m,b,v1,sep,b2,v2a,v2b) => {
        if (!b2 && sep === '-' && !/\s/.test(m)) return m;
        return volBooks[b]+'·第'+Number(v1)+(sep === '/' ? '/' : '–')+Number(v2a || v2b)+'卷';
      })
      .replace(/\b(?:[ZWS]\d{2}(?:-\d{2})?|(?:DL|XG|SH|TG|HG|DC)-\d{2})\b(?![-\w])([ \t]*)/g,
        (full,space,offset,whole) => {
          const code = full.slice(0,full.length-space.length);
          if (offset === 0 && space && !/[，。；]/.test(whole) && /[\u3400-\u9fff]/.test(whole[offset+full.length] || '')) return '';
          return cleanActTitle(code)+space;
        })
      .replace(/(帝落|仙古|乱古|神话|太古|荒古|遮天|断层|圣墟)[ \t]+\1·/g,'$1·')
      .replace(/(?<![#A-Za-z0-9-])C(\d{3,4})(?:\s*(?:\.\.|[–—~～至-])\s*C?(\d{3,4}))?(?![A-Za-z0-9])/g,
        (_,first,last) => last ? '第'+Number(first)+'–'+Number(last)+'章' : '第'+Number(first)+'章')
      .replace(/[ \t]*\bLv\.\s*([0-4])(\+)?[ \t]*/gi,(full,n,plus,offset,whole) =>
        cnLevel(n)+(plus && !whole.slice(offset+full.length).startsWith('以上') ? '以上' : ''))
      .replace(/\b([SAB])\s*档/g,(_,grade)=>({S:'天命主脉',A:'当世名宿',B:'红尘群像'}[grade]))
      .replace(/\bCHAR-[A-Z0-9]+(?:-[A-Z0-9]+)*/gi,id=>resolveRole?.(id) || '未具名人物');
  }
  // END DISPLAY LABELS
  const SELF = window;
  const VERSION = '1.0.0';

  try { if (W.ZTStatusBar && typeof W.ZTStatusBar.destroy === 'function') W.ZTStatusBar.destroy(); } catch (_) {}

  // ─────────────────────────── 2. 小工具 ───────────────────────────
  const SVGNS = 'http://www.w3.org/2000/svg';
  const isObj = (v) => !!v && typeof v === 'object' && !Array.isArray(v);
  const asArr = (v) => (Array.isArray(v) ? v : (v == null || v === '' ? [] : [v]));
  const S = (v) => (v == null ? '' : String(v));
  const N = (v, d = 0) => { const n = typeof v === 'number' ? v : parseFloat(v); return Number.isFinite(n) ? n : d; };
  const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
  const cut = (v, n) => { const t = S(v); return t.length > n ? t.slice(0, Math.max(1, n - 1)) + '…' : t; };
  const fmtNum = (v) => { const n = Math.round(N(v)); return String(n).replace(/\B(?=(\d{3})+(?!\d))/g, ','); };
  const get = (o, path, d) => {
    let cur = o;
    for (const k of path.split('.')) { if (cur == null || typeof cur !== 'object') return d; cur = cur[k]; }
    return cur == null ? d : cur;
  };
  const setPath = (o, keys, value) => {
    let cur = o;
    for (let i = 0; i < keys.length - 1; i++) { if (!isObj(cur[keys[i]])) cur[keys[i]] = {}; cur = cur[keys[i]]; }
    cur[keys[keys.length - 1]] = value;
  };
  const clone = (o) => (o == null ? o : JSON.parse(JSON.stringify(o)));
  function hashStr(str) {
    let x = 2166136261 >>> 0;
    for (let i = 0; i < str.length; i++) { x ^= str.charCodeAt(i); x = Math.imul(x, 16777619) >>> 0; }
    return x >>> 0;
  }
  /** 确定性随机数：同一 spaceId 永远生成同一张阵图，不占包体 */
  function rngOf(seed) {
    let a = (typeof seed === 'number' ? seed : hashStr(S(seed))) >>> 0;
    return function () {
      a = (a + 0x6D2B79F5) >>> 0;
      let t = a;
      t = Math.imul(t ^ (t >>> 15), t | 1);
      t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }
  function hexA(hex, a) {
    const m = /^#?([0-9a-f]{6})$/i.exec(S(hex));
    if (!m) return 'rgba(128,128,128,' + a + ')';
    const n = parseInt(m[1], 16);
    return 'rgba(' + ((n >> 16) & 255) + ',' + ((n >> 8) & 255) + ',' + (n & 255) + ',' + a + ')';
  }

  const dockLabel = value => formatSceneText(value,id=>state.stat?.人物?.永久名册?.[id]?.标准真名 || W.ZTAvatars?.canon?.(id));
  function applyAttrs(el, attrs) {
    if (!attrs) return;
    for (const k of Object.keys(attrs)) {
      const v = attrs[k];
      if (v == null || v === false) continue;
      if (k === 'class') el.setAttribute('class', v);
      else if (k === 'text') el.textContent = dockLabel(v);
      else if (k === 'title' || k === 'aria-label') el.setAttribute(k,dockLabel(v));
      else if ((k === 'src' || k === 'href') && LOCAL_ART_EDITION && localArtUI?.bind(el, v, k)) continue;
      else if (k === 'on') { for (const ev of Object.keys(v)) el.addEventListener(ev, v[ev]); }
      else if (k === 'style') { if (typeof v === 'string') el.setAttribute('style', LOCAL_ART_EDITION ? localArtUI.css(v) : v); else for (const p of Object.keys(v)) el.style.setProperty(p, LOCAL_ART_EDITION ? localArtUI.css(S(v[p])) : S(v[p])); }
      else if (k === 'data') { for (const dk of Object.keys(v)) if (v[dk] != null) el.setAttribute('data-' + dk, S(v[dk])); }
      else el.setAttribute(k, v === true ? '' : S(v));
    }
  }
  function addKids(el, kids) {
    for (const kid of kids) {
      if (kid == null || kid === false) continue;
      if (Array.isArray(kid)) addKids(el, kid);
      else if (typeof kid === 'string' || typeof kid === 'number') el.appendChild(D.createTextNode(dockLabel(kid)));
      else el.appendChild(kid);
    }
  }
  /** HTML 节点构造器：文本只走 textContent / TextNode */
  function h(tag, attrs, ...kids) { const el = D.createElement(tag); applyAttrs(el, attrs); addKids(el, kids); return el; }
  /** SVG 节点构造器 */
  function s(tag, attrs, ...kids) { const el = D.createElementNS(SVGNS, tag); applyAttrs(el, attrs); addKids(el, kids); return el; }
  function clear(el) { while (el && el.firstChild) el.removeChild(el.firstChild); return el; }
  function addCls(el, ...cls) {
    if (!el) return;
    if (el.classList && typeof el.classList.add === 'function') el.classList.add(...cls);
    else {
      const cur = new Set(S(el.getAttribute && el.getAttribute('class')).split(/\s+/).filter(Boolean));
      for (const c of cls) if (c) cur.add(c);
      if (el.setAttribute) el.setAttribute('class', Array.from(cur).join(' '));
    }
  }
  function setData(el, key, val) {
    if (!el) return;
    const camel = String(key).replace(/-([a-z])/g, (_, ch) => ch.toUpperCase());
    if (el.dataset) el.dataset[camel] = S(val);
    else if (el.setAttribute) el.setAttribute('data-' + key, S(val));
  }
  function btn(label, onClick, cls, title) {
    return h('button', { type: 'button', class: 'zt-btn' + (cls ? ' ' + cls : ''), title: title || null, on: { click: onClick } }, label);
  }
  const CN_NUM = { 一: 1, 二: 2, 两: 2, 三: 3, 四: 4, 五: 5, 六: 6, 七: 7, 八: 8, 九: 9, 十: 10, 十一: 11, 十二: 12 };
  function cnCount(text, unitRe) {
    const m = new RegExp('(十[一二]?|[一二两三四五六七八九十]|\\d{1,2})\\s*' + unitRe).exec(S(text));
    if (!m) return 0;
    return CN_NUM[m[1]] || N(m[1], 0);
  }

  // ─────────────────────────── 3. 常量：九纪元、六皮肤、九秘、唯一重宝 ───────────────────────────
  const ERAS = [
    { id: 'E0', code: '帝落', name: '帝落时代与原初前史', skin: 'dahuang', body: 'dongtian', law: '原始骨文创法路' },
    { id: 'E1', code: '仙古', name: '仙古纪元', skin: 'dahuang', body: 'dongtian', law: '三道仙气合仙种法' },
    { id: 'E2', code: '乱古', name: '乱古纪元', skin: 'dahuang', body: 'dongtian', law: '乱古今世法 · 以身为种' },
    { id: 'E3', code: '神话', name: '神话时代', skin: 'muqi', body: 'mijing', law: '上古五秘境法 · 九秘源流' },
    { id: 'E4', code: '太古', name: '太古时代', skin: 'tongguan', body: 'mijing', law: '古皇血脉返祖法 · 双皇真经' },
    { id: 'E5', code: '荒古', name: '荒古时代', skin: 'baiyi', body: 'mijing', law: '无诅咒荒古五秘境法' },
    { id: 'E6', code: '遮天', name: '后荒古·叶凡纪元', skin: 'tongguan', body: 'mijing', law: '破诅咒五秘境法 · 红尘仙路' },
    { id: 'E7', code: '断层', name: '断层与阴阳割裂期', skin: 'shiguan', body: 'jiasuo', law: '上古呼吸法 · 阳间混元路' },
    { id: 'E8', code: '圣墟', name: '花粉复苏与阳间纪元', skin: 'shiguan', body: 'jiasuo', law: '后文明花粉路 · 场域融身新法' },
  ];
  const ERA_MAP = Object.fromEntries(ERAS.map((e) => [e.id, e]));
  const eraIndexOf = (st) => {
    const id = S(get(st, '时空.当前纪元ID', ''));
    let i = ERAS.findIndex((e) => e.id === id);
    if (i < 0) { const code = S(get(st, '时空.当前纪元码', '')); i = ERAS.findIndex((e) => e.code === code); }
    return i < 0 ? 6 : i;
  };

  const SKINS = [
    { id: 'tongguan', name: '三世铜棺', src: '九龙拉棺古铜棺', dark: true, bg: '#080C0E', bg2: '#0F1719', bg3: '#172225', ink: '#E6E0D4', ink2: '#98A39B', pri: '#3B7A6C', sec: '#C89B40', line: '#4C5A4E', gold: '#C89B40', warn: '#C8553A' },
    { id: 'muqi', name: '玄黄母气', src: '万物母气鼎', dark: true, bg: '#100D09', bg2: '#1A150D', bg3: '#261E12', ink: '#F2EAD8', ink2: '#B3A688', pri: '#D4A24C', sec: '#B83328', line: '#5E4A22', gold: '#D4A24C', warn: '#D0452F' },
    { id: 'zhuofeng', name: '太玄拙峰', src: '拙峰自然大道', dark: false, bg: '#EFE9DC', bg2: '#E6DECC', bg3: '#DBD1BA', ink: '#1C1B18', ink2: '#5E594E', pri: '#3F6246', sec: '#8A5A2B', line: '#B5A98C', gold: '#8A5A2B', warn: '#9E3A26' },
    { id: 'baiyi', name: '荒古白衣', src: '狠人白衣与鬼脸面具', dark: false, bg: '#F7F6F4', bg2: '#EDECE8', bg3: '#E1E0DB', ink: '#22252A', ink2: '#6B7078', pri: '#9E2B25', sec: '#6A7B8A', line: '#C4C6C8', gold: '#9A8250', warn: '#9E2B25' },
    { id: 'dahuang', name: '大荒兽骨', src: '石村原始真解与柳神', dark: true, bg: '#130E0A', bg2: '#1D1610', bg3: '#2A1F16', ink: '#EDE3D2', ink2: '#AD9E86', pri: '#D97B29', sec: '#8BC34A', line: '#5A4330', gold: '#D9A441', warn: '#D8502A' },
    { id: 'shiguan', name: '昆仑石罐', src: '楚风石罐与彼岸花', dark: true, bg: '#0A1017', bg2: '#111A24', bg3: '#1A2633', ink: '#DCE6F0', ink2: '#8FA0B3', pri: '#4CA6E8', sec: '#2FA87E', line: '#34475C', gold: '#C9B26A', warn: '#D06A5A' },
  ];
  const SKIN_MAP = Object.fromEntries(SKINS.map((k) => [k.id, k]));
  const MOTIONS = [['full', '完整'], ['reduced', '简约'], ['off', '关闭']];
  const FONT_STEPS = [[0.9, '小'], [1, '中'], [1.12, '大'], [1.25, '特大']];

  const NINE_SECRETS = [
    ['临', '护体'], ['兵', '控兵'], ['斗', '攻伐'], ['者', '疗伤'], ['皆', '十倍战力'],
    ['数', '天机'], ['组', '阵纹'], ['前', '元神预知'], ['行', '极速'],
  ];
  const TIER_COLOR = { 白: '#D8D6CC', 黄: '#D6B04A', 紫: '#9160D6', 红: '#C9463C', 金: '#F0C24A', 彩: '#D4A853', 厄: '#6E7B45', 绝: '#9E2B25' };
  const TIER_META = {
    白: { label: '白寒石', art: __ztArt("tier-white"), color: '#D8D6CC', darkText: true },
    黄: { label: '黄青铜', art: __ztArt("tier-yellow"), color: '#D6B04A', darkText: true },
    紫: { label: '紫晶髓', art: __ztArt("tier-purple"), color: '#9160D6', darkText: false },
    红: { label: '红太初血髓', art: __ztArt("tier-red"), color: '#C9463C', darkText: false },
    金: { label: '金皇道帝玉', art: __ztArt("tier-gold"), color: '#F0C24A', darkText: true },
    彩: { label: '彩混沌仙石', art: __ztArt("tier-color"), color: '#D4A853', darkText: true },
    厄: { label: '厄绿铜蚀骨', art: __ztArt("tier-bane"), color: '#6E7B45', darkText: false },
    绝: { label: '绝黑血裂碑', art: __ztArt("tier-doom"), color: '#9E2B25', darkText: false },
  };
  const CORE_CATALOG = [
    { id: 'core-01', name: '红尘争渡', art: __ztArt("core-01"), focus: '微末崛起，同辈百战争锋，踏星空古路或三千州登顶', track: '争渡锋芒、道心圆满度', eras: 'E2 E5 E6 E8' },
    { id: 'core-02', name: '诸天万道', art: __ztArt("core-02"), focus: '观原始骨文，融百家帝经自创母经，推演源天与场域', track: '自创母经卷数、万道共鸣率', eras: 'E0 E1 E3 E7' },
    { id: 'core-03', name: '黑暗动乱', art: __ztArt("core-03"), focus: '边荒帝关与魂河死战，平定禁区，或执掌禁区落子', track: '苍生薪火值、禁区威慑度', eras: 'E1 E4 E5 E6 E8' },
    { id: 'core-04', name: '逆活证道', art: __ztArt("core-04"), focus: '寿元压迫下晚年斩尸蜕变，褪旧血冲击红尘仙', track: '当前蜕变世数、生机枯荣态', eras: 'E3 E4 E5 E6' },
    { id: 'core-05', name: '凡尘微光', art: __ztArt("core-05"), focus: '仙凡寿元错位下的故人亲眷守护与意难平救赎', track: '红尘羁绊缕、遗憾消解度', eras: 'E2 E5 E6 E8' },
    { id: 'core-06', name: '万古孤旅', art: __ztArt("core-06"), focus: '自封仙源横跨百万年纪元更迭，醒来旧友皆成古史黄土', track: '跨世沧桑印、故人遗愿表', eras: '跨纪元封源局' },
    { id: 'core-07', name: '道统传薪', art: __ztArt("core-07"), focus: '立圣地、天庭或第一山，收徒授法与多代换代', track: '道统品阶、气运昌隆度', eras: '全纪元通用' },
    { id: 'core-08', name: '岁月棋局', art: __ztArt("core-08"), focus: '借石罐与欺天阵纹隐于幕后，在超脱注视边缘落子布局', track: '天机遮蔽率、暗棋落子数', eras: 'E3 E5 E6 E7 E8' },
    { id: 'core-09', name: '源天寻龙', art: __ztArt("core-09"), focus: '寻龙点穴、圣城石坊切涨奇石、探古矿破源阵', track: '源术品阶、切涨奇珍数', eras: 'E5 E6 E8' },
    { id: 'core-10', name: '红尘逍遥', art: __ztArt("core-10"), focus: '游历九天十地山川古城，把酒论茶肆风闻，点化有缘', track: '红尘阅历度、佳酿奇闻录', eras: '全纪元通用' },
    { id: 'core-11', name: '禁区弈天', art: __ztArt("core-11"), focus: '周旋于生命禁区、诡异支脉与上苍势力间制衡博弈', track: '禁区暗契数、破局筹码值', eras: 'E4 E6 E8' },
    { id: 'core-12', name: '诸王并起', art: __ztArt("core-12"), focus: '黄金大世群雄逐鹿，会战古代怪胎、帝子皇女百战登顶', track: '交锋天骄数、战功威望值', eras: 'E1 E2 E6 E8' },
  ];
  const CORE_BY_NAME = Object.fromEntries(CORE_CATALOG.map((c) => [c.name, c]));
  const TIANDAO_DIALS = [
    { key: '命盘配点档位', label: '命盘配点档位', def: '争渡18', options: [
      { v: '苦修10', desc: '10 点开局，严苛砥砺' },
      { v: '争渡18', desc: '18 点标准争渡平衡' },
      { v: '天命30', desc: '30 点厚蕴天骄格局' },
      { v: '无限制自由沙盒', desc: '不限槽位与彩阶上限' },
    ] },
    { key: '大世劫难烈度', label: '大世劫难烈度', def: '原著铁血', options: [
      { v: '温情护道', desc: '放缓必死斩杀，留一线生机' },
      { v: '原著铁血', desc: '严格按战力因果与死劫推进' },
      { v: '绝境高压', desc: '强化敌方杀伐压迫与劫数密度' },
    ] },
    { key: '群像交互热度', label: '群像交互热度', def: '天骄争鸣', options: [
      { v: '清静独行', desc: '精简闲杂传书，聚焦独行破境' },
      { v: '天骄争鸣', desc: '常态同代天骄交锋与同行' },
      { v: '故友高频传书', desc: '主动借神念传书高频互动' },
    ] },
    { key: '天命气运倾向', label: '天命气运倾向', def: '稳健厚积', options: [
      { v: '稳健厚积', desc: '稳步积累，减少无端横祸' },
      { v: '奇险博弈', desc: '高风险高回报，奇遇频发' },
      { v: '诸世焦点', desc: '动向极易引动各方风云汇聚' },
    ] },
  ];
  const GF_LINEAGES = ['全部', '天机推演', '造化熔炼', '破限篡改', '跨世布局', '自定义'];
  const GF_CATALOG = [
    { id: 'gf-01', name: '万古未来模拟器', lineage: '天机推演', controlType: '推演三选一', art: __ztArt("gf-01"), costNote: '耗 100 斤纯净源', summary: '推演保守/奇险/激进三分支，择一固化入待兑现' },
    { id: 'gf-02', name: '源天寻龙鉴', lineage: '天机推演', controlType: '推演三选一', art: __ztArt("gf-02"), costNote: '耗 50 斤源或 30 点神力', summary: '勘测奇石切涨率、古矿源眼与大墓生门方位' },
    { id: 'gf-03', name: '天机因果账簿', lineage: '天机推演', controlType: '推演三选一', art: __ztArt("gf-03"), costNote: '零消耗推算', summary: '量化改命收益、死劫预警与禁忌注视反噬风险' },
    { id: 'gf-04', name: '周天星斗推演盘', lineage: '天机推演', controlType: '槽位灌注合成', art: __ztArt("gf-04"), costNote: '1 推演点数或 50 斤源', summary: '补全残缺古经、拆解杀阵阵眼与推演自创母经' },
    { id: 'gf-05', name: '大梦万古轮回镜', lineage: '天机推演', controlType: '推演三选一', art: __ztArt("gf-05"), costNote: '零现实骨龄消耗', summary: '梦入九大纪元古史碎片历练道心并带回古法感悟' },
    { id: 'gf-06', name: '天机轮盘抽奖', lineage: '造化熔炼', controlType: '转盘竞拍', art: __ztArt("gf-06"), costNote: '耗抽取次数（十抽必保底）', summary: '凡道/圣道/极道三阶动态奖池，严禁直出 25 件唯一重宝' },
    { id: 'gf-07', name: '大道造化熔炉', lineage: '造化熔炼', controlType: '槽位灌注合成', art: __ztArt("gf-07"), costNote: '投入 ≥2 份原料', summary: '熔炼废器残片、杂血残卷为高阶宝液与仙金器胚' },
    { id: 'gf-08', name: '昆仑仙珍百草园', lineage: '造化熔炼', controlType: '槽位灌注合成', art: __ztArt("gf-08"), costNote: '催熟耗 50 斤源', summary: '随身加速药田，播种灵药按经过年数成熟采收丹果' },
    { id: 'gf-09', name: '万古名场面天道打卡', lineage: '造化熔炼', controlType: '推演三选一', art: __ztArt("gf-09"), costNote: '每幕限领一次', summary: '亲历或改写九纪元名场面领取道果铭刻与源石' },
    { id: 'gf-10', name: '诸天奇珍暗拍行', lineage: '造化熔炼', controlType: '转盘竞拍', art: __ztArt("gf-10"), costNote: '刷新耗 30 斤源', summary: '跨星域黑市奇珍按幕刷新竞拍与寄售闲置宝物' },
    { id: 'gf-11', name: '道果破限加点', lineage: '破限篡改', controlType: '槽位灌注合成', art: __ztArt("gf-11"), costNote: '耗道果点数', summary: '攒道韵点定向灌注单秘境极境、源术场域、秘术重数与血脉' },
    { id: 'gf-12', name: '天命词条掠夺与赐福', lineage: '破限篡改', controlType: '槽位灌注合成', art: __ztArt("gf-12"), costNote: '剥离暂存后纳盘/赐福', summary: '剥离宿敌气运词条纳入己盘，或赐福道侣门徒' },
    { id: 'gf-13', name: '万道顿悟菩提台', lineage: '破限篡改', controlType: '推演三选一', art: __ztArt("gf-13"), costNote: '首开耗 80 斤源（管 3 幕）', summary: '高倍悟道态下观战逆推敌方宝术九秘' },
    { id: 'gf-14', name: '斩尸涅槃蜕变炉', lineage: '破限篡改', controlType: '槽位灌注合成', art: __ztArt("gf-14"), costNote: '耗 120 斤纯净源', summary: '剥离折仙咒/黑血/晚年腐血，孕育新世道胎' },
    { id: 'gf-15', name: '诸天法相共鸣碑', lineage: '破限篡改', controlType: '槽位灌注合成', art: __ztArt("gf-15"), costNote: '投入 ≥2 种法则/异象', summary: '熔铸多重异象与十凶宝术为唯一复合法相' },
    { id: 'gf-16', name: '红尘百炼心魔劫台', lineage: '破限篡改', controlType: '推演三选一', art: __ztArt("gf-16"), costNote: '识海同境死战', summary: '召唤历代少年大帝古皇同境烙印陪练，首通破极境' },
    { id: 'gf-17', name: '诸天岁月映照群', lineage: '跨世布局', controlType: '传音敕封', art: __ztArt("gf-17"), costNote: '带分阶防高原剧透锁', summary: '跨九大纪元铜碑传音论道、悬赏与隔世互动' },
    { id: 'gf-18', name: '岁月道果化身', lineage: '跨世布局', controlType: '传音敕封', art: __ztArt("gf-18"), costNote: '受分身上限约束', summary: '分化独立马甲次身探禁区、修异体系，陨落不伤本尊' },
    { id: 'gf-19', name: '天庭封神敕令榜', lineage: '跨世布局', controlType: '传音敕封', art: __ztArt("gf-19"), costNote: '上限 3 席敕封名额', summary: '册封道侣追随者天庭神职，共享气运与降神借力' },
    { id: 'gf-20', name: '护道残魂寄宿戒', lineage: '跨世布局', controlType: '传音敕封', art: __ztArt("gf-20"), costNote: '指点 -20 灵性 / 挡劫 1 次', summary: '自选上古残魂风格指点迷津，绝境可燃魂代挡死劫一次' },
    { id: 'gf-21', name: '纪元信标锚点仪', lineage: '跨世布局', controlType: '传音敕封', art: __ztArt("gf-21"), costNote: '自定埋藏源石投入', summary: '埋藏后手密诏与源藏，跨纪元封源或换代后复利继承' },
    { id: 'gf-22', name: '众生愿力香火鼎', lineage: '跨世布局', controlType: '传音敕封', art: __ztArt("gf-22"), costNote: '聚愿 +50 / 洗业 -50 / 念身 -100', summary: '收集庇护众生信仰愿力，洗练业力、抵挡诡异或凝念身' },
    { id: 'gf-custom', name: '无字天书·自定义金手指铸造台', lineage: '自定义', controlType: '自定义动作', art: __ztArt("gf-custom"), costNote: '自拟名称、消耗与回报通道', summary: '100% 手写铸造专属金手指并按三通道规则热插拔运行' },
  ];
  const GF_ALIAS = { 诸天气运抽奖: '天机轮盘抽奖' };
  const gfCatalogOf = (name) => GF_CATALOG.find((g) => g.name === (GF_ALIAS[name] || name)) || null;
  // BEGIN REALM SCALE
  const REALM_TIERS = ['凡俗未入道','轮海筑基境','道宫神藏境','四极通天境','化龙秘境','半步大能境','圣主大能境','斩道王者境','半圣过渡境','远古圣人境','圣人王境','绝巅大圣境','准帝境','另类成道境','极道至尊境','红尘真仙境','无上仙王境','准仙帝境','路尽仙帝境','超脱路尽境'];
  // 每行依次为境界别名、主位阶、寿元、默认小阶。同系行序就是下一道坎。
  const realmSeries = {
    骨文: [
      ['气血洞天雏形',1,150,6],['骨文列阵',4,500],['古界尊王|神灵',6,3000],['真神',7,4000,5],['教主',10,12000],
      ['真仙',15,0],['仙王',16,0,3],['准仙帝',17,0],['仙帝',18,0],['极尽升华|祭道之上|祭道|超脱',19,0]
    ],
    乱古: [
      ['搬血',1,100,2],['洞天',1,200,7],['化灵',2,350],['铭纹',3,500],['列阵',4,1000],
      ['尊者',5,2000],['神火|神灵',6,3000],['真一|真神',7,4000,5],['圣祭',7,5000,8],['天神|涅槃恢复',9,8000],
      ['虚道|教主',10,12000],['教主斩我|斩我',11,16000],['教主遁一|遁一教主|遁一',12,40000],['至尊',14,20000],['真仙|不朽者',15,0],
      ['仙王|不朽之王',16,0,3],['准仙帝|道祖境',17,0],['仙帝|路尽级',18,0],['极尽升华|祭道之上|祭道|超脱',19,0]
    ],
    遮天: [
      ['苦海|轮海',1,100,1],['命泉',1,120,3],['神桥',1,150,6],['彼岸',1,180,9],['道宫',2,300],
      ['四极',3,500],['化龙',4,1000],['仙台一层|仙台一重|仙一|半步大能|仙台',5,1500],
      ['仙台二层|仙台二重|仙二|圣主|大能',6,2000],['仙台三层|仙台三重|仙三|斩道王者|斩道',7,3000],
      ['半圣',8,4000],['远古圣人|圣人',9,5000],['圣人王',10,10000],['大圣',11,20000],
      ['准帝|准皇|准尊',12,40000],['另类成道|大成圣体|大成霸体|自斩至尊|另类至尊',13,15000],
      ['大帝|古皇|圣皇|人皇|女帝|妖帝|妖皇|帝尊|天帝|神帝|天尊|禁区至尊|极道至尊|成帝',14,15000],
      ['红尘仙|真仙',15,0],['仙王',16,0,3],['准仙帝',17,0],['仙帝|路尽级',18,0],['极尽升华|祭道之上|祭道|超脱',19,0]
    ],
    花粉: [
      ['觉醒',1,100,2],['枷锁',1,150,7],['逍遥',2,250],['观想',3,350],['餐霞',4,500,4],['塑形',4,1000,8],
      ['金身',5,2000],['亚圣',6,3000],['圣者',7,5000],['映照诸天|映照圣者|映照|神念护道',9,10000,4],['阳间神级|神级',9,12000,7],
      ['阳间神王|神王|准天尊',10,15000],['阳间天尊|花粉系天尊|上古圣师|天尊',11,20000],['阳间天尊大能|混元天尊|阳间大能|混元|大能',12,40000],
      ['大宇|究极境|究极进化者|究极',14,50000],['真仙',15,0],['仙王',16,0,3],['道祖境|道祖|准仙帝',17,0],
      ['路尽级|仙帝',18,0],['极尽升华|祭道之上|祭道|超脱',19,0]
    ]
  };
  function parseSubStep(name, baseSub = 5) {
    const clampSub = n => Math.min(9, Math.max(1, n));
    if (/无上巨头|大圆满|圆满|巅峰|绝巅/.test(name)) return 9;
    if (/巨头|准天尊/.test(name)) return 8;
    if (/绝顶/.test(name)) return 6;
    if (/普通仙王|仙王普通/.test(name)) return 3;
    const detail = name.replace(/仙台[一二三123][层重](?:天)?/, '');
    const step = /([一二三四五六七八九十两\d]+)[道口条座层]?(?:重天?|变|洞天|枷锁|仙气|小阶)/.exec(detail);
    if (step) {
      const digits = '零一二三四五六七八九';
      const rawNum = step[1].replace(/两/g, '二');
      const tenIdx = rawNum.indexOf('十');
      const num = /^\d+$/.test(rawNum) ? Number(rawNum)
        : tenIdx < 0 ? digits.indexOf(rawNum)
        : (tenIdx === 0 ? 1 : digits.indexOf(rawNum.slice(0, tenIdx))) * 10 + (tenIdx + 1 < rawNum.length ? Math.max(0, digits.indexOf(rawNum.slice(tenIdx + 1))) : 0);
      if (/道宫/.test(name)) return [2,3,5,7,9][Math.min(5,Math.max(1,num))-1];
      if (/四极/.test(name)) return [2,4,7,9][Math.min(4,Math.max(1,num))-1];
      if (/仙气/.test(step[0])) return [3,6,9][Math.min(3,Math.max(1,num))-1];
      if (/枷锁/.test(step[0]) && num >= 1) return clampSub(Math.round(num * 9 / 12));
      if (/重/.test(step[0]) && !/准帝|准皇|准尊|仙台|仙一|仙二|仙三|圣人|大圣|半圣|斩道|半步大能|圣主/.test(name)) return clampSub(2*num-1);
      return clampSub(num);
    }
    if (/初入|初期|初境|初$/.test(name)) return clampSub(baseSub-2);
    if (/后期|后境|后$/.test(name)) return clampSub(baseSub+2);
    return clampSub(baseSub);
  }
  function realmInfo(name, system = '', eraId = '') {
    const raw = String(name || '').split('▸')[0].trim();
    const myth = /帝尊|古天尊|无上天尊|神话时代|九大天尊|(?:神话|道德|灵宝|长生|渡劫|逍遥|无量|寂灭|元始).*(?:天尊|大能)/.test(raw);
    const nonPollenSys = /五秘境|遮天|乱古|仙古|原始骨文|世界树/.test(system);
    const pollen = !myth && (/阳间|花粉|混元/.test(raw) || /呼吸|花粉|混元/.test(system) || (!nonPollenSys && /^(?:E7|E8)$/.test(eraId)));
    const preferred = myth ? '遮天' : pollen ? '花粉' : /原始骨文/.test(system) ? '骨文' : /乱古|仙古/.test(system) ? '乱古' : '遮天';
    const series = [...new Set([preferred,'遮天','乱古','花粉','骨文'])];
    const mortal = { tier:0, tierName:REALM_TIERS[0], sub:1, life:100, stage:'凡人', next:realmSeries[preferred][0][0].split('|')[0] };
    if (!raw || /凡人|凡俗未入道|未辟苦海|苦海未开|未觉醒/.test(raw)) return mortal;
    const baseLabel = raw.replace(/轮海[·・\s]*(?=命泉|神桥|彼岸)|仙台[·・\s]*(?=半圣|远古圣人|圣人|大圣|准帝)/, '');
    const stripped = baseLabel.replace(/少年至尊|年轻至尊|少年大帝|年轻大帝/g, '').trim();
    const label = /[\u3400-\u9fff]/.test(stripped) ? stripped : baseLabel;
    const namedTier = REALM_TIERS.findIndex(t => label.startsWith(t));
    let best, longest = 0;
    for (const key of series) {
      const rows = realmSeries[key];
      for (const [index,[aliases,tier,life,sub = 5]] of rows.entries()) {
        if (namedTier >= 0 && tier !== namedTier) continue;
        for (const word of aliases.split('|')) {
          if (word.length <= longest || !label.includes(word)) continue;
          longest = word.length;
          best = { tier, tierName:REALM_TIERS[tier], sub:parseSubStep(label,sub), life, stage:aliases.split('|')[0], next:rows[index+1]?.[0].split('|')[0] || '道无止境' };
        }
      }
    }
    if (best || namedTier < 1) return best || mortal;
    const row = series.flatMap(key=>realmSeries[key]).find(r=>r[1]===namedTier);
    return { tier:namedTier, tierName:REALM_TIERS[namedTier], sub:parseSubStep(label,row[3] ?? 5), life:row[2], stage:row[0].split('|')[0], next:REALM_TIERS[namedTier+1] || '道无止境' };
  }
  // END REALM SCALE
  function traitQuota(st) {
    if (S(get(st, '命数.命盘配点档位', '')) === '无限制自由沙盒') {
      return { bracket: '自由沙盒', maxSlots: Infinity, maxCai: Infinity, sandbox: true };
    }
    const tier = realmInfo(get(st, '主角.修行.当前境界', ''), get(st, '主角.修行.主修体系', ''), get(st, '时空.当前纪元ID', '')).tier;
    if (tier >= 13) return { bracket: '极道·仙道', maxSlots: 16, maxCai: 6, sandbox: false };
    if (tier >= 8) return { bracket: '圣道', maxSlots: 12, maxCai: 4, sandbox: false };
    if (tier >= 5) return { bracket: '斩道·教主', maxSlots: 10, maxCai: 3, sandbox: false };
    return { bracket: '凡道', maxSlots: 8, maxCai: 2, sandbox: false };
  }
  const ztArtBridge = (stem) => {
    const clean = S(stem).replace(/^.*\//, '').replace(/\.webp$/i, '');
    if (!/^[a-z0-9-]+$/i.test(clean)) return '';
    if (LOCAL_ART_EDITION) return localArtUI?.floor(clean) || '';
    return typeof __ztArt === 'function' ? __ztArt(clean) : __ztArt(clean);
  };
  const FIVE_COLORS = ['#3F8F7A', '#C0432F', '#D6A93A', '#E6E2D6', '#30333C']; // 五色祭坛：青赤黄白黑

  /** 25 件唯一实体机缘（设定集 05 · 四） */
  const UNIQUE_ITEMS = [
    ['WM-ITEM-01', '原始真解·神引篇骨块', '完美'], ['WM-ITEM-02', '原始真解·超脱篇', '完美'], ['WM-ITEM-03', '小塔（荒塔残身）', '完美'],
    ['WM-ITEM-04', '大罗剑胎', '完美'], ['WM-ITEM-05', '烂木箱', '完美'], ['WM-ITEM-06', '北海鲲鹏原始符骨', '完美'],
    ['WM-ITEM-07', '无终仙钟', '完美'], ['WM-ITEM-08', '十界图', '完美'], ['WM-ITEM-09', '白龟驮仙长生药', '完美'],
    ['ZT-ITEM-01', '荧惑菩提子', '遮天'], ['ZT-ITEM-02', '妖帝坟绿铜块', '遮天'], ['ZT-ITEM-03', '青铜仙殿玄黄母气根', '遮天'],
    ['ZT-ITEM-04', '紫山《源天书》银书', '遮天'], ['ZT-ITEM-05', '荒古禁地九妙神药果', '遮天'], ['ZT-ITEM-06', '圣城麒麟神药种子', '遮天'],
    ['ZT-ITEM-07', '不死山悟道古茶树心/茶棺', '遮天'], ['ZT-ITEM-08', '圣崖封神榜', '遮天'], ['ZT-ITEM-09', '圣崖《行字秘》玉书载体', '遮天'],
    ['ZT-ITEM-10', '吞天魔罐', '遮天'], ['ZT-ITEM-11', '紫山无始钟', '遮天'],
    ['SX-ITEM-01', '青铜昆仑石罐', '圣墟'], ['SX-ITEM-02', '紫金种子', '圣墟'], ['SX-ITEM-03', '干瘪种子与第三颗种子', '圣墟'],
    ['SX-ITEM-04', '昆仑金刚琢', '圣墟'], ['SX-ITEM-05', '场域天书母本', '圣墟'],
  ];
  const DAO_TIERS = ['不朽帝族神朝', '守成圣地', '中衰封山', '式微寒门', '血海孤脉'];
  const DECREES = [
    ['征伐讨逆', '点将出征，讨伐对象与缘由'],
    ['开山纳徒', '开山门收徒，选材标准与名额'],
    ['源矿筑阵', '拨源石开矿或加固护山阵纹，地点与投入'],
    ['暗访神药', '遣人暗访神药与古经下落，目标与路线'],
    ['庇护凡俗', '划界庇护凡人城郭与散修，范围与期限'],
  ];
  const BOND_TIERS = ['初识', '暗愫', '道侣知己', '洞府枕畔'];

  // ─────────────────────────── 4. 运行状态 ───────────────────────────
  const state = {
    mounted: false,
    opts: {},
    stat: null,
    digest: null,
    open: false,
    tianshuOpen: false,
    tab: 'body',
    collapsed: false,
    narrow: false,
    prefs: null,
    lastSkin: '',
    ui: {
      bodyMode: 'auto', bodyPart: '', traitSel: '', steleSel: '', lawOpen: false,
      castFilter: 'present', castQuery: '', castSel: '',
      decreeNote: '', sealEra: -1, sealSource: '', sealFruit: false, heirEra: -1, heirName: '', heirWay: '坐化', diceRoll: '',
      slot: 1, slotArm: '', replyIdx: 0, atlasHook: '',
      destinyDrawerOpen: false, destinyDraft: null, gfSel: '', gfLineage: '全部', gfForms: {}, gfBusy: false,
    },
  };
  const els = {};
  const disposers = [];
  const timers = new Set();
  let destroyed = false;

  function later(fn, ms) {
    const id = W.setTimeout(() => { timers.delete(id); if (!destroyed) { try { fn(); } catch (e) { warn(e); } } }, ms);
    timers.add(id);
    return id;
  }
  function cancelLater(id) { if (id) { W.clearTimeout(id); timers.delete(id); } }
  function listen(target, type, fn, opt) {
    if (!target || !target.addEventListener) return;
    target.addEventListener(type, fn, opt);
    disposers.push(() => { try { target.removeEventListener(type, fn, opt); } catch (_) {} });
  }
  function warn(e) { try { console.warn('[遮天道卷状态栏]', e); } catch (_) {} }

  // ─────────────────────────── 5. 主题偏好（只存皮肤 / 字号 / 动效） ───────────────────────────
  const PREF_KEY = 'zt_ui_prefs_v1';
  function normPrefs(o) {
    const p = isObj(o) ? o : {};
    return {
      skin: SKIN_MAP[p.skin] ? p.skin : 'tongguan',
      autoByEra: p.autoByEra === true,
      fontScale: clamp(N(p.fontScale, 1), 0.8, 1.4),
      motion: ['full', 'reduced', 'off'].includes(p.motion) ? p.motion : 'full',
    };
  }
  function readPrefs() {
    try { const raw = W.localStorage.getItem(PREF_KEY); return normPrefs(raw ? JSON.parse(raw) : null); } catch (_) { return normPrefs(null); }
  }
  function effectiveSkin() {
    const p = state.prefs || readPrefs();
    if (p.autoByEra && state.stat) return ERAS[eraIndexOf(state.stat)].skin;
    return p.skin;
  }
  function broadcastTheme() {
    const detail = Object.assign({}, state.prefs, { effectiveSkin: effectiveSkin() });
    try { W.dispatchEvent(new W.CustomEvent('zt-theme-changed', { detail })); } catch (_) {}
  }
  function savePrefs(patch) {
    state.prefs = normPrefs(Object.assign({}, state.prefs, patch));
    try { W.localStorage.setItem(PREF_KEY, JSON.stringify(state.prefs)); } catch (_) {}
    applyTheme();
    broadcastTheme();
  }
  function applyTheme() {
    const skin = effectiveSkin();
    const p = state.prefs;
    for (const root of [els.dock, els.layer]) {
      if (!root) continue;
      root.setAttribute('data-zt-skin', skin);
      root.setAttribute('data-zt-motion', p.motion);
      root.style.setProperty('--zt-fs', String(p.fontScale));
    }
    if (state.lastSkin !== skin) { state.lastSkin = skin; atlasRequestDraw(); }
  }

  // ─────────────────────────── 6. 输入框只写不发（契约 §2 原样） ───────────────────────────
  function fillTavernInput(text, { append = false } = {}) {
    const ta = D.querySelector('#send_textarea');
    if (!ta) return false;
    const clean = String(text || '').trim();
    if (!clean) return false;
    ta.value = append && ta.value.trim() ? (ta.value.trim() + '\n' + clean) : clean;
    ta.dispatchEvent(new W.Event('input', { bubbles: true }));
    ta.dispatchEvent(new W.Event('change', { bubbles: true }));
    try { ta.focus(); } catch (_) {}
    return true;
  }
  /** 统一出口：填输入框 + 提示玩家自己点发送 */
  function draft(text, opt) {
    const ok = fillTavernInput(text, opt);
    if (typeof state.opts.onFill === 'function') { try { state.opts.onFill(String(text || '').trim(), opt || {}); } catch (_) {} }
    toast(ok ? '已填入输入框，核对后请自行发送' : '未找到酒馆输入框（#send_textarea）', ok ? '' : 'warn');
    return ok;
  }

  // ─────────────────────────── 7. 宿主适配：读写 stat_data 与订阅事件 ───────────────────────────
  function hostCtx() {
    try { return W.SillyTavern && typeof W.SillyTavern.getContext === 'function' ? W.SillyTavern.getContext() : null; } catch (_) { return null; }
  }
  function hostChat() { const c = hostCtx(); return c && Array.isArray(c.chat) ? c.chat : []; }
  function statOfChatMsg(m) {
    if (!m) return null;
    const vars = m.variables;
    const sw = m.swipe_id || 0;
    const v = Array.isArray(vars) ? vars[sw] : (isObj(vars) ? (isObj(vars[sw]) ? vars[sw] : vars) : null);
    return v && isObj(v.stat_data) && Object.keys(v.stat_data).length ? v.stat_data : null;
  }
  /** MVU 可能只挂在父窗口上：脚本 iframe 里找不到就退回 W.Mvu */
  function mvuApi() {
    try { if (typeof Mvu !== 'undefined' && Mvu) return Mvu; } catch (_) {}
    try { return W.Mvu || null; } catch (_) { return null; }
  }
  function readLatestStat() {
    const opt = { type: 'message', message_id: 'latest' };
    try {
      const M = mvuApi();
      if (M && typeof M.getMvuData === 'function') {
        const d = M.getMvuData(opt);
        if (d && isObj(d.stat_data) && Object.keys(d.stat_data).length) return d.stat_data;
      }
    } catch (_) {}
    try {
      if (typeof getVariables === 'function') {
        const v = getVariables(opt);
        if (v && isObj(v.stat_data) && Object.keys(v.stat_data).length) return v.stat_data;
      }
    } catch (_) {}
    const chat = hostChat();
    for (let i = chat.length - 1; i >= 0; i--) { const sd = statOfChatMsg(chat[i]); if (sd) return sd; }
    return null;
  }
  function primaryLorebookName() {
    try { if (typeof getCharWorldbookNames === 'function') { const r = getCharWorldbookNames('current'); if (r) return S(r.primary || (r.additional && r.additional[0]) || ''); } } catch (_) {}
    try { const t = W.TavernHelper; if (t && typeof t.getCharWorldbookNames === 'function') { const r = t.getCharWorldbookNames('current'); if (r) return S(r.primary || (r.additional && r.additional[0]) || ''); } } catch (_) {}
    return '';
  }
  function ensureMvuEnvelope(v) {
    if (!isObj(v)) return v;
    if (v.schema === undefined) v.schema = '没有用别管这个';
    if (Array.isArray(v.initialized_lorebooks)) {
      const m = {};
      for (const k of v.initialized_lorebooks) if (typeof k === 'string' && k) m[k] = [];
      v.initialized_lorebooks = m;
    } else if (!isObj(v.initialized_lorebooks)) v.initialized_lorebooks = {};
    const wb = primaryLorebookName();
    if (wb && !Object.prototype.hasOwnProperty.call(v.initialized_lorebooks, wb)) v.initialized_lorebooks[wb] = [];
    return v;
  }
  function currentHostChatId() {
    try { const f = thFn('getCurrentChatId'); if (f) return S(f()); } catch (_) {}
    const c = hostCtx();
    return S(c && (typeof c.getCurrentChatId === 'function' ? c.getCurrentChatId() : c.chatId));
  }
  function thFn(k) {
    for (const src of [SELF, SELF && SELF.TavernHelper, W, W && W.TavernHelper]) {
      try { if (src && typeof src[k] === 'function') return src[k].bind(src); } catch (_) {}
    }
    return null;
  }
  /** 只用于两处玩家亲手操作：星图「地理参考喂AI」开关、道果读档 */
  async function writeStat(keys, value) {
    const opt = { type: 'message', message_id: 'latest' };
    const fullLoad = !keys.length && isObj(value);
    const expectedCid = currentHostChatId();
    const initialChatLen = hostChat().length;
    if (fullLoad && isObj(value.命数)) value.命数.首楼已钤印 = true;
    if (fullLoad) {
      const chat = hostChat();
      const curSwipe = chat[0] && Number.isFinite(chat[0].swipe_id) ? chat[0].swipe_id : 0;
      if (expectedCid) {
        const tk = { kind: 'opening_seal', at: Date.now(), chatId: expectedCid };
        W.__ZT_PASS_TICKET__ = tk;
        later(() => { if (W.__ZT_PASS_TICKET__ === tk) { try { delete W.__ZT_PASS_TICKET__; } catch (_) { W.__ZT_PASS_TICKET__ = undefined; } } }, 20000);
        W.__ZT_SEALED_GUARD__ = { chatId: expectedCid, swipeId: curSwipe, maxMessageId: Math.max(2, initialChatLen + 1), statData: clone(value), at: Date.now() };
      }
    }
    let ok = false;
    const updFn = thFn('updateVariablesWith') || (typeof updateVariablesWith === 'function' ? updateVariablesWith : null);
    const repFn = thFn('replaceVariables') || (typeof replaceVariables === 'function' ? replaceVariables : null);
    const getFn = thFn('getVariables') || (typeof getVariables === 'function' ? getVariables : null);
    try {
      const M = mvuApi();
      if (M && typeof M.getMvuData === 'function' && typeof M.replaceMvuData === 'function') {
        const d = M.getMvuData(opt);
        if (d && isObj(d.stat_data)) {
          if (keys.length) setPath(d.stat_data, keys, value); else d.stat_data = clone(value);
          ensureMvuEnvelope(d);
          await M.replaceMvuData(d, opt);
          ok = true;
        }
      }
    } catch (e) { warn(e); }
    if (!ok) {
      try {
        if (updFn) {
          await updFn((v) => {
            if (!isObj(v.stat_data)) v.stat_data = {};
            if (keys.length) setPath(v.stat_data, keys, value); else v.stat_data = clone(value);
            return ensureMvuEnvelope(v);
          }, opt);
          ok = true;
        } else if (repFn && getFn) {
          const cur = clone(getFn(opt) || {});
          if (!isObj(cur.stat_data)) cur.stat_data = {};
          if (keys.length) setPath(cur.stat_data, keys, value); else cur.stat_data = clone(value);
          ensureMvuEnvelope(cur);
          await repFn(cur, opt);
          ok = true;
        }
      } catch (e) { warn(e); }
    }
    if (expectedCid && currentHostChatId() !== expectedCid) return false;
    if (ok && fullLoad && initialChatLen > 1) {
      const opt0 = { type: 'message', message_id: 0 };
      try {
        if (updFn) {
          await updFn((v) => { v.stat_data = clone(value); return ensureMvuEnvelope(v); }, opt0);
        } else if (repFn && getFn) {
          const cur0 = clone(getFn(opt0) || {});
          cur0.stat_data = clone(value);
          ensureMvuEnvelope(cur0);
          await repFn(cur0, opt0);
        }
      } catch (e) { warn(e); ok = false; }
    }
    if (typeof state.opts.onStatWrite === 'function') {
      try { state.opts.onStatWrite(keys.join('/'), value); ok = true; } catch (_) {}
    }
    if (ok) {
      if (keys.length) { if (state.stat) setPath(state.stat, keys, value); } else state.stat = clone(value);
    }
    return ok;
  }
  async function writeMingshuState(nextStat) {
    if (!isObj(nextStat)) return false;
    const expectedCid = currentHostChatId();
    const opt = { type: 'message', message_id: 'latest' };
    const patchObj = (sd) => {
      sd.命数 = clone(nextStat.命数);
      if (Object.prototype.hasOwnProperty.call(nextStat, '叙事核心')) sd.叙事核心 = clone(nextStat.叙事核心);
      else delete sd.叙事核心;
      if (Object.prototype.hasOwnProperty.call(nextStat, '金手指')) sd.金手指 = clone(nextStat.金手指);
      else delete sd.金手指;
      if (isObj(nextStat.主角)) sd.主角 = clone(nextStat.主角);
      if (isObj(nextStat.势力与大世)) sd.势力与大世 = clone(nextStat.势力与大世);
    };
    let ok = false;
    const updFn = thFn('updateVariablesWith') || (typeof updateVariablesWith === 'function' ? updateVariablesWith : null);
    const repFn = thFn('replaceVariables') || (typeof replaceVariables === 'function' ? replaceVariables : null);
    const getFn = thFn('getVariables') || (typeof getVariables === 'function' ? getVariables : null);
    try {
      const M = mvuApi();
      if (M && typeof M.getMvuData === 'function' && typeof M.replaceMvuData === 'function') {
        const d = M.getMvuData(opt);
        if (d && isObj(d.stat_data)) {
          patchObj(d.stat_data);
          ensureMvuEnvelope(d);
          await M.replaceMvuData(d, opt);
          ok = true;
        }
      }
    } catch (e) { warn(e); }
    if (!ok) {
      try {
        if (updFn) {
          await updFn((v) => {
            if (!isObj(v.stat_data)) v.stat_data = {};
            patchObj(v.stat_data);
            return ensureMvuEnvelope(v);
          }, opt);
          ok = true;
        } else if (repFn && getFn) {
          const cur = clone(getFn(opt) || {});
          if (!isObj(cur.stat_data)) cur.stat_data = {};
          patchObj(cur.stat_data);
          ensureMvuEnvelope(cur);
          await repFn(cur, opt);
          ok = true;
        }
      } catch (e) { warn(e); }
    }
    if (expectedCid && currentHostChatId() !== expectedCid) return false;
    if (typeof state.opts.onStatWrite === 'function') {
      try { state.opts.onStatWrite('命数', nextStat.命数); ok = true; } catch (_) {}
    }
    state.stat = clone(nextStat);
    return ok;
  }
  const FALLBACK_EVENTS = {
    MESSAGE_RECEIVED: 'message_received', MESSAGE_SWIPED: 'message_swiped', MESSAGE_EDITED: 'message_edited',
    MESSAGE_DELETED: 'message_deleted', MESSAGE_UPDATED: 'message_updated', CHAT_CHANGED: 'chat_id_changed',
    GENERATION_ENDED: 'generation_ended',
    VARIABLE_UPDATE_ENDED: 'mag_variable_update_ended', VARIABLE_INITIALIZED: 'mag_variable_initialized',
  };
  function hostOn(keys, fn) {
    const ctx = hostCtx();
    const M = mvuApi();
    const types = Object.assign({}, FALLBACK_EVENTS,
      (typeof tavern_events !== 'undefined' && isObj(tavern_events)) ? tavern_events : null,
      ctx && isObj(ctx.eventTypes) ? ctx.eventTypes : null,
      M && isObj(M.events) ? M.events : null);
    for (const key of keys) {
      const ev = types[key];
      if (!ev) continue;
      try {
        if (ctx && ctx.eventSource && typeof ctx.eventSource.on === 'function') {
          ctx.eventSource.on(ev, fn);
          disposers.push(() => { try { ctx.eventSource.removeListener(ev, fn); } catch (_) {} });
        } else if (typeof eventOn === 'function') {
          eventOn(ev, fn);
          disposers.push(() => { try { if (typeof eventRemoveListener === 'function') eventRemoveListener(ev, fn); } catch (_) {} });
        }
      } catch (e) { warn(e); }
    }
  }

  // ─────────────────────────── 8. 样式表（全部限定在 .zt-sb 根下） ───────────────────────────
  function noiseUrl(freq, alpha, gray) {
    const svg = "<svg xmlns='http://www.w3.org/2000/svg' width='180' height='180'><filter id='n' x='0' y='0' width='100%' height='100%'>"
      + "<feTurbulence type='fractalNoise' baseFrequency='" + freq + "' numOctaves='2' stitchTiles='stitch'/>"
      + "<feColorMatrix type='matrix' values='0 0 0 0 " + gray + " 0 0 0 0 " + gray + " 0 0 0 0 " + gray + " 0 0 0 " + alpha + " 0'/></filter>"
      + "<rect width='180' height='180' filter='url(#n)'/></svg>";
    return 'url("data:image/svg+xml,' + encodeURIComponent(svg) + '")';
  }
  function skinTexture(k) {
    switch (k.id) {
      case 'tongguan': return [noiseUrl('0.85', 0.16, 0.58), 'radial-gradient(ellipse at 14% 12%,' + hexA(k.pri, 0.22) + ' 0,transparent 48%)', 'radial-gradient(ellipse at 86% 88%,' + hexA(k.sec, 0.12) + ' 0,transparent 46%)', 'linear-gradient(180deg,rgba(255,244,214,0.03),transparent 30%)'].join(',');
      case 'muqi': return [noiseUrl('0.75', 0.14, 0.62), 'radial-gradient(ellipse at 20% 10%,' + hexA(k.pri, 0.18) + ' 0,transparent 44%)', 'repeating-linear-gradient(90deg,' + hexA(k.pri, 0.05) + ' 0 1px,transparent 1px 16px)'].join(',');
      case 'zhuofeng': return [noiseUrl('0.015 0.55', 0.22, 0.22), 'linear-gradient(180deg,rgba(255,255,255,.32),transparent 58%)'].join(',');
      case 'baiyi': return [noiseUrl('0.6', 0.08, 0.45), 'linear-gradient(180deg,rgba(255,255,255,.65),transparent 52%)', 'radial-gradient(circle at 95% 6%,' + hexA(k.pri, 0.08) + ' 0,transparent 24%)'].join(',');
      case 'dahuang': return [noiseUrl('0.9', 0.15, 0.52), 'repeating-linear-gradient(115deg,' + hexA(k.pri, 0.05) + ' 0 1px,transparent 1px 24px)', 'radial-gradient(circle at 80% 100%,' + hexA(k.pri, 0.16) + ' 0,transparent 48%)'].join(',');
      default: return [noiseUrl('1.0', 0.16, 0.68), 'radial-gradient(ellipse at 18% 12%,' + hexA(k.pri, 0.14) + ' 0,transparent 46%)', 'repeating-linear-gradient(0deg,' + hexA(k.pri, 0.035) + ' 0 1px,transparent 1px 28px)'].join(',');
    }
  }
  function skinVars(k) {
    const dk = k.dark;
    const surf0 = k.bg;
    const surf1 = k.bg2;
    const surf2 = k.bg3;
    const surf3 = dk ? 'color-mix(in srgb,' + k.bg3 + ' 78%,' + k.ink + ' 9%)' : 'color-mix(in srgb,' + k.bg2 + ' 55%,#fff 45%)';
    const inset = dk ? 'rgba(4,7,8,0.58)' : 'rgba(130,118,96,0.10)';
    const bevel = dk ? 'rgba(248,228,178,0.14)' : 'rgba(255,255,255,0.72)';
    const edge = dk ? hexA(k.line, 0.72) : hexA(k.line, 0.78);
    const edgeHi = dk ? hexA(k.gold, 0.48) : hexA(k.gold, 0.52);
    const shadowSm = dk ? '0 2px 6px rgba(0,0,0,0.34)' : '0 2px 6px rgba(34,26,16,0.08)';
    const shadowMd = dk ? '0 8px 24px rgba(0,0,0,0.48),0 2px 6px rgba(0,0,0,0.32)' : '0 6px 18px rgba(34,26,16,0.10),0 1px 4px rgba(34,26,16,0.06)';
    const shadowLg = dk ? '0 18px 48px rgba(0,0,0,0.68),0 4px 14px rgba(0,0,0,0.45)' : '0 14px 36px rgba(34,26,16,0.14),0 3px 10px rgba(34,26,16,0.08)';
    return '--zt-bg:' + k.bg + ';--zt-bg2:' + k.bg2 + ';--zt-bg3:' + k.bg3 + ';--zt-ink:' + k.ink + ';--zt-ink2:' + k.ink2
      + ';--zt-pri:' + k.pri + ';--zt-sec:' + k.sec + ';--zt-line:' + k.line + ';--zt-gold:' + k.gold + ';--zt-warn:' + k.warn
      + ';--zt-surf0:' + surf0 + ';--zt-surf1:' + surf1 + ';--zt-surf2:' + surf2 + ';--zt-surf3:' + surf3 + ';--zt-surf-inset:' + inset
      + ';--zt-bevel:' + bevel + ';--zt-edge:' + edge + ';--zt-edge-hi:' + edgeHi
      + ';--zt-shadow-sm:' + shadowSm + ';--zt-shadow-md:' + shadowMd + ';--zt-shadow-lg:' + shadowLg
      + ';--zt-gold-soft:' + hexA(k.gold, dk ? 0.16 : 0.12) + ';--zt-pri-soft:' + hexA(k.pri, dk ? 0.2 : 0.13) + ';--zt-warn-soft:' + hexA(k.warn, dk ? 0.18 : 0.12)
      + ';--zt-radius-sm:4px;--zt-radius-md:6px;--zt-radius-lg:8px'
      + ';--zt-glow:' + hexA(k.sec, 0.24) + ';--zt-veil:' + hexA(k.ink, 0.06) + ';--zt-shade:' + hexA(k.bg, 0.94)
      + ';--zt-tex:' + skinTexture(k) + ';';
  }
  function buildCss() {
    const R = '.zt-sb';
    const out = [];
    const add = (sel, body) => out.push(sel.split(',').map((x) => R + (x.startsWith('&') ? x.slice(1) : ' ' + x)).join(',') + '{' + body + '}');
    // 根与四层暗底岩彩材质变量（玄石深底 ▸ 沉铸石匣 ▸ 温润玉牒 ▸ 错金聚焦态）
    out.push(R + '{' + skinVars(SKINS[0]) + '--zt-fs:1;--zt-n:8px;--zt-sea:var(--zt-pri);font-family:"Noto Serif SC","Source Han Serif SC","Songti SC","STSong","SimSun",serif;font-size:calc(13.5px*var(--zt-fs));line-height:1.55;color:var(--zt-ink);text-align:left;letter-spacing:.02em;box-sizing:border-box}');
    for (const k of SKINS) out.push(R + '[data-zt-skin="' + k.id + '"]{' + skinVars(k) + '}');
    add('*,*::before,*::after', 'box-sizing:border-box');
    add('::selection', 'background:var(--zt-gold-soft);color:var(--zt-ink)');
    add('::-webkit-scrollbar', 'width:6px;height:6px');
    add('::-webkit-scrollbar-track', 'background:transparent');
    add('::-webkit-scrollbar-thumb', 'background:var(--zt-edge);border-radius:3px');
    add('::-webkit-scrollbar-thumb:hover', 'background:var(--zt-edge-hi)');
    out.push('#zt-dock-root{position:relative;width:100%;padding:10px 0 4px;z-index:5}');
    out.push('#zt-dock-root.zt-collapsed{padding:0}#zt-dock-root.zt-collapsed .zt-beam{display:none}#zt-dock-root[hidden]{display:none}');
    out.push(R + '.zt-layer{position:fixed;left:0;top:0;width:0;height:0;z-index:2147483400}' + R + '.zt-layer[hidden]{display:none}');
    // 铸铜玄石器物匣体：柔光内棱 bevel + 细腻矿石肌理 + 错金角榫点缀
    add('.zt-coffin-box', 'position:relative;isolation:isolate;border-radius:var(--zt-radius-lg)');
    add('.zt-coffin-box::before', 'content:"";position:absolute;inset:0;z-index:-1;border-radius:inherit;background-color:var(--zt-surf1);background-image:var(--zt-tex);border:1px solid var(--zt-edge);box-shadow:var(--zt-shadow-lg),inset 0 1px 0 var(--zt-bevel)');
    const G = 'linear-gradient(var(--zt-gold),var(--zt-gold))';
    const corner = [
      G + ' left 5px top 5px/10px 1px no-repeat',
      G + ' left 5px top 5px/1px 10px no-repeat',
      G + ' right 5px top 5px/10px 1px no-repeat',
      G + ' right 5px top 5px/1px 10px no-repeat',
      G + ' left 5px bottom 5px/10px 1px no-repeat',
      G + ' left 5px bottom 5px/1px 10px no-repeat',
      G + ' right 5px bottom 5px/10px 1px no-repeat',
      G + ' right 5px bottom 5px/1px 10px no-repeat',
    ];
    add('.zt-coffin-box::after', 'content:"";position:absolute;inset:0;z-index:1;border-radius:inherit;pointer-events:none;opacity:.62;background:' + corner.join(','));
    // 顶部青铜铭牌横梁
    add('.zt-beam', 'display:flex;align-items:center;gap:10px;height:60px;padding:0 14px;min-width:0');
    add('.zt-rift-band', 'position:absolute;left:18px;right:18px;top:0;height:1.5px;z-index:2;pointer-events:none;background:linear-gradient(90deg,transparent,var(--zt-gold) 24%,var(--zt-gold) 76%,transparent);opacity:.55');
    add('.zt-rift-band[data-lv="1"]', 'height:2px;opacity:.95;background:linear-gradient(90deg,transparent,#7FA8D0 28%,#EAF3FB 50%,#7FA8D0 72%,transparent);background-size:200% 100%');
    add('.zt-rift-band[data-lv="2"]', 'height:2.5px;opacity:.95;background:repeating-linear-gradient(104deg,transparent 0 9px,rgba(0,0,0,.6) 9px 10px),linear-gradient(90deg,transparent,#8A6420 20%,#E0B24C 50%,#8A6420 80%,transparent)');
    add('.zt-rift-band[data-lv="3"],.zt-rift-band[data-lv="4"]', 'height:3.5px;opacity:1;background:linear-gradient(90deg,transparent,#C8382A 20%,#F2A33A 50%,#C8382A 80%,transparent);box-shadow:0 2px 10px rgba(200,56,42,.5)');
    add('.zt-rift-band[data-lv="4"]', 'height:4px');
    add('.zt-rift-fog', 'position:absolute;left:50%;top:-9px;transform:translateX(-50%);z-index:3;display:none;max-width:76%;padding:1px 10px;height:16px;line-height:14px;font-size:10px;border-radius:999px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;color:#E8ECEE;background:rgba(42,48,54,.85);border:1px solid rgba(205,210,214,.38);backdrop-filter:blur(4px);-webkit-backdrop-filter:blur(4px);pointer-events:none');
    add('.zt-rift-fog.zt-on', 'display:block');
    add('.zt-left', 'display:flex;align-items:center;gap:9px;min-width:0;flex:0 1 auto;max-width:34%');
    add('.zt-who', 'min-width:0;display:flex;flex-direction:column;justify-content:center;line-height:1.35');
    add('.zt-name', 'font-weight:700;font-size:1.08em;letter-spacing:.04em;white-space:nowrap;overflow:hidden;text-overflow:ellipsis');
    add('.zt-realm', 'display:flex;gap:5px;align-items:center;font-size:.86em;color:var(--zt-ink2);min-width:0');
    add('.zt-realm-t', 'white-space:nowrap;overflow:hidden;text-overflow:ellipsis;min-width:0');
    add('.zt-rank', 'flex:none;border:1px solid var(--zt-sec);border-radius:3px;color:var(--zt-sec);padding:0 5px;line-height:1.35;font-family:Georgia,"Times New Roman",serif;background:var(--zt-surf-inset)');
    add('.zt-jin', 'flex:none;color:#141008;background:var(--zt-gold);border-radius:3px;padding:0 5px;font-weight:700;font-size:.88em;line-height:1.45;box-shadow:inset 0 1px 0 rgba(255,255,255,.3)');
    add('.zt-mid', 'flex:1 1 auto;min-width:0;display:flex;flex-direction:column;justify-content:center;gap:2px;position:relative;border-left:1px solid var(--zt-edge);border-right:1px solid var(--zt-edge);padding:0 12px;height:38px');
    add('.zt-mid-l1', 'font-size:.82em;color:var(--zt-ink2);white-space:nowrap;overflow:hidden;text-overflow:ellipsis');
    add('.zt-mid-l2', 'display:flex;gap:7px;align-items:baseline;min-width:0;font-size:.95em');
    add('.zt-act', 'flex:0 1 auto;min-width:0;white-space:nowrap;overflow:hidden;text-overflow:ellipsis');
    add('.zt-loc', 'flex:0 1 auto;min-width:0;max-width:58%;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;font:inherit;color:var(--zt-sec);background:none;border:0;border-bottom:1px dashed var(--zt-sec);padding:0;margin:0;cursor:pointer;text-align:left');
    add('.zt-delta', 'position:absolute;left:0;top:-30px;max-width:min(420px,86vw);padding:3px 10px;border-radius:var(--zt-radius-sm);font-size:.84em;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;color:var(--zt-ink);background:var(--zt-shade);border:1px solid var(--zt-gold);box-shadow:var(--zt-shadow-sm);opacity:0;transition:opacity .45s;pointer-events:none;z-index:4');
    add('.zt-delta.zt-on', 'opacity:1');
    add('.zt-right', 'display:flex;align-items:center;gap:8px;flex:none');
    add('.zt-npcs', 'display:flex;align-items:center');
    add('.zt-npcs .zt-ava', 'margin-left:-6px');
    add('.zt-npcs .zt-ava:first-child', 'margin-left:0');
    add('.zt-npc-more', 'margin-left:5px;font-size:.8em;color:var(--zt-ink2);font-variant-numeric:tabular-nums');
    add('.zt-mark', 'display:none;align-items:center;gap:3px;height:22px;padding:0 7px;border-radius:var(--zt-radius-sm);font:inherit;font-size:.82em;white-space:nowrap;color:var(--zt-ink);background:var(--zt-surf-inset);border:1px solid var(--zt-edge);cursor:pointer;margin:0');
    add('.zt-mark.zt-on', 'display:inline-flex');
    add('.zt-mark--doom', 'border-color:var(--zt-warn);color:var(--zt-warn);background:var(--zt-warn-soft)');
    add('.zt-mark--gaze[data-lv="1"]', 'border-color:#7FA8D0;color:#9FC2E4;background:rgba(127,168,208,.12)');
    add('.zt-mark--gaze[data-lv="2"]', 'border-color:var(--zt-gold);color:var(--zt-gold);background:var(--zt-gold-soft)');
    add('.zt-mark--gaze[data-lv="3"],.zt-mark--gaze[data-lv="4"]', 'border-color:#E0622E;color:#F08050;background:rgba(224,98,46,.16)');
    add('.zt-ibtn', 'height:32px;min-width:34px;padding:0 10px;margin:0;border-radius:var(--zt-radius-sm);font:inherit;font-size:.92em;white-space:nowrap;color:var(--zt-ink);background:linear-gradient(180deg,var(--zt-surf3),var(--zt-surf2));border:1px solid var(--zt-edge);box-shadow:inset 0 1px 0 var(--zt-bevel),var(--zt-shadow-sm);cursor:pointer;transition:transform .16s ease,border-color .18s ease,box-shadow .18s ease,color .18s ease');
    add('.zt-ibtn:hover,.zt-btn:hover,.zt-mark:hover', 'border-color:var(--zt-edge-hi);transform:translateY(-1px)');
    add('.zt-ibtn:active,.zt-btn:active', 'transform:translateY(0)');
    add('.zt-ibtn--pri', 'border-color:var(--zt-gold);color:var(--zt-gold);background:linear-gradient(180deg,var(--zt-gold-soft),var(--zt-surf2));font-weight:700');
    add('&.zt-slim .zt-npcs', 'display:none');
    add('&.zt-slim .zt-left', 'max-width:39%');
    add('&.zt-slim .zt-beam', 'gap:6px;padding:0 8px');
    add('&.zt-slim .zt-mid', 'padding:0 7px');
    add('&.zt-slim .zt-ibtn', 'padding:0 6px;min-width:28px');
    add('&.zt-slim .zt-mark', 'padding:0 5px');
    add('&.zt-slim .zt-jin', 'display:none');
    add('button:focus-visible,input:focus-visible,select:focus-visible,textarea:focus-visible,[tabindex]:focus-visible', 'outline:2px solid var(--zt-gold);outline-offset:2px');
    // 头像与印章
    add('.zt-ava', 'display:inline-grid;place-items:center;flex:none;width:26px;height:26px;padding:0;margin:0;border-radius:50%;overflow:hidden;border:1.5px solid var(--zt-gold);background:var(--zt-surf2);color:var(--zt-gold);font:inherit;font-weight:700;line-height:1;cursor:pointer;position:relative;box-shadow:0 2px 6px rgba(0,0,0,.35);transition:transform .16s ease,border-color .16s ease');
    add('.zt-ava:hover', 'transform:translateY(-1px) scale(1.04)');
    add('.zt-ava img', 'width:100%;height:100%;object-fit:cover;display:block;max-width:none;margin:0;border:0;border-radius:0');
    add('.zt-ava--sq', 'border-radius:var(--zt-radius-sm)');
    // 敛气 · 古青铜指环徽章（玄石浮雕环 + 错金篆符 + 暖金/朱砂注视辉弧）
    add('.zt-ring', 'position:fixed;width:44px;height:44px;border-radius:50%;display:none;align-items:center;justify-content:center;padding:0;margin:0;cursor:pointer;border:1.5px solid var(--zt-gold);background:radial-gradient(circle at 32% 26%,#4E412C 0%,#231E15 56%,#0C1012 100%);box-shadow:0 8px 22px rgba(0,0,0,.62),inset 0 1px 1px rgba(255,244,210,.32),inset 0 -3px 6px rgba(0,0,0,.7);pointer-events:auto;transition:transform .18s ease,box-shadow .18s ease,border-color .18s ease');
    add('&[data-zt-skin="zhuofeng"] .zt-ring,&[data-zt-skin="baiyi"] .zt-ring', 'background:radial-gradient(circle at 32% 26%,#EFE4CC 0%,#CBB994 58%,#9B845B 100%);border-color:#7E5B2B;box-shadow:0 6px 18px rgba(34,26,16,.24),inset 0 1px 1px rgba(255,255,255,.78),inset 0 -2px 5px rgba(58,42,20,.36)');
    add('&.zt-ringed .zt-ring', 'display:flex');
    add('.zt-ring:hover', 'transform:translateY(-2px) scale(1.04);border-color:#F0CF84');
    add('.zt-ring-svg', 'display:block;width:38px;height:38px;pointer-events:none;overflow:visible');
    add('.zt-ring-bezel', 'fill:none;stroke:rgba(218,178,96,.42);stroke-width:.9');
    add('.zt-ring-core', 'fill:#0B0F11;stroke:var(--zt-gold);stroke-width:.9');
    add('&[data-zt-skin="zhuofeng"] .zt-ring-core,&[data-zt-skin="baiyi"] .zt-ring-core', 'fill:#272018;stroke:#C89B40');
    add('.zt-ring-rune', 'fill:none;stroke:#E8C272;stroke-width:1.35;stroke-linecap:round;stroke-linejoin:round');
    add('.zt-ring-arc', 'fill:none;stroke:var(--zt-gold);stroke-width:2;stroke-linecap:round;opacity:.72;transition:stroke-dasharray .6s ease,stroke .25s ease');
    add('.zt-ring[data-lv="1"]', 'border-color:#7FA8D0;box-shadow:0 0 0 2px rgba(127,168,208,.26),0 8px 22px rgba(0,0,0,.62)');
    add('.zt-ring[data-lv="1"] .zt-ring-arc', 'stroke:#7FA8D0;opacity:.92');
    add('.zt-ring[data-lv="2"]', 'border-color:#D4A24C;box-shadow:0 0 0 2px rgba(212,162,76,.34),0 0 14px rgba(212,162,76,.26),0 8px 22px rgba(0,0,0,.62)');
    add('.zt-ring[data-lv="2"] .zt-ring-arc', 'stroke:#E6B85C;opacity:.96');
    add('.zt-ring[data-lv="3"],.zt-ring[data-lv="4"]', 'border-color:#E0622E;box-shadow:0 0 0 2px rgba(224,98,46,.42),0 0 18px rgba(224,98,46,.38),0 8px 22px rgba(0,0,0,.65)');
    add('.zt-ring[data-lv="3"] .zt-ring-arc,.zt-ring[data-lv="4"] .zt-ring-arc', 'stroke:#F07A48;opacity:1');
    add('.zt-toast', 'position:fixed;left:50%;transform:translateX(-50%);max-width:min(520px,92vw);padding:6px 14px;border-radius:var(--zt-radius-md);font-size:.92em;color:var(--zt-ink);background:var(--zt-shade);border:1px solid var(--zt-gold);box-shadow:var(--zt-shadow-md);opacity:0;transition:opacity .28s;pointer-events:none;z-index:6;text-align:center');
    add('.zt-toast.zt-on', 'opacity:1');
    add('.zt-toast.zt-warn', 'border-color:var(--zt-warn)');
    // 面板外壳与六卷玉简卷标栏
    add('.zt-mask', 'position:fixed;inset:0;background:rgba(4,6,8,.66);backdrop-filter:blur(2px);-webkit-backdrop-filter:blur(2px);display:none;pointer-events:auto');
    add('&.zt-open.zt-drawer .zt-mask', 'display:block');
    add('.zt-panel', 'position:fixed;display:none;flex-direction:column;max-width:100vw;pointer-events:auto;border-radius:10px;overflow:hidden;box-shadow:var(--zt-shadow-lg),0 0 0 1px var(--zt-edge);--zt-n:9px');
    add('&.zt-open .zt-panel', 'display:flex');
    add('&.zt-drawer .zt-panel', 'left:0!important;bottom:0!important;width:100vw!important;height:88vh!important;height:88dvh!important;border-radius:12px 12px 0 0');
    add('.zt-head', 'display:flex;align-items:flex-end;gap:10px;flex:none;padding:10px 14px 0;background:linear-gradient(180deg,var(--zt-surf2),var(--zt-surf1));border-bottom:1px solid var(--zt-edge-hi);min-width:0;box-shadow:inset 0 1px 0 var(--zt-bevel)');
    add('.zt-tabs', 'display:flex;gap:4px;flex:1 1 auto;min-width:0;overflow-x:auto;overflow-y:hidden;scrollbar-width:none;scroll-snap-type:x proximity;padding-top:2px');
    add('.zt-tabs::-webkit-scrollbar', 'display:none');
    add('.zt-tab', 'flex:none;scroll-snap-align:start;display:inline-flex;align-items:center;gap:6px;padding:7px 13px 8px;margin:0;border-radius:6px 6px 0 0;font:inherit;font-size:.96em;color:var(--zt-ink2);background:transparent;border:1px solid transparent;border-bottom:0;cursor:pointer;white-space:nowrap;transition:background-color .16s ease,color .16s ease,border-color .16s ease');
    add('.zt-tab:hover', 'color:var(--zt-ink);background:var(--zt-veil)');
    add('.zt-tab-vol', 'display:inline-flex;align-items:center;justify-content:center;font-size:.76em;line-height:1.25;padding:2px 6px;border-radius:3px;background:var(--zt-surf-inset);color:var(--zt-ink2);border:1px solid var(--zt-edge);letter-spacing:.04em');
    add('.zt-tab[aria-selected="true"]', 'color:var(--zt-ink);background:var(--zt-surf0);border-color:var(--zt-edge-hi);box-shadow:inset 0 2px 0 var(--zt-gold),0 -2px 10px rgba(0,0,0,.22);font-weight:700;position:relative;z-index:1');
    add('.zt-tab[aria-selected="true"] .zt-tab-vol', 'background:var(--zt-gold-soft);color:var(--zt-gold);border-color:var(--zt-gold)');
    add('.zt-head-x', 'flex:none;align-self:center;margin-bottom:7px');
    add('.zt-body', 'flex:1 1 auto;min-height:0;overflow-x:hidden;overflow-y:auto;padding:14px 16px 20px;overscroll-behavior:contain;scrollbar-width:thin;scrollbar-color:var(--zt-edge) transparent;background:var(--zt-surf0);background-image:var(--zt-tex)');
    add('.zt-narrow .zt-tabs', 'gap:3px;overflow-x:visible');
    add('.zt-narrow .zt-tab', 'flex:1 1 0;min-width:0;flex-direction:column;justify-content:center;gap:2px;padding:5px 2px 6px;font-size:.82em;line-height:1.15;text-align:center');
    add('.zt-narrow .zt-tab-vol', 'padding:1px 4px;font-size:.76em;line-height:1.1');
    add('.zt-narrow .zt-head', 'padding:6px 8px 0;gap:6px');
    add('.zt-narrow .zt-body', 'padding:10px 10px 16px');
    // 通用铸铜与玉牒构件
    add('.zt-btn', 'display:inline-flex;align-items:center;justify-content:center;gap:5px;min-height:32px;padding:4px 12px;margin:0;border-radius:var(--zt-radius-sm);font:inherit;font-size:.93em;color:var(--zt-ink);background:linear-gradient(180deg,var(--zt-surf3),var(--zt-surf2));border:1px solid var(--zt-edge);box-shadow:inset 0 1px 0 var(--zt-bevel),var(--zt-shadow-sm);cursor:pointer;white-space:nowrap;transition:transform .16s ease,border-color .18s ease,box-shadow .18s ease,background-color .18s ease');
    add('.zt-btn--pri', 'border-color:var(--zt-gold);color:var(--zt-gold);background:linear-gradient(180deg,var(--zt-gold-soft),var(--zt-surf2));font-weight:600');
    add('.zt-btn--warn', 'border-color:var(--zt-warn);color:var(--zt-warn);background:linear-gradient(180deg,var(--zt-warn-soft),var(--zt-surf2))');
    add('.zt-btn--on', 'background:var(--zt-pri);border-color:var(--zt-gold);color:#F7F3EA;font-weight:700;box-shadow:inset 0 1px 0 rgba(255,255,255,.22),var(--zt-shadow-sm)');
    add('.zt-btn[disabled]', 'opacity:.42;cursor:not-allowed;transform:none;box-shadow:none');
    add('.zt-row', 'display:flex;flex-wrap:wrap;gap:7px;align-items:center');
    add('.zt-gap', 'margin-top:10px');
    add('.zt-cols3', 'display:grid;grid-template-columns:minmax(0,1fr) minmax(0,1.12fr) minmax(0,1fr);gap:12px;align-items:start');
    add('.zt-cols2', 'display:grid;grid-template-columns:minmax(0,1fr) minmax(0,1fr);gap:12px;align-items:start');
    add('.zt-narrow .zt-cols3,.zt-narrow .zt-cols2', 'grid-template-columns:minmax(0,1fr)');
    add('.zt-stack', 'display:flex;flex-direction:column;gap:9px;min-width:0');
    add('.zt-plq', 'position:relative;min-width:0;border-radius:var(--zt-radius-lg);border:1px solid var(--zt-edge);background:var(--zt-surf1);padding:12px 14px;box-shadow:var(--zt-shadow-md),inset 0 1px 0 var(--zt-bevel)');
    add('.zt-plq-t', 'display:flex;align-items:center;gap:8px;margin:0 0 10px;padding-bottom:7px;border-bottom:1px solid var(--zt-edge);font-size:1.03em;font-weight:700;color:var(--zt-ink);letter-spacing:.03em');
    add('.zt-plq-t::before', 'content:"";flex:none;width:7px;height:7px;border-radius:1.5px;transform:rotate(45deg);background:var(--zt-gold);box-shadow:0 0 0 2px var(--zt-gold-soft)');
    add('.zt-plq-s', 'margin-left:auto;font-weight:400;font-size:.82em;color:var(--zt-ink2)');
    add('.zt-sec-t', 'display:flex;align-items:center;gap:10px;margin:16px 0 9px;font-size:1.05em;font-weight:700;color:var(--zt-ink);letter-spacing:.04em');
    add('.zt-sec-t::after', 'content:"";flex:1;height:1px;background:linear-gradient(90deg,var(--zt-edge-hi),var(--zt-edge) 50%,transparent)');
    add('.zt-kv', 'display:grid;grid-template-columns:auto minmax(0,1fr);gap:4px 12px;margin:0;line-height:1.65');
    add('.zt-k', 'color:var(--zt-ink2);white-space:nowrap');
    add('.zt-v', 'min-width:0;overflow-wrap:anywhere');
    add('.zt-dim', 'color:var(--zt-ink2)');
    add('.zt-small', 'font-size:.87em');
    add('.zt-warn-t', 'color:var(--zt-warn)');
    add('.zt-chip', 'display:inline-flex;align-items:center;gap:3px;border:1px solid var(--zt-edge);border-radius:var(--zt-radius-sm);background:var(--zt-surf-inset);padding:1px .55em;font-size:.83em;line-height:1.55;white-space:nowrap;max-width:100%;overflow:hidden;text-overflow:ellipsis;vertical-align:middle');
    add('.zt-chip--pri', 'border-color:var(--zt-pri);color:var(--zt-pri);background:var(--zt-pri-soft)');
    add('.zt-chip--sec', 'border-color:var(--zt-sec);color:var(--zt-sec);background:var(--zt-gold-soft)');
    add('.zt-chip--gold', 'border-color:var(--zt-gold);color:var(--zt-gold);background:var(--zt-gold-soft);font-weight:600');
    add('.zt-chip--warn', 'border-color:var(--zt-warn);color:var(--zt-warn);background:var(--zt-warn-soft)');
    add('.zt-chip--lock', 'background:var(--zt-ink);color:var(--zt-bg);border-color:var(--zt-ink)');
    add('button.zt-chip', 'font:inherit;font-size:.86em;min-height:28px;padding:2px 9px;background:var(--zt-surf2);color:var(--zt-ink);cursor:pointer;margin:0;transition:border-color .15s ease,background-color .15s ease');
    add('button.zt-chip:hover', 'border-color:var(--zt-edge-hi)');
    add('button.zt-chip.zt-on', 'background:var(--zt-pri);border-color:var(--zt-gold);color:#F7F3EA;font-weight:600');
    add('.zt-chips', 'display:flex;flex-wrap:wrap;gap:5px');
    add('.zt-ticks', 'display:flex;gap:3px;margin:5px 0;padding:3px;border-radius:999px;background:var(--zt-surf-inset);border:1px solid var(--zt-edge)');
    add('.zt-tick', 'flex:1;height:6px;border-radius:999px;background:rgba(128,128,128,.16);transition:background-color .2s ease');
    add('.zt-tick.zt-on', 'background:linear-gradient(90deg,var(--zt-pri),var(--zt-gold));box-shadow:0 0 6px var(--zt-gold-soft)');
    add('.zt-inp', 'min-height:34px;max-width:100%;padding:5px 10px;margin:0;font:inherit;font-size:.93em;color:var(--zt-ink);background:var(--zt-surf-inset);border:1px solid var(--zt-edge);border-radius:var(--zt-radius-sm);box-shadow:inset 0 1px 3px rgba(0,0,0,.25);width:auto;height:auto;transition:border-color .16s ease,box-shadow .16s ease');
    add('.zt-inp:focus', 'border-color:var(--zt-gold);box-shadow:inset 0 1px 3px rgba(0,0,0,.25),0 0 0 2px var(--zt-gold-soft);outline:none');
    add('.zt-inp option', 'background:var(--zt-surf1);color:var(--zt-ink)');
    add('input.zt-inp', 'flex:1 1 130px;min-width:0');
    add('.zt-chk', 'display:inline-flex;align-items:center;gap:7px;cursor:pointer');
    add('.zt-chk input', 'width:16px;height:16px;margin:0;accent-color:var(--zt-gold)');
    add('.zt-empty', 'padding:18px 14px;text-align:center;color:var(--zt-ink2);border:1px dashed var(--zt-edge);border-radius:var(--zt-radius-md);background:var(--zt-surf-inset)');
    // 卷壹：全六皮肤统一玄石错金 / 古宣玉版质感（彻底消除 tongguan 浅纸割裂）
    add('.zt-body-svg', 'display:block;width:100%;height:auto;max-height:340px');
    add('.zt-bd-line', 'fill:var(--zt-veil);stroke:var(--zt-ink2);stroke-width:1.2;stroke-linejoin:round');
    add('.zt-bd-thin', 'fill:none;stroke:var(--zt-line);stroke-width:1');
    add('.zt-bd-dash', 'fill:none;stroke:var(--zt-line);stroke-width:1;stroke-dasharray:3 4');
    add('.zt-acu', 'cursor:pointer');
    add('.zt-acu-hit', 'fill:transparent;stroke:transparent;stroke-width:14');
    add('.zt-acu-dot', 'fill:var(--zt-bg3);stroke:var(--zt-ink2);stroke-width:1.1;transition:fill .3s');
    add('.zt-acu-ln', 'fill:none;stroke:var(--zt-ink2);stroke-width:1.2;opacity:.75');
    add('.zt-acu.zt-lit .zt-acu-dot', 'fill:var(--zt-sec);stroke:var(--zt-gold)');
    add('.zt-acu.zt-lit .zt-acu-ln', 'stroke:var(--zt-sec);opacity:1');
    add('.zt-acu-halo', 'fill:none;stroke:var(--zt-gold);stroke-width:1.4;stroke-dasharray:2 3;opacity:0');
    add('.zt-acu.zt-sel .zt-acu-halo', 'opacity:1');
    add('.zt-acu-t', 'fill:var(--zt-ink2);font-size:11px;text-anchor:middle;pointer-events:none');
    add('.zt-acu.zt-sel .zt-acu-t,.zt-acu.zt-lit .zt-acu-t', 'fill:var(--zt-ink)');
    add('&[data-zt-skin="tongguan"] .zt-ibtn--pri', 'background:linear-gradient(180deg,rgba(200,155,64,.26),rgba(128,92,30,.18));color:#F5DDA4;border-color:#C89B40;font-weight:700');
    add('&.zt-slim .zt-mid-l2', 'gap:3px');
    add('&.zt-slim .zt-loc', 'max-width:80%;flex:0 1 auto');
    add('&.zt-slim .zt-act', 'flex:0 4 auto');
    add('.zt-anatomy-page', 'padding:clamp(8px,1.5vw,16px);min-width:0;color:var(--zt-ink);border-radius:var(--zt-radius-lg);background:var(--zt-surf1);border:1px solid var(--zt-edge);box-shadow:var(--zt-shadow-md),inset 0 1px 0 var(--zt-bevel)');
    add('.zt-realm-header', 'display:flex;flex-wrap:wrap;align-items:center;justify-content:space-between;gap:9px 18px;border-bottom:1px solid var(--zt-edge);padding:0 0 11px');
    add('.zt-realm-title', 'margin:0;font:inherit;font-size:clamp(20px,2.3vw,28px);line-height:1.22;font-weight:700;letter-spacing:.07em;color:var(--zt-ink)');
    add('.zt-realm-current', 'display:flex;align-items:center;flex-wrap:wrap;gap:6px 10px;color:var(--zt-ink2);padding:4px 10px;border-radius:var(--zt-radius-sm);background:var(--zt-surf-inset);border:1px solid var(--zt-edge)');
    add('.zt-realm-current strong', 'color:var(--zt-gold);font-size:1.12em');
    add('.zt-anatomy-spread', 'display:grid;grid-template-columns:minmax(0,1.08fr) minmax(0,1fr);gap:clamp(14px,3vw,32px);align-items:center;margin:16px 0 18px');
    add('.zt-anatomy-plate', 'position:relative;isolation:isolate;margin:0 auto;width:100%;max-width:348px;border-radius:var(--zt-radius-lg);border:1px solid var(--zt-edge-hi);background:var(--zt-surf-inset);color:var(--zt-ink);overflow:hidden;box-shadow:var(--zt-shadow-lg),0 0 32px var(--zt-glow)');
    add('.zt-anatomy-plate img', 'width:100%;display:block;height:auto;border-radius:var(--zt-radius-md)');
    add('.zt-anatomy-plate[data-art-source="base"]', 'background:#e9dec5;color:#543d25');
    add('.zt-anatomy-plate[data-art-source="base"] img', 'mix-blend-mode:multiply');
    add('.zt-anatomy-paths', 'position:absolute;inset:0;width:100%;height:100%;pointer-events:none');
    add('.zt-anatomy-point', 'position:absolute;width:clamp(25px,8%,37px);aspect-ratio:1;transform:translate(-50%,-50%);display:grid;place-items:center;background:none;border:0;padding:0;margin:0;cursor:pointer;border-radius:50%');
    add('.zt-anatomy-point::after', 'content:"";width:10px;height:10px;border:2px solid var(--zt-gold);box-shadow:0 0 0 2px rgba(8,12,14,.85),0 2px 6px rgba(0,0,0,.5);border-radius:50%;background:#F5E6C4');
    add('.zt-anatomy-point[aria-pressed="true"]::after', 'background:#C8432E;border-color:#FFF2D6;box-shadow:0 0 0 2px #933E2E,0 0 0 5px rgba(240,194,74,.55)');
    add('.zt-anatomy-point:focus-visible', 'outline:2px solid var(--zt-gold);outline-offset:-2px');
    add('.zt-anatomy-label', 'position:absolute;transform:translate(-50%,-50%);border:1px solid var(--zt-edge-hi);border-radius:4px;padding:2px 7px;margin:0;font:inherit;font-size:12px;letter-spacing:.06em;line-height:1.45;background:rgba(10,14,16,.88);color:#F2EAD8;box-shadow:0 2px 8px rgba(0,0,0,.45);cursor:pointer;backdrop-filter:blur(4px);-webkit-backdrop-filter:blur(4px)');
    add('&[data-zt-skin="zhuofeng"] .zt-anatomy-label,&[data-zt-skin="baiyi"] .zt-anatomy-label', 'background:rgba(246,241,229,.92);color:#231F1A;border-color:var(--zt-gold)');
    add('.zt-anatomy-label[aria-pressed="true"]', 'background:var(--zt-gold);color:#141008;border-color:#FFF0C8;font-weight:700');
    add('.zt-anatomy-caption', 'position:absolute;inset:auto auto 8px 8px;font-size:11px;line-height:1.4;letter-spacing:.1em;color:#F2EAD8;padding:3px 8px;border-radius:4px;background:rgba(10,14,16,.84);border:1px solid var(--zt-edge-hi)');
    add('.zt-anatomy-read', 'min-width:0;align-self:center;padding:12px 14px;border-radius:var(--zt-radius-md);background:var(--zt-surf2);border:1px solid var(--zt-edge);box-shadow:var(--zt-shadow-sm),inset 0 1px 0 var(--zt-bevel)');
    add('.zt-anatomy-modes', 'display:flex;flex-wrap:wrap;gap:6px;padding-bottom:8px');
    add('.zt-anatomy-modes button', 'background:var(--zt-surf2);border:1px solid var(--zt-edge);border-radius:var(--zt-radius-sm);color:var(--zt-ink2);padding:4px 10px;min-height:30px;font:inherit;cursor:pointer');
    add('.zt-anatomy-modes button[aria-pressed="true"]', 'border-color:var(--zt-gold);font-weight:700;background:var(--zt-pri);color:#F7F3EA');
    add('.zt-part-list', 'display:grid;grid-template-columns:repeat(5,minmax(0,1fr));gap:6px;margin:8px 0 14px');
    add('.zt-part-list button', 'border:1px solid var(--zt-edge);border-radius:var(--zt-radius-md);background:linear-gradient(180deg,var(--zt-surf3),var(--zt-surf2));color:var(--zt-ink);min-height:38px;min-width:0;cursor:pointer;margin:0;padding:4px;font:inherit;font-size:.96em;box-shadow:var(--zt-shadow-sm),inset 0 1px 0 var(--zt-bevel);transition:border-color .16s ease,transform .16s ease');
    add('.zt-part-list button:hover', 'border-color:var(--zt-edge-hi);transform:translateY(-1px)');
    add('.zt-part-list button[aria-pressed="true"]', 'border-color:var(--zt-gold);background:var(--zt-pri);color:#F7F3EA;font-weight:700;box-shadow:0 0 0 1px var(--zt-gold-soft),var(--zt-shadow-sm)');
    add('.zt-five-realm-tabs','gap:6px;margin:4px 0 10px');
    add('.zt-five-realm-tabs button','display:flex;flex-direction:column;align-items:stretch;gap:3px;padding:0 0 4px;overflow:hidden;line-height:1.4;min-height:52px');
    add('.zt-five-realm-tabs button::before','content:"";height:clamp(26px,3.3vw,38px);width:100%;background-image:url("' + __ztArt("e6-realm-index") + '");background-size:500% 100%;background-position:var(--zt-realm-sample,0%) center;background-repeat:no-repeat');
    for (const [i,id] of ['lunhai','daogong','siji','hualong','xiantai'].entries()) {
      add('.zt-five-realm-tabs [data-part="'+id+'"]','--zt-realm-sample:'+i*25+'%');
    }
    add('.zt-part-heading', 'margin:4px 0 8px;font:inherit;font-weight:700;font-size:1.55em;line-height:1.22;letter-spacing:.05em;color:var(--zt-ink)');
    add('.zt-part-heading small', 'font-size:.5em;font-weight:400;letter-spacing:.04em;margin-right:9px;color:var(--zt-ink2)');
    add('.zt-part-note', 'margin:.35em 0 .8em;color:var(--zt-ink2);line-height:1.65');
    add('.zt-anatomy-read .zt-kv', 'border-top:1px solid var(--zt-edge);padding-top:9px;line-height:1.75');
    add('.zt-narrow .zt-anatomy-spread', 'grid-template-columns:minmax(0,1fr);gap:12px;margin:10px 0 14px');
    add('.zt-narrow .zt-anatomy-plate', 'max-width:250px');
    add('.zt-narrow .zt-anatomy-page', 'padding:10px');
    add('.zt-e6-spread','grid-template-areas:"plate tabs" "plate description";grid-template-rows:auto 1fr;align-items:start;row-gap:12px');
    add('.zt-e6-spread > .zt-inner-plate-stack','grid-area:plate');
    add('.zt-e6-spread > .zt-five-realm-tabs','grid-area:tabs;align-self:start;margin:0');
    add('.zt-e6-spread > .zt-anatomy-read','grid-area:description;align-self:start');
    add('.zt-e6-title .zt-realm-locus','display:inline-block;margin-inline-start:.8em;font-size:.49em;font-weight:400;color:var(--zt-ink2);letter-spacing:.05em;vertical-align:middle');
    add('.zt-anatomy-plate[data-realm-art]','overflow:visible');
    add('.zt-anatomy-plate[data-art-source="realm"]','aspect-ratio:var(--zt-plate-ratio,.8)');
    add('.zt-anatomy-plate[data-realm-art][data-art-source="realm"] img','mix-blend-mode:normal');
    add('.zt-anatomy-plate[data-realm-art] .zt-anatomy-label','white-space:nowrap;line-height:1.45;letter-spacing:0');
    add('.zt-anatomy-plate[data-realm-art] .zt-anatomy-label[data-edge="left"]','transform:translate(calc(-100% - 4px),-50%)');
    add('.zt-anatomy-plate[data-realm-art] .zt-anatomy-label[data-edge="right"]','transform:translate(4px,-50%)');
    add('.zt-anatomy-plate[data-realm-art] .zt-anatomy-point:not([aria-pressed="true"])::after','width:8px;height:8px;border-width:1.5px');
    add('.zt-narrow .zt-e6-spread','grid-template-areas:"tabs" "plate" "description";grid-template-rows:auto auto auto');
    add('.zt-e6-spread .zt-anatomy-plate[data-realm-art]','width:min(calc(100% - 76px),360px,calc(400px * var(--zt-plate-ratio,.8)))');
    add('.zt-narrow .zt-e6-spread .zt-anatomy-plate[data-realm-art]','width:min(calc(100% - 70px),255px,calc(320px * var(--zt-plate-ratio,.8)))');
    add('.zt-body-tools','display:flex;align-items:flex-end;justify-content:space-between;flex-wrap:wrap;gap:8px 22px;margin-top:10px');
    add('.zt-body-tools .zt-anatomy-modes','flex:0 1 auto;border:0;padding-bottom:0');
    add('.zt-inner-plate-stack','container:zt-plate-area / inline-size;display:flex;align-items:center;flex-direction:column;gap:10px;min-width:0;width:100%');
    add('.zt-inner-progress','width:min(100%,430px);min-width:0;padding:9px 11px;border-radius:var(--zt-radius-md);background:var(--zt-surf2);border:1px solid var(--zt-edge);box-shadow:var(--zt-shadow-sm),inset 0 1px 0 var(--zt-bevel)');
    add('.zt-gauge-head','display:flex;justify-content:space-between;align-items:baseline;gap:8px;color:var(--zt-ink)');
    add('.zt-gauge-value','font-size:.9em;font-variant-numeric:tabular-nums;color:var(--zt-gold)');
    add('.zt-gauge-rack','display:grid;grid-template-columns:repeat(var(--zt-gauge-cols,10),minmax(0,1fr));align-items:center;gap:2px;margin:6px 0 3px;padding:4px 0;border-block:1px solid var(--zt-edge)');
    add('.zt-gauge-rack i','display:block;justify-self:center;width:min(100%,34px);aspect-ratio:1;background-image:url("' + __ztArt("inner-marks") + '");background-repeat:no-repeat;background-size:300% 200%');
    add('.zt-gauge-rack [data-mark="quiet-cave"]','background-position:0 0');
    add('.zt-gauge-rack [data-mark="open-cave"]','background-position:50% 0');
    add('.zt-gauge-rack [data-mark="whole-lock"]','background-position:0 100%');
    add('.zt-gauge-rack [data-mark="broken-lock"]','background-position:50% 100%');
    add('.zt-gauge-rack [data-mark="merged"]','background-position:100% 0;width:42px');
    add('.zt-inner-progress[data-state="merged"] .zt-gauge-rack','display:flex;justify-content:center');
    out.push('@container zt-plate-area (max-width:365px){.zt-inner-progress[data-mode="dongtian"] .zt-gauge-rack{grid-template-columns:repeat(5,minmax(0,1fr))}.zt-inner-progress[data-mode="jiasuo"] .zt-gauge-rack{grid-template-columns:repeat(6,minmax(0,1fr))}.zt-inner-progress .zt-gauge-rack i{width:28px}}');
    add('.zt-inner-progress small','display:block;line-height:1.45;color:var(--zt-ink2)');
    add('.zt-anatomy-plate[data-art-era]','max-width:min(100%,342px,calc(406px * var(--zt-plate-ratio,.8)))');
    add('.zt-narrow .zt-anatomy-plate[data-art-era]','max-width:min(100%,230px,calc(325px * var(--zt-plate-ratio,.8)))');
    add('.zt-anatomy-plate:not([data-art-era="E6"]) img','mix-blend-mode:normal');
    add('.zt-narrow .zt-inner-progress','min-width:145px;max-width:100%');
    add('.zt-narrow .zt-body-tools','align-items:start;gap:4px 14px');
    add('.zt-inner-records','margin-top:14px;border-radius:var(--zt-radius-lg);border:1px solid var(--zt-edge-hi);background:linear-gradient(180deg,var(--zt-surf2),var(--zt-surf1));padding:10px 14px;box-shadow:var(--zt-shadow-md),inset 0 1px 0 var(--zt-bevel)');
    add('.zt-inner-records summary','cursor:pointer;min-height:38px;display:flex;align-items:center;justify-content:space-between;font-weight:700;color:var(--zt-gold);letter-spacing:.04em');
    add('.zt-body--inner .zt-anatomy-supplement','margin-top:12px');
    add('.zt-body--inner .zt-anatomy-supplement section[data-inner-relic] > .zt-plq-t::before',
      'content:"";display:block;flex:none;width:clamp(38px,4.5vw,48px);height:auto;aspect-ratio:1;transform:none;background-color:#261f16;background-image:url("' + __ztArt("inner-relics") + '");background-repeat:no-repeat;background-size:300% 200%;background-position:var(--zt-relic-position);border-radius:var(--zt-radius-sm);border:1px solid var(--zt-edge-hi);box-shadow:var(--zt-shadow-sm)');
    for (const [kind,position] of [['race','0% 0%'],['blood','50% 0%'],['physique','100% 0%'],['secrets','0% 100%'],['fate','50% 100%'],['treasure','100% 100%']]) {
      add('[data-inner-relic="'+kind+'"]','--zt-relic-position:'+position);
    }
    add('.zt-blood-gauge','margin:7px 0;padding:6px 9px;border-radius:var(--zt-radius-sm);background:var(--zt-surf-inset);border:1px solid var(--zt-edge)');
    add('.zt-blood-head','display:flex;justify-content:space-between;align-items:center;font-size:.82em;color:var(--zt-ink2);margin-bottom:4px');
    add('.zt-blood-head b','color:var(--zt-gold);font-variant-numeric:tabular-nums');
    add('.zt-trait-detail-box','margin-top:10px;padding:10px 12px;border-radius:var(--zt-radius-md);background:var(--zt-surf-inset);border:1px solid var(--zt-edge);box-shadow:inset 0 1px 4px rgba(0,0,0,.22)');
    add('.zt-bag-item','padding:8px 10px;border-radius:var(--zt-radius-md);background:var(--zt-surf-inset);border:1px solid var(--zt-edge);margin-top:7px;box-shadow:inset 0 1px 0 var(--zt-bevel)');
    add('.zt-bag-item:first-of-type','margin-top:0');
    add('.zt-jiu', 'display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:7px');
    add('.zt-jiu-c', 'display:flex;flex-direction:column;align-items:center;justify-content:center;padding:9px 4px 7px;border-radius:var(--zt-radius-md);border:1px solid var(--zt-edge);background:var(--zt-surf-inset);color:var(--zt-ink2);opacity:.64;box-shadow:inset 0 1px 3px rgba(0,0,0,.28)');
    add('.zt-jiu-z', 'font-size:1.5em;font-weight:700;line-height:1.15');
    add('.zt-jiu-s', 'font-size:.76em');
    add('.zt-jiu-c.zt-on', 'opacity:1;color:var(--zt-gold);border-color:var(--zt-gold);background:radial-gradient(circle at 50% 35%,var(--zt-gold-soft),var(--zt-surf2));box-shadow:inset 0 1px 0 var(--zt-bevel),var(--zt-shadow-sm)');
    add('.zt-pan-svg', 'display:block;width:100%;max-width:236px;height:auto;margin:4px auto');
    add('.zt-pan-ring', 'fill:none;stroke:var(--zt-edge);stroke-width:1');
    add('.zt-pan-slot', 'cursor:pointer');
    add('.zt-pan-slot circle', 'stroke:var(--zt-edge);stroke-width:1.2');
    add('.zt-pan-slot.zt-sel circle', 'stroke:var(--zt-gold);stroke-width:2.2');
    add('.zt-pan-slot text,.zt-pan-c', 'font-size:13px;text-anchor:middle;dominant-baseline:central;pointer-events:none;font-weight:700');
    add('.zt-pan-c', 'fill:var(--zt-ink);font-size:12px');
    add('.zt-item', 'padding:7px 0;border-top:1px dashed var(--zt-edge)');
    add('.zt-item:first-of-type', 'border-top:0;padding-top:0');
    // 卷贰：水墨金砂长河、立体碑刻锚点、双联竹简改命对比与重宝展柜
    add('.zt-river-wrap', 'overflow-x:auto;overflow-y:hidden;border-radius:var(--zt-radius-md);border:1px solid var(--zt-edge);background:linear-gradient(180deg,var(--zt-surf-inset),var(--zt-surf1));box-shadow:inset 0 2px 10px rgba(0,0,0,.35);scrollbar-width:thin;scrollbar-color:var(--zt-edge) transparent');
    add('.zt-river', 'position:relative;width:1180px;height:146px');
    add('.zt-river-svg', 'position:absolute;inset:0;width:100%;height:100%');
    add('.zt-rv-flow', 'fill:none;stroke:var(--zt-gold);stroke-width:2;opacity:.62');
    add('.zt-rv-flow2', 'fill:none;stroke:var(--zt-pri);stroke-width:1;opacity:.38');
    add('.zt-rv-era', 'position:absolute;bottom:4px;width:131px;text-align:center;font-size:.82em;color:var(--zt-ink2);border-left:1px dashed var(--zt-edge);white-space:nowrap;overflow:hidden;text-overflow:ellipsis;padding:0 4px');
    add('.zt-rv-era.zt-cur', 'color:var(--zt-gold);font-weight:700');
    add('.zt-rv-boat', 'position:absolute;top:82px;width:0;height:0;border-left:7px solid transparent;border-right:7px solid transparent;border-top:11px solid var(--zt-gold);transform:translateX(-7px)');
    add('.zt-stele', 'position:absolute;width:28px;height:40px;padding:3px 1px;margin:0;font:inherit;font-size:11px;line-height:1.15;writing-mode:vertical-rl;text-align:center;color:var(--zt-ink);background:linear-gradient(180deg,var(--zt-surf3),var(--zt-surf2));border:1px solid var(--zt-edge-hi);border-radius:10px 10px 3px 3px;box-shadow:var(--zt-shadow-sm);cursor:pointer;overflow:hidden;transform:translateX(-14px)');
    add('.zt-stele[data-scope="跨纪元万古"]', 'border-color:var(--zt-warn);color:var(--zt-warn)');
    add('.zt-stele.zt-sel', 'background:var(--zt-pri);border-color:var(--zt-gold);color:#F7F3EA;box-shadow:0 0 0 2px var(--zt-gold-soft)');
    add('.zt-stele--law', 'width:34px;height:56px;font-size:12px;border-color:var(--zt-gold);color:var(--zt-gold);background:linear-gradient(180deg,var(--zt-gold-soft),var(--zt-surf2));transform:none');
    add('.zt-fate', 'display:grid;grid-template-columns:minmax(0,1fr) minmax(0,1fr);gap:11px');
    add('.zt-narrow .zt-fate', 'grid-template-columns:minmax(0,1fr)');
    add('.zt-fate-old', 'border-radius:var(--zt-radius-md);border:1px solid var(--zt-edge);border-left:3px solid var(--zt-line);background:var(--zt-surf-inset);padding:11px 13px;color:var(--zt-ink2);box-shadow:inset 0 1px 4px rgba(0,0,0,.22)');
    add('.zt-fate-new', 'border-radius:var(--zt-radius-md);border:1px solid var(--zt-edge-hi);border-left:3px solid var(--zt-gold);background:linear-gradient(180deg,var(--zt-gold-soft),var(--zt-surf2));padding:11px 13px;box-shadow:inset 0 1px 0 var(--zt-bevel),var(--zt-shadow-sm)');
    add('.zt-ledger', 'display:grid;grid-template-columns:repeat(auto-fill,minmax(min(245px,100%),1fr));gap:8px;margin-top:8px');
    add('.zt-ledger-i', 'display:flex;align-items:center;gap:10px;min-width:0;padding:8px 10px;border-radius:var(--zt-radius-md);border:1px solid var(--zt-edge);background:linear-gradient(180deg,var(--zt-surf2),var(--zt-surf1));box-shadow:var(--zt-shadow-sm),inset 0 1px 0 var(--zt-bevel)');
    add('.zt-ledger-n', 'flex:1 1 auto;min-width:0;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;font-weight:600;color:var(--zt-ink)');
    add('.zt-ledger-i > .zt-dim', 'flex:none;white-space:nowrap');
    add('.zt-karma-wave-card,.zt-gaze-rec-card', 'padding:10px 12px;border-radius:var(--zt-radius-md);border:1px solid var(--zt-edge);background:var(--zt-surf-inset);box-shadow:inset 0 1px 0 var(--zt-bevel)');
    add('.zt-gaze-rec-card + .zt-gaze-rec-card', 'margin-top:7px');
    add('.zt-formula', 'font-family:Georgia,"Times New Roman",serif;padding:6px 10px;border-radius:var(--zt-radius-sm);border:1px dashed var(--zt-edge-hi);background:var(--zt-surf-inset);overflow-wrap:anywhere');
    add('.zt-karma-hero','position:relative;flex:none;isolation:isolate;margin:0;aspect-ratio:4.2/1;min-height:132px;overflow:hidden;background:var(--zt-surf2);border-radius:var(--zt-radius-lg);border:1px solid var(--zt-edge-hi);box-shadow:var(--zt-shadow-md)');
    add('.zt-karma-hero img','display:block;width:100%;height:100%;object-fit:cover;object-position:61% 53%');
    add('.zt-karma-hero::after','content:"";position:absolute;inset:0;background:linear-gradient(85deg,rgba(8,14,15,.88),rgba(8,14,15,.35) 48%,transparent 75%),linear-gradient(to top,rgba(8,14,15,.48),transparent 62%);pointer-events:none');
    add('.zt-karma-heading','position:absolute;z-index:1;bottom:clamp(14px,2.3vw,26px);left:clamp(14px,2.5vw,28px);right:14px;display:flex;flex-direction:column;align-items:flex-start;gap:3px;color:#f9eed9;text-shadow:0 1px 6px rgba(0,0,0,.75)');
    add('.zt-karma-chronicle','color:#e6cf9f;font-size:.9em;letter-spacing:.13em');
    add('.zt-karma-heading h3','font:inherit;font-size:clamp(24px,2.8vw,38px);font-weight:700;letter-spacing:.1em;line-height:1.12;margin:0');
    add('.zt-karma-owner','font-size:.98em;overflow-wrap:anywhere');
    add('.zt-karma-ledger','display:grid;grid-template-columns:repeat(auto-fit,minmax(120px,1fr));gap:8px;margin:10px 0');
    add('.zt-karma-ledger > div','min-width:0;padding:8px 12px;border-radius:var(--zt-radius-md);background:var(--zt-surf1);border:1px solid var(--zt-edge);box-shadow:var(--zt-shadow-sm)');
    add('.zt-karma-ledger dt','font-size:.8em;color:var(--zt-ink2)');
    add('.zt-karma-ledger dd','margin:2px 0 0;font-size:1.1em;font-weight:700;color:var(--zt-ink)');
    add('.zt-karma-jump','display:flex;flex-wrap:wrap;gap:6px;margin:4px 0 10px');
    add('.zt-karma-jump button','font:inherit;font-size:.92em;color:var(--zt-ink);border:1px solid var(--zt-edge);border-radius:var(--zt-radius-sm);background:var(--zt-surf2);padding:4px 12px;min-height:32px;cursor:pointer;transition:border-color .15s ease');
    add('.zt-karma-jump button:hover','border-color:var(--zt-gold);color:var(--zt-gold)');
    add('.zt-body--karma .zt-sec-t','font-size:1.12em;letter-spacing:.045em;margin:14px 0 8px');
    add('.zt-body--karma .zt-river-wrap','background:linear-gradient(to bottom,var(--zt-surf-inset),var(--zt-surf1))');
    add('.zt-body--karma .zt-river','height:126px');
    add('.zt-body--karma .zt-rv-boat','top:82px!important');
    add('.zt-karma-picker','display:flex;align-items:center;gap:10px;padding:8px 0;font-size:.92em;color:var(--zt-ink2)');
    add('.zt-karma-picker select','flex:1;max-width:520px;min-width:0');
    add('.zt-karma-entry .zt-plq-t','font-size:1.12em;line-height:1.45');
    add('.zt-karma-entry .zt-fate-old,.zt-karma-entry .zt-fate-new','line-height:1.68;overflow-wrap:anywhere');
    add('.zt-karma-cast','display:flex;align-items:center;flex-wrap:wrap;gap:6px 14px;margin-top:10px');
    add('.zt-karma-person','display:inline-flex;align-items:center;gap:6px');
    add('.zt-karma-person .zt-ava','width:34px;height:34px');
    add('.zt-karma-person small','display:block;color:var(--zt-ink2);font-size:.82em');
    add('.zt-karma-empty','margin:6px 1px 9px;color:var(--zt-ink2);line-height:1.6');
    add('.zt-karma-items','display:grid;grid-template-columns:repeat(auto-fit,minmax(min(250px,100%),1fr));gap:9px');
    add('.zt-karma-item','min-width:0;display:grid;grid-template-columns:minmax(0,1fr) auto;align-items:center;gap:6px 10px;padding:10px 12px;border-radius:var(--zt-radius-md);background:var(--zt-surf1);border:1px solid var(--zt-edge);box-shadow:var(--zt-shadow-sm)');
    add('.zt-karma-item > span','font-size:.88em;color:var(--zt-gold);max-width:11em;overflow-wrap:anywhere');
    add('.zt-karma-item small','font-size:.83em;color:var(--zt-ink2)');
    add('.zt-karma-item > div small','display:block');
    add('.zt-karma-item-origin','grid-column:1/-1;overflow-wrap:anywhere;padding-top:4px;border-top:1px dashed var(--zt-edge)');
    add('.zt-karma-treasure','display:block;flex:none;width:62px;height:62px;object-fit:contain;border-radius:var(--zt-radius-sm);border:1px solid var(--zt-edge-hi);background:var(--zt-surf-inset);padding:3px');
    add('.zt-karma-item[data-has-image]','grid-template-columns:62px minmax(0,1fr) auto;align-items:center');
    add('.zt-karma-more .zt-ledger-i','gap:9px;align-items:center');
    add('.zt-karma-more .zt-karma-treasure','width:44px;height:44px');
    add('.zt-karma-more .zt-ledger-n','white-space:normal;overflow:visible;overflow-wrap:anywhere;line-height:1.35');
    add('.zt-narrow .zt-karma-treasure','width:50px;height:50px');
    add('.zt-narrow .zt-karma-item[data-has-image]','grid-template-columns:50px minmax(0,1fr) auto');
    add('.zt-karma-more','margin-top:10px;padding:10px 14px;border-radius:var(--zt-radius-lg);border:1px solid var(--zt-edge);background:var(--zt-surf1);color:var(--zt-ink2);box-shadow:var(--zt-shadow-md),inset 0 1px 0 var(--zt-bevel)');
    add('.zt-karma-more summary','cursor:pointer;min-height:34px;display:flex;align-items:center;color:var(--zt-gold);font-weight:700;letter-spacing:.03em');
    add('.zt-karma-more ul','margin:6px 0;padding-left:1.5em');
    add('.zt-karma-active-rule','color:var(--zt-gold);font-weight:700');
    add('.zt-narrow .zt-karma-hero','aspect-ratio:2.1/1');
    add('.zt-narrow .zt-karma-hero img','object-position:64% 54%');
    add('.zt-narrow .zt-karma-hero::after','background:linear-gradient(to top,rgba(11,23,23,.87),rgba(12,23,23,.14) 58%,transparent 80%)');
    add('.zt-narrow .zt-karma-jump','gap:5px');
    add('.zt-narrow .zt-karma-jump button','min-width:52px;min-height:36px');
    // 卷叁：人物命牒画卡（54px 神环头像 + 错金角签 + 渐变玉尺好感槽 + 态度/意图/羁绊分栏）
    add('.zt-cast-toolbar', 'display:flex;flex-wrap:wrap;align-items:center;justify-content:space-between;gap:8px;padding:9px 12px;margin-bottom:12px;border-radius:var(--zt-radius-lg);background:var(--zt-surf1);border:1px solid var(--zt-edge);box-shadow:var(--zt-shadow-sm)');
    add('.zt-cast-grid', 'display:grid;grid-template-columns:repeat(auto-fill,minmax(290px,1fr));gap:12px');
    add('.zt-narrow .zt-cast-grid', 'grid-template-columns:minmax(0,1fr)');
    add('.zt-cast-grid > .zt-sel', 'grid-column:1/-1');
    add('.zt-cast-detail', 'display:grid;grid-template-columns:156px minmax(0,1fr);align-items:start;gap:16px;min-width:0');
    add('.zt-cast-detail .zt-kv', 'min-width:0;overflow-wrap:anywhere');
    add('.zt-cast-portrait', 'display:block;width:156px;max-width:100%;aspect-ratio:3/4;box-sizing:border-box;border:1.5px solid var(--zt-gold);background:#080C0E;overflow:hidden');
    add('.zt-cast-portrait img', 'width:100%;height:100%;display:block;object-fit:cover');
    add('.zt-cast-picks', 'display:flex;flex-wrap:wrap;gap:4px;margin-top:6px');
    add('.zt-cast-style', 'padding:2px 7px;border:1px solid var(--zt-edge);background:var(--zt-surf-inset);color:var(--zt-ink2);font:inherit;font-size:.82em;cursor:pointer;border-radius:4px');
    add('.zt-cast-style[aria-pressed="true"]', 'border-color:var(--zt-gold);color:var(--zt-gold)');
    add('.zt-cast-style:disabled', 'opacity:.45;cursor:default');
    add('.zt-narrow .zt-cast-detail', 'grid-template-columns:minmax(0,1fr)');
    add('.zt-narrow .zt-cast-figure', 'width:156px;max-width:100%;justify-self:center');
    add('.zt-card', 'position:relative;min-width:0;display:flex;flex-direction:column;gap:8px;border-radius:var(--zt-radius-lg);border:1px solid var(--zt-edge);background:linear-gradient(180deg,var(--zt-surf2),var(--zt-surf1));padding:12px 13px;box-shadow:var(--zt-shadow-md),inset 0 1px 0 var(--zt-bevel);transition:border-color .18s ease,box-shadow .18s ease');
    add('.zt-card:hover', 'border-color:var(--zt-edge-hi)');
    add('.zt-card.zt-sel', 'border-color:var(--zt-gold);box-shadow:0 0 0 1px var(--zt-gold-soft),var(--zt-shadow-md),inset 0 1px 0 var(--zt-bevel)');
    add('.zt-card.zt-dead', 'opacity:.72');
    add('.zt-card-h', 'display:flex;gap:11px;align-items:center;min-width:0');
    add('.zt-card-h .zt-ava', 'width:54px;height:54px;font-size:1.35em;border-width:2px;box-shadow:0 0 0 2px var(--zt-gold-soft),0 4px 12px rgba(0,0,0,.4)');
    add('.zt-card-n', 'flex:1 1 auto;min-width:0;font:inherit;text-align:left;color:inherit;background:none;border:0;padding:0;margin:0;cursor:pointer');
    add('.zt-card-n b', 'display:block;font-size:1.12em;letter-spacing:.03em;white-space:nowrap;overflow:hidden;text-overflow:ellipsis');
    add('.zt-card-n span', 'display:block;font-size:.85em;color:var(--zt-ink2);white-space:nowrap;overflow:hidden;text-overflow:ellipsis;margin-top:1px');
    add('.zt-favor-wrap', 'padding:7px 9px;border-radius:var(--zt-radius-sm);background:var(--zt-surf-inset);border:1px solid var(--zt-edge)');
    add('.zt-favor', 'position:relative;height:9px;margin:2px 0 4px;border-radius:999px;border:1px solid var(--zt-edge);background:linear-gradient(90deg,rgba(200,85,58,.32) 0%,var(--zt-surf1) 50%,rgba(59,122,108,.4) 100%)');
    add('.zt-favor::before', 'content:"";position:absolute;left:50%;top:-2px;bottom:-2px;width:2px;background:var(--zt-gold);border-radius:1px;opacity:.75');
    add('.zt-favor::after', 'content:"";position:absolute;inset:0;pointer-events:none;background:repeating-linear-gradient(90deg,transparent 0 calc(25% - 1px),rgba(255,255,255,.14) calc(25% - 1px) 25%)');
    add('.zt-favor-bead', 'position:absolute;top:50%;width:12px;height:12px;border-radius:50%;background:var(--zt-gold);border:2px solid var(--zt-surf0);box-shadow:0 1px 5px rgba(0,0,0,.55);transform:translate(-50%,-50%)');
    add('.zt-favor-bead.zt-neg', 'background:var(--zt-warn)');
    add('.zt-card-meta', 'padding:7px 9px;border-radius:var(--zt-radius-sm);background:var(--zt-surf-inset);border:1px solid var(--zt-edge);font-size:.88em;line-height:1.55');
    add('.zt-card-actions', 'display:flex;flex-wrap:wrap;gap:5px;padding-top:6px;border-top:1px solid var(--zt-edge)');
    // 卷肆：山门传薪与渡世传薪双台
    add('.zt-body--sect .zt-sect-banner','position:relative;isolation:isolate;overflow:hidden;margin:0;border-radius:var(--zt-radius-lg);border:1px solid var(--zt-edge-hi);background:var(--zt-surf2);aspect-ratio:3.7/1;min-height:132px;box-shadow:var(--zt-shadow-md)');
    add('.zt-sect-banner img','display:block;width:100%;height:100%;object-fit:cover;object-position:58% 57%');
    add('.zt-sect-banner::after','content:"";position:absolute;inset:0;z-index:0;pointer-events:none;background:linear-gradient(85deg,rgba(8,14,15,.84),rgba(10,18,18,.42) 38%,transparent 68%),linear-gradient(to top,rgba(8,14,15,.44),transparent 48%)');
    add('.zt-sect-heading','position:absolute;z-index:1;inset:auto auto clamp(13px,2.8vw,28px) clamp(13px,2.8vw,29px);display:flex;flex-direction:column;align-items:flex-start;gap:3px;max-width:85%;color:#fff6dd;text-shadow:0 1px 6px rgba(0,0,0,.75)');
    add('.zt-sect-tier','font-size:.87em;letter-spacing:.11em;color:#e4d1aa');
    add('.zt-sect-heading .zt-sect-name','margin:0;font-family:inherit;color:#fff4d7;font-size:clamp(1.6em,3vw,2.55em);font-weight:700;line-height:1.22;letter-spacing:.06em;overflow-wrap:anywhere');
    add('.zt-sect-place','max-width:100%;font-size:.95em;overflow-wrap:anywhere;color:#f2e5c9');
    add('button.zt-sect-place','display:inline-flex;align-items:center;gap:.5em;min-height:34px;border:0;background:transparent;padding:0;color:#fff0ca;font:inherit;text-align:start;text-decoration:underline;text-underline-offset:.25em;cursor:pointer');
    add('button.zt-sect-place:focus-visible','outline:2px solid #fff1c7;outline-offset:3px');
    add('.zt-sect-ledger','display:grid;grid-template-columns:minmax(0,1fr) minmax(0,1fr) minmax(0,1.4fr);gap:10px;align-items:stretch;margin:10px 0 12px');
    add('.zt-sect-ledger > div','min-width:0;padding:10px 13px;border-radius:var(--zt-radius-md);background:linear-gradient(180deg,var(--zt-surf2),var(--zt-surf1));border:1px solid var(--zt-edge);box-shadow:var(--zt-shadow-sm),inset 0 1px 0 var(--zt-bevel)');
    add('.zt-sect-ledger dt','font-size:.83em;color:var(--zt-ink2);line-height:1.35');
    add('.zt-sect-ledger dd','margin:3px 0 0;font:inherit;font-size:1.12em;font-weight:700;color:var(--zt-ink);font-variant-numeric:tabular-nums;line-height:1.4;overflow-wrap:anywhere');
    add('.zt-sect-empty','margin:10px 2px 14px;line-height:1.65;color:var(--zt-ink2)');
    add('.zt-narrow .zt-body--sect .zt-sect-banner','aspect-ratio:1.95/1');
    add('.zt-narrow .zt-sect-banner img','object-position:64% 54%');
    add('.zt-narrow .zt-sect-banner::after','background:linear-gradient(to top,rgba(5,19,20,.86),rgba(11,27,27,.18) 52%,transparent 70%)');
    add('.zt-narrow .zt-sect-heading','inset:auto 11px 12px 13px;max-width:100%');
    add('.zt-narrow .zt-sect-ledger','grid-template-columns:minmax(0,1fr) minmax(0,1fr);gap:8px');
    add('.zt-narrow .zt-sect-ledger > div:nth-child(3)','grid-column:1/-1');
    // 渡世传薪双台（神源封仙台 + 血脉传薪谱）
    add('.zt-ritual-grid', 'display:grid;grid-template-columns:minmax(0,1fr) minmax(0,1fr);gap:14px;align-items:stretch');
    add('.zt-narrow .zt-ritual-grid', 'grid-template-columns:minmax(0,1fr)');
    add('.zt-ritual-altar', 'position:relative;overflow:hidden;display:flex;flex-direction:column;gap:11px;min-width:0;padding:15px 16px;border-radius:10px;border:1px solid var(--zt-edge-hi);background:linear-gradient(180deg,var(--zt-surf2),var(--zt-surf1));box-shadow:var(--zt-shadow-lg),inset 0 1px 0 var(--zt-bevel)');
    add('.zt-ritual-altar--seal::before', 'content:"";position:absolute;inset:0;pointer-events:none;background:radial-gradient(circle at 88% 8%,rgba(218,168,72,.17),transparent 54%)');
    add('.zt-ritual-altar--heir::before', 'content:"";position:absolute;inset:0;pointer-events:none;background:radial-gradient(circle at 88% 8%,var(--zt-pri-soft),transparent 54%)');
    add('.zt-ritual-altar > *', 'position:relative;z-index:1');
    add('.zt-ritual-head', 'display:flex;align-items:flex-start;justify-content:space-between;gap:10px;padding-bottom:9px;border-bottom:1px solid var(--zt-edge)');
    add('.zt-ritual-title', 'margin:0;font:inherit;font-size:1.08em;font-weight:700;color:var(--zt-ink);letter-spacing:.04em');
    add('.zt-ritual-sub', 'font-size:.82em;color:var(--zt-ink2);margin-top:2px');
    add('.zt-ritual-seal-mark', 'flex:none;width:36px;height:36px;border-radius:8px;display:grid;place-items:center;border:1px solid var(--zt-gold);background:radial-gradient(circle at 35% 30%,var(--zt-gold-soft),var(--zt-surf-inset));color:var(--zt-gold);font-weight:700;font-size:.9em;box-shadow:inset 0 1px 0 var(--zt-bevel),0 3px 10px rgba(0,0,0,.35)');
    add('.zt-ritual-well', 'padding:10px 12px;border-radius:var(--zt-radius-md);background:var(--zt-surf-inset);border:1px solid var(--zt-edge);display:flex;flex-direction:column;gap:9px;box-shadow:inset 0 1px 4px rgba(0,0,0,.22)');
    add('.zt-ritual-field', 'display:grid;grid-template-columns:5.2em minmax(0,1fr);gap:8px;align-items:center');
    add('.zt-narrow .zt-ritual-field', 'grid-template-columns:minmax(0,1fr);gap:4px');
    add('.zt-chk-plaque', 'display:inline-flex;align-items:center;gap:8px;min-height:34px;padding:4px 11px;border-radius:var(--zt-radius-sm);border:1px solid var(--zt-edge);background:var(--zt-surf2);color:var(--zt-ink);cursor:pointer;font-size:.9em;box-shadow:var(--zt-shadow-sm);transition:border-color .16s ease,background-color .16s ease');
    add('.zt-chk-plaque:has(input:checked)', 'border-color:var(--zt-gold);background:linear-gradient(180deg,var(--zt-gold-soft),var(--zt-surf2));color:var(--zt-gold);font-weight:600');
    add('.zt-chk-plaque input', 'appearance:none;-webkit-appearance:none;width:15px;height:15px;margin:0;border-radius:3px;border:1px solid var(--zt-edge-hi);background:var(--zt-surf-inset);display:grid;place-items:center;cursor:pointer;flex:none;transition:border-color .15s ease,background-color .15s ease');
    add('.zt-chk-plaque input::after', 'content:"";width:7px;height:7px;border-radius:1.5px;background:var(--zt-gold);transform:scale(0);transition:transform .12s ease');
    add('.zt-chk-plaque input:checked', 'border-color:var(--zt-gold);background:var(--zt-gold-soft)');
    add('.zt-chk-plaque input:checked::after', 'transform:scale(1)');
    add('.zt-ritual-note', 'padding:8px 10px;border-radius:var(--zt-radius-sm);border:1px dashed var(--zt-edge);background:rgba(0,0,0,.14);font-size:.85em;line-height:1.55;color:var(--zt-ink2)');
    add('&[data-zt-skin="zhuofeng"] .zt-ritual-note,&[data-zt-skin="baiyi"] .zt-ritual-note', 'background:rgba(120,108,88,.08)');
    add('.zt-ritual-foot', 'margin-top:auto;padding-top:4px;display:flex;flex-wrap:wrap;align-items:center;gap:8px');
    add('.zt-btn--seal', 'min-height:38px;padding:6px 16px;font-weight:700;letter-spacing:.05em;border-color:var(--zt-gold);color:#FAF0D8;background:linear-gradient(180deg,rgba(208,162,70,.38),rgba(130,90,26,.34));box-shadow:inset 0 1px 0 rgba(255,244,214,.28),0 4px 12px rgba(0,0,0,.35)');
    add('.zt-btn--seal:hover', 'background:linear-gradient(180deg,rgba(220,174,80,.52),rgba(148,104,32,.44));border-color:#EAC87C;color:#FFF9E8');
    add('&[data-zt-skin="zhuofeng"] .zt-btn--seal,&[data-zt-skin="baiyi"] .zt-btn--seal', 'color:#2B200E;background:linear-gradient(180deg,rgba(204,158,68,.32),rgba(176,128,44,.22));box-shadow:inset 0 1px 0 rgba(255,255,255,.55),0 3px 10px rgba(34,26,16,.14)');
    // 五档兴衰鎏金概率玉尺条 + 古风竖排竹简传薪家谱卷
    add('.zt-fortune-ruler', 'display:flex;flex-direction:column;gap:7px;padding:10px 12px;border-radius:var(--zt-radius-md);background:var(--zt-surf-inset);border:1px solid var(--zt-edge);box-shadow:inset 0 1px 4px rgba(0,0,0,.24)');
    add('.zt-fortune-row', 'display:grid;grid-template-columns:minmax(94px,auto) minmax(0,1fr) 3em;gap:8px;align-items:center;font-size:.86em');
    add('.zt-fortune-row.zt-hit .zt-fortune-name', 'color:var(--zt-gold);font-weight:700');
    add('.zt-fortune-name', 'white-space:nowrap;overflow:hidden;text-overflow:ellipsis;color:var(--zt-ink2)');
    add('.zt-jade-ruler-track', 'position:relative;height:9px;border-radius:999px;background:var(--zt-surf0);border:1px solid var(--zt-edge);overflow:hidden;box-shadow:inset 0 1px 3px rgba(0,0,0,.45)');
    add('.zt-jade-ruler-track::after', 'content:"";position:absolute;inset:0;pointer-events:none;background:repeating-linear-gradient(90deg,transparent 0 calc(20% - 1px),rgba(255,255,255,.12) calc(20% - 1px) 20%)');
    add('.zt-jade-ruler-fill', 'height:100%;border-radius:999px;background:linear-gradient(90deg,var(--zt-pri),var(--zt-gold));transition:width .25s ease');
    add('.zt-fortune-row.zt-hit .zt-jade-ruler-fill', 'background:linear-gradient(90deg,#D4A24C,#F5D47A);box-shadow:0 0 8px var(--zt-gold-soft)');
    add('.zt-fortune-pct', 'text-align:right;font-variant-numeric:tabular-nums;color:var(--zt-ink2)');
    add('.zt-fortune-row.zt-hit .zt-fortune-pct', 'color:var(--zt-gold);font-weight:700');
    add('.zt-bamboo-scroll', 'writing-mode:vertical-rl;height:13.8em;overflow-x:auto;overflow-y:hidden;border-radius:var(--zt-radius-md);border:1px solid var(--zt-edge-hi);background-color:var(--zt-surf-inset);background-image:repeating-linear-gradient(90deg,rgba(200,155,64,.06) 0 1px,transparent 1px 28px),linear-gradient(180deg,rgba(0,0,0,.22),transparent 18%,transparent 82%,rgba(0,0,0,.22));padding:12px 14px;line-height:1.8;box-shadow:inset 0 2px 10px rgba(0,0,0,.38),var(--zt-shadow-sm);scrollbar-width:thin;scrollbar-color:var(--zt-edge) transparent');
    add('.zt-bamboo-head', 'font-weight:700;color:var(--zt-gold);margin-left:10px;padding-left:8px;border-left:1px solid var(--zt-gold);letter-spacing:.22em');
    add('.zt-bamboo-col', 'margin-left:10px;padding-left:10px;border-left:1px dashed var(--zt-edge-hi);max-height:100%;overflow:hidden');
    // 独立顶栏「天枢匣」弹窗 / 手机抽屉（30槽玉简命匣 + 6款圣物铭牌卡 + 分段切换槽 + 百相蓝灯工具）
    add('.zt-tianshu-wrap', 'position:fixed;inset:0;display:none;align-items:center;justify-content:center;padding:14px 16px 78px;z-index:20;pointer-events:auto');
    add('.zt-tianshu-wrap.zt-open', 'display:flex');
    add('.zt-tianshu-mask', 'position:absolute;inset:0;background:rgba(4,6,8,.74);backdrop-filter:blur(3px);-webkit-backdrop-filter:blur(3px)');
    add('.zt-tianshu-modal', 'position:relative;z-index:1;width:min(880px,95vw);max-height:100%;display:flex;flex-direction:column;border-radius:12px;overflow:hidden;box-shadow:0 24px 64px rgba(0,0,0,.78),0 0 0 1px var(--zt-edge-hi)');
    add('.zt-tianshu-head', 'display:flex;align-items:center;justify-content:space-between;gap:12px;flex:none;padding:12px 16px;background:linear-gradient(180deg,var(--zt-surf2),var(--zt-surf1));border-bottom:1px solid var(--zt-edge-hi);box-shadow:inset 0 1px 0 var(--zt-bevel)');
    add('.zt-tianshu-title-wrap', 'display:flex;align-items:center;gap:10px;min-width:0');
    add('.zt-tianshu-crest', 'flex:none;width:32px;height:32px;border-radius:8px;display:grid;place-items:center;border:1px solid var(--zt-gold);background:radial-gradient(circle at 35% 30%,var(--zt-gold-soft),var(--zt-surf-inset));color:var(--zt-gold);font-weight:700;font-size:.95em');
    add('.zt-tianshu-head h2', 'margin:0;font:inherit;font-size:1.15em;font-weight:700;color:var(--zt-ink);letter-spacing:.05em');
    add('.zt-tianshu-head small', 'display:block;font-size:.78em;color:var(--zt-ink2)');
    add('.zt-tianshu-body', 'flex:1 1 auto;min-height:0;overflow-y:auto;overflow-x:hidden;padding:15px 16px;display:flex;flex-direction:column;gap:14px;background:var(--zt-surf0);background-image:var(--zt-tex);overscroll-behavior:contain;scrollbar-width:thin;scrollbar-color:var(--zt-edge) transparent');
    add('.zt-tianshu-mod', 'border-radius:var(--zt-radius-lg);border:1px solid var(--zt-edge);background:linear-gradient(180deg,var(--zt-surf2),var(--zt-surf1));padding:13px 15px;box-shadow:var(--zt-shadow-md),inset 0 1px 0 var(--zt-bevel);display:flex;flex-direction:column;gap:11px');
    add('.zt-tablet-matrix', 'display:grid;grid-template-columns:repeat(6,minmax(0,1fr));gap:6px');
    add('.zt-tablet-slot', 'min-height:46px;padding:4px 7px;margin:0;border-radius:var(--zt-radius-md);font:inherit;display:flex;flex-direction:column;align-items:stretch;justify-content:space-between;gap:2px;color:var(--zt-ink2);background:var(--zt-surf-inset);border:1px solid var(--zt-edge);cursor:pointer;text-align:left;transition:border-color .15s ease,transform .15s ease,box-shadow .15s ease');
    add('.zt-tablet-slot:hover', 'border-color:var(--zt-edge-hi);transform:translateY(-1px)');
    add('.zt-tablet-slot.zt-full', 'color:var(--zt-ink);background:linear-gradient(180deg,rgba(200,155,64,.16),var(--zt-surf2));border-color:var(--zt-edge-hi);box-shadow:inset 0 1px 0 var(--zt-bevel),var(--zt-shadow-sm)');
    add('.zt-tablet-slot.zt-sel', 'border-color:var(--zt-gold);box-shadow:0 0 0 1px var(--zt-gold),0 0 14px var(--zt-gold-soft);transform:translateY(-1px)');
    add('.zt-tablet-top', 'display:flex;align-items:center;justify-content:space-between;gap:4px');
    add('.zt-tablet-no', 'font-size:.8em;font-weight:700;font-variant-numeric:tabular-nums;color:var(--zt-gold)');
    add('.zt-tablet-slot:not(.zt-full) .zt-tablet-no', 'color:var(--zt-ink2)');
    add('.zt-tablet-era', 'font-size:.72em;padding:0 4px;border-radius:3px;background:var(--zt-gold-soft);color:var(--zt-gold);border:1px solid var(--zt-edge-hi);white-space:nowrap');
    add('.zt-tablet-slot:not(.zt-full) .zt-tablet-era', 'background:transparent;border-color:transparent;color:var(--zt-ink2);opacity:.65');
    add('.zt-tablet-name', 'font-size:.8em;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;color:var(--zt-ink)');
    add('.zt-tablet-slot:not(.zt-full) .zt-tablet-name', 'color:var(--zt-ink2);opacity:.55');
    add('.zt-inscription-desk', 'padding:11px 13px;border-radius:var(--zt-radius-md);background:var(--zt-surf-inset);border:1px solid var(--zt-edge-hi);box-shadow:inset 0 1px 4px rgba(0,0,0,.28);display:flex;flex-direction:column;gap:9px');
    add('.zt-inscription-head', 'display:flex;flex-wrap:wrap;align-items:center;justify-content:space-between;gap:6px;padding-bottom:6px;border-bottom:1px solid var(--zt-edge)');
    add('.zt-inscription-grid', 'display:grid;grid-template-columns:repeat(auto-fit,minmax(min(155px,100%),1fr));gap:6px 12px;font-size:.88em');
    add('.zt-inscription-cell', 'display:flex;flex-direction:column;gap:1px;min-width:0');
    add('.zt-inscription-cell span', 'font-size:.78em;color:var(--zt-ink2)');
    add('.zt-inscription-cell b', 'color:var(--zt-ink);overflow-wrap:anywhere');
    add('.zt-btn--cinnabar-warn', 'border-color:#E0523A!important;color:#FFE7E0!important;background:linear-gradient(180deg,rgba(208,64,42,.82),rgba(148,38,22,.85))!important;box-shadow:0 0 0 2px rgba(224,82,58,.32),0 4px 12px rgba(180,42,24,.45)!important;font-weight:700');
    // 6款圣物铭牌卡 + 分段切换槽
    add('.zt-relic-skins', 'display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:9px');
    add('.zt-relic-skin', 'position:relative;display:flex;flex-direction:column;gap:6px;padding:10px 11px;margin:0;border-radius:var(--zt-radius-md);font:inherit;text-align:left;border:1px solid var(--zt-edge);cursor:pointer;box-shadow:var(--zt-shadow-sm),inset 0 1px 0 rgba(255,255,255,.14);transition:border-color .16s ease,transform .16s ease,box-shadow .16s ease');
    add('.zt-relic-skin:hover', 'transform:translateY(-1px);border-color:var(--zt-gold)');
    add('.zt-relic-skin.zt-sel', 'border-color:var(--zt-gold);box-shadow:0 0 0 1px var(--zt-gold),0 6px 18px rgba(0,0,0,.38),inset 0 1px 0 rgba(255,244,214,.28)');
    add('.zt-relic-skin-top', 'display:flex;align-items:center;gap:8px;min-width:0');
    add('.zt-relic-emblem', 'flex:none;width:28px;height:28px;border-radius:6px;display:grid;place-items:center;border:1px solid rgba(255,255,255,.16)');
    add('.zt-relic-emblem svg', 'width:18px;height:18px;display:block');
    add('.zt-relic-skin-name', 'font-weight:700;font-size:.98em;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap');
    add('.zt-relic-skin-src', 'font-size:.78em;opacity:.82;line-height:1.35');
    add('.zt-relic-beads', 'display:flex;align-items:center;justify-content:space-between;gap:6px;margin-top:auto;padding-top:4px');
    add('.zt-bead-pair', 'display:inline-flex;align-items:center;gap:5px');
    add('.zt-bead', 'width:12px;height:12px;border-radius:50%;border:1px solid rgba(255,255,255,.3);box-shadow:inset -2px -2px 4px rgba(0,0,0,.45),inset 2px 2px 3px rgba(255,255,255,.28)');
    add('.zt-seg-grid', 'display:grid;grid-template-columns:repeat(auto-fit,minmax(min(220px,100%),1fr));gap:10px;align-items:center');
    add('.zt-seg-row', 'display:flex;flex-direction:column;gap:5px');
    add('.zt-seg-label', 'font-size:.82em;color:var(--zt-ink2)');
    add('.zt-seg', 'display:inline-flex;flex-wrap:wrap;gap:2px;padding:3px;border-radius:var(--zt-radius-md);background:var(--zt-surf-inset);border:1px solid var(--zt-edge);align-self:flex-start');
    add('.zt-seg-btn', 'min-height:28px;padding:3px 10px;margin:0;border:0;border-radius:4px;font:inherit;font-size:.86em;color:var(--zt-ink2);background:transparent;cursor:pointer;transition:background-color .15s ease,color .15s ease');
    add('.zt-seg-btn:hover', 'color:var(--zt-ink)');
    add('.zt-seg-btn.zt-on', 'background:linear-gradient(180deg,var(--zt-gold-soft),var(--zt-surf3));color:var(--zt-gold);font-weight:700;box-shadow:inset 0 1px 0 var(--zt-bevel),0 1px 4px rgba(0,0,0,.3)');
    add('.zt-tianshu-tools', 'display:grid;grid-template-columns:minmax(0,1fr) minmax(0,1fr);gap:10px');
    add('.zt-tool-well', 'padding:10px 12px;border-radius:var(--zt-radius-md);background:var(--zt-surf-inset);border:1px solid var(--zt-edge);display:flex;flex-direction:column;gap:8px;justify-content:space-between');
    out.push('@media (max-width:640px){.zt-sb .zt-tianshu-wrap{align-items:flex-end;padding:8px 0 116px}.zt-sb .zt-tianshu-modal{width:100vw;max-height:100%;border-radius:14px 14px 0 0}.zt-sb .zt-tianshu-body{padding:12px}.zt-sb .zt-tablet-matrix{grid-template-columns:repeat(5,minmax(0,1fr));gap:5px}.zt-sb .zt-tablet-slot{min-height:46px;padding:4px 5px}.zt-sb .zt-relic-skins{grid-template-columns:repeat(2,minmax(0,1fr));gap:7px}.zt-sb .zt-tianshu-tools{grid-template-columns:minmax(0,1fr)}}');
    // 卷伍：浑天星海与堪舆侧栏
    add('.zt-map-books','display:flex;align-items:center;gap:12px;border-bottom:1px solid var(--zt-edge);flex:none;padding-bottom:2px');
    add('.zt-map-books .zt-btn','border:0;border-bottom:2px solid transparent;border-radius:0;box-shadow:none;background:transparent;padding:4px 6px;min-height:36px;color:var(--zt-ink2);font:inherit');
    add('.zt-map-books .zt-btn[aria-pressed="true"]','color:var(--zt-gold);font-weight:700;border-bottom-color:var(--zt-gold)');
    add('.zt-volume-sites','display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:8px;margin:8px 0 12px');
    add('.zt-volume-site','display:block;text-align:start;border:1px solid var(--zt-edge);border-radius:var(--zt-radius-md);padding:5px;background:var(--zt-surf2);color:var(--zt-ink);min-width:0;cursor:pointer;font:inherit;box-shadow:var(--zt-shadow-sm);transition:border-color .15s ease');
    add('.zt-volume-site:hover','border-color:var(--zt-gold)');
    add('.zt-volume-site img','display:block;width:100%;aspect-ratio:1.75;object-fit:cover;border-radius:4px;background:var(--zt-bg3);margin-bottom:5px');
    add('.zt-volume-site span','display:block;font-size:.88em;line-height:1.4;overflow-wrap:anywhere');
    add('.zt-volume-site:focus-visible','outline:2px solid var(--zt-gold);outline-offset:2px');
    add('.zt-narrow .zt-map[data-level="1"]:not([data-era="E6"])','height:auto;min-height:185px;max-height:none;aspect-ratio:1.8');
    add('.zt-body--atlas', 'overflow:hidden;display:flex;flex-direction:column');
    add('.zt-narrow .zt-body--atlas', 'overflow-y:auto;display:block');
    add('.zt-atlas', 'flex:1 1 auto;min-height:0;display:grid;grid-template-columns:minmax(0,1fr) 280px;gap:14px');
    add('.zt-narrow .zt-atlas', 'display:block');
    add('.zt-map-folio', 'display:flex;flex-direction:column;min-width:0;min-height:0');
    add('.zt-map-head', 'display:flex;align-items:center;justify-content:space-between;gap:8px;margin:0 0 8px;border-bottom:1px solid var(--zt-edge);padding:0 2px 6px');
    add('.zt-map-head h3', 'flex:none;margin:0;font-size:1.35em;line-height:1.4;letter-spacing:.12em;color:var(--zt-ink)');
    add('.zt-map-head .zt-map-tip', 'min-width:0;margin-inline-start:auto;overflow-wrap:anywhere');
    add('.zt-map-head .zt-map-lines-toggle', 'flex:none;min-height:36px;padding:4px 10px;background:var(--zt-surf2);color:var(--zt-ink);border:1px solid var(--zt-edge);border-radius:var(--zt-radius-sm)');
    add('.zt-narrow .zt-map-lines-toggle', 'min-height:44px');
    add('.zt-map-lines-toggle[aria-pressed="true"]', 'color:var(--zt-gold);border-color:var(--zt-gold)');
    add('.zt-map-lines-toggle[hidden]', 'display:none');
    add('.zt-map', 'position:relative;flex:1 1 0;min-height:160px;background:var(--zt-bg);overflow:hidden;touch-action:none;user-select:none;-webkit-user-select:none;border-radius:var(--zt-radius-lg);border:1px solid var(--zt-edge-hi);box-shadow:inset 0 0 24px rgba(0,0,0,.45),var(--zt-shadow-md)');
    add('.zt-narrow .zt-map', 'flex:none;height:39vh;height:39dvh;min-height:248px;max-height:360px');
    add('.zt-narrow .zt-map[data-local-plan="true"]', 'height:auto;min-height:0;max-height:none;aspect-ratio:var(--zt-local-ratio,1440 / 847)');
    add('.zt-map canvas', 'position:absolute;left:0;top:0;width:100%;height:100%;display:block;cursor:grab');
    add('.zt-map.zt-dragging canvas', 'cursor:grabbing');
    add('.zt-map-bar', 'display:flex;flex-wrap:wrap;align-items:center;gap:4px;margin-block:8px 3px');
    add('.zt-map-bar .zt-btn', 'padding:4px 9px;min-height:32px;background:transparent;color:var(--zt-ink);border:0;border-bottom:2px solid transparent;border-radius:0;box-shadow:none');
    add('.zt-map-bar .zt-btn[aria-pressed="true"]', 'color:var(--zt-gold);border-bottom-color:var(--zt-gold);font-weight:700;background:var(--zt-surf2);border-radius:var(--zt-radius-sm)');
    add('.zt-map-bar .zt-zoom-start', 'margin-inline-start:auto');
    add('.zt-map-tip', 'font-size:.86em;color:var(--zt-ink2);text-align:right');
    add('.zt-narrow .zt-map-folio', 'margin-bottom:12px');
    add('.zt-reticle', 'position:absolute;left:0;top:0;width:68px;height:68px;pointer-events:none;z-index:1;display:none');
    add('.zt-reticle.zt-on', 'display:block');
    add('.zt-ret-spin', 'transform-origin:0 0');
    add('.zt-ret-oct', 'fill:none;stroke:var(--zt-gold);stroke-width:1.1');
    add('.zt-ret-gua', 'stroke:var(--zt-ink);stroke-width:1.3');
    add('.zt-ret-cross', 'stroke:var(--zt-gold);stroke-width:.8');
    add('.zt-scan', 'min-width:0;min-height:0;overflow-y:auto;overflow-x:hidden;border-radius:var(--zt-radius-lg);border:1px solid var(--zt-edge);background:var(--zt-surf1);padding:12px;scrollbar-width:thin;scrollbar-color:var(--zt-edge) transparent;box-shadow:var(--zt-shadow-sm)');
    add('.zt-narrow .zt-scan', 'overflow:visible;padding:10px');
    add('.zt-scan-id', 'font-size:.85em;color:var(--zt-ink2)');
    add('.zt-scan h4', 'margin:10px 0 3px;font-size:1.28em;font-weight:700;color:var(--zt-ink)');
    add('.zt-atlas-scene', 'display:block;width:100%;aspect-ratio:2.7/1;object-fit:cover;margin-top:8px;border-radius:var(--zt-radius-sm);border:1px solid var(--zt-edge)');
    add('.zt-atlas-scene[data-atlas-art^="place-"]', 'aspect-ratio:3/2;object-fit:contain');
    add('.zt-atlas-scene[data-atlas-art^="plan-"]', 'aspect-ratio:auto;height:auto');
    add('.zt-atlas-planet-portrait', 'position:relative;overflow:hidden;float:right;width:62px;aspect-ratio:1;border-radius:50%;margin:5px 0 5px 8px;background:#101a1c;border:1px solid var(--zt-edge-hi)');
    add('.zt-atlas-planet-portrait img', 'position:absolute;display:block;width:250%;height:250%;max-width:none;object-fit:fill');
    add('.zt-leg', 'padding:6px 9px;border-radius:var(--zt-radius-sm);border:1px solid var(--zt-edge);background:var(--zt-surf2);margin:5px 0;font-size:.9em');
    // 动效三档
    out.push('@keyframes zt-rift-pulse{0%,100%{opacity:.55;transform:scaleY(1)}50%{opacity:1;transform:scaleY(1.9)}}');
    out.push('@keyframes zt-rift-flow{from{background-position:0 0}to{background-position:200% 0}}');
    out.push('@keyframes zt-ret-lock{from{transform:rotate(-150deg) scale(1.7);opacity:.15}to{transform:rotate(0) scale(1);opacity:1}}');
    add('&[data-zt-motion="full"] .zt-rift-band[data-lv="1"]', 'animation:zt-rift-flow 6s linear infinite');
    add('&[data-zt-motion="full"] .zt-rift-band[data-lv="3"],&[data-zt-motion="full"] .zt-rift-band[data-lv="4"],&[data-zt-motion="full"] .zt-ring[data-lv="3"],&[data-zt-motion="full"] .zt-ring[data-lv="4"]', 'animation:zt-rift-pulse 2.4s ease-in-out infinite');
    add('&[data-zt-motion="reduced"] .zt-rift-band[data-lv="3"],&[data-zt-motion="reduced"] .zt-rift-band[data-lv="4"]', 'animation:zt-rift-pulse 5s ease-in-out infinite');
    add('&[data-zt-motion="full"] .zt-reticle.zt-lock .zt-ret-spin,&[data-zt-motion="reduced"] .zt-reticle.zt-lock .zt-ret-spin', 'animation:zt-ret-lock 1.1s cubic-bezier(.2,.7,.2,1) 1');
    add('&[data-zt-motion="off"] *', 'transition:none!important;animation:none!important');
    out.push('@media (prefers-reduced-motion:reduce){' + R + ' *{transition:none!important;animation:none!important}}');
    // 常驻青铜横梁（.zt-identity-bar）精铸分层布局
    add('&.zt-dock', 'container:zt-identity / inline-size');
    add('.zt-identity-bar', 'position:relative;isolation:isolate;display:grid;grid-template-columns:minmax(150px,1.08fr) minmax(115px,1.45fr) auto auto auto;align-items:center;gap:clamp(8px,1.2vw,16px);height:60px;padding:0 14px 0 10px;background:linear-gradient(180deg,var(--zt-surf2) 0%,var(--zt-surf1) 100%);color:var(--zt-ink)');
    add('.zt-identity-bar .zt-left', 'display:flex;align-items:center;gap:9px;max-width:none;min-width:0;height:100%');
    add('.zt-player-portrait', 'position:relative;display:block;flex:none;width:48px;height:48px;padding:0;border:0;box-shadow:none;margin:0;background:none;color:inherit;cursor:pointer');
    add('.zt-player-medallion', 'position:relative;display:block;width:46px;height:46px;margin:auto;border-radius:50%;box-shadow:0 2px 8px rgba(0,0,0,.45)');
    add('.zt-player-photo', 'display:block;position:absolute;inset:3px;overflow:hidden;border-radius:50%;background:var(--zt-bg);border:1px solid var(--zt-edge-hi)');
    add('.zt-player-photo img', 'display:block;width:100%;height:100%;object-fit:cover;object-position:center;border:0;max-width:none;max-height:none');
    add('.zt-photo-rings', 'position:absolute;inset:0;width:46px;height:46px;fill:none;pointer-events:none');
    add('.zt-photo-edge', 'stroke:var(--zt-edge);stroke-width:1.2');
    add('.zt-vital-arc', 'fill:none;stroke-linecap:round;stroke-width:2.3');
    add('.zt-vital-power', 'stroke:var(--zt-sea,var(--zt-pri))');
    add('.zt-vital-years', 'stroke:var(--zt-gold)');
    add('.zt-player-body', 'min-width:0;flex:0 1 auto;height:48px;padding:0;margin:0;background:none;border:0;box-shadow:none;align-items:flex-start;text-align:left;font:inherit;color:inherit;cursor:pointer');
    add('.zt-player-body .zt-name', 'display:block;width:100%;max-width:100%;font-size:1.16em;letter-spacing:.04em;line-height:1.3;color:var(--zt-ink)');
    add('.zt-player-body .zt-realm', 'max-width:100%;font-size:.88em;line-height:1.4;color:var(--zt-ink2)');
    add('.zt-vitals', 'margin-inline-start:6px;display:grid;gap:2px;min-width:0;font-size:.77em;color:var(--zt-ink2);font-variant-numeric:tabular-nums;padding-inline-start:8px;border-inline-start:1px solid var(--zt-edge)');
    add('.zt-vitals span', 'white-space:nowrap');
    add('.zt-identity-bar .zt-mid', 'height:38px;padding:0 12px;border:0;border-inline-start:1px solid var(--zt-edge);border-inline-end:1px solid var(--zt-edge);align-items:flex-start;gap:2px');
    add('.zt-identity-bar .zt-loc', 'display:block;min-width:0;max-width:100%;font:inherit;font-size:1em;font-weight:600;line-height:1.35;color:var(--zt-ink);border-bottom:0;text-decoration:none;text-overflow:ellipsis;cursor:pointer');
    add('.zt-identity-bar .zt-loc:hover', 'color:var(--zt-gold);text-decoration:underline;text-underline-offset:3px');
    add('.zt-when', 'display:flex;align-items:center;min-width:0;max-width:100%;gap:8px;line-height:1.35');
    add('.zt-when .zt-mid-l1', 'flex:none;padding:1px 6px;border-radius:3px;background:var(--zt-gold-soft);border:1px solid var(--zt-edge-hi);color:var(--zt-gold);font-size:.75em;font-weight:600;letter-spacing:.04em');
    add('.zt-when .zt-act', 'min-width:0;max-width:100%;font-size:.8em;color:var(--zt-ink2);white-space:nowrap;text-overflow:ellipsis;overflow:hidden');
    add('.zt-npcs:not(:empty)::before', 'content:"在场";font-size:.76em;color:var(--zt-ink2);margin-right:7px;white-space:nowrap');
    add('.zt-identity-bar .zt-ava', 'width:25px;height:25px;border:1.5px solid var(--zt-gold);margin-left:-4px');
    add('.zt-hazards', 'display:grid;justify-items:end;align-content:center;gap:2px;max-width:128px;min-width:0');
    add('.zt-hazards .zt-mark', 'height:auto;min-height:18px;max-width:100%;margin:0;padding:1px 6px;border-radius:3px;font-family:inherit;font-size:.82em;font-weight:700;text-align:right;line-height:1.3;white-space:nowrap;overflow:hidden;text-overflow:ellipsis');
    add('.zt-hazards .zt-rift-fog', 'position:static;transform:none;z-index:auto;width:auto;max-width:100%;height:auto;padding:0;border:0;background:none;backdrop-filter:none;color:var(--zt-ink2);font:inherit;font-size:.75em;line-height:1.3;overflow:hidden;text-overflow:ellipsis');
    add('.zt-two-alerts .zt-rift-fog', 'display:none');
    add('.zt-actions', 'display:flex;align-items:center;gap:5px;min-width:0');
    add('.zt-actions .zt-ibtn', 'padding:0 8px;min-width:34px;height:34px;font-size:.9em');
    add('.zt-actions .zt-ibtn--pri', 'padding:0 12px;min-width:48px');
    add('.zt-actions .zt-ibtn--tianshu', 'border-color:var(--zt-edge-hi);color:var(--zt-gold)');
    add('.zt-head-tianshu', 'border-color:var(--zt-edge-hi);color:var(--zt-gold)');
    add('.zt-identity-bar .zt-rift-band', 'inset-inline:16px');
    add('&[data-zt-skin="baiyi"] .zt-hazards .zt-mark--gaze[data-lv="2"],&[data-zt-skin="zhuofeng"] .zt-hazards .zt-mark--gaze[data-lv="2"]', 'color:#765023');
    add('.zt-panel-id', 'max-width:16%;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;font-size:1em;font-weight:700;letter-spacing:.06em;padding:0 12px 9px 2px;border-inline-end:1px solid var(--zt-edge);color:var(--zt-gold)');
    add('.zt-narrow .zt-panel-id', 'display:none');
    add('.zt-body-vital-summary', 'display:flex;flex-wrap:wrap;gap:6px 12px;padding:8px 0 2px;font-size:.88em;font-variant-numeric:tabular-nums;color:var(--zt-ink2)');
    add('.zt-body-vital-summary span', 'padding:2px 8px;border-radius:var(--zt-radius-sm);background:var(--zt-surf-inset);border:1px solid var(--zt-edge)');
    // 卷陆 · 命数天机（旗舰视觉高光：昆仑浑天横幅 + 16:9 核心意象大画 + 琥珀鎏金三通道诏匣 + 矿石玉牌命盘 + 暗石逆光法器祭坛）
    add('.zt-body--destiny', 'display:flex;flex-direction:column;gap:14px');
    add('.zt-destiny-hero', 'position:relative;flex:none;isolation:isolate;margin:0;border-radius:10px;border:1px solid var(--zt-edge-hi);background:#080B0D;aspect-ratio:3.1/1;min-height:166px;max-height:240px;overflow:hidden;box-shadow:var(--zt-shadow-lg)');
    add('.zt-destiny-hero img', 'display:block;width:100%;height:100%;object-fit:cover;object-position:center 38%');
    add('.zt-destiny-hero::after', 'content:"";position:absolute;inset:0;pointer-events:none;background:linear-gradient(90deg,rgba(7,10,12,.92) 0%,rgba(7,10,12,.68) 46%,rgba(7,10,12,.18) 100%),linear-gradient(to top,rgba(7,10,12,.88),transparent 55%)');
    add('.zt-destiny-hero-inner', 'position:absolute;inset:0;z-index:1;display:flex;flex-direction:column;justify-content:flex-end;gap:9px;padding:clamp(12px,2.2vw,22px);color:#f2ead8');
    add('.zt-destiny-hero-box', 'display:flex;flex-direction:column;gap:8px;max-width:min(760px,100%);padding:11px 14px;border-radius:var(--zt-radius-lg);background:rgba(10,14,17,.68);border:1px solid rgba(212,162,76,.32);backdrop-filter:blur(8px);-webkit-backdrop-filter:blur(8px);box-shadow:0 8px 24px rgba(0,0,0,.45),inset 0 1px 0 rgba(255,244,214,.14)');
    add('.zt-destiny-hero-box .zt-btn--pri', 'background:linear-gradient(180deg,rgba(212,168,84,.28),rgba(138,98,32,.26));color:#FAF0D8;border-color:rgba(218,176,94,.62);box-shadow:inset 0 1px 0 rgba(255,244,214,.25),0 2px 8px rgba(0,0,0,.4)');
    add('.zt-destiny-hero-box .zt-btn--pri:hover', 'background:linear-gradient(180deg,rgba(212,168,84,.42),rgba(154,112,38,.36));color:#FFF8E7;border-color:#E8C478');
    add('.zt-destiny-hero-box .zt-chip', 'background:rgba(18,22,26,.72);color:#E5D9BD;border-color:rgba(212,162,76,.36)');
    add('.zt-destiny-hero-box .zt-chip--gold', 'background:rgba(204,158,68,.24);color:#F7DF9E;border-color:rgba(218,176,94,.62)');
    add('.zt-destiny-hero-box .zt-chip--pri', 'background:rgba(74,155,142,.24);color:#B8E7DF;border-color:rgba(92,188,172,.52)');
    add('.zt-destiny-hero-box .zt-chip--sec', 'background:rgba(190,136,80,.22);color:#F1D1A8;border-color:rgba(208,154,96,.52)');
    add('.zt-destiny-hero-top', 'display:flex;flex-wrap:wrap;align-items:center;justify-content:space-between;gap:10px');
    add('.zt-destiny-hero-title', 'margin:0;font:inherit;font-size:clamp(1.38em,2.2vw,1.92em);font-weight:700;letter-spacing:.08em;color:#FAF2E1;text-shadow:0 1px 6px rgba(0,0,0,.75)');
    add('.zt-destiny-hero-sub', 'font-size:.88em;color:#D6C7A3;line-height:1.45;margin-top:2px');
    add('.zt-destiny-overview', 'display:grid;grid-template-columns:repeat(auto-fit,minmax(min(300px,100%),1fr));gap:12px;align-items:stretch');
    add('.zt-core-card-mini', 'display:flex;flex-direction:column;border-radius:var(--zt-radius-lg);border:1px solid var(--zt-edge-hi);background:var(--zt-surf2);overflow:hidden;box-shadow:var(--zt-shadow-md),inset 0 1px 0 var(--zt-bevel)');
    add('.zt-core-card-media', 'position:relative;width:100%;aspect-ratio:16/9;max-height:185px;background:#080B0D;overflow:hidden');
    add('.zt-core-card-media img', 'display:block;width:100%;height:100%;object-fit:cover');
    add('.zt-core-card-media::after', 'content:"";position:absolute;inset:0;pointer-events:none;background:linear-gradient(to top,rgba(8,12,14,.92) 0%,rgba(8,12,14,.28) 48%,transparent 100%)');
    add('.zt-core-card-caption', 'position:absolute;left:12px;right:12px;bottom:10px;z-index:1;display:flex;align-items:center;justify-content:space-between;gap:8px');
    add('.zt-core-card-caption h4', 'margin:0;font:inherit;font-size:1.16em;font-weight:700;color:#FAF2E1;text-shadow:0 1px 4px rgba(0,0,0,.85)');
    add('.zt-core-card-body', 'padding:10px 13px 12px;display:flex;flex-direction:column;gap:5px');
    add('.zt-dial-strip', 'display:grid;grid-template-columns:repeat(auto-fit,minmax(min(175px,100%),1fr));gap:8px');
    add('.zt-dial-badge', 'border-radius:var(--zt-radius-md);border:1px solid var(--zt-edge);background:var(--zt-surf2);padding:8px 11px;display:flex;flex-direction:column;gap:3px;box-shadow:var(--zt-shadow-sm),inset 0 1px 0 var(--zt-bevel)');
    add('.zt-dial-badge span', 'font-size:.8em;color:var(--zt-ink2)');
    add('.zt-dial-badge b', 'font-size:.98em;color:var(--zt-gold)');
    add('.zt-destiny-drawer', 'border-radius:var(--zt-radius-lg);border:1px solid var(--zt-gold);background:var(--zt-surf1);padding:14px 16px;box-shadow:var(--zt-shadow-lg),inset 0 1px 0 var(--zt-bevel);display:flex;flex-direction:column;gap:12px');
    add('.zt-drawer-section-t', 'margin:0 0 6px;font:inherit;font-size:1em;font-weight:700;color:var(--zt-gold);border-bottom:1px solid var(--zt-edge);padding-bottom:5px');
    add('.zt-core-pick-grid', 'display:grid;grid-template-columns:repeat(auto-fill,minmax(min(188px,100%),1fr));gap:8px');
    add('.zt-core-pick', 'display:flex;flex-direction:column;gap:6px;padding:7px;border-radius:var(--zt-radius-md);border:1px solid var(--zt-edge);background:var(--zt-surf2);color:var(--zt-ink);font:inherit;text-align:left;cursor:pointer;margin:0;box-shadow:var(--zt-shadow-sm)');
    add('.zt-core-pick img', 'display:block;width:100%;aspect-ratio:16/9;object-fit:cover;border-radius:4px;background:#090b0e');
    add('.zt-core-pick.zt-sel', 'border-color:var(--zt-gold);box-shadow:0 0 0 1px var(--zt-gold-soft),var(--zt-shadow-sm);background:var(--zt-surf3)');
    add('.zt-core-pick.zt-sub', 'border-color:var(--zt-pri);box-shadow:0 0 0 1px var(--zt-pri-soft)');
    add('.zt-gf-pick-grid', 'display:grid;grid-template-columns:repeat(auto-fill,minmax(min(205px,100%),1fr));gap:8px');
    add('.zt-gf-pick', 'display:grid;grid-template-columns:42px minmax(0,1fr);gap:8px;align-items:center;padding:6px 8px;border-radius:var(--zt-radius-md);border:1px solid var(--zt-edge);background:var(--zt-surf2);color:var(--zt-ink);font:inherit;text-align:left;cursor:pointer;margin:0;box-shadow:var(--zt-shadow-sm)');
    add('.zt-gf-pick img', 'display:block;width:42px;height:42px;object-fit:cover;border-radius:4px;border:1px solid var(--zt-edge-hi);background:#090b0e');
    add('.zt-gf-pick.zt-on', 'border-color:var(--zt-gold);background:var(--zt-surf3);box-shadow:0 0 0 1px var(--zt-gold-soft)');
    add('.zt-reconcile-bar', 'border-radius:10px;border:1px solid var(--zt-gold);background:linear-gradient(180deg,var(--zt-gold-soft) 0%,var(--zt-surf1) 52%);padding:13px 15px;box-shadow:var(--zt-shadow-md),inset 0 1px 0 rgba(255,235,180,.22);display:flex;flex-direction:column;gap:10px');
    add('.zt-reconcile-grid', 'display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:10px;align-items:stretch');
    add('.zt-reconcile-col', 'border-radius:var(--zt-radius-md);border:1px solid var(--zt-edge);background:var(--zt-surf2);padding:10px 11px;display:flex;flex-direction:column;gap:8px;min-width:0;box-shadow:var(--zt-shadow-sm),inset 0 1px 0 var(--zt-bevel)');
    add('.zt-reconcile-head', 'display:flex;align-items:center;justify-content:space-between;gap:6px;border-bottom:1px solid var(--zt-edge);padding-bottom:6px');
    add('.zt-reconcile-head b', 'color:var(--zt-gold);font-size:.96em');
    add('.zt-reconcile-list', 'flex:1 1 auto;display:flex;flex-direction:column;gap:6px;max-height:185px;overflow-y:auto;scrollbar-width:thin;scrollbar-color:var(--zt-edge) transparent');
    add('.zt-reconcile-item', 'border-radius:4px;padding:6px 8px;background:var(--zt-surf-inset);border:1px solid var(--zt-edge);font-size:.87em;display:flex;flex-direction:column;gap:3px');
    add('.zt-destiny-cols', 'display:grid;grid-template-columns:minmax(0,0.96fr) minmax(0,1.26fr);gap:14px;align-items:start');
    add('.zt-mingpan-head', 'display:flex;align-items:center;gap:13px;padding:10px 12px;border-radius:var(--zt-radius-lg);background:var(--zt-surf2);border:1px solid var(--zt-edge);margin-bottom:10px;box-shadow:var(--zt-shadow-sm)');
    add('.zt-astrolabe-frame', 'position:relative;flex:none;width:128px;height:128px;padding:5px;border-radius:50%;border:2px solid var(--zt-gold);background:radial-gradient(circle,rgba(200,155,64,.22),#07090B 72%);box-shadow:0 6px 18px rgba(0,0,0,.55),inset 0 0 10px rgba(200,155,64,.22);overflow:hidden');
    add('.zt-astrolabe-frame img', 'display:block;width:100%;height:100%;object-fit:cover;border-radius:50%');
    add('&[data-zt-motion="full"] .zt-astrolabe-frame img', 'animation:zt-astrolabe-spin 72s linear infinite');
    add('.zt-astrolabe-badge', 'position:absolute;left:50%;bottom:6px;transform:translateX(-50%);white-space:nowrap;background:rgba(7,9,12,.9);border:1px solid rgba(200,155,64,.65);border-radius:999px;padding:2px 8px;font-size:.73em;text-align:center;color:#F3DFAD;box-shadow:0 2px 6px rgba(0,0,0,.6)');
    add('.zt-mingpan-slots', 'display:flex;flex-direction:column;gap:8px');
    add('.zt-trait-card', 'position:relative;overflow:hidden;display:grid;grid-template-columns:48px minmax(0,1fr);gap:11px;align-items:start;padding:10px 12px;border-radius:var(--zt-radius-md);border:1px solid var(--zt-edge);background:var(--zt-surf2);cursor:pointer;text-align:left;width:100%;font:inherit;color:inherit;margin:0;box-shadow:var(--zt-shadow-sm),inset 0 1px 0 var(--zt-bevel);transition:border-color .16s ease,transform .16s ease');
    add('.zt-trait-card::before', 'content:"";position:absolute;inset:0;z-index:0;background-image:var(--zt-tier-art);background-size:cover;background-position:center;opacity:.26;pointer-events:none');
    add('&[data-zt-skin="zhuofeng"] .zt-trait-card::before,&[data-zt-skin="baiyi"] .zt-trait-card::before', 'opacity:.16');
    add('.zt-trait-card::after', 'content:"";position:absolute;inset:0;z-index:0;background:linear-gradient(100deg,var(--zt-surf1) 24%,rgba(0,0,0,0) 100%);opacity:.82;pointer-events:none');
    add('&[data-zt-skin="zhuofeng"] .zt-trait-card::after,&[data-zt-skin="baiyi"] .zt-trait-card::after', 'background:linear-gradient(100deg,var(--zt-surf2) 34%,rgba(255,255,255,.35) 100%)');
    add('.zt-trait-card > *', 'position:relative;z-index:1');
    add('.zt-trait-card:hover', 'border-color:var(--zt-edge-hi);transform:translateY(-1px)');
    add('.zt-trait-card.zt-sel', 'border-color:var(--zt-gold);box-shadow:0 0 0 1px var(--zt-gold-soft),var(--zt-shadow-md),inset 0 1px 0 var(--zt-bevel)');
    add('.zt-trait-card[data-doom="true"]', 'border-color:rgba(200,85,58,.55)');
    add('.zt-trait-plaque', 'position:relative;width:48px;height:48px;border-radius:6px;border:1px solid var(--zt-gold);overflow:hidden;background:#090b0e;box-shadow:0 3px 10px rgba(0,0,0,.45),inset 0 1px 0 rgba(255,255,255,.28)');
    add('.zt-trait-plaque img', 'display:block;width:100%;height:100%;object-fit:cover');
    add('.zt-trait-plaque span', 'position:absolute;inset:0;display:grid;place-items:center;font-weight:700;font-size:1.12em;background:radial-gradient(circle,rgba(8,10,12,.58),rgba(8,10,12,.22));color:#FAF0D8;text-shadow:0 1px 4px #000');
    add('.zt-progress-track', 'height:8px;border-radius:999px;background:var(--zt-surf-inset);border:1px solid var(--zt-edge);overflow:hidden;margin:4px 0');
    add('.zt-progress-fill', 'height:100%;border-radius:999px;background:linear-gradient(90deg,#8F6422,#E6BE68)');
    add('.zt-doom-scale', 'display:flex;align-items:center;gap:6px;margin-top:4px;padding:4px 8px;border-radius:4px;background:var(--zt-warn-soft);border:1px solid rgba(200,85,58,.45);color:var(--zt-warn);font-size:.82em');
    add('.zt-gf-filter-row', 'display:flex;flex-wrap:wrap;gap:5px;margin-bottom:8px');
    add('.zt-gf-tabs', 'display:grid;grid-template-columns:repeat(auto-fill,minmax(min(168px,100%),1fr));gap:7px;margin-bottom:10px');
    add('.zt-gf-tab', 'display:grid;grid-template-columns:40px minmax(0,1fr);gap:8px;align-items:center;padding:6px 8px;border-radius:var(--zt-radius-md);border:1px solid var(--zt-edge);background:var(--zt-surf2);color:var(--zt-ink);font:inherit;font-size:.88em;text-align:left;cursor:pointer;margin:0;min-height:52px;box-shadow:var(--zt-shadow-sm);transition:border-color .16s ease,transform .16s ease');
    add('.zt-gf-tab:hover', 'border-color:var(--zt-edge-hi);transform:translateY(-1px)');
    add('.zt-gf-tab img', 'display:block;width:40px;height:40px;object-fit:cover;border-radius:5px;border:1px solid var(--zt-edge-hi);background:#090b0e');
    add('.zt-gf-tab.zt-sel', 'border-color:var(--zt-gold);background:var(--zt-surf3);box-shadow:0 0 0 1px var(--zt-gold-soft),inset 0 1px 0 var(--zt-bevel)');
    add('.zt-gf-tab span', 'min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap');
    add('.zt-gf-stage', 'border-radius:var(--zt-radius-lg);border:1px solid var(--zt-edge-hi);background:var(--zt-surf2);padding:13px 14px;display:flex;flex-direction:column;gap:11px;box-shadow:var(--zt-shadow-md),inset 0 1px 0 var(--zt-bevel)');
    add('.zt-gf-stage-head', 'display:grid;grid-template-columns:108px minmax(0,1fr);gap:14px;align-items:center;padding-bottom:11px;border-bottom:1px solid var(--zt-edge)');
    add('.zt-gf-pedestal', 'position:relative;width:108px;height:108px;padding:4px;border-radius:var(--zt-radius-lg);border:1px solid var(--zt-gold);background:radial-gradient(circle at 50% 50%,rgba(200,155,64,.24),#07090B 76%);box-shadow:0 8px 22px rgba(0,0,0,.55),inset 0 1px 0 rgba(255,244,214,.25);overflow:hidden');
    add('.zt-gf-pedestal img', 'display:block;width:100%;height:100%;object-fit:cover;border-radius:5px');
    add('.zt-widget-box', 'border-radius:var(--zt-radius-md);border:1px solid var(--zt-edge);background:var(--zt-surf1);padding:12px 13px;display:flex;flex-direction:column;gap:10px;box-shadow:inset 0 1px 0 var(--zt-bevel)');
    add('.zt-widget-grid', 'display:grid;grid-template-columns:repeat(auto-fit,minmax(min(188px,100%),1fr));gap:8px');
    add('.zt-branch-card', 'border-radius:var(--zt-radius-md);border:1px solid var(--zt-edge);background:var(--zt-surf2);padding:10px 11px;display:flex;flex-direction:column;gap:7px;box-shadow:var(--zt-shadow-sm),inset 0 1px 0 var(--zt-bevel)');
    add('.zt-plot-grid', 'display:grid;grid-template-columns:repeat(auto-fit,minmax(min(142px,100%),1fr));gap:8px');
    add('.zt-plot-card', 'border-radius:var(--zt-radius-md);border:1px solid var(--zt-edge);background:var(--zt-surf2);padding:9px 10px;display:flex;flex-direction:column;gap:6px;box-shadow:var(--zt-shadow-sm)');
    add('.zt-comm-log', 'max-height:180px;overflow-y:auto;border-radius:var(--zt-radius-sm);border:1px solid var(--zt-edge);background:var(--zt-surf-inset);padding:8px 10px;display:flex;flex-direction:column;gap:5px;font-size:.88em;scrollbar-width:thin;scrollbar-color:var(--zt-edge) transparent');
    add('.zt-narrow .zt-destiny-hero', 'aspect-ratio:auto;min-height:175px;max-height:none');
    add('.zt-narrow .zt-destiny-hero > img', 'position:absolute;inset:0;width:100%;height:100%;z-index:0');
    add('.zt-narrow .zt-destiny-hero-inner', 'position:relative;z-index:1;padding:12px');
    add('.zt-narrow .zt-reconcile-grid', 'grid-template-columns:minmax(0,1fr)');
    add('.zt-narrow .zt-destiny-cols', 'grid-template-columns:minmax(0,1fr)');
    add('.zt-narrow .zt-astrolabe-frame', 'width:96px;height:96px');
    add('.zt-narrow .zt-gf-stage-head', 'grid-template-columns:76px minmax(0,1fr);gap:10px');
    add('.zt-narrow .zt-gf-pedestal', 'width:76px;height:76px');
    out.push('@keyframes zt-astrolabe-spin{from{transform:rotate(0deg)}to{transform:rotate(360deg)}}');
    out.push('@media (max-width:720px){.zt-sb .zt-reconcile-grid,.zt-sb .zt-destiny-cols{grid-template-columns:minmax(0,1fr)}}');
    out.push('@container zt-identity (max-width:850px){.zt-identity-bar .zt-vitals,.zt-identity-bar .zt-when .zt-act{display:none}.zt-identity-bar .zt-npcs:not(:empty)::before{display:none}}');
    out.push('@container zt-identity (max-width:700px){.zt-sb .zt-identity-bar{grid-template-columns:minmax(94px,1fr) minmax(70px,1.25fr) auto auto;gap:7px;padding-inline:7px}.zt-sb .zt-identity-bar .zt-npcs{display:none}.zt-identity-bar .zt-actions .zt-ibtn{min-width:34px;padding-inline:6px}.zt-identity-bar .zt-hazards{max-width:76px}}');
    out.push('@container zt-identity (max-width:420px){.zt-sb .zt-identity-bar{grid-template-columns:minmax(78px,1fr) minmax(44px,1fr) auto auto;gap:5px;height:54px}.zt-sb .zt-identity-bar .zt-left{gap:5px}.zt-sb .zt-identity-bar .zt-name{font-size:1.06em;letter-spacing:.02em}.zt-sb .zt-identity-bar .zt-mid{padding-inline:6px;height:34px}.zt-identity-bar .zt-actions{gap:3px}.zt-identity-bar .zt-actions .zt-ibtn{min-width:28px;padding-inline:5px;height:30px;font-size:.82em}.zt-identity-bar .zt-actions .zt-ibtn--pri{min-width:38px;padding-inline:7px}.zt-identity-bar .zt-hazards{max-width:58px}}');
    out.push('@container zt-identity (max-width:345px){.zt-sb .zt-identity-bar{grid-template-columns:fit-content(105px) minmax(40px,1fr) auto auto;gap:4px;padding-inline:4px}.zt-sb .zt-identity-bar .zt-player-body{flex:0 1 auto}.zt-sb .zt-identity-bar .zt-left{gap:4px;max-width:105px}.zt-sb .zt-identity-bar .zt-name{font-size:1.02em;letter-spacing:0}.zt-sb .zt-identity-bar .zt-hazards{max-width:46px}.zt-sb .zt-identity-bar .zt-hazards .zt-mark{font-size:.76em}.zt-sb .zt-identity-bar .zt-mid{padding-inline:4px}.zt-identity-bar .zt-actions .zt-ibtn{padding-inline:4px;min-width:24px;font-size:.78em}.zt-identity-bar .zt-actions .zt-ibtn--pri{padding-inline:5px;min-width:34px}.zt-when .zt-era-suffix{display:none}}');
    return out.join('\n');
  }

  // ─────────────────────────── 9. 头像与古篆印兜底 ───────────────────────────
  function safeImgSrc(src) { const t = S(src); return /^(data:image\/|blob:|https?:\/\/|\/)/i.test(t) ? t : ''; }
  function chatIdOf() {
    const c = hostCtx();
    try { return S(SELF.getCurrentChatId?.() ?? W.TavernHelper?.getCurrentChatId?.() ?? c?.getCurrentChatId?.() ?? c?.chatId ?? ''); }
    catch { return ''; }
  }
  function avatarEl(name, o) {
    const opt = o || {};
    const nm = S(name) || '无名';
    const el = h('button', { type: 'button', class: 'zt-ava' + (opt.square ? ' zt-ava--sq' : ''), title: opt.title || nm, 'aria-label': opt.label || nm });
    if (opt.size) { el.style.width = opt.size + 'px'; el.style.height = opt.size + 'px'; }
    let pick = null;
    try {
      if (W.ZTAvatars && typeof W.ZTAvatars.pick === 'function') {
        const ei = eraIndexOf(state.stat);
        pick = W.ZTAvatars.pick(opt.roleId || nm, { eraId: ERAS[ei].id, eraCode: ERAS[ei].code, age: opt.age, chatId: chatIdOf(), isPlayer: !!opt.isPlayer });
      }
    } catch (_) {}
    const rawSeal = S(pick && pick.sealChar);
    const seal = (/^[A-Za-z0-9]$/.test(rawSeal) && /[^\x00-\x7f]/.test(nm)) ? nm.charAt(0) : (rawSeal || nm.charAt(0));
    const src = pick ? safeImgSrc(pick.src) : '';
    if (src) {
      const img = h('img', { alt: '', draggable: 'false' });
      img.addEventListener('error', () => { if (img.parentNode === el) { el.removeChild(img); el.appendChild(D.createTextNode(seal)); } });
      if (W.ZTAvatars?.applyImg) W.ZTAvatars.applyImg(img, pick, 'avatar');
      else img.src = src;
      el.appendChild(img);
    } else {
      el.textContent = seal;
    }
    if (opt.onClick) el.addEventListener('click', opt.onClick);
    return el;
  }
  function openCrop(name, roleId) {
    const A = W.ZTAvatars;
    if (!A || typeof A.openCropModal !== 'function') { toast('头像脚本尚未就绪，暂时不能换图', 'warn'); return; }
    const ei = eraIndexOf(state.stat);
    try {
      A.openCropModal({ roleId: roleId || undefined, name: S(name), eraCode: ERAS[ei].code, chatId: chatIdOf(), scope: 'global' });
    } catch (e) { warn(e); toast('打开换图弹窗失败', 'warn'); }
  }
  function playerPortraitContext(st) {
    const player = st?.主角 || {};
    const role = S(player.接管原著角色ID || player.roleId);
    const original = !!player.接管原著角色ID || player.扮演模式 === '原著角色' || (!player.扮演模式 && role && role !== 'PLAYER');
    const key = original ? (role && role !== 'PLAYER' ? role : S(player.姓名)) : 'PLAYER';
    const era = ERAS[eraIndexOf(st)];
    return { key, name: S(player.姓名) || '未立道籍', eraCode: era.code, eraId: era.id, chatId: chatIdOf(),
      age: player.骨龄, realm: player.修行?.当前境界, variant: st?.人物?.永久名册?.[key]?.当前外显形态 || undefined,
      isPlayer: !original, profile: paintedProfile(st) };
  }
  // 开局头像工坊缺席时旧稿可能只保存在 opening_fallback。只读该角色对应的一条。
  const legacyPortraits = new Map();
  function readOpeningPortrait(key) {
    if (legacyPortraits.has(key)) return Promise.resolve(legacyPortraits.get(key));
    const read = new Promise((resolve) => {
      try {
        const idb = W.indexedDB;
        if (!idb) { resolve(''); return; }
        const request = idb.open('zt_custom_avatars_v1');
        request.onupgradeneeded = () => request.transaction.abort();
        request.onerror = request.onblocked = () => resolve('');
        request.onsuccess = () => {
          const db = request.result;
          try {
            if (!db.objectStoreNames.contains('opening_fallback')) { db.close(); resolve(''); return; }
            const lookup = db.transaction('opening_fallback', 'readonly').objectStore('opening_fallback').get(key);
            lookup.onsuccess = () => resolve(safeImgSrc(lookup.result?.dataUrl));
            lookup.onerror = () => resolve('');
            db.close();
          } catch (_) { db.close(); resolve(''); }
        };
      } catch (_) { resolve(''); }
    });
    legacyPortraits.set(key, read);
    read.then((src) => { if (legacyPortraits.get(key) === read) legacyPortraits.set(key,src); });
    return read;
  }
  function setPlayerPhoto(source, kind, context, picked) {
    const frame = els.sea.photo;
    frame.dataset.source = kind;
    if (frame.firstElementChild?.getAttribute('src') === source) {
      W.ZTAvatars?.applyImg?.(frame.firstElementChild, picked || { src: source }, 'avatar');
      frame.firstElementChild.alt = context.name + '头像';
      return;
    }
    const img = h('img', { src: source, alt: context.name + '头像', draggable: 'false', decoding: 'async' });
    W.ZTAvatars?.applyImg?.(img, picked || { src: source }, 'avatar');
    img.addEventListener('error', () => {
      if (img.parentNode === frame && kind !== 'generic') setPlayerPhoto(__ztArt("traveler-" + context.profile), 'generic', context);
    }, { once:true });
    frame.replaceChildren(img);
  }
  function refreshPlayerPhoto(st) {
    const context = playerPortraitContext(st);
    const frame = els.sea.photo;
    const ticket = (frame.requestId || 0) + 1;
    frame.requestId = ticket;
    let pick;
    try { if (st) pick = W.ZTAvatars?.pick?.(context.key, context); } catch (_) {}
    const chosen = pick && !S(pick.key).startsWith('seal:') && safeImgSrc(pick.src);
    const generic = __ztArt("traveler-" + context.profile);
    const cached = st && legacyPortraits.get(context.key);
    const legacy = !pick?.isCustom && typeof cached === 'string' && cached;
    setPlayerPhoto(legacy || chosen || generic, legacy ? 'opening' : chosen ? (pick.isCustom ? 'custom' : 'builtin') : 'generic', context, !legacy && chosen ? pick : null);
    if (!st || pick?.isCustom || typeof cached === 'string') return;
    readOpeningPortrait(context.key).then((src) => {
      if (src && !destroyed && els.sea?.photo === frame && frame.requestId === ticket) setPlayerPhoto(src, 'opening', context);
    });
  }
  function editPlayerPhoto() {
    if (!state.stat) { toast('入世后可更换主角头像。'); return; }
    const context = playerPortraitContext(state.stat);
    const api = W.ZTAvatars;
    if (!api?.openCropModal) { toast('头像工坊尚未就绪。', 'warn'); return; }
    const source = els.sea.photo.dataset.source;
    api.openCropModal({ ...context, roleId: context.key, scope:'chat', initialPortraitSrc: ['opening', 'generic'].includes(source) ? els.sea.photo.firstElementChild?.src : undefined, onSaved: () => {
      if (els.dock && !destroyed) refreshPlayerPhoto(state.stat);
    } });
  }

  // ─────────────────────────── 10. 主角灵环与神力寿元弧 ───────────────────────────
  function seaColor(text) {
    const t = S(text);
    const m = /#[0-9a-f]{6}\b|#[0-9a-f]{3}\b/i.exec(t);
    if (m) return m[0];
    const table = [[/彩|霞/, '#D98BD0'], [/紫/, '#7A3FC4'], [/赤|日|红/, '#E8742A'], [/金|黄/, '#E8B93C'], [/银|月/, '#9DC3E0'], [/青|碧|翠|绿/, '#3FAE8A'], [/黑|玄|幽/, '#39414F'], [/灰|雾/, '#8C9096'], [/蓝|海/, '#3F86C8']];
    for (const [re, c] of table) if (re.test(t)) return c;
    return '';
  }
  function buildPlayerMedallion() {
    const photo = h('span', { class: 'zt-player-photo' });
    const arc = (side, path) => s('path', { class:'zt-vital-arc zt-vital-' + side, d:path, pathLength:100, 'stroke-dasharray':'0 100' });
    const energy = arc('power','M4 31 A20 20 0 0 1 16 3');
    const years = arc('years','M28 3 A20 20 0 0 1 40 31');
    const frame = s('svg', { viewBox:'0 0 44 44', class:'zt-photo-rings', 'aria-hidden':'true' },
      s('circle',{ cx:22,cy:22,r:20.4,class:'zt-photo-edge' }),energy,years);
    const set = (part, pct) => part.setAttribute('stroke-dasharray', (100*clamp(pct,0,1)).toFixed(1) + ' 100');
    return { photo, el:h('span',{class:'zt-player-medallion'},photo,frame),
      setLevel(pct) { set(energy,pct); }, setAge(pct) { set(years,pct); } };
  }
  function buildBronzeRingIcon() {
    const arc = s('circle', { cx: '22', cy: '22', r: '18.2', class: 'zt-ring-arc', transform: 'rotate(-90 22 22)', pathLength: '100', 'stroke-dasharray': '100 100' });
    const svg = s('svg', { viewBox: '0 0 44 44', class: 'zt-ring-svg', 'aria-hidden': 'true' },
      s('circle', { cx: '22', cy: '22', r: '20.2', class: 'zt-ring-bezel' }),
      arc,
      s('circle', { cx: '22', cy: '22', r: '14.5', class: 'zt-ring-core' }),
      // 篆文「道」徽记 + 八方星点刻痕
      s('path', { class: 'zt-ring-rune', d: 'M16.5 16.5 L27.5 16.5 M22 14.5 L22 29.5 M18.5 21.5 Q22 18.8 25.5 21.5 Q22 24.4 18.5 21.5 M17.5 26.8 Q22 28.8 26.5 26.8' }));
    return { svg, setLevel: (pct) => arc.setAttribute('stroke-dasharray', Math.max(12, 100 * clamp(pct, 0, 1)).toFixed(1) + ' 100') };
  }

  // ─────────────────────────── 11. 60px 青铜横梁 + 古青铜指环徽章 + 天枢匣 ───────────────────────────
  function buildDock() {
    els.rift = h('div', { class: 'zt-rift-band', 'data-lv': '0', 'aria-hidden': 'true' });
    els.fog = h('div', { class: 'zt-rift-fog', role: 'status' });
    els.sea = buildPlayerMedallion();
    els.name = h('span', { class: 'zt-name' });
    els.realmT = h('span', { class: 'zt-realm-t' });
    els.rank = h('span', { class: 'zt-rank', title: '常态战力档' });
    els.jin = h('span', { class: 'zt-jin' });
    els.l1 = h('div', { class: 'zt-mid-l1' });
    els.act = h('span', { class: 'zt-act' });
    els.loc = h('button', { type: 'button', class: 'zt-loc', title: '展开卷伍【浑天星海】并锁定此地', on: { click: () => { openTab('atlas'); atlasFocusCurrent(); } } });
    els.delta = h('div', { class: 'zt-delta', role: 'status', 'aria-live': 'polite' });
    els.npcs = h('div', { class: 'zt-npcs' });
    els.doom = h('button', { type: 'button', class: 'zt-mark zt-mark--doom', on: { click: () => openTab('body') } });
    els.gaze = h('button', { type: 'button', class: 'zt-mark zt-mark--gaze', on: { click: () => openTab('karma') } });
    els.toggle = h('button', { type: 'button', class: 'zt-ibtn zt-ibtn--pri', 'aria-expanded': 'false', on: { click: () => (state.open ? closePanel() : openPanel()) } }, '展卷');
    els.tianshuBtn = h('button', { type: 'button', class: 'zt-ibtn zt-ibtn--tianshu', 'aria-expanded': 'false', title: '天枢匣：岁月道果三十槽、圣物皮肤与图鉴工具', on: { click: () => toggleTianshu() } }, '天枢');
    els.fold = h('button', { type: 'button', class: 'zt-ibtn', title: '敛气：收拢为古青铜指环徽章', on: { click: () => setCollapsed(true) } }, '敛气');
    els.portrait = h('button',{type:'button',class:'zt-player-portrait',data:{'zt-open':'player-portrait'},
      'aria-label':'更换主角头像',title:'更换主角头像',on:{click:editPlayerPhoto}},els.sea.el);
    els.playerBody = h('button',{type:'button',class:'zt-who zt-player-body',data:{'zt-open':'player-body'},on:{click:()=>openTab('body')}},
      els.name,h('span',{class:'zt-realm'},els.realmT,els.rank,els.jin));
    els.vitals = h('span',{class:'zt-vitals'});
    els.beam = h('div', { class: 'zt-beam zt-identity-bar', role: 'group', 'aria-label': '遮天道卷横梁' },
      els.rift,
      h('div',{class:'zt-left'},els.portrait,els.playerBody,els.vitals),
      h('div',{class:'zt-mid'},els.delta,els.loc,h('div',{class:'zt-when'},els.l1,els.act)),
      els.npcs,
      h('div',{class:'zt-hazards'},els.doom,els.gaze,els.fog),
      h('div',{class:'zt-actions'},els.toggle,els.tianshuBtn,els.fold));
    els.dock = h('div', { id: 'zt-dock-root', class: 'zt-sb zt-dock', 'data-zt-owner': 'statusbar' }, els.beam);
  }
  function buildLayer() {
    els.mask = h('div', { class: 'zt-mask', on: { click: () => closePanel() } });
    els.tabs = h('div', { class: 'zt-tabs', role: 'tablist', 'aria-label': '道卷分卷' });
    els.body = h('div', { class: 'zt-body', role: 'tabpanel' });
    els.body.addEventListener('focusout', () => { if (state.dirty) later(() => { if (state.dirty && !focusInsideBody()) { state.dirty = false; renderPanelBody(); } }, 60); });
    els.panel = h('div', { class: 'zt-panel zt-coffin-box', role: 'dialog', 'aria-label': '遮天道卷' },
      h('div', { class: 'zt-head' }, els.panelIdentity = h('span',{class:'zt-panel-id'}), els.tabs,
        btn('天枢', () => openTianshu(), 'zt-head-x zt-head-tianshu', '打开天枢匣（存档 · 皮肤 · 图鉴）'),
        btn('收卷', () => closePanel(), 'zt-head-x', '收起道卷（Esc）')),
      els.body);
    els.tianshuMask = h('div', { class: 'zt-tianshu-mask', on: { click: () => closeTianshu() } });
    els.tianshuBody = h('div', { class: 'zt-tianshu-body' });
    els.tianshuModal = h('div', { class: 'zt-tianshu-modal zt-coffin-box', role: 'dialog', 'aria-modal': 'true', 'aria-label': '天枢匣 · 系统仪轨与道果' },
      h('div', { class: 'zt-tianshu-head' },
        h('div', { class: 'zt-tianshu-title-wrap' },
          h('span', { class: 'zt-tianshu-crest', text: '枢', 'aria-hidden': 'true' }),
          h('div', {}, h('h2', { text: '天枢匣' }), h('small', { text: '岁月道果三十槽 · 万象圣物换肤 · 百相画谱与蓝灯天机' }))),
        btn('合匣', () => closeTianshu(), 'zt-btn--pri', '关闭天枢匣（Esc）')),
      els.tianshuBody);
    els.tianshuWrap = h('div', { class: 'zt-tianshu-wrap' }, els.tianshuMask, els.tianshuModal);
    els.ringIcon = buildBronzeRingIcon();
    els.ring = h('button', { type: 'button', class: 'zt-ring', 'data-lv': '0', title: '古青铜指环徽章：点开恢复横梁', 'aria-label': '恢复遮天道卷横梁', on: { click: () => setCollapsed(false) } }, els.ringIcon.svg);
    els.toast = h('div', { class: 'zt-toast', role: 'status', 'aria-live': 'polite' });
    const foreign = D.getElementById('zt-root');
    els.layer = h('div', { id: foreign ? null : 'zt-root', class: 'zt-sb zt-layer', 'data-zt-owner': 'statusbar' }, els.mask, els.panel, els.tianshuWrap, els.ring, els.toast);
  }
  function setCollapsed(on) {
    state.collapsed = !!on;
    if (on && state.open) closePanel();
    if (els.dock) els.dock.classList.toggle('zt-collapsed', state.collapsed);
    if (els.layer) els.layer.classList.toggle('zt-ringed', state.collapsed);
    layoutPanel();
  }

  function doomInfo(st) {
    const traits = get(st, '主角.气运.词条', {});
    let best = null;
    for (const name of Object.keys(isObj(traits) ? traits : {})) {
      const t = traits[name];
      if (!isObj(t) || !isObj(t.死劫) || /已化解|已蜕变/.test(S(t.状态))) continue;
      const left = t.倒计时年数 != null ? N(t.倒计时年数, NaN) : N(t.死劫.期限年数, NaN);
      const item = { name, left, omen: S(t.死劫.劫兆) || '未显' };
      if (!best || (Number.isFinite(item.left) && (!Number.isFinite(best.left) || item.left < best.left))) best = item;
    }
    return best;
  }
  function presentPeople(st) {
    if (!isObj(st)) return [];
    const isSelf = buildSelfMatcher(st);
    return castPeople(st)
      .filter((p) => p.active && p.active.在场 === true && !isDeadState(p.roster && p.roster.存亡状态) && !isSelf(p.name, p.roleId))
      .map((p) => ({ name: p.name, roleId: S(p.roleId) }));
  }
  function playerName(st) { return S(get(st, '主角.姓名', '')) || '无名修士'; }

  function renderBeam() {
    if (!els.dock) return;
    const st = state.stat;
    const agent = !!(D.body && D.body.dataset && D.body.dataset.agentMode === 'true');
    els.dock.hidden = agent;
    els.layer.hidden = agent;
    if (agent) return;
    const era = ERAS[eraIndexOf(st)];
    refreshPlayerPhoto(st);
    if (!st) {
      els.name.textContent = '道籍未立';
      els.realmT.textContent = '登五色祭坛落笔入世后显现';
      els.rank.textContent = ''; els.rank.style.display = 'none';
      els.jin.style.display = 'none';
      els.l1.textContent = '遮天道卷 · 待入世';
      els.act.textContent = '诸天星海舆图可先行翻阅';
      els.loc.textContent = '浑天星海';
      els.loc.title = '查看星海舆图'; els.portrait.title = '待入世'; els.portrait.setAttribute('aria-label','待入世头像'); els.playerBody.title = '内景道躯 · 待入世';
      els.portrait.setAttribute('aria-disabled','true'); els.playerBody.setAttribute('aria-label','查看待入世内景');
      els.panelIdentity.textContent = '待入世'; els.vitals.textContent = '';
      clear(els.npcs);
      els.doom.classList.remove('zt-on'); els.gaze.classList.remove('zt-on');
      els.rift.setAttribute('data-lv', '0'); els.fog.classList.remove('zt-on');
      els.sea.setLevel(0); els.sea.setAge(0);
      els.ringIcon?.setLevel(0);
      els.ring.setAttribute('data-lv', '0');
      return;
    }
    // 左段
    const power = clamp(N(get(st, '主角.资源状态.神力或精气', 100), 100), 0, 100) / 100;
    const ageMax = N(get(st, '主角.寿元上限', 0));
    const age = N(get(st, '主角.骨龄', 0));
    const sea = seaColor(get(st, '主角.苦海或神环色泽', ''));
    for (const root of [els.dock, els.layer]) { if (sea) root.style.setProperty('--zt-sea', sea); else root.style.removeProperty('--zt-sea'); }
    els.sea.setLevel(power);
    els.sea.setAge(ageMax > 0 ? age / ageMax : 0);
    els.ringIcon?.setLevel(power);
    els.name.textContent = playerName(st);
    els.name.title = playerName(st) + (ageMax > 0 ? ' · 骨龄 ' + fmtNum(age) + ' / 寿元 ' + fmtNum(ageMax) : '') + ' · 神力 ' + Math.round(power * 100) + '%';
    els.realmT.textContent = S(get(st, '主角.修行.当前境界', '')) || '境界未明';
    const powerText = '神力 ' + Math.round(power*100) + '%', lifeText = ageMax>0 ? '骨龄 ' + fmtNum(age) + ' / 寿元 ' + fmtNum(ageMax) + ' 载' : '寿元未载';
    els.vitals.replaceChildren(h('span',{text:powerText}),h('span',{text:ageMax>0 ? fmtNum(age)+' / '+fmtNum(ageMax)+' 载' : '寿元未载'}));
    els.vitals.title = powerText + ' · ' + lifeText;
    els.portrait.removeAttribute('aria-disabled');
    els.portrait.title = '更换' + playerName(st) + '的头像';
    els.portrait.setAttribute('aria-label',els.portrait.title);
    els.panelIdentity.textContent = playerName(st);
    els.panelIdentity.title = playerName(st) + ' · ' + els.realmT.textContent;
    const rankRaw = cleanRankLabel(get(st, '主角.修行.常态战力档', ''));
    const burst = cleanRankLabel(get(st, '主角.修行.当前爆发战力档', ''));
    els.rank.textContent = burst && burst !== rankRaw ? burst : '';
    els.rank.style.display = els.rank.textContent ? '' : 'none';
    els.rank.title = [rankRaw,burst && burst !== rankRaw ? burst : ''].filter(Boolean).join(' · ');
    els.playerBody.title = [playerName(st),els.realmT.textContent,powerText,lifeText,rankRaw,'查看内景'].filter(Boolean).join(' · ');
    els.playerBody.setAttribute('aria-label',els.playerBody.title);
    const traitNames = Object.keys(isObj(get(st, '主角.气运.词条', null)) ? get(st, '主角.气运.词条', {}) : {}).join(' ');
    const jinText = rankRaw + ' ' + S(get(st, '主角.修行.当前爆发战力档', '')) + ' ' + traitNames;
    const jin = /神禁/.test(jinText) ? '神禁' : (/八禁/.test(jinText) ? '八禁' : '');
    els.jin.textContent = jin; els.jin.style.display = jin ? '' : 'none';
    // 中段
    const years = N(get(st, '时空.开局至今经过年数', 0));
    const l1 = [era.code + ' · ' + (S(get(st, '时空.当前纪元展示名', '')) || era.name), dockLabel(get(st, '时空.纪元时间描述', '')), years > 0 ? '入世第 ' + fmtNum(years) + ' 载' : ''].filter(Boolean).join(' ｜ ');
    els.l1.replaceChildren(era.code,h('span',{class:'zt-era-suffix',text:'纪元'})); els.l1.title = formatChapCode(l1);
    const act = cleanActTitle(get(st,'时空.当前幕','') || get(st,'时空.当前篇章',''));
    els.act.textContent = act;
    els.act.title = [act,formatChapCode(get(st,'时空.当前章号',''))].filter(Boolean).join(' · ');
    const loc = [S(get(st, '时空.所在星域', '')), S(get(st, '时空.当前大地点', ''))].filter(Boolean).join(' · ') || '未知之地';
    els.loc.textContent = S(get(st,'时空.当前大地点','')) || S(get(st,'时空.当前小地点','')) || loc;
    els.loc.title = loc + (S(get(st, '时空.当前小地点', '')) ? ' · ' + S(get(st, '时空.当前小地点', '')) : '') + '（点开星图定位）';
    // 右段
    clear(els.npcs);
    const present = presentPeople(st).filter((p) => p.name !== playerName(st));
    els.npcs.setAttribute('aria-label', '在场人物');
    present.slice(0, 4).forEach((p) => {
      const av = avatarEl(p.name, { roleId: p.roleId, title: p.name + ' · 在场', onClick: () => { state.ui.castFilter = 'present'; state.ui.castSel = p.name; openTab('cast'); } });
      setData(av, 'zt-dock-action', 'npc');
      setData(av, 'zt-npc-name', p.name);
      els.npcs.appendChild(av);
    });
    if (present.length > 4) els.npcs.appendChild(h('span', { class: 'zt-npc-more', text: '+' + (present.length - 4) }));
    const doom = doomInfo(st);
    els.doom.classList.toggle('zt-on', !!doom);
    if (doom) {
      els.doom.textContent = Number.isFinite(doom.left) ? '劫 ' + fmtNum(doom.left) + '载' : '劫·' + doom.omen;
      els.doom.title = '死劫「' + doom.name + '」· 劫兆' + doom.omen;
    }
    const gz = isObj(get(st, '因果.禁忌注视', null)) ? get(st, '因果.禁忌注视', {}) : {};
    const lv = clamp(Math.round(N(gz.当前最高实际等级, 0)), 0, 4);
    const shield = clamp(Math.round(N(gz.最高遮蔽等级, 0)), 0, 4);
    els.gaze.classList.toggle('zt-on', lv > 0 || shield > 0);
    els.gaze.setAttribute('data-lv', String(lv));
    els.gaze.textContent = lv ? '注视' + ['','一','二','三','四'][lv] + '重' : '天机遮蔽';
    els.gaze.title = '岁月注视' + cnLevel(lv) + ' · 遮蔽' + cnLevel(shield);
    els.rift.setAttribute('data-lv', String(lv));
    els.ring.setAttribute('data-lv', String(lv));
    const fogOn = shield >= 2;
    els.fog.parentNode.classList.toggle('zt-two-alerts',!!doom && (lv>0 || shield>0));
    els.fog.classList.toggle('zt-on', fogOn);
    if (fogOn) {
      const things = asArr(gz.生效遮蔽物).map(S).filter(Boolean).join('、');
      els.fog.textContent = shield >= 3 ? '灰雾遮蔽' : '阵纹遮蔽';
      els.fog.title = (shield >= 3 ? '原初灰雾封锁中' : '欺天阵纹封锁中') + (things ? ' · ' + things : '');
      els.gaze.title += ' · ' + els.fog.title;
    }
  }

  // ─────────────────────────── 12. 变量变动微提示（3 秒淡出） ───────────────────────────
  function digestOf(st) {
    return {
      章: S(get(st, '时空.当前章号', '')), 地: S(get(st, '时空.当前大地点', '')), 境: S(get(st, '主角.修行.当前境界', '')),
      力: N(get(st, '主角.资源状态.神力或精气', 100), 100), 源: N(get(st, '主角.纯净源折算储备斤数', 0)),
      视: N(get(st, '因果.禁忌注视.当前最高实际等级', 0)), 场: presentPeople(st).length,
      改: Object.keys(isObj(get(st, '因果.已改写定数', null)) ? get(st, '因果.已改写定数', {}) : {}).length,
      囊: Object.keys(isObj(get(st, '主角.行囊重宝', null)) ? get(st, '主角.行囊重宝', {}) : {}).length,
      年: N(get(st, '时空.开局至今经过年数', 0)),
    };
  }
  function diffDigest(a, b) {
    const out = [];
    const signed = (n) => (n > 0 ? '+' : '') + fmtNum(n);
    if (a.境 !== b.境 && b.境) out.push('境界 ' + (a.境 || '—') + ' → ' + b.境);
    if (a.章 !== b.章 && b.章) out.push('章号 → ' + formatChapCode(b.章));
    if (a.地 !== b.地 && b.地) out.push('移步 ' + b.地);
    if (a.源 !== b.源) out.push('纯净源 ' + signed(b.源 - a.源) + ' 斤');
    if (Math.abs(a.力 - b.力) >= 1) out.push('神力 ' + signed(Math.round(b.力 - a.力)));
    if (a.视 !== b.视) out.push('注视' + cnLevel(a.视) + ' → ' + cnLevel(b.视));
    if (a.改 !== b.改) out.push('改命碑 ' + signed(b.改 - a.改));
    if (a.囊 !== b.囊) out.push('重宝 ' + signed(b.囊 - a.囊));
    if (a.场 !== b.场) out.push('在场 ' + b.场 + ' 人');
    if (a.年 !== b.年) out.push('岁月 ' + signed(b.年 - a.年) + ' 载');
    return out;
  }
  function showDelta(list) {
    if (!list.length || !els.delta) return;
    els.delta.textContent = '本轮：' + list.slice(0, 4).join(' · ');
    els.delta.classList.add('zt-on');
    cancelLater(state.deltaTimer);
    state.deltaTimer = later(() => { if (els.delta) els.delta.classList.remove('zt-on'); }, 3000);
  }
  function toast(msg, kind) {
    if (!els.toast) return;
    els.toast.textContent = S(msg);
    els.toast.className = 'zt-toast zt-on' + (kind === 'warn' ? ' zt-warn' : '');
    cancelLater(state.toastTimer);
    state.toastTimer = later(() => { if (els.toast) els.toast.classList.remove('zt-on'); }, 2600);
  }

  // ─────────────────────────── 13. 面板外壳：定位、分卷、开合 ───────────────────────────
  const TABS = [
    { id: 'body', vol: '卷壹', name: '内景道躯', short: '内景', render: (el) => renderBodyTab(el) },
    { id: 'karma', vol: '卷贰', name: '岁月因果', short: '因果', render: (el) => renderKarmaTab(el) },
    { id: 'cast', vol: '卷叁', name: '诸世群像', short: '群像', render: (el) => renderCastTab(el) },
    { id: 'dao', vol: '卷肆', name: '山门传薪', short: '山门', render: (el) => renderDaoTab(el) },
    { id: 'atlas', vol: '卷伍', name: '浑天星海', short: '星海', render: (el) => renderAtlasTab(el) },
    { id: 'ext', vol: '卷陆', name: '命数天机', short: '天机', render: (el) => renderExtTab(el) },
  ];
  const TAB_ALIAS = { 1: 'body', 2: 'karma', 3: 'cast', 4: 'dao', 5: 'atlas', 6: 'ext', 内景道躯: 'body', 岁月因果: 'karma', 诸世群像: 'cast', 天庭道统: 'dao', 宗门: 'dao', 山门: 'dao', 山门传薪: 'dao', 导演台: 'dao', 浑天星海: 'atlas', 星图: 'atlas', 命数扩展: 'ext', 命数天机: 'ext', 天机: 'ext' };
  function normTab(x) {
    const key = S(x).trim();
    const id = TABS.some((t) => t.id === key) ? key : (TAB_ALIAS[key] || 'body');
    const tab = TABS.find((t) => t.id === id);
    return tab && (!tab.when || tab.when()) ? id : 'body';
  }
  function hasExt(st) {
    if (!st) return false;
    const gf = asArr(get(st, '命数.已启用金手指', [])).filter(Boolean);
    return gf.length > 0 || (isObj(st.叙事核心) && Object.keys(st.叙事核心).length > 0) || (isObj(st.金手指) && Object.keys(st.金手指).length > 0);
  }
  function renderTabs() {
    if (!els.tabs) return;
    clear(els.tabs);
    for (const t of TABS) {
      if (t.when && !t.when()) continue;
      els.tabs.appendChild(h('button', { type: 'button', class: 'zt-tab', role: 'tab', 'aria-selected': state.tab === t.id ? 'true' : 'false', title: t.vol + ' · ' + t.name, on: { click: () => openTab(t.id) } },
        h('span', { class: 'zt-tab-vol', text: t.vol }), h('span', { text: state.narrow ? t.short : t.name })));
    }
  }
  function focusInsideBody() {
    const a = D.activeElement;
    return !!(a && els.body && els.body.contains(a) && /^(INPUT|TEXTAREA|SELECT)$/.test(a.tagName || ''));
  }
  function rectOf(el) { try { return el.getBoundingClientRect(); } catch (_) { return { left: 0, top: 0, right: 0, bottom: 0, width: 0, height: 0 }; } }
  function isNodeConnected(el) {
    if (!el) return false;
    if (typeof el.isConnected === 'boolean') return el.isConnected;
    return !!(D.documentElement?.contains?.(el) || D.body?.contains?.(el));
  }
  function layoutPanel() {
    if (!els.layer || !els.dock) return;
    const vw = W.innerWidth || D.documentElement.clientWidth || 1280;
    const vh = W.innerHeight || D.documentElement.clientHeight || 800;
    let a = rectOf(els.dock);
    const formRects = ['#send_form','#form_sheld'].map(selector => rectOf(D.querySelector(selector)));
    const f = formRects.find(rect => rect.width > 0 || rect.height > 0)
      || (a.width || a.height ? a : { left:8, right:vw-8, width:vw-16, top:vh-72, bottom:vh-12, height:60 });
    if (a.width <= 0 && a.height <= 0) a = f;
    const rawTop = state.collapsed ? f.top : a.top;
    const rawBottom = state.collapsed
      ? (f.bottom > rawTop && f.height <= 220 ? f.bottom : rawTop + 48)
      : (a.bottom > rawTop && a.height <= 160 ? a.bottom : rawTop + 60);
    const expandDown = rawTop < 260 && (vh - rawBottom) > rawTop;
    const barTop = clamp(rawTop, Math.min(260,vh-8), vh-8);
    const drawer = vw <= 640;
    els.layer.classList.toggle('zt-drawer', drawer);
    els.dock.classList.toggle('zt-slim', a.width > 0 && a.width < 560);
    let pw = vw;
    if (!drawer) {
      pw = Math.min(vw - 16, Math.max(a.width, 940));
      const left = clamp(a.left + a.width / 2 - pw / 2, 8, Math.max(8, vw - 8 - pw));
      const hgt = expandDown
        ? Math.max(1, Math.min(650, vh * 0.72, vh - rawBottom - 14))
        : Math.max(1, Math.min(650, vh * 0.72, barTop - 14));
      els.panel.style.left = Math.round(left) + 'px';
      els.panel.style.width = Math.round(pw) + 'px';
      els.panel.style.top = Math.round(expandDown ? Math.max(8, Math.min(rawBottom + 6, vh - hgt - 8)) : Math.max(8, barTop - hgt - 6)) + 'px';
      els.panel.style.bottom = 'auto';
      els.panel.style.height = Math.round(hgt) + 'px';
    } else {
      els.panel.style.top = 'auto';
      els.panel.style.bottom = '0px';
    }
    const narrow = pw < 720;
    if (narrow !== state.narrow) { state.narrow = narrow; renderTabs(); }
    els.panel.classList.toggle('zt-narrow', narrow);
    if (els.tianshuWrap) els.tianshuWrap.style.paddingBottom = Math.round(Math.max(14, expandDown ? 14 : vh - barTop + 8)) + 'px';
    els.ring.style.right = Math.round(Math.max(8, vw - f.right + 10)) + 'px';
    els.ring.style.bottom = Math.round(Math.max(12, vh - f.top + 14)) + 'px';
    els.toast.style.bottom = Math.round(Math.max(12, expandDown ? 24 : vh - barTop + 34)) + 'px';
  }
  function renderPanelBody(reset) {
    if (!state.open || !els.body) return;
    const tab = TABS.find((t) => t.id === state.tab) || TABS[0];
    if (tab.id === 'atlas' && atlas.live) { atlasOnStat(); return; }
    const keep = reset ? 0 : els.body.scrollTop;
    atlasTeardown();
    clear(els.body);
    els.body.className = 'zt-body' + (tab.id === 'atlas' ? ' zt-body--atlas' : '');
    els.body.setAttribute('aria-label', tab.vol + ' ' + tab.name);
    try { tab.render(els.body); } catch (e) { warn(e); els.body.appendChild(h('div', { class: 'zt-empty', text: '此卷渲染出错：' + S(e && e.message) })); }
    els.body.scrollTop = keep;
  }
  function reconnectLayer() {
    if (els.layer && !isNodeConnected(els.layer)) (state.opts.overlayHost || D.documentElement || D.body).appendChild(els.layer);
  }
  function ensureDockConnected() {
    if (!state.mounted || !state.autoFormMount || !els.dock || isNodeConnected(els.dock)) return;
    const form = D.querySelector('#send_form');
    if (!form || !form.parentNode) return;
    for (const old of Array.from(D.querySelectorAll('[data-zt-owner="statusbar"]'))) {
      if (old !== els.dock && old !== els.layer && old.parentNode) { try { old.parentNode.removeChild(old); } catch (_) {} }
    }
    form.parentNode.insertBefore(els.dock, form);
    reconnectLayer();
  }
  function openPanel(tabId) {
    ensureDockConnected();
    reconnectLayer();
    if (!state.mounted) return;
    if (state.collapsed) setCollapsed(false);
    state.tab = normTab(tabId || state.tab);
    state.open = true;
    els.layer.classList.add('zt-open');
    els.toggle.textContent = '收卷';
    els.toggle.setAttribute('aria-expanded', 'true');
    try { layoutPanel(); renderTabs(); } catch (e) { warn(e); }
    try { renderPanelBody(true); } catch (e) { warn(e); }
  }
  function closePanel() {
    state.open = false;
    state.dirty = false;
    atlasTeardown();
    if (els.layer) els.layer.classList.remove('zt-open');
    if (els.body) clear(els.body);
    if (els.toggle) { els.toggle.textContent = '展卷'; els.toggle.setAttribute('aria-expanded', 'false'); }
  }
  function openTab(tabId) {
    if (!state.mounted) return false;
    const id = normTab(tabId);
    if (state.open && state.tab === id) return true;
    state.tab = id;
    if (!state.open) openPanel(id); else { renderTabs(); renderPanelBody(true); }
    return true;
  }
  function rerenderSoon() {
    cancelLater(state.rerenderTimer);
    state.rerenderTimer = later(() => { renderBeam(); if (state.open) { if (focusInsideBody()) state.dirty = true; else renderPanelBody(); } if (state.tianshuOpen) renderTianshu(); }, 80);
  }

  // 小型排版助手
  function plq(title, sub, ...kids) {
    return h('section', { class: 'zt-plq' }, h('h3', { class: 'zt-plq-t' }, title, sub ? h('span', { class: 'zt-plq-s', text: sub }) : null), kids);
  }
  function kv(pairs) {
    const dl = h('div', { class: 'zt-kv' });
    for (const [k, v] of pairs) { dl.appendChild(h('span', { class: 'zt-k', text: k })); dl.appendChild(h('span', { class: 'zt-v', text: S(v) || '—' })); }
    return dl;
  }
  function chip(text, kind) { return h('span', { class: 'zt-chip' + (kind ? ' zt-chip--' + kind : ''), text: S(text), title: S(text) }); }
  function ticks(pct, total) {
    const n = total || 10;
    const on = Math.round(clamp(pct, 0, 1) * n);
    const box = h('div', { class: 'zt-ticks', role: 'img', 'aria-label': Math.round(clamp(pct, 0, 1) * 100) + '%' });
    for (let i = 0; i < n; i++) box.appendChild(h('span', { class: 'zt-tick' + (i < on ? ' zt-on' : '') }));
    return box;
  }
  function secTitle(text) { return h('h3', { class: 'zt-sec-t', text }); }

  // ─────────────────────────── 14. 卷壹【内景道躯】 ───────────────────────────
  const BODY_MODES = [['auto', '随纪元'], ['mijing', '五秘境'], ['dongtian', '十洞天'], ['jiasuo', '枷锁场域']];
  const BODY_PARTS = {
    mijing: [
      { id: 'lunhai', name: '轮海', ladder: '苦海 ▸ 命泉 ▸ 神桥 ▸ 彼岸', note: '命泉起可御虹飞行。单秘境最强卷：《道经》轮海卷。', keys: ['道经', '轮海', '苦海'], re: /轮海|苦海|命泉|神桥|彼岸/ },
      { id: 'daogong', name: '道宫', ladder: '心 · 肝 · 脾 · 肺 · 肾 五神藏', note: '五神藏没有固定先后顺序。单秘境最强卷：《西皇经》道宫卷。', keys: ['西皇', '道宫'], re: /道宫/ },
      { id: 'siji', name: '四极', ladder: '四肢撑天，贯通天地四极', note: '后荒古圣体在此撞上四极天堑。单秘境最强卷：《恒宇经》四极卷。', keys: ['恒宇', '四极'], re: /四极/ },
      { id: 'hualong', name: '化龙', ladder: '脊椎九节 · 一变至九变', note: '脊柱化龙，九变圆满方入仙台。单秘境最强卷：《太皇经》化龙卷。', keys: ['太皇', '化龙'], re: /化龙/ },
      { id: 'xiantai', name: '仙台', ladder: '一层半步大能 ▸ 二层圣主 ▸ 三层斩道王者 ▸ 半圣 ▸ 圣人 ▸ 圣人王 ▸ 大圣 ▸ 准帝 ▸ 帝', note: '眉心元神所居。远古圣人起可肉身横渡星空。', keys: ['仙台', '元神'], re: /仙台|大能|圣主|斩道|王者|半圣|圣人|大圣|准帝|大帝|古皇|天尊|至尊|红尘仙|大成/ },
    ],
    dongtian: [
      { id: 'banxue', name: '搬血', ladder: '搬血 · 气血如汞', note: '下界六境之始，以气血打熬肉身，单臂十万斤为极境。', keys: ['搬血', '原始真解'], re: /搬血/ },
      { id: 'dongtian', name: '十洞天', ladder: '一洞天 ▸ … ▸ 十洞天（或炼成唯一洞天）', note: '洞天拱卫己身吞吐天地精气，十洞天为古来极限。', keys: ['洞天'], re: /洞天/ },
      { id: 'hualing', name: '化灵 · 铭纹', ladder: '化灵（肉身成灵 ▸ 再塑真我 ▸ 洞天养灵）▸ 铭纹 ▸ 列阵', note: '其后为尊者，再入上界神火、真一、天神诸境。', keys: ['化灵', '铭纹', '列阵'], re: /化灵|铭纹|列阵/ },
      { id: 'zhizungu', name: '至尊骨 · 符文', ladder: '尊者 ▸ 神火 ▸ 真一 ▸（圣祭）▸ 天神', note: '天生至尊骨者胸骨内藏先天符文；骨文源流见《原始真解》。', keys: ['至尊', '骨文', '原始真解'], re: /尊者|神火|真一|圣祭|天神/ },
      { id: 'xianzhong', name: '仙种 · 以身为种', ladder: '虚道 ▸ 斩我 ▸ 遁一 ▸ 至尊 ▸ 真仙 ▸ 仙王 ▸ 准仙帝 ▸ 仙帝', note: '仙古法于虚道境修三道仙气合天地奇种；今世法不假外物，以身为种。', keys: ['仙气', '仙种', '以身为种'], re: /虚道|斩我|遁一|至尊|真仙|不朽|仙王|仙帝|仙气|仙种/ },
    ],
    jiasuo: [
      { id: 'huxi', name: '呼吸法', ladder: '觉醒 · 呼吸法筑基', note: '上古全盛地球通行完整呼吸法；后文明自觉醒起步。', keys: ['呼吸法'], re: /觉醒/ },
      { id: 'jiasuo', name: '十二枷锁', ladder: '枷锁（常人十二道，天骄可破更多隐藏枷锁）', note: '借异果花粉撕裂人体枷锁，断尽十二道方入逍遥。', keys: ['枷锁'], re: /枷锁/ },
      { id: 'huafen', name: '花粉 · 种子', ladder: '逍遥 ▸ 观想 ▸ 餐霞 ▸ 塑形', note: '花粉路后期须避开大宇级腐烂畸变。', keys: ['花粉', '种子', '观想'], re: /逍遥|观想|餐霞|塑形/ },
      { id: 'yingzhao', name: '金身 · 映照', ladder: '金身 ▸ 亚圣 ▸ 圣者 ▸ 映照诸天 ▸ 阳间神级 ▸ 神王 ▸ 天尊 ▸ 混元 ▸ 究极', note: '映照诸天之后入阳间进化路，其上为仙王、道祖、路尽。', keys: ['金身', '映照'], re: /金身|亚圣|圣者|映照|神级|神王|天尊|大能|混元|大宇|究极|仙王|道祖|仙帝|路尽/ },
      { id: 'changyu', name: '场域神磁', ladder: '研究者 ▸ 大师 ▸ 宗师 ▸ 大宗师 ▸ 圣师 ▸ 天师 ▸ 神师', note: '场域品阶与肉身境界分开计算；后期以场域融肉身踏入路尽。', keys: ['场域', '源天书', '神磁'], re: null },
    ],
  };
  function bodyModeOf(st) {
    if (state.ui.bodyMode !== 'auto') return state.ui.bodyMode;
    return ERAS[eraIndexOf(st)].body;
  }
  const BODY_REPRESENTATIVE = {dongtian:2, mijing:6, jiasuo:8};
  const BODY_TITLE = {dongtian:'洞天内景', mijing:'五秘境', jiasuo:'枷锁场域'};
  function cultivationMode(name) {
    if (/五秘境|遮天/.test(name)) return 'mijing';
    if (/洞天|原始骨文|以身为种|仙古|乱古/.test(name)) return 'dongtian';
    if (/枷锁|花粉|呼吸|阳间混元/.test(name)) return 'jiasuo';
    return '';
  }
  function countedNumber(raw) {
    if (typeof raw === 'number') return Number.isSafeInteger(raw) && raw >= 0 ? raw : null;
    const value = typeof raw === 'string' ? raw.trim().normalize('NFKC') : '';
    if (/^\d+$/.test(value)) {
      const n = Number(value);
      return Number.isSafeInteger(n) ? n : null;
    }
    if (!/^[零〇一二两三四五六七八九十百千]+$/.test(value)) return null;
    const place={十:10,百:100,千:1000};
    let sum=0, digit=0;
    for (const ch of value) { if (place[ch]) { sum+=(digit || 1)*place[ch]; digit=0; } else digit=CN_NUM[ch] || 0; }
    return sum+digit;
  }
  function namedCount(text, mode) {
    const num='([0-9零〇一二两三四五六七八九十百千]+)';
    const unit=mode==='dongtian' ? '(?:口|个|座)?洞天' : '(?:道|条|重|个)?枷锁';
    const before=new RegExp(num+unit), after=new RegExp((mode==='dongtian'?'洞天(?:数量|数|已开|开辟|已辟|[:：])':'(?:挣断|已断|冲破|解开|枷锁(?:数量|数|[:：]))')+'\\s*(?:为|[:：=])?\\s*'+num);
    for (const clause of S(text).normalize('NFKC').split(/[，,。；;｜|→]/)) {
      if (/(?:上限|尚余|剩余|将要|待开|待破|欲开|拟开|目标|尚需)/.test(clause)) continue;
      const hit=clause.match(after) || clause.match(before);
      if (hit) return countedNumber(hit[1]);
    }
    return null;
  }
  function bodyProgress(mode, st) {
    const here=eraIndexOf(st), era=ERAS[here].body===mode ? here : BODY_REPRESENTATIVE[mode];
    const cultivation=st?.主角?.修行 || {};
    const system=cultivation.主修体系 || cultivation.体系流派 || '';
    const primary=cultivationMode(system) || ERAS[here].body;
    const own=primary===mode;
    const records=isObj(cultivation.各体系境界记录) ? cultivation.各体系境界记录 : {};
    const candidates=Object.entries(records).filter(([key,value])=>cultivationMode(key)===mode && typeof value==='string' && value.trim());
    const preferred=own && records[system] ? system : ['原始骨文创法路','仙古三道仙气仙种法','乱古今世以身为种法','上古无诅咒五秘境法','上古无诅咒五秘境法','上古无诅咒五秘境法','后荒古破诅咒五秘境法','上古呼吸法与阳间混元路','后文明花粉场域新法'][era];
    const exact=candidates.find(([key])=>key===preferred);
    const matched=exact ? [exact] : (candidates.length===1 ? candidates : []);
    // 当前所修体系可从当前境界补读。跨系查看时只使用被浏览体系的记录。
    const realms=[...(own ? [cultivation.当前境界,cultivation.细分小阶] : []),...matched.map((entry)=>entry[1])].filter((v)=>typeof v==='string' && v.trim() && !/^(未录|未载|未知|待定|—)$/.test(v.trim()));
    const parts=BODY_PARTS[mode];
    let reached=-1;
    for (const realm of realms) {
      if (mode==='mijing') {
        const explicit=parts.findIndex(p=>realm.includes(p.name));
        if (explicit>=0) { reached=explicit; break; }
        if (/真仙|仙王|仙帝|路尽/.test(realm)) { reached=parts.length-1; break; }
      }
      parts.forEach((p,i)=>{if (p.re?.test(realm)) reached=Math.max(i,reached);});
      if (reached>=0) break;
    }
    const lit=Object.fromEntries(parts.map((p,i)=>[p.id,!!p.re && i<=reached]));
    const legacy=own && isObj(cultivation.洞天与仙气数) ? cultivation.洞天与仙气数 : {};
    const merged=mode==='dongtian' && realms.some(t=>!/(?:待|尚未|拟|欲|将要).{0,4}(?:合一|归一|唯一洞天)/.test(t) && /唯一洞天|洞天(?:已|悉数|最终)?(?:合一|归一|融为一)/.test(t));
    let count=null;
    if (mode!=='mijing') {
      count=countedNumber(legacy[mode==='dongtian'?'洞天数量':'挣断枷锁数']);
      if (count===null) for (const t of realms) { count=namedCount(t,mode); if (count!==null) break; }
    }
    if (mode==='dongtian') {
      lit.zhizungu=/至尊骨/.test(S(st?.主角?.体质?.名称)+S(st?.主角?.体质?.法则特性)+S(st?.主角?.血脉?.主血脉名称));
      if (merged || (count!==null && count>0)) lit.dongtian=true;
    }
    if (mode==='jiasuo') {
      lit.changyu=!!S(cultivation.场域或源术品阶).trim() && (own || matched.length>0);
      if (count!==null && count>0) lit.jiasuo=true;
    }
    let immortal=mode==='dongtian' ? countedNumber(legacy.仙气道数) : null;
    if (mode==='dongtian' && immortal===null) for (const t of realms) {
      const written=t.match(/([零〇一二两三四五六七八九十\d]+)道仙气/);
      if (written && !/(?:待修|欲修|尚需|目标)/.test(t)) { immortal=countedNumber(written[1]); break; }
    }
    const age=countedNumber(st?.主角?.骨龄);
    const young=era===2 && age!==null && age<18;
    const realmMinor=era===6 && (age===null ? st?.主角?.骨龄成年==='未成年' : age<18);
    return {mode,era,parts,reached,lit,count,merged,own,young,realmMinor,recorded:realms.length>0,
      rings:mode==='dongtian' ? (merged ? 1 : count) : null, broken:mode==='jiasuo' ? count : null,
      immortal};
  }
  function bodyGauge(prog) {
    const {mode,count,merged}=prog;
    if (mode==='mijing') return null;
    const caves=mode==='dongtian',total=caves?10:12;
    const status=merged?'merged':count===null?'missing':'known';
    const text=merged ? '唯一洞天 · 十洞天合一' : count===null ? (caves?'开启数未载':'挣断数未载') : (caves?'已开 '+count+' 口':'已断 '+count+' 道');
    const meter=h('div',{class:'zt-inner-progress',data:{mode,count:merged?'1':(count??''),state:status},'aria-label':text},
      h('div',{class:'zt-gauge-head'},h('strong',{text:caves?'洞天':'枷锁'}),h('span',{class:'zt-gauge-value',text})));
    const rack=h('div',{class:'zt-gauge-rack','aria-hidden':'true',style:{'--zt-gauge-cols':total}});
    if (merged) rack.appendChild(h('i',{class:'zt-merged-mark',data:{mark:'merged'}}));
    else if (count!==null) for(let i=0;i<total;i++) {
      const active=i<count, mark=caves ? (active?'open-cave':'quiet-cave') : (active?'broken-lock':'whole-lock');
      rack.appendChild(h('i',{class:active?'zt-lit':'',data:{mark}}));
    }
    if (rack.childElementCount) meter.appendChild(rack);
    if (!merged && count>total) meter.appendChild(h('small',{text:caves?'记录超过十口：'+count+' 口':'常见十二道之外，另断 '+(count-total)+' 道'}));
    if (prog.immortal!==null) meter.appendChild(h('small',{text:'仙气 '+prog.immortal+' 道'}));
    return meter;
  }
  function acu(part, lit, shapes, label) {
    const sel = state.ui.bodyPart === part.id;
    const pick = () => { rememberBodyPart(part.id); renderPanelBody(); };
    const g = s('g', { class: 'zt-acu' + (lit ? ' zt-lit' : '') + (sel ? ' zt-sel' : ''), tabindex: '0', role: 'button', 'aria-label': part.name + (lit ? '（已至）' : ''), on: { click: pick, keydown: (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); pick(); } } } }, shapes);
    if (label) {
      g.appendChild(s('path', { class: 'zt-bd-dash', d: 'M' + label.fx + ' ' + label.fy + ' L' + (label.x + (label.x < 150 ? 24 : -24)) + ' ' + (label.y - 4) }));
      g.appendChild(s('text', { class: 'zt-acu-t', x: label.x, y: label.y }, label.text || part.name));
    }
    return g;
  }
  function seatedFigure() {
    const petals = [];
    for (let x = 60; x <= 222; x += 27) petals.push(s('path', { class: 'zt-bd-thin', d: 'M' + x + ' 302 q9 -14 18 0' }));
    return s('g', { 'aria-hidden': 'true' },
      s('ellipse', { class: 'zt-bd-thin', cx: '150', cy: '302', rx: '108', ry: '14' }), petals,
      s('path', { class: 'zt-bd-line', d: 'M58 264 Q100 226 150 242 Q200 226 242 264 Q200 294 150 282 Q100 294 58 264 Z' }),
      s('path', { class: 'zt-bd-line', d: 'M108 112 Q150 94 192 112 Q206 156 190 214 L110 214 Q94 156 108 112 Z' }),
      s('path', { style: 'fill:none;stroke:var(--zt-ink2);stroke-width:1.2', d: 'M108 114 Q74 152 90 204 Q108 230 142 230 M192 114 Q226 152 210 204 Q192 230 158 230' }),
      s('ellipse', { class: 'zt-bd-line', cx: '150', cy: '231', rx: '13', ry: '6' }),
      s('circle', { class: 'zt-bd-line', cx: '150', cy: '60', r: '23' }));
  }
  const LIMBS = [[93, 152], [207, 152], [84, 266], [216, 266]];
  function polar(cx, cy, r, deg) { const a = (deg * Math.PI) / 180; return [cx + Math.cos(a) * r, cy + Math.sin(a) * r]; }
  function arcPath(cx, cy, r, a0, a1) {
    const p0 = polar(cx, cy, r, a0), p1 = polar(cx, cy, r, a1);
    return 'M' + p0[0].toFixed(1) + ' ' + p0[1].toFixed(1) + ' A' + r + ' ' + r + ' 0 ' + (Math.abs(a1 - a0) > 180 ? 1 : 0) + ' 1 ' + p1[0].toFixed(1) + ' ' + p1[1].toFixed(1);
  }
  function buildBodySvg(mode, prog) {
    const P = Object.fromEntries(BODY_PARTS[mode].map((p) => [p.id, p]));
    const svg = s('svg', { class: 'zt-body-svg', viewBox: '0 0 300 340', role: 'group', 'aria-label': '盘坐修士人体宇宙内景图' });
    const back = s('g'), front = s('g');
    svg.appendChild(back); svg.appendChild(seatedFigure()); svg.appendChild(front);
    if (mode === 'mijing') {
      const stars = [-90, -18, 54, 126, 198].map((d) => polar(150, 140, 30, d));
      front.appendChild(acu(P.hualong, prog.lit.hualong, [
        s('ellipse', { class: 'zt-acu-halo', cx: '150', cy: '140', rx: '11', ry: '50' }),
        s('path', { class: 'zt-acu-hit', d: 'M150 96 V184' }),
        s('path', { class: 'zt-acu-ln', d: 'M150 96 Q158 107 150 118 T150 140 T150 162 T150 184' }),
        [0, 4, 0, -4, 0, 4, 0, -4, 0].map((dx, k) => s('circle', { class: 'zt-acu-dot', cx: 150 + dx, cy: 96 + k * 11, r: '2.6' })),
      ], { x: 266, y: 204, fx: 156, fy: 178 }));
      front.appendChild(acu(P.daogong, prog.lit.daogong, [
        s('circle', { class: 'zt-acu-halo', cx: '150', cy: '140', r: '37' }),
        s('polygon', { class: 'zt-acu-ln', style: 'stroke-dasharray:2 3', points: stars.map((p) => p[0].toFixed(1) + ',' + p[1].toFixed(1)).join(' ') }),
        stars.map((p) => [s('circle', { class: 'zt-acu-hit', cx: p[0].toFixed(1), cy: p[1].toFixed(1), r: '6' }), s('circle', { class: 'zt-acu-dot', cx: p[0].toFixed(1), cy: p[1].toFixed(1), r: '4.2' })]),
      ], { x: 266, y: 130, fx: 181, fy: 131 }));
      front.appendChild(acu(P.lunhai, prog.lit.lunhai, [
        s('circle', { class: 'zt-acu-halo', cx: '150', cy: '198', r: '20' }),
        s('circle', { class: 'zt-acu-hit', cx: '150', cy: '198', r: '14' }),
        s('circle', { class: 'zt-acu-dot', cx: '150', cy: '198', r: '14' }),
        s('path', { class: 'zt-bd-thin', style: 'stroke:var(--zt-bg)', d: 'M139 196 q2.75 -3 5.5 0 t5.5 0 t5.5 0 t5.5 0 M139 202 q2.75 -3 5.5 0 t5.5 0 t5.5 0 t5.5 0' }),
      ], { x: 34, y: 204, fx: 134, fy: 199 }));
      front.appendChild(acu(P.siji, prog.lit.siji, LIMBS.map((p) => [
        s('circle', { class: 'zt-acu-halo', cx: p[0], cy: p[1], r: '10' }),
        s('circle', { class: 'zt-acu-hit', cx: p[0], cy: p[1], r: '8' }),
        s('circle', { class: 'zt-acu-dot', cx: p[0], cy: p[1], r: '5' }),
      ]), { x: 34, y: 154, fx: 87, fy: 152 }));
      front.appendChild(acu(P.xiantai, prog.lit.xiantai, [
        s('circle', { class: 'zt-acu-halo', cx: '150', cy: '56', r: '12' }),
        s('circle', { class: 'zt-acu-hit', cx: '150', cy: '56', r: '10' }),
        s('path', { class: 'zt-acu-ln', d: 'M140 56 Q150 47 160 56 Q150 65 140 56 Z' }),
        s('circle', { class: 'zt-acu-dot', cx: '150', cy: '56', r: '3.6' }),
      ], { x: 34, y: 60, fx: 139, fy: 56 }));
    } else if (mode === 'dongtian') {
      const rings = [];
      for (let i = 0; i < 10; i++) {
        const a = ((-90 + i * 36) * Math.PI) / 180;
        const cx = (150 + Math.cos(a) * 122).toFixed(1), cy = (164 + Math.sin(a) * 128).toFixed(1);
        const on = i < prog.rings;
        rings.push(s('circle', { class: 'zt-acu-hit', cx, cy, r: '12' }));
        rings.push(s('circle', { class: on ? 'zt-acu-ln' : 'zt-bd-dash', style: on ? 'stroke-width:2.2' : null, cx, cy, r: '12' }));
        if (on) rings.push(s('circle', { class: 'zt-acu-dot', cx, cy, r: '2.4' }));
      }
      back.appendChild(acu(P.dongtian, prog.rings > 0, [s('ellipse', { class: 'zt-acu-halo', cx: '150', cy: '164', rx: '122', ry: '128' }), rings], null));
      back.appendChild(s('text', { class: 'zt-acu-t', x: '150', y: '334' }, prog.merged ? '唯一洞天' : prog.rings===null ? '洞天开启数未载' : '已开 '+prog.rings+' 口洞天'));
      front.appendChild(acu(P.banxue, prog.lit.banxue, LIMBS.map((p) => [
        s('circle', { class: 'zt-acu-halo', cx: p[0], cy: p[1], r: '10' }),
        s('circle', { class: 'zt-acu-hit', cx: p[0], cy: p[1], r: '8' }),
        s('path', { class: 'zt-acu-dot', d: 'M' + p[0] + ' ' + (p[1] - 7) + ' q6 8 0 13 q-6 -5 0 -13 z' }),
      ]), { x: 50, y: 124, fx: 89, fy: 148 }));
      front.appendChild(acu(P.hualing, prog.lit.hualing, [
        s('circle', { class: 'zt-acu-halo', cx: '150', cy: '58', r: '15' }),
        s('circle', { class: 'zt-acu-hit', cx: '150', cy: '58', r: '11' }),
        s('circle', { class: 'zt-acu-ln', style: 'stroke-dasharray:2 3', cx: '150', cy: '58', r: '10' }),
        s('circle', { class: 'zt-acu-dot', cx: '150', cy: '58', r: '4.6' }),
        s('path', { class: 'zt-acu-ln', d: 'M124 150 h10 M128 158 h8 M166 150 h10 M164 158 h8 M126 172 h8 M166 172 h8' }),
      ], { x: 78, y: 40, fx: 140, fy: 54 }));
      front.appendChild(acu(P.zhizungu, prog.lit.zhizungu, [
        s('circle', { class: 'zt-acu-halo', cx: '150', cy: '134', r: '19' }),
        s('circle', { class: 'zt-acu-hit', cx: '150', cy: '134', r: '13' }),
        s('path', { class: 'zt-acu-dot', d: 'M146 122 q4 -5 8 0 v24 q-4 5 -8 0 z' }),
        s('path', { class: 'zt-acu-ln', d: 'M140 129 h20 M142 138 h16' }),
      ], { x: 226, y: 40, fx: 158, fy: 124 }));
      front.appendChild(acu(P.xianzhong, prog.lit.xianzhong, [
        s('circle', { class: 'zt-acu-halo', cx: '150', cy: '196', r: '21' }),
        s('circle', { class: 'zt-acu-hit', cx: '150', cy: '198', r: '14' }),
        s('path', { class: 'zt-acu-ln', d: 'M150 186 q-11 -8 -6 -20 M150 186 q0 -10 0 -22 M150 186 q11 -8 6 -20' }),
        s('path', { class: 'zt-acu-dot', d: 'M150 186 q11 12 0 24 q-11 -12 0 -24 z' }),
      ], { x: 150, y: 322, fx: 150, fy: 212 }));
    } else {
      const chain = [];
      for (let i = 0; i < 12; i++) {
        const a0 = -90 + i * 30 + 5, a1 = a0 + 20;
        if (i < prog.broken) {
          chain.push(s('path', { class: 'zt-acu-ln', style: 'stroke-width:3;stroke-linecap:round', d: arcPath(150, 162, 124, a0 - 2, a0 + 7) }));
          chain.push(s('path', { class: 'zt-acu-ln', style: 'stroke-width:3;stroke-linecap:round', d: arcPath(150, 162, 112, a0 + 12, a1 + 1) }));
        } else {
          chain.push(s('path', { class: 'zt-bd-thin', style: 'stroke:var(--zt-ink2);stroke-width:4.5;stroke-linecap:round', d: arcPath(150, 162, 118, a0, a1) }));
        }
      }
      back.appendChild(acu(P.jiasuo, prog.broken > 0, [s('circle', { class: 'zt-acu-halo', cx: '150', cy: '162', r: '132' }), s('circle', { class: 'zt-acu-hit', style: 'fill:none', cx: '150', cy: '162', r: '118' }), chain], null));
      back.appendChild(s('text', { class: 'zt-acu-t', x: '150', y: '334' }, prog.broken===null ? '枷锁挣断数未载' : '已断 '+prog.broken+' 道枷锁'));
      const field = 'M150 44 C74 92 74 232 150 280 M150 44 C40 108 40 216 150 280 M150 44 C226 92 226 232 150 280 M150 44 C260 108 260 216 150 280';
      back.appendChild(acu(P.changyu, prog.lit.changyu, [
        s('path', { class: 'zt-acu-hit', style: 'fill:none', d: field }),
        s('path', { class: 'zt-acu-ln', style: 'stroke-dasharray:1 4;stroke-linecap:round', d: field }),
        s('path', { class: 'zt-acu-halo', d: 'M150 40 C28 104 28 220 150 284 C272 220 272 104 150 40 Z' }),
      ], { x: 238, y: 300, fx: 214, fy: 232 }));
      front.appendChild(acu(P.yingzhao, prog.lit.yingzhao, [
        s('circle', { class: 'zt-acu-halo', cx: '150', cy: '60', r: '38' }),
        s('circle', { class: 'zt-acu-hit', cx: '150', cy: '56', r: '10' }),
        s('circle', { class: 'zt-acu-ln', style: 'stroke-dasharray:3 3', cx: '150', cy: '60', r: '32' }),
        s('circle', { class: 'zt-acu-dot', cx: '150', cy: '56', r: '4' }),
      ], { x: 62, y: 300, fx: 128, fy: 82 }));
      front.appendChild(acu(P.huxi, prog.lit.huxi, [
        s('circle', { class: 'zt-acu-halo', cx: '150', cy: '136', r: '22' }),
        s('circle', { class: 'zt-acu-hit', cx: '150', cy: '136', r: '15' }),
        s('path', { class: 'zt-acu-ln', d: 'M145 122 q-13 11 -5 28 M155 122 q13 11 5 28' }),
        s('circle', { class: 'zt-acu-dot', cx: '150', cy: '136', r: '4' }),
      ], { x: 250, y: 124, fx: 166, fy: 132 }));
      front.appendChild(acu(P.huafen, prog.lit.huafen, [
        s('circle', { class: 'zt-acu-halo', cx: '150', cy: '198', r: '19' }),
        s('circle', { class: 'zt-acu-hit', cx: '150', cy: '198', r: '13' }),
        [[143, 201], [150, 194], [157, 201]].map((p) => s('ellipse', { class: 'zt-acu-dot', cx: p[0], cy: p[1], rx: '3.2', ry: '4' })),
        s('path', { class: 'zt-acu-ln', style: 'stroke-dasharray:1 5;stroke-linecap:round', d: 'M134 186 q16 -10 32 0 M132 210 q18 10 36 0' }),
      ], { x: 50, y: 124, fx: 136, fy: 192 }));
    }
    return svg;
  }
  function pctOf(text) {
    const t = S(text);
    let m = /(\d+(?:\.\d+)?)\s*[%％]/.exec(t);
    if (m) return clamp(N(m[1]) / 100, 0, 1);
    m = /([一二两三四五六七八九十])成/.exec(t);
    if (m) return clamp(CN_NUM[m[1]] / 10, 0, 1);
    if (/纯血|圆满|完全|十足/.test(t)) return 1;
    if (/过半|半数|半血/.test(t)) return 0.5;
    return -1;
  }
  // 各点使用插画本身的百分比坐标，图片和控件随消息宽度同步缩放。
  const PAINTED_PLATES = {
    male: {
      src: __ztArt("cultivator"),
      points: { lunhai: [[50, 60.3]], daogong: [[50, 38]], siji: [[36.5, 65.2], [63.5, 65.2], [16, 76], [84, 76]], hualong: [[50, 48]], xiantai: [[50, 15.6]] },
      spine: 'M50 25 C51.5 30 48.5 35 50 40 S51.5 48 50 55',
    },
    female: {
      src: __ztArt("cultivator-female"),
      points: { lunhai: [[50, 60]], daogong: [[50, 38]], siji: [[38, 65.3], [62, 65.3], [15, 76.7], [85, 76.7]], hualong: [[50, 48]], xiantai: [[50, 15.4]] },
      spine: 'M50 27.4 C51 32 49 39 50 44 S51.1 55 50 62.5',
    },
    neutral: {
      src: __ztArt("cultivator-neutral"),
      points: { lunhai: [[50, 60.2]], daogong: [[50, 38.4]], siji: [[36.8, 64.8], [63.2, 64.8], [15.5, 76.5], [84.5, 76.5]], hualong: [[50, 48]], xiantai: [[50, 15.6]] },
      spine: 'M50 27.3 C51 32 49 39 50 44 S51.1 55 50 62.7',
    },
  };
  function paintedProfile(st) {
    const recorded = st?.主角?.性别;
    if (typeof recorded !== 'string') return 'neutral';
    const value = recorded.normalize('NFKC').trim().toLowerCase();
    if (['女', '女性', '女修', '女修士', '女人', '女子', '女士', '女生', '雌', '雌性', 'female', 'woman', 'f', '♀', '♀️'].includes(value)) return 'female';
    if (['男', '男性', '男修', '男修士', '男人', '男子', '男士', '男生', '雄', '雄性', 'male', 'man', 'm', '♂', '♂️'].includes(value)) return 'male';
    return 'neutral';
  }
  const VOLUME_BODY_ART = {
    'body-e2-young-male': {points:{"banxue":[[32.5,68.8]],"dongtian":[[89.5,30.9]],"hualing":[[68.4,53.4]],"zhizungu":[[51.3,53.1]],"xianzhong":[[50.9,71.7]]}},
    'body-e2-young-female': {points:{"banxue":[[30.8,68.9]],"dongtian":[[87.1,32.7]],"hualing":[[68.8,53.7]],"zhizungu":[[51.2,53.4]],"xianzhong":[[50.8,71.7]]}},
    'body-e2-young-neutral': {points:{"banxue":[[30.5,68.9]],"dongtian":[[86.6,32.3]],"hualing":[[68.1,53.5]],"zhizungu":[[50.2,53.1]],"xianzhong":[[50.5,71.8]]}},
    'body-e3-male': {points:{"xiantai":[[50,25]],"daogong":[[50,43.9]],"lunhai":[[50,70.8]],"hualong":[[50,56.8]],"siji":[[12.6,69.2],[87.1,69.2],[11.8,79.9],[89.1,79.9]]},spine:'M50 36.3 L50 65.2'},
    'body-e3-female': {points:{"xiantai":[[50,26]],"daogong":[[50,45.5]],"lunhai":[[50,70.7]],"hualong":[[50,56.5]],"siji":[[13.7,68.9],[86.2,68.9],[11.5,80.2],[89,80.2]]},spine:'M50 37.8 L50 65.7'},
    'body-e3-neutral': {points:{"xiantai":[[50,25.1]],"daogong":[[50,44.3]],"lunhai":[[50,70.5]],"hualong":[[50,55.9]],"siji":[[12.2,69.8],[87.8,69.8],[11.4,80],[88.9,80]]},spine:'M50 36.5 L50 65.2'},
    'body-e4-male': {points:{"xiantai":[[50,14.5]],"daogong":[[50,39.3]],"lunhai":[[50,63.4]],"hualong":[[50,50]],"siji":[[12.5,63],[86.6,63],[12,75.5],[88,75.5]]},spine:'M50 28.6 L50 60.9'},
    'body-e4-female': {points:{"xiantai":[[50,15.1]],"daogong":[[50,39.4]],"lunhai":[[50,63]],"hualong":[[50,50.5]],"siji":[[13.8,63.3],[86.4,63.3],[11.5,75.1],[88,75.1]]},spine:'M50 29.5 L50 60.3'},
    'body-e4-neutral': {points:{"xiantai":[[50,14.9]],"daogong":[[50,39]],"lunhai":[[50,63.1]],"hualong":[[50,50]],"siji":[[12.2,63.2],[87.5,63.2],[11.8,75.3],[88,75.3]]},spine:'M50 28.7 L50 60.4'},
    'body-e5-male': {points:{"xiantai":[[50,13.1]],"daogong":[[50,40]],"lunhai":[[50,65.9]],"hualong":[[50,52]],"siji":[[13.7,67],[86.3,67],[11.3,77.6],[88.2,77.6]]},spine:'M50 29.3 L50 62.7'},
    'body-e5-female': {points:{"xiantai":[[50,14]],"daogong":[[50,40.3]],"lunhai":[[50,66.3]],"hualong":[[50,52.3]],"siji":[[14,67.2],[86,67.2],[11,78],[89,78]]},spine:'M50 30.4 L50 63'},
    'body-e5-neutral': {points:{"xiantai":[[50,13.4]],"daogong":[[50,40.7]],"lunhai":[[50,65.9]],"hualong":[[50,52]],"siji":[[12.5,66.7],[86.7,66.7],[11.3,77.9],[88.4,77.9]]},spine:'M50 29.3 L50 62.7'},
    'body-e7-male': {points:{"huxi":[[50.52,25.11]],"jiasuo":[[33.57,24.13]],"huafen":[[51.05,45.96]],"yingzhao":[[49.83,8.73]],"changyu":[[90.73,56.55]]}},
    'body-e7-female': {points:{"huxi":[[50.09,25.66]],"jiasuo":[[35.15,25.44]],"huafen":[[50.62,45.96]],"yingzhao":[[49.91,10.15]],"changyu":[[89.28,56.44]]}},
    'body-e7-neutral': {points:{"huxi":[[49.83,25.44]],"jiasuo":[[33.74,24.89]],"huafen":[[50.87,46.07]],"yingzhao":[[50,9.5]],"changyu":[[89.86,56.11]]}},
    'body-e8-male': {points:{"huxi":[[48.86,27.84]],"jiasuo":[[33.8,25.55]],"huafen":[[49.39,42.47]],"yingzhao":[[49.39,11.03]],"changyu":[[92.82,54.59]]}},
    'body-e8-female': {points:{"huxi":[[50,28.17]],"jiasuo":[[38.07,26.86]],"huafen":[[50.18,42.9]],"yingzhao":[[49.82,13.32]],"changyu":[[92.11,55.02]]}},
    'body-e8-neutral': {points:{"huxi":[[51.05,28.06]],"jiasuo":[[37.76,26.64]],"huafen":[[50.87,42.9]],"yingzhao":[[50.87,11.24]],"changyu":[[93.36,53.71]]}},
    'body-e0-male': {points:{"banxue":[[24.6,61.6]],"dongtian":[[82.3,22.7]],"hualing":[[64.3,45.8]],"zhizungu":[[50.6,40.4]],"xianzhong":[[52.3,62.6]]}},
    'body-e0-female': {points:{"banxue":[[23.7,54.4]],"dongtian":[[81.4,23.6]],"hualing":[[62.5,46]],"zhizungu":[[50.3,41.5]],"xianzhong":[[50.7,63.5]]}},
    'body-e0-neutral': {points:{"banxue":[[22.6,56.1]],"dongtian":[[84.3,23.5]],"hualing":[[64.4,47]],"zhizungu":[[50.2,41.7]],"xianzhong":[[50.8,62.5]]}},
    'body-e1-male': {points:{"banxue":[[75.1,60.5]],"dongtian":[[87,37.8]],"hualing":[[35.4,47.2]],"zhizungu":[[49.8,39.8]],"xianzhong":[[51.2,62]]}},
    'body-e1-female': {points:{"banxue":[[76.6,60.5]],"dongtian":[[86.6,36.9]],"hualing":[[36.3,47.8]],"zhizungu":[[49.9,40.2]],"xianzhong":[[52.2,62.6]]}},
    'body-e1-neutral': {points:{"banxue":[[74.6,61.1]],"dongtian":[[85.6,36.8]],"hualing":[[35.1,47.6]],"zhizungu":[[50.3,40.3]],"xianzhong":[[50.9,62.3]]}},
    'body-e2-male': {points:{"banxue":[[25.5,65.6]],"dongtian":[[88.7,30.2]],"hualing":[[72.9,46.1]],"zhizungu":[[51.1,46.5]],"xianzhong":[[51.6,65.8]]}},
    'body-e2-female': {points:{"banxue":[[24.4,65.1]],"dongtian":[[88.2,34.3]],"hualing":[[72.6,47.4]],"zhizungu":[[50.1,47.2]],"xianzhong":[[50.1,65.4]]}},
    'body-e2-neutral': {points:{"banxue":[[25,64.5]],"dongtian":[[88.2,33.5]],"hualing":[[72.4,46.4]],"zhizungu":[[50.2,45.6]],"xianzhong":[[50.5,66]]}},
  };
  const PAINTED_LABELS = { lunhai:[12,58], daogong:[83,35], siji:[11,65], hualong:[86,48], xiantai:[19,16] };
  const E6_REALM_ART = {
    'e6-siji-male': {points:{"lunhai":[[54.12,42.79]],"daogong":[[54.99,29.15]],"siji":[[9.81,11.79],[90.54,30.02],[22.77,65.72],[81.61,67.58]],"hualong":[[54.82,34.06]],"xiantai":[[48.51,16.59]]},spine:'M53.24 22.82 L54.29 26.75 L54.99 29.15 L54.82 34.06 L54.99 37.55 L54.12 42.36'},
    'e6-siji-female': {points:{"lunhai":[[54.56,43.01]],"daogong":[[52.63,27.51]],"siji":[[15.61,9.61],[90.53,31.66],[27.72,65.83],[74.56,67.58]],"hualong":[[53.51,32.75]],"xiantai":[[48.25,15.07]]},spine:'M50 22.82 L51.58 25.22 L52.63 27.51 L53.51 32.75 L53.86 37.45 L54.56 42.69'},
    'e6-siji-neutral': {points:{"lunhai":[[53.85,43.34]],"daogong":[[53.15,26.75]],"siji":[[11.71,11.9],[91.43,25.87],[26.75,65.83],[76.22,65.94]],"hualong":[[53.67,32.53]],"xiantai":[[50,13.65]]},spine:'M50.52 21.18 L51.92 24.02 L53.15 26.75 L53.67 32.53 L53.85 38.21 L53.85 43.01'},
    'e6-hualong-male': {points:{"lunhai":[[50.79,42.47]],"daogong":[[43.43,21.51]],"siji":[[16.64,41.05],[82.66,40.94],[33.1,72.27],[65.15,72.05]],"hualong":[[50.96,26.31]],"xiantai":[[50.61,7.42]]},spine:'M49.91 12.99 L50.09 14.96 L50.44 17.25 L50.79 19.76 L50.96 22.93 L51.14 26.31 L51.14 30.02 L50.96 33.84 L50.79 38.54'},
    'e6-hualong-female': {points:{"lunhai":[[53.77,43.67]],"daogong":[[45.18,23.03]],"siji":[[20.67,40.83],[82.31,40.94],[31.35,73.14],[62,71.4]],"hualong":[[53.42,28.38]],"xiantai":[[50.26,9.06]]},spine:'M52.54 15.07 L52.71 17.25 L53.06 19.54 L53.24 22.05 L53.42 25.11 L53.59 28.38 L53.77 31.77 L53.59 35.81 L53.59 39.74'},
    'e6-hualong-neutral': {points:{"lunhai":[[51.41,44.24]],"daogong":[[45.76,21.71]],"siji":[[20.61,40.91],[80.91,40.65],[36.36,75.02],[65.96,74.26]],"hualong":[[51.52,28.7]],"xiantai":[[50.61,7.99]]},spine:'M51.01 15.54 L51.21 17.5 L51.31 19.82 L51.41 22.47 L51.41 25.49 L51.52 28.7 L51.62 31.97 L51.62 35.75 L51.72 40.53'},
    'e6-lunhai-male': {points:{"lunhai":[[50.39,60.44]],"daogong":[[50.08,35.48]],"siji":[[12.52,59.21],[89.03,59.21],[15.46,74.41],[83.77,74.78]],"hualong":[[50.08,47.84]],"xiantai":[[49.77,12.73]]},spine:'M49.92 25.96 L50.39 64.4'},
    'e6-lunhai-female': {points:{"lunhai":[[50.39,61.56]],"daogong":[[49.92,36.96]],"siji":[[12.83,61.19],[87.79,61.31],[15.61,73.55],[84.39,74.66]],"hualong":[[50.23,48.33]],"xiantai":[[50.23,14.59]]},spine:'M50.23 26.45 L50.39 66.25'},
    'e6-lunhai-neutral': {points:{"lunhai":[[49.92,62.05]],"daogong":[[49.46,37.33]],"siji":[[13.91,60.94],[88.56,62.42],[15.61,75.53],[85.47,76.64]],"hualong":[[49.92,48.58]],"xiantai":[[49.46,13.35]]},spine:'M49.61 27.07 L50.08 66.75'},
    'e6-daogong-male': {points:{"lunhai":[[50.23,71.57]],"daogong":[[50.23,43.26]],"siji":[[11.28,66.13],[89.34,67],[16.85,79.98],[84.08,79.6]],"hualong":[[50.39,56.12]],"xiantai":[[49.92,12.98]]},spine:'M50.23 25.22 L50.23 72.68'},
    'e6-daogong-female': {points:{"lunhai":[[50.08,73.18]],"daogong":[[50.54,44.87]],"siji":[[13.29,66.13],[88.72,67.61],[16.85,79.73],[83.62,80.59]],"hualong":[[50.39,57.48]],"xiantai":[[49.92,14.46]]},spine:'M49.77 26.7 L50.23 74.29'},
    'e6-daogong-neutral': {points:{"lunhai":[[49.61,73.3]],"daogong":[[49.92,44.5]],"siji":[[10.82,68.48],[90.57,68.36],[15.46,80.47],[84.7,81.46]],"hualong":[[49.77,57.6]],"xiantai":[[49.61,13.23]]},spine:'M49.61 25.83 L49.92 74.78'},
    'e6-xiantai-male': {points:{"xiantai":[[50.2,38.4]],"daogong":[[51,58.8]],"lunhai":[[50.9,78.6]],"hualong":[[50.9,66.7]],"siji":[[19.5,79.1],[83.3,79.4],[13.5,88.9],[87.6,89]]},spine:'M49.5 49.9 L51 73.2'},
    'e6-xiantai-female': {points:{"xiantai":[[50.3,38.1]],"daogong":[[49.8,58.2]],"lunhai":[[50.3,77.8]],"hualong":[[50,66.3]],"siji":[[19.7,79.2],[81.8,79],[13.7,88.3],[87.9,88.5]]},spine:'M49.8 48.8 L50 73.1'},
    'e6-xiantai-neutral': {points:{"xiantai":[[49.8,37.9]],"daogong":[[50.1,58]],"lunhai":[[50.2,78.1]],"hualong":[[50.1,66.4]],"siji":[[21.1,79.1],[81.9,79.2],[13.2,88.9],[88.5,89]]},spine:'M49.9 48.7 L50.2 72.9'},
  };
  const REALM_ANATOMY = {lunhai:'脐下轮海',daogong:'胸中五藏',siji:'双臂与双腿',hualong:'脊骨九变',xiantai:'眉心元神'};
  function realmMarginLabels(points) {
    const positions={};
    const offsets={xiantai:0,daogong:-4,hualong:4,siji:9,lunhai:-6};
    for (const side of [0,100]) {
      const names=Object.keys(PAINTED_LABELS).filter(id=>(PAINTED_LABELS[id][0]<50 ? 0 : 100)===side);
      const rows=names.map(id=>({id,y:clamp(points[id][0][1]+offsets[id],6,94)})).sort((a,b)=>a.y-b.y);
      for(let i=1;i<rows.length;i++) rows[i].y=Math.max(rows[i].y,rows[i-1].y+8);
      rows[rows.length-1].y=Math.min(94,rows[rows.length-1].y);
      for(let i=rows.length-2;i>=0;i--) rows[i].y=Math.min(rows[i].y,rows[i+1].y-8);
      for(const row of rows) positions[row.id]=[side,row.y];
    }
    return positions;
  }
  function bodyPlateCandidates(prog, selected, requested) {
    const profile=prog.realmMinor ? 'neutral' : requested;
    const profiles=profile==='neutral' ? [profile] : [profile,'neutral'];
    const result=[];
    if (prog.era===6) {
      for (const type of profiles) {
        const file='e6-'+selected.id+'-'+type;
        if (E6_REALM_ART[file]) result.push({profile:type,source:'realm',src:__ztArt(file),...E6_REALM_ART[file]});
      }
      for (const type of profiles) result.push({profile:type,source:'base',...PAINTED_PLATES[type]});
    } else {
      for (const type of profiles) {
        const file='body-e'+prog.era+(prog.young?'-young':'')+'-'+type;
        if (VOLUME_BODY_ART[file]) result.push({profile:type,source:'volume',src:__ztArt(file),...VOLUME_BODY_ART[file]});
      }
    }
    return result;
  }
  const BODY_SHORT = {banxue:'搬血',dongtian:'洞天',hualing:'化灵',zhizungu:'骨文',xianzhong:'仙种',
    huxi:'呼吸',jiasuo:'枷锁',huafen:'花粉',yingzhao:'映照',changyu:'场域'};
  // 连续楼层刷新或点击部位时共用短暂的失败记录，避免断图反复闪回。
  const bodyArtRetryAfter = new Map();
  function realmBrowseScope(st) {
    return JSON.stringify([chatIdOf(),eraIndexOf(st),st?.主角?.roleId || '',st?.主角?.姓名 || '']);
  }
  function rememberBodyPart(id) {
    state.ui.bodyPart=id;
    const mode=bodyModeOf(state.stat), native=ERAS[eraIndexOf(state.stat)];
    if (mode==='mijing' && (native.id==='E6' || native.body!=='mijing')) {
      state.ui.e6Browsing={scope:realmBrowseScope(state.stat),part:id};
    }
  }
  function openMijingPart(id) {
    if (!state.mounted || !state.stat || !BODY_PARTS.mijing.some(part=>part.id===id)) return false;
    if (bodyModeOf(state.stat)!=='mijing') state.ui.bodyMode='mijing';
    rememberBodyPart(id);
    if (state.open && state.tab==='body') { renderPanelBody(true); return true; }
    return openTab('body');
  }
  function choosePaintedPart(part, source) {
    const keepFocus = D.activeElement === source;
    rememberBodyPart(part.id);
    renderPanelBody();
    if (keepFocus) els.body.querySelector('[data-zt-pick="' + source.dataset.ztPick + '"]')?.focus({ preventScroll: true });
  }
  function buildPaintedPlate(prog, selected, requested, candidates=bodyPlateCandidates(prog,selected,requested), start=0) {
    const {mode,era}=prog;
    let i=start;
    while (i<candidates.length && (bodyArtRetryAfter.get(candidates[i].src) || 0)>Date.now()) i++;
    const plate=candidates[i], realmArt=era===6 ? selected.id : null;
    const ratio=[.8,.8,.8,.498,.498,.665,.8,.623,.623][era];
    const figure=h('figure',{class:'zt-anatomy-plate',style:{'--zt-plate-ratio':ratio},data:{mode,'art-era':'E'+era,'age-stage':prog.young || prog.realmMinor?'young':'standard',
      'requested-profile':requested,'plate-profile':plate?.profile || 'diagram','art-source':plate?.source || 'diagram','realm-art':realmArt}});
    if (!plate) {
      figure.appendChild(buildBodySvg(mode,prog));
      return figure;
    }
    const source=plate.src;
    const img=h('img',{src:source,alt:ERAS[era].code+' · '+(realmArt ? selected.name+'，'+REALM_ANATOMY[selected.id] : BODY_TITLE[mode])+'图解'});
    img.addEventListener('load',()=>{ if(img.naturalHeight) figure.style.setProperty('--zt-plate-ratio',String(img.naturalWidth/img.naturalHeight)); },{once:true});
    img.addEventListener('error', () => {
      if (!figure.isConnected || !els.body?.contains(figure)) return;
      bodyArtRetryAfter.set(source,Date.now()+12000);
      const focused = figure.contains(D.activeElement) && D.activeElement.dataset.ztPick;
      figure.replaceWith(buildPaintedPlate(prog,selected,requested,candidates,i+1));
      if (focused) (els.body.querySelector('[data-zt-pick="'+W.CSS.escape(focused)+'"]') || els.body.querySelector('[data-zt-pick="text-'+selected.id+'"]'))?.focus({preventScroll:true});
    }, { once: true });
    figure.appendChild(img);
    const spineLine = plate.spine;
    const paths = s('svg', { class: 'zt-anatomy-paths', viewBox: '0 0 100 100', preserveAspectRatio: 'none', 'aria-hidden': 'true' });
    if (spineLine) paths.append(
      s('path', { d: spineLine, fill: 'none', stroke: selected.id === 'hualong' ? '#943e29' : '#705c3e', 'stroke-width': selected.id === 'hualong' ? '2' : '1', 'stroke-dasharray': '3 2', 'vector-effect': 'non-scaling-stroke' }),
      s('path', { d: spineLine, fill: 'none', stroke: 'transparent', 'stroke-width': '15', 'vector-effect': 'non-scaling-stroke',
        style: 'pointer-events:stroke;cursor:pointer', on: { click: (e) => choosePaintedPart(BODY_PARTS.mijing.find((part) => part.id === 'hualong'), e.currentTarget) } }));
    figure.appendChild(paths);
    const labels=realmArt ? realmMarginLabels(plate.points) : mode==='mijing' ? PAINTED_LABELS : mode==='dongtian' ? {
      banxue:[era===1?88:11,70],dongtian:[74,13],hualing:[era===1?12:87,48],zhizungu:[14,31],xianzhong:[76,78],
    } : {huxi:[84,30],jiasuo:[13,23],huafen:[15,51],yingzhao:[23,9],changyu:[83,74]};
    for (const part of prog.parts) {
      const [lx,ly]=labels[part.id];
      const [px, py] = plate.points[part.id][0];
      paths.appendChild(s('polyline', { points: lx + ',' + ly + ' ' + (lx < px ? lx + 8 : lx - 8) + ',' + ly + ' ' + px + ',' + py,
        fill: 'none', stroke: part.id === selected.id ? '#954537' : '#7b6b52', 'stroke-width': '.8', 'vector-effect': 'non-scaling-stroke', 'pointer-events': 'none' }));
      figure.appendChild(h('button', { type: 'button', tabindex: '-1', class: 'zt-anatomy-label', style: { left: lx + '%', top: ly + '%' },
        data: { 'zt-pick': 'label-' + part.id, edge:lx<50?'left':'right' }, 'aria-label':part.name, 'aria-pressed': String(part.id === selected.id), on: { click: (e) => choosePaintedPart(part, e.currentTarget) } }, BODY_SHORT[part.id] || part.name));
      plate.points[part.id].forEach(([x, y], i) => {
        const location = part.id === 'siji' ? ['左侧手臂', '右侧手臂', '左侧膝部', '右侧膝部'][i] : '';
        const label = part.name + (location ? ' · ' + location : '');
        figure.appendChild(h('button', {
          type: 'button', class: 'zt-anatomy-point', style: { left: x + '%', top: y + '%' }, title: label,
          data: { part: part.id, 'zt-pick': 'point-' + part.id + '-' + i }, 'aria-label': label,
          'aria-pressed': String(part.id === selected.id),
          on: { click: (e) => choosePaintedPart(part, e.currentTarget) },
        }));
      });
    }
    if (!realmArt || plate.source==='base') figure.appendChild(h('figcaption',{class:'zt-anatomy-caption',
      text:realmArt ? '基础内景图' : ERAS[era].code+' · '+(BODY_SHORT[selected.id] || selected.name)}));
    return figure;
  }
  function renderBodyTab(root) {
    const st = state.stat;
    if (!st) { root.appendChild(h('div', { class: 'zt-empty', text: '道籍未立。请先在 0 楼五色祭坛落笔入世，内景图随后显现。' })); return; }
    addCls(root, 'zt-body--inner');
    const mode = bodyModeOf(st);
    const prog = bodyProgress(mode, st);
    const parts = BODY_PARTS[mode];
    if (prog.era===6) {
      if (state.ui.e6Browsing?.scope!==realmBrowseScope(st)) state.ui.e6Browsing=null;
      state.ui.bodyPart=state.ui.e6Browsing?.part || parts[Math.max(0,prog.reached)].id;
    }
    if (!parts.some((p) => p.id === state.ui.bodyPart)) state.ui.bodyPart = (parts[Math.max(0, prog.reached)] || parts[0]).id;
    const cur = parts.find((p) => p.id === state.ui.bodyPart);
    // 左翼：种族 / 血脉 / 体质三方拓片
    const race = isObj(get(st, '主角.种族', null)) ? get(st, '主角.种族', {}) : {};
    const blood = isObj(get(st, '主角.血脉', null)) ? get(st, '主角.血脉', {}) : {};
    const phys = isObj(get(st, '主角.体质', null)) ? get(st, '主角.体质', {}) : {};
    const bp = pctOf(blood.浓度与觉醒阶位);
    const reminders = asArr(st.脚本提醒).map(S).join(' ');
    const guard = /护主|帝兵|祖器/.test(S(blood.祖血神通与共鸣));
    const press = /压制|天心|道痕/.test(S(blood.血脉桎梏与冲突)) || /天心压制/.test(reminders);
    const left = h('div', { class: 'zt-stack' },
      plq('种族拓片', S(race.族系大类), kv([['名称', race.名称], ['族系大类', race.族系大类], ['本源天赋', race.本源形态与种族天赋], ['寿元化形', race.寿元与化形特性]])),
      plq('血脉拓片', S(blood.血脉品阶),
        kv([['主血脉', blood.主血脉名称], ['副血 / 混血', blood.副血脉或混血源], ['血脉品阶', blood.血脉品阶], ['浓度觉醒', blood.浓度与觉醒阶位]]),
        bp >= 0 ? h('div', { class: 'zt-blood-gauge' },
          h('div', { class: 'zt-blood-head' }, h('span', { text: '血脉浓度尺度' }), h('b', { text: Math.round(bp * 100) + '%' })),
          ticks(bp, 10)) : null,
        h('div', { class: 'zt-chips' }, guard ? chip('祖器护主', 'gold') : null, press ? chip('先祖天心压制', 'warn') : null),
        kv([['祖血神通', blood.祖血神通与共鸣], ['桎梏冲突', blood.血脉桎梏与冲突]])),
      plq('体质拓片', S(phys.源流品阶), kv([['名称', phys.名称], ['源流品阶', phys.源流品阶], ['法则特性', phys.法则特性], ['异象', phys.异象], ['桎梏代价', phys.桎梏与代价]])));
    // 中轴：内景图 + 详情匣
    const sutras = asArr(st.主角?.主修经文 ?? st.主角?.修行?.主修经文).map(S).filter(Boolean);
    const hit = sutras.filter((x) => cur.keys.some((k) => x.includes(k)));
    const modeRow = h('div', { class:'zt-anatomy-modes', role:'group', 'aria-label':'内景图样式' }, BODY_MODES.map(([id, label]) =>
      h('button', { type: 'button', class: 'zt-chip' + (state.ui.bodyMode === id ? ' zt-on' : ''), data: { mode: id }, 'aria-pressed': String(state.ui.bodyMode === id), on: { click: (e) => {
        const keepFocus = D.activeElement === e.currentTarget;
        state.ui.bodyMode = id; state.ui.bodyPart = ''; state.ui.e6Browsing=null; renderPanelBody();
        if (keepFocus) els.body.querySelector('[data-mode="' + id + '"]')?.focus({ preventScroll: true });
      } } }, label)));
    const actualRealm = S(get(st, '主角.修行.当前境界', '')) || '未载';
    const rawEnergy=st.主角?.资源状态?.神力或精气;
    const energy=(typeof rawEnergy==='number' || (typeof rawEnergy==='string' && rawEnergy.trim()!=='')) && Number.isFinite(Number(rawEnergy)) ? Number(rawEnergy) : null;
    const years=countedNumber(st.主角?.骨龄);
    const bodyVitals = h('div', { class:'zt-body-vital-summary', 'aria-label':'神力与寿元' },
      h('span', { text: energy==null ? '神力未载' : '神力 ' + Math.round(clamp(N(energy),0,100)) + '%' }),
      h('span', { text: years==null ? '骨龄未载' : '骨龄 ' + fmtNum(years) + ' 载' }),
      h('span', { text: get(st,'主角.寿元上限',0)>0 ? '寿元 ' + fmtNum(get(st,'主角.寿元上限',0)) + ' 载' : '寿元未载' }),
      S(get(st,'主角.修行.常态战力档','')) ? h('span',{text:'战力 ' + cleanRankLabel(get(st,'主角.修行.常态战力档',''))}) : null);
    const e6=prog.era===6;
    const partList=h('div',{class:e6?'zt-part-list zt-five-realm-tabs':'zt-part-list',role:'group','aria-label':'查看内景部位'},
      parts.map(p=>h('button',{type:'button',data:{part:p.id,'zt-pick':'text-'+p.id},'aria-pressed':String(p.id===cur.id),
        'aria-label':p.name,title:p.name,on:{click:e=>choosePaintedPart(p,e.currentTarget)}},BODY_SHORT[p.id] || p.name)));
    const center = h('div', {class:'zt-anatomy-page',data:{mode,'art-era':'E'+prog.era}},
      h('div', {class: 'zt-realm-header'},
        e6 ? h('h3',{class:'zt-realm-title zt-part-heading zt-e6-title','aria-live':'polite'},h('small',{text:'正在查看'}),
          cur.name,h('span',{class:'zt-realm-locus',text:REALM_ANATOMY[cur.id]})) : h('h3',{class:'zt-realm-title',text:ERAS[prog.era].code+' · '+BODY_TITLE[mode]}),
        h('div', {class: 'zt-realm-current'}, '当前境界', h('strong', {text: actualRealm}))),
      bodyVitals,h('div',{class:'zt-body-tools'},modeRow),
      h('div',{class:e6?'zt-anatomy-spread zt-e6-spread':'zt-anatomy-spread'},e6 ? partList : null,
        h('div',{class:'zt-inner-plate-stack'},bodyGauge(prog),buildPaintedPlate(prog,cur,paintedProfile(st))),
        h('section', {class:'zt-anatomy-read','aria-label':BODY_TITLE[mode]+'图解'},
          e6 ? null : partList,
          e6 ? null : h('h4',{class:'zt-part-heading','aria-live':'polite'},h('small',{text:'正在查看'}),cur.name),
          h('div', {text: cur.ladder}), h('p', {class: 'zt-part-note', text: cur.note}),
          kv([['修行进度', prog.lit[cur.id] ? (cur.id==='zhizungu' || cur.id==='changyu' ? '已有记录' : '已至此境') : (prog.recorded ? '未见此项修成记录' : '本体系未载')],
            [e6 && !hit.length ? '角色主修经文' : '主修经文', (hit.length ? hit : sutras).join('、') || '尚无'],
            ['下一道坎', S(get(st, '主角.修行.下一道坎', ''))],
            ['气血', S(get(st, '主角.气血枯荣态', ''))],
            ['场域 / 源术', S(get(st, '主角.修行.场域或源术品阶', ''))]].filter(([,value]) => value)),
          h('div', { class: 'zt-chips zt-gap' }, asArr(get(st, '主角.资源状态.道伤与负面状态', [])).filter(Boolean).map((x) => chip(x, 'warn')))))
    );
    // 右翼：九秘九宫、命盘罗盘、源与重宝
    const techniques = asArr(st.主角?.掌握秘术与宝术 ?? st.主角?.修行?.掌握秘术与九秘).map(S).filter(Boolean);
    const arts = techniques.concat(sutras).join('|');
    const jiu = h('div', { class: 'zt-jiu', role: 'list', 'aria-label': '九秘九宫格' }, NINE_SECRETS.map(([z, use]) => {
      const on = new RegExp(z + '字秘|九秘[·・:：之]?' + z + '|' + z + '秘').test(arts);
      return h('div', { class: 'zt-jiu-c' + (on ? ' zt-on' : ''), role: 'listitem', title: z + '字秘 · ' + use + (on ? '（已悟）' : '（未悟）') }, h('span', { class: 'zt-jiu-z', text: z }), h('span', { class: 'zt-jiu-s', text: use }));
    }));
    const traits = isObj(get(st, '主角.气运.词条', null)) ? get(st, '主角.气运.词条', {}) : {};
    const tNames = Object.keys(traits).filter((k) => isObj(traits[k]));
    if (!tNames.includes(state.ui.traitSel)) state.ui.traitSel = tNames[0] || '';
    const quota = traitQuota(st);
    const slotCount = quota.sandbox ? Math.max(8, tNames.length) : quota.maxSlots;
    const quotaText = quota.sandbox ? (tNames.length + ' / 不限') : (tNames.length + ' / ' + quota.maxSlots);
    const pan = s('svg', { class: 'zt-pan-svg', viewBox: '0 0 200 200', role: 'group', 'aria-label': '天书命盘罗盘' },
      s('circle', { class: 'zt-pan-ring', cx: '100', cy: '100', r: '94' }), s('circle', { class: 'zt-pan-ring', cx: '100', cy: '100', r: '48', 'stroke-dasharray': '2 4' }),
      s('text', { class: 'zt-pan-c', x: '100', y: '92' }, quota.bracket), s('text', { class: 'zt-pan-c', x: '100', y: '110' }, quotaText));
    for (let i = 0; i < slotCount; i++) {
      const p = polar(100, 100, slotCount > 12 ? 75 : 71, -90 + i * (360 / slotCount));
      const slotR = slotCount > 12 ? 12 : slotCount > 8 ? 14 : 16;
      const name = tNames[i];
      if (!name) { pan.appendChild(s('circle', { class: 'zt-pan-ring', cx: p[0].toFixed(1), cy: p[1].toFixed(1), r: String(slotR), 'stroke-dasharray': '2 3' })); continue; }
      const t = traits[name];
      const tier = S(t.品阶) || '白';
      const dim = /压制|已化解/.test(S(t.状态));
      const pickT = () => { state.ui.traitSel = name; renderPanelBody(); };
      pan.appendChild(s('g', { class: 'zt-pan-slot' + (state.ui.traitSel === name ? ' zt-sel' : ''), tabindex: '0', role: 'button', 'aria-label': tier + '阶 ' + name, style: dim ? 'opacity:.45' : null, on: { click: pickT, keydown: (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); pickT(); } } } },
        s('circle', { cx: p[0].toFixed(1), cy: p[1].toFixed(1), r: String(slotR + 1), fill: TIER_COLOR[tier] || TIER_COLOR.白 }),
        s('text', { x: p[0].toFixed(1), y: p[1].toFixed(1), fill: /厄|绝|紫|红/.test(tier) ? '#FFFFFF' : '#16130C', style: slotCount > 12 ? 'font-size:11px' : null }, tier)));
    }
    const tSel = traits[state.ui.traitSel];
    const bag = isObj(get(st, '主角.行囊重宝', null)) ? get(st, '主角.行囊重宝', {}) : {};
    const bagNames = Object.keys(bag).filter((k) => isObj(bag[k]));
    const right = h('div', { class: 'zt-stack' },
      ERAS[eraIndexOf(st)].body==='mijing' && (eraIndexOf(st)===6 || jiu.querySelector('.zt-on')) ? plq('九秘九宫','临兵斗者皆数组前行',jiu) : null,
      techniques.length || sutras.length ? plq('经文与秘术',null,kv([
        ...(sutras.length ? [['主修经文',sutras.join('、')]] : []),
        ...(techniques.length ? [['掌握秘术',techniques.join('、')]] : []),
      ])) : null,
      plq('天书命盘', S(get(st, '主角.气运.结局', '')) || null, pan,
        tSel ? h('div', { class: 'zt-trait-detail-box' },
          h('div', { class: 'zt-row' }, h('b', { text: state.ui.traitSel }), chip(S(tSel.品阶) + '阶', /厄|绝/.test(S(tSel.品阶)) ? 'warn' : 'gold'), chip(S(tSel.状态) || '生效中')),
          kv([['效果', tSel.效果摘要], ['化解 / 晋阶', tSel.化解或晋阶条件], ['进度', tSel.进度]]),
          isObj(tSel.死劫) ? h('div', { class: 'zt-warn-t zt-small', text: '死劫：' + S(tSel.死劫.条件) + ' · 劫兆' + (S(tSel.死劫.劫兆) || '未显') + (tSel.倒计时年数 != null ? ' · 余 ' + fmtNum(tSel.倒计时年数) + ' 载' : '') }) : null)
          : h('div', { class: 'zt-dim zt-small', text: '命盘尚无词条。' })),
      plq('源与重宝匣', '纯净源 ' + fmtNum(get(st, '主角.纯净源折算储备斤数', 0)) + ' 斤',
        bagNames.length ? bagNames.map((k) => {
          const it = bag[k];
          const lv = clamp(Math.round(N(it.遮蔽天机等级, 0)), 0, 4);
          return h('div', { class: 'zt-bag-item' },
            h('div', { class: 'zt-row' }, h('b', { text: k }), S(it.品阶) ? chip(it.品阶) : null, chip((S(it.形态) || '整器') + ' ×' + fmtNum(N(it.数量, 1))), lv > 0 ? chip('遮天' + cnLevel(lv), 'gold') : null),
            S(it.状态与催动代价) ? h('div', { class: 'zt-dim zt-small', text: it.状态与催动代价 }) : null);
        }) : h('div', { class: 'zt-dim zt-small', text: '行囊暂无重宝。' }),
        S(get(st, '主角.低阶消耗品归并摘要', '')) ? h('div', { class: 'zt-dim zt-small zt-gap', text: '杂项：' + S(get(st, '主角.低阶消耗品归并摘要', '')) }) : null));
    const relicKeys={'种族拓片':'race','血脉拓片':'blood','体质拓片':'physique','九秘九宫':'secrets','天书命盘':'fate','源与重宝匣':'treasure'};
    for (const section of [...left.children,...right.children]) {
      const title=section.querySelector('h3')?.firstChild?.textContent;
      if (relicKeys[title]) setData(section, 'inner-relic', relicKeys[title]);
    }
    for (const [key,data] of [['race',race],['blood',blood],['physique',phys]]) {
      if (!Object.values(data).some(v=>v!=null && S(v).trim())) left.querySelector('[data-inner-relic="'+key+'"]')?.remove();
    }
    if (!tNames.length && !S(st.主角?.气运?.结局).trim()) right.querySelector('[data-inner-relic="fate"]')?.remove();
    if (!bagNames.length && st.主角?.纯净源折算储备斤数==null && !S(st.主角?.低阶消耗品归并摘要).trim()) right.querySelector('[data-inner-relic="treasure"]')?.remove();
    const innerRecord=h('details',{class:'zt-inner-records'},
      h('summary',{text:'道籍 · 血脉、经法与行囊'}),h('div',{class:'zt-cols2 zt-anatomy-supplement'},left,right));
    innerRecord.open=!!state.ui.innerRecordOpen;
    innerRecord.addEventListener('toggle',()=>{if(innerRecord.isConnected) state.ui.innerRecordOpen=innerRecord.open;});
    root.append(center,innerRecord);
  }

  // ─────────────────────────── 15. 卷贰【岁月因果】 ───────────────────────────
  const BOOK_CH = { W: [2, 2015], Z: [6, 1821], S: [8, 1644] };
  const ANCIENT_CODE = { DL: 0, XG: 1, SH: 3, TG: 4, HG: 5, DC: 7 };
  const RIVER_SEG = 131.1;
  function eraPosOf(text, fallbackEra) {
    const t = S(text);
    let m = /\b([WZS])-?C(\d{1,4})/.exec(t);
    if (m) { const b = BOOK_CH[m[1]]; return { era: b[0], frac: clamp(N(m[2]) / b[1], 0.04, 0.96) }; }
    m = /\b(DL|XG|SH|TG|HG|DC)-[A-Z]?(\d{1,3})/.exec(t);
    if (m) return { era: ANCIENT_CODE[m[1]], frac: clamp(N(m[2]) / 10, 0.1, 0.9) };
    m = /\bE([0-8])\b/.exec(t);
    if (m) return { era: N(m[1]), frac: 0.5 };
    const i = ERAS.findIndex((e) => t.includes(e.code));
    return { era: i >= 0 ? i : fallbackEra, frac: 0.5 };
  }
  const SHIELD_NOTES = [
    '四重 石罐 / 三世铜棺本体：未当面暴露前，完全屏蔽 一重至三重 感应',
    '三重 烂木箱 / 铜棺残片 /「石罐灰雾庇护」：超脱注视压低 2 档',
    '二重 绿铜块 / 欺天大阵 / 欺天古玉 / 帝兵自封：屏蔽当世禁区神念，超脱注视压低 1 档',
    '一重 借第三方出手：替死鬼先受反噬，连环追索仍会查到幕后',
  ];
  function renderKarmaTab(root) {
    const st = state.stat;
    const curEra = eraIndexOf(st);
    const era=ERAS[curEra], sceneArt=__ztArt("karma-e" + curEra);
    const eraRecorded=st && ERAS.some(e=>e.id===st.时空?.当前纪元ID || e.code===st.时空?.当前纪元码);
    addCls(root, 'zt-body--karma');
    const hero=h('figure',{class:'zt-karma-hero',data:{'karma-era':era.id}},
      h('img',{src:sceneArt,alt:era.code+'纪元的因果卷首景绘',decoding:'sync'}),
      h('figcaption',{class:'zt-karma-heading'},
        h('span',{class:'zt-karma-chronicle',text:st ? (eraRecorded ? era.code+'纪元' : '纪元未记') : '尚未入世'}),
        h('h3',{text:'岁月因果'}),st?.主角?.姓名 ? h('span',{class:'zt-karma-owner',text:st.主角.姓名+'的因果簿'}) : null));
    root.appendChild(hero);
    if (!st) { root.appendChild(h('p',{class:'zt-karma-empty',text:'入世后，改变过的命运和结下的因果都会记在这里。'})); return; }
    const karma = isObj(st.因果) ? st.因果 : {};
    const rewrites = isObj(karma.已改写定数) ? karma.已改写定数 : {};
    const laws = asArr(karma.万古定数铁律).map(S).filter(Boolean);
    const keys=Object.keys(rewrites).filter(k=>isObj(rewrites[k]) && rewrites[k].visibility!=='secret');
    const chapter=key=>formatErasText(formatChapCode(rewrites[key]?.发生纪元与章号));
    const changed=r=>S(r?.实际改写 || r?.改写事件).trim();
    const oldFate=r=>S(r?.原定宿命 || r?.原著本应走向).trim();
    const titleFor=key=>/^[A-Za-z0-9_-]+$/.test(key) ? cut(changed(rewrites[key]),26) || key : key;
    const party=castPeople(st);
    const npcBy=id=>id ? party.find(p=>p.roleId===id || p.name===id || p.activeName===id || p.active?.关联角色ID===id) : null;
    const hostName=id=>!id ? '' : (id==='PLAYER' || id===st.主角?.roleId || id===st.主角?.姓名) ? S(st.主角?.姓名) || id : npcBy(id)?.name || (/^CHAR-/i.test(id) ? (W.ZTAvatars?.canon?.(id) || '名册未载') : id);
    if (state.ui.steleSel==='__law__' ? !laws.length : !keys.includes(state.ui.steleSel)) state.ui.steleSel='';
    if (!state.ui.steleSel) state.ui.steleSel = keys[0] || (laws.length ? '__law__' : '');
    const overview=h('dl',{class:'zt-karma-ledger','aria-label':'本世因果概况'});
    for (const [name,value] of [['改命石碑',keys.length+' 方'],['万古铁律',laws.length+' 条'],['世界线',S(karma.世界线态势)],['推演烈度',S(karma.推演烈度)]]) {
      if (value) overview.appendChild(h('div',{},h('dt',{text:name}),h('dd',{text:value})));
    }
    root.appendChild(overview);
    const sections=h('nav',{class:'zt-karma-jump','aria-label':'因果簿分栏'});
    for (const [id,label] of [['fates','改命'],['items','机缘'],['gaze','注视'],['waves','余波']]) {
      sections.appendChild(h('button',{type:'button',data:{'karma-jump':id},on:{click:()=>{
        const dest=root.querySelector('[data-karma-section="'+id+'"]');
        if(dest) { root.scrollTop+=dest.getBoundingClientRect().top-root.getBoundingClientRect().top-5; dest.focus({preventScroll:true}); }
      }}},label));
    }
    root.appendChild(sections);
    const heading=(id,label)=>{const t=secTitle(label);setData(t,'karma-section',id);t.tabIndex=-1;return t;};
    // 上半：岁月长河轴
    root.appendChild(heading('fates','改命与万古铁律'));
    let d = 'M0 96 Q32.8 86 65.5 96';
    for (let x = 131; x <= 1180 + 66; x += 65.5) d += ' T' + x.toFixed(1) + ' 96';
    const river = h('div', { class: 'zt-river' },
      s('svg', { class: 'zt-river-svg', viewBox: '0 0 1180 176', preserveAspectRatio: 'none', 'aria-hidden': 'true' }, s('path', { class: 'zt-rv-flow', d }), s('path', { class: 'zt-rv-flow2', d, transform: 'translate(-20 7)' })));
    ERAS.forEach((e, i) => river.appendChild(h('div', { class: 'zt-rv-era' + (i === curEra ? ' zt-cur' : ''), style: { left: (i * RIVER_SEG).toFixed(1) + 'px' }, title: e.name, text: e.code + '纪元' + (i === curEra ? ' · 当世' : '') })));
    const here = eraPosOf(get(st, '时空.当前章号', ''), curEra);
    const boatX = (curEra + (here.era === curEra ? here.frac : 0.5)) * RIVER_SEG;
    river.appendChild(h('div', { class: 'zt-rv-boat', title: '此身所在', style: { left: boatX.toFixed(1) + 'px', top: '102px', 'border-top': '0', 'border-bottom': '11px solid var(--zt-gold)' } }));
    if (laws.length) {
      river.appendChild(h('button', { type: 'button', class: 'zt-stele zt-stele--law' + (state.ui.steleSel === '__law__' ? ' zt-sel' : ''), data:{'stele-key':'__law__'},'aria-pressed':String(state.ui.steleSel==='__law__'), style: { left: '6px', top: '30px' }, title:'万古定数铁律', 'aria-label': '万古定数铁律金碑，共 ' + laws.length + ' 条', on: { click: () => pickStele('__law__','river') } }, '铁律'));
    }
    const lastX = [-99, -99];
    keys.map((k) => { const pos = eraPosOf(S(rewrites[k].发生纪元与章号) + ' ' + k, curEra); return { k, x: Math.max(laws.length ? 62 : 16, (pos.era + pos.frac) * RIVER_SEG) }; })
      .sort((a, b) => a.x - b.x)
      .forEach((it) => {
        let row = 0;
        if (it.x - lastX[0] < 30) { if (it.x - lastX[1] >= 30) row = 1; else it.x = lastX[0] + 30; }
        lastX[row] = it.x;
        const r = rewrites[it.k];
        river.appendChild(h('button', { type:'button',class:'zt-stele'+(state.ui.steleSel===it.k?' zt-sel':''), data:{scope:S(r.影响范围),'stele-key':it.k},
          'aria-pressed':String(state.ui.steleSel===it.k),style:{left:Math.min(1160,it.x).toFixed(1)+'px',top:row?'2px':'48px'},
          title:titleFor(it.k)+' · '+chapter(it.k),'aria-label':'改命石碑：'+titleFor(it.k),on:{click:()=>pickStele(it.k,'river')}},'改命'));
      });
    const wrap = h('div', { class: 'zt-river-wrap', tabindex: '0', role: 'region', 'aria-label': '岁月长河轴，可横向滚动' }, river);
    if (keys.length || laws.length) root.appendChild(wrap);
    const scope=JSON.stringify([chatIdOf(),era.id,S(st.主角?.姓名)]);
    later(()=>{if(wrap.isConnected) wrap.scrollLeft=state.ui.karmaWindow?.scope===scope ? state.ui.karmaWindow.left : Math.max(0,boatX-wrap.clientWidth/2);},0);
    wrap.addEventListener('scroll',()=>{if(wrap.isConnected) state.ui.karmaWindow={scope,left:wrap.scrollLeft};},{passive:true});
    function pickStele(key,source) {
      state.ui.steleSel=key; renderPanelBody();
      const target=source==='list' ? els.body.querySelector('[data-karma-event]') :
        [...els.body.querySelectorAll('[data-stele-key]')].find(b=>b.dataset.steleKey===key);
      target?.focus({preventScroll:true});
    }
    if(keys.length || laws.length) {
      const choice=h('select',{class:'zt-inp',data:{'karma-event':'select'},'aria-label':'选择改命记录或万古铁律',on:{change:e=>pickStele(e.target.value,'list')}});
      for(const key of keys) choice.appendChild(h('option',{value:key,text:[chapter(key),titleFor(key)].filter(Boolean).join(' · ')}));
      if(laws.length) choice.appendChild(h('option',{value:'__law__',text:'万古定数铁律 · '+laws.length+' 条'}));
      choice.value=state.ui.steleSel;
      root.appendChild(h('label',{class:'zt-karma-picker'},'翻阅记录',choice));
    }
    if (state.ui.steleSel === '__law__') {
      root.appendChild(h('div', { class: 'zt-gap' }, plq('万古定数铁律', '金碑 · 永驻不删', h('ol', { style: 'margin:0;padding-left:1.6em' }, laws.map((x) => h('li', { text: x }))))));
    } else if (state.ui.steleSel) {
      const r = rewrites[state.ui.steleSel];
      const ids=asArr(r.关联角色ID).map(S).filter(Boolean);
      const mentioned=oldFate(r)+' '+changed(r);
      const persons=ids.length ? ids : party.filter(p=>p.name.length>=2 && mentioned.includes(p.name)).map(p=>p.roleId || p.name);
      const contacts=h('div',{class:'zt-karma-cast'});
      if(persons.length) contacts.appendChild(h('span',{class:'zt-k',text:ids.length?'关联人物':'文中人物'}));
      for(const id of new Set(persons)) {
        const p=npcBy(id);
        if (!p) { contacts.appendChild(h('span',{text:hostName(id)})); continue; }
        const open=()=>{state.ui.castSel=p.name;state.ui.castFilter=p.roster?'roster':'era';state.ui.castQuery='';openTab('cast');};
        const portrait=avatarEl(p.name,{roleId:p.roleId,title:'查看'+p.name+'的名帖',onClick:open});
        const relation=S(p.roster?.羁绊档位 || p.roster?.好感阶段 || p.active?.关系定位).trim();
        contacts.appendChild(h('span',{class:'zt-karma-person',data:{'karma-person':p.roleId || p.name}},portrait,
          h('span',{},h('span',{text:p.name}),relation ? h('small',{text:relation}) : null)));
      }
      root.appendChild(h('div', { class:'zt-gap zt-karma-entry',data:{'karma-entry':state.ui.steleSel} }, plq(titleFor(state.ui.steleSel), S(r.影响范围),
        h('div', { class: 'zt-fate' },
          h('div',{class:'zt-fate-old'},h('div',{class:'zt-row'},h('span',{class:'zt-small',text:'古史旧辙 · 原定宿命'}),chip('已易辙')),h('div',{style:'margin-top:4px',text:oldFate(r)||'未记载'})),
          h('div',{class:'zt-fate-new'},h('div',{class:'zt-row'},h('span',{class:'zt-small',style:'color:var(--zt-gold);font-weight:700',text:'今世新篇 · 实际改写'}),chip('当世落定','gold')),h('div',{style:'margin-top:4px',text:changed(r)||'未记载'}))),
        persons.length ? contacts : null,
        h('div',{class:'zt-gap'},kv([['发生',chapter(state.ui.steleSel)],['后续影响',asArr(r.受影响后续节点 ?? r.后续连锁影响).map(v=>formatErasText(formatChapCode(v))).filter(Boolean).join('、')]].filter(([,v])=>v))))));
    } else {
      root.appendChild(h('p',{class:'zt-karma-empty',text:'这一层尚未留下改命记录。'}));
    }
    root.appendChild(heading('items','唯一机缘归属'));
    const owned=isObj(karma.唯一机缘归属) ? karma.唯一机缘归属 : {};
    const publicOwned=Object.entries(owned).filter(([,o])=>isObj(o) && o.visibility!=='secret');
    const ledger=h('div',{class:'zt-karma-items',role:'list'});
    const treasureImg=(id,defer)=>h('img',{class:'zt-karma-treasure',alt:'',width:52,height:52,decoding:'async',
      src:defer ? null : __ztArt("treasure-" + id.toLowerCase()),data:{'treasure-id':id}});
    for (const [id,o] of publicOwned) {
      const target=S(o.持有人ID || o.当前持有者),holder=hostName(target);
      const known=UNIQUE_ITEMS.find(([key])=>key===id);
      const name=S(o.名称 || o.物品名) || known?.[1] || id;
      const status=S(o.状态) || (target ? (holder===st.主角?.姓名 ? '主角持有' : '已记持有人') : '状态未记');
      ledger.appendChild(h('div',{class:'zt-karma-item',role:'listitem',data:{'karma-item':id,'has-image':known ? 'true' : null}},
        known ? treasureImg(id,false) : null,
        h('div',{},h('strong',{text:name}),o.排他类型 ? h('small',{text:S(o.排他类型)}) : null),
        h('span',{text:[status,holder].filter(Boolean).join(' · ')}),
        o.获取章号与方式 ? h('small',{class:'zt-karma-item-origin',text:formatErasText(formatChapCode(o.获取章号与方式))}) : null));
    }
    root.appendChild(publicOwned.length ? ledger : h('p',{class:'zt-karma-empty',text:'这一层还没有机缘归属记录。'}));
    const catalogue=h('details',{class:'zt-karma-more'},h('summary',{text:'查阅重宝名录 · '+UNIQUE_ITEMS.length+' 件'}));
    const inventory=h('div',{class:'zt-ledger',role:'list'});
    const knownOwned=new Map(publicOwned);
    for(const [id,name] of UNIQUE_ITEMS) {
      const it=knownOwned.get(id);
      inventory.appendChild(h('div',{class:'zt-ledger-i',role:'listitem'},treasureImg(id,true),h('span',{class:'zt-ledger-n',text:name}),
        h('span',{class:'zt-dim zt-small',text:it ? S(it.状态) || (it.当前持有者 ? '已记归属' : '已登记') : '无归属记录'})));
    }
    const rememberDetails=(details,kind)=>{
      if (state.ui.karmaDetails?.scope!==scope) state.ui.karmaDetails={scope};
      details.open=!!state.ui.karmaDetails[kind];
      details.addEventListener('toggle',()=>{if(details.isConnected && state.ui.karmaDetails?.scope===scope) state.ui.karmaDetails[kind]=details.open;});
    };
    const loadCatalogue=()=>{
      if(!catalogue.open) return;
      for (const img of inventory.querySelectorAll('img[data-treasure-id]:not([src])')) {
        const src = __ztArt("treasure-" + img.dataset.treasureId.toLowerCase());
        if (!(LOCAL_ART_EDITION && localArtUI.bind(img, src))) img.src = src;
      }
    };
    catalogue.addEventListener('toggle',loadCatalogue);
    rememberDetails(catalogue,'catalogue');catalogue.appendChild(inventory);root.appendChild(catalogue);loadCatalogue();
    root.appendChild(heading('gaze','岁月注视与遮蔽'));
    const gz=isObj(karma.禁忌注视) ? karma.禁忌注视 : {};
    const recs=isObj(gz.感应记录) ? gz.感应记录 : {};
    const level=v=>v!=null && S(v).trim()!=='' && Number.isFinite(Number(v)) ? clamp(Math.round(Number(v)),0,4) : null;
    const shield=level(gz.最高遮蔽等级), highest=level(gz.当前最高实际等级 ?? gz.当前注视等级);
    const things=asArr(gz.生效遮蔽物).map(S).filter(Boolean);
    const recEls=Object.entries(recs).filter(([,r])=>isObj(r) && r.visibility!=='secret').map(([key,r])=>{
      const from=level(r.原始感应等级),to=level(r.遮蔽冲抵后等级),lean=S(r.倾向);
      return h('div',{class:'zt-gaze-rec-card'},h('div',{class:'zt-row'},h('b',{text:S(r.目标尊号)||key}),r.圈层 ? chip(r.圈层) : null,lean ? chip(lean,lean==='善意护道'?'gold':'sec') : null),
        from!==null && to!==null ? h('div',{class:'zt-formula',text:'原始 '+from+' 档 − 冲抵 '+Math.max(0,from-to)+' 档 ＝ 实际 '+to+' 档'}) : null,
        r.最近回眸描述 ? h('p',{class:'zt-dim',text:S(r.最近回眸描述)}) : null);
    });
    const marks=asArr(gz.善意护道印记).map(S).filter(Boolean);
    const rules=h('details',{class:'zt-karma-more'},h('summary',{text:'查看四档遮蔽规则'}),
      h('ul',{},SHIELD_NOTES.map((line,i)=>h('li',{class:4-i===shield?'zt-karma-active-rule':'',text:line}))));
    rememberDetails(rules,'rules');
    root.appendChild(h('div',{class:'zt-cols2 zt-karma-watch'},
      plq('注视明细',highest===null ? null : '当前 '+highest+' 档',recEls.length ? recEls : h('p',{class:'zt-karma-empty',text:S(gz.感知源头与状态)||'没有公开的感应记录。'}),
        marks.length ? h('div',{class:'zt-row'},h('span',{class:'zt-k',text:'护道印记'}),marks.map(m=>chip(m,'gold'))) : null),
      plq('遮蔽之物',shield===null ? null : '最高 '+shield+' 档',things.length ? h('div',{class:'zt-row'},things.map(t=>chip(t,'gold'))) : h('p',{class:'zt-karma-empty',text:'没有记载生效的遮蔽物。'}),rules)));
    // 仅公开的余波可以展示、计数；秘密及未知可见性的条目不进入页面。
    const waves=asArr(karma.酝酿余波).filter(w=>isObj(w)&&w.visibility==='public');
    const legacy=asArr(karma.跨纪元遗泽).map(S).filter(Boolean);
    root.appendChild(heading('waves','余波与遗泽'));
    if(waves.length) root.appendChild(h('div',{class:'zt-stack'},waves.map(w=>h('article',{class:'zt-karma-wave-card'},
      h('strong',{text:S(w.摘要)||S(w.id)}),w.预计触发条件 ? h('p',{class:'zt-karma-empty',text:'触发条件 · '+S(w.预计触发条件)}) : null))));
    else root.appendChild(h('p',{class:'zt-karma-empty',text:'眼下没有公开的余波。'}));
    if(legacy.length) root.appendChild(plq('跨纪元遗泽',null,h('ul',{},legacy.map(item=>h('li',{text:item})))));
  }

  // ─────────────────────────── 16. 卷叁【诸世群像】 ───────────────────────────
  const CAST_FILTERS = [['present', '在场'], ['era', '同纪元活跃'], ['roster', '永久名册归档'], ['dead', '已陨落生死锁']];
  const PLACEHOLDER_SPEAKER_RE = /^(?:<user>|\{\{user\}\}|user|主角|旁白|系统|未知)$/i;
  const CANON_ALIAS_GROUPS = [
    ['CHAR-YEFAN', '叶凡', ['叶黑', '圣体', '天庭之主', '叶天帝', '小叶子']],
    ['CHAR-SHIHao', '石昊', ['小不点', '石村奶娃', '幼年石昊', '荒', '昊天', '荒天帝', '罪血后代']],
    ['CHAR-CAOYUSHENG', '段德', ['曹雨生', '无良道士', '缺德道士', '段胖子', '小胖子', '曹胖子', '腐尸', '渡劫天尊', '冥皇', '冥尊']],
    ['CHAR-CHUFENG', '楚风', ['楚魔头', '楚人贩子', '吴轮回', '姬大德', '曹德', '周正德', '楚萝莉', '大盗楚萝莉', '楚终极', '楚天帝']],
    ['CHAR-HENREN', '狠人大帝', ['狠人女帝', '女帝', '吞天大帝', '南岭天帝', '白衣女帝']],
    ['CHAR-XIAONANNAN', '小囡囡', ['囡囡']],
    ['CHAR-ZHOUXI', '周曦', ['少女曦']],
    ['CHAR-YUECHAN', '清漪', ['月婵次身', '天仙子']],
    ['CHAR-YUECHAN-MAIN', '月婵', ['补天教圣女']],
    ['CHAR-SHIQINGFENG', '石清风', ['清风']],
  ];
  const CANON_ALIAS_BY_LABEL = new Map();
  const CANON_GROUP_BY_ID = new Map();
  for (const [id, name, aliases] of CANON_ALIAS_GROUPS) {
    const info = { roleId: id, name, aliases: [name, ...aliases] };
    CANON_GROUP_BY_ID.set(id, info);
    for (const label of [id, name, ...aliases]) {
      if (!CANON_ALIAS_BY_LABEL.has(label)) CANON_ALIAS_BY_LABEL.set(label, info);
    }
  }
  function externalRosterSources() {
    const out = [];
    for (const cand of [W.ROSTER, W.ARCHIVE, W.ZT_ROSTER, W.ZT_ARCHIVE]) {
      if (Array.isArray(cand)) out.push(cand);
      else if (isObj(cand)) {
        if (Array.isArray(cand.entries)) out.push(cand.entries);
        else out.push(Object.values(cand));
      }
    }
    return out;
  }
  function resolveCanonEntry(label, st, includeBuiltin = true) {
    const q = S(label).trim();
    if (!q) return null;
    const era = ERAS[eraIndexOf(st)];
    for (const list of externalRosterSources()) {
      for (const item of list) {
        if (!item) continue;
        if (Array.isArray(item)) {
          const [nm, , , rid, alStr, camp, race, blood, phy] = item;
          const al = S(alStr).split('|').filter(Boolean);
          if (nm === q || rid === q || al.includes(q)) {
            return {
              roleId: S(rid),
              name: S(nm) || q,
              aliases: al,
              camp: S(camp),
              race: [race, blood, phy].filter(Boolean).join('／'),
            };
          }
        } else if (isObj(item)) {
          const rid = S(item.roleId || item.id);
          const nm = S(item.name || item.标准真名);
          const al = asArr(item.aliases || item.别名列表).map(S).filter(Boolean);
          if (nm === q || rid === q || al.includes(q)) {
            return {
              roleId: rid,
              name: nm || q,
              aliases: al,
              camp: S(item.camp || item.所属纪元与阵营),
              race: S(item.种族血脉体质简表) || [item.race, item.bloodline, item.physique].filter(Boolean).join('／'),
            };
          }
        }
      }
    }
    try {
      const A = W.ZTAvatars;
      if (A) {
        const picked = typeof A.pick === 'function' ? A.pick(q, { eraId: era.id, eraCode: era.code }) : null;
        const pickedId = S(picked && picked.roleId);
        const canonName = typeof A.canon === 'function' ? S(A.canon(q, era.code)) : '';
        if (pickedId || canonName) {
          const roles = typeof A.listRoles === 'function' ? A.listRoles() : [];
          const hit = roles.find((r) => (pickedId && r.roleId === pickedId) || (canonName && r.name === canonName));
          if (hit) {
            return {
              roleId: S(hit.roleId),
              name: S(hit.name) || canonName || q,
              aliases: [],
              camp: S(hit.camp),
              race: S(hit.race),
            };
          }
          return { roleId: pickedId, name: canonName || q, aliases: [], camp: '', race: '' };
        }
      }
    } catch (_) {}
    if (includeBuiltin) {
      const grp = CANON_GROUP_BY_ID.get(q) || CANON_ALIAS_BY_LABEL.get(q);
      if (grp) return { roleId: grp.roleId, name: grp.name, aliases: grp.aliases, camp: '', race: '' };
    }
    return null;
  }
  function buildSelfMatcher(st) {
    const hero = isObj(st && st.主角) ? st.主角 : {};
    const ctx = hostCtx();
    const selfNames = new Set();
    const selfIds = new Set();
    const look = S(hero.控制身躯标识) || S(hero.姓名);
    const SPLIT_IDENTITY_IDS = new Set(['CHAR-XIAONANNAN', 'CHAR-HENRENBRO', 'CHAR-HENREN']);
    const rawId = S(hero.接管原著角色ID) || (S(hero.roleId) !== 'PLAYER' ? S(hero.roleId) : '');
    const heroName = S(hero.姓名).trim();
    const childHero = /^(?:小囡囡|囡囡)$/.test(heroName);
    const primarySelfId = childHero
      ? 'CHAR-XIAONANNAN'
      : (resolveCanonEntry(rawId, st)?.roleId || (SPLIT_IDENTITY_IDS.has(rawId) ? rawId : '') || resolveCanonEntry(heroName, st)?.roleId || '');
    const isSplitCrossAlias = (label, ownerId) => {
      if (!SPLIT_IDENTITY_IDS.has(ownerId)) return false;
      const alInfo = resolveCanonEntry(label, st);
      return !!(alInfo && SPLIT_IDENTITY_IDS.has(alInfo.roleId) && alInfo.roleId !== ownerId);
    };
    const addLabel = (raw) => {
      const t = S(raw).trim();
      if (!t) return;
      selfNames.add(t);
      const info = resolveCanonEntry(t, st);
      if (info) {
        if (info.roleId) selfIds.add(info.roleId);
        if (info.name) selfNames.add(info.name);
        for (const al of asArr(info.aliases)) if (S(al).trim()) selfNames.add(S(al).trim());
      }
    };
    addLabel(hero.姓名);
    for (const al of asArr(hero.道号或化名)) {
      if (isSplitCrossAlias(al, primarySelfId)) continue;
      addLabel(al);
    }
    addLabel(ctx && ctx.name1);
    if (rawId && rawId !== 'PLAYER') {
      if (/YUECHAN/i.test(rawId) && /次|清漪/.test(look)) {
        selfIds.add('CHAR-YUECHAN');
        selfNames.add('清漪');
      } else if (/YUECHAN/i.test(rawId) && /主身|主躯|^月婵$/.test(look)) {
        selfIds.add('CHAR-YUECHAN-MAIN');
        selfNames.add('月婵');
      } else {
        addLabel(rawId);
      }
    }
    const ros = isObj(get(st, '人物.永久名册', null)) ? get(st, '人物.永久名册', {}) : {};
    for (const rk of Object.keys(ros)) {
      const r = ros[rk];
      if (!isObj(r)) continue;
      const rid = S(r.roleId) || rk;
      const nm = S(r.标准真名);
      if (selfIds.has(rid) || (nm && selfNames.has(nm))) {
        if (rid) selfIds.add(rid);
        if (nm) selfNames.add(nm);
        for (const al of asArr(r.别名列表)) {
          if (S(al).trim() && !isSplitCrossAlias(al, rid)) selfNames.add(S(al).trim());
        }
      }
    }
    return (name, roleId) => {
      const t = S(name).trim();
      const rid = S(roleId).trim();
      if (rid && selfIds.has(rid)) return true;
      if (t && selfNames.has(t)) return true;
      const info = t ? resolveCanonEntry(t, st) : null;
      if (info) {
        if (info.roleId && selfIds.has(info.roleId)) return true;
        if (info.name && selfNames.has(info.name)) return true;
      }
      return false;
    };
  }
  function cleanFloorText(raw) {
    const cleaned = S(raw)
      .replace(/<(think|thinking|thought|reasoning)\b[^>]*>[\s\S]*?(?:<\/\1\s*>|$)/gi, '')
      .replace(/<核心审查\b[^>]*>[\s\S]*?(?:<\/核心审查\s*>|$)/g, '')
      .replace(/<UpdateVariable\b[^>]*>[\s\S]*?(?:<\/UpdateVariable\s*>|$)/gi, '');
    const contents = [];
    const cre = /<content\b[^>]*>([\s\S]*?)(?:<\/content\s*>|$)/gi;
    let m;
    while ((m = cre.exec(cleaned))) contents.push(m[1]);
    return (contents.length ? contents.join('\n') : cleaned).trim();
  }
  function extractLiveSpeakers(st) {
    const isSelf = buildSelfMatcher(st);
    const out = [];
    const seen = new Set();
    const pushSpeaker = (rawName) => {
      const name = S(rawName).trim();
      if (!name || PLACEHOLDER_SPEAKER_RE.test(name) || seen.has(name) || isSelf(name)) return;
      seen.add(name);
      out.push(name);
    };
    const chat = hostChat();
    let msgText = '';
    let foundAi = false;
    for (let i = chat.length - 1; i >= 0; i--) {
      const m = chat[i];
      if (!isObj(m) || m.is_user || m.is_system) continue;
      foundAi = true;
      const raw = S(m.mes);
      if (!raw.trim() || /^\s*\[API (?:错误|Error)\]/i.test(raw)) break;
      msgText = raw;
      break;
    }
    if (foundAi) {
      if (!msgText) return out;
      const body = cleanFloorText(msgText);
      const re = /(?<!\{)\{([^{}\n「」『』“”"：:]{1,24})\}\s*(?:[「『“"]|[：:])/g;
      let m;
      while ((m = re.exec(body))) pushSpeaker(m[1]);
      return out;
    }
    try {
      const floors = typeof D.querySelectorAll === 'function' ? Array.from(D.querySelectorAll('.zt-floor') || []) : [];
      const scope = floors.length ? floors[floors.length - 1] : D;
      const nodes = scope && typeof scope.querySelectorAll === 'function'
        ? Array.from(scope.querySelectorAll(floors.length ? '.zt-say-n' : '.zt-floor .zt-say-n') || [])
        : [];
      for (const el of nodes) {
        if (!el) continue;
        if (typeof el.closest === 'function' && el.closest('.zt-say--me')) continue;
        if (typeof el.querySelector === 'function' && el.querySelector('.zt-say-seal')) continue;
        const kids = el.childNodes && el.childNodes.length ? Array.from(el.childNodes) : (el.children || []);
        if (kids.some((n) => n && n.tag !== '#text' && /\bzt-say-seal\b/.test(S(n.getAttribute && n.getAttribute('class'))))) continue;
        let name = '';
        if (kids.length) {
          name = kids.filter((n) => n && (n.nodeType === 3 || n.tag === '#text')).map((n) => S(n.textContent)).join('').trim();
        }
        if (!name && !kids.length) name = S(el.textContent).trim();
        pushSpeaker(name);
      }
    } catch (_) {}
    return out;
  }
  function castPeople(st) {
    if (!isObj(st)) return [];
    const act = isObj(get(st, '人物.活跃档案', null)) ? get(st, '人物.活跃档案', {}) : {};
    const ros = isObj(get(st, '人物.永久名册', null)) ? get(st, '人物.永久名册', {}) : {};
    const list = [];
    for (const rk of Object.keys(ros)) {
      const r = ros[rk];
      if (!isObj(r)) continue;
      const name = S(r.标准真名) || rk;
      list.push({ name, roleId: S(r.roleId) || (rk !== name ? rk : ''), roster: r, active: null, activeName: '' });
    }
    for (const ak of Object.keys(act)) {
      const a = act[ak];
      if (!isObj(a)) continue;
      const rid = S(a.roleId);
      const p = list.find((q) => (rid && q.roleId === rid) || q.name === ak || (q.roster && asArr(q.roster.别名列表).includes(ak)));
      if (p) { p.active = a; p.activeName = ak; } else list.push({ name: ak, roleId: rid, roster: null, active: a, activeName: ak });
    }
    const eraCode = ERAS[eraIndexOf(st)].code;
    const speakers = extractLiveSpeakers(st);
    for (const sp of speakers) {
      const info = resolveCanonEntry(sp, st);
      const match = list.find((q) => {
        if (q.name === sp || q.activeName === sp) return true;
        if (q.roster && asArr(q.roster.别名列表).map(S).includes(sp)) return true;
        if (q.active && (S(q.active.标准真名) === sp || S(q.active.姓名) === sp)) return true;
        if (info && info.roleId && (q.roleId === info.roleId || S(q.active && q.active.roleId) === info.roleId)) return true;
        if (info && info.name && (q.name === info.name || q.activeName === info.name)) return true;
        return false;
      });
      if (match) {
        if (isDeadState(match.roster && match.roster.存亡状态) || isDeadState(match.active && match.active.存亡状态)) continue;
        if (!match.active || match.active.在场 !== true) {
          match.active = Object.assign({}, match.active || {}, { 在场: true, _liveFallback: true });
          if (!match.activeName) match.activeName = sp;
        }
      } else {
        const rosterInfo = resolveCanonEntry(sp, st, false);
        const rid = rosterInfo ? S(rosterInfo.roleId) : '';
        const cname = (rosterInfo && S(rosterInfo.name)) || sp;
        const hasRosterMeta = !!(rosterInfo && (rosterInfo.camp || rosterInfo.race));
        const roster = hasRosterMeta ? {
          roleId: rid,
          标准真名: cname,
          别名列表: asArr(rosterInfo.aliases).map(S).filter(Boolean),
          所属纪元与阵营: rosterInfo.camp ? (rosterInfo.camp.startsWith(eraCode + '·') ? rosterInfo.camp : eraCode + '·' + rosterInfo.camp) : '',
          种族血脉体质简表: S(rosterInfo.race),
          存亡状态: '存活',
          _liveFallback: true,
        } : null;
        list.push({
          name: cname,
          roleId: rid,
          roster,
          active: { 在场: true, _liveFallback: true },
          activeName: sp,
        });
      }
    }
    return list;
  }
  const isDeadState = (x) => /已陨落|形神俱灭/.test(S(x));
  function bondDraft(tier, me, who) {
    switch (tier) {
      case '初识': return '（羁绊·初识）' + me + '主动与' + who + '攀谈，问起对方的来历和眼下的难处，想先结个善缘。';
      case '暗愫': return '（羁绊·暗愫）' + me + '把随身备下的一件小物递给' + who + '，没有多说，转身前多看了对方一眼。';
      case '道侣知己': return '（羁绊·道侣知己）' + me + '向' + who + '坦言心意，愿结为道侣，同参大道、祸福同担，等对方回答。';
      default: return '（羁绊·洞府枕畔）夜深，' + me + '邀' + who + '入洞府同宿；应与不应，全凭对方心意。';
    }
  }
  function castCard(p, st) {
    const r = p.roster || {}, a = p.active || {};
    const life = S(r.存亡状态) || (p.active ? '存活' : '');
    const dead = isDeadState(life);
    const sel = !!state.ui.castSel && (state.ui.castSel === p.name || state.ui.castSel === p.activeName);
    const alias = asArr(r.别名列表).map(S).filter(Boolean);
    const callName = p.activeName && p.activeName !== p.name ? p.activeName : (alias[0] || S(r.当前外显形态));
    const taken = S(r.玩家接管状态) && S(r.玩家接管状态) !== '未接管';
    const favor = N(r.好感度, 0);
    const diff = cleanRankLabel(a.相对主角档差);
    const realmText = cleanRankLabel(a.修为境界) || (a._liveFallback ? '当楼现身' : (p.active ? '修为未显' : (formatErasText(r.所属纪元与阵营) || '名册待考')));
    const campCorner = S(r.所属纪元与阵营).split('·').pop()?.trim() || '';
    const A = W.ZTAvatars, target = p.roleId || p.name;
    const ctx = { eraCode: ERAS[eraIndexOf(st)].code, chatId: chatIdOf(), scope: 'global' };
    const style = A?.getRoleStyle?.(target, ctx);
    const card = h('article', { class: 'zt-card' + (sel ? ' zt-sel' : '') + (dead ? ' zt-dead' : '') },
      h('div', { class: 'zt-card-h' },
        avatarEl(p.name, { size: 54, roleId: p.roleId, title: '点击更换「' + p.name + '」的头像（可拖拽裁剪上传或恢复默认）', label: '更换' + p.name + '的头像', onClick: () => openCrop(p.name, p.roleId) }),
        h('button', { type: 'button', class: 'zt-card-n', 'aria-expanded': sel ? 'true' : 'false', title: '展开 / 收起详情', on: { click: () => { state.ui.castSel = sel ? '' : p.name; renderPanelBody(); } } },
          h('b', { text: p.name }), h('span', { text: [callName, realmText].filter(Boolean).join(' · ') })),
        h('div', { class: 'zt-stack', style: 'gap:4px;align-items:flex-end;flex:none' },
          diff ? chip(/同境|高|低/.test(diff) ? diff : '相对主角 · ' + diff, /^[+＋]|高|压|碾/.test(diff) ? 'warn' : 'pri') : (S(a.常态战力档) ? chip(cleanRankLabel(a.常态战力档), 'gold') : null),
          campCorner ? chip(cut(campCorner, 8), 'sec') : null)),
      h('div', { class: 'zt-chips' },
        style?.roleId ? h('button', { type: 'button', class: 'zt-cast-style', text: style.effective === 'C' ? '工笔' : '精绘',
          'aria-pressed': String(!!style.override), title: '点击单独切换该角色的内置画风（玄石精绘 ⇄ 乌金工笔）',
          on: { click: () => A.toggleRoleStyle(target, ctx) } }) : null,
        p.active ? chip(a.在场 === true ? '在场' : '离场', a.在场 === true ? 'pri' : '') : chip('名册归档'),
        a._liveFallback ? chip('当楼直同步', 'sec') : null,
        life ? chip('存亡锁 · ' + life, dead ? 'lock' : (/重伤|封印|蛰伏/.test(life) ? 'warn' : 'sec')) : null,
        taken ? chip(S(r.玩家接管状态), 'gold') : null,
        S(r.羁绊档位) ? chip('羁绊 · ' + S(r.羁绊档位), 'gold') : null));
    if (p.roster && !r._liveFallback) {
      card.appendChild(h('div', { class: 'zt-favor-wrap' },
        h('div', { class: 'zt-row', style: 'justify-content:space-between;font-size:.82em' },
          h('span', { class: 'zt-dim', text: '好感度' }),
          h('b', { style: favor < 0 ? 'color:var(--zt-warn)' : 'color:var(--zt-gold)', text: (favor > 0 ? '+' : '') + fmtNum(favor) + (S(r.好感阶段) ? ' · ' + S(r.好感阶段) : '') })),
        h('div', { class: 'zt-favor', role: 'img', 'aria-label': '好感度 ' + favor }, h('span', { class: 'zt-favor-bead' + (favor < 0 ? ' zt-neg' : ''), style: { left: clamp(50 + favor / 2, 3, 97) + '%' } }))));
    }
    const intentText = S(a.当前行动与意图) || (a._liveFallback ? '当楼发声出场（档案待同步）' : (p.active ? (a.在场 === true ? '在场随行' : '暂离此地') : ''));
    const attitudeShort = S(a.态度) || (a._liveFallback ? '当楼互动中' : '');
    if (intentText || attitudeShort) {
      card.appendChild(h('div', { class: 'zt-card-meta' },
        attitudeShort ? h('div', { text: '态度：' + attitudeShort }) : null,
        intentText ? h('div', { class: 'zt-dim', text: '意图：' + intentText }) : null));
    }
    if (sel) {
      const attitudeText = S(a.态度) || (a._liveFallback ? '当楼互动中' : '未明');
      const locText = S(a.当前位置名称) || atlasData().nodes.find(n=>n.id===r.最后已知地点ID)?.name || (a.在场 === true ? (S(get(st, '时空.当前大地点', '')) || '当前所在') : '待探查');
      const campText = formatErasText(r.所属纪元与阵营) || '未明';
      const axesText = S(r.种族血脉体质简表) || '待探查';
      const pick = A?.pick?.(target, ctx);
      const portrait = h('img', { alt: p.name + '半身立绘', decoding: 'async' });
      if (pick && safeImgSrc(pick.portraitSrc || pick.src)) {
        if (A.applyImg) A.applyImg(portrait, pick, 'portrait'); else portrait.src = pick.src;
      }
      const actions = h('div', { class: 'zt-cast-picks' },
        style?.roleId ? A.styles.map(s => h('button', { type: 'button', class: 'zt-cast-style', text: s.name,
          'aria-pressed': String(style.effective === s.id), on: { click: () => A.setRoleStyle(target, s.id, { ...ctx, scope: style.scope === 'chat' ? 'chat' : 'global' }) } })) : null,
        h('button', { type: 'button', class: 'zt-cast-style', text: '跟随全局', disabled: !style?.override && !pick?.isCustom,
          title: '恢复默认画风和内置头像', on: { click: () => A.followDefault(target, ctx, true).catch(e => toast(e.message, 'warn')) } }),
        btn('换图裁剪', () => openCrop(p.name, p.roleId), 'zt-cast-style'));
      const figure = h('div', { class: 'zt-cast-figure' }, h('div', { class: 'zt-cast-portrait' }, portrait), actions);
      card.appendChild(h('div', { class: 'zt-card-meta zt-cast-detail' }, figure, kv([
        ['常态战力',cleanRankLabel(a.常态战力档)], ['相对主角',diff], ['态度', attitudeText], ['所在', locText], ['阵营', campText], ['三轴', axesText],
        ['别名', alias.join('、')], ['长存手段', r.长存手段], ['骨龄', r.骨龄成年], ['宿命改写', r.关键宿命改写摘要],
      ].filter((x) => S(x[1])))));
    }
    const bondOk = get(st, '命数.红鸾道侣', false) === true && S(get(st, '主角.骨龄成年', '')) === '成年' && S(r.骨龄成年) === '成年' && !dead && !taken;
    if (bondOk) {
      const me = playerName(st);
      card.appendChild(h('div', { class: 'zt-card-actions', role: 'group', 'aria-label': '羁绊推进拟稿' }, BOND_TIERS.map((tier) =>
        h('button', { type: 'button', class: 'zt-chip' + (S(r.羁绊档位) === tier ? ' zt-on' : ''), title: '拟一段「' + tier + '」行动稿填入输入框（不会自动发送）', on: { click: () => draft(bondDraft(tier, me, p.name)) } }, tier))));
    }
    return card;
  }
  function renderCastTab(root) {
    const st = state.stat;
    if (!st) { root.appendChild(h('div', { class: 'zt-empty', text: '尚未入世，诸世群像未曾相逢。' })); return; }
    const people = castPeople(st);
    const grid = h('div', { class: 'zt-cast-grid' });
    const count = h('span', { class: 'zt-dim zt-small' });
    const fill = () => {
      clear(grid);
      const q = state.ui.castQuery.trim();
      const f = state.ui.castFilter;
      const rows = people.filter((p) => {
        const life = S(p.roster && p.roster.存亡状态);
        if (f === 'present' && !(p.active && p.active.在场 === true)) return false;
        if (f === 'era' && !p.active) return false;
        if (f === 'roster' && (!p.roster || p.roster._liveFallback)) return false;
        if (f === 'dead' && !isDeadState(life)) return false;
        if (!q) return true;
        const hay = [p.name, p.activeName, p.roleId, S(p.roster && p.roster.所属纪元与阵营), asArr(p.roster && p.roster.别名列表).join(' ')].join(' ');
        return hay.includes(q);
      });
      count.textContent = '共 ' + rows.length + ' 人';
      if (!rows.length) grid.appendChild(h('div', { class: 'zt-empty', text: f === 'present' ? '此刻四下无人在场。' : '此栏暂无名帖。' }));
      rows.sort((x, y) => (y.active && y.active.在场 === true ? 1 : 0) - (x.active && x.active.在场 === true ? 1 : 0)).forEach((p) => grid.appendChild(castCard(p, st)));
    };
    const filterRow = h('div', { class: 'zt-row', role: 'group', 'aria-label': '名帖筛选' });
    const drawFilters = () => {
      clear(filterRow);
      CAST_FILTERS.forEach(([id, label]) => filterRow.appendChild(h('button', { type: 'button', class: 'zt-chip' + (state.ui.castFilter === id ? ' zt-on' : ''), 'aria-pressed': state.ui.castFilter === id ? 'true' : 'false', on: { click: () => { state.ui.castFilter = id; drawFilters(); fill(); } } }, label)));
      filterRow.appendChild(count);
    };
    const search = h('input', { class: 'zt-inp', type: 'search', placeholder: '搜真名 / 称号 / 阵营', 'aria-label': '搜索名帖', value: state.ui.castQuery, on: { input: (e) => { state.ui.castQuery = S(e.target.value); fill(); } } });
    drawFilters();
    root.appendChild(h('div', { class: 'zt-cast-toolbar' }, filterRow, search));
    root.appendChild(grid);
    fill();
  }

  // ─────────────────────────── 17. 天枢匣 & 卷肆【山门传薪】 ───────────────────────────
  function formationTier(text) {
    const t = S(text);
    if (/帝|极道|仙阵/.test(t)) return 5;
    if (/圣/.test(t)) return 4;
    if (/王者|斩道|大能/.test(t)) return 3;
    return t ? 2 : 1;
  }
  function dicePreview(dao) {
    const fame = clamp(N(dao.气运威名值, 0), 0, 100) / 100;
    const array = (formationTier(dao.护山阵纹品阶) - 1) / 4;
    const arms = asArr(dao.镇教底蕴器物).filter(Boolean).length ? 1 : 0;
    const score = fame * 0.5 + array * 0.25 + arms * 0.25;
    const w = [0.92, 0.7, 0.5, 0.3, 0.08].map((c) => Math.exp(-((score - c) * (score - c)) / (2 * 0.17 * 0.17)));
    const sum = w.reduce((x, y) => x + y, 0) || 1;
    return { score, probs: w.map((x) => x / sum) };
  }
  function draftPass(kind,st,text,expectedChatId = chatIdOf()) {
    const chatId = chatIdOf(), fromEraId = st?.时空?.当前纪元ID;
    if (chatId !== expectedChatId) { toast('聊天已切换，请重新打开道卷','warn'); return; }
    if (!chatId || !fromEraId) { toast('当前聊天或纪元尚未就绪，无法拟跨世文牒','warn'); return; }
    const draftTag = kind === 'seal_cross_era' ? '【自封仙源】' : '【薪火换代】';
    if (!draft(draftTag + text) || chatId !== chatIdOf()) return;
    W.__ZT_PASS_TICKET__ = { kind, fromEraId, chatId, draftTag, createdAt:Date.now(), armedAt:0, afterMessageId:hostChat().length-1 };
    toast('文牒草稿保留 30 分钟，手动发送后本轮可结算跨世');
  }
  function eraSelect(value, minIdx, onPick, label) {
    const sel = h('select', { class: 'zt-inp', 'aria-label': label, on: { change: (e) => onPick(N(e.target.value, -1)) } });
    ERAS.forEach((e, i) => { if (i >= minIdx) { const o = h('option', { value: String(i), text: e.code + '纪元 · ' + e.name }); if (i === value) o.selected = true; sel.appendChild(o); } });
    return sel;
  }
  function downloadText(name, text) {
    try {
      const url = W.URL.createObjectURL(new W.Blob([text], { type: 'application/json' }));
      const a = h('a', { href: url, download: name, style: 'display:none' });
      (els.layer || D.body).appendChild(a);
      a.click();
      later(() => { try { a.remove(); W.URL.revokeObjectURL(url); } catch (_) {} }, 1500);
      return true;
    } catch (e) { warn(e); return false; }
  }
  function pickFile(accept, cb) {
    const inp = h('input', { type: 'file', accept, style: 'display:none' });
    inp.addEventListener('change', () => {
      const f = inp.files && inp.files[0];
      if (f) { const fr = new W.FileReader(); fr.onload = () => { try { cb(S(fr.result), f); } catch (e) { warn(e); } }; fr.readAsText(f); }
      inp.remove();
    });
    (els.layer || D.body).appendChild(inp);
    inp.click();
  }
  const stamp = () => { const d = new Date(); const p = (n) => String(n).padStart(2, '0'); return d.getFullYear() + p(d.getMonth() + 1) + p(d.getDate()) + '-' + p(d.getHours()) + p(d.getMinutes()); };

  // 30 槽岁月道果：IndexedDB 'zt_dao_archives_v1'。库已存在时沿用现成对象仓与键格式；只有首次「存入」才建库
  const ARCH_DB = 'zt_dao_archives_v1';
  const arch = { db: null, store: '', keyPath: null, cache: new Map(), fmt: 'slot:', numeric: false };
  async function archExists() {
    const idb = W.indexedDB;
    if (!idb) return false;
    if (typeof idb.databases !== 'function') return true;
    try { return (await idb.databases()).some((x) => x && x.name === ARCH_DB); } catch (_) { return true; }
  }
  function archOpen() {
    return new Promise((resolve, reject) => {
      if (arch.db) { resolve(arch.db); return; }
      const idb = W.indexedDB;
      if (!idb) { reject(new Error('当前环境没有 IndexedDB')); return; }
      let req;
      try { req = idb.open(ARCH_DB); } catch (e) { reject(e); return; }
      req.onupgradeneeded = () => { const db = req.result; if (!db.objectStoreNames.length) db.createObjectStore('kv'); };
      req.onsuccess = () => {
        const db = req.result;
        const names = Array.from(db.objectStoreNames);
        arch.store = ['kv', 'archives', 'slots', 'store'].find((n) => names.includes(n)) || names[0] || '';
        if (!arch.store) { try { db.close(); } catch (_) {} reject(new Error('道果库里没有可用的对象仓')); return; }
        arch.db = db;
        db.onversionchange = () => { try { db.close(); } catch (_) {} arch.db = null; };
        resolve(db);
      };
      req.onerror = () => reject(req.error || new Error('打开道果库失败'));
      req.onblocked = () => reject(new Error('道果库被其他页面占用'));
    });
  }
  function slotNoOf(key, rec) {
    if (typeof key === 'number' && key >= 1 && key <= 30) { arch.numeric = true; return key; }
    const m = /^(slot[:_\-#]?)?(\d{1,2})$/i.exec(S(key));
    if (m) { const n = N(m[2]); if (n >= 1 && n <= 30) { if (m[1]) arch.fmt = m[1]; return n; } }
    return 0;
  }
  async function archList() {
    if (!(await archExists())) { arch.cache = new Map(); return arch.cache; }
    const db = await archOpen();
    return new Promise((resolve, reject) => {
      const tx = db.transaction(arch.store, 'readonly');
      const os = tx.objectStore(arch.store);
      arch.keyPath = typeof os.keyPath === 'string' ? os.keyPath : null;
      const kq = os.getAllKeys(), vq = os.getAll();
      tx.oncomplete = () => {
        const out = new Map();
        (kq.result || []).forEach((k, i) => { const n = slotNoOf(k, (vq.result || [])[i]); if (n) out.set(n, { key: k, rec: (vq.result || [])[i] }); });
        arch.cache = out;
        resolve(out);
      };
      tx.onerror = () => reject(tx.error || new Error('读取道果失败'));
    });
  }
  async function archWrite(n, rec) {
    const db = await archOpen();
    return new Promise((resolve, reject) => {
      const tx = db.transaction(arch.store, 'readwrite');
      const os = tx.objectStore(arch.store);
      const kp = typeof os.keyPath === 'string' ? os.keyPath : null;
      const old = arch.cache.get(n);
      const key = old ? old.key : (arch.numeric ? n : arch.fmt + n);
      if (rec == null) os.delete(key);
      else if (kp) os.put(Object.assign({}, rec, { [kp]: key }));
      else os.put(rec, key);
      tx.oncomplete = () => resolve(true);
      tx.onerror = () => reject(tx.error || new Error('写入道果失败'));
    });
  }
  // BEGIN ARCHIVE VALIDATION
  function assertClean(o, path) {
    if (typeof o === 'string') {
      if (/data:image\//i.test(o) || /;base64,/i.test(o)) throw new Error('变量里混进了图片编码：' + path);
      if (o.length > 2000) throw new Error('变量文本过长：' + path);
    } else if (Array.isArray(o)) o.forEach((v, i) => assertClean(v, path + '[' + i + ']'));
    else if (isObj(o)) for (const k of Object.keys(o)) {
      if (/data:image\/|;base64,/i.test(k)) throw new Error('变量键里混进了图片编码');
      assertClean(o[k], path + '.' + k);
    }
  }
  function validArchiveStat(sd, container = sd) {
    if (!isObj(sd) || !['时空','主角','人物','势力与大世','因果','命数'].every(k=>Object.hasOwn(sd,k) && isObj(sd[k]))) return false;
    try { assertClean(container,'道果'); return true; } catch { return false; }
  }
  // END ARCHIVE VALIDATION
  function archStat(rec) {
    if (!isObj(rec)) return null;
    const sd = rec.statData || rec.stat_data || rec.data?.stat_data || rec.data || rec.snapshot?.stat_data || rec.snapshot;
    return validArchiveStat(sd,rec) ? sd : null;
  }
  function archMeta(rec) {
    if (!isObj(rec)) return '空槽';
    const sd = archStat(rec) || {};
    const when = rec.savedAt ? new Date(rec.savedAt).toLocaleString() : '';
    return [S(rec.name || rec.title || rec.label) || playerName(sd), S(get(sd, '时空.当前纪元码', '')), formatChapCode(get(sd, '时空.当前章号', '')), S(get(sd, '主角.修行.当前境界', '')), when].filter(Boolean).join(' · ');
  }
  function archDetail(rec) {
    if (!isObj(rec)) return null;
    const sd = archStat(rec) || {};
    const ei = eraIndexOf(sd);
    const eraCode = S(get(sd, '时空.当前纪元码', '')) || (ERAS[ei] ? ERAS[ei].code : '');
    const eraName = S(get(sd, '时空.当前纪元展示名', '')) || (ERAS[ei] ? ERAS[ei].name : '');
    const roleName = playerName(sd);
    const chap = [cleanActTitle(get(sd, '时空.当前幕', '') || get(sd, '时空.当前篇章', '')), formatChapCode(get(sd, '时空.当前章号', ''))].filter(Boolean).join(' · ') || '—';
    const realm = S(get(sd, '主角.修行.当前境界', '')) || '—';
    const savedAt = rec.savedAt ? new Date(rec.savedAt).toLocaleString() : '—';
    const title = S(rec.name || rec.title || rec.label) || (roleName + (eraCode ? ' · ' + eraCode : ''));
    return { title, roleName, eraCode, eraText: [eraCode, eraName].filter(Boolean).join(' · ') || '—', chap, realm, savedAt };
  }
  function relicEmblemSvg(skinId) {
    const paths = {
      tongguan: [
        s('polygon', { points: '6,10 18,10 20,14 4,14', fill: 'none', stroke: 'currentColor', 'stroke-width': '1.4' }),
        s('path', { d: 'M7 14v5h10v-5M9 10V7h6v3', fill: 'none', stroke: 'currentColor', 'stroke-width': '1.2' }),
      ],
      muqi: [
        s('path', { d: 'M6 9h12l-1.5 7.5a4.5 4.5 0 0 1-9 0L6 9Z', fill: 'none', stroke: 'currentColor', 'stroke-width': '1.4' }),
        s('path', { d: 'M8 17l-1 4M16 17l1 4M12 17v4M5 9c0-1.5 1-2 1.5-2M19 9c0-1.5-1-2-1.5-2', fill: 'none', stroke: 'currentColor', 'stroke-width': '1.2', 'stroke-linecap': 'round' }),
      ],
      zhuofeng: [
        s('path', { d: 'M4 18l5.5-9 3 4.5 3-5.5 4.5 10Z', fill: 'none', stroke: 'currentColor', 'stroke-width': '1.4', 'stroke-linejoin': 'round' }),
        s('path', { d: 'M12 5v3M10.5 6.5h3', fill: 'none', stroke: 'currentColor', 'stroke-width': '1.2', 'stroke-linecap': 'round' }),
      ],
      baiyi: [
        s('path', { d: 'M12 4.5c3.5 0 6 2.8 6 6.8 0 4.2-2.6 7.7-6 7.7s-6-3.5-6-7.7c0-4 2.5-6.8 6-6.8Z', fill: 'none', stroke: 'currentColor', 'stroke-width': '1.4' }),
        s('path', { d: 'M9 11h2M13 11h2M10.5 15h3', fill: 'none', stroke: 'currentColor', 'stroke-width': '1.3', 'stroke-linecap': 'round' }),
      ],
      dahuang: [
        s('path', { d: 'M7 6v12M17 6v12M7 12h10M9 8.5l3 3.5 3-3.5M9 15.5l3-3.5 3 3.5', fill: 'none', stroke: 'currentColor', 'stroke-width': '1.3', 'stroke-linecap': 'round', 'stroke-linejoin': 'round' }),
      ],
      shiguan: [
        s('path', { d: 'M8 7h8l1.5 3.5-.8 8.5H7.3l-.8-8.5L8 7Z', fill: 'none', stroke: 'currentColor', 'stroke-width': '1.4', 'stroke-linejoin': 'round' }),
        s('path', { d: 'M9 10.5h6M10 14.5h4', fill: 'none', stroke: 'currentColor', 'stroke-width': '1.2', 'stroke-linecap': 'round' }),
      ],
    };
    return s('svg', { viewBox: '0 0 24 24', 'aria-hidden': 'true' }, paths[skinId] || paths.tongguan);
  }
  function buildTianshuArchiveMod(st) {
    const matrix = h('div', { class: 'zt-tablet-matrix', role: 'group', 'aria-label': '三十槽岁月道果命匣' });
    const desk = h('div', { class: 'zt-inscription-desk' });
    const mod = h('section', { class: 'zt-tianshu-mod', 'aria-label': '岁月道果三十槽命匣' },
      h('h3', { class: 'zt-plq-t' }, '岁月道果 · 三十槽命匣', h('span', { class: 'zt-plq-s', text: '跨聊天变量快照 · 本地存储' })),
      matrix, desk);
    const draw = () => {
      clear(matrix); clear(desk);
      for (let n = 1; n <= 30; n++) {
        const entry = arch.cache.get(n);
        const full = !!entry;
        const det = full ? archDetail(entry.rec) : null;
        matrix.appendChild(h('button', {
          type: 'button',
          class: 'zt-tablet-slot' + (full ? ' zt-full' : '') + (state.ui.slot === n ? ' zt-sel' : ''),
          title: '第 ' + n + ' 槽：' + (full ? archMeta(entry.rec) : '空槽'),
          'aria-pressed': state.ui.slot === n ? 'true' : 'false',
          on: { click: () => { state.ui.slot = n; state.ui.slotArm = ''; draw(); } },
        },
        h('div', { class: 'zt-tablet-top' },
          h('span', { class: 'zt-tablet-no', text: String(n).padStart(2, '0') }),
          h('span', { class: 'zt-tablet-era', text: det ? (det.eraCode || '已存') : '空匣' })),
        h('span', { class: 'zt-tablet-name', text: det ? det.roleName : '未刻道果' })));
      }
      const n = state.ui.slot;
      const cur = arch.cache.get(n);
      const det = cur ? archDetail(cur.rec) : null;
      const head = h('div', { class: 'zt-inscription-head' },
        h('div', { class: 'zt-row' },
          chip('第 ' + String(n).padStart(2, '0') + ' 槽', det ? 'gold' : ''),
          h('b', { text: det ? det.title : '空槽未刻铭文' })),
        chip(det ? '已封存' : '可存入 / 导入', det ? 'pri' : ''));
      desk.appendChild(head);
      if (det) {
        desk.appendChild(h('div', { class: 'zt-inscription-grid' },
          [['道号 · 角色', det.roleName], ['纪元', det.eraText], ['章幕', det.chap], ['境界', det.realm], ['封存时间', det.savedAt]].map(([k, v]) =>
            h('div', { class: 'zt-inscription-cell' }, h('span', { text: k }), h('b', { text: v })))));
      } else {
        desk.appendChild(h('div', { class: 'zt-dim zt-small', text: '选定空槽后，可将当前最新楼层变量快照刻入此玉简，或从本地导入外部道果 JSON。' }));
      }
      const actions = h('div', { class: 'zt-row' });
      const armed = (tag) => state.ui.slotArm === tag + ':' + n;
      const arm = (tag) => { state.ui.slotArm = tag + ':' + n; draw(); };
      const fail = (e) => { warn(e); toast('道果库操作失败：' + S(e && e.message), 'warn'); };
      const reload = () => archList().then(draw, fail);
      actions.appendChild(btn(cur && armed('save') ? '再点一次：覆盖此槽' : '存入', () => {
        if (!validArchiveStat(st)) { toast('道果缺少核心变量或含图片编码，无法保存', 'warn'); return; }
        if (cur && !armed('save')) { arm('save'); return; }
        state.ui.slotArm = '';
        let snap; try { snap = JSON.parse(JSON.stringify(st)); } catch (e) { fail(e); return; }
        const era = ERAS[eraIndexOf(st)];
        archWrite(n, { slot: n, name: playerName(st) + ' · ' + era.code, savedAt: Date.now(), eraId: era.id, chapter: S(get(st, '时空.当前章号', '')), statData: snap }).then(() => { toast('已存入第 ' + n + ' 槽'); reload(); }, fail);
      }, cur && armed('save') ? 'zt-btn--cinnabar-warn' : 'zt-btn--pri'));
      actions.appendChild(btn(armed('load') ? '再点一次：覆盖当前楼层变量' : '读取', () => {
        if (!cur) return;
        const sd = archStat(cur.rec);
        if (!sd) { toast('道果缺少核心变量或含图片编码，无法读取', 'warn'); return; }
        if (!armed('load')) { arm('load'); return; }
        state.ui.slotArm = '';
        writeStat([], JSON.parse(JSON.stringify(sd))).then((ok) => {
          if (!ok) { toast('当前环境写不了楼层变量，未读入', 'warn'); draw(); return; }
          toast('已把第 ' + n + ' 槽道果读入最新楼层');
          try { if (W.ZTStoryWindow && typeof W.ZTStoryWindow.sync === 'function') W.ZTStoryWindow.sync({ force: true }); } catch (_) {}
          refresh(state.stat);
        }, fail);
      }, armed('load') ? 'zt-btn--cinnabar-warn' : '', '把此槽的变量快照写进最新楼层（会覆盖当前变量，需点两次）'));
      actions.lastChild.disabled = !cur;
      actions.appendChild(btn('导出', () => { if (cur && downloadText('zt-dao-slot' + n + '-' + stamp() + '.json', JSON.stringify(Object.assign({ schema: 'zt-dao-archive/v1' }, cur.rec), null, 1))) toast('已导出第 ' + n + ' 槽'); }));
      actions.lastChild.disabled = !cur;
      actions.appendChild(btn(cur && armed('imp') ? '再点一次：导入并覆盖' : '导入', () => {
        if (cur && !armed('imp')) { arm('imp'); return; }
        state.ui.slotArm = '';
        pickFile('.json,application/json', (text) => {
          let rec; try { rec = JSON.parse(text); } catch (_) { toast('不是合法的 JSON 文件', 'warn'); return; }
          if (!archStat(rec)) { toast('道果缺少核心变量或含图片编码，无法导入', 'warn'); return; }
          delete rec.schema;
          archWrite(n, Object.assign({}, rec, { slot: n })).then(() => { toast('已导入到第 ' + n + ' 槽'); reload(); }, fail);
        });
      }, cur && armed('imp') ? 'zt-btn--cinnabar-warn' : ''));
      actions.appendChild(btn(armed('del') ? '再点一次：确认抹除' : '抹除', () => {
        if (!cur) return;
        if (!armed('del')) { arm('del'); return; }
        state.ui.slotArm = '';
        archWrite(n, null).then(() => { toast('已抹除第 ' + n + ' 槽'); reload(); }, fail);
      }, armed('del') ? 'zt-btn--cinnabar-warn' : ''));
      actions.lastChild.disabled = !cur;
      desk.appendChild(actions);
    };
    draw();
    archList().then(draw, (e) => {
      warn(e);
      clear(desk);
      desk.appendChild(h('div', { class: 'zt-warn-t zt-small', text: '道果库暂不可用：' + S(e && e.message) }));
    });
    return mod;
  }
  function buildTianshuSkinMod() {
    const p = state.prefs || readPrefs();
    const curEra = eraIndexOf(state.stat);
    const eff = effectiveSkin();
    const segGroup = (label, curVal, items, onPick, cmp) => h('div', { class: 'zt-seg-row' },
      h('span', { class: 'zt-seg-label', text: label }),
      h('div', { class: 'zt-seg', role: 'group', 'aria-label': label }, items.map(([val, text]) => {
        const on = cmp ? cmp(curVal, val) : curVal === val;
        return h('button', { type: 'button', class: 'zt-seg-btn' + (on ? ' zt-on' : ''), 'aria-pressed': on ? 'true' : 'false', on: { click: () => onPick(val) } }, text);
      })));
    return h('section', { class: 'zt-tianshu-mod', 'aria-label': '万象圣物界面仪轨' },
      h('h3', { class: 'zt-plq-t' }, '万象圣物 · 界面仪轨', h('span', { class: 'zt-plq-s', text: '生效：' + SKIN_MAP[eff].name })),
      h('div', { class: 'zt-relic-skins', role: 'group', 'aria-label': '六款圣物皮肤' }, SKINS.map((k) => {
        const sel = p.skin === k.id;
        return h('button', {
          type: 'button',
          class: 'zt-relic-skin' + (sel ? ' zt-sel' : ''),
          'aria-pressed': sel ? 'true' : 'false',
          style: { background: 'linear-gradient(155deg,' + k.bg2 + ' 0%,' + k.bg + ' 100%)', color: k.ink, 'border-color': sel ? k.gold : hexA(k.line, 0.72) },
          on: { click: () => { savePrefs({ skin: k.id }); renderTianshu(); if (state.open && state.tab === 'dao') renderPanelBody(); } },
        },
        h('div', { class: 'zt-relic-skin-top' },
          h('span', { class: 'zt-relic-emblem', style: { color: k.gold, background: k.bg3, 'border-color': hexA(k.gold, 0.45) } }, relicEmblemSvg(k.id)),
          h('span', { class: 'zt-relic-skin-name', text: k.name })),
        h('div', { class: 'zt-relic-skin-src', style: { color: k.ink2 }, text: '取材 · ' + k.src }),
        h('div', { class: 'zt-relic-beads' },
          h('span', { class: 'zt-bead-pair', 'aria-hidden': 'true' },
            h('i', { class: 'zt-bead', style: { background: k.pri } }),
            h('i', { class: 'zt-bead', style: { background: k.sec } }),
            h('i', { class: 'zt-bead', style: { background: k.gold } })),
          sel ? chip('已选', 'gold') : (eff === k.id && p.autoByEra ? chip('当世自动', 'pri') : h('span', { style: { color: k.ink2, 'font-size': '.76em' }, text: k.dark ? '暗底岩彩' : '古宣玉版' }))));
      })),
      h('div', { class: 'zt-seg-grid' },
        segGroup('字号', p.fontScale, FONT_STEPS, (v) => { savePrefs({ fontScale: v }); renderTianshu(); }, (a, b) => Math.abs(a - b) < 0.01),
        segGroup('动效', p.motion, MOTIONS, (v) => { savePrefs({ motion: v }); renderTianshu(); }),
        segGroup('随纪元自动换肤', p.autoByEra, [[false, '固定所选'], [true, '随纪元流转']], (v) => { savePrefs({ autoByEra: v }); renderTianshu(); })),
      p.autoByEra ? h('div', { class: 'zt-dim zt-small', text: '当前按 ' + ERAS[curEra].code + ' 纪元自动匹配「' + SKIN_MAP[ERAS[curEra].skin].name + '」皮肤。' }) : null);
  }
  function buildTianshuToolsMod() {
    const A = W.ZTAvatars;
    return h('section', { class: 'zt-tianshu-mod', 'aria-label': '百相画谱与蓝灯天机' },
      h('h3', { class: 'zt-plq-t' }, '百相画谱 · 蓝灯天机', h('span', { class: 'zt-plq-s', text: '本地图鉴与世界书诊断' })),
      h('div', { class: 'zt-tianshu-tools' },
        LOCAL_ART_EDITION ? localArtUI.controls('tianshu') : null,
        h('div', { class: 'zt-tool-well' },
          h('b', { text: '全局默认画风' }),
          A?.styles ? h('div', { class: 'zt-row', role: 'group', 'aria-label': '全局默认画风' },
            A.styles.map(s => h('button', { type: 'button', class: 'zt-cast-style', 'aria-pressed': String(A.getDefaultStyle() === s.id),
              text: (s.id === 'AB' ? '画风一 · ' : '画风二 · ') + s.name, on: { click: () => A.setDefaultStyle(s.id) } })),
            btn('清空单人画风覆盖', async () => {
              try { await A.clearAllRoleStyleOverrides(); toast('所有角色已跟随全局画风'); } catch (err) { toast('本地画风未保存：' + err.message, 'warn'); }
            })) : null,
          h('div', {}, h('b', { text: '百相画谱 · 自定义头像包' }), h('div', { class: 'zt-dim zt-small', text: '备份包含本地头像和画风选择。' })),
          h('div', { class: 'zt-row' },
            btn('导出头像包', async () => {
              if (!A || typeof A.exportPack !== 'function') { toast('头像脚本尚未就绪', 'warn'); return; }
              try {
                const r = await A.exportPack();
                if (r == null) { toast('头像包已交由头像脚本导出'); return; }
                if (downloadText('zt-avatar-pack-' + stamp() + '.json', typeof r === 'string' ? r : JSON.stringify(r))) toast('头像包已导出');
              } catch (e) { warn(e); toast('导出失败：' + S(e && e.message), 'warn'); }
            }),
            btn('导入头像包', () => {
              if (!A || typeof A.importPack !== 'function') { toast('头像脚本尚未就绪', 'warn'); return; }
              pickFile('.json,application/json', async (text) => {
                try { await A.importPack(text); toast('头像包已导入'); rerenderSoon(); } catch (e) { warn(e); toast('导入失败：' + S(e && e.message), 'warn'); }
              });
            }))),
        h('div', { class: 'zt-tool-well' },
          h('div', {}, h('b', { text: '天机蓝灯 · 剧情窗口诊断' }), h('div', { class: 'zt-dim zt-small', text: '检视当前激活的章节、地区蓝灯条目与蝴蝶碰撞预警状态。' })),
          h('div', { class: 'zt-row' },
            btn('开启剧情窗口蓝灯诊断', () => {
              const sw = W.ZTStoryWindow;
              if (sw && typeof sw.openPanel === 'function') { try { sw.openPanel(); } catch (e) { warn(e); toast('剧情窗口诊断打不开', 'warn'); } } else toast('剧情窗口脚本尚未就绪', 'warn');
            }, 'zt-btn--pri', '查看当前开启的章节、地区蓝灯与蝴蝶碰撞预警')))));
  }
  function renderTianshu() {
    if (!els.tianshuBody) return;
    const keep = els.tianshuBody.scrollTop;
    clear(els.tianshuBody);
    els.tianshuBody.append(buildTianshuArchiveMod(state.stat), buildTianshuSkinMod(), buildTianshuToolsMod());
    els.tianshuBody.scrollTop = keep;
  }
  function openTianshu() {
    reconnectLayer();
    if (!state.mounted || !els.tianshuWrap) return;
    state.tianshuOpen = true;
    els.tianshuWrap.classList.add('zt-open');
    if (els.tianshuBtn) els.tianshuBtn.setAttribute('aria-expanded', 'true');
    renderTianshu();
  }
  function closeTianshu() {
    state.tianshuOpen = false;
    state.ui.slotArm = '';
    if (els.tianshuWrap) els.tianshuWrap.classList.remove('zt-open');
    if (els.tianshuBtn) els.tianshuBtn.setAttribute('aria-expanded', 'false');
  }
  function toggleTianshu() { if (state.tianshuOpen) closeTianshu(); else openTianshu(); }

  function renderDaoTab(root) {
    const st = state.stat;
    const expectedChatId = chatIdOf();
    const dao = isObj(get(st, '势力与大世.玩家道统', null)) ? get(st, '势力与大世.玩家道统', {}) : {};
    const founded = dao.已创立或执掌 === true;
    const me = st ? playerName(st) : '我';
    const curEra = eraIndexOf(st);
    const daoName = founded ? (S(dao.名称) || '本门') : me + '一脉';
    // ── 上半：山门实景、经营玉册、法旨与底蕴 ──
    addCls(root, 'zt-body--sect');
    const stageText = S(dao.兴衰档位).trim();
    const sceneByTier = {
      初创微末:'founding', 一方大教:'established', 守成圣地:'established', 不朽帝族神朝:'flourishing',
      中衰封山:'declining', 式微寒门:'declining', 血海孤脉:'declining',
    };
    const stage = !founded ? 'wild' : (Object.hasOwn(sceneByTier, stageText) ? sceneByTier[stageText] : 'founding');
    const stageAlt = {wild:'未筑山门的山野旧址',founding:'山阶上新立的小山门',established:'青瓦回廊围合的山中宗院',
      flourishing:'层台叠院的鼎盛道场',declining:'瓦落阶荒、院中仍有灯火的旧山门'};
    const siteId = S(dao.驻地地点ID || dao.驻地空间ID).trim();
    const site = siteId ? atlasData().nodes[atlasData().byId.get(siteId)] : null;
    const place = site ? (atlasFogged(site,st) ? '天机遮蔽' : stripParen(site.name)) : (siteId || '驻地未载');
    const heroTitle = founded ? (S(dao.名称).trim() || '宗门名号未载') : !st ? '尚未入世' : dao.已创立或执掌 === false ? '尚未立宗' : '宗门未载';
    const heroMeta = founded ? [S(dao.势力类型),stageText || '兴衰未载'].filter(Boolean).join(' · ') : '';
    const sectFile = curEra === 6 ? 'sect-'+stage : 'sect-e'+curEra+'-'+stage;
    const banner = h('figure',{class:'zt-sect-banner',data:{stage,era:'E'+curEra}},
      h('img',{src:__ztArt(sectFile), alt:ERAS[curEra].code+'纪元 · '+stageAlt[stage],decoding:'async'}),
      h('figcaption',{class:'zt-sect-heading'},heroMeta ? h('span',{class:'zt-sect-tier',text:heroMeta}) : null,
        h('h3',{class:'zt-sect-name',text:heroTitle}),founded && site && !atlasFogged(site, st)
          ? h('button',{type:'button',class:'zt-sect-place','aria-label':'查看驻地地图：'+place,title:'查看驻地地图',on:{click:()=>openAtlasAt(siteId,3)}},place,h('span',{'aria-hidden':'true'},'↗'))
          : founded ? h('span',{class:'zt-sect-place',title:siteId,text:place}) : null));
    root.appendChild(banner);
    const amount = (v,unit='',signed=false) => {
      if (v == null || S(v).trim()==='' || !Number.isFinite(Number(v))) return '未载';
      return (signed && Number(v)>0 ? '+' : '') + fmtNum(v) + unit;
    };
    const ledger = h('dl',{class:'zt-sect-ledger','aria-label':'宗门经营摘要'});
    if (founded) {
      const keep = S(dao.护山阵纹品阶 || dao.护山大阵与底蕴).trim() || '未载';
      for (const [label,value] of [
        ['纯净源储备',amount(dao.纯净源储备斤数,' 斤')],['每载净收支',amount(dao.每载净收支斤数,' 斤',true)],['护山阵纹',keep],
      ]) ledger.appendChild(h('div',{},h('dt',{text:label}),h('dd',{text:value})));
      root.appendChild(ledger);
    } else {
      root.appendChild(h('p',{class:'zt-sect-empty',text: !st ? '先在开场建立角色，宗门记录会随这一世的经历展开。' :
        dao.已创立或执掌 === false ? '此世尚无由你执掌的宗门。开宗或接掌之后，山门驻地与收支会记在这里。' : '这一层还没有宗门归属记录。'}));
    }
    const gateBox = founded ? plq('门中底蕴',null,kv([
      ['气运威名',dao.气运威名值 == null ? (S(dao.声望阶位).trim() || '未载') : amount(dao.气运威名值)],
      ['传承代数',amount(dao.传承代数,' 代')],['镇教器物',asArr(dao.镇教底蕴器物).map(S).filter(Boolean).join('、') || '未载'],
      ['门中人物',asArr(dao.核心宿老与战将 ?? dao.门人骨干).map(S).filter(Boolean).join('、') || '未载'],
      ...(dao.近期法旨状态 ? [['近期法旨',dao.近期法旨状态]] : []),
    ])) : null;
    const noteInp = h('input', { class: 'zt-inp', type: 'text', placeholder: '法旨对象与要点（可留空，填入后自行补写）', 'aria-label': '法旨对象与要点', value: state.ui.decreeNote, on: { input: (e) => { state.ui.decreeNote = S(e.target.value); } } });
    const decreeBox = plq('道统法旨', '五类 · 只填输入框', h('div', { class: 'zt-row' }, noteInp),
      h('div', { class: 'zt-row zt-gap' }, DECREES.map(([type, hint]) => btn(type, () => {
        draft('【道统法旨 · ' + type + '】' + daoName + '传下法旨：' + hint + '——' + (state.ui.decreeNote.trim() || '（在此补充对象与要点）') + '。请按现有门人战将、帝兵调用权限与纯净源储备（' + fmtNum(founded ? dao.纯净源储备斤数 : get(st, '主角.纯净源折算储备斤数', 0)) + ' 斤）推演结果，文末输出 <道统 action="' + type + '" delta="±源石"> 结算卡。');
      }, '', hint))),
      h('div', { class: 'zt-dim zt-small zt-gap', text: '请动极道帝兵须圣主与宿老团因存亡大劫批准；日常源石变动由变量脚本限幅。' }));
    root.appendChild(h('div', { class: gateBox ? 'zt-cols2 zt-sect-admin' : 'zt-sect-admin' }, decreeBox, gateBox));

    // ── 下半：渡世传薪双台（神源封仙台 + 血脉传薪谱） ──
    root.appendChild(secTitle('渡世传薪双台'));
    if (state.ui.sealEra <= curEra) state.ui.sealEra = Math.min(8, curEra + 1);
    const lastEra = curEra >= 8;
    const srcInp = h('input', { class: 'zt-inp', type: 'text', inputmode: 'numeric', placeholder: '封源耗用斤数', 'aria-label': '封源耗用纯净源或神源斤数', value: state.ui.sealSource, on: { input: (e) => { state.ui.sealSource = S(e.target.value); } } });
    const fruitChk = h('input', { type: 'checkbox', on: { change: (e) => { state.ui.sealFruit = !!e.target.checked; } } });
    fruitChk.checked = state.ui.sealFruit;
    const chanA = h('section', { class: 'zt-ritual-altar zt-ritual-altar--seal', 'aria-label': '神源封仙台 · 真身跨世' },
      h('div', { class: 'zt-ritual-head' },
        h('div', {},
          h('h4', { class: 'zt-ritual-title', text: '神源封仙台 · 真身跨世' }),
          h('div', { class: 'zt-ritual-sub', text: '通道 A · 保留真身、血脉古器与因果账本' })),
        h('span', { class: 'zt-ritual-seal-mark', text: '封仙', 'aria-hidden': 'true' })),
      lastEra ? h('div', { class: 'zt-empty', text: '已身处最末纪元，后无来世可封。' }) : [
        h('div', { class: 'zt-ritual-well' },
          h('div', { class: 'zt-ritual-field' },
            h('span', { class: 'zt-k', text: '破源纪元' }),
            eraSelect(state.ui.sealEra, curEra + 1, (i) => { state.ui.sealEra = i; }, '破源而出的目标纪元')),
          h('div', { class: 'zt-ritual-field' },
            h('span', { class: 'zt-k', text: '封源耗材' }),
            h('div', { class: 'zt-row' }, srcInp, h('label', { class: 'zt-chk-plaque' }, fruitChk, '凭红尘仙道果')))),
        h('div', { class: 'zt-ritual-note', text: '结算规制：输出 8–12 行〈编年〉沧桑纪要；没有长存手段的旧世人物寿尽归入永久名册，保留本尊三轴与因果定数。' }),
        h('div', { class: 'zt-ritual-foot' }, btn('凝结神源 · 拟跨世文牒', () => {
          if (!st) { toast('尚未入世，无从封源', 'warn'); return; }
          const era = ERAS[clamp(state.ui.sealEra, 0, 8)];
          const cost = state.ui.sealFruit ? '凭红尘仙道果自封，不耗神源。' : '封源耗用纯净源 / 神源 ' + (state.ui.sealSource.trim() || '（斤数待定）') + ' 斤。';
          draftPass('seal_cross_era', st, me + '决意在「' + (S(get(st, '时空.当前大地点', '')) || '此地') + '」斩断尘缘，自封神源沉眠，直到「' + era.name + '」首幕破源而出。' + cost
            + '\n请按通道 A 结算：输出 8–12 行 <编年 mode="自封仙源"> 沧桑纪要；没有长存手段的旧世人物寿尽归入永久名册；' + me + '保留真身、种族血脉体质、随身古器与因果账本。', expectedChatId);
        }, 'zt-btn--seal')),
      ]);

    if (state.ui.heirEra < curEra) state.ui.heirEra = curEra;
    const dice = dicePreview(dao);
    const fortuneRuler = h('div', { class: 'zt-fortune-ruler', role: 'list', 'aria-label': '五档道统兴衰鎏金概率玉尺条' });
    DAO_TIERS.forEach((tier, i) => {
      const hit = state.ui.diceRoll === tier;
      const pct = Math.round(dice.probs[i] * 100);
      fortuneRuler.appendChild(h('div', { class: 'zt-fortune-row' + (hit ? ' zt-hit' : ''), role: 'listitem' },
        h('span', { class: 'zt-fortune-name', title: tier + (i === 3 ? '（帝兵失落）' : ''), text: tier + (i === 3 ? '（帝兵失落）' : '') }),
        h('div', { class: 'zt-jade-ruler-track', role: 'img', 'aria-label': tier + ' ' + pct + '%' },
          h('div', { class: 'zt-jade-ruler-fill', style: { width: clamp(dice.probs[i] * 100, 2, 100).toFixed(1) + '%' } })),
        h('span', { class: 'zt-fortune-pct', text: pct + '%' })));
    });
    const annals = asArr(dao.历代编年摘要).map(S).filter(Boolean);
    const bambooScroll = h('div', { class: 'zt-bamboo-scroll', tabindex: '0', role: 'region', 'aria-label': '古风竖排竹简传薪家谱卷' },
      h('div', { class: 'zt-bamboo-head', text: '传薪家谱 · 第' + fmtNum(N(dao.传承代数, 1)) + '代' }),
      annals.length ? annals.map((x) => h('div', { class: 'zt-bamboo-col', text: x })) : h('div', { class: 'zt-bamboo-col zt-dim', text: '薪火未传，简上尚无编年。换代后〈编年〉纪要在此右起竖排留卷。' }));
    const heirInp = h('input', { class: 'zt-inp', type: 'text', placeholder: '传人名讳 / 与本尊的关系', 'aria-label': '后世传人名讳', value: state.ui.heirName, on: { input: (e) => { state.ui.heirName = S(e.target.value); } } });
    const waySel = h('select', { class: 'zt-inp', 'aria-label': '本世落幕方式', on: { change: (e) => { state.ui.heirWay = S(e.target.value); } } }, ['坐化', '战死', '归隐'].map((x) => { const o = h('option', { value: x, text: x }); if (x === state.ui.heirWay) o.selected = true; return o; }));
    const chanB = h('section', { class: 'zt-ritual-altar zt-ritual-altar--heir', 'aria-label': '血脉传薪谱 · 薪火换代' },
      h('div', { class: 'zt-ritual-head' },
        h('div', {},
          h('h4', { class: 'zt-ritual-title', text: '血脉传薪谱 · 薪火换代' }),
          h('div', { class: 'zt-ritual-sub', text: '通道 B · 五档兴衰玉尺与后世承继' })),
        h('span', { class: 'zt-ritual-seal-mark', text: '传薪', 'aria-hidden': 'true' })),
      fortuneRuler,
      h('div', { class: 'zt-row' },
        btn('预演天命', () => {
          let r = Math.random(), pick = DAO_TIERS[4];
          for (let i = 0; i < 5; i++) { r -= dice.probs[i]; if (r <= 0) { pick = DAO_TIERS[i]; break; } }
          state.ui.diceRoll = pick; renderPanelBody();
        }, 'zt-btn--pri', '按当前威名、护山阵纹与帝兵底蕴预演五档兴衰'),
        state.ui.diceRoll ? chip('天命预演：' + state.ui.diceRoll, 'gold') : null,
        h('span', { class: 'zt-dim zt-small', text: '仅作预览，落定以变量脚本掷骰为准' })),
      bambooScroll,
      h('div', { class: 'zt-ritual-well' },
        h('div', { class: 'zt-row' },
          h('span', { class: 'zt-k', text: '本世落幕' }), waySel,
          h('span', { class: 'zt-k', text: '传人落点' }), eraSelect(state.ui.heirEra, curEra, (i) => { state.ui.heirEra = i; }, '传人开局纪元')),
        h('div', { class: 'zt-ritual-field' },
          h('span', { class: 'zt-k', text: '传人名讳' }),
          heirInp)),
      h('div', { class: 'zt-ritual-foot' }, btn('薪火相传 · 拟换代文牒', () => {
        if (!st) { toast('尚未入世，无从换代', 'warn'); return; }
        const era = ERAS[clamp(state.ui.heirEra, 0, 8)];
        draftPass('bloodline_heir', st, me + '此世落幕（' + state.ui.heirWay + '）。道统「' + daoName + '」由后世传人' + (state.ui.heirName.trim() || '（名讳待定）') + '承继，落点「' + era.name + '」。'
          + '\n请按通道 B 结算：先依上世气运威名、护山阵纹与镇教帝兵掷定五档道统现状，再输出 8–16 行 <编年 mode="薪火换代"> 家族传薪史，随后拉起传人建档；家传古经、祖血返祖率与上世因果定数一并继承。', expectedChatId);
      }, 'zt-btn--seal')));
    root.appendChild(h('div', { class: 'zt-ritual-grid' }, chanA, chanB));
  }

  // ─────────────────────────── 18. 卷伍【浑天星海】：数据、镜头与按需重绘 ───────────────────────────
  // 由 docs/spacetime-atlas.json 压成的紧凑包：N=171 节点，R=337 条有向航线（每 7 个数一条）
  const ATLAS_PACK = "{\"v\":1,\"N\":[[\"SP-ZT-COSMOS\",6,0,-1,260,120,\"后荒古人间宇宙星盘\",\"九天十地残宇|遮天星海\",\"诸天万域共处\",\"圣人方可常态肉身横渡枯寂星域，斩道以下须借五色祭坛或古战船\",\"万道压制加重，帝兵镇压各族气运，七大生命禁区潜伏北斗\",\"贯穿遮天全纪元直至举教飞升仙域\",\"叶凡|黑皇|段德\",\"推演古星八卦坐标|感应星域大道压制|检视五色祭坛航线\",[157,166],\"Z-C0001,Z-C0686\"],[\"SP-ZT-BEIDOU\",6,1,0,260,120,\"北斗葬帝星\",\"北斗古星|葬帝星\",\"五大域圣地皇朝与七大禁区并立\",\"星辰本源浩瀚，成仙路将在东荒开启，七大禁区全数坐落或悬于东荒\",\"五大域（东荒、南岭、西漠、北原、中州）龙脉交汇，极道帝兵云集\",\"全纪元核心舞台，Z09 开启成仙路引发黑暗动乱\",\"叶凡|盖九幽|狠人大帝\",\"下钻五域山川舆图|巡视东荒七大禁区红圈|搭乘跨域传送域门\",[151,157],\"Z-C0027,Z-C1573\"],[\"SP-ZT-EARTH\",6,1,0,105,66,\"地球（洪荒古星）\",\"洪荒古星|成仙地母星|地球\",\"上古先秦练气士遗脉与昆仑大阵\",\"天地精气被锁入龙脉，末法枷锁严苛；泰山九龙拉棺为单向剧情启程\",\"泰山五色祭坛、昆仑成仙地、庐山葛洪九秘总诀、函谷关、东海蓬莱三仙岛\",\"Z01 启航离去，Z07 C0934 叶凡横渡回归解开地球旧秘\",\"叶凡|庞博|张文昌|葛洪\",\"登泰山玉皇顶勘五色祭坛|入庐山地宫寻九秘总纲|闯昆仑外围探龙脉杀阵\",[147,165,99],\"Z-C0001,Z-C0934,Z-C0951,Z-C1015\"],[\"SP-ZT-YINGHUO\",6,1,0,165,84,\"荧惑古星\",\"火星|荧惑\",\"须弥山阿弥陀佛遗迹封印\",\"赤色荒漠死寂无氧，地下五色祭坛通往北斗，封印破碎后神鳄横行\",\"大雷音寺铜匾与佛器（菩提子、金刚杵、鱼鼓），神鳄祖胎蛰伏古井\",\"Z01 C012-C015 九龙拉棺中途停靠破封\",\"鳄祖|叶凡|庞博|李小曼\",\"入大雷音寺古殿搜寻菩提子|守五色祭坛护同窗登棺|以佛器震慑神鳄\",[],\"Z-C0012,Z-C0015\"],[\"SP-ZT-ZIWEI\",6,1,0,96,174,\"紫微古星\",\"紫微星域|双皇祖星\",\"太阴教、广寒宫、人王殿、神州大教\",\"生命古星道统古老，太阴太阳双经发源地，设通往星空古路接引台\",\"汤谷扶桑不死神树残株、太阴真经与太阳真经遗刻、八景宫线索\",\"Z05 C0686-C0792 叶凡乘九龙拉棺抵此兼修双经\",\"叶瞳|老疯子|尹天德|神蚕道人\",\"赴汤谷寻太阳圣皇遗泽|探太阴教救护太阳血裔叶瞳|登古星祭坛返航北斗\",[152],\"Z-C0686,Z-C0698\"],[\"SP-ZT-HUOSANG\",6,1,0,402,182,\"火桑古星\",\"火桑星\",\"金乌一族（老金乌准帝坐镇）\",\"整颗古星烈焰精火熊熊，非火道强者或高阶修士难耐酷热\",\"火桑林太阳精火、金乌族准帝经文与太阳神石\",\"Z07-Z10 老金乌借此积蓄底蕴并在 Z10 C1763 先一步证道\",\"老金乌|陆鸦\",\"潜探火桑古林太阳火精|与金乌王族交涉或对决|勘查老金乌证道气机\",[67],\"Z-C0989,Z-C1192,Z-C1763\"],[\"SP-ZT-GOUCHEN\",6,1,0,180,195,\"勾陈古星\",\"勾陈星\",\"勾陈古教与荒古遗脉\",\"星路偏远，需跨域五色祭坛或圣人横渡\",\"古老神明遗台、星辰源矿与踏入古路的试炼节点\",\"Z07-Z08 星空古路前哨支线星辰\",\"古风|东方野\",\"借勾陈祭坛中转补给|搜寻太古残阵图谱|结识古路各星试炼者\",[],\"Z-C1200,Z-C1260\"],[\"SP-ZT-YONGHENG\",6,1,0,355,198,\"永恒星域\",\"永恒主星|科技炼器星域\",\"永恒古族（齐家、火麟族分支等）\",\"古修士神通与神源驱动的机甲战舰并存，星际舰队巡弋外空\",\"永恒蓝金伴生矿脉线索、神源战舰母坞、进化液配方\",\"Z08-Z09 星空远征与仙金寻觅支线\",\"齐琪|齐罗\",\"探访神源战舰炼器船坞|搜寻永恒蓝金碎料|与永恒大族赌斗切磋\",[],\"Z-C1360,Z-C1520\"],[\"SP-ZT-FEIXIAN\",6,1,0,445,132,\"飞仙古星\",\"飞仙星\",\"昆仑遗族与飞仙古教\",\"内蕴成仙路节点之一，法则刚烈，帝兵与禁区神念偶有投射\",\"飞仙瀑成仙光雨、昆仑遗族太阴人皇印、古战神石刻\",\"Z09 C1517 叶凡访昆仑遗族共议成仙路\",\"昆仑遗族大圣|浑拓大圣\",\"观飞仙瀑演法悟道|拜会昆仑遗族验看人皇印|布防成仙路异动\",[153],\"Z-C1517,Z-C1592\"],[\"SP-ZT-GULU\",6,1,0,416,72,\"人族星空古路\",\"试炼古路|神话古路|终极帝关\",\"接引使与第一城至终极古关护道盟\",\"斩道王者与圣人天骄血战争渡之地，越往后城关压制与血腥度越高\",\"人族第一城、百关试炼碑、神话古路彼岸神城、天帝拳创法星空\",\"Z08 C1260-C1500 核心争霸战场\",\"叶凡|戚天|霸王|大魔神|宁飞\",\"登人族第一城接取试炼令|闯神话古路与少年至尊决战|在星空演法自创帝拳雏形\",[164],\"Z-C1260,Z-C1399,Z-C1451\"],[\"SP-ZT-DIFU\",6,1,0,328,46,\"冥尊地府\",\"阴冥地府|地府冥土\",\"冥尊（段德前世渊源）与镇狱皇旧部\",\"死气阴雾笼罩，非轮回印持有者或圣道强者入内易遭尸毒通灵侵蚀\",\"历代古皇大帝残躯通灵葬坑、万物源鼎阴冥矿、阎罗殿遗址\",\"贯穿后荒古暗线，独立于三大杀手神朝之外的阴冥巨擘\",\"段德|镇狱皇\",\"持轮回印信物潜入阴冥探墓|阻截地府阴兵借道收尸|镇压尸祸通灵古尸\",[149,117],\"Z-C1705,Z-C1749\"],[\"SP-ZT-HUANGGU\",6,3,18,240,152,\"荒古禁地\",\"九圣山深渊|生命禁区·荒古\",\"狠人大帝（白衣女帝）与大成圣体荒奴\",\"削寿岁之力随深入倍增，严禁御空飞行，妄念推算深渊触发岁月注视\",\"九座圣山九妙不死药果实与神泉、青帝演化小仙域入口\",\"Z01 C027 降临食果返童，Z10 女帝出世平定大劫\",\"狠人大帝|荒奴|青帝\",\"在九圣山外围采摘神泉（严防削寿）|瞻仰深渊石刻而不起恶念|借禁地威名震退追兵\",[157],\"Z-C0027,Z-C0034,Z-C1820\"],[\"SP-ZT-TAICHU\",6,3,25,252,88,\"太初古矿\",\"生命禁区·太初\",\"太初禁区多位自斩古皇至尊\",\"越靠近矿心神念压制越重，夜晚常现红毛源鬼与诡异生物，禁轻入矿渊\",\"神源液、太初命石、万古奇石原矿、源神与源鬼老巢\",\"Z04-Z09 多次异动，Z10 C1806 叶凡入内斩源神源鬼平定禁区\",\"源神|源鬼|麒麟古皇残脉\",\"在古矿外围百里寻捡异种源石|以源天书定脉避开红毛生物|监视古矿至尊复苏征兆\",[],\"Z-C0337,Z-C1532,Z-C1806\"],[\"SP-ZT-BUSISHAN\",6,3,1,268,108,\"不死山\",\"生命禁区·不死山\",\"石皇等自斩古皇至尊\",\"东荒中部偏北黑色巨山群（与南域荒古禁地相隔遥远），无始杀阵残痕交织\",\"悟道古茶树（每年结百枚道韵茶叶）与树心悟道茶棺、玄武不死药踪迹\",\"Z06/Z09 石皇出世发动黑暗动乱，终被叶凡平定\",\"石皇\",\"趁悟道茶熟外溢时在山外夺取飘落茶叶|借无始道痕规避至尊神识|参战平定不死山动乱\",[151],\"Z-C0494,Z-C1582\"],[\"SP-ZT-SHENXU\",6,3,1,222,118,\"神墟\",\"生命禁区·神墟|古天庭南天门遗址\",\"神墟之主等自斩至尊\",\"东荒西部坠落的古天庭南天门化生，皇道杀机内敛\",\"蟠桃不死神药、神话古天庭残破石阶与仙池余韵\",\"Z09 参与黑暗动乱，后被大成叶凡踏平\",\"神墟之主\",\"远观南天门断壁参悟上古阵纹|防备神墟至尊出世吞食众生|寻访蟠桃神药遗叶\",[145],\"Z-C0517,Z-C1582\"],[\"SP-ZT-XIANLING\",6,3,1,284,122,\"仙陵\",\"生命禁区·仙陵\",\"长生天尊等自斩至尊（注：仙陵为东荒禁区而非独立古星）\",\"古碑林立仙雾缭绕实藏杀机，妄闯者化作陵土养分\",\"长生天尊《者字秘》源流、九妙与长生仙珍伴生物\",\"Z09 C1575 长生天尊显露者字秘发动动乱，终遭清算\",\"长生天尊\",\"探查仙陵外围古碑纪年|阻击仙陵猎食血食的使者|印证者字秘疗伤本源\",[146],\"Z-C1575,Z-C1582\"],[\"SP-ZT-LUNHUIHAI\",6,3,1,298,136,\"轮回海\",\"生命禁区·轮回海\",\"轮回之主、逍遥天尊\",\"东荒浩瀚银色内海，涉及时间与空间潮汐漩涡，禁绝寻常战船横渡\",\"逍遥天尊《行字秘》极速本源、银色轮回浪涛奇石\",\"Z09-Z10 逍遥天尊与轮回之主出世争仙路，终覆灭\",\"轮回之主|逍遥天尊\",\"在轮回海岸边感悟时间流速异象|防备轮回海至尊极速偷袭|打捞海底沉没古器\",[146],\"Z-C1582,Z-C1748\"],[\"SP-ZT-ZANGTIANDAO\",6,3,1,288,92,\"葬天岛\",\"生命禁区·上苍|悬空巨棺古岛\",\"葬天岛自斩至尊\",\"悬于东荒高天虚空之上的九口巨棺形状古岛，隐匿不显\",\"太古仙药残根与古棺葬道铭文\",\"Z10 C1774-C1776 显露真容并被天庭攻破\",\"弃天至尊\",\"以天眼通锁定东荒苍穹隐匿古岛|防备高空巨棺镇落奇袭|收缴葬天岛底蕴源石\",[],\"Z-C1774,Z-C1776\"],[\"SP-ZT-DH-NAN\",6,2,1,258,148,\"东荒南域总览\",\"东荒南部\",\"姬家、摇光圣地、太玄门与燕国六大洞天\",\"人族圣地世家林立，荒古禁地坐落其间，妖族青帝遗脉潜伏原始废墟\",\"灵墟洞天、妖帝坟冢、青铜仙殿深渊、太玄拙峰、姬家虚空祖地\",\"Z01-Z02 开篇核心区域，Z06 华云飞与摇光暗线收束\",\"叶凡|庞博|姬紫月|颜如玉|华云飞\",\"往返六大洞天与各大圣地坊市|探查原始废墟妖帝遗迹|识别摇光与狠人一脉暗桩\",[],\"Z-C0037,Z-C0055,Z-C0918\"],[\"SP-ZT-LINGXU\",6,3,18,246,158,\"灵墟洞天\",\"燕国六大洞天之一\",\"摇光圣地附属洞天（吴清风等驻守）\",\"燕国低阶修士启蒙门派，门规禁同门私下残杀但派系倾轧不断\",\"苦海启蒙残经、百草园灵药、后山古木清修崖\",\"Z01 C037 叶凡庞博入门起步，后燕国遭兽潮与妖帝坟波及迁徙\",\"吴清风|韩长老|韩飞羽|叶凡|庞博\",\"在吴清风小院静修参悟轮海|去百草园换取百草液冲关|惩治刁难同门的韩脉弟子\",[],\"Z-C0037,Z-C0054\"],[\"SP-ZT-YAODIFEN\",6,3,18,252,162,\"原始废墟·妖帝坟冢\",\"青帝阳坟阴墓\",\"东荒妖族（颜如玉、青蛟王争夺）\",\"上古杀阵与青莲帝威残留，阳坟喷薄海量精气与神藏，大能强闯亦喋血\",\"《道经》轮海卷金书、成仙鼎残片（绿铜块）、青帝心脏与青莲帝兵\",\"Z02 C055-C065 坟开夺宝，庞博被老妖神魂附体\",\"颜如玉|青蛟王|庞博|叶凡\",\"趁阳坟精气井喷混入夺取绿铜块|参悟《道经》轮海卷金页|护住庞博识海抵御妖魂夺舍\",[157],\"Z-C0055,Z-C0065\"],[\"SP-ZT-XIANGLONGDIAN\",6,3,18,266,164,\"青铜仙殿深渊\",\"东荒青铜仙殿入口\",\"历代狠人一脉与大能忌惮的绝地\",\"地下暗河连深渊，玄黄母气沉重如山岳，非神桥与强横肉身难近\",\"玄黄万物母气源根、仙泪绿金书页、张林尸骸遗刻\",\"Z02 C123-C128 叶凡冒险深入取得母气根，震动东荒大教\",\"摇光宿老|姬家宿老|叶凡\",\"潜入地下暗河收取玄黄母气根|借青铜殿禁制坑杀追击长老|拓印仙殿外壁残缺古字\",[],\"Z-C0123,Z-C0128\"],[\"SP-ZT-TAIXUAN\",6,3,18,270,152,\"太玄门·拙峰与星峰\",\"太玄百单八峰|拙峰\",\"太玄掌教、拙峰李若愚、星峰宿老\",\"百单八峰各承一道；拙峰荒芜无争藏自然大道，星峰暗受摇光狠人脉钳制\",\"神话九秘之《皆字秘》（十倍战力自然大道）、星峰百八星辰大阵与吞天暗桩\",\"Z02 C135-C148 拙峰九秘弓现世，叶凡悟皆字秘，孔雀王攻山\",\"李若愚|华云飞|孔雀王|姬紫月\",\"登荒凉拙峰劈柴观松参悟自然大道与皆字秘|查探星峰后山华云飞暗线|借护山九秘弓退敌\",[],\"Z-C0135,Z-C0148,Z-C0918\"],[\"SP-ZT-JIJIA\",6,3,18,236,144,\"东荒南域·荒古姬家\",\"姬水古地|虚空帝族（注：位于南域非北域）\",\"姬家家主与宿老团（虚空镜镇族）\",\"虚空大阵层层叠嶂，外人擅闯即遭大虚空术绞杀，核心经阁仅神王体与嫡脉可入\",\"极道帝兵虚空镜、《虚空经》全卷、大虚空术、浮空圣山灵脉\",\"贯穿全书南域第一荒古世家，Z09 虚空镜与先祖残灵喋血平动乱\",\"姬紫月|姬皓月|姬子|姬惠\",\"拜访浮空灵山与姬紫月兄妹论道|观摩虚空古阵学习空间步法|化解姬惠一脉与叶凡早年恩怨\",[157],\"Z-C0148,Z-C0520,Z-C1585\"],[\"SP-ZT-YAOGUANG\",6,3,18,278,146,\"东荒南域·摇光圣地\",\"摇光圣山\",\"摇光圣主与潜伏其内的狠人一脉宿老（龙纹黑金鼎镇教）\",\"圣光百八神环笼罩主峰，暗中培育吞天魔功与不灭天功传人猎食诸体本源\",\"极道圣兵龙纹黑金鼎、《摇光经》圣光术、狠人一脉暗殿\",\"Z01-Z09 长期暗线对手，Z07 斩摇光道身，Z09 C1645 星空斩摇光圣子本尊\",\"摇光圣子|姚曦|薇薇\",\"在摇光外门坊市打探各派天骄动向|警觉摇光护道者暗中觊觎特殊体质本源|与薇薇或姚曦秘密交换情报\",[],\"Z-C0125,Z-C1049,Z-C1645\"],[\"SP-ZT-DH-BEI\",6,2,1,260,96,\"东荒北域赤地\",\"北域大漠戈壁\",\"荒古姜家、瑶池圣地、圣城、十三大寇与太古诸皇族\",\"万里赤地寸草难生，源脉与古矿深埋地下，十三大寇横行绿洲截杀圣地车队\",\"紫山、圣城石坊、源城、太初古矿、神蚕岭、万龙巢、火麟洞、血凰山\",\"Z03-Z04 核心冒险与赌石破咒舞台\",\"姜太虚|黑皇|涂飞|张五爷|安妙依\",\"深入赤地用源天眼寻脉定穴|结交十三大寇绿洲豪杰|提防月夜沙海红毛不祥\",[],\"Z-C0184,Z-C0322\"],[\"SP-ZT-ZISHAN\",6,3,25,256,82,\"北域紫山（古皇山）\",\"无始道场|天皇旧巢\",\"无始钟与黑皇镇守，内部囚禁太古生物与不死天皇部众\",\"非携《源天书》改换山川大势或持极道帝兵不可强闯；紫色石壁困死历代天骄\",\"《无始经》石壁道痕、《源天书》银书、被困四千年的神王姜太虚（授斗字秘）、神女炉、无始钟\",\"Z03 C191 首入紫山得源天书与斗字秘；Z04 C380 持神女炉三攻紫山救出姜太虚\",\"姜太虚|黑皇|无始大帝|神王体遗骸\",\"循源天阵纹潜入外层石室寻《源天书》|隔石壁向白衣神王姜太虚请教斗字秘与心之神藏破法|备齐神药与重器提前营救神王出困\",[162],\"Z-C0191,Z-C0197,Z-C0380\"],[\"SP-ZT-SHENGCHENG\",6,3,25,268,96,\"北域圣城与各大石坊\",\"东荒第一圣城|天妖宫阙|妙欲庵\",\"各大圣地荒古世家共同驻守执掌石坊\",\"悬浮天穹的巨城，城内铁律严禁大能生死私斗（违者共诛），可登生死战台或对赌源石\",\"摇光/姬家/姜家/瑶池/大夏/天妖各大石坊奇石（麒麟神药种子、神蚕公主、九窍石人）、化龙池\",\"Z04 C322-C450 赌石封神与四极渡劫破诅咒核心枢纽\",\"安妙依|彩云仙子|神蚕公主|姜逸飞|夏一鸣\",\"逛各大石坊天字号石园以源天术切仙珍|赴妙欲庵听安妙依抚琴论道|租借圣城化龙池洗礼肉身并赴城外引雷破四极诅咒\",[],\"Z-C0326,Z-C0374,Z-C0410,Z-C0421\"],[\"SP-ZT-JIANGJIA\",6,3,25,244,94,\"东荒北域·荒古姜家\",\"恒宇帝族\",\"姜家圣主与太上长老（恒宇炉镇族）\",\"火域外围重兵拱卫，嫡庶支脉分明（姜逸晨一脉曾排挤神王后人姜婷婷）\",\"极道帝兵凰血赤金恒宇炉、《恒宇经》（四极卷天下第一）、离火神炉仿品\",\"Z03-Z04 接回太阴之体姜婷婷，姜太虚归位后威震北域\",\"姜太虚|姜逸飞|姜婷婷|姜采萱|姜怀仁\",\"护送姜婷婷认祖归宗唤醒太阴神体|随神王参悟《恒宇经》四极卷与九秘斗字诀|去第六层火域借神焰淬炼本命鼎\",[157],\"Z-C0280,Z-C0383,Z-C0490\"],[\"SP-ZT-YAOCHI\",6,3,25,276,86,\"瑶池圣地与瑶池旧地\",\"西皇圣地\",\"瑶池王母与瑶池圣女（西皇塔镇教）\",\"清净女修圣地；瑶池旧地仙池石刻暗藏无始与西皇道痕，黑皇曾蹲守于此\",\"仙泪绿金西皇塔、《西皇经》（道宫卷最强）、蟠桃不死神药残株、仙池灵液\",\"Z03 C238 旧地遇黑皇，Z06 C807 召开瑶池万族盛会\",\"瑶池圣女|黑皇|杨怡\",\"探访瑶池故地观摩西皇与无始石刻|在万族盛会携封神榜与圣皇子震慑太古王族|求取蟠桃仙酿洗涤道宫五脏\",[157],\"Z-C0238,Z-C0807\"],[\"SP-ZT-SHENGYA\",6,3,1,274,112,\"圣崖\",\"大成圣体晚年坐化崖\",\"封神榜自主镇守不死道人，大成圣体神祇念盘踞\",\"无始自不死山截出的断崖，禁空且遍布皇道阵纹，太古准皇闯入亦饮恨\",\"大成圣体遗蜕与圣血、神话九秘之《行字秘》玉书、高悬天宇的封神榜\",\"Z04 C494-C499 叶凡黑皇登崖得行字秘与圣体传承，Z06 借封神榜赴瑶池\",\"不死道人|大成圣体神祇念|黑皇\",\"沿无始阵纹攀登圣崖寻觅《行字秘》古棺|以圣体金血共鸣前贤遗骨受法|绝不轻易揭动镇压不死道人的封神榜\",[162],\"Z-C0494,Z-C0499\"],[\"SP-ZT-WANLONGCHAO\",6,3,25,284,78,\"太古皇族祖地群（万龙巢/火麟洞/血凰山/神蚕岭/原始湖）\",\"万龙巢|火麟洞|血凰山|神蚕岭|原始湖\",\"太古各大皇族古王与古皇子女（万龙铃等极道皇兵镇压）\",\"深埋龙脉仙金矿底，太古杀阵密布，Z06 万族复苏后陆续破源出世\",\"龙纹黑金矿气、麒麟古经、凤翅鎏金镗、神蚕九变秘典、古皇龙气\",\"Z03 初探万龙巢得龙气，Z06-Z08 与火麟儿、凰虚道、元古等太古皇子交锋论道\",\"火麟儿|火麒子|龙女|凰虚道|元古|神蚕公主\",\"趁古族未全苏醒潜入万龙巢外围采摘伴生草|与龙女或神蚕公主结盟化解部分皇族敌意|在古路与太古皇子光明决战\",[151],\"Z-C0250,Z-C0807,Z-C1582\"],[\"SP-ZT-TIANXUAN\",6,3,1,264,132,\"东荒中域·天璇遗址与紫府圣地\",\"天璇废墟|紫府圣地|大衍万初道一\",\"天璇幸存者卫易与老疯子；紫府圣地（紫霞先天道胎）\",\"天璇举教攻荒古禁地覆灭仅存断垣；紫府群峰紫气东来契合道胎修行\",\"天璇行字秘与步法残痕、紫府先天紫气洞府、东荒火域九层神焰（炼器圣地）\",\"Z02-Z05 结识先天道胎紫霞与天璇老疯子，借火域第六至八层炼万物母气鼎\",\"老疯子|卫易|紫霞\",\"赴东荒火域引仙火锤炼本命古器|在天璇断碑前体悟老疯子破茧执念|与紫府先天道胎紫霞印证大道交感\",[],\"Z-C0130,Z-C0647,Z-C1793\"],[\"SP-ZT-ZHONGZHOU\",6,2,1,230,118,\"中州四大皇朝与奇士府\",\"中州祖龙脉|奇士府\",\"大夏、九黎、神州、古华四大不朽皇朝与奇士府\",\"龙脉纵横十万年皇朝林立，奇士府面向五域招揽年轻一代翘楚开启星空古路前哨\",\"太皇剑、九黎图、奇士府仙珍秘境、阴阳教与霸王山驻地\",\"Z05 C556 入奇士府争锋，结交盖九幽与夏九幽\",\"盖九幽|夏九幽|夏一鸣|大夏皇主|老府主\",\"持荐信入中州奇士府与五域天骄切磋|观摩大夏《太皇经》化龙攻伐剑意|拜谒人族准帝盖九幽请教渡劫大道\",[157],\"Z-C0556,Z-C0800,Z-C1119\"],[\"SP-ZT-QINLING\",6,3,33,218,124,\"中州秦岭·化仙池与秦门石壁\",\"秦岭龙脉|化仙池\",\"秦岭源术世家、秦门与各大皇朝共探\",\"万古祖龙脉汇聚之地，地宫大墓机关凶险，化仙池暗藏青帝成道旧痕\",\"秦门后山石壁《兵字秘》（控万兵真解）、化仙池仙珍碎片、中州仙府世界\",\"Z05 C615-C628 叶凡于秦门后山悟透兵字秘，大闹化仙池\",\"段德|黑皇|庞博|夏一鸣\",\"在秦门后山残碑静悟《兵字秘》夺控敌器|携源天书与段德黑皇共探秦岭大帝疑冢|潜入化仙池打捞仙金残片\",[],\"Z-C0615,Z-C0628\"],[\"SP-ZT-XIMO\",6,2,1,198,122,\"西漠·须弥山大雷音寺\",\"西漠佛土|须弥山\",\"大雷音寺、小西天、金刚寺（阿弥陀佛信仰神力护山）\",\"浩瀚佛国沙漠，整座须弥山凝聚历代信徒浩瀚愿力，外道魔功入内受佛光灼烧\",\"阿弥陀佛帝经与信仰金身、六字大明咒、古佛舍利、星空古路接引佛门\",\"Z07-Z08 须弥山风云，Z08 C1508 安妙依赴西漠斩断红尘兵解圆寂\",\"安妙依|摩柯|老僧\",\"登须弥山观摩信仰之力凝聚神胎之弊与利|赶在 C1508 前入西漠挽回安妙依兵解宿命|参悟佛门降魔杵与度化真言防御心魔\",[163],\"Z-C0980,Z-C1508\"],[\"SP-ZT-BEIYUAN\",6,2,1,252,68,\"北原冰川·王家与黄金家族\",\"北原大地\",\"北帝王腾家族、北原黄金家族（金赤霄一脉，与东荒太古黄金窟分立）、冰神宫\",\"万里冰原寒风凛冽，民风彪悍崇拜乱古大帝遗风\",\"乱古大帝遗迹与乱古战斧虚影、王腾所得《前字秘》与帝尊古战车\",\"Z05-Z07 北帝王腾崛起争霸，Z07 C1084 叶凡斩王腾夺前字秘\",\"王腾|王冲|金赤霄\",\"深入北原冰川古迹感悟乱古百败战意|迎战乱古传人北帝王腾夺取《前字秘》与古战车|分辨北原人族黄金家族与太古黄金族阵营\",[],\"Z-C0580,Z-C1084\"],[\"SP-ZT-NANLING\",6,2,1,248,178,\"南岭蛮荒·妖皇殿与天帝山\",\"南岭十万大山\",\"南岭蛮族部落与妖皇殿\",\"瘴气遮路，进山要辨兽道，入殿需得当地人应允\",\"蛮族炼体古方与瘴林兽道\",\"东方野来自蛮族，齐麟与妹妹的来历随遮天正篇揭晓\",\"东方野|齐麟|齐祸水\",\"向蛮族修士求一场角力|跟向导辨认兽道|征得主人应允后拜访妖皇殿\",[],\"Z-C0657,Z-C0658,Z-C1377\"],[\"SP-ZT-YUAN-CITY\",6,3,25,248,98,\"北域源城\",\"赌石前哨城\",\"北域各大寇与世家源石交易重镇\",\"鱼龙混杂不问出身，但切出稀世奇珍出城即遭大寇与圣地暗探盯梢\",\"源术世家废石堆、绿铜锈伴生石料、北域地下风媒情报站\",\"Z03 C184 初入北域立威切石起点\",\"张五爷|涂飞|李黑水\",\"在废石摊捡漏磨砺源天眼|与张五爷论源术口诀|借大寇门路隐匿行踪\",[],\"Z-C0184,Z-C0212\"],[\"SP-ZT-DAKOU-OASIS\",6,3,25,238,86,\"北域十三大寇绿洲\",\"流沙绿洲\",\"涂天、李恒、姜义、吴道、柳枫等十三大寇联盟\",\"外围布有迷失源阵，与摇光姬家势同水火，重江湖义气\",\"吞天魔罐盖子（涂天执掌）、大寇私藏古经秘宝库、跨域隐秘传送台\",\"Z03-Z06 叶凡重要盟友据点\",\"涂天|涂飞|李黑水|吴中天|柳寇\",\"与涂飞李黑水痛饮结盟共抗大教追杀|借用大寇私密域门突袭敌营|请动大寇老辈持禁器助拳\",[],\"Z-C0212,Z-C0279,Z-C0323\"],[\"SP-ZT-HUOYU\",6,3,1,262,138,\"东荒火域九重焰\",\"九层火域\",\"五域炼器师公认圣地（深层有太古神明残火）\",\"共分九层：下五层凡火灵火，第六层紫气神焰，第七层五色雾霭，第八九层混沌仙火，圣主入深层亦焚灭\",\"炼制本命鼎与极道雏形的最佳仙火、第九层残破古器火精\",\"Z02-Z07 叶凡多次入火域祭炼万物母气鼎并坑杀强敌\",\"叶凡|姬海月\",\"引第六层紫火熔炼母气或仙金|诱引追杀大能入第七八层火海借火焚敌|窥探第九层混沌火中神秘器影\",[],\"Z-C0129,Z-C0485\"],[\"SP-ZT-LIHUO-CAVE\",6,3,18,242,162,\"燕国金霞洞天与马云旧窟\",\"燕国六洞天支脉\",\"金霞、玉鼎、松鹤等燕国洞天联盟\",\"灵气稀薄但毗邻荒古禁地与妖帝坟，大乱时首当其冲\",\"基础御虹飞剑、百草灵田、世俗王朝供奉通道\",\"Z01-Z02 燕国风云过渡区\",\"黎琳|李瑞|张文昌\",\"整合燕国小门派建立外围世俗耳目|安置泰山同窗亲友避祸|采集基础炼丹灵草\",[],\"Z-C0042,Z-C0078\"],[\"SP-ZT-KUNLUN\",6,3,2,98,62,\"地球·昆仑成仙地\",\"万神之乡|昆仑仙山\",\"九十九龙山帝尊古阵与白虎/玄武神药守护兽\",\"九十九条大龙拱卫仙池，杀阵密布可斩准帝，深处直通帝尊假死炼世界鼎暗窟\",\"成仙池孕仙液、飞仙石、人形不死药与白虎神药、炼神壶残迹\",\"Z07 C1015 初探外围，Z10 C1809-C1821 三帝决战帝尊终极战场\",\"叶凡|狠人大帝|无始大帝|帝尊\",\"以源天极境步法穿行九十九龙山外围|收取成仙池畔孕育的神液仙珍|大成后联手女帝无始轰穿帝尊世界鼎\",[147,165,100],\"Z-C1015,Z-C1809,Z-C1821\"],[\"SP-ZT-LUSHAN\",6,3,2,108,70,\"地球·庐山地宫与函谷关\",\"葛洪仙府|先秦古关\",\"道家葛洪遗蜕与老子西出函谷道痕\",\"锁龙井下藏紫金神棺，函谷关外星空祭坛直连域外星路\",\"《九秘总诀》石刻（《遮天》C0951 核定九秘真名）、龙虎丹炉残药、青牛车辙道韵\",\"Z07 C0951-C1024 叶凡得九秘总纲并由此再踏星路返北斗\",\"庞博|黑皇|李牧\",\"下锁龙井拓印葛洪所留九秘总纲|修复函谷关外上古五色祭坛|护持地球父母亲友延寿安居\",[],\"Z-C0951,Z-C1024\"],[\"SP-ZT-PENGLAI\",6,3,2,116,68,\"地球·东海蓬莱与三仙岛\",\"蓬莱仙岛|方丈瀛洲\",\"东海残存古修士门阀（徐福遗踪）\",\"海外迷雾折叠空间与外界隔绝，修士故步自封觊觎外来圣药\",\"海底太古神铁、先秦炼丹手札、深海蛟龙巢\",\"Z07 C1015-C1019 叶凡横扫东海夺宝立威\",\"叶凡|东海大寇\",\"破开东海迷雾折服海外遗修|搜刮三仙岛上古遗留药田|追查先秦徐福出海东渡线索\",[103],\"Z-C1015,Z-C1019\"],[\"SP-ZT-SHASHOU-NEST\",6,3,1,214,96,\"地狱与人世间杀手神朝老巢\",\"杀手天庭旧脉|血色魔窟\",\"远古三大杀手神朝（地狱、人世间；古杀手天庭仅余齐罗）\",\"藏于域外残破大陆与虚空夹缝，专司暗杀圣子大能，布有戮仙刺杀阵\",\"杀手圣兵戈剑、虚空隐匿神衣、收编古杀手天庭传人齐罗契机\",\"Z08 C1198-C1207 叶凡踏古路前连根拔除地狱与人世间老巢\",\"齐罗|地狱圣主|人世间之主\",\"携源天阵台推算杀手神朝隐匿坐标|收服古杀手天庭遗脉齐罗执掌暗影情报|荡平地狱与人世间积累的万年源库\",[],\"Z-C0462,Z-C1198,Z-C1207\"],[\"SP-ZT-TIANTING\",6,2,0,260,106,\"叶凡天庭总坛\",\"后荒古天庭\",\"叶凡、黑皇、庞博、圣皇子、叶瞳、小松等天庭诸部\",\"汇聚北斗与星空精华重筑南天门，护教杀阵融合无始与源天绝学\",\"万物母气鼎镇压气运、蟠桃与不死药园、诸天跨域阵台总枢\",\"Z07 初立名号，Z09-Z10 壮大为平定禁区并举教入仙域的不朽皇庭\",\"叶凡|姬紫月|庞博|黑皇|圣皇子|叶瞳|小松\",\"颁布天庭征伐与庇护众生法旨|调配万域纯净源矿扩建护山杀阵|在Z10率举教部众轰开仙域大门\",[145,168],\"Z-C1110,Z-C1790,Z-C1821\"],[\"SP-ZT-DAXIA\",6,3,33,226,112,\"中州大夏皇都与太皇阁\",\"大夏神朝\",\"大夏皇主、夏一鸣、小尼姑（太皇剑镇国）\",\"皇道龙气护都，化龙秘境攻伐天下第一\",\"极道帝兵太皇剑、《太皇经》化龙卷、皇都祖庙龙髓\",\"Z05-Z09 稳定盟友皇朝\",\"夏一鸣|大夏皇主\",\"与小尼姑和夏一鸣切磋化龙剑气|借观皇都龙脉走势|联防中州异变\",[157],\"Z-C0560,Z-C0810\"],[\"SP-ZT-JIULI\",6,3,33,236,112,\"中州九黎神朝\",\"九黎魔山\",\"九黎皇主与大魔神（九黎图镇国）\",\"上古巫魔神纹笼罩皇城，擅长阵图困杀\",\"极道帝兵九黎图（一图锁乾坤）、《九黎古经》\",\"Z05-Z10 中州霸主之一\",\"九黎皇主|大魔神\",\"参研九黎神纹封印之术|与九黎皇室互通有无|共抗成仙路动乱\",[157],\"Z-C0570,Z-C1580\"],[\"SP-ZT-BAWANGSHAN\",6,3,33,222,108,\"霸体祖星与中州霸王山\",\"苍天霸体一脉\",\"大成霸体宣明与霸王（圣体万古宿敌）\",\"紫色苦海霸血杀气冲霄，与荒古圣体见面即分生死\",\"苍天霸血本源、紫色神钟与霸体九种神形古秘\",\"Z08 古路斩霸王，Z10 C1726 圣体大成决战大成霸体宣明\",\"宣明|霸王\",\"磨砺肉身迎战同阶苍天霸体传人|夺取紫色霸血印证圣体本源|防备大成霸体在成仙路背后发难\",[],\"Z-C1420,Z-C1726\"],[\"SP-ZT-HUANGJIN-CAVE\",6,3,25,290,84,\"东荒太古黄金窟\",\"黄金古皇祖地（与北原人族黄金家族分立）\",\"太古黄金皇族与黄金天女（黄金锏镇族）\",\"遍地庚金杀气如刀，非古皇血裔接近即受黄金神芒割裂\",\"极道皇兵黄金锏、道劫黄金碎矿、《黄金古皇经》\",\"Z06 万族出世争霸要冲\",\"黄金天女\",\"辨清太古黄金窟与北原金家差异|迎战手持皇兵仿品的黄金天女|搜集道劫黄金残料\",[151],\"Z-C0808,Z-C0870\"],[\"SP-ZT-YAOZU-CAMP\",6,3,18,254,170,\"东荒妖族青莲驻地与秦瑶孤峰\",\"颜如玉驻地|秦瑶闭关峰|秦瑶孤峰|青蛟王小世界|妖族小世界\",\"青帝后人颜如玉、孔雀王、南妖齐麟、秦瑶\",\"隐于南域深山灵谷，青莲帝威庇护妖修\",\"青莲帝兵威慑、妖族天妖八式、秦瑶苦修孤峰（Z06 C0832 坐化心魔节点）\",\"Z02-Z06 关键情感与盟友支线，C0832 见孤坟后锁死秦瑶已逝不可逆\",\"颜如玉|秦瑶|南妖|齐祸水\",\"赶在 Z06 C0832 前赴驻地化解秦瑶冲击仙台心魔|与南妖齐麟和齐祸水切磋妖皇古术|借青莲帝兵遥相呼应震慑摇光\",[],\"Z-C0148,Z-C0832,Z-C0833\"],[\"SP-ZT-FIRST-CITY\",6,3,9,406,76,\"人族古路第一城与接引关\",\"星空第一关\",\"接引使坐镇执掌古路资格\",\"五域与诸生命古星天骄汇聚首站，登天路须过试炼碑检验骨龄与战力\",\"万域英杰榜石碑、星空古兽材料黑市、通往后五十关星门\",\"Z08 C1260 叶凡初踏星空古路扬名起点\",\"接引使|东方野|圣皇子|叶瞳\",\"触摸试炼古碑留名震动第一城|采购域外星骸修补战甲|集结故友组队进军古路深处\",[],\"Z-C1260,Z-C1280\"],[\"SP-ZT-MYTH-ROAD\",6,3,9,426,66,\"神话古路与帝关战场\",\"至尊古路|葬帝古关\",\"历代少年至尊道痕烙印与终极城主\",\"古路后段各大星域古路交汇，大圣与准帝级血战频发\",\"少年天尊大帝烙印试炼场、神痕紫金塔材料、天帝拳圆满战场\",\"Z08 C1399-C1490 叶凡横扫神话古路登临准帝绝巅\",\"帝天|大魔神|向宇飞|砍柴老人\",\"闯神话彼岸硬撼古代少年天尊烙印|收集神痕紫金熔铸辅助证道器|夺取星空古路终极魁首气运\",[],\"Z-C1399,Z-C1451\"],[\"SP-ZT-XIANLU-GATE\",6,3,1,266,102,\"北斗成仙路裂隙\",\"东荒成仙大裂谷\",\"七大禁区至尊与诸天准帝大圣云集争夺\",\"时间、地点、战力三者缺一不可；亿万光雨喷薄伴随仙域混沌雷霆\",\"成仙光雨洗礼、不死天皇暗伏袭杀点、极道至尊连环碰撞遗址\",\"Z09 C1573-C1608 成仙路崩断引发史上最惨烈黑暗动乱\",\"大成圣体|盖九幽|石皇|长生天尊|不死天皇\",\"在仙路外围截取一缕不死物质延寿|联手大成圣体与盖九幽死战黑暗至尊护住亿万生灵|提防不死天皇躲在仙路尽头偷袭\",[145],\"Z-C1573,Z-C1582,Z-C1608\"],[\"SP-WM-COSMOS\",2,0,-1,260,120,\"乱古九天十地与界海总星盘\",\"乱古大宇宙\",\"九天长生世家、上界三千州大教、边荒帝关与异域对峙\",\"下界八域漂流于界壁之外形同牢笼，仙域界门紧闭，界海浩瀚无边\",\"以身为种新法萌芽地、原始之门、界海堤坝\",\"贯穿《完美世界》C0001-C2015 全程\",\"石昊|柳神|孟天正\",\"俯瞰八域、三千州、九天与界海格局|感应天地长生物质消长|锁定跨界通道门槛\",[139,146],\"W-C0001,W-C0619,W-C1877\"],[\"SP-WM-8REALMS\",2,1,55,120,165,\"漂流下界八域总览\",\"天地玄黄宇宙洪荒八域|下界牢笼\",\"荒域石火古国、不老山分支与上界大教投影\",\"天地玄黄宇宙洪荒八域（C0433核定）漂流界壁外，法则压制尊者之上难长留\",\"大荒石村、补天阁、百断山、北海鲲鹏巢、虚神界通道\",\"W01-W04 下界崛起与七神下界主舞台，W09 回归石村\",\"石昊|柳神|石毅|火灵儿\",\"穿行八域古传送阵|防备上界大教跨界法旨干预|巡查荒域大荒边界\",[139],\"W-C0433,W-C0448,W-C1684\"],[\"SP-WM-SHICUN\",2,3,56,102,176,\"荒域大荒·石村\",\"罪血祖村|柳神驻地\",\"柳神（焦黑古柳祭灵）与石云峰、石林虎族人\",\"村口焦黑雷击柳木镇守，太古凶兽与上界法旨莫敢侵犯分毫\",\"柳神秩序神链传法、大荒太古遗种真血鼎烹、小不点至尊骨涅槃温床\",\"W01 C0001 托孤起步，W09 C1700 归村种柳，W10 独断万古净土\",\"石昊|柳神|石云峰|石林虎|毛球|小红\",\"在焦黑柳树下静坐请教原始骨文与搬血极境|率石村青壮入大荒猎取狻猊真血熬药|在W01保护幼年小不点或提前赴武王府追骨\",[141],\"W-C0001,W-C0003,W-C0086,W-C1700\"],[\"SP-WM-WUWANGFU\",2,3,56,132,160,\"石国皇都与武王府\",\"石都|雨王府\",\"石国人皇、武王府石毅一脉、雨族\",\"皇都龙气与人皇印镇守；武王府内部大娘一脉狠辣夺骨植予重瞳石毅\",\"幼年石昊第一块天生至尊骨去向、石国人皇传承宝库、西陵兽山兽皇骨书\",\"W01 C0055 回溯挖骨旧恨，W03 大闹武王府与雨族，W04 C0454 继位少年人皇\",\"石毅|石子陵|秦怡宁|雨王|石皇\",\"在 W01 C0056 前潜入武王府阻止挖走第一块至尊骨|闯雨王府清算大荒围杀旧账|执掌石国人皇剑统御亿万里疆土\",[],\"W-C0055,W-C0220,W-C0454\"],[\"SP-WM-BUTIANGE\",2,3,56,114,152,\"荒域·补天阁\",\"神藤净土\",\"守阁老藤（葫芦藤祭灵）、慕炎老祖、补天阁主、夏幽雨\",\"上古净土山门，W02 末老藤寿元干枯之际遭拓跋、雨族、兽山等群敌围攻\",\"补天镇教骨文残篇、神藤不灭霞光洗礼、通往百断山试炼名额\",\"W02 C0096 入阁，C0190-C0196 群敌灭阁之战（关键改命救护点！）\",\"慕炎|夏幽雨|熊飞|卓云长老\",\"在神藤下参悟上古净土雷音锻造洞天|赶在 W02 C0190 前备好神泉宝药驰援补天阁保住老藤与慕炎|肃清阁内勾结外族的叛徒长老\",[],\"W-C0096,W-C0190,W-C0196\"],[\"SP-WM-BAIDUAN\",2,3,56,124,178,\"百断山秘境\",\"上古小世界战场\",\"上古神明遗留试炼场（仅限骨龄达标少年进入）\",\"断山禁制压制尊者大能，六年一开，逾期不出会遭法则排斥碾碎\",\"不老泉神液、打神石、分宝崖古器、《原始真解·神引篇》骨块线索、猴儿酒\",\"W02 C0117-C0168 石昊横扫纯血生灵夺不老泉收打神石\",\"火灵儿|云曦|打神石|金翅大鹏少年\",\"闯百断山灵药园收取不老泉与打神石|在火桑树下初识火国公主火灵儿与紫衣云曦|登分宝崖收取太古遗留残宝\",[],\"W-C0117,W-C0168\"],[\"SP-WM-XUSHEN\",2,2,56,142,145,\"虚神界与天空战场\",\"精神信仰古界|黑暗牢笼\",\"鸟爷、精璧大爷与虚神界古老规则意志\",\"元神意识进入而肉身留外界，破极境即赐原始宝骨奖励，深处设镇压异域生灵的黑暗牢笼\",\"搬血与十洞天破极境青铜碑（可得《原始真解》拼图）、天空战场（双石决战台）\",\"W02 C0087 初破纪录，W03 C0373 天空战场斩石毅，后期抵御异域精神入侵\",\"鸟爷|精璧大爷|石毅|重瞳女|石昊\",\"冲击虚神界初始通道极境石碑赢取神引骨块|登天空战场与重瞳者石毅展开生死决战|向鸟爷与精璧大爷打探黑暗牢笼底细\",[],\"W-C0087,W-C0373\"],[\"SP-WM-BEIHAI\",2,3,56,92,148,\"荒域外海·北海鲲鹏巢\",\"鲲鹏残巢\",\"十凶鲲鹏遗留残巢与海上列强争夺\",\"位于荒域外海北海汪洋，阳极阴极场域交替，化灵境以下触之成灰\",\"十凶《鲲鹏宝术》完整原始符骨、乌金真羽、青铜母气残殿、化灵三阶悟道海眼\",\"W03 C0237-C0262 石昊夺鲲鹏宝术，初遇清漪与魔女\",\"清漪|魔女|海神后人|莫殇|鲲鹏子\",\"乘骨船闯北海海眼登临鲲鹏古巢夺取原始符骨|与补天教清漪和截天教魔女周旋斗智|借阳极神山洗礼圆满化灵三阶\",[141],\"W-C0237,W-C0261,W-C0262\"],[\"SP-WM-BULAOSHAN\",2,3,56,148,174,\"下界不老山与原始之门\",\"秦族秘界\",\"不老天尊与秦族分支（秦怡宁与双骨秦昊被困处）\",\"跨界坐落于荒域与邻域交界，内藏连通太古禁忌的「原始之门」投影\",\"五行山下压的不老天尊真身、秦昊体内仙古神灵骨、柳神与小塔轰开的原始之门\",\"W04 C0480-C0560 石昊掀翻不老山救回父母，柳神与小塔入原始之门血战\",\"秦怡宁|石子陵|秦昊|柳神|小塔\",\"单枪匹马闯不老山接回石子陵夫妇|观摩柳神与小塔联手劈开原始之门风采|在W04 C0576七神下界时防备仙殿绿铜锈咒暗算\",[],\"W-C0501,W-C0576,W-C0594,W-C0600\"],[\"SP-WM-HUOGUO\",2,3,56,112,188,\"荒域火国祖地与魔灵湖\",\"朱雀圣皇国（注：与上界罪州火桑林分立）\",\"火皇与朱雀祭灵（魔灵湖天蛛盘踞邻境）\",\"大地赤红地火喷涌，大劫将至时火皇举族暗迁上界罪州火桑林\",\"朱雀祖坛涅槃圣火、药都丹方、魔灵湖金色天蛛遗宝\",\"W03-W04 下界大劫前夕火灵儿辞别之地\",\"火灵儿|火皇\",\"赴火国祖坛借涅槃火淬炼铭纹宝骨|在八域大劫前与火皇约定上界火桑林护持方案|荡平觊觎荒域的魔灵湖尊者\",[],\"W-C0280,W-C0440\"],[\"SP-WM-3000ZHOU\",2,1,55,216,138,\"上界三千道州总览\",\"上界三千州\",\"仙殿、补天教、截天教、天国、冥土、天人族等百教争霸\",\"每州广阔堪比下界数域，初代与古代怪胎封存仙源争三千州魁首\",\"元天秘境、罪州火桑林、天州仙古入口、天仙书院、五行州\",\"W05-W06 C0619-C1039 石昊化名荒与昊天横推初代与教主主舞台\",\"石昊|曹雨生|清漪|月婵|帝冲|十冠王|谪仙\",\"隐去真容周游三千州搜集雷帝与至尊秘藏|报名三千道州天才大战迎战六冠王宁川|反猎天国与仙殿派出的猎杀者\",[139],\"W-C0619,W-C1026\"],[\"SP-WM-YUANTIAN\",2,3,65,202,148,\"元天秘境与至尊道场\",\"元天古境\",\"元天至尊遗留秘境，三千州大教年轻初代共闯\",\"压制真一与天神，雷霆绝地密布，藏第三杀阵残角\",\"十凶《雷帝宝术》雷劫石刻、神引后续感悟、初遇小胖子曹雨生并斩仙殿传人帝冲\",\"W05 C0666-C0693 石昊扬名上界首战\",\"曹雨生|帝冲|魔女|石昊\",\"闯最深处雷池拓印十凶《雷帝宝术》|与背负第三杀阵的胖道士曹雨生结为生死挚友|强势击毙仙殿年轻大人帝冲夺其真羽神甲\",[146],\"W-C0666,W-C0672,W-C0691\"],[\"SP-WM-HUOSANG\",2,3,65,228,156,\"罪州·火桑林\",\"罪血古州|采桑溪畔\",\"下界迁入的火皇遗部与采桑女火灵儿；外受罪血污名排挤\",\"火桑花常年殷红如火，W08 C1648 帝关破城时整座罪州被安澜一只大手抓入异域（重大改命节点！）\",\"罪血额骨荣耀共鸣台、火桑古树神火、石昊与火灵儿清修木屋\",\"W05 C0795 重逢火灵儿，W08 C1648 遭安澜抓走整州（可提前改道转移！）\",\"火灵儿|石昊|火皇\",\"在罪州火桑花雨下重逢采桑女火灵儿|洗刷边荒七王后裔被污蔑的「罪血」冤名|赶在 W08 帝关决战前以乾坤袋或石村柳枝提前将火桑林全族转移避劫\",[],\"W-C0795,W-C1648\"],[\"SP-WM-TIANREN\",2,3,65,208,128,\"天人族天之城\",\"昔日皇族驻地\",\"天人族护道宿老（曼珠沙华、栖霞、幽宇）\",\"护城法阵残存昔日六大天人余威，忘恩负义囚禁有大恩的少年荒\",\"飞仙石、雷帝甲胄线索、天人血脉秘池\",\"W05 C0703-C0721 石昊脱困立誓清算，后期一战踏平天之城\",\"云曦|幽宇|栖霞|曼珠沙华\",\"识破天人族栖霞翻脸设局提前抽身|区分紫衣云曦的善意与天人族高层的背信弃义|修成归来横推天之城讨还飞仙石公道\",[],\"W-C0703,W-C0721\"],[\"SP-WM-XIANDIAN\",2,3,65,234,132,\"上界仙殿青铜古宫\",\"残仙老巢\",\"仙殿残仙（曾偷袭鲲鹏、施放绿铜锈咒与折仙咒）\",\"青铜古殿伴混沌雾移动，残仙真仙级道果蛰伏，至尊境以下硬闯必死\",\"绿铜母气仙殿本体、折仙咒源头祭坛、仙泉古药园\",\"W04 幕后下咒，W09 C1724-C1726 石昊强势镇杀仙殿残仙（中折仙咒）\",\"残仙|帝冲\",\"收集克制仙殿绿铜锈与折仙咒的雷劫液和奇异神石|在三千州拔除仙殿外围爪牙与天国杀手桩|晋升至尊巅峰后堵住青铜仙殿强斩残仙\",[],\"W-C0594,W-C1724,W-C1726\"],[\"SP-WM-TIANXIAN-ACAD\",2,3,65,194,138,\"天仙书院与补天截天道场\",\"凤舞清漪驻地\",\"天仙书院老院长、补天教月婵主身、截天教老教主\",\"汇聚上界女修天骄与古老剑阵，两教圣女明争暗斗\",\"混沌青莲仙种线索、补天术真解、天仙涅槃池\",\"W05-W06 石昊潜入书院修成第一道仙气雏形并擒月婵主身\",\"清漪|月婵|魔女|凤舞\",\"借天仙书院涅槃池尝试凝练第一道仙气|调停或利用清漪次身与月婵主身的争端|与小天王、孤剑云等初代论剑\",[],\"W-C0740,W-C0801\"],[\"SP-WM-XIANGU\",2,2,55,245,108,\"仙古遗地·三千气泡小世界\",\"仙古战场遗地\",\"仙古残存原住民部落与三千州试炼初代（宁川、十冠王、谪仙）\",\"无人区裂隙限时开启，教主级强闯会遭仙古残阵抹杀，内部原住民背负黑血恶咒\",\"三道仙气渡劫台、白龟驮仙长生药（C0930）、圣祭境磨砺碑、六道轮回古殿石刻\",\"W06 C0817-C1026 修成三道仙气横扫古代怪胎核心秘境\",\"石昊|十冠王|谪仙|宁川|蓝一尘\",\"在无人区踏百川争渡进入仙古气泡小世界|结识十冠王天子与谪仙共战六冠王宁川|偶遇白龟驮仙求取一滴长生药液并为仙古遗民解咒\",[141],\"W-C0817,W-C0930,W-C0997,W-C1010\"],[\"SP-WM-HEIYUAN\",2,3,71,254,102,\"仙古黑渊与染血黑色古船\",\"黑渊深处\",\"未知太古凶灵与黑色古船杀机守护\",\"深不见底的仙古裂渊，越往下时间与混沌气越恐怖，古代怪胎亦止步\",\"黑色古船甲板与《大罗剑胎》初现线索（C0887，C1307证实属尸骸仙帝净土遗蜕）\",\"W06 C0887 初探见古船，W07 C1307 再临取大罗剑胎\",\"石昊|清漪|曹雨生\",\"组队下潜黑渊躲避诡异黑雾侵袭|登染血黑色古船感悟大罗剑胎锋芒|拓印船舱内帝落纪元残存骨文\",[136],\"W-C0887,W-C1307\"],[\"SP-WM-JIUTIAN\",2,1,55,286,92,\"残破九天总览（无量天/大赤天/清微天/禹余天）\",\"九天长生界\",\"天神书院、圣院、仙院与长生王家、金家、风族\",\"仙古大战被打裂的九片残破高天，长生世家执掌仙王遗器，主战派与妥协派分歧尖锐\",\"无量天天神书院、大赤天边疆、清微天古矿、长生王家祖地\",\"W07 C1040-C1373 走通以身为种核心区域\",\"孟天正|王长生|金太君|王曦|绿陀|邀月公主\",\"通行无量天与大赤天跨天域古阵|联合孟天正等主战宿老压制妥协派气焰|探访九天无人区采集奇石\",[139],\"W-C1040,W-C1328\"],[\"SP-WM-TIANSHEN-ACAD\",2,2,73,278,84,\"无量天·天神书院与三院会武场\",\"天神书院|仙院圣院\",\"大长老孟天正坐镇护道，二长老等宿老辅佐\",\"汇聚九天十地最顶尖年轻至尊，仙院修古法，圣院修古器，孟天正力挺石昊开创今世法\",\"以身为种渡劫虚空（C1257）、九天十地至尊榜演武台、地下竹林古经阁\",\"W07 C1040-C1320 打破无仙种死局走通「以身为种」圣地\",\"孟天正|石昊|王曦|绿陀|小天王|大须陀|释迦\",\"在大长老孟天正护持下斩断外种枷锁强渡以身为种大劫|参加天神、仙院、圣院三院天骄大比夺魁|随书院队伍进入广袤无人区寻觅无终与轮回旧迹\",[],\"W-C1040,W-C1257,W-C1261\"],[\"SP-WM-WANGJIA\",2,3,73,298,86,\"长生王家与金家祖地\",\"九条龙王家|妥协金家\",\"王长生（执掌平乱诀残篇与九条龙）与金太君（C1547主张交荒求和）\",\"长生大阵笼罩，王长生野心勃勃忌惮孟天正与石昊，金太君在边荒危机时力主妥协\",\"《平乱诀》元神剑胎线索、五色天龙拉车、长生药园\",\"W07 阻挠石昊破境，W08 C1547 金太君逼宫交人，W09 石昊清算叛逆妥协大族\",\"王长生|王十|王曦|金太君|金展\",\"挫败王长生暗中加给石昊的元神枷锁|在 W08 C1547 帝关议事堂当众驳斥挫败金太君交荒求和阴谋|末法前夕兵临长生世家清算背弃边荒旧账\",[],\"W-C1258,W-C1547,W-C1659\"],[\"SP-WM-CHITIANG\",2,3,73,294,102,\"大赤天边疆古战场\",\"大赤天防线\",\"大赤天守军与书院援军\",\"异域最早渗透的残破天域，天空赤红常有异域王族年轻高手跨界猎杀\",\"古战车残骸、十凶后裔遗血、孟天正神弓震慑安澜隔界投影处\",\"W07 C1325-C1342 初面异域大军与安澜恐怖威压\",\"孟天正|石昊|赤蒙泓|王十\",\"在大赤天城头迎击异域王族先锋斩获战功|观摩孟天正拉满大弓射爆异域跨界法相|救援被围困的九天边境修士\",[],\"W-C1325,W-C1342\"],[\"SP-WM-TAICHU\",2,3,73,268,76,\"九天生命禁区（禁区之主道场）\",\"乱古禁区（注：与遮天太初古矿分立 spaceId）\",\"雪衣禁区之主（半颗雪白头骨）、水晶头骨、金色手骨、滴血眼球\",\"仙古残存仙王灵身栖居的净土，不食人间血食而静观万古，与后世黑暗禁区本质不同\",\"《六道轮回天功》与《草字剑诀》指点、混沌青石台、跨界观望镜\",\"W08-W09 雪衣禁区之主多次指点石昊并在异域叩关时显威震慑\",\"禁区之主|水晶头骨|金色手骨\",\"备礼拜谒雪衣禁区之主请教仙古秘辛与剑诀|切勿把遮天纪元的太初命石或源鬼混入此地|在末法大劫时请禁区残灵出面牵制异域\",[],\"W-C1370,W-C1786\"],[\"SP-WM-BIANGUAN\",2,1,55,342,126,\"边荒帝关与大漠瀚海\",\"边荒巨城|天渊防线\",\"帝关统帅团、孟天正、石族帝城先民与黄金葬士\",\"星骸砌成的浩瀚孤城直面异域千军万马，城外天渊法则专克异域不朽之王（直至C1651破城）\",\"原始帝城遗址、天渊法则屏障、大漠异域猎杀场、孟天正断弓成仙战台\",\"W08 C1374-C1699 全书最悲壮惨烈的守城与破关血战核心\",\"石昊|孟天正|曹雨生|十冠王|谪仙|安澜|俞陀\",\"只身出帝关深入大漠猎杀异域王族与帝族天骄|在 W08 C1648-1651 安澜一手托原始帝城叩关时助孟天正免于断弓染暗|唤醒天渊残余法则重创跨界不朽\",[144],\"W-C1374,W-C1648,W-C1651\"],[\"SP-WM-ZANGDI\",2,2,78,332,148,\"边荒地下·黄金葬地与葬渊\",\"古葬区|四株天神树葬土\",\"葬王与三藏、神冥等黄金葬士\",\"埋葬仙古诸王尸骸的诡异净土，生灵误入即受死气侵蚀化尸，唯葬士与轮回印者可安行\",\"黑暗起源古器（葬地箱体，与异域古器并列两件）、四株天神树、十凶《蛄族宝术》时空残痕、曹雨生葬土埋尸预约点\",\"W08 C1444-C1501 石昊深入葬渊结交三藏神冥并获十凶蛄术\",\"三藏|神冥|葬主|曹雨生\",\"与黄金葬士三藏、神冥结伴探索葬渊古棺|在四株天神树下感悟向死而生的蜕变契机|为挚友曹雨生勘定埋藏万古通灵复生的极品葬脉\",[149],\"W-C1444,W-C1501\"],[\"SP-WM-YIYU\",2,1,55,408,134,\"异域不朽山与帝族古地\",\"界壁彼岸异域\",\"昆谛、安澜、俞陀、赤王、无殇、蒲魔王等不朽之王\",\"异域天道完整，长生物质浓郁但沾染黑暗起源古器气息，排斥九天血脉\",\"不朽山祭坛、时间古兽赤王炉、被掳入异域的罪州火桑林孤岛、异域炼仙壶\",\"W08 石昊孤身陷落异域大闹帝族，W10 C1964-C1975 成仙王后杀穿异域斩安澜俞陀鹤无双\",\"安澜|俞陀|昆谛|鹤无双|赤王|无殇\",\"伪装异域修士潜探不朽山起源古器虚实|寻回被抓入异域板块的罪州生灵与火灵儿|证道仙王后一剑横扫异域诸帝族平定边荒万古血仇\",[],\"W-C1476,W-C1964,W-C1972\"],[\"SP-WM-XIANYU\",2,1,55,356,66,\"仙域盘王城与敖晟三王道场\",\"仙域净土\",\"盘王、混元仙王、天下第二、仙金道人；敌对侧敖晟、太始、元初\",\"长生物质充沛可长生不朽，W08 C1614 曾短暂开门却冷血拒收九天苦战众生\",\"盘王药园（白龟驮仙等仙药汇聚）、天下第二与荒塔旧识道场、敖晟三王设伏雷池\",\"W10 C1936 石昊冲仙王时遭敖晟/太始/元初暗算陨落，五十万年后归位斩三王立威\",\"盘王|天下第二|仙金道人|敖晟|太始|元初\",\"赴盘王城参加仙王盛会求取复活故友的仙丹神药|在 W10 C1936 冲击仙王大劫时提前布阵反杀偷袭的敖晟太始元初保住小石头|打通仙域与残破下界石村的安全通道\",[140],\"W-C1614,W-C1936,W-C1943\"],[\"SP-WM-JIEHAI\",2,1,55,442,74,\"界海与堤坝世界\",\"苍茫界海|一朵浪花一残界\",\"渡海仙王巨头、黑暗生灵、黑暗柳神与黑暗火灵儿踪迹\",\"每一朵浪花皆是一座残破宇宙，海风席卷时空碎片，非绝顶仙王不敢深入\",\"帝落堤坝一行脚印与帝火、界海孤岛古药、通往终极古地的黑暗航道\",\"W10 C1877-C2000 石昊横渡界海五십万年，见黑暗火灵儿与黑暗柳神，证准仙帝\",\"石昊|黑暗柳神|黑暗火灵儿|天下第二\",\"立足界海堤坝观摩帝落脚印淬炼准仙帝道火|深入界海风暴寻回失散的黑暗火灵儿与柳神涅槃残印|迎击自彼岸逆流杀来的黑暗仙王大军\",[135,136],\"W-C1876,W-C1922,W-C1969,W-C2000\"],[\"SP-WM-ZHONGJI\",2,2,82,486,62,\"终极古地与上苍裂隙\",\"黑暗源头古地|尸骸仙帝石椅\",\"苍帝、鸿帝、羽帝、灭世老人四大黑暗准仙帝，最深处石椅坐镇尸骸仙帝\",\"黑暗本源侵蚀仙帝道果，准仙帝以下踏入即化灰烬，连接上苍之上的璀璨光雨裂口\",\"烂木箱与大罗剑胎合一归真处、尸骸仙帝石椅、一剑独断万古的岁月分界断崖\",\"W10 C1988-C2015 终极决战：斩四帝、镇尸骸仙帝、融回火灵儿真魂，一剑独断万古！\",\"石昊|苍帝|鸿帝|羽帝|灭世老人|尸骸仙帝\",\"以他化自在大法独战苍鸿羽与灭世老人四大准仙帝|用大罗剑胎与烂木箱唤醒尸骸仙帝一缕清明共抗黑血|挥剑斩断万古时空因果屏障，只身踏向上苍之上\",[138,120],\"W-C1988,W-C2000,W-C2014,W-C2015\"],[\"SP-WM-MOLINGHU\",2,3,56,106,166,\"荒域·魔灵湖\",\"天蛛神湖\",\"魔灵湖金蛛尊者一脉\",\"水泽蛛网阵法密布\",\"太古魔蛛丝宝具、湖心灵泉\",\"W03 石昊荡平尊者立威之地\",\"石子陵|魔灵湖老祖\",\"火烧蛛巢解救被困散修|收取湖底古矿神铁|震慑荒域群寇\",[],\"W-C0295,W-C0310\"],[\"SP-WM-YAODU\",2,3,56,128,168,\"石国·药都丹城\",\"下界药都\",\"药都炼药师公会与上界药族外围\",\"丹火阵守护，以珍稀宝药论资排辈\",\"涅槃圣药辅材、洗髓丹炉、黑市古骨交易会\",\"W04 炼制再生至尊骨宝药重镇\",\"石昊|云曦\",\"搜集洗炼肉身与宝骨的珍稀神草|与药都丹师比拼原始骨文控火术|暗拍流落凡间的太古残图\",[],\"W-C0410,W-C0460\"],[\"SP-WM-ZULUSHUYUAN\",2,3,56,118,146,\"荒域·逐鹿书院\",\"女战神书院\",\"女战神与书院宿老\",\"与补天阁同气连枝的荒域古院\",\"上古战阵合击术、藏书崖骨书\",\"W02-W03 荒域少年天骄切磋圣地\",\"夏幽雨|女战神\",\"与女战神切磋极速身法|借阅荒域山海志异|联防百断山开启风波\",[],\"W-C0105,W-C0185\"],[\"SP-WM-XILING\",2,3,56,96,168,\"西陵兽山与百族古林\",\"兽王骨山\",\"太古凶兽遗脉与上界兽山传人\",\"万兽煞气冲霄，藏原始骨祭坛\",\"原始兽骨书、真吼与貔貅遗血\",\"W01-W02 补天阁外敌策源地之一\",\"石昊|黄金狮子\",\"深入兽山夺取原始祭祀骨块|降服纯血凶兽代步坐骑|剪除围攻补天阁的兽山羽翼\",[],\"W-C0080,W-C0192\"],[\"SP-WM-TIANZHOU\",2,2,65,222,120,\"天州与无人区边缘\",\"三千州中心天州\",\"各大古教联合商盟与仙古试炼接引台\",\"万教云集，无人区迷雾外溢吞噬神识\",\"至尊拍卖行、踏百川天骄擂、仙古花瓣路引\",\"W06 C0810 三千州十万天骄汇聚入仙古起点\",\"十冠王|谪仙|宁川|石昊\",\"在天州遗族拍卖行竞拍十凶线索|踏百川擂台力压各州初代|持仙古符牌踏入无人区\",[],\"W-C0808,W-C0817\"],[\"SP-WM-MOZHOU\",2,3,65,200,120,\"魔州与火州古矿\",\"离火牛魔境\",\"截天教外围、火云洞与妖龙道门\",\"地火与太古魔渊交错，猎杀者天国分舵暗藏\",\"太阳神藤残枝、赤血神铁、天国血祭刺杀台\",\"W05 石昊横扫火云洞等下界仇敌祖庭\",\"魔女|石昊\",\"连根拔除曾下界作乱的火云洞与妖龙道门道统|在魔州古渊感悟阴阳生死轮转|反伏击天国金牌杀手\",[],\"W-C0640,W-C0751\"],[\"SP-WM-MINGTU\",2,3,65,238,148,\"上界冥土死城\",\"冥族古地\",\"冥主与冥子一脉（通葬士旁支死气）\",\"黑雾遮日阴风蚀骨，活人气息入内即暴露\",\"冥铁战戈、死气淬魂池、曹雨生早年盗掘大墓群\",\"W06 C0826 仙古内外交锋敌对势力\",\"冥子|曹雨生\",\"与曹雨生联手刻画欺天阵纹潜入冥土盗仙珍|以至刚雷帝宝术横扫冥族阴兵|追查冥土与边荒葬地的渊源\",[149],\"W-C0826,W-C0950\"],[\"SP-WM-WUXINGZHOU\",2,3,65,214,154,\"五行州与不老天尊本山\",\"上界秦族祖山\",\"秦长生（仙玲珑骨主持）与上界不老山正统\",\"五行神山大阵锁镇地脉，秦昊被接引至此栽培\",\"五行仙种残气、仙古战甲、十界图残片传闻\",\"W05-W06 石昊与胞弟秦昊上界重逢论道处\",\"秦昊|秦长生|石子陵\",\"入不老山本宗探望父母与胞弟秦昊|警觉秦长生背地里对仙古神灵骨的算计|借五行母气锤炼洞天根基\",[],\"W-C0630,W-C0851\"],[\"SP-WM-QINGWEITIAN\",2,3,73,274,98,\"清微天与禹余天遗迹\",\"九天古域\",\"风族、拓跋家与古老书院遗址\",\"空间裂缝纵横，保留仙古仙王大战残留道痕\",\"定风珠残宝、仙古雷池余液、《原始真解·超脱篇》线索\",\"W07-W09 末法巡行与平定内乱区域\",\"风行天|独孤云\",\"采集九天罡风淬炼肉身极速|收拢清微天主战志士入乱古天庭|探寻仙古六道轮回仙王遗留石碑\",[],\"W-C1151,W-C1826\"],[\"SP-WM-SHENGYUAN\",2,3,73,284,78,\"仙院与圣院秘境\",\"古法古器双院\",\"仙院老怪物与圣院宿老\",\"仙院执迷仙古三气旧法，圣院专精炼化残破仙器滋养肉身\",\"九凰炉、紫日天君遗宝、三大剑诀之《平乱诀》《仙劫剑诀》石刻参悟机缘\",\"W07 C1180-C1310 新旧三法巅峰碰撞舞台\",\"小天王|蓝仙|紫日天君|大须陀\",\"以今世以身为种法力压仙院古法与圣院古器天骄|参悟三大剑诀残痕补全杀伐手段|整顿三院精英开赴边荒帝关\",[],\"W-C1201,W-C1276\"],[\"SP-WM-TIANYUAN\",2,3,78,368,128,\"天渊法则海与原始帝城\",\"边荒最前线孤城\",\"七王先祖血裔守军（石族原始帝城）\",\"天渊横截不朽之王，原始帝城孤悬大漠最前沿承受异域第一波狂攻\",\"帝城先祖英灵战旗、七王血脉祭坛、安澜黄金战矛撞击痕\",\"W08 C1620-C1651 原始帝城悲壮血战直至被安澜托走（可护城改写！）\",\"石昊|孟天正|帝城老族长\",\"登原始帝城唤醒七王英灵战血硬撼异域大军|维护天渊法则大阵延缓不朽之王跨界|护送帝城老弱妇孺退入安全界域\",[],\"W-C1626,W-C1648,W-C1651\"],[\"SP-WM-LEIDIAN-ABYSS\",2,3,78,352,142,\"边荒雷电深渊与黑祸前哨\",\"雷渊绝地\",\"雷道古兽与异域斥候争夺区\",\"亿万钧混沌雷暴终年不息，可洗炼折仙咒与异域死气\",\"九天雷帝遗留劫灰、极品雷劫液池\",\"W08 C1626 石昊借雷劫液渡死劫救众生之地\",\"石昊|曹雨生|太阴玉兔\",\"潜入雷渊最底层收取先民渴求的雷劫液|借混沌雷海劈杀尾随的异域帝族斥候|以雷霆洗刷体内暗伤与诅咒\",[],\"W-C1626,W-C1730\"],[\"SP-WM-TIANTING\",2,2,55,180,96,\"乱古石昊天庭（石村净土升维）\",\"荒天庭（五个同名天庭之①）\",\"石昊、柳神、火灵儿、天角蚁、赤龙、穆青、朱雀小红等\",\"立于末法时代九天之上，以五大秘境完整母法传授门徒，荒塔与大罗剑胎镇压气运\",\"人体五大秘境祖庭石碑、柳神秩序神链护界、八百子弟兵试炼场\",\"W09 C1874 正式创立，征战界海五十万年薪火不绝\",\"石昊|天角蚁|赤龙|太阴玉兔|曹雨生\",\"颁布乱古天庭法旨传授人体五大秘境正统经文|派遣八百子弟兵清剿残余叛族与黑暗生物|在冲击仙王前布下九重护教仙阵防敖晟三王偷袭\",[46],\"W-C1862,W-C1874,W-C1936\"],[\"SP-WM-TIME-RIVER\",2,3,83,468,88,\"界海岁月长河断流处\",\"万古时空堤岸\",\"未来三天帝眸光交汇与独断万古剑痕所在\",\"时间碎片逆流飞舞，非仙王巨头与准仙帝踏足即遭时光因果反噬化灰\",\"未来荒叶楚隔世共鸣投影（W-C2005）、石昊一剑截断万古的璀璨剑幕\",\"W10 C2005-C2015 贯穿三部曲因果闭环的至高时空奇观\",\"石昊|黑暗柳神\",\"隔着岁月长河遥望下游一角未来战局而不轻泄天机|熔炼十凶与三大剑诀推演他化自在大法圆满|见证独断万古一剑划开乱古与神话断层\",[121],\"W-C2005,W-C2013,W-C2015\"],[\"SP-SX-COSMOS\",8,0,-1,260,120,\"圣墟阴阳两界与上苍高原总星盘\",\"花粉复苏大宇宙\",\"小阴间、大阴间、阳间百州、四大诡异支脉、上苍与高原厄土\",\"小阴间与阳间被大渊轮回路阻隔，大宇级花粉路潜藏腐烂畸变大坑，高原始祖俯视诸世\",\"青铜昆仑石罐、三颗无上种子、轮回路石磨盘、场域融身新法\",\"贯穿《圣墟》C0001-C1644 全程\",\"楚风|妖妖|九道一|狗皇|腐尸\",\"总览小阴间、轮回路、阳间百州与上苍厄土层级|检视石罐原初灰雾遮天状态|监控高原六大始祖与四大支脉动向\",[166],\"S-C0001,S-C1015,S-C1644\"],[\"SP-SX-EARTH\",8,1,98,96,162,\"复苏地球（小阴间第十一古星）\",\"后文明地球|母星\",\"楚风、妖妖、黄牛、大黑牛与昆仑诸王、菩提基因、天神生物\",\"折叠空间逐一解封，名山场域隔绝域外映照强者真身强闯（仅允许年轻金身亚圣降临）\",\"青铜昆仑、泰山封禅台、嵩山大林寺、龙虎山、普陀山、东海蓬莱与炼狱空间\",\"S01-S05 C0001-C0948 花粉复苏崛起、屠圣卖神子与大渊剧变核心母星（S10 C1615揭晓重塑秘辛）\",\"楚风|林诺依|妖妖|黄牛|大黑牛|欧阳风\",\"巡行名山布置神磁场域坑杀域外降临神子|采集成熟异果撕裂肉身隐藏枷锁|在大渊黑手降临前加固母星退路\",[2,165],\"S-C0001,S-C0313,S-C1615\"],[\"SP-SX-KUNLUN\",8,3,99,82,152,\"地球·青铜昆仑与万神之乡\",\"昆仑绝顶|炼狱空间\",\"大黑牛、黄牛、苍狼王、马王等昆仑群王；深处妖妖神念守望\",\"山体深处裸露青铜金属光泽，万神之乡遍布神师级场域杀阵，妄闯者形神俱灭\",\"昆仑石罐（C0006）与三颗种子、金刚琢（C0380）、炼狱空间上古画卷与大雷音呼吸法\",\"S01 C0003 得石罐起步，S03 妖妖出世护道屠圣\",\"楚风|黄牛|大黑牛|妖妖|秦珞音\",\"登青铜昆仑绝顶重温石罐出土气机|入炼狱空间请上古天女妖妖指点场域与呼吸法|布设万神杀阵伏击域外圣人投影\",[42,165],\"S-C0003,S-C0006,S-C0568\"],[\"SP-SX-TAISHAN\",8,3,99,108,154,\"地球·泰山封禅台\",\"封禅圣山\",\"地球本土进化门庭与降临圣子必争圣坛\",\"山巅祭坛连接星空坐标，层层石阶蕴含上古场域威压考验肉身枷锁极限\",\"五色祭坛遗韵、枷锁极境圣果、场域入门磁石母脉\",\"S01 C0124 异变初显，S02 C0337 封禅之战横扫诸敌\",\"楚风|黄牛|东北虎|老驴\",\"登泰山十八盘借场域重压磨砺十二道以上隐藏枷锁|在封禅台设伏活捉域外先遣圣子圣女|刻画聚灵场域接引日月餐霞精华\",[2],\"S-C0124,S-C0337\"],[\"SP-SX-LONGHUSHAN\",8,3,99,104,170,\"龙虎山、嵩山与普陀名山群\",\"道佛名山折叠界\",\"龙虎山道统、大林寺金刚、普陀白蛇、菩提基因与先秦研究院\",\"各名山折叠秘境随灵气潮汐渐次开启，藏上古呼吸法残篇\",\"《大雷音呼吸法》残卷、龙虎金丹异果、先秦场域竹简\",\"S01-S03 地球本土整合与呼吸法收集阶段\",\"林诺依|姜洛神|夏千语|金刚|白蛇\",\"探访龙虎山后崖挖掘先秦场域手札|与菩提基因林诺依交换异果进化情报|收服名山异兽充实地球护卫班底\",[],\"S-C0085,S-C0244,S-C0534\"],[\"SP-SX-PENGLAI\",8,3,99,118,166,\"地球·东海蓬莱与龙宫秘境\",\"蓬莱遗族岛|东海海眼\",\"蓬莱遗族（早年蓄奴傲慢）与东海蛟龙海族、欧阳风（神兽蛤蟆）\",\"海外仙雾折叠岛屿，海底海眼锁着神兽本源蛋与上古沉船\",\"天仙子欧阳风出世海眼、海外紫竹林异果、跨域古海图\",\"S02-S03 楚风踏平蓬莱遗族恶脉，收服斜眼蛤蟆欧阳风\",\"欧阳风|楚风|老驴\",\"潜入东海海眼唤醒天仙兽欧阳风入伙|整肃蓬莱遗族收缴上古紫金竹简|依托东海海岛操演水泽雷霆场域\",[44],\"S-C0350,S-C0489\"],[\"SP-SX-SHUNCHANG\",8,3,99,92,172,\"太行山与顺天城大本营\",\"白蛇岭|地球进化者总会\",\"楚致远夫妇、陆通（老狐）、黄牛、大黑牛驻地\",\"世俗都市与太行白蛇岭场域相连，地球早期核心安居据点\",\"黄牛传《盗引》呼吸法小院（C0049）、原兽平台黑市直播间（“楚人贩子”卖圣子处）\",\"S01-S05 楚风守护父母亲友核心家园，S05 C0894 大渊剧变重点保护对象\",\"楚致远|王静|黄牛|陆通\",\"在太行小院随黄牛精修《盗引》呼吸法|架设原兽平台通讯器开启蒙面拍卖域外神子专场|赶在 S05 C0894 太武黑手探入大渊前将父母与黄牛安全转移\",[],\"S-C0049,S-C0489,S-C0536,S-C0894\"],[\"SP-SX-XIAOYIN\",8,1,98,168,152,\"小阴间星海与星路试炼场\",\"小阴间十强族星域|原兽黑血双平台\",\"天神族、幽冥族、西林族、尸族、灵族、机械族、亚仙族、道族、佛族\",\"宇宙残缺欠缺长生阳气，最高止步映照诸天与半步神王；原兽平台与黑血平台实时转播星空大事\",\"星空试炼古路、七宝妙术残篇、各族母星圣药库\",\"S03 C0536 平台舆论全开，S04-S05 楚风化名吴轮回横扫星路血洗西林族\",\"楚风|映谪仙|映晓晓|秦珞音|罗世荣|魏恒\",\"登录原兽平台探听各族悬赏与秘境风声（严护石罐马甲）|闯星空试炼古路夺取前十强族呼吸法|奇袭背叛地球的西林族母星血债血偿\",[165],\"S-C0536,S-C0635,S-C0781\"],[\"SP-SX-DAMENG\",8,2,105,156,134,\"大梦净土\",\"秦珞音宗门\",\"大梦净土老怪物与圣女秦珞音\",\"梦道场域笼罩整颗古星，邀请星空十大年轻高手入赘论道，实藏元神寄托秘境\",\"大梦呼吸法、金身境元神蜕变池、小道士孕育结缘地\",\"S04 C0762 楚风易容化名「吴轮回」潜入大梦净土冲金身境\",\"秦珞音|小道士|映无敌|欧阳风\",\"以场域宗师手段改换形貌混入大梦净土盛会|借净土古秘境淬炼无瑕罗汉金身|暗中护佑秦珞音与腹中小道士免遭外族算计\",[],\"S-C0762,S-C0805\"],[\"SP-SX-XILIN-STAR\",8,3,105,182,166,\"西林族母星与幽冥天神星域\",\"上古叛族巢穴\",\"西林族魏恒（映照诸天）、天神族钧驮、幽冥族宿老\",\"重兵布防并供奉阳间赐下的残破禁器，与地球一脉不死不休\",\"上古地球被掠夺的《盗引》后续残卷、幽冥死海神磁髓、天神古液\",\"S05 C0781-C0890 楚风晋升圣者与映照级连破敌星清算血仇\",\"魏恒|钧驮|映谪仙\",\"刻画行星级太阳火精场域焚烧西林叛族祖地|追回上古地球遗失的呼吸法与圣师遗骨|防备钧驮等老怪物请动大渊对面阳间法旨\",[165],\"S-C0781,S-C0836\"],[\"SP-SX-YAZIAN\",8,3,105,176,136,\"亚仙族母星与不灭山\",\"映家古星|妖圣不灭山\",\"亚仙族（映谪仙、映晓晓、映无敌）与不灭山大妖昆仑旧部\",\"亚仙族银发仙气飘渺，不灭山孤悬海外传承上古炼体搏天术\",\"《七宝妙术》（C0793 映谪仙述其威名）、不灭金身锤炼锤、轮回路前哨渡口\",\"S04-S05 楚风盟友与休整重地（注：大渊剧变时映谪仙并未死于此）\",\"映谪仙|映晓晓|映无敌|大黑牛\",\"在不灭山与众昆仑老兄弟聚义锤炼肉身|与亚仙族映谪仙探讨《七宝妙术》阴阳五行采气法|为小萝莉映晓晓（未成年锁死）准备护身场域符\",[],\"S-C0674,S-C0793\"],[\"SP-SX-LUNHUI\",8,1,98,224,138,\"大渊与古老轮回路（石磨盘/轮回洞）\",\"阴阳界渊|轮回尽头\",\"无主禁忌古路（石磨盘自主运转，末端设轮回洞投胎通道）\",\"大渊吞噬映照诸天强者；阴间生灵带阴气硬闯阳间出口必被秩序雷霆劈碎，唯石罐遮蔽或入轮回洞投胎可渡\",\"轮回路历代刻石秘辛、粗糙石磨盘（刻百世轮回符）、洗净阴气的投胎古洞、猎取轮回土\",\"S04 C0599 初探刻石，S05 C0894 太武黑手探入大渊，S06 C1015 楚风携石罐经轮回洞投胎阳间\",\"楚风|老古|黄牛|小道士\",\"在粗糙石磨盘前收集一撮克制诡异的轮回土|赶在 S05 太武探爪入大渊前用石罐装入众亲友带过轮回路|携石罐与三颗种子跃入轮回洞投胎阳间洗去全身阴气\",[166],\"S-C0599,S-C0894,S-C0949,S-C1015\"],[\"SP-SX-DAYIN\",8,2,98,212,174,\"异域第一禁地（大阴间旧图）\",\"大阴间冰渊\",\"异域第一禁地，常人难入\",\"异域禁地的门户与推演中的大阴间须分别考证，不能凭一张星图直接通行\",\"矮山上的金石异物与闯入者遗留之物\",\"先在异域辨认禁地，后来才听闻石狐师门对大阴间的推演\",\"楚风|小朱雀\",\"在禁地外沿辨认宝光|查清出入口的雷罚与退路|把异域见闻与石狐所传的推演分别记下\",[],\"S-C0958,S-C0966,S-C0973\"],[\"SP-SX-YANGJIAN\",8,1,98,316,122,\"阳间百州总览（夏州/雍州/瞻州/贺州）\",\"浩瀚阳间\",\"雍州（黎龘旧脉与周曦）、瞻州（太武与武疯子影响）、贺州、佛族、道族、恒族、姬族\",\"长生阳气浩荡，神王天尊遍地，混元大能（阳间大能）执掌大教，究极与大宇级老怪物蛰伏\",\"天下第一山、百族战场、通天仙瀑、三方阵营逐鹿大渊、人王血脉世家\",\"S06 C1019-S09 C1585 楚风化名姬大德、曹德横行阳间核心大舞台\",\"楚风|周曦|九道一|武疯子|太武|黎龘\",\"以姬大德或曹德马甲周旋于雍州瞻州贺州三大阵营之间|参悟场域天师阵图改写阳间名山龙脉|避开大宇级花粉腐烂陷阱锤炼究极肉身\",[167],\"S-C1019,S-C1126,S-C1501\"],[\"SP-SX-FIRSTMT\",8,2,111,304,104,\"夏州·天下第一山\",\"残破第一名山|天庭留守祖山\",\"九道一（老皮）、狗皇（黑皇）、腐尸（段德）、黎龘渊源\",\"山门断壁残垣却令阳间各禁地忌惮莫深，茶树与黑狗钟波暗护护山场域\",\"万古天庭留守兵器冢、时间茶树叶、九道一亲授搏杀秘术、狗皇传送祭坛\",\"S07 C1304 楚风（曹德）正式拜入天下第一山获三大老兵护犊撑腰，S08 自此出兵拍杀太武掀魂河\",\"九道一|狗皇|腐尸|楚风|周曦\",\"在残山断碑前向大师伯九道一请教上古战技|防备狗皇与腐尸拉着你去挖阳间禁地大墓|在S08请第一山师门撑腰堂堂正正找太武算大渊血账\",[168,46],\"S-C1126,S-C1304,S-C1419\"],[\"SP-SX-BAIZU-WAR\",8,2,111,328,108,\"百族战场（第一名山撞第四禁地）\",\"两界碰撞古战场|两界战场\",\"阳间百强族神王天骄试炼混战区\",\"由昔日第一名山硬撞第四禁地崩裂形成（C1135/C1177），禁制压制老辈天尊大能\",\"阳间最强攻伐《七宝妙术》完整仙珍道骨、造化仙金矿、曹德大圣连斩群王封神地\",\"S07 C1177-C1261 楚风夺《七宝妙术》并以曹德之名打服阳间同辈\",\"楚风|周曦|赤峰|弥天|萧遥\",\"闯百族战场核心禁区夺取完整《七宝妙术》|与雍州明珠周曦（即少女曦 C1332）联手探寻禁地遗宝|在战场出口布下天师级场域一锅端掉敌对王族围剿队\",[],\"S-C1135,S-C1177,S-C1231\"],[\"SP-SX-TAIWU-MOUNT\",8,3,111,338,136,\"瞻州·太武天尊道场与武疯子祖山\",\"太武山门|武皇绝巅\",\"太武天尊（武疯子徒孙，大渊惨案元凶）与武疯子一脉（浑弈等）\",\"武道杀意裂天，武疯子闭关冲击更高层次，太武执掌混元天尊大阵\",\"七死身秘术竹简、太武天尊宝库、白衣女帝跨时空显迹震慑点（C1405）\",\"S08 C1405-C1425 女帝三世铜棺虚影显威，楚风布绝世场域亲手拍碎太武报大渊血仇！\",\"太武|武疯子|浑弈|狠人大帝|楚风\",\"潜入瞻州摸清太武天尊出关动向并布下绝世杀阵|在武疯子一脉以大欺小时见证白衣女帝携三世铜棺跨时空一击灭敌|亲手将太武拍成血雾祭奠大渊逝去的故人\",[],\"S-C1405,S-C1419,S-C1425\"],[\"SP-SX-TONGTIAN-FALL\",8,3,111,298,134,\"阳间·通天仙瀑与三方会盟台\",\"雍瞻贺交汇界|通天瀑\",\"雍州周正德一脉、瞻州、贺州三大霸主联席盛会地\",\"仙瀑倒挂连通未知残界，时光碎片偶从瀑布上游冲刷坠落\",\"时光炉残线索、融道草线索、阳间青年至尊论道大会\",\"S07-S08 阳间盛会与姬大德重出江湖之地\",\"周曦|弥清|恒王|黎龘\",\"立通天仙瀑下感悟岁月冲刷淬炼金身与神王道果|周旋三大州霸主之间分化瓦解反第一山联盟|接应重伤隐遁归来的史前大黑手黎龘\",[],\"S-C1236,S-C1332\"],[\"SP-SX-HUNHE\",8,2,98,382,156,\"诡异支脉之一·魂河\",\"魂河尽头|厄土前哨第一支脉\",\"魂河无上生物与诡异仙王守军\",\"流淌亿万生灵残魂血水的诡异大河，厄土黑雾弥漫，大能踏入亦被腐蚀异变\",\"诡异母金、祭祀黑血阵台、通往厄土深层的古祭门\",\"S08 C1354 初探，C1460-C1488 九道一、狗皇、腐尸召昔日天庭英灵残部血战掀翻魂河！\",\"九道一|狗皇|腐尸|楚风|白鸦\",\"以石罐与轮回土护身潜探魂河诡异源头虚实|随九道一、狗皇、腐尸擂响天庭旧战鼓平推魂河前哨|用炉火焚净企图借魂河复苏的诡异无上\",[],\"S-C1354,S-C1460,S-C1488\"],[\"SP-SX-GUDIFU\",8,2,98,394,174,\"诡异支脉之二·古地府\",\"黑暗古地府\",\"古地府诡异主事者\",\"阴森冥雾与轮回路侧面暗通，收割诸世战死强者尸骸\",\"黑血冥器、古轮回盘残角、腐尸段德前世印记感应区\",\"S08-S10 四大诡异支脉决战要冲之一\",\"腐尸|狗皇|楚风\",\"配合腐尸段德以九世轮回印反制古地府阴阵|截断古地府向魂河输送兵源的暗道|净化被古地府奴役的上古战魂\",[10],\"S-C1470,S-C1635\"],[\"SP-SX-SIJIFUTU\",8,2,98,408,152,\"诡异支脉之三·四极浮土\",\"悬浮厄土支脉\",\"四极浮土诡异巨头\",\"悬于虚无裂隙的四方灰暗大陆，流淌不祥银色与黑色物质\",\"四极镇界石、准仙帝级诡异战戈\",\"S09-S10 诸天反攻四大支脉战场\",\"九道一|妖妖|楚风\",\"布设诸天星斗大场域困锁四极浮土跨界通道|联手重塑真身的妖妖横击浮土巨头|焚毁浮土污染阳间的灰雾源泉\",[],\"S-C1480,S-C1638\"],[\"SP-SX-ZANGKENG\",8,2,98,418,170,\"诡异支脉之四·天帝葬坑\",\"葬帝深坑\",\"表面诡异盘踞，实则无始大帝化身暗中卧底镇守（C1644揭晓）\",\"岁月钟波与葬坑迷雾交织，外人难辨敌友深浅\",\"无始钟隔世余音、葬坑古仙药、反戈一击伏杀诡异仙帝暗棋\",\"S08-S10 暗线，S10 C1644 终极决战无始大帝自葬坑显真身参战！\",\"无始大帝|狗皇\",\"帮泪流满面的狗皇在葬坑外感应昔日无始大帝气机|切勿鲁莽破坏天帝葬坑深处的卧底封印|在终战时刻接应无始真身合围厄土\",[26],\"S-C1485,S-C1644\"],[\"SP-SX-SHANGCANG\",8,1,98,436,86,\"上苍之上与堕落道祖界域\",\"上苍战场|花粉源流古界\",\"洛天仙、魔祖、道陵、帝骨哥等上苍盟友 vs 堕落道祖与诡异仙帝\",\"超脱阳间之上的至高大界，花粉路祖庭曾遭诡异污染，道祖（准仙帝）与路尽仙帝交锋前线\",\"荒天帝时光岔路旧迹（C1613）、火化堕落道祖石炉台（C1630）、花粉路母树遗根\",\"S09 C1585 后至 S10 C1630 楚风与妖妖威震上苍、火化堕落道祖主战场\",\"楚风|妖妖|洛天仙|帝骨哥|石昊|叶凡\",\"越过阳间壁垒驰援上苍抗击堕落道祖大军|在 S10 C1630 架起场域神炉当众火化倚老卖老的堕落道祖|循荒天帝时光岔路接引昔日天庭战友汇合\",[83],\"S-C1586,S-C1613,S-C1630\"],[\"SP-SX-GAOYUAN\",8,1,98,488,72,\"高原厄土尽头（古棺绝域）\",\"厄土源头|高原尽头\",\"高原深处诡异始祖蛰伏禁地（本地《圣墟》1644章完本设定，严格以六祖为限）\",\"万古一切不祥、灰雾与诡异复苏的源头禁域，非路尽级极尽升华或持无上遮天圣物触之即灭\",\"十口古棺横陈深渊、灰雾裂隙屏蔽万古天机（深层因果锁于终章揭晓）\",\"S10 诸天终极决战之地，未抵圣墟终篇前迷雾封锁\",\"石昊|叶凡|楚风|狠人大帝|无始大帝|柳神|妖妖\",\"隔着上苍断层遥观厄土外围灰雾动向而绝不妄泄未至天机|修至路尽级极尽升华后偕诸天强者踏入高原决战|涤荡高原诡异始祖与不祥源头，护佑诸世万灵安宁\",[138],\"S-C1644\"],[\"SP-SX-JIANGNING\",8,3,99,112,174,\"江宁城与天神生物驻地\",\"林诺依家族驻地\",\"天神生物财阀（林诺依、银翅天神）\",\"现代都市科技与古进化遗迹交融区\",\"银翅战甲材料、早期异果实验室、星空古母舰残骸线索\",\"S01-S02 楚风与林诺依多次交集与博弈地\",\"林诺依|银翅天神|楚风\",\"潜入财阀秘库交换高阶异果|与冷静理智的林诺依论进化大势|阻击财阀私放域外凶兽\",[],\"S-C0025,S-C0180\"],[\"SP-SX-SHUANGZIFENG\",8,3,99,88,162,\"终南山、武当与玉虚宫旧址\",\"先秦玉虚宫\",\"玉虚宫之主、八景宫与碧游宫三大组织\",\"地球早期官方进化研究院核心，掌握多处古洞府入口\",\"紫金雷葫芦种子、先秦呼吸法拓片、地球护星副阵枢\",\"S01-S02 地球本土进化组织整编支线\",\"陆通|楚风\",\"整顿三大宫内部怯战亲外派系|借玉虚古鼎熬炼兽王宝血|串联名山副阵拱卫顺天\",[],\"S-C0065,S-C0210\"],[\"SP-SX-MOON-RUIN\",8,3,99,118,142,\"月球广寒遗迹与外空圣人锁链\",\"域外降临前哨站\",\"上古地球护星铁链残迹与域外各族驻军舰队\",\"太空中横亘斩圣锁链，域外老辈映照强者只能驻留外空投影或派圣子下界\",\"域外星空母舰战利品、广寒古宫场域图、圣人道骨锁链\",\"S03 楚风逆冲外空打劫域外舰队与卖神子名场面舞台\",\"楚风|妖妖|欧阳风|钧驮\",\"借月球上古场域大炮轰击域外降临母舰|活捉各族圣子圣女挂上原兽平台换取重塑肉身神药|观摩妖妖一剑斩灭外空圣人投影风采\",[],\"S-C0489,S-C0568\"],[\"SP-SX-SHISHEN-MOUNT\",8,3,105,162,168,\"尸族、机械族与灵族星路关隘\",\"十强族关卡\",\"尸族阎洛、机械族金属战舰群、灵族宿老\",\"科技电磁炮与阴尸场域复合封锁星路要道\",\"机械族光脑数据库、万年温玉养魂棺、亚圣金身试炼石\",\"S04 楚风横推星路连夺呼吸法战场\",\"楚风|欧阳风|大黑牛\",\"以神磁场域瘫痪机械族星际舰队|以至阳雷火克制尸族万年古尸|打通地球通往星路深处的安全航线\",[],\"S-C0635,S-C0710\"],[\"SP-SX-BIXI-VALLEY\",8,3,105,192,148,\"炼神渊与地球流亡遗族星\",\"盗引残脉星\",\"上古地球流亡在外的守陵人遗脉\",\"星辰隐蔽，保存有避开西林族耳目的暗桩\",\"《盗引》中后篇呼吸法补全石刻、七彩神莲药池\",\"S04-S05 补全母星呼吸法支线\",\"楚风|老驴\",\"合拢双篇《盗引》呼吸法引动究极雷霆淬体|接应流落星海的母星忠烈后裔|隐秘储备渡轮回路所需的替死符\",[],\"S-C0534,S-C0680\"],[\"SP-SX-YONGZHOU\",8,2,111,312,92,\"阳间雍州·周族与黎龘旧窟\",\"雍州霸主营\",\"周正德（雍州霸主）、周曦（少女曦）、黎龘暗线\",\"阳间北方雄州，学术书院与古老世家并重，周曦家族执掌牛耳\",\"阳间顶配进化书院经阁、史前黎龘洞府器物、跨州天尊传送台\",\"S06 C1126 初入阳间结识周曦，S07-S08 重要盟友大州\",\"周曦|周正德|黎龘|楚风\",\"以曹德身份入雍州书院借阅阳间万古编年残卷|与古灵精怪的周曦（少女曦）同探史前名宿大墓|借助雍州阵营渠道牵制瞻州太武势力\",[],\"S-C1126,S-C1332\"],[\"SP-SX-HEZHOU\",8,2,111,344,118,\"阳间贺州与佛道恒族祖庭\",\"贺州阵营|恒族佛族\",\"贺州霸主、阳间佛族、道族、恒族（恒王）、莫家人王脉\",\"古老大族盘根错节，莫家与恒族皆自诩正统人王或天帝后裔（部分暗通魂河）\",\"五色人王血洗礼池、佛族金身舍利塔、道族古观经藏\",\"S06-S08 楚风验证人王血蜕变与揭露部分大族勾结魂河丑闻舞台\",\"莫风|恒王|弥天|楚风\",\"与莫家人王血传人硬碰硬检验五色人王血成色|洗尽血脉枷锁走出属于自己的无劫进化路|在S08揪出暗中向魂河献祭的叛族高层\",[],\"S-C1250,S-C1465\"],[\"SP-SX-LONGWO\",8,3,111,288,116,\"龙窝、天师坛与堕落仙王族栖地\",\"场域天师圣地\",\"场域天师一脉遗迹与阳间大盗\",\"万龙地势交汇，非场域圣师与天师一步踏错即陷入空间放逐\",\"《场域天书》阳间母卷印证碑、龙脉仙液、困杀混元大能的绝世阵图\",\"S06 C1091 楚风晋升场域天师核心造化地\",\"楚风|狗皇|腐尸\",\"独立推演破解万龙地势晋升阳间场域天师|收集极品神磁石母打造随身困天阵盘|与狗皇切磋源天、阵道与场域三脉同源玄机\",[],\"S-C1091,S-C1310\"],[\"SP-SX-SHIGUAN-SPACE\",8,3,112,308,98,\"三颗种子破土净土与楚风天庭新址\",\"花粉新法道场\",\"楚风、妖妖、周曦、林诺依与第一山师门\",\"石罐灰雾与场域融身新法共振，彻底隔绝大宇级花粉腐烂恶咒\",\"三颗种子生根开花道果（无需外求污染花粉）、新天庭聚义仙宫\",\"S09-S10 C1501-C1625 楚风成婚、斩断花粉旧路隐患并迈向道祖路尽基地\",\"楚风|妖妖|周曦|林诺依|九道一\",\"以石罐培育三颗种子参悟不假外物的场域融身新法|净化同门体内潜伏的大宇级腐烂花粉印记|在S10终战前与故友亲眷完婚立誓守护诸天\",[],\"S-C1501,S-C1625\"],[\"SP-SX-TIME-FORK\",8,3,120,452,96,\"荒天帝时光岔路与两界轮回桥\",\"古今交汇走廊\",\"荒天帝与叶天帝布置的跨万古接引战道\",\"时间流速错乱，映照帝落、乱古、遮天至圣墟万古残影\",\"三天帝会师时空锚点、诸世英灵复苏祭坛\",\"S10 C1613-C1644 串联三部曲终极会师通道\",\"石昊|叶凡|楚风|柳神\",\"踏过时光岔路见证荒与叶在万古血战中的背影|点亮接引信标汇聚三天帝麾下全部仙王道祖战力|由此直扑高原厄土开启最终清算\",[97],\"S-C1613,S-C1644\"],[\"SP-SX-DUOLUO-ALTAR\",8,3,120,444,72,\"上苍堕落道祖祭坛\",\"诡异道祖前线\",\"上苍堕落道祖与投靠厄土的叛变路尽爪牙\",\"黑血法则笼罩上苍半壁苍穹，专门猎杀新晋道祖苗子\",\"道祖级法则炉火资粮、被囚禁的上苍正统火种\",\"S10 C1586-C1630 楚风正面硬撼并亲手火化堕落道祖战场\",\"楚风|妖妖|洛天仙\",\"硬顶准仙帝威压磨砺自身场域道果破入道祖境|以石罐镇压并点燃天地炉火将堕落道祖彻底火化扬灰|解放被围困的上苍诸盟友大界\",[],\"S-C1586,S-C1630\"],[\"SP-SX-EARTH-REBORN\",8,3,99,98,146,\"地球本源古胎（终章重塑旧秘地）\",\"旧土真核\",\"昔日天帝护持重塑的故土真核\",\"S10 C1615-C1623 之前深藏不露，防外敌顺藤摸瓜毁去故乡\",\"泰山与昆仑同源母脉、故乡不灭轮回印\",\"S10 C1615-C1644 揭示地球曾被打碎又经大伟力重塑的万古温情秘密\",\"楚风|叶凡|妖妖\",\"在终章揭晓故土一脉相承的守护渊源|将地球母脉彻底升格为不受厄土侵扰的长生净土|战后携故友重返泰山昆仑俯瞰人间烟火\",[2],\"S-C1615,S-C1623,S-C1644\"],[\"SP-DL-GUJIE\",0,1,-1,145,130,\"帝落原初诸古界\",\"原始骨文古界\",\"原始部族尊王与创法先贤\",\"尚无五秘境与仙种法，凶兽横行，靠近界海边缘常受黑雾侵蚀\",\"天地初生原始骨文石山、《原始真解》源流母骨、混沌气血神泉\",\"E0 DL-01 至 DL-03 原初生灵繁衍创法主舞台\",\"脚印准仙帝\",\"观摩太古神山原始纹络自创气血洞天母经|统合零散部族抵御近海黑暗兽潮|封存火种传承给后世仙古\",[139],\"W-C1307,W-C2012\"],[\"SP-DL-DIBA\",0,1,-1,280,120,\"帝落界海初筑堤坝\",\"无名准仙帝大堤\",\"脚印准仙帝与守坝仙王盟\",\"横截界海风浪，堤外一步一残界，真仙以下吹散元神\",\"不灭帝火灯塔、一行向海延伸的准仙帝脚印道痕\",\"E0 DL-02 筑成，DL-03 脚印准仙帝由此孤身渡海\",\"脚印准仙帝\",\"参与星骸筑坝铭刻本命防御骨文|在帝火旁参悟准仙帝级御敌法则|目送或随同脚印准仙帝踏海出征\",[82],\"W-C1942,W-C2000\"],[\"SP-DL-JIEHAI\",0,1,-1,370,110,\"原始界海（黑船与烂木箱漂流带）\",\"帝落界海迷雾区\",\"无主凶险海域\",\"时空乱流席卷，漂浮尸骸仙帝早年斩出的黑色古船与烂木箱\",\"黑色古船《大罗剑胎》先天杀意、雷击烂木箱不朽道韵\",\"E0 全期漂流，待后世有缘者开启\",\"尸骸仙帝\",\"远观黑色古船体悟无坚不摧剑胎杀伐意|切勿妄劈烂木箱以免惊动深层因果|打捞界海浪花中的先天仙金母块\",[72,82],\"W-C1307,W-C2012,W-C2014\"],[\"SP-DL-BIAN\",0,2,136,435,96,\"界海彼岸四帝疆域\",\"黑暗四帝祭坛\",\"苍帝、鸿帝、羽帝、灭世老人\",\"四尊准仙帝盘踞收割残界生灵，帝落时期最大敌营\",\"准仙帝级古战戈、接引黑暗本源的血祭古坛\",\"E0 DL-03 围杀脚印准仙帝战场\",\"苍帝|鸿帝|羽帝|灭世老人|脚印准仙帝\",\"侦察四帝献祭诸界阵眼|在同阶位格下与脚印准仙帝联手分担四帝合击|重创黑暗一角延迟其向近海蔓延\",[83],\"W-C1988,W-C1998\"],[\"SP-DL-ZHONGJI\",0,3,137,482,82,\"帝落终极古地外围禁垣\",\"石椅封印外围\",\"自封石椅的尸骸仙帝（遭一滴黑血侵蚀中）\",\"极度危险，准仙帝以下神念探入即遭黑血污染堕落\",\"最早成帝者的残余纯净秩序符文、镇压黑血的古老锁链\",\"E0 全期死寂自封\",\"尸骸仙帝\",\"严守心神不沾染半丝黑血雾气|拓印外围纯净古帝铭文|立下警戒碑阻后人误闯\",[83],\"W-C2012,W-C2014\"],[\"SP-XG-9T10D\",1,1,-1,240,120,\"仙古完整九天十地\",\"未碎九天十地\",\"无终仙王、六道轮回仙王、祖祭灵与十凶道统共治\",\"山河完整无缺，长生物质充沛，尚无下界八域剥离之祸\",\"遍地洞天福地、三道仙气渡劫圣山、万族共荣仙城\",\"E1 XG-01 至 XG-02 极盛，XG-03 被异域打崩，XG-04 残存化三千遗地\",\"无终仙王|六道轮回仙王|柳神\",\"于完整九天龙脉修出三道璀璨仙气|参加仙古万族仙种论道盛会|在XG-03大战时组织生灵向安全界壁转移\",[55,71],\"W-C0817,W-C2012\"],[\"SP-XG-XIANMEN\",1,1,139,330,68,\"敞开的仙域青铜巨门\",\"两界互通仙门\",\"仙域诸仙王与九天守门使共同执掌\",\"XG-01 至 XG-03 常态敞开无需祭坛强轰，XG-04 仙域自保彻底焊死关闭\",\"仙域垂落的浓郁长生仙雾、两界互通仙珍坊市、仙域白龟药园通道\",\"E1 前三幕畅通，第四幕轰然封门\",\"盘王|混元仙王\",\"趁界门敞开往返仙域交换无上仙料|在XG-03异域破关时向仙域旧友求援|在XG-04关门前抢救一批仙古遗孤入内或留退路\",[81],\"W-C0817,W-C1614\"],[\"SP-XG-ZAOCHUA\",1,2,139,196,146,\"仙古造化地与祖祭灵道场\",\"万道仙种孕育地|焦黑神柳前身净土\",\"祖祭灵（柳神前身，无上仙王巨头）坐镇\",\"三千黄金柳枝秩序神链垂落，孕育天地间最顶尖奇种\",\"鸿蒙紫气种、万道树雏形、祖祭灵亲讲仙王法\",\"E1 XG-01 讲道圣地，XG-03 祖祭灵由此杀入异域九进九出\",\"柳神|九叶剑草\",\"在黄金神柳下聆听仙古大道洗礼元神|寻觅契合自身法则的无瑕仙种（或尝试不依赖外种之路）|在祖祭灵浴火涅槃时拼死护持其真灵焦木落向大荒\",[57,71],\"W-C1628,W-C1964\"],[\"SP-XG-WANGCHENG\",1,2,139,268,96,\"无终王城与六道轮回王城\",\"双王帝都\",\"无终仙王（执无终仙钟）与六道轮回仙王（执六道轮回盘）\",\"时间与轮回双仙王法则交织，异域奸细入城即显形\",\"《无终仙经》时空奥义、《六道轮回天功》母本、仙王兵器烘炉\",\"E1 XG-01 至 XG-03 抵抗异域中流砥柱，双王战死后王城化废墟\",\"无终仙王|六道轮回仙王\",\"在双王城参悟时间静止与六道拳意|协防王城中枢揪出动摇私通异域的内奸|在XG-03死战中护住碎裂的无终仙钟与轮回盘残片不落敌手\",[73],\"W-C1167,W-C1251\"],[\"SP-XG-SHIXIONG\",1,2,139,162,108,\"太古十凶祖巢（真龙/凰/鲲鹏/雷帝巢）\",\"十凶栖息天域\",\"真龙、不死凤凰、鲲鹏、雷帝、麒麟、天角蚁、九幽獓、蛄、九叶剑草、奇异神石\",\"十凶威压盖世，非获认可不可擅登祖巢\",\"十大无上十凶宝术源流真解、十凶幼崽孵化仙池\",\"E1 XG-03 十凶浴血死战异域，多尊战陨或重创留遗孤\",\"真龙|鲲鹏|雷帝|天角蚁|九叶剑草\",\"与年轻天角蚁或九叶剑草切磋极尽攻伐术|在仙古末战抢救受创的鲲鹏子嗣与天角蚁幼崽|拓印未残缺的十凶原始符文\",[62],\"W-C0237,W-C1786,W-C2012\"],[\"SP-XG-BIANGUAN\",1,1,139,380,134,\"仙古边荒主战场\",\"仙古破界血原\",\"九天仙王联军 vs 异域安澜、俞陀、昆谛、鹤无双大军\",\"不朽王级法则打崩星河，仙王血染红亿万里疆域\",\"异域无双王鹤无双授首或重创契机、原始之门争夺焦点\",\"E1 XG-02 初警至 XG-03 全面决战核心战场\",\"无终仙王|六道轮回仙王|柳神|安澜|俞陀|鹤无双\",\"随九天诸王正面迎击异域叩关主力|狙击嚣张横行的异域天骄鹤无双|布下断后天渊大阵掩护幸存遗民封入三千气泡小世界\",[78],\"W-C1167,W-C1628,W-C1964\"],[\"SP-SH-TIANTING\",3,1,-1,260,102,\"神话帝尊古天庭（南天门盛貌）\",\"帝尊古天庭（五个同名天庭之②）\",\"帝尊、第一神将川英与古天庭三十六重神将\",\"三十三重仙阙高悬星海中央，万域朝宗，成仙鼎镇压中枢\",\"完整《皆字秘》十倍战力石碑、尚未碎裂的成仙鼎、九转仙丹丹房\",\"E3 SH-02 建立极盛，SH-04 飞升反戈一战崩塌化作后世神墟\",\"帝尊|川英|不死天皇\",\"入古天庭受封神将与川英切磋乱披风棍法|暗中查验成仙鼎底部隐藏的吞噬阵纹|在SH-04飞升哗变时保下天庭无辜精锐部众\",[14,46],\"Z-C0517,Z-C1809,Z-C1821\"],[\"SP-SH-JIUZUN\",3,1,-1,180,128,\"九大天尊道场星域\",\"灵宝/道德/元始/长生/逍遥道场\",\"灵宝、道德、元始、长生、逍遥、无量、寂灭等神话天尊\",\"各大天尊各据一方生命古星演法，此时尚无禁区自斩黑祸\",\"《九秘》初创道痕、灵宝《诛仙四剑与阵图》剑坪、道德炉火、逍遥时光崖\",\"E3 SH-01 诸尊创法，SH-04 部分晚年天尊自斩入禁区\",\"灵宝天尊|道德天尊|长生天尊|逍遥天尊|元始天尊\",\"拜访灵宝道场观摩诛仙四剑杀阵初成气象|游历诸尊星域参悟初版《九秘》本源|劝阻或提防晚年天尊受帝尊九转仙丹诱骗\",[15,16],\"Z-C0951,Z-C1575,Z-C1816\"],[\"SP-SH-KUNLUN\",3,2,145,112,74,\"神话昆仑炼鼎祖阵（洪荒古星）\",\"帝尊世界鼎第一阵眼\",\"帝尊直属禁卫封锁\",\"九十九龙山龙脉被帝尊亲手改造为抽取两界本源的绝世大阵\",\"成仙池原浆、混沌仙金母胚、世界鼎核心献祭阵枢\",\"E3 SH-03 暗中布成，SH-04 帝尊假死遁入此地深渊蛰伏万古\",\"帝尊|渡劫天尊\",\"以源天师或阵道宗师眼力潜入勘破世界鼎献祭真相|在九十九龙山暗埋破阵后手留待后世或当世引爆|截取一缕混沌仙池原液淬体\",[42,100],\"Z-C1015,Z-C1820,Z-C1821\"],[\"SP-SH-ZANGXIAN\",3,2,145,368,86,\"神话葬仙星（第二献祭阵眼）\",\"两界夹缝献祭星\",\"古天庭远征军驻防，实为帝尊第二座炼鼎血祭炉\",\"与昆仑遥相呼应锁死人间与仙域夹缝，煞气暗涌\",\"飞仙瀑布源头、太古仙珍矿脉、跨界破壁台\",\"E3 SH-03 至 SH-04 举教飞升集结与崩盘重灾区\",\"帝尊|不死天皇|川英\",\"秘密拆解葬仙星与昆仑之间的锁魂连线|向灵宝、渡劫及挚友川英示警献祭死局|防备五色神凰（不死天皇）趁火打劫\",[],\"Z-C1820,Z-C1821\"],[\"SP-SH-MINGTU\",3,2,146,318,162,\"渡劫天尊考源地与初创冥土\",\"曹雨生神话道场\",\"渡劫天尊（曹雨生转世）\",\"遍布源天奇门与葬道养尸古脉，死后肉身通灵将演化地府冥皇\",\"《渡劫天功》、轮回印凝练古法、欺天古玉母矿（遮蔽 Lv.2）\",\"E3 SH-01 至 SH-04 渡劫天尊证道与埋身处\",\"渡劫天尊\",\"随渡劫天尊勘探宇宙源脉大墓炼制欺天古玉|探讨九世轮回印跨纪元不灭之秘|阻止其晚年遗蜕被阴煞恶念鸠占鹊巢\",[79,10],\"Z-C1705,Z-C1748\"],[\"SP-SH-FENGGU\",3,3,145,418,142,\"五色仙凰坠凡谷\",\"不死天皇初临地\",\"自仙域意外坠入人间的幼年五色真凰（不死天皇）\",\"仙火缭绕伴生五色仙金，表面祥瑞实则心性冷酷隐忍\",\"凰血赤金与五色神羽、仙域原生搏龙仙术\",\"E3 SH-02 初显踪迹，SH-04 暴起背刺帝尊夺取太古权柄\",\"不死天皇\",\"在五色仙凰未成气候前查清其仙域来历与野心|争夺谷中伴生的五色仙金神料|防备其煽动诸尊反戈后独吞成仙鼎碎片\",[153],\"Z-C1809,Z-C1820\"],[\"SP-TG-BEIDOU\",4,1,-1,260,120,\"太古万族皇朝并立之北斗\",\"万族盛世古星\",\"万龙巢、血凰山、神蚕岭、火麟洞、原始湖、太古黄金窟诸皇朝\",\"太古万族主宰天地，人族聚居地狭小艰难，古皇道痕交相辉映\",\"各大皇族全盛帝宫、未被截断的完整不死山悟道茶树、极道仙金矿脉\",\"E4 TG-01 至 TG-04 太古全景主舞台，末期万族封源\",\"斗战圣皇|麒麟古皇|万龙皇|神蚕古皇|石皇\",\"周旋太古各大皇朝之间争取人族或本族生存疆域|赴神蚕岭论道九变逆活妙术|在TG-04见证并护持斗战圣皇晚年劈仙路\",[1,157],\"Z-C0807,Z-C1573\"],[\"SP-TG-ZIWEI\",4,1,-1,112,168,\"紫微汤谷·太阳圣皇祖庭与太阴人皇殿\",\"人族双皇圣星\",\"太阳圣皇、太阴人皇先后坐镇护持诸天人族\",\"至阳圣火与至阴月华守护人族祖地，太古凶族莫敢越雷池一步\",\"完整扶桑不死神树、太阳石塔与《太阳真经》、太阴人皇印与《太阴真经》\",\"E4 TG-02 双皇耀世庇护人族最核心圣地\",\"太阳圣皇|太阴人皇\",\"拜入太阳圣皇或太阴人皇座下修习阴阳母经|随双皇出征讨伐以人族为血食的残暴王族|预先为双皇晚年血裔布下跨世隐匿净土防后世清算\",[4],\"Z-C0376,Z-C0698\"],[\"SP-TG-FEIXIAN\",4,1,-1,412,126,\"不死天皇万族信仰神庭\",\"天皇朝圣星|八部神将祖坛\",\"不死天皇与八部神将、天皇子先祖脉\",\"汇聚宇宙万族浩瀚念力铸成信仰金身（后化不死道人），渎神者遭万族共讨\",\"不死天刀道痕碑、五色皇血涅槃暗殿、万族贡品仙珍库\",\"E4 TG-01 至 TG-04 笼罩太古的至高神权与暗夜猎皇黑手源头\",\"不死天皇|不死道人\",\"潜入神庭暗殿搜集不死天皇暗杀晚年古皇夺血的铁证|防备不死天皇褪下的信仰恶身不死道人挑拨各族火并|截断其抽取人族与百族气运的信仰锁链\",[8],\"Z-C1065,Z-C1809,Z-C1820\"],[\"SP-TG-SHENCAN\",4,2,151,282,88,\"太古神蚕岭仙宫\",\"九变古皇宫\",\"神蚕古皇、神蚕道人、幼年神蚕公主\",\"神蚕丝编织天罗法则，与人族素无血仇且同抗不死山暗算\",\"《神蚕九变》无上逆活秘典、神蚕皇丝宝衣、神源封存秘窟\",\"E4 TG-02 至 TG-04 友善太古皇族圣地\",\"神蚕古皇|神蚕公主|神蚕道人\",\"与神蚕一脉结为守望盟友参研肉身蜕变逆活术|助神蚕古皇防备暗夜猎皇黑手偷袭|护送年幼神蚕公主封入极品神源静待黄金大世\",[31],\"Z-C0376,Z-C0698\"],[\"SP-TG-DOUZHAN\",4,2,151,242,92,\"斗战圣猿皇山与劈仙断崖\",\"战仙圣山\",\"斗战圣皇、斗战胜佛、幼年圣皇子\",\"战意冲霄崩碎万古云朵，皇山石脉孕育乌金仙铁\",\"乌金仙铁棍道韵、斗战圣法（七十二变与九转战仙诀）、化战仙成仙裂口\",\"E4 TG-04 斗战圣皇极尽升华强劈仙域之地\",\"斗战圣皇|斗战胜佛|圣皇子\",\"观摩斗战圣法演尽世间万般攻伐变化|在TG-04圣皇晚年强劈仙路时倾力护道助其稳住元神|协助斗战胜佛妥善安置圣皇子避开不死道人毒手\",[1],\"Z-C0807,Z-C1573\"],[\"SP-TG-BUSI-DARK\",4,3,151,270,114,\"太古不死山与太初封源深渊\",\"石皇蛰伏山|万族封源窟\",\"石皇与首批自斩太古古皇、封源沉眠的太古百族\",\"悟道茶树尚在全盛，深渊下千百太古王族举族筑源坟沉睡\",\"太古完整悟道仙茶、太初神源矿母、圣灵石胎孕育窍穴\",\"E4 TG-03 至 TG-04 禁区扩建与万族退隐现场\",\"石皇\",\"趁万族封源混乱之际收取无主太初神源母液|警戒石皇自斩一刀后初次发动的血食狩猎|在源脉深处寻得一处绝密仙源洞府准备跨纪元自封\",[13,12],\"Z-C0807,Z-C1582\"],[\"SP-HG-BEIDOU\",5,1,-1,260,120,\"荒古人族鼎盛之北斗\",\"诸帝并起葬帝星\",\"瑶池西皇宫、恒宇姜家、虚空姬家、大夏、九黎与九代大成圣体\",\"太古万族沉眠地下，人族大帝与无诅咒大成圣体轮番坐镇，压得生命禁区屡次喋血\",\"完整无缺的人族诸部母经发源地、无诅咒圣体金色试炼台\",\"E5 HG-01 至 HG-05 人族荒古辉煌全景，青帝落幕后转入后荒古\",\"虚空大帝|恒宇大帝|西皇母|无始大帝|狠人大帝|青帝\",\"在无诅咒荒古盛世锤炼圣体或少年帝姿|遍访初创瑶池、姬水与北域恒宇炉台集百家经义|随历代人族大帝征伐不死山与太初禁区\",[151,1],\"Z-C0380,Z-C0498,Z-C0889\"],[\"SP-HG-YUHUA\",5,2,157,228,128,\"荒古中州·鼎盛羽化神朝天坛\",\"羽化祖庙|夺血献祭天坛\",\"羽化神朝皇室与宿老团（曾出羽化大帝，后世子孙堕落残暴）\",\"统御中州半壁山河，天坛布有抽取圣体血脉熔炼仙器的歹毒血阵\",\"羽化青金残料、飞仙古经、被掳待祭的幼年圣体血脉兄长（HG-03最高因果逆鳞点！）\",\"E5 HG-03 掳走狠人幼年兄长，旋即被凡体成道的狠人大帝一掌拍成废墟！\",\"狠人大帝|幼年兄长\",\"在 HG-03 羽化神朝天坛开祭前雷霆出手救下小男孩与捧面具妹妹（结女帝万古善缘！）|绝对禁止助纣为虐协助羽化神朝伤及兄妹分毫（否则立招女帝跨时空抹杀）|捣毁羽化夺血黑阵解救被囚的各地特殊体质幼童\",[33],\"Z-C0027,Z-C0918,Z-C1389,Z-C1820\"],[\"SP-HG-NANCUN\",5,3,157,246,174,\"南岭寒微山村与天帝山初址\",\"兄妹故村|鬼脸面具发源地\",\"幼年狠人兄妹原生故乡\",\"凡俗偏远清贫山村，一块青铜指环与粗糙鬼脸面具承载一生执念\",\"狠人微末期自创《吞天魔功》《不灭天功》草创石窟、青铜指环善缘信物\",\"E5 HG-03 悲欢源头，后化作南岭天帝山禁地\",\"狠人大帝|幼年兄长\",\"在羽化神朝修士降临山村前提前预警或截杀来敌护住兄妹|赠予寒门兄妹启蒙经卷与护身灵玉结下隔世善果|体悟凡体不屈逆斩诸王的纯粹道心\",[37],\"Z-C0918,Z-C1389\"],[\"SP-HG-YAOCHI-HENGYU\",5,2,157,274,88,\"荒古瑶池西皇宫与恒宇火域台\",\"西皇恒宇论道台\",\"西皇母、恒宇大帝、荒古大成圣体\",\"仙池蟠桃盛放，恒宇大帝携凰血赤金炉与大成圣体共商平定太初禁区\",\"初铸仙泪绿金西皇塔、凰血赤金恒宇炉、幼年先天圣体道胎（无始）诞生地\",\"E5 HG-02 至 HG-04 人族双帝联谊圣地\",\"西皇母|恒宇大帝|无始大帝\",\"旁听西皇母与恒宇大帝推演道宫与四极单秘境极境|随恒宇大帝与大成圣体压制太初古矿异动|见证先天圣体道胎降生天降祥瑞\",[29,28],\"Z-C0380,Z-C0807\"],[\"SP-HG-XUKONG-WAR\",5,2,157,252,114,\"虚空大帝喋血不死山古战场\",\"镜裂虚空战场\",\"虚空大帝孤身对决不死山与轮回海禁区至尊\",\"大虚空裂缝撕裂星海，帝血染红黑色群山，虚空大帝假死棺椁诱敌处\",\"极道虚空镜本源法则、虚空大帝平乱战阵残谱\",\"E5 HG-02 核心悲壮战役（可并肩参战改写孤身流尽帝血结局！）\",\"虚空大帝|石皇\",\"在虚空大帝遭禁区多名至尊车轮围攻时横空杀出分担死劫|助虚空大帝成功设伏反杀一尊禁区古皇而保全自身生机|获荒古姬家奉为万世敬仰的护道盟尊\",[13,23],\"Z-C1585\"],[\"SP-HG-ZISHAN\",5,2,157,258,80,\"荒古紫山无始道台与截断圣崖\",\"无始镇世钟台\",\"无始大帝与幼年收养的小黑狗（黑皇）\",\"混沌无始钟声镇压九天十地，不死山被一掌截出圣崖钉死不死道人，七大禁区闭门不出\",\"初刻《无始经》石壁、镇压不死道人的封神榜真身、通往奇异世界的空间节点\",\"E5 HG-04 荒古最强势镇压时代核心道场\",\"无始大帝|黑皇|不死道人\",\"在紫山钟声下参悟时间与空间融合极道奥义|逗弄尚在幼犬时期学阵纹的黑皇|观摩无始大帝一掌截断不死山钉死不死道人的盖世伟力\",[26,30],\"Z-C0191,Z-C0494,Z-C0793\"],[\"SP-HG-XIMO\",5,1,157,192,120,\"荒古西漠·阿弥陀佛须弥极盛佛国\",\"阿弥陀佛道场\",\"阿弥陀佛大帝与荒古佛门诸菩萨古佛\",\"浩瀚金光普照西漠，把大荒贫瘠沙海化作信仰神国，搜集古星护教\",\"《阿弥陀佛帝经》母卷、七宝妙树与信仰神胎法门、荧惑大雷音寺封印起点\",\"E5 HG-01 至 HG-04 佛门极盛，留后手于荧惑与须弥山\",\"阿弥陀佛大帝\",\"与阿弥陀佛大帝辩论信仰愿力成仙与己身修道优劣|观摩大雷音寺镇压域外魔胎神鳄封印工程|研习佛门六字真言淬炼元神不坏\",[35,3],\"Z-C0012,Z-C0980\"],[\"SP-HG-GULU\",5,1,-1,410,76,\"荒古百帝争鸣星空试炼路\",\"乱古太皇试炼古路\",\"少年乱古（百败不屈）、少年太皇、少年九黎与荒古群雄\",\"尚未衰落的荒古星空天骄大道，孕育出一尊又一尊人族大帝与青帝前奏\",\"乱古百败破心魔石台、太皇化龙剑池、青帝化仙池青莲根茎（HG-05）\",\"E5 HG-04 至 HG-05 青帝证道收官前夜\",\"乱古大帝|太皇|青帝\",\"见证少年乱古百败不折终破茧成帝的道心蜕变|在HG-05结缘扎根化仙池的不死青莲（未来青帝）|于青帝晚年天地法则剧变前夕完成跨世封源或立教换代\",[9,34],\"Z-C0541,Z-C0793\"],[\"SP-DC-EARTH\",7,1,-1,108,152,\"断层期·上古全盛地球（第十一古星）\",\"妖妖盛世母星|上古万神昆仑\",\"上古天女妖妖、地球圣师军团、昆仑祖庭；暗藏内奸西林族魏恒\",\"名山大川尚未折叠萎缩，位列小阴间星空进化文明第十一强星，场域大阵笼罩星体\",\"完整无缺的《盗引》呼吸法母本、《场域天书》总纲、昆仑炼狱仙池与泰山祭天台\",\"E7 DC-03 核心保卫战舞台（若未改命则遭西林背刺与域外联军打残！）\",\"妖妖|魏恒\",\"在 DC-03 域外联军压境前协助妖妖雷霆肃清西林族魏恒叛党（保住全盛母星！）|与风华绝代的上古妖妖切磋神师级护星场域|镇守东海与昆仑两翼击溃天神族与幽冥族侵略母舰\",[2,99],\"S-C0323,S-C0568,S-C0781\"],[\"SP-DC-LUNHUI\",7,1,-1,226,134,\"初裂大渊与新建轮回路石磨盘\",\"旧宇崩裂带\",\"天庭远征前留下的轮回秩序与大渊乱流\",\"旧宇宙在连天黑祸大战中刚被打裂为阴阳两界，法则风暴狂暴未稳\",\"初刻字的轮回路断碑、刚架起的粗糙石磨盘、散落阴阳夹缝的天庭残兵甲胄\",\"E7 DC-01 至 DC-02 诸天割裂历史现场\",\"狗皇|腐尸\",\"协助狗皇与腐尸在阴阳裂隙修补轮回暗门留待后人|打捞旧宇宙崩碎遗落的极道仙金碎片|击退试图顺裂隙潜入小阴间的诡异爪牙\",[109],\"S-C0949,S-C1015\"],[\"SP-DC-YANGJIAN\",7,1,-1,320,120,\"断层期·初定阳间百州与名山争霸\",\"史前阳间\",\"武疯子、黎龘、初崛起的太武、各大阳间混元古族\",\"长生阳气汇聚百州，史前巨擘争夺造化名山，黎龘单挑武疯子血染长空\",\"史前七宝妙术争锋地、黎龘大黑手洞府、太武初立瞻州道统\",\"E7 DC-02 至 DC-04 阳间格局定型期\",\"黎龘|武疯子|太武\",\"在 DC-04 介入史前人王黎龘血战武疯子一役助黎龘脱困|趁太武羽翼未丰时在瞻州或雍州抢占顶级进化名山|建立跨世家族门阀静候后世楚风入阳间\",[111],\"S-C1126,S-C1304\"],[\"SP-DC-FIRSTMT\",7,2,167,302,102,\"夏州残破第一山留守营\",\"老皮狗皇守望山\",\"九道一（仅余一张老皮）、重伤狗皇（黑皇）、腐尸（段德）\",\"天庭主力随荒叶远征上苍后留下的唯一守望孤山，外强窥伺而终不敢越界\",\"染血天帝战旗残角、时间茶树、镇压诡异气息的残钟断鼎\",\"E7 DC-01 至 DC-04 悲凉守望万古之地\",\"九道一|狗皇|腐尸\",\"作为留守旧部与九道一、狗皇共同修补护山残阵|为重伤休眠的老兵搜集疗伤长生药液|守护昆仑石罐流落小阴间的隐秘因果线不被阳间大敌察觉\",[46,112],\"S-C1304,S-C1557\"],[\"SP-DC-SHANGCANG-RIFT\",7,1,-1,430,88,\"深层古史与上苍远征前线裂口\",\"荒叶远征关\",\"荒天帝、叶天帝远征军背影与上苍黑祸前锋\",\"准仙帝与仙帝级剑光鼎影映照界壁，寻常混元大能触及余波即碎\",\"天帝剑意烙印、黑祸先锋残骸、跨界烽火台\",\"E7 DC-01 核心黑祸阻击线\",\"石昊|叶凡|九道一\",\"在后方烽火台运送仙金战备支援上苍裂口|斩杀漏网坠向下界的黑血污染兽|铭记天庭远征誓言薪火相传\",[120],\"S-C1304,S-C1557\"],[\"SP-DC-KUNLUN-SEAL\",7,3,165,92,158,\"后文明折叠前夜之青铜昆仑\",\"石罐潜隐巅\",\"无人看守却万邪不侵的昆仑绝巅\",\"母星被打残后山川自我折叠沉寂，一口毫不起眼的石罐与三颗种子静卧乱石间\",\"青铜昆仑石罐（遮蔽 Lv.4）、紫金种子与干瘪种子潜伏点、大漠彼岸花根脉\",\"E7 DC-04 衔接《圣墟》第 1 章的终极桥梁节点\",\"妖妖\",\"在不惊动上苍与阳间耳目的前提下巡护沉寂昆仑|布下场域迷阵掩护大漠彼岸花苏醒契机|由此封存道果跨入 E8《圣墟》复苏首章\",[100],\"S-C0001,S-C0006,S-C1615\"]],\"M\":[\"星空横渡或五色祭坛\",\"徒步或御虹破禁\",\"跨域传送域门或御虹\",\"九龙拉棺一次性启航 / 五色祭坛\",\"九龙拉棺一次性迫降\",\"九龙拉棺横渡 / 大型五色祭坛\",\"星空古路接引阵台\",\"古路百关推进\",\"破界壁飞升通道\",\"无人区仙古花瓣路引\",\"九天书院戍边战船\",\"天渊界壁裂隙\",\"横渡界海五十万年\",\"月球外空虫洞与星路\",\"深入大渊绝地\",\"轮回洞投胎洗阴气 / 石罐遮天偷渡\",\"血战魂河裂隙\",\"极尽升华杀入厄土\",\"孤身横渡原始界海\",\"仙古常态互通仙门\"],\"T\":[\"远古圣人肉身横渡 / 持坐标神源启五色祭坛\",\"苦海/搬血可徒步抵外围，禁空区须徒步\",\"命泉/洞天以上御虹，或付 200 斤纯净源走域门\",\"Z01一次性剧情同乘，后世须八卦坐标+神源\",\"Z01大雷音寺破封登棺单向抵荒古禁地外围\",\"Z05秦岭仙池共鸣或圣人横渡\",\"斩道王者或持奇士府试炼令\",\"圣人至大圣闯关通行\",\"尊者境持破界符或借不老山古路（单向严苛）\",\"限时开启，神火真一圣祭天骄入内\",\"天神至遁一修士征召或发配边荒\",\"破关大战或准仙王强穿天渊法则\",\"绝顶仙王/准仙帝顶界海黑风暴前行\",\"逍遥餐霞以上或借通天虫洞渡船\",\"圣者映照级冒死探渊\",\"带阴气硬闯必被阳间雷劈灭，须持石罐(四重)或入轮回洞投胎\",\"混元大能/究极境随第一山出征\",\"道祖/路尽仙帝决战航道\",\"仙王巨头至准仙帝方可横渡\",\"E1前三幕自由往返，XG-04关门封死\"],\"O\":[\"层级辖区连通\",\"泰山五色祭坛启航抵荧惑\",\"荧惑直抵北斗荒古禁地\",\"北斗至紫微古星\",\"踏上人族星空古路\",\"深入神话古路\",\"下界八域入上界三千道州\",\"入仙古三千气泡遗地\",\"驰援边荒帝关\",\"深入异域腹地\",\"渡界海抵终极古地\",\"出地球入小阴间星海\",\"抵古老轮回路\",\"小阴间跨界入阳间百州\",\"杀向魂河支脉\",\"直捣高原六大始祖老巢\",\"堤坝渡海战四帝\",\"九天十地通仙域\"],\"R\":[0,1,0,0,1000,0,0,1,0,0,0,1000,0,0,0,2,0,0,1000,0,0,2,0,0,0,1000,0,0,0,3,0,0,1000,0,0,3,0,0,0,1000,0,0,0,4,0,0,1000,0,0,4,0,0,0,1000,0,0,0,5,0,0,1000,0,0,5,0,0,0,1000,0,0,0,6,0,0,1000,0,0,6,0,0,0,1000,0,0,0,7,0,0,1000,0,0,7,0,0,0,1000,0,0,0,8,0,0,1000,0,0,8,0,0,0,1000,0,0,0,9,0,0,1000,0,0,9,0,0,0,1000,0,0,0,10,0,0,1000,0,0,10,0,0,0,1000,0,0,18,11,1,1,0,0,0,11,18,1,1,0,0,0,25,12,1,1,0,0,0,12,25,1,1,0,0,0,1,13,1,1,0,0,0,13,1,1,1,0,0,0,1,14,1,1,0,0,0,14,1,1,1,0,0,0,1,15,1,1,0,0,0,15,1,1,1,0,0,0,1,16,1,1,0,0,0,16,1,1,1,0,0,0,1,17,1,1,0,0,0,17,1,1,1,0,0,0,1,18,2,2,200,0,0,18,1,2,2,200,0,0,18,19,1,1,0,0,0,19,18,1,1,0,0,0,18,20,1,1,0,0,0,20,18,1,1,0,0,0,18,21,1,1,0,0,0,21,18,1,1,0,0,0,18,22,1,1,0,0,0,22,18,1,1,0,0,0,18,23,1,1,0,0,0,23,18,1,1,0,0,0,18,24,1,1,0,0,0,24,18,1,1,0,0,0,1,25,2,2,200,0,0,25,1,2,2,200,0,0,25,26,1,1,0,0,0,26,25,1,1,0,0,0,25,27,1,1,0,0,0,27,25,1,1,0,0,0,25,28,1,1,0,0,0,28,25,1,1,0,0,0,25,29,1,1,0,0,0,29,25,1,1,0,0,0,1,30,1,1,0,0,0,30,1,1,1,0,0,0,25,31,1,1,0,0,0,31,25,1,1,0,0,0,1,32,1,1,0,0,0,32,1,1,1,0,0,0,1,33,2,2,200,0,0,33,1,2,2,200,0,0,33,34,1,1,0,0,0,34,33,1,1,0,0,0,1,35,2,2,200,0,0,35,1,2,2,200,0,0,1,36,2,2,200,0,0,36,1,2,2,200,0,0,1,37,2,2,200,0,0,37,1,2,2,200,0,0,25,38,1,1,0,0,0,38,25,1,1,0,0,0,25,39,1,1,0,0,0,39,25,1,1,0,0,0,1,40,1,1,0,0,0,40,1,1,1,0,0,0,18,41,1,1,0,0,0,41,18,1,1,0,0,0,2,42,1,1,0,0,0,42,2,1,1,0,0,0,2,43,1,1,0,0,0,43,2,1,1,0,0,0,2,44,1,1,0,0,0,44,2,1,1,0,0,0,1,45,1,1,0,0,0,45,1,1,1,0,0,0,0,46,2,2,200,0,0,46,0,2,2,200,0,0,33,47,1,1,0,0,0,47,33,1,1,0,0,0,33,48,1,1,0,0,0,48,33,1,1,0,0,0,33,49,1,1,0,0,0,49,33,1,1,0,0,0,25,50,1,1,0,0,0,50,25,1,1,0,0,0,18,51,1,1,0,0,0,51,18,1,1,0,0,0,9,52,1,1,0,0,0,52,9,1,1,0,0,0,9,53,1,1,0,0,0,53,9,1,1,0,0,0,1,54,1,1,0,0,0,54,1,1,1,0,0,0,55,56,0,0,1000,0,0,56,55,0,0,1000,0,0,56,57,1,1,0,0,0,57,56,1,1,0,0,0,56,58,1,1,0,0,0,58,56,1,1,0,0,0,56,59,1,1,0,0,0,59,56,1,1,0,0,0,56,60,1,1,0,0,0,60,56,1,1,0,0,0,56,61,2,2,200,0,0,61,56,2,2,200,0,0,56,62,1,1,0,0,0,62,56,1,1,0,0,0,56,63,1,1,0,0,0,63,56,1,1,0,0,0,56,64,1,1,0,0,0,64,56,1,1,0,0,0,55,65,0,0,1000,0,0,65,55,0,0,1000,0,0,65,66,1,1,0,0,0,66,65,1,1,0,0,0,65,67,1,1,0,0,0,67,65,1,1,0,0,0,65,68,1,1,0,0,0,68,65,1,1,0,0,0,65,69,1,1,0,0,0,69,65,1,1,0,0,0,65,70,1,1,0,0,0,70,65,1,1,0,0,0,55,71,2,2,200,0,0,71,55,2,2,200,0,0,71,72,1,1,0,0,0,72,71,1,1,0,0,0,55,73,0,0,1000,0,0,73,55,0,0,1000,0,0,73,74,2,2,200,0,0,74,73,2,2,200,0,0,73,75,1,1,0,0,0,75,73,1,1,0,0,0,73,76,1,1,0,0,0,76,73,1,1,0,0,0,73,77,1,1,0,0,0,77,73,1,1,0,0,0,55,78,0,0,1000,0,0,78,55,0,0,1000,0,0,78,79,2,2,200,0,0,79,78,2,2,200,0,0,55,80,0,0,1000,0,0,80,55,0,0,1000,0,0,55,81,0,0,1000,0,0,81,55,0,0,1000,0,0,55,82,0,0,1000,0,0,82,55,0,0,1000,0,0,82,83,2,2,200,0,0,83,82,2,2,200,0,0,56,84,1,1,0,0,0,84,56,1,1,0,0,0,56,85,1,1,0,0,0,85,56,1,1,0,0,0,56,86,1,1,0,0,0,86,56,1,1,0,0,0,56,87,1,1,0,0,0,87,56,1,1,0,0,0,65,88,2,2,200,0,0,88,65,2,2,200,0,0,65,89,1,1,0,0,0,89,65,1,1,0,0,0,65,90,1,1,0,0,0,90,65,1,1,0,0,0,65,91,1,1,0,0,0,91,65,1,1,0,0,0,73,92,1,1,0,0,0,92,73,1,1,0,0,0,73,93,1,1,0,0,0,93,73,1,1,0,0,0,78,94,1,1,0,0,0,94,78,1,1,0,0,0,78,95,1,1,0,0,0,95,78,1,1,0,0,0,55,96,2,2,200,0,0,96,55,2,2,200,0,0,83,97,1,1,0,0,0,97,83,1,1,0,0,0,98,99,0,0,1000,0,0,99,98,0,0,1000,0,0,99,100,1,1,0,0,0,100,99,1,1,0,0,0,99,101,1,1,0,0,0,101,99,1,1,0,0,0,99,102,1,1,0,0,0,102,99,1,1,0,0,0,99,103,1,1,0,0,0,103,99,1,1,0,0,0,99,104,1,1,0,0,0,104,99,1,1,0,0,0,98,105,0,0,1000,0,0,105,98,0,0,1000,0,0,105,106,2,2,200,0,0,106,105,2,2,200,0,0,105,107,1,1,0,0,0,107,105,1,1,0,0,0,105,108,1,1,0,0,0,108,105,1,1,0,0,0,98,109,0,0,1000,0,0,109,98,0,0,1000,0,0,98,110,2,2,200,0,0,110,98,2,2,200,0,0,98,111,0,0,1000,0,0,111,98,0,0,1000,0,0,111,112,2,2,200,0,0,112,111,2,2,200,0,0,111,113,2,2,200,0,0,113,111,2,2,200,0,0,111,114,1,1,0,0,0,114,111,1,1,0,0,0,111,115,1,1,0,0,0,115,111,1,1,0,0,0,98,116,2,2,200,0,0,116,98,2,2,200,0,0,98,117,2,2,200,0,0,117,98,2,2,200,0,0,98,118,2,2,200,0,0,118,98,2,2,200,0,0,98,119,2,2,200,0,0,119,98,2,2,200,0,0,98,120,0,0,1000,0,0,120,98,0,0,1000,0,0,98,121,0,0,1000,0,0,121,98,0,0,1000,0,0,99,122,1,1,0,0,0,122,99,1,1,0,0,0,99,123,1,1,0,0,0,123,99,1,1,0,0,0,99,124,1,1,0,0,0,124,99,1,1,0,0,0,105,125,1,1,0,0,0,125,105,1,1,0,0,0,105,126,1,1,0,0,0,126,105,1,1,0,0,0,111,127,2,2,200,0,0,127,111,2,2,200,0,0,111,128,2,2,200,0,0,128,111,2,2,200,0,0,111,129,1,1,0,0,0,129,111,1,1,0,0,0,112,130,1,1,0,0,0,130,112,1,1,0,0,0,120,131,1,1,0,0,0,131,120,1,1,0,0,0,120,132,1,1,0,0,0,132,120,1,1,0,0,0,99,133,1,1,0,0,0,133,99,1,1,0,0,0,136,137,2,2,200,0,0,137,136,2,2,200,0,0,137,138,1,1,0,0,0,138,137,1,1,0,0,0,139,140,0,0,1000,0,0,140,139,0,0,1000,0,0,139,141,2,2,200,0,0,141,139,2,2,200,0,0,139,142,2,2,200,0,0,142,139,2,2,200,0,0,139,143,2,2,200,0,0,143,139,2,2,200,0,0,139,144,0,0,1000,0,0,144,139,0,0,1000,0,0,145,147,2,2,200,0,0,147,145,2,2,200,0,0,145,148,2,2,200,0,0,148,145,2,2,200,0,0,146,149,2,2,200,0,0,149,146,2,2,200,0,0,145,150,1,1,0,0,0,150,145,1,1,0,0,0,151,154,2,2,200,0,0,154,151,2,2,200,0,0,151,155,2,2,200,0,0,155,151,2,2,200,0,0,151,156,1,1,0,0,0,156,151,1,1,0,0,0,157,158,2,2,200,0,0,158,157,2,2,200,0,0,157,159,1,1,0,0,0,159,157,1,1,0,0,0,157,160,2,2,200,0,0,160,157,2,2,200,0,0,157,161,2,2,200,0,0,161,157,2,2,200,0,0,157,162,2,2,200,0,0,162,157,2,2,200,0,0,157,163,0,0,1000,0,0,163,157,0,0,1000,0,0,167,168,2,2,200,0,0,168,167,2,2,200,0,0,165,170,1,1,0,0,0,170,165,1,1,0,0,0,2,3,3,3,500,1,1,3,11,4,4,0,1,2,34,4,5,5,1000,0,3,4,34,5,5,1000,0,3,1,52,6,6,800,0,4,52,1,6,6,800,0,4,52,53,7,7,0,0,5,53,52,7,7,0,0,5,56,65,8,8,500,0,6,65,56,8,8,500,0,6,88,71,9,9,0,0,7,71,88,9,9,0,0,7,74,78,10,10,0,0,8,78,74,10,10,0,0,8,78,80,11,11,0,0,9,80,78,11,11,0,0,9,82,83,12,12,0,0,10,83,82,12,12,0,0,10,99,105,13,13,300,0,11,105,99,13,13,300,0,11,105,109,14,14,0,0,12,109,105,14,14,0,0,12,109,111,15,15,0,1,13,111,116,16,16,0,0,14,116,111,16,16,0,0,14,120,121,17,17,0,0,15,121,120,17,17,0,0,15,135,137,18,18,0,0,16,137,135,18,18,0,0,16,139,140,19,19,0,0,17,140,139,19,19,0,0,17]}";
  const LEVEL_TIPS = ['L0 九纪元总星盘', 'L1 生命古星公转轨道层', 'L2 五域 / 八域 / 百州山川大陆层', 'L3 局部秘境石坊平面阵图'];
  const ATLAS_LEVEL_NAMES = ['九纪元', '古星', '地域', '阵图'];
  const PLANET_TILES = { 'SP-ZT-BEIDOU': [0, 0], 'SP-ZT-EARTH': [1, 0], 'SP-ZT-YINGHUO': [0, 1], 'SP-ZT-ZIWEI': [1, 1] };
  const PLANET_SOLO_ART = {
    'SP-ZT-HUOSANG': 'planet-zt-huosang',
    'SP-ZT-GOUCHEN': 'planet-zt-gouchen',
    'SP-ZT-YONGHENG': 'planet-zt-yongheng',
    'SP-ZT-FEIXIAN': 'planet-zt-feixian',
    'SP-ZT-GULU': 'planet-zt-gulu',
    'SP-ZT-DIFU': 'planet-zt-difu',
  };
  const LOCAL_PLANS = {
    'SP-ZT-COSMOS': 'volume-e6-world',
    'SP-ZT-SHENGCHENG': 'plan-shengcheng', 'SP-ZT-ZISHAN': 'plan-zishan',
    'SP-WM-SHICUN': 'plan-shicun', 'SP-SX-KUNLUN': 'plan-kunlun',
    'SP-ZT-TAIXUAN': 'plan-taixuan', 'SP-ZT-YAOCHI': 'plan-yaochi',
    'SP-ZT-YAOGUANG': 'plan-yaoguang', 'SP-ZT-JIJIA': 'plan-jijia',
  };
  const VOLUME_TITLES = ['帝落 · 界海初纪','仙古 · 九天十地','完美世界 · 乱古','神话 · 天尊古庭','太古 · 万族诸域','荒古 · 人族山河','遮天 · 后荒古','断层 · 两界遗土','圣墟 · 阴阳诸界'];
  const VOLUME_LABELS = {
    'SP-WM-8REALMS':'下界八域','SP-WM-3000ZHOU':'三千道州','SP-WM-JIUTIAN':'九天',
    'SP-WM-BIANGUAN':'边荒帝关','SP-WM-YIYU':'异域','SP-WM-XIANYU':'仙域','SP-WM-JIEHAI':'界海',
    'SP-SX-EARTH':'复苏地球','SP-SX-XIAOYIN':'小阴间星海','SP-SX-LUNHUI':'轮回路','SP-SX-YANGJIAN':'阳间',
    'SP-SX-SHANGCANG':'上苍','SP-SX-GAOYUAN':'高原',
  };
  // 归一化图像坐标与地点行动同序，只定位画面上的玩法入口。
  const LOCAL_PLAN_MARKS = {
    'SP-ZT-SHENGCHENG': [[.82,.16],[.27,.54],[.78,.56]],
    'SP-ZT-ZISHAN': [[.60,.52],[.79,.28],[.91,.16]],
    'SP-WM-SHICUN': [[.44,.71],[.86,.52],[.45,.43]],
    'SP-SX-KUNLUN': [[.78,.50],[.37,.64],[.43,.54]],
  };
  // 坐标相对于本卷对应原画，顺序与地点已有的探索行动一致。
  const volumeMarks = {
    'SP-WM-COSMOS': [[0.19,0.79],[0.46,0.08],[0.9,0.53]],
    'SP-WM-8REALMS': [[0.15,0.36],[0.87,0.22],[0.69,0.82]],
    'SP-WM-WUWANGFU': [[0.2,0.23],[0.81,0.76],[0.79,0.093]],
    'SP-WM-BUTIANGE': [[0.29,0.48],[0.86,0.27],[0.87,0.64]],
    'SP-WM-BAIDUAN': [[0.21,0.82],[0.86,0.19],[0.25,0.17]],
    'SP-WM-XUSHEN': [[0.15,0.7],[0.46,0.19],[0.86,0.57]],
    'SP-WM-BEIHAI': [[0.21,0.81],[0.86,0.68],[0.88,0.09]],
    'SP-WM-BULAOSHAN': [[0.19,0.62],[0.78,0.24],[0.87,0.69]],
    'SP-WM-HUOGUO': [[0.22,0.64],[0.48,0.23],[0.83,0.6]],
    'SP-WM-3000ZHOU': [[0.1,0.15],[0.44,0.48],[0.87,0.84]],
    'SP-WM-YUANTIAN': [[0.77,0.26],[0.15,0.65],[0.69,0.55]],
    'SP-WM-HUOSANG': [[0.24,0.64],[0.69,0.44],[0.85,0.16]],
    'SP-WM-TIANREN': [[0.24,0.15],[0.15,0.7],[0.86,0.24]],
    'SP-WM-XIANDIAN': [[0.18,0.68],[0.81,0.71],[0.62,0.35]],
    'SP-WM-TIANXIAN-ACAD': [[0.21,0.73],[0.47,0.2],[0.86,0.32]],
    'SP-WM-XIANGU': [[0.14,0.84],[0.5,0.37],[0.84,0.43]],
    'SP-WM-HEIYUAN': [[0.22,0.62],[0.74,0.35],[0.9,0.68]],
    'SP-WM-JIUTIAN': [[0.14,0.45],[0.47,0.54],[0.84,0.73]],
    'SP-WM-TIANSHEN-ACAD': [[0.14,0.13],[0.73,0.35],[0.86,0.73]],
    'SP-WM-WANGJIA': [[0.17,0.21],[0.82,0.16],[0.83,0.75]],
    'SP-WM-CHITIANG': [[0.12,0.64],[0.49,0.32],[0.88,0.76]],
    'SP-WM-TAICHU': [[0.13,0.62],[0.47,0.49],[0.83,0.26]],
    'SP-WM-BIANGUAN': [[0.2,0.59],[0.43,0.27],[0.84,0.21]],
    'SP-WM-ZANGDI': [[0.22,0.54],[0.67,0.23],[0.57,0.74]],
    'SP-WM-YIYU': [[0.18,0.35],[0.59,0.73],[0.84,0.29]],
    'SP-WM-XIANYU': [[0.35,0.72],[0.87,0.24],[0.84,0.74]],
    'SP-WM-JIEHAI': [[0.28,0.79],[0.8,0.32],[0.5,0.1]],
    'SP-WM-ZHONGJI': [[0.2,0.32],[0.62,0.4],[0.9,0.17]],
    'SP-WM-MOLINGHU': [[0.18,0.78],[0.73,0.79],[0.91,0.1]],
    'SP-WM-YAODU': [[0.18,0.81],[0.52,0.49],[0.81,0.23]],
    'SP-WM-ZULUSHUYUAN': [[0.24,0.57],[0.83,0.22],[0.74,0.63]],
    'SP-WM-XILING': [[0.16,0.44],[0.52,0.52],[0.84,0.7]],
    'SP-WM-TIANZHOU': [[0.24,0.64],[0.53,0.39],[0.87,0.57]],
    'SP-WM-MOZHOU': [[0.13,0.7],[0.55,0.39],[0.85,0.75]],
    'SP-WM-MINGTU': [[0.23,0.35],[0.6,0.59],[0.8,0.34]],
    'SP-WM-WUXINGZHOU': [[0.2,0.43],[0.85,0.25],[0.5,0.58]],
    'SP-WM-QINGWEITIAN': [[0.22,0.22],[0.17,0.68],[0.83,0.35]],
    'SP-WM-SHENGYUAN': [[0.42,0.76],[0.64,0.16],[0.86,0.76]],
    'SP-WM-TIANYUAN': [[0.17,0.25],[0.87,0.52],[0.2,0.72]],
    'SP-WM-LEIDIAN-ABYSS': [[0.49,0.71],[0.79,0.32],[0.17,0.48]],
    'SP-WM-TIANTING': [[0.19,0.53],[0.56,0.4],[0.87,0.63]],
    'SP-WM-TIME-RIVER': [[0.17,0.31],[0.37,0.67],[0.81,0.45]],
    'SP-SX-COSMOS': [[0.28,0.75],[0.67,0.43],[0.84,0.17]],
    'SP-SX-EARTH': [[0.31,0.39],[0.5,0.63],[0.8,0.68]],
    'SP-SX-TAISHAN': [[0.51,0.57],[0.8,0.18],[0.22,0.17]],
    'SP-SX-LONGHUSHAN': [[0.24,0.43],[0.51,0.67],[0.82,0.72]],
    'SP-SX-PENGLAI': [[0.18,0.66],[0.76,0.25],[0.8,0.74]],
    'SP-SX-SHUNCHANG': [[0.22,0.72],[0.76,0.36],[0.4,0.28]],
    'SP-SX-XIAOYIN': [[0.15,0.48],[0.55,0.49],[0.84,0.27]],
    'SP-SX-DAMENG': [[0.19,0.44],[0.82,0.28],[0.86,0.73]],
    'SP-SX-XILIN-STAR': [[0.22,0.24],[0.46,0.63],[0.9,0.48]],
    'SP-SX-YAZIAN': [[0.27,0.59],[0.58,0.22],[0.84,0.5]],
    'SP-SX-LUNHUI': [[0.22,0.44],[0.52,0.64],[0.88,0.16]],
    'SP-SX-DAYIN': [[0.28,0.23],[0.16,0.76],[0.83,0.57]],
    'SP-SX-YANGJIAN': [[0.16,0.66],[0.5,0.21],[0.84,0.38]],
    'SP-SX-FIRSTMT': [[0.13,0.58],[0.9,0.13],[0.8,0.68]],
    'SP-SX-BAIZU-WAR': [[0.58,0.42],[0.35,0.18],[0.88,0.71]],
    'SP-SX-TAIWU-MOUNT': [[0.24,0.75],[0.87,0.43],[0.49,0.13]],
    'SP-SX-TONGTIAN-FALL': [[0.25,0.5],[0.72,0.38],[0.81,0.84]],
    'SP-SX-HUNHE': [[0.34,0.36],[0.15,0.68],[0.8,0.62]],
    'SP-SX-GUDIFU': [[0.22,0.63],[0.5,0.25],[0.82,0.77]],
    'SP-SX-SIJIFUTU': [[0.13,0.57],[0.74,0.32],[0.84,0.71]],
    'SP-SX-ZANGKENG': [[0.13,0.5],[0.82,0.2],[0.8,0.74]],
    'SP-SX-SHANGCANG': [[0.16,0.53],[0.86,0.44],[0.56,0.23]],
    'SP-SX-GAOYUAN': [[0.2,0.76],[0.48,0.43],[0.8,0.39]],
    'SP-SX-JIANGNING': [[0.21,0.5],[0.79,0.26],[0.71,0.81]],
    'SP-SX-SHUANGZIFENG': [[0.19,0.58],[0.85,0.63],[0.54,0.36]],
    'SP-SX-MOON-RUIN': [[0.2,0.24],[0.49,0.6],[0.85,0.46]],
    'SP-SX-SHISHEN-MOUNT': [[0.2,0.58],[0.55,0.43],[0.87,0.53]],
    'SP-SX-BIXI-VALLEY': [[0.2,0.19],[0.42,0.55],[0.86,0.49]],
    'SP-SX-YONGZHOU': [[0.27,0.18],[0.85,0.18],[0.73,0.65]],
    'SP-SX-HEZHOU': [[0.18,0.47],[0.5,0.63],[0.87,0.44]],
    'SP-SX-LONGWO': [[0.17,0.48],[0.77,0.76],[0.85,0.18]],
    'SP-SX-SHIGUAN-SPACE': [[0.22,0.49],[0.68,0.28],[0.76,0.75]],
    'SP-SX-TIME-FORK': [[0.3,0.57],[0.57,0.4],[0.82,0.43]],
    'SP-SX-DUOLUO-ALTAR': [[0.18,0.67],[0.45,0.37],[0.82,0.47]],
    'SP-SX-EARTH-REBORN': [[0.15,0.65],[0.55,0.44],[0.83,0.7]],
    'SP-DL-GUJIE': [[0.18,0.24],[0.49,0.57],[0.89,0.61]],
    'SP-DL-DIBA': [[0.18,0.45],[0.54,0.31],[0.92,0.66]],
    'SP-DL-JIEHAI': [[0.2,0.2],[0.56,0.43],[0.8,0.78]],
    'SP-DL-BIAN': [[0.2,0.81],[0.46,0.38],[0.9,0.5]],
    'SP-DL-ZHONGJI': [[0.52,0.4],[0.18,0.24],[0.86,0.55]],
    'SP-XG-9T10D': [[0.15,0.39],[0.53,0.55],[0.91,0.43]],
    'SP-XG-XIANMEN': [[0.14,0.66],[0.5,0.56],[0.91,0.54]],
    'SP-XG-ZAOCHUA': [[0.56,0.48],[0.19,0.7],[0.39,0.37]],
    'SP-XG-WANGCHENG': [[0.19,0.4],[0.51,0.55],[0.82,0.46]],
    'SP-XG-SHIXIONG': [[0.54,0.43],[0.79,0.72],[0.23,0.83]],
    'SP-XG-BIANGUAN': [[0.53,0.41],[0.14,0.19],[0.86,0.37]],
    'SP-SH-TIANTING': [[0.32,0.81],[0.48,0.72],[0.83,0.49]],
    'SP-SH-JIUZUN': [[0.21,0.68],[0.54,0.46],[0.87,0.24]],
    'SP-SH-KUNLUN': [[0.16,0.8],[0.88,0.62],[0.58,0.42]],
    'SP-SH-ZANGXIAN': [[0.45,0.55],[0.61,0.15],[0.85,0.7]],
    'SP-SH-MINGTU': [[0.18,0.53],[0.51,0.57],[0.86,0.49]],
    'SP-SH-FENGGU': [[0.21,0.28],[0.47,0.65],[0.91,0.51]],
    'SP-TG-BEIDOU': [[0.36,0.68],[0.49,0.25],[0.82,0.1]],
    'SP-TG-ZIWEI': [[0.38,0.26],[0.4,0.82],[0.9,0.64]],
    'SP-TG-FEIXIAN': [[0.49,0.25],[0.5,0.46],[0.78,0.67]],
    'SP-TG-SHENCAN': [[0.78,0.21],[0.13,0.13],[0.76,0.71]],
    'SP-TG-DOUZHAN': [[0.28,0.56],[0.55,0.26],[0.83,0.7]],
    'SP-TG-BUSI-DARK': [[0.81,0.72],[0.87,0.085],[0.32,0.74]],
    'SP-HG-BEIDOU': [[0.79,0.33],[0.32,0.48],[0.8,0.095]],
    'SP-HG-YUHUA': [[0.23,0.79],[0.61,0.37],[0.75,0.79]],
    'SP-HG-NANCUN': [[0.21,0.13],[0.68,0.68],[0.88,0.24]],
    'SP-HG-YAOCHI-HENGYU': [[0.61,0.67],[0.85,0.2],[0.24,0.31]],
    'SP-HG-XUKONG-WAR': [[0.26,0.32],[0.82,0.59],[0.23,0.79]],
    'SP-HG-ZISHAN': [[0.54,0.21],[0.2,0.7],[0.88,0.54]],
    'SP-HG-XIMO': [[0.34,0.62],[0.81,0.75],[0.86,0.31]],
    'SP-HG-GULU': [[0.24,0.7],[0.63,0.43],[0.88,0.16]],
    'SP-DC-EARTH': [[0.13,0.65],[0.51,0.45],[0.8,0.74]],
    'SP-DC-LUNHUI': [[0.28,0.26],[0.16,0.86],[0.87,0.77]],
    'SP-DC-YANGJIAN': [[0.22,0.37],[0.8,0.25],[0.78,0.76]],
    'SP-DC-FIRSTMT': [[0.26,0.28],[0.4,0.66],[0.84,0.22]],
    'SP-DC-SHANGCANG-RIFT': [[0.17,0.29],[0.5,0.63],[0.87,0.44]],
    'SP-DC-KUNLUN-SEAL': [[0.18,0.4],[0.59,0.52],[0.84,0.78]],
    'SP-ZT-BEIDOU': [[0.24,0.56],[0.52,0.44],[0.78,0.62]],
    'SP-ZT-EARTH': [[0.22,0.52],[0.50,0.40],[0.76,0.60]],
    'SP-ZT-YINGHUO': [[0.24,0.52],[0.52,0.44],[0.78,0.60]],
    'SP-ZT-ZIWEI': [[0.22,0.54],[0.50,0.42],[0.76,0.62]],
    'SP-ZT-HUOSANG': [[0.24,0.50],[0.52,0.40],[0.78,0.58]],
    'SP-ZT-GOUCHEN': [[0.22,0.52],[0.50,0.44],[0.76,0.60]],
    'SP-ZT-YONGHENG': [[0.24,0.50],[0.52,0.38],[0.78,0.58]],
    'SP-ZT-FEIXIAN': [[0.22,0.54],[0.50,0.42],[0.76,0.64]],
    'SP-ZT-GULU': [[0.20,0.55],[0.50,0.44],[0.80,0.58]],
    'SP-ZT-DIFU': [[0.22,0.54],[0.50,0.42],[0.78,0.60]],
    'SP-ZT-DH-NAN': [[0.22,0.54],[0.50,0.42],[0.78,0.60]],
    'SP-ZT-DH-BEI': [[0.24,0.52],[0.52,0.42],[0.76,0.60]],
    'SP-ZT-ZHONGZHOU': [[0.22,0.52],[0.50,0.40],[0.78,0.62]],
    'SP-ZT-XIMO': [[0.22,0.52],[0.52,0.40],[0.78,0.62]],
    'SP-ZT-BEIYUAN': [[0.24,0.54],[0.50,0.42],[0.76,0.60]],
    'SP-ZT-NANLING': [[0.22,0.56],[0.50,0.44],[0.78,0.62]],
    'SP-ZT-TIANTING': [[0.22,0.50],[0.50,0.42],[0.78,0.60]],
    'SP-ZT-HUANGGU': [[0.22,0.54],[0.50,0.42],[0.78,0.60]],
    'SP-ZT-TAICHU': [[0.24,0.52],[0.52,0.40],[0.76,0.62]],
    'SP-ZT-BUSISHAN': [[0.22,0.50],[0.50,0.44],[0.78,0.60]],
    'SP-ZT-SHENXU': [[0.24,0.52],[0.52,0.40],[0.76,0.60]],
    'SP-ZT-XIANLING': [[0.22,0.54],[0.50,0.42],[0.78,0.62]],
    'SP-ZT-LUNHUIHAI': [[0.22,0.52],[0.52,0.44],[0.78,0.60]],
    'SP-ZT-ZANGTIANDAO': [[0.24,0.50],[0.50,0.42],[0.76,0.62]],
    'SP-ZT-LINGXU': [[0.22,0.54],[0.52,0.42],[0.78,0.60]],
    'SP-ZT-YAODIFEN': [[0.24,0.52],[0.50,0.40],[0.76,0.60]],
    'SP-ZT-XIANGLONGDIAN': [[0.22,0.54],[0.52,0.42],[0.78,0.62]],
    'SP-ZT-JIANGJIA': [[0.24,0.54],[0.50,0.42],[0.76,0.62]],
    'SP-ZT-SHENGYA': [[0.22,0.50],[0.52,0.42],[0.78,0.60]],
    'SP-ZT-WANLONGCHAO': [[0.24,0.56],[0.50,0.44],[0.76,0.62]],
    'SP-ZT-TIANXUAN': [[0.22,0.52],[0.52,0.40],[0.78,0.60]],
    'SP-ZT-QINLING': [[0.24,0.54],[0.50,0.42],[0.76,0.62]],
    'SP-ZT-YUAN-CITY': [[0.22,0.52],[0.52,0.44],[0.78,0.60]],
    'SP-ZT-DAKOU-OASIS': [[0.24,0.54],[0.50,0.42],[0.76,0.60]],
    'SP-ZT-HUOYU': [[0.22,0.54],[0.52,0.40],[0.78,0.60]],
    'SP-ZT-LIHUO-CAVE': [[0.24,0.52],[0.50,0.42],[0.76,0.62]],
    'SP-ZT-KUNLUN': [[0.22,0.50],[0.52,0.40],[0.78,0.60]],
    'SP-ZT-LUSHAN': [[0.24,0.52],[0.50,0.44],[0.76,0.60]],
    'SP-ZT-PENGLAI': [[0.22,0.54],[0.52,0.42],[0.78,0.60]],
    'SP-ZT-SHASHOU-NEST': [[0.24,0.52],[0.50,0.40],[0.76,0.62]],
    'SP-ZT-DAXIA': [[0.22,0.54],[0.52,0.42],[0.78,0.60]],
    'SP-ZT-JIULI': [[0.24,0.54],[0.50,0.42],[0.76,0.60]],
    'SP-ZT-BAWANGSHAN': [[0.22,0.52],[0.52,0.44],[0.78,0.62]],
    'SP-ZT-HUANGJIN-CAVE': [[0.24,0.54],[0.50,0.40],[0.76,0.60]],
    'SP-ZT-YAOZU-CAMP': [[0.22,0.52],[0.52,0.42],[0.78,0.60]],
    'SP-ZT-FIRST-CITY': [[0.24,0.54],[0.50,0.42],[0.76,0.62]],
    'SP-ZT-MYTH-ROAD': [[0.22,0.50],[0.52,0.42],[0.78,0.60]],
    'SP-ZT-XIANLU-GATE': [[0.24,0.54],[0.50,0.42],[0.76,0.60]],
  };
  for (const [id, marks] of Object.entries(volumeMarks)) {
    LOCAL_PLANS[id] = 'vol-' + id.slice(3).toLowerCase();
    LOCAL_PLAN_MARKS[id] = marks;
  }
  const LOCAL_SCENES = {
    'SP-ZT-SHENGCHENG': 'atlas-shengcheng', 'SP-ZT-TAIXUAN': 'place-taixuan',
    'SP-ZT-YAOCHI': 'place-yaochi', 'SP-ZT-YAOGUANG': 'place-yaoguang',
    'SP-ZT-JIJIA': 'place-jijia', 'SP-ZT-JIANGJIA': 'place-jiangjia',
    'SP-ZT-LINGXU': 'place-lingxu', 'SP-ZT-TAICHU': 'place-taichu',
    'SP-ZT-HUANGGU': 'place-huanggu', 'SP-ZT-HUOYU': 'place-huoyu',
    'SP-ZT-QINLING': 'place-qinling', 'SP-ZT-TIANTING': 'place-tianting',
    'SP-ZT-XIMO': 'place-ximo',
  };
  const MAP_EXTRA_ART = {
    'volume-e6-world': __ztArt("volume-e6-world"),
    'atlas-beidou-domains': __ztArt("atlas-beidou-domains"),
    'planet-zt-huosang': __ztArt("planet-zt-huosang"),
    'planet-zt-gouchen': __ztArt("planet-zt-gouchen"),
    'planet-zt-yongheng': __ztArt("planet-zt-yongheng"),
    'planet-zt-feixian': __ztArt("planet-zt-feixian"),
    'planet-zt-gulu': __ztArt("planet-zt-gulu"),
    'planet-zt-difu': __ztArt("planet-zt-difu"),
  };
  const atlasImages = new Map();
  const recentLocalPlates = [];
  function atlasImage(file) {
    if (!atlasImages.has(file)) {
      if (file.startsWith('vol-')) {
        recentLocalPlates.push(file);
        if (recentLocalPlates.length > 10) atlasImages.delete(recentLocalPlates.shift());
      }
      const image = new W.Image();
      atlasImages.set(file, image);
      image.onload = () => { atlas.lvShown = -1; atlasRequestDraw(); };
      const src = MAP_EXTRA_ART[file] || (__ztArt(file));
      if (!(LOCAL_ART_EDITION && localArtUI.bind(image, src))) image.src = src;
    }
    const image = atlasImages.get(file);
    return image.complete && image.naturalWidth > 0 ? image : null;
  }
  const atlas = {
    data: null, live: false, inited: false, mode: 'world', viewEra: 6, cam: { x: 260, y: 120, k: 1 }, fitK: 1,
    lock: -1, hover: -1, plan: -1, cw: 0, ch: 0, dpr: 1, raf: 0, tween: 0, frames: 0, relock: false,
    canvas: null, ctx: null, wrap: null, reticle: null, scan: null, tip: null, lvBtns: [], ro: null,
    pointers: new Map(), pinch: 0, moved: 0, shown: [], eraHits: [], planHits: [], linesBtn: null, showPlanLines: false, pathKey: '', pathVal: null, lvShown: -1,
  };
  const stripParen = (t) => S(t).replace(/[（(].*?[）)]/g, '');
  function atlasData() {
    if (atlas.data) return atlas.data;
    let p = null;
    try { p = JSON.parse(ATLAS_PACK); } catch (_) {}
    if (!isObj(p) || !Array.isArray(p.N)) p = { N: [], R: [], M: [], T: [], O: [] };
    const sp = (v, sep) => (v ? S(v).split(sep || '|') : []);
    const nodes = p.N.map((a, i) => ({ i, id: a[0], era: a[1], lv: a[2], parent: a[3], x: a[4], y: a[5], name: a[6], aliases: sp(a[7]), faction: a[8], restrict: a[9], special: a[10], life: a[11], residents: sp(a[12]), hooks: sp(a[13]), hist: a[14] || [], refs: sp(a[15], ','), kids: [], forbid: false, tokens: [] }));
    const REGION = /^(东荒|北域|南域|中州|西漠|北原|南岭|荒域|上界|下界|地球|阳间|石国|外海|中域|大荒)+/;
    nodes.forEach((n) => {
      if (n.id === 'SP-ZT-SHENGCHENG') n.restrict = n.restrict.replace(/^悬浮天穹的巨城[，,]/, '相传远古悬空，荒古时已落地。');
      if (n.parent >= 0 && nodes[n.parent]) nodes[n.parent].kids.push(n.i);
      n.forbid = /禁区|禁地/.test(n.name + n.aliases.join(''));
      const raw = stripParen(n.name).split(/[·与、/]/).concat(n.aliases.map(stripParen));
      n.tokens = Array.from(new Set(raw.map((x) => x.replace(REGION, '').trim()).filter((x) => x.length >= 2 && !/^(总览|遗址|祖地|旧地)$/.test(x))));
    });
    const routes = [];
    for (let k = 0; k + 6 < p.R.length; k += 7) routes.push({ from: p.R[k], to: p.R[k + 1], mode: p.M[p.R[k + 2]], thr: p.T[p.R[k + 3]], cost: p.R[k + 4], oneWay: !!p.R[k + 5], note: p.O[p.R[k + 6]] });
    const out = nodes.map(() => []);
    routes.forEach((r, ri) => { if (out[r.from]) out[r.from].push(ri); });
    const eras = ERAS.map((_, e) => {
      const list = nodes.filter((n) => n.era === e);
      const xs = list.map((n) => n.x), ys = list.map((n) => n.y);
      const root = list.find((n) => n.lv === 0);
      const tops = list.filter((n) => n.lv === 1);
      const avg = (arr) => (arr.length ? arr.reduce((x, y) => x + y, 0) / arr.length : 0);
      return {
        list: list.map((n) => n.i).sort((x, y) => nodes[x].lv - nodes[y].lv),
        minX: Math.min.apply(null, xs.length ? xs : [0]), maxX: Math.max.apply(null, xs.length ? xs : [520]),
        minY: Math.min.apply(null, ys.length ? ys : [0]), maxY: Math.max.apply(null, ys.length ? ys : [240]),
        cx: root ? root.x : avg(tops.map((n) => n.x)), cy: root ? root.y : avg(tops.map((n) => n.y)),
      };
    });
    atlas.data = { nodes, routes, out, eras, byId: new Map(nodes.map((n) => [n.id, n.i])) };
    return atlas.data;
  }
  function atlasCurrentIdx() {
    const st = state.stat;
    if (!st) return -1;
    const d = atlasData();
    const id = S(get(st, '时空.所在地点ID', ''));
    if (id && d.byId.has(id)) return d.byId.get(id);
    const era = eraIndexOf(st);
    const texts = [S(get(st, '时空.当前小地点', '')), S(get(st, '时空.当前大地点', '')), S(get(st, '时空.所在星域', ''))].filter((t) => t.length >= 2);
    for (const t of texts) {
      let best = -1, bestLen = 1;
      for (const i of d.eras[era].list) {
        for (const tk of d.nodes[i].tokens) if (tk.length > bestLen && (t.includes(tk) || tk.includes(t))) { best = i; bestLen = tk.length; }
      }
      if (best >= 0) return best;
    }
    return -1;
  }
  /** 改命碑印：已改写定数里点名的地点（按 spaceId、章证或地名对上） */
  function atlasSteles() {
    const set = new Set();
    const rw = get(state.stat, '因果.已改写定数', null);
    if (!isObj(rw)) return set;
    const d = atlasData();
    for (const key of Object.keys(rw)) {
      const r = rw[key];
      if (!isObj(r)) continue;
      const blob = key + ' ' + S(r.发生纪元与章号) + ' ' + S(r.原定宿命) + ' ' + S(r.实际改写) + ' ' + asArr(r.受影响后续节点).join(' ');
      const codes = blob.match(/\b[WZS]-C\d{4}\b/g) || [];
      const pos = eraPosOf(S(r.发生纪元与章号) + ' ' + key, -1);
      for (const n of d.nodes) {
        if (blob.includes(n.id)) { set.add(n.i); continue; }
        if (n.lv < 2 || (pos.era >= 0 && n.era !== pos.era)) continue;
        if (codes.some((c) => n.refs.includes(c)) || n.tokens.some((tk) => blob.includes(tk))) set.add(n.i);
      }
    }
    return set;
  }
  function atlasPath(from, to) {
    if (from < 0 || to < 0) return null;
    if (from === to) return [];
    const key = from + '>' + to;
    if (atlas.pathKey === key) return atlas.pathVal;
    const d = atlasData();
    const prev = new Map([[from, -1]]);
    const queue = [from];
    let found = null;
    while (queue.length && !found) {
      const u = queue.shift();
      for (const ri of d.out[u]) {
        const v = d.routes[ri].to;
        if (prev.has(v)) continue;
        prev.set(v, ri);
        if (v === to) { found = []; let x = to; while (x !== from) { const r = d.routes[prev.get(x)]; found.unshift(r); x = r.from; } break; }
        queue.push(v);
      }
    }
    atlas.pathKey = key; atlas.pathVal = found;
    return found;
  }
  function atlasFit(era) {
    const e = atlasData().eras[era];
    const bw = Math.max(60, e.maxX - e.minX), bh = Math.max(40, e.maxY - e.minY);
    return Math.max(0.2, Math.min(atlas.cw / (bw * 1.22), atlas.ch / (bh * 1.4)));
  }
  function atlasResetCam() {
    const e = atlasData().eras[atlas.viewEra];
    atlas.fitK = atlasFit(atlas.viewEra);
    atlas.cam = { x: (e.minX + e.maxX) / 2, y: (e.minY + e.maxY) / 2, k: atlas.fitK };
  }
  const atlasZoom = () => atlas.cam.k / (atlas.fitK || 1);
  const atlasLevel = () => (atlas.mode === 'eras' ? 0 : (atlas.mode === 'plan' ? 3 : (atlasZoom() < 1.8 ? 1 : 2)));
  function atlasRequestDraw() {
    if (!atlas.live || atlas.raf || atlas.tween) return;
    atlas.raf = W.requestAnimationFrame(() => { atlas.raf = 0; atlasDrawNow(); });
  }
  function atlasFly(to, ms) {
    if (atlas.tween) { W.cancelAnimationFrame(atlas.tween); atlas.tween = 0; }
    let still = state.prefs.motion === 'off' || !ms;
    try { if (W.matchMedia && W.matchMedia('(prefers-reduced-motion: reduce)').matches) still = true; } catch (_) {}
    if (still || !atlas.live) { Object.assign(atlas.cam, to); atlasRequestDraw(); return; }
    const from = Object.assign({}, atlas.cam);
    const t0 = Date.now();
    const step = () => {
      atlas.tween = 0;
      if (!atlas.live) return;
      const t = clamp((Date.now() - t0) / ms, 0, 1);
      const e = 1 - Math.pow(1 - t, 3);
      atlas.cam.x = from.x + (to.x - from.x) * e;
      atlas.cam.y = from.y + (to.y - from.y) * e;
      atlas.cam.k = from.k * Math.pow(to.k / from.k, e);
      atlasDrawNow();
      if (t < 1) atlas.tween = W.requestAnimationFrame(step); // 到点即停，不留帧循环
    };
    atlas.tween = W.requestAnimationFrame(step);
  }
  function atlasTeardown() {
    if (atlas.raf) { W.cancelAnimationFrame(atlas.raf); atlas.raf = 0; }
    if (atlas.tween) { W.cancelAnimationFrame(atlas.tween); atlas.tween = 0; }
    if (atlas.ro) { try { atlas.ro.disconnect(); } catch (_) {} atlas.ro = null; }
    atlas.pointers.clear();
    atlas.live = false; atlas.hover = -1; atlas.lvShown = -1;
    atlas.canvas = atlas.ctx = atlas.wrap = atlas.reticle = atlas.scan = atlas.tip = atlas.linesBtn = null;
    atlas.lvBtns = [];
  }
  function atlasResize(force) {
    if (!atlas.live) return;
    const r = rectOf(atlas.wrap);
    const cw = Math.max(160, Math.round(r.width)), ch = Math.max(160, Math.round(r.height));
    if (!force && cw === atlas.cw && ch === atlas.ch) return;
    const dpr = clamp(W.devicePixelRatio || 1, 1, 2);
    const oldFit = atlas.fitK, had = atlas.cw > 0 && atlas.inited;
    atlas.cw = cw; atlas.ch = ch; atlas.dpr = dpr;
    atlas.canvas.width = Math.round(cw * dpr);
    atlas.canvas.height = Math.round(ch * dpr);
    if (had && oldFit > 0) { atlas.fitK = atlasFit(atlas.viewEra); atlas.cam.k *= atlas.fitK / oldFit; } else atlasResetCam();
    atlas.inited = true;
    atlasRequestDraw();
  }
  function atlasEnterEra(e, keepLock) {
    const d = atlasData();
    atlas.viewEra = clamp(e, 0, 8);
    atlas.mode = 'world';
    if (!keepLock && atlas.lock >= 0 && d.nodes[atlas.lock].era !== atlas.viewEra) atlas.lock = -1;
    atlas.hover = -1;
    atlasResetCam();
    atlasRequestDraw();
    renderScan();
  }
  function atlasFocus(i) {
    const n = atlasData().nodes[i];
    if (!n) return;
    atlas.lock = i; atlas.hover = -1; atlas.relock = true;
    state.ui.atlasHook = '';
    if (!atlas.live) return;
    if (atlas.viewEra !== n.era) { atlas.viewEra = n.era; atlasResetCam(); }
    atlas.mode = 'world';
    atlasFly({ x: n.x, y: n.y, k: atlas.fitK * (n.lv >= 2 ? 3.6 : (n.lv === 1 ? 1.5 : 1)) }, 380);
    renderScan();
  }
  function atlasFocusCurrent() {
    const i = atlasCurrentIdx();
    if (i >= 0) { atlasFocus(i); return; }
    if (atlas.live) { atlasEnterEra(eraIndexOf(state.stat)); toast(state.stat ? '当前所在地还对不上星图节点，已回到本纪元总览' : '尚未入世，先看本纪元总览'); }
  }
  function atlasNearCenter() {
    let best = -1, bd = 70;
    for (const sh of atlas.shown) { const dd = Math.hypot(sh.sx - atlas.cw / 2, sh.sy - atlas.ch / 2); if (dd < bd) { bd = dd; best = sh.i; } }
    return best;
  }
  function atlasEnterPlan(i) {
    const n = atlasData().nodes[i];
    if (!n) return false;
    if (atlasFogged(n,state.stat)) { atlasFocus(i); return false; }
    if (atlas.tween) { W.cancelAnimationFrame(atlas.tween); atlas.tween = 0; }
    if (atlas.plan !== i) {
      const renderer = planOf(n);
      atlas.showPlanLines = !LOCAL_PLANS[n.id] && [planHuanggu, planAltar, planZhuofeng, planZishan].includes(renderer);
      state.ui.atlasHook = '';
    }
    atlas.plan = i; atlas.lock = i; atlas.mode = 'plan';
    if (atlas.viewEra !== n.era) { atlas.viewEra = n.era; atlasResetCam(); }
    atlas.cam.x = n.x; atlas.cam.y = n.y; atlas.cam.k = atlas.fitK * 5;
    atlasRequestDraw();
    renderScan();
    return true;
  }
  function openAtlasAt(spaceId, level = 3) {
    const i = atlasData().byId.get(spaceId);
    if (i === undefined || !state.mounted || (level !== 2 && level !== 3)) return false;
    openTab('atlas');
    if (!atlas.live) return false;
    if (level === 3) return atlasEnterPlan(i);
    atlasFocus(i);
    atlasSetLevel(2);
    return true;
  }
  function openAtlasEra(eraId) {
    if (!/^E[0-8]$/.test(eraId) || !state.mounted) return false;
    openTab('atlas');
    if (!atlas.live) return false;
    atlas.lock = -1;
    atlasEnterEra(Number(eraId.slice(1)));
    return true;
  }
  function atlasSetLevel(lv) {
    if (!atlas.live) return;
    const d = atlasData();
    if (lv === 0) { atlas.mode = 'eras'; atlas.hover = -1; atlasRequestDraw(); renderScan(); return; }
    if (lv === 1) { atlas.mode = 'world'; const e = d.eras[atlas.viewEra]; atlas.fitK = atlasFit(atlas.viewEra); atlasFly({ x: (e.minX + e.maxX) / 2, y: (e.minY + e.maxY) / 2, k: atlas.fitK }, 360); return; }
    let i = atlas.lock >= 0 && d.nodes[atlas.lock].era === atlas.viewEra ? atlas.lock : -1;
    if (i < 0) { const c = atlasCurrentIdx(); if (c >= 0 && d.nodes[c].era === atlas.viewEra) i = c; }
    if (lv === 2) {
      atlas.mode = 'world';
      const e = d.eras[atlas.viewEra];
      const n = i >= 0 ? d.nodes[i] : { x: e.cx, y: e.cy };
      atlasFly({ x: n.x, y: n.y, k: atlas.fitK * 3.6 }, 360);
      return;
    }
    if (i < 0) { toast('先在星图上点选一处，再下钻局部阵图'); return; }
    atlasEnterPlan(i);
  }
  function atlasZoomBy(f, sx, sy, instant) {
    if (!atlas.live) return;
    if (atlas.mode === 'eras') { if (f > 1.02) atlasEnterEra(atlas.viewEra, true); return; }
    if (atlas.mode === 'plan') {
      if (f < 0.98) { atlas.mode = 'world'; atlas.cam.k = atlas.fitK * 5; atlasFly({ x: atlas.cam.x, y: atlas.cam.y, k: atlas.fitK * 3.6 }, instant ? 0 : 300); renderScan(); }
      return;
    }
    const cx = sx == null ? atlas.cw / 2 : sx, cy = sy == null ? atlas.ch / 2 : sy;
    const k0 = atlas.cam.k;
    const k1 = clamp(k0 * f, atlas.fitK * 0.5, atlas.fitK * 9);
    const z = k1 / atlas.fitK;
    if (z < 0.62 && f < 1) { atlas.mode = 'eras'; atlas.hover = -1; atlas.cam.k = atlas.fitK; atlasRequestDraw(); renderScan(); return; }
    if (z >= 8.6 && f > 1) {
      const d = atlasData();
      const i = atlas.lock >= 0 && d.nodes[atlas.lock].era === atlas.viewEra ? atlas.lock : atlasNearCenter();
      if (i >= 0) { atlasEnterPlan(i); return; }
    }
    const wx = atlas.cam.x + (cx - atlas.cw / 2) / k0, wy = atlas.cam.y + (cy - atlas.ch / 2) / k0;
    const to = { x: wx - (cx - atlas.cw / 2) / k1, y: wy - (cy - atlas.ch / 2) / k1, k: k1 };
    if (instant) { Object.assign(atlas.cam, to); atlasRequestDraw(); } else atlasFly(to, 260);
  }
  function atlasPick(p, radius) {
    let best = -1, bd = radius || 17, blv = -1;
    for (const sh of atlas.shown) {
      const dd = Math.hypot(sh.sx - p[0], sh.sy - p[1]);
      if (dd < bd - 0.5 || (Math.abs(dd - bd) <= 0.5 && sh.lv > blv)) { bd = dd; best = sh.i; blv = sh.lv; }
    }
    if (best >= 0) return best;
    const label = atlas.shown.find(({ labelBox: b }) => b && p[0] >= b[0] && p[0] <= b[2] && p[1] >= b[1] && p[1] <= b[3]);
    return label ? label.i : -1;
  }
  function atlasClick(p) {
    if (atlas.mode === 'eras') {
      for (const hit of atlas.eraHits) if (Math.hypot(hit.sx - p[0], hit.sy - p[1]) <= hit.r) { atlasEnterEra(hit.era); return; }
      return;
    }
    if (atlas.mode === 'plan') {
      let hit = null, nearest = 22;
      for (const point of atlas.planHits) {
        const distance = Math.hypot(point.x - p[0], point.y - p[1]);
        if (distance <= nearest) { nearest = distance; hit = point; }
      }
      if (hit) { state.ui.atlasHook = state.ui.atlasHook === hit.hook ? '' : hit.hook; renderScan(); atlasRequestDraw(); }
      return;
    }
    if (atlas.mode !== 'world') return;
    const i = atlasPick(p);
    if (i < 0) return;
    atlas.lock = i; atlas.hover = -1; atlas.relock = true;
    state.ui.atlasHook = '';
    atlasRequestDraw();
    renderScan();
  }
  function atlasDrill(p) {
    if (atlas.mode === 'eras') { atlasClick(p); return; }
    if (atlas.mode !== 'world') return;
    const i = atlasPick(p, 24);
    const n = i >= 0 ? atlasData().nodes[i] : null;
    if (!n) { atlasZoomBy(1.9, p[0], p[1]); return; }
    atlas.lock = i; atlas.relock = true;
    if (atlasZoom() < 2.6 && n.lv <= 2) { atlasFly({ x: n.x, y: n.y, k: atlas.fitK * (n.lv === 2 ? 5 : 3.6) }, 360); renderScan(); } else atlasEnterPlan(i);
  }
  function bindAtlasPointer(cv) {
    const pos = (e) => { const r = rectOf(cv); return [e.clientX - r.left, e.clientY - r.top]; };
    const two = () => { const v = Array.from(atlas.pointers.values()); return v.length >= 2 ? { d: Math.hypot(v[0][0] - v[1][0], v[0][1] - v[1][1]), mx: (v[0][0] + v[1][0]) / 2, my: (v[0][1] + v[1][1]) / 2 } : null; };
    cv.addEventListener('pointerdown', (e) => {
      try { cv.setPointerCapture(e.pointerId); } catch (_) {}
      atlas.pointers.set(e.pointerId, pos(e));
      if (atlas.pointers.size === 1) atlas.moved = 0;
      const t = two();
      atlas.pinch = t ? t.d : 0;
      if (atlas.wrap) atlas.wrap.classList.add('zt-dragging');
    });
    cv.addEventListener('pointermove', (e) => {
      const p = pos(e);
      if (!atlas.pointers.has(e.pointerId)) {
        if (e.pointerType === 'mouse' && atlas.mode === 'world') {
          const i = atlasPick(p);
          if (i !== atlas.hover) { atlas.hover = i; atlas.relock = i >= 0; positionReticle(); renderScan(); } // 悬停只挪准星，不重绘画布
        }
        return;
      }
      const prev = atlas.pointers.get(e.pointerId);
      atlas.pointers.set(e.pointerId, p);
      if (atlas.pointers.size === 1) {
        const dx = p[0] - prev[0], dy = p[1] - prev[1];
        atlas.moved += Math.abs(dx) + Math.abs(dy);
        if (atlas.mode === 'world' && atlas.moved > 5) {
          const era = atlasData().eras[atlas.viewEra];
          atlas.cam.x = clamp(atlas.cam.x - dx / atlas.cam.k, era.minX - 50, era.maxX + 50);
          atlas.cam.y = clamp(atlas.cam.y - dy / atlas.cam.k, era.minY - 50, era.maxY + 50);
          atlasRequestDraw();
        }
      } else {
        const t = two();
        atlas.moved += 12;
        if (t && atlas.pinch > 0 && t.d > 0) { const f = t.d / atlas.pinch; if (Math.abs(f - 1) > 0.03) { atlasZoomBy(f, t.mx, t.my, true); atlas.pinch = t.d; } }
      }
    });
    const up = (e) => {
      if (!atlas.pointers.has(e.pointerId)) return;
      const p = atlas.pointers.get(e.pointerId);
      atlas.pointers.delete(e.pointerId);
      atlas.pinch = 0;
      if (atlas.pointers.size) return;
      if (atlas.wrap) atlas.wrap.classList.remove('zt-dragging');
      if (e.type === 'pointerup' && atlas.moved <= 6) atlasClick(p);
    };
    cv.addEventListener('pointerup', up);
    cv.addEventListener('pointercancel', up);
    cv.addEventListener('pointerleave', () => { if (!atlas.pointers.size && atlas.hover !== -1) { atlas.hover = -1; positionReticle(); renderScan(); } });
    cv.addEventListener('wheel', (e) => { e.preventDefault(); const p = pos(e); atlasZoomBy(Math.exp(-clamp(e.deltaY, -240, 240) * 0.0022), p[0], p[1], true); }, { passive: false });
    cv.addEventListener('dblclick', (e) => { e.preventDefault(); atlasDrill(pos(e)); });
    cv.addEventListener('keydown', (e) => {
      const step = 36 / atlas.cam.k;
      if (e.key === '+' || e.key === '=') atlasZoomBy(1.5);
      else if (e.key === '-' || e.key === '_') atlasZoomBy(1 / 1.5);
      else if (e.key === 'Enter' && atlas.lock >= 0) atlasEnterPlan(atlas.lock);
      else if (e.key === 'Home') atlasFocusCurrent();
      else if (atlas.mode === 'world' && /^Arrow/.test(e.key)) {
        if (e.key === 'ArrowLeft') atlas.cam.x -= step; else if (e.key === 'ArrowRight') atlas.cam.x += step; else if (e.key === 'ArrowUp') atlas.cam.y -= step; else atlas.cam.y += step;
        atlasRequestDraw();
      } else return;
      e.preventDefault();
      e.stopPropagation();
    });
  }
  // 五色祭坛八卦准星：先天八卦方位（上乾下坤），爻线由内向外
  const GUA = [[1, 1, 1], [0, 1, 1], [0, 1, 0], [0, 0, 1], [0, 0, 0], [1, 0, 0], [1, 0, 1], [1, 1, 0]];
  function buildReticle() {
    const spin = s('g', { class: 'zt-ret-spin' });
    const oct = [];
    for (let k = 0; k < 8; k++) { const p = polar(0, 0, 30, 22.5 + k * 45); oct.push(p[0].toFixed(2) + ',' + p[1].toFixed(2)); }
    spin.appendChild(s('polygon', { class: 'zt-ret-oct', points: oct.join(' ') }));
    GUA.forEach((bits, k) => {
      const g = s('g', { transform: 'rotate(' + (k * 45) + ')' });
      bits.forEach((b, j) => {
        const y = -(19 + j * 3.2);
        g.appendChild(s('path', { class: 'zt-ret-gua', d: b ? 'M-4.6 ' + y + ' H4.6' : 'M-4.6 ' + y + ' H-1.2 M1.2 ' + y + ' H4.6' }));
      });
      spin.appendChild(g);
    });
    FIVE_COLORS.forEach((col, k) => spin.appendChild(s('path', { d: arcPath(0, 0, 13, -90 + k * 72 + 6, -90 + k * 72 + 66), fill: 'none', stroke: col, 'stroke-width': '2.4' })));
    spin.appendChild(s('path', { class: 'zt-ret-cross', d: 'M0 -9 V-5 M0 5 V9 M-9 0 H-5 M5 0 H9' }));
    return s('svg', { class: 'zt-reticle', viewBox: '-34 -34 68 68', 'aria-hidden': 'true', focusable: 'false' }, spin);
  }
  function positionReticle() {
    const ret = atlas.reticle;
    if (!ret) return;
    const target = atlas.hover >= 0 ? atlas.hover : atlas.lock;
    const sh = atlas.mode === 'world' && target >= 0 ? atlas.shown.find((x) => x.i === target) : null;
    if (!sh) { ret.classList.remove('zt-on'); return; }
    ret.style.transform = 'translate(' + (sh.sx - 34).toFixed(1) + 'px,' + (sh.sy - 34).toFixed(1) + 'px)';
    ret.classList.add('zt-on');
    if (atlas.relock) {
      atlas.relock = false;
      ret.classList.remove('zt-lock');
      try { ret.getBoundingClientRect(); } catch (_) {}
      ret.classList.add('zt-lock'); // 锁定时只转一圈半就停，不做常驻旋转
    }
  }
  function updateLevelUi() {
    const lv = atlasLevel();
    const key = lv * 1000 + atlas.viewEra * 10 + (atlas.mode === 'plan' ? atlas.plan * 10000 : 0);
    if (key === atlas.lvShown) return;
    atlas.lvShown = key;
    atlas.wrap.setAttribute('data-level', lv);
    atlas.wrap.dataset.era = 'E' + atlas.viewEra;
    const folio = atlas.wrap.closest('.zt-map-folio');
    const heading = folio?.querySelector('.zt-map-head h3');
    if (heading) heading.textContent = lv === 0 || atlas.viewEra === 6 ? '浑天星海' : VOLUME_TITLES[atlas.viewEra];
    atlas.lvBtns[1].textContent = atlas.viewEra === 6 ? ATLAS_LEVEL_NAMES[1] : '全卷';
    atlas.lvBtns[3].textContent = atlas.viewEra === 6 ? ATLAS_LEVEL_NAMES[3] : '地点';
    for (const b of folio?.querySelectorAll('[data-book-era]') || []) b.setAttribute('aria-pressed', String(Number(b.dataset.bookEra) === atlas.viewEra));
    atlas.lvBtns.forEach((b, i) => { b.classList.toggle('zt-btn--on', i === lv); b.setAttribute('aria-pressed', i === lv ? 'true' : 'false'); });
    const site = lv === 3 ? atlasData().nodes[atlas.plan] : null;
    atlas.wrap.dataset.localPlan = String(!!(site && LOCAL_PLANS[site.id] && !atlasFogged(site,state.stat)));
    const planned = site && !atlasFogged(site, state.stat) ? planImageName(site, planOf(site)) : '';
    const planArt = planned && atlasImages.get(planned)?.naturalWidth ? planned : '';
    if (site && LOCAL_PLANS[site.id] && planArt) {
      const image = atlasImages.get(planArt);
      atlas.wrap.style.setProperty('--zt-local-ratio', image.naturalWidth + ' / ' + image.naturalHeight);
    }
    if (atlas.linesBtn) {
      atlas.linesBtn.hidden = !planArt;
      atlas.linesBtn.setAttribute('aria-pressed', String(atlas.showPlanLines));
    }
    if (atlas.tip) {
      const era = ERAS[atlas.viewEra];
      const caption = !site || !planArt ? '阵图' : (LOCAL_PLANS[site.id] ? '行动舆图' : '地貌示意');
      atlas.tip.textContent = lv === 0 ? '九纪元总盘' : site ? stripParen(site.name) + ' · ' + caption : atlas.viewEra !== 6 && lv === 1 ? '全卷舆图 · ' + atlasData().eras[atlas.viewEra].list.length + ' 处' : era.code + ' · ' + (lv === 1 ? '古星与大界' : '地域舆图');
    }
  }

  // ─────────────────────────── 19. 卷伍：Canvas 绘制（L0 总星盘 / L1–L2 星海 / L3 阵图） ───────────────────────────
  function atlasPalette() {
    const k = SKIN_MAP[effectiveSkin()] || SKINS[0];
    return { dark: k.dark, bg: k.bg, bg2: k.bg2, bg3: k.bg3, ink: k.ink, ink2: k.ink2, pri: k.pri, sec: k.sec, gold: k.gold, line: k.line, warn: k.warn, forbid: k.dark ? '#E2543F' : '#B3261E', purple: k.dark ? '#A47BE6' : '#5B2E9E', font: '"Noto Serif SC","Source Han Serif SC","Songti SC","STSong","SimSun",serif' };
  }
  function cText(c, pal, text, x, y, o) {
    const opt = o || {};
    c.font = (opt.bold ? 'bold ' : '') + (opt.size || 11) + 'px ' + pal.font;
    c.textAlign = opt.align || 'center';
    c.textBaseline = 'middle';
    c.setLineDash([]);
    c.lineWidth = 3; c.lineJoin = 'round'; c.strokeStyle = hexA(pal.bg, 0.86);
    c.strokeText(text, x, y);
    c.fillStyle = opt.color || pal.ink;
    c.fillText(text, x, y);
  }
  function cDot(c, x, y, r, fill) { c.beginPath(); c.arc(x, y, r, 0, Math.PI * 2); c.fillStyle = fill; c.fill(); }
  function cRing(c, x, y, r, stroke, w, dash) { c.beginPath(); c.arc(x, y, r, 0, Math.PI * 2); c.setLineDash(dash || []); c.strokeStyle = stroke; c.lineWidth = w || 1; c.stroke(); c.setLineDash([]); }
  function cOct(c, x, y, r) {
    c.beginPath();
    for (let k = 0; k < 8; k++) { const a = Math.PI / 8 + (k * Math.PI) / 4; const px = x + Math.cos(a) * r, py = y + Math.sin(a) * r; if (k) c.lineTo(px, py); else c.moveTo(px, py); }
    c.closePath();
  }
  /** 不规则闭合曲线：山形等高线、海岸线、大陆轮廓共用 */
  function cBlob(c, x, y, r, rnd, jit, m) {
    const n = m || 14, pts = [];
    for (let i = 0; i < n; i++) { const a = (i / n) * Math.PI * 2; const rr = r * (1 - jit + rnd() * jit * 2); pts.push([x + Math.cos(a) * rr, y + Math.sin(a) * rr]); }
    c.beginPath();
    c.moveTo((pts[0][0] + pts[1][0]) / 2, (pts[0][1] + pts[1][1]) / 2);
    for (let i = 1; i <= n; i++) { const p = pts[i % n], q = pts[(i + 1) % n]; c.quadraticCurveTo(p[0], p[1], (p[0] + q[0]) / 2, (p[1] + q[1]) / 2); }
    c.closePath();
  }
  function cSeal(c, pal, ch, x, y, color) {
    const col = color || pal.gold;
    c.setLineDash([]);
    c.fillStyle = hexA(pal.bg, 0.92); c.fillRect(x - 8, y - 8, 16, 16);
    c.strokeStyle = col; c.lineWidth = 1.2; c.strokeRect(x - 8, y - 8, 16, 16);
    c.font = 'bold 11px ' + pal.font; c.textAlign = 'center'; c.textBaseline = 'middle'; c.fillStyle = col;
    c.fillText(ch, x, y + 0.5);
  }
  function drawDust(c, pal, cw, ch) {
    const rnd = rngOf('dust:' + atlas.viewEra);
    for (let i = 0; i < 110; i++) {
      const x = rnd() * cw, y = rnd() * ch, r = 0.3 + rnd() * 1.1, a = pal.dark ? 0.12 + rnd() * 0.45 : 0.05 + rnd() * 0.16;
      cDot(c, x, y, r, hexA(pal.ink, a));
    }
  }
  function drawAtlasGround(c, pal, cw, ch, lv) {
    c.fillStyle = pal.bg;
    c.fillRect(0, 0, cw, ch);
    const image = atlasImage(lv < 2 ? 'atlas-deepsky' : 'atlas-relief');
    if (image) {
      const scale = Math.max(cw / image.naturalWidth, ch / image.naturalHeight);
      const w = image.naturalWidth * scale, h = image.naturalHeight * scale;
      c.save();
      c.globalAlpha = pal.dark ? (lv === 3 ? .33 : .64) : (lv === 3 ? .13 : .19);
      c.drawImage(image, (cw - w) / 2, (ch - h) / 2, w, h);
      c.restore();
    } else if (lv < 2) drawDust(c, pal, cw, ch);
    const edge = c.createRadialGradient(cw/2, ch/2, Math.min(cw,ch)*.16, cw/2, ch/2, Math.hypot(cw,ch)*.52);
    edge.addColorStop(0, hexA(pal.bg, .02));
    edge.addColorStop(1, hexA(pal.bg, .48));
    c.fillStyle = edge;
    c.fillRect(0, 0, cw, ch);
    c.strokeStyle = hexA(pal.gold, .42);
    c.lineWidth = 1;
    c.setLineDash([]);
    for (const [x, y, dx, dy] of [[5,5,1,1],[cw-5,5,-1,1],[5,ch-5,1,-1],[cw-5,ch-5,-1,-1]]) {
      c.beginPath(); c.moveTo(x + dx*16, y); c.lineTo(x,y); c.lineTo(x,y+dy*16); c.stroke();
    }
  }
  function atlasEllipse(c, x, y, rx, ry, turn, color, width) {
    c.beginPath();
    c.ellipse(x, y, rx, ry, turn, 0, Math.PI * 2);
    c.strokeStyle = color;
    c.lineWidth = width;
    c.stroke();
  }
  function drawEras(c, pal, cw, ch) {
    const d = atlasData(), current = state.stat ? eraIndexOf(state.stat) : -1;
    const cx = cw / 2, cy = ch / 2, rx = Math.min(cw * .37, ch * .55), ry = Math.min(ch * .34, cw * .35);
    const R = clamp(Math.min(rx,ry)*.17, 15, 23);
    const points = ERAS.map((_, i) => {
      const a = -Math.PI/2 + i * Math.PI*2/9;
      return [cx + rx*Math.cos(a), cy + ry*Math.sin(a)];
    });
    const bronze = pal.dark ? '#c6a970' : '#82623d';
    for (const factor of [.78,.93,1.1,1.15]) {
      atlasEllipse(c,cx,cy,rx*factor,ry*factor,0,hexA(bronze,factor === 1.1 ? .75 : .35),factor === 1.1 ? 1.5 : .8);
    }
    for (let j=0;j<90;j++) {
      const a = j*Math.PI/45, end = j%10 === 0 ? 1.19 : j%5 === 0 ? 1.16 : 1.132;
      c.beginPath();
      c.moveTo(cx+rx*1.1*Math.cos(a),cy+ry*1.1*Math.sin(a));
      c.lineTo(cx+rx*end*Math.cos(a),cy+ry*end*Math.sin(a));
      c.strokeStyle = hexA(bronze,j%5 === 0 ? .72 : .38); c.lineWidth=1; c.stroke();
    }
    for (const turn of [-.62,.62]) atlasEllipse(c,cx,cy,ry*.72,ry*.25,turn,hexA(bronze,.56),1.2);
    atlasEllipse(c,cx,cy,ry*.74,ry*.65,0,hexA(bronze,.38),.8);
    cRing(c,cx,cy,ry*.22,hexA(bronze,.67),1);
    cText(c,pal,'浑天',cx,cy,{size:clamp(ry*.13,12,19),color:pal.gold,bold:true});
    ERAS.forEach((e,i) => {
      const [x,y] = points[i], active = i===current;
      const thumb = atlasImage('volume-e' + i + '-world');
      if (thumb) {
        c.save();
        c.beginPath(); c.arc(x, y, R - 1.5, 0, Math.PI * 2); c.clip();
        const sc = Math.max((R * 2) / thumb.naturalWidth, (R * 2) / thumb.naturalHeight);
        const tw = thumb.naturalWidth * sc, th = thumb.naturalHeight * sc;
        c.drawImage(thumb, x - tw / 2, y - th / 2, tw, th);
        c.fillStyle = active ? 'rgba(18,14,8,.38)' : 'rgba(10,14,15,.46)';
        c.fillRect(x - R, y - R, R * 2, R * 2);
        c.restore();
      } else {
        const metal = c.createLinearGradient(x-R,y-R,x+R,y+R);
        metal.addColorStop(0,active ? '#c8a96f' : '#68776a');
        metal.addColorStop(.33,active ? '#66543b' : '#34443c');
        metal.addColorStop(1,'#152325');
        cDot(c,x,y,R,metal);
      }
      cRing(c,x,y,R,active ? '#e0bf7e' : bronze,active ? 2 : 1.2);
      cRing(c,x,y,R-3,hexA('#cebd94',.45),.75);
      cText(c,pal,e.code,x,y,{size:R>=19 ? 14 : 12,bold:true,color:'#ffedc9'});
      cText(c,pal,active ? '当世' : d.eras[i].list.length+'处',x,y+R+9,{size:10,color:active ? pal.gold : pal.ink2});
      atlas.eraHits.push({era:i,sx:x,sy:y,r:R+8});
    });
  }
  function isAncientStar(n) {
    return !!PLANET_TILES[n.id] || !!PLANET_SOLO_ART[n.id] || /古星|葬帝星|生命星球|母星|祖星|地球|荧惑/.test(n.name);
  }
  // 区域舆图里的小画是地标图例；航线与可点位置仍取节点的原坐标。
  function landmarkTile(n) {
    const name = n.name;
    if (n.forbid) return 5;
    if (/圣地|洞天|祖庭|世家|姬家|姜家|宗门|太玄门|天庭|奇士府|寺|石庐/.test(name)) return 1;
    if (/城|石坊|村|关|皇都|坊市/.test(name)) return 2;
    if (/祭坛|阵台|古阵|祖阵|石阵/.test(name)) return 4;
    if (/海|湖|池|河|泉|洲|水域/.test(name)) return 3;
    if (/山|峰|岭|矿|冰川|崖|谷|荒原|赤地|林地/.test(name)) return 0;
    return -1;
  }
  function drawWorldIcon(c, pal, n, x, y, r) {
    c.save();
    c.translate(x,y);
    if (n.lv === 1 && isAncientStar(n)) {
      const tile = PLANET_TILES[n.id], sheet = tile && atlasImage('atlas-planets');
      const soloStem = PLANET_SOLO_ART[n.id];
      const solo = soloStem ? atlasImage(soloStem) : null;
      c.save();
      c.beginPath(); c.arc(0,0,r,0,Math.PI*2); c.clip();
      if (solo) {
        c.drawImage(solo, -r, -r, r * 2, r * 2);
      } else if (sheet) {
        const sw = sheet.naturalWidth/2, sh = sheet.naturalHeight/2;
        c.drawImage(sheet, sw*(tile[0]+.1), sh*(tile[1]+.1), sw*.8, sh*.8, -r,-r,r*2,r*2);
      } else {
        const rnd = rngOf(n.id), rust = /火|阳|赤/.test(n.name);
        const globe = c.createRadialGradient(-r*.42,-r*.5,0,0,0,r*1.13);
        globe.addColorStop(0,rust ? '#e0b07a' : '#a6beb4'); globe.addColorStop(.6,rust ? '#935e46' : '#527777'); globe.addColorStop(1,'#14232c');
        cDot(c,0,0,r,globe);
        for (let j=0;j<4;j++) {
          cBlob(c,(rnd()-.5)*r*1.6,(rnd()-.5)*r*1.6,r*(.2+rnd()*.48),rnd,.5,8);
          c.fillStyle = hexA(rust ? '#553b30' : '#244643',.46); c.fill();
        }
      }
      c.restore();
      cRing(c, 0, 0, r, hexA(pal.gold, 0.52), 1.05);
    } else {
      const name = n.name;
      const route = /古路|星路|星域|长河|古道/.test(name);
      const mountain = /山|原|峰|岭|荒|矿|冰川|五域|大域|中州|南域|北域|西漠/.test(name);
      const water = /海|河|渊|湖|池/.test(name);
      c.fillStyle=hexA(pal.bg,.92); c.strokeStyle=n.forbid ? pal.forbid : pal.sec; c.lineWidth=1.15;
      if (route) {
        c.beginPath(); c.moveTo(-r,r*.5); c.quadraticCurveTo(0,-r,r*.95,-r*.25); c.stroke();
        for (const [px,py] of [[-.9,.38],[-.12,-.26],[.86,-.32]]) cDot(c,px*r,py*r,Math.max(1.6,r*.18),pal.gold);
      } else if (mountain) {
        c.beginPath();c.moveTo(-r,r*.55);c.lineTo(-r*.3,-r*.48);c.lineTo(0,-r*.1);c.lineTo(r*.34,-r*.8);c.lineTo(r,r*.55);c.closePath();c.fill();c.stroke();
        c.beginPath();c.moveTo(r*.34,-r*.65);c.lineTo(r*.19,r*.14);c.lineTo(r*.45,r*.34);c.stroke();
      } else if (water) {
        for (const shift of [-.3,.3]) {c.beginPath();c.moveTo(-r,shift*r);c.quadraticCurveTo(-r*.5,shift*r-r*.5,0,shift*r);c.quadraticCurveTo(r*.5,shift*r+r*.5,r,shift*r);c.stroke();}
      } else {
        cOct(c,0,0,r);c.fill();c.stroke(); c.beginPath();c.moveTo(-r*.5,r*.35);c.lineTo(-r*.5,-r*.2);c.lineTo(0,-r*.45);c.lineTo(r*.5,-r*.2);c.lineTo(r*.5,r*.35);c.stroke();
      }
    }
    c.restore();
  }
  function drawWorld(c, pal, cw, ch) {
    const d = atlasData(), e = d.eras[atlas.viewEra], cam = atlas.cam, k = cam.k, z = atlasZoom();
    const X = (x) => (x - cam.x) * k + cw / 2, Y = (y) => (y - cam.y) * k + ch / 2;
    const cur = atlasCurrentIdx(), steles = atlasSteles();
    const painted = atlas.viewEra !== 6;
    const shortChronicle = painted && e.list.length <= 8;
    const vis = (n) => shortChronicle || n.lv <= 1 || (n.lv === 2 && z >= 1.25) || (n.lv === 3 && z >= 1.9);
    // 公转轨道
    for (const i of e.list) {
      const n = d.nodes[i];
      if (n.lv !== 1) continue;
      const r = Math.hypot(n.x - e.cx, n.y - e.cy) * k;
      if (!painted && r >= 8 && r < 5000 && isAncientStar(n) && z < 1.8) cRing(c, X(e.cx), Y(e.cy), r, hexA(pal.ink2, .20), .7);
    }
    // 航线：辖区连线细实线；跨星 / 跨界航道暗金虚线，单向带箭头
    for (const r of d.routes) {
      const a = d.nodes[r.from], b = d.nodes[r.to];
      if (a.era !== atlas.viewEra || !vis(a) || !vis(b)) continue;
      const hier = r.note === '层级辖区连通';
      if (!r.oneWay && r.from > r.to) continue;
      if (hier && (z < 1.25 || a.lv === 0 || b.lv === 0)) continue;
      const ax = X(a.x), ay = Y(a.y), bx = X(b.x), by = Y(b.y);
      c.beginPath(); c.moveTo(ax, ay); c.lineTo(bx, by);
      if (painted) { c.setLineDash([]); c.lineWidth = hier ? 2 : 3.3; c.strokeStyle = 'rgba(35,29,20,.72)'; c.stroke(); }
      c.setLineDash(hier ? [] : [6, 4]);
      c.strokeStyle = painted ? (hier ? '#c7b89c' : '#ffe0a2') : (hier ? hexA(pal.line, .72) : hexA(pal.gold, .58));
      c.lineWidth = hier ? .7 : 1;
      c.stroke(); c.setLineDash([]);
      if (!hier && r.oneWay) {
        const ang = Math.atan2(by - ay, bx - ax), mx = (ax + bx) / 2, my = (ay + by) / 2;
        c.beginPath(); c.moveTo(mx + Math.cos(ang) * 6, my + Math.sin(ang) * 6);
        c.lineTo(mx + Math.cos(ang + 2.5) * 6, my + Math.sin(ang + 2.5) * 6); c.lineTo(mx + Math.cos(ang - 2.5) * 6, my + Math.sin(ang - 2.5) * 6);
        c.closePath(); c.fillStyle = pal.gold; c.fill();
      }
    }
    // 此身 → 锁定节点 的航程高亮
    const legs = cur >= 0 && atlas.lock >= 0 && cur !== atlas.lock ? atlasPath(cur, atlas.lock) : null;
    if (legs) for (const r of legs) {
      const a = d.nodes[r.from], b = d.nodes[r.to];
      if (a.era !== atlas.viewEra) continue;
      c.beginPath(); c.moveTo(X(a.x), Y(a.y)); c.lineTo(X(b.x), Y(b.y));
      c.strokeStyle = hexA(pal.sec, 0.95); c.lineWidth = 2.4; c.stroke();
    }
    // 节点
    for (const i of e.list) {
      const n = d.nodes[i];
      if (!vis(n)) continue;
      const sx = X(n.x), sy = Y(n.y);
      if (sx < -40 || sx > cw + 40 || sy < -40 || sy > ch + 40) continue;
      let r = n.lv === 1 ? clamp((cw < 450 ? 11.1 : 13) + z,12,16) : n.lv === 2 ? 8 : 5;
      const tile = n.lv >= 2 && z >= 1.8 && !atlasFogged(n, state.stat) ? landmarkTile(n) : -1;
      const symbols = tile < 0 ? null : atlasImage('atlas-landmarks');
      if (painted && z < 1.8) {
        r = n.lv === 0 ? 3 : 5;
        cDot(c,sx,sy,r+1.6,'#f3dec0');
        cDot(c,sx,sy,r,atlas.viewEra === 8 ? '#27615b' : '#863e2c');
      } else if (n.lv === 0) cRing(c,sx,sy,19,hexA(pal.gold,.48),1,[2,5]);
      else if (symbols) {
        let room = cw < 450 ? 18 : 23;
        for (const j of e.list) {
          if (i === j || !vis(d.nodes[j])) continue;
          const other = d.nodes[j];
          room = Math.min(room, .43 * k * Math.hypot(n.x-other.x, n.y-other.y));
        }
        r = clamp(room, 6, i === atlas.lock ? 24 : (n.lv === 2 ? 22 : 17));
        const cell = symbols.naturalWidth / 3;
        c.drawImage(symbols, (tile % 3) * cell, Math.floor(tile / 3) * cell, cell, cell, sx-r, sy-r, r*2, r*2);
      }
      else drawWorldIcon(c,pal,n,sx,sy,r);
      if (n.forbid) { cRing(c, sx, sy, 7.5, pal.forbid, 1.5); cRing(c, sx, sy, 11.5, hexA(pal.forbid, 0.5), 1, [3, 3]); }
      if (steles.has(i)) {
        const bx = sx + 6, by = sy - 17;
        c.beginPath(); c.moveTo(bx, by + 11); c.lineTo(bx, by + 3.5); c.arc(bx + 3.5, by + 3.5, 3.5, Math.PI, 0); c.lineTo(bx + 7, by + 11); c.closePath();
        c.fillStyle = pal.gold; c.fill(); c.strokeStyle = hexA(pal.bg, 0.9); c.lineWidth = 1; c.stroke();
      }
      if (i === cur) {
        cRing(c, sx, sy, 14, pal.gold, 1.6);
        c.beginPath(); c.moveTo(sx, sy - 19); c.lineTo(sx, sy - 14); c.moveTo(sx, sy + 14); c.lineTo(sx, sy + 19); c.moveTo(sx - 19, sy); c.lineTo(sx - 14, sy); c.moveTo(sx + 14, sy); c.lineTo(sx + 19, sy);
        c.strokeStyle = pal.gold; c.lineWidth = 1.6; c.stroke();
      }
      atlas.shown.push({ i, sx, sy, lv: n.lv, radius: n.lv === 0 ? 4 : r });
    }
    // 标注（按优先级避让）
    const want = [];
    for (const sh of atlas.shown) {
      const n = d.nodes[sh.i];
      let pr = 0;
      if (sh.i === atlas.lock) pr = 6; else if (sh.i === cur) pr = 5; else if (n.lv === 1) pr = 4; else if (n.lv === 0) pr = z < 1.25 ? 0 : 1;
      else if (n.lv === 2 && z >= 1.45) pr = 3; else if (n.lv === 3 && z >= 2.9) pr = n.forbid ? 2.5 : 2;
      if (shortChronicle && !pr) pr = 2;
      if (pr) want.push({ sh, n, pr });
    }
    want.sort((p, q) => q.pr - p.pr);
    const boxes = atlas.shown.map((s) => {
      const radius = s.i === atlas.lock || s.i === atlas.hover ? 34 : (s.i === cur ? 20 : s.radius);
      return [s.sx-radius,s.sy-radius,s.sx+radius,s.sy+radius];
    });
    for (const w of want) {
      const displayName = atlasFogged(w.n,state.stat) ? '灰雾边界' : (VOLUME_LABELS[w.n.id] || cut(stripParen(w.n.name), z >= 4 ? 16 : 10));
      const text = (w.sh.i === cur ? '此身 · ' : '') + displayName;
      const size = w.n.lv <= 1 ? 12 : 11;
      c.font = (w.n.lv <= 1 ? 'bold ' : '') + size + 'px ' + pal.font;
      const tw = c.measureText(text).width;
      const active = w.sh.i === atlas.lock || w.sh.i === atlas.hover || w.sh.i === cur;
      const off = active ? 40 : w.sh.radius + 5;
      const cands = [[w.sh.sx + off, w.sh.sy, 'left'], [w.sh.sx - off, w.sh.sy, 'right'], [w.sh.sx, w.sh.sy + off + 6, 'center'], [w.sh.sx, w.sh.sy - off - 6, 'center']];
      if (active) {
        for (const dx of [1,-1]) for (const dy of [-1,1]) cands.push([w.sh.sx + dx*off, w.sh.sy + dy*(off+4), dx>0 ? 'left' : 'right']);
        const dockX = w.sh.sx < cw/2 ? cw-10 : 10;
        cands.push([dockX,clamp(w.sh.sy,16,ch-16),dockX< cw/2 ? 'left' : 'right']);
      }
      for (let ci = 0; ci < cands.length; ci++) {
        const lx = cands[ci][0], ly = cands[ci][1], al = cands[ci][2];
        const x0 = al === 'left' ? lx : (al === 'right' ? lx - tw : lx - tw / 2);
        const b = [x0 - 2, ly - size / 2 - 2, x0 + tw + 2, ly + size / 2 + 2];
        const clash = boxes.some((o) => b[0] < o[2] && b[2] > o[0] && b[1] < o[3] && b[3] > o[1]);
        if ((clash && !(active && ci === cands.length-1)) || b[0] < 3 || b[1] < 3 || b[2] > cw-3 || b[3] > ch-3) continue;
        boxes.push(b);
        w.sh.labelBox = b;
        if (active) {
          const endX = clamp(w.sh.sx,b[0],b[2]), endY = clamp(w.sh.sy,b[1],b[3]);
          const angle = Math.atan2(endY-w.sh.sy,endX-w.sh.sx);
          c.beginPath(); c.moveTo(w.sh.sx + 31*Math.cos(angle),w.sh.sy + 31*Math.sin(angle)); c.lineTo(endX,endY);
          c.strokeStyle = hexA(pal.gold,.77); c.lineWidth = 1; c.stroke();
          c.fillStyle=hexA(pal.bg,.9); c.fillRect(b[0]-2,b[1]-1,b[2]-b[0]+4,b[3]-b[1]+2);
        }
        if (painted) {
          c.fillStyle = active ? '#f4d7a8' : 'rgba(250,239,213,.94)';
          c.fillRect(b[0]-2,b[1]-1,b[2]-b[0]+4,b[3]-b[1]+2);
          c.fillStyle = atlas.viewEra === 8 ? '#28635c' : '#8e4835'; c.fillRect(b[0]-2,b[1]-1,2,b[3]-b[1]+2);
          cText(c, {...pal,bg:'#f1e1c7'}, text, lx, ly, {align:al, size, bold:w.n.lv<=1, color:'#302c23'});
        } else cText(c, pal, text, lx, ly, { align: al, size, bold: w.n.lv <= 1, color: w.sh.i === atlas.lock ? pal.gold : (w.n.forbid ? pal.forbid : (w.n.lv === 2 ? pal.sec : (w.n.lv === 3 ? pal.ink2 : pal.ink))) });
        break;
      }
    }
  }
  // —— L3 阵图：原著定式四处 ——
  function planHuanggu(c, pal, cx, cy, R, n, rnd) {
    cRing(c, cx, cy, R, pal.forbid, 1.3, [6, 5]);
    cRing(c, cx, cy, R * 0.88, hexA(pal.ink2, 0.7), 1, [1, 5]);
    for (let i = 0; i < 9; i++) {
      const a = -Math.PI / 2 + (i * Math.PI * 2) / 9;
      const mx = cx + Math.cos(a) * R * 0.6, my = cy + Math.sin(a) * R * 0.6;
      c.setLineDash([]); c.strokeStyle = hexA(pal.ink, 0.75); c.lineWidth = 1;
      for (let j = 0; j < 3; j++) { cBlob(c, mx, my, R * (0.15 - j * 0.045), rnd, 0.14, 10); c.stroke(); }
      cDot(c, mx, my, 2.2, pal.sec);
      cText(c, pal, '圣山' + '一二三四五六七八九'.charAt(i), mx, my + R * 0.2, { size: 10, color: pal.ink2 });
    }
    const g = c.createRadialGradient(cx, cy, 0, cx, cy, R * 0.33);
    g.addColorStop(0, '#000000'); g.addColorStop(0.72, 'rgba(0,0,0,' + (pal.dark ? 0.92 : 0.78) + ')'); g.addColorStop(1, 'rgba(0,0,0,0)');
    cBlob(c, cx, cy, R * 0.31, rnd, 0.12, 16); c.fillStyle = g; c.fill(); c.strokeStyle = pal.forbid; c.lineWidth = 1.2; c.stroke();
    c.font = 'bold 12px ' + pal.font; c.textAlign = 'center'; c.textBaseline = 'middle'; c.fillStyle = '#EDE8DC';
    c.fillText('深渊', cx, cy - 6);
    c.font = '10px ' + pal.font; c.fillText('禁区之主沉眠 · 不可窥', cx, cy + 9);
    cSeal(c, pal, '棺', cx + R * 0.2, cy - R * 0.8);
    cText(c, pal, '九龙拉棺坠落处', cx + R * 0.2 + 12, cy - R * 0.8, { size: 10, align: 'left', color: pal.gold });
    cText(c, pal, '禁空 · 削寿域', cx, cy + R - 10, { size: 10, color: pal.forbid });
    cText(c, pal, '荒奴徘徊带', cx - R * 0.62, cy - R * 0.72, { size: 10, color: pal.ink2 });
    cText(c, pal, '九圣山拱卫深渊 · 山巅各有神泉与圣果', cx, cy - R - 12, { size: 11, bold: true });
  }
  function planAltar(c, pal, cx, cy, R, n) {
    c.setLineDash([]); c.strokeStyle = hexA(pal.ink2, 0.8); c.lineWidth = 1;
    [1, 0.88, 0.76].forEach((j) => c.strokeRect(cx - R * j, cy - R * j, 2 * R * j, 2 * R * j));
    cOct(c, cx, cy, R * 0.68); c.strokeStyle = pal.gold; c.lineWidth = 1.8; c.stroke();
    cOct(c, cx, cy, R * 0.5); c.strokeStyle = hexA(pal.ink, 0.7); c.lineWidth = 1; c.stroke();
    GUA.forEach((bits, k) => {
      const a = -Math.PI / 2 + (k * Math.PI) / 4;
      c.save(); c.translate(cx + Math.cos(a) * R * 0.59, cy + Math.sin(a) * R * 0.59); c.rotate(a + Math.PI / 2);
      c.strokeStyle = pal.ink; c.lineWidth = Math.max(1.6, R * 0.014);
      const w = R * 0.07, gap = R * 0.034;
      bits.forEach((b, j) => {
        const y = (1 - j) * gap;
        c.beginPath();
        if (b) { c.moveTo(-w, y); c.lineTo(w, y); } else { c.moveTo(-w, y); c.lineTo(-w * 0.22, y); c.moveTo(w * 0.22, y); c.lineTo(w, y); }
        c.stroke();
      });
      c.restore();
    });
    FIVE_COLORS.forEach((col, k) => {
      const a0 = -Math.PI / 2 + (k * Math.PI * 2) / 5 + 0.1;
      c.beginPath(); c.arc(cx, cy, R * 0.4, a0, a0 + (Math.PI * 2) / 5 - 0.2);
      c.strokeStyle = col; c.lineWidth = Math.max(4, R * 0.05); c.stroke();
      c.beginPath(); c.arc(cx, cy, R * 0.4 + Math.max(2.4, R * 0.028), a0, a0 + (Math.PI * 2) / 5 - 0.2); c.strokeStyle = hexA(pal.ink2, 0.6); c.lineWidth = 0.6; c.stroke();
    });
    c.strokeStyle = hexA(pal.gold, 0.55); c.lineWidth = 0.8;
    for (let k = 0; k < 8; k++) { const a = (k * Math.PI) / 4; c.beginPath(); c.moveTo(cx + Math.cos(a) * R * 0.12, cy + Math.sin(a) * R * 0.12); c.lineTo(cx + Math.cos(a) * R * 0.34, cy + Math.sin(a) * R * 0.34); c.stroke(); }
    c.strokeStyle = pal.gold; c.lineWidth = 1.4; c.strokeRect(cx - R * 0.06, cy - R * 0.035, R * 0.12, R * 0.07);
    for (let i = 0; i < 9; i++) { const a = Math.PI + (i - 4) * 0.13; c.beginPath(); c.moveTo(cx - R * 0.06, cy); c.lineTo(cx - R * 0.06 + Math.cos(a) * R * 0.2, cy + Math.sin(a) * R * 0.2); c.strokeStyle = hexA(pal.gold, 0.8); c.lineWidth = 0.9; c.stroke(); }
    cText(c, pal, n.id === 'SP-ZT-YINGHUO' ? '荧惑 · 大雷音寺地下五色祭坛' : '泰山玉皇顶 · 五色祭坛', cx, cy - R - 12, { size: 11, bold: true });
    cText(c, pal, '八卦古坛 · 星空坐标刻图', cx, cy + R * 0.82, { size: 10, color: pal.gold });
    cText(c, pal, n.id === 'SP-ZT-YINGHUO' ? '祭坛外沿' : '封禅台三重阶', cx - R * 0.72, cy + R * 0.94, { size: 10, color: pal.ink2 });
    cText(c, pal, '九龙拉棺位', cx, cy + R * 0.09, { size: 10, color: pal.gold });
  }
  function planZhuofeng(c, pal, cx, cy, R, n, rnd) {
    const px = cx - R * 0.12, py = cy + R * 0.06;
    for (let i = 0; i < 24; i++) {
      const a = (i / 24) * Math.PI * 2 + rnd() * 0.12, rr = R * (0.97 + rnd() * 0.06);
      const x = cx + Math.cos(a) * rr, y = cy + Math.sin(a) * rr;
      c.beginPath(); c.moveTo(x - 5, y + 4); c.lineTo(x, y - 5); c.lineTo(x + 5, y + 4); c.strokeStyle = hexA(pal.ink2, 0.6); c.lineWidth = 1; c.stroke();
    }
    c.strokeStyle = hexA(pal.ink, 0.8); c.lineWidth = 1;
    for (let j = 0; j < 6; j++) { cBlob(c, px + j * R * 0.012, py - j * R * 0.02, R * (0.66 - j * 0.105), rnd, 0.1, 14); c.stroke(); }
    c.strokeStyle = pal.gold; c.lineWidth = Math.max(3, R * 0.035);
    c.beginPath(); c.arc(px, py, R * 0.38, Math.PI * 0.18, Math.PI * 0.82); c.stroke();
    cText(c, pal, '弓台', px, py + R * 0.38 + 13, { size: 10, color: pal.gold });
    const tx = px + R * 0.27, ty = py - R * 0.2;
    c.strokeStyle = pal.pri; c.lineWidth = 1.6;
    c.beginPath(); c.moveTo(tx, ty + 9); c.lineTo(tx, ty - 7); c.stroke();
    for (let i = 0; i < 3; i++) { c.beginPath(); c.moveTo(tx - 8 + i * 1.5, ty + 2 - i * 5); c.lineTo(tx, ty - 3 - i * 5); c.lineTo(tx + 8 - i * 1.5, ty + 2 - i * 5); c.stroke(); }
    cText(c, pal, '古松', tx + 12, ty, { size: 10, align: 'left', color: pal.pri });
    const hx = px - R * 0.36, hy = py - R * 0.36;
    c.strokeStyle = hexA(pal.ink2, 0.95); c.lineWidth = 1.3;
    c.beginPath(); c.moveTo(hx + R * 0.13, hy); c.lineTo(hx, hy); c.lineTo(hx, hy + R * 0.12); c.lineTo(hx + R * 0.18, hy + R * 0.12); c.lineTo(hx + R * 0.18, hy + R * 0.05); c.stroke();
    cText(c, pal, '残破古殿', hx + R * 0.09, hy - 9, { size: 10, color: pal.ink2 });
    cSeal(c, pal, '皆', px + R * 0.04, py - R * 0.08);
    cText(c, pal, '皆字秘传承', px + R * 0.04, py - R * 0.08 + 17, { size: 10, color: pal.gold });
    c.strokeStyle = hexA(pal.ink, 0.7); c.lineWidth = 1;
    for (let j = 0; j < 3; j++) { cBlob(c, cx + R * 0.68, cy - R * 0.56, R * (0.2 - j * 0.06), rnd, 0.12, 10); c.stroke(); }
    cText(c, pal, '星峰', cx + R * 0.68, cy - R * 0.56 + R * 0.26, { size: 10, color: pal.ink2 });
    cText(c, pal, '太玄百单八峰 · 拙峰孤立', cx, cy - R - 14, { size: 11, bold: true });
  }
  function planZishan(c, pal, cx, cy, R, n, rnd) {
    c.setLineDash([]); c.lineWidth = 1.5; c.strokeStyle = hexA(pal.purple, 0.75);
    for (let i = 0; i < 9; i++) {
      const a = (i * Math.PI * 2) / 9 + 0.3;
      c.beginPath(); c.moveTo(cx + Math.cos(a) * R, cy + Math.sin(a) * R);
      c.quadraticCurveTo(cx + Math.cos(a + 0.7) * R * 0.62, cy + Math.sin(a + 0.7) * R * 0.62, cx + Math.cos(a + 1.1) * R * 0.2, cy + Math.sin(a + 1.1) * R * 0.2);
      c.stroke();
    }
    c.strokeStyle = pal.purple; c.lineWidth = 1.1;
    for (let j = 0; j < 4; j++) { cBlob(c, cx, cy, R * (0.56 - j * 0.12), rnd, 0.12, 14); c.stroke(); }
    c.strokeStyle = hexA(pal.gold, 0.6); c.lineWidth = 0.9;
    for (let i = 0; i < 7; i++) {
      let a = rnd() * Math.PI * 2, rr = R * (0.1 + rnd() * 0.12), x = cx + Math.cos(a) * rr, y = cy + Math.sin(a) * rr;
      c.beginPath(); c.moveTo(x, y);
      for (let seg = 0; seg < 3; seg++) { a += (rnd() - 0.5) * 1.2; rr = R * 0.11; x += Math.cos(a) * rr; y += Math.sin(a) * rr; c.lineTo(x, y); }
      c.stroke();
    }
    for (let i = 0; i < 5; i++) { const a = rnd() * Math.PI * 2, rr = R * (0.26 + rnd() * 0.24); cDot(c, cx + Math.cos(a) * rr, cy + Math.sin(a) * rr, 2.6, pal.forbid); }
    c.strokeStyle = pal.gold; c.lineWidth = 1.8;
    c.beginPath(); c.arc(cx, cy, R * 0.07, Math.PI, 0); c.lineTo(cx + R * 0.09, cy + R * 0.07); c.lineTo(cx - R * 0.09, cy + R * 0.07); c.closePath(); c.stroke();
    cText(c, pal, '无始钟', cx, cy + R * 0.07 + 12, { size: 10, color: pal.gold });
    if (n.era === 6) {
      cSeal(c, pal, '源', cx - R * 0.32, cy + R * 0.14); cText(c, pal, '《源天书》银书', cx - R * 0.32, cy + R * 0.14 + 17, { size: 10, color: pal.gold });
      cSeal(c, pal, '王', cx + R * 0.28, cy - R * 0.22); cText(c, pal, '神王困地', cx + R * 0.28, cy - R * 0.22 + 17, { size: 10, color: pal.gold });
    } else {
      cSeal(c, pal, '台', cx - R * 0.3, cy - R * 0.18); cText(c, pal, '无始道台', cx - R * 0.3, cy - R * 0.18 + 17, { size: 10, color: pal.gold });
    }
    cText(c, pal, '太古生物巢（红点）', cx + R * 0.56, cy + R * 0.66, { size: 10, color: pal.forbid });
    cText(c, pal, '九龙拱珠 · 古皇山源脉', cx, cy - R - 12, { size: 11, bold: true });
  }
  // —— L3 阵图：其余地点由 rngOf(spaceId) 实时生成 ——
  function planRegion(c, pal, cx, cy, R, n, rnd) {
    const d = atlasData();
    const kids = n.kids.map((i) => d.nodes[i]);
    const xs = kids.map((k) => k.x).concat([n.x]), ys = kids.map((k) => k.y).concat([n.y]);
    const mx = (Math.min.apply(null, xs) + Math.max.apply(null, xs)) / 2, my = (Math.min.apply(null, ys) + Math.max.apply(null, ys)) / 2;
    const span = Math.max(Math.max.apply(null, xs) - Math.min.apply(null, xs), (Math.max.apply(null, ys) - Math.min.apply(null, ys)) * 1.25, 10);
    const sc = (R * 1.45) / span;
    cBlob(c, cx, cy, R * 0.98, rnd, 0.14, 18); c.fillStyle = hexA(pal.pri, 0.08); c.fill(); c.strokeStyle = hexA(pal.ink2, 0.75); c.lineWidth = 1.2; c.stroke();
    c.strokeStyle = hexA(pal.pri, 0.55); c.lineWidth = 1;
    for (let i = 0; i < 3; i++) { const a = rnd() * Math.PI * 2; c.beginPath(); c.moveTo(cx + Math.cos(a) * R * 0.9, cy + Math.sin(a) * R * 0.9); c.quadraticCurveTo(cx + (rnd() - 0.5) * R * 0.6, cy + (rnd() - 0.5) * R * 0.6, cx + Math.cos(a + 2 + rnd()) * R * 0.85, cy + Math.sin(a + 2 + rnd()) * R * 0.85); c.stroke(); }
    c.strokeStyle = hexA(pal.ink2, 0.5);
    for (let i = 0; i < 9; i++) { const x = cx + (rnd() - 0.5) * R * 1.5, y = cy + (rnd() - 0.5) * R * 1.5; c.beginPath(); c.moveTo(x - 6, y + 4); c.lineTo(x, y - 5); c.lineTo(x + 6, y + 4); c.stroke(); }
    const boxes = [];
    kids.forEach((k) => {
      const x = cx + (k.x - mx) * sc, y = cy + (k.y - my) * sc;
      if (k.lv <= 2) { c.strokeStyle = pal.sec; c.lineWidth = 1.4; c.strokeRect(x - 5, y - 5, 10, 10); } else cDot(c, x, y, 3.2, k.forbid ? pal.forbid : pal.ink);
      if (k.forbid) cRing(c, x, y, 8, pal.forbid, 1.4);
      const text = cut(stripParen(k.name), 9);
      const b = [x - text.length * 6, y + 7, x + text.length * 6, y + 21];
      if (boxes.some((o) => b[0] < o[2] && b[2] > o[0] && b[1] < o[3] && b[3] > o[1])) return;
      boxes.push(b);
      cText(c, pal, text, x, y + 14, { size: 10, color: k.forbid ? pal.forbid : pal.ink });
    });
    cText(c, pal, '山川辖境 · 下辖 ' + kids.length + ' 处', cx, cy - R - 12, { size: 11, bold: true });
  }
  function planStar(c, pal, cx, cy, R, n, rnd) {
    const r = R * 0.72;
    const g = c.createRadialGradient(cx - r * 0.3, cy - r * 0.3, r * 0.1, cx, cy, r);
    g.addColorStop(0, hexA(pal.pri, 0.55)); g.addColorStop(1, hexA(pal.bg2, 0.95));
    cDot(c, cx, cy, r, g); cRing(c, cx, cy, r, hexA(pal.ink, 0.8), 1.2);
    c.save(); c.beginPath(); c.arc(cx, cy, r, 0, Math.PI * 2); c.clip();
    for (let i = 0; i < 4; i++) { cBlob(c, cx + (rnd() - 0.5) * r * 1.2, cy + (rnd() - 0.5) * r * 1.2, r * (0.18 + rnd() * 0.2), rnd, 0.3, 10); c.fillStyle = hexA(pal.sec, 0.22); c.fill(); c.strokeStyle = hexA(pal.sec, 0.6); c.lineWidth = 0.8; c.stroke(); }
    c.strokeStyle = hexA(pal.ink2, 0.4); c.lineWidth = 0.7;
    [-0.5, 0, 0.5].forEach((t) => { c.beginPath(); c.ellipse(cx, cy + t * r, r * Math.sqrt(1 - t * t), r * 0.16, 0, 0, Math.PI * 2); c.stroke(); });
    c.restore();
    c.strokeStyle = hexA(pal.gold, 0.6); c.lineWidth = 0.9;
    for (let i = 0; i < 5; i++) { const a = rnd() * Math.PI * 2, b = a + 1.6 + rnd() * 1.6; c.beginPath(); c.moveTo(cx + Math.cos(a) * r, cy + Math.sin(a) * r); c.quadraticCurveTo(cx, cy, cx + Math.cos(b) * r, cy + Math.sin(b) * r); c.stroke(); }
    c.beginPath(); c.ellipse(cx, cy, R * 0.98, R * 0.3, -0.3, 0, Math.PI * 2); c.setLineDash([3, 6]); c.strokeStyle = hexA(pal.ink2, 0.5); c.lineWidth = 1; c.stroke(); c.setLineDash([]);
    cDot(c, cx + Math.cos(-0.3) * R * 0.98, cy + Math.sin(-0.3) * R * 0.98, 4, pal.ink2);
    cText(c, pal, '古星本源 · 龙脉走向', cx, cy - R - 12, { size: 11, bold: true });
  }
  function drawCourtRoof(c, pal, x, y, w, h, vertical) {
    if (Math.min(w,h) < 2.2) return;
    c.save();
    c.translate(x+w/2,y+h/2);
    if (vertical) { c.rotate(Math.PI/2); [w,h] = [h,w]; }
    const a=w/2, b=h/2, ridge=Math.max(0,a-b*.85);
    c.fillStyle=hexA('#080d10',pal.dark ? .76 : .27);
    c.fillRect(-a+1,-b+1.6,w,h);
    c.fillStyle=pal.dark ? '#273d3c' : '#697b70';
    c.fillRect(-a,-b,w,h);
    c.beginPath();c.moveTo(-a,-b);c.lineTo(a,-b);c.lineTo(ridge,0);c.lineTo(-ridge,0);c.closePath();
    c.fillStyle=pal.dark ? '#738078' : '#98a99a';c.fill();
    c.lineWidth=.65;c.strokeStyle=pal.dark ? '#bcc1a4' : '#475b4f';
    c.beginPath();c.moveTo(-a,-b);c.lineTo(-ridge,0);c.lineTo(ridge,0);c.lineTo(a,-b);
    c.moveTo(-a,b);c.lineTo(-ridge,0);c.moveTo(ridge,0);c.lineTo(a,b);c.stroke();
    c.strokeStyle=hexA(pal.dark ? '#d1cba8' : '#283d35',.34);c.lineWidth=.55;
    c.beginPath();for(let j=-ridge+2;j<ridge;j+=3.8){c.moveTo(j,-b+.5);c.lineTo(j,-.7);c.moveTo(j+.5,.7);c.lineTo(j+.5,b-.3);}c.stroke();
    c.restore();
  }
  function planCity(c, pal, cx, cy, R, n, rnd) {
    const w = R * (1.5 + rnd() * 0.3), hgt = R * (1.22 + rnd() * 0.26);
    const x0 = cx - w / 2, y0 = cy - hgt / 2;
    c.setLineDash([]); c.strokeStyle = hexA(pal.ink2, 0.55); c.lineWidth = 1; c.strokeRect(x0 - 6, y0 - 6, w + 12, hgt + 12);
    c.strokeStyle = hexA(pal.ink, 0.88); c.lineWidth = 2.6; c.strokeRect(x0, y0, w, hgt);
    c.fillStyle = pal.bg; c.strokeStyle = pal.gold; c.lineWidth = 1.4;
    [[cx, y0], [cx, y0 + hgt], [x0, cy], [x0 + w, cy]].forEach((p) => { c.fillRect(p[0] - 7, p[1] - 4, 14, 8); c.strokeRect(p[0] - 7, p[1] - 4, 14, 8); });
    const blocks = [];
    (function split(x, y, bw, bh, depth) {
      if (depth <= 0 || (bw < R * 0.3 && bh < R * 0.3)) { blocks.push([x, y, bw, bh]); return; }
      const vert = bw > bh ? rnd() < 0.82 : rnd() < 0.18;
      const t = 0.36 + rnd() * 0.28;
      if (vert) { split(x, y, bw * t, bh, depth - 1); split(x + bw * t, y, bw * (1 - t), bh, depth - 1); } else { split(x, y, bw, bh * t, depth - 1); split(x, y + bh * t, bw, bh * (1 - t), depth - 1); }
    })(x0 + 8, y0 + 8, w - 16, hgt - 16, 4);
    let eye = blocks[0], ed = 1e9;
    blocks.forEach((b) => {
      const g = 3.5;
      c.strokeStyle = hexA(pal.ink2, 0.78); c.lineWidth = 1; c.strokeRect(b[0] + g, b[1] + g, b[2] - 2 * g, b[3] - 2 * g);
      if (rnd() < 0.3) { c.fillStyle = hexA(pal.sec, 0.16); c.fillRect(b[0] + g, b[1] + g, b[2] - 2 * g, b[3] - 2 * g); }
      const dd = Math.hypot(b[0] + b[2] / 2 - cx, b[1] + b[3] / 2 - cy);
      if (dd < ed) { ed = dd; eye = b; }
    });
    const ex = eye[0] + eye[2] / 2, ey = eye[1] + eye[3] / 2;
    for (const block of blocks) {
      if (block === eye) continue;
      const [bx,by,bw,bh] = block, inset = 5;
      const x=bx+inset, y=by+inset, w=bw-inset*2, h=bh-inset*2;
      if (Math.min(w,h)<4) continue;
      if (Math.min(w,h)<15) {
        drawCourtRoof(c,pal,x,y,w,h,h>w);
        continue;
      }
      // 每个街坊内留出正院。屋群只占坊界内部，既有的城门、巷道和阵眼仍在原位。
      const wing = Math.max(3,Math.min(w*.21,h*.20,9.5));
      drawCourtRoof(c,pal,x,y,w,wing,false);
      drawCourtRoof(c,pal,x,y+wing+2,wing,h-wing*2-4,true);
      drawCourtRoof(c,pal,x+w-wing,y+wing+2,wing,h-wing*2-4,true);
      drawCourtRoof(c,pal,x+w*.16,y+h-wing,w*.68,wing,false);
      if (Math.min(w,h)>27) {
        cDot(c,x+w*.39,y+h*.53,2.8,pal.dark ? '#637e67' : '#627f69');
        cDot(c,x+w*.39-.6,y+h*.53-.6,1.4,pal.dark ? '#96a285' : '#96a390');
        c.strokeStyle=hexA(pal.gold,.4); c.lineWidth=.7;
        c.strokeRect(x+w*.57,y+h*.42,w*.14,h*.18);
      }
    }
    // 城墙分段与雉堞的浅刻线，四座城门之间保持开口。
    c.strokeStyle=hexA(pal.ink2,.66);c.lineWidth=.8;c.beginPath();
    for (let x=x0+8;x<x0+w-5;x+=8) if (Math.abs(x-cx)>9) {
      c.moveTo(x,y0-4);c.lineTo(x,y0-1);c.moveTo(x,y0+hgt+1);c.lineTo(x,y0+hgt+4);
    }
    for (let y=y0+7;y<y0+hgt-5;y+=8) if (Math.abs(y-cy)>7) {
      c.moveTo(x0-4,y);c.lineTo(x0-1,y);c.moveTo(x0+w+1,y);c.lineTo(x0+w+4,y);
    }
    c.stroke();
    cOct(c, ex, ey, Math.max(7, Math.min(eye[2], eye[3]) * 0.3)); c.strokeStyle = pal.gold; c.lineWidth = 1.5; c.stroke();
    cDot(c, ex, ey, 2.6, pal.gold);
    cText(c, pal, '坊市街巷 · 阵眼居中', cx, cy - hgt / 2 - 18, { size: 11, bold: true });
  }
  function planWater(c, pal, cx, cy, R, n, rnd) {
    cBlob(c, cx, cy, R * 0.92, rnd, 0.16, 18); c.fillStyle = hexA(pal.pri, 0.13); c.fill(); c.strokeStyle = hexA(pal.pri, 0.9); c.lineWidth = 1.4; c.stroke();
    c.strokeStyle = hexA(pal.pri, 0.45); c.lineWidth = 0.9;
    for (let i = 0; i < 7; i++) { const x = cx + (rnd() - 0.5) * R * 1.3, y = cy + (rnd() - 0.5) * R * 1.3; c.beginPath(); c.moveTo(x - 9, y); c.quadraticCurveTo(x - 4.5, y - 4, x, y); c.quadraticCurveTo(x + 4.5, y + 4, x + 9, y); c.stroke(); }
    c.beginPath();
    for (let t = 0; t < Math.PI * 5; t += 0.2) { const rr = t * R * 0.018; const x = cx + Math.cos(t) * rr, y = cy + Math.sin(t) * rr; if (t === 0) c.moveTo(x, y); else c.lineTo(x, y); }
    c.strokeStyle = pal.gold; c.lineWidth = 1.2; c.stroke();
    const isles = 2 + Math.floor(rnd() * 4);
    for (let i = 0; i < isles; i++) { const a = rnd() * Math.PI * 2, rr = R * (0.4 + rnd() * 0.35); cBlob(c, cx + Math.cos(a) * rr, cy + Math.sin(a) * rr, R * (0.07 + rnd() * 0.08), rnd, 0.25, 9); c.fillStyle = pal.bg2; c.fill(); c.strokeStyle = hexA(pal.ink, 0.8); c.lineWidth = 1; c.stroke(); }
    cText(c, pal, '水脉渊眼 · 岛礁分布', cx, cy - R - 12, { size: 11, bold: true });
  }
  function planMount(c, pal, cx, cy, R, n, rnd) {
    const peaks = 2 + Math.floor(rnd() * 3), pts = [];
    for (let i = 0; i < peaks; i++) { const a = rnd() * Math.PI * 2, rr = i === 0 ? 0 : R * (0.35 + rnd() * 0.3); pts.push([cx + Math.cos(a) * rr, cy + Math.sin(a) * rr, R * (i === 0 ? 0.5 : 0.24 + rnd() * 0.14)]); }
    c.setLineDash([]); c.strokeStyle = hexA(pal.ink2, 0.6); c.lineWidth = 1;
    c.beginPath(); pts.forEach((p, i) => { if (i) c.lineTo(p[0], p[1]); else c.moveTo(p[0], p[1]); }); c.stroke();
    pts.forEach((p) => {
      c.strokeStyle = hexA(pal.ink, 0.78); c.lineWidth = 1;
      for (let j = 0; j < 4; j++) { cBlob(c, p[0], p[1], p[2] * (1 - j * 0.23), rnd, 0.13, 12); c.stroke(); }
      cDot(c, p[0], p[1], 2, pal.ink);
    });
    c.strokeStyle = hexA(pal.pri, 0.8); c.lineWidth = 1.2;
    c.beginPath(); c.moveTo(pts[0][0], pts[0][1]); c.quadraticCurveTo(cx + (rnd() - 0.5) * R, cy + R * 0.5, cx + (rnd() - 0.5) * R * 0.8, cy + R * 0.95); c.stroke();
    c.strokeStyle = pal.gold; c.lineWidth = 1.3;
    for (let i = 0; i < 3; i++) { const a = rnd() * Math.PI * 2, rr = R * (0.3 + rnd() * 0.4); const x = cx + Math.cos(a) * rr, y = cy + Math.sin(a) * rr; c.beginPath(); c.arc(x, y, 5, Math.PI, 0); c.lineTo(x + 5, y + 4); c.moveTo(x - 5, y); c.lineTo(x - 5, y + 4); c.stroke(); }
    cRing(c, cx, cy, R, hexA(pal.ink2, 0.4), 1, [2, 6]);
    cText(c, pal, '山势等高 · 洞窟与溪脉', cx, cy - R - 12, { size: 11, bold: true });
  }
  function planArray(c, pal, cx, cy, R, n, rnd) {
    const rings = 3 + Math.floor(rnd() * 2);
    for (let j = 0; j < rings; j++) cRing(c, cx, cy, R * (1 - j * (0.8 / rings)), hexA(j % 2 ? pal.pri : pal.ink2, 0.75), 1, j % 2 ? [5, 4] : []);
    const cnt = [8, 12, 16][Math.floor(rnd() * 3)], stepN = cnt === 8 ? 3 : 5;
    const pts = [];
    for (let i = 0; i < cnt; i++) { const a = -Math.PI / 2 + (i * Math.PI * 2) / cnt; pts.push([cx + Math.cos(a) * R * 0.82, cy + Math.sin(a) * R * 0.82]); }
    c.strokeStyle = hexA(pal.gold, 0.55); c.lineWidth = 0.9; c.setLineDash([]);
    c.beginPath(); pts.forEach((p, i) => { const q = pts[(i + stepN) % cnt]; c.moveTo(p[0], p[1]); c.lineTo(q[0], q[1]); }); c.stroke();
    pts.forEach((p) => { c.fillStyle = pal.bg; c.fillRect(p[0] - 4, p[1] - 4, 8, 8); c.strokeStyle = pal.sec; c.lineWidth = 1.2; c.strokeRect(p[0] - 4, p[1] - 4, 8, 8); });
    cOct(c, cx, cy, R * 0.14); c.strokeStyle = pal.gold; c.lineWidth = 1.6; c.stroke();
    cDot(c, cx, cy, 3, pal.gold);
    cText(c, pal, '护地阵纹 · ' + cnt + ' 处阵基', cx, cy - R - 12, { size: 11, bold: true });
  }
  function planOf(n) {
    if (n.id === 'SP-ZT-HUANGGU') return planHuanggu;
    if (n.id === 'SP-SX-TAISHAN' || n.id === 'SP-ZT-EARTH' || n.id === 'SP-ZT-YINGHUO') return planAltar;
    if (n.id === 'SP-ZT-TAIXUAN') return planZhuofeng;
    if (n.id === 'SP-ZT-ZISHAN' || n.id === 'SP-HG-ZISHAN') return planZishan;
    if (n.kids.length >= 2) return planRegion;
    if (n.lv <= 1 && isAncientStar(n)) return planStar;
    const t = n.name + n.aliases.join('');
    if (/城|坊|都|关|府|庭|殿|宫|阁|院|村|寺|营|朝|门|坛|台/.test(t)) return planCity;
    if (/海|湖|池|渊|河|瀑|岛|泉/.test(t)) return planWater;
    if (/山|峰|岭|崖|窟|巢|洞|谷|矿|墟|陵|坟|窝|林|土/.test(t)) return planMount;
    return planArray;
  }
  function planImageName(n, geometry) {
    if (LOCAL_PLANS[n.id]) return LOCAL_PLANS[n.id];
    if (geometry === planCity) return 'plan-type-city';
    if (geometry === planWater) return 'plan-type-water';
    if ([planMount, planHuanggu, planZhuofeng, planZishan].includes(geometry)) return 'plan-type-mountain';
    if (geometry === planArray || geometry === planAltar) return 'plan-type-array';
    return '';
  }
  function drawPlan(c, pal, cw, ch) {
    const n = atlasData().nodes[atlas.plan];
    if (!n || atlasFogged(n,state.stat)) return;
    const cx = cw / 2, cy = ch / 2, R = Math.max(55, Math.min(cw, ch) * 0.35);
    const geometry = planOf(n), file = planImageName(n, geometry);
    const map = file ? atlasImage(file) : null;
    const marks = LOCAL_PLAN_MARKS[n.id];
    let left = 0, top = 0, width = cw, height = ch;
    if (map || marks) {
      const mapWidth = map?.naturalWidth || 1440, mapHeight = map?.naturalHeight || 847;
      const fit = Math.min(cw / mapWidth, ch / mapHeight);
      const scale = marks ? fit : Math.min(Math.max(cw / mapWidth, ch / mapHeight), fit * 1.12);
      width = mapWidth * scale; height = mapHeight * scale;
      left = (cw - width) / 2; top = (ch - height) / 2;
    }
    if (map) {
      c.drawImage(map, left, top, width, height);
    }
    if (!map || atlas.showPlanLines) {
      c.save();
      if (map) {
        c.fillStyle = hexA(pal.bg, .65);
        c.fillRect(0, 0, cw, ch);
      }
      cRing(c,cx,cy,R*1.18,hexA(pal.gold,.4),.8);
      cRing(c,cx,cy,R*1.22,hexA(pal.gold,.27),.8,[1,6]);
      cText(c,pal,'北',cx,cy-R*1.18,{size:10,color:pal.ink2});
      try { geometry(c, pal, cx, cy, R, n, rngOf(n.id)); } catch (e) { warn(e); }
      c.restore();
    }
    const rnd = rngOf(n.id + ':hooks');
    n.hooks.slice(0, 4).forEach((hk, i) => {
      const a = rnd() * Math.PI * 2, rr = R * (0.5 + rnd() * 0.36);
      const mark = marks?.[i];
      const x = mark ? left + width * mark[0] : cx + Math.cos(a) * rr;
      const y = mark ? top + height * mark[1] : cy + Math.sin(a) * rr;
      atlas.planHits.push({x,y,hook:hk});
      const active = state.ui.atlasHook === hk;
      cDot(c, x, y, 10.5, active ? '#7b3126' : '#1b2421'); cRing(c, x, y, 10.5, active ? '#fff5cd' : '#e1c77b', 1.7);
      c.font = 'bold 12px ' + pal.font; c.textAlign = 'center'; c.textBaseline = 'middle'; c.fillStyle = '#fff3d8';
      c.fillText(String(i + 1), x, y + 0.5);
    });
  }
  function drawVolumeWorld(c, cw, ch) {
    if (atlas.mode !== 'world') return false;
    const plate = atlasImage('volume-e' + atlas.viewEra + '-world');
    if (!plate) return false;
    const e = atlasData().eras[atlas.viewEra];
    const k = atlas.cam.k, z = atlasZoom();
    c.fillStyle = atlas.viewEra === 6 ? '#080C0E' : '#30362f';
    c.fillRect(0, 0, cw, ch);
    c.save();
    if (atlas.viewEra === 6) {
      const natW = plate.naturalWidth || 1600, natH = plate.naturalHeight || 900;
      const sc = Math.max(cw / natW, ch / natH) * 1.12;
      const pw = natW * sc, ph = natH * sc;
      const ox = clamp((cw - pw) * 0.5 + (260 - atlas.cam.x) * 0.14, cw - pw, 0);
      const oy = clamp((ch - ph) * 0.5 + (120 - atlas.cam.y) * 0.14, ch - ph, 0);
      c.globalAlpha = 0.6;
      c.drawImage(plate, ox, oy, pw, ph);
      c.globalAlpha = 1;
      const vig = c.createRadialGradient(cw * 0.5, ch * 0.5, Math.min(cw, ch) * 0.24, cw * 0.5, ch * 0.5, Math.max(cw, ch) * 0.72);
      vig.addColorStop(0, 'rgba(8,12,14,0)');
      vig.addColorStop(1, 'rgba(8,12,14,0.58)');
      c.fillStyle = vig;
      c.fillRect(0, 0, cw, ch);
      if (z >= 1.25) {
        const beidou = atlasImage('atlas-beidou-domains');
        if (beidou) {
          const bx = (182 - atlas.cam.x) * k + cw * 0.5;
          const by = (56 - atlas.cam.y) * k + ch * 0.5;
          const bw = 132 * k, bh = 134 * k;
          c.globalAlpha = clamp((z - 1.15) * 0.85, 0.25, 0.88);
          c.beginPath();
          c.ellipse(bx + bw / 2, by + bh / 2, bw * 0.52, bh * 0.52, 0, 0, Math.PI * 2);
          c.clip();
          c.drawImage(beidou, bx, by, bw, bh);
        }
      }
    } else {
      const w = Math.max(145, e.maxX - e.minX) * 1.36;
      const h = Math.max((e.maxY - e.minY) * 1.5, w * 0.52);
      const left = ((e.minX + e.maxX - w) * 0.5 - atlas.cam.x) * k + cw * 0.5;
      const top = ((e.minY + e.maxY - h) * 0.5 - atlas.cam.y) * k + ch * 0.5;
      const pw = w * k, ph = h * k;
      c.drawImage(plate, left, top, pw, ph);
      const pad = Math.min(28, pw * 0.12, ph * 0.12);
      if (pad > 2) {
        const bg = '#30362f';
        const gL = c.createLinearGradient(left, 0, left + pad, 0); gL.addColorStop(0, bg); gL.addColorStop(1, 'rgba(48,54,47,0)');
        const gR = c.createLinearGradient(left + pw - pad, 0, left + pw, 0); gR.addColorStop(0, 'rgba(48,54,47,0)'); gR.addColorStop(1, bg);
        const gT = c.createLinearGradient(0, top, 0, top + pad); gT.addColorStop(0, bg); gT.addColorStop(1, 'rgba(48,54,47,0)');
        const gB = c.createLinearGradient(0, top + ph - pad, 0, top + ph); gB.addColorStop(0, 'rgba(48,54,47,0)'); gB.addColorStop(1, bg);
        c.fillStyle = gL; c.fillRect(left, top, pad, ph);
        c.fillStyle = gR; c.fillRect(left + pw - pad, top, pad, ph);
        c.fillStyle = gT; c.fillRect(left, top, pw, pad);
        c.fillStyle = gB; c.fillRect(left, top + ph - pad, pw, pad);
      }
    }
    c.restore();
    return true;
  }
  function atlasDrawNow() {
    if (!atlas.live || !atlas.ctx) return;
    atlas.frames++;
    const c = atlas.ctx, pal = atlasPalette(), cw = atlas.cw, ch = atlas.ch;
    c.setTransform(atlas.dpr, 0, 0, atlas.dpr, 0, 0);
    c.clearRect(0, 0, cw, ch);
    c.fillStyle = pal.bg; c.fillRect(0, 0, cw, ch);
    if (!drawVolumeWorld(c,cw,ch)) drawAtlasGround(c, pal, cw, ch, atlasLevel());
    atlas.shown = []; atlas.eraHits = []; atlas.planHits = [];
    if (atlas.mode === 'eras') drawEras(c, pal, cw, ch);
    else if (atlas.mode === 'plan') drawPlan(c, pal, cw, ch);
    else drawWorld(c, pal, cw, ch);
    positionReticle();
    updateLevelUi();
  }

  // ─────────────────────────── 20. 卷伍：面板装配与「浑天寻龙扫描仪」 ───────────────────────────
  function renderAtlasTab(root) {
    const d = atlasData();
    if (!d.nodes.length) { root.appendChild(h('div', { class: 'zt-empty', text: '星图数据包缺失（应内嵌 171 节点 / 337 航线）。' })); return; }
    if (!atlas.inited) {
      atlas.viewEra = eraIndexOf(state.stat);
      const cur = atlasCurrentIdx();
      if (cur >= 0) atlas.lock = cur;
    }
    const canvas = h('canvas', { tabindex: '0', role: 'img', 'aria-label': '浑天星海舆图。拖拽平移，滚轮或双指缩放，点选节点锁定，双击下钻；也可用右侧寻址下拉选择地点。' });
    const reticle = buildReticle();
    const tip = h('div', { class: 'zt-map-tip' });
    const bar = h('div', { class: 'zt-map-bar', role: 'group', 'aria-label': '星图层级与缩放' });
    atlas.lvBtns = ATLAS_LEVEL_NAMES.map((label, i) => { const b = btn(label, () => atlasSetLevel(i), '', LEVEL_TIPS[i]); b.dataset.atlasLevel = String(i); bar.appendChild(b); return b; });
    bar.appendChild(btn('＋', () => atlasZoomBy(1.6), 'zt-zoom-start', '放大一档'));
    bar.appendChild(btn('－', () => atlasZoomBy(1 / 1.6), '', '缩小一档'));
    bar.appendChild(btn('此身', () => atlasFocusCurrent(), '', '回到当前所在地'));
    const linesBtn = btn('叠看阵纹', () => {
      atlas.showPlanLines = !atlas.showPlanLines;
      atlas.lvShown = -1;
      atlasRequestDraw();
    }, 'zt-map-lines-toggle', '叠加或收起此地原有阵图');
    linesBtn.hidden = true;
    const wrap = h('div', { class: 'zt-map' }, canvas, reticle);
    const bookNav = h('div', {class:'zt-map-books',role:'group','aria-label':'三部曲分卷地图'});
    for (const [idx,title] of [[2,'完美世界'],[6,'遮天'],[8,'圣墟']]) {
      const book = btn(title,()=>openAtlasEra('E'+idx),'','翻阅《'+title+'》全卷舆图');
      book.dataset.bookEra = String(idx); bookNav.appendChild(book);
    }
    const folio = h('section', { class: 'zt-map-folio', 'aria-label': '浑天星海舆图' },
      bookNav, h('div', { class: 'zt-map-head' }, h('h3', { text: '浑天星海' }), tip, linesBtn), wrap, bar);
    const scan = h('aside', { class: 'zt-scan', 'aria-label': '浑天寻龙扫描仪' });
    root.appendChild(h('div', { class: 'zt-atlas' }, folio, scan));
    let ctx = null;
    try { ctx = canvas.getContext('2d'); } catch (_) {}
    Object.assign(atlas, { canvas, ctx, wrap, reticle, scan, tip, linesBtn, live: true, relock: true, lvShown: -1 });
    bindAtlasPointer(canvas);
    if (W.ResizeObserver) { try { atlas.ro = new W.ResizeObserver(() => atlasResize(false)); atlas.ro.observe(wrap); } catch (_) {} }
    atlasResize(true);
    atlasOnStat();
  }
  function atlasOnStat() {
    if (!atlas.live) return;
    atlas.pathKey = '';
    atlas.lvShown = -1;
    if (atlas.mode === 'plan' && atlasFogged(atlasData().nodes[atlas.plan],state.stat)) {
      if (atlas.tween) W.cancelAnimationFrame(atlas.tween);
      atlas.tween = 0;
      atlas.mode = 'world'; atlas.plan = -1; atlas.hover = -1;
      atlas.planHits = []; atlas.showPlanLines = false; state.ui.atlasHook = '';
      atlasResetCam();
      atlasDrawNow();
    }
    renderScan();
    atlasRequestDraw();
  }
  const atlasFogText = '【万古天机迷雾】厄土深处灰雾遮天，未抵圣墟终篇前不可窥探真容';
  function atlasFogged(n,st) {
    if (n?.id !== 'SP-SX-GAOYUAN') return false;
    const t = st?.时空, match = /^S-C(\d{4})$/.exec(t?.当前章号);
    return t?.当前纪元ID !== 'E8' || !match || Number(match[1]) < 1630 || Number(match[1]) > 1644;
  }
  function atlasDraftText(n, cur, legs) {
    const st = state.stat, d = atlasData();
    if (atlasFogged(n,st) || legs?.some(r=>atlasFogged(d.nodes[r.from],st) || atlasFogged(d.nodes[r.to],st))) return '';
    const me = playerName(st);
    const hook = state.ui.atlasHook && n.hooks.includes(state.ui.atlasHook) ? state.ui.atlasHook : (n.hooks[0] || '探明此地虚实');
    if (cur === n.i || !legs || !legs.length) {
      return '【探查文牒】' + me + '在「' + stripParen(n.name) + '」就地行事：' + hook + '。此地禁制：' + n.restrict + '。' + me + '守此规矩行事，不强闯禁空与封禁之处。';
    }
    const total = legs.reduce((sum, r) => sum + N(r.cost, 0), 0);
    const own = N(get(st, '主角.纯净源折算储备斤数', 0));
    const lines = legs.map((r, i) => (i + 1) + '）' + stripParen(d.nodes[r.from].name) + ' → ' + stripParen(d.nodes[r.to].name) + '：' + r.mode + '，门槛「' + r.thr + '」' + (r.cost ? '，路费 ' + fmtNum(r.cost) + ' 斤纯净源' : '') + (r.oneWay ? '（单向）' : ''));
    return '【横渡文牒】' + me + '自「' + stripParen(d.nodes[cur].name) + '」启程，前往「' + stripParen(n.name) + '」。\n航程：' + lines.join('；') + '。\n合计路费 ' + fmtNum(total) + ' 斤'
      + (own < total ? '（现有 ' + fmtNum(own) + ' 斤，不足之数改走徒步或沿途另筹）' : '') + '。' + me + '按上述门槛行事，修为够不上的一程不强闯。抵达后先' + hook + '。';
  }
  const VOLUME_STOPS = {
    0:['SP-DL-DIBA','SP-DL-JIEHAI','SP-DL-BIAN','SP-DL-GUJIE'],
    1:['SP-XG-XIANMEN','SP-XG-ZAOCHUA','SP-XG-WANGCHENG','SP-XG-SHIXIONG'],
    2:['SP-WM-BUTIANGE','SP-WM-BEIHAI','SP-WM-TIANSHEN-ACAD','SP-WM-BIANGUAN','SP-WM-HUOSANG','SP-WM-SHICUN'],
    3:['SP-SH-TIANTING','SP-SH-JIUZUN','SP-SH-KUNLUN','SP-SH-FENGGU'],
    4:['SP-TG-DOUZHAN','SP-TG-SHENCAN','SP-TG-FEIXIAN','SP-TG-ZIWEI'],
    5:['SP-HG-YUHUA','SP-HG-NANCUN','SP-HG-YAOCHI-HENGYU','SP-HG-XIMO'],
    6:['SP-ZT-BEIDOU','SP-ZT-EARTH','SP-ZT-DH-NAN','SP-ZT-DH-BEI','SP-ZT-ZHONGZHOU','SP-ZT-TIANTING','SP-ZT-SHENGCHENG','SP-ZT-ZISHAN','SP-ZT-HUANGGU','SP-ZT-KUNLUN'],
    7:['SP-DC-EARTH','SP-DC-LUNHUI','SP-DC-FIRSTMT','SP-DC-KUNLUN-SEAL'],
    8:['SP-SX-DAMENG','SP-SX-FIRSTMT','SP-SX-KUNLUN','SP-SX-JIANGNING','SP-SX-HUNHE','SP-SX-LONGHUSHAN'],
  };
  function buildVolumeSites(era, st) {
    const data = atlasData();
    const tiles = h('div',{class:'zt-volume-sites','aria-label':'本卷地点'});
    for (const id of VOLUME_STOPS[era] || []) {
      const node = data.nodes[data.byId.get(id)], art = LOCAL_PLANS[id];
      if (!art || !node || atlasFogged(node, st)) continue;
      tiles.appendChild(h('button',{type:'button',class:'zt-volume-site','data-volume-site':id,on:{click:()=>openAtlasAt(id,3)}},
        h('img',{src:__ztArt(art),alt:'',loading:'lazy',decoding:'async'}), h('span',{text:stripParen(node.name)})));
    }
    return tiles;
  }
  function renderScan() {
    const el = atlas.scan;
    if (!el) return;
    clear(el);
    const d = atlasData(), st = state.stat;
    const curEra = eraIndexOf(st);
    const nodeSel = h('select', { class: 'zt-inp', style: 'flex:1 1 120px;min-width:0', 'aria-label': '寻址：选择地点并锁定', on: { change: (e) => { const i = N(e.target.value, -1); if (i >= 0) atlasFocus(i); } } }, h('option', { value: '-1', text: '寻址…（' + d.eras[atlas.viewEra].list.length + ' 处）' }));
    [0, 1, 2, 3].forEach((lv) => {
      const list = d.eras[atlas.viewEra].list.filter((i) => d.nodes[i].lv === lv);
      if (!list.length) return;
      const grp = h('optgroup', { label: ['总星盘', '古星 / 大界', '大域 / 大陆', '秘境 / 城坊'][lv] });
      list.forEach((i) => grp.appendChild(h('option', { value: String(i), data: { 'space-id': d.nodes[i].id }, text: stripParen(d.nodes[i].name) })));
      nodeSel.appendChild(grp);
    });
    el.appendChild(h('div', { class: 'zt-row' }, eraSelect(atlas.viewEra, 0, (i) => atlasEnterEra(i), '翻阅哪一纪元的舆图'), nodeSel));
    const idx = atlas.mode === 'world' && atlas.hover >= 0 ? atlas.hover : atlas.lock;
    const n = idx >= 0 ? d.nodes[idx] : null;
    const cur = atlasCurrentIdx();
    const geoOn = get(st, '命数.地理参考喂AI', true) !== false;
    const geoChk = h('input', { type: 'checkbox', on: { change: (e) => {
      const v = !!e.target.checked;
      if (!state.stat) { toast('尚未入世，开关暂不可用', 'warn'); e.target.checked = geoOn; return; }
      writeStat(['命数', '地理参考喂AI'], v).then((ok) => {
        if (!ok) { toast('当前环境写不了变量，开关未生效', 'warn'); e.target.checked = !v; return; }
        toast(v ? '已开启：当前所在地条目常驻喂给 AI' : '已关闭：地点条目只按关键词触发');
        try { if (W.ZTStoryWindow && typeof W.ZTStoryWindow.sync === 'function') W.ZTStoryWindow.sync({ force: true }); } catch (_) {}
      });
    } } });
    geoChk.checked = geoOn;
    const geoRow = h('div', { class: 'zt-gap', style: 'border-top:1px solid var(--zt-line);padding-top:7px' }, h('label', { class: 'zt-chk' }, geoChk, '将当前地点资料加入叙事'));
    setData(el, 'space-id', n?.id || '');
    if (!n) {
      if (atlas.mode === 'world' && VOLUME_STOPS[atlas.viewEra]) {
        el.appendChild(h('h4',{class:'zt-gap',text:'本卷地点'}));
        el.appendChild(buildVolumeSites(atlas.viewEra,st));
      } else el.appendChild(h('div', { class: 'zt-empty zt-gap', text: atlas.mode === 'eras' ? '选择纪元，展开这一世的星图。' : '选择地点，查看禁制与往来航路。' }));
      el.appendChild(geoRow);
      return;
    }
    el.appendChild(h('h4', { class: 'zt-gap', text: n.name }));
    if (atlasFogged(n,st)) {
      el.appendChild(h('p', { class:'zt-dim', text:atlasFogText }));
      el.appendChild(geoRow);
      return;
    }
    const steles = atlasSteles();
    const soloStem = PLANET_SOLO_ART[n.id];
    if (soloStem && !atlasFogged(n, st)) {
      const portrait = h('span', { class: 'zt-atlas-planet-portrait', data: { 'atlas-art': 'planet', 'planet-id': n.id } });
      portrait.appendChild(h('img', { src: __ztArt(soloStem), alt: stripParen(n.name) + '星貌',
        style: { position: 'static', width: '100%', height: '100%', objectFit: 'cover' }, on: { error: () => portrait.remove() } }));
      el.appendChild(portrait);
    } else if (PLANET_TILES[n.id] && !atlasFogged(n, st)) {
      const [tx, ty] = PLANET_TILES[n.id];
      const portrait = h('span', { class: 'zt-atlas-planet-portrait', data: { 'atlas-art': 'planet', 'planet-id': n.id } });
      portrait.appendChild(h('img', { src: __ztArt("atlas-planets"), alt: stripParen(n.name) + '星貌',
        style: { left: tx ? '-137.5%' : '-12.5%', top: ty ? '-137.5%' : '-12.5%' }, on: { error: () => portrait.remove() } }));
      el.appendChild(portrait);
    }
    const scene = LOCAL_SCENES[n.id] || LOCAL_PLANS[n.id];
    if (scene && (atlas.mode !== 'plan' || scene !== LOCAL_PLANS[n.id])) el.appendChild(h('img', { class: 'zt-atlas-scene', data: { 'atlas-art': scene === 'atlas-shengcheng' ? 'shengcheng' : scene, 'space-id': n.id },
      src: __ztArt(scene), alt: stripParen(n.name) + (LOCAL_SCENES[n.id] ? '小景' : '俯瞰图'), on: { error: (e) => e.currentTarget.remove() } }));
    el.appendChild(h('div', { class: 'zt-scan-id', text: ERAS[n.era].code + ' · ' + ['纪元星盘', '古星与大界', '地域', '秘境与城坊'][n.lv], title: n.name }));
    el.appendChild(h('div', { class: 'zt-chips', style: 'margin:4px 0' },
      idx === atlas.hover && idx !== atlas.lock ? chip('悬停预览') : chip('已锁定', 'gold'),
      idx === cur ? chip('此身所在', 'gold') : null, n.forbid ? chip('生命禁区', 'warn') : null, steles.has(idx) ? chip('改命碑印', 'sec') : null));
    const routeSection = h('section', { class: 'zt-route-section', 'aria-label': '地点航路' });
    el.appendChild(routeSection);
    if (n.aliases.length) el.appendChild(h('div', { class: 'zt-dim zt-small', text: '别称：' + n.aliases.join('、') }));
    el.appendChild(h('div', { class: 'zt-gap' }, kv([['统属势力', n.faction], ['禁制铁律', n.restrict], ['特产机缘', n.special], ['纪元存续', n.life], ['世界书条目', '世界观·' + ERAS[n.era].code + '·' + n.name]])));
    if (n.residents.length) el.appendChild(h('div', { class: 'zt-gap' }, h('div', { class: 'zt-k zt-small', text: '常驻人物' }), h('div', { class: 'zt-chips' }, n.residents.map((x) => chip(x)))));
    if (n.hooks.length) {
      el.appendChild(h('div', { class: 'zt-gap' }, h('div', { class: 'zt-k zt-small', text: '可去之处（点选后写进文牒）' }), h('div', { class: 'zt-chips' }, n.hooks.map((hk, i) =>
        h('button', { type: 'button', class: 'zt-chip' + (state.ui.atlasHook === hk ? ' zt-on' : ''), title: hk, on: { click: () => { state.ui.atlasHook = state.ui.atlasHook === hk ? '' : hk; renderScan(); atlasRequestDraw(); } } }, (i + 1) + ' ' + hk)))));
    }
    if (n.hist.length) {
      el.appendChild(h('div', { class: 'zt-gap' }, h('div', { class: 'zt-k zt-small', text: '历史渊源（异纪元同址，只读）' }), h('div', { class: 'zt-chips' }, n.hist.filter((i) => d.nodes[i]).map((i) =>
        h('button', { type: 'button', class: 'zt-chip', title: d.nodes[i].name, on: { click: () => atlasFocus(i) } }, ERAS[d.nodes[i].era].code + ' · ' + cut(stripParen(d.nodes[i].name), 10))))));
    }
    if (n.refs.length) el.appendChild(h('div', { class: 'zt-dim zt-small zt-gap', text: '章证：' + n.refs.map(formatChapCode).join('、') }));
    // 航线门槛与路费
    const routeBox = h('div', { class: 'zt-gap' }, h('div', { class: 'zt-k zt-small', text: '自当前所在地的航线' }));
    let legs = null, canDraft = false;
    if (!st) routeBox.appendChild(h('div', { class: 'zt-dim zt-small', text: '尚未入世，暂无起点。' }));
    else if (n.era !== curEra) routeBox.appendChild(h('div', { class: 'zt-dim zt-small', text: '异纪元舆图仅供查阅；要跨世请走卷肆的通道 A / B。' }));
    else if (cur < 0) routeBox.appendChild(h('div', { class: 'zt-dim zt-small', text: '当前所在地还对不上星图节点（所在地点ID 未写入），先按探查文牒行事。' }));
    else if (cur === idx) { routeBox.appendChild(h('div', { class: 'zt-small', text: '此身正在此地，可直接探查。' })); canDraft = true; }
    else {
      legs = atlasPath(cur, idx);
      if (!legs) routeBox.appendChild(h('div', { class: 'zt-warn-t zt-small', text: '此世没有可达航线（封死或单向断路）。' }));
      else {
        canDraft = true;
        let total = 0;
        legs.forEach((r) => {
          total += N(r.cost, 0);
          routeBox.appendChild(h('div', { class: 'zt-leg' },
            h('div', { text: stripParen(d.nodes[r.from].name) + ' → ' + stripParen(d.nodes[r.to].name) + (r.oneWay ? '（单向）' : '') }),
            h('div', { class: 'zt-dim', text: r.mode + ' · ' + (r.cost ? '路费 ' + fmtNum(r.cost) + ' 斤' : '不耗源') }),
            h('div', { class: 'zt-dim', text: '门槛：' + r.thr })));
        });
        const own = N(get(st, '主角.纯净源折算储备斤数', 0));
        routeBox.appendChild(h('div', { class: own < total ? 'zt-warn-t zt-small' : 'zt-small', text: '共 ' + legs.length + ' 程 · 合计路费 ' + fmtNum(total) + ' 斤（现有 ' + fmtNum(own) + ' 斤）' }));
      }
    }
    if (st && n.era === curEra && cur < 0) canDraft = true;
    routeSection.appendChild(routeBox);
    const go = btn(cur === idx || !legs || !legs.length ? '拟定探查文牒' : '拟定横渡文牒', () => {
      const text = atlasDraftText(n,cur,legs);
      if (text) draft(text); else toast(atlasFogText);
    }, 'zt-btn--pri', '把符合通行门槛的行动指令填入输入框，不会自动发送');
    go.disabled = !canDraft;
    routeSection.appendChild(h('div', { class: 'zt-row zt-gap' }, go, n.lv >= 0 && atlas.mode !== 'plan' ? btn('下钻阵图', () => atlasEnterPlan(idx), '', 'L3 局部阵图') : btn('返回星海', () => atlasZoomBy(0.5), '', '回到 L2')));
    el.appendChild(geoRow);
  }

  // ─────────────────────────── 21. 卷陆【命数天机】（全程常驻：十二核、四旋钮、三通道核销、命盘演化台、五控件法器祭坛） ───────────────────────────
  function extValue(v, depth) {
    if (v == null || v === '') return h('span', { class: 'zt-dim', text: '—' });
    if (typeof v === 'number') return v >= 0 && v <= 100 ? h('div', null, h('span', { text: String(v) }), ticks(v / 100, 10)) : h('span', { text: fmtNum(v) });
    if (typeof v === 'boolean') return chip(v ? '是' : '否', v ? 'pri' : '');
    if (typeof v === 'string') return h('span', { text: v });
    if (Array.isArray(v)) {
      if (!v.length) return h('span', { class: 'zt-dim', text: '—' });
      if (v.every((x) => x == null || typeof x !== 'object')) return h('div', { class: 'zt-chips' }, v.map((x) => chip(S(x))));
      return h('div', { class: 'zt-stack' }, v.map((x) => h('div', { class: 'zt-item' }, extValue(x, depth + 1))));
    }
    if (depth >= 3) { let t = ''; try { t = JSON.stringify(v); } catch (_) {} return h('span', { class: 'zt-dim', text: cut(t, 120) }); }
    const box = h('div', { class: 'zt-kv' });
    for (const k of Object.keys(v)) { box.appendChild(h('span', { class: 'zt-k', text: k })); box.appendChild(h('span', { class: 'zt-v' }, extValue(v[k], depth + 1))); }
    return box;
  }
  function gfFormState(name, defaults) {
    if (!isObj(state.ui.gfForms[name])) state.ui.gfForms[name] = {};
    const form = state.ui.gfForms[name];
    if (defaults) for (const [k, v] of Object.entries(defaults)) if (form[k] === undefined) form[k] = v;
    return form;
  }
  function normMotif(raw) {
    if (typeof raw === 'string') return { 名称: cut(raw, 40), 核心冲突: '', 节奏侧重: '' };
    if (isObj(raw)) return { 名称: S(raw.名称).trim(), 核心冲突: S(raw.核心冲突).trim(), 节奏侧重: S(raw.节奏侧重).trim() };
    return { 名称: '', 核心冲突: '', 节奏侧重: '' };
  }
  function makeGfOpId(gfName, local) {
    const seq = N(local?.操作流水?.length, 0) + N(local?.抽取次数, 0) + N(local?.推演次数, 0) + N(local?.熔炼次数, 0) + N(local?.触发次数, 0) + 1;
    return gfName + '-' + seq + '-' + Date.now().toString(36);
  }
  async function invokeGfAct(gfName, payload, onAfter) {
    if (state.ui.gfBusy) return;
    const expectedCid = chatIdOf();
    const st = state.stat;
    if (!st) { toast('尚未入世，请先在 0 楼完成五色祭坛开局', 'warn'); return; }
    const opId = payload?.id || makeGfOpId(gfName, st.金手指?.[gfName]);
    const action = { ...payload, id: opId };
    state.ui.gfBusy = true;
    try {
      let nextSd = null;
      if (typeof W.ZTExt?.act === 'function') {
        const res = await W.ZTExt.act(gfName, action);
        if (expectedCid && chatIdOf() !== expectedCid) { toast('聊天已切换，请回原聊天核对', 'warn'); return; }
        nextSd = res?.stat_data || res;
      } else {
        const queued = Array.isArray(W.__ZT_EXT_QUEUE__) ? W.__ZT_EXT_QUEUE__.find((e) => e?.kind === 'gf' && (e.def?.name === gfName || GF_ALIAS[gfName] === e.def?.name)) : null;
        if (!queued?.def?.act) { toast('扩展脚本（ZTExt）尚未就绪', 'warn'); return; }
        const base = clone(st);
        if (!isObj(base.金手指)) base.金手指 = {};
        const key = asArr(base.命数?.已启用金手指).find((n) => (GF_ALIAS[n] || n) === (GF_ALIAS[gfName] || gfName)) || gfName;
        const local = isObj(base.金手指[key]) ? base.金手指[key] : clone(queued.def.defaults || {});
        if (!Array.isArray(local.操作流水)) local.操作流水 = [];
        const mergedLocal = queued.def.derive ? queued.def.derive(local, base) : local;
        base.金手指[key] = mergedLocal;
        const reward = mergedLocal.操作流水.includes(opId) ? null : queued.def.act(mergedLocal, action, base);
        if (!mergedLocal.操作流水.includes(opId)) mergedLocal.操作流水.push(opId);
        if (reward) {
          if (reward.物品) {
            base.金手指.待入账 ??= {};
            base.金手指.待入账[key + '/' + opId] = { 来源: key, 物品: reward.物品, 数量: Math.max(1, N(reward.数量, 1)), ...(reward.目标类型 ? { 目标类型: reward.目标类型 } : {}), 状态: '待入账' };
          }
          if (Array.isArray(reward.待入账)) {
            base.金手指.待入账 ??= {};
            reward.待入账.forEach((it, idx) => {
              if (!it?.物品) return;
              const k = key + '/' + opId + (reward.待入账.length > 1 ? '-' + (idx + 1) : '');
              base.金手指.待入账[k] = { 来源: key, 物品: it.物品, 数量: Math.max(1, N(it.数量, 1)), ...(it.目标类型 ? { 目标类型: it.目标类型 } : {}), 状态: '待入账' };
            });
          }
          if (Array.isArray(reward.待兑现) && reward.待兑现.length) {
            base.金手指.待兑现 ??= {};
            reward.待兑现.forEach((it, idx) => {
              if (!it?.目标名) return;
              const k = key + '/' + opId + (reward.待兑现.length > 1 ? '-' + (idx + 1) : '');
              base.金手指.待兑现[k] = { 来源: key, 类别: it.类别 || '修为', 目标名: cut(it.目标名, 80), 预期变动: cut(it.预期变动 || '', 240), 状态: it.状态 === '已兑现' ? '已兑现' : '待兑现' };
            });
          }
          if (reward.跨世传音 || reward.化身记录 || reward.遗泽锚点) {
            const cur = base.金手指.跨世传音与分身记录 ??= { 跨世传音: [], 化身记录: {}, 遗泽锚点: {} };
            if (reward.跨世传音) cur.跨世传音 = [...asArr(cur.跨世传音), ...(Array.isArray(reward.跨世传音) ? reward.跨世传音 : [reward.跨世传音])].slice(-30);
            if (reward.化身记录) Object.assign(cur.化身记录 ??= {}, reward.化身记录);
            if (reward.遗泽锚点) Object.assign(cur.遗泽锚点 ??= {}, reward.遗泽锚点);
          }
        }
        await writeMingshuState(base);
        nextSd = base;
      }
      if (isObj(nextSd)) {
        refresh(nextSd);
        if (typeof onAfter === 'function') onAfter(nextSd, opId);
        else toast('已记录「' + gfName + '」本次推演与流水');
      }
    } catch (err) {
      toast(S(err?.message) || '法器催动失败，请核对消耗与前置条件', 'warn');
    } finally {
      state.ui.gfBusy = false;
    }
  }
  async function commitDestinyDraft(d) {
    const st = state.stat;
    if (!st) { toast('尚未入世，无法修改命数', 'warn'); return; }
    const expectedCid = chatIdOf();
    const next = clone(st);
    if (!isObj(next.命数)) next.命数 = {};
    next.命数.叙事核心 = d.core;
    next.命数.副叙事核心 = d.subCore && d.subCore !== d.core ? d.subCore : '';
    next.命数.自定义母题 = { 名称: cut(d.motifName, 40), 核心冲突: cut(d.motifConflict, 240), 节奏侧重: cut(d.motifPace, 120) };
    for (const dial of TIANDAO_DIALS) next.命数[dial.key] = d[dial.key] || dial.def;
    next.命数.已启用金手指 = Array.from(new Set(d.gfs));
    try { W.ZTExt?.projectState?.(next); } catch (e) { warn(e); }
    if (typeof W.ZTExt?.projectState !== 'function') {
      if (!next.命数.已启用金手指.length) delete next.金手指;
      else {
        const gfObj = isObj(next.金手指) ? next.金手指 : {};
        for (const n of next.命数.已启用金手指) if (!isObj(gfObj[n])) gfObj[n] = {};
        next.金手指 = gfObj;
      }
    }
    const ok = await writeMingshuState(next);
    if (expectedCid && chatIdOf() !== expectedCid) return;
    if (!ok) { toast('未能写入当前楼层变量，仅刷新本地显示', 'warn'); }
    try { await W.ZTStoryWindow?.sync?.({ force: true }); } catch (e) { warn(e); }
    state.ui.destinyDraft = null;
    state.ui.destinyDrawerOpen = false;
    refresh(next);
    toast('已更新命数天机，并同步剧情窗口世界书');
  }
  function progressPctOf(text) {
    const t = S(text).trim();
    if (!t) return 0;
    const m = /(\d+(?:\.\d+)?)\s*[%％]/.exec(t);
    if (m) return clamp(N(m[1], 0), 0, 100);
    if (/已达成|已完成|渡劫成功|已化解|已晋阶|已蜕变|圆满/.test(t)) return 100;
    if (/将成|九成|临门/.test(t)) return 85;
    if (/过半|半数|五成/.test(t)) return 50;
    if (/初见|三成|起步/.test(t)) return 30;
    return 15;
  }
  function renderDestinyDrawer(st) {
    const ms = isObj(st?.命数) ? st.命数 : {};
    if (!state.ui.destinyDraft) {
      const m = normMotif(ms.自定义母题);
      state.ui.destinyDraft = {
        core: S(ms.叙事核心) || '红尘争渡',
        subCore: S(ms.副叙事核心) || '',
        motifName: m.名称, motifConflict: m.核心冲突, motifPace: m.节奏侧重,
        命盘配点档位: S(ms.命盘配点档位) || '争渡18',
        大世劫难烈度: S(ms.大世劫难烈度) || '原著铁血',
        群像交互热度: S(ms.群像交互热度) || '天骄争鸣',
        天命气运倾向: S(ms.天命气运倾向) || '稳健厚积',
        gfs: asArr(ms.已启用金手指).map((x) => GF_ALIAS[S(x)] || S(x)).filter(Boolean),
      };
    }
    const d = state.ui.destinyDraft;
    const box = h('section', { class: 'zt-destiny-drawer', 'aria-label': '命数与法器实时切换抽屉' });
    box.appendChild(h('h4', { class: 'zt-drawer-section-t', text: '一 · 切换主核与副核（即时同步剧情窗口）' }));
    const coreGrid = h('div', { class: 'zt-core-pick-grid' });
    CORE_CATALOG.forEach((c) => {
      const isMain = d.core === c.name, isSub = d.subCore === c.name;
      coreGrid.appendChild(h('div', { class: 'zt-core-pick' + (isMain ? ' zt-sel' : isSub ? ' zt-sub' : '') },
        h('img', { src: c.art, alt: c.name, loading: 'lazy', decoding: 'async' }),
        h('div', { class: 'zt-row' }, h('b', { text: c.name }), isMain ? chip('主核', 'gold') : isSub ? chip('副核', 'pri') : null),
        h('div', { class: 'zt-dim zt-small', text: c.focus }),
        h('div', { class: 'zt-row' },
          btn(isMain ? '当前主核' : '设为主核', () => { d.core = c.name; if (d.subCore === d.core) d.subCore = ''; renderPanelBody(); }, isMain ? 'zt-btn--on' : ''),
          btn(isSub ? '取消副核' : '设为副核', () => { if (d.core === c.name) { toast('主核与副核不可相同', 'warn'); return; } d.subCore = isSub ? '' : c.name; renderPanelBody(); }, isSub ? 'zt-btn--pri' : ''))));
    });
    box.appendChild(coreGrid);
    box.appendChild(h('h4', { class: 'zt-drawer-section-t', text: '二 · 自定义母题与天道四旋钮' }));
    box.appendChild(h('div', { class: 'zt-widget-grid' },
      h('label', { class: 'zt-stack' }, h('span', { class: 'zt-small zt-dim', text: '自定义母题名称' }),
        h('input', { class: 'zt-inp', type: 'text', placeholder: '留空则不启用', value: d.motifName, on: { input: (e) => { d.motifName = S(e.target.value); } } })),
      h('label', { class: 'zt-stack' }, h('span', { class: 'zt-small zt-dim', text: '核心冲突' }),
        h('input', { class: 'zt-inp', type: 'text', placeholder: '例如：护下界石村火种兼破上界禁制', value: d.motifConflict, on: { input: (e) => { d.motifConflict = S(e.target.value); } } })),
      h('label', { class: 'zt-stack' }, h('span', { class: 'zt-small zt-dim', text: '节奏侧重' }),
        h('input', { class: 'zt-inp', type: 'text', placeholder: '例如：慢热因果铺垫 / 高烈度连战', value: d.motifPace, on: { input: (e) => { d.motifPace = S(e.target.value); } } }))));
    const dialsBox = h('div', { class: 'zt-widget-grid' });
    TIANDAO_DIALS.forEach((dial) => {
      const sel = h('select', { class: 'zt-inp', 'aria-label': dial.label, on: { change: (e) => { d[dial.key] = S(e.target.value); } } },
        dial.options.map((o) => {
          const opt = h('option', { value: o.v, text: o.v + ' — ' + o.desc });
          if (d[dial.key] === o.v) opt.selected = true;
          return opt;
        }));
      dialsBox.appendChild(h('label', { class: 'zt-stack' }, h('span', { class: 'zt-small zt-dim', text: dial.label }), sel));
    });
    box.appendChild(dialsBox);
    box.appendChild(h('h4', { class: 'zt-drawer-section-t', text: '三 · 启停金手指法器（22 + 1 尊，未勾选零字段注入）' }));
    const gfPickGrid = h('div', { class: 'zt-gf-pick-grid' });
    GF_CATALOG.forEach((g) => {
      const on = d.gfs.includes(g.name);
      gfPickGrid.appendChild(h('button', {
        type: 'button', class: 'zt-gf-pick' + (on ? ' zt-on' : ''), 'aria-pressed': String(on),
        title: g.lineage + ' · ' + g.summary,
        on: { click: () => { if (on) d.gfs = d.gfs.filter((x) => x !== g.name); else d.gfs = [...d.gfs, g.name]; renderPanelBody(); } },
      },
      h('img', { src: g.art, alt: g.name, loading: 'lazy', decoding: 'async' }),
      h('div', { class: 'zt-stack' }, h('b', { class: 'zt-small', text: g.name }), h('span', { class: 'zt-dim', style: 'font-size:.76em', text: g.lineage + ' · ' + (on ? '已启' : '未启') }))));
    });
    box.appendChild(gfPickGrid);
    box.appendChild(h('div', { class: 'zt-row' },
      btn('保存命数并同步剧情窗口', () => commitDestinyDraft(d), 'zt-btn--pri'),
      btn('放弃改动并收起', () => { state.ui.destinyDraft = null; state.ui.destinyDrawerOpen = false; renderPanelBody(); })));
    return box;
  }
  function renderReconciliationBar(st) {
    const gf = isObj(st?.金手指) ? st.金手指 : {};
    const ch1Raw = isObj(gf.待入账) ? Object.entries(gf.待入账) : [];
    const ch1Pending = ch1Raw.filter(([, r]) => isObj(r) && !/已入账/.test(S(r.状态)));
    const ch2Raw = isObj(gf.待兑现) ? Object.entries(gf.待兑现) : [];
    const ch2Pending = ch2Raw.filter(([, r]) => isObj(r) && !/已兑现/.test(S(r.状态)));
    const ch3 = isObj(gf.跨世传音与分身记录) ? gf.跨世传音与分身记录 : {};
    const comms = asArr(ch3.跨世传音);
    const avatars = isObj(ch3.化身记录) ? Object.entries(ch3.化身记录) : [];
    const anchors = isObj(ch3.遗泽锚点) ? Object.entries(ch3.遗泽锚点) : [];
    const ch3Total = comms.length + avatars.length + anchors.length;

    const col1 = h('div', { class: 'zt-reconcile-col' },
      h('div', { class: 'zt-reconcile-head' }, h('b', { text: '通道一 · 实物待入账' }), chip(ch1Pending.length + ' 待核销 / 共 ' + ch1Raw.length, ch1Pending.length ? 'gold' : '')),
      h('div', { class: 'zt-reconcile-list' }, ch1Raw.length ? ch1Raw.map(([k, r]) => {
        const done = /已入账/.test(S(r?.状态));
        const name = S(r?.物品 || k), qty = N(r?.数量, 1), kind = S(r?.目标类型) || '重宝';
        return h('div', { class: 'zt-reconcile-item' },
          h('div', { class: 'zt-row' }, h('b', { text: name + ' × ' + qty }), chip(done ? '已入账' : '待入账', done ? '' : 'gold'), chip(kind)),
          h('div', { class: 'zt-dim', text: '来源：' + (S(r?.来源) || '—') }));
      }) : h('div', { class: 'zt-dim zt-small', text: '暂无待入账实物或纯净源。' })),
      btn('拟入账催促', () => {
        if (!ch1Pending.length) { draft('【金手指核销 · 待入账】请核对 /金手指/待入账 中尚未入账的记录，按原定品名与数量写入本轮行囊重宝或纯净源储备。'); return; }
        const lines = ch1Pending.map(([, r]) => '「' + S(r.物品) + '」×' + N(r.数量, 1) + '（' + (S(r.目标类型) || '重宝') + '，来源 ' + S(r.来源) + '）');
        draft('【金手指入账核销】请将以下待入账所得按原数落入本轮正文与行囊/纯净源变量（禁自行加码）：' + lines.join('、') + '；落定后由变量脚本自动标为已入账。');
      }, ch1Pending.length ? 'zt-btn--pri' : '', '只填输入框，绝不自动发送'));

    const col2 = h('div', { class: 'zt-reconcile-col' },
      h('div', { class: 'zt-reconcile-head' }, h('b', { text: '通道二 · 能力待兑现' }), chip(ch2Pending.length + ' 待核销 / 共 ' + ch2Raw.length, ch2Pending.length ? 'gold' : '')),
      h('div', { class: 'zt-reconcile-list' }, ch2Raw.length ? ch2Raw.map(([k, r]) => {
        const done = /已兑现/.test(S(r?.状态));
        return h('div', { class: 'zt-reconcile-item' },
          h('div', { class: 'zt-row' }, h('b', { text: S(r?.目标名 || k) }), chip(S(r?.类别) || '修为', 'sec'), chip(done ? '已兑现' : '待兑现', done ? '' : 'gold')),
          S(r?.预期变动) ? h('div', { class: 'zt-dim', text: S(r.预期变动) }) : null);
      }) : h('div', { class: 'zt-dim zt-small', text: '暂无待兑现修为、词条或消灾记录。' })),
      btn('拟兑现推演', () => {
        if (!ch2Pending.length) { draft('【金手指核销 · 待兑现】请检查 /金手指/待兑现 清单，在剧情推演落地后同步更新对应修行、血脉、体质、词条或道伤变量。'); return; }
        const lines = ch2Pending.map(([, r]) => '[' + (S(r.类别) || '修为') + '] ' + S(r.目标名) + (r.预期变动 ? '（' + S(r.预期变动) + '）' : ''));
        draft('【金手指兑现推演】请在本轮推演以下待兑现能力并真实修改对应 stat_data 路径（经文秘术/修行/血脉/体质/词条/道伤/道统）：' + lines.join('；') + '。');
      }, ch2Pending.length ? 'zt-btn--pri' : '', '只填输入框，绝不自动发送'));

    const col3 = h('div', { class: 'zt-reconcile-col' },
      h('div', { class: 'zt-reconcile-head' }, h('b', { text: '通道三 · 传音与分身记录' }), chip(ch3Total + ' 条存档', ch3Total ? 'pri' : '')),
      h('div', { class: 'zt-reconcile-list' },
        ch3Total ? [
          ...comms.slice(-4).map((c) => h('div', { class: 'zt-reconcile-item' }, h('span', { text: typeof c === 'string' ? c : JSON.stringify(c) }))),
          ...avatars.map(([k, a]) => h('div', { class: 'zt-reconcile-item' }, h('div', { class: 'zt-row' }, h('b', { text: '化身 · ' + (S(a?.名号) || k) }), chip(S(a?.状态) || '活跃', 'pri')), h('div', { class: 'zt-dim', text: [S(a?.当前境界), S(a?.所在地点)].filter(Boolean).join(' · ') || '—' }))),
          ...anchors.map(([k, a]) => h('div', { class: 'zt-reconcile-item' }, h('div', { class: 'zt-row' }, h('b', { text: '信标 · ' + cut(S(a?.内容摘要) || k, 16) }), chip((S(a?.状态) || '埋藏中') + ' ×' + N(a?.倍率, 1), 'gold')))),
        ] : h('div', { class: 'zt-dim zt-small', text: '暂无跨世传音、道果化身或纪元信标记录。' })),
      btn('拟传音回应', () => {
        const lastComm = comms.length ? (typeof comms[comms.length - 1] === 'string' ? comms[comms.length - 1] : JSON.stringify(comms[comms.length - 1])) : '';
        const activeAv = avatars.filter(([, a]) => a?.状态 === '活跃').map(([k, a]) => S(a?.名号) || k);
        draft('【跨世传音与分身动向】' + (lastComm ? '回应最近传音「' + cut(lastComm, 60) + '」；' : '') + (activeAv.length ? '同步交代道果化身（' + activeAv.join('、') + '）暗线进展；' : '') + '请依现状续写并更新 /金手指/跨世传音与分身记录。');
      }, ch3Total ? 'zt-btn--pri' : '', '只填输入框，绝不自动发送'));

    return h('section', { class: 'zt-reconcile-bar', 'aria-label': '琥珀金三通道核销栏' },
      h('div', { class: 'zt-row' }, h('b', { style: 'color:var(--zt-gold)', text: '三通道核销台' }), h('span', { class: 'zt-dim zt-small', text: '实物进重宝/纯净源 · 能力入面板 · 传音与分身跨世留存（以下按钮仅填入输入框）' })),
      h('div', { class: 'zt-reconcile-grid' }, col1, col2, col3));
  }
  function renderMingpanDesk(st) {
    const traits = isObj(get(st, '主角.气运.词条', null)) ? get(st, '主角.气运.词条', {}) : {};
    const names = Object.keys(traits).filter((k) => isObj(traits[k]));
    if (!names.includes(state.ui.traitSel)) state.ui.traitSel = names[0] || '';
    const quota = traitQuota(st);
    const caiCount = names.filter((k) => traits[k].品阶 === '彩').length;
    const slotText = quota.sandbox ? (names.length + ' / 不限') : (names.length + ' / ' + quota.maxSlots);
    const caiText = quota.sandbox ? (caiCount + ' / 不限') : (caiCount + ' / ' + quota.maxCai);
    const head = h('div', { class: 'zt-mingpan-head' },
      h('div', { class: 'zt-astrolabe-frame' },
        h('img', { src: __ztArt("mingpan-astrolabe"), alt: '本命命盘二十八宿铜盘', decoding: 'async' }),
        h('span', { class: 'zt-astrolabe-badge', text: quota.bracket + ' · ' + slotText })),
      h('div', { class: 'zt-stack', style: 'flex:1;min-width:0' },
        h('div', { class: 'zt-row' }, chip('命盘境界档 · ' + quota.bracket, 'gold'), chip('槽位 ' + slotText, 'pri'), chip('彩阶 ' + caiText)),
        h('div', { class: 'zt-dim zt-small', text: '凡道 8 / 斩道·教主 10 / 圣道 12 / 极道·仙道 16 / 自由沙盒 不限' }),
        S(get(st, '主角.气运.结局', '')) ? h('div', { class: 'zt-small', text: '命盘总评：' + S(get(st, '主角.气运.结局', '')) }) : null));

    const list = h('div', { class: 'zt-mingpan-slots', role: 'list', 'aria-label': '本命命盘词条列表' });
    if (!names.length) {
      list.appendChild(h('div', { class: 'zt-empty', text: '本命命盘暂未铭刻词条。' }));
    } else {
      names.forEach((name) => {
        const t = traits[name];
        const tier = S(t.品阶) || '白';
        const meta = TIER_META[tier] || TIER_META.白;
        const pct = progressPctOf(t.进度);
        const sel = state.ui.traitSel === name;
        const isDoom = ['厄', '绝'].includes(tier) || isObj(t.死劫);
        const target = S(t.蜕变目标).trim();
        const card = h('button', {
          type: 'button', class: 'zt-trait-card' + (sel ? ' zt-sel' : ''), role: 'listitem',
          style: { '--zt-tier-art': 'url("' + meta.art + '")' },
          data: { tier, doom: isDoom ? 'true' : null },
          on: { click: () => { state.ui.traitSel = name; renderPanelBody(); } },
        },
        h('div', { class: 'zt-trait-plaque' },
          h('img', { src: meta.art, alt: meta.label, loading: 'lazy', decoding: 'async' }),
          h('span', { text: tier })),
        h('div', { class: 'zt-stack', style: 'gap:4px;min-width:0' },
          h('div', { class: 'zt-row' }, h('b', { text: name }), chip(meta.label, isDoom ? 'warn' : 'gold'), chip(S(t.状态) || '生效中'), t.自拟 ? chip('自拟', 'sec') : null),
          S(t.效果摘要) ? h('div', { class: 'zt-dim zt-small', text: S(t.效果摘要) }) : null,
          h('div', { class: 'zt-progress-track', title: '晋阶/化解进度：' + (S(t.进度) || '尚未起步') }, h('div', { class: 'zt-progress-fill', style: 'width:' + pct + '%' })),
          h('div', { class: 'zt-row zt-small' },
            h('span', { class: 'zt-dim', text: '进度：' + (S(t.进度) || '0%') }),
            target ? h('span', { style: 'color:var(--zt-gold)', text: '▸ 蜕变目标：【' + target + '】' }) : null),
          isObj(t.死劫) ? h('div', { class: 'zt-doom-scale' }, h('b', { text: '死劫裂碑' }), h('span', { text: (S(t.死劫.条件) || '待定') + ' · 劫兆' + (S(t.死劫.劫兆) || '未显') + (t.倒计时年数 != null ? ' · 余 ' + fmtNum(t.倒计时年数) + ' 载' : '') })) : null));
        list.appendChild(card);
      });
    }
    const selTrait = traits[state.ui.traitSel];
    let actionPanel = null;
    if (selTrait) {
      const selName = state.ui.traitSel;
      const tier = S(selTrait.品阶) || '白';
      const isBane = ['厄', '绝'].includes(tier) || isObj(selTrait.死劫);
      const cond = S(selTrait.化解或晋阶条件) || S(selTrait.死劫?.条件) || '按剧情因果契机';
      const target = S(selTrait.蜕变目标).trim();
      actionPanel = h('div', { class: 'zt-widget-box zt-gap' },
        h('div', { class: 'zt-row' }, h('b', { text: '当前选中 · ' + selName }), chip(S(selTrait.状态) || '生效中')),
        kv([['晋阶 / 化解条件', cond], ['蜕变目标', target || '圆满无缺 / 暂无预设'], ['当前进度', S(selTrait.进度) || '未推进']]),
        h('div', { class: 'zt-row' },
          !isBane ? btn('拟晋阶文牒', () => draft('【命盘晋阶推演 · ' + selName + '】本轮聚焦推进词条「' + selName + '」（条件：' + cond + '）。若已达标请将进度标为已达成并由脚本蜕变为' + (target ? '【' + target + '】' : '高一阶词条') + '，输出 <气运 action="晋阶"> 结算。'), 'zt-btn--pri', '只填输入框，绝不自动发送') : null,
          isBane ? btn('拟应劫文牒', () => draft('【命盘应劫化解 · ' + selName + '】正面迎向死劫「' + selName + '」（化解条件：' + cond + (selTrait.倒计时年数 != null ? '，余 ' + fmtNum(selTrait.倒计时年数) + ' 年' : '') + '）。请依真实战力推演破劫过程；若未真正达成条件切勿强改状态，输出 <气运 action="化解">。'), 'zt-btn--warn', '只填输入框，绝不自动发送') : null));
    }
    return plq('本命命盘活体演化台', '矿石玉牌 · 动态槽位与蜕变', head, list, actionPanel);
  }
  function renderGfWidget(meta, local, st, rawName) {
    const name = rawName || meta.name;
    const form = gfFormState(name);
    const bagKeys = Object.keys(isObj(st?.主角?.行囊重宝) ? st.主角.行囊重宝 : {});
    const curseList = asArr(st?.主角?.资源状态?.道伤与负面状态).map(S).filter(Boolean);
    const techList = asArr(st?.主角?.掌握秘术与宝术).map(S).filter(Boolean);
    const rosterList = Object.entries(isObj(st?.人物?.永久名册) ? st.人物.永久名册 : {}).map(([, r]) => S(r?.标准真名)).filter(Boolean);

    // 控件一：转盘竞拍台（#6 天机轮盘抽奖, #10 诸天奇珍暗拍行）
    if (meta.controlType === '转盘竞拍') {
      if (meta.id === 'gf-06') {
        const avail = N(local?.可抽取次数 ?? local?.可抽次数, 0);
        const curTier = ['凡道', '圣道', '极道'].includes(form.pool) ? form.pool : (['凡道', '圣道', '极道'].includes(local?.当前奖池档) ? local.当前奖池档 : '凡道');
        form.pool = curTier;
        const pity = isObj(local?.保底计数) ? local.保底计数 : { 凡道: 0, 圣道: 0, 极道: 0 };
        const poolRow = h('div', { class: 'zt-row', role: 'group', 'aria-label': '轮盘奖池档位' },
          ['凡道', '圣道', '极道'].map((tier) => btn(tier + '池（保底 ' + N(pity[tier], 0) + '/10）', () => { form.pool = tier; renderPanelBody(); }, curTier === tier ? 'zt-btn--on' : '')));
        const pull1 = btn('单抽一次', () => invokeGfAct(name, { 连抽: 1, 档位: curTier }, (sd, opId) => {
          const pend = sd?.金手指?.待入账;
          const reward = pend?.[name + '/' + opId] || pend?.[meta.name + '/' + opId] || (isObj(pend) ? Object.entries(pend).find(([k]) => k.endsWith('/' + opId))?.[1] : null);
          const curLocal = sd?.金手指?.[name] || sd?.金手指?.[meta.name] || {};
          if (reward?.物品) draft('【金手指入账】天机轮盘（' + curTier + '池）抽得「' + reward.物品 + '」×' + reward.数量 + '，请于本轮落入' + (reward.目标类型 === '纯净源' ? '纯净源储备' : '行囊重宝') + '。');
          else toast('轮盘已单抽：' + S(curLocal?.最近所得));
        }), 'zt-btn--pri');
        pull1.disabled = avail < 1;
        const pull5 = btn('五连豪抽', () => invokeGfAct(name, { 连抽: 5, 档位: curTier }, (sd) => {
          const curLocal = sd?.金手指?.[name] || sd?.金手指?.[meta.name] || {};
          toast('五连抽完成：' + S(curLocal?.最近所得));
          draft('【金手指入账】天机轮盘五连抽所得（' + S(curLocal?.最近所得) + '）已记入 /金手指/待入账，请在本轮逐项入账核销。');
        }), 'zt-btn--pri');
        pull5.disabled = avail < 5;
        return h('div', { class: 'zt-widget-box' },
          h('div', { class: 'zt-row' }, h('b', { text: '转盘竞拍台 · 轮盘抽奖' }), chip('可用 ' + avail + ' 抽', 'gold'), chip('累计已抽 ' + N(local?.抽取次数, 0))),
          poolRow,
          S(local?.最近所得) ? h('div', { class: 'zt-small', text: '最近所得：' + S(local.最近所得) }) : null,
          h('div', { class: 'zt-row' }, pull1, pull5));
      }
      // #10 诸天奇珍暗拍行
      const lots = asArr(local?.暗拍货架);
      if (form.consignPrice === undefined) form.consignPrice = '150';
      return h('div', { class: 'zt-widget-box' },
        h('div', { class: 'zt-row' }, h('b', { text: '转盘竞拍台 · 诸天奇珍暗拍行' }), chip('累计成交 ' + N(local?.累计成交, 0), 'gold'),
          btn('耗30斤源刷新货架', () => invokeGfAct(name, { 操作: '刷新' }), '')),
        h('div', { class: 'zt-widget-grid' }, lots.length ? lots.map((lot, idx) =>
          h('div', { class: 'zt-branch-card' },
            h('b', { text: S(lot?.物品) + ' ×' + N(lot?.数量, 1) }),
            h('span', { class: 'zt-dim zt-small', text: '标价 ' + fmtNum(N(lot?.标价, 100)) + ' 斤纯净源' }),
            btn('竞拍此珍', () => invokeGfAct(name, { 操作: '竞拍', 拍品索引: idx }), 'zt-btn--pri'))
        ) : h('div', { class: 'zt-dim zt-small', text: '本幕货架已拍空，可消耗 30 斤源刷新。' })),
        h('div', { class: 'zt-row zt-gap' },
          h('input', { class: 'zt-inp', type: 'text', placeholder: '寄售物品名称（可选下方重宝）', value: S(form.consignItem), on: { input: (e) => { form.consignItem = S(e.target.value); } } }),
          h('input', { class: 'zt-inp', type: 'number', min: '50', style: 'max-width:92px', placeholder: '估价斤数', value: S(form.consignPrice), on: { input: (e) => { form.consignPrice = S(e.target.value); } } }),
          btn('寄售换源', () => invokeGfAct(name, { 操作: '寄售', 物品: form.consignItem, 估价: N(form.consignPrice, 120) }), 'zt-btn--pri')),
        bagKeys.length ? h('div', { class: 'zt-chips' }, bagKeys.slice(0, 6).map((k) =>
          h('button', { type: 'button', class: 'zt-chip', on: { click: () => { form.consignItem = k; renderPanelBody(); } } }, k))) : null);
    }

    // 控件二：推演三选一台（#1, #2, #3, #5, #9, #13, #16）
    if (meta.controlType === '推演三选一') {
      if (meta.id === 'gf-01') {
        const branches = asArr(local?.待选分支);
        return h('div', { class: 'zt-widget-box' },
          h('div', { class: 'zt-row' }, h('b', { text: '推演三选一台 · 万古未来模拟器' }), chip('已推演 ' + N(local?.推演次数, 0) + ' 次', 'gold'),
            btn('耗100斤源推演三分支', () => invokeGfAct(name, {}), 'zt-btn--pri')),
          S(local?.最近推演) ? h('div', { class: 'zt-small zt-dim', text: S(local.最近推演) }) : null,
          branches.length ? h('div', { class: 'zt-widget-grid' }, branches.map((b, idx) =>
            h('div', { class: 'zt-branch-card' },
              h('div', { class: 'zt-row' }, chip(S(b?.路线) || '分支', 'gold'), chip(S(b?.类别) || '修为')),
              h('div', { class: 'zt-small', text: S(b?.摘要 || b) }),
              btn('择定此支入待兑现', () => invokeGfAct(name, { 选择: idx }), 'zt-btn--pri'))
          )) : h('div', { class: 'zt-dim zt-small', text: '点击上方按钮生成三条未来分支后，可在此择一固化。' }),
          btn('拟推演入戏文牒', () => draft('【万古未来模拟器】' + (S(local?.最近推演) || '请推演主角接下来一幕的三条命运分支与隐秘风险') + '，结论与兑现事项按变量脚本写入。'), '', '只填输入框'));
      }
      if (meta.id === 'gf-02') {
        const leads = asArr(local?.锁定矿脉);
        if (!form.costMode) form.costMode = '纯净源';
        return h('div', { class: 'zt-widget-box' },
          h('div', { class: 'zt-row' }, h('b', { text: '推演三选一台 · 源天寻龙鉴' }), chip('切涨加成第 ' + N(local?.切涨加成档, 0) + ' 档', 'gold'),
            btn('耗50斤源寻龙', () => invokeGfAct(name, { 消耗: '纯净源' }), 'zt-btn--pri'),
            btn('耗30点神力寻龙', () => invokeGfAct(name, { 消耗: '神力' }), '')),
          leads.length ? h('div', { class: 'zt-widget-grid' }, leads.map((l) =>
            h('div', { class: 'zt-branch-card' }, h('span', { class: 'zt-small', text: S(l) }),
              btn('拟探脉切石文牒', () => draft('【源天寻龙鉴】依天鉴锁定矿脉「' + S(l) + '」前往勘测切石，请按当前源术品阶与切涨加成推演结果。')))
          )) : h('div', { class: 'zt-dim zt-small', text: '催动源天寻龙鉴后，将锁定三处奇石/源眼方位供择选。' }));
      }
      if (meta.id === 'gf-03') {
        return h('div', { class: 'zt-widget-box' },
          h('div', { class: 'zt-row' }, h('b', { text: '推演三选一台 · 天机因果账簿' }), chip('测算 ' + N(local?.测算次数, 0) + ' 次', 'gold')),
          h('div', { class: 'zt-row' },
            h('input', { class: 'zt-inp', type: 'text', placeholder: '输入测算目标（章号 / 人物 / 改命事件）', value: S(form.target), on: { input: (e) => { form.target = S(e.target.value); } } }),
            btn('量化因果反噬', () => invokeGfAct(name, { 目标: form.target }), 'zt-btn--pri')),
          S(local?.风险评估) ? h('div', { class: 'zt-small', text: S(local.风险评估) }) : null,
          asArr(local?.死劫预警表).length ? h('div', { class: 'zt-chips' }, asArr(local.死劫预警表).map((w) => chip(S(w), 'warn'))) : null,
          btn('拟避劫账簿文牒', () => draft('【天机因果账簿】核对测算「' + (S(local?.风险评估) || '本轮改命风险') + '」，请给出稳妥避劫路线而不提前剧透未到纪元。')));
      }
      if (meta.id === 'gf-05') {
        if (!form.dreamEra) form.dreamEra = 'E0';
        const insights = asArr(local?.待选感悟);
        return h('div', { class: 'zt-widget-box' },
          h('div', { class: 'zt-row' }, h('b', { text: '推演三选一台 · 大梦万古轮回镜' }), chip('骨龄消耗 0 载', 'pri'), chip('入梦 ' + N(local?.入梦次数, 0) + ' 次', 'gold')),
          h('div', { class: 'zt-row' },
            h('select', { class: 'zt-inp', 'aria-label': '选择古史纪元', on: { change: (e) => { form.dreamEra = S(e.target.value); } } },
              ERAS.map((e) => { const o = h('option', { value: e.id, text: e.code + '纪元' }); if (form.dreamEra === e.id) o.selected = true; return o; })),
            btn('入梦历练古史', () => invokeGfAct(name, { 纪元: form.dreamEra }), 'zt-btn--pri')),
          insights.length ? h('div', { class: 'zt-widget-grid' }, insights.map((ins) =>
            h('div', { class: 'zt-branch-card' }, h('span', { class: 'zt-small', text: S(ins) }),
              btn('拟入梦悟法文牒', () => draft('【大梦万古轮回镜】梦入' + (ERA_MAP[form.dreamEra]?.code || '') + '纪元古史参悟「' + S(ins) + '」，现实骨龄零消耗，醒后请落入待兑现感悟。')))
          )) : null);
      }
      if (meta.id === 'gf-09') {
        const curAct = S(get(st, '时空.当前幕', '')).split(' ')[0] || S(get(st, '时空.当前章号', ''));
        return h('div', { class: 'zt-widget-box' },
          h('div', { class: 'zt-row' }, h('b', { text: '推演三选一台 · 万古名场面打卡' }), chip('已打卡 ' + asArr(local?.已打卡幕次).length + ' 幕', 'gold')),
          h('div', { class: 'zt-row' },
            h('input', { class: 'zt-inp', type: 'text', placeholder: '幕次标识（默认：' + (cleanActTitle(get(st,'时空.当前幕','')) || '当前幕') + '）', value: S(form.actId), on: { input: (e) => { form.actId = S(e.target.value); } } }),
            btn('名场面天道打卡', () => invokeGfAct(name, { 幕ID: form.actId || curAct }), 'zt-btn--pri')),
          asArr(local?.打卡奖励录).length ? h('div', { class: 'zt-chips' }, asArr(local.打卡奖励录).map((r) => chip(S(r), 'gold'))) : null);
      }
      if (meta.id === 'gf-13') {
        return h('div', { class: 'zt-widget-box' },
          h('div', { class: 'zt-row' }, h('b', { text: '推演三选一台 · 万道顿悟菩提台' }), chip('悟道余幕 ' + N(local?.悟道剩余幕, 0), 'gold'), chip(N(local?.顿悟倍率, 3) + ' 倍悟道')),
          h('div', { class: 'zt-row' },
            h('input', { class: 'zt-inp', type: 'text', placeholder: '输入观摩招式（如：斗字秘 / 鲲鹏法）', value: S(form.move), on: { input: (e) => { form.move = S(e.target.value); } } }),
            btn(N(local?.悟道剩余幕, 0) > 0 ? '逆推偷师（免源）' : '耗80斤源开台偷师', () => invokeGfAct(name, { 观摩招式: form.move || '观战逆推古经宝术' }), 'zt-btn--pri')),
          asArr(local?.已偷师录).length ? h('div', { class: 'zt-chips' }, asArr(local.已偷师录).map((x) => chip(S(x), 'pri'))) : null);
      }
      // #16 红尘百炼心魔劫台
      const foes = ['荒', '叶凡', '无始', '狠人', '虚空', '太皇'];
      const cleared = asArr(local?.已破帝印);
      if (!form.foe) form.foe = foes[0];
      return h('div', { class: 'zt-widget-box' },
        h('div', { class: 'zt-row' }, h('b', { text: '推演三选一台 · 红尘百炼心魔劫台' }), chip('已破帝印 ' + cleared.length + '/6', 'gold')),
        h('div', { class: 'zt-row' }, foes.map((f) =>
          btn(f + (cleared.includes(f) ? ' ✓' : ''), () => { form.foe = f; renderPanelBody(); }, form.foe === f ? 'zt-btn--on' : ''))),
        h('div', { class: 'zt-row' },
          btn('召唤「' + form.foe + '」同境烙印死战', () => invokeGfAct(name, { 对手: form.foe }), 'zt-btn--pri'),
          btn('拟试炼战帖文牒', () => draft('【红尘百炼心魔劫台】于识海召唤少年「' + form.foe + '」同境烙印生死对决，首通请落入极境突破感悟。'))));
    }

    // 控件三：槽位灌注合成台（#4, #7, #8, #11, #12, #14, #15）
    if (meta.controlType === '槽位灌注合成') {
      if (meta.id === 'gf-04') {
        return h('div', { class: 'zt-widget-box' },
          h('div', { class: 'zt-row' }, h('b', { text: '槽位灌注合成台 · 周天星斗推演盘' }), chip('可用推演点 ' + N(local?.推演点数, 0), 'gold'), chip('已耗 ' + N(local?.已耗点数, 0))),
          h('div', { class: 'zt-row' },
            h('input', { class: 'zt-inp', type: 'text', placeholder: '残经 / 阵眼目标（如：道经轮海残卷）', value: S(form.scripture || local?.在研母经), on: { input: (e) => { form.scripture = S(e.target.value); } } }),
            btn('灌注推演（1点或50斤源）', () => invokeGfAct(name, { 残经: form.scripture || local?.在研母经 || '周天残经补全' }), 'zt-btn--pri')),
          asArr(local?.阵眼拆解录).length ? h('div', { class: 'zt-chips' }, asArr(local.阵眼拆解录).slice(-8).map((x) => chip(S(x)))) : null);
      }
      if (meta.id === 'gf-07') {
        if (!Array.isArray(form.mats)) form.mats = [];
        const toggleMat = (m) => { form.mats = form.mats.includes(m) ? form.mats.filter((x) => x !== m) : [...form.mats, m]; renderPanelBody(); };
        const pool = Array.from(new Set([...bagKeys, '古兽残骨', '残缺灵铁', '杂血丹渣']));
        return h('div', { class: 'zt-widget-box' },
          h('div', { class: 'zt-row' }, h('b', { text: '槽位灌注合成台 · 大道造化熔炉' }), chip('鼎火：' + (S(local?.鼎火品阶) || '凡火'), 'gold'), chip('已选原料 ' + form.mats.length + ' 份')),
          h('div', { class: 'zt-chips' }, pool.map((m) =>
            h('button', { type: 'button', class: 'zt-chip' + (form.mats.includes(m) ? ' zt-on' : ''), on: { click: () => toggleMat(m) } }, m))),
          h('div', { class: 'zt-row' },
            h('input', { class: 'zt-inp', type: 'text', placeholder: '额外填入原料（逗号分隔）', value: S(form.extraMats), on: { input: (e) => { form.extraMats = S(e.target.value); } } }),
            btn('投入三足鼎提纯', () => {
              const extra = S(form.extraMats).split(/[、,，\s]+/).filter(Boolean);
              invokeGfAct(name, { 原料: [...form.mats, ...extra] }, () => { form.mats = []; form.extraMats = ''; toast('大道造化熔炉炼成宝物，已记入待入账'); });
            }, 'zt-btn--pri')),
          asArr(local?.成品记录).length ? h('div', { class: 'zt-chips' }, asArr(local.成品记录).map((p) => chip(S(p), 'pri'))) : null);
      }
      if (meta.id === 'gf-08') {
        const slots = Math.max(1, N(local?.药田槽数, 3));
        const plants = asArr(local?.在栽灵植);
        return h('div', { class: 'zt-widget-box' },
          h('div', { class: 'zt-row' }, h('b', { text: '槽位灌注合成台 · 昆仑仙珍百草园' }), chip(plants.length + ' / ' + slots + ' 药田', 'gold'), chip('累计收获 ' + N(local?.累计收获, 0))),
          h('div', { class: 'zt-plot-grid' }, Array.from({ length: slots }, (_, idx) => {
            const p = plants[idx];
            if (!p) return h('div', { class: 'zt-plot-card' }, h('b', { class: 'zt-dim', text: '第 ' + (idx + 1) + ' 畦 · 空田' }), h('span', { class: 'zt-small zt-dim', text: '可播种灵药' }));
            const pct = clamp(N(p?.成熟度, 0), 0, 100);
            return h('div', { class: 'zt-plot-card' },
              h('b', { text: S(p?.名称 || p) }),
              h('div', { class: 'zt-progress-track' }, h('div', { class: 'zt-progress-fill', style: 'width:' + pct + '%' })),
              h('span', { class: 'zt-small zt-dim', text: '成熟度 ' + pct + '%' }));
          })),
          h('div', { class: 'zt-row' },
            h('input', { class: 'zt-inp', type: 'text', placeholder: '灵植名（如：悟道茶嫩枝）', value: S(form.herb), on: { input: (e) => { form.herb = S(e.target.value); } } }),
            btn('播种灵植', () => invokeGfAct(name, { 操作: '播种', 灵植: form.herb || '百年灵药' }), 'zt-btn--pri'),
            btn('耗50斤源催熟', () => invokeGfAct(name, { 操作: '催熟' }), ''),
            btn('采收成熟丹果', () => invokeGfAct(name, { 操作: '采收' }), 'zt-btn--pri')));
      }
      if (meta.id === 'gf-11') {
        const pts = N(local?.可用道果点, 0);
        const tracks = [['单秘境极境', '拔高单一秘境战力与极境根基'], ['源术场域', '精进源天勘脉与杀阵场域'], ['秘术重数', '推升宝术九秘感悟重数'], ['血脉浓度', '激发先祖祖血共鸣浓度']];
        return h('div', { class: 'zt-widget-box' },
          h('div', { class: 'zt-row' }, h('b', { text: '槽位灌注合成台 · 道果破限加点' }), chip('可用道果点 ' + pts, pts > 0 ? 'gold' : ''), chip('已用 ' + N(local?.已用道韵点, 0) + ' / 已获 ' + N(local?.已获道韵点, 0))),
          h('div', { class: 'zt-widget-grid' }, tracks.map(([trk, tip]) => {
            const b = btn('+1 灌注', () => invokeGfAct(name, { 方向: trk }), 'zt-btn--pri');
            b.disabled = pts < 1;
            return h('div', { class: 'zt-branch-card' },
              h('div', { class: 'zt-row' }, h('b', { text: trk }), chip('第 ' + N(local?.[trk], 0) + ' 重', 'pri')),
              h('div', { class: 'zt-small zt-dim', text: tip }),
              b);
          })));
      }
      if (meta.id === 'gf-12') {
        const pool = asArr(local?.暂存词条池);
        if (!form.tier) form.tier = '紫';
        return h('div', { class: 'zt-widget-box' },
          h('div', { class: 'zt-row' }, h('b', { text: '槽位灌注合成台 · 天命词条掠夺与赐福' }), chip('掠夺 ' + N(local?.掠夺次数, 0)), chip('赐福 ' + N(local?.赐福次数, 0))),
          h('div', { class: 'zt-row' },
            h('input', { class: 'zt-inp', type: 'text', placeholder: '词条名（剥离宿敌所得）', value: S(form.traitName), on: { input: (e) => { form.traitName = S(e.target.value); } } }),
            h('select', { class: 'zt-inp', on: { change: (e) => { form.tier = S(e.target.value); } } }, ['白', '黄', '紫', '红', '金', '彩'].map((t) => { const o = h('option', { value: t, text: t + '阶' }); if (form.tier === t) o.selected = true; return o; })),
            btn('剥离暂存', () => invokeGfAct(name, { 操作: '掠夺', 词条名: form.traitName || '宿敌战意词条', 品阶: form.tier, 效果: form.traitEffect }), 'zt-btn--pri')),
          pool.length ? h('div', { class: 'zt-widget-grid' }, pool.map((it, idx) =>
            h('div', { class: 'zt-branch-card' },
              h('div', { class: 'zt-row' }, h('b', { text: S(it?.词条名) }), chip(S(it?.品阶) + '阶', 'gold')),
              h('div', { class: 'zt-small zt-dim', text: S(it?.效果摘要) }),
              h('div', { class: 'zt-row' },
                btn('纳入己盘', () => invokeGfAct(name, { 操作: '纳盘', 索引: idx }), 'zt-btn--pri'),
                btn('赐福门徒', () => invokeGfAct(name, { 操作: '赐福', 对象: form.giftTarget || rosterList[0] || '道侣门徒', 词条名: it?.词条名 }), ''))))) : h('div', { class: 'zt-dim zt-small', text: '暂存词条池为空，击败宿敌后可先剥离暂存。' }),
          h('div', { class: 'zt-row' },
            h('input', { class: 'zt-inp', type: 'text', placeholder: '赐福对象（道侣/门徒）', value: S(form.giftTarget), on: { input: (e) => { form.giftTarget = S(e.target.value); } } })));
      }
      if (meta.id === 'gf-14') {
        const pct = clamp(N(local?.道胎孕育度, 0), 0, 100);
        return h('div', { class: 'zt-widget-box' },
          h('div', { class: 'zt-row' }, h('b', { text: '槽位灌注合成台 · 斩尸涅槃蜕变炉' }), chip('已蜕变 ' + N(local?.蜕变世数, 0) + ' 世', 'gold'), chip('道胎孕育 ' + pct + '%', 'pri')),
          h('div', { class: 'zt-progress-track' }, h('div', { class: 'zt-progress-fill', style: 'width:' + pct + '%' })),
          curseList.length ? h('div', { class: 'zt-chips' }, curseList.map((c) => h('button', { type: 'button', class: 'zt-chip', on: { click: () => { form.curse = c; renderPanelBody(); } } }, c))) : null,
          h('div', { class: 'zt-row' },
            h('input', { class: 'zt-inp', type: 'text', placeholder: '待剥离恶疾（折仙咒/黑血/道伤）', value: S(form.curse || curseList[0]), on: { input: (e) => { form.curse = S(e.target.value); } } }),
            btn('耗120斤源剥离蜕变', () => invokeGfAct(name, { 恶疾: form.curse || curseList[0] || '旧躯道伤暗患' }), 'zt-btn--pri')));
      }
      // #15 诸天法相共鸣碑
      if (!Array.isArray(form.laws)) form.laws = [];
      const toggleLaw = (l) => { form.laws = form.laws.includes(l) ? form.laws.filter((x) => x !== l) : [...form.laws, l]; renderPanelBody(); };
      const phenom = S(get(st, '主角.体质.异象', '')).trim();
      const lawPool = Array.from(new Set([...(phenom ? [phenom] : []), ...techList, '苦海种青莲', '仙王临九天', '鲲鹏极速']));
      return h('div', { class: 'zt-widget-box' },
        h('div', { class: 'zt-row' }, h('b', { text: '槽位灌注合成台 · 诸天法相共鸣碑' }), chip('已选法则 ' + form.laws.length + ' 项', 'gold'), S(local?.复合法相名) ? chip('现存：' + S(local.复合法相名), 'pri') : null),
        h('div', { class: 'zt-chips' }, lawPool.map((l) => h('button', { type: 'button', class: 'zt-chip' + (form.laws.includes(l) ? ' zt-on' : ''), on: { click: () => toggleLaw(l) } }, l))),
        h('div', { class: 'zt-row' },
          h('input', { class: 'zt-inp', type: 'text', placeholder: '自定义复合法相名（可选）', value: S(form.fusedName), on: { input: (e) => { form.fusedName = S(e.target.value); } } }),
          btn('熔铸复合法相（≥2项）', () => invokeGfAct(name, { 原料法则: form.laws, 法相名: form.fusedName }, () => { form.laws = []; toast('复合法相已推入待兑现'); }), 'zt-btn--pri')));
    }

    // 控件四：传音敕封台（#17, #18, #19, #20, #21, #22）
    if (meta.controlType === '传音敕封') {
      if (meta.id === 'gf-17') {
        const logs = asArr(local?.群中留痕);
        return h('div', { class: 'zt-widget-box' },
          h('div', { class: 'zt-row' }, h('b', { text: '传音敕封台 · 诸天岁月映照群' }), chip('防高原剧透锁已启', 'pri'), chip('活跃群友 ' + asArr(local?.活跃群友).length)),
          asArr(local?.活跃群友).length ? h('div', { class: 'zt-chips' }, asArr(local.活跃群友).map((u) => chip(S(u), 'gold'))) : null,
          h('div', { class: 'zt-comm-log' }, logs.length ? logs.slice(-10).map((l) => h('div', { text: S(l) })) : h('div', { class: 'zt-dim', text: '铜碑映照尚静，发一句传音唤醒诸纪元群友。' })),
          h('div', { class: 'zt-row' },
            h('input', { class: 'zt-inp', type: 'text', placeholder: '向诸天映照群传音留言…', value: S(form.msg), on: { input: (e) => { form.msg = S(e.target.value); } } }),
            btn('铜碑传音', () => invokeGfAct(name, { 留言: form.msg }, () => { form.msg = ''; toast('铜碑传音已发并收到群友回响'); }), 'zt-btn--pri')));
      }
      if (meta.id === 'gf-18') {
        const avs = asArr(local?.活跃化身);
        return h('div', { class: 'zt-widget-box' },
          h('div', { class: 'zt-row' }, h('b', { text: '传音敕封台 · 岁月道果化身' }), chip('活跃 ' + avs.length + ' / 上限 ' + N(local?.分身上限, 1), 'gold')),
          avs.length ? h('div', { class: 'zt-widget-grid' }, avs.map((a) =>
            h('div', { class: 'zt-branch-card' },
              h('b', { text: S(a?.名号) + (a?.马甲 && a.马甲 !== a.名号 ? '（马甲：' + S(a.马甲) + '）' : '') }),
              h('div', { class: 'zt-small zt-dim', text: [S(a?.体系), S(a?.当前境界), S(a?.所在地点)].filter(Boolean).join(' · ') }),
              h('div', { class: 'zt-row' },
                btn('收回反哺', () => invokeGfAct(name, { 操作: '收回', 名号: a?.名号 }), 'zt-btn--pri'),
                btn('断尾自爆', () => invokeGfAct(name, { 操作: '断尾', 名号: a?.名号 }), 'zt-btn--warn'))))) : h('div', { class: 'zt-dim zt-small', text: '尚无活跃次身，可分化一具马甲化身探险。' }),
          h('div', { class: 'zt-row' },
            h('input', { class: 'zt-inp', type: 'text', placeholder: '化身名号', value: S(form.avName), on: { input: (e) => { form.avName = S(e.target.value); } } }),
            h('input', { class: 'zt-inp', type: 'text', placeholder: '外部马甲 / 地点', value: S(form.avPlace), on: { input: (e) => { form.avPlace = S(e.target.value); } } }),
            btn('分化化身', () => invokeGfAct(name, { 操作: '分化', 名号: form.avName || '玄影化身', 马甲: form.avName || '无名散修', 地点: form.avPlace }), 'zt-btn--pri')));
      }
      if (meta.id === 'gf-19') {
        const list = asArr(local?.封神录);
        return h('div', { class: 'zt-widget-box' },
          h('div', { class: 'zt-row' }, h('b', { text: '传音敕封台 · 天庭封神敕令榜' }), chip('名额 ' + list.length + ' / ' + N(local?.敕封名额, 3), 'gold'), chip('气运加成 +' + N(local?.气运加成, 0), 'pri')),
          list.length ? h('div', { class: 'zt-chips' }, list.map((x) => chip(S(x?.对象) + ' · ' + S(x?.神职), 'gold'))) : null,
          rosterList.length ? h('div', { class: 'zt-chips' }, rosterList.slice(0, 6).map((r) => h('button', { type: 'button', class: 'zt-chip', on: { click: () => { form.target = r; renderPanelBody(); } } }, r))) : null,
          h('div', { class: 'zt-row' },
            h('input', { class: 'zt-inp', type: 'text', placeholder: '受封道侣/追随者姓名', value: S(form.target), on: { input: (e) => { form.target = S(e.target.value); } } }),
            h('input', { class: 'zt-inp', type: 'text', placeholder: '神职封号（如：护法星君）', value: S(form.title), on: { input: (e) => { form.title = S(e.target.value); } } }),
            btn('降榜敕封', () => invokeGfAct(name, { 对象: form.target, 神职: form.title || '护法星君' }), 'zt-btn--pri')));
      }
      if (meta.id === 'gf-20') {
        if (!form.style) form.style = S(local?.残魂风格) || '上古剑仙';
        const used = local?.挡劫已用 === true;
        const guardBtn = btn(used ? '挡劫灵性已燃尽' : '燃魂挡劫一次', () => invokeGfAct(name, { 操作: '燃魂挡劫', 劫名: form.calamity || '绝境死劫' }), 'zt-btn--warn');
        guardBtn.disabled = used;
        return h('div', { class: 'zt-widget-box' },
          h('div', { class: 'zt-row' }, h('b', { text: '传音敕封台 · 护道残魂寄宿戒' }), chip('残魂：' + (S(local?.残魂尊号) || S(local?.残魂风格) || '上古剑仙'), 'gold'), chip('灵性 ' + N(local?.护道点数, 100) + ' 点', 'pri')),
          h('div', { class: 'zt-row' },
            h('select', { class: 'zt-inp', on: { change: (e) => { form.style = S(e.target.value); } } }, ['上古剑仙', '九天女仙', '太古凶兽残灵', '儒门老宗师'].map((stStyle) => { const o = h('option', { value: stStyle, text: stStyle }); if (form.style === stStyle) o.selected = true; return o; })),
            h('input', { class: 'zt-inp', type: 'text', placeholder: '尊号（可选）', value: S(form.soulTitle), on: { input: (e) => { form.soulTitle = S(e.target.value); } } }),
            btn('择魂定灵', () => invokeGfAct(name, { 操作: '择魂', 风格: form.style, 尊号: form.soulTitle || form.style }), '')),
          h('div', { class: 'zt-row' },
            h('input', { class: 'zt-inp', type: 'text', placeholder: '向古戒残魂请教何事？', value: S(form.question), on: { input: (e) => { form.question = S(e.target.value); } } }),
            btn('请教指点 (-20灵性)', () => invokeGfAct(name, { 操作: '指点', 问题: form.question }), 'zt-btn--pri'),
            guardBtn));
      }
      if (meta.id === 'gf-21') {
        const anchors = isObj(st?.金手指?.跨世传音与分身记录?.遗泽锚点) ? Object.entries(st.金手指.跨世传音与分身记录.遗泽锚点) : [];
        const canOpen = anchors.some(([, a]) => a?.状态 === '可启封');
        const openBtn = btn('启封跨世锚点', () => invokeGfAct(name, { 操作: '启封' }), 'zt-btn--pri');
        openBtn.disabled = !canOpen;
        return h('div', { class: 'zt-widget-box' },
          h('div', { class: 'zt-row' }, h('b', { text: '传音敕封台 · 纪元信标锚点仪' }), chip('信标数 ' + Math.max(asArr(local?.信标列表).length, anchors.length), 'gold'), chip('复利倍率 ×' + N(local?.跨世倍率, 1))),
          h('div', { class: 'zt-row' },
            h('input', { class: 'zt-inp', type: 'text', placeholder: '埋藏内容摘要（密诏/古经/重器）', value: S(form.buryContent), on: { input: (e) => { form.buryContent = S(e.target.value); } } }),
            h('input', { class: 'zt-inp', type: 'number', min: '0', style: 'max-width:96px', placeholder: '投入源石斤数', value: S(form.burySrc ?? '100'), on: { input: (e) => { form.burySrc = S(e.target.value); } } }),
            btn('埋藏纪元信标', () => invokeGfAct(name, { 操作: '埋藏', 埋藏内容: form.buryContent || '护道密诏与源藏', 源石投入: N(form.burySrc, 100) }), 'zt-btn--pri'),
            openBtn),
          anchors.length ? h('div', { class: 'zt-chips' }, anchors.map(([k, a]) => chip(cut(S(a?.内容摘要) || k, 14) + ' · ' + S(a?.状态), a?.状态 === '可启封' ? 'gold' : ''))) : null);
      }
      // #22 众生愿力香火鼎
      return h('div', { class: 'zt-widget-box' },
        h('div', { class: 'zt-row' }, h('b', { text: '传音敕封台 · 众生愿力香火鼎' }), chip('愿力池 ' + N(local?.愿力池, 0), 'gold'), chip('念身：' + (S(local?.信仰念身态) || '未凝'), 'pri')),
        asArr(local?.庇护疆域).length ? h('div', { class: 'zt-chips' }, asArr(local.庇护疆域).map((l) => chip('庇护 · ' + S(l)))) : null,
        h('div', { class: 'zt-row' },
          h('input', { class: 'zt-inp', type: 'text', placeholder: '庇护疆域名称', value: S(form.land), on: { input: (e) => { form.land = S(e.target.value); } } }),
          btn('庇护聚愿 (+50)', () => invokeGfAct(name, { 操作: '聚愿', 疆域: form.land }), 'zt-btn--pri'),
          btn('洗练业力 (-50)', () => invokeGfAct(name, { 操作: '洗练业力' }), ''),
          btn('抵挡诡异 (-50)', () => invokeGfAct(name, { 操作: '抵挡诡异' }), ''),
          btn('凝练信仰念身 (-100)', () => invokeGfAct(name, { 操作: '凝练念身' }), 'zt-btn--pri')));
    }

    // 控件五：自定义动作台（#23 无字天书·自定义金手指铸造台）
    if (form.cName === undefined) form.cName = S(local?.自定名称);
    if (form.cCost === undefined) form.cCost = S(local?.消耗规则) || '消耗五十斤纯净源';
    if (form.cMech === undefined) form.cMech = S(local?.核心机制);
    if (form.cType === undefined) form.cType = S(local?.回报类型) || '实物待入账';
    const forged = local?.已铸造 === true && S(local?.自定名称).trim() !== '';
    return h('div', { class: 'zt-widget-box' },
      h('div', { class: 'zt-row' }, h('b', { text: '自定义动作台 · 无字天书铸造台' }), forged ? chip('已铸：' + S(local.自定名称), 'gold') : chip('待铸造', 'warn'), chip('触发 ' + N(local?.触发次数, 0) + ' 次')),
      h('div', { class: 'zt-widget-grid' },
        h('label', { class: 'zt-stack' }, h('span', { class: 'zt-small zt-dim', text: '自定法器名称' }),
          h('input', { class: 'zt-inp', type: 'text', placeholder: '例如：太初签筒 / 轮回药鼎', value: form.cName, on: { input: (e) => { form.cName = S(e.target.value); } } })),
        h('label', { class: 'zt-stack' }, h('span', { class: 'zt-small zt-dim', text: '消耗规则' }),
          h('input', { class: 'zt-inp', type: 'text', placeholder: '例如：每幕耗五十斤纯净源', value: form.cCost, on: { input: (e) => { form.cCost = S(e.target.value); } } })),
        h('label', { class: 'zt-stack' }, h('span', { class: 'zt-small zt-dim', text: '核心机制' }),
          h('input', { class: 'zt-inp', type: 'text', placeholder: '例如：签出古经残页或避劫提示', value: form.cMech, on: { input: (e) => { form.cMech = S(e.target.value); } } })),
        h('label', { class: 'zt-stack' }, h('span', { class: 'zt-small zt-dim', text: '回报路由通道' }),
          h('select', { class: 'zt-inp', on: { change: (e) => { form.cType = S(e.target.value); } } },
            ['实物待入账', '能力待兑现', '跨世传音分身'].map((rt) => { const o = h('option', { value: rt, text: rt }); if (form.cType === rt) o.selected = true; return o; })))),
      h('div', { class: 'zt-row' },
        btn(forged ? '重铸无字天书' : '铸造无字天书', () => invokeGfAct(name, { 操作: '铸造', 自定名称: form.cName, 消耗规则: form.cCost, 核心机制: form.cMech, 回报类型: form.cType }), 'zt-btn--pri')),
      forged ? h('div', { class: 'zt-row zt-gap' },
        h('input', { class: 'zt-inp', type: 'text', placeholder: local.回报类型 === '实物待入账' ? '产出物品名' : local.回报类型 === '能力待兑现' ? '兑现目标名（经文/词条/修为）' : '传音或记录摘要', value: S(form.triggerNote), on: { input: (e) => { form.triggerNote = S(e.target.value); } } }),
        btn('发动「' + S(local.自定名称) + '」', () => invokeGfAct(name, {
          操作: '发动',
          产物名: form.triggerNote || (S(local.自定名称) + '造化所得'),
          目标名: form.triggerNote || (S(local.自定名称) + '秘效'),
          说明: form.triggerNote || S(local.核心机制),
        }), 'zt-btn--pri'),
        btn('拟发动文牒', () => draft('【无字天书 · ' + S(local.自定名称) + '】依消耗「' + S(local.消耗规则) + '」发动机制「' + S(local.核心机制) + '」，回报走「' + S(local.回报类型) + '」通道核销。'), '', '只填输入框')) : null,
      asArr(local?.近期记录).length ? h('div', { class: 'zt-chips' }, asArr(local.近期记录).slice(-6).map((r) => chip(S(r)))) : null);
  }
  function renderGfAltar(st) {
    const enabledRaw = asArr(get(st, '命数.已启用金手指', [])).map(S).filter(Boolean);
    const gfObj = isObj(st?.金手指) ? st.金手指 : {};
    const extraKeys = Object.keys(gfObj).filter((k) => !['待入账', '待兑现', '跨世传音与分身记录'].includes(k));
    const enabled = Array.from(new Set([...enabledRaw, ...extraKeys]));
    const activeItems = enabled.map((rawName) => {
      const meta = gfCatalogOf(rawName) || { id: 'gf-custom', name: rawName, lineage: '自定义', controlType: '自定义动作', art: __ztArt("gf-custom"), costNote: '', summary: '已启用法器' };
      return { rawName, meta };
    });
    if (!activeItems.length) {
      return plq('切换式金手指法器祭坛', '五套真交互控件 · 22 + 1 尊',
        h('div', { class: 'zt-empty' },
          h('div', { text: '当前未启用任何金手指法器（stat_data.金手指 保持零字段、零 Token 占用）。' }),
          h('div', { class: 'zt-gap' }, btn('打开开关抽屉启用法器', () => { state.ui.destinyDrawerOpen = true; renderPanelBody(); }, 'zt-btn--pri'))));
    }
    if (!activeItems.some((x) => x.rawName === state.ui.gfSel)) state.ui.gfSel = activeItems[0].rawName;
    const lineagesPresent = Array.from(new Set(activeItems.map((x) => x.meta.lineage)));
    if (state.ui.gfLineage !== '全部' && !lineagesPresent.includes(state.ui.gfLineage)) state.ui.gfLineage = '全部';
    const filteredItems = state.ui.gfLineage === '全部' ? activeItems : activeItems.filter((x) => x.meta.lineage === state.ui.gfLineage);
    const filterRow = activeItems.length > 4 && lineagesPresent.length > 1
      ? h('div', { class: 'zt-gf-filter-row', role: 'group', 'aria-label': '法脉分流筛选' },
        ['全部', ...lineagesPresent].map((ln) => h('button', {
          type: 'button', class: 'zt-chip' + (state.ui.gfLineage === ln ? ' zt-on' : ''),
          on: { click: () => { state.ui.gfLineage = ln; renderPanelBody(); } },
        }, ln)))
      : null;
    const tabs = h('div', { class: 'zt-gf-tabs', role: 'tablist', 'aria-label': '已启用金手指法器切换' },
      filteredItems.map(({ rawName, meta }) =>
        h('button', {
          type: 'button', role: 'tab', 'aria-selected': String(state.ui.gfSel === rawName),
          class: 'zt-gf-tab' + (state.ui.gfSel === rawName ? ' zt-sel' : ''),
          title: meta.lineage + ' · ' + meta.controlType,
          on: { click: () => { state.ui.gfSel = rawName; renderPanelBody(); } },
        }, h('img', { src: meta.art, alt: meta.name, decoding: 'async' }),
        h('div', { class: 'zt-stack', style: 'gap:1px;min-width:0' },
          h('span', { text: rawName }),
          h('small', { class: 'zt-dim', style: 'font-size:.76em', text: meta.lineage })))));

    const cur = activeItems.find((x) => x.rawName === state.ui.gfSel) || filteredItems[0] || activeItems[0];
    const local = isObj(gfObj[cur.rawName]) ? gfObj[cur.rawName] : {};
    const stage = h('div', { class: 'zt-gf-stage', role: 'tabpanel' },
      h('div', { class: 'zt-gf-stage-head' },
        h('div', { class: 'zt-gf-pedestal' }, h('img', { src: cur.meta.art, alt: cur.meta.name, decoding: 'async' })),
        h('div', { class: 'zt-stack', style: 'gap:5px' },
          h('div', { class: 'zt-row' }, h('b', { style: 'font-size:1.18em', text: cur.rawName }), chip(cur.meta.lineage, 'pri'), chip(cur.meta.controlType, 'gold')),
          h('div', { class: 'zt-small zt-dim', text: cur.meta.summary }),
          cur.meta.costNote ? h('div', { class: 'zt-small', style: 'color:var(--zt-gold)', text: '催动规则：' + cur.meta.costNote }) : null)),
      renderGfWidget(cur.meta, local, st, cur.rawName),
      h('details', { class: 'zt-karma-more' },
        h('summary', { text: '查看原始流水与字段（/金手指/' + cur.rawName + '）' }),
        Object.keys(local).length ? extValue(local, 0) : h('div', { class: 'zt-dim zt-small', text: '已启用，尚未产生动作流水。' })));

    return plq('切换式金手指法器祭坛', activeItems.length + ' 尊已启 · 实操写入 / 待核销', filterRow, tabs, stage);
  }
  function renderExtTab(root) {
    const st = state.stat;
    addCls(root, 'zt-body--destiny');
    const ms = isObj(st?.命数) ? st.命数 : {};
    const coreName = S(ms.叙事核心) || '红尘争渡';
    const subCoreName = S(ms.副叙事核心) && S(ms.副叙事核心) !== coreName ? S(ms.副叙事核心) : '';
    const motif = normMotif(ms.自定义母题);
    const enabledGfs = asArr(ms.已启用金手指).map(S).filter(Boolean);

    const hero = h('figure', { class: 'zt-destiny-hero' },
      h('img', { src: __ztArt("destiny-header"), alt: '昆仑云海九重青铜浑天星盘', decoding: 'async' }),
      h('figcaption', { class: 'zt-destiny-hero-inner' },
        h('div', { class: 'zt-destiny-hero-box' },
          h('div', { class: 'zt-destiny-hero-top' },
            h('div', {},
              h('h3', { class: 'zt-destiny-hero-title', text: '卷陆 · 命数天机' }),
              h('div', { class: 'zt-destiny-hero-sub', text: '叙事主副核 · 天道四旋钮 · 三通道核销 · 命盘演化 · 二十三法器祭坛' })),
            st ? btn(state.ui.destinyDrawerOpen ? '收起流转抽屉' : '流转命数与法器', () => {
              state.ui.destinyDrawerOpen = !state.ui.destinyDrawerOpen;
              if (!state.ui.destinyDrawerOpen) state.ui.destinyDraft = null;
              renderPanelBody();
            }, 'zt-btn--pri') : null),
          h('div', { class: 'zt-chips' },
            chip('主核 · ' + coreName, 'gold'),
            subCoreName ? chip('副核 · ' + subCoreName, 'pri') : null,
            motif.名称 ? chip('母题 · ' + motif.名称, 'sec') : null,
            chip('法器 ' + enabledGfs.length + ' 尊')))));
    root.appendChild(hero);

    if (!st) {
      root.appendChild(h('div', { class: 'zt-empty', text: '尚未入世。在 0 楼完成五色祭坛开局后，此处将实时展开命数双核、三通道核销、命盘演化台与二十三尊法器祭坛。' }));
      return;
    }

    if (state.ui.destinyDrawerOpen) root.appendChild(renderDestinyDrawer(st));

    // 上段：命数总览 + 三通道核销
    const coreDef = CORE_BY_NAME[coreName] || CORE_CATALOG[0];
    const subDef = subCoreName ? (CORE_BY_NAME[subCoreName] || { id: 'custom-sub', name: subCoreName, art: __ztArt("core-03"), focus: '已启用的副叙事核心（同步注入设定与变量约束）', track: '与主核协同推进' }) : null;
    const coreMetrics = isObj(st.叙事核心) ? st.叙事核心 : {};
    const makeCoreCard = (def, badgeLabel, badgeKind) => h('div', { class: 'zt-core-card-mini' },
      h('div', { class: 'zt-core-card-media' },
        h('img', { src: def.art, alt: def.name, decoding: 'async' }),
        h('div', { class: 'zt-core-card-caption' }, h('h4', { text: def.name }), chip(badgeLabel, badgeKind))),
      h('div', { class: 'zt-core-card-body' },
        h('div', { class: 'zt-small zt-dim', text: def.focus }),
        h('div', { class: 'zt-small', style: 'color:var(--zt-gold)', text: '追踪：' + def.track })));
    const overviewGrid = h('div', { class: 'zt-destiny-overview' },
      makeCoreCard(coreDef, '主核', 'gold'),
      subDef ? makeCoreCard(subDef, '副核', 'pri') : null,
      motif.名称 ? h('div', { class: 'zt-plq' },
        h('h3', { class: 'zt-plq-t', text: '自定义母题 · ' + motif.名称 }),
        kv([['核心冲突', motif.核心冲突 || '—'], ['节奏侧重', motif.节奏侧重 || '—']])) : null);

    const dialStrip = h('div', { class: 'zt-dial-strip', 'aria-label': '天道法则四项旋钮' },
      TIANDAO_DIALS.map((dial) => h('div', { class: 'zt-dial-badge' },
        h('span', { text: dial.label }),
        h('b', { text: S(ms[dial.key]) || dial.def }))));

    const metricsPlq = plq('命数总览与实时指标', '核心指标 · ' + (Object.keys(coreMetrics).length ? Object.keys(coreMetrics).length + ' 项' : '待记录'),
      overviewGrid,
      h('div', { class: 'zt-gap' }, dialStrip),
      Object.keys(coreMetrics).length ? h('div', { class: 'zt-gap' }, extValue(coreMetrics, 0)) : h('div', { class: 'zt-dim zt-small zt-gap', text: '叙事核心追踪指标将于推进剧情后自动投影至此。' }));
    root.appendChild(metricsPlq);
    root.appendChild(renderReconciliationBar(st));

    // 左右两栏：左本命命盘活体演化台 + 右切换式金手指法器祭坛
    root.appendChild(h('div', { class: 'zt-destiny-cols' },
      renderMingpanDesk(st),
      renderGfAltar(st)));
  }

  // ─────────────────────────── 22. 刷新、挂载、宿主订阅与销毁 ───────────────────────────
  function refresh(statData) {
    if (!state.mounted) { if (statData !== undefined) state.opts.statData = statData; return false; }
    ensureDockConnected();
    const next = statData === undefined ? readLatestStat() : (isObj(statData) ? statData : null);
    const before = state.digest;
    state.stat = next;
    state.digest = next ? digestOf(next) : null;
    const skinBefore = state.lastSkin;
    applyTheme();
    if (state.prefs.autoByEra && skinBefore && skinBefore !== state.lastSkin) broadcastTheme();
    renderBeam();
    if (before && state.digest) showDelta(diffDigest(before, state.digest));
    if (state.open) {
      if (!TABS.some((t) => t.id === state.tab && (!t.when || t.when()))) state.tab = 'body';
      renderTabs();
      if (state.tab === 'atlas' && atlas.live && [atlas.plan,atlas.lock,atlas.hover].some(i => i>=0 && atlasFogged(atlasData().nodes[i],next))) {
        atlasOnStat();
      } else if (focusInsideBody()) {
        state.dirty = true;
        const plate = state.tab === 'body' && els.body.querySelector('.zt-anatomy-plate');
        if (plate) {
          // 保留本卷以外正编辑的输入框；同时让新楼层的纪元、可点部位和计数同步。
          const held=D.activeElement;
          const temp=h('div');
          renderBodyTab(temp);
          for (const selector of ['.zt-anatomy-page','.zt-inner-records']) {
            const old=els.body.querySelector(selector), updated=temp.querySelector(selector);
            if (!old) continue;
            if (old.contains(held) && updated) {
              for (const field of ['.zt-anatomy-plate','.zt-body-tools','.zt-realm-header','.zt-body-vital-summary','.zt-anatomy-read']) {
                const prior=old.querySelector(field), fresh=updated.querySelector(field);
                if (prior && fresh && !prior.contains(held)) prior.replaceWith(fresh);
              }
              continue;
            }
            if (updated) old.replaceWith(updated); else old.remove();
          }
          if (!next && temp.firstChild) els.body.prepend(temp.firstChild);
        }
      } else {
        const active = D.activeElement;
        const pick = els.body.contains(active) && active.dataset?.ztPick;
        const modeKey = els.body.contains(active) && active.dataset?.mode;
        renderPanelBody();
        if (pick) els.body.querySelector('[data-zt-pick="' + W.CSS.escape(pick) + '"]')?.focus({ preventScroll: true });
        else if (modeKey) els.body.querySelector('button[data-mode="' + W.CSS.escape(modeKey) + '"]')?.focus({preventScroll:true});
      }
    }
    return true;
  }
  function setSkin(skin) {
    if (!state.prefs) state.prefs = readPrefs();
    if (isObj(skin)) savePrefs(skin);
    else if (SKIN_MAP[skin]) savePrefs({ skin, autoByEra: false });
    else if (skin === 'auto') savePrefs({ autoByEra: true });
    else return false;
    if (state.open && state.tab === 'dao' && !focusInsideBody()) renderPanelBody();
    if (state.tianshuOpen) renderTianshu();
    return true;
  }
  function registerTheme() {
    if (W.ZTTheme && !W.ZTTheme.__ztStatusBar) return; // 别的模块先注册了就用它的，偏好仍以 localStorage + 事件为准
    W.ZTTheme = {
      __ztStatusBar: true,
      skins: SKINS.map((k) => ({ id: k.id, name: k.name, dark: k.dark })),
      get: () => Object.assign({}, state.prefs, { effectiveSkin: effectiveSkin() }),
      set: (patch) => { setSkin(isObj(patch) ? patch : S(patch)); return Object.assign({}, state.prefs); },
      effectiveSkin: () => effectiveSkin(),
    };
  }
  function injectStyle() {
    const old = D.getElementById('zt-statusbar-style');
    if (old && old.parentNode) old.parentNode.removeChild(old);
    els.style = h('style', { id: 'zt-statusbar-style' });
    const sheet = buildCss();
    els.style.textContent = LOCAL_ART_EDITION ? localArtUI.css(sheet) : sheet;
    (D.head || D.documentElement).appendChild(els.style);
  }
  function bindGlobal() {
    listen(D, 'click', (event) => {
      const cloned = event.target?.closest?.('#zt-dock-root');
      if (!cloned || cloned === els.dock || !D.querySelector('#send_form')) return;
      const button = event.target.closest('button');
      if (!button) return;
      const key = button.dataset?.ztDockAction || button.getAttribute?.('data-zt-dock-action') || (button.classList?.contains('zt-ava') ? 'npc' : '');
      if (!['toggle','tianshuBtn','fold','loc','playerBody','portrait','gaze','doom','npc'].includes(key)) return;
      const npcName = button.dataset?.ztNpcName || button.getAttribute?.('data-zt-npc-name') || '';
      const wasOpen = state.open, wasTianshu = state.tianshuOpen;
      if (!mount(null, state.opts)) return;
      event.preventDefault();
      event.stopPropagation();
      if ((key === 'toggle' && wasOpen) || (key === 'tianshuBtn' && wasTianshu)) return;
      if (key === 'npc') { state.ui.castFilter = 'present'; if (npcName) state.ui.castSel = npcName; openTab('cast'); return; }
      els[key].click();
    }, true);
    let rz = 0;
    const relayout = () => { if (rz) return; rz = W.requestAnimationFrame(() => { rz = 0; layoutPanel(); atlasResize(false); }); };
    listen(W, 'resize', relayout);
    disposers.push(() => { if (rz) { W.cancelAnimationFrame(rz); rz = 0; } });
    if (W.ResizeObserver) { try { const ro = new W.ResizeObserver(relayout); ro.observe(els.dock); disposers.push(() => { try { ro.disconnect(); } catch (_) {} }); } catch (_) {} }
    listen(D, 'keydown', (e) => {
      if (e.key !== 'Escape') return;
      const a = D.activeElement;
      if (a && a.closest && els.layer && !els.layer.contains(a) && a.closest('dialog,[role="dialog"],[aria-modal="true"]')) return; // 上层另有弹窗时让它先处理
      if (state.tianshuOpen) {
        e.stopPropagation();
        closeTianshu();
        try { (els.tianshuBtn || els.toggle)?.focus(); } catch (_) {}
        return;
      }
      if (!state.open) return;
      e.stopPropagation();
      closePanel();
      try { els.toggle.focus(); } catch (_) {}
    }, true);
    listen(W, 'zt-theme-changed', (e) => {
      if (!e || !isObj(e.detail)) return;
      const p = normPrefs(e.detail), q = state.prefs;
      if (p.skin === q.skin && p.autoByEra === q.autoByEra && p.fontScale === q.fontScale && p.motion === q.motion) return;
      state.prefs = p;
      applyTheme();
      layoutPanel();
      if (state.open && state.tab === 'dao' && !focusInsideBody()) renderPanelBody();
      if (state.tianshuOpen) renderTianshu();
    });
    let avatarTimer;
    function onAvatarsChanged() {
      cancelLater(avatarTimer);
      avatarTimer = later(() => {
        renderBeam();
        if (state.open && ['cast', 'karma'].includes(state.tab)) renderPanelBody();
        if (state.tianshuOpen) renderTianshu();
      }, 0);
    }
    if (LOCAL_ART_EDITION) {
      const refreshAtlasArt = () => { atlasImages.clear(); recentLocalPlates.length = 0; atlas.lvShown = -1; if (atlas.live) atlasRequestDraw(); };
      listen(W, 'zt-local-art-ready', refreshAtlasArt);
      listen(W, 'zt-local-art-changed', refreshAtlasArt);
    }
    listen(W, 'zt-avatars-changed', onAvatarsChanged);
    listen(W, 'zt-avatars-ready', onAvatarsChanged);
    listen(W, 'zt-avatars-storage-error', e => toast('本地头像设置未保存：' + S(e.detail?.message), 'warn'));
    listen(W, 'zt-opening-portrait-changed', (event) => {
      const key = event.detail?.key;
      if (typeof key === 'string') legacyPortraits.delete(key);
      if (state.stat && playerPortraitContext(state.stat).key === key) refreshPlayerPhoto(state.stat);
    });
    listen(W, 'zt-window-synced', () => { if (state.open && state.tab === 'ext') rerenderSoon(); });
  }
  let hostBound = false;
  function subscribeHost() {
    if (hostBound) return;
    hostBound = true;
    let t = 0;
    const kick = () => { cancelLater(t); t = later(() => refresh(), 160); };
    hostOn(['MESSAGE_RECEIVED', 'MESSAGE_SWIPED', 'MESSAGE_EDITED', 'MESSAGE_DELETED', 'MESSAGE_UPDATED', 'CHAT_CHANGED', 'GENERATION_ENDED', 'VARIABLE_UPDATE_ENDED', 'VARIABLE_INITIALIZED'], kick);
    try {
      const btnEv = typeof getButtonEvent === 'function' ? getButtonEvent('天机道卷') : '';
      if (btnEv && typeof eventOn === 'function') {
        const toggle = () => {
          if (!state.mounted && D.querySelector('#send_form')) mount(null, {});
          else ensureDockConnected();
          if (state.mounted) { if (state.open) closePanel(); else openPanel(); }
        };
        const hdl = eventOn(btnEv, toggle);
        disposers.push(() => {
          try { if (hdl && typeof hdl.stop === 'function') hdl.stop(); } catch (_) {}
          try { if (typeof eventRemoveListener === 'function') eventRemoveListener(btnEv, toggle); } catch (_) {}
        });
      }
    } catch (_) {}
  }
  function unmountDom() {
    atlasTeardown();
    for (const fn of disposers.splice(0)) { try { fn(); } catch (_) {} }
    for (const id of Array.from(timers)) W.clearTimeout(id);
    timers.clear();
    for (const key of ['dock', 'layer', 'style']) { const el = els[key]; if (el && el.parentNode) el.parentNode.removeChild(el); }
    for (const k of Object.keys(els)) delete els[k];
    if (arch.db) { try { arch.db.close(); } catch (_) {} arch.db = null; }
    state.mounted = false; state.autoFormMount = false; state.open = false; state.tianshuOpen = false; state.dirty = false;
    hostBound = false;
  }
  /** mount(hostEl, opts)：hostEl 为空时挂到酒馆 #send_form 上方；预览页可传自定义容器。opts: { statData, tab, overlayHost, onFill, onStatWrite } */
  function mount(hostEl, opts) {
    if (state.mounted) unmountDom();
    destroyed = false;
    state.opts = isObj(opts) ? opts : {};
    state.prefs = readPrefs();
    const form = hostEl ? null : D.querySelector('#send_form');
    if (!hostEl && !(form && form.parentNode)) return false;
    for (const old of Array.from(D.querySelectorAll('[data-zt-owner="statusbar"]'))) { try { old.parentNode.removeChild(old); } catch (_) {} }
    injectStyle();
    buildDock();
    for (const key of ['toggle','tianshuBtn','fold','loc','playerBody','portrait','gaze','doom']) els[key].dataset.ztDockAction = key;
    buildLayer();
    if (hostEl) hostEl.appendChild(els.dock); else form.parentNode.insertBefore(els.dock, form);
    const hostLayer = state.opts.overlayHost || D.documentElement || D.body;
    hostLayer.appendChild(els.layer);
    state.mounted = true;
    state.autoFormMount = !hostEl;
    state.stat = null; state.digest = null; state.lastSkin = '';
    W.__ZT_ART_GET__ = ztArtBridge;
    try { W.dispatchEvent(new W.CustomEvent('zt-art-ready')); } catch (_) {}
    bindGlobal();
    registerTheme();
    if (!hostEl) subscribeHost();
    refresh(Object.prototype.hasOwnProperty.call(state.opts, 'statData') ? state.opts.statData : undefined);
    layoutPanel();
    if (state.opts.tab) openTab(state.opts.tab);
    return true;
  }
  function destroy() {
    __ztReleasePictures();
    destroyed = true;
    if (LOCAL_ART_EDITION) localArtUI.dispose();
    unmountDom();
    try { if (W.__ZT_ART_GET__ === ztArtBridge) delete W.__ZT_ART_GET__; } catch (_) {}
    try { if (W.ZTTheme && W.ZTTheme.__ztStatusBar) delete W.ZTTheme; } catch (_) {}
    try { if (W.ZTStatusBar === api) delete W.ZTStatusBar; } catch (_) {}
  }
  const api = {
    version: VERSION,
    mount, refresh, openTab, openMijingPart, openAtlasAt, openAtlasEra, setSkin, destroy,
    close: closePanel,
    fillTavernInput,
    /** 自检口：核对星图包条数，以及静止 / 收卷时画布是否还有待执行的帧 */
    _debug: () => ({
      mounted: state.mounted, open: state.open, tab: state.tab, skin: effectiveSkin(), collapsed: state.collapsed,
      atlasNodes: atlasData().nodes.length, atlasRoutes: atlasData().routes.length,
      atlasLive: atlas.live, atlasMode: atlas.mode, atlasLevel: atlas.live ? atlasLevel() : -1, atlasFrames: atlas.frames, atlasPendingFrame: !!(atlas.raf || atlas.tween),
    }),
  };
  W.ZTStatusBar = api;
  SELF.addEventListener('pagehide', destroy, { once: true });

  // 酒馆内自动挂载：等 #send_form 出现后插到它上方；预览页直接调用 W.ZTStatusBar.mount(容器, opts)
  (function boot() {
    let tries = 0;
    const attempt = () => {
      if (state.mounted) return;
      if (D.querySelector('#send_form') && mount(null, {})) { subscribeHost(); return; }
      if (++tries < 120) later(attempt, 500);
    };
    attempt();
  })();
})();

