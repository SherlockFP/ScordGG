import re

from tests.helpers import ApiTest


class Assets(ApiTest):
    def test_versioned_files_are_cached_forever(self):
        html = self.http.get("/").text
        links = re.findall(r'(?:href|src)="(/v/[^"]+)"', html)
        self.assertGreater(len(links), 40)
        self.assertNotIn("/static/css/", html)
        for url in links:
            r = self.http.get(url)
            self.assertEqual(r.status_code, 200, url)
            self.assertIn("immutable", r.headers["cache-control"], url)
        css = self.http.get(next(u for u in links if u.endswith("app.css"))).text
        self.assertIn(".composer", css)

    def test_heavy_windows_are_not_in_the_first_load(self):
        links = re.findall(r'rel="modulepreload" href="(/v/[^"]+)"', self.http.get("/").text)
        for name in ("settings", "server-settings", "feed", "discover", "word", "tables", "chess", "tavla", "cup", "curcuna", "quests", "collection", "albums", "plan"):
            self.assertFalse([u for u in links if u.endswith(f"/views/{name}.js")], name)
            self.assertEqual(self.http.get(links[0].split("/js/")[0] + f"/js/views/{name}.js").status_code, 200)

    def test_old_version_and_traversal(self):
        r = self.http.get("/v/eski/js/main.js")
        self.assertEqual((r.status_code, r.headers["cache-control"]), (200, "no-cache"))
        build = re.search(r'"/v/(\w+)/', self.http.get("/").text)[1]
        for bad in (f"/v/{build}/%2e%2e/tests/x.js", f"/v/{build}//etc/x.js", f"/v/{build}/yok.js", "/v/x/../../scord/db.py", "/v/x/%2e%2e/%2e%2e/scord/db.py", "/v/x/..%2f..%2fscord/db.py", "/v/x", "/v/", "/v/x/js"):
            self.assertEqual(self.http.get(bad).status_code, 404, bad)

    def test_packed_files_match_the_plain_ones(self):
        """Hazır sıkıştırılmış dosya, sıkıştırma istemeyene giden ile aynı içerik ve güvenlik başlıklarını taşır."""
        for url in re.findall(r'(?:href|src)="(/v/[^"]+\.(?:js|css))"', self.http.get("/").text):
            packed, plain = self.http.get(url), self.http.get(url, headers={"Accept-Encoding": "identity"})
            self.assertEqual(packed.headers["content-encoding"], "gzip")
            self.assertEqual(packed.content, plain.content, url)
            for k in ("content-type", "cache-control", "content-security-policy", "x-content-type-options", "referrer-policy"):
                self.assertEqual(packed.headers[k], plain.headers[k], (url, k))
