import test from 'node:test';
import assert from 'node:assert/strict';

import { PersistentKvStore } from '../../public/core/storage-idb.js';
import {
  ColdVariablesStore,
  archiveColdMvuFloorsAsync,
  saveChatChunkedAsync,
  loadChatChunkedAsync,
  rescueOrphanedChunkSavesAsync,
  downgradeChunkedSavesForLegacyAsync,
} from '../../public/core/chat-cold-store.js';
import { ExtensionEngine } from '../../public/shim/extension-engine.js';
import { installLocalApiFetchInterceptor } from '../../public/core/local-api-proxy.js';
import { PresetEngine, normalizeSillyTavernPreset } from '../../public/shim/preset-engine.js';
import { TavernShimRuntime } from '../../public/shim/tavern-shim.js';
import { LazyWorldbookEngine } from '../../public/shim/worldbook-engine.js';
import { getPresetManager } from '../../public/scripts/preset-manager.js';

function createFakeIndexedDB() {
  const dbs = new Map();
  return {
    open(name) {
      const req = { result: null, error: null, onupgradeneeded: null, onsuccess: null, onerror: null };
      queueMicrotask(() => {
        let dbEntry = dbs.get(name);
        const isNew = !dbEntry;
        if (!dbEntry) {
          dbEntry = { stores: new Map() };
          dbs.set(name, dbEntry);
        }
        const db = {
          objectStoreNames: {
            contains: (s) => dbEntry.stores.has(s),
          },
          createObjectStore(s, opts = {}) {
            if (!dbEntry.stores.has(s)) {
              dbEntry.stores.set(s, { data: new Map(), keyPath: opts?.keyPath || null });
            }
            return {};
          },
          close() {},
          transaction(sName) {
            const st = dbEntry.stores.get(sName) || { data: new Map(), keyPath: null };
            const tx = { oncomplete: null, onerror: null, onabort: null, error: null };
            let pendingOps = 0;
            let settled = false;
            const maybeComplete = () => {
              if (!settled && pendingOps === 0) {
                settled = true;
                queueMicrotask(() => tx.oncomplete?.());
              }
            };
            queueMicrotask(maybeComplete);
            return Object.assign(tx, {
              objectStore() {
                return {
                  put(val, key) {
                    const k = st.keyPath ? (Array.isArray(st.keyPath) ? st.keyPath.map((p) => val[p]).join('::') : val[st.keyPath]) : key;
                    st.data.set(String(k), structuredClone(val));
                    const r = { onsuccess: null };
                    pendingOps += 1;
                    queueMicrotask(() => {
                      r.onsuccess?.({ target: r });
                      pendingOps -= 1;
                      maybeComplete();
                    });
                    return r;
                  },
                  get(key) {
                    const r = { result: undefined, onsuccess: null, onerror: null };
                    pendingOps += 1;
                    queueMicrotask(() => {
                      const k = Array.isArray(key) ? key.join('::') : String(key);
                      const v = st.data.get(k);
                      r.result = v !== undefined ? structuredClone(v) : undefined;
                      r.onsuccess?.({ target: r });
                      pendingOps -= 1;
                      maybeComplete();
                    });
                    return r;
                  },
                  getAll() {
                    const r = { result: [], onsuccess: null, onerror: null };
                    pendingOps += 1;
                    queueMicrotask(() => {
                      r.result = Array.from(st.data.values()).map((v) => structuredClone(v));
                      r.onsuccess?.({ target: r });
                      pendingOps -= 1;
                      maybeComplete();
                    });
                    return r;
                  },
                  delete(key) {
                    const k = Array.isArray(key) ? key.join('::') : String(key);
                    st.data.delete(k);
                    const r = { onsuccess: null };
                    pendingOps += 1;
                    queueMicrotask(() => {
                      r.onsuccess?.({ target: r });
                      pendingOps -= 1;
                      maybeComplete();
                    });
                    return r;
                  },
                  openCursor(range) {
                    let entries = Array.from(st.data.entries()).sort((a, b) => a[0].localeCompare(b[0]));
                    if (range && typeof range._filter === 'function') {
                      entries = entries.filter(([k, v]) => range._filter(k, v));
                    }
                    let idx = 0;
                    const r = { result: null, onsuccess: null, onerror: null };
                    pendingOps += 1;
                    const step = () => {
                      if (idx < entries.length) {
                        const [k, v] = entries[idx++];
                        r.result = {
                          key: k,
                          value: structuredClone(v),
                          delete: () => st.data.delete(k),
                          continue: () => queueMicrotask(step),
                        };
                        r.onsuccess?.({ target: r });
                      } else {
                        r.result = null;
                        r.onsuccess?.({ target: r });
                        pendingOps -= 1;
                        maybeComplete();
                      }
                    };
                    queueMicrotask(step);
                    return r;
                  },
                };
              },
            });
          },
        };
        req.result = db;
        if (isNew) req.onupgradeneeded?.({ target: req });
        req.onsuccess?.({ target: req });
      });
      return req;
    },
  };
}

test('v1.9.7 抢救引擎：点击「恢复内置版本」导致主键被 1.9 覆盖为 1 层开局后，升级自动原地无损恢复全部分片', async () => {
  const idb = createFakeIndexedDB();
  const store1 = new PersistentKvStore({ indexedDBRef: idb });
  await store1.init();

  const fullKey = 'dl_app_chat:save_default';
  const floors = Array.from({ length: 120 }, (_, i) => ({
    name: i % 2 === 0 ? '斗罗宇宙' : '你',
    is_user: i % 2 === 1,
    mes: `第 ${i} 层重要剧情正文`,
    swipes: [`第 ${i} 层重要剧情正文`],
    swipe_id: 0,
    variables: [{ stat_data: { 魂力等级: 30 + i } }],
    extra: {},
  }));

  await saveChatChunkedAsync(store1, fullKey, {
    chat: floors,
    chatVariables: { stat_data: { 魂力等级: 149 }, 斗罗成就: { 解锁: { 初入魂师界: true } } },
    chatMetadata: { note: '史莱克线' },
    name: '唐三百年档',
    updatedAt: 1700000000000,
  });
  await store1.flush();

  // 模拟 v1.9 内置版不识别 _chunkedV2，当成空档用 1 层默认开局覆盖了 dl_app_chat:save_default（而 dl_chat_chunk:* 幸存）
  await store1._putDb(fullKey, {
    chat: [{ name: '斗罗宇宙', is_user: false, mes: '<开局创建角色>', swipes: ['<开局创建角色>'], swipe_id: 0, variables: [{}] }],
    chatVariables: {},
    chatMetadata: {},
    name: '',
    updatedAt: 1700000050000,
  });

  // 模拟升级至 v1.9.7 冷启动扫描 + 自动抢救
  const store2 = new PersistentKvStore({ indexedDBRef: idb });
  await store2.init();
  assert.equal(store2.getChunkInventory().get(fullKey)?.count, 3);

  const rescue = await rescueOrphanedChunkSavesAsync(store2, null);
  assert.equal(rescue.rescuedCount, 1);
  assert.equal(rescue.inPlaceRestored.length, 1);
  assert.equal(rescue.inPlaceRestored[0].floors, 120);

  const loaded = await loadChatChunkedAsync(store2, fullKey);
  assert.equal(loaded.chat.length, 120);
  assert.equal(loaded.chat[119].mes, '第 119 层重要剧情正文');
  assert.equal(loaded.chatVariables?.stat_data?.魂力等级, 149);
});

test('v1.9.7 抢救引擎：若回退后用户在旧版继续聊了多层，或升回 1.9.6 覆盖了 chunk 0000 但残留高楼层分片，均无损另存为抢救档', async () => {
  const idb = createFakeIndexedDB();
  const store1 = new PersistentKvStore({ indexedDBRef: idb });
  await store1.init();

  const fullKey = 'dl_app_chat:save_default';
  const oldFloors = Array.from({ length: 85 }, (_, i) => ({
    name: '斗罗宇宙',
    is_user: false,
    mes: `旧档第 ${i} 层`,
    swipes: [`旧档第 ${i} 层`],
    swipe_id: 0,
    variables: [{ stat_data: { gold: 888 } }],
  }));
  await saveChatChunkedAsync(store1, fullKey, { chat: oldFloors, name: '旧主力档' });
  await store1.flush();

  // 模拟回退后玩家新聊了 4 层
  const newLegacyFloors = Array.from({ length: 4 }, (_, i) => ({
    name: '你',
    is_user: true,
    mes: `回退后新开局第 ${i} 层`,
  }));
  await store1._putDb(fullKey, { chat: newLegacyFloors, chatVariables: { fresh: 1 }, name: '新开局档' });

  const store2 = new PersistentKvStore({ indexedDBRef: idb });
  await store2.init();
  const rescue = await rescueOrphanedChunkSavesAsync(store2, null);
  assert.equal(rescue.rescuedCount, 1);
  assert.equal(rescue.backupCreated.length, 1);

  const mainLoaded = await loadChatChunkedAsync(store2, fullKey);
  assert.equal(mainLoaded.chat.length, 4);
  assert.equal(mainLoaded.chat[3].mes, '回退后新开局第 3 层');

  const backupKey = rescue.backupCreated[0].key;
  const backupLoaded = await loadChatChunkedAsync(store2, backupKey);
  assert.equal(backupLoaded.chat.length, 85);
  assert.match(backupLoaded.name, /回退抢救恢复/);

  // 场景 C：模拟回退后又升回 1.9.6 覆盖了 chunk 0000（chunkCount=1），但残留 chunk 0001
  const keyC = 'dl_app_chat:save_branch';
  await saveChatChunkedAsync(store2, keyC, {
    chat: Array.from({ length: 90 }, (_, i) => ({ name: 'A', is_user: false, mes: `历史层 ${i}` })),
    name: '分支档',
  });
  await saveChatChunkedAsync(store2, keyC, {
    chat: [{ name: 'A', is_user: false, mes: '误重置后仅 1 层' }],
    name: '分支档',
  }, null); // prevChunkState=null 模拟 1.9 回退后再升 1.9.6 导致尾部 0001 孤儿残留
  await store2.flush();

  const store3 = new PersistentKvStore({ indexedDBRef: idb });
  await store3.init();
  const rescueC = await rescueOrphanedChunkSavesAsync(store3, null);
  assert.equal(rescueC.rescuedCount, 1);
  assert.equal(rescueC.backupCreated.length, 1);
  const rescuedBranch = await loadChatChunkedAsync(store3, rescueC.backupCreated[0].key);
  assert.equal(rescuedBranch.chat.length, 41); // 1 (当前0000) + 40 (幸存0001的第50..89层)
  assert.equal(rescuedBranch.chat[40].mes, '历史层 89');
});

test('v1.9.7 安全回退降级：downgradeChunkedSavesForLegacyAsync 将分片与冷变量完整水合回写为 1.9 单键格式', async () => {
  const idb = createFakeIndexedDB();
  const store = new PersistentKvStore({ indexedDBRef: idb });
  const coldStore = new ColdVariablesStore({ indexedDBRef: idb });
  await store.init();

  const fullKey = 'dl_app_chat:save_default';
  const floors = Array.from({ length: 95 }, (_, i) => ({
    name: '斗罗宇宙',
    is_user: false,
    mes: `Floor #${i}`,
    swipes: [`Floor #${i}`],
    swipe_id: 0,
    variables: [{ stat_data: { floorIdx: i } }],
  }));
  await archiveColdMvuFloorsAsync(fullKey, floors, coldStore);
  assert.equal(floors[1]._varsCold, true);

  await saveChatChunkedAsync(store, fullKey, {
    chat: floors,
    chatVariables: { stat_data: { floorIdx: 74 } },
    name: '准备回退档',
  });
  await store.flush();

  const down = await downgradeChunkedSavesForLegacyAsync(store, { coldStore });
  assert.equal(down.convertedCount, 1);
  assert.equal(down.maxFloors, 95);
  assert.equal(store.getChunkInventory().size, 0, '回退降级后应清理分片键避免孤儿残留');

  const rawForV19 = await store.getRawAsync(fullKey, null);
  assert.equal(Boolean(rawForV19._chunkedV2), false);
  assert.equal(Array.isArray(rawForV19.chat), true);
  assert.equal(rawForV19.chat.length, 95);
  assert.equal(rawForV19.chat[1].variables[0].stat_data.floorIdx, 1, '冷归档变量必须完整水合回第 1 层');
});

test('v1.9.7 拓展沙箱：SW 假死报 404 时自动无缝回退离线沙箱（兼容 Vite import.meta.url、内联 CSS 与内存 fetch 模板）', async () => {
  const prevWin = globalThis.window;
  const prevDoc = globalThis.document;
  const prevNav = globalThis.navigator;
  const prevFetch = globalThis.fetch;

  const appendedHead = [];
  const fakeDoc = {
    head: {
      appendChild(el) { appendedHead.push(el); return el; },
    },
    getElementById(id) {
      return appendedHead.find((x) => x.id === id) || null;
    },
    createElement(tag) {
      return {
        tagName: tag.toUpperCase(),
        id: '',
        textContent: '',
        attrs: {},
        setAttribute(k, v) { this.attrs[k] = v; },
        remove() {
          const idx = appendedHead.indexOf(this);
          if (idx >= 0) appendedHead.splice(idx, 1);
        },
      };
    },
  };

  let activatedCount = 0;
  const fakeWin = {
    location: { href: 'http://127.0.0.1:18923/', origin: 'http://127.0.0.1:18923' },
    __onTestExtActivated: (metaUrl, cssAssetUrl) => {
      activatedCount += 1;
      fakeWin.__lastMetaUrl = metaUrl;
      fakeWin.__lastCssAssetUrl = cssAssetUrl;
    },
  };

  Object.defineProperty(globalThis, 'window', { configurable: true, writable: true, value: fakeWin });
  Object.defineProperty(globalThis, 'document', { configurable: true, writable: true, value: fakeDoc });

  const eng = new ExtensionEngine();
  eng._dbPut = async () => {};
  eng._dbGetAll = async () => [];
  const enc = new TextEncoder();
  eng.extensions.set('ST-BaiBai-Book', {
    id: 'ST-BaiBai-Book',
    enabled: true,
    installedAt: 1796189703869,
    manifest: {
      display_name: '百百书',
      version: '1.3.5',
      js: 'dist/index.js?ver=1.3.5',
      css: 'style.css',
      hooks: { activate: 'onActivate' },
    },
    files: {
      'style.css': { mime: 'text/css', data: enc.encode('.baibai-panel { color: gold; }') },
      'dist/index.css': { mime: 'text/css', data: enc.encode('.shadow-box { display: flex; }') },
      'settings.html': { mime: 'text/html', data: enc.encode('<div class="baibai-tpl">OK</div>') },
      'dist/helper.js': { mime: 'application/javascript', data: enc.encode('export const helperTag = "v197";') },
      'dist/index.js': {
        mime: 'application/javascript',
        data: enc.encode([
          'import{helperTag}from"./helper.js";',
          'const cssAsset = new URL("./index.css", import.meta.url).href;',
          'const selfMeta = import.meta.url;',
          'export function onActivate() { globalThis.window.__onTestExtActivated(selfMeta + ":" + helperTag, cssAsset); }',
        ].join('\n')),
      },
    },
  });

  try {
    // 真实模拟 Android WebView clearCache(true) 后：navigator.serviceWorker.controller 仍非空且 swReady=true，
    // 但动态 import('/scripts/extensions/...') 因绕过 SW 报错失败 -> 自动捕获并回退 _loadViaBlobFallback！
    eng.swReady = true;
    const origFallback = eng._loadViaBlobFallback.bind(eng);
    let fallbackCalled = 0;
    eng._loadViaBlobFallback = async (...args) => {
      fallbackCalled += 1;
      // 在回退执行期间临时清空 navigator 以让 Node V8 原生执行 data:text/javascript 模块树
      const savedNav = globalThis.navigator;
      Object.defineProperty(globalThis, 'navigator', { configurable: true, writable: true, value: undefined });
      try {
        return await origFallback(...args);
      } finally {
        Object.defineProperty(globalThis, 'navigator', { configurable: true, writable: true, value: savedNav });
      }
    };
    Object.defineProperty(globalThis, 'navigator', {
      configurable: true,
      writable: true,
      value: {
        serviceWorker: {
          controller: { postMessage() {} },
          register: async () => ({}),
          addEventListener() {},
        },
      },
    });

    const ok = await eng.loadExtension('ST-BaiBai-Book');
    assert.equal(ok, true);
    assert.equal(fallbackCalled, 1, 'SW import 报 404 时必须自动触发 _loadViaBlobFallback 兜底');
    assert.equal(eng._swBypassed, true);
    assert.equal(activatedCount, 1);
    assert.match(fakeWin.__lastMetaUrl, /^http:\/\/127\.0\.0\.1:18923\/scripts\/extensions\/third-party\/ST-BaiBai-Book\/dist\/index\.js:v197$/);
    assert.match(fakeWin.__lastCssAssetUrl, /^data:text\/css/);
    const styleEl = fakeDoc.getElementById('dl-ext-css-ST-BaiBai-Book');
    assert.ok(styleEl && styleEl.tagName === 'STYLE', 'manifest.css 应直接内联为 <style> 彻底规避网络 404');
    assert.match(styleEl.textContent, /\.baibai-panel/);

    // 验证 local-api-proxy 对 /scripts/extensions/third-party/... 的 fetch 零 SW 内存直出
    fakeWin.fetch = async () => new Response('Not Found', { status: 404 });
    installLocalApiFetchInterceptor(
      { extensionEngine: eng, apiConfig: {} },
      fakeWin,
      { IMAGE_STORE_PREFIX: 'dl_img:' }
    );
    const tplRes = await fakeWin.fetch('http://127.0.0.1:18923/scripts/extensions/third-party/ST-BaiBai-Book/settings.html');
    assert.equal(tplRes.status, 200);
    assert.equal(await tplRes.text(), '<div class="baibai-tpl">OK</div>');
  } finally {
    Object.defineProperty(globalThis, 'window', { configurable: true, writable: true, value: prevWin });
    Object.defineProperty(globalThis, 'document', { configurable: true, writable: true, value: prevDoc });
    Object.defineProperty(globalThis, 'navigator', { configurable: true, writable: true, value: prevNav });
    globalThis.fetch = prevFetch;
  }
});

test('v1.9.7 预设保护与桥接：内置「绘绘绘绘绘」升级自动备份用户修改版，且 oai_settings / PresetManager 修改实时持久化', async () => {
  const prevLS = globalThis.localStorage;
  const prevFetch = globalThis.fetch;
  const prevWin = globalThis.window;

  const lsMap = new Map();
  const fakeLS = {
    getItem: (k) => (lsMap.has(k) ? lsMap.get(k) : null),
    setItem: (k, v) => lsMap.set(k, String(v)),
    removeItem: (k) => lsMap.delete(k),
    key: (i) => Array.from(lsMap.keys())[i] ?? null,
    get length() { return lsMap.size; },
  };
  Object.defineProperty(globalThis, 'localStorage', { configurable: true, writable: true, value: fakeLS });

  const idbRows = new Map();
  const officialBuiltinRaw = {
    temperature: 0.9,
    prompts: [
      { identifier: 'main', name: '主系统提示', role: 'system', content: '官方原版提示词', enabled: true },
    ],
    prompt_order: [{ character_id: 100001, order: [{ identifier: 'main', enabled: true }] }],
    extensions: {},
  };
  const userModifiedPreset = normalizeSillyTavernPreset({
    temperature: 1.15,
    prompts: [
      { identifier: 'main', name: '主系统提示', role: 'system', content: '玩家精心手改过的破限词', enabled: true },
    ],
    prompt_order: [{ character_id: 100001, order: [{ identifier: 'main', enabled: true }] }],
    extensions: {},
  });
  idbRows.set('绘绘绘绘绘', structuredClone(userModifiedPreset));
  // 模拟从旧版 1.7 升级（未记录 dl_builtin_preset_hui_ver）
  fakeLS.setItem('dl_app_active_preset_name', '绘绘绘绘绘');

  globalThis.fetch = async (url) => {
    if (String(url).includes('builtin_preset_hui.json')) {
      return new Response(JSON.stringify(officialBuiltinRaw), { status: 200 });
    }
    return new Response('', { status: 404 });
  };

  try {
    const pe = new PresetEngine();
    pe._openDB = async () => ({});
    pe._idbGetAll = async () => Array.from(idbRows.entries()).map(([name, data]) => ({ name, data: structuredClone(data) }));
    pe._idbPut = async (name, data) => { idbRows.set(name, structuredClone(data)); };
    await pe.init();

    // 1. 验证用户修改版未被覆盖，已自动备份并保持当前启用
    assert.equal(pe.getLoadedPresetName(), '绘绘绘绘绘 (本地修改备份)');
    assert.equal(pe.getPreset('in_use').prompts[0].content, '玩家精心手改过的破限词');
    assert.equal(pe.getPreset('绘绘绘绘绘').prompts[0].content, '官方原版提示词');

    // 2. 验证 globals-bridge 中 oai_settings.prompts 原地修改与 PresetManager 接口写回 IDB
    const store = new PersistentKvStore({ indexedDBRef: null });
    await store.init();
    const wb = new LazyWorldbookEngine({ inMemoryBook: { name: '测试世界书', entries: [] } });
    await wb.init();
    const fakeWin = { location: { href: 'http://127.0.0.1:18923/', origin: 'http://127.0.0.1:18923' }, fetch: globalThis.fetch };
    Object.defineProperty(globalThis, 'window', { configurable: true, writable: true, value: fakeWin });

    const runtime = new TavernShimRuntime({
      cardId: 'douluo_default',
      cardMeta: { name: '斗罗宇宙', first_mes: '你好' },
      rawRegexes: [],
      worldbook: wb,
      presetEngine: pe,
      kvStoreRef: store,
    });
    runtime.installGlobals(fakeWin);

    // 验证 /scripts/preset-manager.js 不再抛 Map.find 异常
    const pm = getPresetManager('openai');
    const fetchedByPm = pm.getCompletionPresetByName('绘绘绘绘绘');
    assert.equal(fetchedByPm?.prompts?.[0]?.content, '官方原版提示词');

    // 验证第三方脚本直接原地修改 chatCompletionSettings.prompts[0] 并持久化落盘
    const ctx = fakeWin.SillyTavern.getContext();
    ctx.chatCompletionSettings.prompts[0].content = '双马尾脚本动态写入的新提示词';
    ctx.chatCompletionSettings.prompts[0].enabled = false;
    await ctx.saveSettings();

    const persistedBackup = idbRows.get('绘绘绘绘绘 (本地修改备份)');
    assert.equal(persistedBackup.prompts[0].content, '双马尾脚本动态写入的新提示词');
    assert.equal(persistedBackup.prompts[0].enabled, false);
  } finally {
    Object.defineProperty(globalThis, 'localStorage', { configurable: true, writable: true, value: prevLS });
    Object.defineProperty(globalThis, 'window', { configurable: true, writable: true, value: prevWin });
    globalThis.fetch = prevFetch;
  }
});


test('v1.9.8 故事神谕世界书打通：world-info.js 导出 getSortedEntries/world_names，且 create/edit/delete/saveWorldInfo 全链路生效', async () => {
  const prevWin = globalThis.window;
  const prevLS = globalThis.localStorage;

  const lsMap = new Map();
  const fakeLS = {
    getItem: (k) => (lsMap.has(k) ? lsMap.get(k) : null),
    setItem: (k, v) => lsMap.set(k, String(v)),
    removeItem: (k) => lsMap.delete(k),
    key: (i) => Array.from(lsMap.keys())[i] ?? null,
    get length() { return lsMap.size; },
  };
  Object.defineProperty(globalThis, 'localStorage', { configurable: true, writable: true, value: fakeLS });

  const store = new PersistentKvStore({ indexedDBRef: null });
  await store.init();

  const wb = new LazyWorldbookEngine({
    inMemoryBook: {
      name: '斗罗宇宙',
      entries: [
        { uid: 0, name: '唐三档案', content: '蓝银皇与昊天锤双生武魂', enabled: true, constant: true, keys: ['唐三'], position: 0, order: 10 },
        { uid: 5, name: '史莱克七怪', content: '初代七怪设定', enabled: true, constant: false, keys: ['史莱克'], position: 4, depth: 2, order: 20 },
      ],
    },
  });
  await wb.init();
  wb.createWorldbook('自定义支线书', [
    { uid: 1, name: '海神岛秘闻', content: '波塞西镇守海神岛', enabled: true, constant: false, keys: ['海神岛'], position: 1, order: 30 },
  ]);
  wb.createWorldbook('未启用备用书', [
    { uid: 1, name: '备用设定', content: '尚未绑定但应在全书列表可见', enabled: true, constant: true, keys: [] },
  ]);
  wb.rebindCharWorldbooks({ primary: '斗罗宇宙', additional: ['自定义支线书'] });

  const pe = new PresetEngine();
  pe._openDB = async () => ({});
  pe._idbGetAll = async () => [];
  pe._idbPut = async () => {};
  const fakeWin = {
    location: { href: 'http://127.0.0.1:18923/', origin: 'http://127.0.0.1:18923' },
    fetch: globalThis.fetch,
  };
  Object.defineProperty(globalThis, 'window', { configurable: true, writable: true, value: fakeWin });

  try {
    const runtime = new TavernShimRuntime({
      cardId: 'douluo_default',
      cardMeta: { name: '斗罗宇宙', first_mes: '开局', description: '武魂大陆' },
      rawRegexes: [],
      worldbook: wb,
      presetEngine: pe,
      kvStoreRef: store,
    });
    runtime.installGlobals(fakeWin);
    fakeWin.__dlShim = runtime;

    const wiMod = await import('../../public/scripts/world-info.js');
    // 1. Story Oracle 门禁：mod && mod.getSortedEntries 必须为真，且 Array.isArray(mod.world_names) 为真
    assert.equal(typeof wiMod.getSortedEntries, 'function');
    assert.equal(Array.isArray(wiMod.world_names), true);

    const allBooks = [...wiMod.world_names];
    assert.deepEqual(allBooks, ['斗罗宇宙', '自定义支线书', '未启用备用书']);

    const sorted = await wiMod.getSortedEntries();
    const activeBooks = [...new Set(sorted.map((e) => e.world))];
    assert.deepEqual(activeBooks, ['斗罗宇宙', '自定义支线书']);
    assert.equal(sorted.find((e) => e.uid === 5)?.position, 4, 'at_depth 条目必须返回 ST 数值 position=4');
    assert.equal(wiMod.world_info.charLore[0]?.extraBooks?.[0], '自定义支线书');

    // 2. Story Oracle checkWorldInfo 绿灯扫描返回真实来源书名
    const scanRes = await wiMod.checkWorldInfo(['你: 前往海神岛拜见波塞西']);
    const hitBooks = [...scanRes.allActivatedEntries].map((e) => e.world);
    assert.ok(hitBooks.includes('斗罗宇宙'));
    assert.ok(hitBooks.includes('自定义支线书'));

    // 3. Story Oracle applyLorebookOps 编辑 comment/disable/key/order + 新增 + 删除回写不丢数据且 UID 不冲突
    const loaded = await wiMod.loadWorldInfo('斗罗宇宙');
    loaded.entries['0'].comment = '唐三神王档案';
    loaded.entries['0'].disable = true;
    loaded.entries['0'].key = ['唐三', '千手修罗'];
    loaded.entries['0'].order = 5;
    const created = wiMod.createWorldInfoEntry('斗罗宇宙', loaded);
    assert.equal(created.uid, 6, '存在 uid=0,5 时新建条目必须分配 maxUid+1=6 而非 length=2');
    created.comment = '新魂骨设定';
    created.content = '外附魂骨八蛛矛';
    created.constant = true;
    await wiMod.saveWorldInfo('斗罗宇宙', loaded, true);

    const reloaded = await wiMod.loadWorldInfo('斗罗宇宙');
    assert.equal(reloaded.entries['0'].comment, '唐三神王档案');
    assert.equal(reloaded.entries['0'].disable, true);
    assert.deepEqual(reloaded.entries['0'].key, ['唐三', '千手修罗']);
    assert.equal(reloaded.entries['0'].order, 5);
    assert.equal(reloaded.entries['6'].comment, '新魂骨设定');
    assert.equal(reloaded.entries['6'].content, '外附魂骨八蛛矛');
  } finally {
    Object.defineProperty(globalThis, 'window', { configurable: true, writable: true, value: prevWin });
    Object.defineProperty(globalThis, 'localStorage', { configurable: true, writable: true, value: prevLS });
  }
});
