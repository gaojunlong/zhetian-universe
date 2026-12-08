import test from 'node:test';
import assert from 'node:assert/strict';
import { getBucketId, maskSecrets, logger } from '../../public/core/logger.js';

test('getBucketId aligns timestamps to 10-minute windows', () => {
  assert.equal(getBucketId(new Date(2026, 10, 26, 19, 57, 42)), '2026-11-26_19-50');
  assert.equal(getBucketId(new Date(2026, 10, 26, 8, 9, 59)), '2026-11-26_08-00');
  assert.equal(getBucketId(new Date(2026, 10, 26, 8, 10, 0)), '2026-11-26_08-10');
});

test('maskSecrets redacts Bearer tokens, sk- keys, apiKey, and proxy_password', () => {
  const raw = 'Authorization: Bearer sk-abc1234567890xyz {"apiKey":"mysecretkey99","proxy_password":"pw_secret_88"}';
  const safe = maskSecrets(raw);
  assert.ok(!safe.includes('sk-abc1234567890xyz'));
  assert.ok(!safe.includes('mysecretkey99'));
  assert.ok(!safe.includes('pw_secret_88'));
  assert.ok(safe.includes('Bearer ***'));
});

test('logger persists into 10-minute buckets and evicts beyond 24 buckets', () => {
  const mem = new Map();
  const fakeStore = {
    getSync: (k, d) => (mem.has(k) ? mem.get(k) : d),
    set: (k, v) => mem.set(k, v),
    remove: (k) => mem.delete(k),
  };
  const prevStore = logger.store;
  const prevMap = logger.bucketMap;
  logger.bucketMap = new Map();
  logger.attachStore(fakeStore);
  try {
    // Seed 25 distinct buckets directly via _appendToBucket
    for (let i = 0; i < 26; i++) {
      const bid = `2026-11-26_${String(Math.floor(i / 6)).padStart(2, '0')}-${String((i % 6) * 10).padStart(2, '0')}`;
      logger._appendToBucket({ time: '10:00:00', bucketId: bid, level: 'info', tag: 'Test', text: `msg ${i}` });
    }
    const buckets = logger.listBuckets();
    assert.equal(buckets.length, 24);
    assert.equal(mem.has('dl_app_log_bucket:2026-11-26_00-00'), false);
    assert.equal(mem.has('dl_app_log_bucket:2026-11-26_00-10'), false);
    assert.equal(mem.has('dl_app_log_bucket:2026-11-26_04-10'), true);
  } finally {
    logger.store = prevStore;
    logger.bucketMap = prevMap;
  }
});

test('logger.audit records structured [AUDIT:<category>] entries with secret masking and 2500ms batch delay', () => {
  const mem = new Map();
  const delays = [];
  const fakeStore = {
    getSync: (k, d) => (mem.has(k) ? mem.get(k) : d),
    set: (k, v, delayMs) => { mem.set(k, v); delays.push(delayMs); },
    remove: (k) => mem.delete(k),
  };
  const prevStore = logger.store;
  const prevMap = logger.bucketMap;
  logger.bucketMap = new Map();
  logger.attachStore(fakeStore);
  try {
    logger.audit('Token', 'card=斗罗 total=~150000tok apiKey=secret_999999', 'warn');
    const last = logger.entries[logger.entries.length - 1];
    assert.equal(last.level, 'warn');
    assert.equal(last.tag, 'AUDIT:Token');
    assert.ok(last.text.startsWith('[AUDIT:Token] '));
    assert.ok(!last.text.includes('secret_999999'));
    assert.ok(delays.includes(2500));
  } finally {
    logger.store = prevStore;
    logger.bucketMap = prevMap;
  }
});

test('logger suppresses high-frequency noisy info spam like [点击触发] 检测到滑动 while keeping warn/error', () => {
  const before = logger.entries.length;
  logger.add('info', '点击触发', '[点击触发] 检测到滑动 (距离: 157.0px)，忽略');
  logger.add('info', '', 'Checking for missing thumbnails...');
  assert.equal(logger.entries.length, before, 'noisy info spam must be suppressed');
  logger.add('warn', '点击触发', '[点击触发] 检测到滑动异常');
  assert.equal(logger.entries.length, before + 1, 'warn/error must never be suppressed');
});
