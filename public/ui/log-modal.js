/**
 * 运行日志查看与导出弹窗（v1.0.6：支持按 10 分钟活跃时间桶浏览、原生后端日志合并与一键导出）
 */

import { logger } from '../core/logger.js?v=1.0.6';

async function copyText(str) {
  try {
    if (navigator.clipboard && typeof navigator.clipboard.writeText === 'function') {
      await navigator.clipboard.writeText(str);
      return true;
    }
  } catch (_) {}
  try {
    const ta = document.createElement('textarea');
    ta.value = str;
    ta.style.position = 'fixed';
    ta.style.opacity = '0';
    document.body.appendChild(ta);
    ta.focus();
    ta.select();
    const ok = document.execCommand('copy');
    document.body.removeChild(ta);
    return ok;
  } catch (_) {
    return false;
  }
}

function downloadTxt(filename, content) {
  const blob = new Blob([content], { type: 'text/plain;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  setTimeout(() => URL.revokeObjectURL(url), 1200);
}

export function setupLogModal({ appVersion = '1.0.6' } = {}) {
  const openBtn = document.getElementById('btn-logs');
  const errDot = document.getElementById('log-err-badge');
  const modal = document.getElementById('log-modal');
  const listEl = document.getElementById('log-list');
  const searchEl = document.getElementById('log-search');
  const statsEl = document.getElementById('log-stats');
  const bucketSelect = document.getElementById('log-bucket-select');
  if (!openBtn || !modal || !listEl) return;

  let activeFilter = 'all';
  let activeBucket = '__live__';
  let nativeLogsCache = [];
  let renderQueued = false;

  const updateBadge = () => {
    if (!errDot) return;
    if (logger.errorCount > 0) {
      errDot.textContent = logger.errorCount > 99 ? '99+' : String(logger.errorCount);
      errDot.classList.remove('dl-hidden');
    } else {
      errDot.classList.add('dl-hidden');
    }
  };

  const refreshBucketSelect = () => {
    if (!bucketSelect) return;
    const prev = activeBucket;
    const buckets = logger.listBuckets();
    bucketSelect.innerHTML = '';

    const optLive = document.createElement('option');
    optLive.value = '__live__';
    optLive.textContent = `当前会话实时 (${logger.entries.length} 条)`;
    bucketSelect.appendChild(optLive);

    const optNative = document.createElement('option');
    optNative.value = '__native__';
    optNative.textContent = `Android 原生后端 (${nativeLogsCache.length} 条)`;
    bucketSelect.appendChild(optNative);

    for (const b of buckets) {
      const opt = document.createElement('option');
      opt.value = b.id;
      const errPart = b.errors > 0 ? ` · ${b.errors}错` : '';
      opt.textContent = `时间桶 ${b.id.replace('_', ' ')} (${b.count}条${errPart})`;
      bucketSelect.appendChild(opt);
    }

    const exists = Array.from(bucketSelect.options).some((o) => o.value === prev);
    activeBucket = exists ? prev : '__live__';
    bucketSelect.value = activeBucket;
  };

  const getCurrentSourceEntries = () => {
    if (activeBucket === '__live__') return logger.entries;
    if (activeBucket === '__native__') {
      return nativeLogsCache.map((n) => ({
        time: n.time || '',
        level: String(n.level || 'info').toLowerCase(),
        text: `[${n.tag || 'Native'}] ${n.text || ''}`,
      }));
    }
    return logger.getBucketEntries(activeBucket);
  };

  const matchesFilter = (entry) => {
    if (activeFilter === 'error') return entry.level === 'error';
    if (activeFilter === 'warn') return entry.level === 'warn' || entry.level === 'error';
    if (activeFilter === 'mvu') return /mvu|zod|stat_data|updatevariable|jsonpatch|变量/i.test(entry.text);
    if (activeFilter === 'audit') return /\[AUDIT:/i.test(entry.text);
    if (activeFilter === 'net') return /api|fetch|http|405|404|500|502|sse|stream|续传|openai|proxy|模型|upstream/i.test(entry.text);
    return true;
  };

  const renderList = () => {
    renderQueued = false;
    updateBadge();
    if (modal.classList.contains('dl-hidden')) return;

    const source = getCurrentSourceEntries();
    const kw = (searchEl?.value || '').trim().toLowerCase();
    const filtered = source.filter((e) => {
      if (!matchesFilter(e)) return false;
      if (kw && !String(e.text || '').toLowerCase().includes(kw)) return false;
      return true;
    });

    if (statsEl) {
      const errNum = source.filter((x) => x.level === 'error').length;
      statsEl.textContent = `显示 ${filtered.length} / 共 ${source.length} 条（错误 ${errNum}）· 点击单条可复制`;
    }

    listEl.innerHTML = '';
    if (!filtered.length) {
      const empty = document.createElement('div');
      empty.className = 'dl-log-empty';
      empty.textContent = '暂无匹配的运行日志';
      listEl.appendChild(empty);
      return;
    }

    const frag = document.createDocumentFragment();
    for (let i = filtered.length - 1; i >= 0; i--) {
      const e = filtered[i];
      const row = document.createElement('div');
      row.className = `dl-log-row dl-log-${e.level}`;

      const meta = document.createElement('div');
      meta.className = 'dl-log-meta';
      const timeSpan = document.createElement('span');
      timeSpan.className = 'dl-log-time';
      timeSpan.textContent = e.time;
      const lvlSpan = document.createElement('span');
      lvlSpan.className = `dl-log-lvl dl-log-lvl-${e.level}`;
      lvlSpan.textContent = String(e.level || 'info').toUpperCase();
      meta.appendChild(timeSpan);
      meta.appendChild(lvlSpan);

      const body = document.createElement('div');
      body.className = 'dl-log-text';
      body.textContent = e.text;

      row.appendChild(meta);
      row.appendChild(body);
      row.addEventListener('click', async () => {
        const ok = await copyText(`[${e.time}] [${String(e.level || 'info').toUpperCase()}] ${e.text}`);
        if (ok) window.toastr?.info?.('已复制该条日志');
      });
      frag.appendChild(row);
    }
    listEl.appendChild(frag);
  };

  const scheduleRender = () => {
    updateBadge();
    if (modal.classList.contains('dl-hidden') || renderQueued) return;
    renderQueued = true;
    requestAnimationFrame(renderList);
  };

  logger.subscribe(scheduleRender);

  openBtn.addEventListener('click', async () => {
    modal.classList.remove('dl-hidden');
    refreshBucketSelect();
    renderList();
    nativeLogsCache = await logger.fetchNativeLogs();
    refreshBucketSelect();
    renderList();
  });

  bucketSelect?.addEventListener('change', () => {
    activeBucket = bucketSelect.value || '__live__';
    renderList();
  });

  document.getElementById('btn-log-close')?.addEventListener('click', () => {
    modal.classList.add('dl-hidden');
  });

  modal.querySelectorAll('[data-log-filter]').forEach((btn) => {
    btn.addEventListener('click', () => {
      activeFilter = btn.dataset.logFilter || 'all';
      modal.querySelectorAll('[data-log-filter]').forEach((b) => {
        b.classList.toggle('active', b === btn);
      });
      renderList();
    });
  });

  searchEl?.addEventListener('input', renderList);

  document.getElementById('btn-log-copy')?.addEventListener('click', async () => {
    const txt = activeBucket === '__live__' || activeBucket === '__native__'
      ? logger.exportText(appVersion, nativeLogsCache)
      : logger.exportBucketText(activeBucket, appVersion, nativeLogsCache);
    const ok = await copyText(txt);
    if (ok) window.toastr?.success?.('已复制日志到剪贴板（已自动脱敏）');
    else window.toastr?.error?.('复制失败，请尝试「导出」');
  });

  document.getElementById('btn-log-export')?.addEventListener('click', async () => {
    nativeLogsCache = await logger.fetchNativeLogs();
    const stamp = new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19);
    if (activeBucket === '__live__' || activeBucket === '__native__') {
      downloadTxt(`douluo-log-session-${stamp}.txt`, logger.exportText(appVersion, nativeLogsCache));
    } else {
      downloadTxt(`douluo-log-${activeBucket}.txt`, logger.exportBucketText(activeBucket, appVersion, nativeLogsCache));
    }
    window.toastr?.success?.('当前日志已导出（已自动脱敏）');
  });

  document.getElementById('btn-log-export-all')?.addEventListener('click', async () => {
    nativeLogsCache = await logger.fetchNativeLogs();
    const stamp = new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19);
    downloadTxt(`douluo-log-all-buckets-${stamp}.txt`, logger.exportAllBucketsText(appVersion, nativeLogsCache));
    window.toastr?.success?.('已导出全部 10 分钟活跃日志桶与原生日志');
  });

  document.getElementById('btn-log-clear')?.addEventListener('click', () => {
    if (window.confirm('是否同时清空历史 10 分钟时间桶日志？（点「取消」仅清空当前会话视图）')) {
      logger.clearAllBuckets();
    } else {
      logger.clear();
    }
    refreshBucketSelect();
    renderList();
    window.toastr?.info?.('日志已清空');
  });

  updateBadge();
}
