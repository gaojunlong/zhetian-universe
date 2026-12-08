import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';

import { TavernShimRuntime } from '../../public/shim/tavern-shim.js?v=1.0.0';
import { computeFloorSignature, computeChunkSignature } from '../../public/core/chat-cold-store.js?v=1.0.0';
import { closeTopBaibaiLayer, ensureBaibaiShadowStyles, initBaibaiAppCompat, resetBaibaiStyleCacheForTest } from '../../public/compat/baibai-app-compat.js?v=1.0.0';
import { ExtensionEngine } from '../../public/shim/extension-engine.js?v=1.0.0';
import { installTavernGlobals } from '../../public/shim/tavern/globals-bridge.js?v=1.0.0';
import { TAVERN_EVENTS } from '../../public/shim/event-bus.js?v=1.0.0';
import { createChatRenderer } from '../../public/app/chat-renderer.js?v=1.0.0';
import { installLocalApiFetchInterceptor } from '../../public/core/local-api-proxy.js?v=1.0.0';
import { KNOWN_PLUGIN_IDB_NAMES } from '../../public/core/full-backup.js?v=1.0.0';
import { initQuickBar } from '../../public/app/quick-bar.js?v=1.0.0';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT_DIR = path.resolve(__dirname, '../..');

function createClassList(initial = []) {
  const set = new Set(initial);
  return {
    add(...cls) { for (const c of cls) set.add(c); },
    remove(...cls) { for (const c of cls) set.delete(c); },
    contains(c) { return set.has(c); },
    toggle(c, force) {
      if (force === undefined) {
        if (set.has(c)) { set.delete(c); return false; }
        set.add(c); return true;
      }
      if (force) set.add(c);
      else set.delete(c);
      return Boolean(force);
    },
  };
}

function createMockLocalStorage() {
  const store = new Map();
  return {
    getItem: (k) => (store.has(k) ? store.get(k) : null),
    setItem: (k, v) => { store.set(k, String(v)); },
    removeItem: (k) => { store.delete(k); },
    clear: () => { store.clear(); },
  };
}

test('P0-1: formatAsTavernRegexedString 实时合并 extensionSettings.regex（原地 push/修改/splice、display 隔离、disabled/空 depth 边界与去重）', () => {
  const prevLS = globalThis.localStorage;
  globalThis.localStorage = createMockLocalStorage();

  try {
    const shim = new TavernShimRuntime({
      cardId: 'test_bbs_regex',
      cardMeta: { name: '测试角色', firstMes: '' },
      rawRegexes: [],
      rawScripts: [],
    });
    shim.globalTavernRegexes = [];
    shim.tavernRegexes = [];
    shim.extensionSettings.regex = [];

    const sample = '正文前段\n<bbs_start>隐藏头</bbs_start><bbs_items>{"k":1}</bbs_items><bbs_vars>v</bbs_vars><bbs_end>尾</bbs_end>\n正文后段';

    // 1. 原地 push 新规则（不更换数组引用）
    const rule = {
      id: 'bbs_hide_tags',
      scriptName: 'BaiBai-Book 隐藏标签',
      findRegex: '/<bbs_(?:start|end|items|vars)>[\\s\\S]*?<\\/bbs_(?:start|end|items|vars)>/gi',
      replaceString: '',
      trimStrings: [],
      placement: [2],
      disabled: false,
      markdownOnly: true,
      promptOnly: false,
      minDepth: '',
      maxDepth: '',
      substituteRegex: 0,
    };
    shim.extensionSettings.regex.push(rule);

    const displayed = shim.formatAsTavernRegexedString(sample, 'ai_output', 'display', 3);
    assert.equal(displayed, '正文前段\n\n正文后段', 'display 渲染应隐藏 bbs 标签且不受空字符串 minDepth/maxDepth 阻断');

    // 2. prompt 通道绝不可被 markdownOnly: true, promptOnly: false 改写
    const prompted = shim.formatAsTavernRegexedString(sample, 'ai_output', 'prompt', 3);
    assert.equal(prompted, sample, 'prompt 通道必须完整保留原始标签');

    // 3. 原地切换 disabled: true 立即生效
    rule.disabled = true;
    const afterDisable = shim.formatAsTavernRegexedString(sample, 'ai_output', 'display', 3);
    assert.ok(afterDisable.includes('<bbs_items>{"k":1}</bbs_items>'), 'disabled: true 时正则不应隐藏 bbs_items');
    assert.ok(afterDisable.includes('<bbs_vars>v</bbs_vars>'), 'disabled: true 时正则不应隐藏 bbs_vars');

    // 4. 原地恢复并修改 replaceString，再测试与 globalTavernRegexes 同 ID / 同签名去重
    rule.disabled = false;
    rule.findRegex = '/foo/g';
    rule.replaceString = 'foo_bar';
    assert.equal(shim.formatAsTavernRegexedString('foo', 'ai_output', 'display', 0), 'foo_bar');

    shim.globalTavernRegexes = [
      {
        id: 'bbs_hide_tags',
        script_name: 'BaiBai-Book 隐藏标签',
        enabled: true,
        scope: 'global',
        find_regex: '/foo/g',
        replace_string: 'foo_bar',
        trim_strings: [],
        source: { ai_output: true },
        destination: { display: true, prompt: false },
      },
    ];
    assert.equal(
      shim.formatAsTavernRegexedString('foo', 'ai_output', 'display', 0),
      'foo_bar',
      '与 globalTavernRegexes 同 ID 时不应重复执行'
    );

    // 不同 ID 但相同签名也应去重
    rule.id = 'bbs_hide_tags_alias';
    assert.equal(
      shim.formatAsTavernRegexedString('foo', 'ai_output', 'display', 0),
      'foo_bar',
      '与 globalTavernRegexes 同签名时不应重复执行'
    );

    // 5. 原地 splice 移除规则立即生效
    shim.globalTavernRegexes = [];
    shim.extensionSettings.regex.splice(0, 1);
    assert.equal(
      shim.formatAsTavernRegexedString('foo', 'ai_output', 'display', 0),
      'foo',
      '原地 splice 删除规则后不应再命中'
    );
  } finally {
    globalThis.localStorage = prevLS;
  }
});

test('P0-2: computeFloorSignature 与 computeChunkSignature 检测 msg.extra 原地嵌套修改与循环引用兜底', () => {
  const longPrefix = 'A'.repeat(2048);
  const longSuffix = 'B'.repeat(2048);
  const msg = {
    _rev: 1,
    swipe_id: 0,
    swipes: ['hello'],
    mes: 'hello',
    variables: [{}],
    extra: {
      bbs_leaf: {
        id: 'leaf_1',
        text: `${longPrefix}X${longSuffix}`,
        createdAt: 1700000000000,
        swipe: 0,
      },
      bbs_hidden: false,
      bbs_omit: false,
      bbs_internal_notice: '',
    },
  };

  const fSig0 = computeFloorSignature(msg);
  const cSig0 = computeChunkSignature([msg]);

  // 原地修改长字符串正中间单个字符（不换 extra 引用、不改 _rev）
  msg.extra.bbs_leaf.text = `${longPrefix}Y${longSuffix}`;
  const fSig1 = computeFloorSignature(msg);
  const cSig1 = computeChunkSignature([msg]);
  assert.notEqual(fSig1, fSig0, '原地修改 bbs_leaf.text 中间单字符必须改变楼层签名');
  assert.notEqual(cSig1, cSig0, '原地修改 bbs_leaf.text 中间单字符必须改变分片签名');

  // 原地修改 bbs_hidden / bbs_omit / bbs_internal_notice
  msg.extra.bbs_hidden = true;
  const fSig2 = computeFloorSignature(msg);
  const cSig2 = computeChunkSignature([msg]);
  assert.notEqual(fSig2, fSig1, '原地修改 bbs_hidden 必须改变楼层签名');
  assert.notEqual(cSig2, cSig1, '原地修改 bbs_hidden 必须改变分片签名');

  msg.extra.bbs_omit = true;
  const fSig3 = computeFloorSignature(msg);
  const cSig3 = computeChunkSignature([msg]);
  assert.notEqual(fSig3, fSig2, '原地修改 bbs_omit 必须改变楼层签名');
  assert.notEqual(cSig3, cSig2, '原地修改 bbs_omit 必须改变分片签名');

  msg.extra.bbs_internal_notice = '已压缩';
  const fSig4 = computeFloorSignature(msg);
  const cSig4 = computeChunkSignature([msg]);
  assert.notEqual(fSig4, fSig3, '原地修改 bbs_internal_notice 必须改变楼层签名');
  assert.notEqual(cSig4, cSig3, '原地修改 bbs_internal_notice 必须改变分片签名');

  // 循环引用兜底不应抛错且仍能区分字段修改
  msg.extra.selfRef = msg.extra;
  const fCyc1 = computeFloorSignature(msg);
  const cCyc1 = computeChunkSignature([msg]);
  msg.extra.bbs_leaf.swipe = 2;
  const fCyc2 = computeFloorSignature(msg);
  const cCyc2 = computeChunkSignature([msg]);
  assert.notEqual(fCyc2, fCyc1, '含循环引用时 computeFloorSignature 回退哈希仍应稳定检测字段变更');
  assert.notEqual(cCyc2, cCyc1, '含循环引用时 computeChunkSignature 回退哈希仍应稳定检测字段变更');
});

test('P0-3: closeTopBaibaiLayer 按 3 级 Shadow DOM 顺序逐层关闭浮层，且 app.js 返回键链已接线', () => {
  // 1. 无 host 或无 shadowRoot 返回 false
  assert.equal(closeTopBaibaiLayer({ getElementById: () => null }), false);
  assert.equal(closeTopBaibaiLayer({ getElementById: () => ({ shadowRoot: null }) }), false);

  const events = [];
  const makeFakeEl = ({
    classes = [],
    textContent = '',
    visible = true,
    onClick = null,
    onDispatch = null,
    selectors = {},
  } = {}) => {
    const el = {
      isConnected: true,
      hidden: !visible,
      style: { display: visible ? 'flex' : 'none', visibility: 'visible', opacity: '1' },
      classList: createClassList(classes),
      textContent,
      querySelectorAll(sel) {
        return selectors[sel] || [];
      },
      click() {
        if (onClick) onClick(el);
      },
      dispatchEvent(ev) {
        if (onDispatch) onDispatch(ev, el);
        return true;
      },
    };
    return el;
  };

  // 构建 3 级可见弹层：topModal (取消按钮) -> subModal (无按钮走 mousedown) -> overlay (主面板关闭按钮)
  let topModal;
  const topCancelBtn = makeFakeEl({
    textContent: ' 取消 ',
    onClick: () => {
      events.push('topModal:clickCancel');
      topModal.style.display = 'none';
    },
  });
  topModal = makeFakeEl({
    classes: ['bbs-modal-mask', 'bbs-modal-mask-top'],
    selectors: { 'button, [role="button"]': [topCancelBtn] },
  });

  const subModal = makeFakeEl({
    classes: ['bbs-modal-mask'],
    onDispatch: (ev, el) => {
      events.push(`subModal:${ev.type}:${Boolean(ev.composed)}`);
      if (ev.type === 'mousedown') el.style.display = 'none';
    },
  });

  let overlay;
  const overlayCloseBtn = makeFakeEl({
    classes: ['bbs-icon-btn'],
    onClick: () => {
      events.push('overlay:clickClose');
      overlay.style.display = 'none';
    },
  });
  overlay = makeFakeEl({
    classes: ['bbs-overlay'],
    selectors: { '.bbs-head .bbs-icon-btn[title="关闭"]': [overlayCloseBtn] },
  });

  const mockDoc = {
    defaultView: {
      MouseEvent: class MockMouseEvent {
        constructor(type, init = {}) {
          this.type = type;
          Object.assign(this, init);
        }
      },
      KeyboardEvent: class MockKeyboardEvent {
        constructor(type, init = {}) {
          this.type = type;
          Object.assign(this, init);
        }
      },
      getComputedStyle: (el) => el.style,
    },
    getElementById(id) {
      if (id !== 'bbs-app-host') return null;
      return {
        shadowRoot: {
          querySelectorAll(sel) {
            if (sel === '.bbs-modal-mask-top') return [topModal];
            if (sel === '.bbs-modal-mask') return [subModal, topModal];
            if (sel === '.bbs-overlay') return [overlay];
            return [];
          },
        },
      };
    },
  };

  // 逐层关闭：1) topModal -> 2) subModal -> 3) overlay -> 4) false
  assert.equal(closeTopBaibaiLayer(mockDoc), true);
  assert.deepEqual(events, ['topModal:clickCancel']);

  assert.equal(closeTopBaibaiLayer(mockDoc), true);
  assert.deepEqual(events, ['topModal:clickCancel', 'subModal:mousedown:true']);

  assert.equal(closeTopBaibaiLayer(mockDoc), true);
  assert.deepEqual(events, ['topModal:clickCancel', 'subModal:mousedown:true', 'overlay:clickClose']);

  assert.equal(closeTopBaibaiLayer(mockDoc), false, '所有浮层不可见后应返回 false');

  // 2. 主面板无关闭按钮时应兜底派发 Escape keydown
  const escEvents = [];
  const overlayNoBtn = makeFakeEl({
    classes: ['bbs-overlay'],
    onDispatch: (ev, el) => {
      escEvents.push(`${ev.type}:${ev.key}`);
      el.style.display = 'none';
    },
  });
  const mockDocEsc = {
    defaultView: mockDoc.defaultView,
    getElementById: (id) => (id === 'bbs-app-host'
      ? {
        shadowRoot: {
          querySelectorAll: (sel) => (sel === '.bbs-overlay' ? [overlayNoBtn] : []),
        },
      }
      : null),
  };
  assert.equal(closeTopBaibaiLayer(mockDocEsc), true);
  assert.deepEqual(escEvents, ['keydown:Escape']);
  assert.equal(closeTopBaibaiLayer(mockDocEsc), false);

  // 3. 核验 public/app.js 返回键链接线与 Shadow DOM 样式兜底初始化
  const appJs = fs.readFileSync(path.join(ROOT_DIR, 'public/app.js'), 'utf8');
  assert.ok(
    appJs.includes("import { initBaibaiAppCompat, closeTopBaibaiLayer } from './compat/baibai-app-compat.js?v=1.0.0';"),
    'app.js 必须带 ?v=1.0.0 导入 initBaibaiAppCompat 与 closeTopBaibaiLayer'
  );
  assert.ok(
    appJs.includes('initBaibaiAppCompat();'),
    'app.js 必须调用 initBaibaiAppCompat() 启动 Shadow DOM 样式兜底'
  );
  const onBackIdx = appJs.indexOf('onBack: () => {');
  assert.ok(onBackIdx > 0, 'app.js 必须定义 onBack');
  const onBackSrc = appJs.slice(onBackIdx);
  const chatu8Pos = onBackSrc.indexOf('if (closeTopChatu8Layer()) return true;');
  const baibaiPos = onBackSrc.indexOf('if (closeTopBaibaiLayer()) return true;');
  assert.ok(baibaiPos > 0, 'app.js onBack 必须调用 closeTopBaibaiLayer()');
  assert.ok(chatu8Pos > 0 && baibaiPos > chatu8Pos, 'closeTopBaibaiLayer() 应位于 closeTopChatu8Layer() 之后');
});

test('P1-1: extension-engine 离线 Blob 沙箱加载能替换带 query/hash 的 ./index.css（单双引号）并剥离 query 映射 CSS 资产', async () => {
  const eng = new ExtensionEngine();
  eng._injectExtensionCssFromMemory = () => {};
  eng._buildCompatHostBlobMap = async () => new Map();

  const cssContent = '.bbs-overlay { color: #fff; }';
  const expectedCssUrl = `data:text/css;charset=utf-8,${encodeURIComponent(cssContent)}`;
  const jsContent = [
    "function au(e, t) { const n = new URL(e, t); n.searchParams.set('ver', '1.3.5'); return n.href; }",
    "const u1 = './index.css?ver=1.3.5';",
    'const u2 = "./index.css?ver=1.3.5#hash";',
    "const u3 = './index.css';",
    "const u4 = new URL('./index.css?ver=1.3.5#frag', import.meta.url);",
    "const u5 = au('./index.css', import.meta.url);",
    'export { u1, u2, u3, u4, u5 };',
  ].join('\n');

  const rec = {
    id: 'st-baibai-book',
    enabled: true,
    compatScanVer: 2,
    compatImports: {},
    files: {
      'dist/index.js': { mime: 'application/javascript', data: new TextEncoder().encode(jsContent).buffer },
      'dist/index.css': { mime: 'text/css', data: new TextEncoder().encode(cssContent).buffer },
    },
  };

  const mod = await eng._loadViaBlobFallback(rec, 'dist/index.js', 'dist/index.css');
  assert.equal(mod.u1, expectedCssUrl, '单引号 ./index.css?ver=1.3.5 应被替换为实际 CSS 资产 URL');
  assert.equal(mod.u2, expectedCssUrl, '双引号 ./index.css?ver=1.3.5#hash 应被替换为实际 CSS 资产 URL');
  assert.equal(mod.u3, expectedCssUrl, '无 query 的 ./index.css 应被替换为实际 CSS 资产 URL');
  assert.equal(
    mod.u4.href,
    expectedCssUrl,
    'new URL("./index.css?ver=1.3.5#frag", import.meta.url) 应剥离 query/hash 并映射至 dist/index.css'
  );
  assert.ok(
    mod.u5.startsWith('data:text/css;charset=utf-8,') && !mod.u5.startsWith('blob:'),
    '运行时 au("./index.css", import.meta.url) 追加 ?ver=1.3.5 后必须仍为有效 data:text/css URL 而非失效 blob: URL'
  );
});

test('P1-2: checkWorldInfo(chat, maxContext, isDryRun, globalScanData) 严格遵守 isDryRun 只读语义', async () => {
  const mockTarget = {
    location: new URL('http://127.0.0.1:18923/index.html'),
    fetch: async () => new Response('ok', { status: 200 }),
  };
  let lastActivateOpts = null;
  const mockSelf = {
    apiConfig: {},
    extensionSettings: {},
    chat: [],
    chatId: 'default',
    charName: '测试角',
    _installLocalApiFetchInterceptor: () => {},
    _ensureChatMetadataBridge: () => {},
    getUserName: () => '你',
    getChatMessages: () => [],
    worldbook: {
      getCharWorldbookNames: () => ({ primary: '柏宝测试书', additional: [] }),
      activateForText: async (text, opts) => {
        lastActivateOpts = { text, opts };
        return {
          beforeChar: [
            {
              uid: 101,
              world: '柏宝测试书',
              name: '海神岛设定',
              comment: '海神岛设定',
              content: '海神岛位于大海深处。',
              order: 50,
              depth: 2,
              role: 'system',
              constant: false,
              key: ['海神岛'],
              disable: false,
            },
          ],
          afterChar: [],
          atDepth: [],
          outlets: [],
        };
      },
    },
  };

  installTavernGlobals(mockSelf, mockTarget);
  const ctx = mockTarget.SillyTavern.getContext();

  let emittedCount = 0;
  const onActivated = () => { emittedCount += 1; };
  ctx.eventSource.on(ctx.eventTypes.WORLD_INFO_ACTIVATED, onActivated);

  try {
    // 1. isDryRun = true：纯只读，绝不触发 WORLD_INFO_ACTIVATED，且返回完整结构
    const dryRes = await ctx.checkWorldInfo(['前往海神岛'], 16000, true, { scenario: '大海航行' });
    assert.equal(emittedCount, 0, 'isDryRun=true 绝不可派发 WORLD_INFO_ACTIVATED');
    assert.equal(lastActivateOpts?.opts?.dryRun, true);
    assert.ok(lastActivateOpts?.text?.includes('大海航行'), '应纳入 globalScanData 文本参与只读扫描');
    assert.ok(dryRes.allActivatedEntries instanceof Set);
    assert.equal(dryRes.allActivatedEntries.size, 1);
    const [entry] = [...dryRes.allActivatedEntries];
    assert.equal(entry.world, '柏宝测试书');
    assert.equal(entry.comment, '海神岛设定');
    assert.equal(entry.content, '海神岛位于大海深处。');
    assert.equal(entry.order, 50);
    assert.equal(entry.position, 0);
    assert.equal(entry.depth, 2);

    // 2. isDryRun = false：正常扫描应触发 WORLD_INFO_ACTIVATED
    const liveRes = await ctx.checkWorldInfo(['前往海神岛'], 16000, false);
    assert.equal(liveRes.allActivatedEntries.size, 1);
    assert.equal(emittedCount, 1, 'isDryRun=false 时应正常派发 WORLD_INFO_ACTIVATED');
  } finally {
    ctx.eventSource.removeListener(ctx.eventTypes.WORLD_INFO_ACTIVATED, onActivated);
  }
});

test('P1-3: event-bus 导出 MORE_MESSAGES_LOADED，且 chat-renderer 在展开历史楼层与滑动窗口切换时派发', async () => {
  assert.equal(TAVERN_EVENTS.MORE_MESSAGES_LOADED, 'more_messages_loaded');

  const prevDoc = globalThis.document;
  const prevWin = globalThis.window;
  const prevLS = globalThis.localStorage;
  const prevMO = globalThis.MutationObserver;
  const prevRaf = globalThis.requestAnimationFrame;

  class MiniNode {
    constructor(tagName) {
      this.tagName = String(tagName || 'DIV').toUpperCase();
      this.nodeType = this.tagName === '#FRAGMENT' ? 11 : 1;
      this.childNodes = [];
      this.parentNode = null;
      this.attributes = new Map();
      this.listeners = new Map();
      this.style = {};
      this.dataset = {};
      this.className = '';
      this.textContent = '';
      this.innerHTML = '';
      this.scrollTop = 0;
      this.scrollHeight = 1000;
      this.clientHeight = 600;
      this.classList = createClassList();
    }
    get childElementCount() { return this.childNodes.length; }
    setAttribute(k, v) {
      this.attributes.set(k, String(v));
      if (k === 'class') this.className = String(v);
    }
    getAttribute(k) { return this.attributes.get(k) ?? null; }
    appendChild(child) {
      if (!child) return child;
      if (child.tagName === '#FRAGMENT') {
        for (const sub of [...child.childNodes]) this.appendChild(sub);
        return child;
      }
      child.parentNode = this;
      this.childNodes.push(child);
      return child;
    }
    append(...nodes) {
      for (const n of nodes) if (n && typeof n === 'object') this.appendChild(n);
    }
    replaceChildren(...nodes) {
      this.childNodes = [];
      for (const n of nodes) this.appendChild(n);
    }
    addEventListener(ev, fn) {
      if (!this.listeners.has(ev)) this.listeners.set(ev, []);
      this.listeners.get(ev).push(fn);
    }
    async triggerClick() {
      for (const fn of this.listeners.get('click') || []) {
        await fn({ preventDefault() {}, stopPropagation() {}, target: this, currentTarget: this });
      }
    }
    getBoundingClientRect() { return { top: 0, bottom: 100, left: 0, right: 300, width: 300, height: 100 }; }
    querySelectorAll(sel) {
      const out = [];
      const walk = (node) => {
        for (const c of node.childNodes) {
          if (
            (sel === 'button' && c.tagName === 'BUTTON')
            || (sel === '.mes' && c.className.split(/\s+/).includes('mes'))
          ) {
            out.push(c);
          }
          walk(c);
        }
      };
      walk(this);
      return out;
    }
    querySelector(sel) {
      return this.querySelectorAll(sel)[0] || null;
    }
  }

  try {
    globalThis.localStorage = createMockLocalStorage();
    globalThis.MutationObserver = undefined;
    globalThis.requestAnimationFrame = () => 0;
    globalThis.window = { toastr: { info() {}, success() {}, warning() {}, error() {} } };
    globalThis.document = {
      createElement: (tag) => new MiniNode(tag),
      createDocumentFragment: () => new MiniNode('#FRAGMENT'),
    };

    const chatEl = new MiniNode('div');
    const sheldMainEl = new MiniNode('div');
    sheldMainEl.appendChild(chatEl);

    const chat = Array.from({ length: 30 }, (_, i) => ({
      name: i % 2 === 0 ? '柏宝角' : '你',
      is_user: i % 2 === 1,
      is_system: false,
      mes: `第 ${i} 层内容`,
      swipes: [`第 ${i} 层内容`],
      swipe_id: 0,
      variables: [{}],
      extra: {},
    }));

    const fakeRuntime = {
      chatId: 'bbs_chat',
      chat,
      formatAsTavernRegexedString: (txt) => txt,
      saveChat() {},
      getVariablesReadonly: () => ({}),
      getVariables: () => ({}),
      replaceVariables() {},
      hydrateFloorVariablesRange: async () => {},
    };

    const emitted = [];
    const fakeBus = {
      async emit(ev, ...args) {
        emitted.push({ ev, args });
      },
    };
    const fakePool = {
      bindScrollRoot() {},
      releaseAllInContainer() {},
      mountOrParkSlot() {},
    };

    const renderer = createChatRenderer({
      chatEl,
      sheldMainEl,
      getRuntime: () => fakeRuntime,
      getRunAiGeneration: () => {},
      cardMeta: { name: '柏宝角' },
      bus: fakeBus,
      TAVERN_EVENTS,
      iframePool: fakePool,
    });

    const countMoreLoaded = () => emitted.filter((e) => e.ev === TAVERN_EVENTS.MORE_MESSAGES_LOADED).length;

    // 1. 首次普通渲染不派发 MORE_MESSAGES_LOADED
    renderer.setVisibleFloorLimit(10);
    await renderer.renderAllMessages();
    assert.equal(countMoreLoaded(), 0, '常规初始渲染不应误派发 MORE_MESSAGES_LOADED');

    // 2. 点击顶部折叠栏「展开前 20 层」应派发 MORE_MESSAGES_LOADED
    const expandBtn = chatEl.querySelectorAll('button').find((b) => b.textContent.includes('展开前'));
    assert.ok(expandBtn, '应渲染「展开前 N 层」按钮');
    await expandBtn.triggerClick();
    assert.equal(countMoreLoaded(), 1, '展开历史楼层后应派发 MORE_MESSAGES_LOADED');

    // 3. 跳层滑动窗口切换 jumpToFloorWindow 应派发 MORE_MESSAGES_LOADED
    await renderer.jumpToFloorWindow(0);
    assert.equal(countMoreLoaded(), 2, 'jumpToFloorWindow 切换窗口后应派发 MORE_MESSAGES_LOADED');
  } finally {
    globalThis.document = prevDoc;
    globalThis.window = prevWin;
    globalThis.localStorage = prevLS;
    globalThis.MutationObserver = prevMO;
    globalThis.requestAnimationFrame = prevRaf;
  }
});

test('P1-4: local-api-proxy 拦截 /api/plugins/baibaoku/v1/status（含 query），且 full-backup 收录 bbs_vec_local', async () => {
  const fakeWin = {
    location: new URL('http://127.0.0.1:18923/index.html'),
    fetch: async () => new Response('404', { status: 404 }),
  };
  installLocalApiFetchInterceptor({ apiConfig: {} }, fakeWin);

  const res1 = await fakeWin.fetch('/api/plugins/baibaoku/v1/status');
  assert.equal(res1.status, 200);
  assert.deepEqual(await res1.json(), { ok: true, data: { driver: { available: false } } });

  const res2 = await fakeWin.fetch('/api/plugins/baibaoku/v1/status?ts=1733472000&v=1.3.5', { method: 'GET' });
  assert.equal(res2.status, 200);
  assert.deepEqual(await res2.json(), { ok: true, data: { driver: { available: false } } });

  const resHead = await fakeWin.fetch('/api/plugins/baibaoku/v1/status?probe=1', { method: 'HEAD' });
  assert.equal(resHead.status, 200);

  assert.ok(KNOWN_PLUGIN_IDB_NAMES.includes('bbs_vec_local'), 'KNOWN_PLUGIN_IDB_NAMES 应包含 bbs_vec_local');
});

test('P1-5: quick-bar 存在 #bbs-topbar-button 时对 #bbs-menu-item 去重，且 mobile-compat.css 含柏宝书规则', () => {
  const prevWin = globalThis.window;
  const prevDoc = globalThis.document;
  const prevLS = globalThis.localStorage;
  const prevMO = globalThis.MutationObserver;

  try {
    globalThis.localStorage = createMockLocalStorage();
    globalThis.MutationObserver = undefined;
    globalThis.window = { getButtonEvent: (name) => `dl_script_btn:${name}` };

    const runQuickBar = (hasTopbarBtn) => {
      const barChildren = [];
      const bar = {
        id: 'script-buttons-bar',
        classList: createClassList(),
        children: barChildren,
        set innerHTML(_v) { barChildren.length = 0; },
        appendChild(node) { barChildren.push(node); return node; },
      };
      const extMenu = {
        id: 'extensionsMenu',
        children: [
          {
            id: 'bbs-menu-item',
            classList: createClassList(),
            textContent: '柏宝书',
          },
          {
            id: 'bbs-menu-wrapper',
            classList: createClassList(),
            textContent: '柏宝书入口包装',
            querySelector: (sel) => (sel === '#bbs-menu-item' ? { id: 'bbs-menu-item' } : null),
          },
          {
            id: 'other-ext-item',
            classList: createClassList(),
            textContent: '其他拓展工具',
          },
        ],
      };

      globalThis.document = {
        getElementById(id) {
          if (id === 'script-buttons-bar') return bar;
          if (id === 'extensionsMenu') return extMenu;
          if (id === 'bbs-topbar-button') return hasTopbarBtn ? { id: 'bbs-topbar-button' } : null;
          return null;
        },
        createElement(tag) {
          return {
            tagName: tag.toUpperCase(),
            type: '',
            className: '',
            textContent: '',
            title: '',
            addEventListener() {},
          };
        },
      };

      initQuickBar({
        runtime: { scriptButtonsMap: new Map() },
        cardMeta: { buttons: [] },
        bus: { on() {}, emit() {} },
        chatRenderer: { getVisibleFloorsSetting: () => 0 },
        preferredBuiltinOrder: [],
      });

      return barChildren.map((el) => el.textContent);
    };

    // 1. 存在 #bbs-topbar-button 时应跳过 #bbs-menu-item 及其包装项
    const labelsWithTopbar = runQuickBar(true);
    assert.equal(labelsWithTopbar.includes('柏宝书'), false, '存在 #bbs-topbar-button 时不应重复同步 #bbs-menu-item');
    assert.equal(labelsWithTopbar.includes('柏宝书入口包装'), false, '存在 #bbs-topbar-button 时不应重复同步含 #bbs-menu-item 的包装项');
    assert.equal(labelsWithTopbar.includes('其他拓展工具'), true, '其他拓展入口应正常同步');

    // 2. 不存在 #bbs-topbar-button 时应正常同步 #bbs-menu-item
    const labelsWithoutTopbar = runQuickBar(false);
    assert.equal(labelsWithoutTopbar.includes('柏宝书'), true, '无顶栏按钮时应保留 #bbs-menu-item 同步入口');
  } finally {
    globalThis.window = prevWin;
    globalThis.document = prevDoc;
    globalThis.localStorage = prevLS;
    globalThis.MutationObserver = prevMO;
  }

  // 3. 核验 mobile-compat.css 柏宝书层级与窄屏规则
  const mobileCss = fs.readFileSync(path.join(ROOT_DIR, 'public/styles/mobile-compat.css'), 'utf8');
  for (const snippet of [
    '#bbs-app-host',
    '.bbs-overlay',
    '#qr--bar.bbs-qr-bar',
    '.bbs-fp-host',
  ]) {
    assert.ok(mobileCss.includes(snippet), `mobile-compat.css 应包含 ${snippet}`);
  }
});

test('P1-6: ensureBaibaiShadowStyles 从 ExtensionEngine 内存直注 dist/index.css 至楼层界面与主面板 ShadowRoot', () => {
  const prevEngine = globalThis.__dlExtEngine;
  resetBaibaiStyleCacheForTest();

  try {
    const cssText = '.bbs-fp-drawer{display:grid;grid-template-rows:0fr}';
    globalThis.__dlExtEngine = {
      getVirtualFileRecord(extId, relPath) {
        if (extId === 'ST-BaiBai-Book' && relPath === 'dist/index.css') {
          return { mime: 'text/css', data: new TextEncoder().encode(cssText).buffer };
        }
        return null;
      },
    };

    class MockSheet {
      constructor() { this.text = ''; }
      replaceSync(t) { this.text = t; }
    }

    const fpShadow = { adoptedStyleSheets: [], querySelector: () => null };
    const mainShadowChildren = [];
    const mainShadow = {
      querySelector: (sel) => mainShadowChildren.find((n) => sel.includes(n.attrs['data-dl-bbs-css-fallback'] || '')) || null,
      appendChild: (node) => { mainShadowChildren.push(node); return node; },
    };

    const mockDoc = {
      defaultView: { CSSStyleSheet: MockSheet },
      getElementById: (id) => (id === 'bbs-app-host' ? { shadowRoot: mainShadow } : null),
      querySelectorAll: (sel) => (sel === '.bbs-fp-host' ? [{ shadowRoot: fpShadow }] : []),
      createElement: (tag) => ({
        tagName: tag.toUpperCase(),
        attrs: {},
        textContent: '',
        setAttribute(k, v) { this.attrs[k] = v; },
      }),
    };

    // 首次调用应向楼层 ShadowRoot 注入 adoptedStyleSheets、向无 adoptedStyleSheets 的主面板回退注入 <style>
    assert.equal(ensureBaibaiShadowStyles(mockDoc), 2);
    assert.equal(fpShadow.adoptedStyleSheets.length, 1);
    assert.equal(fpShadow.adoptedStyleSheets[0].text, cssText);
    assert.equal(mainShadowChildren.length, 1);
    assert.equal(mainShadowChildren[0].textContent, cssText);

    // 二次调用幂等，不重复注入
    assert.equal(ensureBaibaiShadowStyles(mockDoc), 0);
  } finally {
    resetBaibaiStyleCacheForTest();
    globalThis.__dlExtEngine = prevEngine;
  }
});

test('P1-7: adoptedStyleSheets 非空（已有主题/空表）不跳过注入且前置合并并幂等去重', () => {
  const prevEngine = globalThis.__dlExtEngine;
  resetBaibaiStyleCacheForTest();

  try {
    const cssText = '.bbs-fp-drawer{display:grid;grid-template-rows:0fr}';
    globalThis.__dlExtEngine = {
      getVirtualFileRecord(extId, relPath) {
        if (extId === 'ST-BaiBai-Book' && relPath === 'dist/index.css') {
          return { mime: 'text/css', data: new TextEncoder().encode(cssText).buffer };
        }
        return null;
      },
    };

    class MockSheet {
      constructor(initial = '') { this.text = initial; }
      replaceSync(t) { this.text = t; }
    }

    const themeSheet = new MockSheet(':host{--bbs-accent:#fa0}');
    const emptySheet = new MockSheet('');
    const fpShadow = { adoptedStyleSheets: [themeSheet, emptySheet], querySelector: () => null };

    const mockDoc = {
      defaultView: { CSSStyleSheet: MockSheet },
      getElementById: () => null,
      querySelectorAll: (sel) => (sel === '.bbs-fp-host' ? [{ shadowRoot: fpShadow }] : []),
    };

    assert.equal(ensureBaibaiShadowStyles(mockDoc), 1, '已有主题表/空表时仍应补注宿主基础样式');
    assert.equal(fpShadow.adoptedStyleSheets.length, 3);
    assert.equal(fpShadow.adoptedStyleSheets[0].text, cssText, '宿主基础样式应前置合并，不覆盖插件主题表');
    assert.equal(fpShadow.adoptedStyleSheets[1], themeSheet);
    assert.equal(fpShadow.adoptedStyleSheets[2], emptySheet);

    // 二次调用应按专属标记幂等去重
    assert.equal(ensureBaibaiShadowStyles(mockDoc), 0);
    assert.equal(fpShadow.adoptedStyleSheets.length, 3);
  } finally {
    resetBaibaiStyleCacheForTest();
    globalThis.__dlExtEngine = prevEngine;
  }
});

test('P1-8: 非标准 extId（ext_abc123 + display_name/homePage）在 baibai-app-compat 与 extension-engine 均能解析 dist/index.css', async () => {
  const prevEngine = globalThis.__dlExtEngine;
  resetBaibaiStyleCacheForTest();

  try {
    const cssText = '.bbs-fp-host .bbs-fp-bar{display:flex}';
    const eng = new ExtensionEngine();
    eng.extensions.set('ext_abc123', {
      id: 'ext_abc123',
      enabled: true,
      sourceUrl: 'https://github.com/demo-owner/ST-BaiBai-Book',
      manifest: {
        display_name: '柏宝书',
        homePage: 'https://github.com/demo-owner/ST-BaiBai-Book',
        js: 'dist/index.js',
      },
      files: {
        'dist/index.css': { mime: 'text/css', data: new TextEncoder().encode(cssText).buffer },
      },
    });
    globalThis.__dlExtEngine = eng;

    // 1. ExtensionEngine 通过 repo slug 别名命中虚拟文件与异步读取
    const vRec = eng.getVirtualFileRecord('ST-BaiBai-Book', 'dist/index.css');
    assert.ok(vRec?.data, 'getVirtualFileRecord 应通过 sourceUrl/homePage 仓库名兜底命中 ext_abc123');
    const readRes = await eng.readExtensionFile('st-baibai-book', 'dist/index.css');
    assert.equal(new TextDecoder('utf-8').decode(readRes.bytes), cssText);

    // 2. ensureBaibaiShadowStyles 即使仅靠 extensions Map 扫描也能注入
    class MockSheet {
      constructor() { this.text = ''; }
      replaceSync(t) { this.text = t; }
    }
    const fpShadow = { adoptedStyleSheets: [], querySelector: () => null };
    const mockDoc = {
      defaultView: { CSSStyleSheet: MockSheet },
      getElementById: () => null,
      querySelectorAll: (sel) => (sel === '.bbs-fp-host' ? [{ shadowRoot: fpShadow }] : []),
    };
    assert.equal(ensureBaibaiShadowStyles(mockDoc), 1);
    assert.equal(fpShadow.adoptedStyleSheets[0].text, cssText);
  } finally {
    resetBaibaiStyleCacheForTest();
    globalThis.__dlExtEngine = prevEngine;
  }
});

test('P1-9: globals-bridge attachShadow 钩子支持异步设 className 与 closed shadowRoot 自动补注，且 fallback <style> 防 innerHTML 擦除', async () => {
  const prevEngine = globalThis.__dlExtEngine;
  resetBaibaiStyleCacheForTest();

  try {
    const cssText = '.bbs-fp-drawer{overflow:hidden}';
    globalThis.__dlExtEngine = {
      getVirtualFileRecord(extId, relPath) {
        if (extId === 'ST-BaiBai-Book' && relPath === 'dist/index.css') {
          return { mime: 'text/css', data: new TextEncoder().encode(cssText).buffer };
        }
        return null;
      },
    };

    const moObservers = [];
    class FakeMutationObserver {
      constructor(cb) {
        this.cb = cb;
        this.target = null;
        moObservers.push(this);
      }
      observe(target) { this.target = target; }
      disconnect() { this.disconnected = true; }
      trigger(records = []) { this.cb(records); }
    }

    class FakeShadowRoot {
      constructor() {
        this.children = [];
      }
      prepend(node) { this.children.unshift(node); return node; }
      appendChild(node) { this.children.push(node); return node; }
      querySelector(sel) {
        if (sel.includes('data-dl-bbs-css-fallback')) {
          return this.children.find((n) => n.attrs?.['data-dl-bbs-css-fallback'] === '1') || null;
        }
        return null;
      }
      querySelectorAll() { return []; }
      wipeInnerHtml() {
        this.children.length = 0;
        for (const obs of moObservers) {
          if (obs.target === this && !obs.disconnected) obs.trigger([]);
        }
      }
    }

    class FakeElement {
      constructor(ownerDocument) {
        this.ownerDocument = ownerDocument;
        this.id = '';
        this.className = '';
        this.classList = createClassList();
        this.shadowRoot = null;
      }
      hasAttribute() { return false; }
      attachShadow(init) {
        const sr = new FakeShadowRoot();
        if (init?.mode !== 'closed') this.shadowRoot = sr;
        return sr;
      }
    }

    const fakeWin = {
      location: new URL('http://127.0.0.1:18923/index.html'),
      Element: FakeElement,
      MutationObserver: FakeMutationObserver,
      addEventListener() {},
      removeEventListener() {},
    };
    const fakeDoc = {
      defaultView: fakeWin,
      getElementById: () => null,
      querySelectorAll: () => [],
      createElement: (tag) => ({
        tagName: tag.toUpperCase(),
        attrs: {},
        textContent: '',
        setAttribute(k, v) { this.attrs[k] = v; },
      }),
    };
    fakeWin.document = fakeDoc;

    // 安装 globals-bridge 的 attachShadow 钩子并初始化柏宝书兼容层
    installTavernGlobals({
      apiConfig: {},
      extensionSettings: {},
      chat: [],
      chatId: 'default',
      charName: '测试',
      _installLocalApiFetchInterceptor: () => {},
      _ensureChatMetadataBridge: () => {},
      getUserName: () => '你',
      getChatMessages: () => [],
      worldbook: { getCharWorldbookNames: () => ({ primary: '', additional: [] }) },
    }, fakeWin);

    const dispose = initBaibaiAppCompat(fakeDoc);
    try {
      // 先 attachShadow(mode: 'closed')，再同步设置 className = 'bbs-fp-host'（依赖 microtask 回调 + WeakMap 追踪）
      const hostEl = new FakeElement(fakeDoc);
      const closedSr = hostEl.attachShadow({ mode: 'closed' });
      assert.equal(hostEl.shadowRoot, null, 'closed shadowRoot 不暴露 el.shadowRoot');
      assert.equal(fakeWin.__dlGetShadowRoot(hostEl), closedSr, '__dlGetShadowRoot 应返回 closed shadowRoot');
      hostEl.className = 'bbs-fp-host';
      hostEl.classList.add('bbs-fp-host');

      // 等待 queueMicrotask 触发钩子
      await Promise.resolve();
      await Promise.resolve();

      assert.equal(closedSr.children.length, 1, 'microtask 钩子应为异步设 className 的 closed shadowRoot 注入 fallback <style>');
      assert.equal(closedSr.children[0].textContent, cssText);

      // 模拟插件覆盖 sr.innerHTML 擦除 <style>，应自动防擦除补回
      closedSr.wipeInnerHtml();
      assert.equal(closedSr.children.length, 1, 'sr.innerHTML 擦除后应通过 MutationObserver 自动补回 <style>');
      assert.equal(closedSr.children[0].textContent, cssText);
    } finally {
      dispose();
    }
  } finally {
    resetBaibaiStyleCacheForTest();
    globalThis.__dlExtEngine = prevEngine;
  }
});

test('P1-10: 旧 IDB 缺失 dist/index.css 时通过 ensureExtensionAsset 单飞自愈补拉、落盘并注入 ShadowRoot', async () => {
  const prevEngine = globalThis.__dlExtEngine;
  const prevFetch = globalThis.fetch;
  resetBaibaiStyleCacheForTest();

  try {
    const healedCss = '.bbs-fp-drawer{grid-template-rows:0fr;transition:grid-template-rows .2s}';
    let fetchCalls = 0;
    globalThis.fetch = async (url) => {
      fetchCalls += 1;
      if (String(url).includes('/dist/index.css')) {
        return new Response(healedCss, {
          status: 200,
          headers: { 'Content-Type': 'text/css; charset=utf-8' },
        });
      }
      return new Response('Not Found', { status: 404 });
    };

    const eng = new ExtensionEngine();
    const putRecords = [];
    const invalidatedIds = [];
    eng._dbPut = async (rec) => { putRecords.push(rec); };
    eng._invalidateSwCache = async (id) => { invalidatedIds.push(id); };

    // 模拟旧版已安装记录：缺少 dist/index.css，但保留了 sourceUrl
    eng.extensions.set('ext_old_bbs', {
      id: 'ext_old_bbs',
      enabled: true,
      sourceUrl: 'https://github.com/demo-owner/ST-BaiBai-Book',
      manifest: { display_name: '柏宝书', js: 'dist/index.js' },
      files: {
        'dist/index.js': { mime: 'application/javascript', data: new TextEncoder().encode('export default 1;').buffer },
      },
    });
    globalThis.__dlExtEngine = eng;

    // 1. 并发调用 ensureExtensionAsset 应单飞去重，仅发起 1 次远端拉取
    const [r1, r2] = await Promise.all([
      eng.ensureExtensionAsset('ST-BaiBai-Book', 'dist/index.css'),
      eng.ensureExtensionAsset('ext_old_bbs', 'dist/index.css'),
    ]);
    assert.equal(fetchCalls, 1, '并发补拉同一缺失资源必须单飞去重');
    assert.equal(new TextDecoder('utf-8').decode(r1.bytes), healedCss);
    assert.equal(new TextDecoder('utf-8').decode(r2.bytes), healedCss);
    assert.equal(putRecords.length, 1, '补拉后应写回 IDB');
    assert.deepEqual(invalidatedIds, ['ext_old_bbs'], '补拉后应通知 SW 失效缓存');
    assert.ok(eng.extensions.get('ext_old_bbs').files['dist/index.css'], '内存记录应包含补拉后的 dist/index.css');

    // 2. 删除内存文件后，验证 ensureBaibaiShadowStyles 触发异步自愈并自动完成注入
    delete eng.extensions.get('ext_old_bbs').files['dist/index.css'];
    resetBaibaiStyleCacheForTest();
    class MockSheet {
      constructor() { this.text = ''; }
      replaceSync(t) { this.text = t; }
    }
    const fpShadow = { adoptedStyleSheets: [], querySelector: () => null };
    const mockDoc = {
      defaultView: { CSSStyleSheet: MockSheet },
      getElementById: () => null,
      querySelectorAll: (sel) => (sel === '.bbs-fp-host' ? [{ shadowRoot: fpShadow }] : []),
    };

    assert.equal(ensureBaibaiShadowStyles(mockDoc), 0, '同步未命中时触发异步自愈');
    await new Promise((r) => setTimeout(r, 20));
    assert.equal(fpShadow.adoptedStyleSheets.length, 1, '异步自愈完成后应自动补注到 ShadowRoot');
    assert.equal(fpShadow.adoptedStyleSheets[0].text, healedCss);
  } finally {
    resetBaibaiStyleCacheForTest();
    globalThis.__dlExtEngine = prevEngine;
    globalThis.fetch = prevFetch;
  }
});

test('P1-11: sw.js 支持按 sourceUrl/homePage 仓库名别名命中，且 dl_ext_cache_invalidate 清理别名缓存残留', async () => {
  const swSrc = fs.readFileSync(path.join(ROOT_DIR, 'public/sw.js'), 'utf8');
  const listeners = new Map();
  let dbRecords = [
    {
      id: 'ext_abc123',
      sourceUrl: 'https://github.com/demo-owner/ST-BaiBai-Book',
      manifest: { display_name: '柏宝书', homePage: 'https://github.com/demo-owner/ST-BaiBai-Book' },
      files: {
        'dist/index.css': { mime: 'text/css; charset=utf-8', data: new TextEncoder().encode('.v1{color:red}').buffer },
      },
    },
  ];

  const fakeIndexedDB = {
    open() {
      const req = { result: null, onupgradeneeded: null, onsuccess: null, onerror: null };
      const db = {
        objectStoreNames: { contains: () => true },
        createObjectStore() {},
        transaction() {
          return {
            objectStore() {
              return {
                get(key) {
                  const r = { result: null, onsuccess: null, onerror: null };
                  queueMicrotask(() => {
                    r.result = dbRecords.find((x) => x.id === key) || undefined;
                    r.onsuccess?.();
                  });
                  return r;
                },
                getAll() {
                  const r = { result: [], onsuccess: null, onerror: null };
                  queueMicrotask(() => {
                    r.result = dbRecords.slice();
                    r.onsuccess?.();
                  });
                  return r;
                },
              };
            },
          };
        },
      };
      queueMicrotask(() => {
        req.result = db;
        req.onsuccess?.();
      });
      return req;
    },
  };

  const sandbox = {
    URL,
    Response,
    TextDecoder,
    TextEncoder,
    Uint8Array,
    Map,
    Set,
    Promise,
    Date,
    console,
    indexedDB: fakeIndexedDB,
    fetch: async () => new Response('network 404', { status: 404 }),
    self: {
      location: { origin: 'http://127.0.0.1:18923' },
      skipWaiting() {},
      clients: {
        claim: async () => {},
        matchAll: async () => [],
      },
      addEventListener(type, fn) {
        listeners.set(type, fn);
      },
    },
  };
  vm.runInNewContext(swSrc, sandbox);

  const fetchSw = async (pathname) => {
    let respPromise = null;
    listeners.get('fetch')({
      request: { url: `http://127.0.0.1:18923${pathname}`, method: 'GET' },
      respondWith(p) { respPromise = p; },
    });
    assert.ok(respPromise, 'SW 应拦截 /scripts/extensions/third-party/ 请求');
    return respPromise;
  };

  // 1. 首次通过别名 ST-BaiBai-Book 请求，应命中 ext_abc123 的 v1 CSS 并写入别名缓存
  const res1 = await fetchSw('/scripts/extensions/third-party/ST-BaiBai-Book/dist/index.css');
  assert.equal(res1.status, 200);
  assert.equal(await res1.text(), '.v1{color:red}');

  // 2. 更新 IDB 为 v2，并以真实 id=ext_abc123 发送 dl_ext_cache_invalidate
  dbRecords = [
    {
      ...dbRecords[0],
      files: {
        'dist/index.css': { mime: 'text/css; charset=utf-8', data: new TextEncoder().encode('.v2{color:green}').buffer },
      },
    },
  ];
  let ackPayload = null;
  listeners.get('message')({
    data: { type: 'dl_ext_cache_invalidate', id: 'ext_abc123' },
    ports: [{ postMessage(p) { ackPayload = p; } }],
  });
  assert.equal(ackPayload?.ok, true);

  // 3. 再次通过别名 ST-BaiBai-Book 请求，应读到最新 v2（无旧别名缓存残留）
  const res2 = await fetchSw('/scripts/extensions/third-party/ST-BaiBai-Book/dist/index.css');
  assert.equal(res2.status, 200);
  assert.equal(await res2.text(), '.v2{color:green}');
});
