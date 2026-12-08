import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import {
  TavernShimRuntime,
  GLOBAL_REGEX_STORE_KEY,
  GLOBAL_SCRIPTS_STORE_KEY,
  GLOBAL_SCRIPT_VARS_KEY,
} from '../../public/shim/tavern-shim.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT_DIR = path.resolve(__dirname, '../..');

function createSharedMockKvStore(initial = {}) {
  const map = new Map(Object.entries(initial));
  return {
    db: {},
    cache: map,
    getSync(key, fallback = undefined) {
      return map.has(key) ? JSON.parse(JSON.stringify(map.get(key))) : fallback;
    },
    set(key, val) {
      map.set(key, JSON.parse(JSON.stringify(val)));
    },
    remove(key) {
      map.delete(key);
    },
    registerFlushHook() {
      return () => {};
    },
  };
}

function createMockWorldbook(name = '测试世界书') {
  return {
    getWorldbookNames: () => [name],
    getGlobalWorldbookNames: () => [],
    getCharWorldbookNames: () => ({ primary: name, additional: [] }),
    rebindGlobalWorldbooks: () => {},
  };
}

function createMockPresetEngine(presetRegexes = []) {
  return {
    options: { enablePresetRegex: true, enablePresetScripts: false },
    inUsePreset: {
      name: '测试预设',
      prompts: [],
      extensions: { regex_scripts: presetRegexes },
      settings: {},
    },
    getLoadedPresetName: () => '测试预设',
    getActiveRegexScripts: () => presetRegexes,
    getActiveHelperScripts: () => [],
  };
}

test('v1.9.9.5: 脚本弹窗与正则弹窗均具备三栏对称结构（全局 / 预设 / 角色卡·工坊）与一键跨层迁移按钮', () => {
  const html = fs.readFileSync(path.join(ROOT_DIR, 'public/index.html'), 'utf8');
  const css = fs.readFileSync(path.join(ROOT_DIR, 'public/styles/mobile-compat.css'), 'utf8');

  // 脚本管理三栏：全局脚本 / 预设脚本 / 角色卡/工坊（消除原「扩展/工坊」与「角色卡内置」内容重叠）
  assert.ok(html.includes('id="sc-tab-global"') && html.includes('全局脚本'));
  assert.ok(html.includes('id="sc-tab-preset"') && html.includes('预设脚本'));
  assert.ok(html.includes('id="sc-tab-card"') && html.includes('角色卡/工坊'));
  assert.ok(!html.includes('>扩展 / 工坊<'), '不应再保留旧重叠按钮名「扩展 / 工坊」');
  assert.ok(html.includes('id="btn-sc-move-scope"'), '脚本编辑器应提供跨层迁移按钮');

  // 正则管理三栏：全局正则 / 预设正则 / 角色卡/工坊
  assert.ok(html.includes('id="rx-tab-global"') && html.includes('全局正则'));
  assert.ok(html.includes('id="rx-tab-preset"') && html.includes('预设正则'));
  assert.ok(html.includes('id="rx-tab-card"') && html.includes('角色卡/工坊'));
  assert.ok(html.includes('id="btn-rx-move-scope"'), '正则编辑器应提供跨层迁移按钮');
  assert.ok(css.includes('#regex-modal .dl-pr-tabs'), '移动端三等分紧凑标签栏样式应同步覆盖 #regex-modal');
});

test('v1.9.9.5: 全局正则跨角色卡切换持久不丢、兼容旧版自动迁移，且严格按「全局 → 预设 → 角色卡」顺序执行', async () => {
  const sharedKv = createSharedMockKvStore({
    // 模拟旧版混存在默认卡 dl_app_tavern_regexes_v2 中的 global 正则
    dl_app_tavern_regexes_v2: [
      {
        id: 'legacy_glob_1',
        script_name: '旧版遗留全局正则',
        scope: 'global',
        enabled: true,
        find_regex: '/\\[LEGACY\\]/g',
        replace_string: '[MIGRATED]',
        source: { ai_output: true },
        destination: { display: true, prompt: false },
      },
    ],
  });

  const presetEngine = createMockPresetEngine([
    {
      id: 'preset_rx_1',
      scriptName: '预设层替换',
      findRegex: '/STEP_1/g',
      replaceString: 'STEP_2',
      placement: [2],
      disabled: false,
      markdownOnly: true,
      promptOnly: false,
    },
  ]);

  // 1. 在默认斗罗卡下启动：验证旧版 global 正则已自动迁移至跨卡全局表，并新增一条全局顺序测试正则
  const douluoRuntime = new TavernShimRuntime({
    cardId: 'zhetian_default',
    cardMeta: { cardId: 'zhetian_default', name: '斗罗宇宙', scripts: [] },
    rawRegexes: [
      {
        id: 'douluo_rx_1',
        scriptName: '斗罗专属替换',
        findRegex: '/\\[DL\\]/g',
        replaceString: '【斗罗】',
        placement: [2],
        disabled: false,
        markdownOnly: true,
        promptOnly: false,
      },
    ],
    worldbook: createMockWorldbook('斗罗世界书'),
    presetEngine,
    kvStoreRef: sharedKv,
  });

  assert.equal(douluoRuntime.getGlobalTavernRegexList().length, 1);
  assert.equal(douluoRuntime.getGlobalTavernRegexList()[0].id, 'legacy_glob_1');
  assert.equal(
    douluoRuntime.getTavernRegexList().some((r) => r.id === 'legacy_glob_1'),
    false,
    '迁移后单卡正则表不应残留 scope=global 条目'
  );

  const prevWin = globalThis.window;
  const mockWin = {
    location: { href: 'http://127.0.0.1:18923/', origin: 'http://127.0.0.1:18923' },
    fetch: async () => new Response('{}', { status: 200 }),
    console,
  };
  globalThis.window = mockWin;

  try {
    douluoRuntime.installGlobals(mockWin);
    await mockWin.TavernHelper.updateTavernRegexesWith(
      (list) => [
        ...list,
        {
          id: 'glob_order_0',
          script_name: '全局先跑',
          find_regex: '/STEP_0/g',
          replace_string: 'STEP_1',
          enabled: true,
          source: { ai_output: true },
          destination: { display: true, prompt: false },
        },
      ],
      { type: 'global' }
    );

    assert.equal(Array.isArray(sharedKv.getSync(GLOBAL_REGEX_STORE_KEY)), true);
    assert.equal(sharedKv.getSync(GLOBAL_REGEX_STORE_KEY).length, 2);

    // 2. 切换至「龙族」角色卡：斗罗专属正则不应串卡，但两条全局正则完整保留并按 全局→预设→角色卡 顺序链式执行
    const longzuRuntime = new TavernShimRuntime({
      cardId: 'builtin_longzu',
      cardMeta: { cardId: 'builtin_longzu', name: '龙族', scripts: [] },
      rawRegexes: [
        {
          id: 'longzu_rx_1',
          scriptName: '龙族收尾替换',
          findRegex: '/STEP_2/g',
          replaceString: 'STEP_3_FINAL',
          placement: [2],
          disabled: false,
          markdownOnly: true,
          promptOnly: false,
        },
      ],
      worldbook: createMockWorldbook('龙族世界书'),
      presetEngine,
      kvStoreRef: sharedKv,
    });
    longzuRuntime.installGlobals(mockWin);

    assert.equal(mockWin.TavernHelper.getTavernRegexes({ type: 'global' }).length, 2);
    assert.equal(mockWin.TavernHelper.getTavernRegexes({ type: 'character' }).length, 1);
    assert.equal(mockWin.TavernHelper.getTavernRegexes({ type: 'character' })[0].id, 'longzu_rx_1');

    // STEP_0 -(全局)-> STEP_1 -(预设)-> STEP_2 -(角色卡)-> STEP_3_FINAL，且 [LEGACY] 变为 [MIGRATED]，[DL] 不被斗罗正则替换
    const rendered = longzuRuntime.formatAsTavernRegexedString(
      '流水线: STEP_0 | 迁移: [LEGACY] | 隔离: [DL]',
      'ai_output',
      'display',
      0
    );
    assert.equal(rendered, '流水线: STEP_3_FINAL | 迁移: [MIGRATED] | 隔离: [DL]');
  } finally {
    if (prevWin === undefined) delete globalThis.window;
    else globalThis.window = prevWin;
  }
});

test('v1.9.9.5: 全局脚本、快捷栏按钮与脚本级变量跨角色卡保留并自动执行，且与角色卡/工坊脚本严格隔离', async () => {
  const sharedKv = createSharedMockKvStore();
  const presetEngine = createMockPresetEngine([]);
  const prevWin = globalThis.window;
  const mockWin = {
    location: { href: 'http://127.0.0.1:18923/', origin: 'http://127.0.0.1:18923' },
    fetch: async () => new Response('{}', { status: 200 }),
    __globalRunCounter: 0,
    __lastSeenThemePref: null,
    console,
  };
  globalThis.window = mockWin;

  try {
    // 1. 在角色卡 A（斗罗）中添加一个全局通用脚本 + 一个角色卡工坊脚本
    const cardARuntime = new TavernShimRuntime({
      cardId: 'zhetian_default',
      cardMeta: {
        cardId: 'zhetian_default',
        name: '斗罗宇宙',
        scripts: [{ id: 'script_0', index: 0, name: '斗罗内置状态栏', enabled: true, file: 'scripts/s00.js' }],
      },
      rawRegexes: [],
      worldbook: createMockWorldbook('斗罗世界书'),
      presetEngine,
      kvStoreRef: sharedKv,
    });
    cardARuntime.installGlobals(mockWin);

    await cardARuntime.saveAndReloadGlobalScriptTrees([
      {
        type: 'script',
        id: 'glob_sc_hud',
        name: '通用全局辅助脚本',
        enabled: true,
        info: '跨卡通用',
        content: `
          window.__globalRunCounter = (window.__globalRunCounter || 0) + 1;
          const prev = window.TavernHelper.getVariables({ type: 'script' });
          if (!prev.theme) {
            window.TavernHelper.replaceVariables({ theme: 'aurora', runs: 1 }, { type: 'script' });
          } else {
            window.TavernHelper.replaceVariables({ ...prev, runs: (prev.runs || 0) + 1 }, { type: 'script' });
          }
          window.__lastSeenThemePref = window.TavernHelper.getVariables({ type: 'script' });
        `,
        button: {
          enabled: true,
          buttons: [{ name: '全局工具箱', visible: true }],
        },
        data: {},
      },
    ]);

    await mockWin.TavernHelper.updateScriptTreesWith(
      (trees) => [
        ...trees,
        {
          type: 'script',
          id: 'ws_douluo_only',
          name: '斗罗工坊扩展包',
          enabled: true,
          content: 'window.__douluoWsRan = (window.__douluoWsRan || 0) + 1;',
          button: { enabled: true, buttons: [{ name: '斗罗工坊按钮', visible: true }] },
        },
      ],
      { type: 'character' }
    );

    assert.equal(mockWin.__globalRunCounter, 1);
    assert.deepEqual(mockWin.__lastSeenThemePref, { theme: 'aurora', runs: 1 });
    assert.equal(mockWin.__douluoWsRan, 1);
    assert.equal(Array.isArray(sharedKv.getSync(GLOBAL_SCRIPTS_STORE_KEY)), true);
    assert.ok(sharedKv.getSync(GLOBAL_SCRIPT_VARS_KEY)?.glob_sc_hud);

    // 2. 切换到角色卡 B（Re:0）：验证全局脚本、快捷按钮与脚本变量全部跨卡生效，而斗罗工坊脚本不会污染 Re:0
    const cardBRuntime = new TavernShimRuntime({
      cardId: 'builtin_re0',
      cardMeta: {
        cardId: 'builtin_re0',
        name: 'Re:0 从零开始',
        scripts: [{ id: 're0_s0', index: 0, name: 'Re0内置脚本', enabled: true, file: 'data/re0/scripts/r00.js' }],
      },
      rawRegexes: [],
      worldbook: createMockWorldbook('Re0世界书'),
      presetEngine,
      kvStoreRef: sharedKv,
    });
    cardBRuntime.installGlobals(mockWin);

    await cardBRuntime.loadGlobalScripts();
    await cardBRuntime.loadWorkshopScripts();

    assert.equal(mockWin.__globalRunCounter, 2, '切换角色卡后全局脚本应自动执行');
    assert.deepEqual(mockWin.__lastSeenThemePref, { theme: 'aurora', runs: 2 }, '全局脚本的 script 级变量应跨角色卡持久化');
    assert.equal(mockWin.__douluoWsRan, 1, '斗罗工坊脚本不应在 Re:0 卡上串卡执行');
    assert.deepEqual(
      cardBRuntime.scriptButtonsMap.get('通用全局辅助脚本'),
      [{ name: '全局工具箱', visible: true }],
      '全局脚本快捷按钮应在切换角色卡后自动挂载至快捷栏'
    );
    assert.equal(
      mockWin.TavernHelper.getScriptTrees({ type: 'global' }).length,
      1
    );
    assert.equal(
      mockWin.TavernHelper.getScriptTrees({ type: 'character' }).some((s) => s.id === 'ws_douluo_only'),
      false,
      'Re:0 角色卡/工坊列表不应混入斗罗工坊脚本'
    );
  } finally {
    if (prevWin === undefined) delete globalThis.window;
    else globalThis.window = prevWin;
  }
});
