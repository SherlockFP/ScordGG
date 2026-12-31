"""Giriş noktası: uvicorn server:app"""
import os

from scord.app import app  # noqa: F401

if __name__ == "__main__":
    import uvicorn

    uvicorn.run("server:app", host="0.0.0.0", port=int(os.environ.get("PORT", 8000)))
