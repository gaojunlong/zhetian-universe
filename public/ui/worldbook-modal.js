/**
 * 世界书编辑弹窗模块（解耦自 app.js）
 */

import { bus, TAVERN_EVENTS } from '../shim/event-bus.js?v=1.0.1';
import { escapeHtml } from '../app/helpers.js?v=1.0.1';
import { collectWorkshopIndexFromGlobalVars } from '../core/workshop-tracker.js?v=1.0.1';

function debounce(fn, wait = 120) {
  let timer = null;
  return (...args) => {
    if (timer) clearTimeout(timer);
    timer = setTimeout(() => fn(...args), wait);
  };
}

export function setupWorldbookEditor({ worldbook, runtime = null }) {
  const modal = document.getElementById('wb-modal');
  const bookSelect = document.getElementById('wb-book-select');
  const searchInput = document.getElementById('wb-search');
  const filterSelect = document.getElementById('wb-filter');
  const countHint = document.getElementById('wb-count-hint');
  const listEl = document.getElementById('wb-entry-list');
  const editorEl = document.getElementById('wb-editor-pane');

  let currentBook = worldbook.bookName;
  let selectedUid = null;

  const renderGlobalBar = () => {
    const bar = document.getElementById('wb-global-bar');
    if (!bar) return;
    const gBooks = worldbook.getGlobalWorldbookNames();
    const label = document.createElement('span');
    label.className = 'dl-wb-hint';
    label.textContent = gBooks.length ? '全局启用：' : '全局世界书：未启用（选中任意自定义书后点「🌐 全局」即可跨卡生效）';
    const frag = document.createDocumentFragment();
    frag.appendChild(label);
    for (const name of gBooks) {
      const chip = document.createElement('span');
      chip.className = 'dl-wb-global-chip';
      const titleBtn = document.createElement('button');
      titleBtn.type = 'button';
      titleBtn.className = 'dl-wb-global-chip-name';
      titleBtn.textContent = `🌐 ${name}`;
      titleBtn.title = `切换到「${name}」`;
      titleBtn.addEventListener('click', () => {
        if (worldbook.getWorldbookNames().includes(name)) {
          currentBook = name;
          selectedUid = null;
          document.getElementById('wb-body-split')?.classList.remove('mobile-editing');
          refreshBookSelect();
          renderList();
        }
      });
      const rmBtn = document.createElement('button');
      rmBtn.type = 'button';
      rmBtn.className = 'dl-wb-global-chip-x';
      rmBtn.textContent = '×';
      rmBtn.title = `取消「${name}」的全局启用`;
      rmBtn.addEventListener('click', async () => {
        const next = worldbook.getGlobalWorldbookNames().filter((x) => x !== name);
        worldbook.rebindGlobalWorldbooks(next);
        await bus.emit(TAVERN_EVENTS.WORLDINFO_SETTINGS_UPDATED, next);
        await bus.emit(TAVERN_EVENTS.WORLDINFO_UPDATED, name);
        refreshBookSelect();
        window.toastr?.info?.(`已取消「${name}」的全局启用`);
      });
      chip.append(titleBtn, rmBtn);
      frag.appendChild(chip);
    }
    bar.replaceChildren(frag);
  };

  const refreshBookSelect = () => {
    const names = worldbook.getWorldbookNames();
    const gSet = new Set(worldbook.getGlobalWorldbookNames());
    const addSet = new Set(worldbook.getCharWorldbookNames()?.additional || []);
    const wsIndex = collectWorkshopIndexFromGlobalVars(runtime?.globalVars);
    if (!names.includes(currentBook)) currentBook = worldbook.bookName;
    bookSelect.innerHTML = '';
    for (const n of names) {
      const opt = document.createElement('option');
      opt.value = n;
      const tags = [];
      if (n === worldbook.bookName) tags.push('主世界书');
      const wsBook = wsIndex.books.get(n);
      if (wsBook) tags.push(wsBook.isBackup ? '创意工坊备份' : '创意工坊');
      if (gSet.has(n)) tags.push('🌐全局');
      if (addSet.has(n)) tags.push('角色附加');
      opt.textContent = tags.length ? `${n}（${tags.join(' / ')}）` : n;
      if (n === currentBook) opt.selected = true;
      bookSelect.appendChild(opt);
    }
    const isPrimary = currentBook === worldbook.bookName;
    const isGlobal = gSet.has(currentBook);
    const globalBtn = document.getElementById('wb-btn-toggle-global');
    if (globalBtn) {
      globalBtn.disabled = isPrimary;
      globalBtn.style.opacity = isPrimary ? '0.45' : '';
      globalBtn.classList.toggle('dl-btn-primary', !isPrimary && isGlobal);
      globalBtn.textContent = isPrimary ? '🌐 主书默认生效' : (isGlobal ? '🌐 全局：开' : '🌐 全局：关');
      globalBtn.title = isPrimary ? '当前角色卡主世界书已默认生效' : (isGlobal ? '点击取消全局启用' : '点击设为全局世界书（所有角色卡共用）');
    }
    const delBtn = document.getElementById('wb-btn-delete-book');
    if (delBtn) {
      delBtn.disabled = isPrimary;
      delBtn.title = isPrimary ? '主世界书不可删除' : `删除世界书「${currentBook}」`;
      delBtn.style.opacity = isPrimary ? '0.45' : '';
    }
    const resetBtn = document.getElementById('wb-btn-reset-default');
    if (resetBtn) {
      resetBtn.disabled = !isPrimary;
      resetBtn.style.opacity = isPrimary ? '' : '0.45';
      const st = isPrimary && typeof worldbook.getPrimaryMutationSummary === 'function'
        ? worldbook.getPrimaryMutationSummary()
        : null;
      resetBtn.title = isPrimary
        ? (st && st.total > 0
            ? `恢复主世界书「${worldbook.bookName}」为默认（当前有 ${st.overrideCount} 条修改、${st.extraCount} 条新增、${st.deletedCount} 条删除）`
            : `恢复主世界书「${worldbook.bookName}」为出厂默认（不影响存档）`)
        : '仅主世界书支持恢复默认';
    }
    renderGlobalBar();
  };

  document.getElementById('wb-btn-reset-default')?.addEventListener('click', async () => {
    if (currentBook !== worldbook.bookName) return;
    const st = typeof worldbook.getPrimaryMutationSummary === 'function'
      ? worldbook.getPrimaryMutationSummary()
      : { overrideCount: 0, extraCount: 0, deletedCount: 0, toggleCount: 0, total: 0 };
    const detail = st.total > 0
      ? `将恢复：被修改/替换的条目 ${st.overrideCount} 条、已删除的原条目 ${st.deletedCount} 条，清除主书附加条目 ${st.extraCount} 条及当前存档开关改写 ${st.toggleCount} 条。`
      : '当前主世界书未检测到本地改写，仍将执行一次默认状态重置与缓存刷新。';
    const msg = `确定将主世界书「${worldbook.bookName}」恢复为角色卡默认出厂内容吗？\n\n${detail}\n\n不会影响你的聊天存档、API 设置、预设或其他自定义世界书。`;
    if (!window.confirm(msg)) return;
    await worldbook.resetPrimaryWorldbookToDefault?.({ resetChatToggles: true });
    await bus.emit(TAVERN_EVENTS.WORLDINFO_UPDATED, worldbook.bookName);
    selectedUid = null;
    document.getElementById('wb-body-split')?.classList.remove('mobile-editing');
    editorEl.innerHTML = '<div class="dl-wb-empty">已恢复默认主世界书，点击左侧任意条目即可查看或编辑</div>';
    refreshBookSelect();
    renderList();
    window.toastr?.success?.(`已将主世界书「${worldbook.bookName}」恢复为默认版本`);
  });

  document.getElementById('wb-btn-toggle-global')?.addEventListener('click', async () => {
    if (currentBook === worldbook.bookName) return;
    const gBooks = worldbook.getGlobalWorldbookNames();
    const exists = gBooks.includes(currentBook);
    const next = exists ? gBooks.filter((n) => n !== currentBook) : [...gBooks, currentBook];
    worldbook.rebindGlobalWorldbooks(next);
    await bus.emit(TAVERN_EVENTS.WORLDINFO_SETTINGS_UPDATED, next);
    await bus.emit(TAVERN_EVENTS.WORLDINFO_UPDATED, currentBook);
    refreshBookSelect();
    window.toastr?.success?.(exists ? `已取消「${currentBook}」的全局启用` : `已将「${currentBook}」设为全局世界书（跨角色卡生效）`);
  });

  const renderEditor = async (uid) => {
    selectedUid = uid;
    document.getElementById('wb-body-split')?.classList.add('mobile-editing');
    editorEl.innerHTML = '<div class="dl-wb-empty">按需读取正文中…</div>';
    const entry = await worldbook.getEntryFull(currentBook, uid);
    if (selectedUid !== uid) return;
    if (!entry) {
      editorEl.innerHTML = '<div class="dl-wb-empty">未找到该条目</div>';
      return;
    }
    const isConst = entry.strategy?.type === 'constant';
    const keysStr = (entry.strategy?.keys || []).join(', ');
    const posType = entry.position?.type || 'before_character_definition';
    const orderVal = entry.position?.order ?? 100;
    const depthVal = entry.position?.depth ?? 4;

    editorEl.innerHTML = `
      <button id="wbe-mobile-back" type="button" class="dl-btn dl-btn-sm dl-mobile-back-btn">← 返回条目列表</button>
      <label>条目名称 (UID: ${escapeHtml(entry.uid)})
        <input id="wbe-name" type="text" />
      </label>
      <div class="dl-wb-grid">
        <label>启用状态
          <select id="wbe-enabled">
            <option value="1">已启用</option>
            <option value="0">已关闭</option>
          </select>
        </label>
        <label>触发模式
          <select id="wbe-const">
            <option value="1">常驻 (Constant)</option>
            <option value="0">关键词触发</option>
          </select>
        </label>
        <label>插入位置
          <select id="wbe-pos">
            <option value="before_character_definition">角色定义前</option>
            <option value="after_character_definition">角色定义后</option>
            <option value="at_depth">按深度插入</option>
          </select>
        </label>
        <label>排序 Order
          <input id="wbe-order" type="number" />
        </label>
        <label>深度 Depth
          <input id="wbe-depth" type="number" />
        </label>
      </div>
      <label>关键词（英文逗号分隔）
        <input id="wbe-keys" type="text" placeholder="例如：唐三, 昊天锤" />
      </label>
      <label style="flex:1;display:flex;flex-direction:column;">条目正文（支持 EJS 模板）
        <textarea id="wbe-content"></textarea>
      </label>
      <div class="dl-modal-actions">
        <button id="wbe-delete" type="button" class="dl-btn dl-btn-danger">删除条目</button>
        ${currentBook === worldbook.bookName && worldbook.primaryOverrides?.has(Number(entry.uid))
          ? '<button id="wbe-reset-entry" type="button" class="dl-btn">↺ 恢复原条目</button>'
          : ''}
        <button id="wbe-save" type="button" class="dl-btn dl-btn-primary">保存修改</button>
      </div>
    `;
    document.getElementById('wbe-name').value = entry.name || '';
    document.getElementById('wbe-enabled').value = entry.enabled ? '1' : '0';
    document.getElementById('wbe-const').value = isConst ? '1' : '0';
    document.getElementById('wbe-pos').value = ['before_character_definition', 'after_character_definition', 'at_depth'].includes(posType) ? posType : 'before_character_definition';
    document.getElementById('wbe-order').value = String(orderVal);
    document.getElementById('wbe-depth').value = String(depthVal);
    document.getElementById('wbe-keys').value = keysStr;
    document.getElementById('wbe-content').value = entry.content || '';

    document.getElementById('wbe-mobile-back')?.addEventListener('click', () => {
      document.getElementById('wb-body-split')?.classList.remove('mobile-editing');
    });

    document.getElementById('wbe-reset-entry')?.addEventListener('click', async () => {
      if (!window.confirm(`确定将条目「${entry.name || entry.uid}」恢复为默认原版内容吗？`)) return;
      const ok = await worldbook.resetPrimaryEntryToDefault?.(entry.uid);
      if (ok) {
        await bus.emit(TAVERN_EVENTS.WORLDINFO_UPDATED, currentBook);
        refreshBookSelect();
        renderList();
        await renderEditor(entry.uid);
        window.toastr?.success?.(`已恢复默认条目「${entry.name || entry.uid}」`);
      }
    });

    document.getElementById('wbe-save')?.addEventListener('click', async () => {
      const keys = document.getElementById('wbe-keys').value
        .split(/[,，]/)
        .map((s) => s.trim())
        .filter(Boolean);
      const rawOrder = document.getElementById('wbe-order').value.trim();
      const rawDepth = document.getElementById('wbe-depth').value.trim();
      await worldbook.saveEntryEdit(currentBook, entry.uid, {
        name: document.getElementById('wbe-name').value.trim(),
        enabled: document.getElementById('wbe-enabled').value === '1',
        constant: document.getElementById('wbe-const').value === '1',
        positionType: document.getElementById('wbe-pos').value,
        order: rawOrder !== '' && Number.isFinite(Number(rawOrder)) ? Number(rawOrder) : 100,
        depth: rawDepth !== '' && Number.isFinite(Number(rawDepth)) ? Math.max(0, Number(rawDepth)) : 4,
        keys,
        content: document.getElementById('wbe-content').value,
      });
      await bus.emit(TAVERN_EVENTS.WORLDINFO_UPDATED, currentBook);
      renderList();
      window.toastr.success(`已保存条目「${document.getElementById('wbe-name').value.trim() || entry.uid}」`);
    });

    document.getElementById('wbe-delete')?.addEventListener('click', async () => {
      if (!window.confirm(`确定删除条目「${entry.name || entry.uid}」吗？`)) return;
      await worldbook.deleteWorldbookEntries(currentBook, (e) => Number(e.uid) === Number(entry.uid));
      await bus.emit(TAVERN_EVENTS.WORLDINFO_UPDATED, currentBook);
      selectedUid = null;
      editorEl.innerHTML = '<div class="dl-wb-empty">条目已删除</div>';
      renderList();
      window.toastr.info('条目已删除');
    });
  };

  const renderList = () => {
    const all = worldbook.getWorldbookList(currentBook);
    const q = searchInput.value.trim().toLowerCase();
    const filter = filterSelect.value;
    const wsIndex = collectWorkshopIndexFromGlobalVars(runtime?.globalVars);
    const wsBookInfo = wsIndex.books.get(currentBook) || null;
    const wsEntryMap = wsIndex.entries.get(currentBook) || null;
    const getEntryWsInfo = (entry) => wsEntryMap?.get(Number(entry.uid)) || wsBookInfo;

    const filtered = all.filter((e) => {
      if (filter === 'enabled' && !e.enabled) return false;
      if (filter === 'constant' && e.strategy?.type !== 'constant') return false;
      if (filter === 'workshop' && !getEntryWsInfo(e)) return false;
      if (!q) return true;
      const wsInfo = getEntryWsInfo(e);
      const hay = `${e.uid} ${e.name || ''} ${(e.strategy?.keys || []).join(' ')} ${wsInfo?.workTitle || ''}`.toLowerCase();
      return hay.includes(q);
    });

    const MAX_SHOW = 120;
    const shown = filtered.slice(0, MAX_SHOW);
    countHint.textContent = filtered.length > MAX_SHOW
      ? `匹配 ${filtered.length} 条（显示前 ${MAX_SHOW} 条，请输入关键词缩小范围）`
      : `共 ${filtered.length} / ${all.length} 条`;

    const frag = document.createDocumentFragment();
    for (const e of shown) {
      const row = document.createElement('div');
      row.className = `dl-wb-item${Number(selectedUid) === Number(e.uid) ? ' active' : ''}`;

      const cb = document.createElement('input');
      cb.type = 'checkbox';
      cb.checked = Boolean(e.enabled);
      cb.title = '启用 / 关闭';
      cb.addEventListener('click', (ev) => ev.stopPropagation());
      cb.addEventListener('change', async () => {
        await worldbook.saveEntryEdit(currentBook, e.uid, { enabled: cb.checked });
        await bus.emit(TAVERN_EVENTS.WORLDINFO_UPDATED, currentBook);
      });

      const title = document.createElement('span');
      title.className = 'dl-wb-item-title';
      title.textContent = e.name || `#${e.uid}`;

      const wsInfo = getEntryWsInfo(e);
      const tag = document.createElement('span');
      tag.className = 'dl-wb-item-tag';
      tag.textContent = e.strategy?.type === 'constant' ? '常驻' : '关键词';

      if (wsInfo) {
        const wsTag = document.createElement('span');
        wsTag.className = 'dl-wb-item-tag dl-ws-badge';
        wsTag.textContent = wsInfo.isBackup ? '工坊备份' : '创意工坊';
        wsTag.title = `来自创意工坊：${wsInfo.workTitle}`;
        row.append(cb, title, wsTag, tag);
      } else {
        row.append(cb, title, tag);
      }
      row.addEventListener('click', () => {
        selectedUid = e.uid;
        listEl.querySelectorAll('.dl-wb-item.active').forEach((n) => n.classList.remove('active'));
        row.classList.add('active');
        renderEditor(e.uid);
      });
      frag.appendChild(row);
    }
    listEl.replaceChildren(frag);
  };

  document.getElementById('btn-worldbook')?.addEventListener('click', () => {
    document.getElementById('wb-body-split')?.classList.remove('mobile-editing');
    refreshBookSelect();
    renderList();
    modal.classList.remove('dl-hidden');
  });
  document.getElementById('wb-btn-close')?.addEventListener('click', () => modal.classList.add('dl-hidden'));
  bookSelect?.addEventListener('change', () => {
    currentBook = bookSelect.value;
    selectedUid = null;
    document.getElementById('wb-body-split')?.classList.remove('mobile-editing');
    editorEl.innerHTML = '<div class="dl-wb-empty">点击左侧任意条目即可按需加载并编辑正文</div>';
    refreshBookSelect();
    renderList();
  });
  searchInput?.addEventListener('input', debounce(renderList, 120));
  filterSelect?.addEventListener('change', renderList);

  document.getElementById('wb-btn-new-book')?.addEventListener('click', async () => {
    const name = window.prompt('请输入新世界书名称：');
    if (!name || !name.trim()) return;
    const clean = name.trim();
    if (!worldbook.createWorldbook(clean)) {
      window.toastr.warning('世界书名称已存在或无效');
      return;
    }
    const binding = worldbook.getCharWorldbookNames();
    if (!binding.additional.includes(clean)) {
      worldbook.rebindCharWorldbooks({ primary: binding.primary, additional: [...binding.additional, clean] });
    }
    currentBook = clean;
    await bus.emit(TAVERN_EVENTS.WORLDINFO_UPDATED, clean);
    refreshBookSelect();
    renderList();
    window.toastr.success(`已创建并绑定世界书「${clean}」`);
  });

  document.getElementById('wb-btn-new-entry')?.addEventListener('click', async () => {
    const name = window.prompt('请输入新条目名称：', '自定义设定');
    if (name === null) return;
    const res = await worldbook.createWorldbookEntries(currentBook, [
      {
        name: name.trim() || '自定义设定',
        enabled: true,
        constant: true,
        content: '',
      },
    ]);
    await bus.emit(TAVERN_EVENTS.WORLDINFO_UPDATED, currentBook);
    const created = res.new_entries?.[0];
    renderList();
    if (created) renderEditor(created.uid);
  });

  // 导入标准 SillyTavern World Info JSON 世界书
  const importBtn = document.getElementById('wb-btn-import-book');
  const importInput = document.getElementById('wb-import-file');
  importBtn?.addEventListener('click', () => {
    if (importInput) {
      importInput.value = '';
      importInput.click();
    }
  });
  importInput?.addEventListener('change', async () => {
    const file = importInput.files?.[0];
    if (!file) return;
    try {
      const raw = JSON.parse(await file.text());
      let rawEntries = [];
      if (Array.isArray(raw)) rawEntries = raw;
      else if (Array.isArray(raw?.entries)) rawEntries = raw.entries;
      else if (raw?.entries && typeof raw.entries === 'object') rawEntries = Object.values(raw.entries);
      else throw new Error('未找到有效的 entries 世界书条目字段');

      const defaultName = String(raw?.name || file.name.replace(/\.json$/i, '') || '导入世界书').trim();
      const bookName = window.prompt('请输入导入后的世界书名称：', defaultName);
      if (!bookName || !bookName.trim()) return;
      const cleanName = bookName.trim();
      if (cleanName === worldbook.bookName) {
        window.toastr.warning('不能直接覆盖主世界书，请换一个名称');
        return;
      }

      worldbook.createOrReplaceWorldbook(cleanName, rawEntries);
      const binding = worldbook.getCharWorldbookNames();
      if (!binding.additional.includes(cleanName)) {
        worldbook.rebindCharWorldbooks({ primary: binding.primary, additional: [...binding.additional, cleanName] });
      }
      currentBook = cleanName;
      selectedUid = null;
      document.getElementById('wb-body-split')?.classList.remove('mobile-editing');
      await bus.emit(TAVERN_EVENTS.WORLDINFO_UPDATED, cleanName);
      refreshBookSelect();
      renderList();
      window.toastr.success(`已导入并绑定世界书「${cleanName}」（${rawEntries.length} 条）`);
    } catch (err) {
      window.toastr.error(`世界书导入失败：${err?.message || err}`);
    }
  });

  // 导出当前世界书为标准 SillyTavern World Info JSON
  document.getElementById('wb-btn-export-book')?.addEventListener('click', async () => {
    try {
      const exported = await worldbook.exportWorldInfo(currentBook);
      const payload = {
        name: currentBook,
        entries: exported?.entries || {},
      };
      const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json;charset=utf-8' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `${currentBook.replace(/[\\/:*?"<>|]/g, '_')}.json`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 1500);
      window.toastr.success(`已导出世界书「${currentBook}」`);
    } catch (err) {
      window.toastr.error(`世界书导出失败：${err?.message || err}`);
    }
  });

  // 删除当前选中的自定义世界书（保护主世界书）
  document.getElementById('wb-btn-delete-book')?.addEventListener('click', async () => {
    if (currentBook === worldbook.bookName) {
      window.toastr.warning('主世界书不可删除');
      return;
    }
    const target = currentBook;
    if (!window.confirm(`确定删除自定义世界书「${target}」及其全部条目吗？此操作不可撤销。`)) return;
    worldbook.deleteWorldbook(target);
    const binding = worldbook.getCharWorldbookNames();
    if (binding.additional.includes(target)) {
      worldbook.rebindCharWorldbooks({
        primary: binding.primary,
        additional: binding.additional.filter((n) => n !== target),
      });
    }
    const gBooks = worldbook.getGlobalWorldbookNames();
    if (gBooks.includes(target)) {
      worldbook.rebindGlobalWorldbooks(gBooks.filter((n) => n !== target));
    }
    currentBook = worldbook.bookName;
    selectedUid = null;
    document.getElementById('wb-body-split')?.classList.remove('mobile-editing');
    editorEl.innerHTML = '<div class="dl-wb-empty">点击左侧任意条目即可按需加载并编辑正文</div>';
    await bus.emit(TAVERN_EVENTS.WORLDINFO_UPDATED, currentBook);
    refreshBookSelect();
    renderList();
    window.toastr.info(`已删除世界书「${target}」`);
  });
}
