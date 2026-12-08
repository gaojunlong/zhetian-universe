/**
 * 轻量级用户设定管理器（对齐 SillyTavern 1.19.1 User Persona 核心模型）
 * - 支持多套人设（称呼 {{user}}、人设正文、注入位置/深度/角色）
 * - 支持全局默认、按角色卡锁定、按当前存档锁定（优先级：存档锁定 > 角色卡锁定 > 全局默认）
 * - 全局跨角色卡共享持久化存储，轻量零依赖
 */

const PERSONA_STORAGE_KEY = 'dl_app_personas_v1';
const VALID_POSITIONS = new Set(['in_prompt', 'before_char', 'after_char', 'at_depth']);
const VALID_ROLES = new Set(['system', 'user', 'assistant']);

function createDefaultPersona() {
  return {
    id: 'default',
    name: '你',
    description: '',
    position: 'in_prompt',
    depth: 2,
    role: 'system',
  };
}

function normalizePersona(raw, fallbackId = '') {
  const id = String(raw?.id || fallbackId || `p_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`).trim();
  const name = String(raw?.name ?? '').trim() || '你';
  const description = String(raw?.description ?? '');
  const position = VALID_POSITIONS.has(raw?.position) ? raw.position : 'in_prompt';
  const depthNum = Number(raw?.depth);
  const depth = Number.isFinite(depthNum) ? Math.max(0, Math.min(99, Math.round(depthNum))) : 2;
  const role = VALID_ROLES.has(raw?.role) ? raw.role : 'system';
  return { id, name, description, position, depth, role };
}

export class PersonaManager {
  constructor() {
    this.personas = [createDefaultPersona()];
    this.defaultId = 'default';
    this.charLocks = {};
    this.chatLocks = {};
    this._load();
  }

  _load() {
    try {
      if (typeof localStorage === 'undefined') return;
      const raw = localStorage.getItem(PERSONA_STORAGE_KEY);
      if (!raw) return;
      const parsed = JSON.parse(raw);
      if (!parsed || typeof parsed !== 'object') return;
      if (Array.isArray(parsed.personas) && parsed.personas.length > 0) {
        const seen = new Set();
        const list = [];
        for (const item of parsed.personas) {
          const norm = normalizePersona(item);
          if (seen.has(norm.id)) continue;
          seen.add(norm.id);
          list.push(norm);
        }
        if (list.length > 0) this.personas = list;
      }
      if (parsed.defaultId && this.personas.some((p) => p.id === parsed.defaultId)) {
        this.defaultId = parsed.defaultId;
      } else {
        this.defaultId = this.personas[0].id;
      }
      if (parsed.charLocks && typeof parsed.charLocks === 'object') {
        this.charLocks = { ...parsed.charLocks };
      }
      if (parsed.chatLocks && typeof parsed.chatLocks === 'object') {
        this.chatLocks = { ...parsed.chatLocks };
      }
    } catch (err) {
      console.warn('[PersonaManager] load failed:', err);
    }
  }

  _save() {
    try {
      if (typeof localStorage === 'undefined') return;
      localStorage.setItem(PERSONA_STORAGE_KEY, JSON.stringify({
        personas: this.personas,
        defaultId: this.defaultId,
        charLocks: this.charLocks,
        chatLocks: this.chatLocks,
      }));
    } catch (err) {
      console.warn('[PersonaManager] save failed:', err);
    }
    this._syncGlobals();
  }

  _syncGlobals() {
    try {
      if (typeof window === 'undefined') return;
      const active = this.getDefaultPersona();
      const map = {};
      for (const p of this.personas) map[p.id] = p.name;
      window.power_user = window.power_user || {};
      window.power_user.personas = map;
      window.power_user.default_persona = this.defaultId;
      window.power_user.persona_description = active?.description || '';
    } catch (_) {}
  }

  list() {
    return this.personas.map((p) => ({ ...p }));
  }

  getById(id) {
    const found = this.personas.find((p) => p.id === id);
    return found ? { ...found } : null;
  }

  getDefaultPersona() {
    return this.getById(this.defaultId) || { ...this.personas[0] };
  }

  _chatKey(cardId, chatId) {
    return `${String(cardId || 'default')}::${String(chatId || 'default')}`;
  }

  resolveActive(cardId = 'default', chatId = 'default') {
    const chatKey = this._chatKey(cardId, chatId);
    const chatLockedId = this.chatLocks[chatKey];
    if (chatLockedId) {
      const p = this.getById(chatLockedId);
      if (p) return { ...p, _scope: 'chat' };
    }
    const charLockedId = this.charLocks[String(cardId || 'default')];
    if (charLockedId) {
      const p = this.getById(charLockedId);
      if (p) return { ...p, _scope: 'char' };
    }
    const def = this.getDefaultPersona();
    return { ...def, _scope: 'default' };
  }

  getLockState(cardId = 'default', chatId = 'default') {
    const cKey = String(cardId || 'default');
    const sKey = this._chatKey(cardId, chatId);
    return {
      defaultId: this.defaultId,
      charLockedId: this.charLocks[cKey] || null,
      chatLockedId: this.chatLocks[sKey] || null,
    };
  }

  create(initial = {}) {
    const item = normalizePersona({
      ...initial,
      id: `p_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
      name: String(initial.name || '').trim() || `新人设 ${this.personas.length + 1}`,
    });
    this.personas.push(item);
    this._save();
    return { ...item };
  }

  update(id, patch = {}) {
    const idx = this.personas.findIndex((p) => p.id === id);
    if (idx === -1) return null;
    const prev = this.personas[idx];
    const next = normalizePersona({ ...prev, ...patch, id: prev.id }, prev.id);
    this.personas[idx] = next;
    this._save();
    return { ...next };
  }

  remove(id) {
    if (this.personas.length <= 1) return false;
    const idx = this.personas.findIndex((p) => p.id === id);
    if (idx === -1) return false;
    this.personas.splice(idx, 1);
    if (this.defaultId === id) this.defaultId = this.personas[0].id;
    for (const [k, v] of Object.entries(this.charLocks)) {
      if (v === id) delete this.charLocks[k];
    }
    for (const [k, v] of Object.entries(this.chatLocks)) {
      if (v === id) delete this.chatLocks[k];
    }
    this._save();
    return true;
  }

  setDefault(id) {
    if (!this.personas.some((p) => p.id === id)) return false;
    this.defaultId = id;
    this._save();
    return true;
  }

  lockToChar(cardId, idOrNull) {
    const key = String(cardId || 'default');
    if (!idOrNull) {
      delete this.charLocks[key];
    } else if (this.personas.some((p) => p.id === idOrNull)) {
      this.charLocks[key] = idOrNull;
    } else {
      return false;
    }
    this._save();
    return true;
  }

  lockToChat(cardId, chatId, idOrNull) {
    const key = this._chatKey(cardId, chatId);
    if (!idOrNull) {
      delete this.chatLocks[key];
    } else if (this.personas.some((p) => p.id === idOrNull)) {
      this.chatLocks[key] = idOrNull;
    } else {
      return false;
    }
    this._save();
    return true;
  }
}
