import { kvStore } from '../core/storage-idb.js?v=1.0.4';
import { collectWorkshopIndexFromGlobalVars } from '../core/workshop-tracker.js?v=1.0.4';
import { buildStExportFilename, serializeSaveToStJsonlBlob, parseSaveBackup } from '../core/save-codec.js?v=1.0.4';
/**
 * 存档管理、酒馆助手脚本管理（TavernHelper Scripts）与 SillyTavern 拓展管理 UI 控制器
 */

function escapeHtml(str) {
  return String(str ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function makeScriptId() {
  return `script_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
}

function normalizeScriptNode(raw) {
  if (!raw || typeof raw !== 'object') return null;
  if (raw.type === 'folder' && Array.isArray(raw.scripts)) {
    return {
      type: 'folder',
      id: raw.id || makeScriptId(),
      name: String(raw.name || '脚本文件夹'),
      enabled: raw.enabled !== false,
      scripts: raw.scripts.map(normalizeScriptNode).filter(Boolean),
    };
  }
  const btns = Array.isArray(raw.button?.buttons)
    ? raw.button.buttons.map((b) => ({
        name: String(b?.name || '按钮'),
        visible: b?.visible !== false,
      }))
    : [];
  const node = {
    type: 'script',
    id: raw.id || makeScriptId(),
    name: String(raw.name || '未命名脚本'),
    enabled: raw.enabled !== false,
    info: String(raw.info || ''),
    content: String(raw.content || ''),
    button: {
      enabled: raw.button ? raw.button.enabled !== false : btns.length > 0,
      buttons: btns,
    },
    data: raw.data && typeof raw.data === 'object' ? raw.data : {},
  };
  if (raw.export_with && typeof raw.export_with === 'object' && !Array.isArray(raw.export_with)) {
    node.export_with = { ...raw.export_with };
  }
  return node;
}

function flattenScripts(trees, pathPrefix = '', out = []) {
  for (const node of trees || []) {
    if (!node) continue;
    if (node.type === 'folder' && Array.isArray(node.scripts)) {
      const nextPrefix = pathPrefix ? `${pathPrefix} / ${node.name}` : node.name;
      flattenScripts(node.scripts, nextPrefix, out);
    } else if (node.type === 'script') {
      out.push({ node, folder: pathPrefix });
    }
  }
  return out;
}

function removeScriptById(trees, id) {
  const result = [];
  for (const node of trees || []) {
    if (!node) continue;
    if (node.id === id) continue;
    if (node.type === 'folder' && Array.isArray(node.scripts)) {
      result.push({ ...node, scripts: removeScriptById(node.scripts, id) });
    } else {
      result.push(node);
    }
  }
  return result;
}

function updateScriptById(trees, id, updater) {
  return (trees || []).map((node) => {
    if (!node) return node;
    if (node.id === id) return updater(node);
    if (node.type === 'folder' && Array.isArray(node.scripts)) {
      return { ...node, scripts: updateScriptById(node.scripts, id, updater) };
    }
    return node;
  });
}

export function initSaveManagerUI({ runtime, listSavedChatIds, renderAllMessages, bus, TAVERN_EVENTS }) {
  const modal = document.getElementById('save-modal');
  const openBtn = document.getElementById('btn-saves');
  const closeBtn = document.getElementById('btn-save-close');
  const saveSelect = document.getElementById('save-select');
  const saveListEl = document.getElementById('save-list');
  const countBadgeEl = document.getElementById('save-count-badge');
  const newBtn = document.getElementById('btn-new-chat');
  const saveLabel = document.getElementById('btn-saves-label');

  const getNs = () => runtime._ns || '';
  const getSaveSummary = (id) => {
    const ns = getNs();
    const key = `${ns}dl_app_chat:${id}`;
    return kvStore.getChatSummary?.(key) || kvStore.getSync(key, null);
  };

  const formatSaveTimestamp = (ts) => {
    const n = Number(ts);
    if (!Number.isFinite(n) || n <= 0) return '';
    const d = new Date(n);
    if (Number.isNaN(d.getTime())) return '';
    const pad = (x) => String(x).padStart(2, '0');
    return `${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}`;
  };

  const formatSaveName = (id, rec = null) => {
    const data = rec || getSaveSummary(id);
    if (data && typeof data.name === 'string' && data.name.trim()) {
      return data.name.trim();
    }
    if (id === 'save_default') return '默认存档';
    const impMatch = /^save_imp_(\d+)$/.exec(id);
    if (impMatch) {
      const t = formatSaveTimestamp(Number(impMatch[1]));
      return t ? `导入存档 ${t}` : '导入存档';
    }
    const tsMatch = /^save_(\d{10,})$/.exec(id);
    if (tsMatch) {
      const t = formatSaveTimestamp(Number(tsMatch[1]));
      return t ? `存档 ${t}` : id.replace(/^save_/, '存档 ');
    }
    return id.replace(/^save_/, '存档 ');
  };

  const extractPreviewText = (rec) => {
    const arr = Array.isArray(rec?.chat) ? rec.chat : [];
    for (let i = arr.length - 1; i >= 0; i--) {
      const raw = String(arr[i]?.mes || '');
      if (!raw.trim()) continue;
      const cleaned = raw
        .replace(/<think>[\s\S]*?<\/think>/gi, ' ')
        .replace(/<UpdateVariable>[\s\S]*?<\/UpdateVariable>/gi, ' ')
        .replace(/```[\s\S]*?```/g, ' ')
        .replace(/<[^>]+>/g, ' ')
        .replace(/\s+/g, ' ')
        .trim();
      if (cleaned) return cleaned.length > 52 ? `${cleaned.slice(0, 52)}…` : cleaned;
    }
    return '暂无正文内容';
  };

  const exportSaveById = async (id) => {
    try {
      const rec = await runtime.getHydratedChatRecord(id);
      if (!rec || !Array.isArray(rec.chat) || rec.chat.length === 0) {
        window.toastr?.warning?.('该存档为空，无法导出');
        return;
      }
      const ns = getNs();
      const wbState = (() => {
        try { return JSON.parse(localStorage.getItem(`${ns}dl_app_wb_state:${id}`) || '{}'); } catch (_) { return {}; }
      })();
      const blob = serializeSaveToStJsonlBlob({
        chat: rec.chat,
        chatVariables: rec.chatVariables || {},
        chatMetadata: rec.chatMetadata || {},
        wbState,
        userName: runtime.getUserName?.() || '你',
        charName: runtime.charName || '斗罗宇宙',
      });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      const dispName = formatSaveName(id, rec).replace(/[\/:*?"<>|]+/g, '_').trim();
      const baseFile = buildStExportFilename(runtime.charName || '斗罗宇宙');
      a.download = dispName ? `${dispName}_${baseFile}` : baseFile;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      setTimeout(() => URL.revokeObjectURL(url), 1000);
      window.toastr?.success?.(`已导出「${formatSaveName(id, rec)}」（共 ${rec.chat.length} 层）`);
    } catch (err) {
      window.toastr?.error?.(err?.message || String(err), '导出存档失败');
    }
  };

  const switchToSave = async (id) => {
    if (id === runtime.chatId) {
      modal?.classList.add('dl-hidden');
      return;
    }
    await runtime.loadChatAsync(id);
    refreshSaveSelect();
    await renderAllMessages();
    await bus.emit(TAVERN_EVENTS.CHAT_CHANGED, id);
    window.toastr?.info?.(`已切换至「${formatSaveName(id)}」`);
    modal?.classList.add('dl-hidden');
  };

  const renameSave = async (id) => {
    const rec = getSaveSummary(id);
    const curName = formatSaveName(id, rec);
    const next = window.prompt('输入新的存档名称（留空则恢复默认命名）：', curName);
    if (next === null) return;
    const trimmed = next.trim().slice(0, 40);
    await runtime.renameChatRecord(id, trimmed);
    kvStore.flushPending();
    refreshSaveSelect();
    window.toastr?.success?.(`存档已重命名为「${formatSaveName(id)}」`);
  };

  const duplicateSave = async (id) => {
    const summary = getSaveSummary(id);
    const newId = `save_${Date.now()}`;
    const copyName = `${formatSaveName(id, summary)} (副本)`.slice(0, 40);
    const ok = await runtime.duplicateChatRecord(id, newId, copyName);
    if (!ok) {
      window.toastr?.warning?.('该存档为空，无法复制');
      return;
    }
    const ns = getNs();
    try {
      const wbRaw = localStorage.getItem(`${ns}dl_app_wb_state:${id}`);
      if (wbRaw != null) localStorage.setItem(`${ns}dl_app_wb_state:${newId}`, wbRaw);
      const chatWbRaw = localStorage.getItem(`${ns}dl_app_chat_wb:${id}`);
      if (chatWbRaw != null) localStorage.setItem(`${ns}dl_app_chat_wb:${newId}`, chatWbRaw);
    } catch (_) {}
    kvStore.flushPending();
    refreshSaveSelect();
    window.toastr?.success?.(`已复制为「${copyName}」`);
  };

  // 按当前仍存在的全部存档轻量摘要重算跨档成就图鉴（O(1) 无需水合百兆存档）
  const reconcileAchievementsWithRemainingSaves = () => {
    const ACH_KEY = '斗罗成就';
    const ACH_LOCAL = 'dl-ach-book';
    const ns = getNs();
    const aliveIds = listSavedChatIds(runtime.cardId).filter((x) => Boolean(getSaveSummary(x) || kvStore.getSync(`${ns}dl_app_chat:${x}`, null)));
    const aliveUnlocked = new Map();
    for (const sid of aliveIds) {
      const unlocked = sid === runtime.chatId
        ? (runtime.chatVariables?.[ACH_KEY]?.解锁 || null)
        : (getSaveSummary(sid)?.unlockedAchievements || kvStore.getSync(`${ns}dl_app_chat:${sid}`, null)?.chatVariables?.[ACH_KEY]?.解锁 || null);
      if (!unlocked || typeof unlocked !== 'object') continue;
      for (const [achName, detail] of Object.entries(unlocked)) {
        const cur = aliveUnlocked.get(achName) || { count: 0, who: '', saveLabel: '' };
        cur.count += 1;
        if (!cur.who && detail?.主角) cur.who = String(detail.主角);
        if (!cur.saveLabel) cur.saveLabel = String(sid).slice(0, 40);
        aliveUnlocked.set(achName, cur);
      }
    }
    const gVars = runtime.getVariables({ type: 'global' }) || {};
    const gBook = (gVars[ACH_KEY] && typeof gVars[ACH_KEY] === 'object' && gVars[ACH_KEY].图鉴) ? gVars[ACH_KEY].图鉴 : {};
    let lBook = {};
    try {
      const rawL = localStorage.getItem(ACH_LOCAL);
      if (rawL) lBook = JSON.parse(rawL)?.图鉴 || {};
    } catch (_) {}
    const mergedOld = Object.assign({}, lBook, gBook);
    const nextBook = {};
    let removedCount = 0;
    for (const [achName, entry] of Object.entries(mergedOld)) {
      const hit = aliveUnlocked.get(achName);
      if (!hit) {
        removedCount += 1;
        continue;
      }
      nextBook[achName] = Object.assign({}, entry, {
        次数: hit.count,
        主角: entry?.主角 || hit.who,
        局: entry?.局 || hit.saveLabel || '本局',
      });
    }
    try {
      localStorage.setItem(ACH_LOCAL, JSON.stringify({ 版本: 1, 图鉴: nextBook }));
    } catch (_) {}
    gVars[ACH_KEY] = { 版本: 1, 图鉴: nextBook };
    runtime.replaceVariables(gVars, { type: 'global' });
    try {
      if (window.DL_SB_ACH && typeof window.DL_SB_ACH === 'object') {
        window.DL_SB_ACH.图鉴 = nextBook;
      }
      window.dispatchEvent(new Event('dl-ext-changed'));
    } catch (_) {}
    return removedCount;
  };

  const deleteSave = async (id) => {
    const summary = getSaveSummary(id);
    const dispName = formatSaveName(id, summary);
    const floors = id === runtime.chatId
      ? runtime.chat.length
      : (Number(summary?.totalFloors) || (Array.isArray(summary?.chat) ? summary.chat.length : 0));
    if (!window.confirm(`确定删除存档「${dispName}」（共 ${floors} 层）？此操作不可撤销。`)) return;
    const ns = getNs();
    await runtime.deleteChatRecord(id);
    try {
      localStorage.removeItem(`${ns}dl_app_wb_state:${id}`);
      localStorage.removeItem(`${ns}dl_app_chat_wb:${id}`);
    } catch (_) {}
    reconcileAchievementsWithRemainingSaves();
    kvStore.flushPending();

    if (id === runtime.chatId) {
      const remaining = listSavedChatIds(runtime.cardId).filter((x) => x !== id && Boolean(getSaveSummary(x) || kvStore.getSync(`${ns}dl_app_chat:${x}`, null)));
      const nextId = remaining.length > 0 ? remaining[0] : `save_${Date.now()}`;
      await runtime.loadChatAsync(nextId);
      kvStore.flushPending();
      refreshSaveSelect();
      await renderAllMessages();
      await bus.emit(TAVERN_EVENTS.CHAT_CHANGED, nextId);
      window.toastr?.info?.(
        remaining.length > 0
          ? `已删除「${dispName}」，并切换至「${formatSaveName(nextId)}」`
          : `已删除最后一个存档「${dispName}」，并自动新建空白存档`
      );
    } else {
      refreshSaveSelect();
      window.toastr?.info?.(`已删除存档「${dispName}」`);
    }
  };

  const refreshSaveSelect = () => {
    const ids = listSavedChatIds(runtime.cardId);
    if (saveSelect) {
      saveSelect.innerHTML = '';
      for (const id of ids) {
        const opt = document.createElement('option');
        opt.value = id;
        opt.textContent = formatSaveName(id);
        if (id === runtime.chatId) opt.selected = true;
        saveSelect.appendChild(opt);
      }
    }
    if (countBadgeEl) countBadgeEl.textContent = `(${ids.length})`;
    if (saveLabel) saveLabel.textContent = '存档';
    if (!saveListEl) return;

    saveListEl.innerHTML = '';
    for (const id of ids) {
      const isActive = id === runtime.chatId;
      const sum = getSaveSummary(id);
      const dispName = formatSaveName(id, isActive ? { name: runtime.chatName } : sum);
      const floors = isActive
        ? runtime.chat.length
        : (Number(sum?.totalFloors) || (Array.isArray(sum?.chat) ? sum.chat.length : 0));
      const updatedStr = formatSaveTimestamp(sum?.updatedAt || (isActive ? Date.now() : 0));
      const preview = isActive
        ? extractPreviewText({ chat: runtime.chat })
        : (sum?.preview || (Array.isArray(sum?.chat) ? extractPreviewText(sum) : '暂无正文内容'));

      const card = document.createElement('div');
      card.className = `dl-save-item${isActive ? ' is-active' : ''}`;
      card.innerHTML = `
        <div class="dl-save-item-main" data-save-act="switch">
          <div class="dl-save-item-head">
            <span class="dl-save-item-title">${escapeHtml(dispName)}</span>
            ${isActive ? '<span class="dl-save-active-tag">当前</span>' : ''}
          </div>
          <div class="dl-save-item-meta">共 ${floors} 层${updatedStr ? ` · 更新于 ${escapeHtml(updatedStr)}` : ''}</div>
          <div class="dl-save-item-preview">${escapeHtml(preview)}</div>
        </div>
        <div class="dl-save-item-actions">
          <button type="button" class="dl-btn" data-save-act="rename">改名</button>
          <button type="button" class="dl-btn" data-save-act="duplicate">复制</button>
          <button type="button" class="dl-btn" data-save-act="export">导出</button>
          <button type="button" class="dl-btn dl-btn-danger" data-save-act="delete">删除</button>
        </div>
      `;
      card.querySelector('[data-save-act="switch"]')?.addEventListener('click', () => switchToSave(id));
      card.querySelector('[data-save-act="rename"]')?.addEventListener('click', () => renameSave(id));
      card.querySelector('[data-save-act="duplicate"]')?.addEventListener('click', () => duplicateSave(id));
      card.querySelector('[data-save-act="export"]')?.addEventListener('click', () => exportSaveById(id));
      card.querySelector('[data-save-act="delete"]')?.addEventListener('click', () => deleteSave(id));
      saveListEl.appendChild(card);
    }
  };

  refreshSaveSelect();

  openBtn?.addEventListener('click', () => {
    refreshSaveSelect();
    modal?.classList.remove('dl-hidden');
  });
  closeBtn?.addEventListener('click', () => modal?.classList.add('dl-hidden'));

  saveSelect?.addEventListener('change', async () => {
    await switchToSave(saveSelect.value);
  });

  newBtn?.addEventListener('click', async () => {
    const customName = window.prompt('输入新存档名称（直接确定使用默认时间命名）：', '');
    if (customName === null) return;
    const id = `save_${Date.now()}`;
    await runtime.loadChatAsync(id, { name: customName.trim().slice(0, 40) });
    kvStore.flushPending();
    refreshSaveSelect();
    await renderAllMessages();
    await bus.emit(TAVERN_EVENTS.CHAT_CHANGED, id);
    window.toastr?.info?.(`已新建存档「${formatSaveName(id)}」`);
    modal?.classList.add('dl-hidden');
  });

  document.getElementById('btn-reconcile-ach')?.addEventListener('click', () => {
    const removed = reconcileAchievementsWithRemainingSaves();
    kvStore.flushPending();
    window.toastr?.success?.(removed > 0 ? `已清理 ${removed} 条已删存档的残留成就记录` : '成就图鉴与现存存档一致，无失效残留');
  });
  document.getElementById('btn-export-save')?.addEventListener('click', () => {
    exportSaveById(runtime.chatId);
  });

  // 导入存档备份（支持本 App 导出的 JSON 备份与 SillyTavern 原生 .jsonl 聊天导出）
  const importFileEl = document.getElementById('save-import-file');
  document.getElementById('btn-import-save')?.addEventListener('click', () => importFileEl?.click());
  importFileEl?.addEventListener('change', async () => {
    const file = importFileEl.files?.[0];
    importFileEl.value = '';
    if (!file) return;
    try {
      const raw = (await file.text()).trim();
      const parsed = parseSaveBackup(raw, {
        defaultUserName: runtime.getUserName?.() || '你',
        defaultCharName: runtime.charName || '斗罗宇宙',
      });
      const importedChat = parsed.chat;
      const importedVars = parsed.chatVariables;
      const importedMeta = parsed.chatMetadata;
      const importedWbState = parsed.wbState;

      if (!Array.isArray(importedChat) || importedChat.length === 0) {
        throw new Error('文件中未找到有效的聊天楼层数据');
      }

      const newId = `save_imp_${Date.now()}`;
      const baseName = String(file.name || '').replace(/\.(jsonl|json)$/i, '').trim().slice(0, 40);
      const ns = getNs();
      await runtime.importChatRecord(newId, {
        chat: importedChat,
        chatVariables: importedVars,
        chatMetadata: importedMeta,
        name: baseName || '',
      });
      if (importedWbState && typeof importedWbState === 'object') {
        try { localStorage.setItem(`${ns}dl_app_wb_state:${newId}`, JSON.stringify(importedWbState)); } catch (_) {}
      }
      await runtime.loadChatAsync(newId);
      refreshSaveSelect();
      await renderAllMessages();
      await bus.emit(TAVERN_EVENTS.CHAT_CHANGED, newId);
      modal?.classList.add('dl-hidden');
      window.toastr?.success?.(`已导入为「${formatSaveName(newId)}」（共 ${importedChat.length} 层）`);
    } catch (err) {
      window.toastr?.error?.(err?.message || String(err), '导入存档失败');
    }
  });

  return { refreshSaveSelect };
}
export function initScriptManagerUI({ runtime, cardMeta, bus }) {
  const modal = document.getElementById('script-modal');
  const openBtn = document.getElementById('btn-scripts');
  const closeBtn = document.getElementById('btn-script-close');
  const tabBtns = modal?.querySelectorAll('[data-sc-tab]');
  const tabGlobalBtn = document.getElementById('sc-tab-global');
  const tabPresetBtn = document.getElementById('sc-tab-preset');
  const tabCardBtn = document.getElementById('sc-tab-card');
  const paneCustom = document.getElementById('sc-pane-custom');
  const panePreset = document.getElementById('sc-pane-preset');
  const paneCard = document.getElementById('sc-pane-card');

  const splitEl = document.getElementById('sc-split');
  const searchInput = document.getElementById('sc-search');
  const listEl = document.getElementById('sc-list');
  const presetListEl = document.getElementById('sc-preset-list');
  const editorEmpty = document.getElementById('sc-editor-empty');
  const editorBody = document.getElementById('sc-editor-body');
  const mobileBackBtn = document.getElementById('btn-sc-mobile-back');

  const importBtn = document.getElementById('btn-sc-import');
  const importInput = document.getElementById('sc-import-file');
  const newBtn = document.getElementById('btn-sc-new');
  const exportBtn = document.getElementById('btn-sc-export');

  const edName = document.getElementById('sc-ed-name');
  const edEnabled = document.getElementById('sc-ed-enabled');
  const edInfo = document.getElementById('sc-ed-info');
  const edBtnEnabled = document.getElementById('sc-ed-btn-enabled');
  const edBtnList = document.getElementById('sc-ed-btn-list');
  const edBtnAdd = document.getElementById('btn-sc-add-btn');
  const edContent = document.getElementById('sc-ed-content');
  const edSaveBtn = document.getElementById('btn-sc-save');
  const edDelBtn = document.getElementById('btn-sc-delete');
  const edMoveScopeBtn = document.getElementById('btn-sc-move-scope');

  let activeTab = 'global'; // 'global' | 'preset' | 'card'
  const selectedIdByScope = { global: null, card: null };
  let draftButtons = [];
  const builtinCodeCache = new Map();

  const getSelectedId = () => (activeTab === 'global' || activeTab === 'card' ? selectedIdByScope[activeTab] : null);
  const setSelectedId = (id) => {
    if (activeTab === 'global' || activeTab === 'card') {
      selectedIdByScope[activeTab] = id || null;
    }
  };

  const getActiveTrees = () => (activeTab === 'global' ? (runtime.globalScriptTrees || []) : (runtime.scriptTrees || []));
  const saveActiveTrees = async (nextTrees) => {
    if (activeTab === 'global') {
      if (typeof runtime.saveAndReloadGlobalScriptTrees === 'function') {
        await runtime.saveAndReloadGlobalScriptTrees(nextTrees);
      } else {
        runtime.globalScriptTrees = nextTrees;
      }
      return;
    }
    await runtime.saveAndReloadScriptTrees(nextTrees);
  };

  const findCardScript = (node, forceCardCheck = false) => {
    if (!node || (!forceCardCheck && activeTab !== 'card')) return null;
    const list = cardMeta?.scripts || [];
    return list.find((s) => (s.id || `script_${s.index}`) === node.id || `script_${s.index}` === node.id)
      || list.find((s) => s.name === node.name)
      || null;
  };

  const getEffectiveButtons = (node, cardSc = null) => {
    if (Array.isArray(node?.button?.buttons) && node.button.buttons.length > 0) {
      return node.button.buttons;
    }
    const live = runtime.scriptButtonsMap?.get(node?.name);
    if (Array.isArray(live) && live.length > 0) return live;
    if (cardSc) {
      return (cardMeta?.buttons || [])
        .filter((b) => b.script === node?.name)
        .map((b) => ({ name: b.name, visible: b.visible !== false }));
    }
    return [];
  };

  const formatSizeLabel = (node, cardSc) => {
    if (node?.content && node.content.length > 0 && !(cardSc?.file && node._builtinMirror)) {
      return `${node.content.length} 字符`;
    }
    if (cardSc?.sizeBytes) {
      return cardSc.sizeBytes >= 1024
        ? `${(cardSc.sizeBytes / 1024).toFixed(1)} KB（内置）`
        : `${cardSc.sizeBytes} B（内置）`;
    }
    if (node?.content && node.content.length > 0) {
      return `${node.content.length} 字符`;
    }
    return '0 字符';
  };

  const updateTabLabels = () => {
    const globalCount = flattenScripts(runtime.globalScriptTrees || []).length;
    const presetCount = (runtime.presetEngine?.getActiveHelperScripts?.() || []).length;
    const cardCount = flattenScripts(runtime.scriptTrees || []).length;
    if (tabGlobalBtn) tabGlobalBtn.textContent = `全局脚本 (${globalCount})`;
    if (tabPresetBtn) tabPresetBtn.textContent = `预设脚本 (${presetCount})`;
    if (tabCardBtn) tabCardBtn.textContent = `角色卡/工坊 (${cardCount})`;
  };

  const setActiveTab = (rawTab) => {
    const tab = rawTab === 'custom' ? 'global' : (rawTab || 'global');
    activeTab = tab;
    if (searchInput) searchInput.value = '';
    splitEl?.classList.remove('editing');
    tabBtns?.forEach((b) => b.classList.toggle('active', b.dataset.scTab === tab));
    const isTreeScope = tab === 'global' || tab === 'card';
    paneCustom?.classList.toggle('dl-hidden', !isTreeScope);
    panePreset?.classList.toggle('dl-hidden', tab !== 'preset');
    paneCard?.classList.add('dl-hidden');
    updateTabLabels();
    if (isTreeScope) {
      renderScopeTreeList();
    } else if (tab === 'preset') {
      renderPresetList();
    }
  };

  tabBtns?.forEach((b) => {
    b.addEventListener('click', () => setActiveTab(b.dataset.scTab));
  });

  searchInput?.addEventListener('input', () => renderScopeTreeList());

  const renderDraftButtons = () => {
    if (!edBtnList) return;
    if (!draftButtons.length) {
      edBtnList.innerHTML = '<div class="dl-wb-hint">暂无自定义按钮，点击上方「+ 添加按钮」可创建。</div>';
      return;
    }
    edBtnList.innerHTML = '';
    draftButtons.forEach((btn, idx) => {
      const row = document.createElement('div');
      row.className = 'dl-sc-btn-row';
      row.innerHTML = `
        <input type="checkbox" ${btn.visible !== false ? 'checked' : ''} title="是否在快捷栏显示" />
        <input type="text" value="${escapeHtml(btn.name)}" placeholder="按钮名称" />
        <button type="button" class="dl-btn dl-btn-danger">删</button>
      `;
      const chk = row.querySelector('input[type="checkbox"]');
      const txt = row.querySelector('input[type="text"]');
      const rm = row.querySelector('button');
      chk.addEventListener('change', () => { draftButtons[idx].visible = chk.checked; });
      txt.addEventListener('input', () => { draftButtons[idx].name = txt.value; });
      rm.addEventListener('click', () => {
        draftButtons.splice(idx, 1);
        renderDraftButtons();
      });
      edBtnList.appendChild(row);
    });
  };

  const syncEditorActionButtons = (sc, cardSc) => {
    if (edDelBtn) {
      if (cardSc) {
        const hasCustomEdit = Boolean(sc?.content && String(sc.content).trim() && !(cardSc.file && sc._builtinMirror));
        if (hasCustomEdit) {
          edDelBtn.disabled = false;
          edDelBtn.textContent = '还原默认';
          edDelBtn.title = '清除自定义修改，恢复角色卡内置脚本源码';
        } else {
          edDelBtn.disabled = true;
          edDelBtn.textContent = '内置不可删';
          edDelBtn.title = '角色卡内置脚本不可直接删除，可取消勾选禁用';
        }
      } else {
        edDelBtn.disabled = false;
        edDelBtn.textContent = '删除脚本';
        edDelBtn.title = '';
      }
    }
    if (edMoveScopeBtn) {
      if (!sc) {
        edMoveScopeBtn.classList.add('dl-hidden');
      } else {
        edMoveScopeBtn.classList.remove('dl-hidden');
        if (activeTab === 'global') {
          edMoveScopeBtn.textContent = '移至角色卡';
          edMoveScopeBtn.title = '将该全局脚本移入当前角色卡/工坊';
        } else if (cardSc) {
          edMoveScopeBtn.textContent = '复制到全局';
          edMoveScopeBtn.title = '复制一份独立副本到全局脚本（保留当前角色卡内置脚本不动）';
        } else {
          edMoveScopeBtn.textContent = '移至全局';
          edMoveScopeBtn.title = '将该通用脚本移至全局脚本，切换任何角色卡均保留并自动生效';
        }
      }
    }
  };

  const renderEditor = async () => {
    const curSelId = getSelectedId();
    const flat = flattenScripts(getActiveTrees());
    const found = flat.find((x) => x.node.id === curSelId);
    if (!found) {
      editorEmpty?.classList.remove('dl-hidden');
      editorBody?.classList.add('dl-hidden');
      splitEl?.classList.remove('editing');
      syncEditorActionButtons(null, null);
      return;
    }
    const sc = found.node;
    const cardSc = findCardScript(sc);
    const effBtns = getEffectiveButtons(sc, cardSc);
    editorEmpty?.classList.add('dl-hidden');
    editorBody?.classList.remove('dl-hidden');
    syncEditorActionButtons(sc, cardSc);

    const effEnabled = cardSc
      ? (sc.enabled !== false && runtime.isCardScriptEnabled(cardSc.name))
      : (sc.enabled !== false);
    edName.value = sc.name || '';
    edEnabled.checked = effEnabled;
    edInfo.value = sc.info || cardSc?.info || '';
    edBtnEnabled.checked = sc.button?.enabled || effBtns.length > 0;
    draftButtons = effBtns.map((b) => ({ name: b.name || '', visible: b.visible !== false }));
    renderDraftButtons();

    if (sc.content && sc.content.length > 0) {
      edContent.value = sc.content;
    } else if (cardSc?.file) {
      if (builtinCodeCache.has(cardSc.file)) {
        edContent.value = builtinCodeCache.get(cardSc.file);
      } else {
        edContent.value = '// 正在加载内置脚本源码...';
        try {
          const res = await fetch(`./${cardSc.file}`);
          if (res.ok) {
            const text = await res.text();
            builtinCodeCache.set(cardSc.file, text);
            if (getSelectedId() === sc.id) edContent.value = text;
          } else if (getSelectedId() === sc.id) {
            edContent.value = '// 加载内置脚本失败';
          }
        } catch (e) {
          if (getSelectedId() === sc.id) edContent.value = `// 加载内置脚本失败: ${e.message}`;
        }
      }
    } else {
      edContent.value = '';
    }
  };

  const renderScopeTreeList = () => {
    updateTabLabels();
    if (!listEl) return;
    const flatAll = flattenScripts(getActiveTrees());
    const q = (searchInput?.value || '').trim().toLowerCase();
    const wsIndex = activeTab === 'card' ? collectWorkshopIndexFromGlobalVars(runtime.globalVars) : null;

    const filtered = flatAll.filter(({ node, folder }) => {
      if (!q) return true;
      const wsInfo = (wsIndex && node.id != null) ? wsIndex.scripts.get(String(node.id)) : null;
      return (
        String(node.name || '').toLowerCase().includes(q) ||
        String(folder || '').toLowerCase().includes(q) ||
        String(wsInfo?.workTitle || '').toLowerCase().includes(q)
      );
    });

    if (!filtered.length) {
      const emptyMsg = q
        ? '未找到匹配的脚本'
        : activeTab === 'global'
          ? '暂无全局脚本。点击上方「导入脚本 / + 新建脚本」添加通用脚本，或切到「角色卡/工坊」将已有通用脚本一键「移至全局」（换角色卡不丢失）。'
          : '当前角色卡暂无内置或工坊脚本，可点击上方「导入脚本」或前往「创意工坊」导入。';
      listEl.innerHTML = `<div class="dl-wb-hint" style="padding:14px;line-height:1.6;">${emptyMsg}</div>`;
      renderEditor();
      return;
    }

    const curSelId = getSelectedId();
    listEl.innerHTML = '';
    for (const { node, folder } of filtered) {
      const item = document.createElement('div');
      item.className = `dl-pr-item${node.id === curSelId ? ' selected' : ''}`;
      const cardSc = findCardScript(node);
      const wsInfo = (wsIndex && node.id != null) ? wsIndex.scripts.get(String(node.id)) : null;
      const effBtns = getEffectiveButtons(node, cardSc);
      const btnCount = effBtns.length;
      const sizeLabel = formatSizeLabel(node, cardSc);
      const effEnabled = cardSc
        ? (node.enabled !== false && runtime.isCardScriptEnabled(cardSc.name))
        : (node.enabled !== false);

      let badgeHtml = '';
      if (wsInfo) {
        badgeHtml = `<span class="dl-ws-badge" title="来自创意工坊：${escapeHtml(wsInfo.workTitle)}">创意工坊</span>`;
      } else if (cardSc) {
        badgeHtml = '<span class="dl-ws-badge" style="background:rgba(148,163,184,0.16);color:var(--text,#e5e7eb);border-color:rgba(148,163,184,0.32);">角色卡内置</span>';
      } else if (activeTab === 'global') {
        badgeHtml = '<span class="dl-ws-badge" style="opacity:.85;">全局</span>';
      }
      const wsSub = wsInfo ? `工坊：${escapeHtml(wsInfo.workTitle)} · ` : '';
      const idxPrefix = cardSc && cardSc.index != null ? `#${String(cardSc.index).padStart(2, '0')} ` : '';

      item.innerHTML = `
        <input type="checkbox" ${effEnabled ? 'checked' : ''} />
        <div class="dl-pr-item-main">
          <div class="dl-pr-item-title">${idxPrefix}${escapeHtml(node.name || '未命名脚本')}${badgeHtml}</div>
          <div class="dl-wb-hint">${wsSub}${folder ? escapeHtml(folder) + ' · ' : ''}${btnCount} 个按钮 · ${sizeLabel}</div>
        </div>
      `;
      const chk = item.querySelector('input[type="checkbox"]');
      chk.addEventListener('click', (e) => e.stopPropagation());
      chk.addEventListener('change', async () => {
        if (cardSc) runtime.setCardScriptEnabled(cardSc.name, chk.checked);
        const next = updateScriptById(getActiveTrees(), node.id, (n) => ({ ...n, enabled: chk.checked }));
        await saveActiveTrees(next);
        const rebootTip = cardSc && !chk.checked ? '（内置脚本禁用后重启应用完全卸载）' : '';
        window.toastr?.info?.(`${node.name} 已${chk.checked ? '启用' : '禁用'}${rebootTip}`);
        renderScopeTreeList();
      });
      item.addEventListener('click', () => {
        setSelectedId(node.id);
        splitEl?.classList.add('editing');
        renderScopeTreeList();
      });
      listEl.appendChild(item);
    }
    renderEditor();
  };

  const renderPresetList = () => {
    updateTabLabels();
    if (!presetListEl) return;
    const pe = runtime.presetEngine;
    const presetName = pe?.getLoadedPresetName?.() || '默认预设';
    const scripts = pe?.getActiveHelperScripts?.() || [];
    presetListEl.innerHTML = '';

    const head = document.createElement('div');
    head.className = 'dl-wb-hint';
    head.style.cssText = 'padding:6px 4px 10px;display:flex;justify-content:space-between;align-items:center;gap:8px;flex-wrap:wrap;';
    const globalEnabled = pe?.options?.enablePresetScripts !== false;
    head.innerHTML = `<span>当前预设：<b>${escapeHtml(presetName)}</b>（共 ${scripts.length} 个内置脚本）</span>`;
    if (pe?.saveOptions) {
      const gLbl = document.createElement('label');
      gLbl.className = 'dl-check-row';
      gLbl.style.margin = '0';
      gLbl.innerHTML = `<input type="checkbox" ${globalEnabled ? 'checked' : ''} /><span>允许自动运行预设脚本</span>`;
      const gChk = gLbl.querySelector('input');
      gChk.addEventListener('change', async () => {
        pe.saveOptions({ enablePresetScripts: gChk.checked });
        if (gChk.checked) await runtime.loadPresetScripts?.();
        window.toastr?.info?.(`预设内置脚本总开关已${gChk.checked ? '开启' : '关闭'}`);
      });
      head.appendChild(gLbl);
    }
    presetListEl.appendChild(head);

    if (!scripts.length) {
      const empty = document.createElement('div');
      empty.className = 'dl-wb-hint';
      empty.style.padding = '14px';
      empty.textContent = '当前加载的预设未附带任何酒馆助手内置脚本。';
      presetListEl.appendChild(empty);
      return;
    }

    for (const sc of scripts) {
      const enabled = sc.enabled !== false;
      const kb = (sc.content?.length || 0) >= 1024
        ? `${((sc.content?.length || 0) / 1024).toFixed(1)} KB`
        : `${sc.content?.length || 0} 字符`;
      const btnCount = Array.isArray(sc.button?.buttons) ? sc.button.buttons.length : 0;
      const row = document.createElement('div');
      row.className = 'dl-ext-card';
      row.style.flexDirection = 'column';
      row.style.alignItems = 'stretch';
      row.innerHTML = `
        <div style="display:flex;justify-content:space-between;align-items:center;gap:10px;flex-wrap:wrap;">
          <div class="dl-ext-meta" style="min-width:0;flex:1;">
            <div class="dl-ext-title">${escapeHtml(sc.name || '未命名预设脚本')}</div>
            <div class="dl-wb-hint">来自预设「${escapeHtml(presetName)}」 · ${btnCount} 个按钮 · ${kb}</div>
          </div>
          <div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap;">
            <button type="button" class="dl-btn" data-act="run">立即运行</button>
            <button type="button" class="dl-btn" data-act="code">查看代码</button>
            <label class="dl-check-row" style="margin:0;">
              <input type="checkbox" ${enabled ? 'checked' : ''} />
              <span>${enabled ? '已启用' : '已禁用'}</span>
            </label>
          </div>
        </div>
        <pre class="dl-hidden" style="margin:8px 0 0;padding:8px;max-height:220px;overflow:auto;font-size:11px;line-height:1.45;background:rgba(0,0,0,0.22);border-radius:6px;white-space:pre-wrap;word-break:break-all;"></pre>
      `;
      const pre = row.querySelector('pre');
      const runBtn = row.querySelector('[data-act="run"]');
      const codeBtn = row.querySelector('[data-act="code"]');
      const chk = row.querySelector('input[type="checkbox"]');
      const lbl = chk.nextElementSibling;

      runBtn.addEventListener('click', async () => {
        try {
          if (typeof runtime.loadPresetHelperScript === 'function') {
            await runtime.loadPresetHelperScript(sc);
          } else {
            await runtime.loadPresetScripts?.();
          }
          window.toastr?.success?.(`已运行预设脚本「${sc.name || '未命名'}」`);
        } catch (err) {
          window.toastr?.error?.(err?.message || String(err), '运行预设脚本失败');
        }
      });

      codeBtn.addEventListener('click', () => {
        const show = pre.classList.contains('dl-hidden');
        if (show && !pre.textContent) pre.textContent = String(sc.content || '');
        pre.classList.toggle('dl-hidden', !show);
        codeBtn.textContent = show ? '收起代码' : '查看代码';
      });

      chk.addEventListener('change', async () => {
        await pe?.setHelperScriptEnabled?.(sc.id || sc.name, chk.checked);
        lbl.textContent = chk.checked ? '已启用' : '已禁用';
        if (chk.checked) {
          await runtime.loadPresetScripts?.();
          window.toastr?.info?.(`预设脚本「${sc.name || '未命名'}」已启用`);
        } else {
          window.toastr?.info?.(`预设脚本「${sc.name || '未命名'}」已禁用，重启应用后生效`);
        }
      });

      presetListEl.appendChild(row);
    }
  };

  openBtn?.addEventListener('click', () => {
    splitEl?.classList.remove('editing');
    setActiveTab(activeTab || 'global');
    renderPresetList();
    modal?.classList.remove('dl-hidden');
  });
  closeBtn?.addEventListener('click', () => modal?.classList.add('dl-hidden'));
  mobileBackBtn?.addEventListener('click', () => splitEl?.classList.remove('editing'));

  edBtnAdd?.addEventListener('click', () => {
    draftButtons.push({ name: '新按钮', visible: true });
    renderDraftButtons();
  });

  newBtn?.addEventListener('click', async () => {
    const curTrees = getActiveTrees();
    const prefix = activeTab === 'global' ? '全局脚本' : '自定义脚本';
    const sc = normalizeScriptNode({
      type: 'script',
      name: `${prefix} ${flattenScripts(curTrees).length + 1}`,
      enabled: true,
      info: '',
      content: '// 在此编写酒馆助手 (TavernHelper) 脚本\nconsole.log("脚本已运行");\n',
      button: { enabled: false, buttons: [] },
    });
    const next = [...curTrees, sc];
    await saveActiveTrees(next);
    setSelectedId(sc.id);
    splitEl?.classList.add('editing');
    renderScopeTreeList();
    window.toastr?.success?.(`已在「${activeTab === 'global' ? '全局脚本' : '角色卡/工坊'}」新建脚本`);
  });

  edSaveBtn?.addEventListener('click', async () => {
    const curSelId = getSelectedId();
    if (!curSelId) return;
    const flat = flattenScripts(getActiveTrees());
    const found = flat.find((x) => x.node.id === curSelId);
    const cardSc = found ? findCardScript(found.node) : null;
    const cleanName = edName.value.trim() || '未命名脚本';
    const cleanBtns = draftButtons.filter((b) => b.name.trim()).map((b) => ({ name: b.name.trim(), visible: b.visible !== false }));
    if (cardSc) {
      runtime.setCardScriptEnabled(cardSc.name, edEnabled.checked);
    }
    const next = updateScriptById(getActiveTrees(), curSelId, (n) => ({
      ...n,
      name: cleanName,
      enabled: edEnabled.checked,
      info: edInfo.value,
      content: edContent.value,
      button: {
        enabled: edBtnEnabled.checked,
        buttons: cleanBtns,
      },
    }));
    runtime.scriptButtonsMap?.set(cleanName, cleanBtns);
    await saveActiveTrees(next);
    renderScopeTreeList();
    window.toastr?.success?.('脚本已保存并重载生效');
  });

  edDelBtn?.addEventListener('click', async () => {
    const curSelId = getSelectedId();
    if (!curSelId) return;
    const flat = flattenScripts(getActiveTrees());
    const found = flat.find((x) => x.node.id === curSelId);
    if (!found) return;
    const cardSc = findCardScript(found.node);
    if (cardSc) {
      if (!window.confirm(`确定将角色卡内置脚本「${cardSc.name}」恢复为默认源码吗？`)) return;
      const next = updateScriptById(getActiveTrees(), curSelId, (n) => {
        const copy = {
          ...n,
          name: cardSc.name,
          info: cardSc.info || '',
          content: cardSc.content || '',
          button: cardSc.button || { enabled: Boolean((cardSc.buttons || []).length), buttons: cardSc.buttons || [] },
        };
        delete copy._builtinMirror;
        return copy;
      });
      await saveActiveTrees(next);
      renderScopeTreeList();
      window.toastr?.info?.(`已恢复「${cardSc.name}」内置默认内容，重启后彻底生效`);
      return;
    }
    if (!window.confirm(`确定删除脚本「${found.node.name}」？`)) return;
    const next = removeScriptById(getActiveTrees(), curSelId);
    setSelectedId(null);
    await saveActiveTrees(next);
    renderScopeTreeList();
    window.toastr?.info?.('已删除脚本');
  });

  edMoveScopeBtn?.addEventListener('click', async () => {
    const curSelId = getSelectedId();
    if (!curSelId) return;
    const flat = flattenScripts(getActiveTrees());
    const found = flat.find((x) => x.node.id === curSelId);
    if (!found) return;
    const sc = found.node;
    const cardSc = findCardScript(sc);
    const cleanName = edName.value.trim() || sc.name || '未命名脚本';
    const cleanBtns = draftButtons.filter((b) => b.name.trim()).map((b) => ({ name: b.name.trim(), visible: b.visible !== false }));

    let resolvedContent = edContent.value || sc.content || '';
    if (!resolvedContent && cardSc?.file) {
      try {
        const res = await fetch(`./${cardSc.file}`);
        if (res.ok) resolvedContent = await res.text();
      } catch (_) {}
    }

    const migrateScriptVarMap = (fromMap, toMap, keysToMove, removeSource = false) => {
      if (!fromMap || !toMap) return false;
      let touched = false;
      for (const k of keysToMove) {
        if (!k) continue;
        if (fromMap[k] !== undefined) {
          toMap[k] = JSON.parse(JSON.stringify(fromMap[k]));
          if (removeSource) delete fromMap[k];
          touched = true;
        }
      }
      return touched;
    };

    if (activeTab === 'global') {
      const targetTrees = [...(runtime.scriptTrees || [])];
      const movedNode = normalizeScriptNode({
        ...sc,
        id: flattenScripts(targetTrees).some((x) => x.node.id === sc.id) ? makeScriptId() : sc.id,
        name: cleanName,
        enabled: edEnabled.checked,
        info: edInfo.value,
        content: resolvedContent,
        button: { enabled: edBtnEnabled.checked, buttons: cleanBtns },
      });
      targetTrees.push(movedNode);
      if (migrateScriptVarMap(runtime.globalScriptVariables, runtime.scriptVariables, [sc.id, sc.name, cleanName], true)) {
        runtime._saveJSON?.('dl_app_global_script_vars_v1', runtime.globalScriptVariables);
        runtime._saveJSON?.(`${runtime._ns || ''}dl_app_script_vars_v1`, runtime.scriptVariables);
      }
      const nextGlobal = removeScriptById(runtime.globalScriptTrees || [], curSelId);
      setSelectedId(null);
      selectedIdByScope.card = movedNode.id;
      await runtime.saveAndReloadGlobalScriptTrees?.(nextGlobal);
      await runtime.saveAndReloadScriptTrees(targetTrees);
      renderScopeTreeList();
      window.toastr?.success?.(`已将「${movedNode.name}」移至当前角色卡/工坊`);
      return;
    }

    // activeTab === 'card'：内置脚本复制副本，自定义/工坊通用脚本直接迁移至全局脚本
    const globalTrees = [...(runtime.globalScriptTrees || [])];
    const copyOnly = Boolean(cardSc);
    const existingGlobalFlat = flattenScripts(globalTrees);
    const dupGlobal = existingGlobalFlat.find((x) => x.node.name === cleanName);
    const targetNode = normalizeScriptNode({
      ...sc,
      id: dupGlobal ? dupGlobal.node.id : ((copyOnly || existingGlobalFlat.some((x) => x.node.id === sc.id)) ? makeScriptId() : sc.id),
      name: cleanName,
      enabled: edEnabled.checked,
      info: edInfo.value,
      content: resolvedContent,
      button: { enabled: edBtnEnabled.checked, buttons: cleanBtns },
    });
    const nextGlobal = dupGlobal
      ? updateScriptById(globalTrees, dupGlobal.node.id, () => targetNode)
      : [...globalTrees, targetNode];

    if (migrateScriptVarMap(runtime.scriptVariables, runtime.globalScriptVariables, [sc.id, sc.name, cleanName], !copyOnly)) {
      runtime._saveJSON?.('dl_app_global_script_vars_v1', runtime.globalScriptVariables);
      if (!copyOnly) runtime._saveJSON?.(`${runtime._ns || ''}dl_app_script_vars_v1`, runtime.scriptVariables);
    }

    selectedIdByScope.global = targetNode.id;
    await runtime.saveAndReloadGlobalScriptTrees?.(nextGlobal);

    if (copyOnly) {
      updateTabLabels();
      window.toastr?.success?.(`已复制「${targetNode.name}」到全局脚本（换角色卡不丢失）`);
      return;
    }

    const nextCard = removeScriptById(runtime.scriptTrees || [], curSelId);
    setSelectedId(null);
    await runtime.saveAndReloadScriptTrees(nextCard);
    renderScopeTreeList();
    window.toastr?.success?.(`已将「${targetNode.name}」移至全局脚本（换角色卡不丢失）`);
  });

  importBtn?.addEventListener('click', () => importInput?.click());
  importInput?.addEventListener('change', async () => {
    const files = Array.from(importInput.files || []);
    importInput.value = '';
    if (!files.length) return;
    const added = [];
    for (const file of files) {
      try {
        const text = await file.text();
        if (file.name.toLowerCase().endsWith('.js')) {
          added.push(normalizeScriptNode({
            type: 'script',
            name: file.name.replace(/\.js$/i, ''),
            enabled: true,
            content: text,
          }));
        } else {
          const parsed = JSON.parse(text);
          const arr = Array.isArray(parsed)
            ? parsed
            : Array.isArray(parsed?.scripts)
              ? parsed.scripts
              : [parsed];
          for (const item of arr) {
            const norm = normalizeScriptNode(item);
            if (norm) added.push(norm);
          }
        }
      } catch (err) {
        window.toastr?.error?.(`导入 ${file.name} 失败: ${err.message}`);
      }
    }
    if (added.length) {
      let next = [...getActiveTrees()];
      let replacedCount = 0;
      for (const item of added) {
        const flat = flattenScripts(next);
        const dup = item.type === 'script'
          ? flat.find((x) => (item.id && x.node.id === item.id) || (item.name && x.node.name === item.name))
          : null;
        if (dup) {
          next = updateScriptById(next, dup.node.id, () => ({ ...item, id: dup.node.id }));
          item.id = dup.node.id;
          replacedCount++;
        } else {
          next.push(item);
        }
      }

      // 自动停用另一作用域（全局 vs 角色卡/工坊）中同 UUID 或同名的非内置旧副本，防止重启后后加载作用域用旧版覆盖新版
      let crossDisabledCount = 0;
      const otherScope = activeTab === 'global' ? 'card' : (activeTab === 'card' ? 'global' : null);
      if (otherScope) {
        let otherTrees = [...(otherScope === 'card' ? (runtime.scriptTrees || []) : (runtime.globalScriptTrees || []))];
        const otherFlat = flattenScripts(otherTrees);
        for (const item of added) {
          if (item.type !== 'script') continue;
          for (const x of otherFlat) {
            if (x.node.enabled === false || x.node._builtinMirror) continue;
            if (otherScope === 'card' && findCardScript(x.node, true)) continue;
            const sameId = Boolean(item.id && x.node.id === item.id);
            const sameName = Boolean(item.name && x.node.name === item.name);
            if (sameId || sameName) {
              otherTrees = updateScriptById(otherTrees, x.node.id, (oldNode) => ({ ...oldNode, enabled: false }));
              crossDisabledCount++;
            }
          }
        }
        if (crossDisabledCount > 0) {
          if (otherScope === 'card') {
            await runtime.saveAndReloadScriptTrees(otherTrees);
          } else if (typeof runtime.saveAndReloadGlobalScriptTrees === 'function') {
            await runtime.saveAndReloadGlobalScriptTrees(otherTrees);
          } else {
            runtime.globalScriptTrees = otherTrees;
          }
        }
      }

      await saveActiveTrees(next);
      setSelectedId(added[0].type === 'script' ? added[0].id : null);
      updateTabLabels();
      renderScopeTreeList();
      const scopeName = activeTab === 'global' ? '全局脚本' : '角色卡/工坊';
      const crossSuffix = crossDisabledCount > 0 ? `，并自动停用另一作用域 ${crossDisabledCount} 个同名旧副本` : '';
      const tip = replacedCount > 0
        ? `已向「${scopeName}」导入 ${added.length} 个脚本（覆盖更新 ${replacedCount} 个同名脚本${crossSuffix}）`
        : `已向「${scopeName}」导入 ${added.length} 个脚本并执行${crossSuffix}`;
      window.toastr?.success?.(tip);
    }
  });

  exportBtn?.addEventListener('click', () => {
    const blob = new Blob([JSON.stringify(getActiveTrees(), null, 2)], { type: 'application/json' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    const prefix = activeTab === 'global' ? 'global' : 'card';
    a.download = `${prefix}-scripts-${Date.now()}.json`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  });

  bus?.on?.('dl_scripts_updated', () => {
    if (!modal?.classList.contains('dl-hidden')) {
      updateTabLabels();
      if (activeTab === 'global' || activeTab === 'card') renderScopeTreeList();
    }
  });
}

export function initExtensionManagerUI({ extEngine }) {
  const modal = document.getElementById('ext-modal');
  const openBtn = document.getElementById('btn-extensions');
  const closeBtn = document.getElementById('btn-ext-close');
  const urlInput = document.getElementById('ext-url-input');
  const urlInstallBtn = document.getElementById('btn-ext-install-url');
  const importBtn = document.getElementById('btn-ext-import');
  const importInput = document.getElementById('ext-import-file');
  const listEl = document.getElementById('ext-list');
  const tabBtns = modal?.querySelectorAll('[data-ext-tab]');
  const paneList = document.getElementById('ext-pane-list');
  const paneSettings = document.getElementById('ext-pane-settings');

  const setActiveTab = (tab) => {
    tabBtns?.forEach((b) => b.classList.toggle('active', b.dataset.extTab === tab));
    paneList?.classList.toggle('dl-hidden', tab !== 'list');
    paneSettings?.classList.toggle('dl-hidden', tab !== 'settings');
  };

  tabBtns?.forEach((b) => {
    b.addEventListener('click', () => setActiveTab(b.dataset.extTab));
  });

  const renderList = () => {
    if (!listEl) return;
    const exts = extEngine.list();
    if (!exts.length) {
      listEl.innerHTML = `
        <div class="dl-wb-hint" style="padding:16px; line-height:1.7;">
          暂未安装第三方 SillyTavern 拓展。<br/>
          可在上方输入 GitHub 地址、镜像加速链接（如 gh-proxy）或 .zip 链接点击「URL 安装」，或点击「导入本地 .zip」安装拓展包。<br/>
          安装后，拓展入口会自动出现在「快捷栏」中，或在「拓展设置面板」页签中查看。
        </div>
      `;
      return;
    }
    listEl.innerHTML = '';
    for (const ext of exts) {
      const card = document.createElement('div');
      card.className = 'dl-ext-card';
      const statusBadge = ext.error
        ? `<span class="dl-ext-badge err" title="${escapeHtml(ext.error)}">加载失败</span>`
        : ext.loaded
          ? `<span class="dl-ext-badge ok">运行中</span>`
          : ext.enabled
            ? `<span class="dl-ext-badge">待加载</span>`
            : `<span class="dl-ext-badge muted">已禁用</span>`;

      card.innerHTML = `
        <div class="dl-ext-meta">
          <div class="dl-ext-title">${escapeHtml(ext.displayName)} ${ext.version ? `<small>v${escapeHtml(ext.version)}</small>` : ''} ${statusBadge}</div>
          <div class="dl-wb-hint">
            ${ext.author ? `作者: ${escapeHtml(ext.author)} · ` : ''}入口: ${escapeHtml(ext.js)}${ext.generateInterceptor ? ' · 含生成拦截器' : ''}
          </div>
          ${ext.error ? `<div class="dl-ext-err-detail">${escapeHtml(ext.error)}</div>` : ''}
        </div>
        <div class="dl-ext-actions">
          <label class="dl-check-row" style="margin:0;">
            <input type="checkbox" ${ext.enabled ? 'checked' : ''} />
            <span>启用</span>
          </label>
          ${(ext.enabled && (window.__dlFindExtSettingsDrawer?.({ extId: ext.id, displayName: ext.displayName }) || /ny[-_]?bagu/i.test(String(ext.id || '')))) ? '<button type="button" class="dl-btn dl-ext-cfg-btn">设置</button>' : ''}
          ${(ext.sourceUrl || ext.homePage) ? '<button type="button" class="dl-btn dl-ext-upd-btn">更新</button>' : ''}
          <button type="button" class="dl-btn dl-btn-danger dl-ext-del-btn">卸载</button>
        </div>
      `;
      const chk = card.querySelector('input[type="checkbox"]');
      const cfg = card.querySelector('.dl-ext-cfg-btn');
      const upd = card.querySelector('.dl-ext-upd-btn');
      const del = card.querySelector('.dl-ext-del-btn');
      if (cfg) {
        cfg.addEventListener('click', () => {
          window.__dlOpenExtSettingsDrawer?.({ extId: ext.id, displayName: ext.displayName });
        });
      }
      if (upd) {
        const updateUrl = ext.sourceUrl || ext.homePage;
        upd.addEventListener('click', async () => {
          upd.disabled = true;
          upd.textContent = '更新中...';
          try {
            const next = await extEngine.installFromUrl(updateUrl, (msg) => {
              upd.textContent = msg.length > 16 ? msg.slice(0, 15) + '…' : msg;
            });
            window.toastr?.success?.(`拓展「${next?.displayName || ext.displayName}」已更新，刷新页面后生效`);
            renderList();
          } catch (err) {
            window.toastr?.error?.(`更新失败：${err?.message || err}`);
          } finally {
            upd.disabled = false;
            upd.textContent = '更新';
          }
        });
      }
      chk.addEventListener('change', async () => {
        await extEngine.setEnabled(ext.id, chk.checked);
        renderList();
        window.toastr?.info?.(
          chk.checked
            ? `已启用拓展「${ext.displayName}」`
            : `已禁用拓展「${ext.displayName}」，刷新或重启应用后彻底卸载内存状态`
        );
      });
      del.addEventListener('click', async () => {
        if (!window.confirm(`确定卸载拓展「${ext.displayName}」？`)) return;
        await extEngine.uninstall(ext.id);
        renderList();
        window.toastr?.info?.(`已卸载「${ext.displayName}」，重启应用后完全清理`);
      });
      listEl.appendChild(card);
    }
  };

  openBtn?.addEventListener('click', () => {
    setActiveTab('list');
    renderList();
    modal?.classList.remove('dl-hidden');
  });
  closeBtn?.addEventListener('click', () => modal?.classList.add('dl-hidden'));

  const handleUrlInstall = async () => {
    const url = (urlInput?.value || '').trim();
    if (!url) {
      window.toastr?.warning?.('请先输入拓展的 GitHub 地址或 ZIP 链接');
      return;
    }
    if (urlInstallBtn) {
      urlInstallBtn.disabled = true;
      urlInstallBtn.textContent = '安装中...';
    }
    try {
      const installed = await extEngine.installFromUrl(url, (msg) => {
        if (urlInstallBtn) urlInstallBtn.textContent = msg;
      });
      if (urlInput) urlInput.value = '';
      renderList();
      if (installed?.error) {
        window.toastr?.warning?.(`已安装「${installed.displayName}」，但初始化有警告：${installed.error}`);
      } else {
        window.toastr?.success?.(`已安装并启动「${installed?.displayName || '拓展'}」，可在「拓展管理 / 快捷栏」中打开`);
      }
    } catch (err) {
      window.toastr?.error?.(`URL 安装失败：${err.message}`);
    } finally {
      if (urlInstallBtn) {
        urlInstallBtn.disabled = false;
        urlInstallBtn.textContent = 'URL 安装';
      }
    }
  };
  urlInstallBtn?.addEventListener('click', handleUrlInstall);
  urlInput?.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') {
      e.preventDefault();
      handleUrlInstall();
    }
  });

  importBtn?.addEventListener('click', () => importInput?.click());
  importInput?.addEventListener('change', async () => {
    const files = Array.from(importInput.files || []);
    importInput.value = '';
    const origImportText = importBtn ? importBtn.textContent : '';
    if (importBtn) importBtn.disabled = true;
    try {
      for (const file of files) {
        try {
          window.toastr?.info?.(`正在解压并安装 ${file.name}...`);
          const installed = await extEngine.installFromZip(file, (msg) => {
            if (importBtn) importBtn.textContent = msg;
          });
          renderList();
          if (installed?.error) {
            window.toastr?.warning?.(`已安装「${installed.displayName}」，但初始化有警告：${installed.error}`);
          } else {
            window.toastr?.success?.(`已安装并启动拓展「${installed?.displayName || file.name}」，可在「拓展管理 / 快捷栏」中打开`);
          }
        } catch (err) {
          window.toastr?.error?.(`安装 ${file.name} 失败: ${err.message}`);
        }
      }
    } finally {
      if (importBtn) {
        importBtn.disabled = false;
        importBtn.textContent = origImportText || '导入拓展包 (.zip)';
      }
    }
  });

  return { renderList };
}
