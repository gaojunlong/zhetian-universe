/** SillyTavern st-context.js ESM shim */
export function getContext() {
  return window.SillyTavern?.getContext?.() || {};
}
export default { getContext };
