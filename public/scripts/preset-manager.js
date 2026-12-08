// SillyTavern /scripts/preset-manager.js ESM 兼容层
const ctx = () => window.SillyTavern?.getContext?.() || {};

export function getPresetManager(apiId = 'openai') {
  const base = ctx().getPresetManager?.(apiId) || {};
  return {
    ...base,
    getSelectedPresetName: () => base.getSelectedPresetName?.() || window.__dlShim?.presetEngine?.getLoadedPresetName?.() || '',
    getCompletionPresetByName: (name) => {
      if (typeof base.getCompletionPresetByName === 'function') {
        return base.getCompletionPresetByName(name);
      }
      const pe = window.__dlShim?.presetEngine;
      if (!name || !pe) return null;
      try {
        return pe.getPreset(name) || null;
      } catch (_) {
        return null;
      }
    },
    savePreset: async (name, data, options) => {
      if (typeof base.savePreset === 'function') return base.savePreset(name, data, options);
      const pe = window.__dlShim?.presetEngine;
      if (!pe || !name) return false;
      await pe.createOrReplacePreset(name, data || pe.getPreset('in_use'));
      return true;
    },
    updatePreset: async (name, data) => {
      if (typeof base.updatePreset === 'function') return base.updatePreset(name, data);
      const pe = window.__dlShim?.presetEngine;
      if (!pe) return false;
      await pe.createOrReplacePreset(name || 'in_use', data || pe.getPreset('in_use'));
      return true;
    },
  };
}
