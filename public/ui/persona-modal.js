/**
 * 轻量级「用户设定（人设）」管理弹窗（挂载于快捷栏「脚本」之前）
 */

import { escapeHtml } from '../app/helpers.js?v=1.0.4';

function debounce(fn, wait = 180) {
  let timer = null;
  return (...args) => {
    if (timer) clearTimeout(timer);
    timer = setTimeout(() => fn(...args), wait);
  };
}

export function setupPersonaModal({ runtime, personaManager }) {
  const modal = document.getElementById('persona-modal');
  const openBtn = document.getElementById('btn-persona');
  const closeBtn = document.getElementById('ps-btn-close');
  const newBtn = document.getElementById('ps-btn-new');
  const listEl = document.getElementById('ps-list');
  const editorEl = document.getElementById('ps-editor');
  const statusHint = document.getElementById('ps-active-hint');
  const splitEl = document.getElementById('ps-body-split');
  if (!modal || !listEl || !editorEl || !personaManager) return;

  let selectedId = null;

  const getCtxIds = () => ({
    cardId: runtime.cardId || 'default',
    chatId: runtime.chatId || runtime.currentChatId || 'default',
  });

  const syncPowerUser = () => {
    const active = runtime.getActivePersona?.();
    if (typeof window !== 'undefined') {
      window.power_user = window.power_user || {};
      window.power_user.persona_description = active?.description || '';
    }
  };

  const renderHint = () => {
    if (!statusHint) return;
    const { cardId, chatId } = getCtxIds();
    const active = personaManager.resolveActive(cardId, chatId);
    const scopeLabel = active._scope === 'chat'
      ? '当前存档锁定'
      : active._scope === 'char'
        ? '当前角色卡锁定'
        : '全局默认';
    statusHint.textContent = `当前生效：${active.name}（${scopeLabel}）`;
  };

  const renderList = () => {
    const { cardId, chatId } = getCtxIds();
    const locks = personaManager.getLockState(cardId, chatId);
    const active = personaManager.resolveActive(cardId, chatId);
    const items = personaManager.list();
    if (!selectedId || !items.some((p) => p.id === selectedId)) {
      selectedId = active.id;
    }

    const frag = document.createDocumentFragment();
    for (const p of items) {
      const row = document.createElement('div');
      row.className = `dl-wb-item${p.id === selectedId ? ' active' : ''}`;
      const tags = [];
      if (p.id === locks.chatLockedId) tags.push('<span class="dl-wb-item-tag tag-depth">本存档</span>');
      if (p.id === locks.charLockedId) tags.push('<span class="dl-wb-item-tag tag-marker">本卡</span>');
      if (p.id === locks.defaultId) tags.push('<span class="dl-wb-item-tag">默认</span>');
      row.innerHTML = `
        <span class="dl-wb-item-title">${escapeHtml(p.name)}</span>
        ${tags.join('')}
      `;
      row.addEventListener('click', () => {
        selectedId = p.id;
        splitEl?.classList.add('mobile-editing');
        renderList();
        renderEditor();
      });
      frag.appendChild(row);
    }
    listEl.replaceChildren(frag);
    renderHint();
  };

  const renderEditor = () => {
    const p = personaManager.getById(selectedId);
    if (!p) {
      editorEl.innerHTML = '<div class="dl-wb-empty">选择左侧人设或点击「+ 新建人设」</div>';
      return;
    }
    const { cardId, chatId } = getCtxIds();
    const locks = personaManager.getLockState(cardId, chatId);
    const isDef = locks.defaultId === p.id;
    const isCharLock = locks.charLockedId === p.id;
    const isChatLock = locks.chatLockedId === p.id;
    const canDelete = personaManager.list().length > 1;

    editorEl.innerHTML = `
      <button id="ps-mobile-back" type="button" class="dl-btn dl-btn-sm dl-mobile-back-btn">← 返回人设列表</button>
      <div class="dl-wb-grid">
        <label>称呼（替换 {{user}} 宏）
          <input id="ps-name" type="text" placeholder="默认：你" />
        </label>
        <label>注入位置
          <select id="ps-position">
            <option value="in_prompt">跟随预设（Persona Description）</option>
            <option value="before_char">角色定义前</option>
            <option value="after_char">角色定义后</option>
            <option value="at_depth">指定深度 (@D)</option>
          </select>
        </label>
      </div>
      <div id="ps-depth-row" class="dl-wb-grid${p.position === 'at_depth' ? '' : ' dl-hidden'}">
        <label>注入深度 (Depth)
          <input id="ps-depth" type="number" min="0" max="99" />
        </label>
        <label>消息角色 (Role)
          <select id="ps-role">
            <option value="system">system</option>
            <option value="user">user</option>
            <option value="assistant">assistant</option>
          </select>
        </label>
      </div>
      <label style="flex:1;">人设正文（支持 {{user}} / {{char}} 等宏）
        <textarea id="ps-desc" rows="8" placeholder="例如：林清玄，二十岁，性情沉稳，身负双生武魂……"></textarea>
      </label>
      <div class="dl-wb-book-actions">
        <button id="ps-btn-default" type="button" class="dl-btn dl-btn-sm${isDef ? ' dl-btn-primary' : ''}">${isDef ? '✓ 全局默认' : '设为全局默认'}</button>
        <button id="ps-btn-lock-char" type="button" class="dl-btn dl-btn-sm${isCharLock ? ' dl-btn-primary' : ''}">${isCharLock ? '✓ 已锁当前角色卡' : '锁定到当前角色卡'}</button>
        <button id="ps-btn-lock-chat" type="button" class="dl-btn dl-btn-sm${isChatLock ? ' dl-btn-primary' : ''}">${isChatLock ? '✓ 已锁当前存档' : '锁定到当前存档'}</button>
        <button id="ps-btn-delete" type="button" class="dl-btn dl-btn-sm dl-btn-danger" ${canDelete ? '' : 'disabled style="opacity:0.45;"'}>删除</button>
      </div>
      <div class="dl-wb-hint">优先级：当前存档锁定 &gt; 当前角色卡锁定 &gt; 全局默认人设；留空正文则仅生效称呼。</div>
    `;

    const nameIn = editorEl.querySelector('#ps-name');
    const posSel = editorEl.querySelector('#ps-position');
    const depthRow = editorEl.querySelector('#ps-depth-row');
    const depthIn = editorEl.querySelector('#ps-depth');
    const roleSel = editorEl.querySelector('#ps-role');
    const descIn = editorEl.querySelector('#ps-desc');

    nameIn.value = p.name;
    posSel.value = p.position;
    depthIn.value = String(p.depth ?? 2);
    roleSel.value = p.role || 'system';
    descIn.value = p.description || '';

    editorEl.querySelector('#ps-mobile-back')?.addEventListener('click', () => {
      splitEl?.classList.remove('mobile-editing');
    });

    const commit = debounce(() => {
      personaManager.update(p.id, {
        name: nameIn.value.trim() || '你',
        position: posSel.value,
        depth: Number(depthIn.value),
        role: roleSel.value,
        description: descIn.value,
      });
      syncPowerUser();
      renderList();
    }, 160);

    nameIn.addEventListener('input', commit);
    descIn.addEventListener('input', commit);
    depthIn.addEventListener('input', commit);
    roleSel.addEventListener('change', commit);
    posSel.addEventListener('change', () => {
      depthRow?.classList.toggle('dl-hidden', posSel.value !== 'at_depth');
      commit();
    });

    editorEl.querySelector('#ps-btn-default')?.addEventListener('click', () => {
      personaManager.setDefault(p.id);
      syncPowerUser();
      renderList();
      renderEditor();
      window.toastr?.success?.(`已将「${p.name}」设为全局默认人设`);
    });

    editorEl.querySelector('#ps-btn-lock-char')?.addEventListener('click', () => {
      const cur = personaManager.getLockState(cardId, chatId).charLockedId;
      const next = cur === p.id ? null : p.id;
      personaManager.lockToChar(cardId, next);
      syncPowerUser();
      renderList();
      renderEditor();
      window.toastr?.info?.(next ? `已将「${p.name}」锁定到当前角色卡` : '已解除当前角色卡的人设锁定');
    });

    editorEl.querySelector('#ps-btn-lock-chat')?.addEventListener('click', () => {
      const cur = personaManager.getLockState(cardId, chatId).chatLockedId;
      const next = cur === p.id ? null : p.id;
      personaManager.lockToChat(cardId, chatId, next);
      syncPowerUser();
      renderList();
      renderEditor();
      window.toastr?.info?.(next ? `已将「${p.name}」锁定到当前存档` : '已解除当前存档的人设锁定');
    });

    editorEl.querySelector('#ps-btn-delete')?.addEventListener('click', () => {
      if (!canDelete) return;
      if (!window.confirm(`确定删除人设「${p.name}」吗？`)) return;
      personaManager.remove(p.id);
      selectedId = null;
      splitEl?.classList.remove('mobile-editing');
      syncPowerUser();
      renderList();
      renderEditor();
      window.toastr?.info?.(`已删除人设「${p.name}」`);
    });
  };

  openBtn?.addEventListener('click', () => {
    const { cardId, chatId } = getCtxIds();
    selectedId = personaManager.resolveActive(cardId, chatId).id;
    splitEl?.classList.remove('mobile-editing');
    renderList();
    renderEditor();
    modal.classList.remove('dl-hidden');
  });

  closeBtn?.addEventListener('click', () => modal.classList.add('dl-hidden'));

  newBtn?.addEventListener('click', () => {
    const created = personaManager.create({ name: `新人设 ${personaManager.list().length + 1}` });
    selectedId = created.id;
    splitEl?.classList.add('mobile-editing');
    renderList();
    renderEditor();
  });
}
