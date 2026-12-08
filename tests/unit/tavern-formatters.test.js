import test from 'node:test';
import assert from 'node:assert/strict';
import {
  deepClone,
  deepMerge,
  extractReasoningFromText,
  formatMarkdownToHtml,
  normalizeTavernRegex,
  repairUnclosedDisplayTags,
  stripHiddenDisplayTags,
} from '../../public/shim/tavern/formatters.js';

test('extractReasoningFromText separates closed and streaming <think> blocks cleanly', () => {
  const closed = extractReasoningFromText('<think>先推理一下</think>\n\n正式正文');
  assert.equal(closed.reasoning, '先推理一下');
  assert.equal(closed.content, '正式正文');
  assert.equal(closed.isThinking, false);

  const open = extractReasoningFromText('<thinking>正在思考中...');
  assert.equal(open.reasoning, '正在思考中...');
  assert.equal(open.content, '');
  assert.equal(open.isThinking, true);
});

test('formatMarkdownToHtml renders paragraphs, bold/italic, and preserves raw HTML blocks', () => {
  const html = formatMarkdownToHtml('第一段 **加粗** 与 *斜体*\n\n<div class="card">内嵌卡片</div>');
  assert.ok(html.includes('<strong>加粗</strong>'));
  assert.ok(html.includes('<em>斜体</em>'));
  assert.ok(html.includes('<div class="card">内嵌卡片</div>'));
});

test('deepMerge & normalizeTavernRegex preserve defaults without mutating input', () => {
  const base = { a: 1, nested: { x: 1, y: 2 } };
  const merged = deepMerge(deepClone(base), { nested: { y: 9, z: 3 } });
  assert.deepEqual(merged, { a: 1, nested: { x: 1, y: 9, z: 3 } });
  assert.equal(base.nested.y, 2);

  const r = normalizeTavernRegex({ scriptName: '测试正则', findRegex: '/foo/g', replaceString: 'bar' }, 0);
  assert.equal(r.script_name, '测试正则');
  assert.equal(r.find_regex, '/foo/g');
  assert.equal(r.replace_string, 'bar');
});

test('repairUnclosedDisplayTags closes unclosed <meanwhile> before <options> without affecting genuine streaming tail', () => {
  const broken = '正文结尾\n<meanwhile>\n远方镜头内容\n<options>\n> 选项一：出发\n</options>';
  const fixed = repairUnclosedDisplayTags(broken);
  assert.ok(fixed.includes('</meanwhile>'));
  assert.ok(fixed.indexOf('</meanwhile>') < fixed.indexOf('<options>'));

  const streaming = '正文结尾\n<meanwhile>\n正在生成中的远方镜头';
  assert.equal(repairUnclosedDisplayTags(streaming), streaming);
});

test('stripHiddenDisplayTags removes <bbs_start>...</bbs_start> and </bbs_end> while keeping prose intact', () => {
  const input = '<bbs_start>斗罗历12631年08月09日 申时二刻</bbs_start>\n云镜里的星轨还在静静流转。';
  assert.equal(stripHiddenDisplayTags(input), '云镜里的星轨还在静静流转。');

  const alt = '前文\n<bbs_start>斗罗历12631年04月26日 辰时初刻</bbs_end>\n后文';
  assert.equal(stripHiddenDisplayTags(alt), '前文\n后文');

  const both = '<bbs_start>斗罗历12631年04月26日·辰时初刻</bbs_start>\n正文段落。\n<bbs_end>斗罗历12631年04月26日·辰时二刻</bbs_end>\n';
  assert.equal(stripHiddenDisplayTags(both), '正文段落。\n');
});

test('TavernShimRuntime.generate isolates IFRAME_EVENTS.GENERATION_STARTED to _fromScript calls only', async () => {
  const { readFileSync } = await import('node:fs');
  const shimSrc = readFileSync(new URL('../../public/shim/tavern-shim.js', import.meta.url), 'utf8');
  const gbSrc = readFileSync(new URL('../../public/shim/tavern/globals-bridge.js', import.meta.url), 'utf8');
  assert.ok(shimSrc.includes('const isScriptGen = Boolean(config._fromScript);'));
  assert.ok(shimSrc.includes('if (isScriptGen) {\n        await bus.emit(IFRAME_EVENTS.GENERATION_STARTED, genId);'));
  assert.ok(gbSrc.includes('_fromScript: true'));
});
