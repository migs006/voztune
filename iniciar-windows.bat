@echo off
REM Abre o VozTune num servidor local (precisa do Python instalado).
REM Se nao tiver Python, basta abrir o index.html no Chrome ou Edge.
cd /d "%~dp0"
start "" http://localhost:8000/index.html
python -m http.server 8000
