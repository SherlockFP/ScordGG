"""Günlük görevler: herkese günde üç küçük iş. İlerleme gerçekleşmiş olaylardan okunur, istemciden hiçbir şey alınmaz.

Kaçırılan günün bir bedeli yoktur, seri tutulmaz. "Şu kadar mesaj gönder" türünden görev eklemeyin: gürültüyü ödüllendirir.
"""
import asyncio
import logging
import random
import time
from typing import NamedTuple

from fastapi import APIRouter

from . import core, cosmetics, db, hub, music, progress, voice
from .core import Me, now

api = APIRouter(prefix="/api")
log = logging.getLogger("scord")
REWARD, PER_DAY, TICK = 10, 3, 30


class Quest(NamedTuple):
    group: str             # aynı gün her gruptan en çok bir görev çıkar
    text: str
    icon: str
    goal: int
    sql: str | None = None  # ilerlemeyi veren sorgu; yoksa day_counts'taki sayı okunur
    need: str | None = None  # bu kişi için yapılabilir mi?
    path: str | None = None  # istemcide nereye gidilir
    unit: int = 1           # day_counts birimi: dakikalık görevlerde 60 saniye


_TODAY = "FROM messages m WHERE m.author_id=:uid AND m.kind<>'system' AND m.id>=:since"
_FRIEND = "SELECT 1 FROM relations WHERE user_id=:uid AND kind='friend'"
_CHAT = "SELECT 1 FROM members WHERE user_id=:uid UNION ALL SELECT 1 FROM channel_members WHERE user_id=:uid"
_FRIENDS = "(SELECT target_id FROM relations WHERE user_id=:uid AND kind='friend')"
_SERVER = "SELECT 1 FROM members WHERE user_id=:uid"


def _game(games: str = "") -> str:
    """Bugün açılıp bitmiş, kişinin oynadığı oyun."""
    return f"""SELECT 1 FROM messages WHERE kind='game' AND id>=:since AND json_extract(meta, '$.state')='done' AND json_extract(meta, '$.bot') IS NULL {games}
               AND EXISTS(SELECT 1 FROM json_each(meta, '$.players') WHERE value=:uid)"""


def _count(sql: str) -> str:
    return f"SELECT count(*) FROM ({sql})"


def _named(*names) -> str:
    return f"AND json_extract(meta, '$.game') IN ({','.join(repr(n) for n in names)})"


QUESTS = {
    # Oyun
    "kelime": Quest("oyun", "Günün kelimesini bul", "spell-check", 1, _count("SELECT 1 FROM word_plays WHERE user_id=:uid AND day=:date AND state='won'"),
                    "SELECT 1 WHERE NOT EXISTS(SELECT 1 FROM word_plays WHERE user_id=:uid AND day=:date AND state<>'playing')", "kelime"),
    "oyun": Quest("oyun", "Herhangi bir oyunu sonuna kadar oyna", "gamepad-2", 1, _count(_game()), _CHAT),
    "xox": Quest("oyun", "Biriyle XOX oyna", "grid-3x3", 1, _count(_game(_named("xox"))), _CHAT),
    "dortle": Quest("oyun", "Biriyle Dörtle oyna", "circle-dot", 1, _count(_game(_named("connect4"))), _CHAT),
    "tkm": Quest("oyun", "Taş, kağıt, makas oyna", "hand-fist", 1, _count(_game(_named("rps"))), _CHAT),
    "ciz": Quest("oyun", "Çiz Bakalım'da bir oyun bitir", "brush", 1, _count(_game(_named("ciz"))), _SERVER),
    "bilgi": Quest("oyun", "Bir bilgi yarışmasını bitir", "brain", 1, _count(_game(_named("bilgi"))), _SERVER),
    "katil": Quest("oyun", "Başkasının açtığı bir oyuna katıl", "swords", 1, need=_CHAT),
    "rovans": Quest("oyun", "Bir oyunun rövanşını iste", "repeat", 1, need=_CHAT),
    # Arkadaşlar
    "bekleyen": Quest("arkadas", "Bekleyen bir mesajı yanıtla", "reply", 1, _count(f"""SELECT 1 {_TODAY} AND EXISTS(SELECT 1 FROM messages r
        WHERE r.id=m.reply_to AND r.author_id<>:uid AND r.kind<>'system' AND m.id-r.id>{10 * 60_000 << 10})"""), _CHAT, "bildirimler"),
    "eski": Quest("arkadas", "Bir haftadan eski bir mesaja yanıt ver", "history", 1, _count(f"""SELECT 1 {_TODAY} AND EXISTS(SELECT 1 FROM messages r
        WHERE r.id=m.reply_to AND r.author_id<>:uid AND r.kind<>'system' AND m.id-r.id>{7 * progress.DAY << 10})"""), _CHAT),
    "tepki": Quest("arkadas", "Üç farklı kişinin mesajına tepki ver", "smile-plus", 3, """SELECT count(DISTINCT m.author_id) FROM reactions r JOIN messages m ON m.id=r.message_id
        WHERE r.user_id=:uid AND r.at>=:ms AND m.author_id<>:uid""", _SERVER),
    "selam": Quest("arkadas", "Bir arkadaşına el salla", "hand", 1, need=_FRIEND, path="arkadaslar"),
    "karsilikli": Quest("arkadas", "Bir arkadaşınla bugün karşılıklı yazış", "flame", 1,
                        "SELECT count(*) FROM streaks WHERE day=:day AND (a_id=:uid OR b_id=:uid)", _FRIEND),
    "hasret": Quest("arkadas", "Uzun süredir yazmadığın bir arkadaşına merhaba de", "mail-open", 1, _count(f"""SELECT 1 FROM channel_members c JOIN channels k ON k.id=c.channel_id AND k.kind='dm'
        WHERE c.user_id=:uid AND k.last_message_id>=:since AND EXISTS(SELECT 1 {_TODAY} AND +m.channel_id=k.id)
          AND NOT EXISTS(SELECT 1 FROM messages o WHERE o.author_id=:uid AND o.kind<>'system' AND +o.channel_id=k.id AND o.id BETWEEN :since-{14 * progress.DAY << 10} AND :since)"""), _FRIEND, "arkadaslar"),
    "cikartma": Quest("arkadas", "Bir mesajı çıkartmayla yanıtla", "sticker", 1, _count(f"SELECT 1 {_TODAY} AND m.reply_to IS NOT NULL AND m.content GLOB '<sticker:*>'"), _CHAT),
    "konu": Quest("arkadas", "Başkasının açtığı bir konuya katıl", "messages-square", 1, _count(f"""SELECT 1 {_TODAY} AND m.thread_id IS NOT NULL
        AND EXISTS(SELECT 1 FROM messages t WHERE t.id=m.thread_id AND t.author_id<>:uid)"""), _SERVER),
    "begeni": Quest("arkadas", "Akışta bir gönderiyi beğen", "heart", 1, need=f"SELECT 1 FROM posts WHERE author_id<>:uid AND (visibility='public' OR author_id IN {_FRIENDS})", path="akis"),
    "yorum": Quest("arkadas", "Bir arkadaşının gönderisine yorum yaz", "message-circle", 1, _count("""SELECT 1 FROM post_comments c JOIN posts p ON p.id=c.post_id
        WHERE c.id>=:since AND c.author_id=:uid AND p.author_id<>:uid"""), f"SELECT 1 FROM posts WHERE author_id IN {_FRIENDS}", "akis"),
    "hikayetepki": Quest("arkadas", "Bugün paylaşılan bir hikâyeye tepki bırak", "sparkles", 1, _count("""SELECT 1 FROM stories s JOIN story_views v ON v.story_id=s.id
        WHERE s.id>=:since AND v.user_id=:uid AND v.reaction<>'' AND s.author_id<>:uid"""), f"SELECT 1 FROM stories WHERE id>=:since AND author_id IN {_FRIENDS}", "akis"),
    # Ses, paylaşım, keşif
    "ses": Quest("kesif", "Biriyle seste 10 dakika sohbet et", "headphones", 10, need=_CHAT, unit=60),
    "kalabalik": Quest("kesif", "En az üç kişilik bir ses odasında 5 dakika geçir", "users", 5, need=_SERVER, unit=60),
    "dinle": Quest("kesif", "Seste birlikte 10 dakika müzik dinle", "music", 10, need=_SERVER, unit=60),
    "yayin": Quest("kesif", "Bir arkadaşının yayınını 5 dakika izle", "monitor-up", 5, need=_SERVER, unit=60),
    "sarki": Quest("kesif", "Müzik botuna bir şarkı ekle", "disc-3", 1, need=_SERVER),
    "gonderi": Quest("kesif", "Akışta bir şey paylaş", "newspaper", 1, _count("SELECT 1 FROM posts WHERE author_id=:uid AND id>=:since"), path="akis"),
    "hikaye": Quest("kesif", "Bir hikâye paylaş", "camera", 1, _count("SELECT 1 FROM stories WHERE id>=:since AND author_id=:uid"), path="akis"),
    "foto": Quest("kesif", "Gününden bir fotoğraf gönder", "image", 1, _count(f"SELECT 1 {_TODAY} AND m.attachments LIKE '%\"image/%'"), _CHAT),
    "sesli": Quest("kesif", "Bir sesli mesaj bırak", "mic", 1, _count("SELECT 1 FROM messages WHERE author_id=:uid AND kind<>'system' AND kind='voice' AND id>=:since"), _CHAT),
    "anket": Quest("kesif", "Bir anket aç ya da ankette oy ver", "vote", 1, need=_CHAT),
    "etkinlik": Quest("kesif", "Yaklaşan bir etkinliğe katılacağını bildir", "calendar", 1,
                      need="SELECT 1 FROM events e JOIN members m ON m.server_id=e.server_id AND m.user_id=:uid WHERE e.starts_at>:now"),
    "kaydet": Quest("kesif", "Sonra bakmak için bir mesajı kaydet", "bookmark", 1, _count("SELECT 1 FROM saved WHERE user_id=:uid AND id>=:since"), _CHAT),
    "hatirlat": Quest("kesif", "Kendine bir hatırlatıcı kur", "alarm-clock", 1, path="kaydedilenler/hatirlaticilar"),
}
GROUPS = ("oyun", "arkadas", "kesif")
# Başarıyla biten istek → görev. Yalnızca zamanı başka yerde durmayan olaylar; ötekiler tablolardan okunur.
SIGNALS = {("scord.social", "wave"): "selam", ("scord.social", "like"): "begeni", ("scord.games", "join"): "katil", ("scord.party", "join"): "katil",
           ("scord.games", "rematch"): "rovans", ("scord.party", "again"): "rovans", ("scord.messages", "vote"): "anket", ("scord.messages", "poll"): "anket",
           ("scord.community", "go"): "etkinlik", ("scord.music", "add"): "sarki", ("scord.saved", "remind"): "hatirlat"}


def _args(uid: int) -> dict:
    day = progress.today()
    start = day * progress.DAY - progress.TURKEY
    return {"uid": uid, "day": day, "ms": start, "since": core.id_at(start), "now": now(), "date": time.strftime("%Y-%m-%d", time.gmtime(day * 86400))}


def _val(sql: str, args: dict):
    r = db.con.execute(sql, args).fetchone()
    return r[0] if r else None


def add(uid: int, key: str, n: int = 1):
    db.run("INSERT INTO day_counts(user_id, day, key, n) VALUES(?1,?2,?3,?4) ON CONFLICT DO UPDATE SET n=n+?4", uid, progress.today(), key, n)


def _amount(q: Quest, id_: str, args: dict) -> int:
    n = _val(q.sql, args) if q.sql else _val("SELECT n FROM day_counts WHERE user_id=:uid AND day=:day AND key=:key", args | {"key": id_})
    return min(q.goal, (n or 0) // q.unit)


def _today(args: dict) -> list:
    """Günün üç görevi; ilk bakışta seçilir ve gün boyu değişmez. Dünküler ve bugün zaten yapılmış olanlar çıkmaz."""
    find = lambda: db.rows("SELECT * FROM quests WHERE user_id=? AND day=? ORDER BY slot", args["uid"], args["day"])  # noqa: E731
    if rows := find():
        return rows
    if not db.one("SELECT 1 FROM users WHERE id=?", args["uid"]):  # hesabını az önce sildi
        return []
    before = {r[0] for r in db.rows("SELECT id FROM quests WHERE user_id=? AND day=?", args["uid"], args["day"] - 1)}
    pool, picked = list(QUESTS), []
    random.shuffle(pool)
    fit = lambda id_: (not QUESTS[id_].need or _val(QUESTS[id_].need, args)) and _amount(QUESTS[id_], id_, args) < QUESTS[id_].goal  # noqa: E731
    for group in GROUPS:
        if id_ := next((i for i in pool if QUESTS[i].group == group and i not in before and fit(i)), None):
            picked.append(id_)
    picked += [i for i in pool if i not in picked and i not in before and len(picked) < PER_DAY and fit(i)][:PER_DAY - len(picked)]
    with db.tx():
        for slot, id_ in enumerate(picked):
            db.run("INSERT OR IGNORE INTO quests(user_id, day, id, slot) VALUES(?,?,?,?)", args["uid"], args["day"], id_, slot)
    return find()


_sent: dict[int, tuple] = {}  # kişi → son gönderilen durum: değişmeyen ilerleme yeniden yayınlanmaz


def check(uid: int, tell=True) -> dict:
    """İlerlemeyi yeniden hesaplar, bitenin yıldızını bir kez verir."""
    args, items, fresh = _args(uid), [], []
    for r in _today(args):
        q = QUESTS.get(r["id"])
        if not q:
            continue
        done = bool(r["done_at"])
        n = q.goal if done else _amount(q, r["id"], args)
        if not done and n >= q.goal:
            with db.tx():
                done = True
                if db.run("UPDATE quests SET done_at=? WHERE user_id=? AND day=? AND id=? AND done_at IS NULL", now(), uid, args["day"], r["id"]).rowcount:
                    db.run("INSERT INTO stars(user_id, earned) VALUES(?1,?2) ON CONFLICT DO UPDATE SET earned=earned+?2", uid, REWARD)
                    fresh.append(r["id"])
        items.append({"id": r["id"], "text": q.text, "icon": q.icon, "path": q.path, "goal": q.goal, "progress": n, "done": done,
                      "minutes": q.unit == 60, "reward": REWARD})
    d = {"day": args["day"], "next_at": args["ms"] + progress.DAY, "now": args["now"], "stars": cosmetics.stars(uid), "items": items, "fresh": fresh}
    state = (args["day"], *(i["progress"] for i in items))
    if _sent.get(uid) != state:
        if tell and uid in hub.conns:
            hub.push([uid], "quests", d)
        _sent[uid] = state
        if len(_sent) > 10_000:
            del _sent[next(iter(_sent))]
    return d


@api.get("/me/quests")
async def quests(me: Me):
    return check(me["id"])


def after(request):
    """app.guard her başarılı değişiklikten sonra çağırır; görev yüzünden asıl istek düşmez."""
    uid, end = getattr(request.state, "uid", None), request.scope.get("endpoint")
    if not uid or not end or getattr(request.state, "bot_game", False):  # botla rövanş görev saymaz
        return
    try:
        if key := SIGNALS.get((end.__module__, end.__name__)):
            _today(_args(uid))  # görevler, onları bitirecek ilk olaydan önce seçilmiş olsun
            add(uid, key)
        if uid in hub.conns or key:
            check(uid)
    except Exception:
        log.exception("Görevler güncellenemedi")


_last = 0.0


def tick():
    """Sesteki süreleri yazar; oyunun karşı tarafça bitmesi gibi başkasının yaptığı olaylar da burada yakalanır."""
    global _last
    t = time.monotonic()
    span, _last = min(TICK * 2, round(t - _last)) if _last else 0, t
    for cid, room in list(voice.rooms.items()) if span else ():
        people = {u for u, s in room.items() if not s["deaf"]}
        if len(people) < 2:
            continue
        playing = (music.sessions.get(cid) or {}).get("playing")
        for uid in people:
            add(uid, "ses", span)
            if len(people) > 2:
                add(uid, "kalabalik", span)
            if playing:
                add(uid, "dinle", span)
            if any(s["screen"] for u, s in room.items() if u != uid):
                add(uid, "yayin", span)
    for uid in list(hub.conns):
        check(uid)


async def ticker():
    while True:
        try:
            tick()
        except Exception:
            log.exception("Görev sayacı çalışmadı")
        await asyncio.sleep(TICK)
