import test from 'node:test';
import assert from 'node:assert/strict';
import { repairUpdateVariableBlock } from '../../public/core/mvu-pipeline.js';

test('repairUpdateVariableBlock ignores UpdateVariable examples inside <think> blocks', () => {
  const raw = [
    '<think>示例：<UpdateVariable>[{"op":"replace","path":"/hp","value":1}]</UpdateVariable></think>',
    '正文剧情',
    '<UpdateVariable>[{"op":"replace","path":"/hp","value":99}]</UpdateVariable>',
  ].join('\n');

  const res = repairUpdateVariableBlock(raw, { hp: 50 });
  assert.ok(res.text.includes('"value": 99') || res.text.includes('"value":99'));
  assert.ok(!res.text.endsWith('"value":1}]</UpdateVariable>'));
});

test('repairUpdateVariableBlock supports delta and move ops without breaking simulated state', () => {
  const raw = [
    '测试输出',
    '<UpdateVariable>',
    '```json',
    '[{"op":"delta","path":"/gold","value":25},{"op":"move","from":"/bag/old","path":"/bag/new"}]',
    '```',
    '</UpdateVariable>',
  ].join('\n');

  const base = { gold: 100, bag: { old: '魂骨' } };
  const res = repairUpdateVariableBlock(raw, base);
  assert.equal(typeof res.text, 'string');
  assert.ok(res.text.includes('<UpdateVariable>'));
  // Ensure base object was not mutated in place
  assert.equal(base.gold, 100);
  assert.equal(base.bag.old, '魂骨');
});

test('repairUpdateVariableBlock handles missing closing tag gracefully', () => {
  const raw = '剧情段落\n<UpdateVariable>[{"op":"replace","path":"/level","value":12}]';
  const res = repairUpdateVariableBlock(raw, { level: 11 });
  assert.ok(res.text.includes('</UpdateVariable>'));
});

test('repairUpdateVariableBlock blocks prototype pollution segments and survives stray closing braces', () => {
  const raw = [
    '剧情正文',
    '<UpdateVariable>',
    '} {"op":"add","path":"/__proto__/polluted","value":"bad"}, {"op":"replace","path":"/hp","value":77}',
    '</UpdateVariable>',
  ].join('\n');
  const base = { hp: 50 };
  const res = repairUpdateVariableBlock(raw, base);
  assert.equal(({}).polluted, undefined);
  assert.ok(res.hasBlock);
  assert.ok(res.text.includes('"value": 77') || res.text.includes('"value":77'));
});
