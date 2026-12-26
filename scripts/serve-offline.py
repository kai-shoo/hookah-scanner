"""Optional standalone launcher. The build embeds its public file list here."""

import hashlib
from pathlib import Path
import stat
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer

ASSETS = {}
TYPES = {
    ".html": "text/html; charset=utf-8",
    ".css": "text/css; charset=utf-8",
    ".js": "text/javascript; charset=utf-8",
    ".wasm": "application/wasm",
    ".mjs": "text/javascript; charset=utf-8",
    ".json": "application/json",
    ".webmanifest": "application/manifest+json",
    ".woff2": "font/woff2",
    ".webp": "image/webp",
    ".png": "image/png",
    ".svg": "image/svg+xml",
}


def load_assets():
    if not ASSETS:
        raise SystemExit("Run the launcher from a generated offline build.")
    root = Path(__file__).absolute().parent
    files = {}
    for name, digest in ASSETS.items():
        path = root
        for part in name.split("/"):
            if part in ("", ".", "..") or "\\" in part or ":" in part:
                raise SystemExit(f"Invalid asset path: {name}")
            path = path / part
            info = path.lstat()
            if stat.S_ISLNK(info.st_mode) or getattr(info, "st_file_attributes", 0) & stat.FILE_ATTRIBUTE_REPARSE_POINT:
                raise SystemExit(f"Linked asset: {name}")
        if not stat.S_ISREG(info.st_mode) or info.st_nlink != 1:
            raise SystemExit(f"Expected regular file: {name}")
        body = path.read_bytes()
        if hashlib.sha256(body).hexdigest() != digest:
            raise SystemExit(f"Modified asset: {name}")
        files["/" + name] = (TYPES[path.suffix], body)
    files["/"] = files["/index.html"]
    return files


class Scanner(BaseHTTPRequestHandler):
    def do_HEAD(self):
        self.respond(False)

    def do_GET(self):
        self.respond(True)

    def respond(self, send_body):
        asset = self.server.assets.get(self.path.partition("?")[0])
        if asset is None:
            self.send_error(404)
            return
        mime, body = asset
        self.send_response(200)
        self.send_header("Content-Type", mime)
        self.send_header("Content-Length", str(len(body)))
        self.send_header("Cache-Control", "no-store")
        self.send_header("X-Content-Type-Options", "nosniff")
        self.end_headers()
        if send_body:
            self.wfile.write(body)

    def log_message(self, *args):
        pass


if __name__ == "__main__":
    try:
        assets = load_assets()
        with ThreadingHTTPServer(("127.0.0.1", 0), Scanner) as server:
            server.assets = assets
            print(f"http://127.0.0.1:{server.server_port}/", flush=True)
            server.serve_forever()
    except KeyboardInterrupt:
        pass
    except OSError as error:
        raise SystemExit(str(error))
