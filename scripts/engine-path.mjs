/*
 * Resolve o arquivo do motor (js/…) pedido ao servidor de desenvolvimento.
 * Devolve o caminho só se ele ficar DENTRO da pasta js/ (inclusive depois de seguir
 * links simbólicos); qualquer outra coisa (`..`, pastas com nome parecido como
 * js-old/, caminho absoluto) devolve null e o pedido segue para o Vite.
 */
import { existsSync, realpathSync, statSync } from 'node:fs';
import { isAbsolute, join, relative, sep } from 'node:path';

const inside = (base, file) => {
  const rel = relative(base, file);
  return rel !== '' && rel !== '..' && !rel.startsWith('..' + sep) && !isAbsolute(rel);
};

/** @param {string} root raiz do repositório  @param {string} url req.url (com ou sem ?query) */
export function engineFile(root, url) {
  const path = (url || '').split('?')[0].split('#')[0];
  if (!path.startsWith('/js/') || path.includes('\0')) return null;
  const base = join(root, 'js');
  const file = join(root, path);
  if (!inside(base, file) || !existsSync(file)) return null;
  let real;
  try {
    real = realpathSync(file);
    if (!inside(realpathSync(base), real) || !statSync(real).isFile()) return null;
  } catch (e) {
    console.warn('[voztune] não consegui verificar', path, e);
    return null;
  }
  return real;
}
