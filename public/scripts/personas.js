// SillyTavern /scripts/personas.js ESM 兼容层（与 power-user.js 及 PersonaManager 双向同步）
import { power_user } from './power-user.js';

export { power_user };
export const user_avatar = 'user-default.png';

export function getOrCreatePersonaDescriptor() {
  if (!power_user.persona_descriptions || typeof power_user.persona_descriptions !== 'object') {
    power_user.persona_descriptions = {};
  }
  if (!power_user.persona_descriptions[user_avatar]) {
    const active = window.__dlShim?.getActivePersona?.() || {};
    power_user.persona_descriptions[user_avatar] = {
      description: String(active.description || power_user.persona_description || ''),
      position: 0,
      depth: 2,
      role: 0,
      lorebook: '',
      title: String(active.name || ''),
    };
  }
  return power_user.persona_descriptions[user_avatar];
}

export function getPersonaDescription() {
  const active = window.__dlShim?.getActivePersona?.();
  if (active?.description) return String(active.description);
  return String(power_user.persona_description || '');
}

export function setPersonaDescription() {
  const desc = String(
    power_user.persona_descriptions?.[user_avatar]?.description ??
    power_user.persona_description ??
    ''
  );
  power_user.persona_description = desc;
  const pm = window.__dlShim?.personaManager;
  const active = window.__dlShim?.getActivePersona?.();
  if (pm && active?.id && typeof pm.update === 'function') {
    try { pm.update(active.id, { description: desc }); } catch (_) {}
  }
}

export function getPersonaName() {
  return String(window?.SillyTavern?.getContext?.()?.name1 || '你');
}
