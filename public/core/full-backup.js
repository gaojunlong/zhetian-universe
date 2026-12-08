/**
 * 整机一键迁移（全量环境导出 / 导入，v2）
 * 完整覆盖：
 * 1. localStorage（API 配置、主题、阅读/渲染设置、当前预设名、各插件 localStorage 配置）
 * 2. kvStore / douluo_universe_kv_v1（聊天存档及分片、自定义世界书、拓展树、工坊脚本、正则、导入角色卡）
 * 3. 应用内置 IndexedDB：
 *    - dl_app_presets_db_v1（所有导入的酒馆 OpenAI 预设）
 *    - dl_st_extensions_v1（所有已安装的第三方 SillyTavern 拓展及其完整文件树）
 *    - dl_local_images_v1（本地上传的图片、隐写图及 /user/files 资源）
 *    - dl_chat_cold_vars_v1（千层存档 MVU 历史楼层冷归档变量表）
 * 4. 第三方插件自建 IndexedDB（通过 indexedDB.databases() 自动发现，如 chatu8_config_images、chatu8_gallery、yuzuki 等）
 *    并支持 Uint8Array / ArrayBuffer / Blob / Date / Map / Set 的无损序列化与反序列化。
 */

import { stripWorkshopDataFromBackup } from './workshop-tracker.js?v=1.0.0';

export const FULL_BACKUP_FORMAT_V1 = 'gugu-full-backup-v1';
export const FULL_BACKUP_FORMAT = 'gugu-full-backup-v2';

const SKIP_KEY_PREFIXES = ['dl_log_bucket_'];
const SKIP_EXACT_KEYS = new Set(['dl_log_bucket_index', 'dl_ota_last_check_ts']);

// kvStore 已经单独通过 kv 字段导出，避免重复导出 douluo_universe_kv_v1
const KV_IDB_NAME = 'douluo_universe_kv_v1';

// 应用自身核心 IndexedDB（始终导出）
export const CORE_APP_IDB_NAMES = [
  'dl_app_presets_db_v1',
  'dl_st_extensions_v1',
  'dl_local_images_v1',
  'dl_chat_cold_vars_v1',
];

// 已知第三方插件与内置角色卡自建 IndexedDB 兜底列表（仅在不支持 indexedDB.databases() 的旧内核中安全探测）
export const KNOWN_PLUGIN_IDB_NAMES = [
  'chatu8_config_images',
  'chatu8_gallery',
  'bbs_vec_local',
  'zt_custom_avatars_v1',
  'zt_dao_archives_v1',
  'zt_local_art_packages_v1',
];

// 大体积插件图库缓存库名匹配（用户可在卡顿/低内存时选择跳过）
const LARGE_MEDIA_DB_RE = /(?:gallery|image_cache|img_cache|media_cache)/i;

function shouldSkipKey(k) {
  if (!k || SKIP_EXACT_KEYS.has(k)) return true;
  return SKIP_KEY_PREFIXES.some((p) => k.startsWith(p));
}

export function isLargeMediaDbName(name) {
  const s = String(name || '');
  if (!s || CORE_APP_IDB_NAMES.includes(s)) return false;
  return LARGE_MEDIA_DB_RE.test(s);
}

// ---------- 二进制与特殊对象无损序列化 ----------

function bytesToBase64(bytes) {
  const u8 = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
  if (typeof Buffer !== 'undefined' && typeof Buffer.from === 'function') {
    return Buffer.from(u8.buffer, u8.byteOffset, u8.byteLength).toString('base64');
  }
  const CHUNK = 0x8000;
  const parts = [];
  for (let i = 0; i < u8.length; i += CHUNK) {
    const sub = u8.subarray(i, i + CHUNK);
    parts.push(String.fromCharCode.apply(null, sub));
  }
  return btoa(parts.join(''));
}

function base64ToBytes(b64) {
  if (typeof Buffer !== 'undefined' && typeof Buffer.from === 'function') {
    const buf = Buffer.from(String(b64 || ''), 'base64');
    return new Uint8Array(buf.buffer, buf.byteOffset, buf.byteLength);
  }
  const bin = atob(String(b64 || ''));
  const u8 = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) u8[i] = bin.charCodeAt(i);
  return u8;
}

export async function encodeIdbValue(val) {
  if (val === null || val === undefined) return val;
  const t = typeof val;
  if (t === 'string' || t === 'number' || t === 'boolean') return val;

  if (val instanceof Date) {
    return { __dlType: 'date', iso: val.toISOString() };
  }
  if (typeof Blob !== 'undefined' && val instanceof Blob) {
    const ab = await val.arrayBuffer();
    const out = {
      __dlType: 'blob',
      mime: val.type || 'application/octet-stream',
      b64: bytesToBase64(new Uint8Array(ab)),
    };
    if (typeof File !== 'undefined' && val instanceof File && val.name) {
      out.name = val.name;
      out.lastModified = val.lastModified;
    }
    return out;
  }
  if (val instanceof ArrayBuffer) {
    return { __dlType: 'ab', b64: bytesToBase64(new Uint8Array(val)) };
  }
  if (ArrayBuffer.isView(val)) {
    const u8 = new Uint8Array(val.buffer, val.byteOffset, val.byteLength);
    return { __dlType: 'u8', ctor: val.constructor?.name || 'Uint8Array', b64: bytesToBase64(u8) };
  }
  if (val instanceof Map) {
    const entries = [];
    for (const [k, v] of val.entries()) {
      entries.push([await encodeIdbValue(k), await encodeIdbValue(v)]);
    }
    return { __dlType: 'map', entries };
  }
  if (val instanceof Set) {
    const items = [];
    for (const item of val.values()) {
      items.push(await encodeIdbValue(item));
    }
    return { __dlType: 'set', items };
  }
  if (Array.isArray(val)) {
    const arr = new Array(val.length);
    for (let i = 0; i < val.length; i++) {
      arr[i] = await encodeIdbValue(val[i]);
    }
    return arr;
  }
  if (t === 'object') {
    const out = {};
    for (const [k, v] of Object.entries(val)) {
      if (v === undefined) continue;
      out[k] = await encodeIdbValue(v);
    }
    return out;
  }
  return undefined;
}

export function decodeIdbValue(val) {
  if (val === null || val === undefined) return val;
  if (typeof val !== 'object') return val;

  if (Array.isArray(val)) {
    return val.map((item) => decodeIdbValue(item));
  }

  const tag = val.__dlType;
  if (tag === 'date') {
    return new Date(val.iso);
  }
  if (tag === 'ab') {
    const u8 = base64ToBytes(val.b64);
    return u8.buffer.slice(u8.byteOffset, u8.byteOffset + u8.byteLength);
  }
  if (tag === 'u8') {
    return base64ToBytes(val.b64);
  }
  if (tag === 'blob') {
    const u8 = base64ToBytes(val.b64);
    if (typeof File !== 'undefined' && val.name) {
      try {
        return new File([u8], val.name, {
          type: val.mime || 'application/octet-stream',
          lastModified: val.lastModified || Date.now(),
        });
      } catch (_) {}
    }
    if (typeof Blob !== 'undefined') {
      return new Blob([u8], { type: val.mime || 'application/octet-stream' });
    }
    return u8;
  }
  if (tag === 'map') {
    const m = new Map();
    for (const pair of val.entries || []) {
      m.set(decodeIdbValue(pair[0]), decodeIdbValue(pair[1]));
    }
    return m;
  }
  if (tag === 'set') {
    const s = new Set();
    for (const item of val.items || []) {
      s.add(decodeIdbValue(item));
    }
    return s;
  }

  const out = {};
  for (const [k, v] of Object.entries(val)) {
    out[k] = decodeIdbValue(v);
  }
  return out;
}

// ---------- IndexedDB 通用读取与恢复 ----------

function openIdbRaw(idbFactory, name, version, onUpgrade) {
  return new Promise((resolve, reject) => {
    try {
      const req = version !== undefined ? idbFactory.open(name, version) : idbFactory.open(name);
      if (typeof onUpgrade === 'function') {
        req.onupgradeneeded = (ev) => onUpgrade(req.result, req.transaction, ev);
      }
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error || new Error(`无法打开数据库 ${name}`));
      req.onblocked = () => reject(new Error(`数据库 ${name} 被其他连接占用`));
    } catch (err) {
      reject(err);
    }
  });
}

async function readStoreRecords(db, storeName) {
  return new Promise((resolve, reject) => {
    try {
      const tx = db.transaction(storeName, 'readonly');
      const store = tx.objectStore(storeName);
      const meta = {
        keyPath: store.keyPath ?? null,
        autoIncrement: Boolean(store.autoIncrement),
        indexes: [],
      };
      const idxNames = store.indexNames ? Array.from(store.indexNames) : [];
      for (const idxName of idxNames) {
        try {
          const idx = store.index(idxName);
          meta.indexes.push({
            name: idx.name,
            keyPath: idx.keyPath,
            unique: Boolean(idx.unique),
            multiEntry: Boolean(idx.multiEntry),
          });
        } catch (_) {}
      }

      const rawRecords = [];
      const curReq = store.openCursor();
      curReq.onsuccess = (ev) => {
        const cursor = ev.target.result;
        if (cursor) {
          rawRecords.push({ key: cursor.key, value: cursor.value });
          cursor.continue();
        } else {
          resolve({ meta, rawRecords });
        }
      };
      curReq.onerror = () => reject(curReq.error || new Error(`读取 ${storeName} 失败`));
    } catch (err) {
      reject(err);
    }
  });
}

async function dumpSingleIdb(idbFactory, dbName) {
  let db = null;
  try {
    db = await openIdbRaw(idbFactory, dbName);
    const storeNames = db.objectStoreNames ? Array.from(db.objectStoreNames) : [];
    if (!storeNames.length) {
      return null;
    }
    const stores = {};
    let totalRecords = 0;
    for (const sName of storeNames) {
      const { meta, rawRecords } = await readStoreRecords(db, sName);
      const records = [];
      for (const rec of rawRecords) {
        const encodedVal = await encodeIdbValue(rec.value);
        if (meta.keyPath !== null) {
          records.push({ v: encodedVal });
        } else {
          records.push({ k: await encodeIdbValue(rec.key), v: encodedVal });
        }
      }
      stores[sName] = {
        keyPath: meta.keyPath,
        autoIncrement: meta.autoIncrement,
        indexes: meta.indexes,
        records,
      };
      totalRecords += records.length;
    }
    return {
      version: db.version || 1,
      recordCount: totalRecords,
      stores,
    };
  } finally {
    try { db?.close?.(); } catch (_) {}
  }
}

function probeIdbExists(idbFactory, name) {
  return new Promise((resolve) => {
    let settled = false;
    let abortedNew = false;
    const finish = (exists) => {
      if (settled) return;
      settled = true;
      resolve(exists);
    };
    try {
      const req = idbFactory.open(name);
      req.onupgradeneeded = (e) => {
        if (e?.oldVersion === 0) {
          abortedNew = true;
          try {
            (e.target?.transaction || req.transaction)?.abort?.();
          } catch (_) {}
          finish(false);
        }
      };
      req.onsuccess = () => {
        try { req.result?.close?.(); } catch (_) {}
        finish(!abortedNew);
      };
      req.onerror = () => finish(false);
      req.onblocked = () => finish(false);
    } catch (_) {
      finish(false);
    }
  });
}

async function listTargetIdbNames(idbFactory, { includePluginDbs = true, includeLargeMediaDbs = true } = {}) {
  const names = new Set(CORE_APP_IDB_NAMES);
  const skipped = [];

  if (includePluginDbs) {
    let discoveredNames = null;
    if (typeof idbFactory?.databases === 'function') {
      try {
        const list = await idbFactory.databases();
        discoveredNames = (list || []).map((info) => info?.name).filter(Boolean);
      } catch (_) {
        // 部分旧内核不支持 indexedDB.databases()，退回安全探测已知插件库
      }
    }

    if (discoveredNames === null && typeof idbFactory?.open === 'function') {
      discoveredNames = [];
      for (const name of KNOWN_PLUGIN_IDB_NAMES) {
        if (await probeIdbExists(idbFactory, name)) {
          discoveredNames.push(name);
        }
      }
    }

    for (const name of discoveredNames || []) {
      if (!name || name === KV_IDB_NAME) continue;
      if (!includeLargeMediaDbs && isLargeMediaDbName(name)) {
        skipped.push(name);
        continue;
      }
      names.add(name);
    }
  }
  return { names: Array.from(names), skipped };
}

function ensureStoresOnUpgrade(db, storesSpec) {
  for (const [sName, spec] of Object.entries(storesSpec || {})) {
    let store;
    if (!db.objectStoreNames.contains(sName)) {
      const opts = {};
      if (spec.keyPath !== null && spec.keyPath !== undefined) opts.keyPath = spec.keyPath;
      if (spec.autoIncrement) opts.autoIncrement = true;
      store = db.createObjectStore(sName, opts);
    } else {
      continue;
    }
    for (const idx of spec.indexes || []) {
      try {
        if (!store.indexNames.contains(idx.name)) {
          store.createIndex(idx.name, idx.keyPath, {
            unique: Boolean(idx.unique),
            multiEntry: Boolean(idx.multiEntry),
          });
        }
      } catch (_) {}
    }
  }
}

async function restoreSingleIdb(idbFactory, dbName, dbDump, { clearExisting = false } = {}) {
  if (!dbDump || !dbDump.stores || typeof dbDump.stores !== 'object') return 0;
  const storeEntries = Object.entries(dbDump.stores);
  if (!storeEntries.length) return 0;

  let db = null;
  try {
    db = await openIdbRaw(idbFactory, dbName);
    const existingStores = new Set(db.objectStoreNames ? Array.from(db.objectStoreNames) : []);
    const missingStores = storeEntries.some(([sName]) => !existingStores.has(sName));
    const currentVer = db.version || 1;
    const targetVer = Math.max(currentVer, Number(dbDump.version) || 1);

    if (missingStores || targetVer > currentVer) {
      const nextVer = missingStores ? Math.max(targetVer, currentVer + 1) : targetVer;
      db.close();
      db = await openIdbRaw(idbFactory, dbName, nextVer, (upgradeDb) => {
        ensureStoresOnUpgrade(upgradeDb, dbDump.stores);
      });
    }

    const BATCH_MAX_RECORDS = 32;
    const BATCH_MAX_CHARS = 4 * 1024 * 1024;
    const estimateRecSize = (rec) => {
      if (!rec || typeof rec !== 'object') return 64;
      const v = rec.v;
      if (typeof v === 'string') return v.length;
      if (v && typeof v === 'object') {
        if (typeof v.b64 === 'string') return v.b64.length;
        if (typeof v.dataUrl === 'string') return v.dataUrl.length;
      }
      return 512;
    };

    let written = 0;
    for (const [sName, spec] of storeEntries) {
      if (!db.objectStoreNames.contains(sName)) continue;
      if (clearExisting) {
        await new Promise((resolve, reject) => {
          try {
            const tx = db.transaction(sName, 'readwrite');
            const store = tx.objectStore(sName);
            if (typeof store.clear === 'function') {
              store.clear();
            }
            tx.oncomplete = () => resolve();
            tx.onerror = () => reject(tx.error || new Error(`清空 ${dbName}.${sName} 失败`));
            tx.onabort = () => reject(tx.error || new Error(`清空事务中止 ${dbName}.${sName}`));
          } catch (err) {
            reject(err);
          }
        });
      }
      const records = Array.isArray(spec.records) ? spec.records : [];
      if (!records.length) continue;

      let idx = 0;
      while (idx < records.length) {
        const batch = [];
        let batchChars = 0;
        while (idx < records.length && batch.length < BATCH_MAX_RECORDS) {
          const item = records[idx++];
          batch.push(item);
          batchChars += estimateRecSize(item);
          if (batchChars >= BATCH_MAX_CHARS) break;
        }
        await new Promise((resolve, reject) => {
          try {
            const tx = db.transaction(sName, 'readwrite');
            const store = tx.objectStore(sName);
            const hasInLineKey = store.keyPath !== null && store.keyPath !== undefined;
            for (const rec of batch) {
              const decodedVal = decodeIdbValue(rec.v);
              if (hasInLineKey) {
                store.put(decodedVal);
              } else {
                const decodedKey = decodeIdbValue(rec.k);
                store.put(decodedVal, decodedKey);
              }
              written += 1;
            }
            tx.oncomplete = () => resolve();
            tx.onerror = () => reject(tx.error || new Error(`写入 ${dbName}.${sName} 失败`));
            tx.onabort = () => reject(tx.error || new Error(`写入事务中止 ${dbName}.${sName}`));
          } catch (err) {
            reject(err);
          }
        });
      }
    }
    return written;
  } finally {
    try { db?.close?.(); } catch (_) {}
  }
}

async function invalidateServiceWorkerExtCache() {
  try {
    const ctrl = typeof navigator !== 'undefined' ? navigator.serviceWorker?.controller : null;
    if (!ctrl) return;
    await new Promise((resolve) => {
      const timer = setTimeout(resolve, 350);
      try {
        const ch = new MessageChannel();
        ch.port1.onmessage = () => {
          clearTimeout(timer);
          resolve();
        };
        ctrl.postMessage({ type: 'dl_ext_cache_invalidate' }, [ch.port2]);
      } catch (_) {
        try { ctrl.postMessage({ type: 'dl_ext_cache_invalidate' }); } catch (__) {}
        clearTimeout(timer);
        resolve();
      }
    });
  } catch (_) {}
}

// ---------- 对外主接口 ----------

export async function buildFullBackupPayload({
  kvStore,
  localStorageRef = (typeof localStorage !== 'undefined' ? localStorage : null),
  indexedDBRef = (typeof indexedDB !== 'undefined' ? indexedDB : null),
  appVersion = '1.0.0',
  includePluginDbs = true,
  includeLargeMediaDbs = true,
  onProgress = null,
} = {}) {
  const kv = {};
  if (typeof kvStore?.exportAllEntriesAsync === 'function') {
    onProgress?.('正在读取全部存档与分片数据 (kvStore)…');
    const allKv = await kvStore.exportAllEntriesAsync();
    for (const [k, v] of allKv.entries()) {
      if (shouldSkipKey(k)) continue;
      kv[k] = v;
    }
  } else if (kvStore?.cache instanceof Map) {
    for (const [k, v] of kvStore.cache.entries()) {
      if (shouldSkipKey(k)) continue;
      kv[k] = v;
    }
  }

  const ls = {};
  if (localStorageRef && typeof localStorageRef.length === 'number') {
    for (let i = 0; i < localStorageRef.length; i++) {
      const k = localStorageRef.key(i);
      if (!k || shouldSkipKey(k)) continue;
      const val = localStorageRef.getItem(k);
      if (val !== null) ls[k] = val;
    }
  }

  const idb = {};
  const skippedDbs = [];
  const failedDbs = [];

  if (indexedDBRef && typeof indexedDBRef.open === 'function') {
    const { names, skipped } = await listTargetIdbNames(indexedDBRef, {
      includePluginDbs,
      includeLargeMediaDbs,
    });
    skippedDbs.push(...skipped);

    for (let i = 0; i < names.length; i++) {
      const dbName = names[i];
      onProgress?.(`正在读取数据库 (${i + 1}/${names.length})：${dbName}`);
      try {
        const dump = await dumpSingleIdb(indexedDBRef, dbName);
        if (dump && dump.recordCount > 0) {
          idb[dbName] = dump;
        }
      } catch (err) {
        failedDbs.push({ name: dbName, error: err?.message || String(err) });
      }
    }
  }

  const workshopStripped = stripWorkshopDataFromBackup({ kv, ls, idb });

  const stats = {
    kvCount: Object.keys(kv).length,
    lsCount: Object.keys(ls).length,
    presetCount: idb.dl_app_presets_db_v1?.stores?.presets?.records?.length || 0,
    extensionCount: idb.dl_st_extensions_v1?.stores?.extensions?.records?.length || 0,
    localImageCount: idb.dl_local_images_v1?.stores?.images?.records?.length || 0,
    coldVarsCount: idb.dl_chat_cold_vars_v1?.stores?.cold_vars?.records?.length || 0,
    idbDbCount: Object.keys(idb).length,
    idbRecordCount: Object.values(idb).reduce((acc, d) => acc + (d.recordCount || 0), 0),
    skippedDbs,
    failedDbs,
    workshopStripped,
  };

  return {
    format: FULL_BACKUP_FORMAT,
    exportedAt: new Date().toISOString(),
    appVersion,
    kv,
    ls,
    idb,
    stats,
  };
}

/**
 * 分块组装 Blob，逐键序列化 `kv` 与 `idb`，降低移动端 WebView 导出大体积迁移包时的峰值内存占用。
 */
export function serializeBackupPayloadToBlob(payload) {
  const parts = [];
  parts.push('{');
  parts.push(`"format":${JSON.stringify(payload.format)},`);
  parts.push(`"exportedAt":${JSON.stringify(payload.exportedAt)},`);
  parts.push(`"appVersion":${JSON.stringify(payload.appVersion)},`);
  parts.push(`"stats":${JSON.stringify(payload.stats || {})},`);
  parts.push(`"ls":${JSON.stringify(payload.ls || {})},`);

  parts.push('"kv":{');
  const kvEntries = Object.entries(payload.kv || {});
  for (let i = 0; i < kvEntries.length; i++) {
    const [k, v] = kvEntries[i];
    if (i > 0) parts.push(',');
    parts.push(`${JSON.stringify(k)}:${JSON.stringify(v)}`);
  }
  parts.push('},');

  parts.push('"idb":{');
  const dbEntries = Object.entries(payload.idb || {});
  for (let i = 0; i < dbEntries.length; i++) {
    const [dbName, dbDump] = dbEntries[i];
    if (i > 0) parts.push(',');
    parts.push(`${JSON.stringify(dbName)}:${JSON.stringify(dbDump)}`);
  }
  parts.push('}}');
  return new Blob(parts, { type: 'application/json;charset=utf-8' });
}

export async function restoreFullBackupPayload(
  payload,
  {
    kvStore,
    localStorageRef = (typeof localStorage !== 'undefined' ? localStorage : null),
    indexedDBRef = (typeof indexedDB !== 'undefined' ? indexedDB : null),
    onProgress = null,
    clearExisting = false,
  } = {}
) {
  if (!payload || typeof payload !== 'object') {
    throw new Error('迁移包格式无效：不是有效的 JSON 对象');
  }
  const validFormat = payload.format === FULL_BACKUP_FORMAT || payload.format === FULL_BACKUP_FORMAT_V1;
  if (!validFormat || typeof payload.kv !== 'object' || typeof payload.ls !== 'object') {
    throw new Error('迁移包格式不匹配（需要 gugu-full-backup-v1 或 v2 格式）');
  }

  let kvCount = 0;
  let lsCount = 0;
  let idbDbCount = 0;
  let idbRecordCount = 0;
  let presetCount = 0;
  let extensionCount = 0;
  let localImageCount = 0;
  let coldVarsCount = 0;
  const failedDbs = [];

  // 导入时同样剥离创意工坊模组数据（仅浅克隆 DB/store/records 外壳，避免将数十 MB Base64 图库与拓展重复深拷贝导致 WebView OOM）
  const cleanKv = { ...(payload.kv || {}) };
  const cleanLs = { ...(payload.ls || {}) };
  const cleanIdb = {};
  if (payload.idb && typeof payload.idb === 'object') {
    for (const [dbName, dbDump] of Object.entries(payload.idb)) {
      if (!dbDump || typeof dbDump !== 'object') continue;
      const clonedStores = {};
      if (dbDump.stores && typeof dbDump.stores === 'object') {
        for (const [sName, spec] of Object.entries(dbDump.stores)) {
          if (!spec || typeof spec !== 'object') continue;
          clonedStores[sName] = {
            ...spec,
            records: Array.isArray(spec.records) ? [...spec.records] : [],
          };
        }
      }
      cleanIdb[dbName] = { ...dbDump, stores: clonedStores };
    }
  }
  const workshopStripped = stripWorkshopDataFromBackup({ kv: cleanKv, ls: cleanLs, idb: cleanIdb });

  onProgress?.('正在恢复配置项 (localStorage)…');
  if (localStorageRef) {
    if (clearExisting && typeof localStorageRef.clear === 'function') {
      localStorageRef.clear();
    }
    for (const [k, v] of Object.entries(cleanLs)) {
      if (shouldSkipKey(k)) continue;
      if (typeof v === 'string') {
        localStorageRef.setItem(k, v);
        lsCount += 1;
      }
    }
  }

  onProgress?.('正在恢复存档与核心数据 (kvStore)…');
  if (kvStore && (typeof kvStore.setMany === 'function' || typeof kvStore.set === 'function')) {
    if (clearExisting) {
      if (typeof kvStore.clear === 'function') {
        await kvStore.clear();
      } else if (typeof kvStore.deletePrefixAsync === 'function') {
        await kvStore.deletePrefixAsync('');
      }
    }
    const kvEntries = Object.entries(cleanKv).filter(([k]) => !shouldSkipKey(k));
    kvCount = kvEntries.length;
    if (typeof kvStore.setMany === 'function') {
      await kvStore.setMany(kvEntries);
    } else {
      for (const [k, v] of kvEntries) {
        kvStore.set(k, v);
      }
    }
    if (typeof kvStore.flush === 'function') {
      await kvStore.flush();
    } else if (typeof kvStore.flushPending === 'function') {
      const pending = kvStore.flushPending();
      if (Array.isArray(pending)) {
        await Promise.all(pending);
      } else {
        await pending;
      }
    }
  }

  if (indexedDBRef && typeof indexedDBRef.open === 'function' && cleanIdb && typeof cleanIdb === 'object') {
    const dbEntries = Object.entries(cleanIdb);
    for (let i = 0; i < dbEntries.length; i++) {
      const [dbName, dbDump] = dbEntries[i];
      if (!dbName || dbName === KV_IDB_NAME) continue;
      onProgress?.(`正在恢复数据库 (${i + 1}/${dbEntries.length})：${dbName}`);
      try {
        const n = await restoreSingleIdb(indexedDBRef, dbName, dbDump, { clearExisting });
        idbDbCount += 1;
        idbRecordCount += n;
        if (dbName === 'dl_app_presets_db_v1') presetCount = n;
        if (dbName === 'dl_st_extensions_v1') extensionCount = n;
        if (dbName === 'dl_local_images_v1') localImageCount = n;
        if (dbName === 'dl_chat_cold_vars_v1') coldVarsCount = n;
      } catch (err) {
        failedDbs.push({ name: dbName, error: err?.message || String(err) });
      }
    }
  }

  if (extensionCount > 0) {
    await invalidateServiceWorkerExtCache();
  }

  return {
    kvCount,
    lsCount,
    idbDbCount,
    idbRecordCount,
    presetCount,
    extensionCount,
    localImageCount,
    coldVarsCount,
    failedDbs,
    workshopStripped,
  };
}
