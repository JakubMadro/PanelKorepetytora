// Buduje API do jednego pliku (dist/index.js) i przygotowuje folder deploy/
// dla Azure Static Web Apps (zarządzane Functions). Zależności workspace
// (@panel/domain, @panel/contracts) i z npm są wbudowane w bundle, więc
// platforma nie musi niczego instalować.
import { build } from 'esbuild';
import { cp, mkdir, rm, writeFile } from 'node:fs/promises';

const root = new URL('..', import.meta.url).pathname;

await rm(`${root}dist`, { recursive: true, force: true });
await build({
  entryPoints: [`${root}src/index.ts`],
  outfile: `${root}dist/index.js`,
  bundle: true,
  platform: 'node',
  target: 'node22',
  format: 'esm',
  sourcemap: true,
  legalComments: 'none',
  // dostarczany przez środowisko uruchomieniowe Azure Functions
  external: ['@azure/functions-core'],
  banner: {
    js: "import { createRequire } from 'node:module'; const require = createRequire(import.meta.url);",
  },
});

const deploy = `${root}deploy`;
await rm(deploy, { recursive: true, force: true });
await mkdir(deploy, { recursive: true });
await cp(`${root}dist`, `${deploy}/dist`, { recursive: true });
await cp(`${root}host.json`, `${deploy}/host.json`);
await writeFile(
  `${deploy}/package.json`,
  JSON.stringify(
    { name: 'panel-api', private: true, type: 'module', main: 'dist/index.js' },
    null,
    2,
  ),
);
console.log('API zbudowane: dist/index.js, deploy/');
