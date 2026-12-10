/**
 * 独立 MVU 状态更新管线（解耦自 app.js 与 tavern-shim.js）
 * 职责：
 * 1. 确定性自动修复 <UpdateVariable> / <JSONPatch> 格式与常见 RFC 6902 语义错误（不额外发起模型请求）
 * 2. 统一管理单楼层解析互斥锁，消除 app.js 定时器与 00_mvu.js MESSAGE_RECEIVED 之间的双写竞态
 * 3. 兼容「随AI输出」与「额外模型解析」双模式，以及手动重新解析（自动写回楼层正文并刷新单层渲染）
 */

import { bus, TAVERN_EVENTS } from '../shim/event-bus.js?v=1.0.3';

/** 去掉 JSON 字符串外部的 // 与 /* * / 注释（保留字符串字面量内的斜杠） */
function stripJsonComments(str) {
  let out = '';
  let inStr = false;
  let quote = '';
  let escaped = false;
  for (let i = 0; i < str.length; i++) {
    const ch = str[i];
    const next = str[i + 1];
    if (inStr) {
      out += ch;
      if (escaped) {
        escaped = false;
      } else if (ch === '\\') {
        escaped = true;
      } else if (ch === quote) {
        inStr = false;
      }
      continue;
    }
    if (ch === '"' || ch === "'") {
      inStr = true;
      quote = ch;
      out += ch;
      continue;
    }
    if (ch === '/' && next === '/') {
      while (i < str.length && str[i] !== '\n') i++;
      out += '\n';
      continue;
    }
    if (ch === '/' && next === '*') {
      i += 2;
      while (i < str.length && !(str[i] === '*' && str[i + 1] === '/')) i++;
      i++;
      continue;
    }
    out += ch;
  }
  return out;
}

/** 去除对象/数组末尾多余逗号，兼容中文全角引号与控制换行 */
function sanitizeJsonText(raw) {
  let s = String(raw || '').trim();
  // 去掉外层 Markdown 代码围栏
  s = s.replace(/^```(?:json|json5|jsonpatch)?\s*/i, '').replace(/\s*```$/i, '').trim();
  s = stripJsonComments(s);
  // 去除 ] 或 } 之前的多余逗号
  s = s.replace(/,(\s*[}\]])/g, '$1');
  return s;
}

/**
 * 容错解析 JSONPatch 数组；若整段被截断，尽可能抢救出前面所有完整的 patch 对象
 */
function parseJsonPatchTolerant(raw) {
  const cleaned = sanitizeJsonText(raw);
  if (!cleaned) return { patches: [], repaired: false };

  const tryParse = (txt) => {
    try {
      const v = JSON.parse(txt);
      if (Array.isArray(v)) return v;
      if (v && typeof v === 'object' && (v.op || v.path)) return [v];
    } catch (_) {}
    return null;
  };

  let arr = tryParse(cleaned);
  if (arr) {
    return { patches: arr, repaired: cleaned !== String(raw || '').trim() };
  }

  // 尝试截取第一个 '[' 到最后一个 ']'
  const firstBracket = cleaned.indexOf('[');
  const lastBracket = cleaned.lastIndexOf(']');
  if (firstBracket >= 0 && lastBracket > firstBracket) {
    arr = tryParse(cleaned.slice(firstBracket, lastBracket + 1));
    if (arr) return { patches: arr, repaired: true };
  }

  // 截断抢救：逐个提取完整的顶层 {...} 对象
  const salvaged = [];
  let depth = 0;
  let inStr = false;
  let escaped = false;
  let startIdx = -1;
  for (let i = 0; i < cleaned.length; i++) {
    const ch = cleaned[i];
    if (inStr) {
      if (escaped) escaped = false;
      else if (ch === '\\') escaped = true;
      else if (ch === '"') inStr = false;
      continue;
    }
    if (ch === '"') {
      inStr = true;
      continue;
    }
    if (ch === '{') {
      if (depth === 0) startIdx = i;
      depth++;
    } else if (ch === '}') {
      if (depth > 0) depth--;
      if (depth === 0 && startIdx >= 0) {
        const chunk = cleaned.slice(startIdx, i + 1).replace(/,(\s*[}\]])/g, '$1');
        try {
          const obj = JSON.parse(chunk);
          if (obj && typeof obj === 'object' && obj.op && (obj.path || obj.to)) {
            salvaged.push(obj);
          }
        } catch (_) {}
        startIdx = -1;
      }
    }
  }
  return { patches: salvaged, repaired: salvaged.length > 0 };
}

function decodePointerSegment(seg) {
  return String(seg).replace(/~1/g, '/').replace(/~0/g, '~');
}

function splitPointer(pathStr) {
  const s = String(pathStr || '').trim();
  if (!s || s === '/') return [];
  if (s.startsWith('/')) {
    return s.slice(1).split('/').map(decodePointerSegment);
  }
  return s.split('.').filter(Boolean);
}

function normalizePointer(pathStr) {
  const s = String(pathStr || '').trim();
  if (!s) return '';
  if (s.startsWith('/')) return s;
  return '/' + s.split('.').filter(Boolean).map((seg) => seg.replace(/~/g, '~0').replace(/\//g, '~1')).join('/');
}

function lookupPath(root, pointer) {
  const segs = splitPointer(pointer);
  let cur = root;
  for (const seg of segs) {
    if (cur === null || cur === undefined || typeof cur !== 'object') {
      return { exists: false, value: undefined };
    }
    if (Array.isArray(cur)) {
      const idx = Number(seg);
      if (!Number.isInteger(idx) || idx < 0 || idx >= cur.length) {
        return { exists: false, value: undefined };
      }
      cur = cur[idx];
    } else {
      if (!Object.prototype.hasOwnProperty.call(cur, seg)) {
        return { exists: false, value: undefined };
      }
      cur = cur[seg];
    }
  }
  return { exists: true, value: cur };
}

const FORBIDDEN_PATCH_SEGMENTS = new Set(['__proto__', 'constructor', 'prototype']);

function hasForbiddenSegment(segs) {
  return Array.isArray(segs) && segs.some((s) => FORBIDDEN_PATCH_SEGMENTS.has(s));
}

function applySimulatedPatch(root, patch) {
  try {
    const segs = splitPointer(patch.path);
    if (!segs.length || hasForbiddenSegment(segs)) return;
    if (patch.from && hasForbiddenSegment(splitPointer(patch.from))) return;
    let cur = root;
    for (let i = 0; i < segs.length - 1; i++) {
      const seg = segs[i];
      if (cur === null || cur === undefined || typeof cur !== 'object') return;
      if (!Object.prototype.hasOwnProperty.call(cur, seg)) {
        if (patch.op === 'add') cur[seg] = {};
        else return;
      }
      cur = cur[seg];
    }
    const last = segs[segs.length - 1];
    if (cur === null || cur === undefined || typeof cur !== 'object') return;
    if (patch.op === 'remove') {
      if (Array.isArray(cur)) {
        const idx = Number(last);
        if (Number.isInteger(idx) && idx >= 0 && idx < cur.length) cur.splice(idx, 1);
      } else {
        delete cur[last];
      }
    } else if (patch.op === 'delta') {
      const deltaNum = Number(patch.value);
      if (Number.isFinite(deltaNum)) {
        const prevNum = Number(cur[last]);
        cur[last] = Number.isFinite(prevNum) ? prevNum + deltaNum : deltaNum;
      }
    } else if (patch.op === 'move' && patch.from) {
      const srcInfo = lookupPath(root, patch.from);
      if (srcInfo.exists) {
        const movedVal = srcInfo.value === undefined ? undefined : JSON.parse(JSON.stringify(srcInfo.value));
        applySimulatedPatch(root, { op: 'remove', path: patch.from });
        applySimulatedPatch(root, { op: 'add', path: patch.path, value: movedVal });
      }
    } else if (patch.op === 'add' || patch.op === 'replace') {
      const clonedVal = patch.value === undefined ? undefined : JSON.parse(JSON.stringify(patch.value));
      if (Array.isArray(cur)) {
        if (last === '-') cur.push(clonedVal);
        else {
          const idx = Number(last);
          if (Number.isInteger(idx) && idx >= 0) cur[idx] = clonedVal;
        }
      } else {
        cur[last] = clonedVal;
      }
    }
  } catch (_) {}
}

/** 剥离楼层正文中的思维链、历史变量更新块与状态占位标签，供额外解析模型读取干净剧情 */
export function stripStoryNoiseForExtraParser(rawText, { stripUpdateBlock = true } = {}) {
  let s = String(rawText || '');
  s = s.replace(/<(think|thinking|erii_think)\b[^>]*>[\s\S]*?<\/\1>/gi, '');
  s = s.replace(/<StatusPlaceHolderImpl\s*\/>/gi, '');
  s = s.replace(/<status_current_variable\b[^>]*>[\s\S]*?<\/status_current_variable>/gi, '');
  if (stripUpdateBlock) {
    s = s.replace(/<UpdateVariable\b[^>]*>[\s\S]*?(?:<\/UpdateVariable>|$)/gi, '');
    s = s.replace(/<JSON_?Patch\b[^>]*>[\s\S]*?(?:<\/JSON_?Patch>|$)/gi, '');
  }
  return s.replace(/\n{3,}/g, '\n\n').trim();
}

/** 将修复后的 <UpdateVariable> 块合并回楼层消息（替换已有旧块，避免手动重解析叠加多份标签） */
function upsertUpdateBlockIntoMessage(originalMes, normalizedUpdateBlock) {
  let base = String(originalMes || '')
    .replace(/<UpdateVariable\b[^>]*>[\s\S]*?(?:<\/UpdateVariable>|$)/gi, '')
    .replace(/<StatusPlaceHolderImpl\s*\/>/gi, '')
    .trimEnd();
  const joined = base
    ? `${base}\n\n${String(normalizedUpdateBlock || '').trim()}\n\n<StatusPlaceHolderImpl/>`
    : `${String(normalizedUpdateBlock || '').trim()}\n\n<StatusPlaceHolderImpl/>`;
  return joined;
}

/**
 * 清洗并修复单条 AI 回复中的 <UpdateVariable> / <JSONPatch> 块
 * 返回：{ text, normalizedBlock, hasBlock, repairedCount, patchCount, reasons }
 */
export function repairUpdateVariableBlock(rawText, baseStatData = null) {
  const original = String(rawText || '');
  const reasons = [];
  let repairedCount = 0;

  // 1. 屏蔽思维链块，避免误匹配 <think>/<thinking>/<erii_think> 中提到的示例标签，并取最后一个真实块
  const masked = original.replace(/<(think|thinking|erii_think)\b[^>]*>[\s\S]*?<\/\1>/gi, (m) => ' '.repeat(m.length));

  const openMatches = [...masked.matchAll(/<UpdateVariable\b[^>]*>/gi)];
  const openMatch = openMatches.length ? openMatches[openMatches.length - 1] : null;

  let blockStart = -1;
  let blockEnd = -1;
  let inner = '';

  if (openMatch) {
    blockStart = openMatch.index;
    const afterOpen = blockStart + openMatch[0].length;
    const closeMatch = /<\/UpdateVariable>/i.exec(masked.slice(afterOpen));
    if (closeMatch) {
      inner = original.slice(afterOpen, afterOpen + closeMatch.index);
      blockEnd = afterOpen + closeMatch.index + closeMatch[0].length;
    } else {
      inner = original.slice(afterOpen);
      blockEnd = original.length;
      repairedCount++;
      reasons.push('补全缺失的 </UpdateVariable>');
    }
  } else {
    // 兜底：若模型忘了写 <UpdateVariable> 外壳但写了 <JSONPatch>
    const bareMatches = [...masked.matchAll(/<JSON_?Patch\b[^>]*>/gi)];
    const barePatchOpen = bareMatches.length ? bareMatches[bareMatches.length - 1] : null;
    if (!barePatchOpen) {
      // 二次兜底：纯额外模型回复可能直接返回裸 JSONPatch 数组 `[ { "op": "replace", ... } ]`
      const trimmedNoThink = stripStoryNoiseForExtraParser(original, { stripUpdateBlock: false });
      if (/^(?:```(?:json|json5|jsonpatch)?\s*)?\[[\s\S]*"op"\s*:/i.test(trimmedNoThink)) {
        blockStart = 0;
        blockEnd = original.length;
        inner = `<JSONPatch>\n${trimmedNoThink}\n</JSONPatch>`;
        repairedCount++;
        reasons.push('包装裸 JSONPatch 数组为 <UpdateVariable>');
      } else {
        return { text: original, normalizedBlock: '', hasBlock: false, repairedCount: 0, patchCount: 0, reasons: [] };
      }
    } else {
      blockStart = barePatchOpen.index;
      const bareClose = /<\/JSON_?Patch>/i.exec(masked.slice(blockStart));
      blockEnd = bareClose ? (blockStart + bareClose.index + bareClose[0].length) : original.length;
      inner = original.slice(blockStart, blockEnd);
      repairedCount++;
      reasons.push('补全缺失的 <UpdateVariable> 外壳');
    }
  }

  // 2. 提取 <Analyze> / <Analysis> 与 <JSONPatch>
  let analyzeText = '';
  const analyzeRe = /<(Analyze|Analysis)\b[^>]*>([\s\S]*?)(?:<\/\1>|$)/i;
  const analyzeMatch = analyzeRe.exec(inner);
  if (analyzeMatch) {
    analyzeText = analyzeMatch[2].trim();
  }

  let rawPatchStr = '';
  const patchOpenRe = /<JSON_?Patch\b[^>]*>/i;
  const patchOpenMatch = patchOpenRe.exec(inner);
  if (patchOpenMatch) {
    const pStart = patchOpenMatch.index + patchOpenMatch[0].length;
    const patchCloseMatch = /<\/JSON_?Patch>/i.exec(inner.slice(pStart));
    if (patchCloseMatch) {
      rawPatchStr = inner.slice(pStart, pStart + patchCloseMatch.index);
    } else {
      rawPatchStr = inner.slice(pStart);
      repairedCount++;
      reasons.push('补全缺失的 </JSONPatch>');
    }
  } else {
    // 模型在 <UpdateVariable> 里直接写了 JSON 数组或 ```json ... ```，没有包 <JSONPatch>
    const withoutAnalyze = analyzeMatch ? inner.replace(analyzeMatch[0], '') : inner;
    if (withoutAnalyze.includes('[') && withoutAnalyze.includes('"op"')) {
      rawPatchStr = withoutAnalyze;
      repairedCount++;
      reasons.push('补全缺失的 <JSONPatch> 标签');
    } else {
      // 可能是旧式 _.set() 命令语法，保持原样但保证外壳闭合
      const rebuilt = `<UpdateVariable>\n${inner.trim()}\n</UpdateVariable>`;
      if (repairedCount > 0) {
        return {
          text: original.slice(0, blockStart) + rebuilt + original.slice(blockEnd),
          normalizedBlock: rebuilt,
          hasBlock: true,
          repairedCount,
          patchCount: 0,
          reasons,
        };
      }
      return { text: original, normalizedBlock: rebuilt, hasBlock: true, repairedCount: 0, patchCount: 0, reasons: [] };
    }
  }

  // 3. 容错解析 JSONPatch 数组
  const { patches, repaired: jsonRepaired } = parseJsonPatchTolerant(rawPatchStr);
  if (jsonRepaired) {
    repairedCount++;
    reasons.push('清洗 JSONPatch 语法/围栏/尾逗号');
  }

  // 4. 基于当前 stat_data 副本做语义校验与自动修正
  const simState = baseStatData && typeof baseStatData === 'object'
    ? JSON.parse(JSON.stringify(baseStatData))
    : null;

  const OP_ALIAS = {
    set: 'replace',
    update: 'replace',
    modify: 'replace',
    insert: 'add',
    assign: 'add',
    append: 'add',
    delete: 'remove',
    unset: 'remove',
    del: 'remove',
  };

  const validOps = new Set(['add', 'replace', 'remove', 'move', 'delta']);
  const fixedPatches = [];
  let semanticFixes = 0;

  for (const rawOp of patches) {
    if (!rawOp || typeof rawOp !== 'object') {
      semanticFixes++;
      continue;
    }
    let op = String(rawOp.op || '').trim().toLowerCase();
    if (OP_ALIAS[op]) {
      op = OP_ALIAS[op];
      semanticFixes++;
    }
    if (!validOps.has(op)) {
      semanticFixes++;
      continue;
    }

    const rawPath = rawOp.path ?? rawOp.to ?? '';
    const normPath = normalizePointer(rawPath);
    if (!normPath) {
      semanticFixes++;
      continue;
    }
    if (normPath !== rawPath) semanticFixes++;

    const nextPatch = { op, path: normPath };
    if (op === 'move') {
      const normFrom = normalizePointer(rawOp.from ?? '');
      if (!normFrom) {
        semanticFixes++;
        continue;
      }
      nextPatch.from = normFrom;
    } else if (op !== 'remove') {
      if (!Object.prototype.hasOwnProperty.call(rawOp, 'value')) {
        semanticFixes++;
        continue;
      }
      nextPatch.value = rawOp.value;
    }

    if (simState) {
      const targetInfo = lookupPath(simState, normPath);
      // 核心修复 1：对尚不存在的路径用了 replace -> 自动降级为 add（防止 mvu-bundle setPathMissing 丢弃）
      if (nextPatch.op === 'replace' && !targetInfo.exists) {
        nextPatch.op = 'add';
        semanticFixes++;
      }
      // 核心修复 2：对尚不存在的路径用了 remove -> 跳过无效删除，避免中断后续补丁
      if (nextPatch.op === 'remove' && !targetInfo.exists) {
        semanticFixes++;
        continue;
      }
      // 核心修复 3：数字字段被模型写成纯数字字符串 -> 自动转为 Number
      if (
        (nextPatch.op === 'replace' || nextPatch.op === 'add')
        && targetInfo.exists
        && typeof targetInfo.value === 'number'
        && typeof nextPatch.value === 'string'
        && /^-?\d+(?:\.\d+)?$/.test(nextPatch.value.trim())
      ) {
        nextPatch.value = Number(nextPatch.value.trim());
        semanticFixes++;
      }
      applySimulatedPatch(simState, nextPatch);
    }

    fixedPatches.push(nextPatch);
  }

  if (semanticFixes > 0) {
    repairedCount += semanticFixes;
    reasons.push(`自动修正 ${semanticFixes} 处路径/操作符`);
  }

  const normalizedBlock = [
    '<UpdateVariable>',
    analyzeText ? `<Analyze>\n${analyzeText}\n</Analyze>` : '',
    `<JSONPatch>\n${JSON.stringify(fixedPatches, null, 2)}\n</JSONPatch>`,
    '</UpdateVariable>',
  ].filter(Boolean).join('\n');

  const finalText = original.slice(0, blockStart) + normalizedBlock + original.slice(blockEnd);
  return {
    text: finalText,
    normalizedBlock,
    hasBlock: true,
    repairedCount,
    patchCount: fixedPatches.length,
    reasons,
  };
}

/**
 * MVU 状态更新管线控制器（独立解耦模块）
 */
export class MvuPipeline {
  constructor(runtime) {
    this.runtime = runtime;
    this.inFlight = new Map(); // floorIdx -> Promise
  }

  /** 查找指定楼层之前最近一份包含 stat_data 的基准变量（先只读探测再单次深拷贝，避免千层回溯分配风暴） */
  findBaseVariables(mesIdx) {
    const idx = Number(mesIdx);
    const hasReadonly = typeof this.runtime.getVariablesReadonly === 'function';
    for (let k = idx - 1; k >= 0; k--) {
      const ro = hasReadonly
        ? this.runtime.getVariablesReadonly({ type: 'message', message_id: k })
        : this.runtime.getVariables({ type: 'message', message_id: k });
      if (ro && ro.stat_data) {
        return hasReadonly ? this.runtime.getVariables({ type: 'message', message_id: k }) : ro;
      }
    }
    const chatRo = hasReadonly
      ? this.runtime.getVariablesReadonly({ type: 'chat' })
      : this.runtime.getVariables({ type: 'chat' });
    if (chatRo && chatRo.stat_data) {
      return hasReadonly ? this.runtime.getVariables({ type: 'chat' }) : chatRo;
    }
    return null;
  }

  /**
   * 在触发 MESSAGE_RECEIVED 之前预处理回复中的 <UpdateVariable> 块
   * 让原卡 00_mvu.js 与 ZOD 脚本直接拿到清洗修复后的合法 JSONPatch
   */
  prepareAssistantMessage(mesIdx) {
    const idx = Number(mesIdx);
    const msg = this.runtime.chat[idx];
    if (!msg || msg.is_user) return { hasBlock: false, repairedCount: 0, patchCount: 0, reasons: [] };

    const baseVars = this.findBaseVariables(idx);
    const result = repairUpdateVariableBlock(msg.mes || '', baseVars?.stat_data || null);
    if (result.hasBlock && result.repairedCount > 0 && result.text !== msg.mes) {
      msg.mes = result.text;
      if (Array.isArray(msg.swipes) && msg.swipes.length > 0) {
        const sId = Number(msg.swipe_id || 0);
        if (sId >= 0 && sId < msg.swipes.length) msg.swipes[sId] = result.text;
      }
      this.runtime.saveChat();
      globalThis.__dlLogger?.audit?.("MVU", `floor=#${idx} auto-repaired=${result.repairedCount} patches=${result.patchCount} reasons=[${result.reasons.join("；")}]`, "warn");
    }
    return result;
  }

  /**
   * 统一执行指定楼层的 MVU 更新（带单楼层互斥锁，绝不与 00_mvu.js 双写撞车）
   * 注意：在「随AI输出」模式下只做本地解析与自动修复，绝不自动降级二次调用模型
   */
  async processMessage(mesIdx, { force = false, forceExtra = false } = {}) {
    const idx = Number(mesIdx);
    if (this.inFlight.has(idx)) {
      if (!force && !forceExtra) {
        return this.inFlight.get(idx);
      }
      await this.inFlight.get(idx).catch(() => {});
    }

    const task = this._runLocked(idx, { force, forceExtra }).finally(() => {
      if (this.inFlight.get(idx) === task) this.inFlight.delete(idx);
    });
    this.inFlight.set(idx, task);
    return task;
  }

  async _runLocked(idx, { force = false, forceExtra = false } = {}) {
    const startChatRef = this.runtime.chat;
    const msg = startChatRef[idx];
    if (!msg || msg.is_user || !window.Mvu || typeof window.Mvu.parseMessage !== 'function') {
      return { ok: false, skipped: true };
    }
    const startSwipe = Number(msg.swipe_id || 0);
    const isStale = () => (
      this.runtime.chat !== startChatRef
      || this.runtime.chat[idx] !== msg
      || Number(msg.swipe_id || 0) !== startSwipe
    );

    const baseVars = this.findBaseVariables(idx);
    if (!baseVars || !baseVars.stat_data) {
      globalThis.__dlLogger?.audit?.("MVU", `floor=#${idx} skipped reason=missing_base_stat_data`, "warn");
      return { ok: false, reason: 'missing_base_stat_data' };
    }

    const mvuCfg = this.runtime.getMvuSettings();
    const useExtra = forceExtra || mvuCfg.更新方式 === '额外模型解析';

    // 非强制且当前楼层已被 00_mvu.js 写入 stat_data，则无需重复解析
    if (!force && !useExtra) {
      const existing = this.runtime.getVariables({ type: 'message', message_id: idx });
      if (existing && existing.stat_data) {
        globalThis.__dlLogger?.audit?.("MVU", `floor=#${idx} alreadyHandled_by_script(00_mvu)`);
        return { ok: true, alreadyHandled: true };
      }
    }

    let sourceText = String(msg.mes || '');
    let repairInfo = { hasBlock: false, normalizedBlock: '', repairedCount: 0, patchCount: 0, reasons: [] };

    if (useExtra) {
      const extraCfg = mvuCfg.额外模型解析配置 || {};
      if (!force && !forceExtra && extraCfg.启用自动请求 === false) {
        globalThis.__dlLogger?.audit?.("MVU", `floor=#${idx} skipped reason=extra_auto_disabled`);
        return { ok: false, skipped: true };
      }
      const cleanStoryText = stripStoryNoiseForExtraParser(sourceText, { stripUpdateBlock: true });
      if (!force && !forceExtra) {
        const minLen = Number(extraCfg.最小请求字数) || 0;
        if (minLen > 0 && Array.from(cleanStoryText).length < minLen) {
          globalThis.__dlLogger?.audit?.("MVU", `floor=#${idx} skipped reason=below_min_length`);
          return { ok: false, skipped: true };
        }
        const trigRaw = String(extraCfg.触发标签 || '').trim();
        if (trigRaw) {
          try {
            let re = null;
            if (trigRaw.startsWith('/') && trigRaw.lastIndexOf('/') > 0) {
              const lastSlash = trigRaw.lastIndexOf('/');
              re = new RegExp(trigRaw.slice(1, lastSlash), trigRaw.slice(lastSlash + 1));
            } else {
              re = new RegExp(trigRaw);
            }
            if (re && !re.test(sourceText)) {
              globalThis.__dlLogger?.audit?.("MVU", `floor=#${idx} skipped reason=trigger_tag_missing`);
              return { ok: false, skipped: true };
            }
          } catch (_) {}
        }
      }

      const prevUser = idx > 0 && this.runtime.chat[idx - 1]?.is_user
        ? stripStoryNoiseForExtraParser(this.runtime.chat[idx - 1]?.mes || '', { stripUpdateBlock: true })
        : '';
      const scanText = prevUser ? `${prevUser}\n${cleanStoryText}` : cleanStoryText;
      const allActive = await this.runtime.worldbook.collectActiveEntries(scanText, { recursive: false });
      // 保留所有非 [mvu_plot] 的激活条目（如原著指导、力量体系、当前变量展示与 [mvu_update] 更新规则），剔除正文专用输出格式指令
      const filteredWb = (allActive || []).filter((e) => {
        const title = String(e.name || e.comment || '');
        if (/\[mvu_plot\]/i.test(title)) return false;
        if (/^格式$/.test(title.trim()) && /<正文输出格式>/.test(e.content || '')) return false;
        return true;
      });
      // 将 [mvu_update] 与变量展示置于规则末尾以强化指令遵循，同时限制世界书字符上限避免撑爆小模型上下文
      const normalWb = [];
      const mvuRuleWb = [];
      let budgetChars = 0;
      const MAX_EXTRA_WB_CHARS = 120000;
      for (const e of filteredWb) {
        const title = String(e.name || e.comment || '');
        const rendered = this.runtime.substitudeMacros(this.runtime.renderPromptTemplate(e.content)).trim();
        if (!rendered) continue;
        if (/\[mvu_update\]|变量展示|变量初始化|变量规则/i.test(title)) {
          mvuRuleWb.push(rendered);
        } else if (budgetChars + rendered.length <= MAX_EXTRA_WB_CHARS) {
          normalWb.push(rendered);
          budgetChars += rendered.length;
        }
      }
      const ruleText = [...normalWb, ...mvuRuleWb].join('\n\n');
      const sysPrompt = [
        ruleText,
        '你现在是专职 MVU 变量解析器。请严格根据上面的世界设定、当前变量状态与 `<past_observe>` 中的最新回合剧情，分析本轮实际发生的状态变化，并仅输出一个完整的 `<UpdateVariable>...</UpdateVariable>` 块（内含 `<Analyze>...</Analyze>` 与合法 RFC 6902 `<JSONPatch>[...]</JSONPatch>`）。严禁输出任何剧情正文、`<content>` 或代码块外部解释。',
      ].filter(Boolean).join('\n\n');
      const userPrompt = [
        '<past_observe>',
        prevUser ? `【玩家本回合行动】\n${prevUser}` : '',
        `【本回合最新剧情】\n${cleanStoryText}`,
        '</past_observe>',
      ].filter(Boolean).join('\n\n');

      const customApi = extraCfg.模型来源 === '自定义' && extraCfg.api地址
        ? {
            apiurl: extraCfg.api地址,
            key: extraCfg.密钥 || this.runtime.apiConfig.apiKey,
            model: extraCfg.模型名称 || this.runtime.apiConfig.model,
            temperature: extraCfg.温度,
            max_tokens: extraCfg.最大回复token数,
          }
        : {
            apiurl: this.runtime.apiConfig.baseUrl,
            key: this.runtime.apiConfig.apiKey,
            model: extraCfg.模型名称 || this.runtime.apiConfig.model,
            temperature: extraCfg.温度,
            max_tokens: extraCfg.最大回复token数,
          };

      const shouldStream = extraCfg.兼容假流式 !== undefined
        ? Boolean(extraCfg.兼容假流式)
        : (this.runtime.apiConfig.stream !== false);

      let parsedReply = '';
      this.runtime.insertOrAssignVariables?.({ extra_analysis: true }, { type: 'global' });
      try {
        parsedReply = await this.runtime._callOpenAI(
          [
            { role: 'system', content: sysPrompt },
            { role: 'user', content: userPrompt },
          ],
          { stream: shouldStream, usePresetParams: false, customApi }
        );
      } finally {
        this.runtime.insertOrAssignVariables?.({ extra_analysis: false }, { type: 'global' });
      }
      if (isStale()) return { ok: false, stale: true };
      repairInfo = repairUpdateVariableBlock(parsedReply || '', baseVars.stat_data);
      if (!repairInfo.hasBlock) {
        throw new Error('额外模型回复中未包含 <UpdateVariable> 或合法 <JSONPatch> 内容');
      }
      const blockToPersist = repairInfo.normalizedBlock || repairInfo.text;
      const mergedMes = upsertUpdateBlockIntoMessage(msg.mes || '', blockToPersist);
      msg.mes = mergedMes;
      if (Array.isArray(msg.swipes) && msg.swipes.length > 0) {
        const sId = Number(msg.swipe_id || 0);
        if (sId >= 0 && sId < msg.swipes.length) msg.swipes[sId] = mergedMes;
      }
      this.runtime.saveChat();
      sourceText = blockToPersist;
    } else {
      repairInfo = repairUpdateVariableBlock(sourceText, baseVars.stat_data);
      if (!repairInfo.hasBlock) {
        globalThis.__dlLogger?.audit?.("MVU", `floor=#${idx} skipped reason=no_update_tag`, "warn");
        return { ok: false, reason: 'no_update_tag' };
      }
      sourceText = repairInfo.text;
      if (repairInfo.repairedCount > 0 && sourceText !== msg.mes) {
        msg.mes = sourceText;
        if (Array.isArray(msg.swipes) && msg.swipes.length > 0) {
          const sId = Number(msg.swipe_id || 0);
          if (sId >= 0 && sId < msg.swipes.length) msg.swipes[sId] = sourceText;
        }
        this.runtime.saveChat();
      }
    }

    const workVars = JSON.parse(JSON.stringify(baseVars));
    const updated = (await window.Mvu.parseMessage(sourceText, workVars)) || workVars;
    if (isStale()) return { ok: false, stale: true };
    if (!updated || !updated.stat_data) {
      globalThis.__dlLogger?.audit?.("MVU", `floor=#${idx} skipped reason=parse_empty`, "warn");
      return { ok: false, reason: 'parse_empty' };
    }
    // 触发 MVU BEFORE_MESSAGE_UPDATE（让 蛊真人ZOD / 斗罗ZOD 等脚本执行合法性收口与自动纠偏）
    const beforeUpdateEvt = window.Mvu?.events?.BEFORE_MESSAGE_UPDATE || 'mag_before_message_update';
    try {
      const ctxPayload = { variables: updated, message_content: msg.mes || sourceText };
      await bus.emit(beforeUpdateEvt, ctxPayload);
    } catch (_) {}

    // 确保 schema 与 initialized_lorebooks 不丢失（mvu-bundle.js 的 ft() 依赖二者同时存在才能定位上一楼层）
    if (updated.schema === undefined) {
      updated.schema = baseVars.schema !== undefined ? baseVars.schema : '没有用别管这个';
    }
    if (!updated.initialized_lorebooks && baseVars.initialized_lorebooks) {
      updated.initialized_lorebooks = baseVars.initialized_lorebooks;
    }
    this.runtime.replaceVariables(updated, { type: 'message', message_id: idx });
    await bus.emit('mag_variable_update_ended', updated, baseVars);
    // mag_variable_update_ended 监听器（如 Re:0 轮回存档脚本）可能原地修改 updated.stat_data，需回写楼层变量；
    // 同时合并保留非 MVU 聊天变量（如 chat.re0_checkpoints、斗罗成就、蛊真人成就），避免整包覆盖清空快照。
    this.runtime.replaceVariables(updated, { type: 'message', message_id: idx });
    const latestChatVars = this.runtime.getVariables({ type: 'chat' });
    const mergedChatVars = (latestChatVars && typeof latestChatVars === 'object' && !Array.isArray(latestChatVars))
      ? { ...latestChatVars, ...updated }
      : updated;
    this.runtime.replaceVariables(mergedChatVars, { type: 'chat' });
    await bus.emit(TAVERN_EVENTS.MESSAGE_UPDATED, idx);
    if (useExtra && typeof globalThis.__dlRenderSingleMessage === 'function') {
      try {
        await globalThis.__dlRenderSingleMessage(idx);
      } catch (_) {}
    }
    globalThis.__dlLogger?.audit?.("MVU", `floor=#${idx} applied mode=${useExtra ? "extra" : "inline"} patches=${repairInfo.patchCount} repaired=${repairInfo.repairedCount}`);
    return {
      ok: true,
      repairedCount: repairInfo.repairedCount,
      patchCount: repairInfo.patchCount,
      reasons: repairInfo.reasons,
    };
  }
}
