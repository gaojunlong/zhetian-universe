/**
 * 预设管理与提示词编辑弹窗模块（解耦自 app.js）
 */

import { bus, TAVERN_EVENTS } from '../shim/event-bus.js?v=1.0.3';
import { estimateTokens } from '../core/prompt-pipeline.js?v=1.0.3';
import { isPresetPlaceholderPrompt, exportToSillyTavernPreset } from '../shim/preset-engine.js?v=1.0.3';
import { escapeHtml } from '../app/helpers.js?v=1.0.3';

function debounce(fn, wait = 120) {
  let timer = null;
  return (...args) => {
    if (timer) clearTimeout(timer);
    timer = setTimeout(() => fn(...args), wait);
  };
}

function isSectionDividerPrompt(p) {
  if (!p || isPresetPlaceholderPrompt(p)) return false;
  const content = String(p.content || '').trim();
  if (content && !/^\{\{\/\/[\s\S]*\}\}$/.test(content)) return false;
  return /[━─═—💡🌅🌐↓↑■◆★☆【】]/.test(String(p.name || ''));
}


export function setupPresetManager({ presetEngine, runtime, onChatRerender, onBadgeRefresh }) {
  const modal = document.getElementById('preset-modal');
  const selectEl = document.getElementById('pr-select');
  const fileInput = document.getElementById('pr-file-input');
  const summaryHint = document.getElementById('pr-summary-hint');
  const searchInput = document.getElementById('pr-search');
  const filterSelect = document.getElementById('pr-filter');
  const countHint = document.getElementById('pr-count-hint');
  const listEl = document.getElementById('pr-prompt-list');
  const editorEl = document.getElementById('pr-editor-pane');
  const previewList = document.getElementById('pr-preview-list');
  const previewHint = document.getElementById('pr-preview-hint');

  let selectedPromptId = null;

  const switchTab = (tabName) => {
    modal.querySelectorAll('.dl-pr-tab').forEach((btn) => {
      btn.classList.toggle('active', btn.dataset.prTab === tabName);
    });
    document.getElementById('pr-pane-prompts')?.classList.toggle('dl-hidden', tabName !== 'prompts');
    document.getElementById('pr-pane-settings')?.classList.toggle('dl-hidden', tabName !== 'settings');
    document.getElementById('pr-pane-preview')?.classList.toggle('dl-hidden', tabName !== 'preview');
    if (tabName === 'settings') renderSettingsPane();
    if (tabName === 'preview') renderPreviewPane();
  };

  modal.querySelectorAll('.dl-pr-tab').forEach((btn) => {
    btn.addEventListener('click', () => switchTab(btn.dataset.prTab));
  });

  const refreshSelect = () => {
    const names = presetEngine.getPresetNames();
    const active = presetEngine.getLoadedPresetName();
    selectEl.innerHTML = '';
    const stPresetMirror = document.getElementById('settings_preset_openai');
    if (stPresetMirror) stPresetMirror.innerHTML = '';
    for (const n of names) {
      const opt = document.createElement('option');
      opt.value = n;
      opt.textContent = n;
      if (n === active) opt.selected = true;
      selectEl.appendChild(opt);
      if (stPresetMirror) {
        const mOpt = document.createElement('option');
        mOpt.value = n;
        mOpt.textContent = n;
        if (n === active) mOpt.selected = true;
        stPresetMirror.appendChild(mOpt);
      }
    }
    const st = presetEngine.getStats();
    summaryHint.textContent = `已启用 ${st.enabledPrompts}/${st.totalPrompts} 条提示词 · 正则 ${st.activeRegexes} 条`;
    const delBtn = document.getElementById('pr-btn-delete');
    if (delBtn) delBtn.disabled = active === '默认预设';
  };

  const renderPromptEditor = (promptId) => {
    selectedPromptId = promptId;
    const preset = presetEngine.getPreset('in_use');
    const p = preset.prompts.find((x) => x.id === promptId);
    if (!p) {
      editorEl.innerHTML = '<div class="dl-wb-empty">点击左侧任意提示词条目即可查看或编辑</div>';
      return;
    }
    const isMarker = isPresetPlaceholderPrompt(p);
    const isInChat = p.position?.type === 'in_chat';
    document.getElementById('pr-body-split')?.classList.add('mobile-editing');
    editorEl.innerHTML = `
      <button id="pre-mobile-back" type="button" class="dl-btn dl-btn-sm dl-mobile-back-btn">← 返回条目列表</button>
      <label>条目名称 (ID: ${escapeHtml(p.id)})
        <input id="pre-name" type="text" ${isMarker ? 'readonly' : ''} />
      </label>
      <div class="dl-wb-grid">
        <label>启用状态
          <select id="pre-enabled">
            <option value="1">已启用</option>
            <option value="0">已关闭</option>
          </select>
        </label>
        <label>角色 Role
          <select id="pre-role" ${isMarker ? 'disabled' : ''}>
            <option value="system">system</option>
            <option value="user">user</option>
            <option value="assistant">assistant</option>
          </select>
        </label>
        <label>插入方式
          <select id="pre-pos" ${isMarker ? 'disabled' : ''}>
            <option value="relative">相对顺序 (Relative)</option>
            <option value="in_chat">按深度插入聊天 (In-Chat)</option>
          </select>
        </label>
        <label>深度 Depth
          <input id="pre-depth" type="number" min="0" ${isMarker ? 'disabled' : ''} />
        </label>
        <label>顺序 Order
          <input id="pre-order" type="number" ${isMarker ? 'disabled' : ''} />
        </label>
      </div>
      ${
        isMarker
          ? '<div class="dl-wb-empty" style="margin:12px 0;">此条目为酒馆内置占位符（决定世界书/角色卡/聊天记录的插入位置），可在左侧通过 ↑↓ 调整顺序或勾选开关。</div>'
          : `<label style="flex:1;display:flex;flex-direction:column;">提示词正文（支持酒馆宏 {{setvar}} / {{getvar}} / {{trim}} / {{// 注释}} 及 EJS）
              <textarea id="pre-content"></textarea>
            </label>`
      }
      <div class="dl-modal-actions">
        ${isMarker ? '' : '<button id="pre-delete" type="button" class="dl-btn dl-btn-danger">删除条目</button>'}
        <button id="pre-save" type="button" class="dl-btn dl-btn-primary">保存条目</button>
      </div>
    `;
    document.getElementById('pre-name').value = p.name || '';
    document.getElementById('pre-enabled').value = p.enabled ? '1' : '0';
    document.getElementById('pre-role').value = p.role || 'system';
    document.getElementById('pre-pos').value = isInChat ? 'in_chat' : 'relative';
    document.getElementById('pre-depth').value = String(p.position?.depth ?? 4);
    document.getElementById('pre-order').value = String(p.position?.order ?? 100);
    if (!isMarker) {
      document.getElementById('pre-content').value = p.content || '';
    }

    document.getElementById('pre-mobile-back')?.addEventListener('click', () => {
      document.getElementById('pr-body-split')?.classList.remove('mobile-editing');
    });
    document.getElementById('pre-save')?.addEventListener('click', async () => {
      await presetEngine.updatePresetWith('in_use', (cur) => {
        const target = cur.prompts.find((x) => x.id === promptId);
        if (!target) return cur;
        target.enabled = document.getElementById('pre-enabled').value === '1';
        if (!isMarker) {
          target.name = document.getElementById('pre-name').value.trim() || target.id;
          target.role = document.getElementById('pre-role').value;
          const posType = document.getElementById('pre-pos').value;
          target.position = posType === 'in_chat'
            ? {
                type: 'in_chat',
                depth: (() => { const n = Number(document.getElementById('pre-depth').value); return Number.isFinite(n) ? Math.max(0, n) : 0; })(),
                order: (() => { const raw = document.getElementById('pre-order').value.trim(); const n = Number(raw); return raw !== '' && Number.isFinite(n) ? n : 100; })(),
              }
            : { type: 'relative' };
          target.content = document.getElementById('pre-content').value;
        }
        return cur;
      });
      refreshSelect();
      renderPromptList();
      onBadgeRefresh();
      window.toastr.success(`已保存提示词「${document.getElementById('pre-name').value.trim() || promptId}」`);
    });

    document.getElementById('pre-delete')?.addEventListener('click', async () => {
      if (!window.confirm(`确定删除提示词条目「${p.name}」吗？`)) return;
      await presetEngine.updatePresetWith('in_use', (cur) => {
        cur.prompts = cur.prompts.filter((x) => x.id !== promptId);
        return cur;
      });
      selectedPromptId = null;
      editorEl.innerHTML = '<div class="dl-wb-empty">条目已删除</div>';
      refreshSelect();
      renderPromptList();
      onBadgeRefresh();
      window.toastr.info('已删除提示词条目');
    });
  };

  const movePrompt = async (promptId, delta) => {
    await presetEngine.updatePresetWith('in_use', (cur) => {
      const idx = cur.prompts.findIndex((x) => x.id === promptId);
      const nextIdx = idx + delta;
      if (idx < 0 || nextIdx < 0 || nextIdx >= cur.prompts.length) return cur;
      const [item] = cur.prompts.splice(idx, 1);
      cur.prompts.splice(nextIdx, 0, item);
      return cur;
    });
    renderPromptList();
  };

  const renderPromptList = () => {
    const preset = presetEngine.getPreset('in_use');
    const all = preset.prompts || [];
    const q = searchInput.value.trim().toLowerCase();
    const filter = filterSelect.value;

    const filtered = all.filter((p) => {
      if (filter === 'enabled' && !p.enabled) return false;
      if (filter === 'in_chat' && p.position?.type !== 'in_chat') return false;
      if (filter === 'markers' && !isPresetPlaceholderPrompt(p)) return false;
      if (!q) return true;
      const hay = `${p.id} ${p.name || ''} ${(p.content || '').slice(0, 200)}`.toLowerCase();
      return hay.includes(q);
    });

    countHint.textContent = `显示 ${filtered.length} / ${all.length} 条`;

    const frag = document.createDocumentFragment();
    for (const p of filtered) {
      const divider = isSectionDividerPrompt(p);
      const isMarker = isPresetPlaceholderPrompt(p);
      const isInChat = p.position?.type === 'in_chat';

      const row = document.createElement('div');
      row.className = `dl-wb-item${selectedPromptId === p.id ? ' active' : ''}${divider ? ' is-divider' : ''}`;

      const cb = document.createElement('input');
      cb.type = 'checkbox';
      cb.checked = Boolean(p.enabled);
      cb.title = '启用 / 关闭';
      cb.addEventListener('click', (ev) => ev.stopPropagation());
      cb.addEventListener('change', async () => {
        await presetEngine.updatePresetWith('in_use', (cur) => {
          const target = cur.prompts.find((x) => x.id === p.id);
          if (target) target.enabled = cb.checked;
          return cur;
        });
        refreshSelect();
        onBadgeRefresh();
      });

      const title = document.createElement('span');
      title.className = 'dl-wb-item-title';
      title.textContent = p.name || p.id;
      title.title = p.name || p.id;

      const tag = document.createElement('span');
      tag.className = `dl-wb-item-tag${isMarker ? ' tag-marker' : isInChat ? ' tag-depth' : ''}`;
      if (isMarker) tag.textContent = '占位';
      else if (isInChat) tag.textContent = `D:${p.position.depth}`;
      else tag.textContent = p.role === 'user' ? 'U' : p.role === 'assistant' ? 'A' : 'S';

      const upBtn = document.createElement('button');
      upBtn.type = 'button';
      upBtn.className = 'dl-btn-mini';
      upBtn.textContent = '↑';
      upBtn.title = '上移';
      upBtn.addEventListener('click', (ev) => {
        ev.stopPropagation();
        movePrompt(p.id, -1);
      });

      const downBtn = document.createElement('button');
      downBtn.type = 'button';
      downBtn.className = 'dl-btn-mini';
      downBtn.textContent = '↓';
      downBtn.title = '下移';
      downBtn.addEventListener('click', (ev) => {
        ev.stopPropagation();
        movePrompt(p.id, 1);
      });

      row.append(cb, title, tag, upBtn, downBtn);
      row.addEventListener('click', () => {
        selectedPromptId = p.id;
        listEl.querySelectorAll('.dl-wb-item.active').forEach((n) => n.classList.remove('active'));
        row.classList.add('active');
        renderPromptEditor(p.id);
      });
      frag.appendChild(row);
    }
    listEl.replaceChildren(frag);
  };

  const renderSettingsPane = () => {
    const preset = presetEngine.getPreset('in_use');
    const s = preset.settings || {};
    document.getElementById('prs-use-sampling').checked = Boolean(presetEngine.options.usePresetSampling);
    document.getElementById('prs-temp').value = String(s.temperature ?? 0.8);
    document.getElementById('prs-top-p').value = String(s.top_p ?? 1);
    document.getElementById('prs-max-tokens').value = String(s.max_completion_tokens ?? 4096);
    document.getElementById('prs-freq-pen').value = String(s.frequency_penalty ?? 0);
    document.getElementById('prs-pres-pen').value = String(s.presence_penalty ?? 0);
    const reEl = document.getElementById('prs-reasoning-effort');
    if (reEl) reEl.value = s.reasoning_effort || 'low';
    document.getElementById('prs-stream').checked = s.should_stream !== false;
    document.getElementById('prs-squash').checked = Boolean(s.squash_system_messages);

    const rxList = preset?.extensions?.regex_scripts || [];
    const rxEnabledCount = rxList.filter((r) => !r.disabled && r.enabled !== false).length;
    document.getElementById('prs-enable-regex').checked = Boolean(presetEngine.options.enablePresetRegex);
    document.getElementById('prs-regex-label').textContent =
      `启用预设自带正则规则（当前预设含 ${rxList.length} 条，已启用 ${rxEnabledCount} 条）`;

    const scriptsWrap = document.getElementById('prs-scripts-list');
    const scripts = presetEngine.getActiveHelperScripts();
    if (!scripts.length) {
      scriptsWrap.innerHTML = '<div class="dl-wb-hint">当前预设未附带 TavernHelper 内置脚本</div>';
    } else {
      scriptsWrap.innerHTML = '';
      for (const sc of scripts) {
        const row = document.createElement('div');
        row.className = 'dl-pr-script-row';
        const kb = Math.max(1, Math.round((sc.content?.length || 0) / 1024));
        const info = document.createElement('span');
        info.textContent = `附带脚本：${sc.name || '未命名脚本'} (${kb} KB)`;
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = 'dl-btn';
        btn.textContent = '手动加载运行';
        btn.addEventListener('click', async () => {
          try {
            await runtime.loadPresetHelperScript(sc);
            btn.textContent = '已加载';
            btn.disabled = true;
            window.toastr.success(`已加载预设脚本「${sc.name}」`);
          } catch (err) {
            window.toastr.error(err.message || String(err), '加载预设脚本失败');
          }
        });
        row.append(info, btn);
        scriptsWrap.appendChild(row);
      }
    }
  };

  const renderPreviewPane = async () => {
    previewList.innerHTML = '<div class="dl-wb-empty">正在组装当前预设与世界书提示词…</div>';
    try {
      const msgs = await runtime.assembleMessages('', { dryRun: true });
      const totalChars = msgs.reduce((sum, m) => sum + (m.content?.length || 0), 0);
      const totalTokens = msgs.reduce((sum, m) => sum + estimateTokens(m.content || ''), 0);
      const estTok = (c) => Math.round((c || 0) * 0.72);
      const st = runtime.promptPipeline?.lastAssemblyStats;
      const floorTip = st
        ? ` · 发送 ${st.chatSentFloors}/${st.chatTotalFloors} 层${st.chatLimitFloors > 0 ? `（上限${st.chatLimitFloors}层）` : '（全部）'}`
        : '';
      previewHint.textContent = `共 ${msgs.length} 条消息，约 ${totalChars.toLocaleString()} 字符（约 ${totalTokens.toLocaleString()} tokens，中英分权估算）${floorTip}`;
      const frag = document.createDocumentFragment();

      if (st) {
        const statsCard = document.createElement('div');
        statsCard.className = 'dl-pr-preview-stats';
        const pills = [
          `世界书(${st.wbCount}条): ~${(st.wbTokens ?? estTok(st.wbChars)).toLocaleString()} tok`,
          `预设提示词: ~${(st.presetTokens ?? estTok(st.presetChars)).toLocaleString()} tok`,
          `聊天记录(${st.chatSentFloors}/${st.chatTotalFloors}层): ~${(st.chatTokens ?? estTok(st.chatChars)).toLocaleString()} tok`,
          `角色卡: ~${(st.cardTokens ?? estTok(st.cardChars)).toLocaleString()} tok`,
          `扩展/注入: ~${(st.extTokens ?? estTok(st.extChars)).toLocaleString()} tok`,
        ];
        const pillWrap = document.createElement('div');
        pillWrap.className = 'dl-pr-stats-pills';
        for (const txt of pills) {
          const sp = document.createElement('span');
          sp.className = 'dl-pr-stat-pill';
          sp.textContent = txt;
          pillWrap.appendChild(sp);
        }
        statsCard.appendChild(pillWrap);

        if (Array.isArray(st.wbTopEntries) && st.wbTopEntries.length > 0) {
          const topTitle = document.createElement('div');
          topTitle.className = 'dl-pr-stats-top-title';
          topTitle.textContent = '本次激活体积最大的前 5 条世界书（若 token 过高请优先排查）：';
          statsCard.appendChild(topTitle);
          const ul = document.createElement('div');
          ul.className = 'dl-pr-stats-top-list';
          for (const item of st.wbTopEntries.slice(0, 5)) {
            const row = document.createElement('div');
            row.className = 'dl-pr-stats-top-row';
            const nEl = document.createElement('span');
            nEl.className = 'dl-pr-stats-top-name';
            nEl.textContent = `[${item.mode || '条目'}] ${item.name}`;
            const sEl = document.createElement('span');
            sEl.className = 'dl-pr-stats-top-size';
            sEl.textContent = `${item.chars.toLocaleString()} 字 (~${(item.tokens ?? estTok(item.chars)).toLocaleString()} tok)`;
            row.append(nEl, sEl);
            ul.appendChild(row);
          }
          statsCard.appendChild(ul);
        }
        frag.appendChild(statsCard);
      }
      msgs.forEach((m, idx) => {
        const card = document.createElement('div');
        card.className = 'dl-pr-preview-msg';
        const head = document.createElement('div');
        head.className = 'dl-pr-preview-head';
        head.textContent = `#${idx + 1} · role: ${m.role} · ${(m.content || '').length} 字符`;
        const pre = document.createElement('pre');
        pre.className = 'dl-pr-preview-body';
        pre.textContent = m.content || '';
        card.append(head, pre);
        frag.appendChild(card);
      });
      previewList.replaceChildren(frag);
    } catch (err) {
      const errDiv = document.createElement('div');
      errDiv.className = 'dl-wb-empty';
      errDiv.textContent = `预览失败：${err?.message || err}`;
      previewList.replaceChildren(errDiv);
    }
  };

  document.getElementById('btn-presets')?.addEventListener('click', () => {
    document.getElementById('pr-body-split')?.classList.remove('mobile-editing');
    refreshSelect();
    renderPromptList();
    switchTab('prompts');
    modal.classList.remove('dl-hidden');
  });
  document.getElementById('pr-btn-close')?.addEventListener('click', () => modal.classList.add('dl-hidden'));

  selectEl?.addEventListener('change', async () => {
    const name = selectEl.value;
    if (presetEngine.loadPreset(name)) {
      selectedPromptId = null;
      editorEl.innerHTML = '<div class="dl-wb-empty">点击左侧任意提示词条目即可查看或编辑</div>';
      refreshSelect();
      renderPromptList();
      renderSettingsPane();
      onBadgeRefresh();
      await bus.emit(TAVERN_EVENTS.OAI_PRESET_CHANGED_AFTER, { presetName: name });
      await bus.emit(TAVERN_EVENTS.PRESET_CHANGED, { apiId: 'openai', name });
      await bus.emit('dl_preset_updated', name);
      await onChatRerender();
      window.toastr.success(`已切换预设「${name}」`);
    }
  });

  document.getElementById('pr-btn-import')?.addEventListener('click', () => fileInput?.click());
  fileInput?.addEventListener('change', async () => {
    const file = fileInput.files?.[0];
    fileInput.value = '';
    if (!file) return;
    try {
      const text = await file.text();
      const parsed = JSON.parse(text);
      if (!parsed || typeof parsed !== 'object' || (!Array.isArray(parsed.prompts) && !parsed.settings)) {
        throw new Error('文件不是有效的 SillyTavern OpenAI 预设 JSON（缺少 prompts 字段）');
      }
      const { name, preset } = await presetEngine.importSillyTavernPreset(file.name, parsed, { activate: true });
      selectedPromptId = null;
      editorEl.innerHTML = '<div class="dl-wb-empty">导入成功，点击左侧任意条目即可编辑或开关</div>';
      refreshSelect();
      renderPromptList();
      renderSettingsPane();
      onBadgeRefresh();
      await bus.emit(TAVERN_EVENTS.OAI_PRESET_CHANGED_AFTER, { presetName: name });
      await bus.emit(TAVERN_EVENTS.PRESET_CHANGED, { apiId: 'openai', name });
      await bus.emit('dl_preset_updated', name);
      await onChatRerender();
      const enabledCount = (preset.prompts || []).filter((x) => x.enabled).length;
      window.toastr.success(`已导入并启用预设「${name}」（${enabledCount}/${preset.prompts.length} 条提示词生效）`);
    } catch (err) {
      window.toastr.error(err.message || String(err), '导入预设失败');
    }
  });

  document.getElementById('pr-btn-export')?.addEventListener('click', () => {
    const name = presetEngine.getLoadedPresetName();
    const raw = exportToSillyTavernPreset(presetEngine.getPreset('in_use'));
    const blob = new Blob([JSON.stringify(raw, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${name}.json`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
    window.toastr.info(`已导出预设「${name}.json」`);
  });

  document.getElementById('pr-btn-delete')?.addEventListener('click', async () => {
    const name = presetEngine.getLoadedPresetName();
    if (name === '默认预设') return;
    if (!window.confirm(`确定删除预设「${name}」吗？`)) return;
    await presetEngine.deletePreset(name);
    selectedPromptId = null;
    refreshSelect();
    renderPromptList();
    onBadgeRefresh();
    const nextPresetName = presetEngine.getLoadedPresetName();
    await bus.emit(TAVERN_EVENTS.OAI_PRESET_CHANGED_AFTER, { presetName: nextPresetName });
    await bus.emit(TAVERN_EVENTS.PRESET_CHANGED, { apiId: 'openai', name: nextPresetName });
    await bus.emit('dl_preset_updated', nextPresetName);
    await onChatRerender();
    window.toastr.info(`已删除预设「${name}」`);
  });

  document.getElementById('pr-btn-new-prompt')?.addEventListener('click', async () => {
    const name = window.prompt('请输入新提示词条目名称：', '自定义提示词');
    if (name === null) return;
    const id = `custom_${Date.now().toString(36)}`;
    await presetEngine.updatePresetWith('in_use', (cur) => {
      cur.prompts.push({
        id,
        name: name.trim() || '自定义提示词',
        enabled: true,
        role: 'system',
        position: { type: 'relative' },
        content: '',
      });
      return cur;
    });
    refreshSelect();
    renderPromptList();
    renderPromptEditor(id);
    onBadgeRefresh();
  });

  document.getElementById('prs-save-settings')?.addEventListener('click', async () => {
    presetEngine.saveOptions({
      usePresetSampling: document.getElementById('prs-use-sampling').checked,
      enablePresetRegex: document.getElementById('prs-enable-regex').checked,
    });
    await presetEngine.setPreset('in_use', {
      settings: {
        temperature: (() => { const raw = document.getElementById('prs-temp').value.trim(); const n = Number(raw); return raw !== '' && Number.isFinite(n) ? n : 0.8; })(),
        top_p: (() => { const raw = document.getElementById('prs-top-p').value.trim(); const n = Number(raw); return raw !== '' && Number.isFinite(n) ? n : 1; })(),
        max_completion_tokens: (() => { const raw = document.getElementById('prs-max-tokens').value.trim(); const n = Number(raw); return raw !== '' && Number.isFinite(n) && n > 0 ? n : 4096; })(),
        frequency_penalty: Number(document.getElementById('prs-freq-pen').value) || 0,
        presence_penalty: Number(document.getElementById('prs-pres-pen').value) || 0,
        reasoning_effort: document.getElementById('prs-reasoning-effort')?.value || 'low',
        should_stream: document.getElementById('prs-stream').checked,
        squash_system_messages: document.getElementById('prs-squash').checked,
      },
    });
    await onChatRerender();
    window.toastr.success('预设参数与扩展设置已保存');
  });

  document.getElementById('prs-enable-regex')?.addEventListener('change', async (ev) => {
    presetEngine.saveOptions({ enablePresetRegex: ev.target.checked });
    await onChatRerender();
  });
  document.getElementById('prs-use-sampling')?.addEventListener('change', (ev) => {
    presetEngine.saveOptions({ usePresetSampling: ev.target.checked });
  });

  document.getElementById('pr-btn-refresh-preview')?.addEventListener('click', renderPreviewPane);
  document.getElementById('pr-btn-export-preview')?.addEventListener('click', async () => {
    try {
      const msgs = await runtime.assembleMessages('', { dryRun: true });
      const st = runtime.promptPipeline?.lastAssemblyStats || {};
      const estTok = (c) => Math.round((c || 0) * 0.72);
      const totalChars = msgs.reduce((s, m) => s + (m.content?.length || 0), 0);
      const totalTokens = msgs.reduce((s, m) => s + estimateTokens(m.content || ''), 0);
      const lines = [];
      lines.push(`# 提示词组装与 Token 来源诊断报告`);
      lines.push(`生成时间: ${new Date().toLocaleString()}`);
      lines.push(`当前角色卡: ${st.cardName || '未知'} | 当前预设: ${st.presetName || '未知'}`);
      lines.push(`最终消息数: ${msgs.length} | 总字符: ${totalChars.toLocaleString()} | 估算总 Token: ~${totalTokens.toLocaleString()}（中英分权）`);
      lines.push('');
      lines.push('## 一、分项占比');
      lines.push(`- 世界书 (${st.wbCount || 0} 条：蓝灯常驻 ${st.wbConstCount || 0} 条 / 绿灯命中 ${st.wbSelCount || 0} 条): ${(st.wbChars || 0).toLocaleString()} 字 (~${(st.wbTokens ?? estTok(st.wbChars)).toLocaleString()} tok)`);
      lines.push(`- 预设提示词 (${(st.presetEntries || []).length} 条): ${(st.presetChars || 0).toLocaleString()} 字 (~${(st.presetTokens ?? estTok(st.presetChars)).toLocaleString()} tok)`);
      lines.push(`- 聊天记录 (发送 ${st.chatSentFloors || 0}/${st.chatTotalFloors || 0} 层): ${(st.chatChars || 0).toLocaleString()} 字 (~${(st.chatTokens ?? estTok(st.chatChars)).toLocaleString()} tok)`);
      lines.push(`- 角色卡本体字段: ${(st.cardChars || 0).toLocaleString()} 字 (~${(st.cardTokens ?? estTok(st.cardChars)).toLocaleString()} tok)`);
      lines.push(`- 扩展/注入提示词 (${(st.extEntries || []).length} 条): ${(st.extChars || 0).toLocaleString()} 字 (~${(st.extTokens ?? estTok(st.extChars)).toLocaleString()} tok)`);
      lines.push(`- 关键词扫描深度: 最近 ${st.scanDepth || 2} 层（扫描文本 ${(st.scanTextChars || 0).toLocaleString()} 字）`);
      lines.push('');
      lines.push('## 二、当前绑定的世界书');
      lines.push(`- 主世界书: ${st.wbBindings?.primary || '(无)'}`);
      lines.push(`- 角色附加书: ${(st.wbBindings?.additional || []).join('、') || '(无)'}`);
      lines.push(`- 全局世界书: ${(st.wbBindings?.global || []).join('、') || '(无)'}`);
      lines.push(`- 聊天绑定书: ${st.wbBindings?.chat || '(无)'}`);
      lines.push('');
      lines.push(`## 三、本次实际激活的全部世界书条目 (${(st.wbAllEntries || []).length} 条，按体积降序)`);
      for (const e of st.wbAllEntries || []) {
        const kw = e.mode === '绿灯命中' && e.keys?.length ? ` | 关键词: ${e.keys.join(', ')}` : '';
        lines.push(`- [${e.mode}] UID:${e.uid ?? '?'} | ${e.name} | ${e.chars.toLocaleString()} 字 (~${(e.tokens ?? estTok(e.chars)).toLocaleString()} tok) | 位置:${e.pos}${kw}`);
      }
      lines.push('');
      lines.push(`## 四、预设提示词明细 (${(st.presetEntries || []).length} 条，按体积降序)`);
      for (const p of st.presetEntries || []) {
        lines.push(`- [${p.role}/${p.pos}] ${p.name}: ${p.chars.toLocaleString()} 字 (~${(p.tokens ?? estTok(p.chars)).toLocaleString()} tok)`);
      }
      lines.push('');
      lines.push(`## 五、扩展与动态注入明细 (${(st.extEntries || []).length} 条)`);
      for (const ex of st.extEntries || []) {
        lines.push(`- [${ex.source}] ${ex.key}: ${ex.chars.toLocaleString()} 字 (~${(ex.tokens ?? estTok(ex.chars)).toLocaleString()} tok)`);
      }
      lines.push('');
      lines.push(`## 六、发送的聊天楼层明细 (${(st.chatFloors || []).length} 层)`);
      for (const f of st.chatFloors || []) {
        lines.push(`- 第 ${f.floor} 层 (${f.role}): ${f.chars.toLocaleString()} 字 (~${(f.tokens ?? estTok(f.chars)).toLocaleString()} tok)`);
      }
      lines.push('');
      lines.push(`## 七、最终合并后的 messages 列表 (${msgs.length} 条，每条附前 160 字预览)`);
      msgs.forEach((m, idx) => {
        const c = String(m.content || '');
        const head = c.slice(0, 160).replace(/\s+/g, ' ');
        lines.push(`- #${idx + 1} [${m.role}] ${c.length.toLocaleString()} 字 (~${estimateTokens(c).toLocaleString()} tok) | ${head}`);
      });

      const blob = new Blob([lines.join('\n')], { type: 'text/plain;charset=utf-8' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      const safeCard = String(st.cardName || 'card').replace(/[\\/:*?"<>|\s]+/g, '_');
      a.href = url;
      a.download = `prompt-report-${safeCard}-${Date.now()}.txt`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 1500);
      window.toastr.success('已导出提示词来源诊断报告');
    } catch (err) {
      window.toastr.error(`导出失败：${err?.message || err}`);
    }
  });
  searchInput?.addEventListener('input', debounce(renderPromptList, 120));
  filterSelect?.addEventListener('change', renderPromptList);

  bus.on('dl_preset_updated', () => {
    refreshSelect();
    onBadgeRefresh();
    if (!modal.classList.contains('dl-hidden')) {
      renderPromptList();
    }
  });

  // 允许第三方酒馆插件通过修改 #settings_preset_openai 并派发 change 事件来切换预设
  const stPresetMirrorInit = document.getElementById('settings_preset_openai');
  if (stPresetMirrorInit && !stPresetMirrorInit.dataset.dlBound) {
    stPresetMirrorInit.dataset.dlBound = '1';
    stPresetMirrorInit.addEventListener('change', async () => {
      const targetName = stPresetMirrorInit.value;
      if (!targetName || targetName === presetEngine.getLoadedPresetName()) return;
      if (presetEngine.loadPreset(targetName)) {
        refreshSelect();
        renderPromptList();
        onBadgeRefresh?.();
        await bus.emit('dl_preset_updated', targetName);
        await bus.emit(TAVERN_EVENTS.OAI_PRESET_CHANGED_AFTER, targetName);
        await bus.emit(TAVERN_EVENTS.PRESET_CHANGED, { apiId: 'openai', name: targetName });
      }
    });
  }
  // 启动时立即同步一次 #settings_preset_openai，无需用户先打开预设弹窗
  refreshSelect();
}

