"""Özel sohbetler: birebir (dm) ve grup."""
from fastapi import APIRouter
from pydantic import BaseModel, Field

from . import core, db, hub, messages, social, views, voice
from .core import Me, fail, limit, new_id, text

api = APIRouter(prefix="/api")
GROUP_MAX = 10


class Users(BaseModel):
    user_ids: list[int] = Field(min_length=1, max_length=GROUP_MAX)


def _friends(uid: int) -> set[int]:
    return {r[0] for r in db.rows("SELECT target_id FROM relations WHERE user_id=? AND kind='friend'", uid)}


def _row(channel_id: int):
    return db.one("SELECT * FROM channels WHERE id=?", channel_id)


def _group(channel_id: int, uid: int):
    ch, _ = core.channel(channel_id, uid)
    if ch["kind"] != "group":
        fail(404, "Grup bulunamadı.")
    return ch


@api.post("/dms")
async def open_dm(body: Users, me: Me):
    uid, others = me["id"], set(body.user_ids) - {me["id"]}
    if not others:
        fail(422, "Kendinle sohbet açamazsın.")
    limit(f"dm:{uid}", 20, 60)
    return _open_direct(me, others.pop()) if len(others) == 1 else _open_group(me, others)


def _open_direct(me, target: int):
    uid, key = me["id"], f"{min(me['id'], target)}:{max(me['id'], target)}"
    peer = db.one("SELECT * FROM users WHERE id=?", target) or fail(404, "Kullanıcı bulunamadı.")
    social.no_bot(target, "Bu hesap bir bot, özel mesaj almaz. Demo sunucusundaki kanallarda sohbet edebilirsin.")
    if core.blocked_between(uid, target):
        fail(403, "Bu kişiyle mesajlaşamazsın.")
    ch = db.one("SELECT * FROM channels WHERE dm_key=?", key)
    if not ch:
        if peer["dm_policy"] == "friends" and target not in _friends(uid):
            fail(403, f"{peer['name']} yalnızca arkadaşlarından mesaj alıyor.")
        with db.tx():
            cid = new_id()
            db.insert("channels", id=cid, kind="dm", dm_key=key)
            db.insert("channel_members", channel_id=cid, user_id=uid, closed=1)
            db.insert("channel_members", channel_id=cid, user_id=target, closed=1)  # karşı taraf ilk mesajda görür
        ch = _row(cid)
    view = views.channel(ch, uid)
    if db.run("UPDATE channel_members SET closed=0 WHERE channel_id=? AND user_id=? AND closed=1", ch["id"], uid).rowcount:
        hub.push([uid], "channel_create", view)
    return view


def _open_group(me, others: set[int]):
    if len(others) >= GROUP_MAX:
        fail(422, f"Bir grupta en fazla {GROUP_MAX} kişi olabilir.")
    if others - _friends(me["id"]):
        fail(403, "Gruba yalnızca arkadaşlarını ekleyebilirsin.")
    cid = new_id()
    with db.tx():
        db.insert("channels", id=cid, kind="group", owner_id=me["id"])
        for u in others | {me["id"]}:
            db.insert("channel_members", channel_id=cid, user_id=u)
    ch = _row(cid)
    for u in others | {me["id"]}:
        hub.push([u], "channel_create", views.channel(ch, u))
    return views.channel(ch, me["id"])


class GroupPatch(BaseModel):
    name: str | None = None
    icon: str | None = None


@api.patch("/dms/{channel_id}")
async def edit_group(channel_id: int, body: GroupPatch, me: Me):
    ch = _group(channel_id, me["id"])
    limit(f"group:{me['id']}", 10, 60)
    cols = {}
    if "name" in body.model_fields_set:
        cols["name"] = text(body.name, 64, "Grup adı", required=False)
    if "icon" in body.model_fields_set and body.icon != ch["icon"]:  # başkasının koyduğu simge aynen geri gelebilir
        cols["icon"] = core.asset(body.icon, me["id"])
    db.update("channels", ch["id"], **cols)
    fresh = _row(ch["id"])
    hub.push(hub.channel_users(fresh), "channel_update", views.channel(fresh))
    if fresh["name"] != ch["name"]:
        messages.system_message(fresh, f"{me['name']} grubun adını “{fresh['name']}” yaptı." if fresh["name"] else f"{me['name']} grubun adını kaldırdı.",
                                {"event": "rename", "name": fresh["name"]}, me["id"])
    return views.channel(_row(ch["id"]), me["id"])


@api.post("/dms/{channel_id}/members")
async def add_members(channel_id: int, body: Users, me: Me):
    ch = _group(channel_id, me["id"])
    limit(f"group:{me['id']}", 10, 60)
    present = messages.viewers(ch)
    added = set(body.user_ids) - present
    if not added:
        fail(409, "Seçtiğin kişiler zaten grupta.")
    if len(present) + len(added) > GROUP_MAX:
        fail(422, f"Bir grupta en fazla {GROUP_MAX} kişi olabilir.")
    if added - _friends(me["id"]):
        fail(403, "Gruba yalnızca arkadaşlarını ekleyebilirsin.")
    with db.tx():
        for u in added:
            db.insert("channel_members", channel_id=ch["id"], user_id=u)
            db.insert("reads", user_id=u, channel_id=ch["id"], last_id=ch["last_message_id"])  # eski sohbet okunmamış görünmesin
    for u in added:
        hub.push([u], "channel_create", views.channel(ch, u))
    hub.push(present, "channel_update", views.channel(ch))
    names = ", ".join(views.user(u)["name"] for u in sorted(added))
    messages.system_message(ch, f"{me['name']} gruba ekledi: {names}", {"event": "join", "user_ids": sorted(added)}, me["id"])
    return views.channel(_row(ch["id"]), me["id"])


@api.delete("/dms/{channel_id}")
async def leave(channel_id: int, me: Me):
    ch, _ = core.channel(channel_id, me["id"])
    if ch["server_id"]:
        fail(404, "Sohbet bulunamadı.")
    uid = me["id"]
    if ch["kind"] == "dm":
        db.run("UPDATE channel_members SET closed=1 WHERE channel_id=? AND user_id=?", ch["id"], uid)
        hub.push([uid], "channel_delete", {"id": ch["id"], "server_id": None})
        return {"ok": True}
    voice.drop_user(uid, channel_id=ch["id"])
    rest = messages.viewers(ch) - {uid}
    with db.tx():
        db.run("DELETE FROM channel_members WHERE channel_id=? AND user_id=?", ch["id"], uid)
        db.run("DELETE FROM reads WHERE channel_id=? AND user_id=?", ch["id"], uid)
        if not rest:
            db.run("DELETE FROM channels WHERE id=?", ch["id"])
        elif ch["owner_id"] == uid:
            db.update("channels", ch["id"], owner_id=min(rest))
    hub.push([uid], "channel_delete", {"id": ch["id"], "server_id": None})
    if rest:
        fresh = _row(ch["id"])
        hub.push(rest, "channel_update", views.channel(fresh))
        messages.system_message(fresh, f"{me['name']} gruptan ayrıldı.", {"event": "leave", "user_id": uid}, uid)
    return {"ok": True}
