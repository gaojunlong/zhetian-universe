#!/usr/bin/env python3
"""
「咕咕宇宙」自建服务器 OTA 更新包生成工具（部署目录: /var/www/douluo-ota/）
原生 LocalAssetServer 默认「热更目录优先，缺失文件自动回退 APK 内置资源」：
  - 日常纯前端/兼容层热更包（--no-apk）：约 350 KB，自动写入 minApkVersionCode = versionCode
    并保留底包 apkVersionName（如 1.9）与 apkUrl（如 https://ota.00520.cc.cd/gugu-universe-v1.9.apk），
    确保低于底包版本的老客户端（如 1.7）先整包升级到 1.9 底包，再秒速热更新至最新前端版本。
  - 内置斗罗角色卡脚本自动对齐 APK 构建期重命名规则（scripts/00_xxx.js -> scripts/s00.js），
    同时在包含 data/card_meta.json 时同步重写脚本路径引用，彻底消除热更与 APK 回退路径错位导致的 404。
  - 同版本全量更新包（含 APK + 全量 web-bundle）：自动写入 apkSha256 / apkSize 及
    maxApkVersionCode = apkVersionCode - 1，避免新装同版本 APK 因 curWebBuild="" 重复拉取热更包。
  - 所有打包条目强制设置 0o100644 标准可读权限。
"""
import argparse
import hashlib
import json
import os
import re
import shutil
import time
import zipfile
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
VERSION_FILE = ROOT / "version.json"
PUBLIC_DIR = ROOT / "public"
CARD_SCRIPT_RE = re.compile(r"^scripts/\d{2}_")


def sha256_file(path: Path) -> str:
    h = hashlib.sha256()
    with path.open("rb") as f:
        for chunk in iter(lambda: f.read(65536), b""):
            h.update(chunk)
    return h.hexdigest()


def write_zip_entry_644(zf: zipfile.ZipFile, arcname: str, data: bytes) -> None:
    zi = zipfile.ZipInfo(arcname)
    zi.compress_type = zipfile.ZIP_DEFLATED
    zi.external_attr = (0o100644 << 16)
    zf.writestr(zi, data)


def load_douluo_script_mapping(public_dir: Path) -> tuple[dict[str, str], bytes | None]:
    """
    读取 public/data/card_meta.json，建立内置斗罗脚本原路径到纯 ASCII 路径 scripts/sNN.js 的映射（与 build_apk.sh 对齐），
    并生成同步改写后的 card_meta.json 字节流（供 --include-data 打包时写入压缩包，不污染工作区源码）。
    """
    meta_path = public_dir / "data" / "card_meta.json"
    if not meta_path.is_file():
        return {}, None
    meta = json.loads(meta_path.read_text(encoding="utf-8"))
    rel_to_ascii: dict[str, str] = {}
    for sc in meta.get("scripts", []):
        old_rel = str(sc.get("file") or "").strip().lstrip("./")
        if not old_rel:
            continue
        # 仅对旧版非 ASCII 根 scripts/NN_xxx.js 做 ASCII 映射；遮天独立版 data/scripts/zNN.js 已为纯 ASCII，保持原路径
        if not CARD_SCRIPT_RE.match(old_rel):
            continue
        idx = int(sc.get("index", 0))
        ascii_rel = f"scripts/s{idx:02d}.js"
        rel_to_ascii[old_rel] = ascii_rel
        sc["file"] = ascii_rel
    if not rel_to_ascii:
        return {}, None
    rewritten_bytes = (json.dumps(meta, ensure_ascii=False, indent=2) + "\n").encode("utf-8")
    return rel_to_ascii, rewritten_bytes


def should_include(
    rel: str,
    include_data: bool,
    include_scripts: bool,
    extra_scripts: set[str],
    rel_to_ascii: dict[str, str],
    extra_card_slugs: set[str] | None = None,
) -> bool:
    top = rel.split("/", 1)[0]
    if top == "data" and extra_card_slugs:
        parts = rel.split("/")
        if len(parts) >= 3 and parts[1] in extra_card_slugs:
            return True
    if top in {"data", "vendor"} and not include_data:
        return False
    if CARD_SCRIPT_RE.match(rel) or rel in rel_to_ascii:
        if include_scripts:
            return True
        fname = rel.split("/")[-1]
        ascii_rel = rel_to_ascii.get(rel, "")
        ascii_fname = ascii_rel.split("/")[-1] if ascii_rel else ""
        return (
            fname in extra_scripts
            or rel in extra_scripts
            or (bool(ascii_rel) and (ascii_rel in extra_scripts or ascii_fname in extra_scripts))
        )
    return True


def build_ota(
    out_dir: Path,
    notes: str = "",
    web_build: str = "",
    web_version: str = "",
    include_data: bool = False,
    include_scripts: bool = False,
    extra_scripts: list[str] | None = None,
    extra_card_slugs: list[str] | None = None,
    include_apk: bool = True,
    apk_path: Path | None = None,
    min_apk_code: int | None = None,
    max_apk_code: int | None = None,
    base_apk_version: str = "",
    base_apk_url: str | None = None,
    zip_out: str = "",
) -> dict:
    ver = json.loads(VERSION_FILE.read_text(encoding="utf-8"))
    vname = str(ver["versionName"])
    wver = str(web_version or vname)
    vcode = int(ver["versionCode"])
    build_id = web_build or time.strftime("%Y%m%d%H%M%S", time.gmtime())
    extra_set = {str(x).strip().lstrip("./") for x in (extra_scripts or []) if str(x).strip()}
    slug_set = {str(x).strip().strip("/") for x in (extra_card_slugs or []) if str(x).strip()}
    rel_to_ascii, rewritten_card_meta_bytes = load_douluo_script_mapping(PUBLIC_DIR)

    out_dir.mkdir(parents=True, exist_ok=True)
    bundle_name = f"web-bundle-v{wver}-{build_id}.zip"
    bundle_path = out_dir / bundle_name

    skip_names = {".DS_Store", "Thumbs.db", "wb_content.sqlite"}
    file_count = 0
    written_arcs: set[str] = set()
    with zipfile.ZipFile(bundle_path, "w", zipfile.ZIP_DEFLATED, compresslevel=9) as zf:
        for dp, dns, fns in os.walk(PUBLIC_DIR):
            dns[:] = sorted(d for d in dns if d not in {"__pycache__", ".git"})
            for fn in sorted(fns):
                if fn in skip_names or fn.endswith(".map"):
                    continue
                fp = Path(dp) / fn
                rel = fp.relative_to(PUBLIC_DIR).as_posix()
                if not should_include(rel, include_data, include_scripts, extra_set, rel_to_ascii, slug_set):
                    continue
                if rel in rel_to_ascii:
                    arcname = rel_to_ascii[rel]
                elif CARD_SCRIPT_RE.match(rel):
                    m_idx = re.match(r"^scripts/(\d{2})_", rel)
                    arcname = f"scripts/s{int(m_idx.group(1)):02d}.js" if m_idx else rel
                else:
                    arcname = rel
                if arcname in written_arcs:
                    continue
                written_arcs.add(arcname)
                if rel == "data/card_meta.json" and rewritten_card_meta_bytes is not None:
                    payload_bytes = rewritten_card_meta_bytes
                else:
                    payload_bytes = fp.read_bytes()
                write_zip_entry_644(zf, arcname, payload_bytes)
                file_count += 1

    os.chmod(bundle_path, 0o644)
    bundle_sha = sha256_file(bundle_path)
    bundle_size = bundle_path.stat().st_size

    resolved_apk = apk_path or (ROOT / f"zhetian-universe-v{vname}.apk")
    bundled_apk_name = ""
    apk_sha = ""
    apk_size = 0
    if include_apk and resolved_apk.is_file():
        bundled_apk_name = f"zhetian-universe-v{vname}.apk"
        dst_apk = out_dir / bundled_apk_name
        if resolved_apk.resolve() != dst_apk.resolve():
            shutil.copy2(resolved_apk, dst_apk)
        os.chmod(dst_apk, 0o644)
        apk_sha = sha256_file(dst_apk)
        apk_size = dst_apk.stat().st_size

    if bundled_apk_name:
        effective_apk_ver_name = vname
        effective_apk_url = bundled_apk_name
    else:
        effective_apk_ver_name = str(base_apk_version or ver.get("baseApkVersionName") or vname).strip()
        if base_apk_url is not None:
            effective_apk_url = base_apk_url.strip()
        else:
            effective_apk_url = str(
                ver.get("baseApkUrl")
                or f"https://github.com/gaojunlong/zhetian-universe/releases/download/v{effective_apk_ver_name}/zhetian-universe-v{effective_apk_ver_name}.apk"
            ).strip()
        apk_size = int(ver.get("baseApkSize") or 0)

    manifest: dict = {
        "webVersion": wver,
        "webBuild": build_id,
        "webBundleUrl": bundle_name,
        "webBundleSha256": bundle_sha,
        "webBundleSize": bundle_size,
        "apkVersionCode": vcode,
        "apkVersionName": effective_apk_ver_name,
        "apkUrl": effective_apk_url,
        "notes": notes or f"遮天宇宙 v{wver} 更新",
        "updatedAt": time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime()),
    }

    if bundled_apk_name:
        manifest["apkSha256"] = apk_sha
        manifest["apkSize"] = apk_size
        if min_apk_code is not None and min_apk_code > 0:
            manifest["minApkVersionCode"] = int(min_apk_code)
        # 同版本 APK + 全量热更包防循环规则：新装 APK 的 curWebBuild 为空串，需限制 maxApkVersionCode = vcode - 1
        effective_max = (vcode - 1) if (max_apk_code is None and wver == vname) else max_apk_code
        if effective_max is not None and effective_max > 0:
            manifest["maxApkVersionCode"] = int(effective_max)
    else:
        # 轻量纯前端热更包（不含内置大资产）：强制要求客户端先具备当前 versionCode 对应的底包 APK（如 1.7 先整包升 1.9，再热更 1.9.6）
        effective_min = vcode if min_apk_code is None else int(min_apk_code)
        if effective_min > 0:
            manifest["minApkVersionCode"] = effective_min
        if apk_size > 0:
            manifest["apkSize"] = apk_size
        if max_apk_code is not None and max_apk_code > 0:
            manifest["maxApkVersionCode"] = int(max_apk_code)

    required_keys = ("webVersion", "webBuild", "webBundleUrl", "webBundleSha256", "webBundleSize")
    for rk in required_keys:
        assert manifest.get(rk), f"manifest.json missing required field: {rk}"

    manifest_path = out_dir / "manifest.json"
    manifest_path.write_text(json.dumps(manifest, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    os.chmod(manifest_path, 0o644)

    if zip_out:
        zip_path = Path(zip_out).resolve()
        zip_path.parent.mkdir(parents=True, exist_ok=True)
        with zipfile.ZipFile(zip_path, "w", zipfile.ZIP_DEFLATED, compresslevel=6) as oz:
            write_zip_entry_644(oz, "manifest.json", manifest_path.read_bytes())
            write_zip_entry_644(oz, bundle_name, bundle_path.read_bytes())
            if bundled_apk_name and (out_dir / bundled_apk_name).is_file():
                write_zip_entry_644(oz, bundled_apk_name, (out_dir / bundled_apk_name).read_bytes())
        os.chmod(zip_path, 0o644)
        print(f"[OTA] 已打包上传归档: {zip_path}")

    kb = bundle_size / 1024.0
    size_str = f"{kb / 1024:.2f} MB" if kb >= 1024 else f"{kb:.1f} KB"
    print(f"[OTA] 已生成 {manifest_path}")
    print(
        f"[OTA] 热更包: {bundle_name} ({size_str}, {file_count} files, "
        f"minApkVersionCode={manifest.get('minApkVersionCode')}, baseApk={effective_apk_ver_name})"
    )
    if bundled_apk_name:
        print(f"[OTA] APK 包: {bundled_apk_name} (maxApkVersionCode={manifest.get('maxApkVersionCode')})")
    return manifest


def main():
    p = argparse.ArgumentParser(description="生成「咕咕宇宙」自建服务器轻量/全量 OTA 更新包")
    p.add_argument("--out-dir", default=str(ROOT / "ota-dist"), help="输出目录")
    p.add_argument("--notes", default="", help="本次更新说明")
    p.add_argument("--web-build", default="", help="可选构建号（默认 UTC 时间戳）")
    p.add_argument("--web-version", default="", help="可选热更版本号（默认取 version.json 的 versionName）")
    p.add_argument("--include-scripts", action="store_true", help="包含全部内置角色卡脚本（自动映射为 scripts/sNN.js）")
    p.add_argument("--include-script", action="append", default=[], help="按文件名额外包含指定角色卡脚本（支持 01_xxx.js 或 s01.js）")
    p.add_argument("--include-card-slug", action="append", default=[], help="额外包含指定内置扩展卡分片目录（如 zhetian -> data/zhetian/**）")
    p.add_argument("--include-data", action="store_true", help="包含世界书与离线依赖目录（自动对齐 card_meta.json 脚本路径）")
    p.add_argument("--no-apk", action="store_true", help="不打包新 APK（自动启用两段式阶梯升级：minApkVersionCode=versionCode + 指向底包 APK）")
    p.add_argument("--apk-path", default="", help="指定已签名的 gugu-universe APK 路径")
    p.add_argument("--min-apk-code", type=int, default=None, help="显式指定 minApkVersionCode（--no-apk 默认取 versionCode）")
    p.add_argument("--max-apk-code", type=int, default=None, help="显式指定 maxApkVersionCode")
    p.add_argument("--base-apk-version", default="", help="未内置新 APK 时展示的底包版本号（默认读 version.json baseApkVersionName）")
    p.add_argument("--base-apk-url", default=None, help="未内置新 APK 时的底包下载地址（默认读 version.json baseApkUrl）")
    p.add_argument("--zip-out", default="", help="将 manifest.json、web-bundle（及可选 APK）打包为单一 0o644 归档 ZIP")
    args = p.parse_args()
    build_ota(
        Path(args.out_dir).resolve(),
        notes=args.notes,
        web_build=args.web_build,
        web_version=args.web_version,
        include_data=args.include_data,
        include_scripts=args.include_scripts,
        extra_scripts=args.include_script,
        extra_card_slugs=args.include_card_slug,
        include_apk=not args.no_apk,
        apk_path=Path(args.apk_path).resolve() if args.apk_path else None,
        min_apk_code=args.min_apk_code,
        max_apk_code=args.max_apk_code,
        base_apk_version=args.base_apk_version,
        base_apk_url=args.base_apk_url,
        zip_out=args.zip_out,
    )


if __name__ == "__main__":
    main()
