@echo off
cd /d "%~dp0"
if not exist .venv python -m venv .venv
.venv\Scripts\python -m pip install -q -r requirements.txt
start "" http://localhost:8000
.venv\Scripts\python -m uvicorn server:app --host 127.0.0.1 --port 8000
pause
