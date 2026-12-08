# 热更新、APK 发版与线上运维注意事项方案（v2.3 工程规范）

> 适用工程：`com.gugu.universe.app`（「咕咕宇宙」Android + Web OTA 混合架构）  
> 当前底包基准：`v2.3`（`versionCode: 158`，内置 10 张角色卡含《咒术回战》v1.1.1 及最新宿主/插件兼容层）  
> 当前轻量热更基线：基于 `v2.3`（`158`）底包已演进至 `v2.3.5`（`93` 个 JS 文件、`269+` 项单元及千层高压回归测试）  
> 历史阶梯热更基线：基于 `v2.2`（`157`）曾发 `v2.2.1` / `v2.2.2` 轻量热更；升级至 `v2.3`（`158`）后由 `v2.3` 新底包接棒作为后续 `v2.3.x` 轻量热更基准  
> 服务器静态根目录：`/var/www/douluo-ota/`（正式主通道，默认）与 `/var/www/douluo-ota/beta/`（测试隔离通道）

---

## 一、何时发纯前端 OTA 热更新 vs 何时重编底包 APK（两段式阶梯升级规则）

`LocalAssetServer` 采用「本地热更目录 `ota_public/` 优先，缺失文件自动回退 APK 内置资产」机制。由于 App 不开放手动导入角色卡功能（`CARD_IMPORT_ENABLED = false`），所有重型角色卡均作为内置分片资产随底包下发：

| 改动范围 | 发布方式 | `version.json` 规则 | 客户端升级链路与体验 |
| :--- | :--- | :--- | :--- |
| 仅修改 `public/` 下的框架 JS / HTML / CSS / 兼容层 / 酒馆桥接垫片（不含 `android-native/` Java 代码与新增内置角色卡分片目录） | **纯前端轻量 OTA 热更新**（`--ota --pack-source`） | 递增 `versionName`（如 `2.3` → `2.3.5`），**保持 `versionCode`（`158`）与 `baseApkVersionName`（`2.3`）、`baseApkUrl`（`gugu-universe-v2.3.apk`）、`baseApkSize`（`40966025`）不变** | **已装 `v2.3`（`versionCode = 158`）底包玩家**：直接秒下轻量热更包升至 `v2.3.5`；<br>**低于 `v2.3`（`versionCode < 158`，如 `v2.2.x`/`157`、`v2.1.8`/`156`、`v2.1`/`152`、`v2.0`/`150`、`v1.9` 等）的老版本用户**：**必须先整包升级安装 `v2.3` 底包 APK，安装完成后重新打开 App 再自动触发轻量热更新升至 `v2.3.5`** |
| 新增内置角色卡（如 `public/data/huoying/`、`public/data/jinji/`、`public/data/guimie/`、`public/data/zhoushu/` 数 MB 至数十 MB 分片与脚本）、新增大型内置资源，或修改了 `android-native/**` 原生代码 | **重编正式签名 APK 发版**（`--build`） | 同步递增 `versionName` **与 `versionCode`**（如 `2.2`/`157` → `2.3`/`158`），并将新 APK 部署至对应通道目录 | `release.py --build` 自动同步推进 `baseApkVersionName`、`baseApkUrl` 与 `baseApkSize`；新 APK 覆盖安装后，`OtaUpdateManager.syncWithInstalledApk` 自动清理低于当前 APK 的旧热更缓存 |

### 强制阶梯规则：低版本用户必须「先整包升 `v2.3`，再热更升 `v2.3.x`」

针对 `v2.3.5` 及后续基于 `v2.3` 底包发布的全部 `v2.3.x` 纯前端轻量热更新，系统通过 `manifest.json` 字段与 `OtaUpdateManager.java` 双端门禁强制执行两段式阶梯升级，**严禁低版本跳过 `v2.3` 底包直拉 `v2.3.x` 轻量热更包**：

1. **为什么低版本不能直接热更到 `v2.3.5`**：
   - `v2.3.5` 轻量热更包仅打包 `public/` 框架与兼容层代码，**刻意排除 `public/data/**`、`public/vendor/**` 与内置角色卡脚本**，以保证 `v2.3` 用户秒速更新。
   - 若 `v2.2.x` 或更早底包直接覆盖 `v2.3.5` 前端代码，将因缺失 `v2.3` 新增内置资产（如《咒术回战》分片/脚本）或底层能力基线而产生运行时 404 与功能异常。
2. **协议层硬约束（`tools/build_ota.py --no-apk` 全自动写入）**：
   - `manifest.json` 固定携带：
     - `"webVersion": "2.3.5"`（本次纯前端热更版本号）
     - `"minApkVersionCode": 158`（锁定最低底包为 `v2.3`）
     - `"apkVersionCode": 158`、`"apkVersionName": "2.3"`、`"apkUrl": "https://ota.00520.cc.cd/gugu-universe-v2.3.apk"`、`"apkSize": 40966025`
     - **不设置 `maxApkVersionCode`**，以便 `v2.3`（`158`）底包正常接收 `v2.3.x` 热更。
   - 客户端判定结果矩阵（由 `tests/unit/release-ota-guards.test.js` 持续回归锁定）：
     - **`curApkCode < 158`（所有 `< v2.3` 老客户端）**：`hasApkUpdate = true`、`hasWebUpdate = false` → **仅弹出 `v2.3` 整包更新提示**，下载安装 `gugu-universe-v2.3.apk`；安装完毕重启后 `curApkCode` 变为 `158`，自动进入下一阶段。
     - **`curApkCode == 158` 且 `curWebVer == "2.3"`（已装 `v2.3` 底包）**：`hasApkUpdate = false`、`hasWebUpdate = true` → **直接弹出 `v2.3.5` 轻量热更新**，下载应用 `web-bundle-v2.3.5-*.zip` 后生效。
     - **`curApkCode == 158` 且 `curWebVer == "2.3.5"`、`curWebBuild == manifest.webBuild`**：`hasApkUpdate = false`、`hasWebUpdate = false` → 已是最新版，无重复弹窗。
3. **服务端保留底包铁律（运维必检）**：
   - `gugu-universe-ota-v2.3.5.zip` 仅包含 `manifest.json` 与 `web-bundle-v2.3.5-*.zip`（**不含 APK**）。
   - 解压部署 `v2.3.5` 轻量热更包到 `/var/www/douluo-ota/`（或 `beta/`）时，**必须保留目录内原有的 `gugu-universe-v2.3.apk`（权限 `644`）**，确保低版本用户的第一段整包下载 `https://ota.00520.cc.cd/gugu-universe-v2.3.apk` 始终可达。
4. **同版本防死循环铁律（仅全量发版时生效）**：
   - 当重编新底包且 `webVersion == apkVersionName`（同版本整包与全量 `web-bundle` 同发）时，`manifest.json` 自动写入 `"maxApkVersionCode": versionCode - 1`，确保刚装好新 APK 的用户不会被重复提示下载同版本热更包。

---

## 二、唯一正式签名密钥铁律（严禁签错证书）

Android 系统强制校验覆盖安装前后的签名证书一致；一旦误用临时证书签名，线上玩家将报「软件包与现有软件包冲突」而无法无损升级保留存档！

1. **唯一正式证书指纹（出包必验）**
   - `Owner`: `CN=Douluo Universe, OU=App, O=Douluo, L=Tokyo, C=JP`
   - `SHA-256`: `61:DF:9B:7C:EC:74:F8:1E:75:13:36:FD:E4:6D:C3:C1:94:F3:5A:FA:E5:F7:7E:41:5D:84:83:B9:1E:00:FB:66`
2. **显式传入 `KEYSTORE` 并双重核验**
   - 编译 APK 时必须在单次原子会话内临时解压正式 `release.keystore` 并显式传入 `KEYSTORE`（构建完成立即销毁临时密钥文件，切勿让脚本退回自动生成新密钥，也切勿误用其他测试密钥）：
     ```bash
     KEYSTORE=/path/to/official/release.keystore python3 tools/release.py --sync-version --check --build --out-dir ./release-out
     apksigner verify --print-certs gugu-universe-v2.3.apk
     ```
   - 严禁将 `.keystore` / `.jks` / `.p12` / `.pem` 放入 `public/` 或打入源码包/OTA 包（`tools/release.py` 与 `audit-regression.test.js` 已设硬拦截）。

---

## 三、正式主通道与 `beta/` 测试隔离通道规范

1. **目录与 URL 映射关系**
   - **正式主通道（工程默认，当前底包 `v2.3` / `versionCode 158`）**：`/var/www/douluo-ota/` ↔ `https://ota.00520.cc.cd/manifest.json`
   - **测试隔离通道（手动订阅或灰度验证）**：`/var/www/douluo-ota/beta/` ↔ `https://ota.00520.cc.cd/beta/manifest.json`
2. **静态门禁约束**
   - `OtaUpdateManager.java` 的 `DEFAULT_BASE_URL` 与 `public/core/platform.js` 默认地址**永久固定指向正式主通道 `https://ota.00520.cc.cd/`**，`tools/lint_check.mjs` 硬性拦截任何将默认源改为 `/beta/` 的提交，防止测试通道改动误推给全量正式玩家。
3. **测试分支验证方式**
   - **只发测试底包 APK（不含 `manifest.json` 推送）**：将新底包 APK 上传至 `/var/www/douluo-ota/beta/` 并 `chmod 644`，通过直链供内测安装验证，不影响正式线。
   - **向测试机推送轻量 OTA 热更新（如 `v2.3.5`）**：确认 `/var/www/douluo-ota/beta/`（或正式主通道指向的 `apkUrl`）具备 `gugu-universe-v2.3.apk` 后，将 `gugu-universe-ota-v2.3.5.zip` 解压至 `/var/www/douluo-ota/beta/`；测试人员在 App「设置 → 热更新源」填入 `https://ota.00520.cc.cd/beta/` 点击「检查更新」即可验证两段式阶梯升级（旧底包先拉 `v2.3` APK，`v2.3` 底包直接拉 `v2.3.5` 热更）。

---

## 四、每次打包上线前必检 6 大注意事项

1. **全量门禁 100% 绿灯**
   ```bash
   python3 tools/release.py --sync-version --check
   ```
   自动同步全站 `?v=<versionName>` 与 `AndroidManifest.xml`，跑通 `93` 个 JS 文件语法/ESM 符号导出与版本一致性检查、十大内置角色卡完整性守卫（`douluo_default`、`longzu`、`guzhenren`、`re0`、`huyao`、`huoying`、`jinji`、`yiren`、`guimie`、`zhoushu`）与 `269+` 项单元及千层高压回归测试。
2. **内置脚本纯 ASCII 路径对齐规则**
   - 默认主卡《斗罗宇宙》：`build_apk.sh` 与 `build_ota.py` 自动将 `public/scripts/00_xxx.js .. 23_xxx.js` 映射为 `scripts/s00.js .. s23.js`；若需通过纯前端 OTA 单独更新某个斗罗脚本，使用 `build_ota.py --include-script`。
   - 扩展内置卡（`huoying` `n00..n07.js`、`jinji` `a00..a06.js`、`guzhenren` `g00..g08.js`、`yiren` `y00..y07.js`、`guimie` 《鬼灭之刃》 `k00..k07.js`、`zhoushu` 《咒术回战》 `j00..j09.js` 等）：拆包时即生成纯 ASCII 文件名，位于 `public/data/<slug>/scripts/`，随底包 APK 直接内置。
3. **静态文件权限强制 `0644`**
   - 上传或解压到 `/var/www/douluo-ota/` 或 `beta/` 的 `.apk`、`manifest.json`、`web-bundle-*.zip`、`/audio/*.m4a` 必须确保文件权限 `644`、目录权限 `755`，防止 Caddy 返回 `HTTP 403 Forbidden`。
4. **千层存档与整机备份向下兼容红线**
   - 任何涉及 `storage-idb.js`、`chat-cold-store.js`、`save-codec.js`、`full-backup.js` 的改动，必须保持 `CORE_APP_IDB_NAMES` 包含 `dl_chat_cold_vars_v1`，并兼容各角色卡 `localStorage` 配置键（如 `naruto-statusbar:v1`、`aot-statusbar:v1`、`aot-saves-backup:v1`、`yr-statusbar:v1`、`km-statusbar:v1`）与第三方插件 IDB 存储（`st-chatu8` 的 `chatu8_config_images`/`chatu8_gallery`、柏宝书 `ST-BaiBai-Book` 的 `bbs_vec_local` 等）。
5. **内置卡 `character_version` 升级保护**
   - 更新内置角色卡资产时，`migrateBuiltinCardDataIfNeeded` 仅清理过期的内置世界书/脚本缓存，**严禁改动 `BUILTIN_UPGRADE_PREFIX_KEYS` 误删 `dl_app_chat:` 或 `card:<cardId>:dl_app_chat:` 玩家存档**。
6. **大体积音频外置原则**
   - 超过 `100 KB` 的配乐资源一律外置至服务器 `/var/www/douluo-ota/audio/`（`https://ota.00520.cc.cd/audio/`，权限 `644`），避免撑大 APK 与解析内存。

---

## 五、本地出包与 VPS 运维指令速查

### 1. 基于 `v2.3` 底包打纯前端轻量热更新（当前 `v2.3.5` 推荐流程，无需重编 APK）
先确认 `version.json` 中 `versionName: "2.3.5"`，且 **`versionCode: 158`、`baseApkVersionName: "2.3"`、`baseApkUrl: "https://ota.00520.cc.cd/gugu-universe-v2.3.apk"`、`baseApkSize: 40966025` 保持不变**，然后执行：
```bash
python3 tools/release.py --sync-version --check --ota --pack-source --out-dir ./release-out --notes "v2.3.5 轻量热更：补齐单层多 iframe 离屏批量挂载保护与视口池配额校准、双马尾 window.fetch 透传与 SW 导入异常分流、咒术状态栏浮层化与小手机模型选择器、工坊确认框防休眠冻结及柏宝书 Shadow DOM 样式兜底与缺文件自愈。（低于v2.3用户请先整包升级至v2.3后再自动热更至v2.3.5）"
```
上传 `release-out/gugu-universe-ota-v2.3.5.zip` 至目标通道目录并部署（**务必确认同目录已存在 `gugu-universe-v2.3.apk`**）：
```bash
# 先确认 v2.3 底包 APK 仍在位（供低版本用户第一段整包升级下载）
ls -lh /var/www/douluo-ota/gugu-universe-v2.3.apk

# 解压覆盖 manifest.json 与 web-bundle-v2.3.5-*.zip，确保 644 权限
cd /var/www/douluo-ota && unzip -o gugu-universe-ota-v2.3.5.zip && chmod 644 manifest.json web-bundle-v*.zip gugu-universe-v2.3.apk && rm -f gugu-universe-ota-v2.3.5.zip
```
部署后快速核验 `manifest.json` 关键字段：
- `webVersion` 应为 `"2.3.5"`
- `minApkVersionCode` 与 `apkVersionCode` 均为 `158`
- `apkVersionName` 为 `"2.3"`，`apkUrl` 为 `"https://ota.00520.cc.cd/gugu-universe-v2.3.apk"`
- 不含 `maxApkVersionCode`

### 2. 仅编译签名新底包 APK（涉及原生代码或新内置卡时）
```bash
KEYSTORE=/path/to/official/release.keystore python3 tools/release.py --sync-version --check --build --out-dir ./release-out
```
上传新 APK 至 `/var/www/douluo-ota/beta/` 后执行：
```bash
chmod 644 /var/www/douluo-ota/beta/gugu-universe-v*.apk
```

### 3. 全量底包 + OTA 归档包一起生成（新底包大版本发版）
```bash
KEYSTORE=/path/to/official/release.keystore python3 tools/release.py --sync-version --check --build --ota --out-dir ./release-out --notes "大版本更新说明"
```
- **先部署至 `beta/` 灰度验证**（若仅在 `beta/` 测试，可将 `/var/www/douluo-ota/beta/manifest.json` 内的 `apkUrl` 临时指向 `https://ota.00520.cc.cd/beta/gugu-universe-v2.3.apk`）：
  ```bash
  cd /var/www/douluo-ota/beta && unzip -o gugu-universe-ota-v2.3.zip && chmod 644 manifest.json web-bundle-v*.zip gugu-universe-v*.apk && rm -f gugu-universe-ota-v2.3.zip
  ```
- **验证通过后同步至正式主通道 `/var/www/douluo-ota/`**：
  ```bash
  cp -f /var/www/douluo-ota/beta/gugu-universe-v2.3.apk /var/www/douluo-ota/beta/manifest.json /var/www/douluo-ota/beta/web-bundle-v2.3-*.zip /var/www/douluo-ota/ && chmod 644 /var/www/douluo-ota/gugu-universe-v2.3.apk /var/www/douluo-ota/manifest.json /var/www/douluo-ota/web-bundle-v2.3-*.zip
  ```
  *(注意：同步回正式主通道时确认 `/var/www/douluo-ota/manifest.json` 中的 `apkUrl` 为 `https://ota.00520.cc.cd/gugu-universe-v2.3.apk`。)*

### 4. 线上紧急回滚方案
- 将上一版稳定的 `manifest.json` 与 `web-bundle-v*.zip` 覆盖回 `/var/www/douluo-ota/`，并将 `manifest.json` 中的 `"webBuild"` 递增为更大的时间戳字符串，客户端下次检查更新即自动拉取回滚包；玩家也可在 App「设置 → 热更新 → 恢复内置版本」一键回退至当前 APK 出厂内置资产。
