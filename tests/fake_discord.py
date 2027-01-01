"""Yerel sahte Discord: gateway ve REST, testlerin kullandığı kadarıyla. Gerçek kurallar burada zorlanır (ad, uzunluk, allowed_mentions, intents, 429).
Tarayıcı denemesi için: python -m tests.fake_discord <scord portu> <sahte port>   (SCORD'u buna bağlı açar; /_/… uçları Discord tarafını oynatır)"""
import asyncio
import json
import socket
import sys
import threading
import time

import uvicorn
from fastapi import FastAPI, Request, WebSocket, WebSocketDisconnect
from fastapi.responses import JSONResponse, Response

TOKEN, APP, BOT, GUILD = "gizli.bot.anahtari", "900000000000000001", "900000000000000002", "800000000000000001"
ADA, CAN = "700000000000000001", "700000000000000002"
GENEL, DUYURU, OZEL = "600000000000000001", "600000000000000002", "600000000000000003"
PNG = bytes.fromhex("89504e470d0a1a0a0000000d49484452000000010000000108060000001f15c4890000000d49444154789c6360606060000000050001a5f645400000000049454e44ae426082")


class Fake:
    def __init__(self, port=0):
        self.sock = socket.create_server(("127.0.0.1", port))
        self.port = self.sock.getsockname()[1]
        self.url = f"http://127.0.0.1:{self.port}"
        self.last, self.messages, self.hooks, self.calls, self.replies = 0, {}, {}, [], {}
        self.commands, self.sockets, self.log, self.seq, self.session = [], [], [], 0, "s1"
        self.content_intent, self.token, self.can_hook = True, TOKEN, True
        self.limited, self.swallow, self.down = 0, 0, False  # sıradaki n istek: 429 | yapılır ama 500 döner; down: hepsi 503
        self.identifies = self.resumes = self.beats = 0
        self.threads = []
        self.app = self._app()
        self.server = uvicorn.Server(uvicorn.Config(self.app, log_level="error", ws="websockets-sansio"))

    def start(self):
        threading.Thread(target=lambda: self.server.run(sockets=[self.sock]), daemon=True).start()
        while not self.server.started:
            time.sleep(.02)
        return self

    def stop(self):
        self.server.should_exit = self.server.force_exit = True

    # ── Veri ──
    def id(self, ago_ms=0):
        value = (int(time.time() * 1000) - ago_ms - 1_420_070_400_000) << 22
        self.last = value if ago_ms else max(value, self.last + 1)
        return str(self.last)

    def user(self, uid):
        return {ADA: {"id": ADA, "username": "ada_d", "global_name": "Ada Discord", "avatar": "0123456789abcdef0123456789abcdef"}, CAN: {"id": CAN, "username": "can", "global_name": None, "avatar": None},
                BOT: {"id": BOT, "username": "kopru", "bot": True, "avatar": None}}[uid]

    def guild(self):
        over = lambda **k: [{"id": GUILD, "type": 0, "allow": "0", "deny": "0", **k}]  # noqa: E731
        return {"id": GUILD, "name": "Oyun Gecesi", "owner_id": ADA, "roles": [{"id": GUILD, "name": "@everyone", "permissions": str(1 << 10 | 1 << 11)}, {"id": "500", "name": "Kaptan", "permissions": "0"}],
                "channels": [{"id": "590", "type": 4, "name": "Sohbet", "position": 0}, {"id": GENEL, "type": 0, "name": "genel-sohbet", "position": 0, "parent_id": "590", "topic": "Hoş geldin"},
                             {"id": DUYURU, "type": 5, "name": "duyurular", "position": 1, "parent_id": "590"}, {"id": OZEL, "type": 0, "name": "gizli-yönetim", "position": 2, "parent_id": "590", "permission_overwrites": over(deny=str(1 << 10))},
                             {"id": "610", "type": 2, "name": "Lobi", "position": 0, "parent_id": "590"},
                             {"id": "620", "type": 0, "name": "___hidden___", "flags": 1 << 17, "position": 3}],
                "emojis": [{"id": "400", "name": "kopus", "animated": False}], "threads": self.threads}

    def emit(self, t, d):
        self.seq += 1
        item = {"op": 0, "t": t, "s": self.seq, "d": d}
        self.log.append(item)
        for q in self.sockets:
            q.put_nowait(item)

    def say(self, content="", author=ADA, channel=GENEL, ago=0, quiet=False, **more):
        m = {"id": self.id(ago), "channel_id": channel, "type": 0, "content": content, "author": self.user(author) if isinstance(author, str) else author, "attachments": [], "embeds": [], "mentions": [], "edited_timestamp": None, **more}
        self.messages[m["id"]] = m
        if not quiet:
            self.emit("MESSAGE_CREATE", m | {"guild_id": GUILD, "member": {"nick": None, "roles": []}})
        return m

    def edit(self, mid, content, quiet=False):
        self.messages[mid] |= {"content": content, "edited_timestamp": time.strftime("%Y-%m-%dT%H:%M:%S.", time.gmtime()) + f"{int(time.time() * 1000) % 1000:03d}000+00:00"}
        if not quiet:
            self.emit("MESSAGE_UPDATE", self.messages[mid] | {"guild_id": GUILD})

    def delete(self, mid, quiet=False):
        m = self.messages.pop(mid)
        if not quiet:
            self.emit("MESSAGE_DELETE", {"id": mid, "channel_id": m["channel_id"], "guild_id": GUILD})

    def react(self, mid, emoji, user=ADA, add=True):
        self.emit("MESSAGE_REACTION_ADD" if add else "MESSAGE_REACTION_REMOVE", {"message_id": mid, "channel_id": self.messages[mid]["channel_id"], "guild_id": GUILD, "user_id": user, "emoji": {"id": None, "name": emoji}})

    def slash(self, value, user=ADA, channel=GENEL, perms=1 << 4, app=(1 << 10 | 1 << 16 | 1 << 6 | 1 << 29), kind=0):
        tok = f"etkilesim{len(self.replies) + 1}"
        self.replies[tok] = None
        self.emit("INTERACTION_CREATE", {"id": self.id(), "token": tok, "type": 2, "guild_id": GUILD, "channel_id": channel, "channel": {"id": channel, "name": next((c["name"] for c in self.guild()["channels"] if c["id"] == channel), "konu"), "type": kind},
                  "member": {"user": self.user(user), "permissions": str(perms)}, "app_permissions": str(app), "data": {"name": "scord", "options": [{"name": "kod", "type": 3, "value": value}]}})
        return tok

    def drop(self, code=None):
        """Bağlantıyı koparır; code: op 7 ya da 9 gönderir."""
        for q in list(self.sockets):
            q.put_nowait({"op": code, "d": False} if code else None)

    def in_channel(self, channel=GENEL):
        return [m for m in self.messages.values() if m["channel_id"] == channel]

    def hooked(self):
        return [m for m in self.messages.values() if m.get("webhook_id")]

    # ── Uçlar ──
    def _app(self):
        app = FastAPI()

        def no(status, code=0, **more):
            return JSONResponse({"message": "no", "code": code, **more}, status)

        @app.middleware("http")
        async def gate(request: Request, call_next):
            path = request.url.path
            if path.startswith("/_/") or path.startswith("/cdn/"):
                return await call_next(request)
            self.calls.append((request.method, path))
            assert request.headers["user-agent"].startswith("DiscordBot ("), request.headers["user-agent"]
            if self.down:
                return no(503)
            hook = path.startswith(("/webhooks/", "/interactions/"))
            if hook and "authorization" in request.headers:
                return no(400)
            if not hook and request.headers.get("authorization") != f"Bot {self.token}":
                return no(401)
            if self.limited:
                self.limited -= 1
                return JSONResponse({"message": "slow", "retry_after": .2, "global": False}, 429, {"Retry-After": "1"})
            r = await call_next(request)
            if self.swallow and request.method == "POST" and hook:
                self.swallow -= 1
                return no(500)
            return r

        @app.get("/gateway/bot")
        async def gateway_bot():
            return {"url": f"ws://127.0.0.1:{self.port}", "shards": 1, "session_start_limit": {"total": 1000, "remaining": 999, "reset_after": 0, "max_concurrency": 1}}

        @app.get("/applications/{a}/commands")
        async def commands(a):
            return self.commands

        @app.post("/applications/{a}/commands")
        async def command(a, r: Request):
            self.commands.append(await r.json())
            return self.commands[-1]

        @app.post("/channels/{c}/webhooks")
        async def new_hook(c, r: Request):
            if not self.can_hook:
                return no(403, 50013)
            h = {"id": self.id(), "token": "w" * 68 + str(len(self.hooks)), "channel_id": c, "name": (await r.json())["name"]}
            self.hooks[h["id"]] = h
            return h

        @app.get("/channels/{c}/messages")
        async def listing(c, limit: int = 50):
            return sorted((m for m in self.messages.values() if m["channel_id"] == c), key=lambda m: -int(m["id"]))[:limit]

        @app.get("/channels/{c}/messages/{m}")
        async def single(c, m):
            return self.messages.get(m) or no(404, 10008)

        @app.api_route("/channels/{c}/messages/{m}/reactions/{emoji}/@me", methods=["PUT", "DELETE"])
        async def mark(c, m, emoji, r: Request):
            if m not in self.messages:
                return no(404, 10008)
            self.react(m, emoji, BOT, r.method == "PUT")
            return Response(status_code=204)

        def find(h, tok):
            return self.hooks.get(h) if self.hooks.get(h, {}).get("token") == tok else None

        def valid(b):
            return b.get("allowed_mentions") == {"parse": []} and 0 < len(b.get("content", "")) <= 2000

        @app.post("/webhooks/{h}/{tok}")
        async def execute(h, tok, r: Request, thread_id: str | None = None):
            hook, b = find(h, tok), await r.json()
            if not hook:
                return no(404, 10015)
            name = b.get("username", hook["name"])
            if not valid(b) or not 1 <= len(name) <= 80 or "discord" in name.lower() or "clyde" in name.lower():
                return no(400, 50035)
            return self.say(b["content"], {"id": h, "username": name, "avatar": None, "bot": True}, thread_id or hook["channel_id"], webhook_id=h, avatar_url=b.get("avatar_url"))

        @app.patch("/webhooks/{h}/{tok}/messages/{m}")
        async def rewrite(h, tok, m, r: Request):
            b = await r.json()
            if m == "@original":
                self.replies[tok] = b["content"]
                return {}
            if not find(h, tok):
                return no(404, 10015)
            if m not in self.messages:
                return no(404, 10008)
            if not valid(b):
                return no(400, 50035)
            self.edit(m, b["content"])
            return self.messages[m]

        @app.delete("/webhooks/{h}/{tok}/messages/{m}")
        async def erase(h, tok, m):
            if not find(h, tok) or m not in self.messages:
                return no(404, 10008)
            self.delete(m)
            return Response(status_code=204)

        @app.delete("/webhooks/{h}/{tok}")
        async def drop_hook(h, tok):
            self.hooks.pop(h, None)
            return Response(status_code=204)

        @app.post("/interactions/{i}/{tok}/callback")
        async def callback(i, tok, r: Request):
            assert (await r.json())["type"] == 5
            return Response(status_code=204)

        @app.get("/cdn/{rest:path}")
        async def cdn(rest):
            return Response(PNG, media_type="image/png")

        @app.post("/_/{fn}")
        async def act(fn, r: Request):
            got = getattr(self, fn)(**await r.json())
            return got if isinstance(got, (dict, list)) else {"value": got}

        @app.get("/_/state")
        async def state():
            return {"messages": list(self.messages.values()), "replies": self.replies, "hooks": len(self.hooks), "sockets": len(self.sockets)}

        @app.websocket("/")
        async def gateway(ws: WebSocket):
            assert ws.query_params["v"] == "10" and ws.query_params["encoding"] == "json"
            await ws.accept()
            await ws.send_json({"op": 10, "d": {"heartbeat_interval": 400}})
            hello = json.loads(await ws.receive_text())
            while hello["op"] == 1:
                hello = json.loads(await ws.receive_text())
            d, q = hello["d"], asyncio.Queue()
            if d["token"] != self.token:
                return await ws.close(4004)
            if hello["op"] == 2:
                self.identifies += 1
                if d["intents"] & 1 << 15 and not self.content_intent:
                    return await ws.close(4014)
                self.session = f"s{self.identifies}"
                self.log.clear()
                self.sockets.append(q)
                self.emit("READY", {"session_id": self.session, "resume_gateway_url": f"ws://127.0.0.1:{self.port}", "application": {"id": APP}, "user": self.user(BOT), "guilds": [{"id": GUILD, "unavailable": True}]})
                self.emit("GUILD_CREATE", self.guild())
            elif d["session_id"] != self.session:
                await ws.send_json({"op": 9, "d": False})
                return await ws.close(4000)
            else:
                self.resumes += 1
                for item in [x for x in self.log if x["s"] > d["seq"]]:
                    q.put_nowait(item)
                self.sockets.append(q)
                self.emit("RESUMED", {})

            async def write():
                while (item := await q.get()) is not None:
                    await ws.send_json(item)
                await ws.close(4000)
            w = asyncio.create_task(write())
            try:
                while True:
                    m = json.loads(await ws.receive_text())
                    if m["op"] == 1:
                        self.beats += 1
                        await ws.send_json({"op": 11})
            except (WebSocketDisconnect, RuntimeError):
                pass
            finally:
                w.cancel()
                self.sockets.remove(q)
        return app


def attach(bridge, fake):
    """Köprüyü gerçek Discord yerine buna bağlar."""
    bridge.API, bridge.CDN, bridge.FILES = fake.url, f"{fake.url}/cdn", (f"{fake.url}/cdn/",)


if __name__ == "__main__":
    import os
    os.environ["SCORD_DISCORD_TOKEN"] = TOKEN
    from scord import bridge
    attach(bridge, Fake(int(sys.argv[2])).start())
    uvicorn.run("server:app", port=int(sys.argv[1]), log_level="warning")
