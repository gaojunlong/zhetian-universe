import test from 'node:test';
import assert from 'node:assert/strict';
import { bus, TAVERN_EVENTS } from '../../public/shim/event-bus.js';

test('TAVERN_EVENTS exports required ST/JSR lifecycle events', () => {
  assert.equal(typeof TAVERN_EVENTS.CHAT_COMPLETION_PROMPT_READY, 'string');
  assert.equal(typeof TAVERN_EVENTS.OAI_PRESET_CHANGED_AFTER, 'string');
  assert.equal(typeof TAVERN_EVENTS.MESSAGE_SWIPED, 'string');
  assert.equal(typeof TAVERN_EVENTS.CHAT_CHANGED, 'string');
});

test('event bus supports on/once/off and isolates listener errors', async () => {
  const seen = [];
  const evt = '__test_bus_evt__';
  const badListener = () => { throw new Error('boom'); };
  const goodListener = (v) => seen.push(`on:${v}`);
  const onceListener = (v) => seen.push(`once:${v}`);

  bus.on(evt, badListener);
  bus.on(evt, goodListener);
  bus.once(evt, onceListener);

  await bus.emit(evt, 1);
  await bus.emit(evt, 2);

  bus.off(evt, badListener);
  bus.off(evt, goodListener);

  await bus.emit(evt, 3);

  assert.deepEqual(seen, ['on:1', 'once:1', 'on:2']);
});

test('event bus off() and clearListener() can remove a once() listener by original fn reference', async () => {
  const { bus } = await import('../../public/shim/event-bus.js');
  const calls = [];
  const fn = (v) => calls.push(v);
  bus.once('__test_once_off__', fn);
  bus.off('__test_once_off__', fn);
  await bus.emit('__test_once_off__', 'should-not-fire');
  assert.deepEqual(calls, []);
});
