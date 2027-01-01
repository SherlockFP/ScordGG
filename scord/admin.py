"""Site yöneticisi (SCORD_ADMINS): bütün sunucuları listeler, birine girer, siler, sahibini değiştirir. Özel mesajlara erişim vermez.

Yetkinin kendisi core.perms/rank ve servers.need_owner içindedir; yönetici girdiği sunucuda üye olarak görünür ve yaptıkları kayda geçer.
"""
from fastapi import APIRouter

from . import db, hub, servers, storage, views
from .core import Me, audit, fail, id_time, is_site_admin, limit, member, site_admins
from .social import Before, Id

api = APIRouter(prefix="/api/admin")


def _gate(me):
    if not is_site_admin(me["id"]):
        fail(404, "Bulunamadı.")


@api.get("/overview")
async def overview(me: Me):
    _gate(me)
    count = lambda table: db.val(f"SELECT count(*) FROM {table}")  # noqa: E731
    said = db.val("SELECT count(*) FROM messages WHERE author_id IN (SELECT user_id FROM bots) AND kind<>'system'")
    return {"users": count("users") - len(hub.bots), "online": len(hub.conns), "servers": count("servers") - len(hub.demo), "messages": count("messages") - said,
            "bots": len(hub.bots), "demo_servers": len(hub.demo), "bot_messages": said,
            "storage": db.val("SELECT coalesce(sum(size), 0) FROM uploads"), "quota": storage.quota(),
            "admins": [views.user(u) for n in sorted(set(site_admins()) | {me["username"]}) if (u := db.one("SELECT * FROM users WHERE username=?", n))]}


@api.get("/servers")
async def all_servers(me: Me, q: str = ""):
    _gate(me)
    limit(f"admin:{me['id']}", 60, 60)
    q = servers._fold(q.strip()[:50])
    found = [s for s in db.rows("""SELECT s.*, u.username owner_name, (SELECT count(*) FROM members WHERE server_id=s.id) n
                                   FROM servers s LEFT JOIN users u ON u.id=s.owner_id ORDER BY n DESC, s.id""")
             if q in servers._fold(s["name"]) or q in servers._fold(s["owner_name"] or "")]
    return {"total": len(found), "items": [{"id": s["id"], "name": s["name"], "icon": s["icon"], "public": bool(s["public"]), **views.head_count(s["id"]),
                                            "owner": views.user(s["owner_id"]) if s["owner_name"] else None, "created_at": id_time(s["id"]),
                                            "joined": bool(member(s["id"], me["id"]))} for s in found[:100]]}


@api.post("/servers/{server_id}/join")
async def enter(server_id: Id, me: Me):
    _gate(me)
    s = servers.get_server(server_id)
    if not member(server_id, me["id"]):
        audit(server_id, me["id"], "Site yöneticisi olarak katıldı")
    return servers.join(s, me)


@api.get("/log")
async def log(me: Me, before: Before = (1 << 53) - 1):
    _gate(me)
    return [{"id": r["id"], "actor": views.user(r["actor_id"]), "server": r["server"], "action": servers.ACTIONS.get(r["action"], r["action"]),
             "detail": r["detail"], "created_at": id_time(r["id"])} for r in db.rows("SELECT * FROM site_log WHERE id<? ORDER BY id DESC LIMIT 50", before)]
