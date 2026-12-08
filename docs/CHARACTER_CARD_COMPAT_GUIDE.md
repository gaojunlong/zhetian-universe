# 角色卡与酒馆生态插件兼容方案（v2.3.5 工程规范）

> 适用工程：`com.gugu.universe.app`（对齐 SillyTavern `1.19.1` + `JS-Slash-Runner` `4.12.2` + `ST-Prompt-Template` + `Zod 4`，`v2.3` 底包 / `v2.3.5+` 轻量热更基线）  
> 沉淀来源：《斗罗宇宙》（v2.2.0）、《火影忍者》（NR*）、《进击的巨人》（AOT*）、《一人之下》（YR*）、《鬼灭之刃》（KM*）、《咒术回战》（v1.1.1，JJK*）、《蛊真人》（v1.2.4）、《龙族 remake：世界的重启》、《Re:0 从零开始的异世界生活》、《狐妖小红娘》十套内置重型角色卡，《斗罗状态栏编辑器》（v2.4.5 双端模组），以及酒馆助手、提示词模板、柏宝书（`ST-BaiBai-Book` v1.3.5）、Ny八股去除器、绘绘预设、正文自动重写、故事神谕、智绘姬（`st-chatu8` v3.2.4）与双马尾插件（v5.3.0）实测适配经验。

---

## 一、产品边界与三大核心工程红线（严禁触碰）

1. **App 端不提供手动导入角色卡功能（仅走拆包内置体系）**
   - `public/ui/card-modal.js` 固定锁定 `export const CARD_IMPORT_ENABLED = false;`，App 界面不开放玩家手动导入 `.json/.png/.charx` 角色卡入口；所有角色卡均须经过标准拆包体检、宿主兼容适配与门禁回归测试后内置于 `public/data/<slug>/`，运行时按 `card:<cardId>:` 命名空间严格隔离存档、脚本变量与世界书状态。
   - `public/core/card-manager.js` 的 `deleteCard(cardId)` 必须同时拦截默认旗舰卡 `DEFAULT_CARD_ID` 与全部内置扩展卡 `getBundledExtraCard(cardId)`，防止误删内置卡导致玩家存档与冷变量被清空。
2. **严禁直接魔改内置角色卡原始资产**
   - `public/data/**` 与 `public/scripts/00_*.js .. 23_*.js` 属于角色卡原作资产，修复兼容性、原卡跨脚本 ID 错配、性能或移动端 UI 冲突时，**必须在宿主兼容层解决**（`public/shim/`、`public/core/`、`public/app/`、`public/compat/`、`public/styles/`），严禁直接手改卡内脚本引入连锁回归 Bug。
3. **严禁改动原生流式直通基线与跨卡存档隔离**
   - `public/core/llm-client.js` 与 `android-native/src/com/gugu/universe/app/UpstreamProxyHandler.java` 已锁定为纯净 SSE 直通基线（保留 `Accept-Encoding: identity`、`600000ms` 10 分钟空闲超时、假流式整包 JSON 自动兜底、`ctrl.signal + reader.cancel()` `0ms` 秒停与双马尾 `\uXXXX` 线缆级透传），不得加入人为缓冲或伪流式拆分。
   - 斗罗专属存档自愈逻辑（如 `repairDouluoChatStateIfDamaged`）必须严格限定 `cardId === 'douluo_default'`（或卡名含 `斗罗`），严禁触发在其他内置角色卡上污染 `chatVariables`。

---

## 二、当前十大内置角色卡与核心宿主模组基线（v2.3.5）

| 卡 ID / 模组 | 目录与脚本前缀 | 资产规模与引擎特征 | 关键宿主适配点 |
| :--- | :--- | :--- | :--- |
| `douluo_default`（《斗罗宇宙》v2.2.0） | `./data` + `./scripts/s00..s23.js` | `1395` 条世界书（`28` 分片）、`24` 脚本、`3` 正则 | 官方干净世界书合并、15+1 主题桥接、小手机游标夹紧、孤儿禁用自愈、配乐外置 |
| `builtin_huoying`（《火影忍者》） | `./data/huoying`（`n00..n07.js`） | `862` 条世界书（`18` 分片）、`8` 脚本、`2` 占位正则 | `naruto-statusbar:v1` 窄屏 `motion: 'low'`、快捷栏 4 按钮、五级 `onBack`、通灵传书游标夹紧 |
| `builtin_jinji`（《进击的巨人》） | `./data/jinji`（`a00..a06.js`） + `compat/aot-app-compat.js` | `214` 条世界书（`5` 分片）、`7` 脚本、`2` 占位正则 | `AOT_WINDOW_SCRIPT_ID` 旧 ID 映射、`aot-app-compat.js` 开局「入团档案」(`.aoto-root`) 与状态栏 (`#aot-root`) 全场景防闪烁（`AOTUI.h` 可替换事件委托槽 + 同步表单/侧栏/步骤条就地增量 DOM Morph + Base64 转预解码 Blob URL `decoding="sync"` + 同源 `<img>` 跨帧复用 + 禁 `feTurbulence` 重混与背景雷光滤镜）、五级 `onBack`、羊皮纸 `color-mix()` 托底 |
| `builtin_yiren`（《一人之下》） | `./data/yiren`（`y00..y07.js`） | `1431` 条世界书（`29` 分片）、`8` 脚本、`2` 占位正则 | `yr-statusbar:v1` 窄屏 `motion: 'off'`、快捷栏 4 按钮、五级 `onBack`（优先从可见 `yrwPanel`/`yrwLayer` 容器找关闭按钮）、异人通讯 `proLast`/`forum.lastFloor` 游标夹紧、0 楼未开局封面 `.yro-cv` 隐式网格列 `minmax(0, 1fr)` 防窄屏右偏裁切及 `.yro-mounted/.yro-cvbox/.yro-cv` 去气泡边距、老 WebView `color-mix()` 托底 |
| `builtin_guimie`（《鬼灭之刃》） | `./data/guimie`（`k00..k07.js`） | `201` 条世界书（`5` 分片）、`8` 脚本、`2` 占位正则 | `km-statusbar:v1` 窄屏 `motion: 'low'`、快捷栏 4 按钮（`传书`/`剧情窗口`/`重新开局`/`排除渲染`）、五级 `onBack`（含 `.kl-wrap[data-open="1"]`/`data-open="true"` 传书兜底）、`鬼灭开局`/`鬼灭传书` 聊天级变量保留与游标夹紧、0 楼 `.kmo-mounted/.kmo-cvroot/.kmo-cv/.kmo-rec` 全出血贴边与 `max-width: 560px` 档案卡/头像自适应、默认态及多主题 `color-mix()` 低版本实色托底 |
| `builtin_zhoushu`（《咒术回战》v1.1.1） | `./data/zhoushu`（`j00..j09.js`） + `compat/jjk-app-compat.js` | `658` 条世界书（`14` 分片）、`10` 脚本、`2` 占位正则 | `jjk-app-compat.js` 零侵入修复 4 项原卡 Bug（Bug-1 `music/faction/ach/avatars` 实时转发 Proxy 治静态快照竞态与 `JJKAvatars` 重建陈旧引用、Bug-2 `#jjkph-host.shadowRoot` 小手机 `100vh`/`color-mix` 与窄屏防裁切样式补丁、Bug-3 `expr.upload` 自动补 `.webp` 扩展名并规范化 `/user/images/...` 路径、Bug-4 `html[data-jjk-ended]` 捕获期拦截 `#send_form` 提交）；`syncJjkPanelSpace` 动态写入 `--dl-jjk-panel-max-h` 配合 `mobile-compat.css` 面板脱离 `#form_sheld` 向上浮层定位防底栏下窜，劫持 `JJKPhone.mount/listModels` 注入 `<datalist id="jjkph-models">` 与跨刷新移动端交互式模型选择器；宿主补齐 `MESSAGE_FORMATTING_BEFORE_REGEX` 同步钩子、`TavernHelper.getCurrentCharPrimaryWorldbook()`、免 Key `baseUrl`/`apiUrl` 在线态判定、楼层名称 `mes_name name_text` 徽章挂载点、`jjk-statusbar:v1` (`'reduced'`) / `jjk-phone:v1` (`'lite'`) 窄屏动效预设、5 级 `closeTopJjkLayer` 返回键栈、快捷栏 4 按钮（`小手机`/`剧情窗口`/`重新开局`/`排除渲染`）与 `咒术开局`/`咒术小手机`（`proLast`/`para.lastFloor`）/`咒术成就基线` 删楼游标夹紧 |
| `builtin_guzhenren`（《蛊真人》v1.2.4） | `./data/guzhenren`（`g00..g08.js`） | `1151` 条世界书（`24` 分片）、`9` 脚本、`3` 正则 | `gz-motion:v1` 降级、外置 `nianlun.m4a`、成就摘要同步 |
| `builtin_longzu_remake` / `builtin_re0` / `builtin_huyao` | `./data/longzu`、`re0`、`huyao` | 分片懒加载世界书 + 本地化 MVU/ZOD 脚本 | 离线 `vendor/` 重写、窄屏动效降级、0 楼封面与状态栏贴边；龙族创意工坊 `[data-cygf-workshop]` 防休眠冻结；Re:0 单层多 `iframe` 离屏批量挂载保护与视口池配额校准 |
| 《斗罗状态栏编辑器》（v2.4.5 工坊模组） | `public/compat/dlse-app-compat.js` | App + Termux/PC 标准酒馆双端兼容 | 18 瓣花边邮戳 Open Shadow DOM 悬浮球、`measureViewportBox()` 补偿手机酒馆 `<html> transform` 塌缩、单排横向滑动 `.dlse-npc-list` |
| 智绘姬宿主兼容层（`st-chatu8` v3.2.4） | `public/compat/chatu8-app-compat.js` | 第三方绘图/多媒体扩展全链路代理与移动端适配 | 快捷栏幂等入口与安全 `onQuickBarSync`（卸载自动清理）、`visualViewport` 安全区 FAB 钳位、8 级 `closeTopChatu8Layer()`、`z-index: 2147482840–2147482950` 完整梯队与 `100vh/100dvh` 滚动解锁 |
| 双马尾插件宿主兼容层（`v5.3.0`） | `public/compat/twintail-app-compat.js` | 2.27 MB 抗截断/工具流全局脚本双端适配 | 4 级最高层 `closeTopTwintailLayer()`（对齐 `z-index: 2147483644–2147483647`）、`visualViewport` 悬浮球钳位、`quick-bar.js` `#tt-ext-menu-item` 入口去重、`#tt-custom-qr-strip` 单行横滚适配、`__twintailFetchWrapper__` 透传与 `_isLocalVirtualApiRoute` 同源虚拟 API 直通 |
| 柏宝书宿主兼容层（`ST-BaiBai-Book` v1.3.5） | `public/compat/baibai-app-compat.js` | Shadow DOM 记忆压缩/向量检索/规则书全维度适配 | 3 级 Shadow DOM `closeTopBaibaiLayer()`（`.bbs-modal-mask-top` → `.bbs-modal-mask` → `.bbs-overlay`）、`__dlRegisterShadowHook`/`__dlGetShadowRoot` + `__dlBaibaiShadowCssSheet` 前置合并非空 `adoptedStyleSheets` 与非标准 `extId` 动态扫描、`ensureExtensionAsset` 缺文件单飞自愈、`extensionSettings.regex` 实时合并、`msg.extra` 深内容签名、离线 CSS Blob query 剥离、`checkWorldInfo` `isDryRun` 只读语义、`MORE_MESSAGES_LOADED` 派发与 `#bbs-menu-item` 去重 |

---

## 三、新增内置角色卡 5 步标准拆包与宿主兼容流程

1. **运行拆包与静态体检工具**
   ```bash
   python3 tools/unpack_card.py raw_card.json -o public --card-slug <slug> --script-prefix <prefix>
   ```
   - 生成纯 ASCII 目录 `public/data/<slug>/{card_meta.json, regex_scripts.json, wb_meta.json, wb_chunks/chunk_NNN.json, scripts/<prefix>NN.js}`（规避 Android `aapt2` 与 Caddy 中文路径编码问题）；
   - 自动将 `mvu` 脚本提升至 `00` 顺位（先于 `ZOD` 与状态栏初始化），并将 `jsdelivr` 上的 `MagVarUpdate` 与 `mvu_zod` 改写为 `../../../vendor/` 本地离线模块（同时完整保留创意工坊 `BUILTIN_RUNTIME_URLS` 白名单）；
   - 完整保留世界书 `@D` 深度注入、`selectiveLogic`、`use_regex`（含前后向断言 `/.../` 关键词）与递归控制；
   - 自动扫描并告警 Google Fonts、`@fontsource` 远程字体、`raw.githubusercontent.com`、大体积内嵌 Base64 音频与 `>= 2147483000` 超高层级。

2. **注册内置卡清单与升级保护白名单**
   - 在 `public/core/card-manager.js` 导出 `BUNDLED_<NAME>_CARD_ID = 'builtin_<slug>'` 并追加至 `BUNDLED_EXTRA_CARDS`（`deleteCard` 自动拦截全部内置扩展卡防误删）；
   - 在 `tools/lint_check.mjs` 的 `requiredCardMetas` 与 `tests/unit/release-ota-guards.test.js` 的 `z-index` 守卫目录中登记；同时确保轻量 OTA `web-bundle` 测试校验排除 `data/<slug>/` 分片；
   - 将该卡的核心 Schema / 窗口 / 开局 / 状态栏脚本名加入 `public/shim/tavern-shim.js` 的 `isEssentialSchemaOrCoreScript(sname)`，防止跨版本迁移时核心脚本被误禁用。

3. **核查脚本变量路由、删楼回退与聊天变量隔离（`tavern-shim.js`）**
   - **删楼回退保护**：`syncLatestFloorMvuToChat()` 在删楼、Swipe 切换或重演后仅同步 `MVU_FLOOR_SYNC_KEY_SET` 楼层快照键，自动保留 `斗罗开局`、`火影开局`、`进击开局`、`一人开局`、`鬼灭开局`、`咒术开局`、`咒术成就基线` 等聊天级非 MVU 记录；若角色卡含有独立楼层游标（如 `斗罗小手机.para.lastFloor`、`火影通灵传书.proLast` / `echo.lastFloor`、`一人通讯.proLast` / `forum.lastFloor`、`鬼灭传书` 游标、`咒术小手机.proLast` / `para.lastFloor`），必须在 `syncLatestFloorMvuToChat()` 中同步夹紧至 `maxRealFloor`。
   - **跨脚本硬编码旧 ID 容错**：部分同源构建角色卡（如《进击的巨人》中 `进击开局` 硬编码旧 `AOT_WINDOW_SCRIPT_ID` 读取 `进击剧情窗口` 变量）存在脚本 ID 错配，统一在 `_resolveActiveScriptContext()` 按目标脚本名做无损别名回退映射。
   - **Blob 动态脚本路径保障**：`rewriteScriptVendorImports` 自动将 `../vendor/` 与 `../../../vendor/` 统一重写为同源完整 URL，严禁绕过。

4. **核查快捷栏隐藏入口、去重规范、窄屏动效枚举与远程字体离线哨兵（`app.js` + `quick-bar.js`）**
   - **快捷栏核心按钮暴露与安全同步**：重型卡将 `剧情窗口`、`重新开局`、`排除渲染`、`小手机`、`通灵传书`、`传书` 等脚本按钮标为 `visible: false`，需在 `initQuickBar` 的 `preferredBuiltinOrder` 中显式列出；外部兼容层（如 `initChatu8AppCompat`、`initTwintailAppCompat`）传入的 `onQuickBarSync` 回调**严禁调用清空 DOM 的 `renderScriptButtons()`**（否则触发 `MutationObserver` 死循环），只能调用无损显隐同步回调 `syncScriptBarVisibilitySafe`。
   - **快捷栏多入口防重**：`public/app/quick-bar.js` 汇总脚本按钮与 `#extensionsMenu` 菜单项时，须跳过已被脚本按钮覆盖的 `#tt-ext-menu-item` 以及已有 `#bbs-topbar-button` / 柏宝书脚本按钮覆盖的 `#bbs-menu-item`，并对前导 emoji/符号做归一化去重，避免手机端输入栏上方按钮堆叠重复。
   - **移动端默认动效枚举核对**：不同卡片的 `motion` 合法枚举值不同（如《火影忍者》`naruto-statusbar:v1` 与《鬼灭之刃》`km-statusbar:v1` 为 `'low'`，《一人之下》`yr-statusbar:v1` 为 `'off'`，《咒术回战》`jjk-statusbar:v1` 为 `'reduced'` 且 `jjk-phone:v1` 为 `'lite'`，而《进击的巨人》`aot-statusbar:v1`、《狐妖小红娘》`hyx.statusbar.v1`、《蛊真人》`gz-motion:v1` 为 `'reduced'`），接入前必须从状态栏源码核实合法枚举，严禁盲填。
   - **外链字体离线哨兵**：若卡片脚本通过 `document.getElementById(fontId)` 检查后向 `<head>` 注入 `@fontsource` 等外链 CSS（如 `aot-font-serif-700`），在 Android 端或离线环境下预先挂载同 ID 空 `<style>` 哨兵节点，即可零请求秒退回系统内置思源宋体/无衬线字体栈。

5. **核查手机端贴边布局、统一物理返回键栈与老 WebView 托底（`app.js` + `mobile-compat.css`）**
   - **统一 Android 物理返回键总栈优先级（与视觉 `z-index` 严格对齐）**：
     1. **最高层插件控制台**：`closeTopTwintailLayer()`（`z-index: 2147483644–2147483647`：`#twintail-floating-fab-menu.open` → `#twintail-upgrade-modal` → `[data-role="taForceWarn"]` → `#twintail-console-panel`）；
     2. **主应用模态框与编辑器**：`.dl-modal:not(.dl-hidden)`、`#dlse-modal`；
     3. **智绘姬 8 级浮层**：`closeTopChatu8Layer()`（`z-index: 2147482850–2147482950`，位于角色卡浮层之上，避免误关底层卡面）；
     4. **柏宝书 3 级 Shadow DOM 浮层**：`closeTopBaibaiLayer()`（`z-index: 2147482780`，`#bbs-app-host.shadowRoot` 内按 `.bbs-modal-mask-top` → `.bbs-modal-mask`（排除 top）→ `.bbs-overlay` 逐层关闭）；
     5. **各内置角色卡浮层**：按「顶层子抽屉 → 全屏开局/档案层 → 独立副面板（小手机/传书）→ 排除渲染 `<dialog>` → 剧情窗口 → 展开态状态栏」顺序关闭；
     6. **通用酒馆弹窗**：`#dialogue_popup` / `.popup_overlay`。
   - **0 楼封面与底栏全出血贴边**：将 0 楼未开局封面、已开局只读档案卡及外层挂载容器选择器（如 `.nro-cover, .nro-done, .aoto-cover, .aoto-done, .yro-mounted, .yro-cvbox, .yro-cv, .yro-cover, .yro-done, .kmo-mounted, .kmo-cvroot, .kmo-cv, .kmo-rec, .jjko-mounted, .jjko-cvbox, .jjko-cover, .jjko-done, .jjko-rec`）全部加入 `.mes[mesid="0"]:has(...)` 隐藏默认消息头与气泡内边距；将状态栏挂载点（`#dl-root`、`#gz-bar-host`、`#nr-bar-host`、`#aot-bar-host`、`#yr-bar-host`、`#km-bar-host`、`#jjk-bar-host`）纳入 `100vw` 负边距贴边规则；横向滚动标签栏补充 `touch-action: pan-x`。
   - **0 楼封面隐式网格列防窄屏右偏裁切（`.yro-cv` 模式）**：若角色卡 0 楼封面采用 `display: grid; place-items: start center;` 但未声明 `grid-template-columns`（隐式 `auto` 列宽），或窄屏媒体查询中写作 `grid-template-columns: 1fr`（等价 `minmax(auto, 1fr)`），当内部子项存在 `white-space: nowrap` 长文案或标题负右边距时，网格轨道会按 `min-content` 撑宽并超出手机视口被裁切。须在 `mobile-compat.css` 中统一收口：① 强制声明 `grid-template-columns: minmax(0, 1fr) !important;`；② 为纵向主体与列表/按钮子项补齐 `min-width: 0; max-width: 100%; box-sizing: border-box;`；③ 将标题负 `margin-right` 改为 `margin-right: 0; padding-left: <letter-spacing>` 并允许 `overflow-wrap: break-word`。
   - **低版本 WebView 双声明与分色系 `color-mix()` 托底**：
     - 所有 `100dvh` / `85dvh` / `76dvh` / `45dvh` 声明前必须前置同值 `vh` 回退行；锁死高度的全屏弹窗必须确保内层滚动体具备 `min-height: 0; overflow-y: auto; -webkit-overflow-scrolling: touch;`。
     - 在 `@supports not (color: color-mix(in srgb, red, blue))` 中，深色系卡片回退至 `var(--surface, #1a1d27)`，羊皮纸/浅色系卡片（如《进击的巨人》）回退至浅色变量 `var(--aot-bg, #E7DCC2)`，鬼灭默认态与多主题及智绘姬主设置窗/气泡窗亦须完整覆盖。
   - **全量 `replaceChildren` 开局建档层与状态栏点击防闪烁（`aot-app-compat.js` 模式）**：通过可热替换事件委托槽 + 就地增量 DOM Morph + Base64 转预解码 `Blob URL` (`decoding="sync"`) + 关闭页内重播动画与 `feTurbulence` 混合伪元素，消除移动端点击闪屏与滚动塌缩。

---

## 四、酒馆核心生态插件与全局三栏仲裁矩阵（v1.9.4–v2.3.5）

| 插件 / 机制 | 关键依赖点 | 宿主兼容层保障机制 |
| :--- | :--- | :--- |
| **酒馆助手 (`JS-Slash-Runner` 4.12.2)** | 区间消息读取、作用域正则、变量插入、消息旋转/删除、全局 `z` (`Zod 4`)、脚本按钮与 `export_with` | `getChatMessages` 支持负索引与 `'start-end'` 切片及 `role` / `hide_state` 过滤；内置本地 `zod-v4.mjs`、`mvu-bundle.js`、`mvu_zod.js`；支持 `全局 / 预设 / 角色卡·工坊` 三栏脚本与正则及高版本全局脚本自动仲裁；`TavernHelper` 同步暴露 `getButtonEvent`；`managers-ui.js` 完整保留导入脚本 `export_with` 与 `button` 字段 |
| **提示词模板 (`ST-Prompt-Template`)** | 世界书/预设/正则内 `<%_ ... _%>` 异步求值与 `getMessageVar` | `EjsTemplate` 完整支持 `prepareContext`、异步 `evalTemplate`、`getMessageVar`、`incvar`/`decvar`/`insvar`/`delvar`、`getwi`/`getchar`/`getpreset`，并在 `CHAT_COMPLETION_PROMPT_READY` 后执行兜底二次渲染 |
| **MVU 状态更新管线 (`MvuPipeline`)** | `_.set` 与 RFC6902 `<JSONPatch>` 双格式解析、随 AI 输出与额外模型解析 | 自动剥离思维链噪声、修复截断 JSONPatch 与尾随逗号、单楼层互斥锁防双写竞态，最新楼层 `stat_data` 更新自动同步镜像至 `chatVariables.stat_data` |
| **柏宝书 (`ST-BaiBai-Book` v1.3.5)** | `/hide` 隐藏历史层总结压缩、`/sendas` 旁白插入、`extensionSettings.regex` 原地动态隐藏标签、`msg.extra.bbs_leaf` 原地落盘、3 级 Shadow DOM 弹层、离线 `./index.css?ver=` 加载、`checkWorldInfo` 只读预览、`MORE_MESSAGES_LOADED` 历史加载钩子、本地状态探测与 `bbs_vec_local` 向量库备份 | `PromptPipeline` 与 `generateRaw` 严格剔除 `is_system === true` 楼层，`GENERATION_STARTED` 先于 `runGenerateInterceptors` 且后台摘要直通旁路 `guardFetch`；**8 项 v1.3.5 专项宿主改造**：① `tavern-shim.js` `formatAsTavernRegexedString` 实时合并 `extensionSettings.regex`（支持原地 `push`/`splice`/修改、空 `minDepth`/`maxDepth` 边界、`disabled` 跳过、`display`/`prompt` 通道隔离与同 ID/签名去重）；② `chat-cold-store.js` `computeFloorSignature` / `computeChunkSignature` 对 `msg.extra` 做全量深内容哈希（含循环引用回退），原地修改 `bbs_leaf`/`bbs_hidden`/`bbs_omit`/`bbs_internal_notice` 精准标脏落盘；③ `baibai-app-compat.js` 提供 3 级 Shadow DOM `closeTopBaibaiLayer()`（按钮点击 / `mousedown` 自点击 / `Escape` 兜底）并接入 `app.js` 返回键链；④ `extension-engine.js` 离线 Blob 沙箱匹配替换带 query/hash 的 `./index.css?ver=...`（单双引号）并剥离 query 映射同级或 `dist/index.css`；⑤ `globals-bridge.js` `checkWorldInfo(chat, maxContext, isDryRun, globalScanData)` 严格遵守 `isDryRun` 只读语义不触发 `WORLD_INFO_ACTIVATED` 且返回完整 `allActivatedEntries` (`Set`)；⑥ `event-bus.js` 补齐 `MORE_MESSAGES_LOADED`，`chat-renderer.js` 展开历史层/滑动切窗与 `quick-bar.js` 改显示层数时派发；⑦ `local-api-proxy.js` 静默拦截 `GET/HEAD /api/plugins/baibaoku/v1/status`（含 query）返回 `{ ok: true, data: { driver: { available: false } } }`，`full-backup.js` 将 `bbs_vec_local` 纳入 `KNOWN_PLUGIN_IDB_NAMES`；⑧ `quick-bar.js` 在存在 `#bbs-topbar-button` 时去重 `#bbs-menu-item`，`mobile-compat.css` 收口 `#bbs-app-host`、`#qr--bar.bbs-qr-bar` 与 `.bbs-fp-host`。**图片路径兼容结论**：`local-api-proxy.js` `/api/images/upload` 返回路径保持无前导斜杠（`user/images/...`），与 SillyTavern 原生响应及柏宝书图片拼接约定完全一致，避免引入双斜杠回归。专项回归测试：`tests/unit/baibai-v135-compat.test.js` |
| **Ny八股去除器 (`Ny-bagu-remover` v1.0.5)** | 结构化协议 XML 保护、版本自检、快捷栏入口与窄屏抽屉 | `nybagu-app-compat.js` 自动幂等合并 `UpdateVariable` / `JSONPatch` / `审查` / `核心审查` / `erii_*` / `options` / `bbs_*` 保护白名单；`/api/extensions/version` 阻断全树 `MutationObserver` 泄漏；`updateMessageBlock` 保护流式占位层并按签名去重；`#extensions_settings` 自动同步快捷栏且窄屏改为顶部横排四栏 |
| **绘绘预设 (`绘梨衣的故事本` v261130)** | `guardFetch` 防截断/防路由/超级防截断与全屏悬浮窗 | `local-api-proxy.js` 主副请求隔离（仅主生成走 `guardFetch`，柏宝书/Ny八股后台请求直通）；`llm-client.js` 剔除 `: erii-keepalive` 假心跳续命并在吞 `AbortError` 伪造 `[DONE]` 时强制抛 `AbortError`；收起态强制 `pointer-events: none` |
| **智绘姬 (`st-chatu8` v3.2.4)** | 扩展静态资源读取、NovelAI v5 / msgpack 多帧流、ComfyUI 双入参、中文图库与 `mp4/webm` 上传、多级弹窗与 FAB、自建 IDB 备份 | `extension-engine.js` 提供确定性 FNV-1a 纯中文 `sanitizeExtId`、`__dlExtEngine` 与 `readExtensionFile`（先解码后路径归一 + 拒 `..` + 不复活禁用扩展）；`local-api-proxy.js` 对 `/scripts/extensions/third-party/` 在 `404/500/502/503` 时降级直读扩展文件，NovelAI msgpack 提取**最后一帧**完整 PNG 并防 `api_url` 重复拼接与 `/status` 断网崩溃，ComfyUI 缺失 `prompt_id` 立即 502 不死轮询并支持 UTF-8 安全 `auth`，`/api/images/upload` 与 `/api/images/list` 共享 `sanitizeImageFolder` 并校验 `data:` URL 与 `..` 穿越；`globals-bridge.js` 自动将缺失/空串 `window.token` 兜底为 `'dl-local-csrf'`；`chatu8-app-compat.js` 提供 8 级返回键栈、`visualViewport` FAB 钳位与卸载按钮清理；`full-backup.js` 兼容无 `indexedDB.databases()` 时的 `chatu8_config_images`/`chatu8_gallery` 无痕探测 |
| **双马尾插件 (`v5.3.0`)** | 2.27 MB 全局脚本落盘、`SillyTavern.getContext()` 事件与设置同步、`ToolManager`、YAML/JSON `custom_include_body`、工具抗截断流与 `\uXXXX` 线缆保真、4 级控制台/升级弹窗与多入口去重 | `storage-idb.js` 将 `dl_app_global_script_trees_v1` 纳入 `MIGRATE_EXACT_KEYS` 直走 IDB 防 5 MB `localStorage` 溢出；`event-bus.js` 补齐 `PRESET_CHANGED` 并随预设切换双派发；`getContext()` 明确暴露完整 `eventSource`（含 `makeFirst`）、`chatCompletionSettings.custom_api_format` / `custom_prompt_post_processing` / 动态同步 `stream_openai` 与 `ToolManager.isToolCallingSupported() === true`；`local-api-proxy.js` 允许 `__twintailFetchWrapper__` 原样落位防 `absorbed=unknown` 绕过代理，`_isLocalVirtualApiRoute` 强制同源本地虚拟酒馆 API 直通 `proxyFetch` 防 404/405，同时解析 JSON 与 YAML 行格式 `custom_include_body` 并剥离 `use_custom_include_body` / `custom_prompt_post_processing`，原样透传 `tools`/`tool_choice`/`user`/多模态 `image_url`/`role: 'tool'`/`tool_calls` 与 `\uXXXX` 线缆级转义；`extension-engine.js` `_shouldFallbackToBlobOnSwImportError` 拦截拓展内运行时异常避免误回退 Blob 沙箱二次执行双注册；`twintail-app-compat.js` 接管 4 级最高层返回键与 FAB 安全区钳位；`quick-bar.js` 去重 `#tt-ext-menu-item`；`mobile-compat.css` 适配窄屏安全区与 `#tt-custom-qr-strip` 横滚 |
| **正文自动重写 / 故事神谕** | `chatMetadata.variables` 双向桥接、平行线另存档、世界书写入与 `#mes_stop` 状态同步 | 零拷贝代理绑定；`/api/chats/save` 按 `file_name` 隔离平行线；内置 `/api/secrets/*` 与 `/api/files/verify`；`world-info.js` 全链路读写生效；`#mes_stop` 生成态可见性同步 |

---

## 五、1000+ 楼层稳定运行与备份打包底层规范（必守门禁）

1. **存储层：冷启动摘要索引 + 50 层分片增量脏写 + 全局大脚本 IDB 化（`storage-idb.js` + `chat-cold-store.js`）**
   - `kvStore.init()` 冷启动严禁把 `dl_app_chat:*` 整包或 `dl_chat_chunk:*` 分片拉入常驻 `cache`，列表展示与计数一律走 `O(1)` 的 `kvStore.getChatSummary(key)`；修改楼层内容或 `variables` 时必须调用 `bumpFloorRevision(msg)` 精准标记对应 50 层脏分片。
   - `dl_app_global_script_trees_v1` 等大型全局脚本键必须直走 IndexedDB 并列入 `MIGRATE_EXACT_KEYS`，严禁挤占 5 MB `localStorage` 配额。
2. **变量层与整机备份：MVU 30 层热窗口 + 50 层稀疏 Checkpoint + 无阻塞恢复（`dl_chat_cold_vars_v1` + `sw.js` + `full-backup.js`）**
   - 内存仅常驻最近 `30` 层完整 `variables` 及每 `50` 层 Checkpoint；历史冷楼层落盘至 `dl_chat_cold_vars_v1` 后瘦身为 `[{}]` 并标记 `_varsCold: true`；删楼回退（`onFloorsTruncated`）、跳层浏览（`jumpToFloorWindow`）与整机备份/导出 `.jsonl` 自动按需异步水合无损还原。
   - `public/sw.js` 中 `openImgDB()` 与 `openExtDB()` 均须注册 `db.onversionchange` 关闭旧句柄并清缓存 Promise，防止整机恢复升级 `dl_local_images_v1` 时触发 `onblocked` 卡死；`full-backup.js` 在不支持 `indexedDB.databases()` 的旧内核上通过 `oldVersion === 0` 即刻 `abort()` 方式无痕探测已知第三方插件库（`chatu8_config_images`、`chatu8_gallery`、`bbs_vec_local`）。
3. **渲染层与发版门禁：单窗 60 层 DOM 窗口 + 同屏 12 `<iframe>` 池 + 纯净打包（`chat-renderer.js` + `iframe-pool.js` + `release.py` + `build_apk.sh`）**
   - `#chat` 同屏 `.mes` 节点硬上限 `MAX_RENDERED_DOM_FLOORS = 60`，活跃 `.dl-th-iframe` 硬上限 `MAX_ACTIVE_IFRAMES = 12`（批量挂载由 `beginBatchMount`/`endBatchMount` + `syncVisibleParked` 保护尾部最新楼层与视口配额）；流式生成期由 `replaceStreamingFrontendBlocks()` 先于 Markdown 剥离未闭合前端代码块，且 `.mes` 流式节点使用 `data-dl-streaming="1"`（严禁在 `.mes` 根节点挂 `.TH-streaming` 阻塞角色卡楼层 `MutationObserver`），并在 `updateWorldbookWith` 无实际变更时零 IDB 写盘、零缓存清空。
   - `tools/release.py` 源码归档须持续排除 `.mcp-trash`、`AGENTS.md` 与所有密钥后缀；`android-native/build_apk.sh` 构建混淆循环须同步覆盖 `public/compat/*.js`；发版前须全绿跑通 `python3 tools/release.py --sync-version --check`（校验全部 JS 文件、十大内置卡与全套单元测试）。

---

## 六、v2.3.1–v2.3.5 宿主层通用兼容架构沉淀（5 项核心防回归方案）

1. **柏宝书 `ST-BaiBai-Book` v1.3.5 Shadow DOM 样式兜底与缺文件自愈**
   - `public/shim/tavern/globals-bridge.js` 暴露通用 ShadowRoot 钩子 `__dlRegisterShadowHook` 与 `__dlGetShadowRoot`，统一观测并索引运行期挂载的 Shadow DOM 宿主。
   - `public/compat/baibai-app-compat.js` 使用专属标记 `__dlBaibaiShadowCssSheet` 将柏宝书兜底 `CSSStyleSheet` **前置合并**入非空 `adoptedStyleSheets`（避免覆盖扩展自有表），并动态扫描非标准 `extId`（如仓库重命名/自定义目录）确保样式命中。
   - `public/shim/extension-engine.js` 提供单飞去重的 `ensureExtensionAsset(extId, relPath)` 在缺失 CSS/资源时按远端仓库源自动补拉落库；`public/sw.js` 同步支持仓库名别名匹配与安装/更新时的缓存全清。
2. **斗罗/龙族创意工坊确认框防休眠冻结**
   - `public/app.js` 对 `[data-dl-workshop]` 与 `[data-cygf-workshop]` 宿主豁免 `sharedPowerSheet` 节电暂停样式表，并监听跨域/子 `iframe` 的 `window.addEventListener('message', ...)` 唤醒 `dlIdle` 活跃计时，防止确认框弹出时动画被空闲休眠冻死。
   - `public/shim/tavern/globals-bridge.js` 的 `WORKSHOP_SHADOW_PATCH_CSS` 为工坊 Shadow DOM 注入 `.ov` / `.layer` 四向定位回退（`top/right/bottom/left: 0`）与 `animation-play-state: running !important` 双保险；`public/styles/mobile-compat.css` 同步将 `[data-cygf-workshop]` 并入工坊容器规则。
3. **《咒术回战》状态栏面板浮层化与小手机模型选择器**
   - `public/compat/jjk-app-compat.js` 导出 `syncJjkPanelSpace` 动态测算可用视口高度并写入 `--dl-jjk-panel-max-h`，配合 `public/styles/mobile-compat.css` 让展开态状态栏面板脱离 `#form_sheld` 文档流向上浮层定位，彻底消除底栏与输入框下窜出屏。
   - 零侵入劫持 `JJKPhone.mount` / `listModels`，拉取模型列表后幂等填充 `<datalist id="jjkph-models">`（对齐斗罗小手机）并渲染移动端可点击/可筛选交互式模型选择器，支持设置页刷新后自动重建。
4. **双马尾插件 `window.fetch` 透传与扩展 SW 动态导入异常分流**
   - `public/core/local-api-proxy.js` 允许带有 `__twintailFetchWrapper__ === true` 标记的拦截器原样落位 `window.fetch`（避免二次包装导致双马尾触发 `absorbed = 'unknown'` 改走隐藏 `iframe` 原生 `fetch` 绕过代理），同时通过 `_isLocalVirtualApiRoute` 强制所有同源本地虚拟酒馆 API（`/csrf-token`、`/api/chats/*`、`/api/images/*`、`/scripts/extensions/third-party/*` 等）直通 `proxyFetch`，杜绝直打静态 `LocalAssetServer` 报 404/405。
   - `public/shim/extension-engine.js` 通过 `_shouldFallbackToBlobOnSwImportError(swErr, id)` 严格区分「拓展内业务/运行时异常」与「SW 模块加载/链接失败」：仅在加载/链接失败时降级至 Blob 沙箱，杜绝扩展执行到一半抛业务异常后在 Blob 沙箱被二次执行引发双注册。
5. **单层多 `iframe` 离屏批量挂载保护与视口池配额校准**
   - `public/app/iframe-pool.js` 新增 `beginBatchMount()` / `endBatchMount()` 批量挂载护栏，在整批楼层离屏渲染期间按 `mesId` / `seq` 优先保活尾部最新楼层；`syncVisibleParked()` 在唤醒前同步刷新可视区活跃槽位 `isIntersecting` 状态，并严格按 `maxActive - activeVisibleCount` 计算唤醒配额，防止《Re:0》等单层多 `iframe` 卡片被误剪枝为 `about:blank` 或唤醒旧槽位反杀最新楼层。
   - `public/app/chat-renderer.js` 将批量挂载作用域外的滚动状态变量外提并成对包裹 `beginBatchMount`/`endBatchMount`，确保批量收尾时稳定恢复视口与池状态。
