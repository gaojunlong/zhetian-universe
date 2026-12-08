import test from 'node:test';
import assert from 'node:assert/strict';
import { PersonaManager } from '../../public/core/persona-manager.js';
import { evaluatePresetMacros } from '../../public/shim/preset-engine.js';

function createMemStorage() {
  const map = new Map();
  return {
    getItem: (k) => (map.has(k) ? map.get(k) : null),
    setItem: (k, v) => { map.set(k, String(v)); },
    removeItem: (k) => { map.delete(k); },
    clear: () => { map.clear(); },
  };
}

test('PersonaManager supports CRUD, priority resolution (chat > char > default), and safe deletion', () => {
  const prevLS = globalThis.localStorage;
  globalThis.localStorage = createMemStorage();
  try {
    const pm = new PersonaManager();
    assert.equal(pm.list().length, 1);
    assert.equal(pm.resolveActive('cardA', 'chat1').name, '你');

    const p2 = pm.create({ name: '林清玄', description: '双生武魂魂师', position: 'at_depth', depth: 3, role: 'system' });
    const p3 = pm.create({ name: '唐墨', description: '史莱克外院弟子', position: 'before_char' });

    pm.setDefault(p2.id);
    assert.equal(pm.resolveActive('cardA', 'chat1').name, '林清玄');
    assert.equal(pm.resolveActive('cardA', 'chat1')._scope, 'default');

    pm.lockToChar('cardA', p3.id);
    assert.equal(pm.resolveActive('cardA', 'chat1').name, '唐墨');
    assert.equal(pm.resolveActive('cardA', 'chat1')._scope, 'char');
    assert.equal(pm.resolveActive('cardB', 'chat1').name, '林清玄');

    pm.lockToChat('cardA', 'chat1', 'default');
    assert.equal(pm.resolveActive('cardA', 'chat1').name, '你');
    assert.equal(pm.resolveActive('cardA', 'chat1')._scope, 'chat');
    assert.equal(pm.resolveActive('cardA', 'chat2').name, '唐墨');

    // Deleting a locked persona cleans up locks cleanly
    assert.equal(pm.remove(p3.id), true);
    assert.equal(pm.resolveActive('cardA', 'chat2').name, '林清玄');

    // Reloading from localStorage preserves state
    const pm2 = new PersonaManager();
    assert.equal(pm2.resolveActive('cardB', 'chat1').name, '林清玄');
    assert.equal(pm2.resolveActive('cardB', 'chat1').depth, 3);
  } finally {
    globalThis.localStorage = prevLS;
  }
});

test('evaluatePresetMacros expands {{user}} and {{persona}} macros cleanly', () => {
  const out = evaluatePresetMacros('玩家：{{user}}；设定：{{persona}}', {
    user: '林清玄',
    persona: '性情沉稳，身负双生武魂',
  });
  assert.equal(out, '玩家：林清玄；设定：性情沉稳，身负双生武魂');
});
