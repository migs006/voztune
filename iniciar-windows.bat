@echo off
REM Abre o VozTune num servidor local (precisa do Python instalado).
REM Sem Python, use o site: https://migs006.github.io/voztune/
cd /d "%~dp0"
start "" http://localhost:8000/index.html
python -m http.server 8000 --bind 127.0.0.1
