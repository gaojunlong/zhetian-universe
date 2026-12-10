import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

import {
  CardManager,
  CARD_PAYLOAD_PREFIX,
  BUNDLED_EXTRA_CARDS,
  BUNDLED_ZHETIAN_CARD_ID,
  getBundledExtraCard,
} from '../../public/core/card-manager.js?v=1.0.6';
import { CARD_IMPORT_ENABLED } from '../../public/ui/card-modal.js?v=1.0.6';
import { KNOWN_PLUGIN_IDB_NAMES } from '../../public/core/full-backup.js?v=1.0.6';
import { TavernShimRuntime } from '../../public/shim/tavern-shim.js?v=1.0.6';
import {
  ZHETIAN_UI_PREFS_KEY,
  ZHETIAN_MVU_UPDATE_ENDED_EVENT,
  ensureZhetianMobilePrefs,
  prepareZhetianCrossEraTransition,
  mergeZhetianEntryList,
  compactZhetianStatData,
  removeCharacterFromZhetianStat,
  deleteZhetianRosterCharacter,
  matchZhetianChapterEntry,
  enhanceZhetianRosterDelete,
  enhanceZhetianStoryWindowPreview,
  classifyZhetianBagItem,
  enhanceZhetianBagCategories,
  initZhetianAppCompat,
  closeTopZhetianLayer,
} from '../../public/compat/zhetian-app-compat.js?v=1.0.6';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '../..');
const ZT_DIR = path.join(ROOT, 'public/data');

function createFakeStorage() {
  const map = new Map();
  return {
    getItem: (k) => (map.has(k) ? map.get(k) : null),
    setItem: (k, v) => { map.set(k, String(v)); },
    removeItem: (k) => { map.delete(k); },
    clear: () => { map.clear(); },
    _map: map,
  };
}

function matchSimpleSelector(el, sel) {
  let rest = sel.trim();
  if (!rest) return false;
  const tagMatch = /^[a-zA-Z0-9_-]+/.exec(rest);
  if (tagMatch) {
    if (el.tagName !== tagMatch[0].toUpperCase()) return false;
    rest = rest.slice(tagMatch[0].length);
  }
  const tokenRe = /#([a-zA-Z0-9_-]+)|\.([a-zA-Z0-9_-]+)|:not\(\.([a-zA-Z0-9_-]+)\)|\[([a-zA-Z0-9_-]+)(?:(\*?=)"([^"]*)")?\]/g;
  let m;
  let consumed = 0;
  while ((m = tokenRe.exec(rest)) !== null) {
    consumed += m[0].length;
    if (m[1]) {
      if (el.id !== m[1]) return false;
    } else if (m[2]) {
      if (!el.classList.contains(m[2])) return false;
    } else if (m[3]) {
      if (el.classList.contains(m[3])) return false;
    } else if (m[4]) {
      const attrVal = el.getAttribute(m[4]);
      if (m[5] === '=') {
        if (attrVal !== m[6]) return false;
      } else if (m[5] === '*=') {
        if (attrVal == null || !attrVal.includes(m[6])) return false;
      } else if (!el.hasAttribute(m[4])) {
        return false;
      }
    }
  }
  return consumed === rest.length;
}

function createMockElement(tagName, { id = '', classes = [] } = {}) {
  const attrMap = new Map();
  if (id) attrMap.set('id', id);
  const classSet = new Set(classes);
  const children = [];
  const listeners = new Map();
  const el = {
    tagName: String(tagName || 'div').toUpperCase(),
    id,
    hidden: false,
    open: false,
    isConnected: true,
    style: {},
    children,
    parentNode: null,
    ownerDocument: null,
    classList: {
      add: (...cs) => cs.forEach((c) => classSet.add(c)),
      remove: (...cs) => cs.forEach((c) => classSet.delete(c)),
      contains: (c) => classSet.has(c),
    },
    getAttribute: (k) => (attrMap.has(k) ? attrMap.get(k) : null),
    setAttribute: (k, v) => {
      attrMap.set(k, String(v));
      if (k === 'id') el.id = String(v);
    },
    removeAttribute: (k) => { attrMap.delete(k); },
    hasAttribute: (k) => attrMap.has(k),
    appendChild(child) {
      child.parentNode = el;
      child.ownerDocument = el.ownerDocument;
      children.push(child);
      return child;
    },
    remove() {
      if (el.parentNode) {
        const idx = el.parentNode.children.indexOf(el);
        if (idx >= 0) el.parentNode.children.splice(idx, 1);
        el.parentNode = null;
      }
    },
    addEventListener(type, fn) {
      if (!listeners.has(type)) listeners.set(type, []);
      listeners.get(type).push(fn);
    },
    dispatchEvent(ev) {
      for (const fn of [...(listeners.get(ev.type) || [])]) {
        fn(ev);
      }
      return true;
    },
    click() {
      if (typeof el.onclick === 'function') el.onclick();
      el.dispatchEvent({ type: 'click', target: el });
    },
    matches(selector) {
      return selector
        .split(',')
        .map((s) => s.trim())
        .filter(Boolean)
        .some((part) => {
          const steps = part.split(/\s+/).filter(Boolean);
          let cur = el;
          for (let i = steps.length - 1; i >= 0; i--) {
            if (!cur) return false;
            if (i === steps.length - 1) {
              if (!matchSimpleSelector(cur, steps[i])) return false;
              cur = cur.parentNode;
            } else {
              while (cur && !matchSimpleSelector(cur, steps[i])) cur = cur.parentNode;
              if (!cur) return false;
              cur = cur.parentNode;
            }
          }
          return true;
        });
    },
    querySelectorAll(selector) {
      const out = [];
      const walk = (node) => {
        for (const child of node.children || []) {
          if (child.matches(selector)) out.push(child);
          walk(child);
        }
      };
      walk(el);
      return out;
    },
    querySelector(selector) {
      return el.querySelectorAll(selector)[0] || null;
    },
  };
  return el;
}

function createMockDocument(win = {}) {
  const body = createMockElement('body');
  const doc = {
    defaultView: win,
    body,
    createElement(tag) {
      const el = createMockElement(tag);
      el.ownerDocument = doc;
      return el;
    },
    getElementById(id) {
      const walk = (node) => {
        if (node.id === id) return node;
        for (const c of node.children || []) {
          const hit = walk(c);
          if (hit) return hit;
        }
        return null;
      };
      return walk(body);
    },
    querySelectorAll(selector) {
      return body.querySelectorAll(selector);
    },
    querySelector(selector) {
      return body.querySelector(selector);
    },
  };
  body.ownerDocument = doc;
  win.document = doc;
  return doc;
}

test('Case 1: Standalone Zhetian Universe registers zhetian_default as sole default card, blocks deleteCard, isolates package/port/OTA, and registers Zhetian IDBs', () => {
  assert.equal(BUNDLED_ZHETIAN_CARD_ID, 'zhetian_default');
  assert.equal(BUNDLED_EXTRA_CARDS.length, 0, 'Standalone Zhetian build must contain zero extra bundled cards');
  assert.equal(CARD_IMPORT_ENABLED, false, 'App must keep manual card import UI disabled');

  const manifest = fs.readFileSync(path.join(ROOT, 'android-native/AndroidManifest.xml'), 'utf-8');
  assert.ok(manifest.includes('package="com.zhetian.universe.app"'), 'AndroidManifest must use com.zhetian.universe.app');
  const serverJava = fs.readFileSync(path.join(ROOT, 'android-native/src/com/zhetian/universe/app/LocalAssetServer.java'), 'utf-8');
  assert.ok(serverJava.includes('PREFERRED_PORT = 18925;'), 'LocalAssetServer must bind exclusive port 18925');
  const otaJava = fs.readFileSync(path.join(ROOT, 'android-native/src/com/zhetian/universe/app/OtaUpdateManager.java'), 'utf-8');
  assert.ok(otaJava.includes('DEFAULT_BASE_URL = "https://gaojunlong.github.io/zhetian-universe/ota/";'), 'OtaUpdateManager must point to standalone GitHub Pages OTA URL');

  for (const dbName of ['zt_custom_avatars_v1', 'zt_dao_archives_v1', 'zt_local_art_packages_v1']) {
    assert.ok(KNOWN_PLUGIN_IDB_NAMES.includes(dbName), `full-backup KNOWN_PLUGIN_IDB_NAMES must include ${dbName}`);
  }

  const mem = new Map([
    [`${CARD_PAYLOAD_PREFIX}${BUNDLED_ZHETIAN_CARD_ID}`, { name: '遮天宇宙' }],
    [`dl_app_chat:save_default`, { chat: [{ mes: '遮天存档' }] }],
  ]);
  const fakeStore = {
    getSync: (k, d) => (mem.has(k) ? mem.get(k) : d),
    set: (k, v) => mem.set(k, v),
    remove: (k) => mem.delete(k),
    keysWithPrefix: (p) => [...mem.keys()].filter((k) => k.startsWith(p)),
    deletePrefixAsync: () => {},
  };
  const cm = new CardManager(fakeStore);
  cm.setActiveCardId(BUNDLED_ZHETIAN_CARD_ID);
  assert.equal(cm.deleteCard(BUNDLED_ZHETIAN_CARD_ID), false, 'deleteCard must refuse deleting zhetian_default');
});

test('Case 2: Zhetian Universe (builtin_zhetian) unpacked assets are complete: 6400 wb entries in 128 chunks, 4 regexes, 9 offline scripts, zero jsDelivr CDN', () => {
  const cardMeta = JSON.parse(fs.readFileSync(path.join(ZT_DIR, 'card_meta.json'), 'utf-8'));
  const wbMeta = JSON.parse(fs.readFileSync(path.join(ZT_DIR, 'wb_meta.json'), 'utf-8'));
  const regexes = JSON.parse(fs.readFileSync(path.join(ZT_DIR, 'regex_scripts.json'), 'utf-8'));

  assert.equal(cardMeta.cardId, BUNDLED_ZHETIAN_CARD_ID);
  assert.equal(cardMeta.name, '遮天宇宙');
  assert.equal(cardMeta.first_mes, '<五色祭坛开局>');
  assert.equal(cardMeta.alternate_greetings.length, 9);
  assert.equal(cardMeta.worldbookCount, 6400);
  assert.equal(wbMeta.count, 6400);
  assert.equal(wbMeta.entries.length, 6400);
  assert.equal(regexes.length, 4);
  assert.equal(cardMeta.scripts.length, 9);
  assert.equal(cardMeta.scripts[0].name, 'mvu');
  assert.equal(cardMeta.scripts[1].enabled, false, 'mvu（全球备用） fallback script must remain disabled');

  const chunkFiles = fs.readdirSync(path.join(ZT_DIR, 'wb_chunks')).filter((f) => f.endsWith('.json'));
  assert.equal(chunkFiles.length, 128);

  let totalChunkEntries = 0;
  for (const cf of chunkFiles) {
    const chunkObj = JSON.parse(fs.readFileSync(path.join(ZT_DIR, 'wb_chunks', cf), 'utf-8'));
    totalChunkEntries += Object.keys(chunkObj).length;
  }
  assert.equal(totalChunkEntries, 6400, 'all 128 wb_chunks must contain 6400 entries in total');

  for (let i = 0; i < 9; i++) {
    const expectedFile = `data/scripts/z0${i}.js`;
    assert.equal(cardMeta.scripts[i].file, expectedFile, `script #${i} must map to ${expectedFile}`);
    const abs = path.join(ROOT, 'public', expectedFile);
    assert.ok(fs.existsSync(abs), `missing zhetian script ${expectedFile}`);
    execFileSync(process.execPath, ['--check', abs], { stdio: 'pipe' });
    const src = fs.readFileSync(abs, 'utf-8');
    assert.equal(src.includes('jsdelivr.net'), false, `${expectedFile} must not retain remote jsdelivr.net URL`);
    assert.equal(src.includes('fonts.googleapis.com'), false, `${expectedFile} must not load Google Fonts`);
  }

  const z00 = fs.readFileSync(path.join(ZT_DIR, 'scripts/z00.js'), 'utf-8');
  const z03 = fs.readFileSync(path.join(ZT_DIR, 'scripts/z03.js'), 'utf-8');
  assert.ok(z00.includes('../../vendor/mvu-bundle.js'), 'z00.js must point to local ../../vendor/mvu-bundle.js');
  assert.ok(z03.includes('../../vendor/mvu_zod.js'), 'z03.js must point to local ../../vendor/mvu_zod.js');
});

test('Case 3: Zhetian ZOD v4 schema (z03.js) mounts cleanly, registers MVU schema, and safeParse({}) succeeds', async () => {
  const zMod = await import('../../public/vendor/zod-v4.mjs');
  const z = zMod.z || zMod.default;
  const z03Mod = await import('../../public/data/scripts/z03.js');

  let capturedSchema = null;
  const fakeWin = {
    addEventListener() {},
    removeEventListener() {},
    setInterval: () => 1,
    clearInterval() {},
  };
  const host = z03Mod.mountZod(fakeWin, {
    zod: z,
    registrar: async () => (schema) => {
      capturedSchema = schema;
    },
  });
  await host.ready;
  assert.ok(capturedSchema, 'z03.js mountZod must invoke registerMvuSchema with a valid Zod schema');
  const parsed = capturedSchema.safeParse({});
  assert.equal(parsed.success, true, `z03.js Schema.safeParse({}) must succeed`);
  assert.equal(typeof parsed.data, 'object');
  assert.ok(parsed.data !== null);
});

test('Case 4: TavernShimRuntime self-heals all 8 enabled Zhetian core scripts while keeping fallback mvu disabled, and skips Douluo repair', async () => {
  const enabledCoreNames = [
    'mvu',
    '遮天扩展包',
    '遮天宇宙ZOD',
    '遮天剧情窗口',
    '遮天头像',
    '遮天开局',
    '遮天楼层',
    '遮天道卷状态栏',
  ];
  const cardMeta = JSON.parse(fs.readFileSync(path.join(ZT_DIR, 'card_meta.json'), 'utf-8'));

  const shim = new TavernShimRuntime({
    cardId: BUNDLED_ZHETIAN_CARD_ID,
    cardMeta,
    rawRegexes: [],
    worldbook: { getCharWorldbookNames: () => ({ primary: '遮天宇宙_best 0.95', additional: [] }), getWorldbookNames: () => ['遮天宇宙_best 0.95'] },
    presetEngine: { options: {}, getLoadedPresetName: () => '默认预设' },
    onRenderChat: () => {},
  });
  const memStore = new Map();
  shim._loadJSON = (k, fallback) => (memStore.has(k) ? memStore.get(k) : fallback);
  shim._saveJSON = (k, v) => memStore.set(k, v);

  shim.scriptTrees = cardMeta.scripts.map((sc) => ({
    id: sc.id,
    name: sc.name,
    enabled: false,
  }));
  shim.disabledCardScripts = new Set([...enabledCoreNames, 'mvu（全球备用）']);
  shim._healBuiltinScriptEnabledState();

  for (const name of enabledCoreNames) {
    const node = shim.scriptTrees.find((n) => n.name === name);
    assert.equal(node?.enabled, true, `${name} must be self-healed to enabled=true`);
    assert.equal(shim.disabledCardScripts.has(name), false, `${name} must be removed from disabledCardScripts`);
  }
  const fallbackNode = shim.scriptTrees.find((n) => n.name === 'mvu（全球备用）');
  assert.equal(fallbackNode?.enabled, false, 'mvu（全球备用） must stay disabled');

  const rep = await shim.repairDouluoChatStateIfDamaged();
  assert.equal(rep.repaired, false, 'Douluo repair must not trigger on Zhetian card');
});

test('Case 5: zhetian-app-compat mobile motion preset, 6-step top-down back-stack (incl. sublayer & tianshu), and static wiring in app.js / mobile-compat.css', () => {
  const storage = createFakeStorage();
  const mobileWin = {
    innerWidth: 390,
    navigator: { userAgent: 'Mozilla/5.0 (Linux; Android 14; Mobile)' },
    localStorage: storage,
  };
  const cleanup = initZhetianAppCompat({ win: mobileWin });
  try {
    assert.deepEqual(JSON.parse(storage.getItem(ZHETIAN_UI_PREFS_KEY)), { motion: 'reduced' });
    storage.setItem(ZHETIAN_UI_PREFS_KEY, JSON.stringify({ motion: 'off', skin: 'baiyi' }));
    assert.equal(ensureZhetianMobilePrefs(mobileWin), false, 'must respect user custom motion preference');
    assert.deepEqual(JSON.parse(storage.getItem(ZHETIAN_UI_PREFS_KEY)), { motion: 'off', skin: 'baiyi' });
  } finally {
    cleanup();
  }

  const closedOrder = [];
  const fakeWin = {
    ZTStatusBar: {
      close: () => {
        barLayer.classList.remove('zt-open');
        closedOrder.push('6:statusbar');
      },
    },
  };
  const doc = createMockDocument(fakeWin);

  // Level 1: #zt-avatar-crop-modal
  const avModal = doc.createElement('div');
  avModal.setAttribute('id', 'zt-avatar-crop-modal');
  const avClose = doc.createElement('button');
  avClose.classList.add('zt-avm-close');
  avClose.onclick = () => {
    avModal.remove();
    closedOrder.push('1:avatar');
  };
  avModal.appendChild(avClose);
  doc.body.appendChild(avModal);

  // Level 2: dialog.zt-story-diagnostics[open]
  const diagDlg = doc.createElement('dialog');
  diagDlg.classList.add('zt-story-diagnostics');
  diagDlg.open = true;
  diagDlg.setAttribute('open', '');
  diagDlg.close = () => {
    diagDlg.open = false;
    diagDlg.removeAttribute('open');
    closedOrder.push('2:storywindow');
  };
  doc.body.appendChild(diagDlg);

  // Level 3a & 3b: #zt-opening-root.is-open with inner .zt-op-layer
  const opRoot = doc.createElement('div');
  opRoot.setAttribute('id', 'zt-opening-root');
  opRoot.classList.add('is-open');
  const opSubLayer = doc.createElement('div');
  opSubLayer.classList.add('zt-op-layer');
  opSubLayer.__cancel = () => {
    opSubLayer.remove();
    closedOrder.push('3:opening_sublayer');
  };
  opRoot.appendChild(opSubLayer);
  opRoot.addEventListener('keydown', (ev) => {
    if (ev.key === 'Escape') {
      opRoot.classList.remove('is-open');
      closedOrder.push('4:opening_main');
    }
  });
  doc.body.appendChild(opRoot);

  // Level 4 & 5: #zt-root.zt-layer.zt-open with .zt-tianshu-wrap.zt-open
  const barLayer = doc.createElement('div');
  barLayer.setAttribute('id', 'zt-root');
  barLayer.classList.add('zt-sb', 'zt-layer', 'zt-open');
  const tianshuWrap = doc.createElement('div');
  tianshuWrap.classList.add('zt-tianshu-wrap', 'zt-open');
  const tianshuMask = doc.createElement('div');
  tianshuMask.classList.add('zt-tianshu-mask');
  tianshuMask.onclick = () => {
    tianshuWrap.classList.remove('zt-open');
    closedOrder.push('5:tianshu');
  };
  tianshuWrap.appendChild(tianshuMask);
  barLayer.appendChild(tianshuWrap);
  doc.body.appendChild(barLayer);

  assert.equal(closeTopZhetianLayer(doc), true);
  assert.equal(closeTopZhetianLayer(doc), true);
  assert.equal(closeTopZhetianLayer(doc), true);
  assert.equal(closeTopZhetianLayer(doc), true);
  assert.equal(closeTopZhetianLayer(doc), true);
  assert.equal(closeTopZhetianLayer(doc), true);
  assert.equal(closeTopZhetianLayer(doc), false, 'returns false when no Zhetian layer remains open');
  assert.deepEqual(closedOrder, [
    '1:avatar',
    '2:storywindow',
    '3:opening_sublayer',
    '4:opening_main',
    '5:tianshu',
    '6:statusbar',
  ]);

  const appJs = fs.readFileSync(path.join(ROOT, 'public/app.js'), 'utf-8');
  assert.ok(appJs.includes('zhetian-app-compat.js'), 'app.js must import zhetian-app-compat.js');
  assert.ok(appJs.includes('initZhetianAppCompat({ bus })'), 'app.js must invoke initZhetianAppCompat({ bus })');
  assert.ok(appJs.includes('closeTopZhetianLayer(document)'), 'app.js onBack must invoke closeTopZhetianLayer(document)');
  for (const btnName of ['天机道卷', '剧情窗口', '头像工坊', '重新开局', '重绘楼层']) {
    assert.ok(appJs.includes(`'${btnName}'`), `app.js quick-bar preferredBuiltinOrder must expose ${btnName}`);
  }

  const mobileCss = fs.readFileSync(path.join(ROOT, 'public/styles/mobile-compat.css'), 'utf-8');
  for (const token of [
    '[data-zt-opening="1"]',
    '.zt-op-host',
    '.zt-altar-cover',
    '#zt-dock-root',
    '#zt-avatar-crop-modal',
    '.zt-story-diagnostics',
    '#zt-opening-root',
    '#zt-root.zt-layer',
    'data-zt-skin="zhuofeng"',
    'data-zt-skin="baiyi"',
  ]) {
    assert.ok(mobileCss.includes(token), `mobile-compat.css must include Zhetian rule token: ${token}`);
  }
});

test('Case 6: initZhetianAppCompat bridges 重新开局 and 重绘楼层 quick-bar buttons to ZTOpening.open("wizard") and ZTFloor.renderAll()', () => {
  const listeners = new Map();
  const fakeBus = {
    on(ev, fn) {
      if (!listeners.has(ev)) listeners.set(ev, []);
      listeners.get(ev).push(fn);
      return { stop: () => listeners.set(ev, (listeners.get(ev) || []).filter((f) => f !== fn)) };
    },
    emit(ev) {
      for (const fn of [...(listeners.get(ev) || [])]) fn();
    },
  };
  const calls = [];
  const fakeWin = {
    ZTOpening: {
      mount: () => calls.push('mount'),
      rescan: () => calls.push('rescan'),
      open: (kind) => calls.push(`open:${kind}`),
    },
    ZTFloor: {
      renderAll: () => calls.push('renderAll'),
    },
    toastr: {
      info: (msg) => calls.push(`toast:${msg}`),
    },
  };
  const doc = createMockDocument(fakeWin);
  const cleanup = initZhetianAppCompat({ win: fakeWin, doc, bus: fakeBus });
  try {
    fakeBus.emit('dl_script_btn:重新开局');
    fakeBus.emit('dl_script_btn:重绘楼层');
    assert.deepEqual(calls, ['mount', 'rescan', 'open:wizard', 'renderAll', 'toast:已重新绘制遮天楼层']);
  } finally {
    cleanup();
  }
});

test('Case 7: prepareZhetianCrossEraTransition lets E0->E1 seal_cross_era pass z03.js consumeTicket & engine.guard even with 太古天命神源母石 and no prior ticket', async () => {
  const zMod = await import('../../public/vendor/zod-v4.mjs');
  const z = zMod.z || zMod.default;
  const z03Mod = await import('../../public/data/scripts/z03.js');
  const engine = z03Mod.createEngine(z, z03Mod.tables);

  const beforeStat = engine.schema.parse({
    时空: { 当前纪元ID: 'E0', 当前章号: 'DL-S07' },
    主角: {
      姓名: '白战',
      行囊重宝: {
        太古天命神源母石: { 名称: '太古天命神源母石', 数量: 1 },
      },
    },
    命数: { 首楼已钤印: true },
  });
  const nextStat = structuredClone(beforeStat);
  nextStat.时空.当前纪元ID = 'E1';
  nextStat.时空.当前章号 = 'XG-S01';
  nextStat.主角.修行.跨纪元入局方式 = '自封仙源跨世';

  const fakeWin = {
    getCurrentChatId: () => 'save_zhetian_1',
    SillyTavern: { getContext: () => ({ chatId: 'save_zhetian_1', chat: [] }) },
  };
  const beforeVars = { stat_data: beforeStat };
  const nextVars = { stat_data: nextStat };

  assert.equal(prepareZhetianCrossEraTransition(nextVars, beforeVars, fakeWin), true);
  assert.equal(fakeWin.__ZT_PASS_TICKET__?.kind, 'seal_cross_era');
  assert.equal(beforeVars.stat_data.主角.行囊重宝['封身仙源']?.数量, 1);

  const ticket = z03Mod.consumeTicket(
    fakeWin,
    Date.now(),
    { chatId: 'save_zhetian_1', id: 5, userId: 4, userText: '沉睡到仙古时代苏醒' },
    beforeVars.stat_data,
    nextVars.stat_data
  );
  assert.equal(ticket, 'seal_cross_era', 'z03.js consumeTicket must accept auto-minted cross-era pass');

  const guarded = engine.guard(nextVars.stat_data, beforeVars.stat_data, { ticket });
  assert.equal(guarded.时空.当前纪元ID, 'E1', 'engine.guard must advance era to E1 without rolling back');
  assert.equal(guarded.时空.当前章号, 'XG-S01');
  assert.equal(guarded.主角.修行.跨纪元入局方式, '自封仙源跨世');
  assert.equal(guarded.主角.行囊重宝['太古天命神源母石']?.数量, 1, 'original item must remain intact');
  assert.equal(guarded.主角.行囊重宝['封身仙源'], undefined, 'temporary alias must be consumed cleanly');
  assert.equal(ZHETIAN_MVU_UPDATE_ENDED_EVENT, 'mag_variable_update_ended');
});

test('Case 8: mergeZhetianEntryList & compactZhetianStatData merge same-origin scriptures/arts while preserving unrelated items and protected tokens', () => {
  assert.deepEqual(
    mergeZhetianEntryList(['《原始真解 初》', '《原始真解 中》', '《原始真解 高》']),
    ['《原始真解（初·中·高）》']
  );
  assert.deepEqual(
    mergeZhetianEntryList(['《原始真解（初·中）》', '《原始真解 高》', '道经·轮海卷', '道经·道宫卷']),
    ['《原始真解（初·中·高）》', '道经（轮海卷·道宫卷）']
  );
  assert.deepEqual(
    mergeZhetianEntryList(['道经·轮海卷', '西皇经·道宫卷', '八禁', '驻足神禁']),
    ['道经·轮海卷', '西皇经·道宫卷', '八禁', '驻足神禁']
  );

  const vars = {
    stat_data: {
      主角: {
        主修经文: ['《原始真解 初》', '《原始真解 中》', '《原始真解 高》', '不灭经'],
        掌握秘术与宝术: ['鲲鹏宝术·初窥', '鲲鹏宝术·大成', '驻足神禁'],
      },
    },
  };
  assert.equal(compactZhetianStatData(vars), true);
  assert.deepEqual(vars.stat_data.主角.主修经文, ['《原始真解（初·中·高）》', '不灭经']);
  assert.deepEqual(vars.stat_data.主角.掌握秘术与宝术, ['鲲鹏宝术（初窥·大成）', '驻足神禁']);
  assert.equal(compactZhetianStatData(vars), false, 'second pass must be idempotent');

  // Verify long-session pruning for rumors (max 10), mails (max 20, keeping all unread), and ripples (max 12)
  const bloatVars = {
    stat_data: {
      势力与大世: {
        近期星空与平台传闻: [
          ...Array.from({ length: 14 }, (_, i) => `传闻-${i + 1}`),
          '传闻-14',
        ],
      },
      神念传书: [
        { 发信人: '老友A', 标题: '未读急信', 内容: '速来相见', 已读: false },
        ...Array.from({ length: 24 }, (_, i) => ({
          发信人: `路人${i}`,
          标题: `旧信${i}`,
          内容: `内容${i}`,
          已读: true,
        })),
      ],
      因果: {
        酝酿余波: Array.from({ length: 15 }, (_, i) => ({ id: `RP-${i + 1}`, 摘要: `余波${i + 1}` })),
      },
    },
  };
  assert.equal(compactZhetianStatData(bloatVars), true);
  assert.equal(bloatVars.stat_data.势力与大世.近期星空与平台传闻.length, 10);
  assert.equal(bloatVars.stat_data.势力与大世.近期星空与平台传闻[0], '传闻-5');
  assert.equal(bloatVars.stat_data.势力与大世.近期星空与平台传闻[9], '传闻-14');
  assert.equal(bloatVars.stat_data.神念传书.length, 20);
  assert.equal(bloatVars.stat_data.神念传书[0].标题, '未读急信', 'unread mail must never be pruned');
  assert.equal(bloatVars.stat_data.因果.酝酿余波.length, 12);
  assert.equal(bloatVars.stat_data.因果.酝酿余波[0].id, 'RP-4');
  assert.equal(compactZhetianStatData(bloatVars), false, 'bloat compaction must be idempotent');

  // Verify zero-qty non-unique bag cleanup & placeholder injury scrubbing (keeping unique itemId intact)
  const cleanVars = {
    stat_data: {
      主角: {
        行囊重宝: {
          疗伤小丹: { itemId: '', 品阶: '凡', 形态: '消耗品', 数量: 0 },
          绿铜块: { itemId: 'ZT-ITEM-02', 品阶: '仙珍', 形态: '残片', 数量: 0 },
          源石块: { itemId: '', 品阶: '凡', 形态: '消耗品', 数量: 3 },
        },
        资源状态: {
          神力或精气: 90,
          道伤与负面状态: ['暂无道伤', '无', '轻度雷劫反噬', '轻度雷劫反噬', '已痊愈'],
        },
      },
    },
  };
  assert.equal(compactZhetianStatData(cleanVars), true);
  assert.equal(cleanVars.stat_data.主角.行囊重宝['疗伤小丹'], undefined, 'depleted ordinary item must be removed');
  assert.ok(cleanVars.stat_data.主角.行囊重宝['绿铜块'], 'unique item with itemId must NOT be removed');
  assert.equal(cleanVars.stat_data.主角.行囊重宝['源石块'].数量, 3);
  assert.deepEqual(cleanVars.stat_data.主角.资源状态.道伤与负面状态, ['轻度雷劫反噬']);
  assert.equal(compactZhetianStatData(cleanVars), false, 'cleanup must be idempotent');
});

test('Case 9: removeCharacterFromZhetianStat & deleteZhetianRosterCharacter cleanly remove character from active/roster/encounters and refresh UI', async () => {
  const mvuState = {
    stat_data: {
      人物: {
        活跃档案: {
          黑皇: { roleId: 'CHAR-HEIHUANG', 在场: true },
          叶凡: { roleId: 'CHAR-YEFAN', 在场: true },
        },
        永久名册: {
          'CHAR-HEIHUANG': { roleId: 'CHAR-HEIHUANG', 标准真名: '黑皇', 别名列表: ['大黑狗'] },
          'CHAR-YEFAN': { roleId: 'CHAR-YEFAN', 标准真名: '叶凡', 别名列表: [] },
        },
        交锋名册: ['黑皇', '叶凡'],
      },
    },
  };

  let replaced = 0;
  let refreshed = 0;
  const fakeWin = {
    Mvu: {
      getMvuData: () => mvuState,
      replaceMvuData: async () => { replaced += 1; },
    },
    ZTStatusBar: {
      refresh: () => { refreshed += 1; },
      _debug: () => ({ tab: 'cast' }),
    },
    toastr: { success: () => {}, warning: () => {} },
  };

  // Verify standalone pure helper on a clone
  const cloned = structuredClone(mvuState.stat_data);
  const res = removeCharacterFromZhetianStat(cloned, '大黑狗');
  assert.equal(res.removed, true);
  assert.equal(cloned.人物.活跃档案['黑皇'], undefined);
  assert.equal(cloned.人物.永久名册['CHAR-HEIHUANG'], undefined);
  assert.deepEqual(cloned.人物.交锋名册, ['叶凡']);

  // Verify full async delete flow
  const ok = await deleteZhetianRosterCharacter('黑皇', fakeWin);
  assert.equal(ok, true);
  assert.equal(replaced, 1);
  assert.equal(refreshed, 1);
  assert.equal(mvuState.stat_data.人物.活跃档案['黑皇'], undefined);
  assert.equal(mvuState.stat_data.人物.永久名册['CHAR-HEIHUANG'], undefined);
  assert.ok(mvuState.stat_data.人物.活跃档案['叶凡'], 'other characters must remain intact');

  // Verify DOM button injection (idempotent)
  const doc = createMockDocument(fakeWin);
  const card = doc.createElement('article');
  card.classList.add('zt-card');
  const btn = doc.createElement('button');
  btn.classList.add('zt-card-n');
  const bold = doc.createElement('b');
  bold.textContent = '叶凡';
  btn.appendChild(bold);
  const chips = doc.createElement('div');
  chips.classList.add('zt-chips');
  card.appendChild(btn);
  card.appendChild(chips);
  doc.body.appendChild(card);

  assert.equal(enhanceZhetianRosterDelete(doc.body, fakeWin, doc), 1);
  assert.equal(enhanceZhetianRosterDelete(doc.body, fakeWin, doc), 0, 'must not inject duplicate delete button');
  const delBtn = chips.querySelector('[data-zt-compat-del="1"]');
  assert.ok(delBtn, 'delete button must be injected into .zt-chips');

  // Verify live-fallback ("当楼直同步") ghost card is hidden after deletion
  const storage = createFakeStorage();
  const ghostWin = {
    localStorage: storage,
    SillyTavern: { getContext: () => ({ chatId: 'chat_ghost_1', chat: [] }) },
    ZTStatusBar: { refresh: () => {}, _debug: () => ({ tab: 'cast' }) },
    toastr: { success: () => {} },
  };
  assert.equal(await deleteZhetianRosterCharacter('路人甲', ghostWin), true);
  const ghostDoc = createMockDocument(ghostWin);
  const ghostCard = ghostDoc.createElement('article');
  ghostCard.classList.add('zt-card');
  const gBtn = ghostDoc.createElement('button');
  gBtn.classList.add('zt-card-n');
  const gB = ghostDoc.createElement('b');
  gB.textContent = '路人甲';
  gBtn.appendChild(gB);
  const gChips = ghostDoc.createElement('div');
  gChips.classList.add('zt-chips');
  gChips.textContent = '在场 当楼直同步';
  ghostCard.appendChild(gBtn);
  ghostCard.appendChild(gChips);
  ghostDoc.body.appendChild(ghostCard);
  assert.equal(enhanceZhetianRosterDelete(ghostDoc.body, ghostWin, ghostDoc), 0);
  assert.equal(ghostCard.style.display, 'none', 'deleted live-fallback ghost card must be hidden');
});

test('Case 10: matchZhetianChapterEntry & enhanceZhetianStoryWindowPreview render 3 triggered chapter previews in story window', async () => {
  const sampleEntries = [
    { uid: 2098, name: '章节·遮天·第0001章 星空中的青铜巨棺', content: '九龙拉棺坠落泰山玉皇顶。' },
    { uid: 2099, name: '章节·遮天·第0002章 素问', content: '五色祭坛开启星空古路。' },
    { uid: 2100, name: '章节·遮天·第0003章 今昔', content: '抵达荧惑古星大雷音寺。' },
    { uid: 101, name: '章节·帝落·第01节 初始纪元', content: '帝落时代开端。' },
  ];

  const m1 = matchZhetianChapterEntry(sampleEntries, 'Z-C0001');
  assert.equal(m1?.uid, 2098);
  assert.equal(m1?.content, '九龙拉棺坠落泰山玉皇顶。');
  const mDl = matchZhetianChapterEntry(sampleEntries, 'DL-S01');
  assert.equal(mDl?.uid, 101);

  const fakeWin = {
    TavernHelper: {
      getCharWorldbookNames: () => ({ primary: '遮天宇宙_best 0.98', additional: [] }),
      getWorldbook: async () => sampleEntries,
    },
  };
  const doc = createMockDocument(fakeWin);
  const dlg = doc.createElement('dialog');
  dlg.classList.add('zt-story-diagnostics');
  const chapCard = doc.createElement('div');
  chapCard.classList.add('ztsw-card');
  const chapList = doc.createElement('div');
  chapList.classList.add('ztsw-chaps');

  for (const [idx, code, label] of [[0, 'Z-C0001', '遮天·第1章'], [1, 'Z-C0002', '遮天·第2章'], [2, 'Z-C0003', '遮天·第3章']]) {
    const chip = doc.createElement('span');
    chip.classList.add('ztsw-chap');
    if (idx === 0) chip.classList.add('ztsw-chap--cur');
    else chip.classList.add('ztsw-chap--pre');
    const sp = doc.createElement('span');
    sp.setAttribute('title', code);
    sp.textContent = label;
    chip.appendChild(sp);
    chapList.appendChild(chip);
  }
  chapCard.appendChild(chapList);
  dlg.appendChild(chapCard);
  doc.body.appendChild(dlg);

  const rendered = await enhanceZhetianStoryWindowPreview(dlg, fakeWin, doc);
  assert.equal(rendered, true);
  const items = chapCard.querySelectorAll('.zt-compat-chap-item');
  assert.equal(items.length, 3, 'must render all 3 triggered chapter previews');
  assert.equal(items[0].open, true, 'current chapter preview should open by default');
  assert.equal(items[0].querySelector('.zt-compat-chap-body').textContent, '九龙拉棺坠落泰山玉皇顶。');
  assert.equal(items[1].querySelector('.zt-compat-chap-body').textContent, '五色祭坛开启星空古路。');
  assert.equal(items[2].querySelector('.zt-compat-chap-body').textContent, '抵达荧惑古星大雷音寺。');

  const renderedAgain = await enhanceZhetianStoryWindowPreview(dlg, fakeWin, doc);
  assert.equal(renderedAgain, false, 'same chapter signature must not re-render');
});

test('Case 11: classifyZhetianBagItem & enhanceZhetianBagCategories categorize bag items into 5 cultivation tabs and filter cleanly', () => {
  assert.equal(classifyZhetianBagItem('吞天魔罐', '整器 ×1'), '器兵重宝');
  assert.equal(classifyZhetianBagItem('荒古九妙不死果', '果实 ×2'), '灵药宝液');
  assert.equal(classifyZhetianBagItem('原始真解·神引篇骨块', '孤本载体 ×1'), '经卷玉简');
  assert.equal(classifyZhetianBagItem('太古天命神源母石', '消耗品 ×1'), '源石灵材');
  assert.equal(classifyZhetianBagItem('普通干粮', '消耗品 ×5'), '消耗杂项');

  const doc = createMockDocument({});
  const sec = doc.createElement('section');
  sec.setAttribute('data-inner-relic', 'treasure');
  for (const [name, form] of [
    ['吞天魔罐', '整器 ×1'],
    ['九妙不死果', '果实 ×2'],
    ['源天书银书', '孤本载体 ×1'],
  ]) {
    const it = doc.createElement('div');
    it.classList.add('zt-bag-item');
    const row = doc.createElement('div');
    row.classList.add('zt-row');
    const b = doc.createElement('b');
    b.textContent = name;
    const sp = doc.createElement('span');
    sp.textContent = form;
    row.appendChild(b);
    row.appendChild(sp);
    it.appendChild(row);
    sec.appendChild(it);
  }
  doc.body.appendChild(sec);

  assert.equal(enhanceZhetianBagCategories(doc.body, doc), true);
  const tabs = sec.querySelectorAll('.zt-compat-bag-tab');
  assert.equal(tabs.length, 4, 'must render 全部 + 3 non-empty categories');
  assert.equal(enhanceZhetianBagCategories(doc.body, doc), false, 'same bag signature must be idempotent');
});
