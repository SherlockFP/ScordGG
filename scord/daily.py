"""Günün Kelimesi: herkese aynı beş harfli sözcük. Tahminleri sunucu denetler; oyun bitmeden sözcük istemciye gitmez."""
import json
import random
import re
from datetime import date, datetime, timedelta, timezone
from pathlib import Path

from fastapi import APIRouter
from pydantic import BaseModel, Field

from . import db, hub, views
from .core import Me, fail, limit, now

api = APIRouter(prefix="/api")

WORDS = Path(__file__).parent.joinpath("data", "kelime.txt").read_text("utf-8").split()
TRIES = 6
ISTANBUL = timezone(timedelta(hours=3))  # Türkiye 2016'dan beri hep UTC+3; Windows'ta saat dilimi verisi bulunmayabilir
FIRST = date(2026, 1, 1)  # 1 numaralı gün
LETTERS = re.compile("[abcçdefgğhıijklmnoöprsştuüvyz]{5}")


def today() -> date:
    return datetime.fromtimestamp(now() / 1000, ISTANBUL).date()


def word_of(day: date) -> str:
    """Günün sözcüğü ilk istekte seçilip saklanır: önceden hesaplanamaz, son günlerde çıkanlar yinelenmez."""
    if word := db.val("SELECT word FROM word_days WHERE day=?", day.isoformat()):
        return word
    used = {r[0] for r in db.rows("SELECT word FROM word_days ORDER BY day DESC LIMIT ?", len(WORDS) * 3 // 4)}
    word = random.SystemRandom().choice([w for w in WORDS if w not in used])
    db.insert("word_days", day=day.isoformat(), word=word)
    return word


def marks(guess: str, word: str) -> str:
    """Harf başına: 2 doğru yerde, 1 başka yerde, 0 yok. Yinelenen harf sözcükte kaç taneyse o kadar işaretlenir."""
    left = [w for g, w in zip(guess, word) if g != w]
    out = ""
    for g, w in zip(guess, word):
        if g == w:
            out += "2"
        elif g in left:
            left.remove(g)
            out += "1"
        else:
            out += "0"
    return out


def stats(uid: int, day: date) -> dict:
    rows = db.rows("SELECT day, guesses, state FROM word_plays WHERE user_id=? AND state<>'playing' ORDER BY day", uid)
    dist, run, best, before = [0] * TRIES, 0, 0, None
    for r in rows:
        d = date.fromisoformat(r["day"])
        run = 0 if r["state"] == "lost" else run + 1 if before == d - timedelta(1) else 1
        best, before = max(best, run), d
        if r["state"] == "won":
            dist[len(json.loads(r["guesses"])) - 1] += 1
    return {"played": len(rows), "won": sum(dist), "streak": run if before and before >= day - timedelta(1) else 0, "best": best, "dist": dist}


def friends(uid: int) -> list[int]:
    return [r[0] for r in db.rows("SELECT target_id FROM relations WHERE user_id=? AND kind='friend'", uid)]


def results(uid: int, day: date, word: str) -> list[dict]:
    """Bugün bitiren arkadaşlar, en az tahminle bilen önce. Harfler değil yalnızca renkler gider."""
    rows = db.rows("""SELECT p.* FROM word_plays p JOIN relations r ON r.target_id=p.user_id AND r.kind='friend'
                      WHERE r.user_id=? AND p.day=? AND p.state<>'playing'""", uid, day.isoformat())
    out = [{"user": views.user(r["user_id"]), "won": r["state"] == "won", "marks": [marks(g, word) for g in json.loads(r["guesses"])]} for r in rows]
    return sorted(out, key=lambda r: (not r["won"], len(r["marks"])))


def board(uid: int, day: date) -> dict:
    word, play = word_of(day), db.one("SELECT * FROM word_plays WHERE user_id=? AND day=?", uid, day.isoformat())
    guesses, state = (json.loads(play["guesses"]), play["state"]) if play else ([], "playing")
    over = state != "playing"
    midnight = datetime.combine(day + timedelta(1), datetime.min.time(), ISTANBUL)
    return {"day": day.isoformat(), "number": (day - FIRST).days + 1, "state": state, "tries": TRIES, "now": now(),
            "next_at": int(midnight.timestamp() * 1000), "guesses": [{"word": g, "marks": marks(g, word)} for g in guesses],
            "answer": word if over else None, "stats": stats(uid, day), "friends": results(uid, day, word) if over else None}


@api.get("/word")
async def get_word(me: Me):
    return board(me["id"], today())


class Guess(BaseModel):
    guess: str = Field(max_length=20)
    day: str = Field(max_length=10)


@api.post("/word")
async def guess_word(body: Guess, me: Me):
    uid, day = me["id"], today()
    if body.day != day.isoformat():
        fail(409, "Yeni günün kelimesi geldi. Sayfa yenileniyor.")
    limit(f"word:{uid}", 20, 30)
    guess = body.guess.replace("I", "ı").replace("İ", "i").lower()
    # shortcut: sözlük yok, beş Türkçe harfin her dizilişi geçerli; güvenilir bir sözcük listesi eklenirse burada denetlenir
    if not LETTERS.fullmatch(guess):
        fail(422, "Tahmin beş Türkçe harften oluşmalı.")
    play = db.one("SELECT * FROM word_plays WHERE user_id=? AND day=?", uid, day.isoformat())
    if play and play["state"] != "playing":
        fail(409, "Bugünün kelimesini tamamladın.")
    guesses = json.loads(play["guesses"]) if play else []
    if guess in guesses:
        fail(422, "Bu kelimeyi zaten denedin.")
    guesses.append(guess)
    state = "won" if guess == word_of(day) else "lost" if len(guesses) == TRIES else "playing"
    db.run("INSERT OR REPLACE INTO word_plays(user_id, day, guesses, state) VALUES(?,?,?,?)", uid, day.isoformat(), json.dumps(guesses, ensure_ascii=False), state)
    if state != "playing":
        hub.push(friends(uid), "word_friend", {"day": day.isoformat()})
    return board(uid, day)
