/* ===================================================================
 * Tesela — buscar y reemplazar en toda la obra (Ctrl+F, Ctrl+H)
 * Busca en el texto de los bloques (Markdown). Opciones: mayúsculas, palabra completa, ignorar tildes,
 * alcance obra/capítulo/bloque. Reemplazar uno o todos; antes de «todos», vista previa y versión de cada bloque.
 * =================================================================== */
(function () {
  'use strict';
  const EN = window.EN, U = EN.ui;
  const { Model } = EN;
  const { escapeHTML, fmtNum } = EN.util;
  const S = U.S, $ = U.$, $$ = U.$$;

  const ACC = { a: 'aáàäâã', e: 'eéèëê', i: 'iíìïî', o: 'oóòöôõ', u: 'uúùüû', c: 'cç' };
  function prefs() {
    if (!S.prefs.search) S.prefs.search = { caseSens: false, whole: false, accents: true, scope: 'obra' };
    return S.prefs.search;
  }
  const st = { open: false, results: [], cur: -1, showReplace: false, timer: null };
  const panel = () => $('#searchPanel');

  /* ---------- Expresión ---------- */
  function buildRegex(q, o) {
    if (!q) return null;
    let src = '';
    for (const ch of q) {
      const base = ch.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
      if (o.accents && ACC[base]) {
        const set = ACC[base] + (o.caseSens ? '' : ACC[base].toUpperCase());
        src += o.caseSens ? '[' + (ch === ch.toUpperCase() && ch !== ch.toLowerCase() ? ACC[base].toUpperCase() : ACC[base]) + ']' : '[' + set + ']';
      } else src += ch.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    }
    if (o.whole) src = '(?<![\\p{L}\\p{N}_])' + src + '(?![\\p{L}\\p{N}_])';
    return new RegExp(src, 'gu' + (o.caseSens ? '' : 'i'));
  }
  function scopeBlocks(o) {
    const P = U.P();
    if (o.scope === 'bloque' && S.current) return [S.current];
    if (o.scope === 'capitulo' && S.current) { const ch = Model.chapterOf(P, S.current); if (ch) return ch.blocks.slice(); }
    return Model.orderedBlockIds(P);
  }
  function find(q, o) {
    U.syncEditorNow();
    const re = buildRegex(q, o); if (!re) return [];
    const out = [];
    for (const id of scopeBlocks(o)) {
      const text = U.textOf(id); re.lastIndex = 0; let m, k = 0;
      while ((m = re.exec(text))) {
        if (!m[0].length) { re.lastIndex++; continue; }
        out.push({ id, from: m.index, to: m.index + m[0].length, text: m[0], k: k++ });
      }
    }
    return out;
  }
  function adaptCase(found, rep, o) {
    if (o.caseSens || !rep) return rep;
    if (found.length > 1 && found === found.toUpperCase() && found !== found.toLowerCase()) return rep.toUpperCase();
    if (found[0] !== found[0].toLowerCase() && rep[0] === rep[0].toLowerCase()) return rep[0].toUpperCase() + rep.slice(1);
    return rep;
  }
  // Reemplaza en el texto de un bloque una lista de coincidencias (de atrás para adelante)
  function applyToBlock(id, matches, rep, o) {
    let text = U.textOf(id);
    const ms = matches.slice().sort((a, b) => b.from - a.from);
    for (const m of ms) {
      if (text.slice(m.from, m.to) !== m.text) continue; // el texto cambió: se saltea
      text = text.slice(0, m.from) + adaptCase(m.text, rep, o) + text.slice(m.to);
    }
    setBlockText(id, text);
  }
  function setBlockText(id, text) {
    if (text === U.textOf(id)) return;
    S.texts.set(id, text);
    S.edited.add(id);
    S.saver.markBlock(id);
    U.updateCountsFor(id); U.updateLabel(id);
    if (S.editor && S.editorBlock === id) {
      S.loadingEditor = true;
      S.editor.commands.setContent(text, { emitUpdate: false }); // queda en el historial: Ctrl+Z lo deshace
      S.loadingEditor = false;
    }
    U.scheduleCompiled(); U.changedHook();
  }

  /* ---------- Contexto ---------- */
  function plainish(s) { return s.replace(/\[\[([^\]|]+)\|([^\]]+)\]\]/g, '$2').replace(/\[\[([^\]]+)\]\]/g, '$1').replace(/(\*\*|__|~~|\*|_)/g, '').replace(/^#+\s+|^>\s+/gm, '').replace(/\n+/g, ' '); }
  function snippet(r) {
    const text = U.textOf(r.id);
    const a = Math.max(0, r.from - 45), b = Math.min(text.length, r.to + 45);
    const pre = plainish(text.slice(a, r.from)), mid = text.slice(r.from, r.to), post = plainish(text.slice(r.to, b));
    return (a > 0 ? '…' : '') + escapeHTML(pre) + '<mark>' + escapeHTML(mid) + '</mark>' + escapeHTML(post) + (b < text.length ? '…' : '');
  }

  /* ---------- Panel ---------- */
  function open(withReplace) {
    const was = st.open;
    U.openingDrawer('search');
    st.open = true;
    if (!was) st.results = [];
    if (withReplace) st.showReplace = true;
    const p = panel(); p.hidden = false; p.style.top = ($('#toolbar').offsetHeight || 41) + 'px';
    $('#editorPane').classList.add('dict-open');
    $('#btnSearch').classList.add('on');
    if (!p.firstChild) render();
    $('#srRepRow').hidden = !st.showReplace;
    // texto seleccionado en el editor como búsqueda inicial
    if (S.editor && !S.editor.state.selection.empty) {
      const t = S.editor.state.doc.textBetween(S.editor.state.selection.from, S.editor.state.selection.to, ' ');
      if (t && t.length < 80 && !/\n/.test(t)) $('#srQ').value = t;
    }
    const q = $('#srQ'); q.focus(); q.select();
    run(st.results.length > 0);
  }
  function close() {
    if (!st.open) return;
    st.open = false; panel().hidden = true;
    $('#editorPane').classList.remove('dict-open');
    $('#btnSearch').classList.remove('on');
  }
  function render() {
    const o = prefs();
    const chk = (id, on, label, title) => '<label class="sr-opt" title="' + title + '"><input type="checkbox" id="' + id + '"' + (on ? ' checked' : '') + '> ' + label + '</label>';
    panel().innerHTML = '<div class="dict-head"><input id="srQ" type="search" placeholder="Buscar en la obra" spellcheck="false"><button class="dict-x" title="Cerrar (Esc)">×</button></div>' +
      '<div class="sr-row" id="srRepRow"' + (st.showReplace ? '' : ' hidden') + '><input id="srR" type="text" placeholder="Reemplazar por" spellcheck="false"></div>' +
      '<div class="sr-opts">' + chk('srCase', o.caseSens, 'Aa', 'Coincidir mayúsculas y minúsculas') + chk('srWhole', o.whole, 'Palabra completa', 'Solo palabras completas') + chk('srAcc', o.accents, 'Ignorar tildes', '«accion» encuentra «acción»') +
      '<select id="srScope" title="Dónde buscar"><option value="obra">Toda la obra</option><option value="capitulo">Capítulo actual</option><option value="bloque">Bloque actual</option></select></div>' +
      '<div class="sr-actions"><span id="srCount" class="sr-count"></span><span class="spacer"></span><button id="srPrev" title="Anterior (Shift+Enter)">↑</button><button id="srNext" title="Siguiente (Enter)">↓</button>' +
      '<button id="srToggleRep" title="Mostrar reemplazar (Ctrl+H)">Reemplazar…</button></div>' +
      '<div class="sr-actions sr-rep-actions" id="srRepActions"' + (st.showReplace ? '' : ' hidden') + '><button id="srOne">Reemplazar este</button><button id="srAll" class="primary">Reemplazar todos…</button></div>' +
      '<div class="dict-body sr-results" id="srResults"></div>' +
      '<div class="dict-src">Si «Aa» está apagado, el reemplazo copia la mayúscula inicial de lo encontrado. Antes de «Reemplazar todos» se guarda una versión de cada bloque afectado.</div>';
    const p = panel();
    $('#srScope', p).value = o.scope;
    const q = $('#srQ', p);
    q.addEventListener('input', () => { clearTimeout(st.timer); st.timer = setTimeout(run, 180); });
    q.addEventListener('keydown', ev => {
      if (ev.key === 'Enter') { ev.preventDefault(); step(ev.shiftKey ? -1 : 1); }
      else if (ev.key === 'Escape') { ev.preventDefault(); close(); if (S.editor) S.editor.commands.focus(); }
    });
    $('#srR', p).addEventListener('keydown', ev => { if (ev.key === 'Enter') { ev.preventDefault(); replaceOne(); } else if (ev.key === 'Escape') { ev.preventDefault(); close(); } });
    $('#srCase', p).addEventListener('change', e => { o.caseSens = e.target.checked; U.savePrefs(); run(); });
    $('#srWhole', p).addEventListener('change', e => { o.whole = e.target.checked; U.savePrefs(); run(); });
    $('#srAcc', p).addEventListener('change', e => { o.accents = e.target.checked; U.savePrefs(); run(); });
    $('#srScope', p).addEventListener('change', e => { o.scope = e.target.value; U.savePrefs(); run(); });
    $('.dict-x', p).addEventListener('click', close);
    $('#srPrev', p).addEventListener('click', () => step(-1));
    $('#srNext', p).addEventListener('click', () => step(1));
    $('#srToggleRep', p).addEventListener('click', () => { st.showReplace = !st.showReplace; $('#srRepRow').hidden = $('#srRepActions').hidden = !st.showReplace; if (st.showReplace) $('#srR').focus(); });
    $('#srOne', p).addEventListener('click', replaceOne);
    $('#srAll', p).addEventListener('click', replaceAllDialog);
    $('#srResults', p).addEventListener('click', ev => { const li = ev.target.closest('[data-i]'); if (li) goTo(+li.dataset.i); });
  }
  function run(keepIndex) {
    if (!st.open || !U.P()) return;
    const q = $('#srQ').value;
    st.results = find(q, prefs());
    if (!keepIndex) st.cur = -1; else st.cur = Math.min(st.cur, st.results.length - 1);
    const box = $('#srResults');
    $('#srCount').textContent = q ? (st.results.length ? fmtNum(st.results.length) + (st.results.length === 1 ? ' coincidencia' : ' coincidencias') + ' en ' + new Set(st.results.map(r => r.id)).size + ' bloques' : 'Sin coincidencias') : '';
    if (!q) { box.innerHTML = '<p class="dict-empty">Escribí lo que buscás. Enter: siguiente · Shift+Enter: anterior.</p>'; return; }
    const P = U.P(); const out = []; let lastCh = null, lastB = null;
    const MAX = 500;
    st.results.slice(0, MAX).forEach((r, i) => {
      const ch = Model.chapterOf(P, r.id);
      if (ch && ch !== lastCh) { out.push('<div class="sr-ch">' + escapeHTML(ch.title || 'Sin título') + '</div>'); lastCh = ch; }
      if (r.id !== lastB) { out.push('<div class="sr-block">' + escapeHTML(Model.blockLabel(P.blocks[r.id], U.textOf(r.id)).text) + '</div>'); lastB = r.id; }
      out.push('<div class="sr-hit' + (i === st.cur ? ' on' : '') + '" data-i="' + i + '">' + snippet(r) + '</div>');
    });
    if (st.results.length > MAX) out.push('<p class="dict-empty">Se muestran las primeras ' + MAX + '.</p>');
    box.innerHTML = out.join('');
  }
  // Selecciona en el editor la coincidencia número k del bloque (mismo patrón sobre el texto del editor)
  function selectInEditor(r) {
    const e = S.editor; if (!e) return;
    const re = buildRegex($('#srQ').value, prefs()); if (!re) return;
    const hits = [];
    e.state.doc.descendants((node, pos) => {
      if (!node.isTextblock) return true;
      const t = node.textBetween(0, node.content.size, '\u0000', '\u0000'); re.lastIndex = 0; let m;
      while ((m = re.exec(t))) { if (!m[0].length) { re.lastIndex++; continue; } hits.push({ from: pos + 1 + m.index, to: pos + 1 + m.index + m[0].length }); }
      return false;
    });
    const h = hits[r.k] || hits.find(x => true);
    if (!h) return;
    e.chain().setTextSelection({ from: h.from, to: h.to }).scrollIntoView().run();
    try { const c = e.view.coordsAtPos(h.from); const sc = $('#editorScroller'); const r0 = sc.getBoundingClientRect(); if (c.top < r0.top + 40 || c.bottom > r0.bottom - 40) sc.scrollTop += c.top - r0.top - r0.height / 3; } catch (_) {}
  }
  function goTo(i) {
    const r = st.results[i]; if (!r) return;
    st.cur = i;
    $$('#srResults .sr-hit').forEach(el => el.classList.toggle('on', +el.dataset.i === i));
    const el = $('#srResults .sr-hit[data-i="' + i + '"]'); if (el && el.scrollIntoView) el.scrollIntoView({ block: 'nearest' });
    if (S.current !== r.id) U.selectBlock(r.id);
    selectInEditor(r);
  }
  function step(dir) {
    if (!st.results.length) return;
    let i = st.cur < 0 ? (dir > 0 ? 0 : st.results.length - 1) : (st.cur + dir + st.results.length) % st.results.length;
    goTo(i);
    $('#srQ').focus();
  }
  function replaceOne() {
    if (!st.results.length) return;
    if (st.cur < 0) { step(1); return; } // primero se muestra cuál
    const r = st.results[st.cur];
    applyToBlock(r.id, [r], $('#srR').value, prefs());
    const keep = st.cur;
    run(true);
    if (st.results.length) { st.cur = -1; goTo(Math.min(keep, st.results.length - 1)); } else st.cur = -1;
  }
  async function replaceAll(q, rep, o, results) {
    results = results || find(q, o);
    const byBlock = new Map();
    results.forEach(r => { if (!byBlock.has(r.id)) byBlock.set(r.id, []); byBlock.get(r.id).push(r); });
    if (U.snapshotBlocks) await U.snapshotBlocks([...byBlock.keys()], 'Antes de reemplazar «' + q.slice(0, 30) + '» por «' + rep.slice(0, 30) + '»');
    for (const [id, ms] of byBlock) applyToBlock(id, ms, rep, o);
    return { count: results.length, blocks: byBlock.size };
  }
  function replaceAllDialog() {
    const q = $('#srQ').value, rep = $('#srR').value, o = prefs();
    const res = find(q, o);
    if (!res.length) { U.toast('No hay coincidencias.'); return; }
    const P = U.P();
    const ids = [...new Set(res.map(r => r.id))];
    const sample = res.slice(0, 40).map(r => {
      const text = U.textOf(r.id); const a = Math.max(0, r.from - 30), b = Math.min(text.length, r.to + 30);
      return '<li><span class="sr-lab">' + escapeHTML(Model.blockLabel(P.blocks[r.id], text).text) + ':</span> …' + escapeHTML(plainish(text.slice(a, r.from))) + '<del>' + escapeHTML(r.text) + '</del><ins>' + escapeHTML(adaptCase(r.text, rep, o)) + '</ins>' + escapeHTML(plainish(text.slice(r.to, b))) + '…</li>';
    }).join('');
    U.openModal('<h2>Reemplazar todos</h2><p>Se van a cambiar <b>' + fmtNum(res.length) + '</b> ' + (res.length === 1 ? 'coincidencia' : 'coincidencias') + ' de «' + escapeHTML(q) + '» por «' + escapeHTML(rep) + '» en ' + ids.length + (ids.length === 1 ? ' bloque' : ' bloques') + '. Antes se guarda una versión de cada uno (Versiones → «Antes de reemplazar»).</p>' +
      '<ul class="sr-preview">' + sample + '</ul>' + (res.length > 40 ? '<p class="hint">… y ' + fmtNum(res.length - 40) + ' más.</p>' : '') +
      '<div class="modal-actions"><button data-close="cancel">Cancelar</button><button class="primary" id="srGo">Reemplazar ' + fmtNum(res.length) + '</button></div>', (box, closeM) => {
      $('#srGo', box).addEventListener('click', async () => {
        closeM(true);
        const r = await replaceAll(q, rep, o, res);
        U.toast(fmtNum(r.count) + ' reemplazos en ' + r.blocks + (r.blocks === 1 ? ' bloque' : ' bloques') + '. Las versiones anteriores quedaron guardadas.');
        run();
      });
    });
  }

  function bind() {
    $('#btnSearch').addEventListener('click', () => (st.open ? close() : open(false)));
    document.addEventListener('keydown', e => {
      if (!S.project || S.modalClose) return;
      const ctrl = (e.ctrlKey || e.metaKey) && !e.altKey;
      if (ctrl && !e.shiftKey && e.code === 'KeyF') { e.preventDefault(); e.stopPropagation(); open(false); }
      else if (ctrl && !e.shiftKey && e.code === 'KeyH') { e.preventDefault(); e.stopPropagation(); open(true); if (st.showReplace) setTimeout(() => $('#srR').focus(), 0); }
      else if (e.key === 'F3' && st.open) { e.preventDefault(); step(e.shiftKey ? -1 : 1); }
      else if (e.key === 'Escape' && st.open && panel().contains(document.activeElement)) { e.preventDefault(); close(); }
    }, true);
  }
  bind();
  U.drawers.search = () => close();
  U.hooks.close.push(() => { close(); st.results = []; panel().innerHTML = ''; });
  EN.ui.search = { open, close, find, buildRegex, adaptCase, replaceAll, replaceOne, step, goTo, run, state: st, setBlockText };
})();
