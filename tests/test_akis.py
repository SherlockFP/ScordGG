import json
import unittest

from tests.helpers import ApiTest, User

from scord import akis, core, db, gundem, hub

HOUR = 3600_000
BSKY = {"uri": "at://did:plc:x/app.bsky.feed.post/abc", "author": {"handle": "ada.bsky.social", "displayName": "Ada", "labels": []}, "labels": [], "likeCount": 40}


def bsky(text, **more):
    return {"post": BSKY | {"uri": f"at://x/p/{abs(hash(text))}", "record": {"text": text, "langs": ["tr"], "createdAt": "2027-01-01T10:00:00.000Z"}} | more}


class AkisTest(ApiTest):
    def befriend(self, a, b):
        a.post("/friends", {"user_id": b.id})
        b.put(f"/friends/{a.id}")

    def ids(self, u, query):
        return [p["id"] for p in u.get(f"/akis?{query}")["posts"]]

    def old(self, post, hours):
        """Gönderiyi geçmişe taşır."""
        new = core.id_at(core.now() - int(hours * HOUR)) + post["id"] % 1000
        db.run("PRAGMA foreign_keys=OFF")
        for table, col in (("posts", "id"), ("post_tags", "post_id"), ("post_extra", "post_id"), ("post_likes", "post_id")):
            db.run(f"UPDATE {table} SET {col}=? WHERE {col}=?", new, post["id"])
        db.run("PRAGMA foreign_keys=ON")
        return new

    def test_follow(self):
        a, b = User(self), User(self)
        open_, closed = (b.post("/posts", {"content": v, "visibility": v})["id"] for v in ("public", "friends"))
        self.assertEqual(a.put(f"/users/{b.id}/follow"), {"following": True, "follows_me": False, "followers": 1})
        a.put(f"/users/{b.id}/follow")
        self.assertEqual([n["kind"] for n in b.get("/notifications?only=social")["items"]], ["follow"])
        self.assertEqual(self.ids(a, "tab=takip"), [open_])  # takip, yalnızca arkadaşlara açık olanı göstermez
        a.get(f"/posts/{closed}", code=404)
        self.assertTrue(a.get(f"/users/{b.id}")["following"])
        with a.ws() as wa:
            new = b.post("/posts", {"content": "canlı", "visibility": "public"})
            self.assertEqual(wa.wait("post")["id"], new["id"])
            b.post("/posts", {"content": "gizli"})
            self.assertNotIn("post", [t for t, _ in wa.drain()])
            b.patch(f"/posts/{new['id']}", {"visibility": "friends"})
            self.assertEqual(wa.wait("post_delete")["id"], new["id"])
            self.assertNotIn("post_update", [t for t, _ in wa.drain()])
        a.put(f"/users/{a.id}/follow", code=422)
        b.put(f"/blocks/{a.id}")
        self.assertFalse(db.one("SELECT 1 FROM follows WHERE target_id=?", b.id))
        a.put(f"/users/{b.id}/follow", code=404)

    def test_notifications_do_not_leak_friends_only_text(self):
        a, b, c = User(self, "Ada"), User(self, "Bora"), User(self, "Can")
        src = a.post("/posts", {"content": "kaynak", "visibility": "public"})
        b.post("/posts", {"content": "aramızda", "quote": src["id"]})  # Ada, Bora'nın arkadaşı değil
        self.assertNotIn("post_quote", [n["kind"] for n in a.get("/notifications")["items"]])
        self.befriend(a, b)
        p = b.post("/posts", {"content": "arkadaşlara"})
        said = a.post(f"/posts/{p['id']}/comments", {"content": "yorum"})["id"]
        a.delete(f"/friends/{b.id}")
        b.post(f"/posts/{p['id']}/comments", {"content": "artık göremez", "parent": said})
        self.assertNotIn("post_reply", [n["kind"] for n in a.get("/notifications")["items"]])
        b.put(f"/posts/{src['id']}/repost")
        self.assertEqual(self.ids(c, f"tab=kisi&user={b.id}"), [src["id"]])
        b.put(f"/blocks/{c.id}")
        self.assertEqual(self.ids(c, f"tab=kisi&user={b.id}"), [])

    def test_bots_stay_out(self):
        a, bot = User(self), User(self)
        p = bot.post("/posts", {"content": "#robotgündem", "visibility": "public"})
        db.insert("bots", user_id=bot.id)
        hub.bots[bot.id] = "online"
        self.addCleanup(hub.bots.pop, bot.id)
        for q in ("tab=sana", "tab=sana&order=tarih", "tab=etiket&tag=robotgündem"):
            self.assertNotIn(p["id"], self.ids(a, q))
        self.assertEqual(a.get("/akis/etiketler?q=robot"), [])
        self.assertNotIn(bot.id, [s["user"]["id"] for s in a.get("/akis/oneriler")])
        a.put(f"/users/{bot.id}/follow", code=403)

    def test_repost_and_quote(self):
        a, b, c = User(self), User(self), User(self)
        self.befriend(a, b)
        src = c.post("/posts", {"content": "kaynak", "visibility": "public"})
        self.assertEqual(b.put(f"/posts/{src['id']}/repost")["reposts"], 1)
        p = a.get("/akis?tab=arkadas")["posts"][0]
        self.assertEqual((p["id"], p["by"]["id"], p["reposts"], p["reposted"]), (src["id"], b.id, 1, False))
        self.assertEqual(c.get("/notifications")["items"][0]["kind"], "post_repost")
        q = b.post("/posts", {"content": "bak buna", "visibility": "public", "quote": src["id"]})
        self.assertEqual((q["quote"]["content"], a.get(f"/posts/{src['id']}")["quotes"]), ("kaynak", 1))
        c.put(f"/blocks/{a.id}")  # engelli kişi alıntının içinden de görünmez
        self.assertEqual([(p["quote"], p["quote_id"]) for p in a.get("/akis?tab=arkadas")["posts"] if p["id"] == q["id"]], [(None, src["id"])])
        self.assertNotIn(src["id"], self.ids(a, "tab=arkadas"))
        c.patch(f"/posts/{src['id']}", {"visibility": "friends"})
        self.assertIsNone(b.get(f"/posts/{q['id']}")["quote"])
        mine = a.post("/posts", {"content": "bize özel"})
        b.put(f"/posts/{mine['id']}/repost", code=422)
        b.post("/posts", {"content": "x", "quote": mine["id"]}, code=422)
        c.put(f"/posts/{mine['id']}/repost", code=404)
        b.delete(f"/posts/{q['id']}/repost")

    def test_mentions_tags_trends(self):
        a, b, c = User(self), User(self), User(self)
        p = a.post("/posts", {"content": f"@{b.username}. ve @yokboyle #İstanbul #2027 https://x.com/a#parca", "visibility": "public"})
        self.assertEqual(p["content"].split()[0], f"<@{b.id}>.")
        self.assertEqual([m["id"] for m in p["mentions"]], [b.id])
        self.assertIn("@yokboyle", p["content"])
        self.assertEqual(b.get("/notifications?only=mention")["items"][0]["kind"], "post_mention")
        a.post("/posts", {"content": f"@{c.username} görmez"})  # arkadaşı değil: haber gitmez
        self.assertEqual(c.get("/notifications")["items"], [])
        c.post("/posts", {"content": "#istanbul güzel", "visibility": "public"})
        a.post("/posts", {"content": "#gizlietiket"})
        c.post("/posts", {"content": "#tekkisi #tekkisi", "visibility": "public"})
        c.post("/posts", {"content": "#tekkisi bir daha", "visibility": "public"})
        t = {x["tag"]: (x["people"], x["posts"]) for x in a.get("/akis/etiketler")}
        self.assertEqual((t["istanbul"], t["tekkisi"]), ((2, 2), (1, 2)))
        self.assertEqual(list(t)[0], "istanbul")
        self.assertFalse({"gizlietiket", "2027", "parca"} & t.keys())
        self.assertEqual(len(self.ids(b, "tab=etiket&tag=%23ISTANBUL")), 2)
        db.insert("posts", id=core.new_id(), author_id=c.id, content="eskiden yazılmış #dizinsiz", visibility="public")
        akis._indexed = None
        self.assertEqual(len(self.ids(b, "tab=etiket&tag=dizinsiz")), 1)

    def test_poll(self):
        a, b = User(self), User(self)
        p = a.post("/posts", {"content": "Hangisi?", "visibility": "public", "poll": {"options": ["çay", "kahve"]}})
        seen = b.get(f"/posts/{p['id']}")["poll"]
        self.assertEqual(([o["votes"] for o in seen["options"]], seen["mine"]), ([None, None], None))
        self.assertEqual([o["votes"] for o in b.post(f"/posts/{p['id']}/vote", {"option": 1})["options"]], [0, 1])
        b.post(f"/posts/{p['id']}/vote", {"option": 0}, code=409)
        a.post(f"/posts/{p['id']}/vote", {"option": 2}, code=422)
        a.patch(f"/posts/{p['id']}", {"content": "Değişti"}, code=409)
        db.run("UPDATE post_extra SET ends_at=1 WHERE post_id=?", p["id"])
        a.post(f"/posts/{p['id']}/vote", {"option": 0}, code=409)
        a.post("/posts", {"content": "x", "poll": {"options": ["Çay", "çay "]}}, code=422)
        a.post("/posts", {"content": "x", "poll": {"options": ["tek"]}}, code=422)

    def test_threads(self):
        a, b, c = User(self), User(self), User(self)
        p, other = (a.post("/posts", {"content": "x", "visibility": "public"})["id"] for _ in range(2))
        one = b.post(f"/posts/{p}/comments", {"content": "ilk"})
        two = c.post(f"/posts/{p}/comments", {"content": "yanıt", "parent": one["id"]})
        self.assertEqual(two["parent_id"], one["id"])
        self.assertEqual(b.get("/notifications")["items"][0]["kind"], "post_reply")
        self.assertEqual(c.put(f"/comments/{one['id']}/like"), {"liked": True, "likes": 1})
        self.assertEqual([(x["likes"], x["liked"]) for x in c.get(f"/posts/{p}/comments")], [(1, True), (0, False)])
        c.post(f"/posts/{other}/comments", {"content": "x", "parent": one["id"]}, code=404)
        b.delete(f"/comments/{one['id']}")
        self.assertEqual(len(c.get(f"/posts/{p}/comments")), 1)  # yanıt silinen yorumla birlikte gitmez

    def test_mute_hide_report(self):
        a, b, boss = User(self), User(self), User(self)
        for w in ("maçı kim izliyor", "çamaşır günü"):
            b.post("/posts", {"content": w, "visibility": "public"})
        a.put("/akis/sessiz", {"kind": "kelime", "value": "#MAÇ"})
        self.assertEqual([p["content"] for p in a.get("/akis?tab=sana")["posts"] if p["author"]["id"] == b.id], ["çamaşır günü"])
        a.put("/akis/sessiz", {"kind": "kisi", "value": str(b.id)})
        self.assertFalse([p for p in a.get("/akis?tab=sana")["posts"] if p["author"]["id"] == b.id])
        self.assertEqual(len(a.get(f"/akis?tab=kisi&user={b.id}")["posts"]), 2)  # kişinin kendi sayfası açık kalır
        self.assertEqual(a.delete("/akis/sessiz", {"kind": "kisi", "value": str(b.id)}), {"words": ["maç"], "people": []})
        pid = b.post("/posts", {"content": "kötü", "visibility": "public"})["id"]
        b.post(f"/posts/{pid}/report", {"reason": "spam"}, code=422)
        import os
        os.environ["SCORD_ADMINS"] = boss.username
        self.addCleanup(os.environ.pop, "SCORD_ADMINS")
        a.post(f"/posts/{pid}/report", {"reason": "spam"})
        a.post(f"/posts/{pid}/report", {"reason": "spam"}, code=409)
        self.assertNotIn(pid, self.ids(a, "tab=sana"))
        self.assertEqual(boss.get("/notifications")["items"][0]["kind"], "post_report")
        a.get("/admin/post-reports", code=404)
        r = boss.get("/admin/post-reports")[0]
        a.post(f"/admin/post-reports/{r['id']}", {"remove": True}, code=404)
        boss.post(f"/admin/post-reports/{r['id']}", {"remove": True})
        b.get(f"/posts/{pid}", code=404)
        self.assertEqual(boss.get("/admin/post-reports"), [])

    def test_rank_and_paging(self):
        row = lambda i, who, likes=0, hours=1: {"id": core.id_at(core.now() - hours * HOUR) + i, "author_id": who, "likes": likes, "comments": 0}  # noqa: E731
        rows = [row(3, 1), row(2, 1), row(1, 1), row(0, 2)]
        self.assertEqual([next(r["author_id"] for r in rows if r["id"] == i) for i in akis.rank(rows, {}, core.now())][:2], [1, 2])  # aynı kişi üst üste gelmez
        near, far = row(1, 1, hours=3), row(2, 2, hours=2)
        self.assertEqual(akis.rank([far, near], {1: 1}, core.now())[0], near["id"])
        fresh, hit = row(1, 1), row(2, 2, likes=10_000, hours=72)
        self.assertEqual(akis.rank([hit, fresh], {}, core.now())[0], fresh["id"])  # ilgi, eskiyi yeninin önüne taşıyamaz
        a = User(self)
        ids = [core.new_id() for _ in range(25)]
        for i in ids:
            db.insert("posts", id=i, author_id=a.id, content="x")
        d = a.get("/akis?tab=sana")
        rest = a.get(f"/akis/gonderiler?ids={','.join(map(str, d['rest'][:20]))}")
        self.assertLessEqual(set(ids), {p["id"] for p in d["posts"] + rest})
        first = a.get(f"/akis?tab=kisi&user={a.id}")
        self.assertEqual([p["id"] for p in first["posts"]] + self.ids(a, f"tab=kisi&user={a.id}&before={first['next']}"), ids[::-1])
        a.get("/akis/gonderiler?ids=1;drop", code=422)

    def test_saved_people_edit_window(self):
        a, b = User(self), User(self)
        p = a.post("/posts", {"content": "sakla", "visibility": "public"})
        b.put(f"/posts/{p['id']}/save")
        b.put(f"/posts/{p['id']}/like")
        self.assertEqual(self.ids(b, "tab=kayitlar"), [p["id"]])
        self.assertEqual(self.ids(a, "tab=kayitlar"), [])
        self.assertEqual([(x["user"]["id"], x["following"]) for x in a.get(f"/posts/{p['id']}/people")], [(b.id, False)])
        old = self.old(p, 2)
        a.patch(f"/posts/{old}", {"content": "başka"}, code=403)
        a.patch(f"/posts/{old}", {"content": "sakla", "visibility": "friends"})
        b.get(f"/posts/{old}/people", code=404)
        self.assertEqual(self.ids(b, "tab=kayitlar"), [])

    # ── Dışarısı ──
    def outside(self, answers):
        self.addCleanup(setattr, gundem, "_get", gundem._get)
        for store in (gundem._cache, gundem._asked, gundem._known):
            store.clear()

        def get(url, most=0):
            self.calls.append(url)
            body = next((v for k, v in answers.items() if k in url), None)
            if body is None:
                raise OSError("kapalı")
            return body if isinstance(body, bytes) else json.dumps(body).encode()
        self.calls, gundem._get = [], get

    def test_gundem(self):
        rss = """<rss xmlns:dc="http://purl.org/dc/elements/1.1/"><channel>
          <item><title>Yeni &amp; hızlı işlemci</title><link>https://shiftdelete.net/a</link><dc:creator>Ada</dc:creator><category>Donanım</category><pubDate>Fri, 01 Jan 2027 14:01:31 +0300</pubDate></item>
          <item><title>Yeni oyun</title><link>https://shiftdelete.net/b</link><category>PlayStation</category><pubDate>Fri, 01 Jan 2027 13:01:31 +0300</pubDate></item>
          <item><title>Sahte</title><link>https://kotu.example/b</link><pubDate>Fri, 01 Jan 2027 13:01:31 +0300</pubDate></item></channel></rss>""".encode()
        self.outside({"bsky": {"feed": [bsky("günaydın güzel insanlar"), bsky("etiketlenmiş bir gönderi", labels=[{"val": "porn"}]), bsky("az beğenilmiş bir gönderi", likeCount=1), bsky("porno izlemek isteyen var mı"), bsky("@birine yazılmış uzun bir cümle"),
                                        bsky("oturumsuz gösterme", author=BSKY["author"] | {"labels": [{"val": "!no-unauthenticated"}]})]}, "shiftdelete": rss})
        a = User(self)
        d = a.get("/gundem")
        self.assertEqual([(i["title"], i["category"], i["author"]) for i in d["items"]],
                         [("Yeni & hızlı işlemci", "teknoloji", "Ada"), ("Yeni oyun", "oyun", "ShiftDelete.Net"), ("günaydın güzel insanlar", "sosyal", "Ada")])
        self.assertEqual({s["id"]: s["live"] for s in d["sources"]}, {"bluesky": True, "shiftdelete": True, "evrimagaci": False, "vikipedi": False})
        n = len(self.calls)
        a.get("/gundem")
        self.assertEqual(len(self.calls), n)  # düşen kaynak da 15 dakika yeniden sorulmaz
        item = d["items"][0]
        p = a.post("/posts", {"content": "ne dersiniz?", "visibility": "public", "link": item["id"]})
        self.assertEqual((p["link"]["url"], p["link"]["source_name"]), ("https://shiftdelete.net/a", "ShiftDelete.Net"))
        a.post("/posts", {"content": "x", "link": "https://kotu.example"}, code=404)
        gundem._cache["shiftdelete"] = (gundem._cache["shiftdelete"][0] - gundem.STALE - 1, gundem._cache["shiftdelete"][1])
        self.assertEqual({i["source"] for i in a.get("/gundem")["items"]}, {"bluesky"})

    def test_wikipedia(self):
        page = {"views": 6960, "normalizedtitle": "Ediz Gürel", "description": "satranç oyuncusu", "namespace": {"id": 0}, "content_urls": {"desktop": {"page": "https://tr.wikipedia.org/wiki/Ediz_G%C3%BCrel"}}}
        self.outside({"wikimedia": {"mostread": {"date": "2026-12-30Z", "articles": [page, page | {"namespace": {"id": 4}}]}}})
        self.assertEqual([(i["title"], i["views"], i["category"]) for i in gundem._load("vikipedi")], [("Ediz Gürel: satranç oyuncusu", 6960, "merak")])
        self.outside({"wikimedia": {}})
        self.assertEqual(gundem._load("vikipedi"), [])

    def test_hostile_xml(self):
        self.outside({"shiftdelete": b'<!DOCTYPE x [<!ENTITY a "aaaa">]><rss>&a;</rss>'})
        self.assertIsNone(gundem._load("shiftdelete"))

    def test_preview(self):
        self.assertEqual(gundem.read_head('<head><meta charset="utf-8"><title>Düz</title><meta property="og:title" content="A &amp; B"><meta name="description" content="öz"></head>'.encode(), "text/html"),
                         {"title": "A & B", "text": "öz", "site": ""})
        self.addCleanup(setattr, gundem.socket, "getaddrinfo", gundem.socket.getaddrinfo)
        for ip in ("127.0.0.1", "10.0.0.5", "169.254.169.254", "192.168.1.1", "100.64.0.1", "224.0.0.1"):
            gundem.socket.getaddrinfo = lambda *_, ip=ip: [(2, 1, 6, "", (ip, 443))]
            with self.assertRaises(OSError):
                gundem._preview("https://masum.example/")
        for url in ("http://a.example/", "https://a.example:8443/", "https://u:p@a.example/", "file:///etc/passwd"):
            self.assertIsNone(gundem._preview(url))
        a, b = User(self), User(self)
        self.addCleanup(setattr, gundem, "_preview", gundem._preview)
        gundem._preview = lambda url: {"title": url, "text": "", "site": "x"}
        p = a.post("/posts", {"content": "bak https://ornek.example/yazi."})
        self.assertEqual(a.get(f"/posts/{p['id']}/preview")["url"], "https://ornek.example/yazi")
        b.get(f"/posts/{p['id']}/preview", code=404)


if __name__ == "__main__":
    unittest.main()
