"""Kanalın herkese görünen arka plan görseli (channel_looks) ve sunucunun önerdiği tema (server_themes). Üye ikisini de kendi ayarından kapatır; tema ancak üye kabul edince uygulanır."""
from typing import Literal

from fastapi import APIRouter
from pydantic import BaseModel, Field, model_validator

from . import db, hub, storage, views
from .core import MANAGE_CHANNELS, MANAGE_SERVER, Me, asset, audit, fail, limit, need, text
from .core import channel as open_channel
from .social import Id

api = APIRouter(prefix="/api")


class Look(BaseModel):
    url: str | None = None
    dim: int = Field(88, ge=30, le=95)  # görselin üstündeki tema renginin yüzdesi: yazı okunur kalsın. Hazır zeminde alt sınırı temaya göre istemci yükseltir


@api.put("/channels/{channel_id}/background")
async def set_background(channel_id: Id, body: Look, me: Me):
    ch, _ = open_channel(channel_id, me["id"], MANAGE_CHANNELS)
    limit(f"look:{me['id']}", 30, 60)
    old = db.val("SELECT url FROM channel_looks WHERE channel_id=?", channel_id)
    url = body.url if body.url and body.url == old else asset(body.url, me["id"], ready="zemin")  # perdeyi başka yönetici de değiştirebilir
    if url:
        db.run("INSERT OR REPLACE INTO channel_looks(channel_id, url, dim) VALUES(?,?,?)", channel_id, url, body.dim)
    else:
        db.run("DELETE FROM channel_looks WHERE channel_id=?", channel_id)
    if old and old != url:
        storage.release(old)
    audit(ch["server_id"], me["id"], "Kanal arka planını değiştirdi" if url else "Kanal arka planını kaldırdı", ch["name"])
    hub.push(hub.channel_users(ch), "channel_update", views.channel(ch))
    return views.channel(ch, me["id"])


Scene = Literal["kafe", "kamp", "toplanti", "uzay", "balkon"]  # js/voice/table-art.js ile aynı


class SceneIn(BaseModel):
    scene: Scene | None


@api.put("/channels/{channel_id}/scene")
async def set_scene(channel_id: Id, body: SceneIn, me: Me):
    """Masa görünümünün odadaki varsayılan sahnesi; isteyen kendinde başkasını seçer."""
    ch, _ = open_channel(channel_id, me["id"], MANAGE_CHANNELS)
    if ch["kind"] != "voice":
        fail(422, "Masa yalnızca ses kanallarında vardır.")
    limit(f"look:{me['id']}", 30, 60)
    if body.scene != views.channel(ch)["scene"]:
        if body.scene:
            db.run("INSERT OR REPLACE INTO table_scenes(channel_id, scene) VALUES(?,?)", channel_id, body.scene)
        else:
            db.run("DELETE FROM table_scenes WHERE channel_id=?", channel_id)
        audit(ch["server_id"], me["id"], "Masanın sahnesini değiştirdi", ch["name"])
        hub.push(hub.channel_users(ch), "channel_update", views.channel(ch))
    return views.channel(ch, me["id"])


class Theme(BaseModel):
    """Hazır temanın kimliği (js/theme.js) ya da "ozel" ve yedi rengi."""
    id: str = Field(pattern=r"^[a-z]{2,20}$")
    name: str = Field("", max_length=200)
    colors: str = Field("", pattern=r"^([0-9a-f]{42})?$")

    @model_validator(mode="after")
    def colored(self):
        if (self.id == "ozel") != bool(self.colors):
            raise ValueError("colors")
        return self


class ThemeIn(BaseModel):
    theme: Theme | None


def save_theme(server_id: int, theme: Theme | None):
    if theme:
        db.run("INSERT OR REPLACE INTO server_themes(server_id, theme, name, colors) VALUES(?,?,?,?)", server_id, theme.id, text(theme.name[:24], 24, required=False) if theme.colors else "", theme.colors)
    else:
        db.run("DELETE FROM server_themes WHERE server_id=?", server_id)


@api.put("/servers/{server_id}/theme")
async def set_theme(server_id: Id, body: ThemeIn, me: Me):
    need(server_id, me["id"], MANAGE_SERVER)
    limit(f"look:{me['id']}", 30, 60)
    old = views.server_theme(server_id)
    save_theme(server_id, body.theme)
    new = views.server_theme(server_id)
    if new != old:
        audit(server_id, me["id"], "Sunucu temasını değiştirdi" if new else "Sunucu temasını kaldırdı")
        hub.push(hub.server_users(server_id), "server_update", {"id": server_id, "theme": new})
    return {"theme": new}
