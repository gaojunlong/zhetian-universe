# 遮天宇宙 · 独立版（Android + Web）

## 特别致谢（Credits）

本项目为独立打包整合版本，衷心感谢以下两位原作者的杰出创作与授权支持：

- **「咕咕宇宙（Gugu Universe）」引擎底座原作者：琳琳**  
  提供高性能纯前端 + Android 原生混合酒馆引擎（对齐 SillyTavern `1.19.1` + `JS-Slash-Runner` `4.12.2` + `ST-Prompt-Template` + `Zod 4` 与千层稳定运行架构）。
- **《遮天宇宙》角色卡原作者：baoge**  
  提供《遮天宇宙》（best 0.95）完整世界观、6,400 条世界书、ZOD 校验体系与道卷/剧情窗口/开局交互系统。

> 本独立版仅做拆包瘦身、独立共存与移动端宿主兼容适配，全部原作版权归上述两位作者所有。

## 独立版特性

- **独立包名 & 独立端口**：Android 包名为 `com.zhetian.universe.app`，本地服务固定端口 `18925`，可与原版「咕咕宇宙」（`com.gugu.universe.app` / `18923`）在同一台手机**完美共存，零签名冲突、零存档干扰**。
- **极简瘦身**：仅保留《遮天宇宙》（6,400 条世界书 128 分片、9 个离线化脚本、4 条正则）与通用引擎底座，APK 体积约 ~10 MB，打开即直进五色祭坛开局。
- **深度兼容适配**：
  - 快捷栏完整暴露并桥接 **天机道卷 / 剧情窗口 / 头像工坊 / 重新开局 / 重绘楼层**；
  - 手机端默认启用 `zt_ui_prefs_v1` 减动效模式、6 皮肤老 WebView 托底与 6 级 Android 物理返回键栈；
  - 前向跨纪元 MVU 兼容放行（兼容带前缀/后缀的神源/仙源道具与重演楼层重新解析变量）；
  - 内置专属 GitHub Pages 热更新源（`https://gaojunlong.github.io/zhetian-universe/ota/`），与原版咕咕宇宙完全隔离，防误覆盖。

## 下载安装与自动热更新（OTA）

- **直接下载 APK**：前往仓库右侧 **[Releases](https://github.com/gaojunlong/zhetian-universe/releases)** 下载最新版 `zhetian-universe-vX.Y.Z.apk` 安装即可。
- **App 内在线热更新**：后续《遮天宇宙》角色卡或兼容层升级时，**无需卸载重装 APK**，打开 App 会自动弹出更新提示（或在右上角设置中点击「检查热更新」），一键热更新并保留全部本地存档。

### 维护者发版流程（推送即自动发版 + 发 OTA）

1. 更新 `public/data/`（新版角色卡拆包数据）或 `public/compat/` 等前端文件。
2. 修改 `version.json` 中的 `versionName`（例如 `1.0.0` → `1.0.1`，保留 `baseApkVersionName: "1.0.0"`）。
3. 提交并 `git push` 到 `main` 分支：GitHub Actions 会自动编译新版 APK 发布到 **Releases**，并同步构建热更新包推送到 `gh-pages` 分支供老版本 APK 在线热更新。

## 本地电脑预览与工程校验

- 电脑浏览器预览：`python3 tools/serve_nocache.py 8080`（打开 `http://127.0.0.1:8080`）
- 静态门禁与单元测试：`python3 tools/release.py --sync-version --check`
