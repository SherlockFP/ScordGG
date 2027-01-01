"""Seriler ve rozetler: ikisi de gerçekleşmiş olaylardan türetilir, istemciden hiçbir şey alınmaz."""
from fastapi import APIRouter

from . import core, db, hub, messages, social
from .core import Me, now

api = APIRouter(prefix="/api")
HOUR, DAY = 3600_000, 86400_000
TURKEY = 3 * HOUR  # yaz saati uygulaması yok
MILESTONES = (7, 30, 100, 200, 365, 500, 1000)


def today() -> int:
    """İstanbul'a göre gün numarası (1970'ten beri)."""
    return (now() + TURKEY) // DAY


# ── Seri ── İki arkadaşın birbirine yazdığı ardışık günler. a_id < b_id; gün eksikse satır olduğu gibi kalır, bitip bitmediği okurken anlaşılır.
def _streak(r, uid: int) -> dict:
    mine, theirs = ("a", "b") if r["a_id"] == uid else ("b", "a")
    return {"user_id": r[f"{theirs}_id"], "count": r["count"], "best": r["best"], "day": r["day"], "my_day": r[f"{mine}_day"], "their_day": r[f"{theirs}_day"]}


def streaks(uid: int) -> list[dict]:
    """Yalnızca süren ya da bugün başlamış olanlar."""
    return [_streak(r, uid) for r in db.rows("""
        SELECT s.* FROM streaks s JOIN relations r ON r.user_id=?1 AND r.kind='friend' AND r.target_id=iif(s.a_id=?1, s.b_id, s.a_id)
        WHERE (s.a_id=?1 OR s.b_id=?1) AND max(s.a_day, s.b_day)>=?2""", uid, today() - 1)]


def touch(ch, author: int):
    """Birebir sohbete yazılan her mesajdan sonra; günün ilk mesajı dışında tek sorgudur."""
    peer = db.val("SELECT user_id FROM channel_members WHERE channel_id=? AND user_id<>?", ch["id"], author)
    if not peer:
        return
    (a, b), t = sorted((author, peer)), today()
    r = db.one("SELECT * FROM streaks WHERE a_id=? AND b_id=?", a, b)
    me, other = ("a", "b") if author == a else ("b", "a")
    if (r and r[f"{me}_day"] == t) or not db.one("SELECT 1 FROM relations WHERE user_id=? AND target_id=? AND kind='friend'", author, peer):
        return
    db.run(f"INSERT INTO streaks(a_id, b_id, {me}_day) VALUES(?1, ?2, ?3) ON CONFLICT DO UPDATE SET {me}_day=?3", a, b, t)
    done = r and r[f"{other}_day"] == t
    if done:
        count = r["count"] + 1 if r["day"] == t - 1 else 1
        db.run("UPDATE streaks SET day=?, count=?, best=max(best, ?) WHERE a_id=? AND b_id=?", t, count, count, a, b)
    r = db.one("SELECT * FROM streaks WHERE a_id=? AND b_id=?", a, b)
    for uid in (a, b):
        hub.push([uid], "streak", _streak(r, uid))
    if done and count in MILESTONES:
        messages.system_message(ch, f"{count} gündür her gün yazışıyorsunuz!", {"event": "streak", "count": count}, author)
        for uid in (a, b):
            check(uid, "seri7", "seri30", "seri100")


# ── Rozetler ── kimlik → (hedef, ilerlemeyi veren sorgu; ?1 kişi, ?2 hedef). Sayımlar hedefte durur, büyük geçmiş taranmaz.
_MINE = "FROM messages WHERE author_id=?1 AND kind<>'system'"
_BEST = "SELECT max(best) FROM streaks WHERE a_id=?1 OR b_id=?1"
BADGES = {
    "sunucu": (1, "SELECT count(*) FROM servers WHERE owner_id=?1"),
    "gonderi": (1, "SELECT count(*) FROM (SELECT 1 FROM posts WHERE author_id=?1 LIMIT ?2)"),
    "etkinlik": (1, "SELECT count(*) FROM (SELECT 1 FROM events WHERE creator_id=?1 LIMIT ?2)"),
    "galip": (1, "SELECT count(*) FROM (SELECT 1 FROM messages WHERE kind='game' AND json_extract(meta, '$.winner')=?1 AND json_extract(meta, '$.bot') IS NULL LIMIT ?2)"),
    "mesaj100": (100, f"SELECT count(*) FROM (SELECT 1 {_MINE} LIMIT ?2)"),
    "mesaj1000": (1000, f"SELECT count(*) FROM (SELECT 1 {_MINE} LIMIT ?2)"),
    "seri7": (7, _BEST), "seri30": (30, _BEST), "seri100": (100, _BEST),
    # 02.00–05.00 arasında yazılmış mesajlar; saat kimliğin içindeki zamandan bulunur
    "gece": (20, f"SELECT count(*) FROM (SELECT 1 {_MINE} AND ((id>>10)+{core.EPOCH + TURKEY})%{DAY} BETWEEN {2 * HOUR} AND {5 * HOUR - 1} LIMIT ?2)"),
    # Hesabından eski mesajı olan kişi onları eski SCORD'dan getirmiştir (mesajı olmayanlara legacy.claim verir)
    "eski": (1, f"SELECT count(*) FROM (SELECT 1 {_MINE} AND id<?1 LIMIT ?2)"),
}


def _progress(uid: int, badge: str) -> int:
    goal, sql = BADGES[badge]
    args = (uid, goal) if "?2" in sql else (uid,)
    return min(goal, db.val(sql, *args) or 0)


def award(uid: int, badge: str, tell=True):
    # Silinmiş hesap da bir oyunu kazanmış sayılabilir; yabancı anahtar hatası oyunu yarıda bırakmasın
    if db.run("INSERT OR IGNORE INTO badges(user_id, id, at) SELECT id, ?2, ?3 FROM users WHERE id=?1", uid, badge, now()).rowcount and tell:
        social.notify(uid, "badge", None, {"badge": badge})


def check(uid: int, *names, tell=True):
    """Hak edilmiş ama verilmemiş rozetleri verir. Botlar rozet kazanmaz."""
    if uid in hub.bots:
        return
    have = {r[0] for r in db.rows("SELECT id FROM badges WHERE user_id=?", uid)}
    for badge in names or BADGES:
        if badge not in have and _progress(uid, badge) >= BADGES[badge][0]:
            award(uid, badge, tell)


def on_message(ch, author: int):
    if ch["kind"] == "dm":
        touch(ch, author)
    night = 2 * HOUR <= (now() + TURKEY) % DAY < 5 * HOUR
    check(author, "mesaj100", "mesaj1000", *(["gece"] if night else []))


def badges(uid: int) -> list[dict]:
    """Profilde görünenler. Rozetler gelmeden önce hak edilenler burada sessizce tamamlanır."""
    check(uid, tell=False)
    return [dict(r) for r in db.rows("SELECT id, at FROM badges WHERE user_id=? ORDER BY at, id", uid)]


@api.get("/me/badges")
async def my_badges(me: Me):
    have = {b["id"]: b["at"] for b in badges(me["id"])}
    return [{"id": k, "at": have.get(k), "goal": goal, "progress": goal if k in have else _progress(me["id"], k)} for k, (goal, _) in BADGES.items()]
