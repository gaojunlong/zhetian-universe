/**
 * 聊天楼层渲染、双向滑动 DOM 虚拟化窗口、分支切换与内联编辑模块（v1.9.6）
 */
import {
  extractReasoningFromText,
  formatMarkdownToHtml,
} from '../shim/tavern/formatters.js?v=1.0.0';
import {
  defaultIframePool,
  formatGenDuration,
  formatGenTime,
  hydratePendingFrontendSlots,
  renderHtmlWithFrontendIframes,
} from './helpers.js?v=1.0.0';
import { MAX_ACTIVE_IFRAMES } from './iframe-pool.js?v=1.0.0';

export const MAX_RENDERED_DOM_FLOORS = 60;

export function createChatRenderer({
  chatEl,
  sheldMainEl,
  getRuntime,
  getRunAiGeneration,
  cardMeta,
  bus,
  TAVERN_EVENTS,
  iframePool = defaultIframePool,
}) {
  const DEFAULT_VISIBLE_FLOORS = 10;
  const VISIBLE_FLOORS_KEY = 'dl_app_visible_floors';
  const getVisibleFloorsSetting = () => {
    try {
      const raw = localStorage.getItem(VISIBLE_FLOORS_KEY);
      if (raw === null || raw === '') return DEFAULT_VISIBLE_FLOORS;
      const n = Number(raw);
      if (!Number.isFinite(n) || n < 0) return DEFAULT_VISIBLE_FLOORS;
      return Math.min(500, Math.floor(n));
    } catch (_) {
      return DEFAULT_VISIBLE_FLOORS;
    }
  };
  const setVisibleFloorsSetting = (val) => {
    const n = Number(val);
    const clean = (!Number.isFinite(n) || n < 0) ? DEFAULT_VISIBLE_FLOORS : Math.min(500, Math.floor(n));
    try { localStorage.setItem(VISIBLE_FLOORS_KEY, String(clean)); } catch (_) {}
    return clean;
  };
  let visibleFloorLimit = getVisibleFloorsSetting();
  let windowEndOffset = 0;
  let renderSeq = 0;

  if (iframePool && sheldMainEl) {
    iframePool.bindScrollRoot(sheldMainEl);
  }

  // 通用水合监听：接管 .mes_text 的角色卡脚本调用 messageFormatting() 后直接 innerHTML 写入的 .TH-render 占位块自动升级为池化沙箱 iframe
  if (typeof MutationObserver !== 'undefined' && chatEl) {
    const thSlotSelector = '.TH-render[data-th-html]:not([data-th-rendered="1"]):not([data-th-parked="1"])';
    const thObserver = new MutationObserver((mutations) => {
      for (const mut of mutations) {
        for (const node of mut.addedNodes) {
          if (!node || node.nodeType !== 1 || node.tagName === 'IFRAME') continue;
          if (node.dataset?.thParked === '1') continue;
          if (node.matches?.(thSlotSelector) || node.querySelector?.(thSlotSelector)) {
            hydratePendingFrontendSlots(node, null, { preferActive: true, pool: iframePool });
          }
        }
      }
    });
    thObserver.observe(chatEl, { childList: true, subtree: true });
  }

  const scrollToLatestFloor = (targetIdx = -1) => {
    if (!sheldMainEl) return;
    const jump = () => {
      const floors = chatEl.querySelectorAll('.mes');
      const target = targetIdx >= 0
        ? chatEl.querySelector(`.mes[mesid="${targetIdx}"]`)
        : (floors.length > 0 ? floors[floors.length - 1] : null);
      if (!target) {
        sheldMainEl.scrollTop = sheldMainEl.scrollHeight;
        return;
      }
      const containerRect = sheldMainEl.getBoundingClientRect();
      const floorRect = target.getBoundingClientRect();
      const nextTop = Math.max(0, sheldMainEl.scrollTop + (floorRect.top - containerRect.top) - 8);
      sheldMainEl.scrollTop = nextTop;
    };
    jump();
    requestAnimationFrame(jump);
    setTimeout(jump, 180);
  };

  const syncLatestMvuStatToChat = () => {
    const rt = getRuntime();
    if (!rt || !Array.isArray(rt.chat)) return;
    if (typeof rt.syncLatestFloorMvuToChat === 'function') {
      rt.syncLatestFloorMvuToChat();
      return;
    }
    let syncVars = null;
    for (let k = rt.chat.length - 1; k >= 0; k--) {
      const v = typeof rt.getVariablesReadonly === 'function'
        ? rt.getVariablesReadonly({ type: 'message', message_id: k })
        : rt.getVariables({ type: 'message', message_id: k });
      if (v && v.stat_data) {
        syncVars = v;
        break;
      }
    }
    if (syncVars) {
      const existing = typeof rt.getVariables === 'function' ? (rt.getVariables({ type: 'chat' }) || {}) : {};
      const mvuKeys = new Set(['stat_data', 'display_data', 'delta_data', 'schema', 'initialized_lorebooks', 'snapshot', 'ignore_cleanup']);
      const merged = {};
      for (const [k, v] of Object.entries(existing)) {
        if (!mvuKeys.has(k)) merged[k] = v;
      }
      Object.assign(merged, syncVars);
      rt.replaceVariables(merged, { type: 'chat', _allowFullReplace: true });
    }
  };

  let buildFloorElementRef = null;
  const renderSingleMessage = async (mesIdx, { scrollBottom = false, scrollToTop = false } = {}) => {
    const m = getRuntime().chat[mesIdx];
    const oldNode = chatEl.querySelector(`.mes[mesid="${mesIdx}"]`);
    if (!m || !oldNode || typeof buildFloorElementRef !== 'function') {
      return renderAllMessages({ scrollBottom: scrollBottom || scrollToTop });
    }
    const prevTop = sheldMainEl ? sheldMainEl.scrollTop : 0;
    const prevH = sheldMainEl ? sheldMainEl.scrollHeight : 0;
    const prevCh = sheldMainEl ? sheldMainEl.clientHeight : 0;
    const wasNearBottom = sheldMainEl ? (prevH - prevTop - prevCh < 160) : false;
    const total = getRuntime().chat.length;
    iframePool?.releaseAllInContainer(oldNode);
    const newNode = buildFloorElementRef(m, mesIdx, total, true);
    oldNode.replaceWith(newNode);
    await bus.emit(
      m.is_user ? TAVERN_EVENTS.USER_MESSAGE_RENDERED : TAVERN_EVENTS.CHARACTER_MESSAGE_RENDERED,
      mesIdx
    );
    if (scrollToTop || scrollBottom || wasNearBottom) {
      scrollToLatestFloor(scrollToTop ? mesIdx : -1);
    } else if (sheldMainEl) {
      sheldMainEl.scrollTop = prevTop;
    }
  };

  const jumpToFloorWindow = async (targetFloorIdx) => {
    const total = getRuntime().chat.length;
    if (total <= 0) return;
    const clampedTarget = Math.max(0, Math.min(total - 1, Math.floor(Number(targetFloorIdx) || 0)));
    const winSize = Math.min(40, MAX_RENDERED_DOM_FLOORS, total);
    const desiredEnd = Math.min(total, Math.max(winSize, clampedTarget + Math.ceil(winSize / 2)));
    visibleFloorLimit = Math.max(visibleFloorLimit || winSize, winSize);
    windowEndOffset = Math.max(0, total - desiredEnd);
    const hydrateStart = Math.max(0, desiredEnd - visibleFloorLimit - 2);
    await getRuntime().hydrateFloorVariablesRange?.(hydrateStart, Math.max(0, desiredEnd - 1));
    await renderAllMessages({ emitMoreLoaded: true });
    scrollToLatestFloor(clampedTarget);
  };

  const renderAllMessages = async ({
    scrollBottom = false,
    emitUserIdx = -1,
    emitHistoricalAi = true,
    emitMoreLoaded = false,
  } = {}) => {
    const _renderT0 = typeof performance !== "undefined" ? performance.now() : Date.now();
    const seq = ++renderSeq;
    const frag = document.createDocumentFragment();
    const allItems = getRuntime().chat.map((m, i) => ({ m, i }));
    const total = allItems.length;
    const configuredVisible = getVisibleFloorsSetting();

    if (scrollBottom || emitUserIdx >= 0) {
      windowEndOffset = 0;
    }
    if (total === 0) {
      windowEndOffset = 0;
    } else if (windowEndOffset >= total) {
      windowEndOffset = Math.max(0, total - 1);
    }

    const requestedSpan = visibleFloorLimit === 0 ? MAX_RENDERED_DOM_FLOORS : visibleFloorLimit;
    const effectiveLimit = Math.max(1, Math.min(MAX_RENDERED_DOM_FLOORS, requestedSpan));
    const endIdx = total > 0 ? Math.max(1, total - windowEndOffset) : 0;
    const startIdx = Math.max(0, endIdx - effectiveLimit);
    const hiddenCount = startIdx;
    const hiddenAfter = Math.max(0, total - endIdx);
    const snapshot = allItems.slice(startIdx, endIdx);

    const showTopBanner = hiddenCount > 0
      || hiddenAfter > 0
      || (configuredVisible > 0 && total > configuredVisible && effectiveLimit > configuredVisible);

    if (showTopBanner) {
      const foldBar = document.createElement('div');
      foldBar.className = 'dl-fold-banner';
      const info = document.createElement('span');
      info.className = 'dl-fold-info';
      if (hiddenCount > 0 && hiddenAfter > 0) {
        info.textContent = `当前浏览第 ${startIdx}–${endIdx - 1} 层（前折 ${hiddenCount} 层 · 后折 ${hiddenAfter} 层 · 共 ${total} 层）`;
      } else if (hiddenCount > 0) {
        info.textContent = `已折叠前面 ${hiddenCount} 层历史消息（当前第 ${startIdx}–${endIdx - 1} 层 / 共 ${total} 层）`;
      } else if (hiddenAfter > 0) {
        info.textContent = `当前浏览开局第 0–${endIdx - 1} 层（后续还有 ${hiddenAfter} 层 / 共 ${total} 层）`;
      } else {
        info.textContent = `当前已展开全部 ${total} 层消息`;
      }

      const btns = document.createElement('div');
      btns.className = 'dl-fold-actions';

      if (hiddenCount > 0) {
        const stepUp = Math.min(20, hiddenCount);
        const moreBtn = document.createElement('button');
        moreBtn.type = 'button';
        moreBtn.className = 'dl-btn dl-btn-sm';
        moreBtn.textContent = `展开前 ${stepUp} 层`;
        moreBtn.addEventListener('click', async () => {
          const prevHeight = sheldMainEl ? sheldMainEl.scrollHeight : 0;
          const prevTop = sheldMainEl ? sheldMainEl.scrollTop : 0;
          if (effectiveLimit + stepUp <= MAX_RENDERED_DOM_FLOORS) {
            visibleFloorLimit = effectiveLimit + stepUp;
            await renderAllMessages({ emitMoreLoaded: true });
            if (sheldMainEl) {
              sheldMainEl.scrollTop = prevTop + (sheldMainEl.scrollHeight - prevHeight);
            }
          } else {
            // 超过单窗 60 层安全容量时平滑上移滑动窗口，确保千层 DOM 节点恒定不膨胀
            visibleFloorLimit = MAX_RENDERED_DOM_FLOORS;
            windowEndOffset += stepUp;
            await renderAllMessages({ emitMoreLoaded: true });
            scrollToLatestFloor(Math.max(0, startIdx - 1));
          }
        });
        btns.appendChild(moreBtn);

        if (total <= MAX_RENDERED_DOM_FLOORS) {
          const allBtn = document.createElement('button');
          allBtn.type = 'button';
          allBtn.className = 'dl-btn dl-btn-sm';
          allBtn.textContent = '展开全部';
          allBtn.addEventListener('click', async () => {
            windowEndOffset = 0;
            visibleFloorLimit = total;
            await renderAllMessages({ emitMoreLoaded: true });
          });
          btns.appendChild(allBtn);
        } else {
          const jumpBtn = document.createElement('button');
          jumpBtn.type = 'button';
          jumpBtn.className = 'dl-btn dl-btn-sm';
          jumpBtn.textContent = '跳至楼层 / 开局';
          jumpBtn.title = `当前共 ${total} 层，按窗口安全跳转浏览任意楼层（避免一次性挂载千层卡死）`;
          jumpBtn.addEventListener('click', async () => {
            const rawTarget = window.prompt(`输入要跳转查看的楼层号（0 ~ ${total - 1}，输入 0 直达开局首层）：`, '0');
            if (rawTarget === null) return;
            const parsed = Number(rawTarget.trim());
            if (!Number.isFinite(parsed)) return;
            await jumpToFloorWindow(parsed);
          });
          btns.appendChild(jumpBtn);
        }
      }

      const resetCount = configuredVisible > 0 ? configuredVisible : DEFAULT_VISIBLE_FLOORS;
      if (hiddenAfter > 0 || (configuredVisible > 0 && total > configuredVisible && effectiveLimit > configuredVisible)) {
        const collapseBtn = document.createElement('button');
        collapseBtn.type = 'button';
        collapseBtn.className = 'dl-btn dl-btn-sm';
        collapseBtn.textContent = hiddenAfter > 0 ? `回到最新 ${resetCount} 层` : `仅看最近 ${resetCount} 层`;
        collapseBtn.addEventListener('click', async () => {
          windowEndOffset = 0;
          visibleFloorLimit = resetCount;
          await renderAllMessages({ scrollBottom: true, emitMoreLoaded: true });
        });
        btns.appendChild(collapseBtn);
      }
      foldBar.append(info, btns);
      frag.appendChild(foldBar);
    }

    const switchSwipe = async (mesIdx, delta) => {
      const msg = getRuntime().chat[mesIdx];
      if (!msg || msg.is_user || !Array.isArray(msg.swipes) || msg.swipes.length <= 1) return;
      const len = msg.swipes.length;
      const cur = Number(msg.swipe_id || 0);
      const next = (cur + delta + len) % len;
      msg.swipe_id = next;
      msg.mes = msg.swipes[next] ?? '';
      if (Array.isArray(msg.swipe_info) && msg.swipe_info[next]?.extra) {
        const swEx = msg.swipe_info[next].extra;
        msg.extra = {
          ...(msg.extra || {}),
          ...(swEx.reasoning !== undefined ? { reasoning: swEx.reasoning } : {}),
          ...(swEx.gen_started !== undefined ? { gen_started: swEx.gen_started } : {}),
          ...(swEx.gen_duration_ms !== undefined ? { gen_duration_ms: swEx.gen_duration_ms } : {}),
        };
      }
      syncLatestMvuStatToChat();
      getRuntime().saveChat();
      await renderSingleMessage(mesIdx);
      await bus.emit(TAVERN_EVENTS.MESSAGE_SWIPED, mesIdx);
    };

    const deleteFloorFrom = async (mesIdx) => {
      if (document.body.dataset.generating === 'true') {
        window.toastr.warning('请先停止当前生成再删除楼层');
        return;
      }
      const idx = Number(mesIdx);
      if (!Number.isInteger(idx) || idx <= 0 || idx >= getRuntime().chat.length) return;
      const delCount = getRuntime().chat.length - idx;
      const tip = delCount === 1
        ? `确定删除第 ${idx} 层吗？`
        : `确定删除第 ${idx} 层及之后的共 ${delCount} 层，回退到第 ${idx - 1} 层重新开始吗？`;
      if (!window.confirm(tip)) return;

      getRuntime().chat.splice(idx);
      windowEndOffset = 0;
      await getRuntime().onFloorsTruncated?.(idx);
      syncLatestMvuStatToChat();
      getRuntime().saveChat();
      await renderAllMessages();
      await bus.emit(TAVERN_EVENTS.MESSAGE_DELETED, idx);
      await bus.emit(TAVERN_EVENTS.CHAT_CHANGED, getRuntime().chatId);
      window.toastr.success(`已删除第 ${idx} 层起共 ${delCount} 层，当前已回退到第 ${getRuntime().chat.length - 1} 层`);
    };

    const openInlineEditor = (mesIdx, mesDiv, textDiv) => {
      if (document.body.dataset.generating === 'true') {
        window.toastr.warning('请先停止当前生成再编辑楼层');
        return;
      }
      const msg = getRuntime().chat[mesIdx];
      if (!msg || mesDiv.querySelector('.dl-mes-editor')) return;

      const editorWrap = document.createElement('div');
      editorWrap.className = 'dl-mes-editor';

      const ta = document.createElement('textarea');
      ta.className = 'dl-mes-edit-area';
      ta.value = msg.mes || '';

      const actions = document.createElement('div');
      actions.className = 'dl-mes-edit-actions';

      const cancelBtn = document.createElement('button');
      cancelBtn.type = 'button';
      cancelBtn.className = 'dl-btn dl-btn-sm';
      cancelBtn.textContent = '取消';
      cancelBtn.addEventListener('click', () => {
        editorWrap.remove();
        textDiv.classList.remove('dl-hidden');
      });

      const doSave = async (recalcMvu = false) => {
        const nextText = ta.value;
        msg.mes = nextText;
        msg._rev = (Number(msg._rev) || 0) + 1;
        if (Array.isArray(msg.swipes) && msg.swipes.length > 0) {
          const sId = Number(msg.swipe_id || 0);
          if (sId >= 0 && sId < msg.swipes.length) msg.swipes[sId] = nextText;
        }
        getRuntime().saveChat();
        await renderSingleMessage(mesIdx);
        await bus.emit(TAVERN_EVENTS.MESSAGE_EDITED, mesIdx);
        await bus.emit(TAVERN_EVENTS.MESSAGE_UPDATED, mesIdx);
        if (recalcMvu && !msg.is_user && mesIdx > 0) {
          try {
            await getRuntime().hydrateFloorVariablesRange?.(Math.max(0, mesIdx - 2), mesIdx);
            getRuntime().mvuPipeline.prepareAssistantMessage(mesIdx);
            const res = await getRuntime().mvuPipeline.processMessage(mesIdx, { force: true });
            if (res?.ok) {
              window.toastr.success(`第 ${mesIdx} 层已保存并重新更新 MVU 状态栏`);
            } else {
              window.toastr.info(`第 ${mesIdx} 层已保存（未检测到可更新的 <UpdateVariable>）`);
            }
          } catch (err) {
            window.toastr.error(err?.message || String(err), 'MVU 重算失败');
          }
        } else {
          window.toastr.success(`第 ${mesIdx} 层已保存`);
        }
      };

      const saveBtn = document.createElement('button');
      saveBtn.type = 'button';
      saveBtn.className = 'dl-btn dl-btn-sm dl-btn-primary';
      saveBtn.textContent = '保存';
      saveBtn.addEventListener('click', () => doSave(false));

      actions.appendChild(cancelBtn);
      if (!msg.is_user && mesIdx > 0) {
        const mvuBtn = document.createElement('button');
        mvuBtn.type = 'button';
        mvuBtn.className = 'dl-btn dl-btn-sm';
        mvuBtn.textContent = '保存并重算MVU';
        mvuBtn.addEventListener('click', () => doSave(true));
        actions.appendChild(mvuBtn);
      }
      actions.appendChild(saveBtn);

      editorWrap.append(ta, actions);
      textDiv.classList.add('dl-hidden');
      textDiv.insertAdjacentElement('afterend', editorWrap);
      ta.focus();
    };

    const buildFloorElement = (m, i, totalCount, preferActiveIframe = true) => {
      const mesDiv = document.createElement('div');
      const baseMesCls = i === totalCount - 1 ? 'mes last_mes' : 'mes';
      mesDiv.className = m.is_system ? `${baseMesCls} dl-mes-system-hidden` : baseMesCls;
      mesDiv.setAttribute('mesid', String(i));
      mesDiv.setAttribute('is_user', m.is_user ? 'true' : 'false');
      mesDiv.setAttribute('is_system', m.is_system ? 'true' : 'false');

      const headerDiv = document.createElement('div');
      headerDiv.className = 'mes_header';
      const nameDiv = document.createElement('div');
      nameDiv.className = 'mes_name name_text';
      const rawFloorName = String(m.name || (m.is_user ? '你' : cardMeta.name) || '');
      nameDiv.textContent = (!m.is_user && rawFloorName === '斗罗宇宙') ? '斗罗' : rawFloorName;
      headerDiv.appendChild(nameDiv);

      if (m.is_system) {
        const hiddenBadge = document.createElement('span');
        hiddenBadge.className = 'dl-mes-hidden-badge';
        hiddenBadge.textContent = '已隐藏';
        hiddenBadge.title = '该楼层已隐藏（/hide），不会随上下文发送给主模型';
        headerDiv.appendChild(hiddenBadge);
      }

      if (!m.is_user && (m.extra?.gen_started || m.extra?.gen_duration_ms != null)) {
        const metaSpan = document.createElement('span');
        metaSpan.className = 'dl-mes-call-meta';
        const parts = [];
        if (m.extra.gen_started) parts.push(formatGenTime(m.extra.gen_started));
        if (m._isPlaceholder && m.extra.gen_started) {
          const sec = Math.max(0, Math.floor((Date.now() - Number(m.extra.gen_started)) / 1000));
          parts.push(`${sec}s`);
        } else if (m.extra.gen_duration_ms != null) {
          parts.push(formatGenDuration(m.extra.gen_duration_ms));
        }
        metaSpan.textContent = parts.join(' · ');
        const fullTime = m.extra.gen_started ? new Date(Number(m.extra.gen_started)).toLocaleString() : '';
        const durStr = m.extra.gen_duration_ms != null ? formatGenDuration(m.extra.gen_duration_ms) : '';
        metaSpan.title = [fullTime && `时间：${fullTime}`, durStr && `耗时：${durStr}`].filter(Boolean).join(' | ');
        headerDiv.appendChild(metaSpan);
      }

      const headerActions = document.createElement('div');
      headerActions.className = 'dl-mes-actions mes_buttons extraMesButtons';
      const swipeCount = Array.isArray(m.swipes) && m.swipes.length > 0 ? m.swipes.length : 1;
      const isLastAiFloor = !m.is_user && i === totalCount - 1 && i > 0 && !m._isPlaceholder;
      if (!m.is_user && (swipeCount > 1 || isLastAiFloor)) {
        const swipeBar = document.createElement('div');
        swipeBar.className = 'dl-swipe-bar';
        const curSwipe = Number(m.swipe_id || 0);
        if (swipeCount > 1) {
          const prevBtn = document.createElement('button');
          prevBtn.type = 'button';
          prevBtn.className = 'swipe_left';
          prevBtn.textContent = '‹';
          prevBtn.title = '上一条回复';
          prevBtn.addEventListener('click', () => switchSwipe(i, -1));
          swipeBar.appendChild(prevBtn);
        }
        const counter = document.createElement('span');
        counter.className = 'swipes-counter';
        counter.textContent = `${curSwipe + 1} / ${swipeCount}`;
        swipeBar.appendChild(counter);
        const nextBtn = document.createElement('button');
        nextBtn.type = 'button';
        nextBtn.className = 'swipe_right';
        nextBtn.textContent = '›';
        nextBtn.title = isLastAiFloor && curSwipe >= swipeCount - 1 ? '生成新版本' : '下一条回复';
        nextBtn.addEventListener('click', () => {
          if (isLastAiFloor && Number(m.swipe_id || 0) >= ((Array.isArray(m.swipes) ? m.swipes.length : 1) - 1)) {
            getRunAiGeneration()?.({ mode: 'swipe' });
          } else {
            switchSwipe(i, 1);
          }
        });
        swipeBar.appendChild(nextBtn);
        headerActions.appendChild(swipeBar);
      }
      if (!m._isPlaceholder) {
        const editBtn = document.createElement('button');
        editBtn.type = 'button';
        editBtn.className = 'dl-mes-edit-btn';
        editBtn.textContent = '编辑';
        editBtn.title = `编辑第 ${i} 层内容`;
        editBtn.addEventListener('click', () => openInlineEditor(i, mesDiv, textDiv));
        headerActions.appendChild(editBtn);
      }
      if (i > 0 && !m._isPlaceholder) {
        const delBtn = document.createElement('button');
        delBtn.type = 'button';
        delBtn.className = 'dl-mes-del-btn';
        delBtn.textContent = '删除';
        delBtn.title = `删除第 ${i} 层及之后楼层`;
        delBtn.addEventListener('click', () => deleteFloorFrom(i));
        headerActions.appendChild(delBtn);
      }
      if (headerActions.childNodes.length > 0) {
        headerDiv.appendChild(headerActions);
      }

      const depth = Math.max(0, totalCount - 1 - i);
      const textDiv = document.createElement('div');
      textDiv.className = 'mes_text';

      const rawSourceMes = typeof m.extra?.display_text === 'string'
        ? m.extra.display_text
        : String(m.mes || '');
      mesDiv.dataset.dlRenderSig = `${m.swipe_id || 0}:${rawSourceMes.length}:${String(m.extra?.reasoning || '').length}:${m._isPlaceholder ? 1 : 0}:${rawSourceMes.slice(0, 32)}:${rawSourceMes.slice(-32)}`;

      let reasoningEl = null;
      if (m.is_user) {
        textDiv.textContent = rawSourceMes;
      } else {
        const { reasoning, content, isThinking } = extractReasoningFromText(rawSourceMes, m.extra?.reasoning || '');
        if (reasoning) {
          reasoningEl = document.createElement('details');
          reasoningEl.className = 'dl-reasoning mes_reasoning';
          const summary = document.createElement('summary');
          summary.className = 'mes_reasoning_header';
          summary.textContent = isThinking ? '思考中…' : `思考过程（${reasoning.length} 字）`;
          const rBody = document.createElement('div');
          rBody.className = 'dl-reasoning-body';
          rBody.innerHTML = getRuntime().formatAsTavernRegexedString(reasoning, 'reasoning', 'display', depth);
          reasoningEl.append(summary, rBody);
        }
        renderHtmlWithFrontendIframes(
          textDiv,
          formatMarkdownToHtml(getRuntime().formatAsTavernRegexedString(content, 'ai_output', 'display', depth)),
          i,
          { preferActive: preferActiveIframe, pool: iframePool }
        );
      }

      // 对齐 SillyTavern 标准 DOM 层级 (.mes[mesid] > .mes_block > .mes_text)，兼容按 parentElement.parentElement 读取 mesid 的拓展（如智绘姬点击生图）
      const blockDiv = document.createElement('div');
      blockDiv.className = 'mes_block';
      blockDiv.style.width = '100%';
      blockDiv.style.minWidth = '0';
      blockDiv.appendChild(headerDiv);
      if (reasoningEl) blockDiv.appendChild(reasoningEl);
      blockDiv.appendChild(textDiv);
      mesDiv.appendChild(blockDiv);
      return mesDiv;
    };
    buildFloorElementRef = buildFloorElement;

    // 确定性释放上一轮 DOM 容器中的全部受管沙箱 iframe，再挂载新窗口
    iframePool?.releaseAllInContainer(chatEl);

    iframePool?.beginBatchMount?.();
    let batchEnded = false;
    const finishBatch = () => {
      if (batchEnded) return;
      batchEnded = true;
      iframePool?.endBatchMount?.();
    };
    let hasPrevDom = false;
    let prevScrollHeight = 0;
    let wasNearBottom = false;
    let prevDistFromBottom = 0;
    try {
      const activeTailThreshold = Math.max(0, snapshot.length - MAX_ACTIVE_IFRAMES);
      for (let sIdx = 0; sIdx < snapshot.length; sIdx++) {
        const { m, i } = snapshot[sIdx];
        const preferActiveIframe = sIdx >= activeTailThreshold;
        frag.appendChild(buildFloorElement(m, i, total, preferActiveIframe));
      }

      if (hiddenAfter > 0) {
        const bottomBar = document.createElement('div');
        bottomBar.className = 'dl-fold-banner dl-fold-banner-bottom';
        const bInfo = document.createElement('span');
        bInfo.className = 'dl-fold-info';
        bInfo.textContent = `下方折叠了后续 ${hiddenAfter} 层消息（第 ${endIdx}–${total - 1} 层）`;
        const bActions = document.createElement('div');
        bActions.className = 'dl-fold-actions';

        const stepDown = Math.min(20, hiddenAfter);
        const nextWinBtn = document.createElement('button');
        nextWinBtn.type = 'button';
        nextWinBtn.className = 'dl-btn dl-btn-sm';
        nextWinBtn.textContent = `向后看 ${stepDown} 层`;
        nextWinBtn.addEventListener('click', async () => {
          windowEndOffset = Math.max(0, windowEndOffset - stepDown);
          await renderAllMessages({ emitMoreLoaded: true });
        });

        const latestBtn = document.createElement('button');
        latestBtn.type = 'button';
        latestBtn.className = 'dl-btn dl-btn-sm dl-btn-primary';
        latestBtn.textContent = '直达最新楼层';
        latestBtn.addEventListener('click', async () => {
          windowEndOffset = 0;
          visibleFloorLimit = configuredVisible > 0 ? configuredVisible : DEFAULT_VISIBLE_FLOORS;
          await renderAllMessages({ scrollBottom: true, emitMoreLoaded: true });
        });

        bActions.append(nextWinBtn, latestBtn);
        bottomBar.append(bInfo, bActions);
        frag.appendChild(bottomBar);
      }

      if (seq !== renderSeq) {
        finishBatch();
        return;
      }
      hasPrevDom = chatEl.childElementCount > 0;
      const prevScrollTop = sheldMainEl ? sheldMainEl.scrollTop : 0;
      prevScrollHeight = sheldMainEl ? sheldMainEl.scrollHeight : 0;
      const prevClientHeight = sheldMainEl ? sheldMainEl.clientHeight : 0;
      wasNearBottom = hasPrevDom && sheldMainEl && hiddenAfter === 0
        ? (prevScrollHeight - prevScrollTop - prevClientHeight < 160)
        : false;
      prevDistFromBottom = Math.max(0, prevScrollHeight - prevScrollTop);

      chatEl.replaceChildren(frag);
      if (scrollBottom || wasNearBottom) {
        scrollToLatestFloor();
      } else if (hasPrevDom && sheldMainEl && prevScrollHeight > 0) {
        sheldMainEl.scrollTop = Math.max(0, sheldMainEl.scrollHeight - prevDistFromBottom);
      }
      finishBatch();
    } catch (renderErr) {
      finishBatch();
      throw renderErr;
    }

    for (const { m, i } of snapshot) {
      if (seq !== renderSeq) return;
      if (m?._isPlaceholder) continue;
      if (m.is_user) {
        if (i === emitUserIdx) {
          await bus.emit(TAVERN_EVENTS.USER_MESSAGE_RENDERED, i);
        }
      } else if (emitHistoricalAi) {
        await bus.emit(TAVERN_EVENTS.CHARACTER_MESSAGE_RENDERED, i);
      }
    }
    if (emitMoreLoaded && seq === renderSeq && snapshot.length > 0 && TAVERN_EVENTS?.MORE_MESSAGES_LOADED) {
      await bus.emit(TAVERN_EVENTS.MORE_MESSAGES_LOADED);
    }
    if (scrollBottom || wasNearBottom) {
      scrollToLatestFloor();
    } else if (hasPrevDom && sheldMainEl && prevScrollHeight > 0) {
      sheldMainEl.scrollTop = Math.max(0, sheldMainEl.scrollHeight - prevDistFromBottom);
    }
    const _renderDt = Math.round((typeof performance !== "undefined" ? performance.now() : Date.now()) - _renderT0);
    if (_renderDt >= 200) {
      globalThis.__dlLogger?.audit?.("Perf", `slow renderAllMessages floors=${getRuntime().chat.length} win=${snapshot.length} dt=${_renderDt}ms`, "warn");
    }
  };

  const swipeMessageTo = async (mesIdx, deltaOrTarget, isAbsolute = false) => {
    const runtime = getRuntime();
    const msg = runtime.chat[mesIdx];
    if (!msg || msg.is_user || !Array.isArray(msg.swipes) || msg.swipes.length <= 1) return;
    const len = msg.swipes.length;
    const cur = Number(msg.swipe_id || 0);
    const next = isAbsolute
      ? Math.max(0, Math.min(len - 1, Number(deltaOrTarget) || 0))
      : (cur + (Number(deltaOrTarget) || 0) + len) % len;
    if (next === cur) return;
    msg.swipe_id = next;
    msg.mes = msg.swipes[next] ?? '';
    if (Array.isArray(msg.swipe_info) && msg.swipe_info[next]?.extra) {
      const swEx = msg.swipe_info[next].extra;
      msg.extra = {
        ...(msg.extra || {}),
        ...(swEx.reasoning !== undefined ? { reasoning: swEx.reasoning } : {}),
        ...(swEx.gen_started !== undefined ? { gen_started: swEx.gen_started } : {}),
        ...(swEx.gen_duration_ms !== undefined ? { gen_duration_ms: swEx.gen_duration_ms } : {}),
      };
    }
    syncLatestMvuStatToChat();
    runtime.saveChat();
    await renderSingleMessage(mesIdx);
    await bus.emit(TAVERN_EVENTS.MESSAGE_SWIPED, mesIdx);
  };

  return {
    DEFAULT_VISIBLE_FLOORS,
    MAX_RENDERED_DOM_FLOORS,
    getVisibleFloorsSetting,
    setVisibleFloorsSetting,
    getVisibleFloorLimit: () => visibleFloorLimit,
    setVisibleFloorLimit: (v) => { visibleFloorLimit = v; windowEndOffset = 0; },
    getWindowEndOffset: () => windowEndOffset,
    setWindowEndOffset: (v) => { windowEndOffset = Math.max(0, Number(v) || 0); },
    resetVisibleFloorLimit: () => {
      visibleFloorLimit = getVisibleFloorsSetting();
      windowEndOffset = 0;
    },
    jumpToFloorWindow,
    scrollToLatestFloor,
    mountGenerationFloors: async ({ userIdx = -1, aiIdx } = {}) => {
      const rt = getRuntime();
      const total = rt.chat.length;
      if (windowEndOffset > 0 || typeof buildFloorElementRef !== 'function' || chatEl.childElementCount === 0) {
        windowEndOffset = 0;
        await renderAllMessages({ scrollBottom: true, emitUserIdx: userIdx, emitHistoricalAi: false });
        return;
      }
      chatEl.querySelectorAll('.mes.last_mes').forEach((el) => {
        if (Number(el.getAttribute('mesid')) !== total - 1) el.classList.remove('last_mes');
      });
      if (userIdx >= 0 && rt.chat[userIdx]) {
        const existingUser = chatEl.querySelector(`.mes[mesid="${userIdx}"]`);
        const userNode = buildFloorElementRef(rt.chat[userIdx], userIdx, total, true);
        if (existingUser) {
          iframePool?.releaseAllInContainer(existingUser);
          existingUser.replaceWith(userNode);
        } else {
          chatEl.appendChild(userNode);
        }
      }
      if (aiIdx >= 0 && rt.chat[aiIdx]) {
        const existingAi = chatEl.querySelector(`.mes[mesid="${aiIdx}"]`);
        const aiNode = buildFloorElementRef(rt.chat[aiIdx], aiIdx, total, true);
        if (existingAi) {
          iframePool?.releaseAllInContainer(existingAi);
          existingAi.replaceWith(aiNode);
        } else {
          chatEl.appendChild(aiNode);
        }
      }
      const requestedSpan = visibleFloorLimit === 0 ? MAX_RENDERED_DOM_FLOORS : visibleFloorLimit;
      const effectiveLimit = Math.max(1, Math.min(MAX_RENDERED_DOM_FLOORS, requestedSpan));
      const renderedFloors = Array.from(chatEl.querySelectorAll(':scope > .mes'));
      if (renderedFloors.length > effectiveLimit) {
        const excess = renderedFloors.length - effectiveLimit;
        for (let k = 0; k < excess; k++) {
          iframePool?.releaseAllInContainer(renderedFloors[k]);
          renderedFloors[k].remove();
        }
        const firstKeptIdx = Number(renderedFloors[excess]?.getAttribute('mesid') || 0);
        const topInfo = chatEl.querySelector(':scope > .dl-fold-banner:not(.dl-fold-banner-bottom) .dl-fold-info');
        if (topInfo && firstKeptIdx > 0) {
          topInfo.textContent = `已折叠前面 ${firstKeptIdx} 层历史消息（当前第 ${firstKeptIdx}–${total - 1} 层 / 共 ${total} 层）`;
        }
      }
      scrollToLatestFloor();
      if (userIdx >= 0 && rt.chat[userIdx]) {
        await bus.emit(TAVERN_EVENTS.USER_MESSAGE_RENDERED, userIdx);
      }
      scrollToLatestFloor();
    },
    rollbackAbortedGenerationFloor: async ({ mode = 'normal', aiIdx = -1 } = {}) => {
      const rt = getRuntime();
      if (mode === 'normal') {
        const node = aiIdx >= 0 ? chatEl.querySelector(`.mes[mesid="${aiIdx}"]`) : null;
        if (node) {
          iframePool?.releaseAllInContainer(node);
          node.remove();
        }
        const lastIdx = rt.chat.length - 1;
        if (lastIdx >= 0) {
          chatEl.querySelector(`.mes[mesid="${lastIdx}"]`)?.classList.add('last_mes');
        }
        return;
      }
      if (aiIdx >= 0 && rt.chat[aiIdx]) {
        await renderSingleMessage(aiIdx);
        return;
      }
      await renderAllMessages({ emitHistoricalAi: false });
    },
    renderSingleMessage,
    renderAllMessages,
    swipeMessageTo,
    syncLatestMvuStatToChat,
  };
}
