import test from 'node:test';
import assert from 'node:assert/strict';
import zlib from 'node:zlib';
import {
  DEFAULT_CARD_ID,
  BUILTIN_CARD_VERSION_KEY,
  BUNDLED_LONGZU_CARD_ID,
  BUNDLED_GUZHENREN_CARD_ID,
  BUNDLED_RE0_CARD_ID,
  BUNDLED_HUYAO_CARD_ID,
  BUNDLED_HUOYING_CARD_ID,
  BUNDLED_JINJI_CARD_ID,
  getCardStoragePrefix,
  extractCharaFromPngBytes,
  extractCharaFromPngBytesAsync,
  computeCardAssetFingerprint,
  migrateExtraBuiltinCardDataIfNeeded,
} from '../../public/core/card-manager.js';
import { TavernShimRuntime } from '../../public/shim/tavern-shim.js';

function createMemStore(initial = {}) {
  const mem = new Map(Object.entries(initial));
  return {
    db: true,
    cache: mem,
    mem,
    getSync: (k, d) => (mem.has(k) ? mem.get(k) : d),
    set: (k, v) => mem.set(k, v),
    remove: (k) => mem.delete(k),
    keysWithPrefix: (p) => [...mem.keys()].filter((k) => k.startsWith(p)),
    flushPending: () => {},
  };
}

function withMockLocalStorage(initial, fn) {
  const lsMap = new Map(
    Object.entries(initial || {}).map(([k, v]) => [k, typeof v === 'string' ? v : JSON.stringify(v)])
  );
  const mockLs = {
    get length() { return lsMap.size; },
    key: (i) => [...lsMap.keys()][i] ?? null,
    getItem: (k) => (lsMap.has(k) ? lsMap.get(k) : null),
    setItem: (k, v) => lsMap.set(String(k), String(v)),
    removeItem: (k) => lsMap.delete(String(k)),
    clear: () => lsMap.clear(),
  };
  const desc = Object.getOwnPropertyDescriptor(globalThis, 'localStorage');
  Object.defineProperty(globalThis, 'localStorage', { value: mockLs, configurable: true, writable: true });
  try {
    return fn(mockLs);
  } finally {
    if (desc) Object.defineProperty(globalThis, 'localStorage', desc);
    else delete globalThis.localStorage;
  }
}

function makeFakeWorldbook() {
  return {
    getPrimaryBookName: () => '测试世界书',
    listWorldbooks: () => ['测试世界书'],
    getEntries: () => [],
    getRawEntries: () => [],
    getAllEntries: () => [],
    setEntryEnabled: () => {},
    getBoundWorldbooks: () => ['测试世界书'],
  };
}

function buildPngWithChunks(chunks) {
  const sig = Uint8Array.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
  const parts = [sig];
  for (const { type, data } of chunks) {
    const len = Buffer.alloc(4);
    len.writeUInt32BE(data.length, 0);
    const typeBuf = Buffer.from(type, 'latin1');
    const crc = Buffer.alloc(4);
    parts.push(len, typeBuf, data, crc);
  }
  parts.push(Buffer.from([0, 0, 0, 0, 0x49, 0x45, 0x4e, 0x44, 0, 0, 0, 0]));
  return new Uint8Array(Buffer.concat(parts));
}

function makeZtxtChunk(keyword, text) {
  const compressed = zlib.deflateSync(Buffer.from(text, 'utf8'));
  return {
    type: 'zTXt',
    data: Buffer.concat([Buffer.from(keyword, 'latin1'), Buffer.from([0, 0]), compressed]),
  };
}

function makeCompressedItxtChunk(keyword, text) {
  const compressed = zlib.deflateSync(Buffer.from(text, 'utf8'));
  // iTXt: keyword\0 compFlag(1) compMethod(0) langTag\0 translatedKeyword\0 compressedText
  return {
    type: 'iTXt',
    data: Buffer.concat([Buffer.from(keyword, 'latin1'), Buffer.from([0, 1, 0, 0, 0]), compressed]),
  };
}

test('Phase 2.1: _healBuiltinScriptEnabledState heals all 7 built-in cards core scripts on fresh user', () => {
  const cases = [
    {
      cardId: DEFAULT_CARD_ID,
      names: ['mvu', '斗罗ZOD', '斗罗楼层', '斗罗状态栏', '斗罗开局', '斗罗核心·叙事'],
    },
    {
      cardId: BUNDLED_LONGZU_CARD_ID,
      names: ['ZOD', '龙族小手机', '龙族状态栏', '创意工坊'],
    },
    {
      cardId: BUNDLED_GUZHENREN_CARD_ID,
      names: ['蛊真人楼层', '蛊真人ZOD', '蛊真人剧情窗口', '蛊真人开局', '宝黄天·信道传书', '蛊真人状态栏', '蛊真人经营与成就'],
    },
    {
      cardId: BUNDLED_RE0_CARD_ID,
      names: ['MVU', 'ZOD', 're0', 'Re:0 世界书悬浮球', 'Re:0·轮回存档'],
    },
    {
      cardId: BUNDLED_HUYAO_CARD_ID,
      names: ['狐妖ZOD', '狐妖楼层', '狐妖状态栏', '狐妖开局', '狐妖正文美化'],
    },
    {
      cardId: BUNDLED_HUOYING_CARD_ID,
      names: ['火影ZOD', '火影楼层', '火影状态栏', '火影开局'],
    },
    {
      cardId: BUNDLED_JINJI_CARD_ID,
      names: ['进击ZOD', '进击楼层', '进击状态栏', '进击开局'],
    },
  ];

  for (const { cardId, names } of cases) {
    const ns = getCardStoragePrefix(cardId);
    const scripts = names.map((name, idx) => ({ id: `sc_${idx}`, index: idx, name, enabled: true }));
    const disabledTrees = scripts.map((s) => ({ type: 'script', id: s.id, name: s.name, enabled: false }));
    const store = createMemStore({
      [`${ns}dl_app_script_trees_v2`]: disabledTrees,
    });

    withMockLocalStorage({ [`${ns}dl_disabled_card_scripts_v1`]: [...names] }, (mockLs) => {
      const rt = new TavernShimRuntime({
        cardId,
        cardMeta: { cardId, name: cardId, first_mes: 'hi', scripts },
        worldbook: makeFakeWorldbook(),
        kvStoreRef: store,
      });

      const savedTrees = store.getSync(`${ns}dl_app_script_trees_v2`, []);
      for (const name of names) {
        const node = savedTrees.find((n) => n.name === name);
        assert.equal(node?.enabled, true, `${cardId} script "${name}" should be healed to enabled=true`);
        assert.equal(rt.disabledCardScripts.has(name), false, `${cardId} script "${name}" should be removed from disabledCardScripts`);
      }
      assert.equal(JSON.parse(mockLs.getItem(`${ns}dl_app_card_scripts_healed_v201`)), 'v2');
    });
  }
});

test('Phase 2.1: v2 incremental latch preserves user-disabled v1 scripts while healing v2-added scripts', () => {
  // Case A: Douluo user already ran v1 heal (healed === true) and manually disabled '斗罗ZOD' (v1) + had '斗罗楼层' (v2) disabled
  const douluoScripts = [
    { id: 's0', index: 0, name: 'mvu', enabled: true },
    { id: 's1', index: 1, name: '斗罗ZOD', enabled: true },
    { id: 's2', index: 2, name: '斗罗楼层', enabled: true },
    { id: 's3', index: 3, name: '斗罗状态栏', enabled: true },
  ];
  const douluoStore = createMemStore({
    dl_app_script_trees_v2: douluoScripts.map((s) => ({ type: 'script', id: s.id, name: s.name, enabled: false })),
  });

  withMockLocalStorage(
    {
      dl_app_card_scripts_healed_v201: true,
      dl_disabled_card_scripts_v1: ['mvu', '斗罗ZOD', '斗罗楼层', '斗罗状态栏'],
    },
    (mockLs) => {
      const rtDouluo = new TavernShimRuntime({
        cardId: DEFAULT_CARD_ID,
        cardMeta: { cardId: DEFAULT_CARD_ID, name: '斗罗宇宙', first_mes: 'hi', scripts: douluoScripts },
        worldbook: makeFakeWorldbook(),
        kvStoreRef: douluoStore,
      });

      const trees = douluoStore.getSync('dl_app_script_trees_v2', []);
      assert.equal(trees.find((n) => n.name === 'mvu')?.enabled, false, 'v1 script mvu disabled by user must stay disabled');
      assert.equal(trees.find((n) => n.name === '斗罗ZOD')?.enabled, false, 'v1 script 斗罗ZOD disabled by user must stay disabled');
      assert.equal(trees.find((n) => n.name === '斗罗楼层')?.enabled, true, 'v2-added script 斗罗楼层 must be healed');
      assert.equal(trees.find((n) => n.name === '斗罗状态栏')?.enabled, true, 'v2-added script 斗罗状态栏 must be healed');
      assert.equal(rtDouluo.disabledCardScripts.has('斗罗ZOD'), true);
      assert.equal(rtDouluo.disabledCardScripts.has('斗罗楼层'), false);
      assert.equal(JSON.parse(mockLs.getItem('dl_app_card_scripts_healed_v201')), 'v2');
    }
  );

  // Case B: Re0 user already ran v1 heal (healed === true) where uppercase 'MVU' was missed by v1
  const re0Ns = getCardStoragePrefix(BUNDLED_RE0_CARD_ID);
  const re0Scripts = [
    { id: 'r0', index: 0, name: 'MVU', enabled: true },
    { id: 'r1', index: 1, name: 'Re:0·轮回存档', enabled: true },
  ];
  const re0Store = createMemStore({
    [`${re0Ns}dl_app_script_trees_v2`]: re0Scripts.map((s) => ({ type: 'script', id: s.id, name: s.name, enabled: false })),
  });

  withMockLocalStorage(
    {
      [`${re0Ns}dl_app_card_scripts_healed_v201`]: true,
      [`${re0Ns}dl_disabled_card_scripts_v1`]: ['MVU', 'Re:0·轮回存档'],
    },
    (mockLs) => {
      new TavernShimRuntime({
        cardId: BUNDLED_RE0_CARD_ID,
        cardMeta: { cardId: BUNDLED_RE0_CARD_ID, name: 'Re0', first_mes: 'hi', scripts: re0Scripts },
        worldbook: makeFakeWorldbook(),
        kvStoreRef: re0Store,
      });

      const re0Trees = re0Store.getSync(`${re0Ns}dl_app_script_trees_v2`, []);
      assert.equal(re0Trees.find((n) => n.name === 'MVU')?.enabled, true, 'uppercase MVU must be healed in v2 incremental pass');
      assert.equal(re0Trees.find((n) => n.name === 'Re:0·轮回存档')?.enabled, true);
      assert.equal(JSON.parse(mockLs.getItem(`${re0Ns}dl_app_card_scripts_healed_v201`)), 'v2');
    }
  );
});

test('Phase 2.2A: extractCharaFromPngBytesAsync decodes zTXt and compressed iTXt with ccv3 priority, keeping sync API intact', async () => {
  const charaV2 = { spec: 'chara_card_v2', data: { name: '旧版角色', first_mes: 'v2' } };
  const charaV3 = { spec: 'chara_card_v3', data: { name: '压缩V3角色', first_mes: 'v3' } };
  const b64V2 = Buffer.from(JSON.stringify(charaV2), 'utf8').toString('base64');
  const b64V3 = Buffer.from(JSON.stringify(charaV3), 'utf8').toString('base64');

  // 1. zTXt only
  const pngZtxt = buildPngWithChunks([makeZtxtChunk('chara', b64V2)]);
  assert.equal(extractCharaFromPngBytes(pngZtxt), null, 'sync extractCharaFromPngBytes stays sync and returns null for zTXt');
  const decodedZtxt = await extractCharaFromPngBytesAsync(pngZtxt);
  assert.equal(decodedZtxt?.data?.name, '旧版角色');

  // 2. Compressed iTXt (compFlag=1)
  const pngItxtComp = buildPngWithChunks([makeCompressedItxtChunk('chara', b64V2)]);
  assert.equal(extractCharaFromPngBytes(pngItxtComp), null, 'sync extractCharaFromPngBytes returns null for compressed iTXt');
  const decodedItxt = await extractCharaFromPngBytesAsync(pngItxtComp);
  assert.equal(decodedItxt?.data?.name, '旧版角色');

  // 3. Both chara (zTXt) and ccv3 (compressed iTXt) -> ccv3 wins
  const pngBoth = buildPngWithChunks([
    makeZtxtChunk('chara', b64V2),
    makeCompressedItxtChunk('ccv3', b64V3),
  ]);
  const decodedBoth = await extractCharaFromPngBytesAsync(pngBoth);
  assert.equal(decodedBoth?.data?.name, '压缩V3角色');
  assert.equal(decodedBoth?.data?.first_mes, 'v3');
});

test('Phase 2.2B: computeCardAssetFingerprint and migrateExtraBuiltinCardDataIfNeeded handle stamping, fingerprint fallback, and isolated upgrades', async () => {
  const metaV1 = {
    cardId: BUNDLED_HUOYING_CARD_ID,
    name: '火影忍者',
    character_version: '',
    worldbookCount: 120,
    regexCount: 4,
    scripts: [
      { id: 'sc_mvu', index: 0, name: 'mvu', file: 's00.js', sizeBytes: 1024, enabled: true, data: { ver: 1 } },
      { id: 'sc_hud', index: 1, name: '火影状态栏', file: 's01.js', sizeBytes: 2048, enabled: true, data: { theme: 'default' } },
    ],
  };
  const metaV2 = {
    ...metaV1,
    worldbookCount: 125,
    scripts: [
      metaV1.scripts[0],
      { ...metaV1.scripts[1], sizeBytes: 4096 },
    ],
  };

  const fp1 = computeCardAssetFingerprint(metaV1);
  const fp1Again = computeCardAssetFingerprint(metaV1);
  const fp2 = computeCardAssetFingerprint(metaV2);
  assert.match(fp1, /^fp:[0-9a-f]{8}$/);
  assert.equal(fp1, fp1Again);
  assert.notEqual(fp1, fp2);

  // Refuses douluo_default and empty cardId
  const emptyStore = createMemStore();
  const rejectDefault = await migrateExtraBuiltinCardDataIfNeeded(emptyStore, { cardId: DEFAULT_CARD_ID, character_version: '2.0' });
  assert.equal(rejectDefault.migrated, false);
  assert.equal(rejectDefault.stamped, false);
  const rejectEmpty = await migrateExtraBuiltinCardDataIfNeeded(emptyStore, { cardId: '', character_version: '2.0' });
  assert.equal(rejectEmpty.migrated, false);
  assert.equal(rejectEmpty.stamped, false);

  // First-time stamp must NOT delete any existing user keys
  const prefix = getCardStoragePrefix(BUNDLED_HUOYING_CARD_ID);
  const store = createMemStore({
    [`${prefix}dl_app_wb_state:save_1`]: { disabled: [1, 2] },
    [`${prefix}dl_app_chat_wb:save_1`]: ['火影世界书'],
    [`${prefix}dl_app_primary_wb_overrides`]: { 1: { content: 'override' } },
    [`${prefix}dl_app_script_trees_v2`]: [
      { type: 'script', id: 'sc_hud', name: '火影状态栏', enabled: true, data: { theme: 'dark', userNote: 'keep' } },
      { type: 'script', id: 'ws_custom_1', name: '玩家自装工坊插件', enabled: true, data: { custom: true } },
    ],
    [`${prefix}dl_app_tavern_regexes_v2`]: [
      { scriptName: '火影内置正则A', findRegex: '/a/g', replaceString: 'b' },
      { scriptName: '玩家自定义正则', findRegex: '/x/g', replaceString: 'y' },
    ],
    // Unrelated default card key must never be touched
    dl_app_primary_wb_overrides: { 99: { content: 'douluo' } },
  });

  const stampRes = await migrateExtraBuiltinCardDataIfNeeded(store, metaV1, { regexNames: ['火影内置正则A'] });
  assert.equal(stampRes.migrated, false);
  assert.equal(stampRes.stamped, true);
  assert.equal(stampRes.toVersion, fp1);
  assert.equal(store.getSync(`${prefix}${BUILTIN_CARD_VERSION_KEY}`, null), fp1);
  assert.ok(store.mem.has(`${prefix}dl_app_wb_state:save_1`), 'first stamp must preserve wb_state');
  assert.ok(store.mem.has(`${prefix}dl_app_chat_wb:save_1`), 'first stamp must preserve chat_wb');
  assert.ok(store.mem.has(`${prefix}dl_app_primary_wb_overrides`), 'first stamp must preserve primary_wb_overrides');

  // Repeat with same version -> no-op
  const noopRes = await migrateExtraBuiltinCardDataIfNeeded(store, metaV1, { regexNames: ['火影内置正则A'] });
  assert.equal(noopRes.migrated, false);
  assert.equal(noopRes.stamped, false);

  // Real upgrade (fp1 -> fp2)
  const upRes = await migrateExtraBuiltinCardDataIfNeeded(store, metaV2, { regexNames: ['火影内置正则A'] });
  assert.equal(upRes.migrated, true);
  assert.equal(upRes.stamped, false);
  assert.equal(upRes.fromVersion, fp1);
  assert.equal(upRes.toVersion, fp2);
  assert.equal(store.getSync(`${prefix}${BUILTIN_CARD_VERSION_KEY}`, null), fp2);
  assert.equal(store.mem.has(`${prefix}dl_app_primary_wb_overrides`), false, 'stale primary_wb_overrides must be cleared');
  assert.ok(store.mem.has('dl_app_primary_wb_overrides'), 'douluo_default storage must remain untouched');
  assert.ok(store.mem.has(`${prefix}dl_app_wb_state:save_1`), 'user wb_state must remain preserved');

  // Check smart-pruned script trees: custom script kept + builtin user data preserved
  const nextTrees = store.getSync(`${prefix}dl_app_script_trees_v2`, []);
  const hudNode = nextTrees.find((n) => n.name === '火影状态栏');
  const customNode = nextTrees.find((n) => n.id === 'ws_custom_1');
  assert.ok(hudNode, 'fresh builtin script must be present');
  assert.equal(hudNode.data?.theme, 'dark', 'user data on builtin script must be preserved');
  assert.equal(hudNode.data?.userNote, 'keep');
  assert.ok(customNode, 'user/workshop custom script must be preserved');

  // Check smart-pruned regexes: builtin removed, user kept
  const nextRx = store.getSync(`${prefix}dl_app_tavern_regexes_v2`, []);
  assert.equal(nextRx.length, 1);
  assert.equal(nextRx[0].scriptName, '玩家自定义正则');
});
