/* ===================================================================
 * Tesela — Google Drive (sin DOM)
 * - DriveApi: llamadas REST a Drive v3 con un token OAuth (permiso drive.file:
 *   la app solo ve los archivos que creó ella misma).
 * - DriveSync: un proyecto guardado en una carpeta de Drive, con el mismo formato
 *   que en disco (project.json, bloques/*.md, .versiones/, .papelera/).
 *   Trabaja sobre una copia local (IndexedDB) y sube los cambios en segundo plano,
 *   así que escribir nunca espera a la red y sin conexión no se pierde nada.
 *   Cambios hechos desde otro equipo: cada subida marca project.json con
 *   appProperties {dev, devName, at}; si su «version» en Drive no es la última que
 *   vio este equipo, alguien más guardó y se avisa antes de pisar nada.
 * =================================================================== */
(function (global) {
  'use strict';
  const EN = global.EN = global.EN || {};
  const FOLDER = 'application/vnd.google-apps.folder';
  const GDOC = 'application/vnd.google-apps.document';
  const FIELDS = 'id,name,mimeType,version,modifiedTime,createdTime,parents,appProperties,trashed';
  const DOCX = 'application/vnd.openxmlformats-officedocument.wordprocessingml.document';
  const ROOT_NAME = 'Tesela (proyectos)';
  const sleep = ms => new Promise(r => setTimeout(r, ms));
  const qstr = s => "'" + String(s).replace(/\\/g, '\\\\').replace(/'/g, "\\'") + "'";
  const split = p => String(p).split('/').filter(Boolean);
  const dirOf = p => split(p).slice(0, -1).join('/');
  const baseOf = p => split(p).pop();
  const mimeOf = p => /\.json$/i.test(p) ? 'application/json' : /\.md$/i.test(p) ? 'text/markdown' : 'text/plain';
  // Se bajan al abrir; el resto (.versiones, .papelera) se baja cuando se usa.
  const eager = p => p === 'project.json' || /^bloques\/[^/]+$/.test(p);

  class DriveError extends Error {
    constructor(msg, extra) { super(msg); this.name = 'DriveError'; Object.assign(this, extra || {}); }
  }

  /* ---------------- API ---------------- */
  /* Archivos importados (ajenos a la carpeta de Tesela): solo lectura, siempre.
   * Cualquier pedido que no sea de lectura sobre uno de estos ids se corta acá, antes de salir a la red. */
  const PROTECTED = new Set();
  const protect = id => { if (id) PROTECTED.add(String(id)); };
  class DriveApi {
    // opts: { getToken(force) -> Promise<string>, fetch?, base? }
    constructor(opts) {
      this.getToken = opts.getToken;
      this.base = opts.base || 'https://www.googleapis.com';
      this._fetch = opts.fetch || ((u, i) => global.fetch(u, i));
      this.calls = 0;
    }
    async req(method, path, o) {
      o = o || {};
      const qs = o.query ? '?' + Object.entries(o.query).filter(([, v]) => v != null).map(([k, v]) => encodeURIComponent(k) + '=' + encodeURIComponent(v)).join('&') : '';
      const url = this.base + (o.upload ? '/upload/drive/v3' : '/drive/v3') + path + qs;
      const target = (path.match(/^\/files\/([^/?]+)/) || [])[1];
      if (method !== 'GET' && target && PROTECTED.has(decodeURIComponent(target))) throw new DriveError('Tesela no modifica archivos importados: trabaja sobre una copia.', { protected: true });
      let force = false, netFails = 0;
      for (let attempt = 0; attempt < 6; attempt++) {
        const token = await this.getToken(force);
        const headers = Object.assign({ Authorization: 'Bearer ' + token }, o.headers || {});
        let res;
        this.calls++;
        try { res = await this._fetch(url, { method, headers, body: o.body }); }
        catch (e) {
          if (++netFails >= 2) throw new DriveError('Sin conexión con Drive', { offline: true, cause: e });
          await sleep(500); continue;
        }
        if (res.status === 401 && !force) { force = true; continue; }
        if (res.status === 429 || res.status >= 500) { await sleep(Math.min(8000, 400 * Math.pow(2, attempt))); continue; }
        if (!res.ok) {
          let msg = 'Drive respondió ' + res.status;
          try { const j = await res.json(); if (j && j.error && j.error.message) msg += ': ' + j.error.message; } catch (_) {}
          throw new DriveError(msg, { status: res.status, auth: res.status === 401 });
        }
        if (o.bytes) return new Uint8Array(await res.arrayBuffer());
        if (o.raw) return res.text();
        if (res.status === 204) return null;
        const txt = await res.text();
        return txt ? JSON.parse(txt) : null;
      }
      throw new DriveError('Drive no respondió después de varios intentos', { offline: true });
    }
    async list(q, fields) {
      const out = []; let pageToken = null;
      do {
        const r = await this.req('GET', '/files', { query: { q, pageSize: 1000, pageToken, spaces: 'drive', orderBy: 'createdTime', fields: 'nextPageToken,files(' + (fields || FIELDS) + ')' } });
        out.push(...(r.files || [])); pageToken = r.nextPageToken || null;
      } while (pageToken);
      return out;
    }
    children(folderId) { return this.list(qstr(folderId) + ' in parents and trashed=false'); }
    get(id, fields) { return this.req('GET', '/files/' + encodeURIComponent(id), { query: { fields: fields || FIELDS } }); }
    // Correo de la cuenta conectada (para que Google se salte el selector de cuentas). Funciona con drive.file.
    async account() { const r = await this.req('GET', '/about', { query: { fields: 'user(emailAddress)' } }); return r && r.user && r.user.emailAddress ? String(r.user.emailAddress) : null; }
    patch(id, meta) { return this.req('PATCH', '/files/' + encodeURIComponent(id), { query: { fields: FIELDS }, headers: { 'Content-Type': 'application/json; charset=UTF-8' }, body: JSON.stringify(meta) }); }
    trash(id) { return this.patch(id, { trashed: true }); }
    download(id) { return this.req('GET', '/files/' + encodeURIComponent(id), { query: { alt: 'media' }, raw: true }); }
    downloadBytes(id) { return this.req('GET', '/files/' + encodeURIComponent(id), { query: { alt: 'media' }, bytes: true }); }
    exportBytes(id, mime) { return this.req('GET', '/files/' + encodeURIComponent(id) + '/export', { query: { mimeType: mime }, bytes: true }); }
    /* Lee un archivo elegido por el usuario fuera de la carpeta de Tesela, sin modificarlo:
     * lo marca como protegido y solo hace pedidos GET. Devuelve { name, bytes, kind }. */
    async readSource(id) {
      protect(id);
      const m = await this.get(id, 'id,name,mimeType,version');
      const base = String(m.name || 'Documento').replace(/\.(docx|md|markdown|txt|text)$/i, '');
      if (m.mimeType === GDOC) return { meta: m, title: base, name: base + '.docx', bytes: await this.exportBytes(id, DOCX), kind: 'Google Docs' };
      const ext = (String(m.name).match(/\.(docx|md|markdown|txt|text)$/i) || [])[1];
      const name = ext ? m.name : m.mimeType === DOCX ? base + '.docx' : /markdown/.test(m.mimeType) ? base + '.md' : base + '.txt';
      if (!ext && !/^(text\/|application\/vnd\.openxmlformats-officedocument\.wordprocessingml)/.test(m.mimeType)) throw new DriveError('Ese tipo de archivo no se puede importar (' + m.mimeType + '). Usá un documento de Google, .docx, .md o .txt.');
      return { meta: m, title: base, name, bytes: await this.downloadBytes(id), kind: ext ? ext.toUpperCase() : 'texto' };
    }
    createFolder(name, parentId, appProperties) {
      const meta = { name, mimeType: FOLDER, appProperties: appProperties || {} };
      if (parentId) meta.parents = [parentId];
      return this.req('POST', '/files', { query: { fields: FIELDS }, headers: { 'Content-Type': 'application/json; charset=UTF-8' }, body: JSON.stringify(meta) });
    }
    _multipart(meta, content, mime) {
      const b = 'tesela' + Math.random().toString(36).slice(2);
      const head = '--' + b + '\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n' + JSON.stringify(meta) + '\r\n--' + b + '\r\nContent-Type: ' + mime + '\r\n\r\n';
      const tail = '\r\n--' + b + '--';
      const body = typeof content === 'string' ? head + content + tail : new Blob([head, content, tail]);
      return { body, headers: { 'Content-Type': 'multipart/related; boundary=' + b } };
    }
    createFile(name, parentId, content, mime, extra) {
      const meta = Object.assign({ name, parents: [parentId] }, extra || {});
      const mp = this._multipart(meta, content, mime || mimeOf(name));
      return this.req('POST', '/files', { upload: true, query: { uploadType: 'multipart', fields: FIELDS }, headers: mp.headers, body: mp.body });
    }
    updateFile(id, content, mime, meta) {
      if (meta) {
        const mp = this._multipart(meta, content, mime);
        return this.req('PATCH', '/files/' + encodeURIComponent(id), { upload: true, query: { uploadType: 'multipart', fields: FIELDS }, headers: mp.headers, body: mp.body });
      }
      return this.req('PATCH', '/files/' + encodeURIComponent(id), { upload: true, query: { uploadType: 'media', fields: FIELDS }, headers: { 'Content-Type': mime }, body: content });
    }
    /* Carpeta raíz de la app en «Mi unidad». Si hubiera dos (dos equipos la crearon a la vez), se usa la más vieja. */
    async root(create) {
      const found = await this.list("appProperties has { key='tesela' and value='root' } and trashed=false");
      const roots = found.filter(f => f.mimeType === FOLDER);
      if (roots.length) return roots[0];
      if (!create) return null;
      return this.createFolder(ROOT_NAME, null, { tesela: 'root' });
    }
    async projects(rootId) {
      const list = await this.list(qstr(rootId) + " in parents and trashed=false and mimeType='" + FOLDER + "'");
      return list.filter(f => f.appProperties && f.appProperties.tesela === 'project').map(f => ({
        id: f.id, title: (f.appProperties.title || f.name), words: +(f.appProperties.words || 0) || 0, modified: f.appProperties.at || f.modifiedTime
      }));
    }
    /* Árbol completo de una carpeta: { files: {ruta: meta}, dirs: {ruta: id} }. Ignora documentos de Google y duplicados. */
    async tree(folderId) {
      const files = {}, dirs = { '': folderId };
      const walk = async (id, pre) => {
        const kids = await this.children(id);
        const sub = [];
        for (const k of kids) {
          // un nombre con / o \\, o que sea . o .., no puede convertirse en una ruta del proyecto
          if (typeof k.name !== 'string' || !k.name || /[\/\\\u0000-\u001f]/.test(k.name) || k.name === '.' || k.name === '..') continue;
          const path = pre + k.name;
          if (k.mimeType === FOLDER) { if (!dirs[path]) { dirs[path] = k.id; sub.push([k.id, path + '/']); } continue; }
          if (/^application\/vnd\.google-apps\./.test(k.mimeType)) continue;
          const prev = files[path];
          if (!prev || String(k.modifiedTime) > String(prev.modifiedTime)) files[path] = k;
        }
        await Promise.all(sub.map(([i, p]) => walk(i, p)));
      };
      await walk(folderId, '');
      return { files, dirs };
    }
    // Sube un .docx convirtiéndolo en documento de Google (o reemplaza el contenido de uno existente).
    createDoc(name, parentId, bytes) { return this.createFile(name, parentId, bytes, DOCX, { mimeType: GDOC, appProperties: { tesela: 'export' } }); }
    // ¿Es un Doc que creó Tesela al exportar? Solo esos se actualizan.
    async isTeselaExport(id) { if (PROTECTED.has(String(id))) return false; const m = await this.get(id, 'id,trashed,name,appProperties'); return !m.trashed && !!m.appProperties && m.appProperties.tesela === 'export' ? m : false; }
    updateDoc(id, bytes) { return this.updateFile(id, bytes, DOCX); }
  }

  // Huella rápida de un texto (cyrb53): para saber si un cambio volvió a quedar igual a lo que ya está en Drive.
  function hashText(str) {
    let h1 = 0xdeadbeef, h2 = 0x41c6ce57;
    for (let i = 0; i < str.length; i++) { const ch = str.charCodeAt(i); h1 = Math.imul(h1 ^ ch, 2654435761); h2 = Math.imul(h2 ^ ch, 1597334677); }
    h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^ Math.imul(h2 ^ (h2 >>> 13), 3266489909);
    h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^ Math.imul(h1 ^ (h1 >>> 13), 3266489909);
    return (4294967296 * (2097151 & h2) + (h1 >>> 0)).toString(36) + ':' + str.length;
  }
  const newSaveId = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 10);
  async function pool(items, n, fn) {
    const q = items.slice(); const run = async () => { while (q.length) await fn(q.shift()); };
    await Promise.all(Array.from({ length: Math.min(n, q.length) }, run));
  }

  /* ---------------- Sincronización de un proyecto ----------------
   * Implementa la misma interfaz de almacenamiento que FSAStore/IDBStore.
   * opts: { api, folderId, title, local (Store), state (Store), device: {id, name}, delay, maxWait, onStatus(state, info), onRemoteChange(info) }
   * Estados: 'saved' | 'pending' | 'syncing' | 'offline' | 'auth' | 'conflict' | 'error'
   */
  class DriveSync {
    constructor(opts) {
      this.api = opts.api; this.folderId = opts.folderId; this.name = opts.title || 'Proyecto en Drive';
      this.local = opts.local; this.stateStore = opts.state; this.device = opts.device || { id: 'equipo', name: 'este equipo' };
      // Local se guarda al instante; a Drive se sube recién cuando se deja de escribir un rato.
      this.delay = opts.delay != null ? opts.delay : 15000; this.maxWait = opts.maxWait != null ? opts.maxWait : 60000;
      this.onStatus = opts.onStatus || (() => {}); this.onRemoteChange = opts.onRemoteChange || (() => {});
      this.drive = true;
      this.files = {}; this.dirs = { '': this.folderId }; this.dirty = {}; this.seen = null; this.seenAt = null; this.rev = 0;
      this.info = null; this.sentInfo = null;
      this.timer = null; this.firstDirty = 0; this.inFlight = null; this.failures = 0;
      this.conflict = null; this.status = 'saved'; this.lastError = null; this.lastSync = null; this.closed = false;
    }
    _status(s, info) { this.status = s; try { this.onStatus(s, info); } catch (_) {} }
    async loadState() {
      const f = await this.stateStore.readText('files.json');
      if (f) { try { const j = EN.util.safeJSON(f); this.files = j.files || {}; this.dirs = Object.assign({ '': this.folderId }, j.dirs || {}); if (j.fmt === 2) { this.seen = j.seen || null; this.seenAt = j.seenAt || null; } /* antes de v8.5 «seen» era una versión de Drive: se descarta */ this.sentInfo = j.sentInfo || null; if (j.title) this.name = j.title; } catch (_) {} }
      const d = await this.stateStore.readText('dirty.json');
      if (d) { try { this.dirty = EN.util.safeJSON(d) || {}; } catch (_) { this.dirty = {}; } }
      for (const v of Object.values(this.dirty)) this.rev = Math.max(this.rev, v.rev || 0);
      return this;
    }
    async saveFiles() { await this.stateStore.writeText('files.json', JSON.stringify({ fmt: 2, files: this.files, dirs: this.dirs, seen: this.seen, seenAt: this.seenAt, sentInfo: this.sentInfo, title: this.name })); }
    async saveDirty() { await this.stateStore.writeText('dirty.json', JSON.stringify(this.dirty)); }
    pendingCount() { return Object.keys(this.dirty).length; }
    hasPending() { return this.pendingCount() > 0 || this._infoChanged(); }

    /* ---- interfaz de almacenamiento ---- */
    async readText(path) {
      const t = await this.local.readText(path);
      if (t != null) return t;
      const e = this.files[path];
      if (!e || this.dirty[path]) return null;
      let txt;
      try { txt = await this.api.download(e.id); }
      catch (err) { if (err && err.status === 404) return null; throw new DriveError('No se pudo bajar ' + path + ' de Drive (' + err.message + ').', { offline: err.offline }); }
      await this.local.writeText(path, txt);
      e.local = e.version; e.hash = hashText(txt); this.saveFiles().catch(() => {});
      return txt;
    }
    async writeText(path, text) {
      await this.local.writeText(path, text);
      const e = this.files[path];
      // un cambio que se deshizo antes de subir (el texto volvió a ser el de Drive) no cuenta
      if (e && e.hash && e.hash === hashText(String(text))) {
        if (this.dirty[path] && this.dirty[path].op === 'w') {
          delete this.dirty[path]; await this.saveDirty();
          if (!this.hasPending() && !this.inFlight) { clearTimeout(this.timer); this.timer = null; this.firstDirty = 0; if (!this.conflict) this._status('saved', this.lastSync); }
        }
        return;
      }
      await this._mark(path, 'w');
    }
    async remove(path) {
      await this.local.remove(path);
      if (this.files[path]) await this._mark(path, 'd');
      else if (this.dirty[path]) { delete this.dirty[path]; await this.saveDirty(); }
    }
    async listAll() {
      const set = new Set(await this.local.listAll());
      for (const p of Object.keys(this.files)) if (!(this.dirty[p] && this.dirty[p].op === 'd')) set.add(p);
      return [...set].sort();
    }
    async list(dir) {
      const pre = split(dir).join('/'); const p = pre ? pre + '/' : '';
      return (await this.listAll()).filter(k => k.startsWith(p) && !k.slice(p.length).includes('/')).map(k => k.slice(p.length));
    }
    async ensureDir() {}
    async isEmpty() { return (await this.listAll()).length === 0; }
    async writeAll(files) { for (const [p, t] of Object.entries(files)) { await this.local.writeText(p, t); this.dirty[p] = { op: 'w', rev: ++this.rev }; } await this.saveDirty(); this._schedule(); }

    async _mark(path, op) {
      this.dirty[path] = { op, rev: ++this.rev };
      await this.saveDirty();
      this._schedule();
    }
    // Título y palabras para mostrar en la lista de proyectos (se guardan en la carpeta)
    setInfo(info) { this.info = { title: String(info.title || this.name).slice(0, 90), words: String(info.words | 0) }; if (info.title) this.name = info.title; if (this._infoChanged()) this._schedule(); }
    _infoChanged() { return !!this.info && (!this.sentInfo || this.sentInfo.title !== this.info.title || this.sentInfo.words !== this.info.words); }
    _schedule(now) {
      if (this.closed) return;
      if (this.conflict) { this._status('conflict', this.conflict); return; }
      if (!this.firstDirty) this.firstDirty = Date.now();
      if (this.status !== 'offline' && this.status !== 'auth' && this.status !== 'error') this._status('pending', this.pendingCount());
      clearTimeout(this.timer);
      const wait = now ? 0 : Math.max(0, Math.min(this.delay, this.firstDirty + this.maxWait - Date.now()));
      this.timer = setTimeout(() => { this.push().catch(() => {}); }, wait);
    }
    /* Marca de guardado: un id nuevo en cada subida. Drive cambia la «version» de un archivo también por
     * procesos internos, así que el aviso de cambios compara este id y no la versión. */
    marker() { this._nextSave = newSaveId(); this._nextAt = new Date().toISOString(); return { appProperties: { tesela: 'project-json', dev: this.device.id, devName: String(this.device.name || '').slice(0, 60), at: this._nextAt, save: this._nextSave } }; }
    _sawOwn() { this.seen = this._nextSave; this.seenAt = this._nextAt; }

    // Crea (una sola vez, aunque se pida en paralelo) la carpeta de Drive para una ruta.
    _folder(dir) {
      if (this.dirs[dir]) return Promise.resolve(this.dirs[dir]);
      this._pendingDirs = this._pendingDirs || {};
      if (!this._pendingDirs[dir]) {
        this._pendingDirs[dir] = (async () => {
          const parent = await this._folder(dirOf(dir));
          const name = baseOf(dir);
          const existing = (await this.api.list(qstr(parent) + ' in parents and trashed=false and name=' + qstr(name) + " and mimeType='" + FOLDER + "'"))[0];
          const f = existing || await this.api.createFolder(name, parent);
          this.dirs[dir] = f.id;
          return f.id;
        })().finally(() => { delete this._pendingDirs[dir]; });
      }
      return this._pendingDirs[dir];
    }
    async _upload(path, text, withMarker) {
      const e = this.files[path];
      const meta = withMarker ? this.marker() : null;
      let r;
      if (e) {
        try { r = await this.api.updateFile(e.id, text, mimeOf(path), meta); }
        catch (err) { if (err && err.status === 404) { delete this.files[path]; return this._upload(path, text, withMarker); } throw err; }
      } else {
        const parent = await this._folder(dirOf(path));
        r = await this.api.createFile(baseOf(path), parent, text, mimeOf(path), meta || undefined);
      }
      this.files[path] = { id: r.id, version: String(r.version), local: String(r.version), hash: hashText(String(text)) };
      if (meta) this._sawOwn();
      return r;
    }
    // ¿Alguien guardó en Drive después de lo último que vio este equipo?
    async check() {
      const pj = this.files['project.json'];
      if (!pj) return null;
      const m = await this.api.get(pj.id, 'id,version,modifiedTime,appProperties,trashed');
      if (m.trashed) return { trashed: true };
      const ap = m.appProperties || {};
      // Se compara la marca propia de cada guardado (save + at), nunca la «version» de Drive:
      // Drive la sube solo por procesos internos, y eso disparaba avisos falsos (v8.5).
      // Una copia vieja de Tesela que guarda sin «save» igual cambia «at», y se detecta.
      if (!ap.save && !ap.at) return null; // proyecto sin marca: no se puede saber, no se avisa
      if (!this.seen && !this.seenAt) { this.seen = ap.save || null; this.seenAt = ap.at || null; this.saveFiles().catch(() => {}); return null; } // recién actualizado desde v8.4: se adopta la marca actual
      if (ap.save === this.seen && (!ap.at || !this.seenAt || ap.at === this.seenAt)) return null;
      return { version: String(m.version), dev: ap.dev || null, devName: ap.devName || '', at: ap.at || m.modifiedTime, mine: ap.dev === this.device.id };
    }
    async checkNow() {
      if (this.conflict || this.closed) return this.conflict;
      if (this.inFlight) return null; // la subida en curso hace su propia comprobación
      const c = await this.check();
      if (c) { this.conflict = c; this._status('conflict', c); try { this.onRemoteChange(c); } catch (_) {} }
      return c;
    }
    async push() {
      while (this.inFlight) { try { await this.inFlight; } catch (_) {} }
      if (this.closed) return;
      clearTimeout(this.timer); this.timer = null; this.firstDirty = 0;
      if (this.conflict) { this._status('conflict', this.conflict); return; }
      if (!this.hasPending()) { this._status('saved', this.lastSync); return; }
      this.inFlight = this._push();
      try { await this.inFlight; } finally { this.inFlight = null; }
    }
    async _push() {
      this._status('syncing', this.pendingCount());
      try {
        if (await this.checkNow()) return;
        const entries = Object.entries(this.dirty).sort((a, b) => (a[0] === 'project.json') - (b[0] === 'project.json') || a[1].rev - b[1].rev);
        let markedProject = false;
        await pool(entries.filter(([p]) => p !== 'project.json'), 4, ([path, d]) => this._pushOne(path, d));
        const pjEntry = entries.find(([p]) => p === 'project.json');
        if (pjEntry) { await this._pushOne(pjEntry[0], pjEntry[1], true); markedProject = !!this.files['project.json']; }
        const pj = this.files['project.json'];
        if (pj && !markedProject && entries.length) { const r = await this.api.patch(pj.id, this.marker()); pj.version = String(r.version); pj.local = pj.version; this._sawOwn(); }
        if (this._infoChanged()) {
          const inf = Object.assign({}, this.info);
          await this.api.patch(this.folderId, { name: inf.title || this.name, appProperties: { tesela: 'project', title: inf.title, words: inf.words, at: new Date().toISOString() } });
          this.sentInfo = inf;
        }
        await this.saveFiles(); await this.saveDirty();
        this.failures = 0; this.lastError = null; this.lastSync = new Date();
        if (this.hasPending()) { this._status('pending', this.pendingCount()); this._schedule(); }
        else this._status('saved', this.lastSync);
      } catch (e) {
        await this.saveFiles().catch(() => {}); await this.saveDirty().catch(() => {});
        this.failures++; this.lastError = e;
        const st = e && e.needAuth ? 'auth' : e && e.offline ? 'offline' : 'error';
        this._status(st, e);
        if (st !== 'auth') {
          clearTimeout(this.timer);
          this.timer = setTimeout(() => { if (this.status !== 'auth') this.push().catch(() => {}); }, Math.min(60000, 3000 * Math.pow(2, this.failures - 1)));
        }
      }
    }
    async _pushOne(path, d, withMarker) {
      if (d.op === 'w') {
        const text = await this.local.readText(path);
        if (text != null) await this._upload(path, text, withMarker);
      } else {
        const e = this.files[path];
        if (e) { try { await this.api.trash(e.id); } catch (err) { if (!err || err.status !== 404) throw err; } delete this.files[path]; }
      }
      if (this.dirty[path] && this.dirty[path].rev === d.rev) delete this.dirty[path];
    }
    /* Trae de Drive lo que cambió (no toca lo pendiente de subir). */
    async pull() {
      const t = await this.api.tree(this.folderId);
      this.dirs = t.dirs;
      const remote = t.files;
      const downloads = [];
      for (const [path, m] of Object.entries(remote)) {
        const v = String(m.version); const known = this.files[path];
        if (this.dirty[path]) { this.files[path] = Object.assign({}, known || {}, { id: m.id, version: known ? known.version : v, local: known ? known.local : null }); continue; }
        const haveLocal = known && known.local === v && (await this.local.readText(path)) != null;
        if (haveLocal) { known.version = v; continue; }
        if (eager(path)) downloads.push([path, m]);
        else { await this.local.remove(path); this.files[path] = { id: m.id, version: v, local: null }; }
      }
      await pool(downloads, 6, async ([path, m]) => {
        const txt = await this.api.download(m.id);
        await this.local.writeText(path, txt);
        this.files[path] = { id: m.id, version: String(m.version), local: String(m.version), hash: hashText(txt) };
      });
      for (const path of Object.keys(this.files)) if (!remote[path] && !this.dirty[path]) { delete this.files[path]; await this.local.remove(path); }
      for (const path of await this.local.listAll()) if (!this.files[path] && !this.dirty[path]) await this.local.remove(path);
      const rp = remote['project.json'];
      const rap = (rp && rp.appProperties) || {}; this.seen = rap.save || null; this.seenAt = rap.at || null;
      this.conflict = null;
      await this.saveFiles();
      this.lastSync = new Date();
      return { files: Object.keys(remote).length, downloaded: downloads.length };
    }
    /* Resolver un aviso de cambios: quedarse con lo de Drive (lo pendiente de este equipo se descarta;
     * conviene guardar antes una copia con snapshotLocal) o subir la versión de este equipo encima. */
    async takeRemote() {
      this.dirty = {}; await this.saveDirty();
      for (const p of await this.local.listAll()) await this.local.remove(p);
      for (const e of Object.values(this.files)) e.local = null;
      const r = await this.pull();
      this._status('saved', this.lastSync);
      return r;
    }
    async keepMine() {
      this._status('syncing', this.pendingCount());
      const t = await this.api.tree(this.folderId);
      this.dirs = t.dirs;
      const localPaths = new Set(await this.local.listAll());
      const lazyKept = new Set(Object.keys(this.files).filter(p => this.files[p].local == null && !localPaths.has(p) && !(this.dirty[p] && this.dirty[p].op === 'd')));
      // lo que está en Drive y no en este equipo: a la papelera de Drive
      for (const [path, m] of Object.entries(t.files)) {
        if (localPaths.has(path) || lazyKept.has(path)) { if (this.files[path]) this.files[path].id = m.id; else this.files[path] = { id: m.id, version: String(m.version), local: null }; continue; }
        try { await this.api.trash(m.id); } catch (err) { if (!err || err.status !== 404) throw err; }
        delete this.files[path];
      }
      for (const p of Object.keys(this.files)) if (!t.files[p] && !localPaths.has(p)) delete this.files[p];
      // lo de este equipo que difiere de Drive (o falta allá): se sube
      const ups = [...localPaths].filter(p => p !== 'project.json' && (this.dirty[p] || !t.files[p] || String(t.files[p].version) !== String(this.files[p] && this.files[p].version)));
      await pool(ups, 4, async p => { const txt = await this.local.readText(p); if (txt != null) await this._upload(p, txt, false); });
      if (localPaths.has('project.json')) await this._upload('project.json', await this.local.readText('project.json'), true);
      this.dirty = {}; this.conflict = null;
      // seen ya quedó con la marca de la última subida de project.json
      await this.saveFiles(); await this.saveDirty();
      this.lastSync = new Date(); this._status('saved', this.lastSync);
    }
    // Todos los archivos que hay en este equipo (para guardar una copia antes de descartar)
    async snapshotLocal() {
      const out = {};
      for (const p of await this.local.listAll()) { const t = await this.local.readText(p); if (t != null) out[p] = t; }
      return out;
    }
    async close() {
      try { await this.push(); } catch (_) {}
      this.closed = true; clearTimeout(this.timer);
    }
  }

  /* Crea un proyecto nuevo en Drive con los archivos dados ({ruta: texto}) y lo deja sincronizado. */
  async function createProject(api, rootId, title, files, mk) {
    const folder = await api.createFolder(title || 'Sin título', rootId, { tesela: 'project', title: String(title || 'Sin título').slice(0, 90), words: '0', at: new Date().toISOString() });
    const sync = mk(folder.id, title);
    await sync.loadState();
    for (const [p, t] of Object.entries(files)) { await sync.local.writeText(p, t); sync.dirty[p] = { op: 'w', rev: ++sync.rev }; }
    await sync.saveDirty();
    await sync.push();
    if (sync.status !== 'saved') throw sync.lastError || new DriveError('No se pudo subir el proyecto a Drive.');
    return sync;
  }

  EN.Drive = { hashText, DriveApi, DriveSync, DriveError, createProject, protect, isProtected: id => PROTECTED.has(String(id)), FOLDER, GDOC, DOCX, ROOT_NAME, eager };
})(typeof window !== 'undefined' ? window : globalThis);
