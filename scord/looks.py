"""Kanalın herkese görünen arka plan görseli (channel_looks). Üye isterse kendi görünüm ayarından kapatır."""
from fastapi import APIRouter
from pydantic import BaseModel, Field

from . import db, hub, storage, views
from .core import MANAGE_CHANNELS, Me, asset, audit, limit
from .core import channel as open_channel
from .social import Id

api = APIRouter(prefix="/api")


class Look(BaseModel):
    url: str | None = None
    dim: int = Field(88, ge=60, le=95)  # görselin üstündeki tema renginin yüzdesi: yazı okunur kalsın


@api.put("/channels/{channel_id}/background")
async def set_background(channel_id: Id, body: Look, me: Me):
    ch, _ = open_channel(channel_id, me["id"], MANAGE_CHANNELS)
    limit(f"look:{me['id']}", 30, 60)
    old = db.val("SELECT url FROM channel_looks WHERE channel_id=?", channel_id)
    url = body.url if body.url and body.url == old else asset(body.url, me["id"])  # perdeyi başka yönetici de değiştirebilir
    if url:
        db.run("INSERT OR REPLACE INTO channel_looks(channel_id, url, dim) VALUES(?,?,?)", channel_id, url, body.dim)
    else:
        db.run("DELETE FROM channel_looks WHERE channel_id=?", channel_id)
    if old and old != url:
        storage.release(old)
    audit(ch["server_id"], me["id"], "Kanal arka planını değiştirdi" if url else "Kanal arka planını kaldırdı", ch["name"])
    hub.push(hub.channel_users(ch), "channel_update", views.channel(ch))
    return views.channel(ch, me["id"])
