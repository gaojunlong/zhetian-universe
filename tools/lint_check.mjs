#!/usr/bin/env node
/**
 * 「咕咕宇宙」L1 零依赖静态检查门禁（v2.3.5）：
 * 1. JS 语法检查（node --check）
 * 2. ES Module 相对路径与具名导入存在性校验（拦截漏导入/拼写错误）
 * 3. version.json / AndroidManifest.xml / public/ 版本号一致性校验
 * 4. 原生层与流式直通基线护栏校验（高刷申请 + ST_INTERNAL_KEYS + identity 编码 + Range 支持 + 禁通配 CORS）
 * 5. 10 套内置角色卡（含 zhoushu）+ 22 个 SillyTavern 1.19.1 桥接模块 + 千层冷热分片/沙箱池化/v2.3.1–v2.3.5 宿主兼容防回归护栏
 * 6. 源码卫生检查（拦截意外写入的 0x00 NUL 空字节与悬空 __dl* 桥接钩子）
 */
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const VERSION = JSON.parse(fs.readFileSync(path.join(ROOT, 'version.json'), 'utf8'));

const errors = [];
const checkedFiles = [];

function walkJs(dir, skip = new Set()) {
  if (!fs.existsSync(dir)) return [];
  const out = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    if (skip.has(entry.name)) continue;
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      out.push(...walkJs(full, skip));
    } else if (entry.name.endsWith('.js') || entry.name.endsWith('.mjs')) {
      out.push(full);
    }
  }
  return out;
}

const frameworkJs = [
  ...walkJs(path.join(ROOT, 'public'), new Set(['data', 'scripts', 'vendor'])),
  ...walkJs(path.join(ROOT, 'tools'), new Set(['__pycache__'])),
  ...walkJs(path.join(ROOT, 'tests')),
];

// 1. Syntax check via node --check
for (const fp of frameworkJs) {
  const rel = path.relative(ROOT, fp);
  checkedFiles.push(rel);
  try {
    execFileSync(process.execPath, ['--check', fp], { stdio: 'pipe' });
  } catch (err) {
    errors.push(`[syntax] ${rel}: ${err.stderr?.toString().trim() || err.message}`);
  }
}

// 2. Relative ESM import path & named export check
const exportCache = new Map();
function getExportedNames(fp) {
  if (exportCache.has(fp)) return exportCache.get(fp);
  const src = fs.readFileSync(fp, 'utf8');
  const names = new Set();
  for (const m of src.matchAll(/\bexport\s+(?:async\s+)?(?:function|class|const|let|var)\s+([A-Za-z_$][\w$]*)/g)) {
    names.add(m[1]);
  }
  for (const m of src.matchAll(/\bexport\s*\{([^}]+)\}/g)) {
    for (const part of m[1].split(',')) {
      const cleaned = part.trim();
      if (!cleaned) continue;
      const asMatch = cleaned.match(/\bas\s+([A-Za-z_$][\w$]*)$/);
      names.add(asMatch ? asMatch[1] : cleaned);
    }
  }
  exportCache.set(fp, names);
  return names;
}

const importRe = /^\s*import\s+(?:(\*\s+as\s+[A-Za-z_$][\w$]*)|(\{[^}]*\})|([A-Za-z_$][\w$]*))?\s*(?:,\s*(\{[^}]*\}))?\s*(?:from\s+)?['"](\.[^'"]+)['"]/gm;

for (const fp of frameworkJs) {
  const rel = path.relative(ROOT, fp);
  const src = fs.readFileSync(fp, 'utf8');
  for (const m of src.matchAll(importRe)) {
    const rawSpec = m[5];
    const cleanSpec = rawSpec.split('?')[0].split('#')[0];
    const target = path.resolve(path.dirname(fp), cleanSpec);
    if (!fs.existsSync(target)) {
      errors.push(`[import-missing] ${rel} -> ${rawSpec} (解析路径不存在)`);
      continue;
    }
    const namedBlock = m[2] || m[4];
    if (namedBlock) {
      const exported = getExportedNames(target);
      const inner = namedBlock.slice(1, -1);
      for (const item of inner.split(',')) {
        const cleaned = item.trim();
        if (!cleaned) continue;
        const origName = cleaned.split(/\s+as\s+/)[0].trim();
        if (origName && !exported.has(origName)) {
          errors.push(
            `[import-symbol] ${rel} 导入了 ${origName}，但 ${path.relative(ROOT, target)} 未导出该符号`
          );
        }
      }
    }
  }
}

// 3. Version consistency across version.json, AndroidManifest.xml, and public/
const manifest = fs.readFileSync(path.join(ROOT, 'android-native', 'AndroidManifest.xml'), 'utf8');
const expectedName = VERSION.versionName;
const expectedCode = String(VERSION.versionCode);
if (!manifest.includes(`android:versionName="${expectedName}"`)) {
  errors.push(`[version] AndroidManifest.xml versionName 与 version.json (${expectedName}) 不一致`);
}
if (!manifest.includes(`android:versionCode="${expectedCode}"`)) {
  errors.push(`[version] AndroidManifest.xml versionCode 与 version.json (${expectedCode}) 不一致`);
}

const publicHtmlAndJs = [
  path.join(ROOT, 'public', 'index.html'),
  ...walkJs(path.join(ROOT, 'public'), new Set(['data', 'scripts', 'vendor'])),
];
const queryVerRe = /\?v=([0-9]+\.[0-9]+(?:\.[0-9]+)?[a-z0-9._-]*)/g;
const appVerRe = /appVersion\s*[:=]\s*['"]([^'"]+)['"]/g;
const legacyVerRe = /4\.12\.2[a-z][a-z0-9]*/g;
for (const fp of publicHtmlAndJs) {
  const rel = path.relative(ROOT, fp);
  const src = fs.readFileSync(fp, 'utf8');
  for (const m of src.matchAll(queryVerRe)) {
    if (m[1] !== expectedName) {
      errors.push(`[version] ${rel} 发现过时资源版本号 ?v=${m[1]}，期望 ${expectedName}`);
    }
  }
  for (const m of src.matchAll(appVerRe)) {
    if (m[1] !== expectedName) {
      errors.push(`[version] ${rel} 发现过时 appVersion=${m[1]}，期望 ${expectedName}`);
    }
  }
  for (const m of src.matchAll(legacyVerRe)) {
    if (m[0] !== expectedName) {
      errors.push(`[version] ${rel} 发现旧格式版本号 ${m[0]}，期望 ${expectedName}`);
    }
  }
}

// 4. Native Android & streaming passthrough guardrails
const mainAct = fs.readFileSync(
  path.join(ROOT, 'android-native/src/com/zhetian/universe/app/MainActivity.java'),
  'utf8'
);
if (!mainAct.includes('preferredDisplayModeId') || !mainAct.includes('requestHighestRefreshRate')) {
  errors.push('[native] MainActivity.java 缺少高刷新率申请逻辑');
}
const proxyJava = fs.readFileSync(
  path.join(ROOT, 'android-native/src/com/zhetian/universe/app/UpstreamProxyHandler.java'),
  'utf8'
);
if (!proxyJava.includes('"type"')) {
  errors.push('[native] UpstreamProxyHandler.java ST_INTERNAL_KEYS 未包含 "type"');
}
if (!proxyJava.includes('Accept-Encoding", "identity"')) {
  errors.push('[native] UpstreamProxyHandler.java 缺少流式直通 Accept-Encoding: identity 护栏');
}
const llmClientJs = fs.readFileSync(path.join(ROOT, 'public/core/llm-client.js'), 'utf8');
if (!llmClientJs.includes('STREAM_IDLE_TIMEOUT_MS')) {
  errors.push('[streaming] public/core/llm-client.js 缺少流式空闲超时基线常量 STREAM_IDLE_TIMEOUT_MS');
}
const assetServerJava = fs.readFileSync(
  path.join(ROOT, 'android-native/src/com/zhetian/universe/app/LocalAssetServer.java'),
  'utf8'
);
if (assetServerJava.includes('Access-Control-Allow-Origin: *')) {
  errors.push('[native] LocalAssetServer.java 不应返回通配符 Access-Control-Allow-Origin: *');
}
if (!assetServerJava.includes('PREFERRED_PORT = 18925;')) {
  errors.push('[native] LocalAssetServer.java 独立版固定端口必须为 18925（避免与咕咕宇宙 18923 冲突）');
}
const otaManagerJava = fs.readFileSync(
  path.join(ROOT, 'android-native/src/com/zhetian/universe/app/OtaUpdateManager.java'),
  'utf8'
);
if (!otaManagerJava.includes('DEFAULT_BASE_URL = "https://gaojunlong.github.io/zhetian-universe/ota/";')) {
  errors.push('[ota] OtaUpdateManager.java 独立版默认更新源必须指向 https://gaojunlong.github.io/zhetian-universe/ota/');
}
const platformJs = fs.readFileSync(path.join(ROOT, 'public/core/platform.js'), 'utf8');
if (!platformJs.includes("baseUrl: 'https://gaojunlong.github.io/zhetian-universe/ota/'") || platformJs.includes('ota.00520.cc.cd')) {
  errors.push('[ota] public/core/platform.js 独立版默认更新源必须指向 https://gaojunlong.github.io/zhetian-universe/ota/ 且不应指向原版 ota.00520.cc.cd');
}

// 5. Built-in Zhetian standalone card, 22 SillyTavern bridge scripts, 1,000+ floor & compat architecture guardrails
const requiredCardMetas = [
  'public/data/card_meta.json',
];
for (const relMeta of requiredCardMetas) {
  if (!fs.existsSync(path.join(ROOT, relMeta))) {
    errors.push(`[builtin-card] 缺失内置角色卡元数据文件: ${relMeta}`);
  }
}

const requiredStBridgeScripts = [
  'PromptManager.js', 'RossAscends-mods.js', 'authors-note.js', 'chats.js',
  'constants.js', 'custom-request.js', 'events.js', 'extensions.js',
  'macros.js', 'openai.js', 'personas.js', 'popup.js', 'power-user.js',
  'preset-manager.js', 'reasoning.js', 'slash-commands.js', 'st-context.js',
  'swipe-picker.js', 'user.js', 'utils.js', 'variables.js', 'world-info.js',
];
for (const bName of requiredStBridgeScripts) {
  const bPath = path.join(ROOT, 'public/scripts', bName);
  if (!fs.existsSync(bPath)) {
    errors.push(`[st-bridge] 缺失第三方拓展桥接脚本 public/scripts/${bName}`);
  }
}

const coldStorePath = path.join(ROOT, 'public/core/chat-cold-store.js');
const iframePoolPath = path.join(ROOT, 'public/app/iframe-pool.js');
if (!fs.existsSync(coldStorePath) || !fs.readFileSync(coldStorePath, 'utf8').includes('COLD_VARS_DB_NAME')) {
  errors.push('[thousand-floor] 缺失千层分片与 MVU 冷表引擎 public/core/chat-cold-store.js');
}
if (!fs.existsSync(iframePoolPath)) {
  errors.push('[thousand-floor] 缺失前端沙箱视口池化引擎 public/app/iframe-pool.js');
} else {
  const iframePoolSrc = fs.readFileSync(iframePoolPath, 'utf8');
  if (!iframePoolSrc.includes('MAX_ACTIVE_IFRAMES')) {
    errors.push('[thousand-floor] public/app/iframe-pool.js 缺失 MAX_ACTIVE_IFRAMES 上限常量');
  }
  for (const sym of ['beginBatchMount', 'endBatchMount', 'syncVisibleParked']) {
    if (!iframePoolSrc.includes(sym)) {
      errors.push(`[thousand-floor] public/app/iframe-pool.js 缺失批量挂载/视口池配额护栏 ${sym}`);
    }
  }
}
const chatu8CompatPath = path.join(ROOT, 'public/compat/chatu8-app-compat.js');
if (!fs.existsSync(chatu8CompatPath)) {
  errors.push('[compat] 缺失智绘姬宿主兼容层模块 public/compat/chatu8-app-compat.js');
} else {
  const chatu8Exports = getExportedNames(chatu8CompatPath);
  for (const sym of ['initChatu8AppCompat', 'closeTopChatu8Layer']) {
    if (!chatu8Exports.has(sym)) {
      errors.push(`[compat] public/compat/chatu8-app-compat.js 缺失核心导出符号 ${sym}`);
    }
  }
}
const twintailCompatPath = path.join(ROOT, 'public/compat/twintail-app-compat.js');
if (!fs.existsSync(twintailCompatPath)) {
  errors.push('[compat] 缺失双马尾宿主兼容层模块 public/compat/twintail-app-compat.js');
} else {
  const twintailExports = getExportedNames(twintailCompatPath);
  for (const sym of ['initTwintailAppCompat', 'closeTopTwintailLayer']) {
    if (!twintailExports.has(sym)) {
      errors.push(`[compat] public/compat/twintail-app-compat.js 缺失核心导出符号 ${sym}`);
    }
  }
}
const baibaiCompatPath = path.join(ROOT, 'public/compat/baibai-app-compat.js');
if (!fs.existsSync(baibaiCompatPath)) {
  errors.push('[compat] 缺失柏宝书宿主兼容层模块 public/compat/baibai-app-compat.js');
} else {
  const baibaiExports = getExportedNames(baibaiCompatPath);
  for (const sym of ['closeTopBaibaiLayer']) {
    if (!baibaiExports.has(sym)) {
      errors.push(`[compat] public/compat/baibai-app-compat.js 缺失核心导出符号 ${sym}`);
    }
  }
}
const jjkCompatPath = path.join(ROOT, 'public/compat/jjk-app-compat.js');
if (!fs.existsSync(jjkCompatPath)) {
  errors.push('[compat] 缺失咒术回战宿主兼容层模块 public/compat/jjk-app-compat.js');
} else {
  const jjkExports = getExportedNames(jjkCompatPath);
  for (const sym of ['initJjkAppCompat', 'closeTopJjkLayer', 'syncJjkPanelSpace']) {
    if (!jjkExports.has(sym)) {
      errors.push(`[compat] public/compat/jjk-app-compat.js 缺失核心导出符号 ${sym}`);
    }
  }
  const jjkSrc = fs.readFileSync(jjkCompatPath, 'utf8');
  if (!jjkSrc.includes('jjkph-models')) {
    errors.push('[compat] public/compat/jjk-app-compat.js 缺失小手机模型列表选择器 jjkph-models');
  }
}
const zhetianCompatPath = path.join(ROOT, 'public/compat/zhetian-app-compat.js');
if (!fs.existsSync(zhetianCompatPath)) {
  errors.push('[compat] 缺失遮天宇宙宿主兼容层模块 public/compat/zhetian-app-compat.js');
} else {
  const zhetianExports = getExportedNames(zhetianCompatPath);
  for (const sym of ['initZhetianAppCompat', 'closeTopZhetianLayer']) {
    if (!zhetianExports.has(sym)) {
      errors.push(`[compat] public/compat/zhetian-app-compat.js 缺失核心导出符号 ${sym}`);
    }
  }
}

// v2.3.1–v2.3.5 host compatibility invariants
const globalsBridgeSrc = fs.readFileSync(path.join(ROOT, 'public/shim/tavern/globals-bridge.js'), 'utf8');
for (const token of ['__dlRegisterShadowHook', 'data-cygf-workshop', 'animation-play-state: running !important']) {
  if (!globalsBridgeSrc.includes(token)) {
    errors.push(`[compat] public/shim/tavern/globals-bridge.js 缺失宿主防回归不变量 ${token}`);
  }
}
const appJsSrc = fs.readFileSync(path.join(ROOT, 'public/app.js'), 'utf8');
if (!appJsSrc.includes('data-cygf-workshop') || !appJsSrc.includes("addEventListener('message'")) {
  errors.push('[compat] public/app.js 缺失工坊 ShadowRoot 豁免或跨域 iframe message 唤醒护栏');
}
const localApiProxySrc = fs.readFileSync(path.join(ROOT, 'public/core/local-api-proxy.js'), 'utf8');
for (const token of ['__twintailFetchWrapper__', '_isLocalVirtualApiRoute']) {
  if (!localApiProxySrc.includes(token)) {
    errors.push(`[compat] public/core/local-api-proxy.js 缺失双马尾 fetch 透传/本地虚拟 API 直通护栏 ${token}`);
  }
}
const extEngineSrc = fs.readFileSync(path.join(ROOT, 'public/shim/extension-engine.js'), 'utf8');
for (const token of ['ensureExtensionAsset', '_shouldFallbackToBlobOnSwImportError']) {
  if (!extEngineSrc.includes(token)) {
    errors.push(`[compat] public/shim/extension-engine.js 缺失扩展缺文件自愈或 SW 导入异常分流护栏 ${token}`);
  }
}

// 6. Source hygiene: forbid accidental NUL (0x00) bytes in framework text files
const textScanDirs = [
  path.join(ROOT, 'public'),
  path.join(ROOT, 'tools'),
  path.join(ROOT, 'tests'),
  path.join(ROOT, 'android-native/src'),
];
function walkTextFiles(dir, skip = new Set()) {
  if (!fs.existsSync(dir)) return [];
  const out = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    if (skip.has(entry.name)) continue;
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) out.push(...walkTextFiles(full, skip));
    else if (/\.(?:m?js|ts|py|java|html|css|xml|sh)$/i.test(entry.name)) out.push(full);
  }
  return out;
}
for (const baseDir of textScanDirs) {
  const skip = baseDir.endsWith('public') ? new Set(['data', 'vendor']) : new Set(['__pycache__', 'build_tmp']);
  for (const fp of walkTextFiles(baseDir, skip)) {
    const buf = fs.readFileSync(fp);
    if (buf.includes(0)) {
      errors.push(`[encoding] ${path.relative(ROOT, fp)} 包含非法 0x00 空字节`);
    }
  }
}

// 7. Global __dl* hook pairing check across framework JS (prevent dangling refactored hooks)
const externalOptionalGlobals = new Set([
  '__dlOnOtaEvent',
  '__dlOnNativeResume',
  '__dlMigrationReloading',
  '__dlCleanupIframe',
]);
const assignedDlGlobals = new Set();
const readDlGlobals = new Map();
const appFrameworkJs = walkJs(path.join(ROOT, 'public'), new Set(['data', 'scripts', 'vendor']));
for (const fp of appFrameworkJs) {
  const rel = path.relative(ROOT, fp);
  const src = fs.readFileSync(fp, 'utf8');
  for (const m of src.matchAll(/(?:window|globalThis|target|self)\.(__dl[A-Za-z0-9_]+)\s*=(?!=)/g)) {
    assignedDlGlobals.add(m[1]);
  }
  for (const m of src.matchAll(/(?:window|globalThis|target|self)(?:\?\.|\.)(__dl[A-Za-z0-9_]+)/g)) {
    const sym = m[1];
    if (!readDlGlobals.has(sym)) readDlGlobals.set(sym, rel);
  }
}
for (const [sym, firstRel] of readDlGlobals.entries()) {
  if (!assignedDlGlobals.has(sym) && !externalOptionalGlobals.has(sym)) {
    errors.push(`[global-bridge] ${firstRel} 读取了未在框架内挂载的全局符号 ${sym}`);
  }
}

if (errors.length > 0) {
  console.error(`[lint_check] 发现 ${errors.length} 个静态检查错误:`);
  for (const e of errors) console.error('  -', e);
  process.exit(1);
}

console.log(
  `[lint_check] 通过: 已校验 ${checkedFiles.length} 个 JS 文件（语法 + ESM 导入符号 + v${expectedName} 版本一致 + 原生/千层护栏）`
);
