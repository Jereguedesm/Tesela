// Pruebas de la sincronización con Drive (src/drive.js) contra un Drive falso, con dos «equipos».
// Uso: node tests/drive.mjs
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import { createFakeDrive } from './fake-drive.mjs';
const src = p => readFileSync(new URL('../src/' + p, import.meta.url), 'utf8');
vm.runInThisContext(src('core.js'));
vm.runInThisContext(src('drive.js'));
vm.runInThisContext(src('importer.js'));
globalThis.ENLib = { strFromU8: u => Buffer.from(u).toString('utf8') };
const EN = globalThis.EN;
const { DriveApi, DriveSync, createProject } = EN.Drive;
let pass = 0, fail = 0;
const ok = (c, m) => { if (c) pass++; else { fail++; console.log('  FALLA:', m); } };
const eq = (a, b, m) => ok(JSON.stringify(a) === JSON.stringify(b), m + ' — esperado ' + JSON.stringify(b) + ', obtenido ' + JSON.stringify(a));
const sleep = ms => new Promise(r => setTimeout(r, ms));

const fd = createFakeDrive();
let refreshes = 0;
const api = () => new DriveApi({ fetch: fd.fetch, base: 'http://fake', getToken: async force => { if (force) { refreshes++; fd.state.expired = false; } return fd.state.token; } });
function device(id, name) {
  const statuses = [], changes = [];
  const stores = new Map();
  const mk = (folderId, title) => {
    if (!stores.has(folderId)) stores.set(folderId, { local: new EN.MemoryStore('l'), state: new EN.MemoryStore('s') });
    const st = stores.get(folderId);
    return new DriveSync({ api: api(), folderId, title, local: st.local, state: st.state, device: { id, name }, delay: 5, maxWait: 20, onStatus: s => statuses.push(s), onRemoteChange: c => changes.push(c) });
  };
  return { id, mk, statuses, changes, stores };
}
async function initialFiles(title) {
  const m = new EN.MemoryStore(title);
  const p = await EN.Persist.init(m, title);
  const bid = p.chapters[0].blocks[0];
  await m.writeText(p.blocks[bid].file, 'Primera línea de la novela.');
  const out = {}; for (const k of await m.listAll()) out[k] = await m.readText(k);
  return { files: out, bid, file: p.blocks[bid].file };
}

(async () => {
  console.log('1. Crear un proyecto en Drive desde la PC A');
  const A = device('A', 'Windows · Chrome'), B = device('B', 'Linux · Chrome');
  const root = await api().root(true);
  ok(root && root.id && root.appProperties.tesela === 'root', 'carpeta raíz de la app creada');
  const root2 = await api().root(true);
  eq(root2.id, root.id, 'la raíz se reutiliza (no se duplica)');
  const ini = await initialFiles('El faro');
  const sa = await createProject(api(), root.id, 'El faro', ini.files, A.mk);
  eq(sa.status, 'saved', 'proyecto subido');
  eq(sa.pendingCount(), 0, 'nada pendiente');
  const folder = fd.files.get(sa.folderId);
  eq([folder.name, folder.appProperties.tesela, folder.parents[0]], ['El faro', 'project', root.id], 'carpeta del proyecto dentro de la raíz');
  ok(fd.text(fd.byPath(sa.folderId, ini.file)) === 'Primera línea de la novela.', 'el bloque está en Drive en bloques/<id>.md');
  ok(!!fd.byPath(sa.folderId, 'project.json'), 'project.json en Drive');
  eq(fd.byPath(sa.folderId, 'project.json').appProperties.dev, 'A', 'project.json marcado con el equipo que guardó');
  const plist = await api().projects(root.id);
  eq(plist.map(p => p.title), ['El faro'], 'lista de proyectos en Drive');

  console.log('2. Seguirlo en la PC B');
  const sb = await B.mk(sa.folderId, 'El faro').loadState();
  const r = await sb.pull();
  ok(r.downloaded >= 2, 'bajó project.json y los bloques (' + r.downloaded + ')');
  const lb = await EN.Persist.load(sb);
  eq(lb.texts.get(ini.bid), 'Primera línea de la novela.', 'B ve el mismo texto');
  eq(lb.warnings, [], 'sin advertencias al cargar en B');
  await sb.writeText(ini.file, 'Primera línea, corregida en B.');
  eq(sb.status, 'pending', 'cambio en B queda pendiente');
  await sb.push();
  eq(sb.status, 'saved', 'B subió');
  ok(fd.text(fd.byPath(sa.folderId, ini.file)) === 'Primera línea, corregida en B.', 'Drive tiene el texto de B');
  eq(fd.byPath(sa.folderId, 'project.json').appProperties.dev, 'B', 'marca de equipo = B aunque project.json no cambió');

  console.log('3. A se entera del cambio de B');
  const c = await sa.checkNow();
  ok(c && c.dev === 'B' && c.devName === 'Linux · Chrome' && !c.mine, 'aviso: cambió en otra PC (Linux · Chrome)');
  eq(sa.status, 'conflict', 'estado de aviso en A');
  eq(A.changes.length, 1, 'se llamó onRemoteChange una vez');
  await sa.writeText('notas.txt', 'esto no se sube mientras hay aviso');
  await sleep(40);
  ok(!fd.byPath(sa.folderId, 'notas.txt'), 'con aviso abierto no se pisa Drive');
  await sa.remove('notas.txt');
  await sa.takeRemote();
  eq(await sa.readText(ini.file), 'Primera línea, corregida en B.', 'A trajo el cambio de B');
  eq([sa.status, sa.pendingCount(), sa.conflict], ['saved', 0, null], 'A sin aviso ni pendientes');

  console.log('4. Los dos editan: subir la versión propia');
  await sb.writeText(ini.file, 'Versión B2.'); await sb.push();
  await sa.writeText(ini.file, 'Versión A2.');
  await sa.push();
  eq(sa.status, 'conflict', 'A detecta que B guardó antes de subir');
  ok(fd.text(fd.byPath(sa.folderId, ini.file)) === 'Versión B2.', 'Drive sigue con lo de B');
  const snap = await sa.snapshotLocal();
  eq(snap[ini.file], 'Versión A2.', 'copia local de A disponible antes de decidir');
  await sa.keepMine();
  ok(fd.text(fd.byPath(sa.folderId, ini.file)) === 'Versión A2.', 'A subió su versión encima');
  eq(sa.status, 'saved', 'A al día');
  const cb = await sb.checkNow();
  ok(cb && cb.dev === 'A', 'ahora B recibe el aviso');
  await sb.takeRemote();
  eq(await sb.readText(ini.file), 'Versión A2.', 'B trae la versión de A');

  console.log('5. Versiones y papelera se bajan a demanda');
  await sa.writeText('.versiones/v1.json', '{"v":1}');
  await sa.writeText('.versiones/indice.json', '[]');
  await sa.push();
  await sb.pull();
  eq(await sb.local.readText('.versiones/v1.json'), null, 'B no bajó la versión al abrir');
  ok((await sb.list('.versiones')).includes('v1.json'), 'pero la lista igual');
  eq(await sb.readText('.versiones/v1.json'), '{"v":1}', 'la baja al pedirla');
  eq(await sb.local.readText('.versiones/v1.json'), '{"v":1}', 'y queda guardada en B');

  console.log('6. Borrar y renombrar');
  await sa.writeText('bloques/extra.md', 'un bloque');
  await sa.push();
  await sa.remove('bloques/extra.md');
  await sa.push();
  const ex = [...fd.files.values()].find(f => f.name === 'extra.md');
  ok(ex && ex.trashed, 'borrado = a la papelera de Drive (recuperable)');
  await sb.pull();
  ok(!(await sb.listAll()).includes('bloques/extra.md'), 'B ya no lo tiene');
  sa.setInfo({ title: 'El faro del sur', words: 1234 });
  await sa.push();
  eq([fd.files.get(sa.folderId).name, fd.files.get(sa.folderId).appProperties.words], ['El faro del sur', '1234'], 'título y palabras en la carpeta');
  eq((await api().projects(root.id))[0].title, 'El faro del sur', 'la lista muestra el título nuevo');

  console.log('7. Sin conexión: se guarda local y sube al volver');
  await sb.pull();
  fd.state.offline = true;
  await sa.writeText(ini.file, 'Escrito sin internet.');
  await sa.push();
  eq(sa.status, 'offline', 'estado sin conexión');
  eq(await sa.local.readText(ini.file), 'Escrito sin internet.', 'el texto quedó en el equipo');
  // «reinicio»: otra instancia con los mismos almacenes locales
  const sa2 = A.mk(sa.folderId, 'El faro'); sa.closed = true; clearTimeout(sa.timer);
  await sa2.loadState();
  eq(sa2.pendingCount(), 1, 'lo pendiente sobrevive a cerrar la pestaña');
  fd.state.offline = false;
  await sa2.push();
  eq(sa2.status, 'saved', 'al volver la conexión, sube');
  ok(fd.text(fd.byPath(sa.folderId, ini.file)) === 'Escrito sin internet.', 'Drive tiene lo escrito sin conexión');

  console.log('8. Token vencido y errores temporales');
  fd.state.expired = true; const before = refreshes;
  await sa2.writeText(ini.file, 'Con token renovado.'); await sa2.push();
  ok(refreshes === before + 1 && sa2.status === 'saved', 'un 401 renueva el token y sigue');
  fd.state.fail500 = 2;
  await sa2.writeText(ini.file, 'Después de dos 503.'); await sa2.push();
  ok(sa2.status === 'saved' && fd.text(fd.byPath(sa.folderId, ini.file)) === 'Después de dos 503.', 'reintenta ante 503');
  const authFail = new DriveSync({ api: new DriveApi({ fetch: fd.fetch, base: 'http://fake', getToken: async () => { const e = new EN.Drive.DriveError('Hay que reconectar', { needAuth: true }); throw e; } }), folderId: sa.folderId, local: new EN.MemoryStore(), state: new EN.MemoryStore(), delay: 5 });
  await authFail.writeText('x.txt', 'x'); await authFail.push();
  eq(authFail.status, 'auth', 'sin sesión: estado «reconectar», sin reintentos en bucle');
  authFail.closed = true; clearTimeout(authFail.timer);

  console.log('9. Abrir con cambios sin subir y Drive sin cambios');
  await sb.pull();
  fd.state.offline = true;
  await sb.writeText(ini.file, 'B sin conexión.'); await sb.push();
  fd.state.offline = false;
  const sb2 = B.mk(sa.folderId); sb.closed = true; clearTimeout(sb.timer);
  await sb2.loadState();
  eq(await sb2.check(), null, 'nadie más guardó: no hay aviso');
  await sb2.pull(); await sb2.push();
  ok(fd.text(fd.byPath(sa.folderId, ini.file)) === 'B sin conexión.', 'se sube lo pendiente al abrir');
  eq(await sb2.readText(ini.file), 'B sin conexión.', 'pull no pisó lo pendiente');

  console.log('10. Google Docs');
  const bytes = new Uint8Array([80, 75, 3, 4, 1, 2, 3]);
  const doc = await api().createDoc('El faro (texto final)', root.id, bytes);
  const fdoc = fd.files.get(doc.id);
  eq([fdoc.mimeType, fdoc.sourceType, fdoc.parents[0]], [EN.Drive.GDOC, 'application/vnd.openxmlformats-officedocument.wordprocessingml.document', root.id], 'Doc creado a partir del .docx');
  const v1 = fdoc.version;
  const upd = await api().updateDoc(doc.id, bytes);
  ok(upd.id === doc.id && upd.version !== v1, 'actualizar mantiene el mismo Doc');
  await api().createDoc('Doc en la carpeta', sa.folderId, bytes);
  const t = await api().tree(sa.folderId);
  ok(!Object.keys(t.files).some(p => p.includes('Doc en la carpeta')), 'el árbol ignora documentos de Google');

  console.log('11. Duplicados y carpetas creadas por dos equipos');
  const sc = B.mk(sa.folderId); await sc.loadState(); await sc.pull();
  await sc.writeText('.papelera/b1.json', '{}'); await sc.push();
  const pap = [...fd.files.values()].filter(f => f.name === '.papelera' && !f.trashed && f.parents[0] === sa.folderId);
  eq(pap.length, 1, 'una sola carpeta .papelera');
  ok(api().calls === 0, 'contador de llamadas por instancia');


  console.log('12. Importar un archivo ajeno: solo lectura, se trabaja sobre una copia');
  const md = '# Uno\n\nHola, primer capítulo.\n\n# Dos\n\nChau, segundo.';
  const orig = fd.addUserFile('Mi cuento.md', 'text/markdown', md);
  const origV = orig.version, origName = orig.name, origParents = orig.parents.slice();
  const logStart = fd.state.log.length;
  const a12 = api();
  const src12 = await a12.readSource(orig.id);
  eq([src12.title, src12.name, Buffer.from(src12.bytes).toString('utf8')], ['Mi cuento', 'Mi cuento.md', md], 'lee el archivo tal cual');
  ok(EN.Drive.isProtected(orig.id), 'queda marcado como protegido');
  const items = EN.Importer.parseFile(src12.name, src12.bytes);
  const chs = EN.Importer.segment(items, EN.Importer.defaultOptions(items));
  const files12 = await EN.Importer.buildProjectFiles(src12.title, chs, 'es', { importedFrom: { id: orig.id, name: orig.name } });
  const s12 = await createProject(a12, root.id, src12.title, files12, A.mk);
  const pj12 = JSON.parse(fd.text(fd.byPath(s12.folderId, 'project.json')));
  eq(pj12.chapters.map(c => c.title), ['Uno', 'Dos'], 'la copia tiene los dos capítulos');
  eq(pj12.settings.importedFrom.id, orig.id, 'la copia recuerda de dónde vino');
  ok(fd.files.get(s12.folderId).parents[0] === root.id, 'la copia vive en la carpeta de Tesela');
  const blocks12 = pj12.chapters.flatMap(c => c.blocks).map(id => fd.text(fd.byPath(s12.folderId, pj12.blocks[id].file)));
  eq(blocks12, ['Hola, primer capítulo.', 'Chau, segundo.'], 'el texto está en los bloques de la copia');
  eq([...fd.files.values()].filter(f => f.name === 'bloques' && f.parents[0] === s12.folderId && !f.trashed).length, 1, 'subida en paralelo: una sola carpeta bloques');
  await s12.writeText(pj12.blocks[pj12.chapters[0].blocks[0]].file, 'Hola, editado en Tesela.');
  await s12.push();
  eq(s12.status, 'saved', 'la copia se edita y sube normalmente');
  const logBefore = fd.state.log.length;
  let refused = 0;
  for (const f of [() => a12.patch(orig.id, { name: 'pisado' }), () => a12.updateFile(orig.id, 'pisado', 'text/markdown'), () => a12.trash(orig.id), () => a12.updateDoc(orig.id, new Uint8Array([1]))]) {
    try { await f(); } catch (e) { if (e.protected) refused++; }
  }
  eq(refused, 4, 'renombrar, escribir, borrar o actualizar el original: rechazado');
  eq(fd.state.log.length, logBefore, 'ninguno de esos pedidos llegó a Drive');
  const touched = fd.state.log.slice(logStart).filter(l => l.id === orig.id && l.method !== 'GET');
  eq(touched.length, 0, 'sobre el original solo hubo lecturas');
  eq([orig.version, orig.name, orig.parents, fd.text(orig), orig.trashed], [origV, origName, origParents, md, false], 'el original queda intacto (contenido, versión, nombre, carpeta)');

  console.log('13. Importar un documento de Google y exportar sin tocarlo');
  const gd = fd.addUserFile('Novela en Docs', EN.Drive.GDOC, Buffer.from([0x50, 0x4b, 3, 4, 9, 9]));
  const gdV = gd.version;
  const src13 = await api().readSource(gd.id);
  eq([src13.kind, src13.name, src13.bytes[0], src13.bytes[1]], ['Google Docs', 'Novela en Docs.docx', 0x50, 0x4b], 'Doc exportado como .docx para leerlo');
  ok(fd.state.log.some(l => l.id === gd.id && /\/export$/.test(l.path)), 'se usó la exportación de Drive (lectura)');
  eq(await api().isTeselaExport(gd.id), false, 'un Doc importado nunca cuenta como exportación de Tesela');
  const own = await api().createDoc('Exportado', root.id, bytes);
  ok(!!(await api().isTeselaExport(own.id)), 'un Doc creado al exportar sí');
  const other = fd.addUserFile('Doc ajeno', EN.Drive.GDOC, Buffer.from('x'));
  eq(await api().isTeselaExport(other.id), false, 'un Doc ajeno (no importado) tampoco');
  eq(gd.version, gdV, 'el Doc importado sigue en la misma versión');
  const png = fd.addUserFile('foto.png', 'image/png', Buffer.from([1, 2, 3]));
  let bad = null; try { await api().readSource(png.id); } catch (e) { bad = e; }
  ok(bad && /no se puede importar/.test(bad.message), 'un tipo no soportado se rechaza con un mensaje claro');

  console.log('\n' + pass + ' pruebas OK, ' + fail + ' fallas · llamadas al Drive falso: ' + fd.state.calls);
  process.exit(fail ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1); });
