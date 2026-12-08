import test from 'node:test';
import assert from 'node:assert/strict';
import { platform } from '../../public/core/platform.js';

test('platform adapter defaults cleanly to web mode when DouluoAndroid is absent', () => {
  const prevWin = globalThis.window;
  globalThis.window = {};
  try {
    assert.equal(platform.isNativeAndroid(), false);
    assert.equal(platform.getPlatformName(), 'web');
    assert.equal(platform.shouldBypassServerUploadFallback(), false);
    assert.equal(platform.supportsKeepAlive(), false);
    assert.equal(platform.supportsOta(), false);
    assert.equal(platform.getOtaStatus().baseUrl, 'https://gaojunlong.github.io/zhetian-universe/ota/');
    assert.equal(platform.canCheckOta(), false);
    assert.equal(platform.canApplyOta(), false);
    assert.equal(platform.checkOtaUpdate(), false);
    assert.throws(() => platform.applyWebOtaUpdate('http://x/a.zip'), /不支持原生热更新/);
  } finally {
    globalThis.window = prevWin;
  }
});

test('platform adapter delegates cleanly to DouluoAndroid bridge when present', () => {
  const prevWin = globalThis.window;
  const calls = [];
  globalThis.window = {
    DouluoAndroid: {
      setGenerationState: (s) => calls.push(['gen', s]),
      saveFile: (n, m, b) => calls.push(['save', n, m, b]),
      openExternalUrl: (u) => calls.push(['open', u]),
      getKeepAliveStatus: () => JSON.stringify({ keepAliveEnabled: true, hasOverlayPermission: true }),
      setKeepAliveOptions: (k, f) => calls.push(['ka', k, f]),
      getOtaStatus: () => JSON.stringify({ usingOta: true, otaVersion: '1.2' }),
      setOtaBaseUrl: (u) => u.trim(),
      checkOtaUpdate: () => calls.push(['otaCheck']),
      applyWebOtaUpdate: (...a) => calls.push(['otaApply', ...a]),
      resetOtaToBuiltin: () => calls.push(['otaReset']),
    },
  };
  try {
    assert.equal(platform.isNativeAndroid(), true);
    assert.equal(platform.getPlatformName(), 'android');
    assert.equal(platform.shouldBypassServerUploadFallback(), true);
    assert.equal(platform.supportsKeepAlive(), true);
    assert.equal(platform.getKeepAliveStatus().hasOverlayPermission, true);
    assert.equal(platform.supportsOta(), true);
    assert.equal(platform.getOtaStatus().usingOta, true);
    assert.equal(platform.getOtaStatus().baseUrl, 'https://gaojunlong.github.io/zhetian-universe/ota/');
    platform.setGenerationState('done');
    platform.saveFile('a.png', 'image/png', 'AAAA');
    platform.openExternalUrl('https://example.com');
    platform.setKeepAliveOptions(true, false);
    platform.checkOtaUpdate();
    platform.applyWebOtaUpdate('web.zip', 'abc', '1.2', 'b1');
    platform.resetOtaToBuiltin();
    assert.equal(calls.length, 7);
    assert.deepEqual(calls[0], ['gen', 'done']);
    assert.deepEqual(calls[1], ['save', 'a.png', 'image/png', 'AAAA']);
    assert.deepEqual(calls[5], ['otaApply', 'web.zip', 'abc', '1.2', 'b1']);
  } finally {
    globalThis.window = prevWin;
  }
});
