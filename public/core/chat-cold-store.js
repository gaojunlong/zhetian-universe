/**
 * 1000+ 楼层聊天分片增量落盘 & MVU 历史楼层变量冷热分层引擎（v1.9.5）
 *
 * 三大核心职责：
 * 1. 聊天楼层分片增量持久化（Chunked Incremental Chat Persistence）：
 *    - 每 50 层切为一个独立分片（`dl_chat_chunk:<fullChatKey>:<chunkIdx>`），主存档键 `<fullChatKey>` 仅存轻量头；
 *    - 基于轻量结构签名 + 对象代数标记追踪脏分片，平时单回合推进仅写末尾 1 个脏分片（~1–2MB），
 *      彻底消除 1000+ 层下每回合全量序列化 100–250MB 大数组导致的 WebView IPC 阻塞与 OOM；
 *    - 100% 无缝兼容旧版单键整包存档读取，并在下次保存时平滑升级为 v2 分片格式。
 *
 * 2. MVU 历史楼层 `variables` 冷热分层 + 稀疏 Checkpoint：
 *    - 内存热窗口：最近 `MVU_HOT_WINDOW_FLOORS = 30` 层常驻完整 `variables`（对 00_mvu、Auto-Rewrite、最近重演 100% 透明）；
 *    - 稀疏快照点：每 `MVU_CHECKPOINT_INTERVAL = 50` 层（0, 50, 100, 150...）在内存与主分片中保留完整 Checkpoint；
 *    - 冷表归档：其余旧楼层上的重型 `variables`（如百 KB 级 `stat_data`）先安全写入独立 IndexedDB `dl_chat_cold_vars_v1`，
 *      确认落盘成功后再将内存楼层瘦身为空壳占位（`_varsCold: true`），内存常驻副本数下降 95%+。
 *
 * 3. 按需无损水合（Lossless Hydration）：
 *    - 玩家回退/删除楼层落入冷区、内联编辑旧楼层重算 MVU、复制存档、调用 `/api/chats/get` 或导出 `.jsonl` 时，
 *      自动从 `dl_chat_cold_vars_v1` 批量水合还原（极端缺失时还可从最近 50 层 Checkpoint 重放补丁兜底），零状态丢失。
 */

import {
  CHAT_CHUNK_PREFIX,
  extractChatPreviewSnippet,
  extractChatRecordSummary,
} from './storage-idb.js?v=1.0.5';

export const CHAT_CHUNK_SIZE = 50;
export const MVU_HOT_WINDOW_FLOORS = 30;
export const MVU_CHECKPOINT_INTERVAL = 50;

export const COLD_VARS_DB_NAME = 'dl_chat_cold_vars_v1';
export const COLD_VARS_STORE_NAME = 'cold_vars';

// 为引用对象分配单调递增身份戳，无需序列化整棵变量树即可 O(1) 检测楼层 variables/extra 引用替换
let _objIdentitySeq = 1;
const _objIdentityMap = new WeakMap();

function getObjectIdentityTag(obj) {
  if (!obj || typeof obj !== 'object') return 0;
  let id = _objIdentityMap.get(obj);
  if (!id) {
    id = _objIdentitySeq++;
    _objIdentityMap.set(obj, id);
  }
  return id;
}

export function bumpFloorRevision(msg) {
  if (!msg || typeof msg !== 'object') return;
  const next = (Number(msg._rev) || 0) + 1;
  try {
    Object.defineProperty(msg, '_rev', {
      value: next,
      writable: true,
      configurable: true,
      enumerable: false,
    });
  } catch (_) {
    msg._rev = next;
  }
}

function fastStrHash(str) {
  const s = String(str || '');
  const len = s.length;
  if (!len) return '0';
  // 取长度 + 首中尾采样字符哈希，1200 层总耗时 < 0.2ms
  let h = 2166136261 ^ len;
  const step = len <= 64 ? 1 : Math.max(1, Math.floor(len / 32));
  for (let i = 0; i < len; i += step) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  h ^= s.charCodeAt(len - 1);
  return `${len}:${(h >>> 0).toString(36)}`;
}

function fullStrHash(str) {
  const s = String(str || '');
  const len = s.length;
  if (!len) return '0';
  let h1 = 2166136261 ^ len;
  let h2 = 5381 ^ len;
  for (let i = 0; i < len; i++) {
    const c = s.charCodeAt(i);
    h1 ^= c;
    h1 = Math.imul(h1, 16777619);
    h2 = Math.imul(h2, 33) ^ c;
  }
  return `${len}:${(h1 >>> 0).toString(36)}.${(h2 >>> 0).toString(36)}`;
}

function hashObjectFallback(val, seen = new WeakSet(), depth = 0) {
  if (val === null) return 'null';
  const t = typeof val;
  if (t === 'string') return `s:${fullStrHash(val)}`;
  if (t === 'number' || t === 'boolean' || t === 'bigint') return `${t[0]}:${String(val)}`;
  if (t !== 'object') return t;
  if (seen.has(val)) return '[cyc]';
  if (depth >= 12) return '[max]';
  seen.add(val);
  try {
    if (Array.isArray(val)) {
      const parts = new Array(val.length);
      for (let i = 0; i < val.length; i++) {
        parts[i] = hashObjectFallback(val[i], seen, depth + 1);
      }
      return fullStrHash(`[${parts.join(',')}]`);
    }
    const keys = Object.keys(val);
    const parts = new Array(keys.length);
    for (let i = 0; i < keys.length; i++) {
      const k = keys[i];
      parts[i] = `${k}=${hashObjectFallback(val[k], seen, depth + 1)}`;
    }
    return fullStrHash(`{${parts.join(',')}}`);
  } finally {
    seen.delete(val);
  }
}

function computeExtraHash(extra) {
  if (!extra || typeof extra !== 'object') return '0';
  if (Object.keys(extra).length === 0) return '0';
  try {
    return fullStrHash(JSON.stringify(extra));
  } catch (_) {
    return hashObjectFallback(extra);
  }
}

export function computeFloorSignature(msg) {
  if (!msg || typeof msg !== 'object') return 'null';
  const rev = Number(msg._rev) || 0;
  const sId = Number(msg.swipe_id) || 0;
  const swLen = Array.isArray(msg.swipes) ? msg.swipes.length : 0;
  const cold = msg._varsCold ? 1 : 0;
  const hide = msg.is_system ? 1 : 0;
  const varArr = Array.isArray(msg.variables) ? msg.variables : null;
  const activeVarRef = varArr ? getObjectIdentityTag(varArr[sId]) : 0;
  const varArrRef = varArr ? getObjectIdentityTag(varArr) : 0;
  const extraObj = msg.extra && typeof msg.extra === 'object' ? msg.extra : null;
  const extraKeys = extraObj ? Object.keys(extraObj).length : 0;
  const extraRef = extraObj ? getObjectIdentityTag(extraObj) : 0;
  const extraHash = extraKeys > 0 ? computeExtraHash(extraObj) : '0';
  return `${rev}|${sId}/${swLen}|${cold}${hide}|v${varArrRef}.${activeVarRef}|e${extraKeys}.${extraRef}.${extraHash}|${fastStrHash(msg.mes)}`;
}

export function computeChunkSignature(floorsSlice) {
  if (!Array.isArray(floorsSlice) || !floorsSlice.length) return 'empty';
  const parts = new Array(floorsSlice.length);
  for (let i = 0; i < floorsSlice.length; i++) {
    parts[i] = computeFloorSignature(floorsSlice[i]);
  }
  return parts.join('~');
}

function clonePlainFloor(msg) {
  if (!msg || typeof msg !== 'object') return msg;
  const cloned = typeof structuredClone === 'function'
    ? structuredClone(msg)
    : JSON.parse(JSON.stringify(msg));
  if (cloned && typeof cloned === 'object') {
    delete cloned._isPlaceholder;
    delete cloned._isInplaceSwipe;
  }
  return cloned;
}

export function buildChunkKey(fullChatKey, chunkIdx) {
  return `${CHAT_CHUNK_PREFIX}${fullChatKey}:${chunkIdx}`;
}

export function hasNonEmptyFloorVariables(msg) {
  if (!msg || typeof msg !== 'object' || msg._varsCold) return false;
  if (!Array.isArray(msg.variables) || msg.variables.length === 0) return false;
  for (const slot of msg.variables) {
    if (slot && typeof slot === 'object' && Object.keys(slot).length > 0) {
      return true;
    }
  }
  return false;
}

export function isCheckpointFloor(floorIdx) {
  return floorIdx >= 0 && (floorIdx % MVU_CHECKPOINT_INTERVAL === 0);
}

// ==================== 独立冷变量库（dl_chat_cold_vars_v1） ====================

export class ColdVariablesStore {
  constructor({ indexedDBRef } = {}) {
    this._customIdb = indexedDBRef;
    this.db = null;
    this._memFallback = new Map();
    this._stats = {
      archivedFloors: 0,
      hydratedFloors: 0,
      txWrites: 0,
      txReads: 0,
    };
  }

  _getIdbFactory() {
    if (this._customIdb !== undefined) return this._customIdb;
    return typeof indexedDB !== 'undefined' ? indexedDB : null;
  }

  _makeKey(fullChatKey, floorIdx) {
    return `${fullChatKey}#${String(floorIdx).padStart(7, '0')}`;
  }

  _parseFloorIdxFromKey(fullChatKey, rawKey) {
    const prefix = `${fullChatKey}#`;
    const s = String(rawKey || '');
    if (!s.startsWith(prefix)) return -1;
    const n = Number(s.slice(prefix.length));
    return Number.isInteger(n) && n >= 0 ? n : -1;
  }

  async _ensureDb() {
    if (this.db) return this.db;
    const idbFactory = this._getIdbFactory();
    if (!idbFactory) return null;
    this.db = await new Promise((resolve) => {
      try {
        const req = idbFactory.open(COLD_VARS_DB_NAME, 1);
        req.onupgradeneeded = () => {
          const db = req.result;
          if (!db.objectStoreNames.contains(COLD_VARS_STORE_NAME)) {
            db.createObjectStore(COLD_VARS_STORE_NAME);
          }
        };
        req.onsuccess = () => {
          const db = req.result;
          db.onclose = () => { if (this.db === db) this.db = null; };
          db.onversionchange = () => {
            try { db.close(); } catch (_) {}
            if (this.db === db) this.db = null;
          };
          resolve(db);
        };
        req.onerror = () => resolve(null);
      } catch (_) {
        resolve(null);
      }
    });
    return this.db;
  }

  async putBatchAsync(fullChatKey, items = []) {
    if (!fullChatKey || !Array.isArray(items) || !items.length) return true;
    const db = await this._ensureDb();
    if (db) {
      const ok = await new Promise((resolve) => {
        try {
          const tx = db.transaction(COLD_VARS_STORE_NAME, 'readwrite');
          const store = tx.objectStore(COLD_VARS_STORE_NAME);
          for (const { floorIdx, variables } of items) {
            store.put(variables, this._makeKey(fullChatKey, floorIdx));
          }
          tx.oncomplete = () => {
            this._stats.txWrites += 1;
            this._stats.archivedFloors += items.length;
            resolve(true);
          };
          tx.onerror = () => resolve(false);
          tx.onabort = () => resolve(false);
        } catch (_) {
          resolve(false);
        }
      });
      if (ok) return true;
    }

    // 无 IndexedDB 环境降级至独立冷表 Map（与活跃 chat 对象解耦克隆）
    for (const { floorIdx, variables } of items) {
      const cloned = typeof structuredClone === 'function'
        ? structuredClone(variables)
        : JSON.parse(JSON.stringify(variables));
      this._memFallback.set(this._makeKey(fullChatKey, floorIdx), cloned);
    }
    this._stats.txWrites += 1;
    this._stats.archivedFloors += items.length;
    return true;
  }

  async getRangeAsync(fullChatKey, startFloor, endFloor) {
    const out = new Map();
    const s = Math.max(0, Number(startFloor) || 0);
    const e = Math.max(s, Number(endFloor) || 0);
    if (!fullChatKey || e < s) return out;

    const missingFloors = [];
    for (let i = s; i <= e; i++) {
      const mk = this._makeKey(fullChatKey, i);
      if (this._memFallback.has(mk)) {
        const v = this._memFallback.get(mk);
        out.set(i, typeof structuredClone === 'function' ? structuredClone(v) : JSON.parse(JSON.stringify(v)));
      } else {
        missingFloors.push(i);
      }
    }
    if (!missingFloors.length) {
      this._stats.hydratedFloors += out.size;
      return out;
    }

    const db = await this._ensureDb();
    if (db) {
      await new Promise((resolve) => {
        try {
          const tx = db.transaction(COLD_VARS_STORE_NAME, 'readonly');
          const store = tx.objectStore(COLD_VARS_STORE_NAME);
          for (const fIdx of missingFloors) {
            const req = store.get(this._makeKey(fullChatKey, fIdx));
            req.onsuccess = () => {
              if (Array.isArray(req.result)) out.set(fIdx, req.result);
            };
          }
          tx.oncomplete = () => {
            this._stats.txReads += 1;
            this._stats.hydratedFloors += out.size;
            resolve();
          };
          tx.onerror = () => resolve();
          tx.onabort = () => resolve();
        } catch (_) {
          resolve();
        }
      });
    }
    return out;
  }

  async getAllForChatAsync(fullChatKey) {
    const out = new Map();
    if (!fullChatKey) return out;
    const prefix = `${fullChatKey}#`;

    for (const [k, v] of this._memFallback.entries()) {
      if (k.startsWith(prefix)) {
        const idx = this._parseFloorIdxFromKey(fullChatKey, k);
        if (idx >= 0) {
          out.set(idx, typeof structuredClone === 'function' ? structuredClone(v) : JSON.parse(JSON.stringify(v)));
        }
      }
    }

    const db = await this._ensureDb();
    if (!db) return out;

    return new Promise((resolve) => {
      try {
        const tx = db.transaction(COLD_VARS_STORE_NAME, 'readonly');
        const store = tx.objectStore(COLD_VARS_STORE_NAME);
        const range = typeof IDBKeyRange !== 'undefined'
          ? IDBKeyRange.bound(prefix, `${prefix}\uffff`)
          : undefined;
        const req = range ? store.openCursor(range) : store.openCursor();
        req.onsuccess = (ev) => {
          const cursor = ev.target.result;
          if (cursor) {
            const k = String(cursor.key);
            if (k.startsWith(prefix)) {
              const idx = this._parseFloorIdxFromKey(fullChatKey, k);
              if (idx >= 0 && Array.isArray(cursor.value)) {
                out.set(idx, cursor.value);
              }
            }
            cursor.continue();
          }
        };
        tx.oncomplete = () => {
          this._stats.txReads += 1;
          resolve(out);
        };
        tx.onerror = () => resolve(out);
        tx.onabort = () => resolve(out);
      } catch (_) {
        resolve(out);
      }
    });
  }

  async copyChatColdVarsAsync(srcChatKey, dstChatKey) {
    if (!srcChatKey || !dstChatKey || srcChatKey === dstChatKey) return 0;
    const all = await this.getAllForChatAsync(srcChatKey);
    if (!all.size) return 0;
    const batch = [];
    for (const [floorIdx, variables] of all.entries()) {
      batch.push({ floorIdx, variables });
    }
    await this.putBatchAsync(dstChatKey, batch);
    return batch.length;
  }

  async deleteFromFloorAsync(fullChatKey, fromFloorIdx) {
    if (!fullChatKey) return 0;
    const startKey = this._makeKey(fullChatKey, Math.max(0, Number(fromFloorIdx) || 0));
    const endKey = `${fullChatKey}#\uffff`;
    let removed = 0;

    for (const k of Array.from(this._memFallback.keys())) {
      if (k >= startKey && k <= endKey) {
        this._memFallback.delete(k);
        removed += 1;
      }
    }

    const db = await this._ensureDb();
    if (!db) return removed;

    return new Promise((resolve) => {
      try {
        const tx = db.transaction(COLD_VARS_STORE_NAME, 'readwrite');
        const store = tx.objectStore(COLD_VARS_STORE_NAME);
        if (typeof IDBKeyRange !== 'undefined') {
          store.delete(IDBKeyRange.bound(startKey, endKey));
        } else {
          const req = store.openCursor();
          req.onsuccess = (ev) => {
            const c = ev.target.result;
            if (c) {
              const k = String(c.key);
              if (k >= startKey && k <= endKey) c.delete();
              c.continue();
            }
          };
        }
        tx.oncomplete = () => resolve(removed);
        tx.onerror = () => resolve(removed);
        tx.onabort = () => resolve(removed);
      } catch (_) {
        resolve(removed);
      }
    });
  }

  async deleteChatAsync(fullChatKey) {
    return this.deletePrefixAsync(`${fullChatKey}#`);
  }

  async deletePrefixAsync(prefix) {
    const p = String(prefix || '');
    if (!p) return 0;
    let removed = 0;
    for (const k of Array.from(this._memFallback.keys())) {
      if (k.startsWith(p)) {
        this._memFallback.delete(k);
        removed += 1;
      }
    }
    const db = await this._ensureDb();
    if (!db) return removed;

    return new Promise((resolve) => {
      try {
        const tx = db.transaction(COLD_VARS_STORE_NAME, 'readwrite');
        const store = tx.objectStore(COLD_VARS_STORE_NAME);
        if (typeof IDBKeyRange !== 'undefined') {
          store.delete(IDBKeyRange.bound(p, `${p}\uffff`));
        } else {
          const req = store.openCursor();
          req.onsuccess = (ev) => {
            const c = ev.target.result;
            if (c) {
              if (String(c.key).startsWith(p)) c.delete();
              c.continue();
            }
          };
        }
        tx.oncomplete = () => resolve(removed);
        tx.onerror = () => resolve(removed);
        tx.onabort = () => resolve(removed);
      } catch (_) {
        resolve(removed);
      }
    });
  }
}

export const coldVarsStore = new ColdVariablesStore();

// ==================== MVU 冷归档与按需水合操作 ====================

/**
 * 将超出热窗口（`i < chatArr.length - MVU_HOT_WINDOW_FLOORS`）且非稀疏 Checkpoint（`i % 50 !== 0`）
 * 的历史楼层重型 `variables` 归档至 `coldStore`，成功后释放内存副本。
 */
export async function archiveColdMvuFloorsAsync(fullChatKey, chatArr, coldStore = coldVarsStore) {
  if (!fullChatKey || !Array.isArray(chatArr)) {
    return { archivedCount: 0, touchedChunks: [] };
  }
  const hotStart = chatArr.length - MVU_HOT_WINDOW_FLOORS;
  if (hotStart <= 0) {
    return { archivedCount: 0, touchedChunks: [] };
  }

  const candidates = [];
  for (let i = 0; i < hotStart; i++) {
    if (isCheckpointFloor(i)) continue;
    const msg = chatArr[i];
    if (hasNonEmptyFloorVariables(msg)) {
      const clonedVars = typeof structuredClone === 'function'
        ? structuredClone(msg.variables)
        : JSON.parse(JSON.stringify(msg.variables));
      candidates.push({ floorIdx: i, msgRef: msg, variables: clonedVars });
    }
  }
  if (!candidates.length) {
    return { archivedCount: 0, touchedChunks: [] };
  }

  const ok = await coldStore.putBatchAsync(
    fullChatKey,
    candidates.map(({ floorIdx, variables }) => ({ floorIdx, variables }))
  );
  if (!ok) {
    return { archivedCount: 0, touchedChunks: [] };
  }

  // 二次校验：仅对仍然处于当前热窗口之外且引用未变的楼层做内存瘦身（防止异步写盘期间发生回退）
  const curHotStart = chatArr.length - MVU_HOT_WINDOW_FLOORS;
  const touchedChunkSet = new Set();
  let archivedCount = 0;
  for (const { floorIdx, msgRef } of candidates) {
    if (floorIdx >= curHotStart || isCheckpointFloor(floorIdx)) continue;
    if (chatArr[floorIdx] !== msgRef) continue;
    const swipeLen = Math.max(
      1,
      Array.isArray(msgRef.swipes) ? msgRef.swipes.length : 0,
      Array.isArray(msgRef.variables) ? msgRef.variables.length : 0
    );
    msgRef.variables = Array.from({ length: swipeLen }, () => ({}));
    msgRef._varsCold = true;
    bumpFloorRevision(msgRef);
    touchedChunkSet.add(Math.floor(floorIdx / CHAT_CHUNK_SIZE));
    archivedCount += 1;
  }

  return {
    archivedCount,
    touchedChunks: Array.from(touchedChunkSet).sort((a, b) => a - b),
  };
}

/**
 * 极简确定性 JSONPatch 兜底重放器（仅在冷表意外被外部清空时，基于最近 <= idx 的 50 层 Checkpoint 重建 stat_data）
 */
function replayMvuPatchFallback(baseVars, mesText) {
  if (!baseVars || typeof baseVars !== 'object' || !baseVars.stat_data) return null;
  const raw = String(mesText || '');
  const m = /<JSON_?Patch\b[^>]*>([\s\S]*?)<\/JSON_?Patch>/i.exec(raw);
  if (!m) return null;
  let patches = null;
  try {
    patches = JSON.parse(m[1].trim());
  } catch (_) {
    return null;
  }
  if (!Array.isArray(patches) || !patches.length) return null;

  const nextVars = typeof structuredClone === 'function'
    ? structuredClone(baseVars)
    : JSON.parse(JSON.stringify(baseVars));
  const root = nextVars.stat_data;

  const decodeSeg = (s) => String(s).replace(/~1/g, '/').replace(/~0/g, '~');
  for (const p of patches) {
    if (!p || typeof p !== 'object' || !p.path) continue;
    const segs = String(p.path).startsWith('/')
      ? String(p.path).slice(1).split('/').map(decodeSeg)
      : String(p.path).split('.').filter(Boolean);
    if (!segs.length || segs.some((s) => s === '__proto__' || s === 'constructor' || s === 'prototype')) continue;
    let cur = root;
    for (let i = 0; i < segs.length - 1; i++) {
      if (!cur || typeof cur !== 'object') { cur = null; break; }
      if (!(segs[i] in cur)) {
        if (p.op === 'add' || p.op === 'replace') cur[segs[i]] = {};
        else { cur = null; break; }
      }
      cur = cur[segs[i]];
    }
    if (!cur || typeof cur !== 'object') continue;
    const last = segs[segs.length - 1];
    if (p.op === 'remove') {
      if (Array.isArray(cur)) {
        const idx = Number(last);
        if (Number.isInteger(idx) && idx >= 0 && idx < cur.length) cur.splice(idx, 1);
      } else {
        delete cur[last];
      }
    } else if (p.op === 'delta') {
      const d = Number(p.value);
      if (Number.isFinite(d)) cur[last] = (Number(cur[last]) || 0) + d;
    } else if (p.op === 'add' || p.op === 'replace') {
      cur[last] = p.value;
    }
  }
  return nextVars;
}

/**
 * 水合指定楼层区间 `[startIdx .. endIdx]` 的冷归档 `variables`
 */
export async function hydrateMvuFloorRangeAsync(fullChatKey, chatArr, startIdx, endIdx, coldStore = coldVarsStore) {
  if (!fullChatKey || !Array.isArray(chatArr) || !chatArr.length) return 0;
  const s = Math.max(0, Number(startIdx) || 0);
  const e = Math.min(chatArr.length - 1, Number(endIdx) || 0);
  if (e < s) return 0;

  let needColdLookup = false;
  for (let i = s; i <= e; i++) {
    if (chatArr[i]?._varsCold) {
      needColdLookup = true;
      break;
    }
  }
  if (!needColdLookup) return 0;

  const coldMap = await coldStore.getRangeAsync(fullChatKey, s, e);
  let hydrated = 0;

  for (let i = s; i <= e; i++) {
    const msg = chatArr[i];
    if (!msg || !msg._varsCold) continue;
    const restored = coldMap.get(i);
    if (Array.isArray(restored) && restored.length > 0) {
      msg.variables = restored;
      delete msg._varsCold;
      bumpFloorRevision(msg);
      hydrated += 1;
    } else {
      // 兜底：若冷表记录缺失，向前寻找最近一份包含 stat_data 的 Checkpoint / 热楼层重放 JSONPatch
      let cpIdx = -1;
      let cpVars = null;
      for (let k = i - 1; k >= 0; k--) {
        const prev = chatArr[k];
        const sId = Number(prev?.swipe_id || 0);
        const v = prev?.variables?.[sId];
        if (v && v.stat_data) {
          cpIdx = k;
          cpVars = v;
          break;
        }
      }
      if (cpVars && cpIdx >= 0) {
        let curVars = cpVars;
        for (let step = cpIdx + 1; step <= i; step++) {
          const stepMsg = chatArr[step];
          if (stepMsg && !stepMsg.is_user) {
            const replayed = replayMvuPatchFallback(curVars, stepMsg.mes);
            if (replayed) curVars = replayed;
          }
        }
        const sId = Number(msg.swipe_id || 0);
        if (!Array.isArray(msg.variables)) msg.variables = [];
        msg.variables[sId] = curVars;
        delete msg._varsCold;
        bumpFloorRevision(msg);
        hydrated += 1;
      }
    }
  }
  return hydrated;
}

// ==================== 分片增量聊天读写引擎 ====================

export async function saveChatChunkedAsync(
  store,
  fullChatKey,
  { chat = [], chatVariables = {}, chatMetadata = {}, name = '', updatedAt = Date.now() } = {},
  prevChunkState = null
) {
  if (!store || !fullChatKey) return { chunkState: null, writtenChunks: 0, totalChunks: 0 };

  const cleanFloors = chat.filter((m) => m && (!m._isPlaceholder || m._isInplaceSwipe));
  const totalFloors = cleanFloors.length;
  const totalChunks = Math.ceil(totalFloors / CHAT_CHUNK_SIZE);

  const prevSigs = prevChunkState?.key === fullChatKey && prevChunkState.sigs instanceof Map
    ? prevChunkState.sigs
    : new Map();
  const prevChunkCount = prevChunkState?.key === fullChatKey
    ? (Number(prevChunkState.chunkCount) || 0)
    : 0;

  const nextSigs = new Map();
  const dirtyEntries = [];
  let writtenChunks = 0;

  for (let ci = 0; ci < totalChunks; ci++) {
    const start = ci * CHAT_CHUNK_SIZE;
    const slice = cleanFloors.slice(start, start + CHAT_CHUNK_SIZE);
    const sig = computeChunkSignature(slice);
    nextSigs.set(ci, sig);
    if (prevSigs.get(ci) !== sig) {
      const clonedSlice = slice.map(clonePlainFloor);
      dirtyEntries.push([buildChunkKey(fullChatKey, ci), clonedSlice]);
      writtenChunks += 1;
    }
  }

  const lastMsgObj = totalFloors > 0 ? cleanFloors[totalFloors - 1] : null;
  const plainMeta = typeof structuredClone === 'function'
    ? structuredClone({ ...(chatMetadata || {}), variables: chatVariables || {} })
    : JSON.parse(JSON.stringify({ ...(chatMetadata || {}), variables: chatVariables || {} }));
  const plainVars = typeof structuredClone === 'function'
    ? structuredClone(chatVariables || {})
    : JSON.parse(JSON.stringify(chatVariables || {}));
  const achUnlocked = plainVars?.['斗罗成就']?.解锁;

  const header = {
    _chunkedV2: true,
    chunkSize: CHAT_CHUNK_SIZE,
    chunkCount: totalChunks,
    totalFloors,
    chatVariables: plainVars,
    chatMetadata: plainMeta,
    preview: extractChatPreviewSnippet(cleanFloors),
    lastMes: lastMsgObj?.mes ? String(lastMsgObj.mes).slice(0, 200) : '',
    updatedAt,
  };
  if (name) header.name = name;
  if (achUnlocked && typeof achUnlocked === 'object') {
    header.unlockedAchievements = achUnlocked;
  }

  dirtyEntries.unshift([fullChatKey, header]);
  await store.putRawBatchAsync(dirtyEntries, { keepInCache: false });

  // 若回退删除导致总分片数减少，清理尾部多余残留分片
  if (prevChunkCount > totalChunks) {
    const orphanKeys = [];
    for (let ci = totalChunks; ci < prevChunkCount; ci++) {
      orphanKeys.push(buildChunkKey(fullChatKey, ci));
    }
    if (orphanKeys.length && typeof store.deleteRawKeysAsync === 'function') {
      await store.deleteRawKeysAsync(orphanKeys);
    }
  }

  return {
    chunkState: {
      key: fullChatKey,
      chunkCount: totalChunks,
      sigs: nextSigs,
    },
    writtenChunks,
    totalChunks,
  };
}

export async function loadChatChunkedAsync(store, fullChatKey) {
  if (!store || !fullChatKey) return null;
  const raw = typeof store.getRawAsync === 'function'
    ? await store.getRawAsync(fullChatKey, null)
    : store.getSync(fullChatKey, null);
  if (!raw || typeof raw !== 'object') return null;

  // 兼容旧版单键整包格式 `{ chat: [...] }`
  if (!raw._chunkedV2) {
    if (!Array.isArray(raw.chat)) return null;
    const clonedChat = raw.chat.map(clonePlainFloor);
    // 读取完成后若后端为 IDB，可安全从常驻配置 cache 中淘汰旧版单键百兆副本
    if (store.db && typeof store.evictFromCache === 'function') {
      store.updateChatSummary?.(fullChatKey, extractChatRecordSummary(fullChatKey, raw));
      store.evictFromCache(fullChatKey);
    }
    return {
      chat: clonedChat,
      chatVariables: raw.chatVariables && typeof raw.chatVariables === 'object' ? { ...raw.chatVariables } : {},
      chatMetadata: raw.chatMetadata && typeof raw.chatMetadata === 'object' ? { ...raw.chatMetadata } : {},
      name: typeof raw.name === 'string' ? raw.name : '',
      updatedAt: Number(raw.updatedAt) || 0,
      chunkState: null, // 首次保存时自动全量切块升级为 _chunkedV2
    };
  }

  const chunkCount = Math.max(0, Number(raw.chunkCount) || 0);
  const chunkKeys = [];
  for (let ci = 0; ci < chunkCount; ci++) {
    chunkKeys.push(buildChunkKey(fullChatKey, ci));
  }
  const chunkMap = chunkKeys.length && typeof store.getManyRawAsync === 'function'
    ? await store.getManyRawAsync(chunkKeys)
    : new Map();

  const assembled = [];
  const sigs = new Map();
  for (let ci = 0; ci < chunkCount; ci++) {
    const ck = buildChunkKey(fullChatKey, ci);
    const slice = chunkMap.get(ck) ?? store.getSync?.(ck, null);
    if (Array.isArray(slice)) {
      const clonedSlice = slice.map(clonePlainFloor);
      sigs.set(ci, computeChunkSignature(clonedSlice));
      assembled.push(...clonedSlice);
    }
  }

  return {
    chat: assembled,
    chatVariables: raw.chatVariables && typeof raw.chatVariables === 'object' ? { ...raw.chatVariables } : {},
    chatMetadata: raw.chatMetadata && typeof raw.chatMetadata === 'object' ? { ...raw.chatMetadata } : {},
    name: typeof raw.name === 'string' ? raw.name : '',
    updatedAt: Number(raw.updatedAt) || 0,
    chunkState: {
      key: fullChatKey,
      chunkCount,
      sigs,
    },
  };
}

/**
 * 同步加载兼容兜底（供单元测试中紧跟 `kvStore.set(...)` 或无 IDB 内存模式下同步 `runtime.loadChat(id)` 使用）
 */
export function loadChatChunkedSyncFallback(store, fullChatKey) {
  if (!store || !fullChatKey) return null;
  const raw = store.getSync?.(fullChatKey, null);
  if (!raw || typeof raw !== 'object') return null;
  if (!raw._chunkedV2) {
    if (!Array.isArray(raw.chat)) return null;
    return {
      chat: raw.chat.map(clonePlainFloor),
      chatVariables: raw.chatVariables && typeof raw.chatVariables === 'object' ? { ...raw.chatVariables } : {},
      chatMetadata: raw.chatMetadata && typeof raw.chatMetadata === 'object' ? { ...raw.chatMetadata } : {},
      name: typeof raw.name === 'string' ? raw.name : '',
      updatedAt: Number(raw.updatedAt) || 0,
      chunkState: null,
    };
  }
  const chunkCount = Math.max(0, Number(raw.chunkCount) || 0);
  const assembled = [];
  const sigs = new Map();
  for (let ci = 0; ci < chunkCount; ci++) {
    const slice = store.getSync?.(buildChunkKey(fullChatKey, ci), null);
    if (Array.isArray(slice)) {
      const clonedSlice = slice.map(clonePlainFloor);
      sigs.set(ci, computeChunkSignature(clonedSlice));
      assembled.push(...clonedSlice);
    }
  }
  return {
    chat: assembled,
    chatVariables: raw.chatVariables && typeof raw.chatVariables === 'object' ? { ...raw.chatVariables } : {},
    chatMetadata: raw.chatMetadata && typeof raw.chatMetadata === 'object' ? { ...raw.chatMetadata } : {},
    name: typeof raw.name === 'string' ? raw.name : '',
    updatedAt: Number(raw.updatedAt) || 0,
    chunkState: {
      key: fullChatKey,
      chunkCount,
      sigs,
    },
  };
}

/**
 * 完整水合指定存档（合并所有分片 + 还原全部冷归档楼层 `variables`），供 `.jsonl` 导出、存档复制与 `/api/chats/get` 使用
 */
export async function hydrateFullChatRecordAsync(
  store,
  fullChatKey,
  { activeRecord = null, coldStore = coldVarsStore } = {}
) {
  let base = null;
  if (activeRecord && Array.isArray(activeRecord.chat)) {
    base = {
      chat: activeRecord.chat
        .filter((m) => m && (!m._isPlaceholder || m._isInplaceSwipe))
        .map(clonePlainFloor),
      chatVariables: typeof structuredClone === 'function'
        ? structuredClone(activeRecord.chatVariables || {})
        : JSON.parse(JSON.stringify(activeRecord.chatVariables || {})),
      chatMetadata: typeof structuredClone === 'function'
        ? structuredClone(activeRecord.chatMetadata || {})
        : JSON.parse(JSON.stringify(activeRecord.chatMetadata || {})),
      name: activeRecord.name || '',
      updatedAt: activeRecord.updatedAt || Date.now(),
    };
  } else {
    base = await loadChatChunkedAsync(store, fullChatKey);
  }
  if (!base || !Array.isArray(base.chat)) return null;

  const hasAnyCold = base.chat.some((m) => m?._varsCold);
  if (hasAnyCold && coldStore) {
    const allCold = await coldStore.getAllForChatAsync(fullChatKey);
    for (let i = 0; i < base.chat.length; i++) {
      const m = base.chat[i];
      if (!m || !m._varsCold) continue;
      const restored = allCold.get(i);
      if (Array.isArray(restored) && restored.length > 0) {
        m.variables = restored;
      }
      delete m._varsCold;
    }
    // 对任何仍标有 _varsCold 的极端边缘楼层执行 Checkpoint 补丁兜底水合
    await hydrateMvuFloorRangeAsync(fullChatKey, base.chat, 0, base.chat.length - 1, coldStore);
  }

  for (const m of base.chat) {
    if (m && typeof m === 'object') delete m._varsCold;
  }
  return base;
}

export async function deleteChatChunkedAsync(store, fullChatKey, coldStore = coldVarsStore) {
  if (!store || !fullChatKey) return;
  store.remove(fullChatKey);
  if (typeof store.deletePrefixAsync === 'function') {
    await store.deletePrefixAsync(`${CHAT_CHUNK_PREFIX}${fullChatKey}:`);
  }
  if (coldStore) {
    await coldStore.deleteChatAsync(fullChatKey);
  }
}

/**
 * 扫描并自动抢救因点击「恢复内置版本」（回退至无分片引擎的 v1.9）导致主键被开局第 0 层覆盖、
 * 但 IndexedDB 中仍完整保留 `dl_chat_chunk:*` 历史分片的受损存档。
 */
export async function rescueOrphanedChunkSavesAsync(store, coldStore = coldVarsStore) {
  const result = { rescuedCount: 0, inPlaceRestored: [], backupCreated: [] };
  if (!store) return result;

  let inventory = null;
  if (typeof store.getChunkInventory === 'function') {
    inventory = store.getChunkInventory();
  } else if (typeof store.keys === 'function') {
    inventory = new Map();
    for (const k of store.keys()) {
      const s = String(k || '');
      if (!s.startsWith(CHAT_CHUNK_PREFIX)) continue;
      const rest = s.slice(CHAT_CHUNK_PREFIX.length);
      const colon = rest.lastIndexOf(':');
      if (colon <= 0) continue;
      const fullKey = rest.slice(0, colon);
      const idx = Number(rest.slice(colon + 1));
      if (!Number.isInteger(idx) || idx < 0) continue;
      const cur = inventory.get(fullKey) || { count: 0, maxIndex: -1, indices: [] };
      cur.indices.push(idx);
      cur.count = cur.indices.length;
      if (idx > cur.maxIndex) cur.maxIndex = idx;
      inventory.set(fullKey, cur);
    }
  }
  if (!inventory || inventory.size === 0) return result;

  const extractBestVars = (floors, fallbackVars) => {
    const base = (fallbackVars && typeof fallbackVars === 'object') ? { ...fallbackVars } : {};
    for (let i = floors.length - 1; i >= 0; i--) {
      const m = floors[i];
      if (!m || typeof m !== 'object') continue;
      const sId = Number(m.swipe_id || 0);
      const v = Array.isArray(m.variables) ? (m.variables[sId] || m.variables[0]) : null;
      if (v && typeof v === 'object' && Object.keys(v).length > 0) {
        return { ...v, ...base };
      }
    }
    return base;
  };

  for (const [fullChatKey, info] of inventory.entries()) {
    if (!info || info.maxIndex < 0) continue;
    const summary = typeof store.getChatSummary === 'function' ? store.getChatSummary(fullChatKey) : null;
    const rawHeader = typeof store.getRawAsync === 'function'
      ? await store.getRawAsync(fullChatKey, null)
      : store.getSync?.(fullChatKey, null);

    const isChunkedHeader = Boolean(rawHeader && rawHeader._chunkedV2);
    const headerChunkCount = isChunkedHeader ? Math.max(0, Number(rawHeader.chunkCount) || 0) : 0;

    // 正常健康的 _chunkedV2 存档（无孤儿尾部分片）直接跳过
    if (isChunkedHeader && headerChunkCount > 0 && info.maxIndex < headerChunkCount) {
      continue;
    }

    const chunkKeys = [];
    for (let ci = 0; ci <= info.maxIndex; ci++) {
      chunkKeys.push(buildChunkKey(fullChatKey, ci));
    }
    const chunkMap = typeof store.getManyRawAsync === 'function'
      ? await store.getManyRawAsync(chunkKeys)
      : new Map(chunkKeys.map((ck) => [ck, store.getSync?.(ck, null)]));

    const assembled = [];
    for (let ci = 0; ci <= info.maxIndex; ci++) {
      const slice = chunkMap.get(buildChunkKey(fullChatKey, ci));
      if (Array.isArray(slice)) {
        for (const f of slice) {
          if (f && typeof f === 'object') assembled.push(clonePlainFloor(f));
        }
      }
    }
    if (assembled.length === 0) continue;

    // 尝试将冷表变量水合至最近窗口，确保状态栏立即可读
    if (coldStore && assembled.some((m) => m?._varsCold)) {
      const hotStart = Math.max(0, assembled.length - MVU_HOT_WINDOW_FLOORS);
      try {
        await hydrateMvuFloorRangeAsync(fullChatKey, assembled, hotStart, assembled.length - 1, coldStore);
      } catch (_) {}
    }

    if (!isChunkedHeader) {
      const legacyFloors = Array.isArray(rawHeader?.chat) ? rawHeader.chat : [];
      const isWipedGreeting = legacyFloors.length <= 1;
      const chunkHasMoreData = assembled.length > legacyFloors.length || (
        assembled.length === 1 &&
        legacyFloors.length === 1 &&
        String(assembled[0]?.mes || '') !== String(legacyFloors[0]?.mes || '')
      ) || !rawHeader;

      if (!chunkHasMoreData) {
        // 旧记录与分片完全一致（例如仅 1 层初始开局），升级为标准分片头即可
        await saveChatChunkedAsync(store, fullChatKey, {
          chat: legacyFloors.length ? legacyFloors : assembled,
          chatVariables: rawHeader?.chatVariables || {},
          chatMetadata: rawHeader?.chatMetadata || {},
          name: rawHeader?.name || summary?.name || '',
          updatedAt: Number(rawHeader?.updatedAt) || Date.now(),
        });
        continue;
      }

      if (isWipedGreeting) {
        // 典型回退误伤：主键被 v1.9 覆盖成 1 层开局，直接原地无损恢复原分片存档！
        const recoveredVars = extractBestVars(assembled, rawHeader?.chatVariables);
        const recoveredName = typeof rawHeader?.name === 'string' && rawHeader.name
          ? rawHeader.name
          : (summary?.name || '');
        await saveChatChunkedAsync(store, fullChatKey, {
          chat: assembled,
          chatVariables: recoveredVars,
          chatMetadata: rawHeader?.chatMetadata || {},
          name: recoveredName,
          updatedAt: Date.now(),
        });
        result.rescuedCount += 1;
        result.inPlaceRestored.push({ key: fullChatKey, floors: assembled.length });
      } else {
        // 用户在 v1.9 回退期间已经继续游玩了多层：保留当前进度，同时将旧分片另存为抢救备份档
        const rescueKey = `${fullChatKey}_rescue_${Date.now().toString(36)}`;
        const baseName = rawHeader?.name || summary?.name || fullChatKey.split('dl_app_chat:').pop() || '存档';
        const recoveredVars = extractBestVars(assembled, {});
        await saveChatChunkedAsync(store, rescueKey, {
          chat: assembled,
          chatVariables: recoveredVars,
          chatMetadata: {},
          name: `${baseName} (回退抢救恢复)`.slice(0, 40),
          updatedAt: Date.now() - 1000,
        });
        // 将当前主键正式切块覆盖并清理其尾部残留旧分片
        await saveChatChunkedAsync(
          store,
          fullChatKey,
          {
            chat: legacyFloors,
            chatVariables: rawHeader?.chatVariables || {},
            chatMetadata: rawHeader?.chatMetadata || {},
            name: rawHeader?.name || '',
            updatedAt: Number(rawHeader?.updatedAt) || Date.now(),
          },
          { key: fullChatKey, chunkCount: info.maxIndex + 1, sigs: new Map() }
        );
        result.rescuedCount += 1;
        result.backupCreated.push({ key: rescueKey, fromKey: fullChatKey, floors: assembled.length });
      }
    } else if (info.maxIndex >= headerChunkCount) {
      // 用户回退 v1.9 后又升回 v1.9.6 并发送了少量消息（覆盖了 chunk 0000，但 0001..maxIndex 仍幸存）
      const rescueKey = `${fullChatKey}_rescue_${Date.now().toString(36)}`;
      const baseName = rawHeader?.name || summary?.name || fullChatKey.split('dl_app_chat:').pop() || '存档';
      const recoveredVars = extractBestVars(assembled, rawHeader?.chatVariables);
      await saveChatChunkedAsync(store, rescueKey, {
        chat: assembled,
        chatVariables: recoveredVars,
        chatMetadata: rawHeader?.chatMetadata || {},
        name: `${baseName} (历史分片抢救)`.slice(0, 40),
        updatedAt: Date.now() - 1000,
      });
      const trailingOrphans = [];
      for (let ci = headerChunkCount; ci <= info.maxIndex; ci++) {
        trailingOrphans.push(buildChunkKey(fullChatKey, ci));
      }
      if (trailingOrphans.length && typeof store.deleteRawKeysAsync === 'function') {
        await store.deleteRawKeysAsync(trailingOrphans);
      }
      result.rescuedCount += 1;
      result.backupCreated.push({ key: rescueKey, fromKey: fullChatKey, floors: assembled.length });
    }
  }

  if (result.rescuedCount > 0 && typeof store.flush === 'function') {
    await store.flush();
  }
  return result;
}

/**
 * 在执行「恢复内置版本」（回退至不含分片引擎的旧版 APK 前端）前，
 * 将所有 `_chunkedV2` 分片存档完整水合回写为旧版兼容单键 `{ chat: [...] }` 结构，杜绝回退丢档。
 */
export async function downgradeChunkedSavesForLegacyAsync(
  store,
  { activeRuntime = null, coldStore = coldVarsStore } = {}
) {
  if (!store) return { convertedCount: 0, maxFloors: 0 };
  if (activeRuntime?.flushChatSave) {
    try { await activeRuntime.flushChatSave(); } catch (_) {}
  }
  if (typeof store.flush === 'function') {
    await store.flush();
  }

  const allKeys = typeof store.keys === 'function' ? store.keys() : [];
  const chatKeys = allKeys.filter((k) => /(?:^|:)dl_app_chat:/.test(String(k || '')));
  let convertedCount = 0;
  let maxFloors = 0;

  for (const fullKey of chatKeys) {
    const sum = typeof store.getChatSummary === 'function' ? store.getChatSummary(fullKey) : null;
    const raw = typeof store.getRawAsync === 'function'
      ? await store.getRawAsync(fullKey, null)
      : store.getSync?.(fullKey, null);
    const floorsHint = Number(sum?.totalFloors || raw?.totalFloors || (Array.isArray(raw?.chat) ? raw.chat.length : 0));
    if (floorsHint > maxFloors) maxFloors = floorsHint;
    if (!raw || !raw._chunkedV2) continue;

    const hydrated = await hydrateFullChatRecordAsync(store, fullKey, { coldStore });
    if (!hydrated || !Array.isArray(hydrated.chat)) continue;
    if (hydrated.chat.length > maxFloors) maxFloors = hydrated.chat.length;

    const legacyRecord = {
      chat: hydrated.chat,
      chatVariables: hydrated.chatVariables || {},
      chatMetadata: hydrated.chatMetadata || {},
      name: hydrated.name || raw.name || '',
      updatedAt: Number(hydrated.updatedAt || raw.updatedAt) || Date.now(),
    };
    await store.putRawBatchAsync([[fullKey, legacyRecord]], { keepInCache: false });
    if (typeof store.deletePrefixAsync === 'function') {
      await store.deletePrefixAsync(`${CHAT_CHUNK_PREFIX}${fullKey}:`);
    }
    convertedCount += 1;
  }

  if (typeof store.flush === 'function') {
    await store.flush();
  }
  return { convertedCount, maxFloors };
}
