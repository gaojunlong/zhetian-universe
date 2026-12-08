// SillyTavern /scripts/world-info.js ESM 兼容层（完整对齐 ST 1.19.1 与故事神谕 / 柏宝书等插件读写契约）
const ctx = () => window.SillyTavern?.getContext?.() || {};

export const world_info_position = {
  before: 0,
  after: 1,
  ANTop: 2,
  ANBottom: 3,
  atDepth: 4,
  EMTop: 5,
  EMBottom: 6,
  outlet: 7,
};

export const wi_anchor_position = { before: 0, after: 1 };

export const world_info_logic = {
  AND_ANY: 0,
  NOT_ALL: 1,
  NOT_ANY: 2,
  AND_ALL: 3,
};

export const world_info_insertion_strategy = {
  evenly: 0,
  character_first: 1,
  global_first: 2,
};

export let world_info_depth = 2;
export let world_info_include_names = true;
export let world_info_character_strategy = 0;

export const METADATA_KEY = 'world_info';
export const worldInfoCache = new Map();

function _makeDynamicArrayProxy(getter) {
  return new Proxy([], {
    get: (_, k) => {
      const arr = getter() || [];
      const v = arr[k];
      return typeof v === 'function' ? v.bind(arr) : v;
    },
    has: (_, k) => k in (getter() || []),
    ownKeys: () => Reflect.ownKeys(getter() || []),
    getOwnPropertyDescriptor: (_, k) => {
      const arr = getter() || [];
      const d = Reflect.getOwnPropertyDescriptor(arr, k);
      return d ? { ...d, configurable: true } : undefined;
    },
  });
}

export const world_names = _makeDynamicArrayProxy(() => ctx().getWorldInfoNames?.() || []);
export const selected_world_info = _makeDynamicArrayProxy(
  () => window.__dlShim?.worldbook?.getGlobalWorldbookNames?.() || []
);

export const world_info = new Proxy({ charLore: [] }, {
  get(target, prop) {
    if (prop === 'charLore') {
      const c = ctx();
      const fname = c.getCharaFilename?.() || 'default';
      const extraBooks = window.__dlShim?.worldbook?.getCharWorldbookNames?.()?.additional || [];
      return extraBooks.length ? [{ name: fname, extraBooks: [...extraBooks] }] : [];
    }
    return target[prop];
  },
});

export const getSortedEntries = async () => {
  const c = ctx();
  if (typeof c.getSortedWorldInfoEntries === 'function') {
    return c.getSortedWorldInfoEntries();
  }
  const names = c.getWorldInfoNames?.() || [];
  const out = [];
  for (const name of names) {
    try {
      const data = await c.loadWorldInfo?.(name);
      const vals = data?.entries ? Object.values(data.entries) : [];
      for (const e of vals) {
        if (e && typeof e === 'object') out.push({ ...e, world: name });
      }
    } catch (_) {}
  }
  return out.sort((a, b) => Number(a.order ?? 100) - Number(b.order ?? 100));
};

export const checkWorldInfo = (...a) =>
  ctx().checkWorldInfo?.(...a) ?? Promise.resolve({ allActivatedEntries: new Set(), worldInfoBefore: '', worldInfoAfter: '', worldInfoDepth: [], outletEntries: {} });

export const getWorldInfoPrompt = (...a) =>
  ctx().getWorldInfoPrompt?.(...a) ?? Promise.resolve({ worldInfoBefore: '', worldInfoAfter: '', worldInfoString: '', worldInfoDepth: [] });

export const loadWorldInfo = async (name) => {
  const res = await ctx().loadWorldInfo?.(name);
  if (res && name) worldInfoCache.set(name, res);
  return res;
};

export const saveWorldInfo = async (name, data, _immediately = false) => {
  if (name && data) worldInfoCache.set(name, data);
  return ctx().saveWorldInfo?.(name, data);
};

export const createNewWorldInfo = async (name) => {
  await saveWorldInfo(name, { entries: {} }, true);
  return true;
};

export const deleteWorldInfo = async (name) => {
  worldInfoCache.delete(name);
  return Boolean(window.__dlShim?.worldbook?.deleteWorldbook?.(name));
};

export const createWorldInfoEntry = (_name, data) => {
  if (data && !data.entries) data.entries = {};
  const entries = (data && data.entries) || {};
  let maxUid = -1;
  for (const [k, v] of Object.entries(entries)) {
    const kn = Number(k);
    const vn = Number(v?.uid);
    if (Number.isFinite(kn) && kn > maxUid) maxUid = kn;
    if (Number.isFinite(vn) && vn > maxUid) maxUid = vn;
  }
  const uid = maxUid + 1;
  const entry = {
    uid,
    key: [],
    keysecondary: [],
    comment: '',
    content: '',
    constant: false,
    selective: true,
    selectiveLogic: 0,
    order: 100,
    position: 0,
    disable: false,
    excludeRecursion: false,
    preventRecursion: false,
    delayUntilRecursion: false,
    probability: 100,
    useProbability: true,
    depth: 4,
    role: 0,
  };
  if (data && data.entries) data.entries[String(uid)] = entry;
  return entry;
};

export const deleteWorldInfoEntry = async (data, uid, _opts = {}) => {
  if (!data || !data.entries) return false;
  const existed = Object.prototype.hasOwnProperty.call(data.entries, uid) ||
    Object.prototype.hasOwnProperty.call(data.entries, String(uid));
  delete data.entries[uid];
  delete data.entries[String(uid)];
  return existed;
};

export const reloadEditor = (name) => {
  try {
    const c = ctx();
    c.eventSource?.emit?.(c.eventTypes?.WORLDINFO_UPDATED || 'worldinfo_updated', name);
  } catch (_) {}
};

export const updateWorldInfoList = async () => {};
