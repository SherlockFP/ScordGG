"""Dosya yükleme ve sunma. Tür istemciye sorulmaz, dosyanın ilk baytlarından anlaşılır."""
import asyncio
import os
import re
import secrets
from email.utils import formatdate
from urllib.parse import unquote

from fastapi import APIRouter, Request
from fastapi.responses import FileResponse
from starlette.requests import ClientDisconnect

from . import cloud, db, pgstore, storage
from .core import Me, fail, limit, now

api = APIRouter()
MAX_UPLOAD = 25 * 1024 * 1024
TOO_BIG = f"Dosya en fazla {MAX_UPLOAD // 1024 // 1024} MB olabilir."
UNKNOWN = "application/octet-stream"
EXT = {"image/png": "png", "image/jpeg": "jpg", "image/gif": "gif", "image/webp": "webp", "image/avif": "avif",
       "video/mp4": "mp4", "video/webm": "webm", "video/quicktime": "mov", "video/ogg": "ogv",
       "audio/mpeg": "mp3", "audio/aac": "aac", "audio/ogg": "ogg", "audio/wav": "wav", "audio/flac": "flac",
       "audio/mp4": "m4a", "audio/webm": "weba", UNKNOWN: "bin"}
_MAGIC = [(b"\x89PNG\r\n\x1a\n", "image/png"), (b"\xff\xd8\xff", "image/jpeg"), (b"GIF87a", "image/gif"), (b"GIF89a", "image/gif"),
          (b"ID3", "audio/mpeg"), (b"fLaC", "audio/flac"), (b"\xff\xf1", "audio/aac"), (b"\xff\xf9", "audio/aac"),
          (b"\xff\xfb", "audio/mpeg"), (b"\xff\xfa", "audio/mpeg"), (b"\xff\xf3", "audio/mpeg"), (b"\xff\xf2", "audio/mpeg")]


def sniff(head: bytes, claimed: str = "") -> str:
    """claimed yalnızca aynı kapsayıcının ses mi görüntü mü olduğunu seçer (webm, mp4)."""
    for magic, kind in _MAGIC:
        if head.startswith(magic):
            return kind
    if head[:4] == b"RIFF":
        return {b"WEBP": "image/webp", b"WAVE": "audio/wav"}.get(head[8:12], UNKNOWN)
    if head[:4] == b"OggS":
        return "video/ogg" if b"theora" in head else "audio/ogg"
    sound = claimed.startswith("audio/")
    if head[:4] == b"\x1aE\xdf\xa3" and b"webm" in head:
        return "audio/webm" if sound else "video/webm"
    if head[4:8] == b"ftyp":
        brand = head[8:12]
        if brand in (b"avif", b"avis"):
            return "image/avif"
        if brand == b"qt  ":
            return "video/quicktime"
        if brand in (b"M4A ", b"M4B "):
            return "audio/mp4"
        if brand[:3] in (b"iso", b"mp4", b"avc", b"M4V", b"MSN", b"das", b"3gp"):
            return "audio/mp4" if sound else "video/mp4"
    return UNKNOWN


def clean_name(raw: str) -> str:
    name = re.split(r"[/\\]", unquote(raw))[-1]
    name = "".join(c for c in name if c.isprintable()).strip(". ")
    stem, dot, ext = name.rpartition(".")
    return (f"{stem[:100]}.{ext[:12]}" if dot else name[:100]) or "dosya"


@api.post("/api/uploads")
async def upload(request: Request, me: Me):
    limit(f"upload:{me['id']}", 30, 60)
    size = int(request.headers.get("content-length") or 0)
    if size > MAX_UPLOAD:
        fail(413, TOO_BIG)
    storage.room(me["id"], size)
    return await save(request.stream(), me["id"], request.headers.get("x-filename", ""), request.headers.get("content-type", ""))


async def save(chunks, user_id: int, filename: str, claimed: str = "") -> dict:
    """Parça parça gelen dosyayı denetleyip kişinin yüklemesi olarak saklar."""
    key = secrets.token_urlsafe(18)
    part = db.UPLOAD_DIR / f"{key}.part"
    size, head = 0, b""
    try:
        with open(part, "wb") as f:
            async for chunk in chunks:
                size += len(chunk)
                if size > MAX_UPLOAD:
                    fail(413, TOO_BIG)
                if len(head) < 512:
                    head += chunk[:512]
                f.write(chunk)
        if not size:
            fail(422, "Dosya boş.")
        storage.room(user_id, size)  # aynı anda süren yüklemeler birlikte sınırı aşmasın
        kind = sniff(head[:512], claimed)
        id_ = f"{key}.{EXT[kind]}"
        name = clean_name(filename)
        if cloud.enabled():
            try:
                await asyncio.to_thread(lambda: cloud.put_file(id_, part.read_bytes()))
            except pgstore.Full as e:
                fail(507, str(e))
            except (OSError, ValueError):
                fail(502, "Dosya deposuna ulaşılamadı. Birazdan tekrar dene.")
        os.replace(part, db.UPLOAD_DIR / id_)
        db.insert("uploads", id=id_, user_id=user_id, name=name, size=size, type=kind, created_at=now())
    except BaseException as e:  # bağlantı koparsa da yarım dosya kalmaz
        part.unlink(missing_ok=True)
        if isinstance(e, ClientDisconnect):
            fail(400, "Yükleme yarıda kesildi.")
        raise
    return {"url": f"/uploads/{id_}", "name": name, "size": size, "type": kind}


@api.delete("/api/uploads/{file_id}")
async def discard(file_id: str, me: Me):
    """Gönderilmekten vazgeçilen ya da düzenlenip değiştirilen dosya; bir yerde kullanılıyorsa durur."""
    if not db.one("SELECT 1 FROM uploads WHERE id=? AND user_id=?", file_id, me["id"]):
        fail(404, "Dosya bulunamadı.")
    storage.release(f"/uploads/{file_id}")
    return {"ok": True}


@api.api_route("/uploads/{file_id}", methods=["GET", "HEAD"])
async def serve(file_id: str):
    # Yol, istekten değil veritabanındaki kayıttan gelir; klasör dışına çıkılamaz
    up = db.one("SELECT * FROM uploads WHERE id=?", file_id)
    path = up and db.UPLOAD_DIR / up["id"]
    if not up or not path.is_file() and not await cloud.fetch(up["id"]):
        fail(404, "Dosya bulunamadı.")
    inline = up["type"] in EXT and up["type"] != UNKNOWN
    return FileResponse(path, media_type=up["type"] if inline else UNKNOWN, filename=up["name"],
                        content_disposition_type="inline" if inline else "attachment",
                        # Dosya sunucu yeniden başlayınca yedekten baştan yazılır; damga değişirse yarıda kalan ses kaldığı yerden sürmez
                        headers={"ETag": f'"{up["id"]}"', "Last-Modified": formatdate(up["created_at"] / 1000, usegmt=True),
                                 "Cache-Control": "public, max-age=31536000, immutable", "X-Content-Type-Options": "nosniff",
                                 "Content-Security-Policy": "default-src 'none'; sandbox"})
