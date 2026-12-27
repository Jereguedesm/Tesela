// Pruebas en un Chrome real con pantalla de teléfono (táctil, sin acceso a carpetas).
// Uso: node tests/mobile.mjs /ruta/a/node_modules   (necesita puppeteer-core y @sparticuz/chromium)
// Sirve la carpeta del repo por http://127.0.0.1 para probar también el service worker y el manifest.
import { createRequire } from 'node:module';
import { createServer } from 'node:http';
import { readFile, mkdir, writeFile } from 'node:fs/promises';
import { extname, join, normalize } from 'node:path';
const mods = process.argv[2] || '/tmp/deps2/node_modules';
const require = createRequire(mods + '/');
const chromium = (await import(require.resolve('@sparticuz/chromium'))).default;
const puppeteer = (await import(require.resolve('puppeteer-core'))).default;
const root = new URL('..', import.meta.url).pathname;
const shots = process.env.SHOTS || '';
const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.webmanifest': 'application/manifest+json', '.png': 'image/png', '.gz': 'application/gzip', '.json': 'application/json' };
const server = createServer(async (req, res) => {
  try {
    const path = normalize(decodeURIComponent(new URL(req.url, 'http://x').pathname)).replace(/^(\.\.[/\\])+/, '');
    const file = join(root, path.endsWith('/') ? path + 'index.html' : path);
    const body = await readFile(file);
    res.writeHead(200, { 'Content-Type': TYPES[extname(file)] || 'application/octet-stream' }); res.end(body);
  } catch (_) { res.writeHead(404); res.end('no'); }
});
await new Promise(r => server.listen(0, '127.0.0.1', r));
const base = 'http://127.0.0.1:' + server.address().port + '/';
const sleep = ms => new Promise(r => setTimeout(r, ms));
let pass = 0, fail = 0; const errors = [];
const ok = (c, m) => { if (c) pass++; else { fail++; console.log('  FALLA:', m); } };
const PHONE = { viewport: { width: 393, height: 851, deviceScaleFactor: 2, isMobile: true, hasTouch: true }, userAgent: 'Mozilla/5.0 (Linux; Android 14; Pixel 7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Mobile Safari/537.36' };

const browser = await puppeteer.launch({ executablePath: await chromium.executablePath(), args: chromium.args, headless: true });
try {
  const p = await browser.newPage();
  await p.emulate(PHONE);
  await p.evaluateOnNewDocument(() => { delete window.showDirectoryPicker; delete window.showSaveFilePicker; });
  p.on('pageerror', e => errors.push(e.message));
  const shot = async n => { if (shots) { await mkdir(shots, { recursive: true }); await p.screenshot({ path: join(shots, n + '.png') }); } };
  const noOverflow = () => p.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1);
  const cdp = await p.createCDPSession();
  const touch = (type, pts) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: pts });
  async function pinch(sel, horizontal) {
    const c = await p.evaluate(s => { const r = document.querySelector(s).getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2 }; }, sel);
    const pts = d => [{ x: c.x - d, y: c.y, id: 1 }, { x: c.x + d, y: c.y, id: 2 }];
    await touch('touchStart', pts(30));
    for (let i = 1; i <= 6; i++) { await touch('touchMove', pts(30 + i * 12)); await sleep(16); }
    await touch('touchEnd', []); await sleep(150);
  }

  console.log('1. Inicio en el teléfono');
  await p.goto(base + 'tesela.html'); await sleep(600);
  ok(await p.$eval('#unsupported', e => !e.hidden), 'aviso: se guarda en el navegador');
  ok(await p.$eval('#btnOpen', e => e.hidden), 'sin «Abrir una carpeta…» (no hay carpetas)');
  ok(await p.$eval('#btnNew', e => e.textContent.trim()) === 'Empezar un proyecto nuevo…', 'botón «Empezar un proyecto nuevo…»');
  ok(await noOverflow(), 'inicio sin desborde horizontal');
  await shot('01-inicio');

  console.log('2. Proyecto en el navegador');
  await p.tap('#btnNew'); await sleep(200);
  await p.type('#npTitle', 'Cuento del tren'); await p.tap('#npOk'); await sleep(700);
  ok(await p.evaluate(() => EN.app.S.browser && !EN.app.S.fsa && EN.app.S.project.title === 'Cuento del tren'), 'proyecto creado en el navegador');
  ok(await p.evaluate(() => !EN.ui.sidebarShown()), 'el índice arranca oculto en pantalla angosta');
  await p.tap('#editorMount .ProseMirror'); await sleep(100);
  await p.keyboard.type('El tren salió tarde -- como siempre.');
  await sleep(500);
  await p.evaluate(() => EN.ui.flushAll()); await sleep(300);
  ok(await p.evaluate(() => EN.ui.textOf(EN.app.S.current)) === 'El tren salió tarde — como siempre.', 'se escribe con el teclado (y -- da raya)');
  ok(await noOverflow(), 'editor sin desborde horizontal');
  ok(await p.$eval('#viewSelect', e => getComputedStyle(e).display !== 'none') && await p.$eval('#topbar .views', e => getComputedStyle(e).display === 'none'), 'selector de vista compacto');
  const tb = await p.$eval('#topbar', e => e.getBoundingClientRect().height);
  ok(tb < 60, 'barra superior en una sola fila (' + Math.round(tb) + ' px)');
  await shot('02-editor');
  await p.reload(); await sleep(700);
  ok(await p.$$eval('#browserGrid .recent-card', l => l.length) === 1 && await p.$eval('#browserGrid .rc-title', e => e.textContent) === 'Cuento del tren', 'tarjeta del proyecto en el inicio');
  await p.tap('#browserGrid .recent-card'); await sleep(700);
  ok(await p.evaluate(() => EN.ui.textOf(EN.app.S.current)) === 'El tren salió tarde — como siempre.', 'el texto sigue ahí después de recargar');

  console.log('3. Índice, menú y vistas');
  await p.tap('#btnSidebar'); await sleep(250);
  ok(await p.$eval('#sidebar', e => e.getBoundingClientRect().width > 200), 'índice deslizable');
  await p.tap('#btnAddBlock'); await sleep(300);
  await p.keyboard.type('Segundo bloque.'); await sleep(400);
  if (!(await p.evaluate(() => EN.ui.sidebarShown()))) { await p.tap('#btnSidebar'); await sleep(250); }
  const before = await p.evaluate(() => EN.Model.orderedBlockIds(EN.app.S.project));
  const it = await p.$$eval('#outline .block', l => l.map(li => { const r = li.getBoundingClientRect(); return { x: r.left + 70, y: r.top + r.height / 2 }; }));
  await touch('touchStart', [{ x: it[0].x, y: it[0].y, id: 1 }]); await sleep(450);
  for (let i = 1; i <= 12; i++) { await touch('touchMove', [{ x: it[0].x, y: it[0].y + i * (it[1].y - it[0].y) * 1.5 / 12, id: 1 }]); await sleep(25); }
  await touch('touchEnd', []); await sleep(400);
  const after = await p.evaluate(() => EN.Model.orderedBlockIds(EN.app.S.project));
  ok(after[0] === before[1] && after[1] === before[0], 'arrastre táctil (mantener apretado y mover) reordena los bloques');
  await shot('03-indice');
  await p.touchscreen.tap(375, 400); await sleep(250);
  ok(await p.evaluate(() => !EN.ui.sidebarShown()), 'tocar la hoja cierra el índice');
  ok(await p.evaluate(() => JSON.parse(localStorage.getItem('editorNovelas.prefs.v1')).sidebar !== false), 'no cambia la preferencia de escritorio');
  await p.tap('#btnMore'); await sleep(200);
  ok(await p.$$eval('#moreMenu button', l => l.length) >= 8, 'menú «⋯» con Leer, Versiones, Exportar, Papelera, Aa, Ayuda, Inicio y .zip');
  await shot('04-menu');
  await p.tap('#moreMenu [data-id="btnSettings"]'); await sleep(250);
  ok(await p.$eval('#modal', e => e.getBoundingClientRect().width > 360) && await p.$('#sDash'), 'Hoja y tipografía desde el menú, a lo ancho');
  await p.evaluate(() => EN.ui.closeModal());
  await p.select('#viewSelect', 'mapa'); await sleep(1300);
  ok(await p.$eval('#gCanvas', e => e.getBoundingClientRect().width > 360), 'Mapa a todo el ancho');
  const k0 = await p.evaluate(() => EN.ui.graph.state.k); await pinch('#gCanvas');
  ok(await p.evaluate(() => EN.ui.graph.state.k) > k0 * 1.3, 'Mapa: pellizco para acercar');
  ok(await noOverflow(), 'Mapa sin desborde');
  await shot('05-mapa');
  await p.select('#viewSelect', 'tiempo'); await sleep(900);
  ok(await p.$eval('#tlCanvas', e => e.getBoundingClientRect().width > 360), 'Tiempo a todo el ancho');
  const t0 = await p.evaluate(() => EN.ui.timeline.state.k); await pinch('#tlCanvas');
  ok(await p.evaluate(() => EN.ui.timeline.state.k) > t0 * 1.3, 'Tiempo: pellizco para acercar');
  await shot('06-tiempo');
  await p.select('#viewSelect', 'compiled'); await sleep(500);
  ok(await p.$eval('#compiled', e => e.textContent.includes('El tren salió tarde')) && await noOverflow(), 'Texto final');
  await p.select('#viewSelect', 'editor'); await sleep(300);

  console.log('4. Paneles, lector y foco');
  await p.tap('#tbDict'); await sleep(400);
  ok(await p.$eval('#dictPanel', e => !e.hidden && e.getBoundingClientRect().width > 380) && await p.$('#dictPanel .dict-web'), 'diccionario a lo ancho, con «Descargar del sitio»');
  await p.tap('#dictPanel .dict-web'); await sleep(2500);
  ok(await p.evaluate(() => EN.Dict.has('es') && EN.Dict.has('en')), 'diccionarios descargados del sitio e instalados');
  await shot('07-diccionario');
  await p.evaluate(() => EN.ui.dict.close());
  await p.tap('#btnSearch'); await sleep(250);
  ok(await p.$eval('#searchPanel', e => !e.hidden && e.getBoundingClientRect().width > 380), 'buscar a lo ancho');
  await p.evaluate(() => EN.ui.search.close());
  await p.evaluate(() => { window.speechSynthesis && speechSynthesis.cancel(); document.querySelector('#btnRead').click(); }); await sleep(250);
  ok(await p.$eval('#reader', e => !e.hidden && e.getBoundingClientRect().right <= window.innerWidth + 1), 'lector dentro de la pantalla');
  await p.evaluate(() => EN.ui.reader && EN.ui.reader.close && EN.ui.reader.close());
  await p.tap('#tbFocus'); await sleep(300);
  ok(await p.evaluate(() => document.body.classList.contains('focus-mode')) && await p.$eval('#topbar', e => getComputedStyle(e).display === 'none'), 'modo foco: solo la hoja');
  await shot('08-foco');
  await p.evaluate(() => EN.ui.focus.exit()); await sleep(200);

  console.log('5. Pasar el proyecto entre equipos (.zip)');
  const z = await p.evaluate(async () => { const r = await EN.ui.portable.projectZip(); return { n: r.count, name: r.name, b64: btoa(String.fromCharCode(...r.bytes)) }; });
  ok(z.n >= 4 && z.name === 'Cuento del tren.zip', 'exporta el proyecto completo como .zip (' + z.n + ' archivos)');
  await p.evaluate(() => EN.app.closeProject()); await sleep(400);
  await p.evaluate(async b64 => { const s = atob(b64); const u = new Uint8Array(s.length); for (let i = 0; i < s.length; i++) u[i] = s.charCodeAt(i); await EN.ui.portable.importZipBytes(u, 'browser'); }, z.b64); await sleep(600);
  ok(await p.evaluate(() => EN.app.S.browser && EN.app.S.project.title === 'Cuento del tren' && EN.Model.orderedBlockIds(EN.app.S.project).length === 2), 'importa el .zip como proyecto nuevo del navegador');
  await p.evaluate(() => EN.app.closeProject()); await sleep(400);
  ok(await p.$$eval('#browserGrid .recent-card', l => l.length) === 2, 'los dos proyectos en el inicio');
  await shot('09-inicio-proyectos');

  console.log('6. Instalable como app');
  const reg = await p.evaluate(async () => { const r = await navigator.serviceWorker.getRegistration(); return !!r; });
  ok(reg, 'service worker registrado');
  const man = await cdp.send('Page.getAppManifest');
  ok(man.data && JSON.parse(man.data).name === 'Tesela' && !man.errors.length, 'manifest válido');
  await p.goto(base); await sleep(600);
  ok(p.url().endsWith('/tesela.html'), 'la raíz del sitio abre Tesela');

  console.log('7. Escritorio sin cambios');
  const d = await browser.newPage();
  await d.setViewport({ width: 1366, height: 800 });
  d.on('pageerror', e => errors.push(e.message));
  await d.goto(base + 'tesela.html'); await sleep(500);
  await d.evaluate(() => EN.app.openDemo()); await sleep(500);
  ok(await d.$eval('#topbar .views', e => getComputedStyle(e).display !== 'none') && await d.$eval('#viewSelect', e => getComputedStyle(e).display === 'none') && await d.$eval('#btnMore', e => getComputedStyle(e).display === 'none'), 'en escritorio: botones de vista, sin menú «⋯»');
  ok(await d.$eval('#btnExport', e => getComputedStyle(e).display !== 'none') && await d.$eval('#sidebar', e => e.getBoundingClientRect().width > 200), 'en escritorio: barra completa e índice fijo');
  if (shots) await d.screenshot({ path: join(shots, '10-escritorio.png') });
} finally {
  await browser.close(); server.close();
}
const rel = errors.filter(e => !/ServiceWorker|manifest/i.test(e));
if (rel.length) { console.log('Errores de la página:'); rel.forEach(e => console.log('  ' + e)); }
console.log(`\n${pass} pruebas OK, ${fail} fallas, ${rel.length} errores`);
process.exit(fail || rel.length ? 1 : 0);
