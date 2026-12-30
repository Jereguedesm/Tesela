// Arma el HTML único: node build.mjs  -> tesela.html
import { readFileSync, writeFileSync } from 'node:fs';
const dir = new URL('.', import.meta.url).pathname;
const r = p => readFileSync(dir + p, 'utf8');
const VERSION = '8.2.1';
const js = s => s.replace(/<\/script/gi, '<\\/script').replace(/<!--/g, '<\\!--');
let html = r('src/app.html');
const parts = {
  '/*__CSS__*/': r('src/app.css'),
  '/*__SORTABLE__*/': '/* SortableJS 1.15.7 — MIT (c) All contributors to SortableJS */\n' + js(r('vendor/Sortable.min.js')),
  '/*__EDITORLIB__*/': '/* TipTap 3 + tiptap-markdown + markdown-it + ProseMirror — MIT (ver avisos al final) */\n' + js(r('vendor/editor-lib.min.js')),
  '/*__CORE__*/': js(r('src/core.js') + '\n' + r('src/versions.js') + '\n' + r('src/export.js') + '\n' + r('src/graph.js') + '\n' + r('src/timeline.js') + '\n' + r('src/epub.js') + '\n' + r('src/dict.js') + '\n' + r('src/review.js') + '\n' + r('src/importer.js') + '\n' + r('src/drive.js')),
  '/*__APP__*/': js(r('src/app.js') + '\n' + r('src/ui-versions.js') + '\n' + r('src/ui-export.js') + '\n' + r('src/ui-graph.js') + '\n' + r('src/ui-timeline.js') + '\n' + r('src/ui-reader.js') + '\n' + r('src/ui-dict.js') + '\n' + r('src/ui-search.js') + '\n' + r('src/ui-import.js') + '\n' + r('src/ui-backup.js') + '\n' + r('src/ui-review.js') + '\n' + r('src/ui-focus.js') + '\n' + r('src/ui-portable.js') + '\n' + r('src/ui-drive.js')),
  '/*__FREQES__*/': readFileSync(dir + 'dic/tesela-freq-es.txt.gz').toString('base64'),
  '/*__FREQEN__*/': readFileSync(dir + 'dic/tesela-freq-en.txt.gz').toString('base64'),
};
for (const [k, v] of Object.entries(parts)) { const i = html.indexOf(k); if (i < 0) throw new Error('falta ' + k); html = html.slice(0, i) + v + html.slice(i + k.length); }
html = html.split('__VERSION__').join(VERSION);
writeFileSync(dir + 'tesela.html', html);
writeFileSync(dir + 'sw.js', r('src/sw.js').split('__VERSION__').join(VERSION)); // service worker (solo se usa servido por https)
console.log('ok', html.length, 'bytes');
