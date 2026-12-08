import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';

const __ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
function loadRealEjs() {
  const sb = vm.createContext({});
  vm.runInContext(fs.readFileSync(path.join(__ROOT, 'public/vendor/ejs.min.js'), 'utf8'), sb);
  return sb.ejs;
}

function createTestRuntime(extraOpts = {}) {
  return (async () => {
    const { TavernShimRuntime } = await import('../../public/shim/tavern-shim.js');
    const { PresetEngine } = await import('../../public/shim/preset-engine.js');
    const pe = new PresetEngine();
    pe._idbPut = async () => {};
    const wbStub = {
      setChatId() {},
      getWorldbookNames: () => ['douluo'],
      getGlobalWorldbookNames: () => [],
      getCharWorldbookNames: () => ({ primary: 'douluo', additional: [] }),
      getChatWorldbookName: () => '',
      collectActiveEntries: async () => [],
      getWorldbookListHydrated: async () => [
        { uid: 1, name: '状态规则', enabled: true, content: '境界：斗宗', strategy: { keys: ['境界'] } },
      ],
      exportWorldInfo: async () => ({ entries: {} }),
    };
    const runtime = new TavernShimRuntime({
      cardMeta: { name: '斗罗宇宙', description: '主角设定', first_mes: '第0层开场', scripts: [] },
      rawRegexes: [
        { id: 'rx_char_1', scriptName: '角色正则', findRegex: '/foo/g', replaceString: 'bar', placement: [2] },
      ],
      worldbook: wbStub,
      presetEngine: pe,
      onRenderChat: async () => {},
      ...extraOpts,
    });
    return runtime;
  })();
}

function buildStoredZipSingleFile(filename, fileBytes) {
  const nameBuf = Buffer.from(filename, 'utf8');
  const dataBuf = Buffer.from(fileBytes);
  const crc = 0;
  const localHdr = Buffer.alloc(30);
  localHdr.writeUInt32LE(0x04034b50, 0);
  localHdr.writeUInt16LE(20, 4);
  localHdr.writeUInt16LE(0, 6);
  localHdr.writeUInt16LE(0, 8); // method 0 = Store
  localHdr.writeUInt16LE(0, 10);
  localHdr.writeUInt16LE(0, 12);
  localHdr.writeUInt32LE(crc >>> 0, 14);
  localHdr.writeUInt32LE(dataBuf.length, 18);
  localHdr.writeUInt32LE(dataBuf.length, 22);
  localHdr.writeUInt16LE(nameBuf.length, 26);
  localHdr.writeUInt16LE(0, 28);
  return Buffer.concat([localHdr, nameBuf, dataBuf]);
}

test('v1.9.4 BaiBai-Book compat: /hide excludes is_system floors from PromptPipeline, /sendas inserts notice floor, and EjsTemplate evaluates variables + post-PROMPT_READY EJS', async () => {
  const runtime = await createTestRuntime();
  const { installEventGlobals, TAVERN_EVENTS } = await import(`../../public/shim/event-bus.js?v=${JSON.parse(fs.readFileSync(path.join(__ROOT, 'version.json'), 'utf8')).versionName}`);
  const { setSendRecentFloorsSetting } = await import('../../public/core/prompt-pipeline.js');

  const prevWin = globalThis.window;
  const mockWin = {
    location: { href: 'http://127.0.0.1:18923/', origin: 'http://127.0.0.1:18923' },
    fetch: async () => new Response('{}', { status: 200 }),
    ejs: loadRealEjs(),
    console,
  };
  globalThis.window = mockWin;

  try {
    installEventGlobals(mockWin);
    runtime.installGlobals(mockWin);
    setSendRecentFloorsSetting(0); // 0 = send all unhidden floors (delegated to BaiBai-Book /hide)

    runtime.chat = [
      { name: '斗罗宇宙', is_user: false, is_system: false, mes: '第0层开局原文', swipes: ['第0层开局原文'], swipe_id: 0, variables: [{}] },
      { name: '你', is_user: true, is_system: false, mes: '第1层旧行动', swipes: ['第1层旧行动'], swipe_id: 0, variables: [{}] },
      { name: '斗罗宇宙', is_user: false, is_system: false, mes: '第2层旧回复', swipes: ['第2层旧回复'], swipe_id: 0, variables: [{}] },
      { name: '你', is_user: true, is_system: false, mes: '第3层最新行动', swipes: ['第3层最新行动'], swipe_id: 0, variables: [{}] },
      { name: '斗罗宇宙', is_user: false, is_system: false, mes: '第4层最新回复', swipes: ['第4层最新回复'], swipe_id: 0, variables: [{ stat_data: { level: 55 } }] },
    ];

    const stCtx = mockWin.SillyTavern.getContext();
    const hideRes = await stCtx.executeSlashCommandsWithOptions('/hide 0-2');
    assert.deepEqual(hideRes, { pipe: '' });
    assert.equal(runtime.chat[0].is_system, true);
    assert.equal(runtime.chat[1].is_system, true);
    assert.equal(runtime.chat[2].is_system, true);
    assert.equal(runtime.chat[3].is_system, false);

    // Inject BaiBai-Book style compressed history prompt
    stCtx.setExtensionPrompt('baibai_book_memory_history', '【柏宝书压缩摘要：第0-2层】', 1, 9999, false, 0);

    // Also test post-CHAT_COMPLETION_PROMPT_READY dynamic EJS injection
    const onPromptReady = (ev) => {
      ev.chat.push({ role: 'system', content: '动态注入等级=<%= variables.stat_data?.level %>' });
    };
    mockWin.eventSource.on(TAVERN_EVENTS.CHAT_COMPLETION_PROMPT_READY, onPromptReady);

    const assembled = await runtime.assembleMessages('', { mode: 'normal', dryRun: true });
    mockWin.eventSource.off(TAVERN_EVENTS.CHAT_COMPLETION_PROMPT_READY, onPromptReady);

    const joined = assembled.map((m) => m.content).join('\n---\n');
    assert.ok(!joined.includes('第0层开局原文'), 'hidden floor #0 must be excluded from prompt');
    assert.ok(!joined.includes('第1层旧行动'), 'hidden floor #1 must be excluded from prompt');
    assert.ok(!joined.includes('第2层旧回复'), 'hidden floor #2 must be excluded from prompt');
    assert.ok(joined.includes('第3层最新行动'), 'unhidden floor #3 must remain');
    assert.ok(joined.includes('第4层最新回复'), 'unhidden floor #4 must remain');
    assert.ok(joined.includes('【柏宝书压缩摘要：第0-2层】'), 'BaiBai summary extensionPrompt must be injected');
    assert.ok(joined.includes('动态注入等级=55'), 'EJS injected in CHAT_COMPLETION_PROMPT_READY must be evaluated');

    // Verify EjsTemplate.prepareContext + evalTemplate (used by BaiBai-Book WorldInfo pre-rendering)
    if (mockWin.ejs?.render) {
      const env = await mockWin.EjsTemplate.prepareContext({ customTag: 'OK' });
      assert.equal(env.variables.stat_data.level, 55);
      const renderedWi = await mockWin.EjsTemplate.evalTemplate(
        '<% define("bonus", 5); incvar("stat_data.level", 5); %>等级:<%= getvar("stat_data.level") %>/<%= bonus %>/<%= customTag %>',
        env
      );
      assert.equal(renderedWi, '等级:60/5/OK');
      assert.equal(mockWin.EjsTemplate.defines.bonus, 5);
    }

    // Verify /sendas backlog notice floor
    const sent = await stCtx.executeSlashCommandsWithOptions('/sendas name="柏宝书" 积压提示第一行{{newline}}积压提示第二行');
    assert.equal(sent.pipe, '积压提示第一行\n积压提示第二行');
    const lastFloor = runtime.chat[runtime.chat.length - 1];
    assert.equal(lastFloor.name, '柏宝书');
    assert.equal(lastFloor.is_user, false);
    assert.equal(lastFloor.mes, '积压提示第一行\n积压提示第二行');
  } finally {
    setSendRecentFloorsSetting(3);
    if (prevWin === undefined) delete globalThis.window;
    else globalThis.window = prevWin;
  }
});

test('v1.9.4 Auto-Rewrite compat: chatMetadata.variables two-way bridge, live is_send_press, full settingsToUpdate & Blob multi-file extension loader', async () => {
  const runtime = await createTestRuntime();
  const coreScript = await import('../../public/script.js');
  const openaiMod = await import('../../public/scripts/openai.js');
  const { ExtensionEngine } = await import('../../public/shim/extension-engine.js');

  const prevWin = globalThis.window;
  const mockWin = {
    location: { href: 'http://127.0.0.1:18923/', origin: 'http://127.0.0.1:18923' },
    fetch: async () => new Response('{}', { status: 200 }),
    console,
  };
  globalThis.window = mockWin;

  try {
    runtime.installGlobals(mockWin);
    const stCtx = mockWin.SillyTavern.getContext();

    // 1. Two-way zero-copy bridge between TavernHelper chat variables and ctx.chatMetadata.variables
    mockWin.TavernHelper.replaceVariables({ stat_data: { gold: 100 }, schema: 'v1' }, { type: 'chat' });
    assert.equal(stCtx.chatMetadata.variables.stat_data.gold, 100);
    assert.deepEqual(structuredClone(stCtx.chatMetadata).variables.stat_data, { gold: 100 });

    // Mutate via ctx.chatMetadata.variables (how Auto-Rewrite mvu-compat.js commits/rollbacks MVU)
    stCtx.chatMetadata.variables.stat_data.gold = 260;
    assert.equal(mockWin.TavernHelper.getVariables({ type: 'chat' }).stat_data.gold, 260);

    // 2. Live ESM binding for is_send_press in public/script.js
    assert.equal(coreScript.is_send_press, false);
    coreScript.__syncScriptHostState({ is_send_press: true });
    assert.equal(coreScript.is_send_press, true);
    coreScript.activateSendButtons();
    assert.equal(coreScript.is_send_press, false);

    // 3. SillyTavern 1.19.1 settingsToUpdate connection flags & chatCompletionSettings own properties
    assert.equal(openaiMod.settingsToUpdate.custom_url[3], true);
    assert.equal(openaiMod.settingsToUpdate.custom_include_headers[3], true);
    assert.equal(openaiMod.settingsToUpdate.deepseek_model[3], true);
    const ccs = stCtx.chatCompletionSettings;
    assert.equal(Object.hasOwn(ccs, 'deepseek_model'), true);
    assert.equal(Object.hasOwn(ccs, 'openai_model'), true);
    assert.equal(Object.hasOwn(ccs, 'custom_include_headers'), true);
    const clonedCcs = structuredClone(ccs);
    assert.equal(clonedCcs.chat_completion_source, 'custom');

    // 4. ExtensionEngine._loadViaBlobFallback multi-file sibling ./helper.js + hooks.enable/disable
    const eng = new ExtensionEngine();
    eng._dbPut = async () => {};
    const enc = new TextEncoder();
    const rec = {
      id: 'mock-multi-ext',
      enabled: true,
      manifest: {
        display_name: 'Mock Multi Ext',
        js: 'index.js',
        hooks: { enable: 'enable', disable: 'disable' },
      },
      files: {
        'helper.js': { mime: 'application/javascript', data: enc.encode('export const MAGIC = 42;').buffer },
        'index.js': {
          mime: 'application/javascript',
          data: enc.encode([
            "import { MAGIC } from './helper.js';",
            "export function enable() { globalThis.__mockMultiState = 'enabled:' + MAGIC; }",
            "export function disable() { globalThis.__mockMultiState = 'disabled'; }",
          ].join(' ')).buffer,
        },
      },
    };
    eng.extensions.set(rec.id, rec);
    eng.swReady = false;
    await eng.loadExtension(rec.id);
    assert.equal(globalThis.__mockMultiState, 'enabled:42');
    await eng.setEnabled(rec.id, false);
    assert.equal(globalThis.__mockMultiState, 'disabled');
    delete globalThis.__mockMultiState;
  } finally {
    if (prevWin === undefined) delete globalThis.window;
    else globalThis.window = prevWin;
  }
});

test('v1.9.4 Story Oracle & st-chatu8 compat: isolated /api/chats/save IF branch, /api/files/verify, /api/secrets/*, NovelAI ZIP unpack & ComfyUI proxy', async () => {
  const runtime = await createTestRuntime();
  const extMod = await import('../../public/scripts/extensions.js');

  const fakePngBytes = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
  const fakeNaiZip = buildStoredZipSingleFile('image_0.png', fakePngBytes);

  const prevWin = globalThis.window;
  const mockWin = {
    location: { href: 'http://127.0.0.1:18923/', origin: 'http://127.0.0.1:18923' },
    fetch: async (input, _init) => {
      const u = typeof input === 'string' ? input : input.url;
      if (u === 'https://image.novelai.net/ai/generate-image') {
        return new Response(fakeNaiZip, { status: 200, headers: { 'Content-Type': 'application/zip' } });
      }
      if (u === 'http://127.0.0.1:8188/prompt') {
        return new Response(JSON.stringify({ prompt_id: 'pid_123' }), { status: 200 });
      }
      if (u === 'http://127.0.0.1:8188/history/pid_123') {
        return new Response(JSON.stringify({
          pid_123: {
            status: { status_str: 'success' },
            outputs: { '9': { images: [{ filename: 'out.png', subfolder: '', type: 'output' }] } },
          },
        }), { status: 200 });
      }
      if (u.startsWith('http://127.0.0.1:8188/view?')) {
        return new Response(fakePngBytes, { status: 200, headers: { 'Content-Type': 'image/png' } });
      }
      return new Response('Not Found', { status: 404 });
    },
    console,
  };
  globalThis.window = mockWin;

  try {
    runtime.installGlobals(mockWin);
    runtime.loadChat('save_main');
    runtime.chat = [
      { name: '斗罗宇宙', is_user: false, mes: '主线第0层', swipes: ['主线第0层'], swipe_id: 0, variables: [{}] },
    ];
    runtime.chatMetadata.mainMarker = 'KEEP_ME';
    runtime.replaceVariables({ route: 'MAIN' }, { type: 'chat' });

    // 1. Story Oracle IF parallel timeline save -> must NOT pollute save_main!
    const ifSaveRes = await mockWin.fetch('/api/chats/save', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        ch_name: '斗罗宇宙',
        file_name: 'so_if_branch_1',
        avatar_url: '斗罗宇宙.png',
        chat: [
          { user_name: '你', character_name: '斗罗宇宙', chat_metadata: { ifMarker: 'IF_BRANCH', variables: { route: 'IF_LINE' } } },
          { name: '斗罗宇宙', is_user: false, mes: '主线第0层', swipes: ['主线第0层'], swipe_id: 0, variables: [{}] },
          { name: '旁白', is_user: false, mes: '平行线分叉剧情', swipes: ['平行线分叉剧情'], swipe_id: 0, variables: [{ stat_data: { timeline: 'IF' } }] },
        ],
      }),
    });
    assert.equal(ifSaveRes.status, 200);
    assert.equal(runtime.chat.length, 1, 'active main chat length must remain untouched');
    assert.equal(runtime.chatMetadata.mainMarker, 'KEEP_ME', 'active main chatMetadata must remain untouched');
    assert.equal(runtime.chatMetadata.ifMarker, undefined, 'IF metadata must not leak into main chat');
    assert.equal(runtime.chatVariables.route, 'MAIN');

    // Read IF branch via /api/chats/get & switch to it via openCharacterChat
    const getIfRes = await mockWin.fetch('/api/chats/get', {
      method: 'POST',
      body: JSON.stringify({ file_name: 'so_if_branch_1' }),
    });
    const getIfJson = await getIfRes.json();
    assert.equal(getIfJson.length, 3); // header + 2 messages
    await mockWin.SillyTavern.getContext().openCharacterChat('so_if_branch_1.jsonl');
    assert.equal(runtime.chatId, 'so_if_branch_1');
    assert.equal(runtime.chat.length, 2);
    assert.equal(runtime.chatVariables.route, 'IF_LINE');
    assert.equal(runtime.chatMetadata.variables.route, 'IF_LINE');

    // 2. /api/files/upload + /api/files/verify + findExtension
    await mockWin.fetch('/api/files/upload', {
      method: 'POST',
      body: JSON.stringify({ name: 'so-skin-1.json', data: Buffer.from('{"theme":"dark"}').toString('base64') }),
    });
    const verRes = await mockWin.fetch('/api/files/verify', {
      method: 'POST',
      body: JSON.stringify({ urls: ['/user/files/so-skin-1.json', '/user/files/so-missing.json'] }),
    });
    const verJson = await verRes.json();
    assert.equal(verJson['/user/files/so-skin-1.json'], true);
    assert.equal(verJson['/user/files/so-missing.json'], false);
    assert.equal(extMod.findExtension('LittleWhiteBox'), null);

    // 3. st-chatu8 /api/secrets/* + /api/novelai/generate-image + /api/sd/comfy/generate
    const wrSec = await mockWin.fetch('/api/secrets/write', {
      method: 'POST',
      body: JSON.stringify({ key: 'api_key_novel', value: 'pst-secret-nai-token-999', label: 'NAI' }),
    });
    const { id: secId } = await wrSec.json();
    assert.ok(secId);
    const rdSec = await (await mockWin.fetch('/api/secrets/read', { method: 'POST', body: '{}' })).json();
    assert.ok(rdSec.api_key_novel[0].value.endsWith('999'));
    assert.ok(rdSec.api_key_novel[0].value.startsWith('***'));

    const naiRes = await mockWin.fetch('/api/novelai/generate-image', {
      method: 'POST',
      body: JSON.stringify({ prompt: '1girl', model: 'nai-diffusion-4-5-full', width: 832, height: 1216 }),
    });
    assert.equal(naiRes.status, 200);
    const naiB64 = await naiRes.text();
    assert.equal(naiB64, fakePngBytes.toString('base64'));

    const comfyRes = await mockWin.fetch('/api/sd/comfy/generate', {
      method: 'POST',
      body: JSON.stringify({ url: 'http://127.0.0.1:8188', prompt: { '3': { class_type: 'KSampler' } } }),
    });
    assert.equal(comfyRes.status, 200);
    const comfyJson = await comfyRes.json();
    assert.equal(comfyJson.format, 'png');
    assert.equal(comfyJson.data, fakePngBytes.toString('base64'));
  } finally {
    if (prevWin === undefined) delete globalThis.window;
    else globalThis.window = prevWin;
  }
});

test('v1.9.4 JSR 4.12 getChatMessages range/filter, scoped getTavernRegexes, insertVariables & deleteChatMessages', async () => {
  const runtime = await createTestRuntime();
  const prevWin = globalThis.window;
  const mockWin = {
    location: { href: 'http://127.0.0.1:18923/', origin: 'http://127.0.0.1:18923' },
    fetch: async () => new Response('{}', { status: 200 }),
    console,
  };
  globalThis.window = mockWin;

  try {
    runtime.installGlobals(mockWin);
    runtime.chat = Array.from({ length: 10 }, (_, idx) => ({
      name: idx % 2 === 1 ? '你' : '斗罗宇宙',
      is_user: idx % 2 === 1,
      is_system: idx === 2,
      mes: `消息#${idx}`,
      swipes: [`消息#${idx}`],
      swipe_id: 0,
      variables: [{ idx }],
      extra: {},
    }));

    // Range slicing with negative indices & macros
    const lastThree = runtime.getChatMessages('-3--1');
    assert.deepEqual(lastThree.map((m) => m.message_id), [7, 8, 9]);

    const macroLast = runtime.getChatMessages('{{lastMessageId}}');
    assert.deepEqual(macroLast.map((m) => m.message_id), [9]);

    const filtered = runtime.getChatMessages('0-5', { role: 'assistant', hide_state: 'unhidden' });
    assert.deepEqual(filtered.map((m) => m.message_id), [0, 4]); // 2 is hidden, 1/3/5 are user

    // Scoped regex management
    await mockWin.TavernHelper.updateTavernRegexesWith(
      (list) => [...list, { id: 'rx_glob_1', script_name: '全局正则', find_regex: '/abc/g', replace_string: 'xyz', enabled: true }],
      { scope: 'global' }
    );
    assert.equal(mockWin.TavernHelper.getTavernRegexes({ scope: 'global' }).length, 1);
    assert.equal(mockWin.TavernHelper.getTavernRegexes({ scope: 'character' }).length, 1);
    assert.equal(mockWin.TavernHelper.getTavernRegexes({ scope: 'all' }).length, 2);

    // Non-overwriting insertVariables
    runtime.replaceVariables({ a: 1, nested: { keep: 'yes' } }, { type: 'chat' });
    runtime.insertVariables({ a: 999, b: 2, nested: { keep: 'no', added: true } }, { type: 'chat' });
    const afterIns = runtime.getVariables({ type: 'chat' });
    assert.equal(afterIns.a, 1);
    assert.equal(afterIns.b, 2);
    assert.equal(afterIns.nested.keep, 'yes');
    assert.equal(afterIns.nested.added, true);

    // deleteChatMessages / deleteLastMessage
    await mockWin.SillyTavern.getContext().deleteLastMessage();
    assert.equal(runtime.chat.length, 9);
  } finally {
    if (prevWin === undefined) delete globalThis.window;
    else globalThis.window = prevWin;
  }
});
