// Pruebas en Chrome real: carpeta del disco (OPFS) y Google Drive con dos «PC» (dos perfiles aislados)
// contra un Drive falso servido en otro puerto (como googleapis.com, otro origen con CORS).
// Uso: node tests/drive-chrome.mjs /ruta/a/node_modules   (necesita puppeteer-core y @sparticuz/chromium)
import { createRequire } from 'node:module';
import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { extname, join, normalize } from 'node:path';
import { createFakeDrive } from './fake-drive.mjs';
const mods = process.argv[2] || '/tmp/deps2/node_modules';
const require = createRequire(mods + '/');
const chromium = (await import(require.resolve('@sparticuz/chromium'))).default;
const puppeteer = (await import(require.resolve('puppeteer-core'))).default;
const root = new URL('..', import.meta.url).pathname;
const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.webmanifest': 'application/manifest+json', '.png': 'image/png', '.gz': 'application/gzip', '.json': 'application/json' };
const app = createServer(async (req, res) => {
  try {
    const path = normalize(decodeURIComponent(new URL(req.url, 'http://x').pathname)).replace(/^(\.\.[/\\])+/, '');
    let body = await readFile(join(root, path.endsWith('/') ? path + 'index.html' : path));
    // el Drive falso vive en otro puerto local: se lo agrega a la CSP solo en esta prueba
    if (path.endsWith('tesela.html')) body = Buffer.from(body.toString('utf8').replace('connect-src ', 'connect-src ' + driveBase + ' '));
    res.writeHead(200, { 'Content-Type': TYPES[extname(path)] || 'application/octet-stream' }); res.end(body);
  } catch (_) { res.writeHead(404); res.end('no'); }
});
const fd = createFakeDrive({ token: 'tok' });
const drive = createServer((req, res) => {
  if (req.method === 'OPTIONS') { res.writeHead(204, { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': 'Authorization, Content-Type', 'Access-Control-Allow-Methods': 'GET, POST, PATCH' }); res.end(); return; }
  fd.handle(req, res);
});
await new Promise(r => app.listen(0, '127.0.0.1', r));
await new Promise(r => drive.listen(0, '127.0.0.1', r));
const base = 'http://127.0.0.1:' + app.address().port + '/';
const driveBase = 'http://127.0.0.1:' + drive.address().port;
const sleep = ms => new Promise(r => setTimeout(r, ms));
let pass = 0, fail = 0; const errors = [];
const ok = (c, m) => { if (c) pass++; else { fail++; console.log('  FALLA:', m); } };
const eq = (a, b, m) => ok(JSON.stringify(a) === JSON.stringify(b), m + ' — esperado ' + JSON.stringify(b) + ', obtenido ' + JSON.stringify(a));

const browser = await puppeteer.launch({ executablePath: await chromium.executablePath(), args: chromium.args, headless: true });
async function pc(name) {
  const ctx = await browser.createBrowserContext();
  const p = await ctx.newPage();
  await p.setViewport({ width: 1280, height: 800 });
  await p.evaluateOnNewDocument((b) => { window.__TESELA_DRIVE_TEST__ = { base: b, token: 'tok', tokenFn: async () => 'tok' }; }, driveBase);
  p.on('pageerror', e => errors.push(name + ': ' + e.message));
  p.on('dialog', d => d.dismiss());
  await p.goto(base + 'tesela.html'); await sleep(500);
  return p;
}
const waitFor = async (p, fn, arg, ms = 8000) => { const t = Date.now(); while (Date.now() - t < ms) { if (await p.evaluate(fn, arg).catch(() => false)) return true; await sleep(100); } return false; };
const type = (p, txt) => p.evaluate(t => { const S = EN.app.S; S.editor.commands.focus('end'); S.editor.commands.insertContent(t); EN.app.syncEditorNow(); return EN.app.flushAll(); }, txt);
const pushNow = p => p.evaluate(async () => { const s = EN.ui.drive.current(); await EN.app.flushAll(); await s.push(); return s.status; });
const text = p => p.evaluate(() => EN.app.S.texts.get(EN.app.S.current));
const blockOnDrive = () => { const f = [...fd.files.values()].find(x => !x.trashed && /\.md$/.test(x.name) && x.content && x.content.length); return f ? fd.text(f) : null; };

try {
  const p1 = await pc('PC1');
  console.log('1. Carpeta del disco en Chrome (OPFS, misma API que una carpeta elegida)');
  const fsa = await p1.evaluate(async () => {
    const root = await navigator.storage.getDirectory();
    const d = await root.getDirectoryHandle('novela-opfs', { create: true });
    await EN.app.openStore(new EN.FSAStore(d), { fsa: true });
    const S = EN.app.S; S.editor.commands.focus('end'); S.editor.commands.insertContent('Texto en carpeta.'); EN.app.syncEditorNow(); await EN.app.flushAll();
    const b = S.project.blocks[S.current];
    const fh = await (await d.getDirectoryHandle('bloques')).getFileHandle(b.file.split('/')[1]);
    const txt = await (await fh.getFile()).text();
    const pj = JSON.parse(await (await (await d.getFileHandle('project.json')).getFile()).text());
    await EN.app.closeProject();
    return { txt, title: pj.title, fsa: true };
  });
  ok(fsa.txt === 'Texto en carpeta.', 'el bloque se escribió en la carpeta (createWritable)');
  ok(fsa.title === 'novela-opfs', 'project.json en la carpeta');

  console.log('2. PC 1: conectar y crear un proyecto en Drive');
  ok(await p1.$eval('#btnDriveStart', e => e.textContent) === 'Conectar con Google Drive…', 'enlace «Conectar con Google Drive…»');
  await p1.click('#btnDriveStart');
  ok(await waitFor(p1, () => document.querySelector('#driveNote').textContent.includes('Todavía no hay proyectos')), 'Drive vacío: mensaje');
  ok(await p1.$eval('#btnDriveStart', e => e.textContent) === 'Proyecto nuevo en Drive…', 'conectado: «Proyecto nuevo en Drive…»');
  await p1.click('#btnDriveStart'); await sleep(200);
  await p1.type('#dnTitle', 'Novela compartida'); await p1.click('#dnOk');
  ok(await waitFor(p1, () => EN.app.S.drive && EN.app.S.project && EN.app.S.project.title === 'Novela compartida'), 'proyecto de Drive abierto');
  ok(!!fd.byPath([...fd.files.values()].find(f => f.name === 'Novela compartida').id, 'project.json'), 'project.json en Drive');
  ok(await p1.$eval('#btnDrive', e => !e.hidden && e.dataset.state === 'saved'), 'botón Drive: al día');
  await type(p1, 'Escrito en la PC 1.');
  ok(await p1.$eval('#btnDrive', e => e.dataset.state === 'pending'), 'botón Drive: pendiente');
  ok(await pushNow(p1) === 'saved', 'subido');
  ok(blockOnDrive() === 'Escrito en la PC 1.', 'el texto está en Drive');

  console.log('3. PC 2: abrir y seguir');
  const p2 = await pc('PC2');
  ok(await p2.evaluate(() => !document.querySelector('#driveGrid .drive-card')), 'PC 2 sin conectar: no conoce proyectos');
  await p2.click('#btnDriveStart');
  ok(await waitFor(p2, () => !!document.querySelector('#driveGrid .drive-card')), 'PC 2 ve el proyecto en la lista');
  await p2.click('#driveGrid .drive-card');
  ok(await waitFor(p2, () => EN.app.S.drive && EN.app.S.project.title === 'Novela compartida'), 'PC 2 lo abrió');
  ok(await text(p2) === 'Escrito en la PC 1.', 'PC 2 ve el texto de la PC 1');
  await type(p2, ' Sigue en la PC 2.');
  ok(await pushNow(p2) === 'saved', 'PC 2 subió');

  console.log('4. PC 1 recibe el aviso y carga los cambios');
  await p1.evaluate(() => EN.ui.drive.checkNow());
  ok(await waitFor(p1, () => !document.querySelector('#banner').hidden && document.querySelector('#banner').textContent.includes('cambió en Drive')), 'aviso en la PC 1');
  ok(await p1.$eval('#btnDrive', e => e.dataset.state === 'conflict'), 'botón Drive: cambió en otro equipo');
  ok(await p1.evaluate(() => document.querySelector('#banner').textContent.includes('Linux · Chrome') || document.querySelector('#banner').textContent.includes('· ')), 'el aviso nombra el equipo');
  const btn = await p1.evaluateHandle(() => [...document.querySelectorAll('#banner button')].find(b => b.textContent === 'Cargar los cambios'));
  ok(!!(await btn.evaluate(b => !!b)), 'botón «Cargar los cambios»');
  await btn.click();
  ok(await waitFor(p1, () => EN.app.S.drive && EN.app.S.texts.get(EN.app.S.current) === 'Escrito en la PC 1. Sigue en la PC 2.'), 'PC 1 tiene el texto de la PC 2');

  console.log('5. Los dos escriben a la vez: traer lo de Drive guarda una copia local');
  await type(p2, ' Otra de la PC 2.'); await pushNow(p2);
  await type(p1, ' Cambio de la PC 1 sin subir.');
  ok(await pushNow(p1) === 'conflict', 'la PC 1 no pisa lo de la PC 2');
  const names = await p1.evaluate(() => [...document.querySelectorAll('#banner button')].map(b => b.textContent));
  ok(names.includes('Traer lo de Drive') && names.includes('Subir lo de este equipo'), 'dos opciones: traer o subir');
  await (await p1.evaluateHandle(() => [...document.querySelectorAll('#banner button')].find(b => b.textContent === 'Traer lo de Drive'))).click();
  ok(await waitFor(p1, () => EN.app.S.drive && (EN.app.S.texts.get(EN.app.S.current) || '').endsWith('Otra de la PC 2.')), 'PC 1 trajo lo de la PC 2');
  ok(await p1.evaluate(async () => (await EN.BrowserProjects.list()).some(m => /copia de este equipo/.test(m.title))), 'copia local con el cambio no subido');
  const copyText = await p1.evaluate(async () => { const m = (await EN.BrowserProjects.list()).find(x => /copia de este equipo/.test(x.title)); const st = EN.BrowserProjects.store(m); const files = await st.listAll(); for (const f of files) if (f.startsWith('bloques/')) { const t = await st.readText(f); if (t && t.includes('sin subir')) return t; } return null; });
  ok(copyText && copyText.endsWith('Cambio de la PC 1 sin subir.'), 'la copia conserva el texto de la PC 1');

  console.log('6. Subir lo de este equipo');
  await p2.evaluate(() => EN.ui.drive.checkNow());
  await p2.setOfflineMode(true);
  await type(p2, ' X'); await pushNow(p2); // la PC 2 escribe sin conexión
  await type(p1, ' Final de la PC 1.'); ok(await pushNow(p1) === 'saved', 'la PC 1 sube mientras tanto');
  await p2.setOfflineMode(false);
  await p2.evaluate(() => EN.ui.drive.checkNow());
  ok(await waitFor(p2, () => [...document.querySelectorAll('#banner button')].some(b => b.textContent === 'Subir lo de este equipo')), 'PC 2 con cambios propios ve «Subir lo de este equipo»');
  await (await p2.evaluateHandle(() => [...document.querySelectorAll('#banner button')].find(b => b.textContent === 'Subir lo de este equipo'))).click();
  await sleep(200);
  await p2.click('#modal [data-close="ok"]');
  ok(await waitFor(p2, () => EN.app.S.drive && EN.app.S.project && document.querySelector('#btnDrive').dataset.state === 'saved'), 'PC 2 subió su versión');
  ok((blockOnDrive() || '').endsWith(' X'), 'Drive tiene la versión de la PC 2');

  console.log('7. Exportar a Google Docs');
  await p2.click('#btnExport'); await sleep(200);
  await p2.click('input[name="xFormat"][value="gdocs"]'); await sleep(50);
  ok(await p2.$eval('#xHint', e => e.textContent.includes('un solo sentido')), 'aviso: va en un solo sentido');
  await p2.click('#xGo');
  ok(await waitFor(p2, () => !!document.querySelector('#gdOpen')), 'listo: enlace a Google Docs');
  const href = await p2.$eval('#gdOpen', e => e.href);
  const docs = [...fd.files.values()].filter(f => f.mimeType === 'application/vnd.google-apps.document');
  ok(docs.length === 1 && href.includes(docs[0].id), 'Doc creado en Drive y enlazado');
  ok(docs[0].sourceType === 'application/vnd.openxmlformats-officedocument.wordprocessingml.document' && docs[0].content.slice(0, 2).toString() === 'PK', 'se subió un .docx para convertir');
  await p2.click('#modal [data-close="ok"]'); await sleep(100);
  const v1 = docs[0].version;
  await p2.click('#btnExport'); await sleep(200); await p2.click('#xGo');
  ok(await waitFor(p2, () => !!document.querySelector('#gdUpd')), 'segunda vez: pregunta si actualiza el mismo Doc');
  await p2.click('#gdUpd');
  ok(await waitFor(p2, () => !!document.querySelector('#gdOpen')), 'actualizado');
  const docs2 = [...fd.files.values()].filter(f => f.mimeType === 'application/vnd.google-apps.document');
  ok(docs2.length === 1 && docs2[0].version !== v1, 'mismo Doc, contenido nuevo');
  await p2.click('#modal [data-close="ok"]');

  console.log('8. Sin conexión en la PC 1');
  await p1.evaluate(() => EN.ui.drive.checkNow()); await sleep(200);
  const loadBtn = await p1.evaluateHandle(() => [...document.querySelectorAll('#banner button')].find(b => b.textContent === 'Cargar los cambios'));
  if (await loadBtn.evaluate(b => !!b)) { await loadBtn.click(); await waitFor(p1, () => EN.app.S.drive && document.querySelector('#btnDrive').dataset.state === 'saved'); }
  await p1.setOfflineMode(true);
  await type(p1, ' Sin internet.');
  await pushNow(p1);
  ok(await p1.$eval('#btnDrive', e => e.dataset.state === 'offline'), 'botón Drive: sin conexión');
  ok(await p1.$eval('#saveStatus', e => e.dataset.state === 'saved'), 'igual queda guardado en el equipo');
  await p1.setOfflineMode(false);
  await p1.evaluate(() => window.dispatchEvent(new Event('online')));
  ok(await waitFor(p1, () => document.querySelector('#btnDrive').dataset.state === 'saved', null, 10000), 'al volver internet, sube solo');
  ok((blockOnDrive() || '').endsWith('Sin internet.'), 'Drive tiene lo escrito sin conexión');

  console.log('9. Volver al inicio y a abrir');
  await p1.evaluate(() => EN.app.closeProject());
  ok(await waitFor(p1, () => [...document.querySelectorAll('#driveGrid .rc-meta')].length > 0 && [...document.querySelectorAll('#driveGrid .rc-meta')].every(e => !e.textContent.includes('ya no está'))), 'al volver al inicio, la lista se actualiza desde Drive');
  await sleep(300);
  ok(await p1.evaluate(() => [...document.querySelectorAll('#driveGrid .drive-card .rc-title')].some(e => e.textContent === 'Novela compartida')), 'el proyecto sigue en «En Google Drive»');
  await p1.evaluate(() => document.querySelector('#driveGrid .drive-card').click());
  ok(await waitFor(p1, () => EN.app.S.drive && (EN.app.S.texts.get(EN.app.S.current) || '').endsWith('Sin internet.')), 'reabre con el último texto');
  ok(await p1.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1), 'barra sin desborde con el botón Drive');
  console.log('10. Importar un archivo de Drive como copia (el original no se toca)');
  const docxArr = await p2.evaluate(() => Array.from(EN.app.exportDocxBytes({ scope: 'obra' })));
  const origDoc = fd.addUserFile('Borrador de Ana', 'application/vnd.google-apps.document', Buffer.from(docxArr));
  const origDocx = fd.addUserFile('Cuento suelto.docx', 'application/vnd.openxmlformats-officedocument.wordprocessingml.document', Buffer.from(docxArr));
  const snap = f => JSON.stringify([f.version, f.name, f.parents, f.trashed, f.content.toString('base64'), f.appProperties]);
  const before = [snap(origDoc), snap(origDocx)];
  const logStart = fd.state.log.length;
  await p2.evaluate(() => EN.app.closeProject());
  ok(await p2.$eval('#btnDriveImport', e => !e.hidden), 'conectado: aparece «Importar un archivo de Drive (como copia)…»');
  for (const [orig, title] of [[origDoc, 'Borrador de Ana'], [origDocx, 'Cuento suelto']]) {
    await p2.evaluate(id => { window.__TESELA_DRIVE_TEST__.pick = async () => ({ id }); }, orig.id);
    await p2.evaluate(() => document.querySelector('#btnDriveImport').click());
    ok(await waitFor(p2, t => EN.app.S.drive && EN.app.S.project && EN.app.S.project.title === t, title), 'se abrió la copia «' + title + '»');
    const info = await p2.evaluate(() => ({ imp: EN.app.S.project.settings.importedFrom, words: EN.ui.totalWords(), folder: EN.ui.drive.current().folderId }));
    ok(info.imp && info.imp.id === orig.id, 'la copia recuerda el original');
    ok(info.words > 0, 'la copia tiene el texto (' + info.words + ' palabras)');
    ok(info.folder !== orig.id && fd.files.get(info.folder).appProperties.tesela === 'project', 'la copia es una carpeta de Tesela');
    await type(p2, ' Editado en la copia.'); await pushNow(p2);
    // exportar a Docs: crea un Doc propio, aunque se intente apuntar al original
    await p2.evaluate(id => { EN.app.S.project.settings.gdocId = id; }, orig.id);
    await p2.click('#btnExport'); await sleep(200);
    await p2.click('input[name="xFormat"][value="gdocs"]'); await p2.click('#xGo');
    ok(await waitFor(p2, () => !!document.querySelector('#gdOpen')), 'exportó a Google Docs');
    ok(!(await p2.$('#gdUpd')), 'no ofreció «Actualizar» sobre el original');
    const newId = await p2.evaluate(() => EN.app.S.project.settings.gdocId);
    ok(newId !== orig.id && fd.files.get(newId).appProperties.tesela === 'export', 'el Doc exportado es nuevo y de Tesela');
    await p2.click('#modal [data-close="ok"]'); await sleep(100);
    await p2.evaluate(() => EN.app.closeProject());
  }
  const writes = fd.state.log.slice(logStart).filter(l => (l.id === origDoc.id || l.id === origDocx.id) && l.method !== 'GET');
  ok(writes.length === 0, 'sobre los originales solo hubo lecturas (' + writes.length + ' escrituras)');
  ok(snap(origDoc) === before[0] && snap(origDocx) === before[1], 'los originales quedan intactos: contenido, versión, nombre, carpeta');
  ok(await p2.evaluate(id => EN.Drive.isProtected(id), origDoc.id), 'el original queda protegido en esta sesión');
  const prot = await p2.evaluate(() => JSON.parse(localStorage.getItem('tesela.drive.protected') || '[]'));
  ok(prot.includes(origDoc.id) && prot.includes(origDocx.id), 'y entre sesiones');

  console.log('11. Volver a abrir Tesela: cuenta recordada y copia local sin Google (v8.5)');
  eq(await p1.evaluate(() => localStorage.getItem('tesela.drive.hint')), 'jere@example.com', 'el equipo recuerda la cuenta (solo el correo)');
  ok(await p1.evaluate(() => !Object.keys(localStorage).some(k => /tok/.test(localStorage.getItem(k) || '') && /token|tok$/.test(localStorage.getItem(k)))), 'el token no queda guardado en el navegador');
  ok(await p1.evaluate(() => !Object.values(sessionStorage).some(v => v === 'tok')), 'tampoco en sessionStorage');
  if (await p1.evaluate(() => !!EN.app.S.project)) { await pushNow(p1); await p1.evaluate(() => EN.app.closeProject()); }
  await p1.goto(base + 'tesela.html'); await sleep(500);
  eq(await p1.evaluate(() => EN.ui.drive.Auth.valid()), false, 'al recargar no hay sesión (el token vive en memoria)');
  ok(await waitFor(p1, () => /recuerda la cuenta jere@example\.com/.test(document.querySelector('#driveNote').textContent)), 'el inicio dice qué cuenta recuerda');
  ok(await p1.evaluate(() => [...document.querySelectorAll('#driveGrid .drive-card .rc-title')].some(e => e.textContent === 'Novela compartida')), 'los proyectos de Drive se listan sin conectarse');
  await p1.evaluate(() => { window.__TESELA_DRIVE_TEST__.connectFail = true; });
  await p1.evaluate(() => [...document.querySelectorAll('#driveGrid .drive-card')].find(c => c.querySelector('.rc-title').textContent === 'Novela compartida').click());
  ok(await waitFor(p1, () => EN.app.S.drive && (EN.app.S.texts.get(EN.app.S.current) || '').endsWith('Sin internet.')), 'sin Google, abre la copia de este equipo');
  ok(await p1.evaluate(() => /Sin conexión con Google Drive/.test(document.querySelector('#banner').textContent)), 'y avisa que no está conectado');
  await type(p1, ' Escrito sin sesión.');
  ok(await p1.$eval('#saveStatus', e => e.dataset.state === 'saved'), 'lo escrito se guarda en el equipo');
  await p1.evaluate(() => { window.__TESELA_DRIVE_TEST__.connectFail = false; });
  await p1.evaluate(() => [...document.querySelectorAll('#banner button')].find(b => b.textContent === 'Conectar').click());
  ok(await waitFor(p1, () => document.querySelector('#btnDrive').dataset.state === 'saved', null, 10000), 'un clic en «Conectar» y sube lo pendiente');
  ok((blockOnDrive() || '').endsWith('Escrito sin sesión.'), 'Drive tiene lo escrito sin sesión');
  await p1.evaluate(() => EN.ui.drive.Auth.disconnect());
  eq(await p1.evaluate(() => localStorage.getItem('tesela.drive.hint')), null, 'desconectar olvida la cuenta');

  console.log('12. Drive solo en los equipos donde se activó (v8.6)');
  {
    const ctx3 = await browser.createBrowserContext(); const p3 = await ctx3.newPage();
    await p3.setViewport({ width: 1366, height: 800 });
    await p3.evaluateOnNewDocument((b) => { window.__TESELA_DRIVE_TEST__ = { base: b, token: 'tok', tokenFn: async () => 'tok', on: false }; }, driveBase);
    p3.on('pageerror', e => errors.push('PC3: ' + e.message));
    await p3.goto(base + 'tesela.html'); await sleep(500);
    ok(await p3.evaluate(() => document.querySelector('#driveGroup').hidden && document.querySelector('#driveGrid').hidden), 'equipo nuevo: no se ve Drive');
    const w1 = await p3.evaluate(() => [document.querySelector('.start-actions .sa-group').getBoundingClientRect().width, document.querySelector('#btnNew').scrollWidth <= document.querySelector('#btnNew').clientWidth + 1]);
    ok(w1[0] > 250 && w1[1], 'el grupo «En este equipo» se ve entero solo (' + Math.round(w1[0]) + ' px)');
    await p3.screenshot({ path: '/tmp/inicio-sin-drive.png' });
    await p3.evaluate(() => { document.querySelector('.start-help').open = true; document.querySelector('#btnDriveSwitch').click(); });
    ok(await waitFor(p3, () => !document.querySelector('#driveGroup').hidden), 'el interruptor lo muestra');
    await p3.evaluate(() => document.querySelector('#btnDriveStart').click());
    ok(await waitFor(p3, () => [...document.querySelectorAll('#driveGrid .drive-card .rc-title')].some(e => e.textContent === 'Novela compartida')), 'conecta y lista los proyectos de Drive');
    await p3.reload(); await sleep(500);
    ok(await p3.evaluate(() => !document.querySelector('#driveGroup').hidden), 'al volver a abrir sigue visible');
    await p3.evaluate(() => document.querySelector('#btnDriveSwitch').click());
    ok(await waitFor(p3, () => !!document.querySelector('#modal')), 'ocultarlo pide confirmación');
    await p3.evaluate(() => [...document.querySelectorAll('#modal button')].find(b => b.textContent === 'Ocultar').click());
    ok(await waitFor(p3, () => document.querySelector('#driveGroup').hidden), 'y se oculta');
    ok(await p3.evaluate(() => localStorage.getItem('tesela.drive.hint') === 'jere@example.com'), 'no se borra nada: el equipo sigue recordando la cuenta');
    ok(!!fd.byPath(fd.files.get([...fd.files.values()].find(f => f.name === 'Novela compartida').id).id, 'project.json'), 'y en Drive todo sigue igual');
    await ctx3.close();
  }

  ok(errors.length === 0, 'sin errores de página: ' + errors.join(' | '));
} finally {
  await browser.close(); app.close(); drive.close();
}
console.log('\n' + pass + ' pruebas OK, ' + fail + ' fallas, ' + errors.length + ' errores · llamadas al Drive falso: ' + fd.state.calls);
process.exit(fail ? 1 : 0);
