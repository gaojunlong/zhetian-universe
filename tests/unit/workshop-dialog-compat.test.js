import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';

import { installTavernGlobals } from '../../public/shim/tavern/globals-bridge.js?v=1.0.0';

const ROOT_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');

function extractPowerRuntimeIife(appJsSrc) {
  const start = appJsSrc.indexOf('(function setupDisplayAndPowerRuntimeHooks()');
  assert.ok(start >= 0, 'public/app.js 应包含 setupDisplayAndPowerRuntimeHooks');
  const endMarker = '\n// 实时同步 16 套角色卡主题';
  const end = appJsSrc.indexOf(endMarker, start);
  assert.ok(end > start, '应能定位 setupDisplayAndPowerRuntimeHooks 结束边界');
  return appJsSrc.slice(start, end);
}

function createMockElementClass() {
  class MockStyleEl {
    constructor() {
      this.attrs = new Map();
      this.textContent = '';
    }
    setAttribute(k, v) {
      this.attrs.set(String(k).toLowerCase(), String(v));
    }
    hasAttribute(k) {
      return this.attrs.has(String(k).toLowerCase());
    }
    getAttribute(k) {
      return this.attrs.get(String(k).toLowerCase()) ?? null;
    }
  }

  class MockShadowRoot {
    constructor() {
      this.adoptedStyleSheets = [];
      this.children = [];
    }
    appendChild(node) {
      this.children.push(node);
      return node;
    }
    querySelector(sel) {
      if (sel === 'style[data-dl-ws-compat]') {
        return this.children.find((c) => c.hasAttribute?.('data-dl-ws-compat')) || null;
      }
      if (sel === 'style[data-dl-power-style="1"]') {
        return this.children.find((c) => c.getAttribute?.('data-dl-power-style') === '1') || null;
      }
      return null;
    }
  }

  class MockElement {
    constructor(doc) {
      this.attrs = new Map();
      this.ownerDocument = doc;
      this.id = '';
      this.showPopover = () => {};
      this.hidePopover = () => {};
    }
    setAttribute(k, v) {
      this.attrs.set(String(k).toLowerCase(), String(v));
    }
    hasAttribute(k) {
      return this.attrs.has(String(k).toLowerCase());
    }
    attachShadow() {
      return new MockShadowRoot();
    }
  }

  const fakeDoc = {
    documentElement: { dataset: {} },
    createElement(tag) {
      if (String(tag).toLowerCase() === 'style') return new MockStyleEl();
      return new MockElement(fakeDoc);
    },
    querySelectorAll() {
      return [];
    },
  };

  return { MockElement, MockStyleEl, MockShadowRoot, fakeDoc };
}

test('app.js: 工坊 ShadowRoot (data-dl-workshop / data-cygf-workshop) 豁免 sharedPowerSheet，普通 ShadowRoot 仍挂载，且跨域 message 唤醒空闲休眠', async () => {
  const appJs = fs.readFileSync(path.join(ROOT_DIR, 'public/app.js'), 'utf8');
  const iifeCode = extractPowerRuntimeIife(appJs);
  const { MockElement, fakeDoc } = createMockElementClass();

  class MockCSSStyleSheet {
    constructor() {
      this.cssText = '';
    }
    replaceSync(txt) {
      this.cssText = String(txt || '');
    }
  }

  const listeners = new Map();
  const scheduledTimers = [];
  let nextTimerId = 1;

  const mockWin = {
    document: fakeDoc,
    navigator: { maxTouchPoints: 0 },
    matchMedia: () => ({ matches: false, media: '', addEventListener() {} }),
    addEventListener(type, fn) {
      if (!listeners.has(type)) listeners.set(type, []);
      listeners.get(type).push(fn);
    },
    dispatchEvent() {},
    Event: class { constructor(t) { this.type = t; } },
    CustomEvent: class { constructor(t, o) { this.type = t; this.detail = o?.detail; } },
  };

  const sandbox = {
    window: mockWin,
    document: fakeDoc,
    navigator: mockWin.navigator,
    Element: MockElement,
    CSSStyleSheet: MockCSSStyleSheet,
    WeakRef,
    queueMicrotask,
    Promise,
    Date,
    setTimeout: (fn, ms) => {
      const id = nextTimerId++;
      scheduledTimers.push({ id, fn, ms, cleared: false });
      return id;
    },
    clearTimeout: (id) => {
      const hit = scheduledTimers.find((t) => t.id === id);
      if (hit) hit.cleared = true;
    },
  };

  vm.runInNewContext(iifeCode, sandbox);

  // 1. 先设属性再 attachShadow：斗罗/龙族创意工坊均不挂载 sharedPowerSheet
  const dlHost = fakeDoc.createElement('div');
  dlHost.setAttribute('data-dl-workshop', '');
  const dlSr = dlHost.attachShadow({ mode: 'closed' });
  assert.equal(dlSr.adoptedStyleSheets.length, 0, 'data-dl-workshop 应豁免挂载 sharedPowerSheet');

  const cygfHost = fakeDoc.createElement('div');
  cygfHost.setAttribute('data-cygf-workshop', '');
  const cygfSr = cygfHost.attachShadow({ mode: 'closed' });
  assert.equal(cygfSr.adoptedStyleSheets.length, 0, 'data-cygf-workshop 应豁免挂载 sharedPowerSheet');

  // 2. 先 attachShadow 后设属性：微任务复检自动卸载 sharedPowerSheet
  const lateHost = fakeDoc.createElement('div');
  const lateSr = lateHost.attachShadow({ mode: 'closed' });
  assert.equal(lateSr.adoptedStyleSheets.length, 1);
  lateHost.setAttribute('data-dl-workshop', '');
  await new Promise((r) => setTimeout(r, 0));
  assert.equal(lateSr.adoptedStyleSheets.length, 0, '后打 data-dl-workshop 属性应在微任务剥离 sharedPowerSheet');

  // 3. 普通 ShadowRoot 仍正常挂载 sharedPowerSheet
  const normalHost = fakeDoc.createElement('div');
  const normalSr = normalHost.attachShadow({ mode: 'open' });
  assert.equal(normalSr.adoptedStyleSheets.length, 1, '普通 ShadowRoot 应继续挂载 sharedPowerSheet');
  const sharedSheet = normalSr.adoptedStyleSheets[0];

  // 4. 触发 4s 空闲休眠：进入 dlIdle=1 并向 sharedPowerSheet 注入 paused
  const initialIdleTimer = scheduledTimers.find((t) => !t.cleared && t.ms === 4000);
  assert.ok(initialIdleTimer, '应注册 4000ms 空闲定时器');
  initialIdleTimer.fn();
  assert.equal(fakeDoc.documentElement.dataset.dlIdle, '1');
  assert.ok(sharedSheet.cssText.includes('animation-play-state: paused !important'));

  const msgHandlers = listeners.get('message') || [];
  assert.ok(msgHandlers.length > 0, '应注册 message 监听器以唤醒跨域 iframe 交互');

  // 5. 同窗普通消息（source === window 且非 cygf）不误打断空闲休眠
  msgHandlers.forEach((fn) => fn({ source: mockWin, data: { ping: 1 } }));
  assert.equal(fakeDoc.documentElement.dataset.dlIdle, '1', '同窗普通消息不应误打断空闲休眠');

  // 6. 跨域/子 iframe 消息立即唤醒并解除 dlIdle 与 paused
  const fakeIframeWin = {};
  msgHandlers.forEach((fn) => fn({ source: fakeIframeWin, data: { cygf: 1, action: 'import' } }));
  assert.equal(fakeDoc.documentElement.dataset.dlIdle, undefined, '跨域 iframe message 应清除 dlIdle');
  assert.equal(sharedSheet.cssText, '', '唤醒后 sharedPowerSheet 应清空 paused 规则');
});

test('globals-bridge.js: 对 data-dl-workshop 与 data-cygf-workshop 注入防冻结补丁与四向定位回退，且保留 __dlRegisterShadowHook', async () => {
  const { MockElement, fakeDoc } = createMockElementClass();
  const fakeWin = {
    document: fakeDoc,
    Element: MockElement,
    location: { origin: 'http://127.0.0.1:18923', href: 'http://127.0.0.1:18923/index.html' },
    fetch: async () => ({ ok: true, json: async () => ({}) }),
    eventSource: { on() {}, emit() {} },
  };

  installTavernGlobals(
    {
      apiConfig: {},
      extensionSettings: {},
      chat: [],
      chatId: 'default',
      charName: '测试',
      _installLocalApiFetchInterceptor: () => {},
      _ensureChatMetadataBridge: () => {},
      getUserName: () => '你',
      getChatMessages: () => [],
      worldbook: {
        getWorldbookNames: () => [],
        getGlobalWorldbookNames: () => [],
        getCharWorldbookNames: () => ({ primary: null, additional: [] }),
      },
      getVariables: () => ({}),
      getVariablesReadonly: () => ({}),
    },
    fakeWin,
  );

  const hookPhases = [];
  assert.equal(typeof fakeWin.__dlRegisterShadowHook, 'function');
  assert.equal(typeof fakeWin.__dlGetShadowRoot, 'function');
  const unreg = fakeWin.__dlRegisterShadowHook((hostEl, sr, _doc, phase) => {
    hookPhases.push({ hostEl, sr, phase });
  });

  // 斗罗创意工坊宿主
  const dlHost = fakeDoc.createElement('div');
  dlHost.setAttribute('data-dl-workshop', '');
  assert.equal(dlHost.showPopover, undefined, 'data-dl-workshop 应禁用 showPopover');
  const dlSr = dlHost.attachShadow({ mode: 'closed' });

  // 龙族创意工坊宿主（模拟先 attachShadow 后设属性）
  const cygfHost = fakeDoc.createElement('div');
  const cygfSr = cygfHost.attachShadow({ mode: 'closed' });
  cygfHost.setAttribute('data-cygf-workshop', '');
  assert.equal(cygfHost.showPopover, undefined, 'data-cygf-workshop 应禁用 showPopover');

  await new Promise((r) => setTimeout(r, 0));

  for (const [label, sr] of [['data-dl-workshop', dlSr], ['data-cygf-workshop', cygfSr]]) {
    const styleEl = sr.querySelector('style[data-dl-ws-compat]');
    assert.ok(styleEl, `${label} 应注入 style[data-dl-ws-compat]`);
    assert.ok(
      styleEl.textContent.includes('.ov .layer { top: 0; right: 0; bottom: 0; left: 0; animation-play-state: running !important; }'),
      `${label} 应包含 .ov .layer 四向定位回退与防冻结规则`,
    );
    assert.ok(
      styleEl.textContent.includes('.ov .layer *, .ov .layer *::before, .ov .layer *::after, .ov .dlg, .ov .dlg * { animation-play-state: running !important; }'),
      `${label} 应包含确认框内部元素防冻结规则`,
    );
  }

  assert.equal(fakeWin.__dlGetShadowRoot(dlHost), dlSr);
  assert.equal(fakeWin.__dlGetShadowRoot(cygfHost), cygfSr);
  assert.ok(hookPhases.some((h) => h.hostEl === dlHost && h.phase === 'sync'));
  assert.ok(hookPhases.some((h) => h.hostEl === dlHost && h.phase === 'microtask'));
  unreg();
});

test('mobile-compat.css: 同时约束 [data-dl-workshop] 与 [data-cygf-workshop] 层级低于 .dl-modal', () => {
  const css = fs.readFileSync(path.join(ROOT_DIR, 'public/styles/mobile-compat.css'), 'utf8');
  assert.ok(css.includes('[data-dl-workshop],'));
  assert.ok(css.includes('[data-cygf-workshop] {'));
  assert.ok(css.includes('z-index: 2147482950 !important;'));
});
