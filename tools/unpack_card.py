#!/usr/bin/env python3
"""
「咕咕宇宙」SillyTavern 角色卡自动拆包、多内置卡适配与兼容性体检脚本（v2.0）

支持两种模式：
1. 默认主卡模式（不传 --card-slug）：
   python3 tools/unpack_card.py card.json -o public
   -> 输出至 public/data/ 与 public/scripts/00_xxx.js

2. 扩展内置卡模式（推荐新增或升级内置卡使用）：
   python3 tools/unpack_card.py card.json -o public --card-slug mycard [--script-prefix s]
   -> 输出纯 ASCII 结构至 public/data/mycard/{card_meta.json, regex_scripts.json, wb_meta.json, wb_chunks/chunk_NNN.json, scripts/<prefix>NN.js}
   -> 自动将 mvu 脚本提升至第 0 顺位（确保先于 ZOD / 状态栏加载）
   -> 自动固化 DL_REMOTE 远程加载壳（若提供 --remote-scripts-dir）
   -> 自动清洗 [config_override] 与导出脏状态（若提供 --official-book-dir）
   -> 自动将 jsDelivr MVU / Zod 改写为本地离线路径（同时完整保留创意工坊 BUILTIN_RUNTIME_URLS 白名单）
   -> 自动剥离斗罗配乐超长内嵌 Base64 音频并改写为外链懒加载
"""

import argparse
import json
import re
import sqlite3
from pathlib import Path

CHUNK_SIZE = 50

DOULUO_EXTERNAL_MUSIC_JS = """// 斗罗配乐（App 外链轻量化适配版）：剥离内嵌 base64，改由外链按需播放。
// 音频文件位于 OTA 服务器 /var/www/douluo-ota/audio/（yuai.m4a 与 yimengfantang.m4a）。
const DL_MUSIC_BASE = 'https://ota.00520.cc.cd/audio/';
const DL_MUSIC_LIST = [
  { 编号: '雨爱', 曲名: '雨爱', 文件: 'yuai.m4a', 类型: 'audio/mp4', 时长: 167.6, 轻量: true, 默认战斗: ['其余'] },
  { 编号: '一梦繁唐', 曲名: '一梦繁唐', 文件: 'yimengfantang.m4a', 类型: 'audio/mp4', 时长: 102.9, 轻量: true, 默认战斗: ['斗2'] },
];

(function () {
  'use strict';
  const NAME = '斗罗配乐';
  const W = (() => {
    try {
      if (window.parent && window.parent !== window && window.parent.document) return window.parent;
    } catch (_) {}
    return window;
  })();
  const announce = () => {
    try { W.dispatchEvent(new W.CustomEvent('dl-music-ready')); } catch (_) {}
  };
  const meta = (id) => DL_MUSIC_LIST.find((t) => t.编号 === id) || null;

  function url(id) {
    const t = meta(id);
    if (!t || !t.文件) return null;
    const base = (typeof W.__DL_MUSIC_BASE_URL__ === 'string' && W.__DL_MUSIC_BASE_URL__.trim())
      ? W.__DL_MUSIC_BASE_URL__.trim().replace(/\\/+$/, '') + '/'
      : DL_MUSIC_BASE;
    return base + encodeURIComponent(t.文件);
  }

  function battleFor(part) {
    const hit = DL_MUSIC_LIST.find((t) => (t.默认战斗 || []).includes(part))
      || DL_MUSIC_LIST.find((t) => (t.默认战斗 || []).includes('其余'));
    return hit ? hit.编号 : null;
  }

  try {
    const api = {
      version: 1,
      tracks: DL_MUSIC_LIST.map((t) => ({ id: t.编号, title: t.曲名, duration: t.时长, battle: (t.默认战斗 || []).slice() })),
      url,
      battleFor,
    };
    W.DLMusic = api;
    announce();
    let dead = false;
    window.addEventListener('pagehide', () => {
      if (dead) return;
      dead = true;
      try { if (W.DLMusic === api) { delete W.DLMusic; announce(); } } catch (_) {}
    }, { once: true });
  } catch (e) {
    console.error(`[${NAME}] 启动失败`, e);
  }
})();
"""


def rewrite_cdn_preserving_whitelist(code: str, vendor_rel: str) -> tuple[str, int]:
    """改写 MVU / mvu_zod 远程依赖为本地 vendor 路径，但严格保留 BUILTIN_RUNTIME_URLS 白名单数组。"""
    hits = 0
    preserved_blocks: list[str] = []

    def _stash_whitelist(m: re.Match) -> str:
        idx = len(preserved_blocks)
        preserved_blocks.append(m.group(0))
        return f"__DL_PRESERVED_RUNTIME_URLS_{idx}__"

    stashed = re.sub(
        r"const\s+BUILTIN_RUNTIME_URLS\s*=\s*new\s+Set\(\[[\s\S]*?\]\);",
        _stash_whitelist,
        code,
    )

    patterns = [
        (
            re.compile(r'https://(?:testingcf|cdn|fastly)\.jsdelivr\.net/gh/MagicalAstrogy/MagVarUpdate@[^/\'"]+/artifact/bundle\.js'),
            f'{vendor_rel}/mvu-bundle.js',
        ),
        (
            re.compile(r'https://(?:testingcf|cdn|fastly)\.jsdelivr\.net/gh/NLKASHEI/MVU-offline@[^/\'"]+/mvu_bundle_full\.js'),
            f'{vendor_rel}/mvu-bundle.js',
        ),
        (
            re.compile(r'https://(?:testingcf|cdn|fastly)\.jsdelivr\.net/gh/StageDog/tavern_resource/dist/util/mvu_zod\.js'),
            f'{vendor_rel}/mvu_zod.js',
        ),
        (
            re.compile(r'(z-index\s*:\s*)2147483(?:000|647)\b'),
            r'\g<1>2147482950',
        ),
    ]
    out = stashed
    for pat, repl in patterns:
        out, n = pat.subn(repl, out)
        hits += n

    for idx, block in enumerate(preserved_blocks):
        out = out.replace(f"__DL_PRESERVED_RUNTIME_URLS_{idx}__", block)
    return out, hits


def safe_filename(index: int, name: str) -> str:
    cleaned = re.sub(r'[\\/:*?"<>|\s]+', '_', name.strip())
    return f"{index:02d}_{cleaned}.js"


def hoist_mvu_script_first(scripts: list) -> list:
    if len(scripts) <= 1:
        return list(scripts)
    mvu_idx = -1
    for i, sc in enumerate(scripts):
        sname = str(sc.get("name") or "").lower()
        scontent = str(sc.get("content") or "")
        if "mvu" in sname or "MagVarUpdate" in scontent or "mvu-bundle" in scontent:
            if "zod" not in sname:
                mvu_idx = i
                break
    if mvu_idx > 0:
        reordered = [scripts[mvu_idx]] + scripts[:mvu_idx] + scripts[mvu_idx + 1:]
        return reordered
    return list(scripts)


def scan_compat_warnings(script_name: str, code: str) -> list[str]:
    warns = []
    safe_lines = [ln for ln in code.splitlines() if len(ln) < 50000]
    joined_safe = "\n".join(safe_lines)
    if "fonts.googleapis.com" in joined_safe or "fonts.gstatic.com" in joined_safe:
        warns.append(f"[{script_name}] 检测到 Google Fonts 外链请求（国内无代理环境易阻塞超时，建议移除）")
    if "@fontsource/" in joined_safe:
        warns.append(f"[{script_name}] 检测到 @fontsource 远程字体外链（建议在宿主层预置同 ID 哨兵 <style> 离线跳过请求，回退系统字体）")
    if "raw.githubusercontent.com" in joined_safe:
        warns.append(f"[{script_name}] 检测到 raw.githubusercontent.com 直链（建议改为 testingcf/cdn.jsdelivr 或自建 OTA 资源）")
    if "const DL_MUSIC_DATA =" in code or re.search(r"data:audio/[^;]+;base64,[A-Za-z0-9+/=]{100000,}", code):
        warns.append(f"[{script_name}] 检测到 >100KB 内嵌 Base64 音频资源（建议外置至 OTA /audio/ 目录按需懒加载）")
    for zm in re.finditer(r"z-index\s*:\s*(\d+)", joined_safe):
        if int(zm.group(1)) >= 2147483000:
            warns.append(f"[{script_name}] 检测到超高 z-index ({zm.group(1)})，需确认宿主样式/桥接层已做层级兜底 (.dl-modal: 2147483000)")
            break
    return warns


def resolve_entry_position(e: dict, ex: dict):
    ext_pos = ex.get("position")
    if ext_pos is not None:
        return ext_pos
    raw_pos = e.get("position")
    if raw_pos is not None and raw_pos != "":
        return raw_pos
    return 0


def load_official_book_entries(book_dir: Path) -> list[dict]:
    manifest_path = book_dir / "manifest.json"
    manifest = json.loads(manifest_path.read_text(encoding="utf-8"))
    out: list[dict] = []
    for part_meta in manifest.get("分片") or []:
        part_file = book_dir / part_meta["文件"]
        part_list = json.loads(part_file.read_text(encoding="utf-8"))
        out.extend(part_list)
    if len(out) != int(manifest.get("条数", len(out))):
        raise ValueError(f"官方世界书条数校验失败: 实际 {len(out)} != 预期 {manifest.get('条数')}")
    return out


def resolve_dl_remote_script(index: int, code: str, remote_dir: Path | None) -> tuple[str, bool]:
    if not remote_dir or "const DL_REMOTE =" not in code:
        return code, False
    m = re.search(r'"file"\s*:\s*"([^"]+)"', code)
    if not m:
        return code, False
    remote_file = m.group(1)
    candidates = [
        remote_dir / f"{index:02d}_{remote_file}",
        remote_dir / remote_file,
    ]
    for cand in candidates:
        if cand.is_file():
            return cand.read_text(encoding="utf-8"), True
    raise FileNotFoundError(f"未在 {remote_dir} 中找到远程脚本 {remote_file} (index={index})")


def unpack_card(
    card_path: Path,
    out_dir: Path,
    card_slug: str = "",
    script_prefix: str = "s",
    rewrite_cdn: bool = True,
    with_sqlite: bool = False,
    remote_scripts_dir: Path | None = None,
    official_book_dir: Path | None = None,
    keep_config_override: bool = False,
) -> dict:
    with card_path.open("r", encoding="utf-8") as f:
        raw = json.load(f)

    card = raw.get("data", raw)
    ext = card.get("extensions") or {}
    cb = card.get("character_book") or {}

    if official_book_dir is not None:
        entries = load_official_book_entries(official_book_dir)
    else:
        raw_entries = cb.get("entries") or []
        entries = list(raw_entries.values()) if isinstance(raw_entries, dict) else list(raw_entries)

    if not keep_config_override:
        entries = [
            e for e in entries
            if str((e.get("comment") or e.get("name") or "")).strip().lower() != "[config_override]"
        ]

    raw_scripts = (ext.get("tavern_helper") or {}).get("scripts") or []
    scripts = hoist_mvu_script_first(raw_scripts)
    regex_scripts = ext.get("regex_scripts") or []

    slug = re.sub(r"[^a-z0-9_-]+", "", card_slug.strip().lower()) if card_slug else ""
    clean_prefix = re.sub(r"[^a-z0-9_-]+", "", (script_prefix or "s").strip().lower()) or "s"
    if slug:
        data_dir = out_dir / "data" / slug
        chunks_dir = data_dir / "wb_chunks"
        scripts_dir = data_dir / "scripts"
        vendor_rel = "../../../vendor"
    else:
        data_dir = out_dir / "data"
        chunks_dir = data_dir / "wb_chunks"
        scripts_dir = out_dir / "scripts"
        vendor_rel = "../vendor"

    for d in (data_dir, chunks_dir, scripts_dir):
        d.mkdir(parents=True, exist_ok=True)
    for old_f in chunks_dir.glob("chunk_*.json"):
        old_f.unlink()
    if slug:
        for pat in (f"{clean_prefix}[0-9][0-9]*.js", "s[0-9][0-9]*.js"):
            for old_s in scripts_dir.glob(pat):
                old_s.unlink()
    else:
        for old_s in scripts_dir.glob("[0-9][0-9]_*.js"):
            old_s.unlink()

    # 1. 拆分世界书（完整保留 position=4/@D0、selectiveLogic、递归控制、chunk 序号与 [initvar] 条目）
    wb_meta = []
    chunks: dict[int, dict[str, str]] = {}

    sqlite_path = data_dir / "wb_content.sqlite"
    if sqlite_path.exists() and not with_sqlite:
        sqlite_path.unlink()
    conn = None
    cur = None
    if with_sqlite:
        if sqlite_path.exists():
            sqlite_path.unlink()
        conn = sqlite3.connect(sqlite_path)
        cur = conn.cursor()
        cur.execute(
            """
            CREATE TABLE wb_meta (
                uid INTEGER PRIMARY KEY,
                comment TEXT,
                keys_json TEXT,
                secondary_keys_json TEXT,
                constant INTEGER,
                selective INTEGER,
                enabled INTEGER,
                position TEXT,
                insertion_order INTEGER,
                depth INTEGER,
                role INTEGER,
                use_regex INTEGER
            )
            """
        )
        cur.execute("CREATE TABLE wb_content (uid INTEGER PRIMARY KEY, content TEXT NOT NULL)")

    for idx, e in enumerate(entries):
        uid = int(e.get("id", e.get("uid", idx)))
        ex = e.get("extensions") or {}
        pos_val = resolve_entry_position(e, ex)
        enabled_val = bool(e.get("enabled")) if "enabled" in e else (not bool(e.get("disable", False)))
        chunk_id = idx // CHUNK_SIZE
        meta_item = {
            "uid": uid,
            "id": uid,
            "name": e.get("comment") or e.get("name") or f"条目 {idx + 1}",
            "comment": e.get("comment") or e.get("name") or "",
            "keys": e.get("keys") if isinstance(e.get("keys"), list) else (e.get("key") or []),
            "secondary_keys": e.get("secondary_keys") if isinstance(e.get("secondary_keys"), list) else (e.get("keysecondary") or []),
            "constant": bool(e.get("constant", False)),
            "selective": bool(e.get("selective", True)),
            "enabled": enabled_val,
            "position": pos_val,
            "insertion_order": int(e.get("insertion_order", e.get("order", 100))),
            "depth": int(e.get("depth") if e.get("depth") is not None else ex.get("depth", 4)),
            "role": int((e.get("role") if e.get("role") is not None else ex.get("role", 0)) or 0),
            "use_regex": bool(e.get("use_regex", ex.get("use_regex", False))),
            "prevent_recursion": bool(e.get("prevent_recursion", ex.get("prevent_recursion", False))),
            "exclude_recursion": bool(e.get("exclude_recursion", ex.get("exclude_recursion", False))),
            "selectiveLogic": int((e.get("selectiveLogic") if e.get("selectiveLogic") is not None else ex.get("selectiveLogic", 0)) or 0),
            "probability": int(ex.get("probability", e.get("probability", 100)) if ex.get("useProbability", True) else 100),
            "case_sensitive": ex.get("case_sensitive", e.get("caseSensitive", None)),
            "match_whole_words": ex.get("match_whole_words", e.get("matchWholeWords", None)),
            "scan_depth": ex.get("scan_depth", e.get("scanDepth", None)),
            "extensions": ex,
            "chunk": chunk_id,
        }
        wb_meta.append(meta_item)

        content = e.get("content") or ""
        if cur is not None:
            cur.execute(
                "INSERT OR REPLACE INTO wb_meta VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)",
                (
                    uid,
                    meta_item["comment"],
                    json.dumps(meta_item["keys"], ensure_ascii=False),
                    json.dumps(meta_item["secondary_keys"], ensure_ascii=False),
                    1 if meta_item["constant"] else 0,
                    1 if meta_item["selective"] else 0,
                    1 if meta_item["enabled"] else 0,
                    str(meta_item["position"]),
                    meta_item["insertion_order"],
                    meta_item["depth"],
                    meta_item["role"],
                    1 if meta_item["use_regex"] else 0,
                ),
            )
            cur.execute("INSERT OR REPLACE INTO wb_content VALUES (?, ?)", (uid, content))

        chunks.setdefault(chunk_id, {})[str(uid)] = content

    if conn is not None:
        conn.commit()
        conn.close()

    wb_meta_obj = {
        "bookName": cb.get("name") or card.get("name") or "未命名世界书",
        "bookVersion": str(card.get("character_version") or ""),
        "chunkSize": CHUNK_SIZE,
        "count": len(wb_meta),
        "entries": wb_meta,
    }
    if slug:
        wb_meta_obj["indexMode"] = "seq"

    wb_meta_path = data_dir / "wb_meta.json"
    wb_meta_path.write_text(json.dumps(wb_meta_obj, ensure_ascii=False), encoding="utf-8")

    for chunk_id, mapping in sorted(chunks.items()):
        chunk_file = chunks_dir / f"chunk_{chunk_id:03d}.json"
        chunk_file.write_text(json.dumps(mapping, ensure_ascii=False), encoding="utf-8")

    # 2. 导出正则规则
    (data_dir / "regex_scripts.json").write_text(
        json.dumps(regex_scripts, ensure_ascii=False, indent=2) + "\n",
        encoding="utf-8",
    )

    # 3. 拆分脚本、固化远程加载壳、离线改写 CDN 并执行兼容性体检
    script_manifest = []
    button_manifest = []
    rewrite_hits = 0
    remote_materialized = 0
    compat_warnings: list[str] = []

    for i, sc in enumerate(scripts):
        sname = sc.get("name") or f"script_{i}"
        fname = f"{clean_prefix}{i:02d}.js" if slug else safe_filename(i, sname)
        rel_script_file = f"data/{slug}/scripts/{fname}" if slug else f"scripts/{fname}"
        code = sc.get("content") or ""

        code, was_remote = resolve_dl_remote_script(i, code, remote_scripts_dir)
        if was_remote:
            remote_materialized += 1

        if sname == "斗罗配乐" and "DL_MUSIC_DATA" in code and len(code) > 500_000:
            code = DOULUO_EXTERNAL_MUSIC_JS

        if rewrite_cdn:
            code, n = rewrite_cdn_preserving_whitelist(code, vendor_rel)
            rewrite_hits += n

        compat_warnings.extend(scan_compat_warnings(sname, code))
        (scripts_dir / fname).write_text(code, encoding="utf-8")

        btn_cfg = sc.get("button") or {}
        buttons = btn_cfg.get("buttons") or [] if btn_cfg.get("enabled", True) else []
        for b in buttons:
            button_manifest.append(
                {
                    "script": sname,
                    "name": b.get("name"),
                    "visible": bool(b.get("visible", False)),
                }
            )

        script_manifest.append(
            {
                "index": i,
                "id": sc.get("id") or f"script_{i}",
                "name": sname,
                "file": rel_script_file,
                "enabled": bool(sc.get("enabled", True)),
                "sizeBytes": len(code.encode("utf-8")),
                "info": sc.get("info") or "",
                "data": sc.get("data") if isinstance(sc.get("data"), dict) else {},
                "button": btn_cfg if isinstance(btn_cfg.get("buttons") if isinstance(btn_cfg, dict) else None, list) else {"enabled": False, "buttons": []},
            }
        )

    # 4. 导出卡片元数据与清单
    alt_greetings = [
        g for g in (card.get("alternate_greetings") or [])
        if isinstance(g, str) and g.strip()
    ]
    card_meta = {
        "cardId": f"builtin_{slug}" if slug else "douluo_default",
        "builtin": True,
        "name": card.get("name") or raw.get("name") or "未命名角色卡",
        "spec": raw.get("spec") or "chara_card_v3",
        "character_version": str(card.get("character_version") or ""),
        "creator": card.get("creator") or "",
        "description": card.get("description") or "",
        "personality": card.get("personality") or "",
        "scenario": card.get("scenario") or "",
        "first_mes": card.get("first_mes") or "<开局创建角色>",
        "alternate_greetings": alt_greetings,
        "mes_example": card.get("mes_example") or "",
        "system_prompt": card.get("system_prompt") or "",
        "post_history_instructions": card.get("post_history_instructions") or "",
        "tags": card.get("tags") if isinstance(card.get("tags"), list) else [],
        "depth_prompt": ext.get("depth_prompt") or {},
        "worldbookName": cb.get("name") or card.get("name") or "默认世界书",
        "worldbookCount": len(wb_meta),
        "regexCount": len(regex_scripts),
        "extensions": {
            k: v for k, v in ext.items()
            if k not in ("tavern_helper", "regex_scripts")
        },
        "scripts": script_manifest,
        "buttons": button_manifest,
    }
    (data_dir / "card_meta.json").write_text(
        json.dumps(card_meta, ensure_ascii=False, indent=2) + "\n",
        encoding="utf-8",
    )

    result = {
        "mode": f"extra_builtin ({slug})" if slug else "default_main",
        "source_mb": round(card_path.stat().st_size / 1024 / 1024, 2),
        "wb_entries": len(wb_meta),
        "wb_meta_kb": round(wb_meta_path.stat().st_size / 1024, 1),
        "wb_chunks": len(chunks),
        "scripts_count": len(script_manifest),
        "remote_materialized": remote_materialized,
        "regex_count": len(regex_scripts),
        "cdn_rewrites": rewrite_hits,
        "compat_warnings": compat_warnings,
    }
    if slug:
        result["register_hint"] = f"{{ cardId: 'builtin_{slug}', dataDir: './data/{slug}' }}"
    return result


def main():
    parser = argparse.ArgumentParser(description="拆解 SillyTavern V2/V3 角色卡为「咕咕宇宙」按需分片内置资产")
    parser.add_argument("card_json", type=Path, help="原始角色卡 JSON 路径")
    parser.add_argument("-o", "--out", type=Path, default=Path("public"), help="public 目录路径（默认 ./public）")
    parser.add_argument("--card-slug", default="", help="扩展内置卡英文目录名（如 re0 / guzhenren；留空则拆解为默认主卡）")
    parser.add_argument("--script-prefix", default="s", help="扩展内置卡脚本文件名前缀（默认 s，如 guzhenren 使用 g -> g00.js）")
    parser.add_argument("--remote-scripts-dir", type=Path, default=None, help="DL_REMOTE 远程脚本本地缓存目录（用于离线固化）")
    parser.add_argument("--official-book-dir", type=Path, default=None, help="官方干净世界书分片目录（含 manifest.json 与 part-*.json）")
    parser.add_argument("--keep-config-override", action="store_true", help="保留世界书中的 [config_override] 条目")
    parser.add_argument("--keep-cdn", action="store_true", help="不改写 jsDelivr 外部链接")
    parser.add_argument("--with-sqlite", action="store_true", help="同时导出 wb_content.sqlite")
    args = parser.parse_args()

    stats = unpack_card(
        args.card_json,
        args.out,
        card_slug=args.card_slug,
        script_prefix=args.script_prefix,
        rewrite_cdn=not args.keep_cdn,
        with_sqlite=args.with_sqlite,
        remote_scripts_dir=args.remote_scripts_dir,
        official_book_dir=args.official_book_dir,
        keep_config_override=args.keep_config_override,
    )
    print(json.dumps(stats, ensure_ascii=False, indent=2))


if __name__ == "__main__":
    main()
