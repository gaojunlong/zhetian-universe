import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildStExportFilename,
  serializeSaveToStJsonl,
  parseSaveBackup,
} from '../../public/core/save-codec.js';

test('serializeSaveToStJsonl produces valid SillyTavern JSONL with header variables, non-null swipe_info, and wbState roundtrip', () => {
  const jsonl = serializeSaveToStJsonl({
    userName: '林清玄',
    charName: '斗罗宇宙',
    chat: [
      { name: '斗罗宇宙', is_user: false, mes: '开场', swipes: ['开场'], swipe_id: 0, variables: [{ stat_data: { hp: 100 } }], extra: {} },
      { name: '林清玄', is_user: true, mes: '你好', swipes: ['你好'], swipe_id: 0, variables: [{}], extra: {} },
      { name: '斗罗宇宙', is_user: false, mes: '回应2', swipes: ['…', '回应2'], swipe_id: 1, swipe_info: [null, { extra: { reasoning: 'r' } }], variables: [{}, { stat_data: { hp: 90 } }], extra: { gen_started: 1795740040058 } },
    ],
    chatVariables: { 斗罗开局: { 姓名: '唐三' }, 斗罗小手机: { v: 1 } },
    chatMetadata: { yuzukiMemory: { version: 1 } },
    wbState: { '11': true, '1077': true },
  });

  const lines = jsonl.trim().split('\n').map((l) => JSON.parse(l));
  assert.equal(lines.length, 4);
  assert.equal(lines[0].user_name, '林清玄');
  assert.equal(lines[0].character_name, '斗罗宇宙');
  assert.equal(lines[0].chat_metadata.variables['斗罗开局']['姓名'], '唐三');
  assert.equal(lines[0].chat_metadata.yuzukiMemory.version, 1);
  assert.equal(lines[0].chat_metadata.douluo_wb_state['11'], true);

  // Every message must have boolean is_system, ISO send_date, and object-only swipe_info
  for (const msg of lines.slice(1)) {
    assert.equal(typeof msg.is_system, 'boolean');
    assert.equal(typeof msg.send_date, 'string');
    assert.ok(Array.isArray(msg.swipe_info));
    assert.ok(msg.swipe_info.every((x) => x && typeof x === 'object'));
  }

  // Roundtrip back into App
  const back = parseSaveBackup(jsonl);
  assert.equal(back.sourceFormat, 'sillytavern-jsonl');
  assert.equal(back.chat.length, 3);
  assert.equal(back.chatVariables['斗罗开局']['姓名'], '唐三');
  assert.equal(back.chatVariables['斗罗小手机'].v, 1);
  assert.equal(back.wbState['1077'], true);
  assert.equal(back.chat[2].swipe_id, 1);
  assert.equal(back.chat[2].variables[1].stat_data.hp, 90);
});

test('parseSaveBackup remains backward-compatible with legacy douluo-save-backup-v1 JSON', () => {
  const legacy = JSON.stringify({
    format: 'douluo-save-backup-v1',
    chat: [{ name: '你', is_user: true, mes: 'hi' }],
    chatVariables: { foo: 'bar' },
    chatMetadata: { note: 1 },
    wbState: { '1': true },
  });
  const parsed = parseSaveBackup(legacy);
  assert.equal(parsed.sourceFormat, 'douluo-json');
  assert.equal(parsed.chat.length, 1);
  assert.equal(parsed.chatVariables.foo, 'bar');
  assert.equal(parsed.wbState['1'], true);
});

test('buildStExportFilename formats ST-compatible .jsonl filename', () => {
  const name = buildStExportFilename('斗罗宇宙', new Date(2026, 10, 27, 10, 26, 40, 123));
  assert.equal(name, '斗罗宇宙 - 2026-11-27@10h26m40s123ms.jsonl');
});
