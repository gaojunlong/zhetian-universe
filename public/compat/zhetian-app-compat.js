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
 * 在 MVU 变量结算时对 主修经文 / 掌握秘术与宝术 做无损同类归并，返回是否发生压缩。
 */
export function compactZhetianStatData(vars) {
  const zj = vars?.stat_data?.主角;
  if (!zj || typeof zj !== 'object') return false;
  let changed = false;
  for (const field of ['主修经文', '掌握秘术与宝术']) {
    if (!Array.isArray(zj[field]) || zj[field].length <= 1) continue;
    const merged = mergeZhetianEntryList(zj[field]);
    if (merged.length !== zj[field].length || merged.some((v, i) => v !== zj[field][i])) {
      zj[field] = merged;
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

  return () => {
    for (const stop of disposers.splice(0)) {
      try { stop(); } catch (_) {}
    }
  };
}
