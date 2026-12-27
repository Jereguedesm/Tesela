/* ===================================================================
 * Tesela — revisor tipográfico y de estilo: subrayado discreto en el editor + panel
 * Alt+R abre el panel. Cada tipo se activa o desactiva. Nunca corrige solo.
 * =================================================================== */
(function () {
  'use strict';
  const EN = window.EN, U = EN.ui, R = EN.Review;
  const { Model } = EN;
  const { escapeHTML, fmtNum } = EN.util;
  const S = U.S, $ = U.$, $$ = U.$$;
  const { Extension, Plugin, PluginKey, Decoration, DecorationSet } = window.ENLib;
  const KEY = new PluginKey('teselaReview');

  function prefs() {
    if (!S.prefs.review) S.prefs.review = { on: true, types: {} };
    const t = S.prefs.review.types;
    for (const k of Object.keys(R.TYPES)) if (!(k in t)) t[k] = true;
    return S.prefs.review;
  }

  /* ---------- Listas de frecuencia (embebidas) ---------- */
  const freqCache = {};
  function freq(lang) {
    if (lang in freqCache) return freqCache[lang];
    let set = null;
    try {
      const el = document.getElementById('freq-' + lang);
      const b64 = el && el.textContent.trim();
      if (b64 && !/^\/\*/.test(b64)) {
        const bin = atob(b64); const u8 = new Uint8Array(bin.length);
        for (let i = 0; i < bin.length; i++) u8[i] = bin.charCodeAt(i);
        set = new Set(window.ENLib.strFromU8(window.ENLib.gunzipSync(u8)).split('\n'));
      }
    } catch (e) { console.warn('frecuencias', lang, e); }
    freqCache[lang] = set;
    return set;
  }
  const advCache = new Map();
  function isAdvEn(w) {
    if (!EN.Dict.has('en')) return false;
    if (advCache.has(w)) return advCache.get(w);
    const r = EN.Dict.lookup('en', w);
    const v = !!(r.lemma && r.senses.some(s => s.pos === 'adv.'));
    advCache.set(w, v); return v;
  }
  function langOf(id) { const b = id && U.P() && U.P().blocks[id]; return (b && b.lang) || 'es'; }
  function checkTexts(texts, lang) {
    const o = prefs();
    return R.check(texts, lang, { types: o.types, freq: o.types.rara ? freq(lang === 'en' ? 'en' : lang === 'es' ? 'es' : '') : null, isAdvEn });
  }

  /* ---------- Decoraciones en el editor ---------- */
  function scan(doc) {
    const texts = [], starts = [];
    doc.descendants((node, pos) => {
      if (node.isTextblock) { texts.push(node.textBetween(0, node.content.size, '\n', '\n')); starts.push(pos + 1); return false; }
      return true;
    });
    const issues = prefs().on ? checkTexts(texts, langOf(S.editorBlock)) : [];
    return issues.map(i => Object.assign({}, i, { pfrom: starts[i.p] + i.from, pto: starts[i.p] + i.to })).filter(i => i.pto > i.pfrom);
  }
  function build(doc) {
    const issues = scan(doc);
    st.issues = issues;
    return DecorationSet.create(doc, issues.map(i => Decoration.inline(i.pfrom, i.pto, { class: 'rv rv-' + i.type, title: i.msg })));
  }
  const st = { issues: [], open: false, timer: null, work: null };
  function extension() {
    return Extension.create({
      name: 'teselaReview',
      addProseMirrorPlugins() {
        return [new Plugin({
          key: KEY,
          state: {
            init: (_, state) => build(state.doc),
            apply: (tr, old) => tr.getMeta(KEY) === 'refresh' ? build(tr.doc) : tr.docChanged ? old.map(tr.mapping, tr.doc) : old
          },
          props: { decorations: state => KEY.getState(state) },
          view: () => ({
            update: (view, prev) => {
              if (view.state.doc === prev.doc) return;
              clearTimeout(st.timer);
              st.timer = setTimeout(() => { if (!view.isDestroyed) view.dispatch(view.state.tr.setMeta(KEY, 'refresh')); if (st.open) renderList(); }, 350);
            },
            destroy: () => clearTimeout(st.timer)
          })
        })];
      }
    });
  }
  U.editorExtensions.push(extension);
  function refresh() { if (S.editor && !S.editor.isDestroyed) S.editor.view.dispatch(S.editor.state.tr.setMeta(KEY, 'refresh')); if (st.open) renderList(); }
  U.hooks.lang.push(() => refresh());
  U.hooks.editor.push(() => { if (st.open) setTimeout(renderList, 0); });

  /* ---------- Panel ---------- */
  const panel = () => $('#reviewPanel');
  function open() {
    U.openingDrawer('review');
    st.open = true; const p = panel(); p.hidden = false; p.style.top = ($('#toolbar').offsetHeight || 41) + 'px';
    $('#editorPane').classList.add('dict-open'); $('#tbReview').classList.add('on');
    renderList();
  }
  function close() {
    if (!st.open) return;
    st.open = false; panel().hidden = true;
    $('#editorPane').classList.remove('dict-open'); $('#tbReview').classList.remove('on');
  }
  function renderList() {
    if (!st.open) return;
    const o = prefs();
    const c = R.counts(st.issues);
    const items = st.issues.slice(0, 300).map((i, n) => {
      const doc = S.editor ? S.editor.state.doc : null;
      const word = doc ? doc.textBetween(i.pfrom, i.pto, ' ') : '';
      const ctxA = doc ? doc.textBetween(Math.max(i.pfrom - 25, i.pfrom - (i.from)), i.pfrom, ' ') : '';
      const ctxB = doc ? doc.textBetween(i.pto, Math.min(i.pto + 25, i.pto + 200, doc.content.size), ' ') : '';
      return '<div class="rv-item" data-n="' + n + '"><span class="rv-sw rv-' + i.type + '"></span><div><div class="rv-ctx">…' + escapeHTML(ctxA.slice(-25)) + '<mark>' + escapeHTML(word.replace(/ /g, '·')) + '</mark>' + escapeHTML(ctxB.slice(0, 25)) + '…</div><div class="rv-msg">' + escapeHTML(i.msg) + '</div></div></div>';
    }).join('');
    const lang = langOf(S.editorBlock);
    panel().innerHTML = '<div class="dict-head"><label class="rv-master"><input type="checkbox" id="rvOn"' + (o.on ? ' checked' : '') + '> Revisor activo</label><span class="spacer"></span><button class="dict-x" title="Cerrar (Esc)">×</button></div>' +
      '<div class="rv-types">' + Object.entries(R.TYPES).map(([k, n]) => '<label><input type="checkbox" data-type="' + k + '"' + (o.types[k] ? ' checked' : '') + '><span class="rv-sw rv-' + k + '"></span>' + n + ' <span class="wc">' + (o.on && o.types[k] ? c[k] : '') + '</span></label>').join('') + '</div>' +
      '<div class="dict-body">' + (!S.editor ? '<p class="dict-empty">Elegí un bloque.</p>' : !o.on ? '<p class="dict-empty">El revisor está apagado.</p>' : items || '<p class="dict-empty">Nada para señalar en este bloque.</p>') +
      (st.issues.length > 300 ? '<p class="dict-empty">Se muestran las primeras 300.</p>' : '') +
      '<div class="rv-work"><button id="rvWork">Revisar toda la obra</button><div id="rvWorkRes">' + (st.work || '') + '</div></div></div>' +
      '<div class="dict-src">Reglas para ' + (lang === 'en' ? 'inglés' : lang === 'es' ? 'español' : 'el idioma del bloque') + ' (el del bloque). Señala, no corrige. Frecuencias: FrequencyWords (H. Dave, OpenSubtitles), CC BY-SA 4.0.</div>';
    const p = panel();
    $('#rvOn', p).addEventListener('change', e => { o.on = e.target.checked; U.savePrefs(); refresh(); });
    $$('.rv-types input', p).forEach(cb => cb.addEventListener('change', () => { o.types[cb.dataset.type] = cb.checked; U.savePrefs(); refresh(); }));
    $('.dict-x', p).addEventListener('click', close);
    $$('.rv-item', p).forEach(el => el.addEventListener('click', () => { const i = st.issues[+el.dataset.n]; if (i && S.editor) S.editor.chain().focus().setTextSelection({ from: i.pfrom, to: i.pto }).scrollIntoView().run(); }));
    $('#rvWork', p).addEventListener('click', () => { st.work = workReport(); $('#rvWorkRes', p).innerHTML = st.work; bindWork(); });
    bindWork();
  }
  function bindWork() { $$('#rvWorkRes [data-b]').forEach(el => el.addEventListener('click', () => U.selectBlock(el.dataset.b))); }
  function workReport() {
    U.syncEditorNow();
    const P = U.P(); const rows = []; const tot = {};
    for (const id of Model.orderedBlockIds(P)) {
      const issues = prefs().on ? checkTexts(EN.Compile.plainLines(U.textOf(id)), langOf(id)) : [];
      if (!issues.length) continue;
      const c = R.counts(issues); for (const k in c) tot[k] = (tot[k] || 0) + c[k];
      rows.push({ id, n: issues.length, c });
    }
    rows.sort((a, b) => b.n - a.n);
    if (!rows.length) return '<p class="dict-empty">Nada para señalar en la obra.</p>';
    return '<p class="rv-tot">' + Object.entries(R.TYPES).filter(([k]) => tot[k]).map(([k, n]) => '<span class="rv-sw rv-' + k + '"></span>' + fmtNum(tot[k])).join(' ') + '</p>' +
      rows.slice(0, 60).map(r => '<div class="rv-wb" data-b="' + r.id + '">' + escapeHTML(Model.blockLabel(P.blocks[r.id], U.textOf(r.id)).text) + ' <span class="wc">' + r.n + '</span></div>').join('');
  }

  $('#tbReview').addEventListener('mousedown', ev => { ev.preventDefault(); st.open ? close() : open(); });
  document.addEventListener('keydown', e => {
    if (!S.project || S.modalClose) return;
    if (e.altKey && !e.ctrlKey && !e.metaKey && !e.shiftKey && e.code === 'KeyR') { e.preventDefault(); st.open ? close() : open(); }
    else if (e.key === 'Escape' && st.open && panel().contains(document.activeElement)) { e.preventDefault(); close(); }
  }, true);
  U.drawers.review = () => close();
  U.hooks.close.push(() => { close(); st.work = null; });
  EN.ui.review = { open, close, refresh, scan, freq, isAdvEn, checkTexts, workReport, state: st, KEY };
})();
