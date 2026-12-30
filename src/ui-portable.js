/* ===================================================================
 * Tesela — celular y portabilidad
 * - Proyectos guardados en el navegador (IndexedDB) cuando no hay acceso a carpetas.
 * - Exportar e importar el proyecto completo como .zip (PC ⇄ teléfono).
 * - Menú «⋯» y selector de vista para pantallas angostas.
 * - Instalación como app (manifest + service worker) cuando se sirve por https.
 * =================================================================== */
(function () {
  'use strict';
  const EN = window.EN, U = EN.ui, A = EN.app;
  const { escapeHTML, fmtNum } = EN.util;
  const S = U.S, $ = U.$, $$ = U.$$;
  const BP = EN.BrowserProjects;
  const safe = s => String(s || 'proyecto').replace(/[\\/:*?"<>|]+/g, '_').trim().slice(0, 100) || 'proyecto';
  const isTouch = () => !!(window.matchMedia && window.matchMedia('(pointer: coarse)').matches);

  /* ---------- Proyectos en el navegador ---------- */
  let current = null; // meta del proyecto del navegador abierto
  async function renderBrowserProjects() {
    const grid = $('#browserGrid'); if (!grid) return;
    grid.innerHTML = '';
    let list = [];
    try { list = BP.available() ? await BP.list() : []; } catch (_) { list = []; }
    $('#browserH').hidden = !list.length;
    // sin carpetas: «Tus proyectos» son los del navegador
    if (!A.supportsFSA()) { $('#browserH').textContent = 'Tus proyectos'; $('#browserH').hidden = false; if (!list.length) grid.innerHTML = '<div class="recent-empty">Todavía no hay proyectos en este navegador. Empezá uno nuevo o importá un .zip exportado desde la PC.</div>'; }
    list.forEach(m => {
      const card = document.createElement('div');
      card.className = 'recent-card'; card.tabIndex = 0; card.setAttribute('role', 'button');
      card.innerHTML = '<div class="rc-tiles"><svg viewBox="0 0 32 32" aria-hidden="true"><rect x="3" y="3" width="12" height="12" rx="2.5" fill="currentColor"/><rect x="17" y="3" width="12" height="12" rx="2.5" fill="currentColor" opacity=".55"/><rect x="3" y="17" width="12" height="12" rx="2.5" fill="currentColor" opacity=".75"/><rect x="17" y="17" width="12" height="12" rx="2.5" fill="currentColor" opacity=".35"/></svg></div>' +
        '<div class="rc-body"><div class="rc-title">' + escapeHTML(m.title || 'Sin título') + '</div>' +
        '<div class="rc-meta">' + fmtNum(m.words || 0) + ' palabras · en este navegador</div>' +
        '<div class="rc-date">' + (m.modified ? 'editado el ' + new Date(m.modified).toLocaleString('es-AR', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }) : '') + '</div></div>' +
        '<button class="rc-remove" title="Borrar este proyecto del navegador">×</button>';
      card.addEventListener('click', e => { if (e.target.closest('.rc-remove')) return; openBrowser(m); });
      card.addEventListener('keydown', e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); openBrowser(m); } });
      card.querySelector('.rc-remove').addEventListener('click', async e => {
        e.stopPropagation();
        const ok = await U.confirmModal({ title: 'Borrar del navegador', body: 'Se borra «' + escapeHTML(m.title || 'Sin título') + '» de este navegador, con sus versiones. No se puede deshacer. Si querés conservarlo, abrilo y exportalo antes como .zip.', ok: 'Borrar', danger: true });
        if (!ok) return;
        await BP.destroy(m.id); renderBrowserProjects();
      });
      grid.appendChild(card);
    });
  }
  async function openBrowser(meta) {
    try { current = meta; await A.openStore(BP.store(meta), { browser: true }); }
    catch (e) { current = null; U.alertModal('No se pudo abrir', escapeHTML(e.message || String(e))); }
  }
  function askTitle(title, label) {
    return new Promise(resolve => {
      U.openModal('<h2>' + title + '</h2><p><input id="npTitle" type="text" placeholder="Título del proyecto" autofocus></p><p class="hint">Se guarda dentro de este navegador. Para llevarlo a otro equipo: Exportar → Proyecto completo (.zip).</p>' +
        '<div class="modal-actions"><button data-close="cancel">Cancelar</button><button class="primary" id="npOk">' + label + '</button></div>', (box, close) => {
        const ok = () => { const v = $('#npTitle', box).value.trim() || 'Sin título'; close(true); resolve(v); };
        $('#npOk', box).addEventListener('click', ok);
        $('#npTitle', box).addEventListener('keydown', e => { if (e.key === 'Enter') { e.preventDefault(); ok(); } });
      }).then(v => { if (v !== true) resolve(null); });
    });
  }
  async function newBrowserProject(title) {
    if (!BP.available()) { U.alertModal('No se puede guardar', 'Este navegador no permite guardar datos. Probá con Chrome.'); return null; }
    title = title || await askTitle('Proyecto nuevo', 'Crear');
    if (!title) return null;
    const { meta, store } = await BP.create(title);
    await EN.Persist.init(store, title);
    current = meta;
    await A.openStore(store, { browser: true });
    return meta;
  }
  let lastMeta = 0;
  async function touchMeta(force) {
    if (!S.browser || !current || !S.project) return;
    if (!force && Date.now() - lastMeta < 15000) return;
    lastMeta = Date.now();
    try { current = Object.assign({}, current, { title: S.project.title || current.title, words: U.totalWords(), modified: new Date().toISOString() }); await BP.put(current); } catch (_) {}
  }
  U.hooks.saved.push(() => touchMeta(false));
  U.hooks.open.push(() => { if (S.browser) touchMeta(true); });
  U.hooks.close.push(async () => { if (S.browser) await touchMeta(true); current = null; });
  U.hooks.start.push(() => renderBrowserProjects());

  /* ---------- .zip del proyecto completo ---------- */
  async function projectZip() {
    U.syncEditorNow(); await U.flushAll();
    const lib = window.ENLib;
    const files = {};
    const prefix = safe(S.project.title || S.store.name) + '/';
    let paths;
    if (S.store.listAll) paths = await S.store.listAll();
    else paths = Object.keys(S.store.files || {});
    for (const p of paths) {
      const t = await S.store.readText(p);
      if (t != null) files[prefix + p] = lib.strToU8(t);
    }
    if (!files[prefix + 'project.json']) files[prefix + 'project.json'] = lib.strToU8(JSON.stringify(S.project, null, 1));
    return { bytes: lib.zipSync(files, { level: 6 }), name: safe(S.project.title || S.store.name) + '.zip', count: Object.keys(files).length };
  }
  async function deliver(bytes, name, mime) {
    const canShare = isTouch() && navigator.canShare && window.File && (() => { try { return navigator.canShare({ files: [new File([bytes], name, { type: mime })] }); } catch (_) { return false; } })();
    if (canShare) {
      return U.openModal('<h2>Proyecto exportado</h2><p>«' + escapeHTML(name) + '» está listo. Podés guardarlo en Descargas o mandarlo directo a Drive u otra app.</p>' +
        '<div class="modal-actions"><button id="dlSave">Descargar</button><button class="primary" id="dlShare">Compartir…</button></div>', (box, close) => {
        $('#dlSave', box).addEventListener('click', async () => { close(true); await U.saveBytes(bytes, name, mime, '.zip', 'Archivo ZIP'); U.toast('Descargado: ' + name); });
        $('#dlShare', box).addEventListener('click', async () => { close(true); try { await navigator.share({ files: [new File([bytes], name, { type: mime })], title: name }); } catch (e) { if (e && e.name !== 'AbortError') U.toast('No se pudo compartir: ' + e.message); } });
      });
    }
    const r = await U.saveBytes(bytes, name, mime, '.zip', 'Archivo ZIP');
    if (r) U.toast('Exportado: ' + r);
    return r;
  }
  async function exportZip() {
    if (!S.project) return null;
    const z = await projectZip();
    await deliver(z.bytes, z.name, 'application/zip');
    return z;
  }
  // Lee un .zip y devuelve { title, files: {ruta: texto} } con las rutas relativas a la carpeta del proyecto
  function readZip(bytes) {
    const lib = window.ENLib;
    let all;
    try { all = EN.util.safeUnzip(bytes); } catch (e) { if (e && e.name === 'UnsafeArchive') throw e; throw new Error('El archivo no es un .zip válido.'); }
    const pj = Object.keys(all).filter(k => /(^|\/)project\.json$/.test(k) && !/(^|\/)\.(versiones|papelera)\//.test(k)).sort((a, b) => a.split('/').length - b.split('/').length)[0];
    if (!pj) throw new Error('El .zip no tiene un proyecto de Tesela (falta project.json).');
    const prefix = pj.slice(0, -'project.json'.length);
    const files = {};
    for (const [k, v] of Object.entries(all)) {
      if (!k.startsWith(prefix) || k.endsWith('/') || /(^|\/)(__MACOSX|\.DS_Store)/.test(k)) continue;
      if (!EN.util.safeRelPath(k.slice(prefix.length))) continue; // sin ../ ni rutas absolutas
      files[k.slice(prefix.length)] = lib.strFromU8(v);
    }
    let project;
    try { project = EN.Model.normalizeProject(JSON.parse(files['project.json'])); } catch (e) { throw new Error('project.json no se pudo leer: ' + e.message); }
    return { title: project.title || prefix.replace(/\/$/, '') || 'Proyecto importado', files };
  }
  async function writeFiles(store, files) {
    if (store.writeAll) return store.writeAll(files);
    for (const [p, t] of Object.entries(files)) await store.writeText(p, t);
  }
  async function importZipBytes(bytes, dest) {
    const z = readZip(bytes);
    if (!dest) dest = A.supportsFSA() ? await chooseDest(z) : 'browser';
    if (!dest) return null;
    if (dest === 'browser') {
      const { meta, store } = await BP.create(z.title);
      await writeFiles(store, z.files);
      current = meta;
      await A.openStore(store, { browser: true });
      U.toast('Importado en este navegador: ' + z.title);
      return meta;
    }
    // carpeta del disco
    let handle;
    try { handle = await window.showDirectoryPicker({ id: 'editor-novelas', mode: 'readwrite' }); }
    catch (e) { if (e && e.name === 'AbortError') return null; throw e; }
    const store = new EN.FSAStore(handle);
    if (await store.readText('project.json') != null) { U.alertModal('La carpeta ya tiene un proyecto', 'Elegí una carpeta vacía para no pisar «' + escapeHTML(handle.name) + '».'); return null; }
    if (!(await store.isEmpty())) {
      const ok = await U.confirmModal({ title: 'La carpeta no está vacía', body: '«' + escapeHTML(handle.name) + '» tiene otros archivos. No se tocan, pero conviene una carpeta vacía. ¿Seguir igual?', ok: 'Seguir' });
      if (!ok) return null;
    }
    await writeFiles(store, z.files);
    await A.openStore(store, { fsa: true });
    U.toast('Importado en la carpeta «' + handle.name + '»');
    return handle;
  }
  function chooseDest(z) {
    return U.openModal('<h2>Importar «' + escapeHTML(z.title) + '»</h2><p>' + Object.keys(z.files).length + ' archivos. ¿Dónde lo guardo?</p>' +
      '<div class="modal-actions"><button data-close="cancel">Cancelar</button><button id="izBrowser">En este navegador</button><button class="primary" id="izFolder">En una carpeta…</button></div>', (box, close) => {
      $('#izBrowser', box).addEventListener('click', () => close('browser'));
      $('#izFolder', box).addEventListener('click', () => close('folder'));
    }).then(v => (v === 'browser' || v === 'folder') ? v : null);
  }
  function pickZip() {
    const inp = document.createElement('input');
    inp.type = 'file'; inp.accept = '.zip,application/zip,application/x-zip-compressed';
    inp.addEventListener('change', async () => {
      const f = inp.files && inp.files[0]; if (!f) return;
      try { await importZipBytes(new Uint8Array(await f.arrayBuffer())); }
      catch (e) { U.alertModal('No se pudo importar', escapeHTML(e.message || String(e))); }
    });
    inp.click();
  }
  $('#btnImportZip').addEventListener('click', pickZip);

  /* ---------- Pantallas angostas: selector de vista y menú «⋯» ---------- */
  $('#viewSelect').addEventListener('change', e => U.setView(e.target.value));
  const MORE = ['btnRead', 'btnVersions', 'btnExport', 'btnTrash', 'btnSettings', 'btnHelp', 'btnClose'];
  function closeMore() { const m = $('#moreMenu'); if (m) m.remove(); document.removeEventListener('pointerdown', outside, true); }
  function outside(e) { const m = $('#moreMenu'); if (m && !m.contains(e.target) && e.target.id !== 'btnMore') closeMore(); }
  function openMore() {
    if ($('#moreMenu')) { closeMore(); return; }
    const m = document.createElement('div');
    m.id = 'moreMenu'; m.className = 'more-menu'; m.setAttribute('role', 'menu');
    const label = id => { const b = $('#' + id); const t = (b.textContent || '').trim(); return id === 'btnSettings' ? 'Hoja y tipografía' : id === 'btnHelp' ? 'Ayuda y atajos' : id === 'btnRead' ? 'Leer en voz alta' : id === 'btnClose' ? 'Volver al inicio' : t; };
    m.innerHTML = MORE.map(id => '<button role="menuitem" data-id="' + id + '">' + escapeHTML(label(id)) + '</button>').join('') +
      '<button role="menuitem" data-act="zip">Exportar proyecto (.zip)</button>' +
      '<div class="more-foot"><span id="moreWords">' + escapeHTML($('#wordsTotal').textContent) + '</span> · <span>' + escapeHTML($('#saveStatus').textContent) + '</span></div>';
    m.addEventListener('click', e => {
      const b = e.target.closest('button'); if (!b) return;
      closeMore();
      if (b.dataset.act === 'zip') exportZip().catch(err => U.alertModal('No se pudo exportar', escapeHTML(err.message)));
      else $('#' + b.dataset.id).click();
    });
    document.body.appendChild(m);
    setTimeout(() => document.addEventListener('pointerdown', outside, true), 0);
  }
  $('#btnMore').addEventListener('click', openMore);
  // Índice flotante en pantallas angostas: arranca oculto y se cierra al tocar fuera
  const narrow = () => window.innerWidth <= 760;
  U.hooks.open.push(() => { S.sideNarrow = false; U.applyPrefs(); });
  let wasNarrow = narrow();
  window.addEventListener('resize', () => { if (narrow() !== wasNarrow) { wasNarrow = narrow(); if (S.project) U.applyPrefs(); } });
  document.addEventListener('pointerdown', e => {
    if (!S.project || !narrow() || !U.sidebarShown()) return;
    if (e.target.closest('#sidebar, #btnSidebar, #modalBack, .more-menu')) return;
    U.setSidebar(false);
  }, true);
  U.hooks.close.push(() => closeMore());

  /* ---------- Instalar como app (solo servida por http/https) ---------- */
  function setupPWA() {
    if (!/^https?:$/.test(location.protocol)) return false;
    const add = (rel, href, extra) => { if (document.querySelector('link[rel="' + rel + '"]')) return; const l = document.createElement('link'); l.rel = rel; l.href = href; Object.assign(l, extra || {}); document.head.appendChild(l); };
    add('manifest', 'manifest.webmanifest');
    add('apple-touch-icon', 'icons/icon-192.png');
    if ('serviceWorker' in navigator && (location.protocol === 'https:' || location.hostname === 'localhost' || location.hostname === '127.0.0.1')) {
      navigator.serviceWorker.register('sw.js').catch(() => {});
    }
    return true;
  }
  setupPWA();

  EN.ui.saveProjectZip = exportZip;
  EN.ui.newBrowserProject = newBrowserProject;
  EN.ui.portable = { renderBrowserProjects, openBrowser, newBrowserProject, projectZip, exportZip, readZip, importZipBytes, pickZip, openMore, closeMore, setupPWA, current: () => current };
  // la pantalla de inicio ya se dibujó antes de cargar este módulo
  if (!S.project) renderBrowserProjects();
})();
