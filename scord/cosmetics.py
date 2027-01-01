"""Koleksiyon: avatar çerçevesi, ad efekti, profil kartı efekti, sese giriş ve baloncuk. Hepsi ücretsizdir; yıldız yalnızca görevlerden gelir.

Burada yalnızca kim neyi takabilir kararı vardır, çizimler static/css/cosmetics.css içindedir.
"""
import json
from typing import NamedTuple

from fastapi import APIRouter
from pydantic import BaseModel

from . import db
from .core import Me, fail, limit, now

api = APIRouter(prefix="/api")

KINDS = ("frame", "name", "card", "enter", "bubble")


class Item(NamedTuple):
    kind: str
    name: str
    price: int = 0        # yıldız; 0 ve rozetsiz = baştan açık
    badge: str | None = None


# Kimlik kalıcıdır: veritabanında ve css'te geçer, silinen kimlik takandan sessizce düşer.
ITEMS = {
    # Avatar çerçeveleri
    "halka": Item("frame", "Halka"), "noktali": Item("frame", "Noktalı"), "yaprak": Item("frame", "Yaprak dalı"), "dalga": Item("frame", "Dalga"),
    "simit": Item("frame", "Simit", 30), "papatya": Item("frame", "Papatya", 40), "kar": Item("frame", "Kar tanesi", 40), "kalpler": Item("frame", "Kalpler", 40),
    "gunes": Item("frame", "Güneş", 50), "nazar": Item("frame", "Nazar", 50), "pikselli": Item("frame", "Piksel", 60), "kedi": Item("frame", "Kedi kulakları", 60),
    "neonlu": Item("frame", "Neon", 70), "kulaklik": Item("frame", "Kulaklık", 80), "lale": Item("frame", "Lale", 90), "yorunge": Item("frame", "Yörünge", 120),
    "tac": Item("frame", "Taç", badge="sunucu"), "defne": Item("frame", "Defne", badge="galip"), "hilal": Item("frame", "Hilal", badge="gece"),
    "kivilcim": Item("frame", "Kıvılcım", badge="seri7"), "alev": Item("frame", "Alev", badge="seri30"), "mavialev": Item("frame", "Mavi alev", badge="seri100"),
    "sohbet": Item("frame", "Sohbet kuşu", badge="mesaj100"), "maske": Item("frame", "Eski toprak", badge="eski"),
    # Ad efektleri
    "gunbatimi": Item("name", "Gün batımı"), "deniz": Item("name", "Deniz"), "seker": Item("name", "Şeker", 30), "orman": Item("name", "Orman", 30),
    "buz": Item("name", "Buz", 40), "kor": Item("name", "Kor", 50), "altin": Item("name", "Altın parıltı", 80), "neon": Item("name", "Neon", 80),
    "gokkusagi": Item("name", "Gökkuşağı", 120), "galaksi": Item("name", "Galaksi", badge="mesaj1000"),
    # Profil kartı efektleri
    "k-yildiz": Item("card", "Yıldızlı gece"), "k-balon": Item("card", "Köpükler"), "k-kar": Item("card", "Kar yağışı", 40), "k-yaprak": Item("card", "Güz yaprakları", 40),
    "k-kalp": Item("card", "Yükselen kalpler", 40), "k-bocek": Item("card", "Ateş böcekleri", 60), "k-isik": Item("card", "Işık huzmeleri", 60), "k-piksel": Item("card", "Piksel yağmuru", 60),
    "k-kayan": Item("card", "Kayan yıldızlar", 80), "k-kuzey": Item("card", "Kuzey ışıkları", 100), "k-konfeti": Item("card", "Konfeti", badge="etkinlik"), "k-kivilcim": Item("card", "Kıvılcımlar", badge="seri7"),
    # Sese giriş efektleri
    "g-isik": Item("enter", "Işık halkası"), "g-balon": Item("enter", "Baloncuklar"), "g-kalp": Item("enter", "Kalpler", 40), "g-duman": Item("enter", "Duman", 40),
    "g-yildiz": Item("enter", "Yıldız patlaması", 60), "g-simsek": Item("enter", "Şimşek", 80), "g-roket": Item("enter", "Roket", 100), "g-konfeti": Item("enter", "Konfeti", badge="galip"),
    # Sohbet baloncukları (balonlu görünümde)
    "b-nane": Item("bubble", "Nane"), "b-seftali": Item("bubble", "Şeftali"), "b-gece": Item("bubble", "Gece mavisi", 30), "b-lavanta": Item("bubble", "Lavanta", 30),
    "b-bulut": Item("bubble", "Bulut", 50), "b-kagit": Item("bubble", "Defter", 50), "b-cizgi": Item("bubble", "Çizgi roman", 60), "b-gunes": Item("bubble", "Gün doğumu", 80),
}

_worn: dict[int, dict] = {}
_con = None


def of(uid: int) -> dict | None:
    """Kişinin taktıkları {tür: kimlik} ya da null. Bütün kartlarda geçer, bu yüzden veritabanına değil belleğe bakar.
    shortcut: takan herkes bellekte durur (kişi başı ~200 bayt), yüz binlerce kullanıcıda sınırlı önbellek gerekir."""
    global _worn, _con
    if _con is not db.con:
        _con, _worn = db.con, {r["user_id"]: look for r in db.rows("SELECT user_id, look FROM cosmetics_worn") if (look := _clean(json.loads(r["look"])))}
    return _worn.get(uid)


def _clean(look: dict) -> dict:
    return {k: v for k, v in look.items() if v in ITEMS and ITEMS[v].kind == k}


def stars(uid: int) -> int:
    return db.val("SELECT earned-spent FROM stars WHERE user_id=?", uid) or 0


def owned(uid: int) -> set[str]:
    bought = {r[0] for r in db.rows("SELECT id FROM cosmetics WHERE user_id=?", uid)}
    badges = {r[0] for r in db.rows("SELECT id FROM badges WHERE user_id=?", uid)}
    return {k for k, i in ITEMS.items() if (i.badge in badges if i.badge else not i.price or k in bought)}


def _view(uid: int) -> dict:
    from . import progress  # progress → messages → views → cosmetics döngüsü
    progress.check(uid, tell=False)  # rozetler gelmeden önce hak edilenler burada da tamamlanır
    have = owned(uid)
    return {"stars": stars(uid), "worn": of(uid) or {},
            "items": [{"id": k, "kind": i.kind, "name": i.name, "price": i.price, "badge": i.badge, "owned": k in have} for k, i in ITEMS.items()]}


@api.get("/cosmetics")
async def collection(me: Me):
    return _view(me["id"])


@api.post("/cosmetics/{item_id}")
async def unlock(item_id: str, me: Me):
    uid, item = me["id"], ITEMS.get(item_id)
    limit(f"cosmetic:{uid}", 30, 60)
    if not item:
        fail(404, "Böyle bir parça yok.")
    if item.badge:
        fail(422, "Bu parça bir rozetle açılır.")
    if item_id in owned(uid):
        fail(409, "Bu parça zaten açık.")
    with db.tx():
        if not db.run("UPDATE stars SET spent=spent+?1 WHERE user_id=?2 AND earned-spent>=?1", item.price, uid).rowcount:
            fail(422, f"Bunun için {item.price - stars(uid)} yıldız daha gerekiyor.")
        db.insert("cosmetics", user_id=uid, id=item_id, at=now())
    return _view(uid)


class Look(BaseModel):
    frame: str | None = None
    name: str | None = None
    card: str | None = None
    enter: str | None = None
    bubble: str | None = None


@api.put("/me/look")
async def wear(body: Look, me: Me):
    """Yalnızca gönderilen türler değişir; null çıkarır."""
    from . import ws  # ws → views → cosmetics döngüsü
    uid, sent = me["id"], body.model_dump(exclude_unset=True)
    limit(f"look:{uid}", 40, 60)
    have = owned(uid)
    for kind, item_id in sent.items():
        if item_id is not None and (item_id not in ITEMS or ITEMS[item_id].kind != kind):
            fail(422, "Böyle bir parça yok.")
        if item_id is not None and item_id not in have:
            fail(403, "Bu parça sende henüz açık değil.")
    look = {k: v for k, v in ((of(uid) or {}) | sent).items() if v}
    if look:
        db.run("INSERT OR REPLACE INTO cosmetics_worn(user_id, look) VALUES(?,?)", uid, json.dumps(look))
        _worn[uid] = look
    else:
        db.run("DELETE FROM cosmetics_worn WHERE user_id=?", uid)
        _worn.pop(uid, None)
    ws.announce(uid)
    return look
