/** SillyTavern macros/macro-system.js ESM shim */
export const MacroCategory = {
  CHAT: 'chat',
  VARIABLE: 'variable',
  MISC: 'misc',
  CHARACTER: 'character',
  MEMORY: 'memory',
};

const sharedRegistry = (window.__dlMacroRegistry = window.__dlMacroRegistry || new Map());

export const macros = {
  registry: sharedRegistry,
  register(name, def) {
    if (name) sharedRegistry.set(String(name), def);
  },
  registerMacro(name, def) {
    if (name) sharedRegistry.set(String(name), typeof def === 'function' ? { handler: def } : def);
  },
  unregister(name) {
    sharedRegistry.delete(String(name));
  },
};

export default { MacroCategory, macros };
