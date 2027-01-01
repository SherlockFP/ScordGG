"""Local preview with an isolated data directory. No separate Python installation."""
import os
from pathlib import Path
import sys
import threading
import time

import uvicorn

root = Path(__file__).resolve().parent
os.chdir(root)
data = Path(os.environ["LOCALAPPDATA"]) / "SCORD" / "Preview"
data.mkdir(parents=True, exist_ok=True)
os.environ.update(SCORD_DATABASE_FILE=str(data / "rooms.json"), SCORD_DB=str(data / "scord.db"),
                  SCORD_UPLOADS=str(data / "uploads"), SCORD_DATABASE_URL="", SCORD_BACKUP_REPO="", SCORD_BACKUP_TOKEN="")
from scord.app import app
from starlette.middleware.trustedhost import TrustedHostMiddleware

app.add_middleware(TrustedHostMiddleware, allowed_hosts=["127.0.0.1"])
server = uvicorn.Server(uvicorn.Config(app, host="127.0.0.1", port=8765, access_log=False,
                                        proxy_headers=False, timeout_graceful_shutdown=3))
def supervise():
    while not server.started:
        time.sleep(.05)
    print("READY", flush=True)
    # Rust pencereyi kapatırsa ya da beklenmedik biçimde sonlanırsa boru kapanır.
    sys.stdin.buffer.read(1)
    server.should_exit = True


threading.Thread(target=supervise, daemon=True).start()
server.run()
