#!/usr/bin/env python3
"""Local static dev server with file watching and SSE-based auto reload.

Serves the repository root, injects a small EventSource reload snippet into
HTML responses, and pushes a reload event whenever watched files change.
"""

from __future__ import annotations

import argparse
import functools
import io
import os
import threading
import time
from http import HTTPStatus
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path

WATCH_EXTENSIONS = {".html", ".css", ".js", ".svg", ".png", ".jpg", ".json"}
IGNORED_DIRS = {".git", ".github", "_site", "scripts", "__pycache__"}
RELOAD_ENDPOINT = "/__livereload"
POLL_INTERVAL_SECONDS = 0.3
SSE_HEARTBEAT_SECONDS = 15.0

RELOAD_SNIPPET = (
    b"<script>"
    b"(() => {"
    b"const source = new EventSource('/__livereload');"
    b"source.addEventListener('reload', () => location.reload());"
    b"})();"
    b"</script>"
)


class FileWatcher:
    """Polls project files for changes and wakes waiting SSE listeners."""

    def __init__(self, root: Path, interval: float = POLL_INTERVAL_SECONDS) -> None:
        self._root = root
        self._interval = interval
        self._condition = threading.Condition()
        self._version = 0
        self._stop_event = threading.Event()
        self._snapshot = self._scan()
        self._thread = threading.Thread(target=self._run, daemon=True)

    def start(self) -> None:
        """Start the background polling thread."""
        self._thread.start()

    def stop(self) -> None:
        """Signal the watcher thread to exit and wake waiting clients."""
        self._stop_event.set()
        with self._condition:
            self._condition.notify_all()

    @property
    def version(self) -> int:
        with self._condition:
            return self._version

    def wait_for_change(self, known_version: int, timeout: float) -> tuple[bool, int]:
        """Block until the version changes or timeout expires."""
        with self._condition:
            if self._version != known_version:
                return True, self._version
            self._condition.wait(timeout=timeout)
            return self._version != known_version, self._version

    def _scan(self) -> dict[str, int]:
        snapshot: dict[str, int] = {}
        for dirpath, dirnames, filenames in os.walk(self._root):
            dirnames[:] = [d for d in dirnames if d not in IGNORED_DIRS]
            for filename in filenames:
                path = Path(dirpath) / filename
                if path.suffix.lower() not in WATCH_EXTENSIONS:
                    continue
                try:
                    snapshot[str(path)] = path.stat().st_mtime_ns
                except OSError:
                    continue
        return snapshot

    def _run(self) -> None:
        while not self._stop_event.wait(self._interval):
            current = self._scan()
            if current == self._snapshot:
                continue
            self._snapshot = current
            with self._condition:
                self._version += 1
                self._condition.notify_all()


def inject_reload_script(html_bytes: bytes) -> bytes:
    """Insert the live-reload script before </body>, or append it."""
    lower = html_bytes.lower()
    idx = lower.rfind(b"</body>")
    if idx == -1:
        return html_bytes + RELOAD_SNIPPET
    return html_bytes[:idx] + RELOAD_SNIPPET + b"\n" + html_bytes[idx:]


class LiveReloadHandler(SimpleHTTPRequestHandler):
    """HTTP handler with no-store caching, HTML script injection, and SSE reload."""

    watcher: FileWatcher

    def do_GET(self) -> None:
        if self.path.split("?", 1)[0] == RELOAD_ENDPOINT:
            self._handle_sse()
            return
        super().do_GET()

    def end_headers(self) -> None:
        self.send_header("Cache-Control", "no-store")
        super().end_headers()

    def send_head(self):
        clean_path = self.path.split("?", 1)[0].split("#", 1)[0]
        path = Path(self.translate_path(self.path))
        if path.is_dir():
            if not clean_path.endswith("/"):
                return super().send_head()
            index_path = path / "index.html"
            if not index_path.is_file():
                return super().send_head()
            path = index_path
        if path.suffix.lower() != ".html" or not path.is_file():
            return super().send_head()

        try:
            content = inject_reload_script(path.read_bytes())
        except OSError:
            self.send_error(HTTPStatus.NOT_FOUND, "File not found")
            return None

        self.send_response(HTTPStatus.OK)
        self.send_header("Content-Type", "text/html; charset=utf-8")
        self.send_header("Content-Length", str(len(content)))
        self.end_headers()
        return io.BytesIO(content)

    def _handle_sse(self) -> None:
        self.send_response(HTTPStatus.OK)
        self.send_header("Content-Type", "text/event-stream")
        self.send_header("Connection", "keep-alive")
        self.end_headers()

        known_version = self.watcher.version
        try:
            self.wfile.write(b": connected\n\n")
            self.wfile.flush()
            while True:
                changed, known_version = self.watcher.wait_for_change(
                    known_version, timeout=SSE_HEARTBEAT_SECONDS
                )
                if changed:
                    self.wfile.write(b"event: reload\ndata: now\n\n")
                else:
                    self.wfile.write(b": keep-alive\n\n")
                self.wfile.flush()
        except (BrokenPipeError, ConnectionResetError, OSError):
            return


class DevHTTPServer(ThreadingHTTPServer):
    allow_reuse_address = True
    daemon_threads = True


def parse_args() -> argparse.Namespace:
    parser = argparse.ArgumentParser(
        description="Serve static files and auto-reload browser on changes."
    )
    parser.add_argument("--host", default="127.0.0.1", help="Bind host (default: 127.0.0.1)")
    parser.add_argument("--port", type=int, default=8000, help="Bind port (default: 8000)")
    return parser.parse_args()


def main() -> None:
    args = parse_args()
    root = Path(__file__).resolve().parent.parent

    watcher = FileWatcher(root)
    watcher.start()

    handler_cls = functools.partial(LiveReloadHandler, directory=str(root))
    LiveReloadHandler.watcher = watcher

    server = DevHTTPServer((args.host, args.port), handler_cls)
    print(f"Serving {root} at http://{args.host}:{args.port}/ (auto-reload enabled)")
    print("Press Ctrl+C to stop.")
    try:
        server.serve_forever()
    except KeyboardInterrupt:
        print("\nStopping dev server...")
    finally:
        watcher.stop()
        server.server_close()


if __name__ == "__main__":
    main()
