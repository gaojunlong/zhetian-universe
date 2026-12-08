// SillyTavern /scripts/slash-commands.js ESM 兼容层
export const CONNECT_API_MAP = {
  custom: { selected: 'openai', source: 'custom' },
  openai: { selected: 'openai', source: 'openai' },
  claude: { selected: 'openai', source: 'claude' },
  openrouter: { selected: 'openai', source: 'openrouter' },
  makersuite: { selected: 'openai', source: 'makersuite' },
  vertexai: { selected: 'openai', source: 'vertexai' },
  deepseek: { selected: 'openai', source: 'deepseek' },
};

export async function executeSlashCommandsWithOptions(text, options = {}) {
  const raw = String(text ?? '').trim();
  if (!raw) {
    return { pipe: '', isAborted: false, isError: false, errorMessage: '' };
  }
  if (options?.abortController?.signal?.aborted) {
    return { pipe: '', isAborted: true, isError: false, errorMessage: '' };
  }
  try {
    const fn = window.SillyTavern?.getContext?.()?.executeSlashCommandsWithOptions
      || window.triggerSlash;
    if (typeof fn === 'function') {
      const res = await fn(raw, options);
      if (res && typeof res === 'object' && 'pipe' in res) return res;
      return { pipe: res == null ? '' : String(res), isAborted: false, isError: false, errorMessage: '' };
    }
    return { pipe: '', isAborted: false, isError: false, errorMessage: '' };
  } catch (err) {
    return {
      pipe: '',
      isAborted: Boolean(options?.abortController?.signal?.aborted),
      isError: true,
      errorMessage: err?.message || String(err),
    };
  }
}

export const executeSlashCommands = executeSlashCommandsWithOptions;
export default { CONNECT_API_MAP, executeSlashCommandsWithOptions, executeSlashCommands };
