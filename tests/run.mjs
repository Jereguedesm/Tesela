// Pruebas automáticas con jsdom (backend en memoria).
// Uso: node test/run.mjs [ruta a node_modules con jsdom]
import { createRequire } from 'node:module';
import { readFileSync } from 'node:fs';
import { createRequire as cr } from 'node:module';
const require = createRequire((process.argv[2] || '/tmp/deps/node_modules') + '/');
const { JSDOM, VirtualConsole } = require('jsdom');
const file = new URL('../tesela.html', import.meta.url).pathname;
const html = readFileSync(file, 'utf8');

const errors = [];
const vc = new VirtualConsole();
vc.on('jsdomError', e => errors.push('jsdomError: ' + (e.stack || e.message)));
vc.on('error', (...a) => errors.push('console.error: ' + a.join(' ')));
const dom = new JSDOM(html, {
  runScripts: 'dangerously', pretendToBeVisual: true, url: 'http://localhost/editor.html', virtualConsole: vc,
  beforeParse(w) {
    w.Element.prototype.scrollIntoView = function () {};
    const rect = () => ({ top: 0, left: 0, right: 0, bottom: 0, width: 0, height: 0, x: 0, y: 0 });
    w.Range.prototype.getBoundingClientRect = rect;
    w.Range.prototype.getClientRects = () => ({ length: 0, item: () => null, [Symbol.iterator]: function* () {} });
    w.document.elementFromPoint = () => null;
    // jsdom no dibuja en canvas: contexto falso que acepta todo
    const fakeCtx = new Proxy({}, { get: (t, k) => k in t ? t[k] : (typeof k === 'string' && /^(measureText)$/.test(k) ? () => ({ width: 10 }) : () => {}), set: (t, k, v) => { t[k] = v; return true; } });
    w.HTMLCanvasElement.prototype.getContext = () => fakeCtx;
    // síntesis de voz simulada
    w.__spoken = []; w.__speakDelay = 1; w.__failOnline = false;
    w.SpeechSynthesisUtterance = class { constructor(t) { this.text = t; this.lang = ''; this.voice = null; this.rate = 1; this.pitch = 1; } };
    const voices = [
      { name: 'Microsoft Elena Online (Natural) - Spanish (Argentina)', lang: 'es-AR', voiceURI: 'elena-online', localService: false },
      { name: 'Microsoft Sabina - Spanish (Mexico)', lang: 'es-MX', voiceURI: 'sabina', localService: true, default: true },
      { name: 'Microsoft Zira - English (United States)', lang: 'en-US', voiceURI: 'zira', localService: true },
      { name: 'Microsoft Aria Online (Natural) - English (United States)', lang: 'en-US', voiceURI: 'aria-online', localService: false }
    ];
    w.speechSynthesis = {
      cur: null, t: 0, getVoices: () => voices, addEventListener() {},
      cancel() { if (this.cur) { const u = this.cur; this.cur = null; clearTimeout(this.t); if (u.onerror) u.onerror({ error: 'interrupted' }); } },
      speak(u) {
        this.cur = u; w.__spoken.push({ text: u.text, voice: u.voice && u.voice.voiceURI, lang: u.lang, rate: u.rate });
        if (w.__failOnline && u.voice && !u.voice.localService) { this.t = setTimeout(() => { this.cur = null; if (u.onerror) u.onerror({ error: 'network' }); }, 1); return; }
        this.t = setTimeout(() => { if (this.cur === u) { this.cur = null; if (u.onend) u.onend(); } }, w.__speakDelay);
      }
    };
  }
});
const w = dom.window, d = w.document;
const EN = w.EN, app = EN.app, S = app.S;
const sleep = ms => new Promise(r => setTimeout(r, ms));
let pass = 0, fail = 0;
function ok(cond, msg) { if (cond) { pass++; } else { fail++; console.log('  FALLA:', msg); } }
function eq(a, b, msg) { ok(JSON.stringify(a) === JSON.stringify(b), msg + ' — esperado ' + JSON.stringify(b) + ', obtenido ' + JSON.stringify(a)); }
const compiledOrder = () => Array.from(d.querySelectorAll('#compiled .c-block')).map(e => e.dataset.block);
const outlineOrder = () => Array.from(d.querySelectorAll('#outline .block')).map(e => e.dataset.id);
const modelOrder = () => EN.Model.orderedBlockIds(S.project);
function typeInEditor(text) { S.editor.commands.focus('end'); S.editor.commands.insertContent(text); app.syncEditorNow(); }
async function confirmNextModal() { await sleep(5); const okBtn = d.querySelector('#modal [data-close="ok"]'); okBtn.click(); }

(async () => {
  await sleep(50);
  console.log('1. Carga');
  ok(!!w.Sortable && !!w.ENLib && !!EN.Compile, 'librerías embebidas cargadas');
  ok(!d.querySelector('#start').hidden, 'pantalla inicial visible');
  ok(!d.querySelector('#unsupported').hidden, 'aviso de navegador sin File System Access (jsdom no la tiene)');

  console.log('2. Proyecto nuevo en carpeta vacía');
  const store = new EN.MemoryStore('Mi novela');
  await app.openStore(store, {});
  ok(!d.querySelector('#workspace').hidden, 'espacio de trabajo visible');
  ok(store.files.has('project.json'), 'project.json creado');
  ok(store.dirs.has('.versiones') && store.dirs.has('.papelera') && store.dirs.has('bloques'), 'carpetas bloques/.versiones/.papelera');
  const pj = JSON.parse(store.files.get('project.json'));
  eq([pj.format, pj.title, pj.chapters.length, Object.keys(pj.blocks).length], ['editor-novelas', 'Mi novela', 1, 1], 'estructura inicial');
  ok(Array.isArray(pj.nodes) && Array.isArray(pj.connections) && Array.isArray(pj.characters) && Array.isArray(pj.perspectives), 'lugar reservado para nodos/conexiones');
  ok(S.current && S.editor, 'primer bloque seleccionado con editor');

  console.log('3. Escritura, Markdown y contadores');
  typeInEditor('Hola mundo, esto es una prueba.');
  const b1 = S.current;
  eq(S.texts.get(b1), 'Hola mundo, esto es una prueba.', 'texto volcado al modelo');
  eq(d.querySelector('#wcBlock').textContent, 'Bloque: 6 palabras', 'contador del bloque');
  ok(d.querySelector('#wordsTotal').textContent.startsWith('6 '), 'contador total');
  const md = '# Título\n\nUn párrafo con **negrita**, *cursiva* y ~~tachado~~.\n\n> Una cita\n\n- uno\n- dos\n\n1. a\n2. b\n\n---\n\nFinal con [enlace](https://ejemplo.com).';
  S.editor.commands.setContent(md); app.syncEditorNow();
  const out = S.texts.get(b1);
  ok(/^# Título/.test(out) && out.includes('**negrita**') && /[*_]cursiva[*_]/.test(out) && out.includes('~~tachado~~') && out.includes('> Una cita') && /- uno\n- dos/.test(out) && /1\. a\n2\. b/.test(out) && out.includes('---') && out.includes('[enlace](https://ejemplo.com)'), 'ida y vuelta de Markdown:\n' + out);
  const ed = S.editor.view.dom;
  ok(ed.querySelector('h1') && ed.querySelector('strong') && ed.querySelector('em') && ed.querySelector('s') && ed.querySelector('blockquote') && ed.querySelector('ul') && ed.querySelector('ol') && ed.querySelector('hr') && ed.querySelector('a'), 'editor visual muestra el formato');
  eq(EN.util.countWords(out), EN.util.countWords('Título Un párrafo con negrita cursiva y tachado Una cita uno dos a b Final con enlace'), 'contador ignora marcas y URL');
  // Atajos markdown en línea (input rules): "> " al inicio crea cita
  S.editor.commands.setContent(''); app.syncEditorNow();
  ok(S.texts.get(b1) === '', 'bloque vaciado');
  app.runCmd('bold'); S.editor.commands.insertContent('fuerte'); app.syncEditorNow();
  eq(S.texts.get(b1), '**fuerte**', 'botón Negrita de la barra');
  app.runCmd('blockquote'); app.syncEditorNow();
  ok(S.texts.get(b1).startsWith('> '), 'botón Cita de la barra');
  ok(d.querySelector('#toolbar [data-cmd="blockquote"]').classList.contains('on'), 'barra marca estado activo');
  S.editor.commands.setContent('Primer párrafo del bloque uno.\n\nSegundo párrafo.'); app.syncEditorNow();

  console.log('4. Capítulos, bloques y orden');
  const chA = S.project.chapters[0].id;
  const b2 = app.actions.addBlock(b1).id; typeInEditor('Bloque dos.');
  const chB = app.actions.addChapter().id;
  await sleep(5); d.activeElement && d.activeElement.blur && d.activeElement.blur();
  const b3 = S.current; typeInEditor('Bloque tres, capítulo B.');
  const b4 = app.actions.addBlock(b3).id; typeInEditor('Bloque cuatro.');
  eq(modelOrder(), [b1, b2, b3, b4], 'orden del modelo');
  eq(outlineOrder(), modelOrder(), 'índice refleja el modelo');
  app.setView('split');
  ok(d.querySelector('#workspace').dataset.view === 'split', 'vista dividida');
  eq(compiledOrder(), modelOrder(), 'texto final refleja el orden');
  eq(Array.from(d.querySelectorAll('#compiled h2.c-chtitle')).map(h => h.textContent), ['Capítulo 1', 'Capítulo 2'], 'títulos de capítulo en el texto final');
  ok(d.querySelector('#compiled .c-block p.first'), 'primer párrafo de capítulo sin sangría');

  console.log('5. Arrastre (mismos manejadores que usa SortableJS)');
  eq(S.sortables.length, 1 + S.project.chapters.length, 'una lista arrastrable por capítulo + la de capítulos');
  // mover b1 al capítulo B, posición 1 (vía el onEnd configurado en Sortable)
  const ulA = d.querySelector('.blocks[data-chapter="' + chA + '"]'), ulB = d.querySelector('.blocks[data-chapter="' + chB + '"]');
  const liB1 = d.querySelector('.block[data-id="' + b1 + '"]');
  S.sortables[1].options.onEnd({ item: liB1, from: ulA, to: ulB, oldIndex: 0, newIndex: 1 }); await sleep(5);
  eq(modelOrder(), [b2, b3, b1, b4], 'bloque movido entre capítulos');
  eq(compiledOrder(), modelOrder(), 'texto final actualizado al instante');
  eq(outlineOrder(), modelOrder(), 'índice actualizado');
  // mover capítulos: B arriba de A
  S.sortables[0].options.onEnd({ oldDraggableIndex: 1, newDraggableIndex: 0 }); await sleep(5);
  eq(S.project.chapters.map(c => c.id), [chB, chA], 'capítulos reordenados');
  eq(compiledOrder(), [b3, b1, b4, b2], 'texto final con capítulos reordenados');
  // teclado: mover bloque actual
  app.selectBlock(b4); app.actions.nudge(1);
  eq(modelOrder(), [b3, b1, b4, b2].filter(x => x !== b4).slice(0, 2).concat([b4, b2]), 'Alt+Shift+↓ cruza al capítulo siguiente');
  eq(S.project.chapters[1].blocks[0], b4, 'quedó primero del capítulo siguiente');

  console.log('6. Autoguardado y relectura');
  await app.flushAll();
  eq(d.querySelector('#saveStatus').dataset.state, 'saved', 'indicador «guardado»');
  ok(!S.saver.isDirty(), 'sin cambios pendientes');
  const re = await EN.Persist.load(store);
  eq(EN.Model.orderedBlockIds(re.project), modelOrder(), 'orden igual tras releer project.json');
  for (const id of modelOrder()) eq(re.texts.get(id), S.texts.get(id), 'texto del bloque ' + id + ' igual tras releer el .md');
  ok(store.files.get('bloques/' + b2 + '.md') === S.texts.get(b2), 'un .md por bloque con su texto');

  console.log('7. Falla de escritura: nada se pierde');
  store.failWrites = true;
  app.selectBlock(b2); typeInEditor(' Agregado mientras falla el disco.');
  await app.flushAll();
  eq(d.querySelector('#saveStatus').dataset.state, 'error', 'indicador de error');
  ok(!d.querySelector('#banner').hidden && d.querySelector('#banner').className === 'error', 'aviso visible');
  ok(S.texts.get(b2).includes('mientras falla'), 'texto sigue en memoria');
  ok(S.saver.isDirty(), 'cambio sigue pendiente');
  store.failWrites = false;
  await app.flushAll();
  eq(d.querySelector('#saveStatus').dataset.state, 'saved', 'se recupera al volver el disco');
  ok(d.querySelector('#banner').hidden, 'aviso desaparece');
  ok(store.files.get('bloques/' + b2 + '.md').includes('mientras falla'), 'texto escrito en disco');

  console.log('8. Papelera');
  const p2 = app.actions.deleteBlock(b2); await confirmNextModal(); await p2;
  ok(!S.project.blocks[b2] && S.project.trash[0].id === b2, 'bloque a la papelera');
  ok(store.files.has('.papelera/' + b2 + '.md'), 'copia en .papelera');
  await app.flushAll();
  ok(!store.files.has('bloques/' + b2 + '.md'), 'archivo original quitado después de guardar project.json');
  await app.actions.restore(b2); await app.flushAll();
  ok(S.project.blocks[b2] && store.files.get('bloques/' + b2 + '.md').includes('mientras falla'), 'bloque restaurado con su texto');
  ok(!store.files.has('.papelera/' + b2 + '.md') && !S.project.trash.length, 'papelera limpia tras restaurar');
  const p3 = app.actions.deleteChapter(chA); await confirmNextModal(); await p3; await app.flushAll();
  ok(!S.project.chapters.find(c => c.id === chA), 'capítulo borrado');
  ok(S.project.trash.length >= 1 && S.current, 'bloques del capítulo en la papelera y hay un bloque seleccionado');

  console.log('9. Del texto final al bloque');
  app.setView('compiled');
  const target = d.querySelector('#compiled .c-block[data-block="' + b1 + '"] [data-idx="1"]');
  ok(!!target, 'párrafo 2 del bloque en el texto final');
  target.dispatchEvent(new w.MouseEvent('dblclick', { bubbles: true }));
  await sleep(10);
  eq(S.current, b1, 'doble clic abre el bloque');
  eq(d.querySelector('#workspace').dataset.view, 'split', 'pasa a vista dividida para editar');
  ok(S.editor.state.selection.from > 20, 'cursor ubicado en el segundo párrafo');

  console.log('10. Idioma, temas, atajos');
  d.querySelector('#blockLang').value = 'en'; d.querySelector('#blockLang').dispatchEvent(new w.Event('change'));
  eq(S.editor.view.dom.getAttribute('lang'), 'en', 'lang del editor');
  eq(S.project.blocks[b1].lang, 'en', 'lang guardado en el bloque');
  app.renderCompiled();
  eq(d.querySelector('#compiled .c-block[data-block="' + b1 + '"]').getAttribute('lang'), 'en', 'lang en el texto final');
  S.prefs.theme = 'gris'; app.applyPrefs();
  eq(d.documentElement.dataset.theme, 'gris', 'tema gris oscuro');
  const before = modelOrder().length;
  d.dispatchEvent(new w.KeyboardEvent('keydown', { code: 'KeyN', key: 'n', altKey: true, bubbles: true }));
  eq(modelOrder().length, before + 1, 'Alt+N crea bloque');
  d.dispatchEvent(new w.KeyboardEvent('keydown', { code: 'Digit1', key: '1', altKey: true, bubbles: true }));
  eq(d.querySelector('#workspace').dataset.view, 'editor', 'Alt+1 vista editor');
  d.dispatchEvent(new w.KeyboardEvent('keydown', { code: 'KeyN', key: 'n', altKey: true, ctrlKey: true, bubbles: true }));
  eq(modelOrder().length, before + 1, 'AltGr (Ctrl+Alt) no dispara atajos');
  app.settingsPanel(); ok(d.querySelector('#modal .theme-pick'), 'panel de ajustes'); d.querySelector('#modal [data-close]').click();
  app.helpPanel(); d.querySelector('#modal [data-close]').click();
  await app.flushAll();

  console.log('10b. Ancho de columna e índice arrastrando');
  {
    app.setView('split');
    const ev = (type, x, el) => { const e = new w.MouseEvent(type, { bubbles: true, clientX: x, clientY: 100, button: 0 }); e.pointerId = 1; el.dispatchEvent(e); };
    const col = d.querySelector('#editorWrap'), pane = col.parentElement;
    col.getBoundingClientRect = () => ({ width: 600, top: 0, left: 0, right: 600, bottom: 0, height: 0 });
    Object.defineProperty(pane, 'clientWidth', { value: 1200, configurable: true });
    const right = col.querySelector('.col-handle.right');
    ev('pointerdown', 500, right); ev('pointermove', 560, right);
    eq(S.prefs.col, 96, 'tirador derecho: +60 px a cada lado = 720 px = 96 caracteres');
    ok(d.body.classList.contains('resizing-col'), 'cursor de arrastre activo');
    ev('pointerup', 560, right);
    eq(d.documentElement.style.getPropertyValue('--col'), '96ch', 'ancho aplicado a la hoja');
    if (w.localStorage) eq(JSON.parse(w.localStorage.getItem('editorNovelas.prefs.v1')).col, 96, 'ancho guardado en preferencias');
    const left = col.querySelector('.col-handle.left');
    ev('pointerdown', 500, left); ev('pointermove', 530, left); ev('pointerup', 530, left);
    eq(S.prefs.col, 72, 'tirador izquierdo hacia adentro angosta');
    ev('pointerdown', 500, right); ev('pointermove', 2000, right); ev('pointerup', 2000, right);
    eq(S.prefs.col, 140, 'no pasa del máximo');
    right.dispatchEvent(new w.MouseEvent('dblclick', { bubbles: true }));
    eq(S.prefs.col, 68, 'doble clic vuelve al ancho normal');
    app.renderCompiled();
    eq(d.querySelectorAll('#compiledCol > .col-handle').length, 2, 'tiradores también en el texto final, intactos tras redibujar');
    const sb = d.querySelector('#sidebar'); sb.getBoundingClientRect = () => ({ width: 290 });
    const sr = d.querySelector('#sideResizer');
    ev('pointerdown', 290, sr); ev('pointermove', 390, sr); ev('pointerup', 390, sr);
    eq(d.documentElement.style.getPropertyValue('--side-w'), '390px', 'índice ensanchado');
    sr.dispatchEvent(new w.MouseEvent('dblclick', { bubbles: true }));
    eq(S.prefs.sideW, 290, 'doble clic: índice al ancho normal');
  }

  console.log('11. Robustez de la carga');
  await store.writeText('bloques/b_huerfano.md', 'Texto que no estaba en project.json');
  const r2 = await EN.Persist.load(store);
  ok(r2.project.chapters.some(c => c.title === 'Recuperados' && c.blocks.includes('b_huerfano')), 'archivo huérfano recuperado');
  const bad = new EN.MemoryStore('dañado'); await bad.writeText('project.json', '{ esto no es json');
  let threw = false; try { await EN.Persist.load(bad); } catch (e) { threw = /dañado/.test(e.message); }
  ok(threw && bad.writeCount === 1, 'project.json dañado: error claro y no se escribe nada');
  const missing = JSON.parse(store.files.get('project.json')); const anyId = Object.keys(missing.blocks)[0];
  const ms = new EN.MemoryStore('x'); await ms.writeText('project.json', JSON.stringify(missing));
  const r3 = await EN.Persist.load(ms);
  ok(r3.warnings.length && r3.texts.get(anyId) === '', 'falta un .md: aviso y bloque vacío, estructura intacta');

  console.log('12. Modo prueba y cierre');
  await app.closeProject();
  ok(!d.querySelector('#start').hidden, 'vuelve a la pantalla inicial');
  await app.openDemo();
  ok(S.memory && S.project.chapters.length === 2, 'modo prueba con novela de ejemplo');
  eq(d.querySelector('#saveStatus').dataset.state, 'memory', 'indicador de modo prueba');

  console.log('13. Pantalla de inicio');
  {
    await app.closeProject();
    await sleep(20);
    ok(d.querySelectorAll('#startMosaic rect').length > 100, 'mosaico de teselas en el panel de marca');
    eq(d.querySelector('.start-brand-panel h1').textContent, 'Tesela', 'nombre Tesela');
    eq(d.title, 'Tesela', 'título de la ventana');
    ok(!d.querySelector('#startTheme'), 'el color de hoja no está en el inicio (se elige en el editor)');
    eq(d.querySelectorAll('.start-actions .sa-group').length, 2, 'acciones agrupadas: en este equipo y Google Drive');
    ok(d.querySelector('#btnNew').classList.contains('primary'), '«Empezar un proyecto nuevo…» es la acción principal');
    ok(d.querySelector('.start-help') && !d.querySelector('.start-help').open, 'nota técnica plegada');
    // Google Drive solo se muestra en los equipos donde se activó (v8.6)
    const W = dom.window, LS = W.localStorage, DR = EN.ui.drive;
    for (const k of ['tesela.drive.enabled', 'tesela.drive.used', 'tesela.drive.hint', 'tesela.drive.apiKey', 'tesela.drive.clientId', 'tesela.drive.known']) LS.removeItem(k);
    await DR.renderDriveSection();
    ok(d.querySelector('#driveGroup').hidden && d.querySelector('#driveGrid').hidden, 'Drive oculto por defecto en un equipo nuevo');
    ok(d.querySelector('.start-actions').classList.contains('solo'), 'el grupo «En este equipo» queda solo');
    ok(d.querySelector('#btnDrive').hidden, 'sin botón Drive en la barra');
    ok(!/Google Drive/.test(d.querySelector('#recentEmpty').textContent), 'el aviso de lista vacía no ofrece Drive');
    eq(d.querySelector('#btnDriveSwitch').textContent, 'Mostrar Google Drive en este equipo', 'interruptor discreto en «Cómo se guardan tus proyectos»');
    ok(!d.querySelector('#driveSwitchNote').hidden, 'explica que la conexión es privada');
    d.querySelector('#btnDriveSwitch').click(); await sleep(30);
    ok(!d.querySelector('#driveGroup').hidden && !d.querySelector('.start-actions').classList.contains('solo'), 'al activarlo aparece la sección de Drive');
    eq(LS.getItem('tesela.drive.enabled'), '1', 'queda guardado en este navegador');
    eq(d.querySelector('#btnDriveSwitch').textContent, 'Ocultar Google Drive en este equipo', 'y el interruptor ofrece ocultarlo');
    LS.removeItem('tesela.drive.enabled'); LS.setItem('tesela.drive.used', '1');
    await DR.renderDriveSection();
    ok(!d.querySelector('#driveGroup').hidden, 'se activa solo donde ya hubo una conexión');
    LS.removeItem('tesela.drive.used'); LS.setItem('tesela.drive.apiKey', 'x');
    await DR.renderDriveSection();
    ok(!d.querySelector('#driveGroup').hidden, 'y donde hay una clave guardada');
    LS.setItem('tesela.drive.enabled', '0');
    await DR.renderDriveSection();
    ok(d.querySelector('#driveGroup').hidden, 'apagado a mano manda aunque haya clave');
    LS.removeItem('tesela.drive.apiKey');
  }

  console.log('14. Versiones');
  const U = EN.ui, V = EN.Versions;
  const vstore = new EN.MemoryStore('Versionada');
  await app.openStore(vstore, {});
  await sleep(10);
  const blkA = S.current; typeInEditor('Primera versión del texto. Tiene dos oraciones.');
  const chapA = S.project.chapters[0].id;
  // guardar versión del bloque desde el panel
  U.openVersions('bloque', blkA); await sleep(20);
  ok(d.querySelector('#modal.wide .vp'), 'panel de versiones abierto');
  eq(d.querySelectorAll('#vpTabs button').length, 3, 'pestañas bloque / capítulo / obra');
  d.querySelector('#vpLabel').value = 'borrador uno';
  d.querySelector('#vpSave').click(); await sleep(30);
  const VS = app.versions();
  eq(VS.list('bloque', blkA).map(e => e.label), ['borrador uno'], 'versión del bloque guardada con nombre');
  ok([...vstore.files.keys()].some(k => k.startsWith('.versiones/bloque__' + blkA + '__')), 'archivo de versión en .versiones');
  ok(vstore.files.has('.versiones/indice.json'), 'índice de versiones');
  ok(d.querySelector('#vpContent .vp-prose p'), 'ver la versión');
  d.querySelector('[data-close="ok"]').click(); await sleep(5);
  // cambiar el texto y comparar
  S.editor.commands.setContent('Primera versión del texto, ahora corregida. Tiene dos oraciones.\n\nY un párrafo nuevo.'); app.syncEditorNow();
  U.openVersions('bloque', blkA); await sleep(20);
  d.querySelector('#vpList li[data-id]').click(); await sleep(20);
  d.querySelector('.seg button[data-m="comparar"]').click(); await sleep(30);
  ok(d.querySelector('#vpContent .diff ins') && d.querySelector('#vpContent .diff p.d-ins'), 'comparación marca lo agregado');
  ok(/\+\d/.test(d.querySelector('.d-legend').textContent), 'resumen de palabras agregadas');
  // restaurar
  d.querySelector('#vpRestore').click(); await sleep(10);
  d.querySelector('#modal [data-close="ok"]').click(); await sleep(80);
  eq(S.texts.get(blkA), 'Primera versión del texto. Tiene dos oraciones.', 'bloque restaurado');
  ok(S.editor.view.dom.textContent.includes('Tiene dos oraciones.') && !S.editor.view.dom.textContent.includes('párrafo nuevo'), 'editor muestra lo restaurado');
  ok(VS.list('bloque', blkA).some(e => e.kind === 'restore'), 'se guardó «Antes de restaurar»');
  eq(vstore.files.get('bloques/' + blkA + '.md'), 'Primera versión del texto. Tiene dos oraciones.', 'restaurado guardado en disco');
  // capítulo
  const blkB = app.actions.addBlock(blkA).id; typeInEditor('Segundo bloque original.');
  await VS.create(V.snapChapter(S.project, U.textOf, chapA, { label: 'cap uno' }));
  const blkC = app.actions.addBlock(blkB).id; typeInEditor('Bloque agregado después.');
  app.selectBlock(blkB); S.editor.commands.setContent('Segundo bloque reescrito.'); app.syncEditorNow();
  app.actions.moveBlock(blkB, chapA, 0); await sleep(5);
  const vChap = VS.list('capitulo', chapA).find(e => e.label === 'cap uno');
  await app.doRestore(vChap); await sleep(20);
  eq(S.project.chapters[0].blocks, [blkA, blkB], 'capítulo vuelve al orden de la versión');
  eq(S.texts.get(blkB), 'Segundo bloque original.', 'texto del capítulo restaurado');
  ok(!S.project.blocks[blkC] && S.project.trash.some(t => t.id === blkC), 'bloque que no estaba va a la papelera');
  ok(vstore.files.get('.papelera/' + blkC + '.md') === 'Bloque agregado después.', 'con su copia en .papelera');
  // obra
  const ch2 = app.actions.addChapter(); await sleep(5); d.activeElement && d.activeElement.blur && d.activeElement.blur();
  typeInEditor('Texto del capítulo dos.');
  const blkD = S.current;
  await app.flushAll();
  await VS.create(V.snapWork(S.project, U.textOf, { label: 'obra completa' }));
  S.project.title = 'Título cambiado'; S.saver.markProject();
  const pDel = app.actions.deleteChapter(ch2.id); await confirmNextModal(); await pDel; await app.flushAll();
  ok(!S.project.blocks[blkD] && !vstore.files.has('bloques/' + blkD + '.md'), 'capítulo dos borrado');
  await app.doRestore(VS.list('obra', 'obra').find(e => e.label === 'obra completa')); await sleep(20);
  eq(S.project.chapters.length, 2, 'obra restaurada: vuelve el capítulo');
  eq(S.project.title, 'Versionada', 'título restaurado');
  eq(S.texts.get(blkD), 'Texto del capítulo dos.', 'texto de un bloque que estaba en la papelera');
  ok(vstore.files.get('bloques/' + blkD + '.md') === 'Texto del capítulo dos.', 'su archivo vuelve a bloques/');
  ok(!S.project.trash.some(t => t.id === blkD), 'ya no figura en la papelera');
  // índice reconstruido si se pierde
  const n = VS.index.entries.length;
  vstore.files.delete('.versiones/indice.json');
  const VS2 = await new V.VersionStore(vstore).load();
  eq(VS2.index.entries.length, n, 'índice reconstruido desde los archivos');
  // automática al dejar un bloque editado
  app.selectBlock(blkD); typeInEditor(' Más texto.');
  app.selectBlock(blkA); await sleep(30);
  ok(VS.list('bloque', blkD).some(e => e.kind === 'auto'), 'versión automática al dejar un bloque editado');
  // limpieza de automáticas
  for (let i = 0; i < 18; i++) await VS.create(V.snapBlock(S.project, U.textOf, blkA, { kind: 'auto' }));
  await VS.prune('bloque', blkA, 15);
  eq(VS.list('bloque', blkA).filter(e => e.kind === 'auto').length, 15, 'se conservan 15 automáticas por bloque');
  ok(VS.list('bloque', blkA).some(e => e.label === 'borrador uno'), 'las manuales no se borran');
  // automática de la obra al abrir
  await app.closeProject();
  const autosBefore = (await new V.VersionStore(vstore).load()).list('obra', 'obra').length;
  await app.openStore(vstore, {}); await sleep(40);
  eq(app.versions().list('obra', 'obra').length, autosBefore, 'no repite la automática de la obra si la última es reciente');
  // diff unitario
  const rows = V.diffParagraphs(['uno dos tres', 'igual'], ['uno dos cuatro', 'igual', 'nuevo']);
  eq(rows.map(r => r.type), ['mod', 'eq', 'ins'], 'diff por párrafos');
  ok(rows[0].parts.some(p => p[0] === -1 && p[1] === 'tres') && rows[0].parts.some(p => p[0] === 1 && p[1] === 'cuatro'), 'diff por palabras');

  console.log('15. Exportar DOCX');
  {
    app.selectBlock(blkA);
    S.editor.commands.setContent('Párrafo con **negrita**, _cursiva_ y ~~tachado~~ y un [enlace](https://ejemplo.com).\n\nSegundo párrafo.\n\n> Una cita.\n\n- uno\n- dos\n\n---\n\n## Un subtítulo\n\nDespués del subtítulo.'); app.syncEditorNow();
    S.project.blocks[blkB].lang = 'en';
    const bytes = app.exportDocxBytes({ scope: 'obra', font: 'Palatino Linotype', sizePt: 12, line: 1.5 });
    const files = w.ENLib.unzipSync(bytes);
    const names = Object.keys(files);
    ok(['[Content_Types].xml', '_rels/.rels', 'word/document.xml', 'word/styles.xml', 'word/_rels/document.xml.rels', 'word/footer1.xml'].every(n => names.includes(n)), 'partes del DOCX');
    let wellFormed = true;
    for (const n of names) { const doc = new w.DOMParser().parseFromString(w.ENLib.strFromU8(files[n]), 'application/xml'); if (doc.getElementsByTagName('parsererror').length) { wellFormed = false; console.log('  XML inválido en', n); } }
    ok(wellFormed, 'todo el XML del DOCX está bien formado');
    const docXml = w.ENLib.strFromU8(files['word/document.xml']);
    ok(docXml.includes('<w:b/>') && docXml.includes('<w:i/>') && docXml.includes('<w:strike/>') && docXml.includes('<w:hyperlink'), 'formato y enlace en el DOCX');
    ok(docXml.includes('w:val="Cita"') && docXml.includes('w:val="Separador"') && docXml.includes('w:val="Subtitulo2"') && docXml.includes('w:val="TituloCapitulo"'), 'estilos de párrafo');
    ok(docXml.includes('<w:lang w:val="en-US"/>'), 'idioma inglés del bloque en el DOCX');
    ok(w.ENLib.strFromU8(files['word/styles.xml']).includes('w:ascii="Palatino Linotype"'), 'tipografía elegida');
    require('fs').writeFileSync('/tmp/tesela_prueba.docx', Buffer.from(bytes));
    const chBytes = app.exportDocxBytes({ scope: 'capitulo' });
    const chXml = w.ENLib.strFromU8(w.ENLib.unzipSync(chBytes)['word/document.xml']);
    ok(!chXml.includes('Texto del capítulo dos'), 'exportar solo el capítulo actual');
  }

  console.log('16. Exportar PDF (vista de impresión)');
  {
    let printed = 0; w.print = () => { printed++; };
    app.exportPdf({ scope: 'obra', font: 'Garamond', sizePt: 11, page: 'A5' });
    await sleep(80);
    eq(printed, 1, 'abre el diálogo de impresión');
    const area = d.querySelector('#printArea');
    ok(area && area.querySelectorAll('section.c-chapter').length === 2 && area.querySelector('h1.c-title'), 'vista de impresión con portada y capítulos');
    ok(d.querySelector('#printStyle').textContent.includes('size: A5') && d.querySelector('#printStyle').textContent.includes('"Garamond"'), 'tamaño de página y tipografía');
    w.dispatchEvent(new w.Event('afterprint'));
    ok(!d.querySelector('#printArea') && !d.body.classList.contains('printing'), 'se limpia al terminar');
    EN.ui.openExport(); await sleep(10);
    ok(d.querySelector('#modal input[name="xFormat"][value="pdf"]'), 'diálogo de exportación');
    ok(!d.querySelector('#modal input[name="xFormat"][value="gdocs"]'), 'con Drive oculto no se ofrece exportar a Google Docs');
    d.querySelector('#modal [data-close="cancel"]').click();
  }

  console.log('17. Mapa, fichas y enlaces [[…]]');
  const Gr = EN.Graph;
  const mstore = new EN.MemoryStore('Mapa');
  await app.openStore(mstore, {}); await sleep(10);
  const mb1 = S.current;
  typeInEditor('Vio a [[Ana]] en la cocina.');
  eq(S.texts.get(mb1), 'Vio a [[Ana]] en la cocina.', 'el .md guarda [[Ana]] legible (sin escapes)');
  eq(EN.util.countWords(S.texts.get(mb1)), 6, 'las palabras de un enlace cuentan una vez');
  let g = Gr.build(S.project, EN.ui.textOf);
  ok(g.nodes.some(n => n.id === 'g:ana' && n.kind === 'ghost'), 'enlace sin ficha aparece como nodo punteado');
  ok(d.querySelector('#editorMount .wl.wl-missing'), 'el editor marca el enlace sin ficha');
  const ana = Gr.addEntity(S.project, { name: 'Ana', type: 'personaje', aliases: ['la tía'] });
  S.resolver = null; S.editor.view.dispatch(S.editor.state.tr.setMeta('x', 1));
  ok(d.querySelector('#editorMount .wl') && !d.querySelector('#editorMount .wl-missing'), 'con ficha, el enlace se resalta normal');
  g = Gr.build(S.project, EN.ui.textOf);
  ok(g.links.some(l => l.kind === 'mention' && l.source === mb1 && l.target === ana.id), 'mención bloque → ficha');
  // autocompletado
  S.editor.commands.setContent('Habló con la tía y con '); S.editor.commands.focus('end');
  S.editor.commands.insertContent('[[An');
  await sleep(10);
  const acEl = d.querySelector('#wikiAC');
  ok(acEl && !acEl.hidden && acEl.textContent.includes('Ana'), 'al tipear [[ aparece el autocompletado');
  S.editor.view.dom.dispatchEvent(new w.KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true }));
  app.syncEditorNow();
  ok(S.texts.get(mb1).endsWith('[[Ana]]'), 'Enter completa [[Ana]]: ' + S.texts.get(mb1));
  ok(acEl.hidden, 'el autocompletado se cierra');
  S.editor.commands.insertContent(' y [[la t'); await sleep(5);
  ok(acEl.textContent.includes('la tía'), 'sugiere también los alias');
  S.editor.view.dom.dispatchEvent(new w.KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }));
  S.editor.commands.setContent('Vio a [[Ana]] en la cocina. Después, [[la tía|su tía]] se fue a [[Casa del río]].'); app.syncEditorNow();
  // texto final y exportación sin corchetes
  app.setView('compiled'); await sleep(400);
  ok(d.querySelector('#compiled').textContent.includes('Vio a Ana en la cocina. Después, su tía se fue a Casa del río.'), 'el texto final muestra los nombres sin [[ ]]: ' + d.querySelector('#compiled').textContent.slice(0, 300));
  const docx3 = w.ENLib.strFromU8(w.ENLib.unzipSync(app.exportDocxBytes({ scope: 'obra' }))['word/document.xml']);
  ok(!docx3.includes('[[') && docx3.includes('su tía'), 'el DOCX tampoco lleva [[ ]]');
  // vista Mapa
  const mb2 = app.actions.addBlock(mb1).id; typeInEditor('Otra escena con [[Ana]].');
  app.setView('mapa'); await sleep(40);
  const gs = EN.ui.graph.state;
  ok(d.querySelector('#workspace').dataset.view === 'mapa' && gs.visible, 'vista Mapa');
  ok(gs.nodes.some(n => n.id === ana.id) && gs.nodes.some(n => n.id === mb1) && gs.nodes.some(n => n.kind === 'chapter') && gs.nodes.some(n => n.id === 'g:casa del rio'), 'nodos: capítulo, bloques, ficha y enlace sin ficha');
  ok(d.querySelectorAll('#gFilters .chip').length >= 4, 'filtros por tipo');
  // filtro
  d.querySelector('#gFilters .chip[data-f="block"]').click(); await sleep(5);
  ok(!gs.nodes.some(n => n.kind === 'block'), 'filtro: sin bloques');
  d.querySelector('#gFilters .chip[data-f="block"]').click(); await sleep(5);
  ok(gs.nodes.some(n => n.kind === 'block'), 'filtro: vuelven los bloques');
  // búsqueda
  const gsearch = d.querySelector('#gSearch'); gsearch.value = 'ANA'; gsearch.dispatchEvent(new w.Event('input'));
  ok(gs.matches && gs.matches.has(ana.id), 'búsqueda sin mayúsculas ni acentos');
  gsearch.value = ''; gsearch.dispatchEvent(new w.Event('input'));
  // simulación y posiciones guardadas
  gs.sim.stop(); for (let i = 0; i < 300; i++) gs.sim.tick(); EN.ui.graph.savePositions();
  ok(Object.keys(S.project.graph.positions).length >= 4, 'posiciones guardadas en project.json');
  await app.flushAll();
  ok(JSON.parse(mstore.files.get('project.json')).graph.positions[ana.id], 'posiciones escritas en disco');
  // ficha lateral, conexión manual y renombrar
  EN.ui.graph.select(ana.id); await sleep(5);
  ok(d.querySelector('#gPanel:not([hidden]) #gpName'), 'clic en una ficha abre su panel');
  ok(d.querySelector('#gPanel').textContent.includes('Aparece en (2)'), 'lista dónde aparece');
  d.querySelector('#gpTarget').value = 'Capítulo 1 · Capítulo'; d.querySelector('#gpLabel').value = 'protagonista de';
  d.querySelector('#gpConnect').click(); await sleep(5);
  ok(S.project.connections.some(c => c.from === ana.id && c.label === 'protagonista de'), 'conexión manual con etiqueta');
  ok(gs.links.some(l => l.kind === 'manual'), 'la conexión se dibuja en el mapa');
  const nameEl = d.querySelector('#gpName'); nameEl.value = 'Anabel'; nameEl.dispatchEvent(new w.Event('blur'));
  await sleep(20);
  ok(S.texts.get(mb1).includes('[[Anabel]]') && S.texts.get(mb1).includes('[[la tía|su tía]]') && S.texts.get(mb2).includes('[[Anabel]]'), 'renombrar la ficha actualiza sus menciones');
  eq(Gr.entity(S.project, ana.id).name, 'Anabel', 'ficha renombrada');
  // crear ficha desde un enlace sin ficha
  EN.ui.graph.select('g:casa del rio'); await sleep(5);
  d.querySelector('#gPanel [data-create="lugar"]').click(); await sleep(10);
  ok(S.project.entities.some(e => e.name === 'Casa del río' && e.type === 'lugar'), 'crear ficha desde un enlace sin ficha');
  // Shift+arrastrar: diálogo de conexión
  EN.ui.graph.state.drag = null;
  // momento en la historia
  app.setView('editor'); app.selectBlock(mb2);
  d.querySelector('#notesBox').open = true;
  d.querySelector('#blockWhen').value = 'día 3'; d.querySelector('#blockWhen').dispatchEvent(new w.Event('input'));
  eq(S.project.blocks[mb2].story.when, 'día 3', 'momento en la historia guardado en el bloque');
  // Ctrl+clic en un enlace del editor abre el mapa en esa ficha
  app.selectBlock(mb1);
  const wlEl = d.querySelector('#editorMount .wl');
  ok(!!wlEl, 'enlace resaltado en el editor');

  console.log('18. Logo: volver al inicio guardando');
  {
    app.selectBlock(mb2); typeInEditor(' Último cambio.');
    d.querySelector('#brandHome').click(); await sleep(60);
    ok(!d.querySelector('#start').hidden, 'el logo vuelve al inicio');
    ok(mstore.files.get('bloques/' + mb2 + '.md').endsWith('Último cambio.'), 'guardó lo pendiente antes de salir');
    await app.openStore(mstore, {}); await sleep(20);
    eq(S.current, mb2, 'al reabrir vuelve al bloque donde estaba');
    mstore.failWrites = true;
    typeInEditor(' Cambio que no se puede guardar.');
    d.querySelector('#brandHome').click(); await sleep(60);
    ok(d.querySelector('#start').hidden && d.querySelector('#modal h2').textContent.includes('No se pudo guardar'), 'si falla el guardado avisa y no sale');
    d.querySelector('#modal [data-close="ok"]').click(); await sleep(5);
    ok(!d.querySelector('#workspace').hidden, 'se queda en el proyecto');
    mstore.failWrites = false; await app.flushAll();
    ok(mstore.files.get('bloques/' + mb2 + '.md').includes('no se puede guardar'), 'al volver el disco se guarda');
  }

  console.log('19. Novela larga (rendimiento)');
  {
    const big = new EN.MemoryStore('Larga');
    const bp = await EN.Persist.init(big, 'Novela larga');
    bp.chapters = []; bp.blocks = {};
    const ents = [];
    for (let i = 0; i < 80; i++) ents.push(Gr.addEntity(bp, { name: 'Personaje ' + i, type: Gr.TYPES[i % 5].id }));
    let seedr = 7; const rnd = () => (seedr = (seedr * 16807) % 2147483647) / 2147483647;
    const lorem = 'La tarde caía sobre el río mientras alguien recordaba otra época de la casa. ';
    for (let c = 0; c < 40; c++) {
      const ch = EN.Model.addChapter(bp, 'Capítulo ' + (c + 1));
      for (let b = 0; b < 15; b++) {
        const blk = EN.Model.addBlock(bp, ch.id);
        let t = '';
        for (let pgh = 0; pgh < 6; pgh++) t += lorem.repeat(4) + ' [[Personaje ' + Math.floor(rnd() * 80) + ']] y [[Personaje ' + Math.floor(rnd() * 80) + ']].\n\n';
        await big.writeText(blk.file, t);
      }
    }
    for (let i = 0; i < 60; i++) Gr.addConnection(bp, ents[i].id, ents[(i * 7) % 80].id, 'vínculo');
    await big.writeText('project.json', EN.Model.serializeProject(bp));
    await app.closeProject();
    let t0 = Date.now();
    await app.openStore(big, {}); await sleep(20);
    const tOpen = Date.now() - t0;
    t0 = Date.now(); const gb = Gr.build(S.project, EN.ui.textOf); const tBuild = Date.now() - t0;
    app.setView('mapa'); await sleep(30);
    const gst = EN.ui.graph.state; gst.sim.stop();
    t0 = Date.now(); for (let i = 0; i < 300; i++) gst.sim.tick(); const tSim = Date.now() - t0;
    t0 = Date.now(); for (let i = 0; i < 20; i++) EN.ui.graph.state.raf = 0, EN.ui.graph.rebuild(false); const tReb = (Date.now() - t0) / 20;
    console.log('   ' + gb.nodes.length + ' nodos, ' + gb.links.length + ' aristas · abrir ' + tOpen + ' ms · armar grafo ' + tBuild + ' ms · 300 pasos de simulación ' + tSim + ' ms · reconstruir ' + tReb.toFixed(0) + ' ms');
    ok(gb.nodes.length > 700, 'novela de 600 bloques y 80 fichas');
    ok(tBuild < 1500 && tSim < 8000, 'el mapa se arma en tiempos razonables');
    app.setView('editor');
  }

  console.log('20. Línea de tiempo y arcos');
  {
    const T = EN.Timeline;
    // rendimiento con la novela larga abierta (600 bloques)
    S.project.chapters.forEach((ch, ci) => ch.blocks.forEach((id, bi) => { const bb = S.project.blocks[id]; if (!bb) return; bb.story = bb.story || { when: '' }; bb.story.when = bi === 0 ? String(1950 + ((ci * 37) % 60)) : (bi % 5 === 0 ? 'tres años antes' : ''); }));
    let t0 = Date.now(); const bigData = T.compute(S.project); const bigArcs = T.arcs(S.project, EN.ui.textOf, bigData); const tTl = Date.now() - t0;
    app.setView('tiempo'); await sleep(20);
    const tst = EN.ui.timeline.state;
    t0 = Date.now(); for (let i = 0; i < 10; i++) { tst.raf = 0; EN.ui.timeline.render(); } const tDraw = (Date.now() - t0) / 10;
    console.log('   600 bloques: calcular orden, saltos y ' + bigArcs.arcs.length + ' arcos ' + tTl + ' ms · dibujar ' + tDraw.toFixed(0) + ' ms');
    ok(tTl < 2000 && bigData.jumps.length > 10, 'línea de tiempo de una novela larga en tiempo razonable');
    app.setView('editor');
    await app.closeProject();

    const ts = new EN.MemoryStore('Tiempo');
    await app.openStore(ts, {}); await sleep(10);
    const P = () => S.project;
    const c1 = P().chapters[0].id;
    const t1 = S.current; P().blocks[t1].title = 'Llegada'; typeInEditor('Llega al pueblo. Ve a [[Ana]].');
    const t2 = app.actions.addBlock(t1).id; typeInEditor('Se instala en la casa.');
    const c2 = app.actions.addChapter().id; await sleep(5); d.activeElement && d.activeElement.blur && d.activeElement.blur();
    const t3 = S.current; typeInEditor('Ana de chica, en el río.');
    const t4 = app.actions.addBlock(t3).id; typeInEditor('La misma tarde, la tormenta.');
    const t5 = app.actions.addBlock(t4).id; typeInEditor('Un año después recuerda la [[Llegada]] y a [[Ana]].');
    EN.Graph.addEntity(P(), { name: 'Ana', type: 'personaje' });
    const setWhen = (id, w) => { P().blocks[id].story.when = w; };
    setWhen(t1, 'marzo de 1990'); setWhen(t2, 'al día siguiente'); setWhen(t3, '1975'); setWhen(t5, 'un año después');
    const rel = T.compute(P());
    ok(Math.abs(rel.info.get(t5).key / 365.25 - 1976) < 0.1, 'lo relativo se mide desde la escena anterior (que hereda 1975): ' + (rel.info.get(t5).key / 365.25).toFixed(2));
    setWhen(t5, '1991');
    const data = T.compute(P());
    eq(data.reading, [t1, t2, t3, t4, t5], 'orden de lectura');
    eq(data.story, [t3, t4, t1, t2, t5], 'orden de la historia por los momentos (sin momento: sigue al anterior)');
    const back = data.jumps.find(j => j.to === t3), fwd = data.jumps.find(j => j.to === t5);
    ok(back && back.dir === 'atras' && /15 años/.test(back.dist), 'salto atrás detectado con distancia: ' + (back && back.dist));
    ok(fwd && fwd.dir === 'adelante', 'salto adelante detectado');
    const ar = T.arcs(P(), EN.ui.textOf, data).arcs;
    ok(ar.some(a => a.kind === 'salto'), 'arcos de continuidad temporal');
    ok(ar.some(a => a.kind === 'enlace' && a.a === t1 && a.b === t5), 'arco por [[Llegada]] (enlace a un bloque)');
    ok(ar.some(a => a.kind === 'ficha' && a.a === t1 && a.b === t5), 'arco entre apariciones de Ana');
    EN.Graph.addConnection(P(), t2, t4, 'eco');
    ok(T.arcs(P(), EN.ui.textOf, T.compute(P())).arcs.some(a => a.kind === 'conexion' && a.label === 'eco'), 'arco por conexión del mapa');
    // vista
    app.setView('tiempo'); await sleep(20);
    const tst2 = EN.ui.timeline.state;
    ok(d.querySelector('#workspace').dataset.view === 'tiempo' && tst2.visible, 'vista Línea de tiempo');
    ok(d.querySelectorAll('#tlToolbar .chip').length === 4 && d.querySelector('#tlEntity option[value]:not([value=""])'), 'filtros por tipo de conexión y por ficha');
    // clic en un bloque del eje abre el bloque
    const y0 = Math.round(tst2.h * 0.6); const x4 = 30 + tst2.pos.get(t4).xc * ((tst2.w - 60) / tst2.world) * tst2.k + tst2.tx;
    const ptr = (type, x, y) => { const e = new w.MouseEvent(type, { bubbles: true, clientX: x, clientY: y, button: 0 }); e.pointerId = 1; d.querySelector('#tlCanvas').dispatchEvent(e); };
    ptr('pointermove', x4, y0);
    ok(!d.querySelector('#tlTip').hidden && d.querySelector('#tlTip').textContent.includes('tormenta'), 'al pasar el mouse muestra el bloque');
    ptr('pointerdown', x4, y0); ptr('pointerup', x4, y0); await sleep(10);
    eq(S.current, t4, 'clic en el eje abre el bloque');
    eq(d.querySelector('#workspace').dataset.view, 'editor', 'vuelve al editor');
    // momento desde el editor
    d.querySelector('#blockWhen').value = 'esa misma tarde'; d.querySelector('#blockWhen').dispatchEvent(new w.Event('input'));
    ok(T.parseWhen(P().blocks[t4].story.when).kind === 'rel', 'momento escrito en el editor');
    // dos ejes
    app.setView('tiempo'); await sleep(10);
    d.querySelector('#tlMode button[data-v="ejes"]').click(); await sleep(10);
    eq(S.prefs.timeline.mode, 'ejes', 'vista de dos ejes');
    // orden de la historia: lista editable y orden manual
    d.querySelector('#tlMode button[data-v="orden"]').click(); await sleep(10);
    const rows = () => Array.from(d.querySelectorAll('#tlList li')).map(li => li.dataset.id);
    eq(rows(), [t3, t4, t1, t2, t5], 'lista en orden de la historia');
    ok(d.querySelectorAll('.tl-jumps li').length === 2, 'lista de saltos');
    const in2 = d.querySelector('.tl-when[data-when="' + t2 + '"]'); in2.value = '1974'; in2.dispatchEvent(new w.Event('change')); await sleep(5);
    eq(rows()[0], t2, 'cambiar el momento reordena');
    // arrastre manual (mismo manejador que usa SortableJS)
    const list = d.querySelector('#tlList'); const liT5 = list.querySelector('li[data-id="' + t5 + '"]'); list.insertBefore(liT5, list.firstChild);
    tst2.sortable.options.onEnd({}); await sleep(10);
    eq(P().timeline.mode, 'manual', 'arrastrar pasa a orden manual');
    eq(rows()[0], t5, 'orden manual respetado');
    await app.flushAll();
    const pj4 = JSON.parse(ts.files.get('project.json'));
    eq(pj4.timeline.order[0], t5, 'orden manual guardado en project.json');
    ok(pj4.blocks[t2].story.when === '1974', 'momentos guardados en project.json');
    // un bloque nuevo en modo manual se ubica después de su anterior en lectura
    app.setView('editor'); app.selectBlock(t1); const t6 = app.actions.addBlock(t1).id;
    const dd = T.compute(P()); eq(dd.story[dd.story.indexOf(t1) + 1], t6, 'bloque nuevo sigue a su anterior también en la historia');
    app.setView('tiempo'); await sleep(10);
    d.querySelector('#tlAuto').click(); await sleep(5);
    eq(P().timeline.mode, 'auto', 'volver a ordenar por los momentos');
    // filtro por ficha resalta sus apariciones
    d.querySelector('#tlMode button[data-v="arcos"]').click(); await sleep(5);
    const sel = d.querySelector('#tlEntity'); sel.value = sel.querySelector('option[value]:not([value=""])').value; sel.dispatchEvent(new w.Event('change'));
    ok(S.prefs.timeline.entity, 'seguir a una ficha');
    sel.value = ''; sel.dispatchEvent(new w.Event('change'));
    app.setView('editor');
  }

  console.log('21. Lector en voz alta');
  {
    const R = EN.ui.reader;
    eq(R.sentences('El Sr. Gómez llegó. Vio a la tía, que no dijo nada. ¿Por qué?'), ['El Sr. Gómez llegó.', 'Vio a la tía, que no dijo nada.', '¿Por qué?'], 'frases sin cortar en abreviaturas');
    ok(R.sentences('palabra '.repeat(80)).every(s => s.length <= 262), 'frases muy largas se parten');
    await app.closeProject();
    const rs = new EN.MemoryStore('Lectura');
    await app.openStore(rs, {}); await sleep(10);
    const r1 = S.current;
    S.editor.commands.setContent('# Llegada\n\nEl Sr. Gómez llegó. Vio a [[Ana|la tía]] en el **río**.\n\nSegundo párrafo.'); app.syncEditorNow();
    const r2 = app.actions.addBlock(r1).id; typeInEditor('Dear Inés. I never meant to stay.');
    S.project.blocks[r2].lang = 'en';
    app.actions.addChapter(); await sleep(5); d.activeElement && d.activeElement.blur && d.activeElement.blur();
    typeInEditor('Capítulo dos texto.');
    app.selectBlock(r1);
    const units = R.buildUnits('obra');
    eq(units.map(u => u.text), ['Llegada', 'El Sr. Gómez llegó.', 'Vio a la tía en el río.', 'Segundo párrafo.', 'Dear Inés.', 'I never meant to stay.', 'Capítulo 2', 'Capítulo dos texto.'], 'lee el texto final: sin marcas, enlaces con su nombre visible, títulos de capítulo');
    eq(R.buildUnits('capitulo').length, 6, 'alcance capítulo');
    eq(R.buildUnits('bloque').length, 4, 'alcance bloque');
    // desde el cursor
    S.editor.commands.setTextSelection(S.editor.state.doc.content.size - 2);
    eq(R.buildUnits('bloque')[0].text, 'Segundo párrafo.', 'empieza desde el párrafo del cursor');
    S.editor.commands.setTextSelection(1);
    // voces: locales por defecto, inglés con voz inglesa
    R.loadVoices();
    eq(R.voiceFor('es').voiceURI, 'sabina', 'voz española local por defecto');
    eq(R.voiceFor('en').voiceURI, 'zira', 'voz inglesa para bloques en inglés');
    // reproducir la obra
    w.__spoken.length = 0;
    d.querySelector('#btnRead').click(); await sleep(5);
    ok(!d.querySelector('#reader').hidden && d.querySelector('#rdScope'), 'control del lector');
    const scope = d.querySelector('#rdScope'); scope.value = 'obra'; scope.dispatchEvent(new w.Event('change'));
    d.querySelector('#reader .rd-play').click();
    for (let t = 0; t < 60 && R.state.playing; t++) await sleep(100);
    eq(w.__spoken.map(x => x.text), units.map(u => u.text), 'lee todo en orden');
    eq(w.__spoken.filter(x => x.lang.startsWith('en')).map(x => x.voice), ['zira', 'zira'], 'el bloque en inglés se lee con voz inglesa');
    ok(!R.state.playing && !R.state.units.length, 'al terminar se detiene');
    // pausa y continuar en la misma frase
    w.__speakDelay = 60; w.__spoken.length = 0;
    app.selectBlock(r1); S.editor.commands.setTextSelection(1);
    R.play(); await sleep(150);
    R.pause(); const at = R.state.i;
    ok(!R.state.playing && at > 0, 'pausa');
    const before = w.__spoken.length;
    R.play(); await sleep(10);
    eq(w.__spoken[before].text, R.state.units[at].text, 'continúa desde la frase donde pausó');
    R.pause();
    // párrafo siguiente y anterior
    R.state.i = 1; R.jumpPara(1); eq(R.state.units[R.state.i].text, 'Segundo párrafo.', 'párrafo siguiente');
    R.jumpPara(-1); eq(R.state.units[R.state.i].text, 'El Sr. Gómez llegó.', 'párrafo anterior (al principio del párrafo actual va al anterior)');
    // resaltado en el texto final
    app.setView('split'); await sleep(400); app.renderCompiled();
    R.state.i = 3; R.jumpPara(0 + 1); R.jumpPara(-1);
    ok(d.querySelector('#compiled .reading-para') || (w.CSS && w.CSS.highlights), 'resalta el párrafo que se lee');
    R.stop(); ok(!d.querySelector('.reading-para') && !R.state.units.length, 'detener limpia');
    // voz en línea sin conexión: cae a una voz local
    S.prefs.reader.voices.es = 'elena-online'; w.__failOnline = true; w.__speakDelay = 1; w.__spoken.length = 0;
    app.selectBlock(r1); S.editor.commands.setTextSelection(1);
    R.play(); await sleep(300); R.stop();
    ok(w.__spoken[0].voice === 'elena-online' && w.__spoken.some(x => x.voice === 'sabina'), 'si la voz en línea falla, sigue con la local');
    eq(S.prefs.reader.voices.es, 'elena-online', 'tu elección de voz se conserva para cuando vuelva internet');
    w.__failOnline = false;
    // preferencias
    d.querySelector('#reader [data-r="settings"]').click(); await sleep(5);
    ok(d.querySelector('#rdSettings select[data-lang="en"]') && d.querySelector('#rdSettings').textContent.includes('en línea'), 'elegir voz por idioma, marcando las en línea');
    const rate = d.querySelector('#rdRate'); rate.value = '1.3'; rate.dispatchEvent(new w.Event('input'));
    eq(S.prefs.reader.rate, 1.3, 'velocidad guardada');
    // atajo
    d.dispatchEvent(new w.KeyboardEvent('keydown', { code: 'KeyL', key: 'l', altKey: true, bubbles: true })); await sleep(5);
    ok(R.state.playing, 'Alt+L lee'); eq(w.__spoken[w.__spoken.length - 1].rate, 1.3, 'con la velocidad elegida');
    d.dispatchEvent(new w.KeyboardEvent('keydown', { code: 'KeyL', key: 'L', altKey: true, shiftKey: true, bubbles: true })); await sleep(5);
    ok(!R.state.playing, 'Alt+Shift+L detiene');
    d.querySelector('#reader [data-r="close"]').click();
    app.setView('editor');
  }

  console.log('22. Raya con --');
  {
    await app.closeProject();
    const ds = new EN.MemoryStore('Rayas');
    await app.openStore(ds, {}); await sleep(10);
    const typeChars = str => {
      const view = S.editor.view;
      for (const ch of str) {
        const from = view.state.selection.from, to = view.state.selection.to;
        const handled = view.someProp('handleTextInput', f => f(view, from, to, ch, () => view.state.tr.insertText(ch, from, to)));
        if (!handled) view.dispatch(view.state.tr.insertText(ch, from, to));
      }
    };
    S.editor.commands.focus('end');
    typeChars('Dijo --sin mirar-- que no');
    app.syncEditorNow();
    eq(S.texts.get(S.current), 'Dijo —sin mirar— que no', '-- se convierte en raya');
    S.editor.commands.setContent(''); S.editor.commands.focus('end');
    typeChars('a--');
    const ev = new w.KeyboardEvent('keydown', { key: 'z', code: 'KeyZ', ctrlKey: true, bubbles: true, cancelable: true });
    S.editor.view.dom.dispatchEvent(ev);
    app.syncEditorNow();
    eq(S.texts.get(S.current), 'a--', 'Ctrl+Z inmediato deshace la conversión');
    S.prefs.dash = 'en'; EN.ui.createEditorFor(S.current); S.editor.commands.setContent(''); S.editor.commands.focus('end');
    typeChars('1990--2000'); app.syncEditorNow();
    eq(S.texts.get(S.current), '1990–2000', 'opción: -- da guion medio');
    S.prefs.dash = 'em'; EN.ui.createEditorFor(S.current); S.editor.commands.setContent(''); S.editor.commands.focus('end');
    typeChars('---'); app.syncEditorNow();
    ok(S.editor.getJSON().content.some(n => n.type === 'horizontalRule'), '--- al inicio sigue siendo separador de escena');
    app.settingsPanel(); await sleep(5);
    ok(d.querySelector('#sDash') && d.querySelector('#sDash').options.length === 2, 'opción de guion en Hoja y tipografía');
    EN.ui.closeModal();
  }

  console.log('23. Diccionario y sinónimos');
  {
    const Dc = EN.Dict;
    ok(!Dc.has('es') && !Dc.has('en'), 'sin diccionarios instalados');
    await EN.ui.dict.open(); await sleep(5);
    ok(d.querySelector('#dictPanel .dict-install .dict-pick'), 'el panel ofrece instalar los diccionarios');
    EN.ui.dict.close();
    const nfs = await import('node:fs');
    for (const l of ['es', 'en']) eq(await EN.ui.dict.installBytes(new w.Uint8Array(nfs.readFileSync(new URL('../dic/tesela-dic-' + l + '.json.gz', import.meta.url)))), l, 'instala diccionario ' + l);
    let badErr = ''; try { await EN.ui.dict.installBytes(new w.Uint8Array([1, 2, 3])); } catch (e) { badErr = e.message; }
    ok(/no es un diccionario/.test(badErr), 'rechaza un archivo que no es diccionario');
    {
      const mkFile = (name, buf) => ({ kind: 'file', name, getFile: async () => ({ name, arrayBuffer: async () => buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength) }) });
      const esBuf = nfs.readFileSync(new URL('../dic/tesela-dic-es.json.gz', import.meta.url));
      const sub = { kind: 'directory', name: 'Tesela', entries: async function* () { yield ['tesela-dic-es.json.gz', mkFile('tesela-dic-es.json.gz', esBuf)]; yield ['otro.txt', mkFile('otro.txt', Buffer.from('x'))]; } };
      const root = { kind: 'directory', name: 'Descargas', entries: async function* () { yield ['Tesela', sub]; } };
      eq(await EN.ui.dict.installFolder(root), ['es'], 'carga los diccionarios que encuentra en la carpeta elegida');
    }
    ok(Dc.has('es') && Dc.has('en'), 'diccionarios cargados');
    eq(Dc.lookup('es', 'casas').lemma, 'casa', 'plural español a singular');
    eq(Dc.lookup('es', 'corriendo').lemma, 'correr', 'gerundio a infinitivo');
    eq(Dc.lookup('es', 'tristes').lemma, 'triste', 'plural de adjetivo');
    ok(Dc.synonyms(Dc.lookup('es', 'casa')).includes('vivienda'), 'sinónimos de casa');
    eq(Dc.lookup('en', 'ran').lemma, 'run', 'excepción inglesa ran → run');
    eq(Dc.lookup('en', 'houses').lemma, 'house', 'plural inglés');
    const hz = Dc.lookup('en', 'happy');
    ok(hz.senses.length && hz.senses[0].def && Dc.synonyms(hz).includes('glad'), 'definición y sinónimos en inglés');
    ok(!Dc.lookup('es', 'xyzqw').lemma, 'palabra inexistente');
    const Ui = EN.ui.dict;
    eq(Ui.matchCase('Casa', 'vivienda'), 'Vivienda', 'conserva mayúscula inicial');
    eq(Ui.matchCase('CASA', 'hogar'), 'HOGAR', 'conserva mayúsculas');
    S.editor.commands.setContent('La **casa** era triste.'); app.syncEditorNow();
    S.editor.commands.setTextSelection(6);
    eq(Ui.wordAt(S.editor).text, 'casa', 'palabra bajo el cursor');
    d.dispatchEvent(new w.KeyboardEvent('keydown', { code: 'KeyS', key: 's', altKey: true, bubbles: true })); await sleep(5);
    const panel = d.querySelector('#dictPanel');
    ok(!panel.hidden && panel.querySelectorAll('.dict-syn').length > 5, 'Alt+S abre el panel con sinónimos');
    ok(panel.textContent.includes('Significados') && panel.textContent.includes('OpenThesaurus'), 'muestra significados y licencia');
    const chip = Array.from(panel.querySelectorAll('.dict-syn')).find(b => b.dataset.w === 'vivienda');
    chip.click(); app.syncEditorNow();
    eq(S.texts.get(S.current), 'La **vivienda** era triste.', 'clic en sinónimo reemplaza y conserva el formato');
    const chip2 = Array.from(panel.querySelectorAll('.dict-syn')).find(b => b.dataset.w === 'hogar');
    chip2.click(); app.syncEditorNow();
    eq(S.texts.get(S.current), 'La **hogar** era triste.', 'se puede probar otro sinónimo seguido');
    // sigue el idioma del bloque
    S.project.blocks[S.current].lang = 'en';
    S.editor.commands.setContent('She walked home.'); app.syncEditorNow();
    S.editor.commands.setTextSelection(6);
    Ui.refreshFromCursor(true);
    ok(panel.querySelector('.dict-langs .on').dataset.lang === 'en' && panel.textContent.includes('Forma base: walk'), 'bloque en inglés: diccionario inglés y forma base');
    const q = panel.querySelector('#dictQ'); q.value = 'melancólico';
    q.dispatchEvent(new w.KeyboardEvent('keydown', { key: 'Enter', bubbles: true })); await sleep(5);
    ok(panel.querySelector('#dictQ').value === 'melancólico', 'búsqueda manual');
    panel.querySelector('.dict-langs [data-lang="es"]').click();
    ok(panel.querySelectorAll('.dict-syn').length > 0, 'cambiar a español muestra sinónimos de la búsqueda');
    panel.querySelector('.dict-x').click();
    ok(panel.hidden, 'cerrar el panel');
    S.project.blocks[S.current].lang = 'es';
  }

  console.log('24. EPUB');
  {
    S.editor.commands.setContent('# Partida\n\n—No voy —dijo. Miró a [[Ana|la tía]] con *cuidado* & calma.\n\n---\n\nOtra escena.'); app.syncEditorNow();
    const e2 = app.actions.addBlock(S.current).id; typeInEditor('Dear Inés.'); S.project.blocks[e2].lang = 'en';
    app.actions.addChapter(); await sleep(5); d.activeElement && d.activeElement.blur && d.activeElement.blur();
    typeInEditor('Segundo capítulo.');
    const bytes = app.exportEpubBytes({ scope: 'obra', author: 'Autora Prueba', titlePage: true, font: 'Palatino Linotype', date: '2026-12-27T00:00:00Z' });
    ok(String.fromCharCode(...bytes.slice(30, 38)) === 'mimetype' && bytes[8] === 0 && bytes[9] === 0, 'mimetype primero y sin comprimir');
    const files = w.ENLib.unzipSync(bytes);
    const names = Object.keys(files);
    ['mimetype', 'META-INF/container.xml', 'OEBPS/content.opf', 'OEBPS/nav.xhtml', 'OEBPS/toc.ncx', 'OEBPS/estilo.css', 'OEBPS/portada.xhtml', 'OEBPS/portadilla.xhtml', 'OEBPS/cap001.xhtml', 'OEBPS/cap002.xhtml', 'OEBPS/img/portada.svg']
      .forEach(n => ok(names.includes(n), 'contiene ' + n));
    const txt = n => w.ENLib.strFromU8(files[n]);
    const parser = new w.DOMParser();
    for (const n of names.filter(n => /\.(xhtml|opf|ncx|xml|svg)$/.test(n))) {
      const doc = parser.parseFromString(txt(n), 'application/xml');
      ok(!doc.getElementsByTagName('parsererror').length, n + ' es XML válido');
    }
    const c1 = txt('OEBPS/cap001.xhtml');
    ok(c1.includes('<h1 class="cap">') && c1.includes('<h2>Partida</h2>') && c1.includes('la tía') && !c1.includes('[[') && c1.includes('&amp; calma') && c1.includes('<p class="escena">* * *</p>'), 'capítulo: título, subtítulo, enlaces como texto, separador');
    ok(c1.includes('xml:lang="en"'), 'idioma del bloque en inglés');
    const opf = txt('OEBPS/content.opf');
    ok(opf.includes('<dc:creator id="autor">Autora Prueba</dc:creator>') && opf.includes('<dc:language>es</dc:language>') && /dcterms:modified">2026-12-27T00:00:00Z/.test(opf) && opf.includes('properties="cover-image"'), 'metadatos y portada');
    ok(txt('OEBPS/estilo.css').includes('"Palatino Linotype"'), 'tipografía elegida en el CSS');
    ok(txt('OEBPS/nav.xhtml').includes('epub:type="toc"'), 'índice navegable');
    const again = w.ENLib.strFromU8(w.ENLib.unzipSync(app.exportEpubBytes({ scope: 'obra', date: '2026-12-27T00:00:00Z' }))['OEBPS/content.opf']);
    ok(again.match(/urn:uuid:[0-9a-f-]+/)[0] === opf.match(/urn:uuid:[0-9a-f-]+/)[0], 'identificador estable entre exportaciones');
    const png = new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10, 0, 0, 0, 0]);
    const withCover = w.ENLib.unzipSync(EN.Epub.buildEpub(S.project, EN.ui.textOf, { cover: { bytes: png, mime: 'image/png' } }));
    ok(withCover['OEBPS/img/portada.png'] && !withCover['OEBPS/img/portada.svg'], 'portada con imagen propia');
    const fs = await import('node:fs');
    const outDir = (await import('node:os')).tmpdir() + '/tesela-test-out'; fs.mkdirSync(outDir, { recursive: true });
    fs.writeFileSync(outDir + '/prueba.epub', bytes);
    app.exportEpubBytes; // diálogo
    EN.ui.openExport(); await sleep(5);
    const fmt = d.querySelector('#modal input[name="xFormat"][value="epub"]');
    ok(!!fmt, 'EPUB en el diálogo de exportar');
    fmt.checked = true; fmt.dispatchEvent(new w.Event('change', { bubbles: true }));
    ok(!d.querySelector('#xAuthor').closest('.x-epub').hidden && d.querySelector('#xHint').textContent.includes('Send to Kindle'), 'campos de EPUB visibles');
    EN.ui.closeModal();
  }

  console.log('25. Buscar y reemplazar');
  {
    await app.closeProject();
    const ss = new EN.MemoryStore('Busqueda');
    await app.openStore(ss, {}); await sleep(10);
    const s1 = S.current;
    S.editor.commands.setContent('La acción comenzó. Acción y ACCIÓN.'); app.syncEditorNow();
    const s2 = app.actions.addBlock(s1).id; typeInEditor('Otra accion sin tilde, y una reacción.');
    const Sr = EN.ui.search;
    const o = { caseSens: false, whole: false, accents: true, scope: 'obra' };
    eq(Sr.find('accion', o).length, 5, 'ignora tildes y mayúsculas (incluye «reacción»)');
    eq(Sr.find('accion', Object.assign({}, o, { whole: true })).length, 4, 'palabra completa');
    eq(Sr.find('Acción', Object.assign({}, o, { caseSens: true })).length, 1, 'coincidir mayúsculas');
    eq(Sr.find('accion', Object.assign({}, o, { accents: false })).length, 1, 'sin ignorar tildes');
    eq(Sr.find('acción', Object.assign({}, o, { scope: 'bloque' })).length, 2, 'alcance: bloque actual');
    eq([Sr.adaptCase('Acción', 'hecho', o), Sr.adaptCase('ACCIÓN', 'hecho', o), Sr.adaptCase('acción', 'hecho', o)], ['Hecho', 'HECHO', 'hecho'], 'el reemplazo copia mayúsculas');
    // panel con Ctrl+F
    d.dispatchEvent(new w.KeyboardEvent('keydown', { code: 'KeyF', key: 'f', ctrlKey: true, bubbles: true, cancelable: true })); await sleep(5);
    ok(!d.querySelector('#searchPanel').hidden, 'Ctrl+F abre el panel');
    const q = d.querySelector('#srQ'); q.value = 'accion'; q.dispatchEvent(new w.Event('input')); await sleep(260);
    ok(/5 coincidencias en 2 bloques/.test(d.querySelector('#srCount').textContent), 'cuenta coincidencias por bloque');
    eq(d.querySelectorAll('#srResults .sr-hit').length, 5, 'lista con contexto');
    ok(d.querySelector('#srResults mark').textContent.toLowerCase().includes('acci'), 'resalta la coincidencia');
    d.querySelectorAll('#srResults .sr-hit')[0].click(); await sleep(5);
    eq(S.current, s1, 'clic en un resultado abre el bloque');
    eq(S.editor.state.doc.textBetween(S.editor.state.selection.from, S.editor.state.selection.to), 'acción', 'y selecciona la coincidencia');
    q.dispatchEvent(new w.KeyboardEvent('keydown', { key: 'Enter', bubbles: true })); await sleep(5);
    eq(S.editor.state.doc.textBetween(S.editor.state.selection.from, S.editor.state.selection.to), 'Acción', 'Enter: siguiente');
    // reemplazar uno
    d.dispatchEvent(new w.KeyboardEvent('keydown', { code: 'KeyH', key: 'h', ctrlKey: true, bubbles: true, cancelable: true })); await sleep(5);
    ok(!d.querySelector('#srRepRow').hidden, 'Ctrl+H muestra reemplazar');
    d.querySelector('#srR').value = 'hecho';
    d.querySelector('#srOne').click(); await sleep(5);
    eq(S.texts.get(s1), 'La acción comenzó. Hecho y ACCIÓN.', 'reemplazar este');
    ok(S.editor.getText().includes('Hecho y ACCIÓN'), 'el editor muestra el cambio');
    // reemplazar todos con vista previa y versiones
    d.querySelector('#srWhole').checked = true; d.querySelector('#srWhole').dispatchEvent(new w.Event('change'));
    d.querySelector('#srAll').click(); await sleep(5);
    ok(d.querySelector('#modal .sr-preview del') && /3/.test(d.querySelector('#srGo').textContent), 'vista previa antes de reemplazar todos');
    d.querySelector('#srGo').click(); await sleep(50);
    eq([S.texts.get(s1), S.texts.get(s2)], ['La hecho comenzó. Hecho y HECHO.', 'Otra hecho sin tilde, y una reacción.'], 'reemplazar todos (palabra completa)');
    await app.flushAll();
    const idx = JSON.parse(ss.files.get('.versiones/indice.json'));
    eq(idx.entries.filter(e => e.kind === 'replace').length, 2, 'versión de cada bloque antes de reemplazar todos');
    ok(idx.entries.some(e => /Antes de reemplazar/.test(e.label)), 'con etiqueta «Antes de reemplazar»');
    S.prefs.search.whole = false; U_close();
    function U_close() { EN.ui.search.close(); }
    ok(d.querySelector('#searchPanel').hidden, 'cerrar');
  }

  console.log('26. Estado por bloque');
  {
    const [s1, s2] = EN.Model.orderedBlockIds(S.project);
    EN.ui.setBlockStatus(s1, 'final');
    ok(d.querySelector('#outline .block[data-id="' + s1 + '"] .st-dot').classList.contains('st-final'), 'punto de color en el índice');
    app.selectBlock(s1); eq(d.querySelector('#blockStatus').value, 'final', 'selector del bloque');
    d.querySelector('#outline .block[data-id="' + s2 + '"] .st-dot').click(); await sleep(5);
    eq(S.project.blocks[s2].status, 'idea', 'clic en el punto cambia el estado');
    const f = d.querySelector('#statusFilter'); f.value = 'final'; f.dispatchEvent(new w.Event('change')); await sleep(5);
    ok(!d.querySelector('#outline .block[data-id="' + s1 + '"]').hidden && d.querySelector('#outline .block[data-id="' + s2 + '"]').hidden, 'filtro por estado');
    ok(S.sortables.every(x => x.option('disabled')), 'sin arrastre con filtro');
    f.value = ''; f.dispatchEvent(new w.Event('change'));
    ok(!d.querySelector('#outline .block[data-id="' + s2 + '"]').hidden && S.sortables.every(x => !x.option('disabled')), 'quitar filtro');
    const sum = EN.ui.statusSummary();
    eq([sum.rows.find(r => r.k === 'final').blocks, sum.rows.find(r => r.k === 'idea').blocks], [1, 1], 'resumen por estado');
    EN.ui.statusPanel(); await sleep(5);
    ok(d.querySelector('#modal .st-table') && d.querySelector('#modal .st-bar'), 'panel de resumen');
    EN.ui.closeModal();
    await app.flushAll();
    const pj = JSON.parse(S.store.files.get('project.json'));
    eq(pj.blocks[s1].status, 'final', 'estado guardado en project.json');
  }

  console.log('27. Importar');
  {
    const u = w.ENLib.strToU8;
    const Wns = 'xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"';
    const para = (style, runs, extra) => '<w:p><w:pPr>' + (style ? '<w:pStyle w:val="' + style + '"/>' : '') + (extra || '') + '</w:pPr>' + runs + '</w:p>';
    const r = (t, props) => '<w:r>' + (props ? '<w:rPr>' + props + '</w:rPr>' : '') + '<w:t xml:space="preserve">' + t + '</w:t></w:r>';
    const body = para('Title', r('Mi libro')) + para('Heading1', r('Uno')) +
      para(null, r('—No —dijo ella, ') + r('nunca', '<w:i/>') + r(' más ') + r('jamás', '<w:b/>') + r('.')) +
      para(null, r('Sigue la escena con un *asterisco*.')) +
      para(null, r('* * *')) + para(null, r('Segunda escena.')) +
      para(null, r('Antes del salto.') + '<w:r><w:br w:type="page"/></w:r>') + para(null, r('Tercera.')) +
      para('Ttulo1', r('Dos')) + para('Heading2', r('La partida')) + para(null, r('Texto de dos.')) +
      '<w:del><w:r><w:t>borrado</w:t></w:r></w:del>';
    const docXml = '<?xml version="1.0" encoding="UTF-8"?><w:document ' + Wns + '><w:body>' + body + '<w:sectPr/></w:body></w:document>';
    const stylesXml = '<?xml version="1.0" encoding="UTF-8"?><w:styles ' + Wns + '>' +
      '<w:style w:type="paragraph" w:styleId="Normal"><w:name w:val="Normal"/></w:style>' +
      '<w:style w:type="paragraph" w:styleId="Title"><w:name w:val="Title"/></w:style>' +
      '<w:style w:type="paragraph" w:styleId="Heading1"><w:name w:val="heading 1"/><w:pPr><w:outlineLvl w:val="0"/></w:pPr></w:style>' +
      '<w:style w:type="paragraph" w:styleId="Ttulo1"><w:name w:val="Título 1"/></w:style>' +
      '<w:style w:type="paragraph" w:styleId="Heading2"><w:name w:val="heading 2"/></w:style></w:styles>';
    const docx = w.ENLib.zipSync({ '[Content_Types].xml': u('<Types/>'), 'word/document.xml': u(docXml), 'word/styles.xml': u(stylesXml) });
    const Im = EN.Importer;
    const items = Im.parseDocx(docx);
    const chs = Im.segment(items, Im.defaultOptions(items));
    eq(chs.map(c => [c.title, c.blocks.length]), [['Uno', 3], ['Dos', 1]], 'capítulos por Título 1, bloques por separador y salto de página');
    eq(chs[0].blocks[0].md, '—No —dijo ella, *nunca* más **jamás**.\n\nSigue la escena con un \\*asterisco\\*.', 'conserva cursiva, negrita y rayas; escapa asteriscos');
    eq([chs[1].blocks[0].title, chs[1].blocks[0].md], ['La partida', 'Texto de dos.'], 'Título 2 como título del bloque');
    ok(!JSON.stringify(chs).includes('borrado') && !JSON.stringify(chs).includes('Mi libro'), 'ignora texto borrado (control de cambios) y el título de la obra');
    const keep = Im.segment(items, Object.assign(Im.defaultOptions(items), { keepHeadings: true, splitSep: false }));
    ok(keep[0].blocks[0].md.includes('\n\n---\n\nSegunda escena.') && keep[1].blocks[0].md.startsWith('## La partida'), 'opciones: separador dentro del bloque y conservar subtítulos');
    const ownDocx = app.exportDocxBytes({ scope: 'obra' });
    const backItems = Im.parseDocx(ownDocx); const back = Im.segment(backItems, Im.defaultOptions(backItems));
    ok(back.length === S.project.chapters.length, 'lee un DOCX exportado por Tesela');
    const mdIt = Im.segment(Im.parseMarkdown('# Cap 1\n\nTexto *con* cursiva.\n\n## Escena\n\nMás.\n\n* * *\n\nFinal.\n\n# Cap 2\n\nOtro.'), { chapterLevel: 1 });
    eq(mdIt.map(c => [c.title, c.blocks.map(b => b.md)]), [['Cap 1', ['Texto *con* cursiva.', 'Más.', 'Final.']], ['Cap 2', ['Otro.']]], 'Markdown');
    const tx = Im.segment(Im.parseText('Capítulo 1\n\nHola *raro*.\n\n***\n\nChau.\n\nCAPÍTULO 2\n\nFin.'), { chapterLevel: 1 });
    eq(tx.map(c => [c.title, c.blocks.map(b => b.md)]), [['Capítulo 1', ['Hola \\*raro\\*.', 'Chau.']], ['CAPÍTULO 2', ['Fin.']]], 'texto plano');
    // vista previa y creación
    const nCh = S.project.chapters.length;
    EN.ui.importer.preview('novela.docx', docx); await sleep(5);
    ok(/2 capítulos, 4 bloques/.test(d.querySelector('#imSum').textContent), 'vista previa con resumen');
    d.querySelector('#imPrev .im-merge').click(); await sleep(5);
    ok(/2 capítulos, 3 bloques/.test(d.querySelector('#imSum').textContent), 'unir un bloque con el anterior');
    const lang = d.querySelector('#imLang'); lang.value = 'en'; lang.dispatchEvent(new w.Event('change', { bubbles: true })); await sleep(5);
    ok(/2 capítulos, 4 bloques/.test(d.querySelector('#imSum').textContent), 'cambiar opciones recalcula (y deshace uniones)');
    d.querySelector('#imPrev .im-merge').click(); await sleep(5);
    d.querySelector('#imGo').click(); await sleep(10);
    eq(S.project.chapters.length, nCh + 2, 'agrega los capítulos al final');
    const newCh = S.project.chapters[nCh];
    eq(newCh.blocks.length, 2, 'con la unión aplicada');
    ok(S.texts.get(newCh.blocks[0]).includes('Segunda escena.') && S.project.blocks[newCh.blocks[0]].lang === 'en', 'texto unido e idioma elegido');
    // proyecto vacío: se usa el capítulo inicial
    await app.closeProject();
    const es2 = new EN.MemoryStore('Vacio'); await app.openStore(es2, {}); await sleep(10);
    EN.ui.importer.addToProject(Im.segment(Im.parseMarkdown('# A\n\nuno\n\n# B\n\ndos'), { chapterLevel: 1 }), 'es');
    eq(S.project.chapters.map(c => c.title), ['A', 'B'], 'en un proyecto vacío reemplaza el capítulo inicial');
    eq(S.texts.get(S.project.chapters[0].blocks[0]), 'uno', 'y su bloque');
    eq(S.editor.getText(), 'uno', 'el editor muestra lo importado');
  }

  console.log('28. Copia de seguridad');
  {
    class FFile { constructor(name, data) { this.kind = 'file'; this.name = name; this.data = data || ''; }
      async getFile() { return { _d: this.data }; }
      async createWritable() { let tmp = ''; const f = this; return { write: async v => { tmp = v && v._d != null ? v._d : String(v); }, close: async () => { f.data = tmp; }, abort: async () => {} }; } }
    class FDir { constructor(name) { this.kind = 'directory'; this.name = name; this.ch = new Map(); }
      async *entries() { for (const e of [...this.ch.entries()]) yield e; }
      async getDirectoryHandle(n, o) { let h = this.ch.get(n); if (!h) { if (!(o && o.create)) { const e = new Error('nf'); e.name = 'NotFoundError'; throw e; } h = new FDir(n); this.ch.set(n, h); } return h; }
      async getFileHandle(n, o) { let h = this.ch.get(n); if (!h) { if (!(o && o.create)) { const e = new Error('nf'); e.name = 'NotFoundError'; throw e; } h = new FFile(n); this.ch.set(n, h); } return h; }
      async removeEntry(n) { this.ch.delete(n); }
      async isSameEntry(o) { return o === this; }
      async resolve(o) { const walk = (d, path) => { for (const [n, h] of d.ch) { if (h === o) return path.concat(n); if (h.kind === 'directory') { const r = walk(h, path.concat(n)); if (r) return r; } } return null; }; return walk(this, []); } }
    const src = new FDir('Novela');
    src.ch.set('project.json', new FFile('project.json', '{"a":1}'));
    const bl = new FDir('bloques'); bl.ch.set('b1.md', new FFile('b1.md', 'Hola')); src.ch.set('bloques', bl);
    const vs = new FDir('.versiones'); vs.ch.set('indice.json', new FFile('indice.json', '[]')); src.ch.set('.versiones', vs);
    const dest = new FDir('Copias');
    const B = EN.ui.backup;
    const r1 = await B.runBackup(src, dest, 'Novela', 2, new Date(2026, 11, 27, 10, 0, 0));
    eq(r1.files, 3, 'copia todos los archivos, con .versiones');
    const pd = dest.ch.get('Novela');
    const c1 = pd.ch.get(r1.name);
    ok(c1 && c1.ch.get('bloques').ch.get('b1.md').data === 'Hola' && c1.ch.get('.versiones') && c1.ch.get('copia-completa.txt'), 'estructura copiada y marca de copia completa');
    await B.runBackup(src, dest, 'Novela', 2, new Date(2026, 11, 27, 11, 0, 0));
    await B.runBackup(src, dest, 'Novela', 2, new Date(2026, 11, 27, 12, 0, 0));
    eq(await B.listCopies(pd), ['2026-12-27_11-00-00', '2026-12-27_12-00-00'], 'conserva las últimas N');
    const r4 = await B.runBackup(src, dest, 'Novela', 5, new Date(2026, 11, 27, 12, 0, 0));
    ok(r4.name !== '2026-12-27_12-00-00', 'dos copias en el mismo segundo no se pisan');
    let err = ''; try { await B.runBackup(src, bl, 'Novela', 2); } catch (e) { err = e.message; }
    ok(/dentro del proyecto/.test(err), 'rechaza una carpeta de copias dentro del proyecto');
    ok(d.querySelector('#backupStatus').hidden, 'sin indicador en un proyecto que no está en disco');
  }

  console.log('29. Revisor');
  {
    const Rv = EN.Review;
    const t = ['—Hola —dijo Ana—. ¿Vienes?', '-Hola - dijo.', '— Mira —dijo— y se fue.', 'Lo dijo.—dijo él —.', 'Era  rápida , vino rápidamente y lentamente.', '«Hola» y "chau",a la casa casa.'];
    const iss = Rv.check(t, 'es', {});
    const has = (p, type, frag) => iss.some(i => i.p === p && i.type === type && t[p].slice(i.from, i.to).includes(frag));
    ok(!iss.some(i => i.p === 0 && i.type === 'raya'), 'diálogo bien puntuado: sin avisos de raya');
    ok(has(1, 'raya', '-') && has(1, 'raya', ' - '), 'guion en lugar de raya');
    ok(has(2, 'raya', '— '), 'espacio después de la raya de diálogo');
    ok(has(3, 'raya', '.—') && has(3, 'raya', ' —'), 'puntuación del inciso y espacio antes de la raya de cierre');
    ok(has(4, 'espacios', '  ') && has(4, 'espacios', ' '), 'espacios dobles y antes de coma');
    ok(has(4, 'mente', 'rápidamente') && has(4, 'mente', 'lentamente'), 'adverbios en -mente');
    ok(has(5, 'comillas', '"') || has(5, 'comillas', '«'), 'comillas mezcladas');
    ok(has(5, 'espacios', ',') && has(5, 'repeticion', 'casa'), 'falta espacio tras coma; repetición cercana');
    ok(!Rv.check(['Ana miró a Ana.'], 'es', {}).some(i => i.type === 'repeticion'), 'los nombres propios no cuentan como repetición');
    const off = Rv.check(t, 'es', { types: { raya: false } });
    ok(!off.some(i => i.type === 'raya'), 'desactivar un tipo');
    const fq = EN.ui.review.freq('es');
    ok(fq && fq.size > 40000 && fq.has('casa') && fq.has('rápidamente'), 'lista de frecuencias embebida');
    ok(Rv.check(['Una palabra rarísima: xilófago.'], 'es', { freq: fq }).some(i => i.type === 'rara'), 'palabra poco frecuente');
    eq(Rv.check(['She ran quickly - and slowly.'], 'en', { isAdvEn: EN.ui.review.isAdvEn }).filter(i => i.type === 'mente').length, 2, 'inglés: adverbios en -ly con el diccionario');
    // en el editor
    S.prefs.review = { on: true, types: {} };
    app.selectBlock(S.project.chapters[0].blocks[0]);
    S.editor.commands.setContent('-Hola - dijo  ella rápidamente.'); app.syncEditorNow();
    await sleep(450);
    ok(d.querySelectorAll('#editorMount .rv').length >= 3, 'subrayado discreto en el editor');
    d.dispatchEvent(new w.KeyboardEvent('keydown', { code: 'KeyR', key: 'r', altKey: true, bubbles: true })); await sleep(5);
    ok(!d.querySelector('#reviewPanel').hidden && d.querySelectorAll('#reviewPanel .rv-item').length >= 3, 'Alt+R: panel con la lista');
    d.querySelector('#reviewPanel .rv-item').click();
    ok(!S.editor.state.selection.empty, 'clic en un aviso lo selecciona');
    const cb = d.querySelector('#reviewPanel .rv-types input[data-type="mente"]'); cb.checked = false; cb.dispatchEvent(new w.Event('change'));
    ok(!d.querySelector('#editorMount .rv-mente'), 'tipo desactivado: sin subrayado');
    S.project.blocks[S.current].lang = 'en'; EN.ui.hooks.lang.forEach(fn => fn('en'));
    ok(!d.querySelector('#editorMount .rv-raya[title^="El diálogo"]'), 'sigue el idioma del bloque');
    S.project.blocks[S.current].lang = 'es'; EN.ui.hooks.lang.forEach(fn => fn('es'));
    d.querySelector('#rvWork').click();
    ok(d.querySelectorAll('#rvWorkRes .rv-wb').length >= 1, 'revisar toda la obra');
    d.querySelector('#rvOn').checked = false; d.querySelector('#rvOn').dispatchEvent(new w.Event('change'));
    ok(!d.querySelector('#editorMount .rv'), 'apagar el revisor');
    S.prefs.review.on = true; S.prefs.review.types.mente = true;
    EN.ui.review.close();
  }

  console.log('30. Modo foco');
  {
    app.setView('split');
    d.dispatchEvent(new w.KeyboardEvent('keydown', { code: 'KeyF', key: 'F', ctrlKey: true, shiftKey: true, bubbles: true, cancelable: true })); await sleep(20);
    ok(d.body.classList.contains('focus-mode') && S.prefs.view === 'editor', 'Ctrl+Shift+F entra en foco (solo la hoja)');
    S.editor.commands.setContent('Uno.\n\nDos.\n\nTres.'); S.editor.commands.setTextSelection(8); await sleep(5);
    ok(d.querySelectorAll('#editorMount .fx-current').length === 1, 'marca el párrafo actual para atenuar los demás');
    ok(!d.querySelector('#focusBar').hidden, 'barra de opciones del foco');
    d.dispatchEvent(new w.KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true })); await sleep(5);
    ok(!d.body.classList.contains('focus-mode') && S.prefs.view === 'split' && !d.querySelector('#editorMount .fx-current'), 'Esc sale y vuelve a la vista anterior');
    app.setView('editor');
  }

  console.log('31. Celular y .zip');
  {
    eq(d.querySelector('#btnNew').textContent.trim(), 'Empezar un proyecto nuevo…', 'botón «Empezar un proyecto nuevo…»');
    const Pt = EN.ui.portable;
    const z = await Pt.projectZip();
    const names = Object.keys(w.ENLib.unzipSync(z.bytes));
    ok(names.some(n => /\/project\.json$/.test(n)) && names.some(n => /\/bloques\/.+\.md$/.test(n)), 'zip con project.json y bloques');
    const back = Pt.readZip(z.bytes);
    eq(back.title, S.project.title, 'leer el zip: título');
    ok(back.files['project.json'] && Object.keys(back.files).length === names.length, 'leer el zip: rutas relativas a la carpeta del proyecto');
    let e1 = ''; try { Pt.readZip(w.ENLib.zipSync({ 'otra/cosa.txt': w.ENLib.strToU8('x') })); } catch (e) { e1 = e.message; }
    ok(/falta project\.json/.test(e1), 'rechaza un zip sin proyecto');
    let e2 = ''; try { Pt.readZip(new w.Uint8Array([1, 2, 3])); } catch (e) { e2 = e.message; }
    ok(/no es un \.zip/.test(e2), 'rechaza un archivo que no es zip');
    ok((await S.store.listAll()).includes('project.json'), 'listAll del almacenamiento');
    ok(d.querySelector('#viewSelect') && d.querySelector('#btnMore'), 'selector de vista y menú «⋯» para pantallas angostas');
    Pt.openMore(); ok(d.querySelectorAll('#moreMenu button').length >= 8, 'menú «⋯» con las acciones de la barra'); Pt.closeMore();
    const vs = d.querySelector('#viewSelect'); vs.value = 'compiled'; vs.dispatchEvent(new w.Event('change')); await sleep(5);
    eq(S.prefs.view, 'compiled', 'el selector cambia la vista'); app.setView('editor');
    eq(d.querySelector('#viewSelect').value, 'editor', 'y sigue a la vista actual');
  }

  await sleep(50);
  // jsdom no entiende las cajas de margen de @page (números de página del PDF); Chrome sí.
  const relevant = errors.filter(e => !/Not implemented: (window\.computedStyle|navigation)/.test(e) && !/Could not parse CSS stylesheet/.test(e));
  if (relevant.length) { console.log('Errores de consola:'); relevant.forEach(e => console.log('  ' + e.split('\n').filter(l => !/node_modules/.test(l)).slice(0, 8).join('\n  '))); }
  console.log(`\n${pass} pruebas OK, ${fail} fallas, ${relevant.length} errores de consola`);
  process.exit(fail || relevant.length ? 1 : 0);
})().catch(e => { console.error('EXCEPCIÓN', e); process.exit(2); });
