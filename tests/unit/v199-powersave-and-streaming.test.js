import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import {
  DEFAULT_READING_PREFS,
  loadReadingPrefs,
  saveReadingPrefs,
  applyReadingPrefs,
  isPowerSaveModeEnabled,
} from '../../public/ui/api-modal.js';
import {
  computeStreamingScheduleDelay,
  createStreamingRenderState,
  renderStreamingFrame,
} from '../../public/app/generation-controller.js';
import {
  platform,
  installNativeShellHooks,
  __setAppBackgroundForTest,
} from '../../public/core/platform.js';
import { buildFrontendIframeSrcdoc } from '../../public/app/helpers.js';
import { LlmClient, STREAM_IDLE_TIMEOUT_MS } from '../../public/core/llm-client.js';

function createMemoryLS(initial = {}) {
  const map = new Map(Object.entries(initial));
  return {
    getItem: (k) => (map.has(k) ? map.get(k) : null),
    setItem: (k, v) => map.set(k, String(v)),
    removeItem: (k) => map.delete(k),
  };
}

test('v1.9.9: 省电降温模式读写持久化、DOM dataset 与楼层 iframe 穿透同步', () => {
  const ls = createMemoryLS();
  const def = loadReadingPrefs(ls);
  assert.equal(def.powerSaveMode, false);
  assert.deepEqual(def, DEFAULT_READING_PREFS);

  const iframeRoot = {
    dataset: {},
    style: { setProperty() {} },
  };
  const fakeRoot = {
    dataset: {},
    style: { setProperty() {} },
    ownerDocument: {
      querySelectorAll(sel) {
        return sel === 'iframe.dl-th-iframe' ? [{ contentDocument: { documentElement: iframeRoot } }] : [];
      },
    },
  };

  applyReadingPrefs({ ...def, powerSaveMode: true }, fakeRoot);
  assert.equal(fakeRoot.dataset.dlPowersave, '1');
  assert.equal(iframeRoot.dataset.dlPowersave, '1');
  assert.equal(isPowerSaveModeEnabled(fakeRoot), true);

  const saved = saveReadingPrefs({ ...def, powerSaveMode: true }, ls);
  assert.equal(saved.powerSaveMode, true);
  assert.equal(loadReadingPrefs(ls).powerSaveMode, true);

  applyReadingPrefs({ ...def, powerSaveMode: false }, fakeRoot);
  assert.equal(fakeRoot.dataset.dlPowersave, undefined);
  assert.equal(iframeRoot.dataset.dlPowersave, undefined);
  assert.equal(isPowerSaveModeEnabled(fakeRoot), false);
});

test('v1.9.9: 流式调度间隔在省电模式下自动拉宽节流阶梯', () => {
  assert.equal(computeStreamingScheduleDelay({ textLength: 500, lastCostMs: 4, powerSaveMode: false }), 120);
  assert.equal(computeStreamingScheduleDelay({ textLength: 1800, lastCostMs: 4, powerSaveMode: false }), 200);
  assert.equal(computeStreamingScheduleDelay({ textLength: 4200, lastCostMs: 4, powerSaveMode: false }), 320);

  assert.equal(computeStreamingScheduleDelay({ textLength: 500, lastCostMs: 4, powerSaveMode: true }), 260);
  assert.equal(computeStreamingScheduleDelay({ textLength: 1800, lastCostMs: 4, powerSaveMode: true }), 420);
  assert.equal(computeStreamingScheduleDelay({ textLength: 4200, lastCostMs: 4, powerSaveMode: true }), 650);
  assert.equal(computeStreamingScheduleDelay({ textLength: 500, lastCostMs: 80, powerSaveMode: true }), 360);
});

test('v1.9.9: 流式 <think> 思考折叠阶段跳过冗余正文正则/Markdown 重算与 scrollHeight 强制同步重排', () => {
  let aiRegexCalls = 0;
  let reasoningRegexCalls = 0;
  let scrollHeightReads = 0;

  const summaryEl = { textContent: '' };
  const rBodyEl = { innerHTML: '' };
  let rDetailsEl = null;
  const textNode = { innerHTML: '' };

  const fakeDoc = {
    createElement(tag) {
      if (tag === 'details') {
        const d = {
          className: '',
          open: false,
          dataset: {},
          append() {},
          addEventListener() {},
          querySelector(sel) {
            if (sel === 'summary') return summaryEl;
            if (sel === '.dl-reasoning-body') return rBodyEl;
            return null;
          },
        };
        return d;
      }
      return {};
    },
  };

  textNode.parentElement = {
    insertBefore(node) {
      rDetailsEl = node;
    },
  };

  const mesNode = {
    querySelector(sel) {
      if (sel === '.mes_text') return textNode;
      if (sel === '.dl-reasoning') return rDetailsEl;
      return null;
    },
  };

  const sheldEl = {
    scrollTop: 100,
    clientHeight: 600,
    get scrollHeight() {
      scrollHeightReads += 1;
      return 740;
    },
  };

  const runtime = {
    formatAsTavernRegexedString(str, type) {
      if (type === 'ai_output') aiRegexCalls += 1;
      if (type === 'reasoning') reasoningRegexCalls += 1;
      return String(str || '');
    },
  };

  const state = createStreamingRenderState();

  // 第 1 帧思考到达：挂载折叠思考框，正文置空（仅跑 1 次 ai_output）
  renderStreamingFrame({
    mesNode,
    sheldEl,
    fullText: '<think>推演第一步',
    apiReasoning: '',
    runtime,
    state,
    doc: fakeDoc,
  });
  assert.equal(aiRegexCalls, 1);
  assert.equal(reasoningRegexCalls, 0);
  assert.equal(summaryEl.textContent, '思考中（5 字）…');
  const initialScrollReads = scrollHeightReads;

  // 后续连续 40 帧仅新增 <think> 思考内容（折叠未展开）：ai_output 正则、Markdown 与 scrollHeight 强制测量均为 0 次
  for (let i = 1; i <= 40; i++) {
    const res = renderStreamingFrame({
      mesNode,
      sheldEl,
      fullText: `<think>${'深层推演'.repeat(i)}`,
      apiReasoning: '',
      runtime,
      state,
      doc: fakeDoc,
    });
    assert.equal(res.skippedContentPass, true);
    assert.equal(res.mutated, false);
  }
  assert.equal(aiRegexCalls, 1);
  assert.equal(reasoningRegexCalls, 0);
  assert.equal(scrollHeightReads, initialScrollReads);
  assert.equal(summaryEl.textContent, `思考中（${4 * 40} 字）…`);

  // 思考闭合、正文开始输出：立即恢复正文渲染并切换摘要标题
  const finalRes = renderStreamingFrame({
    mesNode,
    sheldEl,
    fullText: `<think>${'深层推演'.repeat(40)}</think>星斗大森林微风轻拂。`,
    apiReasoning: '',
    runtime,
    state,
    doc: fakeDoc,
  });
  assert.equal(finalRes.skippedContentPass, false);
  assert.equal(aiRegexCalls, 2);
  assert.equal(summaryEl.textContent, '思考过程（160 字）');
  assert.ok(textNode.innerHTML.includes('星斗大森林微风轻拂'));
});

test('v1.9.9: 原生前后台钩子串联与后台标记同步，且 buildFrontendIframeSrcdoc 携带省电与休眠样式', () => {
  const prevWin = globalThis.window;
  const prevDoc = globalThis.document;
  try {
    const winListeners = new Map();
    const docEl = { dataset: {} };
    globalThis.document = {
      visibilityState: 'visible',
      documentElement: docEl,
      addEventListener() {},
      querySelectorAll() { return []; },
    };
    globalThis.window = {
      DouluoAndroid: {
        setPowerSaveMode: (v) => { docEl._nativePs = v; },
      },
      addEventListener(ev, fn) { winListeners.set(ev, fn); },
    };

    let flushed = 0;
    let resumed = 0;
    const transitions = [];
    const offVis = platform.onAppVisibilityChange((bg) => transitions.push(bg));
    const offRes = platform.onNativeResume(() => { resumed += 1; });

    installNativeShellHooks({ onFlushStorage: () => { flushed += 1; } });
    assert.equal(platform.isAppInBackground(), false);

    globalThis.window.__dlFlushStorage();
    assert.equal(flushed, 1);
    assert.equal(platform.isAppInBackground(), true);
    assert.equal(docEl.dataset.dlBg, '1');

    globalThis.window.__dlOnNativeResume();
    assert.equal(resumed, 1);
    assert.equal(platform.isAppInBackground(), false);
    assert.equal(docEl.dataset.dlBg, undefined);
    assert.deepEqual(transitions, [true, false]);

    assert.equal(platform.setPowerSaveMode(true), true);
    assert.equal(docEl._nativePs, true);

    offVis();
    offRes();
    __setAppBackgroundForTest(false);
  } finally {
    globalThis.window = prevWin;
    globalThis.document = prevDoc;
  }

  const srcdoc = buildFrontendIframeSrcdoc('<!DOCTYPE html><html><head></head><body><div>card</div></body></html>', 3);
  assert.ok(srcdoc.includes('html[data-dl-powersave="1"]'));
  assert.ok(srcdoc.includes('html[data-dl-idle="1"]'));
  assert.ok(srcdoc.includes('animation-play-state:paused !important'));
});

test('v1.9.9: 原生 MainActivity 与 KeepAliveService 包含高刷降频及悬浮球脉冲收敛，同时完整保留后台生成防冻结护栏', () => {
  const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
  const ma = fs.readFileSync(path.join(repoRoot, 'android-native/src/com/zhetian/universe/app/MainActivity.java'), 'utf8');
  const ka = fs.readFileSync(path.join(repoRoot, 'android-native/src/com/zhetian/universe/app/KeepAliveService.java'), 'utf8');
  const html = fs.readFileSync(path.join(repoRoot, 'public/index.html'), 'utf8');
  const css = fs.readFileSync(path.join(repoRoot, 'public/styles/floors-and-tools.css'), 'utf8');

  assert.ok(html.includes('id="cfg-read-powersave"'));
  assert.ok(css.includes('html[data-dl-powersave="1"]'));
  assert.ok(css.includes('html[data-dl-idle="1"]'));
  assert.ok(ma.includes('public void setPowerSaveMode(boolean enabled)'));
  assert.ok(ma.includes('applyWindowRefreshRatePolicy'));
  assert.ok(ma.includes('if (visibility != View.VISIBLE && isGenerating && isKeepAliveEnabled())'));
  assert.ok(ma.includes('if (!(isGenerating && isKeepAliveEnabled()))'));
  assert.ok(ka.includes('suppressForegroundOverlay'));
  assert.ok(!ka.includes('ValueAnimator.INFINITE'));
});

test('v1.9.9.1: 流式空闲超时放宽至 10 分钟 (600000ms)，且原生代理同步对齐 600000ms', () => {
  assert.equal(STREAM_IDLE_TIMEOUT_MS, 600000);
  const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
  const uph = fs.readFileSync(path.join(repoRoot, 'android-native/src/com/zhetian/universe/app/UpstreamProxyHandler.java'), 'utf8');
  assert.ok(uph.includes('PROXY_TIMEOUT_MS = 600000'));
});

test('v1.9.9.1: LlmClient 在 stream:true 下兼容假流式反代返回整包 JSON（application/json 及伪 text/event-stream）', async () => {
  const prevFetch = globalThis.fetch;
  try {
    const mockRuntime = {
      apiConfig: { baseUrl: 'https://fake-proxy.example.com/v1', apiKey: 'sk-test', model: 'gemini-2.5-pro', stream: true },
      presetEngine: null,
    };
    const client = new LlmClient(mockRuntime);

    // 情况 A：上游无视 stream:true 直接返回 Content-Type: application/json
    globalThis.fetch = async () => new Response(
      JSON.stringify({
        id: 'chatcmpl-fake-a',
        choices: [{ index: 0, finish_reason: 'stop', message: { role: 'assistant', reasoning_content: '内部长考A', content: '假流式整包回复A' } }],
      }),
      { status: 200, headers: { 'Content-Type': 'application/json; charset=utf-8' } }
    );
    const tokensA = [];
    const resA = await client.callOpenAI([{ role: 'user', content: 'hi' }], {
      stream: true,
      isMain: true,
      onToken: (full, delta, reasoning) => tokensA.push({ full, delta, reasoning }),
    });
    assert.equal(resA, '假流式整包回复A');
    assert.equal(client.lastGenerationReasoning, '内部长考A');
    assert.equal(tokensA.length, 1);
    assert.equal(tokensA[0].full, '假流式整包回复A');

    // 情况 B：上游返回 Content-Type: text/event-stream + 心跳注释后直接吐无 data: 前缀的整包 JSON
    const rawBodyB = ': keep-alive\n\n' + JSON.stringify({
      id: 'chatcmpl-fake-b',
      choices: [{ index: 0, finish_reason: 'stop', message: { role: 'assistant', reasoning: '内部长考B', content: '假流式无前缀回复B' } }],
    });
    globalThis.fetch = async () => new Response(rawBodyB, {
      status: 200,
      headers: { 'Content-Type': 'text/event-stream; charset=utf-8' },
    });
    const tokensB = [];
    const resB = await client.callOpenAI([{ role: 'user', content: 'hi' }], {
      stream: true,
      isMain: true,
      onToken: (full, delta, reasoning) => tokensB.push({ full, delta, reasoning }),
    });
    assert.equal(resB, '假流式无前缀回复B');
    assert.equal(client.lastGenerationReasoning, '内部长考B');
    assert.equal(tokensB.length, 1);
  } finally {
    globalThis.fetch = prevFetch;
  }
});
