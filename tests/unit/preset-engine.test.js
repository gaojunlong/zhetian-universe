import test from 'node:test';
import assert from 'node:assert/strict';
import {
  createDefaultPreset,
  normalizeSillyTavernPreset,
  exportToSillyTavernPreset,
  evaluatePresetMacros,
} from '../../public/shim/preset-engine.js';

test('normalizeSillyTavernPreset preserves zero values for temperature, depth, and order', () => {
  const raw = {
    temperature: 0,
    top_p: 0.9,
    openai_max_context: 32000,
    openai_max_tokens: 2048,
    prompts: [
      {
        identifier: 'test_prompt',
        name: 'Zero Depth Prompt',
        role: 'system',
        content: 'hello',
        injection_position: 1,
        injection_depth: 0,
        injection_order: 0,
        injection_trigger: ['normal', 'continue'],
      },
    ],
    prompt_order: [
      {
        character_id: 100001,
        order: [{ identifier: 'test_prompt', enabled: true }],
      },
    ],
  };

  const norm = normalizeSillyTavernPreset(raw);
  assert.equal(norm.settings.temperature, 0);
  const p = norm.prompts.find((x) => x.id === 'test_prompt' || x.identifier === 'test_prompt');
  assert.ok(p, 'expected normalized prompt');
  assert.equal(p.position?.depth ?? p.injection_depth, 0);
  assert.equal(p.position?.order ?? p.injection_order, 0);

  const exported = exportToSillyTavernPreset(norm);
  assert.equal(exported.temperature, 0);
});

test('evaluatePresetMacros expands variables and respects dryRun guard on global writes', () => {
  const globalVars = { hero: '唐三' };
  const chatVars = { city: '诺丁城' };
  const out = evaluatePresetMacros('{{getvar::city}}-{{getglobalvar::hero}}', {
    chatVars,
    globalVars,
  });
  assert.equal(out, '诺丁城-唐三');

  // dryRun must NOT mutate globalVars via setglobalvar
  evaluatePresetMacros('{{setglobalvar::hero::比比东}}', {
    globalVars,
    dryRun: true,
  });
  assert.equal(globalVars.hero, '唐三');
});

test('createDefaultPreset returns valid baseline structure', () => {
  const preset = createDefaultPreset();
  assert.ok(preset.settings && typeof preset.settings.max_context === 'number');
  assert.ok(Array.isArray(preset.prompts) && preset.prompts.length > 0);
});

test('evaluatePresetMacros preserves special $ replacement tokens in message macros verbatim', () => {
  const tricky = "price $100 and $' and $& and $` and $$";
  const out = evaluatePresetMacros('A:{{lastCharMessage}}|B:{{lastUserMessage}}|U:{{user}}|C:{{char}}', {
    lastCharMessage: tricky,
    lastUserMessage: tricky,
    user: "$'user",
    char: '$&char',
  });
  assert.equal(out, `A:${tricky}|B:${tricky}|U:$'user|C:$&char`);
});
