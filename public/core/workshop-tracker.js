/**
 * 创意工坊（斗罗 / 龙族等）内容识别、标签索引与迁移过滤模块
 * - 供脚本管理器、世界书管理器实时标注「创意工坊」来源标签
 * - 供一键迁移（full-backup.js）在导出与导入时统一剔除创意工坊模组内容，避免掉登录后残留孤儿脚本/世界书
 */

export const WORKSHOP_STATE_KEYS = Object.freeze(['dl_workshop', 'cygf_workshop']);

export const WORKSHOP_BACKUP_BOOKS = new Set([
  '斗罗创意工坊·备份（勿删）',
  '创意工坊·备份（勿删）',
]);

export const WORKSHOP_EXTRA_GLOBAL_KEYS = Object.freeze([
  '斗罗工坊气运',
  '斗罗工坊头像',
]);

const WORKSHOP_LS_PREFIXES = [
  'dl-workshop-',
  'cygf-workshop-',
  'dl_workshop',
  'cygf_workshop',
];

const WORKSHOP_AVATAR_PATH_RE = /(?:^|\/)dl-workshop-avatars(?:\/|$)/i;

export function isWorkshopLocalStorageKey(key) {
  if (!key || typeof key !== 'string') return false;
  return WORKSHOP_LS_PREFIXES.some((p) => key.startsWith(p));
}

export function isWorkshopBackupBookName(name) {
  return WORKSHOP_BACKUP_BOOKS.has(String(name || '').trim());
}

/**
 * 从单个角色卡的 globalVars 中提取所有创意工坊记录，生成 O(1) 查询索引。
 * 返回：
 * - books: Map<bookName, { workId, workTitle, isBackup }>
 * - entries: Map<bookName, Map<number, { workId, workTitle, op, backup }>>
 * - scripts: Map<scriptId, { workId, workTitle, op, name, backup }>
 * - regexes: Map<regexId, { workId, workTitle, op, name, backup }>
 * - workIds: Set<string>
 */
export function collectWorkshopIndexFromGlobalVars(globalVars) {
  const books = new Map();
  const entries = new Map();
  const scripts = new Map();
  const regexes = new Map();
  const workIds = new Set();

  for (const bk of WORKSHOP_BACKUP_BOOKS) {
    books.set(bk, { workId: '__backup__', workTitle: '创意工坊原版备份', isBackup: true });
  }

  if (!globalVars || typeof globalVars !== 'object') {
    return { books, entries, scripts, regexes, workIds };
  }

  for (const stateKey of WORKSHOP_STATE_KEYS) {
    const state = globalVars[stateKey];
    const records = Array.isArray(state?.records) ? state.records : [];
    for (const rec of records) {
      if (!rec || typeof rec !== 'object') continue;
      const workId = String(rec.workId || '');
      const workTitle = String(rec.title || rec.name || workId || '创意工坊作品');
      if (workId) workIds.add(workId);

      if (rec.createdBook && rec.book) {
        books.set(String(rec.book), { workId, workTitle, isBackup: false });
      }

      const items = Array.isArray(rec.items) ? rec.items : [];
      for (const it of items) {
        if (!it || typeof it !== 'object') continue;
        const op = String(it.op || 'add');
        const backup = it.backup ? String(it.backup) : null;
        if (it.kind === 'entry') {
          const bookName = String(it.loc?.book || rec.book || '');
          const uid = it.loc?.uid;
          if (bookName && uid != null && uid !== '') {
            if (!entries.has(bookName)) entries.set(bookName, new Map());
            entries.get(bookName).set(Number(uid), {
              workId,
              workTitle,
              op,
              name: String(it.name || it.target?.name || ''),
              backup,
            });
          }
        } else if (it.kind === 'script') {
          const id = it.loc?.id != null ? String(it.loc.id) : '';
          if (id) {
            scripts.set(id, {
              workId,
              workTitle,
              op,
              name: String(it.name || it.target?.name || ''),
              backup,
            });
          }
        } else if (it.kind === 'regex') {
          const id = it.loc?.id != null ? String(it.loc.id) : '';
          if (id) {
            regexes.set(id, {
              workId,
              workTitle,
              op,
              name: String(it.name || it.target?.name || ''),
              backup,
            });
          }
        }
      }
    }
  }

  return { books, entries, scripts, regexes, workIds };
}

function safeParseJson(raw) {
  if (typeof raw !== 'string') return raw;
  try {
    return JSON.parse(raw);
  } catch (_) {
    return null;
  }
}

function parseBackupEntriesFromCustomBooks(customBooksObj) {
  const backupMap = new Map();
  if (!customBooksObj || typeof customBooksObj !== 'object') return backupMap;
  for (const bkName of WORKSHOP_BACKUP_BOOKS) {
    const list = customBooksObj[bkName];
    if (!Array.isArray(list)) continue;
    for (const entry of list) {
      const m = /^bk-([a-z0-9]+)/i.exec(String(entry?.name || ''));
      if (!m) continue;
      const parsed = safeParseJson(entry?.content);
      if (parsed && parsed.data) {
        backupMap.set(m[1], parsed);
      }
    }
  }
  return backupMap;
}

function filterScriptTrees(trees, scriptMap, backupMap, stats) {
  if (!Array.isArray(trees)) return trees;
  const walk = (list) => {
    const out = [];
    for (const node of list) {
      if (!node || typeof node !== 'object') continue;
      if (node.type === 'folder' && Array.isArray(node.scripts)) {
        const sub = walk(node.scripts);
        if (sub.length > 0) out.push({ ...node, scripts: sub });
        continue;
      }
      const info = node.id != null ? scriptMap.get(String(node.id)) : null;
      if (info) {
        if (info.op === 'add') {
          stats.scripts += 1;
          continue;
        }
        // replace / disable：若备份书里有原版则还原，否则保留原节点避免误删内置脚本
        const bk = info.backup ? backupMap.get(info.backup) : null;
        if (bk && bk.kind === 'script' && bk.data) {
          out.push(bk.data);
          stats.scripts += 1;
          continue;
        }
      }
      out.push(node);
    }
    return out;
  };
  return walk(trees);
}

function stripWorkshopSavesFromList(rawList) {
  if (!Array.isArray(rawList)) return { list: rawList, removed: 0 };
  let removed = 0;
  const list = rawList.filter((item) => {
    if (item && typeof item === 'object' && item.来源 && item.来源.作品 != null) {
      removed += 1;
      return false;
    }
    return true;
  });
  return { list, removed };
}

/**
 * 清洗一键迁移快照（kv / ls / idb），剔除所有创意工坊模组数据（导入记录、备份书、工坊脚本/世界书/正则/头像/气运/存档）。
 * 导出和导入两边都会调用，确保旧版迁移包也不会把创意工坊孤儿数据带进新环境。
 */
export function stripWorkshopDataFromBackup({ kv = {}, ls = {}, idb = {} } = {}) {
  const stats = {
    books: 0,
    entries: 0,
    scripts: 0,
    regexes: 0,
    images: 0,
    lsKeys: 0,
    saves: 0,
  };

  // 1. 清理 localStorage 中的创意工坊键及工坊开局存档备份
  for (const k of Object.keys(ls)) {
    if (isWorkshopLocalStorageKey(k)) {
      delete ls[k];
      stats.lsKeys += 1;
      continue;
    }
    if (k === 'dl-saves-backup:v1' && typeof ls[k] === 'string') {
      const parsed = safeParseJson(ls[k]);
      if (Array.isArray(parsed)) {
        const { list, removed } = stripWorkshopSavesFromList(parsed);
        if (removed > 0) {
          ls[k] = JSON.stringify(list);
          stats.saves += removed;
        }
      }
    }
  }

  // 2. 发现所有命名空间前缀（默认 "" 以及每个 "card_<id>:"）
  const namespaces = new Set(['']);
  for (const k of Object.keys(kv)) {
    const idx = k.indexOf('dl_app_');
    if (idx > 0) namespaces.add(k.slice(0, idx));
  }

  const allRemovedBookNames = new Set(WORKSHOP_BACKUP_BOOKS);
  const allWsScripts = new Map();
  const allWsRegexes = new Map();

  for (const ns of namespaces) {
    const gvKey = `${ns}dl_app_global_vars`;
    const customBooksKey = `${ns}dl_app_custom_worldbooks`;
    const scriptsKey = `${ns}dl_app_script_trees_v2`;
    const regexKey = `${ns}dl_app_tavern_regexes_v2`;
    const primaryExtraKey = `${ns}dl_app_primary_wb_extra`;
    const primaryOverrideKey = `${ns}dl_app_primary_wb_overrides`;
    const charBindKey = `${ns}dl_app_char_wb_binding`;

    const gvRaw = kv[gvKey];
    const gvWasString = typeof gvRaw === 'string';
    const gv = safeParseJson(gvRaw);
    const wsIndex = collectWorkshopIndexFromGlobalVars(gv);
    for (const [k, v] of wsIndex.scripts.entries()) allWsScripts.set(k, v);
    for (const [k, v] of wsIndex.regexes.entries()) allWsRegexes.set(k, v);

    // 解析备份书用于还原被工坊替换/停用的原版脚本或正则
    const cbRaw = kv[customBooksKey];
    const cbWasString = typeof cbRaw === 'string';
    const customBooks = safeParseJson(cbRaw);
    const backupMap = parseBackupEntriesFromCustomBooks(customBooks);

    // 2a. 清理 globalVars 中的工坊记录、气运、头像与工坊开局存档
    if (gv && typeof gv === 'object') {
      let gvChanged = false;
      for (const sk of WORKSHOP_STATE_KEYS) {
        if (Object.prototype.hasOwnProperty.call(gv, sk)) {
          delete gv[sk];
          gvChanged = true;
        }
      }
      for (const ek of WORKSHOP_EXTRA_GLOBAL_KEYS) {
        if (Object.prototype.hasOwnProperty.call(gv, ek)) {
          delete gv[ek];
          gvChanged = true;
        }
      }
      if (Array.isArray(gv['斗罗存档'])) {
        const { list, removed } = stripWorkshopSavesFromList(gv['斗罗存档']);
        if (removed > 0) {
          gv['斗罗存档'] = list;
          stats.saves += removed;
          gvChanged = true;
        }
      }
      if (gvChanged) {
        kv[gvKey] = gvWasString ? JSON.stringify(gv) : gv;
      }
    }

    // 2b. 清理自定义世界书（工坊独立书 + 备份书 + 其余自定义书中的工坊条目）
    const removedBooksInNs = new Set(WORKSHOP_BACKUP_BOOKS);
    for (const [bName] of wsIndex.books.entries()) {
      removedBooksInNs.add(bName);
      allRemovedBookNames.add(bName);
    }

    if (customBooks && typeof customBooks === 'object') {
      let cbChanged = false;
      for (const bName of Object.keys(customBooks)) {
        if (removedBooksInNs.has(bName)) {
          delete customBooks[bName];
          stats.books += 1;
          cbChanged = true;
          continue;
        }
        const entryMap = wsIndex.entries.get(bName);
        if (entryMap && Array.isArray(customBooks[bName])) {
          const beforeLen = customBooks[bName].length;
          customBooks[bName] = customBooks[bName].filter((e) => {
            const info = entryMap.get(Number(e?.uid));
            if (info && info.op === 'add') return false;
            return true;
          });
          const diff = beforeLen - customBooks[bName].length;
          if (diff > 0) {
            stats.entries += diff;
            cbChanged = true;
          }
        }
      }
      if (cbChanged) {
        kv[customBooksKey] = cbWasString ? JSON.stringify(customBooks) : customBooks;
      }
    }

    // 2c. 清理主世界书追加条目（primary_wb_extra）与覆盖项（primary_wb_overrides）
    if (wsIndex.entries.size > 0) {
      const addedUids = new Set();
      const modUids = new Set();
      for (const [bName, eMap] of wsIndex.entries.entries()) {
        if (removedBooksInNs.has(bName)) continue;
        for (const [uid, info] of eMap.entries()) {
          if (info.op === 'add') addedUids.add(Number(uid));
          else modUids.add(Number(uid));
        }
      }
      if (addedUids.size > 0 && kv[primaryExtraKey] != null) {
        const peRaw = kv[primaryExtraKey];
        const peWasStr = typeof peRaw === 'string';
        const pe = safeParseJson(peRaw);
        if (Array.isArray(pe)) {
          const next = pe.filter((e) => !addedUids.has(Number(e?.uid)));
          if (next.length !== pe.length) {
            stats.entries += pe.length - next.length;
            kv[primaryExtraKey] = peWasStr ? JSON.stringify(next) : next;
          }
        }
      }
      if (modUids.size > 0 && kv[primaryOverrideKey] != null) {
        const poRaw = kv[primaryOverrideKey];
        const poWasStr = typeof poRaw === 'string';
        const po = safeParseJson(poRaw);
        if (po && typeof po === 'object') {
          let changed = false;
          for (const uid of modUids) {
            if (Object.prototype.hasOwnProperty.call(po, String(uid))) {
              delete po[String(uid)];
              stats.entries += 1;
              changed = true;
            }
          }
          if (changed) {
            kv[primaryOverrideKey] = poWasStr ? JSON.stringify(po) : po;
          }
        }
      }
    }

    // 2d. 清理角色世界书附加绑定中的已删工坊书
    if (kv[charBindKey] != null) {
      const cbBindRaw = kv[charBindKey];
      const cbBindStr = typeof cbBindRaw === 'string';
      const cbBind = safeParseJson(cbBindRaw);
      if (cbBind && Array.isArray(cbBind.additional)) {
        const nextAdd = cbBind.additional.filter((n) => !removedBooksInNs.has(String(n)));
        if (nextAdd.length !== cbBind.additional.length) {
          cbBind.additional = nextAdd;
          kv[charBindKey] = cbBindStr ? JSON.stringify(cbBind) : cbBind;
        }
      }
    }

    // 2e. 清理工坊脚本（scriptTrees）
    if (wsIndex.scripts.size > 0 && kv[scriptsKey] != null) {
      const scRaw = kv[scriptsKey];
      const scWasStr = typeof scRaw === 'string';
      const sc = safeParseJson(scRaw);
      if (Array.isArray(sc)) {
        const prevScripts = stats.scripts;
        const next = filterScriptTrees(sc, wsIndex.scripts, backupMap, stats);
        if (stats.scripts !== prevScripts) {
          kv[scriptsKey] = scWasStr ? JSON.stringify(next) : next;
        }
      }
    }

    // 2f. 清理工坊正则（tavern_regexes）
    if (wsIndex.regexes.size > 0 && kv[regexKey] != null) {
      const rxRaw = kv[regexKey];
      const rxWasStr = typeof rxRaw === 'string';
      const rx = safeParseJson(rxRaw);
      if (Array.isArray(rx)) {
        let changed = false;
        const next = [];
        for (const r of rx) {
          const info = r?.id != null ? wsIndex.regexes.get(String(r.id)) : null;
          if (info) {
            if (info.op === 'add') {
              stats.regexes += 1;
              changed = true;
              continue;
            }
            const bk = info.backup ? backupMap.get(info.backup) : null;
            if (bk && bk.kind === 'regex' && bk.data) {
              next.push(bk.data);
              stats.regexes += 1;
              changed = true;
              continue;
            }
          }
          next.push(r);
        }
        if (changed) {
          kv[regexKey] = rxWasStr ? JSON.stringify(next) : next;
        }
      }
    }
  }

  // 2g. 兜底清理被用户手动移入全局脚本/全局正则表的创意工坊条目
  if (allWsScripts.size > 0 && kv.dl_app_global_script_trees_v1 != null) {
    const gScRaw = kv.dl_app_global_script_trees_v1;
    const gScWasStr = typeof gScRaw === 'string';
    const gSc = safeParseJson(gScRaw);
    if (Array.isArray(gSc)) {
      const prevScripts = stats.scripts;
      const next = filterScriptTrees(gSc, allWsScripts, new Map(), stats);
      if (stats.scripts !== prevScripts) {
        kv.dl_app_global_script_trees_v1 = gScWasStr ? JSON.stringify(next) : next;
      }
    }
  }
  if (allWsRegexes.size > 0 && kv.dl_app_global_tavern_regexes_v1 != null) {
    const gRxRaw = kv.dl_app_global_tavern_regexes_v1;
    const gRxWasStr = typeof gRxRaw === 'string';
    const gRx = safeParseJson(gRxRaw);
    if (Array.isArray(gRx)) {
      const next = gRx.filter((r) => {
        const info = r?.id != null ? allWsRegexes.get(String(r.id)) : null;
        if (info && info.op === 'add') {
          stats.regexes += 1;
          return false;
        }
        return true;
      });
      if (next.length !== gRx.length) {
        kv.dl_app_global_tavern_regexes_v1 = gRxWasStr ? JSON.stringify(next) : next;
      }
    }
  }

  // 3. 清理全局世界书绑定中的已删工坊书
  if (kv.dl_app_global_wb_binding != null) {
    const gbRaw = kv.dl_app_global_wb_binding;
    const gbStr = typeof gbRaw === 'string';
    const gb = safeParseJson(gbRaw);
    if (Array.isArray(gb)) {
      const next = gb.filter((n) => !allRemovedBookNames.has(String(n)));
      if (next.length !== gb.length) {
        kv.dl_app_global_wb_binding = gbStr ? JSON.stringify(next) : next;
      }
    }
  }

  // 4. 清理 dl_local_images_v1 中的创意工坊头像文件（dl-workshop-avatars/*）
  const imgDb = idb?.dl_local_images_v1;
  if (imgDb?.stores && typeof imgDb.stores === 'object') {
    for (const store of Object.values(imgDb.stores)) {
      if (!Array.isArray(store?.records)) continue;
      const before = store.records.length;
      store.records = store.records.filter((rec) => {
        const keyStr = String(
          rec?.k ?? rec?.key ?? rec?.v?.path ?? rec?.v?.name ?? rec?.v?.id
          ?? rec?.value?.path ?? rec?.value?.name ?? rec?.value?.id ?? ''
        );
        return !WORKSHOP_AVATAR_PATH_RE.test(keyStr);
      });
      const diff = before - store.records.length;
      if (diff > 0) {
        stats.images += diff;
        if (typeof imgDb.recordCount === 'number') {
          imgDb.recordCount = Math.max(0, imgDb.recordCount - diff);
        }
      }
    }
  }

  return stats;
}
