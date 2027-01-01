"""Bir sohbetin medyası: görseller, videolar, dosyalar ve bağlantılar, yeniden eskiye."""
import json
from typing import Literal

from fastapi import APIRouter

from . import core, db, views
from .core import Me, limit

api = APIRouter(prefix="/api")
PAGE = 30  # mesaj; birinde birden çok ek olabilir
_TYPE = "json_extract(a.value, '$.type')"
_KIND = {"image": f"{_TYPE} LIKE 'image/%'", "video": f"{_TYPE} LIKE 'video/%'",
         "file": f"{_TYPE} NOT LIKE 'image/%' AND {_TYPE} NOT LIKE 'video/%'"}


def _is(kind: str, type_: str) -> bool:
    major = type_.split("/")[0]
    return major == kind if kind != "file" else major not in ("image", "video")


@api.get("/channels/{channel_id}/media")
async def media(channel_id: int, me: Me, kind: Literal["image", "video", "file", "link"] = "image", before: int = 1 << 62):
    """before: önceki yanıtın `next` değeri. Bağlantılarda url yerine mesaj metni döner."""
    ch, _ = core.channel(channel_id, me["id"])
    limit(f"media:{me['id']}", 60, 30)
    where = ("kind<>'system' AND (content LIKE '%http://%' OR content LIKE '%https://%')" if kind == "link" else
             f"kind<>'voice' AND attachments<>'[]' AND EXISTS(SELECT 1 FROM json_each(attachments) a WHERE {_KIND[kind]})")
    found = db.rows(f"SELECT * FROM messages WHERE channel_id=? AND id<? AND {where} ORDER BY id DESC LIMIT ?", ch["id"], before, PAGE + 1)
    page, people, items = found[:PAGE], {}, []
    for m in page:
        if m["author_id"] not in people:
            people[m["author_id"]] = views.user(m["author_id"])
        base = {"message_id": m["id"], "thread_id": m["thread_id"], "author": views.from_discord(m) or people[m["author_id"]], "created_at": core.id_time(m["id"])}
        items += [base | {"content": m["content"]}] if kind == "link" else [base | a for a in json.loads(m["attachments"]) if _is(kind, a["type"])]
    return {"items": items, "next": page[-1]["id"] if len(found) > PAGE else None}
