/**
 * 主应用纯工具与 UI 辅助函数（Toast、防抖、耗时格式化、前端 HTML 沙箱 iframe 渲染与视口池化接入）
 */
import { kvStore } from '../core/storage-idb.js?v=1.0.0';
import { DEFAULT_CARD_ID, getCardStoragePrefix } from '../core/card-manager.js?v=1.0.0';
import { extractFrontendHtmlBlocks } from '../shim/tavern/formatters.js?v=1.0.0';
import { defaultIframePool } from './iframe-pool.js?v=1.0.0';

export { extractFrontendHtmlBlocks, defaultIframePool };

export function installToastr() {
  const container = document.getElementById('dl-toast-container');
  const show = (type, msg, title, opts) => {
    if (!container) return null;
    const el = document.createElement('div');
    el.className = `dl-toast ${type}`;
    el.textContent = title ? `${title}: ${msg}` : String(msg || '');
    el.title = '点击关闭';
    container.appendChild(el);
    const timeoutMs = opts && typeof opts.timeOut === 'number'
      ? (opts.timeOut <= 0 ? 60000 : opts.timeOut)
      : 3500;
    let dismissed = false;
    const dismiss = () => {
      if (dismissed) return;
      dismissed = true;
      clearTimeout(timer);
      try { el.remove(); } catch (_) {}
    };
    const timer = setTimeout(dismiss, timeoutMs);
    el.addEventListener('click', (e) => {
      e.stopPropagation();
      dismiss();
    });
    return el;
  };
  const clearFn = (target) => {
    if (target && typeof target.remove === 'function') {
      try { target.remove(); } catch (_) {}
      return;
    }
    if (container) container.innerHTML = '';
  };
  window.toastr = {
    info: (m, t, o) => show('info', m, t, o),
    success: (m, t, o) => show('success', m, t, o),
    warning: (m, t, o) => show('warning', m, t, o),
    error: (m, t, o) => show('error', m, t, o),
    clear: clearFn,
    remove: clearFn,
    options: {},
  };
}

export function debounce(fn, wait = 120) {
  let timer = null;
  return (...args) => {
    clearTimeout(timer);
    timer = setTimeout(() => fn(...args), wait);
  };
}

export function listSavedChatIds(cardId = DEFAULT_CARD_ID, storeRef = kvStore) {
  const prefix = getCardStoragePrefix(cardId) + 'dl_app_chat:';
  const items = [];
  for (const k of storeRef.keysWithPrefix(prefix)) {
    const id = k.slice(prefix.length);
    if (!id) continue;
    const summary = typeof storeRef.getChatSummary === 'function'
      ? storeRef.getChatSummary(k)
      : storeRef.getSync(k, null);
    items.push({ id, updatedAt: Number(summary?.updatedAt) || 0 });
  }
  if (items.length === 0) return ['save_default'];
  items.sort((a, b) => b.updatedAt - a.updatedAt);
  return items.map((x) => x.id);
}

/**
 * 将正则输出的 Markdown HTML 前端代码块（如 ```html <!DOCTYPE html>...</html> ```）
 * 隔离渲染到同源自动撑高 <iframe class="TH-render"> 中，并由 IframeViewportPool 管控活跃上限：
 * 1. 彻底防止预设内 <style>button{width:100%}</style> 等样式污染主页面；
 * 2. 防止 <textarea> 等内部节点落在 .mes_text 中导致斗罗楼层脚本误判「正在编辑」而跳过正文渲染；
 * 3. 允许选项栏等前端 <script> 正常执行并通过 parent 访问 #send_textarea / triggerSlash；
 * 4. 超出同屏活跃池上限时自动锁定高度休眠回收，彻底杜绝千层 WebView 渲染器进程崩溃。
 */
export function formatGenTime(ts) {
  const d = new Date(Number(ts));
  if (Number.isNaN(d.getTime())) return '';
  const pad = (n) => String(n).padStart(2, '0');
  return `${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

export function formatGenDuration(ms) {
  const n = Number(ms);
  if (!Number.isFinite(n) || n < 0) return '';
  if (n < 60000) return `${(n / 1000).toFixed(1)}s`;
  const totalSec = Math.round(n / 1000);
  const mins = Math.floor(totalSec / 60);
  const secs = totalSec % 60;
  return `${mins}m ${secs}s`;
}

export function createFrontendIframe(rawDoc, mesId = null) {
  const srcdoc = buildFrontendIframeSrcdoc(rawDoc, mesId);
  const iframe = document.createElement('iframe');
  iframe.className = 'TH-render dl-th-iframe';
  iframe.setAttribute('frameborder', '0');
  iframe.setAttribute('scrolling', 'no');
  iframe.setAttribute('allowtransparency', 'true');
  iframe.setAttribute('sandbox', 'allow-scripts allow-same-origin allow-forms allow-popups allow-modals');
  iframe.addEventListener('load', () => {
    try {
      const doc = iframe.contentDocument;
      const body = doc?.body;
      if (!body) return;
      let rectBottom = 0;
      for (const ch of body.children) {
        const r = ch.getBoundingClientRect();
        const mb = parseFloat(doc.defaultView?.getComputedStyle?.(ch)?.marginBottom) || 0;
        if (r && r.bottom + mb > rectBottom) rectBottom = Math.ceil(r.bottom + mb);
      }
      const h = Math.min(40000, Math.max(rectBottom, body.offsetHeight || 0));
      if (h > 0) {
        iframe.style.height = `${h + 4}px`;
        defaultIframePool.recordMeasuredHeight(iframe, h + 4);
      }
    } catch (_) {}
  });
  iframe.srcdoc = srcdoc;
  return iframe;
}

defaultIframePool.setBuildIframeFn(createFrontendIframe);

export function mountPooledFrontendSlot(rawDoc, mesId = null, { preferActive = true, pool = defaultIframePool } = {}) {
  if (pool && typeof pool.mountSlot === 'function') {
    return pool.mountSlot(rawDoc, mesId, { preferActive });
  }
  return createFrontendIframe(rawDoc, mesId);
}

export function hydratePendingFrontendSlots(root, fallbackMesId = null, { preferActive = true, pool = defaultIframePool } = {}) {
  if (!root) return 0;
  const selector = '.TH-render[data-th-html]:not([data-th-rendered="1"]):not([data-th-parked="1"])';
  const targets = [];
  if (typeof root.matches === 'function' && root.matches(selector)) {
    targets.push(root);
  }
  if (typeof root.querySelectorAll === 'function') {
    root.querySelectorAll(selector).forEach((el) => targets.push(el));
  }
  let count = 0;
  for (const slot of targets) {
    if (slot.dataset?.thRendered === '1' || slot.dataset?.thParked === '1') continue;
    const rawDoc = slot.getAttribute?.('data-th-html') || '';
    if (!rawDoc.trim()) continue;
    if (slot.dataset) slot.dataset.thRendered = '1';
    let mesId = fallbackMesId;
    const attrMesId = slot.getAttribute?.('data-th-mesid');
    if (attrMesId !== null && attrMesId !== '' && Number.isInteger(Number(attrMesId))) {
      mesId = Number(attrMesId);
    } else if (mesId === null && typeof slot.closest === 'function') {
      const mesEl = slot.closest('.mes[mesid]');
      if (mesEl) {
        const parsed = Number(mesEl.getAttribute?.('mesid'));
        if (Number.isInteger(parsed)) mesId = parsed;
      }
    }
    const mountedNode = mountPooledFrontendSlot(rawDoc, mesId, { preferActive, pool });
    slot.replaceWith(mountedNode);
    count += 1;
  }
  return count;
}

export function renderHtmlWithFrontendIframes(container, htmlStr, mesId = null, { preferActive = true, pool = defaultIframePool } = {}) {
  const { replaced, blocks } = extractFrontendHtmlBlocks(htmlStr);
  container.innerHTML = replaced;
  if (blocks.length) {
    container.querySelectorAll('.dl-th-slot').forEach((slot) => {
      const idx = Number(slot.dataset.thIdx);
      const rawDoc = blocks[idx];
      if (!rawDoc) return;
      slot.replaceWith(mountPooledFrontendSlot(rawDoc, mesId, { preferActive, pool }));
    });
  }
  hydratePendingFrontendSlots(container, mesId, { preferActive, pool });
}

export function escapeHtml(str) {
  return String(str ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

export function buildFrontendIframeSrcdoc(rawDoc, mesId = null) {
  const autoResizeSnippet = `<script>(function(){
    var __trackedListeners = [];
    var __cleaned = false;
    try{
      ['TavernHelper','SillyTavern','Mvu','EjsTemplate','eventSource','triggerSlash','eventOn','eventOnce','eventMakeFirst','eventMakeLast','eventEmit','eventEmitAndWait','eventOnButton','getButtonEvent','eventRemoveListener','tavern_events','iframe_events','getVariables','replaceVariables','insertOrAssignVariables','updateVariablesWith','getChatMessages','setChatMessages','getLastMessageId','getCurrentMessageId','generate','generateRaw','getWorldbook','getWorldbookNames','getLorebookEntries','getCharWorldbookNames','createWorldbook','deleteWorldbook','replaceWorldbook','updateWorldbookWith','createWorldbookEntries','deleteWorldbookEntries','getScriptTrees','updateScriptTreesWith','getScriptId','getScriptName','substitudeMacros','formatAsDisplayedMessage','getTavernRegexes','updateTavernRegexesWith','formatAsTavernRegexedString','saveChat','saveSettingsDebounced','waitGlobalInitialized','AutoCardUpdaterAPI','toastr','_','$','jQuery'].forEach(function(k){
        if(!window[k] && parent && parent[k]) window[k] = parent[k];
      });
      var __boundMesId = ${Number.isInteger(mesId) ? mesId : 'null'};
      if(__boundMesId !== null){
        window.getCurrentMessageId = function(){ return __boundMesId; };
      }
      try{
        var pDocEl = parent && parent.document && parent.document.documentElement;
        if(pDocEl){
          var ri = pDocEl.style.getPropertyValue('--dl-read-indent') || parent.getComputedStyle(pDocEl).getPropertyValue('--dl-read-indent');
          if(ri && ri.trim()) document.documentElement.style.setProperty('--dl-read-indent', ri.trim());
          if(pDocEl.dataset && document.documentElement && document.documentElement.dataset){
            if(pDocEl.dataset.dlPowersave === '1') document.documentElement.dataset.dlPowersave = '1';
            if(pDocEl.dataset.dlIdle === '1') document.documentElement.dataset.dlIdle = '1';
            if(pDocEl.dataset.dlBg === '1') document.documentElement.dataset.dlBg = '1';
          }
        }
      }catch(_){}
      if(parent && typeof parent.eventOn === 'function' && typeof parent.eventRemoveListener === 'function'){
        window.eventOn = function(ev, fn){
          __trackedListeners.push([ev, fn]);
          return parent.eventOn(ev, fn);
        };
      }
    }catch(e){}
    var lastH = 0;
    function sync(){
      if(__cleaned) return;
      try{
        if(!window.frameElement || !document.body) return;
        var body = document.body;
        var rectBottom = 0;
        var children = body.children;
        for(var i=0;i<children.length;i++){
          var ch = children[i];
          var r = ch.getBoundingClientRect();
          var mb = 0;
          try{ mb = parseFloat(getComputedStyle(ch).marginBottom) || 0; }catch(_){}
          if(r && r.bottom + mb > rectBottom) rectBottom = Math.ceil(r.bottom + mb);
        }
        var h = Math.min(40000, Math.max(rectBottom, body.offsetHeight || 0));
        if(h > 0){
          var target = h + 4;
          if(Math.abs(target - lastH) >= 2){
            lastH = target;
            window.frameElement.style.height = target + 'px';
            if(parent && typeof parent.__dlOnIframeHeightSync === 'function'){
              try{ parent.__dlOnIframeHeightSync(window.frameElement, target); }catch(_){}
            }
          }
        }
      }catch(e){}
    }
    var rafId = 0;
    function scheduleSync(){
      if(__cleaned || rafId) return;
      rafId = requestAnimationFrame(function(){ rafId = 0; sync(); });
    }
    sync();
    window.addEventListener('DOMContentLoaded', scheduleSync);
    window.addEventListener('load', scheduleSync);
    document.addEventListener('click', function(){ setTimeout(scheduleSync, 60); }, true);
    var ro = null;
    var mo = null;
    if(typeof ResizeObserver !== 'undefined' && document.body){
      try{ ro = new ResizeObserver(scheduleSync); ro.observe(document.body); }catch(e){}
    }
    if(typeof MutationObserver !== 'undefined' && document.body){
      try{ mo = new MutationObserver(scheduleSync); mo.observe(document.body, { childList: true, subtree: true }); }catch(e){}
    }
    var timers = [setTimeout(scheduleSync, 30), setTimeout(scheduleSync, 180), setTimeout(scheduleSync, 500)];
    function __cleanup(){
      if(__cleaned) return;
      __cleaned = true;
      if(rafId){ try{ cancelAnimationFrame(rafId); }catch(e){} rafId = 0; }
      try{ if(ro) ro.disconnect(); }catch(e){}
      try{ if(mo) mo.disconnect(); }catch(e){}
      for(var i=0;i<timers.length;i++){ try{ clearTimeout(timers[i]); }catch(e){} }
      if(parent && typeof parent.eventRemoveListener === 'function'){
        for(var j=0;j<__trackedListeners.length;j++){
          try{ parent.eventRemoveListener(__trackedListeners[j][0], __trackedListeners[j][1]); }catch(e){}
        }
      }
      __trackedListeners.length = 0;
    }
    window.__dlCleanupIframe = __cleanup;
    window.addEventListener('pagehide', __cleanup, { once: true });
  })();<\/script>`;
  const transparentStyle = '<style>html,body{height:auto !important;min-height:0 !important;background:transparent;margin:0;padding:0;overflow:hidden !important;}body[data-lz-theme]{padding-bottom:10px !important;}[data-lz-root] .lz-reading-flow{padding-bottom:24px !important;}[data-lz-root] .lz-reading-flow>:last-child{margin-bottom:0 !important;}.lz-narration__paragraph{text-indent:var(--dl-read-indent,2em);}html[data-dl-powersave="1"],html[data-dl-powersave="1"] *,html[data-dl-powersave="1"] *::before,html[data-dl-powersave="1"] *::after{backdrop-filter:none !important;-webkit-backdrop-filter:none !important;animation-duration:0.001ms !important;animation-delay:0s !important;animation-iteration-count:1 !important;}html[data-dl-bg="1"] *,html[data-dl-bg="1"] *::before,html[data-dl-bg="1"] *::after,html[data-dl-idle="1"]:not([data-dl-powersave="1"]) *,html[data-dl-idle="1"]:not([data-dl-powersave="1"]) *::before,html[data-dl-idle="1"]:not([data-dl-powersave="1"]) *::after{animation-play-state:paused !important;}</style>';
  const isAcuContextPanel = rawDoc.includes('id="contextPanel"') || rawDoc.includes('id="expandTrigger"') || rawDoc.includes('id="dataSection"');
  const acuMobileCompatStyle = isAcuContextPanel
    ? '<style data-dl-acu-compat="1">:root{--st-text:var(--SmartThemeTextColor,#d8dee5);--t-main:var(--st-text);--t-dim:rgba(216,222,229,0.78);--t-mute:rgba(216,222,229,0.52);--t-line:rgba(216,222,229,0.28);}@supports (color: color-mix(in srgb, red 50%, transparent)){:root{--t-dim:color-mix(in srgb,var(--st-text) 75%,transparent);--t-mute:color-mix(in srgb,var(--st-text) 45%,transparent);--t-line:color-mix(in srgb,var(--st-text) 25%,transparent);}}@media (max-width: 560px){body{padding:4px 2px !important;}.section-header{padding:10px 12px !important;flex-wrap:wrap;gap:6px;}.action-group{gap:6px;}.action-btn{padding:4px 8px;touch-action:manipulation;}.user-input-content,.list-container,.stats-section{padding:10px 12px;}.user-input-display{margin-top:4px !important;margin-bottom:14px !important;padding:0 4px;line-height:1.72;word-break:break-word;}.copy-btn{padding:6px 8px !important;font-size:12px !important;touch-action:manipulation;}.expand-trigger{flex-wrap:wrap;row-gap:4px;column-gap:5px;padding:8px 4px;transform:none !important;touch-action:manipulation;}.expand-label{font-size:12px;letter-spacing:1.5px;}.wing-line{width:12px;}.item-box,.memory-content-area,.meta-block,.supp-item,.cb-item,.soul-card,.chaos-card,.meta-card{width:100% !important;max-width:100% !important;padding-left:4px;padding-right:4px;}.memory-sidebar{gap:6px;}.memory-btn{padding:6px 10px;font-size:11px;min-height:28px;touch-action:manipulation;}.am-sub-bar{gap:8px;}.am-sub-btn{padding:5px 8px;font-size:11px;touch-action:manipulation;}.item-body,.supp-body,.cb-content,.soul-shield,.soul-mind,.chaos-body,.meta-detail{font-size:13px;line-height:1.72;}}</style>'
    : '';
  let srcdoc = /<head\b[^>]*>/i.test(rawDoc)
    ? rawDoc.replace(/<head\b[^>]*>/i, (m) => `${m}${transparentStyle}`)
    : (/<\/head>/i.test(rawDoc) ? rawDoc.replace(/<\/head>/i, () => `${transparentStyle}</head>`) : `${transparentStyle}${rawDoc}`);
  if (acuMobileCompatStyle) {
    srcdoc = /<\/head>/i.test(srcdoc)
      ? srcdoc.replace(/<\/head>/i, () => `${acuMobileCompatStyle}</head>`)
      : `${srcdoc}${acuMobileCompatStyle}`;
  }
  const bodyCloseMatches = [...srcdoc.matchAll(/<\/body\s*>/gi)];
  if (bodyCloseMatches.length > 0) {
    const insertAt = bodyCloseMatches[bodyCloseMatches.length - 1].index;
    srcdoc = `${srcdoc.slice(0, insertAt)}${autoResizeSnippet}${srcdoc.slice(insertAt)}`;
  } else {
    srcdoc = `${srcdoc}${autoResizeSnippet}`;
  }
  return srcdoc;
}

if (typeof window !== 'undefined') {
  window.__dlRenderFrontendNode = (el, rawHtml, mesId = null) => {
    if (!el || !rawHtml) return;
    renderHtmlWithFrontendIframes(el, String(rawHtml), mesId);
  };
}
