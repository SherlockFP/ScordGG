"""tests/perf.cjs için ağır örnek veri: 50 sunucu, 200 özel sohbet, 2000 üyeli sunucu, 1000 mesajlık kanal. Oturum anahtarını yazdırır."""
import json
import random
import struct
import zlib

from scord import db
from scord.core import id_at, now, open_session

random.seed(7)
WORDS = "bugün akşam oyun yayın kanal müzik film hafta sonu buluşma kahve ders proje tamam olur bence harika şarkı kulaklık yağmur otobüs maç gol tarif çorba deniz".split()


def picture(name, w, h, seed):
    """Bağımlılıksız PNG: yumuşak renk geçişi."""
    rows = b"".join(b"\0" + bytes(c for x in range(w) for c in ((x * 255 // w + seed * 40) % 256, y * 255 // h, (seed * 70 + (x ^ y)) % 256)) for y in range(0, h, 8) for _ in range(8))
    part = lambda kind, data: struct.pack(">I", len(data)) + kind + data + struct.pack(">I", zlib.crc32(kind + data))
    raw = b"\x89PNG\r\n\x1a\n" + part(b"IHDR", struct.pack(">IIBBBBB", w, h, 8, 2, 0, 0, 0)) + part(b"IDAT", zlib.compress(rows, 1)) + part(b"IEND", b"")
    (db.UPLOAD_DIR / name).write_bytes(raw)
    db.insert("uploads", id=name, user_id=1000, name=f"foto-{seed}.png", size=len(raw), type="image/png", created_at=now())
    return {"url": f"/uploads/{name}", "name": f"foto-{seed}.png", "size": len(raw), "type": "image/png", "w": w, "h": h}


db.UPLOAD_DIR.mkdir(parents=True, exist_ok=True)
db.connect()
t0 = now()
photos = [picture(f"perf{i:022d}.png", 1200, 800 if i % 2 else 1600, i) for i in range(6)]
faces = [picture(f"face{i:022d}.png", 128, 128, i)["url"] for i in range(8)]
wav = b"\0\0" * 8000 * 20
(db.UPLOAD_DIR / "perf-sarki.wav").write_bytes(b"RIFF" + struct.pack("<I", 36 + len(wav)) + b"WAVEfmt " + struct.pack("<IHHIIHH", 16, 1, 1, 8000, 16000, 2, 16) + b"data" + struct.pack("<I", len(wav)) + wav)
db.insert("uploads", id="perf-sarki.wav", user_id=1000, name="sarki.wav", size=len(wav) + 44, type="audio/wav", created_at=now())
people = range(1000, 3000)
with db.tx():
    for u in people:
        db.insert("users", id=u, username=f"kisi{u}", name=f"{random.choice(WORDS).title()} {u}", **{"pass": "x"}, avatar=faces[u % 8] if u % 3 else None,
                  accent=f"#{random.randrange(0x404040, 0xffffff):06x}", custom_text=random.choice(WORDS) if u % 4 == 0 else "", settings=json.dumps({"background": "aurora", "perfMode": "kapali", "micChecked": True} if u == 1000 else {"micChecked": True}))
    for s in range(50):
        sid = id_at(t0) + 10_000 * (s + 1)
        db.insert("servers", id=sid, name=f"Sunucu {s}", owner_id=1000, invite=f"perf{s}", icon=faces[s % 8] if s % 2 else None)
        roles = [sid + 1 + r for r in range(5)]
        for r, rid in enumerate(roles):
            db.insert("roles", id=rid, server_id=sid, name="herkes" if not r else f"Rol {r}", color="" if not r else f"#{random.randrange(0x606060, 0xffffff):06x}", position=r, perms=0x3FFFF if r == 4 else 0xE300 | 0x700, hoist=int(r > 1), is_default=int(not r))
        for u in people if not s else range(1000, 1012):
            db.insert("members", server_id=sid, user_id=u, joined_at=t0 + s, position=s)
            if u % 10 < 5 and u % 10:
                db.insert("member_roles", server_id=sid, user_id=u, role_id=roles[u % 10])
        for c in range(24 if not s else 8):
            db.insert("channels", id=sid + 100 + c, server_id=sid, kind="voice" if c % 8 == 7 else "text", name=f"{WORDS[c % len(WORDS)]}-{c}", category=f"Bölüm {c // 6}", position=c)
    for i in range(200):
        cid = id_at(t0) + 1_000_000 + i
        db.insert("channels", id=cid, kind="dm", dm_key=f"1000:{1001 + i}")
        for u in (1000, 1001 + i):
            db.insert("channel_members", channel_id=cid, user_id=u)
        if i < 40:
            db.insert("messages", id=id_at(t0 - 10_000_000 + i), channel_id=cid, author_id=1001 + i, content=f"Selam, {random.choice(WORDS)}?")
            db.run("UPDATE channels SET last_message_id=? WHERE id=?", id_at(t0 - 10_000_000 + i), cid)
    big = id_at(t0) + 10_000
    for ch, count in [(big + 100, 1000)] + [(big + 101 + k, 120) for k in range(6)]:
        for i in range(count):
            mid = id_at(t0 - (count - i) * 97_000) + ch % 1000
            text, files, meta = " ".join(random.choices(WORDS, k=random.randrange(3, 28))), [], {}
            if i % 9 == 4:
                files = random.sample(photos, 1 + i % 4)
            if i % 13 == 5:
                text += " https://www.youtube.com/watch?v=dQw4w9WgXcQ"
            if i % 7 == 3:
                text += " **kalın** `kod` <@1000> :) 🎉"
            db.insert("messages", id=mid, channel_id=ch, author_id=1000 + (i // 3) % 17, content=text, attachments=json.dumps(files), meta=json.dumps(meta))
            for e in random.sample("👍❤😂🎉🔥", i % 4 if i % 3 == 0 else 0):
                for u in range(1001, 1001 + random.randrange(1, 6)):
                    db.insert("reactions", message_id=mid, emoji=e, user_id=u, at=t0)
        db.run("UPDATE channels SET last_message_id=? WHERE id=?", mid, ch)
        db.insert("reads", user_id=1000, channel_id=ch, last_id=mid)
print(json.dumps({"token": open_session(1000, "perf"), "big": big + 100, "other": big + 101, "voice": big + 107, "server": big}))
