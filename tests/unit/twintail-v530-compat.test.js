import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { bus, TAVERN_EVENTS } from '../../public/shim/event-bus.js?v=1.0.4';
import { installTavernGlobals } from '../../public/shim/tavern/globals-bridge.js?v=1.0.4';
import { installLocalApiFetchInterceptor } from '../../public/core/local-api-proxy.js?v=1.0.4';
import { ExtensionEngine } from '../../public/shim/extension-engine.js?v=1.0.4';
import { initTwintailAppCompat, closeTopTwintailLayer } from '../../public/compat/twintail-app-compat.js?v=1.0.4';
import { initQuickBar } from '../../public/app/quick-bar.js?v=1.0.4';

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

test('twintail v5.3.0 [批次A]: managers-ui 保留 export_with/button 且 storage-idb 迁移 dl_app_global_script_trees_v1', () => {
  const managersSrc = fs.readFileSync(path.join(ROOT_DIR, 'public/shim/managers-ui.js'), 'utf8');
  const normMatch = managersSrc.match(/function normalizeScriptNode\(raw\)\s*\{[\s\S]*?\n\}/);
  assert.ok(normMatch, 'managers-ui.js 应定义 normalizeScriptNode');

  // 直接执行 normalizeScriptNode 逻辑验证保留 export_with 与 button
  const makeScriptId = () => 'script_test_id';
  const normalizeScriptNode = new Function('makeScriptId', `${normMatch[0]}\nreturn normalizeScriptNode;`)(makeScriptId);
  const normalized = normalizeScriptNode({
    type: 'script',
    id: 'twintail_v530',
    name: '双马尾插件',
    enabled: true,
    content: 'console.log("tt")',
    button: {
      enabled: true,
      buttons: [{ name: '🎀 双马尾插件', visible: true }],
    },
    export_with: {
      version: '5.3.0',
      author: 'twintail',
    },
  });
  assert.equal(normalized.type, 'script');
  assert.deepEqual(normalized.button, {
    enabled: true,
    buttons: [{ name: '🎀 双马尾插件', visible: true }],
  });
  assert.deepEqual(normalized.export_with, {
    version: '5.3.0',
    author: 'twintail',
  });

  const storageSrc = fs.readFileSync(path.join(ROOT_DIR, 'public/core/storage-idb.js'), 'utf8');
  const migrateMatch = storageSrc.match(/const MIGRATE_EXACT_KEYS\s*=\s*\[[\s\S]*?\];/);
  assert.ok(migrateMatch, 'storage-idb.js 应定义 MIGRATE_EXACT_KEYS');
  assert.ok(
    migrateMatch[0].includes("'dl_app_global_script_trees_v1'"),
    'MIGRATE_EXACT_KEYS 应包含 dl_app_global_script_trees_v1'
  );
});

test('twintail v5.3.0 [批次A]: event-bus PRESET_CHANGED 与 globals-bridge getContext/ToolManager/TavernHelper.getButtonEvent', async () => {
  assert.equal(TAVERN_EVENTS.PRESET_CHANGED, 'preset_changed');

  const prevWin = globalThis.window;
  const mockTarget = {
    location: new URL('http://127.0.0.1:18923/index.html'),
    fetch: async () => new Response('ok', { status: 200 }),
  };
  const mockSelf = {
    apiConfig: { baseUrl: 'https://api.example.com/v1', model: 'gpt-4o', stream: true },
    extensionSettings: {},
    chat: [],
    chatId: 'default',
    charName: '测试角色',
    charAvatarId: 'test.png',
    cardMeta: {},
    extensionPrompts: new Map(),
    promptPipeline: { sharedDefines: {}, initialVariables: {} },
    worldbook: {
      getWorldbookNames: () => [],
      getGlobalWorldbookNames: () => [],
      getCharWorldbookNames: () => ({ primary: null, additional: [] }),
      getChatWorldbookName: () => null,
    },
    _installLocalApiFetchInterceptor: () => {},
    saveExtensionSettings: () => {},
    saveExtensionSettingsDebounced: () => {},
  };

  try {
    globalThis.window = mockTarget;
    installTavernGlobals(mockSelf, mockTarget);

    const ctx = mockTarget.SillyTavern.getContext();
    assert.ok(ctx.eventSource, 'getContext() 必须暴露 eventSource');
    assert.equal(typeof ctx.eventSource.makeFirst, 'function');
    assert.equal(typeof ctx.eventSource.removeListener, 'function');
    assert.equal(typeof ctx.eventSource.off, 'function');

    // 验证 makeFirst 优先执行与 removeListener / off 解绑
    const order = [];
    const fnNormal = () => order.push('normal');
    const fnFirst = () => order.push('first');
    const testEv = 'twintail_test_ev_priority';
    ctx.eventSource.on(testEv, fnNormal);
    ctx.eventSource.makeFirst(testEv, fnFirst);
    await bus.emit(testEv);
    assert.deepEqual(order, ['first', 'normal']);

    ctx.eventSource.removeListener(testEv, fnFirst);
    ctx.eventSource.off(testEv, fnNormal);
    order.length = 0;
    await bus.emit(testEv);
    assert.deepEqual(order, []);

    // 验证 chatCompletionSettings 新增字段与动态 stream_openai
    const ccs = ctx.chatCompletionSettings;
    assert.equal(ccs.custom_api_format, 'openai_compat');
    assert.equal(ccs.custom_prompt_post_processing, '');
    assert.equal(ccs.stream_openai, true);
    mockSelf.apiConfig.stream = false;
    assert.equal(ccs.stream_openai, false);
    ccs.stream_openai = true;
    assert.equal(mockSelf.apiConfig.stream, true);

    // 验证 ToolManager.isToolCallingSupported() === true 与注册/注销
    assert.equal(ctx.ToolManager.isToolCallingSupported(), true);
    ctx.ToolManager.registerFunctionTool({ name: 'tt_tool', description: 'demo' });
    assert.equal(ctx.ToolManager.tools.some((t) => t.name === 'tt_tool'), true);
    ctx.ToolManager.unregisterFunctionTool('tt_tool');
    assert.equal(ctx.ToolManager.tools.some((t) => t.name === 'tt_tool'), false);

    // 验证 TavernHelper.getButtonEvent
    assert.equal(typeof mockTarget.TavernHelper.getButtonEvent, 'function');
    assert.equal(mockTarget.TavernHelper.getButtonEvent('双马尾插件'), 'dl_script_btn:双马尾插件');
  } finally {
    globalThis.window = prevWin;
  }
});

test('twintail v5.3.0 [批次A]: local-api-proxy /api/backends/chat-completions/generate 兼容 YAML/JSON、剥离内部字段、透传工具/多模态/\\uXXXX 与 /csrf-token', async () => {
  const sentRawBodies = [];
  const sentParsedBodies = [];
  const fakeWin = {
    location: new URL('http://127.0.0.1:18923/index.html'),
    fetch: async (url, init) => {
      const u = String(url);
      if (u.startsWith('/api/backends/chat-completions/generate')) {
        return new Response('not found', { status: 404 });
      }
      if (u.includes('/chat/completions')) {
        sentRawBodies.push(String(init?.body || ''));
        sentParsedBodies.push(JSON.parse(String(init?.body || '{}')));
        return new Response(JSON.stringify({ id: 'ok', choices: [] }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        });
      }
      return new Response('404', { status: 404 });
    },
  };

  installLocalApiFetchInterceptor(
    {
      apiConfig: {
        baseUrl: 'https://upstream.example.com/v1',
        apiKey: 'sk-test-key',
        model: 'gpt-4o',
      },
    },
    fakeWin
  );

  // 1) GET /csrf-token 返回合法 token
  const csrfRes = await fakeWin.fetch('/csrf-token');
  assert.equal(csrfRes.status, 200);
  const csrfJson = await csrfRes.json();
  assert.equal(typeof csrfJson.token, 'string');
  assert.ok(csrfJson.token.length > 0);

  // 2) YAML 格式 custom_include_body + 剥离内部字段 + 透传 tools/tool_choice/user/image_url/tool/tool_calls + 保留线缆级 \uXXXX
  const yamlPayload = {
    chat_completion_source: 'custom',
    custom_url: 'https://upstream.example.com/v1',
    model: 'gpt-4o-mini',
    use_custom_include_body: true,
    custom_prompt_post_processing: 'merge',
    custom_include_body: [
      '# comment',
      'reasoning_effort: "high"',
      'seed: 42',
      'include_thoughts: true',
      'extra_nested: {"k":"v"}',
    ].join('\n'),
    user: 'tt_user_1',
    tools: [
      {
        type: 'function',
        function: { name: 'lookup', parameters: { type: 'object', properties: {} } },
      },
    ],
    tool_choice: 'auto',
    messages: [
      {
        role: 'user',
        content: [
          { type: 'text', text: '测试转义' },
          { type: 'image_url', image_url: { url: 'data:image/png;base64,AAAA' } },
        ],
      },
      {
        role: 'assistant',
        content: null,
        tool_calls: [{ id: 'call_1', type: 'function', function: { name: 'lookup', arguments: '{}' } }],
      },
      {
        role: 'tool',
        tool_call_id: 'call_1',
        content: 'tool_result_ok',
      },
    ],
  };
  // 构造含线缆级 \uXXXX 转义的原始 JSON 字符串
  const wireRawBody = JSON.stringify(yamlPayload).replace('测试转义', '\\u6d4b\\u8bd5\\u8f6c\\u4e49');
  const rYaml = await fakeWin.fetch('/api/backends/chat-completions/generate', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: wireRawBody,
  });
  assert.equal(rYaml.status, 200);
  assert.equal(sentParsedBodies.length, 1);

  const upYaml = sentParsedBodies[0];
  assert.equal(upYaml.reasoning_effort, 'high');
  assert.equal(upYaml.seed, 42);
  assert.equal(upYaml.include_thoughts, true);
  assert.deepEqual(upYaml.extra_nested, { k: 'v' });
  assert.equal('use_custom_include_body' in upYaml, false);
  assert.equal('custom_include_body' in upYaml, false);
  assert.equal('custom_prompt_post_processing' in upYaml, false);
  assert.equal(upYaml.user, 'tt_user_1');
  assert.equal(upYaml.tool_choice, 'auto');
  assert.equal(upYaml.tools[0].function.name, 'lookup');
  assert.equal(upYaml.messages[0].content[1].type, 'image_url');
  assert.equal(upYaml.messages[1].tool_calls[0].id, 'call_1');
  assert.equal(upYaml.messages[2].role, 'tool');
  assert.ok(sentRawBodies[0].includes('\\u6d4b\\u8bd5\\u8f6c\\u4e49'), '应保留线缆级 \\uXXXX 转义');

  // 3) JSON 格式 custom_include_body
  const rJson = await fakeWin.fetch('/api/backends/chat-completions/generate', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      chat_completion_source: 'custom',
      custom_url: 'https://upstream.example.com/v1',
      model: 'gpt-4o-mini',
      custom_include_body: JSON.stringify({ top_k: 32, presence_penalty: 0.2 }),
      messages: [{ role: 'user', content: 'hi' }],
    }),
  });
  assert.equal(rJson.status, 200);
  const upJson = sentParsedBodies[1];
  assert.equal(upJson.top_k, 32);
  assert.equal(upJson.presence_penalty, 0.2);
  assert.equal('custom_include_body' in upJson, false);
});

test('twintail v5.3.0 [批次B]: twintail-app-compat 4级返回键关闭顺序、FAB视口钳位与 dispose', () => {
  assert.equal(typeof initTwintailAppCompat, 'function');
  assert.equal(typeof closeTopTwintailLayer, 'function');

  const prevWin = globalThis.window;
  const prevDoc = globalThis.document;
  const prevMO = globalThis.MutationObserver;

  try {
    // 1) 4 级返回键关闭顺序测试
    const fabMenu = {
      id: 'twintail-floating-fab-menu',
      classList: createClassList(['open']),
      style: { display: 'block' },
      attrs: {},
      setAttribute(k, v) { this.attrs[k] = String(v); },
    };

    let upgradeBtnClicked = false;
    const upgradeModal = {
      id: 'twintail-upgrade-modal',
      classList: createClassList(['visible']),
      style: { display: 'flex' },
      querySelector(sel) {
        if (sel === '[data-upgrade-action="keep"]') {
          return {
            click() {
              upgradeBtnClicked = true;
              upgradeModal.classList.remove('visible');
              upgradeModal.style.display = 'none';
            },
          };
        }
        return null;
      },
    };

    let forceWarnCancelClicked = false;
    const taForceWarn = {
      classList: createClassList(['show']),
      style: { display: 'flex' },
      querySelector(sel) {
        if (sel === '[data-ta-force="cancel"]') {
          return {
            click() {
              forceWarnCancelClicked = true;
              taForceWarn.classList.remove('show');
              taForceWarn.style.display = 'none';
            },
          };
        }
        return null;
      },
    };

    let consoleCloseClicked = false;
    const consolePanel = {
      id: 'twintail-console-panel',
      classList: createClassList(['visible']),
      style: {},
      querySelector(sel) {
        if (sel === '[data-role="taForceWarn"]') return taForceWarn;
        if (sel === '.ufi-close') {
          return {
            click() {
              consoleCloseClicked = true;
              consolePanel.classList.remove('visible');
            },
          };
        }
        return null;
      },
    };

    globalThis.document = {
      querySelector(sel) {
        if (sel === '#twintail-floating-fab-menu.open') {
          return fabMenu.classList.contains('open') ? fabMenu : null;
        }
        if (sel === '#twintail-upgrade-modal') return upgradeModal;
        if (sel === '#twintail-console-panel') return consolePanel;
        return null;
      },
      getElementById(id) {
        if (id === 'twintail-floating-fab-menu') return fabMenu;
        if (id === 'twintail-upgrade-modal') return upgradeModal;
        if (id === 'twintail-console-panel') return consolePanel;
        return null;
      },
    };

    // 第 1 级：关闭 #twintail-floating-fab-menu.open
    assert.equal(closeTopTwintailLayer(), true);
    assert.equal(fabMenu.classList.contains('open'), false);
    assert.equal(fabMenu.attrs['aria-hidden'], 'true');

    // 第 2 级：关闭 #twintail-upgrade-modal
    assert.equal(closeTopTwintailLayer(), true);
    assert.equal(upgradeBtnClicked, true);
    assert.equal(upgradeModal.style.display, 'none');

    // 第 3 级：关闭 #twintail-console-panel 内 [data-role="taForceWarn"]
    assert.equal(closeTopTwintailLayer(), true);
    assert.equal(forceWarnCancelClicked, true);
    assert.equal(taForceWarn.classList.contains('show'), false);

    // 第 4 级：关闭 #twintail-console-panel
    assert.equal(closeTopTwintailLayer(), true);
    assert.equal(consoleCloseClicked, true);
    assert.equal(consolePanel.classList.contains('visible'), false);

    // 第 5 次：无可见浮层返回 false
    assert.equal(closeTopTwintailLayer(), false);

    // 验证无按钮时的兜底关闭路径（upgradeModal + taForceWarn + consolePanel）
    const fallbackUpgrade = {
      id: 'twintail-upgrade-modal',
      classList: createClassList(['visible']),
      style: { display: 'flex' },
      querySelector: () => null,
    };
    const fallbackWarn = {
      classList: createClassList(['show']),
      style: {},
      querySelector: () => null,
    };
    const fallbackPanel = {
      id: 'twintail-console-panel',
      classList: createClassList(['visible']),
      style: {},
      querySelector: (sel) => (sel === '[data-role="taForceWarn"]' ? fallbackWarn : null),
    };
    globalThis.document = {
      querySelector: () => null,
      getElementById(id) {
        if (id === 'twintail-upgrade-modal') return fallbackUpgrade;
        if (id === 'twintail-console-panel') return fallbackPanel;
        return null;
      },
    };
    assert.equal(closeTopTwintailLayer(), true);
    assert.equal(fallbackUpgrade.classList.contains('visible'), false);
    assert.equal(fallbackUpgrade.style.display, 'none');

    assert.equal(closeTopTwintailLayer(), true);
    assert.equal(fallbackWarn.classList.contains('show'), false);
    assert.equal(fallbackWarn.style.display, 'none');

    assert.equal(closeTopTwintailLayer(), true);
    assert.equal(fallbackPanel.classList.contains('visible'), false);
    assert.equal(closeTopTwintailLayer(), false);

    // 2) FAB 视口安全区钳位 + 跳过隐藏态与 .ufi-dragging + dispose 完整解绑
    const winListeners = new Map();
    const vvListeners = new Map();
    const docListeners = new Map();
    let observerDisconnected = false;
    let observedOpts = null;

    globalThis.MutationObserver = class MockMutationObserver {
      constructor(cb) { this.cb = cb; }
      observe(_target, opts) { observedOpts = opts; }
      disconnect() { observerDisconnected = true; }
    };

    const fab = {
      id: 'twintail-floating-fab',
      hidden: false,
      classList: createClassList(),
      dataset: {},
      style: { display: 'none', left: '500px', top: '900px' },
      getBoundingClientRect: () => ({ left: parseFloat(fab.style.left), top: parseFloat(fab.style.top), width: 48, height: 48 }),
    };

    globalThis.window = {
      innerWidth: 390,
      innerHeight: 700,
      visualViewport: {
        width: 390,
        height: 700,
        addEventListener(type, fn) { vvListeners.set(type, fn); },
        removeEventListener(type, fn) { if (vvListeners.get(type) === fn) vvListeners.delete(type); },
      },
      addEventListener(type, fn) { winListeners.set(type, fn); },
      removeEventListener(type, fn) { if (winListeners.get(type) === fn) winListeners.delete(type); },
    };
    globalThis.document = {
      body: {},
      documentElement: { clientWidth: 390, clientHeight: 700 },
      getElementById: (id) => (id === 'twintail-floating-fab' ? fab : null),
      addEventListener(type, fn) { docListeners.set(type, fn); },
      removeEventListener(type, fn) { if (docListeners.get(type) === fn) docListeners.delete(type); },
    };

    const handle = initTwintailAppCompat({ onQuickBarSync: () => {} });
    assert.equal(globalThis.window.__dlTwintailCompatHandle, handle);
    assert.deepEqual(observedOpts, { childList: true, subtree: false });

    // 隐藏态不钳位
    assert.equal(handle.clampTwintailFabToViewport(), false);
    assert.equal(fab.style.left, '500px');
    assert.equal(fab.style.top, '900px');

    // .ufi-dragging 拖拽态不钳位
    fab.style.display = 'flex';
    fab.classList.add('ufi-dragging');
    assert.equal(handle.clampTwintailFabToViewport(), false);
    assert.equal(fab.style.left, '500px');

    // 正常可见态越界 -> 钳位到 [8, 390-48-8=334] × [52, 700-48-76=576]
    fab.classList.remove('ufi-dragging');
    assert.equal(handle.clampTwintailFabToViewport(), true);
    assert.equal(fab.style.left, '334px');
    assert.equal(fab.style.top, '576px');
    assert.equal(fab.style.right, 'auto');
    assert.equal(fab.style.bottom, 'auto');

    // 左上越界 -> 钳位到 (8px, 52px)
    fab.style.left = '-20px';
    fab.style.top = '10px';
    assert.equal(handle.clampTwintailFabToViewport(), true);
    assert.equal(fab.style.left, '8px');
    assert.equal(fab.style.top, '52px');

    // 单例复用返回同一句柄
    const handle2 = initTwintailAppCompat({ onQuickBarSync: () => {} });
    assert.equal(handle2, handle);

    // dispose 完整解绑全部监听与单例缓存
    handle.dispose();
    assert.equal(observerDisconnected, true);
    assert.equal(winListeners.size, 0);
    assert.equal(vvListeners.size, 0);
    assert.equal(docListeners.size, 0);
    assert.equal(globalThis.window.__dlTwintailCompatHandle, undefined);
  } finally {
    globalThis.window = prevWin;
    globalThis.document = prevDoc;
    globalThis.MutationObserver = prevMO;
  }
});

test('twintail v5.3.0 [批次B]: quick-bar 防 #tt-ext-menu-item 重复渲染与去前导 emoji 归一化去重', () => {
  const prevWin = globalThis.window;
  const prevDoc = globalThis.document;
  const prevLS = globalThis.localStorage;
  const prevMO = globalThis.MutationObserver;

  try {
    const lsMap = new Map();
    globalThis.localStorage = {
      getItem: (k) => (lsMap.has(k) ? lsMap.get(k) : null),
      setItem: (k, v) => lsMap.set(k, String(v)),
      removeItem: (k) => lsMap.delete(k),
    };
    globalThis.MutationObserver = undefined;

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
          id: 'tt-ext-menu-item',
          classList: createClassList(),
          textContent: '双马尾控制台',
        },
        {
          id: 'dup-emoji-ext-item',
          classList: createClassList(),
          textContent: '✨ 自定义脚本工具',
        },
        {
          id: 'unique-ext-item',
          classList: createClassList(),
          textContent: '独立第三方拓展',
        },
      ],
    };

    globalThis.window = {
      getButtonEvent: (name) => `dl_script_btn:${name}`,
    };
    globalThis.document = {
      getElementById(id) {
        if (id === 'script-buttons-bar') return bar;
        if (id === 'extensionsMenu') return extMenu;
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

    const scriptButtonsMap = new Map([
      ['双马尾脚本', [{ name: '🎀 双马尾插件', visible: true }]],
      ['其他脚本', [{ name: '自定义脚本工具', visible: true }]],
    ]);

    initQuickBar({
      runtime: { scriptButtonsMap },
      cardMeta: { buttons: [] },
      bus: { on() {}, emit() {} },
      chatRenderer: { getVisibleFloorsSetting: () => 0 },
      preferredBuiltinOrder: [],
    });

    const renderedLabels = barChildren.map((el) => el.textContent);
    assert.equal(renderedLabels.includes('🎀 双马尾插件'), true, '应保留脚本按钮 🎀 双马尾插件');
    assert.equal(renderedLabels.includes('双马尾控制台'), false, '已有双马尾脚本按钮时应跳过 #tt-ext-menu-item');
    assert.equal(renderedLabels.includes('✨ 自定义脚本工具'), false, '去前导 emoji 后同名拓展入口应被去重');
    assert.equal(renderedLabels.includes('独立第三方拓展'), true, '不冲突的第三方拓展入口应正常渲染');
  } finally {
    globalThis.window = prevWin;
    globalThis.document = prevDoc;
    globalThis.localStorage = prevLS;
    globalThis.MutationObserver = prevMO;
  }
});

test('twintail v5.3.0 [批次B]: app.js 返回键接线顺序与 mobile-compat.css 静态规则检查', () => {
  const appJs = fs.readFileSync(path.join(ROOT_DIR, 'public/app.js'), 'utf8');
  assert.ok(
    appJs.includes("import { initTwintailAppCompat, closeTopTwintailLayer } from './compat/twintail-app-compat.js?v=1.0.4';"),
    'app.js 必须带 ?v=1.0.4 导入 twintail-app-compat.js'
  );
  assert.ok(
    appJs.includes('initTwintailAppCompat({') && appJs.includes('onQuickBarSync: syncScriptBarVisibilitySafe'),
    'app.js 必须以 syncScriptBarVisibilitySafe 回调初始化 initTwintailAppCompat'
  );

  const onBackIdx = appJs.indexOf('onBack: () => {');
  assert.ok(onBackIdx > 0, 'app.js 必须定义 onBack');
  const onBackSrc = appJs.slice(onBackIdx);
  const twintailPos = onBackSrc.indexOf('if (closeTopTwintailLayer()) return true;');
  const dlModalPos = onBackSrc.indexOf("'.dl-modal:not(.dl-hidden)'");
  const dlsePos = onBackSrc.indexOf("document.getElementById('dlse-modal')");
  const chatu8Pos = onBackSrc.indexOf('if (closeTopChatu8Layer()) return true;');
  assert.ok(twintailPos > 0, 'onBack 必须调用 closeTopTwintailLayer()');
  assert.ok(
    twintailPos < dlModalPos && twintailPos < dlsePos && twintailPos < chatu8Pos,
    'closeTopTwintailLayer() 必须位于 .dl-modal、#dlse-modal 与 closeTopChatu8Layer() 之前'
  );

  const mobileCss = fs.readFileSync(path.join(ROOT_DIR, 'public/styles/mobile-compat.css'), 'utf8');
  for (const snippet of [
    '#twintail-console-panel',
    '#twintail-console-panel .ufi-frame',
    '#twintail-console-panel .ufi-body',
    'max-width: calc(100vw - 16px)',
    'max-height: calc(100vh - 24px)',
    'max-height: calc(100dvh - 24px)',
    'env(safe-area-inset-top',
    'min-height: 0',
    'overflow-y: auto',
    '-webkit-overflow-scrolling: touch',
    '#twintail-upgrade-modal',
    'max-width: calc(100vw - 24px)',
    'max-height: 85vh',
    'max-height: 85dvh',
    '#twintail-floating-fab-menu',
    'max-width: min(240px, calc(100vw - 24px))',
    '#tt-custom-qr-strip',
    'flex-wrap: nowrap !important',
    'overflow-x: auto !important',
    'scrollbar-width: none',
    'padding: 2px 4px !important',
  ]) {
    assert.ok(mobileCss.includes(snippet), `mobile-compat.css 应包含 ${snippet}`);
  }
});

test('twintail v5.3.x + st-chatu8 [方案A]: 双马尾 __twintailFetchWrapper__ 原样落位且未知外层包装不穿透虚拟酒馆 API', async () => {
  const upstreamCalls = [];
  const rawAssetServer = async (url, init) => {
    const u = String(url);
    if (u.includes('/chat/completions')) {
      upstreamCalls.push({ url: u, body: JSON.parse(String(init?.body || '{}')) });
      return new Response(JSON.stringify({ id: 'ok', choices: [] }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      });
    }
    const method = String(init?.method || 'GET').toUpperCase();
    return new Response('asset-server-miss', { status: method === 'POST' ? 405 : 404 });
  };

  // 场景 1：带 __twintailFetchWrapper__ 标记（双马尾 v5.3.x）应原样落位（win.fetch === interceptor），不触发 absorbed=unknown
  const fakeWin1 = {
    location: new URL('http://127.0.0.1:18923/index.html'),
    fetch: rawAssetServer,
  };
  installLocalApiFetchInterceptor(
    { apiConfig: { baseUrl: 'https://upstream.example.com/v1', apiKey: 'sk-tt', model: 'gpt-4o' }, chat: [] },
    fakeWin1
  );
  const baseFetch1 = fakeWin1.fetch;
  let twintailInterceptedChat = false;
  const twintailInterceptor = async function (url, init) {
    if (String(url).includes('/api/backends/chat-completions/generate')) {
      twintailInterceptedChat = true;
    }
    return baseFetch1.call(this, url, init);
  };
  twintailInterceptor.__twintailFetchWrapper__ = true;
  fakeWin1.fetch = twintailInterceptor;

  assert.equal(fakeWin1.fetch, twintailInterceptor, '双马尾拦截器必须原样落位以避免 entry.absorbed = "unknown"');
  const csrf1 = await fakeWin1.fetch('/csrf-token');
  assert.equal(csrf1.status, 200);
  assert.equal((await csrf1.json()).token, 'dl-local-csrf-token');

  const gen1 = await fakeWin1.fetch('/api/backends/chat-completions/generate', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      chat_completion_source: 'custom',
      custom_url: 'https://upstream.example.com/v1',
      model: 'gpt-4o',
      messages: [{ role: 'user', content: 'hi' }],
    }),
  });
  assert.equal(gen1.status, 200);
  assert.equal(twintailInterceptedChat, true);
  assert.equal(upstreamCalls.length, 1);

  // 场景 2：无 __twintailFetchWrapper__ 标记的外层脚本，即使其内部改走隐藏 iframe 原生 fetch（直接打 rawAssetServer 404/405），
  // 宿主的 /csrf-token、/api/chats/export、/api/settings/get 等本地虚拟路由仍由 proxyFetch 直接响应不穿透
  const fakeWin2 = {
    location: new URL('http://127.0.0.1:18923/index.html'),
    fetch: rawAssetServer,
  };
  installLocalApiFetchInterceptor(
    { apiConfig: {}, chat: [{ mes: 'hello' }], worldbook: { getWorldbookNames: () => [] } },
    fakeWin2
  );
  let unknownWrapperHitCount = 0;
  fakeWin2.fetch = async (url, init) => {
    unknownWrapperHitCount += 1;
    // 模拟双马尾 absorbed=unknown 绕过 entry.base 直接调用隐藏 iframe 原生 fetch
    return rawAssetServer(url, init);
  };

  const csrf2 = await fakeWin2.fetch('/csrf-token');
  assert.equal(csrf2.status, 200, '/csrf-token 必须直通 proxyFetch 而不被未知外层脚本穿透到 404');
  assert.equal((await csrf2.json()).token, 'dl-local-csrf-token');

  const exportRes = await fakeWin2.fetch('/api/chats/export', { method: 'POST' });
  assert.equal(exportRes.status, 200, '/api/chats/* 必须直通 proxyFetch 而不被穿透到 405');
  assert.equal(unknownWrapperHitCount, 0, '本地虚拟 API 路由不应经过外层未知 fetch 包装器');
});

test('ExtensionEngine [方案B]: SW 动态导入区分拓展内运行时异常与模块加载失败，避免双注册', () => {
  const eng = new ExtensionEngine();

  // 1) 拓展代码自身抛出的运行时异常（栈中含 /scripts/extensions/third-party/st-chatu8/）禁止回退 Blob 沙箱
  const runtimeErr = new Error('Initialization failed');
  runtimeErr.stack = [
    'Error: Initialization failed',
    '    at http://127.0.0.1:18923/scripts/extensions/third-party/st-chatu8/index.js?t=123:118539:9',
  ].join('\n');
  assert.equal(
    eng._shouldFallbackToBlobOnSwImportError(runtimeErr, 'st-chatu8'),
    false,
    'SW 已执行到拓展内部并抛出运行时异常时，严禁切 Blob 二次执行'
  );

  // 2) SW 模块抓取/链接/导出缺失错误仍正常回退 Blob 沙箱
  const fetchFailErr = new TypeError('Failed to fetch dynamically imported module: http://127.0.0.1:18923/scripts/extensions/third-party/st-chatu8/index.js');
  assert.equal(eng._shouldFallbackToBlobOnSwImportError(fetchFailErr, 'st-chatu8'), true);

  const missingExportErr = new SyntaxError("The requested module '/scripts/extensions/third-party/st-chatu8/index.js' does not provide an export named 'foo'");
  assert.equal(eng._shouldFallbackToBlobOnSwImportError(missingExportErr, 'st-chatu8'), true);

  const nodeNotFoundErr = Object.assign(new Error("Cannot find module '/scripts/extensions/third-party/ST-BaiBai-Book/dist/index.js'"), { code: 'ERR_MODULE_NOT_FOUND' });
  assert.equal(eng._shouldFallbackToBlobOnSwImportError(nodeNotFoundErr, 'ST-BaiBai-Book'), true);
});
