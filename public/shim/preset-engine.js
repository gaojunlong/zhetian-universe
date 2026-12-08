/**
 * SillyTavern OpenAI Chat Completion 预设引擎（兼容 JS-Slash-Runner 4.12.2 Preset 规范）
 * - 支持导入/导出标准酒馆预设 JSON（完整解析 prompts、prompt_order[100001]、采样参数、extensions.regex_scripts 与 tavern_helper.scripts）
 * - 使用 IndexedDB 持久化大型预设（避免 localStorage 5MB 配额限制），同时保持内存同步读取以兼容 getPreset('in_use') 等同步接口
 * - 内置酒馆宏解析器（{{setvar}} / {{getvar}} / {{trim}} / {{// 注释}} / {{random}} / {{roll}} / {{user}} / {{char}} / {{lastUserMessage}} / {{date}} / {{time}}）
 */

const PRESET_DB_NAME = 'dl_app_presets_db_v1';
const PRESET_STORE_NAME = 'presets';
const ACTIVE_PRESET_KEY = 'dl_app_active_preset_name';
const PRESET_OPTS_KEY = 'dl_app_preset_runtime_opts';

export const PLACEHOLDER_IDS = new Set([
  'worldInfoBefore',
  'personaDescription',
  'charDescription',
  'charPersonality',
  'scenario',
  'worldInfoAfter',
  'dialogueExamples',
  'chatHistory',
]);

export const SYSTEM_PROMPT_IDS = new Set([
  'main',
  'nsfw',
  'jailbreak',
  'enhanceDefinitions',
]);

function deepClone(obj) {
  if (obj == null || typeof obj !== 'object') return obj;
  try {
    if (typeof structuredClone === 'function') return structuredClone(obj);
  } catch (_) {}
  return JSON.parse(JSON.stringify(obj));
}

function deepMerge(target, source) {
  if (!source || typeof source !== 'object') return target;
  const out = Array.isArray(target) ? [...target] : { ...(target || {}) };
  for (const [k, v] of Object.entries(source)) {
    if (
      v &&
      typeof v === 'object' &&
      !Array.isArray(v) &&
      out[k] &&
      typeof out[k] === 'object' &&
      !Array.isArray(out[k])
    ) {
      out[k] = deepMerge(out[k], v);
    } else {
      out[k] = deepClone(v);
    }
  }
  return out;
}

export function createDefaultPreset() {
  return {
    settings: {
      max_context: 128000,
      max_completion_tokens: 4096,
      reply_count: 1,
      should_stream: true,
      temperature: 0.8,
      frequency_penalty: 0,
      presence_penalty: 0,
      top_p: 1,
      repetition_penalty: 1,
      min_p: 0,
      top_k: 0,
      top_a: 0,
      seed: -1,
      squash_system_messages: false,
      reasoning_effort: 'low',
      request_thoughts: false,
      request_images: false,
      enable_function_calling: false,
      enable_web_search: false,
      allow_sending_images: 'auto',
      allow_sending_videos: false,
      character_name_prefix: 'none',
      wrap_user_messages_in_quotes: false,
      continue_nudge_prompt: '[Continue your last message without repeating its original content.]',
      assistant_prefill: '',
      wi_format: '{0}',
    },
    prompts: [
      { id: 'main', name: 'Main Prompt', enabled: false, role: 'system', content: '', position: { type: 'relative' } },
      { id: 'worldInfoBefore', name: 'World Info (before)', enabled: true, role: 'system', position: { type: 'relative' }, extra: { marker: true } },
      { id: 'personaDescription', name: 'Persona Description', enabled: true, role: 'system', position: { type: 'relative' }, extra: { marker: true } },
      { id: 'charDescription', name: 'Char Description', enabled: true, role: 'system', position: { type: 'relative' }, extra: { marker: true } },
      { id: 'charPersonality', name: 'Char Personality', enabled: true, role: 'system', position: { type: 'relative' }, extra: { marker: true } },
      { id: 'scenario', name: 'Scenario', enabled: true, role: 'system', position: { type: 'relative' }, extra: { marker: true } },
      { id: 'worldInfoAfter', name: 'World Info (after)', enabled: true, role: 'system', position: { type: 'relative' }, extra: { marker: true } },
      { id: 'dialogueExamples', name: 'Chat Examples', enabled: true, role: 'system', position: { type: 'relative' }, extra: { marker: true } },
      { id: 'chatHistory', name: 'Chat History', enabled: true, role: 'system', position: { type: 'relative' }, extra: { marker: true } },
    ],
    prompts_unused: [],
    extensions: {
      regex_scripts: [],
      tavern_helper: { scripts: [], variables: {} },
    },
  };
}

export function isPresetPlaceholderPrompt(p) {
  return Boolean(p && (PLACEHOLDER_IDS.has(p.id) || p.extra?.marker));
}

export function isPresetSystemPrompt(p) {
  return Boolean(p && SYSTEM_PROMPT_IDS.has(p.id));
}

export function isPresetNormalPrompt(p) {
  return Boolean(p && !isPresetPlaceholderPrompt(p) && !isPresetSystemPrompt(p));
}

/**
 * 将 SillyTavern 原始 OpenAI 预设 JSON 转换为标准 Preset 结构
 */
export function normalizeSillyTavernPreset(raw) {
  if (!raw || typeof raw !== 'object') return createDefaultPreset();
  // 如果已经是标准化 Preset 格式（含 settings + prompts 且无 prompt_order）
  if (raw.settings && Array.isArray(raw.prompts) && !Array.isArray(raw.prompt_order)) {
    const base = createDefaultPreset();
    return {
      settings: { ...base.settings, ...deepClone(raw.settings) },
      prompts: deepClone(raw.prompts),
      prompts_unused: deepClone(raw.prompts_unused || []),
      extensions: deepClone(raw.extensions || base.extensions),
    };
  }

  const base = createDefaultPreset();
  const settings = {
    ...base.settings,
    max_context: Number(raw.openai_max_context ?? base.settings.max_context),
    max_completion_tokens: Number(raw.openai_max_tokens ?? base.settings.max_completion_tokens),
    reply_count: Number(raw.n ?? 1),
    should_stream: raw.stream_openai !== false,
    temperature: raw.temperature != null ? Number(raw.temperature) : base.settings.temperature,
    frequency_penalty: Number(raw.frequency_penalty ?? 0),
    presence_penalty: Number(raw.presence_penalty ?? 0),
    top_p: raw.top_p != null ? Number(raw.top_p) : 1,
    repetition_penalty: Number(raw.repetition_penalty ?? 1),
    min_p: Number(raw.min_p ?? 0),
    top_k: Number(raw.top_k ?? 0),
    top_a: Number(raw.top_a ?? 0),
    seed: raw.seed != null ? Number(raw.seed) : -1,
    squash_system_messages: Boolean(raw.squash_system_messages),
    reasoning_effort: raw.reasoning_effort || 'low',
    request_thoughts: Boolean(raw.show_thoughts),
    request_images: Boolean(raw.request_images),
    enable_function_calling: Boolean(raw.function_calling),
    enable_web_search: Boolean(raw.enable_web_search),
    continue_nudge_prompt: raw.continue_nudge_prompt ?? base.settings.continue_nudge_prompt,
    assistant_prefill: raw.assistant_prefill ?? '',
    wi_format: raw.wi_format ?? '{0}',
  };

  const rawPrompts = Array.isArray(raw.prompts) ? raw.prompts : [];
  const promptMap = new Map();
  for (const p of rawPrompts) {
    if (p && p.identifier) promptMap.set(p.identifier, p);
  }

  const convertPrompt = (p, enabledOverride) => {
    const id = String(p.identifier || p.id || `prompt_${Math.random().toString(36).slice(2, 8)}`);
    const isInChat = Number(p.injection_position) === 1;
    const enabled = enabledOverride !== undefined ? Boolean(enabledOverride) : p.enabled !== false;
    const role = ['system', 'user', 'assistant'].includes(p.role) ? p.role : 'system';
    const item = {
      id,
      name: String(p.name || id),
      enabled,
      role,
      position: isInChat
        ? {
            type: 'in_chat',
            depth: Number(p.injection_depth ?? 4),
            order: Number(p.injection_order ?? 100),
          }
        : { type: 'relative' },
    };
    if (!p.marker && !PLACEHOLDER_IDS.has(id)) {
      item.content = String(p.content ?? '');
    }
    const extra = {};
    if (p.marker) extra.marker = true;
    if (p.system_prompt) extra.system_prompt = true;
    if (p.forbid_overrides) extra.forbid_overrides = true;
    if (Array.isArray(p.injection_trigger) && p.injection_trigger.length) {
      extra.injection_trigger = [...p.injection_trigger];
    }
    if (Object.keys(extra).length) item.extra = extra;
    return item;
  };

  // 查找 character_id === 100001 的全局生效顺序，否则回退到最后一个 prompt_order
  const promptOrders = Array.isArray(raw.prompt_order) ? raw.prompt_order : [];
  let activeOrderEntry = promptOrders.find((o) => Number(o?.character_id) === 100001);
  if (!activeOrderEntry && promptOrders.length > 0) {
    activeOrderEntry = promptOrders[promptOrders.length - 1];
  }

  const orderedPrompts = [];
  const usedIds = new Set();

  if (activeOrderEntry && Array.isArray(activeOrderEntry.order)) {
    for (const ord of activeOrderEntry.order) {
      if (!ord || !ord.identifier) continue;
      const rawP = promptMap.get(ord.identifier);
      if (!rawP) continue;
      usedIds.add(ord.identifier);
      orderedPrompts.push(convertPrompt(rawP, ord.enabled));
    }
  } else {
    for (const p of rawPrompts) {
      if (!p || !p.identifier) continue;
      usedIds.add(p.identifier);
      orderedPrompts.push(convertPrompt(p, p.enabled));
    }
  }

  const unusedPrompts = [];
  for (const p of rawPrompts) {
    if (!p || !p.identifier || usedIds.has(p.identifier)) continue;
    unusedPrompts.push(convertPrompt(p, false));
  }

  const extensions = deepClone(raw.extensions || {});
  if (!Array.isArray(extensions.regex_scripts)) {
    // 兼容部分预设仅存在 SPreset.RegexBinding.regexes 中的情况
    const spRegexes = extensions?.SPreset?.RegexBinding?.regexes;
    extensions.regex_scripts = Array.isArray(spRegexes) ? deepClone(spRegexes) : [];
  }

  return {
    settings,
    prompts: orderedPrompts,
    prompts_unused: unusedPrompts,
    extensions,
  };
}

/**
 * 将标准 Preset 导出回 SillyTavern 原生 OpenAI 预设 JSON 格式
 */
export function exportToSillyTavernPreset(preset) {
  const s = preset.settings || {};
  const toRaw = (p) => {
    const isInChat = p.position?.type === 'in_chat';
    return {
      identifier: p.id,
      name: p.name,
      enabled: Boolean(p.enabled),
      role: p.role || 'system',
      content: p.content ?? '',
      system_prompt: Boolean(p.extra?.system_prompt || SYSTEM_PROMPT_IDS.has(p.id)),
      marker: Boolean(p.extra?.marker || PLACEHOLDER_IDS.has(p.id)),
      injection_position: isInChat ? 1 : 0,
      injection_depth: isInChat ? Number(p.position.depth ?? 4) : 4,
      injection_order: isInChat ? Number(p.position.order ?? 100) : 100,
      forbid_overrides: Boolean(p.extra?.forbid_overrides),
      ...(p.extra?.injection_trigger ? { injection_trigger: p.extra.injection_trigger } : {}),
    };
  };

  const allPrompts = [
    ...(preset.prompts || []).map(toRaw),
    ...(preset.prompts_unused || []).map(toRaw),
  ];

  return {
    temperature: s.temperature ?? 0.8,
    frequency_penalty: s.frequency_penalty ?? 0,
    presence_penalty: s.presence_penalty ?? 0,
    top_p: s.top_p ?? 1,
    top_k: s.top_k ?? 0,
    top_a: s.top_a ?? 0,
    min_p: s.min_p ?? 0,
    repetition_penalty: s.repetition_penalty ?? 1,
    openai_max_context: s.max_context ?? 128000,
    openai_max_tokens: s.max_completion_tokens ?? 4096,
    stream_openai: s.should_stream !== false,
    squash_system_messages: Boolean(s.squash_system_messages),
    reasoning_effort: s.reasoning_effort || 'low',
    show_thoughts: Boolean(s.request_thoughts),
    function_calling: Boolean(s.enable_function_calling),
    enable_web_search: Boolean(s.enable_web_search),
    seed: s.seed ?? -1,
    n: s.reply_count ?? 1,
    continue_nudge_prompt: s.continue_nudge_prompt ?? '',
    assistant_prefill: s.assistant_prefill ?? '',
    wi_format: s.wi_format ?? '{0}',
    prompts: allPrompts,
    prompt_order: [
      {
        character_id: 100001,
        order: (preset.prompts || []).map((p) => ({
          identifier: p.id,
          enabled: Boolean(p.enabled),
        })),
      },
    ],
    extensions: deepClone(preset.extensions || {}),
  };
}

/**
 * 评估酒馆预设常用宏：
 * {{// ...}}、{{setvar::k::v}}、{{getvar::k}}、{{trim}}、{{random::a::b}}、{{roll XdY}}、
 * {{user}}、{{char}}、{{lastUserMessage}}、{{lastMessageId}}、{{date}}、{{time}}
 */
function deterministicHash(str) {
  let h = 2166136261;
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

export function evaluatePresetMacros(text, ctx = {}) {
  let out = String(text ?? '');
  if (!out.includes('{{')) return out;

  const localVars = ctx.localVars || {};
  const chatVars = ctx.chatVars || {};
  const globalVars = ctx.globalVars || {};
  const now = new Date();
  const pad = (n) => String(n).padStart(2, '0');
  const dateStr = `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;
  const timeStr = `${pad(now.getHours())}:${pad(now.getMinutes())}`;
  const weekdays = ['星期日', '星期一', '星期二', '星期三', '星期四', '星期五', '星期六'];
  const weekdayStr = weekdays[now.getDay()];

  const hasVar = (key) => (key in localVars) || (key in chatVars) || (key in globalVars);
  const readVar = (key) => {
    if (key in localVars) return localVars[key];
    if (key in chatVars) return chatVars[key];
    if (key in globalVars) return globalVars[key];
    return '';
  };

  // 多轮展开以支持嵌套宏（对齐 SillyTavern 1.19.1 常用宏规范）
  for (let pass = 0; pass < 6; pass++) {
    const prev = out;

    // 1. 注释宏 {{// ...}} 与 {{trim}}（放在循环内，避免 {{setvar}} 内部含 {{trim}} 时外层无法匹配）
    out = out.replace(/\{\{\/\/[\s\S]*?\}\}/g, '');
    out = out.replace(/[ \t]*\r?\n?[ \t]*\{\{trim\}\}[ \t]*\r?\n?[ \t]*/gi, '');

    // 2. {{setvar::name::value}} / {{setglobalvar::name::value}}
    out = out.replace(/\{\{setvar::([^:{}]+)::((?:(?!\{\{|\}\})[\s\S])*)\}\}/gi, (_, k, v) => {
      localVars[String(k).trim()] = v;
      return '';
    });
    out = out.replace(/\{\{setglobalvar::([^:{}]+)::((?:(?!\{\{|\}\})[\s\S])*)\}\}/gi, (_, k, v) => {
      const key = String(k).trim();
      if (!ctx.dryRun) {
        globalVars[key] = v;
        if (typeof ctx.onGlobalVarSet === 'function') ctx.onGlobalVarSet(key, v);
      }
      return '';
    });

    // 3. {{addvar::name::val}} / {{incvar::name}} / {{decvar::name}}
    out = out.replace(/\{\{addvar::([^:{}]+)::((?:(?!\{\{|\}\})[\s\S])*)\}\}/gi, (_, k, v) => {
      const key = String(k).trim();
      const cur = readVar(key);
      const curNum = Number(cur);
      const addNum = Number(v);
      localVars[key] = Number.isFinite(curNum) && cur !== '' && Number.isFinite(addNum) && v.trim() !== ''
        ? String(curNum + addNum)
        : String(cur ?? '') + String(v);
      return '';
    });
    out = out.replace(/\{\{incvar::([^{}]+)\}\}/gi, (_, k) => {
      const key = String(k).trim();
      const next = (Number(readVar(key)) || 0) + 1;
      localVars[key] = String(next);
      return String(next);
    });
    out = out.replace(/\{\{decvar::([^{}]+)\}\}/gi, (_, k) => {
      const key = String(k).trim();
      const next = (Number(readVar(key)) || 0) - 1;
      localVars[key] = String(next);
      return String(next);
    });

    // 4. {{getvar::name}} / {{getglobalvar::name}}
    // 若同段文本内仍有未展开的 setvar/addvar，未赋值变量暂缓替换，避免同段嵌套赋值后的 getvar 抢跑变空
    const hasPendingWrite = /\{\{(?:setvar|setglobalvar|addvar|incvar|decvar)::/i.test(out);
    out = out.replace(/\{\{getvar::([^{}]+)\}\}/gi, (full, k) => {
      const key = String(k).trim();
      if (hasPendingWrite && !hasVar(key)) return full;
      return String(readVar(key) ?? '');
    });
    out = out.replace(/\{\{getglobalvar::([^{}]+)\}\}/gi, (full, k) => {
      const key = String(k).trim();
      if (hasPendingWrite && !(key in globalVars)) return full;
      return key in globalVars ? String(globalVars[key] ?? '') : '';
    });

    // 5. {{random::a::b::c}} & {{pick::a::b::c}}（固定种子选择）
    out = out.replace(/\{\{random::((?:(?!\{\{|\}\})[\s\S])*)\}\}/gi, (_, body) => {
      const parts = body.split('::');
      if (!parts.length) return '';
      return parts[Math.floor(Math.random() * parts.length)] ?? '';
    });
    out = out.replace(/\{\{pick::((?:(?!\{\{|\}\})[\s\S])*)\}\}/gi, (_, body) => {
      const parts = body.split('::');
      if (!parts.length) return '';
      const seedKey = `${ctx.lastMessageId ?? 0}:${body}`;
      return parts[deterministicHash(seedKey) % parts.length] ?? '';
    });

    // 6. {{roll XdY}} 或 {{roll:XdY}}
    out = out.replace(/\{\{roll[:\s]+(\d+)d(\d+)\}\}/gi, (_, cnt, sides) => {
      const c = Math.min(100, Math.max(1, Number(cnt) || 1));
      const s = Math.max(1, Number(sides) || 6);
      let sum = 0;
      for (let i = 0; i < c; i++) sum += Math.floor(Math.random() * s) + 1;
      return String(sum);
    });

    // 7. 基础内置宏（聊天、角色、日期时间、空白）
    out = out
      .replace(/\{\{user\}\}/gi, () => String(ctx.user ?? '你'))
      .replace(/\{\{persona\}\}/gi, () => String(ctx.persona ?? ''))
      .replace(/\{\{char\}\}/gi, () => String(ctx.char ?? ''))
      .replace(/\{\{lastUserMessage\}\}/gi, () => String(ctx.lastUserMessage ?? ''))
      .replace(/\{\{lastCharMessage\}\}/gi, () => String(ctx.lastCharMessage ?? ''))
      .replace(/\{\{lastMessage\}\}/gi, () => String(ctx.lastMessage ?? ''))
      .replace(/\{\{lastMessageId\}\}/gi, () => String(ctx.lastMessageId ?? 0))
      .replace(/\{\{date\}\}/gi, dateStr)
      .replace(/\{\{isodate\}\}/gi, dateStr)
      .replace(/\{\{time\}\}/gi, timeStr)
      .replace(/\{\{isotime\}\}/gi, `${timeStr}:${pad(now.getSeconds())}`)
      .replace(/\{\{weekday\}\}/gi, weekdayStr)
      .replace(/\{\{newline\}\}/gi, '\n')
      .replace(/\{\{space\}\}/gi, ' ');

    if (out === prev) break;
  }

  // 8. 兜底清理：未定义变量的 getvar/getglobalvar 与残余 {{trim}}
  out = out.replace(/\{\{getvar::([^{}]+)\}\}/gi, (_, k) => String(readVar(String(k).trim()) ?? ''));
  out = out.replace(/\{\{getglobalvar::([^{}]+)\}\}/gi, (_, k) => {
    const key = String(k).trim();
    return key in globalVars ? String(globalVars[key] ?? '') : '';
  });
  out = out.replace(/[ \t]*\r?\n?[ \t]*\{\{trim\}\}[ \t]*\r?\n?[ \t]*/gi, '');
  return out;
}

export class PresetEngine {
  constructor() {
    this.db = null;
    this.presets = new Map();
    this.activePresetName = '默认预设';
    this.inUsePreset = createDefaultPreset();
    this.options = {
      usePresetSampling: true,
      enablePresetRegex: true,
      enabledScriptIds: {},
    };
  }

  async init() {
    this._loadOptions();
    this.presets.set('默认预设', createDefaultPreset());

    try {
      this.db = await this._openDB();
      const rows = await this._idbGetAll();
      for (const row of rows) {
        if (row && row.name && row.data) {
          this.presets.set(row.name, normalizeSillyTavernPreset(row.data));
        }
      }
    } catch (err) {
      console.warn('[PresetEngine] IndexedDB unavailable, using memory only:', err);
    }

    // 加载/同步内置预设「绘绘绘绘绘」：若检测到用户曾在同名内置预设上做过本地修改，
    // 自动无损另存为「绘绘绘绘绘 (本地修改备份)」并保持当前启用，绝不静默覆盖用户心血
    const BUILTIN_HUI_VER = '261130.1';
    const savedBuiltinVer = localStorage.getItem('dl_builtin_preset_hui_ver');
    if (!this.presets.has('绘绘绘绘绘') || savedBuiltinVer !== BUILTIN_HUI_VER) {
      try {
        if (typeof fetch === 'function') {
          const res = await fetch('./data/builtin_preset_hui.json?v=' + BUILTIN_HUI_VER, { cache: 'no-store' });
          if (res.ok) {
            const rawBuiltin = await res.json();
            const normalized = normalizeSillyTavernPreset(rawBuiltin);
            if (this.presets.has('绘绘绘绘绘') && savedBuiltinVer !== BUILTIN_HUI_VER) {
              const existingHui = this.presets.get('绘绘绘绘绘');
              const buildSig = (p) => JSON.stringify({
                settings: p?.settings || {},
                prompts: (p?.prompts || []).map((x) => ({
                  id: x.id, name: x.name, enabled: Boolean(x.enabled), role: x.role,
                  position: x.position, content: x.content || '',
                })),
                regex: p?.extensions?.regex_scripts || [],
              });
              if (existingHui && buildSig(existingHui) !== buildSig(normalized)) {
                let backupName = '绘绘绘绘绘 (本地修改备份)';
                let seq = 2;
                while (this.presets.has(backupName)) {
                  backupName = `绘绘绘绘绘 (本地修改备份 ${seq++})`;
                }
                const backupCopy = deepClone(existingHui);
                this.presets.set(backupName, backupCopy);
                try { await this._idbPut(backupName, backupCopy); } catch (_) {}
                const curActive = localStorage.getItem(ACTIVE_PRESET_KEY);
                if (!curActive || curActive === '绘绘绘绘绘') {
                  try { localStorage.setItem(ACTIVE_PRESET_KEY, backupName); } catch (_) {}
                }
                if (typeof window !== 'undefined' && window.toastr?.info) {
                  window.toastr.info(`检测到你修改过默认预设，已自动为你保留至「${backupName}」并继续启用`, '预设保护');
                }
              }
            }
            this.presets.set('绘绘绘绘绘', normalized);
            try { await this._idbPut('绘绘绘绘绘', normalized); } catch (_) {}
            try { localStorage.setItem('dl_builtin_preset_hui_ver', BUILTIN_HUI_VER); } catch (_) {}
          }
        }
      } catch (err) {
        console.warn('[PresetEngine] failed to load builtin preset 绘绘绘绘绘:', err);
      }
    }

    const savedActive = localStorage.getItem(ACTIVE_PRESET_KEY);
    if (savedActive && this.presets.has(savedActive)) {
      this.activePresetName = savedActive;
    } else if (this.presets.has('绘绘绘绘绘')) {
      this.activePresetName = '绘绘绘绘绘';
    } else {
      this.activePresetName = '默认预设';
    }
    this.inUsePreset = deepClone(this.presets.get(this.activePresetName));
  }

  _loadOptions() {
    try {
      const raw = localStorage.getItem(PRESET_OPTS_KEY);
      if (raw) {
        this.options = { ...this.options, ...JSON.parse(raw) };
      }
    } catch (_) {}
  }

  saveOptions(partial = {}) {
    this.options = { ...this.options, ...partial };
    try {
      localStorage.setItem(PRESET_OPTS_KEY, JSON.stringify(this.options));
    } catch (_) {}
  }

  _openDB() {
    return new Promise((resolve, reject) => {
      if (typeof indexedDB === 'undefined') {
        reject(new Error('indexedDB not available'));
        return;
      }
      const req = indexedDB.open(PRESET_DB_NAME, 1);
      req.onupgradeneeded = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains(PRESET_STORE_NAME)) {
          db.createObjectStore(PRESET_STORE_NAME, { keyPath: 'name' });
        }
      };
      req.onsuccess = () => {
        const db = req.result;
        db.onversionchange = () => {
          try { db.close(); } catch (_) {}
        };
        resolve(db);
      };
      req.onerror = () => reject(req.error);
    });
  }

  _idbGetAll() {
    if (!this.db) return Promise.resolve([]);
    return new Promise((resolve, reject) => {
      const tx = this.db.transaction(PRESET_STORE_NAME, 'readonly');
      const req = tx.objectStore(PRESET_STORE_NAME).getAll();
      req.onsuccess = () => resolve(req.result || []);
      req.onerror = () => reject(req.error);
    });
  }

  _idbPut(name, data) {
    if (!this.db) return Promise.resolve();
    return new Promise((resolve, reject) => {
      const tx = this.db.transaction(PRESET_STORE_NAME, 'readwrite');
      const req = tx.objectStore(PRESET_STORE_NAME).put({ name, data, updatedAt: Date.now() });
      req.onsuccess = () => resolve();
      req.onerror = () => reject(req.error);
    });
  }

  _idbDelete(name) {
    if (!this.db) return Promise.resolve();
    return new Promise((resolve, reject) => {
      const tx = this.db.transaction(PRESET_STORE_NAME, 'readwrite');
      const req = tx.objectStore(PRESET_STORE_NAME).delete(name);
      req.onsuccess = () => resolve();
      req.onerror = () => reject(req.error);
    });
  }

  getPresetNames() {
    return Array.from(this.presets.keys());
  }

  getLoadedPresetName() {
    return this.activePresetName;
  }

  loadPreset(name) {
    if (!name || name === 'in_use' || !this.presets.has(name)) return false;
    this.activePresetName = name;
    this.inUsePreset = deepClone(this.presets.get(name));
    try {
      localStorage.setItem(ACTIVE_PRESET_KEY, name);
    } catch (_) {}
    return true;
  }

  getPreset(name = 'in_use') {
    if (name === 'in_use') return deepClone(this.inUsePreset);
    if (!this.presets.has(name)) {
      throw new Error(`Preset not found: ${name}`);
    }
    return deepClone(this.presets.get(name));
  }

  async createPreset(name, preset) {
    if (!name || name === 'in_use' || this.presets.has(name)) return false;
    const normalized = preset ? normalizeSillyTavernPreset(preset) : createDefaultPreset();
    this.presets.set(name, normalized);
    await this._idbPut(name, normalized);
    return true;
  }

  async createOrReplacePreset(name, preset) {
    if (!name) return false;
    const normalized = preset ? normalizeSillyTavernPreset(preset) : createDefaultPreset();
    if (name === 'in_use') {
      this.inUsePreset = deepClone(normalized);
      if (this.activePresetName && this.presets.has(this.activePresetName)) {
        this.presets.set(this.activePresetName, deepClone(normalized));
        await this._idbPut(this.activePresetName, normalized);
      }
      return false;
    }
    const created = !this.presets.has(name);
    this.presets.set(name, normalized);
    await this._idbPut(name, normalized);
    if (this.activePresetName === name) {
      this.inUsePreset = deepClone(normalized);
    }
    return created;
  }

  async importSillyTavernPreset(name, rawJson, { activate = true } = {}) {
    const cleanName = String(name || '未命名预设').replace(/\.json$/i, '').trim() || '未命名预设';
    const normalized = normalizeSillyTavernPreset(rawJson);
    this.presets.set(cleanName, normalized);
    await this._idbPut(cleanName, normalized);
    if (activate) {
      this.loadPreset(cleanName);
    }
    return { name: cleanName, preset: deepClone(normalized) };
  }

  async deletePreset(name) {
    if (!name || name === 'in_use' || name === '默认预设' || !this.presets.has(name)) return false;
    this.presets.delete(name);
    await this._idbDelete(name);
    if (this.activePresetName === name) {
      this.loadPreset('默认预设');
    }
    return true;
  }

  async renamePreset(oldName, newName) {
    if (!oldName || !newName || oldName === 'in_use' || oldName === '默认预设' || !this.presets.has(oldName)) {
      return false;
    }
    if (this.presets.has(newName)) return false;
    const data = this.presets.get(oldName);
    this.presets.delete(oldName);
    this.presets.set(newName, data);
    await this._idbDelete(oldName);
    await this._idbPut(newName, data);
    if (this.activePresetName === oldName) {
      this.activePresetName = newName;
      try {
        localStorage.setItem(ACTIVE_PRESET_KEY, newName);
      } catch (_) {}
    }
    return true;
  }

  async replacePreset(name, preset) {
    const normalized = normalizeSillyTavernPreset(preset);
    if (name === 'in_use') {
      this.inUsePreset = deepClone(normalized);
      // 同步持久化到当前已加载预设，避免刷新后丢失编辑
      if (this.activePresetName) {
        this.presets.set(this.activePresetName, deepClone(normalized));
        await this._idbPut(this.activePresetName, normalized);
      }
      return;
    }
    if (!this.presets.has(name)) {
      throw new Error(`Preset not found: ${name}`);
    }
    this.presets.set(name, deepClone(normalized));
    await this._idbPut(name, normalized);
    if (this.activePresetName === name) {
      this.inUsePreset = deepClone(normalized);
    }
  }

  async updatePresetWith(name, updater) {
    const current = this.getPreset(name);
    const next = typeof updater === 'function' ? await updater(current) : current;
    const finalPreset = next ?? current;
    await this.replacePreset(name, finalPreset);
    return this.getPreset(name);
  }

  async setPreset(name, partial) {
    const current = this.getPreset(name);
    const merged = deepMerge(current, partial);
    await this.replacePreset(name, merged);
    return this.getPreset(name);
  }

  persistInUseDebounced(delayMs = 150) {
    this._inUseDirty = true;
    if (this._inUseSaveTimer) clearTimeout(this._inUseSaveTimer);
    this._inUseSaveTimer = setTimeout(() => {
      this._inUseSaveTimer = null;
      this.flushPendingInUse().catch(() => {});
    }, Math.max(20, Number(delayMs) || 150));
  }

  async flushPendingInUse() {
    if (this._inUseSaveTimer) {
      clearTimeout(this._inUseSaveTimer);
      this._inUseSaveTimer = null;
    }
    if (!this._inUseDirty) return;
    this._inUseDirty = false;
    if (this.activePresetName && this.inUsePreset) {
      const snap = deepClone(this.inUsePreset);
      this.presets.set(this.activePresetName, snap);
      try { await this._idbPut(this.activePresetName, snap); } catch (_) {}
    }
  }

  getActiveRegexScripts() {
    if (!this.options.enablePresetRegex) return [];
    const list = this.inUsePreset?.extensions?.regex_scripts;
    return Array.isArray(list) ? list : [];
  }

  getActiveHelperScripts() {
    const th = this.inUsePreset?.extensions?.tavern_helper;
    let rawList = [];
    if (Array.isArray(th)) {
      const pair = th.find((item) => Array.isArray(item) && item[0] === 'scripts' && Array.isArray(item[1]));
      if (pair) rawList = pair[1];
    } else if (th && typeof th === 'object' && Array.isArray(th.scripts)) {
      rawList = th.scripts;
    }
    const flat = [];
    const walk = (nodes, parentEnabled = true) => {
      for (const n of nodes || []) {
        if (!n || typeof n !== 'object') continue;
        const selfEnabled = parentEnabled && n.enabled !== false;
        if (n.type === 'folder' && Array.isArray(n.scripts)) {
          walk(n.scripts, selfEnabled);
        } else if (n.content || n.script) {
          flat.push({ ...n, enabled: selfEnabled, content: n.content || n.script || '' });
        }
      }
    };
    walk(rawList, true);
    return flat;
  }

  async setHelperScriptEnabled(scriptIdOrName, enabled) {
    const preset = this.getPreset('in_use');
    const th = preset?.extensions?.tavern_helper;
    let rawList = null;
    if (Array.isArray(th)) {
      const pair = th.find((item) => Array.isArray(item) && item[0] === 'scripts' && Array.isArray(item[1]));
      if (pair) rawList = pair[1];
    } else if (th && typeof th === 'object' && Array.isArray(th.scripts)) {
      rawList = th.scripts;
    }
    if (!Array.isArray(rawList)) return false;
    let changed = false;
    const walk = (nodes) => {
      for (const n of nodes || []) {
        if (!n || typeof n !== 'object') continue;
        if (n.type === 'folder' && Array.isArray(n.scripts)) {
          walk(n.scripts);
        } else if (n.id === scriptIdOrName || n.name === scriptIdOrName) {
          n.enabled = Boolean(enabled);
          changed = true;
        }
      }
    };
    walk(rawList);
    if (changed) {
      await this.replacePreset('in_use', preset);
    }
    return changed;
  }

  getStats() {
    const p = this.inUsePreset;
    const prompts = p?.prompts || [];
    const enabledCount = prompts.filter((x) => x.enabled).length;
    const regexCount = (p?.extensions?.regex_scripts || []).filter((r) => !r.disabled && r.enabled !== false).length;
    return {
      activeName: this.activePresetName,
      totalPresets: this.presets.size,
      totalPrompts: prompts.length,
      enabledPrompts: enabledCount,
      activeRegexes: regexCount,
    };
  }
}
