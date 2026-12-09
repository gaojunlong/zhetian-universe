/**
 * 独立 LLM 网络请求层（解耦自 tavern-shim.js）
 * 负责：OpenAI 兼容接口调用、模型列表拉取、思考强度多渠道适配、
 * SSE 中途错误帧与安全拦截识别、Last-Event-ID 弱网自动续传及 AbortController 生命周期管理。
 */

import { bus, TAVERN_EVENTS } from '../shim/event-bus.js?v=1.0.1';

export const STREAM_IDLE_TIMEOUT_MS = 600000; // 10 分钟（兼容长思考与无心跳假流式反代）

export class LlmClient {
  constructor(runtime) {
    this.runtime = runtime;
    this.activeAbortControllers = new Map();
    this.mainAbortController = null;
    this._mainAbortRequested = false;
    this._mainGenId = null;
    this.lastGenerationReasoning = '';
  }

  get apiConfig() { return this.runtime.apiConfig; }
  get presetEngine() { return this.runtime.presetEngine; }

  async fetchModelList(baseUrl, apiKey) {
    const base = String(baseUrl || this.apiConfig.baseUrl || '').trim().replace(/\/+$/, '');
    const key = String(apiKey ?? this.apiConfig.apiKey ?? '').trim();
    if (!base) throw new Error('请先填写接口地址 (Base URL)');
    const root = base.replace(/\/chat\/completions$/i, '');
    const url = /\/models$/i.test(root) ? root : `${root}/models`;
    const headers = key ? { Authorization: `Bearer ${key}` } : {};
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), 15000);
    let res;
    try {
      res = await fetch(url, { method: 'GET', headers, signal: ctrl.signal });
    } catch (err) {
      if (err?.name === 'AbortError') throw new Error('拉取模型超时 (15s)，请检查接口地址或网络');
      throw err;
    } finally {
      clearTimeout(timer);
    }
    if (!res.ok) throw new Error(`拉取模型失败 (${res.status})`);
    const json = await res.json();
    const list = Array.isArray(json?.data) ? json.data : (Array.isArray(json?.models) ? json.models : []);
    return list.map((m) => (typeof m === 'string' ? m : (m.id || m.name || ''))).filter(Boolean).sort();
  }


  stopGenerationById(id) {
    const ctrl = this.activeAbortControllers.get(id);
    if (ctrl) {
      ctrl.abort();
      this.activeAbortControllers.delete(id);
    }
  }

  resetMainAbort() {
    this._mainAbortRequested = false;
  }

  onMainStopRequested(fn) {
    if (typeof fn !== 'function') return () => {};
    if (!this._mainStopListeners) this._mainStopListeners = new Set();
    this._mainStopListeners.add(fn);
    return () => {
      this._mainStopListeners?.delete(fn);
    };
  }

  stopMainGeneration() {
    this._mainAbortRequested = true;
    let aborted = false;
    if (this.mainAbortController) {
      try { this.mainAbortController.abort(); } catch (_) {}
      this.mainAbortController = null;
      aborted = true;
    }
    if (this._mainGenId) {
      const ctrl = this.activeAbortControllers.get(this._mainGenId);
      if (ctrl) {
        try { ctrl.abort(); } catch (_) {}
        this.activeAbortControllers.delete(this._mainGenId);
        aborted = true;
      }
    }
    if (this._mainStopListeners?.size) {
      for (const fn of [...this._mainStopListeners]) {
        try { fn(); } catch (_) {}
      }
      aborted = true;
    }
    if (aborted) {
      bus.emit(TAVERN_EVENTS.GENERATION_STOPPED);
    }
  }

  async callOpenAI(messages, { stream = true, generationId, onToken, usePresetParams = true, customApi = null, isMain = false, genType = null, jsonSchema = null, responseFormat = null, tools = null, toolChoice = null } = {}) {
    const stSettings = (isMain && !customApi && typeof window !== 'undefined') ? window.__dlShim?._chatCompletionSettings : null;
    const stOverrideUrl = String(stSettings?.custom_url || '').trim();
    const stOverrideModel = String(stSettings?.custom_model || '').trim();
    const baseUrl = String(customApi?.apiurl || customApi?.baseUrl || stOverrideUrl || this.apiConfig.baseUrl || '').trim();
    let isCrossOriginOverride = false;
    if (!customApi && stOverrideUrl && this.apiConfig.baseUrl && stOverrideUrl !== this.apiConfig.baseUrl) {
      try {
        isCrossOriginOverride = new URL(stOverrideUrl).origin !== new URL(String(this.apiConfig.baseUrl).trim()).origin;
      } catch (_) {
        isCrossOriginOverride = true;
      }
    }
    const apiKey = String(customApi?.key ?? customApi?.apiKey ?? (isCrossOriginOverride ? '' : (this.apiConfig.apiKey ?? ''))).trim();
    const model = String(customApi?.model || stOverrideModel || this.apiConfig.model || '').trim();
    if (!baseUrl) {
      throw new Error('请先填写接口地址 (Base URL)');
    }
    if (!apiKey && !customApi && !isCrossOriginOverride && !/^https?:\/\/(localhost|127\.0\.0\.1|10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.)/i.test(baseUrl)) {
      throw new Error('请先点击右上角「API 设置」填写 API Key');
    }

    const ctrl = new AbortController();
    if (generationId) this.activeAbortControllers.set(generationId, ctrl);
    if (isMain) {
      if (this.mainAbortController && this.mainAbortController !== ctrl) {
        try { this.mainAbortController.abort(); } catch (_) {}
      }
      this.mainAbortController = ctrl;
      this._mainGenId = generationId || null;
      if (this._mainAbortRequested) {
        ctrl.abort();
      }
    }

    const usePreset = !customApi && usePresetParams && this.apiConfig.usePresetSampling !== false && this.presetEngine?.options?.usePresetSampling !== false;
    const ps = usePreset ? (this.presetEngine?.inUsePreset?.settings || null) : null;

    const pickNum = (val) => (val !== undefined && val !== null && val !== '' && val !== 'unset' && Number.isFinite(Number(val)) ? Number(val) : null);

    const finalTemp = pickNum(customApi?.temperature) ?? pickNum(ps?.temperature) ?? pickNum(this.apiConfig.temperature) ?? 0.8;
    const finalMaxTokens = pickNum(customApi?.max_tokens) ?? pickNum(ps?.max_completion_tokens) ?? pickNum(this.apiConfig.maxTokens) ?? 4096;
    const finalTopP = pickNum(customApi?.top_p) ?? pickNum(ps?.top_p) ?? pickNum(this.apiConfig.topP);
    const finalFreq = pickNum(customApi?.frequency_penalty) ?? pickNum(ps?.frequency_penalty) ?? pickNum(this.apiConfig.frequencyPenalty);
    const finalPres = pickNum(customApi?.presence_penalty) ?? pickNum(ps?.presence_penalty) ?? pickNum(this.apiConfig.presencePenalty);
    const finalStream = customApi ? Boolean(stream) : (this.apiConfig.stream === false ? false : (ps && ps.should_stream === false ? false : stream));

    const reqBody = {
      model,
      messages,
      temperature: finalTemp,
      max_tokens: finalMaxTokens,
      stream: finalStream,
    };
    if (isMain && genType) {
      reqBody.type = String(genType).trim().toLowerCase();
    }
    if (finalTopP !== null && finalTopP > 0 && finalTopP < 1) reqBody.top_p = finalTopP;
    if (finalFreq !== null && finalFreq !== 0) reqBody.frequency_penalty = finalFreq;
    if (finalPres !== null && finalPres !== 0) reqBody.presence_penalty = finalPres;

    // 兼容 JS-Slash-Runner 4.12 / MVU 额外模型解析的结构化输出、函数工具调用与 custom_include_body
    if (customApi?.custom_include_body) {
      let incObj = customApi.custom_include_body;
      if (typeof incObj === 'string' && incObj.trim()) {
        try {
          incObj = JSON.parse(incObj);
        } catch (_) {
          try { incObj = globalThis.YAML?.parse?.(incObj) ?? null; } catch (_2) { incObj = null; }
        }
      }
      if (incObj && typeof incObj === 'object' && !Array.isArray(incObj)) {
        for (const [k, v] of Object.entries(incObj)) {
          if (k !== 'messages' && k !== 'model' && k !== 'stream' && v !== undefined) {
            reqBody[k] = v;
          }
        }
      }
    }
    if (jsonSchema && typeof jsonSchema === 'object' && jsonSchema.value) {
      reqBody.response_format = {
        type: 'json_schema',
        json_schema: {
          name: String(jsonSchema.name || 'mvu_schema'),
          strict: jsonSchema.strict !== false,
          schema: jsonSchema.value,
        },
      };
    } else if (responseFormat && typeof responseFormat === 'object') {
      reqBody.response_format = responseFormat;
    }
    const hasTools = Array.isArray(tools) && tools.length > 0;
    if (hasTools) {
      reqBody.tools = tools;
      if (toolChoice !== null && toolChoice !== undefined) {
        reqBody.tool_choice = toolChoice;
      }
    }

    const cleanBase = baseUrl.replace(/\/+$/, '');
    const endpoint = /\/chat\/completions$/i.test(cleanBase) ? cleanBase : `${cleanBase}/chat/completions`;

    // 对齐 SillyTavern 1.19.1 推理强度：开启「跟随预设采样」时跟随预设（默认 low）；关闭或 customApi 未显式指定时不强塞，避免兼容中转站报 400
    const rawEffort = String(
      customApi
        ? (customApi.reasoning_effort ?? 'auto')
        : (usePreset ? (this.presetEngine?.inUsePreset?.settings?.reasoning_effort ?? 'low') : (this.apiConfig.reasoningEffort ?? 'auto'))
    ).trim().toLowerCase();

    if (rawEffort && rawEffort !== 'auto') {
      const mLower = String(model || '').toLowerCase();
      const eLower = endpoint.toLowerCase();
      const mapped = rawEffort === 'min' ? 'none' : (rawEffort === 'max' ? 'high' : rawEffort);

      if (eLower.includes('openrouter.ai')) {
        reqBody.reasoning = (rawEffort === 'low' || rawEffort === 'min')
          ? { effort: mapped, exclude: true }
          : { effort: mapped };
      } else if (/glm-|zhipu|kimi|moonshot|doubao|seed-/.test(mLower) || /bigmodel\.cn|moonshot\.cn|volces\.com/.test(eLower)) {
        reqBody.thinking = { type: rawEffort === 'min' ? 'disabled' : 'enabled' };
        if (rawEffort !== 'min') reqBody.reasoning_effort = mapped;
      } else if (/qwen|qwq/.test(mLower) || /dashscope|siliconflow/.test(eLower)) {
        reqBody.enable_thinking = rawEffort !== 'min';
        if (rawEffort !== 'min') reqBody.reasoning_effort = mapped;
      } else {
        reqBody.reasoning_effort = mapped;
      }
    }

    const useSameOriginStEndpoint = Boolean(
      isMain
      && !customApi
      && typeof window !== 'undefined'
      && window.location?.origin
      && /^https?:/i.test(window.location.origin)
    );
    const fetchUrl = useSameOriginStEndpoint ? '/api/backends/chat-completions/generate' : endpoint;
    const fetchPayload = useSameOriginStEndpoint
      ? {
          ...reqBody,
          chat_completion_source: String(stSettings?.chat_completion_source || 'custom'),
          custom_url: cleanBase,
          reverse_proxy: cleanBase,
          proxy_password: apiKey,
          stream_openai: finalStream,
          _dl_main_gen: true,
        }
      : reqBody;

    if (useSameOriginStEndpoint) {
      await bus.emit(TAVERN_EVENTS.CHAT_COMPLETION_SETTINGS_READY, fetchPayload);
    }

    try {
      const bodyStr = JSON.stringify(fetchPayload);
      if (isMain) this.lastGenerationReasoning = '';
      let fullText = '';
      let fullReasoning = '';
      const streamedToolCalls = new Map();
      let lastEventId = null;
      let resumeTokenId = null;
      let streamChatId = '';
      let sawDone = false;
      let lastFinishReason = '';
      const maxResumeAttempts = 2;

      for (let attempt = 0; attempt <= maxResumeAttempts; attempt++) {
        const resumeAnchorEventId = attempt > 0 ? lastEventId : null;
        const reqHeaders = {
          'Content-Type': 'application/json',
          ...(useSameOriginStEndpoint ? { 'X-Douluo-Main-Gen': '1' } : {}),
          ...(!useSameOriginStEndpoint && apiKey ? { Authorization: `Bearer ${apiKey}` } : {}),
        };
        if (attempt > 0 && lastEventId !== null) {
          reqHeaders['Last-Event-ID'] = String(lastEventId);
          if (resumeTokenId) reqHeaders['X-Resume-Id'] = String(resumeTokenId);
        }

        // 单次尝试独立控制器：主取消信号会级联中止它，10min 空闲超时也只中止本次卡死连接而不影响自动续传
        const attemptCtrl = new AbortController();
        const onMainAbort = () => { try { attemptCtrl.abort(); } catch (_) {} };
        if (ctrl.signal.aborted) attemptCtrl.abort();
        else ctrl.signal.addEventListener('abort', onMainAbort, { once: true });

        let res;
        try {
          res = await fetch(fetchUrl, {
            method: 'POST',
            headers: reqHeaders,
            body: bodyStr,
            signal: attemptCtrl.signal,
          });
        } catch (fetchErr) {
          ctrl.signal.removeEventListener('abort', onMainAbort);
          throw fetchErr;
        }

        if (!res.ok) {
          const errText = await res.text().catch(() => '');
          console.error('[Shim] OpenAI API error:', res.status, endpoint, errText);
          const apiErr = new Error(`API 请求失败 (${res.status}): ${errText.slice(0, 300)}`);
          apiErr._isUpstreamError = true;
          throw apiErr;
        }

        const respContentType = String(res.headers?.get?.('content-type') || '').toLowerCase();
        const isPlainJsonResponse = respContentType.includes('application/json') && !respContentType.includes('event-stream');
        if (!finalStream || !res.body || isPlainJsonResponse) {
          const json = await new Promise((resolve, reject) => {
            if (ctrl.signal.aborted) {
              const ab = new Error('生成已停止');
              ab.name = 'AbortError';
              reject(ab);
              return;
            }
            const onJsonAbort = () => {
              try { attemptCtrl.abort(); } catch (_) {}
              const ab = new Error('生成已停止');
              ab.name = 'AbortError';
              reject(ab);
            };
            ctrl.signal.addEventListener('abort', onJsonAbort, { once: true });
            res.json().then(
              (v) => { ctrl.signal.removeEventListener('abort', onJsonAbort); resolve(v); },
              (e) => { ctrl.signal.removeEventListener('abort', onJsonAbort); reject(e); }
            );
          });
          ctrl.signal.removeEventListener('abort', onMainAbort);
          if (json?.error) {
            const msg = typeof json.error === 'string' ? json.error : (json.error.message || JSON.stringify(json.error));
            const apiErr = new Error(`上游返回错误: ${String(msg).slice(0, 300)}`);
            apiErr._isUpstreamError = true;
            throw apiErr;
          }
          const choice0 = json.choices?.[0] || {};
          const msgObj = choice0.message || choice0.delta || {};
          const fr = String(choice0.finish_reason || '').toLowerCase();
          const rText = String(msgObj.reasoning_content || msgObj.reasoning || '');
          if (isMain) this.lastGenerationReasoning = rText;
          const content = msgObj.content || '';
          const toolCalls = Array.isArray(msgObj.tool_calls) && msgObj.tool_calls.length > 0 ? msgObj.tool_calls : null;
          if (!content && !toolCalls && /content_filter|safety|prohibited|recitation/.test(fr)) {
            const apiErr = new Error(`上游触发安全拦截 (${choice0.finish_reason})`);
            apiErr._isUpstreamError = true;
            throw apiErr;
          }
          if (finalStream && onToken && (content || rText)) {
            onToken(content, content, rText);
          }
          if (hasTools && toolCalls) {
            return { content, tool_calls: toolCalls };
          }
          return content;
        }

        const respResumeHdr = res.headers?.get?.('x-resume-id') || '';
        if (respResumeHdr) resumeTokenId = respResumeHdr.trim();
        const explicitResumeAck = Boolean(
          res.status === 206
          || res.headers?.get?.('x-stream-resumed')
          || res.headers?.get?.('x-resume-offset')
          || (attempt > 0 && respResumeHdr)
        );
        let attemptCheckedReplay = attempt === 0 || explicitResumeAck;

        const reader = res.body.getReader();
        const decoder = new TextDecoder('utf-8');
        let buffer = '';
        let sawSseDataFrame = false;
        let rawNonSseFallback = '';

        const resetForFreshReplay = (reason) => {
          if (fullText || fullReasoning) {
            console.warn(`[Shim] 上游未命中断点续传 (${reason})，已自动重置缓冲区以避免剧情重复拼接`);
            fullText = '';
            fullReasoning = '';
            streamedToolCalls.clear();
          }
          attemptCheckedReplay = true;
        };

        const processLine = (line) => {
          const trimmed = line.trim();
          if (!trimmed || trimmed.startsWith(':')) return;
          if (trimmed.startsWith('id:')) {
            const evId = trimmed.slice(3).trim();
            if (evId) {
              if (
                !attemptCheckedReplay
                && resumeAnchorEventId !== null
                && /^\d+$/.test(evId)
                && /^\d+$/.test(String(resumeAnchorEventId))
                && Number(evId) <= Number(resumeAnchorEventId)
              ) {
                resetForFreshReplay(`event id reset ${evId}<=${resumeAnchorEventId}`);
              }
              lastEventId = evId;
            }
            return;
          }
          if (!trimmed.startsWith('data:')) return;
          sawSseDataFrame = true;
          rawNonSseFallback = '';
          const payload = trimmed.slice(5).trim();
          if (!payload) return;
          if (payload === '[DONE]') {
            sawDone = true;
            return;
          }
          let parsed;
          try {
            parsed = JSON.parse(payload);
          } catch (_) {
            return;
          }
          if (parsed?.error && !parsed?.choices?.length) {
            const errMsg = typeof parsed.error === 'string'
              ? parsed.error
              : (parsed.error.message || JSON.stringify(parsed.error));
            const streamErr = new Error(`上游流式报错: ${String(errMsg).slice(0, 300)}`);
            streamErr._isUpstreamError = true;
            throw streamErr;
          }
          if (parsed?.id === 'chatcmpl-keepalive') return;
          const choice0 = parsed.choices?.[0] || {};
          if (choice0.finish_reason) lastFinishReason = String(choice0.finish_reason);
          const deltaObj = choice0.delta || {};
          if (!attemptCheckedReplay) {
            const incomingId = typeof parsed?.id === 'string' ? parsed.id.trim() : '';
            if (streamChatId && incomingId && incomingId !== streamChatId) {
              resetForFreshReplay(`new completion id ${incomingId}`);
            } else if (deltaObj.role === 'assistant' && !incomingId && (fullText || fullReasoning)) {
              resetForFreshReplay('fresh assistant role header');
            } else if (incomingId || deltaObj.content || deltaObj.reasoning_content || deltaObj.reasoning) {
              attemptCheckedReplay = true;
            }
          }
          if (typeof parsed?.id === 'string' && parsed.id.trim() && !streamChatId) {
            streamChatId = parsed.id.trim();
          }
          if (hasTools && Array.isArray(deltaObj.tool_calls)) {
            for (const tc of deltaObj.tool_calls) {
              const tIdx = Number(tc?.index ?? 0);
              const prev = streamedToolCalls.get(tIdx) || { id: '', type: 'function', function: { name: '', arguments: '' } };
              if (tc.id) prev.id = tc.id;
              if (tc.type) prev.type = tc.type;
              if (tc.function?.name) prev.function.name += tc.function.name;
              if (tc.function?.arguments) prev.function.arguments += tc.function.arguments;
              streamedToolCalls.set(tIdx, prev);
            }
          }
          const rDelta = deltaObj.reasoning_content || deltaObj.reasoning || '';
          const delta = deltaObj.content || '';
          if (rDelta) fullReasoning += rDelta;
          if (delta) fullText += delta;
          if (rDelta || delta) {
            if (isMain) this.lastGenerationReasoning = fullReasoning;
            if (onToken) onToken(fullText, delta, fullReasoning);
          }
        };

        let lastRealStreamActivityAt = Date.now();
        const readWithIdleTimeout = () => new Promise((resolve, reject) => {
          if (ctrl.signal.aborted) {
            const ab = new Error('生成已停止');
            ab.name = 'AbortError';
            reject(ab);
            return;
          }
          const remainingIdleMs = STREAM_IDLE_TIMEOUT_MS - (Date.now() - lastRealStreamActivityAt);
          if (remainingIdleMs <= 0) {
            try { attemptCtrl.abort(); } catch (_) {}
            Promise.resolve(reader.cancel()).catch(() => {});
            reject(new Error('流式响应空闲超时 (10min)'));
            return;
          }
          let settled = false;
          const cleanup = () => {
            clearTimeout(t);
            ctrl.signal.removeEventListener('abort', onAbortNow);
          };
          const onAbortNow = () => {
            if (settled) return;
            settled = true;
            cleanup();
            try { attemptCtrl.abort(); } catch (_) {}
            Promise.resolve(reader.cancel()).catch(() => {});
            const ab = new Error('生成已停止');
            ab.name = 'AbortError';
            reject(ab);
          };
          const t = setTimeout(() => {
            if (settled) return;
            settled = true;
            cleanup();
            try { attemptCtrl.abort(); } catch (_) {}
            Promise.resolve(reader.cancel()).catch(() => {});
            reject(new Error('流式响应空闲超时 (10min)'));
          }, remainingIdleMs);
          ctrl.signal.addEventListener('abort', onAbortNow, { once: true });
          reader.read().then(
            (r) => {
              if (settled) return;
              settled = true;
              cleanup();
              resolve(r);
            },
            (e) => {
              if (settled) return;
              settled = true;
              cleanup();
              reject(e);
            }
          );
        });

        try {
          while (true) {
            const { value, done } = await readWithIdleTimeout();
            if (ctrl.signal.aborted) {
              const ab = new Error('生成已停止');
              ab.name = 'AbortError';
              throw ab;
            }
            if (done) break;
            const chunkText = decoder.decode(value, { stream: true });
            const strippedLocalBeat = chunkText.replace(/^:\s*erii-keepalive[^\n]*$/gim, '').trim();
            if (strippedLocalBeat) {
              lastRealStreamActivityAt = Date.now();
            }
            if (!sawSseDataFrame && rawNonSseFallback.length < 2 * 1024 * 1024) {
              rawNonSseFallback += chunkText;
            }
            buffer += chunkText;
            const lines = buffer.split('\n');
            buffer = lines.pop() || '';
            for (const line of lines) processLine(line);
          }
          const tailText = decoder.decode();
          if (!sawSseDataFrame && tailText && rawNonSseFallback.length < 2 * 1024 * 1024) {
            rawNonSseFallback += tailText;
          }
          buffer += tailText;
          if (buffer.trim()) {
            for (const line of buffer.split('\n')) processLine(line);
          }
          // 兜底非标假流式反代：虽声明了 text/event-stream，却直接返回无 data: 前缀的整包 JSON
          if (!sawSseDataFrame && !fullText && !fullReasoning) {
            const trimmedRaw = rawNonSseFallback.trim().replace(/^(?::[^\n]*\n|\s)+/, '');
            if (trimmedRaw.startsWith('{')) {
              let fallbackJson = null;
              try { fallbackJson = JSON.parse(trimmedRaw); } catch (_) { fallbackJson = null; }
              if (fallbackJson?.error && !fallbackJson?.choices?.length) {
                const msg = typeof fallbackJson.error === 'string'
                  ? fallbackJson.error
                  : (fallbackJson.error.message || JSON.stringify(fallbackJson.error));
                const apiErr = new Error(`上游返回错误: ${String(msg).slice(0, 300)}`);
                apiErr._isUpstreamError = true;
                throw apiErr;
              }
              if (Array.isArray(fallbackJson?.choices)) {
                const c0 = fallbackJson.choices[0] || {};
                if (c0.finish_reason) lastFinishReason = String(c0.finish_reason);
                const m0 = c0.message || c0.delta || {};
                const r0 = String(m0.reasoning_content || m0.reasoning || '');
                const t0 = String(m0.content || '');
                if (r0) fullReasoning += r0;
                if (t0) fullText += t0;
                if (r0 || t0) {
                  if (isMain) this.lastGenerationReasoning = fullReasoning;
                  if (onToken) onToken(fullText, fullText, fullReasoning);
                }
              }
            }
          }
          ctrl.signal.removeEventListener('abort', onMainAbort);
          if (ctrl.signal.aborted) {
            const ab = new Error('生成已停止');
            ab.name = 'AbortError';
            throw ab;
          }
          break;
        } catch (streamErr) {
          ctrl.signal.removeEventListener('abort', onMainAbort);
          try { attemptCtrl.abort(); } catch (_) {}
          Promise.resolve(reader.cancel()).catch(() => {});
          if (ctrl.signal.aborted || streamErr?.name === 'AbortError' || streamErr?._isUpstreamError) {
            throw streamErr;
          }
          if (!sawDone && lastEventId !== null && attempt < maxResumeAttempts) {
            console.warn(`[Shim] 流式连接中断，正在通过 Last-Event-ID=${lastEventId} 自动续传 (第 ${attempt + 1} 次)…`, streamErr);
            await new Promise((r) => setTimeout(r, 800 * (attempt + 1)));
            if (ctrl.signal.aborted) {
              const ab = new Error('生成已停止');
              ab.name = 'AbortError';
              throw ab;
            }
            continue;
          }
          throw streamErr;
        }
      }

      if (isMain) this.lastGenerationReasoning = fullReasoning;
      if (hasTools && streamedToolCalls.size > 0) {
        const tcArr = [...streamedToolCalls.entries()].sort((a, b) => a[0] - b[0]).map(([, v]) => v);
        return { content: fullText, tool_calls: tcArr };
      }
      if (!fullText && /content_filter|safety|prohibited|recitation/i.test(lastFinishReason)) {
        throw new Error(`上游触发安全拦截 (${lastFinishReason})`);
      }
      return fullText;
    } finally {
      if (generationId && this.activeAbortControllers.get(generationId) === ctrl) {
        this.activeAbortControllers.delete(generationId);
      }
      if (this.mainAbortController === ctrl) {
        this.mainAbortController = null;
        this._mainGenId = null;
      }
    }
  }


}
