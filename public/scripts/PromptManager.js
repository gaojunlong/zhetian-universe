// SillyTavern /scripts/PromptManager.js ESM 兼容层
export const INJECTION_POSITION = {
  NONE: -1,
  IN_PROMPT: 0,
  IN_CHAT: 1,
  BEFORE_PROMPT: 2,
};

export class PromptCollection {
  constructor(initial = []) {
    this.collection = Array.isArray(initial) ? [...initial] : [];
  }
  add(prompt) {
    if (prompt) this.collection.push(prompt);
    return this;
  }
  get(identifier) {
    return this.collection.find((p) => p?.identifier === identifier);
  }
  has(identifier) {
    return this.collection.some((p) => p?.identifier === identifier);
  }
  getCollection() {
    return this.collection;
  }
  [Symbol.iterator]() {
    return this.collection[Symbol.iterator]();
  }
}

export default { INJECTION_POSITION, PromptCollection };
