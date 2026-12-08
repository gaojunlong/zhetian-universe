#!/usr/bin/env python3
"""无缓存多线程本地预览服务器（支持 UTF-8 JS MIME 与 /api/images/upload 本地图片落盘）"""
import base64
import http.server
import json
import re
import sys
from pathlib import Path

PORT = int(sys.argv[1]) if len(sys.argv) > 1 else 8080
DIR = Path(sys.argv[2] if len(sys.argv) > 2 else "public").resolve()


def _safe_seg(s: str, fallback: str) -> str:
    cleaned = re.sub(r'[\\/:*?"<>|\s]+', "_", str(s or "").strip())
    while ".." in cleaned:
        cleaned = cleaned.replace("..", "_")
    cleaned = cleaned.strip(".")
    return cleaned or fallback


class NoCacheHandler(http.server.SimpleHTTPRequestHandler):
    extensions_map = {
        **http.server.SimpleHTTPRequestHandler.extensions_map,
        ".js": "application/javascript; charset=utf-8",
        ".mjs": "application/javascript; charset=utf-8",
        ".css": "text/css; charset=utf-8",
        ".json": "application/json; charset=utf-8",
        ".html": "text/html; charset=utf-8",
        ".webp": "image/webp",
        ".png": "image/png",
        ".jpg": "image/jpeg",
        ".svg": "image/svg+xml",
    }

    def __init__(self, *args, **kwargs):
        super().__init__(*args, directory=str(DIR), **kwargs)

    def end_headers(self):
        self.send_header("Cache-Control", "no-store, no-cache, must-revalidate, max-age=0")
        self.send_header("Pragma", "no-cache")
        super().end_headers()

    def do_POST(self):
        if self.path.split("?", 1)[0] == "/api/images/upload":
            try:
                length = int(self.headers.get("Content-Length", "0"))
                if length <= 0 or length > 20 * 1024 * 1024:
                    self.send_error(413, "Payload Too Large")
                    return
                raw = self.rfile.read(length).decode("utf-8")
                body = json.loads(raw) if raw else {}
                ch_dir = _safe_seg(body.get("ch_name"), "douluo")
                fname = _safe_seg(body.get("filename"), "avatar")
                raw_fmt = _safe_seg(body.get("format"), "webp").lower()
                fmt = raw_fmt if raw_fmt in ("webp", "png", "jpg", "jpeg", "gif") else "webp"
                b64 = str(body.get("image") or "")
                if "," in b64 and b64.startswith("data:"):
                    b64 = b64.split(",", 1)[1]
                img_bytes = base64.b64decode(b64)
                rel_path = Path("user") / "images" / ch_dir / f"{fname}.{fmt}"
                images_root = (DIR / "user" / "images").resolve()
                target = (DIR / rel_path).resolve()
                if not target.is_relative_to(images_root):
                    self.send_error(403, "Forbidden path")
                    return
                target.parent.mkdir(parents=True, exist_ok=True)
                target.write_bytes(img_bytes)
                resp = json.dumps({"path": rel_path.as_posix()}, ensure_ascii=False).encode("utf-8")
                self.send_response(200)
                self.send_header("Content-Type", "application/json; charset=utf-8")
                self.send_header("Content-Length", str(len(resp)))
                self.end_headers()
                self.wfile.write(resp)
                return
            except Exception as exc:
                err = json.dumps({"error": str(exc)}, ensure_ascii=False).encode("utf-8")
                self.send_response(500)
                self.send_header("Content-Type", "application/json; charset=utf-8")
                self.send_header("Content-Length", str(len(err)))
                self.end_headers()
                self.wfile.write(err)
                return

        self.send_error(404, "Unsupported POST endpoint")


class ReusableThreadingHTTPServer(http.server.ThreadingHTTPServer):
    allow_reuse_address = True


if __name__ == "__main__":
    with ReusableThreadingHTTPServer(("127.0.0.1", PORT), NoCacheHandler) as httpd:
        print(f"Serving {DIR} at http://localhost:{PORT} (ThreadingHTTPServer + /api/images/upload)")
        httpd.serve_forever()
