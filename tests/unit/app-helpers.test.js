import { estimateTokens } from '../../public/core/prompt-pipeline.js';
import test from 'node:test';
import assert from 'node:assert/strict';
import { formatGenDuration, formatGenTime, debounce, buildFrontendIframeSrcdoc, escapeHtml } from '../../public/app/helpers.js';

test('formatGenDuration formats sub-minute and multi-minute durations cleanly', () => {
  assert.equal(formatGenDuration(0), '0.0s');
  assert.equal(formatGenDuration(2350), '2.4s');
  assert.equal(formatGenDuration(65000), '1m 5s');
  assert.equal(formatGenDuration(-1), '');
  assert.equal(formatGenDuration(NaN), '');
});

test('formatGenTime formats valid timestamp and rejects NaN', () => {
  const out = formatGenTime(Date.UTC(2026, 0, 2, 3, 4));
  assert.match(out, /^\d{2}-\d{2} \d{2}:\d{2}$/);
  assert.equal(formatGenTime('not-a-date'), '');
});

test('debounce coalesces rapid calls into one trailing invocation', async () => {
  const calls = [];
  const fn = debounce((x) => calls.push(x), 15);
  fn(1);
  fn(2);
  fn(3);
  await new Promise((r) => setTimeout(r, 40));
  assert.deepEqual(calls, [3]);
});

test('estimateTokens weights CJK (~0.82) higher than ASCII (~0.30)', () => {
  assert.equal(estimateTokens(''), 0);
  const cnTok = estimateTokens('斗罗大陆史莱克学院唐三小舞'); // 13 CJK -> ~11
  const enTok = estimateTokens('hello world 12345'); // 17 ASCII -> ~5
  assert.equal(cnTok, Math.round(13 * 0.82));
  assert.equal(enTok, Math.round(17 * 0.3));
  assert.ok(cnTok > enTok);
});

test('buildFrontendIframeSrcdoc injects syntactically valid auto-resize script without $ replacement corruption', () => {
  const sample = '<!DOCTYPE html><html><head><title>x</title></head><body><div class="wrap">ok</div></body></html>';
  const out = buildFrontendIframeSrcdoc(sample);
  assert.ok(out.includes("'$','jQuery'"));
  const scripts = [...out.matchAll(/<script>([\s\S]*?)<\/script>/gi)].map((m) => m[1]);
  assert.equal(scripts.length, 1);
  // Must parse cleanly as JS without SyntaxError
  assert.doesNotThrow(() => new Function(scripts[0]));
  // Must not measure documentElement.scrollHeight or observe documentElement (causes infinite resize loop)
  assert.ok(!scripts[0].includes('documentElement.scrollHeight'));
  assert.ok(!scripts[0].includes('observe(document.documentElement)'));
});

test('escapeHtml escapes HTML special characters safely', () => {
  assert.equal(escapeHtml('<script>"x" & \'y\'</script>'), '&lt;script&gt;&quot;x&quot; &amp; &#39;y&#39;&lt;/script&gt;');
  assert.equal(escapeHtml(null), '');
});

test('buildFrontendIframeSrcdoc cleans up observers, timers, and parent event listeners on pagehide', () => {
  const sample = '<!DOCTYPE html><html><head></head><body><div>hi</div></body></html>';
  const out = buildFrontendIframeSrcdoc(sample);
  assert.ok(out.includes("addEventListener('pagehide'"));
  assert.ok(out.includes('ro.disconnect()'));
  assert.ok(out.includes('mo.disconnect()'));
  assert.ok(out.includes('eventRemoveListener'));
});
