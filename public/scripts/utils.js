/** SillyTavern utils.js ESM shim for extensions */
export function debounce(func, timeout = 300) {
  let timer;
  return (...args) => {
    clearTimeout(timer);
    timer = setTimeout(() => func.apply(this, args), timeout);
  };
}

export function delay(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

export function uuidv4() {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, (c) => {
    const r = (Math.random() * 16) | 0;
    return (c === 'x' ? r : (r & 0x3) | 0x8).toString(16);
  });
}

export function escapeRegex(str) {
  return String(str ?? '').replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

export function getStringHash(str, seed = 0) {
  let h1 = 0xdeadbeef ^ seed;
  let h2 = 0x41c6ce57 ^ seed;
  const s = String(str ?? '');
  for (let i = 0; i < s.length; i++) {
    const ch = s.charCodeAt(i);
    h1 = Math.imul(h1 ^ ch, 2654435761);
    h2 = Math.imul(h2 ^ ch, 1597334677);
  }
  h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^ Math.imul(h2 ^ (h2 >>> 13), 3266489909);
  h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^ Math.imul(h1 ^ (h1 >>> 13), 3266489909);
  return 4294967296 * (2097151 & h2) + (h1 >>> 0);
}

export function isTrueBoolean(val) {
  if (typeof val === 'boolean') return val;
  return ['true', '1', 'yes', 'on'].includes(String(val ?? '').trim().toLowerCase());
}

export function download(content, fileName, contentType = 'text/plain;charset=utf-8') {
  const blob = content instanceof Blob ? content : new Blob([content], { type: contentType });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = fileName || 'download.txt';
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export async function copyText(value) {
  try {
    if (navigator.clipboard?.writeText) {
      await navigator.clipboard.writeText(String(value ?? ''));
      return true;
    }
  } catch (_) {}
  try {
    const ta = document.createElement('textarea');
    ta.value = String(value ?? '');
    ta.style.position = 'fixed';
    ta.style.opacity = '0';
    document.body.appendChild(ta);
    ta.select();
    const ok = document.execCommand('copy');
    document.body.removeChild(ta);
    return ok;
  } catch (_) {
    return false;
  }
}

export function getBase64Async(file) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result || ''));
    reader.onerror = reject;
    reader.readAsDataURL(file);
  });
}

export async function saveBase64AsFile(b64Data, chName = 'douluo', fileName = `img_${Date.now()}`, format = 'webp') {
  const res = await fetch('/api/images/upload', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ image: b64Data, ch_name: chName, filename: fileName, format }),
  });
  if (!res.ok) throw new Error(`saveBase64AsFile failed (${res.status})`);
  const data = await res.json();
  return data.path || '';
}

export async function parseJsonFile(file) {
  return JSON.parse(await file.text());
}

export function getCharaFilename() {
  return window.SillyTavern?.getContext?.()?.characters?.[0]?.avatar || 'douluo';
}

export function throttle(func, limit = 200) {
  let inThrottle = false;
  return (...args) => {
    if (inThrottle) return;
    inThrottle = true;
    func.apply(this, args);
    setTimeout(() => { inThrottle = false; }, limit);
  };
}

export function escapeHtml(str) {
  return String(str ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

export const encodeHtml = escapeHtml;

export function onlyUnique(value, index, array) {
  return array.indexOf(value) === index;
}

export function equalsIgnoreCaseAndAccents(a, b) {
  return String(a ?? '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase() ===
    String(b ?? '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
}

export function resetScrollHeight(el) {
  if (!el || !el.style) return;
  el.style.height = 'auto';
  el.style.height = `${el.scrollHeight}px`;
}

export function flashHighlight() {}

export default {
  debounce, throttle, delay, uuidv4, escapeRegex, escapeHtml, encodeHtml, getStringHash, isTrueBoolean,
  download, copyText, getBase64Async, saveBase64AsFile, parseJsonFile, getCharaFilename,
  onlyUnique, equalsIgnoreCaseAndAccents, resetScrollHeight, flashHighlight,
};
