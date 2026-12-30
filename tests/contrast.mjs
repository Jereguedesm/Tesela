// Contraste de texto (WCAG AA, 4,5:1) en botones y textos de la interfaz, en los cuatro temas, en Chrome real.
// Uso: node tests/contrast.mjs /ruta/a/node_modules
import { createRequire } from 'node:module';
import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { extname, join } from 'node:path';
const require = createRequire((process.argv[2] || '/tmp/deps2/node_modules') + '/');
const chromium = (await import(require.resolve('@sparticuz/chromium'))).default;
const puppeteer = (await import(require.resolve('puppeteer-core'))).default;
const root = new URL('..', import.meta.url).pathname;
const app = createServer(async (q, s) => { try { const p = new URL(q.url, 'http://x').pathname; const b = await readFile(join(root, p)); s.writeHead(200, { 'Content-Type': extname(p) === '.html' ? 'text/html; charset=utf-8' : 'application/octet-stream' }); s.end(b); } catch { s.writeHead(404); s.end(); } });
await new Promise(r => app.listen(0, '127.0.0.1', r));
let pass = 0, fail = 0; const ok = (c, m) => { if (c) pass++; else { fail++; console.log('  FALLA:', m); } };
const browser = await puppeteer.launch({ executablePath: await chromium.executablePath(), args: chromium.args });
try {
  const p = await browser.newPage(); await p.setViewport({ width: 1366, height: 860 });
  await p.evaluateOnNewDocument(() => { try { localStorage.setItem('tesela.drive.enabled', '1'); } catch (_) {} }); // se miden también los textos de Drive
  await p.goto('http://127.0.0.1:' + app.address().port + '/tesela.html'); await new Promise(r => setTimeout(r, 400));
  const measure = () => p.evaluate(() => {
    const parse = c => { const m = c.match(/rgba?\(([^)]+)\)/); if (!m) return [0, 0, 0, 0]; const v = m[1].split(/[ ,/]+/).filter(Boolean).map(Number); return [v[0], v[1], v[2], v.length > 3 ? v[3] : 1]; };
    const lum = ([r, g, b]) => { const f = x => { x /= 255; return x <= 0.03928 ? x / 12.92 : Math.pow((x + 0.055) / 1.055, 2.4); }; return 0.2126 * f(r) + 0.7152 * f(g) + 0.0722 * f(b); };
    const bgOf = el => { const layers = []; for (let e = el; e; e = e.parentElement) { const c = parse(getComputedStyle(e).backgroundColor); if (c[3] > 0) { layers.push(c); if (c[3] >= 1) break; } } let out = [255, 255, 255]; for (const c of layers.reverse()) out = out.map((v, i) => v * (1 - c[3]) + c[i] * c[3]); return out; };
    const res = [];
    for (const el of document.querySelectorAll('.contrast-check')) {
      if (!el.offsetParent) continue;
      const fg = parse(getComputedStyle(el).color); const bg = bgOf(el);
      const fgm = fg.slice(0, 3).map((v, i) => v * fg[3] + bg[i] * (1 - fg[3]));
      const a = lum(fgm), b = lum(bg); const ratio = (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05);
      res.push({ label: el.dataset.label, ratio: Math.round(ratio * 100) / 100 });
    }
    return res;
  });
  for (const theme of ['blanco', 'sepia', 'negro', 'gris']) {
    console.log('Tema ' + theme);
    await p.evaluate(t => { document.documentElement.dataset.theme = t; }, theme);
    // inicio
    await p.evaluate(() => { for (const [sel, l] of [['#btnNew', 'inicio: botón principal'], ['#btnOpen', 'inicio: botón'], ['#btnDemo', 'inicio: enlace discreto'], ['.sa-cap', 'inicio: título de grupo'], ['.sa-note', 'inicio: nota'], ['#recentEmpty', 'inicio: aviso vacío']]) { const e = document.querySelector(sel); if (e) { e.classList.add('contrast-check'); e.dataset.label = l; } } });
    for (const r of await measure()) ok(r.ratio >= 4.5, theme + ' · ' + r.label + ': ' + r.ratio + ':1');
    await p.evaluate(() => document.querySelectorAll('.contrast-check').forEach(e => e.classList.remove('contrast-check')));
    // diálogos
    p.evaluate(() => EN.ui.openModal('<h2 class="contrast-check" data-label="título del diálogo">Diálogo</h2><p class="contrast-check" data-label="texto del diálogo">Texto</p><p class="hint contrast-check" data-label="ayuda del diálogo">Ayuda</p><div class="modal-actions"><button class="contrast-check" data-label="botón común">Cancelar</button><button class="danger contrast-check" data-label="botón de peligro">Borrar</button><button class="primary contrast-check" data-label="botón principal">Aceptar</button><button class="primary danger contrast-check" data-label="botón principal de peligro">Subir mi versión</button></div>'));
    await new Promise(r => setTimeout(r, 150));
    for (const r of await measure()) ok(r.ratio >= 4.5, theme + ' · ' + r.label + ': ' + r.ratio + ':1');
    await p.evaluate(() => EN.ui.closeModal && EN.ui.closeModal());
    await p.evaluate(() => { const m = document.querySelector('#modal [data-close]'); if (m) m.click(); });
    await new Promise(r => setTimeout(r, 100));
  }
} finally { await browser.close(); app.close(); }
console.log('\n' + pass + ' pruebas OK, ' + fail + ' fallas');
process.exit(fail ? 1 : 0);
