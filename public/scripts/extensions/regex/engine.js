// SillyTavern /scripts/extensions/regex/engine.js ESM 兼容层
export const regex_placement = {
  MD_DISPLAY: 0,
  USER_INPUT: 1,
  AI_OUTPUT: 2,
  SLASH_COMMAND: 3,
  WORLD_INFO: 5,
  REASONING: 6,
};

export const SCRIPT_TYPES = {
  GLOBAL: 0,
  SCOPED: 1,
  PRESET: 2,
};

function _toStRegexScript(r) {
  const placement = [];
  if (r.source?.user_input) placement.push(regex_placement.USER_INPUT);
  if (r.source?.ai_output) placement.push(regex_placement.AI_OUTPUT);
  if (r.source?.slash_command) placement.push(regex_placement.SLASH_COMMAND);
  if (r.source?.world_info) placement.push(regex_placement.WORLD_INFO);
  if (r.source?.reasoning) placement.push(regex_placement.REASONING);
  if (!placement.length) placement.push(regex_placement.AI_OUTPUT);
  return {
    id: r.id,
    scriptName: r.script_name || r.scriptName || '',
    findRegex: r.find_regex ?? r.findRegex ?? '',
    replaceString: r.replace_string ?? r.replaceString ?? '',
    trimStrings: Array.isArray(r.trim_strings) ? [...r.trim_strings] : [],
    placement,
    disabled: r.enabled === false,
    markdownOnly: Boolean(r.destination?.display && !r.destination?.prompt),
    promptOnly: Boolean(r.destination?.prompt && !r.destination?.display),
    runOnEdit: r.run_on_edit !== false,
    substituteRegex: Number(r.substitute_regex || 0),
    minDepth: r.min_depth ?? null,
    maxDepth: r.max_depth ?? null,
    scope: r.scope || 'character',
  };
}

export function getScriptsByType(type) {
  const shim = window.__dlShim;
  if (!shim) return [];
  if (type === SCRIPT_TYPES.PRESET) {
    const presetRaw = shim.presetEngine?.getActiveRegexScripts?.() || [];
    return presetRaw.map((r, i) => _toStRegexScript(shim.normalizeRegexRule ? shim.normalizeRegexRule(r, i) : r));
  }
  const all = shim.getTavernRegexList?.() || [];
  const wantScope = type === SCRIPT_TYPES.GLOBAL ? 'global' : 'character';
  return all
    .filter((r) => (r.scope || 'character') === wantScope)
    .map(_toStRegexScript);
}

export async function saveScriptsByType(scripts, type) {
  const shim = window.__dlShim;
  if (!shim || !Array.isArray(scripts)) return;
  if (type === SCRIPT_TYPES.PRESET) return;
  const targetScope = type === SCRIPT_TYPES.GLOBAL ? 'global' : 'character';
  const existing = shim.getTavernRegexList?.() || [];
  const others = existing.filter((r) => (r.scope || 'character') !== targetScope);
  const tagged = scripts.map((s) => ({
    ...s,
    scope: targetScope,
  }));
  shim.setTavernRegexList?.([...others, ...tagged]);
}

export const getRegexedString = (raw, placement, opts = {}) => {
  const shim = window.__dlShim;
  if (!shim) return String(raw ?? '');
  const src =
    placement === regex_placement.USER_INPUT ? 'user_input'
      : placement === regex_placement.WORLD_INFO ? 'world_info'
        : placement === regex_placement.REASONING ? 'reasoning'
          : 'ai_output';
  const dst = opts?.isPrompt ? 'prompt' : 'display';
  return shim.formatAsTavernRegexedString(String(raw ?? ''), src, dst, opts?.depth ?? 0);
};
