/* ===================================================================
 * Tesela — panel de versiones (ver, comparar, restaurar) y versiones automáticas
 * =================================================================== */
(function () {
  'use strict';
  const EN = window.EN, U = EN.ui, V = EN.Versions;
  const { Model, Compile, PATHS } = EN;
  const { escapeHTML, fmtNum } = EN.util;
  const S = U.S, $ = U.$, $$ = U.$$;
  const AUTO_BLOCK_MIN = 10;       // minutos entre versiones automáticas de un bloque
  const AUTO_BLOCK_KEEP = 15;      // automáticas que se conservan por bloque
  const AUTO_WORK_HOURS = 20;      // al abrir, si la última versión de la obra es más vieja
  const AUTO_WORK_KEEP = 10;

  let VS = null; // VersionStore del proyecto abierto

  /* ---------- Automáticas ---------- */
  U.hooks.open.push(async () => {
    VS = new V.VersionStore(S.store);
    await VS.load();
    const P = U.P();
    const last = VS.last('obra', 'obra');
    if (U.totalWords() > 0 && (!last || Date.now() - new Date(last.created).getTime() > AUTO_WORK_HOURS * 3600e3)) {
      const snap = V.snapWork(P, U.textOf, { kind: 'auto', label: 'Automática al abrir' });
      if (!last || last.hash !== snap.hash) { await VS.create(snap); await VS.prune('obra', 'obra', AUTO_WORK_KEEP); }
    }
  });
  U.hooks.leaveBlock.push(async id => {
    if (!VS || !S.edited.has(id) || !U.P().blocks[id]) return;
    S.edited.delete(id);
    const last = VS.last('bloque', id);
    if (last && Date.now() - new Date(last.created).getTime() < AUTO_BLOCK_MIN * 60e3) return;
    const snap = V.snapBlock(U.P(), U.textOf, id, { kind: 'auto', label: 'Automática' });
    if (last && last.hash === snap.hash) return;
    if (!snap.words && !last) return;
    await VS.create(snap);
    await VS.prune('bloque', id, AUTO_BLOCK_KEEP);
  });
  U.hooks.close.push(async () => { VS = null; });
  // Versión de varios bloques antes de un cambio masivo (reemplazar todos, revisor)
  U.snapshotBlocks = async (ids, label) => {
    if (!VS) return 0; let n = 0;
    for (const id of ids) { if (!U.P().blocks[id]) continue; await VS.create(V.snapBlock(U.P(), U.textOf, id, { kind: 'replace', label })); n++; }
    return n;
  };

  /* ---------- Utilidades de presentación ---------- */
  const fmtDate = iso => new Date(iso).toLocaleString('es-AR', { day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' });
  const kindLabel = e => e.label || (e.kind === 'auto' ? 'Automática' : e.kind === 'restore' ? 'Antes de restaurar' : 'Versión guardada');
  function scopeName(scope, target) {
    const P = U.P();
    if (scope === 'bloque') { const b = P.blocks[target]; return b ? 'Bloque «' + Model.blockLabel(b, U.textOf(target)).text + '»' : 'Bloque'; }
    if (scope === 'capitulo') { const c = Model.chapter(P, target); return 'Capítulo «' + (c ? c.title : '?') + '»'; }
    return 'Obra completa';
  }
  function currentWords(scope, target) {
    const P = U.P();
    if (scope === 'bloque') return P.blocks[target] ? EN.util.countWords(U.textOf(target)) : 0;
    if (scope === 'capitulo') { const c = Model.chapter(P, target); return c ? c.blocks.reduce((s, id) => s + EN.util.countWords(U.textOf(id)), 0) : 0; }
    return U.totalWords();
  }
  function renderDiffRows(rows) {
    const out = [];
    const para = (cls, html, raw) => {
      if (raw && raw.startsWith('\u0000\u0000')) return '<div class="d-mark d-ch ' + cls + '">' + html.replace(/^\u0000\u0000/, '') + '</div>';
      if (raw && raw.startsWith('\u0000')) return '<div class="d-mark ' + cls + '">§ ' + html.replace(/^\u0000/, '') + '</div>';
      return '<p class="' + cls + '">' + html + '</p>';
    };
    let i = 0;
    while (i < rows.length) {
      if (rows[i].type === 'eq') {
        let j = i; while (j < rows.length && rows[j].type === 'eq') j++;
        const run = rows.slice(i, j);
        const isMark = r => r.text.startsWith('\u0000');
        if (run.length > 5) {
          const keep = run.slice(0, 2).concat([{ gap: run.length - 4 }], run.slice(-2));
          // las marcas de capítulo/bloque dentro del tramo se muestran igual, para ubicarse
          const marks = run.slice(2, -2).filter(isMark);
          for (const r of keep) {
            if (r.gap) out.push('<div class="d-gap">' + fmtNum(r.gap - marks.length) + ' párrafos sin cambios' + (marks.length ? ' · ' + marks.map(m => escapeHTML(m.text.replace(/^\u0000+/, ''))).join(' · ') : '') + '</div>');
            else out.push(para('d-eq', escapeHTML(r.text), r.text));
          }
        } else run.forEach(r => out.push(para('d-eq', escapeHTML(r.text), r.text)));
        i = j; continue;
      }
      const r = rows[i++];
      if (r.type === 'del') out.push(para('d-del', escapeHTML(r.text), r.text));
      else if (r.type === 'ins') out.push(para('d-ins', escapeHTML(r.text), r.text));
      else out.push('<p class="d-mod">' + r.parts.map(([op, t]) => op === 0 ? escapeHTML(t) : op < 0 ? '<del>' + escapeHTML(t) + '</del>' : '<ins>' + escapeHTML(t) + '</ins>').join('') + '</p>');
    }
    return out.join('');
  }
  function renderVersionHTML(v) {
    if (v.scope === 'bloque') return Compile.renderBlock(v.text, { first: true });
    if (v.scope === 'capitulo') {
      const proj = { title: '', chapters: [v.chapter], blocks: Object.fromEntries(Object.entries(v.blocks).map(([id, d]) => [id, d.meta])) };
      return Compile.toHTML(proj, id => v.blocks[id] ? v.blocks[id].text : '', { withTitle: false });
    }
    return Compile.toHTML(v.project, id => v.texts[id] || '', { withTitle: true });
  }

  /* ---------- Restaurar ---------- */
  async function doRestore(entry) {
    U.syncEditorNow();
    const v = await VS.read(entry);
    const P = U.P();
    if (v.scope === 'bloque' && !P.blocks[v.target]) throw new Error('Ese bloque ya no está en la obra. Restauralo primero desde la Papelera.');
    const exists = v.scope === 'obra' || (v.scope === 'capitulo' ? !!Model.chapter(P, v.target) : true);
    if (exists) await VS.create(V.snapshot(P, U.textOf, v.scope, v.target, { kind: 'restore', label: 'Antes de restaurar' }));
    for (const id of V.blocksLeaving(P, v)) await S.store.writeText(PATHS.trash + '/' + id + '.md', U.textOf(id));
    const prev = S.current;
    U.destroyEditor();             // que el editor no pise lo restaurado
    S.current = null;
    const r = V.restore(P, S.texts, v);
    for (const t of r.trashed) S.saver.removeAfterSave(t.file);
    for (const id of r.revived) S.saver.pendingRemovals = S.saver.pendingRemovals.filter(x => x !== Model.blockPath(id));
    for (const id of r.changed) { S.saver.markBlock(id); S.edited.delete(id); }
    S.saver.markProject();
    U.recountAll();
    U.structureChanged();
    let sel = prev && P.blocks[prev] ? prev : null;
    if (v.scope === 'bloque') sel = v.target;
    else if (v.scope === 'capitulo' && (!sel || Model.chapterOf(P, sel) !== Model.chapter(P, v.target))) sel = Model.chapter(P, v.target).blocks[0] || sel;
    if (!sel) sel = Model.orderedBlockIds(P)[0] || null;
    U.selectBlock(sel);
    await U.flushAll();
    U.toast('Restaurado. El estado anterior quedó guardado como «Antes de restaurar».');
  }

  /* ---------- Panel ---------- */
  async function openVersions(scope, target) {
    if (!VS) { VS = new V.VersionStore(S.store); await VS.load(); }
    U.syncEditorNow();
    const P = U.P();
    const chOfCur = S.current ? Model.chapterOf(P, S.current) : null;
    const tabs = [];
    if (S.current) tabs.push(['bloque', S.current]);
    if (scope === 'capitulo' && target) tabs.push(['capitulo', target]);
    else if (chOfCur) tabs.push(['capitulo', chOfCur.id]);
    tabs.push(['obra', 'obra']);
    if (!tabs.some(t => t[0] === scope && t[1] === target)) { scope = tabs[0][0]; target = tabs[0][1]; }
    let selected = null, mode = 'ver';

    await U.openModal('<div class="vp"><div class="vp-head"><div class="vp-tabs" id="vpTabs"></div><span class="spacer"></span>' +
      '<input id="vpLabel" type="text" placeholder="Nombre (opcional), p. ej. «antes de reescribir el final»"><button class="primary" id="vpSave">Guardar versión</button></div>' +
      '<div class="vp-body"><div class="vp-listwrap"><ul class="vp-list" id="vpList"></ul></div><div class="vp-detail" id="vpDetail"></div></div>' +
      '<div class="modal-actions"><span class="hint vp-hint">Se guardan en la carpeta <code>.versiones</code>. Además hay versiones automáticas: de la obra al abrirla (una por día) y de cada bloque al dejar de editarlo (como mucho cada ' + AUTO_BLOCK_MIN + ' minutos).</span><span class="spacer"></span><button data-close="ok">Cerrar</button></div></div>',
    (box, close) => {
      box.classList.add('wide');
      const tabsEl = $('#vpTabs', box), list = $('#vpList', box), detail = $('#vpDetail', box);
      const renderTabs = () => {
        tabsEl.innerHTML = tabs.map(([sc, tg]) => '<button data-sc="' + sc + '" data-tg="' + tg + '" class="' + (sc === scope && tg === target ? 'on' : '') + '">' + escapeHTML(scopeName(sc, tg)) + '</button>').join('');
        $$('button', tabsEl).forEach(b => b.addEventListener('click', () => { scope = b.dataset.sc; target = b.dataset.tg; selected = null; renderTabs(); renderList(); renderDetail(); }));
      };
      const renderList = () => {
        const items = VS.list(scope, target);
        const now = currentWords(scope, target);
        list.innerHTML = items.length ? items.map(e => {
          const d = now - e.words;
          return '<li data-id="' + escapeHTML(e.id) + '" class="' + (selected && selected.id === e.id ? 'on' : '') + (e.kind !== 'manual' ? ' auto' : '') + '">' +
            '<div class="vp-it-title">' + escapeHTML(kindLabel(e)) + '</div>' +
            '<div class="vp-it-meta">' + fmtDate(e.created) + ' · ' + U.plural(e.words, 'palabra', 'palabras') + (d ? ' <span class="' + (d > 0 ? 'up' : 'down') + '">(' + (d > 0 ? '+' : '−') + fmtNum(Math.abs(d)) + ' desde entonces)</span>' : '') + '</div></li>';
        }).join('') : '<li class="vp-empty">Todavía no hay versiones de ' + escapeHTML(scopeName(scope, target).toLowerCase()) + '. Guardá una con el botón de arriba.</li>';
        $$('li[data-id]', list).forEach(li => li.addEventListener('click', () => { selected = items.find(e => e.id === li.dataset.id); renderList(); renderDetail(); }));
      };
      const renderDetail = async () => {
        if (!selected) { detail.innerHTML = '<div class="vp-placeholder">Elegí una versión para verla, compararla con el texto actual o restaurarla.</div>'; return; }
        const e = selected;
        detail.innerHTML = '<div class="vp-dhead"><div><b>' + escapeHTML(kindLabel(e)) + '</b><div class="muted">' + fmtDate(e.created) + ' · ' + escapeHTML(e.title) + '</div></div><span class="spacer"></span>' +
          '<div class="seg"><button data-m="ver" class="' + (mode === 'ver' ? 'on' : '') + '">Ver</button><button data-m="comparar" class="' + (mode === 'comparar' ? 'on' : '') + '">Comparar con el actual</button></div>' +
          '<button id="vpRestore" class="danger">Restaurar</button></div><div class="vp-content" id="vpContent">Cargando…</div>';
        $$('.seg button', detail).forEach(b => b.addEventListener('click', () => { mode = b.dataset.m; renderDetail(); }));
        $('#vpRestore', detail).addEventListener('click', async () => {
          const extra = e.scope === 'bloque' ? '' : ' Los bloques que no estaban en esa versión pasan a la Papelera.';
          const ok = await U.confirmModal({ title: 'Restaurar versión', body: '¿Volver ' + escapeHTML(scopeName(e.scope, e.target)) + ' a como estaba el ' + fmtDate(e.created) + '? Antes se guarda una versión del estado actual, así que se puede deshacer.' + extra, ok: 'Restaurar' });
          if (!ok) { openVersions(scope, target); return; }
          try { await doRestore(e); } catch (err) { U.alertModal('No se pudo restaurar', escapeHTML(err.message)); }
        });
        let v;
        try { v = await VS.read(e); } catch (err) { $('#vpContent', detail).innerHTML = '<p class="d-del">' + escapeHTML(err.message) + '</p>'; return; }
        if (selected !== e) return;
        const content = $('#vpContent', detail);
        if (mode === 'ver') {
          content.innerHTML = '<div class="prose vp-prose ' + (S.prefs.para === 'indent' ? 'para-indent' : 'para-space') + '">' + renderVersionHTML(v) + '</div>';
        } else {
          const [a, b] = V.parasPair(v, U.P(), U.textOf);
          const rows = V.diffParagraphs(a, b);
          const st = V.diffStats(rows);
          const changed = rows.some(r => r.type !== 'eq');
          content.innerHTML = '<div class="d-legend"><span class="d-ins">texto actual que no estaba</span> <span class="d-del">texto de la versión que ya no está</span>' +
            (changed ? ' · <b>+' + fmtNum(st.added) + '</b> / <b>−' + fmtNum(st.removed) + '</b> palabras' : '') + '</div>' +
            (changed ? '<div class="diff prose">' + renderDiffRows(rows) + '</div>' : '<p class="vp-placeholder">El texto actual es igual a esta versión (compara el texto, no el formato).</p>');
        }
      };
      $('#vpSave', box).addEventListener('click', async () => {
        const btn = $('#vpSave', box); btn.disabled = true;
        try {
          U.syncEditorNow();
          const e = await VS.create(V.snapshot(U.P(), U.textOf, scope, target, { kind: 'manual', label: $('#vpLabel', box).value.trim() }));
          $('#vpLabel', box).value = ''; selected = e; mode = 'ver';
          renderList(); renderDetail(); U.toast('Versión guardada');
        } catch (err) { U.alertModal('No se pudo guardar la versión', escapeHTML(err.message)); }
        btn.disabled = false;
      });
      $('#vpLabel', box).addEventListener('keydown', ev => { if (ev.key === 'Enter') { ev.preventDefault(); $('#vpSave', box).click(); } });
      renderTabs(); renderList(); renderDetail();
    });
  }

  U.openVersions = openVersions;
  EN.app.versions = () => VS;
  EN.app.doRestore = doRestore;
})();
