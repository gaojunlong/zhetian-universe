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
 * 遮天头像.js — 《遮天宇宙·卡+重制版》全群像内置可替换头像系统
 * - 396 个镜头、两套 3:4 立绘。圆框和 192×192 裁图使用同一组归一化坐标。
 * - 运行时按需懒解码挂载（首次命中添加 ObjectURL 缓存，不阻塞首屏，pagehide 统一释放）
 * - 支持本地图片拖拽框选裁剪（192×192 WebP 存 IndexedDB 'zt_custom_avatars_v1'，绝不写入 stat_data）、酒馆 /user/images/ 路径、整包导出导入与恢复默认
 * - 未收录路人自动按种族与阵营生成差异化古篆方印 SVG Data URL，永不返回空图
 */
(() => {
  'use strict';

  const W = (() => {
    try {
      if (window.parent && window.parent !== window && window.parent.document) return window.parent;
    } catch (_) {}
    return window;
  })();
  const D = W.document;

  if (W.__ZT_AVATARS_DESTROY__) {
    try { W.__ZT_AVATARS_DESTROY__(); } catch (_) {}
  }

  // 构建器填入六张单行 JSON 表。镜头末两列分别是 AB、C 的裁框。
  const SHOT_SLUGS = ["av_001_叶凡_遮天_少年圣体","av_002_叶凡_遮天_天庭叶天帝","av_003_狠人大帝_遮天_鬼脸侧影","av_004_小囡囡_遮天","av_005_无始大帝_遮天","av_006_段德_遮天","av_007_黑皇_遮天","av_008_庞博_遮天_妖帝古战衣","av_009_姬紫月_遮天_天庭帝后","av_010_姜太虚_遮天_枯寂困紫山","av_011_安妙依_遮天_西漠斩缘","av_012_盖九幽_遮天","av_013_姬皓月_遮天","av_014_摇光圣子_遮天","av_015_华云飞_遮天","av_016_颜如玉_遮天","av_017_神蚕公主_遮天","av_018_圣皇子_遮天","av_019_王腾_遮天","av_020_老疯子_遮天","av_021_夏九幽_遮天","av_022_秦瑶_遮天","av_023_姚曦_遮天","av_024_彩云仙子_遮天","av_025_李若愚_遮天","av_026_孔雀王_遮天","av_027_青蛟王_遮天","av_028_金翅小鹏王_遮天","av_029_老鹏王_遮天","av_030_涂飞_遮天","av_031_李黑水_遮天","av_032_姜怀仁_遮天","av_033_吴中天_遮天","av_034_涂天_遮天","av_035_张五爷_遮天","av_036_姜逸飞_遮天","av_037_姜婷婷_遮天","av_038_紫霞_遮天","av_039_夏一鸣_遮天","av_040_叶瞳_遮天","av_041_东方野_遮天","av_042_厉天_遮天","av_043_燕一夕_遮天","av_044_南妖_遮天","av_045_齐祸水_遮天","av_046_天皇子_遮天","av_047_火麒子_遮天","av_048_火麟儿_遮天","av_049_凰虚道_遮天","av_050_元古_遮天","av_051_龙女_遮天","av_052_黄金天女_遮天","av_053_石皇_遮天","av_054_弃天至尊_遮天","av_055_长生天尊_遮天","av_056_轮回之主_遮天","av_057_逍遥天尊_遮天","av_058_大成圣体_遮天","av_059_老金乌_遮天","av_060_宣明_遮天","av_061_帝天_遮天","av_062_大魔神_遮天","av_063_戚天_遮天","av_064_卫易_遮天","av_065_人魔老爷子_遮天","av_066_齐罗_遮天","av_067_吴清风_遮天","av_068_韩长老_遮天","av_069_韩飞羽_遮天","av_070_薇薇_遮天","av_071_李小曼_遮天","av_072_张文昌_遮天","av_073_柳依依_遮天","av_074_周毅_遮天","av_075_林佳_遮天","av_076_王子文_遮天","av_077_凯德_遮天","av_078_鳄祖_遮天","av_079_妖月空_遮天","av_080_姬碧月_遮天","av_081_姬惠_遮天","av_082_姬海月_遮天","av_083_姬成道_遮天","av_084_姬子_遮天","av_085_欧阳晔_遮天","av_086_柳寇_遮天","av_087_柳枫_遮天","av_088_吴道_遮天","av_089_李恒_遮天","av_090_姜义_遮天","av_091_姜逸晨_遮天","av_092_姜采萱_遮天","av_093_姜汉忠_遮天","av_094_杨怡_遮天","av_095_大夏皇主_遮天","av_096_九黎皇主_遮天","av_097_古华皇主_遮天","av_098_奇士府老府主_遮天","av_099_王冲霄_遮天","av_100_伊轻舞_遮天","av_101_金赤霄_遮天","av_102_雷勃_遮天","av_103_龙马_遮天","av_104_小松_遮天","av_105_花花_遮天","av_106_叶依水_遮天","av_107_小紫_遮天","av_108_晨溪_遮天","av_109_寇晓晓_遮天","av_110_乌鸦道人_遮天","av_111_神蚕道人_遮天","av_112_源神_遮天","av_113_源鬼_遮天","av_114_不死道人_遮天","av_115_神墟之主_遮天","av_116_浑拓大圣_遮天","av_117_霸王_遮天","av_118_莘岚_遮天","av_119_宁飞_遮天","av_120_向宇飞_遮天","av_121_砍柴老人_遮天","av_122_石昊_乱古_石村奶娃","av_123_石昊_乱古_少年荒","av_124_石昊_乱古_独断万古荒天帝","av_125_柳神_乱古_焦黑古柳嫩枝","av_126_火灵儿_乱古_火国公主","av_127_火灵儿_乱古_火桑采桑女","av_128_云曦_乱古","av_129_清漪_乱古","av_130_月婵_乱古","av_131_魔女_乱古","av_132_孟天正_乱古","av_133_曹雨生_乱古","av_134_石毅_乱古","av_135_十冠王_乱古","av_136_谪仙_乱古","av_137_安澜_乱古","av_138_黑暗柳神_乱古","av_139_盘王_乱古","av_140_尸骸仙帝_乱古","av_141_石子陵_乱古","av_142_秦怡宁_乱古","av_143_秦昊_乱古","av_144_小石头_乱古","av_145_天角蚁_乱古","av_146_打神石_乱古","av_147_皇蝶_乱古","av_148_小塔_乱古","av_149_毛球_乱古","av_150_小红_乱古","av_151_重瞳女_乱古","av_152_海神后人_乱古","av_153_慕炎_乱古","av_154_夏幽雨_乱古","av_155_女战神_乱古","av_156_不老天尊_乱古","av_157_秦长生_乱古","av_158_齐道临_乱古","av_159_帝冲_乱古","av_160_宁川_乱古","av_161_钧道_乱古","av_162_孤剑云_乱古","av_163_小天王_乱古","av_164_大须陀_乱古","av_165_王曦_乱古","av_166_邀月公主_乱古","av_167_绿陀_乱古","av_168_王长生_乱古","av_169_金太君_乱古","av_170_残仙_乱古","av_171_三藏_乱古","av_172_神冥_乱古","av_173_赤龙_乱古","av_174_太阴玉兔_乱古","av_175_俞陀_乱古","av_176_昆谛_乱古","av_177_鹤无双_乱古","av_178_赤王_乱古","av_179_无殇_乱古","av_180_天下第二_乱古","av_181_鸟爷_乱古","av_182_禁区之主_乱古","av_183_石云峰_乱古","av_184_石林虎_乱古","av_185_石飞蛟_乱古","av_186_石清风_乱古","av_187_大红鸟_乱古","av_188_九头狮子_乱古","av_189_穆青_乱古","av_190_雨紫陌_乱古","av_191_雨王_乱古","av_192_武王_乱古","av_193_石渊_乱古","av_194_卓云长老_乱古","av_195_熊飞_乱古","av_196_补天阁主_乱古","av_197_鲲鹏子_乱古","av_198_韩天_乱古","av_199_火皇_乱古","av_200_鹏九_乱古","av_201_域使_乱古","av_202_黄羽_乱古","av_203_银坤_乱古","av_204_元青_乱古","av_205_幽宇_乱古","av_206_栖霞_乱古","av_207_曼珠沙华_乱古","av_208_凤舞_乱古","av_209_蓝一尘_乱古","av_210_洛道_乱古","av_211_路易_乱古","av_212_冥子_乱古","av_213_藤一_乱古","av_214_二秃子_乱古","av_215_孔雀神主_乱古","av_216_精璧大爷_乱古","av_217_风行天_乱古","av_218_莫道_乱古","av_219_堕神子_乱古","av_220_紫日天君_乱古","av_221_蓝仙_乱古","av_222_独孤云_乱古","av_223_卫家四凰_乱古","av_224_王十_乱古","av_225_金展_乱古","av_226_赤蒙泓_乱古","av_227_帝昆_乱古","av_228_蒲魔王_乱古","av_229_混元仙王_乱古","av_230_仙金道人_乱古","av_231_敖晟_乱古","av_232_太始_乱古","av_233_元初_乱古","av_234_水晶头骨_乱古","av_235_楚风_圣墟_地球少年","av_236_楚风_圣墟_阳间曹德","av_237_楚风_圣墟_楚天帝","av_238_妖妖_圣墟_上古天女","av_239_林诺依_圣墟","av_240_周曦_圣墟","av_241_九道一_圣墟","av_242_狗皇_圣墟","av_243_腐尸_圣墟","av_244_黄牛_圣墟","av_245_秦珞音_圣墟","av_246_映谪仙_圣墟","av_247_太武_圣墟","av_248_武疯子_圣墟","av_249_黎龘_圣墟","av_250_大黑牛_圣墟","av_251_欧阳风_圣墟","av_252_老驴_圣墟","av_253_东北虎_圣墟","av_254_小道士_圣墟","av_255_映晓晓_圣墟","av_256_映无敌_圣墟","av_257_楚致远_圣墟","av_258_王静_圣墟","av_259_姜洛神_圣墟","av_260_夏千语_圣墟","av_261_陆通_圣墟","av_262_魏恒_圣墟","av_263_钧驮_圣墟","av_264_老古_圣墟","av_265_周正德_圣墟","av_266_浑弈_圣墟","av_267_弥天_圣墟","av_268_弥清_圣墟","av_269_赤峰_圣墟","av_270_莫风_圣墟","av_271_恒王_圣墟","av_272_洛天仙_圣墟","av_273_帝骨哥_圣墟","av_274_道陵_圣墟","av_275_魔祖_圣墟","av_276_白鸦_圣墟","av_277_魂河无上_圣墟","av_278_古地府主事_圣墟","av_279_四极浮土巨头_圣墟","av_280_堕落道祖_圣墟","av_281_高原六大始祖_圣墟","av_282_苍狼王_圣墟","av_283_银翅天神_圣墟","av_284_金刚_圣墟","av_285_白蛇_圣墟","av_286_卢诗韵_圣墟","av_287_陈洛言_圣墟","av_288_熊坤_圣墟","av_289_胡生_圣墟","av_290_龙大宇_圣墟","av_291_罗世荣_圣墟","av_292_元世成_圣墟","av_293_元媛_圣墟","av_294_齐嵘_圣墟","av_295_弥鸿_圣墟","av_296_萧遥_圣墟","av_297_清音_圣墟","av_298_明叔_圣墟","av_299_周尚_圣墟","av_300_羽尚_圣墟","av_301_蚕皇_圣墟","av_302_古青_圣墟","av_303_沅族准天尊_圣墟","av_304_罗洪_圣墟","av_305_阎洛_圣墟","av_306_西林神子_圣墟","av_307_宇文风_圣墟","av_308_白凤_圣墟","av_309_九命猫王_圣墟","av_310_四劫雀主_圣墟","av_311_机械族圣子_圣墟","av_312_佛族金身罗汉_圣墟","av_313_道族传人_圣墟","av_314_始魔族传人_圣墟","av_315_天仙族圣女_圣墟","av_316_灵族宿老_圣墟","av_317_幽冥族老祖_圣墟","av_318_黄尚_圣墟","av_319_通天虫主_圣墟","av_320_黑血平台主事_圣墟","av_321_原兽平台名嘴_圣墟","av_322_羽化遗臣_圣墟","av_323_脚印准仙帝_帝落","av_324_无终仙王_仙古","av_325_六道轮回仙王_仙古","av_326_柳神_仙古","av_327_帝尊_神话","av_328_不死天皇_太古","av_329_斗战圣皇_太古","av_330_虚空大帝_荒古","av_331_狠人大帝_荒古_捧面具幼女","av_332_无始大帝_荒古","av_333_妖妖_断层","av_334_苍帝_帝落","av_335_鸿帝_帝落","av_336_羽帝_帝落","av_337_灭世老人_帝落","av_338_九叶剑草_仙古","av_339_鲲鹏_仙古","av_340_雷帝_仙古","av_341_真龙_仙古","av_342_川英_神话","av_343_灵宝天尊_神话","av_344_道德天尊_神话","av_345_渡劫天尊_神话","av_346_元始天尊_神话","av_347_太阳圣皇_太古","av_348_太阴人皇_太古","av_349_神蚕古皇_太古","av_350_斗战胜佛_太古","av_351_万龙皇_太古","av_352_麒麟古皇_太古","av_353_恒宇大帝_荒古","av_354_西皇母_荒古","av_355_乱古大帝_荒古","av_356_太皇_荒古","av_357_阿弥陀佛大帝_荒古","av_358_青帝_荒古","av_359_九道一_断层","av_360_原初骨文尊王_帝落","av_361_守坝老仙王_帝落","av_362_天角蚁老祖_仙古","av_363_不死凤凰始祖_仙古","av_364_蛄族始祖_仙古","av_365_九幽獓仙古王_仙古","av_366_仙古边荒战王_仙古","av_367_仙域守门使_仙古","av_368_无量天尊_神话","av_369_寂灭天尊_神话","av_370_神将古飞_神话","av_371_老子_函谷化生__神话","av_372_释迦牟尼_神话","av_373_血凰古皇_太古","av_374_黄金古皇_太古","av_375_原始湖古皇_太古","av_376_八部神将统领_太古","av_377_汤谷护道人祖_太古","av_378_伏羲大帝_荒古","av_379_女娲大帝_荒古","av_380_九黎大帝_荒古","av_381_羽化大帝_荒古","av_382_荒古第一代大成圣体_荒古","av_383_幼年狠人兄长_荒古","av_384_羽化天坛主祭老祖_荒古","av_385_荒古姬家二世主_荒古","av_386_荒古姜家二世主_荒古","av_387_张林_荒古","av_388_南岭妖皇雪月清_荒古","av_389_砍柴古圣_荒古试炼使__荒古","av_390_上古地球圣师之首_断层","av_391_上古妖妖祖父_断层","av_392_断层期西林叛帅_断层","av_393_天庭留守断臂老将_断层","av_394_初裂轮回守磨灵_断层","av_395_史前阳间老天师_断层","av_396_后文明先秦守藏人_断层"];
  const SHOT_META = [["叶凡·遮天·少年圣体","CHAR-YEFAN","叶凡","遮天","E6","少年圣体",[0.1692,0.0816,0.66,0.495],[0.2208,0.1191,0.5816,0.4362]],["叶凡·遮天·天庭叶天帝","CHAR-YEFAN","叶凡","遮天","E6","天庭叶天帝",[0.1796,0.0413,0.66,0.495],[0.1723,0.0429,0.66,0.495]],["狠人大帝·遮天·鬼脸侧影","CHAR-HENREN","狠人大帝","遮天","E6","鬼脸侧影",[0.1813,0.0532,0.66,0.495],[0.1755,0.0702,0.66,0.495]],["小囡囡·遮天","CHAR-XIAONANNAN","小囡囡","遮天","E6","",[0.2012,0.1278,0.66,0.495],[0.1822,0.0996,0.66,0.495]],["无始大帝·遮天","CHAR-WUSHI","无始大帝","遮天","E6","",[0.1816,0.0889,0.62,0.465],[0.1889,0.1345,0.62,0.465]],["段德·遮天","CHAR-CAOYUSHENG","段德","遮天","E6","",[0.1802,0.0626,0.66,0.495],[0.1837,0.0723,0.66,0.495]],["黑皇·遮天","CHAR-HEIHUANG","黑皇","遮天","E6","",[0.1358,0.0414,0.68,0.51],[0.1338,0.0383,0.68,0.51]],["庞博·遮天·妖帝古战衣","CHAR-PANGBO","庞博","遮天","E6","妖帝古战衣",[0.1756,0.0652,0.66,0.495],[0.189,0.0702,0.6337,0.4753]],["姬紫月·遮天·天庭帝后","CHAR-JIZIYUE","姬紫月","遮天","E6","天庭帝后",[0.1853,0.0589,0.66,0.495],[0.1704,0.0855,0.66,0.495]],["姜太虚·遮天·枯寂困紫山","CHAR-JIANGTAIXU","姜太虚","遮天","E6","枯寂困紫山",[0.1587,0.0495,0.66,0.495],[0.1623,0.0362,0.66,0.495]],["安妙依·遮天·西漠斩缘","CHAR-ANMIAOYI","安妙依","遮天","E6","西漠斩缘",[0.1609,0.0774,0.66,0.495],[0.1771,0.0999,0.66,0.495]],["盖九幽·遮天","CHAR-GAIJIUYOU","盖九幽","遮天","E6","",[0.1739,0.0305,0.66,0.495],[0.137,0.0366,0.66,0.495]],["姬皓月·遮天","CHAR-JIHAOYUE","姬皓月","遮天","E6","",[0.196,0.0643,0.6424,0.4818],[0.2077,0.1051,0.5903,0.4427]],["摇光圣子·遮天","CHAR-YAOGUANG","摇光圣子","遮天","E6","",[0.1822,0.1368,0.62,0.465],[0.1733,0.1368,0.62,0.465]],["华云飞·遮天","CHAR-HUAYUNFEI","华云飞","遮天","E6","",[0.1841,0.0648,0.66,0.495],[0.2125,0.1098,0.5816,0.4362]],["颜如玉·遮天","CHAR-YANRUYU","颜如玉","遮天","E6","",[0.1814,0.0605,0.66,0.495],[0.1584,0.0467,0.66,0.495]],["神蚕公主·遮天","CHAR-SHENCAN","神蚕公主","遮天","E6","",[0.1514,0.0369,0.66,0.495],[0.1728,0.0395,0.66,0.495]],["圣皇子·遮天","CHAR-SHENGHUANGZI","圣皇子","遮天","E6","",[0.1579,0.0577,0.68,0.51],[0.1517,0.095,0.68,0.51]],["王腾·遮天","CHAR-WANGTENG","王腾","遮天","E6","",[0.1672,0.0611,0.66,0.495],[0.1876,0.0769,0.66,0.495]],["老疯子·遮天","CHAR-LAOFENGZI","老疯子","遮天","E6","",[0.162,0.0202,0.66,0.495],[0.1676,0.0353,0.66,0.495]],["夏九幽·遮天","CHAR-XIAJIUYOU","夏九幽","遮天","E6","",[0.1612,0.0905,0.66,0.495],[0.162,0.0862,0.66,0.495]],["秦瑶·遮天","CHAR-QINYAO","秦瑶","遮天","E6","",[0.1546,0.0762,0.66,0.495],[0.2028,0.0767,0.66,0.495]],["姚曦·遮天","CHAR-YAOXI","姚曦","遮天","E6","",[0.1471,0.0611,0.66,0.495],[0.1517,0.0546,0.66,0.495]],["彩云仙子·遮天","CHAR-CAIYUN","彩云仙子","遮天","E6","",[0.1784,0.0244,0.66,0.495],[0.1591,0.0355,0.66,0.495]],["李若愚·遮天","CHAR-LIRUOYU","李若愚","遮天","E6","",[0.1774,0.0503,0.66,0.495],[0.1689,0.0639,0.66,0.495]],["孔雀王·遮天","CHAR-KONGQUEWANG","孔雀王","遮天","E6","",[0.1798,0.0476,0.66,0.495],[0.1815,0.0573,0.66,0.495]],["青蛟王·遮天","CHAR-QINGJIAOWANG","青蛟王","遮天","E6","",[0.181,0.0262,0.66,0.495],[0.1766,0.0603,0.66,0.495]],["金翅小鹏王·遮天","CHAR-XIAOPENGWANG","金翅小鹏王","遮天","E6","",[0.1758,0.0488,0.66,0.495],[0.1527,0.0638,0.66,0.495]],["老鹏王·遮天","CHAR-LAOPENGWANG","老鹏王","遮天","E6","",[0.166,0.0241,0.66,0.495],[0.1544,0.0331,0.66,0.495]],["涂飞·遮天","CHAR-TUFEI","涂飞","遮天","E6","",[0.1729,0.0791,0.66,0.495],[0.1942,0.086,0.66,0.495]],["李黑水·遮天","CHAR-LIHEISHUI","李黑水","遮天","E6","",[0.2145,0.0724,0.66,0.495],[0.1684,0.0788,0.66,0.495]],["姜怀仁·遮天","CHAR-JIANGHUAIREN","姜怀仁","遮天","E6","",[0.1786,0.0928,0.66,0.495],[0.1876,0.0875,0.66,0.495]],["吴中天·遮天","CHAR-WUZHONGTIAN","吴中天","遮天","E6","",[0.1751,0.0523,0.66,0.495],[0.2355,0.1044,0.5382,0.4036]],["涂天·遮天","CHAR-TUTIAN","涂天","遮天","E6","",[0.1554,0.0512,0.66,0.495],[0.1543,0.0501,0.66,0.495]],["张五爷·遮天","CHAR-ZHANGWUYE","张五爷","遮天","E6","",[0.206,0.0605,0.66,0.495],[0.1693,0.0681,0.66,0.495]],["姜逸飞·遮天","CHAR-JIANGYIFEI","姜逸飞","遮天","E6","",[0.2058,0.1001,0.6337,0.4753],[0.2029,0.1035,0.6076,0.4557]],["姜婷婷·遮天","CHAR-JIANGTINGTING","姜婷婷","遮天","E6","",[0.1453,0.0817,0.66,0.495],[0.1758,0.1058,0.651,0.4883]],["紫霞·遮天","CHAR-ZIXIA","紫霞","遮天","E6","",[0.1611,0.0537,0.66,0.495],[0.1687,0.0707,0.66,0.495]],["夏一鸣·遮天","CHAR-XIAYIMING","夏一鸣","遮天","E6","",[0.1719,0.0471,0.66,0.495],[0.1984,0.0729,0.6163,0.4622]],["叶瞳·遮天","CHAR-YETONG","叶瞳","遮天","E6","",[0.1755,0.0826,0.66,0.495],[0.1633,0.0769,0.66,0.495]],["东方野·遮天","CHAR-DONGFANGYE","东方野","遮天","E6","",[0.1487,0.0809,0.66,0.495],[0.1801,0.1081,0.66,0.495]],["厉天·遮天","CHAR-LITIAN","厉天","遮天","E6","",[0.1996,0.0507,0.66,0.495],[0.2279,0.0944,0.599,0.4492]],["燕一夕·遮天","CHAR-YANYIXI","燕一夕","遮天","E6","",[0.1651,0.0754,0.66,0.495],[0.1716,0.0831,0.6424,0.4818]],["南妖·遮天","CHAR-NANYAO","南妖","遮天","E6","",[0.164,0.0684,0.66,0.495],[0.227,0.1019,0.5642,0.4232]],["齐祸水·遮天","CHAR-QIHUOSHUI","齐祸水","遮天","E6","",[0.1744,0.056,0.66,0.495],[0.1931,0.0603,0.66,0.495]],["天皇子·遮天","CHAR-TIANHUANGZI","天皇子","遮天","E6","",[0.1694,0.0526,0.66,0.495],[0.1788,0.0779,0.66,0.495]],["火麒子·遮天","CHAR-HUOQIZI","火麒子","遮天","E6","",[0.179,0.0429,0.66,0.495],[0.1755,0.0575,0.66,0.495]],["火麟儿·遮天","CHAR-HUOLINER","火麟儿","遮天","E6","",[0.1638,0.0506,0.66,0.495],[0.1502,0.0401,0.66,0.495]],["凰虚道·遮天","CHAR-HUANGXUDAO","凰虚道","遮天","E6","",[0.1652,0.0474,0.66,0.495],[0.1898,0.0853,0.625,0.4688]],["元古·遮天","CHAR-YUANGU","元古","遮天","E6","",[0.1346,0.0467,0.66,0.495],[0.1696,0.0832,0.66,0.495]],["龙女·遮天","CHAR-LONGNV","龙女","遮天","E6","",[0.1585,0.0373,0.66,0.495],[0.1751,0.0564,0.66,0.495]],["黄金天女·遮天","CHAR-HUANGJINTIANNV","黄金天女","遮天","E6","",[0.1559,0.0407,0.66,0.495],[0.1741,0.0448,0.66,0.495]],["石皇·遮天","CHAR-SHIHUANG-ZT","石皇","遮天","E6","",[0.1563,0.0523,0.66,0.495],[0.17,0.0792,0.6597,0.4948]],["弃天至尊·遮天","CHAR-QITIAN","弃天至尊","遮天","E6","",[0.1729,0.1327,0.62,0.465],[0.1645,0.1368,0.62,0.465]],["长生天尊·遮天","CHAR-CHANGSHENG","长生天尊","遮天","E6","",[0.1747,0.0476,0.66,0.495],[0.1607,0.0456,0.66,0.495]],["轮回之主·遮天","CHAR-LUNHUIZHU","轮回之主","遮天","E6","",[0.1821,0.1224,0.62,0.465],[0.1859,0.1363,0.62,0.465]],["逍遥天尊·遮天","CHAR-XIAOYAO","逍遥天尊","遮天","E6","",[0.1235,0.0332,0.66,0.495],[0.1265,0.045,0.66,0.495]],["大成圣体·遮天","CHAR-DACHENGSHENGTI","大成圣体","遮天","E6","",[0.1658,0.0359,0.66,0.495],[0.167,0.0405,0.66,0.495]],["老金乌·遮天","CHAR-LAOJINWU","老金乌","遮天","E6","",[0.1648,0.0476,0.66,0.495],[0.1443,0.0483,0.66,0.495]],["宣明·遮天","CHAR-XUANMING","宣明","遮天","E6","",[0.1726,0.0541,0.66,0.495],[0.2316,0.1172,0.5556,0.4167]],["帝天·遮天","CHAR-DITIAN","帝天","遮天","E6","",[0.2114,0.0617,0.66,0.495],[0.2405,0.1196,0.5469,0.4102]],["大魔神·遮天","CHAR-DAMOSHEN","大魔神","遮天","E6","",[0.1832,0.0912,0.66,0.495],[0.2568,0.1475,0.5122,0.3841]],["戚天·遮天","CHAR-QITIAN-GULU","戚天","遮天","E6","",[0.1349,0.0328,0.66,0.495],[0.1727,0.0454,0.66,0.495]],["卫易·遮天","CHAR-WEIYI","卫易","遮天","E6","",[0.2049,0.0366,0.66,0.495],[0.1769,0.0311,0.66,0.495]],["人魔老爷子·遮天","CHAR-RENMO","人魔老爷子","遮天","E6","",[0.1739,0.0412,0.66,0.495],[0.1479,0.0516,0.66,0.495]],["齐罗·遮天","CHAR-QILUO","齐罗","遮天","E6","",[0.2224,0.0776,0.66,0.495],[0.2094,0.1252,0.6424,0.4818]],["吴清风·遮天","CHAR-WUQINGFENG","吴清风","遮天","E6","",[0.1679,0.0379,0.66,0.495],[0.1609,0.0444,0.66,0.495]],["韩长老·遮天","CHAR-HANZHANGLAO","韩长老","遮天","E6","",[0.1693,0.0189,0.66,0.495],[0.1656,0.0377,0.66,0.495]],["韩飞羽·遮天","CHAR-HANFEIYU","韩飞羽","遮天","E6","",[0.1668,0.0736,0.66,0.495],[0.1839,0.096,0.66,0.495]],["薇薇·遮天","CHAR-WEIWEI","薇薇","遮天","E6","",[0.1589,0.0778,0.66,0.495],[0.1711,0.0777,0.66,0.495]],["李小曼·遮天","CHAR-LIXIAOMAN","李小曼","遮天","E6","",[0.165,0.0597,0.66,0.495],[0.1777,0.0679,0.66,0.495]],["张文昌·遮天","CHAR-ZHANGWENCHANG","张文昌","遮天","E6","",[0.1833,0.0642,0.66,0.495],[0.1878,0.11,0.6163,0.4622]],["柳依依·遮天","CHAR-LIUYIYI","柳依依","遮天","E6","",[0.1682,0.0967,0.66,0.495],[0.1572,0.1009,0.66,0.495]],["周毅·遮天","CHAR-ZHOUYI","周毅","遮天","E6","",[0.2019,0.1035,0.66,0.495],[0.1896,0.118,0.651,0.4883]],["林佳·遮天","CHAR-LINJIA","林佳","遮天","E6","",[0.1742,0.0874,0.66,0.495],[0.1844,0.1111,0.66,0.495]],["王子文·遮天","CHAR-WANGZIWEN","王子文","遮天","E6","",[0.1692,0.0886,0.66,0.495],[0.1694,0.0909,0.66,0.495]],["凯德·遮天","CHAR-KAIDE","凯德","遮天","E6","",[0.1639,0.0566,0.66,0.495],[0.1612,0.0643,0.66,0.495]],["鳄祖·遮天","CHAR-EZU","鳄祖","遮天","E6","",[0.1593,0.0736,0.68,0.51],[0.1536,0.0934,0.68,0.51]],["妖月空·遮天","CHAR-YAOYUEKONG","妖月空","遮天","E6","",[0.1789,0.0655,0.66,0.495],[0.1981,0.0936,0.6424,0.4818]],["姬碧月·遮天","CHAR-JIBIYUE","姬碧月","遮天","E6","",[0.152,0.0343,0.66,0.495],[0.1611,0.0341,0.66,0.495]],["姬惠·遮天","CHAR-JIHUI","姬惠","遮天","E6","",[0.1715,0.05,0.66,0.495],[0.1738,0.0608,0.66,0.495]],["姬海月·遮天","CHAR-JIHAIYUE","姬海月","遮天","E6","",[0.1742,0.0537,0.66,0.495],[0.1843,0.0521,0.6424,0.4818]],["姬成道·遮天","CHAR-JICHENGDAO","姬成道","遮天","E6","",[0.1841,0.0249,0.66,0.495],[0.1622,0.0365,0.66,0.495]],["姬子·遮天","CHAR-JIZI","姬子","遮天","E6","",[0.1899,0.0584,0.66,0.495],[0.1932,0.0705,0.625,0.4688]],["欧阳晔·遮天","CHAR-OUYANGYE","欧阳晔","遮天","E6","",[0.1686,0.0508,0.66,0.495],[0.1766,0.049,0.66,0.495]],["柳寇·遮天","CHAR-LIUKOU","柳寇","遮天","E6","",[0.2057,0.1368,0.62,0.465],[0.2107,0.1368,0.62,0.465]],["柳枫·遮天","CHAR-LIUFENG","柳枫","遮天","E6","",[0.188,0.0505,0.66,0.495],[0.1518,0.0529,0.66,0.495]],["吴道·遮天","CHAR-WUDAO","吴道","遮天","E6","",[0.2107,0.0274,0.66,0.495],[0.1741,0.0633,0.66,0.495]],["李恒·遮天","CHAR-LIHENG","李恒","遮天","E6","",[0.1961,0.039,0.66,0.495],[0.1884,0.0561,0.66,0.495]],["姜义·遮天","CHAR-JIANGYI","姜义","遮天","E6","",[0.1699,0.0335,0.66,0.495],[0.1687,0.0631,0.66,0.495]],["姜逸晨·遮天","CHAR-JIANGYICHEN","姜逸晨","遮天","E6","",[0.1644,0.0529,0.6337,0.4753],[0.1624,0.0451,0.66,0.495]],["姜采萱·遮天","CHAR-JIANGCAIXUAN","姜采萱","遮天","E6","",[0.1736,0.0561,0.66,0.495],[0.1831,0.0671,0.66,0.495]],["姜汉忠·遮天","CHAR-JIANGHANZHONG","姜汉忠","遮天","E6","",[0.1725,0.0392,0.66,0.495],[0.1832,0.0577,0.66,0.495]],["杨怡·遮天","CHAR-YANGYI","杨怡","遮天","E6","",[0.1809,0.0619,0.66,0.495],[0.17,0.0653,0.66,0.495]],["大夏皇主·遮天","CHAR-DAXIAHUANGZHU","大夏皇主","遮天","E6","",[0.1816,0.0133,0.66,0.495],[0.171,0.0404,0.66,0.495]],["九黎皇主·遮天","CHAR-JIULIHUANGZHU","九黎皇主","遮天","E6","",[0.1698,0.0441,0.66,0.495],[0.1662,0.0477,0.66,0.495]],["古华皇主·遮天","CHAR-GUHUAHUANGZHU","古华皇主","遮天","E6","",[0.1881,0.041,0.66,0.495],[0.1571,0.0382,0.66,0.495]],["奇士府老府主·遮天","CHAR-QISHIFUZHU","奇士府老府主","遮天","E6","",[0.1688,0.0418,0.66,0.495],[0.1604,0.0406,0.66,0.495]],["王冲霄·遮天","CHAR-WANGCHONGXIAO","王冲霄","遮天","E6","",[0.2006,0.0931,0.5816,0.4362],[0.2147,0.1076,0.5816,0.4362]],["伊轻舞·遮天","CHAR-YIQINGWU","伊轻舞","遮天","E6","",[0.1692,0.0628,0.66,0.495],[0.1729,0.0606,0.66,0.495]],["金赤霄·遮天","CHAR-JINCHIXIAO","金赤霄","遮天","E6","",[0.1558,0.049,0.66,0.495],[0.1695,0.0812,0.66,0.495]],["雷勃·遮天","CHAR-LEIBO","雷勃","遮天","E6","",[0.1904,0.0753,0.66,0.495],[0.1818,0.1022,0.66,0.495]],["龙马·遮天","CHAR-LONGMA","龙马","遮天","E6","",[0.1557,0.068,0.68,0.51],[0.129,0.0819,0.68,0.51]],["小松·遮天","CHAR-XIAOSONG","小松","遮天","E6","",[0.1649,0.0601,0.68,0.51],[0.1593,0.054,0.68,0.51]],["花花·遮天","CHAR-HUAHUA","花花","遮天","E6","",[0.1538,0.0056,0.66,0.495],[0.1582,0,0.66,0.495]],["叶依水·遮天","CHAR-YEYISHUI","叶依水","遮天","E6","",[0.177,0.0676,0.651,0.4883],[0.2043,0.0961,0.6076,0.4557]],["小紫·遮天","CHAR-XIAOZI","小紫","遮天","E6","",[0.2007,0.0731,0.66,0.495],[0.178,0.0761,0.66,0.495]],["晨溪·遮天","CHAR-CHENXI","晨溪","遮天","E6","",[0.1756,0.0153,0.66,0.495],[0.16,0.0347,0.66,0.495]],["寇晓晓·遮天","CHAR-KOUXIAOXIAO","寇晓晓","遮天","E6","",[0.1841,0.0556,0.66,0.495],[0.1743,0.0658,0.66,0.495]],["乌鸦道人·遮天","CHAR-WUYADAOREN","乌鸦道人","遮天","E6","",[0.1466,0.0223,0.66,0.495],[0.2463,0.0833,0.66,0.495]],["神蚕道人·遮天","CHAR-SHENCANDAOREN","神蚕道人","遮天","E6","",[0.1797,0.0585,0.66,0.495],[0.1631,0.0613,0.66,0.495]],["源神·遮天","CHAR-YUANSHEN","源神","遮天","E6","",[0.1601,0.0786,0.68,0.51],[0.1506,0.0992,0.68,0.51]],["源鬼·遮天","CHAR-YUANGUI","源鬼","遮天","E6","",[0.1552,0.0494,0.68,0.51],[0.1475,0.1005,0.68,0.51]],["不死道人·遮天","CHAR-BUSIDAOREN","不死道人","遮天","E6","",[0.1822,0.0489,0.66,0.495],[0.214,0.1099,0.5816,0.4362]],["神墟之主·遮天","CHAR-SHENXUZHU","神墟之主","遮天","E6","",[0.1975,0.1368,0.62,0.465],[0.1777,0.1368,0.62,0.465]],["浑拓大圣·遮天","CHAR-HUNTUO","浑拓大圣","遮天","E6","",[0.1889,0.0518,0.66,0.495],[0.1639,0.0403,0.66,0.495]],["霸王·遮天","CHAR-BAWANG","霸王","遮天","E6","",[0.1472,0.0728,0.66,0.495],[0.2506,0.1157,0.5,0.375]],["莘岚·遮天","CHAR-SHENLAN","莘岚","遮天","E6","",[0.1936,0.0697,0.66,0.495],[0.1685,0.0676,0.66,0.495]],["宁飞·遮天","CHAR-NINGFEI","宁飞","遮天","E6","",[0.1514,0.0864,0.651,0.4883],[0.1818,0.0875,0.6424,0.4818]],["向宇飞·遮天","CHAR-XIANGYUFEI","向宇飞","遮天","E6","",[0.1841,0.0672,0.66,0.495],[0.1728,0.0773,0.66,0.495]],["砍柴老人·遮天","CHAR-KANCHAI","砍柴老人","遮天","E6","",[0.2042,0.0398,0.66,0.495],[0.1691,0.0584,0.66,0.495]],["石昊·乱古·石村奶娃","CHAR-SHIHao","石昊","乱古","E2","石村奶娃",[0.1971,0.0989,0.66,0.495],[0.1712,0.0969,0.66,0.495]],["石昊·乱古·少年荒","CHAR-SHIHao","石昊","乱古","E2","少年荒",[0.1851,0.0768,0.66,0.495],[0.1741,0.0923,0.6597,0.4948]],["石昊·乱古·独断万古荒天帝","CHAR-SHIHao","石昊","乱古","E2","独断万古荒天帝",[0.2185,0.1368,0.62,0.465],[0.2104,0.1368,0.62,0.465]],["柳神·乱古·焦黑古柳嫩枝","CHAR-LIUSHEN","柳神","乱古","E2","焦黑古柳嫩枝",[0.092,0.0828,0.68,0.51],[0.1454,0.1152,0.68,0.51]],["火灵儿·乱古·火国公主","CHAR-HUOLINGER","火灵儿","乱古","E2","火国公主",[0.1634,0.0767,0.66,0.495],[0.1836,0.083,0.66,0.495]],["火灵儿·乱古·火桑采桑女","CHAR-HUOLINGER","火灵儿","乱古","E2","火桑采桑女",[0.1788,0.0497,0.66,0.495],[0.1908,0.0615,0.66,0.495]],["云曦·乱古","CHAR-YUNXI","云曦","乱古","E2","",[0.2025,0.0836,0.66,0.495],[0.2016,0.0787,0.66,0.495]],["清漪·乱古","CHAR-YUECHAN","清漪","乱古","E2","",[0.175,0.0702,0.66,0.495],[0.1524,0.0863,0.66,0.495]],["月婵·乱古","CHAR-YUECHAN-MAIN","月婵","乱古","E2","",[0.1718,0.048,0.66,0.495],[0.1695,0.0353,0.66,0.495]],["魔女·乱古","CHAR-MONV","魔女","乱古","E2","",[0.1949,0.0618,0.66,0.495],[0.182,0.0818,0.66,0.495]],["孟天正·乱古","CHAR-MENGTIANZHENG","孟天正","乱古","E2","",[0.1787,0.0308,0.66,0.495],[0.1534,0.0511,0.66,0.495]],["曹雨生·乱古","CHAR-CAOYUSHENG","曹雨生","乱古","E2","",[0.1666,0.0729,0.66,0.495],[0.1687,0.0806,0.66,0.495]],["石毅·乱古","CHAR-SHIYI","石毅","乱古","E2","",[0.1695,0.0777,0.66,0.495],[0.1941,0.0833,0.625,0.4688]],["十冠王·乱古","CHAR-SHIGUANWANG","十冠王","乱古","E2","",[0.2031,0.0482,0.66,0.495],[0.2047,0.0837,0.66,0.495]],["谪仙·乱古","CHAR-ZHEXIAN","谪仙","乱古","E2","",[0.189,0.0904,0.66,0.495],[0.1899,0.0915,0.66,0.495]],["安澜·乱古","CHAR-ANLAN","安澜","乱古","E2","",[0.1803,0.0639,0.66,0.495],[0.165,0.0484,0.66,0.495]],["黑暗柳神·乱古","CHAR-DARK-LIUSHEN","黑暗柳神","乱古","E2","",[0.1824,0.039,0.66,0.495],[0.2173,0.0606,0.66,0.495]],["盘王·乱古","CHAR-PANWANG","盘王","乱古","E2","",[0.1832,0.0425,0.66,0.495],[0.1523,0.0408,0.66,0.495]],["尸骸仙帝·乱古","CHAR-SHIHAIDI","尸骸仙帝","乱古","E2","",[0.0948,0.0482,0.66,0.495],[0.1568,0.0378,0.66,0.495]],["石子陵·乱古","CHAR-SHIZILING","石子陵","乱古","E2","",[0.1906,0.065,0.66,0.495],[0.2139,0.095,0.5816,0.4362]],["秦怡宁·乱古","CHAR-QINYINING","秦怡宁","乱古","E2","",[0.1766,0.0613,0.66,0.495],[0.1722,0.0618,0.66,0.495]],["秦昊·乱古","CHAR-QINHAO","秦昊","乱古","E2","",[0.1668,0.0796,0.66,0.495],[0.1733,0.0939,0.66,0.495]],["小石头·乱古","CHAR-XIAOSHITOU","小石头","乱古","E2","",[0.1873,0.0668,0.66,0.495],[0.17,0.0802,0.66,0.495]],["天角蚁·乱古","CHAR-TIANJIAOYI","天角蚁","乱古","E2","",[0.1566,0.0363,0.68,0.51],[0.2507,0.1132,0.68,0.51]],["打神石·乱古","CHAR-DASHENSHI","打神石","乱古","E2","",[0.1445,0.1779,0.68,0.51],[0.14,0.2186,0.68,0.51]],["皇蝶·乱古","CHAR-HUANGDIE","皇蝶","乱古","E2","",[0.1586,0.1152,0.68,0.51],[0.1578,0.1498,0.68,0.51]],["小塔·乱古","CHAR-XIAOTA","小塔","乱古","E2","",[0.1523,0.1152,0.68,0.51],[0.1564,0.1058,0.68,0.51]],["毛球·乱古","CHAR-MAOQIU","毛球","乱古","E2","",[0.1477,0.0969,0.68,0.51],[0.147,0.1152,0.68,0.51]],["小红·乱古","CHAR-XIAOHONG","小红","乱古","E2","",[0.1383,0.0768,0.68,0.51],[0.1277,0.1046,0.68,0.51]],["重瞳女·乱古","CHAR-CHONGTONGNV","重瞳女","乱古","E2","",[0.2139,0.1368,0.62,0.465],[0.1851,0.136,0.62,0.465]],["海神后人·乱古","CHAR-HAISHEN","海神后人","乱古","E2","",[0.1527,0.045,0.66,0.495],[0.1729,0.0431,0.66,0.495]],["慕炎·乱古","CHAR-MUYAN","慕炎","乱古","E2","",[0.1835,0.0407,0.66,0.495],[0.1562,0.0523,0.66,0.495]],["夏幽雨·乱古","CHAR-XIAYOUYU","夏幽雨","乱古","E2","",[0.1672,0.0631,0.66,0.495],[0.1628,0.079,0.66,0.495]],["女战神·乱古","CHAR-NVZHANSHEN","女战神","乱古","E2","",[0.1604,0.0627,0.66,0.495],[0.1462,0.0695,0.66,0.495]],["不老天尊·乱古","CHAR-BULAOTIANZUN","不老天尊","乱古","E2","",[0.217,0.0118,0.66,0.495],[0.1413,0.0271,0.66,0.495]],["秦长生·乱古","CHAR-QINCHANGSHENG","秦长生","乱古","E2","",[0.1415,0.0322,0.66,0.495],[0.1817,0.026,0.66,0.495]],["齐道临·乱古","CHAR-QIDAOLIN","齐道临","乱古","E2","",[0.2245,0.0542,0.66,0.495],[0.1649,0.0631,0.66,0.495]],["帝冲·乱古","CHAR-DICHONG","帝冲","乱古","E2","",[0.179,0.0725,0.66,0.495],[0.1638,0.0427,0.66,0.495]],["宁川·乱古","CHAR-NINGCHUAN","宁川","乱古","E2","",[0.1532,0.046,0.66,0.495],[0.1657,0.0348,0.66,0.495]],["钧道·乱古","CHAR-JUNDAO","钧道","乱古","E2","",[0.2144,0.0649,0.6163,0.4622],[0.1679,0.0356,0.6597,0.4948]],["孤剑云·乱古","CHAR-GUJIANYUN","孤剑云","乱古","E2","",[0.2241,0.066,0.66,0.495],[0.1698,0.0303,0.66,0.495]],["小天王·乱古","CHAR-XIAOTIANWANG","小天王","乱古","E2","",[0.144,0.0867,0.66,0.495],[0.1671,0.0782,0.66,0.495]],["大须陀·乱古","CHAR-DAXUTUO","大须陀","乱古","E2","",[0.1625,0.0429,0.66,0.495],[0.2134,0.0652,0.5642,0.4232]],["王曦·乱古","CHAR-WANGXI","王曦","乱古","E2","",[0.1732,0.0611,0.66,0.495],[0.1714,0.0537,0.66,0.495]],["邀月公主·乱古","CHAR-YAOYUE","邀月公主","乱古","E2","",[0.1607,0.0548,0.66,0.495],[0.1701,0.0609,0.66,0.495]],["绿陀·乱古","CHAR-LVTUO","绿陀","乱古","E2","",[0.183,0.0612,0.66,0.495],[0.1838,0.0765,0.66,0.495]],["王长生·乱古","CHAR-WANGCHANGSHENG","王长生","乱古","E2","",[0.2031,0.0341,0.66,0.495],[0.1806,0.0581,0.6337,0.4753]],["金太君·乱古","CHAR-JINTAIJUN","金太君","乱古","E2","",[0.173,0.0112,0.66,0.495],[0.1611,0.0242,0.66,0.495]],["残仙·乱古","CHAR-CANXIAN","残仙","乱古","E2","",[0.2203,0.0275,0.66,0.495],[0.1501,0.056,0.66,0.495]],["三藏·乱古","CHAR-SANZANG","三藏","乱古","E2","",[0.1599,0.0616,0.66,0.495],[0.1523,0.0626,0.66,0.495]],["神冥·乱古","CHAR-SHENMING","神冥","乱古","E2","",[0.2015,0.0549,0.66,0.495],[0.1771,0.0583,0.66,0.495]],["赤龙·乱古","CHAR-CHILONG","赤龙","乱古","E2","",[0.1937,0.0781,0.66,0.495],[0.1978,0.0688,0.66,0.495]],["太阴玉兔·乱古","CHAR-YUTU","太阴玉兔","乱古","E2","",[0.1592,0.0242,0.66,0.495],[0.1477,0.0387,0.66,0.495]],["俞陀·乱古","CHAR-YUTUO","俞陀","乱古","E2","",[0.1554,0.037,0.66,0.495],[0.1268,0.0404,0.66,0.495]],["昆谛·乱古","CHAR-KUNDI","昆谛","乱古","E2","",[0.1753,0.0393,0.66,0.495],[0.1661,0.0369,0.66,0.495]],["鹤无双·乱古","CHAR-HEWUSHUANG","鹤无双","乱古","E2","",[0.1799,0.0444,0.66,0.495],[0.1614,0.0524,0.66,0.495]],["赤王·乱古","CHAR-CHIWANG","赤王","乱古","E2","",[0.1565,0.0707,0.68,0.51],[0.148,0.0905,0.68,0.51]],["无殇·乱古","CHAR-WUSHANG","无殇","乱古","E2","",[0.214,0.0234,0.66,0.495],[0.1663,0.0632,0.66,0.495]],["天下第二·乱古","CHAR-TIANXIADIER","天下第二","乱古","E2","",[0.1527,0.0415,0.66,0.495],[0.1839,0.061,0.66,0.495]],["鸟爷·乱古","CHAR-NIAOYE","鸟爷","乱古","E2","",[0.1707,0.0268,0.66,0.495],[0.1629,0.0324,0.66,0.495]],["禁区之主·乱古","CHAR-JINQUZHU","禁区之主","乱古","E2","",[0.1642,0.0701,0.66,0.495],[0.1699,0.0725,0.66,0.495]],["石云峰·乱古","CHAR-SHIYUNFENG","石云峰","乱古","E2","",[0.1534,0.0483,0.66,0.495],[0.1497,0.0457,0.66,0.495]],["石林虎·乱古","CHAR-SHILINHU","石林虎","乱古","E2","",[0.184,0.0737,0.66,0.495],[0.1849,0.101,0.66,0.495]],["石飞蛟·乱古","CHAR-SHIFEIJIAO","石飞蛟","乱古","E2","",[0.1528,0.0766,0.66,0.495],[0.1541,0.1031,0.66,0.495]],["石清风·乱古","CHAR-SHIQINGFENG","石清风","乱古","E2","",[0.2006,0.0924,0.66,0.495],[0.1679,0.0918,0.66,0.495]],["大红鸟·乱古","CHAR-DAHONGNIAO","大红鸟","乱古","E2","",[0.1337,0.0724,0.68,0.51],[0.1064,0.069,0.68,0.51]],["九头狮子·乱古","CHAR-JIUTOUSHI","九头狮子","乱古","E2","",[0.156,0.0703,0.68,0.51],[0.1571,0.0954,0.68,0.51]],["穆青·乱古","CHAR-MUQING","穆青","乱古","E2","",[0.1686,0.0733,0.66,0.495],[0.2308,0.1156,0.5469,0.4102]],["雨紫陌·乱古","CHAR-YUZIMO","雨紫陌","乱古","E2","",[0.2063,0.0111,0.66,0.495],[0.1893,0.0191,0.66,0.495]],["雨王·乱古","CHAR-YUWANG","雨王","乱古","E2","",[0.1674,0.0442,0.66,0.495],[0.1611,0.0549,0.66,0.495]],["武王·乱古","CHAR-WUWANG","武王","乱古","E2","",[0.1985,0.0478,0.66,0.495],[0.1941,0.069,0.66,0.495]],["石渊·乱古","CHAR-SHIYUAN","石渊","乱古","E2","",[0.207,0.0577,0.66,0.495],[0.189,0.0743,0.66,0.495]],["卓云长老·乱古","CHAR-ZHUOYUN","卓云长老","乱古","E2","",[0.1974,0.0453,0.66,0.495],[0.1811,0.063,0.66,0.495]],["熊飞·乱古","CHAR-XIONGFEI","熊飞","乱古","E2","",[0.1982,0.0541,0.66,0.495],[0.1749,0.0725,0.66,0.495]],["补天阁主·乱古","CHAR-BUTIANGEZHU","补天阁主","乱古","E2","",[0.1955,0.0375,0.66,0.495],[0.1847,0.0533,0.66,0.495]],["鲲鹏子·乱古","CHAR-KUNPENGZI","鲲鹏子","乱古","E2","",[0.1782,0.0391,0.66,0.495],[0.1672,0.0566,0.66,0.495]],["韩天·乱古","CHAR-HANTIAN","韩天","乱古","E2","",[0.18,0.0693,0.66,0.495],[0.2679,0.1516,0.5208,0.3906]],["火皇·乱古","CHAR-HUOHUANG","火皇","乱古","E2","",[0.2376,0.0909,0.5035,0.3776],[0.1451,0.0492,0.6424,0.4818]],["鹏九·乱古","CHAR-PENGJIU","鹏九","乱古","E2","",[0.2437,0.0927,0.5295,0.3971],[0.2474,0.1246,0.5,0.375]],["域使·乱古","CHAR-YUSHI","域使","乱古","E2","",[0.18,0.1063,0.62,0.465],[0.1928,0.1368,0.62,0.465]],["黄羽·乱古","CHAR-HUANGYU","黄羽","乱古","E2","",[0.1497,0.0647,0.68,0.51],[0.1462,0.0817,0.68,0.51]],["银坤·乱古","CHAR-YINKUN","银坤","乱古","E2","",[0.1513,0.0859,0.62,0.465],[0.1541,0.0957,0.62,0.465]],["元青·乱古","CHAR-YUANQING","元青","乱古","E2","",[0.1731,0.0279,0.6424,0.4818],[0.1576,0.0298,0.66,0.495]],["幽宇·乱古","CHAR-YOUYU","幽宇","乱古","E2","",[0.1866,0.0892,0.66,0.495],[0.171,0.0863,0.66,0.495]],["栖霞·乱古","CHAR-QIXIA","栖霞","乱古","E2","",[0.1748,0.0299,0.66,0.495],[0.1606,0.0265,0.66,0.495]],["曼珠沙华·乱古","CHAR-MANZHUSHAHUA","曼珠沙华","乱古","E2","",[0.1999,0.0681,0.66,0.495],[0.1826,0.0828,0.66,0.495]],["凤舞·乱古","CHAR-FENGWU","凤舞","乱古","E2","",[0.1509,0.0689,0.66,0.495],[0.1691,0.0777,0.66,0.495]],["蓝一尘·乱古","CHAR-LANYICHEN","蓝一尘","乱古","E2","",[0.1713,0.0078,0.66,0.495],[0.1617,0,0.651,0.4883]],["洛道·乱古","CHAR-LUODAO","洛道","乱古","E2","",[0.1552,0.0645,0.66,0.495],[0.1481,0.0883,0.66,0.495]],["路易·乱古","CHAR-LUYI","路易","乱古","E2","",[0.1877,0.0415,0.66,0.495],[0.2036,0.1066,0.66,0.495]],["冥子·乱古","CHAR-MINGZI","冥子","乱古","E2","",[0.1397,0.042,0.6597,0.4948],[0.2161,0.099,0.5729,0.4297]],["藤一·乱古","CHAR-TENGYI","藤一","乱古","E2","",[0.203,0.0735,0.66,0.495],[0.1516,0.0819,0.66,0.495]],["二秃子·乱古","CHAR-ERTUZI","二秃子","乱古","E2","",[0.1222,0.0789,0.68,0.51],[0.1132,0.0943,0.68,0.51]],["孔雀神主·乱古","CHAR-KONGQUESHENZHU","孔雀神主","乱古","E2","",[0.1687,0.0689,0.68,0.51],[0.1586,0.0923,0.68,0.51]],["精璧大爷·乱古","CHAR-JINGBIDAYE","精璧大爷","乱古","E2","",[0.2031,0.041,0.66,0.495],[0.1753,0.0444,0.66,0.495]],["风行天·乱古","CHAR-FENGXINGTIAN","风行天","乱古","E2","",[0.169,0.0647,0.66,0.495],[0.171,0.0627,0.66,0.495]],["莫道·乱古","CHAR-MODAO","莫道","乱古","E2","",[0.1928,0.0856,0.6597,0.4948],[0.1624,0.0925,0.66,0.495]],["堕神子·乱古","CHAR-DUOSHENZI","堕神子","乱古","E2","",[0.1674,0.0596,0.66,0.495],[0.1696,0.0682,0.66,0.495]],["紫日天君·乱古","CHAR-ZIRITIANJUN","紫日天君","乱古","E2","",[0.1697,0.0325,0.66,0.495],[0.1743,0.0128,0.66,0.495]],["蓝仙·乱古","CHAR-LANXIAN","蓝仙","乱古","E2","",[0.1704,0.0746,0.66,0.495],[0.1466,0.0609,0.66,0.495]],["独孤云·乱古","CHAR-DUGUYUN","独孤云","乱古","E2","",[0.2066,0.0981,0.66,0.495],[0.192,0.1144,0.66,0.495]],["卫家四凰·乱古","CHAR-WEIJIAHUANG","卫家四凰","乱古","E2","",[0.1763,0.0409,0.66,0.495],[0.1533,0.0544,0.66,0.495]],["王十·乱古","CHAR-WANGSHI","王十","乱古","E2","",[0.1879,0.1172,0.6076,0.4557],[0.1911,0.0997,0.6163,0.4622]],["金展·乱古","CHAR-JINZHAN","金展","乱古","E2","",[0.1453,0.0624,0.66,0.495],[0.1745,0.0798,0.66,0.495]],["赤蒙泓·乱古","CHAR-CHIMENGHONG","赤蒙泓","乱古","E2","",[0.2096,0.0582,0.66,0.495],[0.1726,0.0902,0.66,0.495]],["帝昆·乱古","CHAR-DIKUN","帝昆","乱古","E2","",[0.3047,0.0777,0.5,0.375],[0.1931,0.0671,0.6076,0.4557]],["蒲魔王·乱古","CHAR-PUMOWANG","蒲魔王","乱古","E2","",[0.1912,0.0495,0.66,0.495],[0.1777,0.0819,0.66,0.495]],["混元仙王·乱古","CHAR-HUNYUANXIANWANG","混元仙王","乱古","E2","",[0.2047,0.0491,0.66,0.495],[0.1764,0.0813,0.66,0.495]],["仙金道人·乱古","CHAR-XIANJINDAOREN","仙金道人","乱古","E2","",[0.1506,0.1018,0.68,0.51],[0.1333,0.1152,0.68,0.51]],["敖晟·乱古","CHAR-AOSHENG","敖晟","乱古","E2","",[0.1416,0.0488,0.66,0.495],[0.1668,0.0209,0.66,0.495]],["太始·乱古","CHAR-TAISHI","太始","乱古","E2","",[0.1533,0.0465,0.66,0.495],[0.1757,0.0565,0.66,0.495]],["元初·乱古","CHAR-YUANCHU","元初","乱古","E2","",[0.1962,0.0355,0.6597,0.4948],[0.1862,0.0467,0.651,0.4883]],["水晶头骨·乱古","CHAR-SHUIJINGTOUGU","水晶头骨","乱古","E2","",[0.1584,0.0839,0.68,0.51],[0.155,0.0699,0.68,0.51]],["楚风·圣墟·地球少年","CHAR-CHUFENG","楚风","圣墟","E8","地球少年",[0.159,0.0424,0.66,0.495],[0.1681,0.0579,0.6597,0.4948]],["楚风·圣墟·阳间曹德","CHAR-CHUFENG","楚风","圣墟","E8","阳间曹德",[0.1787,0.0691,0.66,0.495],[0.1944,0.0854,0.66,0.495]],["楚风·圣墟·楚天帝","CHAR-CHUFENG","楚风","圣墟","E8","楚天帝",[0.1794,0.0768,0.66,0.495],[0.2435,0.1306,0.5295,0.3971]],["妖妖·圣墟·上古天女","CHAR-YAOYAO","妖妖","圣墟","E8","上古天女",[0.1492,0.0697,0.66,0.495],[0.1639,0.0683,0.66,0.495]],["林诺依·圣墟","CHAR-LINNUOYI","林诺依","圣墟","E8","",[0.1501,0.0636,0.66,0.495],[0.1608,0.0647,0.66,0.495]],["周曦·圣墟","CHAR-ZHOUXI","周曦","圣墟","E8","",[0.1607,0.058,0.66,0.495],[0.1673,0.0586,0.66,0.495]],["九道一·圣墟","CHAR-JIUDAOYI","九道一","圣墟","E8","",[0.2445,0.0234,0.66,0.495],[0.1944,0.0556,0.66,0.495]],["狗皇·圣墟","CHAR-HEIHUANG","狗皇","圣墟","E8","",[0.1577,0.0696,0.68,0.51],[0.1478,0.0609,0.68,0.51]],["腐尸·圣墟","CHAR-CAOYUSHENG","腐尸","圣墟","E8","",[0.1119,0.0068,0.66,0.495],[0.1542,0.0422,0.66,0.495]],["黄牛·圣墟","CHAR-HUANGNIU","黄牛","圣墟","E8","",[0.1582,0.1013,0.68,0.51],[0.151,0.0804,0.68,0.51]],["秦珞音·圣墟","CHAR-QINLUOYIN","秦珞音","圣墟","E8","",[0.1726,0.049,0.66,0.495],[0.1774,0.0682,0.66,0.495]],["映谪仙·圣墟","CHAR-YINGZHEXIAN","映谪仙","圣墟","E8","",[0.1428,0.0416,0.66,0.495],[0.1267,0.0346,0.66,0.495]],["太武·圣墟","CHAR-TAIWU","太武","圣墟","E8","",[0.1909,0.0345,0.66,0.495],[0.1624,0.0459,0.66,0.495]],["武疯子·圣墟","CHAR-WUFENGZI","武疯子","圣墟","E8","",[0.1782,0.0391,0.66,0.495],[0.1595,0.0455,0.66,0.495]],["黎龘·圣墟","CHAR-LIDA","黎龘","圣墟","E8","",[0.1517,0.0917,0.66,0.495],[0.1909,0.0887,0.66,0.495]],["大黑牛·圣墟","CHAR-DAHEINIU","大黑牛","圣墟","E8","",[0.1425,0.0243,0.68,0.51],[0.1538,0.1038,0.68,0.51]],["欧阳风·圣墟","CHAR-OUYANGFENG","欧阳风","圣墟","E8","",[0.1546,0.1094,0.68,0.51],[0.1512,0.1055,0.68,0.51]],["老驴·圣墟","CHAR-LAOLV","老驴","圣墟","E8","",[0.1198,0.0901,0.68,0.51],[0.141,0.0805,0.68,0.51]],["东北虎·圣墟","CHAR-DONGBEIHU","东北虎","圣墟","E8","",[0.1658,0.072,0.68,0.51],[0.155,0.1097,0.68,0.51]],["小道士·圣墟","CHAR-XIAODAOSHI","小道士","圣墟","E8","",[0.1759,0.0516,0.66,0.495],[0.1635,0.0462,0.66,0.495]],["映晓晓·圣墟","CHAR-YINGXIAOXIAO","映晓晓","圣墟","E8","",[0.1489,0.0218,0.66,0.495],[0.1575,0.0339,0.66,0.495]],["映无敌·圣墟","CHAR-YINGWUDI","映无敌","圣墟","E8","",[0.1931,0.0426,0.66,0.495],[0.1672,0.0458,0.66,0.495]],["楚致远·圣墟","CHAR-CHUZHIYUAN","楚致远","圣墟","E8","",[0.1619,0.0228,0.66,0.495],[0.1591,0.0408,0.66,0.495]],["王静·圣墟","CHAR-WANGJING","王静","圣墟","E8","",[0.1973,0.0783,0.66,0.495],[0.1908,0.0873,0.66,0.495]],["姜洛神·圣墟","CHAR-JIANGLUOSHEN","姜洛神","圣墟","E8","",[0.1788,0.0728,0.66,0.495],[0.166,0.0708,0.66,0.495]],["夏千语·圣墟","CHAR-XIAQIANYU","夏千语","圣墟","E8","",[0.1652,0.0918,0.66,0.495],[0.1583,0.087,0.66,0.495]],["陆通·圣墟","CHAR-LUTONG","陆通","圣墟","E8","",[0.1854,0.008,0.66,0.495],[0.1659,0.0268,0.66,0.495]],["魏恒·圣墟","CHAR-WEIHENG","魏恒","圣墟","E8","",[0.1552,0.0627,0.66,0.495],[0.1793,0.0814,0.66,0.495]],["钧驮·圣墟","CHAR-JUNTUO","钧驮","圣墟","E8","",[0.1932,0.033,0.66,0.495],[0.1765,0.0334,0.66,0.495]],["老古·圣墟","CHAR-LAOGU","老古","圣墟","E8","",[0.1674,0.0932,0.66,0.495],[0.1943,0.0977,0.66,0.495]],["周正德·圣墟","CHAR-ZHOUZHENGDE","周正德","圣墟","E8","",[0.2405,0.0699,0.5382,0.4036],[0.2464,0.112,0.5035,0.3776]],["浑弈·圣墟","CHAR-HUNYI","浑弈","圣墟","E8","",[0.1619,0.0519,0.66,0.495],[0.2494,0.1209,0.5208,0.3906]],["弥天·圣墟","CHAR-MITIAN","弥天","圣墟","E8","",[0.1475,0.0943,0.68,0.51],[0.1401,0.0999,0.68,0.51]],["弥清·圣墟","CHAR-MIQING","弥清","圣墟","E8","",[0.1569,0.074,0.66,0.495],[0.1634,0.0726,0.66,0.495]],["赤峰·圣墟","CHAR-CHIFENG","赤峰","圣墟","E8","",[0.1756,0.0525,0.66,0.495],[0.1874,0.0587,0.66,0.495]],["莫风·圣墟","CHAR-MOFENG","莫风","圣墟","E8","",[0.1778,0.0407,0.66,0.495],[0.1853,0.0459,0.66,0.495]],["恒王·圣墟","CHAR-HENGWANG","恒王","圣墟","E8","",[0.1866,0.0309,0.66,0.495],[0.1686,0.0438,0.66,0.495]],["洛天仙·圣墟","CHAR-LUOTIANXIAN","洛天仙","圣墟","E8","",[0.1827,0.0563,0.66,0.495],[0.1756,0.0529,0.66,0.495]],["帝骨哥·圣墟","CHAR-DIGUGE","帝骨哥","圣墟","E8","",[0.2196,0.1014,0.66,0.495],[0.1853,0.1045,0.66,0.495]],["道陵·圣墟","CHAR-DAOLING","道陵","圣墟","E8","",[0.1891,0.0167,0.66,0.495],[0.1629,0.0534,0.66,0.495]],["魔祖·圣墟","CHAR-MOZU","魔祖","圣墟","E8","",[0.1614,0.0713,0.66,0.495],[0.1924,0.0966,0.66,0.495]],["白鸦·圣墟","CHAR-BAIYA","白鸦","圣墟","E8","",[0.1326,0.0951,0.68,0.51],[0.1453,0.1152,0.68,0.51]],["魂河无上·圣墟","CHAR-HUNHEWUSHANG","魂河无上","圣墟","E8","",[0.1918,0.1339,0.62,0.465],[0.1885,0.1368,0.62,0.465]],["古地府主事·圣墟","CHAR-GUDIFUZHU","古地府主事","圣墟","E8","",[0.1797,0.1368,0.62,0.465],[0.185,0.1368,0.62,0.465]],["四极浮土巨头·圣墟","CHAR-SIJIJUTOU","四极浮土巨头","圣墟","E8","",[0.2041,0.1337,0.62,0.465],[0.181,0.1368,0.62,0.465]],["堕落道祖·圣墟","CHAR-DUOLUODAOZU","堕落道祖","圣墟","E8","",[0.1376,0.0432,0.66,0.495],[0.1464,0.047,0.66,0.495]],["高原六大始祖·圣墟","CHAR-LIUSHIZU","高原六大始祖","圣墟","E8","",[0.1856,0.1368,0.62,0.465],[0.1899,0.1368,0.62,0.465]],["苍狼王·圣墟","CHAR-CANGLANGWANG","苍狼王","圣墟","E8","",[0.1331,0.0931,0.68,0.51],[0.1334,0.1044,0.68,0.51]],["银翅天神·圣墟","CHAR-YINCHITIANSHEN","银翅天神","圣墟","E8","",[0.1437,0.0474,0.66,0.495],[0.1637,0.0468,0.66,0.495]],["金刚·圣墟","CHAR-JINGANG","金刚","圣墟","E8","",[0.1656,0.07,0.66,0.495],[0.1698,0.0683,0.6597,0.4948]],["白蛇·圣墟","CHAR-BAISHE","白蛇","圣墟","E8","",[0.1474,0.0727,0.68,0.51],[0.1469,0.081,0.68,0.51]],["卢诗韵·圣墟","CHAR-LUSHIYUN","卢诗韵","圣墟","E8","",[0.1529,0.071,0.66,0.495],[0.1564,0.0811,0.66,0.495]],["陈洛言·圣墟","CHAR-CHENLUOYAN","陈洛言","圣墟","E8","",[0.2101,0.0434,0.6337,0.4753],[0.2378,0.0899,0.5382,0.4036]],["熊坤·圣墟","CHAR-XIONGKUN","熊坤","圣墟","E8","",[0.1628,0.0736,0.66,0.495],[0.1756,0.0864,0.66,0.495]],["胡生·圣墟","CHAR-HUSHENG","胡生","圣墟","E8","",[0.1755,0.0411,0.66,0.495],[0.1712,0.0323,0.66,0.495]],["龙大宇·圣墟","CHAR-LONGDAYU","龙大宇","圣墟","E8","",[0.1507,0.0476,0.68,0.51],[0.1467,0.0719,0.68,0.51]],["罗世荣·圣墟","CHAR-LUOSHIRONG","罗世荣","圣墟","E8","",[0.1872,0.0433,0.66,0.495],[0.1713,0.0476,0.66,0.495]],["元世成·圣墟","CHAR-YUANSHICHENG","元世成","圣墟","E8","",[0.1486,0.0873,0.66,0.495],[0.1802,0.0814,0.66,0.495]],["元媛·圣墟","CHAR-YUANYUAN","元媛","圣墟","E8","",[0.184,0.0774,0.66,0.495],[0.1647,0.0898,0.66,0.495]],["齐嵘·圣墟","CHAR-QIRONG","齐嵘","圣墟","E8","",[0.1511,0.0496,0.66,0.495],[0.1478,0.0608,0.66,0.495]],["弥鸿·圣墟","CHAR-MIHONG","弥鸿","圣墟","E8","",[0.1336,0.083,0.68,0.51],[0.1587,0.1108,0.68,0.51]],["萧遥·圣墟","CHAR-XIAOYAO-SX","萧遥","圣墟","E8","",[0.1575,0.088,0.66,0.495],[0.1836,0.0871,0.66,0.495]],["清音·圣墟","CHAR-QINGYIN","清音","圣墟","E8","",[0.1833,0.0752,0.66,0.495],[0.1838,0.0908,0.66,0.495]],["明叔·圣墟","CHAR-MINGSHU","明叔","圣墟","E8","",[0.184,0.0455,0.66,0.495],[0.1642,0.0688,0.66,0.495]],["周尚·圣墟","CHAR-ZHOUSHANG","周尚","圣墟","E8","",[0.1595,0.0475,0.66,0.495],[0.193,0.0668,0.66,0.495]],["羽尚·圣墟","CHAR-YUSHANG","羽尚","圣墟","E8","",[0.1545,0.031,0.66,0.495],[0.1553,0.0358,0.66,0.495]],["蚕皇·圣墟","CHAR-CANHUANG","蚕皇","圣墟","E8","",[0.1857,0.0452,0.66,0.495],[0.1553,0.0439,0.66,0.495]],["古青·圣墟","CHAR-GUQING","古青","圣墟","E8","",[0.191,0.0348,0.6163,0.4622],[0.1734,0.0681,0.651,0.4883]],["沅族准天尊·圣墟","CHAR-YUANZU","沅族准天尊","圣墟","E8","",[0.1472,0.0286,0.66,0.495],[0.1649,0.0543,0.66,0.495]],["罗洪·圣墟","CHAR-LUOHONG","罗洪","圣墟","E8","",[0.2128,0.0382,0.6337,0.4753],[0.2339,0.1004,0.5382,0.4036]],["阎洛·圣墟","CHAR-YANLUO","阎洛","圣墟","E8","",[0.1999,0.0805,0.625,0.4688],[0.2115,0.0916,0.6163,0.4622]],["西林神子·圣墟","CHAR-XILINSHENZI","西林神子","圣墟","E8","",[0.1886,0.057,0.6163,0.4622],[0.2366,0.1143,0.5122,0.3841]],["宇文风·圣墟","CHAR-YUWENFENG","宇文风","圣墟","E8","",[0.172,0.0511,0.66,0.495],[0.2015,0.1004,0.6076,0.4557]],["白凤·圣墟","CHAR-BAIFENG","白凤","圣墟","E8","",[0.1783,0.0495,0.66,0.495],[0.1654,0.0459,0.66,0.495]],["九命猫王·圣墟","CHAR-JIUMINGMAO","九命猫王","圣墟","E8","",[0.1548,0.0657,0.68,0.51],[0.1582,0.0865,0.68,0.51]],["四劫雀主·圣墟","CHAR-SIJIEQUE","四劫雀主","圣墟","E8","",[0.1396,0.0891,0.68,0.51],[0.1468,0.1152,0.68,0.51]],["机械族圣子·圣墟","CHAR-JIXIEZI","机械族圣子","圣墟","E8","",[0.1507,0.0764,0.68,0.51],[0.1609,0.0934,0.68,0.51]],["佛族金身罗汉·圣墟","CHAR-FOZULUOHAN","佛族金身罗汉","圣墟","E8","",[0.1751,0.0412,0.66,0.495],[0.218,0,0.625,0.4688]],["道族传人·圣墟","CHAR-DAOZUCHUANREN","道族传人","圣墟","E8","",[0.1702,0.0906,0.66,0.495],[0.1566,0.0868,0.66,0.495]],["始魔族传人·圣墟","CHAR-SHIMOZU","始魔族传人","圣墟","E8","",[0.1669,0.0428,0.66,0.495],[0.2586,0.1327,0.5,0.375]],["天仙族圣女·圣墟","CHAR-TIANXIANNV","天仙族圣女","圣墟","E8","",[0.163,0.0502,0.66,0.495],[0.1638,0.0489,0.66,0.495]],["灵族宿老·圣墟","CHAR-LINGZULAO","灵族宿老","圣墟","E8","",[0.2041,0.0337,0.66,0.495],[0.1678,0.0994,0.66,0.495]],["幽冥族老祖·圣墟","CHAR-YOUMINGLAO","幽冥族老祖","圣墟","E8","",[0.1762,0.0309,0.66,0.495],[0.1703,0.0443,0.66,0.495]],["黄尚·圣墟","CHAR-HUANGSHANG","黄尚","圣墟","E8","",[0.1538,0.0962,0.68,0.51],[0.1496,0.1003,0.68,0.51]],["通天虫主·圣墟","CHAR-CHONGZHU","通天虫主","圣墟","E8","",[0.1435,0.0507,0.66,0.495],[0.1433,0.0874,0.66,0.495]],["黑血平台主事·圣墟","CHAR-HEIXUEZHU","黑血平台主事","圣墟","E8","",[0.1714,0.1108,0.62,0.465],[0.1747,0.1255,0.62,0.465]],["原兽平台名嘴·圣墟","CHAR-YUANSHOUZHU","原兽平台名嘴","圣墟","E8","",[0.1747,0.0318,0.66,0.495],[0.1777,0.0352,0.66,0.495]],["羽化遗臣·圣墟","CHAR-YUHUAYICHEN","羽化遗臣","圣墟","E8","",[0.186,0.0623,0.66,0.495],[0.1583,0.0602,0.66,0.495]],["脚印准仙帝·帝落","CHAR-JIAOYINDI","脚印准仙帝","帝落","E0","",[0.2012,0.1007,0.62,0.465],[0.177,0.1368,0.62,0.465]],["无终仙王·仙古","CHAR-WUZHONG","无终仙王","仙古","E1","",[0.1867,0.0492,0.66,0.495],[0.2043,0.0978,0.599,0.4492]],["六道轮回仙王·仙古","CHAR-LIUDAO","六道轮回仙王","仙古","E1","",[0.193,0.0213,0.66,0.495],[0.1822,0,0.66,0.495]],["柳神·仙古","CHAR-LIUSHEN","柳神","仙古","E1","",[0.1861,0.1368,0.62,0.465],[0.1744,0.1368,0.62,0.465]],["帝尊·神话","CHAR-DIZUN","帝尊","神话","E3","",[0.185,0.1207,0.62,0.465],[0.188,0.1282,0.62,0.465]],["不死天皇·太古","CHAR-BUSITIANHUANG","不死天皇","太古","E4","",[0.1922,0.0595,0.66,0.495],[0.1813,0.0499,0.66,0.495]],["斗战圣皇·太古","CHAR-DOUZHAN","斗战圣皇","太古","E4","",[0.152,0.0094,0.68,0.51],[0.1565,0.1106,0.68,0.51]],["虚空大帝·荒古","CHAR-XUKONG","虚空大帝","荒古","E5","",[0.1673,0.0395,0.66,0.495],[0.1546,0.0595,0.66,0.495]],["狠人大帝·荒古·捧面具幼女","CHAR-HENREN","狠人大帝","荒古","E5","捧面具幼女",[0.1854,0.0491,0.66,0.495],[0.1721,0.0526,0.66,0.495]],["无始大帝·荒古","CHAR-WUSHI","无始大帝","荒古","E5","",[0.1662,0.1154,0.62,0.465],[0.1927,0.1368,0.62,0.465]],["妖妖·断层","CHAR-YAOYAO","妖妖","断层","E7","",[0.1536,0.0784,0.66,0.495],[0.1801,0.0682,0.66,0.495]],["苍帝·帝落","CHAR-CANGDI","苍帝","帝落","E0","",[0.1818,0.0216,0.66,0.495],[0.1729,0.0498,0.66,0.495]],["鸿帝·帝落","CHAR-HONGDI","鸿帝","帝落","E0","",[0.1777,0.0383,0.66,0.495],[0.1832,0.057,0.6337,0.4753]],["羽帝·帝落","CHAR-YUDI","羽帝","帝落","E0","",[0.1514,0.0522,0.66,0.495],[0.1704,0.0527,0.66,0.495]],["灭世老人·帝落","CHAR-MIESHILAOREN","灭世老人","帝落","E0","",[0.1856,0.0223,0.66,0.495],[0.1635,0.0317,0.66,0.495]],["九叶剑草·仙古","CHAR-JIUYEJIANCAO","九叶剑草","仙古","E1","",[0.1598,0.1152,0.68,0.51],[0.1613,0.1152,0.68,0.51]],["鲲鹏·仙古","CHAR-KUNPENG","鲲鹏","仙古","E1","",[0.1558,0.0775,0.68,0.51],[0.1441,0.1055,0.68,0.51]],["雷帝·仙古","CHAR-LEIDI","雷帝","仙古","E1","",[0.1742,0.049,0.66,0.495],[0.18,0.0649,0.6337,0.4753]],["真龙·仙古","CHAR-ZHENLONG","真龙","仙古","E1","",[0.1404,0.1152,0.68,0.51],[0.1551,0.0747,0.68,0.51]],["川英·神话","CHAR-CHUANYING","川英","神话","E3","",[0.1759,0.0783,0.6424,0.4818],[0.1811,0.077,0.66,0.495]],["灵宝天尊·神话","CHAR-LINGBAO","灵宝天尊","神话","E3","",[0.1628,0.0654,0.66,0.495],[0.1701,0.0602,0.66,0.495]],["道德天尊·神话","CHAR-DAODE","道德天尊","神话","E3","",[0.1636,0.047,0.66,0.495],[0.1457,0.0479,0.66,0.495]],["渡劫天尊·神话","CHAR-CAOYUSHENG","渡劫天尊","神话","E3","",[0.1715,0.027,0.66,0.495],[0.174,0.0512,0.66,0.495]],["元始天尊·神话","CHAR-YUANSHI","元始天尊","神话","E3","",[0.1688,0.0384,0.66,0.495],[0.1694,0.0314,0.66,0.495]],["太阳圣皇·太古","CHAR-SHUANGHUANG","太阳圣皇","太古","E4","",[0.1775,0.0472,0.66,0.495],[0.1468,0.0537,0.66,0.495]],["太阴人皇·太古","CHAR-TAIYINRENHUANG","太阴人皇","太古","E4","",[0.1812,0.0276,0.66,0.495],[0.1833,0.0548,0.66,0.495]],["神蚕古皇·太古","CHAR-SHENCANHUANG","神蚕古皇","太古","E4","",[0.1855,0.0638,0.66,0.495],[0.1783,0.0644,0.66,0.495]],["斗战胜佛·太古","CHAR-DOUZHANSHENGFO","斗战胜佛","太古","E4","",[0.1509,0.0642,0.68,0.51],[0.1487,0.0976,0.68,0.51]],["万龙皇·太古","CHAR-WANLONGHUANG","万龙皇","太古","E4","",[0.1661,0.0352,0.66,0.495],[0.1685,0.0402,0.66,0.495]],["麒麟古皇·太古","CHAR-QILINHUANG","麒麟古皇","太古","E4","",[0.1787,0.0287,0.66,0.495],[0.2003,0.0508,0.6076,0.4557]],["恒宇大帝·荒古","CHAR-HENGYU","恒宇大帝","荒古","E5","",[0.1493,0.0555,0.66,0.495],[0.1489,0.0697,0.66,0.495]],["西皇母·荒古","CHAR-XIHUANGMU","西皇母","荒古","E5","",[0.1644,0.0356,0.66,0.495],[0.1673,0.0273,0.66,0.495]],["乱古大帝·荒古","CHAR-LUANGUDADI","乱古大帝","荒古","E5","",[0.2056,0.0483,0.66,0.495],[0.1857,0.0616,0.66,0.495]],["太皇·荒古","CHAR-TAIHUANG","太皇","荒古","E5","",[0.2054,0.0254,0.6163,0.4622],[0.1638,0.0261,0.6597,0.4948]],["阿弥陀佛大帝·荒古","CHAR-AMITUOFUO","阿弥陀佛大帝","荒古","E5","",[0.1731,0.0184,0.66,0.495],[0.166,0.0329,0.66,0.495]],["青帝·荒古","CHAR-QINGDI","青帝","荒古","E5","",[0.191,0.0495,0.66,0.495],[0.1849,0.0482,0.66,0.495]],["九道一·断层","CHAR-JIUDAOYI","九道一","断层","E7","",[0.2153,0.0212,0.66,0.495],[0.2034,0.0552,0.66,0.495]],["原初骨文尊王·帝落","CHAR-DILUOWANG","原初骨文尊王","帝落","E0","",[0.1633,0.0154,0.66,0.495],[0.1774,0.0504,0.66,0.495]],["守坝老仙王·帝落","CHAR-SHOUBAWANG","守坝老仙王","帝落","E0","",[0.149,0.0211,0.66,0.495],[0.1708,0.0258,0.66,0.495]],["天角蚁老祖·仙古","CHAR-LAOTIANJIAOYI","天角蚁老祖","仙古","E1","",[0.141,0.1139,0.68,0.51],[0.1527,0.1152,0.68,0.51]],["不死凤凰始祖·仙古","CHAR-ZHENHUANGZU","不死凤凰始祖","仙古","E1","",[0.1504,0.0861,0.68,0.51],[0.1236,0.1095,0.68,0.51]],["蛄族始祖·仙古","CHAR-GUZUSHIZU","蛄族始祖","仙古","E1","",[0.1689,0.0501,0.66,0.495],[0.1618,0.0564,0.66,0.495]],["九幽獓仙古王·仙古","CHAR-JIUYOUAO-XG","九幽獓仙古王","仙古","E1","",[0.1521,0.0455,0.68,0.51],[0.1555,0.0906,0.68,0.51]],["仙古边荒战王·仙古","CHAR-XIANGUZHANWANG","仙古边荒战王","仙古","E1","",[0.1663,0.0268,0.66,0.495],[0.1877,0.0723,0.66,0.495]],["仙域守门使·仙古","CHAR-XIANMENSHI","仙域守门使","仙古","E1","",[0.2106,0.0782,0.5556,0.4167],[0.1644,0.0517,0.66,0.495]],["无量天尊·神话","CHAR-WULIANG","无量天尊","神话","E3","",[0.182,0.0557,0.66,0.495],[0.1708,0.059,0.66,0.495]],["寂灭天尊·神话","CHAR-JIMIE","寂灭天尊","神话","E3","",[0.1245,0.0384,0.66,0.495],[0.1597,0.0516,0.66,0.495]],["神将古飞·神话","CHAR-TIANTINGJIANG","神将古飞","神话","E3","",[0.2314,0.0852,0.5469,0.4102],[0.2022,0.0811,0.5903,0.4427]],["老子（函谷化生）·神话","CHAR-LAOZI-HANGU","老子（函谷化生）","神话","E3","",[0.1574,0.0376,0.66,0.495],[0.1521,0.0454,0.66,0.495]],["释迦牟尼·神话","CHAR-SHIJIAMOUNI","释迦牟尼","神话","E3","",[0.1832,0.0471,0.6163,0.4622],[0.1678,0.037,0.6424,0.4818]],["血凰古皇·太古","CHAR-XUEHUANGHUANG","血凰古皇","太古","E4","",[0.18,0.0268,0.66,0.495],[0.1705,0.0421,0.66,0.495]],["黄金古皇·太古","CHAR-HUANGJINHUANG","黄金古皇","太古","E4","",[0.1628,0.0229,0.66,0.495],[0.1354,0.038,0.66,0.495]],["原始湖古皇·太古","CHAR-YUANSHIHUHUANG","原始湖古皇","太古","E4","",[0.1776,0.1194,0.62,0.465],[0.1785,0.1368,0.62,0.465]],["八部神将统领·太古","CHAR-BABUSHENJIANG","八部神将统领","太古","E4","",[0.2009,0.118,0.62,0.465],[0.1912,0.1368,0.62,0.465]],["汤谷护道人祖·太古","CHAR-TANGGURENZU","汤谷护道人祖","太古","E4","",[0.1725,0.034,0.66,0.495],[0.1541,0.0296,0.66,0.495]],["伏羲大帝·荒古","CHAR-FUXI","伏羲大帝","荒古","E5","",[0.1649,0.0435,0.66,0.495],[0.1752,0.0537,0.66,0.495]],["女娲大帝·荒古","CHAR-NVWA","女娲大帝","荒古","E5","",[0.1607,0.0587,0.66,0.495],[0.1663,0.0518,0.66,0.495]],["九黎大帝·荒古","CHAR-JIULIDADI","九黎大帝","荒古","E5","",[0.153,0,0.66,0.495],[0.1719,0.0316,0.66,0.495]],["羽化大帝·荒古","CHAR-YUHUADADI","羽化大帝","荒古","E5","",[0.1873,0.0613,0.66,0.495],[0.19,0.0737,0.66,0.495]],["荒古第一代大成圣体·荒古","CHAR-SHENGTI-FIRST","荒古第一代大成圣体","荒古","E5","",[0.19,0.1016,0.66,0.495],[0.1766,0.1022,0.66,0.495]],["幼年狠人兄长·荒古","CHAR-HENRENBRO","幼年狠人兄长","荒古","E5","",[0.2277,0.1014,0.66,0.495],[0.1543,0.102,0.66,0.495]],["羽化天坛主祭老祖·荒古","CHAR-YUHUZHUJI","羽化天坛主祭老祖","荒古","E5","",[0.1439,0.0363,0.66,0.495],[0.169,0.0592,0.66,0.495]],["荒古姬家二世主·荒古","CHAR-HG-JIJIAZHU","荒古姬家二世主","荒古","E5","",[0.1845,0.0637,0.66,0.495],[0.1772,0.0956,0.6597,0.4948]],["荒古姜家二世主·荒古","CHAR-HG-JIANGZHU","荒古姜家二世主","荒古","E5","",[0.1977,0.0655,0.66,0.495],[0.1758,0.0627,0.66,0.495]],["张林·荒古","CHAR-ZHANGLIN","张林","荒古","E5","",[0.0986,0.027,0.66,0.495],[0.1138,0.0394,0.66,0.495]],["南岭妖皇雪月清·荒古","CHAR-XUEYUEQING","南岭妖皇雪月清","荒古","E5","",[0.2063,0.0747,0.66,0.495],[0.1758,0.0846,0.66,0.495]],["砍柴古圣（荒古试炼使）·荒古","CHAR-HG-GULUSHI","砍柴古圣（荒古试炼使）","荒古","E5","",[0.1512,0.0472,0.66,0.495],[0.1717,0.0767,0.66,0.495]],["上古地球圣师之首·断层","CHAR-DC-SHENGSHI","上古地球圣师之首","断层","E7","",[0.1496,0.049,0.66,0.495],[0.1592,0.0428,0.66,0.495]],["上古妖妖祖父·断层","CHAR-YAOYAOZUFU","上古妖妖祖父","断层","E7","",[0.1787,0.0169,0.66,0.495],[0.2054,0.0532,0.66,0.495]],["断层期西林叛帅·断层","CHAR-DC-XILINSHUAI","断层期西林叛帅","断层","E7","",[0.15,0.0412,0.6597,0.4948],[0.2185,0.0862,0.5816,0.4362]],["天庭留守断臂老将·断层","CHAR-DC-LAOJIANG","天庭留守断臂老将","断层","E7","",[0.1976,0.0306,0.66,0.495],[0.1951,0.055,0.66,0.495]],["初裂轮回守磨灵·断层","CHAR-DC-SHIMOLING","初裂轮回守磨灵","断层","E7","",[0.1756,0.107,0.62,0.465],[0.1815,0.1365,0.62,0.465]],["史前阳间老天师·断层","CHAR-DC-TIANSHI","史前阳间老天师","断层","E7","",[0.1768,0.0428,0.66,0.495],[0.1647,0.0414,0.66,0.495]],["后文明先秦守藏人·断层","CHAR-DC-XIANQIN","后文明先秦守藏人","断层","E7","",[0.202,0.04,0.66,0.495],[0.1615,0.0491,0.66,0.495]]];
  const SHOT_B64 = [];
  const SHOT_B64_C = [];
  const ROLE_META = {"CHAR-YEFAN":{"n":"叶凡","rc":"诸天人族","cp":"叶凡天庭/东荒人族","al":["叶凡","叶黑","圣体","天庭之主","叶天帝","小叶子"]},"CHAR-HENREN":{"n":"狠人大帝","rc":"诸天人族","cp":"荒古禁地","al":["狠人大帝","女帝","吞天大帝","南岭天帝","白衣女帝","持面具小女孩","羽化覆灭者"]},"CHAR-XIAONANNAN":{"n":"小囡囡","rc":"诸天人族","cp":"叶凡身边/荒古禁地道果","al":["小囡囡","囡囡"]},"CHAR-WUSHI":{"n":"无始大帝","rc":"诸天人族","cp":"紫山/奇异世界","al":["无始大帝","先天圣体道胎","荒古镇世大帝"]},"CHAR-CAOYUSHENG":{"n":"段德","rc":"诸天人族","cp":"盗墓界/叶凡天庭","al":["段德","无良道士","缺德道士","段胖子","曹雨生","小胖子","曹胖子","腐尸","段德暮年","第一山二师伯","渡劫天尊","曹雨生神话世"]},"CHAR-HEIHUANG":{"n":"黑皇","rc":"太古天狗异种","cp":"紫山/叶凡天庭","al":["黑皇","大黑狗","死狗","狗皇","腐烂大黑狗","黑皇暮年"]},"CHAR-PANGBO":{"n":"庞博","rc":"诸天人族","cp":"叶凡天庭/东荒妖族","al":["庞博","庞妖神","妖帝后人盟主"]},"CHAR-JIZIYUE":{"n":"姬紫月","rc":"诸天人族","cp":"荒古姬家/叶凡天庭","al":["姬紫月","紫月","小月亮","天庭帝后"]},"CHAR-JIANGTAIXU":{"n":"姜太虚","rc":"诸天人族","cp":"荒古姜家","al":["姜太虚","白衣神王","东荒神王"]},"CHAR-ANMIAOYI":{"n":"安妙依","rc":"诸天人族","cp":"妙欲庵/西漠古佛脉","al":["安妙依","妙欲庵传人","安仙子"]},"CHAR-GAIJIUYOU":{"n":"盖九幽","rc":"诸天人族","cp":"东荒人族古脉","al":["盖九幽","九幽准帝","人族护道者"]},"CHAR-JIHAOYUE":{"n":"姬皓月","rc":"诸天人族","cp":"荒古姬家","al":["姬皓月","东荒神王","姬家神体"]},"CHAR-YAOGUANG":{"n":"摇光圣子","rc":"诸天人族","cp":"摇光圣地/狠人一脉暗线","al":["摇光圣子","摇光","摇光王"]},"CHAR-HUAYUNFEI":{"n":"华云飞","rc":"诸天人族","cp":"太玄门星峰/狠人脉棋子","al":["华云飞","星峰少主"]},"CHAR-YANRUYU":{"n":"颜如玉","rc":"混沌青莲同类化形","cp":"东荒妖族青莲一脉","al":["颜如玉","妖族公主","青帝十九代孙"]},"CHAR-SHENCAN":{"n":"神蚕公主","rc":"神蚕族","cp":"太古神蚕岭","al":["神蚕公主","神蚕小公主"]},"CHAR-SHENGHUANGZI":{"n":"圣皇子","rc":"斗战圣猿族","cp":"斗战圣皇一脉/叶凡天庭","al":["圣皇子","猴子","斗战圣猿皇子"]},"CHAR-WANGTENG":{"n":"王腾","rc":"诸天人族","cp":"北原王家","al":["王腾","北帝","乱古传人"]},"CHAR-LAOFENGZI":{"n":"老疯子","rc":"诸天人族","cp":"天璇圣地遗址","al":["老疯子","天璇疯老人"]},"CHAR-XIAJIUYOU":{"n":"夏九幽","rc":"诸天人族","cp":"盖九幽传人","al":["夏九幽","九幽少女"]},"CHAR-QINYAO":{"n":"秦瑶","rc":"东荒大妖族","cp":"东荒妖族驻地","al":["秦瑶","秦妖女"]},"CHAR-YAOXI":{"n":"姚曦","rc":"诸天人族","cp":"摇光圣地","al":["姚曦","摇光圣女"]},"CHAR-CAIYUN":{"n":"彩云仙子","rc":"诸天人族","cp":"北域情义盟友","al":["彩云仙子","姜家太上"]},"CHAR-LIRUOYU":{"n":"李若愚","rc":"诸天人族","cp":"太玄门拙峰","al":["李若愚","拙峰老人"]},"CHAR-KONGQUEWANG":{"n":"孔雀王","rc":"东荒大妖族","cp":"东荒南域妖族","al":["孔雀王","妖族大能"]},"CHAR-QINGJIAOWANG":{"n":"青蛟王","rc":"东荒大妖族","cp":"东荒妖族","al":["青蛟王","小世界之主"]},"CHAR-XIAOPENGWANG":{"n":"金翅小鹏王","rc":"东荒大妖族","cp":"老鹏王一脉","al":["金翅小鹏王","小鹏王"]},"CHAR-LAOPENGWANG":{"n":"老鹏王","rc":"东荒大妖族","cp":"天鹏一脉","al":["老鹏王","东荒大妖王"]},"CHAR-TUFEI":{"n":"涂飞","rc":"诸天人族","cp":"北域十三大寇","al":["涂飞","大寇子孙"]},"CHAR-LIHEISHUI":{"n":"李黑水","rc":"诸天人族","cp":"北域十三大寇","al":["李黑水","黑水大寇孙"]},"CHAR-JIANGHUAIREN":{"n":"姜怀仁","rc":"诸天人族","cp":"北域十三大寇","al":["姜怀仁","厚脸大寇孙"]},"CHAR-WUZHONGTIAN":{"n":"吴中天","rc":"诸天人族","cp":"北域十三大寇","al":["吴中天","吴道孙"]},"CHAR-TUTIAN":{"n":"涂天","rc":"诸天人族","cp":"北域十三大寇","al":["涂天","大寇之首"]},"CHAR-ZHANGWUYE":{"n":"张五爷","rc":"诸天人族","cp":"北域张家","al":["张五爷","源天师后人"]},"CHAR-JIANGYIFEI":{"n":"姜逸飞","rc":"诸天人族","cp":"荒古姜家","al":["姜逸飞","姜家第一传人"]},"CHAR-JIANGTINGTING":{"n":"姜婷婷","rc":"诸天人族","cp":"荒古姜家（姜太虚后人）","al":["姜婷婷","太阴神女"]},"CHAR-ZIXIA":{"n":"紫霞","rc":"诸天人族","cp":"紫府圣地","al":["紫霞","紫府圣女"]},"CHAR-XIAYIMING":{"n":"夏一鸣","rc":"诸天人族","cp":"中州大夏皇朝","al":["夏一鸣","大夏皇子"]},"CHAR-YETONG":{"n":"叶瞳","rc":"诸天人族","cp":"紫微古星/叶凡天庭","al":["叶瞳","太阳圣皇血裔","叶凡大弟子"]},"CHAR-DONGFANGYE":{"n":"东方野","rc":"诸天人族","cp":"南岭蛮族/叶凡天庭","al":["东方野","南岭蛮王"]},"CHAR-LITIAN":{"n":"厉天","rc":"诸天人族","cp":"中州散修/叶凡天庭","al":["厉天","叶凡护卫战将"]},"CHAR-YANYIXI":{"n":"燕一夕","rc":"诸天人族","cp":"叶凡天庭","al":["燕一夕","道一弃徒"]},"CHAR-NANYAO":{"n":"南妖","rc":"东荒大妖族","cp":"南岭妖皇殿","al":["南妖","齐麟"]},"CHAR-QIHUOSHUI":{"n":"齐祸水","rc":"东荒大妖族","cp":"南岭妖皇殿","al":["齐祸水","南岭小妖女"]},"CHAR-TIANHUANGZI":{"n":"天皇子","rc":"太古万族与妖族","cp":"不死天皇一脉","al":["天皇子","神之子"]},"CHAR-HUOQIZI":{"n":"火麒子","rc":"火麟洞古族","cp":"火麟洞","al":["火麒子","麒麟皇子"]},"CHAR-HUOLINER":{"n":"火麟儿","rc":"火麟洞古族","cp":"火麟洞","al":["火麟儿","麒麟皇女"]},"CHAR-HUANGXUDAO":{"n":"凰虚道","rc":"血凰山古族","cp":"血凰山","al":["凰虚道","血凰皇子"]},"CHAR-YUANGU":{"n":"元古","rc":"原始湖古族","cp":"原始湖","al":["元古","原始湖皇子"]},"CHAR-LONGNV":{"n":"龙女","rc":"万龙巢古龙族","cp":"万龙巢","al":["龙女","万龙皇女"]},"CHAR-HUANGJINTIANNV":{"n":"黄金天女","rc":"太古黄金族","cp":"太古黄金窟","al":["黄金天女","黄金古皇女"]},"CHAR-SHIHUANG-ZT":{"n":"石皇","rc":"九窍石人圣灵","cp":"东荒不死山禁区","al":["石皇","不死山至尊"]},"CHAR-QITIAN":{"n":"弃天至尊","rc":"太古万族与妖族","cp":"东荒禁区","al":["弃天至尊","禁区至尊"]},"CHAR-CHANGSHENG":{"n":"长生天尊","rc":"诸天人族","cp":"东荒仙陵禁区","al":["长生天尊","者字秘之主"]},"CHAR-LUNHUIZHU":{"n":"轮回之主","rc":"太古万族与妖族","cp":"东荒轮回海","al":["轮回之主","轮回海至尊"]},"CHAR-XIAOYAO":{"n":"逍遥天尊","rc":"诸天人族","cp":"东荒轮回海","al":["逍遥天尊","行字秘开创者"]},"CHAR-DACHENGSHENGTI":{"n":"大成圣体","rc":"诸天人族","cp":"圣崖/黑暗动乱护世","al":["大成圣体","神祇念","荒古前贤"]},"CHAR-LAOJINWU":{"n":"老金乌","rc":"金乌族","cp":"火桑古星","al":["老金乌","金乌大帝"]},"CHAR-XUANMING":{"n":"宣明","rc":"诸天人族","cp":"霸体一脉","al":["宣明","霸体祖星至尊"]},"CHAR-DITIAN":{"n":"帝天","rc":"诸天人族","cp":"人族星空古路","al":["帝天","神话古路至尊"]},"CHAR-DAMOSHEN":{"n":"大魔神","rc":"诸天人族","cp":"中州九黎/古路","al":["大魔神","九黎魔主"]},"CHAR-QITIAN-GULU":{"n":"戚天","rc":"太古万族与妖族","cp":"星空古路","al":["戚天","龙马搭档对手"]},"CHAR-WEIYI":{"n":"卫易","rc":"诸天人族","cp":"天璇遗址","al":["卫易","天璇守墓人"]},"CHAR-RENMO":{"n":"人魔老爷子","rc":"诸天人族","cp":"太古封源人族前辈","al":["人魔老爷子","东方太一"]},"CHAR-QILUO":{"n":"齐罗","rc":"诸天人族","cp":"远古杀手神朝天庭/叶凡天庭","al":["齐罗","杀手天庭传人"]},"CHAR-WUQINGFENG":{"n":"吴清风","rc":"诸天人族","cp":"灵墟洞天","al":["吴清风","灵墟长老"]},"CHAR-HANZHANGLAO":{"n":"韩长老","rc":"诸天人族","cp":"灵墟洞天","al":["韩长老","灵墟药园长老"]},"CHAR-HANFEIYU":{"n":"韩飞羽","rc":"诸天人族","cp":"灵墟洞天","al":["韩飞羽"]},"CHAR-WEIWEI":{"n":"薇薇","rc":"诸天人族","cp":"灵墟洞天/摇光圣地","al":["薇薇","摇光仙苗"]},"CHAR-LIXIAOMAN":{"n":"李小曼","rc":"诸天人族","cp":"泰山同窗/荒古深渊华星","al":["李小曼"]},"CHAR-ZHANGWENCHANG":{"n":"张文昌","rc":"诸天人族","cp":"泰山同窗/玉鼎洞天","al":["张文昌"]},"CHAR-LIUYIYI":{"n":"柳依依","rc":"诸天人族","cp":"泰山同窗/瑶池弟子","al":["柳依依"]},"CHAR-ZHOUYI":{"n":"周毅","rc":"诸天人族","cp":"泰山同窗","al":["周毅"]},"CHAR-LINJIA":{"n":"林佳","rc":"诸天人族","cp":"泰山同窗/金霞洞天","al":["林佳"]},"CHAR-WANGZIWEN":{"n":"王子文","rc":"诸天人族","cp":"泰山同窗","al":["王子文"]},"CHAR-KAIDE":{"n":"凯德","rc":"诸天人族","cp":"泰山同窗/金发青年","al":["凯德"]},"CHAR-EZU":{"n":"鳄祖","rc":"太古万族与妖族","cp":"荧惑古星","al":["鳄祖","荧惑大妖神"]},"CHAR-YAOYUEKONG":{"n":"妖月空","rc":"东荒大妖族","cp":"东荒天妖宫","al":["妖月空","天妖宫少主"]},"CHAR-JIBIYUE":{"n":"姬碧月","rc":"诸天人族","cp":"荒古姬家支脉","al":["姬碧月"]},"CHAR-JIHUI":{"n":"姬惠","rc":"诸天人族","cp":"荒古姬家宿老","al":["姬惠"]},"CHAR-JIHAIYUE":{"n":"姬海月","rc":"诸天人族","cp":"荒古姬家","al":["姬海月"]},"CHAR-JICHENGDAO":{"n":"姬成道","rc":"诸天人族","cp":"荒古姬家","al":["姬成道","姬家太上"]},"CHAR-JIZI":{"n":"姬子","rc":"诸天人族","cp":"荒古姬家/叶凡天庭","al":["姬子","虚空大帝亲子"]},"CHAR-OUYANGYE":{"n":"欧阳晔","rc":"诸天人族","cp":"北域欧阳世家","al":["欧阳晔","源术宗师"]},"CHAR-LIUKOU":{"n":"柳寇","rc":"诸天人族","cp":"北域十三大寇","al":["柳寇","柳枫晚辈"]},"CHAR-LIUFENG":{"n":"柳枫","rc":"诸天人族","cp":"北域十三大寇","al":["柳枫","十三大寇真身"]},"CHAR-WUDAO":{"n":"吴道","rc":"诸天人族","cp":"北域十三大寇","al":["吴道","十三大寇宿老"]},"CHAR-LIHENG":{"n":"李恒","rc":"诸天人族","cp":"北域十三大寇","al":["李恒","黑水祖父"]},"CHAR-JIANGYI":{"n":"姜义","rc":"诸天人族","cp":"北域十三大寇","al":["姜义","怀仁祖父"]},"CHAR-JIANGYICHEN":{"n":"姜逸晨","rc":"诸天人族","cp":"荒古姜家旁脉","al":["姜逸晨"]},"CHAR-JIANGCAIXUAN":{"n":"姜采萱","rc":"诸天人族","cp":"荒古姜家","al":["姜采萱","神王后裔"]},"CHAR-JIANGHANZHONG":{"n":"姜汉忠","rc":"诸天人族","cp":"荒古姜家","al":["姜汉忠","姜家忠仆宿老"]},"CHAR-YANGYI":{"n":"杨怡","rc":"诸天人族","cp":"瑶池圣地","al":["杨怡","瑶池圣女"]},"CHAR-DAXIAHUANGZHU":{"n":"大夏皇主","rc":"诸天人族","cp":"中州大夏皇朝","al":["大夏皇主"]},"CHAR-JIULIHUANGZHU":{"n":"九黎皇主","rc":"诸天人族","cp":"中州九黎神朝","al":["九黎皇主"]},"CHAR-GUHUAHUANGZHU":{"n":"古华皇主","rc":"诸天人族","cp":"中州古华皇朝","al":["古华皇主"]},"CHAR-QISHIFUZHU":{"n":"奇士府老府主","rc":"诸天人族","cp":"中州奇士府","al":["奇士府老府主","奇士府之主"]},"CHAR-WANGCHONGXIAO":{"n":"王冲霄","rc":"诸天人族","cp":"中州王家","al":["王冲霄","中州人王体"]},"CHAR-YIQINGWU":{"n":"伊轻舞","rc":"诸天人族","cp":"紫微古星广寒宫","al":["伊轻舞","广寒仙子"]},"CHAR-JINCHIXIAO":{"n":"金赤霄","rc":"诸天人族","cp":"北原黄金家族","al":["金赤霄","北原金家宿老"]},"CHAR-LEIBO":{"n":"雷勃","rc":"诸天人族","cp":"北域石寨雷家","al":["雷勃","二愣子"]},"CHAR-LONGMA":{"n":"龙马","rc":"太古万族与妖族","cp":"叶凡天庭","al":["龙马","负河图骏马"]},"CHAR-XIAOSONG":{"n":"小松","rc":"太古万族与妖族","cp":"叶凡天庭","al":["小松","紫貂松鼠","叶凡二弟子"]},"CHAR-HUAHUA":{"n":"花花","rc":"诸天人族","cp":"西漠/叶凡天庭","al":["花花","佛门转世神童","叶凡三弟子"]},"CHAR-YEYISHUI":{"n":"叶依水","rc":"诸天人族","cp":"叶凡天庭","al":["叶依水","叶凡之子"]},"CHAR-XIAOZI":{"n":"小紫","rc":"诸天人族","cp":"叶凡天庭/仙域","al":["小紫","叶紫","叶凡姬紫月之女"]},"CHAR-CHENXI":{"n":"晨溪","rc":"诸天人族","cp":"北斗凡尘故人","al":["晨溪"]},"CHAR-KOUXIAOXIAO":{"n":"寇晓晓","rc":"诸天人族","cp":"后世东荒","al":["寇晓晓","一朵相似的花"]},"CHAR-WUYADAOREN":{"n":"乌鸦道人","rc":"太古万族与妖族","cp":"太古火域古王","al":["乌鸦道人"]},"CHAR-SHENCANDAOREN":{"n":"神蚕道人","rc":"神蚕族","cp":"紫微古星/神蚕岭","al":["神蚕道人","神蚕皇叔"]},"CHAR-YUANSHEN":{"n":"源神","rc":"圣灵与仙珍化形","cp":"太初古矿","al":["源神","太初诡灵"]},"CHAR-YUANGUI":{"n":"源鬼","rc":"诡异侧生灵","cp":"太初古矿","al":["源鬼","红毛诅咒之王"]},"CHAR-BUSIDAOREN":{"n":"不死道人","rc":"圣灵与仙珍化形","cp":"圣崖被镇压者","al":["不死道人","天皇信仰恶身"]},"CHAR-SHENXUZHU":{"n":"神墟之主","rc":"太古万族与妖族","cp":"东荒神墟禁区","al":["神墟之主"]},"CHAR-HUNTUO":{"n":"浑拓大圣","rc":"太古万族与妖族","cp":"太古王族联盟","al":["浑拓大圣","劝架大圣"]},"CHAR-BAWANG":{"n":"霸王","rc":"诸天人族","cp":"霸体一脉","al":["霸王","星空古路霸体"]},"CHAR-SHENLAN":{"n":"莘岚","rc":"诸天人族","cp":"星空古路","al":["莘岚","太上仙体传人"]},"CHAR-NINGFEI":{"n":"宁飞","rc":"诸天人族","cp":"星空古路","al":["宁飞","飞仙古星第一人"]},"CHAR-XIANGYUFEI":{"n":"向宇飞","rc":"诸天人族","cp":"神话古路","al":["向宇飞","成道者转世身"]},"CHAR-KANCHAI":{"n":"砍柴老人","rc":"诸天人族","cp":"人族星空古路","al":["砍柴老人","古路护道者"]},"CHAR-SHIHao":{"n":"石昊","rc":"诸天人族","cp":"大荒石村/乱古天庭","al":["石昊","小不点","荒","昊天","罪血后代","荒天帝"]},"CHAR-LIUSHEN":{"n":"柳神","rc":"不死神药/先天神木脱胎","cp":"大荒石村/仙域界海","al":["柳神","祭灵大人","焦黑柳树","仙古祖祭灵"]},"CHAR-HUOLINGER":{"n":"火灵儿","rc":"诸天人族","cp":"荒域火国/罪州火桑林","al":["火灵儿","火国公主","采桑女"]},"CHAR-YUNXI":{"n":"云曦","rc":"天人族","cp":"天人族/石村","al":["云曦","紫衣少女","天人族明珠"]},"CHAR-YUECHAN":{"n":"清漪","rc":"诸天人族","cp":"补天教/天仙书院/石村","al":["清漪","月婵次身","天仙子"]},"CHAR-YUECHAN-MAIN":{"n":"月婵","rc":"诸天人族","cp":"上界补天教","al":["月婵","补天教圣女","主身"]},"CHAR-MONV":{"n":"魔女","rc":"诸天人族","cp":"上界截天教","al":["魔女","截天教圣女","灵身少女"]},"CHAR-MENGTIANZHENG":{"n":"孟天正","rc":"诸天人族","cp":"无量天天神书院/边荒帝关","al":["孟天正","大长老","天神书院大长老"]},"CHAR-SHIYI":{"n":"石毅","rc":"诸天人族","cp":"武王府/界海并肩","al":["石毅","重瞳者","荒天侯兄长"]},"CHAR-SHIGUANWANG":{"n":"十冠王","rc":"诸天人族","cp":"仙古遗地/边荒帝关","al":["十冠王","天子","世界树传人"]},"CHAR-ZHEXIAN":{"n":"谪仙","rc":"诸天人族","cp":"仙古遗地/边荒","al":["谪仙","染血白衣客"]},"CHAR-ANLAN":{"n":"安澜","rc":"异域不朽帝族","cp":"异域古地","al":["安澜","异域不朽之王"]},"CHAR-DARK-LIUSHEN":{"n":"黑暗柳神","rc":"不死神药/先天神木脱胎","cp":"界海深处","al":["黑暗柳神","界海焦木元神"]},"CHAR-PANWANG":{"n":"盘王","rc":"仙灵化形","cp":"仙域盘王城","al":["盘王","盘王城之主"]},"CHAR-SHIHAIDI":{"n":"尸骸仙帝","rc":"诸天人族","cp":"终极古地石椅","al":["尸骸仙帝","最早成帝者","石椅古帝"]},"CHAR-SHIZILING":{"n":"石子陵","rc":"诸天人族","cp":"武王府/不老山/石村","al":["石子陵","小不点父亲"]},"CHAR-QINYINING":{"n":"秦怡宁","rc":"诸天人族","cp":"不老山/石村","al":["秦怡宁","石昊母亲"]},"CHAR-QINHAO":{"n":"秦昊","rc":"诸天人族","cp":"不老山/边荒","al":["秦昊","双骨少年","石昊胞弟"]},"CHAR-XIAOSHITOU":{"n":"小石头","rc":"诸天人族","cp":"乱古天庭","al":["小石头","石昊亲子"]},"CHAR-TIANJIAOYI":{"n":"天角蚁","rc":"天角蚁","cp":"太古十凶遗孤/乱古天庭","al":["天角蚁","小蚂蚁","金色小人"]},"CHAR-DASHENSHI":{"n":"打神石","rc":"奇异神石族（打神石）","cp":"百断山/乱古天庭","al":["打神石","洁白神石"]},"CHAR-HUANGDIE":{"n":"皇蝶","rc":"太古奇虫皇种","cp":"药都/乱古天庭","al":["皇蝶","帝蝶"]},"CHAR-XIAOTA":{"n":"小塔","rc":"仙器通灵","cp":"百断山/原始之门","al":["小塔","荒塔残身"]},"CHAR-MAOQIU":{"n":"毛球","rc":"乱古十凶与遗种","cp":"大荒石村","al":["毛球","黄金朱厌","小神猿"]},"CHAR-XIAOHONG":{"n":"小红","rc":"太古朱雀","cp":"石村/火桑林","al":["小红","火红雀儿","朱雀真身"]},"CHAR-CHONGTONGNV":{"n":"重瞳女","rc":"诸天人族","cp":"虚神界/上古秘境","al":["重瞳女","上古重瞳先驱"]},"CHAR-HAISHEN":{"n":"海神后人","rc":"东海海族","cp":"北海古脉","al":["海神后人","莫殇"]},"CHAR-MUYAN":{"n":"慕炎","rc":"诸天人族","cp":"荒域补天阁","al":["慕炎","补天阁老祖"]},"CHAR-XIAYOUYU":{"n":"夏幽雨","rc":"诸天人族","cp":"补天阁/上界","al":["夏幽雨","补天阁师姐"]},"CHAR-NVZHANSHEN":{"n":"女战神","rc":"诸天人族","cp":"荒域逐鹿书院","al":["女战神","逐鹿天骄"]},"CHAR-BULAOTIANZUN":{"n":"不老天尊","rc":"诸天人族","cp":"下界不老山","al":["不老天尊","秦族老祖"]},"CHAR-QINCHANGSHENG":{"n":"秦长生","rc":"诸天人族","cp":"上界五行州不老山","al":["秦长生","不老山本宗主"]},"CHAR-QIDAOLIN":{"n":"齐道临","rc":"诸天人族","cp":"三千道州至尊道场","al":["齐道临","至尊道场师尊","老道"]},"CHAR-DICHONG":{"n":"帝冲","rc":"诸天人族","cp":"上界仙殿","al":["帝冲","仙殿年轻大人"]},"CHAR-NINGCHUAN":{"n":"宁川","rc":"诸天人族","cp":"仙古遗地","al":["宁川","六冠王","麒麟儿"]},"CHAR-JUNDAO":{"n":"钧道","rc":"诸天人族","cp":"三千道州","al":["钧道","古代怪胎"]},"CHAR-GUJIANYUN":{"n":"孤剑云","rc":"诸天人族","cp":"三千州剑谷","al":["孤剑云","剑谷初代"]},"CHAR-XIAOTIANWANG":{"n":"小天王","rc":"诸天人族","cp":"九天仙院","al":["小天王","仙院第一人"]},"CHAR-DAXUTUO":{"n":"大须陀","rc":"诸天人族","cp":"九天佛脉","al":["大须陀","古僧奇才"]},"CHAR-WANGXI":{"n":"王曦","rc":"诸天人族","cp":"九天长生王家","al":["王曦","王家明珠"]},"CHAR-YAOYUE":{"n":"邀月公主","rc":"诸天人族","cp":"九天长生皇族","al":["邀月公主"]},"CHAR-LVTUO":{"n":"绿陀","rc":"诸天人族","cp":"天神书院/仙院","al":["绿陀","无人区传人"]},"CHAR-WANGCHANGSHENG":{"n":"王长生","rc":"诸天人族","cp":"九天长生王家","al":["王长生","王家老祖"]},"CHAR-JINTAIJUN":{"n":"金太君","rc":"诸天人族","cp":"九天长生金家","al":["金太君","金家太君"]},"CHAR-CANXIAN":{"n":"残仙","rc":"诸天人族","cp":"上界青铜仙殿","al":["残仙","仙殿之主"]},"CHAR-SANZANG":{"n":"三藏","rc":"黄金葬士（葬族）","cp":"边荒黄金葬地","al":["三藏","黄金葬士"]},"CHAR-SHENMING":{"n":"神冥","rc":"黄金葬士（葬族）","cp":"边荒黄金葬地","al":["神冥","女黄金葬士"]},"CHAR-CHILONG":{"n":"赤龙","rc":"真龙族","cp":"乱古天庭","al":["赤龙","葛沽","真龙唯一子"]},"CHAR-YUTU":{"n":"太阴玉兔","rc":"乱古十凶与遗种","cp":"仙古遗地/乱古天庭","al":["太阴玉兔","小兔子"]},"CHAR-YUTUO":{"n":"俞陀","rc":"异域不朽帝族","cp":"异域古地","al":["俞陀","异域巨头"]},"CHAR-KUNDI":{"n":"昆谛","rc":"异域不朽帝族","cp":"异域不朽山","al":["昆谛","异域第一人"]},"CHAR-HEWUSHUANG":{"n":"鹤无双","rc":"异域不朽帝族","cp":"异域帝族","al":["鹤无双","无双王"]},"CHAR-CHIWANG":{"n":"赤王","rc":"异域不朽帝族","cp":"异域赤王脉","al":["赤王","时间古兽之王"]},"CHAR-WUSHANG":{"n":"无殇","rc":"异域不朽帝族","cp":"异域帝族","al":["无殇","持戟不朽王"]},"CHAR-TIANXIADIER":{"n":"天下第二","rc":"乱古十凶与遗种","cp":"仙域/界海","al":["天下第二","真凰仙王伴侣"]},"CHAR-NIAOYE":{"n":"鸟爷","rc":"仙器灵身","cp":"虚神界/界海","al":["鸟爷","虚神界看门老头"]},"CHAR-JINQUZHU":{"n":"禁区之主","rc":"诸天人族","cp":"九天生命禁区","al":["禁区之主","半颗雪白头骨"]},"CHAR-SHIYUNFENG":{"n":"石云峰","rc":"诸天人族","cp":"大荒石村","al":["石云峰","老族长"]},"CHAR-SHILINHU":{"n":"石林虎","rc":"诸天人族","cp":"大荒石村","al":["石林虎","狩猎队长"]},"CHAR-SHIFEIJIAO":{"n":"石飞蛟","rc":"诸天人族","cp":"大荒石村","al":["石飞蛟"]},"CHAR-SHIQINGFENG":{"n":"石清风","rc":"诸天人族","cp":"武王府旁支/石村","al":["石清风","石村二当家","清风"]},"CHAR-DAHONGNIAO":{"n":"大红鸟","rc":"乱古十凶与遗种","cp":"石村","al":["大红鸟","秃毛鹤"]},"CHAR-JIUTOUSHI":{"n":"九头狮子","rc":"乱古十凶与遗种","cp":"百断山/乱古天庭","al":["九头狮子","黄金九头狮"]},"CHAR-MUQING":{"n":"穆青","rc":"诸天人族","cp":"石村后辈/乱古天庭","al":["穆青","八百子弟兵统领"]},"CHAR-YUZIMO":{"n":"雨紫陌","rc":"诸天人族","cp":"石国雨族","al":["雨紫陌"]},"CHAR-YUWANG":{"n":"雨王","rc":"诸天人族","cp":"石国雨王府","al":["雨王"]},"CHAR-WUWANG":{"n":"武王","rc":"诸天人族","cp":"石国武王府","al":["武王","石家老王爷"]},"CHAR-SHIYUAN":{"n":"石渊","rc":"诸天人族","cp":"武王府大魔神脉宿老","al":["石渊"]},"CHAR-ZHUOYUN":{"n":"卓云长老","rc":"诸天人族","cp":"荒域补天阁","al":["卓云长老"]},"CHAR-XIONGFEI":{"n":"熊飞","rc":"太古遗种化形","cp":"荒域补天阁","al":["熊飞","暴猿长老"]},"CHAR-BUTIANGEZHU":{"n":"补天阁主","rc":"诸天人族","cp":"荒域补天阁","al":["补天阁主","补天阁之主"]},"CHAR-KUNPENGZI":{"n":"鲲鹏子","rc":"鲲鹏族","cp":"北海秘境","al":["鲲鹏子"]},"CHAR-HANTIAN":{"n":"韩天","rc":"诸天人族","cp":"荒域大教传人","al":["韩天"]},"CHAR-HUOHUANG":{"n":"火皇","rc":"诸天人族","cp":"荒域火国/罪州","al":["火皇","火灵儿之父"]},"CHAR-PENGJIU":{"n":"鹏九","rc":"乱古十凶与遗种","cp":"石国皇都","al":["鹏九","石国大统领"]},"CHAR-YUSHI":{"n":"域使","rc":"仙器规则化身","cp":"虚神界","al":["域使","虚神界使者"]},"CHAR-HUANGYU":{"n":"黄羽","rc":"圣灵与仙珍化形","cp":"上界下界七神","al":["黄羽","七神之一"]},"CHAR-YINKUN":{"n":"银坤","rc":"诸天人族","cp":"上界天国","al":["银坤","七神天国刺客"]},"CHAR-YUANQING":{"n":"元青","rc":"诸天人族","cp":"上界至尊殿堂接引旁系","al":["元青","苛待石昊长老"]},"CHAR-YOUYU":{"n":"幽宇","rc":"天人族","cp":"天人族","al":["幽宇","天人族初代"]},"CHAR-QIXIA":{"n":"栖霞","rc":"天人族","cp":"天人族","al":["栖霞","天人族宿老"]},"CHAR-MANZHUSHAHUA":{"n":"曼珠沙华","rc":"天人族","cp":"天人族护道者","al":["曼珠沙华"]},"CHAR-FENGWU":{"n":"凤舞","rc":"诸天人族","cp":"上界天仙书院","al":["凤舞","天仙书院翘楚"]},"CHAR-LANYICHEN":{"n":"蓝一尘","rc":"七大仙金通灵","cp":"上界三千州","al":["蓝一尘","仙金灵人"]},"CHAR-LUODAO":{"n":"洛道","rc":"诸天人族","cp":"仙古遗地跟班","al":["洛道"]},"CHAR-LUYI":{"n":"路易","rc":"黄金人马族","cp":"仙古遗地","al":["路易"]},"CHAR-MINGZI":{"n":"冥子","rc":"古尸通灵族","cp":"上界冥土","al":["冥子","冥土传人"]},"CHAR-TENGYI":{"n":"藤一","rc":"银血魔树","cp":"三千州古藤族","al":["藤一"]},"CHAR-ERTUZI":{"n":"二秃子","rc":"乱古十凶与遗种","cp":"三千道州","al":["二秃子","孔雀神主老友"]},"CHAR-KONGQUESHENZHU":{"n":"孔雀神主","rc":"乱古十凶与遗种","cp":"三千道州","al":["孔雀神主","柳神故旧"]},"CHAR-JINGBIDAYE":{"n":"精璧大爷","rc":"仙器灵身","cp":"虚神界/界海","al":["精璧大爷","鸟爷搭档"]},"CHAR-FENGXINGTIAN":{"n":"风行天","rc":"诸天人族","cp":"九天风族","al":["风行天","风族传人"]},"CHAR-MODAO":{"n":"莫道","rc":"异域不朽帝族","cp":"异域王族/石昊战仆","al":["莫道","异域年轻王者"]},"CHAR-DUOSHENZI":{"n":"堕神子","rc":"古魔族","cp":"仙古暗黑古脉","al":["堕神子"]},"CHAR-ZIRITIANJUN":{"n":"紫日天君","rc":"诸天人族","cp":"九天仙院","al":["紫日天君"]},"CHAR-LANXIAN":{"n":"蓝仙","rc":"仙珍化形","cp":"九天仙院","al":["蓝仙"]},"CHAR-DUGUYUN":{"n":"独孤云","rc":"诸天人族","cp":"天神书院/边荒","al":["独孤云","守护者后人"]},"CHAR-WEIJIAHUANG":{"n":"卫家四凰","rc":"诸天人族","cp":"边荒帝关卫家","al":["卫家四凰","四凰天女"]},"CHAR-WANGSHI":{"n":"王十","rc":"诸天人族","cp":"九天长生王家","al":["王十","王家十龙之末"]},"CHAR-JINZHAN":{"n":"金展","rc":"诸天人族","cp":"九天长生金家","al":["金展","金家第一传人"]},"CHAR-CHIMENGHONG":{"n":"赤蒙泓","rc":"异域不朽帝族","cp":"异域帝族","al":["赤蒙泓","赤王后裔"]},"CHAR-DIKUN":{"n":"帝昆","rc":"异域不朽帝族","cp":"异域帝族","al":["帝昆","异域老至尊"]},"CHAR-PUMOWANG":{"n":"蒲魔王","rc":"异域不朽帝族","cp":"异域古地","al":["蒲魔王","异域魔植王"]},"CHAR-HUNYUANXIANWANG":{"n":"混元仙王","rc":"诸天人族","cp":"仙域","al":["混元仙王","盘王挚友"]},"CHAR-XIANJINDAOREN":{"n":"仙金道人","rc":"七大仙金通灵","cp":"仙域","al":["仙金道人"]},"CHAR-AOSHENG":{"n":"敖晟","rc":"真龙旁脉仙灵","cp":"仙域敖家","al":["敖晟","仙域设伏仙王"]},"CHAR-TAISHI":{"n":"太始","rc":"诸天人族","cp":"仙域太始宫","al":["太始","仙域三王之一"]},"CHAR-YUANCHU":{"n":"元初","rc":"诸天人族","cp":"仙域元初殿","al":["元初","仙域三王之一"]},"CHAR-SHUIJINGTOUGU":{"n":"水晶头骨","rc":"仙王遗骨","cp":"九天生命禁区","al":["水晶头骨","禁区三灵之一"]},"CHAR-CHUFENG":{"n":"楚风","rc":"诸天人族","cp":"复苏地球/天下第一山","al":["楚风","楚魔头","楚人贩子","吴轮回","姬大德","曹德","周正德","楚萝莉","大盗楚萝莉","楚终极","楚天帝"]},"CHAR-YAOYAO":{"n":"妖妖","rc":"诸天人族","cp":"上古地球/上苍高原战场","al":["妖妖","上古天女","星空下第一人","上古地球第一天女"]},"CHAR-LINNUOYI":{"n":"林诺依","rc":"诸天人族","cp":"天神生物/大阴间/阳间故友","al":["林诺依","诺依","大齐皇主转修"]},"CHAR-ZHOUXI":{"n":"周曦","rc":"诸天人族","cp":"阳间雍州霸主周族","al":["周曦","少女曦","雍州明珠"]},"CHAR-JIUDAOYI":{"n":"九道一","rc":"诸天人族","cp":"夏州天下第一山","al":["九道一","老皮","第一山大师伯","留守神将老皮"]},"CHAR-HUANGNIU":{"n":"黄牛","rc":"天仙兽","cp":"地球太行山/阳间","al":["黄牛","神兽小黄牛"]},"CHAR-QINLUOYIN":{"n":"秦珞音","rc":"诸天人族","cp":"小阴间大梦净土","al":["秦珞音","大梦净土圣女"]},"CHAR-YINGZHEXIAN":{"n":"映谪仙","rc":"亚仙族","cp":"小阴间亚仙族","al":["映谪仙","亚仙族神女"]},"CHAR-TAIWU":{"n":"太武","rc":"诸天人族","cp":"阳间瞻州太武山","al":["太武","太武天尊","大渊黑手"]},"CHAR-WUFENGZI":{"n":"武疯子","rc":"诸天人族","cp":"阳间瞻州武皇山","al":["武疯子","阳间武皇"]},"CHAR-LIDA":{"n":"黎龘","rc":"诸天人族","cp":"阳间史前人王脉","al":["黎龘","史前大黑手","黎三龙"]},"CHAR-DAHEINIU":{"n":"大黑牛","rc":"天仙兽","cp":"昆仑山/不灭山","al":["大黑牛","大力牛魔拳王"]},"CHAR-OUYANGFENG":{"n":"欧阳风","rc":"天仙兽","cp":"东海海眼/楚风结拜兄弟","al":["欧阳风","欧阳大爷","斜眼蛤蟆"]},"CHAR-LAOLV":{"n":"老驴","rc":"天仙兽","cp":"嵩山/昆仑群王","al":["老驴","吕飞扬"]},"CHAR-DONGBEIHU":{"n":"东北虎","rc":"乱古十凶与遗种","cp":"昆仑群王","al":["东北虎","西伯利亚虎王"]},"CHAR-XIAODAOSHI":{"n":"小道士","rc":"诸天人族","cp":"地球/大渊轮回/阳间","al":["小道士","楚风秦珞音之子"]},"CHAR-YINGXIAOXIAO":{"n":"映晓晓","rc":"亚仙族","cp":"小阴间亚仙族/阳间","al":["映晓晓","银发小萝莉"]},"CHAR-YINGWUDI":{"n":"映无敌","rc":"亚仙族","cp":"亚仙族","al":["映无敌","亚仙族大舅哥"]},"CHAR-CHUZHIYUAN":{"n":"楚致远","rc":"诸天人族","cp":"地球顺天/阳间新家","al":["楚致远","楚风父亲"]},"CHAR-WANGJING":{"n":"王静","rc":"诸天人族","cp":"地球顺天/阳间新家","al":["王静","楚风母亲"]},"CHAR-JIANGLUOSHEN":{"n":"姜洛神","rc":"诸天人族","cp":"地球菩提基因","al":["姜洛神","菩提基因国民女神"]},"CHAR-XIAQIANYU":{"n":"夏千语","rc":"诸天人族","cp":"地球玉虚宫","al":["夏千语","玉虚宫清冷仙子"]},"CHAR-LUTONG":{"n":"陆通","rc":"东荒大妖族","cp":"地球进化总会","al":["陆通","通天虫洞老头子"]},"CHAR-WEIHENG":{"n":"魏恒","rc":"诸天人族","cp":"小阴间西林叛族","al":["魏恒","西林族老祖"]},"CHAR-JUNTUO":{"n":"钧驮","rc":"小阴间天神族","cp":"小阴间天神族","al":["钧驮","小阴间第一人"]},"CHAR-LAOGU":{"n":"老古","rc":"诸天人族","cp":"大阴间/阳间","al":["老古","黎龘幼弟"]},"CHAR-ZHOUZHENGDE":{"n":"周正德","rc":"诸天人族","cp":"阳间雍州","al":["周正德","雍州霸主"]},"CHAR-HUNYI":{"n":"浑弈","rc":"诸天人族","cp":"阳间武皇山","al":["浑弈","武疯子幼徒"]},"CHAR-MITIAN":{"n":"弥天","rc":"六耳猕猴族","cp":"阳间六耳猕猴族","al":["弥天","六耳猕猴少主"]},"CHAR-MIQING":{"n":"弥清","rc":"六耳猕猴族","cp":"阳间六耳猕猴族","al":["弥清","六耳明珠"]},"CHAR-CHIFENG":{"n":"赤峰","rc":"九头鸟与四劫雀族","cp":"阳间九头鸟族","al":["赤峰","九头鸟神王"]},"CHAR-MOFENG":{"n":"莫风","rc":"诸天人族","cp":"阳间莫家","al":["莫风","莫家人王少主"]},"CHAR-HENGWANG":{"n":"恒王","rc":"诸天人族","cp":"阳间恒族","al":["恒王","阳间恒族之主"]},"CHAR-LUOTIANXIAN":{"n":"洛天仙","rc":"诸天人族","cp":"上苍之上","al":["洛天仙","上苍女道祖"]},"CHAR-DIGUGE":{"n":"帝骨哥","rc":"诸天人族","cp":"上苍古地","al":["帝骨哥","上苍准仙帝盟友"]},"CHAR-DAOLING":{"n":"道陵","rc":"诸天人族","cp":"上苍正统盟军","al":["道陵","上苍战将道祖"]},"CHAR-MOZU":{"n":"魔祖","rc":"古魔族","cp":"上苍之上","al":["魔祖","上苍魔道巨擘"]},"CHAR-BAIYA":{"n":"白鸦","rc":"乱古十凶与遗种","cp":"魂河外围古界","al":["白鸦","禁忌绝顶鸦皇"]},"CHAR-HUNHEWUSHANG":{"n":"魂河无上","rc":"魂河/厄土灰雾生灵","cp":"魂河支脉","al":["魂河无上","魂河守关无上"]},"CHAR-GUDIFUZHU":{"n":"古地府主事","rc":"魂河/厄土灰雾生灵","cp":"古地府支脉","al":["古地府主事","阴府无上"]},"CHAR-SIJIJUTOU":{"n":"四极浮土巨头","rc":"魂河/厄土灰雾生灵","cp":"四极浮土支脉","al":["四极浮土巨头","浮土无上"]},"CHAR-DUOLUODAOZU":{"n":"堕落道祖","rc":"上苍堕落仙王血裔","cp":"上苍堕落阵营","al":["堕落道祖","上苍叛变道祖"]},"CHAR-LIUSHIZU":{"n":"高原六大始祖","rc":"魂河/厄土灰雾生灵","cp":"高原厄土古棺","al":["高原六大始祖","厄土始祖（六祖完本设定）"]},"CHAR-CANGLANGWANG":{"n":"苍狼王","rc":"太古遗种","cp":"昆仑外围","al":["苍狼王"]},"CHAR-YINCHITIANSHEN":{"n":"银翅天神","rc":"诸天人族","cp":"天神生物","al":["银翅天神"]},"CHAR-JINGANG":{"n":"金刚","rc":"太古遗种","cp":"嵩山大林寺","al":["金刚","暴猿王"]},"CHAR-BAISHE":{"n":"白蛇","rc":"东海海族","cp":"太行山白蛇岭","al":["白蛇","太行白仙"]},"CHAR-LUSHIYUN":{"n":"卢诗韵","rc":"诸天人族","cp":"通古联盟","al":["卢诗韵"]},"CHAR-CHENLUOYAN":{"n":"陈洛言","rc":"诸天人族","cp":"地球古武脉","al":["陈洛言","用剑宗师"]},"CHAR-XIONGKUN":{"n":"熊坤","rc":"太古遗种化形","cp":"龙虎山异人","al":["熊坤"]},"CHAR-HUSHENG":{"n":"胡生","rc":"天狐与九命猫族","cp":"龙虎山狐族","al":["胡生"]},"CHAR-LONGDAYU":{"n":"龙大宇","rc":"真龙旁支异兽","cp":"阳间/小阴间奇葩天骄","al":["龙大宇","怪龙","楚风背锅苦主"]},"CHAR-LUOSHIRONG":{"n":"罗世荣","rc":"小阴间天神族","cp":"小阴间天神族","al":["罗世荣","天神族少神"]},"CHAR-YUANSHICHENG":{"n":"元世成","rc":"始魔族","cp":"小阴间魔星","al":["元世成"]},"CHAR-YUANYUAN":{"n":"元媛","rc":"小阴间灵族","cp":"元磁仙窟","al":["元媛"]},"CHAR-QIRONG":{"n":"齐嵘","rc":"诸天人族","cp":"大阴间/阳间边荒","al":["齐嵘","天尊传承者"]},"CHAR-MIHONG":{"n":"弥鸿","rc":"六耳猕猴族","cp":"阳间六耳猕猴族","al":["弥鸿","六耳老宿"]},"CHAR-XIAOYAO-SX":{"n":"萧遥","rc":"诸天人族","cp":"阳间道族/名门","al":["萧遥"]},"CHAR-QINGYIN":{"n":"清音","rc":"诸天人族","cp":"阳间梦古道","al":["清音","秦珞音阳间转生身"]},"CHAR-MINGSHU":{"n":"明叔","rc":"诸天人族","cp":"大渊轮回路","al":["明叔","轮回路护道残灵"]},"CHAR-ZHOUSHANG":{"n":"周尚","rc":"诸天人族","cp":"阳间大教奇才","al":["周尚"]},"CHAR-YUSHANG":{"n":"羽尚","rc":"诸天人族","cp":"阳间边陲寒门","al":["羽尚","天帝旧部忠烈血裔"]},"CHAR-CANHUANG":{"n":"蚕皇","rc":"神蚕旁支","cp":"阳间古虫皇族","al":["蚕皇"]},"CHAR-GUQING":{"n":"古青","rc":"诸天人族","cp":"上苍边缘残界","al":["古青","叶天帝记名传人渊源"]},"CHAR-YUANZU":{"n":"沅族准天尊","rc":"阳间百强族","cp":"阳间沅族（追杀天庭旧裔恶族）","al":["沅族准天尊"]},"CHAR-LUOHONG":{"n":"罗洪","rc":"诸天人族","cp":"阳间古教天尊","al":["罗洪"]},"CHAR-YANLUO":{"n":"阎洛","rc":"古尸通灵族","cp":"小阴间尸族","al":["阎洛","尸族少主"]},"CHAR-XILINSHENZI":{"n":"西林神子","rc":"诸天人族","cp":"小阴间西林族","al":["西林神子","叛族年轻领军"]},"CHAR-YUWENFENG":{"n":"宇文风","rc":"诸天人族","cp":"小阴间域外联军","al":["宇文风","域外降临老怪"]},"CHAR-BAIFENG":{"n":"白凤","rc":"九头鸟与四劫雀族","cp":"不灭山/禽王脉","al":["白凤"]},"CHAR-JIUMINGMAO":{"n":"九命猫王","rc":"天狐与九命猫族","cp":"阳间九命猫族","al":["九命猫王","猫王"]},"CHAR-SIJIEQUE":{"n":"四劫雀主","rc":"九头鸟与四劫雀族","cp":"阳间四劫雀族","al":["四劫雀主"]},"CHAR-JIXIEZI":{"n":"机械族圣子","rc":"机械族","cp":"小阴间机械族","al":["机械族圣子","金属进化天骄"]},"CHAR-FOZULUOHAN":{"n":"佛族金身罗汉","rc":"始魔族/道族/佛族","cp":"阳间佛族","al":["佛族金身罗汉","阳间佛门传人"]},"CHAR-DAOZUCHUANREN":{"n":"道族传人","rc":"始魔族/道族/佛族","cp":"阳间道族","al":["道族传人","阳间道门天骄"]},"CHAR-SHIMOZU":{"n":"始魔族传人","rc":"始魔族/道族/佛族","cp":"阳间始魔族","al":["始魔族传人"]},"CHAR-TIANXIANNV":{"n":"天仙族圣女","rc":"大小阴间与阳间百强族","cp":"阳间天仙族","al":["天仙族圣女"]},"CHAR-LINGZULAO":{"n":"灵族宿老","rc":"小阴间天神族/幽冥族/灵族","cp":"小阴间灵族","al":["灵族宿老"]},"CHAR-YOUMINGLAO":{"n":"幽冥族老祖","rc":"小阴间天神族/幽冥族/灵族","cp":"小阴间幽冥族","al":["幽冥族老祖"]},"CHAR-HUANGSHANG":{"n":"黄尚","rc":"火精与东海海族","cp":"阳间火脉深渊","al":["黄尚","火精族王者"]},"CHAR-CHONGZHU":{"n":"通天虫主","rc":"诸天人族","cp":"小阴间通天虫洞公司","al":["通天虫主","星空渡口执事"]},"CHAR-HEIXUEZHU":{"n":"黑血平台主事","rc":"古魔族","cp":"小阴间黑血平台","al":["黑血平台主事","地下悬赏头目"]},"CHAR-YUANSHOUZHU":{"n":"原兽平台名嘴","rc":"诸天人族","cp":"小阴间原兽平台","al":["原兽平台名嘴","星空解说宿老"]},"CHAR-YUHUAYICHEN":{"n":"羽化遗臣","rc":"诸天人族","cp":"夏州天下第一山外门","al":["羽化遗臣","第一山看山童老"]},"CHAR-JIAOYINDI":{"n":"脚印准仙帝","rc":"诸天人族","cp":"帝落界海堤坝","al":["脚印准仙帝","堤坝无名准仙帝"]},"CHAR-WUZHONG":{"n":"无终仙王","rc":"诸天人族","cp":"仙古无终王城","al":["无终仙王","无终之主"]},"CHAR-LIUDAO":{"n":"六道轮回仙王","rc":"诸天人族","cp":"仙古轮回王城","al":["六道轮回仙王","轮回仙王"]},"CHAR-DIZUN":{"n":"帝尊","rc":"诸天人族","cp":"神话古天庭","al":["帝尊","古天庭之主"]},"CHAR-BUSITIANHUANG":{"n":"不死天皇","rc":"不死凤凰（真凰）","cp":"太古万族信仰神庭","al":["不死天皇","五色神凰","万族共尊"]},"CHAR-DOUZHAN":{"n":"斗战圣皇","rc":"斗战圣猿族","cp":"太古斗战圣猿脉","al":["斗战圣皇","太古战皇"]},"CHAR-XUKONG":{"n":"虚空大帝","rc":"诸天人族","cp":"荒古南域姬家","al":["虚空大帝","姬家始祖"]},"CHAR-CANGDI":{"n":"苍帝","rc":"诸天人族","cp":"帝落界海彼岸","al":["苍帝","界海黑暗准仙帝"]},"CHAR-HONGDI":{"n":"鸿帝","rc":"太古遗种","cp":"帝落界海彼岸","al":["鸿帝","界海四帝之一"]},"CHAR-YUDI":{"n":"羽帝","rc":"丽人/羽翼仙族","cp":"帝落界海彼岸","al":["羽帝","弑魂箭准仙帝"]},"CHAR-MIESHILAOREN":{"n":"灭世老人","rc":"九幽獓","cp":"界海深渊","al":["灭世老人","九幽獓始祖"]},"CHAR-JIUYEJIANCAO":{"n":"九叶剑草","rc":"九叶剑草","cp":"仙古十凶祖巢","al":["九叶剑草","十凶剑草"]},"CHAR-KUNPENG":{"n":"鲲鹏","rc":"鲲鹏族","cp":"仙古造化地/北海","al":["鲲鹏","太古十凶鲲鹏真身"]},"CHAR-LEIDI":{"n":"雷帝","rc":"雷帝族","cp":"仙古雷池","al":["雷帝","十凶雷帝"]},"CHAR-ZHENLONG":{"n":"真龙","rc":"真龙族","cp":"仙古龙巢","al":["真龙","十凶之首仙王"]},"CHAR-CHUANYING":{"n":"川英","rc":"诸天人族","cp":"神话古天庭","al":["川英","古天庭第一神将"]},"CHAR-LINGBAO":{"n":"灵宝天尊","rc":"诸天人族","cp":"神话九尊道场","al":["灵宝天尊","组字秘与诛仙阵主"]},"CHAR-DAODE":{"n":"道德天尊","rc":"诸天人族","cp":"神话九尊道场","al":["道德天尊","神话开篇天尊（与后世通灵老子分属两实体）"]},"CHAR-YUANSHI":{"n":"元始天尊","rc":"诸天人族","cp":"神话九尊道场","al":["元始天尊","神话攻伐天尊"]},"CHAR-SHUANGHUANG":{"n":"太阳圣皇","rc":"诸天人族","cp":"紫微汤谷祖庭","al":["太阳圣皇","人族太古始祖皇"]},"CHAR-TAIYINRENHUANG":{"n":"太阴人皇","rc":"诸天人族","cp":"紫微人皇殿","al":["太阴人皇","人族太阴古皇"]},"CHAR-SHENCANHUANG":{"n":"神蚕古皇","rc":"神蚕族","cp":"太古神蚕岭","al":["神蚕古皇","九变古皇"]},"CHAR-DOUZHANSHENGFO":{"n":"斗战胜佛","rc":"斗战圣猿族","cp":"斗战皇山/西漠","al":["斗战胜佛","圣皇胞弟"]},"CHAR-WANLONGHUANG":{"n":"万龙皇","rc":"万龙巢古龙族","cp":"太古万龙巢","al":["万龙皇"]},"CHAR-QILINHUANG":{"n":"麒麟古皇","rc":"火麟洞古族","cp":"太古火麟洞","al":["麒麟古皇"]},"CHAR-HENGYU":{"n":"恒宇大帝","rc":"诸天人族","cp":"荒古北域火域","al":["恒宇大帝","姜家始祖"]},"CHAR-XIHUANGMU":{"n":"西皇母","rc":"诸天人族","cp":"荒古瑶池西皇宫","al":["西皇母","瑶池始祖","无始之母"]},"CHAR-LUANGUDADI":{"n":"乱古大帝","rc":"诸天人族","cp":"荒古北原古路","al":["乱古大帝","百败成帝者"]},"CHAR-TAIHUANG":{"n":"太皇","rc":"诸天人族","cp":"荒古中州大夏","al":["太皇","大夏始祖"]},"CHAR-AMITUOFUO":{"n":"阿弥陀佛大帝","rc":"诸天人族","cp":"荒古西漠须弥山","al":["阿弥陀佛大帝","西漠佛帝"]},"CHAR-QINGDI":{"n":"青帝","rc":"混沌青莲同类化形","cp":"荒古末叶化仙池","al":["青帝","万古青天一株莲"]},"CHAR-DILUOWANG":{"n":"原初骨文尊王","rc":"诸天人族","cp":"帝落原初古界","al":["原初骨文尊王","创法部族老祖"]},"CHAR-SHOUBAWANG":{"n":"守坝老仙王","rc":"古神族","cp":"帝落界海堤坝","al":["守坝老仙王","堤坝守望者"]},"CHAR-LAOTIANJIAOYI":{"n":"天角蚁老祖","rc":"天角蚁","cp":"仙古十凶祖巢","al":["天角蚁老祖","十凶老天角蚁"]},"CHAR-ZHENHUANGZU":{"n":"不死凤凰始祖","rc":"不死凤凰（真凰）","cp":"仙古凰巢","al":["不死凤凰始祖","十凶真凰"]},"CHAR-GUZUSHIZU":{"n":"蛄族始祖","rc":"蛄族","cp":"仙古边荒","al":["蛄族始祖","十凶时空蛄"]},"CHAR-JIUYOUAO-XG":{"n":"九幽獓仙古王","rc":"九幽獓","cp":"仙古战场","al":["九幽獓仙古王","十凶九幽獓脉"]},"CHAR-XIANGUZHANWANG":{"n":"仙古边荒战王","rc":"诸天人族","cp":"仙古边荒城","al":["仙古边荒战王","七王先祖"]},"CHAR-XIANMENSHI":{"n":"仙域守门使","rc":"诸天人族","cp":"敞开的仙域门户","al":["仙域守门使","青铜门执律仙"]},"CHAR-WULIANG":{"n":"无量天尊","rc":"诸天人族","cp":"神话天尊星域","al":["无量天尊","神话九尊之一"]},"CHAR-JIMIE":{"n":"寂灭天尊","rc":"太古万族与妖族","cp":"神话天尊星域","al":["寂灭天尊","神话杀伐天尊"]},"CHAR-TIANTINGJIANG":{"n":"神将古飞","rc":"诸天人族","cp":"神话帝尊古天庭","al":["神将古飞","古天庭战将"]},"CHAR-LAOZI-HANGU":{"n":"老子（函谷化生）","rc":"古皇/大帝遗蜕通灵新魂","cp":"洪荒古星函谷关","al":["老子（函谷化生）","帝尸通灵西出函谷者"]},"CHAR-SHIJIAMOUNI":{"n":"释迦牟尼","rc":"诸天人族","cp":"西漠/荧惑星路","al":["释迦牟尼","菩提证道者"]},"CHAR-XUEHUANGHUANG":{"n":"血凰古皇","rc":"血凰山古族","cp":"太古血凰山","al":["血凰古皇","血凰山始祖"]},"CHAR-HUANGJINHUANG":{"n":"黄金古皇","rc":"太古黄金族","cp":"太古黄金窟","al":["黄金古皇","太古黄金窟始祖"]},"CHAR-YUANSHIHUHUANG":{"n":"原始湖古皇","rc":"原始湖古族","cp":"太古原始湖","al":["原始湖古皇","元古先祖"]},"CHAR-BABUSHENJIANG":{"n":"八部神将统领","rc":"太古万族与妖族","cp":"不死天皇神庭","al":["八部神将统领","天皇近卫首领"]},"CHAR-TANGGURENZU":{"n":"汤谷护道人祖","rc":"诸天人族","cp":"太古紫微汤谷","al":["汤谷护道人祖","太阳圣皇旧部"]},"CHAR-FUXI":{"n":"伏羲大帝","rc":"诸天人族","cp":"荒古人族初兴","al":["伏羲大帝","伏羲龙碑之主"]},"CHAR-NVWA":{"n":"女娲大帝","rc":"诸天人族","cp":"荒古人族祖地","al":["女娲大帝","补天人族女帝"]},"CHAR-JIULIDADI":{"n":"九黎大帝","rc":"诸天人族","cp":"荒古中州九黎","al":["九黎大帝","九黎图铸造者"]},"CHAR-YUHUADADI":{"n":"羽化大帝","rc":"诸天人族","cp":"荒古早期羽化神朝","al":["羽化大帝","中州羽化始祖"]},"CHAR-SHENGTI-FIRST":{"n":"荒古第一代大成圣体","rc":"诸天人族","cp":"荒古北斗","al":["荒古第一代大成圣体","平禁区圣体始祖"]},"CHAR-HENRENBRO":{"n":"幼年狠人兄长","rc":"诸天人族","cp":"南岭寒村/羽化天坛","al":["幼年狠人兄长","圣体血脉幼兄"]},"CHAR-YUHUZHUJI":{"n":"羽化天坛主祭老祖","rc":"诸天人族","cp":"荒古鼎盛羽化神朝","al":["羽化天坛主祭老祖","夺血献祭黑手"]},"CHAR-HG-JIJIAZHU":{"n":"荒古姬家二世主","rc":"诸天人族","cp":"荒古南域姬家","al":["荒古姬家二世主","虚空大帝亲子护族人"]},"CHAR-HG-JIANGZHU":{"n":"荒古姜家二世主","rc":"诸天人族","cp":"荒古北域姜家","al":["荒古姜家二世主","恒宇炉执掌嗣"]},"CHAR-ZHANGLIN":{"n":"张林","rc":"诸天人族","cp":"荒古末北域源脉","al":["张林","源天祖师后辈大成源天师"]},"CHAR-XUEYUEQING":{"n":"南岭妖皇雪月清","rc":"太古万族与妖族","cp":"荒古妖族与星空古路","al":["南岭妖皇雪月清","南岭妖皇"]},"CHAR-HG-GULUSHI":{"n":"砍柴古圣（荒古试炼使）","rc":"诸天人族","cp":"荒古百帝试炼路","al":["砍柴古圣（荒古试炼使）","荒古接引使"]},"CHAR-DC-SHENGSHI":{"n":"上古地球圣师之首","rc":"诸天人族","cp":"断层期上古全盛地球","al":["上古地球圣师之首","昆仑护星大圣师"]},"CHAR-YAOYAOZUFU":{"n":"上古妖妖祖父","rc":"诸天人族","cp":"断层期上古地球","al":["上古妖妖祖父","地球上古圣皇宿老"]},"CHAR-DC-XILINSHUAI":{"n":"断层期西林叛帅","rc":"诸天人族","cp":"断层期地球西林军","al":["断层期西林叛帅","背刺内奸统领"]},"CHAR-DC-LAOJIANG":{"n":"天庭留守断臂老将","rc":"诸天人族","cp":"断层期第一山裂隙","al":["天庭留守断臂老将","上苍裂口守望兵"]},"CHAR-DC-SHIMOLING":{"n":"初裂轮回守磨灵","rc":"仙器灵身","cp":"断层期初裂轮回路","al":["初裂轮回守磨灵","轮回路初刻者残念"]},"CHAR-DC-TIANSHI":{"n":"史前阳间老天师","rc":"诸天人族","cp":"断层期阳间龙窝","al":["史前阳间老天师","场域天书传薪者"]},"CHAR-DC-XIANQIN":{"n":"后文明先秦守藏人","rc":"诸天人族","cp":"断层末期折叠地球","al":["后文明先秦守藏人","折叠秘境封山道人"]}};
  const ALIAS_ERA = {"遮天:叶凡":"CHAR-YEFAN","遮天:叶黑":"CHAR-YEFAN","遮天:圣体":"CHAR-YEFAN","遮天:天庭之主":"CHAR-YEFAN","遮天:叶天帝":"CHAR-YEFAN","遮天:小叶子":"CHAR-YEFAN","遮天:狠人大帝":"CHAR-HENREN","遮天:女帝":"CHAR-HENREN","遮天:吞天大帝":"CHAR-HENREN","遮天:南岭天帝":"CHAR-HENREN","遮天:白衣女帝":"CHAR-HENREN","遮天:小囡囡":"CHAR-XIAONANNAN","遮天:囡囡":"CHAR-XIAONANNAN","遮天:无始大帝":"CHAR-WUSHI","遮天:先天圣体道胎":"CHAR-WUSHI","遮天:段德":"CHAR-CAOYUSHENG","遮天:无良道士":"CHAR-CAOYUSHENG","遮天:缺德道士":"CHAR-CAOYUSHENG","遮天:段胖子":"CHAR-CAOYUSHENG","遮天:黑皇":"CHAR-HEIHUANG","遮天:大黑狗":"CHAR-HEIHUANG","遮天:死狗":"CHAR-HEIHUANG","遮天:狗皇":"CHAR-HEIHUANG","遮天:庞博":"CHAR-PANGBO","遮天:庞妖神":"CHAR-PANGBO","遮天:妖帝后人盟主":"CHAR-PANGBO","遮天:姬紫月":"CHAR-JIZIYUE","遮天:紫月":"CHAR-JIZIYUE","遮天:小月亮":"CHAR-JIZIYUE","遮天:天庭帝后":"CHAR-JIZIYUE","遮天:姜太虚":"CHAR-JIANGTAIXU","遮天:白衣神王":"CHAR-JIANGTAIXU","遮天:东荒神王":"CHAR-JIANGTAIXU","遮天:安妙依":"CHAR-ANMIAOYI","遮天:妙欲庵传人":"CHAR-ANMIAOYI","遮天:安仙子":"CHAR-ANMIAOYI","遮天:盖九幽":"CHAR-GAIJIUYOU","遮天:九幽准帝":"CHAR-GAIJIUYOU","遮天:人族护道者":"CHAR-GAIJIUYOU","遮天:姬皓月":"CHAR-JIHAOYUE","遮天:姬家神体":"CHAR-JIHAOYUE","遮天:摇光圣子":"CHAR-YAOGUANG","遮天:摇光":"CHAR-YAOGUANG","遮天:摇光王":"CHAR-YAOGUANG","遮天:华云飞":"CHAR-HUAYUNFEI","遮天:星峰少主":"CHAR-HUAYUNFEI","遮天:颜如玉":"CHAR-YANRUYU","遮天:妖族公主":"CHAR-YANRUYU","遮天:青帝十九代孙":"CHAR-YANRUYU","遮天:神蚕公主":"CHAR-SHENCAN","遮天:神蚕小公主":"CHAR-SHENCAN","遮天:圣皇子":"CHAR-SHENGHUANGZI","遮天:猴子":"CHAR-SHENGHUANGZI","遮天:斗战圣猿皇子":"CHAR-SHENGHUANGZI","遮天:王腾":"CHAR-WANGTENG","遮天:北帝":"CHAR-WANGTENG","遮天:乱古传人":"CHAR-WANGTENG","遮天:老疯子":"CHAR-LAOFENGZI","遮天:天璇疯老人":"CHAR-LAOFENGZI","遮天:夏九幽":"CHAR-XIAJIUYOU","遮天:九幽少女":"CHAR-XIAJIUYOU","遮天:秦瑶":"CHAR-QINYAO","遮天:秦妖女":"CHAR-QINYAO","遮天:姚曦":"CHAR-YAOXI","遮天:摇光圣女":"CHAR-YAOXI","遮天:彩云仙子":"CHAR-CAIYUN","遮天:姜家太上":"CHAR-CAIYUN","遮天:李若愚":"CHAR-LIRUOYU","遮天:拙峰老人":"CHAR-LIRUOYU","遮天:孔雀王":"CHAR-KONGQUEWANG","遮天:妖族大能":"CHAR-KONGQUEWANG","遮天:青蛟王":"CHAR-QINGJIAOWANG","遮天:小世界之主":"CHAR-QINGJIAOWANG","遮天:金翅小鹏王":"CHAR-XIAOPENGWANG","遮天:小鹏王":"CHAR-XIAOPENGWANG","遮天:老鹏王":"CHAR-LAOPENGWANG","遮天:东荒大妖王":"CHAR-LAOPENGWANG","遮天:涂飞":"CHAR-TUFEI","遮天:大寇子孙":"CHAR-TUFEI","遮天:李黑水":"CHAR-LIHEISHUI","遮天:黑水大寇孙":"CHAR-LIHEISHUI","遮天:姜怀仁":"CHAR-JIANGHUAIREN","遮天:厚脸大寇孙":"CHAR-JIANGHUAIREN","遮天:吴中天":"CHAR-WUZHONGTIAN","遮天:吴道孙":"CHAR-WUZHONGTIAN","遮天:涂天":"CHAR-TUTIAN","遮天:大寇之首":"CHAR-TUTIAN","遮天:张五爷":"CHAR-ZHANGWUYE","遮天:源天师后人":"CHAR-ZHANGWUYE","遮天:姜逸飞":"CHAR-JIANGYIFEI","遮天:姜家第一传人":"CHAR-JIANGYIFEI","遮天:姜婷婷":"CHAR-JIANGTINGTING","遮天:太阴神女":"CHAR-JIANGTINGTING","遮天:紫霞":"CHAR-ZIXIA","遮天:紫府圣女":"CHAR-ZIXIA","遮天:夏一鸣":"CHAR-XIAYIMING","遮天:大夏皇子":"CHAR-XIAYIMING","遮天:叶瞳":"CHAR-YETONG","遮天:太阳圣皇血裔":"CHAR-YETONG","遮天:叶凡大弟子":"CHAR-YETONG","遮天:东方野":"CHAR-DONGFANGYE","遮天:南岭蛮王":"CHAR-DONGFANGYE","遮天:厉天":"CHAR-LITIAN","遮天:叶凡护卫战将":"CHAR-LITIAN","遮天:燕一夕":"CHAR-YANYIXI","遮天:道一弃徒":"CHAR-YANYIXI","遮天:南妖":"CHAR-NANYAO","遮天:齐麟":"CHAR-NANYAO","遮天:齐祸水":"CHAR-QIHUOSHUI","遮天:南岭小妖女":"CHAR-QIHUOSHUI","遮天:天皇子":"CHAR-TIANHUANGZI","遮天:神之子":"CHAR-TIANHUANGZI","遮天:火麒子":"CHAR-HUOQIZI","遮天:麒麟皇子":"CHAR-HUOQIZI","遮天:火麟儿":"CHAR-HUOLINER","遮天:麒麟皇女":"CHAR-HUOLINER","遮天:凰虚道":"CHAR-HUANGXUDAO","遮天:血凰皇子":"CHAR-HUANGXUDAO","遮天:元古":"CHAR-YUANGU","遮天:原始湖皇子":"CHAR-YUANGU","遮天:龙女":"CHAR-LONGNV","遮天:万龙皇女":"CHAR-LONGNV","遮天:黄金天女":"CHAR-HUANGJINTIANNV","遮天:黄金古皇女":"CHAR-HUANGJINTIANNV","遮天:石皇":"CHAR-SHIHUANG-ZT","遮天:不死山至尊":"CHAR-SHIHUANG-ZT","遮天:弃天至尊":"CHAR-QITIAN","遮天:禁区至尊":"CHAR-QITIAN","遮天:长生天尊":"CHAR-CHANGSHENG","遮天:者字秘之主":"CHAR-CHANGSHENG","遮天:轮回之主":"CHAR-LUNHUIZHU","遮天:轮回海至尊":"CHAR-LUNHUIZHU","遮天:逍遥天尊":"CHAR-XIAOYAO","遮天:行字秘开创者":"CHAR-XIAOYAO","遮天:大成圣体":"CHAR-DACHENGSHENGTI","遮天:神祇念":"CHAR-DACHENGSHENGTI","遮天:荒古前贤":"CHAR-DACHENGSHENGTI","遮天:老金乌":"CHAR-LAOJINWU","遮天:金乌大帝":"CHAR-LAOJINWU","遮天:宣明":"CHAR-XUANMING","遮天:霸体祖星至尊":"CHAR-XUANMING","遮天:帝天":"CHAR-DITIAN","遮天:神话古路至尊":"CHAR-DITIAN","遮天:大魔神":"CHAR-DAMOSHEN","遮天:九黎魔主":"CHAR-DAMOSHEN","遮天:戚天":"CHAR-QITIAN-GULU","遮天:龙马搭档对手":"CHAR-QITIAN-GULU","遮天:卫易":"CHAR-WEIYI","遮天:天璇守墓人":"CHAR-WEIYI","遮天:人魔老爷子":"CHAR-RENMO","遮天:东方太一":"CHAR-RENMO","遮天:齐罗":"CHAR-QILUO","遮天:杀手天庭传人":"CHAR-QILUO","遮天:吴清风":"CHAR-WUQINGFENG","遮天:灵墟长老":"CHAR-WUQINGFENG","遮天:韩长老":"CHAR-HANZHANGLAO","遮天:灵墟药园长老":"CHAR-HANZHANGLAO","遮天:韩飞羽":"CHAR-HANFEIYU","遮天:薇薇":"CHAR-WEIWEI","遮天:摇光仙苗":"CHAR-WEIWEI","遮天:李小曼":"CHAR-LIXIAOMAN","遮天:张文昌":"CHAR-ZHANGWENCHANG","遮天:柳依依":"CHAR-LIUYIYI","遮天:周毅":"CHAR-ZHOUYI","遮天:林佳":"CHAR-LINJIA","遮天:王子文":"CHAR-WANGZIWEN","遮天:凯德":"CHAR-KAIDE","遮天:鳄祖":"CHAR-EZU","遮天:荧惑大妖神":"CHAR-EZU","遮天:妖月空":"CHAR-YAOYUEKONG","遮天:天妖宫少主":"CHAR-YAOYUEKONG","遮天:姬碧月":"CHAR-JIBIYUE","遮天:姬惠":"CHAR-JIHUI","遮天:姬海月":"CHAR-JIHAIYUE","遮天:姬成道":"CHAR-JICHENGDAO","遮天:姬家太上":"CHAR-JICHENGDAO","遮天:姬子":"CHAR-JIZI","遮天:虚空大帝亲子":"CHAR-JIZI","遮天:欧阳晔":"CHAR-OUYANGYE","遮天:源术宗师":"CHAR-OUYANGYE","遮天:柳寇":"CHAR-LIUKOU","遮天:柳枫晚辈":"CHAR-LIUKOU","遮天:柳枫":"CHAR-LIUFENG","遮天:十三大寇真身":"CHAR-LIUFENG","遮天:吴道":"CHAR-WUDAO","遮天:十三大寇宿老":"CHAR-WUDAO","遮天:李恒":"CHAR-LIHENG","遮天:黑水祖父":"CHAR-LIHENG","遮天:姜义":"CHAR-JIANGYI","遮天:怀仁祖父":"CHAR-JIANGYI","遮天:姜逸晨":"CHAR-JIANGYICHEN","遮天:姜采萱":"CHAR-JIANGCAIXUAN","遮天:神王后裔":"CHAR-JIANGCAIXUAN","遮天:姜汉忠":"CHAR-JIANGHANZHONG","遮天:姜家忠仆宿老":"CHAR-JIANGHANZHONG","遮天:杨怡":"CHAR-YANGYI","遮天:瑶池圣女":"CHAR-YANGYI","遮天:大夏皇主":"CHAR-DAXIAHUANGZHU","遮天:九黎皇主":"CHAR-JIULIHUANGZHU","遮天:古华皇主":"CHAR-GUHUAHUANGZHU","遮天:奇士府老府主":"CHAR-QISHIFUZHU","遮天:奇士府之主":"CHAR-QISHIFUZHU","遮天:王冲霄":"CHAR-WANGCHONGXIAO","遮天:中州人王体":"CHAR-WANGCHONGXIAO","遮天:伊轻舞":"CHAR-YIQINGWU","遮天:广寒仙子":"CHAR-YIQINGWU","遮天:金赤霄":"CHAR-JINCHIXIAO","遮天:北原金家宿老":"CHAR-JINCHIXIAO","遮天:雷勃":"CHAR-LEIBO","遮天:二愣子":"CHAR-LEIBO","遮天:龙马":"CHAR-LONGMA","遮天:负河图骏马":"CHAR-LONGMA","遮天:小松":"CHAR-XIAOSONG","遮天:紫貂松鼠":"CHAR-XIAOSONG","遮天:叶凡二弟子":"CHAR-XIAOSONG","遮天:花花":"CHAR-HUAHUA","遮天:佛门转世神童":"CHAR-HUAHUA","遮天:叶凡三弟子":"CHAR-HUAHUA","遮天:叶依水":"CHAR-YEYISHUI","遮天:叶凡之子":"CHAR-YEYISHUI","遮天:小紫":"CHAR-XIAOZI","遮天:叶紫":"CHAR-XIAOZI","遮天:叶凡姬紫月之女":"CHAR-XIAOZI","遮天:晨溪":"CHAR-CHENXI","遮天:寇晓晓":"CHAR-KOUXIAOXIAO","遮天:一朵相似的花":"CHAR-KOUXIAOXIAO","遮天:乌鸦道人":"CHAR-WUYADAOREN","遮天:神蚕道人":"CHAR-SHENCANDAOREN","遮天:神蚕皇叔":"CHAR-SHENCANDAOREN","遮天:源神":"CHAR-YUANSHEN","遮天:太初诡灵":"CHAR-YUANSHEN","遮天:源鬼":"CHAR-YUANGUI","遮天:红毛诅咒之王":"CHAR-YUANGUI","遮天:不死道人":"CHAR-BUSIDAOREN","遮天:天皇信仰恶身":"CHAR-BUSIDAOREN","遮天:神墟之主":"CHAR-SHENXUZHU","遮天:浑拓大圣":"CHAR-HUNTUO","遮天:劝架大圣":"CHAR-HUNTUO","遮天:霸王":"CHAR-BAWANG","遮天:星空古路霸体":"CHAR-BAWANG","遮天:莘岚":"CHAR-SHENLAN","遮天:太上仙体传人":"CHAR-SHENLAN","遮天:宁飞":"CHAR-NINGFEI","遮天:飞仙古星第一人":"CHAR-NINGFEI","遮天:向宇飞":"CHAR-XIANGYUFEI","遮天:成道者转世身":"CHAR-XIANGYUFEI","遮天:砍柴老人":"CHAR-KANCHAI","遮天:古路护道者":"CHAR-KANCHAI","乱古:石昊":"CHAR-SHIHao","乱古:小不点":"CHAR-SHIHao","乱古:荒":"CHAR-SHIHao","乱古:昊天":"CHAR-SHIHao","乱古:罪血后代":"CHAR-SHIHao","乱古:荒天帝":"CHAR-SHIHao","乱古:柳神":"CHAR-LIUSHEN","乱古:祭灵大人":"CHAR-LIUSHEN","乱古:焦黑柳树":"CHAR-LIUSHEN","乱古:火灵儿":"CHAR-HUOLINGER","乱古:火国公主":"CHAR-HUOLINGER","乱古:采桑女":"CHAR-HUOLINGER","乱古:云曦":"CHAR-YUNXI","乱古:紫衣少女":"CHAR-YUNXI","乱古:天人族明珠":"CHAR-YUNXI","乱古:清漪":"CHAR-YUECHAN","乱古:月婵次身":"CHAR-YUECHAN","乱古:天仙子":"CHAR-YUECHAN","乱古:月婵":"CHAR-YUECHAN-MAIN","乱古:补天教圣女":"CHAR-YUECHAN-MAIN","乱古:主身":"CHAR-YUECHAN-MAIN","乱古:魔女":"CHAR-MONV","乱古:截天教圣女":"CHAR-MONV","乱古:灵身少女":"CHAR-MONV","乱古:孟天正":"CHAR-MENGTIANZHENG","乱古:大长老":"CHAR-MENGTIANZHENG","乱古:天神书院大长老":"CHAR-MENGTIANZHENG","乱古:曹雨生":"CHAR-CAOYUSHENG","乱古:小胖子":"CHAR-CAOYUSHENG","乱古:曹胖子":"CHAR-CAOYUSHENG","乱古:石毅":"CHAR-SHIYI","乱古:重瞳者":"CHAR-SHIYI","乱古:荒天侯兄长":"CHAR-SHIYI","乱古:十冠王":"CHAR-SHIGUANWANG","乱古:天子":"CHAR-SHIGUANWANG","乱古:世界树传人":"CHAR-SHIGUANWANG","乱古:谪仙":"CHAR-ZHEXIAN","乱古:染血白衣客":"CHAR-ZHEXIAN","乱古:安澜":"CHAR-ANLAN","乱古:异域不朽之王":"CHAR-ANLAN","乱古:黑暗柳神":"CHAR-DARK-LIUSHEN","乱古:界海焦木元神":"CHAR-DARK-LIUSHEN","乱古:盘王":"CHAR-PANWANG","乱古:盘王城之主":"CHAR-PANWANG","乱古:尸骸仙帝":"CHAR-SHIHAIDI","乱古:最早成帝者":"CHAR-SHIHAIDI","乱古:石椅古帝":"CHAR-SHIHAIDI","乱古:石子陵":"CHAR-SHIZILING","乱古:小不点父亲":"CHAR-SHIZILING","乱古:秦怡宁":"CHAR-QINYINING","乱古:石昊母亲":"CHAR-QINYINING","乱古:秦昊":"CHAR-QINHAO","乱古:双骨少年":"CHAR-QINHAO","乱古:石昊胞弟":"CHAR-QINHAO","乱古:小石头":"CHAR-XIAOSHITOU","乱古:石昊亲子":"CHAR-XIAOSHITOU","乱古:天角蚁":"CHAR-TIANJIAOYI","乱古:小蚂蚁":"CHAR-TIANJIAOYI","乱古:金色小人":"CHAR-TIANJIAOYI","乱古:打神石":"CHAR-DASHENSHI","乱古:洁白神石":"CHAR-DASHENSHI","乱古:皇蝶":"CHAR-HUANGDIE","乱古:帝蝶":"CHAR-HUANGDIE","乱古:小塔":"CHAR-XIAOTA","乱古:荒塔残身":"CHAR-XIAOTA","乱古:毛球":"CHAR-MAOQIU","乱古:黄金朱厌":"CHAR-MAOQIU","乱古:小神猿":"CHAR-MAOQIU","乱古:小红":"CHAR-XIAOHONG","乱古:火红雀儿":"CHAR-XIAOHONG","乱古:朱雀真身":"CHAR-XIAOHONG","乱古:重瞳女":"CHAR-CHONGTONGNV","乱古:上古重瞳先驱":"CHAR-CHONGTONGNV","乱古:海神后人":"CHAR-HAISHEN","乱古:莫殇":"CHAR-HAISHEN","乱古:慕炎":"CHAR-MUYAN","乱古:补天阁老祖":"CHAR-MUYAN","乱古:夏幽雨":"CHAR-XIAYOUYU","乱古:补天阁师姐":"CHAR-XIAYOUYU","乱古:女战神":"CHAR-NVZHANSHEN","乱古:逐鹿天骄":"CHAR-NVZHANSHEN","乱古:不老天尊":"CHAR-BULAOTIANZUN","乱古:秦族老祖":"CHAR-BULAOTIANZUN","乱古:秦长生":"CHAR-QINCHANGSHENG","乱古:不老山本宗主":"CHAR-QINCHANGSHENG","乱古:齐道临":"CHAR-QIDAOLIN","乱古:至尊道场师尊":"CHAR-QIDAOLIN","乱古:老道":"CHAR-QIDAOLIN","乱古:帝冲":"CHAR-DICHONG","乱古:仙殿年轻大人":"CHAR-DICHONG","乱古:宁川":"CHAR-NINGCHUAN","乱古:六冠王":"CHAR-NINGCHUAN","乱古:麒麟儿":"CHAR-NINGCHUAN","乱古:钧道":"CHAR-JUNDAO","乱古:古代怪胎":"CHAR-JUNDAO","乱古:孤剑云":"CHAR-GUJIANYUN","乱古:剑谷初代":"CHAR-GUJIANYUN","乱古:小天王":"CHAR-XIAOTIANWANG","乱古:仙院第一人":"CHAR-XIAOTIANWANG","乱古:大须陀":"CHAR-DAXUTUO","乱古:古僧奇才":"CHAR-DAXUTUO","乱古:王曦":"CHAR-WANGXI","乱古:王家明珠":"CHAR-WANGXI","乱古:邀月公主":"CHAR-YAOYUE","乱古:绿陀":"CHAR-LVTUO","乱古:无人区传人":"CHAR-LVTUO","乱古:王长生":"CHAR-WANGCHANGSHENG","乱古:王家老祖":"CHAR-WANGCHANGSHENG","乱古:金太君":"CHAR-JINTAIJUN","乱古:金家太君":"CHAR-JINTAIJUN","乱古:残仙":"CHAR-CANXIAN","乱古:仙殿之主":"CHAR-CANXIAN","乱古:三藏":"CHAR-SANZANG","乱古:黄金葬士":"CHAR-SANZANG","乱古:神冥":"CHAR-SHENMING","乱古:女黄金葬士":"CHAR-SHENMING","乱古:赤龙":"CHAR-CHILONG","乱古:葛沽":"CHAR-CHILONG","乱古:真龙唯一子":"CHAR-CHILONG","乱古:太阴玉兔":"CHAR-YUTU","乱古:小兔子":"CHAR-YUTU","乱古:俞陀":"CHAR-YUTUO","乱古:异域巨头":"CHAR-YUTUO","乱古:昆谛":"CHAR-KUNDI","乱古:异域第一人":"CHAR-KUNDI","乱古:鹤无双":"CHAR-HEWUSHUANG","乱古:无双王":"CHAR-HEWUSHUANG","乱古:赤王":"CHAR-CHIWANG","乱古:时间古兽之王":"CHAR-CHIWANG","乱古:无殇":"CHAR-WUSHANG","乱古:持戟不朽王":"CHAR-WUSHANG","乱古:天下第二":"CHAR-TIANXIADIER","乱古:真凰仙王伴侣":"CHAR-TIANXIADIER","乱古:鸟爷":"CHAR-NIAOYE","乱古:虚神界看门老头":"CHAR-NIAOYE","乱古:禁区之主":"CHAR-JINQUZHU","乱古:半颗雪白头骨":"CHAR-JINQUZHU","乱古:石云峰":"CHAR-SHIYUNFENG","乱古:老族长":"CHAR-SHIYUNFENG","乱古:石林虎":"CHAR-SHILINHU","乱古:狩猎队长":"CHAR-SHILINHU","乱古:石飞蛟":"CHAR-SHIFEIJIAO","乱古:石清风":"CHAR-SHIQINGFENG","乱古:石村二当家":"CHAR-SHIQINGFENG","乱古:清风":"CHAR-SHIQINGFENG","乱古:大红鸟":"CHAR-DAHONGNIAO","乱古:秃毛鹤":"CHAR-DAHONGNIAO","乱古:九头狮子":"CHAR-JIUTOUSHI","乱古:黄金九头狮":"CHAR-JIUTOUSHI","乱古:穆青":"CHAR-MUQING","乱古:八百子弟兵统领":"CHAR-MUQING","乱古:雨紫陌":"CHAR-YUZIMO","乱古:雨王":"CHAR-YUWANG","乱古:武王":"CHAR-WUWANG","乱古:石家老王爷":"CHAR-WUWANG","乱古:石渊":"CHAR-SHIYUAN","乱古:卓云长老":"CHAR-ZHUOYUN","乱古:熊飞":"CHAR-XIONGFEI","乱古:暴猿长老":"CHAR-XIONGFEI","乱古:补天阁主":"CHAR-BUTIANGEZHU","乱古:补天阁之主":"CHAR-BUTIANGEZHU","乱古:鲲鹏子":"CHAR-KUNPENGZI","乱古:韩天":"CHAR-HANTIAN","乱古:火皇":"CHAR-HUOHUANG","乱古:火灵儿之父":"CHAR-HUOHUANG","乱古:鹏九":"CHAR-PENGJIU","乱古:石国大统领":"CHAR-PENGJIU","乱古:域使":"CHAR-YUSHI","乱古:虚神界使者":"CHAR-YUSHI","乱古:黄羽":"CHAR-HUANGYU","乱古:七神之一":"CHAR-HUANGYU","乱古:银坤":"CHAR-YINKUN","乱古:七神天国刺客":"CHAR-YINKUN","乱古:元青":"CHAR-YUANQING","乱古:苛待石昊长老":"CHAR-YUANQING","乱古:幽宇":"CHAR-YOUYU","乱古:天人族初代":"CHAR-YOUYU","乱古:栖霞":"CHAR-QIXIA","乱古:天人族宿老":"CHAR-QIXIA","乱古:曼珠沙华":"CHAR-MANZHUSHAHUA","乱古:凤舞":"CHAR-FENGWU","乱古:天仙书院翘楚":"CHAR-FENGWU","乱古:蓝一尘":"CHAR-LANYICHEN","乱古:仙金灵人":"CHAR-LANYICHEN","乱古:洛道":"CHAR-LUODAO","乱古:路易":"CHAR-LUYI","乱古:冥子":"CHAR-MINGZI","乱古:冥土传人":"CHAR-MINGZI","乱古:藤一":"CHAR-TENGYI","乱古:二秃子":"CHAR-ERTUZI","乱古:孔雀神主老友":"CHAR-ERTUZI","乱古:孔雀神主":"CHAR-KONGQUESHENZHU","乱古:柳神故旧":"CHAR-KONGQUESHENZHU","乱古:精璧大爷":"CHAR-JINGBIDAYE","乱古:鸟爷搭档":"CHAR-JINGBIDAYE","乱古:风行天":"CHAR-FENGXINGTIAN","乱古:风族传人":"CHAR-FENGXINGTIAN","乱古:莫道":"CHAR-MODAO","乱古:异域年轻王者":"CHAR-MODAO","乱古:堕神子":"CHAR-DUOSHENZI","乱古:紫日天君":"CHAR-ZIRITIANJUN","乱古:蓝仙":"CHAR-LANXIAN","乱古:独孤云":"CHAR-DUGUYUN","乱古:守护者后人":"CHAR-DUGUYUN","乱古:卫家四凰":"CHAR-WEIJIAHUANG","乱古:四凰天女":"CHAR-WEIJIAHUANG","乱古:王十":"CHAR-WANGSHI","乱古:王家十龙之末":"CHAR-WANGSHI","乱古:金展":"CHAR-JINZHAN","乱古:金家第一传人":"CHAR-JINZHAN","乱古:赤蒙泓":"CHAR-CHIMENGHONG","乱古:赤王后裔":"CHAR-CHIMENGHONG","乱古:帝昆":"CHAR-DIKUN","乱古:异域老至尊":"CHAR-DIKUN","乱古:蒲魔王":"CHAR-PUMOWANG","乱古:异域魔植王":"CHAR-PUMOWANG","乱古:混元仙王":"CHAR-HUNYUANXIANWANG","乱古:盘王挚友":"CHAR-HUNYUANXIANWANG","乱古:仙金道人":"CHAR-XIANJINDAOREN","乱古:敖晟":"CHAR-AOSHENG","乱古:仙域设伏仙王":"CHAR-AOSHENG","乱古:太始":"CHAR-TAISHI","乱古:仙域三王之一":"CHAR-TAISHI","乱古:元初":"CHAR-YUANCHU","乱古:水晶头骨":"CHAR-SHUIJINGTOUGU","乱古:禁区三灵之一":"CHAR-SHUIJINGTOUGU","圣墟:楚风":"CHAR-CHUFENG","圣墟:楚魔头":"CHAR-CHUFENG","圣墟:楚人贩子":"CHAR-CHUFENG","圣墟:吴轮回":"CHAR-CHUFENG","圣墟:姬大德":"CHAR-CHUFENG","圣墟:曹德":"CHAR-CHUFENG","圣墟:周正德":"CHAR-CHUFENG","圣墟:楚萝莉":"CHAR-CHUFENG","圣墟:大盗楚萝莉":"CHAR-CHUFENG","圣墟:楚终极":"CHAR-CHUFENG","圣墟:楚天帝":"CHAR-CHUFENG","圣墟:妖妖":"CHAR-YAOYAO","圣墟:上古天女":"CHAR-YAOYAO","圣墟:星空下第一人":"CHAR-YAOYAO","圣墟:林诺依":"CHAR-LINNUOYI","圣墟:诺依":"CHAR-LINNUOYI","圣墟:大齐皇主转修":"CHAR-LINNUOYI","圣墟:周曦":"CHAR-ZHOUXI","圣墟:少女曦":"CHAR-ZHOUXI","圣墟:雍州明珠":"CHAR-ZHOUXI","圣墟:九道一":"CHAR-JIUDAOYI","圣墟:老皮":"CHAR-JIUDAOYI","圣墟:第一山大师伯":"CHAR-JIUDAOYI","圣墟:狗皇":"CHAR-HEIHUANG","圣墟:腐烂大黑狗":"CHAR-HEIHUANG","圣墟:黑皇暮年":"CHAR-HEIHUANG","圣墟:腐尸":"CHAR-CAOYUSHENG","圣墟:段德暮年":"CHAR-CAOYUSHENG","圣墟:第一山二师伯":"CHAR-CAOYUSHENG","圣墟:黄牛":"CHAR-HUANGNIU","圣墟:神兽小黄牛":"CHAR-HUANGNIU","圣墟:秦珞音":"CHAR-QINLUOYIN","圣墟:大梦净土圣女":"CHAR-QINLUOYIN","圣墟:映谪仙":"CHAR-YINGZHEXIAN","圣墟:亚仙族神女":"CHAR-YINGZHEXIAN","圣墟:太武":"CHAR-TAIWU","圣墟:太武天尊":"CHAR-TAIWU","圣墟:大渊黑手":"CHAR-TAIWU","圣墟:武疯子":"CHAR-WUFENGZI","圣墟:阳间武皇":"CHAR-WUFENGZI","圣墟:黎龘":"CHAR-LIDA","圣墟:史前大黑手":"CHAR-LIDA","圣墟:黎三龙":"CHAR-LIDA","圣墟:大黑牛":"CHAR-DAHEINIU","圣墟:大力牛魔拳王":"CHAR-DAHEINIU","圣墟:欧阳风":"CHAR-OUYANGFENG","圣墟:欧阳大爷":"CHAR-OUYANGFENG","圣墟:斜眼蛤蟆":"CHAR-OUYANGFENG","圣墟:老驴":"CHAR-LAOLV","圣墟:吕飞扬":"CHAR-LAOLV","圣墟:东北虎":"CHAR-DONGBEIHU","圣墟:西伯利亚虎王":"CHAR-DONGBEIHU","圣墟:小道士":"CHAR-XIAODAOSHI","圣墟:楚风秦珞音之子":"CHAR-XIAODAOSHI","圣墟:映晓晓":"CHAR-YINGXIAOXIAO","圣墟:银发小萝莉":"CHAR-YINGXIAOXIAO","圣墟:映无敌":"CHAR-YINGWUDI","圣墟:亚仙族大舅哥":"CHAR-YINGWUDI","圣墟:楚致远":"CHAR-CHUZHIYUAN","圣墟:楚风父亲":"CHAR-CHUZHIYUAN","圣墟:王静":"CHAR-WANGJING","圣墟:楚风母亲":"CHAR-WANGJING","圣墟:姜洛神":"CHAR-JIANGLUOSHEN","圣墟:菩提基因国民女神":"CHAR-JIANGLUOSHEN","圣墟:夏千语":"CHAR-XIAQIANYU","圣墟:玉虚宫清冷仙子":"CHAR-XIAQIANYU","圣墟:陆通":"CHAR-LUTONG","圣墟:通天虫洞老头子":"CHAR-LUTONG","圣墟:魏恒":"CHAR-WEIHENG","圣墟:西林族老祖":"CHAR-WEIHENG","圣墟:钧驮":"CHAR-JUNTUO","圣墟:小阴间第一人":"CHAR-JUNTUO","圣墟:老古":"CHAR-LAOGU","圣墟:黎龘幼弟":"CHAR-LAOGU","圣墟:雍州霸主":"CHAR-ZHOUZHENGDE","圣墟:浑弈":"CHAR-HUNYI","圣墟:武疯子幼徒":"CHAR-HUNYI","圣墟:弥天":"CHAR-MITIAN","圣墟:六耳猕猴少主":"CHAR-MITIAN","圣墟:弥清":"CHAR-MIQING","圣墟:六耳明珠":"CHAR-MIQING","圣墟:赤峰":"CHAR-CHIFENG","圣墟:九头鸟神王":"CHAR-CHIFENG","圣墟:莫风":"CHAR-MOFENG","圣墟:莫家人王少主":"CHAR-MOFENG","圣墟:恒王":"CHAR-HENGWANG","圣墟:阳间恒族之主":"CHAR-HENGWANG","圣墟:洛天仙":"CHAR-LUOTIANXIAN","圣墟:上苍女道祖":"CHAR-LUOTIANXIAN","圣墟:帝骨哥":"CHAR-DIGUGE","圣墟:上苍准仙帝盟友":"CHAR-DIGUGE","圣墟:道陵":"CHAR-DAOLING","圣墟:上苍战将道祖":"CHAR-DAOLING","圣墟:魔祖":"CHAR-MOZU","圣墟:上苍魔道巨擘":"CHAR-MOZU","圣墟:白鸦":"CHAR-BAIYA","圣墟:禁忌绝顶鸦皇":"CHAR-BAIYA","圣墟:魂河无上":"CHAR-HUNHEWUSHANG","圣墟:魂河守关无上":"CHAR-HUNHEWUSHANG","圣墟:古地府主事":"CHAR-GUDIFUZHU","圣墟:阴府无上":"CHAR-GUDIFUZHU","圣墟:四极浮土巨头":"CHAR-SIJIJUTOU","圣墟:浮土无上":"CHAR-SIJIJUTOU","圣墟:堕落道祖":"CHAR-DUOLUODAOZU","圣墟:上苍叛变道祖":"CHAR-DUOLUODAOZU","圣墟:高原六大始祖":"CHAR-LIUSHIZU","圣墟:厄土始祖（六祖完本设定）":"CHAR-LIUSHIZU","圣墟:苍狼王":"CHAR-CANGLANGWANG","圣墟:银翅天神":"CHAR-YINCHITIANSHEN","圣墟:金刚":"CHAR-JINGANG","圣墟:暴猿王":"CHAR-JINGANG","圣墟:白蛇":"CHAR-BAISHE","圣墟:太行白仙":"CHAR-BAISHE","圣墟:卢诗韵":"CHAR-LUSHIYUN","圣墟:陈洛言":"CHAR-CHENLUOYAN","圣墟:用剑宗师":"CHAR-CHENLUOYAN","圣墟:熊坤":"CHAR-XIONGKUN","圣墟:胡生":"CHAR-HUSHENG","圣墟:龙大宇":"CHAR-LONGDAYU","圣墟:怪龙":"CHAR-LONGDAYU","圣墟:楚风背锅苦主":"CHAR-LONGDAYU","圣墟:罗世荣":"CHAR-LUOSHIRONG","圣墟:天神族少神":"CHAR-LUOSHIRONG","圣墟:元世成":"CHAR-YUANSHICHENG","圣墟:元媛":"CHAR-YUANYUAN","圣墟:齐嵘":"CHAR-QIRONG","圣墟:天尊传承者":"CHAR-QIRONG","圣墟:弥鸿":"CHAR-MIHONG","圣墟:六耳老宿":"CHAR-MIHONG","圣墟:萧遥":"CHAR-XIAOYAO-SX","圣墟:清音":"CHAR-QINGYIN","圣墟:秦珞音阳间转生身":"CHAR-QINGYIN","圣墟:明叔":"CHAR-MINGSHU","圣墟:轮回路护道残灵":"CHAR-MINGSHU","圣墟:周尚":"CHAR-ZHOUSHANG","圣墟:羽尚":"CHAR-YUSHANG","圣墟:天帝旧部忠烈血裔":"CHAR-YUSHANG","圣墟:蚕皇":"CHAR-CANHUANG","圣墟:古青":"CHAR-GUQING","圣墟:叶天帝记名传人渊源":"CHAR-GUQING","圣墟:沅族准天尊":"CHAR-YUANZU","圣墟:罗洪":"CHAR-LUOHONG","圣墟:阎洛":"CHAR-YANLUO","圣墟:尸族少主":"CHAR-YANLUO","圣墟:西林神子":"CHAR-XILINSHENZI","圣墟:叛族年轻领军":"CHAR-XILINSHENZI","圣墟:宇文风":"CHAR-YUWENFENG","圣墟:域外降临老怪":"CHAR-YUWENFENG","圣墟:白凤":"CHAR-BAIFENG","圣墟:九命猫王":"CHAR-JIUMINGMAO","圣墟:猫王":"CHAR-JIUMINGMAO","圣墟:四劫雀主":"CHAR-SIJIEQUE","圣墟:机械族圣子":"CHAR-JIXIEZI","圣墟:金属进化天骄":"CHAR-JIXIEZI","圣墟:佛族金身罗汉":"CHAR-FOZULUOHAN","圣墟:阳间佛门传人":"CHAR-FOZULUOHAN","圣墟:道族传人":"CHAR-DAOZUCHUANREN","圣墟:阳间道门天骄":"CHAR-DAOZUCHUANREN","圣墟:始魔族传人":"CHAR-SHIMOZU","圣墟:天仙族圣女":"CHAR-TIANXIANNV","圣墟:灵族宿老":"CHAR-LINGZULAO","圣墟:幽冥族老祖":"CHAR-YOUMINGLAO","圣墟:黄尚":"CHAR-HUANGSHANG","圣墟:火精族王者":"CHAR-HUANGSHANG","圣墟:通天虫主":"CHAR-CHONGZHU","圣墟:星空渡口执事":"CHAR-CHONGZHU","圣墟:黑血平台主事":"CHAR-HEIXUEZHU","圣墟:地下悬赏头目":"CHAR-HEIXUEZHU","圣墟:原兽平台名嘴":"CHAR-YUANSHOUZHU","圣墟:星空解说宿老":"CHAR-YUANSHOUZHU","圣墟:羽化遗臣":"CHAR-YUHUAYICHEN","圣墟:第一山看山童老":"CHAR-YUHUAYICHEN","帝落:脚印准仙帝":"CHAR-JIAOYINDI","帝落:堤坝无名准仙帝":"CHAR-JIAOYINDI","仙古:无终仙王":"CHAR-WUZHONG","仙古:无终之主":"CHAR-WUZHONG","仙古:六道轮回仙王":"CHAR-LIUDAO","仙古:轮回仙王":"CHAR-LIUDAO","仙古:柳神":"CHAR-LIUSHEN","仙古:仙古祖祭灵":"CHAR-LIUSHEN","神话:帝尊":"CHAR-DIZUN","神话:古天庭之主":"CHAR-DIZUN","太古:不死天皇":"CHAR-BUSITIANHUANG","太古:五色神凰":"CHAR-BUSITIANHUANG","太古:万族共尊":"CHAR-BUSITIANHUANG","太古:斗战圣皇":"CHAR-DOUZHAN","太古:太古战皇":"CHAR-DOUZHAN","荒古:虚空大帝":"CHAR-XUKONG","荒古:姬家始祖":"CHAR-XUKONG","荒古:狠人大帝":"CHAR-HENREN","荒古:持面具小女孩":"CHAR-HENREN","荒古:羽化覆灭者":"CHAR-HENREN","荒古:无始大帝":"CHAR-WUSHI","荒古:荒古镇世大帝":"CHAR-WUSHI","断层:妖妖":"CHAR-YAOYAO","断层:上古地球第一天女":"CHAR-YAOYAO","帝落:苍帝":"CHAR-CANGDI","帝落:界海黑暗准仙帝":"CHAR-CANGDI","帝落:鸿帝":"CHAR-HONGDI","帝落:界海四帝之一":"CHAR-HONGDI","帝落:羽帝":"CHAR-YUDI","帝落:弑魂箭准仙帝":"CHAR-YUDI","帝落:灭世老人":"CHAR-MIESHILAOREN","帝落:九幽獓始祖":"CHAR-MIESHILAOREN","仙古:九叶剑草":"CHAR-JIUYEJIANCAO","仙古:十凶剑草":"CHAR-JIUYEJIANCAO","仙古:鲲鹏":"CHAR-KUNPENG","仙古:太古十凶鲲鹏真身":"CHAR-KUNPENG","仙古:雷帝":"CHAR-LEIDI","仙古:十凶雷帝":"CHAR-LEIDI","仙古:真龙":"CHAR-ZHENLONG","仙古:十凶之首仙王":"CHAR-ZHENLONG","神话:川英":"CHAR-CHUANYING","神话:古天庭第一神将":"CHAR-CHUANYING","神话:灵宝天尊":"CHAR-LINGBAO","神话:组字秘与诛仙阵主":"CHAR-LINGBAO","神话:道德天尊":"CHAR-DAODE","神话:神话开篇天尊（与后世通灵老子分属两实体）":"CHAR-DAODE","神话:渡劫天尊":"CHAR-CAOYUSHENG","神话:曹雨生神话世":"CHAR-CAOYUSHENG","神话:元始天尊":"CHAR-YUANSHI","神话:神话攻伐天尊":"CHAR-YUANSHI","太古:太阳圣皇":"CHAR-SHUANGHUANG","太古:人族太古始祖皇":"CHAR-SHUANGHUANG","太古:太阴人皇":"CHAR-TAIYINRENHUANG","太古:人族太阴古皇":"CHAR-TAIYINRENHUANG","太古:神蚕古皇":"CHAR-SHENCANHUANG","太古:九变古皇":"CHAR-SHENCANHUANG","太古:斗战胜佛":"CHAR-DOUZHANSHENGFO","太古:圣皇胞弟":"CHAR-DOUZHANSHENGFO","太古:万龙皇":"CHAR-WANLONGHUANG","太古:麒麟古皇":"CHAR-QILINHUANG","荒古:恒宇大帝":"CHAR-HENGYU","荒古:姜家始祖":"CHAR-HENGYU","荒古:西皇母":"CHAR-XIHUANGMU","荒古:瑶池始祖":"CHAR-XIHUANGMU","荒古:无始之母":"CHAR-XIHUANGMU","荒古:乱古大帝":"CHAR-LUANGUDADI","荒古:百败成帝者":"CHAR-LUANGUDADI","荒古:太皇":"CHAR-TAIHUANG","荒古:大夏始祖":"CHAR-TAIHUANG","荒古:阿弥陀佛大帝":"CHAR-AMITUOFUO","荒古:西漠佛帝":"CHAR-AMITUOFUO","荒古:青帝":"CHAR-QINGDI","荒古:万古青天一株莲":"CHAR-QINGDI","断层:九道一":"CHAR-JIUDAOYI","断层:留守神将老皮":"CHAR-JIUDAOYI","帝落:原初骨文尊王":"CHAR-DILUOWANG","帝落:创法部族老祖":"CHAR-DILUOWANG","帝落:守坝老仙王":"CHAR-SHOUBAWANG","帝落:堤坝守望者":"CHAR-SHOUBAWANG","仙古:天角蚁老祖":"CHAR-LAOTIANJIAOYI","仙古:十凶老天角蚁":"CHAR-LAOTIANJIAOYI","仙古:不死凤凰始祖":"CHAR-ZHENHUANGZU","仙古:十凶真凰":"CHAR-ZHENHUANGZU","仙古:蛄族始祖":"CHAR-GUZUSHIZU","仙古:十凶时空蛄":"CHAR-GUZUSHIZU","仙古:九幽獓仙古王":"CHAR-JIUYOUAO-XG","仙古:十凶九幽獓脉":"CHAR-JIUYOUAO-XG","仙古:仙古边荒战王":"CHAR-XIANGUZHANWANG","仙古:七王先祖":"CHAR-XIANGUZHANWANG","仙古:仙域守门使":"CHAR-XIANMENSHI","仙古:青铜门执律仙":"CHAR-XIANMENSHI","神话:无量天尊":"CHAR-WULIANG","神话:神话九尊之一":"CHAR-WULIANG","神话:寂灭天尊":"CHAR-JIMIE","神话:神话杀伐天尊":"CHAR-JIMIE","神话:神将古飞":"CHAR-TIANTINGJIANG","神话:古天庭战将":"CHAR-TIANTINGJIANG","神话:老子（函谷化生）":"CHAR-LAOZI-HANGU","神话:帝尸通灵西出函谷者":"CHAR-LAOZI-HANGU","神话:释迦牟尼":"CHAR-SHIJIAMOUNI","神话:菩提证道者":"CHAR-SHIJIAMOUNI","太古:血凰古皇":"CHAR-XUEHUANGHUANG","太古:血凰山始祖":"CHAR-XUEHUANGHUANG","太古:黄金古皇":"CHAR-HUANGJINHUANG","太古:太古黄金窟始祖":"CHAR-HUANGJINHUANG","太古:原始湖古皇":"CHAR-YUANSHIHUHUANG","太古:元古先祖":"CHAR-YUANSHIHUHUANG","太古:八部神将统领":"CHAR-BABUSHENJIANG","太古:天皇近卫首领":"CHAR-BABUSHENJIANG","太古:汤谷护道人祖":"CHAR-TANGGURENZU","太古:太阳圣皇旧部":"CHAR-TANGGURENZU","荒古:伏羲大帝":"CHAR-FUXI","荒古:伏羲龙碑之主":"CHAR-FUXI","荒古:女娲大帝":"CHAR-NVWA","荒古:补天人族女帝":"CHAR-NVWA","荒古:九黎大帝":"CHAR-JIULIDADI","荒古:九黎图铸造者":"CHAR-JIULIDADI","荒古:羽化大帝":"CHAR-YUHUADADI","荒古:中州羽化始祖":"CHAR-YUHUADADI","荒古:荒古第一代大成圣体":"CHAR-SHENGTI-FIRST","荒古:平禁区圣体始祖":"CHAR-SHENGTI-FIRST","荒古:幼年狠人兄长":"CHAR-HENRENBRO","荒古:圣体血脉幼兄":"CHAR-HENRENBRO","荒古:羽化天坛主祭老祖":"CHAR-YUHUZHUJI","荒古:夺血献祭黑手":"CHAR-YUHUZHUJI","荒古:荒古姬家二世主":"CHAR-HG-JIJIAZHU","荒古:虚空大帝亲子护族人":"CHAR-HG-JIJIAZHU","荒古:荒古姜家二世主":"CHAR-HG-JIANGZHU","荒古:恒宇炉执掌嗣":"CHAR-HG-JIANGZHU","荒古:张林":"CHAR-ZHANGLIN","荒古:源天祖师后辈大成源天师":"CHAR-ZHANGLIN","荒古:南岭妖皇雪月清":"CHAR-XUEYUEQING","荒古:南岭妖皇":"CHAR-XUEYUEQING","荒古:砍柴古圣（荒古试炼使）":"CHAR-HG-GULUSHI","荒古:荒古接引使":"CHAR-HG-GULUSHI","断层:上古地球圣师之首":"CHAR-DC-SHENGSHI","断层:昆仑护星大圣师":"CHAR-DC-SHENGSHI","断层:上古妖妖祖父":"CHAR-YAOYAOZUFU","断层:地球上古圣皇宿老":"CHAR-YAOYAOZUFU","断层:断层期西林叛帅":"CHAR-DC-XILINSHUAI","断层:背刺内奸统领":"CHAR-DC-XILINSHUAI","断层:天庭留守断臂老将":"CHAR-DC-LAOJIANG","断层:上苍裂口守望兵":"CHAR-DC-LAOJIANG","断层:初裂轮回守磨灵":"CHAR-DC-SHIMOLING","断层:轮回路初刻者残念":"CHAR-DC-SHIMOLING","断层:史前阳间老天师":"CHAR-DC-TIANSHI","断层:场域天书传薪者":"CHAR-DC-TIANSHI","断层:后文明先秦守藏人":"CHAR-DC-XIANQIN","断层:折叠秘境封山道人":"CHAR-DC-XIANQIN"};
  const ALIAS_GLOBAL = {"叶凡":"CHAR-YEFAN","叶黑":"CHAR-YEFAN","圣体":"CHAR-YEFAN","天庭之主":"CHAR-YEFAN","叶天帝":"CHAR-YEFAN","小叶子":"CHAR-YEFAN","叶凡·遮天":"CHAR-YEFAN","狠人大帝":"CHAR-HENREN","女帝":"CHAR-HENREN","吞天大帝":"CHAR-HENREN","南岭天帝":"CHAR-HENREN","白衣女帝":"CHAR-HENREN","狠人大帝·遮天":"CHAR-HENREN","小囡囡":"CHAR-XIAONANNAN","囡囡":"CHAR-XIAONANNAN","小囡囡·遮天":"CHAR-XIAONANNAN","无始大帝":"CHAR-WUSHI","先天圣体道胎":"CHAR-WUSHI","无始大帝·遮天":"CHAR-WUSHI","段德":"CHAR-CAOYUSHENG","无良道士":"CHAR-CAOYUSHENG","缺德道士":"CHAR-CAOYUSHENG","段胖子":"CHAR-CAOYUSHENG","段德·遮天":"CHAR-CAOYUSHENG","黑皇":"CHAR-HEIHUANG","大黑狗":"CHAR-HEIHUANG","死狗":"CHAR-HEIHUANG","狗皇":"CHAR-HEIHUANG","黑皇·遮天":"CHAR-HEIHUANG","庞博":"CHAR-PANGBO","庞妖神":"CHAR-PANGBO","妖帝后人盟主":"CHAR-PANGBO","庞博·遮天":"CHAR-PANGBO","姬紫月":"CHAR-JIZIYUE","紫月":"CHAR-JIZIYUE","小月亮":"CHAR-JIZIYUE","天庭帝后":"CHAR-JIZIYUE","姬紫月·遮天":"CHAR-JIZIYUE","姜太虚":"CHAR-JIANGTAIXU","白衣神王":"CHAR-JIANGTAIXU","东荒神王":"CHAR-JIANGTAIXU","姜太虚·遮天":"CHAR-JIANGTAIXU","安妙依":"CHAR-ANMIAOYI","妙欲庵传人":"CHAR-ANMIAOYI","安仙子":"CHAR-ANMIAOYI","安妙依·遮天":"CHAR-ANMIAOYI","盖九幽":"CHAR-GAIJIUYOU","九幽准帝":"CHAR-GAIJIUYOU","人族护道者":"CHAR-GAIJIUYOU","盖九幽·遮天":"CHAR-GAIJIUYOU","姬皓月":"CHAR-JIHAOYUE","姬家神体":"CHAR-JIHAOYUE","姬皓月·遮天":"CHAR-JIHAOYUE","摇光圣子":"CHAR-YAOGUANG","摇光":"CHAR-YAOGUANG","摇光王":"CHAR-YAOGUANG","摇光圣子·遮天":"CHAR-YAOGUANG","华云飞":"CHAR-HUAYUNFEI","星峰少主":"CHAR-HUAYUNFEI","华云飞·遮天":"CHAR-HUAYUNFEI","颜如玉":"CHAR-YANRUYU","妖族公主":"CHAR-YANRUYU","青帝十九代孙":"CHAR-YANRUYU","颜如玉·遮天":"CHAR-YANRUYU","神蚕公主":"CHAR-SHENCAN","神蚕小公主":"CHAR-SHENCAN","神蚕公主·遮天":"CHAR-SHENCAN","圣皇子":"CHAR-SHENGHUANGZI","猴子":"CHAR-SHENGHUANGZI","斗战圣猿皇子":"CHAR-SHENGHUANGZI","圣皇子·遮天":"CHAR-SHENGHUANGZI","王腾":"CHAR-WANGTENG","北帝":"CHAR-WANGTENG","乱古传人":"CHAR-WANGTENG","王腾·遮天":"CHAR-WANGTENG","老疯子":"CHAR-LAOFENGZI","天璇疯老人":"CHAR-LAOFENGZI","老疯子·遮天":"CHAR-LAOFENGZI","夏九幽":"CHAR-XIAJIUYOU","九幽少女":"CHAR-XIAJIUYOU","夏九幽·遮天":"CHAR-XIAJIUYOU","秦瑶":"CHAR-QINYAO","秦妖女":"CHAR-QINYAO","秦瑶·遮天":"CHAR-QINYAO","姚曦":"CHAR-YAOXI","摇光圣女":"CHAR-YAOXI","姚曦·遮天":"CHAR-YAOXI","彩云仙子":"CHAR-CAIYUN","姜家太上":"CHAR-CAIYUN","彩云仙子·遮天":"CHAR-CAIYUN","李若愚":"CHAR-LIRUOYU","拙峰老人":"CHAR-LIRUOYU","李若愚·遮天":"CHAR-LIRUOYU","孔雀王":"CHAR-KONGQUEWANG","妖族大能":"CHAR-KONGQUEWANG","孔雀王·遮天":"CHAR-KONGQUEWANG","青蛟王":"CHAR-QINGJIAOWANG","小世界之主":"CHAR-QINGJIAOWANG","青蛟王·遮天":"CHAR-QINGJIAOWANG","金翅小鹏王":"CHAR-XIAOPENGWANG","小鹏王":"CHAR-XIAOPENGWANG","金翅小鹏王·遮天":"CHAR-XIAOPENGWANG","老鹏王":"CHAR-LAOPENGWANG","东荒大妖王":"CHAR-LAOPENGWANG","老鹏王·遮天":"CHAR-LAOPENGWANG","涂飞":"CHAR-TUFEI","大寇子孙":"CHAR-TUFEI","涂飞·遮天":"CHAR-TUFEI","李黑水":"CHAR-LIHEISHUI","黑水大寇孙":"CHAR-LIHEISHUI","李黑水·遮天":"CHAR-LIHEISHUI","姜怀仁":"CHAR-JIANGHUAIREN","厚脸大寇孙":"CHAR-JIANGHUAIREN","姜怀仁·遮天":"CHAR-JIANGHUAIREN","吴中天":"CHAR-WUZHONGTIAN","吴道孙":"CHAR-WUZHONGTIAN","吴中天·遮天":"CHAR-WUZHONGTIAN","涂天":"CHAR-TUTIAN","大寇之首":"CHAR-TUTIAN","涂天·遮天":"CHAR-TUTIAN","张五爷":"CHAR-ZHANGWUYE","源天师后人":"CHAR-ZHANGWUYE","张五爷·遮天":"CHAR-ZHANGWUYE","姜逸飞":"CHAR-JIANGYIFEI","姜家第一传人":"CHAR-JIANGYIFEI","姜逸飞·遮天":"CHAR-JIANGYIFEI","姜婷婷":"CHAR-JIANGTINGTING","太阴神女":"CHAR-JIANGTINGTING","姜婷婷·遮天":"CHAR-JIANGTINGTING","紫霞":"CHAR-ZIXIA","紫府圣女":"CHAR-ZIXIA","紫霞·遮天":"CHAR-ZIXIA","夏一鸣":"CHAR-XIAYIMING","大夏皇子":"CHAR-XIAYIMING","夏一鸣·遮天":"CHAR-XIAYIMING","叶瞳":"CHAR-YETONG","太阳圣皇血裔":"CHAR-YETONG","叶凡大弟子":"CHAR-YETONG","叶瞳·遮天":"CHAR-YETONG","东方野":"CHAR-DONGFANGYE","南岭蛮王":"CHAR-DONGFANGYE","东方野·遮天":"CHAR-DONGFANGYE","厉天":"CHAR-LITIAN","叶凡护卫战将":"CHAR-LITIAN","厉天·遮天":"CHAR-LITIAN","燕一夕":"CHAR-YANYIXI","道一弃徒":"CHAR-YANYIXI","燕一夕·遮天":"CHAR-YANYIXI","南妖":"CHAR-NANYAO","齐麟":"CHAR-NANYAO","南妖·遮天":"CHAR-NANYAO","齐祸水":"CHAR-QIHUOSHUI","南岭小妖女":"CHAR-QIHUOSHUI","齐祸水·遮天":"CHAR-QIHUOSHUI","天皇子":"CHAR-TIANHUANGZI","神之子":"CHAR-TIANHUANGZI","天皇子·遮天":"CHAR-TIANHUANGZI","火麒子":"CHAR-HUOQIZI","麒麟皇子":"CHAR-HUOQIZI","火麒子·遮天":"CHAR-HUOQIZI","火麟儿":"CHAR-HUOLINER","麒麟皇女":"CHAR-HUOLINER","火麟儿·遮天":"CHAR-HUOLINER","凰虚道":"CHAR-HUANGXUDAO","血凰皇子":"CHAR-HUANGXUDAO","凰虚道·遮天":"CHAR-HUANGXUDAO","元古":"CHAR-YUANGU","原始湖皇子":"CHAR-YUANGU","元古·遮天":"CHAR-YUANGU","龙女":"CHAR-LONGNV","万龙皇女":"CHAR-LONGNV","龙女·遮天":"CHAR-LONGNV","黄金天女":"CHAR-HUANGJINTIANNV","黄金古皇女":"CHAR-HUANGJINTIANNV","黄金天女·遮天":"CHAR-HUANGJINTIANNV","石皇":"CHAR-SHIHUANG-ZT","不死山至尊":"CHAR-SHIHUANG-ZT","石皇·遮天":"CHAR-SHIHUANG-ZT","弃天至尊":"CHAR-QITIAN","禁区至尊":"CHAR-QITIAN","弃天至尊·遮天":"CHAR-QITIAN","长生天尊":"CHAR-CHANGSHENG","者字秘之主":"CHAR-CHANGSHENG","长生天尊·遮天":"CHAR-CHANGSHENG","轮回之主":"CHAR-LUNHUIZHU","轮回海至尊":"CHAR-LUNHUIZHU","轮回之主·遮天":"CHAR-LUNHUIZHU","逍遥天尊":"CHAR-XIAOYAO","行字秘开创者":"CHAR-XIAOYAO","逍遥天尊·遮天":"CHAR-XIAOYAO","大成圣体":"CHAR-DACHENGSHENGTI","神祇念":"CHAR-DACHENGSHENGTI","荒古前贤":"CHAR-DACHENGSHENGTI","大成圣体·遮天":"CHAR-DACHENGSHENGTI","老金乌":"CHAR-LAOJINWU","金乌大帝":"CHAR-LAOJINWU","老金乌·遮天":"CHAR-LAOJINWU","宣明":"CHAR-XUANMING","霸体祖星至尊":"CHAR-XUANMING","宣明·遮天":"CHAR-XUANMING","帝天":"CHAR-DITIAN","神话古路至尊":"CHAR-DITIAN","帝天·遮天":"CHAR-DITIAN","大魔神":"CHAR-DAMOSHEN","九黎魔主":"CHAR-DAMOSHEN","大魔神·遮天":"CHAR-DAMOSHEN","戚天":"CHAR-QITIAN-GULU","龙马搭档对手":"CHAR-QITIAN-GULU","戚天·遮天":"CHAR-QITIAN-GULU","卫易":"CHAR-WEIYI","天璇守墓人":"CHAR-WEIYI","卫易·遮天":"CHAR-WEIYI","人魔老爷子":"CHAR-RENMO","东方太一":"CHAR-RENMO","人魔老爷子·遮天":"CHAR-RENMO","齐罗":"CHAR-QILUO","杀手天庭传人":"CHAR-QILUO","齐罗·遮天":"CHAR-QILUO","吴清风":"CHAR-WUQINGFENG","灵墟长老":"CHAR-WUQINGFENG","吴清风·遮天":"CHAR-WUQINGFENG","韩长老":"CHAR-HANZHANGLAO","灵墟药园长老":"CHAR-HANZHANGLAO","韩长老·遮天":"CHAR-HANZHANGLAO","韩飞羽":"CHAR-HANFEIYU","韩飞羽·遮天":"CHAR-HANFEIYU","薇薇":"CHAR-WEIWEI","摇光仙苗":"CHAR-WEIWEI","薇薇·遮天":"CHAR-WEIWEI","李小曼":"CHAR-LIXIAOMAN","李小曼·遮天":"CHAR-LIXIAOMAN","张文昌":"CHAR-ZHANGWENCHANG","张文昌·遮天":"CHAR-ZHANGWENCHANG","柳依依":"CHAR-LIUYIYI","柳依依·遮天":"CHAR-LIUYIYI","周毅":"CHAR-ZHOUYI","周毅·遮天":"CHAR-ZHOUYI","林佳":"CHAR-LINJIA","林佳·遮天":"CHAR-LINJIA","王子文":"CHAR-WANGZIWEN","王子文·遮天":"CHAR-WANGZIWEN","凯德":"CHAR-KAIDE","凯德·遮天":"CHAR-KAIDE","鳄祖":"CHAR-EZU","荧惑大妖神":"CHAR-EZU","鳄祖·遮天":"CHAR-EZU","妖月空":"CHAR-YAOYUEKONG","天妖宫少主":"CHAR-YAOYUEKONG","妖月空·遮天":"CHAR-YAOYUEKONG","姬碧月":"CHAR-JIBIYUE","姬碧月·遮天":"CHAR-JIBIYUE","姬惠":"CHAR-JIHUI","姬惠·遮天":"CHAR-JIHUI","姬海月":"CHAR-JIHAIYUE","姬海月·遮天":"CHAR-JIHAIYUE","姬成道":"CHAR-JICHENGDAO","姬家太上":"CHAR-JICHENGDAO","姬成道·遮天":"CHAR-JICHENGDAO","姬子":"CHAR-JIZI","虚空大帝亲子":"CHAR-JIZI","姬子·遮天":"CHAR-JIZI","欧阳晔":"CHAR-OUYANGYE","源术宗师":"CHAR-OUYANGYE","欧阳晔·遮天":"CHAR-OUYANGYE","柳寇":"CHAR-LIUKOU","柳枫晚辈":"CHAR-LIUKOU","柳寇·遮天":"CHAR-LIUKOU","柳枫":"CHAR-LIUFENG","十三大寇真身":"CHAR-LIUFENG","柳枫·遮天":"CHAR-LIUFENG","吴道":"CHAR-WUDAO","十三大寇宿老":"CHAR-WUDAO","吴道·遮天":"CHAR-WUDAO","李恒":"CHAR-LIHENG","黑水祖父":"CHAR-LIHENG","李恒·遮天":"CHAR-LIHENG","姜义":"CHAR-JIANGYI","怀仁祖父":"CHAR-JIANGYI","姜义·遮天":"CHAR-JIANGYI","姜逸晨":"CHAR-JIANGYICHEN","姜逸晨·遮天":"CHAR-JIANGYICHEN","姜采萱":"CHAR-JIANGCAIXUAN","神王后裔":"CHAR-JIANGCAIXUAN","姜采萱·遮天":"CHAR-JIANGCAIXUAN","姜汉忠":"CHAR-JIANGHANZHONG","姜家忠仆宿老":"CHAR-JIANGHANZHONG","姜汉忠·遮天":"CHAR-JIANGHANZHONG","杨怡":"CHAR-YANGYI","瑶池圣女":"CHAR-YANGYI","杨怡·遮天":"CHAR-YANGYI","大夏皇主":"CHAR-DAXIAHUANGZHU","大夏皇主·遮天":"CHAR-DAXIAHUANGZHU","九黎皇主":"CHAR-JIULIHUANGZHU","九黎皇主·遮天":"CHAR-JIULIHUANGZHU","古华皇主":"CHAR-GUHUAHUANGZHU","古华皇主·遮天":"CHAR-GUHUAHUANGZHU","奇士府老府主":"CHAR-QISHIFUZHU","奇士府之主":"CHAR-QISHIFUZHU","奇士府老府主·遮天":"CHAR-QISHIFUZHU","王冲霄":"CHAR-WANGCHONGXIAO","中州人王体":"CHAR-WANGCHONGXIAO","王冲霄·遮天":"CHAR-WANGCHONGXIAO","伊轻舞":"CHAR-YIQINGWU","广寒仙子":"CHAR-YIQINGWU","伊轻舞·遮天":"CHAR-YIQINGWU","金赤霄":"CHAR-JINCHIXIAO","北原金家宿老":"CHAR-JINCHIXIAO","金赤霄·遮天":"CHAR-JINCHIXIAO","雷勃":"CHAR-LEIBO","二愣子":"CHAR-LEIBO","雷勃·遮天":"CHAR-LEIBO","龙马":"CHAR-LONGMA","负河图骏马":"CHAR-LONGMA","龙马·遮天":"CHAR-LONGMA","小松":"CHAR-XIAOSONG","紫貂松鼠":"CHAR-XIAOSONG","叶凡二弟子":"CHAR-XIAOSONG","小松·遮天":"CHAR-XIAOSONG","花花":"CHAR-HUAHUA","佛门转世神童":"CHAR-HUAHUA","叶凡三弟子":"CHAR-HUAHUA","花花·遮天":"CHAR-HUAHUA","叶依水":"CHAR-YEYISHUI","叶凡之子":"CHAR-YEYISHUI","叶依水·遮天":"CHAR-YEYISHUI","小紫":"CHAR-XIAOZI","叶紫":"CHAR-XIAOZI","叶凡姬紫月之女":"CHAR-XIAOZI","小紫·遮天":"CHAR-XIAOZI","晨溪":"CHAR-CHENXI","晨溪·遮天":"CHAR-CHENXI","寇晓晓":"CHAR-KOUXIAOXIAO","一朵相似的花":"CHAR-KOUXIAOXIAO","寇晓晓·遮天":"CHAR-KOUXIAOXIAO","乌鸦道人":"CHAR-WUYADAOREN","乌鸦道人·遮天":"CHAR-WUYADAOREN","神蚕道人":"CHAR-SHENCANDAOREN","神蚕皇叔":"CHAR-SHENCANDAOREN","神蚕道人·遮天":"CHAR-SHENCANDAOREN","源神":"CHAR-YUANSHEN","太初诡灵":"CHAR-YUANSHEN","源神·遮天":"CHAR-YUANSHEN","源鬼":"CHAR-YUANGUI","红毛诅咒之王":"CHAR-YUANGUI","源鬼·遮天":"CHAR-YUANGUI","不死道人":"CHAR-BUSIDAOREN","天皇信仰恶身":"CHAR-BUSIDAOREN","不死道人·遮天":"CHAR-BUSIDAOREN","神墟之主":"CHAR-SHENXUZHU","神墟之主·遮天":"CHAR-SHENXUZHU","浑拓大圣":"CHAR-HUNTUO","劝架大圣":"CHAR-HUNTUO","浑拓大圣·遮天":"CHAR-HUNTUO","霸王":"CHAR-BAWANG","星空古路霸体":"CHAR-BAWANG","霸王·遮天":"CHAR-BAWANG","莘岚":"CHAR-SHENLAN","太上仙体传人":"CHAR-SHENLAN","莘岚·遮天":"CHAR-SHENLAN","宁飞":"CHAR-NINGFEI","飞仙古星第一人":"CHAR-NINGFEI","宁飞·遮天":"CHAR-NINGFEI","向宇飞":"CHAR-XIANGYUFEI","成道者转世身":"CHAR-XIANGYUFEI","向宇飞·遮天":"CHAR-XIANGYUFEI","砍柴老人":"CHAR-KANCHAI","古路护道者":"CHAR-KANCHAI","砍柴老人·遮天":"CHAR-KANCHAI","石昊":"CHAR-SHIHao","小不点":"CHAR-SHIHao","荒":"CHAR-SHIHao","昊天":"CHAR-SHIHao","罪血后代":"CHAR-SHIHao","荒天帝":"CHAR-SHIHao","石昊·乱古":"CHAR-SHIHao","柳神":"CHAR-LIUSHEN","祭灵大人":"CHAR-LIUSHEN","焦黑柳树":"CHAR-LIUSHEN","柳神·乱古":"CHAR-LIUSHEN","火灵儿":"CHAR-HUOLINGER","火国公主":"CHAR-HUOLINGER","采桑女":"CHAR-HUOLINGER","火灵儿·乱古":"CHAR-HUOLINGER","云曦":"CHAR-YUNXI","紫衣少女":"CHAR-YUNXI","天人族明珠":"CHAR-YUNXI","云曦·乱古":"CHAR-YUNXI","清漪":"CHAR-YUECHAN","月婵次身":"CHAR-YUECHAN","天仙子":"CHAR-YUECHAN","清漪·乱古":"CHAR-YUECHAN","月婵":"CHAR-YUECHAN-MAIN","补天教圣女":"CHAR-YUECHAN-MAIN","主身":"CHAR-YUECHAN-MAIN","月婵·乱古":"CHAR-YUECHAN-MAIN","魔女":"CHAR-MONV","截天教圣女":"CHAR-MONV","灵身少女":"CHAR-MONV","魔女·乱古":"CHAR-MONV","孟天正":"CHAR-MENGTIANZHENG","大长老":"CHAR-MENGTIANZHENG","天神书院大长老":"CHAR-MENGTIANZHENG","孟天正·乱古":"CHAR-MENGTIANZHENG","曹雨生":"CHAR-CAOYUSHENG","小胖子":"CHAR-CAOYUSHENG","曹胖子":"CHAR-CAOYUSHENG","曹雨生·乱古":"CHAR-CAOYUSHENG","石毅":"CHAR-SHIYI","重瞳者":"CHAR-SHIYI","荒天侯兄长":"CHAR-SHIYI","石毅·乱古":"CHAR-SHIYI","十冠王":"CHAR-SHIGUANWANG","天子":"CHAR-SHIGUANWANG","世界树传人":"CHAR-SHIGUANWANG","十冠王·乱古":"CHAR-SHIGUANWANG","谪仙":"CHAR-ZHEXIAN","染血白衣客":"CHAR-ZHEXIAN","谪仙·乱古":"CHAR-ZHEXIAN","安澜":"CHAR-ANLAN","异域不朽之王":"CHAR-ANLAN","安澜·乱古":"CHAR-ANLAN","黑暗柳神":"CHAR-DARK-LIUSHEN","界海焦木元神":"CHAR-DARK-LIUSHEN","黑暗柳神·乱古":"CHAR-DARK-LIUSHEN","盘王":"CHAR-PANWANG","盘王城之主":"CHAR-PANWANG","盘王·乱古":"CHAR-PANWANG","尸骸仙帝":"CHAR-SHIHAIDI","最早成帝者":"CHAR-SHIHAIDI","石椅古帝":"CHAR-SHIHAIDI","尸骸仙帝·乱古":"CHAR-SHIHAIDI","石子陵":"CHAR-SHIZILING","小不点父亲":"CHAR-SHIZILING","石子陵·乱古":"CHAR-SHIZILING","秦怡宁":"CHAR-QINYINING","石昊母亲":"CHAR-QINYINING","秦怡宁·乱古":"CHAR-QINYINING","秦昊":"CHAR-QINHAO","双骨少年":"CHAR-QINHAO","石昊胞弟":"CHAR-QINHAO","秦昊·乱古":"CHAR-QINHAO","小石头":"CHAR-XIAOSHITOU","石昊亲子":"CHAR-XIAOSHITOU","小石头·乱古":"CHAR-XIAOSHITOU","天角蚁":"CHAR-TIANJIAOYI","小蚂蚁":"CHAR-TIANJIAOYI","金色小人":"CHAR-TIANJIAOYI","天角蚁·乱古":"CHAR-TIANJIAOYI","打神石":"CHAR-DASHENSHI","洁白神石":"CHAR-DASHENSHI","打神石·乱古":"CHAR-DASHENSHI","皇蝶":"CHAR-HUANGDIE","帝蝶":"CHAR-HUANGDIE","皇蝶·乱古":"CHAR-HUANGDIE","小塔":"CHAR-XIAOTA","荒塔残身":"CHAR-XIAOTA","小塔·乱古":"CHAR-XIAOTA","毛球":"CHAR-MAOQIU","黄金朱厌":"CHAR-MAOQIU","小神猿":"CHAR-MAOQIU","毛球·乱古":"CHAR-MAOQIU","小红":"CHAR-XIAOHONG","火红雀儿":"CHAR-XIAOHONG","朱雀真身":"CHAR-XIAOHONG","小红·乱古":"CHAR-XIAOHONG","重瞳女":"CHAR-CHONGTONGNV","上古重瞳先驱":"CHAR-CHONGTONGNV","重瞳女·乱古":"CHAR-CHONGTONGNV","海神后人":"CHAR-HAISHEN","莫殇":"CHAR-HAISHEN","海神后人·乱古":"CHAR-HAISHEN","慕炎":"CHAR-MUYAN","补天阁老祖":"CHAR-MUYAN","慕炎·乱古":"CHAR-MUYAN","夏幽雨":"CHAR-XIAYOUYU","补天阁师姐":"CHAR-XIAYOUYU","夏幽雨·乱古":"CHAR-XIAYOUYU","女战神":"CHAR-NVZHANSHEN","逐鹿天骄":"CHAR-NVZHANSHEN","女战神·乱古":"CHAR-NVZHANSHEN","不老天尊":"CHAR-BULAOTIANZUN","秦族老祖":"CHAR-BULAOTIANZUN","不老天尊·乱古":"CHAR-BULAOTIANZUN","秦长生":"CHAR-QINCHANGSHENG","不老山本宗主":"CHAR-QINCHANGSHENG","秦长生·乱古":"CHAR-QINCHANGSHENG","齐道临":"CHAR-QIDAOLIN","至尊道场师尊":"CHAR-QIDAOLIN","老道":"CHAR-QIDAOLIN","齐道临·乱古":"CHAR-QIDAOLIN","帝冲":"CHAR-DICHONG","仙殿年轻大人":"CHAR-DICHONG","帝冲·乱古":"CHAR-DICHONG","宁川":"CHAR-NINGCHUAN","六冠王":"CHAR-NINGCHUAN","麒麟儿":"CHAR-NINGCHUAN","宁川·乱古":"CHAR-NINGCHUAN","钧道":"CHAR-JUNDAO","古代怪胎":"CHAR-JUNDAO","钧道·乱古":"CHAR-JUNDAO","孤剑云":"CHAR-GUJIANYUN","剑谷初代":"CHAR-GUJIANYUN","孤剑云·乱古":"CHAR-GUJIANYUN","小天王":"CHAR-XIAOTIANWANG","仙院第一人":"CHAR-XIAOTIANWANG","小天王·乱古":"CHAR-XIAOTIANWANG","大须陀":"CHAR-DAXUTUO","古僧奇才":"CHAR-DAXUTUO","大须陀·乱古":"CHAR-DAXUTUO","王曦":"CHAR-WANGXI","王家明珠":"CHAR-WANGXI","王曦·乱古":"CHAR-WANGXI","邀月公主":"CHAR-YAOYUE","邀月公主·乱古":"CHAR-YAOYUE","绿陀":"CHAR-LVTUO","无人区传人":"CHAR-LVTUO","绿陀·乱古":"CHAR-LVTUO","王长生":"CHAR-WANGCHANGSHENG","王家老祖":"CHAR-WANGCHANGSHENG","王长生·乱古":"CHAR-WANGCHANGSHENG","金太君":"CHAR-JINTAIJUN","金家太君":"CHAR-JINTAIJUN","金太君·乱古":"CHAR-JINTAIJUN","残仙":"CHAR-CANXIAN","仙殿之主":"CHAR-CANXIAN","残仙·乱古":"CHAR-CANXIAN","三藏":"CHAR-SANZANG","黄金葬士":"CHAR-SANZANG","三藏·乱古":"CHAR-SANZANG","神冥":"CHAR-SHENMING","女黄金葬士":"CHAR-SHENMING","神冥·乱古":"CHAR-SHENMING","赤龙":"CHAR-CHILONG","葛沽":"CHAR-CHILONG","真龙唯一子":"CHAR-CHILONG","赤龙·乱古":"CHAR-CHILONG","太阴玉兔":"CHAR-YUTU","小兔子":"CHAR-YUTU","太阴玉兔·乱古":"CHAR-YUTU","俞陀":"CHAR-YUTUO","异域巨头":"CHAR-YUTUO","俞陀·乱古":"CHAR-YUTUO","昆谛":"CHAR-KUNDI","异域第一人":"CHAR-KUNDI","昆谛·乱古":"CHAR-KUNDI","鹤无双":"CHAR-HEWUSHUANG","无双王":"CHAR-HEWUSHUANG","鹤无双·乱古":"CHAR-HEWUSHUANG","赤王":"CHAR-CHIWANG","时间古兽之王":"CHAR-CHIWANG","赤王·乱古":"CHAR-CHIWANG","无殇":"CHAR-WUSHANG","持戟不朽王":"CHAR-WUSHANG","无殇·乱古":"CHAR-WUSHANG","天下第二":"CHAR-TIANXIADIER","真凰仙王伴侣":"CHAR-TIANXIADIER","天下第二·乱古":"CHAR-TIANXIADIER","鸟爷":"CHAR-NIAOYE","虚神界看门老头":"CHAR-NIAOYE","鸟爷·乱古":"CHAR-NIAOYE","禁区之主":"CHAR-JINQUZHU","半颗雪白头骨":"CHAR-JINQUZHU","禁区之主·乱古":"CHAR-JINQUZHU","石云峰":"CHAR-SHIYUNFENG","老族长":"CHAR-SHIYUNFENG","石云峰·乱古":"CHAR-SHIYUNFENG","石林虎":"CHAR-SHILINHU","狩猎队长":"CHAR-SHILINHU","石林虎·乱古":"CHAR-SHILINHU","石飞蛟":"CHAR-SHIFEIJIAO","石飞蛟·乱古":"CHAR-SHIFEIJIAO","石清风":"CHAR-SHIQINGFENG","石村二当家":"CHAR-SHIQINGFENG","清风":"CHAR-SHIQINGFENG","石清风·乱古":"CHAR-SHIQINGFENG","大红鸟":"CHAR-DAHONGNIAO","秃毛鹤":"CHAR-DAHONGNIAO","大红鸟·乱古":"CHAR-DAHONGNIAO","九头狮子":"CHAR-JIUTOUSHI","黄金九头狮":"CHAR-JIUTOUSHI","九头狮子·乱古":"CHAR-JIUTOUSHI","穆青":"CHAR-MUQING","八百子弟兵统领":"CHAR-MUQING","穆青·乱古":"CHAR-MUQING","雨紫陌":"CHAR-YUZIMO","雨紫陌·乱古":"CHAR-YUZIMO","雨王":"CHAR-YUWANG","雨王·乱古":"CHAR-YUWANG","武王":"CHAR-WUWANG","石家老王爷":"CHAR-WUWANG","武王·乱古":"CHAR-WUWANG","石渊":"CHAR-SHIYUAN","石渊·乱古":"CHAR-SHIYUAN","卓云长老":"CHAR-ZHUOYUN","卓云长老·乱古":"CHAR-ZHUOYUN","熊飞":"CHAR-XIONGFEI","暴猿长老":"CHAR-XIONGFEI","熊飞·乱古":"CHAR-XIONGFEI","补天阁主":"CHAR-BUTIANGEZHU","补天阁之主":"CHAR-BUTIANGEZHU","补天阁主·乱古":"CHAR-BUTIANGEZHU","鲲鹏子":"CHAR-KUNPENGZI","鲲鹏子·乱古":"CHAR-KUNPENGZI","韩天":"CHAR-HANTIAN","韩天·乱古":"CHAR-HANTIAN","火皇":"CHAR-HUOHUANG","火灵儿之父":"CHAR-HUOHUANG","火皇·乱古":"CHAR-HUOHUANG","鹏九":"CHAR-PENGJIU","石国大统领":"CHAR-PENGJIU","鹏九·乱古":"CHAR-PENGJIU","域使":"CHAR-YUSHI","虚神界使者":"CHAR-YUSHI","域使·乱古":"CHAR-YUSHI","黄羽":"CHAR-HUANGYU","七神之一":"CHAR-HUANGYU","黄羽·乱古":"CHAR-HUANGYU","银坤":"CHAR-YINKUN","七神天国刺客":"CHAR-YINKUN","银坤·乱古":"CHAR-YINKUN","元青":"CHAR-YUANQING","苛待石昊长老":"CHAR-YUANQING","元青·乱古":"CHAR-YUANQING","幽宇":"CHAR-YOUYU","天人族初代":"CHAR-YOUYU","幽宇·乱古":"CHAR-YOUYU","栖霞":"CHAR-QIXIA","天人族宿老":"CHAR-QIXIA","栖霞·乱古":"CHAR-QIXIA","曼珠沙华":"CHAR-MANZHUSHAHUA","曼珠沙华·乱古":"CHAR-MANZHUSHAHUA","凤舞":"CHAR-FENGWU","天仙书院翘楚":"CHAR-FENGWU","凤舞·乱古":"CHAR-FENGWU","蓝一尘":"CHAR-LANYICHEN","仙金灵人":"CHAR-LANYICHEN","蓝一尘·乱古":"CHAR-LANYICHEN","洛道":"CHAR-LUODAO","洛道·乱古":"CHAR-LUODAO","路易":"CHAR-LUYI","路易·乱古":"CHAR-LUYI","冥子":"CHAR-MINGZI","冥土传人":"CHAR-MINGZI","冥子·乱古":"CHAR-MINGZI","藤一":"CHAR-TENGYI","藤一·乱古":"CHAR-TENGYI","二秃子":"CHAR-ERTUZI","孔雀神主老友":"CHAR-ERTUZI","二秃子·乱古":"CHAR-ERTUZI","孔雀神主":"CHAR-KONGQUESHENZHU","柳神故旧":"CHAR-KONGQUESHENZHU","孔雀神主·乱古":"CHAR-KONGQUESHENZHU","精璧大爷":"CHAR-JINGBIDAYE","鸟爷搭档":"CHAR-JINGBIDAYE","精璧大爷·乱古":"CHAR-JINGBIDAYE","风行天":"CHAR-FENGXINGTIAN","风族传人":"CHAR-FENGXINGTIAN","风行天·乱古":"CHAR-FENGXINGTIAN","莫道":"CHAR-MODAO","异域年轻王者":"CHAR-MODAO","莫道·乱古":"CHAR-MODAO","堕神子":"CHAR-DUOSHENZI","堕神子·乱古":"CHAR-DUOSHENZI","紫日天君":"CHAR-ZIRITIANJUN","紫日天君·乱古":"CHAR-ZIRITIANJUN","蓝仙":"CHAR-LANXIAN","蓝仙·乱古":"CHAR-LANXIAN","独孤云":"CHAR-DUGUYUN","守护者后人":"CHAR-DUGUYUN","独孤云·乱古":"CHAR-DUGUYUN","卫家四凰":"CHAR-WEIJIAHUANG","四凰天女":"CHAR-WEIJIAHUANG","卫家四凰·乱古":"CHAR-WEIJIAHUANG","王十":"CHAR-WANGSHI","王家十龙之末":"CHAR-WANGSHI","王十·乱古":"CHAR-WANGSHI","金展":"CHAR-JINZHAN","金家第一传人":"CHAR-JINZHAN","金展·乱古":"CHAR-JINZHAN","赤蒙泓":"CHAR-CHIMENGHONG","赤王后裔":"CHAR-CHIMENGHONG","赤蒙泓·乱古":"CHAR-CHIMENGHONG","帝昆":"CHAR-DIKUN","异域老至尊":"CHAR-DIKUN","帝昆·乱古":"CHAR-DIKUN","蒲魔王":"CHAR-PUMOWANG","异域魔植王":"CHAR-PUMOWANG","蒲魔王·乱古":"CHAR-PUMOWANG","混元仙王":"CHAR-HUNYUANXIANWANG","盘王挚友":"CHAR-HUNYUANXIANWANG","混元仙王·乱古":"CHAR-HUNYUANXIANWANG","仙金道人":"CHAR-XIANJINDAOREN","仙金道人·乱古":"CHAR-XIANJINDAOREN","敖晟":"CHAR-AOSHENG","仙域设伏仙王":"CHAR-AOSHENG","敖晟·乱古":"CHAR-AOSHENG","太始":"CHAR-TAISHI","仙域三王之一":"CHAR-TAISHI","太始·乱古":"CHAR-TAISHI","元初":"CHAR-YUANCHU","元初·乱古":"CHAR-YUANCHU","水晶头骨":"CHAR-SHUIJINGTOUGU","禁区三灵之一":"CHAR-SHUIJINGTOUGU","水晶头骨·乱古":"CHAR-SHUIJINGTOUGU","楚风":"CHAR-CHUFENG","楚魔头":"CHAR-CHUFENG","楚人贩子":"CHAR-CHUFENG","吴轮回":"CHAR-CHUFENG","姬大德":"CHAR-CHUFENG","曹德":"CHAR-CHUFENG","周正德":"CHAR-CHUFENG","楚萝莉":"CHAR-CHUFENG","大盗楚萝莉":"CHAR-CHUFENG","楚终极":"CHAR-CHUFENG","楚天帝":"CHAR-CHUFENG","楚风·圣墟":"CHAR-CHUFENG","妖妖":"CHAR-YAOYAO","上古天女":"CHAR-YAOYAO","星空下第一人":"CHAR-YAOYAO","妖妖·圣墟":"CHAR-YAOYAO","林诺依":"CHAR-LINNUOYI","诺依":"CHAR-LINNUOYI","大齐皇主转修":"CHAR-LINNUOYI","林诺依·圣墟":"CHAR-LINNUOYI","周曦":"CHAR-ZHOUXI","少女曦":"CHAR-ZHOUXI","雍州明珠":"CHAR-ZHOUXI","周曦·圣墟":"CHAR-ZHOUXI","九道一":"CHAR-JIUDAOYI","老皮":"CHAR-JIUDAOYI","第一山大师伯":"CHAR-JIUDAOYI","九道一·圣墟":"CHAR-JIUDAOYI","腐烂大黑狗":"CHAR-HEIHUANG","黑皇暮年":"CHAR-HEIHUANG","狗皇·圣墟":"CHAR-HEIHUANG","腐尸":"CHAR-CAOYUSHENG","段德暮年":"CHAR-CAOYUSHENG","第一山二师伯":"CHAR-CAOYUSHENG","腐尸·圣墟":"CHAR-CAOYUSHENG","黄牛":"CHAR-HUANGNIU","神兽小黄牛":"CHAR-HUANGNIU","黄牛·圣墟":"CHAR-HUANGNIU","秦珞音":"CHAR-QINLUOYIN","大梦净土圣女":"CHAR-QINLUOYIN","秦珞音·圣墟":"CHAR-QINLUOYIN","映谪仙":"CHAR-YINGZHEXIAN","亚仙族神女":"CHAR-YINGZHEXIAN","映谪仙·圣墟":"CHAR-YINGZHEXIAN","太武":"CHAR-TAIWU","太武天尊":"CHAR-TAIWU","大渊黑手":"CHAR-TAIWU","太武·圣墟":"CHAR-TAIWU","武疯子":"CHAR-WUFENGZI","阳间武皇":"CHAR-WUFENGZI","武疯子·圣墟":"CHAR-WUFENGZI","黎龘":"CHAR-LIDA","史前大黑手":"CHAR-LIDA","黎三龙":"CHAR-LIDA","黎龘·圣墟":"CHAR-LIDA","大黑牛":"CHAR-DAHEINIU","大力牛魔拳王":"CHAR-DAHEINIU","大黑牛·圣墟":"CHAR-DAHEINIU","欧阳风":"CHAR-OUYANGFENG","欧阳大爷":"CHAR-OUYANGFENG","斜眼蛤蟆":"CHAR-OUYANGFENG","欧阳风·圣墟":"CHAR-OUYANGFENG","老驴":"CHAR-LAOLV","吕飞扬":"CHAR-LAOLV","老驴·圣墟":"CHAR-LAOLV","东北虎":"CHAR-DONGBEIHU","西伯利亚虎王":"CHAR-DONGBEIHU","东北虎·圣墟":"CHAR-DONGBEIHU","小道士":"CHAR-XIAODAOSHI","楚风秦珞音之子":"CHAR-XIAODAOSHI","小道士·圣墟":"CHAR-XIAODAOSHI","映晓晓":"CHAR-YINGXIAOXIAO","银发小萝莉":"CHAR-YINGXIAOXIAO","映晓晓·圣墟":"CHAR-YINGXIAOXIAO","映无敌":"CHAR-YINGWUDI","亚仙族大舅哥":"CHAR-YINGWUDI","映无敌·圣墟":"CHAR-YINGWUDI","楚致远":"CHAR-CHUZHIYUAN","楚风父亲":"CHAR-CHUZHIYUAN","楚致远·圣墟":"CHAR-CHUZHIYUAN","王静":"CHAR-WANGJING","楚风母亲":"CHAR-WANGJING","王静·圣墟":"CHAR-WANGJING","姜洛神":"CHAR-JIANGLUOSHEN","菩提基因国民女神":"CHAR-JIANGLUOSHEN","姜洛神·圣墟":"CHAR-JIANGLUOSHEN","夏千语":"CHAR-XIAQIANYU","玉虚宫清冷仙子":"CHAR-XIAQIANYU","夏千语·圣墟":"CHAR-XIAQIANYU","陆通":"CHAR-LUTONG","通天虫洞老头子":"CHAR-LUTONG","陆通·圣墟":"CHAR-LUTONG","魏恒":"CHAR-WEIHENG","西林族老祖":"CHAR-WEIHENG","魏恒·圣墟":"CHAR-WEIHENG","钧驮":"CHAR-JUNTUO","小阴间第一人":"CHAR-JUNTUO","钧驮·圣墟":"CHAR-JUNTUO","老古":"CHAR-LAOGU","黎龘幼弟":"CHAR-LAOGU","老古·圣墟":"CHAR-LAOGU","雍州霸主":"CHAR-ZHOUZHENGDE","周正德·圣墟":"CHAR-ZHOUZHENGDE","浑弈":"CHAR-HUNYI","武疯子幼徒":"CHAR-HUNYI","浑弈·圣墟":"CHAR-HUNYI","弥天":"CHAR-MITIAN","六耳猕猴少主":"CHAR-MITIAN","弥天·圣墟":"CHAR-MITIAN","弥清":"CHAR-MIQING","六耳明珠":"CHAR-MIQING","弥清·圣墟":"CHAR-MIQING","赤峰":"CHAR-CHIFENG","九头鸟神王":"CHAR-CHIFENG","赤峰·圣墟":"CHAR-CHIFENG","莫风":"CHAR-MOFENG","莫家人王少主":"CHAR-MOFENG","莫风·圣墟":"CHAR-MOFENG","恒王":"CHAR-HENGWANG","阳间恒族之主":"CHAR-HENGWANG","恒王·圣墟":"CHAR-HENGWANG","洛天仙":"CHAR-LUOTIANXIAN","上苍女道祖":"CHAR-LUOTIANXIAN","洛天仙·圣墟":"CHAR-LUOTIANXIAN","帝骨哥":"CHAR-DIGUGE","上苍准仙帝盟友":"CHAR-DIGUGE","帝骨哥·圣墟":"CHAR-DIGUGE","道陵":"CHAR-DAOLING","上苍战将道祖":"CHAR-DAOLING","道陵·圣墟":"CHAR-DAOLING","魔祖":"CHAR-MOZU","上苍魔道巨擘":"CHAR-MOZU","魔祖·圣墟":"CHAR-MOZU","白鸦":"CHAR-BAIYA","禁忌绝顶鸦皇":"CHAR-BAIYA","白鸦·圣墟":"CHAR-BAIYA","魂河无上":"CHAR-HUNHEWUSHANG","魂河守关无上":"CHAR-HUNHEWUSHANG","魂河无上·圣墟":"CHAR-HUNHEWUSHANG","古地府主事":"CHAR-GUDIFUZHU","阴府无上":"CHAR-GUDIFUZHU","古地府主事·圣墟":"CHAR-GUDIFUZHU","四极浮土巨头":"CHAR-SIJIJUTOU","浮土无上":"CHAR-SIJIJUTOU","四极浮土巨头·圣墟":"CHAR-SIJIJUTOU","堕落道祖":"CHAR-DUOLUODAOZU","上苍叛变道祖":"CHAR-DUOLUODAOZU","堕落道祖·圣墟":"CHAR-DUOLUODAOZU","高原六大始祖":"CHAR-LIUSHIZU","厄土始祖（六祖完本设定）":"CHAR-LIUSHIZU","高原六大始祖·圣墟":"CHAR-LIUSHIZU","苍狼王":"CHAR-CANGLANGWANG","苍狼王·圣墟":"CHAR-CANGLANGWANG","银翅天神":"CHAR-YINCHITIANSHEN","银翅天神·圣墟":"CHAR-YINCHITIANSHEN","金刚":"CHAR-JINGANG","暴猿王":"CHAR-JINGANG","金刚·圣墟":"CHAR-JINGANG","白蛇":"CHAR-BAISHE","太行白仙":"CHAR-BAISHE","白蛇·圣墟":"CHAR-BAISHE","卢诗韵":"CHAR-LUSHIYUN","卢诗韵·圣墟":"CHAR-LUSHIYUN","陈洛言":"CHAR-CHENLUOYAN","用剑宗师":"CHAR-CHENLUOYAN","陈洛言·圣墟":"CHAR-CHENLUOYAN","熊坤":"CHAR-XIONGKUN","熊坤·圣墟":"CHAR-XIONGKUN","胡生":"CHAR-HUSHENG","胡生·圣墟":"CHAR-HUSHENG","龙大宇":"CHAR-LONGDAYU","怪龙":"CHAR-LONGDAYU","楚风背锅苦主":"CHAR-LONGDAYU","龙大宇·圣墟":"CHAR-LONGDAYU","罗世荣":"CHAR-LUOSHIRONG","天神族少神":"CHAR-LUOSHIRONG","罗世荣·圣墟":"CHAR-LUOSHIRONG","元世成":"CHAR-YUANSHICHENG","元世成·圣墟":"CHAR-YUANSHICHENG","元媛":"CHAR-YUANYUAN","元媛·圣墟":"CHAR-YUANYUAN","齐嵘":"CHAR-QIRONG","天尊传承者":"CHAR-QIRONG","齐嵘·圣墟":"CHAR-QIRONG","弥鸿":"CHAR-MIHONG","六耳老宿":"CHAR-MIHONG","弥鸿·圣墟":"CHAR-MIHONG","萧遥":"CHAR-XIAOYAO-SX","萧遥·圣墟":"CHAR-XIAOYAO-SX","清音":"CHAR-QINGYIN","秦珞音阳间转生身":"CHAR-QINGYIN","清音·圣墟":"CHAR-QINGYIN","明叔":"CHAR-MINGSHU","轮回路护道残灵":"CHAR-MINGSHU","明叔·圣墟":"CHAR-MINGSHU","周尚":"CHAR-ZHOUSHANG","周尚·圣墟":"CHAR-ZHOUSHANG","羽尚":"CHAR-YUSHANG","天帝旧部忠烈血裔":"CHAR-YUSHANG","羽尚·圣墟":"CHAR-YUSHANG","蚕皇":"CHAR-CANHUANG","蚕皇·圣墟":"CHAR-CANHUANG","古青":"CHAR-GUQING","叶天帝记名传人渊源":"CHAR-GUQING","古青·圣墟":"CHAR-GUQING","沅族准天尊":"CHAR-YUANZU","沅族准天尊·圣墟":"CHAR-YUANZU","罗洪":"CHAR-LUOHONG","罗洪·圣墟":"CHAR-LUOHONG","阎洛":"CHAR-YANLUO","尸族少主":"CHAR-YANLUO","阎洛·圣墟":"CHAR-YANLUO","西林神子":"CHAR-XILINSHENZI","叛族年轻领军":"CHAR-XILINSHENZI","西林神子·圣墟":"CHAR-XILINSHENZI","宇文风":"CHAR-YUWENFENG","域外降临老怪":"CHAR-YUWENFENG","宇文风·圣墟":"CHAR-YUWENFENG","白凤":"CHAR-BAIFENG","白凤·圣墟":"CHAR-BAIFENG","九命猫王":"CHAR-JIUMINGMAO","猫王":"CHAR-JIUMINGMAO","九命猫王·圣墟":"CHAR-JIUMINGMAO","四劫雀主":"CHAR-SIJIEQUE","四劫雀主·圣墟":"CHAR-SIJIEQUE","机械族圣子":"CHAR-JIXIEZI","金属进化天骄":"CHAR-JIXIEZI","机械族圣子·圣墟":"CHAR-JIXIEZI","佛族金身罗汉":"CHAR-FOZULUOHAN","阳间佛门传人":"CHAR-FOZULUOHAN","佛族金身罗汉·圣墟":"CHAR-FOZULUOHAN","道族传人":"CHAR-DAOZUCHUANREN","阳间道门天骄":"CHAR-DAOZUCHUANREN","道族传人·圣墟":"CHAR-DAOZUCHUANREN","始魔族传人":"CHAR-SHIMOZU","始魔族传人·圣墟":"CHAR-SHIMOZU","天仙族圣女":"CHAR-TIANXIANNV","天仙族圣女·圣墟":"CHAR-TIANXIANNV","灵族宿老":"CHAR-LINGZULAO","灵族宿老·圣墟":"CHAR-LINGZULAO","幽冥族老祖":"CHAR-YOUMINGLAO","幽冥族老祖·圣墟":"CHAR-YOUMINGLAO","黄尚":"CHAR-HUANGSHANG","火精族王者":"CHAR-HUANGSHANG","黄尚·圣墟":"CHAR-HUANGSHANG","通天虫主":"CHAR-CHONGZHU","星空渡口执事":"CHAR-CHONGZHU","通天虫主·圣墟":"CHAR-CHONGZHU","黑血平台主事":"CHAR-HEIXUEZHU","地下悬赏头目":"CHAR-HEIXUEZHU","黑血平台主事·圣墟":"CHAR-HEIXUEZHU","原兽平台名嘴":"CHAR-YUANSHOUZHU","星空解说宿老":"CHAR-YUANSHOUZHU","原兽平台名嘴·圣墟":"CHAR-YUANSHOUZHU","羽化遗臣":"CHAR-YUHUAYICHEN","第一山看山童老":"CHAR-YUHUAYICHEN","羽化遗臣·圣墟":"CHAR-YUHUAYICHEN","脚印准仙帝":"CHAR-JIAOYINDI","堤坝无名准仙帝":"CHAR-JIAOYINDI","脚印准仙帝·帝落":"CHAR-JIAOYINDI","无终仙王":"CHAR-WUZHONG","无终之主":"CHAR-WUZHONG","无终仙王·仙古":"CHAR-WUZHONG","六道轮回仙王":"CHAR-LIUDAO","轮回仙王":"CHAR-LIUDAO","六道轮回仙王·仙古":"CHAR-LIUDAO","仙古祖祭灵":"CHAR-LIUSHEN","柳神·仙古":"CHAR-LIUSHEN","帝尊":"CHAR-DIZUN","古天庭之主":"CHAR-DIZUN","帝尊·神话":"CHAR-DIZUN","不死天皇":"CHAR-BUSITIANHUANG","五色神凰":"CHAR-BUSITIANHUANG","万族共尊":"CHAR-BUSITIANHUANG","不死天皇·太古":"CHAR-BUSITIANHUANG","斗战圣皇":"CHAR-DOUZHAN","太古战皇":"CHAR-DOUZHAN","斗战圣皇·太古":"CHAR-DOUZHAN","虚空大帝":"CHAR-XUKONG","姬家始祖":"CHAR-XUKONG","虚空大帝·荒古":"CHAR-XUKONG","持面具小女孩":"CHAR-HENREN","羽化覆灭者":"CHAR-HENREN","狠人大帝·荒古":"CHAR-HENREN","荒古镇世大帝":"CHAR-WUSHI","无始大帝·荒古":"CHAR-WUSHI","上古地球第一天女":"CHAR-YAOYAO","妖妖·断层":"CHAR-YAOYAO","苍帝":"CHAR-CANGDI","界海黑暗准仙帝":"CHAR-CANGDI","苍帝·帝落":"CHAR-CANGDI","鸿帝":"CHAR-HONGDI","界海四帝之一":"CHAR-HONGDI","鸿帝·帝落":"CHAR-HONGDI","羽帝":"CHAR-YUDI","弑魂箭准仙帝":"CHAR-YUDI","羽帝·帝落":"CHAR-YUDI","灭世老人":"CHAR-MIESHILAOREN","九幽獓始祖":"CHAR-MIESHILAOREN","灭世老人·帝落":"CHAR-MIESHILAOREN","九叶剑草":"CHAR-JIUYEJIANCAO","十凶剑草":"CHAR-JIUYEJIANCAO","九叶剑草·仙古":"CHAR-JIUYEJIANCAO","鲲鹏":"CHAR-KUNPENG","太古十凶鲲鹏真身":"CHAR-KUNPENG","鲲鹏·仙古":"CHAR-KUNPENG","雷帝":"CHAR-LEIDI","十凶雷帝":"CHAR-LEIDI","雷帝·仙古":"CHAR-LEIDI","真龙":"CHAR-ZHENLONG","十凶之首仙王":"CHAR-ZHENLONG","真龙·仙古":"CHAR-ZHENLONG","川英":"CHAR-CHUANYING","古天庭第一神将":"CHAR-CHUANYING","川英·神话":"CHAR-CHUANYING","灵宝天尊":"CHAR-LINGBAO","组字秘与诛仙阵主":"CHAR-LINGBAO","灵宝天尊·神话":"CHAR-LINGBAO","道德天尊":"CHAR-DAODE","神话开篇天尊（与后世通灵老子分属两实体）":"CHAR-DAODE","道德天尊·神话":"CHAR-DAODE","渡劫天尊":"CHAR-CAOYUSHENG","曹雨生神话世":"CHAR-CAOYUSHENG","渡劫天尊·神话":"CHAR-CAOYUSHENG","元始天尊":"CHAR-YUANSHI","神话攻伐天尊":"CHAR-YUANSHI","元始天尊·神话":"CHAR-YUANSHI","太阳圣皇":"CHAR-SHUANGHUANG","人族太古始祖皇":"CHAR-SHUANGHUANG","太阳圣皇·太古":"CHAR-SHUANGHUANG","太阴人皇":"CHAR-TAIYINRENHUANG","人族太阴古皇":"CHAR-TAIYINRENHUANG","太阴人皇·太古":"CHAR-TAIYINRENHUANG","神蚕古皇":"CHAR-SHENCANHUANG","九变古皇":"CHAR-SHENCANHUANG","神蚕古皇·太古":"CHAR-SHENCANHUANG","斗战胜佛":"CHAR-DOUZHANSHENGFO","圣皇胞弟":"CHAR-DOUZHANSHENGFO","斗战胜佛·太古":"CHAR-DOUZHANSHENGFO","万龙皇":"CHAR-WANLONGHUANG","万龙皇·太古":"CHAR-WANLONGHUANG","麒麟古皇":"CHAR-QILINHUANG","麒麟古皇·太古":"CHAR-QILINHUANG","恒宇大帝":"CHAR-HENGYU","姜家始祖":"CHAR-HENGYU","恒宇大帝·荒古":"CHAR-HENGYU","西皇母":"CHAR-XIHUANGMU","瑶池始祖":"CHAR-XIHUANGMU","无始之母":"CHAR-XIHUANGMU","西皇母·荒古":"CHAR-XIHUANGMU","乱古大帝":"CHAR-LUANGUDADI","百败成帝者":"CHAR-LUANGUDADI","乱古大帝·荒古":"CHAR-LUANGUDADI","太皇":"CHAR-TAIHUANG","大夏始祖":"CHAR-TAIHUANG","太皇·荒古":"CHAR-TAIHUANG","阿弥陀佛大帝":"CHAR-AMITUOFUO","西漠佛帝":"CHAR-AMITUOFUO","阿弥陀佛大帝·荒古":"CHAR-AMITUOFUO","青帝":"CHAR-QINGDI","万古青天一株莲":"CHAR-QINGDI","青帝·荒古":"CHAR-QINGDI","留守神将老皮":"CHAR-JIUDAOYI","九道一·断层":"CHAR-JIUDAOYI","原初骨文尊王":"CHAR-DILUOWANG","创法部族老祖":"CHAR-DILUOWANG","原初骨文尊王·帝落":"CHAR-DILUOWANG","守坝老仙王":"CHAR-SHOUBAWANG","堤坝守望者":"CHAR-SHOUBAWANG","守坝老仙王·帝落":"CHAR-SHOUBAWANG","天角蚁老祖":"CHAR-LAOTIANJIAOYI","十凶老天角蚁":"CHAR-LAOTIANJIAOYI","天角蚁老祖·仙古":"CHAR-LAOTIANJIAOYI","不死凤凰始祖":"CHAR-ZHENHUANGZU","十凶真凰":"CHAR-ZHENHUANGZU","不死凤凰始祖·仙古":"CHAR-ZHENHUANGZU","蛄族始祖":"CHAR-GUZUSHIZU","十凶时空蛄":"CHAR-GUZUSHIZU","蛄族始祖·仙古":"CHAR-GUZUSHIZU","九幽獓仙古王":"CHAR-JIUYOUAO-XG","十凶九幽獓脉":"CHAR-JIUYOUAO-XG","九幽獓仙古王·仙古":"CHAR-JIUYOUAO-XG","仙古边荒战王":"CHAR-XIANGUZHANWANG","七王先祖":"CHAR-XIANGUZHANWANG","仙古边荒战王·仙古":"CHAR-XIANGUZHANWANG","仙域守门使":"CHAR-XIANMENSHI","青铜门执律仙":"CHAR-XIANMENSHI","仙域守门使·仙古":"CHAR-XIANMENSHI","无量天尊":"CHAR-WULIANG","神话九尊之一":"CHAR-WULIANG","无量天尊·神话":"CHAR-WULIANG","寂灭天尊":"CHAR-JIMIE","神话杀伐天尊":"CHAR-JIMIE","寂灭天尊·神话":"CHAR-JIMIE","神将古飞":"CHAR-TIANTINGJIANG","古天庭战将":"CHAR-TIANTINGJIANG","神将古飞·神话":"CHAR-TIANTINGJIANG","老子（函谷化生）":"CHAR-LAOZI-HANGU","帝尸通灵西出函谷者":"CHAR-LAOZI-HANGU","老子（函谷化生）·神话":"CHAR-LAOZI-HANGU","释迦牟尼":"CHAR-SHIJIAMOUNI","菩提证道者":"CHAR-SHIJIAMOUNI","释迦牟尼·神话":"CHAR-SHIJIAMOUNI","血凰古皇":"CHAR-XUEHUANGHUANG","血凰山始祖":"CHAR-XUEHUANGHUANG","血凰古皇·太古":"CHAR-XUEHUANGHUANG","黄金古皇":"CHAR-HUANGJINHUANG","太古黄金窟始祖":"CHAR-HUANGJINHUANG","黄金古皇·太古":"CHAR-HUANGJINHUANG","原始湖古皇":"CHAR-YUANSHIHUHUANG","元古先祖":"CHAR-YUANSHIHUHUANG","原始湖古皇·太古":"CHAR-YUANSHIHUHUANG","八部神将统领":"CHAR-BABUSHENJIANG","天皇近卫首领":"CHAR-BABUSHENJIANG","八部神将统领·太古":"CHAR-BABUSHENJIANG","汤谷护道人祖":"CHAR-TANGGURENZU","太阳圣皇旧部":"CHAR-TANGGURENZU","汤谷护道人祖·太古":"CHAR-TANGGURENZU","伏羲大帝":"CHAR-FUXI","伏羲龙碑之主":"CHAR-FUXI","伏羲大帝·荒古":"CHAR-FUXI","女娲大帝":"CHAR-NVWA","补天人族女帝":"CHAR-NVWA","女娲大帝·荒古":"CHAR-NVWA","九黎大帝":"CHAR-JIULIDADI","九黎图铸造者":"CHAR-JIULIDADI","九黎大帝·荒古":"CHAR-JIULIDADI","羽化大帝":"CHAR-YUHUADADI","中州羽化始祖":"CHAR-YUHUADADI","羽化大帝·荒古":"CHAR-YUHUADADI","荒古第一代大成圣体":"CHAR-SHENGTI-FIRST","平禁区圣体始祖":"CHAR-SHENGTI-FIRST","荒古第一代大成圣体·荒古":"CHAR-SHENGTI-FIRST","幼年狠人兄长":"CHAR-HENRENBRO","圣体血脉幼兄":"CHAR-HENRENBRO","幼年狠人兄长·荒古":"CHAR-HENRENBRO","羽化天坛主祭老祖":"CHAR-YUHUZHUJI","夺血献祭黑手":"CHAR-YUHUZHUJI","羽化天坛主祭老祖·荒古":"CHAR-YUHUZHUJI","荒古姬家二世主":"CHAR-HG-JIJIAZHU","虚空大帝亲子护族人":"CHAR-HG-JIJIAZHU","荒古姬家二世主·荒古":"CHAR-HG-JIJIAZHU","荒古姜家二世主":"CHAR-HG-JIANGZHU","恒宇炉执掌嗣":"CHAR-HG-JIANGZHU","荒古姜家二世主·荒古":"CHAR-HG-JIANGZHU","张林":"CHAR-ZHANGLIN","源天祖师后辈大成源天师":"CHAR-ZHANGLIN","张林·荒古":"CHAR-ZHANGLIN","南岭妖皇雪月清":"CHAR-XUEYUEQING","南岭妖皇":"CHAR-XUEYUEQING","南岭妖皇雪月清·荒古":"CHAR-XUEYUEQING","砍柴古圣（荒古试炼使）":"CHAR-HG-GULUSHI","荒古接引使":"CHAR-HG-GULUSHI","砍柴古圣（荒古试炼使）·荒古":"CHAR-HG-GULUSHI","上古地球圣师之首":"CHAR-DC-SHENGSHI","昆仑护星大圣师":"CHAR-DC-SHENGSHI","上古地球圣师之首·断层":"CHAR-DC-SHENGSHI","上古妖妖祖父":"CHAR-YAOYAOZUFU","地球上古圣皇宿老":"CHAR-YAOYAOZUFU","上古妖妖祖父·断层":"CHAR-YAOYAOZUFU","断层期西林叛帅":"CHAR-DC-XILINSHUAI","背刺内奸统领":"CHAR-DC-XILINSHUAI","断层期西林叛帅·断层":"CHAR-DC-XILINSHUAI","天庭留守断臂老将":"CHAR-DC-LAOJIANG","上苍裂口守望兵":"CHAR-DC-LAOJIANG","天庭留守断臂老将·断层":"CHAR-DC-LAOJIANG","初裂轮回守磨灵":"CHAR-DC-SHIMOLING","轮回路初刻者残念":"CHAR-DC-SHIMOLING","初裂轮回守磨灵·断层":"CHAR-DC-SHIMOLING","史前阳间老天师":"CHAR-DC-TIANSHI","场域天书传薪者":"CHAR-DC-TIANSHI","史前阳间老天师·断层":"CHAR-DC-TIANSHI","后文明先秦守藏人":"CHAR-DC-XIANQIN","折叠秘境封山道人":"CHAR-DC-XIANQIN","后文明先秦守藏人·断层":"CHAR-DC-XIANQIN"};

  const ERA_ID_TO_CODE = {
    E0: '帝落', E1: '仙古', E2: '乱古', E3: '神话', E4: '太古',
    E5: '荒古', E6: '遮天', E7: '断层', E8: '圣墟',
  };

  const DB_NAME = 'zt_custom_avatars_v1';
  const STORE_NAME = 'avatars';
  const STYLES = Object.freeze([
    Object.freeze({ id: 'AB', name: '玄石精绘', short: '精绘', desc: '国漫清隽面光 · 玄石黑金暗底' }),
    Object.freeze({ id: 'C', name: '乌金工笔', short: '工笔', desc: '新国风细墨线 · 乌金古墨暗底' }),
  ]);
  const validStyle = style => style === 'AB' || style === 'C';
  let defaultStyle = 'AB';
  const prefKey = 'pref:default_style';
  const styleOverrideMap = new Map();
  let prefRecord = null;
  let hydrated = false;
  let clearedBeforeLoad = false;
  const changedBeforeLoad = new Set();
  let storageQueue = Promise.resolve();
  let destroyed = false;

  // 索引构建（纯内存轻量映射，不解码任何图片字节）
  const shotKeyToIdx = new Map();
  const roleToShotIdxs = new Map();
  for (let i = 0; i < SHOT_META.length; i++) {
    const [k, r] = SHOT_META[i];
    shotKeyToIdx.set(k, i);
    let arr = roleToShotIdxs.get(r);
    if (!arr) {
      arr = [];
      roleToShotIdxs.set(r, arr);
    }
    arr.push(i);
  }

  const decodedUrlCache = new Map();
  const croppedUrlCache = new Map();
  const cropping = new Set();
  const sealUrlCache = new Map();
  const customMap = new Map(); // storageKey -> { key, scope, src, updatedAt }
  const createdBlobUrls = [];

  function normEraCode(ctx) {
    if (!ctx) return '';
    if (ctx.eraCode && typeof ctx.eraCode === 'string') {
      const m = ctx.eraCode.match(/帝落|仙古|乱古|神话|太古|荒古|遮天|断层|圣墟/);
      if (m) return m[0];
    }
    if (ctx.eraId && ERA_ID_TO_CODE[ctx.eraId]) return ERA_ID_TO_CODE[ctx.eraId];
    try {
      const st = W.__ZT_LAST_STAT_DATA__ || (typeof W.getAllVariables === 'function' ? W.getAllVariables()?.stat_data : null);
      const eid = st?.时空?.当前纪元ID;
      if (eid && ERA_ID_TO_CODE[eid]) return ERA_ID_TO_CODE[eid];
    } catch (_) {}
    return '';
  }

  function getActiveChatId(ctx) {
    if (ctx && ctx.chatId) return String(ctx.chatId);
    try {
      const stCtx = W.SillyTavern?.getContext?.();
      if (stCtx?.chatId) return String(stCtx.chatId);
    } catch (_) {}
    return 'default_chat';
  }

  const galleryLoads = new Map();
  let galleryEpoch = 0;
  let galleryTimer = null;
  function changedArt() {
    if (destroyed || galleryTimer != null) return;
    galleryTimer = W.setTimeout(() => { galleryTimer = null; if (!destroyed) emitChanged({ gallery: true }); }, 15);
  }
  function refreshArt() {
    galleryEpoch++;
    galleryLoads.clear();
    croppedUrlCache.clear();
    for (const img of D.querySelectorAll('img[data-zt-avatar-ui]')) {
      bindWorkshopArt(img, 'data:image/gif;base64,R0lGODlhAQABAAD/ACwAAAAAAQABAAACADs=#zt-art-' + img.getAttribute('data-zt-avatar-ui'));
    }
    changedArt();
  }
  function galleryPortrait(idx, style) {
    const art = W.ZTLocalArt;
    const slug = SHOT_SLUGS[idx];
    if (!art || !slug || !art.status().installed) return '';
    const asset = 'portraits/' + style + '/' + slug;
    const hit = art.url(asset);
    if (hit || galleryLoads.has(asset)) return hit || '';
    const epoch = galleryEpoch;
    const task = Promise.resolve(art.loadUrl(asset)).then(url => {
      if (!destroyed && epoch === galleryEpoch && url) changedArt();
    }, () => {}).finally(() => { if (galleryLoads.get(asset) === task) galleryLoads.delete(asset); });
    galleryLoads.set(asset, task);
    return '';
  }

  function materializeShotSrc(idx, style, key) {
    if (SHOT_SLUGS.length) return galleryPortrait(idx, style);
    if (decodedUrlCache.has(key)) return decodedUrlCache.get(key);
    const b64 = (style === 'C' ? SHOT_B64_C : SHOT_B64)[idx];
    if (!b64) return '';
    let url = '';
    try {
      if (typeof W.URL?.createObjectURL === 'function' && typeof atob === 'function') {
        const bin = atob(b64);
        const bytes = new Uint8Array(bin.length);
        for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
        const blob = new Blob([bytes], { type: 'image/webp' });
        url = W.URL.createObjectURL(blob);
        createdBlobUrls.push(url);
      }
    } catch (_) {}
    if (!url) {
      url = 'data:image/webp;base64,' + b64;
    }
    decodedUrlCache.set(key, url);
    return url;
  }

  function cropInBackground(key, portrait, crop) {
    if (!W.Image || !W.URL?.createObjectURL || cropping.has(key) || destroyed) return;
    const canvas = D.createElement('canvas');
    const ctx = canvas.getContext?.('2d');
    if (!ctx || !canvas.toBlob) return;
    cropping.add(key);
    const img = new W.Image();
    img.onerror = () => cropping.delete(key);
    img.onload = () => {
      if (destroyed) return;
      const [x, y, w, h] = crop;
      const iw = img.naturalWidth, ih = img.naturalHeight;
      canvas.width = canvas.height = 192;
      ctx.drawImage(img, x * iw, y * ih, w * iw, h * ih, 0, 0, 192, 192);
      canvas.toBlob(blob => {
        cropping.delete(key);
        if (!blob || destroyed) return;
        const url = W.URL.createObjectURL(blob);
        croppedUrlCache.set(key, url);
        createdBlobUrls.push(url);
        if (D.querySelectorAll) {
          for (const el of D.querySelectorAll('img[data-zt-crop-src]')) {
            if (el.getAttribute('data-zt-crop-src') === portrait) {
              el.style?.removeProperty?.('object-view-box');
              el.removeAttribute('data-zt-crop-src');
              el.src = url;
            }
          }
        }
        emitChanged({ croppedKey: key });
      }, 'image/webp', 0.88);
    };
    img.src = portrait;
  }

  function shotPictures(idx, style) {
    const key = idx + ':' + style + (SHOT_SLUGS.length ? ':' + galleryEpoch : '');
    const portraitSrc = materializeShotSrc(idx, style, key);
    if (!portraitSrc) {
      const [, roleId, name] = SHOT_META[idx];
      const seal = makeSealSvgDataUrl(name, roleId);
      return { src: seal.src, portraitSrc: seal.src, viewBox: '', crop: null };
    }
    const crop = SHOT_META[idx][style === 'C' ? 7 : 6] || null;
    const square = croppedUrlCache.get(key);
    let viewBox = '';
    if (!square && crop && !(crop[0] === 0 && crop[1] === 0 && crop[2] === 1 && crop[3] === 1)) {
      const [x, y, w, h] = crop;
      const insets = [y, 1 - x - w, 1 - y - h, x].map(n => Number((Math.max(0, n) * 100).toFixed(4)) + '%');
      viewBox = 'inset(' + insets.join(' ') + ')';
      cropInBackground(key, portraitSrc, crop);
    }
    return { src: square || portraitSrc, portraitSrc, viewBox, crop };
  }

  // 工坊也能独立启用。旅人通用立绘由本 iframe 直接向图库取，不保存其他脚本的函数。
  function bindWorkshopArt(img, src) {
    const marker = 'data:image/gif;base64,R0lGODlhAQABAAD/ACwAAAAAAQABAAACADs=#zt-art-';
    const key = typeof src === 'string' && src.startsWith(marker) ? src.slice(marker.length) : '';
    if (!/^[a-z0-9-]+$/i.test(key)) return false;
    // 开局或状态栏已经接管这个节点时，保留它们自己的异步更新。
    if (img.getAttribute?.('data-zt-ui-owner') && img.getAttribute('data-zt-ui-art') === key) return true;
    img.setAttribute('data-zt-avatar-ui', key);
    const art = W.ZTLocalArt;
    const asset = 'art/' + key;
    const apply = url => {
      if (!destroyed && url && img.getAttribute('data-zt-avatar-ui') === key && img.getAttribute('src') !== url) img.src = url;
    };
    const url = art?.url(asset);
    if (url) apply(url);
    else if (art?.status().installed) art.loadUrl(asset).then(apply, () => {});
    return true;
  }

  function applyImg(imgEl, picked, mode = 'avatar') {
    const src = mode === 'portrait' ? picked.portraitSrc || picked.src : picked.src;
    if (mode !== 'portrait' && picked.viewBox) {
      imgEl.style.setProperty('object-view-box', picked.viewBox);
      imgEl.setAttribute?.('data-zt-crop-src', picked.portraitSrc || '');
    } else {
      imgEl.style.removeProperty('object-view-box');
      imgEl.removeAttribute?.('data-zt-crop-src');
    }
    if (SHOT_SLUGS.length && bindWorkshopArt(imgEl, src)) return;
    imgEl.removeAttribute?.('data-zt-ui-art');
    imgEl.removeAttribute?.('data-zt-avatar-ui');
    if (imgEl.getAttribute?.('src') !== src) imgEl.src = src;
  }

  function hashStr(str) {
    let h = 2166136261 >>> 0;
    const s = String(str || '道');
    for (let i = 0; i < s.length; i++) {
      h ^= s.charCodeAt(i);
      h = Math.imul(h, 16777619) >>> 0;
    }
    return h >>> 0;
  }

  const SEAL_PALETTES = [
    { bg: '#121A1D', ring: '#3B7A6C', text: '#E6E0D4' }, // 三世铜棺绿锈
    { bg: '#1B140C', ring: '#C89B40', text: '#F2EAD8' }, // 玄黄母气暗金
    { bg: '#1E1514', ring: '#9E2B25', text: '#EFE9DC' }, // 荒古朱砂印
    { bg: '#0E1722', ring: '#4CA6E8', text: '#DCE6F0' }, // 昆仑石罐星蓝
    { bg: '#1A140E', ring: '#D97B29', text: '#EDE3D2' }, // 大荒兽骨火铜
    { bg: '#162019', ring: '#5C8A67', text: '#E7EFE8' }, // 太玄拙峰松烟
  ];

  function extractSealChar(name) {
    const clean = String(name || '修士').replace(/[·（(].*$/, '').replace(/[^\u4e00-\u9fa5A-Za-z]/g, '').trim();
    if (!clean) return '道';
    const compoundSurnames = ['东方', '独孤', '司马', '欧阳', '诸葛', '拓跋', '慕容', '宇文', '长孙', '轩辕', '太史'];
    for (const cs of compoundSurnames) {
      if (clean.startsWith(cs) && clean.length > 2) return cs;
    }
    return clean.slice(0, 1);
  }

  function makeSealSvgDataUrl(name, hint = '') {
    const key = name + '|' + hint;
    if (sealUrlCache.has(key)) return sealUrlCache.get(key);
    const h = hashStr(key);
    const pal = SEAL_PALETTES[h % SEAL_PALETTES.length];
    const ch = extractSealChar(name);
    const fontSize = ch.length > 1 ? 58 : 78;
    const svg = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 192 192" width="192" height="192">'
      + '<rect width="192" height="192" fill="' + pal.bg + '"/>'
      + '<path d="M14 26 H26 V14 H166 V26 H178 V166 H166 V178 H26 V166 H14 Z" fill="none" stroke="' + pal.ring + '" stroke-width="3.5" opacity="0.88"/>'
      + '<rect x="28" y="28" width="136" height="136" fill="none" stroke="' + pal.ring + '" stroke-width="1.2" stroke-dasharray="6 4" opacity="0.55"/>'
      + '<circle cx="96" cy="96" r="56" fill="none" stroke="' + pal.ring + '" stroke-width="1.5" opacity="0.38"/>'
      + '<text x="96" y="102" text-anchor="middle" dominant-baseline="central" fill="' + pal.text + '" font-family="STKaiti, KaiTi, SimSun, serif" font-weight="700" font-size="' + fontSize + '" letter-spacing="2">'
      + ch.replace(/[<>&"']/g, '')
      + '</text>'
      + '</svg>';
    const dataUrl = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(svg);
    const info = { src: dataUrl, sealChar: ch, sealBg: pal.bg };
    sealUrlCache.set(key, info);
    return info;
  }

  function resolveRoleId(nameOrRoleId, eraCode) {
    const q = String(nameOrRoleId || '').trim();
    if (!q) return null;
    if (Object.hasOwn(ROLE_META, q)) return q;
    if (shotKeyToIdx.has(q)) return SHOT_META[shotKeyToIdx.get(q)][1];
    const stripped = q.replace(/^[【\[{（(]+|[】\]}）)]+$/g, '').trim();
    if (eraCode && ALIAS_ERA[eraCode + ':' + stripped]) return ALIAS_ERA[eraCode + ':' + stripped];
    if (Object.hasOwn(ALIAS_GLOBAL, stripped)) return ALIAS_GLOBAL[stripped];
    // 尝试剥离「·纪元」后缀
    const base = stripped.split('·')[0];
    if (eraCode && ALIAS_ERA[eraCode + ':' + base]) return ALIAS_ERA[eraCode + ':' + base];
    if (Object.hasOwn(ALIAS_GLOBAL, base)) return ALIAS_GLOBAL[base];
    return null;
  }

  function pickBestShotIdx(roleId, eraCode, ctx = {}) {
    const idxs = roleToShotIdxs.get(roleId);
    if (!idxs || !idxs.length) return -1;
    if (ctx.variant) {
      const exactVar = idxs.find((i) => SHOT_META[i][5] === ctx.variant || SHOT_META[i][0] === ctx.variant);
      if (exactVar !== undefined) return exactVar;
    }
    const eraMatches = eraCode ? idxs.filter((i) => SHOT_META[i][3] === eraCode) : [];
    const pool = eraMatches.length ? eraMatches : idxs;
    if (pool.length === 1) return pool[0];

    // 根据骨龄/境界关键词智能择取幼年/少年或巅峰帝境变体
    const age = Number(ctx.age || 0);
    const realmHint = String(ctx.realm || ctx.stage || '');
    if (age > 0 && age <= 14) {
      const young = pool.find((i) => /幼|奶娃|小不点|小囡囡|少年/.test(SHOT_META[i][5]));
      if (young !== undefined) return young;
    }
    if (/帝|仙|祭道|路尽|天庭|晚年/.test(realmHint) || age >= 200) {
      const late = pool.find((i) => /帝|仙|天庭|白衣女帝|渡劫|荒天帝/.test(SHOT_META[i][5]));
      if (late !== undefined) return late;
    }
    return pool[0];
  }

  // ============== IndexedDB 自定义头像持久化（绝不进 stat_data） ==============
  function openAvatarDatabase(version) {
    return new Promise((resolve, reject) => {
      if (!W.indexedDB) { reject(new Error('浏览器未开放本地存储')); return; }
      const req = version ? W.indexedDB.open(DB_NAME, version) : W.indexedDB.open(DB_NAME);
      let blocked = false;
      req.onupgradeneeded = () => {
        if (blocked) { req.transaction.abort(); return; }
        const db = req.result;
        if (!db.objectStoreNames.contains(STORE_NAME)) {
          db.createObjectStore(STORE_NAME, { keyPath: 'storageKey' });
        }
      };
      req.onblocked = () => { blocked = true; reject(new Error('请关闭其他正在换头像的页面后再试')); };
      req.onsuccess = () => {
        const db = req.result;
        if (blocked) { db.close(); return; }
        db.onversionchange = () => db.close();
        resolve(db);
      };
      req.onerror = () => reject(req.error);
    });
  }

  async function openIdb() {
    // 开局与头像共用这个数据库。保留已存在的仓，只在缺少 avatars 时升级。
    for (;;) {
      const db = await openAvatarDatabase();
      if (db.objectStoreNames.contains(STORE_NAME)) return db;
      const nextVersion = db.version + 1;
      db.close();
      try {
        const upgraded = await openAvatarDatabase(nextVersion);
        if (upgraded.objectStoreNames.contains(STORE_NAME)) return upgraded;
        upgraded.close();
      } catch (err) {
        if (err.name !== 'VersionError') throw err;
      }
    }
  }

  async function loadAllCustomFromIdb() {
    try {
      const db = await openIdb();
      if (!db) return;
      await new Promise((resolve) => {
        const tx = db.transaction(STORE_NAME, 'readonly');
        const req = tx.objectStore(STORE_NAME).getAll();
        req.onsuccess = () => {
          for (const rec of req.result || []) {
            if (changedBeforeLoad.has(rec.storageKey) || (clearedBeforeLoad && rec.kind === 'style')) continue;
            const record = normalizeRecord(rec);
            if (record) cacheRecord(record);
          }
          resolve();
        };
        req.onerror = () => resolve();
      });
      db.close();
    } catch (_) {} finally { hydrated = true; changedBeforeLoad.clear(); }
  }

  async function writeAvatarStore(change) {
    await initialCustomReady;
    const db = await openIdb();
    try {
      await new Promise((resolve, reject) => {
        const tx = db.transaction(STORE_NAME, 'readwrite');
        tx.oncomplete = resolve;
        tx.onerror = tx.onabort = () => reject(tx.error || new Error('头像未能写入本地存储'));
        change(tx.objectStore(STORE_NAME));
      });
    } finally { db.close(); }
  }

  async function saveCustomRecord(storageKey, record) {
    await persist(store => store.put({ ...record, storageKey }));
    customMap.set(storageKey, record);
    emitChanged({ updatedKey: storageKey });
    emitReady({ updatedKey: storageKey });
  }

  async function deleteCustomRecords(keys) {
    await persist(store => keys.forEach(key => store.delete(key)));
    keys.forEach(key => customMap.delete(key));
    emitChanged({ removedKeys: keys });
    emitReady({ removedKeys: keys });
  }

  function identity(nameOrRoleId, ctx = {}) {
    const raw = String(nameOrRoleId || ctx.name || (ctx.isPlayer ? '道友' : '修士')).trim();
    const eraCode = normEraCode(ctx);
    const chosen = ctx.roleId || raw;
    const roleId = chosen === 'PLAYER' ? null : resolveRoleId(chosen, eraCode);
    const name = roleId ? ROLE_META[roleId].n : (raw === 'PLAYER' ? ctx.name || raw : raw);
    const targetId = roleId || (ctx.isPlayer || chosen === 'PLAYER' ? 'PLAYER' : 'NAME:' + name);
    return { name, roleId, targetId, eraCode, chatId: getActiveChatId(ctx) };
  }

  function scopedKey(target, scope) {
    return (scope === 'chat' ? 'chat:' + target.chatId + ':' : 'global:') + target.targetId;
  }

  function roleStyle(target) {
    const rec = styleOverrideMap.get('style:' + scopedKey(target, 'chat')) || styleOverrideMap.get('style:' + scopedKey(target, 'global'));
    return { effective: rec?.style || defaultStyle, override: rec?.style || '', scope: rec?.scope || 'default',
      targetId: target.targetId, roleId: target.roleId };
  }

  function getRoleStyle(nameOrRoleId, ctx = {}) { return roleStyle(identity(nameOrRoleId, ctx)); }

  function cacheRecord(rec) {
    if (rec.kind === 'pref') { prefRecord = rec; defaultStyle = rec.style; }
    else if (rec.kind === 'style') styleOverrideMap.set(rec.storageKey, rec);
    else customMap.set(rec.storageKey, rec);
  }

  // 点击先同步改内存。事务按点击顺序排队，与首次数据库读取及整包导入共用一条队列。
  function persist(change) {
    const result = storageQueue.then(() => writeAvatarStore(change));
    storageQueue = result.catch(error => {
      if (!destroyed) emit('zt-avatars-storage-error', { message: String(error?.message || error) });
    });
    return result;
  }

  function setDefaultStyle(style) {
    if (!validStyle(style)) throw new TypeError('未知头像画风');
    const rec = { storageKey: prefKey, kind: 'pref', style, updatedAt: Date.now() };
    if (!hydrated) changedBeforeLoad.add(prefKey);
    cacheRecord(rec);
    const saved = persist(store => store.put(rec));
    emitChanged({ updatedKey: prefKey });
    emitReady({ updatedKey: prefKey });
    return saved;
  }

  function setRoleStyle(nameOrRoleId, style, ctx = {}) {
    if (style !== '' && !validStyle(style)) throw new TypeError('未知角色画风');
    const target = identity(nameOrRoleId, ctx);
    const scope = ctx.scope === 'chat' ? 'chat' : 'global';
    const storageKey = 'style:' + scopedKey(target, scope);
    const rec = { storageKey, kind: 'style', targetId: target.targetId, scope, style, updatedAt: Date.now() };
    if (!hydrated) changedBeforeLoad.add(storageKey);
    if (style) cacheRecord(rec); else styleOverrideMap.delete(storageKey);
    const saved = persist(store => style ? store.put(rec) : store.delete(storageKey));
    emitChanged({ updatedKey: storageKey });
    return saved;
  }

  function toggleRoleStyle(name, ctx = {}) {
    const current = getRoleStyle(name, ctx);
    const next = current.effective === 'AB' ? 'C' : 'AB';
    setRoleStyle(name, next, ctx);
    // 全卡快切也更新当前时间线已有的独立选择，其他聊天的局部选择保持有效。
    if (ctx.scope !== 'chat' && current.scope === 'chat') setRoleStyle(name, next, { ...ctx, scope: 'chat' });
    return next;
  }

  function clearAllRoleStyleOverrides() {
    if (!hydrated) clearedBeforeLoad = true;
    styleOverrideMap.clear();
    const saved = persist(store => {
      const request = store.openCursor();
      request.onsuccess = () => {
        const cursor = request.result;
        if (!cursor) return;
        if (String(cursor.key).startsWith('style:')) cursor.delete();
        cursor.continue();
      };
    });
    emitChanged({ clearedRoleStyles: true });
    return saved;
  }

  async function followDefault(name, ctx = {}, clearImage = false) {
    const target = identity(name, ctx);
    const work = ['chat', 'global'].map(scope => setRoleStyle(name, '', { ...ctx, scope }));
    if (clearImage) work.push(deleteCustomRecords([scopedKey(target, 'chat'), scopedKey(target, 'global')]));
    await Promise.all(work);
  }

  function lookupCustomSrc(roleId, rawName, chatId, isPlayer) {
    const keysToTry = [];
    if (isPlayer) {
      keysToTry.push('chat:' + chatId + ':PLAYER', 'global:PLAYER');
    }
    if (roleId) {
      keysToTry.push('chat:' + chatId + ':' + roleId, 'global:' + roleId);
    }
    if (rawName && !isPlayer) {
      keysToTry.push('chat:' + chatId + ':NAME:' + rawName, 'global:NAME:' + rawName);
    }
    for (const k of keysToTry) {
      const hit = customMap.get(k);
      if (hit && hit.src) return hit;
    }
    return null;
  }

  // ============== 核心公开 API ==============
  function pick(nameOrRoleId, ctx = {}) {
    const target = identity(nameOrRoleId, ctx);
    const { eraCode, chatId, roleId, name: canonicalName } = target;
    const raw = String(nameOrRoleId || '').trim();
    const directShotIdx = shotKeyToIdx.has(raw) ? shotKeyToIdx.get(raw) : -1;
    const info = roleStyle(target);
    const style = validStyle(ctx.forceStyle) ? ctx.forceStyle : info.effective;
    const styleOverride = info.override;
    const seal = makeSealSvgDataUrl(canonicalName, roleId || (ROLE_META[roleId]?.rc || ''));

    // 1. 优先检查本地自定义替换图（IndexedDB / /user/images/）
    const customHit = lookupCustomSrc(roleId, canonicalName, chatId, target.targetId === 'PLAYER');
    if (customHit) {
      return {
        name: canonicalName,
        roleId: roleId || null,
        key: customHit.storageKey,
        variant: '自定义头像',
        style, styleOverride, src: customHit.src, portraitSrc: customHit.portraitSrc || customHit.src, crop: null, viewBox: '',
        isCustom: true,
        sealChar: seal.sealChar,
        sealBg: seal.sealBg,
      };
    }

    // 2. 命中内置 396 张差异化原著头像（按需懒解码）
    const shotIdx = directShotIdx >= 0 ? directShotIdx : (roleId ? pickBestShotIdx(roleId, eraCode, ctx) : -1);
    if (shotIdx >= 0) {
      const [sKey, sRole, sName, , , sVar] = SHOT_META[shotIdx];
      return {
        name: sName,
        roleId: sRole,
        key: sKey,
        variant: sVar,
        style, styleOverride, ...shotPictures(shotIdx, style),
        isCustom: false,
        sealChar: seal.sealChar,
        sealBg: seal.sealBg,
      };
    }

    // 3. 未收录路人回退种族苦海古篆印 SVG
    return {
      name: canonicalName,
      roleId: null,
      key: 'seal:' + canonicalName,
      variant: '古篆道印',
      style, styleOverride, src: seal.src, portraitSrc: seal.src, crop: null, viewBox: '',
      isCustom: false,
      sealChar: seal.sealChar,
      sealBg: seal.sealBg,
    };
  }

  function variants(nameOrRoleId, eraCode = '', style) {
    const ec = eraCode ? (ERA_ID_TO_CODE[eraCode] || eraCode) : '';
    const roleId = resolveRoleId(nameOrRoleId, ec);
    if (!roleId) return [];
    if (!validStyle(style)) style = getRoleStyle(roleId, { eraCode: ec }).effective;
    const idxs = roleToShotIdxs.get(roleId) || [];
    return idxs.map((i) => {
      const [k, , , e, , v] = SHOT_META[i];
      return { key: k, variant: v, eraCode: e, style, ...shotPictures(i, style) };
    });
  }

  function canon(name, eraCode = '') {
    const ec = eraCode ? (ERA_ID_TO_CODE[eraCode] || eraCode) : '';
    const roleId = resolveRoleId(name, ec);
    return roleId && ROLE_META[roleId] ? ROLE_META[roleId].n : null;
  }

  async function exportPack() {
    await initialCustomReady;
    await storageQueue;
    const items = [...customMap.values(), ...styleOverrideMap.values()];
    items.push(prefRecord || { storageKey: prefKey, kind: 'pref', style: defaultStyle, updatedAt: Date.now() });
    return JSON.stringify({
      schema: 'zt_custom_avatars_pack_v1',
      exportedAt: new Date().toISOString(),
      count: items.length,
      items,
    }, null, 2);
  }

  function localPicture(src) {
    if (typeof src !== 'string') return false;
    if (/^data:image\/(?:webp|png|jpeg|gif);base64,[A-Za-z0-9+/]+=*$/i.test(src)) return true;
    if (!src.startsWith('/user/images/') || /[\\?#]/.test(src)) return false;
    try {
      const parts = decodeURIComponent(src).slice('/user/images/'.length).split('/');
      return parts.every(p => p && p !== '..' && p !== '.' && !p.includes('\\'));
    } catch (_) { return false; }
  }

  function normalizeRecord(item) {
    if (!item || typeof item.storageKey !== 'string') return null;
    const { storageKey, style } = item;
    const updatedAt = Number(item.updatedAt) || Date.now();
    if (storageKey === prefKey && item.kind === 'pref' && validStyle(style)) return { storageKey, kind: 'pref', style, updatedAt };
    const isStyle = item.kind === 'style';
    const scoped = isStyle && storageKey.startsWith('style:') ? storageKey.slice(6) : storageKey;
    const scope = scoped.startsWith('chat:') ? 'chat' : 'global';
    if (!(scope === 'chat' ? /^chat:.+:.+/ : /^global:.+/).test(scoped)) return null;
    const targetId = item.targetId || scoped.match(/(PLAYER|CHAR-[\w-]+|NAME:.+)$/)?.[1];
    if (typeof targetId !== 'string' || !scoped.endsWith(':' + targetId)) return null;
    if (isStyle) return scoped !== storageKey && validStyle(style) ? { storageKey, kind: 'style', scope, targetId, style, updatedAt } : null;
    if ((item.kind && item.kind !== 'image') || !localPicture(item.src) || (item.portraitSrc && !localPicture(item.portraitSrc))) return null;
    return { storageKey, scope, targetId, src: item.src, ...(item.portraitSrc ? { portraitSrc: item.portraitSrc } : {}), updatedAt };
  }

  async function importPack(jsonText) {
    const parsed = typeof jsonText === 'string' ? JSON.parse(jsonText) : jsonText;
    if (!parsed || !Array.isArray(parsed.items)) {
      throw new Error('无效的遮天头像备份包格式');
    }
    await initialCustomReady;
    const records = parsed.items.map(normalizeRecord).filter(Boolean);
    if (!records.length) return 0;
    const saved = persist(store => records.forEach(rec => store.put(rec)));
    records.filter(rec => rec.kind).forEach(cacheRecord);
    await saved;
    records.filter(rec => !rec.kind).forEach(cacheRecord);
    emitChanged({ imported: records.length });
    emitReady({ imported: records.length });
    return records.length;
  }

  // ============== 统一青铜榫卯头像裁剪与替换弹窗 ==============
  const MODAL_STYLE_ID = 'zt-avatar-modal-style';
  const MODAL_ID = 'zt-avatar-crop-modal';
  let activeModalCleanup = null;

  function ensureModalStyle() {
    if (D.getElementById(MODAL_STYLE_ID)) return;
    const st = D.createElement('style');
    st.id = MODAL_STYLE_ID;
    st.textContent = `
      #${MODAL_ID} {
        position: fixed; inset: 0; z-index: 2147483600;
        background: rgba(5, 8, 10, 0.82);
        display: flex; align-items: center; justify-content: center;
        padding: 16px; box-sizing: border-box;
        font-family: "Noto Serif SC", "Source Han Serif SC", "Songti SC", serif;
      }
      #${MODAL_ID} .zt-avm-box {
        width: min(620px, 96vw); max-width: 100%; max-height: 90vh; max-height: 90dvh; overflow-y: auto;
        background: #080C0E; color: #E6E0D4;
        border: 1.5px solid #C89B40;
        box-shadow: 0 18px 48px rgba(0,0,0,0.75), inset 0 0 0 3px rgba(200,155,64,0.16);
        padding: 18px; box-sizing: border-box;
      }
      #${MODAL_ID} .zt-avm-head {
        display: flex; justify-content: space-between; align-items: center;
        border-bottom: 1px solid rgba(59,122,108,0.45); padding-bottom: 10px; margin-bottom: 14px;
      }
      #${MODAL_ID} .zt-avm-title { min-width: 0; overflow-wrap: anywhere; font-size: 16px; font-weight: 700; color: #D4A24C; letter-spacing: 1px; }
      #${MODAL_ID} .zt-avm-close {
        background: transparent; border: 1px solid rgba(230,224,212,0.3); color: #E6E0D4;
        padding: 3px 10px; cursor: pointer; font-size: 13px;
      }
      #${MODAL_ID} .zt-avm-stage {
        display: flex; gap: 12px; flex-wrap: wrap; align-items: center; justify-content: center; margin: 12px 0;
      }
      #${MODAL_ID} canvas.zt-avm-canvas {
        width: 192px; height: 192px; box-sizing: border-box; border: 1.5px solid #C89B40; background: #080C0E;
        cursor: grab; touch-action: none; flex-shrink: 0;
      }
      #${MODAL_ID} .zt-avm-portrait { width: 138px; height: 184px; object-fit: cover; background: #080C0E; border: 1.5px solid #C89B40; box-sizing: border-box; }
      #${MODAL_ID} .zt-avm-controls { flex: 1 1 176px; min-width: 0; max-width: 100%; display: flex; flex-direction: column; gap: 8px; font-size: 13px; }
      #${MODAL_ID} .zt-avm-controls input { min-width: 0; }
      #${MODAL_ID} .zt-avm-styles { border: 0; margin: 0; padding: 0; min-width: 0; }
      #${MODAL_ID} .zt-avm-btn[aria-pressed="true"] { color: #F2D799; border-color: #C89B40; background: #292216; }
      @media (max-width: 500px) {
        #${MODAL_ID} { padding: 6px; }
        #${MODAL_ID} .zt-avm-box { padding: 10px; }
        #${MODAL_ID} .zt-avm-stage { gap: 6px; }
        #${MODAL_ID} .zt-avm-controls { flex-basis: 100%; }
      }
      #${MODAL_ID} .zt-avm-row { display: flex; gap: 8px; align-items: center; flex-wrap: wrap; }
      #${MODAL_ID} input[type="text"], #${MODAL_ID} select {
        background: #080C0E; border: 1px solid rgba(59,122,108,0.65); color: #E6E0D4;
        padding: 6px 8px; font-size: 12.5px; width: 100%; box-sizing: border-box;
      }
      #${MODAL_ID} .zt-avm-btn {
        background: #142226; border: 1px solid #3B7A6C; color: #E6E0D4;
        padding: 6px 11px; font-size: 12.5px; cursor: pointer;
      }
      #${MODAL_ID} .zt-avm-btn.primary { background: #264B43; border-color: #C89B40; color: #FFF8E8; font-weight: 600; }
      #${MODAL_ID} .zt-avm-btn.danger { background: #2B1515; border-color: #9E2B25; color: #F5D0CE; }
      #${MODAL_ID} .zt-avm-vars { display: flex; gap: 6px; flex-wrap: wrap; margin-top: 6px; }
      #${MODAL_ID} .zt-avm-var-chip {
        display: inline-flex; align-items: center; gap: 5px; padding: 3px 7px;
        border: 1px solid rgba(200,155,64,0.45); background: #10181C; color: #E6E0D4; font-size: 12px; cursor: pointer;
      }
      #${MODAL_ID} .zt-avm-hint { font-size: 11.5px; color: #9BA8A5; line-height: 1.45; margin-top: 8px; }
    `;
    D.head.appendChild(st);
  }

  function openCropModal(opts = {}) {
    ensureModalStyle();
    if (activeModalCleanup) activeModalCleanup();
    const prev = D.getElementById(MODAL_ID);
    if (prev) prev.remove();

    const chatId = getActiveChatId(opts);
    const eraCode = normEraCode(opts);
    const isPlayer = !!opts.isPlayer;
    const rawName = String(opts.name || (isPlayer ? '主角道身' : '叶凡')).trim();
    const target = identity(rawName, opts);
    const { roleId, targetId } = target;
    const pickCtx = { ...opts, eraCode, chatId, isPlayer };
    const currentPick = () => pick(roleId || rawName, pickCtx);

    const overlay = D.createElement('div');
    overlay.id = MODAL_ID;
    let modalClosed = false;
    const onCaptureKeydown = (e) => {
      if (!overlay.isConnected) { closeModal(); return; }
      if (e.key === 'Escape') {
        e.preventDefault?.();
        e.stopPropagation?.();
        e.stopImmediatePropagation?.();
        closeModal();
      }
    };
    function closeModal() {
      if (modalClosed) return;
      modalClosed = true;
      D.removeEventListener?.('keydown', onCaptureKeydown, true);
      W.removeEventListener('zt-avatars-changed', reloadGalleryPreview);
      if (activeModalCleanup === closeModal) activeModalCleanup = null;
      overlay.remove();
    }
    activeModalCleanup = closeModal;

    const box = D.createElement('div');
    box.className = 'zt-avm-box';
    box.setAttribute('role', 'dialog');
    box.setAttribute('aria-modal', 'true');
    box.setAttribute('aria-label', '神念留影 · 头像工坊');
    overlay.appendChild(box);

    const head = D.createElement('div');
    head.className = 'zt-avm-head';
    const title = D.createElement('div');
    title.className = 'zt-avm-title';
    title.textContent = '神念留影 · 头像工坊 — ' + rawName;
    const closeBtn = D.createElement('button');
    closeBtn.type = 'button';
    closeBtn.className = 'zt-avm-close';
    closeBtn.textContent = '关闭';
    closeBtn.onclick = closeModal;
    head.append(title, closeBtn);
    box.appendChild(head);

    const styleGroup = D.createElement('fieldset');
    styleGroup.className = 'zt-avm-styles';
    const legend = D.createElement('legend');
    legend.textContent = '角色画风切换';
    const styleRow = D.createElement('div');
    styleRow.className = 'zt-avm-row';
    styleGroup.append(legend, styleRow);
    if (roleId) box.appendChild(styleGroup);

    const stage = D.createElement('div');
    stage.className = 'zt-avm-stage';
    const portrait = D.createElement('img');
    portrait.className = 'zt-avm-portrait';
    portrait.alt = rawName + '半身立绘';
    const canvas = D.createElement('canvas');
    canvas.className = 'zt-avm-canvas';
    canvas.width = 192;
    canvas.height = 192;
    const ctx2d = canvas.getContext('2d');

    const ctrl = D.createElement('div');
    ctrl.className = 'zt-avm-controls';

    // 作用域选择
    const scopeSelect = D.createElement('select');
    const optGlobal = D.createElement('option');
    optGlobal.value = 'global';
    optGlobal.textContent = '生效范围：全卡通用（所有聊天共享）';
    const optChat = D.createElement('option');
    optChat.value = 'chat';
    optChat.textContent = '生效范围：仅当前时间线聊天';
    scopeSelect.append(optGlobal, optChat);
    scopeSelect.setAttribute('aria-label', '生效范围');
    if (opts.scope === 'chat') scopeSelect.value = 'chat';

    // 本地上传与拖拽框选
    const fileInput = D.createElement('input');
    fileInput.type = 'file';
    fileInput.accept = 'image/*';
    fileInput.style.display = 'none';
    const pickFileBtn = D.createElement('button');
    pickFileBtn.type = 'button';
    pickFileBtn.className = 'zt-avm-btn';
    pickFileBtn.textContent = '选择本地图片（支持拖入画框）';
    pickFileBtn.onclick = () => fileInput.click();

    const zoomRow = D.createElement('div');
    zoomRow.className = 'zt-avm-row';
    const zoomLbl = D.createElement('span');
    zoomLbl.textContent = '缩放：';
    const zoomRange = D.createElement('input');
    zoomRange.type = 'range';
    zoomRange.setAttribute('aria-label', '裁框缩放');
    zoomRange.min = '1';
    zoomRange.max = '3.2';
    zoomRange.step = '0.02';
    zoomRange.value = '1';
    zoomRange.style.flex = '1';
    zoomRow.append(zoomLbl, zoomRange);

    const pathInput = D.createElement('input');
    pathInput.type = 'text';
    pathInput.placeholder = '或填入酒馆本地图路径：/user/images/xxx.webp';

    ctrl.append(scopeSelect, pickFileBtn, fileInput, zoomRow, pathInput);
    stage.append(portrait, canvas, ctrl);
    box.appendChild(stage);

    // 内置变体快速切换
    const varWrap = D.createElement('div');
    varWrap.className = 'zt-avm-vars';
    if (roleId) box.appendChild(varWrap);
    let selectedShot = roleId ? pickBestShotIdx(roleId, eraCode, opts) : -1;
    function refreshWorkshop(useBuiltIn) {
      if (!roleId) return;
      const globalRole = styleOverrideMap.get('style:' + scopedKey(target, 'global'));
      const inheritedStyle = scopeSelect.value === 'chat' ? globalRole?.style || defaultStyle : defaultStyle;
      const def = STYLES.find(s => s.id === inheritedStyle);
      const scoped = styleOverrideMap.get('style:' + scopedKey(target, scopeSelect.value))?.style || '';
      styleRow.replaceChildren();
      for (const [id, label] of [['', '跟随全局（当前：' + def.name + '）'], ['AB', '画风一 · 玄石精绘'], ['C', '画风二 · 乌金工笔']]) {
        const button = D.createElement('button');
        button.type = 'button';
        button.className = 'zt-avm-btn';
        button.textContent = label;
        button.setAttribute('aria-pressed', String(id === scoped));
        button.onclick = () => {
          const saved = setRoleStyle(roleId, id, { ...pickCtx, scope: scopeSelect.value });
          refreshWorkshop(true);
          opts.onSaved?.(currentPick());
          saved.catch(err => { statusHint.textContent = '本地画风未保存：' + err.message; });
        };
        styleRow.appendChild(button);
      }
      varWrap.replaceChildren();
      const previewStyle = scoped || inheritedStyle;
      for (const v of variants(roleId, eraCode, previewStyle)) {
        const chip = D.createElement('button');
        chip.type = 'button';
        chip.className = 'zt-avm-var-chip';
        chip.textContent = '内置 · ' + v.variant + '（' + v.eraCode + '）';
        chip.onclick = () => { selectedShot = shotKeyToIdx.get(v.key); loadBuiltIn(previewStyle); };
        varWrap.appendChild(chip);
      }
      if (useBuiltIn) loadBuiltIn(previewStyle);
    }
    let waitingStyle = '';
    function reloadGalleryPreview(event) {
      if (waitingStyle && event.detail?.gallery && !pathInput.value.trim() && !modalClosed) loadBuiltIn(waitingStyle);
    }
    function loadBuiltIn(style) {
      const selected = shotPictures(selectedShot, style);
      pathInput.value = '';
      loadPreviewSrc(selected.portraitSrc, selected.crop);
      waitingStyle = SHOT_SLUGS.length && selected.portraitSrc.startsWith('data:image/svg+xml') ? style : '';
    }
    scopeSelect.onchange = () => refreshWorkshop(true);

    const actionRow = D.createElement('div');
    actionRow.className = 'zt-avm-row';
    actionRow.style.marginTop = '12px';

    const saveBtn = D.createElement('button');
    saveBtn.type = 'button';
    saveBtn.className = 'zt-avm-btn primary';
    saveBtn.textContent = '保存替换头像';

    const resetBtn = D.createElement('button');
    resetBtn.type = 'button';
    resetBtn.className = 'zt-avm-btn danger';
    resetBtn.textContent = '恢复内置默认图';

    const expBtn = D.createElement('button');
    expBtn.type = 'button';
    expBtn.className = 'zt-avm-btn';
    expBtn.textContent = '导出备份包';

    const impInput = D.createElement('input');
    impInput.type = 'file';
    impInput.accept = '.json,application/json';
    impInput.style.display = 'none';
    const impBtn = D.createElement('button');
    impBtn.type = 'button';
    impBtn.className = 'zt-avm-btn';
    impBtn.textContent = '导入备份包';
    impBtn.onclick = () => impInput.click();

    actionRow.append(saveBtn, resetBtn, expBtn, impBtn, impInput);
    box.appendChild(actionRow);

    const statusHint = D.createElement('div');
    statusHint.className = 'zt-avm-hint';
    statusHint.textContent = '拖动方框内的图像调整头像。立绘和头像保存在本机浏览器。';
    box.appendChild(statusHint);

    // 画布拖拽与缩放状态
    let activeImg = null;
    let scale = 1;
    let panX = 0;
    let panY = 0;
    let dragging = false;
    let lastX = 0;
    let lastY = 0;
    let savedPortrait = '';
    let keepSavedPortrait = false;

    function drawCanvas() {
      ctx2d.clearRect(0, 0, 192, 192);
      ctx2d.fillStyle = '#080C0E';
      ctx2d.fillRect(0, 0, 192, 192);
      if (!activeImg) return;
      const iw = activeImg.naturalWidth || activeImg.width || 192;
      const ih = activeImg.naturalHeight || activeImg.height || 192;
      const baseScale = Math.max(192 / iw, 192 / ih) * scale;
      const dw = iw * baseScale;
      const dh = ih * baseScale;
      const maxPanX = Math.max(0, (dw - 192) / 2);
      const maxPanY = Math.max(0, (dh - 192) / 2);
      panX = Math.max(-maxPanX, Math.min(maxPanX, panX));
      panY = Math.max(-maxPanY, Math.min(maxPanY, panY));
      const dx = (192 - dw) / 2 + panX;
      const dy = (192 - dh) / 2 + panY;
      ctx2d.drawImage(activeImg, dx, dy, dw, dh);
    }

    let imageRequest = 0;
    function loadPreviewSrc(src, crop = null, portraitSrc = src, preservePortrait = false) {
      const request = ++imageRequest;
      waitingStyle = '';
      activeImg = null;
      savedPortrait = portraitSrc;
      keepSavedPortrait = preservePortrait;
      if (!(SHOT_SLUGS.length && bindWorkshopArt(portrait, portraitSrc))) {
        portrait.removeAttribute?.('data-zt-ui-art');
        portrait.removeAttribute?.('data-zt-avatar-ui');
        portrait.src = portraitSrc;
      }
      saveBtn.disabled = true;
      drawCanvas();
      const img = new W.Image();
      if (new URL(src, D.baseURI).protocol !== 'file:') img.crossOrigin = 'anonymous';
      img.onload = () => {
        if (request !== imageRequest || !overlay.isConnected) return;
        activeImg = img;
        canvas.width = 192;
        const iw = img.naturalWidth, ih = img.naturalHeight;
        const base = Math.max(192 / iw, 192 / ih);
        scale = crop ? 192 / (iw * crop[2] * base) : 1;
        panX = crop ? (0.5 - crop[0] - crop[2] / 2) * iw * base * scale : 0;
        panY = crop ? (0.5 - crop[1] - crop[3] / 2) * ih * base * scale : 0;
        zoomRange.max = String(Math.max(3.2, scale * 1.5));
        zoomRange.value = String(scale);
        saveBtn.disabled = false;
        drawCanvas();
      };
      img.onerror = () => {
        if (request !== imageRequest) return;
        statusHint.textContent = '未能读取这张图片，可以重新选择本地图片。';
        saveBtn.disabled = !pathInput.value.trim();
      };
      if (!(SHOT_SLUGS.length && bindWorkshopArt(img, src))) img.src = src;
    }

    pathInput.oninput = () => { saveBtn.disabled = !activeImg && !pathInput.value.trim(); };

    function handleFile(file) {
      if (!file || !file.type.startsWith('image/')) return;
      waitingStyle = '';
      const request = ++imageRequest;
      saveBtn.disabled = true;
      const reader = new FileReader();
      reader.onerror = () => {
        if (request !== imageRequest) return;
        statusHint.textContent = '图片读取失败，请重新选择。';
        saveBtn.disabled = !activeImg;
      };
      reader.onload = () => {
        if (request !== imageRequest || !overlay.isConnected) return;
        pathInput.value = '';
        loadPreviewSrc(String(reader.result));
      };
      reader.readAsDataURL(file);
    }

    fileInput.onchange = () => handleFile(fileInput.files?.[0]);
    canvas.ondragover = (e) => { e.preventDefault(); };
    canvas.ondrop = (e) => {
      e.preventDefault();
      handleFile(e.dataTransfer?.files?.[0]);
    };

    zoomRange.oninput = () => {
      scale = Number(zoomRange.value) || 1;
      drawCanvas();
    };

    canvas.onpointerdown = (e) => {
      dragging = true;
      lastX = e.clientX;
      lastY = e.clientY;
      canvas.setPointerCapture?.(e.pointerId);
    };
    canvas.onpointermove = (e) => {
      if (!dragging) return;
      panX += e.clientX - lastX;
      panY += e.clientY - lastY;
      lastX = e.clientX;
      lastY = e.clientY;
      drawCanvas();
    };
    canvas.onpointerup = () => { dragging = false; };
    canvas.onpointercancel = canvas.onlostpointercapture = canvas.onpointerup;

    saveBtn.onclick = async () => {
      const scope = scopeSelect.value === 'chat' ? 'chat' : 'global';
      const storageKey = (scope === 'chat' ? ('chat:' + chatId + ':') : 'global:') + targetId;
      const trimmedPath = pathInput.value.trim();
      let finalSrc = '';
      let portraitSrc = '';
      if (trimmedPath) {
        if (!trimmedPath.startsWith('/user/images/') || !localPicture(trimmedPath)) {
          statusHint.textContent = '路径必须以 /user/images/ 开头，或直接选择本地图片裁剪。';
          return;
        }
        portraitSrc = finalSrc = trimmedPath;
      } else if (activeImg) {
        try {
          finalSrc = canvas.toDataURL('image/webp', 0.78);
          if ((keepSavedPortrait || activeImg.src !== portrait.src) && localPicture(savedPortrait)) {
            portraitSrc = savedPortrait;
          } else {
            const half = D.createElement('canvas');
            half.width = 384; half.height = 512;
            const iw = activeImg.naturalWidth, ih = activeImg.naturalHeight;
            const fit = Math.max(384 / iw, 512 / ih);
            half.getContext('2d').drawImage(activeImg, (384 - iw * fit) / 2, (512 - ih * fit) / 2, iw * fit, ih * fit);
            portraitSrc = half.toDataURL('image/webp', 0.84);
          }
        }
        catch (_) {
          statusHint.textContent = '浏览器限制了这张图的裁切。请点「选择本地图片」载入原图。';
          return;
        }
      }
      if (!finalSrc) return;
      try {
        await saveCustomRecord(storageKey, { storageKey, targetId, scope, src: finalSrc, portraitSrc, updatedAt: Date.now() });
      } catch (err) {
        statusHint.textContent = '头像未保存：' + err.message;
        return;
      }
      if (typeof opts.onSaved === 'function') {
        try { opts.onSaved(currentPick()); } catch (_) {}
      }
      closeModal();
    };

    resetBtn.onclick = async () => {
      try { await deleteCustomRecords(['chat:' + chatId + ':' + targetId, 'global:' + targetId]); }
      catch (err) { statusHint.textContent = '恢复失败：' + err.message; return; }
      if (typeof opts.onSaved === 'function') {
        try { opts.onSaved(currentPick()); } catch (_) {}
      }
      closeModal();
    };

    expBtn.onclick = async () => {
      const json = await exportPack();
      const blob = new Blob([json], { type: 'application/json;charset=utf-8' });
      const a = D.createElement('a');
      a.href = W.URL.createObjectURL(blob);
      a.download = 'zhetian-custom-avatars.json';
      a.click();
      setTimeout(() => W.URL.revokeObjectURL(a.href), 2000);
    };

    impInput.onchange = async () => {
      const f = impInput.files?.[0];
      if (!f) return;
      try {
        const txt = await f.text();
        const cnt = await importPack(txt);
        statusHint.textContent = '已成功导入 ' + cnt + ' 条自定义头像记录！';
      } catch (err) {
        statusHint.textContent = '导入失败：' + (err?.message || err);
      }
    };

    overlay.onclick = (e) => {
      if (e.target === overlay) closeModal();
    };
    (D.documentElement || D.body).appendChild(overlay);
    D.addEventListener?.('keydown', onCaptureKeydown, true);
    closeBtn.focus();
    refreshWorkshop(false);
    const current = currentPick();
    if (SHOT_SLUGS.length) W.addEventListener('zt-avatars-changed', reloadGalleryPreview);
    if (current.isCustom) {
      const baseSrc = current.portraitSrc || current.src;
      loadPreviewSrc(baseSrc, null, baseSrc, true);
    }
    else if (opts.initialPortraitSrc && opts.initialPortraitSrc !== current.portraitSrc && opts.initialPortraitSrc !== current.src) {
      loadPreviewSrc(opts.initialPortraitSrc, opts.initialCrop || null);
    }
    else if (SHOT_SLUGS.length && selectedShot >= 0) loadBuiltIn(current.style);
    else loadPreviewSrc(current.portraitSrc, current.crop);
  }

  function emit(type, extra = {}) {
    if (destroyed) return;
    try {
      W.dispatchEvent(new W.CustomEvent(type, {
        detail: { builtInCount: SHOT_META.length, customCount: customMap.size, ...extra },
      }));
    } catch (_) {}
  }
  const emitChanged = extra => emit('zt-avatars-changed', extra);
  const emitReady = extra => emit('zt-avatars-ready', extra);

  const api = {
    version: 'best-0.92',
    builtInCount: SHOT_META.length,
    builtInImageCount: SHOT_META.length * 2,
    styles: STYLES, getDefaultStyle: () => defaultStyle, setDefaultStyle,
    getRoleStyle, setRoleStyle, toggleRoleStyle, clearAllRoleStyleOverrides, followDefault, applyImg,
    pick,
    variants,
    canon,
    openCropModal,
    exportPack,
    importPack,
    listRoles: () => Object.entries(ROLE_META).map(([id, m]) => ({ roleId: id, name: m.n, race: m.rc, camp: m.cp })),
  };

  W.ZTAvatars = api;
  if (SHOT_SLUGS.length) {
    W.addEventListener('zt-local-art-ready', refreshArt);
    W.addEventListener('zt-local-art-changed', refreshArt);
  }

  // 注册酒馆助手脚本按钮（若在 Tavern Helper 沙盒中）
  try {
    if (typeof eventOn === 'function' && typeof getButtonEvent === 'function') {
      eventOn(getButtonEvent('头像工坊'), () => openCropModal({ name: '叶凡' }));
    }
  } catch (_) {}

  function destroy() {
    if (destroyed) return;
    destroyed = true;
    if (galleryTimer != null) W.clearTimeout(galleryTimer);
    W.removeEventListener('zt-local-art-ready', refreshArt);
    W.removeEventListener('zt-local-art-changed', refreshArt);
    window.removeEventListener('pagehide', destroy);
    if (activeModalCleanup) activeModalCleanup();
    const m = D.getElementById(MODAL_ID);
    if (m) m.remove();
    const st = D.getElementById(MODAL_STYLE_ID);
    if (st) st.remove();
    for (const u of createdBlobUrls) {
      try { W.URL.revokeObjectURL(u); } catch (_) {}
    }
    createdBlobUrls.length = 0;
    decodedUrlCache.clear();
    croppedUrlCache.clear();
    cropping.clear();
    if (W.ZTAvatars === api) delete W.ZTAvatars;
    if (W.__ZT_AVATARS_DESTROY__ === destroy) delete W.__ZT_AVATARS_DESTROY__;
  }

  W.__ZT_AVATARS_DESTROY__ = destroy;
  window.addEventListener('pagehide', destroy, { once: true });

  const initialCustomReady = loadAllCustomFromIdb();
  initialCustomReady.finally(() => { if (!destroyed) emitReady(); });
})();
