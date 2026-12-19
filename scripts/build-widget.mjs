import fs from 'node:fs/promises';
import path from 'node:path';
import { build } from 'esbuild';

const root = process.cwd();
await fs.mkdir(path.join(root, 'public', 'fonts'), { recursive: true });
await build({
  entryPoints: [path.join(root, 'widget/src/widget.js')],
  bundle: true,
  format: 'iife',
  target: ['es2020'],
  minify: true,
  legalComments: 'none',
  loader: { '.css': 'text' },
  outfile: path.join(root, 'public', 'widget.js'),
  logLevel: 'info'
});
for (const [source, target] of [
  ['inter-latin-wght-normal.woff2', 'inter-latin.woff2'],
  ['inter-vietnamese-wght-normal.woff2', 'inter-vietnamese.woff2']
]) {
  await fs.copyFile(path.join(root, 'node_modules/@fontsource-variable/inter/files', source), path.join(root, 'public/fonts', target));
}
const size = (await fs.stat(path.join(root, 'public/widget.js'))).size;
console.log(`widget.js: ${(size / 1024).toFixed(1)} KB`);
