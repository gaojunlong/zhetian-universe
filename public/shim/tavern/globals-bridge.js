/**
 * SillyTavern / JS-Slash-Runner 4.12.2 全局对象桥接（window.TavernHelper / window.SillyTavern / 第三方插件兼容）
 */
import { bus, TAVERN_EVENTS } from '../event-bus.js?v=1.0.0';
import { kvStore } from '../../core/storage-idb.js?v=1.0.0';
import { SlashCommandParser } from '../../scripts/slash-commands/SlashCommandParser.js?v=1.0.0';
import {
  isPresetNormalPrompt,
  isPresetPlaceholderPrompt,
  isPresetSystemPrompt,
} from '../preset-engine.js?v=1.0.0';
import {
  deepClone,
  deepMerge,
  normalizeTavernRegex,
  formatMarkdownToHtml,
  replaceFrontendHtmlBlocksWithPlaceholders,
} from './formatters.js?v=1.0.0';

function installDouluoHostDomCompat(win) {
  if (!win || typeof win !== 'object' || win.__dlHostDomCompatInstalled) return;
  const ElemProto = win.Element?.prototype;
  if (!ElemProto || typeof ElemProto.attachShadow !== 'function') return;
  win.__dlHostDomCompatInstalled = true;

  const isWorkshopAttrName = (name) => {
    const low = String(name || '').toLowerCase();
    return low === 'data-dl-workshop' || low === 'data-cygf-workshop';
  };
  const isWorkshopHostEl = (el) => Boolean(el?.hasAttribute?.('data-dl-workshop') || el?.hasAttribute?.('data-cygf-workshop'));

  // 1. 阻止 [data-dl-workshop] / [data-cygf-workshop] 进入浏览器 Top Layer (showPopover)，交由宿主样式表控制 z-index < .dl-modal (2147483000)
  const origSetAttr = ElemProto.setAttribute;
  if (typeof origSetAttr === 'function') {
    ElemProto.setAttribute = function patchedSetAttribute(name, value) {
      const res = origSetAttr.call(this, name, value);
      if (isWorkshopAttrName(name)) {
        try {
          Object.defineProperty(this, 'showPopover', { value: undefined, configurable: true, writable: true });
          Object.defineProperty(this, 'hidePopover', { value: undefined, configurable: true, writable: true });
        } catch (_) {}
      }
      return res;
    };
  }

  const WORKSHOP_SHADOW_PATCH_CSS = `
    .ov { top: 0; right: 0; bottom: 0; left: 0; height: 100vh; height: 100dvh; }
    @media (max-width: 640px) {
      iframe {
        top: env(safe-area-inset-top, 0px) !important;
        bottom: env(safe-area-inset-bottom, 0px) !important;
        height: calc(100% - env(safe-area-inset-top, 0px) - env(safe-area-inset-bottom, 0px)) !important;
      }
    }
    .ov:has(.layer) iframe { visibility: hidden !important; pointer-events: none !important; }
    .ov .layer { top: 0; right: 0; bottom: 0; left: 0; animation-play-state: running !important; }
    .ov .layer *, .ov .layer *::before, .ov .layer *::after, .ov .dlg, .ov .dlg * { animation-play-state: running !important; }
    .dlg { max-height: calc(100vh - 24px); max-height: calc(100dvh - 24px); }
    .body { flex: 1 1 auto; min-height: 0; overflow-y: auto; overflow-x: hidden; -webkit-overflow-scrolling: touch; overscroll-behavior: contain; align-content: start; }
  `;

  const PHONE_MODEL_DROP_CSS = `
    .dl-host-ph-models { margin-top: 4px; border: 1px solid rgba(127, 182, 232, 0.42); border-radius: 6px; background: rgba(12, 18, 28, 0.96); overflow: hidden; }
    .dl-host-ph-models[hidden] { display: none !important; }
    .dl-host-ph-head { display: flex; gap: 6px; padding: 6px; border-bottom: 1px solid rgba(255, 255, 255, 0.08); }
    .dl-host-ph-filter { flex: 1 1 auto; min-width: 0; padding: 4px 8px; border-radius: 4px; border: 1px solid rgba(255, 255, 255, 0.16); background: rgba(255, 255, 255, 0.06); color: #e8ecf4; font-size: 12px; }
    .dl-host-ph-close { flex: 0 0 auto; padding: 4px 8px; border-radius: 4px; border: 1px solid rgba(255, 255, 255, 0.16); background: rgba(255, 255, 255, 0.08); color: #cbd5e1; font-size: 12px; cursor: pointer; }
    .dl-host-ph-list { max-height: 180px; overflow-y: auto; -webkit-overflow-scrolling: touch; overscroll-behavior: contain; display: flex; flex-direction: column; }
    .dl-host-ph-opt { text-align: left; padding: 7px 10px; border: 0; border-bottom: 1px solid rgba(255, 255, 255, 0.05); background: transparent; color: #e2e8f0; font-size: 12px; word-break: break-all; cursor: pointer; }
    .dl-host-ph-opt:hover, .dl-host-ph-opt:active { background: rgba(127, 182, 232, 0.18); }
  `;

  const enhancePhoneShadow = (sr, doc) => {
    const injectStyleOnce = () => {
      if (!sr.querySelector('style[data-dl-ph-compat]')) {
        const st = doc.createElement('style');
        st.setAttribute('data-dl-ph-compat', '1');
        st.textContent = PHONE_MODEL_DROP_CSS;
        sr.appendChild(st);
      }
    };
    const syncDatalistDropdown = (dl) => {
      if (!dl || !dl.parentNode) return;
      injectStyleOnce();
      const opts = Array.from(dl.querySelectorAll('option')).map((o) => o.value).filter(Boolean);
      let box = dl.parentNode.querySelector('.dl-host-ph-models');
      if (!opts.length) {
        if (box) box.hidden = true;
        return;
      }
      if (!box) {
        box = doc.createElement('div');
        box.className = 'dl-host-ph-models';
        dl.insertAdjacentElement('afterend', box);
      }
      box.innerHTML = '';
      const head = doc.createElement('div');
      head.className = 'dl-host-ph-head';
      const flt = doc.createElement('input');
      flt.type = 'text';
      flt.className = 'dl-host-ph-filter';
      flt.placeholder = `筛选模型 (${opts.length})...`;
      const clsBtn = doc.createElement('button');
      clsBtn.type = 'button';
      clsBtn.className = 'dl-host-ph-close';
      clsBtn.textContent = '收起';
      clsBtn.onclick = (ev) => { ev.preventDefault(); ev.stopPropagation(); box.hidden = true; };
      head.append(flt, clsBtn);
      const listEl = doc.createElement('div');
      listEl.className = 'dl-host-ph-list';
      for (const m of opts) {
        const b = doc.createElement('button');
        b.type = 'button';
        b.className = 'dl-host-ph-opt';
        b.dataset.model = m;
        b.textContent = m;
        b.onclick = (ev) => {
          ev.preventDefault();
          ev.stopPropagation();
          const inp = dl.parentNode.querySelector('input[data-k="model"]');
          if (inp) {
            inp.value = m;
            inp.dispatchEvent(new win.Event('change', { bubbles: true }));
          }
          box.hidden = true;
        };
        listEl.appendChild(b);
      }
      flt.oninput = () => {
        const kw = flt.value.trim().toLowerCase();
        listEl.querySelectorAll('.dl-host-ph-opt').forEach((btn) => {
          btn.style.display = !kw || (btn.dataset.model || '').toLowerCase().includes(kw) ? 'block' : 'none';
        });
      };
      box.append(head, listEl);
      box.hidden = false;
    };

    if (typeof win.MutationObserver === 'function') {
      const mo = new win.MutationObserver((muts) => {
        for (const m of muts) {
          if (m.target?.id === 'dlph-models') {
            syncDatalistDropdown(m.target);
            return;
          }
          for (const n of m.addedNodes || []) {
            if (n?.nodeType === 1) {
              const dl = n.id === 'dlph-models' ? n : n.querySelector?.('#dlph-models');
              if (dl && dl.children.length > 0) syncDatalistDropdown(dl);
            }
          }
        }
      });
      mo.observe(sr, { childList: true, subtree: true });
    }
  };

  const target = win;
  const shadowRootMap = target.__dlShadowRootMap instanceof WeakMap ? target.__dlShadowRootMap : new WeakMap();
  target.__dlShadowRootMap = shadowRootMap;
  if (!Array.isArray(target.__dlShadowAttachedHooks)) {
    target.__dlShadowAttachedHooks = [];
  }
  target.__dlRegisterShadowHook = (fn) => {
    if (typeof fn !== 'function') return () => {};
    if (!target.__dlShadowAttachedHooks.includes(fn)) {
      target.__dlShadowAttachedHooks.push(fn);
    }
    return () => {
      const idx = target.__dlShadowAttachedHooks.indexOf(fn);
      if (idx >= 0) target.__dlShadowAttachedHooks.splice(idx, 1);
    };
  };
  target.__dlGetShadowRoot = (el) => {
    if (!el || typeof el !== 'object') return null;
    return el.shadowRoot || shadowRootMap.get(el) || null;
  };

  const origAttachShadow = ElemProto.attachShadow;
  ElemProto.attachShadow = function patchedAttachShadow(init) {
    const sr = origAttachShadow.call(this, init);
    try { shadowRootMap.set(this, sr); } catch (_) {}
    const doc = this.ownerDocument || win.document;
    let wsCompatAttached = false;
    const attachWorkshopCompat = () => {
      if (wsCompatAttached || !doc || !isWorkshopHostEl(this)) return;
      wsCompatAttached = true;
      const ensureWsCompatStyle = () => {
        if (!sr.querySelector('style[data-dl-ws-compat]')) {
          const st = doc.createElement('style');
          st.setAttribute('data-dl-ws-compat', '1');
          st.textContent = WORKSHOP_SHADOW_PATCH_CSS;
          sr.appendChild(st);
        }
      };
      Promise.resolve().then(ensureWsCompatStyle);
      if (typeof win.MutationObserver === 'function') {
        const mo = new win.MutationObserver(ensureWsCompatStyle);
        mo.observe(sr, { childList: true });
      }
    };
    if (isWorkshopHostEl(this) && doc) {
      attachWorkshopCompat();
    } else if (this.id === 'dlph-host' && doc) {
      Promise.resolve().then(() => enhancePhoneShadow(sr, doc));
    } else if (doc) {
      if (typeof queueMicrotask === 'function') queueMicrotask(attachWorkshopCompat);
      else Promise.resolve().then(attachWorkshopCompat);
    }

    const notifyHooks = (phase) => {
      const hooks = Array.isArray(win.__dlShadowAttachedHooks) ? win.__dlShadowAttachedHooks.slice() : [];
      for (const hook of hooks) {
        try {
          hook(this, sr, doc, phase);
        } catch (_) {}
      }
    };
    notifyHooks('sync');
    if (typeof queueMicrotask === 'function') {
      queueMicrotask(() => notifyHooks('microtask'));
    } else {
      Promise.resolve().then(() => notifyHooks('microtask'));
    }
    return sr;
  };
}

export function installTavernGlobals(self, target = window, keys = {}) {
  installDouluoHostDomCompat(target);
  const _API_PROFILES_KEY = 'dl_app_api_profiles_v1';
  let _lastProfilesRaw = null;

  const _readRawApiProfilesState = () => {
    let profiles = [];
    let activeId = '';
    let rawStr = '';
    try {
      rawStr = typeof localStorage !== 'undefined' ? (localStorage.getItem(_API_PROFILES_KEY) || '') : '';
      if (rawStr) {
        const parsed = JSON.parse(rawStr);
        if (Array.isArray(parsed?.profiles)) profiles = parsed.profiles;
        activeId = parsed?.activeId || (profiles[0]?.id || '');
      }
    } catch (_) {}
    if (!profiles.length && (self.apiConfig?.baseUrl || self.apiConfig?.model)) {
      profiles = [{
        id: 'prof_default',
        name: '默认配置',
        baseUrl: self.apiConfig.baseUrl || '',
        apiKey: self.apiConfig.apiKey || '',
        model: self.apiConfig.model || '',
      }];
      activeId = 'prof_default';
    }
    return { activeId, profiles, rawStr };
  };

  self.getApiProfileById = (profileId) => {
    const id = String(profileId || '').trim();
    if (!id) return null;
    const { profiles } = _readRawApiProfilesState();
    return profiles.find((p) => String(p?.id || '') === id) || null;
  };

  self.syncConnectionManagerProfiles = (force = false) => {
    const { activeId, profiles, rawStr } = _readRawApiProfilesState();
    const sig = `${rawStr}|${self.apiConfig?.baseUrl || ''}|${self.apiConfig?.model || ''}`;
    if (!force && _lastProfilesRaw === sig && self.extensionSettings?.connectionManager) {
      return self.extensionSettings.connectionManager;
    }
    _lastProfilesRaw = sig;
    const cmProfiles = profiles.map((p) => ({
      id: String(p.id),
      name: String(p.name || p.model || '未命名配置'),
      mode: 'cc',
      api: 'custom',
      'api-url': String(p.baseUrl || ''),
      'secret-id': String(p.id),
      model: String(p.model || ''),
      preset: '',
      proxy: '',
      exclude: [],
    }));
    if (!self.extensionSettings || typeof self.extensionSettings !== 'object') {
      self.extensionSettings = {};
    }
    self.extensionSettings.connectionManager = {
      ...(self.extensionSettings.connectionManager || {}),
      selectedProfile: activeId || '',
      profiles: cmProfiles,
    };
    if (typeof document !== 'undefined') {
      const sel = document.getElementById('connection_profiles');
      if (sel && sel.tagName === 'SELECT') {
        sel.innerHTML = '';
        const emptyOpt = document.createElement('option');
        emptyOpt.value = '';
        emptyOpt.textContent = '（当前 API）';
        sel.appendChild(emptyOpt);
        for (const p of cmProfiles) {
          const opt = document.createElement('option');
          opt.value = p.id;
          opt.textContent = p.name;
          if (p.id === activeId) opt.selected = true;
          sel.appendChild(opt);
        }
        sel.value = activeId || '';
      }
      const modelInp = document.getElementById('custom_model_id');
      if (modelInp && modelInp.value !== (self.apiConfig?.model || '')) {
        modelInp.value = self.apiConfig?.model || '';
      }
    }
    return self.extensionSettings.connectionManager;
  };
  self.syncConnectionManagerProfiles(true);

  const {
    EXT_SETTINGS_KEY = 'dl_app_extension_settings_v1',
    REGEX_STORE_KEY = 'dl_app_tavern_regexes_v2',
    SCRIPTS_STORE_KEY = 'dl_app_script_trees_v2',
    GLOBAL_REGEX_STORE_KEY = 'dl_app_global_tavern_regexes_v1',
    GLOBAL_SCRIPTS_STORE_KEY = 'dl_app_global_script_trees_v1',
  } = keys;
    target.saveSettings = async () => { self.saveExtensionSettings(); };
    target.saveSettingsDebounced = () => self.saveExtensionSettingsDebounced();
    if (typeof window !== 'undefined' && (typeof window.token !== 'string' || !window.token.trim())) {
      window.token = 'dl-local-csrf';
    }
    if (target && typeof target === 'object' && (typeof target.token !== 'string' || !target.token.trim())) {
      target.token = 'dl-local-csrf';
    }
        self._installLocalApiFetchInterceptor(target);

    const getButtonEventFn = typeof target.getButtonEvent === 'function'
      ? target.getButtonEvent
      : (name) => `dl_script_btn:${String(name || '').trim()}`;

    const api = {
      // 版本与角色基础信息（对齐 JS-Slash-Runner 4.12.2）
      getTavernVersion: () => '1.19.1',
      getTavernHelperVersion: () => '4.12.2',
      getButtonEvent: getButtonEventFn,
      getCurrentCharacterId: () => self.charAvatarId,
      getCurrentCharacterName: () => self.charName,
      getCharacterNames: () => [self.charName],
      getCharacterIds: () => [self.charAvatarId],
      getCharacter: async (_name = 'current') => {
        const cm = self.cardMeta || {};
        const firstMes = String(cm.first_mes || '');
        const alts = Array.isArray(cm.alternate_greetings) ? cm.alternate_greetings.map((x) => String(x ?? '')) : [];
        return {
          name: self.charName || cm.name || '',
          description: String(cm.description || ''),
          personality: String(cm.personality || ''),
          scenario: String(cm.scenario || ''),
          first_messages: [firstMes, ...alts],
          message_example: String(cm.mes_example || ''),
          creator_notes: String(cm.creator_notes || ''),
          system_prompt: String(cm.system_prompt || ''),
          post_history_instructions: String(cm.post_history_instructions || ''),
          tags: Array.isArray(cm.tags) ? [...cm.tags] : [],
          creator: String(cm.creator || ''),
          version: String(cm.character_version || ''),
          worldbook: self.worldbook?.getCharWorldbookNames?.()?.primary || null,
          extensions: deepClone(cm.extensions || {}),
        };
      },
      replaceCharacter: async (_name = 'current', patch = {}) => {
        if (!self.cardMeta || typeof self.cardMeta !== 'object') self.cardMeta = {};
        if (patch && typeof patch === 'object') {
          if (typeof patch.name === 'string' && patch.name.trim()) {
            self.cardMeta.name = patch.name.trim();
            self.charName = self.cardMeta.name;
          }
          if (typeof patch.description === 'string') self.cardMeta.description = patch.description;
          if (typeof patch.personality === 'string') self.cardMeta.personality = patch.personality;
          if (typeof patch.scenario === 'string') self.cardMeta.scenario = patch.scenario;
          if (typeof patch.message_example === 'string') self.cardMeta.mes_example = patch.message_example;
          if (typeof patch.creator_notes === 'string') self.cardMeta.creator_notes = patch.creator_notes;
          if (typeof patch.system_prompt === 'string') self.cardMeta.system_prompt = patch.system_prompt;
          if (typeof patch.post_history_instructions === 'string') self.cardMeta.post_history_instructions = patch.post_history_instructions;
          if (Array.isArray(patch.tags)) self.cardMeta.tags = patch.tags.map(String);
          if (typeof patch.creator === 'string') self.cardMeta.creator = patch.creator;
          if (typeof patch.version === 'string') self.cardMeta.character_version = patch.version;
          if (Array.isArray(patch.first_messages)) {
            const list = patch.first_messages.map((x) => String(x ?? ''));
            self.cardMeta.first_mes = list[0] ?? '';
            self.cardMeta.alternate_greetings = list.slice(1);
            if (Array.isArray(self.chat) && self.chat.length > 0 && !self.chat[0]?.is_user) {
              self.chat[0].swipes = list.length ? [...list] : [''];
              const sid = Math.min(Number(self.chat[0].swipe_id || 0), Math.max(0, self.chat[0].swipes.length - 1));
              self.chat[0].swipe_id = sid;
              self.chat[0].mes = self.chat[0].swipes[sid] ?? '';
              if (typeof self.saveChat === 'function') self.saveChat();
            }
          }
          const cardStore = target?.__dlKvStore || (typeof window !== 'undefined' ? window.__dlKvStore : null) || kvStore;
          if (self.cardId && self.cardId !== 'douluo_default' && cardStore) {
            const payloadKey = `dl_app_card_payload:${self.cardId}`;
            const cur = cardStore.getSync(payloadKey, null);
            if (cur && typeof cur === 'object') {
              const nextPayload = { ...cur, cardMeta: deepClone(self.cardMeta) };
              cardStore.set(payloadKey, nextPayload);
            }
          }
        }
        return api.getCharacter(_name);
      },
      getCharData: (_name = 'current') => {
        const ctx = (target?.SillyTavern || (typeof window !== 'undefined' ? window.SillyTavern : null))?.getContext?.();
        const idx = typeof ctx?.characterId === 'number' ? ctx.characterId : 0;
        if (Array.isArray(ctx?.characters) && ctx.characters[idx]) return deepClone(ctx.characters[idx]);
        return {
          name: self.charName || '斗罗宇宙',
          avatar: self.charAvatarId || `${self.charName || '斗罗宇宙'}.png`,
          data: deepClone(self.cardMeta || {}),
        };
      },
      updateCharacterWith: async (name = 'current', updater) => {
        const cur = await api.getCharacter(name);
        const next = typeof updater === 'function' ? await updater(cur) : cur;
        return api.replaceCharacter(name, next);
      },

      // 变量系统
      getVariables: (opt) => self.getVariables(opt),
      getAllVariables: () => deepClone({
        ...self.getVariablesReadonly({ type: 'global' }),
        ...(self.promptPipeline?.initialVariables || {}),
        ...self.getVariablesReadonly({ type: 'chat' }),
        ...self.getVariablesReadonly({ type: 'message', message_id: 'latest' }),
      }),
      replaceVariables: (v, opt) => self.replaceVariables(v, opt),
      insertVariables: (v, opt) => self.insertVariables(v, opt),
      insertOrAssignVariables: (v, opt) => self.insertOrAssignVariables(v, opt),
      updateVariablesWith: (fn, opt) => self.updateVariablesWith(fn, opt),
      deleteVariable: (path, opt) => {
        const cur = self.getVariables(opt);
        const existed = window._?.has ? window._.has(cur, path) : (path in cur);
        if (window._ && typeof window._.unset === 'function') window._.unset(cur, path);
        else delete cur[path];
        self.replaceVariables(cur, opt);
        return { variables: cur, delete_occurred: Boolean(existed) };
      },

      // 聊天消息与提示词注入
      getChatMessages: (r, opt) => self.getChatMessages(r, opt),
      deleteChatMessages: (ids, opt) => self.deleteChatMessages(ids, opt),
      rotateChatMessages: (b, m, e, opt) => self.rotateChatMessages(b, m, e, opt),
      getLastMessageId: () => self.chat.length - 1,
      getMessageId: (el) => {
        const mesEl = el?.closest?.('.mes[mesid]');
        if (mesEl) {
          const parsed = Number(mesEl.getAttribute('mesid'));
          if (Number.isInteger(parsed)) return parsed;
        }
        return self.chat.length - 1;
      },
      refreshOneMessage: async (id) => {
        const idx = id === 'latest' || id == null ? self.chat.length - 1 : Number(id);
        if (typeof target.__dlRenderSingleMessage === 'function') {
          await target.__dlRenderSingleMessage(idx);
        } else {
          await self.onRenderChat?.();
        }
      },
      retrieveDisplayedMessage: (id) => {
        const idx = id === 'latest' || id == null ? self.chat.length - 1 : Number(id);
        if (typeof document !== 'undefined') {
          return document.querySelector(`.mes[mesid="${idx}"] .mes_text`) || null;
        }
        return null;
      },
      injectPrompts: (p) => self.injectPrompts(p),
      uninjectPrompts: (ids) => self.uninjectPrompts(ids),

      // 大模型生成
      generate: (cfg) => self.generate({ ...(cfg || {}), _fromScript: true }),
      generateRaw: (cfg) => self.generateRaw(cfg),
      stopGenerationById: (id) => self.stopGenerationById(id),

      // 世界书 4.12.2 全量接口
      getWorldbookNames: () => self.worldbook.getWorldbookNames(),
      getGlobalWorldbookNames: () => self.worldbook.getGlobalWorldbookNames(),
      rebindGlobalWorldbooks: async (names) => self.worldbook.rebindGlobalWorldbooks(names),
      getCharWorldbookNames: () => self.worldbook.getCharWorldbookNames(),
      getCurrentCharPrimaryWorldbook: () => self.worldbook.getCharWorldbookNames()?.primary || null,
      rebindCharWorldbooks: async (_target, books) => {
        self.worldbook.rebindCharWorldbooks(books);
        bus.emit(TAVERN_EVENTS.WORLDINFO_UPDATED, books?.primary || '');
      },
      getChatWorldbookName: () => self.worldbook.getChatWorldbookName(),
      rebindChatWorldbook: async (_c, name) => self.worldbook.rebindChatWorldbook(name),
      getOrCreateChatWorldbook: async (_c, name) => {
        const cur = self.worldbook.getChatWorldbookName();
        if (cur) return cur;
        const next = name || `chat_${self.chatId}`;
        self.worldbook.createWorldbook(next);
        self.worldbook.rebindChatWorldbook(next);
        return next;
      },
      getWorldbook: async (name) => self.worldbook.getWorldbookListHydrated(name),
      createWorldbook: async (name, entries) => { const r = self.worldbook.createWorldbook(name, entries); bus.emit(TAVERN_EVENTS.WORLDINFO_UPDATED, name); return r; },
      createOrReplaceWorldbook: async (name, entries) => self.worldbook.createOrReplaceWorldbook(name, entries),
      deleteWorldbook: async (name) => { const r = self.worldbook.deleteWorldbook(name); bus.emit(TAVERN_EVENTS.WORLDINFO_UPDATED, name); return r; },
      replaceWorldbook: async (name, entries) => {
        await self.worldbook.replaceWorldbook(name, entries);
      },
      updateWorldbookWith: async (name, updater) => { const r = await self.worldbook.updateWorldbookWith(name, updater); bus.emit(TAVERN_EVENTS.WORLDINFO_UPDATED, name); return r; },
      createWorldbookEntries: async (name, entries) => { const r = await self.worldbook.createWorldbookEntries(name, entries); bus.emit(TAVERN_EVENTS.WORLDINFO_UPDATED, name); return r; },
      deleteWorldbookEntries: async (name, pred) => { const r = await self.worldbook.deleteWorldbookEntries(name, pred); bus.emit(TAVERN_EVENTS.WORLDINFO_UPDATED, name); return r; },

      // 正则与脚本树 4.12.2 接口（同时支持 scope 与 type: 'all' | 'global' | 'character' | 'preset' 及 enable_state 过滤）
      isCharacterTavernRegexesEnabled: () => true,
      formatAsTavernRegexedString: (t, s, d, opt) => self.formatAsTavernRegexedString(t, s, d, opt?.depth ?? 0),
      getTavernRegexes: (option = {}) => {
        const scope = String(option?.scope || option?.type || 'all').toLowerCase();
        const enableState = String(option?.enable_state || 'all').toLowerCase();
        const getPresetNormalized = () => (self.presetEngine?.getActiveRegexScripts?.() || []).map((r, i) => ({
          ...normalizeTavernRegex(r, 10000 + i),
          scope: 'preset',
        }));
        let list;
        if (scope === 'preset') {
          list = getPresetNormalized();
        } else if (scope === 'global') {
          list = self.globalTavernRegexes || [];
        } else if (scope === 'character') {
          list = self.tavernRegexes || [];
        } else {
          list = [
            ...(self.globalTavernRegexes || []),
            ...getPresetNormalized(),
            ...(self.tavernRegexes || []),
          ];
        }
        if (enableState === 'enabled') list = list.filter((r) => r?.enabled !== false);
        else if (enableState === 'disabled') list = list.filter((r) => r?.enabled === false);
        return deepClone(list);
      },
      replaceTavernRegexes: async (regexes, option = {}) => {
        if (!Array.isArray(regexes)) return;
        const scope = String(option?.scope || option?.type || 'all').toLowerCase();
        if (scope === 'global') {
          self.globalTavernRegexes = regexes.map((r, i) => ({
            ...normalizeTavernRegex(r, 20000 + i),
            scope: 'global',
          }));
          self._regexCache?.clear?.();
          self._saveJSON(GLOBAL_REGEX_STORE_KEY, self.globalTavernRegexes);
          self.onRenderChat?.();
          return;
        }
        if (scope === 'character') {
          self.tavernRegexes = regexes.map((r, i) => ({
            ...normalizeTavernRegex(r, i),
            scope: 'character',
          }));
          self._regexCache?.clear?.();
          self._saveJSON(self._ns + REGEX_STORE_KEY, self.tavernRegexes);
          self.onRenderChat?.();
          return;
        }
        if (scope === 'preset') {
          if (self.presetEngine?.inUsePreset) {
            const preset = deepClone(self.presetEngine.inUsePreset);
            preset.extensions = preset.extensions || {};
            preset.extensions.regex_scripts = deepClone(regexes);
            await self.presetEngine.replacePreset('in_use', preset);
            self.invalidateRegexCache?.();
            self.onRenderChat?.();
          }
          return;
        }
        // scope === 'all'：按单条 scope 拆分回写跨卡全局表与当前角色卡表
        const nextGlobal = [];
        const nextChar = [];
        regexes.forEach((r, i) => {
          if (r?.scope === 'preset') return;
          if (r?.scope === 'global') {
            nextGlobal.push({ ...normalizeTavernRegex(r, 20000 + nextGlobal.length), scope: 'global' });
          } else {
            nextChar.push({ ...normalizeTavernRegex(r, i), scope: 'character' });
          }
        });
        self.globalTavernRegexes = nextGlobal;
        self.tavernRegexes = nextChar;
        self._regexCache?.clear?.();
        self._saveJSON(GLOBAL_REGEX_STORE_KEY, self.globalTavernRegexes);
        self._saveJSON(self._ns + REGEX_STORE_KEY, self.tavernRegexes);
        self.onRenderChat?.();
      },
      updateTavernRegexesWith: async (updater, option = {}) => {
        if (typeof updater === 'function') {
          const scope = String(option?.scope || option?.type || 'all').toLowerCase();
          const queryOpt = (scope === 'global' || scope === 'character' || scope === 'preset') ? { scope } : {};
          const current = api.getTavernRegexes(queryOpt);
          const next = await updater(current);
          if (Array.isArray(next)) {
            await api.replaceTavernRegexes(next, option);
          }
        }
        return api.getTavernRegexes(option);
      },
      getScriptTrees: (option = {}) => {
        const scope = String(option?.scope || option?.type || 'character').toLowerCase();
        if (scope === 'global') return deepClone(self.globalScriptTrees || []);
        if (scope === 'preset') return deepClone(self.presetEngine?.getActiveHelperScripts?.() || []);
        if (scope === 'all') {
          return [...deepClone(self.globalScriptTrees || []), ...deepClone(self.scriptTrees || [])];
        }
        return deepClone(self.scriptTrees || []);
      },
      replaceScriptTrees: (trees, option = {}) => {
        if (!Array.isArray(trees)) return;
        const scope = String(option?.scope || option?.type || 'character').toLowerCase();
        if (scope === 'global') {
          self.globalScriptTrees = deepClone(trees);
          self._saveJSON(GLOBAL_SCRIPTS_STORE_KEY, self.globalScriptTrees);
          bus.emit('dl_scripts_updated');
          return;
        }
        self.scriptTrees = deepClone(trees);
        self._saveJSON(self._ns + SCRIPTS_STORE_KEY, self.scriptTrees);
        self.syncDisabledCardScriptsFromTrees?.(self.scriptTrees);
        bus.emit('dl_scripts_updated');
      },
      updateScriptTreesWith: async (updater, option = {}) => {
        const scope = String(option?.scope || option?.type || 'character').toLowerCase();
        if (typeof updater === 'function') {
          if (scope === 'global') {
            const next = await updater(deepClone(self.globalScriptTrees || []));
            if (Array.isArray(next)) {
              self.globalScriptTrees = deepClone(next);
              self._saveJSON(GLOBAL_SCRIPTS_STORE_KEY, self.globalScriptTrees);
              await self.loadGlobalScripts();
              bus.emit('dl_script_buttons_updated');
              bus.emit('dl_scripts_updated');
            }
            return deepClone(self.globalScriptTrees || []);
          }
          const next = await updater(deepClone(self.scriptTrees || []));
          if (Array.isArray(next)) {
            self.scriptTrees = deepClone(next);
            self._saveJSON(self._ns + SCRIPTS_STORE_KEY, self.scriptTrees);
            self.syncDisabledCardScriptsFromTrees?.(self.scriptTrees);
            await self.loadWorkshopScripts();
            bus.emit('dl_script_buttons_updated');
            bus.emit('dl_scripts_updated');
          }
        }
        return api.getScriptTrees(option);
      },


      // MVU 与脚本运行环境必备全局接口

      // 补齐 MVU 与 22 个脚本剩余的全部 8 个酒馆助手全局接口
      getLorebookSettings: () => ({
        ...deepClone(self.lorebookSettings),
        selected_global_lorebooks: self.worldbook.getGlobalWorldbookNames(),
      }),
      setLorebookSettings: (partial = {}) => {
        self.lorebookSettings = deepMerge(self.lorebookSettings, partial);
        if (Array.isArray(partial?.selected_global_lorebooks)) {
          self.worldbook.rebindGlobalWorldbooks(partial.selected_global_lorebooks);
        }
      },
      getCharLorebooks: () => self.worldbook.getCharWorldbookNames(),
      getCurrentCharPrimaryLorebook: () => self.worldbook.getCharWorldbookNames().primary,
      getCurrentMessageId: () => self.chat.length - 1,
      formatAsDisplayedMessage: (text, opt = {}) => {
        const total = self.chat.length;
        const mid = opt?.message_id != null ? Number(opt.message_id) : total - 1;
        const depth = Math.max(0, total - 1 - mid);
        return formatMarkdownToHtml(self.formatAsTavernRegexedString(text, 'ai_output', 'display', depth));
      },
      getModelList: async (opts, maybeKey) => {
        const url = typeof opts === 'string' ? opts : (opts?.apiurl || opts?.url || opts?.baseUrl || self.apiConfig.baseUrl || '');
        const key = typeof opts === 'string' ? maybeKey : (opts?.key ?? opts?.apiKey ?? self.apiConfig.apiKey ?? '');
        if (!url) return self.apiConfig.model ? [self.apiConfig.model] : [];
        return self.fetchModelList(url, key);
      },
      getPresetNames: () => self.presetEngine.getPresetNames(),
      getLoadedPresetName: () => self.presetEngine.getLoadedPresetName(),
      loadPreset: (name) => {
        const ok = self.presetEngine.loadPreset(name);
        if (ok) {
          bus.emit('dl_preset_updated', name);
          bus.emit(TAVERN_EVENTS.OAI_PRESET_CHANGED_AFTER, name);
          bus.emit(TAVERN_EVENTS.PRESET_CHANGED, { apiId: 'openai', name });
        }
        return ok;
      },
      getPreset: (name = 'in_use') => self.presetEngine.getPreset(name),
      createPreset: async (name, preset) => {
        const ok = await self.presetEngine.createPreset(name, preset);
        if (ok) bus.emit('dl_preset_updated', name);
        return ok;
      },
      createOrReplacePreset: async (name, preset) => {
        const created = await self.presetEngine.createOrReplacePreset(name, preset);
        bus.emit('dl_preset_updated', name);
        return created;
      },
      deletePreset: async (name) => {
        const ok = await self.presetEngine.deletePreset(name);
        if (ok) bus.emit('dl_preset_updated', name);
        return ok;
      },
      renamePreset: async (oldName, newName) => {
        const ok = await self.presetEngine.renamePreset(oldName, newName);
        if (ok) bus.emit('dl_preset_updated', newName);
        return ok;
      },
      replacePreset: async (name, preset) => {
        await self.presetEngine.replacePreset(name, preset);
        bus.emit('dl_preset_updated', name);
      },
      updatePresetWith: async (name, updater) => {
        const res = await self.presetEngine.updatePresetWith(name, updater);
        bus.emit('dl_preset_updated', name);
        return res;
      },
      setPreset: async (name, partial) => {
        const res = await self.presetEngine.setPreset(name, partial);
        bus.emit('dl_preset_updated', name);
        return res;
      },
      isPresetNormalPrompt,
      isPresetSystemPrompt,
      isPresetPlaceholderPrompt,
      errorCatched: (fn) => (...args) => {
        if (typeof fn !== 'function') return undefined;
        try {
          const res = fn(...args);
          if (res && typeof res.catch === 'function') {
            return res.catch((err) => {
              console.error('[TavernHelper] errorCatched async:', err);
            });
          }
          return res;
        } catch (err) {
          console.error('[TavernHelper] errorCatched:', err);
          return undefined;
        }
      },
      getPersonaAvatarPath: () => '',

      getLorebooks: () => self.worldbook.getWorldbookNames(),
      createLorebook: async (name, entries) => api.createWorldbook(name, entries),
      deleteLorebook: async (name) => api.deleteWorldbook(name),
      setCurrentCharLorebooks: async (books) => api.rebindCharWorldbooks('current', books),
      getChatLorebook: () => self.worldbook.getChatWorldbookName(),
      setChatLorebook: async (name) => api.rebindChatWorldbook('current', name),
      getOrCreateChatLorebook: async (name) => api.getOrCreateChatWorldbook('current', name),
      getLorebookEntries: async (name) => ((await self.worldbook.getWorldbookListHydrated(name)) || []).map((e) => ({
          ...e,
          comment: String(e.comment ?? e.name ?? ''),
          disable: !e.enabled,
          constant: e.strategy?.type === 'constant',
          key: Array.isArray(e.strategy?.keys) ? [...e.strategy.keys] : [],
          keysecondary: Array.isArray(e.strategy?.keys_secondary?.keys) ? [...e.strategy.keys_secondary.keys] : [],
        })),
      replaceLorebookEntries: async (name, entries) => api.replaceWorldbook(name, (entries || []).map((e) => {
        if (!e || typeof e !== 'object') return e;
        const next = { ...e };
        if ('disable' in next && (!('enabled' in next) || Boolean(next.disable) === Boolean(next.enabled))) next.enabled = !next.disable;
        if ('comment' in next && (!('name' in next) || !next.name)) next.name = String(next.comment ?? '');
        if ('constant' in next && next.strategy && typeof next.strategy === 'object') {
          next.strategy = { ...next.strategy, type: next.constant ? 'constant' : 'selective' };
        }
        if (Array.isArray(next.key) && next.strategy && typeof next.strategy === 'object') {
          next.strategy = { ...next.strategy, keys: [...next.key] };
        }
        if (Array.isArray(next.keysecondary) && next.strategy?.keys_secondary) {
          next.strategy = { ...next.strategy, keys_secondary: { ...next.strategy.keys_secondary, keys: [...next.keysecondary] } };
        }
        return next;
      })),
      updateLorebookEntriesWith: async (name, updater) => api.updateWorldbookWith(name, async (entries) => {
        const snap = (entries || []).map((e) => ({
          ...e,
          comment: String(e.comment ?? e.name ?? ''),
          disable: !e.enabled,
          constant: e.strategy?.type === 'constant',
          key: Array.isArray(e.strategy?.keys) ? [...e.strategy.keys] : [],
          keysecondary: Array.isArray(e.strategy?.keys_secondary?.keys) ? [...e.strategy.keys_secondary.keys] : [],
          _origEnabled: Boolean(e.enabled),
          _origName: String(e.name ?? ''),
          _origConst: e.strategy?.type === 'constant',
          _origKeysJson: JSON.stringify(e.strategy?.keys || []),
          _origSecKeysJson: JSON.stringify(e.strategy?.keys_secondary?.keys || []),
        }));
        const res = typeof updater === 'function' ? await updater(snap) : snap;
        return (Array.isArray(res) ? res : snap).map((item) => {
          if (!item || typeof item !== 'object') return item;
          const next = { ...item };
          if ('_origEnabled' in next) {
            if (Boolean(next.enabled) !== next._origEnabled) next.disable = !next.enabled;
            else if (Boolean(next.disable) !== !next._origEnabled) next.enabled = !next.disable;
          } else if ('disable' in next && !('enabled' in next)) {
            next.enabled = !next.disable;
          }
          if ('_origName' in next) {
            if (String(next.name ?? '') !== next._origName) next.comment = String(next.name ?? '');
            else if (String(next.comment ?? '') !== next._origName) next.name = String(next.comment ?? '');
          } else if ('comment' in next && !('name' in next)) {
            next.name = String(next.comment ?? '');
          }
          if (next.strategy && typeof next.strategy === 'object') {
            let st = { ...next.strategy };
            if ('_origConst' in next && Boolean(next.constant) !== next._origConst && st.type === (next._origConst ? 'constant' : 'selective')) {
              st.type = next.constant ? 'constant' : 'selective';
            }
            if (Array.isArray(next.key) && JSON.stringify(next.key) !== next._origKeysJson && JSON.stringify(st.keys || []) === next._origKeysJson) {
              st.keys = [...next.key];
            }
            if (Array.isArray(next.keysecondary) && st.keys_secondary && JSON.stringify(next.keysecondary) !== next._origSecKeysJson && JSON.stringify(st.keys_secondary.keys || []) === next._origSecKeysJson) {
              st.keys_secondary = { ...st.keys_secondary, keys: [...next.keysecondary] };
            }
            next.strategy = st;
          }
          delete next._origEnabled;
          delete next._origName;
          delete next._origConst;
          delete next._origKeysJson;
          delete next._origSecKeysJson;
          delete next.disable;
          delete next.constant;
          delete next.key;
          delete next.keysecondary;
          return next;
        });
      }),
      setLorebookEntries: async (name, patches = []) => api.updateWorldbookWith(name, (entries) => {
        const patchMap = new Map((patches || []).filter((p) => p && p.uid != null).map((p) => [Number(p.uid), p]));
        return (entries || []).map((e) => {
          if (!patchMap.has(Number(e.uid))) return e;
          const p = patchMap.get(Number(e.uid));
          const merged = { ...e, ...p };
          if ('disable' in p && !('enabled' in p)) merged.enabled = !p.disable;
          if ('comment' in p && !('name' in p)) merged.name = String(p.comment ?? '');
          if ('constant' in p && merged.strategy) merged.strategy = { ...merged.strategy, type: p.constant ? 'constant' : 'selective' };
          if (Array.isArray(p.key) && merged.strategy) merged.strategy = { ...merged.strategy, keys: [...p.key] };
          if (Array.isArray(p.keysecondary) && merged.strategy?.keys_secondary) {
            merged.strategy = { ...merged.strategy, keys_secondary: { ...merged.strategy.keys_secondary, keys: [...p.keysecondary] } };
          }
          delete merged.disable;
          delete merged.constant;
          delete merged.key;
          delete merged.keysecondary;
          return merged;
        });
      }),
      getPersonaNames: () => (self.personaManager?.list?.() || []).map((p) => p.name),
      getCurrentPersonaName: () => self.getUserName?.() || '你',
      getPersona: () => deepClone(self.getActivePersona?.() || {}),
      registerMacroLike: (key, fn) => {
        if (!target.__dlMacroRegistry) target.__dlMacroRegistry = new Map();
        if (key) target.__dlMacroRegistry.set(String(key), fn);
      },
      unregisterMacroLike: (key) => {
        target.__dlMacroRegistry?.delete(String(key));
      },
      createChatMessages: async (msgs, opt) => self.createChatMessages(msgs, opt),
      renderFrontend: (node) => {
        try {
          if (!node || typeof document === 'undefined') return;
          const nodes = (node instanceof Element)
            ? (node.classList.contains('TH-render') ? [node] : Array.from(node.querySelectorAll('.TH-render')))
            : (Array.isArray(node) ? node : Array.from(node || []));
          for (const el of nodes) {
            if (!(el instanceof Element) || el.dataset.thRendered === '1') continue;
            if (el.querySelector('iframe.dl-frontend-iframe')) {
              el.dataset.thRendered = '1';
              continue;
            }
            const rawHtml = el.getAttribute('data-th-html') || el.textContent || '';
            if (/<!DOCTYPE|<html\b|<script\b|<style\b/i.test(rawHtml) && typeof target.__dlRenderFrontendNode === 'function') {
              target.__dlRenderFrontendNode(el, rawHtml);
            }
            el.dataset.thRendered = '1';
          }
        } catch (err) {
          console.warn('[TavernHelper] renderFrontend error:', err);
        }
      },
      setChatMessages: async (msgs, opt) => self.setChatMessages(msgs, opt),
      setChatMessage: async (patch, id, opt) => self.setChatMessage(patch, id, opt),
      substitudeMacros: (t) => self.substitudeMacros(t),
      registerVariableSchema: (schema, opts = {}) => {
        if (!self._variableSchemas) self._variableSchemas = new Map();
        const key = String(opts?.name || opts?.type || self.currentScript?.name || 'default');
        self._variableSchemas.set(key, schema);
        if (target.TavernHelper) target.TavernHelper._variableSchemas = self._variableSchemas;
      },
      getVariableSchema: (key) => self._variableSchemas?.get(String(key || 'default')) ?? null,
      initializeGlobal: (name, value) => {
        target[name] = value;
        bus.emit(`global_${name}_initialized`, value);
      },
      waitGlobalInitialized: async (name) => {
        if (target[name] !== undefined) return target[name];
        return new Promise((resolve) => {
          bus.once(`global_${name}_initialized`, (v) => resolve(v ?? target[name]));
        });
      },
      getScriptId: () => {
        const mvuSc = (self.cardMeta?.scripts || []).find((s) => String(s?.name || '').trim().toLowerCase() === 'mvu');
        return mvuSc?.id || 'script_mvu_0';
      },
      getScriptName: () => self._resolveActiveScriptContext?.()?.name || self.currentScript?.name || 'mvu',
      getScriptButtons: (opt) => {
        const owner = opt?.script_name || self._resolveActiveScriptContext?.()?.name || self.currentScript?.name || 'mvu';
        return deepClone(self.scriptButtonsMap.get(owner) || []);
      },
      replaceScriptButtons: (btns, opt) => {
        const owner = opt?.script_name || self._resolveActiveScriptContext?.()?.name || self.currentScript?.name || 'mvu';
        self.scriptButtonsMap.set(owner, deepClone(Array.isArray(btns) ? btns : []));
        bus.emit('dl_script_buttons_updated');
      },
      updateScriptButtonsWith: async (fn, opt) => {
        const owner = opt?.script_name || self._resolveActiveScriptContext?.()?.name || self.currentScript?.name || 'mvu';
        const cur = deepClone(self.scriptButtonsMap.get(owner) || []);
        const next = typeof fn === 'function' ? await fn(cur) : cur;
        self.scriptButtonsMap.set(owner, deepClone(Array.isArray(next) ? next : cur));
        bus.emit('dl_script_buttons_updated');
        return next;
      },
      appendInexistentScriptButtons: (btns = [], opt) => {
        const owner = opt?.script_name || self._resolveActiveScriptContext?.()?.name || self.currentScript?.name || 'mvu';
        const cur = deepClone(self.scriptButtonsMap.get(owner) || []);
        const names = new Set(cur.map((b) => b.name));
        for (const b of btns) {
          if (b && b.name && !names.has(b.name)) cur.push(b);
        }
        self.scriptButtonsMap.set(owner, cur);
        bus.emit('dl_script_buttons_updated');
      },

      triggerSlash: async (cmd) => {
        const s = String(cmd || '').trim();
        const sendAsMatch = s.match(/^\/sendas(?:\s+([\s\S]*))?$/i);
        if (sendAsMatch) {
          let rest = String(sendAsMatch[1] || '').trim();
          const namedArgs = {};
          const namedRe = /^([a-zA-Z0-9_-]+)=(?:"((?:[^"\\]|\\.)*)"|'((?:[^'\\]|\\.)*)'|([^\s]+))\s*/;
          let nm;
          while ((nm = namedRe.exec(rest)) !== null) {
            const k = nm[1];
            const v = nm[2] ?? nm[3] ?? nm[4] ?? '';
            namedArgs[k] = v.replace(/\\(["'\\])/g, '$1');
            rest = rest.slice(nm[0].length);
          }
          const senderName = String(namedArgs.name || self.charName || 'System').trim();
          const compact = /^(true|1|on)$/i.test(String(namedArgs.compact || ''));
          const expandedText = self.substitudeMacros(rest.replace(/\{\{newline\}\}/gi, '\n')).trim();
          const mesText = self.formatAsTavernRegexedString(expandedText, 'slash_command', 'display', 0);
          const entry = {
            name: senderName,
            is_user: false,
            is_system: false,
            send_date: new Date().toISOString(),
            mes: mesText,
            swipes: [mesText],
            swipe_id: 0,
            variables: [{}],
            extra: {
              api: 'manual',
              gen_id: Date.now(),
              isSmallSys: compact,
            },
          };
          if (namedArgs.avatar) entry.force_avatar = namedArgs.avatar;
          self.chat.push(entry);
          const idx = self.chat.length - 1;
          self.saveChat();
          if (typeof self.onRenderChat === 'function') {
            await self.onRenderChat({ scrollBottom: true });
          }
          await bus.emit(TAVERN_EVENTS.MESSAGE_RECEIVED, idx);
          return mesText;
        }
        const sendMatch = s.match(/^\/send\s+([\s\S]+)$/i);
        if (sendMatch) {
          const text = sendMatch[1].trim();
          const ta = document.getElementById('send_textarea');
          if (ta) {
            ta.value = text;
            ta.dispatchEvent(new Event('input', { bubbles: true }));
          }
          if (typeof target.__dlTriggerMainSend === 'function') {
            await target.__dlTriggerMainSend(text);
          }
          return text;
        }
        const inputMatch = s.match(/^\/setinput\s+([\s\S]+)$/i);
        if (inputMatch) {
          const ta = document.getElementById('send_textarea');
          if (ta) {
            ta.value = inputMatch[1].trim();
            ta.dispatchEvent(new Event('input', { bubbles: true }));
          }
          return inputMatch[1].trim();
        }
        const cmdMatch = s.match(/^\/([a-zA-Z0-9_\-:]+)(?:\s+([\s\S]*))?$/);
        if (cmdMatch) {
          const cmdName = cmdMatch[1];
          let rest = (cmdMatch[2] || '').trim();
          const cmdObj = SlashCommandParser?.commands?.[cmdName];
          if (cmdObj && typeof cmdObj.callback === 'function') {
            const namedArgs = {};
            const unnamedParts = [];
            const tokenRe = /([a-zA-Z0-9_-]+)=(?:"((?:[^"\\]|\\.)*)"|'((?:[^'\\]|\\.)*)'|([^\s]+))|"((?:[^"\\]|\\.)*)"|'((?:[^'\\]|\\.)*)'|([^\s]+)/g;
            let tm;
            while ((tm = tokenRe.exec(rest)) !== null) {
              if (tm[1]) {
                namedArgs[tm[1]] = (tm[2] ?? tm[3] ?? tm[4] ?? '').replace(/\\(["'\\])/g, '$1');
              } else {
                unnamedParts.push(tm[5] ?? tm[6] ?? tm[7] ?? '');
              }
            }
            const res = await cmdObj.callback(namedArgs, unnamedParts.join(' '));
            return res == null ? '' : String(res);
          }
        }
        return '';
      },
      builtin: {
        saveSettings: async () => { self.saveExtensionSettings(); },
      },
    };

    target.EjsTemplate = {
      evalTemplate: async (code, context = null, options = {}) =>
        self.promptPipeline.evalPromptTemplateAsync(code, context, options),
      prepareContext: async (context = {}, end = -1) =>
        self.promptPipeline.buildEjsContext({ msgId: end, dryRun: false, extraEnv: context }),
      allVariables: (msgId = 'latest') =>
        self.promptPipeline.buildEjsContext({ msgId, dryRun: true }).variables,
      saveVariables: async () => { self.saveChat(); },
      get defines() {
        return self.promptPipeline.sharedDefines;
      },
      get initialVariables() {
        return self.promptPipeline.initialVariables;
      },
      getFeatures: () => ({ ...(self.promptPipeline.ejsFeatures || { enabled: true, ejs: true }) }),
      setFeatures: (patch = {}) => {
        if (patch && typeof patch === 'object') {
          Object.assign(self.promptPipeline.ejsFeatures, patch);
        }
      },
      resetFeatures: () => {
        self.promptPipeline.ejsFeatures = {
          enabled: true,
          ejs: true,
          generate_enabled: true,
          render_enabled: true,
          wi_enabled: true,
          sandbox: false,
        };
      },
      parseJSON: (txt) => JSON.parse(String(txt || '')),
    };
    target.TavernHelper = { ...(target.TavernHelper || {}), ...api };
    Object.assign(target, api);

    const fallbackEventSource = {
      on: (ev, fn) => bus.on(ev, fn),
      once: (ev, fn) => bus.once(ev, fn),
      off: (ev, fn) => bus.off(ev, fn),
      removeListener: (ev, fn) => bus.off(ev, fn),
      emit: (ev, ...args) => bus.emit(ev, ...args),
      makeLast: (ev, fn) => bus.on(ev, fn, { first: false }),
      makeFirst: (ev, fn) => bus.on(ev, fn, { first: true }),
    };
    const resolvedEventSource = (target?.eventSource && typeof target.eventSource === 'object')
      ? Object.assign(target.eventSource, {
          on: typeof target.eventSource.on === 'function' ? target.eventSource.on : fallbackEventSource.on,
          once: typeof target.eventSource.once === 'function' ? target.eventSource.once : fallbackEventSource.once,
          off: typeof target.eventSource.off === 'function' ? target.eventSource.off : fallbackEventSource.off,
          removeListener: typeof target.eventSource.removeListener === 'function' ? target.eventSource.removeListener : fallbackEventSource.removeListener,
          emit: typeof target.eventSource.emit === 'function' ? target.eventSource.emit : fallbackEventSource.emit,
          makeLast: typeof target.eventSource.makeLast === 'function' ? target.eventSource.makeLast : fallbackEventSource.makeLast,
          makeFirst: typeof target.eventSource.makeFirst === 'function' ? target.eventSource.makeFirst : fallbackEventSource.makeFirst,
        })
      : fallbackEventSource;
    if (target && typeof target === 'object' && !target.eventSource) {
      target.eventSource = resolvedEventSource;
    }

    const registeredTools = (self._registeredTools = Array.isArray(self._registeredTools) ? self._registeredTools : []);
    const registerFunctionTool = (tool) => {
      if (!tool || typeof tool !== 'object' || !tool.name) return;
      const idx = registeredTools.findIndex((t) => t && t.name === tool.name);
      if (idx >= 0) registeredTools[idx] = tool;
      else registeredTools.push(tool);
    };
    const unregisterFunctionTool = (name) => {
      const targetName = typeof name === 'string' ? name : name?.name;
      if (!targetName) return;
      const idx = registeredTools.findIndex((t) => t && t.name === targetName);
      if (idx >= 0) registeredTools.splice(idx, 1);
    };
    const toolManager = {
      tools: registeredTools,
      isToolCallingSupported: () => true,
      registerFunctionTool,
      unregisterFunctionTool,
    };

    target.__dlShim = self;
    const getContext = () => ({
      chat: (Array.isArray(self.chat) && self.chat.length > 0 && self.chat[self.chat.length - 1]?._isPlaceholder && !self.chat[self.chat.length - 1]?._isInplaceSwipe && !self.chat[self.chat.length - 1]?._hasStreamedTokens)
        ? self.chat.slice(0, -1)
        : self.chat,
      chatId: self.chatId,
      getCurrentChatId: () => self.chatId,
      characterId: 0,
      this_chid: 0,
      groupId: undefined,
      selected_group: undefined,
      getWorldInfoNames: () => (
        typeof self.worldbook?.getWorldbookNames === 'function'
          ? self.worldbook.getWorldbookNames()
          : (typeof self.worldbook?.listWorldbooks === 'function' ? self.worldbook.listWorldbooks() : [])
      ),
      characters: [{
        name: self.charName,
        avatar: self.charAvatarId,
        data: {
          ...(self.cardMeta || {}),
          extensions: {
            ...((self.cardMeta && self.cardMeta.extensions) || {}),
            world: self.worldbook?.getCharWorldbookNames?.()?.primary || self.worldbook?.getWorldbookNames?.()?.[0] || 'douluo',
          },
        },
      }],
      get isGenerating() {
        return typeof document !== 'undefined' && document.body?.dataset?.generating === 'true';
      },
      messageFormatter: self.messageFormatter,
      MessageFormatter: self.messageFormatter,
      get name1() { return self.getUserName?.() || '你'; },
      name2: self.charName,
      maxContext: Number(self.apiConfig.maxContext) || 200000,
      eventTypes: TAVERN_EVENTS,
      event_types: TAVERN_EVENTS,
      libs: {
        lodash: target._,
        DOMPurify: target.DOMPurify,
        showdown: target.showdown,
      },
      mainApi: 'openai',
      getChatCompletionModel: () => self.apiConfig?.model || '',
      saveSettingsDebounced: () => {
        bus.emit(TAVERN_EVENTS.SETTINGS_UPDATED);
      },
      saveMetadata: async () => self.saveChat(),
      saveMetadataDebounced: () => self.saveChat(),
      reloadCurrentChat: async () => {
        if (typeof target.__dlReloadCurrentChat === 'function') {
          await target.__dlReloadCurrentChat();
        }
      },
      setExtensionPrompt: (key, value, position, depth, scan, role, filter) =>
        self.setExtensionPrompt(key, value, position, depth, scan, role, filter),
      substituteParams: (content) => self.substitudeMacros(String(content ?? '')),
      executeSlashCommandsWithOptions: async (command) => {
        const s = String(command || '').trim();
        const hideM = s.match(/^\/(hide|unhide)\s+(\d+)(?:\s*-\s*(\d+))?/i);
        if (hideM) {
          const isHide = hideM[1].toLowerCase() === 'hide';
          const start = Math.max(0, Number(hideM[2]));
          const end = Math.min(self.chat.length - 1, hideM[3] != null ? Number(hideM[3]) : start);
          for (let i = start; i <= end; i++) {
            if (self.chat[i]) {
              self.chat[i].is_system = isHide;
              self.chat[i]._rev = (Number(self.chat[i]._rev) || 0) + 1;
            }
          }
          await self.saveChat();
          if (typeof document !== 'undefined') {
            for (let i = start; i <= end; i++) {
              const el = document.querySelector(`.mes[mesid="${i}"]`);
              if (el) {
                el.setAttribute('is_system', isHide ? 'true' : 'false');
                el.classList.toggle('dl-mes-system-hidden', isHide);
                const hdr = el.querySelector('.mes_header');
                const existingBadge = hdr?.querySelector('.dl-mes-hidden-badge');
                if (isHide && hdr && !existingBadge) {
                  const b = document.createElement('span');
                  b.className = 'dl-mes-hidden-badge';
                  b.textContent = '已隐藏';
                  b.title = '该楼层已隐藏（/hide），不会随上下文发送给主模型';
                  hdr.querySelector('.mes_name')?.insertAdjacentElement('afterend', b);
                } else if (!isHide && existingBadge) {
                  existingBadge.remove();
                }
              }
            }
          }
          return { pipe: '' };
        }
        if (/^\/continue\b/i.test(s)) {
          if (typeof target?.__dlRunAiGeneration === 'function') {
            await target?.__dlRunAiGeneration({ mode: 'continue' });
          } else {
            await target?.__dlTriggerContinue?.();
          }
          return { pipe: '' };
        }
        if (/^\/regenerate\b/i.test(s)) {
          document.getElementById('option_regenerate')?.click();
          return { pipe: '' };
        }
        const pipe = await api.triggerSlash(s);
        return { pipe: String(pipe ?? '') };
      },
      ConnectionManagerRequestService: {
        sendRequest: async (profileId, prompt, maxTokens = 4096, custom = {}, overridePayload = {}) => {
          const prof = profileId ? self.getApiProfileById?.(profileId) : null;
          const msgs = Array.isArray(prompt)
            ? prompt.map((m) => ({ role: m.role || 'user', content: String(m.content ?? '') }))
            : [{ role: 'user', content: String(prompt ?? '') }];
          const content = await self._callOpenAI(msgs, {
            stream: false,
            usePresetParams: false,
            customApi: {
              ...self.apiConfig,
              ...(prof ? { baseUrl: prof.baseUrl || self.apiConfig.baseUrl, apiKey: prof.apiKey ?? '', model: prof.model || self.apiConfig.model } : {}),
              max_tokens: Number(maxTokens) || self.apiConfig.maxTokens || 4096,
              temperature: overridePayload?.temperature ?? self.apiConfig.temperature,
            },
          });
          return custom?.extractData === false ? { choices: [{ message: { content } }] } : { content };
        },
      },
      generateRaw: async (params = {}) => {
        if (params && (Array.isArray(params.prompt) || typeof params.prompt === 'string')) {
          const msgs = [];
          if (params.systemPrompt) msgs.push({ role: 'system', content: String(params.systemPrompt) });
          if (Array.isArray(params.prompt)) {
            for (const m of params.prompt) msgs.push({ role: m.role || 'user', content: String(m.content ?? '') });
          } else if (params.prompt) {
            msgs.push({ role: 'user', content: String(params.prompt) });
          }
          if (params.prefill) msgs.push({ role: 'assistant', content: String(params.prefill) });
          return self._callOpenAI(msgs, {
            stream: false,
            usePresetParams: false,
            customApi: {
              ...self.apiConfig,
              max_tokens: Number(params.responseLength) || self.apiConfig.maxTokens || 4096,
            },
          });
        }
        return self.generateRaw(params);
      },
      generateQuietPrompt: async (quietPrompt, _quietToLoud, _skipWIAN, _quietImage, _quietName, responseLength) => {
        const msgs = [{ role: 'user', content: String(quietPrompt || '') }];
        return self._callOpenAI(msgs, {
          stream: false,
          usePresetParams: false,
          customApi: { ...self.apiConfig, max_tokens: Number(responseLength) || self.apiConfig.maxTokens || 4096 },
        });
      },
      getWorldInfoNames: () => {
        const allKnown = typeof self.worldbook?.getWorldbookNames === 'function'
          ? self.worldbook.getWorldbookNames()
          : [];
        const cb = self.worldbook?.getCharWorldbookNames?.() || {};
        const gb = self.worldbook?.getGlobalWorldbookNames?.() || [];
        const chatBook = self.worldbook?.getChatWorldbookName?.() || '';
        return Array.from(new Set([
          ...allKnown,
          cb.primary,
          ...(cb.additional || []),
          chatBook,
          ...gb,
        ].filter(Boolean)));
      },
      getSortedWorldInfoEntries: async () => {
        const wb = self.worldbook;
        if (!wb || typeof wb.exportWorldInfo !== 'function') return [];
        const cb = wb.getCharWorldbookNames?.() || {};
        const gb = wb.getGlobalWorldbookNames?.() || [];
        const chatBook = wb.getChatWorldbookName?.() || '';
        const pu = target.power_user || {};
        const personaBook = pu.persona_descriptions?.[pu.default_persona || 'user-default.png']?.lorebook || '';

        const seenBooks = new Set();
        const loadBucket = async (names) => {
          const out = [];
          for (const bName of (names || []).filter(Boolean)) {
            if (seenBooks.has(bName)) continue;
            seenBooks.add(bName);
            try {
              const exported = await wb.exportWorldInfo(bName);
              const vals = exported?.entries ? Object.values(exported.entries) : [];
              for (const ent of vals) {
                if (ent && typeof ent === 'object') {
                  out.push({ ...ent, world: bName });
                }
              }
            } catch (_) {}
          }
          return out.sort((a, b) => Number(a.order ?? 100) - Number(b.order ?? 100));
        };

        const chatLore = await loadBucket(chatBook ? [chatBook] : []);
        const personaLore = await loadBucket(personaBook ? [personaBook] : []);
        const characterLore = await loadBucket([cb.primary, ...(cb.additional || [])]);
        const globalLore = await loadBucket(gb);

        try {
          await bus.emit(TAVERN_EVENTS.WORLDINFO_ENTRIES_LOADED, {
            globalLore,
            characterLore,
            chatLore,
            personaLore,
          });
        } catch (_) {}

        return [...chatLore, ...personaLore, ...characterLore, ...globalLore];
      },
      checkWorldInfo: async (chatArr = [], _maxContext = 200000, isDryRun = false, globalScanData = undefined) => {
        const dryRun = Boolean(isDryRun);
        const parts = [];
        if (Array.isArray(chatArr)) {
          for (const item of chatArr) {
            if (typeof item === 'string') parts.push(item);
            else if (item && typeof item === 'object' && typeof item.mes === 'string') parts.push(item.mes);
            else if (item != null) parts.push(String(item));
          }
        } else if (chatArr != null) {
          parts.push(String(chatArr));
        }
        if (globalScanData && typeof globalScanData === 'object') {
          for (const v of Object.values(globalScanData)) {
            if (typeof v === 'string' && v) parts.push(v);
          }
        }
        const text = parts.join('\n');
        const activated = await self.worldbook.activateForText(text, { dryRun });
        const set = new Set();
        const fallbackWorld = self.worldbook.getCharWorldbookNames?.()?.primary || '斗罗宇宙';
        const all = [
          ...(activated.beforeChar || []).map((e) => ({ ...e, position: 0 })),
          ...(activated.afterChar || []).map((e) => ({ ...e, position: 1 })),
          ...(activated.atDepth || []).map((e) => ({ ...e, position: 4 })),
          ...(activated.outlets || []).map((e) => ({ ...e, position: 7 })),
        ];
        for (const e of all) {
          set.add({
            uid: e.uid,
            world: e.world || fallbackWorld,
            name: e.name || e.comment || '',
            comment: e.comment || e.name || '',
            content: e.content || '',
            order: e.order ?? 100,
            insertion_order: e.order ?? 100,
            position: e.position ?? 0,
            depth: e.depth ?? 4,
            role: e.role === 'user' ? 1 : e.role === 'assistant' ? 2 : 0,
            constant: Boolean(e.constant),
            key: Array.isArray(e.key) ? [...e.key] : [],
            disable: Boolean(e.disable),
          });
        }
        const worldInfoBefore = (activated.beforeChar || []).map((e) => e.content).filter(Boolean).join('\n\n');
        const worldInfoAfter = (activated.afterChar || []).map((e) => e.content).filter(Boolean).join('\n\n');
        const depthMap = new Map();
        for (const e of activated.atDepth || []) {
          const d = e.depth ?? 4;
          const r = e.role === 'user' ? 1 : e.role === 'assistant' ? 2 : 0;
          const k = `${d}:${r}`;
          if (!depthMap.has(k)) depthMap.set(k, { depth: d, role: r, entries: [] });
          if (e.content) depthMap.get(k).entries.push(e.content);
        }
        const outletEntries = {};
        for (const e of activated.outlets || []) {
          const outletName = String(e.entry?.position?.outlet || e.outletName || '').trim();
          if (!outletName || !e.content) continue;
          outletEntries[outletName] = outletEntries[outletName]
            ? `${outletEntries[outletName]}\n\n${e.content}`
            : e.content;
        }
        if (!dryRun && set.size > 0) {
          try {
            await bus.emit(TAVERN_EVENTS.WORLD_INFO_ACTIVATED, Array.from(set));
          } catch (_) {}
        }
        return {
          allActivatedEntries: set,
          worldInfoBefore,
          worldInfoAfter,
          worldInfoString: [worldInfoBefore, worldInfoAfter].filter(Boolean).join('\n\n'),
          worldInfoDepth: Array.from(depthMap.values()),
          anBefore: [],
          anAfter: [],
          outletEntries,
        };
      },
      getWorldInfoPrompt: async (chatArr = [], _maxContext = 200000) => {
        const text = Array.isArray(chatArr) ? chatArr.join('\n') : String(chatArr || '');
        const activated = await self.worldbook.activateForText(text);
        const worldInfoBefore = (activated.beforeChar || []).map((e) => e.content).filter(Boolean).join('\n\n');
        const worldInfoAfter = (activated.afterChar || []).map((e) => e.content).filter(Boolean).join('\n\n');
        const depthMap = new Map();
        for (const e of activated.atDepth || []) {
          const d = e.depth ?? 4;
          const r = e.role === 'user' ? 1 : e.role === 'assistant' ? 2 : 0;
          const k = `${d}:${r}`;
          if (!depthMap.has(k)) depthMap.set(k, { depth: d, role: r, entries: [] });
          if (e.content) depthMap.get(k).entries.push(e.content);
        }
        return {
          worldInfoBefore,
          worldInfoAfter,
          worldInfoString: [worldInfoBefore, worldInfoAfter].filter(Boolean).join('\n\n'),
          worldInfoDepth: Array.from(depthMap.values()),
          anBefore: [],
          anAfter: [],
        };
      },
      onlineStatus: (
        String(self.apiConfig?.apiKey || '').trim() ||
        String(self.apiConfig?.baseUrl || self.apiConfig?.apiUrl || '').trim()
      ) ? 'connected' : 'no_connection',
      stopGeneration: () => self.stopMainGeneration(),
      generate: (type) => {
        const t = String(type || 'normal').toLowerCase();
        if (t === 'swipe') {
          return target.__dlRunAiGeneration?.({ mode: 'swipe' });
        }
        if (t === 'regenerate') {
          return target.__dlRunAiGeneration?.({ mode: 'regenerate' });
        }
        if (t === 'continue') {
          return target.__dlRunAiGeneration?.({ mode: 'continue' });
        }
        return target.__dlRunAiGeneration?.({ mode: 'normal' });
      },
      saveChat: () => self.saveChat(),
      deleteLastMessage: async () => {
        if (!Array.isArray(self.chat) || self.chat.length === 0) return;
        await self.deleteChatMessages([self.chat.length - 1]);
      },
      saveSettings: async () => {
        self.saveExtensionSettings();
        await self.presetEngine?.flushPendingInUse?.();
      },
      saveSettingsDebounced: () => {
        self.saveExtensionSettingsDebounced();
        if (self.presetEngine?._inUseDirty) {
          self.presetEngine.persistInUseDebounced();
        }
      },
      getTokenCountAsync: async (text) => Math.ceil(String(text || '').length / 2.2),
      getWorldInfo: (name) => self.worldbook.exportWorldInfo(name),
      groups: [],
      powerUserSettings: (target.power_user = target.power_user || {}),
      power_user: (target.power_user = target.power_user || {}),
      extensionPrompts: new Proxy({}, {
        get: (_, k) => self.extensionPrompts.get(String(k)),
        set: (_, k, v) => {
          if (v == null) self.extensionPrompts.delete(String(k));
          else self.extensionPrompts.set(String(k), v);
          return true;
        },
        deleteProperty: (_, k) => {
          self.extensionPrompts.delete(String(k));
          return true;
        },
        ownKeys: () => Array.from(self.extensionPrompts.keys()),
        getOwnPropertyDescriptor: (_, k) => self.extensionPrompts.has(String(k))
          ? { enumerable: true, configurable: true, value: self.extensionPrompts.get(String(k)) }
          : undefined,
      }),
      getRequestHeaders: () => ({ 'Content-Type': 'application/json' }),
      getCurrentLocale: () => 'zh-cn',
      getChatCompletionModel: () => self.apiConfig.model || '',
      getCharacterCardFields: () => ({
        description: String(self.cardMeta?.description || ''),
        personality: String(self.cardMeta?.personality || ''),
        scenario: String(self.cardMeta?.scenario || ''),
        mesExamples: String(self.cardMeta?.mes_example || ''),
        system: String(self.cardMeta?.system_prompt || ''),
        jailbreak: String(self.cardMeta?.post_history_instructions || ''),
        persona: String(self.getActivePersona?.()?.description || ''),
        charDepthPrompt: String(self.cardMeta?.depth_prompt?.prompt || ''),
        creatorNotes: String(self.cardMeta?.creator_notes || ''),
      }),
      extensionSettings: (self.syncConnectionManagerProfiles?.(), self.extensionSettings),
      mainApi: 'openai',
      extension_prompt_types: { NONE: -1, IN_PROMPT: 0, IN_CHAT: 1, BEFORE_PROMPT: 2 },
      extension_prompt_roles: { SYSTEM: 0, USER: 1, ASSISTANT: 2 },
      CONNECT_API_MAP: {
        openai: { selected: 'openai', source: 'openai' },
        custom: { selected: 'openai', source: 'custom' },
        claude: { selected: 'openai', source: 'claude' },
        makersuite: { selected: 'openai', source: 'makersuite' },
        openrouter: { selected: 'openai', source: 'openrouter' },
        deepseek: { selected: 'openai', source: 'deepseek' },
      },
      getMaxContextSize: () => Number(self.apiConfig.maxContext) || 200000,
      getCharaFilename: () => self.charAvatarId || self.charName || 'default',
      refreshSwipeButtons: () => {},
      get is_send_press() {
        return Boolean(self._isGenerating);
      },
      get streamingProcessor() {
        return self._streamingProcessor || null;
      },
      openCharacterChat: async (fileName) => {
        if (!fileName) return;
        const cleanId = String(fileName).replace(/\.jsonl$/i, '');
        if (!cleanId) return;
        if (typeof self.loadChatAsync === 'function') {
          await self.loadChatAsync(cleanId);
        } else {
          self.loadChat(cleanId);
        }
        await target.__dlReloadCurrentChat?.();
      },
      ChatCompletionService: {
        processRequest: async (payload = {}, _opts = {}, _extract = true, signal = null) => {
          const isStream = Boolean(payload?.stream);
          let customKey = '';
          let extraHeaders = {};
          if (typeof payload?.custom_include_headers === 'string' && payload.custom_include_headers.trim()) {
            let parsed = null;
            const rawHdrs = payload.custom_include_headers.trim();
            if (rawHdrs.startsWith('{')) {
              try { parsed = JSON.parse(rawHdrs); } catch (_) {}
            }
            if (!parsed) {
              parsed = {};
              for (const line of rawHdrs.split(/\r?\n/)) {
                const t = line.trim();
                const c = t.indexOf(':');
                if (c <= 0 || t.startsWith('#')) continue;
                const k = t.slice(0, c).trim().replace(/^["']|["']$/g, '');
                let v = t.slice(c + 1).trim();
                if ((v.startsWith('"') && v.endsWith('"')) || (v.startsWith("'") && v.endsWith("'"))) v = v.slice(1, -1).replace(/\\"/g, '"');
                if (k && v) parsed[k] = v;
              }
            }
            if (parsed && typeof parsed === 'object') {
              extraHeaders = { ...parsed };
              const authKey = Object.keys(extraHeaders).find((k) => k.toLowerCase() === 'authorization');
              if (authKey) {
                customKey = String(extraHeaders[authKey] || '').replace(/^Bearer\s+/i, '').trim();
                delete extraHeaders[authKey];
              }
            }
          }
          const reqBody = {
            ...payload,
            model: payload?.model || self.apiConfig.model || '',
            messages: Array.isArray(payload?.messages) ? payload.messages : [],
            stream: isStream,
            custom_url: payload?.custom_url || self.apiConfig.baseUrl || '',
          };
          const headers = {
            'Content-Type': 'application/json',
            ...extraHeaders,
          };
          if (customKey) headers.Authorization = `Bearer ${customKey}`;
          const res = await target.fetch('/api/backends/chat-completions/generate', {
            method: 'POST',
            headers,
            body: JSON.stringify(reqBody),
            signal: signal || undefined,
          });
          if (!res.ok) {
            const errTxt = await res.text().catch(() => '');
            throw new Error(`HTTP ${res.status}${errTxt ? `: ${errTxt.slice(0, 200)}` : ''}`);
          }
          if (!isStream) {
            const data = await res.json();
            const msg = data?.choices?.[0]?.message || {};
            const content = typeof msg.content === 'string'
              ? msg.content
              : (typeof data?.content === 'string' ? data.content : '');
            return {
              content,
              reasoning: msg.reasoning_content || msg.reasoning || '',
              usage: data?.usage,
            };
          }
          return async function* () {
            const reader = res.body?.getReader?.();
            if (!reader) return;
            const dec = new TextDecoder();
            let buf = '';
            let text = '';
            let reasoning = '';
            while (true) {
              const { value, done } = await reader.read();
              if (done) break;
              buf += dec.decode(value, { stream: true });
              const lines = buf.split(/\r?\n/);
              buf = lines.pop() || '';
              for (const rawLine of lines) {
                const line = rawLine.trim();
                if (!line.startsWith('data:')) continue;
                const dataStr = line.slice(5).trim();
                if (!dataStr || dataStr === '[DONE]') continue;
                try {
                  const obj = JSON.parse(dataStr);
                  const delta = obj?.choices?.[0]?.delta || obj?.choices?.[0]?.message || {};
                  if (typeof delta.content === 'string' && delta.content) text += delta.content;
                  const rDelta = delta.reasoning_content ?? delta.reasoning;
                  if (typeof rDelta === 'string' && rDelta) reasoning += rDelta;
                  yield { text, state: { reasoning } };
                } catch (_) {}
              }
            }
          };
        },
      },
      swipe: {
        left: async (mesIdx) => {
          const idx = Number.isInteger(mesIdx) ? mesIdx : self.chat.length - 1;
          return target.__dlSwipeMessage?.(idx, -1, false);
        },
        right: async (mesIdx) => {
          const idx = Number.isInteger(mesIdx) ? mesIdx : self.chat.length - 1;
          const msg = self.chat[idx];
          if (!msg || msg.is_user) return;
          const len = Array.isArray(msg.swipes) ? msg.swipes.length : 1;
          const cur = Number(msg.swipe_id || 0);
          if (idx === self.chat.length - 1 && idx > 0 && cur >= len - 1) {
            return target.__dlRunAiGeneration?.({ mode: 'swipe' });
          }
          return target.__dlSwipeMessage?.(idx, 1, false);
        },
        to: async (eventOrSwipeIdx, directionOrMesIdx, options = {}) => {
          // 兼容 SillyTavern 原生签名：swipe.to(event, direction, { source, forceMesId, forceSwipeId, forceDuration })
          if (typeof directionOrMesIdx === 'string' || (options && typeof options === 'object' && ('forceMesId' in options || 'forceSwipeId' in options))) {
            const dir = String(directionOrMesIdx || '').toLowerCase();
            const parsedMesId = options?.forceMesId != null ? Number(options.forceMesId) : NaN;
            const idx = Number.isInteger(parsedMesId) && parsedMesId >= 0 ? parsedMesId : (self.chat.length - 1);
            const msg = self.chat[idx];
            if (!msg || msg.is_user) {
              console.warn('[Swipe] to skipped: invalid target msg', { dir, idx, chatLen: self.chat.length });
              return;
            }
            const len = Array.isArray(msg.swipes) ? msg.swipes.length : 1;
            const cur = Number(msg.swipe_id || 0);
            const parsedForceSwipe = options?.forceSwipeId != null ? Number(options.forceSwipeId) : NaN;
            const forceSwipeId = Number.isInteger(parsedForceSwipe) ? parsedForceSwipe : null;
            const wantsNewSwipe = (forceSwipeId != null && forceSwipeId >= len) || (dir === 'right' && cur >= len - 1);
            console.info('[Swipe] to', { dir, idx, chatLen: self.chat.length, len, cur, forceSwipeId, wantsNewSwipe, generating: document?.body?.dataset?.generating });
            if (wantsNewSwipe && idx === self.chat.length - 1 && idx > 0) {
              return target.__dlRunAiGeneration?.({ mode: 'swipe' });
            }
            if (forceSwipeId != null && forceSwipeId >= 0 && forceSwipeId < len) {
              return target.__dlSwipeMessage?.(idx, forceSwipeId, true);
            }
            if (dir === 'left') return target.__dlSwipeMessage?.(idx, -1, false);
            if (dir === 'right') return target.__dlSwipeMessage?.(idx, 1, false);
            return;
          }
          const idx = Number.isInteger(directionOrMesIdx) ? directionOrMesIdx : self.chat.length - 1;
          return target.__dlSwipeMessage?.(idx, Number(eventOrSwipeIdx) || 0, true);
        },
        refresh: () => {},
      },
      addOneMessage: (mes, options = {}) => {
        if (!mes || typeof mes !== 'object') return;
        const insertBefore = Number.isInteger(options?.insertBefore) ? options.insertBefore : -1;
        const insertAfter = Number.isInteger(options?.insertAfter) ? options.insertAfter : -1;
        let existingIdx = self.chat.indexOf(mes);
        if (existingIdx < 0) {
          if (insertBefore >= 0 && insertBefore <= self.chat.length) {
            self.chat.splice(insertBefore, 0, mes);
            existingIdx = insertBefore;
          } else if (insertAfter >= 0 && insertAfter + 1 <= self.chat.length) {
            self.chat.splice(insertAfter + 1, 0, mes);
            existingIdx = insertAfter + 1;
          } else {
            self.chat.push(mes);
            existingIdx = self.chat.length - 1;
          }
        }
        const targetId = Number.isInteger(options?.forceId) ? options.forceId : existingIdx;
        self.saveChat();
        if (
          (options?.type === 'swipe' || Number.isInteger(options?.forceId)) &&
          targetId >= 0 &&
          typeof target.__dlRenderSingleMessage === 'function' &&
          typeof document !== 'undefined' &&
          document.querySelector(`.mes[mesid="${targetId}"]`)
        ) {
          Promise.resolve(target.__dlRenderSingleMessage(targetId, { scrollBottom: Boolean(options?.scroll) })).catch(() => {});
          return;
        }
        if (typeof self.onRenderChat === 'function') {
          Promise.resolve(self.onRenderChat({ scrollBottom: Boolean(options?.scroll) })).catch(() => {});
        }
      },
      chatCompletionSettings: (() => {
        const curBase = self.apiConfig?.baseUrl || '';
        const curModel = self.apiConfig?.model || '';
        if (!self._chatCompletionSettings || typeof self._chatCompletionSettings !== 'object') {
          const ccs = {
            chat_completion_source: 'custom',
            custom_url: curBase,
            custom_model: curModel,
            custom_api_format: 'openai_compat',
            custom_prompt_post_processing: '',
            custom_include_headers: '',
            custom_include_body: '',
            custom_exclude_body: '',
            reverse_proxy: '',
            proxy_password: '',
            openai_model: curModel,
            claude_model: curModel,
            google_model: curModel,
            vertexai_model: curModel,
            openrouter_model: curModel,
            deepseek_model: curModel,
            xai_model: curModel,
            groq_model: curModel,
            mistralai_model: curModel,
            cohere_model: curModel,
            perplexity_model: curModel,
            chutes_model: curModel,
            siliconflow_model: curModel,
            siliconflow_endpoint: 'https://api.siliconflow.cn/v1',
            minimax_model: curModel,
            minimax_endpoint: 'https://api.minimax.chat/v1',
            moonshot_model: curModel,
            fireworks_model: curModel,
            aimlapi_model: curModel,
            electronhub_model: curModel,
            nanogpt_model: curModel,
            pollinations_model: curModel,
            pollinations_endpoint: 'https://text.pollinations.ai/openai',
            zai_model: curModel,
            zai_endpoint: 'https://open.bigmodel.cn/api/paas/v4',
            workers_ai_model: curModel,
            workers_ai_account_id: '',
            azure_base_url: '',
            azure_deployment_name: '',
            azure_api_version: '2024-02-15-preview',
            azure_openai_model: curModel,
            vertexai_auth_mode: 'express',
            vertexai_region: 'us-central1',
            vertexai_express_project_id: '',
            temp_openai: Number(self.apiConfig?.temperature ?? 0.8),
            top_p_openai: Number(self.apiConfig?.topP ?? 1),
            freq_pen_openai: Number(self.apiConfig?.frequencyPenalty ?? 0),
            pres_pen_openai: Number(self.apiConfig?.presencePenalty ?? 0),
            openai_max_context: Number(self.apiConfig?.maxContext || 128000),
            openai_max_tokens: Number(self.apiConfig?.maxTokens || 4096),
          };
          const makePromptItemProxy = (p) => new Proxy({
            identifier: p.id,
            name: p.name,
            enabled: Boolean(p.enabled),
            role: p.role || 'system',
            content: p.content ?? '',
            marker: Boolean(p.extra?.marker),
            injection_position: p.position?.type === 'in_chat' ? 1 : 0,
            injection_depth: Number(p.position?.depth ?? 4),
            injection_order: Number(p.position?.order ?? 100),
          }, {
            get(_t, prop) {
              if (prop === 'identifier') return p.id;
              if (prop === 'name') return p.name;
              if (prop === 'enabled') return Boolean(p.enabled);
              if (prop === 'role') return p.role || 'system';
              if (prop === 'content') return p.content ?? '';
              if (prop === 'marker') return Boolean(p.extra?.marker);
              if (prop === 'injection_position') return p.position?.type === 'in_chat' ? 1 : 0;
              if (prop === 'injection_depth') return Number(p.position?.depth ?? 4);
              if (prop === 'injection_order') return Number(p.position?.order ?? 100);
              return _t[prop];
            },
            set(_t, prop, val) {
              if (prop === 'enabled') p.enabled = Boolean(val);
              else if (prop === 'name') p.name = String(val ?? '');
              else if (prop === 'role') p.role = String(val || 'system');
              else if (prop === 'content') p.content = String(val ?? '');
              else if (prop === 'injection_position') {
                p.position = Number(val) === 1
                  ? { type: 'in_chat', depth: Number(p.position?.depth ?? 4), order: Number(p.position?.order ?? 100) }
                  : { type: 'relative' };
              } else if (prop === 'injection_depth') {
                p.position = { type: 'in_chat', depth: Number(val ?? 4), order: Number(p.position?.order ?? 100) };
              } else if (prop === 'injection_order') {
                p.position = { type: p.position?.type || 'in_chat', depth: Number(p.position?.depth ?? 4), order: Number(val ?? 100) };
              } else {
                _t[prop] = val;
              }
              self.presetEngine?.persistInUseDebounced?.();
              return true;
            },
          });
          Object.defineProperties(ccs, {
            stream_openai: {
              enumerable: true,
              configurable: true,
              get: () => {
                if (self.apiConfig && typeof self.apiConfig === 'object' && self.apiConfig.stream !== undefined) {
                  return self.apiConfig.stream !== false;
                }
                return self._streamOpenaiFallback !== false;
              },
              set: (val) => {
                const boolVal = Boolean(val);
                self._streamOpenaiFallback = boolVal;
                if (self.apiConfig && typeof self.apiConfig === 'object') {
                  self.apiConfig.stream = boolVal;
                }
              },
            },
            prompts: {
              configurable: true,
              get: () => {
                const list = self.presetEngine?.inUsePreset?.prompts || [];
                return list.map((p) => makePromptItemProxy(p));
              },
              set: (nextArr) => {
                if (Array.isArray(nextArr) && self.presetEngine?.inUsePreset) {
                  const curMap = new Map((self.presetEngine.inUsePreset.prompts || []).map((x) => [x.id, x]));
                  self.presetEngine.inUsePreset.prompts = nextArr.map((raw) => {
                    const id = String(raw?.identifier || raw?.id || '');
                    const prev = curMap.get(id) || { id, position: { type: 'relative' } };
                    return {
                      ...prev,
                      id: id || prev.id,
                      name: raw?.name ?? prev.name ?? id,
                      enabled: raw?.enabled !== undefined ? Boolean(raw.enabled) : Boolean(prev.enabled),
                      role: raw?.role || prev.role || 'system',
                      ...(prev.extra?.marker || raw?.marker ? {} : { content: String(raw?.content ?? prev.content ?? '') }),
                    };
                  });
                  self.presetEngine.persistInUseDebounced?.();
                }
              },
            },
            prompt_order: {
              configurable: true,
              get: () => {
                const list = self.presetEngine?.inUsePreset?.prompts || [];
                const orderArr = list.map((p) => new Proxy({ identifier: p.id, enabled: Boolean(p.enabled) }, {
                  get(_t, prop) {
                    if (prop === 'identifier') return p.id;
                    if (prop === 'enabled') return Boolean(p.enabled);
                    return _t[prop];
                  },
                  set(_t, prop, val) {
                    if (prop === 'enabled') {
                      p.enabled = Boolean(val);
                      self.presetEngine?.persistInUseDebounced?.();
                    } else {
                      _t[prop] = val;
                    }
                    return true;
                  },
                }));
                return [new Proxy({ character_id: 100001, order: orderArr }, {
                  set(obj, prop, val) {
                    if (prop === 'order' && Array.isArray(val) && self.presetEngine?.inUsePreset) {
                      const curPrompts = self.presetEngine.inUsePreset.prompts || [];
                      const byId = new Map(curPrompts.map((x) => [x.id, x]));
                      const reordered = [];
                      const seen = new Set();
                      for (const item of val) {
                        const id = String(item?.identifier || '');
                        const hit = byId.get(id);
                        if (hit && !seen.has(id)) {
                          seen.add(id);
                          if (item.enabled !== undefined) hit.enabled = Boolean(item.enabled);
                          reordered.push(hit);
                        }
                      }
                      for (const rest of curPrompts) {
                        if (!seen.has(rest.id)) reordered.push(rest);
                      }
                      self.presetEngine.inUsePreset.prompts = reordered;
                      self.presetEngine.persistInUseDebounced?.();
                    }
                    obj[prop] = val;
                    return true;
                  },
                })];
              },
            },
            extensions: {
              configurable: true,
              get: () => self.presetEngine?.inUsePreset?.extensions || {},
            },
          });
          self._chatCompletionSettings = ccs;
          self._lastSyncedApiBase = curBase;
          self._lastSyncedApiModel = curModel;
        } else {
          if (self._lastSyncedApiBase !== curBase) {
            self._chatCompletionSettings.custom_url = curBase;
            self._lastSyncedApiBase = curBase;
          }
          if (self._lastSyncedApiModel !== curModel) {
            self._chatCompletionSettings.custom_model = curModel;
            self._lastSyncedApiModel = curModel;
          }
          if (self._chatCompletionSettings.custom_api_format === undefined) {
            self._chatCompletionSettings.custom_api_format = 'openai_compat';
          }
          if (self._chatCompletionSettings.custom_prompt_post_processing === undefined) {
            self._chatCompletionSettings.custom_prompt_post_processing = '';
          }
        }
        self._chatCompletionSettings.preset_settings_openai =
          self.presetEngine?.getLoadedPresetName?.() || self.presetEngine?.inUsePreset?.name || '';
        self._chatCompletionSettings.reasoning_effort =
          self.presetEngine?.inUsePreset?.settings?.reasoning_effort || 'low';
        return self._chatCompletionSettings;
      })(),
      getPresetManager: () => ({
        getSelectedPresetName: () => self.presetEngine?.getLoadedPresetName?.() || self.presetEngine?.inUsePreset?.name || '',
        getAllPresets: () => self.presetEngine?.getPresetNames?.() || [],
        getPresetList: () => {
          const names = self.presetEngine?.getPresetNames?.() || [];
          const presets = {};
          const preset_names = {};
          names.forEach((n, idx) => {
            preset_names[n] = idx;
            try { presets[n] = self.presetEngine.getPreset(n); } catch (_) {}
          });
          return { presets, preset_names };
        },
        getCompletionPresetByName: (name) => {
          if (!name || !self.presetEngine) return null;
          try { return self.presetEngine.getPreset(name) || null; } catch (_) { return null; }
        },
        findPreset: (name) => {
          const names = self.presetEngine?.getPresetNames?.() || [];
          return names.includes(name) ? name : null;
        },
        selectPreset: async (name) => {
          if (!name || !self.presetEngine?.loadPreset?.(name)) return false;
          bus.emit('dl_preset_updated', name);
          await bus.emit(TAVERN_EVENTS.OAI_PRESET_CHANGED_AFTER, name);
          await bus.emit(TAVERN_EVENTS.PRESET_CHANGED, { apiId: 'openai', name });
          return true;
        },
        savePreset: async (name, data) => {
          if (!self.presetEngine) return false;
          const targetName = String(name || self.presetEngine.getLoadedPresetName() || 'in_use');
          await self.presetEngine.createOrReplacePreset(targetName, data || self.presetEngine.getPreset('in_use'));
          const loadedName = self.presetEngine.getLoadedPresetName();
          bus.emit('dl_preset_updated', loadedName);
          await bus.emit(TAVERN_EVENTS.OAI_PRESET_CHANGED_AFTER, loadedName);
          await bus.emit(TAVERN_EVENTS.PRESET_CHANGED, { apiId: 'openai', name: loadedName || targetName });
          return true;
        },
        updatePreset: async (name, data) => {
          if (!self.presetEngine) return false;
          const targetName = String(name || 'in_use');
          await self.presetEngine.createOrReplacePreset(targetName, data || self.presetEngine.getPreset('in_use'));
          bus.emit('dl_preset_updated', self.presetEngine.getLoadedPresetName());
          return true;
        },
        deletePreset: async (name) => {
          if (!name || !self.presetEngine) return false;
          return self.presetEngine.deletePreset(name);
        },
      }),
      getThumbnailUrl: (_type, file) => (file ? String(file) : ''),
      updateMessageBlock: (idx, msg) => {
        const i = Number(idx);
        if (!Number.isInteger(i) || i < 0 || i >= self.chat.length) return;
        const cur = self.chat[i];
        // 保护正在流式生成的占位楼层，防止延迟 90ms 的拓展清洗定时器覆盖 .TH-streaming 节点
        if (cur?._isPlaceholder || msg?._isPlaceholder) return;
        if (msg && typeof msg === 'object') self.chat[i] = msg;
        const targetMsg = self.chat[i];
        if (!targetMsg) return;
        if (!self._updatingMessageBlocks) self._updatingMessageBlocks = new Set();
        if (self._updatingMessageBlocks.has(i)) return;
        const rawSrc = typeof targetMsg.extra?.display_text === 'string'
          ? targetMsg.extra.display_text
          : String(targetMsg.mes || '');
        const nextSig = `${targetMsg.swipe_id || 0}:${rawSrc.length}:${String(targetMsg.extra?.reasoning || '').length}:0:${rawSrc.slice(0, 32)}:${rawSrc.slice(-32)}`;
        if (typeof document !== 'undefined') {
          const domNode = document.querySelector(`#chat > .mes[mesid="${i}"]`);
          if (domNode && domNode.dataset?.dlRenderSig === nextSig && !domNode.querySelector('.dl-mes-editor')) {
            return;
          }
        }
        if (typeof window.__dlRenderSingleMessage === 'function') {
          self._updatingMessageBlocks.add(i);
          try {
            return Promise.resolve(window.__dlRenderSingleMessage(i)).finally(() => {
              self._updatingMessageBlocks?.delete(i);
            });
          } catch (err) {
            self._updatingMessageBlocks.delete(i);
            throw err;
          }
        }
      },
      saveChatDebounced: () => self.saveChat(),
      activateSendButtons: () => {
        if (typeof window.__dlSetGenerating === 'function') {
          // 仅恢复发送按钮，不向原生层覆写 idle 状态，避免误关闭后台「写好啦」悬浮球
          window.__dlSetGenerating(false, null);
        }
      },
      get chatMetadata() {
        return self._ensureChatMetadataBridge ? self._ensureChatMetadataBridge() : self.chatMetadata;
      },
      registerMacro: (key, val) => {
        if (!window.__dlMacroRegistry) window.__dlMacroRegistry = new Map();
        if (key) window.__dlMacroRegistry.set(String(key), val);
      },
      unregisterMacro: (key) => {
        window.__dlMacroRegistry?.delete(String(key));
      },
      MacrosParser: {
        registerMacro: (key, val) => {
          if (!window.__dlMacroRegistry) window.__dlMacroRegistry = new Map();
          if (key) window.__dlMacroRegistry.set(String(key), val);
        },
        unregisterMacro: (key) => {
          window.__dlMacroRegistry?.delete(String(key));
        },
      },
      registerFunctionTool,
      unregisterFunctionTool,
      ToolManager: toolManager,
      POPUP_TYPE: { TEXT: 1, CONFIRM: 2, INPUT: 3, DISPLAY: 4 },
      POPUP_RESULT: { AFFIRMATIVE: 1, NEGATIVE: 0, CANCELLED: null },
      callGenericPopup: async (content, type = 1, inputValue = '', opts = {}) => {
        if (typeof document === 'undefined' || !document.body) {
          if (type === 2) return window.confirm(String(content || '')) ? 1 : 0;
          if (type === 3) return window.prompt(String(content || ''), String(inputValue ?? '')) ?? null;
          window.toastr?.info?.(String(content || ''));
          return 1;
        }
        return new Promise((resolve) => {
          const overlay = document.createElement('div');
          overlay.className = 'dl-generic-popup-overlay';
          overlay.style.cssText = 'position:fixed;inset:0;z-index:2147483000;background:rgba(0,0,0,0.62);display:flex;align-items:center;justify-content:center;padding:16px;box-sizing:border-box;';
          const box = document.createElement('div');
          box.className = 'dl-generic-popup-box';
          box.style.cssText = 'background:#1c1e26;color:#e8ecf3;border:1px solid rgba(255,255,255,0.14);border-radius:12px;max-width:min(560px,94vw);max-height:86vh;width:100%;display:flex;flex-direction:column;overflow:hidden;box-shadow:0 12px 36px rgba(0,0,0,0.45);';
          const body = document.createElement('div');
          body.style.cssText = 'padding:16px 18px;overflow:auto;font-size:14px;line-height:1.6;word-break:break-word;';
          const domNode = content instanceof Node ? content : (content?.[0] instanceof Node ? content[0] : null);
          if (domNode) {
            body.appendChild(domNode);
          } else {
            const raw = String(content ?? '');
            if (/<[a-z][\s\S]*>/i.test(raw)) body.innerHTML = raw;
            else body.textContent = raw;
          }
          let inputEl = null;
          if (type === 3) {
            inputEl = document.createElement(opts?.rows > 1 ? 'textarea' : 'input');
            if (opts?.rows > 1) inputEl.rows = opts.rows;
            else inputEl.type = 'text';
            inputEl.value = String(inputValue ?? '');
            inputEl.style.cssText = 'width:100%;margin-top:12px;padding:8px 10px;border-radius:8px;border:1px solid rgba(255,255,255,0.2);background:#12141a;color:#fff;box-sizing:border-box;font-size:14px;';
            body.appendChild(inputEl);
          }
          const footer = document.createElement('div');
          footer.style.cssText = 'display:flex;justify-content:flex-end;gap:10px;padding:10px 16px 14px;border-top:1px solid rgba(255,255,255,0.08);';
          const finish = (val) => {
            overlay.remove();
            resolve(val);
          };
          if (type === 2 || type === 3 || opts?.cancelButton) {
            const cancelBtn = document.createElement('button');
            cancelBtn.type = 'button';
            cancelBtn.textContent = typeof opts?.cancelButton === 'string' ? opts.cancelButton : '取消';
            cancelBtn.style.cssText = 'padding:7px 14px;border-radius:8px;border:1px solid rgba(255,255,255,0.18);background:transparent;color:#cfd6e4;cursor:pointer;';
            cancelBtn.onclick = () => finish(type === 3 ? null : 0);
            footer.appendChild(cancelBtn);
          }
          const okBtn = document.createElement('button');
          okBtn.type = 'button';
          okBtn.textContent = typeof opts?.okButton === 'string' ? opts.okButton : '确定';
          okBtn.style.cssText = 'padding:7px 16px;border-radius:8px;border:none;background:#4f7cff;color:#fff;cursor:pointer;font-weight:600;';
          okBtn.onclick = () => finish(type === 3 ? (inputEl ? inputEl.value : '') : 1);
          footer.appendChild(okBtn);
          overlay.addEventListener('click', (e) => {
            if (e.target === overlay && opts?.allowOutsideClick !== false) finish(null);
          });
          box.appendChild(body);
          box.appendChild(footer);
          overlay.appendChild(box);
          document.body.appendChild(overlay);
          if (inputEl) setTimeout(() => inputEl.focus(), 30);
        });
      },
      convertCharacterBook: (book) => {
        const entries = {};
        const rawEntries = book?.entries;
        const list = Array.isArray(rawEntries)
          ? rawEntries
          : (rawEntries && typeof rawEntries === 'object' ? Object.values(rawEntries) : []);
        list.forEach((entry, index) => {
          if (!entry || typeof entry !== 'object') return;
          const ex = entry.extensions && typeof entry.extensions === 'object' ? entry.extensions : {};
          const uid = Number.isInteger(entry.id) ? entry.id : (Number.isInteger(entry.uid) ? entry.uid : index);
          const pos = ex.position != null
            ? Number(ex.position)
            : (entry.position === 'after_char' || entry.position === 1 ? 1 : (Number.isFinite(Number(entry.position)) ? Number(entry.position) : 0));
          const enabled = 'enabled' in entry ? Boolean(entry.enabled) : !Boolean(entry.disable);
          entries[uid] = {
            uid,
            key: Array.isArray(entry.keys) ? [...entry.keys] : (Array.isArray(entry.key) ? [...entry.key] : []),
            keysecondary: Array.isArray(entry.secondary_keys) ? [...entry.secondary_keys] : (Array.isArray(entry.keysecondary) ? [...entry.keysecondary] : []),
            comment: String(entry.comment ?? entry.name ?? ''),
            content: String(entry.content ?? ''),
            constant: Boolean(entry.constant),
            vectorized: Boolean(ex.vectorized),
            selective: entry.selective !== undefined ? Boolean(entry.selective) : true,
            selectiveLogic: Number(ex.selectiveLogic ?? entry.selectiveLogic ?? 0) || 0,
            addMemo: true,
            order: Number(entry.insertion_order ?? entry.order ?? 100),
            position: pos,
            disable: !enabled,
            ignoreBudget: Boolean(ex.ignore_budget),
            excludeRecursion: Boolean(ex.exclude_recursion ?? entry.exclude_recursion),
            preventRecursion: Boolean(ex.prevent_recursion ?? entry.prevent_recursion),
            delayUntilRecursion: Number(ex.delay_until_recursion ?? 0) || false,
            probability: Number(ex.probability ?? entry.probability ?? 100),
            useProbability: ex.useProbability !== undefined ? Boolean(ex.useProbability) : true,
            depth: Number(ex.depth ?? entry.depth ?? 4),
            group: String(ex.group ?? ''),
            groupOverride: Boolean(ex.group_override),
            groupWeight: Number(ex.group_weight ?? 100),
            scanDepth: ex.scan_depth ?? entry.scan_depth ?? null,
            caseSensitive: ex.case_sensitive ?? entry.case_sensitive ?? null,
            matchWholeWords: ex.match_whole_words ?? entry.match_whole_words ?? null,
            useGroupScoring: ex.use_group_scoring ?? null,
            automationId: String(ex.automation_id ?? ''),
            role: Number(ex.role ?? entry.role ?? 0) || 0,
            sticky: ex.sticky ?? 0,
            cooldown: ex.cooldown ?? 0,
            delay: ex.delay ?? 0,
            displayIndex: Number(ex.display_index ?? index),
          };
        });
        return { entries, originalData: book };
      },
      updateWorldInfoList: async () => self.worldbook?.getWorldInfoNames?.() || self.worldbook?.getWorldbookNames?.() || [],
      loadWorldInfo: async (name) => self.worldbook.exportWorldInfo(name),
      saveWorldInfo: async (name, data) => {
        if (!name || !data || typeof data !== 'object') return;
        const rawEntries = data.entries || {};
        const rawList = Array.isArray(rawEntries) ? rawEntries : Object.values(rawEntries);
        // ST 原生拓展（如故事神谕 / 柏宝书）直接修改 comment / disable / key / keysecondary / order / position，
        // 需消除 exportWorldInfo 双别名旧值（name / enabled / keys / insertion_order）的优先级遮蔽
        const normalizedList = rawList.filter((item) => item && typeof item === 'object').map((item) => {
          const copy = { ...item };
          if (item.comment !== undefined && item.comment !== item.name) {
            copy.name = String(item.comment);
          }
          if (item.disable !== undefined) {
            copy.enabled = !Boolean(item.disable);
          }
          if (Array.isArray(item.key)) {
            copy.keys = [...item.key];
          }
          if (Array.isArray(item.keysecondary)) {
            copy.secondary_keys = [...item.keysecondary];
          }
          if (item.order !== undefined) {
            copy.insertion_order = Number(item.order);
          }
          if (item.excludeRecursion !== undefined) {
            copy.exclude_recursion = Boolean(item.excludeRecursion);
          }
          if (item.preventRecursion !== undefined) {
            copy.prevent_recursion = Boolean(item.preventRecursion);
          }
          return copy;
        });
        const existingNames = self.worldbook?.getWorldbookNames?.() || [];
        if (!existingNames.includes(name) && typeof self.worldbook?.createWorldbook === 'function') {
          self.worldbook.createWorldbook(name, normalizedList);
        } else {
          await self.worldbook.updateWorldbookWith(name, () => normalizedList);
        }
        bus.emit(TAVERN_EVENTS.WORLDINFO_UPDATED, name);
      },
      messageFormatting: (mes, _chName, _isSystem, isUser, messageId) => {
        const total = self.chat.length;
        const mid = messageId != null ? Number(messageId) : total - 1;
        const depth = Math.max(0, total - 1 - mid);
        const src = isUser ? 'user_input' : 'ai_output';
        const formatted = formatMarkdownToHtml(self.formatAsTavernRegexedString(mes, src, 'display', depth));
        return replaceFrontendHtmlBlocksWithPlaceholders(formatted, Number.isInteger(mid) ? mid : null);
      },
      eventSource: resolvedEventSource,
    });

    // 与 JS-Slash-Runner 一致：既支持 SillyTavern.getContext().xxx，也支持直接访问 SillyTavern.xxx（如 SillyTavern.saveChat / SillyTavern.chat）
    target.SillyTavern = new Proxy(
      { getContext },
      {
        get(obj, prop) {
          if (prop === 'getContext') return getContext;
          const ctx = getContext();
          if (prop in ctx) return ctx[prop];
          return obj[prop];
        },
      }
    );
}
