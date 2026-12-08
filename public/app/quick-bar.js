/**
 * 顶部脚本快捷按钮栏、「按钮开关」弹窗与「楼层设置」弹窗模块
 */
import {
  getSendRecentFloorsSetting,
  setSendRecentFloorsSetting,
} from '../core/prompt-pipeline.js?v=1.0.0';

const SCRIPT_BAR_STORAGE_KEY = 'dl_app_show_script_bar';

export function initQuickBar({
  runtime,
  cardMeta,
  bus,
  chatRenderer,
  preferredBuiltinOrder = [],
}) {
  // 顶部横幅内的脚本快捷按钮栏 + 独立显示开关
  const btnBar = document.getElementById('script-buttons-bar');
  const toggleScriptsBtn = document.getElementById('btn-toggle-scripts');
  let showScriptBar = localStorage.getItem(SCRIPT_BAR_STORAGE_KEY) !== 'false';

  const applyScriptBarVisibility = () => {
    btnBar?.classList.toggle('dl-hidden', !showScriptBar);
    if (toggleScriptsBtn) {
      toggleScriptsBtn.setAttribute('aria-expanded', showScriptBar ? 'true' : 'false');
      toggleScriptsBtn.textContent = showScriptBar ? '快捷栏 ▾' : '快捷栏 ▸';
      toggleScriptsBtn.classList.toggle('dl-btn-active', showScriptBar);
    }
  };
  applyScriptBarVisibility();
  toggleScriptsBtn?.addEventListener('click', () => {
    showScriptBar = !showScriptBar;
    try {
      localStorage.setItem(SCRIPT_BAR_STORAGE_KEY, showScriptBar ? 'true' : 'false');
    } catch (_) {}
    applyScriptBarVisibility();
  });

  const HIDDEN_SCRIPT_BTNS_KEY = 'dl_app_hidden_script_btns';
  const loadHiddenScriptBtns = () => {
    try {
      const arr = JSON.parse(localStorage.getItem(HIDDEN_SCRIPT_BTNS_KEY) || '[]');
      return new Set(Array.isArray(arr) ? arr.map(String) : []);
    } catch (_) {
      return new Set();
    }
  };
  const saveHiddenScriptBtns = (set) => {
    try {
      localStorage.setItem(HIDDEN_SCRIPT_BTNS_KEY, JSON.stringify(Array.from(set)));
    } catch (_) {}
  };

  const openSendFloorsModal = () => {
    const modal = document.getElementById('send-floors-modal');
    const inp = document.getElementById('sf-input');
    const vfInp = document.getElementById('vf-input');
    if (!modal || !inp) return;
    const curSend = getSendRecentFloorsSetting();
    const curVis = chatRenderer.getVisibleFloorsSetting();
    inp.value = String(curSend);
    if (vfInp) vfInp.value = String(curVis);

    const syncSendActive = (val) => {
      modal.querySelectorAll('[data-sf-val]').forEach((b) => {
        b.classList.toggle('dl-btn-primary', Number(b.dataset.sfVal) === Number(val));
      });
    };
    const syncVisActive = (val) => {
      modal.querySelectorAll('[data-vf-val]').forEach((b) => {
        b.classList.toggle('dl-btn-primary', Number(b.dataset.vfVal) === Number(val));
      });
    };
    syncSendActive(curSend);
    syncVisActive(curVis);
    modal.querySelectorAll('[data-sf-val]').forEach((b) => {
      b.onclick = () => {
        inp.value = b.dataset.sfVal;
        syncSendActive(inp.value);
      };
    });
    modal.querySelectorAll('[data-vf-val]').forEach((b) => {
      b.onclick = () => {
        if (vfInp) vfInp.value = b.dataset.vfVal;
        syncVisActive(b.dataset.vfVal);
      };
    });
    inp.oninput = () => syncSendActive(inp.value);
    if (vfInp) vfInp.oninput = () => syncVisActive(vfInp.value);

    const closeFn = () => modal.classList.add('dl-hidden');
    document.getElementById('btn-sf-close').onclick = closeFn;
    document.getElementById('btn-sf-cancel').onclick = closeFn;
    document.getElementById('btn-sf-save').onclick = async () => {
      const savedSend = setSendRecentFloorsSetting(inp.value);
      const savedVis = vfInp ? chatRenderer.setVisibleFloorsSetting(vfInp.value) : chatRenderer.getVisibleFloorsSetting();
      const visChanged = savedVis !== curVis || chatRenderer.getVisibleFloorLimit() !== savedVis;
      chatRenderer.setVisibleFloorLimit(savedVis);
      closeFn();
      renderScriptButtons();
      if (visChanged) {
        await chatRenderer.renderAllMessages({ scrollBottom: true, emitMoreLoaded: true });
      }
      const sendTxt = savedSend === 0 ? '发送全部' : `发送最近 ${savedSend} 层`;
      const visTxt = savedVis === 0 ? '显示全部' : `显示最近 ${savedVis} 层`;
      window.toastr.success(`楼层设置已保存：${sendTxt} / ${visTxt}`);
    };
    modal.classList.remove('dl-hidden');
  };

  // 顶栏「创意工坊」独立入口（位于世界书按钮后）
  const workshopBtn = document.getElementById('btn-workshop');
  if (workshopBtn && !workshopBtn.dataset.bound) {
    workshopBtn.dataset.bound = '1';
    workshopBtn.addEventListener('click', () => {
      bus.emit(window.getButtonEvent('创意工坊'));
    });
  }

  const normalizeQuickBtnLabel = (raw) =>
    String(raw || '')
      .replace(/^[\p{Extended_Pictographic}\p{Emoji_Presentation}\p{Symbol}\p{Punctuation}\uFE0E\uFE0F\u200D\s]+/gu, '')
      .replace(/\s+/g, ' ')
      .trim()
      .toLowerCase();

  const collectAllScriptButtons = () => {
    const seen = new Set(['创意工坊']); // 创意工坊已独立放在顶栏，不在快捷栏重复显示
    const seenNormNames = new Set();
    let hasTwintailScriptBtn = false;
    let hasBaibaiScriptBtn = false;
    const markSeenName = (rawName) => {
      const text = String(rawName || '');
      if (text.includes('双马尾插件') || text.includes('流式抗截断')) {
        hasTwintailScriptBtn = true;
      }
      if (text.includes('柏宝书') || text.toLowerCase().includes('baibai-book')) {
        hasBaibaiScriptBtn = true;
      }
      const norm = normalizeQuickBtnLabel(text);
      if (norm) seenNormNames.add(norm);
    };
    const out = [];
    const appBuiltinBtns = [
      { key: '发送层数', name: '楼层设置' },
      { key: '人设', name: '人设', targetId: 'btn-persona' },
      { key: '脚本', name: '脚本', targetId: 'btn-scripts' },
      { key: '正则', name: '正则', targetId: 'btn-regex' },
      { key: '拓展', name: '拓展', targetId: 'btn-extensions' },
    ];
    for (const ab of appBuiltinBtns) {
      seen.add(ab.key);
      markSeenName(ab.name);
      out.push({ scriptName: '应用内置', btn: { name: ab.name, visible: true }, key: ab.key, targetId: ab.targetId || '' });
    }
    const preferredOrder = Array.isArray(preferredBuiltinOrder) ? preferredBuiltinOrder : [];
    for (const name of preferredOrder) {
      seen.add(name);
      markSeenName(name);
      out.push({ scriptName: '角色卡核心', btn: { name, visible: true }, key: name });
    }
    for (const b of cardMeta.buttons || []) {
      if (b && b.visible !== false && b.name && !seen.has(b.name)) {
        seen.add(b.name);
        markSeenName(b.name);
        out.push({ scriptName: '角色卡内置', btn: b, key: b.name });
      }
    }
    for (const [scriptName, btns] of runtime.scriptButtonsMap.entries()) {
      for (const b of btns || []) {
        if (b && b.visible !== false && b.name && !seen.has(b.name)) {
          seen.add(b.name);
          markSeenName(b.name);
          out.push({ scriptName, btn: b, key: b.name });
        }
      }
    }
    // 将原魔杖菜单 (#extensionsMenu) 中由第三方拓展挂载的入口同步到快捷栏（支持按钮开关）
    const wandLabelsLower = new Set();
    const hasBaibaiTopbarBtn = Boolean(document.getElementById('bbs-topbar-button'));
    const extMenu = document.getElementById('extensionsMenu');
    if (extMenu) {
      let extIdx = 0;
      for (const child of Array.from(extMenu.children)) {
        if (!child || child.classList?.contains('dl-wand-empty')) continue;
        if (child.id === 'tt-ext-menu-item' && hasTwintailScriptBtn) continue;
        if (
          (child.id === 'bbs-menu-item' || Boolean(child.querySelector?.('#bbs-menu-item')))
          && (hasBaibaiTopbarBtn || hasBaibaiScriptBtn)
        ) {
          continue;
        }
        const label = String(child.textContent || '').replace(/\s+/g, ' ').trim();
        if (!label) continue;
        const normLabel = normalizeQuickBtnLabel(label);
        if (normLabel && seenNormNames.has(normLabel)) continue;
        const key = `ext:${label}`;
        if (seen.has(key)) continue;
        seen.add(key);
        if (normLabel) seenNormNames.add(normLabel);
        wandLabelsLower.add(label.toLowerCase());
        out.push({
          scriptName: '拓展入口',
          btn: { name: label, visible: true },
          key,
          wandEl: child,
          extIdx: extIdx++,
        });
      }
    }
    // 将仅挂载在 #extensions_settings / #extensions_settings2 抽屉中的无魔杖入口拓展（如 Ny八股去除器）同步到快捷栏
    for (const hostId of ['extensions_settings', 'extensions_settings2']) {
      const settingsHost = document.getElementById(hostId);
      if (!settingsHost) continue;
      const drawers = settingsHost.querySelectorAll(':scope > .inline-drawer, :scope > * > .inline-drawer');
      for (const drawer of Array.from(drawers)) {
        const header = drawer.querySelector(':scope > .inline-drawer-header, .inline-drawer-header');
        const bEl = header?.querySelector('b, strong');
        const label = String((bEl || header)?.textContent || '').replace(/\s+/g, ' ').trim();
        if (!label) continue;
        const lower = label.toLowerCase();
        if (wandLabelsLower.has(lower) || seen.has(label)) continue;
        const key = `extcfg:${label}`;
        if (seen.has(key)) continue;
        seen.add(key);
        out.push({
          scriptName: '拓展设置',
          btn: { name: label, visible: true },
          key,
          extDrawerEl: drawer,
        });
      }
    }
    return out;
  };

  const openScriptBtnFilterModal = () => {
    const modal = document.getElementById('script-btn-filter-modal');
    const listEl = document.getElementById('script-btn-filter-list');
    if (!modal || !listEl) return;
    const allBtns = collectAllScriptButtons();
    const hidden = loadHiddenScriptBtns();

    const renderFilterList = () => {
      listEl.innerHTML = '';
      if (!allBtns.length) {
        const empty = document.createElement('div');
        empty.className = 'dl-log-empty';
        empty.textContent = '当前没有可配置的快捷栏按钮';
        listEl.appendChild(empty);
        return;
      }
      for (const item of allBtns) {
        const row = document.createElement('label');
        row.className = 'dl-btn-filter-item';
        const left = document.createElement('div');
        left.className = 'dl-btn-filter-item-left';
        const cb = document.createElement('input');
        cb.type = 'checkbox';
        cb.checked = !hidden.has(item.key);
        cb.addEventListener('change', () => {
          if (cb.checked) hidden.delete(item.key);
          else hidden.add(item.key);
          saveHiddenScriptBtns(hidden);
          renderScriptButtons();
        });
        const nameSpan = document.createElement('span');
        nameSpan.className = 'dl-btn-filter-item-name';
        nameSpan.textContent = item.btn.name;
        left.append(cb, nameSpan);

        const srcSpan = document.createElement('span');
        srcSpan.className = 'dl-btn-filter-item-src';
        srcSpan.textContent = item.scriptName;
        row.append(left, srcSpan);
        listEl.appendChild(row);
      }
    };

    const allBtn = document.getElementById('btn-sbf-all');
    const noneBtn = document.getElementById('btn-sbf-none');
    const closeBtn = document.getElementById('btn-sbf-close');
    if (allBtn) {
      allBtn.onclick = () => {
        hidden.clear();
        saveHiddenScriptBtns(hidden);
        renderFilterList();
        renderScriptButtons();
      };
    }
    if (noneBtn) {
      noneBtn.onclick = () => {
        for (const item of allBtns) hidden.add(item.key);
        saveHiddenScriptBtns(hidden);
        renderFilterList();
        renderScriptButtons();
      };
    }
    if (closeBtn) {
      closeBtn.onclick = () => modal.classList.add('dl-hidden');
    }

    renderFilterList();
    modal.classList.remove('dl-hidden');
  };

  const renderScriptButtons = () => {
    const bar = document.getElementById('script-buttons-bar');
    if (!bar) return;
    bar.innerHTML = '';
    const allBtns = collectAllScriptButtons();
    const hidden = loadHiddenScriptBtns();

    const cfgBtn = document.createElement('button');
    cfgBtn.type = 'button';
    cfgBtn.className = 'dl-btn dl-script-filter-trigger';
    cfgBtn.textContent = '按钮开关';
    cfgBtn.title = '自定义快捷栏中显示哪些脚本按钮';
    cfgBtn.addEventListener('click', openScriptBtnFilterModal);
    bar.appendChild(cfgBtn);

    for (const item of allBtns) {
      if (hidden.has(item.key)) continue;
      const el = document.createElement('button');
      el.type = 'button';
      el.className = 'dl-btn';
      if (item.key === '发送层数') {
        const n = getSendRecentFloorsSetting();
        const v = chatRenderer.getVisibleFloorsSetting();
        const sTxt = n === 0 ? '全' : String(n);
        const vTxt = v === 0 ? '全' : String(v);
        el.textContent = `楼层:发${sTxt}/显${vTxt}`;
        el.title = '设置发送层数与界面默认显示层数（0 为全部）';
        el.addEventListener('click', openSendFloorsModal);
      } else if (item.targetId) {
        el.textContent = item.btn.name;
        el.title = `打开${item.btn.name}管理`;
        el.addEventListener('click', () => {
          document.getElementById(item.targetId)?.click();
        });
      } else if (item.wandEl) {
        el.textContent = item.btn.name;
        el.title = `拓展入口 · ${item.btn.name}`;
        el.addEventListener('click', () => {
          try {
            // 兼容监听 pointerdown/pointerup 的拓展（如 yuzuki-Memory）以及常规 click 拓展
            const target = item.wandEl.querySelector('.list-group-item, [id$="-menu-item"], button, a') || item.wandEl;
            if (typeof PointerEvent === 'function') {
              const opts = { bubbles: true, cancelable: true, isPrimary: true, pointerId: 1, button: 0, clientX: 0, clientY: 0, pointerType: 'touch' };
              target.dispatchEvent(new PointerEvent('pointerdown', opts));
              target.dispatchEvent(new PointerEvent('pointerup', opts));
            }
            target.click();
          } catch (err) {
            console.warn('[QuickBar] 触发拓展入口失败:', item.btn.name, err);
          }
        });
      } else if (item.extDrawerEl) {
        el.textContent = item.btn.name;
        el.title = `拓展设置 · ${item.btn.name}`;
        el.addEventListener('click', () => {
          window.__dlOpenExtSettingsDrawer?.(item.extDrawerEl);
        });
      } else {
        el.textContent = item.btn.name;
        el.title = `${item.scriptName} · ${item.btn.name}`;
        el.addEventListener('click', () => {
          bus.emit(window.getButtonEvent(item.btn.name));
        });
      }
      bar.appendChild(el);
    }
  };
  renderScriptButtons();
  bus.on('dl_script_buttons_updated', renderScriptButtons);
  // 监听 #extensionsMenu 与 #extensions_settings 变化，第三方拓展动态注入入口或设置抽屉后自动同步到快捷栏
  if (typeof MutationObserver !== 'undefined') {
    let extSyncTimer = null;
    const scheduleSync = () => {
      if (extSyncTimer) clearTimeout(extSyncTimer);
      extSyncTimer = setTimeout(() => renderScriptButtons(), 60);
    };
    const extMenuHost = document.getElementById('extensionsMenu');
    if (extMenuHost) {
      new MutationObserver(scheduleSync).observe(extMenuHost, { childList: true, subtree: true, characterData: true });
    }
    for (const sId of ['extensions_settings', 'extensions_settings2']) {
      const sHost = document.getElementById(sId);
      if (sHost) {
        new MutationObserver(scheduleSync).observe(sHost, { childList: true });
      }
    }
  }

  return {
    renderScriptButtons,
    openSendFloorsModal,
    openScriptBtnFilterModal,
  };
}
