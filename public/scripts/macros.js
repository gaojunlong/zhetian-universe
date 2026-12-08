/** SillyTavern macros.js ESM shim for extensions (unified with window.__dlMacroRegistry) */
const sharedRegistry = (typeof window !== 'undefined'
  ? (window.__dlMacroRegistry = window.__dlMacroRegistry || new Map())
  : new Map());

export const MacrosParser = {
  registerMacro(key, value) {
    if (key) sharedRegistry.set(String(key), value);
  },
  unregisterMacro(key) {
    sharedRegistry.delete(String(key));
  },
  populateEnv(env = {}) {
    for (const [k, v] of sharedRegistry.entries()) {
      const fn = typeof v === 'function' ? v : (typeof v?.handler === 'function' ? v.handler : null);
      env[k] = fn ? fn() : v;
    }
    return env;
  },
};

export default { MacrosParser };
