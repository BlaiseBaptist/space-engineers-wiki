#!/usr/bin/env python3
"""Static server for the generated wiki (safe to expose through Tailscale Funnel).

GET/HEAD only; no directory listings; no dotfiles; never follows paths outside the site
root; custom 404 page; conservative security headers.

Usage: serve.py [port=8751] [site root=build/site] [bind host=127.0.0.1] [--dev|--prod]
Dev mode (any port other than 8751, a non-loopback host, --dev or WIKI_DEV=1) injects a purple
dev theme so a dev server is never mistaken for the live site; --prod / WIKI_DEV=0 disables it.
"""
import http.server, io, os, re, socketserver, sys, urllib.parse
from pathlib import Path

def parse_config(argv=None):
    """Parse CLI args and env for port, site root, bind host, and dev-server mode."""
    argv = list(sys.argv[1:] if argv is None else argv)
    flags = {a for a in argv if a in ("--dev", "--prod")}
    pos = [a for a in argv if a not in ("--dev", "--prod")]
    port = int(pos[0]) if len(pos) > 0 else 8751
    root = Path(pos[1] if len(pos) > 1 else Path(__file__).parent / "build" / "site").resolve()
    host = pos[2] if len(pos) > 2 else os.environ.get("BIND_HOST", "127.0.0.1")
    env = os.environ.get("WIKI_DEV", os.environ.get("DEV", "")).strip().lower()
    if "--prod" in flags or env in ("0", "false", "no", "off"):
        dev = False
    elif "--dev" in flags or env in ("1", "true", "yes", "on"):
        dev = True
    else:
        dev = port != 8751 or host != "127.0.0.1"
    return root, port, host, dev


ROOT, PORT, HOST, DEV = parse_config()

DEV_CSS = """
:root{--bg:#15142a;--panel:#1f1e3a;--panel2:#292749;--line:#43417c;--fg:#e9ebfa;--muted:#a9abcf;--accent:#66a7ff;--accent2:#b79cff;--link:#9cc6ff;--focus:#b79cff;--header-bg:#100f24ee;--code-bg:#110f25;--code-inline:#2c2a52;--inset:#121128;--row-hover:#2c2a52;--btn-bg:#272a5a;--btn-hover:#343a7a;--btn-line:#6a82e6;--on-bg:#303670;--dev-glow:#6a82ff3a}
body{background:radial-gradient(circle at top center,var(--dev-glow) 0%,var(--bg) 520px)}
header.top{box-shadow:0 2px 18px var(--dev-glow)}
header.top{border-bottom:2px solid #8f7cff}
.brand::after{content:"DEV";font-size:.66rem;line-height:1;letter-spacing:.08em;padding:.22em .5em;border-radius:99px;background:#552b96;border:1px solid #d4b2ff;color:#f7f0ff;font-weight:700}
footer{background:var(--code-bg)}
""".strip().encode()
DEV_STYLE_TAG = b'<style id="dev-theme">' + DEV_CSS + b"</style>"
_HEAD_END_RE = re.compile(rb"</head>", re.IGNORECASE)
_BODY_START_RE = re.compile(rb"<body\b", re.IGNORECASE)


def inject_dev_theme(body):
    """Inject the purplish dev-theme stylesheet into an HTML payload."""
    if b'id="dev-theme"' in body:
        return body
    if _HEAD_END_RE.search(body):
        return _HEAD_END_RE.sub(DEV_STYLE_TAG + b"</head>", body, count=1)
    if _BODY_START_RE.search(body):
        return _BODY_START_RE.sub(DEV_STYLE_TAG + b"<body", body, count=1)
    return DEV_STYLE_TAG + body


HEADERS = {
    "X-Content-Type-Options": "nosniff",
    "X-Frame-Options": "DENY",
    "Referrer-Policy": "no-referrer",
    "Content-Security-Policy": "default-src 'self'; img-src 'self' data:; style-src 'self' 'unsafe-inline'; script-src 'self'; object-src 'none'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'",
    "Permissions-Policy": "interest-cohort=()",
}


class Handler(http.server.SimpleHTTPRequestHandler):
    server_version = "wiki"
    sys_version = ""
    extensions_map = {**http.server.SimpleHTTPRequestHandler.extensions_map, ".js": "text/javascript", ".svg": "image/svg+xml"}

    def __init__(self, *a, **kw):
        super().__init__(*a, directory=str(ROOT), **kw)

    def end_headers(self):
        for k, v in HEADERS.items():
            self.send_header(k, v)
        # versioned assets (?v=hash) can be cached for good in prod; dev revalidates cleanly
        if DEV:
            self.send_header("Cache-Control", "no-store")
        elif self.path.startswith("/assets/") and "?v=" in self.path:
            self.send_header("Cache-Control", "public, max-age=31536000, immutable")
        elif self.path.startswith("/icons/"):
            self.send_header("Cache-Control", "public, max-age=3600")
        else:
            self.send_header("Cache-Control", "no-cache")
        super().end_headers()

    def _dev_html_path(self):
        raw_path = urllib.parse.unquote(self.path.split("?", 1)[0].split("#", 1)[0])
        target = Path(self.translate_path(self.path))
        if target.is_dir():
            if not raw_path.endswith("/"):
                return None
            for index in ("index.html", "index.htm"):
                candidate = (target / index).resolve()
                if candidate.is_file() and ROOT in candidate.parents:
                    return candidate
            return None
        if target.is_file() and target.suffix.lower() in (".html", ".htm"):
            return target
        return None

    def send_head(self):
        if DEV:
            html_file = self._dev_html_path()
            if html_file is not None:
                try:
                    body = inject_dev_theme(html_file.read_bytes())
                except OSError:
                    self.send_error(404)
                    return None
                self.send_response(200)
                self.send_header("Content-Type", "text/html; charset=utf-8")
                self.send_header("Content-Length", str(len(body)))
                self.end_headers()
                return io.BytesIO(body)
        return super().send_head()

    def translate_path(self, path):
        p = Path(super().translate_path(path)).resolve()
        # stay inside the site root, refuse dotfiles anywhere in the path
        if (p != ROOT and ROOT not in p.parents) or any(part.startswith(".") for part in p.relative_to(ROOT).parts if p != ROOT):
            return str(ROOT / "__forbidden__")
        return str(p)

    def list_directory(self, path):
        self.send_error(404)
        return None

    def send_error(self, code, message=None, explain=None):
        page = ROOT / "404.html"
        if code == 404 and page.is_file():
            body = page.read_bytes()
            if DEV:
                body = inject_dev_theme(body)
            self.send_response(404)
            self.send_header("Content-Type", "text/html; charset=utf-8")
            self.send_header("Content-Length", str(len(body)))
            self.end_headers()
            if self.command != "HEAD":
                self.wfile.write(body)
            return
        super().send_error(code, message, explain)

    def _refuse(self):
        self.send_response(405)
        self.send_header("Allow", "GET, HEAD")
        self.send_header("Content-Length", "0")
        self.end_headers()

    do_POST = do_PUT = do_PATCH = do_DELETE = do_OPTIONS = do_CONNECT = do_TRACE = _refuse

    def log_message(self, fmt, *args):
        pass  # no access logs


class Server(http.server.ThreadingHTTPServer):
    daemon_threads = True

    def server_bind(self):
        # HTTPServer.server_bind does a reverse DNS lookup (getfqdn) that can stall startup.
        socketserver.TCPServer.server_bind(self)
        self.server_name, self.server_port = self.server_address[:2]


if __name__ == "__main__":
    with Server((HOST, PORT), Handler) as srv:
        srv.serve_forever()
