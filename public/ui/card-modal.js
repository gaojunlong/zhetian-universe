/**
 * 多角色卡管理弹窗（导入 SillyTavern V2/V3 JSON/PNG 角色卡、切换当前卡带、删除隔离数据）
 */
import { kvStore } from '../core/storage-idb.js?v=1.0.4';

function escHtml(s) {
  return String(s ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

// 保留多角色卡导入代码实现，当前版本暂关闭 UI 导入入口
export const CARD_IMPORT_ENABLED = false;

export function setupCardManager({ cardManager, activeCardId, builtinMeta, extraBuiltins = [] }) {
  const modal = document.getElementById('card-modal');
  const openBtn = document.getElementById('btn-cards');
  const closeBtn = document.getElementById('card-modal-close');
  const listEl = document.getElementById('card-modal-list');
  const importBar = document.getElementById('card-import-bar');
  const importBtn = document.getElementById('card-import-btn');
  const fileInput = document.getElementById('card-import-file');

  if (!modal || !openBtn || !listEl) return;

  if (importBar) importBar.classList.toggle('dl-hidden', !CARD_IMPORT_ENABLED);
  if (importBtn) importBtn.disabled = !CARD_IMPORT_ENABLED;

  const renderList = () => {
    const cards = cardManager.listAllCards(builtinMeta, extraBuiltins);
    listEl.innerHTML = cards
      .map((c) => {
        const isActive = c.cardId === activeCardId;
        const badge = c.builtin
          ? '<span class="dl-badge" style="margin-left:6px;">内置</span>'
          : `<span class="dl-badge" style="margin-left:6px;">${escHtml(c.spec || 'ST')}</span>`;
        const activeTag = isActive
          ? '<span class="dl-badge" style="margin-left:6px;background:rgba(16,185,129,0.16);color:#0f766e;border-color:rgba(16,185,129,0.42);font-weight:600;">当前使用</span>'
          : '';
        const metaParts = [
          `开场白 ${c.greetingsCount || 1}`,
          `世界书 ${c.worldbookCount || 0}`,
          `正则 ${c.regexCount || 0}`,
          `脚本 ${c.scriptCount || 0}`,
        ];
        if (c.creator) metaParts.unshift(`作者：${c.creator}`);
        return `
          <div class="dl-card-row" data-card-id="${escHtml(c.cardId)}" style="display:flex;align-items:center;justify-content:space-between;gap:10px;padding:12px;border:1px solid var(--border,rgba(128,128,128,0.22));border-radius:10px;margin-bottom:10px;background:var(--surface-2,rgba(128,128,128,0.06));">
            <div style="min-width:0;flex:1;">
              <div style="font-weight:600;font-size:15px;display:flex;align-items:center;flex-wrap:wrap;">
                <span>${escHtml(c.name)}</span>${badge}${activeTag}
              </div>
              <div style="font-size:12px;opacity:0.75;margin-top:4px;">${escHtml(metaParts.join(' · '))}</div>
            </div>
            <div style="display:flex;gap:6px;flex-shrink:0;">
              ${isActive ? '' : `<button type="button" class="dl-btn dl-btn-primary dl-card-switch" data-id="${escHtml(c.cardId)}">切换</button>`}
              ${c.builtin ? '' : `<button type="button" class="dl-btn dl-btn-subtle dl-card-del" data-id="${escHtml(c.cardId)}">删除</button>`}
            </div>
          </div>
        `;
      })
      .join('');
  };

  openBtn.addEventListener('click', () => {
    renderList();
    modal.classList.remove('dl-hidden');
  });

  closeBtn?.addEventListener('click', () => modal.classList.add('dl-hidden'));
  modal.addEventListener('click', (e) => {
    if (e.target === modal) modal.classList.add('dl-hidden');
  });

  importBtn?.addEventListener('click', () => {
    if (!CARD_IMPORT_ENABLED) return;
    if (fileInput) {
      fileInput.value = '';
      fileInput.click();
    }
  });

  fileInput?.addEventListener('change', async () => {
    if (!CARD_IMPORT_ENABLED) return;
    const file = fileInput.files?.[0];
    if (!file) return;
    try {
      const parsed = await cardManager.importCardFile(file);
      await kvStore.flush?.();
      window.toastr?.success?.(`已导入角色卡「${parsed.summary.name}」`);
      renderList();
      if (window.confirm(`角色卡「${parsed.summary.name}」已导入成功，是否立即切换到该角色卡？`)) {
        cardManager.setActiveCardId(parsed.cardId);
        await kvStore.flush?.();
        window.location.reload();
      }
    } catch (err) {
      window.toastr?.error?.(err?.message || '角色卡导入失败');
    }
  });

  listEl.addEventListener('click', async (e) => {
    const switchBtn = e.target.closest('.dl-card-switch');
    if (switchBtn) {
      const id = switchBtn.dataset.id;
      if (!id) return;
      cardManager.setActiveCardId(id);
      await kvStore.flush?.();
      window.location.reload();
      return;
    }
    const delBtn = e.target.closest('.dl-card-del');
    if (delBtn) {
      const id = delBtn.dataset.id;
      if (!id) return;
      if (!window.confirm('确定删除该角色卡及其独立存档、变量与世界书数据吗？此操作不可撤销。')) return;
      const wasActive = id === activeCardId;
      cardManager.deleteCard(id);
      await kvStore.flush?.();
      window.toastr?.info?.('已删除角色卡');
      if (wasActive) {
        window.location.reload();
      } else {
        renderList();
      }
    }
  });
}
