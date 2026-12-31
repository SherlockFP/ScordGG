from tests.helpers import ApiTest, User

from scord import p2p

SID = "abcdef0123"


class P2PTest(ApiTest):
    def say(self, w, cid, data, sid=SID):
        w.send("dm_rtc", {"channel_id": cid, "sid": sid, "data": data})

    def error(self, w, cid, data, sid=SID):
        self.say(w, cid, data, sid)
        return w.wait("error")

    def test_offer_accept_and_disconnect(self):
        a, b, c = User(self), User(self), User(self)
        cid = a.post("/dms", {"user_ids": [b.id]})["id"]
        with a.ws() as wa, b.ws() as b2, c.ws() as wc:
            with b.ws() as b1:
                self.say(wa, cid, {"offer": 1})
                self.assertEqual(b1.wait("channel_create")["id"], cid)  # ilk mesajdan önce de sohbet görünür
                for w in (b1, b2):
                    self.assertEqual(w.wait("dm_rtc"), {"from": a.id, "channel_id": cid, "sid": SID, "data": {"offer": 1}})
                self.say(b1, cid, {"accept": 1})
                self.assertEqual(wa.wait("dm_rtc")["data"], {"accept": 1})
                self.assertEqual(b2.wait("dm_rtc")["data"], {"taken": True})
                self.say(b2, cid, {"accept": 1})  # geç kalan sekme
                self.assertEqual(b2.wait("dm_rtc")["data"], {"taken": True})
                self.say(wa, cid, {"desc": "x" * 5000})  # genel 4096 sınırına takılmaz
                self.assertEqual(len(b1.wait("dm_rtc")["data"]["desc"]), 5000)
                b2.drain()
                self.assertNotIn("dm_rtc", [t for t, _ in b2.drain() + wc.drain() + wa.drain()])
            self.assertEqual(wa.wait("dm_rtc")["data"], {"gone": True})
            self.say(b2, cid, {"accept": 2})  # yeniden bağlanan alıcı kaldığı yerden sürdürür
            self.assertEqual(wa.wait("dm_rtc")["data"], {"accept": 2})
            self.say(wa, cid, {"end": "cancel"})
            self.assertEqual(b2.wait("dm_rtc")["data"], {"end": "cancel"})
            self.assertEqual(p2p.links, {})
            self.say(wa, cid, {"offer": 1})
        self.assertEqual(p2p.links, {})

    def test_access(self):
        a, b, c = User(self), User(self), User(self)
        for x in (b, c):
            x.post("/friends", {"user_id": a.id})
            a.put(f"/friends/{x.id}")
        cid = a.post("/dms", {"user_ids": [b.id]})["id"]
        group = a.post("/dms", {"user_ids": [b.id, c.id]})["id"]
        with a.ws() as wa, b.ws() as wb, c.ws() as wc:
            wb.drain()
            self.assertEqual(self.error(wc, cid, {})["message"], "Kanal bulunamadı.")
            for args in ((group, {}), (cid, "x"), (cid, {}, "KISA"), ("1", {}), (cid, {"x": "y" * p2p.DATA_MAX})):
                self.assertEqual(self.error(wa, *args)["for"], "dm_rtc")
            b.put(f"/blocks/{a.id}")
            self.assertEqual(self.error(wa, cid, {"offer": 1})["message"], "Bu kişiyle mesajlaşamazsın.")
            self.assertNotIn("dm_rtc", [t for t, _ in wb.drain()])
        self.assertEqual(p2p.links, {})
