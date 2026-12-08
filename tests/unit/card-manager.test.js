import test from 'node:test';
import assert from 'node:assert/strict';
import {
  DEFAULT_CARD_ID,
  getCardStoragePrefix,
  extractCharaFromPngBytes,
  parseSillyTavernCard,
  CardManager,
  rewriteScriptVendorImports,
} from '../../public/core/card-manager.js';

function buildMinimalPngWithText(keyword, text) {
  const sig = Uint8Array.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
  const kwBytes = Buffer.from(keyword, 'latin1');
  const txtBytes = Buffer.from(text, 'latin1');
  const data = Buffer.concat([kwBytes, Buffer.from([0]), txtBytes]);
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length, 0);
  const type = Buffer.from('tEXt', 'latin1');
  const crc = Buffer.alloc(4); // parser doesn't require CRC verification
  const iend = Buffer.from([0, 0, 0, 0, 0x49, 0x45, 0x4e, 0x44, 0, 0, 0, 0]);
  return new Uint8Array(Buffer.concat([sig, len, type, data, crc, iend]));
}

test('getCardStoragePrefix preserves empty prefix for default card and isolates custom cards', () => {
  assert.equal(getCardStoragePrefix(DEFAULT_CARD_ID), '');
  assert.equal(getCardStoragePrefix(''), '');
  assert.equal(getCardStoragePrefix('yiren_abc12'), 'card:yiren_abc12:');
});

test('parseSillyTavernCard normalizes V2/V3 card fields, alternate_greetings, depth_prompt, and character_book', () => {
  const raw = {
    spec: 'chara_card_v2',
    data: {
      name: '一人之下',
      description: '异人界设定',
      personality: '市井江湖',
      scenario: '哪都通快递',
      first_mes: '开场白一',
      alternate_greetings: ['开场白二', '  ', '开场白三'],
      post_history_instructions: '保持紧凑节奏',
      extensions: {
        depth_prompt: { prompt: '当前时间线提示', depth: 2, role: 'system' },
        regex_scripts: [{ scriptName: '测试正则', findRegex: '/a/g', replaceString: 'b' }],
        tavern_helper: {
          scripts: [{ id: 'sc1', name: '状态栏脚本', enabled: true, content: 'console.log(1);' }],
        },
      },
      character_book: {
        name: '一人之下世界书',
        entries: [
          { uid: 1, comment: '炁体源流', key: ['炁体源流'], content: '八奇技之一', position: 4, depth: 0, order: 10 },
        ],
      },
    },
  };

  const parsed = parseSillyTavernCard(raw, { cardId: 'yiren_test' });
  assert.equal(parsed.cardId, 'yiren_test');
  assert.equal(parsed.cardMeta.name, '一人之下');
  assert.deepEqual(parsed.cardMeta.alternate_greetings, ['开场白二', '开场白三']);
  assert.deepEqual(parsed.cardMeta.depth_prompt, { prompt: '当前时间线提示', depth: 2, role: 'system' });
  assert.equal(parsed.characterBook.entries.length, 1);
  assert.equal(parsed.characterBook.entries[0].depth, 0);
  assert.equal(parsed.regexScripts.length, 1);
  assert.equal(parsed.cardMeta.scripts.length, 1);
  assert.equal(parsed.summary.greetingsCount, 3);
});

test('extractCharaFromPngBytes decodes base64 UTF-8 JSON from PNG tEXt chara/ccv3 chunk', () => {
  const payload = { spec: 'chara_card_v3', data: { name: '冯宝宝', first_mes: '埋了' } };
  const b64 = Buffer.from(JSON.stringify(payload), 'utf8').toString('base64');
  const png = buildMinimalPngWithText('ccv3', b64);
  const decoded = extractCharaFromPngBytes(png);
  assert.equal(decoded?.data?.name, '冯宝宝');
  assert.equal(decoded?.data?.first_mes, '埋了');
});

test('CardManager imports, switches, and deletes custom card with namespace cleanup', () => {
  const mem = new Map();
  const fakeStore = {
    getSync: (k, d) => (mem.has(k) ? mem.get(k) : d),
    set: (k, v) => mem.set(k, v),
    remove: (k) => mem.delete(k),
    keysWithPrefix: (p) => [...mem.keys()].filter((k) => k.startsWith(p)),
  };

  const cm = new CardManager(fakeStore);
  assert.equal(cm.getActiveCardId(), DEFAULT_CARD_ID);

  const imported = cm.importCardData({ data: { name: '测试卡', first_mes: '你好' } }, { cardId: 'test_card_1' });
  cm.setActiveCardId(imported.cardId);
  assert.equal(cm.getActiveCardId(), 'test_card_1');

  // Simulate isolated card data
  fakeStore.set('card:test_card_1:dl_app_chat:save_default', { chat: [] });
  fakeStore.set('dl_app_chat:save_default', { chat: ['douluo'] });

  cm.deleteCard('test_card_1');
  assert.equal(cm.getActiveCardId(), DEFAULT_CARD_ID);
  assert.equal(mem.has('card:test_card_1:dl_app_chat:save_default'), false);
  // Default Douluo save must remain untouched!
  assert.equal(mem.has('dl_app_chat:save_default'), true);
});

test('rewriteScriptVendorImports rewrites jsDelivr MVU and Zod URLs to local vendor paths', () => {
  const src = `
    import 'https://testingcf.jsdelivr.net/gh/MagicalAstrogy/MagVarUpdate@beta/artifact/bundle.js';
    import 'https://cdn.jsdelivr.net/gh/StageDog/tavern_resource/dist/util/mvu_zod.js';
  `;
  const out = rewriteScriptVendorImports(src, 'http://127.0.0.1:18923/vendor/');
  const out2 = rewriteScriptVendorImports("import 'https://testingcf.jsdelivr.net/gh/NLKASHEI/MVU-offline@v1.0.1/mvu_bundle_full.js';", 'http://127.0.0.1:18923/vendor/');
  assert.ok(out2.includes('http://127.0.0.1:18923/vendor/mvu-bundle.js'));
  assert.ok(out.includes('http://127.0.0.1:18923/vendor/mvu-bundle.js'));
  assert.ok(out.includes('http://127.0.0.1:18923/vendor/mvu_zod.js'));
  assert.ok(!out.includes('jsdelivr.net'));
});

test('extractCharaFromPngBytes also decodes uncompressed iTXt chara chunk', () => {
  const sig = Uint8Array.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
  const payload = { spec: 'chara_card_v2', data: { name: '三笠', first_mes: '艾伦' } };
  const b64 = Buffer.from(JSON.stringify(payload), 'utf8').toString('base64');
  // iTXt: keyword\0 compFlag(0) compMethod(0) langTag\0 translated\0 text
  const data = Buffer.concat([Buffer.from('chara', 'latin1'), Buffer.from([0, 0, 0, 0, 0]), Buffer.from(b64, 'latin1')]);
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length, 0);
  const crc = Buffer.alloc(4);
  const iend = Buffer.from([0, 0, 0, 0, 0x49, 0x45, 0x4e, 0x44, 0, 0, 0, 0]);
  const png = new Uint8Array(Buffer.concat([sig, len, Buffer.from('iTXt', 'latin1'), data, crc, iend]));
  const decoded = extractCharaFromPngBytes(png);
  assert.equal(decoded?.data?.name, '三笠');
});

test('importCardFile rejects JPEG with clear user-facing error message', async () => {
  const cm = new CardManager({ getSync: () => [], set: () => {}, remove: () => {}, keysWithPrefix: () => [] });
  const fakeJpeg = {
    name: 'aot.jpg',
    arrayBuffer: async () => Uint8Array.from([0xff, 0xd8, 0xff, 0xe0, 0, 0]).buffer,
  };
  await assert.rejects(() => cm.importCardFile(fakeJpeg), /JPG 图片/);
});

test('parseSillyTavernCard hoists trailing mvu script to index 0 before ZOD/HUD scripts', () => {
  const raw = {
    spec: 'chara_card_v3',
    data: {
      name: '火影忍者',
      first_mes: '<开局>',
      extensions: {
        tavern_helper: {
          scripts: [
            { id: 's1', name: '火影ZOD', enabled: true, content: 'waitGlobalInitialized("Mvu");' },
            { id: 's2', name: '火影状态栏', enabled: true, content: 'console.log("hud");' },
            { id: 's3', name: 'mvu', enabled: true, content: 'import "https://testingcf.jsdelivr.net/gh/MagicalAstrogy/MagVarUpdate@beta/artifact/bundle.js";' },
          ],
        },
      },
    },
  };
  const parsed = parseSillyTavernCard(raw, { cardId: 'naruto_test' });
  assert.equal(parsed.cardMeta.scripts[0].name, 'mvu');
  assert.equal(parsed.cardMeta.scripts[0].index, 0);
  assert.equal(parsed.cardMeta.scripts[1].name, '火影ZOD');
});
