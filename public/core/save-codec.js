/**
 * SillyTavern 双向无损存档编解码器（JSONL <-> App 存档对象，v1.9.5）
 * - 导出：生成标准 SillyTavern 1.19.1 原生 .jsonl（第 1 行 header + 第 2..N 行消息）
 *   - 支持流式分块构建 Blob（`serializeSaveToStJsonlBlob`），杜绝 1000+ 楼层拼接百兆单字符串 OOM
 *   - 将 chatVariables 写入 header.chat_metadata.variables（对齐 ST 原生位置，保留 MVU/小手机/开局档案等）
 *   - 将 App 世界书覆盖开关存入 header.chat_metadata.douluo_wb_state（ST 原样透传，导回 App 自动还原）
 *   - 规范化每条消息的 is_system / send_date / swipes / swipe_id / swipe_info（去除 null 项）/ variables
 * - 导入：同时兼容 SillyTavern 原生 .jsonl（游标扫描低内存解析）与旧版 App 导出的 douluo-save-backup-v1 .json
 */

function normalizeSwipeInfo(rawInfo, swipesLen) {
  const src = Array.isArray(rawInfo) ? rawInfo : [];
  const out = [];
  for (let i = 0; i < swipesLen; i++) {
    const item = src[i];
    out.push(item && typeof item === 'object' ? item : {});
  }
  return out;
}

function normalizeVariables(rawVars, swipesLen) {
  const src = Array.isArray(rawVars) ? rawVars : [];
  const out = [];
  for (let i = 0; i < swipesLen; i++) {
    const item = src[i];
    out.push(item && typeof item === 'object' ? item : {});
  }
  return out;
}

export function buildStExportFilename(charName = '斗罗宇宙', date = new Date()) {
  const safeChar = String(charName || '斗罗宇宙').replace(/[\\/:*?"<>|]/g, '_').trim() || '斗罗宇宙';
  const pad = (n, w = 2) => String(n).padStart(w, '0');
  const stamp = `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}@${pad(date.getHours())}h${pad(date.getMinutes())}m${pad(date.getSeconds())}s${pad(date.getMilliseconds(), 3)}ms`;
  return `${safeChar} - ${stamp}.jsonl`;
}

function buildStExportHeader({ chatVariables = {}, chatMetadata = {}, wbState = {}, userName = '你', charName = '斗罗宇宙', isoNow }) {
  const baseMeta = chatMetadata && typeof chatMetadata === 'object' ? { ...chatMetadata } : {};
  const mergedVars = {
    ...(baseMeta.variables && typeof baseMeta.variables === 'object' ? baseMeta.variables : {}),
    ...(chatVariables && typeof chatVariables === 'object' ? chatVariables : {}),
  };
  baseMeta.variables = mergedVars;
  if (wbState && typeof wbState === 'object' && Object.keys(wbState).length > 0) {
    baseMeta.douluo_wb_state = wbState;
  }
  return {
    user_name: String(userName || '你'),
    character_name: String(charName || '斗罗宇宙'),
    create_date: isoNow,
    chat_metadata: baseMeta,
  };
}

function buildStExportMessage(m, { userName = '你', charName = '斗罗宇宙', isoNow }) {
  const isUser = Boolean(m.is_user);
  const mes = String(m.mes ?? '');
  const swipes = Array.isArray(m.swipes) && m.swipes.length > 0 ? m.swipes.map((s) => String(s ?? '')) : [mes];
  const rawSwipeId = Number(m.swipe_id ?? 0);
  const swipeId = Number.isInteger(rawSwipeId) && rawSwipeId >= 0 && rawSwipeId < swipes.length ? rawSwipeId : 0;
  const extra = m.extra && typeof m.extra === 'object' ? { ...m.extra } : {};
  const sendDate = m.send_date
    || (extra.gen_started ? new Date(extra.gen_started).toISOString() : isoNow);

  const stMsg = {
    name: String(m.name || (isUser ? userName : charName)),
    is_user: isUser,
    is_system: Boolean(m.is_system),
    send_date: sendDate,
    mes,
    extra,
    swipes,
    swipe_id: swipeId,
    swipe_info: normalizeSwipeInfo(m.swipe_info, swipes.length),
    variables: normalizeVariables(m.variables, swipes.length),
  };
  if (m.force_avatar) stMsg.force_avatar = m.force_avatar;
  if (m.title) stMsg.title = m.title;
  if (m.gen_started) stMsg.gen_started = m.gen_started;
  if (m.gen_finished) stMsg.gen_finished = m.gen_finished;
  if (m.variables_initialized !== undefined) stMsg.variables_initialized = m.variables_initialized;
  if (m.is_ejs_processed !== undefined) stMsg.is_ejs_processed = m.is_ejs_processed;
  return stMsg;
}

export function serializeSaveToStJsonl({
  chat = [],
  chatVariables = {},
  chatMetadata = {},
  wbState = {},
  userName = '你',
  charName = '斗罗宇宙',
  now = new Date(),
} = {}) {
  const isoNow = now instanceof Date ? now.toISOString() : new Date(now).toISOString();
  const header = buildStExportHeader({ chatVariables, chatMetadata, wbState, userName, charName, isoNow });
  const lines = [JSON.stringify(header)];

  for (const m of Array.isArray(chat) ? chat : []) {
    if (!m || m._isPlaceholder) continue;
    lines.push(JSON.stringify(buildStExportMessage(m, { userName, charName, isoNow })));
  }
  return lines.join('\n') + '\n';
}

/**
 * 分块流式构建 SillyTavern `.jsonl` Blob：
 * 每 `linesPerChunk`（默认 40）层聚合成一小段字符串推入 `Blob` 切片数组，
 * 避免 1000+ 层百兆存档调用 `lines.join('\n')` 在 JS 堆上分配超大连续 UTF-16 字符串导致崩溃。
 */
export function serializeSaveToStJsonlBlob(
  {
    chat = [],
    chatVariables = {},
    chatMetadata = {},
    wbState = {},
    userName = '你',
    charName = '斗罗宇宙',
    now = new Date(),
  } = {},
  { linesPerChunk = 40 } = {}
) {
  const step = Math.max(1, Number(linesPerChunk) || 40);
  const isoNow = now instanceof Date ? now.toISOString() : new Date(now).toISOString();
  const header = buildStExportHeader({ chatVariables, chatMetadata, wbState, userName, charName, isoNow });
  const blobParts = [];
  let buf = [JSON.stringify(header)];

  const list = Array.isArray(chat) ? chat : [];
  for (let i = 0; i < list.length; i++) {
    const m = list[i];
    if (!m || m._isPlaceholder) continue;
    buf.push(JSON.stringify(buildStExportMessage(m, { userName, charName, isoNow })));
    if (buf.length >= step) {
      blobParts.push(buf.join('\n') + '\n');
      buf = [];
    }
  }
  if (buf.length > 0) {
    blobParts.push(buf.join('\n') + '\n');
  }
  return new Blob(blobParts, { type: 'application/x-ndjson;charset=utf-8' });
}

function normalizeImportedMessage(m, { defaultUserName = '你', defaultCharName = '斗罗宇宙' } = {}) {
  const isUser = Boolean(m?.is_user);
  const mes = String(m?.mes ?? '');
  const swipes = Array.isArray(m?.swipes) && m.swipes.length > 0 ? m.swipes.map((s) => String(s ?? '')) : [mes];
  const rawSwipeId = Number(m?.swipe_id ?? 0);
  const swipeId = Number.isInteger(rawSwipeId) && rawSwipeId >= 0 && rawSwipeId < swipes.length ? rawSwipeId : 0;
  const out = {
    name: String(m?.name || (isUser ? defaultUserName : defaultCharName)),
    is_user: isUser,
    is_system: Boolean(m?.is_system),
    mes,
    swipes,
    swipe_id: swipeId,
    variables: normalizeVariables(m?.variables, swipes.length),
    extra: m?.extra && typeof m.extra === 'object' ? { ...m.extra } : {},
  };
  if (m?.send_date) out.send_date = m.send_date;
  if (Array.isArray(m?.swipe_info) && m.swipe_info.length > 0) {
    out.swipe_info = normalizeSwipeInfo(m.swipe_info, swipes.length);
  }
  if (m?.force_avatar) out.force_avatar = m.force_avatar;
  if (m?.title) out.title = m.title;
  if (m?.gen_started) out.gen_started = m.gen_started;
  if (m?.gen_finished) out.gen_finished = m.gen_finished;
  if (m?.variables_initialized !== undefined) out.variables_initialized = m.variables_initialized;
  if (m?.is_ejs_processed !== undefined) out.is_ejs_processed = m.is_ejs_processed;
  return out;
}

export function parseSaveBackup(rawText, { defaultUserName = '你', defaultCharName = '斗罗宇宙' } = {}) {
  const raw = String(rawText || '').trim();
  if (!raw) throw new Error('存档文件为空');

  // 1. 优先尝试整体 JSON 解析（旧版 douluo-save-backup-v1 或单行 JSON）
  let singleObj = null;
  if (raw.startsWith('{')) {
    try {
      singleObj = JSON.parse(raw);
    } catch (_) {
      singleObj = null;
    }
  }

  if (singleObj && typeof singleObj === 'object' && Array.isArray(singleObj.chat)) {
    const meta = singleObj.chatMetadata && typeof singleObj.chatMetadata === 'object' ? { ...singleObj.chatMetadata } : {};
    const vars = {
      ...(meta.variables && typeof meta.variables === 'object' ? meta.variables : {}),
      ...(singleObj.chatVariables && typeof singleObj.chatVariables === 'object' ? singleObj.chatVariables : {}),
    };
    const wbState = (singleObj.wbState && typeof singleObj.wbState === 'object')
      ? singleObj.wbState
      : (meta.douluo_wb_state && typeof meta.douluo_wb_state === 'object' ? meta.douluo_wb_state : null);
    return {
      sourceFormat: 'douluo-json',
      chat: singleObj.chat.map((m) => normalizeImportedMessage(m, { defaultUserName, defaultCharName })),
      chatVariables: vars,
      chatMetadata: meta,
      wbState,
    };
  }

  // 2. SillyTavern 原生 JSONL 游标逐行解析（避免 split + map 产生双倍巨型字符串数组）
  let pos = 0;
  const totalLen = raw.length;
  let isHeaderChecked = false;
  let importedMeta = {};
  let importedVars = {};
  let importedWbState = null;
  const importedChat = [];

  while (pos < totalLen) {
    let nl = raw.indexOf('\n', pos);
    if (nl === -1) nl = totalLen;
    const line = raw.slice(pos, nl).trim();
    pos = nl + 1;
    if (!line) continue;

    const obj = JSON.parse(line);
    if (!isHeaderChecked) {
      isHeaderChecked = true;
      const isHeader = Boolean(
        obj && typeof obj === 'object'
        && (
          'chat_metadata' in obj
          || ('user_name' in obj && 'character_name' in obj && !('mes' in obj))
        )
      );
      if (isHeader) {
        importedMeta = obj.chat_metadata && typeof obj.chat_metadata === 'object'
          ? { ...obj.chat_metadata }
          : {};
        importedVars = importedMeta.variables && typeof importedMeta.variables === 'object'
          ? { ...importedMeta.variables }
          : {};
        importedWbState = importedMeta.douluo_wb_state && typeof importedMeta.douluo_wb_state === 'object'
          ? { ...importedMeta.douluo_wb_state }
          : null;
        continue;
      }
    }
    if (obj && typeof obj === 'object' && ('mes' in obj || Array.isArray(obj.swipes))) {
      importedChat.push(normalizeImportedMessage(obj, { defaultUserName, defaultCharName }));
    }
  }

  if (importedChat.length === 0) {
    throw new Error('文件中未找到有效的聊天楼层数据');
  }

  return {
    sourceFormat: 'sillytavern-jsonl',
    chat: importedChat,
    chatVariables: importedVars,
    chatMetadata: importedMeta,
    wbState: importedWbState,
  };
}
