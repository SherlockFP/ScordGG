"""SCORD yılın: kişinin yalnızca kendi verisinden çıkan aylık ve yıllık özet. Kimseye gönderilmez, kaydedilmez; her istekte yeniden hesaplanır."""
import json
import re
from datetime import date, datetime, timedelta, timezone

from fastapi import APIRouter, Query

from . import core, db, progress, views
from .core import Me, fail, limit, now

api = APIRouter(prefix="/api")
ISTANBUL = timezone(timedelta(hours=3))
_MINE = "FROM messages m WHERE m.author_id=:uid AND m.kind<>'system' AND m.id>=:a AND m.id<:b"
_LOCAL = f"((m.id>>10)+{core.EPOCH + progress.TURKEY})"  # mesajın Türkiye saatiyle ms'i


def _span(period: str) -> tuple[date, date]:
    if not re.fullmatch(r"20\d\d(-(0[1-9]|1[0-2]))?", period):
        fail(422, "Geçersiz dönem.")
    year, _, month = period.partition("-")
    first = date(int(year), int(month or 1), 1)
    return first, date(first.year + 1, 1, 1) if not month or first.month == 12 else date(first.year, first.month + 1, 1)


def _periods(uid: int) -> list[str]:
    """Verisi olabilecek dönemler, yeniden eskiye: yıllar, ardından son 12 ay."""
    first = db.val("SELECT min(id) FROM messages WHERE author_id=? AND kind<>'system'", uid)
    start = datetime.fromtimestamp(min(core.id_time(first) if first else now(), core.id_time(uid)) / 1000, ISTANBUL)
    today = datetime.fromtimestamp(now() / 1000, ISTANBUL)
    months = [(y, m) for y in range(start.year, today.year + 1) for m in range(1, 13) if (start.year, start.month) <= (y, m) <= (today.year, today.month)]
    return [str(y) for y in range(today.year, start.year - 1, -1)] + [f"{y}-{m:02}" for y, m in months[::-1][:12]]


@api.get("/me/recap")
async def recap(me: Me, period: str = Query("", max_length=7)):
    uid = me["id"]
    limit(f"recap:{uid}", 20, 60)
    periods = _periods(uid)
    if not period:  # ocakta yeni yıl henüz boştur, biten yıl gösterilir
        period = periods[int(periods[1].isdigit() and datetime.now(ISTANBUL).month == 1)]
    first, end = _span(period)
    ms = lambda d: int(datetime(d.year, d.month, d.day, tzinfo=ISTANBUL).timestamp() * 1000)  # noqa: E731
    args = {"uid": uid, "a": core.id_at(ms(first)), "b": core.id_at(ms(end)), "ams": ms(first), "bms": ms(end),
            "ad": (first - date(1970, 1, 1)).days, "bd": (end - date(1970, 1, 1)).days, "af": first.isoformat(), "bf": end.isoformat()}
    rows = lambda sql: db.con.execute(sql, args).fetchall()  # noqa: E731
    days = rows(f"SELECT {_LOCAL}/{progress.DAY} day, count(*) n {_MINE} GROUP BY 1 ORDER BY n DESC, 1")
    hours = [0] * 24
    for r in rows(f"SELECT {_LOCAL}/{progress.HOUR}%24 h, count(*) n {_MINE} GROUP BY 1"):
        hours[r["h"]] = r["n"]

    places, people = [], []
    for r in rows(f"SELECT m.channel_id, count(*) n {_MINE} GROUP BY 1 ORDER BY n DESC LIMIT 60"):
        ch = db.one("SELECT * FROM channels WHERE id=?", r["channel_id"])
        if not core.can_view(ch, uid):  # ayrıldığı yerin adı sızmasın
            continue
        if ch["server_id"] and len(places) < 3:
            places.append({"name": ch["name"], "server": db.val("SELECT name FROM servers WHERE id=?", ch["server_id"]), "count": r["n"]})
        elif ch["kind"] == "dm" and len(people) < 3:
            peer = db.val("SELECT user_id FROM channel_members WHERE channel_id=? AND user_id<>?", ch["id"], uid)
            if peer and not core.blocked_between(uid, peer):
                people.append({"user": views.user(peer), "count": r["n"]})

    got = "FROM reactions r JOIN messages m ON m.id=r.message_id WHERE m.author_id=:uid AND m.kind<>'system' AND m.id>=:a AND m.id<:b AND r.user_id<>:uid"
    loved = None
    for r in rows(f"SELECT m.id, m.channel_id, count(DISTINCT r.user_id) n {got} GROUP BY m.id ORDER BY n DESC, m.id DESC LIMIT 5"):
        m = db.one("SELECT * FROM messages WHERE id=?", r["id"])
        if m["content"] and core.can_view(db.one("SELECT * FROM channels WHERE id=?", r["channel_id"]), uid):
            loved = {"id": m["id"], "channel_id": m["channel_id"], "text": m["content"][:140], "count": r["n"]}
            break
    games = rows("""SELECT json_extract(meta, '$.winner') winner, json_extract(meta, '$.results') results FROM messages WHERE kind='game' AND id>=:a AND id<:b
                    AND json_extract(meta, '$.state')='done' AND json_extract(meta, '$.bot') IS NULL AND EXISTS(SELECT 1 FROM json_each(meta, '$.players') WHERE value=:uid)""")
    first_place = lambda g: g["winner"] == uid or any(p["id"] == uid and p["rank"] == 1 for p in json.loads(g["results"] or "[]")) and len(json.loads(g["results"])) > 1  # noqa: E731
    words = rows("SELECT state FROM word_plays WHERE user_id=:uid AND day>=:af AND day<:bf AND state<>'playing'")
    return {
        "period": period, "periods": periods, "until": min(now(), args["bms"]), "messages": sum(hours), "active_days": len(days),
        "top_day": {"at": days[0]["day"] * progress.DAY - progress.TURKEY, "count": days[0]["n"]} if days else None, "hours": hours,
        "people": people, "places": places, "loved": loved, "reactions_got": rows(f"SELECT count(*) {got}")[0][0],
        "emojis": [{"emoji": r["emoji"], "count": r["n"]} for r in rows("SELECT emoji, count(*) n FROM reactions WHERE user_id=:uid AND at>=:ams AND at<:bms GROUP BY 1 ORDER BY n DESC, max(at) DESC LIMIT 5")],
        "games": {"played": len(games), "won": sum(map(first_place, games))}, "words": {"played": len(words), "won": sum(w["state"] == "won" for w in words)},
        "voice_minutes": (rows("SELECT sum(n) FROM day_counts WHERE user_id=:uid AND key='ses' AND day>=:ad AND day<:bd")[0][0] or 0) // 60,
        "badges": [r["id"] for r in rows("SELECT id FROM badges WHERE user_id=:uid AND at>=:ams AND at<:bms ORDER BY at, id")],
        "quests": rows("SELECT count(*) FROM quests WHERE user_id=:uid AND day>=:ad AND day<:bd AND done_at IS NOT NULL")[0][0],
        "friends": rows("SELECT count(*) FROM relations WHERE user_id=:uid AND kind='friend' AND created_at>=:ams AND created_at<:bms")[0][0]}
