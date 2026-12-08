// SillyTavern /scripts/swipe-picker.js 兼容层（供 SillyTavern-Auto-Rewrite 等插件预览同楼多版本）
import { callGenericPopup, POPUP_TYPE } from './popup.js?v=1.9.3';
import { copyText } from './utils.js?v=1.9.3';

export function canOpenSwipePickerForMessage(messageId) {
  const chat = window.SillyTavern?.getContext?.()?.chat || [];
  const msg = chat[Number(messageId)];
  return Boolean(msg && !msg.is_user && Array.isArray(msg.swipes) && msg.swipes.length > 1);
}

export function canJumpToSwipeForMessage(messageId) {
  const busy = typeof document !== 'undefined' && document.body?.dataset?.generating === 'true';
  return !busy && canOpenSwipePickerForMessage(messageId);
}

export async function openReadOnlySwipePicker(messageId, snapshotMessage = null) {
  const chat = window.SillyTavern?.getContext?.()?.chat || [];
  const msg = snapshotMessage || chat[Number(messageId)];
  const swipes = Array.isArray(msg?.swipes) && msg.swipes.length ? msg.swipes : (msg?.mes ? [msg.mes] : []);
  if (!swipes.length || typeof document === 'undefined') return;

  let cur = Math.max(0, Math.min(swipes.length - 1, Number(msg?.swipe_id ?? 0)));
  const wrap = document.createElement('div');
  wrap.style.cssText = 'display:flex;flex-direction:column;gap:10px;min-width:min(460px,84vw);';

  const bar = document.createElement('div');
  bar.style.cssText = 'display:flex;align-items:center;justify-content:space-between;gap:8px;';

  const title = document.createElement('strong');
  const prevBtn = document.createElement('button');
  prevBtn.type = 'button';
  prevBtn.textContent = '‹ 上一版';
  prevBtn.style.cssText = 'padding:4px 10px;border-radius:6px;border:1px solid rgba(255,255,255,0.2);background:transparent;color:#e8ecf3;cursor:pointer;';

  const nextBtn = document.createElement('button');
  nextBtn.type = 'button';
  nextBtn.textContent = '下一版 ›';
  nextBtn.style.cssText = prevBtn.style.cssText;

  const copyBtn = document.createElement('button');
  copyBtn.type = 'button';
  copyBtn.textContent = '复制当前版';
  copyBtn.style.cssText = prevBtn.style.cssText;

  const pre = document.createElement('pre');
  pre.style.cssText = 'margin:0;padding:10px 12px;border-radius:8px;background:#12141a;color:#dfe5f2;max-height:56vh;overflow:auto;white-space:pre-wrap;word-break:break-word;font-size:13px;line-height:1.65;';

  const sync = () => {
    title.textContent = `第 ${messageId} 层历史版本（${cur + 1} / ${swipes.length}）`;
    pre.textContent = String(swipes[cur] ?? '');
    prevBtn.disabled = swipes.length <= 1;
    nextBtn.disabled = swipes.length <= 1;
  };
  prevBtn.onclick = () => { cur = (cur - 1 + swipes.length) % swipes.length; sync(); };
  nextBtn.onclick = () => { cur = (cur + 1) % swipes.length; sync(); };
  copyBtn.onclick = async () => {
    await copyText(String(swipes[cur] ?? ''));
    window.toastr?.success?.('已复制该版本正文');
  };
  sync();

  const navGroup = document.createElement('div');
  navGroup.style.cssText = 'display:flex;gap:6px;';
  navGroup.append(prevBtn, nextBtn, copyBtn);
  bar.append(title, navGroup);
  wrap.append(bar, pre);

  await callGenericPopup(wrap, POPUP_TYPE.DISPLAY, '', { okButton: '关闭' });
}

export async function openSwipePicker(messageId) {
  return openReadOnlySwipePicker(messageId);
}

export default openSwipePicker;
