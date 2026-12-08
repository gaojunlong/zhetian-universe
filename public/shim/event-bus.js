/**
 * 轻量酒馆事件总线（精确对齐 JS-Slash-Runner 4.12.2 @types/iframe/event.d.ts）
 */

export const IFRAME_EVENTS = {
  MESSAGE_IFRAME_RENDER_STARTED: 'message_iframe_render_started',
  MESSAGE_IFRAME_RENDER_ENDED: 'message_iframe_render_ended',
  GENERATION_REQUESTED: 'js_generation_requested',
  GENERATION_STARTED: 'js_generation_started',
  STREAM_TOKEN_RECEIVED_FULLY: 'js_stream_token_received_fully',
  STREAM_TOKEN_RECEIVED_INCREMENTALLY: 'js_stream_token_received_incrementally',
  GENERATION_ENDED: 'js_generation_ended',
};

export const TAVERN_EVENTS = {
  APP_READY: 'app_ready',
  EXTRAS_CONNECTED: 'extras_connected',
  MESSAGE_SWIPED: 'message_swiped',
  MESSAGE_SENT: 'message_sent',
  MESSAGE_RECEIVED: 'message_received',
  MESSAGE_EDITED: 'message_edited',
  MESSAGE_DELETED: 'message_deleted',
  MESSAGE_UPDATED: 'message_updated',
  MESSAGE_FILE_EMBEDDED: 'message_file_embedded',
  MESSAGE_REASONING_EDITED: 'message_reasoning_edited',
  MESSAGE_REASONING_DELETED: 'message_reasoning_deleted',
  MESSAGE_SWIPE_DELETED: 'message_swipe_deleted',
  MESSAGE_FORMATTING_BEFORE_REGEX: 'message_formatting_before_regex',
  MORE_MESSAGES_LOADED: 'more_messages_loaded',
  IMPERSONATE_READY: 'impersonate_ready',
  CHAT_CHANGED: 'chat_id_changed',
  GENERATION_AFTER_COMMANDS: 'GENERATION_AFTER_COMMANDS',
  GENERATION_STARTED: 'generation_started',
  GENERATION_STOPPED: 'generation_stopped',
  GENERATION_ENDED: 'generation_ended',
  SD_PROMPT_PROCESSING: 'sd_prompt_processing',
  EXTENSIONS_FIRST_LOAD: 'extensions_first_load',
  EXTENSION_SETTINGS_LOADED: 'extension_settings_loaded',
  SETTINGS_LOADED: 'settings_loaded',
  SETTINGS_UPDATED: 'settings_updated',
  MOVABLE_PANELS_RESET: 'movable_panels_reset',
  SETTINGS_LOADED_BEFORE: 'settings_loaded_before',
  SETTINGS_LOADED_AFTER: 'settings_loaded_after',
  CHATCOMPLETION_SOURCE_CHANGED: 'chatcompletion_source_changed',
  CHATCOMPLETION_MODEL_CHANGED: 'chatcompletion_model_changed',
  OAI_PRESET_CHANGED_BEFORE: 'oai_preset_changed_before',
  OAI_PRESET_CHANGED_AFTER: 'oai_preset_changed_after',
  PRESET_CHANGED: 'preset_changed',
  WORLDINFO_SETTINGS_UPDATED: 'worldinfo_settings_updated',
  WORLDINFO_UPDATED: 'worldinfo_updated',
  WORLDINFO_ENTRIES_LOADED: 'worldinfo_entries_loaded',
  CHARACTER_EDITOR_OPENED: 'character_editor_opened',
  CHARACTER_EDITED: 'character_edited',
  CHARACTER_PAGE_LOADED: 'character_page_loaded',
  USER_MESSAGE_RENDERED: 'user_message_rendered',
  CHARACTER_MESSAGE_RENDERED: 'character_message_rendered',
  FORCE_SET_BACKGROUND: 'force_set_background',
  CHAT_DELETED: 'chat_deleted',
  GROUP_CHAT_DELETED: 'group_chat_deleted',
  CHAT_CREATED: 'chat_created',
  GENERATE_BEFORE_COMBINE_PROMPTS: 'generate_before_combine_prompts',
  GENERATE_AFTER_COMBINE_PROMPTS: 'generate_after_combine_prompts',
  GENERATE_AFTER_DATA: 'generate_after_data',
  WORLD_INFO_ACTIVATED: 'world_info_activated',
  TEXT_COMPLETION_SETTINGS_READY: 'text_completion_settings_ready',
  CHAT_COMPLETION_SETTINGS_READY: 'chat_completion_settings_ready',
  CHAT_COMPLETION_PROMPT_READY: 'chat_completion_prompt_ready',
  CHARACTER_FIRST_MESSAGE_SELECTED: 'character_first_message_selected',
  CHARACTER_DELETED: 'characterDeleted',
  CHARACTER_DUPLICATED: 'character_duplicated',
  CHARACTER_RENAMED: 'character_renamed',
  CHARACTER_RENAMED_IN_PAST_CHAT: 'character_renamed_in_past_chat',
  SMOOTH_STREAM_TOKEN_RECEIVED: 'stream_token_received',
  STREAM_TOKEN_RECEIVED: 'stream_token_received',
  STREAM_REASONING_DONE: 'stream_reasoning_done',
};

class EventBus {
  constructor() {
    this._listeners = new Map(); // event -> Array<fn>
  }

  on(event, fn, { first = false } = {}) {
    if (!event || typeof fn !== 'function') return { stop: () => {} };
    if (!this._listeners.has(event)) this._listeners.set(event, []);
    const list = this._listeners.get(event);
    const idx = list.indexOf(fn);
    if (idx !== -1) list.splice(idx, 1);
    if (first) list.unshift(fn);
    else list.push(fn);
    return { stop: () => this.off(event, fn) };
  }

  once(event, fn) {
    if (!event || typeof fn !== 'function') return { stop: () => {} };
    const wrapper = (...args) => {
      this.off(event, wrapper);
      return fn(...args);
    };
    wrapper._origFn = fn;
    return this.on(event, wrapper);
  }

  off(event, fn) {
    const list = this._listeners.get(event);
    if (!list) return;
    for (let i = list.length - 1; i >= 0; i--) {
      if (list[i] === fn || list[i]?._origFn === fn) {
        list.splice(i, 1);
      }
    }
  }

  clearEvent(event) {
    this._listeners.delete(event);
  }

  clearListener(fn) {
    for (const list of this._listeners.values()) {
      for (let i = list.length - 1; i >= 0; i--) {
        if (list[i] === fn || list[i]?._origFn === fn) {
          list.splice(i, 1);
        }
      }
    }
  }

  clearAll() {
    this._listeners.clear();
  }

  hasListeners(event) {
    const list = this._listeners.get(event);
    return Boolean(list && list.length > 0);
  }

  emitSync(event, ...args) {
    const list = this._listeners.get(event);
    if (!list || list.length === 0) return;
    for (const fn of [...list]) {
      try {
        fn(...args);
      } catch (err) {
        console.error(`[EventBus] sync listener error on "${event}":`, err);
      }
    }
  }

  async emit(event, ...args) {
    const list = this._listeners.get(event);
    if (!list || list.length === 0) return;
    for (const fn of [...list]) {
      try {
        await fn(...args);
      } catch (err) {
        console.error(`[EventBus] listener error on "${event}":`, err);
      }
    }
  }
}

export const bus = new EventBus();

export function installEventGlobals(target = window) {
  target.tavern_events = TAVERN_EVENTS;
  target.iframe_events = IFRAME_EVENTS;

  target.getButtonEvent = (name) => `dl_script_btn:${String(name || '').trim()}`;
  target.eventOn = (event, fn) => bus.on(event, fn);
  target.eventOnButton = (name, fn) => bus.on(target.getButtonEvent(name), fn);
  target.eventMakeFirst = (event, fn) => bus.on(event, fn, { first: true });
  target.eventMakeLast = (event, fn) => bus.on(event, fn, { first: false });
  target.eventOnce = (event, fn) => bus.once(event, fn);
  target.eventEmit = (event, ...args) => bus.emit(event, ...args);
  target.eventEmitAndWait = (event, ...args) => bus.emit(event, ...args);
  target.eventRemoveListener = (event, fn) => bus.off(event, fn);
  target.eventClearEvent = (event) => bus.clearEvent(event);
  target.eventClearListener = (fn) => bus.clearListener(fn);
  target.eventClearAll = () => bus.clearAll();

  target.eventSource = {
    on: (ev, fn) => bus.on(ev, fn),
    once: (ev, fn) => bus.once(ev, fn),
    off: (ev, fn) => bus.off(ev, fn),
    removeListener: (ev, fn) => bus.off(ev, fn),
    emit: (ev, ...args) => bus.emit(ev, ...args),
    makeLast: (ev, fn) => bus.on(ev, fn, { first: false }),
    makeFirst: (ev, fn) => bus.on(ev, fn, { first: true }),
  };
}
