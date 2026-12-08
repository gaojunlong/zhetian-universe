#!/usr/bin/env python3
"""
「咕咕宇宙」统一版本同步、质量门禁、热更新包与 Android APK 发版脚本（v2.0）
用法:
  # 1. 仅同步全项目版本号 (读取 version.json)
  python3 tools/release.py --sync-version

  # 2. 执行静态检查 + 全量单元/千层高压回归测试
  python3 tools/release.py --check

  # 3. 纯前端热更发版（不重编 APK，一键输出 OTA 热更包 + 纯净源码包）
  python3 tools/release.py --sync-version --check --ota --pack-source --out-dir ./release-out --notes "更新说明"

  # 4. 完整原生全量发版（重编签名 APK + 含 APK 的全量 OTA 归档包 + 源码包）
  python3 tools/release.py --sync-version --check --build --ota --out-dir ./release-out --notes "更新说明"
"""
import argparse
import json
import os
import re
import shutil
import subprocess
import sys
import zipfile
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
VERSION_FILE = ROOT / "version.json"
MANIFEST_FILE = ROOT / "android-native" / "AndroidManifest.xml"
PUBLIC_DIR = ROOT / "public"
TESTS_DIR = ROOT / "tests"
SKIP_PUBLIC_DIRS = {"data", "scripts", "vendor"}
TOOLCHAIN_CACHE = ROOT.parent / "android-toolchain"
SDK_FALLBACK = Path("/home/spark/android-sdk")


def load_version():
    data = json.loads(VERSION_FILE.read_text(encoding="utf-8"))
    for k in ("versionName", "versionCode", "shimBase", "packageName"):
        if k not in data:
            raise SystemExit(f"version.json 缺少字段: {k}")
    return data


def sync_version(ver):
    vname = ver["versionName"]
    vcode = int(ver["versionCode"])

    # 1. AndroidManifest.xml
    manifest = MANIFEST_FILE.read_text(encoding="utf-8")
    manifest_new = re.sub(
        r'android:versionCode="[0-9]+"', f'android:versionCode="{vcode}"', manifest
    )
    manifest_new = re.sub(
        r'android:versionName="[^"]+"', f'android:versionName="{vname}"', manifest_new
    )
    if manifest_new != manifest:
        MANIFEST_FILE.write_text(manifest_new, encoding="utf-8", newline="\n")

    # 2. Framework files under public/ (sync ?v=..., appVersion, version comments, and legacy 4.12.2xx; keep bare shimBase 4.12.2)
    patterns = [
        (re.compile(r"(\?v=)([0-9]+\.[0-9]+(?:\.[0-9]+)*[a-z0-9._-]*)"), lambda m: f"{m.group(1)}{vname}"),
        (re.compile(r"(appVersion\s*[:=]\s*['\"])([^'\"]+)(['\"])"), lambda m: f"{m.group(1)}{vname}{m.group(3)}"),
        (re.compile(r"(\(v)([0-9]+\.[0-9]+(?:\.[0-9]+)*[a-z0-9._-]*)(\))"), lambda m: f"{m.group(1)}{vname}{m.group(3)}"),
        (re.compile(r"(（v)([0-9]+\.[0-9]+(?:\.[0-9]+)*[a-z0-9._-]*)(：)"), lambda m: f"{m.group(1)}{vname}{m.group(3)}"),
        (re.compile(r"(（Shim\s+)([0-9]+\.[0-9]+(?:\.[0-9]+)*[a-z0-9._-]*)(）)"), lambda m: f"{m.group(1)}{vname}{m.group(3)}"),
        (re.compile(r"4\.12\.2[a-z][a-z0-9]*"), lambda m: vname),
    ]
    updated = []
    for dp, dns, fns in os.walk(PUBLIC_DIR):
        dns[:] = [d for d in dns if d not in SKIP_PUBLIC_DIRS]
        for fn in sorted(fns):
            if not fn.endswith((".js", ".html", ".css")):
                continue
            fp = Path(dp) / fn
            txt = fp.read_text(encoding="utf-8")
            new_txt = txt
            for pat, repl in patterns:
                new_txt = pat.sub(repl, new_txt)
            if new_txt != txt:
                fp.write_text(new_txt, encoding="utf-8", newline="\n")
                updated.append(str(fp.relative_to(ROOT)))

    # 3. Sync explicit ?v=... query imports in tests/ so ESM singletons share identical URLs
    if TESTS_DIR.is_dir():
        test_q_pat = re.compile(r"(\?v=)([0-9]+\.[0-9]+(?:\.[0-9]+)*[a-z0-9._-]*)")
        for dp, _dns, fns in os.walk(TESTS_DIR):
            for fn in sorted(fns):
                if not fn.endswith((".js", ".mjs")):
                    continue
                fp = Path(dp) / fn
                txt = fp.read_text(encoding="utf-8")
                new_txt = test_q_pat.sub(lambda m: f"{m.group(1)}{vname}", txt)
                if new_txt != txt:
                    fp.write_text(new_txt, encoding="utf-8", newline="\n")
                    updated.append(str(fp.relative_to(ROOT)))

    print(f"[sync-version] 已同步至 v{vname} (versionCode={vcode})，更新 {len(updated)} 个前端/测试文件 + AndroidManifest.xml")


def build_env():
    env = os.environ.copy()
    env.pop("BASH_ENV", None)
    extra_bins = [
        "/usr/lib/jvm/java-17-openjdk-amd64/bin",
        str(SDK_FALLBACK / "build-tools" / "android-14"),
    ]
    cur_path = env.get("PATH", "")
    prefix = [p for p in extra_bins if os.path.isdir(p) and p not in cur_path.split(":")]
    if prefix:
        env["PATH"] = ":".join(prefix + ([cur_path] if cur_path else []))
    return env


def ensure_toolchain():
    sdk_map = {
        "android-34.jar": SDK_FALLBACK / "platforms" / "android-34" / "android.jar",
        "r8.jar": SDK_FALLBACK / "cmdline-tools" / "latest" / "lib" / "r8.jar",
    }
    for jar, sdk_p in sdk_map.items():
        tmp_p = Path("/tmp") / jar
        cache_p = TOOLCHAIN_CACHE / jar
        if not tmp_p.exists():
            if cache_p.exists():
                tmp_p.symlink_to(cache_p)
            elif sdk_p.exists():
                tmp_p.symlink_to(sdk_p)
        if not tmp_p.exists():
            raise SystemExit(f"缺少 Android 构建依赖: {tmp_p} (缓存路径 {cache_p} / {sdk_p} 亦不存在)")


def run_cmd(cmd, env=None):
    print(f"[run] {' '.join(cmd)}")
    res = subprocess.run(cmd, cwd=ROOT, env=env)
    if res.returncode != 0:
        raise SystemExit(f"命令执行失败 ({res.returncode}): {' '.join(cmd)}")


def run_checks():
    env = build_env()
    run_cmd(["node", "tools/lint_check.mjs"], env=env)
    unit_dir = ROOT / "tests" / "unit"
    test_files = sorted(str(p.relative_to(ROOT)) for p in unit_dir.glob("*.test.js")) if unit_dir.exists() else []
    if test_files:
        run_cmd(["node", "--test", *test_files], env=env)
    else:
        print("[check] 警告: 未找到 tests/unit/*.test.js")
    print("[check] 全部静态检查与回归测试通过")


def pack_clean_source_zip(vname: str, out_p: Path) -> Path:
    out_p.mkdir(parents=True, exist_ok=True)
    src_zip = out_p / f"zhetian-universe-source-v{vname}.zip"
    skip_dirs = {".git", ".mcp-trash", "node_modules", "ota-dist", "release-out", "dist", "build_tmp", "build", "__pycache__"}
    skip_files = {".DS_Store", "Thumbs.db", "v180_classes.dex", "AGENTS.md"}
    with zipfile.ZipFile(src_zip, "w", zipfile.ZIP_DEFLATED, compresslevel=6) as zf:
        for dp, dns, fns in os.walk(ROOT):
            dns[:] = sorted(d for d in dns if d not in skip_dirs)
            for fn in sorted(fns):
                if fn in skip_files or fn.endswith((".apk", ".apk.idsig", ".pyc", ".keystore", ".jks", ".p12", ".pem", ".key")):
                    continue
                fp = Path(dp) / fn
                if fp.resolve() == src_zip.resolve():
                    continue
                rel_p = fp.relative_to(ROOT).as_posix()
                zi = zipfile.ZipInfo(f"zhetian-universe-v{vname}/{rel_p}")
                zi.compress_type = zipfile.ZIP_DEFLATED
                zi.external_attr = (0o100644 << 16)
                zf.writestr(zi, fp.read_bytes())
    os.chmod(src_zip, 0o644)
    print(f"[pack] 源码包: {src_zip} ({src_zip.stat().st_size / 1024 / 1024:.2f} MB)")
    return src_zip


def build_web_ota_zip(ver: dict, out_p: Path, notes: str = "", web_build: str = "", include_apk: bool = False) -> Path:
    from build_ota import build_ota
    vname = ver["versionName"]
    out_p.mkdir(parents=True, exist_ok=True)
    ota_zip = out_p / f"gugu-universe-ota-v{vname}.zip"
    staging_dir = ROOT / "ota-dist"
    apk_candidate = ROOT / f"gugu-universe-v{vname}.apk"
    try:
        build_ota(
            staging_dir,
            notes=notes,
            web_build=web_build,
            include_apk=bool(include_apk and apk_candidate.is_file()),
            apk_path=apk_candidate if (include_apk and apk_candidate.is_file()) else None,
            zip_out=str(ota_zip),
        )
    finally:
        if staging_dir.exists():
            shutil.rmtree(staging_dir, ignore_errors=True)
    return ota_zip


def build_apk(ver, out_dir=None):
    env = build_env()
    ensure_toolchain()
    run_cmd(["bash", "--noprofile", "--norc", str(ROOT / "android-native" / "build_apk.sh")], env=env)

    vname = ver["versionName"]
    apk_path = ROOT / f"zhetian-universe-v{vname}.apk"
    run_cmd(["apksigner", "verify", "--verbose", str(apk_path)], env=env)

    # 重编新底包 APK 后自动推进 version.json 中的底包基准信息，供后续轻量 OTA 阶梯更新引用
    ver["baseApkVersionName"] = vname
    ver["baseApkUrl"] = f"https://ota.00520.cc.cd/gugu-universe-v{vname}.apk"
    ver["baseApkSize"] = apk_path.stat().st_size
    VERSION_FILE.write_text(json.dumps(ver, ensure_ascii=False, indent=2) + "\n", encoding="utf-8", newline="\n")

    build_tmp = ROOT / "android-native" / "build_tmp"
    if build_tmp.exists():
        shutil.rmtree(build_tmp)

    if out_dir:
        out_p = Path(out_dir).resolve()
        out_p.mkdir(parents=True, exist_ok=True)

        apk_zip = out_p / f"gugu-universe-v{vname}-apk.zip"
        with zipfile.ZipFile(apk_zip, "w", zipfile.ZIP_DEFLATED, compresslevel=6) as zf:
            zi = zipfile.ZipInfo(f"gugu-universe-v{vname}.apk")
            zi.compress_type = zipfile.ZIP_DEFLATED
            zi.external_attr = (0o100644 << 16)
            zf.writestr(zi, apk_path.read_bytes())
        os.chmod(apk_zip, 0o644)
        print(f"[pack] APK 包: {apk_zip} ({apk_zip.stat().st_size / 1024 / 1024:.2f} MB)")
        pack_clean_source_zip(vname, out_p)
    return apk_path


def main():
    parser = argparse.ArgumentParser(description="「咕咕宇宙」统一工程化发布脚本")
    parser.add_argument("--sync-version", action="store_true", help="按 version.json 同步全项目版本号")
    parser.add_argument("--check", action="store_true", help="执行 L1 静态检查与 L2 全量回归测试")
    parser.add_argument("--ota", action="store_true", help="构建 OTA 更新归档包 (若同轮执行 --build 则自动打入新 APK 生成全量包)")
    parser.add_argument("--pack-source", action="store_true", help="打包纯净工程源码归档 (gugu-universe-source-v*.zip)")
    parser.add_argument("--build", action="store_true", help="编译签名 APK 并运行 apksigner verify")
    parser.add_argument("--notes", default="", help="OTA / 全量更新说明文本")
    parser.add_argument("--web-build", default="", help="指定 OTA webBuild 构建号（默认 UTC 时间戳）")
    parser.add_argument("--out-dir", default="", help="产物输出目录")
    args = parser.parse_args()

    sys.path.insert(0, str(ROOT / "tools"))
    ver = load_version()
    if args.sync_version:
        sync_version(ver)
    if args.check:
        run_checks()

    target_out = Path(args.out_dir).resolve() if args.out_dir else (ROOT / "release-out")
    if args.build:
        build_apk(ver, out_dir=str(target_out))
    if args.ota:
        build_web_ota_zip(ver, target_out, notes=args.notes, web_build=args.web_build, include_apk=args.build)
    if args.pack_source and not args.build:
        pack_clean_source_zip(ver["versionName"], target_out)


if __name__ == "__main__":
    main()
