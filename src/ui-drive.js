/* ===================================================================
 * Tesela — Google Drive (interfaz)
 * - Conectar con Google (Google Identity Services, permiso drive.file: Tesela solo
 *   ve lo que crea ella misma, no el resto de tu Drive). El script de Google se
 *   carga solo cuando se usa Drive.
 * - Proyectos en Drive: lista en el inicio, nuevo proyecto, copiar el abierto a Drive.
 * - Estado de subida en la barra y aviso si el proyecto cambió desde otro equipo.
 * - Exportar el texto final a Google Docs (en un solo sentido).
 * =================================================================== */
(function () {
  'use strict';
  const EN = window.EN, U = EN.ui, A = EN.app, D = EN.Drive;
  const { escapeHTML, fmtNum } = EN.util;
  const S = U.S, $ = U.$, $$ = U.$$;
  const SCOPE = 'https://www.googleapis.com/auth/drive.file';
  // ID de cliente OAuth del proyecto de Google Cloud de Tesela (no es secreto).
  const BUILT_IN_CLIENT_ID = '831540298745-gk69bj0vipk7t3m89rlfcg7cjslpo8q0.apps.googleusercontent.com';
  // Clave de API para el selector de archivos de Google (Picker), restringida al sitio. Tampoco es secreta.
  const BUILT_IN_API_KEY = '';
  // Gancho de las pruebas automáticas: solo se acepta servido desde este mismo equipo (127.0.0.1 o localhost).
  const testHookAllowedFor = host => host === '127.0.0.1' || host === 'localhost';
  const testHookAllowed = () => testHookAllowedFor(location.hostname);
  const TEST = (testHookAllowed() && window.__TESELA_DRIVE_TEST__) || null;
  const ls = { get(k) { try { return localStorage.getItem(k); } catch (_) { return null; } }, set(k, v) { try { if (v == null) localStorage.removeItem(k); else localStorage.setItem(k, v); } catch (_) {} } };
  const clientId = () => ls.get('tesela.drive.clientId') || BUILT_IN_CLIENT_ID;
  const apiKey = () => ls.get('tesela.drive.apiKey') || BUILT_IN_API_KEY;
  // El número de proyecto de Google Cloud es la primera parte del ID de cliente (antes del guion).
  const appId = () => (clientId().match(/^(\d+)-/) || [])[1] || '';
  // Archivos importados: solo lectura para siempre (también entre sesiones)
  const protectedIds = () => { try { return EN.util.safeJSON(ls.get('tesela.drive.protected') || '[]'); } catch (_) { return []; } };
  const rememberProtected = id => { const l = protectedIds(); if (!l.includes(id)) { l.push(id); ls.set('tesela.drive.protected', JSON.stringify(l.slice(-500))); } D.protect(id); };
  protectedIds().forEach(D.protect);

  /* ---------- Equipo (para el aviso «cambió en otra PC») ---------- */
  function deviceName() {
    const ua = navigator.userAgent || '';
    const os = /Windows/.test(ua) ? 'Windows' : /Android/.test(ua) ? 'Android' : /iPhone|iPad/.test(ua) ? 'iPhone o iPad' : /Mac OS X/.test(ua) ? 'Mac' : /Linux/.test(ua) ? 'Linux' : 'otro equipo';
    const br = /Edg\//.test(ua) ? 'Edge' : /OPR\//.test(ua) ? 'Opera' : /Firefox\//.test(ua) ? 'Firefox' : /Chrome\//.test(ua) ? 'Chrome' : /Safari\//.test(ua) ? 'Safari' : 'navegador';
    return os + ' · ' + br;
  }
  function device() {
    let id = ls.get('tesela.device');
    if (!id) { id = 'd' + Date.now().toString(36) + Math.random().toString(36).slice(2, 8); ls.set('tesela.device', id); }
    return { id, name: deviceName() };
  }

  /* ---------- Sesión con Google ---------- */
  const Auth = {
    token: null, exp: 0, loading: null,
    valid() { return !!this.token && Date.now() < this.exp - 60000; },
    loadGis() {
      if (TEST || (window.google && google.accounts && google.accounts.oauth2)) return Promise.resolve();
      if (!this.loading) this.loading = new Promise((res, rej) => {
        const s = document.createElement('script');
        s.src = 'https://accounts.google.com/gsi/client'; s.async = true;
        s.onload = () => res(); s.onerror = () => { this.loading = null; s.remove(); rej(new Error('No se pudo cargar el inicio de sesión de Google. ¿Hay conexión?')); };
        document.head.appendChild(s);
      });
      return this.loading;
    },
    preload() { if (clientId() || TEST) this.loadGis().catch(() => {}); },
    // Hay que llamarlo desde un clic (Google abre una ventana).
    async connect() {
      if (TEST && TEST.connectFail) throw new Error('Se cerró la ventana de Google sin conectar.');
      if (TEST) { this.token = TEST.token; this.exp = Date.now() + 3600e3; ls.set('tesela.drive.used', '1'); this.remember(); return this.token; }
      if (!clientId()) throw new D.DriveError('Falta el ID de cliente de Google.', { noClient: true });
      await this.loadGis();
      // Cuenta recordada en este equipo: Google se salta el selector de cuentas (login_hint) y,
      // como ya diste permiso a Tesela, la ventana se abre y se cierra sola. Sin servidor no hay
      // «refresh token»: Google exige un clic para cada token nuevo (dura alrededor de 1 h).
      const hint = ls.get('tesela.drive.hint');
      return new Promise((resolve, reject) => {
        const cfg = {
          client_id: clientId(), scope: SCOPE,
          callback: r => {
            if (r && r.error) return reject(new Error(r.error === 'access_denied' ? 'No diste permiso a Tesela para usar Drive.' : 'Google respondió: ' + (r.error_description || r.error)));
            if (!google.accounts.oauth2.hasGrantedAllScopes(r, SCOPE)) return reject(new Error('Falta el permiso para guardar en Drive. Volvé a conectar y tildá la casilla de Drive.'));
            this.token = r.access_token; this.exp = Date.now() + (+r.expires_in || 3600) * 1000;
            ls.set('tesela.drive.used', '1');
            this.remember();
            resolve(this.token);
          },
          error_callback: e => reject(new Error(e && e.type === 'popup_closed' ? 'Se cerró la ventana de Google sin conectar.' : e && e.type === 'popup_failed_to_open' ? 'El navegador bloqueó la ventana de Google. Permití las ventanas emergentes para este sitio.' : 'No se pudo conectar con Google.'))
        };
        if (hint) cfg.login_hint = hint;
        const tc = google.accounts.oauth2.initTokenClient(cfg);
        tc.requestAccessToken(hint ? { prompt: '' } : {});
      });
    },
    // Guarda solo el correo de la cuenta (para login_hint), nunca el token.
    async remember() {
      try {
        const mail = await api().account();
        if (mail && /^[^\s@<>"]{1,64}@[^\s@<>"]{1,190}$/.test(mail)) ls.set('tesela.drive.hint', mail);
      } catch (_) {}
    },
    account() { return ls.get('tesela.drive.hint'); },
    async get(force) {
      if (TEST && TEST.tokenFn) return TEST.tokenFn(force);
      if (this.valid() && !force) return this.token;
      throw new D.DriveError('La sesión de Google Drive venció.', { needAuth: true });
    },
    disconnect() {
      if (this.token && !TEST && window.google && google.accounts && google.accounts.oauth2) { try { google.accounts.oauth2.revoke(this.token, () => {}); } catch (_) {} }
      this.token = null; this.exp = 0; ls.set('tesela.drive.hint', null);
    }
  };
  const api = () => new D.DriveApi({ getToken: f => Auth.get(f), base: TEST ? TEST.base : undefined });
  async function ensureConnected() { if (!Auth.valid()) await Auth.connect(); }

  /* ---------- Proyectos conocidos en este equipo ---------- */
  const known = {
    all() { try { return EN.util.safeJSON(ls.get('tesela.drive.known') || '[]'); } catch (_) { return []; } },
    put(m) { const l = this.all().filter(x => x.id !== m.id); l.unshift(Object.assign({}, this.all().find(x => x.id === m.id) || {}, m)); ls.set('tesela.drive.known', JSON.stringify(l.slice(0, 40))); },
    drop(id) { ls.set('tesela.drive.known', JSON.stringify(this.all().filter(x => x.id !== id))); }
  };
  function storesFor(folderId) {
    if (TEST && TEST.memory) { const m = (storesFor.mem = storesFor.mem || {}); return m[folderId] = m[folderId] || { local: new EN.MemoryStore('l'), state: new EN.MemoryStore('s') }; }
    return { local: new EN.IDBStore('drv_' + folderId, 'Drive'), state: new EN.IDBStore('drs_' + folderId, 'Drive') };
  }
  function mk(folderId, title) {
    const st = storesFor(folderId);
    return new D.DriveSync({ api: api(), folderId, title, local: st.local, state: st.state, device: device(), onStatus: onDriveStatus, onRemoteChange: onRemoteChange });
  }

  /* ---------- Estado en la barra ---------- */
  let cur = null; // DriveSync del proyecto abierto
  let checkTimer = null;
  const chip = () => $('#btnDrive');
  function onDriveStatus(state, info) {
    if (!cur) return;
    const el = chip(); if (!el) return;
    const n = cur.pendingCount();
    const txt = {
      saved: ['Drive', 'Todo subido a Google Drive' + (info instanceof Date ? ' (' + info.toLocaleTimeString('es-AR', { hour: '2-digit', minute: '2-digit' }) + ')' : '')],
      pending: ['Drive…', n + ' cambio(s) por subir a Drive'],
      syncing: ['Drive…', 'Subiendo a Drive…'],
      offline: ['Drive ✕', 'Sin conexión: los cambios están guardados en este equipo y suben solos cuando vuelva internet'],
      auth: ['Drive ✕', 'La sesión de Google venció: tocá para reconectar. Los cambios esperan guardados en este equipo.'],
      conflict: ['Drive !', 'El proyecto cambió en Drive desde otro equipo'],
      error: ['Drive ✕', 'No se pudo subir a Drive: ' + (info && info.message ? info.message : 'error')]
    }[state] || ['Drive', ''];
    el.dataset.state = state; el.querySelector('span').textContent = txt[0]; el.title = txt[1];
    if (state === 'auth') U.showBanner('drive', '<b>La sesión de Google Drive venció.</b> Lo que escribís se sigue guardando en este equipo; se sube cuando reconectes.', [['Reconectar', reconnect]]);
    else if (state === 'saved' && $('#banner').className === 'drive' && !cur.conflict) U.hideBanner('drive');
  }
  async function reconnect() {
    try { await Auth.connect(); U.hideBanner('drive'); if (cur) { cur.failures = 0; await cur.push(); } }
    catch (e) { U.alertModal('No se pudo reconectar', escapeHTML(e.message)); }
  }
  function onRemoteChange(c) {
    if (!cur || !S.project) return;
    const when = c.at ? new Date(c.at).toLocaleString('es-AR', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }) : '';
    if (c.trashed) { U.showBanner('drive', '<b>Este proyecto está en la papelera de Drive.</b> No se sube nada hasta que lo restaures desde drive.google.com.', []); return; }
    U.syncEditorNow();
    const pending = cur.pendingCount();
    const who = c.mine ? 'otra pestaña de este equipo' : (c.devName || 'otro equipo');
    const msg = '<b>Este proyecto cambió en Drive</b> desde ' + escapeHTML(who) + (when ? ' (' + escapeHTML(when) + ')' : '') + '.' +
      (pending ? ' En este equipo hay ' + pending + ' cambio(s) sin subir.' : '');
    const btns = pending ? [['Traer lo de Drive', () => resolve('remote')], ['Subir lo de este equipo', () => resolve('mine')]] : [['Cargar los cambios', () => resolve('remote')]];
    U.showBanner('drive', msg, btns);
  }
  // Cierra el proyecto, resuelve el aviso y lo vuelve a abrir.
  async function resolve(choice) {
    if (!cur) return;
    const meta = { id: cur.folderId, title: cur.name };
    U.syncEditorNow(); await U.flushAll();
    const hadPending = cur.pendingCount() > 0;
    if (choice === 'mine') {
      const ok = await U.confirmModal({ title: 'Subir lo de este equipo', body: 'Se reemplaza lo que está en Drive por la versión de este equipo. Lo que se cambió en el otro equipo queda en el historial de versiones de Drive (drive.google.com → clic derecho en el archivo → Versiones), no en Tesela.', ok: 'Subir mi versión', danger: true });
      if (!ok) return;
    }
    U.hideBanner('drive');
    if (!(await A.closeProject())) return;
    const s = mk(meta.id, meta.title); await s.loadState();
    try {
      if (choice === 'mine') await s.keepMine();
      else {
        if (hadPending) await saveLocalCopy(s);
        await s.takeRemote();
      }
    } catch (e) { U.alertModal('No se pudo actualizar desde Drive', escapeHTML(e.message) + '<br>Lo de este equipo sigue guardado acá.'); return; }
    await enter(s);
  }
  async function saveLocalCopy(s) {
    if (!EN.BrowserProjects.available()) return null;
    const files = await s.snapshotLocal();
    if (!files['project.json']) return null;
    const title = (s.name || 'Proyecto') + ' (copia de este equipo, ' + new Date().toLocaleDateString('es-AR') + ')';
    try { const pj = JSON.parse(files['project.json']); pj.title = title; files['project.json'] = JSON.stringify(pj, null, 2) + '\n'; } catch (_) {}
    const { meta, store } = await EN.BrowserProjects.create(title);
    await store.writeAll(files);
    U.toast('Tus cambios sin subir quedaron en «' + title + '», en este navegador.');
    return meta;
  }

  /* ---------- Abrir un proyecto de Drive ---------- */
  function busy(msg) {
    let el = $('#driveBusy');
    if (!msg) { if (el) el.remove(); return; }
    if (!el) { el = document.createElement('div'); el.id = 'driveBusy'; el.className = 'drive-busy'; document.body.appendChild(el); }
    el.textContent = msg;
  }
  async function openDrive(meta) {
    try {
      try { await ensureConnected(); }
      catch (e) {
        // Sin Google (sin internet, ventana cerrada o bloqueada): se abre la copia de este equipo
        // y lo que se escriba sube al reconectar. Nunca se pierde lo escrito.
        if (e && e.noClient) throw e;
        const s0 = mk(meta.id, meta.title); await s0.loadState();
        if ((await s0.local.readText('project.json')) == null) throw e;
        await enter(s0);
        s0._status('auth');
        U.showBanner('drive', '<b>Sin conexión con Google Drive.</b> Abriste la copia de este equipo; lo que escribas se guarda acá y sube cuando reconectes.', [['Conectar', reconnect]]);
        return s0;
      }
      busy('Abriendo «' + (meta.title || 'proyecto') + '» desde Drive…');
      const s = mk(meta.id, meta.title); await s.loadState();
      let offline = false;
      if (s.hasPending()) {
        let c = null;
        try { c = await s.check(); } catch (e) { if (e.offline) offline = true; else throw e; }
        if (c && !c.trashed) {
          busy(null);
          const choice = await U.openModal('<h2>El proyecto cambió en otro equipo</h2><p>«' + escapeHTML(meta.title || '') + '» se guardó en Drive desde ' + escapeHTML(c.devName || 'otro equipo') + ', y en este equipo hay ' + s.pendingCount() + ' cambio(s) que no llegaron a subirse.</p>' +
            '<p class="hint">«Traer lo de Drive» guarda antes tus cambios como copia en este navegador. «Subir lo mío» reemplaza lo de Drive (queda en el historial de versiones de Drive).</p>' +
            '<div class="modal-actions"><button data-close="cancel">Cancelar</button><button id="dcMine">Subir lo mío</button><button class="primary" id="dcRemote">Traer lo de Drive</button></div>', (box, close) => {
            $('#dcMine', box).addEventListener('click', () => close('mine'));
            $('#dcRemote', box).addEventListener('click', () => close('remote'));
          });
          if (choice !== 'mine' && choice !== 'remote') return null;
          busy('Actualizando…');
          if (choice === 'mine') await s.keepMine(); else { await saveLocalCopy(s); await s.takeRemote(); }
        }
      }
      if (!offline) {
        try { await s.pull(); }
        catch (e) {
          if (!e.offline || (await s.local.readText('project.json')) == null) throw e;
          offline = true;
        }
      }
      busy(null);
      await enter(s);
      if (offline) U.showBanner('drive', '<b>Sin conexión con Drive.</b> Abriste la copia que hay en este equipo; lo que escribas sube solo cuando vuelva internet.', []);
      return s;
    } catch (e) {
      busy(null);
      if (e && e.noClient) { openPanel(); return null; }
      U.alertModal('No se pudo abrir desde Drive', escapeHTML(e.message || String(e)));
      return null;
    }
  }
  async function enter(s) {
    cur = s;
    const ok = await A.openStore(s, { drive: true });
    if (!ok) { cur = null; return false; }
    const imp = S.project.settings && S.project.settings.importedFrom;
    if (imp && imp.id) rememberProtected(imp.id);
    known.put({ id: s.folderId, title: S.project.title || s.name, words: U.totalWords(), modified: new Date().toISOString() });
    s.setInfo({ title: S.project.title || s.name, words: U.totalWords() });
    onDriveStatus(s.hasPending() ? 'pending' : 'saved', s.lastSync);
    if (s.hasPending()) s.push().catch(() => {});
    clearInterval(checkTimer);
    checkTimer = setInterval(() => { if (document.visibilityState === 'visible' && cur && !cur.conflict && Auth.valid()) cur.checkNow().catch(() => {}); }, 60000);
    return true;
  }
  function onFocus() { if (cur && !cur.conflict && Auth.valid()) cur.checkNow().catch(() => {}); }
  window.addEventListener('focus', onFocus);
  // Al salir de la pestaña (cambiar de app, cerrar, minimizar) se sube ya lo pendiente: el
  // guardado en Drive espera 15 s y no conviene dejarlo solo en este equipo (v8.5).
  const flushNow = () => { if (cur && !cur.conflict && cur.hasPending() && !cur.inFlight) cur.push().catch(() => {}); };
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') onFocus(); else flushNow(); });
  window.addEventListener('pagehide', flushNow);
  window.addEventListener('beforeunload', e => { if (cur && cur.hasPending()) { flushNow(); e.preventDefault(); e.returnValue = ''; } });
  window.addEventListener('online', () => { if (cur && (cur.status === 'offline' || cur.hasPending())) { cur.failures = 0; cur.push().catch(() => {}); } });

  U.hooks.open.push(() => { const el = chip(); if (el) { el.hidden = false; if (!cur || !S.drive) { el.dataset.state = 'off'; el.querySelector('span').textContent = 'Drive'; el.title = 'Guardar este proyecto en Google Drive o exportarlo a Google Docs'; } } });
  U.hooks.saved.push(() => {
    if (!cur || !S.drive || !S.project) return;
    cur.setInfo({ title: S.project.title || cur.name, words: U.totalWords() });
    known.put({ id: cur.folderId, title: S.project.title || cur.name, words: U.totalWords(), modified: new Date().toISOString() });
  });
  U.hooks.close.push(async () => {
    clearInterval(checkTimer);
    if (!cur) return;
    const s = cur; cur = null;
    await s.close();
    if (s.hasPending()) U.toast('Quedan ' + s.pendingCount() + ' cambio(s) por subir a Drive: están guardados en este equipo y suben la próxima vez que lo abras con conexión.');
  });

  /* ---------- Crear en Drive ---------- */
  async function filesOf(store) {
    const out = {};
    const paths = store.listAll ? await store.listAll() : [];
    for (const p of paths) { const t = await store.readText(p); if (t != null) out[p] = t; }
    return out;
  }
  async function newDriveProject() {
    try {
      await ensureConnected();
      const title = await askTitle();
      if (!title) return null;
      busy('Creando «' + title + '» en Drive…');
      const tmp = new EN.MemoryStore(title);
      await EN.Persist.init(tmp, title);
      const root = await api().root(true);
      const s = await D.createProject(api(), root.id, title, await filesOf(tmp), mk);
      busy(null);
      await enter(s);
      U.toast('Proyecto creado en tu Drive, carpeta «' + D.ROOT_NAME + '».');
      return s;
    } catch (e) { busy(null); if (e && e.noClient) { openPanel(); return null; } U.alertModal('No se pudo crear en Drive', escapeHTML(e.message || String(e))); return null; }
  }
  function askTitle() {
    return U.openModal('<h2>Proyecto nuevo en Drive</h2><p><input id="dnTitle" type="text" placeholder="Título del proyecto" autofocus></p><p class="hint">Se guarda en tu Google Drive, en la carpeta «' + escapeHTML(D.ROOT_NAME) + '», y lo podés seguir desde cualquier equipo entrando a Tesela con la misma cuenta.</p>' +
      '<div class="modal-actions"><button data-close="cancel">Cancelar</button><button class="primary" id="dnOk">Crear</button></div>', (box, close) => {
      const ok = () => close('t:' + ($('#dnTitle', box).value.trim() || 'Sin título'));
      $('#dnOk', box).addEventListener('click', ok);
      $('#dnTitle', box).addEventListener('keydown', e => { if (e.key === 'Enter') { e.preventDefault(); ok(); } });
    }).then(v => (typeof v === 'string' && v.startsWith('t:')) ? v.slice(2) : null);
  }
  // Copia el proyecto abierto (carpeta o navegador) a Drive y pasa a trabajar sobre la copia.
  async function copyToDrive() {
    if (!S.project || S.drive) return null;
    try {
      await ensureConnected();
      U.syncEditorNow(); await U.flushAll();
      const title = S.project.title || S.store.name || 'Sin título';
      busy('Copiando «' + title + '» a Drive…');
      const files = await filesOf(S.store);
      if (!files['project.json']) throw new Error('No encontré project.json en el proyecto abierto.');
      const root = await api().root(true);
      const s = await D.createProject(api(), root.id, title, files, mk);
      busy(null);
      if (!(await A.closeProject())) return null;
      await enter(s);
      U.toast('Copiado a Drive (' + Object.keys(files).length + ' archivos). El original quedó como estaba.');
      return s;
    } catch (e) { busy(null); if (e && e.noClient) { openPanel(); return null; } U.alertModal('No se pudo copiar a Drive', escapeHTML(e.message || String(e))); return null; }
  }

  /* ---------- Exportar a Google Docs ---------- */
  async function exportDocs(o) {
    try {
      await ensureConnected();
      U.syncEditorNow();
      const P = S.project;
      const whole = (o.scope || 'obra') === 'obra';
      const bytes = EN.app.exportDocxBytes(o);
      const name = (P.title || 'Sin título') + (whole ? '' : o.scope === 'capitulo' ? ' (capítulo)' : ' (bloque)');
      busy('Subiendo a Google Docs…');
      const a = api();
      const root = await a.root(true);
      let prev = null;
      // Solo se actualiza un Doc que creó Tesela al exportar; nunca un documento importado ni otro ajeno.
      if (whole && P.settings && P.settings.gdocId) { try { prev = (await a.isTeselaExport(P.settings.gdocId)) || null; } catch (_) { prev = null; } }
      let mode = 'new';
      if (prev) {
        busy(null);
        mode = await U.openModal('<h2>Ya hay un Doc de esta obra</h2><p>«' + escapeHTML(prev.name) + '». ¿Lo actualizo (mismo enlace) o creo otro?</p><p class="hint">Actualizar reemplaza todo su contenido, también lo que se haya editado en Google Docs.</p>' +
          '<div class="modal-actions"><button data-close="cancel">Cancelar</button><button id="gdNew">Crear otro</button><button class="primary" id="gdUpd">Actualizar</button></div>', (box, close) => {
          $('#gdNew', box).addEventListener('click', () => close('new'));
          $('#gdUpd', box).addEventListener('click', () => close('update'));
        });
        if (mode !== 'new' && mode !== 'update') return null;
        busy('Subiendo a Google Docs…');
      }
      let doc;
      if (mode === 'update' && !D.isProtected(prev.id)) { try { doc = await a.updateDoc(prev.id, bytes); } catch (_) { doc = null; } }
      if (!doc) doc = await a.createDoc(name, root.id, bytes);
      if (whole && P.settings.gdocId !== doc.id) { P.settings.gdocId = doc.id; S.saver.markProject(); }
      busy(null);
      const url = 'https://docs.google.com/document/d/' + encodeURIComponent(doc.id) + '/edit';
      await U.openModal('<h2>Listo en Google Docs</h2><p>«' + escapeHTML(doc.name || name) + '» está en tu Drive, carpeta «' + escapeHTML(D.ROOT_NAME) + '».</p><p class="hint">Va en un solo sentido: lo que edites en Docs no vuelve a Tesela. Para traer texto de Docs, descargalo como DOCX y usá «Importar».</p>' +
        '<div class="modal-actions"><a class="btn primary" id="gdOpen" href="' + escapeHTML(url) + '" target="_blank" rel="noopener">Abrir en Google Docs</a><button data-close="ok">Cerrar</button></div>');
      return doc;
    } catch (e) { busy(null); if (e && e.noClient) { openPanel(); return null; } U.alertModal('No se pudo exportar a Google Docs', escapeHTML(e.message || String(e))); return null; }
  }

  /* ---------- Importar un archivo de Drive (siempre como copia) ----------
   * El archivo elegido queda en solo lectura: Tesela lo lee, arma un proyecto nuevo
   * dentro de su carpeta y trabaja sobre esa copia. El original no se escribe, renombra,
   * mueve ni borra (DriveApi corta cualquier pedido que no sea de lectura sobre él). */
  function loadPicker() {
    if (window.google && google.picker) return Promise.resolve();
    return new Promise((res, rej) => {
      const go = () => window.gapi.load('picker', { callback: res, onerror: () => rej(new Error('No se pudo cargar el selector de Google.')) });
      if (window.gapi) return go();
      const sc = document.createElement('script'); sc.src = 'https://apis.google.com/js/api.js'; sc.async = true;
      sc.onload = go; sc.onerror = () => { sc.remove(); rej(new Error('No se pudo cargar el selector de Google. ¿Hay conexión?')); };
      document.head.appendChild(sc);
    });
  }
  async function pickDriveFile() {
    if (TEST) return TEST.pick ? TEST.pick() : null;
    if (!apiKey()) throw new D.DriveError('Falta la clave de API del selector de Google.', { noKey: true });
    await loadPicker();
    return new Promise(resolve => {
      const P = google.picker;
      const view = new P.DocsView(P.ViewId.DOCS).setIncludeFolders(true).setSelectFolderEnabled(false)
        .setMimeTypes([D.GDOC, D.DOCX, 'text/plain', 'text/markdown', 'text/x-markdown'].join(','));
      const picker = new P.PickerBuilder().addView(view).setOAuthToken(Auth.token).setDeveloperKey(apiKey()).setAppId(appId())
        .setLocale('es').setTitle('Elegí el archivo a importar (Tesela trabaja sobre una copia)')
        .setCallback(d => { if (d.action === P.Action.PICKED) resolve(d.docs && d.docs[0] ? { id: d.docs[0].id, name: d.docs[0].name, mimeType: d.docs[0].mimeType } : null); else if (d.action === P.Action.CANCEL) resolve(null); })
        .build();
      picker.setVisible(true);
    });
  }
  async function importFromDrive() {
    try {
      await ensureConnected();
      const doc = await pickDriveFile();
      if (!doc) return null;
      rememberProtected(doc.id);
      busy('Leyendo «' + (doc.name || 'archivo') + '» (sin modificarlo)…');
      const a = api();
      const src = await a.readSource(doc.id);
      const I = EN.Importer;
      const items = I.parseFile(src.name, src.bytes);
      if (!items.some(i => i.t === 'p' || i.t === 'h')) throw new Error('El archivo no tiene texto.');
      const chapters = I.segment(items, I.defaultOptions(items));
      const files = await I.buildProjectFiles(src.title, chapters, 'es', { importedFrom: { id: src.meta.id, name: src.meta.name, kind: src.kind, version: String(src.meta.version || ''), at: new Date().toISOString() } });
      busy('Creando la copia en tu Drive…');
      const root = await a.root(true);
      const s = await D.createProject(a, root.id, src.title, files, mk);
      busy(null);
      if (S.project && !(await A.closeProject())) return s;
      await enter(s);
      const nb = chapters.reduce((n, c) => n + c.blocks.length, 0);
      U.toast('Importado como copia: ' + chapters.length + ' capítulo(s), ' + nb + ' bloque(s). «' + src.meta.name + '» no se modificó.');
      return s;
    } catch (e) {
      busy(null);
      if (e && e.noClient) { openPanel(); return null; }
      if (e && e.noKey) { askApiKey(); return null; }
      U.alertModal('No se pudo importar desde Drive', escapeHTML(e.message || String(e)));
      return null;
    }
  }
  function askApiKey() {
    return U.openModal('<h2>Falta la clave de API</h2><p>Para elegir un archivo de tu Drive, Google pide una <b>clave de API</b> del mismo proyecto de Google Cloud, con «Google Picker API» habilitada. Los pasos están en el README, sección «Google Drive».</p>' +
      '<p><input id="dpKey" type="text" placeholder="AIza…" spellcheck="false" style="width:100%"></p>' +
      '<div class="modal-actions"><button data-close="cancel">Cerrar</button><button class="primary" id="dpSaveKey">Guardar</button></div>', (box, close) => {
      $('#dpSaveKey', box).addEventListener('click', () => { const v = $('#dpKey', box).value.trim(); if (!/^AIza[\w-]{20,}$/.test(v)) { U.toast('No parece una clave de API (empieza con AIza).'); return; } ls.set('tesela.drive.apiKey', v); close(true); U.toast('Clave guardada. Ya podés importar.'); });
    });
  }

  /* ---------- Panel de Drive ---------- */
  function openPanel() {
    Auth.preload();
    const connected = Auth.valid();
    const cid = clientId();
    let body = '<h2>Google Drive</h2>';
    if (!cid && !TEST) {
      body += '<p>Para conectar Tesela con tu Drive hace falta el <b>ID de cliente</b> de tu proyecto de Google Cloud (gratis, sin tarjeta). Los pasos están en el README del repositorio, sección «Google Drive».</p>' +
        '<p><input id="dpCid" type="text" placeholder="…apps.googleusercontent.com" spellcheck="false" style="width:100%"></p>' +
        '<div class="modal-actions"><button data-close="cancel">Cerrar</button><button class="primary" id="dpSaveCid">Guardar</button></div>';
    } else if (S.project && S.drive && cur) {
      const st = { saved: 'Todo subido', pending: cur.pendingCount() + ' cambio(s) por subir', syncing: 'Subiendo…', offline: 'Sin conexión (los cambios esperan en este equipo)', auth: 'Hay que reconectar', conflict: 'Cambió en otro equipo', error: 'Error al subir' }[cur.status] || cur.status;
      body += '<div class="settings-grid"><label>Estado</label><div>' + escapeHTML(st) + (cur.lastSync ? ' · última subida ' + cur.lastSync.toLocaleTimeString('es-AR', { hour: '2-digit', minute: '2-digit' }) : '') + '</div>' +
        '<label>Este equipo</label><div>' + escapeHTML(device().name) + '</div>' +
        '<label>Sesión</label><div>' + (connected ? 'Conectado con Google' : 'Sin conectar') + '</div></div>' +
        '<p class="hint">Tesela guarda primero en este equipo y sube a Drive unos segundos después. Si el proyecto se abre en otro equipo, cada uno avisa cuando el otro guardó, para no pisar nada.</p>' +
        '<div class="modal-actions"><a class="btn" href="https://drive.google.com/drive/folders/' + encodeURIComponent(cur.folderId) + '" target="_blank" rel="noopener">Abrir la carpeta en Drive</a>' +
        (connected ? '<button id="dpCheck">Buscar cambios</button><button id="dpPush">Subir ahora</button>' : '<button class="primary" id="dpConnect">Conectar</button>') +
        '<button data-close="ok"' + (connected ? ' class="primary"' : '') + '>Cerrar</button></div>';
    } else {
      body += '<p>Guardá tus proyectos en tu Google Drive para seguirlos desde cualquier equipo. Tesela solo puede ver los archivos que crea ella (permiso «drive.file»), no el resto de tu Drive. Todo es gratis.</p>' +
        (S.project ? '<p>«' + escapeHTML(S.project.title || '') + '» está ' + (S.browser ? 'en este navegador' : S.memory ? 'en modo prueba' : 'en una carpeta de este equipo') + '. Podés copiarlo a Drive y seguir ahí; el original queda como está.</p>' : '') +
        '<div class="modal-actions">' + (connected ? '<button id="dpOff">Desconectar</button>' : '') + '<button data-close="cancel">Cerrar</button>' +
        (S.project && !S.memory ? '<button class="primary" id="dpCopy">Copiar a Drive</button>' : '') +
        (!S.project ? '<button id="dpImport">Importar un archivo de Drive</button><button class="primary" id="dpNew">Proyecto nuevo en Drive</button>' : '') + '</div>';
    }
    if (ls.get('tesela.drive.apiKey')) body = body.replace(/(<div class="modal-actions">)(?![\s\S]*<div class="modal-actions">)/, '<p class="hint">La clave del selector de Google está guardada solo en este navegador (no viaja a Drive, a los proyectos ni a las exportaciones).</p>$1<button id="dpForgetKey">Borrar la clave de este navegador</button>');
    return U.openModal(body, (box, close) => {
      const on = (sel, fn) => { const b = $(sel, box); if (b) b.addEventListener('click', fn); };
      on('#dpSaveCid', () => { const v = $('#dpCid', box).value.trim(); if (!/\.apps\.googleusercontent\.com$/.test(v)) { U.toast('No parece un ID de cliente (termina en .apps.googleusercontent.com).'); return; } ls.set('tesela.drive.clientId', v); close(true); Auth.preload(); U.toast('ID guardado. Ya podés conectar.'); renderDriveSection(); });
      on('#dpCopy', () => { close(true); copyToDrive(); });
      on('#dpNew', () => { close(true); newDriveProject(); });
      on('#dpImport', () => { close(true); importFromDrive(); });
      on('#dpPush', async () => { close(true); if (cur) { cur.failures = 0; await cur.push(); U.toast(cur.status === 'saved' ? 'Todo subido a Drive.' : 'Estado: ' + cur.status); } });
      on('#dpCheck', async () => { close(true); if (!cur) return; try { const c = await cur.checkNow(); if (!c) U.toast('Sin cambios desde otro equipo.'); } catch (e) { U.toast('No se pudo consultar Drive: ' + e.message); } });
      on('#dpConnect', () => { close(true); reconnect(); });
      on('#dpForgetKey', () => { ls.set('tesela.drive.apiKey', null); close(true); U.toast('Clave borrada de este navegador.'); });
      on('#dpOff', () => { Auth.disconnect(); close(true); U.toast('Desconectado de Google.'); renderDriveSection(); });
    });
  }

  /* ---------- Mostrar Drive solo donde se usa (v8.6) ---------- */
  // Es solo visual, no un control de acceso: quien entra a Tesela sin una cuenta autorizada no
  // ve una opción que no le va a funcionar. Se activa sola donde ya se conectó o hay una clave,
  // y se puede prender o apagar en «Cómo se guardan tus proyectos».
  function enabled() {
    const v = ls.get('tesela.drive.enabled');
    if (v === '0') return false;
    if (v === '1' || cur) return true;
    if (TEST && TEST.on !== false) return true;
    return !!(ls.get('tesela.drive.used') || ls.get('tesela.drive.hint') || ls.get('tesela.drive.apiKey') || ls.get('tesela.drive.clientId') || known.all().length);
  }
  function applyVisibility() {
    const on = enabled();
    const g = $('#driveGroup'); if (g) g.hidden = !on;
    const acts = $('.start-actions'); if (acts) acts.classList.toggle('solo', !on);
    const grid = $('#driveGrid'); if (grid) grid.hidden = !on;
    const help = $('#driveHelp'); if (help) help.hidden = !on;
    const c = chip(); if (c) c.hidden = !on;
    const b = $('#btnDriveSwitch'); if (b) b.textContent = on ? 'Ocultar Google Drive en este equipo' : 'Mostrar Google Drive en este equipo';
    const n = $('#driveSwitchNote'); if (n) n.hidden = on;
    const empty = $('#recentEmpty'); if (empty) empty.textContent = 'Todavía no hay proyectos. Empezá uno nuevo o abrí la carpeta de uno que ya tengas' + (on ? ', o conectá Google Drive.' : '.');
    return on;
  }
  async function toggleDrive() {
    if (enabled()) {
      let pend = 0;
      for (const k of known.all()) { try { const s = mk(k.id, k.title); await s.loadState(); pend += s.pendingCount(); s.closed = true; clearTimeout(s.timer); } catch (_) {} }
      const ok = await U.confirmModal({ title: 'Ocultar Google Drive', body: 'Se ocultan la sección de Drive, sus proyectos y la opción de exportar a Google Docs en este equipo. No se borra nada, ni acá ni en Drive, y vuelve a aparecer si lo mostrás de nuevo.' + (pend ? ' <b>Hay ' + pend + ' cambio(s) sin subir a Drive:</b> quedan guardados en este equipo y suben cuando vuelvas a mostrar Drive y abras el proyecto.' : ''), ok: 'Ocultar' });
      if (!ok) return;
      ls.set('tesela.drive.enabled', '0');
    } else ls.set('tesela.drive.enabled', '1');
    await renderDriveSection();
  }

  /* ---------- Inicio: sección «En Google Drive» ---------- */
  let remoteList = null;
  async function renderDriveSection() {
    const grid = $('#driveGrid'), link = $('#btnDriveStart'), note = $('#driveNote');
    if (!grid) return;
    if (!applyVisibility()) { grid.innerHTML = ''; U.updateProjectsEmpty(); return; }
    if (ls.get('tesela.drive.used')) Auth.preload();
    const loc = known.all();
    const map = new Map(loc.map(m => [m.id, Object.assign({}, m)]));
    if (remoteList) {
      for (const r of remoteList) map.set(r.id, Object.assign({}, map.get(r.id) || {}, r, { remote: true }));
      for (const id of [...map.keys()]) if (!remoteList.some(r => r.id === id)) map.get(id).missing = true;
    }
    const list = [...map.values()].sort((a, b) => String(b.modified || '').localeCompare(String(a.modified || '')));
    link.textContent = Auth.valid() ? 'Proyecto nuevo en Drive…' : 'Conectar con Google Drive…';
    $('#btnDriveImport').hidden = !Auth.valid();
    grid.innerHTML = '';
    if (note) note.textContent = Auth.valid() && remoteList
      ? 'Conectado. ' + (remoteList.length ? remoteList.length + (remoteList.length === 1 ? ' proyecto' : ' proyectos') + ' en tu Drive.' : 'Todavía no hay proyectos de Tesela en tu Drive.')
      : Auth.account() ? 'Este equipo recuerda la cuenta ' + Auth.account() + ': al abrir un proyecto, Google te reconecta solo.'
      : 'Solo ve lo que crea Tesela. Funciona sin conexión y sube cuando vuelve.';
    list.forEach(m => {
      const card = document.createElement('div');
      card.className = 'recent-card drive-card where-drive'; card.tabIndex = 0; card.setAttribute('role', 'button'); card.dataset.id = m.id;
      card.innerHTML = '<div class="rc-tiles"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M7 18h10.5a4 4 0 0 0 .5-7.97A6 6 0 0 0 6.34 9.1 4.5 4.5 0 0 0 7 18z" fill="currentColor"/></svg></div>' +
        '<div class="rc-body"><div class="rc-title">' + escapeHTML(m.title || 'Sin título') + '</div>' +
        '<div class="rc-meta">' + fmtNum(m.words || 0) + ' palabras' + (m.missing ? ' · ya no está en tu Drive' : '') + '</div>' +
        '<div class="rc-date">' + (m.modified ? 'editado el ' + new Date(m.modified).toLocaleString('es-AR', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }) : '') + '</div></div>' +
        '<button class="rc-remove" title="Quitar de este equipo (no borra nada de Drive)">×</button>';
      card.addEventListener('click', e => { if (e.target.closest('.rc-remove')) return; openDrive(m); });
      card.addEventListener('keydown', e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); openDrive(m); } });
      card.querySelector('.rc-remove').addEventListener('click', async e => {
        e.stopPropagation();
        const s = mk(m.id, m.title); await s.loadState();
        const pend = s.pendingCount();
        const ok = await U.confirmModal({ title: 'Quitar de este equipo', body: 'Se borra la copia de «' + escapeHTML(m.title || '') + '» que hay en este equipo. En Drive no se toca nada.' + (pend ? ' <b>Hay ' + pend + ' cambio(s) sin subir que se perderían.</b> Abrilo con conexión antes, para que suban.' : ''), ok: 'Quitar', danger: !!pend });
        if (!ok) return;
        for (const st of [s.local, s.stateStore]) for (const p of await st.listAll()) await st.remove(p);
        known.drop(m.id); if (remoteList) remoteList = remoteList.filter(r => r.id !== m.id);
        renderDriveSection();
      });
      grid.appendChild(card);
    });
    U.updateProjectsEmpty();
  }
  async function loadRemoteList() {
    const root = await api().root(false);
    remoteList = root ? await api().projects(root.id) : [];
    for (const r of remoteList) if (known.all().some(k => k.id === r.id)) known.put({ id: r.id, title: r.title, words: r.words, modified: r.modified });
    await renderDriveSection();
    // lo que quedó sin subir de proyectos cerrados sin conexión: se sube ahora
    for (const k of known.all()) {
      if (S.project) break;
      const s = mk(k.id, k.title); await s.loadState();
      if (s.hasPending()) { try { if (!(await s.check())) { await s.push(); } } catch (_) {} s.closed = true; clearTimeout(s.timer); }
    }
    return remoteList;
  }
  async function onStartLink() {
    try {
      if (!Auth.valid()) { await Auth.connect(); await loadRemoteList(); return; }
      await newDriveProject();
    } catch (e) { if (e && e.noClient) { openPanel(); return; } U.alertModal('No se pudo conectar con Drive', escapeHTML(e.message || String(e))); }
  }
  U.hooks.start.push(() => (Auth.valid() && enabled() ? loadRemoteList().catch(() => renderDriveSection()) : renderDriveSection()));
  $('#btnDriveSwitch').addEventListener('click', () => toggleDrive());
  $('#btnDriveStart').addEventListener('click', onStartLink);
  $('#btnDriveStart').addEventListener('pointerenter', () => Auth.preload());
  $('#btnDriveImport').addEventListener('click', () => importFromDrive());
  $('#btnDrive').addEventListener('click', () => { if (cur && cur.status === 'auth') reconnect(); else openPanel(); });

  EN.ui.drive = { enabled, applyVisibility, toggleDrive, testHookAllowed, testHookAllowedFor, Auth, api, mk, importFromDrive, pickDriveFile, apiKey, appId, openDrive, newDriveProject, copyToDrive, exportDocs, openPanel, renderDriveSection, loadRemoteList, known, device, current: () => cur, checkNow: () => cur && cur.checkNow(), clientId };
  if (!S.project) renderDriveSection();
})();
