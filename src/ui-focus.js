/* ===================================================================
 * Tesela — modo foco: solo la hoja, renglón actual centrado (máquina de escribir),
 * opción de atenuar los otros párrafos. Ctrl+Shift+F o el botón; Esc para salir.
 * =================================================================== */
(function () {
  'use strict';
  const EN = window.EN, U = EN.ui;
  const S = U.S, $ = U.$;
  const { Extension, Plugin, PluginKey, Decoration, DecorationSet } = window.ENLib;
  const KEY = new PluginKey('teselaFocus');
  const st = { on: false, prevView: null, prevSidebar: null, hideTimer: null, raf: 0 };

  function prefs() {
    if (!S.prefs.focus) S.prefs.focus = { dim: true, typewriter: true, full: true };
    return S.prefs.focus;
  }

  /* ---------- Párrafo actual (para atenuar los demás) ---------- */
  function extension() {
    return Extension.create({
      name: 'teselaFocus',
      addProseMirrorPlugins() {
        return [new Plugin({
          key: KEY,
          props: {
            decorations(state) {
              if (!st.on || !prefs().dim) return null;
              const $h = state.selection.$head;
              if ($h.depth < 1) return null;
              const pos = $h.before(1); const node = state.doc.nodeAt(pos);
              return node ? DecorationSet.create(state.doc, [Decoration.node(pos, pos + node.nodeSize, { class: 'fx-current' })]) : null;
            }
          },
          view: () => ({ update: view => { if (st.on && prefs().typewriter) center(view); } })
        })];
      }
    });
  }
  U.editorExtensions.push(extension);

  // Centra el renglón del cursor en la pantalla
  function center(view) {
    cancelAnimationFrame(st.raf);
    st.raf = requestAnimationFrame(() => {
      try {
        if (!view || view.isDestroyed) return;
        const sc = $('#editorScroller');
        const c = view.coordsAtPos(view.state.selection.head);
        const r = sc.getBoundingClientRect();
        const target = r.top + r.height * 0.45;
        const delta = (c.top + c.bottom) / 2 - target;
        if (Math.abs(delta) > 2) sc.scrollTop += delta;
      } catch (_) {}
    });
  }
  function refreshDeco() { if (S.editor && !S.editor.isDestroyed) S.editor.view.dispatch(S.editor.state.tr.setMeta(KEY, 'refresh')); }

  /* ---------- Entrar y salir ---------- */
  function enter() {
    if (st.on || !S.project) return;
    U.openingDrawer('focus');
    st.on = true;
    st.prevView = S.prefs.view;
    if (S.prefs.view !== 'editor') U.setView('editor');
    document.body.classList.add('focus-mode');
    $('#workspace').classList.toggle('fx-dim', prefs().dim);
    $('#tbFocus').classList.add('on');
    if (prefs().full && document.documentElement.requestFullscreen && !document.fullscreenElement) {
      try { const p = document.documentElement.requestFullscreen(); if (p && p.catch) p.catch(() => {}); } catch (_) {}
    }
    renderBar(); showBar();
    refreshDeco();
    if (S.editor) { S.editor.commands.focus(); center(S.editor.view); }
  }
  function exit() {
    if (!st.on) return;
    st.on = false;
    document.body.classList.remove('focus-mode');
    $('#workspace').classList.remove('fx-dim');
    $('#tbFocus').classList.remove('on');
    $('#focusBar').hidden = true;
    if (document.fullscreenElement && document.exitFullscreen) { try { const p = document.exitFullscreen(); if (p && p.catch) p.catch(() => {}); } catch (_) {} }
    if (st.prevView && st.prevView !== 'editor') U.setView(st.prevView);
    refreshDeco();
    if (S.editor) S.editor.commands.focus();
  }
  function toggle() { st.on ? exit() : enter(); }

  function renderBar() {
    const o = prefs(); const bar = $('#focusBar');
    bar.innerHTML = '<span id="fxWords"></span><label><input type="checkbox" id="fxDim"' + (o.dim ? ' checked' : '') + '> Atenuar párrafos</label>' +
      '<label><input type="checkbox" id="fxType"' + (o.typewriter ? ' checked' : '') + '> Máquina de escribir</label>' +
      '<label><input type="checkbox" id="fxFull"' + (o.full ? ' checked' : '') + '> Pantalla completa</label><button id="fxExit">Salir (Esc)</button>';
    $('#fxDim').addEventListener('change', e => { o.dim = e.target.checked; U.savePrefs(); $('#workspace').classList.toggle('fx-dim', o.dim); refreshDeco(); });
    $('#fxType').addEventListener('change', e => { o.typewriter = e.target.checked; U.savePrefs(); if (o.typewriter && S.editor) center(S.editor.view); });
    $('#fxFull').addEventListener('change', e => { o.full = e.target.checked; U.savePrefs(); });
    $('#fxExit').addEventListener('click', exit);
    words();
  }
  function words() { const el = $('#fxWords'); if (el && S.current) el.textContent = EN.util.fmtNum(S.counts.get(S.current) || 0) + ' palabras'; }
  function showBar() {
    if (!st.on) return;
    const bar = $('#focusBar'); bar.hidden = false; bar.classList.add('show');
    clearTimeout(st.hideTimer);
    st.hideTimer = setTimeout(() => { if (!bar.matches(':hover')) bar.classList.remove('show'); }, 2200);
  }

  $('#tbFocus').addEventListener('mousedown', ev => { ev.preventDefault(); toggle(); });
  document.addEventListener('mousemove', () => { if (st.on) showBar(); });
  document.addEventListener('fullscreenchange', () => { if (st.on && !document.fullscreenElement && prefs().full) exit(); });
  document.addEventListener('keydown', e => {
    if (!S.project || S.modalClose) return;
    const ctrl = (e.ctrlKey || e.metaKey) && !e.altKey;
    if (ctrl && e.shiftKey && e.code === 'KeyF') { e.preventDefault(); e.stopPropagation(); toggle(); }
    else if (e.key === 'Escape' && st.on && !e.defaultPrevented) { e.preventDefault(); exit(); }
  }, true);
  U.hooks.change.push(() => { if (st.on) words(); });
  U.hooks.editor.push(() => { if (st.on) { words(); setTimeout(() => S.editor && center(S.editor.view), 0); } });
  U.hooks.close.push(() => exit());
  U.drawers.focus = () => {}; // entrar al foco cierra los paneles laterales; los paneles no sacan del foco
  EN.ui.focus = { enter, exit, toggle, state: st };
})();
