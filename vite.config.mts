import { defineConfig, type Plugin } from 'vite';
import react from '@vitejs/plugin-react';
import { createReadStream, existsSync, readFileSync, statSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { resolve, join, normalize } from 'node:path';

/*
 * O código-fonte da interface fica em studio/. O build sai na raiz do
 * repositório (index.html + assets/), que é o que o GitHub Pages publica.
 * O motor de áudio (js/*.js) é carregado como scripts comuns e não passa
 * pelo bundler; em desenvolvimento este plugin serve essa pasta.
 */
const ROOT = __dirname;

function serveEngine(): Plugin {
  return {
    name: 'voztune-engine',
    configureServer(server) {
      server.middlewares.use((req, res, next) => {
        const url = (req.url || '').split('?')[0];
        if (!url.startsWith('/js/')) return next();
        const file = normalize(join(ROOT, url));
        if (!file.startsWith(join(ROOT, 'js')) || !existsSync(file) || !statSync(file).isFile()) return next();
        res.setHeader('Content-Type', 'text/javascript; charset=utf-8');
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
    name: 'voztune-engine-version',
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

export default defineConfig({
  root: resolve(ROOT, 'studio'),
  base: './',
  publicDir: false,
  plugins: [react(), serveEngine(), versionEngine()],
  build: {
    outDir: ROOT,
    emptyOutDir: false,
    assetsDir: 'assets',
    target: 'es2020',
    chunkSizeWarningLimit: 800,
  },
});
