/**
 * Compila el proceso de escritorio y el servidor en archivos únicos dentro de dist/.
 * Todo queda incluido en el paquete: la aplicación instalada no necesita node_modules.
 */
import { build } from 'esbuild';
import { copyFileSync, existsSync } from 'node:fs';

const comun = {
  bundle: true,
  platform: 'node',
  format: 'cjs',
  target: 'node22',
  sourcemap: false,
  legalComments: 'none',
  logLevel: 'info',
};

await build({ ...comun, entryPoints: ['electron/main.ts'], outfile: 'dist/electron/main.cjs', external: ['electron'] });
await build({ ...comun, entryPoints: ['electron/preload.ts'], outfile: 'dist/electron/preload.cjs', external: ['electron'] });
await build({ ...comun, entryPoints: ['server/standalone.ts'], outfile: 'dist/server/standalone.cjs' });

if (existsSync('build/icon.png') && existsSync('dist/web')) copyFileSync('build/icon.png', 'dist/web/icono.png');
