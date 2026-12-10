/**
 * 独立 Prompt 组装与模板求值管线（解耦自 tavern-shim.js）
 * 负责：EJS 模板渲染、世界书激活收集、宏替换、正则过滤、预设编排、深度注入与相邻同角色合并。
 */

import { bus, IFRAME_EVENTS, TAVERN_EVENTS } from '../shim/event-bus.js?v=1.0.3';
import { isPresetPlaceholderPrompt } from '../shim/preset-engine.js?v=1.0.3';
import { deepClone } from '../shim/tavern/formatters.js?v=1.0.3';
import { repairUpdateVariableBlock, stripStoryNoiseForExtraParser } from './mvu-pipeline.js?v=1.0.3';

const SEND_RECENT_FLOORS_KEY = 'dl_app_send_recent_floors';

/** 剥离旧楼层发送给 AI 的 MVU 变更块，避免历史差分占用上下文或干扰最新状态 */
export function stripMvuUpdateBlocks(text) {
  return String(text || '')
    .replace(/<UpdateVariable\b[^>]*>[\s\S]*?<\/UpdateVariable>/gi, '')
    .replace(/<JSONPatch\b[^>]*>[\s\S]*?<\/JSONPatch>/gi, '')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}
let _rawGenSeq = 0;

/**
 * 中英文分权 Token 估算（贴近 Claude / Gemini / DeepSeek 中文网文实际计费）：
 * - 中日韩文字与全角标点按 0.82 token/字
 * - 英文/数字/半角符号按 0.30 token/字符
 */
export function estimateTokens(text) {
  const s = String(text || '');
  if (!s) return 0;
  let cjk = 0;
  for (let i = 0; i < s.length; i++) {
    const code = s.charCodeAt(i);
    if (
      (code >= 0x3400 && code <= 0x9fff) ||
      (code >= 0xf900 && code <= 0xfaff) ||
      (code >= 0x3000 && code <= 0x303f) ||
      (code >= 0xff00 && code <= 0xffef)
    ) {
      cjk++;
    }
  }
  const other = s.length - cjk;
  return Math.round(cjk * 0.82 + other * 0.3);
}

export const DEFAULT_SEND_RECENT_FLOORS = 3;

export function getSendRecentFloorsSetting() {
  try {
    const raw = localStorage.getItem(SEND_RECENT_FLOORS_KEY);
    if (raw === null || raw === '') return DEFAULT_SEND_RECENT_FLOORS;
    const n = parseInt(raw, 10);
    if (!Number.isFinite(n) || n < 0) return DEFAULT_SEND_RECENT_FLOORS;
    return n;
  } catch (_) {
    return DEFAULT_SEND_RECENT_FLOORS;
  }
}

export function setSendRecentFloorsSetting(val) {
  const n = Math.max(0, parseInt(val, 10) || 0);
  try {
    localStorage.setItem(SEND_RECENT_FLOORS_KEY, String(n));
  } catch (_) {}
  return n;
}

export class PromptPipeline {
  constructor(runtime) {
    this.runtime = runtime;
    this.lastAssemblyStats = null;
    this._prevSentTokens = 0;
    this.sharedDefines = {};
    this.initialVariables = {};
    this.ejsFeatures = {
      enabled: true,
      ejs: true,
      generate_enabled: true,
      render_enabled: true,
      wi_enabled: true,
      sandbox: false,
    };
  }

  getSendRecentFloors() {
    return getSendRecentFloorsSetting();
  }

  get chat() { return this.runtime.chat; }
  get charName() { return this.runtime.charName; }
  get cardMeta() { return this.runtime.cardMeta; }
  get worldbook() { return this.runtime.worldbook; }
  get presetEngine() { return this.runtime.presetEngine; }
  get lorebookSettings() { return this.runtime.lorebookSettings; }
  get injectedPrompts() { return this.runtime.injectedPrompts; }
  get extensionPrompts() { return this.runtime.extensionPrompts; }

  getVariables(opt) { return this.runtime.getVariables(opt); }
  insertOrAssignVariables(v, opt) { return this.runtime.insertOrAssignVariables(v, opt); }
  getMvuSettings() { return this.runtime.getMvuSettings(); }
  substitudeMacros(t, lv, opts) { return this.runtime.substitudeMacros(t, lv, opts); }
  formatAsTavernRegexedString(t, s, d, depth) { return this.runtime.formatAsTavernRegexedString(t, s, d, depth); }
  _callOpenAI(msgs, opts) { return this.runtime._callOpenAI(msgs, opts); }

  buildEjsContext({ msgId = 'latest', dryRun = false, extraEnv = {} } = {}) {
    const safeReturn = (val) => (val !== null && typeof val === 'object' ? deepClone(val) : val);
    const getPath = (obj, path, def) => {
      if (!path) return safeReturn(obj ?? def);
      const p = String(path);
      if (window._?.get) {
        const val = window._.get(obj, p, undefined);
        return safeReturn(val === undefined ? def : val);
      }
      const direct = obj?.[p];
      if (direct !== undefined) return safeReturn(direct);
      const segs = p.replace(/\[(\d+)\]/g, '.$1').split('.').filter(Boolean);
      let cur = obj;
      for (const s of segs) {
        if (cur == null || typeof cur !== 'object') return safeReturn(def);
        cur = cur[s];
      }
      return safeReturn(cur === undefined ? def : cur);
    };
    const readVars = (opt) => (
      typeof this.runtime.getVariablesReadonly === 'function'
        ? this.runtime.getVariablesReadonly(opt)
        : this.getVariables(opt)
    );

    let resolvedMsgId = msgId;
    if (typeof msgId === 'number' && msgId < 0) {
      resolvedMsgId = Math.max(0, this.chat.length + msgId);
    }
    let latestMsgVars = readVars({ type: 'message', message_id: resolvedMsgId ?? 'latest' });
    if ((!latestMsgVars || Object.keys(latestMsgVars).length === 0) && (resolvedMsgId === 'latest' || resolvedMsgId == null)) {
      for (let i = this.chat.length - 1; i >= 0; i--) {
        const m = this.chat[i];
        if (!m || m._isPlaceholder) continue;
        const v = m.variables?.[m.swipe_id || 0];
        if (v && Object.keys(v).length > 0) {
          latestMsgVars = v;
          break;
        }
      }
    }
    const chatVars = readVars({ type: 'chat' });
    const globalVars = readVars({ type: 'global' });
    const mergedVariables = deepClone({
      ...(globalVars || {}),
      ...(this.initialVariables || {}),
      ...(chatVars || {}),
      ...(latestMsgVars || {}),
    });

    const writeScopedPath = (scopeType, path, val) => {
      const p = String(path || '');
      if (!p) return val;
      if (window._?.set) window._.set(mergedVariables, p, deepClone(val));
      else mergedVariables[p] = deepClone(val);
      if (dryRun) return val;
      const targetOpt = scopeType === 'global'
        ? { type: 'global' }
        : scopeType === 'message'
          ? { type: 'message', message_id: resolvedMsgId ?? 'latest' }
          : { type: 'chat' };
      if (/[.\[]/.test(p) && window._?.set) {
        const cur = this.getVariables(targetOpt);
        window._.set(cur, p, val);
        this.runtime.replaceVariables(cur, targetOpt);
      } else {
        this.insertOrAssignVariables({ [p]: val }, targetOpt);
      }
      return val;
    };

    const resolveScope = (opts) => {
      const s = String(opts?.scope || opts?.outscope || 'local').toLowerCase();
      if (s === 'global') return 'global';
      if (s === 'message') return 'message';
      return 'chat';
    };

    let lastUserId = -1;
    let lastUserMes = '';
    let lastCharId = -1;
    let lastCharMes = '';
    for (let i = this.chat.length - 1; i >= 0; i--) {
      const m = this.chat[i];
      if (!m || m._isPlaceholder) continue;
      if (lastUserId < 0 && m.is_user) {
        lastUserId = i;
        lastUserMes = m.mes || '';
      } else if (lastCharId < 0 && !m.is_user && !m.is_system) {
        lastCharId = i;
        lastCharMes = m.mes || '';
      }
      if (lastUserId >= 0 && lastCharId >= 0) break;
    }

    const userName = this.runtime.getUserName?.() || '你';
    const charName = this.charName || '';
    const getVarImpl = (path, opts = {}) => {
      const sc = String(opts?.scope || '').toLowerCase();
      if (sc === 'global') return getPath(globalVars, path, opts?.defaults);
      if (sc === 'local' || sc === 'chat') return getPath(chatVars, path, opts?.defaults);
      if (sc === 'message') return getPath(latestMsgVars, path, opts?.defaults);
      return getPath(mergedVariables, path, opts?.defaults);
    };
    const setVarImpl = (path, val, opts = {}) => {
      if (opts?.flags === 'nx' && getVarImpl(path, opts) !== undefined) return getVarImpl(path, opts);
      if (opts?.flags === 'xx' && getVarImpl(path, opts) === undefined) return undefined;
      return writeScopedPath(resolveScope(opts), path, val);
    };
    const incVarImpl = (path, delta = 1, opts = {}) => {
      const cur = Number(getVarImpl(path, opts) ?? 0);
      const next = (Number.isFinite(cur) ? cur : 0) + (Number(delta) || 0);
      return writeScopedPath(resolveScope(opts), path, next);
    };
    const insVarImpl = (path, val, opts = {}) => {
      const cur = getVarImpl(path, opts);
      let next;
      if (Array.isArray(cur)) next = [...cur, val];
      else if (cur && typeof cur === 'object' && val && typeof val === 'object') next = { ...cur, ...val };
      else if (typeof cur === 'string') next = cur + String(val ?? '');
      else next = [val];
      return writeScopedPath(resolveScope(opts), path, next);
    };
    const delVarImpl = (path, opts = {}) => {
      const p = String(path || '');
      if (!p) return false;
      if (window._?.unset) window._.unset(mergedVariables, p);
      else delete mergedVariables[p];
      if (!dryRun) {
        const sc = resolveScope(opts);
        const targetOpt = sc === 'global'
          ? { type: 'global' }
          : sc === 'message'
            ? { type: 'message', message_id: resolvedMsgId ?? 'latest' }
            : { type: 'chat' };
        const cur = this.getVariables(targetOpt);
        if (window._?.unset) window._.unset(cur, p);
        else delete cur[p];
        this.runtime.replaceVariables(cur, targetOpt);
      }
      return true;
    };
    const readCharField = (field) => {
      const cm = this.cardMeta || {};
      if (!field || field === 'description') return String(cm.description || '');
      if (field === 'personality') return String(cm.personality || '');
      if (field === 'scenario') return String(cm.scenario || '');
      if (field === 'first_mes' || field === 'greeting') return String(cm.first_mes || '');
      if (field === 'mes_example') return String(cm.mes_example || '');
      if (field === 'system_prompt') return String(cm.system_prompt || '');
      return cm[field] ?? '';
    };
    const readPresetPrompt = (idOrName) => {
      const list = this.presetEngine?.inUsePreset?.prompts || [];
      const hit = list.find((p) => p && (p.id === idOrName || p.name === idOrName));
      return hit ? String(hit.content || '') : '';
    };
    const readWorldInfo = async (bookOrKey, maybeKey) => {
      try {
        const bookName = maybeKey !== undefined
          ? String(bookOrKey || this.worldbook?.getCharWorldbookNames?.()?.primary || '')
          : String(this.worldbook?.getCharWorldbookNames?.()?.primary || '');
        const entryKey = maybeKey !== undefined ? maybeKey : bookOrKey;
        if (!bookName || typeof this.worldbook?.getWorldbookListHydrated !== 'function') return '';
        const list = await this.worldbook.getWorldbookListHydrated(bookName);
        if (!entryKey) return list.filter((e) => e && e.enabled !== false).map((e) => e.content || '').join('\n\n');
        const hit = list.find((e) => e && (
          String(e.uid) === String(entryKey) ||
          e.name === entryKey ||
          e.comment === entryKey ||
          (Array.isArray(e.strategy?.keys) && e.strategy.keys.includes(String(entryKey)))
        ));
        return hit ? String(hit.content || '') : '';
      } catch (_) {
        return '';
      }
    };

    const ctxObj = {
      ...(this.sharedDefines || {}),
      defines: this.sharedDefines,
      define: (k, v) => {
        if (k && typeof k === 'object') {
          Object.assign(this.sharedDefines, k);
          Object.assign(ctxObj, k);
        } else if (typeof k === 'string' && k) {
          this.sharedDefines[k] = v;
          ctxObj[k] = v;
        }
        return v;
      },
      variables: mergedVariables,
      getMessageVar: (path, opts) => getPath(latestMsgVars, path, opts?.defaults),
      getChatVar: (path, opts) => getPath(chatVars, path, opts?.defaults),
      getLocalVar: (path, opts) => getPath(chatVars, path, opts?.defaults),
      getGlobalVar: (path, opts) => getPath(globalVars, path, opts?.defaults),
      getvar: getVarImpl,
      setvar: setVarImpl,
      setChatVar: (path, val, opts) => setVarImpl(path, val, { ...(opts || {}), scope: 'local' }),
      setLocalVar: (path, val, opts) => setVarImpl(path, val, { ...(opts || {}), scope: 'local' }),
      setGlobalVar: (path, val, opts) => setVarImpl(path, val, { ...(opts || {}), scope: 'global' }),
      setMessageVar: (path, val, opts) => setVarImpl(path, val, { ...(opts || {}), scope: 'message' }),
      incvar: incVarImpl,
      incLocalVar: (path, d = 1, opts) => incVarImpl(path, d, { ...(opts || {}), scope: 'local' }),
      incGlobalVar: (path, d = 1, opts) => incVarImpl(path, d, { ...(opts || {}), scope: 'global' }),
      incMessageVar: (path, d = 1, opts) => incVarImpl(path, d, { ...(opts || {}), scope: 'message' }),
      decvar: (path, d = 1, opts) => incVarImpl(path, -(Number(d) || 0), opts),
      insvar: insVarImpl,
      delvar: delVarImpl,
      user: userName,
      userName,
      char: charName,
      charName,
      assistantName: charName,
      chatId: this.runtime.chatId || 'save_default',
      characterId: 0,
      lastMessageId: Math.max(0, this.chat.length - 1),
      lastUserMessageId: lastUserId,
      lastUserMessage: lastUserMes,
      lastCharMessageId: lastCharId,
      lastCharMessage: lastCharMes,
      model: this.runtime.apiConfig?.model || '',
      getchar: readCharField,
      getChara: readCharField,
      getchr: readCharField,
      getCharData: () => deepClone(this.cardMeta || {}),
      getCharaData: () => deepClone(this.cardMeta || {}),
      getpreset: readPresetPrompt,
      getPresetPrompt: readPresetPrompt,
      getprp: readPresetPrompt,
      getwi: readWorldInfo,
      getWorldInfo: readWorldInfo,
      getChatMessages: (r, o) => this.runtime.getChatMessages(r, o),
      matchChatMessages: (reOrStr) => {
        const re = reOrStr instanceof RegExp ? reOrStr : new RegExp(String(reOrStr || ''), 'i');
        return this.chat.some((m) => m && !m._isPlaceholder && !m.is_system && re.test(String(m.mes || '')));
      },
      SillyTavern: typeof window !== 'undefined' ? window.SillyTavern?.getContext?.() : undefined,
      _: typeof window !== 'undefined' ? window._ : undefined,
      $: typeof window !== 'undefined' ? window.$ : undefined,
      YAML: typeof window !== 'undefined' ? window.YAML : undefined,
      z: typeof window !== 'undefined' ? window.z : undefined,
      toastr: typeof window !== 'undefined' ? window.toastr : undefined,
      console,
      ...(extraEnv && typeof extraEnv === 'object' ? extraEnv : {}),
    };
    return ctxObj;
  }

  renderPromptTemplate(text, { dryRun = false, context = null, options = null } = {}) {
    const str = String(text || '');
    if (this.ejsFeatures?.enabled === false || !str.includes('<%') || !str.includes('%>')) return str;
    const ejsLib = typeof window !== 'undefined' ? window.ejs : globalThis.ejs;
    if (!ejsLib) return str;
    const ctx = (context && typeof context === 'object' && 'getvar' in context)
      ? context
      : this.buildEjsContext({ dryRun, extraEnv: context || {} });
    try {
      return ejsLib.render(str, ctx, options || undefined);
    } catch (err) {
      console.error('[EjsTemplate] render failed:', err);
      return str;
    }
  }

  async evalPromptTemplateAsync(text, context = null, options = {}) {
    const str = String(text || '');
    if (this.ejsFeatures?.enabled === false || !str.includes('<%') || !str.includes('%>')) return str;
    const ejsLib = typeof window !== 'undefined' ? window.ejs : globalThis.ejs;
    if (!ejsLib) return str;
    const ctx = (context && typeof context === 'object' && 'getvar' in context)
      ? context
      : this.buildEjsContext({ dryRun: Boolean(options?.dryRun), extraEnv: context || {} });
    try {
      const rendered = await ejsLib.render(str, ctx, { ...(options || {}), async: true });
      return typeof rendered === 'string' ? rendered : String(rendered ?? '');
    } catch (err) {
      console.error('[EjsTemplate] async evalTemplate failed:', err);
      return str;
    }
  }

  async assembleMessages(userInput = '', { mode = 'normal', dryRun = false } = {}) {
    const scanDepth = Math.max(1, Number(this.lorebookSettings?.scan_depth) || 2);
    // 预先评估拓展注入的 filter 回调，并将开启 scan=true 的注入内容并入世界书扫描文本
    const activeExtPrompts = [];
    const extScanParts = [];
    const extPromptIter = this.extensionPrompts instanceof Map
      ? this.extensionPrompts.values()
      : Object.values(this.extensionPrompts || {});
    for (const ep of extPromptIter) {
      if (!ep || !String(ep.value || '').trim()) continue;
      if (typeof ep.filter === 'function') {
        try {
          const ok = await ep.filter();
          if (!ok) continue;
        } catch (err) {
          console.warn('[PromptPipeline] extensionPrompt filter error:', err);
          continue;
        }
      }
      activeExtPrompts.push(ep);
      if (ep.scan) extScanParts.push(String(ep.value || ''));
    }

    // 严格剔除占位楼层与已被 /hide 隐藏（is_system === true）的历史楼层，与柏宝书等摘要插件对齐
    const visibleChat = this.chat.filter((m) => m && !m._isPlaceholder && !m.is_system);
    const allActiveChat = visibleChat.filter((m) => String(m.mes || '').trim());

    const recentText = visibleChat
      .slice(-scanDepth)
      .map((m) => String(m.mes || '')
        .replace(/<(think|thinking|thought)>[\s\S]*?<\/\1>/gi, '')
        .replace(/<(UpdateVariable|JSONPatch)>[\s\S]*?<\/\1>/gi, ''))
      .concat(extScanParts)
      .concat(userInput ? [userInput] : [])
      .join('\n');

    const localVars = {};
    const isStaticPromptText = (raw) => {
      const s = String(raw || '');
      return !s.includes('<%') && !s.includes('{{');
    };
    const evalText = (raw, { estimateOnly = false } = {}) => {
      const s = String(raw || '');
      if (!s || isStaticPromptText(s)) return s;
      const isDry = dryRun || estimateOnly;
      const ejsDone = s.includes('<%') ? this.renderPromptTemplate(s, { dryRun: isDry }) : s;
      if (!ejsDone.includes('{{')) return ejsDone;
      const varsArg = estimateOnly ? { ...localVars } : localVars;
      return this.substitudeMacros(ejsDone, varsArg, { dryRun: isDry });
    };

    const mvuMode = this.getMvuSettings().更新方式;
    const rawWbEntries = await this.worldbook.collectActiveEntries(recentText, {
      recursive: this.lorebookSettings?.recursive !== false,
      max_recursion_steps: this.lorebookSettings?.max_recursion_steps || 2,
      case_sensitive: Boolean(this.lorebookSettings?.case_sensitive),
      match_whole_words: Boolean(this.lorebookSettings?.match_whole_words),
    });
    // 额外模型解析模式下，主模型不注入 [mvu_update] 规则，由独立解析模型处理
    const wbEntries = mvuMode === '额外模型解析'
      ? rawWbEntries.filter((e) => !/\[mvu_update\]/i.test(e.name || ''))
      : rawWbEntries;
    // 预估聊天记录与固定提示词占用，动态计算世界书 Token 预算，确保总输入控制在 25w~26w token 内不雪崩
    const preChatForBudget = allActiveChat;
    const preLimit = this.getSendRecentFloors();
    const preSlice = preLimit > 0 && preChatForBudget.length > preLimit
      ? preChatForBudget.slice(-preLimit)
      : preChatForBudget;
    let preLastAiIdx = -1;
    for (let i = preSlice.length - 1; i >= 0; i--) {
      if (!preSlice[i].is_user) { preLastAiIdx = i; break; }
    }
    const estChatTok = preSlice.reduce((sum, m, idx) => {
      const needStrip = !m.is_user && (mvuMode === '额外模型解析' || idx < preLastAiIdx);
      const txt = needStrip ? stripMvuUpdateBlocks(m.mes || '') : (m.mes || '');
      return sum + estimateTokens(txt);
    }, 0);
    const configuredMaxCtx = Number(this.runtime?.apiConfig?.maxContext) || 250000;
    const hardTotalCap = Math.min(Math.max(configuredMaxCtx, 64000), 260000);
    const wbTokenBudget = Math.max(60000, Math.min(180000, hardTotalCap - estChatTok - 28000));
    const recursionTokenCap = Math.min(80000, Math.floor(wbTokenBudget * 0.5));

    // 按优先级准入：蓝灯常驻(0) > 聊天直接命中(1) > 绿灯递归(2)，同层按 order 升序
    const tierOf = (e) => (e.strategy?.type === 'constant' ? 0 : (e._matchedBy === 'recursion' ? 2 : 1));
    const prioritizedWb = wbEntries
      .map((e, idx) => ({ e, idx, tier: tierOf(e), order: Number(e.position?.order ?? 100) }))
      .sort((a, b) => (a.tier - b.tier) || (a.order - b.order) || (a.idx - b.idx));

    const keptEntries = [];
    let wbChars = 0;
    let wbTokens = 0;
    let recursionTokens = 0;
    let trimmedCount = 0;
    let trimmedTokens = 0;

    for (const item of prioritizedWb) {
      const e = item.e;
      const posType = e.position?.type;
      // outlet 条目不注入提示词，提前跳过以免消耗 wbTokenBudget / recursionTokenCap 挤占正常条目
      if (posType === 'outlet') continue;
      // 预算估算阶段不提前写入/固化 localVars，真正拼入 worldInfoBefore/After 时再按实时 localVars 求值
      const rendered = posType === 'at_depth' ? String(e.content || '') : evalText(e.content, { estimateOnly: true });
      if (!rendered.trim()) continue;
      const rTok = estimateTokens(rendered);
      if (item.tier === 2 && (wbTokens + rTok > wbTokenBudget || recursionTokens + rTok > recursionTokenCap)) {
        trimmedCount += 1;
        trimmedTokens += rTok;
        continue;
      }
      if (item.tier === 1 && wbTokens + rTok > wbTokenBudget) {
        trimmedCount += 1;
        trimmedTokens += rTok;
        continue;
      }
      const isStatic = posType !== 'at_depth' && isStaticPromptText(e.content);
      wbTokens += rTok;
      if (item.tier === 2) recursionTokens += rTok;
      keptEntries.push({ e, idx: item.idx, posType, rendered, rTok, isStatic });
    }
    if (trimmedCount > 0) {
      globalThis.__dlLogger?.audit?.(
        'PromptBudget',
        `世界书预算截断：跳过 ${trimmedCount} 条低优绿灯/递归条目（约 ${trimmedTokens} tok），世界书控制在 ${wbTokens}/${wbTokenBudget} tok（总上限 ${hardTotalCap}）`,
        'info'
      );
    }
    keptEntries.sort((a, b) => a.idx - b.idx);
    if (!dryRun && keptEntries.length > 0) {
      try {
        await bus.emit(TAVERN_EVENTS.WORLD_INFO_ACTIVATED, keptEntries.map((x) => x.e));
      } catch (err) {
        console.warn('[PromptPipeline] WORLD_INFO_ACTIVATED listener error:', err);
      }
    }

    const wbEntrySizes = [];
    const beforeWbEntries = [];
    const afterWbEntries = [];
    const atDepthWb = [];
    for (const item of keptEntries) {
      const { e, posType } = item;
      if (posType === 'outlet') {
        continue;
      } else if (posType === 'at_depth') {
        atDepthWb.push(e);
      } else if (
        posType === 'after_character_definition' ||
        posType === 'after_author_note' ||
        posType === 'after_example_messages'
      ) {
        afterWbEntries.push(item);
      } else {
        beforeWbEntries.push(item);
      }
    }
    const renderWbEntriesNow = (list) => {
      const parts = [];
      for (const { e, posType, rendered: preRendered, rTok: preTok, isStatic } of list) {
        const rendered = isStatic ? preRendered : evalText(e.content || '');
        if (!rendered.trim()) continue;
        const rTok = isStatic ? preTok : estimateTokens(rendered);
        wbChars += rendered.length;
        wbEntrySizes.push({
          uid: e.uid,
          name: e.name || `条目#${e.uid ?? '?'}`,
          mode: e.strategy?.type === 'constant' ? '蓝灯常驻' : (e._matchedBy === 'recursion' ? '绿灯递归' : '绿灯命中'),
          keys: (e.strategy?.keys || []).slice(0, 4),
          chars: rendered.length,
          tokens: rTok,
          pos: posType || 'before',
        });
        parts.push(rendered);
      }
      return parts.join('\n\n');
    };
    atDepthWb.sort((a, b) => Number(a.position?.order ?? 100) - Number(b.position?.order ?? 100));

    // 构建聊天记录数组（已剔除 is_system 隐藏楼层 + 按发送最近N层裁剪 + prompt方向正则 + 深度过滤）
    const limitFloors = this.getSendRecentFloors();
    const activeChat = limitFloors > 0 && allActiveChat.length > limitFloors
      ? allActiveChat.slice(-limitFloors)
      : allActiveChat;
    let lastAiIdx = -1;
    for (let i = activeChat.length - 1; i >= 0; i--) {
      if (!activeChat[i].is_user) { lastAiIdx = i; break; }
    }
    const chatMessages = [];
    let chatChars = 0;
    for (let idx = 0; idx < activeChat.length; idx++) {
      const m = activeChat[idx];
      const depth = activeChat.length - 1 - idx;
      const src = m.is_user ? 'user_input' : 'ai_output';
      const shouldStripOldMvu = !m.is_user && (mvuMode === '额外模型解析' || idx < lastAiIdx);
      const rawMes = shouldStripOldMvu ? stripMvuUpdateBlocks(m.mes || '') : (m.mes || '');
      const cleaned = this.formatAsTavernRegexedString(rawMes, src, 'prompt', depth).trim();
      if (!cleaned) continue;
      chatChars += cleaned.length;
      chatMessages.push({ role: m.is_user ? 'user' : 'assistant', content: cleaned });
    }
    if (userInput && String(userInput).trim()) {
      const cleanedUser = this.formatAsTavernRegexedString(String(userInput).trim(), 'user_input', 'prompt', 0).trim();
      if (cleanedUser) {
        chatChars += cleanedUser.length;
        chatMessages.push({ role: 'user', content: cleanedUser });
      }
    }

    const preset = this.presetEngine?.inUsePreset;
    const presetPrompts = Array.isArray(preset?.prompts) ? preset.prompts : [];
    const inChatPresetPrompts = presetPrompts
      .filter((p) => {
        if (!p || !p.enabled || p.position?.type !== 'in_chat' || isPresetPlaceholderPrompt(p)) return false;
        if (Array.isArray(p.extra?.injection_trigger) && p.extra.injection_trigger.length > 0) {
          return p.extra.injection_trigger.includes(mode);
        }
        return true;
      })
      .sort((a, b) => Number(a.position?.order ?? 100) - Number(b.position?.order ?? 100));

    // 延迟到 chatHistory 占位符处再求值并按 depth 插入，确保所有前置 relative 预设条目的 {{setvar::...}} 已先执行
    let presetChars = 0;
    let presetTokens = 0;
    let cardChars = 0;
    let cardTokens = 0;
    let extChars = 0;
    let extTokens = 0;
    const presetEntrySizes = [];
    const extEntrySizes = [];
    const roleMap = { 0: 'system', 1: 'user', 2: 'assistant' };
    const extBeforePrompts = [];
    const extInPromptTexts = [];
    let chatDepthFinalized = false;

    const finalizeChatMessages = () => {
      if (chatDepthFinalized) return;
      chatDepthFinalized = true;
      const depthInserts = [];
      for (const e of atDepthWb) {
        const content = evalText(e.content).trim();
        if (!content) continue;
        const dTok = estimateTokens(content);
        wbChars += content.length;
        wbTokens += dTok;
        wbEntrySizes.push({
          uid: e.uid,
          name: e.name || `条目#${e.uid ?? '?'}`,
          mode: e.strategy?.type === 'constant' ? '蓝灯常驻' : (e._matchedBy === 'recursion' ? '绿灯递归' : '绿灯命中'),
          keys: (e.strategy?.keys || []).slice(0, 4),
          chars: content.length,
          tokens: dTok,
          pos: `depth:${e.position?.depth ?? 4}`,
        });
        depthInserts.push({
          role: e.position?.role || 'system',
          content,
          depth: Math.max(0, Number(e.position?.depth ?? 4)),
          order: Number(e.position?.order ?? 100),
        });
      }
      for (const p of inChatPresetPrompts) {
        const content = evalText(p.content || '').trim();
        if (!content) continue;
        const pTok = estimateTokens(content);
        presetChars += content.length;
        presetTokens += pTok;
        presetEntrySizes.push({ name: p.name || p.id || 'in_chat', role: p.role || 'system', chars: content.length, tokens: pTok, pos: `in_chat@${p.position?.depth ?? 4}` });
        depthInserts.push({
          role: p.role || 'system',
          content,
          depth: Math.max(0, Number(p.position?.depth ?? 4)),
          order: Number(p.position?.order ?? 100),
        });
      }
      for (const p of this.injectedPrompts.values()) {
        const content = evalText(p.content || '').trim();
        if (!content) continue;
        extChars += content.length;
        depthInserts.push({
          role: p.role || 'system',
          content,
          depth: Math.max(0, Number(p.depth ?? 0)),
          order: 9999,
        });
      }
      for (const ep of activeExtPrompts) {
        const content = evalText(ep.value || '').trim();
        if (!content) continue;
        extChars += content.length;
        const rName = roleMap[ep.role] || 'system';
        if (ep.position === 1) {
          depthInserts.push({ role: rName, content, depth: Math.max(0, Number(ep.depth ?? 4)), order: 9998 });
        } else if (ep.position === 2) {
          extBeforePrompts.push({ role: rName, content });
        } else if (ep.position === 0) {
          extInPromptTexts.push(content);
        }
      }

      // 按 depth 从大到小插入，确保索引稳定
      depthInserts.sort((a, b) => b.depth - a.depth || a.order - b.order);
      for (const ins of depthInserts) {
        const insertAt = Math.max(0, chatMessages.length - ins.depth);
        chatMessages.splice(insertAt, 0, { role: ins.role, content: ins.content });
      }
    };

    const messages = [];
    let chatHistoryInserted = false;
    let wbBeforeInserted = false;
    let wbAfterInserted = false;

    const pushIf = (role, text) => {
      const clean = String(text || '').trim();
      if (clean) messages.push({ role, content: clean });
    };

    if (presetPrompts.length > 0) {
      for (const p of presetPrompts) {
        if (!p || !p.enabled) continue;
        if (p.position?.type === 'in_chat') continue;
        if (Array.isArray(p.extra?.injection_trigger) && p.extra.injection_trigger.length > 0) {
          if (!p.extra.injection_trigger.includes(mode)) continue;
        }

        if (p.id === 'worldInfoBefore') {
          if (!wbBeforeInserted) {
            wbBeforeInserted = true;
            pushIf('system', renderWbEntriesNow(beforeWbEntries));
          }
          continue;
        }
        if (p.id === 'worldInfoAfter') {
          if (!wbAfterInserted) {
            wbAfterInserted = true;
            pushIf('system', renderWbEntriesNow(afterWbEntries));
          }
          continue;
        }
        if (p.id === 'charDescription') {
          const activePersona = this.runtime.getActivePersona?.() || null;
          if (activePersona && activePersona.position === 'before_char' && String(activePersona.description || '').trim()) {
            const pt = evalText(activePersona.description);
            cardChars += pt.trim().length;
            pushIf('system', pt);
          }
          const t = evalText(this.cardMeta.description || '');
          cardChars += t.trim().length;
          pushIf('system', t);
          if (activePersona && activePersona.position === 'after_char' && String(activePersona.description || '').trim()) {
            const pt = evalText(activePersona.description);
            cardChars += pt.trim().length;
            pushIf('system', pt);
          }
          continue;
        }
        if (p.id === 'charPersonality') {
          const t = evalText(this.cardMeta.personality || '');
          cardChars += t.trim().length;
          pushIf('system', t);
          continue;
        }
        if (p.id === 'scenario') {
          const t = evalText(this.cardMeta.scenario || '');
          cardChars += t.trim().length;
          pushIf('system', t);
          continue;
        }
        if (p.id === 'dialogueExamples') {
          const t = evalText(this.cardMeta.mes_example || '');
          cardChars += t.trim().length;
          pushIf('system', t);
          continue;
        }
        if (p.id === 'personaDescription') {
          const activePersona = this.runtime.getActivePersona?.() || null;
          if (activePersona && (activePersona.position || 'in_prompt') === 'in_prompt' && String(activePersona.description || '').trim()) {
            const pt = evalText(activePersona.description);
            cardChars += pt.trim().length;
            pushIf(p.role || 'system', pt);
          }
          continue;
        }
        if (p.id === 'chatHistory') {
          if (!chatHistoryInserted) {
            finalizeChatMessages();
            chatHistoryInserted = true;
            for (const cm of chatMessages) messages.push(cm);
          }
          continue;
        }
        // 普通/系统提示词：始终先求值（确保 {{setvar::...}} 在后续条目生效）
        const evaluated = evalText(p.content || '');
        const evTrim = evaluated.trim();
        const evLen = evTrim.length;
        const evTok = estimateTokens(evTrim);
        presetChars += evLen;
        presetTokens += evTok;
        if (evLen > 0) presetEntrySizes.push({ name: p.name || p.id || 'prompt', role: p.role || 'system', chars: evLen, tokens: evTok, pos: 'relative' });
        pushIf(p.role || 'system', evaluated);
      }
    }

    if (extBeforePrompts.length > 0) {
      messages.unshift(...extBeforePrompts);
    }
    if (extInPromptTexts.length > 0) {
      const inPromptInsertIdx = chatHistoryInserted
        ? Math.max(0, messages.length - chatMessages.length)
        : messages.length;
      messages.splice(inPromptInsertIdx, 0, { role: 'system', content: extInPromptTexts.join('\n\n') });
    }

    // 兜底：若预设未包含对应占位符，确保世界书和聊天记录不会丢失
    finalizeChatMessages();
    if (!wbBeforeInserted) {
      const beforeChar = renderWbEntriesNow(beforeWbEntries);
      if (beforeChar) messages.unshift({ role: 'system', content: beforeChar });
    }
    if (!wbAfterInserted) {
      const afterChar = renderWbEntriesNow(afterWbEntries);
      if (afterChar) {
        const insertIdx = chatHistoryInserted ? Math.max(0, messages.length - chatMessages.length) : messages.length;
        messages.splice(insertIdx, 0, { role: 'system', content: afterChar });
      }
    }
    if (!chatHistoryInserted) {
      for (const cm of chatMessages) messages.push(cm);
    }

    // 用户设定（Persona）按深度注入（position === 'at_depth'）
    const activePersonaDepth = this.runtime.getActivePersona?.() || null;
    if (activePersonaDepth && activePersonaDepth.position === 'at_depth' && String(activePersonaDepth.description || '').trim()) {
      const pt = evalText(activePersonaDepth.description).trim();
      if (pt) {
        const d = Math.max(0, Number(activePersonaDepth.depth ?? 2));
        const idx = Math.max(0, messages.length - d);
        cardChars += pt.length;
        messages.splice(idx, 0, { role: activePersonaDepth.role || 'system', content: pt });
      }
    }

    // 标准 ST 角色卡 depth_prompt 深度注入（支持自定义深度与角色）
    const cardDp = this.cardMeta?.depth_prompt;
    if (cardDp && String(cardDp.prompt || '').trim()) {
      const dpText = evalText(cardDp.prompt).trim();
      if (dpText) {
        const dpDepth = Math.max(0, Number(cardDp.depth ?? 4));
        const dpRole = ['system', 'user', 'assistant'].includes(cardDp.role) ? cardDp.role : 'system';
        const insertAt = Math.max(0, messages.length - dpDepth);
        messages.splice(insertAt, 0, { role: dpRole, content: dpText });
        cardChars += dpText.length;
      }
    }
    if (this.cardMeta?.post_history_instructions && String(this.cardMeta.post_history_instructions).trim()) {
      const phi = evalText(this.cardMeta.post_history_instructions).trim();
      if (phi) {
        messages.push({ role: 'system', content: phi });
        cardChars += phi.length;
      }
    }

    if (mode === 'continue') {
      const nudge = evalText(preset?.settings?.continue_nudge_prompt || '[Continue your last message without repeating its original content.]').trim();
      if (nudge) messages.push({ role: 'system', content: nudge });
    } else if (preset?.settings?.assistant_prefill) {
      const prefill = evalText(preset.settings.assistant_prefill).trim();
      if (prefill) messages.push({ role: 'assistant', content: prefill });
    }

    // 触发 SillyTavern CHAT_COMPLETION_PROMPT_READY，让 yuzuki-Memory / 柏宝书 / 双马尾等拓展完成提示词注入或快照投影
    const promptReadyEvent = { chat: messages, dryRun: Boolean(dryRun) };
    try {
      await bus.emit(TAVERN_EVENTS.CHAT_COMPLETION_PROMPT_READY, promptReadyEvent);
      if (Array.isArray(promptReadyEvent.chat)) {
        messages.splice(0, messages.length, ...promptReadyEvent.chat);
      }
      // 后置兜底：若第三方拓展在 CHAT_COMPLETION_PROMPT_READY 阶段新注入了含 <% %> 的 EJS 模板，自动执行二次求值
      for (const msg of messages) {
        if (msg && typeof msg.content === 'string' && msg.content.includes('<%') && msg.content.includes('%>')) {
          msg.content = evalText(msg.content);
        }
      }
    } catch (err) {
      console.warn('[PromptPipeline] CHAT_COMPLETION_PROMPT_READY listener error:', err);
    }

    // 合并相邻同角色消息，兼容对轮次严格校验的 Claude / Gemini 中转渠道
    const merged = [];
    for (const msg of messages) {
      if (!msg.content) continue;
      const prev = merged[merged.length - 1];
      if (prev && prev.role === msg.role) {
        prev.content += '\n\n' + msg.content;
      } else {
        merged.push({ role: msg.role, content: msg.content });
      }
    }
    wbEntrySizes.sort((a, b) => b.chars - a.chars);
    const totalChars = merged.reduce((sum, m) => sum + (m.content?.length || 0), 0);
    const totalTokens = merged.reduce((sum, m) => sum + estimateTokens(m.content || ''), 0);
    const chatTokens = activeChat.reduce((sum, m) => sum + estimateTokens(m.mes || ''), 0);
    cardTokens = Math.round(cardChars * 0.72);
    presetEntrySizes.sort((a, b) => b.chars - a.chars);
    for (const ep of activeExtPrompts) {
      const c = String(ep?.value || '').trim();
      if (c) { const t = estimateTokens(c); extTokens += t; extEntrySizes.push({ source: 'extensionPrompt', key: ep.key || 'ext', chars: c.length, tokens: t }); }
    }
    for (const [k, ip] of this.injectedPrompts.entries()) {
      const c = String(ip?.content || '').trim();
      if (c) { const t = estimateTokens(c); extTokens += t; extEntrySizes.push({ source: 'injectedPrompt', key: k, chars: c.length, tokens: t }); }
    }
    extEntrySizes.sort((a, b) => b.chars - a.chars);
    const wbBinding = this.worldbook?.getCharWorldbookNames?.() || { primary: this.worldbook?.bookName || '', additional: [] };
    this.lastAssemblyStats = {
      totalChars,
      totalTokens,
      cardName: this.cardMeta?.name || '',
      presetName: this.presetEngine?.inUseName || this.presetEngine?.inUsePresetName || '',
      scanDepth,
      scanTextChars: recentText.length,
      wbBindings: {
        primary: wbBinding.primary,
        additional: wbBinding.additional || [],
        global: this.worldbook?.getGlobalWorldbookNames?.() || [],
        chat: this.worldbook?.getChatWorldbookName?.() || '',
      },
      wbCount: wbEntrySizes.length,
      wbConstCount: wbEntrySizes.filter((x) => x.mode === '蓝灯常驻').length,
      wbSelCount: wbEntrySizes.filter((x) => x.mode !== '蓝灯常驻').length,
      wbChars,
      wbTokens,
      wbTopEntries: wbEntrySizes.slice(0, 8),
      wbAllEntries: wbEntrySizes,
      presetChars,
      presetTokens,
      presetEntries: presetEntrySizes,
      cardChars,
      cardTokens,
      chatSentFloors: activeChat.length,
      chatTotalFloors: allActiveChat.length,
      chatLimitFloors: limitFloors,
      chatChars,
      chatTokens,
      chatFloors: activeChat.map((m, idx) => ({
        floor: allActiveChat.length - activeChat.length + idx,
        role: m.is_user ? 'user' : 'assistant',
        chars: String(m.mes || '').length,
        tokens: estimateTokens(m.mes || ''),
      })),
      extChars,
      extTokens,
      extEntries: extEntrySizes,
    };
    if (!dryRun) {
      const prevTok = this._prevSentTokens || 0;
      const deltaTok = prevTok > 0 ? totalTokens - prevTok : 0;
      this._prevSentTokens = totalTokens;
      const isSpike = totalTokens >= 120000 || (prevTok > 0 && deltaTok >= 30000) || this.lastAssemblyStats.wbSelCount >= 40;
      const topWb = wbEntrySizes.slice(0, 3).map((x) => `${x.name}(~${x.tokens})`).join(", ");
      const deltaStr = prevTok > 0 ? ` delta=${deltaTok >= 0 ? "+" : ""}${deltaTok}` : "";
      const alertStr = isSpike ? ` ⚠️异常偏高/突增 topWb=[${topWb}]` : (topWb ? ` topWb=[${topWb}]` : "");
      globalThis.__dlLogger?.audit?.(
        "Token",
        `card=${this.cardMeta?.name || "?"} total=~${totalTokens}tok${deltaStr} (wb=~${wbTokens}tok: 蓝${this.lastAssemblyStats.wbConstCount}/绿${this.lastAssemblyStats.wbSelCount}, preset=~${presetTokens}tok, chat=${activeChat.length}/${allActiveChat.length}层 ~${chatTokens}tok, ext=~${extTokens}tok)${alertStr}`,
        isSpike ? "warn" : "info"
      );
    }
    return merged;
  }


  async generateRaw(config = {}) {
    const genId = config.generation_id || `raw_${Date.now()}_${++_rawGenSeq}`;
    const isExtraAnalysis = Boolean(this.runtime?.globalVariables?.extra_analysis);
    const messages = [];
    const activeFloors = (this.chat || []).filter((m) => m && !m._isPlaceholder && !m.is_system && String(m.mes || '').trim());
    const recentText = activeFloors
      .slice(-4)
      .map((m) => stripStoryNoiseForExtraParser(m.mes || '', { stripUpdateBlock: true }))
      .join('\n');

    let cachedWb = null;
    const getWb = async () => {
      if (!cachedWb) {
        const rawList = await this.worldbook.collectActiveEntries(recentText, {
          recursive: this.lorebookSettings?.recursive !== false,
          max_recursion_steps: this.lorebookSettings?.max_recursion_steps || 2,
          case_sensitive: Boolean(this.lorebookSettings?.case_sensitive),
          match_whole_words: Boolean(this.lorebookSettings?.match_whole_words),
        });
        cachedWb = isExtraAnalysis
          ? rawList.filter((e) => {
              const title = String(e.name || e.comment || '');
              if (/\[mvu_plot\]/i.test(title)) return false;
              if (/^格式$/.test(title.trim()) && /<正文输出格式>/.test(e.content || '')) return false;
              return true;
            })
          : rawList;
      }
      return cachedWb;
    };

    const evalWbEntry = (e) => this.substitudeMacros(this.renderPromptTemplate(String(e?.content || ''))).trim();

    const pushChatSlice = (maxHistoryOverride) => {
      const hasLimit = maxHistoryOverride !== undefined && maxHistoryOverride !== null && Number.isFinite(Number(maxHistoryOverride));
      const limit = hasLimit ? Math.max(0, Math.floor(Number(maxHistoryOverride))) : activeFloors.length;
      if (limit === 0) return;
      const slice = activeFloors.slice(-limit);
      for (let i = 0; i < slice.length; i++) {
        const m = slice[i];
        const isLastInSlice = i === slice.length - 1;
        // 额外模型解析时：剥离所有楼层的思维链与状态占位符；非最后一层同时剥离历史 <UpdateVariable>（保留最后一层以兼容增量校正）
        const content = isExtraAnalysis
          ? stripStoryNoiseForExtraParser(m.mes || '', { stripUpdateBlock: !isLastInSlice })
          : String(m.mes || '').trim();
        if (!content) continue;
        messages.push({ role: m.is_user ? 'user' : 'assistant', content });
      }
    };

    if (Array.isArray(config.ordered_prompts)) {
      for (const p of config.ordered_prompts) {
        if (typeof p === 'string') {
          if (p === 'user_input' && config.user_input) {
            const uTxt = this.substitudeMacros(this.renderPromptTemplate(String(config.user_input))).trim();
            if (uTxt) messages.push({ role: 'user', content: uTxt });
          } else if (p === 'persona_description') {
            const pDesc = String(config.overrides?.persona_description ?? this.runtime?.getPersonaDescription?.() ?? '').trim();
            if (pDesc) {
              const rendered = this.substitudeMacros(this.renderPromptTemplate(pDesc)).trim();
              if (rendered) messages.push({ role: 'system', content: rendered });
            }
          } else if (p === 'char_description') {
            let cDesc = String(config.overrides?.char_description ?? this.cardMeta?.description ?? '').trim();
            // 清理 mvu-bundle 非阻塞世界书过滤标记行（避免泄露进系统提示词）
            cDesc = cDesc.replace(/__MVU_WI_REQUEST_[0-9a-f-]+__/gi, '').trim();
            if (cDesc) {
              const rendered = this.substitudeMacros(this.renderPromptTemplate(cDesc)).trim();
              if (rendered) messages.push({ role: 'system', content: rendered });
            }
          } else if (p === 'world_info_before') {
            const txt = (await getWb())
              .filter((e) => e.position?.type === 'before_character_definition')
              .map(evalWbEntry)
              .filter(Boolean)
              .join('\n\n');
            if (txt) messages.push({ role: 'system', content: txt });
          } else if (p === 'world_info_after') {
            const txt = (await getWb())
              .filter((e) => e.position?.type !== 'before_character_definition')
              .sort((a, b) => (Number(a.position?.order ?? 100) - Number(b.position?.order ?? 100)))
              .map(evalWbEntry)
              .filter(Boolean)
              .join('\n\n');
            if (txt) messages.push({ role: 'system', content: txt });
          } else if (p === 'chat_history') {
            pushChatSlice(config.max_chat_history);
          }
        } else if (p && typeof p === 'object') {
          if (p.role === 'chat_history') {
            pushChatSlice(p.max_chat_history ?? config.max_chat_history);
          } else if (p.content) {
            const rendered = this.substitudeMacros(this.renderPromptTemplate(String(p.content))).trim();
            if (rendered) messages.push({ role: p.role || 'system', content: rendered });
          }
        }
      }
    } else if (config.user_input) {
      messages.push({ role: 'user', content: String(config.user_input) });
    }

    if (Array.isArray(config.injects)) {
      for (const inj of config.injects) {
        if (!inj || !inj.content) continue;
        const txt = this.substitudeMacros(this.renderPromptTemplate(String(inj.content))).trim();
        if (!txt) continue;
        const depth = Math.max(0, Number(inj.depth ?? 0));
        const at = Math.max(0, messages.length - depth);
        messages.splice(at, 0, { role: inj.role || 'system', content: txt });
      }
    }

    const merged = [];
    for (const m of messages) {
      if (!m.content) continue;
      const prev = merged[merged.length - 1];
      if (prev && prev.role === m.role) prev.content += '\n\n' + m.content;
      else merged.push({ role: m.role, content: m.content });
    }

    const isSilent = Boolean(config?.should_silence);
    if (!isSilent) {
      await bus.emit(IFRAME_EVENTS.GENERATION_STARTED, genId);
    }
    let reply = '';
    try {
      reply = await this._callOpenAI(merged, {
        stream: Boolean(config.should_stream),
        generationId: genId,
        usePresetParams: false,
        customApi: config.custom_api || null,
        jsonSchema: config.json_schema || null,
        responseFormat: config.response_format || null,
        tools: config.tools || null,
        toolChoice: config.tool_choice ?? null,
        onToken: (full, delta) => {
          if (isSilent) return;
          bus.emit(IFRAME_EVENTS.STREAM_TOKEN_RECEIVED_FULLY, full, genId);
          bus.emit(IFRAME_EVENTS.STREAM_TOKEN_RECEIVED_INCREMENTALLY, delta, genId);
        },
      });
      // 当 mvu-bundle 发起额外模型解析且采用聊天文本应答格式时，预先自动修复常见 JSONPatch 语法/路径错误，防止 Do()/ln() 拒收或丢弃补丁
      if (
        isExtraAnalysis
        && typeof reply === 'string'
        && !config.json_schema
        && !(Array.isArray(config.tools) && config.tools.length > 0)
      ) {
        const baseVars = this.runtime?.mvuPipeline?.findBaseVariables?.(this.chat.length - 1);
        const repaired = repairUpdateVariableBlock(reply, baseVars?.stat_data || null);
        if (repaired.hasBlock) {
          reply = repaired.normalizedBlock || repaired.text;
        }
      }
      return reply;
    } finally {
      if (!isSilent) {
        await bus.emit(IFRAME_EVENTS.GENERATION_ENDED, typeof reply === 'string' ? reply : JSON.stringify(reply || ''), genId);
      }
    }
  }

}
