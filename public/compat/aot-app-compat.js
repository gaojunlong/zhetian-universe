/**
 * 《进击的巨人》(builtin_jinji / AOT* 引擎) 宿主级零侵入防闪烁与移动端性能优化层 (v1.0.2)
 *
 * 根因与治理策略（遵循不改原卡脚本红线）：
 * 1. 原卡 `AOTUI.avatar` 每次渲染均新建 `<img src="data:image/webp;base64,..." loading="lazy" decoding="async">`：
 *    Chromium 对 `data:` URI 不走共享 MemoryCache，且 `lazy + async` 导致每次点击重绘首帧出现空白圆圈闪烁。
 *    -> 将内置与自定义 `data:image/*` 统一转为持久 `Blob URL` 并使用常驻内存 `Image` 预解码，同时强制 `loading="eager"` + `decoding="sync"`。
 * 2. 原卡开局建档层 `AOTOpening`（`.aoto-root`「入团档案」）任意点击（选篇/幕/事件、选出身/血统/性别/来历、选所属/军衔/本阶/段位、
 *    选九大巨人、改装备行囊）均在 `render()` 内对 `.aoto-brand`、`.aoto-count`、`.aoto-rail`、`.aoto-foot > .aoto-btn`、
 *    `.aoto-side` 及整个步骤表单 `.aoto-scroll` 无条件执行全树 `replaceChildren()`：
 *    -> 在 `patchAotUiKit` 中为 `AOTUI.h` 的 `on*` 事件属性建立可热替换委托槽（消除闭包陈旧引用风险），
 *       并在 `replaceChildren` 稳定器中对 `.aoto-root` 各子容器及同步骤 `.aoto-scroll` 执行就地增量 DOM 调和（Morph）：
 *       被点击的卡片/按钮节点保持挂载不卸载、滚动高度不塌缩、焦点与过渡态平滑更新，同时剥离 `.aoto-page-in` 透明闪烁类。
 * 3. 原卡 `AOTStatusBar`（`#aot-root`）任意点击对 `.aot-dock`、`.aot-watermark`、`.aot-brand`、`.aot-tabs`、`.aot-body`
 *    全量 `replaceChildren()`：
 *    -> 结构签名未变化时零 DOM 拆卸原地同步 `aria-*`，正文剥离 `.aot-page-in` 并跨帧原地复用已解码 `<img>` 实例。
 */

const SVG_NS = 'http://www.w3.org/2000/svg';
const ATOMIC_FORM_TAGS = new Set(['INPUT', 'TEXTAREA', 'SELECT']);

const blobUrlCache = new Map();
const warmImagePool = [];

/**
 * 将 data:image/*;base64,... 转换为同源可缓存 Blob URL 并常驻预解码（测试环境无 createObjectURL 时安全回退原值）
 * @param {string} src
 * @returns {string}
 */
export function toPredecodedAvatarUrl(src) {
  if (typeof src !== 'string' || !src.startsWith('data:image/')) return src;
  const cached = blobUrlCache.get(src);
  if (cached) return cached;

  if (
    typeof URL === 'undefined' ||
    typeof URL.createObjectURL !== 'function' ||
    typeof Blob === 'undefined'
  ) {
    return src;
  }

  const commaIdx = src.indexOf(',');
  if (commaIdx < 0) return src;
  const meta = src.slice(5, commaIdx);
  const b64 = src.slice(commaIdx + 1);
  const mime = meta.split(';')[0] || 'image/webp';

  try {
    let bytes;
    if (typeof atob === 'function') {
      const bin = atob(b64);
      bytes = new Uint8Array(bin.length);
      for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
    } else if (typeof Buffer !== 'undefined') {
      bytes = new Uint8Array(Buffer.from(b64, 'base64'));
    } else {
      return src;
    }
    const blobUrl = URL.createObjectURL(new Blob([bytes], { type: mime }));
    blobUrlCache.set(src, blobUrl);

    if (typeof Image === 'function') {
      const warm = new Image();
      warm.decoding = 'sync';
      warm.loading = 'eager';
      warm.src = blobUrl;
      try { warm.decode?.().catch(() => {}); } catch (_) {}
      warmImagePool.push(warm);
    }
    return blobUrl;
  } catch (_) {
    return src;
  }
}

/** 将容器内所有 <img> 升级为同步即时解码 + 缓存 Blob URL，消除异步解码空白帧 */
export function upgradeAotImagesSync(rootNode) {
  if (!rootNode) return;
  const upgradeOne = (img) => {
    if (!img || img.tagName !== 'IMG') return;
    const rawSrc = img.getAttribute('src') || img.src || '';
    if (rawSrc.startsWith('data:image/')) {
      const nextSrc = toPredecodedAvatarUrl(rawSrc);
      if (nextSrc !== rawSrc) img.setAttribute('src', nextSrc);
    }
    if (img.hasAttribute('loading')) img.removeAttribute('loading');
    img.loading = 'eager';
    img.setAttribute('decoding', 'sync');
    img.decoding = 'sync';
  };
  if (rootNode.tagName === 'IMG') {
    upgradeOne(rootNode);
    return;
  }
  if (typeof rootNode.querySelectorAll === 'function') {
    const imgs = rootNode.querySelectorAll('img');
    for (const img of imgs) upgradeOne(img);
  }
}

/** 为 AOTUI 创建的元素绑定可原地热替换的事件委托槽，确保就地 Morph 后始终执行最新一轮闭包 */
export function bindAotReplaceableHandler(el, type, fn) {
  if (!el || !type) return;
  let map = el.__dlAotHandlers;
  if (!map) {
    map = Object.create(null);
    Object.defineProperty(el, '__dlAotHandlers', { value: map, enumerable: false });
  }
  if (!(type in map) && typeof el.addEventListener === 'function') {
    el.addEventListener(type, function aotDelegatedHandler(ev) {
      const cur = el.__dlAotHandlers?.[type];
      if (typeof cur === 'function') return cur.call(this, ev);
      return undefined;
    });
  }
  map[type] = typeof fn === 'function' ? fn : null;
}

function syncAotHandlers(liveEl, nextEl) {
  if (!liveEl || !nextEl) return;
  const liveMap = liveEl.__dlAotHandlers;
  const nextMap = nextEl.__dlAotHandlers;
  if (liveMap) {
    for (const type of Object.keys(liveMap)) {
      if (!nextMap || !(type in nextMap)) {
        liveMap[type] = null;
      }
    }
  }
  if (nextMap) {
    for (const type of Object.keys(nextMap)) {
      bindAotReplaceableHandler(liveEl, type, nextMap[type]);
    }
  }
}

/** 包装 window.AOTAvatars，使 pick / lookup / variants 直接返回预解码 Blob URL */
export function patchAotAvatarsLibrary(lib) {
  if (!lib || typeof lib !== 'object' || lib.__dlAotPatched) return lib;
  Object.defineProperty(lib, '__dlAotPatched', { value: true, enumerable: false });

  if (typeof lib.pick === 'function') {
    const origPick = lib.pick.bind(lib);
    lib.pick = (name, ctx) => {
      const hit = origPick(name, ctx);
      return hit && hit.src ? { ...hit, src: toPredecodedAvatarUrl(hit.src) } : hit;
    };
  }
  if (typeof lib.lookup === 'function') {
    const origLookup = lib.lookup.bind(lib);
    lib.lookup = (name, ctx) => {
      const hit = origLookup(name, ctx);
      return hit && hit.src ? { ...hit, src: toPredecodedAvatarUrl(hit.src) } : hit;
    };
  }
  if (typeof lib.variants === 'function') {
    const origVariants = lib.variants.bind(lib);
    lib.variants = (name) => {
      const list = origVariants(name);
      return Array.isArray(list)
        ? list.map((v) => (v && v.src ? { ...v, src: toPredecodedAvatarUrl(v.src) } : v))
        : list;
    };
  }

  const warmAll = () => {
    try {
      if (!Array.isArray(lib.people) || typeof lib.variants !== 'function') return;
      for (const personName of lib.people) {
        lib.variants(personName);
      }
    } catch (_) {}
  };
  if (typeof requestIdleCallback === 'function') {
    requestIdleCallback(warmAll, { timeout: 800 });
  } else {
    setTimeout(warmAll, 32);
  }
  return lib;
}

/** 包装 window.AOTUI.h 与 window.AOTUI.avatar，支持事件委托热更新与同步解码头像 */
export function patchAotUiKit(ui) {
  if (!ui || typeof ui !== 'object' || ui.__dlAotPatched) return ui;
  Object.defineProperty(ui, '__dlAotPatched', { value: true, enumerable: false });

  if (typeof ui.h === 'function') {
    const origH = ui.h.bind(ui);
    ui.h = (tag, attrs, ...kids) => {
      let passAttrs = attrs;
      let extracted = null;
      if (attrs && typeof attrs === 'object') {
        const keys = Object.keys(attrs);
        for (let i = 0; i < keys.length; i++) {
          const k = keys[i];
          if (k.length > 2 && k.startsWith('on') && typeof attrs[k] === 'function') {
            if (!extracted) {
              extracted = [];
              passAttrs = { ...attrs };
            }
            extracted.push([k.slice(2), attrs[k]]);
            delete passAttrs[k];
          }
        }
      }
      const el = origH(tag, passAttrs, ...kids);
      if (extracted && el) {
        for (let i = 0; i < extracted.length; i++) {
          bindAotReplaceableHandler(el, extracted[i][0], extracted[i][1]);
        }
      }
      return el;
    };
  }

  if (typeof ui.avatar === 'function') {
    const origAvatar = ui.avatar.bind(ui);
    ui.avatar = (person, opt) => {
      let nextOpt = opt;
      if (opt && typeof opt.src === 'string' && opt.src.startsWith('data:image/')) {
        nextOpt = { ...opt, src: toPredecodedAvatarUrl(opt.src) };
      }
      const el = origAvatar(person, nextOpt);
      upgradeAotImagesSync(el);
      return el;
    };
  }
  return ui;
}

function getElementAttrNames(el) {
  if (typeof el.getAttributeNames === 'function') return el.getAttributeNames();
  if (el.attributes && typeof el.attributes.length === 'number') {
    const out = [];
    for (let i = 0; i < el.attributes.length; i++) out.push(el.attributes[i].name);
    return out;
  }
  if (el.attrs instanceof Map) return Array.from(el.attrs.keys());
  return [];
}

function syncAotElementAttributes(liveEl, nextEl) {
  const liveNames = getElementAttrNames(liveEl);
  for (let i = liveNames.length - 1; i >= 0; i--) {
    const name = liveNames[i];
    if (!nextEl.hasAttribute(name)) liveEl.removeAttribute(name);
  }
  const nextNames = getElementAttrNames(nextEl);
  for (let i = 0; i < nextNames.length; i++) {
    const name = nextNames[i];
    const val = nextEl.getAttribute(name);
    if (val !== null && liveEl.getAttribute(name) !== val) {
      liveEl.setAttribute(name, val);
    }
  }
  // 兼容轻量测试环境自定义 style._props
  if (liveEl.style?._props instanceof Map && nextEl.style?._props instanceof Map) {
    liveEl.style._props.clear();
    for (const [k, v] of nextEl.style._props.entries()) {
      liveEl.style._props.set(k, v);
    }
  }
}

function isSvgElement(el) {
  if (!el || el.nodeType !== 1) return false;
  if (el.namespaceURI === SVG_NS) return true;
  const tag = String(el.tagName || '').toUpperCase();
  return tag === 'SVG' || tag === 'PATH' || tag === 'CIRCLE' || tag === 'RECT' || tag === 'POLYGON' || tag === 'G';
}

function isAtomicAotElement(el) {
  if (!el || el.nodeType !== 1) return false;
  const tag = String(el.tagName || '').toUpperCase();
  if (ATOMIC_FORM_TAGS.has(tag)) return true;
  const cls = el.classList;
  return Boolean(cls && (cls.contains('aoto-range') || cls.contains('aoto-msg')));
}

function firstAotStructuralClass(el) {
  const raw = el?.getAttribute?.('class') || '';
  if (!raw) return '';
  const parts = raw.split(/\s+/);
  for (let i = 0; i < parts.length; i++) {
    const p = parts[i];
    if (p.startsWith('aoto-') || p.startsWith('aot-')) return p;
  }
  return '';
}

function canMorphAotNode(liveNode, nextNode) {
  if (!liveNode || !nextNode) return false;
  if (liveNode.nodeType !== nextNode.nodeType) return false;
  if (liveNode.nodeType === 3) return true;
  if (liveNode.nodeType !== 1) return false;
  if (liveNode.tagName !== nextNode.tagName) return false;
  if ((liveNode.namespaceURI || '') !== (nextNode.namespaceURI || '')) return false;
  return firstAotStructuralClass(liveNode) === firstAotStructuralClass(nextNode);
}

function morphAotNode(liveNode, nextNode) {
  if (liveNode === nextNode) return;
  if (liveNode.nodeType === 3 && nextNode.nodeType === 3) {
    if (liveNode.nodeValue !== nextNode.nodeValue) {
      liveNode.nodeValue = nextNode.nodeValue;
    }
    return;
  }
  if (liveNode.nodeType !== 1 || nextNode.nodeType !== 1) {
    liveNode.replaceWith?.(nextNode);
    return;
  }

  if (isSvgElement(liveNode) || isSvgElement(nextNode)) {
    if ((liveNode.outerHTML || '') === (nextNode.outerHTML || '')) return;
    liveNode.replaceWith?.(nextNode);
    return;
  }

  if (isAtomicAotElement(liveNode) || isAtomicAotElement(nextNode)) {
    const doc = liveNode.ownerDocument;
    if (
      doc &&
      doc.activeElement === liveNode &&
      liveNode.tagName === nextNode.tagName &&
      ATOMIC_FORM_TAGS.has(String(liveNode.tagName).toUpperCase())
    ) {
      if (liveNode.value !== nextNode.value && nextNode.value !== undefined) {
        liveNode.value = nextNode.value;
      }
      return;
    }
    liveNode.replaceWith?.(nextNode);
    return;
  }

  if (String(liveNode.tagName).toUpperCase() === 'IMG') {
    syncAotElementAttributes(liveNode, nextNode);
    upgradeAotImagesSync(liveNode);
    return;
  }

  syncAotElementAttributes(liveNode, nextNode);
  syncAotHandlers(liveNode, nextNode);
  morphAotChildren(liveNode, Array.from(nextNode.childNodes || []));
}

function insertNodeBefore(parent, newNode, refNode) {
  if (typeof parent.insertBefore === 'function') {
    parent.insertBefore(newNode, refNode);
    return;
  }
  if (Array.isArray(parent.childNodes)) {
    if (newNode.parentNode && Array.isArray(newNode.parentNode.childNodes)) {
      const oldIdx = newNode.parentNode.childNodes.indexOf(newNode);
      if (oldIdx >= 0) newNode.parentNode.childNodes.splice(oldIdx, 1);
    }
    const idx = refNode ? parent.childNodes.indexOf(refNode) : -1;
    newNode.parentNode = parent;
    if (idx >= 0) parent.childNodes.splice(idx, 0, newNode);
    else parent.childNodes.push(newNode);
  }
}

function removeChildNode(parent, child) {
  if (typeof child?.remove === 'function') {
    child.remove();
    return;
  }
  if (typeof parent?.removeChild === 'function') {
    parent.removeChild(child);
    return;
  }
  if (Array.isArray(parent?.childNodes)) {
    const idx = parent.childNodes.indexOf(child);
    if (idx >= 0) {
      parent.childNodes.splice(idx, 1);
      child.parentNode = null;
    }
  }
}

function replaceChildNode(parent, oldNode, newNode) {
  if (typeof oldNode?.replaceWith === 'function') {
    oldNode.replaceWith(newNode);
    return;
  }
  if (typeof parent?.replaceChild === 'function') {
    parent.replaceChild(newNode, oldNode);
    return;
  }
  if (Array.isArray(parent?.childNodes)) {
    const idx = parent.childNodes.indexOf(oldNode);
    if (idx >= 0) {
      if (newNode.parentNode && Array.isArray(newNode.parentNode.childNodes)) {
        const oldIdx = newNode.parentNode.childNodes.indexOf(newNode);
        if (oldIdx >= 0) newNode.parentNode.childNodes.splice(oldIdx, 1);
      }
      newNode.parentNode = parent;
      parent.childNodes[idx] = newNode;
      oldNode.parentNode = null;
    }
  }
}

function morphAotChildren(parent, rawNodes) {
  const doc = parent.ownerDocument || (typeof document !== 'undefined' ? document : null);
  const nextList = [];
  for (let i = 0; i < rawNodes.length; i++) {
    const item = rawNodes[i];
    if (item == null) continue;
    if (typeof item === 'string' || typeof item === 'number') {
      if (doc && typeof doc.createTextNode === 'function') {
        nextList.push(doc.createTextNode(String(item)));
      }
    } else if (item.nodeType === 11 && item.childNodes) {
      nextList.push(...Array.from(item.childNodes));
    } else if (item.nodeType) {
      nextList.push(item);
    }
  }

  let liveIdx = 0;
  let ni = 0;
  while (ni < nextList.length) {
    const liveList = parent.childNodes;
    const live = liveList[liveIdx];
    const next = nextList[ni];

    if (!live) {
      if (typeof parent.appendChild === 'function') parent.appendChild(next);
      else if (typeof parent.append === 'function') parent.append(next);
      liveIdx++;
      ni++;
      continue;
    }

    if (canMorphAotNode(live, next)) {
      morphAotNode(live, next);
      liveIdx++;
      ni++;
      continue;
    }

    const nextLive = liveList[liveIdx + 1];
    if (nextLive && canMorphAotNode(nextLive, next)) {
      removeChildNode(parent, live);
      continue;
    }

    const afterNext = nextList[ni + 1];
    if (afterNext && canMorphAotNode(live, afterNext)) {
      insertNodeBefore(parent, next, live);
      liveIdx++;
      ni++;
      continue;
    }

    replaceChildNode(parent, live, next);
    liveIdx++;
    ni++;
  }

  while (parent.childNodes.length > liveIdx) {
    const tail = parent.childNodes[parent.childNodes.length - 1];
    removeChildNode(parent, tail);
  }
}

function serializeDockNode(node) {
  if (!node) return '';
  if (node.nodeType === 3) return node.nodeValue || '';
  if (node.nodeType !== 1) return '';
  const cls = node.getAttribute?.('class') || '';
  const dataK = node.getAttribute?.('data-k') || '';
  const dataLow = node.hasAttribute?.('data-low') ? '1' : '0';
  const dataTheme = node.getAttribute?.('data-aot-theme') || '';
  const dataDead = node.hasAttribute?.('data-dead') ? '1' : '0';
  const styleTxt = node.getAttribute?.('style') || '';
  const src = node.tagName === 'IMG' ? (node.getAttribute?.('src') || '') : '';
  let childParts = '';
  const kids = node.childNodes || [];
  for (let i = 0; i < kids.length; i++) {
    childParts += serializeDockNode(kids[i]);
  }
  return `<${node.tagName}:${cls}:${dataK}:${dataLow}:${dataTheme}:${dataDead}:${styleTxt}:${src}>${childParts}</>`;
}

function computeDockSignature(nodes) {
  let out = '';
  for (let i = 0; i < nodes.length; i++) {
    out += serializeDockNode(nodes[i]);
  }
  return out;
}

function syncDockInteractiveAttrs(liveDock, nextNodes) {
  const findByClass = (list, cls) => {
    for (let i = 0; i < list.length; i++) {
      const n = list[i];
      if (n && n.nodeType === 1 && n.classList?.contains(cls)) return n;
    }
    return null;
  };
  for (const cls of ['aot-dock-main', 'aot-dock-toggle']) {
    const liveBtn = findByClass(liveDock.children, cls);
    const nextBtn = findByClass(nextNodes, cls);
    if (!liveBtn || !nextBtn) continue;
    for (const attr of ['aria-expanded', 'title', 'aria-label']) {
      const val = nextBtn.getAttribute(attr);
      if (val === null) liveBtn.removeAttribute(attr);
      else if (liveBtn.getAttribute(attr) !== val) liveBtn.setAttribute(attr, val);
    }
  }
}

function computeTabsStructureSignature(nodes) {
  const parts = [];
  for (let i = 0; i < nodes.length; i++) {
    const n = nodes[i];
    if (!n || n.nodeType !== 1) continue;
    const hasSvg = Boolean(n.querySelector?.('svg'));
    const cond = n.hasAttribute?.('data-cond') ? '1' : '0';
    parts.push(`${n.textContent || ''}|${cond}|${hasSvg ? '1' : '0'}`);
  }
  return parts.join('||');
}

function recycleLiveBodyImages(liveContainer, nextNodes) {
  if (!liveContainer || typeof liveContainer.querySelectorAll !== 'function') return;
  const oldImgs = liveContainer.querySelectorAll('img');
  if (!oldImgs.length) return;

  const poolByKey = new Map();
  for (const oldImg of oldImgs) {
    const src = oldImg.getAttribute('src') || '';
    if (!src) continue;
    const key = `${src}\u0000${oldImg.getAttribute('class') || ''}\u0000${oldImg.getAttribute('style') || ''}`;
    let list = poolByKey.get(key);
    if (!list) {
      list = [];
      poolByKey.set(key, list);
    }
    list.push(oldImg);
  }
  if (!poolByKey.size) return;

  for (let i = 0; i < nextNodes.length; i++) {
    const root = nextNodes[i];
    if (!root || typeof root.querySelectorAll !== 'function') continue;
    const nextImgs = Array.from(root.querySelectorAll('img'));
    for (const nextImg of nextImgs) {
      const src = nextImg.getAttribute('src') || '';
      if (!src) continue;
      const key = `${src}\u0000${nextImg.getAttribute('class') || ''}\u0000${nextImg.getAttribute('style') || ''}`;
      const list = poolByKey.get(key);
      if (list && list.length > 0 && typeof nextImg.replaceWith === 'function') {
        const reused = list.pop();
        const alt = nextImg.getAttribute('alt');
        if (alt !== null && reused.getAttribute('alt') !== alt) reused.setAttribute('alt', alt);
        nextImg.replaceWith(reused);
      }
    }
  }
}

/**
 * 为 Element.prototype.replaceChildren 安装针对 .aoto-root（入团档案/开局层）与 #aot-root（状态栏）的无感防抖桥接，
 * 宿主和其他角色卡节点 0 开销原样直通。
 */
export function installAotReplaceChildrenStabilizer(ElementProto = typeof Element !== 'undefined' ? Element.prototype : null) {
  if (!ElementProto || typeof ElementProto.replaceChildren !== 'function' || ElementProto.__dlAotReplaceStabilized) {
    return;
  }
  const origReplaceChildren = ElementProto.replaceChildren;
  Object.defineProperty(ElementProto, '__dlAotReplaceStabilized', { value: true, enumerable: false });

  ElementProto.replaceChildren = function patchedAotReplaceChildren(...nodes) {
    const cls = this?.classList;
    if (!cls) return origReplaceChildren.apply(this, nodes);

    // 1. 开局建档层（.aoto-root「入团档案」及「档案柜」）就地增量调和与防闪烁
    if (
      (cls.contains('aoto-scroll') ||
        cls.contains('aoto-side') ||
        cls.contains('aoto-rail') ||
        cls.contains('aoto-brand') ||
        cls.contains('aoto-count') ||
        cls.contains('aoto-btn') ||
        cls.contains('aoto-save-list')) &&
      this.closest?.('.aoto-root')
    ) {
      for (let i = 0; i < nodes.length; i++) {
        const n = nodes[i];
        if (n && n.nodeType === 1) upgradeAotImagesSync(n);
      }

      if (cls.contains('aoto-save-list')) {
        recycleLiveBodyImages(this, nodes);
        return origReplaceChildren.apply(this, nodes);
      }

      if (cls.contains('aoto-scroll')) {
        for (let i = 0; i < nodes.length; i++) {
          const n = nodes[i];
          if (n && n.nodeType === 1 && n.classList?.contains('aoto-page-in')) {
            n.classList.remove('aoto-page-in');
          }
        }
        const liveWrap = this.childElementCount === 1 ? this.firstElementChild : null;
        const nextWrap = nodes.length === 1 && nodes[0]?.nodeType === 1 ? nodes[0] : null;
        const liveStepNo = liveWrap?.querySelector?.('.aoto-head-n')?.textContent || '';
        const nextStepNo = nextWrap?.querySelector?.('.aoto-head-n')?.textContent || '';
        if (liveWrap && nextWrap && liveStepNo && liveStepNo === nextStepNo) {
          syncAotElementAttributes(liveWrap, nextWrap);
          syncAotHandlers(liveWrap, nextWrap);
          morphAotChildren(liveWrap, Array.from(nextWrap.childNodes || []));
          return;
        }
        recycleLiveBodyImages(this, nodes);
        return origReplaceChildren.apply(this, nodes);
      }

      if (this.childNodes && this.childNodes.length > 0 && nodes.length > 0) {
        morphAotChildren(this, nodes);
        return;
      }
      return origReplaceChildren.apply(this, nodes);
    }

    // 2. 局内状态栏（#aot-root）结构比对与已解码头像复用
    if (
      (cls.contains('aot-dock') ||
        cls.contains('aot-tabs') ||
        cls.contains('aot-brand') ||
        cls.contains('aot-watermark') ||
        cls.contains('aot-body')) &&
      this.closest?.('#aot-root')
    ) {
      for (let i = 0; i < nodes.length; i++) {
        const n = nodes[i];
        if (n && n.nodeType === 1) upgradeAotImagesSync(n);
      }

      if (cls.contains('aot-dock') && nodes.length > 0) {
        const sig = computeDockSignature(nodes);
        if (this.childElementCount === nodes.length && this.__dlAotDockSig === sig) {
          syncDockInteractiveAttrs(this, nodes);
          return;
        }
        this.__dlAotDockSig = sig;
        return origReplaceChildren.apply(this, nodes);
      }

      if ((cls.contains('aot-watermark') || cls.contains('aot-brand')) && nodes.length > 0) {
        const sig = nodes.map((n) => n?.outerHTML || n?.textContent || '').join('');
        if (this.childElementCount === nodes.length && this.__dlAotStaticSig === sig) return;
        this.__dlAotStaticSig = sig;
        return origReplaceChildren.apply(this, nodes);
      }

      if (cls.contains('aot-tabs') && nodes.length > 0) {
        const sig = computeTabsStructureSignature(nodes);
        if (this.childElementCount === nodes.length && this.__dlAotTabsSig === sig) {
          for (let i = 0; i < nodes.length; i++) {
            const liveTab = this.children[i];
            const nextTab = nodes[i];
            if (!liveTab || !nextTab) continue;
            for (const attr of ['aria-selected', 'tabindex']) {
              const val = nextTab.getAttribute(attr);
              if (val !== null && liveTab.getAttribute(attr) !== val) {
                liveTab.setAttribute(attr, val);
              }
            }
          }
          return;
        }
        this.__dlAotTabsSig = sig;
        return origReplaceChildren.apply(this, nodes);
      }

      if (cls.contains('aot-body')) {
        for (let i = 0; i < nodes.length; i++) {
          const n = nodes[i];
          if (n && n.nodeType === 1 && n.classList?.contains('aot-page-in')) {
            n.classList.remove('aot-page-in');
          }
        }
        recycleLiveBodyImages(this, nodes);
        return origReplaceChildren.apply(this, nodes);
      }
    }
    return origReplaceChildren.apply(this, nodes);
  };
}

/** 初始化《进击的巨人》宿主级防闪烁兼容钩子 */
export function initAotAppCompat(win = typeof window !== 'undefined' ? window : null) {
  if (!win || win.__dlAotCompatInitialized) return;
  Object.defineProperty(win, '__dlAotCompatInitialized', { value: true, enumerable: false, configurable: true });

  if (win.Element?.prototype) {
    installAotReplaceChildrenStabilizer(win.Element.prototype);
  }

  // 拦截或包装 window.AOTUI 单例，确保后续加载的进击楼层/状态栏/开局脚本全部继承可替换事件委托槽与同步解码头像
  try {
    let currentUi = win.AOTUI ? patchAotUiKit(win.AOTUI) : undefined;
    const desc = Object.getOwnPropertyDescriptor(win, 'AOTUI');
    if (!desc || desc.configurable !== false) {
      Object.defineProperty(win, 'AOTUI', {
        configurable: true,
        enumerable: true,
        get() {
          return currentUi;
        },
        set(val) {
          currentUi = val ? patchAotUiKit(val) : val;
        },
      });
    }
  } catch (_) {
    if (win.AOTUI) patchAotUiKit(win.AOTUI);
  }

  const syncAvatars = () => {
    try {
      if (win.AOTAvatars) patchAotAvatarsLibrary(win.AOTAvatars);
      if (win.AOTUI) patchAotUiKit(win.AOTUI);
      const aotRoot = win.document?.getElementById?.('aot-root');
      if (aotRoot) upgradeAotImagesSync(aotRoot);
      const aotoRoot = win.document?.querySelector?.('.aoto-root');
      if (aotoRoot) upgradeAotImagesSync(aotoRoot);
    } catch (_) {}
  };

  syncAvatars();
  win.addEventListener?.('aot-avatars-ready', syncAvatars);
  win.addEventListener?.('aot-skin-changed', () => {
    const aotRoot = win.document?.getElementById?.('aot-root');
    if (aotRoot) upgradeAotImagesSync(aotRoot);
    const aotoRoot = win.document?.querySelector?.('.aoto-root');
    if (aotoRoot) upgradeAotImagesSync(aotoRoot);
  });
}
