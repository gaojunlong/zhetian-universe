/**
 * 前端 HTML 沙箱 `<iframe>` 视口池化与生命周期回收引擎（v1.9.6）
 *
 * 解决痛点：
 * 在龙族（正文美化）、Re:0、柏宝书（ACU 正文面板）、绘本悬浮窗等每层带同源 `<iframe class="TH-render dl-th-iframe">`
 * 的重度角色卡/预设下，Android WebView 同时存活超过 20~30 个 Blink 子 Document 会迅速耗尽原生渲染进程内存并触发闪退。
 *
 * 核心机制：
 * 1. 硬上限守卫（`MAX_ACTIVE_IFRAMES = 12`）：任何时刻全局活跃沙箱 `<iframe>` 绝不超过上限；
 * 2. 高度记忆锁定（`heightCache`）：回收前记录实测像素高度，休眠态替换为等高 `.TH-render.dl-th-parked` 占位块，滚动条零跳动；
 * 3. 确定性同步销毁（`teardownIframeElement`）：主动调用子窗口 `__dlCleanupIframe()` 立即解绑 `eventSource` 监听、
 *    `ResizeObserver`、`MutationObserver` 与定时器，并将 `iframe` 指向 `about:blank` 立即释放 Blink 布局树；
 * 4. 视口预热水合（`IntersectionObserver`，`640px` 预加载缓冲区）：滑入视口前无感唤醒，滑出视口后自动按距离/LRU 淘汰。
 */

export const MAX_ACTIVE_IFRAMES = 12;
export const DEFAULT_PARKED_IFRAME_HEIGHT = 132;
export const IFRAME_VIEWPORT_ROOT_MARGIN = '640px 0px 640px 0px';
const MAX_HEIGHT_CACHE_ENTRIES = 2000;

function hashRawDocKey(mesId, rawDoc) {
  const s = String(rawDoc || '');
  let h = 2166136261 ^ s.length;
  const step = s.length <= 96 ? 1 : Math.max(1, Math.floor(s.length / 48));
  for (let i = 0; i < s.length; i += step) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return `${mesId ?? 'u'}:${s.length}:${(h >>> 0).toString(36)}`;
}

export function teardownIframeElement(iframe) {
  if (!iframe) return;
  try {
    const win = iframe.contentWindow;
    if (win && typeof win.__dlCleanupIframe === 'function') {
      win.__dlCleanupIframe();
    }
  } catch (_) {}
  try {
    iframe.removeAttribute('srcdoc');
  } catch (_) {}
  try {
    iframe.src = 'about:blank';
  } catch (_) {}
}

export class IframeViewportPool {
  constructor({
    maxActive = MAX_ACTIVE_IFRAMES,
    buildIframeFn = null,
    rootEl = null,
    rootMargin = IFRAME_VIEWPORT_ROOT_MARGIN,
  } = {}) {
    this.maxActive = Math.max(1, Number(maxActive) || MAX_ACTIVE_IFRAMES);
    this._buildIframeFn = buildIframeFn;
    this._rootEl = rootEl;
    this._rootMargin = rootMargin;
    this._seq = 0;
    this._batchDepth = 0;
    this.entries = new Map(); // poolId -> SlotEntry
    this.activeIds = new Set();
    this.heightCache = new Map(); // heightKey -> px
    this._observer = null;
    this._stats = {
      mountedActive: 0,
      mountedParked: 0,
      evictedCount: 0,
      rehydratedCount: 0,
      releasedCount: 0,
      peakActiveCount: 0,
    };
  }

  setBuildIframeFn(fn) {
    if (typeof fn === 'function') this._buildIframeFn = fn;
  }

  bindScrollRoot(rootEl) {
    if (this._rootEl === rootEl && this._observer) return;
    this._rootEl = rootEl || null;
    if (this._observer) {
      try { this._observer.disconnect(); } catch (_) {}
      this._observer = null;
    }
    this._ensureObserver();
    if (this._observer) {
      for (const entry of this.entries.values()) {
        if (entry.el && entry.el.isConnected) {
          try { this._observer.observe(entry.el); } catch (_) {}
        }
      }
    }
  }

  _ensureObserver() {
    if (this._observer) return this._observer;
    if (typeof IntersectionObserver !== 'function') return null;
    try {
      this._observer = new IntersectionObserver(
        (ioEntries) => this._handleIntersections(ioEntries),
        {
          root: this._rootEl || null,
          rootMargin: this._rootMargin,
          threshold: 0,
        }
      );
    } catch (_) {
      this._observer = null;
    }
    return this._observer;
  }

  _rememberHeight(heightKey, px) {
    const n = Math.round(Number(px) || 0);
    if (!heightKey || n <= 20 || n > 40000) return;
    if (this.heightCache.has(heightKey)) {
      this.heightCache.delete(heightKey);
    }
    this.heightCache.set(heightKey, n);
    if (this.heightCache.size > MAX_HEIGHT_CACHE_ENTRIES) {
      const oldest = this.heightCache.keys().next().value;
      this.heightCache.delete(oldest);
    }
  }

  recordMeasuredHeight(iframeEl, px) {
    const h = Math.round(Number(px) || 0);
    if (!iframeEl || h <= 20) return;
    try {
      iframeEl.setAttribute?.('data-th-measured-h', String(h));
      if (iframeEl.style) iframeEl.style.height = `${h}px`;
    } catch (_) {}
    const poolId = iframeEl.dataset?.thPoolId || iframeEl.getAttribute?.('data-th-pool-id') || '';
    const entry = poolId ? this.entries.get(poolId) : null;
    if (entry) {
      entry.lastHeight = h;
      this._rememberHeight(entry.heightKey, h);
    }
  }

  _captureLiveHeight(el, fallback = DEFAULT_PARKED_IFRAME_HEIGHT) {
    if (!el) return fallback;
    let h = 0;
    try {
      h = Number(el.offsetHeight) || 0;
    } catch (_) {}
    if (h <= 20) {
      const attrH = Number(el.getAttribute?.('data-th-measured-h') || el.dataset?.thMeasuredH || 0);
      if (Number.isFinite(attrH) && attrH > 20) h = Math.round(attrH);
    }
    if (h <= 20 && el.style?.height) {
      const parsed = parseFloat(el.style.height);
      if (Number.isFinite(parsed) && parsed > 20 && Math.round(parsed) !== DEFAULT_PARKED_IFRAME_HEIGHT) {
        h = Math.round(parsed);
      }
    }
    return h > 20 ? Math.min(40000, h) : fallback;
  }

  _createParkedElement(entry) {
    const doc = (entry.el && entry.el.ownerDocument) || (typeof document !== 'undefined' ? document : null);
    const div = doc.createElement('div');
    div.className = 'TH-render dl-th-parked';
    div.setAttribute('data-th-rendered', '1');
    div.setAttribute('data-th-parked', '1');
    div.setAttribute('data-th-pool-id', entry.id);
    if (entry.mesId !== null && entry.mesId !== undefined) {
      div.setAttribute('data-th-mesid', String(entry.mesId));
    }
    const lockedH = Math.max(48, Number(entry.lastHeight) || DEFAULT_PARKED_IFRAME_HEIGHT);
    div.style.height = `${lockedH}px`;

    const badge = doc.createElement('span');
    badge.className = 'dl-th-parked-label';
    badge.textContent = '前端交互卡已智能休眠 · 滚入视口或轻触即刻唤醒';
    div.appendChild(badge);

    div.addEventListener('click', () => {
      this.wakeById(entry.id);
    });
    return div;
  }

  _createLiveIframe(entry) {
    if (typeof this._buildIframeFn !== 'function') {
      throw new Error('IframeViewportPool requires buildIframeFn');
    }
    const iframe = this._buildIframeFn(entry.rawDoc, entry.mesId);
    iframe.setAttribute('data-th-rendered', '1');
    iframe.setAttribute('data-th-pool-id', entry.id);
    if (entry.mesId !== null && entry.mesId !== undefined) {
      iframe.setAttribute('data-th-mesid', String(entry.mesId));
    }
    if (entry.lastHeight > 20) {
      iframe.style.height = `${entry.lastHeight}px`;
    }
    iframe.addEventListener('load', () => {
      const measured = this._captureLiveHeight(iframe, 0);
      if (measured > 20) {
        entry.lastHeight = measured;
        this._rememberHeight(entry.heightKey, measured);
      }
    });
    return iframe;
  }

  _isInDocumentFragment(el) {
    if (!el) return false;
    try {
      if (typeof el.getRootNode === 'function') {
        const root = el.getRootNode();
        if (root && root.nodeType === 11) return true;
      }
    } catch (_) {}
    return false;
  }

  beginBatchMount() {
    this._batchDepth += 1;
  }

  endBatchMount() {
    this._batchDepth = Math.max(0, this._batchDepth - 1);
    if (this._batchDepth > 0) return;
    for (const entry of this.entries.values()) {
      if (entry._mountedInBatch) entry._mountedInBatch = false;
    }
    this.pruneDetached();
    this.syncVisibleParked();
  }

  syncVisibleParked() {
    if (this._batchDepth > 0) return 0;
    let rootRect = null;
    try {
      if (this._rootEl && typeof this._rootEl.getBoundingClientRect === 'function') {
        rootRect = this._rootEl.getBoundingClientRect();
      } else if (typeof window !== 'undefined' && Number(window.innerHeight) > 0) {
        rootRect = { top: 0, bottom: window.innerHeight };
      }
    } catch (_) {}
    if (!rootRect || !(rootRect.bottom > rootRect.top)) return 0;

    const margin = 640;
    const minTop = rootRect.top - margin;
    const maxBottom = rootRect.bottom + margin;
    let activeVisibleCount = 0;
    const toWake = [];
    for (const entry of this.entries.values()) {
      if (!entry || !entry.el || entry.el.isConnected === false) continue;
      try {
        if (typeof entry.el.getBoundingClientRect !== 'function') continue;
        const rect = entry.el.getBoundingClientRect();
        if (!rect || !(rect.height > 0 || rect.bottom > rect.top)) continue;
        const inRange = rect.bottom >= minTop && rect.top <= maxBottom;
        if (entry.state === 'active') {
          entry.isIntersecting = inRange;
          if (inRange) activeVisibleCount += 1;
        } else if (entry.state === 'parked' && inRange) {
          entry.isIntersecting = true;
          toWake.push(entry);
        }
      } catch (_) {}
    }
    const wakeBudget = Math.max(0, this.maxActive - activeVisibleCount);
    if (toWake.length === 0 || wakeBudget === 0) return 0;
    if (toWake.length > 1) {
      toWake.sort((a, b) => {
        const distDiff = this._distanceScoreFromViewport(a.el) - this._distanceScoreFromViewport(b.el);
        if (Math.abs(distDiff) > 1) return distDiff;
        const floorDiff = (Number(b.mesId) || 0) - (Number(a.mesId) || 0);
        if (floorDiff !== 0) return floorDiff;
        return (b.seq || 0) - (a.seq || 0);
      });
    }
    let woken = 0;
    for (const entry of toWake.slice(0, wakeBudget)) {
      if (this.wakeById(entry.id)) woken += 1;
    }
    return woken;
  }

  pruneDetached() {
    for (const [id, entry] of Array.from(this.entries.entries())) {
      if (!entry.el || entry.el.isConnected === false) {
        if (entry.el && ((this._batchDepth > 0 && entry._mountedInBatch) || this._isInDocumentFragment(entry.el))) {
          continue;
        }
        if (this._observer && entry.el) {
          try { this._observer.unobserve(entry.el); } catch (_) {}
        }
        if (entry.state === 'active' && entry.el) {
          teardownIframeElement(entry.el);
        }
        this.activeIds.delete(id);
        this.entries.delete(id);
      }
    }
  }

  _isProtectedEntry(entry) {
    if (!entry || !entry.el) return false;
    try {
      const doc = entry.el.ownerDocument;
      if (doc && doc.activeElement === entry.el) return true;
      const mesEl = entry.el.closest?.('.mes');
      if (mesEl && mesEl.classList?.contains('last_mes') && doc?.body?.dataset?.generating === 'true') {
        return true;
      }
    } catch (_) {}
    return false;
  }

  _distanceScoreFromViewport(el) {
    try {
      if (!el || typeof el.getBoundingClientRect !== 'function') return 0;
      const rect = el.getBoundingClientRect();
      const rootRect = this._rootEl && typeof this._rootEl.getBoundingClientRect === 'function'
        ? this._rootEl.getBoundingClientRect()
        : { top: 0, bottom: (typeof window !== 'undefined' ? window.innerHeight : 800) || 800 };
      const center = (rootRect.top + rootRect.bottom) / 2;
      const elCenter = (rect.top + rect.bottom) / 2;
      return Math.abs(elCenter - center);
    } catch (_) {
      return 0;
    }
  }

  _evictOneIfNeeded(incomingEntry = null) {
    this.pruneDetached();
    if (this.activeIds.size < this.maxActive) return true;

    let victim = null;
    let bestRank = -Infinity;

    const isInBatch = this._batchDepth > 0;
    for (const id of this.activeIds) {
      if (incomingEntry && id === incomingEntry.id) continue;
      const cand = this.entries.get(id);
      if (!cand || cand.state !== 'active') continue;
      if (this._isProtectedEntry(cand)) continue;

      let rank;
      if (isInBatch && cand._mountedInBatch) {
        // 批量离屏构建期（DocumentFragment 尚无视口几何坐标）：优先淘汰较早楼层（mesId / seq 较小），保活尾部最新楼层
        const floorNum = Number.isFinite(Number(cand.mesId)) ? Number(cand.mesId) : 0;
        rank = 2_000_000 - floorNum * 100 - (cand.seq || 0) * 0.001;
      } else {
        // 非视口内（!isIntersecting）优先淘汰；同组内按距视口中心距离及最久未访问排序
        const offscreenBonus = cand.isIntersecting ? 0 : 1_000_000;
        const dist = this._distanceScoreFromViewport(cand.el);
        const age = Math.max(0, Date.now() - (cand.lastTouchedAt || 0));
        rank = offscreenBonus + dist + Math.min(50_000, age * 0.1);
      }
      if (rank > bestRank) {
        bestRank = rank;
        victim = cand;
      }
    }

    if (!victim) return false;
    return this.parkById(victim.id);
  }

  mountSlot(rawDoc, mesId = null, { preferActive = true } = {}) {
    const seq = ++this._seq;
    const id = `thp_${seq}`;
    const heightKey = hashRawDocKey(mesId, rawDoc);
    const cachedHeight = this.heightCache.get(heightKey) || DEFAULT_PARKED_IFRAME_HEIGHT;

    const entry = {
      id,
      seq,
      rawDoc: String(rawDoc || ''),
      mesId,
      heightKey,
      lastHeight: cachedHeight,
      state: 'parked',
      el: null,
      isIntersecting: Boolean(preferActive),
      lastTouchedAt: Date.now(),
      _mountedInBatch: this._batchDepth > 0,
    };

    let canMountActive = Boolean(preferActive);
    if (canMountActive && this.activeIds.size >= this.maxActive) {
      canMountActive = this._evictOneIfNeeded(entry);
    }

    const obs = this._ensureObserver();
    if (canMountActive) {
      const iframe = this._createLiveIframe(entry);
      entry.state = 'active';
      entry.el = iframe;
      this.entries.set(id, entry);
      this.activeIds.add(id);
      this._stats.mountedActive += 1;
      if (this.activeIds.size > this._stats.peakActiveCount) {
        this._stats.peakActiveCount = this.activeIds.size;
      }
      if (obs) {
        try { obs.observe(iframe); } catch (_) {}
      }
      return iframe;
    }

    const parked = this._createParkedElement(entry);
    entry.state = 'parked';
    entry.isIntersecting = false;
    entry.el = parked;
    this.entries.set(id, entry);
    this._stats.mountedParked += 1;
    if (obs) {
      try { obs.observe(parked); } catch (_) {}
    }
    return parked;
  }

  parkById(id) {
    const entry = this.entries.get(id);
    if (!entry || entry.state !== 'active') return false;

    const oldEl = entry.el;
    const measured = this._captureLiveHeight(oldEl, entry.lastHeight);
    entry.lastHeight = measured;
    this._rememberHeight(entry.heightKey, measured);

    if (this._observer && oldEl) {
      try { this._observer.unobserve(oldEl); } catch (_) {}
    }
    teardownIframeElement(oldEl);
    this.activeIds.delete(id);

    const parkedEl = this._createParkedElement(entry);
    if (oldEl && oldEl.parentNode) {
      oldEl.replaceWith(parkedEl);
    }
    entry.el = parkedEl;
    entry.state = 'parked';
    entry.isIntersecting = false;
    this._stats.evictedCount += 1;

    if (this._observer) {
      try { this._observer.observe(parkedEl); } catch (_) {}
    }
    return true;
  }

  wakeById(id) {
    const entry = this.entries.get(id);
    if (!entry || entry.state === 'active') return false;
    if (entry.el && entry.el.isConnected === false) {
      this.entries.delete(id);
      return false;
    }

    if (this.activeIds.size >= this.maxActive) {
      const freed = this._evictOneIfNeeded(entry);
      if (!freed && this.activeIds.size >= this.maxActive) {
        return false;
      }
    }

    const oldParkedEl = entry.el;
    if (this._observer && oldParkedEl) {
      try { this._observer.unobserve(oldParkedEl); } catch (_) {}
    }

    const liveIframe = this._createLiveIframe(entry);
    if (oldParkedEl && oldParkedEl.parentNode) {
      oldParkedEl.replaceWith(liveIframe);
    }
    entry.el = liveIframe;
    entry.state = 'active';
    entry.isIntersecting = true;
    entry.lastTouchedAt = Date.now();
    this.activeIds.add(id);
    this._stats.rehydratedCount += 1;
    if (this.activeIds.size > this._stats.peakActiveCount) {
      this._stats.peakActiveCount = this.activeIds.size;
    }

    if (this._observer) {
      try { this._observer.observe(liveIframe); } catch (_) {}
    }
    return true;
  }

  _handleIntersections(ioEntries) {
    const toWake = [];
    for (const io of ioEntries) {
      const target = io.target;
      const poolId = target?.dataset?.thPoolId || target?.getAttribute?.('data-th-pool-id') || '';
      if (!poolId) continue;
      const entry = this.entries.get(poolId);
      if (!entry || entry.el !== target) continue;

      entry.isIntersecting = Boolean(io.isIntersecting);
      if (io.isIntersecting) {
        entry.lastTouchedAt = Date.now();
        if (entry.state === 'parked') {
          toWake.push(entry);
        }
      }
    }

    // 若待唤醒数量超过池容量，仅唤醒最靠近视口中心的前 maxActive 个，杜绝急速飞滚时振荡抖动
    if (toWake.length > 1) {
      toWake.sort((a, b) => this._distanceScoreFromViewport(a.el) - this._distanceScoreFromViewport(b.el));
    }
    const wakeSlice = toWake.slice(0, this.maxActive);
    for (const entry of wakeSlice) {
      this.wakeById(entry.id);
    }
  }

  /**
   * 在重绘/替换聊天容器（如 `chatEl.replaceChildren` 或单楼层重绘）前主动释放容器内全部受管节点与游离 iframe
   */
  releaseAllInContainer(container) {
    if (!container) return 0;
    let released = 0;

    const managedNodes = [];
    if (typeof container.getAttribute === 'function' && container.getAttribute('data-th-pool-id')) {
      managedNodes.push(container);
    }
    if (typeof container.querySelectorAll === 'function') {
      container.querySelectorAll('[data-th-pool-id]').forEach((n) => managedNodes.push(n));
    }

    for (const node of managedNodes) {
      const id = node.getAttribute?.('data-th-pool-id') || node.dataset?.thPoolId || '';
      const entry = id ? this.entries.get(id) : null;
      if (this._observer) {
        try { this._observer.unobserve(node); } catch (_) {}
      }
      if (entry) {
        if (entry.state === 'active') {
          const measured = this._captureLiveHeight(node, entry.lastHeight);
          entry.lastHeight = measured;
          this._rememberHeight(entry.heightKey, measured);
          teardownIframeElement(node);
        }
        this.activeIds.delete(id);
        this.entries.delete(id);
        released += 1;
      } else if (node.tagName === 'IFRAME') {
        teardownIframeElement(node);
        released += 1;
      }
    }

    // 兜底清理任何未走池化但直接挂载在容器内的同源沙箱 iframe
    if (typeof container.querySelectorAll === 'function') {
      container.querySelectorAll('iframe.dl-th-iframe').forEach((iframe) => {
        teardownIframeElement(iframe);
      });
    }
    this._stats.releasedCount += released;
    return released;
  }

  getStats() {
    let parkedCount = 0;
    for (const entry of this.entries.values()) {
      if (entry.state === 'parked') parkedCount += 1;
    }
    return {
      activeCount: this.activeIds.size,
      parkedCount,
      totalTracked: this.entries.size,
      maxActive: this.maxActive,
      heightCacheSize: this.heightCache.size,
      ...this._stats,
    };
  }
}

export const defaultIframePool = new IframeViewportPool();

if (typeof window !== 'undefined') {
  window.__dlIframePool = defaultIframePool;
  window.__dlOnIframeHeightSync = (frameEl, targetHeight) => {
    defaultIframePool.recordMeasuredHeight(frameEl, targetHeight);
  };
}
