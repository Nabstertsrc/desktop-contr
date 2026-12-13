import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { Resvg } from '@resvg/resvg-js';

const svg = readFileSync(join('brand', 'logo.svg'), 'utf8');

function render(size, outPath) {
  mkdirSync(dirname(outPath), { recursive: true });
  const resvg = new Resvg(svg, { fitTo: { mode: 'width', value: size } });
  const png = resvg.render().asPng();
  writeFileSync(outPath, png);
  console.log(`wrote ${outPath} (${png.length} bytes)`);
}

render(512, join('apps', 'agent', 'build', 'icon.png'));
render(512, join('apps', 'web', 'public', 'icons', 'icon-512.png'));
render(192, join('apps', 'web', 'public', 'icons', 'icon-192.png'));
render(32, join('apps', 'web', 'public', 'favicon.png'));
