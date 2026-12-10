/**
 * 斗罗状态栏编辑器 (DLStatusEditor) 宿主级 App 兼容与体验增强层 (v1.0.4)
 * - 当玩家导入最新 App 适配版 (v2.4.4+, appAdaptedVersion >= 4) 时自动退让零重复开销；
 * - 对旧版原版模组 (v1.0.4) 及早期适配副本 (v2.4.1 ~ v2.4.3)：
 *   1) 实时将悬浮球 (#dlse-fab) 还原为原版 18 瓣花边邮戳透明徽章造型，并注入斗罗 15+1 全主题贴合轮廓辉光/描边与内圈镶边；
 *   2) 实时剥离 <summary> 内联 onclick="event.stopPropagation()" 并补齐按钮防折叠委托；
 * - 当玩家直接从「斗罗创意工坊」在线安装原版模组 (v2.4.0 等未带 appAdapted 标记版本) 时，
 *   自动补齐：15+1 全主题高对比实色同步（含 7 套浅色主题与丛雨主题）、快捷栏「状态栏编辑」按钮、
 *   跨角色卡隔离、开局/工坊/小手机/原生弹窗全屏浮层自动隐身、禁用/卸载即刻自清理与软键盘避让。
 */

const SCRIPT_FIXED_ID = 'e5f6a7b8-1c2d-4e3f-9a8b-7c6d5e4f3a21';
const SCRIPT_NAME = '斗罗状态栏编辑器';
const QUICK_BTN_NAME = '状态栏编辑';

export const DLSE_THEME_PALETTES = {
  shouzha: {
    scheme: 'light', bg: '#F2EDE1', bg2: '#EBE4D3', bg3: '#E0D6C0', card: '#F7F3E8', input: '#FCF9F2',
    ink: '#1E1C19', ink2: '#4C473D', ink3: '#6B6558', line: '#C5B9A2', line2: '#8C7E65',
    acc: '#1F4E79', accInk: '#F7F3E8', ok: '#2A6350', bad: '#9A3B33', warn: '#9A6512', r: '6px',
    fabRim: 'rgba(31, 78, 121, .72)', fabGlow: 'rgba(31, 78, 121, .28)', fabHalo: 'rgba(31, 78, 121, .16)', fabRing: 'rgba(31, 78, 121, .72)', fabShadow: 'rgba(30, 28, 25, .26)',
  },
  zhongduan: {
    scheme: 'dark', bg: '#14181B', bg2: '#1B2228', bg3: '#0F1316', card: '#181E23', input: '#101519',
    ink: '#D5DDE2', ink2: '#9BA9B3', ink3: '#7C8A94', line: '#2F3C46', line2: '#4B5C68',
    acc: '#55C7DC', accInk: '#0C1114', ok: '#5FD08A', bad: '#F0767E', warn: '#E2A63F', r: '4px',
    fabRim: 'rgba(85, 199, 220, .82)', fabGlow: 'rgba(85, 199, 220, .46)', fabHalo: 'rgba(85, 199, 220, .24)', fabRing: 'rgba(85, 199, 220, .78)', fabShadow: 'rgba(0, 0, 0, .54)',
  },
  senlin: {
    scheme: 'dark', bg: '#0F1A15', bg2: '#16251E', bg3: '#0A130F', card: '#13211A', input: '#0C1611',
    ink: '#E6E0CF', ink2: '#AAB09A', ink3: '#8A957F', line: '#2B3D31', line2: '#4E6A4B',
    acc: '#6FE3C4', accInk: '#0A130F', ok: '#93CC6E', bad: '#E08A78', warn: '#D9A441', r: '6px',
    fabRim: 'rgba(111, 227, 196, .80)', fabGlow: 'rgba(111, 227, 196, .44)', fabHalo: 'rgba(111, 227, 196, .22)', fabRing: 'rgba(111, 227, 196, .76)', fabShadow: 'rgba(0, 0, 0, .54)',
  },
  hai: {
    scheme: 'dark', bg: '#06232E', bg2: '#0B3140', bg3: '#03131B', card: '#092B38', input: '#051B24',
    ink: '#E6F5F1', ink2: '#9CC1C0', ink3: '#6F9A9C', line: 'rgba(150,228,216,.24)', line2: 'rgba(150,228,216,.42)',
    acc: '#F1CB6C', accInk: '#1A1405', ok: '#58DED3', bad: '#FF957F', warn: '#F1CB6C', r: '10px',
    fabRim: 'rgba(241, 203, 108, .84)', fabGlow: 'rgba(88, 222, 211, .44)', fabHalo: 'rgba(241, 203, 108, .22)', fabRing: 'rgba(241, 203, 108, .80)', fabShadow: 'rgba(2, 16, 24, .58)',
  },
  xing: {
    scheme: 'dark', bg: '#0B0D1C', bg2: '#131731', bg3: '#060811', card: '#101328', input: '#090B18',
    ink: '#E9ECF9', ink2: '#9A9FBE', ink3: '#6C719A', line: 'rgba(176,192,255,.22)', line2: 'rgba(176,192,255,.38)',
    acc: '#FFD08F', accInk: '#1D1405', ok: '#86D7FF', bad: '#FF87A3', warn: '#FFD08F', r: '10px',
    fabRim: 'rgba(255, 208, 143, .84)', fabGlow: 'rgba(134, 215, 255, .44)', fabHalo: 'rgba(176, 192, 255, .24)', fabRing: 'rgba(255, 208, 143, .80)', fabShadow: 'rgba(4, 6, 16, .60)',
  },
  liu: {
    scheme: 'dark', bg: '#1B1726', bg2: '#241E33', bg3: '#100E18', card: '#201B2D', input: '#14111D',
    ink: '#F1EAD9', ink2: '#B3A98F', ink3: '#8A826B', line: 'rgba(214,190,130,.26)', line2: '#7A673E',
    acc: '#E3B04B', accInk: '#1A1408', ok: '#6FC3E6', bad: '#E06688', warn: '#E3B04B', r: '8px',
    fabRim: 'rgba(227, 176, 75, .84)', fabGlow: 'rgba(227, 176, 75, .44)', fabHalo: 'rgba(227, 176, 75, .22)', fabRing: 'rgba(227, 176, 75, .80)', fabShadow: 'rgba(10, 8, 16, .56)',
  },
  bing: {
    scheme: 'light', bg: '#F3F9FD', bg2: '#E4F1FA', bg3: '#D5E8F5', card: '#FFFFFF', input: '#FFFFFF',
    ink: '#0F2C44', ink2: '#426078', ink3: '#658096', line: 'rgba(26,92,134,.24)', line2: 'rgba(26,92,134,.45)',
    acc: '#5B3EC4', accInk: '#FFFFFF', ok: '#0E8A78', bad: '#C93B62', warn: '#A8741A', r: '10px',
    fabRim: 'rgba(91, 62, 196, .68)', fabGlow: 'rgba(91, 62, 196, .30)', fabHalo: 'rgba(91, 62, 196, .16)', fabRing: 'rgba(91, 62, 196, .68)', fabShadow: 'rgba(15, 44, 68, .24)',
  },
  lei: {
    scheme: 'dark', bg: '#12102A', bg2: '#1B183D', bg3: '#090817', card: '#171434', input: '#0D0B20',
    ink: '#EEF4FF', ink2: '#A6ABCB', ink3: '#7A7FA3', line: 'rgba(170,192,255,.24)', line2: 'rgba(170,192,255,.42)',
    acc: '#E8F24C', accInk: '#0A0912', ok: '#8FE9FF', bad: '#FF5D8A', warn: '#F4C84B', r: '8px',
    fabRim: 'rgba(232, 242, 76, .84)', fabGlow: 'rgba(143, 233, 255, .48)', fabHalo: 'rgba(170, 140, 255, .26)', fabRing: 'rgba(232, 242, 76, .80)', fabShadow: 'rgba(6, 5, 18, .60)',
  },
  sheng: {
    scheme: 'light', bg: '#FFFDF4', bg2: '#F6EED5', bg3: '#EDE0BA', card: '#FFFFFF', input: '#FFFEFA',
    ink: '#2A2110', ink2: '#5E5034', ink3: '#827150', line: 'rgba(150,112,34,.30)', line2: 'rgba(150,112,34,.52)',
    acc: '#9C6D14', accInk: '#FFFDF4', ok: '#2E67B2', bad: '#BA3E55', warn: '#9C620E', r: '10px',
    fabRim: 'rgba(156, 109, 20, .72)', fabGlow: 'rgba(212, 160, 42, .32)', fabHalo: 'rgba(212, 160, 42, .18)', fabRing: 'rgba(156, 109, 20, .72)', fabShadow: 'rgba(42, 33, 16, .24)',
  },
  haishen: {
    scheme: 'dark', bg: '#10283A', bg2: '#173447', bg3: '#0C1F2E', card: '#142F42', input: '#0D2232',
    ink: '#EDF4F2', ink2: '#B9CED3', ink3: '#90ACB6', line: '#325468', line2: '#577D87',
    acc: '#83D9D7', accInk: '#092C33', ok: '#91D7AD', bad: '#F39A8B', warn: '#EAC47E', r: '8px',
    fabRim: 'rgba(131, 217, 215, .82)', fabGlow: 'rgba(131, 217, 215, .46)', fabHalo: 'rgba(131, 217, 215, .24)', fabRing: 'rgba(131, 217, 215, .78)', fabShadow: 'rgba(6, 18, 28, .56)',
  },
  liuli: {
    scheme: 'light', bg: '#F1F5EE', bg2: '#E5EFE7', bg3: '#D7E6DB', card: '#FAFCF9', input: '#FFFFFF',
    ink: '#1E3836', ink2: '#425E58', ink3: '#5A7871', line: '#B2C7BB', line2: '#7D9F91',
    acc: '#18655C', accInk: '#F5FFF9', ok: '#2E6844', bad: '#963E51', warn: '#8A5D1B', r: '8px',
    fabRim: 'rgba(24, 101, 92, .68)', fabGlow: 'rgba(24, 101, 92, .28)', fabHalo: 'rgba(24, 101, 92, .16)', fabRing: 'rgba(24, 101, 92, .68)', fabShadow: 'rgba(30, 56, 54, .24)',
  },
  huangjin: {
    scheme: 'dark', bg: '#241F28', bg2: '#302932', bg3: '#1B171E', card: '#2A242E', input: '#1D1920',
    ink: '#F6E9D6', ink2: '#D4BDAB', ink3: '#B6A18A', line: '#51434A', line2: '#8D7458',
    acc: '#F0C877', accInk: '#30220C', ok: '#A9D29E', bad: '#F89B93', warn: '#E8B05C', r: '6px',
    fabRim: 'rgba(240, 200, 119, .82)', fabGlow: 'rgba(240, 200, 119, .44)', fabHalo: 'rgba(240, 200, 119, .22)', fabRing: 'rgba(240, 200, 119, .78)', fabShadow: 'rgba(16, 12, 18, .56)',
  },
  yuexuan: {
    scheme: 'light', bg: '#F7F0F5', bg2: '#EFE5EE', bg3: '#E5D7E6', card: '#FCF9FB', input: '#FFFFFF',
    ink: '#3A2C42', ink2: '#5E4867', ink3: '#785F7D', line: '#CFBCCF', line2: '#A68AAA',
    acc: '#784975', accInk: '#FFF7FC', ok: '#3D6854', bad: '#974051', warn: '#8A5B28', r: '12px',
    fabRim: 'rgba(120, 73, 117, .68)', fabGlow: 'rgba(120, 73, 117, .28)', fabHalo: 'rgba(120, 73, 117, .16)', fabRing: 'rgba(120, 73, 117, .68)', fabShadow: 'rgba(58, 44, 66, .24)',
  },
  eclipse: {
    scheme: 'dark', bg: '#121011', bg2: '#1D1A1B', bg3: '#0B0A0A', card: '#181516', input: '#0E0D0D',
    ink: '#F2ECE2', ink2: '#CFC5BC', ink3: '#A3978F', line: '#403839', line2: '#75635F',
    acc: '#E4D9C6', accInk: '#1D1916', ok: '#A4C4A9', bad: '#E5A095', warn: '#DFA18A', r: '6px',
    fabRim: 'rgba(228, 217, 198, .80)', fabGlow: 'rgba(223, 161, 138, .42)', fabHalo: 'rgba(223, 161, 138, .22)', fabRing: 'rgba(228, 217, 198, .76)', fabShadow: 'rgba(0, 0, 0, .62)',
  },
  platinum: {
    scheme: 'light', bg: '#FAF8F2', bg2: '#F2EDE2', bg3: '#E7E0D0', card: '#FFFFFF', input: '#FFFFFF',
    ink: '#2E2A23', ink2: '#564D3F', ink3: '#6E6352', line: '#D6CCB8', line2: '#A89268',
    acc: '#796032', accInk: '#FFFDF7', ok: '#3D6854', bad: '#944940', warn: '#8C621E', r: '6px',
    fabRim: 'rgba(121, 96, 50, .72)', fabGlow: 'rgba(168, 146, 104, .32)', fabHalo: 'rgba(168, 146, 104, .18)', fabRing: 'rgba(121, 96, 50, .72)', fabShadow: 'rgba(46, 42, 35, .24)',
  },
  congyu: {
    scheme: 'light', bg: '#F7F5EB', bg2: '#ECEFE2', bg3: '#E0E5D3', card: '#FCFBF5', input: '#FFFFFF',
    ink: '#263B34', ink2: '#4B6257', ink3: '#657C70', line: '#C8D0BB', line2: '#8FA290',
    acc: '#38624E', accInk: '#FFFEF4', ok: '#2F6B50', bad: '#954859', warn: '#8E6424', r: '8px',
    fabRim: 'rgba(56, 98, 78, .68)', fabGlow: 'rgba(56, 98, 78, .28)', fabHalo: 'rgba(56, 98, 78, .16)', fabRing: 'rgba(56, 98, 78, .68)', fabShadow: 'rgba(38, 59, 52, .24)',
  },
};

export function resolveActiveDouluoTheme(doc = globalThis.document, win = globalThis.window) {
  try {
    const root = doc?.getElementById?.('dl-root');
    const rt = root?.getAttribute?.('data-theme');
    if (rt) return rt.trim();
    const ht = doc?.documentElement?.getAttribute?.('data-dl-theme');
    if (ht) return ht.trim();
    const raw = win?.localStorage?.getItem?.('dl_statusbar_v1');
    if (raw) {
      const p = JSON.parse(raw);
      if (p && typeof p.theme === 'string' && p.theme) return p.theme;
    }
  } catch (_) {}
  return 'zhongduan';
}

export function applyDlseThemeTokens(el, themeId) {
  if (!el || !el.style) return;
  const pal = DLSE_THEME_PALETTES[themeId] || DLSE_THEME_PALETTES.zhongduan;
  el.setAttribute('data-dlse-host-scheme', pal.scheme);
  const vars = {
    '--ed-bg': pal.bg,
    '--ed-bg2': pal.bg2,
    '--ed-bg3': pal.bg3,
    '--ed-card': pal.card,
    '--ed-input': pal.input,
    '--ed-ink': pal.ink,
    '--ed-ink2': pal.ink2,
    '--ed-ink3': pal.ink3,
    '--ed-line': pal.line,
    '--ed-line2': pal.line2,
    '--ed-acc': pal.acc,
    '--ed-acc-ink': pal.accInk,
    '--ed-ok': pal.ok,
    '--ed-bad': pal.bad,
    '--ed-warn': pal.warn,
    '--ed-r': pal.r,
    '--ed-fab-rim': pal.fabRim,
    '--ed-fab-glow': pal.fabGlow,
    '--ed-fab-halo': pal.fabHalo,
    '--ed-fab-ring': pal.fabRing,
    '--ed-fab-shadow': pal.fabShadow,
  };
  for (const [k, v] of Object.entries(vars)) el.style.setProperty(k, v);
}

/**
 * 针对未升级到 v2.4.2 的旧版《斗罗状态栏编辑器》(v2.4.0 / v2.4.1) 弹窗实时修复事件冒泡断路：
 * 1) 剥离 <summary> 内部全部 onclick="event.stopPropagation()" 内联属性，恢复向 #dlse-modal 的事件委托冒泡；
 * 2) 在捕获阶段对 <summary> 内 <button> 调用 e.preventDefault()，取消 <details> 默认开合动作且不阻断委托；
 * 3) 绑定内部子树监听，确保 renderBody() 重绘后新插入的折叠栏同样自动剥离阻断属性。
 */
export function healLegacyDlseModalEvents(modalEl) {
  if (!modalEl || typeof modalEl.querySelectorAll !== 'function') return 0;
  let stripped = 0;
  const stripStopProp = (root) => {
    const nodes = root.querySelectorAll?.('[onclick*="stopPropagation"]') || [];
    for (const n of nodes) {
      n.removeAttribute('onclick');
      stripped++;
    }
  };
  stripStopProp(modalEl);

  if (!modalEl.__dlseSummaryBtnHealed && typeof modalEl.addEventListener === 'function') {
    modalEl.__dlseSummaryBtnHealed = true;
    modalEl.addEventListener('click', (e) => {
      const btn = e.target?.closest?.('button');
      if (btn && btn.closest?.('summary')) {
        e.preventDefault();
      }
    }, true);

    if (typeof MutationObserver === 'function') {
      const innerObs = new MutationObserver(() => stripStopProp(modalEl));
      innerObs.observe(modalEl, { childList: true, subtree: true });
      modalEl.__dlseInnerObserver = innerObs;
    }
  }
  return stripped;
}

export function initDlseAppCompat({ runtime, bus } = {}) {
  if (typeof window === 'undefined' || typeof document === 'undefined') return null;

  const isDouluoCard = () => {
    const cid = String(runtime?.cardId || '').trim();
    if (cid) return cid === 'douluo_default';
    const name = String(runtime?.charName || runtime?.cardMeta?.name || '').trim();
    if (name) return /斗罗/.test(name);
    if (document.getElementById('dl-root') || document.getElementById('dl-bar-host')) return true;
    return false;
  };

  const isDlseEnabledInTrees = () => {
    const allTrees = [
      ...(Array.isArray(runtime?.globalScriptTrees) ? runtime.globalScriptTrees : []),
      ...(Array.isArray(runtime?.scriptTrees) ? runtime.scriptTrees : []),
    ];
    if (!allTrees.length) return true;
    let found = false;
    let enabled = false;
    const walk = (list) => {
      for (const n of list || []) {
        if (!n) continue;
        if (n.type === 'folder' && Array.isArray(n.scripts)) { walk(n.scripts); continue; }
        if (n.id === SCRIPT_FIXED_ID || n.name === SCRIPT_NAME) {
          found = true;
          if (n.enabled !== false) enabled = true;
        }
      }
    };
    walk(allTrees);
    return found ? enabled : false;
  };

  const hasBlockingOverlay = () => {
    if (document.getElementById('dlse-modal')) return true;
    if (document.querySelector('.dl-modal:not(.dl-hidden)')) return true;
    const ws = document.querySelector('[data-dl-workshop]');
    if (ws && !ws.hidden && window.getComputedStyle(ws).display !== 'none') return true;
    try { if (window.DLOpening?.isOpen?.()) return true; } catch (_) {}
    const op = document.getElementById('dl-open-ov') || document.querySelector('.dlo-root.dlo-modal, .dlo-saves-mask, [data-dl-open]');
    if (op && !op.hidden && window.getComputedStyle(op).display !== 'none') return true;
    const phHost = document.getElementById('dlph-host');
    const phWrap = phHost?.shadowRoot?.querySelector?.('.ph-wrap[data-open="1"]');
    if (phWrap) return true;
    return false;
  };

  const ensureLegacyQuickButton = () => {
    const ed = window.DLStatusEditor;
    if (!ed || ed.appAdapted) return;
    if (!isDouluoCard() || !isDlseEnabledInTrees()) return;
    if (runtime?.scriptButtonsMap && !runtime.scriptButtonsMap.has(SCRIPT_NAME)) {
      runtime.scriptButtonsMap.set(SCRIPT_NAME, [{ name: QUICK_BTN_NAME, visible: true }]);
      bus?.emit?.('dl_script_buttons_updated');
    }
  };

  const syncLegacyDlseDom = () => {
    const ed = window.DLStatusEditor;
    if (ed && !isDlseEnabledInTrees()) {
      try { window.__DL_STATUS_EDITOR_V1__?.destroy?.(); } catch (_) {}
      try { ed.close?.(); } catch (_) {}
      document.getElementById('dlse-fab')?.remove();
      document.getElementById('dlse-modal')?.remove();
      if (runtime?.scriptButtonsMap?.has(SCRIPT_NAME)) {
        runtime.scriptButtonsMap.delete(SCRIPT_NAME);
        bus?.emit?.('dl_script_buttons_updated');
      }
      return;
    }

    const adaptedVer = Number(ed?.appAdaptedVersion) || 0;
    const modal = document.getElementById('dlse-modal');
    if (modal && adaptedVer < 2) {
      healLegacyDlseModalEvents(modal);
    }

    // 若已加载 v2.4.4+ 原生版，其内部已自带原版花边邮戳悬浮球与 15+1 主题适配，宿主无需重复接管
    if (adaptedVer >= 5) return;

    const fab = document.getElementById('dlse-fab');
    if (!fab && (!modal || ed?.appAdapted)) return;

    const themeId = resolveActiveDouluoTheme(document, window);

    // 对 v2.4.0 原版及 v2.4.1~v2.4.3 早期适配副本，实时还原花边邮戳透明悬浮球并注入 15+1 主题变量
    if (fab) {
      fab.setAttribute('data-dlse-fab-healed', '1');
      fab.removeAttribute('data-idle');
      applyDlseThemeTokens(fab, themeId);
      if (!ed?.appAdapted) {
        const hideFab = !isDouluoCard() || hasBlockingOverlay();
        fab.toggleAttribute('data-dlse-host-hidden', hideFab);
      }
    }

    if (ed?.appAdapted) return;

    ensureLegacyQuickButton();

    if (modal) {
      applyDlseThemeTokens(modal, themeId);
      const vv = window.visualViewport;
      const curH = vv ? Math.round(vv.height) : window.innerHeight;
      if (curH > 0) modal.style.setProperty('--dlse-vvh', `${curH}px`);
    }
  };

  let rafId = 0;
  let obs = null;
  let observersAttached = false;
  let initTimer = null;
  let reconcileTimer = null;

  const scheduleSync = () => {
    if (rafId) return;
    rafId = window.requestAnimationFrame(() => {
      rafId = 0;
      syncLegacyDlseDom();
    });
  };

  const attachObservers = () => {
    if (observersAttached) return;
    observersAttached = true;
    if (typeof MutationObserver === 'function') {
      obs = new MutationObserver(scheduleSync);
      if (document.documentElement) {
        obs.observe(document.documentElement, {
          attributes: true,
          attributeFilter: ['data-dl-theme', 'data-dlc-ended', 'class'],
        });
      }
      if (document.body) {
        obs.observe(document.body, { childList: true, subtree: false });
        document.querySelectorAll('.dl-modal').forEach((m) => {
          obs.observe(m, { attributes: true, attributeFilter: ['class'] });
        });
      }
    }
    if (window.visualViewport) {
      window.visualViewport.addEventListener('resize', scheduleSync, { passive: true });
    }
    window.addEventListener('resize', scheduleSync, { passive: true });
  };

  const detachObservers = () => {
    if (initTimer !== null) {
      clearTimeout(initTimer);
      initTimer = null;
    }
    if (reconcileTimer !== null) {
      clearTimeout(reconcileTimer);
      reconcileTimer = null;
    }
    if (rafId) {
      if (typeof window.cancelAnimationFrame === 'function') {
        window.cancelAnimationFrame(rafId);
      }
      rafId = 0;
    }
    if (!observersAttached) return;
    observersAttached = false;
    if (obs) {
      try { obs.disconnect(); } catch (_) {}
      obs = null;
    }
    if (window.visualViewport) {
      window.visualViewport.removeEventListener('resize', scheduleSync);
    }
    window.removeEventListener('resize', scheduleSync);
  };

  const reconcileCardLifecycle = (delayMs = 0) => {
    if (reconcileTimer !== null) {
      clearTimeout(reconcileTimer);
      reconcileTimer = null;
    }
    if (isDouluoCard()) {
      attachObservers();
      if (delayMs > 0) {
        reconcileTimer = setTimeout(() => {
          reconcileTimer = null;
          if (isDouluoCard()) syncLegacyDlseDom();
        }, delayMs);
      } else {
        syncLegacyDlseDom();
      }
    } else {
      detachObservers();
    }
  };

  if (bus?.on) {
    bus.on(`dl_script_btn:${QUICK_BTN_NAME}`, () => {
      const ed = window.DLStatusEditor;
      if (ed && !ed.appAdapted && typeof ed.open === 'function') {
        ed.open('hero');
      }
    });
    bus.on('dl_scripts_updated', () => reconcileCardLifecycle(30));
    bus.on('chat_id_changed', () => reconcileCardLifecycle(80));
  }

  window.addEventListener('dl-workshop-changed', () => reconcileCardLifecycle(60));

  if (isDouluoCard()) {
    attachObservers();
    initTimer = setTimeout(() => {
      initTimer = null;
      if (isDouluoCard()) syncLegacyDlseDom();
    }, 240);
  }

  return {
    sync: syncLegacyDlseDom,
    attach: attachObservers,
    detach: detachObservers,
    isAttached: () => observersAttached,
  };
}
