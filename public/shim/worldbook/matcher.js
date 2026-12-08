/**
 * 世界书关键词与正则匹配器（含 LRU 正则缓存与次要关键词逻辑判定）
 */
export class WorldbookMatcher {
  constructor(maxCacheSize = 300) {
    this._regexCache = new Map();
    this._maxCacheSize = maxCacheSize;
  }

  _getCachedRegex(pattern, flags) {
    const key = `${flags}\u0000${pattern}`;
    let re = this._regexCache.get(key);
    if (!re) {
      re = new RegExp(pattern, flags);
      this._regexCache.set(key, re);
      if (this._regexCache.size > this._maxCacheSize) {
        this._regexCache.delete(this._regexCache.keys().next().value);
      }
    } else {
      re.lastIndex = 0;
    }
    return re;
  }

  _matchSingleKey(kw, text, { useRegex = false, caseSensitive = false, matchWholeWords = false, textLower = null } = {}) {
    if (!kw || !text) return false;
    if (kw instanceof RegExp) { kw.lastIndex = 0; return kw.test(text); }
    const s = String(kw).trim();
    if (!s) return false;
    if (s.startsWith('/') && s.lastIndexOf('/') > 0) {
      const last = s.lastIndexOf('/');
      try {
        return this._getCachedRegex(s.slice(1, last), s.slice(last + 1)).test(text);
      } catch (_) {}
    } else if (useRegex) {
      try {
        return this._getCachedRegex(s, caseSensitive ? '' : 'i').test(text);
      } catch (_) {}
    }
    if (matchWholeWords && /^[a-zA-Z0-9_\s-]+$/.test(s)) {
      const escaped = s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      return this._getCachedRegex(`\\b${escaped}\\b`, caseSensitive ? '' : 'i').test(text);
    }
    if (caseSensitive) return text.includes(s);
    const hay = textLower !== null ? textLower : text.toLowerCase();
    return hay.includes(s.toLowerCase());
  }

  _matchKeys(keys, text, opts = {}) {
    if (!text || !Array.isArray(keys) || keys.length === 0) return false;
    return keys.some((kw) => this._matchSingleKey(kw, text, opts));
  }

  _matchSecondaryKeys(secKeys, logic, text, opts = {}) {
    if (!Array.isArray(secKeys) || secKeys.length === 0) return true;
    const matchedCount = secKeys.filter((kw) => this._matchSingleKey(kw, text, opts)).length;
    switch (logic) {
      case 'and_all':
        return matchedCount === secKeys.length;
      case 'not_any':
        return matchedCount === 0;
      case 'not_all':
        return matchedCount < secKeys.length;
      case 'and_any':
      default:
        return matchedCount > 0;
    }
  }
}
