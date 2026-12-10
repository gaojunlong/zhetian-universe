import { kvStore } from '../core/storage-idb.js?v=1.0.6';
import { DEFAULT_CARD_ID, getCardStoragePrefix } from '../core/card-manager.js?v=1.0.6';
import { POS_TO_TYPE, ROLE_NUM_TO_STR, toOfficialEntry } from './worldbook/entry-normalizer.js?v=1.0.6';
import { WorldbookMatcher } from './worldbook/matcher.js?v=1.0.6';
/**
 * 按需世界书引擎（精确对齐 JS-Slash-Runner 4.12.2 WorldbookEntry 类型规范）
 * - 主世界书「斗罗宇宙」常驻内存仅保留 369 KB 元数据索引，正文按分片懒加载
 * - 完整支持 strategy / position / recursion / effect 字段，兼容创意工坊安装与编辑模组
 */

const WB_STATE_PREFIX = 'dl_app_wb_state:';
const CUSTOM_BOOKS_KEY = 'dl_app_custom_worldbooks';
const CHAR_BINDING_KEY = 'dl_app_char_wb_binding';
const GLOBAL_BINDING_KEY = 'dl_app_global_wb_binding';
const CHAT_BINDING_PREFIX = 'dl_app_chat_wb:';
const MAX_CACHED_CHUNKS = 16;
const MAX_HYDRATED_BASE_CACHE = 4096;
const PRIMARY_OVERRIDE_KEY = 'dl_app_primary_wb_overrides';
const PRIMARY_EXTRA_KEY = 'dl_app_primary_wb_extra';
const PRIMARY_DELETED_KEY = 'dl_app_primary_wb_deleted';

const POS_TYPE_TO_ST_NUM = {
  before_character_definition: 0,
  after_character_definition: 1,
  before_author_note: 2,
  after_author_note: 3,
  at_depth: 4,
  before_example_messages: 5,
  after_example_messages: 6,
  outlet: 7,
};

class BoundedLruMap {
  constructor(maxSize = MAX_HYDRATED_BASE_CACHE) {
    this.maxSize = Math.max(1, Number(maxSize) || MAX_HYDRATED_BASE_CACHE);
    this._map = new Map();
  }

  get size() {
    return this._map.size;
  }

  has(key) {
    return this._map.has(key);
  }

  get(key) {
    if (!this._map.has(key)) return undefined;
    const val = this._map.get(key);
    this._map.delete(key);
    this._map.set(key, val);
    return val;
  }

  set(key, value) {
    if (this._map.has(key)) {
      this._map.delete(key);
    } else if (this._map.size >= this.maxSize) {
      const oldestKey = this._map.keys().next().value;
      if (oldestKey !== undefined) this._map.delete(oldestKey);
    }
    this._map.set(key, value);
    return this;
  }

  delete(key) {
    return this._map.delete(key);
  }

  clear() {
    this._map.clear();
  }

  keys() {
    return this._map.keys();
  }

  values() {
    return this._map.values();
  }

  entries() {
    return this._map.entries();
  }

  [Symbol.iterator]() {
    return this._map[Symbol.iterator]();
  }
}

export class LazyWorldbookEngine {
  constructor({ metaUrl = './data/wb_meta.json', chunkBaseUrl = './data/wb_chunks', cardId = DEFAULT_CARD_ID, inMemoryBook = null, maxHydratedBaseCache = MAX_HYDRATED_BASE_CACHE } = {}) {
    this.metaUrl = metaUrl;
    this.chunkBaseUrl = chunkBaseUrl;
    this.cardId = cardId || DEFAULT_CARD_ID;
    this._ns = getCardStoragePrefix(this.cardId);
    this.inMemoryBook = inMemoryBook;
    this._inMemoryContents = new Map();
    this.bookName = '斗罗宇宙';
    this.chunkSize = 50;
    this.baseEntries = [];
    this.enabledOverrides = new Map();
    this.primaryExtraEntries = [];
    this.primaryDeletedUids = new Set();
    this.customBooks = new Map();
    this.binding = { primary: '斗罗宇宙', additional: [] };
    this.globalBooks = [];
    this.chunkCache = new Map();
    this.chunkPromises = new Map();
    this._matcher = new WorldbookMatcher();
    this._regexCache = this._matcher._regexCache;
    this.initvarContentCache = new Map();
    this._hydratedBaseContent = new BoundedLruMap(maxHydratedBaseCache);
    this._officialBaseCache = new Map();
    this.primaryOverrides = new Map(); // uid -> partial override { name, content, keys, constant, position, insertion_order, depth, extra }
    this._baseByUid = new Map();
    this.currentChatId = 'default';
  }

  _getChunkId(entry) {
    if (entry && Number.isInteger(entry.chunk)) return entry.chunk;
    return Math.floor(Number(entry?.uid ?? 0) / this.chunkSize);
  }

  _normalizeCustomEntries(entries = []) {
    const list = Array.isArray(entries) ? entries : [];
    let maxUid = list.reduce(
      (m, e) => (e && e.uid != null && e.uid !== '' && Number.isFinite(Number(e.uid)) ? Math.max(m, Number(e.uid)) : m),
      -1
    );
    return list.map((e) => {
      const hasUid = e && e.uid != null && e.uid !== '' && Number.isFinite(Number(e.uid));
      const resolvedUid = hasUid ? Number(e.uid) : ++maxUid;
      return toOfficialEntry({ ...(e || {}), uid: resolvedUid });
    });
  }

  async init() {
    this.bookVersion = '';
    this.legacyUidMap = null;
    if (this.inMemoryBook && typeof this.inMemoryBook === 'object') {
      this.bookName = this.inMemoryBook.name || '角色世界书';
      this.bookVersion = String(this.inMemoryBook.bookVersion || '');
      this.legacyUidMap = this.inMemoryBook.legacyUidMap || null;
      this.chunkSize = 50;
      const entries = Array.isArray(this.inMemoryBook.entries) ? this.inMemoryBook.entries : [];
      this.baseEntries = entries;
      this._inMemoryContents.clear();
      for (const e of entries) {
        this._inMemoryContents.set(Number(e.uid), String(e.content ?? ''));
      }
    } else {
      const res = await fetch(this.metaUrl);
      if (!res.ok) throw new Error(`Failed to load ${this.metaUrl}: ${res.status}`);
      const meta = await res.json();
      this.bookName = meta.bookName || '斗罗宇宙';
      this.bookVersion = String(meta.bookVersion || '');
      this.legacyUidMap = meta.legacyUidMap || null;
      this.chunkSize = meta.chunkSize || 50;
      this.baseEntries = meta.entries || [];
    }
    this._baseByUid = new Map((this.baseEntries || []).map((e) => [Number(e.uid), e]));
    this.binding = { primary: this.bookName, additional: [] };
    this._migrateLegacyBookUidsIfNeeded();
    this._loadCustomBooks();
    this._loadPrimaryOverrides();
    this._loadPrimaryMutations();
    this._loadBinding();
    this.loadChatOverrides(this.currentChatId);
    // 并行预加载 [initvar] 条目正文，确保 MVU 启动时可立即初始化 0 楼变量
    const initvarEntries = this.baseEntries.filter((e) => /\[initvar\]/i.test(e.comment || e.name || ''));
    await Promise.all(initvarEntries.map(async (e) => {
      const c = await this.getContentByUid(e.uid);
      this.initvarContentCache.set(e.uid, c);
    }));
  }

  _loadCustomBooks() {
    try {
      const obj = kvStore.getSync(CUSTOM_BOOKS_KEY, null);
      if (obj && typeof obj === 'object') {
        for (const [k, v] of Object.entries(obj)) {
          if (Array.isArray(v)) this.customBooks.set(k, v.map((e) => toOfficialEntry(e)));
        }
      }
      const gIdb = kvStore.getSync(GLOBAL_BINDING_KEY, null);
      if (Array.isArray(gIdb)) {
        this.globalBooks = gIdb;
      } else {
        const gRaw = localStorage.getItem(GLOBAL_BINDING_KEY);
        if (gRaw) {
          this.globalBooks = JSON.parse(gRaw);
          kvStore.set(GLOBAL_BINDING_KEY, this.globalBooks);
        }
      }
    } catch (err) {
      console.warn('[Worldbook] failed to load custom books:', err);
    }
  }

  _saveCustomBooks() {
    try {
      const obj = {};
      for (const [k, v] of this.customBooks.entries()) obj[k] = v;
      kvStore.set(CUSTOM_BOOKS_KEY, obj);
    } catch (err) {
      console.warn('[Worldbook] failed to save custom books:', err);
    }
  }

  _loadBinding() {
    try {
      const raw = localStorage.getItem(this._ns + CHAR_BINDING_KEY);
      if (raw) {
        const parsed = JSON.parse(raw);
        if (parsed && typeof parsed === 'object') {
          this.binding = {
            primary: parsed.primary ?? this.bookName,
            additional: Array.isArray(parsed.additional) ? parsed.additional : [],
          };
        }
      }
    } catch (_) {}
  }

  _saveBinding() {
    try {
      localStorage.setItem(this._ns + CHAR_BINDING_KEY, JSON.stringify(this.binding));
    } catch (_) {}
  }

  setChatId(chatId) {
    this.currentChatId = String(chatId || 'default');
    this.loadChatOverrides(this.currentChatId);

  }

  loadChatOverrides(chatId) {
    this._officialBaseCache?.clear?.();
    this.enabledOverrides.clear();
    try {
      const raw = localStorage.getItem(this._ns + WB_STATE_PREFIX + chatId);
      if (raw) {
        const obj = JSON.parse(raw);
        for (const [k, v] of Object.entries(obj)) {
          this.enabledOverrides.set(Number(k), Boolean(v));
        }
      }
    } catch (_) {}
  }

  saveChatOverrides() {
    this._officialBaseCache?.clear?.();
    const obj = {};
    for (const [k, v] of this.enabledOverrides.entries()) obj[k] = v;
    try {
      localStorage.setItem(this._ns + WB_STATE_PREFIX + this.currentChatId, JSON.stringify(obj));
    } catch (_) {}
  }

  isEntryEnabled(entry) {
    return this.enabledOverrides.has(entry.uid)
      ? this.enabledOverrides.get(entry.uid)
      : Boolean(entry.enabled);
  }

  getGlobalWorldbookNames() {
    return [...this.globalBooks];
  }

  rebindGlobalWorldbooks(names = []) {
    this.globalBooks = Array.isArray(names) ? [...names] : [];
    kvStore.set(GLOBAL_BINDING_KEY, this.globalBooks);
    try {
      localStorage.setItem(GLOBAL_BINDING_KEY, JSON.stringify(this.globalBooks));
    } catch (_) {}
  }

  getChatWorldbookName() {
    try {
      return localStorage.getItem(this._ns + CHAT_BINDING_PREFIX + this.currentChatId) || null;
    } catch (_) {
      return null;
    }
  }

  rebindChatWorldbook(name) {
    try {
      if (name) localStorage.setItem(this._ns + CHAT_BINDING_PREFIX + this.currentChatId, String(name));
      else localStorage.removeItem(this._ns + CHAT_BINDING_PREFIX + this.currentChatId);
    } catch (_) {}
  }

  getCharWorldbookNames() {
    return {
      primary: this.binding.primary,
      additional: [...this.binding.additional],
    };
  }

  rebindCharWorldbooks(books) {
    if (!books || typeof books !== 'object') return this.getCharWorldbookNames();
    this.binding = {
      primary: books.primary ?? this.bookName,
      additional: Array.isArray(books.additional) ? [...books.additional] : [],
    };
    this._saveBinding();
    return this.getCharWorldbookNames();
  }


  _migrateLegacyBookUidsIfNeeded() {
    if (!this.bookVersion) return false;
    const verKey = this._ns + 'dl_app_wb_book_ver';
    let prevVer = '';
    try {
      prevVer = localStorage.getItem(verKey) || '';
    } catch (_) {
      return false;
    }
    if (prevVer === this.bookVersion) return false;

    const uidMap = this.legacyUidMap;
    let migratedAny = false;
    if (uidMap && typeof uidMap === 'object' && Object.keys(uidMap).length > 0) {
      const mapUid = (rawKey) => {
        const k = String(rawKey);
        return Object.prototype.hasOwnProperty.call(uidMap, k) ? Number(uidMap[k]) : Number(rawKey);
      };
      // 1. 迁移当前角色卡下所有历史存档的条目开关状态 (dl_app_wb_state:<chatId>)
      try {
        const statePrefix = this._ns + WB_STATE_PREFIX;
        const matchedStateKeys = [];
        for (let i = 0; i < localStorage.length; i++) {
          const k = localStorage.key(i);
          if (k && k.startsWith(statePrefix)) matchedStateKeys.push(k);
        }
        for (const sKey of matchedStateKeys) {
          try {
            const rawObj = JSON.parse(localStorage.getItem(sKey) || '{}');
            if (!rawObj || typeof rawObj !== 'object') continue;
            const remapped = {};
            let changed = false;
            for (const [oldU, val] of Object.entries(rawObj)) {
              const newU = mapUid(oldU);
              if (newU !== Number(oldU)) changed = true;
              remapped[newU] = Boolean(val);
            }
            if (changed) {
              localStorage.setItem(sKey, JSON.stringify(remapped));
              migratedAny = true;
            }
          } catch (_) {}
        }
      } catch (_) {}

      // 2. 迁移主世界书字段级覆盖 (dl_app_primary_wb_overrides)
      try {
        const ovKey = this._ns + PRIMARY_OVERRIDE_KEY;
        const rawOv = kvStore.getSync(ovKey, null);
        if (rawOv && typeof rawOv === 'object') {
          const nextOv = {};
          let changed = false;
          for (const [oldU, val] of Object.entries(rawOv)) {
            if (!val || typeof val !== 'object') continue;
            const newU = mapUid(oldU);
            if (newU !== Number(oldU)) changed = true;
            nextOv[newU] = val;
          }
          if (changed) {
            kvStore.set(ovKey, nextOv);
            migratedAny = true;
          }
        }
      } catch (_) {}

      // 3. 迁移主世界书已删除条目集合 (dl_app_primary_wb_deleted)
      try {
        const delKey = this._ns + PRIMARY_DELETED_KEY;
        const rawDel = kvStore.getSync(delKey, null);
        if (Array.isArray(rawDel) && rawDel.length > 0) {
          const nextDel = rawDel.map((u) => mapUid(u));
          kvStore.set(delKey, Array.from(new Set(nextDel)));
          migratedAny = true;
        }
      } catch (_) {}
    }

    try {
      localStorage.setItem(verKey, this.bookVersion);
    } catch (_) {}
    if (migratedAny) {
      globalThis.__dlLogger?.audit?.('Worldbook', `migrated legacy UIDs to v${this.bookVersion} for card=${this.cardId}`);
    }
    return migratedAny;
  }

  _loadPrimaryOverrides() {
    this.primaryOverrides.clear();
    let healed = false;
    const baseByUid = new Map((this.baseEntries || []).map((e) => [Number(e.uid), e]));
    try {
      const obj = kvStore.getSync(this._ns + PRIMARY_OVERRIDE_KEY, null);
      if (obj && typeof obj === 'object') {
        for (const [k, v] of Object.entries(obj)) {
          if (!v || typeof v !== 'object') continue;
          const uid = Number(k);
          const base = baseByUid.get(uid);
          const cleaned = { ...v };
          // 自愈旧版无 uid 新增条目误撞 uid:0 覆盖 [initvar] 的历史损坏存档
          if (base && /\[initvar\]/i.test(base.comment || base.name || '') && cleaned.name === '[Re:0] 初始人物设定') {
            healed = true;
            continue;
          }
          // 自愈旧版存档残留的错误防递归覆盖（旧版 wb_meta 尚未含防递归字段时写下的 false）
          if (base && (base.exclude_recursion || base.excludeRecursion) && cleaned.exclude_recursion === false) {
            delete cleaned.exclude_recursion;
            healed = true;
          }
          if (base && (base.prevent_recursion || base.preventRecursion) && cleaned.prevent_recursion === false) {
            delete cleaned.prevent_recursion;
            healed = true;
          }
          // 自愈旧版拆包丢失 extensions.position=4 导致历史覆盖残留 after_character_definition 的问题
          const baseRawPos = base?.extensions?.position ?? base?.position;
          if (
            base
            && (baseRawPos === 4 || baseRawPos === 'at_depth')
            && cleaned.position === 'after_character_definition'
            && cleaned.content === undefined
          ) {
            delete cleaned.position;
            if (cleaned.depth === 4) delete cleaned.depth;
            healed = true;
          }
          if (Object.keys(cleaned).length > 0) {
            this.primaryOverrides.set(uid, cleaned);
          } else {
            healed = true;
          }
        }
      }
    } catch (_) {}
    if (healed) {
      this._officialBaseCache?.clear?.();
      this._savePrimaryOverrides();
    }
  }

  _savePrimaryOverrides() {
    this._officialBaseCache?.clear?.();
    try {
      const obj = {};
      for (const [k, v] of this.primaryOverrides.entries()) obj[k] = v;
      kvStore.set(this._ns + PRIMARY_OVERRIDE_KEY, obj);
    } catch (err) {
      console.warn('[Worldbook] save primary overrides failed:', err);
    }
  }

  _loadPrimaryMutations() {
    try {
      const arrExtra = kvStore.getSync(this._ns + PRIMARY_EXTRA_KEY, null);
      if (Array.isArray(arrExtra)) this.primaryExtraEntries = arrExtra.map((e) => toOfficialEntry(e));
      const arrDel = kvStore.getSync(this._ns + PRIMARY_DELETED_KEY, null);
      if (Array.isArray(arrDel)) this.primaryDeletedUids = new Set(arrDel.map(Number));
    } catch (_) {}
  }

  getPrimaryMutationSummary() {
    const overrideCount = this.primaryOverrides?.size || 0;
    const extraCount = Array.isArray(this.primaryExtraEntries) ? this.primaryExtraEntries.length : 0;
    const deletedCount = this.primaryDeletedUids?.size || 0;
    const toggleCount = this.enabledOverrides?.size || 0;
    return {
      overrideCount,
      extraCount,
      deletedCount,
      toggleCount,
      total: overrideCount + extraCount + deletedCount + toggleCount,
    };
  }

  async resetPrimaryEntryToDefault(uid) {
    const numUid = Number(uid);
    if (!Number.isFinite(numUid) || !this._baseByUid?.has(numUid)) return false;
    const hadOverride = this.primaryOverrides.delete(numUid);
    const hadDeleted = this.primaryDeletedUids.delete(numUid);
    const hadToggle = this.enabledOverrides.delete(numUid);
    if (!hadOverride && !hadDeleted && !hadToggle) return false;
    this._officialBaseCache?.clear?.();
    this._hydratedBaseContent?.delete?.(numUid);
    if (hadOverride) this._savePrimaryOverrides();
    if (hadDeleted) this._savePrimaryMutations();
    if (hadToggle) this.saveChatOverrides();
    const baseEntry = this._baseByUid.get(numUid);
    if (baseEntry && /\[initvar\]/i.test(baseEntry.comment || baseEntry.name || '')) {
      try {
        const cleanContent = await this.getContentByUid(numUid);
        this.initvarContentCache.set(numUid, cleanContent);
      } catch (_) {}
    }
    try { await kvStore.flush?.(); } catch (_) {}
    return true;
  }

  async resetPrimaryWorldbookToDefault({ resetChatToggles = true } = {}) {
    const summary = this.getPrimaryMutationSummary();
    this.primaryOverrides.clear();
    this.primaryExtraEntries = [];
    this.primaryDeletedUids.clear();
    this._officialBaseCache?.clear?.();
    this._hydratedBaseContent?.clear?.();
    this.initvarContentCache?.clear?.();
    try {
      kvStore.remove(this._ns + PRIMARY_OVERRIDE_KEY);
      kvStore.remove(this._ns + PRIMARY_EXTRA_KEY);
      kvStore.remove(this._ns + PRIMARY_DELETED_KEY);
    } catch (_) {}
    if (resetChatToggles) {
      this.enabledOverrides.clear();
      try {
        localStorage.removeItem(this._ns + WB_STATE_PREFIX + this.currentChatId);
      } catch (_) {}
    }
    const initvarEntries = (this.baseEntries || []).filter((e) => /\[initvar\]/i.test(e.comment || e.name || ''));
    await Promise.all(initvarEntries.map(async (e) => {
      try {
        const c = await this.getContentByUid(e.uid);
        this.initvarContentCache.set(e.uid, c);
      } catch (_) {}
    }));
    try { await kvStore.flush?.(); } catch (_) {}
    return summary;
  }

  _savePrimaryMutations() {
    this._officialBaseCache?.clear?.();
    try {
      kvStore.set(this._ns + PRIMARY_EXTRA_KEY, this.primaryExtraEntries);
      kvStore.set(this._ns + PRIMARY_DELETED_KEY, Array.from(this.primaryDeletedUids));
    } catch (err) {
      console.warn('[Worldbook] save primary mutations failed:', err);
    }
  }

  async getEntryFull(bookName, uid) {
    const name = bookName || this.bookName;
    const numUid = Number(uid);
    if (name !== this.bookName) {
      const list = this.customBooks.get(name) || [];
      return list.find((e) => Number(e.uid) === numUid) || null;
    }
    const extra = this.primaryExtraEntries.find((e) => Number(e.uid) === numUid);
    if (extra) return toOfficialEntry(extra);
    const base = this.baseEntries.find((e) => Number(e.uid) === numUid);
    if (!base) return null;
    const ov = this.primaryOverrides.get(numUid) || {};
    const content = ov.content !== undefined ? ov.content : await this.getContentByUid(numUid);
    const mergedRaw = {
      ...base,
      comment: ov.name ?? base.comment,
      name: ov.name ?? base.name,
      keys: ov.keys ?? base.keys,
      constant: ov.constant !== undefined ? ov.constant : base.constant,
      position: ov.position ?? base.position,
      insertion_order: ov.insertion_order !== undefined ? ov.insertion_order : base.insertion_order,
      depth: ov.depth !== undefined ? ov.depth : base.depth,
    };
    return toOfficialEntry(mergedRaw, this.isEntryEnabled(base), content);
  }

  async saveEntryEdit(bookName, uid, patch) {
    const name = bookName || this.bookName;
    const numUid = Number(uid);
    if (name !== this.bookName) {
      const list = this.customBooks.get(name) || [];
      const next = list.map((e) => {
        if (Number(e.uid) !== numUid) return e;
        return toOfficialEntry({
          ...e,
          name: patch.name ?? e.name,
          comment: patch.name ?? e.name,
          enabled: patch.enabled !== undefined ? Boolean(patch.enabled) : e.enabled,
          content: patch.content !== undefined ? patch.content : e.content,
          strategy: {
            ...e.strategy,
            type: patch.constant !== undefined ? (patch.constant ? 'constant' : 'selective') : (e.strategy?.type || 'selective'),
            keys: patch.keys ?? e.strategy?.keys ?? [],
          },
          position: {
            ...e.position,
            type: patch.positionType ?? e.position?.type ?? 'before_character_definition',
            order: patch.order !== undefined ? Number(patch.order) : (e.position?.order ?? 100),
            depth: patch.depth !== undefined ? Number(patch.depth) : (e.position?.depth ?? 4),
          },
        });
      });
      this.customBooks.set(name, next);
      this._saveCustomBooks();
      return true;
    }

    const extraIdx = this.primaryExtraEntries.findIndex((e) => Number(e.uid) === numUid);
    if (extraIdx !== -1) {
      const e = this.primaryExtraEntries[extraIdx];
      this.primaryExtraEntries[extraIdx] = toOfficialEntry({
        ...e,
        name: patch.name ?? e.name,
        enabled: patch.enabled !== undefined ? Boolean(patch.enabled) : e.enabled,
        content: patch.content !== undefined ? patch.content : e.content,
        strategy: { ...e.strategy, type: patch.constant !== undefined ? (patch.constant ? 'constant' : 'selective') : (e.strategy?.type || 'selective'), keys: patch.keys ?? e.strategy?.keys ?? [] },
        position: { ...e.position, type: patch.positionType ?? e.position?.type, order: Number(patch.order ?? e.position?.order ?? 100), depth: Number(patch.depth ?? e.position?.depth ?? 4) },
      });
      this._savePrimaryMutations();
      return true;
    }

    const base = this.baseEntries.find((e) => Number(e.uid) === numUid);
    if (!base) return false;
    if (patch.enabled !== undefined) {
      if (Boolean(patch.enabled) === Boolean(base.enabled)) this.enabledOverrides.delete(numUid);
      else this.enabledOverrides.set(numUid, Boolean(patch.enabled));
      this.saveChatOverrides();
    }
    const prevOv = this.primaryOverrides.get(numUid) || {};
    this.primaryOverrides.set(numUid, {
      ...prevOv,
      name: patch.name ?? prevOv.name ?? base.comment,
      content: patch.content !== undefined ? patch.content : prevOv.content,
      keys: patch.keys ?? prevOv.keys ?? base.keys,
      constant: patch.constant !== undefined ? Boolean(patch.constant) : (prevOv.constant ?? base.constant),
      position: patch.positionType ?? prevOv.position ?? base.position,
      insertion_order: patch.order !== undefined ? Number(patch.order) : (prevOv.insertion_order ?? base.insertion_order),
      depth: patch.depth !== undefined ? Number(patch.depth) : (prevOv.depth ?? base.depth),
    });
    if (patch.content !== undefined && this.initvarContentCache.has(numUid)) {
      this.initvarContentCache.set(numUid, patch.content);
    }
    this._savePrimaryOverrides();
    return true;
  }

  getStats() {
    let total = this.baseEntries.length - this.primaryDeletedUids.size + this.primaryExtraEntries.length;
    for (const list of this.customBooks.values()) {
      total += Array.isArray(list) ? list.length : 0;
    }
    return {
      bookCount: 1 + this.customBooks.size,
      totalEntries: total,
    };
  }

  getWorldbookNames() {
    return [...new Set([this.bookName, ...this.customBooks.keys()])];
  }

  createWorldbook(name, entries = []) {
    const key = String(name || '').trim();
    if (!key || key === this.bookName || this.customBooks.has(key)) return false;
    this.customBooks.set(key, this._normalizeCustomEntries(entries));
    this._saveCustomBooks();
    return true;
  }

  createOrReplaceWorldbook(name, entries = []) {
    const key = String(name || '').trim();
    if (!key || key === this.bookName) return false;
    this.customBooks.set(key, this._normalizeCustomEntries(entries));
    this._saveCustomBooks();
    return true;
  }

  deleteWorldbook(name) {
    const key = String(name || '').trim();
    if (!key || key === this.bookName) return false;
    const ok = this.customBooks.delete(key);
    if (ok) {
      this.binding.additional = this.binding.additional.filter((n) => n !== key);
      this._saveBinding();
      this._saveCustomBooks();
    }
    return ok;
  }

  _getMergedBaseRaw(e) {
    const ov = this.primaryOverrides.get(e.uid);
    if (!ov) return e;
    return {
      ...e,
      name: ov.name ?? e.name,
      comment: ov.name ?? e.comment,
      keys: ov.keys ?? e.keys,
      secondary_keys: ov.secondary_keys ?? e.secondary_keys,
      selectiveLogic: ov.selectiveLogic ?? e.selectiveLogic,
      constant: ov.constant !== undefined ? ov.constant : e.constant,
      position: ov.position ?? e.position,
      role: ov.role ?? e.role,
      insertion_order: ov.insertion_order !== undefined ? ov.insertion_order : e.insertion_order,
      depth: ov.depth !== undefined ? ov.depth : e.depth,
      probability: ov.probability !== undefined ? ov.probability : e.probability,
      use_regex: ov.use_regex !== undefined ? ov.use_regex : e.use_regex,
      exclude_recursion: ov.exclude_recursion !== undefined ? ov.exclude_recursion : e.exclude_recursion,
      prevent_recursion: ov.prevent_recursion !== undefined ? ov.prevent_recursion : e.prevent_recursion,
      extra: ov.extra ?? e.extra,
    };
  }

  getWorldbookList(bookName = this.bookName) {
    const name = bookName || this.bookName;
    if (name !== this.bookName) {
      return (this.customBooks.get(name) || []).map((e) => toOfficialEntry(e));
    }
    const base = this.baseEntries
      .filter((e) => !this.primaryDeletedUids.has(e.uid))
      .map((e) => {
        const ov = this.primaryOverrides.get(e.uid);
        const merged = this._getMergedBaseRaw(e);
        const content = ov?.content !== undefined
          ? ov.content
          : (this.initvarContentCache.has(e.uid)
            ? (this.initvarContentCache.get(e.uid) || '')
            : (this._hydratedBaseContent.has(e.uid)
              ? (this._hydratedBaseContent.get(e.uid) || '')
              : (this.inMemoryBook ? (this._inMemoryContents.get(Number(e.uid)) || '') : '')));
        const entry = toOfficialEntry(merged, this.isEntryEnabled(e), content);
        entry.comment = entry.name;
        return entry;
      });
    return [...base, ...this.primaryExtraEntries.map((e) => toOfficialEntry(e))];
  }

  async getWorldbookListHydrated(bookName = this.bookName) {
    const name = bookName || this.bookName;
    if (name !== this.bookName) {
      return (this.customBooks.get(name) || []).map((e) => toOfficialEntry(e));
    }
    const neededChunks = new Set();
    if (!this.inMemoryBook) {
      for (const e of this.baseEntries) {
        if (this.primaryDeletedUids.has(e.uid)) continue;
        const ov = this.primaryOverrides.get(e.uid);
        if (ov?.content === undefined && !this.initvarContentCache.has(e.uid) && !this._hydratedBaseContent.has(e.uid)) {
          neededChunks.add(this._getChunkId(e));
        }
      }
    }
    const chunkMap = new Map();
    if (neededChunks.size > 0) {
      await Promise.all(Array.from(neededChunks).map(async (cid) => {
        chunkMap.set(cid, await this._loadChunk(cid));
      }));
    }
    const base = this.baseEntries
      .filter((e) => !this.primaryDeletedUids.has(e.uid))
      .map((e) => {
        const ov = this.primaryOverrides.get(e.uid);
        const merged = this._getMergedBaseRaw(e);
        let content;
        if (ov?.content !== undefined) {
          content = ov.content;
        } else if (this.initvarContentCache.has(e.uid)) {
          content = this.initvarContentCache.get(e.uid) || '';
        } else if (this.inMemoryBook) {
          content = this._inMemoryContents.get(Number(e.uid)) || '';
          this._hydratedBaseContent.set(e.uid, content);
        } else if (this._hydratedBaseContent.has(e.uid)) {
          content = this._hydratedBaseContent.get(e.uid) || '';
        } else {
          const cid = this._getChunkId(e);
          const ch = chunkMap.get(cid) || {};
          content = ch[String(e.uid)] || '';
          this._hydratedBaseContent.set(e.uid, content);
        }
        const entry = toOfficialEntry(merged, this.isEntryEnabled(e), content);
        entry.comment = entry.name;
        return entry;
      });
    return [...base, ...this.primaryExtraEntries.map((e) => toOfficialEntry(e))];
  }

  async replaceWorldbook(bookName, entries = []) {
    return this.updateWorldbookWith(bookName, () => entries);
  }

  async updateWorldbookWith(bookName, updater) {
    const name = bookName || this.bookName;
    if (typeof updater !== 'function') return this.getWorldbookList(name);

    if (name !== this.bookName) {
      const current = this.getWorldbookList(name);
      const updated = await updater(current);
      if (Array.isArray(updated)) {
        const normalized = this._normalizeCustomEntries(updated);
        const prevList = this.customBooks.get(name) || [];
        if (normalized.length !== prevList.length || JSON.stringify(normalized) !== JSON.stringify(prevList)) {
          this.customBooks.set(name, normalized);
          this._saveCustomBooks();
          globalThis.__dlLogger?.audit?.("ScriptWrite", `updateWorldbook book="${name}" (custom) before=${current.length} after=${normalized.length}`);
        }
      }
      return this.getWorldbookList(name);
    }

    const currentList = await this.getWorldbookListHydrated(name);
    const updatedList = await updater(currentList);
    if (!Array.isArray(updatedList)) return currentList;

    const baseMap = new Map(this.baseEntries.map((e) => [Number(e.uid), e]));
    const keptBaseUids = new Set();
    const nextExtra = [];
    let overridesDirty = false;
    let enabledDirty = false;
    let deletedDirty = false;
    let maxUid = 0;
    for (const e of this.baseEntries) maxUid = Math.max(maxUid, Number(e.uid) || 0);
    for (const e of this.primaryExtraEntries) maxUid = Math.max(maxUid, Number(e.uid) || 0);
    for (const rawItem of updatedList) {
      if (rawItem && rawItem.uid != null && rawItem.uid !== '' && Number.isFinite(Number(rawItem.uid))) {
        maxUid = Math.max(maxUid, Number(rawItem.uid));
      }
    }

    const arrEq = (a, b) => {
      const aa = Array.isArray(a) ? a : [];
      const bb = Array.isArray(b) ? b : [];
      if (aa.length !== bb.length) return false;
      for (let i = 0; i < aa.length; i++) if (aa[i] !== bb[i]) return false;
      return true;
    };

    for (const rawItem of updatedList) {
      if (!rawItem || typeof rawItem !== 'object') continue;
      const hasExplicitUid = rawItem.uid != null && rawItem.uid !== '' && Number.isFinite(Number(rawItem.uid));
      if (!hasExplicitUid) {
        nextExtra.push(toOfficialEntry({ ...rawItem, uid: ++maxUid }));
        continue;
      }
      const item = toOfficialEntry(rawItem);
      const uid = Number(item.uid);
      if (baseMap.has(uid) && !keptBaseUids.has(uid)) {
        keptBaseUids.add(uid);
        if (this.primaryDeletedUids.delete(uid)) deletedDirty = true;
        const base = baseMap.get(uid);
        const baseOfficial = toOfficialEntry(base, base.enabled, '');
        const nextEnabled = Boolean(item.enabled);
        if (Boolean(base.enabled) === nextEnabled) {
          if (this.enabledOverrides.delete(uid)) enabledDirty = true;
        } else if (this.enabledOverrides.get(uid) !== nextEnabled) {
          this.enabledOverrides.set(uid, nextEnabled);
          enabledDirty = true;
        }

        const prevOv = this.primaryOverrides.get(uid) || {};
        const nextOv = { ...prevOv };
        let changed = false;

        if (item.name !== baseOfficial.name) {
          nextOv.name = item.name;
          changed = true;
        } else {
          delete nextOv.name;
        }

        // 未懒加载正文的基础条目在 getWorldbookList 中 content 为空串；仅在显式提供正文或修改已有覆盖时写入
        const nextContent = typeof item.content === 'string' ? item.content : '';
        let baseContent;
        if (this.initvarContentCache.has(uid)) {
          baseContent = this.initvarContentCache.get(uid) || '';
        } else if (this._hydratedBaseContent.has(uid)) {
          baseContent = this._hydratedBaseContent.get(uid) || '';
        } else if (nextContent !== '' || prevOv.content !== undefined) {
          baseContent = await this.getContentByUid(uid);
          this._hydratedBaseContent.set(uid, baseContent);
        } else {
          baseContent = '';
        }
        if (prevOv.content !== undefined) {
          if (nextContent !== prevOv.content) {
            if (baseContent && nextContent === baseContent) {
              delete nextOv.content;
            } else {
              nextOv.content = nextContent;
            }
            changed = true;
          }
        } else if (nextContent !== '' && nextContent !== baseContent) {
          nextOv.content = nextContent;
          changed = true;
        }

        if (!arrEq(item.strategy?.keys, baseOfficial.strategy?.keys)) {
          nextOv.keys = [...(item.strategy?.keys || [])];
          changed = true;
        } else {
          delete nextOv.keys;
        }

        if (!arrEq(item.strategy?.keys_secondary?.keys, baseOfficial.strategy?.keys_secondary?.keys)) {
          nextOv.secondary_keys = [...(item.strategy?.keys_secondary?.keys || [])];
          changed = true;
        } else {
          delete nextOv.secondary_keys;
        }

        if ((item.strategy?.keys_secondary?.logic || 'and_any') !== (baseOfficial.strategy?.keys_secondary?.logic || 'and_any')) {
          nextOv.selectiveLogic = item.strategy.keys_secondary.logic;
          changed = true;
        } else {
          delete nextOv.selectiveLogic;
        }

        const nextConst = item.strategy?.type === 'constant';
        if (nextConst !== (baseOfficial.strategy?.type === 'constant')) {
          nextOv.constant = nextConst;
          changed = true;
        } else {
          delete nextOv.constant;
        }

        if (item.position?.type && item.position.type !== baseOfficial.position?.type) {
          nextOv.position = item.position.type;
          changed = true;
        } else {
          delete nextOv.position;
        }

        if (item.position?.role && item.position.role !== baseOfficial.position?.role) {
          nextOv.role = item.position.role;
          changed = true;
        } else {
          delete nextOv.role;
        }

        if (Number(item.position?.order ?? 100) !== Number(baseOfficial.position?.order ?? 100)) {
          nextOv.insertion_order = Number(item.position?.order ?? 100);
          changed = true;
        } else {
          delete nextOv.insertion_order;
        }

        if (Number(item.position?.depth ?? 4) !== Number(baseOfficial.position?.depth ?? 4)) {
          nextOv.depth = Number(item.position?.depth ?? 4);
          changed = true;
        } else {
          delete nextOv.depth;
        }

        if (Number(item.probability ?? 100) !== Number(baseOfficial.probability ?? 100)) {
          nextOv.probability = Number(item.probability ?? 100);
          changed = true;
        } else {
          delete nextOv.probability;
        }

        if (Boolean(item.strategy?.use_regex) !== Boolean(baseOfficial.strategy?.use_regex)) {
          nextOv.use_regex = Boolean(item.strategy?.use_regex);
          changed = true;
        } else {
          delete nextOv.use_regex;
        }

        if (Boolean(item.recursion?.prevent_incoming) !== Boolean(baseOfficial.recursion?.prevent_incoming)) {
          nextOv.exclude_recursion = Boolean(item.recursion?.prevent_incoming);
          changed = true;
        } else {
          delete nextOv.exclude_recursion;
        }

        if (Boolean(item.recursion?.prevent_outgoing) !== Boolean(baseOfficial.recursion?.prevent_outgoing)) {
          nextOv.prevent_recursion = Boolean(item.recursion?.prevent_outgoing);
          changed = true;
        } else {
          delete nextOv.prevent_recursion;
        }

        const nextExtraObj = (item.extra && typeof item.extra === 'object' && !Array.isArray(item.extra)) ? item.extra : {};
        const baseExtraObj = (baseOfficial.extra && typeof baseOfficial.extra === 'object' && !Array.isArray(baseOfficial.extra)) ? baseOfficial.extra : {};
        if (JSON.stringify(nextExtraObj) !== JSON.stringify(baseExtraObj)) {
          nextOv.extra = JSON.parse(JSON.stringify(nextExtraObj));
          changed = true;
        } else {
          delete nextOv.extra;
        }

        if (Object.keys(nextOv).length > 0) {
          const prevHas = this.primaryOverrides.has(uid);
          const ovDiff = !prevHas || JSON.stringify(prevOv) !== JSON.stringify(nextOv);
          if (ovDiff) {
            this.primaryOverrides.set(uid, nextOv);
            if (nextOv.content !== undefined && this.initvarContentCache.has(uid)) {
              this.initvarContentCache.set(uid, nextOv.content);
            }
            overridesDirty = true;
          }
        } else if (this.primaryOverrides.has(uid)) {
          this.primaryOverrides.delete(uid);
          overridesDirty = true;
        }
      } else if (baseMap.has(uid)) {
        nextExtra.push(toOfficialEntry({ ...item, uid: ++maxUid }));
      } else {
        nextExtra.push(item);
      }
    }

    // 若 updater 从主世界书中移除了某些基础条目，将其记入 primaryDeletedUids
    for (const cur of currentList) {
      const uid = Number(cur.uid);
      if (baseMap.has(uid) && !keptBaseUids.has(uid) && !this.primaryDeletedUids.has(uid)) {
        this.primaryDeletedUids.add(uid);
        deletedDirty = true;
      }
    }

    const extraDirty = nextExtra.length !== this.primaryExtraEntries.length
      || (nextExtra.length > 0 && JSON.stringify(nextExtra) !== JSON.stringify(this.primaryExtraEntries));
    if (extraDirty) {
      this.primaryExtraEntries = nextExtra;
    }
    if (overridesDirty) this._savePrimaryOverrides();
    if (extraDirty || deletedDirty) this._savePrimaryMutations();
    if (enabledDirty) this.saveChatOverrides();
    if (overridesDirty || extraDirty || deletedDirty || enabledDirty) {
      globalThis.__dlLogger?.audit?.("ScriptWrite", `updateWorldbook book="${name}" before=${currentList.length} after=${updatedList.length} overrides=${overridesDirty ? 1 : 0} extra=${nextExtra.length}`);
    }
    return this.getWorldbookList(name);
  }

  async createWorldbookEntries(bookName, newEntries = []) {
    const name = bookName || this.bookName;
    const list = this.getWorldbookList(name);
    let maxUid = list.reduce((m, e) => Math.max(m, Number(e.uid) || 0), 0);
    const created = (Array.isArray(newEntries) ? newEntries : []).map((raw) => {
      maxUid += 1;
      return toOfficialEntry({ ...raw, uid: raw.uid != null ? Number(raw.uid) : maxUid });
    });

    if (name !== this.bookName) {
      const existing = this.customBooks.get(name) || [];
      this.customBooks.set(name, [...existing, ...created]);
      this._saveCustomBooks();
    } else {
      this.primaryExtraEntries.push(...created);
      this._savePrimaryMutations();
    }
    return { worldbook: this.getWorldbookList(name), new_entries: created };
  }

  async deleteWorldbookEntries(bookName, predicate) {
    const name = bookName || this.bookName;
    if (typeof predicate !== 'function') {
      return { worldbook: this.getWorldbookList(name), deleted_entries: [] };
    }
    const deleted = [];
    if (name !== this.bookName) {
      const existing = this.customBooks.get(name) || [];
      const kept = [];
      for (const e of existing) {
        if (predicate(e)) deleted.push(e);
        else kept.push(e);
      }
      this.customBooks.set(name, kept);
      this._saveCustomBooks();
    } else {
      const keptExtra = [];
      for (const e of this.primaryExtraEntries) {
        if (predicate(e)) deleted.push(e);
        else keptExtra.push(e);
      }
      this.primaryExtraEntries = keptExtra;
      for (const e of this.baseEntries) {
        if (this.primaryDeletedUids.has(e.uid)) continue;
        const ov = this.primaryOverrides.get(e.uid);
        const merged = this._getMergedBaseRaw(e);
        const content = ov?.content !== undefined
          ? ov.content
          : (this.initvarContentCache.has(e.uid)
            ? (this.initvarContentCache.get(e.uid) || '')
            : (this._hydratedBaseContent.has(e.uid)
              ? (this._hydratedBaseContent.get(e.uid) || '')
              : (this.inMemoryBook ? (this._inMemoryContents.get(Number(e.uid)) || '') : '')));
        const official = toOfficialEntry(merged, this.isEntryEnabled(e), content);
        if (predicate(official)) {
          this.primaryDeletedUids.add(e.uid);
          deleted.push(official);
        }
      }
      if (deleted.length) this._savePrimaryMutations();
    }
    return { worldbook: this.getWorldbookList(name), deleted_entries: deleted };
  }

  async _loadChunk(chunkId) {
    if (this.chunkCache.has(chunkId)) {
      const val = this.chunkCache.get(chunkId);
      this.chunkCache.delete(chunkId);
      this.chunkCache.set(chunkId, val);
      return val;
    }
    if (this.chunkPromises.has(chunkId)) {
      return this.chunkPromises.get(chunkId);
    }
    const padded = String(chunkId).padStart(3, '0');
    const promise = (async () => {
      try {
        const res = await fetch(`${this.chunkBaseUrl}/chunk_${padded}.json`);
        if (!res.ok) return {};
        const data = await res.json();
        this.chunkCache.set(chunkId, data);
        if (this.chunkCache.size > MAX_CACHED_CHUNKS) {
          const oldestKey = this.chunkCache.keys().next().value;
          this.chunkCache.delete(oldestKey);
        }
        return data;
      } finally {
        this.chunkPromises.delete(chunkId);
      }
    })();
    this.chunkPromises.set(chunkId, promise);
    return promise;
  }

  async getContentByUid(uid) {
    const numUid = Number(uid);
    if (this.inMemoryBook) {
      return this._inMemoryContents.get(numUid) || '';
    }
    const base = this._baseByUid?.get(numUid) || this.baseEntries.find((e) => Number(e.uid) === numUid);
    const chunkId = base ? this._getChunkId(base) : Math.floor(numUid / this.chunkSize);
    const chunk = await this._loadChunk(chunkId);
    return chunk[String(uid)] || '';
  }

  async exportWorldInfo(bookName = this.bookName) {
    const name = bookName || this.bookName;
    const posToStNum = (t) => (Object.prototype.hasOwnProperty.call(POS_TYPE_TO_ST_NUM, t) ? POS_TYPE_TO_ST_NUM[t] : 0);
    const roleToStNum = (r) => (r === 'user' ? 1 : (r === 'assistant' ? 2 : 0));
    const entriesObj = {};
    if (name !== this.bookName) {
      const list = this.customBooks.get(name) || [];
      for (const e of list) {
        entriesObj[String(e.uid)] = {
          uid: e.uid,
          world: name,
          name: e.name || '',
          comment: e.name || '',
          content: e.content || '',
          enabled: Boolean(e.enabled),
          disable: !e.enabled,
          constant: e.strategy?.type === 'constant',
          selective: (e.strategy?.keys_secondary?.keys || []).length > 0,
          key: [...(e.strategy?.keys || [])],
          keys: [...(e.strategy?.keys || [])],
          keysecondary: [...(e.strategy?.keys_secondary?.keys || [])],
          secondary_keys: [...(e.strategy?.keys_secondary?.keys || [])],
          selectiveLogic: Math.max(0, ['and_any', 'not_all', 'not_any', 'and_all'].indexOf(e.strategy?.keys_secondary?.logic || 'and_any')),
          use_regex: Boolean(e.strategy?.use_regex),
          position: posToStNum(e.position?.type),
          role: roleToStNum(e.position?.role),
          depth: e.position?.depth ?? 4,
          order: e.position?.order ?? 100,
          insertion_order: e.position?.order ?? 100,
          probability: e.probability ?? 100,
          useProbability: (e.probability ?? 100) < 100,
          preventRecursion: Boolean(e.recursion?.prevent_outgoing),
          excludeRecursion: Boolean(e.recursion?.prevent_incoming),
          prevent_recursion: Boolean(e.recursion?.prevent_outgoing),
          exclude_recursion: Boolean(e.recursion?.prevent_incoming),
          ...(e.extra && Object.keys(e.extra).length ? { extra: e.extra } : {}),
        };
      }
      return { entries: entriesObj };
    }
    // 并行预热所需分片，确保 exportWorldInfo 返回真实正文并同步写入 _hydratedBaseContent（避免 saveWorldInfo 回写时误判全书变更）
    const neededChunks = new Set();
    if (!this.inMemoryBook) {
      for (const e of this.baseEntries) {
        if (this.primaryDeletedUids.has(e.uid)) continue;
        const ov = this.primaryOverrides.get(e.uid);
        if (ov?.content === undefined && !this.initvarContentCache.has(e.uid) && !this._hydratedBaseContent.has(e.uid)) {
          neededChunks.add(this._getChunkId(e));
        }
      }
    }
    const chunkMap = new Map();
    if (neededChunks.size > 0) {
      await Promise.all(Array.from(neededChunks).map(async (cid) => {
        chunkMap.set(cid, await this._loadChunk(cid));
      }));
    }
    for (const e of this.baseEntries) {
      if (this.primaryDeletedUids.has(e.uid)) continue;
      const ov = this.primaryOverrides.get(e.uid);
      const merged = this._getMergedBaseRaw(e);
      let resolvedContent;
      if (ov?.content !== undefined) {
        resolvedContent = ov.content;
      } else if (this.initvarContentCache.has(e.uid)) {
        resolvedContent = this.initvarContentCache.get(e.uid) || '';
      } else if (this.inMemoryBook) {
        resolvedContent = this._inMemoryContents.get(Number(e.uid)) || '';
        this._hydratedBaseContent.set(e.uid, resolvedContent);
      } else if (this._hydratedBaseContent.has(e.uid)) {
        resolvedContent = this._hydratedBaseContent.get(e.uid) || '';
      } else {
        const cid = this._getChunkId(e);
        resolvedContent = chunkMap.get(cid)?.[String(e.uid)] ?? '';
        this._hydratedBaseContent.set(e.uid, resolvedContent);
      }
      const off = toOfficialEntry(merged, this.isEntryEnabled(e), resolvedContent);
      entriesObj[String(e.uid)] = {
        uid: e.uid,
        world: name,
        name: off.name,
        comment: off.name,
        content: off.content,
        enabled: off.enabled,
        disable: !off.enabled,
        constant: off.strategy.type === 'constant',
        selective: (off.strategy.keys_secondary?.keys || []).length > 0,
        key: [...(off.strategy.keys || [])],
        keys: [...(off.strategy.keys || [])],
        keysecondary: [...(off.strategy.keys_secondary?.keys || [])],
        secondary_keys: [...(off.strategy.keys_secondary?.keys || [])],
        selectiveLogic: Math.max(0, ['and_any', 'not_all', 'not_any', 'and_all'].indexOf(off.strategy.keys_secondary.logic || 'and_any')),
        use_regex: Boolean(off.strategy.use_regex),
        position: posToStNum(off.position.type),
        role: roleToStNum(off.position.role),
        depth: off.position.depth,
        order: off.position.order,
        insertion_order: off.position.order,
        probability: off.probability,
        useProbability: (off.probability ?? 100) < 100,
        preventRecursion: Boolean(off.recursion.prevent_outgoing),
        excludeRecursion: Boolean(off.recursion.prevent_incoming),
        prevent_recursion: Boolean(off.recursion.prevent_outgoing),
        exclude_recursion: Boolean(off.recursion.prevent_incoming),
        ...(off.extra && Object.keys(off.extra).length ? { extra: off.extra } : {}),
      };
    }
    for (const e of this.primaryExtraEntries) {
      entriesObj[String(e.uid)] = {
        uid: e.uid,
        world: name,
        name: e.name || '',
        comment: e.name || '',
        content: e.content || '',
        enabled: Boolean(e.enabled),
        disable: !e.enabled,
        constant: e.strategy?.type === 'constant',
        selective: (e.strategy?.keys_secondary?.keys || []).length > 0,
        key: [...(e.strategy?.keys || [])],
        keys: [...(e.strategy?.keys || [])],
        keysecondary: [...(e.strategy?.keys_secondary?.keys || [])],
        secondary_keys: [...(e.strategy?.keys_secondary?.keys || [])],
        selectiveLogic: Math.max(0, ['and_any', 'not_all', 'not_any', 'and_all'].indexOf(e.strategy?.keys_secondary?.logic || 'and_any')),
        use_regex: Boolean(e.strategy?.use_regex),
        position: posToStNum(e.position?.type),
        role: roleToStNum(e.position?.role),
        depth: e.position?.depth ?? 4,
        order: e.position?.order ?? 100,
        insertion_order: e.position?.order ?? 100,
        probability: e.probability ?? 100,
        useProbability: (e.probability ?? 100) < 100,
        preventRecursion: Boolean(e.recursion?.prevent_outgoing),
        excludeRecursion: Boolean(e.recursion?.prevent_incoming),
        prevent_recursion: Boolean(e.recursion?.prevent_outgoing),
        exclude_recursion: Boolean(e.recursion?.prevent_incoming),
        ...(e.extra && Object.keys(e.extra).length ? { extra: e.extra } : {}),
      };
    }
    return { entries: entriesObj };
  }

  async collectActiveEntries(recentText = '', options = {}) {
    const globalCaseSensitive = Boolean(options.case_sensitive);
    const globalWholeWords = Boolean(options.match_whole_words);
    const enableRecursive = options.recursive !== false;
    const rawSteps = options.max_recursion_steps;
    const parsedSteps = rawSteps !== undefined && rawSteps !== null && Number.isFinite(Number(rawSteps))
      ? Number(rawSteps)
      : 2;
    const maxRecursionSteps = Math.max(0, Math.min(5, parsedSteps));

    // 汇总全部生效候选池（主书基础条目或重绑定主书 + 主书扩展 + 去重后的角色附加书/全局书/聊天绑定书）
    const candidates = [];
    const seenBooks = new Set();
    const activePrimary = this.binding?.primary || this.bookName;
    if (activePrimary) seenBooks.add(activePrimary);

    if (activePrimary === this.bookName) {
      for (const entry of this.baseEntries) {
        if (this.primaryDeletedUids.has(entry.uid)) continue;
        if (!this.isEntryEnabled(entry)) continue;
        let cachedOff = this._officialBaseCache.get(entry.uid);
        if (!cachedOff) {
          const merged = this._getMergedBaseRaw(entry);
          cachedOff = { ...toOfficialEntry(merged, true, ''), _isPrimaryBase: true };
          this._officialBaseCache.set(entry.uid, cachedOff);
        }
        candidates.push({
          keyId: `base:${entry.uid}`,
          worldName: activePrimary,
          entry: cachedOff,
        });
      }
    } else if (activePrimary && this.customBooks.has(activePrimary)) {
      for (const entry of this.customBooks.get(activePrimary) || []) {
        if (!entry || !entry.enabled) continue;
        candidates.push({ keyId: `pri:${activePrimary}:${entry.uid}`, worldName: activePrimary, entry });
      }
    }

    const chatBookName = this.getChatWorldbookName();
    const extraPools = activePrimary === this.bookName
      ? [{ tag: 'extra', worldName: activePrimary, list: this.primaryExtraEntries }]
      : [];
    const appendBookPool = (prefix, bookName) => {
      if (!bookName || seenBooks.has(bookName)) return;
      seenBooks.add(bookName);
      extraPools.push({ tag: `${prefix}:${bookName}`, worldName: bookName, list: this.customBooks.get(bookName) || [] });
    };
    for (const n of this.binding.additional || []) appendBookPool('add', n);
    for (const n of this.globalBooks || []) appendBookPool('glb', n);
    if (chatBookName) appendBookPool('chat', chatBookName);
    for (const pool of extraPools) {
      for (const entry of pool.list) {
        if (!entry || !entry.enabled) continue;
        candidates.push({ keyId: `${pool.tag}:${entry.uid}`, worldName: pool.worldName, entry });
      }
    }

    const hydrateEntry = async (entry) => ({
      ...entry,
      content: entry._isPrimaryBase
        ? (this.primaryOverrides.get(entry.uid)?.content ?? await this.getContentByUid(entry.uid))
        : (entry.content || ''),
    });

    const passesProbability = (entry) => {
      const prob = Number(entry.probability ?? 100);
      if (!Number.isFinite(prob) || prob >= 100) return true;
      if (prob <= 0) return false;
      return Math.random() * 100 < prob;
    };

    const matchesText = (entry, text, textLower) => {
      const strat = entry.strategy || {};
      const matchOpts = {
        useRegex: Boolean(strat.use_regex),
        caseSensitive: strat.case_sensitive != null ? Boolean(strat.case_sensitive) : globalCaseSensitive,
        matchWholeWords: strat.match_whole_words != null ? Boolean(strat.match_whole_words) : globalWholeWords,
        textLower,
      };
      if (!this._matchKeys(strat.keys || [], text, matchOpts)) return false;
      const secKeys = strat.keys_secondary?.keys || [];
      if (secKeys.length > 0) {
        const logic = strat.keys_secondary?.logic || 'and_any';
        if (!this._matchSecondaryKeys(secKeys, logic, text, matchOpts)) return false;
      }
      return passesProbability(entry);
    };

    const activatedIds = new Set();
    const hydratedAll = [];

    // 第 0 轮：匹配常驻条目 + 聊天扫描文本
    const recentTextLower = String(recentText || '').toLowerCase();
    const firstWave = [];
    for (const c of candidates) {
      const isConst = c.entry.strategy?.type === 'constant';
      if (isConst && passesProbability(c.entry)) {
        activatedIds.add(c.keyId);
        firstWave.push({ ...c.entry, _worldName: c.worldName, _matchedBy: 'constant' });
      } else if (!isConst && matchesText(c.entry, recentText, recentTextLower)) {
        activatedIds.add(c.keyId);
        firstWave.push({ ...c.entry, _worldName: c.worldName, _matchedBy: 'chat' });
      }
    }

    let newlyHydrated = await Promise.all(firstWave.map(hydrateEntry));
    hydratedAll.push(...newlyHydrated);

    // 递归扫描（SillyTavern World Info Recursive Scanning）
    if (enableRecursive && maxRecursionSteps > 0) {
      for (let step = 0; step < maxRecursionSteps && newlyHydrated.length > 0; step++) {
        const recursionBuffer = newlyHydrated
          .filter((e) => !e.recursion?.prevent_outgoing && e.content)
          .map((e) => e.content)
          .join('\n');
        if (!recursionBuffer) break;
        const recursionBufferLower = recursionBuffer.toLowerCase();

        const nextWave = [];
        for (const c of candidates) {
          if (activatedIds.has(c.keyId)) continue;
          if (c.entry.strategy?.type === 'constant') continue;
          if (c.entry.recursion?.prevent_incoming) continue;
          if (matchesText(c.entry, recursionBuffer, recursionBufferLower)) {
            activatedIds.add(c.keyId);
            nextWave.push({ ...c.entry, _worldName: c.worldName, _matchedBy: 'recursion' });
          }
        }
        if (!nextWave.length) break;
        newlyHydrated = await Promise.all(nextWave.map(hydrateEntry));
        hydratedAll.push(...newlyHydrated);
      }
    }

    hydratedAll.sort((a, b) => (a.position?.order ?? 100) - (b.position?.order ?? 100));
    return hydratedAll;
  }

  /**
   * 兼容 SillyTavern checkWorldInfo / getWorldInfoPrompt 所需的结构化激活结果
   */
  async activateForText(recentText = '', options = {}) {
    const entries = await this.collectActiveEntries(recentText, options);
    const beforeChar = [];
    const afterChar = [];
    const atDepth = [];
    const outlets = [];
    for (const e of entries) {
      const posType = e.position?.type || 'before_character_definition';
      const item = {
        uid: e.uid,
        world: e._worldName || this.binding?.primary || this.bookName,
        name: e.name || '',
        comment: e.name || '',
        content: e.content || '',
        order: e.position?.order ?? 100,
        depth: e.position?.depth ?? 4,
        role: e.position?.role || 'system',
        constant: e.strategy?.type === 'constant',
        key: Array.isArray(e.strategy?.keys) ? [...e.strategy.keys] : [],
        disable: !e.enabled,
        positionType: posType,
        entry: e,
      };
      if (posType === 'outlet') {
        outlets.push(item);
      } else if (
        posType === 'after_character_definition' ||
        posType === 'after_author_note' ||
        posType === 'after_example_messages'
      ) {
        afterChar.push(item);
      } else if (posType === 'at_depth') {
        atDepth.push(item);
      } else {
        beforeChar.push(item);
      }
    }
    return { beforeChar, afterChar, atDepth, outlets, all: entries };
  }


  _getCachedRegex(pattern, flags) {
    return this._matcher._getCachedRegex(pattern, flags);
  }

  _matchSingleKey(kw, text, opts = {}) {
    return this._matcher._matchSingleKey(kw, text, opts);
  }

  _matchKeys(keys, text, opts = {}) {
    return this._matcher._matchKeys(keys, text, opts);
  }

  _matchSecondaryKeys(secKeys, logic, text, opts = {}) {
    return this._matcher._matchSecondaryKeys(secKeys, logic, text, opts);
  }
}
