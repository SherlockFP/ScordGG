"""Rol seçme panelleri: yönetici bir mesaj gönderir, üyeler düğmelerle kendi rollerini alır ya da bırakır."""
import json

from fastapi import APIRouter
from pydantic import BaseModel, Field

from . import automod, db, messages, servers
from .core import DEFAULT_PERMS, MANAGE_ROLES, Me, audit, fail, limit, need, rank, text
from .social import Before as Num, Id

api = APIRouter(prefix="/api")


class Option(BaseModel):
    role_id: Num
    label: str = ""
    emoji: str = ""


class Panel(BaseModel):
    title: str
    text: str = ""
    multi: bool = True
    options: list[Option] = Field(min_length=1, max_length=20)


def _open_role(role_id: int, server_id: int):
    """Üyenin kendine alabileceği rol: sıradan üye yetkilerinden fazlasını taşımaz. Her tıklamada yeniden bakılır."""
    r = db.one("SELECT * FROM roles WHERE id=? AND server_id=? AND is_default=0", role_id, server_id)
    return r if r and not r["perms"] & ~DEFAULT_PERMS else None


def _meta(body: Panel, server_id: int, uid: int) -> dict:
    mine, top, options = need(server_id, uid, MANAGE_ROLES), rank(server_id, uid), []
    for o in body.options:
        role = _open_role(o.role_id, server_id)
        if not role:
            fail(422, "Seçilen rollerden biri silinmiş ya da yönetim yetkisi içeriyor. Bu panelde yalnızca sıradan roller olabilir.")
        if role["position"] >= top or role["perms"] & ~mine:
            fail(403, f"{role['name']} rolünü dağıtamazsın. Yalnızca kendi rolünün altındakileri seçebilirsin.")
        if o.emoji and not messages.valid_emoji(o.emoji, uid):
            fail(422, "Geçersiz emoji.")
        options.append({"role_id": o.role_id, "label": text(o.label, 60, "Etiket", False), "emoji": o.emoji})
    if len({o["role_id"] for o in options}) < len(options):
        fail(422, "Aynı rol iki kez eklenemez.")
    return {"title": text(body.title, 100, "Başlık"), "text": text(body.text, 500, "Açıklama", False), "multi": body.multi, "options": options}


def _words(meta: dict) -> str:
    """Otomatik korumanın bakacağı metin."""
    return "\n".join([meta["title"], meta["text"], *(o["label"] for o in meta["options"])])


def _load(message_id: int, uid: int):
    m, ch, p = messages.find(message_id, uid)
    if m["kind"] != "roles":
        fail(422, "Bu mesaj bir rol paneli değil.")
    return m, ch, p, json.loads(m["meta"])


@api.post("/channels/{channel_id}/role-panels")
async def create(channel_id: Id, body: Panel, me: Me):
    ch, p = messages.gate(channel_id, me["id"])
    if not ch["server_id"]:
        fail(422, "Rol paneli yalnızca bir sunucu kanalına gönderilebilir.")
    meta = _meta(body, ch["server_id"], me["id"])
    automod.check(ch, me["id"], p, _words(meta), fresh=False)
    audit(ch["server_id"], me["id"], "Rol paneli gönderdi", f"#{ch['name']}: {meta['title']}")
    return messages.create(ch, me["id"], meta["title"], "roles", meta)


@api.put("/messages/{message_id}/role-panel")
async def edit(message_id: Id, body: Panel, me: Me):
    m, ch, p, _ = _load(message_id, me["id"])
    meta = _meta(body, ch["server_id"], me["id"])
    limit(f"edit:{me['id']}", 20, 30)
    automod.check(ch, me["id"], p, _words(meta), fresh=False)
    db.update("messages", m["id"], content=meta["title"], meta=json.dumps(meta, ensure_ascii=False))
    audit(ch["server_id"], me["id"], "Rol panelini düzenledi", f"#{ch['name']}: {meta['title']}")
    return messages.publish_update(ch, m["id"])


def _toggle(message_id: int, role_id: int, uid: int, take: bool) -> dict:
    _, ch, _, meta = _load(message_id, uid)
    sid, offered = ch["server_id"], {o["role_id"] for o in meta["options"]}
    if role_id not in offered or not _open_role(role_id, sid):
        fail(409, "Bu rol artık buradan alınamıyor.")
    limit(f"roles:{uid}", 20, 10)
    have = {r[0] for r in db.rows("SELECT role_id FROM member_roles WHERE server_id=? AND user_id=?", sid, uid)}
    drop = set() if take else {role_id}
    if take and not meta["multi"]:  # tek seçim: paneldeki öteki roller bırakılır; sonradan yetki verilmiş role dokunulmaz
        drop = {r for r in offered - {role_id} if _open_role(r, sid)}
    if (add := {role_id} - have if take else set()) or drop & have:
        with db.tx():
            for r in drop & have:
                db.run("DELETE FROM member_roles WHERE server_id=? AND user_id=? AND role_id=?", sid, uid, r)
            for r in add:
                db.insert("member_roles", server_id=sid, user_id=uid, role_id=r)
        servers.push_member(sid, uid)
        servers.refresh(sid, [uid])
    return {"roles": [r[0] for r in db.rows("SELECT role_id FROM member_roles WHERE server_id=? AND user_id=?", sid, uid)]}


@api.put("/messages/{message_id}/roles/{role_id}")
async def take(message_id: Id, role_id: Id, me: Me):
    return _toggle(message_id, role_id, me["id"], True)


@api.delete("/messages/{message_id}/roles/{role_id}")
async def leave(message_id: Id, role_id: Id, me: Me):
    return _toggle(message_id, role_id, me["id"], False)
