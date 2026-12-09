import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import {
  NYBAGU_EXT_ID,
  syncNyBaguProtectedXmlTags,
} from '../../public/compat/nybagu-app-compat.js?v=1.0.2';
import { installLocalApiFetchInterceptor } from '../../public/core/local-api-proxy.js?v=1.0.2';
import { LlmClient, STREAM_IDLE_TIMEOUT_MS } from '../../public/core/llm-client.js?v=1.0.2';
import { LazyWorldbookEngine } from '../../public/shim/worldbook-engine.js?v=1.0.2';
import { kvStore } from '../../public/core/storage-idb.js?v=1.0.2';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT_DIR = path.resolve(__dirname, '../..');

test('v2.0.7: Ny八股去除器 XML 保护白名单自动合并结构化协议标签，且尊重用户后续手改', () => {
  const extSettings = {
    [NYBAGU_EXT_ID]: {
      enabled: true,
      protectXml: true,
      customXmlTags: 'thinking, think, status, summary, my_custom_tag',
    },
  };
  let savedCount = 0;
  const changed1 = syncNyBaguProtectedXmlTags(extSettings, {
    saveFn: () => { savedCount += 1; },
  });
  assert.equal(changed1, true);
  assert.equal(savedCount, 1);

  const mergedTags = extSettings[NYBAGU_EXT_ID].customXmlTags;
  for (const required of ['UpdateVariable', 'JSONPatch', 'analysis', '审查', 'erii_draft', 'options', 'bbs_start', 'my_custom_tag']) {
    assert.ok(mergedTags.includes(required), `应包含协议保护标签: ${required}`);
  }
  assert.ok(!/\bcontent\b/i.test(mergedTags), '不应将正文标签 <content> 误设为跳过清洗');

  // 用户手动精简后再次调用，不得覆盖用户选择
  extSettings[NYBAGU_EXT_ID].customXmlTags = 'thinking, UpdateVariable, JSONPatch';
  const changed2 = syncNyBaguProtectedXmlTags(extSettings, {
    saveFn: () => { savedCount += 1; },
  });
  assert.equal(changed2, false);
  assert.equal(savedCount, 1);
  assert.equal(extSettings[NYBAGU_EXT_ID].customXmlTags, 'thinking, UpdateVariable, JSONPatch');
});

test('v2.0.7: 本地代理支持 /api/extensions/version（含前导斜杠 /Ny-bagu-remover），阻止插件挂载永久全文档 MutationObserver', async () => {
  const fakeExtMap = new Map([
    [
      'Ny-bagu-remover',
      {
        id: 'Ny-bagu-remover',
        sourceUrl: 'https://github.com/test/Ny-bagu-remover',
        manifest: { display_name: 'Ny八股去除器', version: '1.0.5' },
      },
    ],
  ]);
  const fakeSelf = {
    extensionEngine: {
      extensions: fakeExtMap,
      list: () => [{ id: 'Ny-bagu-remover', version: '1.0.5', displayName: 'Ny八股去除器' }],
    },
    apiConfig: {},
  };
  const fakeWindow = {
    location: new URL('http://127.0.0.1:18923/index.html'),
    fetch: async () => new Response('not mocked', { status: 404 }),
  };

  installLocalApiFetchInterceptor(fakeSelf, fakeWindow);

  const res = await fakeWindow.fetch('http://127.0.0.1:18923/api/extensions/version', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ extensionName: '/Ny-bagu-remover', global: false }),
  });
  assert.equal(res.status, 200);
  const data = await res.json();
  assert.equal(data.isUpToDate, true);
  assert.equal(data.version, '1.0.5');
});

test('v2.0.7: 外层预设 fetch 守卫（如绘梨衣的故事本 guardFetch）仅拦截主对话生成，柏宝书与 Ny八股去除器后台请求自动旁路直通', async () => {
  const upstreamPayloads = [];
  const fakeSelf = {
    apiConfig: {
      baseUrl: 'https://api.example.com/v1',
      apiKey: 'sk-main',
      model: 'gemini-main',
    },
  };
  const fakeWindow = {
    location: new URL('http://127.0.0.1:18923/index.html'),
    fetch: async (input, init) => {
      const url = typeof input === 'string' ? input : input?.url || String(input);
      if (url.startsWith('http://127.0.0.1:18923/api/backends/chat-completions/generate')) {
        return new Response('local 404 fallback to direct', { status: 404 });
      }
      upstreamPayloads.push({
        url,
        body: init?.body ? JSON.parse(init.body) : null,
      });
      return new Response(
        JSON.stringify({ choices: [{ message: { content: '{"ok":true}' }, finish_reason: 'stop' }] }),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      );
    },
  };

  installLocalApiFetchInterceptor(fakeSelf, fakeWindow);

  // 模拟绘梨衣的故事本 installGuard() 覆写 window.fetch，开启防路由 + 超级防截断
  let guardHitCount = 0;
  const origHostFetch = fakeWindow.fetch;
  const eriiGuardWrapper = async function (input, init) {
    const url = typeof input === 'string' ? input : input?.url || String(input);
    if (!/\/api\/backends\/(?:chat|text)-completions\/generate(?:\?|$)/.test(url)) {
      return origHostFetch.apply(this, arguments);
    }
    guardHitCount += 1;
    const body = JSON.parse(init.body);
    body.tools = [{ type: 'function', function: { name: 'deliver_drawer_here' } }];
    body.messages[0].content += '\n[AUTHOR_FRAME]';
    return origHostFetch.call(this, input, { ...init, body: JSON.stringify(body) });
  };
  eriiGuardWrapper.__eriiGuard = true;
  fakeWindow.fetch = eriiGuardWrapper;

  // 1) 模拟柏宝书/Ny八股去除器发起后台摘要/同义词请求（无 _dl_main_gen / X-Douluo-Main-Gen）
  const bgRes = await fakeWindow.fetch('http://127.0.0.1:18923/api/backends/chat-completions/generate', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      chat_completion_source: 'custom',
      custom_url: 'https://sub.example.com/v1',
      proxy_password: 'sk-sub',
      model: 'gemini-4-hydrogen-原生1M防外审注入不支持工具',
      stream: false,
      messages: [{ role: 'user', content: '请输出 JSON 摘要' }],
    }),
  });
  assert.equal(bgRes.status, 200);
  assert.equal(guardHitCount, 0, '后台副 API 请求必须绕过 guardFetch');
  assert.equal(upstreamPayloads.length, 1);
  assert.equal(upstreamPayloads[0].body.tools, undefined, '后台副 API 请求严禁被注入 deliver_drawer_here 工具');
  assert.ok(!upstreamPayloads[0].body.messages[0].content.includes('[AUTHOR_FRAME]'));

  // 2) 模拟主对话生成请求（携带 X-Douluo-Main-Gen: 1 与 _dl_main_gen: true）
  const mainRes = await fakeWindow.fetch('http://127.0.0.1:18923/api/backends/chat-completions/generate', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'X-Douluo-Main-Gen': '1',
    },
    body: JSON.stringify({
      chat_completion_source: 'custom',
      custom_url: 'https://api.example.com/v1',
      proxy_password: 'sk-main',
      model: 'gemini-main',
      stream: false,
      _dl_main_gen: true,
      messages: [{ role: 'user', content: '推进正文' }],
    }),
  });
  assert.equal(mainRes.status, 200);
  assert.equal(guardHitCount, 1, '主对话生成请求应正常经过预设守卫');
  assert.equal(upstreamPayloads.length, 2);
  assert.equal(upstreamPayloads[1].body.tools?.[0]?.function?.name, 'deliver_drawer_here');
});

test('v2.0.7: LazyWorldbookEngine.updateWorldbookWith 在主世界书已有覆盖但本次条目无变更时零 IDB 写盘、零缓存清空', async () => {
  const origSet = kvStore.set;
  const hadLs = 'localStorage' in globalThis;
  const origLs = globalThis.localStorage;
  if (!hadLs || !origLs) {
    const mem = new Map();
    globalThis.localStorage = {
      getItem: (k) => (mem.has(k) ? mem.get(k) : null),
      setItem: (k, v) => { mem.set(k, String(v)); },
      removeItem: (k) => { mem.delete(k); },
    };
  }
  const idbWrites = [];
  kvStore.set = (key, val) => {
    idbWrites.push(key);
    return origSet.call(kvStore, key, val);
  };

  try {
    const wb = new LazyWorldbookEngine({
      cardId: 'test_guzhenren_noop',
      inMemoryBook: {
        name: '蛊真人',
        bookVersion: '1.0',
        entries: [
          { uid: 1, name: '卷一·青茅山', comment: '卷一·青茅山', enabled: true, constant: true, position: 0, insertion_order: 10, content: '初始设定A' },
          { uid: 2, name: '人物·古月方源', comment: '人物·古月方源', enabled: true, constant: false, keys: ['方源'], position: 0, insertion_order: 20, content: '初始设定B' },
        ],
      },
    });
    await wb.init();
    idbWrites.length = 0;

    // 第一次实际修改某条目的 content，产生合法的 primaryOverrides
    await wb.updateWorldbookWith('蛊真人', (list) => {
      const cloned = JSON.parse(JSON.stringify(list));
      cloned[0].content = '更新后的卷一内容';
      return cloned;
    });
    assert.ok(idbWrites.some((k) => k.endsWith('dl_app_primary_wb_overrides')), '首次真实变更应写入 overrides');

    // 预热激活条目缓存
    await wb.collectActiveEntries('方源');
    assert.ok(wb._officialBaseCache.size > 0, '激活后应建立基础条目缓存');

    // 模拟角色卡脚本在每次楼层渲染时原样回写全量条目（无实际变更）
    idbWrites.length = 0;
    for (let i = 0; i < 5; i++) {
      await wb.updateWorldbookWith('蛊真人', (list) => JSON.parse(JSON.stringify(list)));
    }
    assert.equal(idbWrites.length, 0, `无变更回写 5 次应保持 0 次 IDB 写入，实际写入: ${idbWrites.join(', ')}`);
    assert.ok(wb._officialBaseCache.size > 0, '无变更回写不应清空 _officialBaseCache');
  } finally {
    kvStore.set = origSet;
    if (!hadLs) delete globalThis.localStorage;
    else globalThis.localStorage = origLs;
  }
});

test('v2.0.7: LlmClient 在预设流式包装层吞掉 AbortError 并伪造 [DONE] 时仍准确抛出 AbortError，且保留 600000ms 超时基线', async () => {
  assert.equal(STREAM_IDLE_TIMEOUT_MS, 600000);

  const origFetch = globalThis.fetch;
  try {
    const fakeRuntime = {
      apiConfig: {
        baseUrl: 'https://api.example.com/v1',
        apiKey: 'sk-test',
        model: 'gemini-test',
        stream: true,
      },
      presetEngine: { options: { usePresetSampling: false } },
    };
    const client = new LlmClient(fakeRuntime);

    // 模拟绘梨衣的故事本 gateResponse：底层 signal 中止时吞掉 AbortError 并合成正常收尾 [DONE] 关闭流
    globalThis.fetch = async (_url, init) => {
      const enc = new TextEncoder();
      const stream = new ReadableStream({
        start(ctrl) {
          ctrl.enqueue(enc.encode(': erii-keepalive\n\n'));
          init?.signal?.addEventListener('abort', () => {
            try {
              ctrl.enqueue(enc.encode('data: {"choices":[{"index":0,"delta":{},"finish_reason":"stop"}]}\n\n'));
              ctrl.enqueue(enc.encode('data: [DONE]\n\n'));
              ctrl.close();
            } catch (_) {}
          }, { once: true });
        },
      });
      return new Response(stream, {
        status: 200,
        headers: { 'Content-Type': 'text/event-stream; charset=utf-8' },
      });
    };

    const callPromise = client.callOpenAI([{ role: 'user', content: '你好' }], {
      stream: true,
      isMain: true,
      generationId: 'gen_test_abort_swallow',
    });

    setTimeout(() => {
      client.stopMainGeneration();
    }, 25);

    await assert.rejects(
      callPromise,
      (err) => err?.name === 'AbortError',
      '即便外层流包装器吞掉 AbortError 并返回 [DONE]，主动停止后也必须抛出 AbortError'
    );
  } finally {
    globalThis.fetch = origFetch;
  }
});

test('v2.0.7: 生成控制器与宿主流式契约门禁（零死区停止 + 槽位卡实时流式回填 + 禁止 .mes 误挂 .TH-streaming）', () => {
  const gcCode = fs.readFileSync(path.join(ROOT_DIR, 'public/app/generation-controller.js'), 'utf8');
  const shimCode = fs.readFileSync(path.join(ROOT_DIR, 'public/shim/tavern-shim.js'), 'utf8');
  const bridgeCode = fs.readFileSync(path.join(ROOT_DIR, 'public/shim/tavern/globals-bridge.js'), 'utf8');
  const mobileCss = fs.readFileSync(path.join(ROOT_DIR, 'public/styles/mobile-compat.css'), 'utf8');

  // 1) generation-controller 必须在 mountGenerationFloors 之前注册 onMainStopRequested
  const stopRegIdx = gcCode.indexOf('onMainStopRequested');
  const mountFloorIdx = gcCode.indexOf('mountGenerationFloors');
  assert.ok(stopRegIdx > 0 && mountFloorIdx > stopRegIdx, '必须在挂载楼层之前注册零死区停止监听');

  // 2) tavern-shim 必须先触发 GENERATION_STARTED 再执行 runGenerateInterceptors
  const mainGenBlock = shimCode.slice(shimCode.indexOf('async generate(config = {})'));
  const emitStartedIdx = mainGenBlock.indexOf('TAVERN_EVENTS.GENERATION_STARTED');
  const runInterceptorIdx = mainGenBlock.indexOf('runGenerateInterceptors');
  assert.ok(emitStartedIdx > 0 && runInterceptorIdx > emitStartedIdx, 'GENERATION_STARTED 必须先于 runGenerateInterceptors 触发');

  // 3) 严禁在 .mes 根节点上挂载 .TH-streaming（会导致蛊真人 g01.js / 斗罗 01_斗罗楼层.js 跳过整个流式阶段的槽位渲染）
  assert.ok(!gcCode.includes("classList.add('TH-streaming')"), '禁止在 .mes 节点挂载 .TH-streaming');
  assert.ok(gcCode.includes('dataset.dlStreaming'), '应改用 data-dl-streaming 标记流式楼层');
  assert.ok(gcCode.includes('_hasStreamedTokens = true'), '流式刷帧时应同步标记 _hasStreamedTokens 并回写 streamMsg.mes');
  assert.ok(gcCode.includes('nextExtra.bbs_omit = true'), '流式占位期应临时设置 bbs_omit 防止柏宝书误计入未完成楼层');

  // 4) globals-bridge getContext().chat 在首帧流式到达前隐藏占位层，到达后放行给楼层槽位脚本渲染；updateMessageBlock 保护占位层
  assert.ok(bridgeCode.includes('!self.chat[self.chat.length - 1]?._hasStreamedTokens'), 'getContext().chat 应在流式首包到达后暴露当前楼层供槽位脚本实时渲染');
  assert.ok(bridgeCode.includes('cur?._isPlaceholder'), 'updateMessageBlock 必须跳过流式占位楼层');

  // 5) 生成期间强制保证 #send_but（「停止」按钮）可见且可点击
  assert.ok(mobileCss.includes('body[data-generating="true"] #send_but'), 'CSS 必须兜底保证生成中 #send_but 不被隐藏或禁点');
});
