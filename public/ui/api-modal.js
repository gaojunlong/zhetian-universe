import { platform } from '../core/platform.js?v=1.0.2';
import { kvStore } from '../core/storage-idb.js?v=1.0.2';
import { downgradeChunkedSavesForLegacyAsync } from '../core/chat-cold-store.js?v=1.0.2';
import { buildFullBackupPayload, restoreFullBackupPayload, serializeBackupPayloadToBlob } from '../core/full-backup.js?v=1.0.2';
/**
 * API 与 MVU 设置弹窗模块（解耦自 app.js）
 * 包含主/副模型配置、预设采样同步、可滑动可搜索模型下拉选择器与手动 MVU 重新解析。
 */

const API_PROFILES_KEY = 'dl_app_api_profiles_v1';
export const READING_PREFS_KEY = 'dl_app_reading_prefs_v1';

export const DEFAULT_READING_PREFS = Object.freeze({
  fontSize: 15,
  lineHeight: 1.8,
  fontFamily: 'system',
  firstLineIndent: true,
  powerSaveMode: false,
});

const FONT_FAMILY_MAP = {
  system: 'inherit',
  serif: '"Noto Serif SC", "Source Han Serif SC", "Songti SC", "STSong", "SimSun", serif',
  kai: '"Kaiti SC", "STKaiti", "KaiTi", "FangSong", serif',
  hei: '"HarmonyOS Sans SC", "MiSans", "PingFang SC", "Noto Sans SC", "Microsoft YaHei", sans-serif',
  mono: '"JetBrains Mono", "Cascadia Mono", "Consolas", monospace',
};

export function loadReadingPrefs(storage = (typeof localStorage !== 'undefined' ? localStorage : null)) {
  try {
    const raw = storage ? JSON.parse(storage.getItem(READING_PREFS_KEY) || '{}') : {};
    const fontSize = Math.min(24, Math.max(12, Number(raw.fontSize) || DEFAULT_READING_PREFS.fontSize));
    const lineHeight = Math.min(2.4, Math.max(1.3, Number(raw.lineHeight) || DEFAULT_READING_PREFS.lineHeight));
    const fontFamily = Object.prototype.hasOwnProperty.call(FONT_FAMILY_MAP, raw.fontFamily)
      ? raw.fontFamily
      : DEFAULT_READING_PREFS.fontFamily;
    const firstLineIndent = raw.firstLineIndent !== false;
    const powerSaveMode = Boolean(raw.powerSaveMode);
    return { fontSize, lineHeight, fontFamily, firstLineIndent, powerSaveMode };
  } catch (_) {
    return { ...DEFAULT_READING_PREFS };
  }
}

export function isPowerSaveModeEnabled(rootEl = (typeof document !== 'undefined' ? document.documentElement : null)) {
  if (rootEl && rootEl.dataset) {
    return rootEl.dataset.dlPowersave === '1';
  }
  return Boolean(loadReadingPrefs().powerSaveMode);
}

export function applyReadingPrefs(
  prefs = loadReadingPrefs(),
  rootEl = (typeof document !== 'undefined' ? document.documentElement : null)
) {
  const p = {
    fontSize: Math.min(24, Math.max(12, Number(prefs?.fontSize) || DEFAULT_READING_PREFS.fontSize)),
    lineHeight: Math.min(2.4, Math.max(1.3, Number(prefs?.lineHeight) || DEFAULT_READING_PREFS.lineHeight)),
    fontFamily: Object.prototype.hasOwnProperty.call(FONT_FAMILY_MAP, prefs?.fontFamily)
      ? prefs.fontFamily
      : DEFAULT_READING_PREFS.fontFamily,
    firstLineIndent: prefs?.firstLineIndent !== false,
    powerSaveMode: Boolean(prefs?.powerSaveMode),
  };
  let prevPowerSave = null;
  if (rootEl) {
    if (rootEl.dataset) {
      prevPowerSave = rootEl.dataset.dlPowersave === '1';
      if (p.powerSaveMode) rootEl.dataset.dlPowersave = '1';
      else delete rootEl.dataset.dlPowersave;
    } else if (typeof rootEl.setAttribute === 'function' && typeof rootEl.removeAttribute === 'function') {
      prevPowerSave = rootEl.getAttribute?.('data-dl-powersave') === '1';
      if (p.powerSaveMode) rootEl.setAttribute('data-dl-powersave', '1');
      else rootEl.removeAttribute('data-dl-powersave');
    }
  }
  if (rootEl && rootEl.style && typeof rootEl.style.setProperty === 'function') {
    rootEl.style.setProperty('--dl-read-font-size', `${p.fontSize}px`);
    rootEl.style.setProperty('--dl-read-line-height', p.lineHeight.toFixed(2));
    rootEl.style.setProperty('--dl-read-font-family', FONT_FAMILY_MAP[p.fontFamily] || 'inherit');
    const indentVal = p.firstLineIndent ? '2em' : '0';
    rootEl.style.setProperty('--dl-read-indent', indentVal);
    try {
      const doc = rootEl.ownerDocument || (typeof document !== 'undefined' ? document : null);
      doc?.querySelectorAll?.('iframe.dl-th-iframe')?.forEach?.((f) => {
        try {
          const ide = f.contentDocument?.documentElement;
          ide?.style?.setProperty('--dl-read-indent', indentVal);
          if (ide?.dataset) {
            if (p.powerSaveMode) ide.dataset.dlPowersave = '1';
            else delete ide.dataset.dlPowersave;
          }
        } catch (_) {}
      });
      if (typeof document !== 'undefined' && rootEl === document.documentElement) {
        platform.setPowerSaveMode(p.powerSaveMode);
        if (typeof window !== 'undefined') {
          window.__dlSyncShadowPowerState?.();
          if (prevPowerSave !== p.powerSaveMode) {
            window.__dlNotifyPowerSaveChanged?.(p.powerSaveMode);
          }
        }
      }
    } catch (_) {}
  }
  return p;
}

export function saveReadingPrefs(prefs, storage = (typeof localStorage !== 'undefined' ? localStorage : null)) {
  const normalized = applyReadingPrefs(prefs);
  try {
    if (storage) storage.setItem(READING_PREFS_KEY, JSON.stringify(normalized));
  } catch (_) {}
  return normalized;
}

export function setupApiModal({ runtime, presetEngine }) {
  // API 与 MVU 设置弹窗（支持多套连接配置一键切换、预设默认采样参数、模型列表拉取与 MVU 双模式）
  const modal = document.getElementById('api-modal');
  const profileSelect = document.getElementById('cfg-profile-select');

  const loadProfilesState = () => {
    try {
      const raw = JSON.parse(localStorage.getItem(API_PROFILES_KEY) || '{}');
      const profiles = Array.isArray(raw.profiles) ? raw.profiles : [];
      return { activeId: raw.activeId || (profiles[0]?.id || ''), profiles };
    } catch (_) {
      return { activeId: '', profiles: [] };
    }
  };
  const saveProfilesState = (st) => {
    try {
      localStorage.setItem(API_PROFILES_KEY, JSON.stringify(st));
    } catch (_) {}
    runtime.syncConnectionManagerProfiles?.(true);
  };
  const readFormApiConfig = () => ({
    baseUrl: document.getElementById('cfg-base-url').value.trim(),
    apiKey: document.getElementById('cfg-api-key').value.trim(),
    model: document.getElementById('cfg-model').value.trim(),
    stream: document.getElementById('cfg-stream').checked,
    usePresetSampling: document.getElementById('cfg-use-preset-sampling').checked,
    temperature: Number(document.getElementById('cfg-temp').value),
    maxTokens: Number(document.getElementById('cfg-max-tokens').value) || 4096,
    topP: Number(document.getElementById('cfg-top-p').value),
    frequencyPenalty: Number(document.getElementById('cfg-freq-pen').value) || 0,
    presencePenalty: Number(document.getElementById('cfg-pres-pen').value) || 0,
    maxContext: Number(document.getElementById('cfg-max-context').value) || 128000,
  });
  const applyConfigToForm = (cfg) => {
    document.getElementById('cfg-base-url').value = cfg.baseUrl || '';
    document.getElementById('cfg-api-key').value = cfg.apiKey || '';
    document.getElementById('cfg-model').value = cfg.model || '';
    document.getElementById('cfg-stream').checked = cfg.stream !== false;
    document.getElementById('cfg-use-preset-sampling').checked = cfg.usePresetSampling !== false;
  };
  const renderProfileSelect = () => {
    if (!profileSelect) return;
    const st = loadProfilesState();
    profileSelect.innerHTML = '';
    if (!st.profiles.length) {
      const opt = document.createElement('option');
      opt.value = '';
      opt.textContent = '（未命名配置，点“另存为”保存）';
      profileSelect.appendChild(opt);
      return;
    }
    for (const p of st.profiles) {
      const opt = document.createElement('option');
      opt.value = p.id;
      opt.textContent = p.model ? `${p.name} (${p.model})` : p.name;
      if (p.id === st.activeId) opt.selected = true;
      profileSelect.appendChild(opt);
    }
  };
  const switchApiTab = (tabName) => {
    modal.querySelectorAll('[data-api-tab]').forEach((b) => {
      b.classList.toggle('active', b.dataset.apiTab === tabName);
    });
    document.getElementById('api-pane-main')?.classList.toggle('dl-hidden', tabName !== 'main');
    document.getElementById('api-pane-mvu')?.classList.toggle('dl-hidden', tabName !== 'mvu');
    document.getElementById('api-pane-reading')?.classList.toggle('dl-hidden', tabName !== 'reading');
  };
  modal.querySelectorAll('[data-api-tab]').forEach((b) => {
    b.addEventListener('click', () => switchApiTab(b.dataset.apiTab));
  });

  const syncSamplingInputs = () => {
    const usePreset = document.getElementById('cfg-use-preset-sampling').checked;
    const ps = presetEngine.inUsePreset?.settings || {};
    const prName = presetEngine.getLoadedPresetName();
    const badgeEl = document.getElementById('cfg-preset-badge');
    if (badgeEl) {
      badgeEl.textContent = `当前预设：${prName}`;
    }
    const fields = ['cfg-temp', 'cfg-max-tokens', 'cfg-top-p', 'cfg-freq-pen', 'cfg-pres-pen', 'cfg-max-context'];
    fields.forEach((id) => {
      const el = document.getElementById(id);
      if (el) el.disabled = usePreset;
    });
    if (usePreset) {
      document.getElementById('cfg-temp').value = String(ps.temperature ?? 0.8);
      document.getElementById('cfg-max-tokens').value = String(ps.max_completion_tokens ?? 4096);
      document.getElementById('cfg-top-p').value = String(ps.top_p ?? 1);
      document.getElementById('cfg-freq-pen').value = String(ps.frequency_penalty ?? 0);
      document.getElementById('cfg-pres-pen').value = String(ps.presence_penalty ?? 0);
      document.getElementById('cfg-max-context').value = String(ps.max_context ?? 128000);
    } else {
      document.getElementById('cfg-temp').value = String(runtime.apiConfig.temperature ?? ps.temperature ?? 0.8);
      document.getElementById('cfg-max-tokens').value = String(runtime.apiConfig.maxTokens ?? ps.max_completion_tokens ?? 4096);
      document.getElementById('cfg-top-p').value = String(runtime.apiConfig.topP ?? ps.top_p ?? 1);
      document.getElementById('cfg-freq-pen').value = String(runtime.apiConfig.frequencyPenalty ?? ps.frequency_penalty ?? 0);
      document.getElementById('cfg-pres-pen').value = String(runtime.apiConfig.presencePenalty ?? ps.presence_penalty ?? 0);
      document.getElementById('cfg-max-context').value = String(runtime.apiConfig.maxContext ?? ps.max_context ?? 128000);
    }
  };

  const syncMvuFields = () => {
    const isExtra = document.getElementById('mvu-mode').value === '额外模型解析';
    const isCustom = document.getElementById('mvu-source').value === '自定义';
    const box = document.getElementById('mvu-extra-box');
    if (box) box.style.opacity = isExtra ? '1' : '0.55';
    document.getElementById('mvu-custom-fields')?.classList.toggle('dl-hidden', !isCustom);
  };

  const refreshKeepAliveUI = () => {
    const box = document.getElementById('cfg-keepalive-box');
    if (!box) return;
    if (!platform.supportsKeepAlive()) {
      box.classList.add('dl-hidden');
      return;
    }
    box.classList.remove('dl-hidden');
    const st = platform.getKeepAliveStatus();
    const kaChk = document.getElementById('cfg-keepalive-enabled');
    const flChk = document.getElementById('cfg-floating-enabled');
    const btnOverlay = document.getElementById('btn-req-overlay-perm');
    const btnNotif = document.getElementById('btn-req-notif-perm');
    const hint = document.getElementById('cfg-keepalive-perm-hint');
    if (kaChk) kaChk.checked = st.keepAliveEnabled !== false;
    if (flChk) flChk.checked = st.floatingEnabled !== false;
    if (btnOverlay) btnOverlay.classList.toggle('dl-hidden', Boolean(st.hasOverlayPermission));
    if (btnNotif) btnNotif.classList.toggle('dl-hidden', Boolean(st.hasNotificationPermission));
    if (hint) {
      const ovTxt = st.hasOverlayPermission ? '悬浮窗已授权' : '悬浮窗未授权';
      const nfTxt = st.hasNotificationPermission ? '通知已授权' : '通知未授权';
      hint.textContent = `${ovTxt} · ${nfTxt}`;
    }
  };

  const syncKeepAliveToNative = () => {
    if (!platform.supportsKeepAlive()) return;
    const ka = Boolean(document.getElementById('cfg-keepalive-enabled')?.checked);
    const fl = Boolean(document.getElementById('cfg-floating-enabled')?.checked);
    platform.setKeepAliveOptions(ka, fl);
    refreshKeepAliveUI();
    refreshOtaUI();
  };

  document.getElementById('cfg-keepalive-enabled')?.addEventListener('change', syncKeepAliveToNative);
  document.getElementById('cfg-floating-enabled')?.addEventListener('change', () => {
    syncKeepAliveToNative();
    const fl = Boolean(document.getElementById('cfg-floating-enabled')?.checked);
    if (fl && platform.supportsKeepAlive()) {
      const st = platform.getKeepAliveStatus();
      if (!st.hasOverlayPermission) {
        window.toastr?.info('请点击下方“开启悬浮窗权限”授予显示在上层权限');
      }
    }
  });
  document.getElementById('btn-req-overlay-perm')?.addEventListener('click', () => {
    platform.requestOverlayPermission();
  });
  document.getElementById('btn-req-notif-perm')?.addEventListener('click', () => {
    platform.requestNotificationPermission();
  });
  let lastOtaCheck = null;
  let otaCheckSilent = false;
  let lastOtaCheckOkAt = 0;
  let otaStartupRetried = false;
  let otaLastCheckFailed = false;
  const OTA_DISMISS_KEY = 'dl_ota_prompt_dismissed';
  const formatBytesShort = (bytes) => {
    const b = Number(bytes || 0);
    if (b <= 0) return '';
    return b >= 1024 * 1024 ? `${(b / 1024 / 1024).toFixed(2)} MB` : `${Math.max(1, Math.round(b / 1024))} KB`;
  };
  const refreshOtaUI = () => {
    const box = document.getElementById('cfg-ota-box');
    if (!box) return;
    if (!platform.supportsOta()) {
      box.classList.add('dl-hidden');
      return;
    }
    box.classList.remove('dl-hidden');
    const st = platform.getOtaStatus();
    const urlInput = document.getElementById('cfg-ota-url');
    const badge = document.getElementById('cfg-ota-ver-badge');
    const resetBtn = document.getElementById('btn-ota-reset');
    if (urlInput && !urlInput.dataset.dirty) urlInput.value = st.baseUrl || 'https://gaojunlong.github.io/zhetian-universe/ota/';
    if (badge) {
      badge.textContent = st.usingOta
        ? `底包 v${st.builtinVersion} · 热更 v${st.otaVersion || st.builtinVersion}`
        : `当前：底包 v${st.builtinVersion}`;
    }
    if (resetBtn) resetBtn.classList.toggle('dl-hidden', !st.usingOta);
  };

  document.getElementById('cfg-ota-url')?.addEventListener('input', (e) => {
    e.target.dataset.dirty = '1';
  });

  document.getElementById('btn-ota-check')?.addEventListener('click', () => {
    if (!platform.canCheckOta()) return;
    const urlInput = document.getElementById('cfg-ota-url');
    const statusEl = document.getElementById('cfg-ota-status');
    const applyBtn = document.getElementById('btn-ota-apply');
    const apkBtn = document.getElementById('btn-ota-apk');
    if (urlInput) {
      const saved = platform.setOtaBaseUrl(urlInput.value);
      if (saved) urlInput.value = saved;
      delete urlInput.dataset.dirty;
    }
    if (applyBtn) applyBtn.classList.add('dl-hidden');
    if (apkBtn) apkBtn.classList.add('dl-hidden');
    otaCheckSilent = false;
    if (statusEl) statusEl.textContent = '正在连接服务器检查更新…';
    platform.checkOtaUpdate();
  });

  const flushAllBeforeReload = async () => {
    try { runtime?.flushExtensionSettings?.(); } catch (_) {}
    try { await presetEngine?.flushPendingInUse?.(); } catch (_) {}
    try { await runtime?.flushChatSave?.(); } catch (_) {}
    try { await kvStore?.flush?.(); } catch (_) {}
  };

  const triggerWebOtaApply = async () => {
    const statusEls = [document.getElementById('cfg-ota-status'), document.getElementById('ota-prompt-status')].filter(Boolean);
    const applyBtns = [document.getElementById('btn-ota-apply'), document.getElementById('btn-ota-prompt-apply')].filter(Boolean);
    if (!platform.canApplyOta()) {
      window.toastr?.error?.('当前客户端不支持原生热更新');
      return;
    }
    if (!lastOtaCheck?.webBundleUrl) {
      window.toastr?.warning?.('请先点击「检查更新」获取最新热更新包');
      return;
    }
    for (const b of applyBtns) {
      b.disabled = true;
      b.textContent = '正在保存数据…';
    }
    await flushAllBeforeReload();
    for (const b of applyBtns) {
      b.textContent = '下载中 0%…';
    }
    for (const s of statusEls) s.textContent = `正在连接服务器下载 v${lastOtaCheck.webVersion} 热更新包…`;
    window.toastr?.info?.(`开始下载 v${lastOtaCheck.webVersion} 热更新包…`);
    try {
      platform.applyWebOtaUpdate(
        lastOtaCheck.webBundleUrl,
        lastOtaCheck.webBundleSha256,
        lastOtaCheck.webVersion,
        lastOtaCheck.webBuild
      );
    } catch (err) {
      for (const b of applyBtns) {
        b.disabled = false;
        b.textContent = '立即热更新';
      }
      const msg = err?.message || String(err);
      for (const s of statusEls) s.textContent = `触发热更新失败：${msg}`;
      window.toastr?.error?.(`触发热更新失败：${msg}`);
    }
  };

  document.getElementById('btn-ota-apply')?.addEventListener('click', triggerWebOtaApply);
  document.getElementById('btn-ota-prompt-apply')?.addEventListener('click', triggerWebOtaApply);

  const closeOtaPrompt = (remember = false) => {
    document.getElementById('ota-update-prompt-modal')?.classList.add('dl-hidden');
    if (remember && lastOtaCheck) {
      try {
        const key = `${lastOtaCheck.webVersion || ''}:${lastOtaCheck.webBuild || ''}:${lastOtaCheck.apkVersionCode || ''}`;
        sessionStorage.setItem(OTA_DISMISS_KEY, key);
      } catch (_) {}
    }
  };
  document.getElementById('btn-ota-prompt-later')?.addEventListener('click', () => closeOtaPrompt(true));
  document.getElementById('btn-ota-prompt-close')?.addEventListener('click', () => closeOtaPrompt(true));
  document.getElementById('ota-update-prompt-modal')?.addEventListener('click', (e) => {
    if (e.target === e.currentTarget) closeOtaPrompt(true);
  });
  document.getElementById('btn-ota-prompt-apk')?.addEventListener('click', () => {
    if (lastOtaCheck?.apkUrl) platform.openExternalUrl(lastOtaCheck.apkUrl);
  });

  const openOtaPromptModal = (payload) => {
    const modal = document.getElementById('ota-update-prompt-modal');
    if (!modal) return;
    const key = `${payload.webVersion || ''}:${payload.webBuild || ''}:${payload.apkVersionCode || ''}`;
    try {
      if (sessionStorage.getItem(OTA_DISMISS_KEY) === key) return;
    } catch (_) {}
    const verEl = document.getElementById('ota-prompt-ver');
    const metaEl = document.getElementById('ota-prompt-meta');
    const notesEl = document.getElementById('ota-prompt-notes');
    const statusEl = document.getElementById('ota-prompt-status');
    const applyBtn = document.getElementById('btn-ota-prompt-apply');
    const apkBtn = document.getElementById('btn-ota-prompt-apk');
    const preferApkFirst = Boolean(payload.hasApkUpdate);
    const showWebApply = Boolean(payload.hasWebUpdate && !preferApkFirst);
    const nextVer = preferApkFirst
      ? (payload.apkVersionName || String(payload.apkVersionCode || ''))
      : (payload.hasWebUpdate ? payload.webVersion : (payload.apkVersionName || String(payload.apkVersionCode || '')));
    if (verEl) verEl.textContent = nextVer ? `v${nextVer}` : '新版';
    const sz = formatBytesShort(payload.webBundleSize);
    if (metaEl) {
      metaEl.textContent = preferApkFirst
        ? '检测到新版整包底包，请先下载覆盖安装（保留全部存档），安装后启动即可继续热更新至最新版本。'
        : (showWebApply
          ? `检测到轻量热更新包${sz ? `（${sz}）` : ''}，无需重装 APK，几秒即可生效。`
          : '检测到新版安卓安装包，建议下载覆盖安装（保留全部存档）。');
    }
    if (notesEl) notesEl.textContent = payload.notes || '包含体验优化与问题修复。';
    if (statusEl) statusEl.textContent = '';
    if (applyBtn) {
      applyBtn.disabled = false;
      applyBtn.textContent = '立即热更新';
      applyBtn.classList.toggle('dl-hidden', !showWebApply);
    }
    if (apkBtn) apkBtn.classList.toggle('dl-hidden', !payload.hasApkUpdate);
    modal.classList.remove('dl-hidden');
  };

  document.getElementById('btn-ota-apk')?.addEventListener('click', () => {
    if (lastOtaCheck?.apkUrl) {
      platform.openExternalUrl(lastOtaCheck.apkUrl);
    }
  });

  document.getElementById('btn-ota-reset')?.addEventListener('click', async () => {
    const allChatKeys = (typeof kvStore?.keys === 'function' ? kvStore.keys() : [])
      .filter((k) => /(?:^|:)dl_app_chat:/.test(String(k || '')));
    let maxSavedFloors = Array.isArray(runtime?.chat) ? runtime.chat.length : 0;
    for (const k of allChatKeys) {
      const f = Number(kvStore?.getChatSummary?.(k)?.totalFloors || 0);
      if (f > maxSavedFloors) maxSavedFloors = f;
    }
    const msg = maxSavedFloors > 300
      ? `检测到当前存在 ${maxSavedFloors} 层长篇存档。APK 内置旧版未搭载千层分片引擎，回退前系统虽会自动将存档转换回旧版格式，但超大存档在旧版可能加载缓慢，强烈建议先在下方导出「一键全量备份」。确定继续恢复内置版本吗？`
      : '确定清除已下载的热更新并恢复 APK 内置版本吗？（系统将自动把分片存档转换为旧版兼容格式以保护进度）';
    if (!window.confirm(msg)) return;

    const statusEl = document.getElementById('cfg-ota-status');
    const resetBtn = document.getElementById('btn-ota-reset');
    try {
      if (resetBtn) resetBtn.disabled = true;
      if (statusEl) statusEl.textContent = '正在转换并保存存档以兼容 APK 内置版本…';
      await flushAllBeforeReload();
      await downgradeChunkedSavesForLegacyAsync(kvStore, { activeRuntime: runtime });
      await flushAllBeforeReload();
      platform.resetOtaToBuiltin();
    } catch (err) {
      if (resetBtn) resetBtn.disabled = false;
      window.toastr?.error?.(`回退前转换存档失败，已中止回退以保护数据：${err?.message || err}`);
    }
  });

  window.__dlOnOtaEvent = (payload) => {
    const statusEl = document.getElementById('cfg-ota-status');
    const promptStatusEl = document.getElementById('ota-prompt-status');
    const statusEls = [statusEl, promptStatusEl].filter(Boolean);
    const applyBtn = document.getElementById('btn-ota-apply');
    const promptApplyBtn = document.getElementById('btn-ota-prompt-apply');
    const applyBtns = [applyBtn, promptApplyBtn].filter(Boolean);
    const apkBtn = document.getElementById('btn-ota-apk');
    if (!payload) return;
    if (payload.event === 'check') {
      const wasSilent = otaCheckSilent;
      otaCheckSilent = false;
      if (!payload.ok) {
        otaLastCheckFailed = true;
        if (wasSilent && !otaStartupRetried && platform.canCheckOta()) {
          otaStartupRetried = true;
          setTimeout(() => {
            try { otaCheckSilent = true; platform.checkOtaUpdate(); } catch (_) {}
          }, 5000);
        }
        if (/HTTP\s*404/i.test(String(payload.error || ''))) {
          if (!wasSilent) {
            if (statusEl) statusEl.textContent = '当前已是最新版本（暂无待发布更新）';
            window.toastr?.success?.('当前已是最新版本');
          }
          return;
        }
        if (!wasSilent) {
          if (statusEl) statusEl.textContent = `检查失败：${payload.error || '无法连接更新源'}`;
          window.toastr?.error?.(payload.error || '检查更新失败');
        }
        return;
      }
      otaLastCheckFailed = false;
      lastOtaCheckOkAt = Date.now();
      lastOtaCheck = payload;
      const notes = payload.notes ? `（${payload.notes}）` : '';
      if (payload.hasApkUpdate) {
        if (apkBtn) apkBtn.classList.remove('dl-hidden');
        if (applyBtn) applyBtn.classList.add('dl-hidden');
        if (statusEl) statusEl.textContent = `发现新整包底包 v${payload.apkVersionName || payload.apkVersionCode}${notes}`;
        if (wasSilent) {
          openOtaPromptModal(payload);
        } else {
          window.toastr?.info?.(`请先更新底包至 v${payload.apkVersionName || payload.apkVersionCode}`);
        }
      } else if (payload.hasWebUpdate) {
        if (applyBtn) {
          applyBtn.disabled = false;
          applyBtn.textContent = '立即热更新';
          applyBtn.classList.remove('dl-hidden');
        }
        const sz = formatBytesShort(payload.webBundleSize);
        if (statusEl) statusEl.textContent = `发现新热更版本 v${payload.webVersion}${sz ? ` · ${sz}` : ''}${notes}`;
        if (wasSilent) {
          openOtaPromptModal(payload);
        } else {
          window.toastr?.info?.(`发现新热更版本 v${payload.webVersion}`);
        }
      } else if (!wasSilent) {
        if (statusEl) {
          statusEl.textContent = payload.noManifest
            ? '当前已是最新版本（暂无待发布更新）'
            : `已是最新版本（v${payload.currentWebVersion}）`;
        }
        window.toastr?.success?.('当前已是最新版本');
      }
      refreshOtaUI();
    } else if (payload.event === 'progress') {
      if (payload.stage === 'extract') {
        for (const b of applyBtns) b.textContent = '正在解压安装…';
        for (const s of statusEls) s.textContent = '下载与 SHA-256 校验通过，正在解压并切换资源…';
      } else {
        const pct = Number(payload.percent);
        const loadedTxt = formatBytesShort(payload.loadedBytes) || '0 KB';
        const totalTxt = formatBytesShort(payload.totalBytes);
        for (const b of applyBtns) b.textContent = pct >= 0 ? `下载中 ${pct}%…` : `已下 ${loadedTxt}…`;
        for (const s of statusEls) {
          s.textContent = totalTxt
            ? `正在下载热更新包：${loadedTxt} / ${totalTxt} (${pct}%)`
            : `正在下载热更新包：${loadedTxt}…`;
        }
      }
    } else if (payload.event === 'apply') {
      for (const b of applyBtns) {
        b.disabled = false;
        b.textContent = '立即热更新';
      }
      if (payload.ok) {
        for (const s of statusEls) s.textContent = `热更新 v${payload.webVersion} 已应用，正在刷新页面…`;
        window.toastr?.success?.(`热更新 v${payload.webVersion} 已完成，即将刷新`);
      } else {
        for (const s of statusEls) s.textContent = `热更新失败：${payload.error || '未知错误'}`;
        window.toastr?.error?.(payload.error || '热更新失败');
      }
    }
  };

  // 独立版默认不连接原版咕咕宇宙 OTA，仅在用户手动配置自定义热更新源后才检查更新
  if (platform.canCheckOta() && !window.__dlOtaStartupChecked) {
    window.__dlOtaStartupChecked = true;
    const initOtaSt = platform.getOtaStatus();
    if (initOtaSt?.baseUrl) {
      setTimeout(() => {
        try {
          otaCheckSilent = true;
          platform.checkOtaUpdate();
        } catch (_) {}
      }, 1800);
    }
  }

  platform.onNativeResume(() => {
    refreshKeepAliveUI();
    refreshOtaUI();
    if (platform.canCheckOta()) {
      const now = Date.now();
      if (otaLastCheckFailed || !lastOtaCheckOkAt || (now - lastOtaCheckOkAt > 10 * 60 * 1000)) {
        try {
          otaCheckSilent = true;
          platform.checkOtaUpdate();
        } catch (_) {}
      }
    }
  });

  const syncReadingForm = (p = loadReadingPrefs()) => {
    const sizeEl = document.getElementById('cfg-read-size');
    const sizeVal = document.getElementById('cfg-read-size-val');
    const lhEl = document.getElementById('cfg-read-lh');
    const lhVal = document.getElementById('cfg-read-lh-val');
    const fontEl = document.getElementById('cfg-read-font');
    const indentEl = document.getElementById('cfg-read-indent');
    const psEl = document.getElementById('cfg-read-powersave');
    if (sizeEl) sizeEl.value = String(p.fontSize);
    if (sizeVal) sizeVal.textContent = `${p.fontSize}px`;
    if (lhEl) lhEl.value = String(p.lineHeight);
    if (lhVal) lhVal.textContent = Number(p.lineHeight).toFixed(2);
    if (fontEl) fontEl.value = p.fontFamily;
    if (indentEl) indentEl.checked = p.firstLineIndent !== false;
    if (psEl) psEl.checked = Boolean(p.powerSaveMode);
  };

  const readAndApplyReadingForm = () => {
    const next = saveReadingPrefs({
      fontSize: Number(document.getElementById('cfg-read-size')?.value || DEFAULT_READING_PREFS.fontSize),
      lineHeight: Number(document.getElementById('cfg-read-lh')?.value || DEFAULT_READING_PREFS.lineHeight),
      fontFamily: document.getElementById('cfg-read-font')?.value || DEFAULT_READING_PREFS.fontFamily,
      firstLineIndent: Boolean(document.getElementById('cfg-read-indent')?.checked),
      powerSaveMode: Boolean(document.getElementById('cfg-read-powersave')?.checked),
    });
    syncReadingForm(next);
  };

  ['cfg-read-size', 'cfg-read-lh'].forEach((id) => {
    document.getElementById(id)?.addEventListener('input', readAndApplyReadingForm);
  });
  ['cfg-read-font', 'cfg-read-indent', 'cfg-read-powersave'].forEach((id) => {
    document.getElementById(id)?.addEventListener('change', readAndApplyReadingForm);
  });
  document.getElementById('btn-read-reset')?.addEventListener('click', () => {
    const reset = saveReadingPrefs({ ...DEFAULT_READING_PREFS });
    syncReadingForm(reset);
    window.toastr?.info('已恢复默认阅读排版设置');
  });
  applyReadingPrefs();

  const openModal = () => {
    refreshKeepAliveUI();
    refreshOtaUI();
    syncReadingForm();
    // 首次打开时若已有连接但无已存配置，自动初始化一套“默认配置”
    const st = loadProfilesState();
    if (!st.profiles.length && (runtime.apiConfig.baseUrl || runtime.apiConfig.model)) {
      const id = 'prof_default';
      st.profiles.push({
        id,
        name: '默认配置',
        baseUrl: runtime.apiConfig.baseUrl || '',
        apiKey: runtime.apiConfig.apiKey || '',
        model: runtime.apiConfig.model || '',
        stream: runtime.apiConfig.stream !== false,
        usePresetSampling: runtime.apiConfig.usePresetSampling !== false,
        temperature: runtime.apiConfig.temperature,
        maxTokens: runtime.apiConfig.maxTokens,
        topP: runtime.apiConfig.topP,
        frequencyPenalty: runtime.apiConfig.frequencyPenalty,
        presencePenalty: runtime.apiConfig.presencePenalty,
        maxContext: runtime.apiConfig.maxContext,
      });
      st.activeId = id;
      saveProfilesState(st);
    }
    renderProfileSelect();
    document.getElementById('cfg-base-url').value = runtime.apiConfig.baseUrl || '';
    document.getElementById('cfg-api-key').value = runtime.apiConfig.apiKey || '';
    document.getElementById('cfg-model').value = runtime.apiConfig.model || '';
    document.getElementById('cfg-stream').checked = runtime.apiConfig.stream !== false;
    document.getElementById('cfg-use-preset-sampling').checked =
      runtime.apiConfig.usePresetSampling !== false && presetEngine.options.usePresetSampling !== false;
    syncSamplingInputs();

    const mvu = runtime.getMvuSettings();
    document.getElementById('mvu-mode').value = mvu.更新方式;
    document.getElementById('mvu-auto-req').checked = mvu.额外模型解析配置.启用自动请求 !== false;
    document.getElementById('mvu-source').value = mvu.额外模型解析配置.模型来源;
    document.getElementById('mvu-base-url').value = mvu.额外模型解析配置.api地址 || '';
    document.getElementById('mvu-api-key').value = mvu.额外模型解析配置.密钥 || '';
    document.getElementById('mvu-model').value = mvu.额外模型解析配置.模型名称 || '';
    document.getElementById('mvu-temp').value = String(mvu.额外模型解析配置.温度 ?? 0.2);
    document.getElementById('mvu-max-tokens').value = String(mvu.额外模型解析配置.最大回复token数 ?? 4096);
    syncMvuFields();

    switchApiTab('main');
    modal.classList.remove('dl-hidden');
  };

  document.getElementById('cfg-use-preset-sampling')?.addEventListener('change', syncSamplingInputs);
  document.getElementById('mvu-mode')?.addEventListener('change', syncMvuFields);
  document.getElementById('mvu-source')?.addEventListener('change', syncMvuFields);
  document.getElementById('btn-toggle-key')?.addEventListener('click', () => {
    const inp = document.getElementById('cfg-api-key');
    const btn = document.getElementById('btn-toggle-key');
    if (!inp || !btn) return;
    inp.type = inp.type === 'password' ? 'text' : 'password';
    btn.textContent = inp.type === 'password' ? '显示' : '隐藏';
  });

  const bindFetchModels = (btnId, urlId, keyId, inputId, dropdownId) => {
    const inp = document.getElementById(inputId);
    const dd = document.getElementById(dropdownId);
    const cacheKey = `dl_app_cached_models:${inputId}`;
    let cachedModels = [];
    try {
      const saved = JSON.parse(localStorage.getItem(cacheKey) || '[]');
      if (Array.isArray(saved)) cachedModels = saved.map(String).filter(Boolean);
    } catch (_) {}

    const closeDropdown = () => dd?.classList.add('dl-hidden');

    const renderDropdown = (forceShowAll = false) => {
      if (!inp || !dd) return;
      if (!cachedModels.length) {
        closeDropdown();
        return;
      }
      const rawVal = inp.value.trim();
      const lowerVal = rawVal.toLowerCase();
      // 输入框为空、刚拉取完、或当前值本身已是列表中的完整模型名时，展示全部模型便于切换
      const exactMatch = cachedModels.some((m) => m.toLowerCase() === lowerVal);
      const filtered = (forceShowAll || !lowerVal || exactMatch)
        ? cachedModels
        : cachedModels.filter((m) => m.toLowerCase().includes(lowerVal));

      dd.innerHTML = '';
      if (!filtered.length) {
        const empty = document.createElement('div');
        empty.className = 'dl-model-empty';
        empty.textContent = '无匹配模型，清空输入框可查看全部';
        dd.appendChild(empty);
      } else {
        for (const m of filtered) {
          const item = document.createElement('button');
          item.type = 'button';
          item.className = 'dl-model-option' + (m === rawVal ? ' active' : '');
          item.textContent = m;
          item.addEventListener('click', (ev) => {
            ev.preventDefault();
            ev.stopPropagation();
            inp.value = m;
            closeDropdown();
            inp.dispatchEvent(new Event('change', { bubbles: true }));
          });
          dd.appendChild(item);
        }
      }
      dd.classList.remove('dl-hidden');
    };

    if (inp && dd) {
      inp.addEventListener('focus', () => renderDropdown(false));
      inp.addEventListener('click', () => renderDropdown(false));
      inp.addEventListener('input', () => renderDropdown(false));
      inp.addEventListener('keydown', (ev) => {
        if (ev.key === 'Escape') closeDropdown();
      });
      document.addEventListener('pointerdown', (ev) => {
        if (!dd.classList.contains('dl-hidden') && !inp.parentElement?.contains(ev.target)) {
          closeDropdown();
        }
      });
    }

    document.getElementById(btnId)?.addEventListener('click', async () => {
      const btn = document.getElementById(btnId);
      const orig = btn.textContent;
      btn.textContent = '拉取中…';
      btn.disabled = true;
      try {
        const u = document.getElementById(urlId)?.value.trim() || document.getElementById('cfg-base-url')?.value.trim();
        const k = document.getElementById(keyId)?.value.trim() || document.getElementById('cfg-api-key')?.value.trim();
        const models = await runtime.fetchModelList(u, k);
        cachedModels = Array.isArray(models) ? models.map(String).filter(Boolean) : [];
        try { localStorage.setItem(cacheKey, JSON.stringify(cachedModels)); } catch (_) {}
        renderDropdown(true);
        window.toastr.success(`已拉取 ${cachedModels.length} 个可用模型，点击即可选择`);
      } catch (err) {
        window.toastr.error(err.message || String(err), '拉取模型失败');
      } finally {
        btn.textContent = orig;
        btn.disabled = false;
      }
    });
  };
  bindFetchModels('btn-fetch-models', 'cfg-base-url', 'cfg-api-key', 'cfg-model', 'cfg-model-dropdown');
  bindFetchModels('btn-fetch-mvu-models', 'mvu-base-url', 'mvu-api-key', 'mvu-model', 'mvu-model-dropdown');

  document.getElementById('btn-mvu-reparse')?.addEventListener('click', async () => {
    const btn = document.getElementById('btn-mvu-reparse');
    const orig = btn.textContent;
    btn.textContent = '解析中…';
    btn.disabled = true;
    try {
      const lastAiIdx = [...runtime.chat].map((m, i) => ({ m, i })).reverse().find(({ m }) => !m.is_user && !m._isPlaceholder)?.i;
      if (lastAiIdx == null || lastAiIdx <= 0) {
        window.toastr.warning('当前没有可解析的 AI 剧情楼层');
        return;
      }
      const formMode = document.getElementById('mvu-mode').value;
      runtime.saveMvuSettings({
        更新方式: formMode,
        额外模型解析配置: {
          模型来源: document.getElementById('mvu-source').value,
          api地址: document.getElementById('mvu-base-url').value.trim(),
          密钥: document.getElementById('mvu-api-key').value.trim(),
          模型名称: document.getElementById('mvu-model').value.trim(),
          最大回复token数: Number(document.getElementById('mvu-max-tokens').value) || 4096,
          温度: Number(document.getElementById('mvu-temp').value),
          启用自动请求: document.getElementById('mvu-auto-req').checked,
        },
      });
      const forceExtra = formMode === '额外模型解析';
      const ok = await runtime.runMvuUpdateForMessage(lastAiIdx, { force: true, forceExtra });
      if (ok) {
        window.toastr.success(`第 ${lastAiIdx} 层 MVU 变量解析完成，状态栏已刷新`);
      } else {
        window.toastr.warning('本层未检测到 <UpdateVariable> 内容，可切换为「额外模型解析」后再试');
      }
    } catch (err) {
      window.toastr.error(err.message || String(err), 'MVU 解析失败');
    } finally {
      btn.textContent = orig;
      btn.disabled = false;
    }
  });

  const applyProfileById = (id, { silent = false } = {}) => {
    if (!id) return false;
    const st = loadProfilesState();
    const target = st.profiles.find((p) => p.id === id);
    if (!target) return false;
    st.activeId = target.id;
    saveProfilesState(st);
    applyConfigToForm(target);
    presetEngine.saveOptions({ usePresetSampling: target.usePresetSampling !== false });
    runtime.saveApiConfig({
      baseUrl: target.baseUrl || '',
      apiKey: target.apiKey || '',
      model: target.model || '',
      stream: target.stream !== false,
      usePresetSampling: target.usePresetSampling !== false,
      temperature: target.temperature,
      maxTokens: target.maxTokens || 4096,
      topP: target.topP,
      frequencyPenalty: target.frequencyPenalty || 0,
      presencePenalty: target.presencePenalty || 0,
      maxContext: target.maxContext || 128000,
    });
    syncSamplingInputs();
    renderProfileSelect();
    runtime.syncConnectionManagerProfiles?.(true);
    if (!silent) window.toastr.success(`已切换到配置「${target.name}」`);
    return true;
  };

  // 兼容 SillyTavern Connection Manager 隐藏选择器与模型输入框，供第三方插件切换主 API 配置
  const stConnSelect = document.getElementById('connection_profiles');
  stConnSelect?.addEventListener('change', () => {
    const id = stConnSelect.value;
    if (id) applyProfileById(id, { silent: true });
  });
  const stCustomModelInput = document.getElementById('custom_model_id');
  stCustomModelInput?.addEventListener('change', () => {
    const nextModel = String(stCustomModelInput.value || '').trim();
    if (!nextModel || nextModel === runtime.apiConfig.model) return;
    runtime.saveApiConfig({ ...runtime.apiConfig, model: nextModel });
    const cfgModelEl = document.getElementById('cfg-model');
    if (cfgModelEl) cfgModelEl.value = nextModel;
    runtime.syncConnectionManagerProfiles?.(true);
  });
  runtime.syncConnectionManagerProfiles?.(true);

  profileSelect?.addEventListener('change', () => {
    const id = profileSelect.value;
    if (!id) return;
    const st = loadProfilesState();
    const target = st.profiles.find((p) => p.id === id);
    if (!target) return;
    st.activeId = target.id;
    saveProfilesState(st);
    applyConfigToForm(target);
    presetEngine.saveOptions({ usePresetSampling: target.usePresetSampling !== false });
    runtime.saveApiConfig({
      baseUrl: target.baseUrl || '',
      apiKey: target.apiKey || '',
      model: target.model || '',
      stream: target.stream !== false,
      usePresetSampling: target.usePresetSampling !== false,
      temperature: target.temperature,
      maxTokens: target.maxTokens || 4096,
      topP: target.topP,
      frequencyPenalty: target.frequencyPenalty || 0,
      presencePenalty: target.presencePenalty || 0,
      maxContext: target.maxContext || 128000,
    });
    syncSamplingInputs();
    window.toastr.success(`已切换到配置「${target.name}」`);
  });

  document.getElementById('btn-profile-save')?.addEventListener('click', () => {
    const st = loadProfilesState();
    const cur = st.profiles.find((p) => p.id === profileSelect?.value);
    const data = readFormApiConfig();
    if (!cur) {
      const name = window.prompt('请输入新配置名称：', data.model || '新配置');
      if (!name || !name.trim()) return;
      const id = `prof_${Date.now().toString(36)}`;
      st.profiles.push({ id, name: name.trim(), ...data });
      st.activeId = id;
      saveProfilesState(st);
      renderProfileSelect();
      window.toastr.success(`已保存新配置「${name.trim()}」`);
      return;
    }
    Object.assign(cur, data);
    st.activeId = cur.id;
    saveProfilesState(st);
    renderProfileSelect();
    window.toastr.success(`已更新配置「${cur.name}」`);
  });

  document.getElementById('btn-profile-new')?.addEventListener('click', () => {
    const data = readFormApiConfig();
    const defaultName = data.model ? data.model.slice(0, 24) : `配置 ${loadProfilesState().profiles.length + 1}`;
    const name = window.prompt('请输入新配置名称（如：Gemini主力 / Claude备用）：', defaultName);
    if (!name || !name.trim()) return;
    const st = loadProfilesState();
    const id = `prof_${Date.now().toString(36)}`;
    st.profiles.push({ id, name: name.trim(), ...data });
    st.activeId = id;
    saveProfilesState(st);
    renderProfileSelect();
    window.toastr.success(`已新建配置「${name.trim()}」`);
  });

  document.getElementById('btn-profile-delete')?.addEventListener('click', () => {
    const id = profileSelect?.value;
    if (!id) return;
    const st = loadProfilesState();
    const idx = st.profiles.findIndex((p) => p.id === id);
    if (idx < 0) return;
    const target = st.profiles[idx];
    if (!window.confirm(`确定删除 API 配置「${target.name}」吗？`)) return;
    st.profiles.splice(idx, 1);
    st.activeId = st.profiles[0]?.id || '';
    saveProfilesState(st);
    renderProfileSelect();
    window.toastr.info(`已删除配置「${target.name}」`);
  });

  document.getElementById('btn-api-settings').addEventListener('click', openModal);
  // 整机一键迁移（导出 / 导入全部环境数据 v2：含预设、第三方拓展、本地图片与插件数据库）
  const migStatus = document.getElementById('cfg-migration-status');
  const migFileEl = document.getElementById('full-backup-import-file');
  const migExportBtn = document.getElementById('btn-full-backup-export');
  const migImportBtn = document.getElementById('btn-full-backup-import');
  const migGalleryChk = document.getElementById('cfg-migration-include-gallery');
  const fmtBytes = (n) => (n >= 1024 * 1024 ? `${(n / (1024 * 1024)).toFixed(2)} MB` : `${(n / 1024).toFixed(0)} KB`);

  migExportBtn?.addEventListener('click', async () => {
    if (migExportBtn.disabled) return;
    migExportBtn.disabled = true;
    if (migImportBtn) migImportBtn.disabled = true;
    if (migStatus) migStatus.textContent = '正在扫描并打包全部环境数据（预设、拓展、图片与存档）…';
    try {
      const includeLargeMediaDbs = migGalleryChk ? migGalleryChk.checked : true;
      const payload = await buildFullBackupPayload({
        kvStore,
        appVersion: platform.getAppVersion?.() || '1.7.5',
        includePluginDbs: true,
        includeLargeMediaDbs,
        onProgress: (msg) => { if (migStatus) migStatus.textContent = msg; },
      });
      if (migStatus) migStatus.textContent = '正在生成迁移包文件…';
      const blob = serializeBackupPayloadToBlob(payload);
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      const d = new Date();
      const pad = (n) => String(n).padStart(2, '0');
      const stamp = `${d.getFullYear()}${pad(d.getMonth() + 1)}${pad(d.getDate())}-${pad(d.getHours())}${pad(d.getMinutes())}${pad(d.getSeconds())}`;
      a.href = url;
      a.download = `gugu-migration-v2-${stamp}.json`;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      setTimeout(() => URL.revokeObjectURL(url), 3000);
      const st = payload.stats || {};
      const wsSkipped = st.workshopStripped && (st.workshopStripped.scripts + st.workshopStripped.books + st.workshopStripped.entries + st.workshopStripped.regexes + st.workshopStripped.images) > 0 ? '，已自动跳过创意工坊模组' : '';
      const summary = `已导出全量迁移包（预设 ${st.presetCount || 0}、拓展 ${st.extensionCount || 0}、本地图 ${st.localImageCount || 0}、数据库 ${st.idbDbCount || 0} 个、存档/KV ${st.kvCount || 0}、配置 ${st.lsCount || 0}${wsSkipped}，约 ${fmtBytes(blob.size)}）`;
      if (st.failedDbs?.length) {
        const failList = st.failedDbs.map((f) => f.name).join('、');
        if (migStatus) migStatus.textContent = `${summary}（部分库读取失败：${failList}）`;
        window.toastr?.warning?.(`部分数据库未导出：${failList}`, '迁移提示');
      } else {
        if (migStatus) migStatus.textContent = summary;
        window.toastr?.success?.('全量迁移包导出成功');
      }
    } catch (err) {
      if (migStatus) migStatus.textContent = `导出失败：${err?.message || String(err)}`;
      window.toastr?.error?.(err?.message || String(err), '导出迁移包失败');
    } finally {
      migExportBtn.disabled = false;
      if (migImportBtn) migImportBtn.disabled = false;
    }
  });

  migImportBtn?.addEventListener('click', () => migFileEl?.click());
  migFileEl?.addEventListener('change', async () => {
    const file = migFileEl.files?.[0];
    migFileEl.value = '';
    if (!file) return;
    if (migExportBtn) migExportBtn.disabled = true;
    if (migImportBtn) migImportBtn.disabled = true;
    if (migStatus) migStatus.textContent = `正在读取迁移包（${fmtBytes(file.size)}）…`;
    try {
      const text = await file.text();
      const parsed = JSON.parse(text);
      window.__dlMigrationReloading = true;
      const res = await restoreFullBackupPayload(parsed, {
        kvStore,
        onProgress: (msg) => { if (migStatus) migStatus.textContent = msg; },
      });
      const detail = `预设 ${res.presetCount}、拓展 ${res.extensionCount}、本地图 ${res.localImageCount}、数据库 ${res.idbDbCount} 个、存档/KV ${res.kvCount}、配置 ${res.lsCount}`;
      if (res.failedDbs?.length) {
        const failNames = res.failedDbs.map((f) => `${f.name}(${f.error})`).join('、');
        if (migStatus) migStatus.textContent = `部分数据库导入失败：${failNames}；其余已完成（${detail}），正在重载…`;
        window.toastr?.warning?.(`部分数据库未写入：${failNames}`, '迁移提示');
      } else {
        if (migStatus) migStatus.textContent = `导入完成（${detail}），正在重载…`;
        window.toastr?.success?.(`迁移包导入成功（${detail}），即将自动重载生效`);
      }
      setTimeout(() => location.reload(), 800);
    } catch (err) {
      window.__dlMigrationReloading = false;
      if (migStatus) migStatus.textContent = `导入失败：${err?.message || String(err)}`;
      window.toastr?.error?.(err?.message || String(err), '导入迁移包失败');
      if (migExportBtn) migExportBtn.disabled = false;
      if (migImportBtn) migImportBtn.disabled = false;
    }
  });

  document.getElementById('btn-cfg-close').addEventListener('click', () => modal.classList.add('dl-hidden'));
  document.getElementById('btn-cfg-cancel')?.addEventListener('click', () => modal.classList.add('dl-hidden'));
  document.getElementById('btn-cfg-save').addEventListener('click', () => {
    const usePresetSampling = document.getElementById('cfg-use-preset-sampling').checked;
    presetEngine.saveOptions({ usePresetSampling });
    const savedMain = readFormApiConfig();
    runtime.saveApiConfig(savedMain);
    // 若当前选中了某个配置方案，同步写回该配置方案
    if (profileSelect?.value) {
      const st = loadProfilesState();
      const cur = st.profiles.find((p) => p.id === profileSelect.value);
      if (cur) {
        Object.assign(cur, savedMain);
        st.activeId = cur.id;
        saveProfilesState(st);
        renderProfileSelect();
      }
    }
    runtime.saveMvuSettings({
      更新方式: document.getElementById('mvu-mode').value,
      额外模型解析配置: {
        模型来源: document.getElementById('mvu-source').value,
        api地址: document.getElementById('mvu-base-url').value.trim(),
        密钥: document.getElementById('mvu-api-key').value.trim(),
        模型名称: document.getElementById('mvu-model').value.trim(),
        最大回复token数: Number(document.getElementById('mvu-max-tokens').value) || 4096,
        温度: Number(document.getElementById('mvu-temp').value),
        启用自动请求: document.getElementById('mvu-auto-req').checked,
      },
    });
    modal.classList.add('dl-hidden');
    window.toastr.success(`设置已保存（MVU 模式：${runtime.getMvuSettings().更新方式}）`);
  });

}
