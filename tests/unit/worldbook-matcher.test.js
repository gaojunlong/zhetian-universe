import test from 'node:test';
import assert from 'node:assert/strict';
import { toOfficialEntry } from '../../public/shim/worldbook/entry-normalizer.js';
import { WorldbookMatcher } from '../../public/shim/worldbook/matcher.js';

test('toOfficialEntry converts legacy SillyTavern entry with depth/order 0 preserved', () => {
  const entry = toOfficialEntry(
    {
      uid: 7,
      comment: '魂环设定',
      key: ['魂环', '/万年/'],
      keysecondary: ['唐三'],
      constant: false,
      position: 4,
      depth: 0,
      order: 0,
      role: 0,
    },
    true,
    '正文内容'
  );
  assert.equal(entry.uid, 7);
  assert.equal(entry.enabled, true);
  assert.equal(entry.content, '正文内容');
  assert.equal(entry.position.type, 'at_depth');
  assert.equal(entry.position.depth, 0);
  assert.equal(entry.position.order, 0);
});

test('WorldbookMatcher supports plain keywords, regex, whole-words, and secondary logic', () => {
  const matcher = new WorldbookMatcher(10);
  assert.equal(matcher._matchKeys(['魂环'], '吸收万年魂环'), true);
  assert.equal(matcher._matchKeys(['/万年\\d+年/'], '吸收万年10000年魂兽'), true);
  assert.equal(
    matcher._matchKeys(['ring'], 'springtime', { matchWholeWords: true }),
    false
  );
  assert.equal(
    matcher._matchKeys(['ring'], 'a golden ring', { matchWholeWords: true }),
    true
  );

  // Secondary key logics
  assert.equal(matcher._matchSecondaryKeys(['唐三', '小舞'], 'and_all', '唐三和小舞'), true);
  assert.equal(matcher._matchSecondaryKeys(['唐三', '小舞'], 'and_all', '只有唐三'), false);
  assert.equal(matcher._matchSecondaryKeys(['比比东'], 'not_any', '唐三和小舞'), true);
  assert.equal(matcher._matchSecondaryKeys(['唐三'], 'not_any', '唐三和小舞'), false);
});

test('toOfficialEntry preserves ST V2/V3 extensions recursion and selectiveLogic flags', () => {
  const entry = toOfficialEntry({
    uid: 99,
    comment: '绿灯条目',
    keys: ['三笠'],
    constant: false,
    enabled: true,
    content: '角色资料',
    extensions: {
      exclude_recursion: true,
      prevent_recursion: true,
      selectiveLogic: 3,
      probability: 80,
      use_regex: true,
    },
  });
  assert.equal(entry.strategy.type, 'selective');
  assert.equal(entry.recursion.prevent_incoming, true);
  assert.equal(entry.recursion.prevent_outgoing, true);
  assert.equal(entry.strategy.keys_secondary.logic, 'and_all');
  assert.equal(entry.probability, 80);
  assert.equal(entry.strategy.use_regex, true);
});

test('WorldbookMatcher supports bare regex when useRegex is true without slash delimiters', () => {
  const m = new WorldbookMatcher();
  assert.equal(m._matchSingleKey('唐三|千仞雪', '唐三与小舞在海神岛', { useRegex: true }), true);
  assert.equal(m._matchSingleKey('唐三|千仞雪', '史莱克学院', { useRegex: true }), false);
  assert.equal(m._matchSingleKey('唐三|千仞雪', '唐三与小舞', { useRegex: false }), false);
});
