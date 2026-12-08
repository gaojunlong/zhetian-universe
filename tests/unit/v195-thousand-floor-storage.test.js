import test from 'node:test';
import assert from 'node:assert/strict';

import {
  PersistentKvStore,
  CHAT_CHUNK_PREFIX,
} from '../../public/core/storage-idb.js';
import {
  ColdVariablesStore,
  MVU_HOT_WINDOW_FLOORS,
  MVU_CHECKPOINT_INTERVAL,
  isCheckpointFloor,
} from '../../public/core/chat-cold-store.js';
import {
  serializeSaveToStJsonlBlob,
  parseSaveBackup,
} from '../../public/core/save-codec.js';
import {
  buildFullBackupPayload,
  serializeBackupPayloadToBlob,
  restoreFullBackupPayload,
} from '../../public/core/full-backup.js';
import { listSavedChatIds } from '../../public/app/helpers.js';
import { TavernShimRuntime } from '../../public/shim/tavern-shim.js';
import { PresetEngine } from '../../public/shim/preset-engine.js';

// ---------- 完整支持 openCursor / IDBKeyRange / get / put / delete 的内存 IndexedDB 模拟器 ----------

function installMockIdbKeyRange() {
  if (typeof globalThis.IDBKeyRange !== 'undefined') return;
  globalThis.IDBKeyRange = {
    bound(lower, upper, lowerOpen = false, upperOpen = false) {
      return { _isRange: true, lower, upper, lowerOpen, upperOpen };
    },
  };
}

function keyMatchesRange(k, range) {
  if (!range || !range._isRange) return true;
  const s = String(k);
  if (range.lower !== undefined) {
    if (range.lowerOpen ? !(s > range.lower) : !(s >= range.lower)) return false;
  }
  if (range.upper !== undefined) {
    if (range.upperOpen ? !(s < range.upper) : !(s <= range.upper)) return false;
  }
  return true;
}

function createSimulatedIdbFactory() {
  installMockIdbKeyRange();
  const dbs = new Map();

  const cloneVal = (v) => (typeof structuredClone === 'function' ? structuredClone(v) : JSON.parse(JSON.stringify(v)));

  function makeDbHandle(dbEntry) {
    const handle = {
      name: dbEntry.name,
      get version() { return dbEntry.version; },
      onclose: null,
      onversionchange: null,
      get objectStoreNames() {
        const arr = Array.from(dbEntry.stores.keys());
        arr.contains = (n) => dbEntry.stores.has(n);
        return arr;
      },
      createObjectStore(sName, opts = {}) {
        const st = {
          name: sName,
          keyPath: opts?.keyPath ?? null,
          autoIncrement: Boolean(opts?.autoIncrement),
          data: new Map(),
          indexes: new Map(),
        };
        dbEntry.stores.set(sName, st);
        return makeStoreApi(st, null);
      },
      close() {},
      transaction(storeNames, _mode = 'readonly') {
        const names = Array.isArray(storeNames) ? storeNames : [storeNames];
        let pendingOps = 0;
        let finished = false;
        const tx = {
          error: null,
          oncomplete: null,
          onerror: null,
          onabort: null,
          _scheduleComplete() {
            if (finished) return;
            queueMicrotask(() => {
              if (!finished && pendingOps === 0) {
                finished = true;
                tx.oncomplete?.({ target: tx });
              }
            });
          },
          _trackOp(fn) {
            pendingOps += 1;
            queueMicrotask(() => {
              try {
                fn();
              } finally {
                pendingOps -= 1;
                tx._scheduleComplete();
              }
            });
          },
          objectStore(sName) {
            if (!names.includes(sName) || !dbEntry.stores.has(sName)) {
              throw new Error(`Store ${sName} not found in tx`);
            }
            return makeStoreApi(dbEntry.stores.get(sName), tx);
          },
        };
        tx._scheduleComplete();
        return tx;
      },
    };
    return handle;
  }

  function makeStoreApi(st, tx) {
    const indexNamesArr = Array.from(st.indexes.keys());
    indexNamesArr.contains = (n) => st.indexes.has(n);
    return {
      keyPath: st.keyPath,
      autoIncrement: st.autoIncrement,
      indexNames: indexNamesArr,
      createIndex(name, keyPath, opts = {}) {
        st.indexes.set(name, { name, keyPath, unique: Boolean(opts.unique), multiEntry: Boolean(opts.multiEntry) });
      },
      index(name) { return st.indexes.get(name); },
      get(key) {
        const req = { result: undefined, onsuccess: null, onerror: null };
        const run = () => {
          const hit = st.data.get(String(key));
          req.result = hit !== undefined ? cloneVal(hit) : undefined;
          req.onsuccess?.({ target: req });
        };
        if (tx) tx._trackOp(run);
        else queueMicrotask(run);
        return req;
      },
      getAllKeys() {
        const req = { result: [], onsuccess: null, onerror: null };
        const run = () => {
          req.result = Array.from(st.data.keys()).sort();
          req.onsuccess?.({ target: req });
        };
        if (tx) tx._trackOp(run);
        else queueMicrotask(run);
        return req;
      },
      put(val, outKey) {
        const req = { result: undefined, onsuccess: null, onerror: null };
        const k = st.keyPath != null ? String(val?.[st.keyPath]) : String(outKey);
        const cloned = cloneVal(val);
        const run = () => {
          st.data.set(k, cloned);
          req.result = k;
          req.onsuccess?.({ target: req });
        };
        if (tx) tx._trackOp(run);
        else queueMicrotask(run);
        return req;
      },
      delete(keyOrRange) {
        const req = { result: undefined, onsuccess: null, onerror: null };
        const run = () => {
          if (keyOrRange && keyOrRange._isRange) {
            for (const k of Array.from(st.data.keys())) {
              if (keyMatchesRange(k, keyOrRange)) st.data.delete(k);
            }
          } else {
            st.data.delete(String(keyOrRange));
          }
          req.onsuccess?.({ target: req });
        };
        if (tx) tx._trackOp(run);
        else queueMicrotask(run);
        return req;
      },
      openCursor(range) {
        const req = { result: null, onsuccess: null, onerror: null };
        const sortedKeys = Array.from(st.data.keys())
          .filter((k) => keyMatchesRange(k, range))
          .sort();
        let idx = 0;

        const step = () => {
          if (tx) pendingStep();
          else queueMicrotask(advance);
        };

        const advance = () => {
          while (idx < sortedKeys.length && !st.data.has(sortedKeys[idx])) {
            idx += 1;
          }
          if (idx >= sortedKeys.length) {
            req.result = null;
            req.onsuccess?.({ target: req });
            return;
          }
          const curKey = sortedKeys[idx];
          const curVal = cloneVal(st.data.get(curKey));
          const cursor = {
            key: curKey,
            value: curVal,
            delete() {
              st.data.delete(curKey);
            },
            continue() {
              idx += 1;
              step();
            },
          };
          req.result = cursor;
          req.onsuccess?.({ target: req });
        };

        const pendingStep = () => {
          tx._trackOp(advance);
        };

        step();
        return req;
      },
    };
  }

  return {
    _dbs: dbs,
    async databases() {
      return Array.from(dbs.values()).map((d) => ({ name: d.name, version: d.version }));
    },
    open(name, version) {
      const req = { result: null, error: null, transaction: null, onupgradeneeded: null, onsuccess: null, onerror: null };
      queueMicrotask(() => {
        let entry = dbs.get(name);
        const currentVer = entry ? entry.version : 0;
        const targetVer = version !== undefined ? Number(version) : (currentVer || 1);
        if (!entry) {
          entry = { name, version: targetVer, stores: new Map() };
          dbs.set(name, entry);
        }
        const handle = makeDbHandle(entry);
        req.result = handle;
        if (targetVer > currentVer) {
          entry.version = targetVer;
          req.onupgradeneeded?.({ target: req, oldVersion: currentVer, newVersion: targetVer });
        }
        queueMicrotask(() => req.onsuccess?.({ target: req }));
      });
      return req;
    },
  };
}

function makeStubRuntime({ cardId = 'zhetian_default', kvStoreRef, coldVarsStoreRef }) {
  const pe = new PresetEngine();
  pe._idbPut = async () => {};
  const wbStub = {
    setChatId() {},
    getWorldbookNames: () => ['douluo'],
    getGlobalWorldbookNames: () => [],
    getCharWorldbookNames: () => ({ primary: 'douluo', additional: [] }),
  };
  return new TavernShimRuntime({
    cardId,
    cardMeta: {
      cardId,
      name: '斗罗宇宙',
      first_mes: '欢迎来到斗罗大陆',
      alternate_greetings: [],
      scripts: [],
    },
    rawRegexes: [],
    worldbook: wbStub,
    presetEngine: pe,
    kvStoreRef,
    coldVarsStoreRef,
  });
}

function buildMvuFloor(idx) {
  const isUser = idx > 0 && idx % 2 === 1;
  if (isUser) {
    return {
      name: '你',
      is_user: true,
      is_system: false,
      mes: `第 ${idx} 层玩家指令：继续历练`,
      swipes: [`第 ${idx} 层玩家指令：继续历练`],
      swipe_id: 0,
      variables: [{}],
      extra: {},
    };
  }
  const gold = idx * 10;
  const hp = 1000 + idx;
  const patchJson = idx === 0
    ? ''
    : `\n<UpdateVariable>\n<JSONPatch>\n[{"op":"replace","path":"/主角/金币","value":${gold}},{"op":"replace","path":"/主角/生命","value":${hp}},{"op":"replace","path":"/世界/回合","value":${idx}}]\n</JSONPatch>\n</UpdateVariable>`;
  const body = `第 ${idx} 层星斗大森林剧情正文：魂力激荡，金币累计至 ${gold}。${patchJson}`;
  return {
    name: '斗罗宇宙',
    is_user: false,
    is_system: false,
    mes: body,
    swipes: [body],
    swipe_id: 0,
    variables: [{
      schema: 'mvu_v1',
      stat_data: {
        主角: { 姓名: '唐三', 等级: 30 + Math.floor(idx / 20), 生命: hp, 金币: gold },
        世界: { 回合: idx, 地点: '星斗大森林' },
        背包: [`魂骨碎片_${idx}`, `仙草_${idx % 7}`],
      },
    }],
    extra: {},
  };
}

test('v1.9.5 Phase 2 (1/4): Cold boot kvStore.init() loads 0 inactive chat payloads or chunks into RAM while indexing O(1) summaries', async () => {
  const idbFactory = createSimulatedIdbFactory();

  // Session 1: Seed 1,200-floor chunked save + 600-floor legacy monolithic save + normal config keys
  const writerKv = new PersistentKvStore({ indexedDBRef: idbFactory });
  const writerCold = new ColdVariablesStore({ indexedDBRef: idbFactory });
  await writerKv.init();

  writerKv.set('dl_app_extension_settings_v1', { auto_rewrite: { enabled: true } }, 0);
  // Seed legacy v1.9.4 monolithic 600-floor save directly into IDB
  const legacyFloors = Array.from({ length: 600 }, (_, i) => buildMvuFloor(i));
  await writerKv._putDb('card:builtin_guzhenren:dl_app_chat:save_legacy_600', {
    chat: legacyFloors,
    chatVariables: { 斗罗成就: { 解锁: { 初入蛊界: { 主角: '方源' } } } },
    chatMetadata: {},
    name: '蛊真人六百层旧档',
    updatedAt: 1700000500000,
  });

  // Seed 1,200-floor chunked save via TavernShimRuntime
  const rt1 = makeStubRuntime({ kvStoreRef: writerKv, coldVarsStoreRef: writerCold });
  await rt1.loadChatAsync('save_epic_1200', { name: '斗罗千层史诗档' });
  rt1.chat = Array.from({ length: 1200 }, (_, i) => buildMvuFloor(i));
  rt1.chatVariables = {
    ...(rt1.chat[1198].variables[0]),
    斗罗成就: { 解锁: { 千层斗罗: { 主角: '唐三' } } },
  };
  await rt1.saveChat({ immediate: true });
  await writerKv.flush();

  // Session 2: Fresh cold boot!
  const coldBootKv = new PersistentKvStore({ indexedDBRef: idbFactory });
  await coldBootKv.init();

  // Config keys ARE prewarmed
  assert.equal(coldBootKv.getSync('dl_app_extension_settings_v1')?.auto_rewrite?.enabled, true);

  // Neither the 600-floor legacy save nor the 1,200-floor chunked save nor any of the 24 chunks are in RAM cache!
  assert.equal(coldBootKv.cache.has('card:builtin_guzhenren:dl_app_chat:save_legacy_600'), false);
  assert.equal(coldBootKv.cache.has('dl_app_chat:save_epic_1200'), false);
  for (const k of coldBootKv.cache.keys()) {
    assert.equal(k.startsWith(CHAT_CHUNK_PREFIX), false, `chunk key ${k} must never enter cold-boot cache`);
  }
  assert.equal(coldBootKv._stats.coldInitIndexedChats, 2);
  assert.equal(coldBootKv._stats.coldInitSkippedChunks, 24);

  // O(1) synchronous summary queries work immediately without touching chunks!
  const epicSum = coldBootKv.getChatSummary('dl_app_chat:save_epic_1200');
  assert.equal(epicSum.name, '斗罗千层史诗档');
  assert.equal(epicSum.totalFloors, 1200);
  assert.ok(epicSum.preview.includes('第 1199 层'));
  assert.equal(epicSum.unlockedAchievements?.千层斗罗?.主角, '唐三');

  const legacySum = coldBootKv.getChatSummary('card:builtin_guzhenren:dl_app_chat:save_legacy_600');
  assert.equal(legacySum.name, '蛊真人六百层旧档');
  assert.equal(legacySum.totalFloors, 600);
  assert.equal(legacySum.unlockedAchievements?.初入蛊界?.主角, '方源');

  const listedIds = listSavedChatIds('builtin_guzhenren', coldBootKv);
  assert.deepEqual(listedIds, ['save_legacy_600']);
});

test('v1.9.5 Phase 2 (2/4): 1,200-floor incremental chunk dirty-tracking & MVU 30-floor hot window + 50-floor checkpoints', async () => {
  const idbFactory = createSimulatedIdbFactory();
  const kv = new PersistentKvStore({ indexedDBRef: idbFactory });
  const cold = new ColdVariablesStore({ indexedDBRef: idbFactory });
  await kv.init();

  const rt = makeStubRuntime({ kvStoreRef: kv, coldVarsStoreRef: cold });
  await rt.loadChatAsync('save_main');
  rt.chat = Array.from({ length: 1200 }, (_, i) => buildMvuFloor(i));
  rt.chatVariables = structuredClone(rt.chat[1198].variables[0]);
  await rt.saveChat({ immediate: true });

  assert.equal(rt._lastChunkWriteStats.totalChunks, 24);
  assert.equal(rt._lastChunkWriteStats.writtenChunks, 24);

  // Verify MVU memory footprint:
  // Hot window = [1170..1199] (even floors have stat_data = 15 floors)
  // Checkpoints < 1170: 0, 50, 100, ..., 1150 (all multiples of 50 are even = 24 checkpoints)
  // Total in-RAM stat_data objects across all 1,200 floors must be exactly 15 + 24 = 39 (down from 600 — 93.5% reduction!)
  let inRamStatDataCount = 0;
  for (let i = 0; i < rt.chat.length; i++) {
    const m = rt.chat[i];
    const hasStat = Boolean(m.variables?.[0]?.stat_data);
    if (hasStat) inRamStatDataCount += 1;

    if (i >= 1200 - MVU_HOT_WINDOW_FLOORS) {
      if (!m.is_user) {
        assert.equal(hasStat, true, `hot floor #${i} must keep full stat_data in RAM`);
        assert.equal(Boolean(m._varsCold), false);
      }
    } else if (isCheckpointFloor(i)) {
      assert.equal(hasStat, true, `checkpoint floor #${i} (every ${MVU_CHECKPOINT_INTERVAL}) must remain warm in RAM`);
      assert.equal(Boolean(m._varsCold), false);
    } else if (!m.is_user) {
      assert.equal(hasStat, false, `cold floor #${i} must offload stat_data from RAM`);
      assert.equal(m._varsCold, true);
      assert.deepEqual(m.variables, [{}], 'cold floor keeps valid empty-object array so sync readers never throw');
    }
  }
  assert.equal(inRamStatDataCount, 39);

  // Now advance 1 full turn (floor 1200 AI / user + floor 1201):
  const prevChunkWrites = kv._stats.chunkWrites;
  rt.chat.push(buildMvuFloor(1200));
  rt.chat.push(buildMvuFloor(1201));
  await rt.saveChat({ immediate: true });

  const deltaChunkWrites = kv._stats.chunkWrites - prevChunkWrites;
  // Out of 25 total chunks (1,202 floors), ONLY chunk 23 (where floor 1170 aged into cold store) and new tail chunk 24 are written!
  // Chunks 0..22 (floors 0..1149) incur ZERO writes!
  assert.equal(rt._lastChunkWriteStats.totalChunks, 25);
  assert.ok(deltaChunkWrites <= 2, `expected <= 2 dirty chunks written on turn 1201, got ${deltaChunkWrites}`);

  // Push floor 1202 (len=1203, ages out even floor 1172), then push user floor 1203 (len=1204, ages out odd user floor 1173):
  // When odd user floor 1173 ages out, chunk 23 is untouched and ONLY tail chunk 24 (1 single chunk out of 25!) is written!
  rt.chat.push(buildMvuFloor(1202));
  await rt.saveChat({ immediate: true });
  const prevChunkWrites2 = kv._stats.chunkWrites;
  rt.chat.push(buildMvuFloor(1203));
  await rt.saveChat({ immediate: true });
  assert.equal(kv._stats.chunkWrites - prevChunkWrites2, 1, 'pure tail append with no cold-slimmed floor must write exactly 1 chunk');
});

test('v1.9.5 Phase 2 (3/4): Rollback from floor 1,200 to cold floor 422 losslessly hydrates stat_data + Checkpoint replay safety net', async () => {
  const idbFactory = createSimulatedIdbFactory();
  const kv = new PersistentKvStore({ indexedDBRef: idbFactory });
  const cold = new ColdVariablesStore({ indexedDBRef: idbFactory });
  await kv.init();

  const rt = makeStubRuntime({ kvStoreRef: kv, coldVarsStoreRef: cold });
  await rt.loadChatAsync('save_rollback');
  rt.chat = Array.from({ length: 1200 }, (_, i) => buildMvuFloor(i));
  await rt.saveChat({ immediate: true });

  // Confirm floor 422 (422 % 50 !== 0) is currently cold-slimmed in RAM
  assert.equal(rt.chat[422]._varsCold, true);
  assert.equal(rt.chat[422].variables[0]?.stat_data, undefined);

  // Roll back to floor 422 (delete floors 423..1199)
  rt.chat.splice(423);
  await rt.onFloorsTruncated(423);
  await rt.saveChat({ immediate: true });

  // Hot window [393..422] must now be 100% hydrated from dl_chat_cold_vars_v1!
  assert.equal(rt.chat.length, 423);
  assert.equal(rt.chat[422]._varsCold, undefined);
  assert.equal(rt.chat[422].variables[0]?.stat_data?.世界?.回合, 422);
  assert.equal(rt.chat[422].variables[0]?.stat_data?.主角?.金币, 4220);
  assert.equal(rt.chat[404].variables[0]?.stat_data?.主角?.生命, 1404);

  // Orphan chunks 9..23 must have been purged from IDB!
  const remainingChunkKeys = await kv.exportAllEntriesAsync();
  assert.equal(remainingChunkKeys.has('dl_chat_chunk:dl_app_chat:save_rollback:8'), true);
  assert.equal(remainingChunkKeys.has('dl_chat_chunk:dl_app_chat:save_rollback:9'), false);
  assert.equal(remainingChunkKeys.has('dl_chat_chunk:dl_app_chat:save_rollback:23'), false);

  // Test Checkpoint Patch Replay Safety Net:
  // Suppose cold record for floor 304 was manually wiped from cold DB; Checkpoint 300 is warm in RAM!
  await cold.deleteFromFloorAsync('dl_app_chat:save_rollback', 301);
  assert.equal(rt.chat[304]._varsCold, true);
  await rt.hydrateFloorVariablesRange(304, 304);
  assert.equal(rt.chat[304]._varsCold, undefined);
  assert.equal(rt.chat[304].variables[0]?.stat_data?.世界?.回合, 304);
  assert.equal(rt.chat[304].variables[0]?.stat_data?.主角?.金币, 3040);
  assert.equal(rt.chat[304].variables[0]?.stat_data?.主角?.生命, 1304);
});

test('v1.9.5 Phase 2 (4/4): Legacy upgrade, streaming Blob .jsonl 1,200-floor roundtrip & full-machine backup restore', async () => {
  const idbFactory = createSimulatedIdbFactory();
  const kv = new PersistentKvStore({ indexedDBRef: idbFactory });
  const cold = new ColdVariablesStore({ indexedDBRef: idbFactory });
  await kv.init();

  // 1. Seed a legacy monolithic save in IDB and load via loadChatAsync -> upgrades cleanly to _chunkedV2
  await kv._putDb('dl_app_chat:legacy_mono', {
    chat: Array.from({ length: 120 }, (_, i) => buildMvuFloor(i)),
    chatVariables: { legacyFlag: true },
    chatMetadata: { note: 'from-v194' },
    name: '旧版整包档',
    updatedAt: 1700000999000,
  });

  const rt = makeStubRuntime({ kvStoreRef: kv, coldVarsStoreRef: cold });
  await rt.loadChatAsync('legacy_mono');
  assert.equal(rt.chat.length, 120);
  assert.equal(rt.chatVariables.legacyFlag, true);
  await rt.flushChatSave();

  const upgradedHeader = await kv.getRawAsync('dl_app_chat:legacy_mono');
  assert.equal(upgradedHeader._chunkedV2, true);
  assert.equal(upgradedHeader.totalFloors, 120);
  assert.equal(upgradedHeader.chunkCount, 3);
  assert.equal('chat' in upgradedHeader, false, 'upgraded header must not carry monolithic chat array');

  // 2. Build 1,200-floor save, switch away (evicting cache), export via serializeSaveToStJsonlBlob, and parse back
  await rt.loadChatAsync('epic_export');
  rt.chat = Array.from({ length: 1200 }, (_, i) => buildMvuFloor(i));
  rt.chatVariables = { route: 'PERFECT_1200' };
  await rt.saveChat({ immediate: true });

  // Switch back to legacy_mono to verify inactive save export works from cold storage + chunks!
  await rt.loadChatAsync('legacy_mono');
  assert.equal(kv.cache.has('dl_app_chat:epic_export'), false);

  const hydrated = await rt.getHydratedChatRecord('epic_export');
  assert.equal(hydrated.chat.length, 1200);
  // Cold intermediate floor 734 & hot floor 1198 must BOTH have full stat_data hydrated!
  assert.equal(hydrated.chat[734].variables[0]?.stat_data?.主角?.金币, 7340);
  assert.equal(hydrated.chat[1198].variables[0]?.stat_data?.主角?.金币, 11980);

  const jsonlBlob = serializeSaveToStJsonlBlob({
    chat: hydrated.chat,
    chatVariables: hydrated.chatVariables,
    chatMetadata: hydrated.chatMetadata,
    userName: '你',
    charName: '斗罗宇宙',
  });
  assert.ok(jsonlBlob.size > 100000);
  const parsedExport = parseSaveBackup(await jsonlBlob.text());
  assert.equal(parsedExport.chat.length, 1200);
  assert.equal(parsedExport.chatVariables.route, 'PERFECT_1200');
  assert.equal(parsedExport.chat[734].variables[0]?.stat_data?.主角?.金币, 7340);
  assert.equal(parsedExport.chat[1198].variables[0]?.stat_data?.主角?.金币, 11980);

  // 3. Full-machine backup & restore to a brand-new device IDB
  const fakeLs = {
    _m: new Map([['dl_app_active_card_id', 'zhetian_default']]),
    get length() { return this._m.size; },
    key(i) { return Array.from(this._m.keys())[i] ?? null; },
    getItem(k) { return this._m.has(k) ? this._m.get(k) : null; },
    setItem(k, v) { this._m.set(k, String(v)); },
    removeItem(k) { this._m.delete(k); },
  };
  const backupPayload = await buildFullBackupPayload({
    kvStore: kv,
    localStorageRef: fakeLs,
    indexedDBRef: idbFactory,
  });
  assert.ok(backupPayload.stats.coldVarsCount > 500, 'dl_chat_cold_vars_v1 records must be included in full backup');
  const backupBlob = serializeBackupPayloadToBlob(backupPayload);
  const restoredJson = JSON.parse(await backupBlob.text());

  const newDeviceIdb = createSimulatedIdbFactory();
  const newDeviceKv = new PersistentKvStore({ indexedDBRef: newDeviceIdb });
  const newDeviceCold = new ColdVariablesStore({ indexedDBRef: newDeviceIdb });
  await newDeviceKv.init();

  const newDeviceLs = {
    _m: new Map(),
    get length() { return this._m.size; },
    key(i) { return Array.from(this._m.keys())[i] ?? null; },
    getItem(k) { return this._m.has(k) ? this._m.get(k) : null; },
    setItem(k, v) { this._m.set(k, String(v)); },
    removeItem(k) { this._m.delete(k); },
  };

  await restoreFullBackupPayload(restoredJson, {
    kvStore: newDeviceKv,
    localStorageRef: newDeviceLs,
    indexedDBRef: newDeviceIdb,
  });

  const newDeviceRt = makeStubRuntime({ kvStoreRef: newDeviceKv, coldVarsStoreRef: newDeviceCold });
  await newDeviceRt.loadChatAsync('epic_export');
  assert.equal(newDeviceRt.chat.length, 1200);
  assert.equal(newDeviceRt.chatVariables.route, 'PERFECT_1200');
  // Roll back on the restored device to cold floor 618 and verify cold DB restored losslessly!
  newDeviceRt.chat.splice(619);
  await newDeviceRt.onFloorsTruncated(619);
  assert.equal(newDeviceRt.chat[618].variables[0]?.stat_data?.主角?.金币, 6180);
});
