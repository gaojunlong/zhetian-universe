/**
 * 多角色卡运行时管理器（P3 通用底座核心）
 * - 默认内置卡 `douluo_default` 完整复用历史存储前缀，保证老存档 100% 无损兼容；
 * - 新增导入的 SillyTavern V2 / V3 角色卡（JSON 或 PNG `chara`/`ccv3` 块）按 `card:<cardId>:` 命名空间完全隔离。
 */
import { kvStore, CHAT_CHUNK_PREFIX } from './storage-idb.js?v=1.0.3';
import { coldVarsStore } from './chat-cold-store.js?v=1.0.3';

export const DEFAULT_CARD_ID = 'zhetian_default';
export const BUNDLED_LONGZU_CARD_ID = 'builtin_longzu_remake';
export const BUNDLED_GUZHENREN_CARD_ID = 'builtin_guzhenren';
export const BUNDLED_RE0_CARD_ID = 'builtin_re0';
export const BUNDLED_HUYAO_CARD_ID = 'builtin_huyao';
export const BUNDLED_HUOYING_CARD_ID = 'builtin_huoying';
export const BUNDLED_JINJI_CARD_ID = 'builtin_jinji';
export const BUNDLED_YIREN_CARD_ID = 'builtin_yiren';
export const BUNDLED_GUIMIE_CARD_ID = 'builtin_guimie';
export const BUNDLED_ZHOUSHU_CARD_ID = 'builtin_zhoushu';
export const BUNDLED_ZHETIAN_CARD_ID = 'zhetian_default';
export const BUNDLED_EXTRA_CARDS = [];
export function getBundledExtraCard(cardId) {
  return BUNDLED_EXTRA_CARDS.find((c) => c.cardId === cardId) || null;
}
const BUNDLED_LONGZU_SEED_KEY = 'dl_bundled_longzu_seed_v1';
export const CARDS_REGISTRY_KEY = 'dl_app_cards_registry_v1';
export const ACTIVE_CARD_ID_KEY = 'dl_app_active_card_id';
export const CARD_PAYLOAD_PREFIX = 'dl_app_card_payload:';

export function getCardStoragePrefix(cardId) {
  if (!cardId || cardId === DEFAULT_CARD_ID) return '';
  return `card:${cardId}:`;
}


/**
 * 将内联角色卡脚本中的 jsDelivr MVU / Zod 远程依赖改写为本地 vendor 绝对路径，
 * 确保在 blob: URL 模块导入以及离线/弱网环境下可秒级加载。
 */
export function rewriteScriptVendorImports(code, vendorBaseHref = '') {
  let base = vendorBaseHref;
  if (!base) {
    let locHref = '';
    try {
      if (typeof window !== 'undefined') {
        if (window.location?.href && /^https?:/i.test(window.location.href)) {
          locHref = window.location.href;
        } else if (window.parent?.location?.href && /^https?:/i.test(window.parent.location.href)) {
          locHref = window.parent.location.href;
        }
      }
    } catch (_) {}
    base = locHref ? new URL('./vendor/', locHref).href : './vendor/';
  }
  if (!base.endsWith('/')) base += '/';
  const preservedWhitelists = [];
  const rawCode = String(code ?? '').replace(
    /const\s+BUILTIN_RUNTIME_URLS\s*=\s*new\s+Set\(\[[\s\S]*?\]\);/g,
    (m) => {
      const idx = preservedWhitelists.length;
      preservedWhitelists.push(m);
      return `__DL_PRESERVED_RUNTIME_URLS_${idx}__`;
    }
  );
  let rewritten = rawCode
    .replace(
      /https:\/\/(?:testingcf|cdn|fastly)\.jsdelivr\.net\/gh\/StageDog\/tavern_resource\/dist\/util\/mvu_zod\.js/g,
      `${base}mvu_zod.js`
    )
    .replace(
      /https:\/\/(?:testingcf|cdn|fastly)\.jsdelivr\.net\/gh\/MagicalAstrogy\/MagVarUpdate@[^/'"]+\/artifact\/bundle\.js/g,
      `${base}mvu-bundle.js`
    )
    .replace(
      /https:\/\/(?:testingcf|cdn|fastly)\.jsdelivr\.net\/gh\/NLKASHEI\/MVU-offline@[^/'"]+\/mvu_bundle_full\.js/g,
      `${base}mvu-bundle.js`
    )
    .replace(
      /(['"])(?:(?:\.\.?\/)+|\/)vendor\/(mvu-bundle\.js|mvu_zod\.js|zod-v4\.mjs|ejs\.min\.js|jquery\.min\.js|js-yaml\.min\.js|jszip\.min\.js|lodash\.min\.js|vue\.global\.prod\.js)([?#][^'"]*)?\1/g,
      (_, q, file, suffix = '') => `${q}${base}${file}${suffix}${q}`
    );
  for (let i = 0; i < preservedWhitelists.length; i++) {
    rewritten = rewritten.replace(`__DL_PRESERVED_RUNTIME_URLS_${i}__`, preservedWhitelists[i]);
  }
  return rewritten;
}

function decodeBase64Utf8(b64) {
  let clean = String(b64 || '').replace(/\s+/g, '').replace(/-/g, '+').replace(/_/g, '/');
  while (clean.length % 4 !== 0) clean += '=';
  if (typeof Buffer !== 'undefined') {
    return Buffer.from(clean, 'base64').toString('utf8');
  }
  const bin = atob(clean);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  return new TextDecoder('utf-8').decode(bytes);
}

async function inflateZlibBytes(compressed) {
  if (typeof DecompressionStream !== 'undefined') {
    const ds = new DecompressionStream('deflate');
    const stream = new Blob([compressed]).stream().pipeThrough(ds);
    const buf = await new Response(stream).arrayBuffer();
    return new Uint8Array(buf);
  }
  return null;
}

function bytesToLatin1(bytes, start, end) {
  const slice = bytes.subarray(start, end);
  if (typeof TextDecoder !== 'undefined') {
    try {
      return new TextDecoder('latin1').decode(slice);
    } catch (_) {}
  }
  const chunks = [];
  const step = 0x8000;
  for (let i = 0; i < slice.length; i += step) {
    chunks.push(String.fromCharCode(...slice.subarray(i, i + step)));
  }
  return chunks.join('');
}

function scanPngCharaChunks(bytes, { includeCompressed = true } = {}) {
  if (!(bytes instanceof Uint8Array) || bytes.length < 24) return null;
  // PNG 魔数校验: 89 50 4E 47 0D 0A 1A 0A
  const sig = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];
  for (let i = 0; i < 8; i++) {
    if (bytes[i] !== sig[i]) return null;
  }

  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  let offset = 8;
  let ccv3 = null;
  let chara = null;

  while (offset + 12 <= bytes.length) {
    const length = view.getUint32(offset, false);
    const type = String.fromCharCode(
      bytes[offset + 4],
      bytes[offset + 5],
      bytes[offset + 6],
      bytes[offset + 7]
    );
    const dataStart = offset + 8;
    const dataEnd = dataStart + length;
    if (dataEnd + 4 > bytes.length) break;

    if (type === 'tEXt' || type === 'zTXt' || type === 'iTXt') {
      let sep = -1;
      for (let i = dataStart; i < dataEnd; i++) {
        if (bytes[i] === 0) {
          sep = i;
          break;
        }
      }
      if (sep > dataStart) {
        const kwLower = bytesToLatin1(bytes, dataStart, sep).toLowerCase();
        if (kwLower === 'ccv3' || kwLower === 'chara') {
          let payloadStart = sep + 1;
          let compressed = false;
          let compMethod = 0;
          let valid = true;
          if (type === 'zTXt') {
            // zTXt: keyword\0 compMethod(1) compressedText
            if (payloadStart + 1 <= dataEnd) {
              compressed = true;
              compMethod = bytes[payloadStart];
              payloadStart += 1;
            } else {
              valid = false;
            }
          } else if (type === 'iTXt') {
            // iTXt: keyword\0 compFlag(1) compMethod(1) langTag\0 translatedKeyword\0 text
            if (payloadStart + 2 <= dataEnd) {
              compressed = bytes[payloadStart] === 1;
              compMethod = bytes[payloadStart + 1];
              payloadStart += 2;
              let z1 = payloadStart;
              while (z1 < dataEnd && bytes[z1] !== 0) z1++;
              let z2 = z1 + 1;
              while (z2 < dataEnd && bytes[z2] !== 0) z2++;
              if (z1 < dataEnd && z2 < dataEnd) {
                payloadStart = z2 + 1;
              } else {
                valid = false;
              }
            } else {
              valid = false;
            }
          }
          if (valid && (!compressed || includeCompressed) && payloadStart < dataEnd) {
            const candidate = {
              slice: bytes.subarray(payloadStart, dataEnd),
              compressed,
              compMethod,
            };
            if (kwLower === 'ccv3') ccv3 = candidate;
            else chara = candidate;
          }
        }
      }
    } else if (type === 'IEND') {
      break;
    }
    offset = dataEnd + 4;
  }

  return { ccv3, chara };
}

function decodeCharaPayloadBytes(slice) {
  if (!slice || !slice.length) return null;
  try {
    const rawStr = bytesToLatin1(slice, 0, slice.length);
    return rawStr.trim().startsWith('{')
      ? JSON.parse(new TextDecoder('utf-8').decode(slice))
      : JSON.parse(decodeBase64Utf8(rawStr));
  } catch (_) {
    return null;
  }
}

/**
 * 从 PNG 二进制字节流同步提取 SillyTavern `ccv3` / `chara` 未压缩 tEXt / iTXt 块 JSON
 * @param {Uint8Array} bytes
 * @returns {Record<string, any> | null}
 */
export function extractCharaFromPngBytes(bytes) {
  const found = scanPngCharaChunks(bytes, { includeCompressed: false });
  if (!found) return null;
  return decodeCharaPayloadBytes(found.ccv3?.slice) || decodeCharaPayloadBytes(found.chara?.slice);
}

/**
 * 从 PNG 二进制字节流异步提取 SillyTavern `ccv3` / `chara` 块 JSON（支持 tEXt、zTXt 与压缩 iTXt）
 * @param {Uint8Array} bytes
 * @returns {Promise<Record<string, any> | null>}
 */
export async function extractCharaFromPngBytesAsync(bytes) {
  const found = scanPngCharaChunks(bytes, { includeCompressed: true });
  if (!found) return null;

  const decodeCandidate = async (cand) => {
    if (!cand || !cand.slice || !cand.slice.length) return null;
    if (!cand.compressed) return decodeCharaPayloadBytes(cand.slice);
    if (cand.compMethod !== 0) return null;
    try {
      const inflated = await inflateZlibBytes(cand.slice);
      return decodeCharaPayloadBytes(inflated);
    } catch (_) {
      return null;
    }
  };

  return (await decodeCandidate(found.ccv3)) || (await decodeCandidate(found.chara));
}

function normalizeCharacterBook(rawBook, fallbackName) {
  if (!rawBook || typeof rawBook !== 'object') return null;
  const rawEntries = rawBook.entries;
  let list = [];
  if (Array.isArray(rawEntries)) {
    list = rawEntries;
  } else if (rawEntries && typeof rawEntries === 'object') {
    list = Object.values(rawEntries);
  }
  const entries = list.map((e, idx) => ({
    uid: Number(e?.id ?? e?.uid ?? idx),
    name: e?.comment || e?.name || `条目 ${idx + 1}`,
    comment: e?.comment || e?.name || '',
    keys: Array.isArray(e?.keys) ? e.keys : (Array.isArray(e?.key) ? e.key : []),
    secondary_keys: Array.isArray(e?.secondary_keys) ? e.secondary_keys : (Array.isArray(e?.keysecondary) ? e.keysecondary : []),
    content: String(e?.content ?? ''),
    enabled: e?.enabled !== undefined ? Boolean(e.enabled) : !Boolean(e?.disable),
    constant: Boolean(e?.constant),
    selective: e?.selective !== false,
    position: (e?.extensions?.position !== undefined && e?.extensions?.position !== null) ? e.extensions.position : (e?.position ?? 0),
    depth: Number(e?.depth ?? e?.extensions?.depth ?? 4),
    insertion_order: Number(e?.insertion_order ?? e?.order ?? 100),
    role: Number(e?.role ?? e?.extensions?.role ?? 0),
    exclude_recursion: Boolean(e?.excludeRecursion ?? e?.exclude_recursion ?? e?.extensions?.exclude_recursion ?? false),
    prevent_recursion: Boolean(e?.preventRecursion ?? e?.prevent_recursion ?? e?.extensions?.prevent_recursion ?? false),
    selectiveLogic: e?.selectiveLogic ?? e?.extensions?.selectiveLogic ?? 0,
    probability: e?.probability ?? e?.extensions?.probability ?? 100,
    use_regex: Boolean(e?.use_regex ?? e?.extensions?.use_regex ?? false),
    case_sensitive: e?.caseSensitive ?? e?.case_sensitive ?? e?.extensions?.case_sensitive ?? null,
    match_whole_words: e?.matchWholeWords ?? e?.match_whole_words ?? e?.extensions?.match_whole_words ?? null,
    extensions: e?.extensions || {},
  }));
  return {
    name: String(rawBook.name || fallbackName || '角色世界书'),
    entries,
  };
}

function normalizeHelperScripts(extensions = {}) {
  const rawList =
    extensions?.tavern_helper?.scripts ||
    extensions?.TavernHelper_scripts ||
    [];
  if (!Array.isArray(rawList)) return [];
  const flat = [];
  const walk = (nodes) => {
    for (const n of nodes || []) {
      if (!n || typeof n !== 'object') continue;
      if (n.type === 'folder' && Array.isArray(n.scripts)) walk(n.scripts);
      else if (n.content || n.script) flat.push(n);
    }
  };
  walk(rawList);
  const isMvuScript = (s) => {
    const n = String(s?.name || '').trim().toLowerCase();
    const c = String(s?.content || s?.script || '');
    return n === 'mvu' || /MagVarUpdate|MVU-offline|mvu-bundle\.js|mvu_bundle_full\.js/i.test(c);
  };
  flat.sort((a, b) => (isMvuScript(b) ? 1 : 0) - (isMvuScript(a) ? 1 : 0));
  return flat
    .map((s, idx) => ({
      index: idx,
      id: String(s.id || `card_script_${idx}`),
      name: String(s.name || `角色脚本 ${idx + 1}`),
      enabled: s.enabled !== false,
      info: String(s.info || ''),
      content: String(s.content || s.script || ''),
      button: s.button || { enabled: false, buttons: [] },
      buttons: Array.isArray(s.button?.buttons)
        ? s.button.buttons
        : (Array.isArray(s.buttons) ? s.buttons : []),
      data: s.data || {},
    }));
}

function slugifyCardId(name) {
  const base = String(name || 'card')
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9\u4e00-\u9fa5]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, 24) || 'card';
  const suffix = Math.random().toString(36).slice(2, 7);
  return `${base}_${suffix}`;
}

/**
 * 将标准 SillyTavern V1 / V2 / V3 角色卡 JSON 解析为通用运行时卡带结构
 */
export function parseSillyTavernCard(rawJson, { cardId = '', sourceFileName = '' } = {}) {
  if (!rawJson || typeof rawJson !== 'object') {
    throw new Error('无效的角色卡 JSON 数据');
  }
  const d = rawJson.data && typeof rawJson.data === 'object' ? rawJson.data : rawJson;
  const name = String(d.name || rawJson.name || sourceFileName.replace(/\.(json|png)$/i, '') || '未命名角色').trim();
  const id = cardId || slugifyCardId(name);
  const ext = d.extensions && typeof d.extensions === 'object' ? d.extensions : {};

  const altRaw = Array.isArray(d.alternate_greetings) ? d.alternate_greetings : [];
  const alternate_greetings = altRaw
    .map((g) => String(g ?? '').trim())
    .filter(Boolean);

  const dpRaw = ext.depth_prompt && typeof ext.depth_prompt === 'object' ? ext.depth_prompt : null;
  const depth_prompt = dpRaw && String(dpRaw.prompt || '').trim()
    ? {
        prompt: String(dpRaw.prompt),
        depth: Number.isFinite(Number(dpRaw.depth)) ? Number(dpRaw.depth) : 4,
        role: String(dpRaw.role || 'system').toLowerCase(),
      }
    : null;

  const characterBook = normalizeCharacterBook(d.character_book || rawJson.character_book, `${name}·世界书`);
  const regexScripts = Array.isArray(ext.regex_scripts) ? ext.regex_scripts : [];
  const scripts = normalizeHelperScripts(ext);

  const cardMeta = {
    cardId: id,
    builtin: false,
    spec: String(rawJson.spec || (rawJson.data ? 'chara_card_v2' : 'chara_card_v1')),
    name,
    description: String(d.description || ''),
    personality: String(d.personality || ''),
    scenario: String(d.scenario || ''),
    first_mes: String(d.first_mes || ''),
    alternate_greetings,
    mes_example: String(d.mes_example || ''),
    system_prompt: String(d.system_prompt || ''),
    post_history_instructions: String(d.post_history_instructions || ''),
    creator: String(d.creator || ''),
    character_version: String(d.character_version || ''),
    tags: Array.isArray(d.tags) ? d.tags.map(String) : [],
    depth_prompt,
    worldbookName: characterBook ? characterBook.name : `${name}·世界书`,
    scripts,
  };

  return {
    cardId: id,
    summary: {
      cardId: id,
      name,
      builtin: false,
      creator: cardMeta.creator,
      spec: cardMeta.spec,
      worldbookCount: characterBook ? characterBook.entries.length : 0,
      regexCount: regexScripts.length,
      scriptCount: scripts.length,
      greetingsCount: 1 + alternate_greetings.length,
      importedAt: Date.now(),
    },
    cardMeta,
    characterBook,
    regexScripts,
  };
}

export class CardManager {
  constructor(store = kvStore) {
    this.store = store;
  }

  getActiveCardId() {
    const id = this.store.getSync(ACTIVE_CARD_ID_KEY, DEFAULT_CARD_ID);
    if (!id || id === DEFAULT_CARD_ID) return DEFAULT_CARD_ID;
    if (getBundledExtraCard(id)) return id;
    const reg = this.listCustomCards();
    if (!reg.some((c) => c.cardId === id)) return DEFAULT_CARD_ID;
    return id;
  }

  setActiveCardId(cardId) {
    const target = cardId || DEFAULT_CARD_ID;
    this.store.set(ACTIVE_CARD_ID_KEY, target);
    return target;
  }

  listCustomCards() {
    const list = this.store.getSync(CARDS_REGISTRY_KEY, []);
    return Array.isArray(list) ? list : [];
  }

  listAllCards(builtinMeta = null, extraBuiltins = []) {
    const builtin = {
      cardId: DEFAULT_CARD_ID,
      name: builtinMeta?.name || '斗罗宇宙',
      builtin: true,
      creator: builtinMeta?.creator || '内置旗舰卡',
      spec: 'builtin',
      worldbookCount: builtinMeta?.worldbookCount || builtinMeta?.worldbookEntryCount || 1395,
      regexCount: builtinMeta?.regexCount ?? 0,
      scriptCount: Array.isArray(builtinMeta?.scripts) ? builtinMeta.scripts.length : 0,
      greetingsCount: 1 + (Array.isArray(builtinMeta?.alternate_greetings) ? builtinMeta.alternate_greetings.length : 0),
    };
    const extras = (Array.isArray(extraBuiltins) ? extraBuiltins : [])
      .filter((m) => m && m.cardId)
      .map((m) => ({
        cardId: m.cardId,
        name: m.name || '内置角色卡',
        builtin: true,
        creator: m.creator || '内置卡',
        spec: m.spec || 'builtin',
        worldbookCount: m.worldbookCount ?? 0,
        regexCount: m.regexCount ?? 0,
        scriptCount: Array.isArray(m.scripts) ? m.scripts.length : 0,
        greetingsCount: 1 + (Array.isArray(m.alternate_greetings) ? m.alternate_greetings.length : 0),
      }));
    const builtinIds = new Set([DEFAULT_CARD_ID, ...extras.map((x) => x.cardId)]);
    const customs = this.listCustomCards().filter((c) => c && !builtinIds.has(c.cardId));
    return [builtin, ...extras, ...customs];
  }

  getCardPayload(cardId) {
    if (!cardId || cardId === DEFAULT_CARD_ID) return null;
    return this.store.getSync(CARD_PAYLOAD_PREFIX + cardId, null);
  }

  importCardData(rawJson, meta = {}) {
    const parsed = parseSillyTavernCard(rawJson, meta);
    const list = this.listCustomCards().filter((c) => c.cardId !== parsed.cardId);
    list.unshift(parsed.summary);
    this.store.set(CARDS_REGISTRY_KEY, list);
    this.store.set(CARD_PAYLOAD_PREFIX + parsed.cardId, {
      cardMeta: parsed.cardMeta,
      characterBook: parsed.characterBook,
      regexScripts: parsed.regexScripts,
    });
    console.info(`[CardManager] imported "${parsed.summary.name}" (${parsed.cardId}) wb=${parsed.summary.worldbookCount} rx=${parsed.summary.regexCount} scripts=${parsed.summary.scriptCount}`);
    return parsed;
  }

  async importCardFile(file) {
    const fileName = String(file?.name || 'card.json');
    const buf = await file.arrayBuffer();
    const bytes = new Uint8Array(buf);

    // 1. 按二进制魔数识别 PNG（不依赖后缀名，兼容安卓文件选择器无后缀 URI）
    const isPng = bytes.length >= 8
      && bytes[0] === 0x89 && bytes[1] === 0x50 && bytes[2] === 0x4e && bytes[3] === 0x47
      && bytes[4] === 0x0d && bytes[5] === 0x0a && bytes[6] === 0x1a && bytes[7] === 0x0a;
    if (isPng) {
      const rawJson = await extractCharaFromPngBytesAsync(bytes);
      if (!rawJson) {
        throw new Error('该 PNG 图片中未找到 SillyTavern 角色卡数据（chara / ccv3），可能已被相册或聊天软件压缩清除元数据');
      }
      return this.importCardData(rawJson, { sourceFileName: fileName });
    }

    // 2. 识别 JPEG 并给出明确提示（JPG 格式本身无法携带 PNG 角色卡元数据）
    const isJpeg = bytes.length >= 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff;
    if (isJpeg) {
      throw new Error('检测到这是 JPG 图片（已被转码压缩，不包含角色卡数据），请从原出处下载未压缩的 PNG 或 JSON 角色卡文件');
    }

    // 3. 识别 ZIP / .charx（SillyTavern V3 卡包）
    const isZip = bytes.length >= 4 && bytes[0] === 0x50 && bytes[1] === 0x4b && bytes[2] === 0x03 && bytes[3] === 0x04;
    if (isZip && typeof window !== 'undefined' && window.JSZip) {
      const zip = await window.JSZip.loadAsync(bytes);
      const cardEntry = zip.file('card.json') || Object.values(zip.files).find((f) => !f.dir && /\.json$/i.test(f.name));
      if (!cardEntry) throw new Error('压缩包中未找到 card.json 角色卡文件');
      const rawJson = JSON.parse(await cardEntry.async('string'));
      return this.importCardData(rawJson, { sourceFileName: fileName });
    }

    // 4. 默认按 UTF-8 JSON 解析
    const text = new TextDecoder('utf-8').decode(bytes);
    let rawJson;
    try {
      rawJson = JSON.parse(text);
    } catch (_) {
      throw new Error('无法识别该文件格式，请导入标准 SillyTavern PNG、JSON 或 CHARX 角色卡');
    }
    return this.importCardData(rawJson, { sourceFileName: fileName });
  }

  deleteCard(cardId) {
    if (!cardId || cardId === DEFAULT_CARD_ID || Boolean(getBundledExtraCard(cardId))) return false;
    const list = this.listCustomCards().filter((c) => c.cardId !== cardId);
    this.store.set(CARDS_REGISTRY_KEY, list);
    this.store.remove(CARD_PAYLOAD_PREFIX + cardId);
    // 清理该角色卡命名空间下的全部隔离存储（含分片块与 MVU 冷变量归档表）
    const nsPrefix = getCardStoragePrefix(cardId);
    if (nsPrefix && typeof this.store.keysWithPrefix === 'function') {
      for (const k of this.store.keysWithPrefix(nsPrefix)) {
        this.store.remove(k);
      }
      this.store.deletePrefixAsync?.(`${CHAT_CHUNK_PREFIX}${nsPrefix}`);
      coldVarsStore.deletePrefixAsync?.(nsPrefix);
    }
    if (this.getActiveCardId() === cardId) {
      this.setActiveCardId(DEFAULT_CARD_ID);
    }
    return true;
  }
}

export const BUILTIN_CARD_VERSION_KEY = 'dl_app_builtin_card_version';

const BUILTIN_UPGRADE_EXACT_KEYS = [
  'dl_app_primary_wb_overrides',
  'dl_app_primary_wb_deleted',
  'dl_disabled_card_scripts_v1',
];

const BUILTIN_DOULUO_REGEX_NAMES = new Set([
  '斗罗核心审查（隐藏）',
  '斗罗正文区（占位）',
  '斗罗正文区（更新块占位）',
]);

const BUILTIN_UPGRADE_PREFIX_KEYS = [
  'dl_app_wb_state:',
  'dl_app_chat_wb:',
];

/**
 * 覆盖安装内置旗舰卡升级迁移：
 * 当内置卡 character_version 变更（或首次引入版本号标记）时，自动彻底清理旧版内置卡的
 * 世界书覆盖/删除/追加/状态、脚本树/按钮缓存、正则缓存及远端加载器版本缓存，
 * 同时完整保留 API 配置、人设、预设、第三方导入卡、自定义世界书与聊天存档。
 */
export function migrateBuiltinCardDataIfNeeded(
  store = kvStore,
  builtinCardMeta = null,
  localStorageRef = (typeof localStorage !== 'undefined' ? localStorage : null)
) {
  const targetVer = String(builtinCardMeta?.character_version || '').trim();
  if (!targetVer || !store) {
    return { migrated: false, removedCount: 0, removedKeys: [], fromVersion: null, toVersion: targetVer || null };
  }
  const prevVer = store.getSync(BUILTIN_CARD_VERSION_KEY, null);
  if (prevVer === targetVer) {
    return { migrated: false, removedCount: 0, removedKeys: [], fromVersion: prevVer, toVersion: targetVer };
  }

  const removedKeys = [];
  const hasKey = (k) => store.getSync(k, undefined) !== undefined;

  for (const k of BUILTIN_UPGRADE_EXACT_KEYS) {
    const existed = hasKey(k);
    store.remove(k);
    if (existed) removedKeys.push(k);
    if (localStorageRef) {
      try {
        if (localStorageRef.getItem(k) !== null) {
          localStorageRef.removeItem(k);
          if (!existed) removedKeys.push(`ls:${k}`);
        }
      } catch (_) {}
    }
  }

  // 智能清理脚本树：仅移除旧内置卡脚本，完整保留玩家通过创意工坊安装的第三方脚本及其 data/变量，并继承内置默认配置
  const builtinScripts = Array.isArray(builtinCardMeta?.scripts) ? builtinCardMeta.scripts : [];
  const builtinScriptNames = new Set(
    builtinScripts.map((s) => String(s?.name || '').trim()).filter(Boolean)
  );
  const builtinScriptIds = new Set(
    builtinScripts.map((s) => String(s?.id || '').trim()).filter(Boolean)
  );
  const oldBuiltinDataByName = new Map();
  const isOldBuiltinScriptNode = (node) => {
    if (!node || typeof node !== 'object' || node.type === 'folder') return false;
    const id = String(node.id || '').trim();
    const name = String(node.name || '').trim();
    if (/^script_\d+$/.test(id)) return true;
    if (id && builtinScriptIds.has(id)) return true;
    if (builtinScriptNames.size > 0 && builtinScriptNames.has(name)) return true;
    return false;
  };
  const filterCustomTreeNodes = (nodes) => {
    const out = [];
    for (const n of Array.isArray(nodes) ? nodes : []) {
      if (!n || typeof n !== 'object') continue;
      if (n.type === 'folder' && Array.isArray(n.scripts)) {
        const sub = filterCustomTreeNodes(n.scripts);
        if (sub.length > 0) out.push({ ...n, scripts: sub });
      } else if (!isOldBuiltinScriptNode(n)) {
        out.push(n);
      } else if (n.name && n.data && typeof n.data === 'object' && !Array.isArray(n.data) && Object.keys(n.data).length > 0) {
        oldBuiltinDataByName.set(String(n.name).trim(), JSON.parse(JSON.stringify(n.data)));
      }
    }
    return out;
  };
  const existingTrees = store.getSync('dl_app_script_trees_v2', undefined);
  if (Array.isArray(existingTrees)) {
    const keptCustom = filterCustomTreeNodes(existingTrees);
    if (keptCustom.length > 0) {
      const freshBuiltins = builtinScripts.map((s) => {
        const sname = String(s?.name || '').trim();
        const defData = (s?.data && typeof s.data === 'object' && !Array.isArray(s.data))
          ? JSON.parse(JSON.stringify(s.data))
          : {};
        const prevData = sname ? (oldBuiltinDataByName.get(sname) || {}) : {};
        return {
          type: 'script',
          id: s.id || `script_${s.index}`,
          name: s.name,
          enabled: s.enabled !== false,
          info: s.info || '',
          content: s.content || '',
          button: s.button || { enabled: Boolean((s.buttons || []).length), buttons: s.buttons || [] },
          data: { ...defData, ...prevData },
          export_with: { data: false, button: true },
        };
      });
      store.set('dl_app_script_trees_v2', [...freshBuiltins, ...keptCustom]);
      removedKeys.push('dl_app_script_trees_v2:pruned_builtin');
    } else {
      store.remove('dl_app_script_trees_v2');
      removedKeys.push('dl_app_script_trees_v2');
    }
  }

  // 智能清理正则列表：仅移除旧内置斗罗正则，完整保留创意工坊或用户自定义正则
  const existingRegexes = store.getSync('dl_app_tavern_regexes_v2', undefined);
  if (Array.isArray(existingRegexes)) {
    const keptRx = existingRegexes.filter((r) => {
      const n = String(r?.script_name || r?.scriptName || '').trim();
      return !BUILTIN_DOULUO_REGEX_NAMES.has(n);
    });
    if (keptRx.length > 0) {
      store.set('dl_app_tavern_regexes_v2', keptRx);
      removedKeys.push('dl_app_tavern_regexes_v2:pruned_builtin');
    } else {
      store.remove('dl_app_tavern_regexes_v2');
      removedKeys.push('dl_app_tavern_regexes_v2');
    }
  }

  // 2.x 同大版本平滑升级（如 2.1.0 -> 2.2.0，世界书 UID 零位移）：保留各存档的世界书启停状态与绑定，杜绝金手指/叙事核心掉线
  const isSameMajorV2 = /^2\./.test(String(prevVer || '')) && /^2\./.test(targetVer);
  const prefixesToClear = isSameMajorV2 ? [] : BUILTIN_UPGRADE_PREFIX_KEYS;
  for (const prefix of prefixesToClear) {
    if (typeof store.keysWithPrefix === 'function') {
      for (const k of store.keysWithPrefix(prefix)) {
        store.remove(k);
        removedKeys.push(k);
      }
    }
    if (localStorageRef) {
      try {
        const lsMatches = [];
        for (let i = 0; i < localStorageRef.length; i++) {
          const lk = localStorageRef.key(i);
          if (lk && lk.startsWith(prefix)) lsMatches.push(lk);
        }
        for (const lk of lsMatches) {
          localStorageRef.removeItem(lk);
          removedKeys.push(`ls:${lk}`);
        }
      } catch (_) {}
    }
  }

  if (localStorageRef) {
    try {
      const remoteKeys = [];
      for (let i = 0; i < localStorageRef.length; i++) {
        const lk = localStorageRef.key(i);
        if (lk && lk.startsWith('dl-remote:')) remoteKeys.push(lk);
      }
      for (const lk of remoteKeys) {
        localStorageRef.removeItem(lk);
        removedKeys.push(`ls:${lk}`);
      }
    } catch (_) {}
  }

  store.set(BUILTIN_CARD_VERSION_KEY, targetVer);
  if (typeof store.flushPending === 'function') {
    try { store.flushPending(); } catch (_) {}
  }

  const migrated = removedKeys.length > 0 || Boolean(prevVer);
  if (migrated) {
    console.info(
      `[CardUpgrade] 内置旗舰卡已从 ${prevVer || '旧版'} 升级至 ${targetVer}，已清理 ${removedKeys.length} 项旧内置数据`
    );
  }
  return {
    migrated,
    removedCount: removedKeys.length,
    removedKeys,
    fromVersion: prevVer,
    toVersion: targetVer,
  };
}

/**
 * 基于世界书条数、正则条数与脚本清单计算确定性 FNV-1a 资产指纹，
 * 解决部分扩展内置卡 character_version 为空串时无法感知版本升级的问题。
 */
export function computeCardAssetFingerprint(cardMeta) {
  const wbCount = Number(cardMeta?.worldbookCount ?? 0);
  const rxCount = Number(cardMeta?.regexCount ?? 0);
  const scripts = Array.isArray(cardMeta?.scripts) ? cardMeta.scripts : [];
  const scriptSig = scripts
    .map((s) => [
      String(s?.id ?? ''),
      String(s?.name ?? ''),
      String(s?.file ?? ''),
      Number(s?.sizeBytes ?? 0),
      s?.enabled !== false ? '1' : '0',
    ].join('|'))
    .join(';');
  const raw = `wb=${wbCount};rx=${rxCount};sc=${scriptSig}`;
  let hash = 0x811c9dc5;
  for (let i = 0; i < raw.length; i++) {
    hash ^= raw.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193) >>> 0;
  }
  return `fp:${hash.toString(16).padStart(8, '0')}`;
}

/**
 * 扩展内置卡（6 套 `card:<cardId>:` 命名空间）版本/资产指纹迁移：
 * - 首次打标（!prevVer）：仅安全写入版本/指纹标记，绝不清理现有用户的世界书状态或自定义配置；
 * - 版本/指纹实际变更：严格按 `card:<cardId>:` 前缀隔离清理过期缓存，智能保留用户/工坊脚本、内置脚本的用户 data 与用户自定义正则。
 */
export async function migrateExtraBuiltinCardDataIfNeeded(
  store = kvStore,
  extraCardMeta = null,
  options = {}
) {
  const cardId = String(extraCardMeta?.cardId || '').trim();
  if (!store || !cardId || cardId === DEFAULT_CARD_ID) {
    return {
      migrated: false,
      stamped: false,
      cardId: cardId || null,
      fromVersion: null,
      toVersion: null,
      removedCount: 0,
      removedKeys: [],
    };
  }
  const prefix = getCardStoragePrefix(cardId);
  if (!prefix) {
    return {
      migrated: false,
      stamped: false,
      cardId,
      fromVersion: null,
      toVersion: null,
      removedCount: 0,
      removedKeys: [],
    };
  }

  const {
    regexNames = [],
    localStorageRef = (typeof localStorage !== 'undefined' ? localStorage : null),
  } = options || {};

  const targetVer = String(extraCardMeta?.character_version || '').trim() || computeCardAssetFingerprint(extraCardMeta);
  const versionKey = `${prefix}${BUILTIN_CARD_VERSION_KEY}`;
  const prevVer = store.getSync(versionKey, null);

  if (prevVer === targetVer) {
    return {
      migrated: false,
      stamped: false,
      cardId,
      fromVersion: prevVer,
      toVersion: targetVer,
      removedCount: 0,
      removedKeys: [],
    };
  }

  // 首次打标：仅记录当前版本/指纹，不清理任何现有用户数据
  if (!prevVer) {
    store.set(versionKey, targetVer);
    if (typeof store.flushPending === 'function') {
      try { store.flushPending(); } catch (_) {}
    }
    return {
      migrated: false,
      stamped: true,
      cardId,
      fromVersion: null,
      toVersion: targetVer,
      removedCount: 0,
      removedKeys: [],
    };
  }

  const removedKeys = [];
  const hasKey = (k) => store.getSync(k, undefined) !== undefined;

  for (const k of BUILTIN_UPGRADE_EXACT_KEYS) {
    const pk = `${prefix}${k}`;
    const existed = hasKey(pk);
    store.remove(pk);
    if (existed) removedKeys.push(pk);
    if (localStorageRef) {
      try {
        if (localStorageRef.getItem(pk) !== null) {
          localStorageRef.removeItem(pk);
          if (!existed) removedKeys.push(`ls:${pk}`);
        }
      } catch (_) {}
    }
  }

  // 智能裁剪脚本树：保留用户/工坊自定义脚本及内置脚本的用户 data
  const treesKey = `${prefix}dl_app_script_trees_v2`;
  const builtinScripts = Array.isArray(extraCardMeta?.scripts) ? extraCardMeta.scripts : [];
  const builtinScriptNames = new Set(
    builtinScripts.map((s) => String(s?.name || '').trim()).filter(Boolean)
  );
  const builtinScriptIds = new Set(
    builtinScripts.map((s) => String(s?.id || '').trim()).filter(Boolean)
  );
  const oldBuiltinDataByName = new Map();
  const isOldBuiltinScriptNode = (node) => {
    if (!node || typeof node !== 'object' || node.type === 'folder') return false;
    const id = String(node.id || '').trim();
    const name = String(node.name || '').trim();
    if (/^script_\d+$/.test(id)) return true;
    if (id && builtinScriptIds.has(id)) return true;
    if (builtinScriptNames.size > 0 && builtinScriptNames.has(name)) return true;
    return false;
  };
  const filterCustomTreeNodes = (nodes) => {
    const out = [];
    for (const n of Array.isArray(nodes) ? nodes : []) {
      if (!n || typeof n !== 'object') continue;
      if (n.type === 'folder' && Array.isArray(n.scripts)) {
        const sub = filterCustomTreeNodes(n.scripts);
        if (sub.length > 0) out.push({ ...n, scripts: sub });
      } else if (!isOldBuiltinScriptNode(n)) {
        out.push(n);
      } else if (n.name && n.data && typeof n.data === 'object' && !Array.isArray(n.data) && Object.keys(n.data).length > 0) {
        oldBuiltinDataByName.set(String(n.name).trim(), JSON.parse(JSON.stringify(n.data)));
      }
    }
    return out;
  };
  const existingTrees = store.getSync(treesKey, undefined);
  if (Array.isArray(existingTrees)) {
    const keptCustom = filterCustomTreeNodes(existingTrees);
    if (keptCustom.length > 0 || oldBuiltinDataByName.size > 0) {
      const freshBuiltins = builtinScripts.map((s) => {
        const sname = String(s?.name || '').trim();
        const defData = (s?.data && typeof s.data === 'object' && !Array.isArray(s.data))
          ? JSON.parse(JSON.stringify(s.data))
          : {};
        const prevData = sname ? (oldBuiltinDataByName.get(sname) || {}) : {};
        return {
          type: 'script',
          id: s.id || `script_${s.index}`,
          name: s.name,
          enabled: s.enabled !== false,
          info: s.info || '',
          content: s.content || '',
          button: s.button || { enabled: Boolean((s.buttons || []).length), buttons: s.buttons || [] },
          data: { ...defData, ...prevData },
          export_with: { data: false, button: true },
        };
      });
      store.set(treesKey, [...freshBuiltins, ...keptCustom]);
      removedKeys.push(`${treesKey}:pruned_builtin`);
    } else {
      store.remove(treesKey);
      removedKeys.push(treesKey);
    }
  }

  // 智能裁剪正则列表：仅剔除命中 regexNames 的旧内置正则
  const rxKey = `${prefix}dl_app_tavern_regexes_v2`;
  const builtinRegexNameSet = new Set(
    (Array.isArray(regexNames) ? regexNames : [])
      .map((n) => String(n || '').trim())
      .filter(Boolean)
  );
  const existingRegexes = store.getSync(rxKey, undefined);
  if (Array.isArray(existingRegexes) && builtinRegexNameSet.size > 0) {
    const keptRx = existingRegexes.filter((r) => {
      const n = String(r?.script_name || r?.scriptName || '').trim();
      return !builtinRegexNameSet.has(n);
    });
    if (keptRx.length !== existingRegexes.length) {
      if (keptRx.length > 0) {
        store.set(rxKey, keptRx);
        removedKeys.push(`${rxKey}:pruned_builtin`);
      } else {
        store.remove(rxKey);
        removedKeys.push(rxKey);
      }
    }
  }

  store.set(versionKey, targetVer);
  if (typeof store.flushPending === 'function') {
    try { store.flushPending(); } catch (_) {}
  }

  console.info(
    `[CardUpgrade] 扩展内置卡 ${cardId} 已从 ${prevVer} 升级至 ${targetVer}，已清理 ${removedKeys.length} 项旧内置缓存`
  );
  return {
    migrated: true,
    stamped: false,
    cardId,
    fromVersion: prevVer,
    toVersion: targetVer,
    removedCount: removedKeys.length,
    removedKeys,
  };
}


/**
 * 清理旧版（v1.3.1–v1.3.4）写入 IndexedDB 的 13MB 龙族整包缓存与旧脚本树副本，
 * 切换为与内置斗罗卡一致的静态拆包懒加载架构，同时完整保留用户存档与变量。
 */
export function cleanupLegacyLongzuCache(cardManager) {
  if (!cardManager || !cardManager.store) return false;
  try {
    const rm = (k) => (typeof cardManager.store.remove === 'function' ? cardManager.store.remove(k) : cardManager.store.delete?.(k));
    const CLEAN_VERSION = '2026.11.29.unpacked.1';
    const curVer = cardManager.store.getSync(BUNDLED_LONGZU_SEED_KEY, '');
    let cleaned = false;
    const legacyPayloadKey = CARD_PAYLOAD_PREFIX + BUNDLED_LONGZU_CARD_ID;
    if (cardManager.store.getSync(legacyPayloadKey, null) !== null) {
      rm(legacyPayloadKey);
      cleaned = true;
    }
    const reg = cardManager.listCustomCards();
    if (reg.some((c) => c && c.cardId === BUNDLED_LONGZU_CARD_ID)) {
      cardManager.store.set(CARDS_REGISTRY_KEY, reg.filter((c) => c && c.cardId !== BUNDLED_LONGZU_CARD_ID));
      cleaned = true;
    }
    if (curVer !== CLEAN_VERSION) {
      const treesKey = `${getCardStoragePrefix(BUNDLED_LONGZU_CARD_ID)}dl_app_script_trees_v2`;
      if (cardManager.store.getSync(treesKey, null) !== null) {
        rm(treesKey);
        cleaned = true;
      }
      cardManager.store.set(BUNDLED_LONGZU_SEED_KEY, CLEAN_VERSION);
    }
    return cleaned;
  } catch (err) {
    console.warn('[CardManager] cleanupLegacyLongzuCache failed:', err);
    return false;
  }
}
