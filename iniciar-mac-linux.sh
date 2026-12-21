#!/bin/sh
# Abre o VozTune num servidor local (precisa do Python 3).
cd "$(dirname "$0")"
URL=http://localhost:8000/index.html
( sleep 1; (command -v open >/dev/null && open "$URL") || (command -v xdg-open >/dev/null && xdg-open "$URL") ) &
python3 -m http.server 8000 --bind 127.0.0.1
