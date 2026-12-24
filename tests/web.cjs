/* Partes comuns dos testes no navegador: servidor estático da raiz e contagem de resultados. */
'use strict';
const http = require('http');
const fs = require('fs');
const path = require('path');

const ROOT = path.join(__dirname, '..');
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.wasm': 'application/wasm', '.css': 'text/css', '.svg': 'image/svg+xml', '.wav': 'audio/wav' };

function serve() {
  const srv = http.createServer((req, res) => {
    const u = decodeURIComponent(req.url.split('?')[0]);
    const f = path.normalize(path.join(ROOT, u === '/' ? 'index.html' : u));
    const rel = path.relative(ROOT, f);
    if (rel.startsWith('..') || path.isAbsolute(rel) || !fs.existsSync(f) || fs.statSync(f).isDirectory()) { res.writeHead(404); res.end(); return; }
    res.writeHead(200, { 'Content-Type': TYPES[path.extname(f)] || 'application/octet-stream', ...(process.env.COI ? { 'Cross-Origin-Opener-Policy': 'same-origin', 'Cross-Origin-Embedder-Policy': 'require-corp' } : {}) });   // COI=1: como a página fica com o sw.js
    fs.createReadStream(f).pipe(res);
  });
  return new Promise((r) => srv.listen(0, () => r(srv)));
}

function checker() {
  const c = { oks: 0, fails: 0 };
  c.check = (name, cond, detail) => {
    if (cond) { c.oks++; console.log(`  ok   ${name}${detail ? '  (' + detail + ')' : ''}`); }
    else { c.fails++; console.log(`  FAIL ${name}${detail ? '  (' + detail + ')' : ''}`); }
  };
  return c;
}

module.exports = { ROOT, serve, checker };
