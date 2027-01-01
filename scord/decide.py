"""Hızlı karar: seçenek çarkı ve "kim seçecek?". Sonucu yalnızca sunucu, kriptografik rastgelelikle seçer; zar ve yazı tura messages.py'dedir."""
import secrets
from typing import Literal

from fastapi import APIRouter
from pydantic import BaseModel, Field

from . import core, messages, views
from .core import Me, fail, text

api = APIRouter(prefix="/api")


class Decide(BaseModel):
    type: Literal["wheel", "who"]
    title: str = ""
    options: list[str] = Field([], max_length=24)
    users: list[int] = Field([], max_length=24)


@api.post("/channels/{channel_id}/decide")
async def decide(channel_id: int, body: Decide, me: Me):
    title = text(body.title, 100, "Soru", required=False)
    options = [text(o, 40, "Seçenek") for o in body.options] if body.type == "wheel" else []
    users = list(dict.fromkeys(body.users)) if body.type == "who" else []
    if len(options or users) < 2:
        fail(422, "En az iki seçenek gerekir.")
    ch, _ = messages.gate(channel_id, me["id"], "\n".join([title, *options]))
    if not all(core.can_view(ch, u) for u in users):
        fail(422, "Seçilenlerden biri bu sohbette değil.")
    result = secrets.randbelow(len(options or users))
    won = options[result] if options else views.user(users[result])["name"]
    return messages.create(ch, me["id"], f"{title or ('Çark çevirdi' if options else 'Kura çekti')}: {won}", "roll",
                           {"type": body.type, "title": title, "options": options, "users": users, "result": result})
