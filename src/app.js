/* ===================================================================
 * Editor de novelas — interfaz
 * Depende de: window.Sortable, window.ENLib (TipTap + Markdown), window.EN (core.js)
 * =================================================================== */
(function () {
  'use strict';
  const EN = window.EN;
  EN.VERSION = '8.0';
  const { Model, Persist, Compile, Saver, PATHS } = EN;
  const { countWords, escapeHTML, fmtNum } = EN.util;
  const $ = (sel, root) => (root || document).querySelector(sel);
  const $$ = (sel, root) => Array.from((root || document).querySelectorAll(sel));

  /* ---------- Preferencias ---------- */
  const PREF_KEY = 'editorNovelas.prefs.v1';
  const FONTS = [
    ['Georgia', 'Georgia, "Times New Roman", serif'],
    ['Cambria', 'Cambria, Georgia, serif'],
    ['Palatino', '"Palatino Linotype", "Book Antiqua", Palatino, serif'],
    ['Garamond', 'Garamond, "EB Garamond", serif'],
    ['Constantia', 'Constantia, Georgia, serif'],
    ['Times New Roman', '"Times New Roman", Times, serif'],
    ['Segoe UI', '"Segoe UI", system-ui, sans-serif'],
    ['Calibri', 'Calibri, Carlito, sans-serif'],
    ['Verdana', 'Verdana, sans-serif'],
    ['Consolas (monoespaciada)', 'Consolas, "Courier New", monospace'],
    ['Otra instalada…', 'custom']
  ];
  const THEMES = [['blanco', 'Blanco', '#ffffff'], ['sepia', 'Sepia', '#f4ecd8'], ['negro', 'Negro', '#0b0b0c'], ['gris', 'Gris oscuro', '#2a2a2e']];
  const DEFAULT_PREFS = { theme: 'blanco', font: FONTS[0][1], fontCustom: '', size: 19, lh: 1.65, col: 68, para: 'indent', spellcheck: true, dash: 'em', view: 'editor', sidebar: true, sideW: 290 };
  const COL_MIN = 30, COL_MAX = 140, SIDE_MIN = 180, SIDE_MAX = 560;
  function loadPrefs() {
    try { return Object.assign({}, DEFAULT_PREFS, EN.util.safeJSON(localStorage.getItem(PREF_KEY) || '{}')); }
    catch (_) { return Object.assign({}, DEFAULT_PREFS); }
  }
  function savePrefs() { try { localStorage.setItem(PREF_KEY, JSON.stringify(S.prefs)); } catch (_) {} }
  function lsGet(k) { try { return localStorage.getItem(k); } catch (_) { return null; } }
  function lsSet(k, v) { try { localStorage.setItem(k, v); } catch (_) {} }

  /* ---------- Estado ---------- */
  const S = {
    store: null, project: null, texts: new Map(), counts: new Map(), saver: null,
    current: null, memory: false, fsa: false, collapsed: new Set(), sortables: [],
    editor: null, editorBlock: null, loadingEditor: false, syncTimer: null,
    compiledTimer: null, compiledStale: true, prefs: loadPrefs(),
    dragging: false, expandTimer: null, expandHead: null, modalClose: null
  };
  const P = () => S.project;
  // Ganchos: los módulos de versiones y exportación se enganchan acá.
  const hooks = { open: [], leaveBlock: [], close: [], change: [], selection: [], lang: [], editor: [], saved: [], start: [] };
  // Extensiones extra del editor que agregan los módulos (revisor, modo foco): funciones que devuelven una extensión TipTap
  const editorExtensions = [];
  function changedHook() { for (const fn of hooks.change) { try { fn(); } catch (e) { console.warn(e); } } }
  async function runHooks(name, ...args) { for (const fn of hooks[name]) { try { await fn(...args); } catch (e) { console.warn('gancho', name, e); } } }
  S.edited = new Set(); // bloques editados desde que se abrieron
  const textOf = id => S.texts.get(id) || '';

  /* ---------- IndexedDB (último proyecto abierto) ---------- */
  const IDB = {
    open() {
      return new Promise((res, rej) => {
        if (!window.indexedDB) return rej(new Error('Sin IndexedDB'));
        const r = indexedDB.open('editor-novelas', 1);
        r.onupgradeneeded = () => r.result.createObjectStore('kv');
        r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error);
      });
    },
    async get(k) { const db = await IDB.open(); return new Promise((res, rej) => { const q = db.transaction('kv').objectStore('kv').get(k); q.onsuccess = () => res(q.result); q.onerror = () => rej(q.error); }); },
    async set(k, v) { const db = await IDB.open(); return new Promise((res, rej) => { const tx = db.transaction('kv', 'readwrite'); tx.objectStore('kv').put(v, k); tx.oncomplete = () => res(); tx.onerror = () => rej(tx.error); }); }
  };

  /* ---------- Modales ---------- */
  function openModal(html, onMount) {
    closeModal();
    // caja nueva en cada modal: así no se acumulan escuchas de modales anteriores
    const old = $('#modal'); const box = old.cloneNode(false); old.replaceWith(box);
    box.className = 'modal';
    box.innerHTML = html;
    $('#modalBack').hidden = false;
    let resolveFn;
    const p = new Promise(r => { resolveFn = r; });
    S.modalClose = (val) => { $('#modalBack').hidden = true; box.innerHTML = ''; S.modalClose = null; resolveFn(val); };
    $$('[data-close]', box).forEach(b => b.addEventListener('click', () => S.modalClose && S.modalClose(b.dataset.close === 'ok' ? true : null)));
    if (onMount) onMount(box, S.modalClose);
    const f = box.querySelector('[autofocus]') || box.querySelector('button.primary');
    if (f) setTimeout(() => f.focus(), 0);
    return p;
  }
  function closeModal(val) { if (S.modalClose) S.modalClose(val == null ? null : val); }
  function confirmModal(o) {
    return openModal('<h2>' + escapeHTML(o.title) + '</h2><p>' + o.body + '</p><div class="modal-actions"><button data-close="cancel">' + escapeHTML(o.cancel || 'Cancelar') + '</button><button class="primary' + (o.danger ? ' danger' : '') + '" data-close="ok">' + escapeHTML(o.ok || 'Aceptar') + '</button></div>').then(v => v === true);
  }
  function alertModal(title, body) {
    return openModal('<h2>' + escapeHTML(title) + '</h2><p>' + body + '</p><div class="modal-actions"><button class="primary" data-close="ok">Entendido</button></div>');
  }

  /* ---------- Aviso breve ---------- */
  function toast(msg) {
    let t = $('#toast');
    if (!t) { t = document.createElement('div'); t.id = 'toast'; document.body.appendChild(t); }
    t.textContent = msg; t.classList.add('on');
    clearTimeout(toast.timer); toast.timer = setTimeout(() => t.classList.remove('on'), 2600);
  }

  // Enlaces permitidos en el texto: web, correo o ancla interna. Nada de javascript:, data:, vbscript:, file:.
  const SAFE_URL = /^(https?:\/\/|mailto:|#)/i;

  /* ---------- Banner y estado de guardado ---------- */
  function showBanner(kind, html, buttons) {
    const b = $('#banner');
    b.className = kind; b.hidden = false; b.innerHTML = '<span>' + html + '</span>';
    (buttons || []).forEach(([label, fn]) => { const x = document.createElement('button'); x.textContent = label; x.addEventListener('click', fn); b.appendChild(x); });
    const close = document.createElement('button'); close.textContent = '×'; close.title = 'Cerrar aviso'; close.addEventListener('click', () => { b.hidden = true; }); b.appendChild(close);
  }
  function hideBanner(kind) { const b = $('#banner'); if (!kind || b.className === kind) b.hidden = true; }

  function onSaveStatus(state, info) {
    const el = $('#saveStatus');
    if (S.memory) { el.dataset.state = 'memory'; el.textContent = 'Modo prueba'; el.title = 'Modo prueba: no se guarda'; return; }
    el.dataset.state = state;
    if (state === 'saved') {
      const t = info instanceof Date ? info : null;
      el.textContent = t ? 'Guardado ' + t.toLocaleTimeString('es-AR', { hour: '2-digit', minute: '2-digit' }) : 'Guardado';
      el.title = S.drive ? 'Todo guardado en este equipo (la subida a Drive se ve en el botón «Drive»)' : S.browser ? 'Todo guardado en este navegador' : 'Todo guardado en la carpeta del proyecto';
      hideBanner('error');
      touchRecent(false);
      for (const fn of hooks.saved) { try { fn(); } catch (e) { console.warn(e); } }
    } else if (state === 'pending') { el.textContent = 'Cambios sin guardar…'; el.title = ''; }
    else if (state === 'saving') { el.textContent = 'Guardando…'; }
    else if (state === 'error') {
      el.textContent = 'Error al guardar'; el.title = info && info.message ? info.message : '';
      const btns = [['Reintentar ahora', () => flushAll()]];
      if (S.fsa) btns.push(['Reautorizar carpeta', async () => { try { await S.store.requestPermission(); } catch (_) {} flushAll(); }]);
      btns.push(['Descargar copia de emergencia', emergencyDownload]);
      showBanner('error', '<b>No se pudo guardar ' + (S.browser || S.drive ? 'en el navegador' : 'en el disco') + '</b> (' + escapeHTML(info && info.message ? info.message : 'error desconocido') + '). Tu texto sigue acá, en memoria, y se reintenta solo. No cierres la pestaña hasta que diga «Guardado».', btns);
    }
  }
  function emergencyDownload() {
    syncEditorNow();
    const data = { nota: 'Copia de emergencia de Tesela', fecha: new Date().toISOString(), project: P(), textos: Object.fromEntries(S.texts), obra: Compile.toText(P(), textOf) };
    const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = (P().title || 'novela').replace(/[\\/:*?"<>|]+/g, '_') + ' - copia ' + new Date().toISOString().slice(0, 16).replace(/[:T]/g, '-') + '.json';
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 5000);
  }

  /* ---------- Preferencias aplicadas ---------- */
  function applyPrefs() {
    const pr = S.prefs, root = document.documentElement;
    root.dataset.theme = THEMES.some(t => t[0] === pr.theme) ? pr.theme : 'blanco';
    const fam = pr.font === 'custom' ? (pr.fontCustom ? '"' + pr.fontCustom.replace(/"/g, '') + '", Georgia, serif' : DEFAULT_PREFS.font) : pr.font;
    root.style.setProperty('--font', fam);
    root.style.setProperty('--size', pr.size + 'px');
    root.style.setProperty('--lh', String(pr.lh));
    root.style.setProperty('--col', pr.col + 'ch');
    root.style.setProperty('--side-w', Math.max(SIDE_MIN, Math.min(SIDE_MAX, pr.sideW || 290)) + 'px');
    for (const el of [$('#editorMount'), $('#compiled')]) { el.classList.toggle('para-indent', pr.para === 'indent'); el.classList.toggle('para-space', pr.para !== 'indent'); }
    if (S.editor) S.editor.view.dom.setAttribute('spellcheck', pr.spellcheck ? 'true' : 'false');
    if (EN.ui && EN.ui.graph) EN.ui.graph.readColors();
    if (EN.ui && EN.ui.timeline) EN.ui.timeline.readColors();
    $('#blockNotes').spellcheck = pr.spellcheck;
    $('#workspace').classList.toggle('no-sidebar', !sidebarShown());
  }

  // Índice: en pantallas angostas flota sobre la hoja y arranca cerrado, sin tocar la preferencia de escritorio
  const isNarrow = () => window.innerWidth <= 760;
  function sidebarShown() { return isNarrow() ? !!S.sideNarrow : S.prefs.sidebar; }
  function setSidebar(v) { if (isNarrow()) S.sideNarrow = !!v; else { S.prefs.sidebar = !!v; savePrefs(); } applyPrefs(); }

  /* ---------- Editor visual (TipTap / ProseMirror, guarda Markdown) ---------- */
  function destroyEditor() {
    if (S.editor) { S.editor.destroy(); S.editor = null; }
    S.editorBlock = null;
    $('#editorMount').innerHTML = '';
    $('#toolbar').classList.add('inactive');
  }
  // Un editor nuevo por bloque: así deshacer (Ctrl+Z) nunca mezcla bloques.
  function createEditorFor(id) {
    destroyEditor();
    const { Editor, StarterKit, Heading, Placeholder, Markdown } = window.ENLib;
    const b = P().blocks[id];
    S.loadingEditor = true;
    S.editor = new Editor({
      element: $('#editorMount'),
      extensions: [
        StarterKit.configure({ heading: false, code: false, codeBlock: false, underline: false, link: { openOnClick: false, autolink: false, linkOnPaste: true, protocols: [], isAllowedUri: url => SAFE_URL.test(String(url || '').trim()) } }),
        // Títulos sin atajos Ctrl+Alt+número: en Windows AltGr = Ctrl+Alt y escribir | @ # los dispararía.
        Heading.extend({ addKeyboardShortcuts() { return {}; } }).configure({ levels: [1, 2, 3] }),
        Placeholder.configure({ placeholder: 'Escribí acá. Probá **negrita**, _cursiva_, > cita, # título, --- separador.' }),
        Markdown.configure({ html: false, tightLists: true, linkify: false, breaks: false, transformPastedText: true, transformCopiedText: false }),
        wikiDecorations(),
        dashRule()
      ].concat(editorExtensions.map(f => f()).filter(Boolean)),
      content: textOf(id),
      editorProps: {
        attributes: { lang: b.lang || 'es', spellcheck: S.prefs.spellcheck ? 'true' : 'false', 'aria-label': 'Texto del bloque' },
        handleKeyDown: (view, ev) => acKey(ev),
        handleClick: (view, pos, ev) => wikiClick(view, pos, ev)
      },
      onUpdate: () => { if (!S.loadingEditor) { scheduleSync(); acCheck(); } },
      onSelectionUpdate: ev => { acCheck(); for (const fn of hooks.selection) { try { fn(ev); } catch (e) { console.warn(e); } } },
      onBlur: () => setTimeout(() => { if (!AC.hover) acHide(); }, 120),
      onTransaction: () => updateToolbar()
    });
    S.editorBlock = id;
    S.loadingEditor = false;
    for (const fn of hooks.editor) { try { fn(S.editor, id); } catch (e) { console.warn(e); } }
    $('#toolbar').classList.remove('inactive');
    updateToolbar();
  }
  // "--" se convierte en raya (—) o guion medio (–), como en Substack. Ctrl+Z o Retroceso justo después lo deshacen.
  function dashRule() {
    const { Extension, textInputRule } = window.ENLib;
    return Extension.create({
      name: 'teselaDash', priority: 1000,
      addInputRules() { return [textInputRule({ find: /--$/, replace: S.prefs.dash === 'en' ? '\u2013' : '\u2014' })]; },
      addKeyboardShortcuts() { return { 'Mod-z': () => this.editor.commands.undoInputRule() }; }
    });
  }
  function scheduleSync() { clearTimeout(S.syncTimer); S.syncTimer = setTimeout(syncEditorNow, 250); }
  // Vuelca el contenido del editor (Markdown) al modelo. Síncrono.
  function syncEditorNow() {
    clearTimeout(S.syncTimer); S.syncTimer = null;
    if (!S.editor || !S.editorBlock || !P() || !P().blocks[S.editorBlock]) return;
    const id = S.editorBlock;
    const md = EN.util.wikiUnescape(S.editor.storage.markdown.getMarkdown());
    if (md === textOf(id)) return;
    S.texts.set(id, md);
    S.edited.add(id);
    S.saver.markBlock(id);
    updateCountsFor(id);
    updateLabel(id);
    scheduleCompiled();
    changedHook();
  }
  function updateToolbar() {
    const e = S.editor; if (!e) return;
    for (const name of ['bold', 'italic', 'strike', 'link', 'blockquote', 'bulletList', 'orderedList']) {
      const btn = $('#toolbar [data-cmd="' + name + '"]'); if (btn) btn.classList.toggle('on', e.isActive(name));
    }
    $('#toolbar [data-cmd="undo"]').disabled = !e.can().undo();
    $('#toolbar [data-cmd="redo"]').disabled = !e.can().redo();
    let style = 'p';
    for (const l of [1, 2, 3]) if (e.isActive('heading', { level: l })) style = String(l);
    $('#tbStyle').value = style;
  }
  function runCmd(cmd) {
    const e = S.editor; if (!e) return;
    const c = e.chain().focus();
    switch (cmd) {
      case 'undo': c.undo().run(); break;
      case 'redo': c.redo().run(); break;
      case 'bold': c.toggleBold().run(); break;
      case 'italic': c.toggleItalic().run(); break;
      case 'strike': c.toggleStrike().run(); break;
      case 'blockquote': c.toggleBlockquote().run(); break;
      case 'bulletList': c.toggleBulletList().run(); break;
      case 'orderedList': c.toggleOrderedList().run(); break;
      case 'hr': c.setHorizontalRule().run(); break;
      case 'link': linkDialog(); break;
    }
  }
  function linkDialog() {
    const e = S.editor; if (!e) return;
    const current = e.getAttributes('link').href || '';
    const sel = e.state.selection;
    openModal('<h2>Enlace</h2><p><input id="linkUrl" type="url" placeholder="https://…" autofocus value="' + escapeHTML(current) + '"></p>' +
      '<div class="modal-actions">' + (current ? '<button id="linkRemove" class="danger">Quitar enlace</button><span class="spacer"></span>' : '') +
      '<button data-close="cancel">Cancelar</button><button class="primary" id="linkOk">Aplicar</button></div>', (box, close) => {
      const input = $('#linkUrl', box);
      const apply = () => {
        let url = input.value.trim(); close(true);
        const ch = e.chain().focus().setTextSelection({ from: sel.from, to: sel.to });
        if (!url) return;
        if (!/^[a-z][a-z0-9+.-]*:/i.test(url) && !url.startsWith('#')) url = 'https://' + url;
        if (!SAFE_URL.test(url)) { toast('Solo se aceptan enlaces http, https o mailto.'); return; }
        if (sel.empty && !current) ch.insertContent({ type: 'text', text: url, marks: [{ type: 'link', attrs: { href: url } }] }).run();
        else ch.extendMarkRange('link').setLink({ href: url }).run();
      };
      $('#linkOk', box).addEventListener('click', apply);
      input.addEventListener('keydown', ev => { if (ev.key === 'Enter') { ev.preventDefault(); apply(); } });
      const rm = $('#linkRemove', box);
      if (rm) rm.addEventListener('click', () => { close(true); e.chain().focus().setTextSelection({ from: sel.from, to: sel.to }).extendMarkRange('link').unsetLink().run(); });
    });
  }
  // Ubica el cursor en el elemento n.º idx de primer nivel del bloque y lo muestra.
  function focusEditorAt(idx) {
    const e = S.editor; if (!e) return;
    let target = null;
    e.state.doc.forEach((node, offset, index) => { if (index === idx) target = offset; });
    if (target == null) { e.commands.focus('end'); return; }
    e.chain().focus().setTextSelection(target + 1).run();
    const dom = e.view.nodeDOM(target);
    const sc = $('#editorScroller');
    if (dom && dom.getBoundingClientRect && sc) {
      const delta = dom.getBoundingClientRect().top - sc.getBoundingClientRect().top;
      sc.scrollTop += delta - sc.clientHeight / 3;
    }
  }


  /* ---------- Enlaces [[…]] en el editor ---------- */
  const WIKI_PLAIN = /\[\[([^\[\]\n|]+)(?:\|([^\[\]\n]+))?\]\]/g;
  function currentResolver() { if (!S.resolver && P()) S.resolver = EN.Graph.resolver(P()); return S.resolver || (() => null); }
  // Resalta [[enlaces]]: los que no tienen ficha se ven punteados.
  function wikiDecorations() {
    const { Extension, Plugin, PluginKey, Decoration, DecorationSet } = window.ENLib;
    return Extension.create({
      name: 'teselaWiki',
      addProseMirrorPlugins() {
        return [new Plugin({
          key: new PluginKey('teselaWiki'),
          props: {
            decorations(state) {
              const resolve = currentResolver(); const decos = [];
              state.doc.descendants((node, pos) => {
                if (!node.isTextblock) return;
                const text = node.textBetween(0, node.content.size, undefined, '\ufffc');
                WIKI_PLAIN.lastIndex = 0; let m;
                while ((m = WIKI_PLAIN.exec(text))) {
                  const ok = !!resolve(m[1]);
                  decos.push(Decoration.inline(pos + 1 + m.index, pos + 1 + m.index + m[0].length, { class: ok ? 'wl' : 'wl wl-missing', title: (ok ? '' : 'Sin ficha · ') + 'Ctrl+clic: ver en el mapa' }));
                }
                return false;
              });
              return DecorationSet.create(state.doc, decos);
            }
          }
        })];
      }
    });
  }
  function wikiClick(view, pos, ev) {
    if (!(ev.ctrlKey || ev.metaKey)) return false;
    const $p = view.state.doc.resolve(pos); const parent = $p.parent;
    const text = parent.textBetween(0, parent.content.size, undefined, '\ufffc'); const off = $p.parentOffset;
    WIKI_PLAIN.lastIndex = 0; let m;
    while ((m = WIKI_PLAIN.exec(text))) {
      if (off >= m.index && off <= m.index + m[0].length) {
        syncEditorNow();
        const id = currentResolver()(m[1]) || EN.Graph.ghostId(m[1]);
        if (EN.ui.openMapAt) EN.ui.openMapAt(id);
        return true;
      }
    }
    return false;
  }
  // Autocompletado al escribir [[
  const AC = { open: false, items: [], sel: 0, from: 0, to: 0, query: '', el: null, hover: false };
  function acHide() { AC.open = false; if (AC.el) AC.el.hidden = true; }
  function acCheck() {
    const e = S.editor; if (!e || S.loadingEditor) return acHide();
    const sel = e.state.selection;
    if (!sel.empty) return acHide();
    const $f = sel.$from;
    const before = $f.parent.textBetween(Math.max(0, $f.parentOffset - 80), $f.parentOffset, undefined, '\ufffc');
    const m = /\[\[([^\[\]\n|]{0,60})$/.exec(before);
    if (!m) return acHide();
    AC.query = m[1]; AC.from = sel.from - m[0].length; AC.to = sel.from;
    const items = EN.Graph.suggestions(P(), m[1], 8);
    const q = m[1].trim();
    if (q && !items.some(i => EN.util.norm(i.alias || i.label) === EN.util.norm(q))) items.push({ kind: 'create', label: q });
    if (!items.length) { items.push({ kind: 'hint', label: 'Escribí un nombre: personaje, lugar, capítulo…' }); }
    if (AC.query !== AC.lastQuery) AC.sel = 0;
    AC.lastQuery = AC.query;
    AC.items = items; AC.sel = Math.min(AC.sel, items.length - 1);
    acRender(e.view.coordsAtPos(sel.from));
  }
  function acRender(coords) {
    if (!AC.el) {
      AC.el = document.createElement('div'); AC.el.id = 'wikiAC'; AC.el.className = 'wiki-ac'; document.body.appendChild(AC.el);
      AC.el.addEventListener('mouseenter', () => { AC.hover = true; });
      AC.el.addEventListener('mouseleave', () => { AC.hover = false; });
    }
    const typeColor = it => it.kind === 'entity' ? EN.Graph.typeOf((P().entities.find(x => x.id === it.id) || {}).type).color : it.kind === 'chapter' ? 'var(--accent)' : 'var(--ink-muted)';
    AC.el.innerHTML = AC.items.map((it, i) => it.kind === 'hint' ? '<div class="ac-hint">' + escapeHTML(it.label) + '</div>' :
      '<div class="ac-item' + (i === AC.sel ? ' on' : '') + '" data-i="' + i + '">' +
      (it.kind === 'create' ? '<i class="ac-plus">+</i><span>Crear ficha <b>' + escapeHTML(it.label) + '</b></span>' :
        '<i style="background:' + typeColor(it) + '"></i><span>' + escapeHTML(it.alias || it.label) + '</span><small>' + escapeHTML(it.sub || '') + '</small>') + '</div>').join('');
    AC.el.hidden = false; AC.open = AC.items.some(it => it.kind !== 'hint');
    const x = Math.min(window.innerWidth - 300, coords.left), y = coords.bottom + 4;
    AC.el.style.left = Math.max(4, x) + 'px';
    AC.el.style.top = (y + 220 > window.innerHeight ? coords.top - 4 - Math.min(220, AC.el.offsetHeight || 200) : y) + 'px';
    $$('.ac-item', AC.el).forEach(d => d.addEventListener('mousedown', ev => { ev.preventDefault(); acPick(+d.dataset.i); }));
  }
  function acKey(ev) {
    if (!AC.open) return false;
    if (ev.key === 'ArrowDown') { AC.sel = (AC.sel + 1) % AC.items.length; acRender(S.editor.view.coordsAtPos(S.editor.state.selection.from)); return true; }
    if (ev.key === 'ArrowUp') { AC.sel = (AC.sel - 1 + AC.items.length) % AC.items.length; acRender(S.editor.view.coordsAtPos(S.editor.state.selection.from)); return true; }
    if (ev.key === 'Enter' || ev.key === 'Tab') { acPick(AC.sel); return true; }
    if (ev.key === 'Escape') { acHide(); return true; }
    return false;
  }
  function acInsert(name, from, to) {
    const e = S.editor; if (!e) return;
    const after = e.state.doc.textBetween(to, Math.min(e.state.doc.content.size, to + 2), undefined, '\ufffc');
    const end = after === ']]' ? to + 2 : to;
    e.chain().focus().insertContentAt({ from, to: end }, { type: 'text', text: '[[' + name + ']]' }).run();
    acHide();
  }
  async function acPick(i) {
    const it = AC.items[i]; if (!it || it.kind === 'hint') return;
    const from = AC.from, to = AC.to;
    if (it.kind === 'create') {
      acHide();
      const ent = EN.ui.graph ? await EN.ui.graph.newEntityDialog(it.label) : null;
      if (ent) acInsert(ent.name, from, to); else if (S.editor) S.editor.commands.focus();
      return;
    }
    acInsert(it.alias || it.label, from, to);
  }

  /* ---------- Contadores ---------- */
  function recountAll() { S.counts.clear(); for (const id of Object.keys(P().blocks)) S.counts.set(id, countWords(textOf(id))); }
  function chapterWords(ch) { return ch.blocks.reduce((s, id) => s + (S.counts.get(id) || 0), 0); }
  function totalWords() { return P().chapters.reduce((s, ch) => s + chapterWords(ch), 0); }
  function plural(n, a, b) { return fmtNum(n) + ' ' + (n === 1 ? a : b); }
  function updateTotals() {
    $('#wordsTotal').textContent = plural(totalWords(), 'palabra', 'palabras');
    for (const ch of P().chapters) { const el = $('[data-wc-ch="' + ch.id + '"]'); if (el) el.textContent = fmtNum(chapterWords(ch)); }
    updateFooter();
  }
  function updateCountsFor(id) {
    S.counts.set(id, countWords(textOf(id)));
    const el = $('[data-wc-b="' + id + '"]'); if (el) el.textContent = fmtNum(S.counts.get(id));
    updateTotals();
  }
  function updateFooter() {
    const id = S.current;
    if (!id || !P().blocks[id]) { $('#wcBlock').textContent = ''; $('#wcChapter').textContent = ''; return; }
    const ch = Model.chapterOf(P(), id);
    $('#wcBlock').textContent = 'Bloque: ' + plural(S.counts.get(id) || 0, 'palabra', 'palabras');
    $('#wcChapter').textContent = ch ? '· Capítulo: ' + plural(chapterWords(ch), 'palabra', 'palabras') : '';
  }

  /* ---------- Estado por bloque ---------- */
  const STATUSES = [['idea', 'Idea'], ['borrador', 'Borrador'], ['revisado', 'Revisado'], ['final', 'Final']];
  const statusName = s => (STATUSES.find(x => x[0] === s) || [null, 'Sin estado'])[1];
  function statusMatches(b) { const f = S.statusFilter || ''; return !f || (f === 'none' ? !b.status : b.status === f); }
  function applyStatusFilter() {
    const f = S.statusFilter || '';
    $('#outline').classList.toggle('filtered', !!f);
    $$('#outline .block').forEach(li => { const b = P().blocks[li.dataset.id]; li.hidden = !!b && !statusMatches(b); });
    $$('#outline .chapter').forEach(ch => ch.classList.toggle('filter-empty', !!f && !ch.querySelector('.block:not([hidden])')));
    S.sortables.forEach(s => { try { s.option('disabled', !!f); } catch (_) {} });
    const sel = $('#statusFilter'); if (sel && sel.value !== f) sel.value = f;
  }
  function setBlockStatus(id, st) {
    const b = P().blocks[id]; if (!b) return;
    if (st) b.status = st; else delete b.status;
    S.saver.markProject();
    renderOutline(); changedHook();
    if (id === S.current) $('#blockStatus').value = st || '';
  }
  function statusSummary() {
    const rows = STATUSES.concat([['', 'Sin estado']]).map(([k, n]) => ({ k, n, blocks: 0, words: 0 }));
    for (const id of Model.orderedBlockIds(P())) {
      const b = P().blocks[id]; const r = rows.find(x => x.k === (b.status || ''));
      r.blocks++; r.words += S.counts.get(id) || 0;
    }
    const tw = rows.reduce((s, r) => s + r.words, 0) || 1;
    return { rows, totalWords: tw };
  }
  function statusPanel() {
    const { rows, totalWords: tw } = statusSummary();
    const bar = rows.filter(r => r.words).map(r => '<span class="st-bar st-' + (r.k || 'none') + '" style="width:' + (100 * r.words / tw).toFixed(2) + '%" title="' + r.n + '"></span>').join('');
    openModal('<h2>Estado de la obra</h2><div class="st-bars">' + bar + '</div><table class="st-table"><thead><tr><th>Estado</th><th>Bloques</th><th>Palabras</th><th>%</th></tr></thead><tbody>' +
      rows.map(r => '<tr><td><span class="st-dot st-' + (r.k || 'none') + '"></span> ' + r.n + '</td><td>' + fmtNum(r.blocks) + '</td><td>' + fmtNum(r.words) + '</td><td>' + Math.round(100 * r.words / tw) + '</td></tr>').join('') +
      '</tbody></table><p class="hint">Filtrá el índice por estado con el selector de arriba del índice. Con un filtro activo no se puede arrastrar.</p><div class="modal-actions"><button class="primary" data-close="ok">Listo</button></div>');
  }

  /* ---------- Índice (capítulos y bloques) ---------- */
  function destroySortables() { S.sortables.forEach(s => { try { s.destroy(); } catch (_) {} }); S.sortables = []; }
  function blockItemHTML(id) {
    const b = P().blocks[id];
    const lab = Model.blockLabel(b, textOf(id));
    return '<li class="block' + (id === S.current ? ' active' : '') + '" data-id="' + id + '"' + (statusMatches(b) ? '' : ' hidden') + '>' +
      '<span class="st-dot st-' + escapeHTML(b.status || 'none') + '" data-act="status" title="Estado: ' + escapeHTML(statusName(b.status)) + ' (clic para cambiar)"></span>' +
      '<span class="b-title' + (lab.auto ? ' auto' : '') + '" data-label="' + id + '">' + escapeHTML(lab.text) + '</span>' +
      (b.lang && b.lang !== 'es' ? '<span class="lang-tag">' + escapeHTML(b.lang.toUpperCase()) + '</span>' : '') +
      '<span class="wc" data-wc-b="' + id + '">' + fmtNum(S.counts.get(id) || 0) + '</span>' +
      '<span class="row-actions"><button data-act="rename-block" title="Renombrar">✎</button><button class="del" data-act="delete-block" title="Borrar bloque">×</button></span></li>';
  }
  function renderOutline() {
    destroySortables();
    const root = $('#outline');
    const p = P();
    if (!p.chapters.length) { root.innerHTML = '<div class="empty-outline">No hay capítulos todavía. Creá uno con <b>+ Capítulo</b>.</div>'; return; }
    root.innerHTML = p.chapters.map(ch =>
      '<div class="chapter' + (S.collapsed.has(ch.id) ? ' collapsed' : '') + '" data-id="' + ch.id + '">' +
      '<div class="ch-head"><button class="twisty" data-act="toggle" title="Contraer o expandir">▾</button>' +
      '<span class="ch-title" data-chtitle="' + ch.id + '">' + escapeHTML(ch.title || 'Sin título') + '</span>' +
      '<span class="wc" data-wc-ch="' + ch.id + '">' + fmtNum(chapterWords(ch)) + '</span>' +
      '<span class="row-actions"><button data-act="add-block" title="Nuevo bloque al final del capítulo">+</button><button data-act="versions-chapter" title="Versiones del capítulo">⟲</button><button data-act="rename-chapter" title="Renombrar">✎</button><button class="del" data-act="delete-chapter" title="Borrar capítulo">×</button></span></div>' +
      '<ul class="blocks" data-chapter="' + ch.id + '">' + ch.blocks.map(blockItemHTML).join('') + '</ul></div>'
    ).join('');
    if (S.statusFilter) setTimeout(applyStatusFilter, 0);
    if (!window.Sortable) return;
    const common = { animation: 150, ghostClass: 'drop-ghost', chosenClass: 'drag-chosen', filter: '.row-actions button, .twisty, input, .st-dot', preventOnFilter: false, scroll: true, scrollSensitivity: 70, scrollSpeed: 12, bubbleScroll: true, delay: 280, delayOnTouchOnly: true, touchStartThreshold: 6, fallbackTolerance: 4 };
    S.sortables.push(window.Sortable.create(root, Object.assign({}, common, {
      group: 'chapters', handle: '.ch-head', draggable: '.chapter',
      // se difiere: SortableJS termina su limpieza antes de que se vuelva a dibujar el índice
      onEnd: e => { const a = e.oldDraggableIndex, b = e.newDraggableIndex; if (a !== b) setTimeout(() => actions.moveChapter(a, b), 0); }
    })));
    $$('.blocks', root).forEach(ul => S.sortables.push(window.Sortable.create(ul, Object.assign({}, common, {
      group: 'blocks', draggable: '.block', emptyInsertThreshold: 28,
      onStart: () => { S.dragging = true; document.body.classList.add('dragging-block'); },
      onEnd: e => {
        S.dragging = false; document.body.classList.remove('dragging-block'); clearTimeout(S.expandTimer); S.expandHead = null;
        if (e.from === e.to && e.oldIndex === e.newIndex) return;
        const id = e.item.dataset.id, to = e.to.dataset.chapter, idx = e.newIndex;
        setTimeout(() => actions.moveBlock(id, to, idx), 0);
      }
    }))));
  }
  function updateLabel(id) {
    const el = $('[data-label="' + id + '"]'); if (!el) return;
    const lab = Model.blockLabel(P().blocks[id], textOf(id));
    el.textContent = lab.text; el.classList.toggle('auto', lab.auto);
  }
  function highlightActive() {
    $$('#outline .block.active').forEach(li => li.classList.remove('active'));
    const li = S.current && $('#outline .block[data-id="' + S.current + '"]');
    if (li) { li.classList.add('active'); if (li.scrollIntoView) li.scrollIntoView({ block: 'nearest' }); }
    $$('#compiled .c-block.c-active').forEach(d => d.classList.remove('c-active'));
    const cb = S.current && $('#compiled .c-block[data-block="' + S.current + '"]');
    if (cb) cb.classList.add('c-active');
  }
  function startRename(span, current, commit) {
    const input = document.createElement('input');
    input.type = 'text'; input.className = 'rename-input'; input.value = current; input.spellcheck = false;
    span.replaceWith(input); input.focus(); input.select();
    let done = false;
    const finish = ok => { if (done) return; done = true; if (ok) commit(input.value.trim()); else renderOutline(); };
    input.addEventListener('keydown', e => { e.stopPropagation(); if (e.key === 'Enter') { e.preventDefault(); finish(true); } else if (e.key === 'Escape') { e.preventDefault(); finish(false); } });
    input.addEventListener('blur', () => finish(true));
  }
  function renameChapterUI(chId) {
    const span = $('[data-chtitle="' + chId + '"]'); const ch = Model.chapter(P(), chId);
    if (span && ch) startRename(span, ch.title, v => { ch.title = v || ch.title; S.saver.markProject(); renderOutline(); updateCrumb(); scheduleCompiled(); });
  }
  function renameBlockUI(id) {
    const span = $('[data-label="' + id + '"]'); const b = P().blocks[id];
    if (span && b) startRename(span, b.title, v => { b.title = v; S.saver.markProject(); renderOutline(); if (id === S.current) $('#blockTitle').value = v; scheduleCompiled(); });
  }

  /* ---------- Acciones sobre la estructura ---------- */
  function structureChanged() { renderOutline(); updateTotals(); updateCrumb(); scheduleCompiled(true); changedHook(); }
  const actions = {
    addChapter() {
      syncEditorNow();
      const ch = Model.addChapter(P());
      const b = Model.addBlock(P(), ch.id);
      S.texts.set(b.id, ''); S.counts.set(b.id, 0);
      S.saver.markBlock(b.id); S.saver.markProject();
      structureChanged();
      selectBlock(b.id);
      renameChapterUI(ch.id);
      return ch;
    },
    addBlock(afterId, chapterId) {
      syncEditorNow();
      const p = P();
      let ch, idx;
      if (chapterId) { ch = Model.chapter(p, chapterId); idx = ch.blocks.length; }
      else if (afterId && Model.chapterOf(p, afterId)) { ch = Model.chapterOf(p, afterId); idx = ch.blocks.indexOf(afterId) + 1; }
      else { ch = p.chapters[p.chapters.length - 1] || Model.addChapter(p); idx = ch.blocks.length; }
      const prevLang = afterId && p.blocks[afterId] ? p.blocks[afterId].lang : 'es';
      const b = Model.addBlock(p, ch.id, idx, { lang: prevLang === 'es' ? 'es' : 'es' });
      S.texts.set(b.id, ''); S.counts.set(b.id, 0);
      S.saver.markBlock(b.id); S.saver.markProject();
      S.collapsed.delete(ch.id);
      structureChanged();
      selectBlock(b.id, { focus: true });
      return b;
    },
    moveBlock(id, toChapterId, toIndex) {
      if (!Model.moveBlock(P(), id, toChapterId, toIndex)) { renderOutline(); return; }
      S.saver.markProject(); structureChanged(); highlightActive();
    },
    moveChapter(from, to) {
      if (!Model.moveChapter(P(), from, to)) { renderOutline(); return; }
      S.saver.markProject(); structureChanged(); highlightActive();
    },
    nudge(dir) {
      if (!S.current) return;
      if (Model.nudgeBlock(P(), S.current, dir)) {
        const ch = Model.chapterOf(P(), S.current); S.collapsed.delete(ch.id);
        S.saver.markProject(); structureChanged(); highlightActive();
      }
    },
    async deleteBlock(id, skipConfirm) {
      const p = P(); const b = p.blocks[id]; if (!b) return;
      if (id === S.editorBlock) syncEditorNow();
      const lab = Model.blockLabel(b, textOf(id)).text;
      if (!skipConfirm) {
        const ok = await confirmModal({ title: 'Borrar bloque', body: '¿Borrar «' + escapeHTML(lab) + '» (' + plural(S.counts.get(id) || 0, 'palabra', 'palabras') + ')? Queda una copia en la Papelera del proyecto y se puede restaurar.', ok: 'Borrar', danger: true });
        if (!ok) return;
      }
      try { await S.store.writeText(PATHS.trash + '/' + id + '.md', textOf(id)); }
      catch (e) { alertModal('No se borró', 'No se pudo guardar la copia en la papelera (' + escapeHTML(e.message) + '), así que el bloque sigue en su lugar.'); return; }
      const order = Model.orderedBlockIds(p); const i = order.indexOf(id);
      const next = order[i + 1] || order[i - 1] || null;
      const file = b.file;
      Model.trashBlock(p, id);
      S.saver.removeAfterSave(file);
      S.texts.delete(id); S.counts.delete(id);
      if (S.current === id) { S.current = null; destroyEditor(); }
      structureChanged();
      if (!S.current) selectBlock(next);
    },
    async deleteChapter(chId, skipConfirm) {
      const p = P(); const ch = Model.chapter(p, chId); if (!ch) return;
      if (S.editorBlock && ch.blocks.includes(S.editorBlock)) syncEditorNow();
      if (!skipConfirm) {
        const body = ch.blocks.length
          ? '¿Borrar «' + escapeHTML(ch.title) + '» y sus ' + ch.blocks.length + ' bloque(s) (' + plural(chapterWords(ch), 'palabra', 'palabras') + ')? Los bloques quedan en la Papelera del proyecto.'
          : '¿Borrar el capítulo vacío «' + escapeHTML(ch.title) + '»?';
        if (!await confirmModal({ title: 'Borrar capítulo', body, ok: 'Borrar', danger: true })) return;
      }
      try { for (const id of ch.blocks) await S.store.writeText(PATHS.trash + '/' + id + '.md', textOf(id)); }
      catch (e) { alertModal('No se borró', 'No se pudo guardar la copia en la papelera (' + escapeHTML(e.message) + '). El capítulo sigue en su lugar.'); return; }
      const order = Model.orderedBlockIds(p);
      const wasCurrent = S.current && ch.blocks.includes(S.current);
      for (const id of ch.blocks.slice()) { const f = p.blocks[id].file; Model.trashBlock(p, id); S.saver.removeAfterSave(f); S.texts.delete(id); S.counts.delete(id); }
      Model.removeChapter(p, chId);
      S.saver.markProject();
      if (wasCurrent) { S.current = null; destroyEditor(); }
      structureChanged();
      if (!S.current) { const rest = Model.orderedBlockIds(p); selectBlock(rest.find(id => !order.includes(id)) || rest[0] || null); }
    },
    async restore(trashId) {
      const p = P(); const t = p.trash.find(x => x.id === trashId); if (!t) return;
      let text = '';
      try { text = (await S.store.readText(t.file)) || ''; } catch (e) { alertModal('No se pudo restaurar', escapeHTML(e.message)); return; }
      let ch = S.current ? Model.chapterOf(p, S.current) : null;
      if (!ch) ch = p.chapters[0] || Model.addChapter(p);
      const idx = S.current && ch.blocks.includes(S.current) ? ch.blocks.indexOf(S.current) + 1 : ch.blocks.length;
      const r = Model.restoreBlock(p, trashId, ch.id, idx);
      S.texts.set(r.block.id, text.replace(/\r\n/g, '\n'));
      S.counts.set(r.block.id, countWords(text));
      S.saver.pendingRemovals = S.saver.pendingRemovals.filter(x => x !== r.block.file);
      S.saver.markBlock(r.block.id);
      S.saver.removeAfterSave(r.trashFile);
      S.collapsed.delete(ch.id);
      structureChanged();
      selectBlock(r.block.id);
    }
  };

  /* ---------- Selección de bloque y editor ---------- */
  function updateCrumb() {
    const id = S.current; if (!id || !P().blocks[id]) { $('#edCrumb').textContent = ''; return; }
    const ch = Model.chapterOf(P(), id);
    $('#edCrumb').textContent = ch ? (ch.title || 'Sin título') + ' · bloque ' + (ch.blocks.indexOf(id) + 1) + ' de ' + ch.blocks.length : '';
  }
  function selectBlock(id, opts) {
    opts = opts || {};
    if (id && !P().blocks[id]) id = null;
    if (id === S.current && S.editor && id) {
      if (opts.idx != null) focusEditorAt(opts.idx); else if (opts.focus) S.editor.commands.focus();
      return;
    }
    syncEditorNow();
    if (S.current && S.current !== id) runHooks('leaveBlock', S.current);
    S.current = id;
    if (!id) {
      destroyEditor();
      $('#editorWrap').hidden = true; $('#editorEmpty').hidden = false;
      updateFooter(); highlightActive(); return;
    }
    lsSet('editorNovelas.last.' + (S.store && S.store.name), id);
    P().settings.lastBlock = id;
    const b = P().blocks[id];
    $('#blockWhen').value = (b.story && b.story.when) || '';
    const ch = Model.chapterOf(P(), id);
    if (ch && S.collapsed.has(ch.id)) { S.collapsed.delete(ch.id); renderOutline(); }
    $('#editorEmpty').hidden = true; $('#editorWrap').hidden = false;
    $('#blockTitle').value = b.title || '';
    $('#blockLang').value = b.lang || 'es';
    $('#blockStatus').value = b.status || '';
    $('#blockNotes').value = b.notes || '';
    $('#blockNotes').lang = b.lang || 'es';
    $('#notesBox').open = !!(b.notes && b.notes.trim());
    createEditorFor(id);
    updateCrumb(); updateFooter(); highlightActive();
    $('#editorScroller').scrollTop = 0;
    if (opts.idx != null) setTimeout(() => focusEditorAt(opts.idx), 0);
    else if (opts.focus) S.editor.commands.focus('end');
    if (S.prefs.view === 'compiled' && opts.fromCompiled) setView('split');
    scrollCompiledToActive();
  }
  function stepBlock(dir) {
    const order = Model.orderedBlockIds(P());
    if (!order.length) return;
    const i = S.current ? order.indexOf(S.current) : -1;
    const j = Math.max(0, Math.min(order.length - 1, i + dir));
    if (order[j] !== S.current) selectBlock(order[j], { focus: true });
  }

  /* ---------- Texto final (compilado) ---------- */
  function compiledVisible() { return S.prefs.view === 'split' || S.prefs.view === 'compiled'; }
  function scheduleCompiled(immediate) {
    if (!compiledVisible()) { S.compiledStale = true; return; }
    clearTimeout(S.compiledTimer);
    if (immediate) renderCompiled(); else S.compiledTimer = setTimeout(renderCompiled, 350);
  }
  function renderCompiled() {
    clearTimeout(S.compiledTimer);
    const sc = $('#compiledScroller'); const top = sc.scrollTop;
    let html;
    try { html = Compile.toHTML(P(), textOf); }
    catch (e) { html = '<p class="c-empty">No se pudo armar el texto final: ' + escapeHTML(e.message) + '</p>'; }
    $('#compiled').innerHTML = html;
    sc.scrollTop = top;
    S.compiledStale = false;
    highlightActive();
  }
  function scrollCompiledToActive() {
    if (!compiledVisible() || !S.current) return;
    if (S.compiledStale) renderCompiled();
    const el = $('#compiled .c-block[data-block="' + S.current + '"]');
    const sc = $('#compiledScroller');
    if (!el || !sc.getBoundingClientRect) return;
    const r = el.getBoundingClientRect(), s = sc.getBoundingClientRect();
    if (r.top < s.top || r.top > s.bottom - 40) sc.scrollTop += r.top - s.top - 60;
  }
  function onCompiledDblClick(e) {
    const blockEl = e.target.closest('.c-block'); if (!blockEl) return;
    const idxEl = e.target.closest('[data-idx]');
    const idx = idxEl && blockEl.contains(idxEl) ? parseInt(idxEl.dataset.idx, 10) : 0;
    const sel = window.getSelection && window.getSelection(); if (sel && sel.removeAllRanges) sel.removeAllRanges();
    selectBlock(blockEl.dataset.block, { idx, fromCompiled: true });
  }

  /* ---------- Vistas ---------- */
  function setView(v) {
    if (!['editor', 'split', 'compiled', 'mapa', 'tiempo'].includes(v)) v = 'editor';
    const prev = S.prefs.view;
    S.prefs.view = v; if (v !== 'mapa' && v !== 'tiempo') S.prefs.lastTextView = v; savePrefs();
    $('#workspace').dataset.view = v;
    $$('.views button').forEach(b => b.classList.toggle('on', b.dataset.view === v));
    const vs = $('#viewSelect'); if (vs && vs.value !== v) vs.value = v;
    acHide();
    if (prev === 'mapa' && v !== 'mapa' && EN.ui.graph) EN.ui.graph.hide();
    if (prev === 'tiempo' && v !== 'tiempo' && EN.ui.timeline) EN.ui.timeline.hide();
    if (v === 'mapa') { syncEditorNow(); if (EN.ui.graph) EN.ui.graph.show(); return; }
    if (v === 'tiempo') { syncEditorNow(); if (EN.ui.timeline) EN.ui.timeline.show(); return; }
    if (v !== 'editor') { syncEditorNow(); if (S.compiledStale) renderCompiled(); scrollCompiledToActive(); }
  }

  /* ---------- Paneles: ajustes, ayuda, papelera ---------- */
  function settingsPanel() {
    const pr = S.prefs;
    const fontOpts = FONTS.map(([n, v]) => '<option value="' + escapeHTML(v) + '"' + (pr.font === v ? ' selected' : '') + '>' + escapeHTML(n) + '</option>').join('');
    openModal('<h2>Hoja y tipografía</h2><div class="settings-grid">' +
      '<label>Hoja</label><div class="theme-pick">' + THEMES.map(([k, n, c]) => '<button data-theme="' + k + '" class="' + (pr.theme === k ? 'on' : '') + '"><span class="sw" style="background:' + c + '"></span>' + n + '</button>').join('') + '</div>' +
      '<label for="sFont">Tipografía</label><div><select id="sFont">' + fontOpts + '</select> <input id="sFontCustom" type="text" placeholder="Nombre exacto de la fuente" value="' + escapeHTML(pr.fontCustom) + '"' + (pr.font === 'custom' ? '' : ' hidden') + '></div>' +
      '<label for="sSize">Tamaño</label><div><input id="sSize" type="range" min="14" max="30" step="1" value="' + pr.size + '"> <span id="vSize"></span></div>' +
      '<label for="sLh">Interlineado</label><div><input id="sLh" type="range" min="1.2" max="2.4" step="0.05" value="' + pr.lh + '"> <span id="vLh"></span></div>' +
      '<label for="sCol">Ancho de columna</label><div><input id="sCol" type="range" min="' + COL_MIN + '" max="' + COL_MAX + '" step="1" value="' + pr.col + '"> <span id="vCol"></span></div>' +
      '<label for="sPara">Párrafos</label><div><select id="sPara"><option value="indent"' + (pr.para === 'indent' ? ' selected' : '') + '>Con sangría (estilo libro)</option><option value="space"' + (pr.para !== 'indent' ? ' selected' : '') + '>Separados por espacio</option></select></div>' +
      '<label for="sDash">Guiones</label><div><select id="sDash"><option value="em"' + (pr.dash !== 'en' ? ' selected' : '') + '>-- se convierte en raya (—)</option><option value="en"' + (pr.dash === 'en' ? ' selected' : '') + '>-- se convierte en guion medio (–)</option></select></div>' +
      '<label for="sSpell">Ortografía</label><div><label><input id="sSpell" type="checkbox"' + (pr.spellcheck ? ' checked' : '') + '> Marcar errores</label></div>' +
      '</div><p class="hint">Cada bloque tiene su idioma (selector junto al título). Para que Edge o Chrome no marquen en rojo un texto que mezcla español e inglés, activá la revisión ortográfica en los dos idiomas: <code>edge://settings/languages</code> o <code>chrome://settings/languages</code>. Con ambos activos, una palabra válida en cualquiera de los dos no se marca.</p>' +
      '<div class="modal-actions"><button id="sReset">Valores por defecto</button><span class="spacer"></span><button class="primary" data-close="ok">Listo</button></div>', box => {
      const sync = () => {
        $('#vSize', box).textContent = pr.size + ' px'; $('#vLh', box).textContent = Number(pr.lh).toFixed(2); $('#vCol', box).textContent = pr.col + ' caracteres';
        $$('.theme-pick button', box).forEach(b => b.classList.toggle('on', b.dataset.theme === pr.theme));
        applyPrefs(); savePrefs();
      };
      $$('.theme-pick button', box).forEach(b => b.addEventListener('click', () => { pr.theme = b.dataset.theme; sync(); }));
      $('#sFont', box).addEventListener('change', ev => { pr.font = ev.target.value; $('#sFontCustom', box).hidden = pr.font !== 'custom'; sync(); });
      $('#sFontCustom', box).addEventListener('input', ev => { pr.fontCustom = ev.target.value; sync(); });
      $('#sSize', box).addEventListener('input', ev => { pr.size = +ev.target.value; sync(); });
      $('#sLh', box).addEventListener('input', ev => { pr.lh = +ev.target.value; sync(); });
      $('#sCol', box).addEventListener('input', ev => { pr.col = +ev.target.value; sync(); });
      $('#sPara', box).addEventListener('change', ev => { pr.para = ev.target.value; sync(); });
      $('#sDash', box).addEventListener('change', ev => { pr.dash = ev.target.value; sync(); if (S.current && S.editorBlock) { syncEditorNow(); createEditorFor(S.editorBlock); } });
      $('#sSpell', box).addEventListener('change', ev => { pr.spellcheck = ev.target.checked; sync(); });
      $('#sReset', box).addEventListener('click', () => { const keep = { view: pr.view, sidebar: pr.sidebar, sideW: pr.sideW }; S.prefs = Object.assign({}, DEFAULT_PREFS, keep); applyPrefs(); savePrefs(); settingsPanel(); });
      sync();
    });
  }
  function helpPanel() {
    const rows = [
      ['Alt+N', 'Nuevo bloque después del actual'], ['Alt+Shift+N', 'Nuevo capítulo'],
      ['Alt+↑ / Alt+↓', 'Bloque anterior / siguiente'], ['Alt+Shift+↑ / ↓', 'Mover el bloque actual'],
      ['Alt+1 / 2 / 3 / 4 / 5', 'Vista Editor / Dividida / Texto final / Mapa / Tiempo'], ['[[', 'Enlazar una ficha, capítulo o bloque (autocompleta)'], ['Ctrl+clic en un [[enlace]]', 'Verlo en el mapa'], ['Alt+B', 'Mostrar u ocultar el índice'],
      ['Ctrl+S', 'Guardar ya (igual se guarda solo)'], ['Alt+V', 'Versiones del bloque actual'], ['Alt+L / Alt+Shift+L', 'Leer en voz alta o pausar / detener'], ['Alt+, / Alt+.', 'Lector: párrafo anterior / siguiente'], ['Alt+E', 'Exportar a DOCX, PDF o EPUB'], ['Ctrl+F / Ctrl+H', 'Buscar / reemplazar en toda la obra (Enter: siguiente · F3)'], ['Alt+R', 'Revisor tipográfico y de estilo'], ['Ctrl+Shift+F', 'Modo foco (Esc para salir)'], ['Clic en el punto de color', 'Cambiar el estado del bloque (idea, borrador, revisado, final)'], ['Ctrl+B / Ctrl+I', 'Negrita / cursiva'],
      ['Ctrl+Shift+S', 'Tachado'], ['Ctrl+K', 'Enlace'], ['--', 'Raya (—) o guion medio (–), según Hoja y tipografía. Ctrl+Z la deshace'], ['Shift+F7 o Alt+S', 'Diccionario y sinónimos de la palabra del cursor (también Ctrl+clic derecho)'], ['Ctrl+Shift+B', 'Cita'],
      ['Ctrl+Shift+8 / 7', 'Lista / lista numerada'],
      ['Shift+Enter', 'Salto de línea dentro del párrafo'], ['Ctrl+Z / Ctrl+Y', 'Deshacer / rehacer (dentro del bloque)'], ['F1', 'Esta ayuda']
    ];
    const md = [['**texto**', 'negrita'], ['_texto_ o *texto*', 'cursiva'], ['~~texto~~', 'tachado'], ['# , ## , ### al inicio', 'título, subtítulo, encabezado'], ['> al inicio', 'cita'], ['- o 1. al inicio', 'listas'], ['--- al inicio', 'separador de escena']];
    openModal('<h2>Atajos</h2><table>' + rows.map(([k, d]) => '<tr><td><kbd>' + escapeHTML(k) + '</kbd></td><td>' + escapeHTML(d) + '</td></tr>').join('') + '</table>' +
      '<h2 style="margin-top:16px">Markdown mientras escribís</h2><table>' + md.map(([k, d]) => '<tr><td><kbd>' + escapeHTML(k) + '</kbd></td><td>' + escapeHTML(d) + '</td></tr>').join('') + '</table>' +
      '<p class="hint">Arrastrá bloques y capítulos en el índice; el texto final se actualiza al instante. Doble clic en un párrafo del texto final abre su bloque.</p>' +
      '<div class="modal-actions"><button class="primary" data-close="ok">Cerrar</button></div>');
  }
  function trashPanel() {
    const t = P().trash;
    const list = t.length ? '<ul class="trash-list">' + t.map(x => '<li><b>' + escapeHTML(x.title || x.id) + '</b> <span class="muted">· de «' + escapeHTML(x.chapterTitle || '?') + '» · ' + new Date(x.deleted).toLocaleString('es-AR') + '</span> <button data-restore="' + x.id + '">Restaurar</button></li>').join('') + '</ul>'
      : '<p class="muted">La papelera está vacía.</p>';
    openModal('<h2>Papelera</h2><p class="hint">Los bloques borrados se guardan en la carpeta <code>.papelera</code> del proyecto. Al restaurar, el bloque vuelve después del bloque actual.</p>' + list + '<div class="modal-actions"><button class="primary" data-close="ok">Cerrar</button></div>', (box, close) => {
      $$('[data-restore]', box).forEach(b => b.addEventListener('click', () => { close(true); actions.restore(b.dataset.restore); }));
    });
  }

  /* ---------- Abrir / cerrar proyectos ---------- */
  function supportsFSA() { return typeof window.showDirectoryPicker === 'function'; }
  /* ---------- Pantalla inicial: identidad y novelas recientes ---------- */
  function prng(seed) { let x = seed >>> 0 || 1; return () => { x ^= x << 13; x >>>= 0; x ^= x >> 17; x ^= x << 5; x >>>= 0; return x / 4294967296; }; }
  function seedOf(str) { let h = 2166136261; for (let i = 0; i < str.length; i++) { h ^= str.charCodeAt(i); h = Math.imul(h, 16777619); } return h >>> 0; }
  // Mosaico de teselas (decorativo) en SVG, con opacidades pseudoaleatorias fijas por semilla.
  function mosaicSVG(cols, rows, seed, gap) {
    const r = prng(seed); const g = gap == null ? 3 : gap; const c = 20;
    let out = '<svg viewBox="0 0 ' + (cols * (c + g)) + ' ' + (rows * (c + g)) + '" preserveAspectRatio="xMidYMid slice" aria-hidden="true">';
    for (let y = 0; y < rows; y++) for (let x = 0; x < cols; x++) {
      const o = 0.06 + Math.pow(r(), 1.8) * 0.5;
      out += '<rect x="' + (x * (c + g)) + '" y="' + (y * (c + g)) + '" width="' + c + '" height="' + c + '" rx="3" fill="currentColor" opacity="' + o.toFixed(2) + '"/>';
    }
    return out + '</svg>';
  }
  function relTime(iso) {
    if (!iso) return '';
    const d = new Date(iso), diff = (Date.now() - d.getTime()) / 1000;
    if (diff < 90) return 'editada hace un momento';
    if (diff < 3600) return 'editada hace ' + Math.round(diff / 60) + ' min';
    if (diff < 86400 && new Date().getDate() === d.getDate()) return 'editada hoy, ' + d.toLocaleTimeString('es-AR', { hour: '2-digit', minute: '2-digit' });
    if (diff < 172800) return 'editada ayer';
    return 'editada el ' + d.toLocaleDateString('es-AR', { day: 'numeric', month: 'short', year: 'numeric' });
  }
  async function getRecents() {
    let list = [];
    try { list = (await IDB.get('recientes')) || []; } catch (_) { return []; }
    if (!list.length) { try { const last = await IDB.get('ultimo'); if (last && last.handle) list = [{ handle: last.handle, title: last.handle.name, words: null, modified: null }]; } catch (_) {} }
    return list.filter(r => r && r.handle);
  }
  async function setRecents(list) { try { await IDB.set('recientes', list.slice(0, 8)); } catch (_) {} }
  let lastTouch = 0;
  // Actualiza la tarjeta del proyecto abierto (título, palabras, fecha) y lo pone primero.
  async function touchRecent(force) {
    if (!S.fsa || !S.store || !S.store.root || !P()) return;
    if (!force && Date.now() - lastTouch < 30000) return;
    lastTouch = Date.now();
    const handle = S.store.root;
    const list = await getRecents();
    const out = [];
    for (const r of list) { let same = false; try { same = await r.handle.isSameEntry(handle); } catch (_) {} if (!same) out.push(r); }
    out.unshift({ handle, title: P().title || handle.name, words: totalWords(), modified: new Date().toISOString() });
    await setRecents(out);
    try { await IDB.set('ultimo', { handle }); } catch (_) {}
  }
  async function renderStart() {
    const grid = $('#recentGrid');
    grid.innerHTML = '';
    const list = supportsFSA() ? await getRecents() : [];
    updateProjectsEmpty();
    for (const fn of hooks.start) { try { await fn(list); } catch (e) { console.warn(e); } }
    list.forEach((r, i) => {
      const card = document.createElement('div');
      card.className = 'recent-card where-folder' + (i === 0 ? ' first' : '');
      card.tabIndex = 0; card.setAttribute('role', 'button');
      card.innerHTML = '<div class="rc-tiles">' + mosaicSVG(3, 3, seedOf(r.handle.name + (r.title || '')), 3) + '</div>' +
        '<div class="rc-body"><div class="rc-title">' + escapeHTML(r.title || r.handle.name) + '</div>' +
        '<div class="rc-meta">' + (r.words != null ? plural(r.words, 'palabra', 'palabras') + ' · ' : '') + 'carpeta «' + escapeHTML(r.handle.name) + '»</div>' +
        '<div class="rc-date">' + escapeHTML(relTime(r.modified)) + '</div></div>' +
        '<button class="rc-remove" title="Quitar de esta lista (no borra nada del disco)">×</button>';
      const open = () => openHandle(r.handle);
      card.addEventListener('click', e => { if (e.target.closest('.rc-remove')) return; open(); });
      card.addEventListener('keydown', e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); open(); } });
      card.querySelector('.rc-remove').addEventListener('click', async e => {
        e.stopPropagation();
        const rest = (await getRecents()).filter(x => x.handle !== r.handle);
        const kept = [];
        for (const x of rest) { let same = false; try { same = await x.handle.isSameEntry(r.handle); } catch (_) {} if (!same) kept.push(x); }
        await setRecents(kept);
        try { const last = await IDB.get('ultimo'); if (last && last.handle && await last.handle.isSameEntry(r.handle)) await IDB.set('ultimo', null); } catch (_) {}
        renderStart();
      });
      grid.appendChild(card);
    });
  }
  // Una sola lista de proyectos (carpetas, navegador y Drive): el aviso de vacío depende de las tres.
  function updateProjectsEmpty() {
    const n = document.querySelectorAll('#projectList .recent-card').length;
    $('#recentEmpty').hidden = n > 0;
  }
  function renderStartTheme() {
    const box = $('#startTheme'); if (!box) return; // el color de hoja se elige dentro del editor
    box.innerHTML = '<span>Hoja</span>' + THEMES.map(([k, n, c]) => '<button data-theme="' + k + '" title="' + n + '" class="' + (S.prefs.theme === k ? 'on' : '') + '"><span class="sw" style="background:' + c + '"></span></button>').join('');
    $$('button', box).forEach(b => b.addEventListener('click', () => { S.prefs.theme = b.dataset.theme; savePrefs(); applyPrefs(); renderStartTheme(); }));
  }
  async function initStart() {
    $('#workspace').hidden = true; $('#start').hidden = false;
    applyPrefs();
    $('#startMosaic').innerHTML = mosaicSVG(14, 18, 20261227, 4);
    $('#unsupported').hidden = supportsFSA();
    $('#btnOpen').hidden = !supportsFSA();
    renderStartTheme();
    await renderStart();
  }
  function startError(msg) { $('#startError').textContent = msg || ''; }
  async function pickFolder() {
    startError('');
    let handle;
    try { handle = await window.showDirectoryPicker({ id: 'editor-novelas', mode: 'readwrite' }); }
    catch (e) { if (e && e.name === 'AbortError') return; startError('No se pudo abrir la carpeta: ' + e.message); return; }
    await openHandle(handle);
  }
  async function openHandle(handle) {
    startError('');
    try {
      let perm = handle.queryPermission ? await handle.queryPermission({ mode: 'readwrite' }) : 'granted';
      if (perm !== 'granted' && handle.requestPermission) perm = await handle.requestPermission({ mode: 'readwrite' });
      if (perm !== 'granted') { startError('Sin permiso para escribir en «' + handle.name + '». Volvé a intentarlo y elegí «Permitir».'); return; }
      await openStore(new EN.FSAStore(handle), { fsa: true });
    } catch (e) { startError(e.message || String(e)); }
  }
  async function openStore(store, opts) {
    opts = opts || {};
    let loaded = await Persist.load(store);
    if (!loaded) {
      if (!opts.memory && !(await store.isEmpty())) {
        const ok = await confirmModal({ title: 'Carpeta sin proyecto', body: 'La carpeta «' + escapeHTML(store.name) + '» no tiene un proyecto y no está vacía. ¿Crear el proyecto acá igual? No se toca ningún archivo que ya esté.', ok: 'Crear proyecto' });
        if (!ok) return false;
      }
      await Persist.init(store, store.name);
      loaded = await Persist.load(store);
    }
    enterWorkspace(store, loaded, opts);
    return true;
  }
  function enterWorkspace(store, loaded, opts) {
    S.store = store; S.project = loaded.project; S.texts = loaded.texts;
    S.memory = !!opts.memory; S.fsa = !!opts.fsa; S.browser = !!opts.browser; S.drive = !!opts.drive; S.current = null; S.collapsed = new Set();
    S.saver = new Saver({ store, getProject: () => S.project, getText: textOf, onStatus: onSaveStatus, beforeFlush: syncEditorNow });
    recountAll();
    $('#start').hidden = true; $('#workspace').hidden = false;
    $('#projTitle').value = P().title || '';
    document.title = (P().title || 'Novela') + ' · Tesela';
    hideBanner();
    if (S.memory) showBanner('info', 'Modo prueba: los cambios viven solo en esta pestaña y se pierden al cerrarla.');
    if (loaded.warnings && loaded.warnings.length) showBanner('info', loaded.warnings.map(escapeHTML).join('<br>'));
    if (loaded.changed) S.saver.markProject();
    for (const id of loaded.dirtyBlocks || []) S.saver.markBlock(id); // el texto pasa a la ruta segura antes de borrar la vieja
    for (const f of loaded.removals || []) S.saver.removeAfterSave(f);
    onSaveStatus('saved', null);
    applyPrefs();
    setView(S.prefs.view);
    S.compiledStale = true;
    renderOutline(); updateTotals();
    const last = (P().settings && P().settings.lastBlock) || lsGet('editorNovelas.last.' + store.name);
    const order = Model.orderedBlockIds(P());
    selectBlock(last && P().blocks[last] ? last : (order[0] || null));
    if (compiledVisible()) renderCompiled();
    runHooks('open');
    if (S.fsa) touchRecent(true);
  }
  async function closeProject() {
    syncEditorNow();
    if (S.current && P()) { P().settings.lastBlock = S.current; S.saver.markProject(); await runHooks('leaveBlock', S.current); }
    await flushAll();
    if (S.saver && S.saver.isDirty() && !S.memory) {
      const choice = await openModal('<h2>No se pudo guardar</h2><p>Hay cambios que no llegaron al disco' + (S.saver.lastError ? ' (' + escapeHTML(S.saver.lastError.message) + ')' : '') + '. Para no perderlos, te quedás en el proyecto; se sigue reintentando solo.</p>' +
        '<div class="modal-actions"><button id="cpDownload">Descargar copia de emergencia</button><button class="danger" id="cpLeave">Salir sin guardar</button><button class="primary" data-close="ok">Quedarme</button></div>', (box, close) => {
        $('#cpDownload', box).addEventListener('click', emergencyDownload);
        $('#cpLeave', box).addEventListener('click', () => close('leave'));
      });
      if (choice !== 'leave') return false;
    }
    await runHooks('close');
    if (S.fsa) await touchRecent(true);
    destroyEditor(); destroySortables(); acHide();
    S.project = null; S.store = null; S.saver = null; S.texts = new Map(); S.current = null; S.resolver = null;
    document.title = 'Tesela';
    initStart();
    return true;
  }
  function flushAll() { if (!S.saver) return Promise.resolve(); return S.saver.flush(); }

  async function openDemo() {
    const store = new EN.MemoryStore('Modo prueba');
    const p = await Persist.init(store, 'Novela de prueba');
    const ch1 = p.chapters[0]; ch1.title = 'La casa del río';
    const b1 = p.blocks[ch1.blocks[0]]; b1.title = 'Llegada';
    const sample = {};
    sample[b1.id] = 'El colectivo la dejó en la ruta, a dos cuadras del río. Desde ahí se veía el techo de la casa, *más chico de lo que recordaba*.\n\nCaminó despacio. Nadie la esperaba, y eso le dio un alivio raro.';
    const b2 = Model.addBlock(p, ch1.id, null, { title: 'La llave' });
    sample[b2.id] = 'La llave seguía debajo de la maceta. Oxidada, pero entró.\n\n---\n\nAdentro olía a humedad y a algo dulce que no supo nombrar.';
    const ch2 = Model.addChapter(p, 'Cartas');
    const b3 = Model.addBlock(p, ch2.id, null, { title: 'Carta de Tom', lang: 'en' });
    sample[b3.id] = '> Dear Inés, I never meant to stay this long. The river keeps the summer longer than the city does.';
    const b4 = Model.addBlock(p, ch2.id, null, {});
    sample[b4.id] = 'Leyó la carta dos veces. La segunda, en voz alta, como si así **pesara menos**.';
    for (const [id, t] of Object.entries(sample)) await store.writeText(p.blocks[id].file, t);
    await store.writeText(PATHS.project, Model.serializeProject(p));
    await openStore(store, { memory: true });
  }


  /* ---------- Ancho de la columna y del índice (arrastrando) ---------- */
  // Ancho de un carácter "0" en la fuente de la columna (la unidad ch de --col).
  function chPx(col) {
    const probe = document.createElement('span');
    probe.textContent = '0000000000';
    probe.style.cssText = 'position:absolute;visibility:hidden;white-space:nowrap';
    col.appendChild(probe);
    const w = probe.getBoundingClientRect().width / 10;
    col.removeChild(probe);
    return w || 7.5;
  }
  function widthTip(text, x, y) {
    let tip = $('.col-width-tip');
    if (!text) { if (tip) tip.parentNode.removeChild(tip); return; }
    if (!tip) { tip = document.createElement('div'); tip.className = 'col-width-tip'; document.body.appendChild(tip); }
    tip.textContent = text; tip.style.left = (x + 14) + 'px'; tip.style.top = (y - 10) + 'px';
  }
  // Arrastre con puntero capturado; onMove recibe el desplazamiento en x.
  function dragX(handle, e, bodyClass, onMove, onEnd) {
    const startX = e.clientX;
    try { handle.setPointerCapture(e.pointerId); } catch (_) {}
    document.body.classList.add(bodyClass);
    const move = ev => onMove(ev.clientX - startX, ev);
    const up = () => {
      handle.removeEventListener('pointermove', move);
      handle.removeEventListener('pointerup', up);
      handle.removeEventListener('pointercancel', up);
      document.body.classList.remove(bodyClass);
      onEnd();
    };
    handle.addEventListener('pointermove', move);
    handle.addEventListener('pointerup', up);
    handle.addEventListener('pointercancel', up);
  }
  function bindColumnHandles() {
    $$('.col-handle').forEach(h => {
      h.addEventListener('pointerdown', e => {
        if (e.button !== 0) return;
        e.preventDefault();
        const col = h.parentElement, pane = col.parentElement;
        const unit = chPx(col);
        const startW = col.getBoundingClientRect().width;
        const maxCh = Math.max(COL_MIN, Math.min(COL_MAX, Math.floor(pane.clientWidth / unit)));
        const sign = h.classList.contains('right') ? 1 : -1; // columna centrada: crece hacia los dos lados
        dragX(h, e, 'resizing-col', (dx, ev) => {
          S.prefs.col = Math.max(COL_MIN, Math.min(maxCh, Math.round((startW + 2 * sign * dx) / unit)));
          document.documentElement.style.setProperty('--col', S.prefs.col + 'ch');
          widthTip(S.prefs.col + ' caracteres', ev.clientX, ev.clientY);
        }, () => { widthTip(null); applyPrefs(); savePrefs(); });
      });
      h.addEventListener('dblclick', () => { S.prefs.col = DEFAULT_PREFS.col; applyPrefs(); savePrefs(); });
    });
    const r = $('#sideResizer');
    r.addEventListener('pointerdown', e => {
      if (e.button !== 0) return;
      e.preventDefault();
      const startW = $('#sidebar').getBoundingClientRect().width;
      dragX(r, e, 'resizing-side', dx => {
        S.prefs.sideW = Math.max(SIDE_MIN, Math.min(SIDE_MAX, Math.round(startW + dx)));
        document.documentElement.style.setProperty('--side-w', S.prefs.sideW + 'px');
      }, () => savePrefs());
    });
    r.addEventListener('dblclick', () => { S.prefs.sideW = DEFAULT_PREFS.sideW; applyPrefs(); savePrefs(); });
    // Si algo intenta correr la vista entera hacia un costado, vuelve a su lugar.
    window.addEventListener('scroll', () => { if (window.scrollX || window.scrollY) window.scrollTo(0, 0); });
    for (const el of [document.documentElement, document.body, $('#workspace'), $('#main')]) {
      el.addEventListener('scroll', () => { if (el.scrollLeft || el.scrollTop) { el.scrollLeft = 0; el.scrollTop = 0; } });
    }
  }

  /* ---------- Eventos ---------- */
  function bind() {
    bindColumnHandles();
    $('#btnOpen').addEventListener('click', pickFolder);
    $('#btnNew').addEventListener('click', () => (supportsFSA() ? pickFolder() : EN.ui.newBrowserProject && EN.ui.newBrowserProject()));
    $('#btnDemo').addEventListener('click', () => openDemo().catch(e => startError(e.message)));
    $('#btnClose').addEventListener('click', closeProject);
    $('#btnSettings').addEventListener('click', settingsPanel);
    $('#btnHelp').addEventListener('click', helpPanel);
    $('#btnTrash').addEventListener('click', trashPanel);
    $('#btnVersions').addEventListener('click', () => EN.ui.openVersions && EN.ui.openVersions('obra', 'obra'));
    $('#btnBlockVersions').addEventListener('click', () => S.current && EN.ui.openVersions && EN.ui.openVersions('bloque', S.current));
    $('#btnExport').addEventListener('click', () => EN.ui.openExport && EN.ui.openExport());
    $('#btnRead').addEventListener('click', () => EN.ui.reader && EN.ui.reader.open());
    $('#btnSidebar').addEventListener('click', () => setSidebar(!sidebarShown()));
    $('#btnAddChapter').addEventListener('click', () => actions.addChapter());
    $('#btnAddBlock').addEventListener('click', () => actions.addBlock(S.current));
    $('#btnCollapseAll').addEventListener('click', () => {
      const all = P().chapters.map(c => c.id);
      if (all.every(id => S.collapsed.has(id))) S.collapsed.clear(); else all.forEach(id => S.collapsed.add(id));
      renderOutline();
    });
    $('#btnPrev').addEventListener('click', () => stepBlock(-1));
    $('#btnNext').addEventListener('click', () => stepBlock(1));
    $$('.views button').forEach(b => b.addEventListener('click', () => setView(b.dataset.view)));

    $('#projTitle').addEventListener('input', e => { P().title = e.target.value; S.saver.markProject(); document.title = (e.target.value || 'Novela') + ' · Tesela'; scheduleCompiled(); });
    $('#blockTitle').addEventListener('input', e => { const b = P().blocks[S.current]; if (!b) return; b.title = e.target.value; S.saver.markProject(); updateLabel(S.current); scheduleCompiled(); changedHook(); });
    $('#blockWhen').addEventListener('input', e => { const b = P().blocks[S.current]; if (!b) return; b.story = Object.assign({ order: null }, b.story, { when: e.target.value }); S.saver.markProject(); changedHook(); });
    $('#brandHome').addEventListener('click', () => closeProject());
    $('#blockTitle').addEventListener('keydown', e => { if (e.key === 'Enter' && S.editor) { e.preventDefault(); S.editor.commands.focus('start'); } });
    $('#blockLang').addEventListener('change', e => {
      const b = P().blocks[S.current]; if (!b) return;
      b.lang = e.target.value; S.saver.markProject();
      if (S.editor) {
        const dom = S.editor.view.dom; dom.setAttribute('lang', b.lang);
        if (S.prefs.spellcheck) { dom.setAttribute('spellcheck', 'false'); setTimeout(() => dom.setAttribute('spellcheck', 'true'), 30); }
      }
      $('#blockNotes').lang = b.lang;
      renderOutline(); scheduleCompiled();
      for (const fn of hooks.lang) { try { fn(b.lang); } catch (err) { console.warn(err); } }
    });
    $('#blockStatus').addEventListener('change', e => { if (S.current) setBlockStatus(S.current, e.target.value); });
    $('#statusFilter').addEventListener('change', e => { S.statusFilter = e.target.value; applyStatusFilter(); });
    $('#btnStatusSummary').addEventListener('click', statusPanel);
    $('#blockNotes').addEventListener('input', e => { const b = P().blocks[S.current]; if (!b) return; b.notes = e.target.value; S.saver.markProject(); });

    // Barra de formato: mousedown sin perder el foco del texto
    $$('#toolbar button').forEach(b => {
      b.addEventListener('mousedown', e => e.preventDefault());
      b.addEventListener('click', () => runCmd(b.dataset.cmd));
    });
    $('#tbStyle').addEventListener('change', e => {
      const v = e.target.value; const ed = S.editor; if (!ed) return;
      if (v === 'p') ed.chain().focus().setParagraph().run();
      else ed.chain().focus().setHeading({ level: +v }).run();
    });

    // Índice: clics, doble clic, arrastre sobre capítulos contraídos
    const outline = $('#outline');
    outline.addEventListener('click', e => {
      const act = e.target.closest('[data-act]');
      const chEl = e.target.closest('.chapter'); const liEl = e.target.closest('.block');
      if (act) {
        e.stopPropagation();
        const a = act.dataset.act;
        if (a === 'toggle' && chEl) { const id = chEl.dataset.id; if (S.collapsed.has(id)) S.collapsed.delete(id); else S.collapsed.add(id); chEl.classList.toggle('collapsed'); }
        else if (a === 'add-block' && chEl) actions.addBlock(null, chEl.dataset.id);
        else if (a === 'rename-chapter' && chEl) renameChapterUI(chEl.dataset.id);
        else if (a === 'versions-chapter' && chEl && EN.ui.openVersions) EN.ui.openVersions('capitulo', chEl.dataset.id);
        else if (a === 'delete-chapter' && chEl) actions.deleteChapter(chEl.dataset.id);
        else if (a === 'rename-block' && liEl) renameBlockUI(liEl.dataset.id);
        else if (a === 'delete-block' && liEl) actions.deleteBlock(liEl.dataset.id);
        else if (a === 'status' && liEl) {
          const b = P().blocks[liEl.dataset.id]; const keys = ['', ...STATUSES.map(x => x[0])];
          setBlockStatus(liEl.dataset.id, keys[(keys.indexOf(b.status || '') + 1) % keys.length]);
        }
        return;
      }
      if (liEl && !e.target.closest('input')) {
        selectBlock(liEl.dataset.id);
        // En ventanas angostas el índice flota sobre la hoja: se oculta al elegir un bloque.
        if (isNarrow() && sidebarShown()) setSidebar(false);
      }
    });
    outline.addEventListener('dblclick', e => {
      if (e.target.closest('input, button')) return;
      const ct = e.target.closest('.ch-title'); if (ct) { renameChapterUI(ct.dataset.chtitle); return; }
      const bt = e.target.closest('.b-title'); if (bt) renameBlockUI(bt.dataset.label);
    });
    outline.addEventListener('dragover', e => {
      if (!S.dragging) return;
      const head = e.target.closest('.chapter.collapsed > .ch-head');
      if (head === S.expandHead) return;
      clearTimeout(S.expandTimer); S.expandHead = head;
      if (head) S.expandTimer = setTimeout(() => { const ch = head.parentElement; ch.classList.remove('collapsed'); S.collapsed.delete(ch.dataset.id); }, 550);
    });

    $('#compiled').addEventListener('dblclick', onCompiledDblClick);

    $('#modalBack').addEventListener('mousedown', e => { if (e.target === $('#modalBack')) closeModal(); });

    document.addEventListener('keydown', e => {
      if (S.modalClose) { if (e.key === 'Escape') { e.preventDefault(); closeModal(); } return; }
      if (!S.project) return;
      const alt = e.altKey && !e.ctrlKey && !e.metaKey; // sin AltGr
      const ctrl = (e.ctrlKey || e.metaKey) && !e.altKey;
      if (ctrl && !e.shiftKey && e.code === 'KeyS') { e.preventDefault(); flushAll(); return; }
      if (ctrl && !e.shiftKey && e.code === 'KeyK' && S.editor && S.editor.isFocused) { e.preventDefault(); linkDialog(); return; }
      if (e.key === 'F1') { e.preventDefault(); helpPanel(); return; }
      if (!alt) return;
      if (e.code === 'KeyN') { e.preventDefault(); if (e.shiftKey) actions.addChapter(); else actions.addBlock(S.current); }
      else if (e.code === 'Digit1') { e.preventDefault(); setView('editor'); }
      else if (e.code === 'Digit2') { e.preventDefault(); setView('split'); }
      else if (e.code === 'Digit3') { e.preventDefault(); setView('compiled'); }
      else if (e.code === 'Digit4') { e.preventDefault(); setView('mapa'); }
      else if (e.code === 'Digit5') { e.preventDefault(); setView('tiempo'); }
      else if (e.code === 'KeyV') { e.preventDefault(); if (EN.ui.openVersions) EN.ui.openVersions(S.current ? 'bloque' : 'obra', S.current || 'obra'); }
      else if (e.code === 'KeyE') { e.preventDefault(); if (EN.ui.openExport) EN.ui.openExport(); }
      else if (e.code === 'KeyB') { e.preventDefault(); setSidebar(!sidebarShown()); }
      else if (e.key === 'ArrowUp') { e.preventDefault(); if (e.shiftKey) actions.nudge(-1); else stepBlock(-1); }
      else if (e.key === 'ArrowDown') { e.preventDefault(); if (e.shiftKey) actions.nudge(1); else stepBlock(1); }
    }, true);

    window.addEventListener('beforeunload', e => {
      if (!S.saver || S.memory) return;
      syncEditorNow();
      if (S.saver.isDirty() || S.saver.inFlight) { S.saver.flush(); e.preventDefault(); e.returnValue = ''; }
    });
    document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'hidden' && S.saver && !S.memory) flushAll(); });
  }

  // Interfaz para pruebas automáticas y para los hitos siguientes.
  EN.ui = {
    S, hooks, P, textOf, $, $$, updateProjectsEmpty: () => updateProjectsEmpty(), openModal, closeModal, confirmModal, alertModal, toast, showBanner, hideBanner,
    syncEditorNow, destroyEditor, selectBlock, structureChanged, recountAll, updateTotals, renderCompiled, setView, currentResolver,
    plural, flushAll, applyPrefs, savePrefs, totalWords, FONTS, createEditorFor, editorExtensions,
    drawers: {}, isNarrow, sidebarShown, setSidebar, openingDrawer(name) { for (const [k, f] of Object.entries(EN.ui.drawers)) if (k !== name) { try { f(); } catch (_) {} } },
    renderOutline, updateCountsFor, updateLabel, scheduleCompiled, changedHook, STATUSES, statusName, setBlockStatus, statusSummary, statusPanel, applyStatusFilter, actions
  };
  EN.app = { supportsFSA, enterWorkspace, initStart, S, actions, chPx, touchRecent, renderStart, openStore, openDemo, selectBlock, setView, renderCompiled, syncEditorNow, flushAll, onCompiledDblClick, closeProject, applyPrefs, settingsPanel, helpPanel, trashPanel, runCmd };

  // Tesela no se deja usar dentro de otra página (evita que un sitio la incruste y engañe clics).
  if (window.top !== window.self) {
    document.body.innerHTML = '<p style="font:16px system-ui;padding:24px">Por seguridad, Tesela solo funciona en su propia pestaña. <a href="' + location.href.replace(/"/g, '%22') + '" target="_blank" rel="noopener">Abrir Tesela</a></p>';
    throw new Error('Tesela incrustada en otra página: detenida.');
  }
  bind();
  initStart();
})();
