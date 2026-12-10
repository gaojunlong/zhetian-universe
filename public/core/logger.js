/**
 * 轻量运行日志采集器（v1.0.4：10 分钟活跃时间桶 + 自动脱敏 + IndexedDB 轮转）
 * - 自动接管 console.log/info/warn/error 与全局未捕获异常；
 * - 写入前强制调用 maskSecrets() 脱敏 Bearer / apiKey / proxy_password；
 * - 仅在有真实活动时按 10 分钟时间桶（YYYY-MM-DD_HH-M0）异步归档至 IndexedDB，
 *   最多保留 24 个活跃桶（每桶上限 400 条），超限自动清理最旧桶，无操作零耗电。
 */

const MAX_LOG_ENTRIES = 400;
const MAX_BUCKET_ENTRIES = 400;
const MAX_BUCKETS = 24;
const BUCKET_INDEX_KEY = 'dl_app_log_buckets_index_v1';
const BUCKET_PREFIX = 'dl_app_log_bucket:';

function pad2(n) {
  return String(n).padStart(2, '0');
}

export function getBucketId(d = new Date()) {
  const dt = d instanceof Date ? d : new Date(d);
  const min10 = Math.floor(dt.getMinutes() / 10) * 10;
  return `${dt.getFullYear()}-${pad2(dt.getMonth() + 1)}-${pad2(dt.getDate())}_${pad2(dt.getHours())}-${pad2(min10)}`;
}

export function maskSecrets(text) {
  return String(text ?? '')
    .replace(/(Bearer\s+)[A-Za-z0-9._\-~+/=]{6,}/gi, '$1***')
    .replace(/((?:"|')?(?:api[_-]?key|proxy_password|x-api-key)(?:"|')?\s*[:=]\s*(?:"|')?)([^"'\s,}]{6,})/gi, '$1***')
    .replace(/\bsk-[A-Za-z0-9_-]{12,}\b/g, 'sk-***');
}

function formatTime(d = new Date()) {
  return `${pad2(d.getHours())}:${pad2(d.getMinutes())}:${pad2(d.getSeconds())}`;
}

function serializeArg(arg) {
  if (arg instanceof Error) {
    return arg.stack ? `${arg.name}: ${arg.message}\n${arg.stack}` : `${arg.name}: ${arg.message}`;
  }
  if (typeof arg === 'string') return arg;
  if (typeof arg === 'number' || typeof arg === 'boolean' || arg == null) return String(arg);
  try {
    const s = JSON.stringify(arg);
    return s.length > 600 ? s.slice(0, 600) + '…' : s;
  } catch (_) {
    return String(arg);
  }
}

function extractTag(text) {
  const m = String(text || '').match(/^\[([^\]]{1,32})\]/);
  return m ? m[1] : '';
}

class AppLogger {
  constructor() {
    this.entries = [];
    this.nextId = 1;
    this.errorCount = 0;
    this.listeners = new Set();
    this.installed = false;
    this.store = null;
    this.bucketMap = new Map();
    this._bootBuffer = [];
  }

  install() {
    if (this.installed || typeof window === 'undefined') return;
    this.installed = true;
    const self = this;

    const wrap = (level) => {
      const orig = console[level] ? console[level].bind(console) : () => {};
      console[level] = (...args) => {
        try {
          const text = args.map(serializeArg).join(' ');
          self.add(level === 'log' ? 'info' : level, extractTag(text), text);
        } catch (_) {}
        return orig(...args);
      };
    };

    wrap('log');
    wrap('info');
    wrap('warn');
    wrap('error');

    window.addEventListener('error', (ev) => {
      const rawMsg = String(ev?.message || ev?.error?.message || '');
      if (/ResizeObserver loop/i.test(rawMsg)) {
        ev.stopImmediatePropagation?.();
        return;
      }
      const msg = ev?.error ? serializeArg(ev.error) : `${ev?.message || 'Unknown error'} (${ev?.filename || ''}:${ev?.lineno || 0})`;
      self.add('error', 'WindowError', msg);
    });

    window.addEventListener('unhandledrejection', (ev) => {
      const reason = ev?.reason ? serializeArg(ev.reason) : 'Unhandled Promise rejection';
      self.add('error', 'Promise', reason);
    });

    window.__dlLogger = this;
  }

  attachStore(store) {
    if (!store) return;
    this.store = store;
    const pending = this._bootBuffer.splice(0);
    for (const entry of pending) {
      this._appendToBucket(entry);
    }
  }

  _appendToBucket(entry) {
    if (!this.store) {
      this._bootBuffer.push(entry);
      if (this._bootBuffer.length > MAX_LOG_ENTRIES) this._bootBuffer.shift();
      return;
    }
    const bid = entry.bucketId || getBucketId();
    let list = this.bucketMap.get(bid);
    if (!list) {
      const saved = this.store.getSync(BUCKET_PREFIX + bid, []);
      list = Array.isArray(saved) ? saved.slice() : [];
      this.bucketMap.set(bid, list);
    }
    list.push({
      time: entry.time,
      level: entry.level,
      tag: entry.tag,
      text: entry.text,
    });
    if (list.length > MAX_BUCKET_ENTRIES) {
      list.splice(0, list.length - MAX_BUCKET_ENTRIES);
    }
    this.store.set(BUCKET_PREFIX + bid, list, 2500);

    // 维护 10 分钟活跃桶索引（最多保留 MAX_BUCKETS 个）
    const index = this.listBuckets().filter((b) => b.id !== bid);
    const errCnt = list.reduce((n, x) => n + (x.level === 'error' ? 1 : 0), 0);
    index.unshift({ id: bid, count: list.length, errors: errCnt, updatedAt: Date.now() });
    if (index.length > MAX_BUCKETS) {
      const evicted = index.splice(MAX_BUCKETS);
      for (const old of evicted) {
        this.bucketMap.delete(old.id);
        this.store.remove(BUCKET_PREFIX + old.id);
      }
    }
    this.store.set(BUCKET_INDEX_KEY, index, 2500);
  }

  listBuckets() {
    if (!this.store) return [];
    const list = this.store.getSync(BUCKET_INDEX_KEY, []);
    return Array.isArray(list) ? list : [];
  }

  getBucketEntries(bucketId) {
    if (!bucketId || !this.store) return [];
    if (this.bucketMap.has(bucketId)) return this.bucketMap.get(bucketId);
    const saved = this.store.getSync(BUCKET_PREFIX + bucketId, []);
    return Array.isArray(saved) ? saved : [];
  }

  async fetchNativeLogs() {
    if (typeof fetch !== 'function' || typeof window === 'undefined') return [];
    try {
      const res = await fetch('/api/native-logs', { cache: 'no-store' });
      if (!res.ok) return [];
      const data = await res.json();
      return Array.isArray(data?.logs) ? data.logs : [];
    } catch (_) {
      return [];
    }
  }

  add(level = 'info', tag = '', text = '') {
    const rawStr = String(text || '');
    if (level === 'info' && (
      /\[点击触发\]\s*检测到滑动/.test(rawStr) ||
      /^Checking for missing thumbnails\.\.\./.test(rawStr)
    )) {
      return;
    }
    const now = new Date();
    const safeText = maskSecrets(rawStr.slice(0, 2000));
    const entry = {
      id: this.nextId++,
      time: formatTime(now),
      bucketId: getBucketId(now),
      level,
      tag: tag || '',
      text: safeText,
    };
    this.entries.push(entry);
    if (this.entries.length > MAX_LOG_ENTRIES) {
      this.entries.splice(0, this.entries.length - MAX_LOG_ENTRIES);
    }
    if (level === 'error') this.errorCount++;
    try {
      this._appendToBucket(entry);
    } catch (_) {}
    for (const fn of this.listeners) {
      try { fn(entry); } catch (_) {}
    }
  }

  /** 记录静默后端/运行行为审计摘要（不回显到 console，直接进入当前 10 分钟活跃桶） */
  audit(category = 'System', message = '', level = 'info') {
    const cat = String(category || 'System').trim();
    const lvl = level === 'warn' || level === 'error' ? level : 'info';
    this.add(lvl, `AUDIT:${cat}`, `[AUDIT:${cat}] ${String(message || '')}`);
  }

  clear() {
    this.entries = [];
    this.errorCount = 0;
    for (const fn of this.listeners) {
      try { fn(null); } catch (_) {}
    }
  }

  clearAllBuckets() {
    this.clear();
    if (!this.store) return;
    for (const b of this.listBuckets()) {
      this.store.remove(BUCKET_PREFIX + b.id);
    }
    this.bucketMap.clear();
    this.store.set(BUCKET_INDEX_KEY, []);
  }

  subscribe(fn) {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  }

  exportText(appVersion = '', nativeLogs = []) {
    const header = [
      `=== 斗罗宇宙 运行日志（当前会话）===`,
      `版本: ${appVersion || 'unknown'}`,
      `导出时间: ${new Date().toLocaleString()}`,
      `前端条数: ${this.entries.length} | 原生后端条数: ${nativeLogs.length}`,
      '========================',
      '',
    ].join('\n');
    const body = this.entries
      .map((e) => `[${e.time}] [${e.level.toUpperCase()}] ${e.text}`)
      .join('\n');
    const nativeSec = nativeLogs.length
      ? `\n\n=== Android 原生后端代理日志 (${nativeLogs.length} 条) ===\n` +
        nativeLogs.map((n) => `[${n.time || ''}] [${String(n.level || 'INFO').toUpperCase()}] [${n.tag || 'Native'}] ${maskSecrets(n.text || '')}`).join('\n')
      : '';
    return header + body + nativeSec;
  }

  exportBucketText(bucketId, appVersion = '', nativeLogs = []) {
    const list = this.getBucketEntries(bucketId);
    const matchingNative = nativeLogs.filter((n) => !bucketId || n.bucketId === bucketId);
    const header = [
      `=== 斗罗宇宙 10 分钟活跃日志桶 [${bucketId}] ===`,
      `版本: ${appVersion || 'unknown'}`,
      `导出时间: ${new Date().toLocaleString()}`,
      `前端条数: ${list.length} | 同时间桶原生后端条数: ${matchingNative.length}`,
      '========================',
      '',
    ].join('\n');
    const body = list.map((e) => `[${e.time}] [${String(e.level || 'info').toUpperCase()}] ${e.text}`).join('\n');
    const nativeSec = matchingNative.length
      ? `\n\n=== 同时间桶原生后端日志 (${matchingNative.length} 条) ===\n` +
        matchingNative.map((n) => `[${n.time || ''}] [${String(n.level || 'INFO').toUpperCase()}] [${n.tag || 'Native'}] ${maskSecrets(n.text || '')}`).join('\n')
      : '';
    return header + body + nativeSec;
  }

  exportAllBucketsText(appVersion = '', nativeLogs = []) {
    const buckets = this.listBuckets();
    const parts = [
      `=== 斗罗宇宙 全部历史 10 分钟活跃日志汇总 ===`,
      `版本: ${appVersion || 'unknown'}`,
      `导出时间: ${new Date().toLocaleString()}`,
      `活跃时间桶数: ${buckets.length} | 原生后端日志条数: ${nativeLogs.length}`,
      '========================',
    ];
    for (const b of buckets) {
      const list = this.getBucketEntries(b.id);
      parts.push(`\n--- 时间桶 ${b.id} (${list.length} 条, 错误 ${b.errors || 0}) ---`);
      for (const e of list) {
        parts.push(`[${e.time}] [${String(e.level || 'info').toUpperCase()}] ${e.text}`);
      }
    }
    if (nativeLogs.length) {
      parts.push(`\n--- Android 原生后端日志 (${nativeLogs.length} 条) ---`);
      for (const n of nativeLogs) {
        parts.push(`[${n.bucketId || ''} ${n.time || ''}] [${String(n.level || 'INFO').toUpperCase()}] [${n.tag || 'Native'}] ${maskSecrets(n.text || '')}`);
      }
    }
    return parts.join('\n');
  }
}

export const logger = new AppLogger();
logger.install();
if (typeof globalThis !== 'undefined') globalThis.__dlLogger = logger;
