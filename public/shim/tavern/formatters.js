/**
 * 酒馆兼容层纯工具：深拷贝/合并、TavernRegex 规范化、Markdown 渲染与思维链提取
 */
export function deepClone(obj) {
  if (obj == null || typeof obj !== 'object') return obj;
  try {
    if (typeof structuredClone === 'function') return structuredClone(obj);
  } catch (_) {}
  return JSON.parse(JSON.stringify(obj));
}

export function deepMerge(target, source) {
  if (!source || typeof source !== 'object') return target;
  const out = Array.isArray(target) ? [...target] : { ...(target || {}) };
  for (const [k, v] of Object.entries(source)) {
    if (v && typeof v === 'object' && !Array.isArray(v) && out[k] && typeof out[k] === 'object' && !Array.isArray(out[k])) {
      out[k] = deepMerge(out[k], v);
    } else {
      out[k] = deepClone(v);
    }
  }
  return out;
}

/**
 * 将角色卡原生 regex_scripts (camelCase) 规范化为 JS-Slash-Runner 4.12.2 TavernRegex (snake_case)
 */
export function normalizeTavernRegex(r, idx = 0) {
  if (r && 'script_name' in r && 'find_regex' in r) return deepClone(r);
  const placement = Array.isArray(r?.placement) ? r.placement : [2];
  return {
    id: r?.id || `dl_rx_${idx}`,
    script_name: r?.scriptName || r?.script_name || `regex_${idx}`,
    enabled: r?.disabled != null ? !r.disabled : r?.enabled !== false,
    scope: 'character',
    find_regex: r?.findRegex || r?.find_regex || '',
    replace_string: r?.replaceString ?? r?.replace_string ?? '',
    trim_strings: Array.isArray(r?.trimStrings) ? [...r.trimStrings] : [],
    source: {
      user_input: placement.includes(1),
      ai_output: placement.includes(2),
      slash_command: placement.includes(3),
      world_info: placement.includes(5),
      reasoning: placement.includes(6),
    },
    destination: (() => {
      const mdOnly = Boolean(r?.markdownOnly);
      const prOnly = Boolean(r?.promptOnly);
      if ((mdOnly && prOnly) || (!mdOnly && !prOnly)) {
        return { display: true, prompt: true };
      }
      return { display: mdOnly, prompt: prOnly };
    })(),
    run_on_edit: Boolean(r?.runOnEdit),
    substitute_regex: Number(r?.substituteRegex ?? r?.substitute_regex ?? 0),
    min_depth: r?.minDepth ?? null,
    max_depth: r?.maxDepth ?? null,
  };
}

export function escapeRegexLiteral(str) {
  return String(str ?? '').replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

/**
 * 思维链解析（参考 SillyTavern 1.19.1 reasoning.js）
 * 支持接口 reasoning_content 字段与正文内联 <think>/<thinking>/<thought> 标签（含流式未闭合状态）
 */

/**
 * 轻量 Markdown → HTML 格式化（对齐酒馆 messageFormatting 排版行为）
 * 保护围栏代码块（```...```）与现有 HTML 块（<style>/<script>/<details>/<div>/<table> 等）不被破坏，
 * 将纯文本段落、换行、分隔线、无序列表、加粗/斜体/引用转为标准 HTML。
 */
export function formatMarkdownToHtml(raw) {
  const input = String(raw ?? '');
  if (!input.trim()) return '';

  const slots = [];
  const stash = (html) => {
    const idx = slots.length;
    slots.push(html);
    return `\u0000DLSLOT${idx}\u0000`;
  };

  const stashBalancedTag = (str, tagName) => {
    const tagRe = new RegExp(`<(\\/?)${tagName}\\b([^>]*)>`, 'gi');
    let out = '';
    let cursor = 0;
    let depth = 0;
    let startIdx = -1;
    let m;
    while ((m = tagRe.exec(str)) !== null) {
      const isClose = m[1] === '/';
      const isSelfClosing = !isClose && /\/\s*$/.test(m[2] || '');
      if (isSelfClosing) continue;
      if (!isClose) {
        if (depth === 0) startIdx = m.index;
        depth += 1;
      } else if (depth > 0) {
        depth -= 1;
        if (depth === 0 && startIdx >= 0) {
          out += str.slice(cursor, startIdx) + stash(str.slice(startIdx, tagRe.lastIndex));
          cursor = tagRe.lastIndex;
          startIdx = -1;
        }
      }
    }
    return cursor === 0 ? str : out + str.slice(cursor);
  };

  // 1a. 优先保护标准多行围栏代码块（闭合 ``` 须独占一行，避免内嵌 JS 正则里的 ``` 提前截断整个前端 HTML）
  let s = input.replace(
    /(^|\r?\n)([ \t]*```[^\r\n]*\r?\n[\s\S]*?\r?\n[ \t]*```[ \t]*(?=\r?\n|$))/g,
    (_m, lead, blk) => lead + stash(blk)
  );
  // 1b. 兜底保护紧凑/单行围栏代码块（留给前端 iframe 沙箱或代码块展示）
  s = s.replace(/```[\s\S]*?```/g, (m) => stash(m));
  // 2. 保护完整的 <style>、<script> 块
  s = s.replace(/<(style|script)\b[^>]*>[\s\S]*?<\/\1>/gi, (m) => stash(m));
  // 3. 按嵌套层级平衡保护 <details> 与 <div> 块（避免内层同名闭标签截断外层卡片）
  s = stashBalancedTag(s, 'details');
  s = stashBalancedTag(s, 'div');

  const formatInline = (line) => {
    return line
      .replace(/\*\*([^*\n]+?)\*\*/g, '<strong>$1</strong>')
      .replace(/(^|[^\*])\*([^*\n]+?)\*(?!\*)/g, '$1<em>$2</em>')
      .replace(/`([^`\n]+?)`/g, '<code>$1</code>');
  };

  // 按空行分段，保留块级元素与列表
  const blocks = s.split(/\r?\n\s*\r?\n/);
  const outBlocks = [];

  for (const rawBlock of blocks) {
    const block = rawBlock.trim();
    if (!block) continue;

    // 若整块仅是占位符或已有 HTML 块标签开头，原样保留
    if (/^\u0000DLSLOT\d+\u0000$/.test(block)) {
      outBlocks.push(block);
      continue;
    }

    const lines = block.split(/\r?\n/);
    let i = 0;
    while (i < lines.length) {
      const line = lines[i].trim();
      if (!line) { i++; continue; }

      // 独占一行的占位符
      if (/^\u0000DLSLOT\d+\u0000$/.test(line)) {
        outBlocks.push(line);
        i++;
        continue;
      }

      // 分隔线 --- / *** / ___
      if (/^(?:[-*_]\s*){3,}$/.test(line)) {
        outBlocks.push('<hr>');
        i++;
        continue;
      }

      // 标题 # / ## / ###
      const hMatch = line.match(/^(#{1,4})\s+(.+)$/);
      if (hMatch) {
        const lvl = hMatch[1].length;
        outBlocks.push(`<h${lvl}>${formatInline(hMatch[2])}</h${lvl}>`);
        i++;
        continue;
      }

      // 无序列表 - item / * item
      if (/^[-*•]\s+/.test(line)) {
        const items = [];
        while (i < lines.length && /^[-*•]\s+/.test(lines[i].trim())) {
          items.push(`<li>${formatInline(lines[i].trim().replace(/^[-*•]\s+/, ''))}</li>`);
          i++;
        }
        outBlocks.push(`<ul>${items.join('')}</ul>`);
        continue;
      }

      // 引用 > quote
      if (/^>\s?/.test(line)) {
        const qLines = [];
        while (i < lines.length && /^>\s?/.test(lines[i].trim())) {
          qLines.push(formatInline(lines[i].trim().replace(/^>\s?/, '')));
          i++;
        }
        outBlocks.push(`<blockquote>${qLines.join('<br>')}</blockquote>`);
        continue;
      }

      // 普通段落（连续非特殊行合并，单换行转 <br>）
      const pLines = [];
      while (i < lines.length) {
        const cur = lines[i].trim();
        if (
          !cur ||
          /^\u0000DLSLOT\d+\u0000$/.test(cur) ||
          /^(?:[-*_]\s*){3,}$/.test(cur) ||
          /^#{1,4}\s+/.test(cur) ||
          /^[-*•]\s+/.test(cur) ||
          /^>\s?/.test(cur)
        ) {
          break;
        }
        pLines.push(formatInline(cur));
        i++;
      }
      if (pLines.length) {
        outBlocks.push(`<p>${pLines.join('<br>')}</p>`);
      }
    }
  }

  let html = outBlocks.join('\n');
  for (let pass = 0; pass < 12 && /\u0000DLSLOT\d+\u0000/.test(html); pass++) {
    html = html.replace(/\u0000DLSLOT(\d+)\u0000/g, (_, idx) => slots[Number(idx)] ?? '');
  }
  return html;
}

export function extractReasoningFromText(rawText, apiReasoning = '') {
  let content = String(rawText ?? '');
  const parts = [];
  if (apiReasoning && String(apiReasoning).trim()) {
    parts.push(String(apiReasoning).trim());
  }
  let isThinking = false;

  // 1. 已闭合的思考标签
  content = content.replace(/<(think|thinking|thought)>([\s\S]*?)<\/\1>/gi, (_, _tag, inner) => {
    if (inner && inner.trim()) parts.push(inner.trim());
    return '';
  });

  // 2. 流式生成中尚未闭合的思考标签
  const openMatch = content.match(/<(think|thinking|thought)>([\s\S]*)$/i);
  if (openMatch) {
    isThinking = true;
    if (openMatch[2] && openMatch[2].trim()) parts.push(openMatch[2].trim());
    content = content.slice(0, openMatch.index);
  }

  return {
    reasoning: parts.join('\n\n').trim(),
    content: content.replace(/^\s+/, ''),
    isThinking,
  };
}

/**
 * 兜底修复模型遗漏闭合标签导致的「流式占位正则吞掉后续选项栏」问题：
 * 仅当未闭合的展示块标签后方已出现其他顶层块标签（如 <options>、<UpdateVariable> 等）时，
 * 自动在该后继标签前补齐闭合标签；真正流式输出到一半时不会误闭合。
 */
export function repairUnclosedDisplayTags(text) {
  let out = String(text ?? '');
  if (!out || !out.includes('<')) return out;
  const tags = ['meanwhile', 'erii_theater', 'erii_memo', 'erii_whisper', 'scene_card'];
  const nextBoundary = '(?=<(?:options|meanwhile|erii_theater|erii_memo|erii_whisper|scene_card|paper|UpdateVariable|content)\\b)';
  for (const tag of tags) {
    const openRe = new RegExp(`<${tag}\\b[^>]*>`, 'gi');
    const closeRe = new RegExp(`</${tag}\\s*>`, 'i');
    if (!openRe.test(out)) continue;
    // 若最后一次开标签后方没有对应的闭标签，但出现了后续顶层块标签，则在后续块标签前自动补齐闭合
    const re = new RegExp(`(<${tag}\\b[^>]*>(?:(?!</${tag}\\s*>)[\\s\\S])*?)${nextBoundary}`, 'gi');
    out = out.replace(re, (m, body) => (closeRe.test(body) ? m : `${body}</${tag}>\n`));
  }
  return out;
}

/**
 * 内置隐藏常见论坛/时间标记（如 <bbs_start>斗罗历...</bbs_start>）的显示残留：
 * 仅在 AI 输出的前端显示阶段、且所有用户/预设正则执行完毕后兜底清理，
 * 不改写原始聊天记录与发给模型的提示词；若用户自行配置了美化正则，则用户正则优先生效。
 */
export function stripHiddenDisplayTags(text) {
  const s = String(text ?? '');
  if (!s || !s.includes('<')) return s;
  return s.replace(/[ \t]*<bbs_(?:start|end)\b[^>]*>[\s\S]*?<\/bbs_(?:start|end)\s*>[ \t]*\r?\n?/gi, '');
}


const FRONTEND_DOC_MARKER_RE = /<!DOCTYPE|<html\b|<head\b|<body\b|<script\b|<style\b/i;
const FULL_HTML_DOC_START_RE = /<!DOCTYPE|<html\b/i;

/**
 * 流式输出阶段前置剥离前端交互代码块（必须在 formatMarkdownToHtml 之前执行）：
 * 1. 完整 <!DOCTYPE/<html>...</html> 围栏块直达 </html> 闭合处整块替换，即使 <script> 内部含三反引号（内联或独占行）也绝不腰斩；
 * 2. 标准多行/紧凑闭合前端片段仅在非残缺 <html> 文档且真正闭合时替换；
 * 3. 未闭合尾部围栏（```html 或已含前端标签的 ```）从围栏起点一直替换至流末尾，彻底阻断半截全局 <style> 或 position:fixed 遮罩污染主界面，
 *    同时省去每帧对 150KB–300KB 前端源码白跑 formatMarkdownToHtml 嵌套扫描的主线程开销。
 */
export function replaceStreamingFrontendBlocks(
  rawText,
  placeholderHtml = '<div class="dl-wb-hint" style="padding:8px 10px;">（前端交互组件生成中，完成后自动渲染…）</div>'
) {
  const src = String(rawText ?? '');
  if (!src.includes('```')) return src;

  // 0. 完整 HTML 文档围栏（<!DOCTYPE / <html> ... </html>```），无视内部任何 JS 反引号字面量
  let out = src.replace(
    /(^|\r?\n)[ \t]*```(?:html)?[ \t]*\r?\n([ \t]*(?:<!DOCTYPE|<html\b)[\s\S]*?<\/html\s*>[ \t]*\r?\n?)[ \t]*```[ \t]*(?=\r?\n|$)/gi,
    (_full, lead) => `${lead}\n\n${placeholderHtml}\n\n`
  );

  // 1. 标准多行闭合前端片段（不含残缺未闭合的 <!DOCTYPE/<html>）
  if (out.includes('```')) {
    out = out.replace(
      /(^|\r?\n)[ \t]*```(?:html)?[ \t]*\r?\n([\s\S]*?)\r?\n[ \t]*```[ \t]*(?=\r?\n|$)/gi,
      (full, lead, inner) => {
        if (!FRONTEND_DOC_MARKER_RE.test(inner)) return full;
        if (FULL_HTML_DOC_START_RE.test(inner) && !/<\/html\s*>/i.test(inner)) return full;
        return `${lead}\n\n${placeholderHtml}\n\n`;
      }
    );
  }

  // 2. 紧凑闭合前端片段（闭合 ``` 紧跟在 HTML 右尖括号 > 之后且位于行尾，绝不误伤脚本内 /```json/）
  if (out.includes('```')) {
    out = out.replace(
      /```(?:html)?[ \t]*\r?\n([\s\S]*?>)[ \t]*```[ \t]*(?=\r?\n|$)/gi,
      (full, inner) => {
        if (!FRONTEND_DOC_MARKER_RE.test(inner)) return full;
        if (FULL_HTML_DOC_START_RE.test(inner) && !/<\/html\s*>/i.test(inner)) return full;
        return `\n\n${placeholderHtml}\n\n`;
      }
    );
  }

  // 3. 流式尚未闭合的尾部前端围栏（含刚吐出 ```html 尚未换行的首帧）
  if (out.includes('```')) {
    out = out.replace(
      /(^|\r?\n)[ \t]*```(html)?[ \t]*(?:\r?\n([\s\S]*))?$/i,
      (full, lead, langTag, inner = '') => {
        const isExplicitHtmlFence = String(langTag || '').toLowerCase() === 'html';
        if (!isExplicitHtmlFence && !FRONTEND_DOC_MARKER_RE.test(inner)) return full;
        return `${lead}\n\n${placeholderHtml}\n\n`;
      }
    );
  }

  return out;
}

export function extractFrontendHtmlBlocks(htmlStr) {
  const blocks = [];
  const pushIfFrontend = (full, lead, inner) => {
    if (!FRONTEND_DOC_MARKER_RE.test(inner)) {
      return full;
    }
    const idx = blocks.length;
    blocks.push(inner.trim());
    return `${lead}<div class="dl-th-slot" data-th-idx="${idx}"></div>`;
  };
  // 0. 优先匹配完整 <!DOCTYPE/<html>...</html> 围栏块，防止 <script> 内部三反引号截断
  let replaced = String(htmlStr || '').replace(
    /(^|\r?\n)[ \t]*```(?:html)?[ \t]*\r?\n([ \t]*(?:<!DOCTYPE|<html\b)[\s\S]*?<\/html\s*>[ \t]*\r?\n?)[ \t]*```[ \t]*(?=\r?\n|$)/gi,
    (full, lead, inner) => pushIfFrontend(full, lead, inner)
  );
  // 1. 匹配标准多行围栏（闭合 ``` 独占一行）
  replaced = replaced.replace(
    /(^|\r?\n)[ \t]*```(?:html)?[ \t]*\r?\n([\s\S]*?)\r?\n[ \t]*```[ \t]*(?=\r?\n|$)/gi,
    (full, lead, inner) => pushIfFrontend(full, lead, inner)
  );
  // 2. 兜底匹配闭合 ``` 未换行的紧凑 HTML 围栏
  replaced = replaced.replace(
    /```(?:html)?[ \t]*\r?\n([\s\S]*?)```[ \t]*(?=\r?\n|$)/gi,
    (full, inner) => pushIfFrontend(full, '', inner)
  );
  return { replaced, blocks };
}

function escapeAttrValue(str) {
  return String(str ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;')
    .replace(/\r/g, '&#13;')
    .replace(/\n/g, '&#10;');
}

/**
 * 将 messageFormatting 结果中的前端 HTML 围栏块替换为单行 .TH-render 占位节点，
 * 避免接管 .mes_text 的角色卡脚本直接 innerHTML 时泄露 ``` 围栏且 <script> 不执行。
 */
export function replaceFrontendHtmlBlocksWithPlaceholders(htmlStr, mesId = null) {
  const { replaced, blocks } = extractFrontendHtmlBlocks(htmlStr);
  if (!blocks.length) return String(htmlStr || '');
  const mesAttr = Number.isInteger(mesId) ? ` data-th-mesid="${mesId}"` : '';
  return replaced.replace(/<div class="dl-th-slot" data-th-idx="(\d+)"><\/div>/g, (_m, idxStr) => {
    const rawDoc = blocks[Number(idxStr)] || '';
    return `<div class="TH-render dl-th-pending" data-th-html="${escapeAttrValue(rawDoc)}"${mesAttr}></div>`;
  });
}
