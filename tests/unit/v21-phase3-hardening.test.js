import test from 'node:test';
import assert from 'node:assert/strict';

import { TavernShimRuntime } from '../../public/shim/tavern-shim.js?v=1.0.5';
import { toOfficialEntry } from '../../public/shim/worldbook/entry-normalizer.js?v=1.0.5';
import { LazyWorldbookEngine } from '../../public/shim/worldbook-engine.js?v=1.0.5';
import { initDlseAppCompat } from '../../public/compat/dlse-app-compat.js?v=1.0.5';
import { FULL_BACKUP_FORMAT, restoreFullBackupPayload } from '../../public/core/full-backup.js?v=1.0.5';

test('repairDouluoChatStateIfDamaged strictly returns { repaired: false } for non-douluo_default card even if name contains 斗罗', async () => {
  const shim = new TavernShimRuntime({
    cardId: 'custom_douluo_fanfic',
    cardMeta: { cardId: 'custom_douluo_fanfic', name: '斗罗同人测试卡', first_mes: '<开局>', scripts: [] },
    rawRegexes: [],
    worldbook: { getCharWorldbookNames: () => ({ primary: '斗罗同人测试卡', additional: [] }), getWorldbookNames: () => ['斗罗同人测试卡'] },
    presetEngine: { options: {}, getLoadedPresetName: () => '默认预设' },
    onRenderChat: () => {},
  });

  shim.chat = [
    {
      name: '斗罗同人测试卡',
      is_user: false,
      mes: '<开局档案>\n叙事核心：无核心\n金手指：深蓝加点\n</开局档案>',
      variables: [{ stat_data: { 主角: { 姓名: '林风', 魂力等级: 10 }, 时空: { 外界日期: '斗1·2631-09-01' } } }],
      swipe_id: 0,
    },
    {
      name: '斗罗同人测试卡',
      is_user: false,
      mes: '正文进度',
      variables: [{ stat_data: { 主角: { 姓名: '林风', 魂力等级: 15 }, 时空: { 外界日期: '斗1·2631-10-01' } } }],
      swipe_id: 0,
    },
  ];
  shim.chatVariables = { stat_data: { 主角: { 姓名: '林风', 魂力等级: 15 } } };

  const res = await shim.repairDouluoChatStateIfDamaged();
  assert.deepEqual(res, { repaired: false });
  assert.equal(shim.chatVariables.斗罗开局, undefined);
});

test('Worldbook position 0..7 lossless roundtrip, outlet isolation, use_regex export & bounded LRU diff without false overrides', async () => {
  const expectedTypes = [
    'before_character_definition',
    'after_character_definition',
    'before_author_note',
    'after_author_note',
    'at_depth',
    'before_example_messages',
    'after_example_messages',
    'outlet',
  ];

  const baseEntries = expectedTypes.map((typeName, posNum) => ({
    uid: posNum + 1,
    name: `entry_${posNum}`,
    comment: `entry_${posNum}`,
    keys: [],
    constant: true,
    enabled: true,
    position: posNum,
    depth: 2,
    order: 10 + posNum,
    content: `CONTENT_${posNum}`,
  }));

  for (let posNum = 0; posNum <= 7; posNum++) {
    const off = toOfficialEntry(baseEntries[posNum]);
    assert.equal(off.position.type, expectedTypes[posNum], `position ${posNum} must map to ${expectedTypes[posNum]}`);
  }

  const engine = new LazyWorldbookEngine({
    cardId: 'test_wb_p3',
    inMemoryBook: { name: '测试主书', entries: baseEntries },
    maxHydratedBaseCache: 2,
  });
  await engine.init();

  // Export primary book -> all 0..7 positions must roundtrip losslessly
  const exportedPrimary = await engine.exportWorldInfo('测试主书');
  for (let posNum = 0; posNum <= 7; posNum++) {
    const item = exportedPrimary.entries[String(posNum + 1)];
    assert.equal(item.position, posNum, `primary export position ${posNum} must roundtrip losslessly`);
  }

  // Bounded LRU cache cap verification
  assert.ok(engine._hydratedBaseContent.size <= 2, `_hydratedBaseContent must stay <= maxSize (2), got ${engine._hydratedBaseContent.size}`);

  // Add primaryExtraEntry & customBook entry with use_regex: true and position 7 / 2
  await engine.updateWorldbookWith('测试主书', (list) => [
    ...list,
    {
      name: 'extra_regex_entry',
      enabled: true,
      strategy: { type: 'selective', keys: ['/foo\\d+/i'], use_regex: true },
      position: { type: 'before_author_note', role: 'system', depth: 4, order: 50 },
      content: 'EXTRA_REGEX_BODY',
    },
  ]);

  // Evicted base entries (uids 1..6) were passed back unchanged during updateWorldbookWith:
  // on-demand baseline fallback must prevent false-positive primaryOverrides writes!
  assert.equal(engine.primaryOverrides.size, 0, 'unchanged evicted base entries must not create false primaryOverrides');

  const exportedPrimaryWithExtra = await engine.exportWorldInfo('测试主书');
  const extraExported = Object.values(exportedPrimaryWithExtra.entries).find((x) => x.name === 'extra_regex_entry');
  assert.ok(extraExported, 'extra entry must be present in exported primary world info');
  assert.equal(extraExported.use_regex, true, 'primaryExtraEntries export must preserve use_regex');
  assert.equal(extraExported.position, 2, 'primaryExtraEntries export must preserve position=2');

  await engine.updateWorldbookWith('自定义附书', () => [
    {
      uid: 101,
      name: 'custom_regex_outlet',
      enabled: true,
      strategy: { type: 'selective', keys: ['/bar/i'], use_regex: true },
      position: { type: 'outlet', role: 'system', depth: 4, order: 10 },
      content: 'CUSTOM_OUTLET_BODY',
    },
  ]);
  const exportedCustom = await engine.exportWorldInfo('自定义附书');
  assert.equal(exportedCustom.entries['101'].use_regex, true, 'customBooks export must preserve use_regex');
  assert.equal(exportedCustom.entries['101'].position, 7, 'customBooks export must preserve position=7 (outlet)');

  // activateForText: outlet must NOT pollute beforeChar / afterChar / atDepth
  const activated = await engine.activateForText('hello');
  assert.equal(activated.beforeChar.some((x) => x.positionType === 'outlet'), false, 'outlet must not enter beforeChar');
  assert.equal(activated.afterChar.some((x) => x.positionType === 'outlet'), false, 'outlet must not enter afterChar');
  assert.equal(activated.atDepth.some((x) => x.positionType === 'outlet'), false, 'outlet must not enter atDepth');
  assert.equal(activated.outlets.length, 1);
  assert.equal(activated.outlets[0].content, 'CONTENT_7');
  assert.deepEqual(
    activated.beforeChar.map((x) => x.positionType),
    ['before_character_definition', 'before_author_note', 'before_example_messages']
  );
  assert.deepEqual(
    activated.afterChar.map((x) => x.positionType),
    ['after_character_definition', 'after_author_note', 'after_example_messages']
  );
  assert.deepEqual(
    activated.atDepth.map((x) => x.positionType),
    ['at_depth']
  );

  // PromptPipeline must also exclude outlet from prompt messages
  const wbShim = new TavernShimRuntime({
    cardId: 'test_wb_p3',
    cardMeta: { cardId: 'test_wb_p3', name: '测试卡', description: 'desc', first_mes: 'hi', scripts: [] },
    rawRegexes: [],
    worldbook: engine,
    onRenderChat: () => {},
  });
  wbShim.chat = [{ name: '玩家', is_user: true, mes: '你好', variables: [{}] }];
  const builtMessages = await wbShim.promptPipeline.assembleMessages('', { dryRun: true });
  const joinedPrompt = builtMessages.map((m) => String(m.content || '')).join('\n');
  assert.equal(joinedPrompt.includes('CONTENT_7'), false, 'PromptPipeline must not leak outlet entry into prompt messages');
  assert.ok(joinedPrompt.includes('CONTENT_0'), 'before_character_definition entry must appear in prompt');
  assert.ok(joinedPrompt.includes('CONTENT_1'), 'after_character_definition entry must appear in prompt');

  // Huge outlet entry must not consume wbTokenBudget and evict normal selective worldbook entries
  const budgetEngine = new LazyWorldbookEngine({
    cardId: 'test_wb_outlet_budget',
    inMemoryBook: {
      name: '预算测试书',
      entries: [
        {
          uid: 1,
          name: 'huge_outlet',
          comment: 'huge_outlet',
          keys: [],
          constant: true,
          enabled: true,
          position: 7, // outlet
          depth: 2,
          order: 1,
          content: 'A'.repeat(300000), // ~90k tokens > 60k wbTokenBudget
        },
        {
          uid: 2,
          name: 'normal_selective',
          comment: 'normal_selective',
          keys: ['触发关键词'],
          constant: false,
          enabled: true,
          position: 0, // before_character_definition
          depth: 2,
          order: 50,
          content: 'NORMAL_WB_ENTRY_MUST_SURVIVE',
        },
      ],
    },
  });
  await budgetEngine.init();
  const budgetShim = new TavernShimRuntime({
    cardId: 'test_wb_outlet_budget',
    cardMeta: { cardId: 'test_wb_outlet_budget', name: '预算测试卡', description: 'desc', first_mes: 'hi', scripts: [] },
    rawRegexes: [],
    worldbook: budgetEngine,
    onRenderChat: () => {},
  });
  budgetShim.apiConfig = { ...(budgetShim.apiConfig || {}), maxContext: 64000 };
  budgetShim.chat = [{ name: '玩家', is_user: true, mes: '这里有触发关键词', variables: [{}] }];
  const budgetMessages = await budgetShim.promptPipeline.assembleMessages('', { dryRun: true });
  const budgetPrompt = budgetMessages.map((m) => String(m.content || '')).join('\n');
  assert.ok(
    budgetPrompt.includes('NORMAL_WB_ENTRY_MUST_SURVIVE'),
    'huge outlet entry must not consume wbTokenBudget and evict normal worldbook entries'
  );
  assert.equal(budgetPrompt.includes('AAAA'), false, 'huge outlet entry must not leak into prompt');
});

test('initDlseAppCompat skips observers on non-Douluo cards, attaches on switch to douluo_default, and detaches on switch away', () => {
  const prevWindow = globalThis.window;
  const prevDocument = globalThis.document;
  const prevMO = globalThis.MutationObserver;

  const observerInstances = [];
  class FakeMutationObserver {
    constructor(cb) {
      this.cb = cb;
      this.observed = [];
      this.disconnected = false;
      observerInstances.push(this);
    }
    observe(target, opts) {
      this.observed.push({ target, opts });
    }
    disconnect() {
      this.disconnected = true;
    }
  }

  const winListeners = new Map();
  const vvListeners = new Map();
  const makeTarget = (map) => ({
    addEventListener(type, fn) {
      if (!map.has(type)) map.set(type, new Set());
      map.get(type).add(fn);
    },
    removeEventListener(type, fn) {
      map.get(type)?.delete(fn);
    },
  });

  const busHandlers = new Map();
  const bus = {
    on(ev, fn) {
      if (!busHandlers.has(ev)) busHandlers.set(ev, []);
      busHandlers.get(ev).push(fn);
    },
    emit(ev, payload) {
      for (const fn of busHandlers.get(ev) || []) fn(payload);
    },
  };

  try {
    globalThis.MutationObserver = FakeMutationObserver;
    globalThis.window = {
      ...makeTarget(winListeners),
      visualViewport: makeTarget(vvListeners),
      requestAnimationFrame: () => 1,
      cancelAnimationFrame: () => {},
      innerHeight: 800,
    };
    globalThis.document = {
      documentElement: { tagName: 'HTML' },
      body: { tagName: 'BODY' },
      getElementById: () => null,
      querySelector: () => null,
      querySelectorAll: () => [],
    };

    // Even if charName mentions 斗罗, explicit non-douluo cardId must keep observers detached
    const runtime = {
      cardId: 'builtin_huoying',
      charName: '斗罗同人测试',
      cardMeta: { name: '斗罗同人测试' },
    };

    const handle = initDlseAppCompat({ runtime, bus });
    assert.equal(handle.isAttached(), false, 'observers must not attach on non-Douluo card');
    assert.equal(observerInstances.length, 0, 'MutationObserver must not be constructed on non-Douluo card');
    assert.equal(winListeners.get('resize')?.size || 0, 0, 'window resize listener must not attach on non-Douluo card');
    assert.equal(vvListeners.get('resize')?.size || 0, 0, 'visualViewport resize listener must not attach on non-Douluo card');

    // Switch to douluo_default -> emit chat_id_changed -> observers attach
    runtime.cardId = 'douluo_default';
    runtime.charName = '斗罗宇宙';
    bus.emit('chat_id_changed');

    assert.equal(handle.isAttached(), true, 'observers must attach after switching to douluo_default');
    assert.equal(observerInstances.length, 1);
    assert.equal(observerInstances[0].disconnected, false);
    assert.equal(winListeners.get('resize')?.size, 1);
    assert.equal(vvListeners.get('resize')?.size, 1);

    // Switch away to non-Douluo card -> emit chat_id_changed -> observers detach cleanly
    runtime.cardId = 'builtin_jinji';
    runtime.charName = '进击的巨人';
    bus.emit('chat_id_changed');

    assert.equal(handle.isAttached(), false, 'observers must detach after leaving douluo_default');
    assert.equal(observerInstances[0].disconnected, true, 'MutationObserver.disconnect() must be called');
    assert.equal(winListeners.get('resize')?.size || 0, 0, 'window resize listener must be removed');
    assert.equal(vvListeners.get('resize')?.size || 0, 0, 'visualViewport resize listener must be removed');
  } finally {
    globalThis.window = prevWindow;
    globalThis.document = prevDocument;
    globalThis.MutationObserver = prevMO;
  }
});

test('restoreFullBackupPayload reports coldVarsCount and supports incremental default vs clearExisting: true', async () => {
  function makeLs(initial = {}) {
    const map = new Map(Object.entries(initial));
    return {
      getItem: (k) => (map.has(k) ? map.get(k) : null),
      setItem: (k, v) => map.set(k, String(v)),
      clear: () => map.clear(),
      dump: () => Object.fromEntries(map.entries()),
    };
  }

  function makeKv(initial = {}) {
    const map = new Map(Object.entries(initial));
    return {
      setMany: async (entries) => {
        for (const [k, v] of entries) map.set(k, v);
      },
      clear: async () => map.clear(),
      dump: () => Object.fromEntries(map.entries()),
    };
  }

  function makeIdb(initialDbs = {}) {
    const dbs = new Map();
    for (const [name, cfg] of Object.entries(initialDbs)) {
      const stores = new Map();
      for (const [sName, sCfg] of Object.entries(cfg.stores || {})) {
        stores.set(sName, {
          keyPath: sCfg.keyPath ?? null,
          autoIncrement: false,
          data: new Map(sCfg.entries || []),
        });
      }
      dbs.set(name, { version: cfg.version || 1, stores });
    }
    const makeStoreHandle = (sObj) => ({
      keyPath: sObj.keyPath,
      autoIncrement: sObj.autoIncrement,
      indexNames: [],
      createIndex() {},
      clear() { sObj.data.clear(); },
      put(val, key) {
        const k = sObj.keyPath ? val[sObj.keyPath] : key;
        sObj.data.set(k, val);
      },
    });
    return {
      _dbs: dbs,
      open(name, version) {
        const req = {};
        queueMicrotask(() => {
          let dbObj = dbs.get(name);
          let needUpgrade = false;
          if (!dbObj) {
            dbObj = { version: version || 1, stores: new Map() };
            dbs.set(name, dbObj);
            needUpgrade = true;
          } else if (version !== undefined && version > dbObj.version) {
            dbObj.version = version;
            needUpgrade = true;
          }
          const dbHandle = {
            version: dbObj.version,
            get objectStoreNames() {
              const arr = Array.from(dbObj.stores.keys());
              arr.contains = (s) => dbObj.stores.has(s);
              return arr;
            },
            createObjectStore(sName, opts = {}) {
              const sObj = { keyPath: opts.keyPath ?? null, autoIncrement: Boolean(opts.autoIncrement), data: new Map() };
              dbObj.stores.set(sName, sObj);
              return makeStoreHandle(sObj);
            },
            transaction(sName) {
              const tx = { objectStore: (n) => makeStoreHandle(dbObj.stores.get(n || sName)) };
              queueMicrotask(() => tx.oncomplete?.());
              return tx;
            },
            close() {},
          };
          req.result = dbHandle;
          if (needUpgrade && typeof req.onupgradeneeded === 'function') req.onupgradeneeded({ target: req });
          req.onsuccess?.({ target: req });
        });
        return req;
      },
    };
  }

  const payload = {
    format: FULL_BACKUP_FORMAT,
    exportedAt: '2026-12-05T14:00:00.000Z',
    appVersion: '2.1.0',
    ls: { new_ls_key: 'from_backup' },
    kv: { new_kv_key: { ok: true } },
    idb: {
      dl_chat_cold_vars_v1: {
        version: 1,
        stores: {
          cold_vars: {
            keyPath: null,
            records: [
              { k: 'chat1:0', v: { stat_data: { hp: 100 } } },
              { k: 'chat1:1', v: { stat_data: { hp: 90 } } },
            ],
          },
        },
      },
    },
  };

  // 1. Default incremental mode (clearExisting = false)
  const lsInc = makeLs({ stale_ls: 'keep_me' });
  const kvInc = makeKv({ stale_kv: 'keep_me' });
  const idbInc = makeIdb({
    dl_chat_cold_vars_v1: {
      version: 1,
      stores: { cold_vars: { keyPath: null, entries: [['stale_floor', { old: 1 }]] } },
    },
  });
  const resInc = await restoreFullBackupPayload(payload, {
    kvStore: kvInc,
    localStorageRef: lsInc,
    indexedDBRef: idbInc,
  });
  assert.equal(resInc.coldVarsCount, 2);
  assert.equal(lsInc.dump().stale_ls, 'keep_me', 'default restore must preserve existing localStorage keys');
  assert.equal(kvInc.dump().stale_kv, 'keep_me', 'default restore must preserve existing kvStore keys');
  assert.equal(
    idbInc._dbs.get('dl_chat_cold_vars_v1').stores.get('cold_vars').data.has('stale_floor'),
    true,
    'default restore must preserve existing IDB records'
  );

  // 2. Clean overwrite mode (clearExisting = true)
  const lsClean = makeLs({ stale_ls: 'remove_me' });
  const kvClean = makeKv({ stale_kv: 'remove_me' });
  const idbClean = makeIdb({
    dl_chat_cold_vars_v1: {
      version: 1,
      stores: { cold_vars: { keyPath: null, entries: [['stale_floor', { old: 1 }]] } },
    },
  });
  const resClean = await restoreFullBackupPayload(payload, {
    kvStore: kvClean,
    localStorageRef: lsClean,
    indexedDBRef: idbClean,
    clearExisting: true,
  });
  assert.equal(resClean.coldVarsCount, 2);
  assert.deepEqual(lsClean.dump(), { new_ls_key: 'from_backup' });
  assert.deepEqual(kvClean.dump(), { new_kv_key: { ok: true } });
  const cleanColdStore = idbClean._dbs.get('dl_chat_cold_vars_v1').stores.get('cold_vars').data;
  assert.equal(cleanColdStore.has('stale_floor'), false, 'clearExisting: true must clear stale IDB records');
  assert.equal(cleanColdStore.size, 2);

  // 3. Clean overwrite mode with PersistentKvStore-style kvStore (deletePrefixAsync only, no clear)
  const deletedPrefixes = [];
  const kvMap = new Map([['stale_kv', 'remove_me'], ['other_stale', 123]]);
  const kvDeletePrefixOnly = {
    deletePrefixAsync: async (prefix) => {
      deletedPrefixes.push(prefix);
      for (const k of Array.from(kvMap.keys())) {
        if (k.startsWith(prefix)) kvMap.delete(k);
      }
    },
    setMany: async (entries) => {
      for (const [k, v] of entries) kvMap.set(k, v);
    },
  };
  await restoreFullBackupPayload(payload, {
    kvStore: kvDeletePrefixOnly,
    localStorageRef: makeLs({ stale_ls: 'remove_me' }),
    indexedDBRef: makeIdb(),
    clearExisting: true,
  });
  assert.deepEqual(deletedPrefixes, [''], 'clearExisting: true must fall back to deletePrefixAsync(\'\') when clear() is absent');
  assert.deepEqual(Object.fromEntries(kvMap.entries()), { new_kv_key: { ok: true } });
});
