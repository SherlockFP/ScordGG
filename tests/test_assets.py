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
        for bad in ("/v/x/../../scord/db.py", "/v/x/%2e%2e/%2e%2e/scord/db.py", "/v/x/..%2f..%2fscord/db.py", "/v/x", "/v/", "/v/x/js"):
            self.assertEqual(self.http.get(bad).status_code, 404, bad)
