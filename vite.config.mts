import { defineConfig, type Plugin } from 'vite';
import react from '@vitejs/plugin-react';
import { createReadStream, existsSync, readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { resolve, join } from 'node:path';
import { engineFile } from './scripts/engine-path.mjs';

/*
 * O código-fonte da interface fica em studio/. O build sai na raiz do
 * repositório (index.html + assets/), que é o que o GitHub Pages publica.
 * O motor de áudio (js/*.js) é carregado como scripts comuns e não passa
 * pelo bundler; em desenvolvimento este plugin serve essa pasta.
 */
const ROOT = __dirname;

function serveEngine(): Plugin {
  return {
    name: 'youtune-engine',
    configureServer(server) {
      server.middlewares.use((req, res, next) => {
        const file = engineFile(ROOT, req.url || '');
        if (!file) return next();
        res.setHeader('Content-Type', file.endsWith('.wasm') ? 'application/wasm' : 'text/javascript; charset=utf-8');
        createReadStream(file).pipe(res);
      });
    },
  };
}

/*
 * Os scripts do motor têm sempre o mesmo endereço; sem isso o navegador pode usar
 * uma cópia antiga deles junto com a interface nova (controles novos aparecem como
 * "NaN" e o efeito não funciona). No build, cada um ganha ?v=<hash do conteúdo>.
 */
function versionEngine(): Plugin {
  return {
    name: 'youtune-engine-version',
    apply: 'build',
    transformIndexHtml(html) {
      return html.replace(/(<script src="\.\/(js\/[^"?]+\.js))"/g, (m, head: string, rel: string) => {
        const file = join(ROOT, rel);
        if (!existsSync(file)) return m;
        const v = createHash('sha256').update(readFileSync(file)).digest('hex').slice(0, 10);
        return `${head}?v=${v}"`;
      });
    },
  };
}

/** O gerador de MP3 só é baixado ao exportar (lib/mp3.ts); a versão no endereço segue a regra acima. */
const LAME = 'js/vendor/lame.min.js';
const lameUrl = `./${LAME}?v=${createHash('sha256').update(readFileSync(join(ROOT, LAME))).digest('hex').slice(0, 10)}`;

export default defineConfig({
  define: { __LAME_URL__: JSON.stringify(lameUrl) },
  root: resolve(ROOT, 'studio'),
  base: './',
  publicDir: false,
  plugins: [react(), serveEngine(), versionEngine()],
  worker: { format: 'es' },
  build: {
    outDir: ROOT,
    emptyOutDir: false,
    assetsDir: 'assets',
    target: 'es2020',
    chunkSizeWarningLimit: 800,
  },
});
