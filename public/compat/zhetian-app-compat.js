/**
 * 《遮天宇宙》best 0.95 (builtin_zhetian / ZT* 引擎) 宿主兼容与移动端适配层
 *
 * 职责（严禁修改原卡资产，全部在宿主侧零侵入治理）：
 * 1. ensureZhetianMobilePrefs：
 *    - 在窄屏（innerWidth <= 820）或 Android 容器首次启动且未自定义 `zt_ui_prefs_v1` 时，
 *      预设合法减动效枚举 `{"motion":"reduced"}`（原卡支持 `'full' | 'reduced' | 'off'`），
 *      抑制常驻星尘漂浮与高频光晕重绘，保留用户后续在天枢匣中手动切换的自由。
 * 2. closeTopZhetianLayer：
 *    - 兼容真实浏览器与无 DOM 度量的单测环境，按 5 级视觉层级自顶向下依次关闭《遮天宇宙》浮层：
 *      (1) 神念留影·头像工坊裁剪弹窗 (`#zt-avatar-crop-modal`)
 *      (2) 剧情窗口诊断抽屉 (`dialog.zt-story-diagnostics`)
 *      (3) 五色祭坛开局全屏层及内部确认/存档子层 (`#zt-opening-root.is-open`)
 *      (4) 遮天道卷「天枢匣」子弹窗 (`.zt-tianshu-wrap.zt-open`)
 *      (5) 遮天道卷主展开层 (`#zt-root.zt-layer.zt-open` / `.zt-sb.zt-layer.zt-open`)
 * 3. initZhetianAppCompat：
 *    - 统一初始化窄屏动效预设并返回幂等清理句柄。
 */

export const ZHETIAN_UI_PREFS_KEY = 'zt_ui_prefs_v1';
export const ZHETIAN_MVU_UPDATE_ENDED_EVENT = 'mag_variable_update_ended';
const ZHETIAN_ERA_RE = /^E[0-8]$/;
const ZHETIAN_EXACT_FUEL_RE = /^(?:神源|仙源|封身神源|封身仙源)$/;
const ZHETIAN_PROTECTED_TOKENS = new Set(['八禁', '神禁', '偶入神禁', '驻足神禁']);
export const ZHETIAN_MAX_RUMORS = 10;
export const ZHETIAN_MAX_MAILS = 20;
export const ZHETIAN_MAX_RIPPLES = 12;
const ZHETIAN_EMPTY_INJURY_RE = /^(?:无|暂无|暂无道伤|无道伤|无负面状态|暂无负面状态|已痊愈|已恢复|已消除|正常|健康|none|null|—|-)$/i;
const ZHETIAN_DELETED_CAST_KEY = 'zt_compat_deleted_cast_v1';
const _pendingDeleteConfirm = new Map();
let _selectedBagCategory = '全部';

export const ZHETIAN_BAG_CATEGORIES = Object.freeze([
  '器兵重宝',
  '灵药宝液',
  '经卷玉简',
  '源石灵材',
  '消耗杂项',
]);

/**
 * 按物品名、形态与描述将行囊重宝归类为 5 大修真类别（不改动 stat_data 原数据结构，100% 兼容 ZOD 校验）
 */
export function classifyZhetianBagItem(name, formText = '', descText = '') {
  const n = String(name || '').trim();
  const f = String(formText || '').trim();
  const d = String(descText || '').trim();
  const all = `${n} ${f} ${d}`;

  if (/孤本载体/.test(f) || /经文|古经|残卷|残页|玉简|天书|真解|图谱|石碑|摹本|心得|秘诀|骨书|骨块|榜/.test(n)) {
    return '经卷玉简';
  }
  if (/整株|种子|果实|药液/.test(f) || /不死药|神药|圣药|圣果|丹果|仙丹|丹药|神液|宝液|神浆|神泉|真血|宝血|茶树|茶心|灵草|灵株/.test(n)) {
    return '灵药宝液';
  }
  if (/神源|仙源|封身.*源|异种.*源|源石|源块|源母|仙金|神金|母气|源根|神料|矿石|玄铁|灵材/.test(n)) {
    return '源石灵材';
  }
  if (/整器|残片/.test(f) || /鼎|钟|塔|罐|剑|刀|枪|戟|斧|印|镜|甲|幡|图|镯|琢|瓶|炉|舟|船|棺|箱|骨|兵|器|符/.test(n)) {
    return '器兵重宝';
  }
  if (/消耗品/.test(f) || /丹|液|血|果|药/.test(all)) {
    return /消耗品/.test(f) ? '消耗杂项' : '灵药宝液';
  }
  return '消耗杂项';
}

export function enhanceZhetianBagCategories(rootEl, doc = typeof document !== 'undefined' ? document : null) {
  if (!rootEl || !doc) return false;
  const treasureSec = rootEl.querySelector?.('[data-inner-relic="treasure"]');
  if (!treasureSec) return false;

  const items = Array.from(treasureSec.querySelectorAll?.('.zt-bag-item') || []);
  if (items.length <= 1) return false;

  const sig = items.map((el) => String(el.querySelector?.('b')?.textContent || '').trim()).join('|');
  const existingBar = treasureSec.querySelector?.('.zt-compat-bag-tabs');
  if (existingBar && existingBar.getAttribute?.('data-zt-bag-sig') === sig) {
    return false;
  }
  if (existingBar && typeof existingBar.remove === 'function') {
    existingBar.remove();
  }

  const counts = new Map();
  for (const cat of ZHETIAN_BAG_CATEGORIES) counts.set(cat, 0);

  for (const item of items) {
    const name = String(item.querySelector?.('b')?.textContent || '').trim();
    const rowText = String(item.querySelector?.('.zt-row')?.textContent || '');
    const descText = String(item.querySelector?.('.zt-dim')?.textContent || '');
    const cat = classifyZhetianBagItem(name, rowText, descText);
    item.setAttribute?.('data-zt-bag-cat', cat);
    counts.set(cat, (counts.get(cat) || 0) + 1);

    const row = item.querySelector?.('.zt-row');
    if (row && !row.querySelector?.('.zt-compat-bag-tag')) {
      const tag = doc.createElement('span');
      if (tag.classList?.add) tag.classList.add('zt-compat-bag-tag');
      else tag.className = 'zt-compat-bag-tag';
      tag.textContent = cat;
      row.appendChild(tag);
    }
  }

  const activeCats = ZHETIAN_BAG_CATEGORIES.filter((c) => (counts.get(c) || 0) > 0);
  if (activeCats.length <= 1) return false;
  if (_selectedBagCategory !== '全部' && !activeCats.includes(_selectedBagCategory)) {
    _selectedBagCategory = '全部';
  }

  const bar = doc.createElement('div');
  if (bar.classList?.add) bar.classList.add('zt-compat-bag-tabs');
  else bar.className = 'zt-compat-bag-tabs';
  bar.setAttribute('data-zt-bag-sig', sig);

  const tabBtns = [];
  const applyFilter = (cat) => {
    _selectedBagCategory = cat;
    for (const b of tabBtns) {
      const isOn = b.getAttribute?.('data-cat') === cat;
      if (b.classList?.toggle) b.classList.toggle('is-active', isOn);
      b.setAttribute?.('aria-pressed', isOn ? 'true' : 'false');
    }
    for (const item of items) {
      const itemCat = item.getAttribute?.('data-zt-bag-cat') || '';
      const show = cat === '全部' || itemCat === cat;
      if (item.style) item.style.display = show ? '' : 'none';
      else item.hidden = !show;
    }
  };

  for (const cat of ['全部', ...activeCats]) {
    const cnt = cat === '全部' ? items.length : (counts.get(cat) || 0);
    const btn = doc.createElement('button');
    btn.type = 'button';
    if (btn.classList?.add) btn.classList.add('zt-compat-bag-tab');
    else btn.className = 'zt-compat-bag-tab';
    btn.setAttribute('data-cat', cat);
    btn.textContent = `${cat} ${cnt}`;
    btn.addEventListener('click', (ev) => {
      ev.preventDefault?.();
      ev.stopPropagation?.();
      applyFilter(cat);
    });
    bar.appendChild(btn);
    tabBtns.push(btn);
  }

  const firstItem = items[0];
  const container = firstItem?.parentElement || firstItem?.parentNode || treasureSec;
  if (firstItem && typeof container.insertBefore === 'function') {
    container.insertBefore(bar, firstItem);
  } else {
    container.appendChild(bar);
  }

  applyFilter(_selectedBagCategory);
  return true;
}

function getZhetianChatScopeKey(win) {
  try {
    const ctx = win?.SillyTavern?.getContext?.() || {};
    const raw = (typeof win?.getCurrentChatId === 'function' ? win.getCurrentChatId() : null)
      ?? (typeof ctx.getCurrentChatId === 'function' ? ctx.getCurrentChatId() : null)
      ?? ctx.chatId;
    return raw == null || String(raw).trim() === '' ? '__default__' : String(raw).trim();
  } catch (_) {
    return '__default__';
  }
}

function loadDeletedCastSet(win) {
  try {
    const raw = win?.localStorage?.getItem?.(ZHETIAN_DELETED_CAST_KEY);
    if (!raw) return new Set();
    const map = JSON.parse(raw);
    const key = getZhetianChatScopeKey(win);
    const arr = Array.isArray(map?.[key]) ? map[key] : [];
    return new Set(arr.map((x) => String(x || '').trim()).filter(Boolean));
  } catch (_) {
    return new Set();
  }
}

function recordDeletedCastName(win, name) {
  const n = String(name || '').trim();
  if (!n || !win?.localStorage) return;
  try {
    const raw = win.localStorage.getItem(ZHETIAN_DELETED_CAST_KEY);
    const map = raw ? (JSON.parse(raw) || {}) : {};
    const key = getZhetianChatScopeKey(win);
    const set = new Set(Array.isArray(map[key]) ? map[key] : []);
    set.add(n);
    map[key] = Array.from(set).slice(-120);
    win.localStorage.setItem(ZHETIAN_DELETED_CAST_KEY, JSON.stringify(map));
  } catch (_) {}
}
const ZHETIAN_CHAP_PREFIX_MAP = {
  'Z-C': { era: '遮天', unit: '章' },
  'W-C': { era: '乱古', unit: '章' },
  'S-C': { era: '圣墟', unit: '章' },
  'DL-S': { era: '帝落', unit: '节' },
  'XG-S': { era: '仙古', unit: '节' },
  'SH-S': { era: '神话', unit: '节' },
  'TG-S': { era: '太古', unit: '节' },
  'HG-S': { era: '荒古', unit: '节' },
  'DC-S': { era: '断层', unit: '节' },
};

function parseZhetianEntry(raw) {
  const original = String(raw ?? '').trim();
  if (!original) return null;
  if (ZHETIAN_PROTECTED_TOKENS.has(original)) {
    return { original, wrapped: false, base: original, parts: [], locked: true };
  }
  const wrapped = /^《.+》$/.test(original);
  const inner = wrapped ? original.slice(1, -1).trim() : original;

  // 1) 括号后缀：如 原始真解（初·中） / 斗字秘(大成) / 《原始真解（初·中）》
  const parenMatch = /^([^（(【\s]{2,}?)\s*[（(【]([^）)】]+)[）)】]$/.exec(inner);
  if (parenMatch) {
    const base = parenMatch[1].trim();
    const parts = parenMatch[2].split(/[·•・\/、,，|]+/).map((s) => s.trim()).filter(Boolean);
    if (base.length >= 2 && parts.length > 0) {
      return { original, wrapped, base, parts, locked: false };
    }
  }

  // 2) 分隔符或空格后缀：如 原始真解 初 / 道经·轮海卷 / 原始真解：神引篇 / 鲲鹏宝术-大成
  const delimMatch = /^([^\s·•・:：—\-/（(【]{2,}?)(?:\s*[·•・:：—\-/]\s*|\s+)(.+)$/.exec(inner);
  if (delimMatch) {
    const base = delimMatch[1].trim();
    const tail = delimMatch[2].trim();
    if (base.length >= 2 && tail.length > 0 && tail.length <= 24) {
      const parts = tail.split(/[·•・\/、,，|]+/).map((s) => s.trim()).filter(Boolean);
      if (parts.length > 0) {
        return { original, wrapped, base, parts, locked: false };
      }
    }
  }

  return { original, wrapped, base: inner, parts: [], locked: false };
}

/**
 * 合并《遮天宇宙》同源经文/秘术条目，防止数组因 AI 重复 /- 追加而膨胀：
 * - 例如 ['《原始真解 初》', '《原始真解 中》', '《原始真解 高》'] -> ['《原始真解（初·中·高）》']
 * - 例如 ['道经·轮海卷', '道经·道宫卷'] -> ['道经（轮海卷·道宫卷）']
 * - 单条不改写原样；完全不相关的条目保持独立；保护 八禁/驻足神禁 等原卡检测关键词。
 */
export function mergeZhetianEntryList(list) {
  if (!Array.isArray(list) || list.length <= 1) {
    return Array.isArray(list) ? list.map((x) => String(x ?? '').trim()).filter(Boolean) : [];
  }
  const groups = new Map();
  const order = [];
  for (const raw of list) {
    const parsed = parseZhetianEntry(raw);
    if (!parsed) continue;
    const key = parsed.locked ? `__locked__:${parsed.original}` : parsed.base;
    let g = groups.get(key);
    if (!g) {
      g = {
        base: parsed.base,
        wrapped: parsed.wrapped,
        originals: [],
        parts: [],
        partSet: new Set(),
        locked: parsed.locked,
      };
      groups.set(key, g);
      order.push(key);
    }
    if (parsed.wrapped) g.wrapped = true;
    if (!g.originals.includes(parsed.original)) {
      g.originals.push(parsed.original);
    }
    for (const p of parsed.parts) {
      if (!g.partSet.has(p)) {
        g.partSet.add(p);
        g.parts.push(p);
      }
    }
  }

  const out = [];
  for (const key of order) {
    const g = groups.get(key);
    if (!g) continue;
    if (g.locked || g.originals.length === 1) {
      out.push(g.originals[0]);
      continue;
    }
    if (g.parts.length === 0) {
      out.push(g.wrapped ? `《${g.base}》` : g.base);
      continue;
    }
    const mergedInner = `${g.base}（${g.parts.join('·')}）`;
    out.push(g.wrapped ? `《${mergedInner}》` : mergedInner);
  }
  return out;
}

/**
 * 在 MVU 变量结算时对长局易膨胀字段做无损清理与归并，返回是否发生压缩：
 * 1) 主修经文 / 掌握秘术与宝术：同源分卷/阶段条目自动合并
 * 2) 势力与大世.近期星空与平台传闻：去重并保留最近 10 条
 * 3) 神念传书：去重，超过 20 条时优先保留全部未读传书 + 最近已读传书
 * 4) 因果.酝酿余波：按 id/摘要去重并保留最近 12 条
 */
export function compactZhetianStatData(vars) {
  const sd = vars?.stat_data;
  if (!sd || typeof sd !== 'object') return false;
  let changed = false;

  const zj = sd.主角;
  if (zj && typeof zj === 'object') {
    for (const field of ['主修经文', '掌握秘术与宝术']) {
      if (!Array.isArray(zj[field]) || zj[field].length <= 1) continue;
      const merged = mergeZhetianEntryList(zj[field]);
      if (merged.length !== zj[field].length || merged.some((v, i) => v !== zj[field][i])) {
        zj[field] = merged;
        changed = true;
      }
    }

    // 清理行囊重宝中数量 <= 0 的普通耗尽品（跳过带 itemId 的 25 件唯一重宝，防止干扰唯一重宝对账）
    if (zj.行囊重宝 && typeof zj.行囊重宝 === 'object' && !Array.isArray(zj.行囊重宝)) {
      for (const [k, item] of Object.entries(zj.行囊重宝)) {
        if (!item || typeof item !== 'object') continue;
        const hasUniqueId = String(item.itemId || '').trim().length > 0;
        const qty = Number(item.数量);
        if (!hasUniqueId && Number.isFinite(qty) && qty <= 0) {
          delete zj.行囊重宝[k];
          changed = true;
        }
      }
    }

    // 清洗道伤与负面状态中的占位假词（如 "无" / "暂无道伤" / "已痊愈"）并去重
    const resState = zj.资源状态;
    if (resState && Array.isArray(resState.道伤与负面状态) && resState.道伤与负面状态.length > 0) {
      const rawInj = resState.道伤与负面状态;
      const seenInj = new Set();
      const nextInj = [];
      for (const entry of rawInj) {
        const s = String(entry ?? '').trim();
        if (!s || ZHETIAN_EMPTY_INJURY_RE.test(s) || seenInj.has(s)) continue;
        seenInj.add(s);
        nextInj.push(s);
      }
      if (nextInj.length !== rawInj.length || nextInj.some((v, i) => v !== rawInj[i])) {
        resState.道伤与负面状态 = nextInj;
        changed = true;
      }
    }
  }

  // 近期星空与平台传闻：去重（保留最新）并限制上限 ZHETIAN_MAX_RUMORS
  const sl = sd.势力与大世;
  if (sl && Array.isArray(sl.近期星空与平台传闻) && sl.近期星空与平台传闻.length > 0) {
    const raw = sl.近期星空与平台传闻;
    const seen = new Set();
    const dedupRev = [];
    for (let i = raw.length - 1; i >= 0; i--) {
      const s = String(raw[i] ?? '').trim();
      if (!s || seen.has(s)) continue;
      seen.add(s);
      dedupRev.push(s);
    }
    const nextRumors = dedupRev.reverse().slice(-ZHETIAN_MAX_RUMORS);
    if (nextRumors.length !== raw.length || nextRumors.some((v, i) => v !== raw[i])) {
      sl.近期星空与平台传闻 = nextRumors;
      changed = true;
    }
  }

  // 神念传书：去重，超限时保留全部未读 + 最新已读
  if (Array.isArray(sd.神念传书) && sd.神念传书.length > 0) {
    const rawMails = sd.神念传书;
    const seenMail = new Set();
    const dedupMails = [];
    for (const m of rawMails) {
      if (!m || typeof m !== 'object') continue;
      const sig = `${String(m.发信人 || '').trim()}|${String(m.标题 || '').trim()}|${String(m.内容 || '').trim()}`;
      if (seenMail.has(sig)) continue;
      seenMail.add(sig);
      dedupMails.push(m);
    }
    let nextMails = dedupMails;
    if (dedupMails.length > ZHETIAN_MAX_MAILS) {
      const unreadCount = dedupMails.filter((m) => !m.已读).length;
      let readBudget = Math.max(0, ZHETIAN_MAX_MAILS - unreadCount);
      const keepIdx = new Set();
      for (let i = dedupMails.length - 1; i >= 0; i--) {
        if (!dedupMails[i].已读) {
          keepIdx.add(i);
        } else if (readBudget > 0) {
          keepIdx.add(i);
          readBudget -= 1;
        }
      }
      nextMails = dedupMails.filter((_, i) => keepIdx.has(i));
    }
    if (nextMails.length !== rawMails.length || nextMails.some((v, i) => v !== rawMails[i])) {
      sd.神念传书 = nextMails;
      changed = true;
    }
  }

  // 因果.酝酿余波：按 id/摘要去重并保留最近 ZHETIAN_MAX_RIPPLES 条
  const yg = sd.因果;
  if (yg && Array.isArray(yg.酝酿余波) && yg.酝酿余波.length > 0) {
    const rawRipples = yg.酝酿余波;
    const seenRip = new Set();
    const ripRev = [];
    for (let i = rawRipples.length - 1; i >= 0; i--) {
      const r = rawRipples[i];
      if (!r || typeof r !== 'object') continue;
      const sig = String(r.id || r.摘要 || '').trim();
      if (!sig || seenRip.has(sig)) continue;
      seenRip.add(sig);
      ripRev.push(r);
    }
    const nextRipples = ripRev.reverse().slice(-ZHETIAN_MAX_RIPPLES);
    if (nextRipples.length !== rawRipples.length || nextRipples.some((v, i) => v !== rawRipples[i])) {
      yg.酝酿余波 = nextRipples;
      changed = true;
    }
  }

  return changed;
}

/**
 * 宿主层跨纪元 MVU 放行兼容：
 * - 当 AI 在 <UpdateVariable>/<JSONPatch> 中明确推进纪元（如 E0 帝落 -> E1 仙古）时，
 *   若玩家未提前点「通道 A/B」签发通行票（或刷新页面导致内存通行票丢失、或重演楼层重新解析变量），
 *   或行囊中仅存带前缀/后缀的封源道具（如「太古天命神源母石」「封世仙源液」）未精确命名为「封身仙源」，
 *   自动补齐有效通行票与一次性封源媒介别名，避免 z03.js transferEra 整楼回滚。
 */
export function prepareZhetianCrossEraTransition(vars, before, win = typeof window !== 'undefined' ? window : null) {
  const fromEra = before?.stat_data?.时空?.当前纪元ID;
  const toEra = vars?.stat_data?.时空?.当前纪元ID;
  if (!ZHETIAN_ERA_RE.test(String(fromEra || '')) || !ZHETIAN_ERA_RE.test(String(toEra || ''))) {
    return false;
  }
  if (toEra <= fromEra) return false;

  const mode = String(vars?.stat_data?.主角?.修行?.跨纪元入局方式 || '');
  const kind = mode === '血脉换代传人' ? 'bloodline_heir' : 'seal_cross_era';
  const draftTag = kind === 'bloodline_heir' ? '【薪火换代】' : '【自封仙源】';

  const ctx = win?.SillyTavern?.getContext?.() || {};
  const rawChat = (typeof win?.getCurrentChatId === 'function' ? win.getCurrentChatId() : null)
    ?? (typeof ctx.getCurrentChatId === 'function' ? ctx.getCurrentChatId() : null)
    ?? ctx.chatId;
  const chatId = rawChat == null ? '' : String(rawChat);

  if (win && chatId) {
    const cur = win.__ZT_PASS_TICKET__;
    const now = Date.now();
    const valid = Boolean(
      cur
      && cur.kind === kind
      && cur.chatId === chatId
      && cur.fromEraId === fromEra
      && cur.draftTag === draftTag
      && (cur.armedAt ? (now - cur.armedAt) < 5 * 60000 : (now - (cur.createdAt || 0)) < 30 * 60000)
    );
    if (!valid) {
      win.__ZT_PASS_TICKET__ = {
        kind,
        fromEraId: fromEra,
        chatId,
        draftTag,
        createdAt: now,
        armedAt: now,
        afterMessageId: -1,
      };
    }
  }

  if (kind === 'seal_cross_era' && before?.stat_data?.主角 && typeof before.stat_data.主角 === 'object') {
    if (!before.stat_data.主角.行囊重宝 || typeof before.stat_data.主角.行囊重宝 !== 'object' || Array.isArray(before.stat_data.主角.行囊重宝)) {
      before.stat_data.主角.行囊重宝 = {};
    }
    const bag = before.stat_data.主角.行囊重宝;
    const hasExactFuel = Object.entries(bag).some(([k, item]) => (
      item && typeof item === 'object'
      && ZHETIAN_EXACT_FUEL_RE.test(String(item.名称 || k || ''))
      && Number(item.数量 ?? 0) >= 1
    ));
    if (!hasExactFuel) {
      bag['封身仙源'] = { 名称: '封身仙源', 数量: 1 };
    }
  }

  return true;
}

/**
 * 从 stat_data.人物 中手动删除指定人物（同时清理 活跃档案 / 永久名册 / 交锋名册）
 */
export function removeCharacterFromZhetianStat(statData, targetName) {
  const name = String(targetName ?? '').trim();
  if (!name || !statData || typeof statData !== 'object') {
    return { removed: false, removedActiveKeys: [], removedRosterKeys: [] };
  }
  const rw = statData.人物;
  if (!rw || typeof rw !== 'object') {
    return { removed: false, removedActiveKeys: [], removedRosterKeys: [] };
  }

  const removedActiveKeys = [];
  const removedRosterKeys = [];
  const matchedRoleIds = new Set();

  if (rw.永久名册 && typeof rw.永久名册 === 'object' && !Array.isArray(rw.永久名册)) {
    for (const [key, entry] of Object.entries(rw.永久名册)) {
      const stdName = String(entry?.标准真名 || '').trim();
      const roleId = String(entry?.roleId || key || '').trim();
      const aliases = Array.isArray(entry?.别名列表) ? entry.别名列表.map((x) => String(x || '').trim()) : [];
      if (key === name || stdName === name || roleId === name || aliases.includes(name)) {
        if (roleId) matchedRoleIds.add(roleId);
        if (stdName) matchedRoleIds.add(stdName);
        delete rw.永久名册[key];
        removedRosterKeys.push(key);
      }
    }
  }

  if (rw.活跃档案 && typeof rw.活跃档案 === 'object' && !Array.isArray(rw.活跃档案)) {
    for (const [key, entry] of Object.entries(rw.活跃档案)) {
      const roleId = String(entry?.roleId || '').trim();
      if (key === name || (roleId && (roleId === name || matchedRoleIds.has(roleId))) || matchedRoleIds.has(key)) {
        if (roleId) matchedRoleIds.add(roleId);
        delete rw.活跃档案[key];
        removedActiveKeys.push(key);
      }
    }
  }

  // 若先前活跃档案命中了 roleId，但永久名册未按 name 命中，二次按 roleId 清理永久名册
  if (matchedRoleIds.size > 0 && rw.永久名册 && typeof rw.永久名册 === 'object' && !Array.isArray(rw.永久名册)) {
    for (const [key, entry] of Object.entries(rw.永久名册)) {
      const roleId = String(entry?.roleId || key || '').trim();
      if (matchedRoleIds.has(key) || (roleId && matchedRoleIds.has(roleId))) {
        delete rw.永久名册[key];
        removedRosterKeys.push(key);
      }
    }
  }

  let removedEncounter = false;
  if (Array.isArray(rw.交锋名册)) {
    const beforeLen = rw.交锋名册.length;
    rw.交锋名册 = rw.交锋名册.filter((item) => {
      const s = String(typeof item === 'object' && item ? (item.标准真名 || item.姓名 || item.roleId || '') : item).trim();
      return s !== name && !matchedRoleIds.has(s);
    });
    removedEncounter = rw.交锋名册.length !== beforeLen;
  }

  return {
    removed: removedActiveKeys.length > 0 || removedRosterKeys.length > 0 || removedEncounter,
    removedActiveKeys,
    removedRosterKeys,
  };
}

export async function deleteZhetianRosterCharacter(targetName, win = typeof window !== 'undefined' ? window : null) {
  const name = String(targetName ?? '').trim();
  if (!name || !win) return false;

  const ctx = (() => {
    try { return win.SillyTavern?.getContext?.() || null; } catch (_) { return null; }
  })();
  const chat = Array.isArray(ctx?.chat) ? ctx.chat : [];
  let lastStatMsgIdx = -1;
  for (let i = chat.length - 1; i >= 0; i--) {
    const m = chat[i];
    if (!m) continue;
    const sw = Number.isFinite(m.swipe_id) ? m.swipe_id : 0;
    const vars = m.variables;
    const v = Array.isArray(vars) ? vars[sw] : (vars && typeof vars === 'object' ? (vars[sw] && typeof vars[sw] === 'object' ? vars[sw] : vars) : null);
    if (v && v.stat_data && typeof v.stat_data === 'object' && Object.keys(v.stat_data).length > 0) {
      lastStatMsgIdx = i;
      break;
    }
  }

  const scopes = [{ type: 'message', message_id: 'latest' }];
  if (lastStatMsgIdx >= 0) {
    scopes.push({ type: 'message', message_id: lastStatMsgIdx });
  }
  scopes.push({ type: 'chat' });

  const M = win.Mvu;
  const updFn = win.TavernHelper?.updateVariablesWith || win.updateVariablesWith;
  const getFn = win.TavernHelper?.getVariables || win.getVariables;
  const repFn = win.TavernHelper?.replaceVariables || win.replaceVariables;
  let removedAny = false;
  let latestUpdatedStat = null;

  for (const opt of scopes) {
    let scopeDone = false;
    try {
      if (M && typeof M.getMvuData === 'function' && typeof M.replaceMvuData === 'function') {
        const d = M.getMvuData(opt);
        if (d && d.stat_data && typeof d.stat_data === 'object') {
          const res = removeCharacterFromZhetianStat(d.stat_data, name);
          if (res.removed) {
            await M.replaceMvuData(d, opt);
            removedAny = true;
            scopeDone = true;
            if (!latestUpdatedStat) latestUpdatedStat = d.stat_data;
          }
        }
      }
    } catch (_) {}

    if (!scopeDone) {
      try {
        if (typeof updFn === 'function') {
          let hit = false;
          let snap = null;
          await updFn((v) => {
            if (v && v.stat_data && typeof v.stat_data === 'object') {
              const res = removeCharacterFromZhetianStat(v.stat_data, name);
              if (res.removed) {
                hit = true;
                snap = v.stat_data;
              }
            }
            return v;
          }, opt);
          if (hit) {
            removedAny = true;
            if (!latestUpdatedStat && snap) latestUpdatedStat = snap;
          }
        } else if (typeof getFn === 'function' && typeof repFn === 'function') {
          const cur = getFn(opt);
          if (cur && cur.stat_data && typeof cur.stat_data === 'object') {
            const cloned = JSON.parse(JSON.stringify(cur));
            const res = removeCharacterFromZhetianStat(cloned.stat_data, name);
            if (res.removed) {
              await repFn(cloned, opt);
              removedAny = true;
              if (!latestUpdatedStat) latestUpdatedStat = cloned.stat_data;
            }
          }
        }
      } catch (_) {}
    }
  }

  // 兜底同步清理 chat 数组中最后一条带 stat_data 消息的内存对象，防止 z08.js readLatestStat() 回退读到旧数据
  if (lastStatMsgIdx >= 0 && chat[lastStatMsgIdx]) {
    try {
      const m = chat[lastStatMsgIdx];
      const sw = Number.isFinite(m.swipe_id) ? m.swipe_id : 0;
      const vars = m.variables;
      const v = Array.isArray(vars) ? vars[sw] : (vars && typeof vars === 'object' ? (vars[sw] && typeof vars[sw] === 'object' ? vars[sw] : vars) : null);
      if (v && v.stat_data && typeof v.stat_data === 'object') {
        const res = removeCharacterFromZhetianStat(v.stat_data, name);
        if (res.removed) {
          removedAny = true;
          if (!latestUpdatedStat) latestUpdatedStat = v.stat_data;
          try { await ctx?.saveChat?.(); } catch (_) {}
        }
      }
    } catch (_) {}
  }

  // 记入当前存档的手动隐藏名单：即使该人物在最新楼层说过话，也能阻止 z08.js 以「当楼直同步」临时卡片形式复活
  recordDeletedCastName(win, name);

  try {
    if (latestUpdatedStat) win.ZTStatusBar?.refresh?.(latestUpdatedStat);
    else win.ZTStatusBar?.refresh?.();
  } catch (_) {}

  if (removedAny) {
    try { win.toastr?.success?.(`已从名册删除「${name}」`); } catch (_) {}
  } else {
    try { win.toastr?.success?.(`已从当前群星列表隐藏「${name}」`); } catch (_) {}
  }
  return true;
}

/**
 * 按章节代号（如 Z-C0001 / W-C0012 / DL-S01）在世界书条目中匹配对应章节原文
 */
export function matchZhetianChapterEntry(entries, code) {
  const rawCode = String(code ?? '').trim().toUpperCase();
  if (!rawCode || !Array.isArray(entries)) return null;
  const m = /^([ZWS]-C|(?:DL|XG|SH|TG|HG|DC)-S)0*(\d+)$/.exec(rawCode);
  if (!m) return null;
  const spec = ZHETIAN_CHAP_PREFIX_MAP[m[1]];
  if (!spec) return null;
  const targetNum = Number(m[2]);

  for (const e of entries) {
    if (!e || typeof e !== 'object') continue;
    const title = String(e.name || e.comment || '').trim();
    const em = /^章节·([^·]+)·第0*(\d+)(章|节)(?:\s|$)/.exec(title);
    if (!em) continue;
    if (em[1] === spec.era && Number(em[2]) === targetNum && em[3] === spec.unit) {
      return {
        uid: e.uid ?? e.id ?? null,
        code: rawCode,
        title,
        content: String(e.content || '').trim(),
      };
    }
  }
  return null;
}

export function enhanceZhetianRosterDelete(rootEl, win = typeof window !== 'undefined' ? window : null, doc = typeof document !== 'undefined' ? document : win?.document || null) {
  if (!rootEl || !doc) return 0;
  const debugTab = (() => {
    try { return win?.ZTStatusBar?._debug?.()?.tab || ''; } catch (_) { return ''; }
  })();
  const isCastTab = debugTab === 'cast';
  const deletedSet = loadDeletedCastSet(win);
  const now = Date.now();
  const cards = Array.from(rootEl.querySelectorAll?.('.zt-card') || []);
  let injected = 0;

  for (const card of cards) {
    const chips = card.querySelector?.('.zt-chips');
    const nameBtn = card.querySelector?.('.zt-card-n');
    const nameEl = nameBtn?.querySelector?.('b') || card.querySelector?.('.zt-card-n > b');
    if (!chips || !nameEl) continue;
    const looksLikeRoster = isCastTab
      || Boolean(card.querySelector?.('[aria-label^="更换"]'))
      || Boolean(card.querySelector?.('.zt-favor-wrap'));
    if (!looksLikeRoster) continue;

    const charName = String(nameEl.textContent || '').trim();
    if (!charName) continue;

    // 若该卡片是 z08.js 从最新楼层对话自动合成的「当楼直同步」幽灵卡片，且已被玩家手动删除，则直接隐藏
    const isLiveFallbackCard = String(chips.textContent || '').includes('当楼直同步');
    if (isLiveFallbackCard && deletedSet.has(charName)) {
      if (card.style) card.style.display = 'none';
      else card.hidden = true;
      continue;
    }

    if (chips.querySelector?.('[data-zt-compat-del="1"]')) continue;

    const delBtn = doc.createElement('button');
    delBtn.type = 'button';
    delBtn.className = 'zt-compat-del-btn';
    delBtn.setAttribute('data-zt-compat-del', '1');
    delBtn.setAttribute('aria-label', `删除人物 ${charName}`);
    delBtn.title = `从名册与活跃档案中删除「${charName}」`;

    const pendingUntil = _pendingDeleteConfirm.get(charName) || 0;
    if (pendingUntil > now) {
      delBtn.classList?.add?.('is-confirm');
      delBtn.textContent = '确认删除？';
    } else {
      delBtn.textContent = '删除';
    }

    delBtn.addEventListener('click', async (ev) => {
      ev.preventDefault?.();
      ev.stopPropagation?.();
      const curUntil = _pendingDeleteConfirm.get(charName) || 0;
      if (curUntil <= Date.now()) {
        _pendingDeleteConfirm.set(charName, Date.now() + 5000);
        delBtn.classList?.add?.('is-confirm');
        delBtn.textContent = '确认删除？';
        setTimeout(() => {
          if ((_pendingDeleteConfirm.get(charName) || 0) <= Date.now()) {
            _pendingDeleteConfirm.delete(charName);
            delBtn.classList?.remove?.('is-confirm');
            delBtn.textContent = '删除';
          }
        }, 5100);
        return;
      }
      _pendingDeleteConfirm.delete(charName);
      delBtn.disabled = true;
      delBtn.textContent = '删除中…';
      try {
        await deleteZhetianRosterCharacter(charName, win);
        if (card.style) card.style.display = 'none';
      } finally {
        delBtn.disabled = false;
        delBtn.classList?.remove?.('is-confirm');
        delBtn.textContent = '删除';
      }
    });

    chips.appendChild(delBtn);
    injected += 1;
  }
  return injected;
}

export async function enhanceZhetianStoryWindowPreview(dialogEl, win = typeof window !== 'undefined' ? window : null, doc = typeof document !== 'undefined' ? document : win?.document || null) {
  if (!dialogEl || !doc) return false;
  const chapList = dialogEl.querySelector?.('.ztsw-chaps');
  const chapCard = chapList?.parentElement || chapList?.parentNode || dialogEl.querySelector?.('.ztsw-card');
  if (!chapList || !chapCard) return false;

  const chipEls = Array.from(chapList.querySelectorAll?.('.ztsw-chap') || []);
  const chapters = chipEls.map((chip) => {
    const labelSpan = chip.querySelector?.('[title]') || chip.children?.[0] || null;
    const code = String(labelSpan?.getAttribute?.('title') || labelSpan?.title || '').trim();
    const label = String(labelSpan?.textContent || code).trim();
    const isCur = Boolean(chip.classList?.contains?.('ztsw-chap--cur'));
    return { chip, code, label, isCur };
  }).filter((c) => c.code);

  if (!chapters.length) return false;

  const sig = chapters.map((c) => `${c.code}:${c.isCur ? 1 : 0}`).join('|');
  const existing = chapCard.querySelector?.('.zt-compat-chap-preview');
  if (existing && existing.getAttribute?.('data-zt-preview-sig') === sig) {
    return false;
  }
  if (existing && typeof existing.remove === 'function') {
    existing.remove();
  }

  const addCls = (el, ...clsList) => {
    const flat = clsList.filter(Boolean);
    if (el.classList && typeof el.classList.add === 'function') {
      for (const c of flat) el.classList.add(c);
    } else {
      el.className = flat.join(' ');
    }
  };

  const wrap = doc.createElement('div');
  addCls(wrap, 'zt-compat-chap-preview');
  wrap.setAttribute('data-zt-preview-sig', sig);

  const head = doc.createElement('div');
  addCls(head, 'zt-compat-chap-head');
  const titleEl = doc.createElement('span');
  addCls(titleEl, 'zt-compat-chap-title');
  titleEl.textContent = `当前触发章节预览（共 ${chapters.length} 章）`;
  const toggleAllBtn = doc.createElement('button');
  toggleAllBtn.type = 'button';
  addCls(toggleAllBtn, 'ztsw-btn', 'zt-compat-chap-toggle');
  toggleAllBtn.textContent = '展开全部';
  head.appendChild(titleEl);
  head.appendChild(toggleAllBtn);

  const listWrap = doc.createElement('div');
  addCls(listWrap, 'zt-compat-chap-list');
  const loadingEl = doc.createElement('div');
  addCls(loadingEl, 'zt-compat-chap-loading');
  loadingEl.textContent = '正在读取当前触发章节正文…';
  listWrap.appendChild(loadingEl);

  wrap.appendChild(head);
  wrap.appendChild(listWrap);

  const helpEl = chapCard.querySelector?.('.ztsw-help');
  if (helpEl && typeof chapCard.insertBefore === 'function') {
    chapCard.insertBefore(wrap, helpEl);
  } else {
    chapCard.appendChild(wrap);
  }

  let entries = [];
  try {
    const metricBook = String(dialogEl.querySelector?.('.ztsw-metric-v')?.textContent || '').trim();
    const charBooks = win?.TavernHelper?.getCharWorldbookNames?.('current') || win?.getCharWorldbookNames?.('current') || null;
    const bookName = (metricBook && metricBook !== '未绑定主世界书')
      ? metricBook
      : (charBooks?.primary || '遮天宇宙_best 0.98');
    const getWb = win?.TavernHelper?.getWorldbook || win?.getWorldbook;
    if (typeof getWb === 'function' && bookName) {
      const loaded = await getWb(bookName);
      if (Array.isArray(loaded)) entries = loaded;
    }
  } catch (err) {
    console.warn('[ZhetianCompat] 读取剧情窗口章节预览失败:', err);
  }

  // 若弹窗在异步加载期间已被重绘替换，则放弃写入旧节点
  const wrapParent = wrap.parentElement || wrap.parentNode;
  if (wrapParent && wrapParent !== chapCard) return false;
  if (typeof listWrap.replaceChildren === 'function') listWrap.replaceChildren();
  else while (listWrap.firstChild) listWrap.removeChild(listWrap.firstChild);

  const detailEls = [];
  chapters.forEach((ch, idx) => {
    const matched = matchZhetianChapterEntry(entries, ch.code);
    const details = doc.createElement('details');
    addCls(details, 'zt-compat-chap-item', ch.isCur ? 'is-cur' : '');
    details.setAttribute('data-zt-chap-code', ch.code);
    if (idx === 0 || ch.isCur) details.open = true;

    const summary = doc.createElement('summary');
    addCls(summary, 'zt-compat-chap-sum');
    const tag = doc.createElement('span');
    addCls(tag, 'ztsw-chap-tag');
    tag.textContent = ch.isCur ? '当前' : '预读';
    const nameSpan = doc.createElement('span');
    addCls(nameSpan, 'zt-compat-chap-name');
    nameSpan.textContent = matched?.title || ch.label;
    summary.appendChild(tag);
    summary.appendChild(nameSpan);

    const body = doc.createElement('div');
    addCls(body, 'zt-compat-chap-body');
    body.textContent = matched?.content || '暂未在当前主世界书中匹配到该章节正文。';

    details.appendChild(summary);
    details.appendChild(body);
    listWrap.appendChild(details);
    detailEls.push(details);

    // 点击上方章节胶囊可快速展开对应章节预览
    if (ch.chip && !ch.chip.getAttribute?.('data-zt-chap-bound')) {
      ch.chip.setAttribute?.('data-zt-chap-bound', '1');
      ch.chip.style && (ch.chip.style.cursor = 'pointer');
      ch.chip.addEventListener?.('click', () => {
        details.open = true;
        try { details.scrollIntoView?.({ behavior: 'smooth', block: 'nearest' }); } catch (_) {}
      });
    }
  });

  const syncToggleLabel = () => {
    const allOpen = detailEls.length > 0 && detailEls.every((d) => d.open);
    toggleAllBtn.textContent = allOpen ? '收起全部' : '展开全部';
  };
  syncToggleLabel();
  toggleAllBtn.addEventListener('click', () => {
    const allOpen = detailEls.every((d) => d.open);
    for (const d of detailEls) d.open = !allOpen;
    syncToggleLabel();
  });
  for (const d of detailEls) {
    d.addEventListener?.('toggle', syncToggleLabel);
  }
  return true;
}

function isElementVisible(el, win) {
  if (!el || el.hidden) return false;
  if (el.hasAttribute?.('hidden')) return false;
  if (el.style?.display === 'none' || el.style?.visibility === 'hidden') return false;
  if (win && typeof win.getComputedStyle === 'function') {
    try {
      const cs = win.getComputedStyle(el);
      if (cs && (cs.display === 'none' || cs.visibility === 'hidden')) return false;
    } catch (_) {}
  }
  return true;
}

function dispatchEscapeKey(target, win) {
  if (!target || typeof target.dispatchEvent !== 'function') return false;
  try {
    const EvCtor = win?.KeyboardEvent || globalThis.KeyboardEvent;
    const ev = typeof EvCtor === 'function'
      ? new EvCtor('keydown', { key: 'Escape', code: 'Escape', bubbles: true, cancelable: true })
      : { type: 'keydown', key: 'Escape', code: 'Escape', bubbles: true, stopPropagation() {}, preventDefault() {} };
    target.dispatchEvent(ev);
    return true;
  } catch (_) {
    try {
      target.dispatchEvent({ type: 'keydown', key: 'Escape', code: 'Escape', bubbles: true, stopPropagation() {}, preventDefault() {} });
      return true;
    } catch (_e2) {
      return false;
    }
  }
}

export function isMobileOrNarrowViewport(win = typeof window !== 'undefined' ? window : null) {
  if (!win) return false;
  if (win.DouluoAndroid) return true;
  if (typeof win.innerWidth === 'number' && win.innerWidth > 0 && win.innerWidth <= 820) return true;
  const ua = String(win.navigator?.userAgent || '');
  return /Android|Mobile|iPhone|iPad|HarmonyOS/i.test(ua);
}

export function ensureZhetianMobilePrefs(win = typeof window !== 'undefined' ? window : null) {
  if (!win || !win.localStorage) return false;
  if (!isMobileOrNarrowViewport(win)) return false;
  try {
    const existing = win.localStorage.getItem(ZHETIAN_UI_PREFS_KEY);
    if (existing && existing.trim()) {
      const parsed = JSON.parse(existing);
      if (parsed && typeof parsed === 'object' && ['full', 'reduced', 'off'].includes(parsed.motion)) {
        return false;
      }
    }
    win.localStorage.setItem(ZHETIAN_UI_PREFS_KEY, JSON.stringify({ motion: 'reduced' }));
    return true;
  } catch (_) {
    return false;
  }
}

export function closeTopZhetianLayer(doc = typeof document !== 'undefined' ? document : null) {
  if (!doc) return false;
  const win = doc.defaultView || (typeof window !== 'undefined' ? window : null);

  // 1. 神念留影·头像工坊裁剪弹窗 (#zt-avatar-crop-modal)
  try {
    const avModal = doc.getElementById?.('zt-avatar-crop-modal') || doc.querySelector?.('#zt-avatar-crop-modal');
    if (avModal && isElementVisible(avModal, win)) {
      const closeBtn = avModal.querySelector?.('.zt-avm-close, [data-close], [aria-label*="关闭"]');
      if (closeBtn && typeof closeBtn.click === 'function') {
        closeBtn.click();
      } else if (typeof avModal.remove === 'function') {
        avModal.remove();
      } else {
        avModal.hidden = true;
      }
      return true;
    }
  } catch (_) {}

  // 2. 剧情窗口诊断抽屉 (dialog.zt-story-diagnostics)
  try {
    const diagList = Array.from(doc.querySelectorAll?.('dialog.zt-story-diagnostics, .zt-story-diagnostics') || []);
    for (let i = diagList.length - 1; i >= 0; i--) {
      const dlg = diagList[i];
      if (!dlg) continue;
      const isDialogTag = String(dlg.tagName || '').toUpperCase() === 'DIALOG';
      const isOpen = isDialogTag
        ? Boolean(dlg.open || dlg.hasAttribute?.('open'))
        : isElementVisible(dlg, win);
      if (!isOpen || !isElementVisible(dlg, win)) continue;
      const closeBtn = dlg.querySelector?.('.ztsw-close, [data-close], button[aria-label*="关闭"]');
      if (closeBtn && typeof closeBtn.click === 'function') {
        closeBtn.click();
      } else if (typeof dlg.close === 'function') {
        dlg.close();
      } else if (typeof dlg.removeAttribute === 'function' && isDialogTag) {
        dlg.removeAttribute('open');
        dlg.open = false;
      } else if (typeof dlg.remove === 'function') {
        dlg.remove();
      } else {
        dlg.hidden = true;
      }
      return true;
    }
  } catch (_) {}

  // 3. 五色祭坛开局全屏层 (#zt-opening-root.is-open)：优先关闭内部 .zt-op-layer 子浮层，其次收起主向导/档案层
  try {
    const opRoot = doc.getElementById?.('zt-opening-root') || doc.querySelector?.('#zt-opening-root');
    if (opRoot && opRoot.classList?.contains?.('is-open') && isElementVisible(opRoot, win)) {
      const subLayers = Array.from(opRoot.querySelectorAll?.('.zt-op-layer') || []);
      const topSub = subLayers.length > 0 ? subLayers[subLayers.length - 1] : null;
      if (topSub && isElementVisible(topSub, win)) {
        if (typeof topSub.__cancel === 'function') {
          topSub.__cancel();
          return true;
        }
        const subCancel = topSub.querySelector?.('[data-close], .zt-op-close, button[aria-label*="关闭"]');
        if (subCancel && typeof subCancel.click === 'function') {
          subCancel.click();
          return true;
        }
      }
      const hadOpen = opRoot.classList.contains('is-open');
      dispatchEscapeKey(opRoot, win);
      if (hadOpen && opRoot.classList.contains('is-open')) {
        const dlgClose = opRoot.querySelector?.('.zt-op-dlg [data-close], .zt-op-dlg .zt-op-x, .zt-op-dlg button[aria-label*="关闭"]');
        if (dlgClose && typeof dlgClose.click === 'function') {
          dlgClose.click();
        } else {
          opRoot.classList.remove('is-open');
        }
      }
      return true;
    }
  } catch (_) {}

  // 4. 遮天道卷「天枢匣」子弹窗 (.zt-tianshu-wrap.zt-open)
  try {
    const tianshuWrap = doc.querySelector?.('#zt-root .zt-tianshu-wrap.zt-open, .zt-sb.zt-layer .zt-tianshu-wrap.zt-open, .zt-tianshu-wrap.zt-open');
    if (tianshuWrap && isElementVisible(tianshuWrap, win)) {
      const maskOrClose = tianshuWrap.querySelector?.('.zt-tianshu-x, [data-close], button[aria-label*="关闭"], .zt-tianshu-mask');
      if (maskOrClose && typeof maskOrClose.click === 'function') {
        maskOrClose.click();
      } else {
        tianshuWrap.classList?.remove?.('zt-open');
      }
      return true;
    }
  } catch (_) {}

  // 5. 遮天道卷主展开层 (#zt-root.zt-layer.zt-open / .zt-sb.zt-layer.zt-open)
  try {
    const barLayer = doc.querySelector?.('#zt-root.zt-open, .zt-sb.zt-layer.zt-open');
    if (barLayer && isElementVisible(barLayer, win)) {
      if (typeof win?.ZTStatusBar?.close === 'function') {
        win.ZTStatusBar.close();
      } else {
        const maskOrClose = barLayer.querySelector?.('.zt-head-x:not(.zt-head-tianshu), .zt-mask');
        if (maskOrClose && typeof maskOrClose.click === 'function') {
          maskOrClose.click();
        } else {
          barLayer.classList?.remove?.('zt-open');
        }
      }
      return true;
    }
  } catch (_) {}

  return false;
}

export function initZhetianAppCompat({
  win = typeof window !== 'undefined' ? window : null,
  doc = typeof document !== 'undefined' ? document : win?.document || null,
  bus = null,
} = {}) {
  ensureZhetianMobilePrefs(win);
  const disposers = [];

  const bindQuickButton = (btnName, handler) => {
    const evName = typeof win?.getButtonEvent === 'function'
      ? win.getButtonEvent(btnName)
      : `dl_script_btn:${btnName}`;
    if (bus && typeof bus.on === 'function') {
      const handle = bus.on(evName, handler);
      if (handle && typeof handle.stop === 'function') disposers.push(() => handle.stop());
      else if (typeof bus.off === 'function') disposers.push(() => bus.off(evName, handler));
      return;
    }
    if (typeof win?.eventOn === 'function') {
      const handle = win.eventOn(evName, handler);
      if (handle && typeof handle.stop === 'function') disposers.push(() => handle.stop());
    }
  };

  // 原卡 06_遮天开局.js 声明了「重新开局」按钮但未绑定 getButtonEvent 监听，由宿主层安全桥接至 W.ZTOpening.open('wizard')
  bindQuickButton('重新开局', () => {
    try {
      const opening = win?.ZTOpening;
      if (!opening || typeof opening.open !== 'function') return;
      if (doc && !doc.getElementById?.('zt-opening-style') && typeof opening.mount === 'function' && typeof doc.createElement === 'function') {
        const tmp = doc.createElement('div');
        try {
          opening.mount(tmp, { manual: true });
        } catch (_) {}
        try {
          tmp.remove?.();
        } catch (_) {}
        try {
          opening.rescan?.();
        } catch (_) {}
      }
      opening.open('wizard');
    } catch (err) {
      console.warn('[ZhetianCompat] 触发重新开局失败:', err);
    }
  });

  // 原卡 07_遮天楼层.js 声明了「重绘楼层」按钮但未绑定 getButtonEvent 监听，由宿主层安全桥接至 W.ZTFloor.renderAll()
  bindQuickButton('重绘楼层', () => {
    try {
      const floor = win?.ZTFloor;
      if (!floor || typeof floor.renderAll !== 'function') return;
      floor.renderAll();
      win?.toastr?.info?.('已重新绘制遮天楼层');
    } catch (err) {
      console.warn('[ZhetianCompat] 触发重绘楼层失败:', err);
    }
  });

  // 在 z03.js VARIABLE_UPDATE_ENDED 之前优先介入：
  // 1) 兜底放行合法前向跨纪元（含非精确命名神源/仙源道具与缺失通行票场景）
  // 2) 自动归并 主修经文 / 掌握秘术与宝术 中的同源分卷/进阶重复条目
  if (bus && typeof bus.on === 'function') {
    const crossHandler = (vars, before) => {
      try {
        prepareZhetianCrossEraTransition(vars, before, win);
      } catch (err) {
        console.warn('[ZhetianCompat] 跨纪元 MVU 兼容放行失败:', err);
      }
      try {
        compactZhetianStatData(vars);
      } catch (err) {
        console.warn('[ZhetianCompat] 经文秘术同源归并失败:', err);
      }
    };
    const handle = bus.on(ZHETIAN_MVU_UPDATE_ENDED_EVENT, crossHandler, { first: true });
    if (handle && typeof handle.stop === 'function') disposers.push(() => handle.stop());
    else if (typeof bus.off === 'function') disposers.push(() => bus.off(ZHETIAN_MVU_UPDATE_ENDED_EVENT, crossHandler));
  }

  // 监听道卷名册与剧情窗口 DOM 变化，自动注入「手动删除人物」与「当前触发章节（3章）正文预览」
  const ObserverCtor = win?.MutationObserver || (typeof MutationObserver !== 'undefined' ? MutationObserver : null);
  if (doc?.body && typeof ObserverCtor === 'function') {
    let uiTimer = null;
    const scanUiEnhancements = () => {
      uiTimer = null;
      try {
        const ztRoot = doc.querySelector?.('#zt-root.zt-open, .zt-sb.zt-layer.zt-open');
        if (ztRoot) {
          enhanceZhetianRosterDelete(ztRoot, win, doc);
          enhanceZhetianBagCategories(ztRoot, doc);
        }
      } catch (err) {
        console.warn('[ZhetianCompat] 名册删除/行囊分类注入失败:', err);
      }
      try {
        const swDlg = doc.querySelector?.('dialog.zt-story-diagnostics[open], .zt-story-diagnostics[open]');
        if (swDlg) enhanceZhetianStoryWindowPreview(swDlg, win, doc);
      } catch (err) {
        console.warn('[ZhetianCompat] 剧情窗口章节预览注入失败:', err);
      }
    };
    const scheduleScan = () => {
      if (uiTimer) return;
      uiTimer = setTimeout(scanUiEnhancements, 60);
    };
    const obs = new ObserverCtor(scheduleScan);
    try {
      obs.observe(doc.body, { childList: true, subtree: true, attributes: true, attributeFilter: ['class', 'open'] });
      disposers.push(() => {
        if (uiTimer) clearTimeout(uiTimer);
        obs.disconnect();
      });
    } catch (_) {}
  }

  return () => {
    for (const stop of disposers.splice(0)) {
      try { stop(); } catch (_) {}
    }
  };
}
