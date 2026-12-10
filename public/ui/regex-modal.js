import { collectWorkshopIndexFromGlobalVars } from '../core/workshop-tracker.js?v=1.0.4';

/**
 * 正则管理器 UI（支持管理全部三层正则：全局正则 + 预设正则 + 角色卡/工坊正则）
 * - 支持新建、编辑、一键开关、搜索过滤、上下排序、跨作用域一键移至全局/角色卡、删除、导入/导出 JSON 与实时测试
 * - 适配移动端主从切换布局（.editing），变更后立即清缓存并重渲染当前楼层
 */

function escapeHtml(str) {
  return String(str ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function deepClone(v) {
  return JSON.parse(JSON.stringify(v));
}

function scopeFromTab(tab) {
  if (tab === 'global') return 'global';
  if (tab === 'preset') return 'preset';
  return 'character';
}

function createBlankRegex(scope = 'global') {
  return {
    id: `dl_rx_${scope}_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
    script_name: '新建正则规则',
    enabled: true,
    scope,
    find_regex: '',
    replace_string: '',
    trim_strings: [],
    source: {
      user_input: false,
      ai_output: true,
      slash_command: false,
      world_info: false,
      reasoning: false,
    },
    destination: {
      display: true,
      prompt: false,
    },
    run_on_edit: false,
    substitute_regex: 0,
    min_depth: null,
    max_depth: null,
  };
}

function toSillyTavernRegexJSON(r) {
  const placement = [];
  if (r.source?.user_input) placement.push(1);
  if (r.source?.ai_output) placement.push(2);
  if (r.source?.slash_command) placement.push(3);
  if (r.source?.world_info) placement.push(5);
  if (r.source?.reasoning) placement.push(6);
  const display = Boolean(r.destination?.display);
  const prompt = Boolean(r.destination?.prompt);
  return {
    id: r.id,
    scriptName: r.script_name || '',
    findRegex: r.find_regex || '',
    replaceString: r.replace_string ?? '',
    trimStrings: Array.isArray(r.trim_strings) ? r.trim_strings : [],
    placement: placement.length ? placement : [2],
    disabled: !r.enabled,
    markdownOnly: display && !prompt ? true : (display && prompt ? true : false),
    promptOnly: prompt && !display ? true : (display && prompt ? true : false),
    runOnEdit: Boolean(r.run_on_edit),
    substituteRegex: Number(r.substitute_regex || 0),
    minDepth: r.min_depth ?? null,
    maxDepth: r.max_depth ?? null,
  };
}

function formatBadges(r) {
  const tags = [];
  const d = r.destination || {};
  if (d.display && d.prompt) tags.push('显示+发送');
  else if (d.display) tags.push('仅显示');
  else if (d.prompt) tags.push('仅发送');
  else tags.push('未选目标');

  const s = r.source || {};
  const srcParts = [];
  if (s.ai_output) srcParts.push('AI');
  if (s.user_input) srcParts.push('用户');
  if (s.world_info) srcParts.push('世界书');
  if (s.reasoning) srcParts.push('思维链');
  if (s.slash_command) srcParts.push('命令');
  if (srcParts.length) tags.push(srcParts.join('/'));
  return tags.join(' · ');
}

export function setupRegexManager({ runtime, presetEngine }) {
  const modal = document.getElementById('regex-modal');
  const openBtn = document.getElementById('btn-regex');
  const closeBtn = document.getElementById('btn-regex-close');
  if (!modal || !openBtn) return;

  const tabGlobalBtn = document.getElementById('rx-tab-global');
  const tabPresetBtn = document.getElementById('rx-tab-preset');
  const tabCardBtn = document.getElementById('rx-tab-card');
  const presetMasterRow = document.getElementById('rx-preset-master-row');
  const presetMasterChk = document.getElementById('rx-preset-master-enable');
  const presetNameSpan = document.getElementById('rx-preset-name-label');

  const searchInput = document.getElementById('rx-search');
  const listEl = document.getElementById('rx-list');
  const splitEl = document.getElementById('rx-split');
  const mobileBackBtn = document.getElementById('btn-rx-mobile-back');
  const emptyEl = document.getElementById('rx-editor-empty');
  const editorBody = document.getElementById('rx-editor-body');

  const newBtn = document.getElementById('btn-rx-new');
  const importBtn = document.getElementById('btn-rx-import');
  const importInput = document.getElementById('rx-import-file');
  const exportBtn = document.getElementById('btn-rx-export');
  const resetBtn = document.getElementById('btn-rx-reset');

  const edName = document.getElementById('rx-ed-name');
  const edEnabled = document.getElementById('rx-ed-enabled');
  const edFind = document.getElementById('rx-ed-find');
  const edReplace = document.getElementById('rx-ed-replace');
  const edSrcAi = document.getElementById('rx-ed-src-ai');
  const edSrcUser = document.getElementById('rx-ed-src-user');
  const edSrcWi = document.getElementById('rx-ed-src-wi');
  const edSrcSlash = document.getElementById('rx-ed-src-slash');
  const edSrcReason = document.getElementById('rx-ed-src-reason');
  const edDstDisplay = document.getElementById('rx-ed-dst-display');
  const edDstPrompt = document.getElementById('rx-ed-dst-prompt');
  const edMinDepth = document.getElementById('rx-ed-min-depth');
  const edMaxDepth = document.getElementById('rx-ed-max-depth');
  const edSubMode = document.getElementById('rx-ed-sub-mode');
  const edTrims = document.getElementById('rx-ed-trims');
  const edTestInput = document.getElementById('rx-test-input');
  const edTestOutput = document.getElementById('rx-test-output');
  const testRunBtn = document.getElementById('btn-rx-test-run');
  const saveBtn = document.getElementById('btn-rx-save');
  const deleteBtn = document.getElementById('btn-rx-delete');
  const moveScopeBtn = document.getElementById('btn-rx-move-scope');

  let activeTab = 'global'; // 'global' | 'preset' | 'card'
  const selectedIdByTab = { global: null, preset: null, card: null };

  const getSelectedId = () => selectedIdByTab[activeTab] || null;
  const setSelectedId = (id) => { selectedIdByTab[activeTab] = id || null; };

  const getGlobalList = () => (typeof runtime.getGlobalTavernRegexList === 'function' ? runtime.getGlobalTavernRegexList() : []);
  const getCardList = () => runtime.getTavernRegexList();

  const getPresetList = () => {
    const raw = presetEngine?.inUsePreset?.extensions?.regex_scripts;
    if (!Array.isArray(raw)) return [];
    return raw.map((r, i) => {
      const norm = runtime.normalizeRegexRule(r, 10000 + i);
      norm.scope = 'preset';
      return norm;
    });
  };

  const getCurrentList = () => {
    if (activeTab === 'global') return getGlobalList();
    if (activeTab === 'preset') return getPresetList();
    return getCardList();
  };

  const isBuiltinCardRegex = (rule) => {
    if (!rule) return false;
    const defs = Array.isArray(runtime.defaultRawRegexes) ? runtime.defaultRawRegexes : [];
    return defs.some((d) => (d?.id && d.id === rule.id) || (d?.scriptName && d.scriptName === rule.script_name));
  };

  const saveListForTab = async (tab, nextList) => {
    if (tab === 'global') {
      runtime.setGlobalTavernRegexList?.(nextList);
      return;
    }
    if (tab === 'preset') {
      if (!presetEngine?.inUsePreset) return;
      const preset = deepClone(presetEngine.inUsePreset);
      preset.extensions = preset.extensions || {};
      preset.extensions.regex_scripts = nextList.map(toSillyTavernRegexJSON);
      await presetEngine.replacePreset('in_use', preset);
      runtime.invalidateRegexCache?.();
      runtime.onRenderChat?.();
      return;
    }
    runtime.setTavernRegexList(nextList);
  };

  const saveCurrentList = async (nextList, msg = '') => {
    await saveListForTab(activeTab, nextList);
    updateTabLabels();
    renderList();
    if (msg) window.toastr?.success?.(msg);
  };

  const updateTabLabels = () => {
    const globalCount = getGlobalList().length;
    const presetCount = getPresetList().length;
    const cardCount = getCardList().length;
    if (tabGlobalBtn) {
      tabGlobalBtn.textContent = `全局正则 (${globalCount})`;
      tabGlobalBtn.classList.toggle('active', activeTab === 'global');
    }
    if (tabPresetBtn) {
      tabPresetBtn.textContent = `预设正则 (${presetCount})`;
      tabPresetBtn.classList.toggle('active', activeTab === 'preset');
    }
    if (tabCardBtn) {
      tabCardBtn.textContent = `角色卡/工坊 (${cardCount})`;
      tabCardBtn.classList.toggle('active', activeTab === 'card');
    }
    if (presetMasterRow) {
      presetMasterRow.classList.toggle('dl-hidden', activeTab !== 'preset');
    }
    if (resetBtn) {
      resetBtn.classList.toggle('dl-hidden', activeTab !== 'card');
    }
    if (presetMasterChk && presetEngine) {
      presetMasterChk.checked = Boolean(presetEngine.options?.enablePresetRegex);
    }
    if (presetNameSpan && presetEngine) {
      presetNameSpan.textContent = presetEngine.getLoadedPresetName?.() || '当前预设';
    }
  };

  const updateMoveScopeBtnState = (rule) => {
    if (!moveScopeBtn) return;
    if (!rule) {
      moveScopeBtn.classList.add('dl-hidden');
      return;
    }
    moveScopeBtn.classList.remove('dl-hidden');
    if (activeTab === 'global') {
      moveScopeBtn.textContent = '移至角色卡';
      moveScopeBtn.title = '将该全局正则移入当前角色卡/工坊';
    } else if (activeTab === 'preset') {
      moveScopeBtn.textContent = '复制到全局';
      moveScopeBtn.title = '复制一份独立副本到全局正则（切换预设与角色卡均保留）';
    } else if (isBuiltinCardRegex(rule)) {
      moveScopeBtn.textContent = '复制到全局';
      moveScopeBtn.title = '复制一份副本到全局正则（保留当前角色卡自带规则不被破坏）';
    } else {
      moveScopeBtn.textContent = '移至全局';
      moveScopeBtn.title = '将该通用正则移至全局正则，切换角色卡不再丢失';
    }
  };

  const showEditor = (rule) => {
    if (!rule) {
      setSelectedId(null);
      emptyEl?.classList.remove('dl-hidden');
      editorBody?.classList.add('dl-hidden');
      updateMoveScopeBtnState(null);
      return;
    }
    setSelectedId(rule.id);
    emptyEl?.classList.add('dl-hidden');
    editorBody?.classList.remove('dl-hidden');
    updateMoveScopeBtnState(rule);

    edName.value = rule.script_name || '';
    edEnabled.checked = rule.enabled !== false;
    edFind.value = rule.find_regex || '';
    edReplace.value = rule.replace_string ?? '';

    const src = rule.source || {};
    edSrcAi.checked = Boolean(src.ai_output);
    edSrcUser.checked = Boolean(src.user_input);
    edSrcWi.checked = Boolean(src.world_info);
    edSrcSlash.checked = Boolean(src.slash_command);
    edSrcReason.checked = Boolean(src.reasoning);

    const dst = rule.destination || {};
    edDstDisplay.checked = Boolean(dst.display);
    edDstPrompt.checked = Boolean(dst.prompt);

    edMinDepth.value = rule.min_depth != null && rule.min_depth !== '' ? String(rule.min_depth) : '';
    edMaxDepth.value = rule.max_depth != null && rule.max_depth !== '' ? String(rule.max_depth) : '';
    edSubMode.value = String(Number(rule.substitute_regex || 0));
    edTrims.value = Array.isArray(rule.trim_strings) ? rule.trim_strings.join('\n') : '';
    if (edTestOutput) edTestOutput.value = '';
  };

  const readEditorRule = (baseId) => {
    const minStr = edMinDepth.value.trim();
    const maxStr = edMaxDepth.value.trim();
    const scope = scopeFromTab(activeTab);
    return {
      id: baseId || `dl_rx_${activeTab}_${Date.now()}`,
      script_name: edName.value.trim() || '未命名正则',
      enabled: Boolean(edEnabled.checked),
      scope,
      find_regex: edFind.value,
      replace_string: edReplace.value,
      trim_strings: edTrims.value
        .split(/\r?\n/)
        .map((s) => s.trim())
        .filter(Boolean),
      source: {
        user_input: Boolean(edSrcUser.checked),
        ai_output: Boolean(edSrcAi.checked),
        slash_command: Boolean(edSrcSlash.checked),
        world_info: Boolean(edSrcWi.checked),
        reasoning: Boolean(edSrcReason.checked),
      },
      destination: {
        display: Boolean(edDstDisplay.checked),
        prompt: Boolean(edDstPrompt.checked),
      },
      run_on_edit: false,
      substitute_regex: Number(edSubMode.value || 0),
      min_depth: minStr === '' ? null : Number(minStr),
      max_depth: maxStr === '' ? null : Number(maxStr),
    };
  };

  const renderList = () => {
    const list = getCurrentList();
    const curSelId = getSelectedId();
    const q = (searchInput?.value || '').trim().toLowerCase();
    listEl.innerHTML = '';

    const indexed = list
      .map((r, idx) => ({ r, idx }))
      .filter(({ r }) => {
        if (!q) return true;
        return (
          String(r.script_name || '').toLowerCase().includes(q) ||
          String(r.find_regex || '').toLowerCase().includes(q)
        );
      });

    if (!indexed.length) {
      const emptyMsg = q
        ? '未找到匹配的正则规则'
        : activeTab === 'global'
          ? '暂无全局正则。点击上方「+ 新建 / 导入」添加通用正则，或切到「角色卡/工坊」将已有通用正则一键「移至全局」（换角色卡不丢失）'
          : '暂无正则规则，点击「+ 新建」或「导入」添加';
      listEl.innerHTML = `<div class="dl-wb-hint" style="padding:18px;text-align:center;line-height:1.6;">${emptyMsg}</div>`;
      if (!list.length) showEditor(null);
      return;
    }

    const wsIndex = activeTab === 'card' ? collectWorkshopIndexFromGlobalVars(runtime.globalVars) : null;

    for (const { r, idx } of indexed) {
      const row = document.createElement('div');
      row.className = `dl-rx-row${r.id === curSelId ? ' selected' : ''}${r.enabled ? '' : ' is-disabled'}`;
      const wsInfo = (wsIndex && r.id != null) ? wsIndex.regexes.get(String(r.id)) : null;
      const wsBadge = wsInfo
        ? `<span class="dl-ws-badge" title="来自创意工坊：${escapeHtml(wsInfo.workTitle)}">创意工坊</span>`
        : (activeTab === 'card' && isBuiltinCardRegex(r))
          ? '<span class="dl-ws-badge" style="background:rgba(148,163,184,0.16);color:var(--text,#e5e7eb);border-color:rgba(148,163,184,0.32);">角色卡内置</span>'
          : '';
      row.innerHTML = `
        <input type="checkbox" class="dl-rx-toggle" ${r.enabled ? 'checked' : ''} title="启用/禁用此正则" />
        <div class="dl-rx-row-main">
          <div class="dl-rx-row-title">${escapeHtml(r.script_name || '未命名正则')}${wsBadge}</div>
          <div class="dl-rx-row-meta">${escapeHtml(formatBadges(r))}</div>
        </div>
        <div class="dl-rx-row-ops">
          <button type="button" class="dl-btn dl-btn-sm dl-rx-up" ${idx === 0 ? 'disabled' : ''} title="上移">↑</button>
          <button type="button" class="dl-btn dl-btn-sm dl-rx-down" ${idx === list.length - 1 ? 'disabled' : ''} title="下移">↓</button>
        </div>
      `;

      row.querySelector('.dl-rx-toggle').addEventListener('change', async (ev) => {
        ev.stopPropagation();
        const next = deepClone(getCurrentList());
        if (next[idx]) {
          next[idx].enabled = ev.target.checked;
          if (getSelectedId() === next[idx].id) edEnabled.checked = next[idx].enabled;
          await saveCurrentList(next, `已${next[idx].enabled ? '启用' : '停用'}正则「${next[idx].script_name}」`);
        }
      });

      row.querySelector('.dl-rx-up').addEventListener('click', async (ev) => {
        ev.stopPropagation();
        if (idx <= 0) return;
        const next = deepClone(getCurrentList());
        [next[idx - 1], next[idx]] = [next[idx], next[idx - 1]];
        await saveCurrentList(next);
      });

      row.querySelector('.dl-rx-down').addEventListener('click', async (ev) => {
        ev.stopPropagation();
        if (idx >= list.length - 1) return;
        const next = deepClone(getCurrentList());
        [next[idx], next[idx + 1]] = [next[idx + 1], next[idx]];
        await saveCurrentList(next);
      });

      row.addEventListener('click', (ev) => {
        if (ev.target.closest('input,button')) return;
        showEditor(r);
        renderList();
        splitEl?.classList.add('editing');
      });

      listEl.appendChild(row);
    }
  };

  const switchTab = (tab) => {
    activeTab = tab;
    if (searchInput) searchInput.value = '';
    splitEl?.classList.remove('editing');
    updateTabLabels();
    const list = getCurrentList();
    let sel = getSelectedId();
    if (!sel || !list.some((r) => r.id === sel)) {
      sel = list[0]?.id || null;
      setSelectedId(sel);
    }
    renderList();
    showEditor(list.find((r) => r.id === sel) || null);
  };

  tabGlobalBtn?.addEventListener('click', () => switchTab('global'));
  tabPresetBtn?.addEventListener('click', () => switchTab('preset'));
  tabCardBtn?.addEventListener('click', () => switchTab('card'));

  presetMasterChk?.addEventListener('change', () => {
    if (!presetEngine) return;
    const enabled = Boolean(presetMasterChk.checked);
    presetEngine.saveOptions({ enablePresetRegex: enabled });
    runtime.invalidateRegexCache?.();
    runtime.onRenderChat?.();
    window.toastr?.success?.(enabled ? '已开启预设正则总开关' : '已关闭预设正则总开关');
  });

  searchInput?.addEventListener('input', () => renderList());

  openBtn.addEventListener('click', () => {
    splitEl?.classList.remove('editing');
    updateTabLabels();
    const list = getCurrentList();
    let sel = getSelectedId();
    if (list.length && (!sel || !list.some((r) => r.id === sel))) {
      sel = list[0].id;
      setSelectedId(sel);
    }
    renderList();
    const cur = list.find((r) => r.id === sel) || null;
    showEditor(cur);
    modal.classList.remove('dl-hidden');
  });

  const closeModal = () => modal.classList.add('dl-hidden');
  closeBtn?.addEventListener('click', closeModal);
  modal.addEventListener('click', (e) => {
    if (e.target === modal) closeModal();
  });
  mobileBackBtn?.addEventListener('click', () => splitEl?.classList.remove('editing'));

  newBtn?.addEventListener('click', async () => {
    const next = deepClone(getCurrentList());
    const item = createBlankRegex(scopeFromTab(activeTab));
    next.push(item);
    setSelectedId(item.id);
    await saveCurrentList(next, `已在「${activeTab === 'global' ? '全局正则' : activeTab === 'preset' ? '预设正则' : '角色卡/工坊'}」新建正则规则`);
    showEditor(item);
    splitEl?.classList.add('editing');
  });

  saveBtn?.addEventListener('click', async () => {
    const curSelId = getSelectedId();
    if (!curSelId) return;
    const edited = readEditorRule(curSelId);
    if (edited.find_regex) {
      let pat = edited.find_regex;
      let flags = 'gim';
      if (pat.startsWith('/') && pat.lastIndexOf('/') > 0) {
        const last = pat.lastIndexOf('/');
        flags = pat.slice(last + 1) || 'gim';
        pat = pat.slice(1, last);
      }
      try {
        new RegExp(pat, flags);
      } catch (err) {
        window.toastr?.error?.(`正则表达式语法错误：${err.message}`);
        return;
      }
    }
    const next = deepClone(getCurrentList());
    const idx = next.findIndex((r) => r.id === curSelId);
    if (idx >= 0) next[idx] = edited;
    else next.push(edited);
    await saveCurrentList(next, `已保存正则「${edited.script_name}」并立即生效`);
  });

  deleteBtn?.addEventListener('click', async () => {
    const curSelId = getSelectedId();
    if (!curSelId) return;
    const list = getCurrentList();
    const target = list.find((r) => r.id === curSelId);
    if (!target) return;
    if (!window.confirm(`确定删除正则「${target.script_name}」吗？`)) return;
    const next = list.filter((r) => r.id !== curSelId);
    const nextSel = next[0]?.id || null;
    setSelectedId(nextSel);
    await saveCurrentList(next, `已删除正则「${target.script_name}」`);
    showEditor(next[0] || null);
    splitEl?.classList.remove('editing');
  });

  moveScopeBtn?.addEventListener('click', async () => {
    const curSelId = getSelectedId();
    if (!curSelId) return;
    const srcList = deepClone(getCurrentList());
    const srcIdx = srcList.findIndex((r) => r.id === curSelId);
    if (srcIdx < 0) return;
    const edited = readEditorRule(curSelId);

    if (activeTab === 'global') {
      const cardList = deepClone(getCardList());
      const moved = { ...edited, scope: 'character' };
      if (cardList.some((x) => x.id === moved.id)) {
        moved.id = `dl_rx_char_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
      }
      cardList.push(moved);
      srcList.splice(srcIdx, 1);
      await saveListForTab('card', cardList);
      const nextSel = srcList[0]?.id || null;
      setSelectedId(nextSel);
      selectedIdByTab.card = moved.id;
      await saveCurrentList(srcList, `已将「${moved.script_name}」移至当前角色卡/工坊`);
      showEditor(srcList[0] || null);
      splitEl?.classList.remove('editing');
      return;
    }

    const globalList = deepClone(getGlobalList());
    const copyOnly = activeTab === 'preset' || isBuiltinCardRegex(srcList[srcIdx]);
    const targetRule = {
      ...edited,
      scope: 'global',
      id: (copyOnly || globalList.some((x) => x.id === edited.id))
        ? `dl_rx_global_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`
        : edited.id,
    };
    const existingDupIdx = globalList.findIndex(
      (x) => x.script_name === targetRule.script_name && x.find_regex === targetRule.find_regex
    );
    if (existingDupIdx >= 0) {
      targetRule.id = globalList[existingDupIdx].id;
      globalList[existingDupIdx] = targetRule;
    } else {
      globalList.push(targetRule);
    }
    await saveListForTab('global', globalList);
    selectedIdByTab.global = targetRule.id;

    if (copyOnly) {
      updateTabLabels();
      window.toastr?.success?.(`已复制「${targetRule.script_name}」到全局正则（换角色卡不丢失）`);
      return;
    }

    srcList.splice(srcIdx, 1);
    const nextSel = srcList[0]?.id || null;
    setSelectedId(nextSel);
    await saveCurrentList(srcList, `已将「${targetRule.script_name}」移至全局正则（换角色卡不丢失）`);
    showEditor(srcList[0] || null);
    splitEl?.classList.remove('editing');
  });

  testRunBtn?.addEventListener('click', () => {
    const draft = readEditorRule(getSelectedId() || 'test');
    const sample = edTestInput?.value || '';
    if (!draft.find_regex) {
      edTestOutput.value = sample;
      return;
    }
    try {
      edTestOutput.value = runtime.testSingleRegex(draft, sample);
    } catch (err) {
      edTestOutput.value = `[正则错误] ${err.message}`;
    }
  });

  importBtn?.addEventListener('click', () => importInput?.click());
  importInput?.addEventListener('change', async () => {
    const files = Array.from(importInput.files || []);
    importInput.value = '';
    if (!files.length) return;
    const next = deepClone(getCurrentList());
    const targetScope = scopeFromTab(activeTab);
    let importedCount = 0;
    for (const file of files) {
      try {
        const parsed = JSON.parse(await file.text());
        const items = Array.isArray(parsed)
          ? parsed
          : Array.isArray(parsed?.regex_scripts)
            ? parsed.regex_scripts
            : Array.isArray(parsed?.extensions?.regex_scripts)
              ? parsed.extensions.regex_scripts
              : [parsed];
        for (const raw of items) {
          if (!raw || typeof raw !== 'object') continue;
          const norm = runtime.normalizeRegexRule(raw, next.length + importedCount);
          norm.scope = targetScope;
          if (!norm.id || next.some((x) => x.id === norm.id)) {
            norm.id = `dl_rx_${targetScope}_imp_${Date.now()}_${importedCount}`;
          }
          next.push(norm);
          importedCount++;
        }
      } catch (err) {
        window.toastr?.error?.(`导入 ${file.name} 失败：${err.message}`);
      }
    }
    if (importedCount > 0) {
      const lastId = next[next.length - 1].id;
      setSelectedId(lastId);
      const scopeLabel = activeTab === 'global' ? '全局正则' : activeTab === 'preset' ? '预设正则' : '角色卡/工坊';
      await saveCurrentList(next, `已向「${scopeLabel}」导入 ${importedCount} 条正则规则`);
      showEditor(next[next.length - 1]);
    }
  });

  exportBtn?.addEventListener('click', () => {
    const list = getCurrentList().map(toSillyTavernRegexJSON);
    const blob = new Blob([JSON.stringify(list, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    const prefix = activeTab === 'global' ? 'global' : activeTab === 'preset' ? 'preset' : 'card';
    a.download = `${prefix}-regex-scripts-${Date.now()}.json`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1500);
    window.toastr?.success?.(`已导出 ${list.length} 条正则规则`);
  });

  resetBtn?.addEventListener('click', () => {
    if (!window.confirm('确定将当前角色卡正则恢复为内置默认规则吗？（不会影响「全局正则」与「预设正则」）')) return;
    const defaults = runtime.resetTavernRegexesToDefault();
    setSelectedId(defaults[0]?.id || null);
    updateTabLabels();
    renderList();
    showEditor(defaults[0] || null);
    window.toastr?.success?.(`已恢复 ${defaults.length} 条角色卡默认正则`);
  });
}
