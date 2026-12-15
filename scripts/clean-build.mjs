// Apaga o build anterior (assets/) antes de gerar outro. Não mexe em mais nada.
import { rmSync } from 'node:fs';
rmSync(new URL('../assets', import.meta.url), { recursive: true, force: true });
