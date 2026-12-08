/**
 * Ny八股去除器 (Ny-bagu-remover v1.0.5+) 宿主兼容与移动端适配层
 * 负责：
 * 1. 自动将内置角色卡、MVU 变量更新块、绘绘预设与柏宝书记忆标签并入 XML 保护白名单（仅首次自动补齐，尊重用户后续手改）
 * 2. 提供拓展设置抽屉一键定位展开能力（供「拓展管理 -> 设置」与顶栏「快捷栏」直达 #nybg_settings_root）
 */

export const NYBAGU_EXT_ID = 'Ny-bagu-remover';

export const NYBAGU_PROTECTED_PROTOCOL_TAGS = [
  'thinking',
  'think',
  'status',
  'summary',
  'UpdateVariable',
  'JSONPatch',
  'JSON_Patch',
  'analysis',
  '审查',
  '核心审查',
  'erii_draft',
  'erii_memo',
  'erii_theater',
  'erii_whisper',
  'erii_outro',
  'erii_companion',
  'meanwhile',
  'scene_card',
  'paper',
  'options',
  'disclaimer',
  'bbs_start',
  'bbs_end',
  'bbs_items',
  'bbs_vars',
];

function parseXmlTagTokens(raw) {
  if (typeof raw !== 'string' || !raw.trim()) return [];
  const seen = new Set();
  const out = [];
  for (const part of raw.split(/[,，、;；\r\n\s]+/)) {
    const cleaned = part.replace(/^[<\s/]+|[>\s/]+$/g, '').trim();
    if (!cleaned || cleaned.includes('=')) continue;
    const key = cleaned.toLowerCase();
    if (!seen.has(key)) {
      seen.add(key);
      out.push(cleaned);
    }
  }
  return out;
}

/**
 * 为已安装/已启用的 Ny八股去除器 补齐结构化协议 XML 保护标签，防止误改 <JSONPatch> / <审查> / <erii_draft> / <options>
 * 同时让 echoFinaleTrim 能越过尾部的 <UpdateVariable> 准确识别 </content> 结尾套话。
 */
export function syncNyBaguProtectedXmlTags(extensionSettings, { saveFn = null, forceCreate = false } = {}) {
  if (!extensionSettings || typeof extensionSettings !== 'object') return false;
  let cfg = extensionSettings[NYBAGU_EXT_ID];
  if (!cfg || typeof cfg !== 'object') {
    if (!forceCreate) return false;
    cfg = {};
    extensionSettings[NYBAGU_EXT_ID] = cfg;
  }
  if (cfg._guguProtocolXmlSyncedV1) return false;

  const currentRaw = typeof cfg.customXmlTags === 'string'
    ? cfg.customXmlTags
    : 'thinking, think, status, summary';
  const existing = parseXmlTagTokens(currentRaw);
  const seenLower = new Set(existing.map((t) => t.toLowerCase()));
  let added = 0;
  for (const tag of NYBAGU_PROTECTED_PROTOCOL_TAGS) {
    const lower = tag.toLowerCase();
    if (!seenLower.has(lower)) {
      seenLower.add(lower);
      existing.push(tag);
      added++;
    }
  }
  cfg.customXmlTags = existing.join(', ');
  if (typeof cfg.protectXml !== 'boolean') {
    cfg.protectXml = true;
  }
  cfg._guguProtocolXmlSyncedV1 = true;

  if (typeof document !== 'undefined') {
    const inputEl = document.getElementById('nybg_custom_xml_tags');
    if (inputEl && inputEl.value !== cfg.customXmlTags) {
      inputEl.value = cfg.customXmlTags;
    }
  }
  if (typeof window !== 'undefined' && typeof window.dispatchEvent === 'function' && typeof CustomEvent === 'function') {
    try {
      window.dispatchEvent(new CustomEvent('nybg-settings-reloaded'));
    } catch (_) {}
  }
  if (added > 0 && typeof saveFn === 'function') {
    try { saveFn(); } catch (_) {}
  }
  return added > 0;
}

export function findExtensionSettingsDrawer({ extId = '', displayName = '' } = {}) {
  if (typeof document === 'undefined') return null;
  const containers = [
    document.getElementById('extensions_settings'),
    document.getElementById('extensions_settings2'),
  ].filter(Boolean);
  if (!containers.length) return null;

  const idLower = String(extId || '').toLowerCase();
  const nameTrim = String(displayName || '').trim().toLowerCase();
  if (/ny[-_]?bagu/i.test(idLower) || nameTrim.includes('八股')) {
    const nyRoot = document.getElementById('nybg_settings_root');
    if (nyRoot) return nyRoot.classList.contains('inline-drawer') ? nyRoot : nyRoot.querySelector('.inline-drawer') || nyRoot;
  }

  for (const host of containers) {
    const drawers = Array.from(host.querySelectorAll('.inline-drawer'));
    for (const d of drawers) {
      const header = d.querySelector(':scope > .inline-drawer-header, .inline-drawer-header');
      const titleText = String(header?.textContent || '').replace(/\s+/g, ' ').trim().toLowerCase();
      const rootId = String(d.id || '').toLowerCase();
      if (
        (nameTrim && titleText && (titleText === nameTrim || titleText.includes(nameTrim) || nameTrim.includes(titleText))) ||
        (idLower && rootId && rootId.includes(idLower.replace(/[^a-z0-9]/g, '')))
      ) {
        return d;
      }
    }
  }
  return null;
}

export function openExtensionSettingsDrawer(targetOrQuery) {
  if (typeof document === 'undefined') return false;
  const modal = document.getElementById('ext-modal');
  if (!modal) return false;

  const drawer = (typeof Element !== 'undefined' && targetOrQuery instanceof Element)
    ? (targetOrQuery.classList.contains('inline-drawer') ? targetOrQuery : targetOrQuery.closest('.inline-drawer') || targetOrQuery)
    : findExtensionSettingsDrawer(typeof targetOrQuery === 'string' ? { extId: targetOrQuery, displayName: targetOrQuery } : (targetOrQuery || {}));

  modal.classList.remove('dl-hidden');
  const settingsTabBtn = modal.querySelector('[data-ext-tab="settings"]');
  if (settingsTabBtn) {
    settingsTabBtn.click();
  } else {
    document.getElementById('ext-pane-list')?.classList.add('dl-hidden');
    document.getElementById('ext-pane-settings')?.classList.remove('dl-hidden');
  }

  if (drawer) {
    const content = drawer.querySelector(':scope > .inline-drawer-content') || drawer.querySelector('.inline-drawer-content');
    if (content && !content.classList.contains('open')) {
      content.classList.add('open');
      drawer.classList.add('open');
      const icon = drawer.querySelector('.inline-drawer-icon');
      if (icon) {
        icon.classList.add('up');
        icon.classList.remove('down');
      }
    }
    setTimeout(() => {
      try { drawer.scrollIntoView({ behavior: 'smooth', block: 'nearest' }); } catch (_) {}
    }, 30);
  }
  return true;
}

export function initNyBaguAppCompat({ runtime, extEngine } = {}) {
  const isNyBaguInstalled = () => {
    const list = extEngine?.list?.() || [];
    return list.some((ext) => /ny[-_]?bagu/i.test(String(ext?.id || '')) || String(ext?.displayName || '').includes('八股'));
  };

  const ensureSynced = (forceCreate = false) => {
    if (!runtime?.extensionSettings) return false;
    return syncNyBaguProtectedXmlTags(runtime.extensionSettings, {
      forceCreate: forceCreate || isNyBaguInstalled(),
      saveFn: () => runtime.saveExtensionSettingsDebounced?.(),
    });
  };

  ensureSynced(false);

  if (typeof window !== 'undefined') {
    window.__dlOpenExtSettingsDrawer = openExtensionSettingsDrawer;
    window.__dlFindExtSettingsDrawer = findExtensionSettingsDrawer;
    window.__dlEnsureNyBaguCompat = () => ensureSynced(true);
  }

  if (typeof document !== 'undefined') {
    const settingsHost = document.getElementById('extensions_settings');
    if (settingsHost && typeof MutationObserver !== 'undefined') {
      const obs = new MutationObserver(() => {
        const nyRoot = document.getElementById('nybg_settings_root');
        if (nyRoot) {
          ensureSynced(true);
          const inputEl = document.getElementById('nybg_custom_xml_tags');
          const savedVal = runtime?.extensionSettings?.[NYBAGU_EXT_ID]?.customXmlTags;
          if (inputEl && typeof savedVal === 'string' && inputEl.value !== savedVal) {
            inputEl.value = savedVal;
          }
        }
      });
      obs.observe(settingsHost, { childList: true });
    }
  }

  return { ensureSynced, openExtensionSettingsDrawer, findExtensionSettingsDrawer };
}
