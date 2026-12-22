#!/usr/bin/env python3
"""
Server statis untuk pratinjau (port 8099) dengan header anti-cache.
Cache-Control: no-cache memaksa browser & proxy selalu memvalidasi file
ke server — sw.js dan js/config.js tidak akan pernah nyangkut versi lama.
Dijalankan otomatis oleh lingkungan pratinjau; tidak diperlukan untuk deploy
(GitHub Pages).
"""
import http.server


class NoCacheHandler(http.server.SimpleHTTPRequestHandler):
    def end_headers(self):
        self.send_header("Cache-Control", "no-cache, must-revalidate")
        super().end_headers()


if __name__ == "__main__":
    http.server.ThreadingHTTPServer(("0.0.0.0", 8099), NoCacheHandler).serve_forever()
