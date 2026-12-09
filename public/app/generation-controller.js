/**
 * 主聊天发送框、流式输出渲染、防息屏保活与生成调度控制器
 */
import {
  extractReasoningFromText,
  formatMarkdownToHtml,
  replaceStreamingFrontendBlocks,
} from '../shim/tavern/formatters.js?v=1.0.1';
import { platform } from '../core/platform.js?v=1.0.1';
import { isPowerSaveModeEnabled } from '../ui/api-modal.js?v=1.0.1';
import { formatGenTime } from './helpers.js?v=1.0.1';

export function computeStreamingScheduleDelay({ textLength = 0, lastCostMs = 0, powerSaveMode = false } = {}) {
  const len = Math.max(0, Number(textLength) || 0);
  const cost = Math.max(0, Number(lastCostMs) || 0);
  if (powerSaveMode) {
    const baseDelay = len > 3000 ? 650 : (len > 1200 ? 420 : 260);
    const costBackoff = cost > 12 ? Math.min(1000, Math.round(cost * 4.5)) : 0;
    return Math.max(baseDelay, costBackoff);
  }
  const delay = len > 3000 ? 320 : (len > 1200 ? 200 : 120);
  const costBackoff = cost > 16 ? Math.min(650, Math.round(cost * 3.5)) : 0;
  return Math.max(delay, costBackoff);
}

export function createStreamingRenderState() {
  return {
    lastContentNode: null,
    lastContentInput: null,
    lastStreamNode: null,
    lastStreamHtml: '',
  };
}

export function renderStreamingFrame({
  mesNode,
  sheldEl = null,
  fullText = '',
  apiReasoning = '',
  runtime,
  state,
  userTouchingSheld = false,
  doc = (typeof document !== 'undefined' ? document : null),
}) {
  if (!mesNode || !state) return { mutated: false, skippedContentPass: true };
  const textNode = mesNode.querySelector('.mes_text');
  const { reasoning, content, isThinking } = extractReasoningFromText(fullText || '', apiReasoning || '');
  const contentInput = content || (reasoning ? '' : '…');
  const needContentPass = Boolean(
    textNode && (state.lastContentNode !== textNode || state.lastContentInput !== contentInput)
  );
  let rDetails = reasoning ? mesNode.querySelector('.dl-reasoning') : null;
  const needReasoningMount = Boolean(reasoning && !rDetails && doc);
  const needOpenReasoningRender = Boolean(reasoning && rDetails && rDetails.open);
  const mayChangeScrollHeight = needContentPass || needReasoningMount || needOpenReasoningRender;

  const prevScrollTop = (mayChangeScrollHeight && sheldEl) ? sheldEl.scrollTop : 0;
  const nearBottom = (mayChangeScrollHeight && sheldEl)
    ? (sheldEl.scrollHeight - sheldEl.scrollTop - sheldEl.clientHeight < 96)
    : false;

  let domMutated = false;
  if (reasoning) {
    if (!rDetails && doc) {
      rDetails = doc.createElement('details');
      rDetails.className = 'dl-reasoning mes_reasoning';
      const summary = doc.createElement('summary');
      const rBody = doc.createElement('div');
      rBody.className = 'dl-reasoning-body';
      rDetails.append(summary, rBody);
      rDetails.addEventListener('toggle', () => {
        if (rDetails.open && rDetails.dataset.latestReasoning) {
          rBody.innerHTML = runtime.formatAsTavernRegexedString(rDetails.dataset.latestReasoning, 'reasoning', 'display', 0);
        }
      });
      (textNode?.parentElement || mesNode).insertBefore(rDetails, textNode);
      domMutated = true;
    }
    if (rDetails) {
      rDetails.dataset.latestReasoning = reasoning;
      const summary = rDetails.querySelector('summary');
      const rBody = rDetails.querySelector('.dl-reasoning-body');
      const nextSummary = isThinking || !content ? `思考中（${reasoning.length} 字）…` : `思考过程（${reasoning.length} 字）`;
      if (summary && summary.textContent !== nextSummary) {
        summary.textContent = nextSummary;
      }
      if (rBody && rDetails.open) {
        const nextRHtml = runtime.formatAsTavernRegexedString(reasoning, 'reasoning', 'display', 0);
        if (rBody.innerHTML !== nextRHtml) {
          rBody.innerHTML = nextRHtml;
          domMutated = true;
        }
      }
    }
  }

  if (needContentPass && textNode) {
    state.lastContentNode = textNode;
    state.lastContentInput = contentInput;
    const htmlPlaceholder = '<div class="dl-wb-hint" style="padding:8px 10px;">（前端交互组件生成中，完成后自动渲染…）</div>';
    const regexed = String(runtime.formatAsTavernRegexedString(contentInput, 'ai_output', 'display', 0) || '');
    // 在进入 formatMarkdownToHtml 之前剥离闭合/未闭合前端代码块，杜绝半截 <style> 或全屏遮罩泄露进主页面 DOM，并省掉 200KB 级冗余扫描
    const sanitizedForStream = replaceStreamingFrontendBlocks(regexed, htmlPlaceholder);
    const nextHtml = String(formatMarkdownToHtml(sanitizedForStream) || '');
    if (state.lastStreamNode !== textNode || state.lastStreamHtml !== nextHtml) {
      state.lastStreamNode = textNode;
      state.lastStreamHtml = nextHtml;
      textNode.innerHTML = nextHtml;
      domMutated = true;
    }
  }

  if (domMutated && sheldEl && !userTouchingSheld) {
    if (nearBottom) {
      const targetTop = sheldEl.scrollHeight - sheldEl.clientHeight;
      if (targetTop - sheldEl.scrollTop > 2) sheldEl.scrollTop = targetTop;
    } else if (Math.abs(sheldEl.scrollTop - prevScrollTop) > 1) {
      sheldEl.scrollTop = prevScrollTop;
    }
  }
  return { mutated: domMutated, skippedContentPass: !needContentPass };
}

export function initGenerationController({
  chatEl,
  runtime,
  cardMeta,
  bus,
  TAVERN_EVENTS,
  chatRenderer,
}) {
  const INPUT_DRAFT_KEY = 'dl_app_input_draft';
  const textareaEl = document.getElementById('send_textarea');
  const syncTextareaHeight = () => {
    if (!textareaEl) return;
    textareaEl.style.height = 'auto';
    textareaEl.style.height = `${Math.min(120, Math.max(38, textareaEl.scrollHeight))}px`;
  };
  try {
    const savedDraft = localStorage.getItem(INPUT_DRAFT_KEY);
    if (savedDraft && textareaEl && !textareaEl.value) {
      textareaEl.value = savedDraft;
    }
  } catch (_) {}
  textareaEl?.addEventListener('input', () => {
    syncTextareaHeight();
    try {
      if (textareaEl.value) localStorage.setItem(INPUT_DRAFT_KEY, textareaEl.value);
      else localStorage.removeItem(INPUT_DRAFT_KEY);
    } catch (_) {}
  });
  syncTextareaHeight();

  let activeStreamingIdx = -1;
  let activeStreamingMode = 'normal';
  let activeStreamingPrevText = '';
  let streamPending = null;
  let streamTimer = null;
  let streamRafId = 0;
  let lastStreamCostMs = 0;
  let streamRenderState = createStreamingRenderState();
  let activeLiveUpdateFn = null;
  let userTouchingSheld = false;
  const sheldEl = document.getElementById('sheld');
  sheldEl?.addEventListener('touchstart', () => { userTouchingSheld = true; }, { passive: true });
  sheldEl?.addEventListener('touchend', () => { userTouchingSheld = false; }, { passive: true });
  sheldEl?.addEventListener('touchcancel', () => { userTouchingSheld = false; }, { passive: true });

  const cancelScheduledStreamTick = () => {
    if (streamTimer) {
      clearTimeout(streamTimer);
      streamTimer = null;
    }
    if (streamRafId && typeof cancelAnimationFrame === 'function') {
      try { cancelAnimationFrame(streamRafId); } catch (_) {}
      streamRafId = 0;
    }
  };

  const flushStreamRender = () => {
    streamTimer = null;
    streamRafId = 0;
    if (!streamPending || activeStreamingIdx < 0) return;
    if (platform.isAppInBackground()) return;
    const _t0 = typeof performance !== 'undefined' ? performance.now() : Date.now();
    const { fullText, apiReasoning } = streamPending;
    streamPending = null;
    const effectiveFullText = activeStreamingMode === 'continue'
      ? (activeStreamingPrevText + fullText)
      : fullText;
    const streamMsg = runtime.chat[activeStreamingIdx];
    if (streamMsg && (streamMsg._isPlaceholder || activeStreamingMode === 'continue')) {
      streamMsg.mes = effectiveFullText;
      if (streamMsg._isPlaceholder && String(fullText || '').trim()) {
        streamMsg._hasStreamedTokens = true;
      }
    }
    const mesNode = chatEl.querySelector(`.mes[mesid="${activeStreamingIdx}"]`);
    if (!mesNode) return;
    renderStreamingFrame({
      mesNode,
      sheldEl,
      fullText: effectiveFullText,
      apiReasoning,
      runtime,
      state: streamRenderState,
      userTouchingSheld,
    });
    const _tEnd = typeof performance !== 'undefined' ? performance.now() : Date.now();
    lastStreamCostMs = Math.max(0, _tEnd - _t0);
  };

  const scheduleFlushOnFrame = () => {
    streamTimer = null;
    if (platform.isAppInBackground()) return;
    if (typeof requestAnimationFrame === 'function') {
      if (!streamRafId) {
        streamRafId = requestAnimationFrame(flushStreamRender);
      }
    } else {
      flushStreamRender();
    }
  };

  bus.on(TAVERN_EVENTS.STREAM_TOKEN_RECEIVED, (fullText, apiReasoning = '') => {
    if (activeStreamingIdx < 0) return;
    streamPending = { fullText, apiReasoning };
    // 后台驻留或锁屏期间仅在内存中接收流式缓冲，零正则、零 Markdown、零 DOM 重排，切回前台时立即补画最新一帧
    if (platform.isAppInBackground()) return;
    if (!streamTimer && !streamRafId) {
      const delay = computeStreamingScheduleDelay({
        textLength: String(fullText || '').length,
        lastCostMs: lastStreamCostMs,
        powerSaveMode: isPowerSaveModeEnabled(),
      });
      streamTimer = setTimeout(scheduleFlushOnFrame, delay);
    }
  });

  let wakeLockSentinel = null;
  const acquireWakeLock = async () => {
    // 省电降温模式或处于后台时不锁定屏幕常亮，交由系统自然暗屏/息屏并由原生前台服务保活网络流
    if (isPowerSaveModeEnabled() || platform.isAppInBackground()) return;
    try {
      if ('wakeLock' in navigator && navigator.wakeLock?.request && !wakeLockSentinel) {
        wakeLockSentinel = await navigator.wakeLock.request('screen');
        wakeLockSentinel.addEventListener?.('release', () => { wakeLockSentinel = null; });
      }
    } catch (_) {}
  };
  const releaseWakeLock = async () => {
    try {
      if (wakeLockSentinel) {
        await wakeLockSentinel.release();
        wakeLockSentinel = null;
      }
    } catch (_) {
      wakeLockSentinel = null;
    }
  };
  platform.onAppVisibilityChange((inBg) => {
    if (inBg) {
      cancelScheduledStreamTick();
      releaseWakeLock();
      return;
    }
    if (document.body.dataset.generating === 'true') {
      acquireWakeLock();
      activeLiveUpdateFn?.();
      if (activeStreamingIdx >= 0 && streamPending) {
        scheduleFlushOnFrame();
      }
    }
  });
  window.addEventListener('dl-powersave-changed', () => {
    if (isPowerSaveModeEnabled()) {
      releaseWakeLock();
    } else if (document.body.dataset.generating === 'true' && !platform.isAppInBackground()) {
      acquireWakeLock();
    }
  });

  window.__dlRenderSingleMessage = chatRenderer.renderSingleMessage;
  const notifyNativeGenState = (state) => {
    try {
      platform.setGenerationState(state);
    } catch (_) {}
  };
  const setGenerating = (flag, nativeEndState = 'idle') => {
    const busy = Boolean(flag);
    document.body.dataset.generating = busy ? 'true' : 'false';
    runtime._isGenerating = busy;
    runtime._streamingProcessor = busy
      ? {
          isFinished: false,
          isFinalizing: false,
          isStopped: false,
          get abortController() {
            return runtime.llmClient?.mainAbortController || { signal: { aborted: false } };
          },
        }
      : null;
    window.__dlSyncScriptHostState?.({ is_send_press: busy });
    const sendBtn = document.getElementById('send_but');
    if (sendBtn) {
      sendBtn.textContent = busy ? '停止' : '发送';
      if (busy) sendBtn.disabled = false;
    }
    const stopBtn = document.getElementById('mes_stop');
    if (stopBtn) {
      stopBtn.classList.toggle('dl-hidden', !busy);
      stopBtn.classList.toggle('displayNone', !busy);
    }
    const regenBtn = document.getElementById('option_regenerate');
    if (regenBtn) regenBtn.disabled = busy;
    if (busy) {
      acquireWakeLock();
      notifyNativeGenState('generating');
    } else {
      releaseWakeLock();
      if (nativeEndState) notifyNativeGenState(nativeEndState);
      cancelScheduledStreamTick();
      streamPending = null;
      lastStreamCostMs = 0;
      streamRenderState = createStreamingRenderState();
      activeLiveUpdateFn = null;
    }
  };

  window.__dlSetGenerating = setGenerating;

  const runAiGeneration = async ({ mode = 'normal', emitUserIdx = -1 } = {}) => {
    const isRegenLike = mode === 'regenerate' || mode === 'swipe';
    if (document.body.dataset.generating === 'true') {
      runtime.stopMainGeneration();
      return;
    }
    if (isRegenLike && runtime.chat.length <= 1) {
      window.toastr.info('第 0 层为开局消息，无法重演');
      return;
    }
    runtime.llmClient?.resetMainAbort?.();
    setGenerating(true);

    // 零死区停止监听：在挂载楼层与执行任何前置事件/拦截器之前立即就绪，确保任意时刻点击「停止」毫秒级生效
    let offMainStop = null;
    const stopRacePromise = new Promise((_, reject) => {
      if (typeof runtime.llmClient?.onMainStopRequested === 'function') {
        offMainStop = runtime.llmClient.onMainStopRequested(() => {
          const ab = new Error('生成已停止');
          ab.name = 'AbortError';
          reject(ab);
        });
      }
    });
    stopRacePromise.catch(() => {});

    let aiIdx;
    let prevText = '';
    let prevReasoning = '';
    let prevSwipeId = 0;
    if (isRegenLike && runtime.chat.length > 1 && !runtime.chat[runtime.chat.length - 1].is_user) {
      aiIdx = runtime.chat.length - 1;
      prevText = runtime.chat[aiIdx].mes || '';
      prevReasoning = runtime.chat[aiIdx].extra?.reasoning || '';
      prevSwipeId = Number(runtime.chat[aiIdx].swipe_id || 0);
      runtime.chat[aiIdx].mes = '…';
      if (runtime.chat[aiIdx].extra) runtime.chat[aiIdx].extra.reasoning = '';
      runtime.chat[aiIdx]._isPlaceholder = true;
      runtime.chat[aiIdx]._isInplaceSwipe = true;
    } else if (mode === 'continue' && runtime.chat.length > 1 && !runtime.chat[runtime.chat.length - 1].is_user) {
      aiIdx = runtime.chat.length - 1;
      prevText = runtime.chat[aiIdx].mes || '';
      prevReasoning = runtime.chat[aiIdx].extra?.reasoning || '';
    } else {
      aiIdx = runtime.chat.length;
      runtime.chat.push({
        name: cardMeta.name,
        is_user: false,
        mes: '…',
        _isPlaceholder: true,
        swipes: [''],
        swipe_id: 0,
        variables: [{}],
        extra: {},
      });
    }

    const genStartedAt = Date.now();
    const hadPrevBbsOmit = Boolean(runtime.chat[aiIdx]?.extra?.bbs_omit);
    if (runtime.chat[aiIdx]) {
      const nextExtra = { ...(runtime.chat[aiIdx].extra || {}), gen_started: genStartedAt };
      if (runtime.chat[aiIdx]._isPlaceholder) {
        nextExtra.bbs_omit = true;
      }
      runtime.chat[aiIdx].extra = nextExtra;
      delete runtime.chat[aiIdx].extra.gen_duration_ms;
    }
    const clearStreamingFloorFlags = (targetMsg) => {
      if (!targetMsg) return;
      delete targetMsg._isPlaceholder;
      delete targetMsg._isInplaceSwipe;
      delete targetMsg._hasStreamedTokens;
      if (!hadPrevBbsOmit && targetMsg.extra && typeof targetMsg.extra === 'object') {
        delete targetMsg.extra.bbs_omit;
      }
    };
    activeStreamingIdx = aiIdx;
    activeStreamingMode = mode;
    activeStreamingPrevText = prevText;
    streamRenderState = createStreamingRenderState();

    let streamingNode = null;
    let liveTimer = null;
    const stopLiveTimer = () => {
      activeLiveUpdateFn = null;
      if (liveTimer !== null) {
        try { clearInterval(liveTimer); } catch (_) {}
        liveTimer = null;
      }
    };

    try {
      const mountTask = typeof chatRenderer.mountGenerationFloors === 'function'
        ? chatRenderer.mountGenerationFloors({ userIdx: emitUserIdx, aiIdx })
        : chatRenderer.renderAllMessages({ emitUserIdx, scrollBottom: true, emitHistoricalAi: false });
      await Promise.race([mountTask, stopRacePromise]);

      streamingNode = chatEl.querySelector(`.mes[mesid="${aiIdx}"]`);
      if (streamingNode?.dataset) streamingNode.dataset.dlStreaming = '1';

      // 前台读秒跳动（省电模式降频至 4s，切后台期间完全跳过 DOM 查询），回复完成后停止并定格最终耗时
      const liveTimePrefix = formatGenTime(genStartedAt);
      const updateLiveElapsed = () => {
        if (platform.isAppInBackground()) return;
        const span = chatEl.querySelector(`.mes[mesid="${aiIdx}"] .dl-mes-call-meta`);
        if (!span) return;
        const elapsedSec = Math.max(0, Math.floor((Date.now() - genStartedAt) / 1000));
        span.textContent = liveTimePrefix ? `${liveTimePrefix} · ${elapsedSec}s` : `${elapsedSec}s`;
      };
      activeLiveUpdateFn = updateLiveElapsed;
      updateLiveElapsed();
      const liveIntervalMs = isPowerSaveModeEnabled() ? 4000 : 2000;
      liveTimer = setInterval(updateLiveElapsed, liveIntervalMs);

      const reply = await Promise.race([
        runtime.generate({ should_stream: true, mode, _controllerManagedStop: true }),
        stopRacePromise,
      ]);
      offMainStop?.();
      offMainStop = null;
      if (reply === null) {
        stopLiveTimer();
        activeStreamingIdx = -1;
        activeStreamingMode = 'normal';
        activeStreamingPrevText = '';
        if (streamingNode?.dataset) delete streamingNode.dataset.dlStreaming;
        setGenerating(false);
        await bus.emit(TAVERN_EVENTS.GENERATION_STOPPED);
        if (mode === 'normal') {
          runtime.chat.splice(aiIdx, 1);
        } else if (runtime.chat[aiIdx]) {
          clearStreamingFloorFlags(runtime.chat[aiIdx]);
          if (prevText) runtime.chat[aiIdx].mes = prevText;
          if (isRegenLike) {
            runtime.chat[aiIdx].swipe_id = prevSwipeId;
            if (runtime.chat[aiIdx].extra) runtime.chat[aiIdx].extra.reasoning = prevReasoning;
          }
        }
        if (typeof chatRenderer.rollbackAbortedGenerationFloor === 'function') {
          await chatRenderer.rollbackAbortedGenerationFloor({ mode, aiIdx });
        } else {
          await chatRenderer.renderAllMessages({ emitHistoricalAi: false });
        }
        return;
      }
      const finalMes = mode === 'continue' ? prevText + reply : reply;
      const extracted = extractReasoningFromText(finalMes, runtime.lastGenerationReasoning || '');
      const msg = runtime.chat[aiIdx];
      clearStreamingFloorFlags(msg);
      stopLiveTimer();
      const genDurationMs = Math.max(0, Date.now() - genStartedAt);
      if (!msg.extra || typeof msg.extra !== 'object') msg.extra = {};
      msg.extra.reasoning = extracted.reasoning || '';
      msg.extra.gen_started = genStartedAt;
      msg.extra.gen_duration_ms = genDurationMs;
      const swipeExtra = {
        reasoning: extracted.reasoning || '',
        gen_started: genStartedAt,
        gen_duration_ms: genDurationMs,
      };
      if (isRegenLike) {
        if (!Array.isArray(msg.swipes)) msg.swipes = [];
        msg.swipes.push(finalMes);
        msg.swipe_id = msg.swipes.length - 1;
        if (!Array.isArray(msg.variables)) msg.variables = [];
        msg.variables[msg.swipe_id] = {};
        if (!Array.isArray(msg.swipe_info)) msg.swipe_info = [];
        msg.swipe_info[msg.swipe_id] = { extra: swipeExtra };
      } else {
        msg.swipes = [finalMes];
        msg.swipe_id = 0;
        msg.swipe_info = [{ extra: swipeExtra }];
      }
      msg.mes = finalMes;
      // 在触发 MESSAGE_RECEIVED 之前先由独立 MVU 管线完成 <UpdateVariable>/<JSONPatch> 确定性自动修复
      const mvuPrep = runtime.mvuPipeline.prepareAssistantMessage(aiIdx);
      runtime.saveChat();
      activeStreamingIdx = -1;
      activeStreamingMode = 'normal';
      activeStreamingPrevText = '';
      if (streamingNode?.dataset) delete streamingNode.dataset.dlStreaming;
      // 正文已完整生成并落盘，立即通知原生切换「写好啦 ✨」表情差分，避免被后台 WebView 的 rAF/渲染回调挂起阻塞
      setGenerating(false, 'done');
      const prevExtraSeq = runtime._mvuExtraAttemptSeq || 0;
      const mesBeforeMvu = String(runtime.chat[aiIdx]?.mes || '');
      await chatRenderer.renderSingleMessage(aiIdx, { scrollToTop: true });
      if (isRegenLike) await bus.emit(TAVERN_EVENTS.MESSAGE_SWIPED, aiIdx);
      await bus.emit(TAVERN_EVENTS.MESSAGE_RECEIVED, aiIdx);
      // 若 mvu-bundle 开启了「额外模型解析非阻塞」并在 MESSAGE_RECEIVED 内挂起等待 CHARACTER_MESSAGE_RENDERED，补发一次以立即放行落盘
      if (runtime.globalVariables?.extra_analysis) {
        await bus.emit(TAVERN_EVENTS.CHARACTER_MESSAGE_RENDERED, aiIdx);
      }
      await bus.emit(TAVERN_EVENTS.GENERATION_ENDED, aiIdx);

      // 统一经由 MvuPipeline（单楼层互斥锁）检查与补全：
      // - 「随AI输出」模式：仅在尚未写入 stat_data 时本地解析，绝不降级二次请求模型
      // - 「额外模型解析」模式：若 mvu-bundle (00_mvu) 已发起本次额外模型请求，则同步聊天变量并重绘本楼层；
      //   若因 3s 节流或旧版未挂载等原因未发起额外模型请求，则由 MvuPipeline 兜底执行一次（杜绝 cn() 复制旧楼层 stat_data 导致静默跳过）
      try {
        const mvuSettings = runtime.getMvuSettings();
        const mvuMode = mvuSettings.更新方式;
        const curVars = runtime.getVariables({ type: 'message', message_id: aiIdx });
        const hasStat = Boolean(curVars && curVars.stat_data);
        const mesAfterMvu = String(runtime.chat[aiIdx]?.mes || '');
        const bundleAttemptedExtra = (runtime._mvuExtraAttemptSeq || 0) > prevExtraSeq;
        const hasUpdateCmdNow = /<UpdateVariable\b|<JSON_?Patch\b|_\.(?:set|insert|assign|add|remove|unset|delete)\s*\(/i.test(mesAfterMvu);

        if (mvuMode === '额外模型解析') {
          if (bundleAttemptedExtra) {
            runtime.syncLatestFloorMvuToChat?.();
            if (mesAfterMvu !== mesBeforeMvu) {
              await chatRenderer.renderSingleMessage(aiIdx);
            }
            if (hasUpdateCmdNow) {
              window.toastr.success('额外模型已更新 MVU 状态栏');
            }
          } else if (!hasUpdateCmdNow && mvuSettings.额外模型解析配置?.启用自动请求 !== false) {
            window.toastr.info('正在调用额外模型解析 MVU 变量…');
            const res = await runtime.mvuPipeline.processMessage(aiIdx, { force: true, forceExtra: true });
            if (res?.ok && !res.alreadyHandled) {
              window.toastr.success('额外模型已更新 MVU 状态栏');
            }
          }
        } else if (!hasStat) {
          const res = await runtime.mvuPipeline.processMessage(aiIdx);
          if (res?.ok && !res.alreadyHandled) {
            const repairTip = mvuPrep.repairedCount > 0 ? `（已自动修复 ${mvuPrep.repairedCount} 处格式）` : '';
            window.toastr.success(`MVU 状态栏已更新${repairTip}`);
          }
        } else if (mvuPrep.repairedCount > 0) {
          window.toastr.info(`MVU 状态栏已自动修复 ${mvuPrep.repairedCount} 处补丁格式并更新`);
        }
      } catch (mvuErr) {
        console.error('[MVU] 变量解析失败:', mvuErr);
        window.toastr.error(mvuErr.message || String(mvuErr), 'MVU 变量解析失败');
      }
    } catch (err) {
      offMainStop?.();
      offMainStop = null;
      stopLiveTimer();
      activeStreamingIdx = -1;
      activeStreamingMode = 'normal';
      activeStreamingPrevText = '';
      if (streamingNode?.dataset) delete streamingNode.dataset.dlStreaming;
      setGenerating(false);
      if (err?.name !== 'AbortError') {
        await bus.emit(TAVERN_EVENTS.GENERATION_STOPPED);
      }
      if (mode === 'normal') {
        if (runtime.chat[aiIdx]?._isPlaceholder) {
          runtime.chat.splice(aiIdx, 1);
        }
      } else if (runtime.chat[aiIdx]) {
        clearStreamingFloorFlags(runtime.chat[aiIdx]);
        if (prevText) runtime.chat[aiIdx].mes = prevText;
        if (isRegenLike) {
          runtime.chat[aiIdx].swipe_id = prevSwipeId;
          if (runtime.chat[aiIdx].extra) runtime.chat[aiIdx].extra.reasoning = prevReasoning;
        }
      }
      if (typeof chatRenderer.rollbackAbortedGenerationFloor === 'function') {
        await chatRenderer.rollbackAbortedGenerationFloor({ mode, aiIdx });
      } else {
        await chatRenderer.renderAllMessages({ emitHistoricalAi: false });
      }
      if (err?.name === 'AbortError') {
        window.toastr.info('已停止生成');
      } else {
        window.toastr.error(err.message || String(err), '生成失败');
      }
    }
  };

  const sendMainMessage = async (customText) => {
    if (document.body.dataset.generating === 'true') {
      runtime.stopMainGeneration();
      return;
    }
    const text = (customText ?? textareaEl.value).trim();
    if (!text) return;
    textareaEl.value = '';
    try { localStorage.removeItem(INPUT_DRAFT_KEY); } catch (_) {}
    syncTextareaHeight();

    runtime.chat.push({
      name: runtime.getUserName?.() || '你',
      is_user: true,
      mes: text,
      swipes: [text],
      swipe_id: 0,
      variables: [{}],
      extra: {},
    });
    runtime.saveChat();
    const sentUserIdx = runtime.chat.length - 1;
    await bus.emit(TAVERN_EVENTS.MESSAGE_SENT, sentUserIdx);
    await runAiGeneration({ mode: 'normal', emitUserIdx: sentUserIdx });
  };

  window.__dlTriggerMainSend = (txt) => sendMainMessage(txt);
  window.__dlRunAiGeneration = (opts) => runAiGeneration(opts);
  window.__dlTriggerContinue = () => runAiGeneration({ mode: 'continue' });
  window.__dlSwipeMessage = (mesIdx, deltaOrTarget, isAbsolute = false) => chatRenderer.swipeMessageTo(mesIdx, deltaOrTarget, isAbsolute);

  document.getElementById('send_form').addEventListener('submit', (e) => {
    e.preventDefault();
    sendMainMessage();
  });
  document.getElementById('mes_stop')?.addEventListener('click', () => runtime.stopMainGeneration());
  document.getElementById('option_regenerate')?.addEventListener('click', () => runAiGeneration({ mode: 'regenerate' }));

  return {
    runAiGeneration,
    sendMainMessage,
    setGenerating,
  };
}
