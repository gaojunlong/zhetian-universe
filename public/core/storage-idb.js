/**
 * 统一大容量持久化存储引擎（IndexedDB + 按需冷热分层 + localStorage 自动迁移，v1.9.5）
 * 核心特性：
 * - 冷启动 `kvStore.init()` 仅预热配置键与聊天存档轻量摘要头（`chatIndex`），
 *   绝不在冷启动阶段将所有角色卡的历史千层大存档（及分片 `dl_chat_chunk:*`）全量拉入内存 Map；
 * - 支持单事务批量按需读取（`getManyRawAsync`）与脏分片批量落盘（`putRawBatchAsync`）；
 * - 支持切换角色卡/存档时主动淘汰非活跃大存档内存镜像（`evictFromCache`）；
 * - 若运行环境无 IndexedDB，自动无缝降级至内存分片兜底与 localStorage。
 */

const DB_NAME = 'douluo_universe_kv_v1';
const STORE_NAME = 'kv';
const MIGRATE_PREFIXES = ['dl_app_chat:'];
const MIGRATE_EXACT_KEYS = [
  'dl_app_custom_worldbooks',
  'dl_app_primary_wb_overrides',
  'dl_app_primary_wb_extra',
  'dl_app_primary_wb_deleted',
  'dl_app_extension_settings_v1',
  'dl_app_global_script_trees_v1',
];

export const CHAT_CHUNK_PREFIX = 'dl_chat_chunk:';

export function isChatRecordKey(key) {
  return /(?:^|:)dl_app_chat:/.test(String(key || ''));
}

export function isChatChunkKey(key) {
  return String(key || '').startsWith(CHAT_CHUNK_PREFIX);
}

function hasUsableLocalStorage() {
  try {
    return (
      typeof localStorage !== 'undefined' &&
      localStorage !== null &&
      typeof localStorage.getItem === 'function' &&
      typeof localStorage.setItem === 'function' &&
      typeof localStorage.removeItem === 'function'
    );
  } catch (_) {
    return false;
  }
}

export function extractChatPreviewSnippet(chatArr) {
  const arr = Array.isArray(chatArr) ? chatArr : [];
  for (let i = arr.length - 1; i >= 0; i--) {
    const raw = String(arr[i]?.mes || '');
    if (!raw.trim()) continue;
    const cleaned = raw
      .replace(/<think>[\s\S]*?<\/think>/gi, ' ')
      .replace(/<UpdateVariable>[\s\S]*?<\/UpdateVariable>/gi, ' ')
      .replace(/```[\s\S]*?```/g, ' ')
      .replace(/<[^>]+>/g, ' ')
      .replace(/\s+/g, ' ')
      .trim();
    if (cleaned) return cleaned.length > 52 ? `${cleaned.slice(0, 52)}…` : cleaned;
  }
  return '暂无正文内容';
}

export function extractChatRecordSummary(key, val) {
  if (!val || typeof val !== 'object') return null;
  const isChunked = Boolean(val._chunkedV2);
  const arr = Array.isArray(val.chat) ? val.chat : null;
  const totalFloors = Number.isFinite(Number(val.totalFloors))
    ? Number(val.totalFloors)
    : (arr ? arr.length : 0);
  const lastMsgObj = arr && arr.length > 0 ? arr[arr.length - 1] : null;
  const lastMes = typeof val.lastMes === 'string'
    ? val.lastMes
    : (lastMsgObj?.mes ? String(lastMsgObj.mes).slice(0, 200) : '');
  const preview = typeof val.preview === 'string' && val.preview
    ? val.preview
    : (arr ? extractChatPreviewSnippet(arr) : '暂无正文内容');
  const achUnlocked = val.unlockedAchievements !== undefined
    ? val.unlockedAchievements
    : (val.chatVariables?.['斗罗成就']?.解锁 || val.chatMetadata?.variables?.['斗罗成就']?.解锁 || null);

  return {
    key: String(key || ''),
    name: typeof val.name === 'string' ? val.name : '',
    updatedAt: Number(val.updatedAt) || 0,
    totalFloors,
    preview,
    lastMes,
    unlockedAchievements: achUnlocked && typeof achUnlocked === 'object' ? achUnlocked : null,
    _chunkedV2: isChunked,
    chunkCount: Number(val.chunkCount) || 0,
    chunkSize: Number(val.chunkSize) || 50,
  };
}

export class PersistentKvStore {
  constructor({ indexedDBRef } = {}) {
    this._customIdb = indexedDBRef;
    this.cache = new Map();
    this.chatIndex = new Map();
    this.chunkInventory = new Map();
    this._chunkMemFallback = new Map();
    this.db = null;
    this._idbAvailable = false;
    this.ready = false;
    this._writeTimers = new Map();
    this._pendingWrites = new Map();
    this._flushHooks = new Set();
    this._stats = {
      batchTxCount: 0,
      chunkWrites: 0,
      singleWrites: 0,
      coldInitIndexedChats: 0,
      coldInitSkippedChunks: 0,
    };
    if (typeof window !== 'undefined' && !indexedDBRef) {
      const flush = () => this.flushPending();
      window.addEventListener('pagehide', flush);
      window.addEventListener('beforeunload', flush);
      if (typeof document !== 'undefined') {
        document.addEventListener('visibilitychange', () => {
          if (document.visibilityState === 'hidden') flush();
        });
      }
    }
  }

  _getIdbFactory() {
    if (this._customIdb !== undefined) return this._customIdb;
    return typeof indexedDB !== 'undefined' ? indexedDB : null;
  }

  registerFlushHook(fn) {
    if (typeof fn !== 'function') return () => {};
    this._flushHooks.add(fn);
    return () => this._flushHooks.delete(fn);
  }

  _runFlushHooks() {
    const out = [];
    for (const fn of this._flushHooks) {
      try {
        const r = fn();
        if (r && typeof r.then === 'function') out.push(r);
      } catch (_) {}
    }
    return out;
  }

  _openDb() {
    const idbFactory = this._getIdbFactory();
    if (!idbFactory) return Promise.resolve(null);
    return new Promise((resolve) => {
      try {
        const req = idbFactory.open(DB_NAME, 1);
        req.onupgradeneeded = () => {
          const db = req.result;
          if (!db.objectStoreNames.contains(STORE_NAME)) {
            db.createObjectStore(STORE_NAME);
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
        req.onerror = () => {
          console.warn('[KvStore] IndexedDB open failed, fallback to localStorage:', req.error);
          resolve(null);
        };
      } catch (err) {
        console.warn('[KvStore] IndexedDB unavailable:', err);
        resolve(null);
      }
    });
  }

  /**
   * 冷启动扫描：仅将非存档常规配置读入 `existing` Map；
   * 聊天存档（无论旧版整包还是新版分片头）仅提取 ~200B 轻量摘要写入 `this.chatIndex`；
   * 聊天楼层分片 `dl_chat_chunk:*` 完全跳过，零内存驻留。
   */
  _scanDbOnInit(db) {
    return new Promise((resolve) => {
      const existing = new Map();
      try {
        const tx = db.transaction(STORE_NAME, 'readonly');
        const store = tx.objectStore(STORE_NAME);
        const req = store.openCursor();
        req.onsuccess = (ev) => {
          const cursor = ev.target.result;
          if (cursor) {
            const k = String(cursor.key);
            if (isChatChunkKey(k)) {
              this._stats.coldInitSkippedChunks += 1;
              this._recordChunkKeyInInventory(k);
            } else if (isChatRecordKey(k)) {
              const summary = extractChatRecordSummary(k, cursor.value);
              if (summary) this.chatIndex.set(k, summary);
              this._stats.coldInitIndexedChats += 1;
            } else {
              existing.set(k, cursor.value);
            }
            cursor.continue();
          } else {
            resolve(existing);
          }
        };
        req.onerror = () => resolve(existing);
      } catch (_) {
        resolve(existing);
      }
    });
  }

  _readAllFromDb(db) {
    return new Promise((resolve) => {
      try {
        const tx = db.transaction(STORE_NAME, 'readonly');
        const store = tx.objectStore(STORE_NAME);
        const out = new Map();
        const req = store.openCursor();
        req.onsuccess = (ev) => {
          const cursor = ev.target.result;
          if (cursor) {
            out.set(String(cursor.key), cursor.value);
            cursor.continue();
          } else {
            resolve(out);
          }
        };
        req.onerror = () => resolve(out);
      } catch (_) {
        resolve(new Map());
      }
    });
  }

  async _ensureDb() {
    if (this.db) return this.db;
    this.db = await this._openDb();
    return this.db;
  }

  async _putDb(key, val, retried = false) {
    const db = await this._ensureDb();
    if (!db) return false;
    return new Promise((resolve) => {
      try {
        const tx = db.transaction(STORE_NAME, 'readwrite');
        tx.objectStore(STORE_NAME).put(val, key);
        tx.oncomplete = () => {
          this._stats.singleWrites += 1;
          resolve(true);
        };
        tx.onerror = () => {
          console.warn(`[KvStore] IndexedDB put failed for ${key}:`, tx.error);
          resolve(false);
        };
        tx.onabort = () => {
          console.warn(`[KvStore] IndexedDB put aborted for ${key}:`, tx.error);
          resolve(false);
        };
      } catch (err) {
        if (!retried && (err?.name === 'InvalidStateError' || String(err).includes('closing'))) {
          this.db = null;
          this._putDb(key, val, true).then(resolve);
          return;
        }
        console.warn(`[KvStore] IndexedDB put threw for ${key}:`, err);
        resolve(false);
      }
    });
  }

  async _deleteDb(key, retried = false) {
    const db = await this._ensureDb();
    if (!db) return false;
    return new Promise((resolve) => {
      try {
        const tx = db.transaction(STORE_NAME, 'readwrite');
        tx.objectStore(STORE_NAME).delete(key);
        tx.oncomplete = () => resolve(true);
        tx.onerror = () => resolve(false);
      } catch (err) {
        if (!retried && (err?.name === 'InvalidStateError' || String(err).includes('closing'))) {
          this.db = null;
          this._deleteDb(key, true).then(resolve);
          return;
        }
        resolve(false);
      }
    });
  }

  async init() {
    if (this.ready) return;
    if (this._initPromise) return this._initPromise;
    this._initPromise = this._doInit().finally(() => {
      this._initPromise = null;
    });
    return this._initPromise;
  }

  async _doInit() {
    if (this.ready) return;
    const _t0 = typeof performance !== "undefined" ? performance.now() : Date.now();
    this.db = await this._openDb();
    if (this.db) {
      this._idbAvailable = true;
      const existing = await this._scanDbOnInit(this.db);
      for (const [k, v] of existing.entries()) {
        if (!this.cache.has(k)) this.cache.set(k, v);
      }
      // 自动将旧版 localStorage 中的大体积聊天存档与世界书数据无损迁移至 IndexedDB
      if (hasUsableLocalStorage() && !this._customIdb) {
        const toMigrate = [];
        for (let i = 0; i < localStorage.length; i++) {
          const k = localStorage.key(i);
          if (!k) continue;
          if (MIGRATE_EXACT_KEYS.includes(k) || MIGRATE_PREFIXES.some((p) => k.startsWith(p))) {
            toMigrate.push(k);
          }
        }
        let migratedCount = 0;
        for (const k of toMigrate) {
          try {
            const raw = localStorage.getItem(k);
            const alreadyKnown = this.cache.has(k) || this.chatIndex.has(k);
            if (raw != null && !alreadyKnown) {
              const parsed = JSON.parse(raw);
              const ok = await this._putDb(k, parsed);
              if (ok) {
                if (isChatRecordKey(k)) {
                  const summary = extractChatRecordSummary(k, parsed);
                  if (summary) this.chatIndex.set(k, summary);
                } else {
                  this.cache.set(k, parsed);
                }
                localStorage.removeItem(k);
                migratedCount++;
              }
            } else if (alreadyKnown) {
              localStorage.removeItem(k);
            }
          } catch (_) {}
        }
        if (migratedCount > 0) {
          console.info(`[KvStore] 已自动将 ${migratedCount} 项旧存档/世界书数据迁移至 IndexedDB`);
        }
      }
    }
    this.ready = true;
    const _dt = Math.round((typeof performance !== "undefined" ? performance.now() : Date.now()) - _t0);
    globalThis.__dlLogger?.audit?.(
      "Perf",
      `IDB init keys=${this.cache.size} chatIdx=${this.chatIndex.size} skippedChunks=${this._stats.coldInitSkippedChunks} dt=${_dt}ms backend=${this.db ? "idb" : "localStorage"}`,
      _dt >= 250 ? "warn" : "info"
    );
  }

  _parseChunkKeyMeta(chunkKey) {
    const s = String(chunkKey || '');
    if (!isChatChunkKey(s)) return null;
    const rest = s.slice(CHAT_CHUNK_PREFIX.length);
    const colonIdx = rest.lastIndexOf(':');
    if (colonIdx <= 0) return null;
    const fullChatKey = rest.slice(0, colonIdx);
    const idx = Number(rest.slice(colonIdx + 1));
    if (!fullChatKey || !Number.isInteger(idx) || idx < 0) return null;
    return { fullChatKey, idx };
  }

  _recordChunkKeyInInventory(chunkKey) {
    const meta = this._parseChunkKeyMeta(chunkKey);
    if (!meta) return;
    let entry = this.chunkInventory.get(meta.fullChatKey);
    if (!entry) {
      entry = { indices: new Set(), maxIndex: -1 };
      this.chunkInventory.set(meta.fullChatKey, entry);
    }
    entry.indices.add(meta.idx);
    if (meta.idx > entry.maxIndex) entry.maxIndex = meta.idx;
  }

  _removeChunkKeyFromInventory(chunkKey) {
    const meta = this._parseChunkKeyMeta(chunkKey);
    if (!meta) return;
    const entry = this.chunkInventory.get(meta.fullChatKey);
    if (!entry) return;
    entry.indices.delete(meta.idx);
    if (entry.indices.size === 0) {
      this.chunkInventory.delete(meta.fullChatKey);
    } else if (meta.idx === entry.maxIndex) {
      entry.maxIndex = Math.max(...entry.indices);
    }
  }

  getChunkInventory() {
    for (const k of this._chunkMemFallback.keys()) {
      if (isChatChunkKey(k)) this._recordChunkKeyInInventory(k);
    }
    const out = new Map();
    for (const [fullChatKey, entry] of this.chunkInventory.entries()) {
      const sorted = Array.from(entry.indices).sort((a, b) => a - b);
      out.set(fullChatKey, {
        count: sorted.length,
        maxIndex: entry.maxIndex,
        indices: sorted,
      });
    }
    return out;
  }

  getChatSummary(key) {
    const k = String(key || '');
    if (this.chatIndex.has(k)) {
      return this.chatIndex.get(k);
    }
    if (this.cache.has(k)) {
      const s = extractChatRecordSummary(k, this.cache.get(k));
      if (s) this.chatIndex.set(k, s);
      return s;
    }
    if (hasUsableLocalStorage() && !this._customIdb) {
      try {
        const raw = localStorage.getItem(k);
        if (raw != null) {
          const parsed = JSON.parse(raw);
          const s = extractChatRecordSummary(k, parsed);
          if (s) this.chatIndex.set(k, s);
          return s;
        }
      } catch (_) {}
    }
    return null;
  }

  updateChatSummary(key, summaryOrRecord) {
    const k = String(key || '');
    if (!k) return null;
    const summary = (summaryOrRecord && summaryOrRecord.key === k && typeof summaryOrRecord.totalFloors === 'number' && !('chat' in summaryOrRecord))
      ? summaryOrRecord
      : extractChatRecordSummary(k, summaryOrRecord);
    if (summary) this.chatIndex.set(k, summary);
    return summary;
  }

  evictFromCache(key) {
    const k = String(key || '');
    if (!k) return;
    if (this._writeTimers.has(k)) {
      clearTimeout(this._writeTimers.get(k));
      this._writeTimers.delete(k);
      if (this._pendingWrites.has(k)) {
        const pendingVal = this._pendingWrites.get(k);
        this._pendingWrites.delete(k);
        this._commitWrite(k, pendingVal);
      }
    }
    if (this.cache.has(k)) {
      if (isChatRecordKey(k) && !this.chatIndex.has(k)) {
        const s = extractChatRecordSummary(k, this.cache.get(k));
        if (s) this.chatIndex.set(k, s);
      }
      this.cache.delete(k);
    }
  }

  getSync(key, fallback = null) {
    if (this.cache.has(key)) {
      return this.cache.get(key);
    }
    if (this._chunkMemFallback.has(key)) {
      return this._chunkMemFallback.get(key);
    }
    if (hasUsableLocalStorage() && !this._customIdb) {
      try {
        const raw = localStorage.getItem(key);
        if (raw != null) {
          const parsed = JSON.parse(raw);
          this.cache.set(key, parsed);
          if (isChatRecordKey(key)) {
            const s = extractChatRecordSummary(key, parsed);
            if (s) this.chatIndex.set(key, s);
          }
          return parsed;
        }
      } catch (_) {}
    }
    return fallback;
  }

  async getRawAsync(key, fallback = null) {
    const k = String(key || '');
    if (this._pendingWrites.has(k)) return this._pendingWrites.get(k);
    if (this.cache.has(k)) return this.cache.get(k);
    if (this._chunkMemFallback.has(k)) return this._chunkMemFallback.get(k);

    const db = await this._ensureDb();
    if (db) {
      const val = await new Promise((resolve) => {
        try {
          const tx = db.transaction(STORE_NAME, 'readonly');
          const req = tx.objectStore(STORE_NAME).get(k);
          req.onsuccess = () => resolve(req.result !== undefined ? req.result : undefined);
          req.onerror = () => resolve(undefined);
        } catch (_) {
          resolve(undefined);
        }
      });
      if (val !== undefined) return val;
    }

    if (hasUsableLocalStorage() && !this._customIdb) {
      try {
        const raw = localStorage.getItem(k);
        if (raw != null) return JSON.parse(raw);
      } catch (_) {}
    }
    return fallback;
  }

  async getManyRawAsync(keys = []) {
    const result = new Map();
    const dbFetchKeys = [];
    for (const rawKey of keys) {
      const k = String(rawKey || '');
      if (!k) continue;
      if (this._pendingWrites.has(k)) {
        result.set(k, this._pendingWrites.get(k));
      } else if (this.cache.has(k)) {
        result.set(k, this.cache.get(k));
      } else if (this._chunkMemFallback.has(k)) {
        result.set(k, this._chunkMemFallback.get(k));
      } else {
        dbFetchKeys.push(k);
      }
    }
    if (!dbFetchKeys.length) return result;

    const db = await this._ensureDb();
    if (db) {
      await new Promise((resolve) => {
        try {
          const tx = db.transaction(STORE_NAME, 'readonly');
          const store = tx.objectStore(STORE_NAME);
          for (const k of dbFetchKeys) {
            const req = store.get(k);
            req.onsuccess = () => {
              if (req.result !== undefined) result.set(k, req.result);
            };
          }
          tx.oncomplete = () => resolve();
          tx.onerror = () => resolve();
          tx.onabort = () => resolve();
        } catch (_) {
          resolve();
        }
      });
    } else if (hasUsableLocalStorage() && !this._customIdb) {
      for (const k of dbFetchKeys) {
        try {
          const raw = localStorage.getItem(k);
          if (raw != null) result.set(k, JSON.parse(raw));
        } catch (_) {}
      }
    }
    return result;
  }

  async putRawBatchAsync(entries = [], { keepInCache = false } = {}) {
    const list = Array.isArray(entries) ? entries : Object.entries(entries || {});
    if (!list.length) return true;

    for (const [key, val] of list) {
      const prev = this._writeTimers.get(key);
      if (prev) {
        clearTimeout(prev);
        this._writeTimers.delete(key);
      }
      this._pendingWrites.delete(key);
      if (isChatChunkKey(key)) {
        this._recordChunkKeyInInventory(key);
      } else if (isChatRecordKey(key)) {
        const s = extractChatRecordSummary(key, val);
        if (s) this.chatIndex.set(key, s);
      }
    }

    const runPromise = (async () => {
      const db = await this._ensureDb();
      if (db) {
        const ok = await new Promise((resolve) => {
          try {
            const tx = db.transaction(STORE_NAME, 'readwrite');
            const store = tx.objectStore(STORE_NAME);
            for (const [key, val] of list) {
              store.put(val, key);
              if (isChatChunkKey(key)) this._stats.chunkWrites += 1;
            }
            tx.oncomplete = () => {
              this._stats.batchTxCount += 1;
              resolve(true);
            };
            tx.onerror = () => {
              console.warn('[KvStore] IndexedDB raw batch put failed:', tx.error);
              resolve(false);
            };
            tx.onabort = () => {
              console.warn('[KvStore] IndexedDB raw batch put aborted:', tx.error);
              resolve(false);
            };
          } catch (err) {
            console.warn('[KvStore] IndexedDB raw batch put threw:', err);
            resolve(false);
          }
        });
        if (ok) {
          for (const [key, val] of list) {
            if (keepInCache && !isChatChunkKey(key)) {
              this.cache.set(key, val);
            } else {
              this.cache.delete(key);
            }
            this._chunkMemFallback.delete(key);
            if (hasUsableLocalStorage() && !this._customIdb) {
              try { localStorage.removeItem(key); } catch (_) {}
            }
          }
          return true;
        }
      }

      // 无 IndexedDB 环境（如 Node 单元测试或受限隐私窗口）：分片落入独立 _chunkMemFallback，不污染主配置 cache
      for (const [key, val] of list) {
        if (isChatChunkKey(key)) {
          this._stats.chunkWrites += 1;
          this._chunkMemFallback.set(key, val);
        } else if (keepInCache || !this._idbAvailable) {
          this._chunkMemFallback.set(key, val);
          if (keepInCache) this.cache.set(key, val);
          else this.cache.delete(key);
        }
      }
      this._stats.batchTxCount += 1;
      return true;
    })();

    this._inFlightWrites = this._inFlightWrites || new Set();
    this._inFlightWrites.add(runPromise);
    runPromise.finally(() => this._inFlightWrites.delete(runPromise));
    return runPromise;
  }

  async deleteRawKeysAsync(keys = []) {
    const cleanKeys = keys.map((k) => String(k || '')).filter(Boolean);
    if (!cleanKeys.length) return true;
    for (const k of cleanKeys) {
      const t = this._writeTimers.get(k);
      if (t) { clearTimeout(t); this._writeTimers.delete(k); }
      this._pendingWrites.delete(k);
      this.cache.delete(k);
      this.chatIndex.delete(k);
      this._chunkMemFallback.delete(k);
      if (isChatChunkKey(k)) this._removeChunkKeyFromInventory(k);
      if (hasUsableLocalStorage() && !this._customIdb) {
        try { localStorage.removeItem(k); } catch (_) {}
      }
    }
    const db = await this._ensureDb();
    if (!db) return true;
    return new Promise((resolve) => {
      try {
        const tx = db.transaction(STORE_NAME, 'readwrite');
        const store = tx.objectStore(STORE_NAME);
        for (const k of cleanKeys) store.delete(k);
        tx.oncomplete = () => resolve(true);
        tx.onerror = () => resolve(false);
        tx.onabort = () => resolve(false);
      } catch (_) {
        resolve(false);
      }
    });
  }

  async deletePrefixAsync(prefix) {
    const p = String(prefix || '');
    if (!p) return 0;
    const localMatched = new Set();
    for (const k of this.cache.keys()) if (k.startsWith(p)) localMatched.add(k);
    for (const k of this.chatIndex.keys()) if (k.startsWith(p)) localMatched.add(k);
    for (const k of this._chunkMemFallback.keys()) if (k.startsWith(p)) localMatched.add(k);
    for (const k of localMatched) {
      const t = this._writeTimers.get(k);
      if (t) { clearTimeout(t); this._writeTimers.delete(k); }
      this._pendingWrites.delete(k);
      this.cache.delete(k);
      this.chatIndex.delete(k);
      this._chunkMemFallback.delete(k);
      if (isChatChunkKey(k)) this._removeChunkKeyFromInventory(k);
    }

    const db = await this._ensureDb();
    if (!db) return localMatched.size;
    return new Promise((resolve) => {
      let deleted = localMatched.size;
      try {
        const tx = db.transaction(STORE_NAME, 'readwrite');
        const store = tx.objectStore(STORE_NAME);
        const range = typeof IDBKeyRange !== 'undefined'
          ? IDBKeyRange.bound(p, `${p}\uffff`)
          : undefined;
        const req = range ? store.openCursor(range) : store.openCursor();
        req.onsuccess = (ev) => {
          const cursor = ev.target.result;
          if (cursor) {
            const k = String(cursor.key);
            if (k.startsWith(p)) {
              if (isChatChunkKey(k)) this._removeChunkKeyFromInventory(k);
              cursor.delete();
              deleted += 1;
            }
            cursor.continue();
          }
        };
        tx.oncomplete = () => resolve(deleted);
        tx.onerror = () => resolve(deleted);
        tx.onabort = () => resolve(deleted);
      } catch (_) {
        resolve(deleted);
      }
    });
  }

  async exportAllEntriesAsync() {
    await this.flush();
    const out = new Map();
    const db = await this._ensureDb();
    if (db) {
      const dbEntries = await this._readAllFromDb(db);
      for (const [k, v] of dbEntries.entries()) {
        out.set(k, v);
      }
    }
    for (const [k, v] of this._chunkMemFallback.entries()) {
      out.set(k, v);
    }
    for (const [k, v] of this.cache.entries()) {
      out.set(k, v);
    }
    return out;
  }

  _commitWrite(key, val) {
    if (this.db || this._idbAvailable) {
      const _t0 = typeof performance !== "undefined" ? performance.now() : Date.now();
      const isLogKey = String(key).startsWith("dl_app_log_bucket");
      const p = this._putDb(key, val).then((ok) => {
        const _dt = Math.round((typeof performance !== "undefined" ? performance.now() : Date.now()) - _t0);
        if (ok && hasUsableLocalStorage() && !this._customIdb) {
          try { localStorage.removeItem(key); } catch (_) {}
        } else if (!ok) {
          console.warn(`[KvStore] IndexedDB 落盘失败，请检查设备剩余存储空间 (${key})`);
        }
        if (!isLogKey && (!ok || _dt >= 150)) {
          globalThis.__dlLogger?.audit?.("Perf", `IDB write key=${key} dt=${_dt}ms ok=${ok}`, "warn");
        }
        return ok;
      });
      this._inFlightWrites = this._inFlightWrites || new Set();
      this._inFlightWrites.add(p);
      p.finally(() => this._inFlightWrites.delete(p));
      return p;
    } else if (hasUsableLocalStorage() && !this._customIdb) {
      try {
        localStorage.setItem(key, JSON.stringify(val));
      } catch (err) {
        console.warn(`[KvStore] localStorage write failed for ${key}:`, err);
      }
    }
    return Promise.resolve(true);
  }

  flushPending() {
    const hookPromises = this._runFlushHooks();
    const promises = [...hookPromises];
    for (const [key, timer] of this._writeTimers.entries()) {
      clearTimeout(timer);
      this._writeTimers.delete(key);
      if (this._pendingWrites.has(key)) {
        const val = this._pendingWrites.get(key);
        this._pendingWrites.delete(key);
        promises.push(this._commitWrite(key, val));
      }
    }
    for (const [key, val] of this._pendingWrites.entries()) {
      this._pendingWrites.delete(key);
      promises.push(this._commitWrite(key, val));
    }
    return promises;
  }

  async flush() {
    const started = this.flushPending();
    const inFlight = this._inFlightWrites ? Array.from(this._inFlightWrites) : [];
    await Promise.all([...started, ...inFlight]);
  }

  async setMany(entries) {
    const list = Array.isArray(entries) ? entries : Object.entries(entries || {});
    if (!list.length) return true;

    const db = await this._ensureDb();
    for (const [key, val] of list) {
      const prev = this._writeTimers.get(key);
      if (prev) {
        clearTimeout(prev);
        this._writeTimers.delete(key);
      }
      this._pendingWrites.delete(key);
      if (isChatChunkKey(key)) {
        this._recordChunkKeyInInventory(key);
        if (!db) this._chunkMemFallback.set(key, val);
        else this.cache.delete(key);
      } else if (isChatRecordKey(key)) {
        const s = extractChatRecordSummary(key, val);
        if (s) this.chatIndex.set(key, s);
        if (!db) this.cache.set(key, val);
        else this.cache.delete(key);
      } else {
        this.cache.set(key, val);
      }
    }

    if (db) {
      const BATCH_LIMIT = 64;
      let allOk = true;
      for (let offset = 0; offset < list.length; offset += BATCH_LIMIT) {
        const slice = list.slice(offset, offset + BATCH_LIMIT);
        const ok = await new Promise((resolve) => {
          try {
            const tx = db.transaction(STORE_NAME, 'readwrite');
            const store = tx.objectStore(STORE_NAME);
            for (const [key, val] of slice) {
              store.put(val, key);
            }
            tx.oncomplete = () => resolve(true);
            tx.onerror = () => {
              console.warn('[KvStore] IndexedDB batch put failed:', tx.error);
              resolve(false);
            };
            tx.onabort = () => {
              console.warn('[KvStore] IndexedDB batch put aborted:', tx.error);
              resolve(false);
            };
          } catch (err) {
            console.warn('[KvStore] IndexedDB batch put threw:', err);
            resolve(false);
          }
        });
        if (!ok) allOk = false;
      }
      if (allOk && hasUsableLocalStorage() && !this._customIdb) {
        for (const [key] of list) {
          try { localStorage.removeItem(key); } catch (_) {}
        }
      }
      if (allOk) return true;
    }

    const promises = list.map(([key, val]) => this._commitWrite(key, val));
    await Promise.all(promises);
    return true;
  }

  set(key, val, delayMs = 600) {
    if (isChatRecordKey(key)) {
      const s = extractChatRecordSummary(key, val);
      if (s) this.chatIndex.set(key, s);
    }
    this.cache.set(key, val);
    this._pendingWrites.set(key, val);
    const prev = this._writeTimers.get(key);
    if (prev) clearTimeout(prev);
    const timer = setTimeout(() => {
      this._writeTimers.delete(key);
      if (this._pendingWrites.has(key)) {
        const latest = this._pendingWrites.get(key);
        this._pendingWrites.delete(key);
        this._commitWrite(key, latest);
      }
    }, Math.max(0, Number(delayMs) || 600));
    this._writeTimers.set(key, timer);
  }

  delete(key) { return this.remove(key); }

  remove(key) {
    const k = String(key || '');
    const t = this._writeTimers.get(k);
    if (t) { clearTimeout(t); this._writeTimers.delete(k); }
    this._pendingWrites.delete(k);
    this.cache.delete(k);
    this.chatIndex.delete(k);
    this._chunkMemFallback.delete(k);
    if (this.db || this._idbAvailable) {
      const p = this._deleteDb(k);
      this._inFlightWrites = this._inFlightWrites || new Set();
      this._inFlightWrites.add(p);
      p.finally(() => this._inFlightWrites.delete(p));
    }
    if (isChatRecordKey(k)) {
      const cp = this.deletePrefixAsync(`${CHAT_CHUNK_PREFIX}${k}:`);
      this._inFlightWrites = this._inFlightWrites || new Set();
      this._inFlightWrites.add(cp);
      cp.finally(() => this._inFlightWrites.delete(cp));
    }
    if (hasUsableLocalStorage() && !this._customIdb) {
      try { localStorage.removeItem(k); } catch (_) {}
    }
  }

  keys() {
    return this.keysWithPrefix('');
  }

  keysWithPrefix(prefix) {
    const p = String(prefix ?? '');
    const allowChunks = p.startsWith(CHAT_CHUNK_PREFIX);
    const out = new Set();
    for (const k of this.cache.keys()) {
      if (!allowChunks && isChatChunkKey(k)) continue;
      if (!p || k.startsWith(p)) out.add(k);
    }
    for (const k of this.chatIndex.keys()) {
      if (!p || k.startsWith(p)) out.add(k);
    }
    if (allowChunks) {
      for (const k of this._chunkMemFallback.keys()) {
        if (k.startsWith(p)) out.add(k);
      }
    }
    if (hasUsableLocalStorage() && !this._customIdb) {
      for (let i = 0; i < localStorage.length; i++) {
        const k = localStorage.key(i);
        if (!k || (!allowChunks && isChatChunkKey(k))) continue;
        if (!p || k.startsWith(p)) out.add(k);
      }
    }
    return Array.from(out);
  }
}

export const kvStore = new PersistentKvStore();
if (typeof window !== 'undefined') {
  window.__dlKvStore = kvStore;
}
