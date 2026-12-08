// SillyTavern /scripts/variables.js ESM 兼容层
const ctx = () => window.SillyTavern?.getContext?.() || {};
const GLOBAL_KEY = 'dl_st_global_variables_v1';

function _readGlobalMap() {
  try {
    const raw = localStorage.getItem(GLOBAL_KEY);
    return raw ? JSON.parse(raw) : {};
  } catch (_) { return {}; }
}

function _writeGlobalMap(map) {
  try { localStorage.setItem(GLOBAL_KEY, JSON.stringify(map || {})); } catch (_) {}
}

export function getLocalVariable(name) {
  const vars = ctx().chatMetadata?.variables || {};
  return vars[name];
}

export function setLocalVariable(name, value) {
  const c = ctx();
  if (!c.chatMetadata) return;
  if (!c.chatMetadata.variables || typeof c.chatMetadata.variables !== 'object') {
    c.chatMetadata.variables = {};
  }
  c.chatMetadata.variables[name] = value;
  c.saveMetadata?.();
}

export function getGlobalVariable(name) {
  const c = ctx();
  const extGlobal = c.extensionSettings?.variables?.global;
  if (extGlobal && name in extGlobal) return extGlobal[name];
  return _readGlobalMap()[name];
}

export function setGlobalVariable(name, value) {
  const map = _readGlobalMap();
  map[name] = value;
  _writeGlobalMap(map);
  const c = ctx();
  if (c.extensionSettings) {
    c.extensionSettings.variables = c.extensionSettings.variables || {};
    c.extensionSettings.variables.global = c.extensionSettings.variables.global || {};
    c.extensionSettings.variables.global[name] = value;
    c.saveSettingsDebounced?.();
  }
}

export default { getLocalVariable, setLocalVariable, getGlobalVariable, setGlobalVariable };
