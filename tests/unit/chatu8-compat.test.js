import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { ExtensionEngine, sanitizeExtId } from '../../public/shim/extension-engine.js?v=1.0.1';
import { installLocalApiFetchInterceptor, sanitizeImageFolder } from '../../public/core/local-api-proxy.js?v=1.0.1';
import { installTavernGlobals } from '../../public/shim/tavern/globals-bridge.js?v=1.0.1';
import { initChatu8AppCompat, closeTopChatu8Layer } from '../../public/compat/chatu8-app-compat.js?v=1.0.1';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT_DIR = path.resolve(__dirname, '../..');

function makeMinimalZip(filename, contentBytes) {
  const nameBytes = new TextEncoder().encode(filename);
  const data = contentBytes instanceof Uint8Array ? contentBytes : new Uint8Array(contentBytes);
  const header = new Uint8Array(30 + nameBytes.length + data.length);
  const dv = new DataView(header.buffer);
  dv.setUint32(0, 0x04034b50, true);
  dv.setUint16(4, 20, true);
  dv.setUint16(8, 0, true); // Store
  dv.setUint32(18, data.length, true);
  dv.setUint32(22, data.length, true);
  dv.setUint16(26, nameBytes.length, true);
  header.set(nameBytes, 30);
  header.set(data, 30 + nameBytes.length);
  return header;
}

test('st-chatu8: sanitizeExtId 归一化、globalThis.__dlExtEngine 绑定与 readExtensionFile 中文路径/二进制读取', async () => {
  assert.equal(sanitizeExtId('st-chatu8-main'), 'st-chatu8');
  assert.equal(sanitizeExtId('st-chatu8-master'), 'st-chatu8');

  const eng = new ExtensionEngine();
  assert.equal(globalThis.__dlExtEngine, eng);

  const avatarPng = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1, 2, 3]);
  const binChatu8 = new Uint8Array([0xde, 0xad, 0xbe, 0xef]);
  eng.extensions.set('st-chatu8', {
    id: 'st-chatu8',
    enabled: true,
    manifest: { display_name: 'st-chatu8', version: '3.2.4', js: 'index.js' },
    files: {
      'html/settings/智绘姬头像.png': { mime: 'image/png', data: avatarPng.buffer },
      'data/preset.chatu8': { data: binChatu8 },
    },
  });

  const hitImg = await eng.readExtensionFile('st-chatu8-main', 'html/settings/%E6%99%BA%E7%BB%98%E5%A7%AC%E5%A4%B4%E5%83%8F.png?t=12345');
  assert.ok(hitImg);
  assert.equal(hitImg.mime, 'image/png');
  assert.equal(hitImg.path, 'html/settings/智绘姬头像.png');
  assert.deepEqual(Array.from(hitImg.bytes), Array.from(avatarPng));

  const hitBin = await eng.readExtensionFile('st-chatu8', '/data/preset.chatu8?v=1');
  assert.ok(hitBin);
  assert.equal(hitBin.mime, 'application/octet-stream');
  assert.deepEqual(Array.from(hitBin.bytes), Array.from(binChatu8));
});

test('st-chatu8: local-api-proxy 降级兜底读取 /scripts/extensions/third-party/ 静态资源（中文名与 query）', async () => {
  const eng = new ExtensionEngine();
  const settingsHtml = '<div id="ch-settings-modal">智绘姬</div>';
  eng.extensions.set('st-chatu8', {
    id: 'st-chatu8',
    enabled: true,
    files: {
      'html/settings/settings.html': { mime: 'text/html; charset=utf-8', data: new TextEncoder().encode(settingsHtml).buffer },
    },
  });

  const fakeWin = {
    location: new URL('http://127.0.0.1:18923/index.html'),
    fetch: async () => new Response('not found', { status: 404 }),
  };
  installLocalApiFetchInterceptor({ apiConfig: {} }, fakeWin);

  const res = await fakeWin.fetch('/scripts/extensions/third-party/st-chatu8/html/settings/settings.html?t=999');
  assert.equal(res.status, 200);
  assert.match(res.headers.get('content-type') || '', /text\/html/i);
  assert.equal(await res.text(), settingsHtml);
});

test('st-chatu8: /api/novelai/generate-image 兼容 v5 参数、ZIP/原始PNG/JSON/msgpack 响应且不强塞无效 noise_schedule', async () => {
  const rawPng = new Uint8Array([
    0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a,
    0x00, 0x00, 0x00, 0x00,
    0x49, 0x45, 0x4e, 0x44, 0xae, 0x42, 0x60, 0x82,
  ]);
  const zipBytes = makeMinimalZip('image_0.png', rawPng);
  const msgpackWithPng = new Uint8Array([0x82, 0xa3, 0x69, 0x6d, 0x67, ...rawPng, 0x00, 0x01]);
  const capturedPayloads = [];
  let mode = 'png';

  const fakeWin = {
    location: new URL('http://127.0.0.1:18923/index.html'),
    fetch: async (url, init) => {
      if (String(url).includes('/ai/generate-image')) {
        capturedPayloads.push(JSON.parse(init.body));
        if (mode === 'png') return new Response(rawPng, { status: 200, headers: { 'Content-Type': 'image/png' } });
        if (mode === 'zip') return new Response(zipBytes, { status: 200, headers: { 'Content-Type': 'application/zip' } });
        if (mode === 'json') return new Response(JSON.stringify({ images: ['abc123'] }), { status: 200, headers: { 'Content-Type': 'application/json' } });
        return new Response(msgpackWithPng, { status: 200, headers: { 'Content-Type': 'application/x-msgpack' } });
      }
      return new Response('404', { status: 404 });
    },
  };
  installLocalApiFetchInterceptor({ apiConfig: {} }, fakeWin);

  // 1) 原始 PNG + NAI v5 参数透传 + 未传 scheduler 时不强塞 noise_schedule
  mode = 'png';
  const rPng = await fakeWin.fetch('/api/novelai/generate-image', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      key: 'pst-test',
      model: 'nai-diffusion-4-5-full',
      prompt: '1girl',
      tag_hint_uc_preset: 1,
      tag_hint_qt: true,
      straight_alpha: true,
      use_new_shared_trial: false,
    }),
  });
  assert.equal(rPng.status, 200);
  assert.equal(await rPng.text(), Buffer.from(rawPng).toString('base64'));
  const sentParams = capturedPayloads[0].parameters;
  assert.equal(sentParams.tag_hint_uc_preset, 1);
  assert.equal(sentParams.tag_hint_qt, true);
  assert.equal(sentParams.straight_alpha, true);
  assert.equal(sentParams.use_new_shared_trial, false);
  assert.equal('noise_schedule' in sentParams, false);

  // 2) ZIP 解包
  mode = 'zip';
  const rZip = await fakeWin.fetch('/api/novelai/generate-image', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ key: 'pst-test', prompt: '1girl' }),
  });
  assert.equal(rZip.status, 200);
  assert.equal(await rZip.text(), Buffer.from(rawPng).toString('base64'));

  // 3) JSON 直通
  mode = 'json';
  const rJson = await fakeWin.fetch('/api/novelai/generate-image', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ key: 'pst-test', prompt: '1girl' }),
  });
  assert.equal(rJson.status, 200);
  assert.deepEqual(await rJson.json(), { images: ['abc123'] });

  // 4) msgpack 流内嵌 PNG 扫描提取
  mode = 'msgpack';
  const rMsgpack = await fakeWin.fetch('/api/novelai/generate-image', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ key: 'pst-test', prompt: '1girl', stream: 'msgpack' }),
  });
  assert.equal(rMsgpack.status, 200);
  assert.equal(await rMsgpack.text(), Buffer.from(rawPng).toString('base64'));
});

test('st-chatu8: /api/sd/comfy/generate 兼容已包装 {client_id, prompt} 透传与纯 workflow 自动包装', async () => {
  const sentBodies = [];
  const fakeWin = {
    location: new URL('http://127.0.0.1:18923/index.html'),
    fetch: async (url, init) => {
      const u = String(url);
      if (u.endsWith('/prompt')) {
        sentBodies.push(JSON.parse(init.body));
        return new Response(JSON.stringify({ prompt_id: 'pid_1' }), { status: 200, headers: { 'Content-Type': 'application/json' } });
      }
      if (u.includes('/history/pid_1')) {
        return new Response(JSON.stringify({ pid_1: { outputs: { '9': { images: [{ filename: 'out.png', subfolder: '', type: 'output' }] } } } }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        });
      }
      if (u.includes('/view?')) {
        return new Response(new Uint8Array([1, 2, 3, 4]), { status: 200 });
      }
      return new Response('404', { status: 404 });
    },
  };
  installLocalApiFetchInterceptor({ apiConfig: {} }, fakeWin);

  // 1) 纯 workflow 对象自动包装为 { prompt: workflow }
  const r1 = await fakeWin.fetch('/api/sd/comfy/generate', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ url: 'http://127.0.0.1:8188', prompt: { '3': { class_type: 'KSampler' } } }),
  });
  assert.equal(r1.status, 200);
  assert.deepEqual(sentBodies[0], { prompt: { '3': { class_type: 'KSampler' } } });

  // 2) 已含 prompt 键（如 st-chatu8 发送 { client_id, prompt }）直接透传
  const r2 = await fakeWin.fetch('/api/sd/comfy/generate', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ url: 'http://127.0.0.1:8188', prompt: JSON.stringify({ client_id: 'c1', prompt: { '3': { class_type: 'KSampler' } } }) }),
  });
  assert.equal(r2.status, 200);
  assert.deepEqual(sentBodies[1], { client_id: 'c1', prompt: { '3': { class_type: 'KSampler' } } });
});

test('st-chatu8: /api/images/upload 支持 mp4/webm 视频与常见图像格式并正确回读 MIME', async () => {
  const fakeWin = {
    location: new URL('http://127.0.0.1:18923/index.html'),
    fetch: async () => new Response('404', { status: 404 }),
  };
  installLocalApiFetchInterceptor({ apiConfig: {} }, fakeWin);

  const upVid = await fakeWin.fetch('/api/images/upload', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ ch_name: 'chatu8', filename: 'clip1', format: 'mp4', image: Buffer.from('fake-mp4').toString('base64') }),
  });
  assert.equal(upVid.status, 200);
  const { path: vidPath } = await upVid.json();
  assert.equal(vidPath, 'user/images/chatu8/clip1.mp4');

  const getVid = await fakeWin.fetch(`/${vidPath}`);
  assert.equal(getVid.status, 200);
  assert.equal(getVid.headers.get('content-type'), 'video/mp4');
});

test('st-chatu8: globals-bridge 自动兜底 window.token / target.token', () => {
  const prevWin = globalThis.window;
  const mockTarget = {
    location: new URL('http://127.0.0.1:18923/index.html'),
    fetch: async () => new Response('ok', { status: 200 }),
  };
  const mockSelf = {
    apiConfig: {},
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
    assert.equal(mockTarget.token, 'dl-local-csrf');
  } finally {
    globalThis.window = prevWin;
  }
});

test('st-chatu8: chatu8-app-compat 导出、分级关闭与 app.js / mobile-compat.css 静态接线检查', () => {
  assert.equal(typeof initChatu8AppCompat, 'function');
  assert.equal(typeof closeTopChatu8Layer, 'function');
  assert.equal(closeTopChatu8Layer(), false);

  // 模拟多级浮层关闭优先级 + 忽略 top:-9999px 隐藏态 AI 对话窗
  const prevDoc = globalThis.document;
  const makeEl = (id, cls, extra = {}) => {
    const el = {
      id,
      className: cls,
      style: { display: 'flex', ...(extra.style || {}) },
      removed: false,
      clicked: false,
      querySelector: extra.querySelector || (() => null),
      remove() { this.removed = true; this.style.display = 'none'; },
      click() { this.clicked = true; },
    };
    return el;
  };
  try {
    const tooltip = makeEl('', 'st-chatu8-help-tooltip');
    const aiHidden = makeEl('', 'st-chatu8-ai-dialog', { style: { top: '-9999px', display: 'flex' } });
    const settingsModal = makeEl('ch-settings-modal', 'st-chatu8-modal');
    const bySelector = {
      '.st-chatu8-help-tooltip': [tooltip],
      '.st-chatu8-ai-dialog': [aiHidden],
    };
    globalThis.document = {
      querySelectorAll: (sel) => bySelector[sel] || [],
      getElementById: (id) => (id === 'ch-settings-modal' ? settingsModal : null),
    };

    // 第 1 次优先关 tooltip
    assert.equal(closeTopChatu8Layer(), true);
    assert.equal(tooltip.removed, true);
    assert.equal(settingsModal.style.display, 'flex');

    // 第 2 次跳过 top:-9999px 的 ai-dialog，直接关 #ch-settings-modal
    assert.equal(closeTopChatu8Layer(), true);
    assert.equal(aiHidden.removed, false);
    assert.equal(settingsModal.style.display, 'none');

    // 第 3 次无可见浮层返回 false
    assert.equal(closeTopChatu8Layer(), false);
  } finally {
    globalThis.document = prevDoc;
  }

  // 检查 app.js 接线与 ?v=1.0.1
  const appJs = fs.readFileSync(path.join(ROOT_DIR, 'public/app.js'), 'utf8');
  assert.ok(appJs.includes("from './compat/chatu8-app-compat.js?v=1.0.1'"), 'app.js 必须带 ?v=1.0.1 导入 chatu8-app-compat.js');
  assert.ok(appJs.includes('initChatu8AppCompat({'), 'app.js 启动阶段必须以安全回调调用 initChatu8AppCompat');
  assert.ok(appJs.includes('onQuickBarSync:'), 'app.js 必须向 initChatu8AppCompat 传入 onQuickBarSync 回调');
  assert.ok(appJs.includes('if (closeTopChatu8Layer()) return true;'), 'app.js onBack 必须调用 closeTopChatu8Layer()');

  // 检查返回键栈顺序：closeTopChatu8Layer 必须在 #dlse-modal 之后、各角色卡浮层之前，且无重复死代码分支
  const onBackIdx = appJs.indexOf('onBack: () => {');
  assert.ok(onBackIdx > 0, 'app.js 必须定义 onBack');
  const onBackSrc = appJs.slice(onBackIdx);
  const dlModalPos = onBackSrc.indexOf("'.dl-modal:not(.dl-hidden)'");
  const dlsePos = onBackSrc.indexOf("document.getElementById('dlse-modal')");
  const chatu8Pos = onBackSrc.indexOf('if (closeTopChatu8Layer()) return true;');
  const eriiPos = onBackSrc.indexOf("document.getElementById('erii-storybook-v3')");
  const nrPos = onBackSrc.indexOf("document.getElementById('nr-open-layer')");
  const yirenPos = onBackSrc.indexOf("document.querySelector('.yro-root')");
  const guimiePos = onBackSrc.indexOf("document.querySelector('.kmo-ov')");
  assert.ok(dlModalPos > 0 && dlsePos > dlModalPos, '.dl-modal 应在 #dlse-modal 之前');
  assert.ok(chatu8Pos > dlsePos, 'closeTopChatu8Layer 应位于 #dlse-modal 之后');
  assert.ok(chatu8Pos < eriiPos && chatu8Pos < nrPos && chatu8Pos < yirenPos && chatu8Pos < guimiePos, 'closeTopChatu8Layer 应位于各角色卡浮层之前');
  assert.ok(onBackSrc.lastIndexOf("document.getElementById('dlse-modal')") < chatu8Pos, 'onBack 不应保留重复的 #dlse-modal 死代码分支');
  assert.equal(onBackSrc.lastIndexOf("'.dl-modal:not(.dl-hidden)'"), onBackSrc.indexOf("'.dl-modal:not(.dl-hidden)'"), 'onBack 不应保留重复的 .dl-modal 死代码分支');
  assert.ok(onBackSrc.includes('yrwLayerVisible') && onBackSrc.includes('yrwPanelVisible'), 'yiren 返回键应优先从可见容器查找关闭按钮');
  assert.ok(onBackSrc.includes('.kl-wrap[data-open="true"]'), 'guimie 传书返回键应包含 data-open="true" 兜底判断');

  // 检查 mobile-compat.css 移动端规则、层级仲裁、vh 回退与 color-mix 托底
  const mobileCss = fs.readFileSync(path.join(ROOT_DIR, 'public/styles/mobile-compat.css'), 'utf8');
  for (const snippet of [
    '#st-chatu8-fab',
    'z-index: 2147482840 !important',
    '#st-chatu8-settings #ch-settings-modal',
    'z-index: 2147482850 !important',
    '#ch-entry-edit-modal',
    '.st-chatu8-confirm-backdrop',
    'z-index: 2147482950 !important',
    '@media (max-width: 768px)',
    '.st-chatu8-modal-content',
    '.st-chatu8-modal-body',
    'min-height: 0 !important',
    'overflow-y: auto !important',
    '-webkit-overflow-scrolling: touch !important',
    '.st-chatu8-popup-bubble.mobile',
    '.st-chatu8-summary-manager',
    '.st-chatu8-help-bubble',
    '.st-chatu8-ai-dialog',
    '.st-chatu8-workflow-viz-properties',
    '.st-chatu8-ai-settings-panel',
    'height: var(--dlse-vvh, 100vh) !important',
    'max-height: var(--dlse-vvh, 100vh) !important',
    'height: min(76vh, 520px) !important',
    'max-height: calc(100vh - 80px) !important',
    'max-height: 45vh !important',
    '#km-root:not([data-theme]) .km-panel',
    'var(--st-chatu8-bg-primary, #1e1e2e) !important',
  ]) {
    assert.ok(mobileCss.includes(snippet), `mobile-compat.css 应包含 ${snippet}`);
  }
  assert.equal(
    (mobileCss.match(/@supports not \(color: color-mix\(/g) || []).length,
    1,
    'mobile-compat.css 应合并精简为单个 @supports not (color: color-mix(...)) 托底块'
  );
});

test('st-chatu8: 4 类新增浮层关闭、祖先隐藏不误吞、ai-dialog 不误强制停泊', () => {
  const prevDoc = globalThis.document;
  const makeMockEl = (cls, opts = {}) => ({
    id: opts.id || '',
    className: cls,
    hidden: Boolean(opts.hidden),
    style: { display: 'flex', ...(opts.style || {}) },
    removed: false,
    querySelector: opts.querySelector || (() => null),
    getClientRects: opts.getClientRects,
    getBoundingClientRect: opts.getBoundingClientRect,
    remove() { this.removed = true; this.style.display = 'none'; },
  });

  try {
    // 1) 4 类新增浮层均可由 closeTopChatu8Layer 关闭
    for (const sel of [
      '.st-chatu8-click-trigger-bubble',
      '.st-chatu8-group-dropdown-panel',
      '.st-chatu8-group-tag-panel',
      '.st-chatu8-summary-overlay',
    ]) {
      const layer = makeMockEl(sel.slice(1), { getClientRects: () => [{ width: 100, height: 40 }] });
      globalThis.document = {
        querySelectorAll: (q) => (q === sel ? [layer] : []),
        getElementById: () => null,
      };
      assert.equal(closeTopChatu8Layer(), true, `${sel} 应被 closeTopChatu8Layer 拦截关闭`);
      assert.equal(layer.removed, true, `${sel} 应被移除`);
    }

    // 2) 祖先 display:none（getClientRects 为空）时不应误判可见或吞掉返回键
    const ancestorHiddenLayer = makeMockEl('st-chatu8-summary-overlay', {
      style: { display: 'flex' },
      getClientRects: () => [],
    });
    globalThis.document = {
      querySelectorAll: (q) => (q === '.st-chatu8-summary-overlay' ? [ancestorHiddenLayer] : []),
      getElementById: () => null,
    };
    assert.equal(closeTopChatu8Layer(), false, '祖先隐藏导致 getClientRects 为空时不应误吞返回键');
    assert.equal(ancestorHiddenLayer.removed, false);

    // 3) ai-dialog 点击关闭按钮后若已不可见（如 hidden=true / opacity=0）不误强制写 top:-9999px
    let closeClicked = false;
    const aiAsyncDlg = makeMockEl('st-chatu8-ai-dialog', {
      style: { display: 'flex', top: '80px' },
      getClientRects: () => (aiAsyncDlg.hidden ? [] : [{ width: 320, height: 400 }]),
      querySelector: (sel) => (sel === '.st-chatu8-ai-dialog-close' ? {
        click() {
          closeClicked = true;
          aiAsyncDlg.hidden = true;
        },
      } : null),
    });
    globalThis.document = {
      querySelectorAll: (q) => (q === '.st-chatu8-ai-dialog' ? [aiAsyncDlg] : []),
      getElementById: () => null,
    };
    assert.equal(closeTopChatu8Layer(), true);
    assert.equal(closeClicked, true);
    assert.equal(aiAsyncDlg.style.top, '80px', '关闭按钮已隐藏对话窗时不应误强制覆盖 top:-9999px');

    // 4) ai-dialog 无关闭按钮时兜底停泊 top:-9999px
    const aiNoBtnDlg = makeMockEl('st-chatu8-ai-dialog', {
      style: { display: 'flex', top: '80px' },
      getClientRects: () => [{ width: 320, height: 400 }],
    });
    globalThis.document = {
      querySelectorAll: (q) => (q === '.st-chatu8-ai-dialog' ? [aiNoBtnDlg] : []),
      getElementById: () => null,
    };
    assert.equal(closeTopChatu8Layer(), true);
    assert.equal(aiNoBtnDlg.style.top, '-9999px', '无关闭按钮时应兜底停泊 top:-9999px');
  } finally {
    globalThis.document = prevDoc;
  }
});

test('st-chatu8: 隐藏/拖拽 FAB 不误改坐标、visualViewport 钳位、快捷按钮防重与卸载清理', () => {
  const prevWin = globalThis.window;
  const prevDoc = globalThis.document;

  const vvListeners = new Map();
  const winListeners = new Map();
  const mockVisualViewport = {
    width: 390,
    height: 700,
    addEventListener(type, fn) { vvListeners.set(type, fn); },
    removeEventListener(type, fn) { if (vvListeners.get(type) === fn) vvListeners.delete(type); },
  };

  let hasModal = true;
  let hasOptionToggle = true;
  const barChildren = [];
  const bar = {
    id: 'script-buttons-bar',
    children: barChildren,
    appendChild(node) {
      node.parentNode = bar;
      barChildren.push(node);
      return node;
    },
    removeChild(node) {
      const idx = barChildren.indexOf(node);
      if (idx >= 0) barChildren.splice(idx, 1);
    },
    querySelector(sel) {
      if (sel.includes('data-chatu8-quick')) {
        return barChildren.find((c) => c.attrs?.['data-chatu8-quick'] === '1') || null;
      }
      if (sel.includes('option_toggle_AN88')) {
        return barChildren.find((c) => c.dataset?.targetId === 'option_toggle_AN88') || null;
      }
      return null;
    },
  };

  const fab = {
    id: 'st-chatu8-fab',
    hidden: false,
    style: { display: 'none', left: '500px', top: '900px' },
    dataset: {},
    classList: { contains: () => false },
    getClientRects: () => (fab.style.display === 'none' ? [] : [{ width: 48, height: 48 }]),
    getBoundingClientRect: () => (fab.style.display === 'none'
      ? { left: 500, top: 900, width: 0, height: 0 }
      : { left: parseFloat(fab.style.left), top: parseFloat(fab.style.top), width: 48, height: 48 }),
  };

  const createBtn = () => {
    const btn = {
      id: '',
      type: '',
      className: '',
      title: '',
      textContent: '',
      attrs: {},
      setAttribute(k, v) { this.attrs[k] = v; },
      getAttribute(k) { return this.attrs[k] ?? null; },
      addEventListener() {},
      remove() { bar.removeChild(btn); },
    };
    return btn;
  };

  const mockDoc = {
    documentElement: { clientWidth: 390, clientHeight: 844 },
    getElementById(id) {
      if (id === 'script-buttons-bar') return bar;
      if (id === 'st-chatu8-fab') return fab;
      if (id === 'ch-settings-modal') return hasModal ? { id } : null;
      if (id === 'option_toggle_AN88') return hasOptionToggle ? { id, textContent: '智绘姬设置' } : null;
      if (id === 'dl-chatu8-quick-btn') return barChildren.find((c) => c.id === 'dl-chatu8-quick-btn') || null;
      return null;
    },
    createElement: () => createBtn(),
    addEventListener() {},
    removeEventListener() {},
  };

  const mockWin = {
    innerWidth: 390,
    innerHeight: 844,
    visualViewport: mockVisualViewport,
    addEventListener(type, fn) { winListeners.set(type, fn); },
    removeEventListener(type, fn) { if (winListeners.get(type) === fn) winListeners.delete(type); },
  };

  try {
    globalThis.window = mockWin;
    globalThis.document = mockDoc;

    let syncCount1 = 0;
    let syncCount2 = 0;
    const handle = initChatu8AppCompat({ onQuickBarSync: () => { syncCount1 += 1; } });

    // 1) 隐藏 FAB 不被误改坐标
    assert.equal(fab.style.left, '500px');
    assert.equal(fab.style.top, '900px');

    // 2) 可见后按 visualViewport (390x700) 钳位
    fab.style.display = 'flex';
    assert.equal(handle.clampFabToViewport(), true);
    assert.equal(fab.style.left, '334px'); // 390 - 48 - 8
    assert.equal(fab.style.top, '576px');  // 700 - 48 - 76

    // 3) 拖拽态跳过钳位
    fab.style.left = '999px';
    fab.dataset.dragging = '1';
    assert.equal(handle.clampFabToViewport(), false);
    assert.equal(fab.style.left, '999px');
    fab.dataset.dragging = '';

    // 4) 快捷栏按钮统一包含 dl-btn dl-script-btn
    assert.equal(syncCount1, 1);
    const quickBtn = barChildren.find((c) => c.id === 'dl-chatu8-quick-btn');
    assert.ok(quickBtn);
    assert.equal(quickBtn.className, 'dl-btn dl-script-btn');

    // 5) 单例复用允许更新 onQuickBarSync 回调引用
    const reused = initChatu8AppCompat({ onQuickBarSync: () => { syncCount2 += 1; } });
    assert.equal(reused, handle);

    // 6) 卸载智绘姬节点后自动清理残留快捷按钮并触发新回调
    hasModal = false;
    hasOptionToggle = false;
    assert.equal(handle.ensureQuickBarButton(), false);
    assert.equal(barChildren.length, 0);
    assert.equal(syncCount2, 1);

    // 7) 已有指向 #option_toggle_AN88 的按钮时不重复注入
    hasOptionToggle = true;
    barChildren.push({ id: 'other-btn', dataset: { targetId: 'option_toggle_AN88' } });
    assert.equal(handle.ensureQuickBarButton(), false);
    assert.equal(barChildren.length, 1);

    // 8) visualViewport resize 监听已注册且 dispose 后移除
    assert.ok(vvListeners.has('resize'), '应监听 window.visualViewport resize');
    handle.dispose();
    assert.equal(vvListeners.has('resize'), false, 'dispose 应移除 visualViewport resize 监听');
  } finally {
    globalThis.window = prevWin;
    globalThis.document = prevDoc;
  }
});

test('batch2: 中文 ch_name 上传+列举一致、畸形 data: URL 返回 400、/user/images/ 与 third-party 穿越/非法 % 拦截及 502/503 降级', async () => {
  assert.equal(sanitizeImageFolder('测试角色'), '____');
  assert.equal(sanitizeImageFolder('user/images/测试角色/'), '____');

  const fakeWin = {
    location: new URL('http://127.0.0.1:18923/index.html'),
    fetch: async () => new Response('404', { status: 404 }),
  };
  installLocalApiFetchInterceptor({ apiConfig: {} }, fakeWin);

  // 1) 中文 ch_name 上传后通过相同中文 folder 列举可命中
  const upRes = await fakeWin.fetch('/api/images/upload', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      ch_name: '智绘测试角',
      filename: 'pose_1',
      format: 'png',
      image: 'data:image/png;base64,AAAA',
    }),
  });
  assert.equal(upRes.status, 200);
  const upJson = await upRes.json();
  assert.equal(upJson.path, 'user/images/_____/pose_1.png');

  const listRes = await fakeWin.fetch('/api/images/list', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ folder: '智绘测试角' }),
  });
  assert.equal(listRes.status, 200);
  const listed = await listRes.json();
  assert.ok(listed.includes('pose_1.png'), '中文 folder 列举应能找到同目录上传的图片');

  // 2) 畸形 data: URL（缺少逗号分隔符）应返回 400
  const badDataRes = await fakeWin.fetch('/api/images/upload', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      ch_name: 'chatu8',
      filename: 'bad_img',
      format: 'png',
      image: 'data:image/png;base64AAAA',
    }),
  });
  assert.equal(badDataRes.status, 400);

  // 3) /user/images/ 路径穿越（含 %2e%2e%2f 与反斜杠）及非法 % 编码拦截，返回 400 且不抛 URIError
  const badPctImg = await fakeWin.fetch('/user/images/chatu8/%E0%A4%A.png');
  assert.equal(badPctImg.status, 400);
  const travImg1 = await fakeWin.fetch('/user/images/chatu8/%2e%2e%2fsecret.png');
  assert.equal(travImg1.status, 400);
  const travImg2 = await fakeWin.fetch('/user/images/chatu8%5c..%5csecret.png');
  assert.equal(travImg2.status, 400);

  // 4) /scripts/extensions/third-party/ 穿越/非法 % 拦截，以及 SW 返回 500/502/503 时降级读内存扩展文件
  const eng = new ExtensionEngine();
  eng.extensions.set('st-chatu8', {
    id: 'st-chatu8',
    enabled: true,
    files: {
      'ui/panel.html': { mime: 'text/html; charset=utf-8', data: new TextEncoder().encode('<p>ok</p>').buffer },
    },
  });

  const prevNavDesc = Object.getOwnPropertyDescriptor(globalThis, 'navigator');
  let swStatus = 502;
  const swWin = {
    location: new URL('http://127.0.0.1:18923/index.html'),
    fetch: async () => new Response('upstream error', { status: swStatus }),
  };
  installLocalApiFetchInterceptor({ apiConfig: {}, extensionEngine: eng }, swWin);

  try {
    Object.defineProperty(globalThis, 'navigator', {
      configurable: true,
      value: { serviceWorker: { controller: {} } },
    });
    assert.equal((await swWin.fetch('/scripts/extensions/third-party/st-chatu8/%E0%A4%A.js')).status, 400);
    assert.equal((await swWin.fetch('/scripts/extensions/third-party/st-chatu8/ui/%2e%2e%2fsecret.js')).status, 400);
    assert.equal((await swWin.fetch('/scripts/extensions/third-party/st-chatu8/ui%5c..%5csecret.js')).status, 400);

    for (const code of [404, 500, 502, 503]) {
      swStatus = code;
      const r = await swWin.fetch('/scripts/extensions/third-party/st-chatu8/ui/panel.html');
      assert.equal(r.status, 200, `SW 返回 ${code} 时应降级命中扩展引擎`);
      assert.equal(await r.text(), '<p>ok</p>');
    }
  } finally {
    if (prevNavDesc) Object.defineProperty(globalThis, 'navigator', prevNavDesc);
    else delete globalThis.navigator;
  }
});

test('batch2: NovelAI 多帧 msgpack 提取最后一帧完整 PNG、status 断网返回 502 JSON、api_url 不重复追加后缀', async () => {
  const makeChunk = (typeStr, payloadBytes) => {
    const out = new Uint8Array(12 + payloadBytes.length);
    const dv = new DataView(out.buffer);
    dv.setUint32(0, payloadBytes.length, false);
    for (let i = 0; i < 4; i++) out[4 + i] = typeStr.charCodeAt(i);
    out.set(payloadBytes, 8);
    if (typeStr === 'IEND' && payloadBytes.length === 0) {
      out.set([0xae, 0x42, 0x60, 0x82], 8);
    }
    return out;
  };
  const pngSig = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
  const concatBytes = (...arrs) => {
    const total = arrs.reduce((s, a) => s + a.length, 0);
    const res = new Uint8Array(total);
    let off = 0;
    for (const a of arrs) { res.set(a, off); off += a.length; }
    return res;
  };
  const previewPng = concatBytes(pngSig, makeChunk('IHDR', new Uint8Array(13)), makeChunk('IDAT', new Uint8Array([1, 2])), makeChunk('IEND', new Uint8Array(0)));
  const finalPng = concatBytes(pngSig, makeChunk('IHDR', new Uint8Array(13)), makeChunk('IDAT', new Uint8Array([9, 8, 7, 6])), makeChunk('IEND', new Uint8Array(0)));
  const truncatedPng = concatBytes(pngSig, makeChunk('IHDR', new Uint8Array(13)));
  const multiFrameMsgpack = concatBytes(
    new Uint8Array([0x82, 0xa3, 0x69, 0x6d, 0x67]),
    previewPng,
    new Uint8Array([0x82, 0xa3, 0x69, 0x6d, 0x67]),
    finalPng,
    new Uint8Array([0x82, 0xa3, 0x69, 0x6d, 0x67]),
    truncatedPng
  );

  const requestedUrls = [];
  const fakeWin = {
    location: new URL('http://127.0.0.1:18923/index.html'),
    fetch: async (url) => {
      const u = String(url);
      requestedUrls.push(u);
      if (u.includes('/user/subscription')) {
        throw new TypeError('Network down');
      }
      return new Response(multiFrameMsgpack, { status: 200, headers: { 'Content-Type': 'application/x-msgpack' } });
    },
  };
  installLocalApiFetchInterceptor({ apiConfig: {} }, fakeWin);

  // 1) /api/novelai/status 断网返回优雅 502 JSON 而非 reject
  const stRes = await fakeWin.fetch('/api/novelai/status', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ key: 'pst-test' }),
  });
  assert.equal(stRes.status, 502);
  const stJson = await stRes.json();
  assert.match(String(stJson.error || ''), /Network down/);

  // 2) 多帧 msgpack 提取最后一帧完整 PNG（跳过首帧预览与尾部残缺帧）+ api_url 已含 /ai/generate-image 不重复追加
  const genRes = await fakeWin.fetch('/api/novelai/generate-image', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      key: 'pst-test',
      prompt: '1girl',
      api_url: 'https://proxy.example.com/ai/generate-image/',
    }),
  });
  assert.equal(genRes.status, 200);
  assert.equal(await genRes.text(), Buffer.from(finalPng).toString('base64'));
  assert.equal(requestedUrls[1], 'https://proxy.example.com/ai/generate-image');
});

test('batch2: ComfyUI 缺失 prompt_id 立即 502 不死轮询、无扩展名回退 png 及 /api/sd/* UTF-8 auth 编码', async () => {
  let historyPollCount = 0;
  let capturedSdAuth = '';
  const fakeWin = {
    location: new URL('http://127.0.0.1:18923/index.html'),
    fetch: async (url, init) => {
      const u = String(url);
      if (u === 'http://127.0.0.1:8188/prompt') {
        return new Response(JSON.stringify({ error: { message: 'invalid workflow' }, node_errors: { '3': ['bad'] } }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        });
      }
      if (u.startsWith('http://127.0.0.1:8188/history/')) {
        historyPollCount += 1;
        return new Response('{}', { status: 200 });
      }
      if (u === 'http://127.0.0.1:8189/prompt') {
        return new Response(JSON.stringify({ prompt_id: 'pid_noext' }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        });
      }
      if (u === 'http://127.0.0.1:8189/history/pid_noext') {
        return new Response(JSON.stringify({
          pid_noext: { outputs: { '9': { images: [{ filename: 'render_output_noext', subfolder: '', type: 'output' }] } } },
        }), { status: 200, headers: { 'Content-Type': 'application/json' } });
      }
      if (u.startsWith('http://127.0.0.1:8189/view?')) {
        return new Response(new Uint8Array([1, 2, 3]), { status: 200 });
      }
      if (u === 'http://127.0.0.1:7860/sdapi/v1/options') {
        capturedSdAuth = init?.headers?.Authorization || '';
        return new Response('{}', { status: 200 });
      }
      return new Response('404', { status: 404 });
    },
  };
  installLocalApiFetchInterceptor({ apiConfig: {} }, fakeWin);

  // 1) 缺失 prompt_id 立即返回 502 JSON 透传 error / node_errors 且 0 次 /history 轮询
  const errRes = await fakeWin.fetch('/api/sd/comfy/generate', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ url: 'http://127.0.0.1:8188', prompt: { '3': {} } }),
  });
  assert.equal(errRes.status, 502);
  assert.equal(historyPollCount, 0);
  const errJson = await errRes.json();
  assert.deepEqual(errJson.error, { message: 'invalid workflow' });
  assert.deepEqual(errJson.node_errors, { '3': ['bad'] });

  // 2) 文件名无 '.' 后缀时 format 默认回退 'png'
  const noExtRes = await fakeWin.fetch('/api/sd/comfy/generate', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ url: 'http://127.0.0.1:8189', prompt: { '3': {} } }),
  });
  assert.equal(noExtRes.status, 200);
  const noExtJson = await noExtRes.json();
  assert.equal(noExtJson.format, 'png');

  // 3) /api/sd/* UTF-8 auth 编码不抛 InvalidCharacterError
  const sdRes = await fakeWin.fetch('/api/sd/ping', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ url: 'http://127.0.0.1:7860', auth: '用户:密码123' }),
  });
  assert.equal(sdRes.status, 200);
  assert.equal(capturedSdAuth, `Basic ${Buffer.from('用户:密码123', 'utf8').toString('base64')}`);
});

test('batch2: sanitizeExtId 纯中文确定性 FNV-1a 哈希与 ./.. 拦截、readExtensionFile 路径穿越拒绝及禁用扩展不回写缓存', async () => {
  // 1) sanitizeExtId 确定性哈希与 ./.. 拦截
  const h1 = sanitizeExtId('智绘姬');
  const h2 = sanitizeExtId('智绘姬');
  const h3 = sanitizeExtId('其他插件');
  assert.equal(h1, h2, '同一纯中文名多次 sanitizeExtId 必须确定性一致');
  assert.match(h1, /^ext_[0-9a-f]{8}$/);
  assert.notEqual(h1, h3);

  for (const dangerous of ['.', '..', '...', '....']) {
    const out = sanitizeExtId(dangerous);
    assert.notEqual(out, '.');
    assert.notEqual(out, '..');
    assert.match(out, /^ext_[0-9a-f]{8}$/);
  }

  // 2) readExtensionFile / getVirtualFileRecord 路径归一化与穿越/非法 % 拦截
  const eng = new ExtensionEngine();
  eng.extensions.set('demo-ext', {
    id: 'demo-ext',
    enabled: true,
    files: {
      'ui/sub/view.html': { mime: 'text/html', data: new TextEncoder().encode('<b>hi</b>').buffer },
    },
  });
  const okHit = await eng.readExtensionFile('demo-ext', './ui//./sub\\view.html?v=1');
  assert.ok(okHit);
  assert.equal(okHit.path, 'ui/sub/view.html');

  assert.equal(await eng.readExtensionFile('demo-ext', '../secret.js'), null);
  assert.equal(await eng.readExtensionFile('demo-ext', 'ui/%2e%2e/secret.js'), null);
  assert.equal(await eng.readExtensionFile('demo-ext', 'ui\\..\\secret.js'), null);
  assert.equal(await eng.readExtensionFile('demo-ext', 'ui/%E0%A4%A.js'), null);
  assert.equal(eng.getVirtualFileRecord('demo-ext', 'ui/../secret.js'), null);
  assert.equal(eng.getVirtualFileRecord('..', 'ui/sub/view.html'), null);

  // 3) IDB 回读命中已禁用扩展时，不回写 this.extensions 活跃缓存
  const prevIdb = globalThis.indexedDB;
  try {
    globalThis.indexedDB = {};
    eng._dbGetAll = async () => [{
      id: 'disabled-ext',
      enabled: false,
      files: { 'a.txt': { mime: 'text/plain', data: new TextEncoder().encode('x').buffer } },
    }];
    const resDisabled = await eng.readExtensionFile('disabled-ext', 'a.txt');
    assert.ok(resDisabled);
    assert.equal(eng.extensions.has('disabled-ext'), false, '已禁用扩展不应被 readExtensionFile 回写进活跃缓存');
  } finally {
    globalThis.indexedDB = prevIdb;
  }
});

test('batch2: globals-bridge 对空串与纯空白 token 兜底回填 dl-local-csrf', () => {
  const prevWin = globalThis.window;
  const makeMockSelf = () => ({
    apiConfig: {},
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
  });

  try {
    for (const emptyToken of ['', '   ', '\t\n']) {
      const mockTarget = {
        token: emptyToken,
        location: new URL('http://127.0.0.1:18923/index.html'),
        fetch: async () => new Response('ok', { status: 200 }),
      };
      globalThis.window = mockTarget;
      installTavernGlobals(makeMockSelf(), mockTarget);
      assert.equal(mockTarget.token, 'dl-local-csrf', `token=${JSON.stringify(emptyToken)} 应兜底回填 dl-local-csrf`);
    }
  } finally {
    globalThis.window = prevWin;
  }
});
