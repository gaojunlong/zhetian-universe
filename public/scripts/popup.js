/** SillyTavern popup.js ESM shim for extensions */
export const POPUP_TYPE = { TEXT: 1, CONFIRM: 2, INPUT: 3, DISPLAY: 4 };
export const POPUP_RESULT = { AFFIRMATIVE: 1, NEGATIVE: 0, CANCELLED: null };

export async function callGenericPopup(content, type = POPUP_TYPE.TEXT, inputValue = '', _opts = {}) {
  const ctx = window.SillyTavern?.getContext?.();
  if (typeof ctx?.callGenericPopup === 'function') {
    return ctx.callGenericPopup(content, type, inputValue, _opts);
  }
  const txt = typeof content === 'string' ? content : (content?.textContent || '');
  if (type === POPUP_TYPE.CONFIRM) return window.confirm(txt) ? POPUP_RESULT.AFFIRMATIVE : POPUP_RESULT.NEGATIVE;
  if (type === POPUP_TYPE.INPUT) return window.prompt(txt, String(inputValue ?? '')) ?? POPUP_RESULT.CANCELLED;
  window.toastr?.info?.(txt);
  return POPUP_RESULT.AFFIRMATIVE;
}

export class Popup {
  constructor(content, type = POPUP_TYPE.TEXT, inputValue = '', options = {}) {
    this.content = content;
    this.type = type;
    this.inputValue = inputValue;
    this.options = options;
    this.result = null;
  }
  async show() {
    this.result = await callGenericPopup(this.content, this.type, this.inputValue, this.options);
    return this.result;
  }
  complete(val) { this.result = val; }
  completeAffirmative() { this.result = POPUP_RESULT.AFFIRMATIVE; }
  completeNegative() { this.result = POPUP_RESULT.NEGATIVE; }
  completeCancelled() { this.result = POPUP_RESULT.CANCELLED; }
}

export default { Popup, POPUP_TYPE, POPUP_RESULT, callGenericPopup };
