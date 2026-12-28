from functools import partial
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from threading import Thread
import unittest
from urllib.error import HTTPError
from urllib.request import urlopen

PUBLIC = Path(__file__).resolve().parents[2] / "public"


class SiteTest(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        handler = partial(SimpleHTTPRequestHandler, directory=str(PUBLIC))
        server = ThreadingHTTPServer(("127.0.0.1", 0), handler)
        Thread(target=server.serve_forever, daemon=True).start()
        cls.addClassCleanup(server.server_close)
        cls.addClassCleanup(server.shutdown)
        cls.origin = f"http://127.0.0.1:{server.server_port}"

    def test_page_and_assets(self):
        with urlopen(self.origin + "/") as page:
            html = page.read().decode()
        self.assertIn('type="module" src="./src/main.js"', html)
        for path, mime in [("src/main.js", "javascript"), ("styles/base.css", "text/css"),
                           ("icons/wand.svg", "image/svg+xml")]:
            with self.subTest(path=path), urlopen(self.origin + "/" + path) as asset:
                self.assertIn("./" + path, html)
                self.assertIn(mime, asset.headers.get_content_type())
                self.assertTrue(asset.read())

    def test_public_boundary(self):
        self.assertFalse(any(p.is_symlink() for p in PUBLIC.rglob("*")))
        for path in ("doc/", "doc/req.md", "ref/", "ref/lightstick.1yeol.fans.har",
                     "%2e%2e/doc/req.md", "tests/", ".git/config"):
            with self.subTest(path=path), self.assertRaises(HTTPError) as error:
                urlopen(self.origin + "/" + path)
            error.exception.close()
            self.assertEqual(error.exception.code, 404)
