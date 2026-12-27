/* ===================================================================
 * Tesela — panel de diccionario y sinónimos (offline)
 * Shift+F7 o Alt+S, botón del libro o Ctrl+clic derecho sobre una palabra. Sigue el idioma del bloque.
 * Clic en un sinónimo: reemplaza la palabra (conserva mayúsculas y formato).
 * =================================================================== */
(function () {
  'use strict';
  const EN = window.EN, U = EN.ui;
  const { escapeHTML } = EN.util;
  const S = U.S, $ = U.$, $$ = U.$$;
  const D = EN.Dict;

  /* ---------- Datos ----------
   * Los diccionarios van en dos archivos aparte (tesela-dic-es.json.gz y tesela-dic-en.json.gz):
   * se eligen una vez y quedan guardados en el navegador (IndexedDB), sin internet. */
  const bytes = {};
  // .json.gz, o el JSON ya descomprimido (algunos servidores lo descomprimen al bajarlo)
  function decode(u8) { const gz = u8[0] === 0x1f && u8[1] === 0x8b; return JSON.parse(window.ENLib.strFromU8(gz ? window.ENLib.gunzipSync(u8) : u8)); }
  D.setLoader(lang => bytes[lang] ? decode(bytes[lang]) : null);
  const DB = {
    open() {
      return new Promise((res, rej) => {
        if (!window.indexedDB) return rej(new Error('Sin IndexedDB'));
        const rq = indexedDB.open('tesela-diccionarios', 1);
        rq.onupgradeneeded = () => rq.result.createObjectStore('dic');
        rq.onsuccess = () => res(rq.result); rq.onerror = () => rej(rq.error);
      });
    },
    async get(k) { const db = await this.open(); return new Promise((res, rej) => { const rq = db.transaction('dic').objectStore('dic').get(k); rq.onsuccess = () => res(rq.result); rq.onerror = () => rej(rq.error); }); },
    async put(k, v) { const db = await this.open(); return new Promise((res, rej) => { const tx = db.transaction('dic', 'readwrite'); tx.objectStore('dic').put(v, k); tx.oncomplete = () => res(); tx.onerror = () => rej(tx.error); }); }
  };
  const ready = (async () => {
    for (const l of ['es', 'en']) { try { const v = await DB.get(l); if (v && v.bytes) bytes[l] = new Uint8Array(v.bytes); } catch (_) {} }
  })();
  // Instala un diccionario desde sus bytes (.json.gz). Devuelve el idioma o lanza error.
  async function installBytes(u8) {
    let obj;
    try { obj = decode(u8); } catch (_) { throw new Error('no es un diccionario de Tesela (.json.gz)'); }
    if (!obj || obj.format !== 'tesela-dic' || !/^(es|en)$/.test(obj.lang)) throw new Error('no es un diccionario de Tesela');
    bytes[obj.lang] = u8; D.set(obj.lang, obj);
    try { await DB.put(obj.lang, { bytes: u8, words: Object.keys(obj.words).length, at: new Date().toISOString() }); } catch (_) { /* sin IndexedDB: queda para esta sesión */ }
    return obj.lang;
  }
  async function installFiles(files) {
    const done = [], bad = [];
    for (const f of Array.from(files || [])) {
      try { done.push(await installBytes(new Uint8Array(await f.arrayBuffer()))); } catch (e) { bad.push(f.name + ': ' + e.message); }
    }
    if (done.length) U.toast('Diccionario instalado: ' + done.map(l => l === 'es' ? 'español' : 'inglés').join(' y '));
    if (bad.length) U.alertModal('No se pudo instalar', bad.map(escapeHTML).join('<br>'));
    if (st.open) show(($('#dictQ') && $('#dictQ').value.trim()) || (st.target && st.target.text) || '');
    return done;
  }
  // Busca los diccionarios en una carpeta (la de Tesela) y en sus subcarpetas directas
  async function installFolder(dir) {
    const found = [];
    const look = async (d, depth) => {
      for await (const [name, h] of d.entries()) {
        if (h.kind === 'file' && /^tesela-dic-(es|en)\b.*\.gz$/i.test(name)) found.push(await h.getFile());
        else if (h.kind === 'directory' && depth < 1 && !name.startsWith('.')) await look(h, depth + 1);
      }
    };
    await look(dir, 0);
    if (!found.length) { U.alertModal('No encontré los diccionarios', 'En «' + escapeHTML(dir.name) + '» no hay archivos tesela-dic-es.json.gz ni tesela-dic-en.json.gz. Elegí la carpeta donde descargaste Tesela.'); return []; }
    return installFiles(found);
  }
  // Servida desde la web (GitHub Pages): baja los diccionarios de la carpeta dic/ del mismo sitio
  async function fetchFromSite(btn) {
    const miss = ['es', 'en'].filter(l => !D.has(l));
    if (btn) { btn.disabled = true; btn.textContent = 'Descargando…'; }
    const done = [], bad = [];
    for (const l of miss) {
      try {
        const r = await fetch('dic/tesela-dic-' + l + '.json.gz', { cache: 'force-cache' });
        if (!r.ok) throw new Error('HTTP ' + r.status);
        done.push(await installBytes(new Uint8Array(await r.arrayBuffer())));
      } catch (e) { bad.push(l + ': ' + e.message); }
    }
    if (done.length) U.toast('Diccionario instalado: ' + done.map(l => l === 'es' ? 'español' : 'inglés').join(' y '));
    if (bad.length) U.alertModal('No se pudo descargar', 'Sin conexión o el sitio no tiene la carpeta dic/. Podés elegir los archivos a mano.<br>' + bad.map(escapeHTML).join('<br>'));
    if (st.open) show(($('#dictQ') && $('#dictQ').value.trim()) || (st.target && st.target.text) || '');
    return done;
  }
  async function pickFolder() {
    try { const d = await window.showDirectoryPicker({ id: 'tesela-app', mode: 'read' }); return await installFolder(d); }
    catch (e) { if (e && e.name !== 'AbortError') U.alertModal('No se pudo abrir la carpeta', escapeHTML(e.message)); return []; }
  }
  function missingHTML() {
    const miss = ['es', 'en'].filter(l => !D.has(l));
    return '<div class="dict-install"><p>Falta instalar ' + miss.map(l => '<b>tesela-dic-' + l + '.json.gz</b>').join(' y ') +
      '. Están en la carpeta «Tesela» de tu Drive, junto a la app. Se cargan una sola vez: quedan guardados en este navegador y funcionan sin internet.</p>' +
      (/^https?:$/.test(location.protocol) ? '<button class="primary dict-web">Descargar del sitio (' + (miss.length === 2 ? '8' : miss[0] === 'es' ? '2,8' : '5,4') + ' MB)</button> ' : '') +
      (window.showDirectoryPicker ? '<button class="' + (/^https?:$/.test(location.protocol) ? '' : 'primary ') + 'dict-folder">Elegir la carpeta de Tesela…</button> ' : '') +
      '<button class="dict-pick' + (window.showDirectoryPicker ? '' : ' primary') + '">' + (window.showDirectoryPicker ? 'o los archivos' : 'Elegir archivos…') + '</button><input class="dict-file" type="file" accept=".gz,application/gzip,application/x-gzip,application/octet-stream" multiple hidden></div>';
  }

  const WORD_CH = /[\p{L}\p{M}'’-]/u;
  const st = { open: false, lang: 'es', target: null, res: null, timer: null };
  const panel = () => $('#dictPanel');

  /* ---------- Palabra bajo el cursor ---------- */
  function wordAt(editor) {
    if (!editor) return null;
    const { state } = editor;
    const sel = state.selection;
    if (!sel.empty) {
      const text = state.doc.textBetween(sel.from, sel.to, ' ');
      if (text.trim() && text.length < 60 && !/\n/.test(text)) {
        const lead = text.length - text.trimStart().length, trail = text.length - text.trimEnd().length;
        return { from: sel.from + lead, to: sel.to - trail, text: text.trim() };
      }
    }
    const $p = sel.$head;
    const parent = $p.parent;
    if (!parent.isTextblock) return null;
    const txt = parent.textBetween(0, parent.content.size, '\u0000', '\u0000');
    let a = $p.parentOffset, b = $p.parentOffset;
    while (a > 0 && WORD_CH.test(txt[a - 1])) a--;
    while (b < txt.length && WORD_CH.test(txt[b])) b++;
    // sin apóstrofos ni guiones en los bordes
    while (a < b && /['’-]/.test(txt[a])) a++;
    while (b > a && /['’-]/.test(txt[b - 1])) b--;
    if (a === b) return null;
    const start = $p.start();
    return { from: start + a, to: start + b, text: txt.slice(a, b) };
  }
  function matchCase(orig, rep) {
    if (orig.length > 1 && orig === orig.toUpperCase() && orig !== orig.toLowerCase()) return rep.toUpperCase();
    if (orig[0] && orig[0] !== orig[0].toLowerCase()) return rep[0].toUpperCase() + rep.slice(1);
    return rep;
  }
  function blockLang() {
    const b = S.current && U.P() && U.P().blocks[S.current];
    const l = (b && b.lang) || 'es';
    return l === 'en' ? 'en' : 'es';
  }

  /* ---------- Panel ---------- */
  async function open(word) {
    await ready;
    U.openingDrawer('dict');
    st.open = true;
    panel().hidden = false;
    panel().style.top = ($('#toolbar').offsetHeight || 41) + 'px';
    $('#editorPane').classList.add('dict-open');
    $('#tbDict').classList.add('on');
    st.lang = blockLang();
    if (word) { st.target = null; show(word); }
    else refreshFromCursor(true);
  }
  function close() {
    if (!st.open) return;
    st.open = false; st.target = null;
    panel().hidden = true;
    $('#editorPane').classList.remove('dict-open');
    const b = $('#tbDict'); if (b) b.classList.remove('on');
    if (S.editor) S.editor.commands.focus();
  }
  function toggle() { st.open ? close() : open(); }
  function refreshFromCursor(force) {
    const w = wordAt(S.editor);
    if (!w) { if (force) { st.target = null; show(''); } return; }
    if (!force && st.target && st.target.text === w.text && st.target.from === w.from) return;
    st.target = w;
    st.lang = blockLang();
    show(w.text);
  }
  function chip(w) { return '<button class="dict-syn" data-w="' + escapeHTML(w) + '" title="Clic: reemplazar · Clic derecho: buscar esta palabra">' + escapeHTML(w) + '</button>'; }
  function show(word) {
    const box = panel();
    const res = word ? D.lookup(st.lang, word) : null;
    st.res = res;
    const langBtns = ['es', 'en'].map(l => '<button data-lang="' + l + '" class="' + (st.lang === l ? 'on' : '') + '">' + l.toUpperCase() + '</button>').join('');
    let body = '';
    if (!word) body = '<p class="dict-empty">Poné el cursor sobre una palabra o escribila arriba.</p>';
    else if (res && !res.available) body = '';
    else if (!res.lemma) body = '<p class="dict-empty">No encontré «' + escapeHTML(word) + '». Probá con la forma base (infinitivo, singular).</p>';
    else {
      const syn = [];
      if (res.groups.length) res.groups.forEach(g => syn.push('<div class="dict-group">' + g.filter(x => x.toLowerCase() !== res.lemma).map(chip).join('') + '</div>'));
      else {
        const all = D.synonyms(res).slice(0, 40);
        if (all.length) syn.push('<div class="dict-group">' + all.map(chip).join('') + '</div>');
      }
      body += '<h4>Sinónimos</h4>' + (syn.length ? syn.join('') : '<p class="dict-empty">Sin sinónimos registrados.</p>');
      if (res.senses.length) {
        body += '<h4>Significados' + (st.lang === 'es' ? ' <span class="dict-note">(glosa de WordNet, en inglés)</span>' : '') + '</h4><ol class="dict-senses">' +
          res.senses.slice(0, 30).map(s => '<li><span class="dict-pos">' + escapeHTML(s.pos) + '</span> ' + escapeHTML(s.def) +
            (s.examples.length ? '<div class="dict-ex">' + s.examples.slice(0, 2).map(x => '«' + escapeHTML(x) + '»').join(' · ') + '</div>' : '') +
            (s.syns.length ? '<div class="dict-group small">' + s.syns.slice(0, 12).map(chip).join('') + '</div>' : '') + '</li>').join('') + '</ol>';
      }
    }
    const inf = D.info(st.lang);
    box.innerHTML = '<div class="dict-head"><input id="dictQ" type="search" placeholder="Buscar palabra" value="' + escapeHTML(word || '') + '" spellcheck="false">' +
      '<span class="dict-langs">' + langBtns + '</span><button class="dict-x" title="Cerrar (Esc)">×</button></div>' +
      (res && res.lemma && res.lemma !== word.toLowerCase() ? '<div class="dict-lemma">Forma base: <b>' + escapeHTML(res.lemma) + '</b></div>' : '') +
      (st.target ? '<div class="dict-target">Clic en un sinónimo para reemplazar «' + escapeHTML(st.target.text) + '»</div>' : '') +
      '<div class="dict-body">' + (D.has(st.lang) ? '' : missingHTML()) + body + '</div>' +
      (inf ? '<div class="dict-src">' + escapeHTML(inf.license) + '</div>' : '');
    $('#dictQ', box).addEventListener('keydown', ev => {
      if (ev.key === 'Enter') { ev.preventDefault(); st.target = null; show(ev.target.value.trim()); setTimeout(() => { const q = $('#dictQ'); q.focus(); q.select(); }, 0); }
      else if (ev.key === 'Escape') { ev.preventDefault(); close(); }
    });
    $$('.dict-langs button', box).forEach(b => b.addEventListener('click', () => { st.lang = b.dataset.lang; show($('#dictQ', box).value.trim()); }));
    $('.dict-x', box).addEventListener('click', close);
    const pick = $('.dict-pick', box);
    if (pick) { const fi = $('.dict-file', box); pick.addEventListener('click', () => fi.click()); fi.addEventListener('change', () => installFiles(fi.files)); }
    const fold = $('.dict-folder', box); if (fold) fold.addEventListener('click', pickFolder);
    const web = $('.dict-web', box); if (web) web.addEventListener('click', () => fetchFromSite(web));
    $$('.dict-syn', box).forEach(b => {
      b.addEventListener('click', () => replaceWith(b.dataset.w));
      b.addEventListener('contextmenu', ev => { ev.preventDefault(); st.target = null; show(b.dataset.w); });
    });
  }
  function replaceWith(w) {
    const e = S.editor, t = st.target;
    if (!e || !t) { st.target = null; show(w); return; }
    // ¿sigue ahí la palabra?
    if (e.state.doc.textBetween(t.from, t.to, ' ') !== t.text) { refreshFromCursor(true); U.toast('El texto cambió; volví a buscar la palabra.'); return; }
    const text = matchCase(t.text, w);
    const tr = e.state.tr.insertText(text, t.from, t.to);
    e.view.dispatch(tr);
    st.target = { from: t.from, to: t.from + text.length, text };
    const tgt = panel().querySelector('.dict-target');
    if (tgt) tgt.textContent = 'Clic en un sinónimo para reemplazar «' + text + '»';
    e.commands.setTextSelection(t.from + text.length);
  }

  // Sigue el cursor (sin molestar mientras se escribe)
  U.hooks.selection.push(({ transaction }) => {
    if (!st.open || (transaction && transaction.docChanged)) return;
    clearTimeout(st.timer);
    st.timer = setTimeout(() => refreshFromCursor(false), 250);
  });
  U.hooks.leaveBlock.push(() => { if (st.open) { st.target = null; } });

  function bind() {
    const btn = $('#tbDict');
    if (btn) btn.addEventListener('mousedown', ev => { ev.preventDefault(); toggle(); });
    $('#editorMount').addEventListener('contextmenu', ev => {
      if (!ev.ctrlKey || !S.editor) return; // clic derecho normal: menú del corrector del navegador
      ev.preventDefault();
      const pos = S.editor.view.posAtCoords({ left: ev.clientX, top: ev.clientY });
      if (pos) S.editor.commands.setTextSelection(pos.pos);
      open();
    });
    document.addEventListener('keydown', e => {
      if (!S.project || S.modalClose) return;
      if ((e.altKey && !e.ctrlKey && !e.metaKey && !e.shiftKey && e.code === 'KeyS') || (e.key === 'F7' && e.shiftKey && !e.ctrlKey && !e.altKey)) { e.preventDefault(); if (st.open && S.editor && S.editor.isFocused) refreshFromCursor(true); else toggle(); }
      else if (e.key === 'Escape' && st.open && panel().contains(document.activeElement)) { e.preventDefault(); close(); }
    }, true);
  }
  bind();
  U.drawers.dict = () => close();
  EN.ui.dict = { ready, installBytes, installFiles, installFolder, pickFolder, fetchFromSite, open, close, toggle, wordAt, matchCase, replaceWith, state: st, refreshFromCursor };
})();
