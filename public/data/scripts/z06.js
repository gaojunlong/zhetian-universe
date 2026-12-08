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
/**
 * 遮天开局.js ── 《遮天宇宙·卡+重制版》五色祭坛 · 八步入世（BP-04）
 *
 * 职责
 *   1. 0 楼九龙拉棺封面菜单：登坛入世 / 续刻道籍 / 岁月道果 / 圣物换肤与自检
 *   2. 八步建档向导：草稿只进 IndexedDB，落笔之前不碰 stat_data
 *   3. 落笔入世：备份提交前变量 → 挂通行票 → 写首楼 stat_data → 同步剧情窗口 → 填入入世文牒并直接触发发送
 *   4. 已钤印后 0 楼收为只读「青铜道籍拓片」，可逆溯重开、可存入三十槽道果
 *
 * 契约  docs/runtime-interface-contract.md
 *   W / D 解析、fillTavernInput 只写不发、zt_ui_prefs_v1、zt-theme-changed、
 *   W.ZTAvatars、W.ZTStoryWindow、W.__ZT_PASS_TICKET__
 *
 * 红线
 *   仅在「落笔入世」确认后点击 #send_but 直接发送首轮文牒（不调 /trigger）；重填文牒与读档续缘仍只填输入框不自动发；
 *   玩家与模型文本一律 textContent，不拼 innerHTML；
 *   样式只落在 .zt-op / #zt-opening-root 之下；头像图片不进 stat_data。
 *
 * IndexedDB 落地方式（契约只冻结了库名与键名；库内对象仓如下，已与 遮天道卷状态栏.js 的道果库读写核对一致）
 *   zt_dao_archives_v1   对象仓 'kv'（外置键）：'slot:1' … 'slot:30'、'opening_draft'、'pre_seal_backup:<chatId>'
 *   zt_custom_avatars_v1 对象仓 'opening_fallback'（外置键）：仅在 W.ZTAvatars 未挂载时存兜底裁剪图
 *                        （写本文件时 遮天头像.js 尚未落盘，它在这个库里用什么仓名没法核对）
 *   一律「不带版本号打开 → 缺仓再 version+1 建仓」，不会吞掉别的模块已建的仓。
 *
 * 内嵌数据 DATA 抽自 docs/chronicle-milestones.json、canon-roster.json、spacetime-atlas.json。
 *   幕摘要只带 sceneStart / publicRumors / 介入点，不含 defaultCourse 与 privateSecrets。
 *
 *   ZTOpening.mount(document.querySelector('#stage'))   手动挂到指定容器
 *   ZTOpening.open('wizard' | 'arch' | 'tools')          直接打开某个面板
 *   ZTOpening.debug.renderAll()                          把所有部件离屏画一遍，哪里抛错一目了然
 */
;(function () {
'use strict';

/* ════════════════════════ 0. 宿主窗口与常量 ════════════════════════ */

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

const VERSION = '1.0.0';
const ROOT_ID = 'zt-opening-root';
const STYLE_ID = 'zt-opening-style';
const DB_ARCH = 'zt_dao_archives_v1';
const DB_AVA = 'zt_custom_avatars_v1';
const PREFS_KEY = 'zt_ui_prefs_v1';
const SLOT_COUNT = 30;
const TICKET_TTL = 20000;

// 幂等挂载：同一脚本重载时先拆旧实例
try { if (W.ZTOpening && typeof W.ZTOpening.destroy === 'function') W.ZTOpening.destroy(); } catch (_) {}

/* ════════════════════════ 1. 内嵌开局预设表（脚本生成，勿手改） ════════════════════════ */

/*__ZT_DATA_BEGIN__*/
const DATA = {
  eras: [["E0","帝落","古史·帝落","帝落时代与原初前史","原始骨文创法路","dahuang","仙古之前的原初岁月，万灵观原始骨文自辟气血洞天雏形，脚印准仙帝孤身渡界海血战黑暗四帝陨落。"],["E1","仙古","古史·仙古","仙古纪元","仙古三道仙气仙种法","dahuang","九天十地完整并与仙域互通，通行修三道仙气合天地奇种；纪元末异域叩关，无终与六道轮回战死，祖祭灵涅槃。"],["E2","乱古","完美世界","乱古纪元","乱古今世以身为种法","dahuang","石昊自大荒石村走出，走通以身为种并完善五大秘境，历边荒帝关与末法时代，平异域界海，一剑独断万古。"],["E3","神话","古史·神话","神话时代","上古无诅咒五秘境法","muqi","九大天尊先后证道创九秘，帝尊立古天庭铸成仙鼎，暗谋献祭炼世界鼎，举教飞升时遭不死天皇与诸尊反戈崩解。"],["E4","太古","古史·太古","太古时代","上古无诅咒五秘境法","tongguan","太古万族皇朝林立，不死天皇受万族膜拜暗猎晚年古皇；人族太阳圣皇与太阴人皇先后证道护佑薪火，斗战圣皇劈仙收官。"],["E5","荒古","古史·荒古","荒古时代","上古无诅咒五秘境法","baiyi","人族兴盛，九代无诅咒大成圣体平定禁区，诸帝并起；狠人大帝以凡体创吞天魔功逆活多世，无始大帝镇紫山圣崖，青帝落幕后降下后荒古诅咒。"],["E6","遮天","遮天","后荒古·叶凡纪元","后荒古破诅咒五秘境法","tongguan","九龙拉棺自泰山抵北斗开启黄金大世，叶凡破圣体四极与大成诅咒，踏星空古路、平黑暗动乱、逆天成帝，偕狠人无始段德红尘成仙入仙域。"],["E7","断层","古史·断层","断层与阴阳割裂期","上古呼吸法与阳间混元路","shiguan","上苍黑祸蔓延，荒叶率主力远征，九道一狗皇腐尸留守；旧宇宙崩裂为阳间与大小阴间，上古地球遭西林背刺与联军入侵被打残。"],["E8","圣墟","圣墟","花粉复苏与阳间纪元","后文明花粉场域新法","shiguan","地球异果复苏，楚风于昆仑得石罐与三颗种子，历大渊剧变投胎阳间入第一山，拍杀太武、战魂河、火化道祖，终章偕荒叶杀净高原六大始祖。"]],
  vols: [["DL","E0","古史·帝落"],["XG","E1","古史·仙古"],["SH","E3","古史·神话"],["TG","E4","古史·太古"],["HG","E5","古史·荒古"],["DC","E7","古史·断层"],["W01","E2","大荒石村与柳神祭灵"],["W02","E2","虚神界与百断山造化"],["W03","E2","北海鲲鹏巢与双石决战"],["W04","E2","少年人皇与七神下界"],["W05","E2","初临上界与罪州火桑"],["W06","E2","仙古遗地与三千州魁首"],["W07","E2","天神书院与以身为种"],["W08","E2","边荒帝关与安澜遮天"],["W09","E2","末法降临与初立天庭"],["W10","E2","界海成王与独断万古"],["Z01","E6","九龙拉棺与荒古禁地"],["Z02","E6","妖帝坟冢与母气皆秘"],["Z03","E6","北域源术与紫山初见"],["Z04","E6","圣城赌石与神王出世"],["Z05","E6","中州奇士与横渡紫微"],["Z06","E6","万族盛会与圣体君临"],["Z07","E6","重返地球与连斩宿敌"],["Z08","E6","扫灭杀朝与星空古路"],["Z09","E6","成仙路开与黑暗动乱"],["Z10","E6","逆天证帝与三帝入仙域"],["S01","E8","青铜昆仑与枷锁初破"],["S02","E8","封禅争锋与场域入门"],["S03","E8","屠圣卖神子与妖妖护道"],["S04","E8","轮回路与大梦净土"],["S05","E8","血洗西林与大渊剧变"],["S06","E8","轮回转世与初入阳间"],["S07","E8","百族战场与天下第一山"],["S08","E8","女帝显迹、斩太武与魂河战"],["S09","E8","大宇究极与诸天倾覆"],["S10","E8","火化道祖与六祖平定"]],
  acts: [["DL-01","DL","原初星火与骨文创法","DL-S01","DL-S02","原初古界天地未分五秘境，荒原巨兽横行，万灵观摩天骨符文自辟气血烘炉；界海迷雾深处偶见黑色古船与烂木箱漂流。","传闻无垠界海深处漂着一艘染血黑色古船与一口雷击烂木箱，靠近者皆闻大道天音。","在原始部族观摩天骨自创一部古界母经","踏足界海浅滩探查黑色古船外围道痕","DL-S02",134],["DL-02","DL","界海黑潮与堤坝筑防","DL-S03","DL-S04","界海彼岸黑雾翻卷侵蚀近海古界，一位无名准仙帝统合诸界残存仙王，以星骸仙金在界海尽头垒筑万里堤坝。","彼岸有不可名状的黑暗生灵跨海猎食整座世界，唯有堤坝帝火可照归途。","随脚印准仙帝驻守界海堤坝前哨迎击黑潮先锋","在近海古界布下护界仙阵收拢流亡遗族","DL-S04",134],["DL-03","DL","孤身渡海与帝落余烬","DL-S05","DL-S07","堤坝上一行孤寂脚印向界海深处延伸，脚印准仙帝决意孤身横渡界海平定黑暗祸源，诸古界悲风大作。","天哭血雨连绵三千载，堤坝只余一行浅浅脚印与一簇微弱火光，无人知晓那位存在是否归来。","修至同层次战力踏海随行分担四帝围攻","护送帝落遗脉封存火种，自封或传代转入仙古纪元","DL-S06",134],["XG-01","XG","仙域门开与万道仙种","XG-S01","XG-S02","九天十地疆域完整无缺，仙域青铜巨门常年敞开，长生物质如仙雾垂落，万族天骄皆修三道仙气寻觅天地奇种。","造化地深处有鸿蒙紫气种、世界树幼苗与万道奇种出世，得一完美仙种便可窥真仙大道。","深入仙古造化地争抢一枚先天无瑕奇种","拜入祖祭灵、无终仙王或六道轮回仙王道场听道","XG-S02",139],["XG-02","XG","边荒初警与暗流叛影","XG-S03","XG-S04","天渊与边荒裂隙外异域铁骑集结，觊觎九天十地的原始之门与万道仙种；九天内部个别长生道统暗起避战私心。","边荒大漠夜闻异域战鼓，有不朽王族幼崽潜入九天猎杀仙种传人。","主动请缨戍守仙古边荒猎杀异域不朽探子","彻查九天内部动摇道统，加固边荒古阵","XG-S04",139],["XG-03","XG","异域叩关与诸王喋血","XG-S05","XG-S07","异域多位不朽之王同时轰碎边荒界壁，安澜、俞陀、昆谛、赤王与无双王倾巢杀入，九天十地陷入灭世血战。","无终仙钟碎裂长鸣，六道轮回盘崩飞，整片九天星海下起仙王血雨。","驰援无终仙王与六道轮回仙王侧翼阻击异域群王","护下重创的十凶幼崽或为祖祭灵涅槃护法","XG-S06",139],["XG-04","XG","界门封闭与三千遗地","XG-S08","XG-S09","九天十地被打成残破碎片，下界八域剥离漂流，仙域轰然关死青铜界门断绝往来，幸存仙古遗民身中黑血折咒。","仙域抛弃了残破人间，凡仙古参战血裔皆遭诡异咒力反噬，出世即疯魔。","以秘宝替三千气泡小世界遗民洗炼减轻黑血咒力","自封仙源或留下传承石刻转入乱古纪元","XG-S09",139],["SH-01","SH","九尊并起与九秘初创","SH-S01","SH-S02","乱古断层岁月远去，人体五大秘境成为宇宙正统，道德、元始、灵宝、渡劫、长生、逍遥、无量、寂灭等天尊先后证道。","九尊道场遍布星海，集齐九秘者可同阶无敌、窥探成仙玄机。","游历天尊道场观摩初版九秘与诛仙剑阵演化","结交渡劫天尊共探太初源脉与轮回印奥秘","SH-S02",146],["SH-02","SH","古天庭立与万域朝宗","SH-S03","SH-S04","神话末期帝尊强势证道，以皆字秘与无上伟力统合诸天星海建立古天庭，收第一神将川英，搜集仙泪绿金等神料铸造「成仙鼎」。","帝尊欲率领古天庭举教飞升同入仙域，万古未有之壮举令诸天修士狂热投效。","入古天庭受封神将与川英并肩征战星海","自立一方古教与天庭争锋，暗察五色神凰底细","SH-S04",145],["SH-03","SH","九转赐丹与世界鼎暗局","SH-S05","SH-S06","帝尊炼成九转仙丹赐予晚年寿元将涸的天尊旧部延命，同时在昆仑成仙地与葬仙星秘密布下横跨两界的绝世献祭阵纹。","服下帝尊所赐九转仙丹便可活出新世，待飞升日一到全员皆可成仙。","潜入昆仑与葬仙星勘破世界鼎献祭阵纹，暗联灵宝/渡劫/川英留后手","借神话盛世大势冲击当世天尊果位","SH-S06",145],["SH-04","SH","飞升崩灭与禁区初立","SH-S07","SH-S09","古天庭举教轰击仙路最紧要关头，不死天皇率众突然背刺偷袭帝尊，诸尊哗变反戈，成仙鼎遭轰碎散落为绿铜块！","帝尊在举教飞升大劫中喋血陨落，成仙鼎碎裂四方，世间自此再无举教成仙路。","介入飞升决战保下古天庭精锐并揭穿帝尊与不死天皇双方底牌","收集一块成仙鼎绿铜残片，自封仙源转入太古时代","SH-S08",145],["TG-01","TG","神凰共尊与暗夜猎皇","TG-S01","TG-S02","神话落幕，太古万族繁衍鼎盛，不死天皇融合五色仙金铸不死天刀君临天下，受万族顶礼膜拜奉为至高神明。","不死天皇乃仙域降世之真神，凡虔诚供奉信仰之力者皆蒙神凰赐福。","生为太古王族或人族先民，暗中调查晚年古皇喋血失踪悬案","在飞仙星与北斗之间截留五色仙金神料自铸本命器","TG-S02",151],["TG-02","TG","双皇耀世与人族薪火","TG-S03","TG-S04","太古年间人族孱弱沦为诸强血食，紫微古星与北斗先后走出太阳圣皇与太阴人皇，创《太阳真经》《太阴真经》撑起人族脊梁；神蚕古皇九变逆活威震星海。","汤谷扶桑树下有太阳石塔镇世，紫微星上有太阴人皇印照耀人族疆土。","追随太阳圣皇或太阴人皇征讨视人族为血食的凶族，秘密建立血裔庇护所","结交神蚕岭一脉参悟神蚕九变逆活蜕变之法","TG-S04",151],["TG-03","TG","万族皇朝与极道争鸣","TG-S05","TG-S06","麒麟古皇、万龙皇、血凰古皇、黄金古皇、原始湖古皇、石皇等先后成道，万龙巢、火麟洞、血凰山等皇族祖地瓜分北斗与诸天龙脉。","北斗东荒龙脉汇聚，唯有古皇血裔与太古王族方配执掌上等源脉神山。","统领一方太古王族或人族古脉争夺当世天心印记","深入太初古矿外围搜寻仙泪绿金或龙纹黑金铸器","TG-S06",151],["TG-04","TG","斗战劈仙与万族封源","TG-S07","TG-S09","太古末期斗战圣猿一脉走出斗战圣皇，战力冠绝古今，晚年不肯自斩入禁区苟活，持仙铁棍强劈成仙路欲化战仙！","斗战圣皇一棍打穿半壁仙路，皇血染透星空，太古诸族感天地将变纷纷封山入源。","护持斗战圣皇晚年化道劫难并照拂神源中的圣皇子与斗战胜佛","自封仙源或立下血脉传承步入人族大兴的荒古时代","TG-S08",151],["HG-01","HG","人族大兴与圣体镇禁区","HG-S01","HG-S02","太古万族蛰伏，人族迎来辉煌荒古：伏羲大帝、女娲大帝、阿弥陀佛大帝先后证道；此时荒古圣体尚无任何天地诅咒，九代大成圣体横击禁区守护人间！","金色苦海一起，禁区至尊亦要闭门避让三分；西漠阿弥陀佛集众生信仰筑须弥净土。","以无诅咒荒古圣体或人族少年天骄横行星海，叫板生命禁区","在东荒或中州开创一方传承万古的荒古世家圣地","HG-S02",157],["HG-02","HG","瑶池恒宇与虚空喋血","HG-S03","HG-S04","西皇母立瑶池圣地创道宫最强经卷，恒宇大帝于北域铸恒宇炉并与大成圣体结交；其后虚空大帝证道，一生孤身征战不死山等生命禁区从未退缩半步！","虚空一生不弱于人，镜光照处禁区喋血，姬家自此屹立东荒南域。","与虚空大帝并肩杀入不死山禁区，分担至尊围攻改写其孤身战死结局","在瑶池与北域见证西皇母、恒宇大帝论道及幼年无始降生","HG-S04",157],["HG-03","HG","羽化夺血与吞天女帝","HG-S05","HG-S06","中州羽化神朝极盛，四处搜捕身怀圣体血脉的幼童抽血铸仙器；一寒微村落中，拥有圣体血脉的小男孩被羽化神朝强行带走，留下年幼无助的凡体妹妹手持粗糙鬼脸面具在风雪中守望。","中州羽化神朝通天彻地，传言正在祭炼举世飞升的仙珍；南岭与东荒偶见戴青铜鬼脸面具的神秘孤女独行。","赶在羽化神朝天坛血祭前强闯救下幼年兄长，护送兄妹平安团聚（结女帝万古善缘）","在微末期指点或庇护持面具小女孩修行，助其清算羽化黑手","HG-S06",157],["HG-04","HG","无始镇世与封神紫山","HG-S07","HG-S09","西皇母与大成圣体之子「无始」以先天圣体道胎强势证道，铸无始钟、炼封神榜，一掌截断不死山化作圣崖镇压不死道人，坐镇北域紫山震慑七大禁区鸦雀无声！","仙路尽头谁为峰，一见无始道成空！紫山钟声一响，北域太初古矿与不死山皆不敢妄动。","追随无始大帝征讨不死山与太初外围，于紫山石壁留下一道秘法烙印","与百败不馁的少年乱古或中州太皇论道争锋","HG-S08",157],["HG-05","HG","青帝证道与诅咒降临","HG-S10","HG-S12","荒古末叶天地精气渐衰，一株不死混沌青莲扎根化仙池后化形成道，证就妖族「青帝」果位；青帝晚年携绿铜块入荒古禁地演化仙域世界！","妖帝万古青天一株莲，传说青帝已在荒古禁地深处羽化成仙，留下东荒妖帝坟冢十九堆。","在青帝化形证道前结下青莲善缘，或预先为后世圣体埋藏破四极诅咒神药","自封神源或创立世家血脉换代，直入一万年后的《遮天》九龙拉棺正篇","HG-S11",157],["DC-01","DC","上苍黑祸与天庭远征","DC-S01","DC-S02","叶凡举天庭入仙域漫长岁月后，上苍之上与高原厄土黑祸大规模外溢，荒天帝与叶天帝先后率领两座天庭主力奔赴深层古史与上苍血战！","天外苍穹常现黑色血雨与折断的帝兵残片，昔日辉煌的仙域与天庭仿佛一夜远去。","作为天庭留守神将与九道一、狗皇协防界壁裂隙，猎杀渗透的诡异探子","收拢散落残界的母金残片与帝经孤本建立秘藏","DC-S02",169],["DC-02","DC","诸天崩裂与阴阳两隔","DC-S03","DC-S04","连天大战打崩旧宇宙格局，完整大界碎裂为阳气充沛的「阳间百州」与法则残缺的「大阴间」「小阴间」，恐怖大渊与古老轮回路横亘阴阳之间！","大渊尽头有一条古老轮回路与粗糙石磨盘，刻着模糊符文，入者十死无生。","在初成型的阳间百州抢占一座造化名山开创进化门庭","深入初裂大渊勘探轮回路刻石与石磨盘玄机","DC-S04",165],["DC-03","DC","上古地球与西林背刺","DC-S05","DC-S07","小阴间星海中，上古地球位列进化文明第十一古星，昆仑万神之乡与泰山封禅台璀璨夺目，上古天女「妖妖」以绝世姿态横压星空同辈！","星空母舰与映照诸天强者兵临地球外空，昆仑与东海防线危在旦夕。","助上古天女妖妖提前揪出西林族叛逆魏恒，稳固护星场域重创域外联军（大势改道保住地球盛世）","在昆仑炼狱空间与东海龙宫封存《盗引》呼吸法与场域天书母本","DC-S06",165],["DC-04","DC","名山沉寂与复苏前夜","DC-S08","DC-S10","阳间武疯子一脉与太武天尊割据称雄，人王黎龘只身血战武疯子重伤隐遁；小阴间地球历经漫长后文明沉寂，直至大漠深处悄然绽开第一株蓝色彼岸花！","阳间第一名山与第四禁地碰撞化作百族战场；地球各地名山古刹隐现奇异雾霭与异果馨香。","在阳间介入黎龘与武疯子一脉恩怨，或提前在夏州第一山外围布下接引棋子","自封或传代落子后文明地球，迎接《圣墟》蓝色彼岸花复苏开篇","DC-S09",165],["W01-01","W01","第1幕（朝气蓬勃—宝术）","W-C0001","W-C0017","时值完美世界「大荒石村与柳神祭灵」阶段（W-C0001《朝气蓬勃》切入），风云汇聚于石村、大荒，在场焦点人物含石林虎、石云峰、石昊、石飞蛟。","坊间与试炼场盛传石村异象频发，石林虎、石云峰、石昊行踪已现。","顺势切入《朝气蓬勃》现场，踏足石村亲历本幕开端变局","提前布局截胡或扭转《宝术》前后的生死危机与重宝归属","W-C0009",57],["W01-02","W01","第2幕（山林暴动—恐怖的村子）","W-C0018","W-C0034","时值完美世界「大荒石村与柳神祭灵」阶段（W-C0018《山林暴动》切入），风云汇聚于石村、大荒，在场焦点人物含石云峰、石林虎、石昊、石飞蛟。","坊间与试炼场盛传石村异象频发，石云峰、石林虎、石昊行踪已现。","顺势切入《山林暴动》现场，踏足石村亲历本幕开端变局","提前布局截胡或扭转《恐怖的村子》前后的生死危机与重宝归属","W-C0026",57],["W01-03","W01","第3幕（懵了—火红的雀儿）","W-C0035","W-C0051","时值完美世界「大荒石村与柳神祭灵」阶段（W-C0035《懵了》切入），风云汇聚于石村、大荒，在场焦点人物含小红、石昊、石林虎、柳神、石云峰、石飞蛟。","坊间与试炼场盛传石村异象频发，小红、石昊、石林虎行踪已现。","顺势切入《懵了》现场，踏足石村亲历本幕开端变局","提前布局截胡或扭转《火红的雀儿》前后的生死危机与重宝归属","W-C0043",57],["W01-04","W01","第4幕（当自强—独角兽）","W-C0052","W-C0068","时值完美世界「大荒石村与柳神祭灵」阶段（W-C0052《当自强》切入），风云汇聚于石村、大荒，在场焦点人物含石子陵、石毅、石昊、柳神、毛球、石渊。","坊间与试炼场盛传石村异象频发，石子陵、石毅、石昊行踪已现。","顺势切入《当自强》现场，踏足石村亲历本幕开端变局","提前布局截胡或扭转《独角兽》前后的生死危机与重宝归属","W-C0060",57],["W01-05","W01","第5幕（大荒血路行—柳树通天）","W-C0069","W-C0086","时值完美世界「大荒石村与柳神祭灵」阶段（W-C0069《大荒血路行》切入），风云汇聚于大荒、石村、石国、补天阁，在场焦点人物含毛球、石清风、柳神、石云峰、石昊、石林虎。","坊间与试炼场盛传大荒异象频发，毛球、石清风、柳神行踪已现。","顺势切入《大荒血路行》现场，踏足大荒亲历本幕开端变局","提前布局截胡或扭转《柳树通天》前后的生死危机与重宝归属","W-C0078",57],["W02-01","W02","第1幕（虚神界—流血冲突）","W-C0087","W-C0109","时值完美世界「虚神界与百断山造化」阶段（W-C0087《虚神界》切入），风云汇聚于补天阁、虚神界、大荒、石村，在场焦点人物含石清风、石毅、卓云长老、熊飞、精璧大爷、毛球。","坊间与试炼场盛传补天阁异象频发，石清风、石毅、卓云长老行踪已现。","顺势切入《虚神界》现场，踏足补天阁亲历本幕开端变局","提前布局截胡或扭转《流血冲突》前后的生死危机与重宝归属","W-C0098",59],["W02-02","W02","第2幕（净土祭灵—头角峥嵘）","W-C0110","W-C0132","时值完美世界「虚神界与百断山造化」阶段（W-C0110《净土祭灵》切入），风云汇聚于补天阁、百断山、火国、虚神界，在场焦点人物含大红鸟、黄金狮子、火灵儿、雨紫陌、熊飞、毛球。","坊间与试炼场盛传补天阁异象频发，大红鸟、黄金狮子、火灵儿行踪已现。","顺势切入《净土祭灵》现场，踏足补天阁亲历本幕开端变局","提前布局截胡或扭转《头角峥嵘》前后的生死危机与重宝归属","W-C0121",59],["W02-03","W02","第3幕（太一真水—打神石）","W-C0133","W-C0155","时值完美世界「虚神界与百断山造化」阶段（W-C0133《太一真水》切入），风云汇聚于百断山、火国、虚神界、补天阁，在场焦点人物含大红鸟、九头狮子、太一真水、火灵儿、紫貂、武王。","坊间与试炼场盛传百断山异象频发，大红鸟、九头狮子、太一真水行踪已现。","顺势切入《太一真水》现场，踏足百断山亲历本幕开端变局","提前布局截胡或扭转《打神石》前后的生死危机与重宝归属","W-C0144",60],["W02-04","W02","第4幕（不老泉—金璇波纹功）","W-C0156","W-C0178","时值完美世界「虚神界与百断山造化」阶段（W-C0156《不老泉》切入），风云汇聚于百断山、补天阁、虚神界、大荒，在场焦点人物含大红鸟、打神石、二秃子、石毅、九头狮子、火灵儿。","坊间与试炼场盛传百断山异象频发，大红鸟、打神石、二秃子行踪已现。","顺势切入《不老泉》现场，踏足百断山亲历本幕开端变局","提前布局截胡或扭转《金璇波纹功》前后的生死危机与重宝归属","W-C0167",60],["W02-05","W02","第5幕（祭灵复苏—纯血）","W-C0179","W-C0202","时值完美世界「虚神界与百断山造化」阶段（W-C0179《祭灵复苏》切入），风云汇聚于补天阁、石村、大荒、百断山，在场焦点人物含大红鸟、石清风、二秃子、慕炎、柳神、毛球。","坊间与试炼场盛传补天阁异象频发，大红鸟、石清风、二秃子行踪已现。","顺势切入《祭灵复苏》现场，踏足补天阁亲历本幕开端变局","提前布局截胡或扭转《纯血》前后的生死危机与重宝归属","W-C0191",59],["W03-01","W03","第1幕（再临虚神界—天神山）","W-C0203","W-C0232","时值完美世界「北海鲲鹏巢与双石决战」阶段（W-C0203《再临虚神界》切入），风云汇聚于虚神界、补天阁、石村、百断山，在场焦点人物含柳神、鸟爷、精璧大爷、石昊、武王、石笠。","坊间与试炼场盛传虚神界异象频发，柳神、鸟爷、精璧大爷行踪已现。","顺势切入《再临虚神界》现场，踏足虚神界亲历本幕开端变局","提前布局截胡或扭转《天神山》前后的生死危机与重宝归属","W-C0218",61],["W03-02","W03","第2幕（冲突与强势—回归）","W-C0233","W-C0263","时值完美世界「北海鲲鹏巢与双石决战」阶段（W-C0233《冲突与强势》切入），风云汇聚于鲲鹏巢、北海、大荒、百断山，在场焦点人物含石昊、海神后人、打神石、毛球、云曦、韩天。","坊间与试炼场盛传鲲鹏巢异象频发，石昊、海神后人、打神石行踪已现。","顺势切入《冲突与强势》现场，踏足鲲鹏巢亲历本幕开端变局","提前布局截胡或扭转《回归》前后的生死危机与重宝归属","W-C0248",62],["W03-03","W03","第3幕（十五爷—底牌凑齐）","W-C0264","W-C0293","时值完美世界「北海鲲鹏巢与双石决战」阶段（W-C0264《十五爷》切入），风云汇聚于石国、北海、石村、魔灵湖，在场焦点人物含石昊、武王、雨王、魔女、小塔、石笠。","坊间与试炼场盛传石国异象频发，石昊、武王、雨王行踪已现。","顺势切入《十五爷》现场，踏足石国亲历本幕开端变局","提前布局截胡或扭转《底牌凑齐》前后的生死危机与重宝归属","W-C0279",58],["W03-04","W03","第4幕（风波—斩尊者）","W-C0294","W-C0324","时值完美世界「北海鲲鹏巢与双石决战」阶段（W-C0294《风波》切入），风云汇聚于魔灵湖、虚神界、补天阁、石国，在场焦点人物含石昊、魔女、武王、小塔、月婵、雨王。","坊间与试炼场盛传魔灵湖异象频发，石昊、魔女、武王行踪已现。","顺势切入《风波》现场，踏足魔灵湖亲历本幕开端变局","提前布局截胡或扭转《斩尊者》前后的生死危机与重宝归属","W-C0309",64],["W03-05","W03","第5幕（辉煌一战落幕—太古朱雀四击）","W-C0325","W-C0354","时值完美世界「北海鲲鹏巢与双石决战」阶段（W-C0325《辉煌一战落幕》切入），风云汇聚于虚神界、火国、魔灵湖、石国，在场焦点人物含石昊、火灵儿、石毅、火皇、小红、小塔。","坊间与试炼场盛传虚神界异象频发，石昊、火灵儿、石毅行踪已现。","顺势切入《辉煌一战落幕》现场，踏足虚神界亲历本幕开端变局","提前布局截胡或扭转《太古朱雀四击》前后的生死危机与重宝归属","W-C0340",61],["W03-06","W03","第6幕（涅盘池—圣人剑意）","W-C0355","W-C0385","时值完美世界「北海鲲鹏巢与双石决战」阶段（W-C0355《涅盘池》切入），风云汇聚于虚神界、魔灵湖、大荒、石村，在场焦点人物含石昊、石毅、月婵、火灵儿、打神石、域使。","坊间与试炼场盛传虚神界异象频发，石昊、石毅、月婵行踪已现。","顺势切入《涅盘池》现场，踏足虚神界亲历本幕开端变局","提前布局截胡或扭转《圣人剑意》前后的生死危机与重宝归属","W-C0370",61],["W04-01","W04","第1幕（尊者齐动—奇药）","W-C0386","W-C0423","时值完美世界「少年人皇与七神下界」阶段（W-C0386《尊者齐动》切入），风云汇聚于药都、火国、虚神界、魔灵湖，在场焦点人物含石昊、大红鸟、九头狮子、域使、云曦、火灵儿。","坊间与试炼场盛传药都异象频发，石昊、大红鸟、九头狮子行踪已现。","顺势切入《尊者齐动》现场，踏足药都亲历本幕开端变局","提前布局截胡或扭转《奇药》前后的生死危机与重宝归属","W-C0405",85],["W04-02","W04","第2幕（黄金之上—皇家宝藏）","W-C0424","W-C0462","时值完美世界「少年人皇与七神下界」阶段（W-C0424《黄金之上》切入），风云汇聚于石国、药都、石村、不老山，在场焦点人物含石昊、云曦、月婵、小塔、柳神、二秃子。","坊间与试炼场盛传石国异象频发，石昊、云曦、月婵行踪已现。","顺势切入《黄金之上》现场，踏足石国亲历本幕开端变局","提前布局截胡或扭转《皇家宝藏》前后的生死危机与重宝归属","W-C0443",58],["W04-03","W04","第3幕（典庙—团聚）","W-C0463","W-C0501","时值完美世界「少年人皇与七神下界」阶段（W-C0463《典庙》切入），风云汇聚于不老山、石国、石村、火国，在场焦点人物含石昊、小塔、月婵、魔女、五行山、鹏九。","坊间与试炼场盛传不老山异象频发，石昊、小塔、月婵行踪已现。","顺势切入《典庙》现场，踏足不老山亲历本幕开端变局","提前布局截胡或扭转《团聚》前后的生死危机与重宝归属","W-C0482",63],["W04-04","W04","第4幕（不老天尊—无敌柳神）","W-C0502","W-C0540","时值完美世界「少年人皇与七神下界」阶段（W-C0502《不老天尊》切入），风云汇聚于不老山、石村、石国、补天阁，在场焦点人物含石昊、月婵、小塔、柳神、魔女、秦怡宁。","坊间与试炼场盛传不老山异象频发，石昊、月婵、小塔行踪已现。","顺势切入《不老天尊》现场，踏足不老山亲历本幕开端变局","提前布局截胡或扭转《无敌柳神》前后的生死危机与重宝归属","W-C0521",63],["W04-05","W04","第5幕（巨头之战—末路）","W-C0541","W-C0579","时值完美世界「少年人皇与七神下界」阶段（W-C0541《巨头之战》切入），风云汇聚于石国、不老山、虚神界、补天阁，在场焦点人物含石昊、柳神、鸟爷、小塔、鹏九、夏幽雨。","坊间与试炼场盛传石国异象频发，石昊、柳神、鸟爷行踪已现。","顺势切入《巨头之战》现场，踏足石国亲历本幕开端变局","提前布局截胡或扭转《末路》前后的生死危机与重宝归属","W-C0560",58],["W04-06","W04","第6幕（吓破神胆—意外的路）","W-C0580","W-C0618","时值完美世界「少年人皇与七神下界」阶段（W-C0580《吓破神胆》切入），风云汇聚于石国、石村、上界、不老山，在场焦点人物含石昊、黄羽、毛球、小红、秦怡宁、石子陵。","坊间与试炼场盛传石国异象频发，石昊、黄羽、毛球行踪已现。","顺势切入《吓破神胆》现场，踏足石国亲历本幕开端变局","提前布局截胡或扭转《意外的路》前后的生死危机与重宝归属","W-C0599",58],["W05-01","W05","第1幕（上界—危险的秘境）","W-C0619","W-C0651","时值完美世界「初临上界与罪州火桑」阶段（W-C0619《上界》切入），风云汇聚于上界、不老山、元天秘境、石村，在场焦点人物含石昊、打神石、秦昊、皇蝶、石子陵、魔女。","坊间与试炼场盛传上界异象频发，石昊、打神石、秦昊行踪已现。","顺势切入《上界》现场，踏足上界亲历本幕开端变局","提前布局截胡或扭转《危险的秘境》前后的生死危机与重宝归属","W-C0635",65],["W05-02","W05","第2幕（初动—斩仙）","W-C0652","W-C0684","时值完美世界「初临上界与罪州火桑」阶段（W-C0652《初动》切入），风云汇聚于仙殿、上界、不老山、元天秘境，在场焦点人物含石昊、月婵、秦昊、冥子、秦长生、魔女。","坊间与试炼场盛传仙殿异象频发，石昊、月婵、秦昊行踪已现。","顺势切入《初动》现场，踏足仙殿亲历本幕开端变局","提前布局截胡或扭转《斩仙》前后的生死危机与重宝归属","W-C0668",69],["W05-03","W05","第3幕（千钧一发—天之城）","W-C0685","W-C0717","时值完美世界「初临上界与罪州火桑」阶段（W-C0685《千钧一发》切入），风云汇聚于仙殿、上界、魔州、元天秘境，在场焦点人物含石昊、云曦、月婵、秦长生、太阴玉兔、魔女。","坊间与试炼场盛传仙殿异象频发，石昊、云曦、月婵行踪已现。","顺势切入《千钧一发》现场，踏足仙殿亲历本幕开端变局","提前布局截胡或扭转《天之城》前后的生死危机与重宝归属","W-C0701",69],["W05-04","W05","第4幕（入赘？—仙池惊艳）","W-C0718","W-C0750","时值完美世界「初临上界与罪州火桑」阶段（W-C0718《入赘？》切入），风云汇聚于天仙书院、上界、火州、仙殿，在场焦点人物含石昊、齐道临、孔雀神主、曼珠沙华、芙蕖、云曦。","坊间与试炼场盛传天仙书院异象频发，石昊、齐道临、孔雀神主行踪已现。","顺势切入《入赘？》现场，踏足天仙书院亲历本幕开端变局","提前布局截胡或扭转《仙池惊艳》前后的生死危机与重宝归属","W-C0734",70],["W05-05","W05","第5幕（身份泄露—璀璨末世）","W-C0751","W-C0783","时值完美世界「初临上界与罪州火桑」阶段（W-C0751《身份泄露》切入），风云汇聚于天仙书院、火州、上界、仙殿，在场焦点人物含石昊、齐道临、月婵、幽宇、云曦、清漪。","坊间与试炼场盛传天仙书院异象频发，石昊、齐道临、月婵行踪已现。","顺势切入《身份泄露》现场，踏足天仙书院亲历本幕开端变局","提前布局截胡或扭转《璀璨末世》前后的生死危机与重宝归属","W-C0767",70],["W05-06","W05","第6幕（开启三世铜棺—仙道花开）","W-C0784","W-C0816","时值完美世界「初临上界与罪州火桑」阶段（W-C0784《开启三世铜棺》切入），风云汇聚于仙殿、罪州、上界、无人区，在场焦点人物含石昊、齐道临、火灵儿、打神石、清漪、二秃子。","坊间与试炼场盛传仙殿异象频发，石昊、齐道临、火灵儿行踪已现。","顺势切入《开启三世铜棺》现场，踏足仙殿亲历本幕开端变局","提前布局截胡或扭转《仙道花开》前后的生死危机与重宝归属","W-C0800",69],["W06-01","W06","第1幕（仙古—小六子）","W-C0817","W-C0853","时值完美世界「仙古遗地与三千州魁首」阶段（W-C0817《仙古》切入），风云汇聚于仙殿、上界、无人区、罪州，在场焦点人物含石昊、蓝一尘、洛道、路易、打神石、秦昊。","坊间与试炼场盛传仙殿异象频发，石昊、蓝一尘、洛道行踪已现。","顺势切入《仙古》现场，踏足仙殿亲历本幕开端变局","提前布局截胡或扭转《小六子》前后的生死危机与重宝归属","W-C0835",69],["W06-02","W06","第2幕（风姿—葬界）","W-C0854","W-C0890","时值完美世界「仙古遗地与三千州魁首」阶段（W-C0854《风姿》切入），风云汇聚于仙殿、上界、石村、无人区，在场焦点人物含石昊、清漪、曹雨生、打神石、秦昊、石毅。","坊间与试炼场盛传仙殿异象频发，石昊、清漪、曹雨生行踪已现。","顺势切入《风姿》现场，踏足仙殿亲历本幕开端变局","提前布局截胡或扭转《葬界》前后的生死危机与重宝归属","W-C0872",69],["W06-03","W06","第3幕（仙体—仙药园）","W-C0891","W-C0927","时值完美世界「仙古遗地与三千州魁首」阶段（W-C0891《仙体》切入），风云汇聚于黑渊、上界、仙殿、无人区，在场焦点人物含石昊、清漪、堕神子、月婵、打神石、曹雨生。","坊间与试炼场盛传黑渊异象频发，石昊、清漪、堕神子行踪已现。","顺势切入《仙体》现场，踏足黑渊亲历本幕开端变局","提前布局截胡或扭转《仙药园》前后的生死危机与重宝归属","W-C0909",72],["W06-04","W06","第4幕（凤凰巢—魂岛）","W-C0928","W-C0964","时值完美世界「仙古遗地与三千州魁首」阶段（W-C0928《凤凰巢》切入），风云汇聚于仙殿、上界、黑渊、无人区，在场焦点人物含石昊、白龟、打神石、帝昆、钧道、雪琳。","坊间与试炼场盛传仙殿异象频发，石昊、白龟、打神石行踪已现。","顺势切入《凤凰巢》现场，踏足仙殿亲历本幕开端变局","提前布局截胡或扭转《魂岛》前后的生死危机与重宝归属","W-C0946",69],["W06-05","W06","第5幕（天劫又起—群雄来投）","W-C0965","W-C1001","时值完美世界「仙古遗地与三千州魁首」阶段（W-C0965《天劫又起》切入），风云汇聚于仙殿、仙古遗地、无人区、上界，在场焦点人物含石昊、孤剑云、宁川、十冠王、银坤、谪仙。","坊间与试炼场盛传仙殿异象频发，石昊、孤剑云、宁川行踪已现。","顺势切入《天劫又起》现场，踏足仙殿亲历本幕开端变局","提前布局截胡或扭转《群雄来投》前后的生死危机与重宝归属","W-C0983",69],["W06-06","W06","第6幕（波澜—失败）","W-C1002","W-C1039","时值完美世界「仙古遗地与三千州魁首」阶段（W-C1002《波澜》切入），风云汇聚于仙殿、上界、仙古遗地、三千道州，在场焦点人物含石昊、柳神、火灵儿、宁川、魔女、齐道临。","坊间与试炼场盛传仙殿异象频发，石昊、柳神、火灵儿行踪已现。","顺势切入《波澜》现场，踏足仙殿亲历本幕开端变局","提前布局截胡或扭转《失败》前后的生死危机与重宝归属","W-C1021",69],["W07-01","W07","第1幕（入选天神书院—九凰炉）","W-C1040","W-C1086","时值完美世界「天神书院与以身为种」阶段（W-C1040《入选天神书院》切入），风云汇聚于天神书院、无量天、三千道州、无人区，在场焦点人物含石昊、魔女、宁川、火灵儿、火皇、清漪。","坊间与试炼场盛传天神书院异象频发，石昊、魔女、宁川行踪已现。","顺势切入《入选天神书院》现场，踏足天神书院亲历本幕开端变局","提前布局截胡或扭转《九凰炉》前后的生死危机与重宝归属","W-C1063",74],["W07-02","W07","第2幕（怪物—血拼）","W-C1087","W-C1134","时值完美世界「天神书院与以身为种」阶段（W-C1087《怪物》切入），风云汇聚于天神书院、无量天、三千道州、黑渊，在场焦点人物含石昊、风行天、王曦、邀月公主、元青、皇蝶。","坊间与试炼场盛传天神书院异象频发，石昊、风行天、王曦行踪已现。","顺势切入《怪物》现场，踏足天神书院亲历本幕开端变局","提前布局截胡或扭转《血拼》前后的生死危机与重宝归属","W-C1111",74],["W07-03","W07","第3幕（岁月为尊—班门弄斧）","W-C1135","W-C1182","时值完美世界「天神书院与以身为种」阶段（W-C1135《岁月为尊》切入），风云汇聚于天神书院、三千道州、天仙书院、仙古遗地，在场焦点人物含石昊、莫道、王曦、清漪、邀月公主、绿陀。","坊间与试炼场盛传天神书院异象频发，石昊、莫道、王曦行踪已现。","顺势切入《岁月为尊》现场，踏足天神书院亲历本幕开端变局","提前布局截胡或扭转《班门弄斧》前后的生死危机与重宝归属","W-C1159",74],["W07-04","W07","第4幕（羞耻—小天王）","W-C1183","W-C1229","时值完美世界「天神书院与以身为种」阶段（W-C1183《羞耻》切入），风云汇聚于天神书院、三千道州、仙古遗地、大赤天，在场焦点人物含石昊、独孤云、清漪、王曦、元青、莫道。","坊间与试炼场盛传天神书院异象频发，石昊、独孤云、清漪行踪已现。","顺势切入《羞耻》现场，踏足天神书院亲历本幕开端变局","提前布局截胡或扭转《小天王》前后的生死危机与重宝归属","W-C1206",74],["W07-05","W07","第5幕（咄咄逼人—身即是种）","W-C1230","W-C1277","时值完美世界「天神书院与以身为种」阶段（W-C1230《咄咄逼人》切入），风云汇聚于天神书院、无量天、石村、虚神界，在场焦点人物含石昊、紫日天君、小天王、大须陀、蓝仙、曹雨生。","坊间与试炼场盛传天神书院异象频发，石昊、紫日天君、小天王行踪已现。","顺势切入《咄咄逼人》现场，踏足天神书院亲历本幕开端变局","提前布局截胡或扭转《身即是种》前后的生死危机与重宝归属","W-C1254",74],["W07-06","W07","第6幕（不败传奇—边荒告急）","W-C1278","W-C1325","时值完美世界「天神书院与以身为种」阶段（W-C1278《不败传奇》切入），风云汇聚于天神书院、无量天、边荒、异域，在场焦点人物含石昊、血凰狮、天角蚁、紫日天君、曹雨生、大须陀。","坊间与试炼场盛传天神书院异象频发，石昊、血凰狮、天角蚁行踪已现。","顺势切入《不败传奇》现场，踏足天神书院亲历本幕开端变局","提前布局截胡或扭转《边荒告急》前后的生死危机与重宝归属","W-C1302",74],["W07-07","W07","第7幕（绝望之境—阶下囚）","W-C1326","W-C1373","时值完美世界「天神书院与以身为种」阶段（W-C1326《绝望之境》切入），风云汇聚于异域、天神书院、大赤天、边荒，在场焦点人物含石昊、孟天正、曹雨生、天角蚁、紫日天君、戚顾。","坊间与试炼场盛传异域异象频发，石昊、孟天正、曹雨生行踪已现。","顺势切入《绝望之境》现场，踏足异域亲历本幕开端变局","提前布局截胡或扭转《阶下囚》前后的生死危机与重宝归属","W-C1350",80],["W08-01","W08","第1幕（发配边荒—雷灵）","W-C1374","W-C1419","时值完美世界「边荒帝关与安澜遮天」阶段（W-C1374《发配边荒》切入），风云汇聚于异域、边荒、帝关、大赤天，在场焦点人物含石昊、金志飞、金展、曹雨生、王曦、天角蚁。","坊间与试炼场盛传异域异象频发，石昊、金志飞、金展行踪已现。","顺势切入《发配边荒》现场，踏足异域亲历本幕开端变局","提前布局截胡或扭转《雷灵》前后的生死危机与重宝归属","W-C1397",80],["W08-02","W08","第2幕（降服—葬域圣地）","W-C1420","W-C1466","时值完美世界「边荒帝关与安澜遮天」阶段（W-C1420《降服》切入），风云汇聚于异域、帝关、边荒、大赤天，在场焦点人物含石昊、曹雨生、孟天正、王曦、金展、太阴玉兔。","坊间与试炼场盛传异域异象频发，石昊、曹雨生、孟天正行踪已现。","顺势切入《降服》现场，踏足异域亲历本幕开端变局","提前布局截胡或扭转《葬域圣地》前后的生死危机与重宝归属","W-C1443",80],["W08-03","W08","第3幕（万古一角—悲剧的不坏金身）","W-C1467","W-C1512","时值完美世界「边荒帝关与安澜遮天」阶段（W-C1467《万古一角》切入），风云汇聚于异域、帝关、葬地、边荒，在场焦点人物含石昊、黄金狮子、神冥、三藏、俞陀、曹雨生。","坊间与试炼场盛传异域异象频发，石昊、黄金狮子、神冥行踪已现。","顺势切入《万古一角》现场，踏足异域亲历本幕开端变局","提前布局截胡或扭转《悲剧的不坏金身》前后的生死危机与重宝归属","W-C1490",80],["W08-04","W08","第4幕（清蒸还是红烧—不朽王血）","W-C1513","W-C1559","时值完美世界「边荒帝关与安澜遮天」阶段（W-C1513《清蒸还是红烧》切入），风云汇聚于异域、帝关、边荒、大赤天，在场焦点人物含石昊、孟天正、金太君、黄金狮子、金展、曹雨生。","坊间与试炼场盛传异域异象频发，石昊、孟天正、金太君行踪已现。","顺势切入《清蒸还是红烧》现场，踏足异域亲历本幕开端变局","提前布局截胡或扭转《不朽王血》前后的生死危机与重宝归属","W-C1536",80],["W08-05","W08","第5幕（问罪金太君—收获巨丰）","W-C1560","W-C1605","时值完美世界「边荒帝关与安澜遮天」阶段（W-C1560《问罪金太君》切入），风云汇聚于异域、帝关、葬地、边荒，在场焦点人物含石昊、赤蒙泓、余禹、金太君、孟天正、赤王。","坊间与试炼场盛传异域异象频发，石昊、赤蒙泓、余禹行踪已现。","顺势切入《问罪金太君》现场，踏足异域亲历本幕开端变局","提前布局截胡或扭转《收获巨丰》前后的生死危机与重宝归属","W-C1583",80],["W08-06","W08","第6幕（钓轮回岁月—火桑飘零）","W-C1606","W-C1652","时值完美世界「边荒帝关与安澜遮天」阶段（W-C1606《钓轮回岁月》切入），风云汇聚于帝关、异域、边荒、罪州，在场焦点人物含石昊、神冥、三藏、安澜、俞陀、柳神。","坊间与试炼场盛传帝关异象频发，石昊、神冥、三藏行踪已现。","顺势切入《钓轮回岁月》现场，踏足帝关亲历本幕开端变局","提前布局截胡或扭转《火桑飘零》前后的生死危机与重宝归属","W-C1629",78],["W08-07","W08","第7幕（隔在两界—回虚神界）","W-C1653","W-C1699","时值完美世界「边荒帝关与安澜遮天」阶段（W-C1653《隔在两界》切入），风云汇聚于帝关、异域、边荒、虚神界，在场焦点人物含石昊、孟天正、秦长生、十冠王、王长生、赤蒙泓。","坊间与试炼场盛传帝关异象频发，石昊、孟天正、秦长生行踪已现。","顺势切入《隔在两界》现场，踏足帝关亲历本幕开端变局","提前布局截胡或扭转《回虚神界》前后的生死危机与重宝归属","W-C1676",78],["W09-01","W09","第1幕（回归—宇宙湖）","W-C1700","W-C1734","时值完美世界「末法降临与初立天庭」阶段（W-C1700《回归》切入），风云汇聚于仙殿、边荒、虚神界、上界，在场焦点人物含石昊、黄金狮子、秦长生、元青、五行山、云曦。","坊间与试炼场盛传仙殿异象频发，石昊、黄金狮子、秦长生行踪已现。","顺势切入《回归》现场，踏足仙殿亲历本幕开端变局","提前布局截胡或扭转《宇宙湖》前后的生死危机与重宝归属","W-C1717",69],["W09-02","W09","第2幕（第十人—斩记忆）","W-C1735","W-C1769","时值完美世界「末法降临与初立天庭」阶段（W-C1735《第十人》切入），风云汇聚于石村、虚神界、仙域、石国，在场焦点人物含石昊、黄金狮子、赤龙、鸟爷、精璧大爷、云曦。","坊间与试炼场盛传石村异象频发，石昊、黄金狮子、赤龙行踪已现。","顺势切入《第十人》现场，踏足石村亲历本幕开端变局","提前布局截胡或扭转《斩记忆》前后的生死危机与重宝归属","W-C1752",57],["W09-03","W09","第3幕（守株待兔—瓶颈）","W-C1770","W-C1805","时值完美世界「末法降临与初立天庭」阶段（W-C1770《守株待兔》切入），风云汇聚于仙域、仙殿、虚神界、上界，在场焦点人物含石昊、禁区之主、赤龙、曹雨生、精璧大爷、鸟爷。","坊间与试炼场盛传仙域异象频发，石昊、禁区之主、赤龙行踪已现。","顺势切入《守株待兔》现场，踏足仙域亲历本幕开端变局","提前布局截胡或扭转《瓶颈》前后的生死危机与重宝归属","W-C1788",81],["W09-04","W09","第4幕（执念太深—至尊人头飞）","W-C1806","W-C1840","时值完美世界「末法降临与初立天庭」阶段（W-C1806《执念太深》切入），风云汇聚于仙域、仙殿、石村、异域，在场焦点人物含石昊、曹雨生、王十、王长生、王大、黄金狮子。","坊间与试炼场盛传仙域异象频发，石昊、曹雨生、王十行踪已现。","顺势切入《执念太深》现场，踏足仙域亲历本幕开端变局","提前布局截胡或扭转《至尊人头飞》前后的生死危机与重宝归属","W-C1823",81],["W09-05","W09","第5幕（是荒—堤坝世界）","W-C1841","W-C1876","时值完美世界「末法降临与初立天庭」阶段（W-C1841《是荒》切入），风云汇聚于仙域、石村、仙殿、堤坝，在场焦点人物含石昊、禁区之主、水晶头骨、穆青、石钟、赤龙。","坊间与试炼场盛传仙域异象频发，石昊、禁区之主、水晶头骨行踪已现。","顺势切入《是荒》现场，踏足仙域亲历本幕开端变局","提前布局截胡或扭转《堤坝世界》前后的生死危机与重宝归属","W-C1859",81],["W10-01","W10","第1幕（界海—他化千古）","W-C1877","W-C1903","时值完美世界「界海成王与独断万古」阶段（W-C1877《界海》切入），风云汇聚于仙域、盘王城、界海、石村，在场焦点人物含石昊、禁区之主、盘王、敖晟、清漪、赤龙。","坊间与试炼场盛传仙域异象频发，石昊、禁区之主、盘王行踪已现。","顺势切入《界海》现场，踏足仙域亲历本幕开端变局","提前布局截胡或扭转《他化千古》前后的生死危机与重宝归属","W-C1890",81],["W10-02","W10","第2幕（不属于当世—已惘然）","W-C1904","W-C1931","时值完美世界「界海成王与独断万古」阶段（W-C1904《不属于当世》切入），风云汇聚于异域、仙域、界海、石村，在场焦点人物含石昊、赤王、火灵儿、天角蚁、云曦、禁区之主。","坊间与试炼场盛传异域异象频发，石昊、赤王、火灵儿行踪已现。","顺势切入《不属于当世》现场，踏足异域亲历本幕开端变局","提前布局截胡或扭转《已惘然》前后的生死危机与重宝归属","W-C1918",80],["W10-03","W10","第3幕（黑暗之秘—无惧）","W-C1932","W-C1959","时值完美世界「界海成王与独断万古」阶段（W-C1932《黑暗之秘》切入），风云汇聚于仙域、异域、界海、葬地，在场焦点人物含石昊、敖晟、盘王、赤王、太始、元初。","坊间与试炼场盛传仙域异象频发，石昊、敖晟、盘王行踪已现。","顺势切入《黑暗之秘》现场，踏足仙域亲历本幕开端变局","提前布局截胡或扭转《无惧》前后的生死危机与重宝归属","W-C1946",81],["W10-04","W10","第4幕（古丹复活仙王—最后的寂静）","W-C1960","W-C1987","时值完美世界「界海成王与独断万古」阶段（W-C1960《古丹复活仙王》切入），风云汇聚于界海、仙域、异域、虚神界，在场焦点人物含石昊、昆谛、天下第二、仙金道人、柳神、天角蚁。","坊间与试炼场盛传界海异象频发，石昊、昆谛、天下第二行踪已现。","顺势切入《古丹复活仙王》现场，踏足界海亲历本幕开端变局","提前布局截胡或扭转《最后的寂静》前后的生死危机与重宝归属","W-C1974",82],["W10-05","W10","第5幕（界海尽头—独断万古（大结局））","W-C1988","W-C2015","时值完美世界「界海成王与独断万古」阶段（W-C1988《界海尽头》切入），风云汇聚于界海、仙域、终极古地、堤坝，在场焦点人物含石昊、羽帝、鸿帝、苍帝、柳神、灭世老人。","坊间与试炼场盛传界海异象频发，石昊、羽帝、鸿帝行踪已现。","顺势切入《界海尽头》现场，踏足界海亲历本幕开端变局","提前布局截胡或扭转《独断万古（大结局）》前后的生死危机与重宝归属","W-C2002",82],["Z01-01","Z01","第1幕（星空中的青铜巨棺—天宫遗址）","Z-C0001","Z-C0013","从《星空中的青铜巨棺》切入，风云汇聚于泰山，玉皇顶聚会一行共二十九人，在场焦点人物含叶凡、林佳、李小曼、王子文、周毅、刘云志、凯德。","坊间与试炼场盛传泰山异象频发，叶凡、刘云志、李小曼行踪已现。","顺势切入《星空中的青铜巨棺》现场，踏足泰山亲历本幕开端变局","提前布局截胡或扭转《天宫遗址》前后的生死危机与重宝归属","Z-C0007",2],["Z01-02","Z01","第2幕（大雷音寺—荒古禁）","Z-C0014","Z-C0027","时值遮天「九龙拉棺与荒古禁地」阶段（Z-C0014《大雷音寺》切入），风云汇聚于大雷音寺、五色祭坛、北斗、地球，在场焦点人物含叶凡、庞博、刘云志、李长青、周毅、王子文。","坊间与试炼场盛传大雷音寺异象频发，叶凡、庞博、刘云志行踪已现。","顺势切入《大雷音寺》现场，踏足大雷音寺亲历本幕开端变局","提前布局截胡或扭转《荒古禁》前后的生死危机与重宝归属","Z-C0021",3],["Z01-03","Z01","第3幕（神秘果实—道经）","Z-C0028","Z-C0040","时值遮天「九龙拉棺与荒古禁地」阶段（Z-C0028《神秘果实》切入），风云汇聚于灵墟洞天、荒古禁地、东荒、五色祭坛，在场焦点人物含叶凡、庞博、刘云志、李长青、吴清风、周毅。","坊间与试炼场盛传灵墟洞天异象频发，叶凡、庞博、刘云志行踪已现。","顺势切入《神秘果实》现场，踏足灵墟洞天亲历本幕开端变局","提前布局截胡或扭转《道经》前后的生死危机与重宝归属","Z-C0034",19],["Z01-04","Z01","第4幕（开辟苦海—古殿）","Z-C0041","Z-C0054","时值遮天「九龙拉棺与荒古禁地」阶段（Z-C0041《开辟苦海》切入），风云汇聚于灵墟洞天、东荒、荒古禁地，在场焦点人物含庞博、叶凡、韩飞羽、吴清风、韩长老、黎琳。","坊间与试炼场盛传灵墟洞天异象频发，庞博、叶凡、韩飞羽行踪已现。","顺势切入《开辟苦海》现场，踏足灵墟洞天亲历本幕开端变局","提前布局截胡或扭转《古殿》前后的生死危机与重宝归属","Z-C0048",19],["Z02-01","Z02","第1幕（妖帝坟冢—摹刻道纹）","Z-C0055","Z-C0079","时值遮天「妖帝坟冢与母气皆秘」阶段（Z-C0055《妖帝坟冢》切入），风云汇聚于东荒、灵墟洞天、妖帝坟冢，在场焦点人物含叶凡、庞博、吴清风、段德、韩长老。","坊间与试炼场盛传东荒异象频发，叶凡、庞博、吴清风行踪已现。","顺势切入《妖帝坟冢》现场，踏足东荒亲历本幕开端变局","提前布局截胡或扭转《摹刻道纹》前后的生死危机与重宝归属","Z-C0067",18],["Z02-02","Z02","第2幕（夺源—打神桥修士的脸）","Z-C0080","Z-C0105","时值遮天「妖帝坟冢与母气皆秘」阶段（Z-C0080《夺源》切入），风云汇聚于摇光圣地、荒古禁地、东荒、灵墟洞天，在场焦点人物含叶凡、韩长老、李小曼、张文昌、姜汉忠、林佳。","坊间与试炼场盛传摇光圣地异象频发，叶凡、韩长老、李小曼行踪已现。","顺势切入《夺源》现场，踏足摇光圣地亲历本幕开端变局","提前布局截胡或扭转《打神桥修士的脸》前后的生死危机与重宝归属","Z-C0093",24],["Z02-03","Z02","第3幕（无人可挡—非礼啊）","Z-C0106","Z-C0131","时值遮天「妖帝坟冢与母气皆秘」阶段（Z-C0106《无人可挡》切入），风云汇聚于姬家、东荒、摇光圣地、荒古禁地，在场焦点人物含叶凡、姬紫月、姜汉忠、颜如玉、吴清风、秦瑶。","坊间与试炼场盛传姬家异象频发，叶凡、姬紫月、姜汉忠行踪已现。","顺势切入《无人可挡》现场，踏足姬家亲历本幕开端变局","提前布局截胡或扭转《非礼啊》前后的生死危机与重宝归属","Z-C0119",23],["Z02-04","Z02","第4幕（九秘之一—名传南域）","Z-C0132","Z-C0157","时值遮天「妖帝坟冢与母气皆秘」阶段（Z-C0132《九秘之一》切入），风云汇聚于拙峰、姬家、星峰、东荒，在场焦点人物含叶凡、姬紫月、李若愚、孔雀王、姬惠、姬皓月。","坊间与试炼场盛传拙峰异象频发，叶凡、姬紫月、李若愚行踪已现。","顺势切入《九秘之一》现场，踏足拙峰亲历本幕开端变局","提前布局截胡或扭转《名传南域》前后的生死危机与重宝归属","Z-C0145",22],["Z02-05","Z02","第5幕（男人非少年—海阔凭鱼跃）","Z-C0158","Z-C0183","时值遮天「妖帝坟冢与母气皆秘」阶段（Z-C0158《男人非少年》切入），风云汇聚于姬家、摇光圣地、东荒、青铜仙殿，在场焦点人物含叶凡、姚曦、孔雀王、秦瑶、姬惠、姬海月。","坊间与试炼场盛传姬家异象频发，叶凡、姚曦、孔雀王行踪已现。","顺势切入《男人非少年》现场，踏足姬家亲历本幕开端变局","提前布局截胡或扭转《海阔凭鱼跃》前后的生死危机与重宝归属","Z-C0171",23],["Z03-01","Z03","第1幕（源天师—旷世大教）","Z-C0184","Z-C0210","时值遮天「北域源术与紫山初见」阶段（Z-C0184《源天师》切入），风云汇聚于紫山、瑶池、东荒、摇光圣地，在场焦点人物含叶凡、张五爷、姜太虚、涂飞、杨怡、摇光圣子。","坊间与试炼场盛传紫山异象频发，叶凡、张五爷、姜太虚行踪已现。","顺势切入《源天师》现场，踏足紫山亲历本幕开端变局","提前布局截胡或扭转《旷世大教》前后的生死危机与重宝归属","Z-C0197",26],["Z03-02","Z03","第2幕（又见无始—黑太狼）","Z-C0211","Z-C0238","时值遮天「北域源术与紫山初见」阶段（Z-C0211《又见无始》切入），风云汇聚于瑶池、太初古矿、东荒、源城，在场焦点人物含叶凡、摇光圣子、杨怡、姚曦、涂飞、黑皇。","坊间与试炼场盛传瑶池异象频发，叶凡、摇光圣子、杨怡行踪已现。","顺势切入《又见无始》现场，踏足瑶池亲历本幕开端变局","提前布局截胡或扭转《黑太狼》前后的生死危机与重宝归属","Z-C0225",29],["Z03-03","Z03","第3幕（黑皇—稀珍）","Z-C0239","Z-C0265","时值遮天「北域源术与紫山初见」阶段（Z-C0239《黑皇》切入），风云汇聚于姬家、瑶池、摇光圣地、东荒，在场焦点人物含叶凡、黑皇、金翅小鹏王、涂飞、颜如玉、秦瑶。","坊间与试炼场盛传姬家异象频发，叶凡、黑皇、金翅小鹏王行踪已现。","顺势切入《黑皇》现场，踏足姬家亲历本幕开端变局","提前布局截胡或扭转《稀珍》前后的生死危机与重宝归属","Z-C0252",23],["Z03-04","Z03","第4幕（复苏的圣体遗骸—石器——神藏）","Z-C0266","Z-C0293","时值遮天「北域源术与紫山初见」阶段（Z-C0266《复苏的圣体遗骸》切入），风云汇聚于姬家、东荒、瑶池、紫山，在场焦点人物含叶凡、黑皇、段德、庞博、秦瑶、涂飞。","坊间与试炼场盛传姬家异象频发，叶凡、黑皇、段德行踪已现。","顺势切入《复苏的圣体遗骸》现场，踏足姬家亲历本幕开端变局","提前布局截胡或扭转《石器——神藏》前后的生死危机与重宝归属","Z-C0280",23],["Z03-05","Z03","第5幕（恐怖的老道—北域震动）","Z-C0294","Z-C0321","时值遮天「北域源术与紫山初见」阶段（Z-C0294《恐怖的老道》切入），风云汇聚于姬家、东荒、紫山、太初古矿，在场焦点人物含叶凡、涂飞、黑皇、段德、姬碧月、薇薇。","坊间与试炼场盛传姬家异象频发，叶凡、涂飞、黑皇行踪已现。","顺势切入《恐怖的老道》现场，踏足姬家亲历本幕开端变局","提前布局截胡或扭转《北域震动》前后的生死危机与重宝归属","Z-C0308",23],["Z04-01","Z04","第1幕（圣城—古圣地大龙）","Z-C0322","Z-C0360","时值遮天「圣城赌石与神王出世」阶段（Z-C0322《圣城》切入），风云汇聚于姜家、圣城、紫山、东荒，在场焦点人物含叶凡、李黑水、涂飞、妖月空、安妙依、黑皇。","坊间与试炼场盛传姜家异象频发，叶凡、李黑水、涂飞行踪已现。","顺势切入《圣城》现场，踏足姜家亲历本幕开端变局","提前布局截胡或扭转《古圣地大龙》前后的生死危机与重宝归属","Z-C0341",28],["Z04-02","Z04","第2幕（绝世万龙巢—坐等天下圣主来拜）","Z-C0361","Z-C0399","时值遮天「圣城赌石与神王出世」阶段（Z-C0361《绝世万龙巢》切入），风云汇聚于姜家、姬家、紫山、万龙巢，在场焦点人物含叶凡、李黑水、涂飞、姜太虚、黑皇、庞博。","坊间与试炼场盛传姜家异象频发，叶凡、李黑水、涂飞行踪已现。","顺势切入《绝世万龙巢》现场，踏足姜家亲历本幕开端变局","提前布局截胡或扭转《坐等天下圣主来拜》前后的生死危机与重宝归属","Z-C0380",28],["Z04-03","Z04","第3幕（叶凡与诸圣地—震动）","Z-C0400","Z-C0438","时值遮天「圣城赌石与神王出世」阶段（Z-C0400《叶凡与诸圣地》切入），风云汇聚于东荒、荒古禁地、姜家、姬家，在场焦点人物含叶凡、安妙依、李黑水、黑皇、涂飞、姜神王。","坊间与试炼场盛传东荒异象频发，叶凡、安妙依、李黑水行踪已现。","顺势切入《叶凡与诸圣地》现场，踏足东荒亲历本幕开端变局","提前布局截胡或扭转《震动》前后的生死危机与重宝归属","Z-C0419",18],["Z04-04","Z04","第4幕（再入太玄—天璇）","Z-C0439","Z-C0477","时值遮天「圣城赌石与神王出世」阶段（Z-C0439《再入太玄》切入），风云汇聚于不死山、东荒、拙峰、姬家，在场焦点人物含叶凡、黑皇、华云飞、庞博、小囡囡、李黑水。","坊间与试炼场盛传不死山异象频发，叶凡、黑皇、华云飞行踪已现。","顺势切入《再入太玄》现场，踏足不死山亲历本幕开端变局","提前布局截胡或扭转《天璇》前后的生死危机与重宝归属","Z-C0458",13],["Z04-05","Z04","第5幕（神婴—赴瑶池）","Z-C0478","Z-C0516","时值遮天「圣城赌石与神王出世」阶段（Z-C0478《神婴》切入），风云汇聚于圣崖、东荒、姜家、瑶池，在场焦点人物含叶凡、黑皇、李黑水、老疯子、小囡囡、姜怀仁。","坊间与试炼场盛传圣崖异象频发，叶凡、黑皇、李黑水行踪已现。","顺势切入《神婴》现场，踏足圣崖亲历本幕开端变局","提前布局截胡或扭转《赴瑶池》前后的生死危机与重宝归属","Z-C0497",30],["Z04-06","Z04","第6幕（结交猴子—一卷古经）","Z-C0517","Z-C0555","时值遮天「圣城赌石与神王出世」阶段（Z-C0517《结交猴子》切入），风云汇聚于瑶池、东荒、万龙巢、中州，在场焦点人物含叶凡、黑皇、圣皇子、李黑水、孔雀王、小囡囡。","坊间与试炼场盛传瑶池异象频发，叶凡、黑皇、圣皇子行踪已现。","顺势切入《结交猴子》现场，踏足瑶池亲历本幕开端变局","提前布局截胡或扭转《一卷古经》前后的生死危机与重宝归属","Z-C0536",29],["Z05-01","Z05","第1幕（毗邻奇士府—叫嚣天下）","Z-C0556","Z-C0596","时值遮天「中州奇士与横渡紫微」阶段（Z-C0556《毗邻奇士府》切入），风云汇聚于奇士府、南岭、中州、大夏，在场焦点人物含叶凡、段德、老瞎子、齐祸水、姬紫月、姬皓月。","坊间与试炼场盛传奇士府异象频发，叶凡、段德、老瞎子行踪已现。","顺势切入《毗邻奇士府》现场，踏足奇士府亲历本幕开端变局","提前布局截胡或扭转《叫嚣天下》前后的生死危机与重宝归属","Z-C0576",33],["Z05-02","Z05","第2幕（霸气—对决北帝）","Z-C0597","Z-C0638","时值遮天「中州奇士与横渡紫微」阶段（Z-C0597《霸气》切入），风云汇聚于中州、奇士府、秦岭、东荒，在场焦点人物含叶凡、华云飞、王腾、庞博、李小曼、圣皇子。","坊间与试炼场盛传中州异象频发，叶凡、华云飞、王腾行踪已现。","顺势切入《霸气》现场，踏足中州亲历本幕开端变局","提前布局截胡或扭转《对决北帝》前后的生死危机与重宝归属","Z-C0618",33],["Z05-03","Z05","第3幕（化仙池—九秘间分胜负）","Z-C0639","Z-C0680","时值遮天「中州奇士与横渡紫微」阶段（Z-C0639《化仙池》切入），风云汇聚于姬家、东荒、中州、九黎，在场焦点人物含叶凡、王腾、庞博、姬紫月、欧阳晔、李黑水。","坊间与试炼场盛传姬家异象频发，叶凡、王腾、庞博行踪已现。","顺势切入《化仙池》现场，踏足姬家亲历本幕开端变局","提前布局截胡或扭转《九秘间分胜负》前后的生死危机与重宝归属","Z-C0660",23],["Z05-04","Z05","第4幕（姬族—古皇神言）","Z-C0681","Z-C0722","时值遮天「中州奇士与横渡紫微」阶段（Z-C0681《姬族》切入），风云汇聚于姬家、紫微、五色祭坛、北斗，在场焦点人物含叶凡、燕一夕、老疯子、厉天、黑皇、姬紫月。","坊间与试炼场盛传姬家异象频发，叶凡、燕一夕、老疯子行踪已现。","顺势切入《姬族》现场，踏足姬家亲历本幕开端变局","提前布局截胡或扭转《古皇神言》前后的生死危机与重宝归属","Z-C0702",23],["Z05-05","Z05","第5幕（天纵之资—举世瞩目）","Z-C0723","Z-C0764","时值遮天「中州奇士与横渡紫微」阶段（Z-C0723《天纵之资》切入），风云汇聚于北斗、南岭、北原、紫微，在场焦点人物含叶凡、厉天、燕一夕、南妖、李黑水、姬紫月。","坊间与试炼场盛传北斗异象频发，叶凡、厉天、燕一夕行踪已现。","顺势切入《天纵之资》现场，踏足北斗亲历本幕开端变局","提前布局截胡或扭转《举世瞩目》前后的生死危机与重宝归属","Z-C0744",1],["Z05-06","Z05","第6幕（引敌入南岭—经卷）","Z-C0765","Z-C0806","时值遮天「中州奇士与横渡紫微」阶段（Z-C0765《引敌入南岭》切入），风云汇聚于南岭、北原、紫山、东荒，在场焦点人物含叶凡、段德、老瞎子、张林、安妙依、厉天。","坊间与试炼场盛传南岭异象频发，叶凡、段德、老瞎子行踪已现。","顺势切入《引敌入南岭》现场，踏足南岭亲历本幕开端变局","提前布局截胡或扭转《经卷》前后的生死危机与重宝归属","Z-C0786",37],["Z06-01","Z06","第1幕（万族盛会—落幕）","Z-C0807","Z-C0831","时值遮天「万族盛会与圣体君临」阶段（Z-C0807《万族盛会》切入），风云汇聚于瑶池、神蚕岭、大夏、火麟洞，在场焦点人物含叶凡、圣皇子、天皇子、段德、黑皇、神蚕公主。","坊间与试炼场盛传瑶池异象频发，叶凡、圣皇子、天皇子行踪已现。","顺势切入《万族盛会》现场，踏足瑶池亲历本幕开端变局","提前布局截胡或扭转《落幕》前后的生死危机与重宝归属","Z-C0819",29],["Z06-02","Z06","第2幕（一座坟—背对众生）","Z-C0832","Z-C0856","时值遮天「万族盛会与圣体君临」阶段（Z-C0832《一座坟》切入），风云汇聚于火麟洞、五色祭坛、东荒、原始湖，在场焦点人物含叶凡、黑皇、齐罗、圣皇子、段德、厉天。","坊间与试炼场盛传火麟洞异象频发，叶凡、黑皇、齐罗行踪已现。","顺势切入《一座坟》现场，踏足火麟洞亲历本幕开端变局","提前布局截胡或扭转《背对众生》前后的生死危机与重宝归属","Z-C0844",31],["Z06-03","Z06","第3幕（有缺仙链—血腥杀局拉开大幕）","Z-C0857","Z-C0882","时值遮天「万族盛会与圣体君临」阶段（Z-C0857《有缺仙链》切入），风云汇聚于原始湖、荒古禁地、姬家、五色祭坛，在场焦点人物含叶凡、元古、庞博、黑皇、圣皇子、斗战胜佛。","坊间与试炼场盛传原始湖异象频发，叶凡、元古、庞博行踪已现。","顺势切入《有缺仙链》现场，踏足原始湖亲历本幕开端变局","提前布局截胡或扭转《血腥杀局拉开大幕》前后的生死危机与重宝归属","Z-C0870",31],["Z06-04","Z06","第4幕（坑杀自己—不死谜）","Z-C0883","Z-C0907","时值遮天「万族盛会与圣体君临」阶段（Z-C0883《坑杀自己》切入），风云汇聚于中州、西漠、太初古矿、东荒，在场焦点人物含叶凡、段德、圣皇子、黑皇、庞博、姬紫月。","坊间与试炼场盛传中州异象频发，叶凡、段德、圣皇子行踪已现。","顺势切入《坑杀自己》现场，踏足中州亲历本幕开端变局","提前布局截胡或扭转《不死谜》前后的生死危机与重宝归属","Z-C0895",33],["Z06-05","Z06","第5幕（仙料与血祭—怎是一个惨字了得）","Z-C0908","Z-C0933","时值遮天「万族盛会与圣体君临」阶段（Z-C0908《仙料与血祭》切入），风云汇聚于五色祭坛、中州、北斗、荧惑，在场焦点人物含叶凡、李小曼、齐罗、段德、华云飞、黑皇。","坊间与试炼场盛传五色祭坛异象频发，叶凡、李小曼、齐罗行踪已现。","顺势切入《仙料与血祭》现场，踏足五色祭坛亲历本幕开端变局","提前布局截胡或扭转《怎是一个惨字了得》前后的生死危机与重宝归属","Z-C0921",33],["Z07-01","Z07","第1幕（冲向地球—古星枯竭的原因）","Z-C0934","Z-C0972","时值遮天「重返地球与连斩宿敌」阶段（Z-C0934《冲向地球》切入），风云汇聚于地球、泰山、北斗、大夏，在场焦点人物含叶凡、庞博、葛洪、圣皇子、小松、张文昌。","坊间与试炼场盛传地球异象频发，叶凡、庞博、葛洪行踪已现。","顺势切入《冲向地球》现场，踏足地球亲历本幕开端变局","提前布局截胡或扭转《古星枯竭的原因》前后的生死危机与重宝归属","Z-C0953",2],["Z07-02","Z07","第2幕（杀者将现—贯古）","Z-C0973","Z-C1012","时值遮天「重返地球与连斩宿敌」阶段（Z-C0973《杀者将现》切入），风云汇聚于昆仑、地球、圣城、北斗，在场焦点人物含叶凡、小松、龙马、老子、圣皇子、天皇子。","坊间与试炼场盛传昆仑异象频发，叶凡、小松、龙马行踪已现。","顺势切入《杀者将现》现场，踏足昆仑亲历本幕开端变局","提前布局截胡或扭转《贯古》前后的生死危机与重宝归属","Z-C0993",42],["Z07-03","Z07","第3幕（万物源鼎—古皇子齐至）","Z-C1013","Z-C1051","时值遮天「重返地球与连斩宿敌」阶段（Z-C1013《万物源鼎》切入），风云汇聚于蓬莱、瑶池、北斗、东荒，在场焦点人物含叶凡、龙马、天皇子、黑皇、叶瞳、杨怡。","坊间与试炼场盛传蓬莱异象频发，叶凡、龙马、天皇子行踪已现。","顺势切入《万物源鼎》现场，踏足蓬莱亲历本幕开端变局","提前布局截胡或扭转《古皇子齐至》前后的生死危机与重宝归属","Z-C1032",44],["Z07-04","Z07","第4幕（声东击西—返祖古皇）","Z-C1052","Z-C1091","时值遮天「重返地球与连斩宿敌」阶段（Z-C1052《声东击西》切入），风云汇聚于东荒、须弥山、西漠、奇士府，在场焦点人物含叶凡、天皇子、圣皇子、黑皇、安妙依、神蚕公主。","坊间与试炼场盛传东荒异象频发，叶凡、天皇子、圣皇子行踪已现。","顺势切入《声东击西》现场，踏足东荒亲历本幕开端变局","提前布局截胡或扭转《返祖古皇》前后的生死危机与重宝归属","Z-C1072",18],["Z07-05","Z07","第5幕（战皇天女—打劫外星人）","Z-C1092","Z-C1130","时值遮天「重返地球与连斩宿敌」阶段（Z-C1092《战皇天女》切入），风云汇聚于奇士府、青铜仙殿、荒古禁地、五色祭坛，在场焦点人物含叶凡、盖九幽、黑皇、段德、龙马、花花。","坊间与试炼场盛传奇士府异象频发，叶凡、盖九幽、黑皇行踪已现。","顺势切入《战皇天女》现场，踏足奇士府亲历本幕开端变局","提前布局截胡或扭转《打劫外星人》前后的生死危机与重宝归属","Z-C1111",33],["Z07-06","Z07","第6幕（生命星域—目标北斗）","Z-C1131","Z-C1170","时值遮天「重返地球与连斩宿敌」阶段（Z-C1131《生命星域》切入），风云汇聚于北斗、太初古矿、不死山、永恒星域，在场焦点人物含叶凡、南妖、姬皓月、黑皇、庞博。","坊间与试炼场盛传北斗异象频发，叶凡、南妖、姬皓月行踪已现。","顺势切入《生命星域》现场，踏足北斗亲历本幕开端变局","提前布局截胡或扭转《目标北斗》前后的生死危机与重宝归属","Z-C1151",1],["Z08-01","Z08","第1幕（横渡宇宙—钓鱼）","Z-C1171","Z-C1219","时值遮天「扫灭杀朝与星空古路」阶段（Z-C1171《横渡宇宙》切入），风云汇聚于北斗、太初古矿、火麟洞、不死山，在场焦点人物含叶凡、圣皇子、黑皇、齐罗、叶瞳、姬子。","坊间与试炼场盛传北斗异象频发，叶凡、圣皇子、黑皇行踪已现。","顺势切入《横渡宇宙》现场，踏足北斗亲历本幕开端变局","提前布局截胡或扭转《钓鱼》前后的生死危机与重宝归属","Z-C1195",1],["Z08-02","Z08","第2幕（龙巢祸—帝路黯然）","Z-C1220","Z-C1268","时值遮天「扫灭杀朝与星空古路」阶段（Z-C1220《龙巢祸》切入），风云汇聚于万龙巢、北斗、火麟洞、星空古路，在场焦点人物含叶凡、龙马、火麒子、帝天、龙女、黑皇。","坊间与试炼场盛传万龙巢异象频发，叶凡、龙马、火麒子行踪已现。","顺势切入《龙巢祸》现场，踏足万龙巢亲历本幕开端变局","提前布局截胡或扭转《帝路黯然》前后的生死危机与重宝归属","Z-C1244",31],["Z08-03","Z08","第3幕（阴云密布—故人相逢）","Z-C1269","Z-C1317","时值遮天「扫灭杀朝与星空古路」阶段（Z-C1269《阴云密布》切入），风云汇聚于星空古路、圣城、北斗、瑶池，在场焦点人物含叶凡、龙马、老疯子、帝天、龙女、盖九幽。","坊间与试炼场盛传星空古路异象频发，叶凡、龙马、老疯子行踪已现。","顺势切入《阴云密布》现场，踏足星空古路亲历本幕开端变局","提前布局截胡或扭转《故人相逢》前后的生死危机与重宝归属","Z-C1293",9],["Z08-04","Z08","第4幕（岁月如梭—唯我）","Z-C1318","Z-C1366","时值遮天「扫灭杀朝与星空古路」阶段（Z-C1318《岁月如梭》切入），风云汇聚于地府、星空古路、北斗、须弥山，在场焦点人物含叶凡、霸王、龙马、杨熙、戚天、南妖。","坊间与试炼场盛传地府异象频发，叶凡、霸王、龙马行踪已现。","顺势切入《岁月如梭》现场，踏足地府亲历本幕开端变局","提前布局截胡或扭转《唯我》前后的生死危机与重宝归属","Z-C1342",10],["Z08-05","Z08","第5幕（止—诛仙四剑？）","Z-C1367","Z-C1415","时值遮天「扫灭杀朝与星空古路」阶段（Z-C1367《止》切入），风云汇聚于地府、星空古路、北斗、永恒星域，在场焦点人物含叶凡、庞博、龙马、帝天、戚天、莘岚。","坊间与试炼场盛传地府异象频发，叶凡、庞博、龙马行踪已现。","顺势切入《止》现场，踏足地府亲历本幕开端变局","提前布局截胡或扭转《诛仙四剑？》前后的生死危机与重宝归属","Z-C1391",10],["Z08-06","Z08","第6幕（五年—意外之变）","Z-C1416","Z-C1464","时值遮天「扫灭杀朝与星空古路」阶段（Z-C1416《五年》切入），风云汇聚于姬家、北斗、须弥山、万龙巢，在场焦点人物含叶凡、庞博、龙马、姬紫月、姬皓月、圣皇子。","坊间与试炼场盛传姬家异象频发，叶凡、庞博、龙马行踪已现。","顺势切入《五年》现场，踏足姬家亲历本幕开端变局","提前布局截胡或扭转《意外之变》前后的生死危机与重宝归属","Z-C1440",23],["Z08-07","Z08","第7幕（夺仙剑—另有皇）","Z-C1465","Z-C1514","时值遮天「扫灭杀朝与星空古路」阶段（Z-C1465《夺仙剑》切入），风云汇聚于须弥山、北斗、西漠、姬家，在场焦点人物含叶凡、姬紫月、庞博、龙马、神蚕公主、叶瞳。","坊间与试炼场盛传须弥山异象频发，叶凡、姬紫月、庞博行踪已现。","顺势切入《夺仙剑》现场，踏足须弥山亲历本幕开端变局","提前布局截胡或扭转《另有皇》前后的生死危机与重宝归属","Z-C1490",35],["Z09-01","Z09","第1幕（黑暗风云！—远征）","Z-C1515","Z-C1548","时值遮天「成仙路开与黑暗动乱」阶段（Z-C1515《黑暗风云！》切入），风云汇聚于紫微、瑶池、昆仑、北斗，在场焦点人物含叶凡、厉天、小囡囡、燕一夕、叶瞳、姜逸飞。","坊间与试炼场盛传紫微异象频发，叶凡、厉天、小囡囡行踪已现。","顺势切入《黑暗风云！》现场，踏足紫微亲历本幕开端变局","提前布局截胡或扭转《远征》前后的生死危机与重宝归属","Z-C1532",4],["Z09-02","Z09","第2幕（黑皇—可怕变局）","Z-C1549","Z-C1582","时值遮天「成仙路开与黑暗动乱」阶段（Z-C1549《黑皇》切入），风云汇聚于北斗、姬家、荒古禁地、紫山，在场焦点人物含叶凡、黑皇、圣皇子、姬子、姬皓月、无始大帝。","坊间与试炼场盛传北斗异象频发，叶凡、黑皇、圣皇子行踪已现。","顺势切入《黑皇》现场，踏足北斗亲历本幕开端变局","提前布局截胡或扭转《可怕变局》前后的生死危机与重宝归属","Z-C1566",1],["Z09-03","Z09","第3幕（轮回之主—无圣体）","Z-C1583","Z-C1616","时值遮天「成仙路开与黑暗动乱」阶段（Z-C1583《轮回之主》切入），风云汇聚于北斗、神墟、圣崖、不死山，在场焦点人物含叶凡、轮回之主、石皇、弃天至尊、黑皇、神墟之主。","坊间与试炼场盛传北斗异象频发，叶凡、轮回之主、石皇行踪已现。","顺势切入《轮回之主》现场，踏足北斗亲历本幕开端变局","提前布局截胡或扭转《无圣体》前后的生死危机与重宝归属","Z-C1600",1],["Z09-04","Z09","第4幕（风云再起—老族长）","Z-C1617","Z-C1650","时值遮天「成仙路开与黑暗动乱」阶段（Z-C1617《风云再起》切入），风云汇聚于地府、紫微、瑶池、北斗，在场焦点人物含叶凡、黑皇、杨熙、花花、神尊、姬成道。","坊间与试炼场盛传地府异象频发，叶凡、黑皇、杨熙行踪已现。","顺势切入《风云再起》现场，踏足地府亲历本幕开端变局","提前布局截胡或扭转《老族长》前后的生死危机与重宝归属","Z-C1634",10],["Z09-05","Z09","第5幕（帝子战场—地府敌）","Z-C1651","Z-C1685","时值遮天「成仙路开与黑暗动乱」阶段（Z-C1651《帝子战场》切入），风云汇聚于地府、北斗、万龙巢、五色祭坛，在场焦点人物含叶凡、黑皇、龙女、圣皇子、花花、庞博。","坊间与试炼场盛传地府异象频发，叶凡、黑皇、龙女行踪已现。","顺势切入《帝子战场》现场，踏足地府亲历本幕开端变局","提前布局截胡或扭转《地府敌》前后的生死危机与重宝归属","Z-C1668",10],["Z10-01","Z10","第1幕（誓要大成—盖世英杰）","Z-C1686","Z-C1712","时值遮天「逆天证帝与三帝入仙域」阶段（Z-C1686《誓要大成》切入），风云汇聚于地府、北斗、大夏、昆仑，在场焦点人物含叶凡、小松、帝尊、叶瞳、不死天皇、砍柴老人。","坊间与试炼场盛传地府异象频发，叶凡、小松、帝尊行踪已现。","顺势切入《誓要大成》现场，踏足地府亲历本幕开端变局","提前布局截胡或扭转《盖世英杰》前后的生死危机与重宝归属","Z-C1699",10],["Z10-02","Z10","第2幕（血花点点—九重仙劫）","Z-C1713","Z-C1739","时值遮天「逆天证帝与三帝入仙域」阶段（Z-C1713《血花点点》切入），风云汇聚于地府、飞仙星、昆仑、北斗，在场焦点人物含叶凡、黑皇、砍柴老人、不死天皇、叶瞳、帝尊。","坊间与试炼场盛传地府异象频发，叶凡、黑皇、砍柴老人行踪已现。","顺势切入《血花点点》现场，踏足地府亲历本幕开端变局","提前布局截胡或扭转《九重仙劫》前后的生死危机与重宝归属","Z-C1726",10],["Z10-03","Z10","第3幕（蜕变与煎熬—路卡）","Z-C1740","Z-C1766","时值遮天「逆天证帝与三帝入仙域」阶段（Z-C1740《蜕变与煎熬》切入），风云汇聚于地府、北斗、不死山、飞仙星，在场焦点人物含叶凡、石皇、逍遥天尊、帝尊、万龙皇、镇狱皇。","坊间与试炼场盛传地府异象频发，叶凡、石皇、逍遥天尊行踪已现。","顺势切入《蜕变与煎熬》现场，踏足地府亲历本幕开端变局","提前布局截胡或扭转《路卡》前后的生死危机与重宝归属","Z-C1753",10],["Z10-04","Z10","第4幕（二尊—无对手）","Z-C1767","Z-C1793","时值遮天「逆天证帝与三帝入仙域」阶段（Z-C1767《二尊》切入），风云汇聚于北斗、神墟、不死山、仙陵，在场焦点人物含叶凡、叶瞳、杨熙、圣皇子、小松、老疯子。","坊间与试炼场盛传北斗异象频发，叶凡、叶瞳、杨熙行踪已现。","顺势切入《二尊》现场，踏足北斗亲历本幕开端变局","提前布局截胡或扭转《无对手》前后的生死危机与重宝归属","Z-C1780",1],["Z10-05","Z10","第5幕（大世凋零—遮天）","Z-C1794","Z-C1821","时值遮天「逆天证帝与三帝入仙域」阶段（Z-C1794《大世凋零》切入），风云汇聚于北斗、地球、不死山、泰山，在场焦点人物含叶凡、小松、黑皇、段德、庞博、不死天皇。","坊间与试炼场盛传北斗异象频发，叶凡、小松、黑皇行踪已现。","顺势切入《大世凋零》现场，踏足北斗亲历本幕开端变局","提前布局截胡或扭转《遮天》前后的生死危机与重宝归属","Z-C1808",1],["S01-01","S01","第1幕（沙漠中的彼岸花—我家门前有大坑）","S-C0001","S-C0036","时值圣墟「青铜昆仑与枷锁初破」阶段（S-C0001《沙漠中的彼岸花》切入），风云汇聚于太行山、昆仑、顺天、地球，在场焦点人物含楚风、黄牛、林诺依、银翅天神。","坊间与试炼场盛传太行山异象频发，楚风、黄牛、林诺依行踪已现。","顺势切入《沙漠中的彼岸花》现场，踏足太行山亲历本幕开端变局","提前布局截胡或扭转《我家门前有大坑》前后的生死危机与重宝归属","S-C0019",104],["S01-02","S01","第2幕（寻觅—举世震惊）","S-C0037","S-C0072","时值圣墟「青铜昆仑与枷锁初破」阶段（S-C0037《寻觅》切入），风云汇聚于太行山、昆仑、嵩山、顺天，在场焦点人物含楚风、黄牛、林诺依、白蛇、银翅天神、金刚。","坊间与试炼场盛传太行山异象频发，楚风、黄牛、林诺依行踪已现。","顺势切入《寻觅》现场，踏足太行山亲历本幕开端变局","提前布局截胡或扭转《举世震惊》前后的生死危机与重宝归属","S-C0055",104],["S01-03","S01","第3幕（千万年未有之变局—新霸主）","S-C0073","S-C0108","时值圣墟「青铜昆仑与枷锁初破」阶段（S-C0073《千万年未有之变局》切入），风云汇聚于顺天、嵩山、太行山、昆仑，在场焦点人物含楚风、姜洛神、黄牛、楚致远、王静、夏千语。","坊间与试炼场盛传顺天异象频发，楚风、姜洛神、黄牛行踪已现。","顺势切入《千万年未有之变局》现场，踏足顺天亲历本幕开端变局","提前布局截胡或扭转《新霸主》前后的生死危机与重宝归属","S-C0091",104],["S01-04","S01","第4幕（七大门派—黑白两道通吃）","S-C0109","S-C0144","时值圣墟「青铜昆仑与枷锁初破」阶段（S-C0109《七大门派》切入），风云汇聚于顺天、泰山、封禅之地、昆仑，在场焦点人物含楚风、陆通、姜洛神、夏千语、大黑牛、林诺依。","坊间与试炼场盛传顺天异象频发，楚风、陆通、姜洛神行踪已现。","顺势切入《七大门派》现场，踏足顺天亲历本幕开端变局","提前布局截胡或扭转《黑白两道通吃》前后的生死危机与重宝归属","S-C0127",104],["S01-05","S01","第5幕（女神相约—王者争霸）","S-C0145","S-C0180","时值圣墟「青铜昆仑与枷锁初破」阶段（S-C0145《女神相约》切入），风云汇聚于昆仑、顺天、封禅之地、太行山，在场焦点人物含楚风、大黑牛、黄牛、熊坤、姜洛神、胡生。","坊间与试炼场盛传昆仑异象频发，楚风、大黑牛、黄牛行踪已现。","顺势切入《女神相约》现场，踏足昆仑亲历本幕开端变局","提前布局截胡或扭转《王者争霸》前后的生死危机与重宝归属","S-C0163",100],["S02-01","S02","第1幕（风起云涌—神话古籍）","S-C0181","S-C0216","时值圣墟「封禅争锋与场域入门」阶段（S-C0181《风起云涌》切入），风云汇聚于昆仑、顺天、龙虎山、太行山，在场焦点人物含楚风、黄牛、大黑牛、姜洛神、熊坤、东北虎。","坊间与试炼场盛传昆仑异象频发，楚风、黄牛、大黑牛行踪已现。","顺势切入《风起云涌》现场，踏足昆仑亲历本幕开端变局","提前布局截胡或扭转《神话古籍》前后的生死危机与重宝归属","S-C0199",100],["S02-02","S02","第2幕（无敌术—凶猛无敌）","S-C0217","S-C0252","时值圣墟「封禅争锋与场域入门」阶段（S-C0217《无敌术》切入），风云汇聚于龙虎山、昆仑、顺天、地球，在场焦点人物含楚风、黄牛、大黑牛、林诺依、东北虎、卢诗韵。","坊间与试炼场盛传龙虎山异象频发，楚风、黄牛、大黑牛行踪已现。","顺势切入《无敌术》现场，踏足龙虎山亲历本幕开端变局","提前布局截胡或扭转《凶猛无敌》前后的生死危机与重宝归属","S-C0235",102],["S02-03","S02","第3幕（融会贯通—收割）","S-C0253","S-C0288","时值圣墟「封禅争锋与场域入门」阶段（S-C0253《融会贯通》切入），风云汇聚于龙虎山、普陀山、嵩山、昆仑，在场焦点人物含楚风、大黑牛、黄牛、东北虎、陆通、姜洛神。","坊间与试炼场盛传龙虎山异象频发，楚风、大黑牛、黄牛行踪已现。","顺势切入《融会贯通》现场，踏足龙虎山亲历本幕开端变局","提前布局截胡或扭转《收割》前后的生死危机与重宝归属","S-C0271",102],["S02-04","S02","第4幕（援救—出山）","S-C0289","S-C0324","时值圣墟「封禅争锋与场域入门」阶段（S-C0289《援救》切入），风云汇聚于昆仑、地球、龙虎山、顺天，在场焦点人物含楚风、黄牛、大黑牛、东北虎、陆通、老驴。","坊间与试炼场盛传昆仑异象频发，楚风、黄牛、大黑牛行踪已现。","顺势切入《援救》现场，踏足昆仑亲历本幕开端变局","提前布局截胡或扭转《出山》前后的生死危机与重宝归属","S-C0307",100],["S02-05","S02","第5幕（群雄汇聚—亢龙有悔）","S-C0325","S-C0360","时值圣墟「封禅争锋与场域入门」阶段（S-C0325《群雄汇聚》切入），风云汇聚于地球、泰山、封禅之地、普陀山，在场焦点人物含楚风、林诺依、姜洛神、黄牛、熊坤、胡生。","坊间与试炼场盛传地球异象频发，楚风、林诺依、姜洛神行踪已现。","顺势切入《群雄汇聚》现场，踏足地球亲历本幕开端变局","提前布局截胡或扭转《亢龙有悔》前后的生死危机与重宝归属","S-C0343",99],["S03-01","S03","第1幕（进化皇朝—西狩获麟）","S-C0361","S-C0399","时值圣墟「屠圣卖神子与妖妖护道」阶段（S-C0361《进化皇朝》切入），风云汇聚于地球、嵩山、昆仑、蓬莱，在场焦点人物含楚风、大黑牛、黄牛、东北虎、林诺依、欧阳风。","坊间与试炼场盛传地球异象频发，楚风、大黑牛、黄牛行踪已现。","顺势切入《进化皇朝》现场，踏足地球亲历本幕开端变局","提前布局截胡或扭转《西狩获麟》前后的生死危机与重宝归属","S-C0380",99],["S03-02","S03","第2幕（麒麟旧巢—多宝道人）","S-C0400","S-C0439","时值圣墟「屠圣卖神子与妖妖护道」阶段（S-C0400《麒麟旧巢》切入），风云汇聚于地球、蓬莱、星路、昆仑，在场焦点人物含楚风、林诺依、陆通、黄牛、胡生、姜洛神。","坊间与试炼场盛传地球异象频发，楚风、林诺依、陆通行踪已现。","顺势切入《麒麟旧巢》现场，踏足地球亲历本幕开端变局","提前布局截胡或扭转《多宝道人》前后的生死危机与重宝归属","S-C0420",99],["S03-03","S03","第3幕（假子与真子—无敌画卷）","S-C0440","S-C0479","时值圣墟「屠圣卖神子与妖妖护道」阶段（S-C0440《假子与真子》切入），风云汇聚于地球、蓬莱、龙虎山、星路，在场焦点人物含楚风、妖妖、钧驮、黄牛、姜洛神、陆通。","坊间与试炼场盛传地球异象频发，楚风、妖妖、钧驮行踪已现。","顺势切入《假子与真子》现场，踏足地球亲历本幕开端变局","提前布局截胡或扭转《无敌画卷》前后的生死危机与重宝归属","S-C0460",99],["S03-04","S03","第4幕（九死初成—海底宝藏）","S-C0480","S-C0518","时值圣墟「屠圣卖神子与妖妖护道」阶段（S-C0480《九死初成》切入），风云汇聚于地球、西林、龙虎山、蓬莱，在场焦点人物含楚风、钧驮、魏恒、妖妖、黄牛、欧阳风。","坊间与试炼场盛传地球异象频发，楚风、钧驮、魏恒行踪已现。","顺势切入《九死初成》现场，踏足地球亲历本幕开端变局","提前布局截胡或扭转《海底宝藏》前后的生死危机与重宝归属","S-C0499",99],["S03-05","S03","第5幕（向神子、圣女收保护费—向全宇宙承诺）","S-C0519","S-C0558","时值圣墟「屠圣卖神子与妖妖护道」阶段（S-C0519《向神子、圣女收保护费》切入），风云汇聚于西林、地球、昆仑、蓬莱，在场焦点人物含楚风、大黑牛、欧阳风、秦珞音、老驴、黄牛。","坊间与试炼场盛传西林异象频发，楚风、大黑牛、欧阳风行踪已现。","顺势切入《向神子、圣女收保护费》现场，踏足西林亲历本幕开端变局","提前布局截胡或扭转《向全宇宙承诺》前后的生死危机与重宝归属","S-C0539",107],["S03-06","S03","第6幕（没落之地王者崛起—往生之地走一遭）","S-C0559","S-C0598","时值圣墟「屠圣卖神子与妖妖护道」阶段（S-C0559《没落之地王者崛起》切入），风云汇聚于地球、昆仑、大梦净土、龙虎山，在场焦点人物含楚风、妖妖、罗洪、秦珞音、大黑牛、欧阳风。","坊间与试炼场盛传地球异象频发，楚风、妖妖、罗洪行踪已现。","顺势切入《没落之地王者崛起》现场，踏足地球亲历本幕开端变局","提前布局截胡或扭转《往生之地走一遭》前后的生死危机与重宝归属","S-C0579",99],["S04-01","S04","第1幕（轮回路上唱情歌—楚风归来？）","S-C0599","S-C0634","时值圣墟「轮回路与大梦净土」阶段（S-C0599《轮回路上唱情歌》切入），风云汇聚于地球、昆仑、大梦净土、轮回路，在场焦点人物含楚风、秦珞音、元世成、映无敌、大黑牛、元媛。","坊间与试炼场盛传地球异象频发，楚风、秦珞音、元世成行踪已现。","顺势切入《轮回路上唱情歌》现场，踏足地球亲历本幕开端变局","提前布局截胡或扭转《楚风归来？》前后的生死危机与重宝归属","S-C0617",99],["S04-02","S04","第2幕（阳间法—普天同庆）","S-C0635","S-C0670","时值圣墟「轮回路与大梦净土」阶段（S-C0635《阳间法》切入），风云汇聚于地球、西林、昆仑、大梦净土，在场焦点人物含楚风、周曦、魏恒、秦珞音、妖妖、映晓晓。","坊间与试炼场盛传地球异象频发，楚风、周曦、魏恒行踪已现。","顺势切入《阳间法》现场，踏足地球亲历本幕开端变局","提前布局截胡或扭转《普天同庆》前后的生死危机与重宝归属","S-C0653",99],["S04-03","S04","第3幕（乱神海—沉痛哀悼）","S-C0671","S-C0707","时值圣墟「轮回路与大梦净土」阶段（S-C0671《乱神海》切入），风云汇聚于地球、西林、昆仑、大梦净土，在场焦点人物含楚风、周曦、大黑牛、黄牛、欧阳风、妖妖。","坊间与试炼场盛传地球异象频发，楚风、周曦、大黑牛行踪已现。","顺势切入《乱神海》现场，踏足地球亲历本幕开端变局","提前布局截胡或扭转《沉痛哀悼》前后的生死危机与重宝归属","S-C0689",99],["S04-04","S04","第4幕（这很楚风—血洗天神族母星）","S-C0708","S-C0743","时值圣墟「轮回路与大梦净土」阶段（S-C0708《这很楚风》切入），风云汇聚于地球、西林、昆仑、大梦净土，在场焦点人物含楚风、妖妖、大黑牛、欧阳风、黄牛、老驴。","坊间与试炼场盛传地球异象频发，楚风、妖妖、大黑牛行踪已现。","顺势切入《这很楚风》现场，踏足地球亲历本幕开端变局","提前布局截胡或扭转《血洗天神族母星》前后的生死危机与重宝归属","S-C0726",99],["S04-05","S04","第5幕（灭族大祸—如你们所愿）","S-C0744","S-C0780","时值圣墟「轮回路与大梦净土」阶段（S-C0744《灭族大祸》切入），风云汇聚于大梦净土、地球、西林、昆仑，在场焦点人物含楚风、欧阳风、罗世荣、秦珞音、妖妖、明叔。","坊间与试炼场盛传大梦净土异象频发，楚风、欧阳风、罗世荣行踪已现。","顺势切入《灭族大祸》现场，踏足大梦净土亲历本幕开端变局","提前布局截胡或扭转《如你们所愿》前后的生死危机与重宝归属","S-C0762",106],["S05-01","S05","第1幕（血洗—神明晚年之路）","S-C0781","S-C0813","时值圣墟「血洗西林与大渊剧变」阶段（S-C0781《血洗》切入），风云汇聚于大梦净土、轮回路、地球、昆仑，在场焦点人物含楚风、欧阳风、映谪仙、小道士、映晓晓、映无敌。","坊间与试炼场盛传大梦净土异象频发，楚风、欧阳风、映谪仙行踪已现。","顺势切入《血洗》现场，踏足大梦净土亲历本幕开端变局","提前布局截胡或扭转《神明晚年之路》前后的生死危机与重宝归属","S-C0797",106],["S05-02","S05","第2幕（遍地神祇传承—举世瞩目）","S-C0814","S-C0847","时值圣墟「血洗西林与大渊剧变」阶段（S-C0814《遍地神祇传承》切入），风云汇聚于大梦净土、轮回路、昆仑、地球，在场焦点人物含楚风、小道士、妖妖、欧阳风、秦珞音、映无敌。","坊间与试炼场盛传大梦净土异象频发，楚风、小道士、妖妖行踪已现。","顺势切入《遍地神祇传承》现场，踏足大梦净土亲历本幕开端变局","提前布局截胡或扭转《举世瞩目》前后的生死危机与重宝归属","S-C0831",106],["S05-03","S05","第3幕（娘，向前冲—一小时打遍宇宙）","S-C0848","S-C0880","时值圣墟「血洗西林与大渊剧变」阶段（S-C0848《娘，向前冲》切入），风云汇聚于大梦净土、地球、昆仑、大渊，在场焦点人物含楚风、秦珞音、映无敌、欧阳风、小道士、妖妖。","坊间与试炼场盛传大梦净土异象频发，楚风、秦珞音、映无敌行踪已现。","顺势切入《娘，向前冲》现场，踏足大梦净土亲历本幕开端变局","提前布局截胡或扭转《一小时打遍宇宙》前后的生死危机与重宝归属","S-C0864",106],["S05-04","S05","第4幕（清算星空骑士—天妒）","S-C0881","S-C0914","时值圣墟「血洗西林与大渊剧变」阶段（S-C0881《清算星空骑士》切入），风云汇聚于地球、大渊、大梦净土、西林，在场焦点人物含楚风、大黑牛、黄牛、秦珞音、欧阳风、妖妖。","坊间与试炼场盛传地球异象频发，楚风、大黑牛、黄牛行踪已现。","顺势切入《清算星空骑士》现场，踏足地球亲历本幕开端变局","提前布局截胡或扭转《天妒》前后的生死危机与重宝归属","S-C0898",99],["S05-05","S05","第5幕（喜欢过—从今天开始做大魔王）","S-C0915","S-C0948","时值圣墟「血洗西林与大渊剧变」阶段（S-C0915《喜欢过》切入），风云汇聚于大渊、地球、西林、昆仑，在场焦点人物含楚风、妖妖、大黑牛、黄牛、秦珞音、欧阳风。","坊间与试炼场盛传大渊异象频发，楚风、妖妖、大黑牛行踪已现。","顺势切入《喜欢过》现场，踏足大渊亲历本幕开端变局","提前布局截胡或扭转《从今天开始做大魔王》前后的生死危机与重宝归属","S-C0932",109],["S06-01","S06","第1幕（偷渡阳间—是为上苍仙）","S-C0949","S-C0986","时值圣墟「轮回转世与初入阳间」阶段（S-C0949《偷渡阳间》切入），风云汇聚于阳间、大阴间、大渊、轮回路，在场焦点人物含楚风、小道士、秦珞音、黄牛、大黑牛、妖妖。","坊间与试炼场盛传阳间异象频发，楚风、小道士、秦珞音行踪已现。","顺势切入《偷渡阳间》现场，踏足阳间亲历本幕开端变局","提前布局截胡或扭转《是为上苍仙》前后的生死危机与重宝归属","S-C0968",111],["S06-02","S06","第2幕（一剑断万古—大能衰败）","S-C0987","S-C1024","时值圣墟「轮回转世与初入阳间」阶段（S-C0987《一剑断万古》切入），风云汇聚于阳间、轮回路、大渊、小阴间，在场焦点人物含楚风、映谪仙、映无敌、映晓晓、姜洛神、小道士。","坊间与试炼场盛传阳间异象频发，楚风、映谪仙、映无敌行踪已现。","顺势切入《一剑断万古》现场，踏足阳间亲历本幕开端变局","提前布局截胡或扭转《大能衰败》前后的生死危机与重宝归属","S-C1006",111],["S06-03","S06","第3幕（冤家路窄—不属于一部古史）","S-C1025","S-C1063","时值圣墟「轮回转世与初入阳间」阶段（S-C1025《冤家路窄》切入），风云汇聚于阳间、轮回路、雍州、大梦净土，在场焦点人物含楚风、太武、林诺依、龙大宇、周曦。","坊间与试炼场盛传阳间异象频发，楚风、太武、林诺依行踪已现。","顺势切入《冤家路窄》现场，踏足阳间亲历本幕开端变局","提前布局截胡或扭转《不属于一部古史》前后的生死危机与重宝归属","S-C1044",111],["S06-04","S06","第4幕（轮回审判—搬起石头砸楚的脚）","S-C1064","S-C1101","时值圣墟「轮回转世与初入阳间」阶段（S-C1064《轮回审判》切入），风云汇聚于阳间、雍州、大梦净土、轮回路，在场焦点人物含楚风、武疯子、太武、秦珞音、钧驮、黎龘。","坊间与试炼场盛传阳间异象频发，楚风、武疯子、太武行踪已现。","顺势切入《轮回审判》现场，踏足阳间亲历本幕开端变局","提前布局截胡或扭转《搬起石头砸楚的脚》前后的生死危机与重宝归属","S-C1083",111],["S06-05","S06","第5幕（挖祖坟—祭天物）","S-C1102","S-C1140","时值圣墟「轮回转世与初入阳间」阶段（S-C1102《挖祖坟》切入），风云汇聚于阳间、雍州、小阴间、轮回路，在场焦点人物含楚风、老古、太武、东北虎、莫风、黎龘。","坊间与试炼场盛传阳间异象频发，楚风、老古、太武行踪已现。","顺势切入《挖祖坟》现场，踏足阳间亲历本幕开端变局","提前布局截胡或扭转《祭天物》前后的生死危机与重宝归属","S-C1121",111],["S07-01","S07","第1幕（妖邪—阳间顶级大势力联手）","S-C1141","S-C1174","时值圣墟「百族战场与天下第一山」阶段（S-C1141《妖邪》切入），风云汇聚于阳间、小阴间、夏州、大渊，在场焦点人物含老古、楚风、武疯子、龙大宇、东北虎、黎龘。","坊间与试炼场盛传阳间异象频发，老古、楚风、武疯子行踪已现。","顺势切入《妖邪》现场，踏足阳间亲历本幕开端变局","提前布局截胡或扭转《阳间顶级大势力联手》前后的生死危机与重宝归属","S-C1158",111],["S07-02","S07","第2幕（王血再蜕变—全部干掉）","S-C1175","S-C1209","时值圣墟「百族战场与天下第一山」阶段（S-C1175《王血再蜕变》切入），风云汇聚于阳间、小阴间、雍州、贺州，在场焦点人物含楚风、弥天、萧遥、弥清、老古、武疯子。","坊间与试炼场盛传阳间异象频发，楚风、弥天、萧遥行踪已现。","顺势切入《王血再蜕变》现场，踏足阳间亲历本幕开端变局","提前布局截胡或扭转《全部干掉》前后的生死危机与重宝归属","S-C1192",111],["S07-03","S07","第3幕（杀无赦—黑绿黑绿的）","S-C1210","S-C1244","时值圣墟「百族战场与天下第一山」阶段（S-C1210《杀无赦》切入），风云汇聚于雍州、阳间、瞻州、贺州，在场焦点人物含楚风、赤峰、萧遥、弥鸿、弥清、齐嵘。","坊间与试炼场盛传雍州异象频发，楚风、赤峰、萧遥行踪已现。","顺势切入《杀无赦》现场，踏足雍州亲历本幕开端变局","提前布局截胡或扭转《黑绿黑绿的》前后的生死危机与重宝归属","S-C1227",111],["S07-04","S07","第4幕（太受欢迎了—挥刀自宫）","S-C1245","S-C1279","时值圣墟「百族战场与天下第一山」阶段（S-C1245《太受欢迎了》切入），风云汇聚于雍州、阳间、瞻州、贺州，在场焦点人物含楚风、武疯子、赤峰、齐嵘、黎龘、龙大宇。","坊间与试炼场盛传雍州异象频发，楚风、武疯子、赤峰行踪已现。","顺势切入《太受欢迎了》现场，踏足雍州亲历本幕开端变局","提前布局截胡或扭转《挥刀自宫》前后的生死危机与重宝归属","S-C1262",111],["S07-05","S07","第5幕（孩子他娘—曹神话）","S-C1280","S-C1314","时值圣墟「百族战场与天下第一山」阶段（S-C1280《孩子他娘》切入），风云汇聚于阳间、小阴间、雍州、天下第一山，在场焦点人物含楚风、武疯子、羽尚、黎龘、赤峰、妖妖。","坊间与试炼场盛传阳间异象频发，楚风、武疯子、羽尚行踪已现。","顺势切入《孩子他娘》现场，踏足阳间亲历本幕开端变局","提前布局截胡或扭转《曹神话》前后的生死危机与重宝归属","S-C1297",111],["S07-06","S07","第6幕（我曾追随过天帝！—横扫千军）","S-C1315","S-C1349","时值圣墟「百族战场与天下第一山」阶段（S-C1315《我曾追随过天帝！》切入），风云汇聚于阳间、瞻州、小阴间、雍州，在场焦点人物含楚风、羽尚、映谪仙、映无敌、老驴、映晓晓。","坊间与试炼场盛传阳间异象频发，楚风、羽尚、映谪仙行踪已现。","顺势切入《我曾追随过天帝！》现场，踏足阳间亲历本幕开端变局","提前布局截胡或扭转《横扫千军》前后的生死危机与重宝归属","S-C1332",111],["S08-01","S08","第1幕（我究竟是谁—圆满）","S-C1350","S-C1379","时值圣墟「女帝显迹、斩太武与魂河战」阶段（S-C1350《我究竟是谁》切入），风云汇聚于魂河、阳间、小阴间、轮回路，在场焦点人物含楚风、羽尚、妖妖、武疯子、姜洛神、映谪仙。","坊间与试炼场盛传魂河异象频发，楚风、羽尚、妖妖行踪已现。","顺势切入《我究竟是谁》现场，踏足魂河亲历本幕开端变局","提前布局截胡或扭转《圆满》前后的生死危机与重宝归属","S-C1365",116],["S08-02","S08","第2幕（天仙族—不可名状的本质）","S-C1380","S-C1409","时值圣墟「女帝显迹、斩太武与魂河战」阶段（S-C1380《天仙族》切入），风云汇聚于阳间、上苍、轮回路、小阴间，在场焦点人物含楚风、姜洛神、沅族准天尊、太武、妖妖、羽尚。","坊间与试炼场盛传阳间异象频发，楚风、姜洛神、沅族准天尊行踪已现。","顺势切入《天仙族》现场，踏足阳间亲历本幕开端变局","提前布局截胡或扭转《不可名状的本质》前后的生死危机与重宝归属","S-C1395",111],["S08-03","S08","第3幕（与上苍干一架—人皇）","S-C1410","S-C1439","时值圣墟「女帝显迹、斩太武与魂河战」阶段（S-C1410《与上苍干一架》切入），风云汇聚于阳间、上苍、小阴间、轮回路，在场焦点人物含楚风、太武、武疯子、黎龘、老古、周曦。","坊间与试炼场盛传阳间异象频发，楚风、太武、武疯子行踪已现。","顺势切入《与上苍干一架》现场，踏足阳间亲历本幕开端变局","提前布局截胡或扭转《人皇》前后的生死危机与重宝归属","S-C1425",111],["S08-04","S08","第4幕（生子当如楚魔—泪流满面）","S-C1440","S-C1469","时值圣墟「女帝显迹、斩太武与魂河战」阶段（S-C1440《生子当如楚魔》切入），风云汇聚于魂河、阳间、厄土、轮回路，在场焦点人物含楚风、黎龘、白鸦、武疯子、老古、狗皇。","坊间与试炼场盛传魂河异象频发，楚风、黎龘、白鸦行踪已现。","顺势切入《生子当如楚魔》现场，踏足魂河亲历本幕开端变局","提前布局截胡或扭转《泪流满面》前后的生死危机与重宝归属","S-C1455",116],["S08-05","S08","第5幕（落地成皇—功大于天）","S-C1470","S-C1500","时值圣墟「女帝显迹、斩太武与魂河战」阶段（S-C1470《落地成皇》切入），风云汇聚于魂河、古地府、厄土、阳间，在场焦点人物含楚风、狗皇、腐尸、九道一、黎龘、武疯子。","坊间与试炼场盛传魂河异象频发，楚风、狗皇、腐尸行踪已现。","顺势切入《落地成皇》现场，踏足魂河亲历本幕开端变局","提前布局截胡或扭转《功大于天》前后的生死危机与重宝归属","S-C1485",116],["S09-01","S09","第1幕（大宇与究极—一万年）","S-C1501","S-C1521","时值圣墟「大宇究极与诸天倾覆」阶段（S-C1501《大宇与究极》切入），风云汇聚于阳间、上苍、魂河、小阴间，在场焦点人物含楚风、老古、羽尚、龙大宇、周曦、黎龘。","坊间与试炼场盛传阳间异象频发，楚风、老古、羽尚行踪已现。","顺势切入《大宇与究极》现场，踏足阳间亲历本幕开端变局","提前布局截胡或扭转《一万年》前后的生死危机与重宝归属","S-C1511",111],["S09-02","S09","第2幕（少年狂人—天帝始于棺，终于棺）","S-C1522","S-C1542","时值圣墟「大宇究极与诸天倾覆」阶段（S-C1522《少年狂人》切入），风云汇聚于阳间、轮回路、小阴间、上苍，在场焦点人物含楚风、老古、妖妖、黎龘、周曦、九道一。","坊间与试炼场盛传阳间异象频发，楚风、老古、妖妖行踪已现。","顺势切入《少年狂人》现场，踏足阳间亲历本幕开端变局","提前布局截胡或扭转《天帝始于棺，终于棺》前后的生死危机与重宝归属","S-C1532",111],["S09-03","S09","第3幕（妖对皇—祖上姓叶）","S-C1543","S-C1563","时值圣墟「大宇究极与诸天倾覆」阶段（S-C1543《妖对皇》切入），风云汇聚于阳间、轮回路、上苍、魂河，在场焦点人物含楚风、九道一、狗皇、武疯子、腐尸、妖妖。","坊间与试炼场盛传阳间异象频发，楚风、九道一、狗皇行踪已现。","顺势切入《妖对皇》现场，踏足阳间亲历本幕开端变局","提前布局截胡或扭转《祖上姓叶》前后的生死危机与重宝归属","S-C1553",111],["S09-04","S09","第4幕（天帝回归故里—泥胎的真正身份）","S-C1564","S-C1585","时值圣墟「大宇究极与诸天倾覆」阶段（S-C1564《天帝回归故里》切入），风云汇聚于轮回路、上苍、阳间、古地府，在场焦点人物含楚风、九道一、狗皇、腐尸、羽尚、妖妖。","坊间与试炼场盛传轮回路异象频发，楚风、九道一、狗皇行踪已现。","顺势切入《天帝回归故里》现场，踏足轮回路亲历本幕开端变局","提前布局截胡或扭转《泥胎的真正身份》前后的生死危机与重宝归属","S-C1575",109],["S10-01","S10","第1幕（道祖—楚魔需要心理治疗）","S-C1586","S-C1599","时值圣墟「火化道祖与六祖平定」阶段（S-C1586《道祖》切入），风云汇聚于上苍、阳间、轮回路、魂河，在场焦点人物含楚风、九道一、狗皇、腐尸、黎龘、洛天仙。","坊间与试炼场盛传上苍异象频发，楚风、九道一、狗皇行踪已现。","顺势切入《道祖》现场，踏足上苍亲历本幕开端变局","提前布局截胡或扭转《楚魔需要心理治疗》前后的生死危机与重宝归属","S-C1593",120],["S10-02","S10","第2幕（最强姿态—天庭捉婿）","S-C1600","S-C1614","时值圣墟「火化道祖与六祖平定」阶段（S-C1600《最强姿态》切入），风云汇聚于上苍、阳间、小阴间、地球，在场焦点人物含楚风、洛天仙、九道一、狗皇、古青、腐尸。","坊间与试炼场盛传上苍异象频发，楚风、洛天仙、九道一行踪已现。","顺势切入《最强姿态》现场，踏足上苍亲历本幕开端变局","提前布局截胡或扭转《天庭捉婿》前后的生死危机与重宝归属","S-C1607",120],["S10-03","S10","第3幕（诸天第一次大集结—源头不止有罐天帝）","S-C1615","S-C1629","时值圣墟「火化道祖与六祖平定」阶段（S-C1615《诸天第一次大集结》切入），风云汇聚于地球、小阴间、阳间、上苍，在场焦点人物含楚风、九道一、古青、狗皇、腐尸、妖妖。","坊间与试炼场盛传地球异象频发，楚风、九道一、古青行踪已现。","顺势切入《诸天第一次大集结》现场，踏足地球亲历本幕开端变局","提前布局截胡或扭转《源头不止有罐天帝》前后的生死危机与重宝归属","S-C1622",99],["S10-04","S10","第4幕（火化道祖—大结局）","S-C1630","S-C1644","时值圣墟「火化道祖与六祖平定」阶段（S-C1630《火化道祖》切入），风云汇聚于厄土、上苍、阳间、轮回路，在场焦点人物含楚风、狗皇、九道一、腐尸、古青、周曦。","坊间与试炼场盛传厄土异象频发，楚风、狗皇、九道一行踪已现。","顺势切入《火化道祖》现场，踏足厄土亲历本幕开端变局","提前布局截胡或扭转《大结局》前后的生死危机与重宝归属","S-C1637",121]],
  secs: [["DL-S01","苍茫古界与天骨初刻"],["DL-S02","界海迷雾与黑船孤影"],["DL-S03","黑潮吞界与诸王会盟"],["DL-S04","星骸铸坝与帝火长明"],["DL-S05","堤坝留痕与孤身远渡"],["DL-S06","彼岸独战黑暗四帝"],["DL-S07","天降血雨与纪元更迭"],["XG-S01","仙门垂雾与三气绕体"],["XG-S02","十凶并立与王城论道"],["XG-S03","界壁裂痕与异域叩边"],["XG-S04","诸王议战与内部暗流"],["XG-S05","不朽齐出与王城血战"],["XG-S06","祖祭灵九进九出异域"],["XG-S07","十凶凋零与鹤无双凶威"],["XG-S08","仙门轰闭与九天崩碎"],["XG-S09","三千气泡封遗民入乱古"],["SH-S01","诸尊证道与九秘定名"],["SH-S02","渡劫考源与冥土初辟"],["SH-S03","帝尊立庭与川英拜将"],["SH-S04","众生愿力铸就成仙鼎"],["SH-S05","九转仙丹与诸尊延命"],["SH-S06","昆仑葬仙双阵藏杀机"],["SH-S07","仙路反戈与仙鼎崩碎"],["SH-S08","南天坠落化神墟"],["SH-S09","天尊自斩开启禁区黑史"],["TG-S01","五色天刀镇万族"],["TG-S02","晚年古皇喋血暗局"],["TG-S03","太阳圣皇照彻汤谷"],["TG-S04","太阴证道与神蚕九变"],["TG-S05","诸皇并起与祖地划疆"],["TG-S06","石皇自斩坐镇不死山"],["TG-S07","斗战圣皇一棍劈仙路"],["TG-S08","不死道人暗影与圣皇遗孤"],["TG-S09","万族封源让出天地舞台"],["HG-S01","伏羲女娲与人族立道"],["HG-S02","九代大成圣体平禁区"],["HG-S03","瑶池西皇与恒宇铸炉"],["HG-S04","虚空大帝一生血战禁区"],["HG-S05","风雪青铜面与羽化掳兄"],["HG-S06","凡体创吞天一夜灭羽化"],["HG-S07","先天圣体道胎横推九天"],["HG-S08","截山化圣崖封神镇魔道"],["HG-S09","乱古百败与太皇九黎盛世"],["HG-S10","万古青天一株莲证帝"],["HG-S11","青帝入禁地演仙域迷局"],["HG-S12","天地剧变与圣体诅咒落下"],["DC-S01","黑祸外溢与双帝远征"],["DC-S02","老兵残躯驻守第一山"],["DC-S03","旧界崩解分阴阳百州"],["DC-S04","大渊横空与轮回路现"],["DC-S05","第十一古星与天女妖妖"],["DC-S06","西林族内叛毁护星场域"],["DC-S07","母星喋血与妖妖沉眠"],["DC-S08","黎龘战武疯子与太武割据"],["DC-S09","折叠名山松动与昆仑石罐"],["DC-S10","大漠蓝色彼岸花初绽"]],
  roster: [["叶凡","E6","S","CHAR-YEFAN","叶黑|圣体|天庭之主|叶天帝|小叶子","叶凡天庭/东荒人族","诸天人族","凡俗本源清脉","荒古圣体","苦海初开▸红尘仙","R9▸R0",0,"少年圣体|天庭叶天帝","Z-C1821"],["狠人大帝","E6","S","CHAR-HENREN","女帝|吞天大帝|南岭天帝|白衣女帝","荒古禁地","诸天人族","凡俗本源清脉","本真凡体","红尘仙（逆活四五世）","R4▸R0",0,"鬼脸侧影","Z-C1821"],["小囡囡","E6","S","CHAR-XIAONANNAN","囡囡","叶凡身边/荒古禁地道果","诸天人族","凡俗本源清脉","本真凡体","纯真道果化身","R9",1,"","Z-C1821"],["无始大帝","E6","S","CHAR-WUSHI","无始大帝|先天圣体道胎","紫山/奇异世界","诸天人族","西皇与大成圣体血脉","先天圣体道胎","大帝巅峰▸红尘仙","R4▸R0",0,"","Z-C1821"],["段德","E6","S","CHAR-CAOYUSHENG","无良道士|缺德道士|段胖子","盗墓界/叶凡天庭","诸天人族","轮回印道胎","本真凡体","道宫▸红尘仙","R8▸R4",0,"","Z-C1821"],["黑皇","E6","S","CHAR-HEIHUANG","大黑狗|死狗|狗皇","紫山/叶凡天庭","太古天狗异种","妖皇异血","本真凡体","四极▸准帝大圣","R8▸R5",0,"","Z-C1821"],["庞博","E6","S","CHAR-PANGBO","庞妖神|妖帝后人盟主","叶凡天庭/东荒妖族","诸天人族","青帝妖神真血融体","妖神战体","苦海▸准帝","R9▸R6",0,"妖帝古战衣","Z-C1821"],["姬紫月","E6","S","CHAR-JIZIYUE","紫月|小月亮|天庭帝后","荒古姬家/叶凡天庭","诸天人族","虚空大帝血脉（姬家）","元灵体","命泉▸大圣准帝","R9▸R6",0,"天庭帝后","Z-C1803"],["姜太虚","E6","S","CHAR-JIANGTAIXU","白衣神王|东荒神王","荒古姜家","诸天人族","恒宇大帝血脉（姜家）","东荒神王体（返祖）","圣主绝巅▸准帝九重天","R8▸R6",0,"枯寂困紫山","Z-C1802"],["安妙依","E6","S","CHAR-ANMIAOYI","妙欲庵传人|安仙子","妙欲庵/西漠古佛脉","诸天人族","凡俗本源清脉","本真凡体","道宫▸半圣大圣","R9▸R7",0,"西漠斩缘","Z-C1703"],["盖九幽","E6","S","CHAR-GAIJIUYOU","九幽准帝|人族护道者","东荒人族古脉","诸天人族","凡俗本源清脉","渡劫仙曲道体","准帝九重天另类成道","R5",0,"","Z-C1619"],["姬皓月","E6","S","CHAR-JIHAOYUE","东荒神王|姬家神体","荒古姬家","诸天人族","虚空大帝血脉（姬家）","东荒神王体（姬家神王体）","四极▸准帝","R9▸R6",0,"","Z-C1821"],["摇光圣子","E6","S","CHAR-YAOGUANG","摇光|摇光王","摇光圣地/狠人一脉暗线","诸天人族","凡俗熔炼混沌血","本真凡体（吞天化混沌）","道宫▸大圣绝巅","R9▸R6",0,"","Z-C1367"],["华云飞","E6","S","CHAR-HUAYUNFEI","星峰少主","太玄门星峰/狠人脉棋子","诸天人族","太玄嫡血","本真凡体（修吞天魔功）","彼岸▸仙台半步大能","R9▸R8",0,"","Z-C0920"],["颜如玉","E6","S","CHAR-YANRUYU","妖族公主|青帝十九代孙","东荒妖族青莲一脉","混沌青莲同类化形","青帝混沌青莲血脉","妖族青莲仙体","道宫▸斩道圣人","R9▸R7",0,"","Z-C1802"],["神蚕公主","E6","S","CHAR-SHENCAN","神蚕小公主","太古神蚕岭","神蚕族","神蚕古皇血脉","神蚕九变皇体","化龙▸大圣准帝","R8▸R6",0,"","Z-C1785"],["圣皇子","E6","S","CHAR-SHENGHUANGZI","猴子|斗战圣猿皇子","斗战圣皇一脉/叶凡天庭","斗战圣猿族","斗战圣皇金猿真血","斗战圣猿战体","仙台二层▸准帝","R8▸R6",0,"","Z-C1821"],["王腾","E6","S","CHAR-WANGTENG","北帝|乱古传人","北原王家","诸天人族","北原王家血脉","本真凡体（少年大帝资）","四极▸仙台二层绝巅","R8",0,"","Z-C1085"],["老疯子","E6","S","CHAR-LAOFENGZI","天璇疯老人","天璇圣地遗址","诸天人族","凡俗本源清脉","本真凡体","半步大能▸准帝九重天","R8▸R6",0,"","Z-C1794"],["夏九幽","E6","S","CHAR-XIAJIUYOU","九幽少女","盖九幽传人","诸天人族","凡俗本源清脉","渡劫仙曲灵胎","化龙▸大圣准帝","R9▸R6",0,"","Z-C1821"],["秦瑶","E6","A","CHAR-QINYAO","秦妖女","东荒妖族驻地","东荒大妖族","妖族真血","本真凡体","道宫▸化龙圆满","R9",0,"","Z-C0833"],["姚曦","E6","A","CHAR-YAOXI","摇光圣女","摇光圣地","诸天人族","摇光世家血","本真凡体","彼岸▸圣人","R9▸R7",0,"","Z-C1803"],["彩云仙子","E6","A","CHAR-CAIYUN","姜家太上","北域情义盟友","诸天人族","名门灵脉","本真凡体","仙台二层大能","R8",0,"","Z-C0412"],["李若愚","E6","A","CHAR-LIRUOYU","拙峰老人","太玄门拙峰","诸天人族","凡俗本源清脉","本真凡体","半步大能▸圣人王","R8▸R7",0,"","Z-C1821"],["孔雀王","E6","A","CHAR-KONGQUEWANG","妖族大能","东荒南域妖族","东荒大妖族","孔雀明王血","本真凡体","仙台二层绝巅▸圣人","R8▸R7",0,"","Z-C1794"],["青蛟王","E6","A","CHAR-QINGJIAOWANG","小世界之主","东荒妖族","东荒大妖族","太古青龙旁血","本真凡体","仙台二层大能","R8",0,"","Z-C0890"],["金翅小鹏王","E6","A","CHAR-XIAOPENGWANG","小鹏王","老鹏王一脉","东荒大妖族","金翅大鹏血","天鹏战躯","道宫▸圣人","R9▸R7",0,"","Z-C1490"],["老鹏王","E6","A","CHAR-LAOPENGWANG","东荒大妖王","天鹏一脉","东荒大妖族","金翅大鹏血","天鹏战躯","仙台二层▸半圣","R8▸R7",0,"","Z-C1105"],["涂飞","E6","A","CHAR-TUFEI","大寇子孙","北域十三大寇","诸天人族","极道传家脉","本真凡体","四极▸圣人","R9▸R7",0,"","Z-C1821"],["李黑水","E6","A","CHAR-LIHEISHUI","黑水大寇孙","北域十三大寇","诸天人族","大寇战血","本真凡体","四极▸圣人","R9▸R7",0,"","Z-C1821"],["姜怀仁","E6","A","CHAR-JIANGHUAIREN","厚脸大寇孙","北域十三大寇","诸天人族","恒宇旁支血","本真凡体","四极▸斩道","R9▸R8",0,"","Z-C1794"],["吴中天","E6","A","CHAR-WUZHONGTIAN","吴道孙","北域十三大寇","诸天人族","大寇血脉","本真凡体","四极▸圣人","R9▸R7",0,"","Z-C1794"],["涂天","E6","A","CHAR-TUTIAN","大寇之首","北域十三大寇","诸天人族","凡俗本源清脉","本真凡体","仙台二层▸圣人","R8▸R7",0,"","Z-C1661"],["张五爷","E6","A","CHAR-ZHANGWUYE","源天师后人","北域张家","诸天人族","源天师祖脉","本真凡体","化龙▸半步大能","R9▸R8",0,"","Z-C0359"],["姜逸飞","E6","A","CHAR-JIANGYIFEI","姜家第一传人","荒古姜家","诸天人族","恒宇大帝血脉","本真凡体（曾败姜家神体）","四极▸大圣","R9▸R6",0,"","Z-C1798"],["姜婷婷","E6","A","CHAR-JIANGTINGTING","太阴神女","荒古姜家（姜太虚后人）","诸天人族","恒宇大帝血脉","太阴神体","苦海▸斩道圣人","R9▸R7",0,"","Z-C1820"],["紫霞","E6","A","CHAR-ZIXIA","紫府圣女","紫府圣地","诸天人族","紫府仙脉","先天道胎","四极▸大圣","R9▸R6",0,"","Z-C1000"],["夏一鸣","E6","A","CHAR-XIAYIMING","大夏皇子","中州大夏皇朝","诸天人族","太皇血脉","皇道龙气战体","化龙▸圣人","R9▸R7",0,"","Z-C1495"],["叶瞳","E6","A","CHAR-YETONG","太阳圣皇血裔|叶凡大弟子","紫微古星/叶凡天庭","诸天人族","太阳圣皇血脉","太阳神体","四极▸准帝","R9▸R6",0,"","Z-C1821"],["东方野","E6","A","CHAR-DONGFANGYE","南岭蛮王","南岭蛮族/叶凡天庭","诸天人族","战神蛮血","蛮荒霸体","化龙▸大圣准帝","R9▸R6",0,"","Z-C1821"],["厉天","E6","A","CHAR-LITIAN","叶凡护卫战将","中州散修/叶凡天庭","诸天人族","凡俗本源清脉","本真凡体","化龙▸大圣","R9▸R6",0,"","Z-C1821"],["燕一夕","E6","A","CHAR-YANYIXI","道一弃徒","叶凡天庭","诸天人族","凡俗本源清脉","本真凡体","化龙▸大圣","R9▸R6",0,"","Z-C1821"],["南妖","E6","A","CHAR-NANYAO","齐麟","南岭妖皇殿","东荒大妖族","天妖皇脉","妖皇战体","化龙▸大圣","R9▸R6",0,"","Z-C1813"],["齐祸水","E6","A","CHAR-QIHUOSHUI","南岭小妖女","南岭妖皇殿","东荒大妖族","天妖皇脉","本真凡体","化龙▸圣人王","R9▸R7",0,"","Z-C1813"],["天皇子","E6","A","CHAR-TIANHUANGZI","神之子","不死天皇一脉","太古万族与妖族","不死天皇五色真血","五色神凰皇胎","四极▸圣人绝巅","R8▸R7",0,"","Z-C1078"],["火麒子","E6","A","CHAR-HUOQIZI","麒麟皇子","火麟洞","火麟洞古族","麒麟古皇血脉","太古皇子躯","仙台二层▸大圣","R8▸R6",0,"","Z-C1821"],["火麟儿","E6","A","CHAR-HUOLINER","麒麟皇女","火麟洞","火麟洞古族","麒麟古皇血脉","太古皇女躯","化龙▸大圣","R8▸R6",0,"","Z-C1821"],["凰虚道","E6","A","CHAR-HUANGXUDAO","血凰皇子","血凰山","血凰山古族","血凰古皇血脉","血凰战躯","仙台二层▸圣人王","R8▸R7",0,"","Z-C1449"],["元古","E6","A","CHAR-YUANGU","原始湖皇子","原始湖","原始湖古族","原始湖古皇血脉","元磁古皇胎","仙台二层▸圣人王","R8▸R7",0,"","Z-C0896"],["龙女","E6","A","CHAR-LONGNV","万龙皇女","万龙巢","万龙巢古龙族","万龙皇血脉","紫气真龙体","仙台二层▸准帝","R8▸R6",0,"","Z-C1670"],["黄金天女","E6","A","CHAR-HUANGJINTIANNV","黄金古皇女","太古黄金窟","太古黄金族","黄金古皇血脉","黄金神藏体","化龙▸圣人","R8▸R7",0,"","Z-C1108"],["石皇","E6","A","CHAR-SHIHUANG-ZT","不死山至尊","东荒不死山禁区","九窍石人圣灵","圣灵皇脉","九窍石皇躯","自斩禁区至尊","R5",0,"","Z-C1762"],["弃天至尊","E6","A","CHAR-QITIAN","禁区至尊","东荒禁区","太古万族与妖族","古皇自斩血","极道残躯","自斩禁区至尊","R5",0,"","Z-C1638"],["长生天尊","E6","A","CHAR-CHANGSHENG","者字秘之主","东荒仙陵禁区","诸天人族","神话天尊体","长生仙躯","自斩禁区至尊","R5",0,"","Z-C1590"],["轮回之主","E6","A","CHAR-LUNHUIZHU","轮回海至尊","东荒轮回海","太古万族与妖族","古皇自斩血","轮回道躯","自斩禁区至尊","R5",0,"","Z-C1605"],["逍遥天尊","E6","A","CHAR-XIAOYAO","行字秘开创者","东荒轮回海","诸天人族","神话天尊体","时间极速道躯","自斩禁区至尊","R5",0,"","Z-C1754"],["大成圣体","E6","A","CHAR-DACHENGSHENGTI","神祇念|荒古前贤","圣崖/黑暗动乱护世","诸天人族","凡俗本源清脉","荒古圣体","另类成道大成圣体","R5",0,"","Z-C1820"],["老金乌","E6","A","CHAR-LAOJINWU","金乌大帝","火桑古星","金乌族","三足金乌王血","太阳真火妖躯","准帝▸当世证道大帝","R6▸R5",0,"","Z-C1770"],["宣明","E6","A","CHAR-XUANMING","霸体祖星至尊","霸体一脉","诸天人族","苍天霸血","苍天霸体","大成霸体","R5",0,"","Z-C1746"],["帝天","E6","A","CHAR-DITIAN","神话古路至尊","人族星空古路","诸天人族","上古天骄血","本真凡体","大圣▸准帝","R6",0,"","Z-C1648"],["大魔神","E6","A","CHAR-DAMOSHEN","九黎魔主","中州九黎/古路","诸天人族","九黎大帝血脉","太古魔神体","准帝","R6",0,"","Z-C1379"],["戚天","E6","A","CHAR-QITIAN-GULU","龙马搭档对手","星空古路","太古万族与妖族","古王血统","战王体","圣人王▸大圣","R7▸R6",0,"","Z-C1477"],["卫易","E6","A","CHAR-WEIYI","天璇守墓人","天璇遗址","诸天人族","凡俗本源清脉","本真凡体","大圣▸准帝","R6",0,"","Z-C1482"],["人魔老爷子","E6","A","CHAR-RENMO","东方太一","太古封源人族前辈","诸天人族","太古人族野血","狂魔战体","圣人王▸准帝","R7▸R6",0,"","Z-C1793"],["齐罗","E6","A","CHAR-QILUO","杀手天庭传人","远古杀手神朝天庭/叶凡天庭","诸天人族","杀圣秘脉","暗影灵躯","圣人▸准帝","R7▸R6",0,"","Z-C1794"],["吴清风","E6","B","CHAR-WUQINGFENG","灵墟长老","灵墟洞天","诸天人族","凡俗清脉","本真凡体","命泉境","R9",0,"","Z-C0157"],["韩长老","E6","B","CHAR-HANZHANGLAO","灵墟药园长老","灵墟洞天","诸天人族","凡俗清脉","本真凡体","神桥境","R9",0,"","Z-C0115"],["韩飞羽","E6","B","CHAR-HANFEIYU","","灵墟洞天","诸天人族","凡俗清脉","本真凡体","苦海境","R9",0,"","Z-C0100"],["薇薇","E6","B","CHAR-WEIWEI","摇光仙苗","灵墟洞天/摇光圣地","诸天人族","凡俗清脉","绿仙瞳灵体","苦海▸仙台圣人","R9▸R7",0,"","Z-C1821"],["李小曼","E6","B","CHAR-LIXIAOMAN","","泰山同窗/荒古深渊华星","诸天人族","凡俗清脉","鳄神寄生体","苦海▸化龙","R9",0,"","Z-C1087"],["张文昌","E6","B","CHAR-ZHANGWENCHANG","","泰山同窗/玉鼎洞天","诸天人族","凡俗清脉","本真凡体","苦海▸仙台","R9▸R8",0,"","Z-C1036"],["柳依依","E6","B","CHAR-LIUYIYI","","泰山同窗/瑶池弟子","诸天人族","凡俗清脉","本真凡体","苦海▸道宫","R9",0,"","Z-C1037"],["周毅","E6","B","CHAR-ZHOUYI","","泰山同窗","诸天人族","凡俗清脉","本真凡体","苦海▸道宫","R9",0,"","Z-C0868"],["林佳","E6","B","CHAR-LINJIA","","泰山同窗/金霞洞天","诸天人族","凡俗清脉","本真凡体","苦海▸四极","R9",0,"","Z-C1076"],["王子文","E6","B","CHAR-WANGZIWEN","","泰山同窗","诸天人族","凡俗清脉","本真凡体","苦海▸四极","R9",0,"","Z-C0868"],["凯德","E6","B","CHAR-KAIDE","","泰山同窗/金发青年","诸天人族","凡俗清脉","本真凡体","苦海境","R9",0,"","Z-C0033"],["鳄祖","E6","B","CHAR-EZU","荧惑大妖神","荧惑古星","太古万族与妖族","太古神鳄血","大妖神躯","大圣残魂","R6",0,"","Z-C0932"],["妖月空","E6","B","CHAR-YAOYUEKONG","天妖宫少主","东荒天妖宫","东荒大妖族","天妖皇血","天妖体","四极▸圣人","R9▸R7",0,"","Z-C1554"],["姬碧月","E6","B","CHAR-JIBIYUE","","荒古姬家支脉","诸天人族","虚空旁血","本真凡体","彼岸境","R9",0,"","Z-C0441"],["姬惠","E6","B","CHAR-JIHUI","","荒古姬家宿老","诸天人族","虚空旁血","本真凡体","化龙境","R9",0,"","Z-C0445"],["姬海月","E6","B","CHAR-JIHAIYUE","","荒古姬家","诸天人族","虚空旁血","本真凡体","四极境","R9",0,"","Z-C0252"],["姬成道","E6","B","CHAR-JICHENGDAO","姬家太上","荒古姬家","诸天人族","虚空大帝血脉","本真凡体","仙台半圣","R7",0,"","Z-C1821"],["姬子","E6","B","CHAR-JIZI","虚空大帝亲子","荒古姬家/叶凡天庭","诸天人族","虚空大帝嫡血","虚空帝子体","仙台二层▸准帝","R8▸R6",0,"","Z-C1821"],["欧阳晔","E6","B","CHAR-OUYANGYE","源术宗师","北域欧阳世家","诸天人族","源术世家脉","本真凡体","化龙境","R9",0,"","Z-C0801"],["柳寇","E6","B","CHAR-LIUKOU","柳枫晚辈","北域十三大寇","诸天人族","大寇血脉","本真凡体","四极▸斩道","R9▸R8",0,"","Z-C1794"],["柳枫","E6","B","CHAR-LIUFENG","十三大寇真身","北域十三大寇","诸天人族","凡俗清脉","本真凡体","仙台二层大能","R8",0,"","Z-C0756"],["吴道","E6","B","CHAR-WUDAO","十三大寇宿老","北域十三大寇","诸天人族","凡俗清脉","本真凡体","仙台二层大能","R8",0,"","Z-C0711"],["李恒","E6","B","CHAR-LIHENG","黑水祖父","北域十三大寇","诸天人族","凡俗清脉","本真凡体","仙台二层大能","R8",0,"","Z-C1198"],["姜义","E6","B","CHAR-JIANGYI","怀仁祖父","北域十三大寇","诸天人族","恒宇远支","本真凡体","仙台二层大能","R8",0,"","Z-C0537"],["姜逸晨","E6","B","CHAR-JIANGYICHEN","","荒古姜家旁脉","诸天人族","恒宇旁血","本真凡体","化龙境","R9",0,"","Z-C0367"],["姜采萱","E6","B","CHAR-JIANGCAIXUAN","神王后裔","荒古姜家","诸天人族","恒宇大帝血脉","本真凡体","四极▸斩道","R9▸R8",0,"","Z-C0524"],["姜汉忠","E6","B","CHAR-JIANGHANZHONG","姜家忠仆宿老","荒古姜家","诸天人族","凡俗清脉","本真凡体","化龙圆满","R9",0,"","Z-C0111"],["杨怡","E6","B","CHAR-YANGYI","瑶池圣女","瑶池圣地","诸天人族","瑶池仙脉","本真凡体","四极▸大圣","R9▸R6",0,"","Z-C1802"],["大夏皇主","E6","B","CHAR-DAXIAHUANGZHU","","中州大夏皇朝","诸天人族","太皇血脉","本真凡体","仙台二层圣主","R8",0,"","Z-C1561"],["九黎皇主","E6","B","CHAR-JIULIHUANGZHU","","中州九黎神朝","诸天人族","九黎血脉","本真凡体","仙台二层圣主","R8",0,"","Z-C0649"],["古华皇主","E6","B","CHAR-GUHUAHUANGZHU","","中州古华皇朝","诸天人族","恒宇远裔","本真凡体","仙台二层圣主","R8",0,"","Z-C1558"],["奇士府老府主","E6","B","CHAR-QISHIFUZHU","奇士府之主","中州奇士府","诸天人族","凡俗清脉","本真凡体","半圣▸圣人","R7",0,"","Z-C1128"],["王冲霄","E6","B","CHAR-WANGCHONGXIAO","中州人王体","中州王家","诸天人族","古侯血脉","人王体","四极▸化龙","R9",0,"","Z-C0516"],["伊轻舞","E6","B","CHAR-YIQINGWU","广寒仙子","紫微古星广寒宫","诸天人族","太阴旁脉","月华灵体","化龙▸斩道","R9▸R8",0,"","Z-C1545"],["金赤霄","E6","B","CHAR-JINCHIXIAO","北原金家宿老","北原黄金家族","诸天人族","黄金家族血","本真凡体","仙台二层圣主","R8",0,"","Z-C0606"],["雷勃","E6","B","CHAR-LEIBO","二愣子","北域石寨雷家","诸天人族","北域雷氏","银血战躯","化龙▸圣人","R9▸R7",0,"","Z-C1821"],["龙马","E6","B","CHAR-LONGMA","负河图骏马","叶凡天庭","太古万族与妖族","赤血龙驹脉","龙鳞神驹体","斩道▸大圣","R8▸R6",0,"","Z-C1821"],["小松","E6","B","CHAR-XIAOSONG","紫貂松鼠|叶凡二弟子","叶凡天庭","太古万族与妖族","仙灵松鼠异种","通灵道胎","四极▸准帝","R9▸R6",0,"","Z-C1821"],["花花","E6","B","CHAR-HUAHUA","佛门转世神童|叶凡三弟子","西漠/叶凡天庭","诸天人族","古佛舍利胎","佛门净体","化龙▸大圣","R9▸R6",0,"","Z-C1821"],["叶依水","E6","B","CHAR-YEYISHUI","叶凡之子","叶凡天庭","诸天人族","圣体与太阴元灵血","先天圣体道胎（新代）","斩道▸准帝","R8▸R6",0,"","Z-C1821"],["小紫","E6","B","CHAR-XIAOZI","叶紫|叶凡姬紫月之女","叶凡天庭/仙域","诸天人族","圣体与虚空元灵血","先天道胎异象体","化龙▸圣人","R9▸R7",1,"","Z-C1787"],["晨溪","E6","B","CHAR-CHENXI","","北斗凡尘故人","诸天人族","凡俗清脉","本真凡体","凡俗至苦海","R9",0,"","Z-C1817"],["寇晓晓","E6","B","CHAR-KOUXIAOXIAO","一朵相似的花","后世东荒","诸天人族","凡俗清脉","空灵仙姿","道宫▸斩道","R9▸R8",0,"","Z-C1821"],["乌鸦道人","E6","B","CHAR-WUYADAOREN","","太古火域古王","太古万族与妖族","三足寒鸦古血","火鸦王躯","圣人▸圣人王","R7",0,"","Z-C1794"],["神蚕道人","E6","B","CHAR-SHENCANDAOREN","神蚕皇叔","紫微古星/神蚕岭","神蚕族","神蚕古皇血脉","神蚕变道躯","圣人王▸大圣","R7▸R6",0,"","Z-C1813"],["源神","E6","B","CHAR-YUANSHEN","太初诡灵","太初古矿","圣灵与仙珍化形","太初源髓通灵","神源圣灵躯","准帝绝巅","R6",0,"","Z-C1808"],["源鬼","E6","B","CHAR-YUANGUI","红毛诅咒之王","太初古矿","诡异侧生灵","源天诅咒异胎","不祥源鬼体","准帝","R6",0,"","Z-C1807"],["不死道人","E6","B","CHAR-BUSIDAOREN","天皇信仰恶身","圣崖被镇压者","圣灵与仙珍化形","万族信仰神胎","不死神胎","准帝巅峰/另类至尊","R5",0,"","Z-C1722"],["神墟之主","E6","B","CHAR-SHENXUZHU","","东荒神墟禁区","太古万族与妖族","太古古皇血","自斩皇躯","自斩禁区至尊","R5",0,"","Z-C1605"],["浑拓大圣","E6","B","CHAR-HUNTUO","劝架大圣","太古王族联盟","太古万族与妖族","古王血脉","金身王体","大圣绝巅","R6",0,"","Z-C1556"],["霸王","E6","B","CHAR-BAWANG","星空古路霸体","霸体一脉","诸天人族","苍天霸血","苍天霸体","大圣","R6",0,"","Z-C1495"],["莘岚","E6","B","CHAR-SHENLAN","太上仙体传人","星空古路","诸天人族","古教仙脉","太上仙体","圣人王▸大圣","R7▸R6",0,"","Z-C1465"],["宁飞","E6","B","CHAR-NINGFEI","飞仙古星第一人","星空古路","诸天人族","飞仙战血","无瑕战体","大圣▸准帝","R6",0,"","Z-C1722"],["向宇飞","E6","B","CHAR-XIANGYUFEI","成道者转世身","神话古路","诸天人族","上古成道印","本真凡体","大圣绝巅","R6",0,"","Z-C1803"],["砍柴老人","E6","B","CHAR-KANCHAI","古路护道者","人族星空古路","诸天人族","凡俗清脉","本真凡体","准帝","R6",0,"","Z-C1799"],["石昊","E2","S","CHAR-SHIHao","小不点|荒|昊天|罪血后代|荒天帝","大荒石村/乱古天庭","诸天人族","边荒七王荣耀「罪血」","天生至尊骨（后走通以身为种）","搬血▸路尽仙帝","R9▸R0",2,"石村奶娃|少年荒|独断万古荒天帝","W-C2015"],["柳神","E2","S","CHAR-LIUSHEN","祭灵大人|焦黑柳树","大荒石村/仙域界海","不死神药/先天神木脱胎","仙古祖祭灵本源","无上仙王神木胎","涅槃恢复▸准仙帝绝巅","R7▸R1",0,"焦黑古柳嫩枝","W-C2015"],["火灵儿","E2","S","CHAR-HUOLINGER","火国公主|采桑女","荒域火国/罪州火桑林","诸天人族","朱雀皇族火血","火灵圣胎","洞天▸仙王","R9▸R3",0,"火国公主|火桑采桑女","W-C2015"],["云曦","E2","S","CHAR-YUNXI","紫衣少女|天人族明珠","天人族/石村","天人族","天人真血","天人仙姿体","洞天▸至尊真仙","R9▸R4",0,"","W-C2015"],["清漪","E2","S","CHAR-YUECHAN","月婵次身|天仙子","补天教/天仙书院/石村","诸天人族","补天仙脉","青莲仙胎","洞天▸真仙仙王","R9▸R4",0,"","W-C2009"],["月婵","E2","S","CHAR-YUECHAN-MAIN","补天教圣女|主身","上界补天教","诸天人族","补天仙脉","无瑕仙胎","尊者▸真仙","R8▸R4",0,"","W-C1958"],["魔女","E2","S","CHAR-MONV","截天教圣女|灵身少女","上界截天教","诸天人族","截天仙脉","阴阳灵胎","洞天▸真仙","R9▸R4",0,"","W-C2015"],["孟天正","E2","S","CHAR-MENGTIANZHENG","大长老|天神书院大长老","无量天天神书院/边荒帝关","诸天人族","凡俗本源清脉","以身为种先驱战躯","至尊绝巅▸真仙仙王","R5▸R3",0,"","W-C2015"],["曹雨生","E2","S","CHAR-CAOYUSHENG","小胖子|曹胖子","三千道州/边荒葬地","诸天人族","第三杀阵葬道脉","轮回道胎","神火▸至尊","R8▸R5",0,"","W-C2015"],["石毅","E2","S","CHAR-SHIYI","重瞳者|荒天侯兄长","武王府/界海并肩","诸天人族","石族皇血","重瞳","洞天▸仙王巨头","R9▸R3",0,"","W-C2015"],["十冠王","E2","S","CHAR-SHIGUANWANG","天子|世界树传人","仙古遗地/边荒帝关","诸天人族","十世夺冠天骄脉","先天仙胎","圣祭▸仙王","R8▸R3",0,"","W-C2002"],["谪仙","E2","S","CHAR-ZHEXIAN","染血白衣客","仙古遗地/边荒","诸天人族","真凰十凶古血","无瑕仙胎","圣祭▸仙王","R8▸R3",0,"","W-C2015"],["安澜","E2","S","CHAR-ANLAN","异域不朽之王","异域古地","异域不朽帝族","异域不朽帝族血脉","不朽帝王躯","不朽之王巨头","R3",0,"","W-C2015"],["黑暗柳神","E2","S","CHAR-DARK-LIUSHEN","界海焦木元神","界海深处","不死神药/先天神木脱胎","仙古祖祭灵旧躯","黑暗仙王巨头胎","仙王无上巨头","R3",0,"","W-C2000"],["盘王","E2","S","CHAR-PANWANG","盘王城之主","仙域盘王城","仙灵化形","仙古仙王脉","仙王巨头道体","仙王巨头","R3",0,"","W-C2000"],["尸骸仙帝","E2","S","CHAR-SHIHAIDI","最早成帝者|石椅古帝","终极古地石椅","诸天人族","原初帝血","路尽仙帝躯（染一滴黑血）","路尽仙帝","R1",0,"","W-C2015"],["石子陵","E2","A","CHAR-SHIZILING","小不点父亲","武王府/不老山/石村","诸天人族","石族黄金战血","黄金狮子战躯","铭纹▸至尊","R9▸R5",0,"","W-C1920"],["秦怡宁","E2","A","CHAR-QINYINING","石昊母亲","不老山/石村","诸天人族","不老山仙脉","本真凡体","列阵▸遁一","R9▸R6",0,"","W-C1814"],["秦昊","E2","A","CHAR-QINHAO","双骨少年|石昊胞弟","不老山/边荒","诸天人族","石族与不老山混血","双仙骨战体","洞天▸遁一至尊","R9▸R5",0,"","W-C2015"],["小石头","E2","A","CHAR-XIAOSHITOU","石昊亲子","乱古天庭","诸天人族","荒天帝嫡血","天生至尊道胎","神火▸真仙","R8▸R4",1,"","W-C0512"],["天角蚁","E2","A","CHAR-TIANJIAOYI","小蚂蚁|金色小人","太古十凶遗孤/乱古天庭","天角蚁","十凶真血洗礼传承","力之极尽十凶躯","天神▸仙王","R7▸R3",0,"","W-C2015"],["打神石","E2","A","CHAR-DASHENSHI","洁白神石","百断山/乱古天庭","奇异神石族（打神石）","十凶奇石本源","万劫神石胎","洞天▸仙王","R9▸R3",0,"","W-C2015"],["皇蝶","E2","A","CHAR-HUANGDIE","帝蝶","药都/乱古天庭","太古奇虫皇种","皇蝶仙脉","时空灵虫躯","洞天▸真仙","R9▸R4",0,"","W-C2015"],["小塔","E2","A","CHAR-XIAOTA","荒塔残身","百断山/原始之门","仙器通灵","仙王至宝核心","混沌骨塔躯","尊者▸仙王器","R8▸R3",0,"","W-C1998"],["毛球","E2","A","CHAR-MAOQIU","黄金朱厌|小神猿","大荒石村","乱古十凶与遗种","朱厌神猿王血","七十二变神猿躯","搬血▸至尊","R9▸R5",0,"","W-C1971"],["小红","E2","A","CHAR-XIAOHONG","火红雀儿|朱雀真身","石村/火桑林","太古朱雀","四灵朱雀真血","涅槃火凰躯","铭纹▸真仙","R9▸R4",0,"","W-C1807"],["重瞳女","E2","A","CHAR-CHONGTONGNV","上古重瞳先驱","虚神界/上古秘境","诸天人族","上古奇脉","重瞳","尊者▸真仙","R8▸R4",0,"","W-C0851"],["海神后人","E2","A","CHAR-HAISHEN","莫殇","北海古脉","东海海族","海神黄金血","瀚海神躯","化灵▸尊者","R9▸R8",0,"","W-C0291"],["慕炎","E2","A","CHAR-MUYAN","补天阁老祖","荒域补天阁","诸天人族","凡俗清脉","本真凡体","列阵王侯","R9",0,"","W-C1762"],["夏幽雨","E2","A","CHAR-XIAYOUYU","补天阁师姐","补天阁/上界","诸天人族","凡俗清脉","本真凡体","洞天▸天神","R9▸R7",0,"","W-C1957"],["女战神","E2","A","CHAR-NVZHANSHEN","逐鹿天骄","荒域逐鹿书院","诸天人族","战族灵脉","极速战体","化灵▸神火","R9▸R8",0,"","W-C0735"],["不老天尊","E2","A","CHAR-BULAOTIANZUN","秦族老祖","下界不老山","诸天人族","秦族长生血","泥胎涅槃躯","下界神灵境","R8",0,"","W-C1698"],["秦长生","E2","A","CHAR-QINCHANGSHENG","不老山本宗主","上界五行州不老山","诸天人族","仙骨寄生体","仙玲珑骨躯","教主遁一▸至尊","R6▸R5",0,"","W-C1974"],["齐道临","E2","A","CHAR-QIDAOLIN","至尊道场师尊|老道","三千道州至尊道场","诸天人族","凡俗清脉","八九天功战体","遁一绝巅▸至尊","R6▸R5",0,"","W-C1791"],["帝冲","E2","A","CHAR-DICHONG","仙殿年轻大人","上界仙殿","诸天人族","仙殿嫡传脉","至尊仙胎","神火真一","R8",0,"","W-C0950"],["宁川","E2","A","CHAR-NINGCHUAN","六冠王|麒麟儿","仙古遗地","诸天人族","六世修道脉","先天仙胎","圣祭▸遁一","R8▸R6",0,"","W-C1384"],["钧道","E2","A","CHAR-JUNDAO","古代怪胎","三千道州","诸天人族","古教仙胎血","先天仙胎","真一▸天神","R8▸R7",0,"","W-C0969"],["孤剑云","E2","A","CHAR-GUJIANYUN","剑谷初代","三千州剑谷","诸天人族","剑道清脉","天生剑骨","神火▸斩我","R8▸R7",0,"","W-C1254"],["小天王","E2","A","CHAR-XIAOTIANWANG","仙院第一人","九天仙院","诸天人族","古法王脉","三仙气古法体","虚道▸遁一","R7▸R6",0,"","W-C1693"],["大须陀","E2","A","CHAR-DAXUTUO","古僧奇才","九天佛脉","诸天人族","古佛灵胎","丈六金身","虚道▸至尊","R7▸R5",0,"","W-C2015"],["王曦","E2","A","CHAR-WANGXI","王家明珠","九天长生王家","诸天人族","长生王家仙王血","冰肌仙体","天神▸遁一","R7▸R6",0,"","W-C1836"],["邀月公主","E2","A","CHAR-YAOYUE","","九天长生皇族","诸天人族","长生仙血","月桂灵体","天神▸斩我","R7",0,"","W-C1687"],["绿陀","E2","A","CHAR-LVTUO","无人区传人","天神书院/仙院","诸天人族","古老仙血","诅咒免疫体","虚道▸遁一","R7▸R6",0,"","W-C1379"],["王长生","E2","A","CHAR-WANGCHANGSHENG","王家老祖","九天长生王家","诸天人族","仙王残血","元神剑胎躯","至尊绝巅","R5",0,"","W-C1868"],["金太君","E2","A","CHAR-JINTAIJUN","金家太君","九天长生金家","诸天人族","长生金家血","本真凡体","至尊","R5",0,"","W-C1614"],["残仙","E2","A","CHAR-CANXIAN","仙殿之主","上界青铜仙殿","诸天人族","仙古残躯","折仙毒火真仙躯","残缺真仙","R4",0,"","W-C1866"],["三藏","E2","A","CHAR-SANZANG","黄金葬士","边荒黄金葬地","黄金葬士（葬族）","黄金葬王脉","不灭黄金葬躯","斩我▸准葬王(仙王)","R7▸R3",0,"","W-C2015"],["神冥","E2","A","CHAR-SHENMING","女黄金葬士","边荒黄金葬地","黄金葬士（葬族）","黄金葬王脉","阴阳葬灵躯","斩我▸准葬王(仙王)","R7▸R3",0,"","W-C1987"],["赤龙","E2","A","CHAR-CHILONG","葛沽|真龙唯一子","乱古天庭","真龙族","十凶真龙嫡血","瑕疵转圆满真龙躯","天神▸真仙仙王","R7▸R3",0,"","W-C2015"],["太阴玉兔","E2","A","CHAR-YUTU","小兔子","仙古遗地/乱古天庭","乱古十凶与遗种","太阴神兽脉","太阴灵兽胎","神火▸真仙","R8▸R4",1,"","W-C2015"],["俞陀","E2","A","CHAR-YUTUO","异域巨头","异域古地","异域不朽帝族","异域不朽帝族血脉","救世古祖战躯","不朽之王巨头","R3",0,"","W-C1981"],["昆谛","E2","A","CHAR-KUNDI","异域第一人","异域不朽山","异域不朽帝族","异域古老王血","炼仙壶执掌体","不朽之王无上巨头","R3",0,"","W-C1985"],["鹤无双","E2","A","CHAR-HEWUSHUANG","无双王","异域帝族","异域不朽帝族","异域不朽帝族血脉","天渊黑翼王体","不朽之王","R3",0,"","W-C1970"],["赤王","E2","A","CHAR-CHIWANG","时间古兽之王","异域赤王脉","异域不朽帝族","时间古兽真血","岁月兽皇躯","不朽之王巨头","R3",0,"","W-C1983"],["无殇","E2","A","CHAR-WUSHANG","持戟不朽王","异域帝族","异域不朽帝族","异域不朽帝族血脉","力道不朽躯","不朽之王巨头","R3",0,"","W-C1981"],["天下第二","E2","A","CHAR-TIANXIADIER","真凰仙王伴侣","仙域/界海","乱古十凶与遗种","仙古金翅大鹏仙王血","十凶级仙王躯","仙王绝顶","R3",0,"","W-C2015"],["鸟爷","E2","A","CHAR-NIAOYE","虚神界看门老头","虚神界/界海","仙器灵身","仙古规则精粹","不灭灵躯","仙王残灵","R4▸R3",0,"","W-C2015"],["禁区之主","E2","A","CHAR-JINQUZHU","半颗雪白头骨","九天生命禁区","诸天人族","仙古无上仙王脉","雪衣灵王躯","绝顶仙王残灵","R3",0,"","W-C2015"],["石云峰","E2","B","CHAR-SHIYUNFENG","老族长","大荒石村","诸天人族","罪血微脉","本真凡体","搬血洞天","R9",0,"","W-C1908"],["石林虎","E2","B","CHAR-SHILINHU","狩猎队长","大荒石村","诸天人族","石族血脉","本真凡体","搬血极境","R9",0,"","W-C1908"],["石飞蛟","E2","B","CHAR-SHIFEIJIAO","","大荒石村","诸天人族","石族血脉","本真凡体","搬血境","R9",0,"","W-C1908"],["石清风","E2","B","CHAR-SHIQINGFENG","石村二当家|清风","武王府旁支/石村","诸天人族","石族血脉","本真凡体","搬血▸尊者","R9▸R8",0,"","W-C0077"],["大红鸟","E2","B","CHAR-DAHONGNIAO","秃毛鹤","石村","乱古十凶与遗种","毕方古禽旁脉","火禽躯","洞天▸尊者","R9▸R8",0,"","W-C0626"],["九头狮子","E2","B","CHAR-JIUTOUSHI","黄金九头狮","百断山/乱古天庭","乱古十凶与遗种","黄金狮子王脉","九首神狮躯","洞天▸至尊","R9▸R5",0,"","W-C0603"],["穆青","E2","B","CHAR-MUQING","八百子弟兵统领","石村后辈/乱古天庭","诸天人族","罪血新代","五大秘境战体","天神▸真仙","R7▸R4",0,"","W-C2015"],["雨紫陌","E2","B","CHAR-YUZIMO","","石国雨族","诸天人族","雨神后裔脉","雨露灵体","洞天▸铭纹","R9",0,"","W-C0582"],["雨王","E2","B","CHAR-YUWANG","","石国雨王府","诸天人族","雨神血脉","本真凡体","列阵王侯","R9",0,"","W-C0483"],["武王","E2","B","CHAR-WUWANG","石家老王爷","石国武王府","诸天人族","石族血脉","本真凡体","列阵境","R9",0,"","W-C1792"],["石渊","E2","B","CHAR-SHIYUAN","","武王府大魔神脉宿老","诸天人族","石族旁血","本真凡体","铭纹列阵","R9",0,"","W-C0312"],["卓云长老","E2","B","CHAR-ZHUOYUN","","荒域补天阁","诸天人族","凡俗清脉","本真凡体","化灵铭纹","R9",0,"","W-C0187"],["熊飞","E2","B","CHAR-XIONGFEI","暴猿长老","荒域补天阁","太古遗种化形","大地暴熊血","巨力妖躯","铭纹境","R9",0,"","W-C0539"],["补天阁主","E2","B","CHAR-BUTIANGEZHU","补天阁之主","荒域补天阁","诸天人族","凡俗清脉","本真凡体","列阵王侯","R9",0,"","W-C1000"],["鲲鹏子","E2","B","CHAR-KUNPENGZI","","北海秘境","鲲鹏族","十凶鲲鹏旁血","鲲鹏羽体","化灵▸尊者","R9▸R8",0,"","W-C1017"],["韩天","E2","B","CHAR-HANTIAN","","荒域大教传人","诸天人族","古侯血脉","本真凡体","化灵铭纹","R9",0,"","W-C1763"],["火皇","E2","B","CHAR-HUOHUANG","火灵儿之父","荒域火国/罪州","诸天人族","朱雀皇血","离火皇躯","尊者▸天神","R8▸R7",0,"","W-C1043"],["鹏九","E2","B","CHAR-PENGJIU","石国大统领","石国皇都","乱古十凶与遗种","金翅鹏鸟血","金羽战躯","铭纹列阵","R9",0,"","W-C0612"],["域使","E2","B","CHAR-YUSHI","虚神界使者","虚神界","仙器规则化身","法则凝聚","灵体","尊者级规则身","R8",0,"","W-C1797"],["黄羽","E2","B","CHAR-HUANGYU","七神之一","上界下界七神","圣灵与仙珍化形","黄金道骨通灵","黄金骨神躯","神火境","R8",0,"","W-C1937"],["银坤","E2","B","CHAR-YINKUN","七神天国刺客","上界天国","诸天人族","杀手秘脉","虚空隐杀体","神火真一","R8",0,"","W-C0995"],["元青","E2","B","CHAR-YUANQING","苛待石昊长老","上界至尊殿堂接引旁系","诸天人族","上界世家血","本真凡体","天神▸斩我","R7",0,"","W-C1869"],["幽宇","E2","B","CHAR-YOUYU","天人族初代","天人族","天人族","天人真血","融道草仙体","神火真一","R8",0,"","W-C1030"],["栖霞","E2","B","CHAR-QIXIA","天人族宿老","天人族","天人族","天人血脉","本真凡体","天神境","R7",0,"","W-C0726"],["曼珠沙华","E2","B","CHAR-MANZHUSHAHUA","","天人族护道者","天人族","天人血脉","彼岸花毒体","虚道境","R7",0,"","W-C1706"],["凤舞","E2","B","CHAR-FENGWU","天仙书院翘楚","上界天仙书院","诸天人族","真凰旁脉","火凰灵体","神火▸天神","R8▸R7",0,"","W-C1770"],["蓝一尘","E2","B","CHAR-LANYICHEN","仙金灵人","上界三千州","七大仙金通灵","永恒蓝金本源","蓝金仙灵体","真一▸天神","R8▸R7",0,"","W-C1009"],["洛道","E2","B","CHAR-LUODAO","","仙古遗地跟班","诸天人族","古教血脉","初代灵体","神火▸天神","R8▸R7",0,"","W-C1024"],["路易","E2","B","CHAR-LUYI","","仙古遗地","黄金人马族","上古战血","狂战体","神火▸天神","R8▸R7",0,"","W-C0961"],["冥子","E2","B","CHAR-MINGZI","冥土传人","上界冥土","古尸通灵族","阴冥死血","九幽冥体","真一▸天神","R8▸R7",0,"","W-C1046"],["藤一","E2","B","CHAR-TENGYI","","三千州古藤族","银血魔树","神藤妖血","万藤战躯","真一境","R8",0,"","W-C1770"],["二秃子","E2","B","CHAR-ERTUZI","孔雀神主老友","三千道州","乱古十凶与遗种","神禽异脉","五色神禽躯","教主斩我","R7",0,"","W-C1916"],["孔雀神主","E2","B","CHAR-KONGQUESHENZHU","柳神故旧","三千道州","乱古十凶与遗种","五色孔雀王血","五色神光道躯","遁一教主","R6",0,"","W-C1024"],["精璧大爷","E2","B","CHAR-JINGBIDAYE","鸟爷搭档","虚神界/界海","仙器灵身","仙古规则精粹","不灭灵躯","仙王残灵","R4▸R3",0,"","W-C2015"],["风行天","E2","B","CHAR-FENGXINGTIAN","风族传人","九天风族","诸天人族","长生风族血","九天罡风体","天神▸虚道","R7",0,"","W-C1187"],["莫道","E2","B","CHAR-MODAO","异域年轻王者","异域王族/石昊战仆","异域不朽帝族","异域王族真血","魔云战体","虚道▸遁一","R7▸R6",0,"","W-C2013"],["堕神子","E2","B","CHAR-DUOSHENZI","","仙古暗黑古脉","古魔族","堕神魔血","黑翼堕神躯","真一▸虚道","R8▸R7",0,"","W-C1957"],["紫日天君","E2","B","CHAR-ZIRITIANJUN","","九天仙院","诸天人族","古法大能脉","紫日神胎","虚道▸斩我","R7",0,"","W-C1376"],["蓝仙","E2","B","CHAR-LANXIAN","","九天仙院","仙珍化形","沧海蓝髓脉","碧海仙胎","虚道▸斩我","R7",0,"","W-C1987"],["独孤云","E2","B","CHAR-DUGUYUN","守护者后人","天神书院/边荒","诸天人族","仙古守护者金血","守护圣脉躯","天神▸至尊","R7▸R5",0,"","W-C2008"],["卫家四凰","E2","B","CHAR-WEIJIAHUANG","四凰天女","边荒帝关卫家","诸天人族","真凰赐福战血","四象凰灵体","虚道▸斩我","R7",0,"","W-C2015"],["王十","E2","B","CHAR-WANGSHI","王家十龙之末","九天长生王家","诸天人族","长生王家仙王血","平乱剑体","斩我▸遁一","R7▸R6",0,"","W-C1847"],["金展","E2","B","CHAR-JINZHAN","金家第一传人","九天长生金家","诸天人族","长生金家血","阴阳金身","斩我▸遁一","R7▸R6",0,"","W-C1833"],["赤蒙泓","E2","B","CHAR-CHIMENGHONG","赤王后裔","异域帝族","异域不朽帝族","时间古兽真血","岁月赤兽体","遁一▸至尊","R6▸R5",0,"","W-C1926"],["帝昆","E2","B","CHAR-DIKUN","异域老至尊","异域帝族","异域不朽帝族","异域不朽帝族血脉","紫金帝族躯","异域至尊绝巅","R5",0,"","W-C0975"],["蒲魔王","E2","B","CHAR-PUMOWANG","异域魔植王","异域古地","异域不朽帝族","魔蒲仙王种","亿万魔绒分身躯","不朽之王","R3",0,"","W-C1981"],["混元仙王","E2","B","CHAR-HUNYUANXIANWANG","盘王挚友","仙域","诸天人族","仙域古王血","混元一气王体","仙王","R3",0,"","W-C2000"],["仙金道人","E2","B","CHAR-XIANJINDAOREN","","仙域","七大仙金通灵","七彩仙金本源","不灭仙金王躯","仙王","R3",0,"","W-C2009"],["敖晟","E2","B","CHAR-AOSHENG","仙域设伏仙王","仙域敖家","真龙旁脉仙灵","古龙王血","仙王霸躯","仙王巨头","R3",0,"","W-C1983"],["太始","E2","B","CHAR-TAISHI","仙域三王之一","仙域太始宫","诸天人族","先天太始脉","太始仙躯","仙王巨头","R3",0,"","W-C1983"],["元初","E2","B","CHAR-YUANCHU","仙域三王之一","仙域元初殿","诸天人族","元初仙脉","元初道躯","仙王巨头","R3",0,"","W-C1983"],["水晶头骨","E2","B","CHAR-SHUIJINGTOUGU","禁区三灵之一","九天生命禁区","仙王遗骨","仙古王骨本源","晶莹头骨灵身","仙王残灵","R4",0,"","W-C2008"],["楚风","E8","S","CHAR-CHUFENG","楚魔头|楚人贩子|吴轮回|姬大德|曹德|周正德|楚萝莉|大盗楚萝莉|楚终极|楚天帝","复苏地球/天下第一山","诸天人族","凡俗本源清脉（曾演五色人王血后洗尽自开新路）","无瑕场域融身新法体","觉醒▸路尽极尽升华","R9▸R0",0,"地球少年|阳间曹德|楚天帝","S-C1644"],["妖妖","E8","S","CHAR-YAOYAO","上古天女|星空下第一人","上古地球/上苍高原战场","诸天人族","星空祖庭帝脉","星空绝代仙姿体","神念护道▸路尽极尽升华","R7▸R0",0,"上古天女","S-C1644"],["林诺依","E8","S","CHAR-LINNUOYI","诺依|大齐皇主转修","天神生物/大阴间/阳间故友","诸天人族","凡俗清脉（拒收花粉女帝旧忆独立人格）","清冷冰雪进化体","觉醒▸准仙帝仙王","R9▸R2",0,"","S-C1644"],["周曦","E8","S","CHAR-ZHOUXI","少女曦|雍州明珠","阳间雍州霸主周族","诸天人族","阳间姬族/黎族史前古血","天命仙体","神级▸仙王道祖","R8▸R2",0,"","S-C1644"],["九道一","E8","S","CHAR-JIUDAOYI","老皮|第一山大师伯","夏州天下第一山","诸天人族","荒天帝旧部人皮通灵","万古百战老皮躯","究极▸仙王无上巨头","R5▸R3",0,"","S-C1644"],["狗皇","E8","S","CHAR-HEIHUANG","腐烂大黑狗|黑皇暮年","夏州天下第一山","太古天狗异种","无始旧部皇血","阵道准仙帝兽躯","仙王巨头▸准仙帝","R3▸R2",0,"","S-C1644"],["腐尸","E8","S","CHAR-CAOYUSHENG","段德暮年|第一山二师伯","夏州天下第一山","古皇/大帝遗蜕通灵新魂","九世轮回印道果","不灭轮回战尸躯","仙王巨头▸准仙帝","R3▸R2",0,"","S-C1644"],["黄牛","E8","S","CHAR-HUANGNIU","神兽小黄牛","地球太行山/阳间","天仙兽","域外破禁夔牛异血","黄金神牛躯","枷锁▸仙王","R9▸R3",0,"","S-C1644"],["秦珞音","E8","S","CHAR-QINLUOYIN","大梦净土圣女","小阴间大梦净土","诸天人族","大梦仙脉","梦道仙胎","逍遥▸神王天尊","R9▸R7",0,"","S-C1642"],["映谪仙","E8","S","CHAR-YINGZHEXIAN","亚仙族神女","小阴间亚仙族","亚仙族","亚仙族嫡血","七宝妙术灵体","金身▸阳间神王天尊","R8▸R7",0,"","S-C1626"],["太武","E8","S","CHAR-TAIWU","太武天尊|大渊黑手","阳间瞻州太武山","诸天人族","武疯子门徒脉","混元天尊霸躯","阳间天尊▸准大能","R7▸R6",0,"","S-C1420"],["武疯子","E8","S","CHAR-WUFENGZI","阳间武皇","阳间瞻州武皇山","诸天人族","史前狂武霸血","七死身究极战体","大宇究极▸准仙帝门槛","R5▸R2",0,"","S-C1619"],["黎龘","E8","S","CHAR-LIDA","史前大黑手|黎三龙","阳间史前人王脉","诸天人族","阳间姬族/黎族史前古血","史前无双战体","究极▸仙王巨头","R5▸R3",0,"","S-C1644"],["大黑牛","E8","A","CHAR-DAHEINIU","大力牛魔拳王","昆仑山/不灭山","天仙兽","乌金莽牛王血","无劫牛魔神体","枷锁▸大能","R9▸R6",0,"","S-C1644"],["欧阳风","E8","A","CHAR-OUYANGFENG","欧阳大爷|斜眼蛤蟆","东海海眼/楚风结拜兄弟","天仙兽","天仙神兽蛤蟆脉","雷音破禁神兽躯","餐霞▸神王天尊","R9▸R7",0,"","S-C1625"],["老驴","E8","A","CHAR-LAOLV","吕飞扬","嵩山/昆仑群王","天仙兽","天驴异种脉","极速蹄影兽躯","枷锁▸神王","R9▸R7",0,"","S-C1632"],["东北虎","E8","A","CHAR-DONGBEIHU","西伯利亚虎王","昆仑群王","乱古十凶与遗种","白虎异变血","风雷猛虎躯","枷锁▸神王","R9▸R7",0,"","S-C1612"],["小道士","E8","A","CHAR-XIAODAOSHI","楚风秦珞音之子","地球/大渊轮回/阳间","诸天人族","无瑕轮回道胎血","先天道胎灵体","金身▸仙王","R8▸R3",1,"","S-C1642"],["映晓晓","E8","A","CHAR-YINGXIAOXIAO","银发小萝莉","小阴间亚仙族/阳间","亚仙族","亚仙族嫡血","灵净仙体","逍遥▸神王","R9▸R7",1,"","S-C1644"],["映无敌","E8","A","CHAR-YINGWUDI","亚仙族大舅哥","亚仙族","亚仙族","亚仙族嫡血","七宝战躯","金身▸神王","R8▸R7",0,"","S-C1626"],["楚致远","E8","A","CHAR-CHUZHIYUAN","楚风父亲","地球顺天/阳间新家","诸天人族","凡俗本源清脉","本真凡体","觉醒▸金身神级","R9▸R8",0,"","S-C1634"],["王静","E8","A","CHAR-WANGJING","楚风母亲","地球顺天/阳间新家","诸天人族","凡俗本源清脉","本真凡体","觉醒▸金身","R9▸R8",0,"","S-C1634"],["姜洛神","E8","A","CHAR-JIANGLUOSHEN","菩提基因国民女神","地球菩提基因","诸天人族","古姜遗脉","神霞灵体","枷锁▸亚圣","R9▸R8",0,"","S-C1632"],["夏千语","E8","A","CHAR-XIAQIANYU","玉虚宫清冷仙子","地球玉虚宫","诸天人族","先秦练气脉","冰玉灵体","枷锁▸圣者","R9▸R8",0,"","S-C1632"],["陆通","E8","A","CHAR-LUTONG","通天虫洞老头子","地球进化总会","东荒大妖族","老狐通灵脉","智囊灵躯","枷锁▸餐霞","R9",0,"","S-C1632"],["魏恒","E8","A","CHAR-WEIHENG","西林族老祖","小阴间西林叛族","诸天人族","上古背叛魔血","映照金身","映照诸天","R7",0,"","S-C0924"],["钧驮","E8","A","CHAR-JUNTUO","小阴间第一人","小阴间天神族","小阴间天神族","古天神血","亚圣映照躯","映照诸天绝巅","R7",0,"","S-C1563"],["老古","E8","A","CHAR-LAOGU","黎龘幼弟","大阴间/阳间","诸天人族","黎族史前血脉","轮回再造体","神王▸混元大能","R7▸R6",0,"","S-C1644"],["周正德","E8","A","CHAR-ZHOUZHENGDE","雍州霸主","阳间雍州","诸天人族","阳间霸主血","究极进化躯","混元大能▸究极","R6▸R5",0,"","S-C1416"],["浑弈","E8","A","CHAR-HUNYI","武疯子幼徒","阳间武皇山","诸天人族","狂武真传脉","霸神体","神王▸混元天尊","R7▸R6",0,"","S-C1529"],["弥天","E8","A","CHAR-MITIAN","六耳猕猴少主","阳间六耳猕猴族","六耳猕猴族","神猿王血","六耳通灵躯","神王▸天尊","R7",0,"","S-C1471"],["弥清","E8","A","CHAR-MIQING","六耳明珠","阳间六耳猕猴族","六耳猕猴族","神猿王血","空灵战体","神王▸天尊","R7",0,"","S-C1390"],["赤峰","E8","A","CHAR-CHIFENG","九头鸟神王","阳间九头鸟族","九头鸟与四劫雀族","九头凶禽血","九命赤火体","神王绝巅","R7",0,"","S-C1344"],["莫风","E8","A","CHAR-MOFENG","莫家人王少主","阳间莫家","诸天人族","阳间五色人王血","人王战体","神王▸天尊","R7",0,"","S-C1390"],["恒王","E8","A","CHAR-HENGWANG","阳间恒族之主","阳间恒族","诸天人族","恒族伪帝脉","大宇畸变躯","大宇级","R5",0,"","S-C1000"],["洛天仙","E8","A","CHAR-LUOTIANXIAN","上苍女道祖","上苍之上","诸天人族","上苍正统仙脉","无瑕道祖躯","道祖（准仙帝）","R2",0,"","S-C1641"],["帝骨哥","E8","A","CHAR-DIGUGE","上苍准仙帝盟友","上苍古地","诸天人族","帝落先贤渊源","不灭帝骨躯","准仙帝绝巅","R2",0,"","S-C1644"],["道陵","E8","A","CHAR-DAOLING","上苍战将道祖","上苍正统盟军","诸天人族","上苍霸血","开天道躯","道祖（准仙帝）","R2",0,"","S-C0210"],["魔祖","E8","A","CHAR-MOZU","上苍魔道巨擘","上苍之上","古魔族","先天魔帝脉","混世魔祖躯","道祖（准仙帝）","R2",0,"","S-C1629"],["白鸦","E8","A","CHAR-BAIYA","禁忌绝顶鸦皇","魂河外围古界","乱古十凶与遗种","时空寒鸦异种","厄运白鸦躯","仙王巨头","R3",0,"","S-C1489"],["魂河无上","E8","A","CHAR-HUNHEWUSHANG","魂河守关无上","魂河支脉","魂河/厄土灰雾生灵","厄土黑血","诡异无上躯","准仙帝级诡异","R2",0,"","S-C1492"],["古地府主事","E8","A","CHAR-GUDIFUZHU","阴府无上","古地府支脉","魂河/厄土灰雾生灵","冥土黑血","尸帝诡躯","准仙帝级诡异","R2",0,"","S-C1000"],["四极浮土巨头","E8","A","CHAR-SIJIJUTOU","浮土无上","四极浮土支脉","魂河/厄土灰雾生灵","银黑诡血","四极镇压诡躯","准仙帝级诡异","R2",0,"","S-C1123"],["堕落道祖","E8","A","CHAR-DUOLUODAOZU","上苍叛变道祖","上苍堕落阵营","上苍堕落仙王血裔","黑血污染道果","腐朽道祖躯","准仙帝（道祖）","R2",0,"","S-C1633"],["高原六大始祖","E8","A","CHAR-LIUSHIZU","厄土始祖（六祖完本设定）","高原厄土古棺","魂河/厄土灰雾生灵","原初骨灰沾染异变源头","不死路尽诡异始祖躯","路尽仙帝极尽级","R1▸R0",0,"","S-C1171"],["苍狼王","E8","B","CHAR-CANGLANGWANG","","昆仑外围","太古遗种","银月苍狼血","凶兽王躯","挣断六道枷锁","R9",0,"","S-C0304"],["银翅天神","E8","B","CHAR-YINCHITIANSHEN","","天神生物","诸天人族","异果返祖银翼脉","金属羽翼体","枷锁境","R9",0,"","S-C0331"],["金刚","E8","B","CHAR-JINGANG","暴猿王","嵩山大林寺","太古遗种","白猿异变血","金刚不坏兽躯","枷锁逍遥","R9",0,"","S-C0331"],["白蛇","E8","B","CHAR-BAISHE","太行白仙","太行山白蛇岭","东海海族","千年白蛟脉","玉鳞仙蛇躯","枷锁逍遥","R9",0,"","S-C0380"],["卢诗韵","E8","B","CHAR-LUSHIYUN","","通古联盟","诸天人族","先秦书香脉","音波灵体","枷锁境","R9",0,"","S-C0969"],["陈洛言","E8","B","CHAR-CHENLUOYAN","用剑宗师","地球古武脉","诸天人族","凡俗清脉","利剑战躯","枷锁境","R9",0,"","S-C0369"],["熊坤","E8","B","CHAR-XIONGKUN","","龙虎山异人","太古遗种化形","黑熊异血","蛮力兽化躯","枷锁逍遥","R9",0,"","S-C0692"],["胡生","E8","B","CHAR-HUSHENG","","龙虎山狐族","天狐与九命猫族","青丘旁脉","幻狐灵体","枷锁逍遥","R9",0,"","S-C0694"],["龙大宇","E8","B","CHAR-LONGDAYU","怪龙|楚风背锅苦主","阳间/小阴间奇葩天骄","真龙旁支异兽","怪龙王血","抗揍怪龙躯","神级▸神王","R8▸R7",0,"","S-C1592"],["罗世荣","E8","B","CHAR-LUOSHIRONG","天神族少神","小阴间天神族","小阴间天神族","天神嫡血","天神金光体","观想餐霞","R9",0,"","S-C0860"],["元世成","E8","B","CHAR-YUANSHICHENG","","小阴间魔星","始魔族","元磁魔血","元磁圣体","金身亚圣","R8",0,"","S-C1003"],["元媛","E8","B","CHAR-YUANYUAN","","元磁仙窟","小阴间灵族","元磁灵脉","磁光灵体","塑形金身","R9▸R8",0,"","S-C1008"],["齐嵘","E8","B","CHAR-QIRONG","天尊传承者","大阴间/阳间边荒","诸天人族","天尊门阀血","紫气神王体","亚圣▸神王","R8▸R7",0,"","S-C1325"],["弥鸿","E8","B","CHAR-MIHONG","六耳老宿","阳间六耳猕猴族","六耳猕猴族","神猿古血","混元猿躯","阳间天尊大能","R6",0,"","S-C1326"],["萧遥","E8","B","CHAR-XIAOYAO-SX","","阳间道族/名门","诸天人族","阳间世家血","羽化神体","神王境","R7",0,"","S-C1322"],["清音","E8","B","CHAR-QINGYIN","秦珞音阳间转生身","阳间梦古道","诸天人族","大梦阳间仙脉","清音梦道体","神级▸天尊","R8▸R7",0,"","S-C1000"],["明叔","E8","B","CHAR-MINGSHU","轮回路护道残灵","大渊轮回路","诸天人族","上古英魂","石磨战魂躯","映照圣者残灵","R7",0,"","S-C1008"],["周尚","E8","B","CHAR-ZHOUSHANG","","阳间大教奇才","诸天人族","阳间名门血","大衍战体","神王境","R7",0,"","S-C0702"],["羽尚","E8","B","CHAR-YUSHANG","天帝旧部忠烈血裔","阳间边陲寒门","诸天人族","昔日天庭神将残血","战血残躯","神王▸天尊","R7",0,"","S-C1629"],["蚕皇","E8","B","CHAR-CANHUANG","","阳间古虫皇族","神蚕旁支","阳间天蚕血","九变金蚕体","混元大能","R6",0,"","S-C1642"],["古青","E8","B","CHAR-GUQING","叶天帝记名传人渊源","上苍边缘残界","诸天人族","天庭传承脉","五秘境兼修体","仙王▸准仙帝","R3▸R2",0,"","S-C1644"],["沅族准天尊","E8","B","CHAR-YUANZU","","阳间沅族（追杀天庭旧裔恶族）","阳间百强族","沅族凶血","阴煞战躯","准天尊","R7",0,"","S-C1393"],["罗洪","E8","B","CHAR-LUOHONG","","阳间古教天尊","诸天人族","阳间古教脉","天尊法体","阳间天尊","R7",0,"","S-C0594"],["阎洛","E8","B","CHAR-YANLUO","尸族少主","小阴间尸族","古尸通灵族","万年银尸王血","不坏银尸躯","餐霞塑形","R9",0,"","S-C0782"],["西林神子","E8","B","CHAR-XILINSHENZI","叛族年轻领军","小阴间西林族","诸天人族","西林叛脉","赤电战体","金身境","R8",0,"","S-C0901"],["宇文风","E8","B","CHAR-YUWENFENG","域外降临老怪","小阴间域外联军","诸天人族","域外古脉","虚空战体","圣者","R8",0,"","S-C1000"],["白凤","E8","B","CHAR-BAIFENG","","不灭山/禽王脉","九头鸟与四劫雀族","洁白神凰旁血","白羽灵体","金身▸神王","R8▸R7",0,"","S-C1000"],["九命猫王","E8","B","CHAR-JIUMINGMAO","猫王","阳间九命猫族","天狐与九命猫族","九命王血","九影替死躯","神王","R7",0,"","S-C0969"],["四劫雀主","E8","B","CHAR-SIJIEQUE","","阳间四劫雀族","九头鸟与四劫雀族","四劫神禽血","风火雷劫羽躯","混元天尊","R6",0,"","S-C1000"],["机械族圣子","E8","B","CHAR-JIXIEZI","金属进化天骄","小阴间机械族","机械族","液态母金火种","电磁战神躯","金身亚圣","R8",0,"","S-C0899"],["佛族金身罗汉","E8","B","CHAR-FOZULUOHAN","阳间佛门传人","阳间佛族","始魔族/道族/佛族","古佛金血","不灭罗汉金身","神王▸天尊","R7",0,"","S-C1602"],["道族传人","E8","B","CHAR-DAOZUCHUANREN","阳间道门天骄","阳间道族","始魔族/道族/佛族","先天道骨脉","紫气先天体","神王▸天尊","R7",0,"","S-C1602"],["始魔族传人","E8","B","CHAR-SHIMOZU","","阳间始魔族","始魔族/道族/佛族","始魔真血","万劫魔躯","神王▸天尊","R7",0,"","S-C1000"],["天仙族圣女","E8","B","CHAR-TIANXIANNV","","阳间天仙族","大小阴间与阳间百强族","天仙真血","霓裳仙体","神王境","R7",0,"","S-C1380"],["灵族宿老","E8","B","CHAR-LINGZULAO","","小阴间灵族","小阴间天神族/幽冥族/灵族","先天灵髓血","纯净灵躯","映照诸天","R7",0,"","S-C1000"],["幽冥族老祖","E8","B","CHAR-YOUMINGLAO","","小阴间幽冥族","小阴间天神族/幽冥族/灵族","幽冥死海血","黄泉阴躯","映照诸天","R7",0,"","S-C0703"],["黄尚","E8","B","CHAR-HUANGSHANG","火精族王者","阳间火脉深渊","火精与东海海族","先天火精母血","大日火灵躯","神王天尊","R7",0,"","S-C0408"],["通天虫主","E8","B","CHAR-CHONGZHU","星空渡口执事","小阴间通天虫洞公司","诸天人族","星空商盟脉","虚空亲和体","圣者","R8",0,"","S-C0913"],["黑血平台主事","E8","B","CHAR-HEIXUEZHU","地下悬赏头目","小阴间黑血平台","古魔族","暗网魔脉","隐匿影躯","圣者映照","R8▸R7",0,"","S-C0848"],["原兽平台名嘴","E8","B","CHAR-YUANSHOUZHU","星空解说宿老","小阴间原兽平台","诸天人族","杂家博闻脉","神念扩音体","亚圣","R8",0,"","S-C0848"],["羽化遗臣","E8","B","CHAR-YUHUAYICHEN","第一山看山童老","夏州天下第一山外门","诸天人族","守山忠脉","残缺战躯","神王","R7",0,"","S-C1465"],["脚印准仙帝","E0","S","CHAR-JIAOYINDI","堤坝无名准仙帝","帝落界海堤坝","诸天人族","原初创法先民血","原始创法准仙帝躯","准仙帝绝巅","R2",0,"","W-C2009"],["无终仙王","E1","S","CHAR-WUZHONG","无终之主","仙古无终王城","诸天人族","仙古时间祖脉","时间仙王巨头体","仙王无上巨头","R3",0,"","W-C1188"],["六道轮回仙王","E1","S","CHAR-LIUDAO","轮回仙王","仙古轮回王城","诸天人族","仙古轮回祖脉","六道霸拳王体","仙王无上巨头","R3",0,"","W-C1188"],["柳神","E1","S","CHAR-LIUSHEN","仙古祖祭灵","仙古造化地","不死神药/先天神木脱胎","先天混沌神柳本源","全盛祖祭灵王躯","仙王无上巨头","R3",0,"","W-C2015"],["帝尊","E3","S","CHAR-DIZUN","古天庭之主","神话古天庭","诸天人族","神话第一尊脉","万道熔炉天尊躯","天尊▸红尘仙级世界鼎主","R5▸R4",0,"","Z-C1821"],["不死天皇","E4","S","CHAR-BUSITIANHUANG","五色神凰|万族共尊","太古万族信仰神庭","不死凤凰（真凰）","仙域五色真凰嫡血","五色仙凰涅槃躯","太古皇者▸红尘仙","R5▸R4",0,"","Z-C1821"],["斗战圣皇","E4","S","CHAR-DOUZHAN","太古战皇","太古斗战圣猿脉","斗战圣猿族","斗战圣皇金猿真血","万古战仙皇躯","太古极道古皇","R5",0,"","Z-C1555"],["虚空大帝","E5","S","CHAR-XUKONG","姬家始祖","荒古南域姬家","诸天人族","虚空开创祖血","虚空道体","人族极道大帝","R5",0,"","Z-C1593"],["狠人大帝","E5","S","CHAR-HENREN","持面具小女孩|羽化覆灭者","南岭寒村/荒古中州","诸天人族","凡俗本源清脉","本真凡体","凡童▸凡体成帝","R9▸R5",0,"捧面具幼女","Z-C1821"],["无始大帝","E5","S","CHAR-WUSHI","荒古镇世大帝","荒古紫山与圣崖","诸天人族","西皇与大成圣体血脉","先天圣体道胎","人族极道大帝","R5",0,"","Z-C1821"],["妖妖","E7","S","CHAR-YAOYAO","上古地球第一天女","断层期上古全盛地球","诸天人族","地球祖庭圣脉","星空绝代仙姿体","映照绝巅▸上古圣师","R7▸R6",0,"","S-C1644"],["苍帝","E0","A","CHAR-CANGDI","界海黑暗准仙帝","帝落界海彼岸","诸天人族","古界霸主黑血","苍天霸道准仙帝躯","准仙帝","R2",0,"","W-C2012"],["鸿帝","E0","A","CHAR-HONGDI","界海四帝之一","帝落界海彼岸","太古遗种","鸿蒙紫气堕暗脉","紫金准仙帝躯","准仙帝","R2",0,"","W-C2012"],["羽帝","E0","A","CHAR-YUDI","弑魂箭准仙帝","帝落界海彼岸","丽人/羽翼仙族","黑暗神羽脉","血翼准仙帝躯","准仙帝","R2",0,"","W-C2015"],["灭世老人","E0","A","CHAR-MIESHILAOREN","九幽獓始祖","界海深渊","九幽獓","十凶始祖级黑血","灭世准仙帝兽皇躯","准仙帝绝巅","R2",0,"","W-C2015"],["九叶剑草","E1","A","CHAR-JIUYEJIANCAO","十凶剑草","仙古十凶祖巢","九叶剑草","先天混沌草木仙根","剑道十凶本体","仙王级十凶","R3",0,"","W-C1786"],["鲲鹏","E1","A","CHAR-KUNPENG","太古十凶鲲鹏真身","仙古造化地/北海","鲲鹏族","先天阴阳十凶本源","鲲鹏仙王躯","仙王巨头级十凶","R3",0,"","W-C1840"],["雷帝","E1","A","CHAR-LEIDI","十凶雷帝","仙古雷池","雷帝族","先天混沌天劫本源","雷道十凶仙王躯","仙王级十凶","R3",0,"","W-C1074"],["真龙","E1","A","CHAR-ZHENLONG","十凶之首仙王","仙古龙巢","真龙族","先天真龙祖血","十凶之首仙王躯","仙王巨头级十凶","R3",0,"","W-C1751"],["川英","E3","A","CHAR-CHUANYING","古天庭第一神将","神话古天庭","诸天人族","凡俗战血","乱披风准尊战躯","另类成道准天尊","R5",0,"","Z-C1000"],["灵宝天尊","E3","A","CHAR-LINGBAO","组字秘与诛仙阵主","神话九尊道场","诸天人族","神话天尊脉","阵剑天尊躯","神话极道天尊","R5",0,"","Z-C1606"],["道德天尊","E3","A","CHAR-DAODE","神话开篇天尊（与后世通灵老子分属两实体）","神话九尊道场","诸天人族","神话古道脉","阴阳丹道天尊躯","神话极道天尊","R5",0,"","Z-C1000"],["渡劫天尊","E3","A","CHAR-CAOYUSHENG","曹雨生神话世","神话考源冥土","诸天人族","轮回印道胎","渡劫源术天尊躯","神话极道天尊","R5",0,"","Z-C1000"],["元始天尊","E3","A","CHAR-YUANSHI","神话攻伐天尊","神话九尊道场","诸天人族","神话混沌脉","开天天尊躯","神话极道天尊","R5",0,"","Z-C1000"],["太阳圣皇","E4","A","CHAR-SHUANGHUANG","人族太古始祖皇","紫微汤谷祖庭","诸天人族","太阳祖血源头","太阳圣皇道体","太古人族圣皇","R5",0,"","Z-C1676"],["太阴人皇","E4","A","CHAR-TAIYINRENHUANG","人族太阴古皇","紫微人皇殿","诸天人族","太阴祖血源头","太阴人皇道体","太古人族古皇","R5",0,"","Z-C1000"],["神蚕古皇","E4","A","CHAR-SHENCANHUANG","九变古皇","太古神蚕岭","神蚕族","神蚕始祖皇血","九变圆满皇躯","太古极道古皇","R5",0,"","Z-C1068"],["斗战胜佛","E4","A","CHAR-DOUZHANSHENGFO","圣皇胞弟","斗战皇山/西漠","斗战圣猿族","斗战圣猿皇血","佛猿双修准皇体","准皇九重天▸另类成道","R6▸R5",0,"","Z-C1815"],["万龙皇","E4","A","CHAR-WANLONGHUANG","","太古万龙巢","万龙巢古龙族","紫气真龙皇祖血","万龙古皇躯","太古极道古皇","R5",0,"","Z-C1768"],["麒麟古皇","E4","A","CHAR-QILINHUANG","","太古火麟洞","火麟洞古族","太古麒麟皇祖血","麒麟杖皇躯","太古极道古皇","R5",0,"","Z-C1000"],["恒宇大帝","E5","A","CHAR-HENGYU","姜家始祖","荒古北域火域","诸天人族","恒宇开创祖血","四极神焰帝躯","人族极道大帝","R5",0,"","Z-C1595"],["西皇母","E5","A","CHAR-XIHUANGMU","瑶池始祖|无始之母","荒古瑶池西皇宫","诸天人族","先天道胎祖脉","先天道胎","人族极道女帝","R5",0,"","Z-C1730"],["乱古大帝","E5","A","CHAR-LUANGUDADI","百败成帝者","荒古北原古路","诸天人族","凡俗本源清脉","百败魔胎破茧体","人族极道大帝","R5",0,"","Z-C1085"],["太皇","E5","A","CHAR-TAIHUANG","大夏始祖","荒古中州大夏","诸天人族","太皇开创祖血","化龙攻伐第一帝体","人族极道大帝","R5",0,"","Z-C0594"],["阿弥陀佛大帝","E5","A","CHAR-AMITUOFUO","西漠佛帝","荒古西漠须弥山","诸天人族","苦海慈悲佛脉","无量信仰佛帝身","荒古极道大帝","R5",0,"","Z-C1592"],["青帝","E5","A","CHAR-QINGDI","万古青天一株莲","荒古末叶化仙池","混沌青莲同类化形","不死混沌青莲本源","混沌青莲妖帝躯","荒古收官极道妖帝","R5",0,"","Z-C1815"],["九道一","E7","A","CHAR-JIUDAOYI","留守神将老皮","断层期夏州第一山","诸天人族","天庭百战老兵脉","残破神皮战躯","仙王","R3",0,"","S-C1644"],["原初骨文尊王","E0","B","CHAR-DILUOWANG","创法部族老祖","帝落原初古界","诸天人族","原初气血脉","骨文洞天雏形体","仙王","R3",0,"","W-C1590"],["守坝老仙王","E0","B","CHAR-SHOUBAWANG","堤坝守望者","帝落界海堤坝","古神族","古界仙血","不朽石躯","仙王","R3",0,"","W-C1876"],["天角蚁老祖","E1","B","CHAR-LAOTIANJIAOYI","十凶老天角蚁","仙古十凶祖巢","天角蚁","先天十凶力之本源","十凶天角蚁王躯","仙王巨头级十凶","R3",0,"","W-C2015"],["不死凤凰始祖","E1","B","CHAR-ZHENHUANGZU","十凶真凰","仙古凰巢","不死凤凰（真凰）","先天十凶真凰血","涅槃十凶凰躯","仙王级十凶","R3",0,"","W-C1756"],["蛄族始祖","E1","B","CHAR-GUZUSHIZU","十凶时空蛄","仙古边荒","蛄族","先天时空十凶血","时空裂断王躯","仙王级十凶","R3",0,"","W-C1929"],["九幽獓仙古王","E1","B","CHAR-JIUYOUAO-XG","十凶九幽獓脉","仙古战场","九幽獓","十凶九幽血","九首灭世兽躯","仙王级十凶","R3",0,"","W-C1234"],["仙古边荒战王","E1","B","CHAR-XIANGUZHANWANG","七王先祖","仙古边荒城","诸天人族","边荒七王荣耀「罪血」","战血仙王躯","真仙▸仙王","R4▸R3",0,"","W-C1710"],["仙域守门使","E1","B","CHAR-XIANMENSHI","青铜门执律仙","敞开的仙域门户","诸天人族","仙域古脉","真仙灵躯","真仙绝巅","R4",0,"","W-C1969"],["无量天尊","E3","B","CHAR-WULIANG","神话九尊之一","神话天尊星域","诸天人族","神话天尊脉","无量瀚海天尊躯","神话极道天尊","R5",0,"","Z-C0216"],["寂灭天尊","E3","B","CHAR-JIMIE","神话杀伐天尊","神话天尊星域","太古万族与妖族","神话魔禽脉","寂灭雷劫尊躯","神话极道天尊","R5",0,"","Z-C1000"],["神将古飞","E3","B","CHAR-TIANTINGJIANG","古天庭战将","神话帝尊古天庭","诸天人族","上古战血","五秘境神将体","大圣▸准尊","R6",0,"","Z-C1679"],["老子（函谷化生）","E3","B","CHAR-LAOZI-HANGU","帝尸通灵西出函谷者","洪荒古星函谷关","古皇/大帝遗蜕通灵新魂","道德天尊遗蜕新魂","一气化三清道体","另类成道大帝级","R5",0,"","Z-C1024"],["释迦牟尼","E3","B","CHAR-SHIJIAMOUNI","菩提证道者","西漠/荧惑星路","诸天人族","阿弥陀佛法脉渊源","丈六佛陀金身","准帝九重天另类成道","R5",0,"","Z-C1023"],["血凰古皇","E4","B","CHAR-XUEHUANGHUANG","血凰山始祖","太古血凰山","血凰山古族","血凰始祖真血","血凰极道躯","太古极道古皇","R5",0,"","Z-C1000"],["黄金古皇","E4","B","CHAR-HUANGJINHUANG","太古黄金窟始祖","太古黄金窟","太古黄金族","黄金始祖皇血","不朽庚金皇躯","太古极道古皇","R5",0,"","Z-C1000"],["原始湖古皇","E4","B","CHAR-YUANSHIHUHUANG","元古先祖","太古原始湖","原始湖古族","原始水泽皇血","元磁古皇躯","太古极道古皇","R5",0,"","Z-C1000"],["八部神将统领","E4","B","CHAR-BABUSHENJIANG","天皇近卫首领","不死天皇神庭","太古万族与妖族","神凰赐血","神将准皇躯","准皇九重天","R6",0,"","Z-C1712"],["汤谷护道人祖","E4","B","CHAR-TANGGURENZU","太阳圣皇旧部","太古紫微汤谷","诸天人族","太古人族烈血","薪火战躯","大圣▸准皇","R6",0,"","Z-C0715"],["伏羲大帝","E5","B","CHAR-FUXI","伏羲龙碑之主","荒古人族初兴","诸天人族","人族人文始祖脉","先天八卦帝躯","荒古人族大帝","R5",0,"","Z-C1000"],["女娲大帝","E5","B","CHAR-NVWA","补天人族女帝","荒古人族祖地","诸天人族","造化生机祖脉","造化圣胎帝躯","荒古人族女帝","R5",0,"","Z-C1000"],["九黎大帝","E5","B","CHAR-JIULIDADI","九黎图铸造者","荒古中州九黎","诸天人族","九黎始祖血","魔神皇道帝躯","荒古人族大帝","R5",0,"","Z-C0593"],["羽化大帝","E5","B","CHAR-YUHUADADI","中州羽化始祖","荒古早期羽化神朝","诸天人族","羽化飞仙祖血","飞仙帝躯","荒古人族大帝","R5",0,"","Z-C0913"],["荒古第一代大成圣体","E5","B","CHAR-SHENGTI-FIRST","平禁区圣体始祖","荒古北斗","诸天人族","凡俗清脉","无诅咒荒古圣体","另类成道大成圣体","R5",0,"","Z-C1820"],["幼年狠人兄长","E5","B","CHAR-HENRENBRO","圣体血脉幼兄","南岭寒村/羽化天坛","诸天人族","稀薄圣体血脉","未觉醒圣体苗子","凡童苦海未开","R9",1,"","Z-C1000"],["羽化天坛主祭老祖","E5","B","CHAR-YUHUZHUJI","夺血献祭黑手","荒古鼎盛羽化神朝","诸天人族","羽化皇室腐朽脉","准帝血祭躯","准帝","R6",0,"","Z-C1774"],["荒古姬家二世主","E5","B","CHAR-HG-JIJIAZHU","虚空大帝亲子护族人","荒古南域姬家","诸天人族","虚空大帝嫡血","虚空战体","大圣▸准帝","R6",0,"","Z-C1683"],["荒古姜家二世主","E5","B","CHAR-HG-JIANGZHU","恒宇炉执掌嗣","荒古北域姜家","诸天人族","恒宇大帝嫡血","神焰战体","准帝","R6",0,"","Z-C1517"],["张林","E5","B","CHAR-ZHANGLIN","源天祖师后辈大成源天师","荒古末北域源脉","诸天人族","源天正统脉","源天通灵体","大圣准帝（晚年红毛异变）","R6",0,"","Z-C1802"],["南岭妖皇雪月清","E5","B","CHAR-XUEYUEQING","南岭妖皇","荒古妖族与星空古路","太古万族与妖族","雪兔","妖皇帝躯","妖皇证道","R5",0,"","Z-C1000"],["砍柴古圣（荒古试炼使）","E5","B","CHAR-HG-GULUSHI","荒古接引使","荒古百帝试炼路","诸天人族","古路守望脉","星辰战躯","大圣绝巅","R6",0,"","Z-C1287"],["上古地球圣师之首","E7","B","CHAR-DC-SHENGSHI","昆仑护星大圣师","断层期上古全盛地球","诸天人族","母星场域祖脉","场域神师体","映照绝巅神师","R6",0,"","S-C1378"],["上古妖妖祖父","E7","B","CHAR-YAOYAOZUFU","地球上古圣皇宿老","断层期上古地球","诸天人族","母星第一战血","盗引究极战躯","阳间神王天尊级","R6",0,"","S-C0630"],["断层期西林叛帅","E7","B","CHAR-DC-XILINSHUAI","背刺内奸统领","断层期地球西林军","诸天人族","西林叛脉","暗雷战躯","映照诸天","R7",0,"","S-C0901"],["天庭留守断臂老将","E7","B","CHAR-DC-LAOJIANG","上苍裂口守望兵","断层期第一山裂隙","诸天人族","叶天庭神将血","百战仙躯","真仙▸仙王","R4▸R3",0,"","S-C1614"],["初裂轮回守磨灵","E7","B","CHAR-DC-SHIMOLING","轮回路初刻者残念","断层期初裂轮回路","仙器灵身","轮回规则凝聚","石胎灵躯","大能级规则灵","R6",0,"","S-C1000"],["史前阳间老天师","E7","B","CHAR-DC-TIANSHI","场域天书传薪者","断层期阳间龙窝","诸天人族","场域一脉正统","天师道体","混元大能天师","R6",0,"","S-C1066"],["后文明先秦守藏人","E7","B","CHAR-DC-XIANQIN","折叠秘境封山道人","断层末期折叠地球","诸天人族","先秦方士脉","餐霞清修体","圣者","R8",0,"","S-C0216"]],
  fams: ["人族与支脉","乱古十凶与遗种","葬士与异域族","太古万族与妖族","圣灵与仙珍化形","大小阴间与阳间百强族","诡异侧生灵"],
  races: [["诸天人族",0,"万道亲和无偏科，悟道创法可塑性极高，可诞生圣体与各类王体神体","凡胎百岁起步，随秘境开辟层层暴涨，最宜红尘逆活蜕变"],["天人族",0,"上界皇族支脉，天生亲近天地规则，额蕴天人道印（完美世界第703章）","寿元略高于同阶常人，气血圆融"],["战族",0,"越战越勇，临阵破境概率倍增，气血战意如烘炉（完美世界第156章）","同阶肉身强横，晚年战意不灭则气血难衰"],["古神族",0,"天生神力与识海宽广，擅长原始神通符文","神胎绵长，幼年期成长期较长"],["昆仑遗族",0,"神话昆仑守山百族融血后裔，执掌太阴人皇印遗泽（遮天第1517章）","兼备人族悟性与古族体魄"],["真龙族",1,"十凶之首，肉身与仙道杀伐双绝，自带真龙宝术初篇龙吟散手","仙道长生种，真血一滴可延命百年"],["不死凤凰（真凰）",1,"十凶之一，浴火涅槃向死而生，真凰仙焰焚灭邪祟","重伤濒死可结凰茧涅槃重修一世"],["太古麒麟",1,"十凶祥瑞与大威德攻伐兼具，麒麟步踏裂虚空","寿元悠长，气血祥和不易入魔"],["鲲鹏族",1,"十凶之一，执掌阴阳二气与天下极速，水火双形态转化","鲲态潜渊寿逾万载，鹏态扶摇裂九天"],["雷帝族",1,"十凶之一，天生掌控天劫雷池，专克一切阴魂诡异与诅咒","沐浴天劫而生，渡劫存活率极高"],["天角蚁",1,"十凶力之极尽，身躯虽小可掀翻星辰，狂化后力破万法","筋骨坚不可摧，同阶纯力量冠绝诸族"],["九幽獓",1,"十凶之一，九颗头颅各掌死气、杀戮与岁月吼声","凶煞滔天，寿元极其漫长"],["蛄族",1,"十凶之一，兼掌时间与空间双本源，一念斩断虚空尺度","贴合岁月流速，极难被困锁"],["九叶剑草",1,"十凶植物战仙，九片草叶展开即化剑域切割星河（草字剑诀·完美世界第1786章）","草木仙根，扎根灵脉则生机不绝"],["奇异神石族（打神石）",1,"十凶之一可繁衍后代的奇石，百发百中专敲眉心并可吞噬仙金晋阶","石胎不朽，无血肉衰败之苦"],["太古朱雀",1,"四灵真血遗种，执掌南明离火与四极火域","火灵绵长，可借地火疗伤"],["狻猊遗种",1,"龙生九子雷火凶兽，幼年宝血即可助搬血极境","妖寿数千载，雷火护体"],["饕餮古族",1,"腹藏吞噬黑洞，可炼化万兵精气反哺己身","气血旺盛但需海量源石灵药供养"],["穷奇凶族",1,"背生双翼凶煞裂空，极擅撕裂护体罡气","煞气侵骨，战力凶悍"],["太古貔貅",1,"寻宝瑞兽兼杀伐古兽，天生感应源矿仙珍方位","瑞气护命，寿元稳固"],["魔灵湖天蛛",1,"吐大道神丝编织天罗杀阵，封锁虚空","蜕壳新生，擅长阵困"],["银血魔树",1,"植物系大妖，枝条如银矛洞穿虚空汲取精血","木本寿元倍于血肉同阶"],["八臂魂族",1,"天生元神凝实八臂齐施宝术，仙古古老强族","元神难灭，肉身损毁易夺舍重修"],["黄金人马族",1,"弯弓射落星辰，天生箭道法则与极速冲锋","草原王族体魄健旺"],["古魔族",1,"黑翼魔躯硬撼法宝，魔血沸腾免疫寻常幻术","气血浑厚，擅长近身搏杀"],["三眼古族",1,"眉心竖眼天生看破虚妄阵纹与真身跟脚","神识敏锐，早慧通灵"],["丽人族",1,"天生洁白羽翼亲近光明净土法则","驻颜有术，灵气纯净"],["黄金葬士（葬族）",2,"栖居古葬地亲近死气与万物土，沉眠蜕变向葬王进化（完美世界第1444章）","葬入古土即可跨越百万年不朽"],["异域不朽帝族（含时间古兽脉）",2,"修异域不朽路，额显帝族古纹，入九天十地受天渊界壁排斥","异域长生物质滋养下寿元远超残破人间"],["神蚕族",3,"太古皇族，每历一变实力与寿元翻天覆地，九变可同阶称皇（遮天第376章）","结茧蜕变一次即多活一世"],["斗战圣猿族",3,"太古皇族，天生斗战圣法与七十二般变化，同阶搏杀狂暴绝伦","金毛神猿气血如海，战心不折则寿不尽"],["万龙巢古龙族",3,"紫气真龙皇裔，肉身龙鳞万法难伤，亲近龙纹黑金","太古皇族绵长寿元"],["血凰山古族",3,"血凰古皇血裔，凰翅撕天极速嗜战","血气炽盛，寿数悠远"],["火麟洞古族",3,"麒麟古皇嫡系，蓝发紫眸执掌麒麟神火与皇道圣光","皇族底蕴深厚，气血稳固"],["太古黄金族",3,"遍体黄金神辉无坚不摧，一力降十会","庚金粹体，肉身难朽"],["原始湖古族",3,"元古先祖皇脉，通晓天地本源水泽与元磁神光","静修渊底寿逾同阶"],["银血王族（含梵族/光明族/蓝魔族）",3,"太古强盛王族，银色真血蕴含璀璨圣洁或妖异杀伐力","王族气血旺盛"],["金乌族",3,"栖居火桑古星，天生执掌太阳真火与化虹极速（遮天第1192章）","三足金乌寿元漫长，大器晚成亦能逆袭证道"],["东荒大妖族（青蛟/孔雀/金翅大鹏/九尾鳄龙）",3,"妖帝青莲余荫，肉身强横可化人形修五秘境","妖族体魄远胜凡人，化形后悟性大开"],["九窍石人圣灵（混沌石胎）",4,"天地交泰孕育百万年石胎，若圆满出世直达大圣/准帝，提前破封亦肉身无双","未化形前与天地同寿，化形后补足血肉大圆满即窥皇位"],["七大仙金通灵（仙金圣灵）",4,"仙泪绿金或七彩仙金通灵化形，本身即是行走的不朽帝兵胚子","万劫不灭，唯惧回炉熔炼"],["混沌青莲同类化形",4,"天地间最契合大道的植物混沌种，一株青莲撑开苦海异象（遮天第541章）","生机浩瀚，极难陨落"],["不死神药/先天神木脱胎",4,"神药或柳木祭灵脱胎新生，自带长生药香与疗伤造化（初期易遭禁区与大教觊觎！）","蕴长生物质，可多次涅槃重活"],["古皇/大帝遗蜕通灵新魂",4,"古老帝尸或阴冥神胎历经万古诞生全新独立神智（如老子、腐尸正念）","起步肉身潜能惊世，需彻底斩断旧躯因果自证新道"],["亚仙族",5,"小阴间排名前三强族，银发仙韵契合《七宝妙术》与高阶呼吸法（圣墟第793章）","阳气亲和度高，易渡轮回劫"],["小阴间天神族/幽冥族/灵族",5,"星空十强族体魄，掌握古老呼吸法与神磁秘宝","在阴间可达映照诸天顶峰"],["机械族",5,"金属生命电磁进化路，可融合母金与星空战舰火炮（圣墟第635章）","核心火种不灭即可更换金属躯壳长存"],["始魔族/道族/佛族（阳间百强）",5,"阳间排名前列强族，自带本族究极呼吸法与护道金身","沐浴阳间长生阳气，寿元数以万载计"],["天狐与九命猫族",5,"天生元神魅惑幻境与九次替死保命本源天赋","九命替劫，保命能力极强"],["六耳猕猴族",5,"阳间神猿强族，善聆听诸天万道心音偷师秘术","灵明不昧，同阶难逢敌手"],["九头鸟与四劫雀族",5,"阳间凶禽王族，九命再生或历四重风火雷劫蜕变","妖王血统绵长"],["天仙兽（神兽蛤蟆/黑牛/黄牛异种）",5,"如欧阳风或夔牛异种，狂暴雷音与先天破禁天赋","皮糙肉厚，极耐雷劈"],["火精与东海海族",5,"先天元素精怪或真龙海眼遗脉，操控地脉岩浆与瀚海场域","归隐海眼火脉即可长眠避祸"],["上苍堕落仙王血裔",6,"半仙半诡异体质，可同时催动仙道符文与侵蚀黑血（受诸天正统排斥）","黑血不枯则生机难绝，但需严守本心防沦为行尸"],["魂河/厄土灰雾生灵",6,"天生携高原灰雾不祥物质，与诸天万灵天然敌对，唯石罐与轮回土可克","诡异物质不灭则可借祭坛反复复苏，极易招致天帝眸光锁定"]],
  bloods: [["《遮天》帝血与太古皇血体系",[["虚空大帝血脉（姬家）","极道帝血","危急时真血悲鸣可免耗源唤醒虚空镜护主，亲近大虚空术","先祖大道未散时（三代内）受天心压制难证同道，需褪旧血或破入异道"],["恒宇大帝血脉（姜家）","极道帝血","共鸣凰血赤金恒宇炉，四极秘境与神焰亲和度极高","三代内受恒宇道痕压制，需返祖至神王体以上打破桎梏"],["太阳圣皇血脉（叶瞳脉）","太古圣皇血","至刚至阳克制一切阴邪，共鸣太阳石塔","后世血脉稀薄易遭仇族清算，需太阴真经调和防焚身"],["太阴人皇血脉","太古人皇血","共鸣太阴人皇印，月华神力沛然无匹","纯阴过盛需引至阳生机平衡（遮天第698章）"],["太皇血脉（大夏皇室）","极道帝血","化龙秘境脊椎真龙剑气天生加成，共鸣太皇剑","皇道龙气束缚，需跳出祖荫自创剑意"],["九黎大帝血脉","极道帝血","共鸣九黎图，天生亲近太古魔纹封镇术","同受近世帝血天心压制规则约束"],["不死天皇五色真血","仙凰皇血","五色神光护体，共鸣不死天刀，涅槃愈合极快","背负天皇诸天因果业力，人族圣地与无始一脉天然警惕"],["斗战圣皇金猿真血","太古皇血","共鸣乌金仙铁棍，战意沸腾时跨阶搏杀","心浮气躁易陷死战不退之局"],["青帝混沌青莲血脉（颜如玉脉）","妖族帝血","苦海生青莲，共鸣青帝兵混沌青莲","后荒古初期青帝大道尚未彻底消散，同族难以在当世成帝"]]],["《完美》罪血、仙王血与十凶宝血体系",[["边荒七王荣耀「罪血」（石族）","仙王战血","血脉复苏时额骨浮现璀璨「罪」字（实为战功荣耀印记），战力暴涨（完美世界第304章）","在上界三千道州易遭仙殿与天人族等伪善大教污蔑围剿"],["九天长生世家仙王血","长生仙血","体内潜藏一丝稀薄长生物质，突破神火与真一境顺水推舟","家族高层派系掣肘，易滋生依赖祖血傲慢之心"],["十凶真血洗礼传承","十凶宝血","肉身气血烘炉远超常人，施展对应十凶宝术威力倍增","多种凶兽真血混杂时需经搬血与洞天极境熔炼防爆体"],["异域不朽帝族血脉","不朽帝血","额头浮现紫色帝族古纹，引动异域天道加持横推同代","踏入九天十地即遭天渊法则针对压制"]]],["《圣墟》阳间五色人王血脉体系",[["阳间五色人王血（赤▸银▸紫▸金▸玄黄）","阳间人王血","支持多阶段狂暴复苏蜕变，玄黄终极态可徒手撕裂天尊法宝","过度迷信血脉易困死在大宇级门槛前，后期可选择洗尽血脉枷锁自开新路"],["阳间姬族/黎族史前古血","阳间霸主血","阳气炽烈，抵御大小阴间死气与诡异灰雾侵蚀","易卷入阳间三方阵营与史前黑手旧怨"]]],["凡俗本源清脉体系",[["凡俗本源清脉（叶凡/狠人/楚风原生）","凡俗清脉","一张白纸不染任何先祖因果枷锁，最契合走出前无古人的独立天帝路","初期无家族帝兵护主余荫，一草一木皆须亲手争渡"]]]],
  phys: [["本真凡体","跨世与传奇","#10b981","#047857","无特殊体质桎梏，万道本源皆可海纳百川（狠人大帝原生体质），后期可熔炼百经化后天混沌体","起步无先天异象加持，苦修破关全凭悟性与毅力"],["荒古圣体","跨世与传奇","#eab308","#a16207","金色气血金色苦海，同阶肉身无敌、万邪不侵，苦海种金莲、锦绣河山等四大异象大成可叫板大帝","遮天后荒古纪元背负天地四极诅咒天堑（需引无量天劫强破·第410章），海量源石消耗为常人百倍，晚年易遭红毛源鬼盯梢"],["苍天霸体","跨世与传奇","#9333ea","#581c87","紫色霸血紫色苦海，演化九种苍天霸体神形，与荒古圣体并称万古双雄","与圣体同世必生宿命死战，大成前强行争锋易损本源"],["先天道胎","跨世与传奇","#c084fc","#6d28d9","身与道合，未成道前即可引动一丝近乎大帝的自然道韵，举手投足皆合天理（紫霞、西皇母）","纯粹近道而肉身初期偏柔，需名师护道成长"],["先天圣体道胎","跨世与传奇","#f59e0b","#7c3aed","荒古圣体无敌肉身与先天道胎近道本源完美合一（无始大帝体质），同阶横推诸天无对手","诞育条件苛刻至极，渡劫时必引来古今罕见的人形闪电天罚围剿"],["混沌体","跨世与传奇","#94a3b8","#475569","吞吐先天混沌气，万法不侵，即使在已有大帝在位的时代亦可强行破开压制证道（王波、叶仙）","天妒英才，每逢大境界破关皆降下灭世混沌大劫，易遭禁区至尊提前扼杀"],["重瞳","跨世与传奇","#38bdf8","#1e3a8a","双眸内蕴阴阳混沌天地，天生看穿一切骨文破绽、定住虚空并可开天辟地（石毅、重瞳女）","瞳力过盛易生惟我独尊心魔，若移植外人至尊骨反而掩盖重瞳本真无敌路"],["天生至尊骨","跨世与传奇","#fbbf24","#b45309","胸口天孕无上宝骨，铭刻上苍劫光或轮回至尊术，涅槃重铸更可打破极限（少年石昊）","幼年未长成前怀璧其罪，极易遭至亲恶脉或大教觊觎挖骨"],["东荒神王体（姬家神王体）","遮天实证","#38bdf8","#1d4ed8","苦海升腾「碧海青天一轮明月」异象，血脉返祖神圣庄严，攻伐凌厉（姬皓月）","心高气傲，遇圣体或混沌体硬撼时需磨去锋芒补全神藏"],["姜家神体","遮天实证","#ef4444","#991b1b","恒宇血脉高度返祖神体，天生掌控神焰烘炉（注：第490、844章证实姜逸飞非神体但曾击败姜家神体）","烈火焚心，需《恒宇经》四极篇稳固道基"],["太阳神体（太阳体）","遮天实证","#f97316","#c2410c","通体流淌大日金焰，大日横空异象焚山煮海（叶瞳）","纯阳过刚易伤经脉，兼修太阴真经方可阴阳共济化混沌"],["太阴神体（太阴体）","遮天实证","#cbd5e1","#334155","广寒月华护体，太阴神力冻结万物生机与元神（姜婷婷）","幼年体寒折寿，成年破茧前须至阳神物温养心脉"],["元灵体","遮天实证","#a855f7","#6b21a8","天生亲近天地灵气本源，法力浩瀚无垠，甚至可借天地自然灵气替友补充神力（姬紫月）","近身肉搏偏弱，初期易被吞天魔功传人盯上当作补品"],["天妖体","遮天实证","#ec4899","#831843","东荒妖族绝顶战体，天妖化身裂空千变万化（妖月空）","妖气冲霄难掩行迹"],["梵天战体","遮天实证","#facc15","#854d0e","古老战体，战鼓梵音震碎敌手道宫神祇","刚猛有余，需辅以元神防御秘术"],["太上仙体","遮天实证","#67e8f9","#0e7490","太上忘情近仙之体，冰肌玉骨法力精纯绝伦（古路莘岚）","易入绝情断念极端，红尘炼心方得圆满"],["人王体","遮天实证","#f87171","#7f1d1d","血气如人王临尘，异象镇压四方诸侯（中州王冲霄）","争霸锋芒毕露，易遭老辈大能暗算"],["光明体","遮天实证","#fef08a","#ca8a04","化光极速与大光明净化圣术，专破阴霾鬼蜮","对吞噬类黑洞魔功需谨慎应对"],["双瞳","遮天实证","#818cf8","#3730a3","上古奇瞳洞悉源石内蕴与阵纹节点，目射毁灭神芒","过度窥探高阶极道存在易伤双目本源"],["先天仙胎（仙胎）","完美实证","#5eead4","#0f766e","内蕴先天不漏仙气胎息，修三道仙气水到渠成（古代怪胎天资）","出世过早易泄先天胎气，宜厚积薄发"],["不灭体（不灭金身）","完美实证","#fcd34d","#92400e","修习不灭经或千锤百炼铸就不死金身，断肢滴血瞬息重组","每次破境须承受千刀万剐般的肉身锻打痛楚"],["元磁圣体","圣墟实证","#38bdf8","#0369a1","天生亲和天地场域磁石，举手投足引动行星元磁神光（圣墟实证体质）","遇更高阶场域天师反控磁极时需防元磁反噬"],["无劫神体（含无劫牛魔神体）","圣墟实证","#fb923c","#9a3412","肉身宝光莹莹不沾因果劫灰，渡劫与硬抗能量风暴能力极强","自恃无劫易轻视诡异灰雾暗蚀"],["天命仙体","圣墟实证","#e879f9","#86198f","阳间顶尖进化体质，呼吸间与天地秩序交鸣夺造化先机","气运盛极必招同代宿敌围猎"],["羽化神体","圣墟实证","#2dd4bf","#115e59","周身流淌飞仙羽化光雨，身法空灵超脱","需夯实肉身根基免陷虚浮"],["大衍战体","圣墟实证","#f43f5e","#9f1239","推演大衍战阵越战越强，百族战场凶名赫赫","久战狂暴后神能消耗剧烈"],["霸神体","圣墟实证","#a78bfa","#4c1d95","阳间刚猛霸道战体，拳印轰穿虚空壁垒","刚极易折，宜配场域或柔道呼吸法调济"]],
  luck: [["LK-W01","白","E2","大荒猎手","熟悉山林凶兽习性，野外辨识毒草灵药眼光老辣","独立猎杀一头搬血极境或命泉凶兽","百兽通灵猎主",0],["LK-W02","白","ALL","寒门坚韧","微末出身心志如铁，饥寒重伤下神智保持清醒","于生死绝境逆伐强敌一次","筋骨如铁",0],["LK-W03","白","ALL","古字通识","通晓先秦篆文与部分太古钟鼎铭文，拓印石碑不走岔","破译一处上古秘境石刻","骨文篆解通神",0],["LK-W04","白","ALL","市井藏锋","敛息混迹坊市不易惹大人物眼红注意","在圣城或天州石坊全身而退","坊市掌眼行家",0],["LK-W05","白","ALL","丹火初窥","控火熬炼百草液与宝血药散成色稳定","炼成一炉高阶涅槃宝液","地火炼丹师",0],["LK-W06","白","E8","顺风耳目","茶肆与原兽平台上总能比旁人早半步听到风声","凭情报提前截获一桩机缘","平台密探耳目",0],["LK-W07","白","E0","荒原石匠","善打磨原初硬石骨矛，在原始部族中凭手艺换得兽肉与兽骨残片","观摩天骨符文辟出气血洞天雏形","原初骨匠",0],["LK-W08","白","E0","观星辨雾","靠近界海迷雾边缘时不易迷失归途，能凭星辰残影辨识堤坝方位","随守坝先民走过一次界海暗潮","界海巡哨眼",0],["LK-W09","白","E1","药童灵嗅","曾在仙古药圃打杂，能凭清香分辨真药嫩芽与毒草伴生","亲手照料一株百年灵草开花结籽","百草亲和",0],["LK-W10","白","E1","气泡寻路","熟悉九天十地灵脉裂隙，穿行险地迷阵不易误入绝域","安全穿越三处仙古天然杀阵边缘","遗地引路人",0],["LK-W11","白","E2","药罐煮骨","精通石村熬炼百兽精血古法，幼年打熬筋骨吸收药力多出两成","采集十种太古遗种精血完成一次搬血洗礼","宝血淬骨手",0],["LK-W12","白","E2","虚神听钟","初入虚神界精神世界时神魂稳固，不易被入口石碑威压震晕","在虚神界初始通道打穿一面记录石壁","虚神刻名徒",0],["LK-W13","白","E3","天尊门下杂役","在神话天尊道场外围洒扫多年，识得基础道纹与阵旗摆放规矩","获赐一卷外门筑基古经或入内门","名门记名",0],["LK-W14","白","E3","寻脉探水","走荒寻矿眼力敏锐，随师长勘测过地下灵泉与古矿走向","独自寻出一条微型纯净源矿支脉","灵脉堪舆士",0],["LK-W15","白","E4","人族火种看守","乱世中藏身深山庇护族人，警觉性极高且擅隐匿炊烟血气","在太古小族猎食下护住全族迁徙成功","薪火潜行者",0],["LK-W16","白","E4","兽语通译","略通太古百族粗浅啸音与部族图腾徽记，不易因言语误会起血斗","凭图腾暗语换取一次太古王族庇护","万族通译客",0],["LK-W17","白","E5","圣地外门扫阶","出身荒古大教外门，熟知东荒南域各圣地辈分礼数与山门禁地","通过内门大比取得进入藏经阁资格","圣地内门英才",0],["LK-W18","白","E5","荒村护幼义士","对南岭偏远山村风物颇熟，乡人遇难时常能顺路伸手拉一把","亲手庇护一处凡俗山村免遭魔修屠戮","红尘护道人",0],["LK-W19","白","E6","泰山登峰客","登山遇奇变时镇定不乱，懂得在九龙拉棺混乱中先护住头脸与背包","踏过荒古禁地并安全抵达洞天福地","彼岸归来客",0],["LK-W20","白","E6","北域沙行脚","熟识东荒北域风沙水源与流寇落脚绿洲，独行荒漠不易渴毙","护送商队或友人在北域大漠全身穿行千里","义气千金",0],["LK-W21","白","E6","石坊打下手","曾在北域圣城或源城石坊帮工切石，摸过千百块毛料手感扎实","亲手切出一块异种源或百斤纯净源","源眼初开",0],["LK-W22","白","E7","昆仑守山徒","习得上古地球名山浅层吐纳法，对山岳龙气与古阵有微弱亲和","在名山深处寻得一篇残缺上古呼吸法","名山采气客",0],["LK-W23","白","E7","阴阳渡口桨手","熟悉大小阴间交界灰雾暗流，驾舟或横渡断层时不易被阴风吹散魂魄","往返一次阴间险渡并带回遗藏","渡渊摆渡人",0],["LK-W24","白","E8","花粉微敏","地球异果初醒时闻花香便生出莫名灵觉，极易在第一波异变中撕开第一道枷锁","吞食半枚异果顺利迈入觉醒或枷锁境","早醒进化者",0],["LK-W25","白","E8","名山脚下采药人","长期在泰山、昆仑、嵩山外围采药，比外人更熟封禅禁地小道","避开外空先遣耳目夺得一株名山异果","名山熟门客",0],["LK-W26","白","ALL","孤旅夜行人","夜视极佳且长途跋涉耐力过人，独闯险地不易因疲惫露破绽","独自横穿一处凶险古战场遗迹","星夜潜踪客",0],["LK-W27","白","ALL","惜命备药囊","随身总备有止血散、辟毒丸与备用水囊，伤后保命效率高出常人","在重伤濒死边缘硬扛一击并反杀脱离","百毒不倒身",0],["LK-W28","白","ALL","剑胚磨锋","日常惯用重剑或钝刀打磨拳脚架势，招式沉稳少花哨破绽","筋骨与兵锋合炼，以血肉或凡兵硬抗同阶灵器一击不伤","筋骨如铁",0],["LK-Y01","黄","E6","源眼初开","看寻常毛料源石略通皮毛，切涨小源概率提升","切出价值万斤纯净源以上奇珍","寻龙点脉手",0],["LK-Y02","黄","ALL","百草亲和","栽种药田或采摘灵药不易惊走药性","成功移栽一株药王或半神药","药王育灵主",0],["LK-Y03","黄","ALL","名门记名","握有一枚洞天或书院前辈留下的荐信木牌","晋升内门真传或书院核心","圣地真传印",0],["LK-Y04","黄","ALL","筋骨如铁","同小境界肉身抗击打力高出三成","肉身硬抗同阶法器不伤","搬血极境胚",0],["LK-Y05","黄","E8","场域磁石感","脚踏山川能隐约察觉地下磁石暗流与杀阵边缘","正式晋升场域大师或源地师","场域大师脉",0],["LK-Y06","黄","ALL","义气千金","与大寇、石村豪杰或绿林散修交朋友极易获信任","结下三位生死过命盟友","绿林豪侠望",0],["LK-Y07","黄","E2","百兽通灵猎主","熟知荒域凶兽巢穴与蜕皮期，率队狩猎极少减员且常获完整宝骨","驯服一头太古遗种幼崽或斩杀尊者级荒兽","凶兽驭灵师",0],["LK-Y08","黄","ALL","骨文篆解通神","观摩太古钟鼎、帝墓石刻或原始骨文一点就通，参悟秘术速度提升","从残破古碑还原出半门完整宝术或古经","古碑悟法客",0],["LK-Y09","黄","ALL","坊市掌眼行家","在圣城、石都或天州拍卖场混得风生水起，极擅辨伪捡漏","低价捡漏一件染尘重宝并脱身","奇珍鉴宝眼",0],["LK-Y10","黄","ALL","地火炼丹师","擅长借地脉火眼炼制涅槃宝液、九转小还丹，成丹率与药效高出一截","炼出半神药级主药大药一炉","神药炼丹宗",0],["LK-Y11","黄","E8","平台密探耳目","混迹原兽与黑血双平台舆论场，总能先一步锁定神子圣女踪迹","借助平台情报成功设伏拿下一位域外神子","暗网猎神手",0],["LK-Y12","黄","E0","原初骨匠","能将太古凶兽骨铭刻原始纹路炼作护身骨器，虽粗犷却威能不凡","观想天地骨文列阵圆满","原始符骨师",0],["LK-Y13","黄","E0","界海巡哨眼","能远观界海浪花中生灭的残界虚影，提前预警黑暗潮汐方向","踏上界海堤坝协助守望盟击退一次黑潮先锋","堤坝守望卒",0],["LK-Y14","黄","E1","遗地引路人","熟悉仙古大小秘境节点与造化泉眼，入古地探宝事半功倍","于仙古造化地寻获天地奇种或仙泉一份","造化寻仙手",0],["LK-Y15","黄","E2","宝血淬骨手","精通多系凶兽真血调和洗髓，破搬血或洞天极限时反噬减半","修出八口以上洞天或单洞天极境","十万斤神力胚",0],["LK-Y16","黄","E2","虚神刻名徒","曾在虚神界留名得赐宝骨，同龄人试炼场颇具号召力","打破虚神界十万年无人触及的单项极境纪录","虚神破碑客",0],["LK-Y17","黄","E3","灵脉堪舆士","通晓上古星辰地脉布设聚灵阵，驻地修行灵气浓郁度倍增","炼制出一座护山聚灵大阵盘","组阵初悟者",0],["LK-Y18","黄","E4","薪火潜行者","擅长于太古万族领地边缘传递人族经文与火种，不易被皇族神识发现","护送一支人族部众抵达双皇庇护域","人族暗桩首",0],["LK-Y19","黄","E4","万族通译客","通晓万龙、血凰、麒麟、神蚕等太古各族仪轨与禁忌，谈判交涉占尽先机","促成一桩太古王族与人族的秘密交易","万族客卿令",0],["LK-Y20","黄","E5","圣地内门英才","获荒古大教核心长老看重，每月享定量纯净源与单秘境经卷借阅权","击败同门翘楚夺得圣子或神子候选位","圣地候选尊",0],["LK-Y21","黄","E5","红尘护道人","曾护佑荒古凡村或弱小散修，冥冥中积下红尘善果得天地微弱垂青","救下一位身怀特殊血脉或体质的无助少年","善缘引路灯",0],["LK-Y22","黄","E6","彼岸归来客","经九龙拉棺或跨星域古阵洗礼仍神智清明，对空间横渡适应极快","踏足生命禁区边缘盗取一份神泉或圣果脱身","禁区采珍贼",0],["LK-Y23","黄","E7","名山采气客","在上古名山古道场吐纳晨曦紫气，呼吸法根基远胜同辈","习得一门完整上古呼吸法并破入神级门槛","太古呼吸传承",0],["LK-Y24","黄","E7","渡渊摆渡人","熟稔大渊风向与轮回路边缘石碑规矩，阴间行路不沾腐气","护送活人或真灵安稳穿过一次阴阳断层","轮回探路人",0],["LK-Y25","黄","E8","早醒进化者","较常人多撕开两道隐藏人体枷锁，肉身潜能与进化速度大幅超前","撕裂十二道以上枷锁并修成一门高阶呼吸法","盗引雷呼吸",0],["LK-Y26","黄","E8","名山熟门客","泰山封禅台、昆仑炼狱、龙虎山古阵如数家珍，探险名山少走弯路","在名山深处破开一道域外封印夺得古器","场域大师脉",0],["LK-Y27","黄","ALL","星夜潜踪客","擅借星辉与地形阴影匿形，追踪或反追踪皆为一绝","参透一门顶尖身法或隐匿秘术","神行百变",0],["LK-Y28","黄","ALL","百毒不倒身","经年试药淬体，寻常异兽毒瘴与迷魂散难以麻痹气血","炼化一种上古奇毒反哺肉身抗性","搬血极境胚",0],["LK-P01","紫","ALL","六禁奇才","常态跨越六个小台阶对敌，各大圣地争相招揽","大战顿悟破入八禁领域","八禁绝巅",0],["LK-P02","紫","E6","火域淬器师","善引地脉紫火锻造交织道与理的本命器胚","融入仙金碎料晋升圣兵胚","圣兵铸器宗师",0],["LK-P03","紫","E2","虚神破碑客","元神凝练，闯试炼通道与古碑留名常获额外赐宝","打破一处太古极境石碑纪录","极境留名者",0],["LK-P04","紫","E8","盗引雷呼吸","吐纳间引细微天雷淬洗五脏，阴魂邪祟难近身","补全一门究极呼吸法或帝经单卷","究极呼吸法真传",0],["LK-P05","紫","ALL","神行百变","步法精妙加上易容敛气，大能神识一时难锁定马甲","参悟《行字秘》或《鲲鹏极速》","天涯缩地身",0],["LK-P06","紫","ALL","古墓寻龙手","与段德、曹雨生辈臭味相投，下大墓极少踩中绝杀机关","从帝坟或仙古遗地全身带出重宝","帝坟探幽客",0],["LK-P07","紫","E6","寻龙点脉手","识地势龙脉、辨石坊奇石纹理，切出灵物异种源概率大增","寻得《源天书》残篇或切出太古神物","源天正统",0],["LK-P08","紫","ALL","药王育灵主","精通灵药嫁接与药王移栽，随身可培育半神药等级宝药","觅得不死神药残茎或半株长生药护养存活","半神药药主",0],["LK-P09","紫","ALL","圣地真传印","身居圣地大教真传首席或少年古皇子候选，出山自有护道老仆随行","执掌一方大教或圣地实权成为代圣主/少主","大教执牛耳",0],["LK-P10","紫","E2","搬血极境胚","搬血单极境逼近十万斤极境门槛，纯肉身搏杀同阶凶兽不落下风","打破搬血十万斤极限并开辟十口洞天","十洞天合一胚",0],["LK-P11","紫","E8","场域大师脉","已入门场域之道，提前勘定地脉磁石可布杀阵抗衡高一境宿老","晋升场域大宗师或圣师，以阵镇杀异族王者","场域大宗师",0],["LK-P12","紫","ALL","绿林豪侠望","声望遍及大寇绿洲、石村义士或乱世散修，振臂一呼必有死士相助","统合散修与义士立起一方独立山头","乱世聚义魁",0],["LK-P13","紫","ALL","锋锐破兵意","攻伐剑意或拳意凝而不散，对敌法宝兵刃常可一击震裂灵性","领悟一式上乘帝术或剑诀雏形","碎兵战意魄",0],["LK-P14","紫","E2","凶兽驭灵师","身畔常有一头潜力不凡的太古遗种坐骑或战宠并肩死战","助战宠返祖蜕变为纯血太古凶兽","太古遗种护主",0],["LK-P15","紫","ALL","古碑悟法客","从断碑残简中补全秘术的直觉过人，读残经不易走火入魔","凭残碑孤本独自悟出一卷单秘境最强古经","单秘境古经传人",0],["LK-P16","紫","ALL","奇珍鉴宝眼","一眼识别上古仙料、神痕铁母与残缺帝纹，极少看走眼","在古矿或暗拍行辨出七大仙金碎屑","仙金嗅觉",0],["LK-P17","紫","ALL","神药炼丹宗","擅长提纯百灵宝血与珍稀宝药，炼出的圣丹大药受各族疯抢","炼成一炉可延缓大能寿元或洗髓涅槃的神丹","长生丹鼎手",0],["LK-P18","紫","E8","暗网猎神手","精通马甲伪装与原兽平台舆论造势，黑吃黑卖神子圣女从不留把柄","在星海悬赏榜闯出赫赫凶名并全身匿迹","星海猎神煞",0],["LK-P19","紫","E0","原始符骨师","能将天地间零散原始骨文刻入自身骨骼，肉身即是天然战阵","参悟《原始真解》源流或古界尊王骨法","原始真解通灵",0],["LK-P20","紫","E0","堤坝守望卒","经过界海黑暗前线洗礼，元神抗侵蚀力极强，见黑潮不乱道心","独自斩杀一尊界海黑化古界强者","界海战魂印",0],["LK-P21","紫","E1","造化寻仙手","仙古三道仙气尚存萌芽，觅得无瑕灵种成功率远超同辈","修出一道以上完整仙气并融合天地奇种","三道仙气胚",0],["LK-P22","紫","E2","十万斤神力胚","肉身筋骨宛如神金浇筑，举手投足裂山断河，极适合走肉身极道","于化灵境重塑真我并引动雷劫淬体","肉身成灵真我",0],["LK-P23","紫","E3","组阵初悟者","触及神话阵纹边缘，可借七星地势布设临时困敌杀阵","亲观《组字秘》或诛仙阵图残纹破境","九秘残韵",0],["LK-P24","紫","E4","人族暗桩首","在太古万族夹缝间维系隐秘联络网，情报先机总是领先敌人一步","寻回太阳圣皇或太阴人皇一缕古经真义","双皇火种承",0],["LK-P25","紫","E4","万族客卿令","持有太古某皇族颁发的客卿金令，遇寻常王族刁难可免战通行","在太古万族盛会力压群雄赢得皇族敬畏","皇族礼遇尊",0],["LK-P26","紫","E5","圣地候选尊","在荒古某不朽世家或圣地内拥有极高话语权，可调动大教底蕴护道","执掌大教准极道重器出世征战四方","帝族嫡脉令",0],["LK-P27","紫","E5","善缘引路灯","屡行义举不求回报，受庇护者中隐有未来绝代强者身影","亲手改写一桩荒古悲剧令故人免死","救劫功德光",0],["LK-P28","紫","E6","禁区采珍贼","擅从荒古禁地、不死山外围或圣崖边缘摸取神药灵泉而全身退走","从生命禁区深处带出圣果或准帝遗物","禁区虎口夺珍",0],["LK-P29","紫","E7","太古呼吸传承","掌握一门全盛期上古呼吸法，吐纳间肺腑如雷鸣震碎暗伤","融会呼吸法至映照或神王境无瑕态","究极呼吸法真传",0],["LK-P30","紫","E7","轮回探路人","曾近距离观摩轮回路石磨盘旋转，魂魄格外坚韧且不易迷失宿慧","携带真灵印记安然横渡大渊或轮回洞","阴冥渡劫魂",0],["LK-R01","红","ALL","八禁绝巅","常态立于八禁战力，激战生死刹那偶触「神禁」领域","同境正面击败一尊圣子或初代天骄，晋升驻足神禁","少年至尊姿",0],["LK-R02","红","E6","源天正统","深得改天换地源术精髓，可借山川龙脉困杀高一阶强敌","得《源天书》银书或晋升场域圣师","源天圣师境",0],["LK-R03","红","E2","十洞天合一胚","根基扎实无比，具备熔炼十洞天化唯一不灭洞天潜质","集齐百灵宝血与神泉完成洞天合一","唯一不灭洞天",0],["LK-R04","红","ALL","单秘境古经传人","开局已掌握《道经》轮海或《西皇》道宫等一卷最强单秘境母经","集齐两卷以上大帝母经融会贯通","百家帝经融炉",0],["LK-R05","红","ALL","异象初成","苦海或洞天已孕育出一重专属天地异象，撑开即压制同侪","异象圆满硬撼半步大能或尊者","盖世苦海异象",0],["LK-R06","红","E6","九秘残韵","识海藏有一缕神话九秘之一的道痕感悟，参悟事半功倍","正式修成完整一秘","九秘合一印",0],["LK-R07","红","E6","圣兵铸器宗师","借火域七重以上圣焰锻兵，能将交织道与理的神兵胚推向圣人王兵境","融入七大仙金主料渡圣劫铸出大圣/准帝兵","伴生仙金块",0],["LK-R08","红","E2","极境留名者","虚神界或古碑极境碑文榜首留名，天劫洗礼时获额外天地秩序垂青","走通当世数个大境界极境达成同代绝巅","极境破限碑",0],["LK-R09","红","E8","究极呼吸法真传","习得《盗引》《大雷音》等究极呼吸法全本，神能恢复与淬炼速度翻倍","借呼吸法打破肉身与场域双重极限","呼吸极境潮",0],["LK-R10","红","ALL","天涯缩地身","身法已涉空间折叠与寸步千里之妙，同等境界几乎无人能合围截杀","参悟《行字秘》或《鲲鹏极速》至时间/阴阳极境","极速涉时光",0],["LK-R11","红","ALL","帝坟探幽客","精通帝陵皇墓阵势生门，破开封禁取宝极少惊动帝尸通灵反噬","从古老帝墓或葬地完好请出一件古皇遗珍","帝墓定魂符",0],["LK-R12","红","ALL","半神药药主","持有珍稀药王母株或半神药，闭关破大境时随时可采摘药瓣续命","结缘或移栽一株完整不死神药","不死神药馨香",0],["LK-R13","红","ALL","大教执牛耳","已为一宗少主、书院首座或皇朝亲王，能调动圣人级宿老与护山大阵","创立不朽天庭或升格宗门为当世极道圣地","天庭帝统印",0],["LK-R14","红","E8","场域大宗师","抬手布设大宗师级杀阵，可借名山大渊地势逆伐阳间神级甚至神王","晋升场域圣师乃至神师，看山是阵","场域神师胚",0],["LK-R15","红","ALL","乱世聚义魁","麾下聚拢一群忠义悍将与奇人异士，群战合击可跨阶撼动圣主大能","在黑暗动乱或边荒大战率众建下不世战功","百战镇山旗",0],["LK-R16","红","ALL","碎兵战意魄","斗战狂意直冲云霄，遇强越强，濒死绝境常能挥出超越极限的一击","同境击败一位古皇子或少年至尊级宿敌","斗战不灭志",0],["LK-R17","红","E2","太古遗种护主","身侧相伴一尊返祖纯血凶兽或神石灵物，危急时拼死护主战力惊人","助伴生凶兽修出完整十凶宝术奥义","十凶真意眷顾",0],["LK-R18","红","ALL","仙金嗅觉","对七大仙金与混沌石散逸的微弱道韵极度敏感，深入古矿极少空手而归","亲手掘出或夺得一块可铸帝兵的仙金母料","伴生仙金块",0],["LK-R19","红","ALL","长生丹鼎手","所炼宝液与九转神丹药性无瑕，大能圣人亦愿拿古经残卷上门求丹","借不死神药叶或长生药液炼成一炉渡劫神丹","九转仙丹胚",0],["LK-R20","红","E8","星海猎神煞","小阴间或阳间战场声名赫赫的猎神煞星，专挑顶尖大族骄子下手","横扫十强族或百族战场扬威阳间百州","百族共忌煞星",0],["LK-R21","红","E0","原始真解通灵","对天地原始骨文感悟极深，无需前人全经亦能自创契合己身的大道术","拼齐《原始真解》神引与超脱奥义","万灵图骨韵",0],["LK-R22","红","E0","界海战魂印","历界海血战而不堕，元神凝出不屈战印，对黑暗诡异精神冲击抗性大增","在堤坝与准仙帝比肩阻击黑暗四帝先锋","堤坝不灭火",0],["LK-R23","红","E1","三道仙气胚","已修出一两道仙气绕体，战力暴涨，距离仙古无瑕根基仅一步之遥","修全三道仙气并融合天地至高仙种","三道仙气圆满",0],["LK-R24","红","E2","肉身成灵真我","化灵三阶圆融无瑕，体内洞天与肉身真我完美共振，极难被夺舍","彻底摆脱外种束缚走通以身为种","以身为种道心",0],["LK-R25","红","E4","双皇火种承","身负人族太阳与太阴真经共鸣之秘，可尝试阴阳交融化解焚冻道伤","将太阳太阴双经融汇化生一缕混沌气","太阴太阳共济",0],["LK-R26","红","E4","皇族礼遇尊","在万族皇朝林立的时代备受各古皇族敬重，借道古星阵台一路畅行","在太古乱局中护住一脉古皇道统或人族祖庭","万族共敬尊号",0],["LK-R27","红","E5","帝族嫡脉令","手执荒古大帝世家嫡传信物，危机时可调动准极道甚至残缺帝威震慑宵小","斩断近世先祖大道压制，凭己力证道突破","破血证己道",0],["LK-R28","红","E5","救劫功德光","曾于灭世危局救下关键人物，受众生微弱念力加持，心魔不易滋生","亲手平抑一桩纪元级大劫赢得万古善因","众生祈愿光",0],["LK-R29","红","E6","禁区虎口夺珍","多次自禁区边缘虎口拔牙而不死，对至尊神念波动与杀机感知极其敏锐","自禁区深处全身夺出不死药株或残帝经","禁区无影客",0],["LK-R30","红","E7","阴冥渡劫魂","灵魂历经轮回路与大渊磨砺坚不可摧，残躯亦可夺回生机再起一世","在阳间重塑完美道躯并唤醒前世战意","轮回真灵印",0],["LK-G01","金","ALL","少年至尊姿","驻足神禁领域，同大境界未尝一败，具未来证道大帝/仙王气象","踏星空古路或三千州连败诸敌登顶","横推当世无敌姿",0],["LK-G02","金","ALL","伴生仙金块","怀揣一块拳头大无主七大仙金母料（如龙纹黑金或仙泪绿金）作为本命器胚","渡准帝或至尊大劫铸成准极道器","极道仙金证道兵",0],["LK-G03","金","ALL","不死神药馨香","早年偶食半枚神药果瓣或伴生叶，气血生机倍增且多一次破死关底气","觅得整株不死神药追随扎根药园","长生药圃之主",0],["LK-G04","金","E2","以身为种道心","不假外求天地奇种，以自身人体宇宙诸门为种，无惧末法残破环境","渡过斩道或虚道生死天罚走通己路","万法归一己身",0],["LK-G05","金","E8","场域神师胚","天生看山是阵、看星是棋，随手投石成阵可逆伐混元宿老","推演出场域融身新法雏形","场域融身道果",0],["LK-G06","金","ALL","菩提清净心","身怀一枚古佛菩提子或悟道茶叶，万古心魔不侵且随时可入顿悟态","借悟道力自创一式帝术雏形","菩提证道真意",0],["LK-G07","金","ALL","九世轮回印记","元神深处结有一枚前世轮回印，濒死寂灭时可保真灵不昧涅槃重修","两印合一勘破跨纪元前身遗藏","红尘轮回真仙胚",0],["LK-G08","金","E1","十凶真意眷顾","获一门完整十凶宝术或神话九秘真传，杀伐或极速冠绝当世","将宝术演化出属于自己的极尽新篇","十凶祖术圆满",0],["LK-G09","金","E6","源天圣师境","源天之术登峰造极，可引太初龙脉改天换地，设下欺天源阵遮蔽神念二重","借紫山《源天书》银书参破源神源鬼之秘","源天欺天宗主",0],["LK-G10","金","E2","唯一不灭洞天","十洞天熔炼为一化作养灵不灭神环，神力源源不绝且护体万法难侵","踏破斩我遁一并完善人体五大秘境","人体宇宙圆融",0],["LK-G11","金","ALL","百家帝经融炉","博采《道经》《西皇》《恒宇》《太皇》等古经精华，已现自创无上母经气象","彻底熔炼出独属己身的天帝母经全卷","自创天帝母经",0],["LK-G12","金","ALL","盖世苦海异象","苦海或洞天异象演化出万古罕见天地奇观，展开即强行压制同阶对手","将多重天地异象凝为唯一复合法相证道","万象合一法相",0],["LK-G13","金","E6","九秘合一印","识海已融会数门神话九秘真意，战斗中「皆」「斗」「行」「者」轮转无缝衔接","集齐全部九秘并融为一体演化无敌术","神话九秘全宗",0],["LK-G14","金","E2","极境破限碑","每一大境界皆走通古今罕见极境，同境底蕴远超寻常古代怪胎","跨入至尊或真仙境保持全极境无缺","横推当世无敌姿",0],["LK-G15","金","E8","呼吸极境潮","吞吐天地进化精气如鲸吞星海，肉身与魂魄皆达究极进化者候选门槛","融呼吸法与场域于一身避开花粉腐烂畸变","场域融身道果",0],["LK-G16","金","ALL","极速涉时光","《行字秘》或《鲲鹏极速》已臻化境，全力爆发时足下隐约触及时间静止领域","在岁月长河实战中凭极速截断敌手一击因果","时光岔路行者",0],["LK-G17","金","ALL","帝墓定魂符","持有一枚渡劫天尊或荒古前贤留下的定魂古符，入极道古墓免疫神祇念夺舍","协助镇压或安抚一尊失控大帝神祇念","古史葬土共尊",0],["LK-G18","金","ALL","天庭帝统印","所建天庭或第一山气运凝结，门下战将如云，可汇聚一域众生信念加持战力","率领自家天庭打穿一处生命禁区或异域雄关","万古天庭共主",0],["LK-G19","金","ALL","百战镇山旗","历经百战血火淬炼的战旗染遍至尊与王者血，摇旗即聚三军铁血战魂","率部众守住边荒帝关或阻挡一次黑暗动乱","帝关血旗不倒",0],["LK-G20","金","ALL","斗战不灭志","战意点燃时无视七成肉身伤势，越战越狂，越是在绝境越易打破枷锁","以残躯极尽升华逆斩高出一档大敌","横推当世无敌姿",0],["LK-G21","金","ALL","九转仙丹胚","掌握帝尊级九转神丹或仙古复活古丹的残缺丹方，延命续命造化无穷","集齐神药主药炼成真正九转长生仙丹","长生药圃之主",0],["LK-G22","金","E8","百族共忌煞星","阳间百族与域外天骄闻名色变，战斗风格狠辣果决且擅长趁乱收割重宝","斩杀太武或阳间巨头级别宿敌登临绝巅","阳间共惧天魔",0],["LK-G23","金","E0","万灵图骨韵","体内骨骼隐现《原始真解·万灵图》微弱道痕，举手投足契合原初天地至理","登临仙王或准仙帝俯瞰界海古史","原初骨文之祖",0],["LK-G24","金","E0","堤坝不灭火","曾浴过界海堤坝不灭帝火，对诡异黑雾与堕落法则具天生灼烧抗性","横渡界海平定彼岸黑暗源头一隅","界海燃灯准帝",0],["LK-G25","金","E1","三道仙气圆满","三道粗壮仙气缠绕周身护体，引动仙古天地大道共鸣，叩仙门触手可及","步入真仙或不朽之王打破仙古凋零魔咒","十凶祖术圆满",0],["LK-G26","金","E4","太阴太阳共济","破除两经水火不容之劫，掌心黑白双鱼流转化生混沌神光，攻防逆天","借太阴太阳混沌本源证道大帝或仙王","太阴太阳混沌印",0],["LK-G27","金","E4","万族共敬尊号","太古万族与人族共尊之绝代贤者或皇者，调解皇族血仇一诺千金","令太古各族在黑暗动乱前夜同仇敌忾","万古天庭共主",0],["LK-G28","金","E5","破血证己道","强行洗去近世先祖血脉天心压制或走出独立新道，同世亦可叫板天心","凌驾万道与先祖道痕之上逆天成帝","自创天帝母经",0],["LK-G29","金","E5","众生祈愿光","万灵念力汇聚护体，破妄除魔且抵御一次红毛不祥或诡异侵蚀","护佑苍生渡过一次黑暗动乱凝成不朽信仰念身","万古天庭共主",0],["LK-G30","金","E6","禁区无影客","来去禁区如入无人之境，既知各禁区沉眠禁忌方位，又懂得如何瞒天过海","独自或联手踏平一处东荒生命禁区","欺天万古胎记",0],["LK-G31","金","E7","轮回真灵印","魂魄深处烙印古老轮回土气息，重活再造时全额保留记忆、场域与经文悟性","以完满真灵跨越阳间大宇究极劫","红尘轮回真仙胚",0],["LK-G32","金","E3","神话天尊道友","曾与神话九大天尊同台论道或握有帝尊古天庭核心符诏，手握诸多上古隐秘","揭破世界鼎献祭暗局并在飞升乱局中全身而退","古史葬土共尊",0],["LK-C01","彩","E8","石罐灰雾庇护","沾染青铜昆仑石罐一缕原初灰雾（等效遮蔽三重），禁区至尊无法推算真身，可冲抵两档超脱注视","亲掌石罐本体或破入路尽仙帝","原初石罐真主",0],["LK-C02","彩","E5","青铜指环善果","冥冥中与荒古禁地或南岭故村结有善因（非恶念），绝境死劫时可获白衣女帝一缕指风隔空解围一次","在荒古或遮天亲手达成护道善举升格为永久善意印记","南岭白衣永久护道印",0],["LK-C03","彩","E2","焦黑柳枝护命","袖藏一截嫩绿柳枝信物，遭高阶老怪以大欺小绝杀时，柳枝抽条显化仙王秩序神链挡灾一次","于边荒或异域护佑石村与九天薪火","祖祭灵秩序神链庇佑",0],["LK-C04","彩","E0","三世铜棺烙印","识海映照一角古朴铜棺纹理，免疫大宇级花粉腐烂与寻常黑血夺舍，跨界横渡免遭时空绞杀","直面界海彼岸黑暗源头不堕黑暗","铜棺岁月不灭身",0],["LK-C05","彩","ALL","欺天万古胎记","渡劫天尊与源天极境交织的先天隐匿命格（遮蔽二重以上），天道雷劫亦难锁死气机，改命不易惊动下游涟漪","成功改写三桩纪元级意难平大案","万古欺天遮因果",0],["LK-C06","彩","E2","荒塔旧缘残页","得小塔遗留的一页混沌骨书，镇压己身洞天苦海稳若磐石，万兵难震碎本命器","与荒塔重逢共鸣","九层荒塔共鸣主",0],["LK-C07","彩","E6","万物母气垂青","天生得一缕玄黄母气或混沌气伴生绕体，攻防一体，同阶法宝触之即崩","寻获完整母气根铸成证道母鼎","玄黄母气证道鼎",0],["LK-C08","彩","ALL","时光岔路行者","对岁月长河波纹异常敏锐，跨纪元封源或血脉换代时零损耗保留上一世全额经文感悟","贯通两纪元以上道果","独断岁月长河印",0],["LK-C09","彩","ALL","横推当世无敌姿","同代古代怪胎、帝子与神子在你面前尽皆失色，战意常驻神禁之上","证道大帝或真仙并在同世未尝一败","当世无敌天帝格",0],["LK-C10","彩","ALL","极道仙金证道兵","本命兵器已融足七大仙金与大道神痕，随境界同步蜕变为极道帝兵甚至仙器","将本命兵器温养至仙王器或极道巅峰","万古极道仙兵主",0],["LK-C11","彩","ALL","长生药圃之主","随身奇境或识海扎根一株完整不死神药或长生药，延寿涅槃与疗伤近乎无限","培育出多株长生神药共鸣结实","万药共尊长生主",0],["LK-C12","彩","E2","万法归一己身","彻底打通人体五大秘境与以身为种，无视末法压制与异域界壁排斥","独战异域巨头与不朽之王证道不朽","己身即万道母源",0],["LK-C13","彩","E8","场域融身道果","举手投足皆成神师级绝杀场域，避开花粉腐烂陷阱，场域即是自身肉身秩序","以场域融身步入仙王乃至路尽领域","诸天场域仙师尊",0],["LK-C14","彩","ALL","菩提证道真意","常驻顿悟灵光，观敌出手即可顺势逆推其帝经宝术，心魔与诡异蛊惑一概免疫","自创超越前人古经的无上法门","一念悟尽万古法",0],["LK-C15","彩","ALL","红尘轮回真仙胚","体内潜藏多世涅槃蜕变本源，每次晚年气血枯竭前皆可斩去旧躯活出更强一世","累世逆活成功并于红尘中破入真仙","红尘九世真仙身",0],["LK-C16","彩","E1","十凶祖术圆满","身兼多门太古十凶完整绝学，草字剑诀与鲲鹏极速交相辉映，同阶杀伐无双","将十凶宝术融为一炉开创十凶帝法","十凶共祖真仙法",0],["LK-C17","彩","E6","源天欺天宗主","紫山《源天书》圆满出世，一步踏出山川龙脉皆为阵兵，绝杀至尊分身不费吹灰","彻底镇灭太初源神源鬼洗净源天晚年因果","万古源天第一师",0],["LK-C18","彩","E2","人体宇宙圆融","轮海至仙台五大秘境与唯一洞天尽数圆满，生命潜力深不可测，极难陨落","集诸天道果叩开仙王长生之门","人体无瑕大道身",0],["LK-C19","彩","ALL","自创天帝母经","跳脱古人窠臼写出专属己身的无上母经，天心压制与先祖道痕从此再难困你","凭自创母经破入极道大帝或仙王果位","开宗立道天帝祖",0],["LK-C20","彩","ALL","万象合一法相","多重盖世异象融铸为唯一至高法相，展开即成小宇宙领域压垮同代天骄","以法相硬撼禁区至尊或堕落仙王","诸天唯一至高相",0],["LK-C21","彩","E6","神话九秘全宗","集齐并融会「临兵斗者皆数组前行」九字真意，攻防速度治愈天机一肩全挑","九秘合一打出超越神话天尊的巅峰一击","九秘归一大道印",0],["LK-C22","彩","ALL","古史葬土共尊","无论神话古天庭、阴冥地府或黄金葬土，均有先贤古灵为你留下一份香火情面","唤醒沉眠古灵平定一场跨纪元大祸","古史万灵护道主",0],["LK-C23","彩","ALL","万古天庭共主","具备立教开宗、聚拢三部曲英杰气运的帝王格，麾下天庭兴衰永不绝断","举教飞升或立稳跨纪元不朽天庭","不朽天庭永镇印",0],["LK-C24","彩","ALL","帝关血旗不倒","边荒或成仙路死战之时气运愈炽，纵使身披重创亦能扛旗逆风翻盘","于绝境帝关亲手斩杀一位不朽王或禁区至尊","万古边荒镇世魂",0],["LK-C25","彩","E8","阳间共惧天魔","马甲纵横阳间小阴间无人敢轻捋虎须，黑手出手亦常被你顺手截胡反杀","在魂河或上苍战场以奇谋重创堕落巨头","混世无敌楚天格",0],["LK-C26","彩","E0","原初骨文之祖","一眼洞穿《原始真解》乃至万物生灭原初骨纹，可凭空造化法则与疗复道伤","登临准仙帝立于界海尽头俯瞰古今","原始真解在世身",0],["LK-C27","彩","E0","界海燃灯准帝","身带界海堤坝残火与脚印帝意，面对黑暗侵蚀不退半步，可引燃岁月残火照亮归路","照亮界海迷雾护佑后世天帝接续火种","万古堤坝不灭灯",0],["LK-C28","彩","E4","太阴太阳混沌印","太阳太阴双皇真意完美合璧，一手大日焚天一手太阴冻宙，两极归混沌破尽万法","持双皇合印横扫太古禁区或仙域强敌","混沌阴阳双皇果",0],["LK-E01","厄","E2","折仙残咒缠身","体内潜伏仙殿绿铜锈或折仙残咒，每逢大破境剧痛削半成神力；熬过洗髓后蜕变为【万咒不侵金身】","引九天雷劫液洗髓并斩除施咒源头","万咒不侵金身",30],["LK-E02","厄","E6","太初源鬼盯梢","源术通灵招惹红毛诡异生物夜半叩门；以至阳圣血或佛道真言反杀后蜕变为【勘破源神眼】","修至仙台斩道或借神石镇压红毛诡影","勘破源神眼",25],["LK-E03","厄","ALL","不朽古族血仇","开局背负摇光/王家/西林族之一的必杀通缉令，暗探频出；踏平仇敌分舵后蜕变为【杀伐立威】","正面击毙仇族圣子或主事宿老","杀伐立威",20],["LK-E04","厄","E6","后荒古破咒天堑","大境界破关天劫强度翻倍且伴随大道锁链阻路；打穿天堑后蜕变为【凌驾万道雏形】","不借外人替劫独立劈碎天心锁链","凌驾万道雏形",50],["LK-E05","厄","E0","界海黑潮蚀心","曾沾染一缕界海黑潮迷雾，情绪激荡时易生嗜杀幻觉；炼化后蜕变为【澄明战魂金心】","借堤坝帝火或真仙骨文彻底炼化黑雾","澄明战魂金心",25],["LK-E06","厄","E1","遗地黑血诅咒","承接仙古遗民代代相传的黑血枷锁，破境时伴随诅咒反扑；解咒后蜕变为【仙古无瑕真身】","寻得纯净仙泉洗髓或破入真仙彻底断咒","仙古无瑕真身",30],["LK-E07","厄","E2","至尊骨夺舍因果","身怀奇骨异宝引来恶脉觊觎，数年内必遭背刺夺骨；反制断亲后蜕变为【涅槃再生骨魂】","揭破恶脉图谋并亲手斩断旧族枷锁","涅槃再生骨魂",15],["LK-E08","厄","E2","绿铜锈噬道伤","遭仙殿暗箭种下一丝绿铜锈，每日消磨一缕苦海精气；逼出后蜕变为【雷劫淬道铁骨】","以九天雷劫液配天地宝血逼出铜锈","雷劫淬道铁骨",20],["LK-E09","厄","E3","世界鼎阵眼标记","不慎染上一缕古天庭献祭阵印，临近飞升节点易沦为祭品；抹除后蜕变为【破阵脱笼星火】","借灵宝阵图抹去印记并反制幕后阵眼","破阵脱笼星火",18],["LK-E10","厄","E4","太古猎皇暗影","晚年气血稍有滑落便会引来五色暗影伺机猎杀夺血；反制后蜕变为【警觉不灭皇躯】","识破暗夜刺杀重创偷袭者或突破长生门槛","警觉不灭皇躯",24],["LK-E11","厄","E4","人族血食围城","所护部族被太古强族圈定为年度血食贡品，限期内必遭兵临城下；击退后蜕变为【人族砥柱金印】","阵斩来犯太古王族领军迎回双皇援军","人族砥柱金印",12],["LK-E12","厄","E5","羽化暗探盯梢","被荒古羽化神朝密探记入特殊血脉炉鼎名册；拔除暗桩后蜕变为【破网逆袭锋芒】","拔除羽化外围暗桩或得南岭/紫山护持","破网逆袭锋芒",15],["LK-E13","厄","E5","近世天心压制","先祖帝血浓烈却生逢先祖大道未散之世，证道关口天心如山倾轧；破局后蜕变为【独立大道道心】","褪去旧血换新胎或走出截然不同的异道","独立大道道心",40],["LK-E14","厄","E6","摇光魔功炉鼎","特殊体质遭摇光狠人分支锁定欲待收割本源；反杀暗子后蜕变为【吞魔难侵道体】","反杀潜伏圣地暗子并立威东荒","吞魔难侵道体",16],["LK-E15","厄","E6","阴阳双经失衡","强行兼修太阳与太阴真经致水火交攻经脉裂痛；调和后蜕变为【阴阳调和圣基】","寻获神药果或领悟阴阳互济法门化生混沌","阴阳调和圣基",20],["LK-E16","厄","E7","西林叛谍追杀","撞破西林族勾结域外联军密谋，遭叛族精锐灭口截杀；反杀后蜕变为【忠烈破暗慧眼】","公诸叛徒罪证并击毙追杀首领","忠烈破暗慧眼",14],["LK-E17","厄","E7","大渊阴寒蚀魂","穿行阴阳断层时魂魄受大渊极寒阴气渗透；洗去阴气后蜕变为【至阳无垢元神】","寻获太阳真火、轮回土或渡入阳间洗去阴气","至阳无垢元神",22],["LK-E18","厄","E8","花粉畸变暗隐患","早年沾染来历不明污染花粉，冲大宇级时恐生腐烂畸变；排净后蜕变为【无垢进化金胎】","借石罐/三颗种子或场域融身法彻底排净污染","无垢进化金胎",20],["LK-E19","厄","E8","原兽平台全网悬赏","被域外强族在双平台挂出天价悬赏，赏金猎手蜂拥而至；挫敌后蜕变为【星海威名震慑】","连挫三路圣子级赏金团反打域外强族脸面","星海威名震慑",10],["LK-E20","厄","ALL","天妒雷劫翻倍","身具禁忌潜质招致天地针对，破境必降人形雷电合围；渡劫后蜕变为【劫雷淬体圣躯】","硬抗人形闪电雷劫洗礼并汲取雷劫液筑基","劫雷淬体圣躯",35],["LK-J01","绝","ALL","羽化天坛血祭猎物","本源特殊遭庞大神朝或上界残仙列为头号活祭炉鼎，三年内必有大能抓捕；反破血坛后蜕变为【破茧吞天命】","毁去献祭阵眼或借禁地之威反坑抓捕大能","破茧吞天命",3],["LK-J02","绝","E8","大渊黑手跨界锁定","名动过早被阳间太武或异域巨头隔界记挂，十年内有跨界一击之危；瞒天过海后蜕变为【跳出轮回外】","取得遮蔽三重以上宝物或完成轮回洗气","跳出轮回外",10],["LK-J03","绝","E0","一滴黑血侵蚀识海","体内封有一丝界海或魂河黑血污染，心智稍乱即暴走堕暗；焚净后蜕变为【净世无瑕帝心】","寻得帝火、菩提子或三颗种子生机彻底炼化黑血","净世无瑕帝心",12],["LK-J04","绝","E6","杀手三神朝天字绝杀令","地狱与人世间同时挂出天字第一号血杀令，暗夜步步惊心；反猎杀后蜕变为【万古暗夜君王】","连破三波圣主级刺杀或端掉一处杀手神朝分巢","万古暗夜君王",8],["LK-J05","绝","E0","黑暗四帝垂眸点杀","身怀原始帝火引起界海彼岸黑暗巨头察觉，随时降下跨海杀机；破局后蜕变为【界海抗暗至尊印】","依托界海堤坝大阵重创来犯黑手或破入准仙帝","界海抗暗至尊印",8],["LK-J06","绝","E1","异域不朽王跨界点名","在边荒斩杀过多异域帝族天骄，被不朽之王刻下必杀骨符；毁坛后蜕变为【异域胆寒战魄】","于边荒死战中生还并毁掉对应的异域点杀祭坛","异域胆寒战魄",6],["LK-J07","绝","E1","天渊界壁排斥重创","身负不合当世的残缺异域道印，每次踏过边荒天渊皆遭大道绞杀；融道后蜕变为【两界通行无碍身】","洗尽异界道痕或融会九天三道仙气","两界通行无碍身",10],["LK-J08","绝","E2","残仙绿铜绝杀印","上界残仙隔空种下最恶毒的仙殿绝杀折仙印，期限内若无造化必道基崩毁；逆斩后蜕变为【万劫不磨仙骨】","逆斩仙殿传人并以雷帝或真凰法焚灭铜印","万劫不磨仙骨",9],["LK-J09","绝","E2","傲慢三王暗算名单","成道前夕被仙域三王视为威胁，破关瞬间伏兵偷袭一触即发；反打后蜕变为【仙域难欺真王格】","识破仙域门户暗算反打三王联军","仙域难欺真王格",15],["LK-J10","绝","E3","古天庭叛乱靶心","掌握帝尊暗谋关键密卷，飞升崩灭刹那将面临多方巨头夹杀；脱困后蜕变为【乱局掌棋先知】","于飞升崩灭乱局护住核心道友并全身脱困","乱局掌棋先知",7],["LK-J11","绝","E3","禁区初立试刀石","新晋自斩禁区的古老天尊出关补充血气，你的宗门正处首轮血食路径；拒敌后蜕变为【敢斩至尊血魄】","提前布置诛仙杀阵或请动古皇兵击退至尊爪牙","敢斩至尊血魄",12],["LK-J12","绝","E4","不死天刀五色追魂","触动五色神凰真身忌惮，天刀刀意悬于头顶随时劈落；渡劫后蜕变为【五色刀下生还客】","以同等级皇兵硬撼不死刀意或集齐遮天至宝隐匿","五色刀下生还客",9],["LK-J13","绝","E5","禁区至尊点名血食","身怀无瑕道血惊动东荒沉眠古代至尊苏醒垂涎，随时跨空抓摄；退敌后蜕变为【禁区难吞铁骨】","引帝兵护主击退至尊爪牙或避入紫山/荒古禁地","禁区难吞铁骨",10],["LK-J14","绝","E5","荒古绝脉天罚孤立","遭当世大教联手封杀断绝源矿灵脉补给，欲将你耗死在破关瓶颈前；破围后蜕变为【孤身压盖万宗】","孤身打穿数大圣地封锁并抢占一方祖脉","孤身压盖万宗",18],["LK-J15","绝","E6","成仙路黑暗动乱首波","栖身星域恰好处于成仙路崩裂与黑暗动乱爆发中心；重创至尊后蜕变为【平乱护世天帝胚】","在黑暗动乱中保住核心故友并重创一名自斩至尊","平乱护世天帝胚",15],["LK-J16","绝","E6","太初源神源鬼合围","源天之术惊动太初古矿两大红毛不祥源头，夜夜神念叩关欲夺舍；镇杀后蜕变为【万古源术净世主】","修至准帝或携无始钟/绿铜镇杀两大不祥源头","万古源术净世主",12],["LK-J17","绝","E7","阳间武疯子记名宿敌","走通无敌路引起瞻州武皇疯魔注意，派出狂徒甚至真身隔界镇杀；拒敌后蜕变为【武皇难压无敌意】","击败武疯子亲传并与第一山老前辈并肩拒敌","武皇难压无敌意",14],["LK-J18","绝","E8","魂河无上隔界索命","多次掀翻诡异支脉布局，被魂河尽头无上存在锁定气息随时降下绝杀；破局后蜕变为【魂河忌惮真主】","获石罐四重遮蔽彻底掩盖或打进魂河焚毁祭坛","魂河忌惮真主",10],["LK-J19","绝","E8","上苍堕落道祖盯梢","身怀原初奇种气息惊动上苍堕落阵营，高阶使者跨界追索而来；火化来敌后蜕变为【焚灭道祖净火】","修至路尽或助女帝/荒叶阵营火化来犯道祖","焚灭道祖净火",16],["LK-J20","绝","ALL","岁月长河因果反噬","强改多重跨纪元重大宿命招致岁月涟漪反扑，随时面临时空绞杀；立稳后蜕变为【超脱因果岁月印】","集齐三重以上遮天秘宝冲抵因果并立稳当世道果","超脱因果岁月印",12]],
  metaTargets: [["万咒不侵金身","金","熬过折仙残咒与绿铜锈洗髓，肉身对诸般诅咒与折仙毒纹近乎免疫",1],["勘破源神眼","金","反杀太初源鬼后炼成至阳法眼，能勘破红毛诡影与绝地奇源脉络",1],["杀伐立威","金","踏平不朽古族分舵立威当世，战意震慑敌族年轻一代不敢轻犯",1],["凌驾万道雏形","金","独立劈碎后荒古大道锁链，破境天劫再难阻隔己身大道",1],["澄明战魂金心","金","彻底炼化界海黑潮迷雾，元神澄明如金灯，免疫寻常黑暗心智侵蚀",1],["仙古无瑕真身","金","洗去仙古遗民黑血枷锁，重铸无瑕仙道根基，破关速度倍增",1],["涅槃再生骨魂","金","斩断至亲夺骨血仇后宝骨涅槃，自带一次濒死再生重铸神通",1],["雷劫淬道铁骨","金","九天雷劫液洗净绿铜锈伤，筋骨自带雷霆麻痹护体抗性",1],["破阵脱笼星火","金","抹去古天庭献祭阵印并洞悉世界鼎暗纹，极擅看破宏大献祭杀阵",1],["警觉不灭皇躯","金","识破并挫败五色暗影刺杀，晚年气血滑落期亦能随时爆发巅峰防备",1],["人族砥柱金印","金","阵斩太古来犯强敌护住人族火种，受人族散修与古圣地共同敬重",1],["破网逆袭锋芒","金","拔除羽化密探罗网反客为主，擅长反追踪与端掉大教暗桩",1],["独立大道道心","金","成功挣脱近世先祖天心压制，走出属于己身的独立大道气象",1],["吞魔难侵道体","金","反杀魔功暗子后本源内敛稳固，免疫一切掠夺本源类的吞噬魔法",1],["阴阳调和圣基","金","太阳太阴双经完美相济，催动阴阳二气战力平添三成且无道伤反噬",1],["忠烈破暗慧眼","金","揪出西林叛族内奸声望大振，对暗桩伪装与内鬼心念极其敏锐",1],["至阳无垢元神","金","彻底驱散大渊极寒阴气，元神如烈日照彻阴冥鬼蜮",1],["无垢进化金胎","金","排净早期污染花粉隐患，进化之路再无畸变腐烂之忧",1],["星海威名震慑","金","连挫域外赏金猎团名震星海，寻常强族圣子不敢单独拦截",1],["劫雷淬体圣躯","金","屡抗人形闪电天罚炼成不灭雷躯，雷法与天劫伤害削减过半",1],["破茧吞天命","彩","反破羽化血祭天坛死劫而出，气运逆转暴涨，逢绝境必藏一线反杀生机",1],["跳出轮回外","彩","瞒过大渊与异域巨头跨界锁定，隐匿与轮回洗气后因果难锁真身",1],["净世无瑕帝心","彩","彻底焚净那一滴黑血侵蚀，心境澄澈如万古帝心，万邪与诡异难入识海",1],["万古暗夜君王","彩","反猎杀杀手三神朝圣主刺客，从此暗夜行踪莫测，反刺杀与藏锋冠绝天下",1],["界海抗暗至尊印","彩","硬扛界海黑暗巨头杀机不陨，对界海黑祸法则具极强克制与抗性",1],["异域胆寒战魄","彩","毁去异域不朽王点杀骨坛，异域同阶生灵见之胆寒气势先弱三分",1],["两界通行无碍身","彩","彻底化解天渊界壁排斥，九天十地与异域之间皆可自在横渡不受削弱",1],["万劫不磨仙骨","彩","焚灭仙殿残仙折仙绝杀印，一身道骨经万劫锻打永难被咒术折损",1],["仙域难欺真王格","彩","反打傲晟太始元初三王偷袭，以血火立稳不朽仙王果位无人敢欺",1],["乱局掌棋先知","彩","于古天庭飞升崩灭死局全员脱困，擅长在巨头火并中乱中取栗",1],["敢斩至尊血魄","彩","击退初立禁区至尊血食掠夺，面对皇道至尊威压亦可挥兵直面",1],["五色刀下生还客","彩","硬撼五色天刀刀意而不死，对极道偷袭与暗中刀芒具天生预警",1],["禁区难吞铁骨","彩","从古代禁区至尊抓摄下全身逃生，气血稳若帝鼎再难被当成炉鼎",1],["孤身压盖万宗","彩","孤身打穿数大圣地封杀并强占祖脉，越是孤立无援越能爆发出惊世战力",1],["平乱护世天帝胚","彩","成仙路黑暗动乱首波重创至尊护佑苍生，万民信念汇聚成护体金光",1],["万古源术净世主","彩","镇杀太初源神源鬼两大不祥源头，源术造诣冠绝古今且再无红毛劫",1],["武皇难压无敌意","彩","硬扛阳间武疯子威压不退半步，拳脚攻伐已具备与史前巨头争锋气度",1],["魂河忌惮真主","彩","打破魂河隔界索命杀局，诡异支脉无上存在从此对你格外忌惮",1],["焚灭道祖净火","彩","火化来犯堕落道祖练就净世仙焰，一切堕落诡异物质遇火即焚",1],["超脱因果岁月印","彩","扛过岁月长河因果反噬并立稳道果，大改历史大势时反噬大幅减轻",1],["原初石罐真主","彩","亲掌青铜昆仑石罐真意或登临路尽，原初灰雾自成天地，全面隔绝高原始祖与岁月探查",1],["南岭白衣永久护道印","彩","升格为狠人大帝永久护道印记，遇必死绝劫时白衣显圣隔空一指镇敌",1],["祖祭灵秩序神链庇佑","彩","护佑石村与九天薪火获柳神秩序神链永久护持，遇异域不朽偷袭自动护主",1],["铜棺岁月不灭身","彩","直面黑暗源头不堕黑暗，三世铜棺道纹护体万劫不朽、永绝花粉畸变",1],["万古欺天遮因果","彩","改写多桩纪元大案后天机彻底圆融遮蔽，可主动掩盖自身与道友因果线",1],["九层荒塔共鸣主","彩","与荒塔重逢共鸣，可引动完整荒塔之威镇压九天十地与万兵",1],["玄黄母气证道鼎","彩","玄黄万物母气铸成完整证道母鼎，万法不侵且一鼎镇压星河",1],["独断岁月长河印","彩","贯通两纪元以上道果，跨世封源与回忆降临皆零损耗全额存续",1],["当世无敌天帝格","彩","同世未尝一败登临帝境，天心万道自动随行俯首",1],["万古极道仙兵主","彩","本命仙金兵器温养至极道仙王器巅峰，兵魂与主人心意相通一念灭敌",1],["万药共尊长生主","彩","坐拥多株长生神药共鸣结实，生机浩瀚无尽，延寿与重伤复原堪称不死",1],["己身即万道母源","彩","彻底走通以身为种证道不朽，自身即宇宙原点，万法皆由己出",1],["诸天场域仙师尊","彩","场域融身步入仙王乃至路尽领域，一念覆手间布置笼罩星域的绝杀仙阵",1],["一念悟尽万古法","彩","自创超越前人古经的无上法门，交手刹那即可洞悉敌法全部破绽",1],["红尘九世真仙身","彩","累世逆活成功并于红尘中破入真仙，寿元无尽且战力远胜寻常真仙",1],["十凶共祖真仙法","彩","十凶宝术熔为一炉开创无上凶兽帝法，肉身与神通杀伐冠绝诸天",1],["万古源天第一师","彩","洗净源天晚年诅咒因果，可引动宇宙星海大龙脉镇杀古皇",1],["人体无瑕大道身","彩","五大秘境与唯一洞天尽数达至仙王无瑕境，万劫加身道基不动",1],["开宗立道天帝祖","彩","凭自创天帝母经证道立祖，后世门人修习此经皆反哺一丝气运于你",1],["诸天唯一至高相","彩","复合法相威压诸天万界，展开即令禁区至尊与堕落仙王为之色变",1],["九秘归一大道印","彩","九秘合一演化超越神话天尊的无上大道印，一印可定攻防生死极速",1],["古史万灵护道主","彩","唤醒古天庭、阴冥与葬土先贤共尊护道，危急时可借古史残灵协战",1],["不朽天庭永镇印","彩","跨纪元天庭气运永镇不朽，成员共享气运增幅且道统永不覆灭",1],["万古边荒镇世魂","彩","边荒亲手斩杀不朽王或至尊立下万古不磨战功，军魂庇佑永不落败",1],["混世无敌楚天格","彩","魂河与上苍战场扬威立名，诡异巨头与阳间名宿皆不敢轻视你的暗棋",1],["原始真解在世身","彩","登临准仙帝俯瞰古今，一言一行皆化天地原始骨文真理",1],["万古堤坝不灭灯","彩","照亮界海迷雾护佑后世天帝火种，不灭帝火永世驱散黑暗侵蚀",1],["混沌阴阳双皇果","彩","持太阴太阳合璧混沌道果横扫诸敌，刚柔并济演化开天辟地之威",1]],
  items: [["WM-ITEM-01","E2","原始真解·神引篇骨块",0,0,"CHAR-SHIHao","W-C0093","晶莹白骨书刻万灵原始符文，柳神与虚神界破极境拼齐"],["WM-ITEM-02","E2","原始真解·超脱篇（万灵图）",0,1,"CHAR-SHIHao","W-C1710","直指仙王与准仙帝本源奥义的黑骨天书"],["WM-ITEM-03","E2","小塔（荒塔四层残身）",0,2,"CHAR-SHIHao","W-C0165","仙王至宝残身，曾与柳神联手轰开原始之门"],["WM-ITEM-04","E2","大罗剑胎",0,2,"CHAR-SHIHao","W-C1307","出自黑色古船（尸骸仙帝早年斩出纯净遗蜕所藏，非脚印帝遗物）"],["WM-ITEM-05","E2","雷击烂木箱",0,3,"CHAR-SHIHao","W-C2012","封存最早成帝者纯净元神火种，遮蔽天机三重"],["WM-ITEM-06","E2","北海鲲鹏原始符骨",1,0,"CHAR-SHIHao","W-C0261","十凶鲲鹏巢核心原始宝骨，搬走孤本即断后人机缘"],["WM-ITEM-07","E1","无终仙钟",0,2,"CHAR-WUZHONG","W-C1167","仙古无终仙王证道时间仙器"],["WM-ITEM-08","E2","十界图",0,2,"CHAR-SHIHao","W-C1380","镇压十方古界气运的古老仙王阵图"],["WM-ITEM-09","E2","白龟驮仙长生药株",0,1,"","W-C0930","仙古遗地与仙域传奇长生药，整株唯一，药液可分赠"],["ZT-ITEM-01","E6","荧惑大雷音寺菩提子",0,1,"CHAR-YEFAN","Z-C0015","阿弥陀佛遗留古佛圣物，助参悟九秘与道经"],["ZT-ITEM-02","E6","妖帝坟成仙鼎残片（绿铜块）",0,2,"CHAR-YEFAN","Z-C0065","帝尊成仙鼎关键碎片，遮蔽天机二重，攻伐无双"],["ZT-ITEM-03","E6","青铜仙殿玄黄万物母气源根",0,1,"CHAR-YEFAN","Z-C0123","一缕压塌山岳的祭炼证道鼎无上神珍"],["ZT-ITEM-04","E6","紫山《源天书》银书母本",1,2,"CHAR-YEFAN","Z-C0196","源天祖师留于紫山的银页真解，可布欺天源阵（二重）"],["ZT-ITEM-05","E6","荒古禁地九妙不死药圣果",0,0,"CHAR-YEFAN","Z-C0028","九圣山当世成熟圣果，脱胎换骨洗伐凡躯"],["ZT-ITEM-06","E6","圣城麒麟不死神药种子",0,1,"CHAR-YEFAN","Z-C0374","源术大会切出的完整麒麟不死药神种"],["ZT-ITEM-07","E6","不死山悟道古茶树心茶棺",0,2,"CHAR-YEFAN","Z-C0650","不死山飘出的太古悟道茶木古棺"],["ZT-ITEM-08","E6","圣崖无始封神榜",0,2,"CHAR-WUSHI","Z-C0495","无始大帝炼制准极道至宝，正钉死不死道人于圣崖"],["ZT-ITEM-09","E6","圣崖《行字秘》古玉书载体",1,0,"CHAR-YEFAN","Z-C0497","逍遥天尊极速九秘孤本玉册"],["ZT-ITEM-10","E6","吞天魔罐（含罐身与魔盖）",0,2,"CHAR-HENREN","Z-C0212","狠人大帝第一世凡体肉身祭炼而成的极道帝兵（段德涂天曾执掌部分）"],["ZT-ITEM-11","E6","紫山无始钟",0,3,"CHAR-WUSHI","Z-C0793","混沌石铸就的无始大帝极道帝兵，镇压紫山与奇异世界通道"],["SX-ITEM-01","E8","青铜昆仑石罐（石盒）",0,4,"CHAR-CHUFENG","S-C0006","原初至宝（严禁误称小绿瓶！），遮蔽天机四重，瞒过路尽与高原始祖推演"],["SX-ITEM-02","E8","石罐紫金种子",0,1,"CHAR-CHUFENG","S-C0006","昆仑石罐内三颗无上种子之首，免受污染花粉腐蚀"],["SX-ITEM-03","E8","石罐干瘪种子与第三颗种子",0,1,"CHAR-CHUFENG","S-C1501","贯穿进化路尽头的本源奇种组合"],["SX-ITEM-04","E8","昆仑金刚琢（母金镯）",0,1,"CHAR-CHUFENG","S-C0380","上古地球炼器圣物，无坚不摧专砸神子圣器"],["SX-ITEM-05","E8","《场域天书》残卷母本",1,2,"CHAR-CHUFENG","S-C0329","记载场域圣师至神师欺天困仙阵纹的秘典"]],
  nine: [["临","肉身护体不灭","神话天尊","Z-C0951"],["兵","夺控天下万兵（乃至极道帝兵一瞬）","元始/灵宝源流，秦门后山石壁","Z-C0628"],["斗","攻伐圣术千变万化演化万法","神话天尊，紫山姜太虚亲授","Z-C0193"],["者","滴血重生瞬息疗尽道伤","长生天尊","Z-C1575"],["皆","触发瞬间爆发十倍战力","帝尊，太玄拙峰自然大道留痕","Z-C0135"],["数","天机命理推演与吉凶感应","神话无量/渡劫源流","Z-C0951"],["组","天下阵纹之祖，布杀阵困仙","灵宝天尊（配诛仙剑阵）","Z-C1816"],["前","元神强大与战斗未来一刹预知","神话天尊，斩北帝王腾所得","Z-C1084"],["行","世间极速，臻至化境涉及时间静止","逍遥天尊，圣崖古棺所藏","Z-C0497"]],
  ten: ["真龙宝术（龙吟动九天、真龙剪）","凤凰宝术（不死涅槃凰火）","麒麟宝术（大威德麒麟步）","鲲鹏宝术（北海符骨，阴阳扶摇极速）","雷帝宝术（元天秘境，执掌天劫罚恶）","天角蚁宝术（力之极尽狂化破万法）","九幽獓宝术（灭世血吼）","蛄族宝术（葬地所得，时空断层斩）","草字剑诀（九叶剑草，一株草斩尽日月星辰·完美世界第1786章）","打神石天赋术（破阵吞金百发百中）"],
  domains: ["场域研究者","场域大师","场域宗师","场域大宗师","场域圣师","场域天师","场域神师/仙师"],
  atlas: [["SP-ZT-COSMOS","E6",0,-1,"后荒古人间宇宙星盘"],["SP-ZT-BEIDOU","E6",1,0,"北斗葬帝星"],["SP-ZT-EARTH","E6",1,0,"地球（洪荒古星）"],["SP-ZT-YINGHUO","E6",1,0,"荧惑古星"],["SP-ZT-ZIWEI","E6",1,0,"紫微古星"],["SP-ZT-HUOSANG","E6",1,0,"火桑古星"],["SP-ZT-GOUCHEN","E6",1,0,"勾陈古星"],["SP-ZT-YONGHENG","E6",1,0,"永恒星域"],["SP-ZT-FEIXIAN","E6",1,0,"飞仙古星"],["SP-ZT-GULU","E6",1,0,"人族星空古路"],["SP-ZT-DIFU","E6",1,0,"冥尊地府"],["SP-ZT-HUANGGU","E6",3,18,"荒古禁地"],["SP-ZT-TAICHU","E6",3,25,"太初古矿"],["SP-ZT-BUSISHAN","E6",3,1,"不死山"],["SP-ZT-SHENXU","E6",3,1,"神墟"],["SP-ZT-XIANLING","E6",3,1,"仙陵"],["SP-ZT-LUNHUIHAI","E6",3,1,"轮回海"],["SP-ZT-ZANGTIANDAO","E6",3,1,"葬天岛"],["SP-ZT-DH-NAN","E6",2,1,"东荒南域总览"],["SP-ZT-LINGXU","E6",3,18,"灵墟洞天"],["SP-ZT-YAODIFEN","E6",3,18,"原始废墟·妖帝坟冢"],["SP-ZT-XIANGLONGDIAN","E6",3,18,"青铜仙殿深渊"],["SP-ZT-TAIXUAN","E6",3,18,"太玄门·拙峰与星峰"],["SP-ZT-JIJIA","E6",3,18,"东荒南域·荒古姬家"],["SP-ZT-YAOGUANG","E6",3,18,"东荒南域·摇光圣地"],["SP-ZT-DH-BEI","E6",2,1,"东荒北域赤地"],["SP-ZT-ZISHAN","E6",3,25,"北域紫山（古皇山）"],["SP-ZT-SHENGCHENG","E6",3,25,"北域圣城与各大石坊"],["SP-ZT-JIANGJIA","E6",3,25,"东荒北域·荒古姜家"],["SP-ZT-YAOCHI","E6",3,25,"瑶池圣地与瑶池旧地"],["SP-ZT-SHENGYA","E6",3,1,"圣崖"],["SP-ZT-WANLONGCHAO","E6",3,25,"太古皇族祖地群（万龙巢/火麟洞/血凰山/神蚕岭/原始湖）"],["SP-ZT-TIANXUAN","E6",3,1,"东荒中域·天璇遗址与紫府圣地"],["SP-ZT-ZHONGZHOU","E6",2,1,"中州四大皇朝与奇士府"],["SP-ZT-QINLING","E6",3,33,"中州秦岭·化仙池与秦门石壁"],["SP-ZT-XIMO","E6",2,1,"西漠·须弥山大雷音寺"],["SP-ZT-BEIYUAN","E6",2,1,"北原冰川·王家与黄金家族"],["SP-ZT-NANLING","E6",2,1,"南岭蛮荒·妖皇殿与天帝山"],["SP-ZT-YUAN-CITY","E6",3,25,"北域源城"],["SP-ZT-DAKOU-OASIS","E6",3,25,"北域十三大寇绿洲"],["SP-ZT-HUOYU","E6",3,1,"东荒火域九重焰"],["SP-ZT-LIHUO-CAVE","E6",3,18,"燕国金霞洞天与马云旧窟"],["SP-ZT-KUNLUN","E6",3,2,"地球·昆仑成仙地"],["SP-ZT-LUSHAN","E6",3,2,"地球·庐山地宫与函谷关"],["SP-ZT-PENGLAI","E6",3,2,"地球·东海蓬莱与三仙岛"],["SP-ZT-SHASHOU-NEST","E6",3,1,"地狱与人世间杀手神朝老巢"],["SP-ZT-TIANTING","E6",2,0,"叶凡天庭总坛"],["SP-ZT-DAXIA","E6",3,33,"中州大夏皇都与太皇阁"],["SP-ZT-JIULI","E6",3,33,"中州九黎神朝"],["SP-ZT-BAWANGSHAN","E6",3,33,"霸体祖星与中州霸王山"],["SP-ZT-HUANGJIN-CAVE","E6",3,25,"东荒太古黄金窟"],["SP-ZT-YAOZU-CAMP","E6",3,18,"东荒妖族青莲驻地与秦瑶孤峰"],["SP-ZT-FIRST-CITY","E6",3,9,"人族古路第一城与接引关"],["SP-ZT-MYTH-ROAD","E6",3,9,"神话古路与帝关战场"],["SP-ZT-XIANLU-GATE","E6",3,1,"北斗成仙路裂隙"],["SP-WM-COSMOS","E2",0,-1,"乱古九天十地与界海总星盘"],["SP-WM-8REALMS","E2",1,55,"漂流下界八域总览"],["SP-WM-SHICUN","E2",3,56,"荒域大荒·石村"],["SP-WM-WUWANGFU","E2",3,56,"石国皇都与武王府"],["SP-WM-BUTIANGE","E2",3,56,"荒域·补天阁"],["SP-WM-BAIDUAN","E2",3,56,"百断山秘境"],["SP-WM-XUSHEN","E2",2,56,"虚神界与天空战场"],["SP-WM-BEIHAI","E2",3,56,"荒域外海·北海鲲鹏巢"],["SP-WM-BULAOSHAN","E2",3,56,"下界不老山与原始之门"],["SP-WM-HUOGUO","E2",3,56,"荒域火国祖地与魔灵湖"],["SP-WM-3000ZHOU","E2",1,55,"上界三千道州总览"],["SP-WM-YUANTIAN","E2",3,65,"元天秘境与至尊道场"],["SP-WM-HUOSANG","E2",3,65,"罪州·火桑林"],["SP-WM-TIANREN","E2",3,65,"天人族天之城"],["SP-WM-XIANDIAN","E2",3,65,"上界仙殿青铜古宫"],["SP-WM-TIANXIAN-ACAD","E2",3,65,"天仙书院与补天截天道场"],["SP-WM-XIANGU","E2",2,55,"仙古遗地·三千气泡小世界"],["SP-WM-HEIYUAN","E2",3,71,"仙古黑渊与染血黑色古船"],["SP-WM-JIUTIAN","E2",1,55,"残破九天总览（无量天/大赤天/清微天/禹余天）"],["SP-WM-TIANSHEN-ACAD","E2",2,73,"无量天·天神书院与三院会武场"],["SP-WM-WANGJIA","E2",3,73,"长生王家与金家祖地"],["SP-WM-CHITIANG","E2",3,73,"大赤天边疆古战场"],["SP-WM-TAICHU","E2",3,73,"九天生命禁区（禁区之主道场）"],["SP-WM-BIANGUAN","E2",1,55,"边荒帝关与大漠瀚海"],["SP-WM-ZANGDI","E2",2,78,"边荒地下·黄金葬地与葬渊"],["SP-WM-YIYU","E2",1,55,"异域不朽山与帝族古地"],["SP-WM-XIANYU","E2",1,55,"仙域盘王城与敖晟三王道场"],["SP-WM-JIEHAI","E2",1,55,"界海与堤坝世界"],["SP-WM-ZHONGJI","E2",2,82,"终极古地与上苍裂隙"],["SP-WM-MOLINGHU","E2",3,56,"荒域·魔灵湖"],["SP-WM-YAODU","E2",3,56,"石国·药都丹城"],["SP-WM-ZULUSHUYUAN","E2",3,56,"荒域·逐鹿书院"],["SP-WM-XILING","E2",3,56,"西陵兽山与百族古林"],["SP-WM-TIANZHOU","E2",2,65,"天州与无人区边缘"],["SP-WM-MOZHOU","E2",3,65,"魔州与火州古矿"],["SP-WM-MINGTU","E2",3,65,"上界冥土死城"],["SP-WM-WUXINGZHOU","E2",3,65,"五行州与不老天尊本山"],["SP-WM-QINGWEITIAN","E2",3,73,"清微天与禹余天遗迹"],["SP-WM-SHENGYUAN","E2",3,73,"仙院与圣院秘境"],["SP-WM-TIANYUAN","E2",3,78,"天渊法则海与原始帝城"],["SP-WM-LEIDIAN-ABYSS","E2",3,78,"边荒雷电深渊与黑祸前哨"],["SP-WM-TIANTING","E2",2,55,"乱古石昊天庭（石村净土升维）"],["SP-WM-TIME-RIVER","E2",3,83,"界海岁月长河断流处"],["SP-SX-COSMOS","E8",0,-1,"圣墟阴阳两界与上苍高原总星盘"],["SP-SX-EARTH","E8",1,98,"复苏地球（小阴间第十一古星）"],["SP-SX-KUNLUN","E8",3,99,"地球·青铜昆仑与万神之乡"],["SP-SX-TAISHAN","E8",3,99,"地球·泰山封禅台"],["SP-SX-LONGHUSHAN","E8",3,99,"龙虎山、嵩山与普陀名山群"],["SP-SX-PENGLAI","E8",3,99,"地球·东海蓬莱与龙宫秘境"],["SP-SX-SHUNCHANG","E8",3,99,"太行山与顺天城大本营"],["SP-SX-XIAOYIN","E8",1,98,"小阴间星海与星路试炼场"],["SP-SX-DAMENG","E8",2,105,"大梦净土"],["SP-SX-XILIN-STAR","E8",3,105,"西林族母星与幽冥天神星域"],["SP-SX-YAZIAN","E8",3,105,"亚仙族母星与不灭山"],["SP-SX-LUNHUI","E8",1,98,"大渊与古老轮回路（石磨盘/轮回洞）"],["SP-SX-DAYIN","E8",2,98,"异域第一禁地（大阴间旧图）"],["SP-SX-YANGJIAN","E8",1,98,"阳间百州总览（夏州/雍州/瞻州/贺州）"],["SP-SX-FIRSTMT","E8",2,111,"夏州·天下第一山"],["SP-SX-BAIZU-WAR","E8",2,111,"百族战场（第一名山撞第四禁地）"],["SP-SX-TAIWU-MOUNT","E8",3,111,"瞻州·太武天尊道场与武疯子祖山"],["SP-SX-TONGTIAN-FALL","E8",3,111,"阳间·通天仙瀑与三方会盟台"],["SP-SX-HUNHE","E8",2,98,"诡异支脉之一·魂河"],["SP-SX-GUDIFU","E8",2,98,"诡异支脉之二·古地府"],["SP-SX-SIJIFUTU","E8",2,98,"诡异支脉之三·四极浮土"],["SP-SX-ZANGKENG","E8",2,98,"诡异支脉之四·天帝葬坑"],["SP-SX-SHANGCANG","E8",1,98,"上苍之上与堕落道祖界域"],["SP-SX-GAOYUAN","E8",1,98,"高原厄土尽头（古棺绝域）"],["SP-SX-JIANGNING","E8",3,99,"江宁城与天神生物驻地"],["SP-SX-SHUANGZIFENG","E8",3,99,"终南山、武当与玉虚宫旧址"],["SP-SX-MOON-RUIN","E8",3,99,"月球广寒遗迹与外空圣人锁链"],["SP-SX-SHISHEN-MOUNT","E8",3,105,"尸族、机械族与灵族星路关隘"],["SP-SX-BIXI-VALLEY","E8",3,105,"炼神渊与地球流亡遗族星"],["SP-SX-YONGZHOU","E8",2,111,"阳间雍州·周族与黎龘旧窟"],["SP-SX-HEZHOU","E8",2,111,"阳间贺州与佛道恒族祖庭"],["SP-SX-LONGWO","E8",3,111,"龙窝、天师坛与堕落仙王族栖地"],["SP-SX-SHIGUAN-SPACE","E8",3,112,"三颗种子破土净土与楚风天庭新址"],["SP-SX-TIME-FORK","E8",3,120,"荒天帝时光岔路与两界轮回桥"],["SP-SX-DUOLUO-ALTAR","E8",3,120,"上苍堕落道祖祭坛"],["SP-SX-EARTH-REBORN","E8",3,99,"地球本源古胎（终章重塑旧秘地）"],["SP-DL-GUJIE","E0",1,-1,"帝落原初诸古界"],["SP-DL-DIBA","E0",1,-1,"帝落界海初筑堤坝"],["SP-DL-JIEHAI","E0",1,-1,"原始界海（黑船与烂木箱漂流带）"],["SP-DL-BIAN","E0",2,136,"界海彼岸四帝疆域"],["SP-DL-ZHONGJI","E0",3,137,"帝落终极古地外围禁垣"],["SP-XG-9T10D","E1",1,-1,"仙古完整九天十地"],["SP-XG-XIANMEN","E1",1,139,"敞开的仙域青铜巨门"],["SP-XG-ZAOCHUA","E1",2,139,"仙古造化地与祖祭灵道场"],["SP-XG-WANGCHENG","E1",2,139,"无终王城与六道轮回王城"],["SP-XG-SHIXIONG","E1",2,139,"太古十凶祖巢（真龙/凰/鲲鹏/雷帝巢）"],["SP-XG-BIANGUAN","E1",1,139,"仙古边荒主战场"],["SP-SH-TIANTING","E3",1,-1,"神话帝尊古天庭（南天门盛貌）"],["SP-SH-JIUZUN","E3",1,-1,"九大天尊道场星域"],["SP-SH-KUNLUN","E3",2,145,"神话昆仑炼鼎祖阵（洪荒古星）"],["SP-SH-ZANGXIAN","E3",2,145,"神话葬仙星（第二献祭阵眼）"],["SP-SH-MINGTU","E3",2,146,"渡劫天尊考源地与初创冥土"],["SP-SH-FENGGU","E3",3,145,"五色仙凰坠凡谷"],["SP-TG-BEIDOU","E4",1,-1,"太古万族皇朝并立之北斗"],["SP-TG-ZIWEI","E4",1,-1,"紫微汤谷·太阳圣皇祖庭与太阴人皇殿"],["SP-TG-FEIXIAN","E4",1,-1,"不死天皇万族信仰神庭"],["SP-TG-SHENCAN","E4",2,151,"太古神蚕岭仙宫"],["SP-TG-DOUZHAN","E4",2,151,"斗战圣猿皇山与劈仙断崖"],["SP-TG-BUSI-DARK","E4",3,151,"太古不死山与太初封源深渊"],["SP-HG-BEIDOU","E5",1,-1,"荒古人族鼎盛之北斗"],["SP-HG-YUHUA","E5",2,157,"荒古中州·鼎盛羽化神朝天坛"],["SP-HG-NANCUN","E5",3,157,"南岭寒微山村与天帝山初址"],["SP-HG-YAOCHI-HENGYU","E5",2,157,"荒古瑶池西皇宫与恒宇火域台"],["SP-HG-XUKONG-WAR","E5",2,157,"虚空大帝喋血不死山古战场"],["SP-HG-ZISHAN","E5",2,157,"荒古紫山无始道台与截断圣崖"],["SP-HG-XIMO","E5",1,157,"荒古西漠·阿弥陀佛须弥极盛佛国"],["SP-HG-GULU","E5",1,-1,"荒古百帝争鸣星空试炼路"],["SP-DC-EARTH","E7",1,-1,"断层期·上古全盛地球（第十一古星）"],["SP-DC-LUNHUI","E7",1,-1,"初裂大渊与新建轮回路石磨盘"],["SP-DC-YANGJIAN","E7",1,-1,"断层期·初定阳间百州与名山争霸"],["SP-DC-FIRSTMT","E7",2,167,"夏州残破第一山留守营"],["SP-DC-SHANGCANG-RIFT","E7",1,-1,"深层古史与上苍远征前线裂口"],["SP-DC-KUNLUN-SEAL","E7",3,165,"后文明折叠前夜之青铜昆仑"]],
};
/*__ZT_DATA_END__*/

const ERAS = DATA.eras.map((a) => ({ id: a[0], code: a[1], book: a[2], name: a[3], sys: a[4], skin: a[5], sum: a[6] }));
const ERA_BY = Object.fromEntries(ERAS.map((e) => [e.id, e]));
const VOLS = DATA.vols.map((a) => ({ id: a[0], era: a[1], title: a[2] }));
const VOL_BY = Object.fromEntries(VOLS.map((v) => [v.id, v]));
const ACTS = DATA.acts.map((a, i) => ({
  i, id: a[0], vol: a[1], era: (VOL_BY[a[1]] || {}).era || '', title: a[2], first: a[3], last: a[4],
  scene: a[5], rumor: a[6], pts: [a[7], a[8]], mid: a[9], loc: a[10],
}));
const SEC_TITLE = Object.fromEntries(DATA.secs);
const ROSTER = DATA.roster.map((a, i) => ({
  i, name: a[0], era: a[1], tier: a[2], roleId: a[3], aliases: a[4] ? a[4].split('|') : [], camp: a[5],
  race: a[6], blood: a[7], phys: a[8], realm: a[9], rank: a[10], adult: a[11], variants: a[12] ? a[12].split('|') : [], lastChapter:a[13],
}));
const FAMS = DATA.fams;
const RACES = DATA.races.map((a) => ({ name: a[0], fam: FAMS[a[1]], trait: a[2], life: a[3] }));
const BLOODS = DATA.bloods.map((s) => ({ sys: s[0], list: s[1].map((b) => ({ name: b[0], grade: b[1], res: b[2], shackle: b[3] })) }));
const PHYS = DATA.phys.map((a) => ({ name: a[0], cat: a[1], ca: a[2], cb: a[3], trait: a[4], shackle: a[5] }));
const LUCK = DATA.luck.map((a) => ({
  id: a[0], tier: a[1], eraScope: a[2] || 'ALL', name: a[3], sum: a[4], cond: a[5], target: a[6] || '', years: a[7] || 0,
}));
const LUCK_BY = Object.fromEntries(LUCK.map((l) => [l.id, l]));
const LUCK_BY_NAME = Object.fromEntries(LUCK.map((l) => [l.name, l]));
const META_TARGETS = Object.fromEntries((DATA.metaTargets || []).map((a) => [a[0], { name: a[0], tier: a[1], sum: a[2], terminal: a[3] !== 0 }]));
// 备注里「（严禁误称…）」这类写给作者看的告诫不进界面、不进变量，免得反把错称带给模型
const ITEMS = DATA.items.map((a) => ({ id: a[0], era: a[1], name: a[2], excl: a[3] ? '可共参秘术载体' : '唯一实体', shield: a[4], holder: a[5], ref: a[6], note: String(a[7]).replace(/（严禁[^）]*）/g, '') }));
const ITEM_BY = Object.fromEntries(ITEMS.map((t) => [t.id, t]));
const NINE = DATA.nine.map((a) => ({ key: a[0], domain: a[1], founder: a[2], ref: a[3] }));
const TEN = DATA.ten;
const DOMAINS = DATA.domains;
const ATLAS = DATA.atlas.map((a, i) => ({ i, id: a[0], era: a[1], zoom: a[2], parent: a[3], name: a[4] }));

/* ════════════════════════ 2. 手写规格表（出处：设定集 01 / 03 / 04 / 08） ════════════════════════ */

const ERA_EXT = {
  E0: { law: '原始骨文创法路', env: '尚无成熟的仙种法与五秘境法。万灵观天地原始骨文与《原始真解》源流，自辟气血洞天雏形。', figs: '尸骸仙帝、脚印准仙帝', span: '《完美》回溯 · 古史三幕', lad: 'gw' },
  E1: { law: '三道仙气合仙种法', env: '九天完整，仙域门开，长生物质充沛。于虚道境修出三道仙气，融合天地无瑕奇种冲击仙道。', figs: '无终仙王、六道轮回仙王、祖祭灵、太古十凶', span: '《完美》前史回溯 · 古史四幕', lad: 'wm' },
  E2: { law: '乱古今世法 + 以身为种', env: '下界六境至上界神道八境。石昊走通不假外物的以身为种，末法时期完善人体五大秘境。', figs: '石昊、柳神、火灵儿、云曦、清漪、孟天正、曹雨生', span: '《完美世界》全书 · 十卷', lad: 'wm' },
  E3: { law: '上古五秘境法 + 九秘源流', env: '五秘境成为主流，九大天尊创古经与九秘，没有后荒古的末法压制。', figs: '帝尊、川英、九大天尊', span: '《遮天》上古史 · 古史四幕', lad: 'zt', top: '天尊' },
  E4: { law: '古皇血脉返祖法 + 双皇真经', env: '万族看重古皇血脉返祖蜕变，五秘境与肉身血脉同修；人族习《太阳真经》《太阴真经》。', figs: '不死天皇、太阳圣皇、太阴人皇、斗战圣皇', span: '《遮天》上古史 · 古史四幕', lad: 'zt', top: '古皇' },
  E5: { law: '无诅咒荒古五秘境法', env: '人族帝经兴盛。此时圣体没有四极与大成的大道诅咒，要等青帝证道后天地剧变才降下。', figs: '狠人大帝、无始大帝、虚空大帝、恒宇大帝、西皇母、青帝', span: '《遮天》上古史 · 古史五幕', lad: 'zt', top: '大帝' },
  E6: { law: '破诅咒五秘境法 + 红尘仙路', env: '万道压制加重，圣体有四极与大成两道天堑；仙路断绝，修士以多世逆活冲击红尘仙。', figs: '叶凡、狠人大帝、无始大帝、段德、黑皇、庞博、姬紫月', span: '《遮天》全书 · 十卷', lad: 'zt', top: '大帝' },
  E7: { law: '上古全盛呼吸法 + 阳间混元路', env: '上古地球通行完整呼吸法与神级场域；阳间百州走神级、神王、天尊、混元大能到究极的进化路。', figs: '妖妖、九道一、腐尸、狗皇、黎龘、武疯子', span: '《遮天》后至《圣墟》前 · 断层四幕', lad: 'sx' },
  E8: { law: '后文明花粉路 + 场域融身新法', env: '借异果花粉撕裂枷锁起步，后期须避开大宇级腐烂畸变，以场域融肉身踏入路尽。', figs: '楚风、妖妖、林诺依、周曦、九道一', span: '《圣墟》全书 · 十卷', lad: 'sx' },
};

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
// 保存旧草稿所用的境界名称，选项的战力与寿元由同一份二十阶规则生成。
const openingRealmNames = {
  gw: '气血洞天雏形 骨文列阵 古界尊王 真仙 仙王 准仙帝 仙帝 极尽升华',
  wm: '搬血 洞天 化灵 铭纹 列阵 尊者 神火 真一 圣祭 天神 虚道 斩我 遁一 至尊 真仙 仙王 准仙帝 仙帝 极尽升华',
  zt: '轮海·苦海 轮海·命泉 轮海·神桥 轮海·彼岸 道宫 四极 化龙 仙台一层（半步大能） 仙台二层（圣主） 仙台三层（斩道王者） 半圣 远古圣人 圣人王 大圣 准帝 另类成道 大帝 红尘仙 仙王 准仙帝 仙帝 极尽升华',
  sx: '觉醒 枷锁 逍遥 观想 餐霞 塑形 金身 亚圣 圣者 映照诸天 阳间神级 神王 阳间天尊 阳间大能（混元） 大宇级／究极境 真仙 仙王 道祖境 路尽级 极尽升华'
};
const LADDERS = Object.fromEntries(Object.entries(openingRealmNames).map(([series,names])=>[series,names.split(' ').map(name=>{
  const info = realmInfo(name,{gw:'原始骨文',wm:'乱古',zt:'遮天',sx:'花粉'}[series]);
  return [name,info.tierName,info.life];
})]));
const tierName = tier => ({ S:'天命主脉', A:'当世名宿', B:'红尘群像' }[tier] || '红尘群像');

// [经文名, 当世可得的纪元, 备注]
const SCRIPTURES = [
  ['《原始真解》', 'E0E1E2', '万灵原始符文的源流；神引篇骨块是唯一实体'],
  ['三道仙气法', 'E1E2', '虚道境修出三道仙气'],
  ['柳神法', 'E1E2', ''],
  ['六道轮回天功', 'E1E2', ''],
  ['《不灭经》', 'E2', '铸不灭金身'],
  ['以身为种法', 'E2', '不假外物，孟天正力挺石昊走通（完美世界第1257章）'],
  ['《道经》轮海卷', 'E3E4E5E6', '轮海秘境最强一卷'],
  ['《太阳真经》', 'E4E5E6', '至刚至阳'],
  ['《太阴真经》', 'E4E5E6', '可与太阳真经阴阳共济'],
  ['《西皇经》道宫卷', 'E5E6', '道宫秘境最强一卷'],
  ['《恒宇经》四极卷', 'E5E6', '四极秘境最强一卷'],
  ['《太皇经》化龙卷', 'E5E6', '化龙秘境最强一卷'],
  ['《吞天魔功》', 'E5E6', '狠人大帝以凡体所创'],
  ['《无始经》', 'E5E6', '紫山石壁所刻'],
  ['《源天书》', 'E6', '紫山银书母本是可共参载体'],
  ['盗引呼吸法', 'E7E8', '黄牛所传'],
  ['大雷音呼吸法', 'E7E8', ''],
  ['七宝妙术', 'E8', ''],
  ['《场域天书》', 'E7E8', '残卷母本是可共参载体'],
];

const CORES = [
  { name: '红尘争渡', art: __ztArt("core-01"), focus: '微末崛起，同辈百战争锋，踏星空古路或三千州登顶', track: '争渡锋芒、道心圆满度', eras: 'E2 E5 E6 E8' },
  { name: '诸天万道', art: __ztArt("core-02"), focus: '观原始骨文，融百家帝经自创母经，推演源天与场域极境', track: '自创母经卷数、万道共鸣率', eras: 'E0 E1 E3 E7' },
  { name: '黑暗动乱', art: __ztArt("core-03"), focus: '边荒帝关与魂河悲壮死战，平定禁区，或执掌禁区落子', track: '苍生薪火值、禁区威慑度', eras: 'E1 E4 E5 E6 E8' },
  { name: '逆活证道', art: __ztArt("core-04"), focus: '寿元干枯压迫，晚年斩去旧躯蜕变，冲击红尘仙', track: '当前蜕变世数、生机枯荣态', eras: 'E3 E4 E5 E6' },
  { name: '凡尘微光', art: __ztArt("core-05"), focus: '仙凡寿元错位下的故人亲眷守护与原著意难平救赎', track: '红尘羁绊缕、遗憾消解度', eras: 'E2 E5 E6 E8' },
  { name: '万古孤旅', art: __ztArt("core-06"), focus: '自封仙源横跨百万年纪元更迭，醒来故友皆成古史黄土', track: '跨世沧桑印、故人遗愿表', eras: '跨纪元封源局' },
  { name: '道统传薪', art: __ztArt("core-07"), focus: '立圣地、书院、天庭或第一山，收徒授法与多代换代', track: '道统品阶、气运昌隆度', eras: '全纪元通用' },
  { name: '岁月棋局', art: __ztArt("core-08"), focus: '执石罐与欺天阵纹隐于幕后，在超脱注视边缘布局万古', track: '天机遮蔽率、暗棋落子数', eras: 'E3 E5 E6 E7 E8' },
  { name: '源天寻龙', art: __ztArt("core-09"), focus: '寻龙点穴、圣城石坊切涨奇石、探太初古矿、破红毛厄变', track: '源术品阶、切涨奇珍数', eras: 'E5 E6 E7 E8' },
  { name: '红尘逍遥', art: __ztArt("core-10"), focus: '游历九天十地山川古城，把酒茶肆风闻，点化有缘不恋权柄', track: '红尘阅历度、佳酿奇闻录', eras: '全纪元通用' },
  { name: '禁区弈天', art: __ztArt("core-11"), focus: '周旋七大禁区与诡异支脉之间，以筹码制衡巨头、渊边执棋', track: '禁区暗契数、破局筹码值', eras: 'E4 E5 E6 E7 E8' },
  { name: '诸王并起', art: __ztArt("core-12"), focus: '黄金大世群雄逐鹿，会战古代怪胎、帝子皇女与十冠王', track: '交锋天骄数、战功威望值', eras: 'E1 E2 E5 E6 E8' },
];
const CORE_NUMS = ['壹', '贰', '叁', '肆', '伍', '陆', '柒', '捌', '玖', '拾', '拾壹', '拾贰'];

// 名称与 src/scripts/extensions/遮天扩展包.js 注册名完全一致；四大法脉 + 无字天书
const GF_LINEAGES = ['全部', '天机推演', '造化熔炼', '破限篡改', '跨世布局', '自定义'];
const GFS = [
  { id: 'gf-01', lineage: '天机推演', name: '万古未来模拟器', art: __ztArt("gf-01"), sum: '耗百斤纯净源推演未来三分支，三选一固化修为、经文或避劫词条。' },
  { id: 'gf-02', lineage: '天机推演', name: '源天寻龙鉴', art: __ztArt("gf-02"), sum: '感应奇石切涨率、古矿源眼与大墓生门，累积寻龙脉感与纯净源。' },
  { id: 'gf-03', lineage: '天机推演', name: '天机因果账簿', art: __ztArt("gf-03"), sum: '量化改命收益、原著人物死劫预警与超脱禁忌注视反噬风险。' },
  { id: 'gf-04', lineage: '天机推演', name: '周天星斗推演盘', art: __ztArt("gf-04"), sum: '积攒推演点数补全残缺古经、拆解杀阵阵眼并推进自创母经。' },
  { id: 'gf-05', lineage: '天机推演', name: '大梦万古轮回镜', art: __ztArt("gf-05"), sum: '梦入古史碎片历练道心，零现实骨龄消耗带回古法秘术感悟。' },
  { id: 'gf-06', lineage: '造化熔炼', name: '天机轮盘抽奖', art: __ztArt("gf-06"), sum: '凡道/圣道/极道三阶保底轮盘，支持单抽与五连，绝不混入25件唯一重宝。' },
  { id: 'gf-07', lineage: '造化熔炼', name: '大道造化熔炉', art: __ztArt("gf-07"), sum: '投入废器残片或杂血残卷三足鼎提纯，炼出高阶宝液、母经残页与仙金胚。' },
  { id: 'gf-08', lineage: '造化熔炼', name: '昆仑仙珍百草园', art: __ztArt("gf-08"), sum: '随身灵泉加速药田，播种灵药与神药枝叶，按经年或灵泉催熟收丹果。' },
  { id: 'gf-09', lineage: '造化熔炼', name: '万古名场面天道打卡', art: __ztArt("gf-09"), sum: '亲历或改写九大纪元标志性名场面幕次，领取专属道果铭刻与源石。' },
  { id: 'gf-10', lineage: '造化熔炼', name: '诸天奇珍暗拍行', art: __ztArt("gf-10"), sum: '每幕刷新跨星域黑市奇珍，以纯净源竞拍珍料或寄售冗余行囊物。' },
  { id: 'gf-11', lineage: '破限篡改', name: '道果破限加点', art: __ztArt("gf-11"), sum: '战后攒道韵点，定向灌注单秘境极境、源术场域、秘术重数与血脉浓度。' },
  { id: 'gf-12', lineage: '破限篡改', name: '天命词条掠夺与赐福', art: __ztArt("gf-12"), sum: '击败宿敌剥离词条入己盘，或将多余良运赐福予道侣与门徒。' },
  { id: 'gf-13', lineage: '破限篡改', name: '万道顿悟菩提台', art: __ztArt("gf-13"), sum: '开启三倍顿悟台，观战交手逆推偷师敌方宝术与神话九秘。' },
  { id: 'gf-14', lineage: '破限篡改', name: '斩尸涅槃蜕变炉', art: __ztArt("gf-14"), sum: '剥离折仙咒、道伤与晚年腐血，提前孕育下一世完美道胎。' },
  { id: 'gf-15', lineage: '破限篡改', name: '诸天法相共鸣碑', art: __ztArt("gf-15"), sum: '熔铸多种异象、十凶宝术或跨系法则，凝为唯一复合法相拔高爆发。' },
  { id: 'gf-16', lineage: '破限篡改', name: '红尘百炼心魔劫台', art: __ztArt("gf-16"), sum: '识海召唤荒、叶凡、无始、狠人等同境少年烙印死战，首通破极境。' },
  { id: 'gf-17', lineage: '跨世布局', name: '诸天岁月映照群', art: __ztArt("gf-17"), sum: '跨九大纪元铜碑传音群，带防终章剧透锁，与诸世先贤故友论道互助。' },
  { id: 'gf-18', lineage: '跨世布局', name: '岁月道果化身', art: __ztArt("gf-18"), sum: '分化独立马甲次身探禁区、修异法，陨落不伤本尊且收回悟道反哺。' },
  { id: 'gf-19', lineage: '跨世布局', name: '天庭封神敕令榜', art: __ztArt("gf-19"), sum: '册封道侣与追随者天庭神职，共享气运加成并危急时隔空借力降神。' },
  { id: 'gf-20', lineage: '跨世布局', name: '护道残魂寄宿戒', art: __ztArt("gf-20"), sum: '自选上古剑仙或女仙残魂随行指点迷津，绝境可燃魂代挡死劫一次。' },
  { id: 'gf-21', lineage: '跨世布局', name: '纪元信标锚点仪', art: __ztArt("gf-21"), sum: '本世埋藏后手密诏与源藏，待自封仙源或薪火换代跨世后高倍复利启封。' },
  { id: 'gf-22', lineage: '跨世布局', name: '众生愿力香火鼎', art: __ztArt("gf-22"), sum: '庇护苍生收集愿力，洗练业力、抵挡诡异侵蚀并凝练信仰念身。' },
  { id: 'gf-custom', lineage: '自定义', name: '无字天书·自定义金手指铸造台', art: __ztArt("gf-custom"), sum: '手写自定名称、消耗规则、核心机制与回报类型，走同一套变量核销底座。' },
];

const MINGPAN_TIERS = [
  { name: '苦修10', pts: 10, desc: '10 点 · 凡尘熬骨，步步搏命求生' },
  { name: '争渡18', pts: 18, desc: '18 点 · 标准黄金大世争渡平衡档' },
  { name: '天命30', pts: 30, desc: '30 点 · 底蕴深厚，天骄气象初显' },
  { name: '无限制自由沙盒', pts: Infinity, desc: '不限点数、不限槽位与彩阶数' },
];
const CALAMITY_LEVELS = [
  { name: '温情护道', desc: '放缓必死斩杀，绝境常留一线生机' },
  { name: '原著铁血', desc: '严格按战力档差与死劫倒计时推进' },
  { name: '绝境高压', desc: '敌方杀伐更猛，劫数与禁区反扑密集' },
];
const SOCIAL_HEATS = [
  { name: '清静独行', desc: '精简闲杂传书，聚焦独行破境问道' },
  { name: '天骄争鸣', desc: '常态同代天骄交锋与风云际会' },
  { name: '故友高频传书', desc: '故交与在场群像频繁神念传书互通动静' },
];
const LUCK_TENDENCIES = [
  { name: '稳健厚积', desc: '步步为营稳妥积累，少无端横祸' },
  { name: '奇险博弈', desc: '高风险高回报奇遇频发，机缘与危机并存' },
  { name: '诸世焦点', desc: '一举一动极易引动各方大教与禁区瞩目' },
];
const BUILD_PRESETS = [
  {
    name: '凡尘苦修',
    tag: '10点 · 铁血微光',
    desc: '低点起步、贴身肉搏，在仙凡错位间护住身边故人。',
    patch: { core: '凡尘微光', subCore: '', mingpanTier: '苦修10', calamityLevel: '原著铁血', socialHeat: '清静独行', luckTendency: '稳健厚积', intensity: '真实因果博弈', gfs: [] },
  },
  {
    name: '黄金争渡',
    tag: '18点 · 标准推荐',
    desc: '18点命盘平衡开局，配双经典天机金手指，重演大世争锋。',
    patch: { core: '红尘争渡', subCore: '', mingpanTier: '争渡18', calamityLevel: '原著铁血', socialHeat: '天骄争鸣', luckTendency: '奇险博弈', intensity: '真实因果博弈', gfs: ['天机轮盘抽奖', '万古未来模拟器'] },
  },
  {
    name: '圣体横推',
    tag: '30点 · 绝境高压',
    desc: '高点豪配、强敌环伺，靠破限加点与心魔劫台百战登顶。',
    patch: { core: '诸王并起', subCore: '红尘争渡', mingpanTier: '天命30', calamityLevel: '绝境高压', socialHeat: '天骄争鸣', luckTendency: '诸世焦点', intensity: '逆乱万古', gfs: ['道果破限加点', '万道顿悟菩提台', '红尘百炼心魔劫台'] },
  },
  {
    name: '幕后执棋',
    tag: '18点 · 暗棋布局',
    desc: '瞒天过海、化身外游，在禁区与大势缝隙间埋下跨世信标。',
    patch: { core: '岁月棋局', subCore: '禁区弈天', mingpanTier: '争渡18', calamityLevel: '原著铁血', socialHeat: '故友高频传书', luckTendency: '稳健厚积', intensity: '真实因果博弈', gfs: ['天机因果账簿', '岁月道果化身', '纪元信标锚点仪'] },
  },
  {
    name: '自由沙盒',
    tag: '∞无限 · 纵横诸天',
    desc: '解除点数、槽位与彩阶全部上限，四脉重宝随心搭配。',
    patch: { core: '诸天万道', subCore: '', mingpanTier: '无限制自由沙盒', calamityLevel: '温情护道', socialHeat: '故友高频传书', luckTendency: '奇险博弈', intensity: '逆乱万古', gfs: ['万古未来模拟器', '天机轮盘抽奖', '道果破限加点', '诸天岁月映照群'] },
  },
];

const ASTROLABE_ART = __ztArt("mingpan-astrolabe");
const TIER_ART = {
  白: __ztArt("tier-white"),
  黄: __ztArt("tier-yellow"),
  紫: __ztArt("tier-purple"),
  红: __ztArt("tier-red"),
  金: __ztArt("tier-gold"),
  彩: __ztArt("tier-color"),
  厄: __ztArt("tier-bane"),
  绝: __ztArt("tier-doom"),
};

const INTENSITY = [
  { name: '顺应大势', sum: '原著节点照常落位，主角在缝隙里争渡。改动多停在本篇之内。' },
  { name: '真实因果博弈', sum: '每次出手都按因果结算。改得动，但要付代价，也会起余波。' },
  { name: '逆乱万古', sum: '允许掀翻纪元级定数。超脱注视与禁区反扑同步加码。' },
];

const ENTRY_MODES = ['本世原生', '道果封存重修', '法则投影涉世', '保留高位格真身', '轮回转世'];
const ITEM_FORMS = ['整器', '残片', '整株', '种子', '果实', '药液', '孤本载体', '消耗品'];

// 设定集 03 给出的八款原著苦海色泽
const SEA_COLORS = [
  ['璀璨金黄', '#E9B93C', '#8E5F0E'],
  ['妖异深紫', '#8E44C9', '#3D1466'],
  ['青碧生机', '#2FB88A', '#0B5E49'],
  ['碧海银月', '#5FB6E0', '#1B4C86'],
  ['大日赤金', '#F08A2C', '#A3341A'],
  ['幽邃玄黑·清冷月华', '#C9D3DE', '#1A2028'],
  ['灰蒙雾霭', '#9AA3AC', '#4A525A'],
  ['九彩仙霞', '#F2A7C8', '#5BB6D9'],
];

// 契约 §3：底色 / 字色 / 主色 / 辅色
const SKINS = [
  { id: 'tongguan', name: '三世铜棺', dark: true, bg: '#080C0E', ink: '#E6E0D4', main: '#3B7A6C', sub: '#C89B40', note: '绿铜锈 · 暗金' },
  { id: 'muqi', name: '玄黄母气', dark: true, bg: '#100D09', ink: '#F2EAD8', main: '#D4A24C', sub: '#B83328', note: '皇金 · 朱红' },
  { id: 'zhuofeng', name: '太玄拙峰', dark: false, bg: '#EFE9DC', ink: '#1C1B18', main: '#3F6246', sub: '#8A5A2B', note: '松翠 · 檀褐' },
  { id: 'baiyi', name: '荒古白衣', dark: false, bg: '#F7F6F4', ink: '#22252A', main: '#9E2B25', sub: '#6A7B8A', note: '鬼脸红 · 寒铁' },
  { id: 'dahuang', name: '大荒兽骨', dark: true, bg: '#130E0A', ink: '#EDE3D2', main: '#D97B29', sub: '#8BC34A', note: '兽火橙 · 柳翠' },
  { id: 'shiguan', name: '昆仑石罐', dark: true, bg: '#0A1017', ink: '#DCE6F0', main: '#4CA6E8', sub: '#2FA87E', note: '彼岸蓝 · 幽翠' },
];
const SKIN_BY = Object.fromEntries(SKINS.map((s) => [s.id, s]));

const TIERS = ['白', '黄', '紫', '红', '金', '彩', '厄', '绝'];
// 祥瑞耗点为正；凶劫为负，即反补点数
const TIER_COST = { 白: 1, 黄: 2, 紫: 4, 红: 6, 金: 9, 彩: 13, 厄: -5, 绝: -8 };
const TIER_HUE = { 白: '#B8B8B0', 黄: '#C9A227', 紫: '#8E5BC2', 红: '#C8463A', 金: '#E0B040', 彩: '#4FB3C8', 厄: '#7A6A58', 绝: '#5B1F1F' };
const LUCK_BASE = 18;
const LUCK_MAX = 8;
const LUCK_MAX_CAI = 2;
const LUCK_MAX_BANE = 3;

const STEPS = [
  { key: 'era', t: '择纪', gua: '111', lead: '九个纪元全部开放。先定生在哪一世，当世修什么法也就随之定下。' },
  { key: 'time', t: '时点', gua: '110', lead: '挑一幕入场。这里只给开场处境与坊间风声，后面怎么走由你与因果去定。' },
  { key: 'core', t: '叙事核心', gua: '101', lead: '十二核心任择主副，也可手写自定母题。世界书按所选核心实时开关设定。' },
  { key: 'role', t: '道身与种族', gua: '100', lead: '接管一位原著人物，或自己立一个人。种族、血脉、体质是三件事，分开写。' },
  { key: 'blood', t: '血脉与体质', gua: '011', lead: '血脉看先祖，体质看肉身与大道如何交感。两者都可以照原著选，也可以整段手写。' },
  { key: 'luck', t: '天书命盘', gua: '010', lead: '二百一十六条诸天命格，亦可手写无字命简。点数与槽位随档位与起步境界动态变动。' },
  { key: 'cult', t: '秘境与古器', gua: '001', lead: '按当世通行法定起始境界，再带上经文、秘术与随身之物。' },
  { key: 'fate', t: '命数与落笔', gua: '000', lead: '可一键套用流派配装，校准天道四法则与廿三款金手指。落笔后，0 楼收为只读拓片。' },
];

const MENU = [
  { k: 'new', no: '壹', t: '登坛入世', s: '上五色祭坛，八步立下道籍' },
  { k: 'resume', no: '贰', t: '续刻道籍', s: '接着上回没落笔的草稿往下写' },
  { k: 'arch', no: '叁', t: '岁月道果', s: '三十槽存档，可跨聊天读取与导入导出' },
  { k: 'tools', no: '肆', t: '圣物换肤与自检', s: '六款圣物皮肤，查世界书与各脚本是否就绪' },
];

// 契约外补充的非唯一随身物（设定集 03：三世铜棺残片遮蔽三重）
const EXTRA_ITEMS = [
  { id: 'ZT-RELIC-TONGGUAN-FRAG', name: '三世铜棺残片', shield: 3, form: '残片', grade: '原初古器残片', note: '棺椁剥落的一角青铜，带原初纹理。遮蔽天机三重。' },
];

// 幼态关键词：命中即锁骨龄未成年（设定集 04 · 五 · 5）
const YOUNG_RE = /小囡囡|小不点|奶娃|幼年|幼童|稚童|小道士|映晓晓|小石头|小紫|玉兔/;

const SURNAMES = ['陆', '沈', '顾', '秦', '苏', '温', '裴', '燕', '谢', '宁', '姜', '楚', '季', '穆', '商', '柳', '白', '洛', '钟', '荀', '晏', '祁', '闻人', '南宫'];
const GIVEN = ['照夜', '怀朴', '行舟', '观澜', '砚', '拙', '守一', '青崖', '知白', '渡', '听雪', '问樵', '长庚', '无咎', '栖迟', '见山', '折苇', '归藏', '未央', '挽星', '阿蘅', '照临', '不器', '松年'];

/* ════════════════════════ 3. 通用工具 ════════════════════════ */

const SVGNS = 'http://www.w3.org/2000/svg';

const openingLabel = value=>formatSceneText(value,id=>ROSTER.find(r=>r.roleId===id)?.name);
function append(el, kids) {
  for (const k of kids) {
    if (k == null || k === false || k === true) continue;
    if (Array.isArray(k)) append(el, k);
    else el.appendChild(typeof k === 'object' && k.nodeType ? k : D.createTextNode(openingLabel(k)));
  }
  return el;
}

/** 建 DOM 节点。文本只走 text / 文本子节点，从不解析 HTML。 */
function h(tag, props, ...kids) {
  const el = D.createElement(tag);
  if (props) {
    for (const k in props) {
      const v = props[k];
      if (v == null || v === false) continue;
      if (k === 'class') el.className = v;
      else if (k === 'text') el.textContent = openingLabel(v);
      else if (k === 'title' || k === 'aria-label') el.setAttribute(k,openingLabel(v));
      else if ((k === 'src' || k === 'href') && LOCAL_ART_EDITION && localArtUI.bind(el, v, k)) continue;
      else if (k === 'style') { for (const s in v) if (v[s] != null) el.style.setProperty(s.replace(/[A-Z]/g, c => '-' + c.toLowerCase()), LOCAL_ART_EDITION ? localArtUI.css(String(v[s])) : String(v[s])); }
      else if (k === 'value') el.value = v;
      else if (k === 'checked' || k === 'disabled' || k === 'readOnly' || k === 'selected') el[k] = !!v;
      else if (k.charCodeAt(0) === 111 && k.charCodeAt(1) === 110 && typeof v === 'function') el.addEventListener(k.slice(2), v);
      else el.setAttribute(k, v === true ? '' : String(v));
    }
  }
  return append(el, kids);
}

/** 建 SVG 节点，属性值全部来自本文件常量或数值计算。 */
function S(tag, attrs, ...kids) {
  const el = D.createElementNS(SVGNS, tag);
  if (attrs) for (const k in attrs) if (attrs[k] != null) el.setAttribute(k, String(attrs[k]));
  return append(el, kids);
}

const clone = (o) => (o == null ? o : JSON.parse(JSON.stringify(o)));
const cut = (s, n) => { const t = String(s == null ? '' : s).replace(/\s+/g, ' ').trim(); return t.length > n ? t.slice(0, n) : t; };
const num = (v, d = 0) => { const n = Number(v); return Number.isFinite(n) ? n : d; };
const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
const errMsg = (e) => cut((e && (e.message || e.name)) || String(e), 90);
const isObj = (o) => !!o && typeof o === 'object' && !Array.isArray(o);
const pad = (n, w) => String(n).padStart(w, '0');

function hash32(str) {
  let x = 0x811c9dc5;
  for (let i = 0; i < str.length; i++) { x ^= str.charCodeAt(i); x = Math.imul(x, 0x01000193); }
  return x >>> 0;
}

function rngOf(seed) {
  let a = (seed >>> 0) || 1;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const hex2 = (hx) => { const m = /^#?([0-9a-f]{6})$/i.exec(String(hx)); const n = m ? parseInt(m[1], 16) : 0; return [(n >> 16) & 255, (n >> 8) & 255, n & 255]; };
const mix = (a, b, t) => { const A = hex2(a), B = hex2(b); return '#' + A.map((v, i) => pad(Math.round(v + (B[i] - v) * t).toString(16), 2)).join(''); };
const rgba = (hx, al) => { const c = hex2(hx); return 'rgba(' + c[0] + ',' + c[1] + ',' + c[2] + ',' + al + ')'; };
const isHex = (s) => /^#[0-9a-f]{6}$/i.test(String(s));
const lum = (hx) => {
  const c = hex2(hx).map((v) => { const x = v / 255; return x <= 0.03928 ? x / 12.92 : Math.pow((x + 0.055) / 1.055, 2.4); });
  return 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2];
};

/* 清理登记：挂到 W / D 上的监听、定时器、帧回调、观察器，destroy 时全部收回 */
const disposers = [];
const timers = new Set();
const frames = new Set();
function on(target, type, fn, opt) {
  if (!target || !target.addEventListener) return;
  target.addEventListener(type, fn, opt);
  disposers.push(() => { try { target.removeEventListener(type, fn, opt); } catch (_) {} });
}
function later(fn, ms) {
  const id = W.setTimeout(() => { timers.delete(id); try { fn(); } catch (e) { warn(e); } }, ms);
  timers.add(id);
  return id;
}
function unlater(id) { if (id != null) { W.clearTimeout(id); timers.delete(id); } }
function raf(fn) {
  const cb = () => { frames.delete(id); try { fn(); } catch (e) { warn(e); } };
  // 必须以 W. 方法形式调用，拆出来单独调会报 Illegal invocation
  const id = W.requestAnimationFrame ? W.requestAnimationFrame(cb) : W.setTimeout(cb, 16);
  frames.add(id);
  return id;
}
function warn(e) { try { console.warn('[遮天开局]', e); } catch (_) {} }

/* 章号解析：'Z-C0001' → ['Z-C', 1, 4]；'HG-S05' → ['HG-S', 5, 2] */
function parseCode(code) {
  const m = /^([A-Z]+-[CS])(\d+)$/.exec(String(code || ''));
  return m ? [m[1], parseInt(m[2], 10), m[2].length] : null;
}
const fmtCode = (pfx, n, w) => pfx + pad(n, w);
function codeCmp(a, b) {
  const A = parseCode(a), B = parseCode(b);
  if (!A || !B || A[0] !== B[0]) return null;
  return A[1] - B[1];
}
function codeLabel(code) { return formatChapCode(code) + (SEC_TITLE[code] ? ' ' + SEC_TITLE[code] : ''); }

/* ════════════════════════ 4. 输入框只写不发（契约 §2，原样实现） ════════════════════════ */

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

/** 仅供「落笔入世」确认后使用：点酒馆发送键，把入世文牒直接发出。忙碌、代理模式或发送键不可用时退回只填不发。 */
function triggerTavernSend() {
  if (D.body && D.body.dataset && D.body.dataset.agentMode === 'true') {
    return { sent: false, reason: '当前处于代理模式，文牒已填入输入框，请手动点发送。' };
  }
  const c = TH.ctx();
  if ((c && c.isGenerating) || (D.body && D.body.classList && D.body.classList.contains('send_but_sheld'))) {
    return { sent: false, reason: '酒馆正在生成回复，文牒已填入输入框，待生成结束后点发送即可。' };
  }
  const sendBtn = D.querySelector('#send_but');
  if (!sendBtn || sendBtn.disabled || sendBtn.getAttribute('aria-disabled') === 'true') {
    return { sent: false, reason: '未找到可用的发送按钮，文牒已填入输入框，请手动点发送。' };
  }
  W.__ZT_OPENING_SEAL_SEND__ = true;
  try {
    sendBtn.click();
  } finally {
    try { delete W.__ZT_OPENING_SEAL_SEND__; } catch (_) { W.__ZT_OPENING_SEAL_SEND__ = false; }
  }
  return { sent: true, reason: '' };
}

/* ════════════════════════ 5. 酒馆助手适配层 ════════════════════════ */


const TH = {
  fn(name) {
    try { if (typeof window[name] === 'function') return window[name]; } catch (_) {}
    try { const t = W.TavernHelper; if (t && typeof t[name] === 'function') return t[name].bind(t); } catch (_) {}
    try { if (W !== window && typeof W[name] === 'function') return W[name]; } catch (_) {}
    return null;
  },
  hasApi() { return !!this.fn('getVariables'); },
  ctx() {
    try { return W.SillyTavern && typeof W.SillyTavern.getContext === 'function' ? W.SillyTavern.getContext() : null; } catch (_) { return null; }
  },
  chatId() {
    const c = this.ctx();
    const current = this.fn('getCurrentChatId');
    try {
      if (current || c) return String((current ? current() : c.getCurrentChatId?.() ?? c.chatId) ?? '');
      return '';
    }
    catch { return ''; }
  },
  charName() { const c = this.ctx(); return cut((c && c.name2) || '', 40); },
  lastId() {
    const f = this.fn('getLastMessageId');
    if (f) { try { const n = f(); if (Number.isFinite(n)) return Math.max(0, n); } catch (_) {} }
    const c = this.ctx();
    return c && Array.isArray(c.chat) ? Math.max(0, c.chat.length - 1) : 0;
  },
  getVars(id, required = false) {
    const f = this.fn('getVariables');
    if (f) {
      try { const v = f({ type:'message',message_id:id }); if (isObj(v)) return v; }
      catch (e) { if (required) throw e; }
      if (required) throw new Error('无法读取第 '+id+' 楼的变量快照。');
      return {};
    }
    if (required) throw new Error('当前酒馆缺少楼层变量读取接口。');
    return {};
  },
  async setVars(vars, id, expectedChatId) {
    assertChat(expectedChatId);
    const opt = { type: 'message', message_id: id };
    const rep = this.fn('replaceVariables');
    if (rep) { await rep(clone(vars), opt); assertChat(expectedChatId); return 'replaceVariables'; }
    const update = this.fn('updateVariablesWith');
    if (update) {
      await update(()=>{ assertChat(expectedChatId); return clone(vars); },opt);
      assertChat(expectedChatId);
      return 'updateVariablesWith';
    }
    const ins = this.fn('insertOrAssignVariables');
    if (ins) { await ins(clone(vars), opt); assertChat(expectedChatId); return 'insertOrAssignVariables'; }
    throw new Error('当前酒馆缺少楼层变量写入接口。');
  },
  /** 当前要写的楼层：0 楼必写；若已有后续楼层，最新一层也写，保证 MVU 读到的最新状态一致 */
  targets() { const last = this.lastId(); return last > 0 ? [0, last] : [0]; },
  snapshot() {
    const latestMessageId = this.lastId();
    return { floor0:clone(this.getVars(0,true)), latestMessageId, latest:latestMessageId > 0 ? clone(this.getVars(latestMessageId,true)) : null };
  },
  async writeStat(sd, expectedChatId) {
    let how = '';
    const wb = this.worldbook();
    for (const id of this.targets()) {
      const cur = clone(this.getVars(id,true));
      cur.stat_data = clone(sd);
      if (cur.schema === undefined) cur.schema = '没有用别管这个';
      if (Array.isArray(cur.initialized_lorebooks)) {
        const migrated = {};
        for (const k of cur.initialized_lorebooks) if (typeof k === 'string' && k) migrated[k] = [];
        cur.initialized_lorebooks = migrated;
      } else if (!isObj(cur.initialized_lorebooks)) {
        cur.initialized_lorebooks = {};
      }
      if (wb && !Object.prototype.hasOwnProperty.call(cur.initialized_lorebooks, wb)) cur.initialized_lorebooks[wb] = [];
      how = await this.setVars(cur, id,expectedChatId);
      assertChat(expectedChatId);
    }
    return how;
  },
  stat(id) { const v = this.getVars(id); return isObj(v.stat_data) ? v.stat_data : null; },
  worldbook() {
    try {
      const f = this.fn('getCharWorldbookNames');
      if (f) { const r = f('current'); if (r) return String(r.primary || (r.additional && r.additional[0]) || ''); }
    } catch (_) {}
    try { const f = this.fn('getCurrentCharPrimaryLorebook'); if (f) { const r = f(); if (typeof r === 'string') return r; } } catch (_) {}
    return '';
  },
  mvu() { try { return window.Mvu || W.Mvu || null; } catch (_) { return null; } },
};

/* ════════════════════════ 6. IndexedDB：道果库与兜底头像仓 ════════════════════════ */

function openDb(name, store) {
  return new Promise((resolve, reject) => {
    let idb = null;
    try { idb = W.indexedDB || window.indexedDB || null; } catch (_) {}
    if (!idb) { reject(new Error('IndexedDB 不可用')); return; }
    const attempt = (ver) => {
      let rq;
      try { rq = ver ? idb.open(name, ver) : idb.open(name); } catch (e) { reject(e); return; }
      rq.onupgradeneeded = () => { const db = rq.result; if (!db.objectStoreNames.contains(store)) db.createObjectStore(store); };
      rq.onblocked = () => reject(new Error('数据库被其他页面占用'));
      rq.onerror = () => reject(rq.error || new Error('数据库打开失败'));
      rq.onsuccess = () => {
        const db = rq.result;
        db.onversionchange = () => { try { db.close(); } catch (_) {} };
        if (db.objectStoreNames.contains(store)) { resolve(db); return; }
        const next = db.version + 1;
        try { db.close(); } catch (_) {}
        attempt(next);
      };
    };
    attempt(0);
  });
}

/** 外置键 KV 仓。IndexedDB 打不开时退到内存表，并把 broken 置真让界面提示「刷新即失」。 */
function makeStore(dbName, store) {
  const mem = new Map();
  const st = { broken: false };
  async function run(mode, work, fallback) {
    if (st.broken) return fallback();
    let db;
    try { db = await openDb(dbName, store); } catch (e) { st.broken = true; warn(e); return fallback(); }
    try {
      return await new Promise((resolve, reject) => {
        const tx = db.transaction(store, mode);
        const rq = work(tx.objectStore(store));
        tx.oncomplete = () => resolve(rq ? rq.result : undefined);
        tx.onerror = () => reject(tx.error || new Error('数据库事务失败'));
        tx.onabort = () => reject(tx.error || new Error('数据库事务中止'));
      });
    } finally { try { db.close(); } catch (_) {} }
  }
  return {
    get broken() { return st.broken; },
    get: (k) => run('readonly', (os) => os.get(k), () => clone(mem.get(k))),
    put: (k, v) => run('readwrite', (os) => os.put(v, k), () => { mem.set(k, clone(v)); }),
    del: (k) => run('readwrite', (os) => os.delete(k), () => { mem.delete(k); }),
    keys: async () => (await run('readonly', (os) => os.getAllKeys(), () => Array.from(mem.keys()))) || [],
    /** 一次事务读出全部 [键, 值]，三十槽列表用它，免得逐槽开库 */
    entries: async () => {
      const fromMem = () => Array.from(mem.entries()).map((p) => [p[0], clone(p[1])]);
      if (st.broken) return fromMem();
      let db;
      try { db = await openDb(dbName, store); } catch (e) { st.broken = true; warn(e); return fromMem(); }
      try {
        return await new Promise((resolve, reject) => {
          const tx = db.transaction(store, 'readonly');
          const os = tx.objectStore(store);
          const kq = os.getAllKeys(), vq = os.getAll();
          tx.oncomplete = () => resolve((kq.result || []).map((k, i) => [k, (vq.result || [])[i]]));
          tx.onerror = () => reject(tx.error || new Error('数据库事务失败'));
          tx.onabort = () => reject(tx.error || new Error('数据库事务中止'));
        });
      } finally { try { db.close(); } catch (_) {} }
    },
  };
}

const ARCH = makeStore(DB_ARCH, 'kv');
const AVA = makeStore(DB_AVA, 'opening_fallback');
const slotKey = (n) => 'slot:' + n;
const backupKey = (chatId) => 'pre_seal_backup:' + chatId;
const DRAFT_KEY = 'opening_draft';

/* ════════════════════════ 7. 运行态与视图偏好 ════════════════════════ */

const state = {
  target: null,      // 0 楼里的 [data-zt-opening="1"]
  host: null,        // 封面 / 拓片宿主
  overlay: null,     // #zt-opening-root
  panel: null,       // null | 'wizard' | 'arch' | 'tools'
  step: 0,
  draft: null,
  hasDraft: false,
  sealed: null,      // 0 楼已钤印的 stat_data
  menuIdx: 0,
  busy: false,
  opts: {},
  lastEdict: '',
  archMode: 'browse', // browse | save
  saveState: '',
  destroyed: false,
};

// 纯界面临时态，不进草稿
const ui = {
  rosterQ: '', rosterTier: '', raceFam: 0, bloodSys: 0, physCat: '',
  luckTier: '', luckEra: 'ALL', luckQ: '', compassOpen: false,
  customLuck: { name: '', tier: '白', summary: '', upgradeCond: '', upgradeTarget: '', deadlineYears: 15 },
  gfLineage: '全部',
  asideOpen: false, itemEra: '', customItem: { name: '', grade: '', form: '整器' },
  archSlot: 1,
};

const fallbackAvatars = new Map(); // key → dataURL，仅 W.ZTAvatars 缺席时使用

function readPrefs() {
  let p = {};
  try { p = JSON.parse(W.localStorage.getItem(PREFS_KEY) || '{}') || {}; } catch (_) {}
  return {
    skin: SKIN_BY[p.skin] ? p.skin : 'tongguan',
    autoByEra: p.autoByEra === true,
    fontScale: clamp(num(p.fontScale, 1), 0.85, 1.3),
    motion: p.motion === 'reduced' || p.motion === 'off' ? p.motion : 'full',
  };
}
let prefs = readPrefs();

function writePrefs(patch) {
  prefs = Object.assign(readPrefs(), patch);
  try { W.localStorage.setItem(PREFS_KEY, JSON.stringify(prefs)); } catch (_) {}
  try { W.dispatchEvent(new W.CustomEvent('zt-theme-changed', { detail: Object.assign({}, prefs) })); } catch (_) {}
  applyTheme();
}

function currentEraId() {
  if (state.panel === 'wizard' && state.draft) return state.draft.eraId;
  if (state.sealed && state.sealed.时空 && ERA_BY[state.sealed.时空.当前纪元ID]) return state.sealed.时空.当前纪元ID;
  return state.draft ? state.draft.eraId : '';
}

function effSkin() {
  if (prefs.autoByEra) { const e = ERA_BY[currentEraId()]; if (e && SKIN_BY[e.skin]) return e.skin; }
  return prefs.skin;
}

function applyTheme() {
  const skin = effSkin();
  for (const el of [state.host, state.overlay]) {
    if (!el) continue;
    el.setAttribute('data-zt-skin', skin);
    el.setAttribute('data-zt-motion', prefs.motion);
    el.style.setProperty('--zto-fs', String(prefs.fontScale));
  }
}

/* ════════════════════════ 8. 样式（全部限定在 .zt-op / #zt-opening-root 之下） ════════════════════════ */

function skinCss(s) {
  const d = s.dark;
  const panel = mix(s.bg, s.ink, d ? 0.055 : 0.04);
  const panel2 = mix(s.bg, s.ink, d ? 0.11 : 0.085);
  const surf3 = mix(panel2, s.ink, d ? 0.08 : 0.05);
  const v = {
    bg: s.bg, ink: s.ink, main: s.main, sub: s.sub,
    panel, panel2,
    surf0: s.bg, surf1: panel, surf2: panel2, surf3,
    inset: d ? 'rgba(4,7,8,0.62)' : 'rgba(116,102,78,0.10)',
    bevel: d ? 'rgba(248,228,178,0.14)' : 'rgba(255,255,255,0.78)',
    line: rgba(s.ink, d ? 0.2 : 0.26),
    line2: rgba(s.ink, d ? 0.1 : 0.13),
    edge: rgba(s.ink, d ? 0.22 : 0.24),
    'edge-hi': rgba(s.sub, d ? 0.52 : 0.54),
    dim: mix(s.ink, s.bg, d ? 0.3 : 0.28),
    faint: mix(s.ink, s.bg, d ? 0.5 : 0.4),
    'main-hi': mix(s.main, s.ink, d ? 0.38 : 0.25),
    'sub-hi': mix(s.sub, s.ink, d ? 0.32 : 0.28),
    'main-soft': rgba(s.main, d ? 0.2 : 0.13),
    'sub-soft': rgba(s.sub, d ? 0.16 : 0.13),
    // 主色上的字色：按对比度取深或浅（亮度 0.18 是两者对比度相等的分界）
    'on-main': lum(s.main) > 0.18 ? '#14110c' : '#f6f2e8',
    warn: d ? '#E0795A' : '#A8322A',
    'warn-soft': d ? 'rgba(224,121,90,0.16)' : 'rgba(168,50,42,0.11)',
    sky0: d ? mix(s.bg, '#000000', 0.4) : mix(s.bg, s.ink, 0.03),
    sky1: d ? mix(s.bg, s.main, 0.2) : mix(s.bg, s.sub, 0.12),
    veil: d ? 'rgba(4,6,8,.72)' : 'rgba(28,24,18,.54)',
    'shadow-sm': d ? '0 2px 6px rgba(0,0,0,0.36)' : '0 2px 6px rgba(34,26,16,0.08)',
    'shadow-md': d ? '0 8px 24px rgba(0,0,0,0.48),0 2px 6px rgba(0,0,0,0.32)' : '0 6px 18px rgba(34,26,16,0.10),0 1px 4px rgba(34,26,16,0.06)',
    'shadow-lg': d ? '0 18px 48px rgba(0,0,0,0.68),0 4px 14px rgba(0,0,0,0.45)' : '0 14px 36px rgba(34,26,16,0.14),0 3px 10px rgba(34,26,16,0.08)',
  };
  return '.zt-op[data-zt-skin="' + s.id + '"]{' + Object.keys(v).map((k) => '--zto-' + k + ':' + v[k]).join(';') + ';color-scheme:' + (d ? 'dark' : 'light') + '}';
}

const BASE_CSS = `
.zt-op{--zto-fs:1;--zto-n:10px;--zto-r-sm:4px;--zto-r-md:6px;--zto-r-lg:8px;--zto-noise:url("data:image/svg+xml;utf8,<svg xmlns='http://www.w3.org/2000/svg' width='180' height='180'><filter id='n'><feTurbulence type='fractalNoise' baseFrequency='.85' numOctaves='2' stitchTiles='stitch'/><feColorMatrix values='0 0 0 0 .5 0 0 0 0 .5 0 0 0 0 .5 0 0 0 .55 0'/></filter><rect width='180' height='180' filter='url(%23n)' opacity='.2'/></svg>");font-family:"Noto Serif SC","Source Han Serif SC","Songti SC","STSong","SimSun",serif;font-size:calc(14px*var(--zto-fs));line-height:1.62;color:var(--zto-ink);text-align:left;letter-spacing:.01em;font-style:normal;font-weight:400;-webkit-text-size-adjust:100%;text-size-adjust:100%}
.zt-op *,.zt-op *::before,.zt-op *::after{box-sizing:border-box}
.zt-op ::selection{background:var(--zto-sub-soft);color:var(--zto-ink)}
.zt-op ::-webkit-scrollbar{width:6px;height:6px}
.zt-op ::-webkit-scrollbar-track{background:transparent}
.zt-op ::-webkit-scrollbar-thumb{background:var(--zto-edge);border-radius:3px}
.zt-op ::-webkit-scrollbar-thumb:hover{background:var(--zto-edge-hi)}
.zt-op button{font:inherit;color:inherit;background:none;border:0;padding:0;margin:0;cursor:pointer;text-align:inherit;letter-spacing:inherit;border-radius:0;-webkit-appearance:none;appearance:none;line-height:inherit;text-transform:none;box-shadow:none;min-width:0}
.zt-op button:disabled{cursor:not-allowed;opacity:.45}
.zt-op input,.zt-op textarea,.zt-op select{font:inherit;color:inherit;letter-spacing:inherit;margin:0;border-radius:0;box-shadow:none}
.zt-op h2,.zt-op h3,.zt-op h4,.zt-op h5,.zt-op p,.zt-op ul,.zt-op ol,.zt-op dl,.zt-op dd,.zt-op dt{margin:0;padding:0;font:inherit;color:inherit;border:0;background:none;letter-spacing:inherit;text-align:inherit}
.zt-op ul,.zt-op ol{list-style:none}
.zt-op b,.zt-op strong{font-weight:800;color:inherit}
.zt-op small{font-size:.84em}
.zt-op i{font-style:normal}
.zt-op img{max-width:100%;display:block;border:0;border-radius:0}
.zt-op svg{display:block}
.zt-op :focus-visible{outline:2px solid var(--zto-sub);outline-offset:2px}
.zt-op [hidden]{display:none!important}
.zt-op .zt-op-code{font-family:"Cascadia Mono","Consolas","SFMono-Regular","Menlo",monospace;font-size:.9em;letter-spacing:0;white-space:nowrap}
.zt-op .zt-op-dim{color:var(--zto-dim)}
.zt-op .zt-op-warn{color:var(--zto-warn)}

/* 玄石铸铜器物匣体：四层材质深度 + 顶部受光内棱线 bevel + 柔润器物倒角 + 错金角榫细线（零切角遮罩） */
.zt-op .zt-coffin-box,.zt-op.zt-coffin-box{--bx:var(--zto-edge);--bxbg:var(--zto-surf1);position:relative;isolation:isolate;border-radius:var(--zto-r-lg);background-color:var(--bxbg);background-image:var(--zto-noise);border:1px solid var(--bx);box-shadow:var(--zto-shadow-md),inset 0 1px 0 var(--zto-bevel)}
.zt-op .zt-coffin-box::before,.zt-op.zt-coffin-box::before{content:none}
.zt-op .zt-coffin-box::after,.zt-op.zt-coffin-box::after{content:"";position:absolute;inset:0;pointer-events:none;border-radius:inherit;z-index:2;opacity:.58;--g:linear-gradient(var(--zto-sub),var(--zto-sub));background:var(--g) left 5px top 5px/10px 1px no-repeat,var(--g) left 5px top 5px/1px 10px no-repeat,var(--g) right 5px top 5px/10px 1px no-repeat,var(--g) right 5px top 5px/1px 10px no-repeat,var(--g) left 5px bottom 5px/10px 1px no-repeat,var(--g) left 5px bottom 5px/1px 10px no-repeat,var(--g) right 5px bottom 5px/10px 1px no-repeat,var(--g) right 5px bottom 5px/1px 10px no-repeat}
.zt-op .zt-coffin-box.is-on,.zt-op.zt-coffin-box.is-on{--bx:var(--zto-edge-hi);box-shadow:0 0 0 1px var(--zto-sub-soft),var(--zto-shadow-md),inset 0 1px 0 var(--zto-bevel)}
.zt-op .zt-coffin-box:focus-visible{outline:2px solid var(--zto-sub);outline-offset:2px}
.zt-op .zt-op-main:focus,.zt-op .zt-op-dlg:focus{outline:none}

/* 岁月裂隙顶边带：平时一线暗金，正中一点微光 */
.zt-op .zt-rift-band{height:1px;position:relative;background:linear-gradient(90deg,transparent,var(--zto-sub) 18%,var(--zto-sub) 82%,transparent);opacity:.85}
.zt-op .zt-rift-band::after{content:"";position:absolute;left:50%;top:-1px;width:28%;height:3px;transform:translateX(-50%);background:radial-gradient(closest-side,var(--zto-sub),transparent);opacity:.65}

/* 苦海命泉 · 玄石神环内景盘（深邃玄石古玉铜镜，彻底取代扁平正弦液面球） */
.zt-op .zt-sea-disc{position:relative;width:var(--sz,148px);height:var(--sz,148px);flex:none;border-radius:50%;display:grid;place-items:center;color:var(--zto-ink);background:radial-gradient(circle at 36% 28%,rgba(232,196,120,.22),rgba(48,38,24,.88) 42%,#090d0f 78%);box-shadow:0 8px 24px rgba(0,0,0,.55),0 1px 4px rgba(0,0,0,.4),inset 0 1px 0 rgba(255,240,200,.24),inset 0 -2px 6px rgba(0,0,0,.78)}
.zt-op .zt-sea-disc.is-compact{box-shadow:0 3px 10px rgba(0,0,0,.48),inset 0 1px 0 rgba(255,240,200,.2)}
.zt-op .zt-sea-ring-svg{position:absolute;inset:0;width:100%;height:100%;pointer-events:none;z-index:3}
.zt-op .zt-sea-ring-svg .ring-out{fill:none;stroke:var(--zto-sub);stroke-width:.7;opacity:.48}
.zt-op .zt-sea-ring-svg .tick{fill:none;stroke:rgba(218,184,112,.58);stroke-width:2.5;stroke-dasharray:.65 7.24}
.zt-op .zt-sea-ring-svg .tick-cardinal{fill:none;stroke:var(--zto-sub);stroke-width:3.4;stroke-dasharray:1.1 22.58;opacity:.92}
.zt-op .zt-sea-ring-svg .age{fill:none;stroke:var(--zto-sub);stroke-width:2.6;stroke-linecap:round;filter:drop-shadow(0 0 3px rgba(212,175,95,.55))}
.zt-op .zt-sea-ring-svg .bevel-ring{fill:none;stroke:var(--zto-sub);stroke-width:1.35;opacity:.88}
.zt-op .zt-sea-ring-svg .bevel-in{fill:none;stroke:rgba(255,244,214,.28);stroke-width:.55}
.zt-op .zt-sea-well{position:relative;width:72%;height:72%;border-radius:50%;overflow:hidden;background:#06090b;box-shadow:inset 0 4px 14px rgba(0,0,0,.92),inset 0 0 0 1px rgba(212,175,95,.36);z-index:1}
.zt-op .zt-sea-img{position:absolute;inset:0;width:100%;height:100%;object-fit:cover;object-position:50% 72%;transform:scale(1.42);filter:brightness(.58) contrast(1.22) saturate(.82);pointer-events:none}
.zt-op .zt-sea-aura{position:absolute;inset:0;border-radius:50%;background:radial-gradient(circle at 50% 56%,var(--sea-a,rgba(200,155,64,.42)) 0%,var(--sea-b,rgba(45,98,84,.36)) 46%,rgba(7,11,14,.84) 84%);mix-blend-mode:screen;opacity:.85;pointer-events:none;animation:zt-op-aura 8s ease-in-out infinite}
.zt-op .zt-sea-vignette{position:absolute;inset:0;border-radius:50%;background:radial-gradient(circle at 50% 52%,rgba(6,10,12,.04) 26%,rgba(6,10,12,.68) 76%,rgba(4,6,8,.95) 100%);pointer-events:none}
.zt-op .zt-sea-motif{position:absolute;inset:0;width:100%;height:100%;pointer-events:none;opacity:.86}
.zt-op .zt-sea-motif .mf-ring{fill:none;stroke:rgba(232,196,120,.42);stroke-width:.75}
.zt-op .zt-sea-motif .mf-dash{fill:none;stroke:rgba(232,196,120,.34);stroke-width:.6;stroke-dasharray:1.4 3.2}
.zt-op .zt-sea-motif .mf-lotus{fill:none;stroke:rgba(244,218,154,.46);stroke-width:.72;stroke-linejoin:round}
.zt-op .zt-sea-motif .mf-bridge{fill:none;stroke:rgba(248,224,166,.68);stroke-width:1.05;stroke-linecap:round}
.zt-op .zt-sea-motif .mf-eye{fill:var(--sea-a-hex,#E8C478);stroke:rgba(255,244,214,.88);stroke-width:.75}
.zt-op .zt-sea-disc.is-compact .zt-sea-motif .mf-lotus,.zt-op .zt-sea-disc.is-compact .zt-sea-motif .mf-dash{display:none}
.zt-op .zt-sea-dome{position:absolute;inset:0;border-radius:50%;background:radial-gradient(115% 76% at 32% 18%,rgba(255,244,214,.16),transparent 54%),radial-gradient(circle at 50% 50%,transparent 62%,rgba(0,0,0,.52) 100%);pointer-events:none}

@keyframes zt-op-tw{0%,100%{opacity:.22}50%{opacity:.95}}
@keyframes zt-op-drift{from{transform:translate(0,0)}to{transform:translate(-7px,3px)}}
@keyframes zt-op-aura{0%,100%{opacity:.78;transform:scale(1)}50%{opacity:.96;transform:scale(1.04)}}
@keyframes zt-op-in{from{opacity:0;transform:translateY(6px)}to{opacity:1;transform:none}}

/* ── 通用铸铜与玉牒控件 ── */
.zt-op .zt-op-btn{display:inline-flex;align-items:center;justify-content:center;gap:.4em;min-height:2.55em;padding:.3em 1.08em;border-radius:var(--zto-r-sm);border:1px solid var(--zto-edge);background:linear-gradient(180deg,var(--zto-surf3),var(--zto-surf2));box-shadow:inset 0 1px 0 var(--zto-bevel),var(--zto-shadow-sm);letter-spacing:.1em;white-space:nowrap;transition:transform .16s ease,background-color .16s ease,border-color .16s ease,box-shadow .16s ease,color .16s ease}
.zt-op .zt-op-btn:hover:not(:disabled){border-color:var(--zto-edge-hi);transform:translateY(-1px);box-shadow:inset 0 1px 0 var(--zto-bevel),var(--zto-shadow-md)}
.zt-op .zt-op-btn:active:not(:disabled){transform:translateY(0)}
.zt-op .zt-op-btn.is-pri{background:linear-gradient(180deg,var(--zto-main-hi),var(--zto-main));border-color:var(--zto-sub);color:var(--zto-on-main);font-weight:700;box-shadow:inset 0 1px 0 rgba(255,244,214,.28),var(--zto-shadow-sm)}
.zt-op .zt-op-btn.is-pri:hover:not(:disabled){border-color:var(--zto-sub-hi);filter:brightness(1.06)}
.zt-op .zt-op-btn.is-danger{border-color:var(--zto-warn);color:var(--zto-warn);background:linear-gradient(180deg,var(--zto-warn-soft),var(--zto-surf2))}
.zt-op .zt-op-btn.is-danger:hover:not(:disabled){border-color:var(--zto-warn);box-shadow:inset 0 1px 0 var(--zto-bevel),0 0 0 2px var(--zto-warn-soft)}
.zt-op .zt-op-btn.is-sm{min-height:2.05em;padding:.12em .72em;font-size:.87em;letter-spacing:.05em}
.zt-op .zt-op-btn.is-seal{min-height:3.05em;padding:.35em 2.2em;font-size:1.1em;letter-spacing:.42em;text-indent:.42em;border-radius:var(--zto-r-md);box-shadow:inset 0 0 0 1px rgba(255,244,214,.24),var(--zto-shadow-md)}
.zt-op .zt-op-in{display:block;width:100%;min-width:0;background:var(--zto-inset);border:1px solid var(--zto-edge);border-radius:var(--zto-r-sm);color:var(--zto-ink);padding:.44em .68em;min-height:2.55em;line-height:1.5;box-shadow:inset 0 1px 3px rgba(0,0,0,.22);transition:border-color .16s ease,box-shadow .16s ease}
.zt-op select.zt-op-in option{background:var(--zto-surf1);color:var(--zto-ink)}
.zt-op textarea.zt-op-in{resize:vertical;min-height:4.4em}
.zt-op .zt-op-in:focus{outline:none;border-color:var(--zto-sub);box-shadow:inset 0 1px 3px rgba(0,0,0,.22),0 0 0 2px var(--zto-sub-soft)}
.zt-op .zt-op-in[readonly]{background:var(--zto-surf1);color:var(--zto-dim);border-style:dashed;box-shadow:none}
.zt-op .zt-op-in::placeholder{color:var(--zto-faint);opacity:1}
.zt-op .zt-op-fld{display:grid;gap:.24em;min-width:0;align-content:start}
.zt-op .zt-op-lab{font-size:.84em;color:var(--zto-dim);letter-spacing:.06em}
.zt-op .zt-op-hint{font-size:.8em;color:var(--zto-faint)}
.zt-op .zt-op-g2{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:.6em .8em}
.zt-op .zt-op-g3{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:.6em .8em}
.zt-op .zt-op-g4{display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:.6em .8em}
.zt-op .zt-op-span{grid-column:1/-1}
.zt-op .zt-op-chips{display:flex;flex-wrap:wrap;gap:.38em}
.zt-op .zt-op-chip{display:inline-flex;align-items:center;gap:.35em;min-height:2.15em;padding:.14em .74em;border-radius:var(--zto-r-sm);border:1px solid var(--zto-edge);background:var(--zto-surf2);box-shadow:inset 0 1px 0 var(--zto-bevel);max-width:100%;text-align:left;transition:background-color .15s,border-color .15s,transform .15s}
.zt-op .zt-op-chip:hover:not(:disabled){border-color:var(--zto-edge-hi);transform:translateY(-1px)}
.zt-op .zt-op-chip.is-on{background:linear-gradient(180deg,var(--zto-main-soft),var(--zto-surf2));border-color:var(--zto-sub);color:var(--zto-ink);font-weight:700;box-shadow:inset 0 -2px 0 var(--zto-sub),var(--zto-shadow-sm)}
.zt-op .zt-op-chip small{color:var(--zto-dim)}
.zt-op .zt-op-tabs{display:flex;flex-wrap:wrap;gap:4px;border-bottom:1px solid var(--zto-edge);margin-bottom:.75em}
.zt-op .zt-op-tab{padding:.42em .95em;min-height:2.55em;color:var(--zto-dim);border-radius:6px 6px 0 0;border:1px solid transparent;border-bottom:0;margin-bottom:-1px;letter-spacing:.08em;transition:background-color .16s ease,color .16s ease,border-color .16s ease}
.zt-op .zt-op-tab:hover{color:var(--zto-ink);background:var(--zto-sub-soft)}
.zt-op .zt-op-tab.is-on{color:var(--zto-ink);background:var(--zto-surf2);border-color:var(--zto-edge-hi);box-shadow:inset 0 2px 0 var(--zto-sub);font-weight:700}
.zt-op .zt-op-sw{display:flex;align-items:flex-start;gap:.8em;padding:.72em .9em;border-radius:var(--zto-r-lg);border:1px solid var(--zto-edge);background:var(--zto-surf2);box-shadow:var(--zto-shadow-sm),inset 0 1px 0 var(--zto-bevel);width:100%;text-align:left;transition:border-color .16s ease,background-color .16s ease}
.zt-op .zt-op-sw:hover:not(:disabled){border-color:var(--zto-edge-hi)}
.zt-op .zt-op-sw .k{flex:none;width:2.75em;height:1.45em;border-radius:999px;border:1px solid var(--zto-edge);position:relative;margin-top:.14em;background:var(--zto-inset);box-shadow:inset 0 1px 3px rgba(0,0,0,.32);transition:border-color .18s,background-color .18s}
.zt-op .zt-op-sw .k::after{content:"";position:absolute;top:2px;left:2px;width:calc(1.45em - 6px);height:calc(1.45em - 6px);border-radius:50%;background:var(--zto-faint);box-shadow:0 1px 3px rgba(0,0,0,.45);transition:transform .18s,background-color .18s}
.zt-op .zt-op-sw.is-on .k{border-color:var(--zto-sub);background:var(--zto-main-soft)}
.zt-op .zt-op-sw.is-on .k::after{transform:translateX(1.3em);background:var(--zto-sub-hi)}
.zt-op .zt-op-sw .tx{min-width:0;display:grid;gap:.12em}
.zt-op .zt-op-sw .tx b{letter-spacing:.08em}
.zt-op .zt-op-sw .tx span{font-size:.88em;color:var(--zto-dim)}
.zt-op .zt-op-sw.is-lock{border-style:dashed;opacity:.72}
.zt-op .zt-op-note{border-left:2.5px solid var(--zto-sub);border-radius:0 var(--zto-r-md) var(--zto-r-md) 0;padding:.45em .85em;background:var(--zto-sub-soft);font-size:.9em}
.zt-op .zt-op-note.is-warn{border-left-color:var(--zto-warn);background:var(--zto-warn-soft);border-top:1px solid rgba(200,85,58,.32);border-right:1px solid rgba(200,85,58,.32);border-bottom:1px solid rgba(200,85,58,.32)}
.zt-op .zt-op-card{display:block;width:100%;padding:.82em .95em;text-align:left;cursor:pointer;transition:transform .16s ease,border-color .16s ease,box-shadow .16s ease}
.zt-op .zt-op-card:hover{--bx:var(--zto-edge-hi);transform:translateY(-1px)}
.zt-op .zt-op-card.is-on{--bxbg:var(--zto-surf2);--bx:var(--zto-sub)}
.zt-op .zt-op-card-t{font-weight:800;font-size:1.06em;letter-spacing:.08em;display:flex;flex-wrap:wrap;align-items:center;gap:.25em .55em}
.zt-op .zt-op-card.is-on .zt-op-card-t::before{content:"";width:.5em;height:.5em;border-radius:1.5px;transform:rotate(45deg);background:var(--zto-sub);box-shadow:0 0 0 2px var(--zto-sub-soft);flex:none}
.zt-op .zt-op-card p{color:var(--zto-dim);font-size:.9em;margin-top:.3em;overflow-wrap:anywhere}
.zt-op .zt-op-kv{display:grid;grid-template-columns:auto minmax(0,1fr);gap:.2em .75em;margin-top:.5em;font-size:.88em}
.zt-op .zt-op-kv dt{color:var(--zto-faint);white-space:nowrap}
.zt-op .zt-op-kv dd{color:var(--zto-dim);overflow-wrap:anywhere}
.zt-op .zt-op-swatch{display:inline-flex;gap:3px;vertical-align:-.12em;margin-right:.45em}
.zt-op .zt-op-swatch i{width:.78em;height:.78em;border-radius:50%;display:block;border:1px solid rgba(128,128,128,.45)}
.zt-op .zt-op-gua{display:inline-grid;gap:2px;width:1.15em;vertical-align:middle}
.zt-op .zt-op-gua i{display:block;height:2px;background:currentColor}
.zt-op .zt-op-gua i.n{background:linear-gradient(90deg,currentColor 0,currentColor 38%,transparent 38%,transparent 62%,currentColor 62%)}
.zt-op .zt-op-av{width:var(--av,44px);height:var(--av,44px);flex:none;border-radius:var(--zto-r-md);border:1.5px solid var(--zto-edge-hi);background:var(--zto-surf2);overflow:hidden;position:relative;display:block;box-shadow:var(--zto-shadow-sm)}
.zt-op .zt-op-av img{width:100%;height:100%;object-fit:cover}
.zt-op .zt-op-av svg{width:100%;height:100%}
.zt-op .zt-op-seal{display:grid;justify-items:center;gap:.26em;min-width:0}
.zt-op .zt-op-seal .box{width:var(--sl,58px);height:var(--sl,58px);border-radius:var(--zto-r-md);border:1.5px solid var(--zto-sub);padding:5px;display:grid;grid-template-columns:1fr 1fr;grid-template-rows:1fr 1fr;grid-auto-flow:column;direction:rtl;place-items:center;color:var(--zto-sub-hi);font-weight:900;line-height:1;position:relative;background:radial-gradient(circle at 50% 35%,var(--zto-sub-soft),var(--zto-surf2) 72%);box-shadow:var(--zto-shadow-sm),inset 0 1px 0 var(--zto-bevel),inset 0 -2px 5px rgba(0,0,0,.3)}
.zt-op .zt-op-seal .box::after{content:"";position:absolute;inset:3px;border-radius:3px;border:1px solid var(--zto-sub);opacity:.42;pointer-events:none}
.zt-op .zt-op-seal .box span{font-size:calc(var(--sl,58px)*.31);text-shadow:0 1px 2px rgba(0,0,0,.28)}
.zt-op .zt-op-seal .box.is-one{display:grid;grid-template-columns:1fr;grid-template-rows:1fr}
.zt-op .zt-op-seal .box.is-one span{font-size:calc(var(--sl,58px)*.52)}
.zt-op .zt-op-seal .box.is-two{grid-template-columns:1fr}
.zt-op .zt-op-seal .box.is-two span{font-size:calc(var(--sl,58px)*.38)}
.zt-op .zt-op-seal .cap{font-size:.72em;letter-spacing:.26em;text-indent:.26em;padding:1px .5em;border-radius:3px;background:var(--zto-inset);border:1px solid var(--zto-line2);color:var(--zto-dim)}
.zt-op .zt-op-seal .nm{font-size:.81em;text-align:center;overflow-wrap:anywhere;color:var(--zto-ink);line-height:1.35}
.zt-op .zt-op-tags{display:flex;flex-wrap:wrap;gap:.32em}
.zt-op .zt-op-tag{font-size:.83em;padding:.08em .58em;border-radius:var(--zto-r-sm);border:1px solid var(--zto-edge);background:var(--zto-surf2);box-shadow:inset 3px 0 0 var(--lk,var(--zto-edge-hi));overflow-wrap:anywhere}
.zt-op .zt-op-empty{color:var(--zto-faint);font-size:.9em;padding:.6em 0}

/* ── 0 楼宿主：封面与青铜道籍拓片 ── */
.zt-op.zt-op-host{display:block;container-type:inline-size;container-name:ztop;margin:.4em 0;max-width:100%;overflow:hidden;border-radius:10px;--bxbg:var(--zto-surf0);white-space:normal}
.zt-op .zt-op-top{display:flex;justify-content:space-between;gap:1em;padding:.45em 1.3em;font-size:.76em;color:var(--zto-dim);letter-spacing:.2em;border-bottom:1px solid var(--zto-edge)}
.zt-op .zt-op-top span{overflow:hidden;text-overflow:ellipsis;white-space:nowrap;min-width:0}
.zt-op .zt-op-banner{position:relative;aspect-ratio:12/5;min-height:128px;overflow:hidden;background:radial-gradient(110% 95% at 72% 46%,var(--zto-sky1),var(--zto-sky0) 72%)}
.zt-op .zt-op-art{position:absolute;inset:0;width:100%;height:100%;color:var(--zto-ink)}
.zt-op .zt-op-art .ln{fill:none;stroke:currentColor;stroke-width:1;stroke-linecap:round;stroke-linejoin:round;vector-effect:non-scaling-stroke}
.zt-op .zt-op-art .bd{fill:var(--zto-sky0);stroke:currentColor;stroke-width:1.1;stroke-linejoin:round;vector-effect:non-scaling-stroke}
.zt-op .zt-op-art .ht{fill:none;stroke:currentColor;stroke-width:.7;stroke-linecap:round;opacity:.55;vector-effect:non-scaling-stroke}
.zt-op .zt-op-art .cf{fill:var(--zto-sky0);stroke:var(--zto-sub);stroke-width:1.3;stroke-linejoin:round;vector-effect:non-scaling-stroke}
.zt-op .zt-op-art .cf2{fill:var(--zto-sky1);stroke:var(--zto-sub);stroke-width:1.3;stroke-linejoin:round;vector-effect:non-scaling-stroke}
.zt-op .zt-op-art .cl{fill:none;stroke:var(--zto-sub);stroke-width:.9;stroke-linecap:round;stroke-linejoin:round;vector-effect:non-scaling-stroke}
.zt-op .zt-op-art .pt{fill:none;stroke:var(--zto-main);stroke-width:.8;stroke-linecap:round;opacity:.8;vector-effect:non-scaling-stroke}
.zt-op .zt-op-art .ch{fill:none;stroke:var(--zto-sub);stroke-width:2.2;stroke-linecap:round;stroke-dasharray:3.5 3;vector-effect:non-scaling-stroke;opacity:.9}
.zt-op .zt-op-art .ch2{fill:none;stroke:var(--zto-sub);stroke-width:.6;vector-effect:non-scaling-stroke;opacity:.6}
.zt-op .zt-op-art .zt-op-band path{fill:none;stroke:currentColor;stroke-width:.6;opacity:.16;vector-effect:non-scaling-stroke}
.zt-op .zt-op-star{fill:currentColor;opacity:.5;animation:zt-op-tw 5s ease-in-out infinite}
.zt-op .zt-op-spark{fill:none;stroke:var(--zto-sub);stroke-width:.8;vector-effect:non-scaling-stroke;animation:zt-op-tw 6.5s ease-in-out infinite}
.zt-op .zt-op-art .t1{animation-delay:-1.6s;animation-duration:6.2s}
.zt-op .zt-op-art .t2{animation-delay:-3.1s;animation-duration:7.4s}
.zt-op .zt-op-art .t3{animation-delay:-4.4s;animation-duration:4.3s}
.zt-op .zt-op-drift{animation:zt-op-drift 19s ease-in-out infinite alternate}
.zt-op .zt-op-title{position:absolute;right:5%;top:9%;text-align:right;pointer-events:none}
.zt-op .zt-op-title b{display:block;font-size:clamp(20px,5.4cqw,48px);font-weight:900;letter-spacing:.22em;margin-right:-.22em;line-height:1.15}
.zt-op .zt-op-title span{display:block;margin-top:.35em;font-size:clamp(10px,1.7cqw,14px);letter-spacing:.42em;margin-right:-.42em;color:var(--zto-sub-hi)}
.zt-op .zt-op-menu{display:grid;grid-template-columns:minmax(0,1fr);gap:.5em;padding:.9em 1.2em;background-image:var(--zto-noise)}
.zt-op .zt-op-mi{display:grid;grid-template-columns:auto minmax(0,1fr);gap:0 .75em;align-items:center;padding:.6em .9em;min-height:3.5em;border-radius:var(--zto-r-md);border:1px solid var(--zto-edge);background:var(--zto-surf2);transition:background-color .15s,border-color .15s}
.zt-op .zt-op-mi .no{grid-row:1/3;font-size:1.55em;font-weight:900;color:var(--zto-sub-hi);width:1.3em;text-align:center;line-height:1}
.zt-op .zt-op-mi .t{font-weight:800;font-size:1.08em;letter-spacing:.16em}
.zt-op .zt-op-mi .s{font-size:.82em;color:var(--zto-dim);overflow-wrap:anywhere}
.zt-op .zt-op-mi:hover,.zt-op .zt-op-mi.is-cur{border-color:var(--zto-sub);background:var(--zto-sub-soft)}
.zt-op .zt-op-mi.is-cur{box-shadow:inset 3px 0 0 var(--zto-sub)}
.zt-op .zt-op-mi.is-off .t,.zt-op .zt-op-mi.is-off .no{color:var(--zto-faint)}
.zt-op .zt-op-keys{padding:0 1.3em .5em;font-size:.76em;color:var(--zto-faint);letter-spacing:.08em}
.zt-op .zt-op-checks{display:flex;flex-wrap:wrap;gap:.25em 1em;padding:.55em 1.3em .65em;border-top:1px solid var(--zto-edge);font-size:.8em;color:var(--zto-dim)}
.zt-op .zt-op-ck{display:inline-flex;align-items:center;gap:.42em;min-width:0}
.zt-op .zt-op-ck i{width:.6em;height:.6em;border-radius:50%;border:1px solid var(--zto-faint);flex:none}
.zt-op .zt-op-ck.ok i{background:var(--zto-main);border-color:var(--zto-main)}
.zt-op .zt-op-ck.warn i{background:var(--zto-sub);border-color:var(--zto-sub)}
.zt-op .zt-op-ck.bad i{background:var(--zto-warn);border-color:var(--zto-warn)}
.zt-op .zt-op-ck em{font-style:normal;color:var(--zto-faint)}
@container ztop (min-width:600px){.zt-op .zt-op-menu{grid-template-columns:repeat(2,minmax(0,1fr))}}
@container ztop (min-width:1000px){.zt-op .zt-op-menu{grid-template-columns:repeat(4,minmax(0,1fr))}}

.zt-op .zt-op-rub{padding:1.15em 1.4em 1.2em;background-image:var(--zto-noise)}
.zt-op .zt-op-rub-hd{display:flex;justify-content:space-between;align-items:center;gap:.5em 1em;flex-wrap:wrap;padding-bottom:.6em}
.zt-op .zt-op-rub-hd b{display:inline-flex;align-items:center;gap:.55em;font-size:1.25em;letter-spacing:.26em}
.zt-op .zt-op-rub-hd b::before{content:"";width:8px;height:8px;border-radius:1.5px;transform:rotate(45deg);background:var(--zto-sub);box-shadow:0 0 0 2px var(--zto-sub-soft);flex:none}
.zt-op .zt-op-rub-hd span{font-size:.8em;color:var(--zto-sub-hi);letter-spacing:.08em;padding:.18em .72em;border-radius:var(--zto-r-sm);background:var(--zto-sub-soft);border:1px solid var(--zto-edge-hi)}
.zt-op .zt-op-rub-bd{display:grid;grid-template-columns:minmax(0,1fr);gap:1.1em;margin-top:.95em;align-items:start}
.zt-op .zt-op-rub-l{display:grid;gap:.88em;justify-items:center;align-content:start;text-align:center;min-width:0;padding:1.05em .9em;border-radius:var(--zto-r-lg);border:1px solid var(--zto-edge);background:var(--zto-surf2);box-shadow:var(--zto-shadow-sm),inset 0 1px 0 var(--zto-bevel)}
.zt-op .zt-op-rub-l .n{font-size:1.22em;font-weight:800;letter-spacing:.14em;overflow-wrap:anywhere}
.zt-op .zt-op-rub-l .a{font-size:.84em;color:var(--zto-dim);overflow-wrap:anywhere}
.zt-op .zt-op-rub-r{display:grid;gap:.75em;align-content:start;min-width:0}
.zt-op .zt-op-rub-sec{padding:.75em .95em;border-radius:var(--zto-r-lg);border:1px solid var(--zto-edge);background:var(--zto-surf1);box-shadow:var(--zto-shadow-sm),inset 0 1px 0 var(--zto-bevel)}
.zt-op .zt-op-rub-sec h4{display:flex;align-items:center;gap:.45em;font-size:.78em;font-weight:700;letter-spacing:.26em;color:var(--zto-sub-hi);border-bottom:1px solid var(--zto-line2);padding-bottom:.32em;margin-bottom:.48em}
.zt-op .zt-op-rub-sec h4::before{content:"";width:5px;height:5px;border-radius:1px;transform:rotate(45deg);background:var(--zto-sub);flex:none}
.zt-op .zt-op-rub-sec p{overflow-wrap:anywhere;line-height:1.62}
.zt-op .zt-op-rub-ft{display:flex;flex-wrap:wrap;gap:.55em;justify-content:flex-end;margin-top:1.05em;padding-top:.85em;border-top:1px solid var(--zto-edge)}
.zt-op .zt-op-seals{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:.45em;width:100%}
@container ztop (min-width:640px){.zt-op .zt-op-rub-bd{grid-template-columns:252px minmax(0,1fr);gap:1.35em}}

/* ── 全屏面板 ── */
#zt-opening-root{position:fixed;inset:0;z-index:2147483500;display:none}
#zt-opening-root.is-open{display:block}
.zt-op .zt-op-veil{position:absolute;inset:0;background:var(--zto-veil);backdrop-filter:blur(2px);-webkit-backdrop-filter:blur(2px)}
.zt-op .zt-op-dlg{position:absolute;left:50%;top:50%;transform:translate(-50%,-50%);width:min(1240px,calc(100vw - 28px));height:min(880px,calc(100vh - 28px));height:min(880px,calc(100dvh - 28px));display:grid;grid-template-rows:auto auto minmax(0,1fr) auto;--bxbg:var(--zto-surf0);border-radius:10px;max-width:100vw;overflow:hidden;box-shadow:var(--zto-shadow-lg),0 0 0 1px var(--zto-edge)}
.zt-op .zt-op-dlg.is-sm{width:min(980px,calc(100vw - 28px));height:min(790px,calc(100vh - 28px));height:min(790px,calc(100dvh - 28px))}
.zt-op .zt-op-hd{display:grid;grid-template-columns:auto minmax(0,1fr) auto;align-items:center;gap:.4em 1em;padding:.8em 1.5em .6em;background:linear-gradient(180deg,var(--zto-surf2),var(--zto-surf1));border-bottom:1px solid var(--zto-edge)}
.zt-op .zt-op-hd-t{display:flex;flex-direction:column;line-height:1.3;min-width:0}
.zt-op .zt-op-hd-t small{font-size:.74em;letter-spacing:.22em;color:var(--zto-sub-hi)}
.zt-op .zt-op-hd-t strong{font-size:1.2em;letter-spacing:.12em;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.zt-op .zt-op-rail{display:flex;justify-content:center;gap:.15em;min-width:0}
.zt-op .zt-op-st{display:flex;flex-direction:column;align-items:center;gap:.25em;padding:.32em .62em .26em;min-width:3.4em;min-height:2.6em;color:var(--zto-faint);border-radius:var(--zto-r-sm) var(--zto-r-sm) 0 0;border-bottom:2px solid transparent;justify-content:center;transition:color .15s,background-color .15s,border-color .15s}
.zt-op .zt-op-st .l{font-size:.76em;white-space:nowrap;letter-spacing:.06em}
.zt-op .zt-op-st:hover{color:var(--zto-ink);background:var(--zto-sub-soft)}
.zt-op .zt-op-st.is-done{color:var(--zto-main-hi)}
.zt-op .zt-op-st.is-todo .l::after{content:" ·";color:var(--zto-warn);font-weight:900}
.zt-op .zt-op-st.is-cur{color:var(--zto-ink);background:var(--zto-surf0);border-bottom-color:var(--zto-sub)}
.zt-op .zt-op-hd-r{display:flex;align-items:center;gap:.8em}
.zt-op .zt-op-saved{font-size:.78em;color:var(--zto-faint);white-space:nowrap}
.zt-op .zt-op-x{width:2.55em;height:2.55em;display:grid;place-items:center;border-radius:var(--zto-r-sm);border:1px solid var(--zto-edge);background:linear-gradient(180deg,var(--zto-surf3),var(--zto-surf2));box-shadow:inset 0 1px 0 var(--zto-bevel),var(--zto-shadow-sm);font-size:1em;transition:border-color .15s,transform .15s}
.zt-op .zt-op-x:hover{border-color:var(--zto-edge-hi);transform:translateY(-1px)}
.zt-op .zt-op-wuse{height:3px;background:var(--zto-line2);position:relative}
.zt-op .zt-op-wuse i{position:absolute;left:0;top:0;bottom:0;background:linear-gradient(90deg,#4E7F6B 0,#4E7F6B 20%,#A8452F 20%,#A8452F 40%,#C9A24A 40%,#C9A24A 60%,#D9D4C7 60%,#D9D4C7 80%,#3A3F45 80%);transition:width .3s}
.zt-op .zt-op-bd{display:grid;grid-template-columns:minmax(0,1fr) 326px;min-height:0}
.zt-op .zt-op-bd.is-solo{grid-template-columns:minmax(0,1fr)}
.zt-op .zt-op-main{overflow-x:hidden;overflow-y:auto;padding:1.15em 1.55em 1.65em;min-width:0;overscroll-behavior:contain;scrollbar-width:thin;scrollbar-color:var(--zto-edge) transparent;background:var(--zto-surf0);background-image:var(--zto-noise)}
.zt-op .zt-op-step-in{animation:zt-op-in .26s ease both}
.zt-op .zt-op-aside{overflow-x:hidden;overflow-y:auto;border-left:1px solid var(--zto-edge);min-width:0;background:var(--zto-surf1);background-image:var(--zto-noise);overscroll-behavior:contain;scrollbar-width:thin;scrollbar-color:var(--zto-edge) transparent}
.zt-op .zt-op-as-bar{display:none}
.zt-op .zt-op-as-body{display:grid;gap:.95em;padding:1.1em 1.05em 1.45em}
.zt-op .zt-op-as-who{display:grid;grid-template-columns:auto minmax(0,1fr);gap:.75em;align-items:center;padding:.65em .75em;border-radius:var(--zto-r-md);border:1px solid var(--zto-edge);background:var(--zto-surf2);box-shadow:var(--zto-shadow-sm),inset 0 1px 0 var(--zto-bevel)}
.zt-op .zt-op-as-who .n{font-weight:800;font-size:1.12em;overflow-wrap:anywhere;line-height:1.3}
.zt-op .zt-op-as-who .m{font-size:.84em;color:var(--zto-dim);overflow-wrap:anywhere}
.zt-op .zt-op-as-eye{display:grid;justify-items:center;gap:.45em;text-align:center;padding:.6em 0 .2em}
.zt-op .zt-op-as-eye .c{font-size:.84em;color:var(--zto-dim);padding:.16em .68em;border-radius:999px;background:var(--zto-inset);border:1px solid var(--zto-line2)}
.zt-op .zt-op-as-h{display:flex;align-items:center;gap:.4em;font-size:.76em;font-weight:700;letter-spacing:.28em;color:var(--zto-sub-hi);border-bottom:1px solid var(--zto-line2);padding-bottom:.25em;margin-bottom:.42em}
.zt-op .zt-op-as-h::before{content:"";width:5px;height:5px;border-radius:1px;transform:rotate(45deg);background:var(--zto-sub);flex:none}
.zt-op .zt-op-ft{display:flex;align-items:center;justify-content:space-between;gap:.8em;padding:.65em 1.5em;background:linear-gradient(180deg,var(--zto-surf1),var(--zto-surf2));border-top:1px solid var(--zto-edge)}
.zt-op .zt-op-ft .mid{font-size:.84em;color:var(--zto-dim);text-align:center;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.zt-op .zt-op-sec{margin-bottom:1.45em;min-width:0}
.zt-op .zt-op-sec>h3{font-size:1.03em;font-weight:800;letter-spacing:.14em;display:flex;flex-wrap:wrap;align-items:center;gap:.25em .7em;margin-bottom:.68em;padding-bottom:.38em;border-bottom:1px solid var(--zto-edge)}
.zt-op .zt-op-sec>h3::before{content:"";width:7px;height:7px;border-radius:1.5px;transform:rotate(45deg);background:var(--zto-sub);box-shadow:0 0 0 2px var(--zto-sub-soft);flex:none}
.zt-op .zt-op-sec>h3 small{font-size:.8em;font-weight:400;letter-spacing:.02em;color:var(--zto-dim)}
.zt-op .zt-op-lead{color:var(--zto-dim);margin-bottom:1em;max-width:60em}
.zt-op .zt-op-stack{display:grid;gap:.6em;min-width:0}
.zt-op .zt-op-rowf{display:flex;flex-wrap:wrap;align-items:center;gap:.5em .8em}
.zt-op .zt-op-eras{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:.7em}
.zt-op .zt-op-era .id{color:var(--zto-sub-hi)}
.zt-op .zt-op-era .bk{font-size:.8em;font-weight:400;color:var(--zto-dim);letter-spacing:.04em}
.zt-op .zt-op-cores{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:.7em}
.zt-op .zt-op-tri{display:grid;grid-template-columns:minmax(0,.9fr) minmax(0,1.15fr) minmax(0,1.6fr);gap:.75em;align-items:start}
.zt-op .zt-op-col{border-radius:var(--zto-r-lg);border:1px solid var(--zto-edge);background:var(--zto-surf1);box-shadow:var(--zto-shadow-sm);max-height:min(60vh,560px);overflow:auto;scrollbar-width:thin;scrollbar-color:var(--zto-edge) transparent;min-width:0}
.zt-op .zt-op-col>h4{position:sticky;top:0;z-index:1;background:var(--zto-surf2);padding:.44em .8em;font-size:.8em;letter-spacing:.2em;color:var(--zto-dim);border-bottom:1px solid var(--zto-edge)}
.zt-op .zt-op-row{display:block;width:100%;padding:.52em .78em;border-bottom:1px solid var(--zto-line2);text-align:left;min-height:2.8em;transition:background-color .15s}
.zt-op .zt-op-row:hover{background:var(--zto-sub-soft)}
.zt-op .zt-op-row.is-on{background:var(--zto-main-soft);box-shadow:inset 3px 0 0 var(--zto-sub)}
.zt-op .zt-op-row .t{display:block;font-weight:700;overflow-wrap:anywhere}
.zt-op .zt-op-row .m{display:block;font-size:.8em;color:var(--zto-dim)}
.zt-op .zt-op-det{padding:.85em .95em;display:grid;gap:.8em}
.zt-op .zt-op-det h5{font-size:.76em;letter-spacing:.28em;color:var(--zto-faint);margin-bottom:.3em}
.zt-op .zt-op-quote{border-left:2.5px solid var(--zto-sub);padding:.15em 0 .15em .8em;overflow-wrap:anywhere}
.zt-op .zt-op-win{display:flex;flex-wrap:wrap;gap:.32em}
.zt-op .zt-op-win span{border-radius:var(--zto-r-sm);border:1px solid var(--zto-edge);background:var(--zto-surf2);padding:.08em .58em;font-size:.88em;overflow-wrap:anywhere}
.zt-op .zt-op-win span.cur{border-color:var(--zto-sub);background:var(--zto-sub-soft)}
.zt-op .zt-op-pt{display:grid;grid-template-columns:auto minmax(0,1fr);gap:.6em;align-items:start;width:100%;padding:.55em .72em;border-radius:var(--zto-r-md);border:1px solid var(--zto-edge);background:var(--zto-surf2);text-align:left;transition:border-color .15s,background-color .15s}
.zt-op .zt-op-pt b{color:var(--zto-sub-hi)}
.zt-op .zt-op-pt.is-on{border-color:var(--zto-sub);background:var(--zto-sub-soft);box-shadow:inset 3px 0 0 var(--zto-sub)}
.zt-op .zt-op-avz{display:grid;grid-template-columns:auto minmax(0,1fr);gap:1em;align-items:start;padding:.85em .95em;border-radius:var(--zto-r-lg);border:1px solid var(--zto-edge);background:var(--zto-surf1);box-shadow:var(--zto-shadow-sm),inset 0 1px 0 var(--zto-bevel)}
.zt-op .zt-op-avbtn{display:block;position:relative}
.zt-op .zt-op-facepair{display:flex;flex-wrap:wrap;align-items:center;justify-content:center;gap:8px;min-width:0}
.zt-op .zt-op-portrait{display:block;width:108px;max-width:100%;aspect-ratio:3/4;box-sizing:border-box;object-fit:cover;border:1.5px solid #C89B40;background:#080C0E}
@media(max-width:600px){.zt-op .zt-op-avz{grid-template-columns:minmax(0,1fr)}}
.zt-op .zt-op-avbtn::after{content:"换";position:absolute;right:3px;bottom:3px;font-size:.74em;line-height:1.45;padding:0 .42em;border-radius:3px;background:var(--zto-sub);color:var(--zto-bg);font-weight:700}
.zt-op .zt-op-roster{display:grid;grid-template-columns:repeat(auto-fill,minmax(162px,1fr));gap:.45em;max-height:min(44vh,400px);overflow:auto;padding:.55em;border-radius:var(--zto-r-lg);border:1px solid var(--zto-edge);background:var(--zto-surf1);scrollbar-width:thin;scrollbar-color:var(--zto-edge) transparent}
.zt-op .zt-op-rc{display:grid;grid-template-columns:44px minmax(0,1fr);gap:.55em;align-items:center;padding:.38em .48em;border-radius:var(--zto-r-md);border:1px solid var(--zto-line2);background:var(--zto-surf2);text-align:left;min-width:0;transition:border-color .15s,background-color .15s}
.zt-op .zt-op-rc:hover{border-color:var(--zto-edge-hi)}
.zt-op .zt-op-rc.is-on{border-color:var(--zto-sub);background:var(--zto-sub-soft);box-shadow:inset 3px 0 0 var(--zto-sub)}
.zt-op .zt-op-rc .n{font-weight:700;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;display:block}
.zt-op .zt-op-rc .m{font-size:.76em;color:var(--zto-dim);overflow:hidden;text-overflow:ellipsis;white-space:nowrap;display:block}
.zt-op .zt-op-luckbar{display:flex;flex-wrap:wrap;align-items:center;gap:.4em 1.2em;padding:.6em .9em;border-radius:var(--zto-r-md);border:1px solid var(--zto-edge);background:var(--zto-surf2);position:sticky;top:-1.1em;z-index:3;margin-bottom:.8em;box-shadow:var(--zto-shadow-sm)}
.zt-op .zt-op-luckbar b{font-size:1.25em}
.zt-op .zt-op-luckbar .sp{flex:1 1 auto}
.zt-op .zt-op-lkgrid{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:.52em}
.zt-op .zt-op-lk{display:grid;grid-template-columns:minmax(0,1fr) auto;border-radius:var(--zto-r-md);border:1px solid var(--zto-edge);background:var(--zto-surf2);min-width:0}
.zt-op .zt-op-lk.is-on{border-color:var(--lk);background:var(--zto-surf3);box-shadow:inset 3px 0 0 var(--lk)}
.zt-op .zt-op-lk .pick{display:grid;grid-template-columns:auto minmax(0,1fr) auto;gap:.1em .6em;align-items:start;padding:.55em .7em;text-align:left;min-width:0}
.zt-op .zt-op-lk .tier{grid-row:1/4;width:1.9em;height:1.9em;border-radius:var(--zto-r-sm);display:grid;place-items:center;font-weight:900;border:1px solid var(--lk);box-shadow:inset 0 -3px 0 var(--lk)}
.zt-op .zt-op-lk .nm{font-weight:700;overflow-wrap:anywhere}
.zt-op .zt-op-lk .cost{font-size:.82em;white-space:nowrap;color:var(--zto-dim)}
.zt-op .zt-op-lk .ds{grid-column:2/4;font-size:.86em;color:var(--zto-dim);overflow-wrap:anywhere}
.zt-op .zt-op-lk .cd{grid-column:2/4;font-size:.8em;color:var(--zto-faint);overflow-wrap:anywhere}
.zt-op .zt-op-lk .lock{width:2.6em;border-left:1px solid var(--zto-line2);display:grid;place-items:center;font-size:.82em;color:var(--zto-faint)}
.zt-op .zt-op-lk .lock.is-on{color:var(--zto-bg);background:var(--lk)}
.zt-op .zt-op-it{display:grid;grid-template-columns:minmax(0,1fr) auto;gap:.14em .7em;align-items:start;width:100%;padding:.6em .78em;border-radius:var(--zto-r-md);border:1px solid var(--zto-edge);background:var(--zto-surf1);box-shadow:var(--zto-shadow-sm),inset 0 1px 0 var(--zto-bevel);text-align:left;min-width:0;transition:border-color .15s,background-color .15s}
.zt-op .zt-op-it:hover{border-color:var(--zto-edge-hi)}
.zt-op .zt-op-it.is-on{border-color:var(--zto-sub);background:var(--zto-surf2);box-shadow:inset 3px 0 0 var(--zto-sub),var(--zto-shadow-sm)}
.zt-op .zt-op-it .nm{font-weight:700;overflow-wrap:anywhere}
.zt-op .zt-op-it .ds{grid-column:1/-1;font-size:.84em;color:var(--zto-dim);overflow-wrap:anywhere}
.zt-op .zt-op-it .ow{grid-column:1/-1;font-size:.84em;color:var(--zto-warn);overflow-wrap:anywhere}
.zt-op .zt-op-shield{font-size:.78em;font-weight:800;padding:.05em .52em;border-radius:var(--zto-r-sm);border:1px solid var(--zto-sub);background:var(--zto-sub-soft);color:var(--zto-sub-hi);white-space:nowrap;letter-spacing:.04em}
.zt-op .zt-op-shield.lv3,.zt-op .zt-op-shield.lv4{background:var(--zto-sub);color:var(--zto-bg)}
.zt-op .zt-op-pal{display:flex;flex-wrap:wrap;gap:.44em}
.zt-op .zt-op-pc{display:grid;grid-template-columns:auto auto;gap:.48em;align-items:center;padding:.28em .72em .28em .34em;border-radius:var(--zto-r-md);border:1px solid var(--zto-edge);background:var(--zto-surf2);box-shadow:inset 0 1px 0 var(--zto-bevel);min-height:2.35em;transition:border-color .15s}
.zt-op .zt-op-pc:hover{border-color:var(--zto-edge-hi)}
.zt-op .zt-op-pc i{width:1.55em;height:1.55em;border-radius:50%;border:1px solid rgba(255,244,214,.32);display:block;box-shadow:inset 0 1px 2px rgba(255,255,255,.25)}
.zt-op .zt-op-pc.is-on{border-color:var(--zto-sub);background:var(--zto-sub-soft);box-shadow:inset 0 -2px 0 var(--zto-sub),var(--zto-shadow-sm)}
.zt-op input.zt-op-color{width:3em;height:2.3em;padding:2px;border-radius:var(--zto-r-sm);border:1px solid var(--zto-edge);background:var(--zto-inset);cursor:pointer}
.zt-op .zt-op-issues{display:grid;gap:.35em}
.zt-op .zt-op-issue{display:flex;gap:.6em;align-items:baseline;padding:.42em .78em;border-radius:var(--zto-r-sm);border:1px solid var(--zto-edge);background:var(--zto-surf1);text-align:left;width:100%}
.zt-op .zt-op-issue.is-hard{border-color:var(--zto-warn);background:var(--zto-warn-soft)}
.zt-op .zt-op-issue b{white-space:nowrap;color:var(--zto-sub-hi)}
.zt-op .zt-op-sealrow{display:flex;flex-wrap:wrap;align-items:center;gap:.8em 1.2em;padding:1.05em 1.15em;border-radius:var(--zto-r-lg);border:1px solid var(--zto-edge-hi);background:linear-gradient(180deg,var(--zto-surf2),var(--zto-surf1));box-shadow:var(--zto-shadow-md),inset 0 1px 0 var(--zto-bevel)}
.zt-op .zt-op-sealrow p{flex:1 1 16em;color:var(--zto-dim);font-size:.9em;min-width:0}

/* 岁月道果 · 三十槽玉简命匣矩阵 + 详情台 */
.zt-op .zt-arch-matrix{display:grid;grid-template-columns:repeat(5,minmax(0,1fr));gap:.48em}
.zt-op .zt-arch-tablet{position:relative;display:grid;gap:.18em;align-content:space-between;min-height:78px;padding:.48em .6em;border-radius:var(--zto-r-md);border:1px solid var(--zto-edge);background:var(--zto-inset);text-align:left;min-width:0;transition:border-color .16s ease,transform .16s ease,box-shadow .16s ease}
.zt-op .zt-arch-tablet.is-empty{border-style:dashed;opacity:.76}
.zt-op .zt-arch-tablet.is-empty:hover{opacity:1;border-color:var(--zto-edge-hi)}
.zt-op .zt-arch-tablet.is-full{background:linear-gradient(180deg,var(--zto-surf2),var(--zto-surf1));border-color:var(--zto-edge-hi);box-shadow:var(--zto-shadow-sm),inset 0 1px 0 var(--zto-bevel),inset 0 -3px 0 var(--zto-sub)}
.zt-op .zt-arch-tablet:hover{transform:translateY(-1px);border-color:var(--zto-sub)}
.zt-op .zt-arch-tablet.is-sel{border-color:var(--zto-sub-hi);box-shadow:0 0 0 2px var(--zto-sub-soft),var(--zto-shadow-md),inset 0 1px 0 var(--zto-bevel)}
.zt-op .zt-arch-tablet .th{display:flex;justify-content:space-between;align-items:center;gap:.35em;font-size:.74em}
.zt-op .zt-arch-tablet .sno{font-weight:800;color:var(--zto-sub-hi);letter-spacing:.06em}
.zt-op .zt-arch-tablet .era{padding:.05em .4em;border-radius:3px;background:var(--zto-sub-soft);border:1px solid var(--zto-edge-hi);color:var(--zto-sub-hi);font-size:.92em;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;max-width:72%}
.zt-op .zt-arch-tablet.is-empty .era{background:transparent;border-color:var(--zto-line2);color:var(--zto-faint)}
.zt-op .zt-arch-tablet .role{font-weight:800;font-size:.96em;color:var(--zto-ink);white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.zt-op .zt-arch-tablet .meta{font-size:.76em;color:var(--zto-dim);white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.zt-op .zt-arch-tablet .ts{font-size:.72em;color:var(--zto-faint);white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.zt-op .zt-arch-detail{margin-bottom:.9em;padding:.85em 1.05em;border-radius:var(--zto-r-lg);border:1px solid var(--zto-edge-hi);background:linear-gradient(180deg,var(--zto-surf2),var(--zto-surf1));box-shadow:var(--zto-shadow-md),inset 0 1px 0 var(--zto-bevel);display:grid;gap:.62em}
.zt-op .zt-arch-detail-hd{display:flex;flex-wrap:wrap;justify-content:space-between;align-items:center;gap:.5em;padding-bottom:.48em;border-bottom:1px solid var(--zto-edge)}
.zt-op .zt-arch-detail-hd b{font-size:1.08em;letter-spacing:.08em}
.zt-op .zt-arch-detail-grid{display:grid;grid-template-columns:repeat(auto-fit,minmax(170px,1fr));gap:.42em .9em;font-size:.86em}
.zt-op .zt-arch-detail-grid div{display:grid;gap:.08em;min-width:0}
.zt-op .zt-arch-detail-grid span{font-size:.82em;color:var(--zto-faint)}
.zt-op .zt-arch-detail-grid strong{font-weight:700;color:var(--zto-ink);overflow-wrap:anywhere}
.zt-op .zt-arch-detail-ac{display:flex;flex-wrap:wrap;gap:.45em;padding-top:.45em;border-top:1px solid var(--zto-line2)}
.zt-op .zt-op-slots{display:grid;grid-template-columns:repeat(auto-fill,minmax(236px,1fr));gap:.55em}
.zt-op .zt-op-slot{border-radius:var(--zto-r-md);border:1px solid var(--zto-edge);background:var(--zto-surf2);padding:.62em .75em;display:grid;gap:.3em;align-content:start;min-width:0;box-shadow:var(--zto-shadow-sm),inset 0 1px 0 var(--zto-bevel)}
.zt-op .zt-op-slot.is-empty{border-style:dashed;background:var(--zto-inset);box-shadow:none}
.zt-op .zt-op-slot .h{display:flex;justify-content:space-between;gap:.6em;align-items:baseline}
.zt-op .zt-op-slot .h b{overflow:hidden;text-overflow:ellipsis;white-space:nowrap;min-width:0}
.zt-op .zt-op-slot .h span{font-size:.78em;color:var(--zto-faint);white-space:nowrap}
.zt-op .zt-op-slot .m{font-size:.84em;color:var(--zto-dim);overflow-wrap:anywhere}
.zt-op .zt-op-slot .ac{display:flex;flex-wrap:wrap;gap:.3em;margin-top:.2em}

/* 圣物铭牌皮肤卡 & 器物分段槽 */
.zt-op .zt-op-skins{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:.65em}
.zt-op .zt-op-skin{position:relative;display:grid;gap:.38em;padding:.82em .9em;border-radius:var(--zto-r-lg);border:1px solid rgba(180,165,135,.32);text-align:left;min-width:0;box-shadow:var(--zto-shadow-sm),inset 0 1px 0 rgba(255,255,255,.16);transition:transform .16s ease,border-color .16s ease,box-shadow .16s ease;overflow:hidden}
.zt-op .zt-op-skin:hover{transform:translateY(-1px);border-color:var(--zto-sub)}
.zt-op .zt-op-skin.is-on{border-color:var(--zto-sub);box-shadow:0 0 0 2px var(--zto-sub-soft),var(--zto-shadow-md),inset 0 1px 0 rgba(255,244,214,.28)}
.zt-op .zt-op-skin .sk-hd{display:flex;justify-content:space-between;align-items:center;gap:.4em}
.zt-op .zt-op-skin .sk-hd b{font-size:1.02em;letter-spacing:.08em}
.zt-op .zt-op-skin .sk-tag{font-size:.72em;padding:.08em .48em;border-radius:999px;border:1px solid currentColor;opacity:.88;white-space:nowrap}
.zt-op .zt-op-skin small{opacity:.82;font-size:.82em}
.zt-op .zt-op-skin .sw{display:flex;gap:5px;margin-top:.12em}
.zt-op .zt-op-skin .sw i{width:1.15em;height:1.15em;border-radius:50%;display:block;border:1px solid rgba(255,255,255,.32);box-shadow:inset 0 1px 2px rgba(255,255,255,.28),0 1px 3px rgba(0,0,0,.35)}
.zt-op .zt-op-seg{display:inline-flex;flex-wrap:wrap;gap:3px;padding:3px;border-radius:var(--zto-r-md);border:1px solid var(--zto-edge);background:var(--zto-inset);box-shadow:inset 0 1px 3px rgba(0,0,0,.25)}
.zt-op .zt-op-seg button{min-height:2em;padding:.18em .82em;border-radius:var(--zto-r-sm);color:var(--zto-dim);font-size:.88em;transition:background-color .15s,color .15s,box-shadow .15s}
.zt-op .zt-op-seg button:hover{color:var(--zto-ink)}
.zt-op .zt-op-seg button.is-on{background:linear-gradient(180deg,var(--zto-surf3),var(--zto-surf2));color:var(--zto-sub-hi);font-weight:700;border:1px solid var(--zto-edge-hi);box-shadow:inset 0 1px 0 var(--zto-bevel),var(--zto-shadow-sm)}
.zt-op .zt-op-cklist{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:.4em}
.zt-op .zt-op-ckrow{display:grid;grid-template-columns:auto max-content minmax(0,1fr);gap:.55em;align-items:center;padding:.45em .75em;border-radius:var(--zto-r-md);border:1px solid var(--zto-edge);background:var(--zto-surf2);box-shadow:inset 0 1px 0 var(--zto-bevel)}
.zt-op .zt-op-ckrow i{width:.68em;height:.68em;border-radius:50%;border:1px solid var(--zto-faint);align-self:center}
.zt-op .zt-op-ckrow.ok i{background:var(--zto-main);border-color:var(--zto-main);box-shadow:0 0 6px var(--zto-main-soft)}
.zt-op .zt-op-ckrow.warn i{background:var(--zto-sub);border-color:var(--zto-sub)}
.zt-op .zt-op-ckrow.bad i{background:var(--zto-warn);border-color:var(--zto-warn)}
.zt-op .zt-op-ckrow span{color:var(--zto-dim);overflow-wrap:anywhere;font-size:.92em}
.zt-op .zt-op-layer{position:absolute;inset:0;z-index:8;display:grid;place-items:center;background:var(--zto-veil);padding:16px}
.zt-op .zt-op-cf{width:min(460px,100%);padding:1.25em 1.35em 1.15em;--bxbg:var(--zto-surf1);display:grid;gap:.82em}
.zt-op .zt-op-cf h4{font-size:1.1em;font-weight:800;letter-spacing:.16em}
.zt-op .zt-op-cf p{color:var(--zto-dim);overflow-wrap:anywhere;white-space:pre-line}
.zt-op .zt-op-cf .ac{display:flex;justify-content:flex-end;gap:.5em;flex-wrap:wrap}
.zt-op .zt-op-crop{width:min(420px,100%);padding:1.15em 1.25em;--bxbg:var(--zto-surf1);display:grid;gap:.75em;justify-items:center}
.zt-op .zt-op-crop canvas{width:240px;height:240px;max-width:100%;border-radius:var(--zto-r-md);border:1px solid var(--zto-sub);touch-action:none;cursor:grab;background:var(--zto-surf2)}
.zt-op .zt-op-crop input[type=range]{width:100%;accent-color:var(--zto-sub)}
.zt-op .zt-op-crop .ac{display:flex;flex-wrap:wrap;gap:.4em;justify-content:center}
.zt-op .zt-op-toast{position:absolute;left:50%;bottom:4.8em;transform:translateX(-50%);width:max-content;max-width:min(92%,560px);padding:.55em 1.1em;border-radius:var(--zto-r-md);border:1px solid var(--zto-sub);background:var(--zto-ink);color:var(--zto-bg);z-index:12;font-size:.92em;box-shadow:var(--zto-shadow-lg);overflow-wrap:anywhere;animation:zt-op-in .2s ease both}
.zt-op.zt-op-host .zt-op-toast{bottom:1em}
.zt-op .zt-op-edict{width:100%;min-height:9em;font-size:.92em}

@media (max-width:1100px){.zt-op .zt-op-eras{grid-template-columns:repeat(2,minmax(0,1fr))}.zt-op .zt-op-st{min-width:0;padding:.3em .4em .25em}.zt-op .zt-arch-matrix{grid-template-columns:repeat(3,minmax(0,1fr))}}
@media (max-width:900px){
.zt-op .zt-op-dlg,.zt-op .zt-op-dlg.is-sm{left:0;top:0;transform:none;width:100vw;height:100vh;height:100dvh;border-radius:0}
.zt-op .zt-op-hd{grid-template-columns:minmax(0,1fr) auto;padding:.6em .9em .4em}
.zt-op .zt-op-rail{grid-column:1/-1;grid-row:2;justify-content:space-between}
.zt-op .zt-op-st{flex:1 1 0;min-height:2.9em}
.zt-op .zt-op-st .l{display:none}
.zt-op .zt-op-st .zt-op-gua{width:1.5em;gap:3px}
.zt-op .zt-op-saved{display:none}
.zt-op .zt-op-x{width:2.85em;height:2.85em}
.zt-op .zt-op-bd{grid-template-columns:minmax(0,1fr);grid-template-rows:minmax(0,1fr) auto}
.zt-op .zt-op-main{padding:.9em .9em 1.3em}
.zt-op .zt-op-aside{border-left:0;border-top:1px solid var(--zto-edge);max-height:62vh;max-height:62dvh}
.zt-op .zt-op-as-bar{display:grid;grid-template-columns:auto minmax(0,1fr) auto;align-items:center;gap:.7em;width:100%;padding:.45em .9em;min-height:3.5em;text-align:left}
.zt-op .zt-op-as-bar .n{font-weight:700;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.zt-op .zt-op-as-bar .m{font-size:.8em;color:var(--zto-dim);overflow:hidden;text-overflow:ellipsis;white-space:nowrap;display:block}
.zt-op .zt-op-aside:not(.is-open) .zt-op-as-body{display:none}
.zt-op .zt-op-as-body{padding:.5em .9em 1.1em}
.zt-op .zt-op-ft{padding:.55em .9em}
.zt-op .zt-op-ft .mid{display:none}
.zt-op .zt-op-ft .zt-op-btn{flex:1 1 0;min-height:2.9em}
.zt-op .zt-op-eras,.zt-op .zt-op-cores,.zt-op .zt-op-tri,.zt-op .zt-op-g3,.zt-op .zt-op-g4,.zt-op .zt-op-lkgrid{grid-template-columns:minmax(0,1fr)}
.zt-op .zt-op-col{max-height:36vh}
.zt-op .zt-op-col.is-det{max-height:none}
.zt-op .zt-op-skins{grid-template-columns:repeat(2,minmax(0,1fr))}
.zt-op .zt-arch-matrix{grid-template-columns:repeat(2,minmax(0,1fr))}
.zt-op .zt-op-chip,.zt-op .zt-op-tab{min-height:2.6em}
.zt-op .zt-op-luckbar{top:-.9em}
.zt-op .zt-op-cklist{grid-template-columns:minmax(0,1fr)}
.zt-op .zt-op-ckrow{grid-template-columns:auto minmax(0,1fr)}
.zt-op .zt-op-ckrow span{grid-column:2}
}
@media (max-width:520px){.zt-op .zt-op-g2{grid-template-columns:minmax(0,1fr)}.zt-op .zt-op-avz{grid-template-columns:minmax(0,1fr);justify-items:start}.zt-op .zt-op-roster{grid-template-columns:repeat(2,minmax(0,1fr))}}

/* 减动效：reduced 只留星点缓慢明灭；off 全停。系统级「减少动态效果」等同 reduced */
.zt-op[data-zt-motion="reduced"] .zt-op-drift,.zt-op[data-zt-motion="reduced"] .zt-sea-aura,.zt-op[data-zt-motion="reduced"] .zt-op-step-in,.zt-op[data-zt-motion="reduced"] .zt-op-toast{animation:none}
.zt-op[data-zt-motion="reduced"] .zt-op-star,.zt-op[data-zt-motion="reduced"] .zt-op-spark{animation-duration:11s}
.zt-op[data-zt-motion="off"] *,.zt-op[data-zt-motion="off"] *::before,.zt-op[data-zt-motion="off"] *::after{animation:none!important;transition:none!important}
@media (prefers-reduced-motion:reduce){.zt-op .zt-op-drift,.zt-op .zt-sea-aura,.zt-op .zt-op-step-in,.zt-op .zt-op-toast{animation:none}.zt-op .zt-op-star,.zt-op .zt-op-spark{animation-duration:11s}.zt-op *{transition-duration:.01ms!important}}

/* 九龙主画与入世首屏共用一块墨底，图与操作独立取景。 */
.zt-op.zt-op-host.zt-cover-host{background:#111718;border:1px solid rgba(200,155,64,.26);border-radius:10px;box-shadow:0 16px 44px rgba(0,0,0,.62)}
.zt-op.zt-op-host.zt-cover-host::before,.zt-op.zt-op-host.zt-cover-host::after{content:none}
.zt-op .zt-altar-cover{background:#111718;color:#eee7d9}
.zt-op .zt-altar-scene{position:relative;overflow:hidden;background:#101719}
.zt-op .zt-altar-art{width:100%;height:auto;display:block;margin:0}
.zt-op .zt-altar-scene::after{content:"";position:absolute;inset:48% 0 0;pointer-events:none;background:linear-gradient(0deg,#111718 1%,transparent 36%)}
.zt-op .zt-altar-menu{display:grid;grid-template-columns:max-content minmax(0,1fr) max-content;align-items:center;gap:.3rem clamp(1rem,3.2cqw,2.5rem);padding:.45rem clamp(1.1rem,4cqw,3rem) .9rem;background:#111718}
.zt-op .zt-altar-primary-row{display:flex;align-items:center}
.zt-op h2.zt-altar-title{position:absolute;z-index:1;left:4%;bottom:15%;margin:0;color:#eeeae0;font-family:"Source Han Serif SC","Noto Serif SC","Songti SC",SimSun,serif;font-size:clamp(2.35rem,6.6cqw,4.7rem);font-weight:650;line-height:1.14;letter-spacing:.035em;text-shadow:0 2px 14px #101619}
.zt-op .zt-altar-secondary-row{display:flex;align-items:center;flex-wrap:wrap;column-gap:clamp(.75rem,2.4cqw,1.6rem);row-gap:.12rem}
.zt-op .zt-altar-menu .zt-altar-action{display:inline-flex;gap:.7em;align-items:center;justify-content:center;min-height:44px;width:auto;padding:.2em 0;border:0;background:none;color:#cbc7bb;line-height:1.25;letter-spacing:.035em;font-size:clamp(.94rem,1.35cqw,1.04rem);box-shadow:none;text-shadow:none}
.zt-op .zt-altar-menu .zt-altar-action.is-off{color:#aba99f}
.zt-op .zt-altar-menu .zt-altar-action:hover,.zt-op .zt-altar-menu .zt-altar-action:focus-visible{color:#fff7e3;text-decoration:underline;text-underline-offset:.35em}
.zt-op .zt-altar-menu .zt-altar-seal{min-height:clamp(44px,5.2cqw,55px);padding:.55em 1.15em;background:linear-gradient(180deg,#eadbb5,#d8c699);color:#1a221e;border-radius:var(--zto-r-sm);border:1px solid rgba(255,244,214,.42);box-shadow:0 4px 14px rgba(0,0,0,.45),inset 0 1px 0 rgba(255,255,255,.45);letter-spacing:.04em;font-size:clamp(1rem,1.8cqw,1.25rem);font-weight:700}
.zt-op .zt-altar-menu .zt-altar-seal:hover,.zt-op .zt-altar-menu .zt-altar-seal:focus-visible{background:linear-gradient(180deg,#f5e7c4,#e4d2a5);color:#121916;text-decoration:none}
.zt-op .zt-altar-arrow{position:relative;display:block;flex:none;width:1.05em;height:1px;background:currentColor}
.zt-op .zt-altar-arrow::after{content:"";position:absolute;right:0;top:50%;width:.39em;height:.39em;border-right:1px solid;border-top:1px solid;transform:translateY(-50%) rotate(45deg)}
.zt-op .zt-altar-menu .zt-altar-action:focus-visible,.zt-op .zt-altar-checks summary:focus-visible{outline:2px solid #f2d79e;outline-offset:3px}
.zt-op .zt-altar-checks{display:block;justify-self:end;max-width:100%;color:#b8b7aa}
.zt-op .zt-altar-checks summary{display:flex;align-items:center;gap:.4em;min-height:38px;width:fit-content;margin-left:auto;cursor:pointer;font-size:.84rem;list-style:none}
.zt-op .zt-altar-checks summary::before{content:"";width:.4em;height:.4em;border-right:1px solid;border-bottom:1px solid;transform:rotate(-45deg)}
.zt-op .zt-altar-checks[open] summary::before{transform:rotate(45deg)}
.zt-op .zt-altar-checks .zt-op-checks{background:transparent;border:0;padding:0 0 .6rem}
.zt-op .zt-altar-checks[open]{grid-column:1/-1;justify-self:stretch}
@container ztop (max-width:539px){
  .zt-op h2.zt-altar-title{left:5%;bottom:20%}
  .zt-op .zt-altar-menu{grid-template-columns:minmax(0,1fr) auto;row-gap:0;padding-top:0;padding-bottom:.4rem}
  .zt-op .zt-altar-secondary-row{grid-column:1/-1;grid-row:2;column-gap:1.1rem}
  .zt-op .zt-altar-checks:not([open]){grid-column:2;grid-row:1}
  .zt-op .zt-altar-checks summary{min-height:44px}
}

/* 同一八步向导中，择纪只展开已选时代的资料。 */
.zt-op .zt-era-layout{display:grid;gap:clamp(1rem,2.4vw,1.8rem)}
.zt-op .zt-era-list{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:4px 1rem;border-block:1px solid var(--zto-edge);padding:.45rem 0}
.zt-op .zt-era-pick{box-sizing:border-box;display:flex;align-items:center;justify-content:space-between;gap:.45rem;min-height:46px;width:100%;padding:.52rem .72rem;border-radius:var(--zto-r-sm);color:var(--zto-ink);background:none;text-align:left;border-bottom:1px solid var(--zto-line2);font-size:1rem;transition:background-color .15s}
.zt-op .zt-era-pick:hover,.zt-op .zt-era-pick:focus-visible{background:var(--zto-sub-soft)}
.zt-op .zt-era-pick.is-on{box-shadow:inset 3px 0 var(--zto-sub);background:var(--zto-sub-soft);font-weight:800;color:var(--zto-sub-hi)}
.zt-op .zt-era-pick.is-on::after{content:"✓";font-family:system-ui,sans-serif;font-size:.8rem}
.zt-op .zt-era-entry{padding:1rem 1.15rem;border-radius:var(--zto-r-lg);border:1px solid var(--zto-edge);background:var(--zto-surf1);box-shadow:var(--zto-shadow-sm),inset 0 1px 0 var(--zto-bevel)}
.zt-op .zt-era-entry h3{font-size:clamp(1.35rem,2.2vw,1.9rem);font-weight:700;line-height:1.42;letter-spacing:.025em;margin:0 0 .45rem;color:var(--zto-ink)}
.zt-op .zt-era-entry>p{color:var(--zto-ink);font-size:1rem;line-height:1.72;max-width:47em}
.zt-op .zt-era-entry .zt-op-kv{grid-template-columns:max-content minmax(0,1fr);gap:.42rem 1rem;margin-top:1.1rem;font-size:.94rem;line-height:1.6}
.zt-op .zt-op-wizard{border:1px solid var(--zto-edge);background:var(--zto-surf0);box-shadow:var(--zto-shadow-lg)}
.zt-op .zt-op-wizard::after{opacity:.42}
.zt-op .zt-op-wizard .zt-op-card.zt-coffin-box{background:var(--zto-surf1)}
.zt-op .zt-op-wizard .zt-op-card.is-on{background:var(--zto-surf2);box-shadow:inset 3px 0 var(--zto-sub),var(--zto-shadow-md),inset 0 1px 0 var(--zto-bevel)}
.zt-op .zt-op-wizard .zt-op-main{background:var(--zto-surf0);padding:clamp(1rem,2.2vw,1.9rem)}
.zt-op .zt-op-wizard .zt-op-lead{font-size:.98rem;line-height:1.6;margin-bottom:1.1rem}
.zt-op .zt-op-wizard .zt-op-hd{padding-top:.85rem;padding-bottom:.68rem}
.zt-op .zt-op-wizard .zt-op-hd-t small{letter-spacing:.06em}
.zt-op .zt-op-wizard .zt-op-ft .zt-op-btn{min-height:42px}
.zt-op .zt-op-st .zt-rail-short{display:none}
@media(max-width:900px){.zt-op .zt-op-wizard{width:100%;max-width:100%}.zt-op .zt-op-wizard .zt-op-rail{gap:0;overflow-x:auto;justify-content:space-between;scrollbar-width:thin}.zt-op .zt-op-wizard .zt-op-st{min-width:42px;min-height:44px;padding:.15rem}.zt-op .zt-op-wizard .zt-op-st .zt-op-gua,.zt-op .zt-op-wizard .zt-op-st .zt-rail-full{display:none}.zt-op .zt-op-wizard .zt-op-st .zt-rail-short{display:block;font-size:.84rem}.zt-op .zt-op-wizard .zt-op-hd{row-gap:.25rem}.zt-op .zt-era-list{column-gap:.4rem}}

/* ── 第三步 · 十二叙事核心 + 双核 + 自定义母题 ── */
.zt-op .zt-core-bar{display:flex;flex-wrap:wrap;align-items:center;gap:.45em .9em;padding:.65em .9em;border-radius:var(--zto-r-md);border:1px solid var(--zto-edge);background:var(--zto-surf2);box-shadow:var(--zto-shadow-sm),inset 0 1px 0 var(--zto-bevel);margin-bottom:.95em}
.zt-op .zt-core-pill{display:inline-flex;align-items:center;gap:.35em;padding:.18em .65em;border-radius:var(--zto-r-sm);border:1px solid var(--zto-sub);background:var(--zto-sub-soft);font-size:.86em;font-weight:700}
.zt-op .zt-core-pill.is-sub{border-color:var(--zto-main);background:var(--zto-main-soft)}
.zt-op .zt-op-cores{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:.8em}
.zt-op .zt-core-card{padding:0;overflow:hidden;display:grid;grid-template-rows:auto 1fr}
.zt-op .zt-core-card.is-sub{box-shadow:inset 3px 0 var(--zto-main),var(--zto-shadow-md)}
.zt-op .zt-core-media{position:relative;aspect-ratio:16/9;background:#090d0f;overflow:hidden;border-bottom:1px solid var(--zto-line2)}
.zt-op .zt-core-media img{width:100%;height:100%;object-fit:cover;display:block}
.zt-op .zt-core-media::after{content:"";position:absolute;inset:42% 0 0;pointer-events:none;background:linear-gradient(0deg,rgba(8,12,14,.9),transparent)}
.zt-op .zt-core-badges{position:absolute;left:.65em;right:.65em;bottom:.5em;z-index:1;display:flex;flex-wrap:wrap;justify-content:space-between;align-items:center;gap:.35em}
.zt-op .zt-core-num{font-weight:800;font-size:1.02em;color:#f3ede0;text-shadow:0 1px 6px #000}
.zt-op .zt-core-body{padding:.75em .9em .85em;display:grid;gap:.45em;align-content:space-between}
.zt-op .zt-core-foot{display:flex;flex-wrap:wrap;align-items:center;justify-content:space-between;gap:.4em;padding-top:.4em;border-top:1px solid var(--zto-line2)}
.zt-op .zt-core-custom{margin-top:1.1em;padding:.9em 1em;border-radius:var(--zto-r-lg);border:1px solid var(--zto-edge);background:var(--zto-surf1);box-shadow:var(--zto-shadow-sm),inset 0 1px 0 var(--zto-bevel)}

/* ── 第六步 · 天书命盘（暗底岩彩双栏 + 216 玉牌库 + 无字命简） ── */
.zt-op .zt-mp-layout{display:grid;grid-template-columns:minmax(256px,296px) minmax(0,1fr);gap:1em;align-items:start}
.zt-op .zt-mp-compass{position:sticky;top:-.5em;border-radius:var(--zto-r-lg);border:1px solid var(--zto-edge);background:var(--zto-surf2);box-shadow:var(--zto-shadow-md),inset 0 1px 0 var(--zto-bevel);padding:.85em;display:grid;gap:.7em;min-width:0}
.zt-op .zt-mp-cbar{display:none}
.zt-op .zt-mp-cbody{display:grid;gap:.68em}
.zt-op .zt-mp-wheel{position:relative;width:100%;max-width:238px;aspect-ratio:1/1;margin:0 auto;border-radius:50%;padding:4px;border:2px solid var(--zto-sub);background:radial-gradient(circle,rgba(200,155,64,.18),#080c0e 72%);box-shadow:0 6px 20px rgba(0,0,0,.55),inset 0 0 12px rgba(200,155,64,.2);overflow:hidden}
.zt-op .zt-mp-wheel>img{width:100%;height:100%;object-fit:cover;border-radius:50%;opacity:.92;pointer-events:none}
.zt-op .zt-mp-wheel::after{content:"";position:absolute;inset:0;border-radius:50%;pointer-events:none;background:radial-gradient(circle,transparent 38%,rgba(8,12,14,.55) 100%)}
.zt-op .zt-mp-hub{position:absolute;left:50%;top:50%;transform:translate(-50%,-50%);z-index:2;width:36%;aspect-ratio:1/1;border:1px solid var(--zto-sub);background:rgba(10,14,16,.9);border-radius:50%;display:grid;place-items:center;text-align:center;padding:.25em;line-height:1.2;box-shadow:0 2px 10px rgba(0,0,0,.6)}
.zt-op .zt-mp-hub b{font-size:1.12em;color:#F3DFAD}
.zt-op .zt-mp-hub small{font-size:.7em;color:#C9B996}
.zt-op .zt-mp-node{position:absolute;z-index:2;transform:translate(-50%,-50%);width:26px;height:26px;border-radius:50%;border:1px solid var(--lk,var(--zto-edge));background:rgba(12,16,18,.92);color:#F3EDE0;font-size:.74em;font-weight:800;display:grid;place-items:center;box-shadow:0 2px 6px rgba(0,0,0,.65);transition:transform .15s,border-color .15s}
.zt-op .zt-mp-node.is-empty{opacity:.45;border-style:dashed;background:rgba(12,16,18,.58)}
.zt-op .zt-mp-node:hover:not(:disabled){transform:translate(-50%,-50%) scale(1.12);border-color:var(--zto-sub)}
.zt-op .zt-mp-stats{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:.35em .6em;font-size:.84em;padding:.5em .65em;border-radius:var(--zto-r-md);border:1px solid var(--zto-line2);background:var(--zto-inset)}
.zt-op .zt-mp-stats span b{font-size:1.08em}
.zt-op .zt-mp-inlaid{display:grid;gap:.34em;max-height:190px;overflow-y:auto;scrollbar-width:thin;scrollbar-color:var(--zto-edge) transparent}
.zt-op .zt-mp-initem{display:grid;grid-template-columns:auto minmax(0,1fr) auto auto;gap:.35em;align-items:center;padding:.3em .48em;border-radius:var(--zto-r-sm);border:1px solid var(--zto-line2);background:var(--zto-surf1);font-size:.82em;min-width:0}
.zt-op .zt-mp-initem .nm{overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.zt-op .zt-mp-initem .tr{font-weight:800;padding:0 .35em;border-radius:3px;border:1px solid var(--lk,var(--zto-edge));font-size:.85em}
.zt-op .zt-mp-lib{display:grid;gap:.7em;min-width:0}
.zt-op .zt-mp-filters{display:grid;gap:.5em;padding:.75em .85em;border-radius:var(--zto-r-lg);border:1px solid var(--zto-edge);background:var(--zto-surf1);box-shadow:var(--zto-shadow-sm),inset 0 1px 0 var(--zto-bevel)}
.zt-op .zt-mp-plaque{position:relative;display:grid;grid-template-columns:minmax(0,1fr) auto;border-radius:var(--zto-r-md);border:1px solid var(--zto-edge);background:var(--zto-surf1);box-shadow:var(--zto-shadow-sm),inset 0 1px 0 var(--zto-bevel);min-width:0;overflow:hidden;transition:border-color .15s,transform .15s}
.zt-op .zt-mp-plaque:hover{border-color:var(--zto-edge-hi)}
.zt-op .zt-mp-plaque.is-on{border-color:var(--lk);background:var(--zto-surf2);box-shadow:inset 3px 0 0 var(--lk),var(--zto-shadow-md)}
.zt-op .zt-mp-plaque .pick{display:grid;grid-template-columns:auto minmax(0,1fr) auto;gap:.2em .62em;align-items:start;padding:.58em .72em;text-align:left;min-width:0;width:100%}
.zt-op .zt-mp-stone{grid-row:1/5;width:2.35em;height:2.35em;border-radius:var(--zto-r-sm);border:1px solid var(--lk);background-size:cover;background-position:center;display:grid;place-items:center;font-weight:900;color:#fff;text-shadow:0 1px 4px #000,0 0 2px #000;box-shadow:inset 0 0 0 1px rgba(0,0,0,.45),0 2px 6px rgba(0,0,0,.35)}
.zt-op .zt-mp-meta{display:flex;flex-wrap:wrap;align-items:center;gap:.35em;min-width:0}
.zt-op .zt-mp-era{font-size:.74em;padding:.04em .42em;border-radius:3px;border:1px solid var(--zto-edge);background:var(--zto-inset);color:var(--zto-dim);white-space:nowrap}
.zt-op .zt-mp-plaque .nm{font-weight:800;overflow-wrap:anywhere}
.zt-op .zt-mp-plaque .cost{font-size:.8em;white-space:nowrap;color:var(--zto-dim)}
.zt-op .zt-mp-plaque .ds{grid-column:2/4;font-size:.85em;color:var(--zto-dim);overflow-wrap:anywhere}
.zt-op .zt-mp-plaque .cd{grid-column:2/4;font-size:.79em;color:var(--zto-faint);overflow-wrap:anywhere}
.zt-op .zt-mp-plaque .tg{grid-column:2/4;font-size:.79em;color:var(--zto-sub-hi);overflow-wrap:anywhere}
.zt-op .zt-mp-plaque .lock{width:2.7em;border-left:1px solid var(--zto-line2);display:grid;place-items:center;font-size:.8em;color:var(--zto-faint);background:var(--zto-inset)}
.zt-op .zt-mp-plaque .lock.is-on{color:var(--lk);background:var(--zto-surf2);font-weight:800;border-left-color:var(--lk);box-shadow:inset 0 0 0 1px var(--lk)}
.zt-op .zt-mp-custom{margin-top:1em;padding:.9em 1em;border-radius:var(--zto-r-lg);border:1px solid var(--zto-edge);background:var(--zto-surf1);box-shadow:var(--zto-shadow-sm),inset 0 1px 0 var(--zto-bevel);display:grid;gap:.65em}

/* ── 第八步 · 流派配装 + 天道四法则 + 廿三款法器陈列柜 ── */
.zt-op .zt-gf-presets{display:grid;grid-template-columns:repeat(auto-fill,minmax(174px,1fr));gap:.6em}
.zt-op .zt-gf-preset{display:grid;gap:.24em;padding:.68em .8em;border-radius:var(--zto-r-md);border:1px solid var(--zto-edge);background:var(--zto-surf2);box-shadow:var(--zto-shadow-sm),inset 0 1px 0 var(--zto-bevel);text-align:left;min-width:0;transition:border-color .15s,background-color .15s,transform .15s}
.zt-op .zt-gf-preset:hover{border-color:var(--zto-sub);background:var(--zto-sub-soft);transform:translateY(-1px)}
.zt-op .zt-gf-preset b{font-size:.98em;letter-spacing:.08em}
.zt-op .zt-gf-preset small{font-size:.78em;color:var(--zto-sub-hi)}
.zt-op .zt-gf-preset span{font-size:.82em;color:var(--zto-dim);overflow-wrap:anywhere}
.zt-op .zt-gf-dials{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:.75em}
.zt-op .zt-gf-dial{padding:.75em .85em;border-radius:var(--zto-r-lg);border:1px solid var(--zto-edge);background:var(--zto-surf1);box-shadow:var(--zto-shadow-sm),inset 0 1px 0 var(--zto-bevel);display:grid;gap:.48em;min-width:0}
.zt-op .zt-gf-dial h4{font-size:.86em;font-weight:800;letter-spacing:.12em;color:var(--zto-sub-hi)}
.zt-op .zt-gf-cabinet{display:grid;grid-template-columns:repeat(auto-fill,minmax(256px,1fr));gap:.65em}
.zt-op .zt-gf-card{display:grid;grid-template-columns:72px minmax(0,1fr);gap:.7em;align-items:start;padding:.68em .75em;min-width:0}
.zt-op .zt-gf-art{width:72px;height:72px;padding:2px;border-radius:var(--zto-r-md);border:1px solid var(--zto-edge-hi);background:radial-gradient(circle at 50% 50%,rgba(200,155,64,.16),#090d0f 76%);box-shadow:0 4px 12px rgba(0,0,0,.42);overflow:hidden;flex:none}
.zt-op .zt-gf-art img{width:100%;height:100%;object-fit:cover;border-radius:4px;display:block}
.zt-op .zt-gf-info{display:grid;gap:.22em;min-width:0}
.zt-op .zt-gf-info .ln{font-size:.74em;color:var(--zto-sub-hi);letter-spacing:.08em}
.zt-op .zt-gf-forge{margin-top:.85em;padding:.9em 1em;border-radius:var(--zto-r-lg);border:1px solid var(--zto-sub);background:var(--zto-surf2);box-shadow:var(--zto-shadow-md),inset 0 1px 0 var(--zto-bevel);display:grid;gap:.6em}

@media(max-width:720px){
  .zt-op .zt-op-cores,.zt-op .zt-gf-dials{grid-template-columns:minmax(0,1fr)}
  .zt-op .zt-mp-layout{grid-template-columns:minmax(0,1fr)}
  .zt-op .zt-mp-compass{position:sticky;top:-.9em;z-index:4;padding:.55em .7em}
  .zt-op .zt-mp-cbar{display:flex;align-items:center;justify-content:space-between;gap:.5em;width:100%;min-height:2.6em;text-align:left;font-weight:700}
  .zt-op .zt-mp-compass:not(.is-open) .zt-mp-cbody{display:none}
  .zt-op .zt-gf-cabinet{grid-template-columns:minmax(0,1fr)}
}
.zt-op .zt-art-import-opening{display:flex;flex-wrap:wrap;align-items:center;justify-content:center;gap:.25em .8em;margin:.35em 0}.zt-op .zt-art-import-opening[hidden]{display:none}.zt-op .zt-art-import-opening button{font:inherit;color:inherit;background:transparent;border:1px solid currentColor;border-radius:4px;padding:.32em .7em;min-height:2.65em;cursor:pointer}.zt-op .zt-art-message{flex-basis:100%;font-size:.78em;line-height:1.45;text-align:center}
@media(prefers-reduced-motion:reduce){.zt-op .zt-mp-node,.zt-op .zt-gf-preset,.zt-op .zt-op-btn,.zt-op .zt-op-card,.zt-op .zt-arch-tablet,.zt-op .zt-op-skin{transition:none!important}}
`;

function injectStyle() {
  let st = D.getElementById(STYLE_ID);
  if (!st) { st = D.createElement('style'); st.id = STYLE_ID; (D.head || D.documentElement).appendChild(st); }
  const sheet = SKINS.map(skinCss).join('\n') + BASE_CSS;
  st.textContent = LOCAL_ART_EDITION ? localArtUI.css(sheet) : sheet;
}

/* ════════════════════════ 9. 公共部件 ════════════════════════ */

function ensureOverlay() {
  if (state.overlay && state.overlay.isConnected) return state.overlay;
  const old = D.getElementById(ROOT_ID);
  if (old) old.remove();
  const el = h('div', { id: ROOT_ID, class: 'zt-op' });
  el.appendChild(h('div', { class: 'zt-op-veil' }));
  el.addEventListener('keydown', onOverlayKey);
  (D.documentElement || D.body).appendChild(el);
  state.overlay = el;
  applyTheme();
  return el;
}

function topLayer() {
  if (!state.overlay) return null;
  const all = state.overlay.querySelectorAll('.zt-op-layer');
  return all.length ? all[all.length - 1] : null;
}

function syncOverlay() {
  const ov = state.overlay;
  if (!ov) return;
  const busy = !!(state.panel || ov.querySelector('.zt-op-layer'));
  ov.classList.toggle('is-open', busy);
}

const FOCUSABLE = 'button:not([disabled]),input:not([disabled]),select:not([disabled]),textarea:not([disabled]),[tabindex]:not([tabindex="-1"])';

function onOverlayKey(ev) {
  // 面板打开时按键一律不外泄，免得酒馆把方向键当翻页、把回车当发送
  ev.stopPropagation();
  const layer = topLayer();
  if (ev.key === 'Tab') {
    const scope = layer || q('.zt-op-dlg');
    if (!scope) return;
    const list = Array.prototype.filter.call(scope.querySelectorAll(FOCUSABLE), (el) => el.offsetParent !== null || el === D.activeElement);
    if (!list.length) return;
    const first = list[0], last = list[list.length - 1], cur = D.activeElement;
    if (!scope.contains(cur)) { ev.preventDefault(); first.focus(); }
    else if (ev.shiftKey && cur === first) { ev.preventDefault(); last.focus(); }
    else if (!ev.shiftKey && cur === last) { ev.preventDefault(); first.focus(); }
    return;
  }
  if (ev.key !== 'Escape') return;
  if (layer) { if (typeof layer.__cancel === 'function') layer.__cancel(); return; }
  if (state.panel && !state.busy) closePanel();
}

let toastTimer = null;
function toast(msg) {
  const hostEl = state.overlay && state.overlay.classList.contains('is-open') ? state.overlay : state.host;
  if (!hostEl || hostEl.isConnected === false) { W.toastr?.info?.(msg); return; }
  for (const el of [state.overlay, state.host]) { if (el) { const old = el.querySelector('.zt-op-toast'); if (old) old.remove(); } }
  const el = h('div', { class: 'zt-op-toast', role: 'status', 'aria-live': 'polite', text: msg });
  hostEl.appendChild(el);
  unlater(toastTimer);
  toastTimer = later(() => el.remove(), 4200);
}

/** 站内确认框。不用 window.confirm，保证跟皮肤走、在 iframe 环境里也稳。 */
function confirmBox(title, text, okLabel, danger) {
  return new Promise((resolve) => {
    const ov = ensureOverlay();
    const prev = D.activeElement;
    const done = (v) => { layer.remove(); syncOverlay(); try { if (prev && prev.focus) prev.focus(); } catch (_) {} resolve(v); };
    const ok = h('button', { type: 'button', class: 'zt-op-btn ' + (danger ? 'is-danger' : 'is-pri'), text: okLabel || '确定', onclick: () => done(true) });
    const layer = h('div', { class: 'zt-op-layer', role: 'alertdialog', 'aria-modal': 'true', 'aria-label': title },
      h('div', { class: 'zt-op-cf zt-coffin-box' },
        h('h4', { text: title }),
        h('p', { text: text }),
        h('div', { class: 'ac' }, h('button', { type: 'button', class: 'zt-op-btn', text: '再想想', onclick: () => done(false) }), ok)));
    layer.__cancel = () => done(false);
    ov.appendChild(layer);
    syncOverlay();
    try { ok.focus(); } catch (_) {}
  });
}

/** 站内单行输入框（重命名存档用）。 */
function promptBox(title, value, max) {
  return new Promise((resolve) => {
    const ov = ensureOverlay();
    const prev = D.activeElement;
    const inp = h('input', { class: 'zt-op-in', type: 'text', maxlength: max || 40, 'aria-label': title });
    inp.value = value || '';
    const done = (v) => { layer.remove(); syncOverlay(); try { if (prev && prev.focus) prev.focus(); } catch (_) {} resolve(v); };
    inp.addEventListener('keydown', (ev) => { if (ev.key === 'Enter') { ev.preventDefault(); done(cut(inp.value, max || 40)); } });
    const layer = h('div', { class: 'zt-op-layer', role: 'dialog', 'aria-modal': 'true', 'aria-label': title },
      h('div', { class: 'zt-op-cf zt-coffin-box' },
        h('h4', { text: title }), inp,
        h('div', { class: 'ac' },
          h('button', { type: 'button', class: 'zt-op-btn', text: '取消', onclick: () => done(null) }),
          h('button', { type: 'button', class: 'zt-op-btn is-pri', text: '定下', onclick: () => done(cut(inp.value, max || 40)) }))));
    layer.__cancel = () => done(null);
    ov.appendChild(layer);
    syncOverlay();
    try { inp.focus(); inp.select(); } catch (_) {}
  });
}

/* 八卦步进点：bits 自下而上，1 阳 0 阴 */
function gua(bits) {
  return h('span', { class: 'zt-op-gua', 'aria-hidden': 'true' }, [2, 1, 0].map((i) => h('i', { class: bits.charAt(i) === '1' ? 'y' : 'n' })));
}

const firstChar = (name) => Array.from(String(name || '').replace(/[^一-鿿A-Za-z0-9]/g, ''))[0] || '道';

/* 头像占位：姓氏方印 */
function sealSvg(ch) {
  const t = S('text', { x: 24, y: 33.5, 'text-anchor': 'middle', 'font-size': 25, 'font-weight': 900, 'font-family': 'serif', style: 'fill:var(--zto-sub-hi)' });
  t.textContent = ch;
  return S('svg', { viewBox: '0 0 48 48', 'aria-hidden': 'true', focusable: 'false' },
    S('rect', { x: 4.5, y: 4.5, width: 39, height: 39, style: 'fill:var(--zto-sub-soft);stroke:var(--zto-sub);stroke-width:2.4' }),
    S('rect', { x: 8.5, y: 8.5, width: 31, height: 31, style: 'fill:none;stroke:var(--zto-sub);stroke-width:.8;opacity:.55' }), t);
}

/* 三轴方印：右起竖读，至多四字 */
function sealBox(text, cap, size) {
  const chars = Array.from(String(text || '').replace(/[（(].*?[)）]/g, '').replace(/[^一-鿿A-Za-z0-9]/g, '')).slice(0, 4);
  if (!chars.length) chars.push('未', '定');
  if (chars.length === 3) chars.push('印');
  const cls = 'box' + (chars.length === 1 ? ' is-one' : chars.length === 2 ? ' is-two' : '');
  return h('div', { class: 'zt-op-seal', style: size ? { '--sl': size + 'px' } : null },
    h('div', { class: cls, 'aria-hidden': 'true' }, chars.map((c) => h('span', { text: c }))),
    h('span', { class: 'cap', text: cap }),
    h('span', { class: 'nm', text: text || '未定' }));
}

const safeSrc = (s) => (typeof s === 'string' && /^(data:image\/(webp|png|jpeg|gif|svg\+xml)[;,]|blob:|https?:\/\/|\/)/i.test(s) ? s : '');

function travelerFace(gender) {
  const value = typeof gender === 'string' ? gender.normalize('NFKC').trim().toLowerCase() : '';
  if (['女','女性','女修','女修士','女人','女子','女士','女生','雌','雌性','female','woman','f','♀','♀️'].includes(value)) return __ztArt("traveler-female");
  if (['男','男性','男修','男修士','男人','男子','男士','男生','雄','雄性','male','man','m','♂','♂️'].includes(value)) return __ztArt("traveler-male");
  return __ztArt("traveler-neutral");
}

function avatarInfo(o) {
  const A = W.ZTAvatars;
  const customPlayer = !!o.isPlayer && o.key === 'PLAYER';
  let picked;
  if (A && typeof A.pick === 'function') {
    try {
      const e = ERA_BY[currentEraId()] || {};
      picked = A.pick(o.key || o.name, { eraId: e.id, eraCode: e.code, age: o.age, realm: o.realm, variant: o.variant || undefined, chatId: TH.chatId(), isPlayer: customPlayer });
    } catch (_) {}
  }
  const src = safeSrc(picked?.src);
  if (src && picked?.isCustom) return picked;
  const legacy = o.isPlayer && safeSrc(fallbackAvatars.get(o.fb || o.key) || '');
  if (legacy || customPlayer || !src) {
    const fallback = legacy || (customPlayer ? travelerFace(o.gender) : '');
    return { src: fallback, portraitSrc: fallback, viewBox: '', crop: null };
  }
  return picked;
}

/** 头像节点。o = { key, fb, name, variant, isPlayer, size, io }；io 传入时进入视口才取图。 */
function avatarNode(o) {
  const box = h('span', { class: 'zt-op-av', style: o.size ? { '--av': o.size + 'px' } : null });
  const seal = () => { box.textContent = ''; box.appendChild(sealSvg(firstChar(o.name))); };
  const fill = () => {
    const picked = avatarInfo(o);
    if (!picked.src) { seal(); return; }
    const img = h('img', { alt: '', decoding: 'async' });
    img.addEventListener('error', seal);
    if (W.ZTAvatars?.applyImg) W.ZTAvatars.applyImg(img, picked, 'avatar');
    else if (!(LOCAL_ART_EDITION && localArtUI.bind(img, picked.src))) img.src = picked.src;
    box.textContent = '';
    box.appendChild(img);
  };
  if (o.io && W.ZTAvatars) { seal(); box.__fill = fill; o.io.observe(box); } else fill();
  return box;
}

function lunhaiArt(gender) {
  const value = typeof gender === 'string' ? gender.normalize('NFKC').trim().toLowerCase() : '';
  if (['女','女性','女修','女修士','女人','女子','女士','女生','雌','雌性','female','woman','f','♀','♀️'].includes(value)) return __ztArt("e6-lunhai-female");
  if (['男','男性','男修','男修士','男人','男子','男士','男生','雄','雄性','male','man','m','♂','♂️'].includes(value)) return __ztArt("e6-lunhai-male");
  return __ztArt("e6-lunhai-neutral");
}

/** 苦海命泉 · 玄石神环内景盘。o = { a, b, gender, level 0–1, ratio 0–1|null, size } */
function seaEye(o) {
  const a = isHex(o.a) ? o.a : '#E9B93C', b = isHex(o.b) ? o.b : '#8E5F0E';
  const sz = num(o.size, 148);
  const compact = sz <= 56;
  const C = 284.0;
  // 8瓣古莲细金线（外心50,50）
  const petals = [];
  for (let i = 0; i < 8; i++) {
    const ang = i * 45;
    petals.push(S('path', {
      class: 'mf-lotus',
      d: 'M50 20 Q55 31 50 40 Q45 31 50 20 Z',
      transform: 'rotate(' + ang + ' 50 50)',
    }));
  }
  const style = {
    '--sz': sz + 'px',
    '--sea-a': rgba(a, 0.44),
    '--sea-b': rgba(b, 0.36),
    '--sea-a-hex': a,
    '--sea-b-hex': b,
  };
  return h('div', {
    class: 'zt-sea-disc' + (compact ? ' is-compact' : ''),
    role: 'img',
    'aria-label': '苦海命泉 · 玄石神环内景盘',
    style,
  },
    h('div', { class: 'zt-sea-well' },
      h('img', { class: 'zt-sea-img', src: lunhaiArt(o.gender), alt: '', decoding: 'async', draggable: 'false' }),
      h('div', { class: 'zt-sea-aura', 'aria-hidden': 'true' }),
      h('div', { class: 'zt-sea-vignette', 'aria-hidden': 'true' }),
      S('svg', { class: 'zt-sea-motif', viewBox: '0 0 100 100', 'aria-hidden': 'true', focusable: 'false' },
        S('circle', { class: 'mf-ring', cx: 50, cy: 50, r: 39 }),
        S('circle', { class: 'mf-dash', cx: 50, cy: 50, r: 31 }),
        S('circle', { class: 'mf-ring', cx: 50, cy: 50, r: 17 }),
        ...petals,
        S('path', { class: 'mf-bridge', d: 'M24 61 Q50 44 76 61' }),
        S('path', { class: 'mf-bridge', d: 'M31 64 Q50 50 69 64', opacity: 0.52 }),
        S('polygon', { class: 'mf-eye', points: '50,46.2 53.8,50 50,53.8 46.2,50' })),
      h('div', { class: 'zt-sea-dome', 'aria-hidden': 'true' })),
    S('svg', { class: 'zt-sea-ring-svg', viewBox: '0 0 100 100', 'aria-hidden': 'true', focusable: 'false' },
      S('circle', { class: 'ring-out', cx: 50, cy: 50, r: 48.2 }),
      S('circle', { class: 'tick', cx: 50, cy: 50, r: 45.2 }),
      S('circle', { class: 'tick-cardinal', cx: 50, cy: 50, r: 45.2 }),
      o.ratio == null ? null : S('circle', {
        class: 'age', cx: 50, cy: 50, r: 45.2,
        'stroke-dasharray': (clamp(o.ratio, 0, 1) * C).toFixed(1) + ' ' + C,
        transform: 'rotate(-90 50 50)',
      }),
      S('circle', { class: 'bevel-ring', cx: 50, cy: 50, r: 38.6 }),
      S('circle', { class: 'bevel-in', cx: 50, cy: 50, r: 36.6 })));
}

/* ── 九龙拉棺：线性铜刻风，全部由坐标运算画出，不含任何外部素材 ── */

function dragonG(rnd, spec) {
  const tail = spec[0], head = spec[1], amp = spec[2], waves = spec[3], w = spec[4];
  const N = 46, P = [];
  const f = (v) => Math.round(v * 10) / 10;
  const pt = (p) => f(p[0]) + ' ' + f(p[1]);
  const dx = head[0] - tail[0], dy = head[1] - tail[1], len = Math.hypot(dx, dy) || 1, nx = -dy / len, ny = dx / len, ph = rnd() * 6.283;
  for (let i = 0; i <= N; i++) {
    const t = i / N, env = Math.pow(Math.sin(Math.PI * t), 0.75), o = Math.sin(t * waves * 6.283 + ph) * amp * env;
    P.push([tail[0] + dx * t + nx * o, tail[1] + dy * t + ny * o]);
  }
  const T = P.map((p, i) => { const a = P[Math.max(0, i - 1)], b = P[Math.min(N, i + 1)], tx = b[0] - a[0], ty = b[1] - a[1], l = Math.hypot(tx, ty) || 1; return [tx / l, ty / l]; });
  const wid = (t) => w * (0.08 + 0.92 * Math.pow(Math.sin(Math.PI * (0.06 + 0.8 * t)), 0.85));
  const L = [], R = [];
  for (let i = 0; i <= N; i++) {
    const ww = wid(i / N), n = [-T[i][1], T[i][0]];
    L.push([P[i][0] + n[0] * ww, P[i][1] + n[1] * ww]);
    R.push([P[i][0] - n[0] * ww, P[i][1] - n[1] * ww]);
  }
  const g = S('g', { opacity: spec[5] });
  g.appendChild(S('path', { class: 'bd', d: 'M' + L.map(pt).join('L') + 'L' + R.slice().reverse().map(pt).join('L') + 'Z' }));
  // 鳞甲横刻与背鳍
  let scale = '', fin = '';
  for (let i = 3; i < N - 3; i += 2) {
    const ww = wid(i / N), c = [P[i][0] + T[i][0] * ww * 1.05, P[i][1] + T[i][1] * ww * 1.05];
    scale += 'M' + pt(L[i]) + 'Q' + pt(c) + ' ' + pt(R[i]);
    if (i % 4 === 3) {
      const n = [-T[i][1], T[i][0]];
      const tip = [L[i][0] + n[0] * ww * 0.9 - T[i][0] * ww * 0.7, L[i][1] + n[1] * ww * 0.9 - T[i][1] * ww * 0.7];
      fin += 'M' + pt(L[i]) + 'L' + pt(tip) + 'L' + pt(L[i + 1]);
    }
  }
  g.appendChild(S('path', { class: 'ht', d: scale }));
  g.appendChild(S('path', { class: 'ln', d: fin }));
  // 垂落的两对爪
  let leg = '';
  for (const k of [Math.round(N * 0.3), Math.round(N * 0.66)]) {
    const ww = wid(k / N), n = [-T[k][1], T[k][0]], t = T[k];
    const knee = [R[k][0] - n[0] * ww * 1.3 + t[0] * ww * 0.9, R[k][1] - n[1] * ww * 1.3 + t[1] * ww * 0.9];
    const paw = [knee[0] - n[0] * ww * 1.1 - t[0] * ww * 0.5, knee[1] - n[1] * ww * 1.1 - t[1] * ww * 0.5];
    leg += 'M' + pt(R[k]) + 'L' + pt(knee) + 'L' + pt(paw);
    for (const a of [-0.7, 0, 0.7]) leg += 'M' + pt(paw) + 'l' + f((-n[0] + t[0] * a) * ww * 0.7) + ' ' + f((-n[1] + t[1] * a) * ww * 0.7);
  }
  g.appendChild(S('path', { class: 'ln', d: leg }));
  // 龙首：阖目、双角后掠、长须
  const hp = P[N], ht = T[N], hn = [-ht[1], ht[0]], s = w * 1.02;
  const loc = (x, y) => pt([hp[0] + (ht[0] * x + hn[0] * y) * s, hp[1] + (ht[1] * x + hn[1] * y) * s]);
  g.appendChild(S('path', { class: 'bd', d: 'M' + loc(-0.3, 1) + 'L' + loc(1.1, 0.95) + 'L' + loc(2.4, 0.55) + 'L' + loc(3.1, 0.12) + 'L' + loc(3, -0.32) + 'L' + loc(1.3, -0.92) + 'L' + loc(-0.3, -1) + 'Z' }));
  g.appendChild(S('path', { class: 'ln', d:
    'M' + loc(0.5, -0.42) + 'L' + loc(2.9, -0.26) +
    'M' + loc(0.85, 0.5) + 'L' + loc(1.45, 0.36) +
    'M' + loc(0.1, 0.9) + 'Q' + loc(-0.9, 2.4) + ' ' + loc(-2.5, 2.1) +
    'M' + loc(0.55, 0.95) + 'Q' + loc(-0.2, 3) + ' ' + loc(-1.9, 3.3) +
    'M' + loc(2.9, -0.1) + 'Q' + loc(4.3, -0.9) + ' ' + loc(3.7, -2.5) +
    'M' + loc(2.7, 0.4) + 'Q' + loc(4.5, 1.1) + ' ' + loc(5, -0.3) +
    'M' + loc(-0.3, 0.6) + 'L' + loc(-1.3, 1.1) + 'M' + loc(-0.3, 0.1) + 'L' + loc(-1.5, 0.2) + 'M' + loc(-0.3, -0.5) + 'L' + loc(-1.3, -0.9) }));
  return g;
}

function coverArt() {
  const VW = 960, VH = 400;
  const f = (v) => Math.round(v * 10) / 10;
  const rnd = rngOf(0x5a17c0de);
  const svg = S('svg', { class: 'zt-op-art', viewBox: '0 0 ' + VW + ' ' + VH, preserveAspectRatio: 'xMidYMid slice', role: 'img', 'aria-label': '九龙拉棺：九条龙尸以铁链拖着青铜巨棺横渡星空' });

  // 星河刻线
  const band = S('g', { class: 'zt-op-band' });
  for (let k = 0; k < 9; k++) { const y0 = 40 + k * 7; band.appendChild(S('path', { d: 'M-20 ' + (y0 + 150) + 'C200 ' + (y0 + 20) + ' 520 ' + (y0 + 110) + ' 980 ' + (y0 - 30) })); }
  svg.appendChild(band);

  // 星尘与星芒
  const stars = S('g', null);
  for (let i = 0; i < 170; i++) stars.appendChild(S('circle', { class: 'zt-op-star t' + (i % 4), cx: f(rnd() * VW), cy: f(rnd() * VH), r: rnd() < 0.07 ? 1.5 : f(0.35 + rnd() * 0.75) }));
  for (let i = 0; i < 8; i++) {
    const x = f(30 + rnd() * 900), y = f(16 + rnd() * 360), l = f(3 + rnd() * 4);
    stars.appendChild(S('path', { class: 'zt-op-spark t' + (i % 4), d: 'M' + f(x - l) + ' ' + y + 'H' + f(x + l) + 'M' + x + ' ' + f(y - l) + 'V' + f(y + l) }));
  }
  svg.appendChild(stars);

  // 左下一弯古星
  svg.appendChild(S('path', { class: 'ht', d: 'M-20 366Q140 314 330 402M-20 379Q130 332 300 402M-20 392Q110 352 262 402' }));

  const drift = S('g', { class: 'zt-op-drift' });
  svg.appendChild(drift);

  // 三世铜棺：长侧面 + 棺盖顶面 + 朝向龙尸的挡头
  const cx = 616, cy = 232, cw = 288, chh = 98, ddx = -56, ddy = -38;
  const TP = (u, v) => f(cx + u * cw + v * ddx) + ' ' + f(cy + v * ddy);
  const coffin = S('g', null);
  coffin.appendChild(S('path', { class: 'cf2', d: 'M' + TP(0, 0) + 'L' + TP(1, 0) + 'L' + TP(1, 1) + 'L' + TP(0, 1) + 'Z' }));
  coffin.appendChild(S('path', { class: 'cf', d: 'M' + cx + ' ' + cy + 'V' + (cy + chh) + 'L' + (cx + ddx) + ' ' + (cy + chh + ddy) + 'V' + (cy + ddy) + 'Z' }));
  coffin.appendChild(S('rect', { class: 'cf', x: cx, y: cy, width: cw, height: chh }));
  // 棺盖三重回框，取「三世」之意
  let frames = '';
  for (const m of [[0.05, 0.14], [0.13, 0.3], [0.21, 0.44]]) frames += 'M' + TP(m[0], m[1]) + 'L' + TP(1 - m[0], m[1]) + 'L' + TP(1 - m[0], 1 - m[1]) + 'L' + TP(m[0], 1 - m[1]) + 'Z';
  coffin.appendChild(S('path', { class: 'cl', d: frames }));
  // 盖缝、底座线、挡头盖缝
  coffin.appendChild(S('path', { class: 'cl', d: 'M' + cx + ' ' + (cy + 24) + 'H' + (cx + cw) + 'M' + cx + ' ' + (cy + chh - 10) + 'H' + (cx + cw) + 'M' + cx + ' ' + (cy + 24) + 'L' + (cx + ddx) + ' ' + (cy + 24 + ddy) + 'M' + cx + ' ' + (cy + chh - 10) + 'L' + (cx + ddx) + ' ' + (cy + chh - 10 + ddy) }));
  // 侧面回纹带，正中一只兽目
  let meander = '';
  for (let k = 0; k < 7; k++) {
    const x0 = cx + 12 + k * 38, y0 = cy + 36;
    if (k === 3) { coffin.appendChild(S('circle', { class: 'cl', cx: x0 + 15, cy: y0 + 20, r: 10 })); coffin.appendChild(S('circle', { class: 'cl', cx: x0 + 15, cy: y0 + 20, r: 3.6 })); meander += 'M' + (x0 + 15) + ' ' + y0 + 'v8M' + (x0 + 15) + ' ' + (y0 + 32) + 'v8'; continue; }
    meander += 'M' + x0 + ' ' + y0 + 'h30v40h-30v-30h20v20h-10v-10';
  }
  coffin.appendChild(S('path', { class: 'cl', d: meander }));
  for (let x = cx + 12; x < cx + cw; x += 24) coffin.appendChild(S('circle', { class: 'cl', cx: x, cy: cy + 12, r: 1.8 }));
  // 铜锈斑驳
  let rust = '';
  for (let i = 0; i < 54; i++) { const x = cx + 4 + rnd() * (cw - 12), y = cy + 4 + rnd() * (chh - 10), l = 3 + rnd() * 6; rust += 'M' + f(x) + ' ' + f(y) + 'l' + f(l * 0.5) + ' ' + f(-l); }
  for (let i = 0; i < 16; i++) { const u = 0.04 + rnd() * 0.92, v = 0.08 + rnd() * 0.84; rust += 'M' + TP(u, v) + 'l' + f(3 + rnd() * 5) + ' -1.6'; }
  coffin.appendChild(S('path', { class: 'pt', d: rust }));
  // 挡头铺首衔环
  const RX = cx + ddx / 2, RY = cy + chh / 2 + ddy / 2;
  coffin.appendChild(S('path', { class: 'cl', d: 'M' + (RX - 9) + ' ' + (RY - 9) + 'q9 -9 18 0' }));
  coffin.appendChild(S('circle', { class: 'cl', cx: RX, cy: RY + 3, r: 9 }));
  coffin.appendChild(S('circle', { class: 'cl', cx: RX, cy: RY + 3, r: 5.2 }));
  // 棺后拖出的几道尘迹
  coffin.appendChild(S('path', { class: 'ht', d: 'M' + (cx + cw + 8) + ' ' + (cy + 20) + 'h34M' + (cx + cw + 14) + ' ' + (cy + 46) + 'h22M' + (cx + cw + 6) + ' ' + (cy + 70) + 'h40M' + (cx + cw + 18) + ' ' + (cy + 88) + 'h16' }));
  drift.appendChild(coffin);

  // 九条龙尸，由远及近
  const DR = [
    [[498, 208], [176, 62], 15, 1.5, 6.2, 0.42],
    [[506, 228], [84, 118], 18, 1.9, 7, 0.48],
    [[500, 318], [128, 372], 15, 1.7, 6.8, 0.48],
    [[512, 246], [262, 92], 13, 1.3, 7.8, 0.6],
    [[508, 300], [246, 336], 14, 1.5, 8.2, 0.64],
    [[524, 262], [44, 232], 22, 2.2, 9.2, 0.76],
    [[530, 244], [208, 166], 17, 1.6, 10.2, 0.86],
    [[532, 286], [166, 296], 17, 1.8, 10.6, 0.9],
    [[544, 266], [318, 228], 13, 1.25, 11.6, 1],
  ];
  const chains = S('g', null);
  DR.forEach((sp, i) => {
    const t = sp[0], mx = (RX + t[0]) / 2, my = (RY + 3 + t[1]) / 2 + 7 + i;
    const d = 'M' + f(RX) + ' ' + f(RY + 3) + 'Q' + f(mx) + ' ' + f(my) + ' ' + t[0] + ' ' + t[1];
    chains.appendChild(S('path', { class: 'ch', d: d, opacity: sp[5] }));
    chains.appendChild(S('path', { class: 'ch2', d: d }));
  });
  drift.appendChild(chains);
  for (const sp of DR) drift.appendChild(dragonG(rnd, sp));
  return svg;
}

/* ── 兜底头像裁剪（仅 W.ZTAvatars 未挂载时使用；图片只进 IndexedDB，不进 stat_data） ── */

function openCropFallback(info, onSaved) {
  const ov = ensureOverlay();
  const key = info.roleId || info.name;
  const SIZE = 240, OUT = 192;
  const cv = h('canvas', { width: SIZE, height: SIZE, tabindex: 0, 'aria-label': '头像裁剪预览，拖动移位，滑杆缩放' });
  const ctx = cv.getContext('2d');
  const st = { img: null, x: 0, y: 0, z: 1, min: 1, drag: null };
  const zoom = h('input', { type: 'range', min: 100, max: 400, step: 1, 'aria-label': '缩放', disabled: true });
  zoom.value = '100';
  const file = h('input', { type: 'file', accept: 'image/png,image/jpeg,image/webp,image/gif', hidden: true });
  const saveBtn = h('button', { type: 'button', class: 'zt-op-btn is-pri', text: '存为头像', disabled: true });

  const bound = () => {
    const iw = st.img.naturalWidth * st.z, ih = st.img.naturalHeight * st.z;
    st.x = clamp(st.x, SIZE - iw, 0); st.y = clamp(st.y, SIZE - ih, 0);
  };
  const draw = () => {
    if (!ctx) return;
    ctx.clearRect(0, 0, SIZE, SIZE);
    if (st.img) ctx.drawImage(st.img, st.x, st.y, st.img.naturalWidth * st.z, st.img.naturalHeight * st.z);
  };
  const load = (f) => {
    if (!f) return;
    if (!/^image\/(png|jpeg|webp|gif)$/.test(f.type)) { toast('只收 PNG、JPG、WebP、GIF 图片。'); return; }
    if (f.size > 12 * 1024 * 1024) { toast('图片超过 12 MB，先压一压再传。'); return; }
    const url = W.URL.createObjectURL(f);
    const img = new W.Image();
    img.onload = () => {
      W.URL.revokeObjectURL(url);
      st.img = img;
      st.min = Math.max(SIZE / img.naturalWidth, SIZE / img.naturalHeight);
      st.z = st.min; st.x = (SIZE - img.naturalWidth * st.z) / 2; st.y = (SIZE - img.naturalHeight * st.z) / 2;
      zoom.value = '100'; zoom.disabled = false; saveBtn.disabled = false; draw();
    };
    img.onerror = () => { W.URL.revokeObjectURL(url); toast('这张图读不出来，换一张试试。'); };
    img.src = url;
  };
  const close = () => { layer.remove(); syncOverlay(); };

  file.addEventListener('change', () => load(file.files && file.files[0]));
  zoom.addEventListener('input', () => {
    if (!st.img) return;
    const nz = st.min * num(zoom.value, 100) / 100, c = SIZE / 2;
    st.x = c - (c - st.x) * (nz / st.z); st.y = c - (c - st.y) * (nz / st.z); st.z = nz;
    bound(); draw();
  });
  cv.addEventListener('pointerdown', (ev) => { if (!st.img) return; st.drag = [ev.clientX, ev.clientY]; try { cv.setPointerCapture(ev.pointerId); } catch (_) {} });
  cv.addEventListener('pointermove', (ev) => {
    if (!st.drag || !st.img) return;
    const k = SIZE / (cv.getBoundingClientRect().width || SIZE);
    st.x += (ev.clientX - st.drag[0]) * k; st.y += (ev.clientY - st.drag[1]) * k; st.drag = [ev.clientX, ev.clientY];
    bound(); draw();
  });
  const drop = () => { st.drag = null; };
  cv.addEventListener('pointerup', drop);
  cv.addEventListener('pointercancel', drop);
  cv.addEventListener('keydown', (ev) => {
    if (!st.img) return;
    const m = { ArrowLeft: [8, 0], ArrowRight: [-8, 0], ArrowUp: [0, 8], ArrowDown: [0, -8] }[ev.key];
    if (!m) return;
    ev.preventDefault(); st.x += m[0]; st.y += m[1]; bound(); draw();
  });
  saveBtn.addEventListener('click', async () => {
    if (!st.img) return;
    try {
      const out = D.createElement('canvas');
      out.width = OUT; out.height = OUT;
      const k = OUT / SIZE;
      out.getContext('2d').drawImage(st.img, st.x * k, st.y * k, st.img.naturalWidth * st.z * k, st.img.naturalHeight * st.z * k);
      const url = out.toDataURL('image/webp', 0.86);
      if (!safeSrc(url)) throw new Error('浏览器不支持导出图片');
      await AVA.put(key, { v: 1, key: key, roleId: info.roleId || '', name: info.name || '', eraCode: info.eraCode || '', variant: info.variant || '', scope: info.scope || 'global', dataUrl: url, at: Date.now() });
      fallbackAvatars.set(key, url);
      close();
      toast(AVA.broken ? '头像已换上，但浏览器存不进本地库，刷新后会丢。' : '头像已存入本地库。');
      if (onSaved) onSaved();
    } catch (e) { toast('头像保存失败：' + errMsg(e)); }
  });

  const layer = h('div', { class: 'zt-op-layer', role: 'dialog', 'aria-modal': 'true', 'aria-label': '更换主角头像' },
    h('div', { class: 'zt-op-crop zt-coffin-box' },
      h('h4', { text: '更换主角头像' }),
      h('p', { class: 'zt-op-hint', text: '头像库脚本还没挂上，先用这只简易裁剪框。图片裁成 192×192 存在浏览器本地，不写进变量，也不会发给模型。' }),
      cv, zoom, file,
      h('div', { class: 'ac' },
        h('button', { type: 'button', class: 'zt-op-btn', text: '选图片', onclick: () => file.click() }),
        saveBtn,
        h('button', { type: 'button', class: 'zt-op-btn', text: '恢复篆印', onclick: async () => { try { await AVA.del(key); } catch (_) {} fallbackAvatars.delete(key); close(); if (onSaved) onSaved(); } }),
        h('button', { type: 'button', class: 'zt-op-btn', text: '关闭', onclick: close }))));
  layer.__cancel = close;
  layer.addEventListener('dragover', (ev) => ev.preventDefault());
  layer.addEventListener('drop', (ev) => { ev.preventDefault(); load(ev.dataTransfer && ev.dataTransfer.files && ev.dataTransfer.files[0]); });
  ov.appendChild(layer);
  syncOverlay();
  draw();
}

async function loadFallbackAvatars() {
  try {
    const keys = await AVA.keys();
    for (const k of keys) { const r = await AVA.get(k); if (r && safeSrc(r.dataUrl)) fallbackAvatars.set(String(k), r.dataUrl); }
  } catch (e) { warn(e); }
}

/* ════════════════════════ 10. 建档草稿（与正式 stat_data 完全分离） ════════════════════════ */

const eraActs = (eraId) => ACTS.filter((a) => a.era === eraId);
const eraVols = (eraId) => VOLS.filter((v) => v.era === eraId);
const ALL_BLOODS = BLOODS.reduce((acc, s) => acc.concat(s.list), []);
const PLAIN_BLOOD = ALL_BLOODS.find((b) => b.name.indexOf('凡俗') === 0) || ALL_BLOODS[ALL_BLOODS.length - 1];

function ladderOf(eraId) {
  const x = ERA_EXT[eraId] || ERA_EXT.E6;
  return LADDERS[x.lad].map((r) => (x.top && r[0] === '大帝' ? [x.top, r[1], r[2]] : r));
}

function scripturesOf(eraId) { return SCRIPTURES.filter((s) => s[1].indexOf(eraId) >= 0); }

/** 当世可得的秘术预设：九秘归神话之后的五秘境诸世，十凶宝术归仙古与乱古 */
function artsOf(eraId) {
  const out = [];
  if ('E3E4E5E6'.indexOf(eraId) >= 0) for (const n of NINE) out.push({ name: n.key + '字秘', sum: n.domain, ref: n.ref });
  if ('E1E2'.indexOf(eraId) >= 0) for (const t of TEN) { const m = /^([^（(]+)[（(]?([^）)]*)/.exec(t) || []; out.push({ name: (m[1] || t).trim(), sum: (m[2] || '').trim(), ref: '' }); }
  return out;
}
const ALL_ART_NAMES = NINE.map((n) => n.key + '字秘').concat(TEN.map((t) => (/^([^（(]+)/.exec(t) || [t, t])[1].trim()));

function domainsOf(eraId) {
  if ('E7E8'.indexOf(eraId) >= 0) return DOMAINS;
  if ('E3E4E5E6'.indexOf(eraId) >= 0) return ['源师', '源地师', '源天师'];
  return [];
}

function blankDraft() {
  return {
    v: 1,
    eraId: 'E6',
    time: { mode: 'act', actIdx: 0, point: 0, chapter: '', freeText: '', locIdx: -1, locText: '', weather: '' },
    core: '红尘争渡',
    subCore: '',
    customCore: { 名称: '', 核心冲突: '', 节奏侧重: '' },
    role: { mode: '自定义角色', rosterIdx: -1, roleId: '', unlocked: false, extraName: '', name: '', aliases: '', gender: '', age: 18, camp: '', origin: '', body: '', variant: '' },
    race: { 名称: '', 族系大类: '', 本源形态与种族天赋: '', 寿元与化形特性: '' },
    blood: { 主血脉名称: '', 副血脉或混血源: '', 血脉品阶: '', 浓度与觉醒阶位: '', 祖血神通与共鸣: '', 血脉桎梏与冲突: '' },
    dual: false,
    phys: { 名称: '', 源流品阶: '', 法则特性: '', 异象: '', 桎梏与代价: '' },
    sea: { label: SEA_COLORS[2][0], a: SEA_COLORS[2][1], b: SEA_COLORS[2][2] },
    luck: { picked: [], locked: [], customs: [] },
    cult: { realm: '', entry: '本世原生', domain: '', scriptures: [], arts: [], items: [], customs: [], source: 0, sundries: '' },
    fate: {
      intensity: '真实因果博弈',
      gfs: [],
      geo: true,
      hongluan: false,
      mingpanTier: '争渡18',
      calamityLevel: '原著铁血',
      socialHeat: '天骄争鸣',
      luckTendency: '稳健厚积',
      customGf: { name: '', cost: '消耗五十斤纯净源', mech: '', returnType: '实物待入账' },
    },
  };
}

function applyRace(d, p) { d.race = { 名称: p.name, 族系大类: p.fam, 本源形态与种族天赋: p.trait, 寿元与化形特性: p.life }; }

function applyBlood(d, p, asSecond) {
  if (asSecond) {
    d.blood.副血脉或混血源 = p.name;
    if (p.shackle && d.blood.血脉桎梏与冲突.indexOf(p.shackle) < 0) d.blood.血脉桎梏与冲突 = cut((d.blood.血脉桎梏与冲突 ? d.blood.血脉桎梏与冲突 + '；副血：' : '副血：') + p.shackle, 160);
    return;
  }
  d.blood = {
    主血脉名称: p.name, 副血脉或混血源: d.dual ? d.blood.副血脉或混血源 : '', 血脉品阶: p.grade,
    浓度与觉醒阶位: p === PLAIN_BLOOD ? '未显或无祖血枷锁' : '稀薄，尚未觉醒', 祖血神通与共鸣: p.res, 血脉桎梏与冲突: p.shackle,
  };
}

const PHYS_SEA = [['荒古圣体', 0], ['苍天霸体', 1], ['本真凡体', 2], ['东荒神王体', 3], ['太阳神体', 4], ['太阴神体', 5], ['混沌体', 6]];

function physVision(p) {
  const m = /「([^」]{2,20})」/.exec(p.trait);
  if (m) return m[1];
  const seg = p.trait.split(/[，；。]/).find((s) => s.indexOf('异象') >= 0);
  return seg ? cut(seg, 30) : '';
}

function applyPhys(d, p, keepName) {
  d.phys = { 名称: keepName || p.name, 源流品阶: p.cat + '体质', 法则特性: p.trait, 异象: physVision(p), 桎梏与代价: p.shackle };
  const hit = PHYS_SEA.find((x) => p.name.indexOf(x[0]) === 0);
  d.sea = hit ? { label: SEA_COLORS[hit[1]][0], a: SEA_COLORS[hit[1]][1], b: SEA_COLORS[hit[1]][2] } : { label: '体质本色', a: p.ca, b: p.cb };
}

/** 名录里的三轴写法与预设表不完全同名：先求全等，再去括号比对，最后看互相包含 */
function matchPreset(list, s) {
  const norm = (x) => String(x || '').replace(/[（(].*?[)）]/g, '').trim();
  const n = norm(s);
  if (!n) return null;
  return list.find((p) => p.name === s) || list.find((p) => norm(p.name) === n) ||
    list.find((p) => { const m = norm(p.name); return m.length >= 3 && n.length >= 3 && (m.indexOf(n) >= 0 || n.indexOf(m) >= 0); }) || null;
}

function applyCanonAxes(d, r) {
  const rp = matchPreset(RACES, r.race);
  if (rp) { applyRace(d, rp); d.race.名称 = r.race; }
  else d.race = { 名称: r.race || '诸天人族', 族系大类: FAMS.indexOf(r.race) >= 0 ? r.race : '原著设定', 本源形态与种族天赋: '', 寿元与化形特性: '' };
  d.dual = false;
  const bp = /^凡俗/.test(r.blood) ? PLAIN_BLOOD : matchPreset(ALL_BLOODS, r.blood);
  if (bp) { applyBlood(d, bp); d.blood.主血脉名称 = r.blood || bp.name; }
  else d.blood = { 主血脉名称: r.blood || PLAIN_BLOOD.name, 副血脉或混血源: '', 血脉品阶: r.blood ? '原著设定' : PLAIN_BLOOD.grade, 浓度与觉醒阶位: '', 祖血神通与共鸣: '', 血脉桎梏与冲突: '' };
  const pp = matchPreset(PHYS, r.phys);
  if (pp) applyPhys(d, pp, r.phys);
  else d.phys = { 名称: r.phys || PHYS[0].name, 源流品阶: r.phys ? '原著设定' : PHYS[0].cat + '体质', 法则特性: '', 异象: '', 桎梏与代价: '' };
}

function setEraOn(d, eraId) {
  d.eraId = eraId;
  const first = eraActs(eraId)[0];
  d.time.actIdx = first ? first.i : 0;
  d.time.point = 0;
  d.time.chapter = first ? first.first : '';
  d.time.locIdx = first ? first.loc : -1;
  d.time.locText = '';
  const ro = d.role;
  if (ro.mode === '原著角色' && (ro.rosterIdx < 0 || !ROSTER[ro.rosterIdx] || ROSTER[ro.rosterIdx].era !== eraId)) {
    ro.rosterIdx = -1; ro.roleId = ''; ro.unlocked = false; ro.variant = ''; ro.body = ''; ro.extraName = '';
  }
  d.cult.realm = ladderOf(eraId)[0][0];
  d.cult.domain = '';
  d.cult.scriptures = d.cult.scriptures.filter((n) => { const s = SCRIPTURES.find((x) => x[0] === n); return !s || s[1].indexOf(eraId) >= 0; });
  const ok = artsOf(eraId).map((a) => a.name);
  d.cult.arts = d.cult.arts.filter((n) => ALL_ART_NAMES.indexOf(n) < 0 || ok.indexOf(n) >= 0);
}

function setActOn(d, actIdx) {
  const a = ACTS[actIdx];
  if (!a) return;
  d.time.actIdx = a.i; d.time.point = 0; setDraftChapter(d,a.first); d.time.locIdx = a.loc; d.time.locText = '';
}

function pickRosterOn(d, r) {
  const ro = d.role;
  ro.mode = '原著角色'; ro.rosterIdx = r.i; ro.roleId = r.roleId; ro.unlocked = false; ro.extraName = '';
  ro.name = r.name; ro.aliases = r.aliases.join('、'); ro.camp = r.camp; ro.origin = ''; ro.gender = '';
  ro.variant = r.variants[0] || ''; ro.age = 0;
  if (r.name === '石昊' && d.time.chapter >= 'W-C0261') ro.variant = d.time.chapter < 'W-C1653' ? r.variants[1] : r.variants[2];
  applyDraftAge(d);
  ro.body = r.roleId === 'CHAR-YUECHAN' ? (/清漪/.test(r.name) ? '次身' : '主身') : '';
  applyCanonAxes(d, r);
  d.cult.realm = cut(String(r.realm || '').split('▸')[0], 30) || ladderOf(d.eraId)[0][0];
}

const isBane = (l) => TIER_COST[l?.tier] < 0;
function draftRealm(d) { return realmInfo(d.cult.realm, ERA_BY[d.eraId]?.sys, d.eraId); }
function realmRankOfDraft(d) { return draftRealm(d).tier; }
function luckQuota(d) {
  const tierName = d?.fate?.mingpanTier || '争渡18';
  const tierDef = MINGPAN_TIERS.find((x) => x.name === tierName) || MINGPAN_TIERS[1];
  if (tierName === '无限制自由沙盒') {
    return { bracket: '自由沙盒', maxSlots: Infinity, maxCai: Infinity, maxBane: Infinity, basePts: Infinity, sandbox: true };
  }
  const tier = realmRankOfDraft(d);
  if (tier >= 13) return { bracket: '极道·仙道', maxSlots: 16, maxCai: 6, maxBane: 5, basePts: tierDef.pts, sandbox: false };
  if (tier >= 8) return { bracket: '圣道', maxSlots: 12, maxCai: 4, maxBane: 4, basePts: tierDef.pts, sandbox: false };
  if (tier >= 5) return { bracket: '斩道·教主', maxSlots: 10, maxCai: 3, maxBane: 3, basePts: tierDef.pts, sandbox: false };
  return { bracket: '凡道', maxSlots: LUCK_MAX, maxCai: LUCK_MAX_CAI, maxBane: LUCK_MAX_BANE, basePts: tierDef.pts, sandbox: false };
}
function allPickedTraits(d) {
  const cat = (d?.luck?.picked || []).map((id) => LUCK_BY[id]).filter(Boolean);
  const cus = (d?.luck?.customs || []).map((c) => ({ ...c, custom: true, cond: c.upgradeCond, sum: c.summary, target: c.upgradeTarget, years: c.deadlineYears || 0 }));
  return cat.concat(cus);
}
function luckSum(dOrIds) {
  if (Array.isArray(dOrIds)) return dOrIds.reduce((s, id) => s + (LUCK_BY[id] ? TIER_COST[LUCK_BY[id].tier] : 0), 0);
  return allPickedTraits(dOrIds).reduce((s, t) => s + (TIER_COST[t.tier] || 0), 0);
}
function luckLeft(d) {
  const q = luckQuota(d);
  return q.sandbox ? Infinity : q.basePts - luckSum(d);
}

/** 返回空串表示可加；否则是拦下的原因 */
function luckBlock(d, l, extraPicked) {
  const q = luckQuota(d);
  if (q.sandbox) return '';
  const list = extraPicked ? extraPicked.map((id) => LUCK_BY[id]).filter(Boolean).concat((d?.luck?.customs || [])) : allPickedTraits(d);
  if (list.length >= q.maxSlots) return q.bracket + '命盘最多带 ' + q.maxSlots + ' 条。';
  if (l.tier === '彩' && list.filter((x) => x.tier === '彩').length >= q.maxCai) return q.bracket + '彩阶词条最多 ' + q.maxCai + ' 条。';
  if (isBane(l) && list.filter(isBane).length >= q.maxBane) return q.bracket + '凶劫最多背 ' + q.maxBane + ' 条。';
  const used = list.reduce((s, x) => s + (TIER_COST[x.tier] || 0), 0);
  if (!isBane(l) && q.basePts - used - (TIER_COST[l.tier] || 0) < 0) return '气运点不够。先退一条，背一条凶劫换点，或改选更高配点档位。';
  return '';
}

function rollLuckOn(d, r) {
  const picked = d.luck.picked.filter((id) => d.luck.locked.indexOf(id) >= 0 && LUCK_BY[id]);
  const pool = LUCK.filter((l) => picked.indexOf(l.id) < 0 && (l.eraScope === 'ALL' || l.eraScope === d.eraId));
  for (let i = pool.length - 1; i > 0; i--) { const j = Math.floor(r() * (i + 1)); const t = pool[i]; pool[i] = pool[j]; pool[j] = t; }
  if (r() < 0.35) { const bane = pool.find(isBane); if (bane && !luckBlock(d, bane, picked)) picked.push(bane.id); }
  const q = luckQuota(d);
  const cap = q.sandbox ? 6 : Math.min(q.maxSlots, 6);
  const want = Math.max(picked.length, Math.min(cap, 3 + Math.floor(r() * 4)));
  for (const l of pool) {
    if (picked.length >= want) break;
    if (isBane(l) || picked.indexOf(l.id) >= 0) continue;
    if (!luckBlock(d, l, picked)) picked.push(l.id);
  }
  d.luck.picked = picked;
  d.luck.locked = d.luck.locked.filter((id) => picked.indexOf(id) >= 0);
}

function randomRoleOn(d, seed) {
  const r = rngOf(seed), pick = (arr) => arr[Math.floor(r() * arr.length)];
  const ro = d.role;
  ro.mode = '天机随机'; ro.rosterIdx = -1; ro.roleId = ''; ro.unlocked = true; ro.extraName = ''; ro.variant = ''; ro.body = '';
  ro.name = pick(SURNAMES) + pick(GIVEN); ro.aliases = ''; ro.gender = r() < 0.5 ? '男' : '女'; ro.age = 16 + Math.floor(r() * 14);
  ro.camp = pick(['散修', '寒门子弟', '小宗记名弟子', '世家旁支', '边地部族']); ro.origin = '';
  applyRace(d, r() < 0.6 ? RACES[0] : pick(RACES));
  d.dual = false;
  applyBlood(d, r() < 0.5 ? PLAIN_BLOOD : pick(ALL_BLOODS));
  applyPhys(d, r() < 0.45 ? PHYS[0] : pick(PHYS));
  const lad = ladderOf(d.eraId);
  d.cult.realm = lad[Math.floor(r() * Math.min(3, lad.length))][0];
  d.luck.locked = [];
  d.luck.picked = [];
  rollLuckOn(d, r);
}

function defaultDraft() {
  const d = blankDraft();
  applyRace(d, RACES[0]);
  applyBlood(d, PLAIN_BLOOD);
  applyPhys(d, PHYS[0]);
  setEraOn(d, 'E6');
  return d;
}

/** 草稿来自 IndexedDB 或导入文件，逐字段按默认形状校一遍，脏数据一律回落默认值 */
function normalizeDraft(raw) {
  const d = defaultDraft();
  if (!isObj(raw)) return d;
  const str = (v, n) => (typeof v === 'string' ? v.slice(0, n) : '');
  const strs = (v, n, max) => (Array.isArray(v) ? v.filter((x) => typeof x === 'string' && x).map((x) => x.slice(0, n)).slice(0, max) : []);
  const fill = (dst, src, n) => { if (isObj(src)) for (const k in dst) if (typeof src[k] === 'string') dst[k] = src[k].slice(0, n); };
  if (ERA_BY[raw.eraId]) setEraOn(d, raw.eraId);
  const t = isObj(raw.time) ? raw.time : {};
  const act = ACTS[t.actIdx];
  if (act && act.era === d.eraId) {
    setActOn(d, act.i);
    d.time.point = t.point === 1 ? 1 : 0;
    const c = parseCode(t.chapter), lo = parseCode(act.first), hi = parseCode(act.last);
    if (c && lo && hi && c[0] === lo[0] && c[1] >= lo[1] && c[1] <= hi[1]) d.time.chapter = fmtCode(c[0], c[1], lo[2]);
    const node = ATLAS[t.locIdx];
    d.time.locIdx = node && node.era === d.eraId ? node.i : (t.locIdx === -1 ? -1 : d.time.locIdx);
  }
  d.time.mode = t.mode === 'free' ? 'free' : 'act';
  d.time.freeText = str(t.freeText, 300); d.time.locText = str(t.locText, 60); d.time.weather = str(t.weather, 60);
  if (CORES.some((c) => c.name === raw.core)) d.core = raw.core;
  if (CORES.some((c) => c.name === raw.subCore) && raw.subCore !== d.core) d.subCore = raw.subCore;
  if (isObj(raw.customCore)) {
    d.customCore = { 名称: str(raw.customCore.名称, 40), 核心冲突: str(raw.customCore.核心冲突, 240), 节奏侧重: str(raw.customCore.节奏侧重, 120) };
  } else if (typeof raw.customCore === 'string') {
    d.customCore = { 名称: str(raw.customCore, 40), 核心冲突: '', 节奏侧重: '' };
  }
  const ro = isObj(raw.role) ? raw.role : {};
  d.role.mode = ['原著角色', '自定义角色', '天机随机'].indexOf(ro.mode) >= 0 ? ro.mode : '自定义角色';
  const rr = ROSTER[ro.rosterIdx];
  if (d.role.mode === '原著角色' && rr && rr.era === d.eraId) { d.role.rosterIdx = rr.i; d.role.roleId = rr.roleId; }
  d.role.unlocked = ro.unlocked === true;
  d.role.extraName = str(ro.extraName, 24); d.role.name = str(ro.name, 24); d.role.aliases = str(ro.aliases, 120);
  d.role.gender = str(ro.gender, 8); d.role.age = clamp(Math.floor(num(ro.age, 0)), 0, 99999999);
  d.role.camp = str(ro.camp, 40); d.role.origin = str(ro.origin, 160);
  d.role.body = ro.body === '主身' || ro.body === '次身' ? ro.body : '';
  d.role.variant = str(ro.variant, 24);
  fill(d.race, raw.race, 160); fill(d.blood, raw.blood, 160); fill(d.phys, raw.phys, 160);
  d.dual = raw.dual === true;
  if (isObj(raw.sea) && isHex(raw.sea.a) && isHex(raw.sea.b)) d.sea = { label: str(raw.sea.label, 16) || '自选色泽', a: raw.sea.a, b: raw.sea.b };
  const cu = isObj(raw.cult) ? raw.cult : {};
  d.cult.realm = str(cu.realm, 30) || d.cult.realm;
  if (ENTRY_MODES.indexOf(cu.entry) >= 0) d.cult.entry = cu.entry;
  d.cult.domain = str(cu.domain, 16);
  d.cult.scriptures = strs(cu.scriptures, 30, 8); d.cult.arts = strs(cu.arts, 30, 8);
  d.cult.items = strs(cu.items, 30, 8).filter((id) => ITEM_BY[id] || EXTRA_ITEMS.some((x) => x.id === id));
  d.cult.customs = (Array.isArray(cu.customs) ? cu.customs : []).filter(isObj).slice(0, 3)
    .map((c) => ({ name: str(c.name, 24), grade: str(c.grade, 20), form: ITEM_FORMS.indexOf(c.form) >= 0 ? c.form : '整器' })).filter((c) => c.name);
  d.cult.source = clamp(Math.floor(num(cu.source, 0)), 0, 1e12);
  d.cult.sundries = str(cu.sundries, 120);
  const fa = isObj(raw.fate) ? raw.fate : {};
  if (INTENSITY.some((x) => x.name === fa.intensity)) d.fate.intensity = fa.intensity;
  if (MINGPAN_TIERS.some((x) => x.name === fa.mingpanTier)) d.fate.mingpanTier = fa.mingpanTier;
  if (CALAMITY_LEVELS.some((x) => x.name === fa.calamityLevel)) d.fate.calamityLevel = fa.calamityLevel;
  if (SOCIAL_HEATS.some((x) => x.name === fa.socialHeat)) d.fate.socialHeat = fa.socialHeat;
  if (LUCK_TENDENCIES.some((x) => x.name === fa.luckTendency)) d.fate.luckTendency = fa.luckTendency;
  d.fate.gfs = strs(fa.gfs, 32, 23).filter((n) => GFS.some((g) => g.name === n));
  d.fate.geo = fa.geo !== false;
  d.fate.hongluan = fa.hongluan === true;
  if (isObj(fa.customGf)) {
    d.fate.customGf = {
      name: str(fa.customGf.name, 40),
      cost: str(fa.customGf.cost, 80) || '消耗五十斤纯净源',
      mech: str(fa.customGf.mech, 160),
      returnType: ['实物待入账', '能力待兑现', '跨世传音分身'].includes(fa.customGf.returnType) ? fa.customGf.returnType : '实物待入账',
    };
  }
  const lk = isObj(raw.luck) ? raw.luck : {};
  const rawCustoms = Array.isArray(lk.customs) ? lk.customs : [];
  const customs = [];
  for (const rc of rawCustoms.slice(0, 32)) {
    if (!isObj(rc)) continue;
    const nm = str(rc.name, 24).trim();
    const tr = TIERS.includes(rc.tier) ? rc.tier : '白';
    if (!nm || customs.some((x) => x.name === nm) || LUCK_BY_NAME[nm]) continue;
    const bane = TIER_COST[tr] < 0;
    const item = {
      id: str(rc.id, 32) || ('CUSTOM-' + hash32(nm).toString(36).toUpperCase()),
      name: nm, tier: tr, summary: str(rc.summary, 160), upgradeCond: str(rc.upgradeCond, 120),
      upgradeTarget: str(rc.upgradeTarget, 24), deadlineYears: bane ? Math.max(1, Math.floor(num(rc.deadlineYears, 15))) : 0,
    };
    if (!luckBlock(d, item)) { d.luck.customs.push(item); customs.push(item); }
  }
  // 凶劫先入盘（它们反补点数），祥瑞随后逐条过上限与点数两道关
  const wanted = strs(lk.picked, 12, 64).filter((id) => LUCK_BY[id]);
  const picked = [];
  for (const id of wanted.filter((x) => isBane(LUCK_BY[x])).concat(wanted.filter((x) => !isBane(LUCK_BY[x])))) {
    if (picked.indexOf(id) < 0 && !luckBlock(d, LUCK_BY[id], picked)) picked.push(id);
  }
  d.luck.picked = picked;
  d.luck.locked = strs(lk.locked, 12, 64).filter((id) => d.luck.picked.indexOf(id) >= 0);
  applyDraftAge(d);
  return d;
}

/* ════════════════════════ 11. 由草稿推导：成年门控、遮蔽、重宝初态、首楼 stat_data、入世文牒 ════════════════════════ */

const rosterOf = (d) => (d.role.mode === '原著角色' && d.role.rosterIdx >= 0 ? ROSTER[d.role.rosterIdx] || null : null);

// BEGIN CHARACTER STAGES
// 岁数有区间时取一个建档默认值。章号决定门控，改大骨龄不能提前解锁。
const childAges = { 小囡囡:3, 囡囡:3, 幼年狠人兄长:11, 小石头:3, 太阴玉兔:14, 映晓晓:6, 小道士:1, 小紫:5 };
function chapterMinorAge(name, chapter, rosterMinor, appearance = '') {
  const n = /^W-C(\d{4})$/.exec(chapter || '');
  if (n) {
    const ch = Number(n[1]);
    if (name === '火灵儿' && ch < 420) return 16; // W-C0151 十五六岁
    if (name === '云曦' && ch < 619) return 14;
    if (name === '石昊' && ch < 619) {
      if (ch < 50) return ch < 6 ? 1 : 3;
      if (ch < 117) return ch < 54 ? 4 : 6;
      return ch < 261 ? 9 : ch < 385 ? 13 : 16;
    }
    if (name === '石毅' && ch < 385) return ch <= 57 ? 3 : 16;
    if (name === '秦昊' && ch >= 645 && ch <= 672) return 15;
  }
  if (Object.hasOwn(childAges,name)) return childAges[name];
  if (rosterMinor || /幼童|幼年|稚童|奶娃|小不点|小囡囡/.test(appearance)) return 6;
  return 0;
}
// 只收已确认的死亡节点。名录 lastChapter 包含遗物和追忆，不能当作死期。
// 同一底本内，第一章起禁活体接管，若有第二章则从该章恢复（原著复生）。
const canonDeathWindows = {
  秦瑶:['Z-C0832'], 韩长老:['Z-C0096'], 韩飞羽:['Z-C0101'], 姜汉忠:['Z-C0110'],
  彩云仙子:['Z-C0393'], 姬惠:['Z-C0438'], 金赤霄:['Z-C0608'], 欧阳晔:['Z-C0641'], 柳枫:['Z-C0756'], 李恒:['Z-C0756'],
  青蛟王:['Z-C0788'], 金翅小鹏王:['Z-C0811'], 元古:['Z-C0867'], 华云飞:['Z-C0919'], 鳄祖:['Z-C0932'],
  天皇子:['Z-C1065'], 王腾:['Z-C1084'], 戚天:['Z-C1477'], 长生天尊:['Z-C1590'], 大成圣体:['Z-C1590'],
  轮回之主:['Z-C1603'], 盖九幽:['Z-C1605'], 神墟之主:['Z-C1605'], 弃天至尊:['Z-C1608'],
  姜太虚:['Z-C1610','Z-C1819'], 姬子:['Z-C1610','Z-C1819'], 摇光圣子:['Z-C1645'], 龙女:['Z-C1670'],
  安妙依:['Z-C1702'], 宁飞:['Z-C1722'], 逍遥天尊:['Z-C1753'],
  石皇:['Z-C1762'], 宣明:['Z-C1747'], 吴清风:['Z-C1801'], 杨怡:['Z-C1802'],
  赤龙道人:['Z-C1794'], 孔雀王:['Z-C1794'], 乌鸦道人:['Z-C1794'], 砍柴老人:['Z-C1793'],
  神蚕公主:['Z-C1785'], 老疯子:['Z-C1793'], 人魔老爷子:['Z-C1793'], 柳寇:['Z-C1794'], 姜怀仁:['Z-C1794'],
  吴中天:['Z-C1794'], 奇士府老府主:['Z-C1802'], 源鬼:['Z-C1807'], 源神:['Z-C1808'],
  幼年狠人兄长:['HG-S06'], 卓云长老:['W-C0195'], 熊飞:['W-C0195'], 补天阁主:['W-C0195'], 雨王:['W-C0466'],
  黄羽:['W-C0593'], 冥子:['W-C0675'], 堕神子:['W-C0906'], 钧道:['W-C0940'], 帝昆:['W-C0975'], 银坤:['W-C0995'],
  风行天:['W-C1125'], 紫日天君:['W-C1365'], 元青:['W-C1713'],
  赤蒙泓:['W-C1661'], 金展:['W-C1833'], 蒲魔王:['W-C1981'], 蓝仙:['W-C1986'],
  混元仙王:['W-C2000'], 石毅:['W-C2002'], 秦昊:['W-C2002'], 小石头:['W-C2002'],
  王十:['W-C1837'], 夏幽雨:['W-C1957'], 秦长生:['W-C1974'], 卫家四凰:['W-C1986','W-C2015'], 大须陀:['W-C1986'],
  宁川:['W-C2002'], 邀月公主:['W-C2002'], 水晶头骨:['W-C2008'], 尸骸仙帝:['W-C2014'],
  独孤云:['W-C2008'], 谪仙:['W-C2009'], 仙金道人:['W-C2009'], 穆青:['W-C2009'],
  苍狼王:['S-C0091'], 西林神子:['S-C0543'], 罗洪:['S-C0594'], 灵族宿老:['S-C0650'],
  阎洛:['S-C0782'], 罗世荣:['S-C0851'], 机械族圣子:['S-C0899'], 秦珞音:['S-C0915','S-C1212'],
  周尚:['S-C0946'], 白蛇:['S-C0970'], 沅族准天尊:['S-C1393'], 太武:['S-C1426'], 四劫雀主:['S-C1630'],
  蚕皇:['S-C1642','S-C1644'], 腐尸:['S-C1642','S-C1644'], 狗皇:['S-C1642','S-C1644'], 古青:['S-C1643','S-C1644'],
};
// 这几人的末章内仍有生前场景，整章走完才锁。单纯失联和退隐不列入。
const diedInLastChapter = new Set(['晨溪','向宇飞']);
function canonDeathAt(name, chapter, lastChapter = '') {
  if (diedInLastChapter.has(name) && lastChapter && chapter?.split('-')[0] === lastChapter.split('-')[0] && chapter > lastChapter) return lastChapter;
  const span = Object.hasOwn(canonDeathWindows,name) && canonDeathWindows[name];
  if (!span || typeof chapter !== 'string' || chapter.split('-')[0] !== span[0].split('-')[0]) return '';
  return chapter >= span[0] && (!span[1] || chapter < span[1]) ? span[0] : '';
}
const deadTakeoverMessage = '该角色在此章前已坐化/陨落，若欲改命请选更早幕次入局';
// END CHARACTER STAGES
function draftMinorAge(d) {
  const r = rosterOf(d);
  return chapterMinorAge(r?.name || d.role.name,d.time.chapter,r?.adult === 1,[d.role.name,d.role.variant].join(' '));
}
function applyDraftAge(d) {
  const age = draftMinorAge(d);
  if (age && (!num(d.role.age,0) || num(d.role.age,0) >= 18)) d.role.age = age;
  if (minorLocked(d) || (d.role.age > 0 && d.role.age < 18)) d.fate.hongluan = false;
}
function setDraftChapter(d, chapter) {
  const prior = draftMinorAge(d);
  d.time.chapter = chapter;
  const r = rosterOf(d);
  if (r?.name === '石昊' && d.role.variant === '石村奶娃' && chapter >= 'W-C0261') {
    d.role.variant = chapter < 'W-C1653' ? r.variants[1] : r.variants[2];
  }
  if (prior && d.role.age === prior) d.role.age = 0;
  applyDraftAge(d);
}
function deadRole(d, r = rosterOf(d)) {
  if (d.role.mode !== '原著角色' && !r) return false;
  const name = d.role.extraName || d.role.name;
  const known = r || ROSTER.find(x=>x.era === d.eraId && (x.roleId === d.role.roleId || x.name === name || x.aliases.includes(name)));
  return !!canonDeathAt(known?.name || name,d.time.chapter,known?.lastChapter);
}
function minorLocked(d) {
  return !!draftMinorAge(d) || YOUNG_RE.test((d.role.name || '') + '|' + (d.role.variant || ''));
}

function adultOf(d) {
  if (minorLocked(d)) return '未成年';
  const age = num(d.role.age, 0);
  if (age > 0 && age < 18) return '未成年';
  if (age >= 18) return '成年';
  const r = rosterOf(d);
  return r && r.adult === 0 ? '成年' : '未知';
}

function playerId(d) {
  const ro = d.role;
  if (ro.mode === '原著角色') {
    if (ro.rosterIdx >= 0 && ro.roleId) return ro.roleId;
    if (ro.extraName) return 'CHAR-CUSTOM-CANON-' + hash32((ERA_BY[d.eraId] || {}).code + '·' + ro.extraName).toString(36).toUpperCase();
  }
  return 'PLAYER';
}

const isCanon = (d) => d.role.mode === '原著角色' && playerId(d) !== 'PLAYER';
const axesLocked = (d) => !!rosterOf(d) && !d.role.unlocked;

function itemInfo(id) {
  const t = ITEM_BY[id];
  if (t) return { id: t.id, name: t.name, shield: t.shield, unique: true, t: t };
  const x = EXTRA_ITEMS.find((e) => e.id === id);
  return x ? { id: x.id, name: x.name, shield: x.shield, unique: false, x: x } : null;
}

function shieldOf(d) {
  let lv = 0;
  const names = [];
  for (const id of d.cult.items) { const it = itemInfo(id); if (it && it.shield > 0) { lv = Math.max(lv, it.shield); names.push(it.name); } }
  return { lv: lv, names: names };
}

function itemForm(name) {
  if (/残片|铜块/.test(name)) return '残片';
  if (/种子/.test(name)) return '种子';
  if (/圣果|果实/.test(name)) return '果实';
  if (/药株/.test(name)) return '整株';
  if (/书|经|骨块|符骨|残卷|真解/.test(name)) return '孤本载体';
  return '整器';
}

const holderName = (roleId) => { const r = ROSTER.find((x) => x.roleId === roleId); return r ? r.name : roleId; };

/** 二十五件唯一重宝的开局归属。同纪元按锚定章号与出世章号比先后；前代遗物与前代人物手里的器物留在原主名下；后世之物未出世 */
function itemStates(d) {
  const pid = playerId(d), eraNo = Number(d.eraId.slice(1)), out = {};
  const elder = (roleId) => ROSTER.some((r) => r.roleId === roleId && Number(r.era.slice(1)) < eraNo);
  for (const t of ITEMS) {
    let holder = t.holder, status;
    if (d.cult.items.indexOf(t.id) >= 0) { holder = pid; status = '主角持有'; }
    else if (t.era === d.eraId) {
      const c = codeCmp(d.time.chapter, t.ref);
      status = t.holder && (c == null || c >= 0 || elder(t.holder)) ? '原主持有' : '未出世';
    } else status = Number(t.era.slice(1)) < eraNo && t.holder ? '原主持有' : '未出世';
    if (status === '未出世') holder = '';
    out[t.id] = { 名称: t.name, 排他类型: t.excl, 持有人ID: holder, 状态: status };
  }
  return out;
}

/** 按原著，锚定章号这一刻已在所扮角色名下的重宝（供第七步一键带上，消耗品请自行取舍） */
function canonHeld(d) {
  const pid = playerId(d);
  if (pid === 'PLAYER') return [];
  return ITEMS.filter((t) => t.holder === pid && t.era === d.eraId && (codeCmp(d.time.chapter, t.ref) || 0) >= 0).map((t) => t.id);
}

function chapterWindow(d) {
  const a = ACTS[d.time.actIdx], c = parseCode(d.time.chapter), hi = a ? parseCode(a.last) : null;
  if (!a || !c || !hi) return [];
  const out = [];
  for (let n = c[1]; n <= Math.min(hi[1], c[1] + 2); n++) out.push(fmtCode(c[0], n, c[2]));
  if (c[1] >= hi[1]) { const nx = ACTS[a.i + 1]; if (nx && nx.era === a.era) out.push(nx.first); }
  return out;
}

const starOf = (node) => { let n = node; while (n && n.zoom > 1 && ATLAS[n.parent]) n = ATLAS[n.parent]; return n || node; };

function lifeOf(d) { return draftRealm(d).life; }

const splitNames = (s) => String(s || '').split(/[、，,;；\/|\s]+/).map((x) => cut(x, 16)).filter(Boolean).slice(0, 12);

function buildBag(d) {
  const bag = {};
  for (const id of d.cult.items) {
    const it = itemInfo(id);
    if (!it) continue;
    if (it.unique) bag[it.name] = { itemId: it.id, 品阶: it.t.excl === '唯一实体' ? '唯一重宝' : '孤本秘术载体', 形态: itemForm(it.name), 遮蔽天机等级: it.shield, 数量: 1, 状态与催动代价: cut(it.t.note, 80) };
    else bag[it.name] = { itemId: it.id, 品阶: it.x.grade, 形态: it.x.form, 遮蔽天机等级: it.shield, 数量: 1, 状态与催动代价: cut(it.x.note, 80) };
  }
  for (const c of d.cult.customs) {
    const nm = cut(c.name, 24);
    if (!nm || bag[nm]) continue;
    bag[nm] = { itemId: 'CUSTOM-' + hash32(nm).toString(36).toUpperCase(), 品阶: cut(c.grade, 20) || '凡品', 形态: ITEM_FORMS.indexOf(c.form) >= 0 ? c.form : '整器', 遮蔽天机等级: 0, 数量: 1, 状态与催动代价: '' };
  }
  return bag;
}

function timeDesc(d) {
  const a = ACTS[d.time.actIdx];
  if (d.time.mode === 'free') return cut(d.time.freeText, 200) + '（世界书窗口参照 ' + formatChapCode(d.time.chapter) + '）';
  return '自「' + cleanActTitle(a.title) + '」切入，' + formatChapCode(d.time.chapter);
}

/** 变量里不许有图片编码，也不许有失控的超长文本 */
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

/** 按设定集 07 · 三 的结构组装完整首楼 stat_data。派生字段留空，交给遮天宇宙ZOD.js 的 finishRoot 去算。 */
function buildStatData(d) {
  if (deadRole(d)) throw new Error(deadTakeoverMessage);
  applyDraftAge(d);
  const era = ERA_BY[d.eraId], act = ACTS[d.time.actIdx], vol = VOL_BY[act.vol];
  const node = d.time.locIdx >= 0 ? ATLAS[d.time.locIdx] || null : null;
  const ro = d.role, pid = playerId(d), canon = isCanon(d), adult = adultOf(d), sh = shieldOf(d), ch = d.time.chapter;
  const aliases = splitNames(ro.aliases);
  const name = cut(ro.name, 24);

  const luck = {};
  for (const id of d.luck.picked) {
    const l = LUCK_BY[id];
    if (!l) continue;
    const bane = isBane(l);
    luck[l.name] = {
      词条ID: l.id, 品阶: l.tier, 效果摘要: cut(l.sum, 160), 状态: '生效中', 化解或晋阶条件: cut(l.cond, 120),
      蜕变目标: cut(l.target, 40), 进度: '', 自拟: false,
      死劫: bane ? { 条件: cut(l.cond, 120), 劫兆: '未显', 期限年数: l.years } : null,
      倒计时年数: bane ? l.years : null,
    };
  }
  for (const c of (d.luck.customs || [])) {
    const nm = cut(c.name, 24);
    if (!nm || luck[nm]) continue;
    const bane = TIER_COST[c.tier] < 0;
    const cond = cut(c.upgradeCond, 120);
    const years = bane ? Math.max(1, Math.floor(num(c.deadlineYears, 15))) : null;
    luck[nm] = {
      词条ID: cut(c.id, 32) || ('CUSTOM-' + hash32(nm).toString(36).toUpperCase()),
      品阶: c.tier, 效果摘要: cut(c.summary, 160), 状态: '生效中', 化解或晋阶条件: cond,
      蜕变目标: cut(c.upgradeTarget, 40), 进度: '', 自拟: true,
      死劫: bane ? { 条件: cond || cut(c.summary, 120) || '渡过死劫', 劫兆: '未显', 期限年数: years } : null,
      倒计时年数: years,
    };
  }

  const roster = {};
  if (canon) {
    roster[pid] = {
      roleId: pid, 标准真名: name, 别名列表: aliases, 所属纪元与阵营: era.code + '·' + (cut(ro.camp, 40) || '未详'),
      种族血脉体质简表: [d.race.名称, d.blood.主血脉名称, d.phys.名称].map((x) => cut(x, 24)).join('／'),
      存亡状态: '存活', 长存手段: '', 玩家接管状态: ro.body === '主身' ? '主身接管' : ro.body === '次身' ? '次身接管' : '本尊全接管',
      骨龄成年: adult, 当前外显形态: cut(ro.variant, 24), 最后在场幕: 1, 最后联系幕: 1, 最后已知地点ID: node ? node.id : '',
      好感度: 0, 好感阶段: '', 羁绊档位: '', 关键宿命改写摘要: '',
    };
  }

  const sd = {
    时空: {
      当前部: era.book, 当前纪元ID: era.id, 当前纪元码: era.code, 当前纪元展示名: era.name,
      纪元时间描述: timeDesc(d), 开局至今经过年数: 0, 时辰与天象: cut(d.time.weather, 60),
      当前篇章: vol.id + ' ' + vol.title, 当前幕: act.id + ' ' + act.title, 当前幕章节范围: [act.first, act.last],
      当前章号: ch, 已触发关闭章节: [],
      最近章节结算: { [ch]: { 标题: SEC_TITLE[ch] || act.title, 状态: '进行中', 结算摘要: '' } },
      幕内预读章数: 2, 所在地点ID: node ? node.id : '', 所在星域: node ? starOf(node).name : '',
      当前大地点: node ? node.name : cut(d.time.locText, 40), 当前小地点: node ? cut(d.time.locText, 40) : '',
      当前世界通行法: era.sys, 累计幕次: 1,
    },
    主角: {
      roleId: pid, 姓名: name, 道号或化名: aliases, 性别: cut(ro.gender, 8), 骨龄: num(ro.age, 0), 骨龄成年: adult,
      寿元上限: lifeOf(d), 气血枯荣态: '', 扮演模式: ro.mode, 接管原著角色ID: canon ? pid : '', 控制身躯标识: ro.body,
      阵营底色: cut(ro.camp, 40), 出身与师承: cut(ro.origin, 160),
      种族: { 名称: cut(d.race.名称, 40), 族系大类: cut(d.race.族系大类, 40), 本源形态与种族天赋: cut(d.race.本源形态与种族天赋, 160), 寿元与化形特性: cut(d.race.寿元与化形特性, 160) },
      血脉: {
        主血脉名称: cut(d.blood.主血脉名称, 40), 副血脉或混血源: d.dual ? cut(d.blood.副血脉或混血源, 40) : '', 血脉品阶: cut(d.blood.血脉品阶, 30),
        浓度与觉醒阶位: cut(d.blood.浓度与觉醒阶位, 60), 祖血神通与共鸣: cut(d.blood.祖血神通与共鸣, 160), 血脉桎梏与冲突: cut(d.blood.血脉桎梏与冲突, 160),
      },
      体质: { 名称: cut(d.phys.名称, 40), 源流品阶: cut(d.phys.源流品阶, 40), 法则特性: cut(d.phys.法则特性, 160), 异象: cut(d.phys.异象, 80), 桎梏与代价: cut(d.phys.桎梏与代价, 160) },
      苦海或神环色泽: d.sea.label + '（' + d.sea.a + '／' + d.sea.b + '）',
      修行: {
        主修体系: era.sys, 当前境界: cut(d.cult.realm, 30), 各体系境界记录: { [era.sys]: cut(d.cult.realm, 30) },
        场域或源术品阶: cut(d.cult.domain, 16), 跨纪元入局方式: d.cult.entry, 常态战力档: draftRealm(d).tierName, 当前爆发战力档: draftRealm(d).tierName, 下一道坎: draftRealm(d).next,
      },
      资源状态: { 神力或精气: 100, 道伤与负面状态: [] },
      气运: { 词条: luck, 结局: null },
      主修经文: d.cult.scriptures.map((s) => cut(s, 30)), 掌握秘术与宝术: d.cult.arts.map((s) => cut(s, 30)),
      纯净源折算储备斤数: num(d.cult.source, 0), 行囊重宝: buildBag(d), 低阶消耗品归并摘要: cut(d.cult.sundries, 120),
    },
    人物: { 活跃档案: {}, 永久名册: roster },
    势力与大世: {
      当前主线焦点: act.title, 禁区与厄土异动: '', 近期星空与平台传闻: act.rumor ? [cut(act.rumor, 200)] : [],
      交战态势: { 交战中: false, 战场禁制: '', 敌方摘要与档差: '' }, 势力关系: {},
      玩家道统: {
        已创立或执掌: false, 名称: '', 势力类型: '', 兴衰档位: '初创微末', 驻地地点ID: '', 护山阵纹品阶: '', 镇教底蕴器物: [],
        纯净源储备斤数: 0, 每载净收支斤数: 0, 气运威名值: 0, 传承代数: 1, 核心宿老与战将: [], 历代编年摘要: [],
      },
    },
    因果: {
      推演烈度: d.fate.intensity, 世界线态势: '原著正轨', 万古定数铁律: [], 已改写定数: {}, 唯一机缘归属: itemStates(d), 酝酿余波: [], 跨纪元遗泽: [],
      禁忌注视: { 最高遮蔽等级: sh.lv, 生效遮蔽物: sh.names, 当前最高实际等级: 0, 善意护道印记: [], 感应记录: {} },
    },
    神念传书: [],
    命数: {
      首楼已钤印: true,
      叙事核心: d.core,
      副叙事核心: d.subCore && d.subCore !== d.core ? d.subCore : '',
      自定义母题: {
        名称: cut(d.customCore?.名称, 40),
        核心冲突: cut(d.customCore?.核心冲突, 240),
        节奏侧重: cut(d.customCore?.节奏侧重, 120),
      },
      已启用金手指: d.fate.gfs.slice(),
      红鸾道侣: adult === '成年' && d.fate.hongluan === true,
      地理参考喂AI: d.fate.geo !== false,
      命盘配点档位: d.fate.mingpanTier || '争渡18',
      大世劫难烈度: d.fate.calamityLevel || '原著铁血',
      群像交互热度: d.fate.socialHeat || '天骄争鸣',
      天命气运倾向: d.fate.luckTendency || '稳健厚积',
    },
    脚本提醒: [],
  };
  if (d.fate.gfs.includes('无字天书·自定义金手指铸造台')) {
    const cg = isObj(d.fate.customGf) ? d.fate.customGf : {};
    const cName = cut(cg.name, 40), cMech = cut(cg.mech, 160);
    sd.金手指 = {
      '无字天书·自定义金手指铸造台': {
        已铸造: Boolean(cName && cMech),
        自定名称: cName,
        消耗规则: cut(cg.cost || '消耗五十斤纯净源', 80),
        核心机制: cMech,
        回报类型: ['实物待入账', '能力待兑现', '跨世传音分身'].includes(cg.returnType) ? cg.returnType : '实物待入账',
        触发次数: 0,
        近期记录: [],
        操作流水: [],
      },
    };
  }
  assertClean(sd, 'stat_data');
  return sd;
}

/** 入世文牒：只写事实与起笔要求，一行一件事 */
function buildEdict(d) {
  const era = ERA_BY[d.eraId], act = ACTS[d.time.actIdx], ro = d.role;
  const node = d.time.locIdx >= 0 ? ATLAS[d.time.locIdx] || null : null;
  const place = [node ? node.name : '', cut(d.time.locText, 40)].filter(Boolean).join('·');
  const aliases = splitNames(ro.aliases);
  const adult = adultOf(d);
  const L = ['【五色祭坛入世文牒】'];
  L.push(era.name + (place ? '，' + place : '') + '。' + (cut(d.time.weather, 60) ? cut(d.time.weather, 60) + '。' : ''));
  L.push(d.time.mode === 'free'
    ? '时间切口：' + cut(d.time.freeText, 200) + '。世界书窗口参照 ' + codeLabel(d.time.chapter) + '。'
    : '时点：' + cleanActTitle(act.title) + '，章号 ' + codeLabel(d.time.chapter) + '。');
  const who = [cut(ro.name, 24) + (isCanon(d) ? '（接管原著本尊' + (ro.body ? '·' + ro.body : '') + (ro.variant ? '，' + cut(ro.variant, 24) : '') + '）' : '')];
  if (aliases.length) who.push('又称' + aliases.slice(0, 4).join('、'));
  if (ro.gender) who.push(cut(ro.gender, 8));
  if (num(ro.age, 0) > 0) who.push('骨龄' + num(ro.age, 0) + '岁');
  if (adult === '未成年') who.push('未成年');
  L.push('入世者：' + who.join('，') + '。');
  if (ro.camp || ro.origin) L.push('来历：' + [cut(ro.camp, 40), cut(ro.origin, 160)].filter(Boolean).join('；') + '。');
  L.push('根脚：' + cut(d.race.名称, 40) + '；' + cut(d.blood.主血脉名称, 40) + (d.dual && d.blood.副血脉或混血源 ? '混' + cut(d.blood.副血脉或混血源, 40) : '') + '；' + cut(d.phys.名称, 40) + '，苦海' + d.sea.label + '。');
  L.push('修为：' + cut(d.cult.realm, 30) + '（' + era.sys + '，' + d.cult.entry + '）' + (d.cult.domain ? '，' + d.cult.domain : '') + '。');
  if (d.cult.scriptures.length || d.cult.arts.length) L.push('所学：' + d.cult.scriptures.concat(d.cult.arts).join('、') + '。');
  const bag = Object.keys(buildBag(d));
  if (bag.length || d.cult.source > 0 || d.cult.sundries) L.push('随身：' + bag.concat(d.cult.source > 0 ? ['纯净源' + d.cult.source + '斤'] : [], d.cult.sundries ? [cut(d.cult.sundries, 120)] : []).join('、') + '。');
  const lk = allPickedTraits(d);
  if (lk.length) L.push('命盘：' + lk.map((l) => l.name + '（' + l.tier + (l.custom ? '·自拟' : '') + '）').join('、') + '。');
  let sceneText = formatSceneText(act.scene);
  const rCanon = rosterOf(d);
  const selfSet = isCanon(d) ? new Set([cut(ro.name, 24), ...aliases, ...(rCanon ? [rCanon.name, ...(rCanon.aliases || [])] : [])]) : null;
  if (selfSet) {
    sceneText = sceneText.replace(/在场焦点人物含([^。]+)。/, (_, rawList) => {
      const rest = rawList.split('、').map((s) => s.trim()).filter((s) => s && !selfSet.has(s));
      return rest.length ? '在场同幕人物含' + rest.join('、') + '。' : '四方风云已动。';
    });
  }
  L.push('开场处境：' + sceneText);
  if (d.time.mode !== 'free' && act.pts[d.time.point]) {
    let ptText = act.pts[d.time.point];
    if (selfSet) {
      for (const sn of selfSet) {
        if (sn && sn.length >= 2) ptText = ptText.replace('与' + sn + '结交', '踏入风波现场');
      }
    }
    L.push('我的切入：' + ptText + '。');
  }
  const coreDesc = '主叙事核心「' + d.core + '」' + (d.subCore && d.subCore !== d.core ? '，副核「' + d.subCore + '」' : '');
  const motifName = cut(d.customCore?.名称, 40);
  const motifDesc = motifName ? '，自定义母题【' + motifName + '】' + (cut(d.customCore?.核心冲突, 120) ? '（' + cut(d.customCore.核心冲突, 120) + '）' : '') : '';
  const lawDesc = [d.fate.mingpanTier || '争渡18', d.fate.calamityLevel || '原著铁血', d.fate.socialHeat || '天骄争鸣', d.fate.luckTendency || '稳健厚积'].join(' / ');
  L.push(coreDesc + motifDesc + '，因果推演「' + d.fate.intensity + '」，天道法则「' + lawDesc + '」。');
  if (d.fate.gfs.includes('无字天书·自定义金手指铸造台') && cut(d.fate.customGf?.name, 40)) {
    L.push('无字天书已铸「' + cut(d.fate.customGf.name, 40) + '」：' + cut(d.fate.customGf.mech, 120) + '。');
  }
  L.push('请从这一幕当下写起。先落地点与天象，再写眼前的人和事，停在我可以落子的地方。不替我说话，不替我拿主意，不预告后文。');
  return L.join('\n');
}

/** 逐步体检。hard 为真的条目不解决就不能落笔。 */
function issuesOf(d) {
  const out = [], add = (step, hard, msg) => out.push({ step: step, hard: hard, msg: msg });
  const act = ACTS[d.time.actIdx];
  if (!act || act.era !== d.eraId) add(1, true, '还没选定入场的幕。');
  else {
    const c = parseCode(d.time.chapter), lo = parseCode(act.first), hi = parseCode(act.last);
    if (!c || !lo || !hi || c[0] !== lo[0] || c[1] < lo[1] || c[1] > hi[1]) add(1, true, '锚定章号不在这一幕的范围内。');
  }
  if (d.time.mode === 'free' && !cut(d.time.freeText, 10)) add(1, true, '自由时间切口还没写。');
  if (d.role.mode === '原著角色' && !isCanon(d)) add(3, true, '还没选定要接管的原著人物。');
  if (deadRole(d)) add(3, true, deadTakeoverMessage);
  if (!cut(d.role.name, 24)) add(3, true, '主角还没有名字。');
  if (!cut(d.race.名称, 40)) add(3, true, '种族名称还空着。');
  if (!cut(d.blood.主血脉名称, 40)) add(4, true, '主血脉名称还空着。');
  if (d.dual && !cut(d.blood.副血脉或混血源, 40)) add(4, false, '开了双血混血，副血脉还没填。');
  if (!cut(d.phys.名称, 40)) add(4, true, '体质名称还空着。');
  const q = luckQuota(d), traits = allPickedTraits(d), left = luckLeft(d);
  if (!q.sandbox && left < 0) add(5, true, '气运点透支了 ' + (-left) + ' 点。');
  if (!q.sandbox && traits.length > q.maxSlots) add(5, true, q.bracket + '最多带 ' + q.maxSlots + ' 条词条，当前已选 ' + traits.length + ' 条。');
  if (!q.sandbox && traits.filter((t) => t.tier === '彩').length > q.maxCai) add(5, true, q.bracket + '彩阶词条最多 ' + q.maxCai + ' 条。');
  if (!q.sandbox && traits.filter(isBane).length > q.maxBane) add(5, true, q.bracket + '凶劫最多背 ' + q.maxBane + ' 条。');
  for (const c of (d.luck.customs || [])) {
    if (TIER_COST[c.tier] < 0 && !(num(c.deadlineYears, 0) > 0)) add(5, true, '自拟凶劫「' + c.name + '」须填正整数死劫期限年数。');
  }
  if (!traits.length) add(5, false, '命盘还空着。不带词条也能入世。');
  if (!cut(d.cult.realm, 30)) add(6, true, '起始境界还没定。');
  if (realmRankOfDraft(d) >= 13 && d.cult.entry === '本世原生') add(6, false, '起步就是 ' + draftRealm(d).tierName + '高位格，当世天道与禁区会盯上你。');
  if (adultOf(d) === '未知') add(7, false, '骨龄未知，红鸾保持挂起。');
  if (d.fate.gfs.includes('无字天书·自定义金手指铸造台') && (!cut(d.fate.customGf?.name, 40) || !cut(d.fate.customGf?.mech, 160))) {
    add(7, true, '已勾选「无字天书·自定义金手指铸造台」，须填写自定名称与核心机制。');
  }
  return out;
}

let saveTimer = null;
let asideQueued = false;

function setSaved(text) {
  state.saveState = text;
  const el = state.overlay ? state.overlay.querySelector('.zt-op-saved') : null;
  if (el) el.textContent = text;
}

/** 草稿有改动时调用：防抖存 IndexedDB，并刷新右侧预览与步进点 */
function touch() {
  state.hasDraft = true;
  setSaved('草稿待存');
  unlater(saveTimer);
  saveTimer = later(saveDraftNow, 700);
  if (!asideQueued) { asideQueued = true; raf(() => { asideQueued = false; if (state.panel === 'wizard') { renderAside(); renderRail(); } }); }
}

async function saveDraftNow(expectedChatId = TH.chatId()) {
  unlater(saveTimer);
  saveTimer = null;
  if (!state.draft) return;
  try {
    assertChat(expectedChatId);
    await ARCH.put(DRAFT_KEY, { v: 1, at: Date.now(), chatId:expectedChatId, step: state.step, draft: clone(state.draft) });
    if (TH.chatId() !== expectedChatId) return;
    state.hasDraft = true;
    const t = new Date();
    setSaved(ARCH.broken ? '草稿只在内存里，刷新即失' : '草稿已存 ' + pad(t.getHours(), 2) + ':' + pad(t.getMinutes(), 2));
  } catch (e) { setSaved('草稿没存上'); warn(e); }
}

/* ════════════════════════ 12. 全屏面板骨架与表单小件 ════════════════════════ */

const q = (selector) => (state.overlay ? state.overlay.querySelector(selector) : null);
let prevFocus = null;
const visited = {};

function openPanel(kind) {
  ensureOverlay();
  if (!state.panel) prevFocus = D.activeElement;
  state.panel = kind;
  syncOverlay();
  renderPanel();
  applyTheme();
}

function closePanel(save = true) {
  if (save && state.panel === 'wizard') saveDraftNow();
  disconnectIO();
  state.panel = null;
  const dlg = q('.zt-op-dlg');
  if (dlg) dlg.remove();
  syncOverlay();
  applyTheme();
  renderHost();
  try {
    if (prevFocus?.isConnected) prevFocus.focus();
    else if (prevFocus?.dataset.ztAction) setMenuIdx(state.menuIdx, true);
  } catch (_) {}
}

function renderPanel() {
  const ov = ensureOverlay();
  const old = ov.querySelector('.zt-op-dlg');
  if (old) old.remove();
  let dlg = null;
  if (state.panel === 'wizard') dlg = buildWizard();
  else if (state.panel === 'arch') dlg = buildArchives();
  else if (state.panel === 'tools') dlg = buildTools();
  if (!dlg) return;
  ov.insertBefore(dlg, ov.firstChild.nextSibling);
  if (state.panel === 'wizard') { visited[state.step] = true; renderRail(); renderStep(true); renderAside(); renderFoot(); }
  const focusTo = dlg.querySelector('.zt-op-main') || dlg;
  try { focusTo.focus({ preventScroll: true }); } catch (_) {}
}

function dialogShell(title, sub, small, bodyKids, footKids) {
  return h('div', { class: 'zt-op-dlg zt-coffin-box' + (small ? ' is-sm' : ' zt-op-wizard'), role: 'dialog', 'aria-modal': 'true', 'aria-label': title, tabindex: -1 },
    h('div', { class: 'zt-op-hd' },
      h('div', { class: 'zt-op-hd-t' }, h('small', { text: sub }), h('strong', { class: 'zt-op-hd-step', text: title })),
      h('div', { class: 'zt-op-rail' }),
      h('div', { class: 'zt-op-hd-r' },
        h('span', { class: 'zt-op-saved', text: '' }),
        h('button', { type: 'button', class: 'zt-op-x', 'aria-label': '关闭', title: '关闭（Esc）', text: '✕', onclick: closePanel }))),
    h('div', null, h('div', { class: 'zt-rift-band' }), h('div', { class: 'zt-op-wuse' }, h('i'))),
    bodyKids,
    h('div', { class: 'zt-op-ft' }, footKids));
}

function opt(cls, isOn, onPick, kids, role, lock) {
  const el = h('div', { class: cls + (isOn ? ' is-on' : ''), role: role || 'radio', 'aria-checked': String(!!isOn), tabindex: lock ? -1 : 0, 'aria-disabled': lock ? 'true' : null }, kids);
  if (!lock) {
    el.addEventListener('click', onPick);
    el.addEventListener('keydown', (ev) => { if (ev.key === 'Enter' || ev.key === ' ') { ev.preventDefault(); onPick(); } });
  }
  return el;
}

/** 改了草稿里的非文本项：存草稿，重画当前步 */
function commit(fn) { return () => { fn(); touch(); renderStep(false); }; }

function tab(label, isOn, fn, uiOnly) {
  return h('button', { type: 'button', class: 'zt-op-tab' + (isOn ? ' is-on' : ''), role: 'tab', 'aria-selected': String(!!isOn), text: label, onclick: () => { fn(); if (!uiOnly) touch(); renderStep(false); } });
}

function chip(label, isOn, fn, small, lock) {
  return h('button', { type: 'button', class: 'zt-op-chip' + (isOn ? ' is-on' : ''), 'aria-pressed': String(!!isOn), disabled: !!lock, onclick: commit(fn) }, label, small ? h('small', { text: small }) : null);
}

function fld(label, control, hint) {
  return h('label', { class: 'zt-op-fld' }, h('span', { class: 'zt-op-lab', text: label }), control, hint ? h('span', { class: 'zt-op-hint', text: hint }) : null);
}

function txt(obj, key, o) {
  o = o || {};
  const isNum = o.type === 'number';
  const el = h(o.area ? 'textarea' : 'input', {
    class: 'zt-op-in', type: o.area ? null : (isNum ? 'number' : 'text'), placeholder: o.ph || null, maxlength: isNum ? null : (o.max || 120),
    rows: o.area ? (o.rows || 2) : null, readOnly: !!o.lock, inputmode: isNum ? 'numeric' : null, min: isNum ? 0 : null, autocomplete: 'off', spellcheck: 'false',
  });
  el.value = obj[key] == null || (isNum && !obj[key]) ? '' : String(obj[key]);
  el.addEventListener('input', () => {
    obj[key] = isNum ? clamp(Math.floor(num(el.value, 0)), 0, o.maxNum || 1e12) : el.value;
    if (o.after) o.after();
    touch();
  });
  return el;
}

function sel(obj, key, options, o) {
  o = o || {};
  const el = h('select', { class: 'zt-op-in', disabled: !!o.lock }, options.map((p) => h('option', { value: String(p[0]), text: p[1] })));
  el.value = String(obj[key]);
  el.addEventListener('change', () => {
    obj[key] = o.num ? Number(el.value) : el.value;
    if (o.after) o.after();
    touch();
    if (o.rerender) renderStep(false);
  });
  return el;
}

function sw(isOn, title, desc, onToggle, lock) {
  return h('button', { type: 'button', class: 'zt-op-sw' + (isOn ? ' is-on' : '') + (lock ? ' is-lock' : ''), role: 'switch', 'aria-checked': String(!!isOn), disabled: !!lock, onclick: onToggle },
    h('span', { class: 'k', 'aria-hidden': 'true' }), h('span', { class: 'tx' }, h('b', { text: title }), h('span', { text: desc })));
}

function sec(title, small) {
  const kids = Array.prototype.slice.call(arguments, 2);
  return h('section', { class: 'zt-op-sec' }, h('h3', null, title, small ? h('small', { text: small }) : null), kids);
}

function swatch(sk) {
  return h('span', { class: 'zt-op-swatch', 'aria-hidden': 'true' }, [sk.bg, sk.main, sk.sub].map((c) => h('i', { style: { background: c } })));
}

let rosterIO = null;
function disconnectIO() { if (rosterIO) { try { rosterIO.disconnect(); } catch (_) {} rosterIO = null; } }
function makeIO(root) {
  disconnectIO();
  if (!W.IntersectionObserver || !W.ZTAvatars) return null;
  const io = new W.IntersectionObserver((entries) => {
    for (const e of entries) {
      if (!e.isIntersecting) continue;
      io.unobserve(e.target);
      if (e.target.__fill) { const f = e.target.__fill; e.target.__fill = null; f(); }
    }
  }, { root: root, rootMargin: '160px' });
  rosterIO = io;
  return io;
}

/* ════════════════════════ 13. 八步建档向导 ════════════════════════ */

function buildWizard() {
  return dialogShell('八步入世', '五色祭坛 · 八步入世', false,
    h('div', { class: 'zt-op-bd' },
      h('div', { class: 'zt-op-main', tabindex: -1 }),
      h('aside', { class: 'zt-op-aside' + (ui.asideOpen ? ' is-open' : ''), 'aria-label': '道籍实时预览' })),
    null);
}

function renderRail() {
  const rail = q('.zt-op-rail');
  if (!rail || state.panel !== 'wizard') return;
  const iss = issuesOf(state.draft);
  rail.setAttribute('role', 'tablist');
  rail.setAttribute('aria-label', '建档步骤');
  rail.textContent = '';
  STEPS.forEach((s, i) => {
    const hard = iss.some((x) => x.step === i && x.hard);
    const cls = 'zt-op-st' + (i === state.step ? ' is-cur' : '') + (hard && visited[i] ? ' is-todo' : (visited[i] && i !== state.step ? ' is-done' : ''));
    rail.appendChild(h('button', { type: 'button', class: cls, role: 'tab', 'aria-selected': String(i === state.step), 'aria-label': '第' + (i + 1) + '步 ' + s.t + (hard ? '，有未填项' : ''), title: s.t, onclick: () => goStep(i) },
      gua(s.gua), h('span', { class: 'l zt-rail-full', text: s.t }), h('span', { class: 'l zt-rail-short', 'aria-hidden': 'true', text: ['择纪','时点','叙事','道身','血脉','命盘','秘境','命数'][i] })));
  });
  const t = q('.zt-op-hd-step');
  if (t) t.textContent = '第' + '一二三四五六七八'.charAt(state.step) + '步 · ' + STEPS[state.step].t;
  const bar = q('.zt-op-wuse i');
  if (bar) bar.style.width = ((state.step + 1) / STEPS.length * 100) + '%';
  const sv = q('.zt-op-saved');
  if (sv) sv.textContent = state.saveState || '';
}

function goStep(i) {
  visited[state.step] = true;
  state.step = clamp(i, 0, STEPS.length - 1);
  visited[state.step] = true;
  renderRail();
  renderStep(true);
  renderFoot();
  const main = q('.zt-op-main');
  try { if (main) main.focus({ preventScroll: true }); } catch (_) {}
  unlater(saveTimer);
  saveTimer = later(saveDraftNow, 700);
}

function renderStep(reset) {
  const main = q('.zt-op-main');
  if (!main || state.panel !== 'wizard') return;
  disconnectIO();
  const keep = reset ? 0 : main.scrollTop;
  // 重画会换掉被点的那个节点；记下它在可聚焦序列里的位置，画完把焦点放回同一位置
  let focusIdx = -1;
  if (!reset && D.activeElement && main.contains(D.activeElement)) focusIdx = Array.prototype.indexOf.call(main.querySelectorAll(FOCUSABLE), D.activeElement);
  main.textContent = '';
  main.appendChild(h('div', { class: reset ? 'zt-op-step-in' : '' },
    h('p', { class: 'zt-op-lead', text: STEPS[state.step].lead }),
    STEP_FNS[state.step](state.draft)));
  main.scrollTop = keep;
  if (focusIdx >= 0) {
    const list = main.querySelectorAll(FOCUSABLE);
    const el = list[Math.min(focusIdx, list.length - 1)];
    try { if (el) el.focus({ preventScroll: true }); } catch (_) {}
  }
}

function renderFoot() {
  const ft = q('.zt-op-ft');
  if (!ft) return;
  const last = state.step === STEPS.length - 1;
  ft.textContent = '';
  ft.appendChild(h('button', { type: 'button', class: 'zt-op-btn', disabled: state.step === 0, text: '上一步', onclick: () => goStep(state.step - 1) }));
  ft.appendChild(h('span', { class: 'mid', text: (state.step + 1) + ' / ' + STEPS.length + ' · ' + STEPS[state.step].t }));
  ft.appendChild(last
    ? h('button', { type: 'button', class: 'zt-op-btn is-pri', text: '落笔入世', onclick: doSeal })
    : h('button', { type: 'button', class: 'zt-op-btn is-pri', text: '下一步', onclick: () => goStep(state.step + 1) }));
}

/* ── 第一步 · 择纪 ── */
function stepEra(d) {
  const era = ERA_BY[d.eraId] || ERAS[0];
  const ext = ERA_EXT[era.id], skin = SKIN_BY[era.skin] || SKINS[0];
  const list = h('div', { class: 'zt-era-list', role: 'radiogroup', 'aria-label': '九大纪元' });
  const choose = (id) => {
    if (d.eraId === id) return;
    setEraOn(d, id); touch(); applyTheme(); renderStep(false);
  };
  ERAS.forEach((item, i) => {
    const selected = item.id === era.id;
    list.appendChild(h('button', { type: 'button', class: 'zt-era-pick' + (selected ? ' is-on' : ''),
      role: 'radio', 'aria-checked': String(selected), 'data-zt-era': item.id, tabindex: selected ? 0 : -1,
      text: item.code, title: item.name, onclick: () => choose(item.id),
      onkeydown: (event) => {
        const step = { ArrowLeft: -1, ArrowUp: -1, ArrowRight: 1, ArrowDown: 1 }[event.key];
        if (!step) return;
        event.preventDefault(); event.stopPropagation();
        const next = ERAS[(i + step + ERAS.length) % ERAS.length];
        choose(next.id);
        q('[data-zt-era="' + next.id + '"]')?.focus({ preventScroll: true });
      },
    }));
  });
  return h('div', { class: 'zt-era-layout' }, list,
    h('section', { class: 'zt-era-entry', 'aria-label': '当前纪元详情' },
      h('h3', { text: era.name }), h('p', { text: era.sum }),
      h('dl', { class: 'zt-op-kv' },
        h('dt', { text: '出典' }), h('dd', { text: era.book }),
        h('dt', { text: '通行法' }), h('dd', { text: ext.law }),
        h('dt', { text: '时代' }), h('dd', { text: ext.env }),
        h('dt', { text: '人物' }), h('dd', { text: ext.figs }),
        h('dt', { text: '篇幅' }), h('dd', { text: formatChapCode(ext.span) + '，共 ' + eraActs(era.id).length + ' 幕' }),
        h('dt', { text: '皮肤' }), h('dd', null, swatch(skin), skin.name))));
}

/* ── 第二步 · 时点 ── */
function locOptions(eraId) {
  const nodes = ATLAS.filter((n) => n.era === eraId);
  const out = [['-1', '不指定，交给首幕叙事']];
  const walk = (parentIdx, depth) => { for (const n of nodes) if (n.parent === parentIdx) { out.push([String(n.i), '　'.repeat(depth) + n.name]); walk(n.i, depth + 1); } };
  for (const r of nodes) if (r.parent < 0 || !ATLAS[r.parent] || ATLAS[r.parent].era !== eraId) { out.push([String(r.i), r.name]); walk(r.i, 1); }
  return out;
}

function chapterStepper(d, act) {
  const lo = parseCode(act.first), hi = parseCode(act.last), c = parseCode(d.time.chapter) || lo;
  const set = (n) => { setDraftChapter(d,fmtCode(lo[0], clamp(n, lo[1], hi[1]), lo[2])); touch(); renderStep(false); };
  const inp = h('input', { class: 'zt-op-in zt-op-code', type: 'number', min: lo[1], max: hi[1], step: 1, 'aria-label': '锚定章号的数字部分', style: { width: '6.5em' } });
  inp.value = String(c[1]);
  inp.addEventListener('change', () => set(Math.floor(num(inp.value, lo[1]))));
  return h('div', { class: 'zt-op-rowf' },
    h('span', { class: 'zt-op-code', text: formatChapCode(act.first).split('第')[0]+'第' }),
    h('button', { type: 'button', class: 'zt-op-btn is-sm', text: '−', 'aria-label': '前一章', disabled: c[1] <= lo[1], onclick: () => set(c[1] - 1) }),
    inp, h('span', { text: lo[0].endsWith('S') ? '节' : '章' }),
    h('button', { type: 'button', class: 'zt-op-btn is-sm', text: '+', 'aria-label': '后一章', disabled: c[1] >= hi[1], onclick: () => set(c[1] + 1) }),
    h('span', { class: 'zt-op-dim', text: '本幕 ' + formatChapCode(act.first + ' – ' + act.last) + (SEC_TITLE[d.time.chapter] ? ' · ' + SEC_TITLE[d.time.chapter] : '') }));
}

function stepTime(d) {
  const acts = eraActs(d.eraId), vols = eraVols(d.eraId);
  const act = ACTS[d.time.actIdx] && ACTS[d.time.actIdx].era === d.eraId ? ACTS[d.time.actIdx] : acts[0];
  const free = d.time.mode === 'free';
  const row = (isOn, fn, title, meta) => h('button', { type: 'button', class: 'zt-op-row' + (isOn ? ' is-on' : ''), 'aria-pressed': String(!!isOn), onclick: commit(fn) },
    h('span', { class: 't', text: title }), h('span', { class: 'm zt-op-code', text: meta }));
  const nextActs = acts.filter((a) => a.i > act.i).slice(0, 4);
  const win = chapterWindow(d);

  return h('div', null,
    h('div', { class: 'zt-op-tabs', role: 'tablist', 'aria-label': '入场方式' },
      tab('按原著幕次入场', !free, () => { d.time.mode = 'act'; }),
      tab('同纪元自由时间切口', free, () => { d.time.mode = 'free'; })),
    free ? h('div', { class: 'zt-op-sec' },
      fld('自由时间切口', txt(d.time, 'freeText', { area: true, rows: 3, max: 300, ph: '例：九龙拉棺抵达北斗之前三百年，东荒南域一处无名小洞天。' }),
        '世界书窗口仍按下面选的参照章号开启；正文从你写的这个切口起笔。')) : null,
    h('div', { class: 'zt-op-tri' },
      h('div', { class: 'zt-op-col' }, h('h4', { text: '篇 · 卷' }), vols.map((v) => {
        const list = acts.filter((a) => a.vol === v.id);
        return list.length ? row(v.id === act.vol, () => setActOn(d, list[0].i), cleanActTitle(v.title), list.length + ' 幕 · ' + formatChapCode(list[0].first) + ' 起') : null;
      })),
      h('div', { class: 'zt-op-col' }, h('h4', { text: '幕' }), acts.filter((a) => a.vol === act.vol).map((a) =>
        row(a.i === act.i, () => setActOn(d, a.i), cleanActTitle(a.title), formatChapCode(a.first + ' – ' + a.last)))),
      h('div', { class: 'zt-op-col is-det' }, h('h4', { text: free ? '参照幕' : '事件与介入点' }),
        h('div', { class: 'zt-op-det' },
          h('div', null, h('h5', { text: '开场处境' }), h('p', { class: 'zt-op-quote', text: formatChapCode(act.scene) })),
          h('div', null, h('h5', { text: '坊间风声' }), h('p', { class: 'zt-op-dim', text: formatChapCode(act.rumor) })),
          free ? null : h('div', { role: 'radiogroup', 'aria-label': '介入点' }, h('h5', { text: '介入点' }),
            h('div', { class: 'zt-op-stack' }, act.pts.map((p, i) => opt('zt-op-pt', d.time.point === i, commit(() => { d.time.point = i; setDraftChapter(d,i === 0 ? act.first : act.mid); }), [
              h('b', { text: i === 0 ? '①' : '②' }),
              h('span', null, formatChapCode(p), '　', h('span', { class: 'zt-op-code zt-op-dim', text: '锚 ' + formatChapCode(i === 0 ? act.first : act.mid) })),
            ])))),
          h('div', null, h('h5', { text: '锚定章号' }), chapterStepper(d, act)),
          h('div', null, h('h5', { text: '开局将开启的章节窗口' }),
            h('div', { class: 'zt-op-win' }, win.map((c, i) => h('span', { class: i === 0 ? 'cur' : '' }, h('span', { class: 'zt-op-code', text: formatChapCode(c) }), SEC_TITLE[c] ? ' ' + SEC_TITLE[c] : '', i === 0 ? ' 当前' : ' 预读'))),
            h('p', { class: 'zt-op-hint', text: '走过的章节随即关闭；到幕尾会预开下一幕首章。' })),
          nextActs.length ? h('div', null, h('h5', { text: '此后几幕（只列标题）' }),
            h('ul', { class: 'zt-op-stack' }, nextActs.map((a) => h('li', { class: 'zt-op-dim' }, cleanActTitle(a.title), ' · ', formatChapCode(a.first))))) : null,
          h('div', { class: 'zt-op-g2' },
            fld('落脚地', sel(d.time, 'locIdx', locOptions(d.eraId), { num: true }), '按开场处境预选了一处，可改。'),
            fld('小地点（可空）', txt(d.time, 'locText', { max: 40, ph: '如：玉皇顶南天门外' }))),
          fld('时辰与天象（可空）', txt(d.time, 'weather', { max: 60, ph: '如：暮春，晴空骤暗' }))))),
    avatarZone(d));
}

/* ── 第三步 · 叙事核心 ── */
function stepCore(d) {
  const subName = d.subCore && d.subCore !== d.core ? d.subCore : '';
  return h('div', null,
    h('div', { class: 'zt-core-bar' },
      h('span', { class: 'zt-core-pill', text: '主核：' + d.core }),
      subName ? h('span', { class: 'zt-core-pill is-sub', text: '副核：' + subName }) : h('span', { class: 'zt-op-dim', text: '副核：未设（可选一门双线并行）' }),
      subName ? h('button', { type: 'button', class: 'zt-op-btn is-sm', text: '取消副核', onclick: commit(() => { d.subCore = ''; }) }) : null,
      cut(d.customCore?.名称, 40) ? h('span', { class: 'zt-core-pill', text: '母题：' + cut(d.customCore.名称, 20) }) : null),
    h('div', { class: 'zt-op-cores', role: 'radiogroup', 'aria-label': '十二叙事核心' }, CORES.map((c, i) => {
      const fit = c.eras.indexOf(d.eraId) >= 0 || /通用|跨纪元/.test(c.eras);
      const isMain = d.core === c.name;
      const isSub = !isMain && d.subCore === c.name;
      return opt('zt-op-card zt-coffin-box zt-core-card' + (isSub ? ' is-sub' : ''), isMain, commit(() => {
        d.core = c.name;
        if (d.subCore === c.name) d.subCore = '';
      }), [
        h('div', { class: 'zt-core-media' },
          h('img', { src: c.art, alt: c.name, decoding: 'async' }),
          h('div', { class: 'zt-core-badges' },
            h('span', { class: 'zt-core-num', text: (CORE_NUMS[i] || String(i + 1)) + ' · ' + c.name }),
            h('span', { class: 'zt-op-rowf', style: { gap: '.3em' } },
              isMain ? h('span', { class: 'zt-op-shield lv3', text: '主核' }) : null,
              isSub ? h('span', { class: 'zt-op-shield lv2', text: '副核' }) : null,
              fit ? h('span', { class: 'zt-op-shield', text: '合当前纪元' }) : null))),
        h('div', { class: 'zt-core-body' },
          h('div', null,
            h('p', { text: c.focus }),
            h('dl', { class: 'zt-op-kv' },
              h('dt', { text: '追踪指标' }), h('dd', { text: c.track }),
              h('dt', { text: '推荐纪元' }), h('dd', { text: formatErasText(c.eras) }))),
          h('div', { class: 'zt-core-foot' },
            h('span', { class: 'zt-op-hint', text: isMain ? '已选为主叙事核心' : '点卡片为主核' }),
            h('button', {
              type: 'button',
              class: 'zt-op-btn is-sm' + (isSub ? ' is-pri' : ''),
              disabled: isMain,
              text: isMain ? '主核不可兼副核' : (isSub ? '已作副核 · 取消' : '设为副核'),
              onclick: (ev) => {
                ev.stopPropagation();
                if (isMain) return;
                d.subCore = isSub ? '' : c.name;
                touch(); renderStep(false);
              },
            }))),
      ]);
    })),
    h('div', { class: 'zt-core-custom' },
      sec('自定义母题', '100% 手写，可与主副核心叠加写进世界书提示',
        h('div', { class: 'zt-op-g2' },
          fld('母题名称', txt(d.customCore, '名称', { max: 40, ph: '例：古史考据与幕后布局' })),
          fld('节奏侧重', txt(d.customCore, '节奏侧重', { max: 120, ph: '例：前期隐忍考据，中后期一战定鼎' })),
          h('div', { class: 'zt-op-span' },
            fld('核心冲突', txt(d.customCore, '核心冲突', { area: true, rows: 2, max: 240, ph: '写清你想额外锚定的戏剧冲突、人物关系张力或改命执念' })))))));
}

/* ── 第四步 · 道身与种族 ── */
function setRoleMode(d, m) {
  const ro = d.role;
  if (ro.mode === m) return;
  ro.mode = m;
  ro.rosterIdx = -1; ro.roleId = ''; ro.extraName = ''; ro.body = ''; ro.variant = '';
  ro.unlocked = m !== '原著角色';
}

function adultNote(d) {
  const a = adultOf(d);
  if (minorLocked(d)) return '成年门控：未成年（幼态锁定，改骨龄也不解锁）';
  if (a === '未成年') return '成年门控：未成年（骨龄不足十八）';
  if (a === '成年') return '成年门控：成年';
  return '成年门控：未知（骨龄留空且名录未标注）';
}

function draftPortrait(d) {
  return { key: playerId(d), name: d.role.name || '无名', variant: d.role.variant, gender: d.role.gender, age: d.role.age, realm: d.cult.realm, isPlayer: true, size: 96 };
}

function changeAvatar() {
  const d = state.draft;
  if (!d) return;
  const key = playerId(d);
  const picked = avatarInfo(draftPortrait(d));
  const info = { roleId: key, name: d.role.name || '无名', eraId: d.eraId, eraCode: (ERA_BY[d.eraId] || {}).code || '', age: d.role.age, realm: d.cult.realm,
    variant: d.role.variant || '', isPlayer: key === 'PLAYER', scope: 'chat', chatId: TH.chatId(),
    initialPortraitSrc: picked.portraitSrc || picked.src, initialCrop: picked.crop };
  const done = () => refreshAvatars();
  const A = W.ZTAvatars;
  if (A && typeof A.openCropModal === 'function') {
    try { A.openCropModal(Object.assign({}, info, { onSaved: done })); return; } catch (e) { warn(e); }
  }
  openCropFallback(info, () => {
    done();
    W.dispatchEvent(new W.CustomEvent('zt-opening-portrait-changed', { detail: { key } }));
  });
}

function refreshAvatars() {
  if (state.panel === 'wizard') { if ([1, 3, 7].includes(state.step)) renderStep(false); renderAside(); }
  else renderHost();
}

function roleCanon(d) {
  const ro = d.role, era = ERA_BY[d.eraId];
  const list = ROSTER.filter((r) => r.era === d.eraId);
  const grid = h('div', { class: 'zt-op-roster', role: 'radiogroup', 'aria-label': '本纪元原著人物' });
  const fillGrid = () => {
    const kw = ui.rosterQ.trim();
    const shown = list.filter((r) => (!ui.rosterTier || r.tier === ui.rosterTier) &&
      (!kw || r.name.indexOf(kw) >= 0 || r.camp.indexOf(kw) >= 0 || r.aliases.some((a) => a.indexOf(kw) >= 0)));
    const io = makeIO(grid);
    grid.textContent = '';
    for (const r of shown) {
      const locked = deadRole(d,r);
      grid.appendChild(opt('zt-op-rc', ro.rosterIdx === r.i, commit(() => pickRosterOn(d, r)), [
        avatarNode({ key: r.roleId, name: r.name, variant: r.variants[0], io: io }),
        h('span', { style: { 'min-width': '0' } }, h('span', { class: 'n', text: r.name }), h('span', { class: 'm', text: locked ? deadTakeoverMessage : tierName(r.tier) + ' · ' + r.camp })),
      ], 'radio', locked));
    }
    if (!shown.length) grid.appendChild(h('p', { class: 'zt-op-empty', text: '这一纪元的名录里没有对得上的人。可以在下面手输补录。' }));
  };
  const search = h('input', { class: 'zt-op-in', type: 'search', maxlength: 20, placeholder: '搜姓名、称号或阵营', 'aria-label': '搜索原著人物', autocomplete: 'off' });
  search.value = ui.rosterQ;
  search.addEventListener('input', () => { ui.rosterQ = search.value; fillGrid(); });
  fillGrid();

  const r = rosterOf(d);
  const exIn = h('input', { class: 'zt-op-in', type: 'text', maxlength: 24, placeholder: '名录外的原著人物姓名', 'aria-label': '手输补录原著人物', autocomplete: 'off' });
  exIn.value = ro.extraName;
  const addExtra = () => {
    let nm = cut(exIn.value, 24);
    if (!nm) { toast('先写上这位人物的名字。'); return; }
    if (!list.some(x=>x.name === nm || x.aliases.includes(nm))) try { const A = W.ZTAvatars; if (A && typeof A.canon === 'function') { const std = A.canon(nm, era.code); if (typeof std === 'string' && std) nm = cut(std, 24); } } catch (_) {}
    const hit = list.find((x) => x.name === nm || x.aliases.indexOf(nm) >= 0);
    if (hit && deadRole(d,hit)) { toast(deadTakeoverMessage); return; }
    if (hit) { pickRosterOn(d, hit); toast('名录里有这个人，已按原著回填：' + hit.name); }
    else {
      ro.mode = '原著角色'; ro.rosterIdx = -1; ro.roleId = ''; ro.unlocked = true; ro.extraName = nm; ro.name = nm; ro.variant = ''; ro.body = '';
      toast('已补录' + nm + '。种族、血脉和体质可按原著填写。');
    }
    touch(); renderStep(false);
  };

  return sec('原著人物', era.name + ' 名录 ' + list.length + ' 人',
    h('div', { class: 'zt-op-rowf', style: { 'margin-bottom': '.5em' } },
      h('div', { style: { flex: '1 1 14em', 'min-width': '0' } }, search),
      h('div', { class: 'zt-op-chips' }, [['', '全部'], ...['S','A','B'].map(id=>[id,tierName(id)])].map((t) =>
        h('button', { type: 'button', class: 'zt-op-chip' + (ui.rosterTier === t[0] ? ' is-on' : ''), 'aria-pressed': String(ui.rosterTier === t[0]), text: t[1], onclick: () => { ui.rosterTier = t[0]; renderStep(false); } })))),
    grid,
    r ? h('div', { class: 'zt-op-stack', style: { 'margin-top': '.7em' } },
      h('p', { class: 'zt-op-note' }, '已选 ', h('b', { text: r.name }), '　', tierName(r.tier) + ' · 战力 ' + cleanRankLabel(r.rank) + ' · 初态 ' + (String(r.realm).split('▸')[0] || '未详'),
        r.aliases.length ? '。接管后这些称呼一并归你：' + r.aliases.join('、') + '。' : '。'),
      sw(ro.unlocked, '解锁变异改写', '关着时，种族、血脉、体质按原著锁定。打开后三项都能改，走变异路线。', commit(() => { ro.unlocked = !ro.unlocked; if (!ro.unlocked) applyCanonAxes(d, r); })),
      r.roleId === 'CHAR-YUECHAN' ? fld('控制哪一具身躯', sel(ro, 'body', [['主身', '主身 · 补天教圣女月婵'], ['次身', '次身 · 天仙子清漪']]), '两具身躯可以同场，接管时要指明其一。') : null) : null,
    h('div', { class: 'zt-op-rowf', style: { 'margin-top': '.7em' } },
      h('div', { style: { flex: '1 1 14em', 'min-width': '0' } }, exIn),
      h('button', { type: 'button', class: 'zt-op-btn', text: '补录接管', onclick: addExtra })),
    ro.extraName && !r ? h('p', { class: 'zt-op-note', style: { 'margin-top': '.5em' } }, '当前补录：', h('b', { text: ro.extraName })) : null);
}

function roleIdentity(d) {
  applyDraftAge(d);
  const ro = d.role, r = rosterOf(d);
  const note = h('span', { class: 'zt-op-hint', text: adultNote(d) });
  const upd = () => { note.textContent = adultNote(d); };
  const syncFace = () => {
    q('.zt-op-avbtn .zt-op-av')?.replaceWith(avatarNode(draftPortrait(d)));
    q('.zt-op-portrait')?.replaceWith(openingPortrait(d));
  };
  const ageInput = txt(ro, 'age', { type:'number', maxNum:99999999, ph:r ? '留空即按原著时点' : '如 18', after:upd });
  ageInput.addEventListener('change',()=>{
    applyDraftAge(d);
    ageInput.value = ro.age ? String(ro.age) : '';
    upd(); touch(); syncFace();
  });
  return sec('身份', r ? '姓名随原著人物锁定，其余可补' : '',
    h('div', { class: 'zt-op-g2' },
      fld('姓名', txt(ro, 'name', { max: 24, lock: !!r, ph: '主角的名字', after: upd })),
      fld('道号或化名', txt(ro, 'aliases', { max: 120, ph: '多个用顿号隔开' })),
      fld('性别', txt(ro, 'gender', { max: 8, ph: '男 / 女 / 其他', after: syncFace })),
      h('label', { class: 'zt-op-fld' }, h('span', { class: 'zt-op-lab', text: '骨龄（岁）' }),
        ageInput, note),
      fld('阵营底色', txt(ro, 'camp', { max: 40, ph: '如：东荒散修 / 石村族人' })),
      fld('出身与师承', txt(ro, 'origin', { area: true, max: 160, ph: '一两句话即可' }))));
}

function openingPortrait(d) {
  const picked = avatarInfo(draftPortrait(d));
  const img = h('img', { class: 'zt-op-portrait', alt: (d.role.name || '主角') + '半身立绘', decoding: 'async' });
  if (picked.src) {
    if (W.ZTAvatars?.applyImg) W.ZTAvatars.applyImg(img, picked, 'portrait');
    else if (!(LOCAL_ART_EDITION && localArtUI.bind(img, picked.portraitSrc || picked.src))) img.src = picked.portraitSrc || picked.src;
  }
  return img;
}

function avatarZone(d) {
  const ro = d.role, r = rosterOf(d), era = ERA_BY[d.eraId];
  const A = W.ZTAvatars, id = playerId(d);
  const ctx = { chatId: TH.chatId(), eraCode: era.code };
  const style = isCanon(d) && A?.getRoleStyle?.(id, ctx);
  let variants = r ? r.variants.slice() : [];
  try {
    if (isCanon(d) && A && typeof A.variants === 'function') {
      const vs = A.variants(playerId(d), era.code);
      if (Array.isArray(vs) && vs.length) variants = vs.map((v) => cut(v && v.variant, 24)).filter(Boolean);
    }
  } catch (_) {}
  return sec('主角头像', '图片只留在浏览器本地，不进变量',
    h('div', { class: 'zt-op-avz' },
      h('div', { class: 'zt-op-facepair' },
        h('button', { type: 'button', class: 'zt-op-avbtn', 'aria-label': '更换主角头像', title: '上传或裁剪头像', onclick: changeAvatar },
          avatarNode(draftPortrait(d))), openingPortrait(d)),
      h('div', { class: 'zt-op-stack' },
        style?.roleId ? h('div', null, h('span', { class: 'zt-op-lab', text: '角色画风' }),
          h('div', { class: 'zt-op-chips', role: 'group', 'aria-label': '角色画风' }, [{ id: '', name: '跟随全局' }, ...A.styles].map(s =>
            h('button', { type: 'button', class: 'zt-op-chip' + (s.id === style.override ? ' is-on' : ''), text: s.name,
              'aria-pressed': String(s.id === style.override), onclick: () => {
                if (s.id) A.setRoleStyle(id, s.id, { ...ctx, scope: style.scope === 'chat' ? 'chat' : 'global' });
                else A.followDefault(id, ctx).catch(warn);
              } })))) : null,
        variants.length ? h('div', null, h('span', { class: 'zt-op-lab', text: '内置变体' }),
          h('div', { class: 'zt-op-chips', style: { 'margin-top': '.25em' } }, variants.map((v) => chip(v, ro.variant === v, () => { ro.variant = v; })))) : null,
        h('p', { class: 'zt-op-hint', text: W.ZTAvatars ? '点头像可以上传、框选裁剪，或恢复内置图。' : '点头像可以用简易裁剪框上传本地图片。' }),
        minorLocked(d) ? h('p', { class: 'zt-op-note is-warn', text: '所选形态属幼态，骨龄锁定为未成年，红鸾全程挂起。' }) : null)));
}

function raceSection(d) {
  const lock = axesLocked(d);
  const fam = FAMS[ui.raceFam] || FAMS[0];
  return sec('种族', FAMS.length + ' 大族系 ' + RACES.length + ' 种原著种族，也可以四个字段全部手写',
    lock ? h('p', { class: 'zt-op-note', style: { 'margin-bottom': '.6em' }, text: '眼下按原著人物锁定。要改，先打开上面的「解锁变异改写」。' }) : null,
    h('div', { class: 'zt-op-tabs', role: 'tablist', 'aria-label': '族系大类' }, FAMS.map((f, i) => tab(f, i === ui.raceFam, () => { ui.raceFam = i; }, true))),
    h('div', { class: 'zt-op-chips' }, RACES.filter((x) => x.fam === fam).map((x) => chip(x.name, d.race.名称 === x.name, () => applyRace(d, x), null, lock))),
    h('div', { class: 'zt-op-g2', style: { 'margin-top': '.8em' } },
      fld('名称', txt(d.race, '名称', { max: 40, lock: lock })),
      fld('族系大类', txt(d.race, '族系大类', { max: 40, lock: lock })),
      fld('本源形态与种族天赋', txt(d.race, '本源形态与种族天赋', { area: true, max: 160, lock: lock })),
      fld('寿元与化形特性', txt(d.race, '寿元与化形特性', { area: true, max: 160, lock: lock }))));
}

function stepRole(d) {
  const ro = d.role;
  return h('div', null,
    h('div', { class: 'zt-op-tabs', role: 'tablist', 'aria-label': '扮演模式' }, ['原著角色', '自定义角色', '天机随机'].map((m) => tab(m, ro.mode === m, () => setRoleMode(d, m)))),
    ro.mode === '原著角色' ? roleCanon(d) : null,
    ro.mode === '天机随机' ? h('div', { class: 'zt-op-sealrow', style: { 'margin-bottom': '1.2em' } },
      h('p', { text: '摇一卦，随机出姓名、种族、血脉、体质、起步境界与命盘。摇出来的每一项都还能改。' }),
      h('button', { type: 'button', class: 'zt-op-btn is-pri', text: '天机摇卦', onclick: commit(() => randomRoleOn(d, hash32(String(Date.now()) + Math.random()))) })) : null,
    roleIdentity(d), avatarZone(d), raceSection(d));
}

/* ── 第五步 · 血脉与体质 ── */
function toggleIn(arr, v, max, msg) {
  const i = arr.indexOf(v);
  if (i >= 0) { arr.splice(i, 1); return true; }
  if (arr.length >= max) { toast(msg); return false; }
  arr.push(v);
  return true;
}

function stepBlood(d) {
  const lock = axesLocked(d);
  const sys = BLOODS[ui.bloodSys] || BLOODS[0];
  const cats = PHYS.map((p) => p.cat).filter((c, i, a) => a.indexOf(c) === i);
  const toSecond = d.dual && ui.bloodSlot === 'second';
  const royal = /帝血|皇血/.test(d.blood.血脉品阶 + d.blood.主血脉名称);
  const ca = h('input', { type: 'color', class: 'zt-op-color', 'aria-label': '苦海上层色' });
  const cb = h('input', { type: 'color', class: 'zt-op-color', 'aria-label': '苦海下层色' });
  ca.value = d.sea.a; cb.value = d.sea.b;
  const onColor = () => { if (isHex(ca.value) && isHex(cb.value)) { d.sea = { label: '自选色泽', a: ca.value, b: cb.value }; touch(); } };
  ca.addEventListener('input', onColor); cb.addEventListener('input', onColor);
  ca.addEventListener('change', () => renderStep(false)); cb.addEventListener('change', () => renderStep(false));

  return h('div', null,
    lock ? h('p', { class: 'zt-op-note', style: { 'margin-bottom': '1em' }, text: '眼下按原著人物锁定血脉与体质。要改，回第四步打开「解锁变异改写」。苦海色泽不受此限。' }) : null,
    sec('血脉', BLOODS.length + ' 大原著血脉体系，可双血混血，也可以六个字段全部手写',
      h('div', { class: 'zt-op-tabs', role: 'tablist', 'aria-label': '血脉体系' }, BLOODS.map((s, i) => tab(s.sys, i === ui.bloodSys, () => { ui.bloodSys = i; }, true))),
      d.dual ? h('div', { class: 'zt-op-rowf', style: { 'margin-bottom': '.5em' } }, h('span', { class: 'zt-op-lab', text: '点选填入' }),
        h('div', { class: 'zt-op-chips' },
          h('button', { type: 'button', class: 'zt-op-chip' + (!toSecond ? ' is-on' : ''), 'aria-pressed': String(!toSecond), text: '主血脉', onclick: () => { ui.bloodSlot = 'main'; renderStep(false); } }),
          h('button', { type: 'button', class: 'zt-op-chip' + (toSecond ? ' is-on' : ''), 'aria-pressed': String(toSecond), text: '副血脉', onclick: () => { ui.bloodSlot = 'second'; renderStep(false); } }))) : null,
      h('div', { class: 'zt-op-chips' }, sys.list.map((b) => chip(b.name, d.blood.主血脉名称 === b.name || (d.dual && d.blood.副血脉或混血源 === b.name), () => applyBlood(d, b, toSecond), b.grade, lock))),
      h('div', { style: { margin: '.8em 0' } }, sw(d.dual, '双血混血', '打开后可以再选一支副血脉。两支血脉的桎梏会叠在一起算。', commit(() => {
        d.dual = !d.dual;
        if (d.dual) ui.bloodSlot = 'second'; else { d.blood.副血脉或混血源 = ''; ui.bloodSlot = 'main'; }
      }), lock)),
      h('div', { class: 'zt-op-g2' },
        fld('主血脉名称', txt(d.blood, '主血脉名称', { max: 40, lock: lock })),
        fld('副血脉或混血源', txt(d.blood, '副血脉或混血源', { max: 40, lock: lock || !d.dual, ph: d.dual ? '第二支血脉' : '开双血后可填' })),
        fld('血脉品阶', txt(d.blood, '血脉品阶', { max: 30, lock: lock })),
        fld('浓度与觉醒阶位', txt(d.blood, '浓度与觉醒阶位', { max: 60, lock: lock })),
        fld('祖血神通与共鸣', txt(d.blood, '祖血神通与共鸣', { area: true, max: 160, lock: lock })),
        fld('血脉桎梏与冲突', txt(d.blood, '血脉桎梏与冲突', { area: true, max: 160, lock: lock }))),
      h('div', { class: 'zt-op-stack', style: { 'margin-top': '.8em' } },
        h('p', { class: 'zt-op-note', text: '帝血祖器护主：身负帝血或皇血者，危急时真血悲鸣，可以不耗源石唤醒本族极道帝兵。' }),
        h('p', { class: 'zt-op-note' + (royal ? ' is-warn' : ''), text: '三代内天心压制：先祖大道未散时，后人受道痕压制，难证同道。要破局，得封源跨世、兼修异道，或褪旧血换新胎。' + (royal ? '你眼下选的正是这一类血脉。' : '') }))),
    sec('体质', PHYS.length + ' 种三部曲原文实证体质，也可以五个字段全部手写',
      h('div', { class: 'zt-op-tabs', role: 'tablist', 'aria-label': '体质出处' }, [''].concat(cats).map((c) => tab(c || '全部', ui.physCat === c, () => { ui.physCat = c; }, true))),
      h('div', { class: 'zt-op-chips' }, PHYS.filter((p) => !ui.physCat || p.cat === ui.physCat).map((p) => chip(p.name, d.phys.名称 === p.name, () => applyPhys(d, p), null, lock))),
      h('div', { class: 'zt-op-g2', style: { 'margin-top': '.8em' } },
        fld('名称', txt(d.phys, '名称', { max: 40, lock: lock })),
        fld('源流品阶', txt(d.phys, '源流品阶', { max: 40, lock: lock })),
        fld('法则特性', txt(d.phys, '法则特性', { area: true, max: 160, lock: lock })),
        fld('异象', txt(d.phys, '异象', { area: true, max: 80, lock: lock })),
        h('div', { class: 'zt-op-span' }, fld('桎梏与代价', txt(d.phys, '桎梏与代价', { area: true, max: 160, lock: lock }))))),
    sec('苦海 · 洞天色泽', SEA_COLORS.length + ' 款原著色泽，或任取双色。右侧圆镜跟着变',
      h('div', { class: 'zt-op-pal', role: 'radiogroup', 'aria-label': '原著色泽' }, SEA_COLORS.map((c) =>
        h('button', { type: 'button', class: 'zt-op-pc' + (d.sea.a === c[1] && d.sea.b === c[2] ? ' is-on' : ''), role: 'radio', 'aria-checked': String(d.sea.a === c[1] && d.sea.b === c[2]), onclick: commit(() => { d.sea = { label: c[0], a: c[1], b: c[2] }; }) },
          h('i', { style: { background: 'linear-gradient(180deg,' + c[1] + ',' + c[2] + ')' } }), h('span', { text: c[0] })))),
      h('div', { class: 'zt-op-rowf', style: { 'margin-top': '.7em' } },
        h('span', { class: 'zt-op-lab', text: '自选双色' }), ca, cb,
        h('span', { class: 'zt-op-hint', text: '当前：' + d.sea.label }))));
}

/* ── 第六步 · 天书命盘 ── */
function toggleLuck(d, l) {
  const i = d.luck.picked.indexOf(l.id);
  if (i >= 0) {
    if (!luckQuota(d).sandbox && isBane(l) && luckLeft(d) + TIER_COST[l.tier] < 0) {
      toast('这条凶劫换来的点数已经花出去了。先退掉几条祥瑞，再解它。');
      return;
    }
    d.luck.picked.splice(i, 1);
    d.luck.locked = d.luck.locked.filter((x) => x !== l.id);
    return;
  }
  const why = luckBlock(d, l);
  if (why) { toast(why); return; }
  d.luck.picked.push(l.id);
}

function removeCustomLuck(d, idx) {
  const c = d.luck.customs[idx];
  if (!c) return;
  if (!luckQuota(d).sandbox && TIER_COST[c.tier] < 0 && luckLeft(d) + TIER_COST[c.tier] < 0) {
    toast('这条自拟凶劫换来的点数已经花出去了。先退掉几条祥瑞，再解它。');
    return;
  }
  d.luck.customs.splice(idx, 1);
}

function stepLuck(d) {
  const q = luckQuota(d);
  const all = allPickedTraits(d);
  const left = luckLeft(d);
  const cai = all.filter((x) => x.tier === '彩').length;
  const bane = all.filter(isBane).length;
  const costLabel = (t) => (TIER_COST[t] > 0 ? '耗 ' + TIER_COST[t] : '补 ' + (-TIER_COST[t]));
  const leftLabel = q.sandbox ? '∞' : String(left);
  const baseLabel = q.sandbox ? '∞' : String(q.basePts);
  const slotLabel = q.sandbox ? '∞' : String(q.maxSlots);
  const ringCount = q.sandbox ? Math.max(8, Math.min(16, all.length || 8)) : q.maxSlots;

  const wheel = h('div', { class: 'zt-mp-wheel' },
    h('img', { src: ASTROLABE_ART, alt: '明盘罗盘', decoding: 'async' }),
    h('div', { class: 'zt-mp-hub' },
      h('b', { class: !q.sandbox && left < 0 ? 'zt-op-warn' : '', text: leftLabel }),
      h('small', { text: '已嵌 ' + all.length + '/' + slotLabel })));

  for (let idx = 0; idx < ringCount; idx++) {
    const t = all[idx];
    const angle = (idx / ringCount) * Math.PI * 2 - Math.PI / 2;
    const px = (50 + 40 * Math.cos(angle)).toFixed(1) + '%';
    const py = (50 + 40 * Math.sin(angle)).toFixed(1) + '%';
    if (t) {
      wheel.appendChild(h('button', {
        type: 'button',
        class: 'zt-mp-node',
        style: { left: px, top: py, '--lk': TIER_HUE[t.tier] },
        title: t.tier + ' · ' + t.name + '（点击卸下）',
        'aria-label': '卸下 ' + t.name,
        text: firstChar(t.name),
        onclick: commit(() => {
          if (t.custom) removeCustomLuck(d, d.luck.customs.findIndex((x) => x.id === t.id));
          else toggleLuck(d, t);
        }),
      }));
    } else {
      wheel.appendChild(h('span', { class: 'zt-mp-node is-empty', style: { left: px, top: py }, 'aria-hidden': 'true', text: '·' }));
    }
  }

  const compass = h('aside', { class: 'zt-mp-compass' + (ui.compassOpen ? ' is-open' : ''), 'aria-label': '明盘罗盘' },
    h('button', {
      type: 'button',
      class: 'zt-mp-cbar',
      'aria-expanded': String(ui.compassOpen),
      onclick: () => { ui.compassOpen = !ui.compassOpen; compass.classList.toggle('is-open', ui.compassOpen); },
    },
      h('span', { text: '明盘罗盘 · ' + all.length + '/' + slotLabel + ' 槽 · 余点 ' + leftLabel }),
      h('span', { class: 'zt-op-dim', text: ui.compassOpen ? '收起' : '展开' })),
    h('div', { class: 'zt-mp-cbody' },
      wheel,
      h('div', { class: 'zt-mp-stats' },
        h('span', null, '余点 ', h('b', { class: !q.sandbox && left < 0 ? 'zt-op-warn' : '', text: leftLabel }), ' / ' + baseLabel),
        h('span', null, '槽位 ', h('b', { text: String(all.length) }), ' / ' + slotLabel),
        h('span', null, '彩阶 ', h('b', { text: String(cai) }), ' / ' + (q.sandbox ? '∞' : q.maxCai)),
        h('span', null, '凶劫 ', h('b', { text: String(bane) }), ' / ' + (q.sandbox ? '∞' : q.maxBane)),
        h('span', { class: 'zt-op-span zt-op-dim', text: '境界槽档：' + q.bracket + '（' + (d.fate.mingpanTier || '争渡18') + '）' })),
      h('div', { class: 'zt-op-chips', role: 'radiogroup', 'aria-label': '命盘配点档位' }, MINGPAN_TIERS.map((mt) =>
        chip(mt.name === '无限制自由沙盒' ? '自由沙盒' : mt.name, d.fate.mingpanTier === mt.name, () => { d.fate.mingpanTier = mt.name; }))),
      h('div', { class: 'zt-op-rowf' },
        h('button', { type: 'button', class: 'zt-op-btn is-sm is-pri', text: '天机摇卦', title: '已锁定的词条保留，其余重抽', onclick: commit(() => rollLuckOn(d, rngOf(hash32(String(Date.now()) + Math.random())))) }),
        h('button', { type: 'button', class: 'zt-op-btn is-sm', text: '清掉未锁', onclick: commit(() => { d.luck.picked = d.luck.picked.filter((id) => d.luck.locked.indexOf(id) >= 0); }) })),
      all.length ? h('div', { class: 'zt-mp-inlaid' }, all.map((t) => {
        const locked = !t.custom && d.luck.locked.indexOf(t.id) >= 0;
        return h('div', { class: 'zt-mp-initem', style: { '--lk': TIER_HUE[t.tier] } },
          h('span', { class: 'tr', text: t.tier }),
          h('span', { class: 'nm', text: t.name + (t.custom ? '（自拟）' : '') }),
          !t.custom ? h('button', {
            type: 'button', class: 'zt-op-btn is-sm', text: locked ? '锁' : '未锁',
            onclick: commit(() => { toggleIn(d.luck.locked, t.id, q.sandbox ? 999 : q.maxSlots, ''); }),
          }) : h('span', { class: 'zt-op-hint', text: '自拟' }),
          h('button', {
            type: 'button', class: 'zt-op-btn is-sm', 'aria-label': '卸下 ' + t.name, text: '✕',
            onclick: commit(() => {
              if (t.custom) removeCustomLuck(d, d.luck.customs.findIndex((x) => x.id === t.id));
              else toggleLuck(d, t);
            }),
          }));
      })) : h('p', { class: 'zt-op-empty', text: '罗盘尚空。从右侧玉牌库点选，或下方手写无字命简。' })));

  const grid = h('div', { class: 'zt-op-lkgrid' });
  const countEl = h('span', { class: 'zt-op-hint', text: '' });
  const fillGrid = () => {
    const kw = ui.luckQ.trim();
    const eraF = ui.luckEra;
    const shown = LUCK.filter((l) =>
      (!ui.luckTier || l.tier === ui.luckTier) &&
      (!eraF || l.eraScope === eraF) &&
      (!kw || l.name.indexOf(kw) >= 0 || l.sum.indexOf(kw) >= 0 || l.cond.indexOf(kw) >= 0 || l.target.indexOf(kw) >= 0 || l.id.indexOf(kw) >= 0)
    );
    countEl.textContent = '显示 ' + shown.length + ' / ' + LUCK.length + ' 条';
    grid.textContent = '';
    if (!shown.length) {
      grid.appendChild(h('p', { class: 'zt-op-empty', text: '没有符合筛选条件的命盘词条。' }));
      return;
    }
    for (const l of shown) {
      const isOn = d.luck.picked.indexOf(l.id) >= 0;
      const locked = d.luck.locked.indexOf(l.id) >= 0;
      const b = isBane(l);
      const eraTag = l.eraScope === 'ALL' ? '通用' : formatErasText(l.eraScope);
      grid.appendChild(h('div', { class: 'zt-mp-plaque' + (isOn ? ' is-on' : ''), style: { '--lk': TIER_HUE[l.tier] } },
        h('button', { type: 'button', class: 'pick', 'aria-pressed': String(isOn), onclick: commit(() => toggleLuck(d, l)) },
          h('span', { class: 'zt-mp-stone', style: { backgroundImage: 'url("' + (TIER_ART[l.tier] || TIER_ART['白']) + '")' }, text: l.tier }),
          h('span', { class: 'zt-mp-meta' }, h('span', { class: 'nm', text: l.name }), h('span', { class: 'zt-mp-era', text: eraTag })),
          h('span', { class: 'cost', text: costLabel(l.tier) }),
          h('span', { class: 'ds', text: l.sum }),
          h('span', { class: 'cd', text: b ? '化解条件：' + l.cond + '（期限 ' + l.years + ' 年）' : '晋阶条件：' + l.cond }),
          l.target ? h('span', { class: 'tg', text: '蜕变目标：' + l.target }) : null),
        isOn ? h('button', {
          type: 'button', class: 'lock' + (locked ? ' is-on' : ''), 'aria-pressed': String(locked),
          'aria-label': (locked ? '已锁定 ' : '锁定 ') + l.name, title: '锁定后，摇卦不会换掉它',
          text: locked ? '锁' : '未锁',
          onclick: commit(() => { toggleIn(d.luck.locked, l.id, q.sandbox ? 999 : q.maxSlots, ''); }),
        }) : null));
    }
  };
  const search = h('input', {
    class: 'zt-op-in', type: 'search', maxlength: 24,
    placeholder: '实时搜索词条名、效果摘要、晋阶条件或蜕变目标',
    'aria-label': '搜索命盘词条', autocomplete: 'off',
  });
  search.value = ui.luckQ;
  search.addEventListener('input', () => { ui.luckQ = search.value; fillGrid(); });
  fillGrid();

  const eraChoices = [['', '全部'], ['ALL', '通用']].concat(ERAS.map((e) => [e.id, e.code + '纪元']));
  const lib = h('div', { class: 'zt-mp-lib' },
    h('div', { class: 'zt-mp-filters' },
      h('div', { class: 'zt-op-rowf' },
        h('div', { style: { flex: '1 1 14em', 'min-width': '0' } }, search),
        countEl),
      h('div', { class: 'zt-op-chips', role: 'tablist', 'aria-label': '纪元筛选' }, eraChoices.map((ec) =>
        h('button', {
          type: 'button', class: 'zt-op-chip' + (ui.luckEra === ec[0] ? ' is-on' : ''),
          'aria-pressed': String(ui.luckEra === ec[0]), text: ec[1],
          onclick: () => { ui.luckEra = ec[0]; renderStep(false); },
        }))),
      h('div', { class: 'zt-op-chips', role: 'tablist', 'aria-label': '品阶筛选' }, [''].concat(TIERS).map((t) =>
        h('button', {
          type: 'button', class: 'zt-op-chip' + (ui.luckTier === t ? ' is-on' : ''),
          'aria-pressed': String(ui.luckTier === t),
          onclick: () => { ui.luckTier = t; renderStep(false); },
        }, t || '全部品阶', t ? h('small', { text: costLabel(t) }) : null)))),
    grid);

  const cl = ui.customLuck;
  const clCost = TIER_COST[cl.tier] || 1;
  const clIsBane = clCost < 0;
  const addCustomLuck = () => {
    const nm = cut(cl.name, 24).trim();
    const sm = cut(cl.summary, 160).trim();
    const cd = cut(cl.upgradeCond, 120).trim();
    const tg = cut(cl.upgradeTarget, 24).trim();
    const yrs = clIsBane ? Math.floor(num(cl.deadlineYears, 0)) : 0;
    if (!nm) { toast('无字命简须填写词条名称。'); return; }
    if (!sm) { toast('无字命简须填写效果摘要。'); return; }
    if (LUCK_BY_NAME[nm] || d.luck.customs.some((x) => x.name === nm)) { toast('命盘已有同名词条「' + nm + '」。'); return; }
    if (clIsBane && yrs <= 0) { toast('厄/绝凶劫必须填写正整数死劫期限年数。'); return; }
    const item = {
      id: 'CUSTOM-' + hash32(nm + '|' + Date.now()).toString(36).toUpperCase(),
      name: nm, tier: cl.tier, summary: sm, upgradeCond: cd || (clIsBane ? '按条件化解死劫' : ''),
      upgradeTarget: tg, deadlineYears: yrs,
    };
    const why = luckBlock(d, item);
    if (why) { toast(why); return; }
    d.luck.customs.push(item);
    ui.customLuck = { name: '', tier: '白', summary: '', upgradeCond: '', upgradeTarget: '', deadlineYears: 15 };
    touch(); renderStep(false);
  };

  const customDesk = h('div', { class: 'zt-mp-custom' },
    sec('无字命简 · 手写自拟词条', '与预置词条共用配点（' + costLabel(cl.tier) + ' 点）',
      h('div', { class: 'zt-op-g3' },
        fld('名称', txt(cl, 'name', { max: 24, ph: '如：太初悟石胎' })),
        fld('品阶（自动算点）', sel(cl, 'tier', TIERS.map((t) => [t, t + '阶 · ' + costLabel(t) + ' 点']), { rerender: true })),
        fld('死劫期限年数（厄/绝必填）', txt(cl, 'deadlineYears', { type: 'number', maxNum: 99999, lock: !clIsBane, ph: clIsBane ? '如：15' : '仅厄/绝填写' }))),
      h('div', { class: 'zt-op-g2', style: { 'margin-top': '.6em' } },
        fld('晋阶或化解条件', txt(cl, 'upgradeCond', { max: 120, ph: '如：独立切出万斤纯净源并压制诡影' })),
        fld('蜕变目标（可选）', txt(cl, 'upgradeTarget', { max: 24, ph: '满足条件后蜕变的新词条名' })),
        h('div', { class: 'zt-op-span' }, fld('效果摘要', txt(cl, 'summary', { area: true, rows: 2, max: 160, ph: '简述词条在修行、战斗或气运上的实际效用' })))),
      h('div', { class: 'zt-op-rowf', style: { 'margin-top': '.65em' } },
        h('button', { type: 'button', class: 'zt-op-btn is-pri', text: '铭刻自拟词条', onclick: addCustomLuck }),
        h('span', { class: 'zt-op-hint', text: '写入 stat_data.主角.气运.词条 时自动标为 词条ID: CUSTOM-... 与 自拟: true。' }))));

  return h('div', null,
    h('div', { class: 'zt-mp-layout' }, compass, lib),
    customDesk,
    h('div', { class: 'zt-op-stack', style: { 'margin-top': '1em' } },
      h('p', { class: 'zt-op-note', text: '点选或自拟计点规则：白 1、黄 2、紫 4、红 6、金 9、彩 13；厄补 5 点、绝补 8 点。槽位随起步境界（凡道8 / 斩道10 / 圣道12 / 极道16）与命盘档位（10/18/30/无限）动态放宽。' }),
      h('p', { class: 'zt-op-note is-warn', text: '凶劫带期限倒计时，逾期必应劫；按条件渡过可自动蜕变为高阶目标词条。' })));
}

/* ── 第七步 · 秘境与古器 ── */
function ownLine(d, t) {
  const pid = playerId(d);
  if (!t.holder) return { warn: false, text: '原著无固定归属，' + formatChapCode(t.ref) + ' 出世。' };
  if (t.holder === pid) return { warn: false, text: '按原著本就归你，' + formatChapCode(t.ref) + ' 入手。' };
  return { warn: true, text: '原主 ' + holderName(t.holder) + '，' + formatChapCode(t.ref) + ' 出世。带走后，这件唯一机缘改记在你名下，原主那条线随之改写。' };
}

function stepCult(d) {
  const era = ERA_BY[d.eraId], lad = ladderOf(d.eraId), sh = shieldOf(d), doms = domainsOf(d.eraId);
  const row = lad.find((r) => r[0] === d.cult.realm);
  const held = canonHeld(d).filter((id) => d.cult.items.indexOf(id) < 0);
  const presets = scripturesOf(d.eraId), arts = artsOf(d.eraId);
  const presetNames = presets.map((s) => s[0]), artNames = arts.map((a) => a.name);
  const adder = (arr, ph, max, msg) => {
    const inp = h('input', { class: 'zt-op-in', type: 'text', maxlength: 30, placeholder: ph, 'aria-label': ph, autocomplete: 'off' });
    const go = () => { const v = cut(inp.value, 30); if (!v) return; if (arr.indexOf(v) >= 0) { toast('已经在列了。'); return; } if (arr.length >= max) { toast(msg); return; } arr.push(v); touch(); renderStep(false); };
    inp.addEventListener('keydown', (ev) => { if (ev.key === 'Enter') { ev.preventDefault(); go(); } });
    return h('div', { class: 'zt-op-rowf', style: { 'margin-top': '.6em' } }, h('div', { style: { flex: '1 1 14em', 'min-width': '0' } }, inp), h('button', { type: 'button', class: 'zt-op-btn is-sm', text: '手写添上', onclick: go }));
  };
  const extras = (arr, known) => arr.filter((n) => known.indexOf(n) < 0).map((n) => chip(n + ' ✕', true, () => { arr.splice(arr.indexOf(n), 1); }));
  const itemList = ITEMS.filter((t) => ui.itemEra !== 'cur' || t.era === d.eraId);
  const count = d.cult.items.length + d.cult.customs.length;
  const ci = ui.customItem;

  return h('div', null,
    sec('起始境界', era.sys,
      h('div', { class: 'zt-op-chips' }, lad.map((r) => chip(r[0], d.cult.realm === r[0], () => { d.cult.realm = r[0]; }, r[1] || null))),
      h('div', { class: 'zt-op-g3', style: { 'margin-top': '.8em' } },
        fld('当前境界', txt(d.cult, 'realm', { max: 30, ph: '可手写小境界，如：轮海·命泉圆满' }), '点上面的阶梯会覆盖这里。'),
        fld('入局方式', sel(d.cult, 'entry', ENTRY_MODES.map((m) => [m, m]), { rerender: true })),
        doms.length ? fld('场域或源术品阶', sel(d.cult, 'domain', [['', '未入门']].concat(doms.map((x) => [x, x]))), '与肉身境界分开算。') : null),
      realmRankOfDraft(d) >= 13 ? h('p', { class: 'zt-op-note is-warn', style: { 'margin-top': '.7em' }, text: '起步即 ' + draftRealm(d).tierName + '。高位格强改大势，会引来当世天道排斥，以及禁区与超脱者的注视。' }) : null,
      rosterOf(d) ? h('p', { class: 'zt-op-hint', style: { 'margin-top': '.5em' }, text: '原著人物的境界随时点而变。这里回填的是初态，请按你选的那一幕自行校准。' }) : null),
    sec('主修经文', '最多四部',
      presets.length ? h('div', { class: 'zt-op-chips' }, presets.map((s) => chip(s[0], d.cult.scriptures.indexOf(s[0]) >= 0, () => { toggleIn(d.cult.scriptures, s[0], 4, '主修经文最多带四部。'); }, s[2] || null)))
        : h('p', { class: 'zt-op-empty', text: '这一纪元没有预设经文，请手写。' }),
      h('div', { class: 'zt-op-chips', style: { 'margin-top': '.4em' } }, extras(d.cult.scriptures, presetNames)),
      adder(d.cult.scriptures, '手写一部经文或自创法', 4, '主修经文最多带四部。')),
    sec('秘术与宝术', '最多四门',
      arts.length ? h('div', { class: 'zt-op-chips' }, arts.map((a) => chip(a.name, d.cult.arts.indexOf(a.name) >= 0, () => { toggleIn(d.cult.arts, a.name, 4, '秘术与宝术最多带四门。'); }, [a.sum, formatChapCode(a.ref)].filter(Boolean).join(' · ') || null)))
        : h('p', { class: 'zt-op-empty', text: '九秘出自神话时代之后，十凶宝术属仙古与乱古。这一纪元没有预设，请手写。' }),
      h('div', { class: 'zt-op-chips', style: { 'margin-top': '.4em' } }, extras(d.cult.arts, artNames)),
      adder(d.cult.arts, '手写一门秘术或宝术', 4, '秘术与宝术最多带四门。')),
    sec('随身古器', '二十五件唯一重宝与铜棺残片，合计最多带六件',
      sh.lv > 0 ? h('p', { class: 'zt-op-note is-warn', style: { 'margin-bottom': '.7em' } }, h('span', { class: 'zt-op-shield lv' + sh.lv, text: '遮蔽天机·' + cnLevel(sh.lv) }), '　生效之物：' + sh.names.join('、') + '。超脱者的岁月注视按这个等级冲抵。')
        : h('p', { class: 'zt-op-hint', style: { 'margin-bottom': '.7em' }, text: '石罐遮蔽四重；铜棺残片与烂木箱三重；绿铜块与源天书二重。身上没有这几件，遮蔽等级就是 0。' }),
      held.length ? h('div', { class: 'zt-op-rowf', style: { 'margin-bottom': '.7em' } },
        h('span', { class: 'zt-op-dim', text: '按原著，此刻已在你名下：' + held.map((id) => ITEM_BY[id].name).join('、') }),
        h('button', { type: 'button', class: 'zt-op-btn is-sm', text: '照原著带上', onclick: commit(() => { for (const id of held) if (d.cult.items.length + d.cult.customs.length < 6) d.cult.items.push(id); }) })) : null,
      h('div', { class: 'zt-op-tabs', role: 'tablist', 'aria-label': '重宝范围' },
        tab('全部纪元', ui.itemEra !== 'cur', () => { ui.itemEra = ''; }, true), tab('只看当世', ui.itemEra === 'cur', () => { ui.itemEra = 'cur'; }, true)),
      h('div', { class: 'zt-op-lkgrid' }, itemList.map((t) => {
        const isOn = d.cult.items.indexOf(t.id) >= 0, ow = ownLine(d, t);
        return opt('zt-op-it', isOn, commit(() => { if (!isOn && count >= 6) { toast('随身古器最多带六件。'); return; } toggleIn(d.cult.items, t.id, 8, ''); }), [
          h('span', { class: 'nm' }, t.name, h('span', { class: 'zt-op-dim', text: '　' + (ERA_BY[t.era] || {}).code + ' · ' + t.excl })),
          t.shield > 0 ? h('span', { class: 'zt-op-shield lv' + t.shield, text: '遮蔽天机·' + cnLevel(t.shield) }) : h('span'),
          h('span', { class: 'ds', text: t.note }),
          h('span', { class: isOn && ow.warn ? 'ow' : 'ds', text: (isOn && ow.warn ? '归属变动：' : '') + ow.text }),
        ], 'checkbox');
      }).concat(EXTRA_ITEMS.map((x) => {
        const isOn = d.cult.items.indexOf(x.id) >= 0;
        return opt('zt-op-it', isOn, commit(() => { if (!isOn && count >= 6) { toast('随身古器最多带六件。'); return; } toggleIn(d.cult.items, x.id, 8, ''); }), [
          h('span', { class: 'nm' }, x.name, h('span', { class: 'zt-op-dim', text: '　' + x.grade })),
          h('span', { class: 'zt-op-shield lv' + x.shield, text: '遮蔽天机·' + cnLevel(x.shield) }),
          h('span', { class: 'ds', text: x.note }),
        ], 'checkbox');
      }))),
      h('div', { class: 'zt-op-g4', style: { 'margin-top': '.9em' } },
        fld('自定义器物', txt(ci, 'name', { max: 24, ph: '名称' })),
        fld('品阶', txt(ci, 'grade', { max: 20, ph: '如：凡品 / 灵宝' })),
        fld('形态', sel(ci, 'form', ITEM_FORMS.map((f) => [f, f]))),
        h('div', { class: 'zt-op-fld' }, h('span', { class: 'zt-op-lab', text: '　' }), h('button', { type: 'button', class: 'zt-op-btn', text: '添进行囊', onclick: () => {
          const nm = cut(ci.name, 24);
          if (!nm) { toast('先写器物名称。'); return; }
          if (d.cult.customs.length >= 3) { toast('自定义器物最多三件。'); return; }
          if (count >= 6) { toast('随身古器最多带六件。'); return; }
          d.cult.customs.push({ name: nm, grade: cut(ci.grade, 20), form: ci.form });
          ui.customItem = { name: '', grade: '', form: '整器' };
          touch(); renderStep(false);
        } }))),
      d.cult.customs.length ? h('div', { class: 'zt-op-chips', style: { 'margin-top': '.5em' } }, d.cult.customs.map((c, i) => chip(c.name + ' ✕', true, () => { d.cult.customs.splice(i, 1); }, [c.grade, c.form].filter(Boolean).join(' · ')))) : null,
      h('p', { class: 'zt-op-hint', style: { 'margin-top': '.4em' }, text: '自定义器物不带遮蔽天机。遮蔽只认上面标了等级的那几件。' }),
      h('div', { class: 'zt-op-g2', style: { 'margin-top': '.8em' } },
        fld('纯净源储备（斤）', txt(d.cult, 'source', { type: 'number', maxNum: 1e12, ph: '0' })),
        fld('低阶消耗品（一句话归并）', txt(d.cult, 'sundries', { max: 120, ph: '如：百草液三瓶、粗铁刀一口' })))));
}

/* ── 第八步 · 命数与落笔 ── */
function applyBuildPreset(d, preset) {
  const pt = preset.patch;
  d.core = pt.core;
  d.subCore = pt.subCore || '';
  d.fate.mingpanTier = pt.mingpanTier;
  d.fate.calamityLevel = pt.calamityLevel;
  d.fate.socialHeat = pt.socialHeat;
  d.fate.luckTendency = pt.luckTendency;
  d.fate.intensity = pt.intensity;
  d.fate.gfs = pt.gfs.slice();
  const q = luckQuota(d), left = luckLeft(d);
  toast('已套用「' + preset.name + '」配装。' + (!q.sandbox && left < 0 ? ' 当前命盘余点为 ' + left + '，可回第六步微调词条。' : ''));
}

function stepFate(d) {
  const adult = adultOf(d), canHL = adult === '成年', iss = issuesOf(d);
  const hlDesc = canHL ? '打开后，只有对方也是成年人时才开放亲密互动；其余一律挂起。'
    : (adult === '未成年' ? '主角骨龄未成年，红鸾锁定关闭。' : '主角骨龄未知，红鸾锁定关闭。回第四步填上骨龄再来。');
  const dialBlock = (title, items, cur, onPick) => h('div', { class: 'zt-gf-dial' },
    h('h4', { text: title }),
    h('div', { class: 'zt-op-chips', role: 'radiogroup', 'aria-label': title }, items.map((it) =>
      chip(it.name, cur === it.name, () => onPick(it.name)))),
    h('p', { class: 'zt-op-hint', text: (items.find((x) => x.name === cur) || items[0]).desc }));

  const shownGfs = ui.gfLineage === '全部' ? GFS : GFS.filter((g) => g.lineage === ui.gfLineage);
  const hasCustomGf = d.fate.gfs.includes('无字天书·自定义金手指铸造台');
  const cg = d.fate.customGf;

  return h('div', null,
    sec('流派一键配装', '快速校准主副核心、天道法则与金手指组合，套用后仍可逐项微调',
      h('div', { class: 'zt-gf-presets' }, BUILD_PRESETS.map((p) =>
        h('button', { type: 'button', class: 'zt-gf-preset', onclick: commit(() => applyBuildPreset(d, p)) },
          h('b', { text: p.name }),
          h('small', { text: p.tag }),
          h('span', { text: p.desc }))))),
    sec('天道四法则', '写入 stat_data.命数 并影响局内命盘上限与大世推演节奏',
      h('div', { class: 'zt-gf-dials' },
        dialBlock('命盘配点档位', MINGPAN_TIERS, d.fate.mingpanTier, (v) => { d.fate.mingpanTier = v; }),
        dialBlock('大世劫难烈度', CALAMITY_LEVELS, d.fate.calamityLevel, (v) => { d.fate.calamityLevel = v; }),
        dialBlock('群像交互热度', SOCIAL_HEATS, d.fate.socialHeat, (v) => { d.fate.socialHeat = v; }),
        dialBlock('天命气运倾向', LUCK_TENDENCIES, d.fate.luckTendency, (v) => { d.fate.luckTendency = v; }))),
    sec('因果推演烈度', '',
      h('div', { class: 'zt-op-g3', role: 'radiogroup', 'aria-label': '因果推演烈度' }, INTENSITY.map((x) =>
        opt('zt-op-card zt-coffin-box', d.fate.intensity === x.name, commit(() => { d.fate.intensity = x.name; }), [h('div', { class: 'zt-op-card-t', text: x.name }), h('p', { text: x.sum })])))),
    sec('诸天法脉金手指陈列柜', '已启用 ' + d.fate.gfs.length + ' 款；未勾选的金手指在变量与世界书中保持零字段关闭',
      h('div', { class: 'zt-op-tabs', role: 'tablist', 'aria-label': '金手指法脉' }, GF_LINEAGES.map((ln) =>
        tab(ln === '自定义' ? '无字天书 (#23)' : ln, ui.gfLineage === ln, () => { ui.gfLineage = ln; }, true))),
      h('div', { class: 'zt-gf-cabinet' }, shownGfs.map((g) => {
        const isOn = d.fate.gfs.indexOf(g.name) >= 0;
        return opt('zt-op-card zt-coffin-box zt-gf-card', isOn, commit(() => { toggleIn(d.fate.gfs, g.name, 23, ''); }), [
          h('div', { class: 'zt-gf-art' }, h('img', { src: g.art, alt: g.name, decoding: 'async' })),
          h('div', { class: 'zt-gf-info' },
            h('span', { class: 'ln', text: g.lineage + (g.id === 'gf-custom' ? ' · #23' : '') }),
            h('div', { class: 'zt-op-card-t', text: g.name }),
            h('p', { text: g.sum })),
        ], 'checkbox');
      })),
      hasCustomGf ? h('div', { class: 'zt-gf-forge' },
        h('h4', { class: 'zt-op-lab', style: { 'font-weight': '800', color: 'var(--zto-sub-hi)' }, text: '无字天书 · 自定义金手指铸造台（直接写入开局 stat_data.金手指）' }),
        h('div', { class: 'zt-op-g3' },
          fld('自定名称', txt(cg, 'name', { max: 40, ph: '如：玄黄炼妖壶' })),
          fld('消耗规则', txt(cg, 'cost', { max: 80, ph: '如：消耗五十斤纯净源' })),
          fld('回报类型', sel(cg, 'returnType', [['实物待入账', '实物待入账'], ['能力待兑现', '能力待兑现'], ['跨世传音分身', '跨世传音分身']]))),
        fld('核心机制', txt(cg, 'mech', { area: true, rows: 2, max: 160, ph: '描述发动条件、效果边界与对应三通道结算去向' }))) : null),
    sec('开关', '',
      h('div', { class: 'zt-op-stack' },
        sw(d.fate.geo, '地理参考喂 AI', '打开时，当前所在地的世界书条目常驻发给模型；离开后改回按关键词触发。', commit(() => { d.fate.geo = !d.fate.geo; })),
        sw(canHL && d.fate.hongluan, '红鸾道侣', hlDesc, commit(() => { d.fate.hongluan = !d.fate.hongluan; }), !canHL),
        h('p', { class: 'zt-op-note', text: '成年门控：骨龄成年只有「成年、未成年、未知」三态。红鸾开关打开，且双方都是成年，才开放亲密互动。小囡囡、石村奶娃、小道士、映晓晓这类幼态一律锁为未成年。' }))),
    sec('落笔前体检', iss.length ? '点条目可以跳回对应步骤' : '',
      iss.length ? h('div', { class: 'zt-op-issues' }, iss.map((x) =>
        h('button', { type: 'button', class: 'zt-op-issue' + (x.hard ? ' is-hard' : ''), onclick: () => goStep(x.step) },
          h('b', { text: (x.hard ? '须补 · ' : '提醒 · ') + STEPS[x.step].t }), h('span', { text: x.msg }))))
        : h('p', { class: 'zt-op-dim', text: '八步都已填妥。' })),
    h('div', { class: 'zt-op-sealrow' },
      h('p', { text: '落笔后依次发生四件事：提交前的变量先存一份快照；首楼变量写入并钤印；剧情窗口按所选纪元与章号开世界书；入世文牒填进输入框并直接发出，开启首轮推演。' }),
      h('button', { type: 'button', class: 'zt-op-btn is-pri is-seal', text: '落笔入世', disabled: state.busy, onclick: doSeal })));
}

const STEP_FNS = [stepEra, stepTime, stepCore, stepRole, stepBlood, stepLuck, stepCult, stepFate];

/* ── 右侧常驻：苦海道炉预览与三轴青铜方印 ── */
function previewBody(v) {
  const ratio = v.life > 0 && v.age > 0 ? clamp(v.age / v.life, 0, 1) : null;
  const kv = (rows) => h('dl', { class: 'zt-op-kv', style: { 'margin-top': '0' } }, rows.filter((r) => r[1]).map((r) => [h('dt', { text: r[0] }), h('dd', { text: r[1] })]));
  return [
    h('div', { class: 'zt-op-as-who' },
      avatarNode({ key: v.avatarKey, fb: v.pid, name: v.name || '无名', variant: v.variant, gender: v.gender, age: v.age, realm: v.realm, isPlayer: true, size: 60 }),
      h('div', { style: { 'min-width': '0' } }, h('div', { class: 'n', text: v.name || '尚未起名' }), h('div', { class: 'm', text: [v.mode, v.adult === '未知' ? '骨龄未知' : v.adult].filter(Boolean).join(' · ') }))),
    h('div', { class: 'zt-op-as-eye' },
      seaEye({ a: v.sea.a, b: v.sea.b, gender: v.gender, level: 0.72, ratio: ratio, size: 148 }),
      h('span', { class: 'c', text: '苦海 · ' + v.sea.label + (ratio == null ? '' : '　骨龄 ' + v.age + ' / 寿元 ' + v.life) })),
    h('div', { class: 'zt-op-seals' }, sealBox(v.race, '种族'), sealBox(v.blood, '血脉'), sealBox(v.phys, '体质')),
    h('div', null, h('div', { class: 'zt-op-as-h', text: '纪元切口' }), kv([['纪元', v.era], ['入场', v.act], ['章号', v.chapter], ['落脚', v.place], ['主核', v.core], ['副核', v.subCore], ['母题', v.customCore], ['烈度', v.intensity], ['配点', v.mingpanTier]])),
    h('div', null, h('div', { class: 'zt-op-as-h', text: '修行' }), kv([['境界', v.realm], ['通行法', v.sys], ['经文', v.scriptures], ['秘术', v.arts]])),
    h('div', null, h('div', { class: 'zt-op-as-h', text: '命盘词条' + (v.luckLeft == null ? '' : '　余点 ' + (v.luckLeft === Infinity ? '∞' : v.luckLeft)) }),
      v.luck.length ? h('div', { class: 'zt-op-tags' }, v.luck.map((l) => h('span', { class: 'zt-op-tag', style: { '--lk': TIER_HUE[l[0]] || null }, text: l[0] + ' · ' + l[1] })))
        : h('p', { class: 'zt-op-empty', text: '命盘空着。' })),
    h('div', null, h('div', { class: 'zt-op-as-h', text: '随身古器' }),
      v.items.length ? h('div', { class: 'zt-op-tags' }, v.items.map((t) => h('span', { class: 'zt-op-tag', text: t[0] + (t[1] > 0 ? '　遮天' + cnLevel(t[1]) : '') })))
        : h('p', { class: 'zt-op-empty', text: '两手空空。' }),
      v.shield > 0 ? h('p', { style: { 'margin-top': '.4em' } }, h('span', { class: 'zt-op-shield lv' + v.shield, text: '遮蔽天机·' + cnLevel(v.shield) })) : null),
  ];
}

function draftView(d) {
  const era = ERA_BY[d.eraId], act = ACTS[d.time.actIdx], node = d.time.locIdx >= 0 ? ATLAS[d.time.locIdx] : null;
  const bag = buildBag(d);
  return {
    avatarKey: playerId(d), pid: playerId(d), name: cut(d.role.name, 24), variant: d.role.variant, gender: d.role.gender, mode: d.role.mode, adult: adultOf(d),
    age: num(d.role.age, 0), life: lifeOf(d), sea: d.sea, race: d.race.名称, blood: d.blood.主血脉名称, phys: d.phys.名称,
    era: era.name, act: d.time.mode === 'free' ? '自由切口（参照' + cleanActTitle(act.title) + '）' : cleanActTitle(act.title), chapter: codeLabel(d.time.chapter),
    place: [node ? node.name : '', cut(d.time.locText, 40)].filter(Boolean).join(' · '), core: d.core, subCore: d.subCore && d.subCore !== d.core ? d.subCore : '', customCore: cut(d.customCore?.名称, 40),
    intensity: d.fate.intensity, mingpanTier: d.fate.mingpanTier || '争渡18',
    realm: d.cult.realm + (d.cult.domain ? ' · ' + d.cult.domain : ''), sys: era.sys, scriptures: d.cult.scriptures.join('、'), arts: d.cult.arts.join('、'),
    luck: allPickedTraits(d).map((l) => [l.tier, l.name + (l.custom ? '·自拟' : '')]), luckLeft: luckLeft(d),
    items: Object.keys(bag).map((k) => [k, bag[k].遮蔽天机等级]), shield: shieldOf(d).lv,
  };
}

function renderAside() {
  const as = q('.zt-op-aside');
  if (!as || state.panel !== 'wizard' || !state.draft) return;
  const v = draftView(state.draft);
  as.textContent = '';
  as.appendChild(h('button', { type: 'button', class: 'zt-op-as-bar', 'aria-expanded': String(ui.asideOpen), 'aria-label': '道籍预览，点击' + (ui.asideOpen ? '收起' : '展开'), onclick: () => {
    ui.asideOpen = !ui.asideOpen;
    as.classList.toggle('is-open', ui.asideOpen);
    renderAside();
    const bar = q('.zt-op-as-bar');
    try { if (bar) bar.focus(); } catch (_) {}
  } },
    seaEye({ a: v.sea.a, b: v.sea.b, gender: v.gender, level: 0.72, ratio: null, size: 40 }),
    h('span', { style: { 'min-width': '0' } }, h('span', { class: 'n', text: v.name || '尚未起名' }), h('span', { class: 'm', text: [v.race, v.blood, v.phys].filter(Boolean).join('／') })),
    h('span', { class: 'zt-op-dim', text: ui.asideOpen ? '收起' : '预览' })));
  as.appendChild(h('div', { class: 'zt-op-as-body' }, previewBody(v)));
}

/* ════════════════════════ 14. 0 楼：九龙拉棺封面与青铜道籍拓片 ════════════════════════ */

function readSealed() {
  const sd0 = TH.stat(0);
  if (sd0 && isObj(sd0.命数) && sd0.命数.首楼已钤印 === true) return sd0;
  const last = TH.lastId();
  const sdLast = last > 0 ? TH.stat(last) : null;
  return sdLast && isObj(sdLast.命数) && sdLast.命数.首楼已钤印 === true ? sdLast : null;
}

function currentStat() {
  const sd = TH.stat(TH.lastId()) || TH.stat(0);
  return sd && isObj(sd.命数) && sd.命数.首楼已钤印 === true ? sd : null;
}

function runChecks() {
  const api = TH.hasApi(), wb = TH.worldbook(), win = W.ZTStoryWindow;
  return [
    wb ? ['ok', '世界书', '已绑定：' + cut(wb, 40), '已连接'] : api ? ['bad', '世界书', '角色卡没有绑定主世界书。', '未绑定'] : ['warn', '世界书', '没检测到酒馆助手接口，无从查起。', '查不到'],
    TH.mvu() ? ['ok', 'MVU', '变量框架已加载。', '就绪'] : ['warn', 'MVU', '变量框架还没加载。落笔仍会写进楼层变量，但没有把关与派生计算。', '未就绪'],
    win && typeof win.sync === 'function' ? ['ok', '剧情窗口', 'W.ZTStoryWindow 已注册。', '就绪'] : ['warn', '剧情窗口', 'W.ZTStoryWindow 未挂载。落笔后世界书不会自动开关。', '未挂载'],
    W.ZTAvatars && typeof W.ZTAvatars.pick === 'function' ? ['ok', '头像库', 'W.ZTAvatars 已注册。', '就绪'] : ['warn', '头像库', 'W.ZTAvatars 未挂载。暂用姓氏方印与简易裁剪框。', '未挂载'],
    ARCH.broken ? ['bad', '道果库', '浏览器存不进 IndexedDB。草稿与存档只在内存里，刷新即失。', '不可用'] : ['ok', '道果库', 'IndexedDB 可用。', '可用'],
    D.querySelector('#send_textarea') && D.querySelector('#send_but') ? ['ok', '输入框', '已找到酒馆输入框与发送键，落笔后可直接发信。', '已找到'] : D.querySelector('#send_textarea') ? ['warn', '输入框', '已找到输入框但未找到发送键，落笔后需手动点发送。', '需手发'] : ['warn', '输入框', '没找到 #send_textarea。文牒会留在拓片下方供复制。', '没找到'],
    W.ZTExt ? ['ok', '变量底座', 'W.ZTExt 已注册。', '就绪'] : ['warn', '变量底座', '遮天宇宙ZOD 还没注册，通行票暂时无人查验。', '未注册'],
    api ? ['ok', '酒馆助手', '变量接口可用。', '可用'] : ['warn', '酒馆助手', '未检测到酒馆助手变量接口，暂时无法落笔。', '未就绪'],
  ];
}

let checkSig = '';
function checksStrip() {
  const list = runChecks().slice(0, 5);
  checkSig = list.map((c) => c[0] + c[3]).join('|');
  return h('div', { class: 'zt-op-checks', role: 'status', 'aria-label': '加载状态自检' }, list.map((c) =>
    h('span', { class: 'zt-op-ck ' + c[0], title: c[2] }, h('i', { 'aria-hidden': 'true' }), c[1] + ' ', h('em', { text: c[3] }))));
}

function refreshChecks() {
  const host = state.host;
  if (!host || !host.isConnected) return;
  const old = host.querySelector('.zt-op-checks');
  if (!old) return;
  const sig = runChecks().slice(0, 5).map((c) => c[0] + c[3]).join('|');
  if (sig === checkSig) return;
  old.replaceWith(checksStrip());
}

function setMenuIdx(i, focus) {
  state.menuIdx = i;
  if (!state.host) return;
  state.host.querySelectorAll('.zt-op-mi').forEach((el, k) => {
    el.classList.toggle('is-cur', k === i);
    el.setAttribute('tabindex', k === i ? '0' : '-1');
    if (focus && k === i) { try { el.focus(); } catch (_) {} }
  });
}

async function runMenu(k) {
  if (state.busy) return;
  if (k === 'new') {
    if (state.hasDraft && !(await confirmBox('另起一卷', '祭坛上还留着一份没落笔的草稿。另起一卷会把它盖掉。\n想接着写，请选「续刻道籍」。', '另起新卷', true))) return;
    state.draft = defaultDraft();
    state.step = 0;
    for (const key in visited) delete visited[key];
    openPanel('wizard');
    touch();
  } else if (k === 'resume') {
    let rec = null;
    try { rec = await ARCH.get(DRAFT_KEY); } catch (e) { warn(e); }
    if (!rec || !isObj(rec.draft)) { state.hasDraft = false; renderHost(); toast('没有找到未落笔的草稿。'); return; }
    state.draft = normalizeDraft(rec.draft);
    state.step = clamp(Math.floor(num(rec.step, 0)), 0, STEPS.length - 1);
    for (let i = 0; i <= state.step; i++) visited[i] = true;
    openPanel('wizard');
    const t = new Date(num(rec.at, Date.now()));
    setSaved('续自 ' + (t.getMonth() + 1) + ' 月 ' + t.getDate() + ' 日的草稿');
  } else if (k === 'arch') {
    state.archMode = 'browse';
    openPanel('arch');
  } else if (k === 'tools') openPanel('tools');
}

function coverImageAt(width) {
  return width > 0 && width < 500 ? __ztArt("procession-mobile") : __ztArt("procession-wide");
}

function buildCover() {
  const list = state.hasDraft ? [MENU[1], MENU[0], ...MENU.slice(2)] : MENU;
  const menu = h('div', { class: 'zt-altar-menu', role: 'toolbar', 'aria-label': '开局菜单，方向键选择' });
  const heading = h('div', { class: 'zt-altar-primary-row' });
  const links = h('div', { class: 'zt-altar-secondary-row' });
  menu.append(heading, links);
  list.forEach((m, i) => {
    const off = m.k === 'resume' && !state.hasDraft;
    const label = m.k === 'tools' ? '换肤与自检' : m.t;
    const b = h('button', {
      type: 'button', 'data-zt-action': m.k,
      class: 'zt-op-mi zt-altar-action' + (i === 0 ? ' zt-altar-seal' : '') + (i === state.menuIdx ? ' is-cur' : '') + (off ? ' is-off' : ''),
      tabindex: i === state.menuIdx ? 0 : -1, title: off ? '眼下没有未落笔的草稿' : m.s,
      'aria-label': off ? label + '，眼下没有未落笔的草稿' : label,
      onclick: () => { state.menuIdx = i; runMenu(m.k).catch(warn); },
    }, h('span', { text: label }), i === 0 ? h('span', { class: 'zt-altar-arrow', 'aria-hidden': 'true' }) : null);
    b.addEventListener('focus', () => { if (state.menuIdx !== i) setMenuIdx(i, false); });
    b.addEventListener('mouseenter', () => { if (state.menuIdx !== i) setMenuIdx(i, false); });
    (i === 0 ? heading : links).appendChild(b);
  });
  menu.addEventListener('keydown', (ev) => {
    if (!ev.target.closest?.('[data-zt-action]')) return;
    const n = MENU.length;
    let i = state.menuIdx;
    if (ev.key === 'ArrowDown' || ev.key === 'ArrowRight') i = (i + 1) % n;
    else if (ev.key === 'ArrowUp' || ev.key === 'ArrowLeft') i = (i + n - 1) % n;
    else if (ev.key === 'Home') i = 0;
    else if (ev.key === 'End') i = n - 1;
    else return;
    ev.preventDefault();
    ev.stopPropagation(); // 不让酒馆把方向键当成翻页
    setMenuIdx(i, true);
  });
  if (LOCAL_ART_EDITION) menu.appendChild(localArtUI.controls('opening'));
  menu.appendChild(h('details', { class: 'zt-altar-checks' }, h('summary', { text: '加载状态' }), checksStrip()));
  return h('section', { class: 'zt-op-cover zt-altar-cover', 'aria-label': '遮天宇宙开场' },
    h('div', { class: 'zt-altar-scene' },
      h('img', { class: 'zt-altar-art', src: coverImageAt(state.host ? state.host.clientWidth : 0), alt: '九具黑龙遗骸横渡星空，铁索牵着青铜古棺。', fetchpriority: 'high', draggable: 'false' }),
      h('h2', { class: 'zt-altar-title', text: '遮天宇宙' })),
    menu);
}

function sealedView(sd) {
  const t = isObj(sd.时空) ? sd.时空 : {}, p = isObj(sd.主角) ? sd.主角 : {}, f = isObj(sd.命数) ? sd.命数 : {}, c = isObj(sd.因果) ? sd.因果 : {};
  const cu = isObj(p.修行) ? p.修行 : {};
  const traits = isObj(p.气运) && isObj(p.气运.词条) ? p.气运.词条 : {};
  const bag = isObj(p.行囊重宝) ? p.行囊重宝 : {};
  const seaText = String(p.苦海或神环色泽 || '');
  const sea = /(#[0-9a-fA-F]{6})／(#[0-9a-fA-F]{6})/.exec(seaText);
  const arr = (v) => (Array.isArray(v) ? v.filter((x) => typeof x === 'string').map((x) => cut(x, 30)) : []);
  const nm = (o) => cut(isObj(o) ? o.名称 : '', 40);
  const roleId = cut(p.接管原著角色ID, 80) || cut(p.roleId, 80);
  const portraitKey = roleId && roleId !== 'PLAYER' ? roleId : (p.扮演模式 === '原著角色' ? cut(p.姓名, 24) : 'PLAYER');
  const record = sd.人物?.永久名册?.[roleId];
  return {
    avatarKey: portraitKey, pid: roleId || portraitKey, name: cut(p.姓名, 24), variant: cut(record?.当前外显形态, 24), gender: p.性别, mode: cut(p.扮演模式, 12), adult: cut(p.骨龄成年, 6) || '未知',
    aliases: arr(p.道号或化名), age: num(p.骨龄, 0), life: num(p.寿元上限, 0),
    sea: { label: cut(seaText.replace(/（.*$/, ''), 16) || '未定', a: sea ? sea[1] : SEA_COLORS[2][1], b: sea ? sea[2] : SEA_COLORS[2][2] },
    race: nm(p.种族), blood: cut(isObj(p.血脉) ? p.血脉.主血脉名称 : '', 40), phys: nm(p.体质),
    era: cut(t.当前纪元展示名, 30) || formatErasText(t.当前纪元ID), act: cleanActTitle(t.当前幕), chapter: codeLabel(cut(t.当前章号, 12)), timeDesc: openingLabel(cut(t.纪元时间描述, 200)),
    place: [t.所在星域, t.当前大地点, t.当前小地点].map((x) => cut(x, 40)).filter(Boolean).join(' · '), weather: cut(t.时辰与天象, 60),
    core: cut(f.叙事核心, 12), subCore: cut(f.副叙事核心, 12), customCore: cut(isObj(f.自定义母题) ? f.自定义母题.名称 : f.自定义母题, 40),
    laws: [f.命盘配点档位, f.大世劫难烈度, f.群像交互热度, f.天命气运倾向].filter(Boolean).join(' · '),
    intensity: cut(c.推演烈度, 12), gfs: arr(f.已启用金手指), hongluan: f.红鸾道侣 === true, geo: f.地理参考喂AI !== false,
    realm: cut(cu.当前境界, 30) + (cu.场域或源术品阶 ? ' · ' + cut(cu.场域或源术品阶, 16) : ''), sys: cut(cu.主修体系, 30), entry: cut(cu.跨纪元入局方式, 12),
    scriptures: arr(p.主修经文).join('、'), arts: arr(p.掌握秘术与宝术).join('、'),
    luck: Object.keys(traits).slice(0, 16).map((k) => [cut(isObj(traits[k]) ? traits[k].品阶 : '', 2), cut(k, 24)]), luckLeft: null,
    items: Object.keys(bag).slice(0, 12).map((k) => [cut(k, 30), num(isObj(bag[k]) ? bag[k].遮蔽天机等级 : 0, 0)]),
    shield: num(isObj(c.禁忌注视) ? c.禁忌注视.最高遮蔽等级 : 0, 0), source: num(p.纯净源折算储备斤数, 0),
  };
}

function buildRubbing(sd) {
  const v = sealedView(sd);
  const ratio = v.life > 0 && v.age > 0 ? clamp(v.age / v.life, 0, 1) : null;
  const block = (title, ...kids) => h('div', { class: 'zt-op-rub-sec' }, h('h4', { text: title }), kids);
  const line = (label, value) => (value ? h('p', null, h('span', { class: 'zt-op-dim', text: label + '　' }), value) : null);
  const edict = state.lastEdict ? h('textarea', { class: 'zt-op-in zt-op-edict', readOnly: true, 'aria-label': '入世文牒，可复制' }) : null;
  if (edict) edict.value = state.lastEdict;
  return h('div', { class: 'zt-op-rub' },
    h('div', { class: 'zt-op-rub-hd' }, h('b', { text: '青铜道籍拓片' }), h('span', { text: '首楼已钤印 · 只读' })),
    h('div', { class: 'zt-rift-band' }),
    h('div', { class: 'zt-op-rub-bd' },
      h('div', { class: 'zt-op-rub-l' },
        avatarNode({ key: v.avatarKey, fb: v.pid, name: v.name || '无名', variant: v.variant, gender: v.gender, age: v.age, realm: v.realm, isPlayer: true, size: 104 }),
        h('div', null, h('div', { class: 'n', text: v.name || '无名' }),
          h('div', { class: 'a', text: [v.aliases.slice(0, 4).join('、'), v.mode, v.adult === '未知' ? '骨龄未知' : v.adult].filter(Boolean).join(' · ') })),
        h('div', { class: 'zt-op-seals' }, sealBox(v.race, '种族', 54), sealBox(v.blood, '血脉', 54), sealBox(v.phys, '体质', 54)),
        h('div', { class: 'zt-op-as-eye' }, seaEye({ a: v.sea.a, b: v.sea.b, gender: v.gender, level: 0.72, ratio: ratio, size: 118 }), h('span', { class: 'c', text: '苦海 · ' + v.sea.label }))),
      h('div', { class: 'zt-op-rub-r' },
        block('纪元切口', line('纪元', v.era), line('入场', v.act), line('章号', v.chapter), line('落脚', v.place), line('天象', v.weather), line('切口', v.timeDesc)),
        block('修行', line('境界', v.realm), line('通行法', [v.sys, v.entry].filter(Boolean).join(' · ')), line('经文', v.scriptures), line('秘术', v.arts)),
        block('命盘词条', v.luck.length ? h('div', { class: 'zt-op-tags' }, v.luck.map((l) => h('span', { class: 'zt-op-tag', style: { '--lk': TIER_HUE[l[0]] || null }, text: (l[0] ? l[0] + ' · ' : '') + l[1] }))) : h('p', { class: 'zt-op-empty', text: '命盘空着。' })),
        block('随身古器',
          v.items.length ? h('div', { class: 'zt-op-tags' }, v.items.map((t) => h('span', { class: 'zt-op-tag', text: t[0] + (t[1] > 0 ? '　遮天' + cnLevel(t[1]) : '') }))) : h('p', { class: 'zt-op-empty', text: '两手空空。' }),
          v.shield > 0 ? h('p', { style: { 'margin-top': '.4em' } }, h('span', { class: 'zt-op-shield lv' + clamp(v.shield, 1, 4), text: '遮蔽天机·' + cnLevel(v.shield) })) : null,
          v.source > 0 ? line('纯净源', v.source + ' 斤') : null),
        block('命数', line('主叙事核心', v.core), line('副叙事核心', v.subCore), line('自定义母题', v.customCore), line('天道四法则', v.laws), line('因果烈度', v.intensity), line('金手指', v.gfs.join('、') || '未启用'), line('红鸾道侣', v.hongluan ? '已开' : '关闭'), line('地理参考', v.geo ? '喂给模型' : '不喂')),
        edict ? block('入世文牒（没能填进输入框，请手动复制）', edict) : null)),
    h('div', { class: 'zt-op-rub-ft' },
      h('button', { type: 'button', class: 'zt-op-btn is-sm', text: '圣物换肤与自检', onclick: () => openPanel('tools') }),
      h('button', { type: 'button', class: 'zt-op-btn is-sm', text: '重填入世文牒', onclick: refillEdict }),
      h('button', { type: 'button', class: 'zt-op-btn', text: '存入岁月道果', onclick: () => { state.archMode = 'save'; openPanel('arch'); } }),
      h('button', { type: 'button', class: 'zt-op-btn is-danger', text: '逆溯重开', title: '无损还原提交前快照，重新建档', onclick: doRewind })));
}

function renderHost() {
  const host = state.host;
  if (!host || !host.isConnected) return;
  state.sealed = readSealed();
  applyTheme();
  const hadFocus = host.contains(D.activeElement);
  host.classList.toggle('zt-cover-host', !state.sealed);
  host.textContent = '';
  host.appendChild(state.sealed ? buildRubbing(state.sealed) : buildCover());
  if (hadFocus && !state.sealed) setMenuIdx(state.menuIdx, true);
}

/* ════════════════════════ 15. 落笔入世、逆溯重开 ════════════════════════ */

function assertChat(expectedChatId) {
  if (!expectedChatId || TH.chatId() !== expectedChatId) throw new Error('当前聊天已切换，操作已中止。请回到原聊天核对楼层。');
}
let ticketTimer = null;
/** 契约 §4.3：20 秒一次性通行票。把关器没消费的话，到期自己摘掉 */
function hangTicket(expectedChatId) {
  assertChat(expectedChatId);
  const tk = { kind: 'opening_seal', at: Date.now(), chatId:expectedChatId };
  W.__ZT_PASS_TICKET__ = tk;
  unlater(ticketTimer);
  ticketTimer = later(() => {
    if (W.__ZT_PASS_TICKET__ === tk) { try { delete W.__ZT_PASS_TICKET__; } catch (_) { W.__ZT_PASS_TICKET__ = undefined; } }
  }, TICKET_TTL);
}
function setSealedGuard(expectedChatId, sd) {
  const c = TH.ctx();
  const swipeId = c && Array.isArray(c.chat) && c.chat[0] && Number.isFinite(c.chat[0].swipe_id) ? c.chat[0].swipe_id : 0;
  W.__ZT_SEALED_GUARD__ = { chatId: expectedChatId, swipeId, maxMessageId: Math.max(2, TH.lastId() + 2), statData: clone(sd), at: Date.now() };
}
function clearSealedGuard(expectedChatId) {
  const g = W.__ZT_SEALED_GUARD__;
  if (g && (!expectedChatId || g.chatId === expectedChatId)) {
    try { delete W.__ZT_SEALED_GUARD__; } catch (_) { W.__ZT_SEALED_GUARD__ = undefined; }
  }
}

async function syncWindow(sd, expectedChatId) {
  assertChat(expectedChatId);
  const win = W.ZTStoryWindow;
  if (!win || typeof win.sync !== 'function') return ' 剧情窗口脚本未挂载，世界书开关没有同步。';
  try {
    const r = await win.sync({ force: true, statData: sd || null });
    assertChat(expectedChatId);
    const n = r && Array.isArray(r.collisions) ? r.collisions.length : 0;
    return n ? ' 开章碰撞提示 ' + n + ' 条，已写进脚本提醒。' : '';
  } catch (e) { assertChat(expectedChatId); return ' 剧情窗口同步出错：' + errMsg(e); }
}

async function doSeal() {
  if (state.busy || !state.draft) return;
  const expectedChatId = TH.chatId();
  const d = state.draft;
  const hard = issuesOf(d).filter((x) => x.hard);
  if (hard.length) {
    toast('还差 ' + hard.length + ' 处没填妥：' + hard[0].msg);
    if (state.step !== hard[0].step) goStep(hard[0].step);
    return;
  }
  const last = TH.lastId();
  const curTa = D.querySelector('#send_textarea');
  const preText = curTa && typeof curTa.value === 'string' ? curTa.value.trim() : '';
  const overwriteNote = preText && preText.indexOf('【五色祭坛入世文牒】') !== 0
    ? '\n注意：输入框里现有的未发文字将被入世文牒替换并直接发出。'
    : '';
  state.busy = true;
  try {
    const ok = await confirmBox('落笔入世',
      '落笔后首楼变量即行钤印，0 楼收为只读拓片，并直接发出入世文牒开启首轮推演。\n提交前的变量会另存一份，日后可用「逆溯重开」原样还原。' + overwriteNote +
      (last > 0 ? '\n当前聊天已有 ' + (last + 1) + ' 层楼，最新一层的变量也会一并改写。' : ''), '落笔');
    assertChat(expectedChatId);
    if (!ok) return;
    const r = await sealCore(d, state.step, expectedChatId, { autoSend: false });
    assertChat(expectedChatId);
    state.lastEdict = r.filled ? '' : r.edict;
    unlater(saveTimer);
    try { await ARCH.del(DRAFT_KEY); } catch (_) {}
    assertChat(expectedChatId);
    state.hasDraft = false;
    state.draft = null; // 草稿已随快照归档，关面板时不再回存
    state.sealed = r.sd;
    closePanel();
    const sendRes = r.filled ? triggerTavernSend() : { sent: false, reason: '' };
    r.sent = sendRes.sent;
    toast((!r.filled
      ? '已钤印。没找到酒馆输入框，文牒留在拓片下方，请手动复制。'
      : r.sent
        ? '已钤印并直接发出入世文牒，正在开启首轮推演。'
        : ('已钤印。' + (sendRes.reason || '入世文牒已填入输入框，请手动点发送。'))) + r.note);
  } catch (e) {
    warn(e);
    toast('落笔失败：' + errMsg(e));
  } finally { state.busy = false; }
}

/** 落笔五步的内核，不带确认框与界面收尾。返回 { sd, edict, filled, note } */
async function sealCore(d, step, expectedChatId = TH.chatId(), opts = {}) {
  assertChat(expectedChatId);
  const sd = buildStatData(d);
  const edict = buildEdict(d);
  // ① 提交前原变量快照
  const key = backupKey(expectedChatId);
  const existing = await ARCH.get(key);
  assertChat(expectedChatId);
  // 写第一层后被打断时，重试要保留最初两层的快照。
  if (!existing || !readSealed()) {
    await ARCH.put(key, { v: 2, at: Date.now(), chatId:expectedChatId, floors: TH.snapshot(), draft: clone(d), step: step || 0, edict, from: 'seal' });
    assertChat(expectedChatId);
  }
  // ② 一次性通行票 + 并发初始化护栏
  setSealedGuard(expectedChatId, sd);
  hangTicket(expectedChatId);
  // ③ 写首楼 stat_data，并回读核验
  const how = await TH.writeStat(sd,expectedChatId);
  assertChat(expectedChatId);
  const back = TH.stat(0);
  if (!back || !isObj(back.命数) || back.命数.首楼已钤印 !== true) throw new Error('写入后回读不到钤印标记（写入通道：' + how + '）');
  // ④ 同步剧情窗口
  const note = await syncWindow(sd,expectedChatId);
  assertChat(expectedChatId);
  // ⑤ 文牒填入输入框，默认直接触发发送（doSeal 会先关面板再自行调用 triggerTavernSend）
  const filled = fillTavernInput(edict);
  const sendRes = (filled && (!opts || opts.autoSend !== false)) ? triggerTavernSend() : { sent: false, reason: '' };
  return { sd: sd, edict: edict, filled: filled, sent: sendRes.sent, sendReason: sendRes.reason, note: note };
}

async function refillEdict() {
  const expectedChatId = TH.chatId();
  let text = state.lastEdict;
  if (!text) {
    try { const b = await ARCH.get(backupKey(expectedChatId)); assertChat(expectedChatId); if (b && typeof b.edict === 'string') text = b.edict.slice(0, 4000); } catch (e) { toast(errMsg(e)); return; }
  }
  if (!text) { toast('没有留存的入世文牒。读档或换过设备后，文牒不随存档走。'); return; }
  if (fillTavernInput(text)) toast('文牒已填进输入框，过目后请手动点发送。');
  else { state.lastEdict = text; renderHost(); toast('没找到酒馆输入框，文牒放在拓片下方了。'); }
}

async function doRewind() {
  if (state.busy) return;
  const expectedChatId = TH.chatId();
  state.busy = true;
  try {
    const b = await ARCH.get(backupKey(expectedChatId));
    assertChat(expectedChatId);
    if (!b || !isObj(b.floors)) { toast('没找到这个聊天落笔前的快照，没法无损还原。可以开一个新聊天重新建档。'); return; }
    const last = TH.lastId();
    const ok = await confirmBox('逆溯重开',
      '把首楼变量还原成落笔之前的样子，再带着当时的草稿回到祭坛。' +
      (last > 0 ? '\n聊天里已有 ' + (last + 1) + ' 层楼。逆溯只动变量，不删楼层；想彻底重来，开新聊天更干净。' : ''), '逆溯', true);
    assertChat(expectedChatId);
    if (!ok) return;
    const note = await rewindCore(b,expectedChatId);
    assertChat(expectedChatId);
    state.sealed = null;
    state.lastEdict = '';
    state.draft = normalizeDraft(b.draft);
    state.step = clamp(Math.floor(num(b.step, 0)), 0, STEPS.length - 1);
    for (let i = 0; i < STEPS.length; i++) visited[i] = true;
    state.hasDraft = true;
    await saveDraftNow(expectedChatId);
    assertChat(expectedChatId);
    renderHost();
    openPanel('wizard');
    toast('已还原到落笔之前。' + note);
  } catch (e) {
    warn(e);
    toast('逆溯失败：' + errMsg(e));
  } finally { state.busy = false; }
}

function mergeWouldLeaveFields(current, snapshot) {
  if (Array.isArray(snapshot)) return Array.isArray(current) && (current.length > snapshot.length || current.some((v,i)=>mergeWouldLeaveFields(v,snapshot[i])));
  if (!isObj(snapshot) || !isObj(current)) return false;
  return Object.keys(current).some(k=>!Object.hasOwn(snapshot,k) || mergeWouldLeaveFields(current[k],snapshot[k]));
}
/** 新旧快照都按楼层完整还原，缺少最新楼的旧快照只还原首楼。 */
async function rewindCore(b, expectedChatId = TH.chatId()) {
  assertChat(expectedChatId);
  if (b.chatId != null && b.chatId !== expectedChatId) throw new Error('快照属于另一个聊天，无法还原。');
  const last = TH.lastId();
  const floors = b.floors;
  const base = floors?.floor0 ?? floors?.[0];
  if (!isObj(base)) throw new Error('快照缺少首楼变量，无法还原。');
  const oldLast = Math.max(0,...Object.keys(floors).filter(k=>/^\d+$/.test(k)).map(Number));
  const snapLatestId = Number.isFinite(floors?.latestMessageId) ? floors.latestMessageId : oldLast;
  const latest = floors.latest ?? (oldLast > 0 ? floors[oldLast] : null);
  const targetLatest = isObj(latest) ? latest : (floors?.latestMessageId === 0 ? base : null);
  const plan = [[0, base]];
  if (last > 0 && isObj(targetLatest)) {
    for (let id = 1; id <= last; id++) {
      const snap = floors?.latestMessageId === 0
        ? base
        : (isObj(floors?.[id]) ? floors[id] : (snapLatestId > 0 && id >= snapLatestId ? targetLatest : null));
      if (isObj(snap)) plan.push([id, snap]);
    }
  }
  // 合并接口无法清除快照中不存在的字段，会把钤印或其他变量留在楼层。
  if (!TH.fn('replaceVariables') && !TH.fn('updateVariablesWith') && TH.fn('insertOrAssignVariables')) {
    if (plan.some(([id, snap]) => mergeWouldLeaveFields(TH.getVars(id, true), snap))) {
      throw new Error('当前酒馆只能合并变量，无法清除快照外的字段。');
    }
  }
  clearSealedGuard(expectedChatId);
  hangTicket(expectedChatId);
  for (const [id, snap] of plan) {
    await TH.setVars(snap, id, expectedChatId);
    assertChat(expectedChatId);
  }
  const note = await syncWindow(null,expectedChatId);
  assertChat(expectedChatId);
  return note + (last > 0 && !isObj(targetLatest) ? ' 快照只记录了首楼，当前最新楼层保留原值。' : '');
}

/* ════════════════════════ 16. 岁月道果：三十槽跨聊天存档 ════════════════════════ */

const PACK_SCHEMA = 'zhetian/dao-archives/v1';
const SLOT_SCHEMA = 'zhetian/dao-archive-slot/v1';

function sanitizeStat(sd, container = sd) {
  return validArchiveStat(sd,container) ? clone(sd) : null;
}

function slotRecord(n, sd, name, src) {
  const t = sd.时空 || {}, p = sd.主角 || {};
  src = src || {};
  return {
    v: 1, schema: SLOT_SCHEMA, slot: n,
    name: cut(name, 40) || cut((p.姓名 || '无名') + ' · ' + (t.当前纪元码 || '') + ' ' + formatChapCode(t.当前章号), 40),
    savedAt: num(src.savedAt, Date.now()), chatId: cut(src.chatId != null ? src.chatId : TH.chatId(), 120), charName: cut(src.charName != null ? src.charName : TH.charName(), 40),
    floors: Math.max(0, Math.floor(num(src.floors != null ? src.floors : TH.lastId() + 1, 0))),
    meta: { era: cut(t.当前纪元展示名, 30), act: cut(t.当前幕, 70), chapter: cut(t.当前章号, 12), who: cut(p.姓名, 24), realm: cut(isObj(p.修行) ? p.修行.当前境界 : '', 30) },
    statData: sd,
  };
}

async function readSlots() {
  const out = {};
  for (const pair of await ARCH.entries()) {
    const m = /^slot:(\d+)$/.exec(String(pair[0]));
    if (m && isObj(pair[1]) && Number(m[1]) >= 1 && Number(m[1]) <= SLOT_COUNT) out[Number(m[1])] = pair[1];
  }
  return out;
}

const fmtTime = (ms) => { const t = new Date(num(ms, 0)); return t.getFullYear() + '-' + pad(t.getMonth() + 1, 2) + '-' + pad(t.getDate(), 2) + ' ' + pad(t.getHours(), 2) + ':' + pad(t.getMinutes(), 2); };

function download(name, text) {
  const url = W.URL.createObjectURL(new W.Blob([text], { type: 'application/json' }));
  const a = h('a', { href: url, download: name, style: { display: 'none' } });
  (state.overlay || D.body).appendChild(a);
  a.click();
  later(() => { a.remove(); W.URL.revokeObjectURL(url); }, 2000);
}

async function exportSlots(only) {
  try {
    const slots = await readSlots();
    const list = Object.keys(slots).map(Number).filter((n) => only == null || n === only).sort((x, y) => x - y).map((n) => slots[n]);
    if (!list.length) { toast('没有可导出的存档。'); return; }
    const d = new Date(), stamp = d.getFullYear() + pad(d.getMonth() + 1, 2) + pad(d.getDate(), 2);
    // 单槽导出用平铺记录（与状态栏导演台同一格式，两边能互相导入）；整包才用 slots 数组
    const payload = only == null
      ? { schema: PACK_SCHEMA, exportedAt: Date.now(), kind: 'pack', slots: list }
      : Object.assign({}, list[0], { schema: 'zt-dao-archive/v1' });
    download('遮天道果_' + (only == null ? '整包' : '第' + only + '槽') + '_' + stamp + '.json', JSON.stringify(payload, null, 1));
    toast('已导出 ' + list.length + ' 条存档。');
  } catch (e) { toast('导出失败：' + errMsg(e)); }
}

async function importText(text, target) {
  if (typeof text !== 'string' || text.length > 16e6) { toast('文件太大，不像是道果存档。'); return 0; }
  let j;
  try { j = JSON.parse(text); } catch (_) { toast('这不是合法的 JSON 文件。'); return 0; }
  const raw = isObj(j) && j.schema === PACK_SCHEMA && Array.isArray(j.slots) ? j.slots : (isObj(j) && isObj(j.statData) ? [j] : null);
  if (!raw) { toast('认不出这份文件。这里只收本面板导出的道果存档。'); return 0; }
  const clean = [];
  for (const r of raw.slice(0, SLOT_COUNT)) {
    const sd = sanitizeStat(isObj(r) ? r.statData : null,r);
    if (sd) clean.push({ want: Math.floor(num(r.slot, 0)), rec: slotRecord(0, sd, typeof r.name === 'string' ? r.name : '', { savedAt: r.savedAt, chatId: typeof r.chatId === 'string' ? r.chatId : '', charName: typeof r.charName === 'string' ? r.charName : '', floors: r.floors }) });
  }
  if (!clean.length) { toast('文件里没有可用的道果。'); return 0; }
  const slots = await readSlots();
  const plan = [];
  const taken = {};
  if (target != null) plan.push([target, clean[0].rec]);
  else {
    for (const c of clean) {
      let n = c.want >= 1 && c.want <= SLOT_COUNT && !taken[c.want] ? c.want : 0;
      if (!n) for (let k = 1; k <= SLOT_COUNT; k++) if (!slots[k] && !taken[k]) { n = k; break; }
      if (!n) break;
      taken[n] = true;
      plan.push([n, c.rec]);
    }
  }
  const clash = plan.filter((p) => slots[p[0]]).map((p) => p[0]);
  if (clash.length && !(await confirmBox('导入会覆盖已有存档', '第 ' + clash.join('、') + ' 槽已有存档，导入后会被盖掉。', '覆盖导入', true))) return 0;
  for (const p of plan) { p[1].slot = p[0]; await ARCH.put(slotKey(p[0]), p[1]); }
  toast('导入 ' + plan.length + ' 条' + (plan.length < clean.length ? '，另有 ' + (clean.length - plan.length) + ' 条因槽位已满没放进去。' : '。'));
  return plan.length;
}

function pickImport(target, after) {
  const inp = h('input', { type: 'file', accept: '.json,application/json', style: { display: 'none' } });
  inp.addEventListener('change', async () => {
    const f = inp.files && inp.files[0];
    inp.remove();
    if (!f) return;
    try { const n = await importText(await f.text(), target); if (n && after) after(); } catch (e) { toast('导入失败：' + errMsg(e)); }
  });
  (state.overlay || D.body).appendChild(inp);
  inp.click();
}

async function saveSlot(n, existing, after) {
  const sd = sanitizeStat(currentStat());
  if (!sd) { toast('当前聊天还没落笔，没有可存的道果。'); return; }
  if (existing && !(await confirmBox('覆盖存档', '第 ' + n + ' 槽「' + cut(existing.name, 40) + '」会被当前道果盖掉。', '覆盖', true))) return;
  try {
    await ARCH.put(slotKey(n), slotRecord(n, sd, existing ? existing.name : ''));
    toast(ARCH.broken ? '已存入第 ' + n + ' 槽，但只在内存里，刷新即失。' : '已存入第 ' + n + ' 槽。');
    if (after) after();
  } catch (e) { toast('存档失败：' + errMsg(e)); }
}

async function loadSlot(rec) {
  if (state.busy) return;
  const expectedChatId = TH.chatId();
  const sd = sanitizeStat(rec.statData,rec);
  if (!sd) { toast('这个槽位的数据不完整，读不了。'); return; }
  const last = TH.lastId();
  const ok = await confirmBox('读档入局',
    '把「' + cut(rec.name, 40) + '」的道果写进当前聊天的变量。' +
    (last > 0 ? '\n当前聊天已有 ' + (last + 1) + ' 层楼。楼层正文不变，只换变量。' : '') +
    '\n读档前的变量会留一份快照，可在拓片上逆溯。', '读档');
  if (!ok) return;
  state.busy = true;
  try {
    assertChat(expectedChatId);
    const r = await loadCore(sd,expectedChatId);
    assertChat(expectedChatId);
    state.lastEdict = r.filled ? '' : r.text;
    state.sealed = sd;
    closePanel();
    toast((r.filled ? '道果已读入。续缘文牒填进了输入框，过目后请手动点发送。' : '道果已读入。没找到酒馆输入框，文牒留在拓片下方。') + r.note);
  } catch (e) {
    warn(e);
    toast('读档失败：' + errMsg(e));
  } finally { state.busy = false; }
}

/** 读档内核。sd 须先过 sanitizeStat。返回 { text, filled, note } */
async function loadCore(sd, expectedChatId = TH.chatId()) {
  assertChat(expectedChatId);
  sd = sanitizeStat(sd);
  if (!sd) throw new Error('道果缺少核心变量或含图片编码。');
  // 已有落笔快照就不覆盖，保证「逆溯」始终回到最初落笔之前
  const backup = await ARCH.get(backupKey(expectedChatId));
  assertChat(expectedChatId);
  if (!backup) {
    await ARCH.put(backupKey(expectedChatId), { v: 2, at: Date.now(), chatId:expectedChatId, floors: TH.snapshot(), draft: state.draft ? clone(state.draft) : null, step: state.step, edict: '', from: 'load' });
    assertChat(expectedChatId);
  }
  sd.命数.首楼已钤印 = true;
  setSealedGuard(expectedChatId, sd);
  hangTicket(expectedChatId);
  await TH.writeStat(sd,expectedChatId);
  assertChat(expectedChatId);
  const back = TH.stat(0);
  if (!back || !isObj(back.命数) || back.命数.首楼已钤印 !== true) throw new Error('写入后回读不到钤印标记');
  const note = await syncWindow(sd,expectedChatId);
  assertChat(expectedChatId);
  const t = sd.时空, p = sd.主角;
  const text = ['【岁月道果 · 续缘文牒】',
    cut(t.当前纪元展示名, 30) + (t.当前大地点 ? '，' + cut(t.当前大地点, 40) : '') + '。' + formatChapCode(t.当前章号) + '，' + cleanActTitle(t.当前幕) + '。',
    cut(p.姓名, 24) + (isObj(p.修行) && p.修行.当前境界 ? '，' + cut(p.修行.当前境界, 30) : '') + '。',
    '这是从存档读回的道果。请按变量里现有的人物、因果与行囊，接着写当下这一幕，停在我可以落子的地方。不替我说话，不替我拿主意。'].join('\n');
  return { text: text, filled: fillTavernInput(text), note: note };
}

/** 状态栏导演台存的槽位没有 meta 字段，这里从变量快照现取 */
function metaOf(rec) {
  if (isObj(rec.meta)) return rec.meta;
  const sd = isObj(rec.statData) ? rec.statData : {}, t = isObj(sd.时空) ? sd.时空 : {}, p = isObj(sd.主角) ? sd.主角 : {};
  return { era: t.当前纪元展示名, act: t.当前幕, chapter: t.当前章号, who: p.姓名, realm: isObj(p.修行) ? p.修行.当前境界 : '' };
}

function slotCard(n, rec, canSave, refill) {
  const btn = (label, fn, cls, off) => h('button', { type: 'button', class: 'zt-op-btn is-sm' + (cls ? ' ' + cls : ''), text: label, disabled: !!off, onclick: fn });
  if (!rec) {
    return h('div', { class: 'zt-op-slot is-empty' },
      h('div', { class: 'h' }, h('b', { text: '第 ' + n + ' 槽' }), h('span', { text: '空' })),
      h('div', { class: 'ac' }, btn('存入当前道果', () => saveSlot(n, null, refill), 'is-pri', !canSave), btn('导入到此槽', () => pickImport(n, refill))));
  }
  const m = metaOf(rec);
  return h('div', { class: 'zt-op-slot' },
    h('div', { class: 'h' }, h('b', { text: formatChapCode(cut(rec.name, 40)) || '未命名' }), h('span', { text: '第 ' + n + ' 槽' })),
    h('div', { class: 'm', text: [cut(m.who, 24), cut(m.realm, 30)].filter(Boolean).join(' · ') }),
    h('div', { class: 'm', text: [cut(m.era, 30), formatChapCode(m.chapter)].filter(Boolean).join(' · ') }),
    h('div', { class: 'm', text: cleanActTitle(m.act) }),
    h('div', { class: 'm', text: fmtTime(rec.savedAt) + (rec.charName ? ' · ' + cut(rec.charName, 40) : '') + (rec.floors ? ' · ' + num(rec.floors, 0) + ' 层' : '') }),
    h('div', { class: 'ac' },
      btn('读档入局', () => loadSlot(rec), 'is-pri'),
      btn('覆盖存入', () => saveSlot(n, rec, refill), '', !canSave),
      btn('重命名', async () => { const nm = await promptBox('给第 ' + n + ' 槽改名', cut(rec.name, 40), 40); if (nm == null || !nm) return; rec.name = nm; try { await ARCH.put(slotKey(n), rec); } catch (e) { toast('改名失败：' + errMsg(e)); } refill(); }),
      btn('导出', () => exportSlots(n)),
      btn('删除', async () => { if (!(await confirmBox('删除存档', '第 ' + n + ' 槽「' + cut(rec.name, 40) + '」删掉后找不回来。', '删除', true))) return; try { await ARCH.del(slotKey(n)); } catch (e) { toast('删除失败：' + errMsg(e)); } refill(); }, 'is-danger')));
}

function archTablet(n, rec, selected, onPick) {
  const sno = '第 ' + pad(n, 2) + ' 槽';
  if (!rec) {
    return h('button', {
      type: 'button',
      class: 'zt-arch-tablet is-empty' + (selected ? ' is-sel' : ''),
      'aria-pressed': String(!!selected),
      onclick: onPick,
    },
      h('div', { class: 'th' }, h('span', { class: 'sno', text: sno }), h('span', { class: 'era', text: '空匣' })),
      h('div', { class: 'role zt-op-dim', text: '待封存道果' }),
      h('div', { class: 'meta', text: '点击选中存入或导入' }),
      h('div', { class: 'ts', text: '—' }));
  }
  const m = metaOf(rec);
  const eraText = cut(m.era, 12) || (rec.eraId && ERA_BY[rec.eraId] ? ERA_BY[rec.eraId].code : '纪元');
  const whoText = cut(m.who, 12) || cut(rec.name, 16) || '无名';
  const realmChap = [cut(m.realm, 12), formatChapCode(m.chapter)].filter(Boolean).join(' · ') || '未录境界';
  return h('button', {
    type: 'button',
    class: 'zt-arch-tablet is-full' + (selected ? ' is-sel' : ''),
    'aria-pressed': String(!!selected),
    onclick: onPick,
  },
    h('div', { class: 'th' }, h('span', { class: 'sno', text: sno }), h('span', { class: 'era', text: eraText })),
    h('div', { class: 'role', text: whoText }),
    h('div', { class: 'meta', text: realmChap }),
    h('div', { class: 'ts', text: fmtTime(rec.savedAt) }));
}

function archDetail(n, rec, canSave, refill) {
  const btn = (label, fn, cls, off) => h('button', { type: 'button', class: 'zt-op-btn is-sm' + (cls ? ' ' + cls : ''), text: label, disabled: !!off, onclick: fn });
  const sno = '第 ' + pad(n, 2) + ' 槽';
  if (!rec) {
    return h('div', { class: 'zt-arch-detail' },
      h('div', { class: 'zt-arch-detail-hd' },
        h('b', { text: sno + ' · 空匣' }),
        h('span', { class: 'zt-op-hint', text: canSave ? '可直接封存当前聊天的最新道果' : '当前聊天尚未落笔，可从外部导入 .json' })),
      h('div', { class: 'zt-arch-detail-ac' },
        btn('存入当前道果', () => saveSlot(n, null, refill), 'is-pri', !canSave),
        btn('导入到此槽', () => pickImport(n, refill))));
  }
  const m = metaOf(rec);
  const kvItem = (k, v) => h('div', null, h('span', { text: k }), h('strong', { text: v || '—' }));
  return h('div', { class: 'zt-arch-detail' },
    h('div', { class: 'zt-arch-detail-hd' },
      h('b', { text: sno + ' · ' + (formatChapCode(cut(rec.name, 40)) || '未命名') }),
      h('span', { class: 'zt-op-hint', text: fmtTime(rec.savedAt) + (rec.charName ? ' · ' + cut(rec.charName, 40) : '') + (rec.floors ? ' · ' + num(rec.floors, 0) + ' 层' : '') })),
    h('div', { class: 'zt-arch-detail-grid' },
      kvItem('道身', cut(m.who, 24)),
      kvItem('当前境界', cut(m.realm, 30)),
      kvItem('纪元与章号', [cut(m.era, 30), formatChapCode(m.chapter)].filter(Boolean).join(' · ')),
      kvItem('所在幕次', cleanActTitle(m.act))),
    h('div', { class: 'zt-arch-detail-ac' },
      btn('读档入局', () => loadSlot(rec), 'is-pri'),
      btn('覆盖存入', () => saveSlot(n, rec, refill), '', !canSave),
      btn('重命名', async () => { const nm = await promptBox('给第 ' + n + ' 槽改名', cut(rec.name, 40), 40); if (nm == null || !nm) return; rec.name = nm; try { await ARCH.put(slotKey(n), rec); } catch (e) { toast('改名失败：' + errMsg(e)); } refill(); }),
      btn('导出此槽', () => exportSlots(n)),
      btn('导入覆盖', () => pickImport(n, refill)),
      btn('删除', async () => { if (!(await confirmBox('删除存档', '第 ' + n + ' 槽「' + cut(rec.name, 40) + '」删掉后找不回来。', '删除', true))) return; try { await ARCH.del(slotKey(n)); } catch (e) { toast('删除失败：' + errMsg(e)); } refill(); }, 'is-danger')));
}

function buildArchives() {
  const main = h('div', { class: 'zt-op-main', tabindex: -1 });
  const refill = () => { fillArchives(main, refill); };
  const dlg = dialogShell('岁月道果', '三十槽玉简命匣 · 跨聊天存档', true, h('div', { class: 'zt-op-bd is-solo' }, main), [
    h('button', { type: 'button', class: 'zt-op-btn', text: '整包导出', onclick: () => exportSlots(null) }),
    h('span', { class: 'mid', text: '存档只在这台设备的浏览器里' }),
    h('button', { type: 'button', class: 'zt-op-btn', text: '导入 .json', onclick: () => pickImport(null, refill) }),
  ]);
  refill();
  return dlg;
}

async function fillArchives(main, refill) {
  let slots = {};
  try { slots = await readSlots(); } catch (e) { warn(e); }
  if (state.panel !== 'arch' || !main.isConnected) return;
  const canSave = !!currentStat();
  const keep = main.scrollTop;
  if (!(ui.archSlot >= 1 && ui.archSlot <= SLOT_COUNT)) ui.archSlot = 1;
  const draw = () => {
    const curKeep = main.scrollTop;
    main.textContent = '';
    main.appendChild(h('p', { class: 'zt-op-lead', text: state.archMode === 'save'
      ? '点选一枚玉简槽位，把当前聊天最新一层的道果封存进去。存的只是变量，不含楼层正文。'
      : '三十枚玉简命匣存的是变量快照。点选槽位查铭文、读档或导出；换设备请先整包导出。' }));
    if (ARCH.broken) main.appendChild(h('p', { class: 'zt-op-note is-warn', style: { 'margin-bottom': '1em' }, text: '浏览器存不进 IndexedDB。眼下存档只在内存里，刷新页面就没了。请尽快导出。' }));
    if (!canSave) main.appendChild(h('p', { class: 'zt-op-note', style: { 'margin-bottom': '1em' }, text: '当前聊天还没落笔，所以只能读档或导入，不能存档。' }));
    const matrix = h('div', { class: 'zt-arch-matrix', role: 'group', 'aria-label': '三十槽玉简命匣矩阵' });
    for (let n = 1; n <= SLOT_COUNT; n++) {
      matrix.appendChild(archTablet(n, slots[n], ui.archSlot === n, () => { ui.archSlot = n; draw(); }));
    }
    main.appendChild(archDetail(ui.archSlot, slots[ui.archSlot], canSave, refill));
    main.appendChild(matrix);
    main.scrollTop = curKeep;
  };
  draw();
  main.scrollTop = keep;
}

/* ════════════════════════ 17. 圣物换肤与自检 ════════════════════════ */

function buildTools() {
  const main = h('div', { class: 'zt-op-main', tabindex: -1 });
  const segBtn = (label, isOn, fn) => h('button', { type: 'button', class: isOn ? 'is-on' : null, 'aria-pressed': String(!!isOn), text: label, onclick: () => { fn(); fill(); } });
  const fill = () => {
    const keep = main.scrollTop;
    const eff = effSkin();
    main.textContent = '';
    main.appendChild(h('div', null,
      sec('六款圣物皮肤', '状态栏、楼层卡片与开局页同步切换',
        h('div', { class: 'zt-op-skins', role: 'radiogroup', 'aria-label': '圣物皮肤' }, SKINS.map((s) => {
          const on = prefs.skin === s.id;
          const aura = 'radial-gradient(circle at 86% 18%,' + rgba(s.sub, s.dark ? 0.22 : 0.16) + ',transparent 62%),linear-gradient(180deg,' + mix(s.bg, s.ink, s.dark ? 0.08 : 0.03) + ',' + s.bg + ')';
          return h('button', {
            type: 'button',
            class: 'zt-op-skin' + (on ? ' is-on' : ''),
            role: 'radio',
            'aria-checked': String(on),
            style: { background: aura, color: s.ink },
            onclick: () => { writePrefs({ skin: s.id }); fill(); },
          },
            h('div', { class: 'sk-hd' },
              h('b', { text: s.name }),
              on ? h('span', { class: 'sk-tag', text: '当前启用' }) : null),
            h('small', { text: s.note }),
            h('span', { class: 'sw', 'aria-hidden': 'true' }, [s.bg, s.ink, s.main, s.sub].map((c) => h('i', { style: { background: c } }))));
        })),
        h('div', { style: { 'margin-top': '.75em' } },
          sw(prefs.autoByEra, '随纪元自动换肤', '打开后按所在纪元取皮肤：乱古用大荒兽骨，遮天用三世铜棺，圣墟用昆仑石罐。关掉则固定用上面选的这一款。' + (prefs.autoByEra && eff !== prefs.skin ? '眼下生效的是「' + SKIN_BY[eff].name + '」。' : ''),
            () => { writePrefs({ autoByEra: !prefs.autoByEra }); fill(); }))),
      sec('字号与动效', '',
        h('div', { class: 'zt-op-stack' },
          h('div', { class: 'zt-op-rowf' }, h('span', { class: 'zt-op-lab', text: '字号' }),
            h('div', { class: 'zt-op-seg', role: 'group', 'aria-label': '字号切换' }, [[0.9, '小'], [1, '标准'], [1.1, '大'], [1.2, '特大']].map((x) => segBtn(x[1], Math.abs(prefs.fontScale - x[0]) < 0.01, () => writePrefs({ fontScale: x[0] }))))),
          h('div', { class: 'zt-op-rowf' }, h('span', { class: 'zt-op-lab', text: '动效' }),
            h('div', { class: 'zt-op-seg', role: 'group', 'aria-label': '动效切换' }, [['full', '全动效'], ['reduced', '减动效'], ['off', '关闭']].map((x) => segBtn(x[1], prefs.motion === x[0], () => writePrefs({ motion: x[0] }))))),
          h('p', { class: 'zt-op-hint', text: '减动效时龙棺与苦海不再漂动，只留星点缓慢明灭；关闭则全部静止。系统开了「减少动态效果」时，按减动效处理。' }))),
      sec('就绪自检', '世界书、变量框架与各脚本的连接状态',
        h('div', { class: 'zt-op-cklist' }, runChecks().map((c) => h('div', { class: 'zt-op-ckrow ' + c[0] }, h('i', { 'aria-hidden': 'true' }), h('b', { text: c[1] + ' · ' + c[3] }), h('span', { text: c[2] })))),
        h('div', { class: 'zt-op-rowf', style: { 'margin-top': '.65em' } },
          h('button', { type: 'button', class: 'zt-op-btn is-sm', text: '重新自检', onclick: () => { fill(); refreshChecks(); toast('自检已刷新。'); } }),
          W.ZTStoryWindow && typeof W.ZTStoryWindow.openPanel === 'function' ? h('button', { type: 'button', class: 'zt-op-btn is-sm', text: '打开剧情窗口诊断', onclick: () => { try { W.ZTStoryWindow.openPanel(); } catch (e) { toast('诊断抽屉打不开：' + errMsg(e)); } } }) : null))));
    main.scrollTop = keep;
  };
  fill();
  return dialogShell('圣物换肤与自检', '六款圣物铭牌 · 就绪状态', true, h('div', { class: 'zt-op-bd is-solo' }, main), [
    h('span', { class: 'mid', text: '皮肤、字号、动效只是界面偏好，不进游戏变量' }),
    h('button', { type: 'button', class: 'zt-op-btn is-pri', text: '好了', onclick: closePanel }),
  ]);
}

/* ════════════════════════ 18. 挂载、观察与清理 ════════════════════════ */

let observer = null;
let scanTimer = null;

function findTarget() {
  if (D.body && D.body.dataset && D.body.dataset.agentMode === 'true') return null;
  let pick = null;
  for (const el of D.querySelectorAll('[data-zt-opening="1"]')) {
    const mes = el.closest ? el.closest('.mes') : null;
    if (mes) {
      const tx = mes.querySelector('.mes_text');
      // TauriTavern 的接口报错气泡不挂载
      if (tx && /^\s*\[API (Error|错误)\]/.test(tx.textContent || '')) continue;
      if (mes.getAttribute('mesid') === '0') return el;
    }
    if (!pick) pick = el;
  }
  if (pick) return pick;
  const tx0 = D.querySelector('.mes[mesid="0"] .mes_text');
  if (tx0 && !tx0.querySelector('[data-zt-opening="1"]') && !/^\s*\[API (Error|错误)\]/.test(tx0.textContent || '')) {
    const raw0 = [TH.ctx()?.chat?.[0]?.mes, W.__MOCK_MESSAGES__?.[0]?.message, tx0.textContent].filter(Boolean).join('\n');
    if (raw0.includes('<五色祭坛开局>')) {
      while (tx0.firstChild) tx0.removeChild(tx0.firstChild);
      tx0.textContent = '';
      const box = h('div', { 'data-zt-opening': '1' });
      tx0.appendChild(box);
      return box;
    }
  }
  return null;
}

let coverSizeObserver = null;
function attach(el) {
  injectStyle();
  coverSizeObserver?.disconnect();
  if (state.host) { try { state.host.remove(); } catch (_) {} }
  el.querySelectorAll('.zt-op-host').forEach((n) => n.remove());
  const host = h('div', { class: 'zt-op zt-op-host zt-coffin-box' });
  // 焦点落在 0 楼宿主里时，左右方向键不外泄，免得酒馆拿去翻开场白
  host.addEventListener('keydown', (ev) => { if (ev.key === 'ArrowLeft' || ev.key === 'ArrowRight') ev.stopPropagation(); });
  el.appendChild(host);
  state.target = el;
  state.host = host;
  renderHost();
  if (W.ResizeObserver) {
    coverSizeObserver = new W.ResizeObserver(() => {
      const image = host.querySelector('.zt-altar-art');
      const src = coverImageAt(host.clientWidth);
      if (image && image.getAttribute('src') !== src && !(LOCAL_ART_EDITION && localArtUI.bind(image, src))) image.setAttribute('src', src);
    });
    coverSizeObserver.observe(host);
  }
}

function scan() {
  if (state.destroyed || state.opts.manual) return;
  const el = findTarget();
  if (!el) return;
  if (state.target === el && state.host && state.host.isConnected && el.contains(state.host)) return;
  attach(el);
}

function queueScan() {
  if (state.destroyed || scanTimer != null) return;
  scanTimer = later(() => { scanTimer = null; scan(); }, 120);
}

function destroy() {
    __ztReleasePictures();
  if (state.destroyed) return;
  state.destroyed = true;
  if (LOCAL_ART_EDITION) localArtUI.dispose();
  for (const f of disposers.splice(0)) { try { f(); } catch (_) {} }
  timers.forEach((id) => W.clearTimeout(id));
  timers.clear();
  frames.forEach((id) => { if (W.cancelAnimationFrame) W.cancelAnimationFrame(id); else W.clearTimeout(id); });
  frames.clear();
  disconnectIO();
  if (observer) { try { observer.disconnect(); } catch (_) {} observer = null; }
  coverSizeObserver?.disconnect(); coverSizeObserver = null;
  try { if (state.host) state.host.remove(); } catch (_) {}
  try { if (state.overlay) state.overlay.remove(); } catch (_) {}
  const st = D.getElementById(STYLE_ID);
  if (st) st.remove();
  state.host = null; state.overlay = null; state.target = null; state.panel = null;
  if (W.ZTOpening === api) { try { delete W.ZTOpening; } catch (_) { W.ZTOpening = undefined; } }
}

const api = {
  version: VERSION,
  /** 手动挂载（本地 preview/index.html 调试用）。opts 目前只认 { manual }，默认按手动挂载处理，不再自动扫描 0 楼。 */
  mount(el, opts) {
    if (state.destroyed || !el || !el.appendChild) return api;
    state.opts = Object.assign({ manual: true }, isObj(opts) ? opts : {});
    attach(el);
    return api;
  },
  destroy: destroy,
  rescan() { state.opts.manual = false; scan(); },
  open(kind) { if (kind === 'wizard' && !state.draft) state.draft = defaultDraft(); if (kind === 'wizard' || kind === 'arch' || kind === 'tools') openPanel(kind); },
  /** 三十槽道果库访问层，供状态栏导演台复用，免得两处各建一套仓 */
  archives: {
    slotCount: SLOT_COUNT,
    list: readSlots,
    get: (n) => ARCH.get(slotKey(n)),
    put: (n, sd, name) => { const c = sanitizeStat(sd); if (!c || !(n >= 1 && n <= SLOT_COUNT)) return Promise.reject(new Error('存档数据或槽位不合法')); return ARCH.put(slotKey(n), slotRecord(n, c, name || '')); },
    remove: (n) => ARCH.del(slotKey(n)),
    exportPack: () => exportSlots(null),
    importPack: (text) => importText(text, null),
  },
  /** 调试与单测入口：不触碰界面 */
  debug: {
    defaultDraft: defaultDraft, normalizeDraft: normalizeDraft, buildStatData: buildStatData, buildEdict: buildEdict, issuesOf: issuesOf, itemStates: itemStates,
    pickRoster: (d, i) => { if (ROSTER[i]) pickRosterOn(d, ROSTER[i]); return d; }, setEra: setEraOn, setAct: setActOn, randomRole: randomRoleOn,
    getDraft: () => state.draft,
    sealCore: sealCore, rewindCore: rewindCore, loadCore: loadCore, sanitizeStat: sanitizeStat,
    /** 把封面、拓片、八步各分支、预览、存档卡、换肤面板离屏各画一遍，返回画过的部件清单；哪一处抛错会直接冒出来 */
    renderAll() {
      const keep = { draft: state.draft, step: state.step };
      const done = [];
      try {
        buildCover(); done.push('cover');
        for (const e of ERAS) {
          const d = defaultDraft();
          setEraOn(d, e.id); d.role.name = '自检'; state.draft = d;
          for (let i = 0; i < STEP_FNS.length; i++) { state.step = i; STEP_FNS[i](d); }
          d.time.mode = 'free'; stepTime(d);
          d.role.mode = '原著角色'; stepRole(d);
          const r = ROSTER.find((x) => x.era === e.id);
          if (r) { pickRosterOn(d, r); stepRole(d); stepBlood(d); stepCult(d); previewBody(draftView(d)); }
          randomRoleOn(d, hash32(e.id)); d.dual = true; d.cult.items = [ITEMS[0].id, EXTRA_ITEMS[0].id];
          stepRole(d); stepBlood(d); stepLuck(d); stepCult(d); stepFate(d);
          previewBody(draftView(d));
          buildRubbing(buildStatData(d));
          done.push('wizard:' + e.id);
        }
        slotCard(1, null, true, () => {});
        slotCard(2, slotRecord(2, buildStatData(state.draft), '自检'), true, () => {});
        done.push('slots');
        buildArchives(); buildTools(); done.push('panels');
      } finally { state.draft = keep.draft; state.step = keep.step; disconnectIO(); }
      return done;
    },
    counts: () => ({ eras: ERAS.length, vols: VOLS.length, acts: ACTS.length, sections: DATA.secs.length, roster: ROSTER.length, races: RACES.length, bloodSystems: BLOODS.length, physiques: PHYS.length, luck: LUCK.length, metaTargets: Object.keys(META_TARGETS).length, cores: CORES.length, gfs: GFS.length, items: ITEMS.length, atlas: ATLAS.length }),
  },
};
W.ZTOpening = api;

async function boot() {
  on(W, 'zt-theme-changed', () => { prefs = readPrefs(); applyTheme(); });
  on(W, 'zt-avatars-ready', () => { refreshAvatars(); refreshChecks(); });
  on(W, 'zt-avatars-changed', refreshAvatars);
  on(W, 'zt-window-synced', refreshChecks);
  on(window, 'pagehide', destroy, { once: true });

  if (W.MutationObserver) {
    observer = new W.MutationObserver(queueScan);
    try { observer.observe(D.querySelector('#chat') || D.body, { childList: true, subtree: true }); } catch (e) { warn(e); }
  }
  let guardApplying = false;
  async function enforceSealedGuard() {
    if (guardApplying || state.destroyed || state.busy) return;
    const g = W.__ZT_SEALED_GUARD__;
    const cid = TH.chatId();
    if (!g || !cid || g.chatId !== cid || !isObj(g.statData)) return;
    if (Number.isFinite(g.at) && Date.now() - g.at > 30000) { clearSealedGuard(cid); return; }
    const lastId = TH.lastId();
    if (g.maxMessageId != null && lastId > g.maxMessageId) return;
    const c = TH.ctx();
    const curSwipe = c && Array.isArray(c.chat) && c.chat[0] && Number.isFinite(c.chat[0].swipe_id) ? c.chat[0].swipe_id : 0;
    if (g.swipeId != null && curSwipe !== g.swipeId) return;
    const cur = TH.stat(lastId) || TH.stat(0);
    if (cur && isObj(cur.命数) && cur.命数.首楼已钤印 === true) return;
    guardApplying = true;
    try {
      hangTicket(cid);
      await TH.writeStat(g.statData, cid);
      renderHost();
    } catch (e) { warn(e); } finally { guardApplying = false; }
  }
  const evOn = TH.fn('eventOn');
  if (evOn) {
    const onMvuInit = (vars, swipeIdx) => {
      const g = W.__ZT_SEALED_GUARD__;
      const cid = TH.chatId();
      if (!g || !cid || g.chatId !== cid || !isObj(g.statData) || !isObj(vars)) return;
      if (Number.isFinite(g.at) && Date.now() - g.at > 30000) { clearSealedGuard(cid); return; }
      const c = TH.ctx();
      const curSwipe = c && Array.isArray(c.chat) && c.chat[0] && Number.isFinite(c.chat[0].swipe_id) ? c.chat[0].swipe_id : 0;
      if (g.swipeId != null && (swipeIdx ?? curSwipe) !== g.swipeId) return;
      if (!isObj(vars.stat_data) || !isObj(vars.stat_data.命数) || vars.stat_data.命数.首楼已钤印 !== true) {
        vars.stat_data = clone(g.statData);
        if (vars.schema === undefined) vars.schema = '没有用别管这个';
        const wb = TH.worldbook();
        if (Array.isArray(vars.initialized_lorebooks)) {
          const m = {};
          for (const k of vars.initialized_lorebooks) if (typeof k === 'string' && k) m[k] = [];
          vars.initialized_lorebooks = m;
        } else if (!isObj(vars.initialized_lorebooks)) vars.initialized_lorebooks = {};
        if (wb && !Object.prototype.hasOwnProperty.call(vars.initialized_lorebooks, wb)) vars.initialized_lorebooks[wb] = [];
      }
      later(() => { enforceSealedGuard(); }, 30);
    };
    try {
      const rInit = evOn('mag_variable_initialized', onMvuInit);
      disposers.push(() => {
        try { if (rInit && typeof rInit.stop === 'function') rInit.stop(); } catch (_) {}
        try { const rm = TH.fn('eventRemoveListener'); if (rm) rm('mag_variable_initialized', onMvuInit); } catch (_) {}
      });
    } catch (e) { warn(e); }
  }
  let te = null;
  try { te = window.tavern_events || W.tavern_events || null; } catch (_) {}
  if (evOn && te) {
    const bind = (name, fn) => {
      if (!te[name]) return;
      try {
        const r = evOn(te[name], fn);
        disposers.push(() => {
          try { if (r && typeof r.stop === 'function') r.stop(); } catch (_) {}
          try { const rm = TH.fn('eventRemoveListener'); if (rm) rm(te[name], fn); } catch (_) {}
        });
      } catch (e) { warn(e); }
    };
    bind('CHAT_CHANGED', () => {
      if (state.busy) { unlater(saveTimer); topLayer()?.__cancel?.(); }
      if (state.panel) closePanel(!state.busy);
      state.lastEdict = ''; queueScan();
    });
    bind('MESSAGE_UPDATED', () => { enforceSealedGuard(); queueScan(); });
    bind('MESSAGE_SENT', () => { enforceSealedGuard(); });
    bind('GENERATION_STARTED', (_t, _o, dryRun) => { if (!dryRun) enforceSealedGuard(); });
    for (const name of ['MESSAGE_SWIPED', 'CHARACTER_MESSAGE_RENDERED']) bind(name, queueScan);
  }

  injectStyle();
  scan();
  try { const rec = await ARCH.get(DRAFT_KEY); state.hasDraft = !!(rec && isObj(rec.draft)); } catch (e) { warn(e); }
  await loadFallbackAvatars();
  if (state.destroyed) return;
  if (!state.panel) renderHost();
  // 其余脚本加载有先后，头一分钟每五秒补查一次自检条
  let ticks = 0;
  const tick = () => { if (state.destroyed) return; refreshChecks(); if (++ticks < 12) later(tick, 5000); };
  later(tick, 5000);
}

boot().catch(warn);

})();
