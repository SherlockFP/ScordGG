"""Satırları istemciye giden JSON'a çevirir. Biçimlerin tamamı docs/API.md içinde."""
import json

from . import cosmetics, db, eklentiler, focus, hub, progress, voice
from .core import INVITE, MANAGE_MESSAGES, can_view, id_at, id_time, now, perms, is_site_admin


def user(uid_or_row) -> dict:
    """Her yerde kullanılan kısa kullanıcı kartı."""
    u = uid_or_row if hasattr(uid_or_row, "keys") else db.one("SELECT * FROM users WHERE id=?", uid_or_row)
    if not u:
        return {"id": 0, "username": "silinmis", "name": "Silinmiş hesap", "avatar": None, "accent": "#8a8f98",
                "status": "offline", "custom": {"emoji": "", "text": ""}, "activity": None, "look": None}
    status = hub.presence(u["id"], u["status"])
    return {"id": u["id"], "username": u["username"], "name": u["name"], "avatar": u["avatar"], "accent": u["accent"],
            "status": status, "custom": {"emoji": u["custom_emoji"], "text": u["custom_text"]},
            "quiet_until": (focus.of(u["id"]) or {}).get("until") if status == "dnd" else None,
            "activity": voice.activity(u["id"]) if status != "offline" else None, "look": cosmetics.of(u["id"])} | ({"bot": True} if u["id"] in hub.bots else {})


def me(u) -> dict:
    return user(u) | {"needs_password": bool(db.val("SELECT needs_password FROM discord_accounts WHERE user_id=?", u["id"])),
                      "site_admin": is_site_admin(u["id"]), "status": u["status"], "banner": u["banner"], "bio": u["bio"], "pronouns": u["pronouns"],
                      "birthday": u["birthday"], "dm_policy": u["dm_policy"], "settings": json.loads(u["settings"]), "focus": focus.of(u["id"])}


def role(r) -> dict:
    return {"id": r["id"], "name": r["name"], "color": r["color"], "position": r["position"], "perms": r["perms"],
            "hoist": bool(r["hoist"]), "is_default": bool(r["is_default"])}


def receipts(u) -> bool:
    """Kullanıcı "görüldü" bilgisini paylaşıyor mu?"""
    return json.loads(u["settings"]).get("receipts", True) is not False


def _read_state(ch, uid: int) -> dict:
    r = db.one("SELECT last_id, mentions FROM reads WHERE channel_id=? AND user_id=?", ch["id"], uid)
    if r:
        return {"last_read_id": r["last_id"], "mentions": r["mentions"]}
    joined = db.val("SELECT joined_at FROM members WHERE server_id=? AND user_id=?", ch["server_id"], uid) if ch["server_id"] else None
    return {"last_read_id": id_at(joined) if joined else 0, "mentions": 0}


def channel(ch, uid: int | None = None) -> dict:
    """uid verilirse okunma bilgisi de eklenir (yayınlarda verilmez)."""
    d = {"id": ch["id"], "server_id": ch["server_id"], "kind": ch["kind"], "name": ch["name"], "icon": ch["icon"],
         "topic": ch["topic"], "category": ch["category"], "position": ch["position"], "slowmode": ch["slowmode"],
         "bitrate": ch["bitrate"], "view_roles": json.loads(ch["view_roles"]), "send_roles": json.loads(ch["send_roles"]),
         "owner_id": ch["owner_id"], "last_message_id": ch["last_message_id"], "background": None}
    if ch["server_id"] and (look := db.one("SELECT url, dim FROM channel_looks WHERE channel_id=?", ch["id"])):
        d["background"] = {"url": look["url"], "dim": look["dim"]}
    d["discord"] = {"guild": dc["guild_name"], "name": dc["dc_name"], "paused": bool(dc["paused"])} if ch["server_id"] and (
        dc := db.one("SELECT guild_name, dc_name, paused FROM bridges WHERE channel_id=?", ch["id"])) else None
    if ch["kind"] == "voice":
        d["expire"] = db.val("SELECT minutes FROM ephemeral WHERE channel_id=?", ch["id"]) or 0
        d["scene"] = db.val("SELECT scene FROM table_scenes WHERE channel_id=?", ch["id"])
    if ch["server_id"] is None:
        d["members"] = [user(r) for r in db.rows(
            "SELECT u.* FROM channel_members m JOIN users u ON u.id=m.user_id WHERE m.channel_id=?", ch["id"])]
        d["seen"] = {r["user_id"]: r["last_id"] for r in db.rows(
            "SELECT r.user_id, r.last_id, u.settings FROM reads r JOIN users u ON u.id=r.user_id WHERE r.channel_id=?", ch["id"]) if receipts(r)}
    return d | (_read_state(ch, uid) if uid else {})


def emoji(e) -> dict:
    return {"id": e["id"], "name": e["name"], "url": e["url"]}


def head_count(sid: int) -> dict:
    """Üye sayısı yalnızca insanlardır; demo sunucusunda botlar ayrıca yazılır."""
    n = db.val("SELECT count(*) FROM members WHERE server_id=?", sid)
    if sid not in hub.demo:
        return {"member_count": n}
    bots = db.val("SELECT count(*) FROM members m CROSS JOIN bots b ON b.user_id=m.user_id WHERE m.server_id=?", sid)
    return {"member_count": n - bots, "demo": True, "bots": bots}


def server_theme(sid: int) -> dict | None:
    t = db.one("SELECT theme, name, colors FROM server_themes WHERE server_id=?", sid)
    return {"id": t["theme"], "name": t["name"], "colors": t["colors"]} if t else None


def server(s, uid: int) -> dict:
    """Bir üyenin gördüğü haliyle sunucu; göremediği kanallar listede yoktur."""
    from . import moderation, sounds  # moderation → messages → views döngüsü
    sid, p = s["id"], perms(s["id"], uid)
    return {"id": sid, "name": s["name"], "icon": s["icon"], "banner": s["banner"], "description": s["description"],
            "owner_id": s["owner_id"], "invite": s["invite"] if p & INVITE else "", "public": bool(s["public"]), "welcome": s["welcome"],
            "welcome_channel": s["welcome_channel"], "theme": server_theme(sid), "perms": p,
            "reports": moderation.waiting(sid, uid) if p & MANAGE_MESSAGES else 0,
            **head_count(sid),
            "my_roles": [r[0] for r in db.rows("SELECT role_id FROM member_roles WHERE server_id=? AND user_id=?", sid, uid)],
            "roles": [role(r) for r in db.rows("SELECT * FROM roles WHERE server_id=? ORDER BY position DESC, id", sid)],
            "emojis": [emoji(e) for e in db.rows("SELECT * FROM emojis WHERE server_id=? ORDER BY name", sid)], "voice_rules": sounds.rules(sid),
            "stickers": eklentiler.stickers(sid), "show_locked": eklentiler.shows_locked(sid), "locked": eklentiler.locked(sid, uid),
            "channels": [channel(c, uid) for c in db.rows("SELECT * FROM channels WHERE server_id=? ORDER BY position, id", sid)
                         if can_view(c, uid)]}


def member(m) -> dict:
    """m: members satırı."""
    return {"user": user(m["user_id"]), "nick": m["nick"], "joined_at": m["joined_at"], "xp": m["xp"],
            "timeout_until": m["timeout_until"] if m["timeout_until"] > now() else 0,
            "roles": [r[0] for r in db.rows("SELECT role_id FROM member_roles WHERE server_id=? AND user_id=?", m["server_id"], m["user_id"])]}


def from_discord(r) -> dict | None:
    """Köprüden gelen mesajın yazarı (bridge.py): SCORD hesabı yoktur, kartı mesajın kendisindedir."""
    dc = json.loads(r["meta"]).get("discord") if r["author_id"] is None else None
    return user(None) | {"username": "discord", "accent": "#5865f2", "discord": True} | dc if dc else None


def messages(rs) -> list[dict]:
    """Mesaj satırlarını tek seferde JSON'a çevirir (her mesaj için ayrı sorgu yapmaz)."""
    if not rs:
        return []
    ids = [r["id"] for r in rs]
    marks = ",".join("?" * len(ids))
    users = {}

    def who(r):
        uid = r["author_id"]
        if uid is None and (dc := from_discord(r)):
            return dc
        if uid is None and (name := json.loads(r["meta"]).get("legacy_author")):
            return user(None) | {"name": name}  # eski sürümden aktarılan, sahibi henüz kayıt olmamış mesaj
        if uid not in users:
            users[uid] = user(uid)
        return users[uid]

    reacts: dict[int, dict] = {}
    for r in db.rows(f"SELECT * FROM reactions WHERE message_id IN ({marks}) ORDER BY at, emoji, user_id", *ids):
        reacts.setdefault(r["message_id"], {}).setdefault(r["emoji"], []).append(r["user_id"])
    dc_reacts: dict[int, dict] = {}
    for r in db.rows(f"SELECT message_id, emoji, count(*) n FROM bridge_reactions WHERE message_id IN ({marks}) AND user_id<>0 GROUP BY 1, 2", *ids):
        dc_reacts.setdefault(r["message_id"], {})[r["emoji"]] = r["n"]
        reacts.setdefault(r["message_id"], {}).setdefault(r["emoji"], [])
    votes: dict[int, dict] = {}
    for r in db.rows(f"SELECT * FROM poll_votes WHERE message_id IN ({marks})", *ids):
        votes.setdefault(r["message_id"], {}).setdefault(r["option"], []).append(r["user_id"])
    threads = {r["thread_id"]: {"count": r["n"], "last_id": r["last"]} for r in db.rows(
        f"SELECT thread_id, count(*) n, max(id) last FROM messages WHERE thread_id IN ({marks}) GROUP BY thread_id", *ids)}
    reply_ids = [r["reply_to"] for r in rs if r["reply_to"]]
    replies = {r["id"]: r for r in db.rows(
        f"SELECT * FROM messages WHERE id IN ({','.join('?' * len(reply_ids))})", *reply_ids)} if reply_ids else {}
    lent = eklentiler.borrowed(rs, reacts)
    out = []
    for r in rs:
        meta = json.loads(r["meta"])
        meta.pop("secret", None)  # taş-kağıt-makas seçimi gibi gizli oyun durumu istemciye gitmez
        meta.pop("legacy_id", None)  # eski kimlik, hesabı geri almanın anahtarıdır
        if r["kind"] == "poll":
            meta["closed"] = bool(meta.get("closed") or (meta.get("closes_at") and meta["closes_at"] <= now()))
            meta["votes"] = [votes.get(r["id"], {}).get(i, []) for i in range(len(meta.get("options", [])))]
        ref = replies.get(r["reply_to"])
        out.append({
            "id": r["id"], "channel_id": r["channel_id"], "author": who(r), "content": r["content"], "kind": r["kind"],
            "reply_to": ({"id": ref["id"], "author": who(ref), "content": "Fısıltı" if json.loads(ref["meta"]).get("effect") == "fisilti" else ref["content"][:200], "kind": ref["kind"],
                          "attachments": len(json.loads(ref["attachments"]))} if ref
                         else {"id": r["reply_to"], "deleted": True} if r["reply_to"] else None),
            "thread_id": r["thread_id"], "thread": threads.get(r["id"]), "attachments": json.loads(r["attachments"]), "meta": meta,
            "reactions": [{"emoji": e, "users": u} | ({"discord": n} if (n := dc_reacts.get(r["id"], {}).get(e)) else {}) for e, u in reacts.get(r["id"], {}).items()],
            "edited_at": r["edited_at"], "pinned": bool(r["pinned"]), "created_at": id_time(r["id"])} | ({"emojis": lent[r["id"]]} if r["id"] in lent else {}))
    return out


def message(id_or_row) -> dict:
    r = id_or_row if hasattr(id_or_row, "keys") else db.one("SELECT * FROM messages WHERE id=?", id_or_row)
    return messages([r])[0]


def relations(uid: int) -> list[dict]:
    return [{"kind": r["kind"], "since": r["created_at"], "user": user(r["target_id"])} for r in db.rows(
        "SELECT * FROM relations WHERE user_id=? ORDER BY created_at DESC", uid)]


def notification(n) -> dict:
    return {"id": n["id"], "kind": n["kind"], "actor": user(n["actor_id"]) if n["actor_id"] else None,
            "data": json.loads(n["data"]), "seen": bool(n["seen"]), "created_at": id_time(n["id"])}


def dms(uid: int) -> list[dict]:
    return [channel(c, uid) for c in db.rows("""
        SELECT c.* FROM channels c JOIN channel_members m ON m.channel_id=c.id
        WHERE m.user_id=? AND m.closed=0 ORDER BY max(c.last_message_id, c.id) DESC""", uid)]


def bootstrap(u) -> dict:
    from . import drafts, music, nerede, saved, scheduled  # messages → views döngüsü
    uid = u["id"]
    servers = [server(s, uid) for s in db.rows(
        "SELECT s.* FROM servers s JOIN members m ON m.server_id=s.id WHERE m.user_id=? ORDER BY m.position, m.joined_at", uid)]
    dm_list = dms(uid)
    seen = [c["id"] for s in servers for c in s["channels"]] + [c["id"] for c in dm_list]
    return {"me": me(u), "servers": servers, "dms": dm_list, "relations": relations(uid), "streaks": progress.streaks(uid),
            "unseen": db.val("SELECT count(*) FROM notifications WHERE user_id=? AND seen=0 AND kind<>'friend_request'", uid),  # istekler relations ile sayılır
            "voice": {cid: voice.states(cid) for cid in seen if voice.rooms.get(cid)}, "music": music.briefs(seen), "places": nerede.seen_by(uid),
            "calls": voice.ringing(uid), "saved": saved.ids(uid), "reminders": saved.reminders(uid), "scheduled": scheduled.listing(uid), "drafts": drafts.listing(uid)}
