// Pruebas de seguridad en Chrome real: proyecto hostil (XSS en todos los campos), enlaces peligrosos,
// pegado de HTML, ids y rutas maliciosas en project.json, .zip y .docx bomba, nombres hostiles desde Drive,
// exportaciones sin contenido activo, política de seguridad (CSP), token y clave fuera de los datos.
// Uso: node tests/security.mjs /ruta/a/node_modules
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
const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.webmanifest': 'application/manifest+json', '.png': 'image/png', '.gz': 'application/gzip' };
const fd = createFakeDrive({ token: 'tok' });
const drive = createServer((req, res) => {
  if (req.method === 'OPTIONS') { res.writeHead(204, { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': 'Authorization, Content-Type', 'Access-Control-Allow-Methods': 'GET, POST, PATCH' }); res.end(); return; }
  fd.handle(req, res);
});
await new Promise(r => drive.listen(0, '127.0.0.1', r));
const driveBase = 'http://127.0.0.1:' + drive.address().port;
const app = createServer(async (req, res) => {
  try {
    const path = normalize(decodeURIComponent(new URL(req.url, 'http://x').pathname)).replace(/^(\.\.[/\\])+/, '');
    let body = await readFile(join(root, path.endsWith('/') ? path + 'index.html' : path));
    // el Drive falso vive en otro puerto local: se lo agrega a la CSP solo en esta prueba
    if (path.endsWith('tesela.html')) body = Buffer.from(body.toString('utf8').replace('connect-src ', 'connect-src ' + driveBase + ' '));
    res.writeHead(200, { 'Content-Type': TYPES[extname(path)] || 'application/octet-stream' }); res.end(body);
  } catch (_) { res.writeHead(404); res.end('no'); }
});
await new Promise(r => app.listen(0, '127.0.0.1', r));
const base = 'http://127.0.0.1:' + app.address().port + '/';
const sleep = ms => new Promise(r => setTimeout(r, ms));
let pass = 0, fail = 0;
const ok = (c, m) => { if (c) pass++; else { fail++; console.log('  FALLA:', m); } };

const browser = await puppeteer.launch({ executablePath: await chromium.executablePath(), args: chromium.args, headless: true });
const errors = [], csp = [];
try {
  const p = await browser.newPage();
  await p.setViewport({ width: 1366, height: 860 });
  await p.evaluateOnNewDocument(b => { window.__TESELA_DRIVE_TEST__ = { base: b, token: 'tok', tokenFn: async () => 'tok' }; }, driveBase);
  p.on('pageerror', e => errors.push(e.message));
  p.on('console', m => { const t = m.text(); if (/Content Security Policy|Refused to/.test(t)) csp.push(t); });
  p.on('dialog', d => { errors.push('diálogo: ' + d.message()); d.dismiss(); });
  await p.goto(base + 'tesela.html'); await sleep(500);

  console.log('1. Política de seguridad del contenido (CSP)');
  const meta = await p.evaluate(() => (document.querySelector('meta[http-equiv="Content-Security-Policy"]') || {}).content || '');
  ok(/default-src 'none'/.test(meta), 'default-src none');
  ok(/script-src [^;]*'sha256-/.test(meta) && !/script-src[^;]*'unsafe-inline'/.test(meta) && !/'unsafe-eval'/.test(meta), 'scripts solo por hash: sin unsafe-inline ni unsafe-eval');
  ok(/object-src 'none'/.test(meta) && /base-uri 'none'/.test(meta) && /form-action 'none'/.test(meta), 'object, base y form bloqueados');
  ok(await p.evaluate(() => !!(window.EN && EN.app && EN.ui && EN.Drive)), 'la app arranca con la CSP');
  const blocked = await p.evaluate(() => new Promise(res => { const s = document.createElement('script'); s.textContent = 'window.__inl = 1'; document.head.appendChild(s); setTimeout(() => { s.remove(); res(!window.__inl); }, 50); }));
  ok(blocked, 'un script agregado en la página no corre');
  const handlerBlocked = await p.evaluate(() => new Promise(res => { const b = document.createElement('button'); b.setAttribute('onclick', 'window.__h = 1'); document.body.appendChild(b); b.click(); setTimeout(() => { b.remove(); res(!window.__h); }, 50); }));
  ok(handlerBlocked, 'un atributo onclick agregado en la página no corre');
  csp.length = 0; // las violaciones de arriba son las esperadas

  console.log('2. Proyecto hostil: XSS en todos los campos');
  const pw = tag => '"><img src=x onerror="(window.__pwned=window.__pwned||[]).push(\'' + tag + '\')" data-pwn="' + tag + '"><svg onload="(window.__pwned=window.__pwned||[]).push(\'' + tag + 's\')">';
  await p.evaluate(async () => {
    const pw = tag => '"><img src=x onerror="(window.__pwned=window.__pwned||[]).push(\'' + tag + '\')" data-pwn="' + tag + '"><svg onload="(window.__pwned=window.__pwned||[]).push(\'' + tag + 's\')">';
    const pj = {
      format: 'editor-novelas', formatVersion: 1, title: pw('titulo'),
      chapters: [{ id: 'c1', title: pw('capitulo'), notes: pw('notascap'), blocks: ['b1', 'b2', 'evil"id', 'b4'] }],
      blocks: {
        b1: { id: 'b1', title: pw('bloque'), file: 'bloques/b1.md', lang: 'es" onmouseover="alert(1)', notes: pw('notas'), story: { when: pw('momento'), order: null }, status: pw('estado') },
        b2: { id: 'b2', title: '', file: '../../../etc/passwd', lang: 'en', notes: '' },
        'evil"id': { title: 'id raro', file: 'bloques/evil"id.md', lang: 'es', notes: '' },
        b4: { id: 'b4', title: '', file: 'bloques/../../x.md', lang: 'es', notes: '' }
      },
      trash: [{ id: 't1', title: pw('papelera'), chapterTitle: pw('papcap'), deleted: new Date().toISOString(), file: '.papelera/t1.json' }],
      entities: [{ id: 'e1', name: pw('ficha'), type: 'personaje" onclick="x', aliases: [pw('alias')], notes: pw('fnotas') }, { id: 'e2', name: 'Ana', type: 'lugar' }],
      connections: [{ id: 'k1', from: 'e1', to: 'e2', label: pw('conexion') }],
      settings: { lastBlock: 'b1' }
    };
    const files = {
      'project.json': JSON.stringify(pj),
      'bloques/b1.md': '[peligro](javascript:(window.__pwned=window.__pwned||[]).push(\'link\')) [data](data:text/html,<script>alert(1)</script>) [vb](vbscript:msgbox) <script>(window.__pwned=window.__pwned||[]).push(\'script\')</script> <img src=x onerror="(window.__pwned=window.__pwned||[]).push(\'raw\')"> [[' + pw('wiki').replace(/[\[\]]/g, '') + ']] [[Ana|<b onmouseover=alert(1)>x</b>]] ![i](javascript:alert(1)) <javascript:alert(1)> [ok](https://example.org)',
      'bloques/evil"id.md': 'texto del id raro'
    };
    const { meta, store } = await EN.BrowserProjects.create(pw('titulo'));
    await store.writeAll(files);
    await EN.ui.portable.openBrowser(meta);
  });
  await sleep(500);
  const check = async label => {
    const r = await p.evaluate(() => {
      const bad = [];
      document.querySelectorAll('*').forEach(el => {
        for (const a of el.attributes) {
          if (/^on/i.test(a.name)) bad.push(el.tagName + '[' + a.name + ']');
          if (/^(href|src|xlink:href|action|formaction)$/i.test(a.name) && /^\s*(javascript|vbscript|data:text)/i.test(a.value)) bad.push(el.tagName + '[' + a.name + '=' + a.value.slice(0, 30) + ']');
        }
        if (el.hasAttribute('data-pwn')) bad.push('data-pwn:' + el.getAttribute('data-pwn'));
      });
      const scripts = [...document.scripts].filter(s => !s.hasAttribute('data-tesela') && s.type !== 'text/plain' && !/accounts\.google|apis\.google/.test(s.src)).length;
      if (scripts) bad.push(scripts + ' script(s) ajeno(s)');
      if (document.querySelector('iframe')) bad.push('iframe');
      return { bad, pwned: window.__pwned || [] };
    });
    ok(!r.bad.length && !r.pwned.length, label + (r.bad.length || r.pwned.length ? ' → ' + JSON.stringify(r).slice(0, 300) : ''));
  };
  ok(await p.evaluate(() => !!EN.app.S.project), 'el proyecto hostil abre sin romper la app');
  await check('editor');
  for (const v of ['split', 'compiled', 'mapa', 'tiempo']) { await p.evaluate(v => EN.app.setView(v), v); await sleep(400); await check('vista ' + v); }
  await p.evaluate(() => EN.app.setView('editor')); await sleep(100);
  for (const b of ['b1', 'b2', 'b4']) { await p.evaluate(id => { const S = EN.app.S; const real = Object.keys(S.project.blocks).find(k => k === id) || Object.keys(S.project.blocks)[0]; EN.app.selectBlock(real); }, b); await sleep(150); }
  await check('editor con cada bloque');
  const panels = ['versiones', 'papelera', 'estados', 'exportar', 'drive', 'ajustes', 'ayuda'];
  for (const n of panels) {
    p.evaluate(n => { ({ versiones: () => EN.ui.openVersions('obra'), papelera: () => EN.app.trashPanel(), estados: () => EN.ui.statusPanel(), exportar: () => EN.ui.openExport(), drive: () => EN.ui.drive.openPanel(), ajustes: () => EN.app.settingsPanel(), ayuda: () => EN.app.helpPanel() })[n](); }, n).catch(() => {});
    await sleep(350); await check('panel ' + n);
    await p.evaluate(() => { const m = document.querySelector('#modal [data-close]'); if (m) m.click(); }); await sleep(100);
  }
  await p.evaluate(() => { EN.ui.search.open(); }); await sleep(100);
  await p.evaluate(() => { const q = document.querySelector('#srQ'); q.value = 'img'; q.dispatchEvent(new Event('input', { bubbles: true })); }); await sleep(400);
  await check('búsqueda');
  await p.evaluate(() => { EN.ui.search.close(); EN.ui.review.open(); }); await sleep(500); await check('revisor');
  await p.evaluate(() => EN.ui.review.close());
  ok(await p.evaluate(() => Object.keys(EN.app.S.project.blocks).every(id => /^[A-Za-z0-9_-]{1,64}$/.test(id))), 'ids de bloque saneados');
  ok(await p.evaluate(() => Object.values(EN.app.S.project.blocks).every(b => /^bloques\/[A-Za-z0-9_-]+\.md$/.test(b.file))), 'rutas de bloque saneadas (sin ../)');
  ok(await p.evaluate(() => EN.app.S.project.chapters[0].blocks.length === 4), 'ningún bloque se pierde al sanear');
  ok(await p.evaluate(() => Object.values(EN.app.S.project.blocks).every(b => /^[a-z]{2,3}(-[A-Za-z0-9]{2,8})?$/.test(b.lang))), 'idioma saneado');
  ok(await p.evaluate(() => [...EN.app.S.texts.values()].includes('texto del id raro')), 'el texto del bloque con id raro se conserva');
  const mig = await p.evaluate(async () => { await EN.app.flushAll(); const st = EN.app.S.store; const all = await st.listAll(); const texts = await Promise.all(all.filter(f => f.startsWith('bloques/')).map(f => st.readText(f))); return { all, texts }; });
  ok(!mig.all.some(f => f.includes('"')) && mig.texts.includes('texto del id raro'), 'al guardar, el texto pasa a una ruta segura y la vieja se borra');

  console.log('3. Pegar HTML y enlaces en el editor');
  const pasted = await p.evaluate(() => {
    const S = EN.app.S; EN.app.selectBlock(EN.app.S.project.chapters[0].blocks[0]);
    S.editor.commands.setContent('<p><a href="javascript:alert(1)">uno</a> <a href="https://ok.example">dos</a> <img src=x onerror="window.__pwned=1"><script>window.__pwned=2</script></p>');
    EN.app.syncEditorNow();
    const pm = document.querySelector('.ProseMirror');
    return { md: S.texts.get(S.current), badLinks: pm.querySelectorAll('a[href^="javascript" i]').length, active: pm.querySelectorAll('img, script, iframe, [onerror], [onload], [onclick]').length };
  });
  ok(!/\]\(\s*javascript:/i.test(pasted.md) && !pasted.badLinks, 'el enlace javascript: no sobrevive al pegado');
  ok(/https:\/\/ok\.example/.test(pasted.md), 'el enlace https sí');
  ok(!pasted.active, 'sin imágenes, scripts ni atributos de eventos en el editor');
  const viaCmd = await p.evaluate(() => { const S = EN.app.S; S.editor.commands.setContent('<p>x</p>'); S.editor.chain().selectAll().setLink({ href: 'javascript:alert(1)' }).run(); EN.app.syncEditorNow(); return S.texts.get(S.current); });
  ok(!/javascript:/i.test(viaCmd), 'setLink con javascript: rechazado (' + viaCmd + ')');
  await check('después de pegar');

  console.log('4. Exportaciones sin contenido activo');
  const ex = await p.evaluate(async () => {
    const lib = window.ENLib, out = {};
    const docx = lib.unzipSync(EN.app.exportDocxBytes({ scope: 'obra' }));
    out.docx = Object.entries(docx).map(([k, v]) => k + '\n' + lib.strFromU8(v)).join('\n');
    const epub = lib.unzipSync(await EN.app.exportEpubBytes({ scope: 'obra' }));
    out.epub = Object.entries(epub).filter(([k]) => !/\.(png|jpe?g)$/.test(k)).map(([k, v]) => k + '\n' + lib.strFromU8(v)).join('\n');
    out.names = Object.keys(epub).concat(Object.keys(docx));
    out.active = [];
    for (const [k, v] of Object.entries(epub)) {
      if (!/\.(xhtml|svg|opf|ncx)$/.test(k)) continue;
      const doc = new DOMParser().parseFromString(lib.strFromU8(v), /\.svg$/.test(k) ? 'image/svg+xml' : 'application/xhtml+xml');
      if (doc.querySelector('parsererror')) out.active.push(k + ': no es XML válido');
      doc.querySelectorAll('*').forEach(el => { if (/^(script|iframe|object|embed|foreignObject)$/i.test(el.localName)) out.active.push(k + ': <' + el.localName + '>'); for (const a of el.attributes) if (/^on/i.test(a.localName) || (/href$/i.test(a.localName) && /^\s*(javascript|vbscript|data:text)/i.test(a.value))) out.active.push(k + ': ' + a.name); });
    }
    return out;
  });
  ok(!/Target="\s*(javascript|vbscript|data|file):/i.test(ex.docx), 'DOCX sin enlaces peligrosos');
  ok(!/(href|src)="\s*(javascript|vbscript|data:text|file):/i.test(ex.epub), 'EPUB sin enlaces peligrosos');
  ok(!ex.active.length, 'EPUB (xhtml, svg, opf) bien formado y sin scripts ni atributos de eventos' + (ex.active.length ? ' → ' + ex.active.join(', ') : ''));
  ok(ex.names.every(n => !n.includes('..') && !n.startsWith('/')), 'rutas internas de los archivos sin ../');

  console.log('5. .zip y .docx bomba');
  const bomb = await p.evaluate(async () => {
    const lib = window.ENLib, out = {};
    const big = new Uint8Array(150 * 1024 * 1024); // 150 MB de ceros: se comprime a ~300 KB
    const pj = lib.strToU8(JSON.stringify({ format: 'editor-novelas', title: 'x', chapters: [], blocks: {} }));
    const zip = lib.zipSync({ 'p/project.json': pj, 'p/bloques/a.md': big }, { level: 9 });
    out.zipKB = Math.round(zip.length / 1024);
    const t0 = performance.now();
    try { EN.ui.portable.readZip(zip); out.zip = 'aceptado'; } catch (e) { out.zip = e.message; }
    out.ms = Math.round(performance.now() - t0);
    const many = {}; for (let i = 0; i < 20001; i++) many['p/bloques/' + i + '.md'] = new Uint8Array(0); many['p/project.json'] = pj;
    try { EN.ui.portable.readZip(lib.zipSync(many, { level: 0 })); out.many = 'aceptado'; } catch (e) { out.many = e.message; }
    const dz = lib.zipSync({ 'word/document.xml': big, '[Content_Types].xml': lib.strToU8('<Types/>') }, { level: 9 });
    try { EN.Importer.parseDocx(dz); out.docx = 'aceptado'; } catch (e) { out.docx = e.message; }
    return out;
  });
  ok(/demasiado grande/.test(bomb.zip), '.zip que se expande a 150 MB: rechazado (' + bomb.zipKB + ' KB, ' + bomb.ms + ' ms) — ' + bomb.zip);
  ok(/demasiados archivos/.test(bomb.many), '.zip con 20.001 archivos: rechazado — ' + bomb.many);
  ok(/demasiado grande/.test(bomb.docx), '.docx que se expande a 150 MB: rechazado — ' + bomb.docx);

  console.log('6. Datos hostiles desde Drive');
  const dr = await p.evaluate(async () => {
    await EN.app.closeProject();
    await EN.ui.drive.Auth.connect();
    const a = EN.ui.drive.api(); const root = await a.root(true);
    const f = await a.createFolder('hostil', root.id, { tesela: 'project', title: 'x' });
    const b = await a.createFolder('bloques', f.id);
    await a.createFile('project.json', f.id, JSON.stringify({ format: 'editor-novelas', title: 'hostil', chapters: [], blocks: {} }), 'application/json');
    await a.createFile('../../fuera.md', b.id, 'x', 'text/markdown');
    await a.createFile('a/b.md', b.id, 'x', 'text/markdown');
    await a.createFile('bien.md', b.id, 'ok', 'text/markdown');
    const t = await a.tree(f.id);
    return Object.keys(t.files);
  });
  ok(dr.includes('bloques/bien.md') && !dr.some(p => p.includes('..') || p.split('/').length > 2), 'nombres con ../ o / desde Drive: ignorados (' + dr.join(', ') + ')');

  console.log('7. Token y clave de API fuera de los datos');
  const leak = await p.evaluate(async () => {
    localStorage.setItem('tesela.drive.apiKey', 'clave-de-prueba-no-real'); // a propósito sin formato de clave de Google
    const all = JSON.stringify(Object.assign({}, localStorage));
    const m = await EN.BrowserProjects.create('limpio'); await EN.Persist.init(m.store, 'limpio');
    await EN.ui.portable.openBrowser(m.meta);
    const z = await EN.ui.portable.projectZip();
    const zt = Object.values(window.ENLib.unzipSync(z.bytes)).map(v => window.ENLib.strFromU8(v)).join('\n');
    const pj = JSON.stringify(EN.app.S.project);
    const docx = Object.values(window.ENLib.unzipSync(EN.app.exportDocxBytes({ scope: 'obra' }))).map(v => window.ENLib.strFromU8(v)).join('');
    EN.ui.drive.openPanel(); await new Promise(r => setTimeout(r, 200));
    const hasForget = !!document.querySelector('#dpForgetKey');
    if (hasForget) document.querySelector('#dpForgetKey').click();
    await new Promise(r => setTimeout(r, 100));
    return { tokenInStorage: /tok\b|ya29/.test(all.replace(/tesela\.drive\.(used|known|protected)[^,]*/g, '')), zip: /clave-de-prueba-no-real|AIza|ya29|Bearer/.test(zt), pj: /clave-de-prueba-no-real|AIza|ya29|Bearer/.test(pj), docx: /clave-de-prueba-no-real|AIza|ya29|Bearer/.test(docx), hasForget, keyAfter: localStorage.getItem('tesela.drive.apiKey') };
  });
  ok(!leak.tokenInStorage, 'el token de Google no se guarda en localStorage');
  ok(!leak.zip && !leak.pj && !leak.docx, 'ni token ni clave en project.json, .zip ni DOCX');
  ok(leak.hasForget, 'el panel de Drive tiene «Borrar la clave de este navegador»');
  ok(leak.keyAfter === null, 'y la borra');
  ok(await p.evaluate(() => { EN.ui.drive.Auth.disconnect(); return !EN.ui.drive.Auth.token; }), 'desconectar borra el token de la memoria');

  console.log('7b. Incrustada en otra página');
  const fr = await browser.newPage();
  await fr.setContent('<iframe id="f" src="' + base + 'tesela.html" style="width:800px;height:500px"></iframe>');
  await sleep(1200);
  const frame = fr.frames().find(f => f.url().endsWith('tesela.html'));
  const inFrame = frame ? await frame.evaluate(() => ({ app: !!document.querySelector('#start'), msg: document.body.textContent.includes('propia pestaña') })) : null;
  ok(inFrame && !inFrame.app && inFrame.msg, 'dentro de un iframe no se usa: pide abrirla en su pestaña');
  await fr.close();

  console.log('8. Hook de pruebas solo en el equipo local');
  ok(await p.evaluate(() => EN.ui.drive.testHookAllowed()), 'en 127.0.0.1 el hook de pruebas se acepta');
  ok(await p.evaluate(() => EN.ui.drive.testHookAllowedFor('jereguedesm.github.io') === false), 'en el sitio publicado se ignora');

  console.log('9. Segunda tirada: contaminación de prototipos, entidades XML y expresiones lentas');
  const h = await p.evaluate(async () => {
    const out = {};
    const j = EN.util.safeJSON('{"__proto__":{"pwn1":1},"a":{"constructor":{"prototype":{"pwn2":1}}},"b":[{"__proto__":{"pwn3":1}}]}');
    out.json = [!('pwn1' in {}), !('pwn2' in {}), !('pwn3' in {}), !Object.prototype.hasOwnProperty.call(j.a, 'constructor'), Object.keys(j).join()];
    // proyecto con ids «__proto__» y «constructor» en capítulos, bloques y entidades
    const m = new EN.MemoryStore('pp');
    await m.writeText('project.json', JSON.stringify({ title: 'pp', chapters: [{ id: '__proto__', title: 'c', blocks: ['constructor', 'ok1'] }], blocks: { constructor: { file: 'bloques/constructor.md', title: 'x' }, ok1: { file: 'bloques/ok1.md', title: 'y' } }, entities: { __proto__: { name: 'e', pwn4: 1 } } }));
    await m.writeText('bloques/constructor.md', 'texto c'); await m.writeText('bloques/ok1.md', 'texto ok');
    await EN.app.openStore(m, {});
    const S = EN.app.S;
    out.proj = { proto: [!('pwn4' in {}), Object.getPrototypeOf(S.project.blocks) === Object.prototype || Object.getPrototypeOf(S.project.blocks) === null], chap: S.project.chapters.map(c => c.id), blocks: Object.keys(S.project.blocks), texts: [...S.texts.values()].sort() };
    await EN.app.closeProject();
    // DOCX con DOCTYPE y entidades en cadena («mil millones de risas»)
    const u = ENLib.strToU8;
    let ents = '<!DOCTYPE w [<!ENTITY a "aaaaaaaaaa">'; for (let i = 1; i < 10; i++) ents += '<!ENTITY a' + i + ' "' + ('&a' + (i > 1 ? i - 1 : '') + ';').repeat(10) + '">'; ents += ']>';
    const bomb = ENLib.zipSync({ '[Content_Types].xml': u('<Types/>'), 'word/document.xml': u('<?xml version="1.0"?>' + ents + '<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body><w:p><w:r><w:t>&a9;</w:t></w:r></w:p></w:body></w:document>') });
    const t0 = performance.now(); let err = null; try { EN.Importer.parseDocx(bomb); } catch (e) { err = e.message; }
    out.docx = { err, ms: performance.now() - t0 };
    // expresiones regulares con textos hostiles largos (ReDoS)
    const time = f => { const t = performance.now(); f(); return performance.now() - t; };
    const evil = ['[[' + 'a\\'.repeat(60000), '[['.repeat(60000), '[[' + 'a|'.repeat(60000), ('\\[\\[' + 'x'.repeat(30) + '|').repeat(8000), '\\[\\['.repeat(80000) + 'a', ' '.repeat(200000) + 'x', ('a ' + '—'.repeat(3)).repeat(80000)];
    out.redos = evil.map(e => Math.round(Math.max(time(() => EN.util.wikiLinks(e)), time(() => EN.util.countWords(e)), time(() => e.replace(EN.util.WIKI_RE, '')))));
    return out;
  });
  ok(h.json.slice(0, 4).every(x => x === true) && h.json[4] === 'a,b', 'JSON hostil no contamina Object.prototype (' + JSON.stringify(h.json) + ')');
  ok(h.proj.proto[0] === true && h.proj.proto[1], 'proyecto con ids «__proto__»/«constructor»: sin contaminación');
  ok(!h.proj.chap.includes('__proto__') && !h.proj.blocks.includes('constructor'), 'ids reservados se renombran (' + h.proj.chap + ' / ' + h.proj.blocks + ')');
  ok(h.proj.texts.includes('texto c') && h.proj.texts.includes('texto ok'), 'sin perder texto');
  ok(h.docx.err && /DOCTYPE/.test(h.docx.err) && h.docx.ms < 500, 'DOCX con bomba de entidades: rechazado en ' + Math.round(h.docx.ms) + ' ms');
  ok(h.redos.every(ms => ms < 1500), 'enlaces [[ ]] y conteo de palabras con textos hostiles: ' + h.redos.join(', ') + ' ms');

  console.log('10. Historial de versiones hostil (.versiones dentro de un .zip o de Drive)');
  await p.evaluate(() => { window.__pwned = []; });
  const vx = await p.evaluate(async () => {
    const x = s => '"><img src=x onerror="(window.__pwned=window.__pwned||[]).push(\'' + s + '\')"><a id="inj_' + s + '" href="https://evil.example">';
    const m = new EN.MemoryStore('vh');
    const pid = 'c1', bid = 'b1';
    await m.writeText('project.json', JSON.stringify({ title: 'vh', chapters: [{ id: pid, title: 'Cap', blocks: [bid] }], blocks: { [bid]: { file: 'bloques/b1.md', title: 'B' } } }));
    await m.writeText('bloques/b1.md', 'texto');
    const hostileProject = { title: x('ptitle'), chapters: [{ id: x('chid'), title: x('chtitle'), blocks: [x('bid')] }], blocks: { [x('bid')]: { title: x('btitle'), lang: x('lang'), status: x('status') } } };
    await m.writeText('.versiones/v1.json', JSON.stringify({ id: 'v1', scope: 'obra', target: 'obra', created: '2026-01-01T00:00:00Z', words: 1, title: 't', project: hostileProject, texts: { [x('bid')]: 'hola ' + x('text') } }));
    await m.writeText('.versiones/indice.json', JSON.stringify({ format: 'tesela-versiones', entries: [
      { id: x('id'), scope: 'obra', target: 'obra', created: x('created'), label: x('label'), kind: x('kind'), words: x('words'), title: x('title'), file: 'v1.json' },
      { id: 'v2', scope: 'obra', target: 'obra', created: '2026-01-02T00:00:00Z', words: 1, title: 'leer otro', file: '../project.json' },
      { id: 'v3', scope: x('scope'), target: x('target'), created: '2026-01-02T00:00:00Z', words: 1, file: 'v1.json' }
    ] }));
    await EN.app.openStore(m, {});
    EN.ui.openVersions('obra', 'obra');
    await new Promise(r => setTimeout(r, 300));
    const items = [...document.querySelectorAll('#modal li[data-id]')];
    const res = { items: items.length, files: [] };
    for (const li of items) { li.click(); await new Promise(r => setTimeout(r, 300)); const b = document.querySelector('#modal .seg button[data-m="comparar"]'); if (b) { b.click(); await new Promise(r => setTimeout(r, 200)); } }
    res.injected = [...document.querySelectorAll('[id^="inj_"], #modal img[src="x"]')].map(e => e.id || e.tagName);
    document.querySelector('#modal [data-close]') && document.querySelector('#modal [data-close]').click();
    await EN.app.closeProject();
    return res;
  });
  ok(!(await p.evaluate(() => (window.__pwned || []).length)), 'versiones hostiles: ningún script corre');
  ok(vx.injected.length === 0, 'versiones hostiles: no se inyecta HTML (' + vx.injected.join(', ') + ')');

  console.log('11. HTML mutante (mXSS) y políglotas: pegado real, texto de bloque y vista compilada');
  const PAY = [
    '<noscript><p title="</noscript><img src=x onerror=window.__pwned.push(1)>">',
    '<svg><style><img src=x onerror=window.__pwned.push(2)></style></svg>',
    '<math><mtext><table><mglyph><style><img src=x onerror=window.__pwned.push(3)>',
    '<form><math><mtext></form><form><mglyph><style></math><img src onerror=window.__pwned.push(4)>',
    '<a href="jav&#x09;ascript:window.__pwned.push(5)">t</a><a href=" javascript:window.__pwned.push(6)">u</a><a href="JaVaScRiPt&colon;window.__pwned.push(7)">v</a>',
    '<iframe srcdoc="<script>parent.__pwned.push(8)</script>"></iframe><object data="javascript:window.__pwned.push(9)"></object><embed src="javascript:1">',
    '<details open ontoggle=window.__pwned.push(10)><summary>x</summary></details><video><source onerror=window.__pwned.push(11)></video>',
    '<template><img src=x onerror=window.__pwned.push(12)></template><base href="https://evil.example/"><meta http-equiv="refresh" content="0;url=https://evil.example">',
    'jaVasCript:/*-/*`/*\\`/*\'/*"/**/(/* */oNcliCk=window.__pwned.push(13) )//%0D%0A%0d%0a//</stYle/</titLe/</teXtarEa/</scRipt/--!>\\x3csVg/<sVg/oNloAd=window.__pwned.push(14)//>\\x3e',
    '[x](<javascript:window.__pwned.push(15)>) [y](java\nscript:alert(1)) ![z](x" onerror="window.__pwned.push(16)) [[<img src=x onerror=window.__pwned.push(17)>|<b>a</b>]]'
  ];
  await p.evaluate(() => { window.__pwned = []; });
  const cspBefore = csp.length;
  const mx = await p.evaluate(async (PAY) => {
    const S = EN.app.S;
    if (!S.project) await EN.app.openDemo();
    const bid = S.project.chapters[0].blocks[0];
    EN.app.selectBlock(bid);
    const pm = document.querySelector('.ProseMirror');
    const res = { active: 0, badHref: 0 };
    window.__csp = []; document.addEventListener('securitypolicyviolation', e => window.__csp.push(window.__stage + ' ' + e.violatedDirective + ' ' + (e.sample || '')));
    for (const [i, h] of PAY.entries()) {
      window.__stage = 'pegado ' + i;
      // pegado real: evento de portapapeles con HTML y con texto
      S.editor.commands.focus('end');
      for (const [type, data] of [['text/html', h], ['text/plain', h]]) {
        window.__stage = 'pegado ' + i + ' ' + type;
        const dt = new DataTransfer(); dt.setData(type, data);
        pm.dispatchEvent(new ClipboardEvent('paste', { clipboardData: dt, bubbles: true, cancelable: true }));
        await new Promise(r => setTimeout(r, 50));
      }
      // como texto guardado del bloque (lo que traería un .zip o Drive)
      await new Promise(r => setTimeout(r, 50));
      S.texts.set(bid, h + '\n\n' + (S.texts.get(bid) || ''));
    }
    window.__stage = 'vistas';
    EN.app.syncEditorNow(); await EN.app.flushAll();
    EN.app.selectBlock(bid);
    EN.app.setView('compiled'); await new Promise(r => setTimeout(r, 300));
    const roots = [document.querySelector('.ProseMirror'), document.querySelector('#compiled')].filter(Boolean);
    for (const r of roots) {
      res.active += r.querySelectorAll('img[onerror], [onerror], [onload], [onclick], [ontoggle], script, iframe, object, embed, base, meta, svg, math, template, form, noscript, style').length;
      res.badHref += [...r.querySelectorAll('a[href], img[src]')].filter(a => /^\s*(javascript|data|vbscript)/i.test((a.getAttribute('href') || a.getAttribute('src') || '').replace(/[\s\u0000-\u001f]/g, ''))).length;
    }
    res.base = document.baseURI; await new Promise(r => setTimeout(r, 300)); res.csp = window.__csp;
    EN.app.setView('blocks');
    return res;
  }, PAY);
  await sleep(500);
  ok(!(await p.evaluate(() => window.__pwned.length)), 'mXSS y políglotas: ningún script corre (' + (await p.evaluate(() => window.__pwned.join())) + ')');
  ok(mx.active === 0, 'sin elementos ni atributos activos en editor y vista compilada (' + mx.active + ')');
  ok(mx.badHref === 0, 'sin enlaces ni imágenes javascript:/data: (' + mx.badHref + ')');
  ok(mx.base.startsWith(base), 'ningún <base> cambió la dirección de la página');
  // Al pegar HTML, ProseMirror lo lee en un documento aparte y sin scripts; el navegador igual
  // revisa la CSP al leer cada atributo on* o <base> y lo informa. Se exige que sean solo esos
  // intentos bloqueados, y solo al pegar HTML (nunca al mostrar texto guardado).
  ok(mx.csp.every(v => /text\/html (script-src-attr|base-uri)/.test(v)), 'la CSP solo frenó atributos on* y <base> al leer el HTML pegado (' + mx.csp.length + ' intentos)');
  csp.splice(cspBefore);

  console.log('12. Página de entrada (index.html)');
  {
    const qctx = await browser.createBrowserContext(); const q = await qctx.newPage(); const v = [];
    q.on('console', m => { if (/Content Security Policy|Refused to/.test(m.text())) v.push(m.text()); });
    await q.goto(base + 'index.html?x=1#h').catch(() => {}); await sleep(1200);
    ok(/tesela\.html\?x=1#h$/.test(q.url()), 'la raíz redirige a tesela.html conservando ?… y #… (' + q.url().replace(base, '') + ')');
    const meta = await fetch(base + 'index.html').then(r => r.text());
    ok(/http-equiv="Content-Security-Policy"[^>]*default-src 'none'/.test(meta), 'index.html con CSP propia');
    ok(!v.length, 'sin violaciones de CSP en la redirección: ' + v.join(' | ').slice(0, 200));
    await qctx.close();
  }

  ok(!errors.length, 'sin errores de página: ' + errors.join(' | ').slice(0, 300));
  ok(!csp.length, 'sin violaciones de CSP en el uso normal: ' + csp.join(' | ').slice(0, 300));
} finally { await browser.close(); app.close(); drive.close(); }
console.log('\n' + pass + ' pruebas OK, ' + fail + ' fallas');
process.exit(fail ? 1 : 0);
