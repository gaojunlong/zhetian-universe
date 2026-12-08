// SillyTavern /script.js ESM 兼容层（供第三方拓展动态 import）
const ctx = () => window.SillyTavern?.getContext?.() || {};

function liveObjProxy(getter) {
  return new Proxy({}, {
    get: (_, k) => {
      const obj = getter();
      if (!obj) return undefined;
      const v = obj[k];
      return typeof v === 'function' ? v.bind(obj) : v;
    },
    set: (_, k, v) => {
      const obj = getter();
      if (obj) obj[k] = v;
      return true;
    },
    has: (_, k) => {
      const obj = getter();
      return Boolean(obj && k in obj);
    },
    deleteProperty: (_, k) => {
      const obj = getter();
      if (obj && k in obj) delete obj[k];
      return true;
    },
    ownKeys: () => {
      const obj = getter();
      return obj ? Reflect.ownKeys(obj) : [];
    },
    getOwnPropertyDescriptor: (_, k) => {
      const obj = getter();
      if (!obj || !(k in obj)) return undefined;
      return { enumerable: true, configurable: true, value: obj[k], writable: true };
    },
  });
}

function liveArrProxy(getter) {
  return new Proxy([], {
    get: (_, k) => {
      const arr = getter() || [];
      const v = arr[k];
      return typeof v === 'function' ? v.bind(arr) : v;
    },
    set: (_, k, v) => {
      const arr = getter();
      if (arr) arr[k] = v;
      return true;
    },
    has: (_, k) => {
      const arr = getter() || [];
      return k in arr;
    },
    deleteProperty: (_, k) => {
      const arr = getter();
      if (arr && k in arr) delete arr[k];
      return true;
    },
    ownKeys: () => {
      const arr = getter() || [];
      return Reflect.ownKeys(arr);
    },
    getOwnPropertyDescriptor: (_, k) => {
      const arr = getter() || [];
      const d = Reflect.getOwnPropertyDescriptor(arr, k);
      if (!d) return undefined;
      return { ...d, configurable: true };
    },
  });
}

const _noopBus = { on() {}, once() {}, off() {}, emit() {}, makeFirst() {}, makeLast() {}, removeListener() {} };
export const eventSource = liveObjProxy(() => window.eventSource || ctx().eventSource || _noopBus);
export const event_types = new Proxy({}, {
  get: (_, k) => (ctx().eventTypes || {})[k] ?? String(k).toLowerCase(),
  has: (_, k) => k in (ctx().eventTypes || {}),
  ownKeys: () => Reflect.ownKeys(ctx().eventTypes || {}),
  getOwnPropertyDescriptor: (_, k) => {
    const et = ctx().eventTypes || {};
    if (!(k in et)) return undefined;
    return { enumerable: true, configurable: true, value: et[k], writable: true };
  },
});
export const chat = liveArrProxy(() => ctx().chat || []);
export const characters = liveArrProxy(() => ctx().characters || []);
export const chat_metadata = liveObjProxy(() => ctx().chatMetadata || {});
export const this_chid = 0;
export const name1 = '你';
export const name2 = '斗罗宇宙';
export const main_api = 'openai';
export let isChatSaving = false;
export let is_send_press = false;
export let is_group_generating = false;
export const default_avatar = '';
export const system_avatar = '';
export const user_avatar = '';
export const getCurrentChatId = () => ctx().getCurrentChatId?.() || ctx().chatId || 'default';
export const getRequestHeaders = () => ctx().getRequestHeaders?.() || { 'Content-Type': 'application/json' };
export const saveChat = () => ctx().saveChat?.();
export const saveChatConditional = () => ctx().saveChat?.();
export const saveChatDebounced = () => ctx().saveChatDebounced?.() ?? ctx().saveChat?.();
export const saveSettings = async () => ctx().saveSettings?.() ?? ctx().saveSettingsDebounced?.();
export const saveMetadata = async () => ctx().saveMetadata?.() ?? ctx().saveChat?.();
export const saveSettingsDebounced = () => ctx().saveSettingsDebounced?.();
export const substituteParams = (s) => ctx().substituteParams?.(s) ?? String(s ?? '');
export const substituteParamsExtended = (s) => ctx().substituteParams?.(s) ?? String(s ?? '');
export const generateRaw = (p) => ctx().generateRaw?.(p);
export const generateQuietPrompt = (...a) => ctx().generateQuietPrompt?.(...a);
export const setExtensionPrompt = (...a) => ctx().setExtensionPrompt?.(...a);
export const reloadCurrentChat = () => ctx().reloadCurrentChat?.();
export const updateMessageBlock = (idx, msg) => ctx().updateMessageBlock?.(idx, msg);
export const activateSendButtons = () => {
  is_send_press = false;
  return ctx().activateSendButtons?.();
};
export const deactivateSendButtons = () => {
  is_send_press = true;
};
export const stopGeneration = () => ctx().stopGeneration?.();
export const messageFormatting = (...args) => {
  const fn = ctx().messageFormatting;
  return typeof fn === 'function' ? fn(...args) : String(args[0] ?? '');
};
export const addOneMessage = (mes, options) => window.SillyTavern?.getContext?.()?.addOneMessage?.(mes, options);
export const deleteMessage = async (idx) => {
  if (Number.isInteger(Number(idx))) {
    return window.__dlShim?.deleteChatMessages?.([Number(idx)]);
  }
};
export const appendMediaToMessage = () => {};
export const doNewChat = async (opts) => {
  if (typeof window.__dlDoNewChat === 'function') return window.__dlDoNewChat(opts);
};
export const extension_prompt_types = { NONE: -1, IN_PROMPT: 0, IN_CHAT: 1, BEFORE_PROMPT: 2 };
export const extension_prompt_roles = { SYSTEM: 0, USER: 1, ASSISTANT: 2 };
export let swipeState = 0;
export function __syncScriptHostState(patch = {}) {
  if ('is_send_press' in patch) is_send_press = Boolean(patch.is_send_press);
  if ('isChatSaving' in patch) isChatSaving = Boolean(patch.isChatSaving);
  if ('swipeState' in patch && Number.isFinite(Number(patch.swipeState))) swipeState = Number(patch.swipeState);
}
if (typeof window !== 'undefined') {
  window.__dlSyncScriptHostState = __syncScriptHostState;
}
export const extension_prompts = liveObjProxy(() => ctx().extensionPrompts || {});
export const default_user_avatar = '';
export const online_status = 'connected';
export const depth_prompt_depth_default = 4;
export const depth_prompt_role_default = 'system';
export const isStreamingEnabled = () => Boolean(ctx().chatCompletionSettings?.stream_openai ?? true);
export const callPopup = (content, type, inputValue, opts) => ctx().callGenericPopup?.(content, type, inputValue, opts);
export const baseChatReplace = (value) => ctx().substituteParams?.(value) ?? String(value ?? '');
export const getThumbnailUrl = (_type, file) => (file ? String(file) : '');
export const Generate = async (type = 'normal', opts = {}) => {
  if (typeof ctx().generate === 'function') return ctx().generate(type, opts);
  if (typeof window.triggerSlash === 'function') return window.triggerSlash('/trigger');
};
export const deleteLastMessage = async () => ctx().deleteLastMessage?.();
export const setSendButtonState = (busy) => (busy ? deactivateSendButtons() : activateSendButtons());
export const syncMesToSwipe = () => {};
export const cancelDebouncedChatSave = () => {};


export const redisplayChat = async () => window.__dlShim?.onRenderChat?.();
