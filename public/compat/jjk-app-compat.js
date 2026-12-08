/**
 * 《咒术回战》v1.1.1 (builtin_zhoushu / JJK* 引擎) 宿主兼容与移动端适配层
 *
 * 职责（严禁修改原卡资产，全部在宿主侧零侵入治理）：
 * 1. upgradeJjkBarHostObject：
 *    - 修复原卡 Bug-1（j07.js:553-557 静态快照加载竞态）：为 hostObj.music / faction / ach / avatars
 *      注入实时转发 Proxy，惰性委托至当前 win.JJKMusic / JJK_FACTION_HOST / JJK_ACH / JJKAvatars，
 *      方法调用自动 .bind(real)，缺失时安全返回 undefined；即使被 Object.assign 浅拷贝仍永久实时有效，
 *      同时根治 j05.js 重建 W.JJKAvatars 后的陈旧引用问题。
 *    - 修复原卡 Bug-3（j07.js:468-487 uploadExprImage 缺扩展名与缺前导 '/'）：自动为无 '.' 的非空
 *      filename 追加 '.webp'，并将返回值中无前导斜杠的 'user/images/...' 规范化为 '/user/images/...'。
 * 2. patchJjkPhoneShadowStyles：
 *    - 幂等向 #jjkph-host.shadowRoot 注入 <style data-dl-jjk-phone-compat="1">，补齐旧版 Android WebView
 *      的 100dvh -> 100vh 回退、17 处 color-mix() 深色实色托底与窄屏 margin-right 负值防裁切。
 * 3. upgradeJjkPhoneHostObject / syncJjkPhoneModelPicker：
 *    - 零侵入补齐原卡小手机拉取模型列表交互（j06.js 原逻辑仅取 models[0] 且未渲染 <datalist>/模型列表）：
 *      包裹 JJKPhone.mount(host) 中的 host.listModels，读取最新 URL/Key、缓存拉取结果，
 *      同步向 .dp-scr-settings .dp-api 注入 <datalist id="jjkph-models">（对齐斗罗小手机）
 *      与可点击/可筛选模型选择器，选中后派发 input/change 写回原卡 S.set.model。
 * 4. initJjkAppCompat：
 *    - 拦截 win.JJKStatusBar 与 win.JJKPhone 赋值及 mount，自动执行宿主对象升级；
 *    - 修复原卡 Bug-4（j01.js endLock 未拦截 #send_form submit）：捕获期拦截终局态表单提交并安全提示；
 *    - 移动端窄屏预设 jjk-statusbar:v1 (motion: 'reduced') 与 jjk-phone:v1 (motion: 'lite')；
 *    - 监听 document.body 与 #jjkph-host.shadowRoot 变化，注入小手机兼容样式与模型列表选择器。
 * 5. closeTopJjkLayer：
 *    - 兼容真实浏览器与 JSDOM，按 5 级视觉层级每次仅关闭最顶层可见的咒术回战浮层。
 */

const JJK_LIVE_HOST_BINDINGS = [
  ['music', 'JJKMusic'],
  ['faction', 'JJK_FACTION_HOST'],
  ['ach', 'JJK_ACH'],
  ['avatars', 'JJKAvatars'],
];

const JJK_PHONE_STYLE_ATTR = 'data-dl-jjk-phone-compat';
const JJK_PHONE_DATALIST_ID = 'jjkph-models';
const JJK_PHONE_PICKER_ATTR = 'data-dl-jjk-model-picker';

const JJK_PHONE_COMPAT_CSS = `
@supports not (height: 100dvh) {
  .ph-wrap,
  .ph-stage {
    height: 100vh !important;
    max-height: 100vh !important;
  }
  .dps-main {
    height: calc(100vh - 32px) !important;
    max-height: calc(100vh - 32px) !important;
  }
  .dp-phone {
    max-height: calc(100vh - 32px) !important;
  }
}

@supports not (color: color-mix(in srgb, red, blue)) {
  .ph-wrap,
  .ph-stage,
  .dp-phone,
  .dps-main {
    background-color: var(--bg, #0d1017) !important;
    border-color: var(--line, rgba(255, 255, 255, 0.16)) !important;
  }
  .ph-bar,
  .ph-stat,
  .ph-status,
  .ph-hd,
  .ph-ft,
  .ph-nav,
  .ph-tab,
  .ph-btn,
  .ph-card,
  .ph-item,
  .ph-row,
  .ph-msg,
  .ph-bub,
  .ph-bubble,
  .ph-in,
  .ph-input,
  .ph-pop,
  .ph-modal,
  .ph-sheet,
  .ph-drawer,
  .ph-toast,
  .dp-card,
  .dp-btn,
  .dp-bub,
  .dp-msg,
  .dps-hd,
  .dps-ft,
  .dps-card,
  .dps-btn,
  .dps-bub {
    background-color: var(--bg2, #151924) !important;
    border-color: var(--line, rgba(255, 255, 255, 0.18)) !important;
  }
}

@media (max-width: 560px) {
  .dp-phone,
  .dps-main,
  .ph-stage {
    max-width: 100vw !important;
    box-sizing: border-box !important;
  }
  .ph-title,
  .dp-title,
  .dps-title,
  h1,
  h2,
  h3 {
    margin-right: 0 !important;
  }
}

.dl-jjk-model-picker {
  margin: 6px 0 8px;
  padding: 6px 8px;
  border: 1px solid var(--line, rgba(255, 255, 255, 0.18));
  border-radius: 2px;
  background: var(--bg2, rgba(20, 24, 34, 0.92));
  color: var(--ink, #eceef3);
  font-size: 12px;
  box-sizing: border-box;
}
.dl-jjk-model-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
}
.dl-jjk-model-meta {
  opacity: 0.85;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.dl-jjk-model-toggle {
  flex: 0 0 auto;
  padding: 3px 8px;
  border: 1px solid var(--line, rgba(255, 255, 255, 0.22));
  border-radius: 2px;
  background: transparent;
  color: inherit;
  font: inherit;
  cursor: pointer;
}
.dl-jjk-model-filter {
  display: block;
  width: 100%;
  margin-top: 6px;
  padding: 5px 8px;
  border: 1px solid var(--line, rgba(255, 255, 255, 0.18));
  border-radius: 2px;
  background: var(--bg, rgba(10, 12, 18, 0.65));
  color: inherit;
  font: inherit;
  box-sizing: border-box;
}
.dl-jjk-model-list {
  display: flex;
  flex-direction: column;
  gap: 3px;
  margin-top: 6px;
  max-height: 180px;
  overflow-y: auto;
  -webkit-overflow-scrolling: touch;
}
.dl-jjk-model-opt {
  display: block;
  width: 100%;
  padding: 6px 8px;
  border: 1px solid transparent;
  border-radius: 2px;
  background: transparent;
  color: inherit;
  font: inherit;
  text-align: left;
  word-break: break-all;
  cursor: pointer;
}
.dl-jjk-model-opt:hover,
.dl-jjk-model-opt:focus-visible {
  border-color: var(--line, rgba(255, 255, 255, 0.24));
  background: rgba(255, 255, 255, 0.06);
  outline: none;
}
.dl-jjk-model-opt.is-active {
  border-color: var(--accent, #38bdf8);
  background: rgba(56, 189, 248, 0.14);
  font-weight: 600;
}
.dl-jjk-model-empty {
  padding: 6px 4px;
  opacity: 0.72;
  text-align: center;
}
`;

const initializedCompatMap = new WeakMap();

function getDefaultWindow(doc) {
  return doc?.defaultView || (typeof window !== 'undefined' ? window : globalThis);
}

function createLiveGlobalProxy(win, globalKey, fallbackObj = null) {
  const resolveTarget = () => {
    const live = win?.[globalKey];
    if (live && (typeof live === 'object' || typeof live === 'function')) {
      return live;
    }
    if (fallbackObj && (typeof fallbackObj === 'object' || typeof fallbackObj === 'function')) {
      return fallbackObj;
    }
    return null;
  };

  return new Proxy(Object.create(null), {
    get(_target, prop) {
      if (prop === '__dlJjkLiveProxy') return true;
      if (prop === '__dlJjkGlobalKey') return globalKey;
      const real = resolveTarget();
      if (!real) return undefined;
      const value = Reflect.get(real, prop, real);
      if (typeof value === 'function') {
        return value.bind(real);
      }
      return value;
    },
    set(_target, prop, value) {
      const real = resolveTarget();
      if (!real) return false;
      return Reflect.set(real, prop, value, real);
    },
    has(_target, prop) {
      const real = resolveTarget();
      if (!real) return false;
      return Reflect.has(real, prop);
    },
    ownKeys() {
      const real = resolveTarget();
      if (!real) return [];
      return Reflect.ownKeys(real);
    },
    getOwnPropertyDescriptor(_target, prop) {
      const real = resolveTarget();
      if (!real) return undefined;
      const desc = Reflect.getOwnPropertyDescriptor(real, prop);
      if (!desc) return undefined;
      return { ...desc, configurable: true };
    },
  });
}

function normalizeExprUploadPath(pathStr) {
  if (typeof pathStr !== 'string') return pathStr;
  if (pathStr.startsWith('user/images/')) {
    return `/${pathStr}`;
  }
  return pathStr;
}

/**
 * 升级咒术状态栏 hostObj：
 * - music / faction / ach / avatars 实时委托 Proxy
 * - expr.upload 补齐扩展名与规范化 '/user/images/...' 返回路径
 */
export function upgradeJjkBarHostObject(hostObj, win = typeof window !== 'undefined' ? window : globalThis) {
  if (!hostObj || typeof hostObj !== 'object') return hostObj;
  const targetWin = win || (typeof window !== 'undefined' ? window : globalThis);

  for (const [hostKey, globalKey] of JJK_LIVE_HOST_BINDINGS) {
    const existing = hostObj[hostKey];
    if (existing && existing.__dlJjkLiveProxy && existing.__dlJjkGlobalKey === globalKey) {
      continue;
    }
    const fallbackObj = existing && (typeof existing === 'object' || typeof existing === 'function')
      ? existing
      : null;
    try {
      hostObj[hostKey] = createLiveGlobalProxy(targetWin, globalKey, fallbackObj);
    } catch (_) {}
  }

  if (hostObj.expr && typeof hostObj.expr === 'object' && typeof hostObj.expr.upload === 'function') {
    const origUpload = hostObj.expr.upload;
    if (!origUpload.__dlJjkExprUploadWrapped) {
      const wrappedUpload = async function wrappedJjkExprUpload(base64Data, filename = 'expr.webp', ...rest) {
        let nextFilename = filename;
        if (typeof nextFilename === 'string') {
          const trimmed = nextFilename.trim();
          if (trimmed && !trimmed.includes('.')) {
            nextFilename = `${trimmed}.webp`;
          }
        }
        const res = await origUpload.call(this, base64Data, nextFilename, ...rest);
        if (typeof res === 'string') {
          return normalizeExprUploadPath(res);
        }
        if (res && typeof res === 'object' && typeof res.path === 'string') {
          const normalized = normalizeExprUploadPath(res.path);
          if (normalized !== res.path) {
            return { ...res, path: normalized };
          }
        }
        return res;
      };
      Object.defineProperty(wrappedUpload, '__dlJjkExprUploadWrapped', {
        value: true,
        enumerable: false,
      });

      const uploadDesc = Object.getOwnPropertyDescriptor(hostObj.expr, 'upload');
      if (!Object.isFrozen(hostObj.expr) && (!uploadDesc || uploadDesc.writable)) {
        hostObj.expr.upload = wrappedUpload;
      } else {
        try {
          hostObj.expr = { ...hostObj.expr, upload: wrappedUpload };
        } catch (_) {}
      }
    }
  }

  return hostObj;
}

/**
 * 幂等向 #jjkph-host.shadowRoot 注入小手机移动端与旧 WebView 样式兜底。
 */
export function patchJjkPhoneShadowStyles(shadowRoot, doc = typeof document !== 'undefined' ? document : null) {
  if (!shadowRoot) return false;
  const rootDoc = doc || shadowRoot.ownerDocument || (typeof document !== 'undefined' ? document : null);
  if (!rootDoc || typeof rootDoc.createElement !== 'function' || typeof shadowRoot.appendChild !== 'function') {
    return false;
  }
  if (typeof shadowRoot.querySelector === 'function' && shadowRoot.querySelector(`style[${JJK_PHONE_STYLE_ATTR}="1"]`)) {
    return false;
  }
  const styleEl = rootDoc.createElement('style');
  styleEl.setAttribute(JJK_PHONE_STYLE_ATTR, '1');
  styleEl.textContent = JJK_PHONE_COMPAT_CSS;
  shadowRoot.appendChild(styleEl);
  return true;
}

function normalizeModelList(list) {
  if (!Array.isArray(list)) return [];
  const seen = new Set();
  const out = [];
  for (const item of list) {
    const name = String(item ?? '').trim();
    if (!name || seen.has(name)) continue;
    seen.add(name);
    out.push(name);
  }
  return out;
}

function dispatchInputAndChange(el, doc) {
  if (!el || typeof el.dispatchEvent !== 'function') return;
  const win = el?.ownerDocument?.defaultView || getDefaultWindow(doc);
  const Ev = win?.Event || (typeof Event === 'function' ? Event : null);
  for (const type of ['input', 'change']) {
    try {
      const ev = Ev
        ? new Ev(type, { bubbles: true, composed: true })
        : { type, target: el, bubbles: true, composed: true };
      el.dispatchEvent(ev);
    } catch (_) {}
  }
}

function createOrUpdateModelListButtons(listEl, models, filterText, currentModel, modelInput, state, doc, onSelectDone) {
  const kw = String(filterText || '').trim().toLowerCase();
  const filtered = kw ? models.filter((m) => m.toLowerCase().includes(kw)) : models;
  if (typeof listEl.replaceChildren === 'function') {
    listEl.replaceChildren();
  } else if (Array.isArray(listEl.children)) {
    listEl.children.length = 0;
  }
  if (!filtered.length) {
    const empty = doc.createElement('div');
    empty.classList?.add?.('dl-jjk-model-empty');
    empty.textContent = '无匹配模型';
    listEl.appendChild(empty);
    return;
  }
  for (const modelName of filtered) {
    const optBtn = doc.createElement('button');
    optBtn.setAttribute('type', 'button');
    optBtn.classList?.add?.('dl-jjk-model-opt');
    optBtn.setAttribute('data-dl-jjk-model', modelName);
    if (modelName === currentModel) {
      optBtn.classList?.add?.('is-active');
      optBtn.setAttribute('aria-selected', 'true');
    } else {
      optBtn.setAttribute('aria-selected', 'false');
    }
    optBtn.textContent = modelName;
    optBtn.addEventListener('click', (ev) => {
      ev?.stopPropagation?.();
      modelInput.value = modelName;
      dispatchInputAndChange(modelInput, doc);
      state.open = false;
      if (typeof onSelectDone === 'function') onSelectDone();
    });
    listEl.appendChild(optBtn);
  }
}

/**
 * 幂等向咒术小手机设置页 .dp-api 注入 <datalist id="jjkph-models">（对齐斗罗小手机）
 * 与可点击/可筛选模型选择器；支持设置页刷新后自动重建，且对无变更状态零 DOM 写入。
 */
export function syncJjkPhoneModelPicker(
  shadowRoot,
  state,
  doc = typeof document !== 'undefined' ? document : null
) {
  if (!shadowRoot || !state) return false;
  const rootDoc = doc || shadowRoot.ownerDocument || (typeof document !== 'undefined' ? document : null);
  if (!rootDoc || typeof rootDoc.createElement !== 'function' || typeof shadowRoot.querySelector !== 'function') {
    return false;
  }

  const apiBox = shadowRoot.querySelector('.dp-scr-settings .dp-api') || shadowRoot.querySelector('.dp-api');
  if (!apiBox || typeof apiBox.querySelector !== 'function') return false;

  const modelInput = apiBox.querySelector('input[data-cfg="model"]');
  if (!modelInput) return false;

  const models = normalizeModelList(state.models);

  // 1) 始终对齐斗罗小手机：为模型输入框挂载 <datalist id="jjkph-models">
  let datalist = apiBox.querySelector(`datalist#${JJK_PHONE_DATALIST_ID}`);
  if (!datalist) {
    datalist = rootDoc.createElement('datalist');
    datalist.setAttribute('id', JJK_PHONE_DATALIST_ID);
    apiBox.appendChild(datalist);
  }
  if (modelInput.getAttribute?.('list') !== JJK_PHONE_DATALIST_ID) {
    modelInput.setAttribute?.('list', JJK_PHONE_DATALIST_ID);
  }
  const dlSig = models.join('\n');
  if (datalist.getAttribute?.('data-dl-sig') !== dlSig) {
    if (typeof datalist.replaceChildren === 'function') {
      datalist.replaceChildren();
    } else if (Array.isArray(datalist.children)) {
      datalist.children.length = 0;
    }
    for (const modelName of models) {
      const opt = rootDoc.createElement('option');
      opt.setAttribute('value', modelName);
      datalist.appendChild(opt);
    }
    datalist.setAttribute?.('data-dl-sig', dlSig);
  }

  // 2) 若尚未拉取到模型列表，清理可能残留的选择器
  let picker = apiBox.querySelector(`[${JJK_PHONE_PICKER_ATTR}="1"]`);
  if (!models.length) {
    if (picker) {
      if (typeof picker.remove === 'function') {
        picker.remove();
      } else if (Array.isArray(apiBox.children)) {
        const idx = apiBox.children.indexOf(picker);
        if (idx >= 0) apiBox.children.splice(idx, 1);
      }
    }
    return false;
  }

  // 3) 渲染可点击/可筛选模型选择器（解决 j06.js 自动填入 models[0] 导致原生 datalist 只剩 1 项及 WebView 兼容问题）
  const isOpen = Boolean(state.open);
  const filterText = String(state.filter || '');
  const currentModel = String(modelInput.value || '').trim();
  const pickerSig = `${dlSig}|open:${isOpen ? '1' : '0'}|cur:${currentModel}|flt:${filterText}`;
  if (picker && picker.getAttribute?.('data-dl-sig') === pickerSig) {
    return false;
  }

  if (!picker) {
    picker = rootDoc.createElement('div');
    picker.setAttribute(JJK_PHONE_PICKER_ATTR, '1');
    picker.classList?.add?.('dl-jjk-model-picker');
    const testBtn = apiBox.querySelector('[data-act="testapi"]');
    if (testBtn && typeof apiBox.insertBefore === 'function') {
      apiBox.insertBefore(picker, testBtn);
    } else {
      apiBox.appendChild(picker);
    }
  }

  const rerender = () => syncJjkPhoneModelPicker(shadowRoot, state, rootDoc);

  if (typeof picker.replaceChildren === 'function') {
    picker.replaceChildren();
  } else if (Array.isArray(picker.children)) {
    picker.children.length = 0;
  }

  const head = rootDoc.createElement('div');
  head.classList?.add?.('dl-jjk-model-head');
  const meta = rootDoc.createElement('span');
  meta.classList?.add?.('dl-jjk-model-meta');
  meta.textContent = `已拉取 ${models.length} 个模型`;
  const toggleBtn = rootDoc.createElement('button');
  toggleBtn.setAttribute('type', 'button');
  toggleBtn.setAttribute('data-dl-jjk-picker-toggle', '1');
  toggleBtn.classList?.add?.('dl-jjk-model-toggle');
  toggleBtn.textContent = isOpen ? '收起列表' : '选择模型 ▾';
  toggleBtn.addEventListener('click', (ev) => {
    ev?.stopPropagation?.();
    state.open = !state.open;
    rerender();
  });
  head.appendChild(meta);
  head.appendChild(toggleBtn);
  picker.appendChild(head);

  if (isOpen) {
    const listEl = rootDoc.createElement('div');
    listEl.classList?.add?.('dl-jjk-model-list');

    if (models.length > 8) {
      const filterInput = rootDoc.createElement('input');
      filterInput.setAttribute('type', 'search');
      filterInput.classList?.add?.('dl-jjk-model-filter');
      filterInput.setAttribute('placeholder', '筛选模型名…');
      filterInput.value = filterText;
      filterInput.addEventListener('click', (ev) => ev?.stopPropagation?.());
      filterInput.addEventListener('input', (ev) => {
        ev?.stopPropagation?.();
        state.filter = String(filterInput.value || '');
        picker.setAttribute?.('data-dl-sig', `${dlSig}|open:1|cur:${String(modelInput.value || '').trim()}|flt:${state.filter}`);
        createOrUpdateModelListButtons(
          listEl,
          models,
          state.filter,
          String(modelInput.value || '').trim(),
          modelInput,
          state,
          rootDoc,
          rerender
        );
      });
      picker.appendChild(filterInput);
    }

    createOrUpdateModelListButtons(listEl, models, filterText, currentModel, modelInput, state, rootDoc, rerender);
    picker.appendChild(listEl);
  }

  picker.setAttribute?.('data-dl-sig', pickerSig);
  return true;
}

/**
 * 升级咒术小手机 hostObj：
 * - 包裹 host.listModels：优先读取设置页当前输入的最新 URL/Key，并将拉取到的完整模型列表回调给兼容层渲染选择器。
 */
export function upgradeJjkPhoneHostObject(hostObj, opts = {}) {
  if (!hostObj || typeof hostObj !== 'object' || typeof hostObj.listModels !== 'function') return hostObj;
  const origListModels = hostObj.listModels;
  if (origListModels.__dlJjkListModelsWrapped) return hostObj;

  const doc = opts.doc || (typeof document !== 'undefined' ? document : null);
  const onModelsFetched = typeof opts.onModelsFetched === 'function' ? opts.onModelsFetched : null;

  const wrappedListModels = async function wrappedJjkPhoneListModels(reqOpts = {}, ...rest) {
    const baseOpts = reqOpts && typeof reqOpts === 'object' ? { ...reqOpts } : {};
    try {
      const phoneHost = doc?.getElementById?.('jjkph-host');
      const sr = phoneHost?.shadowRoot;
      const apiBox = sr?.querySelector?.('.dp-scr-settings .dp-api') || sr?.querySelector?.('.dp-api');
      const urlInput = apiBox?.querySelector?.('input[data-cfg="url"]');
      const keyInput = apiBox?.querySelector?.('input[data-cfg="key"]');
      const domUrl = typeof urlInput?.value === 'string' ? urlInput.value.trim() : '';
      const domKey = typeof keyInput?.value === 'string' ? keyInput.value.trim() : '';
      if (domUrl) {
        if (domUrl !== String(baseOpts.url || '').trim()) {
          dispatchInputAndChange(urlInput, doc);
        }
        baseOpts.url = domUrl;
      }
      if (domKey) {
        if (domKey !== String(baseOpts.key || '').trim()) {
          dispatchInputAndChange(keyInput, doc);
        }
        baseOpts.key = domKey;
      }
    } catch (_) {}

    const res = await origListModels.call(this, baseOpts, ...rest);
    const normalized = normalizeModelList(res);
    if (onModelsFetched) {
      try {
        onModelsFetched(normalized);
      } catch (_) {}
    }
    return normalized;
  };
  Object.defineProperty(wrappedListModels, '__dlJjkListModelsWrapped', {
    value: true,
    enumerable: false,
  });

  const desc = Object.getOwnPropertyDescriptor(hostObj, 'listModels');
  if (!Object.isFrozen(hostObj) && (!desc || desc.writable)) {
    try {
      hostObj.listModels = wrappedListModels;
      return hostObj;
    } catch (_) {}
  }

  return { ...hostObj, listModels: wrappedListModels };
}

function wrapJjkPhone(phone, opts = {}) {
  if (!phone || typeof phone !== 'object' || typeof phone.mount !== 'function') return phone;
  if (phone.mount.__dlJjkPhoneMountWrapped) return phone;

  const origMount = phone.mount;
  const wrappedMount = function wrappedJjkPhoneMount(hostObj, mountOpts, ...rest) {
    const upgradedHost = upgradeJjkPhoneHostObject(hostObj, opts);
    const res = origMount.call(this, upgradedHost, mountOpts, ...rest);
    if (typeof opts.onMounted === 'function') {
      try { opts.onMounted(); } catch (_) {}
    }
    return res;
  };
  Object.defineProperty(wrappedMount, '__dlJjkPhoneMountWrapped', {
    value: true,
    enumerable: false,
  });

  const desc = Object.getOwnPropertyDescriptor(phone, 'mount');
  if (!Object.isFrozen(phone) && (!desc || desc.writable)) {
    try {
      phone.mount = wrappedMount;
      return phone;
    } catch (_) {}
  }

  return new Proxy(phone, {
    get(target, prop) {
      if (prop === 'mount') return wrappedMount;
      const val = Reflect.get(target, prop, target);
      return typeof val === 'function' ? val.bind(target) : val;
    },
  });
}

function wrapJjkStatusBar(bar, win, onMounted = null) {
  if (!bar || typeof bar !== 'object' || typeof bar.mount !== 'function') return bar;
  if (bar.mount.__dlJjkMountWrapped) return bar;

  const origMount = bar.mount;
  const wrappedMount = function wrappedJjkStatusBarMount(el, hostObj, ...rest) {
    if (hostObj && typeof hostObj === 'object') {
      upgradeJjkBarHostObject(hostObj, win);
    }
    const res = origMount.call(this, el, hostObj, ...rest);
    if (typeof onMounted === 'function') {
      try { onMounted(); } catch (_) {}
    }
    return res;
  };
  Object.defineProperty(wrappedMount, '__dlJjkMountWrapped', {
    value: true,
    enumerable: false,
  });

  const desc = Object.getOwnPropertyDescriptor(bar, 'mount');
  if (!Object.isFrozen(bar) && (!desc || desc.writable)) {
    try {
      bar.mount = wrappedMount;
      return bar;
    } catch (_) {}
  }

  return new Proxy(bar, {
    get(target, prop) {
      if (prop === 'mount') return wrappedMount;
      const val = Reflect.get(target, prop, target);
      return typeof val === 'function' ? val.bind(target) : val;
    },
  });
}

function isElementVisible(el, doc) {
  if (!el) return false;
  if (el.isConnected === false) return false;
  if (el.hidden) return false;
  if (
    el.style?.display === 'none'
    || el.style?.visibility === 'hidden'
    || el.style?.opacity === '0'
  ) {
    return false;
  }
  const win = el?.ownerDocument?.defaultView || getDefaultWindow(doc);
  const getCS = win?.getComputedStyle || (typeof getComputedStyle === 'function' ? getComputedStyle : null);
  if (typeof getCS === 'function') {
    try {
      const cs = getCS(el);
      if (cs && (cs.display === 'none' || cs.visibility === 'hidden' || cs.opacity === '0')) {
        return false;
      }
    } catch (_) {}
  }
  return true;
}

function findTopVisible(root, selector, doc, predicate = null) {
  if (!root || typeof root.querySelectorAll !== 'function') return null;
  const list = Array.from(root.querySelectorAll(selector));
  for (let i = list.length - 1; i >= 0; i--) {
    const el = list[i];
    if (predicate && !predicate(el)) continue;
    if (isElementVisible(el, doc)) return el;
  }
  return null;
}

function findVisibleCloseButton(container, selectors, doc, matchCancelText = false) {
  if (!container || typeof container.querySelectorAll !== 'function') return null;
  for (const sel of selectors) {
    const list = Array.from(container.querySelectorAll(sel));
    for (let i = list.length - 1; i >= 0; i--) {
      const btn = list[i];
      if (btn && typeof btn.click === 'function' && isElementVisible(btn, doc)) {
        return btn;
      }
    }
  }
  if (matchCancelText) {
    const buttons = Array.from(container.querySelectorAll('button, [role="button"]'));
    for (let i = buttons.length - 1; i >= 0; i--) {
      const btn = buttons[i];
      if (!btn || typeof btn.click !== 'function' || !isElementVisible(btn, doc)) continue;
      const text = String(btn.textContent || '').replace(/\s+/g, '').trim();
      if (text === '取消' || text === '关闭' || text === '×' || text === '✕') {
        return btn;
      }
    }
  }
  return null;
}

function dispatchEscapeKey(el, doc) {
  if (!el || typeof el.dispatchEvent !== 'function') return false;
  const win = el?.ownerDocument?.defaultView || getDefaultWindow(doc);
  const KeyEv = win?.KeyboardEvent || (typeof KeyboardEvent === 'function' ? KeyboardEvent : null);
  const BaseEv = win?.Event || (typeof Event === 'function' ? Event : null);
  try {
    const ev = KeyEv
      ? new KeyEv('keydown', {
        key: 'Escape',
        code: 'Escape',
        keyCode: 27,
        which: 27,
        bubbles: true,
        cancelable: true,
        composed: true,
      })
      : (BaseEv ? new BaseEv('keydown', { bubbles: true, cancelable: true, composed: true }) : null);
    if (!ev) return false;
    el.dispatchEvent(ev);
    return true;
  } catch (_) {
    return false;
  }
}

/**
 * 按 5 级视觉层级关闭最顶层可见的《咒术回战》浮层（每次仅关闭一层并返回 true，无打开层返回 false）：
 * 1. 开局内子弹窗 / 存档弹窗（.jjko-pop / .jjko-sv-overlay / .jjko-sv / .jjko-ask）
 * 2. 全屏开局/换代向导层（win.JJKOpening.isOpen() 或可见 .jjko-root）
 * 3. 咒术小手机 Open Shadow DOM（#jjkph-host.shadowRoot 内可见 .ph-wrap[data-open="1"]）
 * 4. 咒术剧情窗口（可见 #jjkw-layer）
 * 5. 展开态状态栏（#jjk-root[data-open="true"]）
 */
export function closeTopJjkLayer(doc = typeof document !== 'undefined' ? document : null) {
  const rootDoc = doc || (typeof document !== 'undefined' ? document : null);
  if (!rootDoc) return false;
  const win = getDefaultWindow(rootDoc);

  // 1) 开局内子弹窗 / 存档弹窗
  const subPop = findTopVisible(rootDoc, '.jjko-pop, .jjko-sv-overlay, .jjko-sv, .jjko-ask', rootDoc);
  if (subPop) {
    const closeBtn = findVisibleCloseButton(
      subPop,
      [
        '[data-close]',
        '[data-act="close"]',
        '[data-act="cancel"]',
        '.jjko-close',
        '.jjko-x',
        '.jjko-cancel',
        '[aria-label="关闭"]',
        '[aria-label*="关闭"]',
      ],
      rootDoc,
      true
    );
    if (closeBtn) {
      closeBtn.click();
      return true;
    }
    dispatchEscapeKey(subPop, rootDoc);
    return true;
  }

  // 2) 全屏开局 / 换代向导层
  const openRoot = findTopVisible(rootDoc, '.jjko-root', rootDoc);
  const openingActive = Boolean(win?.JJKOpening?.isOpen?.()) || Boolean(openRoot);
  if (openingActive) {
    if (typeof win?.JJKOpening?.close === 'function') {
      win.JJKOpening.close();
      return true;
    }
    if (openRoot) {
      const closeBtn = findVisibleCloseButton(
        openRoot,
        ['[data-close]', '[data-act="close"]', '.jjko-close', '.jjko-x', '[aria-label="关闭"]', '[aria-label*="关闭"]'],
        rootDoc,
        true
      );
      if (closeBtn) {
        closeBtn.click();
        return true;
      }
      dispatchEscapeKey(openRoot, rootDoc);
      return true;
    }
    dispatchEscapeKey(rootDoc, rootDoc);
    return true;
  }

  // 3) 咒术小手机 Open Shadow DOM
  const phoneHost = typeof rootDoc.getElementById === 'function' ? rootDoc.getElementById('jjkph-host') : null;
  const phoneSr = phoneHost?.shadowRoot;
  if (phoneSr) {
    const phoneWrap = findTopVisible(phoneSr, '.ph-wrap[data-open="1"]', rootDoc);
    if (phoneWrap) {
      if (typeof win?.JJKPhone?.close === 'function') {
        win.JJKPhone.close();
        return true;
      }
      const phoneInner = phoneWrap.querySelector?.('.dp-phone') || phoneWrap;
      dispatchEscapeKey(phoneInner, rootDoc);
      return true;
    }
  }

  // 4) 咒术剧情窗口 (#jjkw-layer)
  const jjkwLayer = typeof rootDoc.getElementById === 'function' ? rootDoc.getElementById('jjkw-layer') : null;
  if (jjkwLayer && isElementVisible(jjkwLayer, rootDoc)) {
    const hasStyleSheet = Boolean(rootDoc.getElementById?.('jjkw-style'));
    const isExplicitlyOpen = Boolean(jjkwLayer.classList?.contains?.('is-open'))
      || Boolean(jjkwLayer.style?.display && jjkwLayer.style.display !== 'none');
    if (!hasStyleSheet || isExplicitlyOpen) {
      const closeBtn = findVisibleCloseButton(
        jjkwLayer,
        ['.jjkw-close', '[data-act="close"]', '[aria-label="关闭"]'],
        rootDoc,
        false
      );
      if (closeBtn) {
        closeBtn.click();
        return true;
      }
      if (typeof win?.__JJK_WINDOW__?.close === 'function') {
        win.__JJK_WINDOW__.close();
        return true;
      }
      dispatchEscapeKey(jjkwLayer, rootDoc);
      return true;
    }
  }

  // 5) 展开态状态栏 (#jjk-root[data-open="true"])
  const barRoot = findTopVisible(rootDoc, '#jjk-root[data-open="true"]', rootDoc);
  if (barRoot) {
    if (typeof win?.JJKStatusBar?.close === 'function') {
      win.JJKStatusBar.close();
      return true;
    }
    const closeBtn = findVisibleCloseButton(
      barRoot,
      ['[data-close]', '[aria-label*="收起"]', '[aria-label*="关闭"]'],
      rootDoc,
      false
    );
    if (closeBtn) {
      closeBtn.click();
      return true;
    }
    dispatchEscapeKey(barRoot, rootDoc);
    return true;
  }

  return false;
}

const JJK_PANEL_MAX_H_VAR = '--dl-jjk-panel-max-h';

/**
 * 以宿主 #sheld 顶部到 #jjk-bar-host 底栏顶部的纯静态可用高度写入 --dl-jjk-panel-max-h，
 * 避免展开面板在文档流中反复增高把底栏与 #send_form 顶出 100dvh 视口。
 */
export function syncJjkPanelSpace(
  doc = typeof document !== 'undefined' ? document : null,
  win = null
) {
  const rootDoc = doc || (typeof document !== 'undefined' ? document : null);
  if (!rootDoc || typeof rootDoc.getElementById !== 'function') return null;
  const host = rootDoc.getElementById('jjk-bar-host');
  if (!host || !host.style) return null;

  const targetWin = win || getDefaultWindow(rootDoc);
  const vv = targetWin?.visualViewport || null;
  const vvTop = typeof vv?.offsetTop === 'number' && Number.isFinite(vv.offsetTop) ? vv.offsetTop : 0;
  const viewportH = Number(vv?.height || targetWin?.innerHeight || 0);

  const sheld = rootDoc.getElementById('sheld');
  const sheldRect = typeof sheld?.getBoundingClientRect === 'function' ? sheld.getBoundingClientRect() : null;
  const hostRect = typeof host.getBoundingClientRect === 'function' ? host.getBoundingClientRect() : null;
  const sheldTop = typeof sheldRect?.top === 'number' && Number.isFinite(sheldRect.top) ? sheldRect.top : 0;
  const topBound = Math.max(vvTop, sheldTop);

  let avail = 0;
  if (hostRect && typeof hostRect.top === 'number' && Number.isFinite(hostRect.top) && hostRect.top > topBound) {
    avail = Math.floor(hostRect.top - topBound - 4);
  } else if (sheldRect && typeof sheldRect.height === 'number' && Number.isFinite(sheldRect.height) && sheldRect.height > 0) {
    avail = Math.floor(sheldRect.height - 4);
  } else if (viewportH > 0) {
    avail = Math.floor(viewportH * 0.62);
  } else {
    return null;
  }

  const maxAllowed = viewportH > 0
    ? Math.max(200, Math.floor(viewportH - topBound - 120))
    : Math.max(200, avail);
  const nextPx = Math.max(200, Math.min(avail, maxAllowed));
  const nextVal = `${nextPx}px`;

  try {
    if (typeof host.style.setProperty === 'function') {
      const prevVal = typeof host.style.getPropertyValue === 'function'
        ? host.style.getPropertyValue(JJK_PANEL_MAX_H_VAR)
        : '';
      if (prevVal !== nextVal) {
        host.style.setProperty(JJK_PANEL_MAX_H_VAR, nextVal);
      }
    } else {
      host.style[JJK_PANEL_MAX_H_VAR] = nextVal;
    }
  } catch (_) {}
  return nextPx;
}

/**
 * 初始化《咒术回战》宿主兼容层（幂等，返回清理函数）。
 */
export function initJjkAppCompat(opts = {}) {
  const win = opts.win || (typeof window !== 'undefined' ? window : globalThis);
  const doc = opts.doc || win?.document || (typeof document !== 'undefined' ? document : null);
  if (!win || typeof win !== 'object') return () => {};

  const existingCleanup = initializedCompatMap.get(win);
  if (typeof existingCleanup === 'function') {
    return existingCleanup;
  }

  let layoutRaf = 0;
  let resizeObserver = null;
  let phoneShadowObserver = null;
  let observedPhoneShadow = null;
  let syncingPhonePicker = false;
  const phoneModelState = { models: [], open: false, filter: '' };
  const observedLayoutEls = new Set();

  const observeLayoutTargets = () => {
    if (!resizeObserver || !doc) return;
    const candidates = [
      doc.getElementById?.('sheld'),
      doc.getElementById?.('form_sheld'),
      doc.getElementById?.('jjk-bar-host'),
      doc.querySelector?.('.dl-topbar'),
    ];
    for (const el of candidates) {
      if (el && !observedLayoutEls.has(el)) {
        try {
          resizeObserver.observe(el);
          observedLayoutEls.add(el);
        } catch (_) {}
      }
    }
  };

  const runSyncPanelSpace = () => {
    observeLayoutTargets();
    syncJjkPanelSpace(doc, win);
  };

  const scheduleSyncPanelSpace = () => {
    if (typeof win.requestAnimationFrame === 'function') {
      if (layoutRaf) return;
      layoutRaf = win.requestAnimationFrame(() => {
        layoutRaf = 0;
        runSyncPanelSpace();
      });
    } else {
      runSyncPanelSpace();
    }
  };

  // 1. 拦截 win.JJKStatusBar 赋值与现有 mount(el, hostObj)
  let currentBar = win.JJKStatusBar ? wrapJjkStatusBar(win.JJKStatusBar, win, scheduleSyncPanelSpace) : undefined;
  let installedBarProp = false;
  try {
    const desc = Object.getOwnPropertyDescriptor(win, 'JJKStatusBar');
    if (!desc || desc.configurable !== false) {
      Object.defineProperty(win, 'JJKStatusBar', {
        configurable: true,
        enumerable: true,
        get() {
          return currentBar;
        },
        set(val) {
          currentBar = val ? wrapJjkStatusBar(val, win, scheduleSyncPanelSpace) : val;
        },
      });
      installedBarProp = true;
    } else if (win.JJKStatusBar) {
      wrapJjkStatusBar(win.JJKStatusBar, win, scheduleSyncPanelSpace);
    }
  } catch (_) {
    if (win.JJKStatusBar) wrapJjkStatusBar(win.JJKStatusBar, win, scheduleSyncPanelSpace);
  }

  // 2. 修复原卡 Bug-4：捕获期拦截终局态 #send_form submit
  const onEndLockSubmit = (ev) => {
    if (!doc?.documentElement?.hasAttribute?.('data-jjk-ended')) return;
    const target = ev?.target;
    const isSendForm = target?.id === 'send_form'
      || (typeof target?.closest === 'function' && Boolean(target.closest('#send_form')));
    if (!isSendForm) return;
    ev.preventDefault?.();
    ev.stopPropagation?.();
    ev.stopImmediatePropagation?.();
    const reason = doc.documentElement.getAttribute('data-jjk-ended') || '本局天命已落幕';
    try {
      if (win?.toastr && typeof win.toastr.warning === 'function') {
        win.toastr.warning(`${reason}（删除终局楼层或切换 swipe 分支可解除封印继续推演）`, '咒术终局封印');
      }
    } catch (_) {}
  };
  if (doc && typeof doc.addEventListener === 'function') {
    doc.addEventListener('submit', onEndLockSubmit, true);
  }

  // 3. 移动端窄屏预设（严格遵守合法枚举）
  const ua = String(win?.navigator?.userAgent || (typeof navigator !== 'undefined' ? navigator.userAgent : '') || '');
  const isNarrowOrMobile = (typeof win.innerWidth === 'number' && win.innerWidth > 0 && win.innerWidth <= 900)
    || /Android|Mobile/i.test(ua);
  if (isNarrowOrMobile) {
    try {
      const storage = win.localStorage || (typeof localStorage !== 'undefined' ? localStorage : null);
      if (storage) {
        if (!storage.getItem('jjk-statusbar:v1')) {
          storage.setItem('jjk-statusbar:v1', JSON.stringify({ motion: 'reduced' }));
        }
        if (!storage.getItem('jjk-phone:v1')) {
          storage.setItem('jjk-phone:v1', JSON.stringify({ motion: 'lite' }));
        }
      }
    } catch (_) {}
  }

  // 4. 监听 document.body 与 #jjkph-host.shadowRoot 变化，注入小手机样式补丁与模型列表选择器
  const MO = win.MutationObserver || (typeof MutationObserver === 'function' ? MutationObserver : null);

  const runSyncPhonePicker = (sr) => {
    if (!sr || syncingPhonePicker) return;
    syncingPhonePicker = true;
    try {
      syncJjkPhoneModelPicker(sr, phoneModelState, doc);
    } catch (_) {
    } finally {
      syncingPhonePicker = false;
    }
  };

  const tryPatchPhoneShadow = () => {
    try {
      const host = doc?.getElementById?.('jjkph-host');
      const sr = host?.shadowRoot;
      if (sr) {
        patchJjkPhoneShadowStyles(sr, doc);
        runSyncPhonePicker(sr);
        if (MO && observedPhoneShadow !== sr) {
          if (phoneShadowObserver) {
            try { phoneShadowObserver.disconnect(); } catch (_) {}
          }
          try {
            phoneShadowObserver = new MO(() => runSyncPhonePicker(sr));
            phoneShadowObserver.observe(sr, { childList: true, subtree: true });
            observedPhoneShadow = sr;
          } catch (_) {
            phoneShadowObserver = null;
            observedPhoneShadow = null;
          }
        }
      }
    } catch (_) {}
  };

  const phoneWrapOpts = {
    doc,
    onMounted: () => tryPatchPhoneShadow(),
    onModelsFetched: (models) => {
      phoneModelState.models = models;
      phoneModelState.open = models.length > 0;
      phoneModelState.filter = '';
      tryPatchPhoneShadow();
      Promise.resolve().then(() => tryPatchPhoneShadow());
    },
  };

  // 1b. 拦截 win.JJKPhone 赋值与现有 mount(host, opts)
  let currentPhone = win.JJKPhone ? wrapJjkPhone(win.JJKPhone, phoneWrapOpts) : undefined;
  let installedPhoneProp = false;
  try {
    const phoneDesc = Object.getOwnPropertyDescriptor(win, 'JJKPhone');
    if (!phoneDesc || phoneDesc.configurable !== false) {
      Object.defineProperty(win, 'JJKPhone', {
        configurable: true,
        enumerable: true,
        get() {
          return currentPhone;
        },
        set(val) {
          currentPhone = val ? wrapJjkPhone(val, phoneWrapOpts) : val;
        },
      });
      installedPhoneProp = true;
    } else if (win.JJKPhone) {
      wrapJjkPhone(win.JJKPhone, phoneWrapOpts);
    }
  } catch (_) {
    if (win.JJKPhone) wrapJjkPhone(win.JJKPhone, phoneWrapOpts);
  }

  tryPatchPhoneShadow();

  let bodyObserver = null;
  if (MO && doc?.body) {
    try {
      bodyObserver = new MO(() => {
        tryPatchPhoneShadow();
        scheduleSyncPanelSpace();
      });
      bodyObserver.observe(doc.body, { childList: true, subtree: false });
    } catch (_) {
      bodyObserver = null;
    }
  }

  // 5. 托管状态栏展开面板可用高度（--dl-jjk-panel-max-h），杜绝点击切页时底栏下窜
  const RO = win.ResizeObserver || (typeof ResizeObserver === 'function' ? ResizeObserver : null);
  if (RO) {
    try {
      resizeObserver = new RO(() => scheduleSyncPanelSpace());
    } catch (_) {
      resizeObserver = null;
    }
  }
  runSyncPanelSpace();

  const vv = win.visualViewport || null;
  if (typeof win.addEventListener === 'function') {
    win.addEventListener('resize', scheduleSyncPanelSpace, { passive: true });
    win.addEventListener('orientationchange', scheduleSyncPanelSpace, { passive: true });
  }
  if (vv && typeof vv.addEventListener === 'function') {
    vv.addEventListener('resize', scheduleSyncPanelSpace, { passive: true });
    vv.addEventListener('scroll', scheduleSyncPanelSpace, { passive: true });
  }

  const cleanup = () => {
    initializedCompatMap.delete(win);
    if (layoutRaf && typeof win.cancelAnimationFrame === 'function') {
      try { win.cancelAnimationFrame(layoutRaf); } catch (_) {}
      layoutRaf = 0;
    }
    if (typeof win.removeEventListener === 'function') {
      win.removeEventListener('resize', scheduleSyncPanelSpace);
      win.removeEventListener('orientationchange', scheduleSyncPanelSpace);
    }
    if (vv && typeof vv.removeEventListener === 'function') {
      vv.removeEventListener('resize', scheduleSyncPanelSpace);
      vv.removeEventListener('scroll', scheduleSyncPanelSpace);
    }
    if (resizeObserver) {
      try { resizeObserver.disconnect(); } catch (_) {}
      resizeObserver = null;
      observedLayoutEls.clear();
    }
    if (doc && typeof doc.removeEventListener === 'function') {
      doc.removeEventListener('submit', onEndLockSubmit, true);
    }
    if (bodyObserver) {
      try { bodyObserver.disconnect(); } catch (_) {}
      bodyObserver = null;
    }
    if (phoneShadowObserver) {
      try { phoneShadowObserver.disconnect(); } catch (_) {}
      phoneShadowObserver = null;
      observedPhoneShadow = null;
    }
    if (installedBarProp) {
      try {
        Object.defineProperty(win, 'JJKStatusBar', {
          configurable: true,
          enumerable: true,
          writable: true,
          value: currentBar,
        });
      } catch (_) {}
    }
    if (installedPhoneProp) {
      try {
        Object.defineProperty(win, 'JJKPhone', {
          configurable: true,
          enumerable: true,
          writable: true,
          value: currentPhone,
        });
      } catch (_) {}
    }
  };

  initializedCompatMap.set(win, cleanup);
  return cleanup;
}
