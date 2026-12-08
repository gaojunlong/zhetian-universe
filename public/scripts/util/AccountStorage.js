// SillyTavern /scripts/util/AccountStorage.js ESM 兼容层（桥接 localStorage）
class AccountStorageCompat {
  getItem(key) {
    try { return localStorage.getItem(String(key)); } catch (_) { return null; }
  }
  setItem(key, value) {
    try { localStorage.setItem(String(key), String(value)); } catch (_) {}
  }
  removeItem(key) {
    try { localStorage.removeItem(String(key)); } catch (_) {}
  }
  clear() {
    try { localStorage.clear(); } catch (_) {}
  }
  key(index) {
    try { return localStorage.key(index); } catch (_) { return null; }
  }
  get length() {
    try { return localStorage.length; } catch (_) { return 0; }
  }
}

export const accountStorage = new AccountStorageCompat();
export default accountStorage;
