import test from 'node:test';
import assert from 'node:assert/strict';

import {
  IframeViewportPool,
  MAX_ACTIVE_IFRAMES,
} from '../../public/app/iframe-pool.js';
import {
  buildFrontendIframeSrcdoc,
} from '../../public/app/helpers.js';
import {
  createChatRenderer,
  MAX_RENDERED_DOM_FLOORS,
} from '../../public/app/chat-renderer.js';

// ---------- 轻量 DOM 树模拟器（覆盖 Element / DocumentFragment / querySelectorAll / replaceWith） ----------

function createMiniDom() {
  class MiniNode {
    constructor(tagName, ownerDoc) {
      this.tagName = String(tagName || 'DIV').toUpperCase();
      this.nodeType = this.tagName === '#FRAGMENT' ? 11 : (this.tagName === '#TEXT' ? 3 : 1);
      this.ownerDocument = ownerDoc;
      this.parentNode = null;
      this.childNodes = [];
      this.attributes = new Map();
      this.style = {
        height: '',
        width: '',
        minWidth: '',
        setProperty(k, v) { this[k] = v; },
        getPropertyValue(k) { return this[k] || ''; },
      };
      this.listeners = new Map();
      this._className = '';
      this._textContent = '';
      this._innerHTML = '';
      this.offsetHeight = 0;
      this.scrollTop = 0;
      this.scrollHeight = 1200;
      this.clientHeight = 700;
      this.contentWindow = null;
      this.src = '';
      this.srcdoc = '';
      this._top = 0;

      const self = this;
      this.dataset = new Proxy({}, {
        get(_, prop) {
          const attr = 'data-' + String(prop).replace(/[A-Z]/g, (m) => `-${m.toLowerCase()}`);
          return self.attributes.get(attr);
        },
        set(_, prop, val) {
          const attr = 'data-' + String(prop).replace(/[A-Z]/g, (m) => `-${m.toLowerCase()}`);
          self.attributes.set(attr, String(val));
          return true;
        },
        deleteProperty(_, prop) {
          const attr = 'data-' + String(prop).replace(/[A-Z]/g, (m) => `-${m.toLowerCase()}`);
          self.attributes.delete(attr);
          return true;
        },
      });

      this.classList = {
        contains: (cls) => self.className.split(/\s+/).filter(Boolean).includes(cls),
        add: (...clss) => {
          const set = new Set(self.className.split(/\s+/).filter(Boolean));
          for (const c of clss) if (c) set.add(c);
          self.className = Array.from(set).join(' ');
        },
        remove: (...clss) => {
          const set = new Set(self.className.split(/\s+/).filter(Boolean));
          for (const c of clss) set.delete(c);
          self.className = Array.from(set).join(' ');
        },
        toggle: (cls, force) => {
          const has = self.classList.contains(cls);
          const next = force !== undefined ? Boolean(force) : !has;
          if (next) self.classList.add(cls);
          else self.classList.remove(cls);
          return next;
        },
      };
    }

    get className() { return this._className; }
    set className(v) {
      this._className = String(v || '');
      this.attributes.set('class', this._className);
    }

    get textContent() {
      if (this.childNodes.length === 0) return this._textContent;
      return this.childNodes.map((c) => c.textContent).join('');
    }
    set textContent(v) {
      this.childNodes = [];
      this._textContent = String(v ?? '');
    }

    get innerHTML() { return this._innerHTML; }
    set innerHTML(html) {
      this._innerHTML = String(html || '');
      this.childNodes = [];
      // 识别 extractFrontendHtmlBlocks 生成的 <div class="dl-th-slot" data-th-idx="N"></div>
      const slotRe = /<div\s+class="dl-th-slot"\s+data-th-idx="(\d+)"\s*><\/div>/gi;
      let m;
      while ((m = slotRe.exec(this._innerHTML)) !== null) {
        const slot = new MiniNode('div', this.ownerDocument);
        slot.className = 'dl-th-slot';
        slot.dataset.thIdx = m[1];
        this.appendChild(slot);
      }
    }

    get isConnected() {
      let cur = this;
      while (cur) {
        if (cur === this.ownerDocument.body) return true;
        cur = cur.parentNode;
      }
      return false;
    }

    get childElementCount() {
      return this.childNodes.filter((c) => c.nodeType === 1).length;
    }

    get parentElement() {
      return this.parentNode && this.parentNode.nodeType === 1 ? this.parentNode : null;
    }

    setAttribute(k, v) {
      if (k === 'class') this._className = String(v);
      this.attributes.set(String(k), String(v));
    }
    getAttribute(k) {
      return this.attributes.has(String(k)) ? this.attributes.get(String(k)) : null;
    }
    removeAttribute(k) {
      this.attributes.delete(String(k));
      if (k === 'srcdoc') this.srcdoc = '';
    }

    appendChild(child) {
      if (!child) return child;
      if (child.tagName === '#FRAGMENT') {
        for (const sub of [...child.childNodes]) {
          this.appendChild(sub);
        }
        return child;
      }
      if (child.parentNode) {
        const idx = child.parentNode.childNodes.indexOf(child);
        if (idx >= 0) child.parentNode.childNodes.splice(idx, 1);
      }
      child.parentNode = this;
      this.childNodes.push(child);
      return child;
    }

    append(...nodes) {
      for (const n of nodes) {
        if (typeof n === 'string') {
          const tn = new MiniNode('#TEXT', this.ownerDocument);
          tn._textContent = n;
          this.appendChild(tn);
        } else if (n) {
          this.appendChild(n);
        }
      }
    }

    replaceChildren(...nodes) {
      for (const old of this.childNodes) old.parentNode = null;
      this.childNodes = [];
      this.append(...nodes);
    }

    replaceWith(newNode) {
      const p = this.parentNode;
      if (!p) return;
      const idx = p.childNodes.indexOf(this);
      if (idx < 0) return;
      if (newNode.parentNode) {
        const oldIdx = newNode.parentNode.childNodes.indexOf(newNode);
        if (oldIdx >= 0) newNode.parentNode.childNodes.splice(oldIdx, 1);
      }
      this.parentNode = null;
      newNode.parentNode = p;
      p.childNodes[idx] = newNode;
    }

    remove() {
      if (!this.parentNode) return;
      const idx = this.parentNode.childNodes.indexOf(this);
      if (idx >= 0) this.parentNode.childNodes.splice(idx, 1);
      this.parentNode = null;
    }

    addEventListener(ev, fn) {
      if (!this.listeners.has(ev)) this.listeners.set(ev, []);
      this.listeners.get(ev).push(fn);
    }

    click() {
      for (const fn of this.listeners.get('click') || []) {
        fn({ stopPropagation() {}, preventDefault() {}, target: this });
      }
    }

    getBoundingClientRect() {
      const h = parseFloat(this.style.height) || this.offsetHeight || 120;
      return { top: this._top, bottom: this._top + h, height: h, left: 0, right: 380, width: 380 };
    }

    matches(sel) {
      const s = String(sel || '').trim();
      if (s === '.dl-th-slot') return this.classList.contains('dl-th-slot');
      if (s === '.mes') return this.classList.contains('mes');
      if (s === 'iframe.dl-th-iframe') return this.tagName === 'IFRAME' && this.classList.contains('dl-th-iframe');
      if (s === '.dl-th-parked') return this.classList.contains('dl-th-parked');
      if (s === '[data-th-pool-id]') return Boolean(this.getAttribute('data-th-pool-id'));
      if (s === '.dl-fold-banner') return this.classList.contains('dl-fold-banner');
      if (s === '.dl-fold-banner-bottom') return this.classList.contains('dl-fold-banner-bottom');
      const mesIdMatch = /^\.mes\[mesid="(\d+)"\]$/.exec(s);
      if (mesIdMatch) return this.classList.contains('mes') && this.getAttribute('mesid') === mesIdMatch[1];
      if (s.startsWith('.TH-render[data-th-html]')) {
        return this.classList.contains('TH-render')
          && Boolean(this.getAttribute('data-th-html'))
          && this.dataset.thRendered !== '1'
          && this.dataset.thParked !== '1';
      }
      return false;
    }

    closest(sel) {
      let cur = this;
      while (cur && cur.nodeType === 1) {
        if (cur.matches(sel)) return cur;
        cur = cur.parentElement;
      }
      return null;
    }

    querySelectorAll(sel) {
      const out = [];
      const visit = (node) => {
        for (const ch of node.childNodes) {
          if (ch.nodeType === 1) {
            if (ch.matches(sel)) out.push(ch);
            visit(ch);
          }
        }
      };
      visit(this);
      return out;
    }

    querySelector(sel) {
      return this.querySelectorAll(sel)[0] || null;
    }
  }

  const doc = {
    activeElement: null,
    documentElement: null,
    body: null,
    createElement(tag) {
      const n = new MiniNode(tag, doc);
      if (n.tagName === 'IFRAME') {
        n._cleanupCount = 0;
        n.contentWindow = {
          __dlCleanupIframe() {
            n._cleanupCount += 1;
          },
        };
      }
      return n;
    },
    createDocumentFragment() {
      return new MiniNode('#FRAGMENT', doc);
    },
  };
  doc.documentElement = new MiniNode('html', doc);
  doc.body = new MiniNode('body', doc);
  doc.body.dataset.generating = 'false';
  doc.documentElement.appendChild(doc.body);

  return { doc, MiniNode };
}

test('v1.9.6 Phase 3 (1/3): buildFrontendIframeSrcdoc exposes idempotent __dlCleanupIframe and syncs height to parent pool', () => {
  const srcdoc = buildFrontendIframeSrcdoc('<!DOCTYPE html><html><head></head><body><div class="card">Hello</div></body></html>', 42);
  assert.ok(srcdoc.includes('window.__dlCleanupIframe = __cleanup;'));
  assert.ok(srcdoc.includes('__dlOnIframeHeightSync'));
  assert.ok(srcdoc.includes('var __boundMesId = 42;'));
  const scriptMatch = /<script>([\s\S]*?)<\/script>/i.exec(srcdoc);
  assert.ok(scriptMatch);
  assert.doesNotThrow(() => new Function(scriptMatch[1]));
});

test('v1.9.6 Phase 3 (2/3): IframeViewportPool enforces MAX_ACTIVE_IFRAMES=12 cap, locks pixel heights, tears down listeners, and rehydrates on scroll', () => {
  const { doc } = createMiniDom();
  const prevDoc = globalThis.document;
  globalThis.document = doc;

  try {
    const sheld = doc.createElement('div');
    const chat = doc.createElement('div');
    sheld.appendChild(chat);
    doc.body.appendChild(sheld);

    const createdIframes = [];
    const pool = new IframeViewportPool({
      maxActive: MAX_ACTIVE_IFRAMES,
      rootEl: sheld,
      buildIframeFn: (rawDoc, mesId) => {
        const f = doc.createElement('iframe');
        f.className = 'TH-render dl-th-iframe';
        f.srcdoc = buildFrontendIframeSrcdoc(rawDoc, mesId);
        f._top = Number(mesId || 0) * 260;
        createdIframes.push(f);
        return f;
      },
    });

    // Mount 50 frontend cards sequentially with preferActive=true on the latest 12 and preferActive=false on older 38
    const mountedNodes = [];
    for (let i = 0; i < 50; i++) {
      const node = pool.mountSlot(
        `<!DOCTYPE html><html><body><div>Floor Card #${i}</div></body></html>`,
        i,
        { preferActive: i >= 50 - MAX_ACTIVE_IFRAMES }
      );
      node._top = i * 260;
      chat.appendChild(node);
      mountedNodes.push(node);
    }

    const stats1 = pool.getStats();
    assert.equal(stats1.activeCount, 12, 'active iframes must strictly equal MAX_ACTIVE_IFRAMES (12)');
    assert.equal(stats1.parkedCount, 38, 'older 38 cards must start in lightweight parked state');
    assert.equal(stats1.peakActiveCount, 12, 'peak active count must never overshoot 12');

    // Verify parked elements keep .TH-render + data-th-rendered="1" + data-th-parked="1" so card MutationObservers ignore them
    const firstParked = chat.querySelectorAll('.dl-th-parked')[0];
    assert.ok(firstParked.classList.contains('TH-render'));
    assert.equal(firstParked.getAttribute('data-th-rendered'), '1');
    assert.equal(firstParked.getAttribute('data-th-parked'), '1');

    // Simulate floor #49 iframe measuring 418px dynamically
    const floor49Iframe = chat.querySelectorAll('iframe.dl-th-iframe')[11];
    assert.equal(floor49Iframe.getAttribute('data-th-mesid'), '49');
    pool.recordMeasuredHeight(floor49Iframe, 418);

    // Simulate user scrolling UP to floor #5:
    // Floor #49 leaves viewport (isIntersecting: false), Floor #5 enters viewport (isIntersecting: true)
    const floor5Parked = mountedNodes[5];
    assert.equal(floor5Parked.classList.contains('dl-th-parked'), true);

    pool._handleIntersections([
      { target: floor49Iframe, isIntersecting: false },
      { target: floor5Parked, isIntersecting: true },
    ]);

    const statsAfterScroll = pool.getStats();
    assert.equal(statsAfterScroll.activeCount, 12, 'active count stays strictly capped at 12 during scroll');
    assert.equal(floor49Iframe._cleanupCount, 1, 'evicted iframe __dlCleanupIframe() must be invoked synchronously');
    assert.equal(floor49Iframe.src, 'about:blank', 'evicted iframe must reset to about:blank');

    // Verify floor #49 was replaced by a parked placeholder with EXACT locked height 418px (zero scroll jump!)
    const floor49SlotNow = chat.childNodes[49];
    assert.equal(floor49SlotNow.classList.contains('dl-th-parked'), true);
    assert.equal(floor49SlotNow.style.height, '418px');

    // Verify floor #5 is now a live iframe!
    const floor5SlotNow = chat.childNodes[5];
    assert.equal(floor5SlotNow.tagName, 'IFRAME');
    assert.equal(floor5SlotNow.getAttribute('data-th-mesid'), '5');

    // Scroll back down to floor #49 -> wakes with cached height 418px pre-applied before load!
    pool._handleIntersections([
      { target: floor5SlotNow, isIntersecting: false },
      { target: floor49SlotNow, isIntersecting: true },
    ]);
    const floor49Rewoken = chat.childNodes[49];
    assert.equal(floor49Rewoken.tagName, 'IFRAME');
    assert.equal(floor49Rewoken.style.height, '418px');

    // Release entire container (as chat-renderer does before replaceChildren) -> 0 active, all cleaned!
    pool.releaseAllInContainer(chat);
    assert.equal(pool.getStats().activeCount, 0);
    assert.equal(pool.getStats().totalTracked, 0);
  } finally {
    globalThis.document = prevDoc;
  }
});

test('v1.9.6 Phase 3 (3/3): createChatRenderer caps 1,500-floor DOM window at <= 60 floors, caps live iframes at <= 12, and supports bidirectional window jump', async () => {
  const { doc } = createMiniDom();
  const prevDoc = globalThis.document;
  const prevWin = globalThis.window;
  const prevRaf = globalThis.requestAnimationFrame;

  globalThis.document = doc;
  globalThis.requestAnimationFrame = () => 0;
  globalThis.window = {
    toastr: { info() {}, success() {}, warning() {}, error() {} },
    confirm: () => true,
    prompt: () => '0',
  };

  try {
    const sheld = doc.createElement('div');
    const chatEl = doc.createElement('div');
    sheld.appendChild(chatEl);
    doc.body.appendChild(sheld);

    const pool = new IframeViewportPool({
      maxActive: MAX_ACTIVE_IFRAMES,
      rootEl: sheld,
      buildIframeFn: (rawDoc, mesId) => {
        const f = doc.createElement('iframe');
        f.className = 'TH-render dl-th-iframe';
        f.srcdoc = buildFrontendIframeSrcdoc(rawDoc, mesId);
        return f;
      },
    });

    // Build a 1,500-floor chat where EVERY assistant floor has a full HTML frontend card
    const chatArr = Array.from({ length: 1500 }, (_, i) => {
      if (i > 0 && i % 2 === 1) {
        return { name: '你', is_user: true, is_system: false, mes: `第 ${i} 层行动`, swipes: [`第 ${i} 层行动`], swipe_id: 0, variables: [{}], extra: {} };
      }
      const htmlBlock = '```html\n<!DOCTYPE html><html><body><div class="lz-card">第 ' + i + ' 层美化正文</div></body></html>\n```';
      return {
        name: '龙族世界',
        is_user: false,
        is_system: false,
        mes: htmlBlock,
        swipes: [htmlBlock],
        swipe_id: 0,
        variables: [{}],
        extra: {},
      };
    });

    const fakeRuntime = {
      chatId: 'save_1500',
      chat: chatArr,
      formatAsTavernRegexedString: (txt) => txt,
      saveChat() {},
      getVariablesReadonly: () => ({}),
      getVariables: () => ({}),
      replaceVariables() {},
    };

    const fakeBus = { async emit() {} };
    const renderer = createChatRenderer({
      chatEl,
      sheldMainEl: sheld,
      getRuntime: () => fakeRuntime,
      getRunAiGeneration: () => {},
      cardMeta: { name: '龙族世界' },
      bus: fakeBus,
      TAVERN_EVENTS: {
        USER_MESSAGE_RENDERED: 'user_message_rendered',
        CHARACTER_MESSAGE_RENDERED: 'character_message_rendered',
        MESSAGE_SWIPED: 'message_swiped',
        MESSAGE_DELETED: 'message_deleted',
        CHAT_CHANGED: 'chat_changed',
      },
      iframePool: pool,
    });

    // Even when user sets visibleFloorLimit = 0 ("显示全部") on a 1,500-floor save:
    renderer.setVisibleFloorLimit(0);
    await renderer.renderAllMessages();

    const renderedMes = chatEl.querySelectorAll('.mes');
    assert.equal(renderedMes.length, MAX_RENDERED_DOM_FLOORS, `DOM floors must be capped at ${MAX_RENDERED_DOM_FLOORS} even on 1,500-floor save`);
    assert.equal(renderedMes[0].getAttribute('mesid'), String(1500 - MAX_RENDERED_DOM_FLOORS));
    assert.equal(renderedMes[renderedMes.length - 1].getAttribute('mesid'), '1499');

    // Out of 30 AI floors in the 60-floor window, at most MAX_ACTIVE_IFRAMES (12) are live iframes!
    const liveIframes = chatEl.querySelectorAll('iframe.dl-th-iframe');
    const parkedSlots = chatEl.querySelectorAll('.dl-th-parked');
    assert.ok(liveIframes.length <= MAX_ACTIVE_IFRAMES, `live iframes (${liveIframes.length}) must stay <= ${MAX_ACTIVE_IFRAMES}`);
    assert.equal(liveIframes.length + parkedSlots.length, 30, 'all 30 AI frontend cards in the 60-floor window are accounted for (live + parked)');
    // Latest AI floor #1498 MUST be live (not parked!)
    const floor1498 = chatEl.querySelector('.mes[mesid="1498"]');
    assert.ok(floor1498.querySelector('iframe.dl-th-iframe'), 'latest AI floor #1498 must mount an active iframe');

    // Jump to Floor #0 (opening greeting) via jumpToFloorWindow(0)
    await renderer.jumpToFloorWindow(0);
    assert.ok(chatEl.querySelector('.mes[mesid="0"]'), 'Floor #0 must be mounted in historical window');
    assert.ok(chatEl.querySelectorAll('.mes').length <= MAX_RENDERED_DOM_FLOORS);
    assert.ok(chatEl.querySelector('.dl-fold-banner-bottom'), 'bottom fold banner must appear when viewing historical window');
    assert.ok(pool.getStats().activeCount <= MAX_ACTIVE_IFRAMES, 'pool cap holds after window jump with zero leaked iframes');

    // Jump to middle Floor #750
    await renderer.jumpToFloorWindow(750);
    assert.ok(chatEl.querySelector('.mes[mesid="750"]'), 'Floor #750 must be mounted in middle window');
    assert.ok(pool.getStats().activeCount <= MAX_ACTIVE_IFRAMES);

    // Snap back to latest floor via renderAllMessages({ scrollBottom: true })
    await renderer.renderAllMessages({ scrollBottom: true });
    assert.equal(renderer.getWindowEndOffset(), 0);
    assert.ok(chatEl.querySelector('.mes[mesid="1499"]'), 'must snap back to latest floor #1499');
  } finally {
    globalThis.document = prevDoc;
    globalThis.window = prevWin;
    globalThis.requestAnimationFrame = prevRaf;
  }
});

test('v2.3.3: 离屏 DocumentFragment 批量挂载单层多 iframe（总槽位 > MAX_ACTIVE_IFRAMES=12）不误杀为 about:blank 死框', () => {
  const { doc } = createMiniDom();
  const prevDoc = globalThis.document;
  globalThis.document = doc;
  try {
    const sheld = doc.createElement('main');
    const chatEl = doc.createElement('div');
    sheld.appendChild(chatEl);
    doc.body.appendChild(sheld);

    const pool = new IframeViewportPool({
      maxActive: MAX_ACTIVE_IFRAMES,
      rootEl: sheld,
      buildIframeFn: (rawDoc, mesId) => {
        const f = doc.createElement('iframe');
        f.className = 'TH-render dl-th-iframe';
        f.setAttribute('srcdoc', rawDoc);
        f.setAttribute('data-mes', String(mesId));
        f.offsetHeight = 260;
        return f;
      },
    });

    // 模拟 Re:0 等单层 2 个 iframe（正文美化 + 全变量状态栏）在显示 10 层（共 20 个 iframe > 12）时的离屏 frag 构建
    const frag = doc.createDocumentFragment();
    pool.beginBatchMount();
    for (let floor = 0; floor < 10; floor++) {
      const mes = doc.createElement('div');
      mes.className = 'mes';
      mes.setAttribute('mesid', String(floor * 2));
      for (let slotIdx = 0; slotIdx < 2; slotIdx++) {
        const html = `<!doctype html><html><body>Floor ${floor * 2} Slot ${slotIdx}</body></html>`;
        const el = pool.mountSlot(html, floor * 2, { preferActive: true });
        mes.appendChild(el);
      }
      frag.appendChild(mes);
    }
    chatEl.replaceChildren(frag);
    pool.endBatchMount();

    const liveIframes = chatEl.querySelectorAll('iframe.dl-th-iframe');
    const parkedSlots = chatEl.querySelectorAll('.dl-th-parked');
    assert.equal(liveIframes.length, MAX_ACTIVE_IFRAMES, '活跃 iframe 应严格保持在 MAX_ACTIVE_IFRAMES(12)');
    assert.equal(parkedSlots.length, 8, '超出上限的较早 8 个槽位应平稳休眠为 .dl-th-parked，而非被 pruneDetached 掏空');
    for (const iframe of liveIframes) {
      assert.ok(iframe.getAttribute('srcdoc'), '所有存活 iframe 必须保留有效 srcdoc，严禁出现 about:blank 空壳');
      assert.notEqual(iframe.src, 'about:blank', '存活 iframe 不得被误 teardown 为 about:blank');
    }
    // 最新楼层（floor=9 -> mesid=18）的 2 个 iframe 必须全部保活
    const latestMes = chatEl.querySelector('.mes[mesid="18"]');
    assert.equal(latestMes.querySelectorAll('iframe.dl-th-iframe').length, 2, '最新楼层全部 iframe 必须保活');
    assert.equal(pool.getStats().totalTracked, 20, '全部 20 个槽位均应保持在池追踪表内以便滚动唤醒');
  } finally {
    globalThis.document = prevDoc;
  }
});
