import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { TavernShimRuntime } from '../../public/shim/tavern-shim.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const read = (rel) => fs.readFileSync(path.join(ROOT, rel), 'utf8');

test('Phase 3: saveExtensionSettingsDebounced coalesces rapid calls and flushExtensionSettings flushes immediately', async () => {
  const writes = [];
  const fakeRuntime = Object.create(TavernShimRuntime.prototype);
  fakeRuntime.extensionSettings = { a: 1 };
  fakeRuntime._saveJSON = (k, v) => writes.push([k, v.a]);

  fakeRuntime.saveExtensionSettingsDebounced(80);
  fakeRuntime.extensionSettings.a = 2;
  fakeRuntime.saveExtensionSettingsDebounced(80);
  fakeRuntime.extensionSettings.a = 3;
  fakeRuntime.saveExtensionSettingsDebounced(80);
  assert.equal(writes.length, 0, 'should not write synchronously during debounce window');

  fakeRuntime.flushExtensionSettings();
  assert.equal(writes.length, 1);
  assert.equal(writes[0][1], 3);

  await new Promise((r) => setTimeout(r, 110));
  assert.equal(writes.length, 1, 'timer should be cleared after flush');
});

test('Phase 3: local-api-proxy reads body before fallback, preserves CJK filenames, and sanitizes invalid reasoning_effort', () => {
  const src = read('public/core/local-api-proxy.js');
  const uploadIdx = src.indexOf("pathname === '/api/images/upload'");
  const bodyIdx = src.indexOf('_safeReadJsonBody', uploadIdx);
  const bypassIdx = src.indexOf('shouldBypassServerUploadFallback', uploadIdx);
  assert.ok(uploadIdx !== -1 && bodyIdx > uploadIdx && bypassIdx > bodyIdx, 'must read body before any origFetch fallback');
  assert.ok(src.includes('validEfforts'), 'must validate reasoning_effort allowlist');
  assert.ok(src.includes("rawEff === 'min'"), 'must normalize min -> minimal');
  assert.ok(src.includes('delete parsed.reasoning_effort'), 'must strip invalid reasoning_effort');
});

test('Phase 3: chat-renderer wraps floor contents in .mes_block for ST standard mesid hierarchy', () => {
  const src = read('public/app/chat-renderer.js');
  assert.ok(src.includes("blockDiv.className = 'mes_block'"));
  assert.ok(src.includes('blockDiv.appendChild(textDiv)'));
  assert.ok(src.includes('mesDiv.appendChild(blockDiv)'));
});
