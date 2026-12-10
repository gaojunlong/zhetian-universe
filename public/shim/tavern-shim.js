/**
 * 轻量酒馆兼容层（Shim，精确对齐 JS-Slash-Runner 4.12.2 @types 规范）：
 * 完整实现 SillyTavern.getContext()、TavernHelper 4.12.2 接口、TavernRegex 转换、
 * ScriptTree 管理、变量存储、OpenAI 兼容流式请求及本地 /api/worldinfo/get 与 /api/images/upload 拦截。
 */

import { bus, IFRAME_EVENTS, TAVERN_EVENTS } from './event-bus.js?v=1.0.6';
import { MvuPipeline } from '../core/mvu-pipeline.js?v=1.0.6';
import { LlmClient } from '../core/llm-client.js?v=1.0.6';
import { PromptPipeline } from '../core/prompt-pipeline.js?v=1.0.6';
import { installLocalApiFetchInterceptor } from '../core/local-api-proxy.js?v=1.0.6';
import { kvStore, extractChatPreviewSnippet } from '../core/storage-idb.js?v=1.0.6';
import {
  MVU_HOT_WINDOW_FLOORS,
  bumpFloorRevision,
  coldVarsStore,
  archiveColdMvuFloorsAsync,
  hydrateMvuFloorRangeAsync,
  saveChatChunkedAsync,
  loadChatChunkedAsync,
  loadChatChunkedSyncFallback,
  hydrateFullChatRecordAsync,
  deleteChatChunkedAsync,
} from '../core/chat-cold-store.js?v=1.0.6';
import { DEFAULT_CARD_ID, getCardStoragePrefix, rewriteScriptVendorImports } from '../core/card-manager.js?v=1.0.6';
import { PersonaManager } from '../core/persona-manager.js?v=1.0.6';
import {
  PresetEngine,
  evaluatePresetMacros,
  isPresetNormalPrompt,
  isPresetPlaceholderPrompt,
  isPresetSystemPrompt,
} from './preset-engine.js?v=1.0.6';

const API_CFG_KEY = 'dl_app_api_config';
const CHAT_STORE_PREFIX = 'dl_app_chat:';
export const MVU_FLOOR_SYNC_KEYS = Object.freeze([
  'stat_data',
  'display_data',
  'delta_data',
  'schema',
  'initialized_lorebooks',
  'snapshot',
  'ignore_cleanup',
]);
const MVU_FLOOR_SYNC_KEY_SET = new Set(MVU_FLOOR_SYNC_KEYS);

const DOULUO_SEE_LUCK_GFS = new Set(['未来模拟器', '深蓝加点', '诸天代打', '签到打卡', '抽奖']);
const DOULUO_GF_DEFAULTS = Object.freeze({
  未来模拟器: { 默认名: '推演者', 默认称呼: '宿主', 预设: '冷漠机械', 描述: '只陈述事实、数字与结论，不带情绪。' },
  深蓝加点: { 默认名: '深蓝', 默认称呼: '宿主', 预设: '冷漠机械', 描述: '只陈述事实、数字与结论，不带情绪。' },
  诸天代打: { 默认名: '接引使', 默认称呼: '宿主', 预设: '老练掌柜', 描述: '算盘精明、讲究契约，暗藏护短。' },
  签到打卡: { 默认名: '值日官', 默认称呼: '宿主', 预设: '温和引路', 描述: '平实稳重，按时点卯赐物。' },
  抽奖: { 默认名: '司命盘', 默认称呼: '宿主', 预设: '戏谑看客', 描述: '爱看手气起落，但报账分毫不差。' },
  跨时代聊天群: { 默认名: '群务官', 默认称呼: '诸位群友', 预设: '政务管事', 描述: '端庄肃穆的群务播报官，用语规范干练。' },
});

function isValidDouluoToken(s, disallow = []) {
  if (typeof s !== 'string') return false;
  const t = s.trim();
  if (!t || t.length > 12 || /[·\s/]/u.test(t)) return false;
  return !disallow.includes(t);
}

export function parseDouluoOpeningArchive(chatArr) {
  if (!Array.isArray(chatArr)) return { found: false, core: null, gf: null, gfMeta: null };
  const limit = Math.min(chatArr.length, 10);
  for (let i = 0; i < limit; i++) {
    const mes = String(chatArr[i]?.mes || '');
    const m = /<开局档案>([\s\S]*?)<\/开局档案>/u.exec(mes);
    if (!m) continue;
    const body = m[1];
    let core = null;
    const coreM = /^\s*叙事核心[：:]\s*([^\r\n]+)/mu.exec(body);
    if (coreM) {
      const candidate = coreM[1].trim().split('·')[0].trim();
      if (isValidDouluoToken(candidate, ['无核心', '无金手指'])) {
        core = candidate;
      }
    }
    let gf = null;
    let gfMeta = null;
    const gfM = /^\s*金手指[：:]\s*([^\r\n]+)/mu.exec(body);
    if (gfM) {
      const gfLine = gfM[1].trim();
      const headM = /^([^（(|\s·/]{1,12})/u.exec(gfLine);
      const candidateGf = headM ? headM[1].trim() : '';
      if (isValidDouluoToken(candidateGf, ['无金手指', '无核心'])) {
        gf = candidateGf;
        const sysNameM = /(?:系统|群主机器人)「([^」]{1,12})」/u.exec(gfLine);
        const callNameM = /称呼「([^」]{1,12})」/u.exec(gfLine);
        const groupNameM = /群名「([^」]{1,16})」/u.exec(gfLine);
        const groupCardM = /主角群名片「([^」]{1,16})」/u.exec(gfLine);
        gfMeta = {
          名字: sysNameM ? sysNameM[1].trim() : '',
          称呼: callNameM ? callNameM[1].trim() : '',
          群名: groupNameM ? groupNameM[1].trim() : '',
          群名片: groupCardM ? groupCardM[1].trim() : '',
        };
      }
    }
    return { found: true, core, gf, gfMeta };
  }
  return { found: false, core: null, gf: null, gfMeta: null };
}

function buildRecoveredGfBlock(gfType, archiveMeta = null, statRef = null, draftRef = null) {
  if (!isValidDouluoToken(gfType, ['无金手指', '无核心'])) return null;
  const startDate = String(statRef?.时空?.外界日期 || '').trim() || null;
  const heroName = String(statRef?.主角?.姓名 || '').trim() || '主角';
  try {
    const lib = typeof window !== 'undefined' ? window.DLOpening?.lib : null;
    if (lib && typeof lib.gfBlock === 'function') {
      const synthDraft = {
        ...(draftRef && typeof draftRef === 'object' ? draftRef : {}),
        姓名: heroName,
        魂力等级: Number(statRef?.主角?.魂力等级 || 10),
        金手指: gfType,
        金手指口吻: {
          ...(draftRef?.金手指口吻 || {}),
          ...(archiveMeta?.名字 ? { 名字: archiveMeta.名字 } : {}),
          ...(archiveMeta?.称呼 ? { 称呼: archiveMeta.称呼 } : {}),
        },
        聊天群: {
          ...(draftRef?.聊天群 || {}),
          ...(archiveMeta?.群名 ? { 群名: archiveMeta.群名 } : {}),
          ...(archiveMeta?.群名片 ? { 群名片: archiveMeta.群名片 } : {}),
        },
      };
      const built = lib.gfBlock(synthDraft, startDate);
      if (built && typeof built === 'object') return built;
    }
  } catch (_) {}

  const def = DOULUO_GF_DEFAULTS[gfType] || {
    默认名: gfType === '跨时代聊天群' ? '群务官' : '系统',
    默认称呼: gfType === '跨时代聊天群' ? '诸位群友' : '宿主',
    预设: gfType === '跨时代聊天群' ? '政务管事' : '冷漠机械',
    描述: '只陈述事实、数字与结论，不带情绪。',
  };
  const draftTone = (draftRef?.金手指口吻 && typeof draftRef.金手指口吻 === 'object') ? draftRef.金手指口吻 : {};
  const base = {
    类型: gfType,
    气运知情: DOULUO_SEE_LUCK_GFS.has(gfType),
    提醒: '',
    口吻: {
      名字: String(archiveMeta?.名字 || draftTone.名字 || def.默认名).slice(0, 8),
      称呼: String(archiveMeta?.称呼 || draftTone.称呼 || def.默认称呼).slice(0, 8),
      预设: String(draftTone.预设 || def.预设).slice(0, 16),
      描述: String(draftTone.描述 || def.描述).slice(0, 120),
    },
    任务: [],
    待入账: [],
    入账记录: [],
  };
  if (gfType === '未来模拟器') {
    base.推演 = { 剩余: 1, 上次补给: startDate, 报告: null };
  } else if (gfType === '深蓝加点') {
    const lv = Math.max(1, Math.min(150, Math.round(Number(statRef?.主角?.魂力等级) || 10)));
    base.加点 = {
      可用: 0,
      累计: 0,
      面板: {
        魂力: { 类别: '修为', 层次: `${lv} 级`, 进度: 0, 投入: 0 },
        体魄: { 类别: '体魄', 层次: '入门', 进度: 0, 投入: 0 },
        精神力: { 类别: '精神', 层次: '入门', 进度: 0, 投入: 0 },
      },
    };
  } else if (gfType === '诸天代打') {
    base.代打 = { 冷却至: null, 底牌: '未用', 请求: null, 上身中: null, 承载上限: 21, 加成: { 冷却缩短: 0, 多上身: 0 }, 记录: [] };
  } else if (gfType === '签到打卡') {
    base.签到 = { 上次: null, 连签: 0, 累计: 0, 首签: [], 今日: '未签' };
  } else if (gfType === '抽奖') {
    base.抽奖 = { 券: 1, 上次免费: startDate, 累计: 0, 距红保底: 10, 距金保底: 50, 未出彩: 0, 最近: [] };
  } else if (gfType === '跨时代聊天群') {
    const draftGroup = (draftRef?.聊天群 && typeof draftRef.聊天群 === 'object') ? draftRef.聊天群 : {};
    base.聊天群 = {
      群名: String(archiveMeta?.群名 || draftGroup.群名 || '万载斗罗听道群').slice(0, 12),
      群名片: String(archiveMeta?.群名片 || draftGroup.群名片 || heroName).slice(0, 12),
      人设: String(draftGroup.人设 || '').slice(0, 60),
      威望: 20,
      威望档: '初识',
      群友: [],
      剧透: [],
    };
  }
  return base;
}

function isMvuOnlyFloorPayload(obj) {
  if (!obj || typeof obj !== 'object' || Array.isArray(obj)) return false;
  const keys = Object.keys(obj);
  if (keys.length === 0 || !('stat_data' in obj)) return false;
  return keys.every((k) => MVU_FLOOR_SYNC_KEY_SET.has(k));
}
const GLOBAL_VARS_KEY = 'dl_app_global_vars';
const SCRIPT_VARS_KEY = 'dl_app_script_vars_v1';
const REGEX_STORE_KEY = 'dl_app_tavern_regexes_v2';
const SCRIPTS_STORE_KEY = 'dl_app_script_trees_v2';
const DISABLED_CARD_SCRIPTS_KEY = 'dl_disabled_card_scripts_v1';
const CARD_SCRIPTS_HEALED_KEY = 'dl_app_card_scripts_healed_v201';
const CARD_SCRIPTS_HEAL_VERSION = 'v2';
export const GLOBAL_REGEX_STORE_KEY = 'dl_app_global_tavern_regexes_v1';
export const GLOBAL_SCRIPTS_STORE_KEY = 'dl_app_global_script_trees_v1';
export const GLOBAL_SCRIPT_VARS_KEY = 'dl_app_global_script_vars_v1';
const IMAGE_STORE_PREFIX = 'dl_app_img:';
const EXT_SETTINGS_KEY = 'dl_app_extension_settings_v1';

import {
  deepClone,
  deepMerge,
  normalizeTavernRegex,
  escapeRegexLiteral,
  formatMarkdownToHtml,
  extractReasoningFromText,
  repairUnclosedDisplayTags,
  stripHiddenDisplayTags,
} from './tavern/formatters.js?v=1.0.6';
import { installTavernGlobals } from './tavern/globals-bridge.js?v=1.0.6';

export { formatMarkdownToHtml, extractReasoningFromText };

export class TavernShimRuntime {
  constructor({
    cardMeta,
    rawRegexes = [],
    worldbook,
    presetEngine,
    onRenderChat,
    cardId = DEFAULT_CARD_ID,
    kvStoreRef = null,
    coldVarsStoreRef = coldVarsStore,
  }) {
    this.cardMeta = cardMeta;
    this.cardId = cardId || cardMeta?.cardId || DEFAULT_CARD_ID;
    this._ns = getCardStoragePrefix(this.cardId);
    this._kvStore = kvStoreRef || (typeof window !== 'undefined' && window.__dlKvStore) || kvStore;
    this._coldVarsStore = coldVarsStoreRef || coldVarsStore;
    this._chatChunkState = null;
    this._chatSaveTimer = null;
    this._chatSaveDirty = false;
    this._chatSaveInFlight = null;
    this._lastChunkWriteStats = { writtenChunks: 0, totalChunks: 0 };
    this._unregisterFlushHook = this._kvStore?.registerFlushHook?.(() => this.flushChatSave());
    this.worldbook = worldbook;
    this.presetEngine = presetEngine || new PresetEngine();
    this.personaManager = new PersonaManager();
    this.onRenderChat = onRenderChat || (() => {});

    this.charName = cardMeta.name || '斗罗宇宙';
    this.charAvatarId = `${this.charName}.png`;

    this.chatId = 'save_default';
    this.chatName = '';
    this.chat = [];
    this.chatVariables = {};
    this.globalVariables = this._loadJSON(this._ns + GLOBAL_VARS_KEY, {});
    this._mvuExtraAttemptSeq = 0;
    this.scriptVariables = this._loadJSON(this._ns + SCRIPT_VARS_KEY, {});
    this.globalScriptVariables = this._loadJSON(GLOBAL_SCRIPT_VARS_KEY, {});
    const rawGlobalRx = this._loadJSON(GLOBAL_REGEX_STORE_KEY, []);
    this.globalTavernRegexes = (Array.isArray(rawGlobalRx) ? rawGlobalRx : []).map((r, i) => ({
      ...normalizeTavernRegex(r, 20000 + i),
      scope: 'global',
    }));
    this.defaultRawRegexes = deepClone(rawRegexes || []);
    this.tavernRegexes = this._loadJSON(
      this._ns + REGEX_STORE_KEY,
      (rawRegexes || []).map((r, i) => normalizeTavernRegex(r, i))
    );
    // 自动修复旧版将 markdownOnly+promptOnly 同为 true 误解析为未选目标的缓存条目
    let healedRx = false;
    for (const r of this.tavernRegexes) {
      if (r && r.destination && !r.destination.display && !r.destination.prompt) {
        const defMatch = this.defaultRawRegexes.find((d) => d.id === r.id || d.scriptName === r.script_name);
        if (defMatch && defMatch.markdownOnly && defMatch.promptOnly) {
          r.destination = { display: true, prompt: true };
          healedRx = true;
        }
      }
    }
    // 若用户保留了自导入/工坊正则但缺少内置卡默认正则（如卡版本升级后），自动补齐默认正则而不覆盖自定义项
    const normDefaults = (rawRegexes || []).map((r, i) => normalizeTavernRegex(r, i));
    const missingDefaultRx = normDefaults.filter((d) => !this.tavernRegexes.some((r) => (d.id && r?.id === d.id) || (d.script_name && r?.script_name === d.script_name)));
    // 同步内置正则的移动端样式热修复补丁（按标记原位更新，完整保留顺序、开关状态及用户自导入正则）
    const MOBILE_PATCH_MARKERS = ['/* dl-mobile-v1 */'];
    for (const d of normDefaults) {
      if (!d || !d.replace_string) continue;
      const marker = MOBILE_PATCH_MARKERS.find((m) => d.replace_string.includes(m));
      if (!marker) continue;
      const cached = this.tavernRegexes.find((r) => (d.id && r?.id === d.id) || (d.script_name && r?.script_name === d.script_name));
      if (cached && typeof cached.replace_string === 'string' && !cached.replace_string.includes(marker)) {
        cached.replace_string = d.replace_string;
        healedRx = true;
      }
    }
    if (missingDefaultRx.length > 0 && Array.isArray(this.tavernRegexes)) {
      this.tavernRegexes = [...missingDefaultRx, ...this.tavernRegexes];
      healedRx = true;
    }
    // 兼容旧版将 scope==='global' 混存于单卡正则表中的数据，自动无损迁移至跨卡全局正则表
    if (Array.isArray(this.tavernRegexes)) {
      const legacyGlobalRx = this.tavernRegexes.filter((r) => r && r.scope === 'global');
      if (legacyGlobalRx.length > 0) {
        let globalAdded = false;
        for (const gr of legacyGlobalRx) {
          const dup = this.globalTavernRegexes.some(
            (x) => (gr.id && x.id === gr.id) || (gr.script_name && x.script_name === gr.script_name && x.find_regex === gr.find_regex)
          );
          if (!dup) {
            this.globalTavernRegexes.push({ ...normalizeTavernRegex(gr, 20000 + this.globalTavernRegexes.length), scope: 'global' });
            globalAdded = true;
          }
        }
        if (globalAdded) {
          this._saveJSON(GLOBAL_REGEX_STORE_KEY, this.globalTavernRegexes);
        }
        this.tavernRegexes = this.tavernRegexes
          .filter((r) => !r || r.scope !== 'global')
          .map((r, i) => ({ ...normalizeTavernRegex(r, i), scope: 'character' }));
        healedRx = true;
      } else {
        for (const r of this.tavernRegexes) {
          if (r && typeof r === 'object') r.scope = 'character';
        }
      }
    }
    if (healedRx) this._saveJSON(this._ns + REGEX_STORE_KEY, this.tavernRegexes);
    const rawGlobalTrees = this._loadJSON(GLOBAL_SCRIPTS_STORE_KEY, []);
    this.globalScriptTrees = Array.isArray(rawGlobalTrees) ? rawGlobalTrees : [];
    this.scriptTrees = this._loadJSON(
      this._ns + SCRIPTS_STORE_KEY,
      (cardMeta.scripts || []).map((s) => ({
        type: 'script',
        id: s.id || `script_${s.index}`,
        name: s.name,
        enabled: s.enabled,
        info: s.info || '',
        content: s.content || '',
        button: s.button || { enabled: Boolean((s.buttons || []).length), buttons: s.buttons || [] },
        data: s.data && typeof s.data === 'object' ? deepClone(s.data) : {},
        export_with: { data: false, button: true },
      }))
    );
    // 确保内置卡脚本清单齐全的同时，完整保留玩家自导入与创意工坊脚本
    if (Array.isArray(this.scriptTrees) && Array.isArray(cardMeta.scripts) && cardMeta.scripts.length > 0) {
      const existingNames = new Set();
      const existingIds = new Set();
      const scanTree = (nodes) => {
        for (const n of nodes || []) {
          if (!n) continue;
          if (n.type === 'folder' && Array.isArray(n.scripts)) scanTree(n.scripts);
          else {
            if (n.name) existingNames.add(String(n.name).trim());
            if (n.id) existingIds.add(String(n.id));
          }
        }
      };
      scanTree(this.scriptTrees);
      const missingBuiltinScripts = cardMeta.scripts
        .filter((s) => !existingIds.has(String(s.id || `script_${s.index}`)) && !existingNames.has(String(s.name || '').trim()))
        .map((s) => ({
          type: 'script',
          id: s.id || `script_${s.index}`,
          name: s.name,
          enabled: s.enabled,
          info: s.info || '',
          content: s.content || '',
          button: s.button || { enabled: Boolean((s.buttons || []).length), buttons: s.buttons || [] },
          data: s.data && typeof s.data === 'object' ? deepClone(s.data) : {},
          export_with: { data: false, button: true },
        }));
      if (missingBuiltinScripts.length > 0) {
        this.scriptTrees = [...missingBuiltinScripts, ...this.scriptTrees];
        this._saveJSON(this._ns + SCRIPTS_STORE_KEY, this.scriptTrees);
      }
    }

    this.injectedPrompts = new Map();
    this.currentScript = { index: 0, name: 'mvu', buttons: [] };
    this.scriptButtonsMap = new Map();
    this.extensionPrompts = new Map();
    this._messageFormatterHooks = [];
    this._messageFormatterSeq = 0;
    this.messageFormatter = {
      stage: {
        BEFORE_REGEX: 'beforeRegex',
        AFTER_REGEX: 'afterRegex',
        AFTER_MARKDOWN: 'afterMarkdown',
      },
      order: {
        EARLIEST: 0,
        EARLY: 25,
        NORMAL: 50,
        LATE: 75,
        LATEST: 100,
      },
      BEFORE_REGEX: 'beforeRegex',
      AFTER_REGEX: 'afterRegex',
      AFTER_MARKDOWN: 'afterMarkdown',
      addHook: (fn, opts = {}) => {
        if (typeof fn !== 'function') return () => {};
        const stage = String(opts?.stage || 'beforeRegex');
        const order = Number.isFinite(Number(opts?.order)) ? Number(opts.order) : 50;
        const entry = { fn, stage, order, seq: ++this._messageFormatterSeq };
        this._messageFormatterHooks.push(entry);
        return () => {
          const idx = this._messageFormatterHooks.indexOf(entry);
          if (idx >= 0) this._messageFormatterHooks.splice(idx, 1);
        };
      },
      registerHook: (stage, fn, order = 50) => {
        if (typeof stage === 'function') return this.messageFormatter.addHook(stage, fn || {});
        return this.messageFormatter.addHook(fn, { stage, order });
      },
      removeHook: (fn) => {
        this._messageFormatterHooks = this._messageFormatterHooks.filter((h) => h.fn !== fn);
      },
      runStage: (stage, text, info = {}) => {
        let cur = String(text ?? '');
        const list = this._messageFormatterHooks
          .filter((h) => h.stage === stage)
          .sort((a, b) => (a.order - b.order) || (a.seq - b.seq));
        for (const h of list) {
          try {
            const res = h.fn(cur, info);
            if (typeof res === 'string') cur = res;
          } catch (err) {
            console.warn(`[TavernShim] messageFormatter hook error (${stage}):`, err);
          }
        }
        return cur;
      },
    };
    this.extensionEngine = null;
    this.disabledCardScripts = new Set(
      this._loadJSON(
        this._ns + DISABLED_CARD_SCRIPTS_KEY,
        this._ns ? [] : this._loadJSON(DISABLED_CARD_SCRIPTS_KEY, [])
      )
    );
    this._loadedBuiltinScriptFiles = new Set();
    this._staticBootCompleted = false;
    this._builtinModuleImporter = null;
    this._healBuiltinScriptEnabledState();
    this.loadedGlobalScriptIds = new Set();
    this.loadedWorkshopScriptIds = new Set();
    this.loadedPresetScriptIds = new Set();
    this._presetScriptHandles = new Map();
    this._regexCache = new Map();
    this._cachedPresetRef = null;
    this._cachedPresetRegexes = [];
    this._quotaWarned = false;
    this.lorebookSettings = {
      selected_global_lorebooks: [],
      scan_depth: 2,
      context_percentage: 25,
      budget_cap: 0,
      min_activations: 0,
      max_depth: 0,
      max_recursion_steps: 0,
      insertion_strategy: 'character_first',
      include_names: false,
      recursive: true,
      case_sensitive: false,
      match_whole_words: false,
      use_group_scoring: false,
      overflow_alert: false,
    };
    this.extensionSettings = this._loadJSON(EXT_SETTINGS_KEY, {});
    if (!this.extensionSettings.mvu_settings || typeof this.extensionSettings.mvu_settings !== 'object') {
      this.extensionSettings.mvu_settings = {
        更新方式: '随AI输出',
        额外模型解析配置: {
          模型来源: '与插头相同',
          api地址: '',
          密钥: '',
          模型名称: '',
          最大回复token数: 4096,
          温度: 0.2,
          启用自动请求: true,
        },
      };
    }
    this.chatMetadata = {};
    this._ensureChatMetadataBridge();
    this.apiConfig = this._loadJSON(API_CFG_KEY, {
      baseUrl: 'https://api.openai.com/v1',
      apiKey: '',
      model: 'gpt-4o-mini',
      stream: true,
      usePresetSampling: true,
      temperature: 0.8,
      topP: 1,
      maxTokens: 4096,
      maxContext: 128000,
      frequencyPenalty: 0,
      presencePenalty: 0,
    });
    this.mvuPipeline = new MvuPipeline(this);
    this.llmClient = new LlmClient(this);
    this.promptPipeline = new PromptPipeline(this);
  }

  saveExtensionSettings() {
    if (this._extSettingsTimer) {
      clearTimeout(this._extSettingsTimer);
      this._extSettingsTimer = null;
    }
    this._extSettingsDirty = false;
    this._saveJSON(EXT_SETTINGS_KEY, this.extensionSettings);
    try { bus.emit(TAVERN_EVENTS.SETTINGS_UPDATED, this.extensionSettings); } catch (_) {}
  }

  saveExtensionSettingsDebounced(delayMs = 1050) {
    this._extSettingsDirty = true;
    if (this._extSettingsTimer) clearTimeout(this._extSettingsTimer);
    this._extSettingsTimer = setTimeout(() => {
      this._extSettingsTimer = null;
      if (this._extSettingsDirty) {
        this._extSettingsDirty = false;
        this._saveJSON(EXT_SETTINGS_KEY, this.extensionSettings);
        try { bus.emit(TAVERN_EVENTS.SETTINGS_UPDATED, this.extensionSettings); } catch (_) {}
      }
    }, Math.max(50, Number(delayMs) || 1050));
  }

  flushExtensionSettings() {
    if (this._extSettingsTimer || this._extSettingsDirty) {
      this.saveExtensionSettings();
    }
  }

  getMvuSettings() {
    const cur = this.extensionSettings.mvu_settings || {};
    const extra = cur.额外模型解析配置 || {};
    return {
      更新方式: cur.更新方式 === '额外模型解析' ? '额外模型解析' : '随AI输出',
      额外模型解析配置: {
        模型来源: extra.模型来源 === '自定义' ? '自定义' : (extra.模型来源 === '更多' ? '更多' : '与插头相同'),
        api地址: extra.api地址 || '',
        密钥: extra.密钥 || '',
        模型名称: extra.模型名称 || '',
        最大回复token数: Number(extra.最大回复token数) || 4096,
        温度: extra.温度 != null && Number.isFinite(Number(extra.温度)) ? Number(extra.温度) : 0.2,
        启用自动请求: extra.启用自动请求 !== false,
        兼容假流式: extra.兼容假流式 !== undefined ? Boolean(extra.兼容假流式) : undefined,
        最小请求字数: Number.isFinite(Number(extra.最小请求字数)) ? Math.max(0, Number(extra.最小请求字数)) : 0,
        触发标签: typeof extra.触发标签 === 'string' ? extra.触发标签 : '',
        应答格式: typeof extra.应答格式 === 'string' && extra.应答格式 ? extra.应答格式 : '聊天消息',
        破限方案: typeof extra.破限方案 === 'string' && extra.破限方案 ? extra.破限方案 : '使用内置破限',
        max_chat_history: Number.isFinite(Number(extra.max_chat_history)) ? Math.max(2, Number(extra.max_chat_history)) : 2,
      },
    };
  }

  saveMvuSettings(next) {
    const baseCur = this.extensionSettings.mvu_settings || {};
    const incoming = next || {};
    const merged = deepMerge(deepMerge(baseCur, this.getMvuSettings()), incoming);
    if (merged.额外模型解析配置 && merged.额外模型解析配置.兼容假流式 === undefined) {
      delete merged.额外模型解析配置.兼容假流式;
    }
    this.extensionSettings.mvu_settings = merged;
    this.saveExtensionSettings();
    // 驱动已挂载的 mvu-bundle.js Pinia store 重新读取 SillyTavern.extensionSettings.mvu_settings
    try {
      const uniqueKey = 'th_unique_check.MVU变量框架';
      const prefSet = typeof window !== 'undefined' ? window[uniqueKey] : null;
      if (prefSet instanceof Set && prefSet.size > 0) {
        const activeId = Array.from(prefSet).pop();
        if (activeId) {
          bus.emit(uniqueKey, '');
          Promise.resolve().then(() => {
            try { bus.emit(uniqueKey, activeId); } catch (_) {}
          });
        }
      }
    } catch (_) {}
    return this.getMvuSettings();
  }

  async fetchModelList(baseUrl, apiKey) {
    return this.llmClient.fetchModelList(baseUrl, apiKey);
  }
  _loadJSON(key, fallback) {
    const store = this._kvStore || kvStore;
    try {
      if (store && (store.cache.has(key) || key === EXT_SETTINGS_KEY || key === GLOBAL_SCRIPTS_STORE_KEY || key === GLOBAL_REGEX_STORE_KEY || key === GLOBAL_SCRIPT_VARS_KEY)) {
        const cached = store.getSync(key, undefined);
        if (cached !== undefined && cached !== null) {
          return deepClone(cached);
        }
      }
      const raw = typeof localStorage !== 'undefined' ? localStorage.getItem(key) : null;
      return raw ? JSON.parse(raw) : deepClone(fallback);
    } catch (_) {
      return deepClone(fallback);
    }
  }

  _saveJSON(key, val) {
    const store = this._kvStore || kvStore;
    // 拓展配置、全局脚本/正则与角色卡脚本树直走大容量 IndexedDB，跳过主线程同步 JSON.stringify 与二次 JSON.parse
    const isGlobalDirectKey = key === GLOBAL_SCRIPTS_STORE_KEY || key === GLOBAL_REGEX_STORE_KEY || key === GLOBAL_SCRIPT_VARS_KEY;
    const directIdb = Boolean(store?.db) && (key === EXT_SETTINGS_KEY || isGlobalDirectKey || String(key).endsWith(SCRIPTS_STORE_KEY));
    let serialized = directIdb ? '' : JSON.stringify(val);
    if ((key === EXT_SETTINGS_KEY || isGlobalDirectKey || String(key).endsWith(SCRIPTS_STORE_KEY) || serialized.length > 512 * 1024) && store?.db) {
      try {
        store.set(key, deepClone(val), 200);
        try { localStorage.removeItem(key); } catch (_) {}
        return;
      } catch (idbErr) {
        console.warn('[Shim] kvStore save failed for extensionSettings, fallback to localStorage:', idbErr);
      }
    }
    if (typeof localStorage === 'undefined') {
      if (store?.set) {
        try { store.set(key, deepClone(val), 200); } catch (_) {}
      }
      return;
    }
    if (!serialized) serialized = JSON.stringify(val);
    try {
      localStorage.setItem(key, serialized);
    } catch (err) {
      const isQuota = err?.name === 'QuotaExceededError' || String(err).toLowerCase().includes('quota');
      if (isQuota && store?.db) {
        try {
          store.set(key, deepClone(val), 200);
          try { localStorage.removeItem(key); } catch (_) {}
          console.info('[Shim] localStorage 配额不足，已自动迁移至大容量 IndexedDB:', key);
          return;
        } catch (spillErr) {
          console.warn('[Shim] kvStore overflow migration failed:', key, spillErr);
        }
      }
      console.warn('[Shim] localStorage save failed:', key, err);
      if (!this._quotaWarned && isQuota) {
        this._quotaWarned = true;
        window.toastr?.warning?.('浏览器本地存储空间已满，建议新建存档或清理旧存档', '存储提醒');
      }
    }
  }

  saveApiConfig(cfg) {
    this.apiConfig = { ...this.apiConfig, ...cfg };
    this._saveJSON(API_CFG_KEY, this.apiConfig);
  }

  getLastChatId() {
    try {
      return String(localStorage.getItem(this._ns + 'dl_app_last_chat_id') || '').trim();
    } catch (_) {
      return '';
    }
  }

  _ensureChatMetadataBridge(rawMeta = null) {
    if (rawMeta && typeof rawMeta === 'object' && rawMeta !== this.chatMetadata) {
      this.chatMetadata = rawMeta;
    }
    if (!this.chatMetadata || typeof this.chatMetadata !== 'object') {
      this.chatMetadata = {};
    }
    const desc = Object.getOwnPropertyDescriptor(this.chatMetadata, 'variables');
    if (desc && 'value' in desc && desc.value && typeof desc.value === 'object') {
      this.chatVariables = {
        ...desc.value,
        ...(this.chatVariables && typeof this.chatVariables === 'object' ? this.chatVariables : {}),
      };
      delete this.chatMetadata.variables;
    }
    if (!desc || typeof desc.get !== 'function') {
      Object.defineProperty(this.chatMetadata, 'variables', {
        enumerable: true,
        configurable: true,
        get: () => this.chatVariables,
        set: (val) => {
          this.chatVariables = (val && typeof val === 'object') ? val : {};
        },
      });
    }
    return this.chatMetadata;
  }

  _getChatStoreKey(chatId = this.chatId) {
    return `${this._ns}${CHAT_STORE_PREFIX}${chatId}`;
  }

  _applyLoadedChatRecord(saved, opts = {}) {
    if (saved && Array.isArray(saved.chat) && saved.chat.length > 0) {
      this.chat = saved.chat;
      const metaCopy = (saved.chatMetadata && typeof saved.chatMetadata === 'object') ? { ...saved.chatMetadata } : {};
      const metaVars = (metaCopy.variables && typeof metaCopy.variables === 'object') ? metaCopy.variables : {};
      delete metaCopy.variables;
      this.chatVariables = {
        ...metaVars,
        ...((saved.chatVariables && typeof saved.chatVariables === 'object') ? saved.chatVariables : {}),
      };
      this.chatMetadata = metaCopy;
      this._ensureChatMetadataBridge();
      this.chatName = typeof saved.name === 'string' ? saved.name : '';
      this._chatChunkState = saved.chunkState || null;
      return true;
    }

    const firstMes = this.cardMeta.first_mes || '<开局创建角色>';
    const altGreetings = Array.isArray(this.cardMeta.alternate_greetings)
      ? this.cardMeta.alternate_greetings.filter((g) => typeof g === 'string' && g.trim())
      : [];
    const initSwipes = [firstMes, ...altGreetings];
    this.chat = [
      {
        name: this.charName,
        is_user: false,
        mes: firstMes,
        swipes: initSwipes,
        swipe_id: 0,
        variables: initSwipes.map(() => ({})),
        extra: {},
      },
    ];
    this.chatVariables = {};
    this.chatMetadata = {};
    this._ensureChatMetadataBridge();
    this.chatName = typeof opts?.name === 'string' ? opts.name.trim() : '';
    this._chatChunkState = null;
    this.saveChat();
    return false;
  }

  loadChat(chatId = 'save_default', opts = {}) {
    const prevKey = this.chatId && this.chatId !== chatId ? this._getChatStoreKey(this.chatId) : '';
    if (this._chatSaveDirty) {
      this.flushChatSave();
    }
    if (prevKey) {
      this._kvStore?.evictFromCache?.(prevKey);
    }
    this.chatId = chatId;
    this.worldbook.setChatId(chatId);
    try { localStorage.setItem(this._ns + 'dl_app_last_chat_id', chatId); } catch (_) {}
    const fullKey = this._getChatStoreKey(chatId);
    const saved = loadChatChunkedSyncFallback(this._kvStore, fullKey);
    this._applyLoadedChatRecord(saved, opts);
  }

  async loadChatAsync(chatId = 'save_default', opts = {}) {
    const prevKey = this.chatId && this.chatId !== chatId ? this._getChatStoreKey(this.chatId) : '';
    await this.flushChatSave();
    if (prevKey) {
      this._kvStore?.evictFromCache?.(prevKey);
    }
    this.chatId = chatId;
    this.worldbook.setChatId(chatId);
    try { localStorage.setItem(this._ns + 'dl_app_last_chat_id', chatId); } catch (_) {}
    const fullKey = this._getChatStoreKey(chatId);
    const saved = await loadChatChunkedAsync(this._kvStore, fullKey);
    const loadedExisting = this._applyLoadedChatRecord(saved, opts);
    if (loadedExisting) {
      await this.ensureHotWindowHydrated();
      if (this.chat.length > MVU_HOT_WINDOW_FLOORS) {
        const archived = await archiveColdMvuFloorsAsync(fullKey, this.chat, this._coldVarsStore);
        if (archived.archivedCount > 0) {
          this.saveChat();
        }
      }
    }
    return loadedExisting;
  }

  async hydrateFloorVariablesRange(startIdx, endIdx) {
    const fullKey = this._getChatStoreKey(this.chatId);
    return hydrateMvuFloorRangeAsync(fullKey, this.chat, startIdx, endIdx, this._coldVarsStore);
  }

  async ensureHotWindowHydrated() {
    if (!Array.isArray(this.chat) || this.chat.length === 0) return 0;
    const end = this.chat.length - 1;
    const start = Math.max(0, this.chat.length - MVU_HOT_WINDOW_FLOORS);
    return this.hydrateFloorVariablesRange(start, end);
  }

  async onFloorsTruncated(truncatedFromIdx) {
    const fullKey = this._getChatStoreKey(this.chatId);
    await this._coldVarsStore?.deleteFromFloorAsync?.(fullKey, truncatedFromIdx);
    await this.ensureHotWindowHydrated();
  }

  saveChat({ immediate = false } = {}) {
    if (this._suppressSaveChat) return undefined;
    this._ensureChatMetadataBridge();
    const store = this._kvStore || kvStore;
    const fullKey = this._getChatStoreKey(this.chatId);
    const now = Date.now();
    const cleanFloors = Array.isArray(this.chat)
      ? this.chat.filter((m) => m && (!m._isPlaceholder || m._isInplaceSwipe))
      : [];
    const lastMsg = cleanFloors.length > 0 ? cleanFloors[cleanFloors.length - 1] : null;
    const achUnlocked = this.chatVariables?.['斗罗成就']?.解锁 || this.chatVariables?.['蛊真人成就']?.本局?.解锁 || null;

    // 同步更新轻量索引摘要，确保紧随 saveChat() 之后的存档列表读取、楼层数展示与 /api/characters/chats 零延迟立即可见
    store?.updateChatSummary?.(fullKey, {
      key: fullKey,
      name: this.chatName || '',
      updatedAt: now,
      totalFloors: cleanFloors.length,
      preview: extractChatPreviewSnippet(cleanFloors),
      lastMes: lastMsg?.mes ? String(lastMsg.mes).slice(0, 200) : '',
      unlockedAchievements: achUnlocked && typeof achUnlocked === 'object' ? achUnlocked : null,
      _chunkedV2: true,
      chunkCount: Math.ceil(cleanFloors.length / 50),
      chunkSize: 50,
    });

    this._chatSaveDirty = true;
    if (this._chatSaveTimer) {
      clearTimeout(this._chatSaveTimer);
      this._chatSaveTimer = null;
    }
    if (immediate) {
      return this.flushChatSave();
    }
    this._chatSaveTimer = setTimeout(() => {
      this._chatSaveTimer = null;
      this.flushChatSave();
    }, 120);
    return undefined;
  }

  flushChatSave() {
    if (this._chatSaveTimer) {
      clearTimeout(this._chatSaveTimer);
      this._chatSaveTimer = null;
    }
    if (!this._chatSaveDirty) {
      return this._chatSaveInFlight || Promise.resolve(this._lastChunkWriteStats);
    }
    this._chatSaveDirty = false;
    const store = this._kvStore || kvStore;
    const fullKey = this._getChatStoreKey(this.chatId);
    const targetChatRef = this.chat;
    const targetChatName = this.chatName || '';
    const targetVars = this.chatVariables;
    const targetMeta = this.chatMetadata;

    const prevTask = this._chatSaveInFlight || Promise.resolve();
    const task = prevTask
      .catch(() => {})
      .then(async () => {
        if (this.chat === targetChatRef && targetChatRef.length > MVU_HOT_WINDOW_FLOORS) {
          await archiveColdMvuFloorsAsync(fullKey, targetChatRef, this._coldVarsStore);
        }
        const res = await saveChatChunkedAsync(
          store,
          fullKey,
          {
            chat: targetChatRef,
            chatVariables: targetVars,
            chatMetadata: targetMeta,
            name: targetChatName,
            updatedAt: Date.now(),
          },
          this._chatChunkState
        );
        if (this._getChatStoreKey(this.chatId) === fullKey) {
          this._chatChunkState = res.chunkState;
        }
        this._lastChunkWriteStats = {
          writtenChunks: res.writtenChunks,
          totalChunks: res.totalChunks,
        };
        return this._lastChunkWriteStats;
      });

    this._chatSaveInFlight = task;
    if (store) {
      store._inFlightWrites = store._inFlightWrites || new Set();
      store._inFlightWrites.add(task);
      task.finally(() => {
        store._inFlightWrites?.delete(task);
        if (this._chatSaveInFlight === task) this._chatSaveInFlight = null;
      });
    }
    return task;
  }

  async getHydratedChatRecord(chatId = this.chatId) {
    const targetId = String(chatId || this.chatId || '').trim();
    if (!targetId) return null;
    const fullKey = this._getChatStoreKey(targetId);
    if (targetId === this.chatId) {
      await this.flushChatSave();
      return hydrateFullChatRecordAsync(this._kvStore || kvStore, fullKey, {
        activeRecord: {
          chat: this.chat,
          chatVariables: this.chatVariables || {},
          chatMetadata: this.chatMetadata || {},
          name: this.chatName || '',
          updatedAt: Date.now(),
        },
        coldStore: this._coldVarsStore,
      });
    }
    return hydrateFullChatRecordAsync(this._kvStore || kvStore, fullKey, {
      coldStore: this._coldVarsStore,
    });
  }

  async renameChatRecord(chatId, nextName) {
    const trimmed = String(nextName || '').trim().slice(0, 40);
    if (chatId === this.chatId) {
      this.chatName = trimmed;
      await this.saveChat({ immediate: true });
      return;
    }
    const store = this._kvStore || kvStore;
    const fullKey = this._getChatStoreKey(chatId);
    const raw = await store.getRawAsync(fullKey, null);
    if (raw && typeof raw === 'object') {
      const updated = { ...raw };
      if (trimmed) updated.name = trimmed;
      else delete updated.name;
      await store.putRawBatchAsync([[fullKey, updated]], { keepInCache: false });
    }
  }

  async duplicateChatRecord(srcId, dstId, copyName) {
    const store = this._kvStore || kvStore;
    const srcKey = this._getChatStoreKey(srcId);
    const dstKey = this._getChatStoreKey(dstId);
    const hydrated = await this.getHydratedChatRecord(srcId);
    if (!hydrated || !Array.isArray(hydrated.chat) || hydrated.chat.length === 0) {
      return false;
    }
    await archiveColdMvuFloorsAsync(dstKey, hydrated.chat, this._coldVarsStore);
    await saveChatChunkedAsync(store, dstKey, {
      chat: hydrated.chat,
      chatVariables: hydrated.chatVariables || {},
      chatMetadata: hydrated.chatMetadata || {},
      name: copyName,
      updatedAt: Date.now(),
    });
    void srcKey;
    return true;
  }

  async importChatRecord(newId, { chat = [], chatVariables = {}, chatMetadata = {}, name = '' } = {}) {
    const store = this._kvStore || kvStore;
    const dstKey = this._getChatStoreKey(newId);
    const clonedFloors = chat.map((m) => deepClone(m));
    if (clonedFloors.length > MVU_HOT_WINDOW_FLOORS) {
      await archiveColdMvuFloorsAsync(dstKey, clonedFloors, this._coldVarsStore);
    }
    await saveChatChunkedAsync(store, dstKey, {
      chat: clonedFloors,
      chatVariables: chatVariables || {},
      chatMetadata: chatMetadata || {},
      name: name || '',
      updatedAt: Date.now(),
    });
    return true;
  }

  async deleteChatRecord(chatId) {
    const store = this._kvStore || kvStore;
    const fullKey = this._getChatStoreKey(chatId);
    await deleteChatChunkedAsync(store, fullKey, this._coldVarsStore);
  }

  /** 供内部受控只读路径使用，避免每轮模板求值与状态探测反复深拷贝整棵 stat_data */
  getVariablesReadonly(option = {}) {
    const type = option?.type || 'chat';
    if (type === 'global') return this.globalVariables || {};
    if (type === 'script') {
      const ctx = this._resolveActiveScriptContext(option);
      const sid = ctx.sid;
      if (this._isGlobalScriptKey(sid, ctx.explicit, ctx.scope)) {
        if (this.globalScriptVariables[sid] && typeof this.globalScriptVariables[sid] === 'object') {
          return this.globalScriptVariables[sid];
        }
        const gNode = this._findTreeScriptByKey(this.globalScriptTrees, sid);
        return (gNode?.data && typeof gNode.data === 'object') ? gNode.data : {};
      }
      if (this.scriptVariables[sid] && typeof this.scriptVariables[sid] === 'object') {
        return this.scriptVariables[sid];
      }
      const cNode = this._findTreeScriptByKey(this.scriptTrees, sid);
      if (cNode?.data && typeof cNode.data === 'object') return cNode.data;
      const fallbackData = (this.cardMeta?.scripts || []).find(
        (s) => String(s?.id || `script_${s?.index}`) === sid || String(s?.name || '') === sid
      )?.data;
      return (fallbackData && typeof fallbackData === 'object') ? fallbackData : {};
    }
    if (type === 'message') {
      let id;
      if (option.message_id === 'latest' || option.message_id == null) {
        id = this.chat.length - 1;
        while (id > 0 && this.chat[id]?._isPlaceholder) id--;
      } else {
        id = Number(option.message_id);
      }
      const msg = this.chat[id];
      const swipeIdx = msg?.swipe_id || 0;
      return (msg?.variables && msg.variables[swipeIdx]) || {};
    }
    return this.chatVariables || {};
  }

  getVariables(option = {}) {
    return deepClone(this.getVariablesReadonly(option));
  }

  replaceVariables(vars, option = {}) {
    const type = option?.type || 'chat';
    let cloned = deepClone(vars || {});
    if (type === 'global') {
      const wasExtra = Boolean(this.globalVariables?.extra_analysis);
      this.globalVariables = cloned;
      if (Boolean(cloned?.extra_analysis) && !wasExtra) {
        this._mvuExtraAttemptSeq = (this._mvuExtraAttemptSeq || 0) + 1;
      }
      this._saveJSON(this._ns + GLOBAL_VARS_KEY, this.globalVariables);
    } else if (type === 'script') {
      const ctx = this._resolveActiveScriptContext(option);
      const sid = ctx.sid;
      if (this._isGlobalScriptKey(sid, ctx.explicit, ctx.scope)) {
        this.globalScriptVariables[sid] = cloned;
        this._saveJSON(GLOBAL_SCRIPT_VARS_KEY, this.globalScriptVariables);
      } else {
        this.scriptVariables[sid] = cloned;
        this._saveJSON(this._ns + SCRIPT_VARS_KEY, this.scriptVariables);
      }
    } else if (type === 'message') {
      const id = option.message_id === 'latest' || option.message_id == null
        ? this.chat.length - 1
        : Number(option.message_id);
      const msg = this.chat[id];
      if (msg) {
        const swipeIdx = msg.swipe_id || 0;
        if (!Array.isArray(msg.variables)) msg.variables = [];
        msg.variables[swipeIdx] = cloned;
        if (msg._varsCold) delete msg._varsCold;
        bumpFloorRevision(msg);
        // 若更新的是当前最新有效楼层的 MVU 状态，同步镜像至 chatVariables（兼容默认关闭「更新到聊天变量」的 MVU 额外模型解析）
        if (cloned && cloned.stat_data && typeof cloned.stat_data === 'object') {
          let latestValidIdx = this.chat.length - 1;
          while (latestValidIdx > 0 && this.chat[latestValidIdx]?._isPlaceholder) latestValidIdx--;
          let latestStatIdx = -1;
          for (let j = latestValidIdx; j >= 0; j--) {
            const m = this.chat[j];
            if (!m || m._isPlaceholder) continue;
            const sw = m.swipe_id || 0;
            const v = Array.isArray(m.variables) ? m.variables[sw] : null;
            if (v && v.stat_data && typeof v.stat_data === 'object' && Object.keys(v.stat_data).length > 0) {
              latestStatIdx = j;
              break;
            }
          }
          if (id === latestValidIdx || id === latestStatIdx) {
            if (!this.chatVariables || typeof this.chatVariables !== 'object' || Array.isArray(this.chatVariables)) {
              this.chatVariables = {};
            }
            for (const k of MVU_FLOOR_SYNC_KEY_SET) {
              if (k in cloned && cloned[k] !== undefined) {
                this.chatVariables[k] = deepClone(cloned[k]);
              } else {
                delete this.chatVariables[k];
              }
            }
          }
        }
        this.saveChat();
      }
    } else {
      // 当外部（如删楼/切页同步或 MVU 面板「更新初始变量描述」）直接把单楼层 MVU 快照写回 chat 作用域时，
      // 自动保留聊天级非 MVU 扩展键（如「斗罗成就」「斗罗开局」「斗罗小手机」等），杜绝整包覆盖丢失。
      if (!option?._allowFullReplace && isMvuOnlyFloorPayload(cloned)) {
        const preserved = {};
        if (this.chatVariables && typeof this.chatVariables === 'object' && !Array.isArray(this.chatVariables)) {
          for (const [k, v] of Object.entries(this.chatVariables)) {
            if (!MVU_FLOOR_SYNC_KEY_SET.has(k)) {
              preserved[k] = deepClone(v);
            }
          }
        }
        cloned = { ...preserved, ...cloned };
      }
      this.chatVariables = cloned;
      this.saveChat();
    }
    const caller = this.currentScript?.name || "app";
    const scope = type === "message" ? `msg#${option.message_id ?? "latest"}` : type;
    const keyCnt = cloned && typeof cloned === "object" ? Object.keys(cloned).length : 0;
    globalThis.__dlLogger?.audit?.("ScriptWrite", `replaceVariables by=${caller} scope=${scope} keys=${keyCnt}`);
    return cloned;
  }

  /**
   * 将当前存活最新楼层的 MVU 快照回写同步至聊天变量（删楼、Swipe 切换、批量删改消息后调用），
   * 严格只替换 MVU 楼层快照键并清理已失效的残留 delta/display 键，完整保留斗罗成就、斗罗开局、小手机及咒术开局/咒术小手机/咒术成就基线等聊天级状态。
   */
  syncLatestFloorMvuToChat() {
    if (!Array.isArray(this.chat) || this.chat.length === 0) return false;
    let syncVars = null;
    for (let k = this.chat.length - 1; k >= 0; k--) {
      const m = this.chat[k];
      if (!m || m._isPlaceholder) continue;
      const v = this.getVariablesReadonly({ type: 'message', message_id: k });
      if (v && v.stat_data) {
        syncVars = v;
        break;
      }
    }
    if (!syncVars) return false;
    const PROTECTED_CHAT_LEVEL_KEYS = new Set(['咒术开局', '咒术小手机', '咒术成就基线']);
    const nextChatVars = {};
    if (this.chatVariables && typeof this.chatVariables === 'object' && !Array.isArray(this.chatVariables)) {
      for (const [k, v] of Object.entries(this.chatVariables)) {
        if (!MVU_FLOOR_SYNC_KEY_SET.has(k)) {
          nextChatVars[k] = deepClone(v);
        }
      }
    }
    for (const [k, v] of Object.entries(syncVars)) {
      if (PROTECTED_CHAT_LEVEL_KEYS.has(k) && Object.prototype.hasOwnProperty.call(nextChatVars, k)) {
        continue;
      }
      nextChatVars[k] = deepClone(v);
    }
    // 删楼回退后自动同步夹紧「斗罗小手机」平行论坛与主动消息楼层游标，防止 lastFloor 悬空导致后续楼层不再触发更新
    let maxRealFloor = this.chat.length - 1;
    while (maxRealFloor > 0 && this.chat[maxRealFloor]?._isPlaceholder) maxRealFloor--;
    const phoneStore = nextChatVars['斗罗小手机'];
    if (phoneStore && typeof phoneStore === 'object' && maxRealFloor >= 0) {
      if (phoneStore.para && typeof phoneStore.para === 'object' && typeof phoneStore.para.lastFloor === 'number' && phoneStore.para.lastFloor > maxRealFloor) {
        phoneStore.para.lastFloor = maxRealFloor;
      }
      if (typeof phoneStore.proLast === 'number' && phoneStore.proLast > maxRealFloor) {
        phoneStore.proLast = maxRealFloor;
      }
    }
    const nrLettersStore = nextChatVars['火影通灵传书'];
    if (nrLettersStore && typeof nrLettersStore === 'object' && maxRealFloor >= 0) {
      if (nrLettersStore.echo && typeof nrLettersStore.echo === 'object' && typeof nrLettersStore.echo.lastFloor === 'number' && nrLettersStore.echo.lastFloor > maxRealFloor) {
        nrLettersStore.echo.lastFloor = maxRealFloor;
      }
      if (typeof nrLettersStore.proLast === 'number' && nrLettersStore.proLast > maxRealFloor) {
        nrLettersStore.proLast = maxRealFloor;
      }
    }
    const yrPhone = nextChatVars['一人通讯'];
    if (yrPhone && typeof yrPhone === 'object' && maxRealFloor >= 0) {
      if (yrPhone.forum && typeof yrPhone.forum === 'object' && typeof yrPhone.forum.lastFloor === 'number' && yrPhone.forum.lastFloor > maxRealFloor) {
        yrPhone.forum.lastFloor = maxRealFloor;
      }
      if (typeof yrPhone.proLast === 'number' && yrPhone.proLast > maxRealFloor) {
        yrPhone.proLast = maxRealFloor;
      }
    }
    const kmLetters = nextChatVars['鬼灭传书'];
    if (kmLetters && typeof kmLetters === 'object' && maxRealFloor >= 0) {
      if (typeof kmLetters.proLast === 'number' && kmLetters.proLast > maxRealFloor) {
        kmLetters.proLast = maxRealFloor;
      }
      if (kmLetters.paper && typeof kmLetters.paper === 'object' && typeof kmLetters.paper.last === 'number' && kmLetters.paper.last > maxRealFloor) {
        kmLetters.paper.last = maxRealFloor;
      }
      if (kmLetters.echo && typeof kmLetters.echo === 'object' && typeof kmLetters.echo.last === 'number' && kmLetters.echo.last > maxRealFloor) {
        kmLetters.echo.last = maxRealFloor;
      }
    }
    const jjkPhone = nextChatVars['咒术小手机'];
    if (jjkPhone && typeof jjkPhone === 'object' && maxRealFloor >= 0) {
      if (jjkPhone.para && typeof jjkPhone.para === 'object' && typeof jjkPhone.para.lastFloor === 'number' && jjkPhone.para.lastFloor > maxRealFloor) {
        jjkPhone.para.lastFloor = maxRealFloor;
      }
      if (typeof jjkPhone.proLast === 'number' && jjkPhone.proLast > maxRealFloor) {
        jjkPhone.proLast = maxRealFloor;
      }
    }
    this.replaceVariables(nextChatVars, { type: 'chat', _allowFullReplace: true });
    return true;
  }

  /**
   * 自动检测并无损修复曾受旧版删楼覆盖影响的斗罗存档：
   * 识别特征：已有游戏进度楼层 (chat.length >= 2) 且第 0 层保留真实主角开局变量，但聊天变量缺失「斗罗开局」，
   * 且「斗罗成就」被清空或被错误重算进「基线」（开局即满足）。
   * 修复策略：利用第 0 层开局快照还原「斗罗开局」与真实开局基线 B0，结合当前最新楼层变量与本局图鉴记录，
   * 将开局后解锁的成就从「基线」迁回「本局.解锁」，全程不弹重复解锁提示、不重复累加跨局图鉴次数。
   */
  async repairDouluoChatStateIfDamaged() {
    if (this._repairingDouluoState) return { repaired: false };
    if (this.cardId !== 'douluo_default') {
      return { repaired: false };
    }
    if (!Array.isArray(this.chat) || this.chat.length < 2) return { repaired: false };
    const floor0Vars = this.getVariablesReadonly({ type: 'message', message_id: 0 });
    const floor0Stat = floor0Vars?.stat_data;

    let latestFloorIdx = -1;
    let latestStat = null;
    let historicalCoreObj = null;
    let historicalGfObj = null;
    for (let k = this.chat.length - 1; k >= 0; k--) {
      const m = this.chat[k];
      if (!m || m._isPlaceholder) continue;
      const v = this.getVariablesReadonly({ type: 'message', message_id: k });
      const st = v?.stat_data;
      if (!st || typeof st !== 'object') continue;
      if (latestFloorIdx < 0 && st.主角?.姓名) {
        latestFloorIdx = k;
        latestStat = st;
      }
      if (!historicalCoreObj && st.叙事核心 && isValidDouluoToken(st.叙事核心.核心, ['无核心', '无金手指'])) {
        historicalCoreObj = st.叙事核心;
      }
      if (!historicalGfObj && st.金手指 && isValidDouluoToken(st.金手指.类型, ['无金手指', '无核心'])) {
        historicalGfObj = st.金手指;
      }
    }

    const baseHeroStat = floor0Stat?.主角?.姓名 ? floor0Stat : latestStat;
    const heroName = String(baseHeroStat?.主角?.姓名 || '').trim();
    if (!baseHeroStat || !heroName || /^\{\{user\}\}$/u.test(heroName)) {
      return { repaired: false };
    }
    if (!latestStat) latestStat = baseHeroStat;

    const archiveInfo = parseDouluoOpeningArchive(this.chat);
    const savedOpenings = Array.isArray(this.globalVariables?.['斗罗存档']?.列表)
      ? this.globalVariables['斗罗存档'].列表
      : [];
    const matchedSave = savedOpenings.find((it) => {
      const d = it?.草稿;
      if (!d || typeof d !== 'object') return false;
      const n = d.类型 === '原作角色' ? d.原作身份 : d.姓名;
      return String(n || '').trim() === heroName;
    });
    const matchedSaveCore = isValidDouluoToken(matchedSave?.草稿?.叙事核心, ['无核心', '无金手指'])
      ? matchedSave.草稿.叙事核心.trim()
      : null;
    const matchedSaveGf = isValidDouluoToken(matchedSave?.草稿?.金手指, ['无金手指', '无核心'])
      ? matchedSave.草稿.金手指.trim()
      : null;

    // 若开局档案或草稿表明该局选过核心/金手指，但内存楼层均未找到完整对象，则穿透检索冷归档历史楼层找回最近一份完整进度块
    const mayHaveCold = this.chat.some((m) => m?._varsCold);
    if (
      mayHaveCold &&
      this._coldVarsStore &&
      ((!historicalCoreObj && (archiveInfo.core || matchedSaveCore)) ||
        (!historicalGfObj && (archiveInfo.gf || matchedSaveGf)))
    ) {
      try {
        const allCold = await this._coldVarsStore.getAllForChatAsync(this._getChatStoreKey(this.chatId));
        const coldIndices = Array.from(allCold.keys()).sort((a, b) => b - a);
        for (const cIdx of coldIndices) {
          const swVars = allCold.get(cIdx);
          const sId = Number(this.chat[cIdx]?.swipe_id || 0);
          const st = Array.isArray(swVars) ? (swVars[sId]?.stat_data || swVars[0]?.stat_data) : null;
          if (!st || typeof st !== 'object') continue;
          if (!historicalCoreObj && st.叙事核心 && isValidDouluoToken(st.叙事核心.核心, ['无核心', '无金手指'])) {
            historicalCoreObj = st.叙事核心;
          }
          if (!historicalGfObj && st.金手指 && isValidDouluoToken(st.金手指.类型, ['无金手指', '无核心'])) {
            historicalGfObj = st.金手指;
          }
          if (historicalCoreObj && historicalGfObj) break;
        }
      } catch (_) {}
    }

    const existingOpening = this.chatVariables?.['斗罗开局'];
    const existingAch = this.chatVariables?.['斗罗成就'];
    const hasValidOpening = Boolean(existingOpening && typeof existingOpening === 'object' && existingOpening.部);
    const existingOpenCore = isValidDouluoToken(existingOpening?.叙事核心, ['无核心', '无金手指'])
      ? existingOpening.叙事核心.trim()
      : null;
    const existingOpenGf = isValidDouluoToken(existingOpening?.金手指, ['无金手指', '无核心'])
      ? existingOpening.金手指.trim()
      : null;

    // 仅当开局记录并非被旧修复填为默认无核心时，才信任其显式「无核心/无金手指」；若 <开局档案> 或历史楼层明确存在，则以真实记录为准
    const wantCore = (latestStat?.叙事核心 && isValidDouluoToken(latestStat.叙事核心.核心, ['无核心', '无金手指']) ? latestStat.叙事核心.核心.trim() : null)
      || (historicalCoreObj?.核心 ? String(historicalCoreObj.核心).trim() : null)
      || archiveInfo.core
      || existingOpenCore
      || (!archiveInfo.found ? matchedSaveCore : null)
      || null;

    const wantGf = (latestStat?.金手指 && isValidDouluoToken(latestStat.金手指.类型, ['无金手指', '无核心']) ? latestStat.金手指.类型.trim() : null)
      || (historicalGfObj?.类型 ? String(historicalGfObj.类型).trim() : null)
      || archiveInfo.gf
      || existingOpenGf
      || (!archiveInfo.found ? matchedSaveGf : null)
      || null;

    const needOpeningRepair = !hasValidOpening
      || Boolean(wantCore && existingOpening?.叙事核心 !== wantCore)
      || Boolean(wantGf && existingOpening?.金手指 !== wantGf);

    const needFloorStatRepair = latestFloorIdx >= 0 && (
      Boolean(wantCore && (!latestStat?.叙事核心 || latestStat.叙事核心.核心 !== wantCore)) ||
      Boolean(wantGf && (!latestStat?.金手指 || latestStat.金手指.类型 !== wantGf))
    );

    const needAchRepair = !existingAch
      || typeof existingAch !== 'object'
      || !existingAch.解锁
      || (!hasValidOpening && !existingAch.局);

    if (!needOpeningRepair && !needFloorStatRepair && !needAchRepair) {
      return { repaired: false };
    }

    this._repairingDouluoState = true;
    try {
      const fallbackSendDate = this.chat[1]?.send_date ? new Date(this.chat[1].send_date) : null;
      const restoredStamp = (hasValidOpening && existingOpening.时间 ? String(existingOpening.时间) : '')
        || (matchedSave?.时间 && String(matchedSave.时间))
        || (fallbackSendDate && !Number.isNaN(fallbackSendDate.getTime()) ? fallbackSendDate.toISOString() : '')
        || `recovered:${this.chatId}`;

      const restoredOpening = hasValidOpening
        ? {
            ...deepClone(existingOpening),
            叙事核心: wantCore || existingOpening.叙事核心 || '无核心',
            金手指: wantGf || existingOpening.金手指 || '无金手指',
            时间: restoredStamp,
          }
        : {
            版本: 1,
            部: String(baseHeroStat?.时空?.当前部 || matchedSave?.草稿?.部 || '斗一'),
            姓名: heroName,
            日期: String(baseHeroStat?.时空?.外界日期 || ''),
            幕: String(baseHeroStat?.时空?.当前幕 || baseHeroStat?.原作指导?.幕 || ''),
            事件: String(baseHeroStat?.原作指导?.当前事件 || ''),
            叙事核心: wantCore || '无核心',
            金手指: wantGf || '无金手指',
            气运: Object.keys(baseHeroStat?.主角?.气运?.词条 || {}),
            摘要: `${heroName} · ${baseHeroStat?.时空?.当前部 || '斗罗'}`,
            环: [],
            时间: restoredStamp,
            已发送: true,
            ...(matchedSave?.草稿 ? { 草稿: deepClone(matchedSave.草稿) } : {}),
          };

      // 1. 若最新楼层丢失了 叙事核心 或 金手指，优先用历史楼层完整进度块（或按 <开局档案> 重建初始块）补回最新楼层
      if (needFloorStatRepair && latestFloorIdx >= 0) {
        let nextFloorVars = this.getVariables({ type: 'message', message_id: latestFloorIdx });
        if (!nextFloorVars || typeof nextFloorVars !== 'object') nextFloorVars = {};
        if (!nextFloorVars.stat_data || typeof nextFloorVars.stat_data !== 'object') {
          nextFloorVars.stat_data = deepClone(latestStat);
        }
        const patchOps = [];
        let fallbackCoreVal = null;
        let fallbackGfVal = null;

        if (wantCore && (!nextFloorVars.stat_data.叙事核心 || nextFloorVars.stat_data.叙事核心.核心 !== wantCore)) {
          fallbackCoreVal = (historicalCoreObj && historicalCoreObj.核心 === wantCore)
            ? deepClone(historicalCoreObj)
            : { 核心: wantCore };
          patchOps.push({
            op: nextFloorVars.stat_data.叙事核心 !== undefined ? 'replace' : 'add',
            path: '/叙事核心',
            value: fallbackCoreVal,
          });
        }
        if (wantGf && (!nextFloorVars.stat_data.金手指 || nextFloorVars.stat_data.金手指.类型 !== wantGf)) {
          fallbackGfVal = (historicalGfObj && historicalGfObj.类型 === wantGf)
            ? deepClone(historicalGfObj)
            : buildRecoveredGfBlock(wantGf, archiveInfo.gfMeta, latestStat, matchedSave?.草稿);
          if (fallbackGfVal) {
            patchOps.push({
              op: nextFloorVars.stat_data.金手指 !== undefined ? 'replace' : 'add',
              path: '/金手指',
              value: fallbackGfVal,
            });
          }
        }

        if (patchOps.length > 0) {
          let parsedViaMvu = null;
          try {
            const M = typeof window !== 'undefined' ? window.Mvu : null;
            if (M && typeof M.parseMessage === 'function') {
              const patchMsg = `<UpdateVariable>\n<JSONPatch>\n${JSON.stringify(patchOps)}\n</JSONPatch>\n</UpdateVariable>`;
              parsedViaMvu = await M.parseMessage(patchMsg, deepClone(nextFloorVars));
            }
          } catch (_) {
            parsedViaMvu = null;
          }
          if (parsedViaMvu && parsedViaMvu.stat_data) {
            nextFloorVars = parsedViaMvu;
          }
          if (fallbackCoreVal && (!nextFloorVars.stat_data.叙事核心 || nextFloorVars.stat_data.叙事核心.核心 !== wantCore)) {
            nextFloorVars.stat_data.叙事核心 = fallbackCoreVal;
          }
          if (fallbackGfVal && (!nextFloorVars.stat_data.金手指 || nextFloorVars.stat_data.金手指.类型 !== wantGf)) {
            nextFloorVars.stat_data.金手指 = fallbackGfVal;
          }
          if (nextFloorVars.schema === undefined) {
            nextFloorVars.schema = '没有用别管这个';
          }
          this.replaceVariables(nextFloorVars, { type: 'message', message_id: latestFloorIdx });
          latestStat = nextFloorVars.stat_data;
        }
      }

      // 2. 同步重新点亮主世界书中对应 叙事核心 与 金手指 的条目开关，确保剧情窗口与后续提示词立即恢复
      if ((wantCore || wantGf) && this.worldbook && Array.isArray(this.worldbook.baseEntries) && this.worldbook.enabledOverrides instanceof Map) {
        const coreEntryRe = /^(?:\[mvu_update\]\s*)?叙事核心·([^·\s/]{1,12})·/u;
        const gfEntryRe = /^(?:\[mvu_update\]\s*)?金手指·([^·\s/]{1,12})·/u;
        let wbTouched = false;
        for (const e of this.worldbook.baseEntries) {
          const entryName = String(e?.comment || e?.name || '').trim();
          const cm = wantCore ? coreEntryRe.exec(entryName) : null;
          if (cm) {
            const shouldOn = cm[1] === wantCore;
            if (Boolean(e.enabled) === shouldOn) this.worldbook.enabledOverrides.delete(e.uid);
            else this.worldbook.enabledOverrides.set(e.uid, shouldOn);
            wbTouched = true;
            continue;
          }
          const gm = wantGf ? gfEntryRe.exec(entryName) : null;
          if (gm) {
            const shouldOn = gm[1] === wantGf;
            if (Boolean(e.enabled) === shouldOn) this.worldbook.enabledOverrides.delete(e.uid);
            else this.worldbook.enabledOverrides.set(e.uid, shouldOn);
            wbTouched = true;
          }
        }
        if (wbTouched) {
          this.worldbook.saveChatOverrides?.();
        }
      }

      let finalAch = existingAch ? deepClone(existingAch) : null;

      // 3. 若本局成就记录因旧版删楼受损，执行无副作用的第 0 层基线探测与图鉴找回
      if (needAchRepair) {
        const oldAch = (existingAch && typeof existingAch === 'object') ? deepClone(existingAch) : null;
        const curProtag = String(latestStat?.主角?.姓名 || heroName).trim();
        const genNum = Number(latestStat?.宗门?.传承记录?.代数 || 1);
        const isSameGen = genNum < 2 && curProtag === heroName;

        const mvuEvtName = (typeof window !== 'undefined' && window.Mvu?.events?.VARIABLE_UPDATE_ENDED) || null;
        const listeners = mvuEvtName ? (bus._listeners?.get?.(mvuEvtName) || []) : [];
        const achListener = listeners.find((fn) => typeof fn === 'function' && String(fn).includes('onUpdated'));

        let probedFloor0Base = null;
        let probedLatestBase = null;

        if (achListener && floor0Stat?.主角?.姓名) {
          const prevSuppress = Boolean(this._suppressSaveChat);
          this._suppressSaveChat = true;
          try {
            this.chatVariables = { ...(this.chatVariables || {}), 斗罗开局: deepClone(restoredOpening) };
            delete this.chatVariables['斗罗成就'];
            await achListener({ stat_data: deepClone(floor0Stat) }, null);
            for (let i = 0; i < 25 && !Array.isArray(this.chatVariables?.['斗罗成就']?.基线); i++) {
              await new Promise((r) => setTimeout(r, 2));
            }
            if (Array.isArray(this.chatVariables?.['斗罗成就']?.基线)) {
              probedFloor0Base = [...this.chatVariables['斗罗成就'].基线];
            }

            if (isSameGen && latestStat) {
              delete this.chatVariables['斗罗成就'];
              await achListener({ stat_data: deepClone(latestStat) }, null);
              for (let i = 0; i < 25 && !Array.isArray(this.chatVariables?.['斗罗成就']?.基线); i++) {
                await new Promise((r) => setTimeout(r, 2));
              }
              if (Array.isArray(this.chatVariables?.['斗罗成就']?.基线)) {
                probedLatestBase = [...this.chatVariables['斗罗成就'].基线];
              }
            }
          } finally {
            this._suppressSaveChat = prevSuppress;
          }
        }

        const gBook = (this.globalVariables?.['斗罗成就']?.图鉴 && typeof this.globalVariables['斗罗成就'].图鉴 === 'object')
          ? this.globalVariables['斗罗成就'].图鉴
          : {};
        let lBook = {};
        try {
          const rawL = typeof localStorage !== 'undefined' ? localStorage.getItem('dl-ach-book') : null;
          if (rawL) lBook = JSON.parse(rawL)?.图鉴 || {};
        } catch (_) {}
        const mergedBook = { ...lBook, ...gBook };

        const chatTag = String(this.chatId || '').slice(0, 40);
        const sectName = String(latestStat?.宗门?.名称 || baseHeroStat?.宗门?.名称 || '').trim();
        const matchedFromBook = [];
        for (const [achName, entry] of Object.entries(mergedBook)) {
          if (!entry || typeof entry !== 'object') continue;
          const entryRun = String(entry.局 || '').trim();
          const entryWho = String(entry.主角 || '').trim();
          const sameChatId = Boolean(chatTag && entryRun === chatTag);
          const sameSectAndHero = Boolean(sectName && entryRun === sectName && entryWho === curProtag);
          const legacyGenericSameHero = (entryRun === '本局' && entryWho === curProtag);
          if (sameChatId || sameSectAndHero || legacyGenericSameHero) {
            matchedFromBook.push(achName);
          }
        }

        let trueBaseList;
        if (isSameGen && Array.isArray(probedFloor0Base)) {
          trueBaseList = probedFloor0Base;
        } else if (Array.isArray(oldAch?.基线)) {
          const bookOwnedSet = new Set(matchedFromBook);
          trueBaseList = oldAch.基线.filter((n) => !bookOwnedSet.has(n));
        } else {
          trueBaseList = Array.isArray(probedFloor0Base) ? probedFloor0Base : [];
        }
        const trueBaseSet = new Set(trueBaseList);

        const recoveredUnlocked = {};
        if (oldAch?.解锁 && typeof oldAch.解锁 === 'object') {
          for (const [k, v] of Object.entries(oldAch.解锁)) {
            if (v && typeof v === 'object') recoveredUnlocked[k] = deepClone(v);
          }
        }

        const candidateEarned = new Set();
        if (isSameGen && Array.isArray(probedLatestBase)) {
          for (const n of probedLatestBase) {
            if (!trueBaseSet.has(n)) candidateEarned.add(n);
          }
        }
        if (isSameGen && Array.isArray(oldAch?.基线) && Array.isArray(probedFloor0Base)) {
          for (const n of oldAch.基线) {
            if (!trueBaseSet.has(n)) candidateEarned.add(n);
          }
        }
        for (const n of matchedFromBook) {
          if (!trueBaseSet.has(n)) candidateEarned.add(n);
        }

        const defaultFloor = Math.max(1, this.chat.length - 1);
        const defaultDate = String(latestStat?.时空?.外界日期 || baseHeroStat?.时空?.外界日期 || '');
        for (const achName of candidateEarned) {
          if (!recoveredUnlocked[achName]) {
            recoveredUnlocked[achName] = {
              楼层: defaultFloor,
              外界日期: defaultDate,
              主角: curProtag,
            };
          }
        }

        let bookPatched = false;
        const now = new Date();
        const nowStamp = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')} ${String(now.getHours()).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')}`;
        const nextBook = { ...mergedBook };
        for (const achName of Object.keys(recoveredUnlocked)) {
          if (!nextBook[achName]) {
            nextBook[achName] = {
              首解: nowStamp,
              次数: 1,
              主角: curProtag,
              局: sectName || chatTag || '本局',
            };
            bookPatched = true;
          }
        }
        if (bookPatched) {
          try {
            if (typeof localStorage !== 'undefined') {
              localStorage.setItem('dl-ach-book', JSON.stringify({ 版本: 1, 图鉴: nextBook }));
            }
          } catch (_) {}
          const nextGlobal = deepClone(this.globalVariables || {});
          nextGlobal['斗罗成就'] = { 版本: 1, 图鉴: nextBook };
          this.replaceVariables(nextGlobal, { type: 'global' });
        }

        finalAch = {
          解锁: recoveredUnlocked,
          基线: Array.from(trueBaseSet),
          局: restoredStamp,
        };
        try {
          if (typeof window !== 'undefined' && window.DL_SB_ACH && typeof window.DL_SB_ACH === 'object') {
            window.DL_SB_ACH.本局 = deepClone(finalAch);
            window.DL_SB_ACH.图鉴 = nextBook;
          }
        } catch (_) {}
      }

      this.syncLatestFloorMvuToChat();
      const nextChatVars = deepClone(this.chatVariables || {});
      nextChatVars['斗罗开局'] = restoredOpening;
      if (finalAch) {
        nextChatVars['斗罗成就'] = finalAch;
      }
      this.replaceVariables(nextChatVars, { type: 'chat', _allowFullReplace: true });

      try {
        if (typeof window !== 'undefined') {
          window.dispatchEvent(new Event('dl-ext-changed'));
          window.__DL_BAR__?.refresh?.(0);
        }
      } catch (_) {}

      globalThis.__dlLogger?.audit?.(
        'DouluoRepair',
        `repaired chat=${this.chatId} core=${wantCore || 'none'} gf=${wantGf || 'none'} floorPatched=${needFloorStatRepair}`
      );
      return {
        repaired: true,
        restoredCore: wantCore,
        restoredGf: wantGf,
        unlockedCount: finalAch ? Object.keys(finalAch.解锁 || {}).length : 0,
      };
    } finally {
      this._repairingDouluoState = false;
    }
  }

  insertVariables(vars, option = {}) {
    const insertMissing = (target, src) => {
      if (!src || typeof src !== 'object' || Array.isArray(src)) return target;
      const out = (target && typeof target === 'object' && !Array.isArray(target)) ? { ...target } : {};
      for (const [k, v] of Object.entries(src)) {
        if (!(k in out) || out[k] === undefined) {
          out[k] = deepClone(v);
        } else if (
          out[k] && typeof out[k] === 'object' && !Array.isArray(out[k]) &&
          v && typeof v === 'object' && !Array.isArray(v)
        ) {
          out[k] = insertMissing(out[k], v);
        }
      }
      return out;
    };
    const merged = insertMissing(this.getVariables(option), vars);
    return this.replaceVariables(merged, { ...option, _allowFullReplace: true });
  }

  insertOrAssignVariables(vars, option = {}) {
    const merged = deepMerge(this.getVariables(option), vars);
    return this.replaceVariables(merged, { ...option, _allowFullReplace: true });
  }

  async updateVariablesWith(updater, option = {}) {
    const type = option?.type || 'chat';
    const lockKey = type === 'script'
      ? `script:${this._resolveActiveScriptContext(option).sid}`
      : type === 'message'
        ? `message:${option?.message_id ?? 'latest'}`
        : type;
    if (!this._varUpdateChains) this._varUpdateChains = new Map();
    const prev = this._varUpdateChains.get(lockKey) || Promise.resolve();
    const run = prev
      .catch(() => {})
      .then(async () => {
        const current = this.getVariables(option);
        const next = await updater(current);
        return this.replaceVariables(next ?? current, { ...option, _allowFullReplace: true });
      });
    this._varUpdateChains.set(lockKey, run);
    try {
      return await run;
    } finally {
      if (this._varUpdateChains.get(lockKey) === run) {
        this._varUpdateChains.delete(lockKey);
      }
    }
  }

  getChatMessages(range = '0-{{lastMessageId}}', option = {}) {
    const max = this.chat.length - 1;
    if (max < 0) return [];
    const roleFilter = option?.role || 'all';
    const hideFilter = option?.hide_state || 'all';
    const includeSwipes = Boolean(option?.include_swipes);

    const resolveRole = (m) => {
      if (m.is_user) return 'user';
      if (m.is_system && m.extra?.type && !m.extra?.bbs_hidden) return 'system';
      return 'assistant';
    };
    const passesFilter = (m) => {
      if (!m) return false;
      if (hideFilter === 'hidden' && !m.is_system) return false;
      if (hideFilter === 'unhidden' && m.is_system) return false;
      if (roleFilter !== 'all' && resolveRole(m) !== roleFilter) return false;
      return true;
    };
    const formatMsg = (m, idx) => {
      const swipes = Array.isArray(m.swipes) && m.swipes.length ? [...m.swipes] : [m.mes || ''];
      const swipeId = Number(m.swipe_id || 0);
      const role = resolveRole(m);
      if (includeSwipes) {
        const swipesData = swipes.map((_, sIdx) => deepClone((m.variables && m.variables[sIdx]) || {}));
        const swipesInfo = swipes.map((_, sIdx) => deepClone((m.swipe_info && m.swipe_info[sIdx]) || {}));
        return {
          message_id: idx,
          name: m.name,
          role,
          is_hidden: Boolean(m.is_system),
          message: m.mes || '',
          data: swipesData[swipeId] || {},
          extra: deepClone(m.extra || {}),
          swipe_id: swipeId,
          swipes,
          swipes_data: swipesData,
          swipes_info: swipesInfo,
        };
      }
      return {
        message_id: idx,
        name: m.name,
        role,
        is_hidden: Boolean(m.is_system),
        message: m.mes || '',
        data: deepClone((m.variables && m.variables[swipeId]) || {}),
        extra: deepClone(m.extra || {}),
      };
    };

    const clampIdx = (v) => Math.max(0, Math.min(max, v < 0 ? max + v + 1 : v));

    let start = 0;
    let end = max;
    if (typeof range === 'number') {
      if (!Number.isFinite(range)) return [];
      const rawIdx = range < 0 ? this.chat.length + range : range;
      if (rawIdx < 0 || rawIdx > max) return [];
      start = end = rawIdx;
    } else {
      const rawStr = String(range ?? '0-{{lastMessageId}}').trim();
      const demacroed = rawStr.includes('{{') ? this.substitudeMacros(rawStr).trim() : rawStr;
      if (!demacroed || demacroed === 'all') {
        start = 0;
        end = max;
      } else if (/^-?\d+$/.test(demacroed)) {
        const n = Number(demacroed);
        const rawIdx = n < 0 ? this.chat.length + n : n;
        if (rawIdx < 0 || rawIdx > max) return [];
        start = end = rawIdx;
      } else {
        const rangeMatch = demacroed.match(/^(-?\d+)\s*-\s*(-?\d+)$/);
        if (!rangeMatch) return [];
        const a = clampIdx(Number(rangeMatch[1]));
        const b = clampIdx(Number(rangeMatch[2]));
        start = Math.min(a, b);
        end = Math.max(a, b);
      }
    }

    const out = [];
    for (let idx = start; idx <= end; idx++) {
      const m = this.chat[idx];
      if (passesFilter(m)) {
        out.push(formatMsg(m, idx));
      }
    }
    return out;
  }

  normalizeRegexRule(raw, idx = 0) {
    return normalizeTavernRegex(raw, idx);
  }

  invalidateRegexCache() {
    this._cachedPresetRef = null;
    this._cachedPresetRegexes = [];
    this._regexCache?.clear?.();
  }

  getGlobalTavernRegexList() {
    return deepClone(this.globalTavernRegexes || []);
  }

  setGlobalTavernRegexList(regexes) {
    if (!Array.isArray(regexes)) return this.getGlobalTavernRegexList();
    this.globalTavernRegexes = regexes.map((r, i) => ({
      ...normalizeTavernRegex(r, 20000 + i),
      scope: 'global',
    }));
    this._regexCache?.clear?.();
    this._saveJSON(GLOBAL_REGEX_STORE_KEY, this.globalTavernRegexes);
    this.onRenderChat?.();
    return this.getGlobalTavernRegexList();
  }

  getTavernRegexList() {
    return deepClone(this.tavernRegexes || []);
  }

  setTavernRegexList(regexes) {
    if (!Array.isArray(regexes)) return this.getTavernRegexList();
    this.tavernRegexes = regexes.map((r, i) => ({
      ...normalizeTavernRegex(r, i),
      scope: 'character',
    }));
    this._regexCache?.clear?.();
    this._saveJSON(this._ns + REGEX_STORE_KEY, this.tavernRegexes);
    this.onRenderChat?.();
    return this.getTavernRegexList();
  }

  resetTavernRegexesToDefault() {
    const defaults = (this.defaultRawRegexes || []).map((r, i) => normalizeTavernRegex(r, i));
    return this.setTavernRegexList(defaults);
  }

  testSingleRegex(rule, text = '') {
    const r = normalizeTavernRegex(rule, 0);
    let out = String(text ?? '');
    if (!out || !r.find_regex) return out;
    let rawRegexStr = String(r.find_regex);
    const subMode = Number(r.substitute_regex || 0);
    if (subMode === 1) {
      rawRegexStr = this.substitudeMacros(rawRegexStr);
    } else if (subMode === 2) {
      rawRegexStr = rawRegexStr.replace(/\{\{[^{}]+\}\}/g, (m) => escapeRegexLiteral(this.substitudeMacros(m)));
    }
    let pattern = rawRegexStr;
    let flags = 'gim';
    if (pattern.startsWith('/') && pattern.lastIndexOf('/') > 0) {
      const last = pattern.lastIndexOf('/');
      flags = pattern.slice(last + 1) || 'gim';
      pattern = pattern.slice(1, last);
    }
    const re = new RegExp(pattern, flags);
    const repTemplate = String(r.replace_string ?? '').replace(/\{\{match\}\}/gi, '$0');
    const trims = Array.isArray(r.trim_strings)
      ? r.trim_strings.filter(Boolean).map((t) => this.substitudeMacros(String(t)))
      : [];
    const filterTrim = (str) => {
      let s = String(str ?? '');
      for (const t of trims) {
        if (t) s = s.split(t).join('');
      }
      return s;
    };
    return out.replace(re, (...args) => {
      const maybeGroups = args[args.length - 1];
      const replaced = repTemplate.replace(/\$(\d+)|\$<([^>]+)>/g, (_, num, groupName) => {
        if (num !== undefined) {
          const idx = Number(num);
          return idx === 0 ? filterTrim(args[0]) : filterTrim(args[idx] ?? '');
        }
        if (groupName && maybeGroups && typeof maybeGroups === 'object') {
          return filterTrim(maybeGroups[groupName] ?? '');
        }
        return '';
      });
      return this.substitudeMacros(replaced);
    });
  }

  formatAsTavernRegexedString(text, source = 'ai_output', destination = 'display', depth = 0, info = {}) {
    let out = String(text || '');
    if (!out) return out;
    if (source === 'ai_output' && destination === 'display') {
      out = repairUnclosedDisplayTags(out);
      if (this.messageFormatter && this._messageFormatterHooks?.length) {
        out = this.messageFormatter.runStage('beforeRegex', out, { source, destination, depth, ...info });
      }
    }
    if (destination === 'display' && bus.hasListeners(TAVERN_EVENTS.MESSAGE_FORMATTING_BEFORE_REGEX)) {
      const payload = {
        message: out,
        source,
        destination,
        depth,
        ...(info && typeof info === 'object' ? info : {}),
      };
      bus.emitSync(TAVERN_EVENTS.MESSAGE_FORMATTING_BEFORE_REGEX, payload);
      out = typeof payload.message === 'string' ? payload.message : out;
    }
    const presetRawRegexes = this.presetEngine?.getActiveRegexScripts?.() || [];
    if (this._cachedPresetRef !== presetRawRegexes) {
      this._cachedPresetRef = presetRawRegexes;
      this._cachedPresetRegexes = presetRawRegexes.map((r, i) => normalizeTavernRegex(r, 10000 + i));
    }
    // 对齐 SillyTavern 1.19.1 regex/engine.js 执行顺序：全局正则（含 extensionSettings.regex） → 预设正则 → 角色卡正则
    // 注意：第三方插件（如柏宝书 timeTag.ts）会原地 push/splice/修改 extensionSettings.regex，切勿用引用缓存跳过实时读取
    const globalRx = this.globalTavernRegexes || [];
    const extRawRegexes = Array.isArray(this.extensionSettings?.regex) ? this.extensionSettings.regex : [];
    const extRx = [];
    if (extRawRegexes.length > 0) {
      const seenGlobalIds = new Set();
      const seenGlobalSigs = new Set();
      for (const gr of globalRx) {
        if (!gr) continue;
        if (gr.id) seenGlobalIds.add(String(gr.id));
        if (gr.find_regex) {
          seenGlobalSigs.add(`${gr.script_name || ''}\u0000${gr.find_regex}\u0000${gr.replace_string ?? ''}`);
        }
      }
      for (let i = 0; i < extRawRegexes.length; i++) {
        const raw = extRawRegexes[i];
        if (!raw || typeof raw !== 'object') continue;
        if (raw.disabled === true || (raw.disabled == null && raw.enabled === false)) continue;
        const nr = normalizeTavernRegex(raw, 30000 + i);
        nr.scope = 'global';
        if (!nr.enabled || !nr.find_regex) continue;
        const sig = `${nr.script_name || ''}\u0000${nr.find_regex}\u0000${nr.replace_string ?? ''}`;
        if ((raw.id && seenGlobalIds.has(String(raw.id))) || seenGlobalSigs.has(sig)) continue;
        extRx.push(nr);
      }
    }
    const charRx = this.tavernRegexes || [];
    const allRegexes = (globalRx.length || extRx.length || this._cachedPresetRegexes.length)
      ? [...globalRx, ...extRx, ...this._cachedPresetRegexes, ...charRx]
      : charRx;

    for (const r of allRegexes) {
      if (!r.enabled || !r.find_regex) continue;
      if (source && r.source && !r.source[source]) continue;
      if (destination && r.destination && !r.destination[destination]) continue;
      if (r.min_depth != null && r.min_depth !== '' && Number.isFinite(Number(r.min_depth)) && depth < Number(r.min_depth)) continue;
      if (r.max_depth != null && r.max_depth !== '' && Number.isFinite(Number(r.max_depth)) && depth > Number(r.max_depth)) continue;

      // 对齐 SillyTavern 1.19.1 regex/engine.js: substituteRegex (0=NONE, 1=RAW, 2=ESCAPED)
      let rawRegexStr = String(r.find_regex);
      const subMode = Number(r.substitute_regex || 0);
      if (subMode === 1) {
        rawRegexStr = this.substitudeMacros(rawRegexStr);
      } else if (subMode === 2) {
        rawRegexStr = rawRegexStr.replace(/\{\{[^{}]+\}\}/g, (m) => escapeRegexLiteral(this.substitudeMacros(m)));
      }

      let pattern = rawRegexStr;
      let flags = 'gim';
      if (pattern.startsWith('/') && pattern.lastIndexOf('/') > 0) {
        const last = pattern.lastIndexOf('/');
        flags = pattern.slice(last + 1) || 'gim';
        pattern = pattern.slice(1, last);
      }
      try {
        const cacheKey = `${flags}\u0000${pattern}`;
        let re = this._regexCache.get(cacheKey);
        if (!re) {
          re = new RegExp(pattern, flags);
          this._regexCache.set(cacheKey, re);
          if (this._regexCache.size > 300) {
            this._regexCache.delete(this._regexCache.keys().next().value);
          }
        } else {
          re.lastIndex = 0;
        }
        const repTemplate = String(r.replace_string ?? '').replace(/\{\{match\}\}/gi, '$0');
        const trims = Array.isArray(r.trim_strings)
          ? r.trim_strings.filter(Boolean).map((t) => this.substitudeMacros(String(t)))
          : [];
        const filterTrim = (str) => {
          let s = String(str ?? '');
          for (const t of trims) {
            if (t) s = s.split(t).join('');
          }
          return s;
        };

        out = out.replace(re, (...args) => {
          const lastArg = args[args.length - 1];
          const hasNamedGroups = args.length >= 3 && lastArg !== null && typeof lastArg === 'object' && !Array.isArray(lastArg);
          const maybeGroups = hasNamedGroups ? lastArg : null;
          const maxCaptureIdx = Math.max(0, args.length - (hasNamedGroups ? 3 : 2));
          const replaced = repTemplate.replace(/\$\$|\$&|\$(\d+)|\$<([^>]+)>/g, (token, num, groupName) => {
            if (token === '$$') return '$$';
            if (token === '$&') return args[0] ? filterTrim(args[0]) : '';
            let val = '';
            if (num !== undefined) {
              const n = Number(num);
              val = (n >= 0 && n <= maxCaptureIdx) ? (args[n] ?? '') : '';
            } else if (groupName && maybeGroups) {
              val = maybeGroups[groupName] ?? '';
            }
            return val ? filterTrim(val) : '';
          });
          return replaced.includes('{{') ? this.substitudeMacros(replaced) : replaced;
        });
      } catch (_) {}
    }
    if (source === 'ai_output' && destination === 'display') {
      if (this.messageFormatter && this._messageFormatterHooks?.length) {
        out = this.messageFormatter.runStage('afterRegex', out, { source, destination, depth, ...info });
      }
      out = stripHiddenDisplayTags(out);
    }
    return out;
  }

  async loadPresetHelperScript(sc) {
    if (!sc || !sc.content || !String(sc.content).trim()) return false;
    const key = `preset_sc:${sc.id || sc.name}:${sc.content.length}`;
    if (this.loadedWorkshopScriptIds.has(key)) return true;
    this.loadedWorkshopScriptIds.add(key);
    const locHref = (typeof window !== 'undefined' && window.location?.href && /^https?:/i.test(window.location.href))
      ? window.location.href
      : 'http://127.0.0.1:18923/';
    const baseHref = new URL('./vendor/', locHref).href;
    const code = rewriteScriptVendorImports(sc.content, baseHref);
    const blob = new Blob([code], { type: 'application/javascript' });
    const blobUrl = URL.createObjectURL(blob);
    try {
      this.setCurrentScript({ index: 999, name: sc.name || 'preset_script', buttons: [] });
      await import(blobUrl);
      bus.emit('dl_script_buttons_updated');
      return true;
    } finally {
      URL.revokeObjectURL(blobUrl);
    }
  }



  _findTreeScriptByKey(trees, sid) {
    for (const node of trees || []) {
      if (!node) continue;
      if (node.type === 'folder' && Array.isArray(node.scripts)) {
        const hit = this._findTreeScriptByKey(node.scripts, sid);
        if (hit) return hit;
      } else if (node.type === 'script') {
        if (String(node.id || '') === sid || String(node.name || '') === sid) return node;
      }
    }
    return null;
  }

  _resolveScriptFromStack() {
    let stack = '';
    try {
      stack = String(new Error().stack || '');
    } catch (_) {
      return null;
    }
    if (!stack) return null;
    // 1. 匹配动态注入的 sourceURL 标签 (https://dl-script.local/<scope>/<encodedSid>.js)
    const dynMatch = stack.match(/dl-script\.local\/(global|character|preset)\/([^.:\s?)]+)\.js/);
    if (dynMatch) {
      const scope = dynMatch[1];
      let decoded = dynMatch[2];
      try { decoded = decodeURIComponent(decoded); } catch (_) {}
      const treeHit = scope === 'global'
        ? this._findTreeScriptByKey(this.globalScriptTrees, decoded)
        : this._findTreeScriptByKey(this.scriptTrees, decoded);
      const cardHit = scope !== 'global'
        ? (this.cardMeta?.scripts || []).find((s) => String(s?.id || `script_${s?.index}`) === decoded || String(s?.name || '') === decoded)
        : null;
      const node = treeHit || cardHit;
      return {
        sid: String(node?.id || node?.name || decoded),
        name: String(node?.name || node?.id || decoded),
        scope,
      };
    }
    // 2. 匹配内置/角色卡静态脚本文件路径（优先精确匹配 cardMeta.scripts[].file，其次匹配 mvu-bundle.js -> mvu）
    const cardScripts = this.cardMeta?.scripts || [];
    for (const sc of cardScripts) {
      const relFile = String(sc?.file || '').replace(/^\.\//, '');
      if (relFile && stack.includes(relFile)) {
        return {
          sid: String(sc.id || sc.name || `script_${sc.index}`),
          name: String(sc.name || sc.id || `script_${sc.index}`),
          scope: 'character',
        };
      }
    }
    if (stack.includes('mvu-bundle.js')) {
      const mvuSc = cardScripts.find((s) => String(s?.name || '').trim().toLowerCase() === 'mvu');
      if (mvuSc) {
        return {
          sid: String(mvuSc.id || mvuSc.name),
          name: String(mvuSc.name || 'mvu'),
          scope: 'character',
        };
      }
    }
    return null;
  }

  _resolveActiveScriptContext(option = {}) {
    if (option?.script_id) {
      const explicitSid = String(option.script_id);
      const hasDirectHit = Boolean(
        this.scriptVariables?.[explicitSid] ||
        this.globalScriptVariables?.[explicitSid] ||
        this._findTreeScriptByKey(this.scriptTrees, explicitSid) ||
        this._findTreeScriptByKey(this.globalScriptTrees, explicitSid) ||
        (this.cardMeta?.scripts || []).some(
          (s) => String(s?.id || `script_${s?.index}`) === explicitSid || String(s?.name || '') === explicitSid
        )
      );
      if (!hasDirectHit && explicitSid === 'da92adb3-1de7-4342-8ae4-5e9a56ae17b1') {
        const aliasTarget =
          this._findTreeScriptByKey(this.scriptTrees, '进击剧情窗口') ||
          (this.cardMeta?.scripts || []).find((s) => String(s?.name || '') === '进击剧情窗口');
        if (aliasTarget) {
          const resolvedSid = String(aliasTarget.id || aliasTarget.name || explicitSid);
          return { sid: resolvedSid, name: String(aliasTarget.name || resolvedSid), explicit: true, scope: 'character' };
        }
      }
      return { sid: explicitSid, name: explicitSid, explicit: true, scope: null };
    }
    const stackHit = this._resolveScriptFromStack();
    if (stackHit) {
      return { sid: stackHit.sid, name: stackHit.name, explicit: false, scope: stackHit.scope };
    }
    if (this.currentScript && (this.currentScript.id || this.currentScript.name)) {
      return {
        sid: String(this.currentScript.id || this.currentScript.name),
        name: String(this.currentScript.name || this.currentScript.id),
        explicit: false,
        scope: this.currentScript.scope || null,
      };
    }
    return { sid: 'default', name: 'mvu', explicit: false, scope: null };
  }

  _isGlobalScriptKey(sid, explicitId = false, resolvedScope = null) {
    const effScope = resolvedScope || this.currentScript?.scope || null;
    if (!explicitId && effScope === 'global') return true;
    const inGlobal = Boolean(this._findTreeScriptByKey(this.globalScriptTrees, sid));
    if (!inGlobal) return false;
    if (!explicitId && effScope === 'character') return false;
    const inCard = Boolean(
      this._findTreeScriptByKey(this.scriptTrees, sid) ||
      (this.cardMeta?.scripts || []).some((s) => String(s?.id || `script_${s?.index}`) === sid || String(s?.name || '') === sid)
    );
    return !inCard || effScope === 'global';
  }

  _collectEnabledTreeScripts(trees, out = []) {
    for (const node of trees || []) {
      if (!node || !node.enabled) continue;
      if (node.type === 'folder' && Array.isArray(node.scripts)) {
        this._collectEnabledTreeScripts(node.scripts, out);
      } else if (node.type === 'script' && node.content && String(node.content).trim()) {
        out.push(node);
      }
    }
    return out;
  }

  async _executeDynamicEsmCode(code, sourceTag = '') {
    const taggedCode = sourceTag ? `${code}
//# sourceURL=${sourceTag}` : code;
    const canUseBlobUrl = (
      typeof window !== 'undefined' &&
      typeof document !== 'undefined' &&
      Boolean(document?.body) &&
      typeof URL !== 'undefined' &&
      typeof URL.createObjectURL === 'function'
    );
    if (canUseBlobUrl) {
      const blob = new Blob([taggedCode], { type: 'application/javascript' });
      const blobUrl = URL.createObjectURL(blob);
      try {
        await import(blobUrl);
        return;
      } finally {
        URL.revokeObjectURL(blobUrl);
      }
    }
    const dataUrl = `data:text/javascript;charset=utf-8,${encodeURIComponent(taggedCode + `\n//# run=${Date.now()}_${Math.random()}`)}`;
    await import(dataUrl);
  }

  _syncStaticScriptButtonsFromTrees(trees, prevButtonOwners) {
    const nextOwners = new Set();
    const walk = (list) => {
      for (const n of list || []) {
        if (!n) continue;
        if (n.type === 'folder') {
          if (n.enabled !== false && Array.isArray(n.scripts)) walk(n.scripts);
        } else if (n.type === 'script') {
          const key = n.name || n.id;
          if (!key) continue;
          if (n.enabled !== false && n.button?.enabled && Array.isArray(n.button.buttons)) {
            this.scriptButtonsMap.set(key, deepClone(n.button.buttons));
            nextOwners.add(key);
          } else if (prevButtonOwners?.has(key)) {
            this.scriptButtonsMap.delete(key);
          }
        }
      }
    };
    walk(trees);
    if (prevButtonOwners) {
      for (const oldKey of prevButtonOwners) {
        if (!nextOwners.has(oldKey)) {
          this.scriptButtonsMap.delete(oldKey);
        }
      }
    }
    return nextOwners;
  }

  async loadGlobalScripts() {
    this._globalButtonOwners = this._syncStaticScriptButtonsFromTrees(this.globalScriptTrees, this._globalButtonOwners);
    const rawScripts = this._collectEnabledTreeScripts(this.globalScriptTrees);
    const isMvuSc = (s) => {
      const n = String(s?.name || '').trim().toLowerCase();
      const c = String(s?.content || '');
      return n === 'mvu' || /MagVarUpdate|mvu-bundle\.js/i.test(c);
    };
    const scripts = [...rawScripts].sort((a, b) => (isMvuSc(b) ? 1 : 0) - (isMvuSc(a) ? 1 : 0));
    const locHref = (typeof window !== 'undefined' && window.location?.href && /^https?:/i.test(window.location.href))
      ? window.location.href
      : 'http://127.0.0.1:18923/';
    const baseHref = new URL('./vendor/', locHref).href;
    let count = 0;
    for (const sc of scripts) {
      const key = `global_sc:${sc.id || sc.name}:${sc.content.length}`;
      if (this.loadedGlobalScriptIds.has(key)) continue;
      this.loadedGlobalScriptIds.add(key);
      this.setCurrentScript({ index: -3, id: sc.id, name: sc.name || sc.id || 'global_script', scope: 'global' });
      try {
        const code = rewriteScriptVendorImports(sc.content, baseHref);
        const srcTag = `https://dl-script.local/global/${encodeURIComponent(String(sc.id || sc.name || 'global_script'))}.js`;
        await this._executeDynamicEsmCode(code, srcTag);
        count++;
        if (isMvuSc(sc) && typeof window !== 'undefined' && !window.Mvu && typeof window.waitGlobalInitialized === 'function') {
          await Promise.race([
            window.waitGlobalInitialized('Mvu'),
            new Promise((r) => setTimeout(r, 1500)),
          ]);
        }
      } catch (err) {
        console.error(`[GlobalScriptLoader] failed to run script "${sc.name}":`, err);
      } finally {
        this.setCurrentScript(null);
      }
    }
    if (count > 0) {
      console.info(`[GlobalScriptLoader] 已动态加载 ${count} 个跨角色卡全局脚本`);
      bus.emit('dl_script_buttons_updated');
      await bus.emit(TAVERN_EVENTS.CHAT_CHANGED, this.chatId);
    }
    return count;
  }

  _isSupersededByEnabledGlobalScript(workshopSc, globalScripts) {
    if (!workshopSc || !Array.isArray(globalScripts) || !globalScripts.length) return false;
    const matched = globalScripts.find(
      (g) => (workshopSc.id && g.id === workshopSc.id) || (workshopSc.name && g.name === workshopSc.name),
    );
    if (!matched) return false;
    const parseRank = (txt) => {
      const s = String(txt || '');
      const adaptM = /appAdaptedVersion\s*:\s*(\d+)/.exec(s);
      const adaptV = adaptM ? Number(adaptM[1]) : (s.includes('__DLSE_APP_ADAPTED__') ? 1 : 0);
      const verM = /(?:const|let|var)\s+VERSION\s*=\s*['"](\d+(?:\.\d+)*)['"]/.exec(s);
      const parts = verM ? verM[1].split('.').map((n) => Number(n) || 0) : [0, 0, 0];
      return { adaptV, parts };
    };
    const gRank = parseRank(matched.content);
    const wRank = parseRank(workshopSc.content);
    const maxLen = Math.max(gRank.parts.length, wRank.parts.length);
    for (let i = 0; i < maxLen; i++) {
      const gv = gRank.parts[i] || 0;
      const wv = wRank.parts[i] || 0;
      if (gv !== wv) return gv > wv;
    }
    return gRank.adaptV >= wRank.adaptV;
  }

  async loadWorkshopScripts() {
    this._cardButtonOwners = this._syncStaticScriptButtonsFromTrees(this.scriptTrees, this._cardButtonOwners);
    const scripts = this._collectEnabledTreeScripts(this.scriptTrees);
    const enabledGlobalScripts = this._collectEnabledTreeScripts(this.globalScriptTrees);
    const locHref = (typeof window !== 'undefined' && window.location?.href && /^https?:/i.test(window.location.href))
      ? window.location.href
      : 'http://127.0.0.1:18923/';
    const baseHref = new URL('./vendor/', locHref).href;
    let count = 0;
    for (const sc of scripts) {
      if (sc._staticLoaded) continue;
      if (this._isSupersededByEnabledGlobalScript(sc, enabledGlobalScripts)) {
        console.info(`[WorkshopLoader] 跳过已被全局脚本同版或新版接管的工坊副本: "${sc.name || sc.id}"`);
        continue;
      }
      const key = `${sc.id || sc.name}:${sc.content.length}`;
      if (this.loadedWorkshopScriptIds.has(key)) continue;
      this.loadedWorkshopScriptIds.add(key);
      this.setCurrentScript({ index: -1, id: sc.id, name: sc.name || sc.id || 'workshop_script', scope: 'character' });
      try {
        // 将创意工坊脚本内的外网及相对 vendor 依赖统一改写为本地绝对路径，支持 Blob ESM 加载
        const code = rewriteScriptVendorImports(sc.content, baseHref);
        const srcTag = `https://dl-script.local/character/${encodeURIComponent(String(sc.id || sc.name || 'workshop_script'))}.js`;
        await this._executeDynamicEsmCode(code, srcTag);
        count++;
      } catch (err) {
        console.error(`[WorkshopLoader] failed to run script "${sc.name}":`, err);
      } finally {
        this.setCurrentScript(null);
      }
    }
    const deferredBuiltinCount = this._staticBootCompleted
      ? await this._loadDeferredBuiltinScripts(locHref)
      : 0;
    if (count > 0) {
      console.info(`[WorkshopLoader] 已动态加载 ${count} 个创意工坊脚本`);
    }
    if (deferredBuiltinCount > 0) {
      console.info(`[BuiltinLoader] 已动态补载 ${deferredBuiltinCount} 个新启用的内置脚本`);
    }
    if (count > 0 || deferredBuiltinCount > 0) {
      await bus.emit(TAVERN_EVENTS.CHAT_CHANGED, this.chatId);
    }
    return count + deferredBuiltinCount;
  }

  unloadPresetScripts(keepKeys = new Set()) {
    let buttonsChanged = false;
    for (const [oldKey, handle] of Array.from(this._presetScriptHandles.entries())) {
      if (keepKeys.has(oldKey)) continue;
      if (handle?.btnKey && this.scriptButtonsMap.has(handle.btnKey)) {
        this.scriptButtonsMap.delete(handle.btnKey);
        buttonsChanged = true;
      }
      if (handle?.iframe) {
        try {
          handle.iframe.contentWindow?.dispatchEvent?.(new Event('pagehide'));
        } catch (_) {}
        try {
          handle.iframe.remove();
        } catch (_) {}
      }
      if (typeof handle?.cleanup === 'function') {
        try { handle.cleanup(); } catch (_) {}
      }
      this._presetScriptHandles.delete(oldKey);
      this.loadedPresetScriptIds.delete(oldKey);
    }
    if (keepKeys.size === 0 && typeof window !== 'undefined') {
      try { window.__eriiStorybook?.cleanup?.(); } catch (_) {}
    }
    if (buttonsChanged) {
      bus.emit('dl_script_buttons_updated');
    }
  }

  async loadPresetScripts() {
    if (this.presetEngine?.options?.enablePresetScripts === false) {
      this.unloadPresetScripts(new Set());
      return 0;
    }
    const scripts = this.presetEngine?.getActiveHelperScripts?.() || [];
    const activeName = this.presetEngine?.getLoadedPresetName?.() || '';
    const activeItems = [];
    for (const sc of scripts) {
      if (!sc || sc.enabled === false || !sc.content || !String(sc.content).trim()) continue;
      const key = `${activeName}::${sc.id || sc.name}:${String(sc.content).length}`;
      activeItems.push({ key, sc });
    }
    const desiredKeys = new Set(activeItems.map((x) => x.key));
    this.unloadPresetScripts(desiredKeys);

    const locHref = (typeof window !== 'undefined' && window.location?.href && /^https?:/i.test(window.location.href))
      ? window.location.href
      : 'http://127.0.0.1:18923/';
    const baseHref = new URL('./vendor/', locHref).href;
    const safeDocBaseHref = locHref.replace(/["<>]/g, '');
    const canUseSandboxIframe = (
      typeof document !== 'undefined' &&
      Boolean(document.body) &&
      typeof document.createElement === 'function' &&
      'srcdoc' in document.createElement('iframe')
    );

    let count = 0;
    for (const { key, sc } of activeItems) {
      if (this.loadedPresetScriptIds.has(key)) continue;
      const btnKey = sc.name || sc.id || 'preset_script';
      if (sc.button?.enabled && Array.isArray(sc.button.buttons)) {
        this.scriptButtonsMap.set(btnKey, deepClone(sc.button.buttons));
      }
      this.loadedPresetScriptIds.add(key);
      this.setCurrentScript({ index: -2, name: sc.name || 'preset_script' });
      try {
        // 统一将预设脚本内的外网及相对路径 mvu_zod.js / mvu-bundle.js 改写为本地绝对路径
        const code = rewriteScriptVendorImports(sc.content, baseHref);
        if (canUseSandboxIframe) {
          const hostRoot = document.getElementById('tavern_helper') || document.body;
          const iframe = document.createElement('iframe');
          iframe.className = 'dl-preset-script-sandbox';
          iframe.style.cssText = 'display:none!important;width:0;height:0;border:0;';
          iframe.setAttribute('sandbox', 'allow-scripts allow-same-origin allow-forms allow-popups allow-modals');
          const safeModuleCode = code.replace(/<\/script/gi, '<\\/script');
          await new Promise((resolve) => {
            let settled = false;
            const done = () => {
              if (settled) return;
              settled = true;
              clearTimeout(timer);
              resolve();
            };
            const timer = setTimeout(done, 1500);
            iframe.addEventListener('load', done, { once: true });
            iframe.addEventListener('error', done, { once: true });
            const safeOwnerJson = JSON.stringify(btnKey).replace(/<\/script/gi, '<\\/script');
            iframe.srcdoc = `<!DOCTYPE html><html><head><meta charset="utf-8"><base href="${safeDocBaseHref}"></head><body><script>(function(){
              var __tracked = [];
              var __scOwner = ${safeOwnerJson};
              try{
                ['TavernHelper','SillyTavern','Mvu','EjsTemplate','eventSource','tavern_events','iframe_events','AutoCardUpdaterAPI','toastr','_','$','jQuery','YAML','DOMPurify','showdown','z','saveChat','saveSettingsDebounced','errorCatched'].forEach(function(k){
                  if(!(k in window) && parent && (k in parent)) window[k] = parent[k];
                });
                if(parent && parent.TavernHelper && typeof parent.TavernHelper === 'object'){
                  Object.keys(parent.TavernHelper).forEach(function(k){
                    if(!(k in window)) window[k] = parent.TavernHelper[k];
                  });
                  window.getScriptName = function(){ return __scOwner; };
                  window.getScriptButtons = function(){ return parent.TavernHelper.getScriptButtons({ script_name: __scOwner }); };
                  window.replaceScriptButtons = function(b){ return parent.TavernHelper.replaceScriptButtons(b, { script_name: __scOwner }); };
                  window.updateScriptButtonsWith = function(fn){ return parent.TavernHelper.updateScriptButtonsWith(fn, { script_name: __scOwner }); };
                  window.appendInexistentScriptButtons = function(b){ return parent.TavernHelper.appendInexistentScriptButtons(b, { script_name: __scOwner }); };
                }
                if(parent && parent.console){
                  ['log','info','warn','error'].forEach(function(lv){
                    if(typeof parent.console[lv] === 'function'){
                      window.console[lv] = function(){
                        try{ parent.console[lv].apply(parent.console, arguments); }catch(_){}
                      };
                    }
                  });
                }
                if(parent && typeof parent.eventRemoveListener === 'function'){
                  ['eventOn','eventOnce','eventMakeFirst','eventMakeLast'].forEach(function(fnName){
                    if(typeof parent[fnName] === 'function'){
                      var wrapped = function(ev, fn){
                        __tracked.push([ev, fn]);
                        return parent[fnName](ev, fn);
                      };
                      window[fnName] = wrapped;
                    }
                  });
                  window.addEventListener('pagehide', function(){
                    while(__tracked.length){
                      var p = __tracked.pop();
                      try{ parent.eventRemoveListener(p[0], p[1]); }catch(_){}
                    }
                  });
                }
              }catch(_){}
            })();<\/script><script type="module">${safeModuleCode}<\/script></body></html>`;
            hostRoot.appendChild(iframe);
          });
          this._presetScriptHandles.set(key, { btnKey, iframe });
          count++;
        } else {
          const dataUrl = `data:text/javascript;charset=utf-8,${encodeURIComponent(code + `\n//# run=${Date.now()}_${Math.random()}`)}`;
          await import(dataUrl);
          this._presetScriptHandles.set(key, { btnKey, iframe: null });
          count++;
        }
      } catch (err) {
        console.error(`[PresetScriptLoader] failed to run "${sc.name}":`, err);
      } finally {
        this.setCurrentScript(null);
      }
    }
    if (count > 0) {
      console.info(`[PresetScriptLoader] 已加载 ${count} 个预设内置脚本 (${activeName})`);
      bus.emit('dl_script_buttons_updated');
    }
    return count;
  }

  setCurrentScript(sc) {
    this.currentScript = sc || null;
  }

  markBuiltinScriptFileLoaded(file) {
    const f = String(file || '').trim();
    if (f) this._loadedBuiltinScriptFiles.add(f);
  }

  markStaticBootCompleted() {
    this._staticBootCompleted = true;
  }

  _collectTreeMapByBuiltin(trees = this.scriptTrees) {
    const byId = new Map();
    const byName = new Map();
    const walk = (nodes) => {
      for (const n of nodes || []) {
        if (!n || typeof n !== 'object') continue;
        if (n.type === 'folder' && Array.isArray(n.scripts)) {
          walk(n.scripts);
        } else {
          if (n.id != null) byId.set(String(n.id), n);
          if (n.name) byName.set(String(n.name).trim(), n);
        }
      }
    };
    walk(trees);
    return { byId, byName };
  }

  syncDisabledCardScriptsFromTrees(trees = this.scriptTrees) {
    const builtinScripts = Array.isArray(this.cardMeta?.scripts) ? this.cardMeta.scripts : [];
    if (!builtinScripts.length || !Array.isArray(trees)) return false;
    const { byId, byName } = this._collectTreeMapByBuiltin(trees);
    let changed = false;
    for (const sc of builtinScripts) {
      const sname = String(sc?.name || '').trim();
      if (!sname) continue;
      const node =
        (sc.id ? byId.get(String(sc.id)) : null) ||
        byId.get(`script_${sc.index}`) ||
        byName.get(sname);
      if (!node) continue;
      const shouldDisable = node.enabled === false;
      if (shouldDisable && !this.disabledCardScripts.has(sname)) {
        this.disabledCardScripts.add(sname);
        changed = true;
      } else if (!shouldDisable && this.disabledCardScripts.has(sname)) {
        this.disabledCardScripts.delete(sname);
        changed = true;
      }
    }
    if (changed) {
      this._saveJSON(this._ns + DISABLED_CARD_SCRIPTS_KEY, Array.from(this.disabledCardScripts));
    }
    return changed;
  }

  _healBuiltinScriptEnabledState() {
    const healed = this._loadJSON(this._ns + CARD_SCRIPTS_HEALED_KEY, false);
    if (healed === CARD_SCRIPTS_HEAL_VERSION) return;
    const builtinScripts = Array.isArray(this.cardMeta?.scripts) ? this.cardMeta.scripts : [];
    if (!builtinScripts.length) {
      this._saveJSON(this._ns + CARD_SCRIPTS_HEALED_KEY, CARD_SCRIPTS_HEAL_VERSION);
      return;
    }
    const isIncrementalV2 = healed === true;
    const { byId, byName } = this._collectTreeMapByBuiltin(this.scriptTrees);

    // 收集当前仍在生效的创意工坊脚本停用/替换目标（排除旧版卡升级已被移除的孤儿 script_N 记录）
    const activeWorkshopControlledIds = new Set();
    const activeWorkshopControlledNames = new Set();
    for (const wsKey of ['dl_workshop', 'cygf_workshop']) {
      const records = Array.isArray(this.globalVariables?.[wsKey]?.records)
        ? this.globalVariables[wsKey].records
        : [];
      for (const rec of records) {
        for (const it of Array.isArray(rec?.items) ? rec.items : []) {
          if (!it || it.kind !== 'script' || (it.op !== 'disable' && it.op !== 'replace')) continue;
          const locId = it.loc?.id != null ? String(it.loc.id) : '';
          if (locId && byId.has(locId)) {
            activeWorkshopControlledIds.add(locId);
            const tName = String(it.target?.name || it.name || '').trim();
            if (tName) activeWorkshopControlledNames.add(tName);
          }
        }
      }
    }

    const isEssentialSchemaOrCoreScriptV1 = (sname) => (
      sname === 'mvu' ||
      sname === '斗罗ZOD' ||
      sname === '斗罗剧情窗口' ||
      sname === '斗罗开局' ||
      sname === '斗罗创意工坊' ||
      sname === '斗罗宗门血脉' ||
      sname.startsWith('斗罗核心·') ||
      sname.startsWith('斗罗金手指·') ||
      sname === '火影ZOD' ||
      sname === '火影剧情窗口' ||
      sname === '火影开局' ||
      sname === '火影状态栏' ||
      sname === '进击ZOD' ||
      sname === '进击剧情窗口' ||
      sname === '进击开局' ||
      sname === '进击状态栏'
    );

    const isEssentialSchemaOrCoreScript = (sname) => {
      if (isEssentialSchemaOrCoreScriptV1(sname)) return true;
      const lower = sname.toLowerCase();
      return (
        lower === 'mvu' ||
        lower === 'zod' ||
        lower === 're0' ||
        sname === '斗罗楼层' ||
        sname === '斗罗状态栏' ||
        sname === '龙族小手机' ||
        sname === '龙族状态栏' ||
        sname === '创意工坊' ||
        sname === '蛊真人楼层' ||
        sname === '蛊真人ZOD' ||
        sname === '蛊真人剧情窗口' ||
        sname === '蛊真人开局' ||
        sname === '宝黄天·信道传书' ||
        sname === '蛊真人状态栏' ||
        sname === '蛊真人经营与成就' ||
        sname === 'Re:0 世界书悬浮球' ||
        sname === 'Re:0·轮回存档' ||
        sname === '狐妖ZOD' ||
        sname === '狐妖楼层' ||
        sname === '狐妖状态栏' ||
        sname === '狐妖开局' ||
        sname === '狐妖正文美化' ||
        sname === '火影楼层' ||
        sname === '进击楼层' ||
        sname === '一人楼层' ||
        sname === '一人ZOD' ||
        sname === '一人剧情窗口' ||
        sname === '一人开局' ||
        sname === '一人名录' ||
        sname === '一人通讯' ||
        sname === '一人状态栏' ||
        sname === '鬼灭楼层' ||
        sname === '鬼灭ZOD' ||
        sname === '鬼灭剧情窗口' ||
        sname === '鬼灭开局' ||
        sname === '鬼灭头像' ||
        sname === '鬼灭状态栏' ||
        sname === '鬼灭传书' ||
        sname === '咒术楼层' ||
        sname === '咒术ZOD' ||
        sname === '咒术剧情窗口' ||
        sname === '咒术开局' ||
        sname === '咒术头像' ||
        sname === '咒术小手机' ||
        sname === '咒术状态栏' ||
        sname === '咒术势力传承' ||
        sname === '咒术配乐' ||
        sname === '遮天扩展包' ||
        sname === '遮天宇宙ZOD' ||
        sname === '遮天剧情窗口' ||
        sname === '遮天头像' ||
        sname === '遮天开局' ||
        sname === '遮天楼层' ||
        sname === '遮天道卷状态栏'
      );
    };

    const shouldHealScript = (sname) => (
      isIncrementalV2
        ? (isEssentialSchemaOrCoreScript(sname) && !isEssentialSchemaOrCoreScriptV1(sname))
        : isEssentialSchemaOrCoreScript(sname)
    );

    let treesMutated = false;
    let disabledMutated = false;
    for (const sc of builtinScripts) {
      const sname = String(sc?.name || '').trim();
      if (!sname) continue;
      const node =
        (sc.id ? byId.get(String(sc.id)) : null) ||
        byId.get(`script_${sc.index}`) ||
        byName.get(sname);
      const controlledByWorkshop =
        (node?.id != null && activeWorkshopControlledIds.has(String(node.id))) ||
        activeWorkshopControlledNames.has(sname);

      if (!controlledByWorkshop && shouldHealScript(sname) && sc.enabled !== false) {
        if (node && node.enabled === false) {
          node.enabled = true;
          treesMutated = true;
        }
        if (this.disabledCardScripts.has(sname)) {
          this.disabledCardScripts.delete(sname);
          disabledMutated = true;
        }
      } else if (node && node.enabled !== false && this.disabledCardScripts.has(sname)) {
        // 清理 2.1.0 -> 2.2.0 升级时已重置 scriptTrees 但遗漏清理的孤儿禁用项
        this.disabledCardScripts.delete(sname);
        disabledMutated = true;
      }
    }

    if (treesMutated) {
      this._saveJSON(this._ns + SCRIPTS_STORE_KEY, this.scriptTrees);
    }
    if (disabledMutated) {
      this._saveJSON(this._ns + DISABLED_CARD_SCRIPTS_KEY, Array.from(this.disabledCardScripts));
    }
    this._saveJSON(this._ns + CARD_SCRIPTS_HEALED_KEY, CARD_SCRIPTS_HEAL_VERSION);
  }

  async _loadDeferredBuiltinScripts(locHref) {
    const builtinScripts = Array.isArray(this.cardMeta?.scripts) ? this.cardMeta.scripts : [];
    if (!builtinScripts.length) return 0;
    const { byId, byName } = this._collectTreeMapByBuiltin(this.scriptTrees);
    const importer = typeof this._builtinModuleImporter === 'function'
      ? this._builtinModuleImporter
      : (url) => import(url);
    let loaded = 0;
    for (const sc of builtinScripts) {
      if (!sc || !sc.file || sc.enabled === false) continue;
      if (this._loadedBuiltinScriptFiles.has(sc.file)) continue;
      const sname = String(sc.name || '').trim();
      const customNode =
        (sc.id ? byId.get(String(sc.id)) : null) ||
        byId.get(`script_${sc.index}`) ||
        byName.get(sname);
      if (!this.isCardScriptEnabled(sname) || customNode?.enabled === false) continue;
      const hasCustomEdit = Boolean(
        customNode?.content &&
        String(customNode.content).trim() &&
        !customNode._builtinMirror
      );
      if (hasCustomEdit) continue;

      this.setCurrentScript(sc);
      try {
        const targetUrl = new URL(`./${String(sc.file).replace(/^\.\//, '')}`, locHref).href;
        try {
          await importer(targetUrl, sc);
        } catch (_firstErr) {
          await new Promise((r) => setTimeout(r, 80));
          await importer(`${targetUrl}${targetUrl.includes('?') ? '&' : '?'}retry=${Date.now()}`, sc);
        }
        this._loadedBuiltinScriptFiles.add(sc.file);
        if (customNode) customNode._staticLoaded = true;
        loaded++;
      } catch (err) {
        console.error(`[BuiltinLoader] failed to hot-load script "${sname}" (${sc.file}):`, err);
      } finally {
        this.setCurrentScript(null);
      }
    }
    if (loaded > 0) {
      bus.emit('dl_script_buttons_updated');
    }
    return loaded;
  }

  isCardScriptEnabled(nameOrFile) {
    return !this.disabledCardScripts.has(String(nameOrFile || ''));
  }

  setCardScriptEnabled(nameOrFile, enabled) {
    const key = String(nameOrFile || '');
    if (!key) return;
    if (enabled) this.disabledCardScripts.delete(key);
    else this.disabledCardScripts.add(key);
    this._saveJSON(this._ns + DISABLED_CARD_SCRIPTS_KEY, Array.from(this.disabledCardScripts));
  }

  async saveAndReloadGlobalScriptTrees(trees) {
    if (!Array.isArray(trees)) return;
    this.globalScriptTrees = deepClone(trees);
    this._saveJSON(GLOBAL_SCRIPTS_STORE_KEY, this.globalScriptTrees);
    this.loadedGlobalScriptIds.clear();
    await this.loadGlobalScripts();
    bus.emit('dl_script_buttons_updated');
    bus.emit('dl_scripts_updated');
  }

  async saveAndReloadScriptTrees(trees) {
    if (!Array.isArray(trees)) return;
    const prevContentById = new Map();
    const walkPrev = (list) => {
      for (const n of list || []) {
        if (!n) continue;
        if (n.type === 'folder' && Array.isArray(n.scripts)) walkPrev(n.scripts);
        else if (n.id) prevContentById.set(n.id, n.content);
      }
    };
    walkPrev(this.scriptTrees);
    const nextTrees = deepClone(trees);
    const clearEditedMirror = (list) => {
      for (const n of list || []) {
        if (!n) continue;
        if (n.type === 'folder' && Array.isArray(n.scripts)) clearEditedMirror(n.scripts);
        else if (n._builtinMirror && n.id && prevContentById.has(n.id) && prevContentById.get(n.id) !== n.content) {
          delete n._builtinMirror;
        }
      }
    };
    clearEditedMirror(nextTrees);
    this.scriptTrees = nextTrees;
    this._saveJSON(this._ns + SCRIPTS_STORE_KEY, this.scriptTrees);
    this.syncDisabledCardScriptsFromTrees(this.scriptTrees);
    this.loadedWorkshopScriptIds.clear();
    await this.loadWorkshopScripts();
    bus.emit('dl_script_buttons_updated');
    bus.emit('dl_scripts_updated');
  }

  setExtensionPrompt(key, value, position = 1, depth = 4, scan = false, role = 0, filter = null) {
    const k = String(key || '').trim();
    if (!k) return;
    const text = String(value ?? '');
    if (!text.trim()) {
      this.extensionPrompts.delete(k);
      return;
    }
    this.extensionPrompts.set(k, {
      key: k,
      value: text,
      position: Number(position ?? 1),
      depth: Math.max(0, Number(depth ?? 4)),
      scan: Boolean(scan),
      role: Number(role ?? 0),
      filter,
    });
  }

  async createChatMessages(messages = [], option = {}) {
    if (!Array.isArray(messages) || !messages.length) return [];
    const createdIds = [];
    const insertBeforeRaw = option?.insert_before;
    const hasInsertBefore = insertBeforeRaw !== undefined && insertBeforeRaw !== null && insertBeforeRaw !== 'end';
    let insertAt = hasInsertBefore && Number.isFinite(Number(insertBeforeRaw))
      ? Math.max(0, Math.min(this.chat.length, Number(insertBeforeRaw)))
      : this.chat.length;
    if (!hasInsertBefore && insertAt > 0 && this.chat[insertAt - 1]?._isPlaceholder) {
      insertAt -= 1;
    }

    for (const raw of messages) {
      if (!raw || typeof raw !== 'object') continue;
      const role = String(raw.role || (raw.is_user ? 'user' : 'assistant')).toLowerCase();
      const isUser = role === 'user' || Boolean(raw.is_user);
      const isSystem = role === 'system' || Boolean(raw.is_system) || Boolean(raw.is_hidden);
      const mesText = String(raw.message ?? raw.mes ?? '');
      const name = String(raw.name || (isUser ? (this.getUserName?.() || '你') : (this.charName || 'Assistant')));
      const entry = {
        name,
        is_user: isUser,
        is_system: isSystem,
        mes: mesText,
        swipes: Array.isArray(raw.swipes) && raw.swipes.length ? [...raw.swipes] : [mesText],
        swipe_id: Number.isFinite(Number(raw.swipe_id)) ? Number(raw.swipe_id) : 0,
        variables: raw.data !== undefined ? [deepClone(raw.data)] : (Array.isArray(raw.swipes_data) ? raw.swipes_data.map((d) => deepClone(d || {})) : [{}]),
        extra: raw.extra ? deepClone(raw.extra) : {},
        send_date: raw.send_date || new Date().toISOString(),
      };
      this.chat.splice(insertAt, 0, entry);
      createdIds.push(insertAt);
      insertAt += 1;
    }

    if (createdIds.length > 0) {
      this.saveChat();
      const caller = this.currentScript?.name || 'app';
      globalThis.__dlLogger?.audit?.('ScriptWrite', `createChatMessages by=${caller} floors=[${createdIds.slice(0, 6).join(',')}] count=${createdIds.length}`);
      if (option?.refresh !== 'none') {
        await this.onRenderChat();
      }
      for (const idx of createdIds) {
        const msg = this.chat[idx];
        if (!msg) continue;
        await bus.emit(msg.is_user ? TAVERN_EVENTS.MESSAGE_SENT : TAVERN_EVENTS.MESSAGE_RECEIVED, idx);
      }
    }
    return createdIds;
  }

  async setChatMessages(messages = [], option = {}) {
    if (!Array.isArray(messages)) return;
    const touched = [];
    for (const m of messages) {
      const idx = Number(m.message_id);
      if (!Number.isFinite(idx) || idx < 0 || idx >= this.chat.length) continue;
      const target = this.chat[idx];
      if (m.message !== undefined) {
        target.mes = String(m.message);
        if (Array.isArray(target.swipes)) target.swipes[target.swipe_id || 0] = target.mes;
      }
      if (Array.isArray(m.swipes)) {
        target.swipes = [...m.swipes];
        target.mes = target.swipes[target.swipe_id || 0] ?? target.mes;
      }
      if (Array.isArray(m.swipes_data)) {
        target.variables = m.swipes_data.map((d) => deepClone(d || {}));
      }
      if (m.data !== undefined) {
        if (!Array.isArray(target.variables)) target.variables = [];
        target.variables[target.swipe_id || 0] = deepClone(m.data);
      }
      if (m.extra !== undefined) target.extra = deepClone(m.extra);
      if ((Array.isArray(m.swipes_data) || m.data !== undefined) && target._varsCold) {
        delete target._varsCold;
      }
      bumpFloorRevision(target);
      touched.push(idx);
    }
    this.saveChat();
    if (touched.length > 0) {
      const caller = this.currentScript?.name || "app";
      globalThis.__dlLogger?.audit?.("ScriptWrite", `setChatMessages by=${caller} floors=[${touched.slice(0, 6).join(",")}] count=${touched.length}`);
    }
    if (option?.refresh !== 'none') {
      if (touched.length === 1 && typeof window !== 'undefined' && typeof window.__dlRenderSingleMessage === 'function') {
        await window.__dlRenderSingleMessage(touched[0]);
      } else {
        await this.onRenderChat();
      }
      for (const idx of touched) {
        await bus.emit(TAVERN_EVENTS.MESSAGE_UPDATED, idx);
      }
    }
  }

  async setChatMessage(patch = {}, message_id = 'latest', option = {}) {
    const idx = message_id === 'latest' || message_id == null ? this.chat.length - 1 : Number(message_id);
    if (!Number.isFinite(idx) || idx < 0 || idx >= this.chat.length) return;
    await this.setChatMessages([{ ...patch, message_id: idx }], option);
  }

  async deleteChatMessages(messageIds = [], option = {}) {
    if (!Array.isArray(messageIds) || !messageIds.length) return;
    const max = this.chat.length - 1;
    const uniqueSortedDesc = Array.from(
      new Set(
        messageIds
          .map((x) => {
            const n = Number(x);
            return n < 0 ? this.chat.length + n : n;
          })
          .filter((n) => Number.isInteger(n) && n >= 0 && n <= max)
      )
    ).sort((a, b) => b - a);
    if (!uniqueSortedDesc.length) return;
    const minDel = uniqueSortedDesc[uniqueSortedDesc.length - 1];
    const isContiguousTail = uniqueSortedDesc[0] === max
      && minDel === (max - uniqueSortedDesc.length + 1);
    if (!isContiguousTail) {
      await this.hydrateFloorVariablesRange(minDel, max);
      await this._coldVarsStore?.deleteFromFloorAsync?.(this._getChatStoreKey(this.chatId), minDel);
    }
    for (const idx of uniqueSortedDesc) {
      this.chat.splice(idx, 1);
    }
    if (isContiguousTail) {
      await this.onFloorsTruncated(minDel);
    } else {
      await this.ensureHotWindowHydrated();
    }
    this.syncLatestFloorMvuToChat();
    this.saveChat();
    if (option?.refresh !== 'none') {
      await this.onRenderChat();
    }
    for (const idx of uniqueSortedDesc) {
      await bus.emit(TAVERN_EVENTS.MESSAGE_DELETED, idx);
    }
  }

  async rotateChatMessages(begin, middle, end, option = {}) {
    const len = this.chat.length;
    const norm = (v) => Math.max(0, Math.min(len, v < 0 ? len + v : Number(v)));
    const b = norm(begin);
    const m = norm(middle);
    const e = norm(end);
    if (!(b <= m && m <= e) || b === e) return;
    await this.hydrateFloorVariablesRange(b, e - 1);
    await this._coldVarsStore?.deleteFromFloorAsync?.(this._getChatStoreKey(this.chatId), b);
    const rotated = [...this.chat.slice(m, e), ...this.chat.slice(b, m)];
    this.chat.splice(b, e - b, ...rotated);
    await this.ensureHotWindowHydrated();
    this.syncLatestFloorMvuToChat();
    this.saveChat();
    if (option?.refresh !== 'none') {
      await this.onRenderChat();
    }
  }

  getActivePersona() {
    return this.personaManager?.resolveActive(this.cardId, this.chatId) || {
      id: 'default', name: '你', description: '', position: 'in_prompt', depth: 2, role: 'system', _scope: 'default',
    };
  }

  getUserName() {
    return this.getActivePersona()?.name || '你';
  }

  getPersonaDescription() {
    return this.getActivePersona()?.description || '';
  }

  substitudeMacros(text, localVars = {}, { dryRun = false } = {}) {
    const str = String(text ?? '');
    if (!str || !str.includes('{{')) return str;
    let nonPlaceholderCount = 0;
    let lastUser = '';
    let lastChar = '';
    let lastAny = '';
    let foundUser = false;
    let foundChar = false;
    let foundAny = false;
    for (let i = this.chat.length - 1; i >= 0; i--) {
      const m = this.chat[i];
      if (!m || m._isPlaceholder) continue;
      nonPlaceholderCount += 1;
      if (!foundAny) {
        lastAny = m.mes || '';
        foundAny = true;
      }
      if (!foundUser && m.is_user) {
        lastUser = m.mes || '';
        foundUser = true;
      } else if (!foundChar && !m.is_user) {
        lastChar = m.mes || '';
        foundChar = true;
      }
    }
    let __macroOut = (evaluatePresetMacros(str, {
      user: this.getUserName(),
      persona: this.getPersonaDescription(),
      char: this.charName,
      lastMessageId: Math.max(0, nonPlaceholderCount - 1),
      lastUserMessage: lastUser,
      lastCharMessage: lastChar,
      lastMessage: lastAny,
      localVars,
      chatVars: this.chatVariables,
      globalVars: this.globalVariables,
      onGlobalVarSet: () => {
        if (!dryRun) this._saveJSON(this._ns + GLOBAL_VARS_KEY, this.globalVariables);
      },
    }));
    const __reg = window.__dlMacroRegistry;
    if (__reg && __reg.size > 0 && typeof __macroOut === 'string' && __macroOut.includes('{{')) {
      __macroOut = __macroOut.replace(/\{\{([^{}:\s]+)(?:::([^{}]*))?\}\}/g, (full, rawName, rawArg) => {
        const def = __reg.get(rawName);
        if (!def) return full;
        try {
          const fn = typeof def === 'function' ? def : def?.handler;
          if (typeof fn === 'function') {
            const val = fn({ unnamedArgs: rawArg !== undefined ? [rawArg] : [], rawArg, name: rawName });
            return val == null ? '' : String(val);
          }
          if (typeof def === 'string' || typeof def === 'number') return String(def);
          if (typeof def?.value === 'string') return def.value;
        } catch (_) {}
        return full;
      });
    }
    return __macroOut;
  }

  injectPrompts(prompts = []) {
    for (const p of prompts) {
      if (p && p.id) this.injectedPrompts.set(p.id, p);
    }
  }

  uninjectPrompts(ids = []) {
    for (const id of ids) this.injectedPrompts.delete(id);
  }

  get lastGenerationReasoning() { return this.llmClient.lastGenerationReasoning; }
  set lastGenerationReasoning(v) { this.llmClient.lastGenerationReasoning = v; }

  stopGenerationById(id) { return this.llmClient.stopGenerationById(id); }
  stopMainGeneration() { return this.llmClient.stopMainGeneration(); }

  async _callOpenAI(messages, opts = {}) {
    return this.llmClient.callOpenAI(messages, opts);
  }
  renderPromptTemplate(text) {
    return this.promptPipeline.renderPromptTemplate(text);
  }

  async assembleMessages(userInput = '', opts = {}) {
    return this.promptPipeline.assembleMessages(userInput, opts);
  }
  async generate(config = {}) {
    const genId = config.generation_id || `gen_${Date.now()}`;
    const isScriptGen = Boolean(config._fromScript);
    if (!isScriptGen) {
      if (!config._controllerManagedStop) {
        this.llmClient._mainAbortRequested = false;
      } else if (this.llmClient._mainAbortRequested) {
        const ab = new Error('生成已停止');
        ab.name = 'AbortError';
        throw ab;
      }
      this.llmClient._mainGenId = genId;
    }
    try {
      const genType = config.mode || 'normal';
      // 对齐 SillyTavern 官方时序：先触发 GENERATION_STARTED（供柏宝书等拓展解锁当轮自动总结状态机），再执行 generate_interceptor
      if (isScriptGen) {
        await bus.emit(IFRAME_EVENTS.GENERATION_STARTED, genId);
      } else {
        await bus.emit(TAVERN_EVENTS.GENERATION_STARTED, genType, {}, false);
      }
      if (!isScriptGen && this.llmClient._mainAbortRequested) {
        const ab = new Error('生成已停止');
        ab.name = 'AbortError';
        throw ab;
      }
      if (!isScriptGen && this.extensionEngine) {
        const intercept = await this.extensionEngine.runGenerateInterceptors(
          this.chat,
          this.apiConfig.maxContext || 200000,
          genType
        );
        if (intercept?.aborted) {
          console.info('[Shim] 生成已被拓展拦截:', intercept.by);
          return null;
        }
      }
      if (!isScriptGen && this.llmClient._mainAbortRequested) {
        const ab = new Error('生成已停止');
        ab.name = 'AbortError';
        throw ab;
      }
      if (!isScriptGen) {
        await bus.emit(TAVERN_EVENTS.GENERATION_AFTER_COMMANDS, genType, {}, false);
      }
      const messages = await this.assembleMessages(config.user_input || '', { mode: config.mode || 'normal' });
      if (isScriptGen && Array.isArray(config.injects) && config.injects.length > 0) {
        for (const inj of config.injects) {
          if (!inj || !inj.content) continue;
          const txt = this.substitudeMacros(this.renderPromptTemplate(String(inj.content))).trim();
          if (!txt) continue;
          const depth = Math.max(0, Number(inj.depth ?? 0));
          const at = Math.max(0, messages.length - depth);
          messages.splice(at, 0, { role: inj.role || 'system', content: txt });
        }
      }
      if (!isScriptGen && this.llmClient._mainAbortRequested) {
        const ab = new Error('生成已停止');
        ab.name = 'AbortError';
        throw ab;
      }
      let reply = await this._callOpenAI(messages, {
        stream: config.should_stream !== false,
        generationId: genId,
        isMain: !isScriptGen,
        genType,
        usePresetParams: !config.custom_api,
        customApi: isScriptGen ? (config.custom_api || null) : null,
        jsonSchema: isScriptGen ? (config.json_schema || null) : null,
        tools: isScriptGen ? (config.tools || null) : null,
        toolChoice: isScriptGen ? (config.tool_choice ?? null) : null,
        onToken: (full, delta, reasoning) => {
          if (isScriptGen) {
            bus.emit(IFRAME_EVENTS.STREAM_TOKEN_RECEIVED_FULLY, full, genId);
            bus.emit(IFRAME_EVENTS.STREAM_TOKEN_RECEIVED_INCREMENTALLY, delta, genId);
          } else {
            bus.emit(TAVERN_EVENTS.STREAM_TOKEN_RECEIVED, full, reasoning);
          }
        },
      });
      if (
        isScriptGen
        && Boolean(this.globalVariables?.extra_analysis)
        && typeof reply === 'string'
        && !config.json_schema
        && !(Array.isArray(config.tools) && config.tools.length > 0)
      ) {
        const baseVars = this.mvuPipeline?.findBaseVariables?.(this.chat.length - 1);
        const repaired = this.mvuPipeline ? (await import('../core/mvu-pipeline.js?v=1.0.6')).repairUpdateVariableBlock(reply, baseVars?.stat_data || null) : null;
        if (repaired?.hasBlock) reply = repaired.normalizedBlock || repaired.text;
      }
      if (isScriptGen) {
        await bus.emit(IFRAME_EVENTS.GENERATION_ENDED, typeof reply === 'string' ? reply : JSON.stringify(reply || ''), genId);
      }
      return reply;
    } finally {
      if (!isScriptGen && this.llmClient._mainGenId === genId) {
        // reserved for post-main-gen cleanup
      }
    }
  }

  async generateRaw(config = {}) {
    return this.promptPipeline.generateRaw(config);
  }
  /**
   * 委托独立 MvuPipeline 执行指定楼层的 MVU 变量解析（含自动格式修复与单楼层互斥锁）
   */
  async runMvuUpdateForMessage(mesIdx = this.chat.length - 1, { force = false, forceExtra = false } = {}) {
    const res = await this.mvuPipeline.processMessage(mesIdx, { force, forceExtra });
    return Boolean(res && res.ok);
  }

  _installLocalApiFetchInterceptor(target) {
    if (target?.__dlKvStore && this._kvStore === kvStore) this._kvStore = target.__dlKvStore;
    return installLocalApiFetchInterceptor(this, target, IMAGE_STORE_PREFIX);
  }
  installGlobals(target = window) {
    if (target?.__dlKvStore && this._kvStore === kvStore) this._kvStore = target.__dlKvStore;
    return installTavernGlobals(this, target, {
      EXT_SETTINGS_KEY,
      REGEX_STORE_KEY,
      SCRIPTS_STORE_KEY,
      GLOBAL_REGEX_STORE_KEY,
      GLOBAL_SCRIPTS_STORE_KEY,
    });
  }
}
