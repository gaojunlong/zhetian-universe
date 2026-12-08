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
  - 默认关闭原版远程 OTA 源，防止被误覆盖。

## 一键云端编译 Android APK（无需本机装 SDK）

1. 将本目录全部文件上传至你的 GitHub 仓库（公开或私有均可）。
2. 在 GitHub 仓库顶部进入 **Actions → Build Zhetian Universe Standalone Android APK → Run workflow**。
3. 等待约 2 分钟后，在页面底部 **Artifacts** 下载签好名的 `zhetian-universe-v1.0.0.apk`，即可直接发给朋友安装。

## 本地电脑预览与工程校验

- 电脑浏览器预览：`python3 tools/serve_nocache.py 8080`（打开 `http://127.0.0.1:8080`）
- 静态门禁与单元测试：`python3 tools/release.py --sync-version --check`
