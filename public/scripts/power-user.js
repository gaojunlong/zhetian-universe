/** SillyTavern power-user ESM shim for extensions (shared window.power_user singleton) */
const defaults = {
  experimental_macro_engine: false,
  collapse_newlines: false,
  pin_examples: false,
  disable_group_trimming: false,
  prefer_character_prompt: true,
  persona_description: '',
  personas: {},
};

export const power_user = typeof window !== 'undefined'
  ? Object.assign(defaults, window.power_user || {})
  : { ...defaults };

if (typeof window !== 'undefined') {
  window.power_user = power_user;
}

export function saveSettingsDebounced() {
  window.SillyTavern?.getContext?.()?.saveSettingsDebounced?.();
}

export default { power_user, saveSettingsDebounced };
