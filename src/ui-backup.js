/* ===================================================================
 * Tesela — copia de seguridad automática
 * Elegís una carpeta destino una vez (por ejemplo dentro de «Google Drive para escritorio»).
 * Tesela copia la carpeta del proyecto completa (con .versiones) en <destino>/<proyecto>/<fecha_hora>/
 * al abrir, cada N minutos si hubo cambios y al volver al inicio. Conserva las últimas N copias.
 * =================================================================== */
(function () {
  'use strict';
  const EN = window.EN, U = EN.ui;
  const { escapeHTML } = EN.util;
  const S = U.S, $ = U.$;
  const STAMP_RE = /^\d{4}-\d{2}-\d{2}_\d{2}-\d{2}-\d{2}$/;
  const DONE_FILE = 'copia-completa.txt';

  function prefs() {
    if (!S.prefs.backup) S.prefs.backup = { minutes: 30, keep: 10 };
    return S.prefs.backup;
  }
  const st = { dest: null, state: 'off', last: null, error: null, dirty: false, busy: false, timer: null, tick: null };

  const DB = {
    open() {
      return new Promise((res, rej) => {
        if (!window.indexedDB) return rej(new Error('Sin IndexedDB'));
        const rq = indexedDB.open('tesela-copias', 1);
        rq.onupgradeneeded = () => rq.result.createObjectStore('kv');
        rq.onsuccess = () => res(rq.result); rq.onerror = () => rej(rq.error);
      });
    },
    async get(k) { try { const db = await this.open(); return await new Promise((res, rej) => { const rq = db.transaction('kv').objectStore('kv').get(k); rq.onsuccess = () => res(rq.result); rq.onerror = () => rej(rq.error); }); } catch (_) { return null; } },
    async put(k, v) { try { const db = await this.open(); await new Promise((res, rej) => { const tx = db.transaction('kv', 'readwrite'); tx.objectStore('kv').put(v, k); tx.oncomplete = res; tx.onerror = () => rej(tx.error); }); } catch (_) {} },
    async del(k) { try { const db = await this.open(); await new Promise((res, rej) => { const tx = db.transaction('kv', 'readwrite'); tx.objectStore('kv').delete(k); tx.oncomplete = res; tx.onerror = () => rej(tx.error); }); } catch (_) {} }
  };

  /* ---------- Copia ---------- */
  const pad = n => String(n).padStart(2, '0');
  function stamp(d) { d = d || new Date(); return d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate()) + '_' + pad(d.getHours()) + '-' + pad(d.getMinutes()) + '-' + pad(d.getSeconds()); }
  const safe = s => String(s || 'proyecto').replace(/[\\/:*?"<>|]+/g, '_').trim().slice(0, 100) || 'proyecto';
  async function copyTree(src, dst) {
    let n = 0;
    for await (const [name, h] of src.entries()) {
      if (h.kind === 'file') {
        const f = await h.getFile();
        const fh = await dst.getFileHandle(name, { create: true });
        const w = await fh.createWritable();
        try { await w.write(f); await w.close(); } catch (e) { try { await w.abort(); } catch (_) {} throw e; }
        n++;
      } else {
        const d = await dst.getDirectoryHandle(name, { create: true });
        n += await copyTree(h, d);
      }
    }
    return n;
  }
  async function listCopies(projDir) {
    const out = [];
    for await (const [name, h] of projDir.entries()) if (h.kind === 'directory' && STAMP_RE.test(name)) out.push(name);
    return out.sort();
  }
  // Copia srcRoot en destRoot/<projName>/<fecha>/ y deja las últimas «keep». Devuelve { name, files, removed }
  async function runBackup(srcRoot, destRoot, projName, keep, when) {
    if (srcRoot.isSameEntry && await srcRoot.isSameEntry(destRoot)) throw new Error('La carpeta de copias no puede ser la del proyecto.');
    if (srcRoot.resolve && await srcRoot.resolve(destRoot)) throw new Error('La carpeta de copias no puede estar dentro del proyecto.');
    const projDir = await destRoot.getDirectoryHandle(safe(projName), { create: true });
    let name = stamp(when), i = 1;
    const existing = await listCopies(projDir);
    while (existing.includes(name)) name = stamp(new Date((when || new Date()).getTime() + 1000 * i++));
    const dir = await projDir.getDirectoryHandle(name, { create: true });
    const files = await copyTree(srcRoot, dir);
    const fh = await dir.getFileHandle(DONE_FILE, { create: true });
    const w = await fh.createWritable(); await w.write('Copia de Tesela de «' + projName + '» terminada el ' + new Date().toLocaleString('es-AR') + ' (' + files + ' archivos).\n'); await w.close();
    const all = await listCopies(projDir);
    const old = all.slice(0, Math.max(0, all.length - Math.max(1, keep)));
    for (const o of old) { try { await projDir.removeEntry(o, { recursive: true }); } catch (_) {} }
    return { name, files, removed: old.length };
  }

  /* ---------- Estado e indicador ---------- */
  function rel(d) {
    const m = Math.round((Date.now() - d.getTime()) / 60000);
    if (m < 1) return 'recién'; if (m < 60) return 'hace ' + m + ' min';
    const h = Math.round(m / 60); return h < 24 ? 'hace ' + h + ' h' : d.toLocaleDateString('es-AR');
  }
  function paint() {
    const el = $('#backupStatus'); if (!el) return;
    const visible = !!(S.project && S.fsa && !S.memory);
    el.hidden = !visible; if (!visible) return;
    el.dataset.state = st.state;
    el.textContent = st.state === 'busy' ? 'Copiando…' : st.state === 'off' ? 'Copia: sin configurar' : st.state === 'perm' ? 'Copia: falta permiso' : st.state === 'error' ? 'Copia: falló' : 'Copia: ' + (st.last ? rel(st.last) : 'pendiente');
    el.title = st.state === 'error' ? 'La última copia falló: ' + (st.error || '') + '. Clic para ver.' : st.state === 'perm' ? 'Clic para dar permiso a la carpeta de copias.' : 'Copia de seguridad automática' + (st.dest ? ' en «' + st.dest.name + '»' : '') + '. Clic para configurar.';
  }
  async function permission(ask) {
    if (!st.dest) return 'none';
    if (!st.dest.queryPermission) return 'granted';
    let p = await st.dest.queryPermission({ mode: 'readwrite' });
    if (p !== 'granted' && ask && st.dest.requestPermission) p = await st.dest.requestPermission({ mode: 'readwrite' });
    return p;
  }
  async function backupNow(reason, ask) {
    if (st.busy || !S.project || !S.fsa || S.memory || !S.store || !S.store.root) return null;
    if (!st.dest) { st.state = 'off'; paint(); return null; }
    if (await permission(ask) !== 'granted') { st.state = 'perm'; paint(); if (reason === 'abrir') U.showBanner('info', 'La copia de seguridad necesita permiso para escribir en «' + escapeHTML(st.dest.name) + '». Tocá «Copia: falta permiso» abajo a la derecha.'); return null; }
    st.busy = true; st.state = 'busy'; paint();
    try {
      await U.flushAll();
      const r = await runBackup(S.store.root, st.dest, S.store.name || U.P().title, prefs().keep);
      st.last = new Date(); st.dirty = false; st.state = 'ok'; st.error = null;
      await DB.put('last:' + (S.store.name || ''), st.last.toISOString());
      return r;
    } catch (e) {
      st.state = 'error'; st.error = e.message || String(e);
      U.showBanner('error', 'No se pudo hacer la copia de seguridad: ' + escapeHTML(st.error));
      return null;
    } finally { st.busy = false; paint(); }
  }
  function schedule() {
    clearInterval(st.tick);
    st.tick = setInterval(() => {
      paint();
      if (!st.dest || !st.dirty || st.busy || st.state === 'perm') return;
      if (!st.last || Date.now() - st.last.getTime() >= prefs().minutes * 60000) backupNow('intervalo');
    }, 60000);
  }

  /* ---------- Configuración ---------- */
  async function chooseDest() {
    if (!window.showDirectoryPicker) { U.alertModal('No disponible', 'Este navegador no deja elegir carpetas. Usá Edge o Chrome.'); return false; }
    try {
      const h = await window.showDirectoryPicker({ id: 'tesela-copias', mode: 'readwrite' });
      if (S.store && S.store.root && ((S.store.root.isSameEntry && await S.store.root.isSameEntry(h)) || (S.store.root.resolve && await S.store.root.resolve(h)))) { U.alertModal('Elegí otra carpeta', 'La carpeta de copias no puede ser la del proyecto ni estar adentro.'); return false; }
      st.dest = h; await DB.put('dest', h);
      return true;
    } catch (e) { if (e && e.name !== 'AbortError') U.alertModal('No se pudo elegir la carpeta', escapeHTML(e.message)); return false; }
  }
  function dialog() {
    const o = prefs();
    if (st.state === 'perm') { backupNow('permiso', true); return; }
    U.openModal('<h2>Copia de seguridad automática</h2>' +
      '<p>' + (st.dest ? 'Destino: <b>' + escapeHTML(st.dest.name) + '</b> → <code>' + escapeHTML(safe(S.store && S.store.name)) + '/fecha_hora/</code>' : 'Todavía no elegiste dónde copiar. Si usás <b>Google Drive para escritorio</b>, elegí una carpeta dentro de tu unidad de Drive y la copia se sube sola.') + '</p>' +
      (st.last ? '<p>Última copia: ' + st.last.toLocaleString('es-AR') + '.</p>' : '') + (st.state === 'error' ? '<p class="danger-text">La última copia falló: ' + escapeHTML(st.error || '') + '</p>' : '') +
      '<div class="settings-grid"><label for="bkMin">Cada</label><div><input id="bkMin" type="number" min="5" max="240" step="5" value="' + o.minutes + '" style="width:70px"> minutos, si hubo cambios (también al abrir y al volver al inicio)</div>' +
      '<label for="bkKeep">Conservar</label><div><input id="bkKeep" type="number" min="1" max="100" value="' + o.keep + '" style="width:70px"> copias (se borran las más viejas de esta carpeta de copias)</div></div>' +
      '<p class="hint">Se copia la carpeta del proyecto entera, versiones y papelera incluidas. Las copias son carpetas comunes: para recuperar una, abrila con «Abrir carpeta» en el inicio.</p>' +
      '<div class="modal-actions">' + (st.dest ? '<button id="bkForget" class="danger">Dejar de copiar</button>' : '') + '<span class="spacer"></span><button id="bkPick">' + (st.dest ? 'Cambiar carpeta…' : 'Elegir carpeta…') + '</button>' + (st.dest ? '<button id="bkNow" class="primary">Copiar ahora</button>' : '') + '<button data-close="ok">Listo</button></div>', (box, close) => {
      const read = () => { o.minutes = Math.max(5, Math.min(240, +$('#bkMin', box).value || 30)); o.keep = Math.max(1, Math.min(100, +$('#bkKeep', box).value || 10)); U.savePrefs(); };
      box.addEventListener('change', read);
      $('#bkPick', box).addEventListener('click', async () => { read(); if (await chooseDest()) { close(true); const r = await backupNow('elegir', true); if (r) U.toast('Copia hecha en «' + st.dest.name + '»: ' + r.files + ' archivos.'); } });
      const now = $('#bkNow', box); if (now) now.addEventListener('click', async () => { read(); close(true); const r = await backupNow('manual', true); if (r) U.toast('Copia hecha: ' + r.files + ' archivos.'); });
      const fg = $('#bkForget', box); if (fg) fg.addEventListener('click', async () => { st.dest = null; st.state = 'off'; await DB.del('dest'); close(true); paint(); U.toast('Ya no se hacen copias automáticas. Las que ya están no se tocan.'); });
    });
  }

  U.hooks.open.push(async () => {
    st.dirty = false; st.last = null; st.error = null;
    if (!S.fsa || S.memory) { st.state = 'off'; paint(); return; }
    if (!st.dest) st.dest = await DB.get('dest');
    const last = await DB.get('last:' + (S.store.name || '')); st.last = last ? new Date(last) : null;
    st.state = st.dest ? 'ok' : 'off'; paint();
    schedule();
    if (st.dest) { st.dirty = true; backupNow('abrir'); }
  });
  U.hooks.change.push(() => { st.dirty = true; });
  U.hooks.close.push(async () => {
    clearInterval(st.tick);
    if (st.dest && st.dirty && st.state !== 'perm') await backupNow('cerrar');
    st.state = 'off'; paint();
  });
  $('#backupStatus').addEventListener('click', dialog);
  paint();
  EN.ui.backup = { runBackup, copyTree, listCopies, backupNow, dialog, state: st, stamp, paint, setDest: h => { st.dest = h; st.state = h ? 'ok' : 'off'; paint(); } };
})();
