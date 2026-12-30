/* ===================================================================
 * Editor de novelas — núcleo (sin DOM): utilidades, almacenamiento,
 * modelo de datos, persistencia, compilado.
 * Todo vive en window.EN para que los hitos siguientes (versiones,
 * exportación, nodos, lector) se enganchen sin reescribir.
 * =================================================================== */
(function (global) {
  'use strict';
  const EN = global.EN = global.EN || {};

  /* ---------- Utilidades ---------- */
  const WORD_RE = /[\p{L}\p{N}]+(?:['’\-][\p{L}\p{N}]+)*/gu;
  /* Enlaces internos [[Nombre]] o [[Nombre|texto visible]] (también en su forma escapada \[\[…\]\]). */
  const WIKI_RE = /\\?\[\\?\[((?:[^\[\]\n|\\]|\\.){1,300}?)(?:\|((?:[^\[\]\n\\]|\\.){1,300}?))?\\?\]\\?\]/g; // largo acotado: sin tope, un texto hostil tardaba segundos (v8.5)
  const unesc = s => s.replace(/\\(.)/g, '$1').trim();
  function wikiLinks(text) {
    const out = []; if (!text) return out;
    WIKI_RE.lastIndex = 0; let m;
    while ((m = WIKI_RE.exec(text))) out.push({ target: unesc(m[1]), display: m[2] ? unesc(m[2]) : unesc(m[1]), index: m.index, length: m[0].length });
    return out;
  }
  // Texto como se lee en la obra: [[Ana|la tía]] -> la tía
  function wikiDisplay(text) { return text ? text.replace(WIKI_RE, (m, a, b) => (b ? unesc(b) : unesc(a)).replace(/[\\`*_~\[\]]/g, '\\$&')) : text; }
  // El editor escapa los corchetes al guardar Markdown; se devuelven a [[…]] legible.
  function wikiUnescape(md) { return md.replace(/\\\[\\\[((?:[^\]\n]|\\\]){1,600}?)\\\]\\\]/g, (m, inner) => '[[' + inner.replace(/\\([\[\]|])/g, '$1') + ']]'); }
  function norm(s) { return String(s || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/\s+/g, ' ').trim(); }
  function countWords(text) {
    if (!text) return 0;
    text = text.replace(WIKI_RE, (m, a, b) => ' ' + (b || a) + ' ');
    const m = text.replace(/\]\([^)]*\)/g, ']').replace(/^[ \t>]*\d+[.)][ \t]+/gm, '').match(WORD_RE); // sin URL de enlaces ni números de lista
    return m ? m.length : 0;
  }
  function uid(prefix) {
    const rnd = Math.random().toString(36).slice(2, 7);
    return prefix + '_' + Date.now().toString(36) + rnd;
  }
  function nowISO() { return new Date().toISOString(); }
  function escapeHTML(s) {
    return String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  }
  function fmtNum(n) { n = +n; return (Number.isFinite(n) ? n : 0).toLocaleString('es-AR'); } // siempre número: nunca deja pasar texto al HTML
  /* Descomprimir .zip/.docx/.epub con límites (contra archivos «bomba»): tamaño de entrada,
   * cantidad de archivos y tamaño descomprimido (por archivo y total). */
  const ZIP_LIMITS = { input: 64 * 1024 * 1024, entries: 20000, file: 64 * 1024 * 1024, total: 128 * 1024 * 1024 };
  class UnsafeArchive extends Error { constructor(m) { super(m); this.name = 'UnsafeArchive'; } }
  const MB = n => Math.round(n / 1048576) + ' MB';
  function safeUnzip(bytes, limits) {
    const L = Object.assign({}, ZIP_LIMITS, limits || {});
    const u8 = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
    if (u8.length > L.input) throw new UnsafeArchive('El archivo es demasiado grande (' + MB(u8.length) + '; máximo ' + MB(L.input) + ').');
    let n = 0, total = 0;
    const out = global.ENLib.unzipSync(u8, { filter: f => {
      if (++n > L.entries) throw new UnsafeArchive('El archivo tiene demasiados archivos adentro (más de ' + L.entries + ').');
      if (f.originalSize > L.file || (total += f.originalSize) > L.total) throw new UnsafeArchive('El archivo es demasiado grande al descomprimirlo (más de ' + MB(L.total) + ').');
      return true;
    } });
    let real = 0; for (const v of Object.values(out)) real += v.length;
    if (real > L.total) throw new UnsafeArchive('El archivo es demasiado grande al descomprimirlo (más de ' + MB(L.total) + ').');
    return out;
  }
  // Ruta interna segura (de un .zip o de Drive): sin ../, sin raíz absoluta ni barras invertidas.
  function safeRelPath(p) { p = String(p || ''); return !!p && !p.startsWith('/') && !p.includes('\\') && !p.split('/').some(seg => seg === '..' || seg === '.') && !/[\u0000-\u001f]/.test(p); }
  /* JSON de afuera (proyectos, versiones, .zip, Drive, almacenamiento): se descartan las claves
   * __proto__, constructor y prototype, que podrían contaminar los objetos de la app. */
  function safeJSON(text) { return JSON.parse(text, (k, v) => (k === '__proto__' || k === 'constructor' || k === 'prototype') ? undefined : v); }
  EN.util = { safeJSON, safeUnzip, safeRelPath, UnsafeArchive, ZIP_LIMITS, countWords, uid, nowISO, escapeHTML, fmtNum, wikiLinks, wikiDisplay, wikiUnescape, norm, WIKI_RE };

  /* ---------- Almacenamiento ----------
   * Interfaz común (todas async):
   *   readText(path) -> string | null (null si no existe)
   *   writeText(path, text)
   *   remove(path)            (no falla si no existe)
   *   list(dir) -> [nombres de archivo]  ([] si la carpeta no existe)
   *   ensureDir(dir)
   *   isEmpty() -> bool
   *   name                    (nombre visible de la carpeta)
   * Las rutas usan "/" como separador y son relativas a la carpeta del proyecto.
   */
  function splitPath(path) { return String(path).split('/').filter(Boolean); }

  class MemoryStore {
    constructor(name) { this.name = name || 'memoria'; this.files = new Map(); this.dirs = new Set(); this.failWrites = false; this.writeCount = 0; }
    async readText(path) { const k = splitPath(path).join('/'); return this.files.has(k) ? this.files.get(k) : null; }
    async writeText(path, text) {
      if (this.failWrites) { const e = new Error('Fallo de escritura simulado'); e.name = 'SimulatedError'; throw e; }
      const parts = splitPath(path);
      for (let i = 1; i < parts.length; i++) this.dirs.add(parts.slice(0, i).join('/'));
      this.files.set(parts.join('/'), String(text));
      this.writeCount++;
    }
    async remove(path) { this.files.delete(splitPath(path).join('/')); }
    async list(dir) {
      const pre = splitPath(dir).join('/') + '/';
      const out = [];
      for (const k of this.files.keys()) if (k.startsWith(pre) && !k.slice(pre.length).includes('/')) out.push(k.slice(pre.length));
      return out.sort();
    }
    async ensureDir(dir) { const parts = splitPath(dir); for (let i = 1; i <= parts.length; i++) this.dirs.add(parts.slice(0, i).join('/')); }
    async isEmpty() { return this.files.size === 0 && this.dirs.size === 0; }
    async listAll() { return [...this.files.keys()].sort(); }
  }

  class FSAStore {
    constructor(rootHandle) { this.root = rootHandle; this.name = rootHandle.name; }
    async _dir(parts, create) {
      let d = this.root;
      for (const p of parts) d = await d.getDirectoryHandle(p, { create });
      return d;
    }
    async readText(path) {
      const parts = splitPath(path); const name = parts.pop();
      try {
        const d = await this._dir(parts, false);
        const fh = await d.getFileHandle(name);
        const f = await fh.getFile();
        return await f.text();
      } catch (e) {
        if (e && (e.name === 'NotFoundError' || e.name === 'TypeMismatchError')) return null;
        throw e;
      }
    }
    async writeText(path, text) {
      const parts = splitPath(path); const name = parts.pop();
      const d = await this._dir(parts, true);
      const fh = await d.getFileHandle(name, { create: true });
      const w = await fh.createWritable(); // escribe en un archivo temporal y reemplaza al cerrar (atómico)
      try { await w.write(String(text)); await w.close(); }
      catch (e) { try { await w.abort(); } catch (_) {} throw e; }
    }
    async remove(path) {
      const parts = splitPath(path); const name = parts.pop();
      try { const d = await this._dir(parts, false); await d.removeEntry(name); }
      catch (e) { if (!e || e.name !== 'NotFoundError') throw e; }
    }
    async list(dir) {
      let d;
      try { d = await this._dir(splitPath(dir), false); }
      catch (e) { if (e && (e.name === 'NotFoundError' || e.name === 'TypeMismatchError')) return []; throw e; }
      const out = [];
      for await (const [name, h] of d.entries()) if (h.kind === 'file') out.push(name);
      return out.sort();
    }
    async ensureDir(dir) { await this._dir(splitPath(dir), true); }
    async isEmpty() { for await (const _k of this.root.keys()) return false; return true; }
    async queryPermission() { return this.root.queryPermission ? this.root.queryPermission({ mode: 'readwrite' }) : 'granted'; }
    async requestPermission() { return this.root.requestPermission ? this.root.requestPermission({ mode: 'readwrite' }) : 'granted'; }
    async listAll() {
      const out = [];
      const walk = async (d, pre) => { for await (const [name, h] of d.entries()) { if (h.kind === 'file') out.push(pre + name); else await walk(h, pre + name + '/'); } };
      await walk(this.root, '');
      return out.sort();
    }
  }

  /* ---------- Proyectos guardados en el navegador (IndexedDB) ----------
   * Para celulares y navegadores sin acceso a carpetas. Mismo formato que en disco:
   * cada archivo del proyecto es una entrada «id␀ruta» con su texto. */
  const BDB = {
    name: 'tesela-navegador', db: null,
    open() {
      if (this.db) return Promise.resolve(this.db);
      return new Promise((res, rej) => {
        if (!global.indexedDB) return rej(new Error('Este navegador no tiene IndexedDB.'));
        const rq = global.indexedDB.open(this.name, 1);
        rq.onupgradeneeded = () => { const db = rq.result; db.createObjectStore('files'); db.createObjectStore('projects', { keyPath: 'id' }); };
        rq.onsuccess = () => { this.db = rq.result; this.db.onversionchange = () => { this.db.close(); this.db = null; }; res(this.db); };
        rq.onerror = () => rej(rq.error);
      });
    },
    async tx(stores, mode, fn) {
      const db = await this.open();
      return new Promise((res, rej) => {
        const t = db.transaction(stores, mode); let out;
        Promise.resolve(fn(t, v => { out = v; })).catch(rej);
        t.oncomplete = () => res(out); t.onerror = () => rej(t.error); t.onabort = () => rej(t.error || new Error('Operación cancelada'));
      });
    },
    req(r) { return new Promise((res, rej) => { r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error); }); }
  };
  class IDBStore {
    constructor(id, name) { this.id = id; this.name = name || id; this.browser = true; }
    key(path) { return this.id + '\u0000' + splitPath(path).join('/'); }
    range() { return global.IDBKeyRange.bound(this.id + '\u0000', this.id + '\u0000\uffff'); }
    async readText(path) { const db = await BDB.open(); const v = await BDB.req(db.transaction('files').objectStore('files').get(this.key(path))); return v == null ? null : v; }
    async writeText(path, text) { await BDB.tx(['files'], 'readwrite', t => { t.objectStore('files').put(String(text), this.key(path)); }); }
    async remove(path) { await BDB.tx(['files'], 'readwrite', t => { t.objectStore('files').delete(this.key(path)); }); }
    async listAll() {
      const db = await BDB.open();
      const keys = await BDB.req(db.transaction('files').objectStore('files').getAllKeys(this.range()));
      const pre = this.id.length + 1;
      return keys.map(k => k.slice(pre)).sort();
    }
    async list(dir) {
      const pre = splitPath(dir).join('/'); const p = pre ? pre + '/' : '';
      return (await this.listAll()).filter(k => k.startsWith(p) && !k.slice(p.length).includes('/')).map(k => k.slice(p.length));
    }
    async ensureDir() {}
    async isEmpty() { return (await this.listAll()).length === 0; }
    async writeAll(files) { await BDB.tx(['files'], 'readwrite', t => { const os = t.objectStore('files'); for (const [path, text] of Object.entries(files)) os.put(String(text), this.key(path)); }); }
  }
  const BrowserProjects = {
    async list() { const db = await BDB.open(); const all = await BDB.req(db.transaction('projects').objectStore('projects').getAll()); return all.sort((a, b) => String(b.modified || '').localeCompare(String(a.modified || ''))); },
    async get(id) { const db = await BDB.open(); return BDB.req(db.transaction('projects').objectStore('projects').get(id)); },
    async put(meta) { await BDB.tx(['projects'], 'readwrite', t => { t.objectStore('projects').put(meta); }); return meta; },
    async create(title) {
      const id = 'p' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
      const meta = { id, title: title || 'Sin título', created: nowISO(), modified: nowISO(), words: 0 };
      await this.put(meta);
      try { if (global.navigator && navigator.storage && navigator.storage.persist) await navigator.storage.persist(); } catch (_) {}
      return { meta, store: new IDBStore(id, meta.title) };
    },
    store(meta) { return new IDBStore(meta.id, meta.title); },
    // Borra el proyecto y todos sus archivos del navegador (no se puede deshacer)
    async destroy(id) {
      await BDB.tx(['files', 'projects'], 'readwrite', t => {
        t.objectStore('files').delete(global.IDBKeyRange.bound(id + '\u0000', id + '\u0000\uffff'));
        t.objectStore('projects').delete(id);
      });
    },
    available() { return !!global.indexedDB; }
  };
  EN.MemoryStore = MemoryStore;
  EN.FSAStore = FSAStore;
  EN.IDBStore = IDBStore;
  EN.BrowserProjects = BrowserProjects;

  /* ---------- Modelo de datos ----------
   * project.json:
   * {
   *   format: "editor-novelas", formatVersion: 1, app: "x.y",
   *   title, created, modified,
   *   chapters: [ { id, title, notes, blocks: [blockId, ...] } ],   // orden de la obra
   *   blocks:   { [id]: { id, title, file, lang, notes, created } }, // texto en bloques/<id>.md
   *   trash:    [ { id, title, lang, notes, created, chapterTitle, deleted, file } ],
   *   // reservado para hitos siguientes:
   *   nodes: [], connections: [], characters: [], perspectives: [], settings: {}
   * }
   * El texto de cada bloque NO está en project.json: vive en su .md.
   */
  const PATHS = { project: 'project.json', blocks: 'bloques', versions: '.versiones', trash: '.papelera' };
  const FORMAT = 'editor-novelas';
  const FORMAT_VERSION = 1;

  function newProject(title) {
    const t = nowISO();
    return {
      format: FORMAT, formatVersion: FORMAT_VERSION, app: EN.VERSION || '1',
      title: title || 'Sin título', created: t, modified: t,
      chapters: [], blocks: {}, trash: [],
      entities: [], entitiesTrash: [], connections: [], graph: { positions: {} }, timeline: { mode: 'auto', order: [] },
      nodes: [], characters: [], perspectives: [], settings: {}
    };
  }
  /* ---------- Saneado de project.json (puede venir de un .zip, de Drive o editado a mano) ----------
   * Ids y rutas se usan en atributos, selectores y nombres de archivo: solo [A-Za-z0-9_-].
   * Un id raro se reemplaza (y se actualizan sus referencias); una ruta con ../ o fuera de bloques/
   * no se lee nunca. Estado, idioma y tipo de ficha solo toman valores conocidos. */
  // «__proto__», «constructor» y «prototype» cumplen el patrón pero cambiarían el prototipo de los objetos
  const RESERVED_KEYS = new Set(['__proto__', 'constructor', 'prototype']);
  const SAFE_ID = { test: s => typeof s === 'string' && /^[A-Za-z0-9_-]{1,64}$/.test(s) && !RESERVED_KEYS.has(s) };
  const SAFE_LANG = /^[a-z]{2,3}(-[A-Za-z0-9]{2,8})?$/;
  const STATUS_KEYS = ['idea', 'borrador', 'revisado', 'final'];
  const ENTITY_TYPES = ['personaje', 'lugar', 'objeto', 'tema', 'perspectiva'];
  function sanitizeIds(out) {
    const migrate = [];
    const blockMap = {};
    const blocks = {};
    for (const [key, b0] of Object.entries(out.blocks)) {
      if (!b0 || typeof b0 !== 'object') continue;
      const b = Object.assign({}, b0);
      let id = SAFE_ID.test(key) ? key : uid('b');
      while (blocks[id]) id = uid('b');
      if (id !== key) blockMap[key] = id;
      const want = blockPath(id);
      const f = typeof b.file === 'string' ? b.file : '';
      if (f !== want) {
        // se lee una sola vez desde la ruta vieja si es inofensiva (dentro de bloques/, sin ../ ni subcarpetas)
        if (/^bloques\/[^/\\]+\.md$/i.test(f) && !/(^|\/)\.\.(\/|$)/.test(f) && f !== want) migrate.push({ id, from: f });
        else if (f && f !== want) migrate.push({ id, from: null, bad: f });
        b.file = want;
      }
      b.id = id;
      if (typeof b.lang !== 'string' || !SAFE_LANG.test(b.lang)) b.lang = 'es';
      if (b.status != null && !STATUS_KEYS.includes(b.status)) delete b.status;
      blocks[id] = b;
    }
    out.blocks = blocks;
    const mapB = id => blockMap[id] || id;
    for (const ch of out.chapters) {
      if (!ch || typeof ch !== 'object') continue;
      if (!SAFE_ID.test(String(ch.id || ''))) ch.id = uid('c');
      if (Array.isArray(ch.blocks)) ch.blocks = ch.blocks.map(mapB);
    }
    out.chapters = out.chapters.filter(ch => ch && typeof ch === 'object');
    const entMap = {};
    out.entities = out.entities.filter(e => e && typeof e === 'object').map(e => {
      if (!SAFE_ID.test(String(e.id || ''))) { const n = uid('e'); if (e.id != null) entMap[e.id] = n; e.id = n; }
      if (!ENTITY_TYPES.includes(e.type)) e.type = 'personaje';
      if (typeof e.name !== 'string') e.name = String(e.name || '');
      return e;
    });
    out.connections = out.connections.filter(c => c && typeof c === 'object').map(c => {
      if (!SAFE_ID.test(String(c.id || ''))) c.id = uid('k');
      if (entMap[c.from]) c.from = entMap[c.from]; if (entMap[c.to]) c.to = entMap[c.to];
      if (typeof c.label !== 'string') c.label = '';
      return c;
    });
    out.trash = out.trash.filter(t => t && typeof t === 'object' && SAFE_ID.test(String(t.id || '')));
    if (out.timeline && Array.isArray(out.timeline.order)) out.timeline.order = out.timeline.order.map(mapB).filter(id => SAFE_ID.test(String(id)));
    if (out.settings && typeof out.settings === 'object' && out.settings.lastBlock) out.settings.lastBlock = mapB(out.settings.lastBlock);
    if (out.graph && out.graph.positions && typeof out.graph.positions === 'object') {
      const pos = {};
      for (const [k, v] of Object.entries(out.graph.positions)) { const nk = entMap[k] || blockMap[k] || k; if (SAFE_ID.test(nk) && v && typeof v === 'object') pos[nk] = { x: +v.x || 0, y: +v.y || 0 }; }
      out.graph.positions = pos;
    }
    if (typeof out.title !== 'string') out.title = String(out.title || 'Sin título');
    // no se guarda en project.json: solo lo usa Persist.load
    Object.defineProperty(out, '_migrate', { value: migrate, enumerable: false, configurable: true });
  }

  function normalizeProject(p) {
    if (!p || typeof p !== 'object') throw new Error('project.json no tiene un objeto válido.');
    if (p.format && p.format !== FORMAT) throw new Error('project.json no es de este editor (format = ' + p.format + ').');
    if (p.formatVersion && p.formatVersion > FORMAT_VERSION) throw new Error('project.json es de una versión más nueva del editor (' + p.formatVersion + ').');
    const base = newProject(p.title);
    const out = Object.assign(base, p);
    out.format = FORMAT; out.formatVersion = FORMAT_VERSION;
    if (!Array.isArray(out.chapters)) out.chapters = [];
    if (!out.blocks || typeof out.blocks !== 'object') out.blocks = {};
    for (const k of ['trash', 'nodes', 'connections', 'characters', 'perspectives', 'entities', 'entitiesTrash']) if (!Array.isArray(out[k])) out[k] = [];
    sanitizeIds(out);
    if (!out.graph || typeof out.graph !== 'object') out.graph = {};
    if (!out.graph.positions || typeof out.graph.positions !== 'object') out.graph.positions = {};
    if (!out.timeline || typeof out.timeline !== 'object') out.timeline = { mode: 'auto', order: [] };
    if (!Array.isArray(out.timeline.order)) out.timeline.order = [];
    if (out.timeline.mode !== 'manual') out.timeline.mode = 'auto';
    out.entities = out.entities.filter(e => e && e.name).map(e => Object.assign({ id: uid('e'), type: 'personaje', aliases: [], notes: '', created: nowISO() }, e));
    for (const e of out.entities) { if (!Array.isArray(e.aliases)) e.aliases = []; if (typeof e.notes !== 'string') e.notes = ''; }
    out.connections = out.connections.filter(c => c && c.from && c.to).map(c => Object.assign({ id: uid('k'), label: '' }, c));
    if (!out.settings || typeof out.settings !== 'object') out.settings = {};
    const seen = new Set();
    for (const ch of out.chapters) {
      if (!ch.id) ch.id = uid('c');
      if (typeof ch.title !== 'string') ch.title = '';
      if (typeof ch.notes !== 'string') ch.notes = '';
      if (!Array.isArray(ch.blocks)) ch.blocks = [];
      // sin duplicados ni referencias a bloques inexistentes
      ch.blocks = ch.blocks.filter(id => out.blocks[id] && !seen.has(id) && seen.add(id));
    }
    for (const [id, b] of Object.entries(out.blocks)) {
      b.id = id;
      if (typeof b.title !== 'string') b.title = '';
      if (!b.file) b.file = blockPath(id);
      if (!b.lang) b.lang = 'es';
      if (typeof b.notes !== 'string') b.notes = '';
      // Momento en la historia (para la línea de tiempo): texto libre + orden manual opcional.
      if (!b.story || typeof b.story !== 'object') b.story = { when: '', order: null };
      if (typeof b.story.when !== 'string') b.story.when = '';
      if (!seen.has(id)) { // bloque sin capítulo: no se pierde
        let ch = out.chapters.find(c => c.title === 'Recuperados');
        if (!ch) { ch = { id: uid('c'), title: 'Recuperados', notes: '', blocks: [] }; out.chapters.push(ch); }
        ch.blocks.push(id); seen.add(id);
      }
    }
    return out;
  }
  function blockPath(id) { return PATHS.blocks + '/' + id + '.md'; }
  function serializeProject(p) { return JSON.stringify(p, null, 2) + '\n'; }

  const Model = {
    newProject, normalizeProject, serializeProject, blockPath,
    chapter(p, id) { return p.chapters.find(c => c.id === id) || null; },
    chapterOf(p, blockId) { return p.chapters.find(c => c.blocks.includes(blockId)) || null; },
    orderedBlockIds(p) { return p.chapters.flatMap(c => c.blocks); },
    addChapter(p, title, index) {
      const ch = { id: uid('c'), title: title != null ? title : 'Capítulo ' + (p.chapters.length + 1), notes: '', blocks: [] };
      if (index == null || index < 0 || index > p.chapters.length) p.chapters.push(ch);
      else p.chapters.splice(index, 0, ch);
      return ch;
    },
    addBlock(p, chapterId, index, opts) {
      const ch = Model.chapter(p, chapterId);
      if (!ch) throw new Error('Capítulo inexistente');
      const id = uid('b');
      const b = { id, title: (opts && opts.title) || '', file: blockPath(id), lang: (opts && opts.lang) || 'es', notes: '', created: nowISO(), story: { when: '', order: null } };
      p.blocks[id] = b;
      if (index == null || index < 0 || index > ch.blocks.length) ch.blocks.push(id);
      else ch.blocks.splice(index, 0, id);
      return b;
    },
    moveBlock(p, blockId, toChapterId, toIndex) {
      const from = Model.chapterOf(p, blockId);
      const to = Model.chapter(p, toChapterId);
      if (!from || !to) return false;
      from.blocks.splice(from.blocks.indexOf(blockId), 1);
      const i = Math.max(0, Math.min(toIndex, to.blocks.length));
      to.blocks.splice(i, 0, blockId);
      return true;
    },
    moveChapter(p, fromIndex, toIndex) {
      if (fromIndex < 0 || fromIndex >= p.chapters.length) return false;
      const [ch] = p.chapters.splice(fromIndex, 1);
      p.chapters.splice(Math.max(0, Math.min(toIndex, p.chapters.length)), 0, ch);
      return true;
    },
    // Mueve un bloque un lugar hacia arriba/abajo, cruzando de capítulo si hace falta.
    nudgeBlock(p, blockId, dir) {
      const ch = Model.chapterOf(p, blockId); if (!ch) return false;
      const ci = p.chapters.indexOf(ch); const i = ch.blocks.indexOf(blockId);
      if (dir < 0) {
        if (i > 0) return Model.moveBlock(p, blockId, ch.id, i - 1);
        if (ci > 0) { const prev = p.chapters[ci - 1]; return Model.moveBlock(p, blockId, prev.id, prev.blocks.length); }
      } else {
        if (i < ch.blocks.length - 1) return Model.moveBlock(p, blockId, ch.id, i + 1);
        if (ci < p.chapters.length - 1) return Model.moveBlock(p, blockId, p.chapters[ci + 1].id, 0);
      }
      return false;
    },
    // Quita el bloque de la estructura y lo deja registrado en la papelera.
    trashBlock(p, blockId) {
      const ch = Model.chapterOf(p, blockId); const b = p.blocks[blockId];
      if (!b) return null;
      if (ch) ch.blocks.splice(ch.blocks.indexOf(blockId), 1);
      delete p.blocks[blockId];
      const entry = Object.assign({}, b, { chapterTitle: ch ? ch.title : '', deleted: nowISO(), file: PATHS.trash + '/' + blockId + '.md' });
      p.trash.unshift(entry);
      return entry;
    },
    restoreBlock(p, trashId, chapterId, index) {
      const ti = p.trash.findIndex(t => t.id === trashId);
      if (ti < 0) return null;
      const t = p.trash.splice(ti, 1)[0];
      const ch = Model.chapter(p, chapterId) || p.chapters[0] || Model.addChapter(p);
      const b = { id: t.id, title: t.title || '', file: blockPath(t.id), lang: t.lang || 'es', notes: t.notes || '', created: t.created || nowISO(), story: t.story || { when: '', order: null } };
      p.blocks[b.id] = b;
      if (index == null || index > ch.blocks.length) ch.blocks.push(b.id); else ch.blocks.splice(index, 0, b.id);
      return { block: b, trashFile: t.file };
    },
    removeChapter(p, chapterId) {
      const i = p.chapters.findIndex(c => c.id === chapterId);
      if (i < 0) return null;
      return p.chapters.splice(i, 1)[0];
    },
    // Etiqueta visible: título o primeras palabras del texto.
    blockLabel(b, text) {
      if (b.title && b.title.trim()) return { text: b.title.trim(), auto: false };
      const first = (text || '').split('\n').map(s => s.trim()).find(s => s && !/^([*_-]\s*){3,}$/.test(s));
      if (!first) return { text: 'Bloque vacío', auto: true };
      const clean = first.replace(/^(#+|>|[-*+]|\d+[.)])\s*/, '').replace(/\[([^\]]*)\]\([^)]*\)/g, '$1').replace(/[*_~`\\]/g, '').trim() || 'Bloque vacío';
      return { text: clean.length > 60 ? clean.slice(0, 57).trimEnd() + '…' : clean, auto: true };
    }
  };
  EN.Model = Model;
  EN.PATHS = PATHS;

  /* ---------- Persistencia ---------- */
  const Persist = {
    // Crea la estructura de un proyecto nuevo en una carpeta.
    async init(store, title) {
      const p = newProject(title);
      const ch = Model.addChapter(p, 'Capítulo 1');
      const b = Model.addBlock(p, ch.id);
      await store.ensureDir(PATHS.blocks);
      await store.ensureDir(PATHS.versions);
      await store.ensureDir(PATHS.trash);
      await store.writeText(b.file, '');
      await store.writeText(PATHS.project, serializeProject(p));
      return p;
    },
    // Carga project.json y todos los .md. Nunca escribe nada.
    async load(store) {
      const raw = await store.readText(PATHS.project);
      if (raw == null) return null;
      let parsed;
      try { parsed = safeJSON(raw); }
      catch (e) { throw new Error('project.json está dañado y no se puede leer (' + e.message + '). No se modificó nada. Revisá el archivo o restaurá una copia.'); }
      const project = normalizeProject(parsed);
      const texts = new Map();
      const warnings = [];
      const mig = new Map((project._migrate || []).map(m => [m.id, m]));
      const removals = [], dirtyBlocks = [];
      for (const m of mig.values()) {
        if (m.from) warnings.push('El bloque «' + (project.blocks[m.id].title || m.id) + '» tenía un nombre de archivo inseguro; se pasa a ' + project.blocks[m.id].file + '.');
        else warnings.push('Una ruta de bloque insegura en project.json se ignoró por seguridad (' + String(m.bad).slice(0, 80) + ').');
      }
      for (const b of Object.values(project.blocks)) {
        const m = mig.get(b.id);
        let t = await store.readText(b.file);
        if (t == null && m && m.from) { t = await store.readText(m.from); if (t != null) { removals.push(m.from); dirtyBlocks.push(b.id); } }
        if (t == null) { warnings.push('Falta el archivo ' + b.file + ' (bloque «' + (b.title || b.id) + '»): quedó vacío.'); texts.set(b.id, ''); }
        else texts.set(b.id, t.replace(/\r\n/g, '\n'));
      }
      // Archivos .md huérfanos (p. ej. si se cortó la luz antes de guardar project.json): se recuperan.
      const known = new Set(Object.values(project.blocks).map(b => b.file).concat(removals));
      const trashed = new Set(project.trash.map(t => t.id));
      const files = (await store.list(PATHS.blocks)).filter(n => n.toLowerCase().endsWith('.md'));
      const orphans = files.filter(n => !known.has(PATHS.blocks + '/' + n) && !trashed.has(n.replace(/\.md$/i, '')));
      let recoveredChanged = false;
      if (orphans.length) {
        let ch = project.chapters.find(c => c.title === 'Recuperados');
        if (!ch) { ch = Model.addChapter(project, 'Recuperados'); }
        for (const n of orphans) {
          let id = n.replace(/\.md$/i, '');
          const t = (await store.readText(PATHS.blocks + '/' + n)) || '';
          // un nombre de archivo raro no se usa como id: id nuevo y el archivo se renombra al guardar
          if (!SAFE_ID.test(id) || project.blocks[id]) { id = uid('b'); removals.push(PATHS.blocks + '/' + n); dirtyBlocks.push(id); }
          project.blocks[id] = { id, title: '', file: blockPath(id), lang: 'es', notes: '', created: nowISO(), story: { when: '', order: null } };
          ch.blocks.push(id);
          texts.set(id, t.replace(/\r\n/g, '\n'));
        }
        warnings.push(orphans.length + ' archivo(s) de bloque no figuraban en project.json y se recuperaron en el capítulo «Recuperados».');
        recoveredChanged = true;
      }
      return { project, texts, warnings, changed: recoveredChanged || mig.size > 0, removals, dirtyBlocks };
    }
  };
  EN.Persist = Persist;

  /* ---------- Autoguardado ----------
   * Guarda los bloques modificados y project.json con debounce.
   * Si una escritura falla, el texto sigue en memoria, se marca error y se reintenta.
   */
  class Saver {
    constructor(opts) {
      this.store = opts.store;
      this.getProject = opts.getProject;
      this.getText = opts.getText;
      this.onStatus = opts.onStatus || (() => {});
      this.beforeFlush = opts.beforeFlush || null; // p. ej. volcar el editor abierto al modelo
      this.delay = opts.delay != null ? opts.delay : 800;
      this.maxWait = opts.maxWait != null ? opts.maxWait : 5000;
      this.blockRev = new Map(); this.savedRev = new Map();
      this.projectRev = 0; this.savedProjectRev = 0;
      this.pendingRemovals = []; // archivos a borrar después de guardar project.json
      this.timer = null; this.firstDirty = 0; this.inFlight = null; this.again = false;
      this.failures = 0; this.lastError = null; this.lastSaved = null; this.disabled = false;
    }
    markBlock(id) { this.blockRev.set(id, (this.blockRev.get(id) || 0) + 1); this._schedule(); }
    markProject() { this.projectRev++; this._schedule(); }
    removeAfterSave(path) { this.pendingRemovals.push(path); this.markProject(); }
    isDirty() {
      if (this.projectRev !== this.savedProjectRev) return true;
      for (const [id, r] of this.blockRev) if (this.savedRev.get(id) !== r) return true;
      return false;
    }
    _schedule() {
      if (this.disabled) return;
      if (!this.firstDirty) this.firstDirty = Date.now();
      if (this.lastError) { this.onStatus('error', this.lastError); } else this.onStatus('pending');
      clearTimeout(this.timer);
      const wait = Math.max(0, Math.min(this.delay, this.firstDirty + this.maxWait - Date.now()));
      this.timer = setTimeout(() => this.flush(), wait);
    }
    async flush() {
      if (this.disabled) return;
      if (this.inFlight) { this.again = true; return this.inFlight; }
      if (this.beforeFlush) { try { this.beforeFlush(); } catch (_) {} }
      clearTimeout(this.timer); this.timer = null; this.firstDirty = 0;
      if (!this.isDirty()) { if (!this.lastError) this.onStatus('saved', this.lastSaved); return; }
      this.inFlight = this._run();
      try { await this.inFlight; } finally { this.inFlight = null; }
      if (this.again) { this.again = false; if (this.isDirty()) return this.flush(); }
    }
    async _run() {
      this.onStatus('saving');
      const p = this.getProject();
      try {
        for (const [id, rev] of Array.from(this.blockRev)) {
          if (this.savedRev.get(id) === rev) continue;
          const b = p.blocks[id];
          if (!b) { this.blockRev.delete(id); this.savedRev.delete(id); continue; }
          await this.store.writeText(b.file, this.getText(id) || '');
          this.savedRev.set(id, rev);
        }
        if (this.projectRev !== this.savedProjectRev) {
          const rev = this.projectRev;
          p.modified = nowISO();
          await this.store.writeText(PATHS.project, serializeProject(p));
          this.savedProjectRev = rev;
          const rem = this.pendingRemovals.splice(0);
          for (const path of rem) { try { await this.store.remove(path); } catch (_) { /* queda el archivo: no se pierde nada */ } }
        }
        this.failures = 0; this.lastError = null; this.lastSaved = new Date();
        this.onStatus(this.isDirty() ? 'pending' : 'saved', this.lastSaved);
        if (this.isDirty()) this._schedule();
      } catch (e) {
        this.failures++; this.lastError = e;
        this.onStatus('error', e);
        const retry = Math.min(30000, 2000 * Math.pow(2, this.failures - 1));
        clearTimeout(this.timer);
        this.timer = setTimeout(() => this.flush(), retry);
      }
    }
  }
  EN.Saver = Saver;

  /* ---------- Compilado ----------
   * El texto de cada bloque es Markdown (lo escribe el editor visual):
   * párrafos separados por línea en blanco, # títulos, > citas, listas,
   * --- separador de escena, **negrita**, *cursiva*, ~~tachado~~, [enlace](url).
   * Cada elemento de primer nivel lleva data-idx = su posición dentro del bloque,
   * que coincide con el nodo de primer nivel del editor (para saltar del compilado al bloque).
   */
  let _md = null;
  function md() {
    if (!_md) {
      const MarkdownIt = (global.ENLib && global.ENLib.MarkdownIt);
      if (!MarkdownIt) throw new Error('Falta markdown-it');
      _md = new MarkdownIt('default', { html: false, linkify: false, typographer: false, breaks: false });
      const defOpen = _md.renderer.rules.link_open || ((t, i, o, e, self) => self.renderToken(t, i, o));
      _md.renderer.rules.link_open = (t, i, o, e, self) => { if (/^(https?:|mailto:)/i.test(t[i].attrGet('href') || '')) { t[i].attrSet('target', '_blank'); t[i].attrSet('rel', 'noopener noreferrer'); } return defOpen(t, i, o, e, self); };
      _md.validateLink = url => /^(https?:\/\/|mailto:|#)/i.test(String(url).trim()) || !/^[a-z][a-z0-9+.-]*:/i.test(String(url).trim());
    }
    return _md;
  }
  // Renderiza un bloque. state.first indica si el próximo párrafo va sin sangría (inicio de capítulo, tras título o separador).
  function renderBlock(text, state) {
    const m = md();
    const tokens = m.parse(wikiDisplay(text || ''), {});
    let idx = 0;
    for (const t of tokens) {
      if (t.level !== 0 || t.nesting === -1) continue;
      t.attrSet('data-idx', String(idx++));
      if (t.type === 'paragraph_open') { if (state.first) t.attrJoin('class', 'first'); state.first = false; }
      else if (t.type === 'hr' || t.type === 'heading_open') state.first = true;
      else state.first = false;
    }
    return m.renderer.render(tokens, m.options, {});
  }
  function plainLines(text) {
    const tokens = md().parse(wikiDisplay(text || ''), {});
    const out = [];
    for (const t of tokens) {
      if (t.type === 'hr') out.push('* * *');
      if (t.type !== 'inline') continue;
      out.push(t.children.map(c => c.type === 'softbreak' || c.type === 'hardbreak' ? '\n' : (c.type === 'text' || c.type === 'code_inline' ? c.content : '')).join(''));
    }
    return out;
  }
  // Unidades de lectura en voz alta: una por elemento de primer nivel (mismo idx que data-idx), sin marcas.
  function readingUnits(text) {
    const tokens = md().parse(wikiDisplay(text || ''), {});
    const out = []; let idx = -1, cur = null;
    for (const t of tokens) {
      if (t.level === 0 && t.nesting !== -1) { idx++; cur = { idx, kind: t.type.replace(/_open$/, ''), parts: [] }; out.push(cur); }
      if (t.type === 'inline' && cur) cur.parts.push(t.children.map(c => c.type === 'text' || c.type === 'code_inline' ? c.content : (c.type === 'softbreak' || c.type === 'hardbreak') ? ' ' : '').join(''));
      if ((t.type === 'code_block' || t.type === 'fence') && cur) cur.parts.push(t.content);
    }
    return out.map(u => ({ idx: u.idx, kind: u.kind, text: u.parts.join(' ').replace(/\s+/g, ' ').trim() })).filter(u => u.text && u.kind !== 'hr');
  }
  const Compile = {
    renderBlock, plainLines, readingUnits,
    toHTML(project, getText, opts) {
      opts = opts || {};
      const out = [];
      if (opts.withTitle !== false) out.push('<h1 class="c-title">' + escapeHTML(project.title || '') + '</h1>');
      if (!project.chapters.length) out.push('<p class="c-empty">La obra todavía no tiene capítulos.</p>');
      for (const ch of project.chapters) {
        out.push('<section class="c-chapter" data-chapter="' + escapeHTML(ch.id) + '">');
        out.push('<h2 class="c-chtitle">' + escapeHTML(ch.title || '') + '</h2>');
        const state = { first: true };
        for (const id of ch.blocks) {
          const b = project.blocks[id]; if (!b) continue;
          const text = getText(id) || '';
          const label = Model.blockLabel(b, text).text;
          out.push('<div class="c-block" data-block="' + escapeHTML(id) + '" lang="' + escapeHTML(b.lang || 'es') + '" data-label="' + escapeHTML(label) + '">');
          out.push(renderBlock(text, state));
          out.push('</div>');
        }
        out.push('</section>');
      }
      return out.join('\n');
    },
    // Texto plano de la obra (base para exportar en el hito 2).
    toText(project, getText) {
      return project.chapters.map(ch => [ch.title].concat(ch.blocks.flatMap(id => plainLines(getText(id)))).join('\n\n')).join('\n\n\n');
    },
    stats(project, getText) {
      const perBlock = {}; const perChapter = {}; let total = 0;
      for (const ch of project.chapters) {
        let s = 0;
        for (const id of ch.blocks) { const n = countWords(getText(id)); perBlock[id] = n; s += n; }
        perChapter[ch.id] = s; total += s;
      }
      return { perBlock, perChapter, total };
    }
  };
  EN.Compile = Compile;
})(typeof window !== 'undefined' ? window : globalThis);
