/* ===================================================================
 * Tesela — vista Línea de tiempo
 *   Arcos: los bloques en orden de lectura sobre un eje, con arcos entre escenas
 *          relacionadas (saltos temporales abajo; enlaces, conexiones y fichas arriba),
 *          al estilo del diagrama de referencias cruzadas de Harrison y Römhild.
 *   Dos ejes: orden de lectura arriba, orden de la historia abajo, unidos por líneas.
 *   Orden de la historia: lista para escribir los momentos y ordenar a mano.
 * =================================================================== */
(function () {
  'use strict';
  const EN = window.EN, U = EN.ui, T = EN.Timeline, G = EN.Graph;
  const { Model } = EN;
  const { escapeHTML, fmtNum, countWords } = EN.util;
  const S = U.S, $ = U.$, $$ = U.$$;
  const KINDS = [['salto', 'Saltos temporales', '#e0823d'], ['enlace', 'Enlaces [[ ]]', '#4f8fd6'], ['conexion', 'Conexiones del mapa', null], ['ficha', 'Apariciones de fichas', '#3fa58f']];
  const st = { visible: false, data: null, arcs: [], appearances: new Map(), pos: new Map(), spos: new Map(), world: 1, k: 1, tx: 0, w: 0, h: 0, dpr: 1, ctx: null, canvas: null, hover: null, hoverArc: null, drag: null, raf: 0, timer: null, colors: null, sortable: null, bound: false };
  function prefs() {
    if (!S.prefs.timeline) S.prefs.timeline = {};
    const p = S.prefs.timeline;
    const d = { mode: 'arcos', salto: true, enlace: true, conexion: true, ficha: false, chapter: '', entity: '', color: 'tipo', scale: 'bloques' };
    for (const k in d) if (!(k in p)) p[k] = d[k];
    return p;
  }

  /* ---------- Datos ---------- */
  function recompute() {
    const p = U.P(); if (!p) return;
    st.data = T.compute(p);
    const r = T.arcs(p, U.textOf, st.data);
    st.arcs = r.arcs; st.appearances = r.appearances;
    layout();
  }
  // Posiciones en «unidades de mundo» (un bloque = 1, o según sus palabras).
  function layout() {
    const byWords = prefs().scale === 'palabras';
    const width = id => byWords ? Math.max(40, countWords(U.textOf(id))) : 1;
    const place = (ids, map) => { let x = 0; map.clear(); for (const id of ids) { const w = width(id); map.set(id, { x0: x, x1: x + w, xc: x + w / 2 }); x += w; } return x || 1; };
    st.world = place(st.data.reading, st.pos);
    place(st.data.story, st.spos);
  }
  function chapterIndex(chId) { return U.P().chapters.findIndex(c => c.id === chId); }
  function chapterColor(i, alpha) { const h = (i * 47 + 230) % 360; return 'hsla(' + h + ', 45%, 55%, ' + (alpha == null ? 1 : alpha) + ')'; }
  function arcColor(a, maxSpan) {
    if (prefs().color === 'distancia') { const h = 260 - 260 * Math.min(1, a.span / Math.max(1, maxSpan)); return 'hsl(' + h.toFixed(0) + ', 75%, 52%)'; }
    if (a.kind === 'ficha') { const e = G.entity(U.P(), a.entityId); return e ? G.typeOf(e.type).color : '#3fa58f'; }
    if (a.kind === 'conexion') return st.colors.accent;
    return KINDS.find(k => k[0] === a.kind)[2];
  }
  function arcVisible(a) {
    const f = prefs();
    if (a.kind === 'ficha') return f.entity ? a.entityId === f.entity : f.ficha;
    return !!f[a.kind];
  }

  /* ---------- Coordenadas ---------- */
  const M = 30; // margen lateral en px
  const base = () => (st.w - 2 * M) / st.world;
  const sx = xw => M + xw * base() * st.k + st.tx;
  const toWorldX = px => (px - M - st.tx) / (base() * st.k);
  function fit(range) {
    st.k = 1; st.tx = 0;
    if (range) { const [a, b] = range; const span = Math.max(1, b - a); st.k = Math.min(400, st.world / span * 0.92); st.tx = -(a - span * 0.04) * base() * st.k; }
    requestDraw();
  }
  function readColors() {
    const cs = getComputedStyle(document.documentElement);
    const v = k => (cs.getPropertyValue(k) || '').trim();
    st.colors = { sheet: v('--sheet') || '#fff', ink: v('--ink') || '#222', muted: v('--ink-muted') || '#888', accent: v('--accent') || '#56577E', line: v('--line') || '#ddd' };
  }

  /* ---------- Dibujo ---------- */
  function requestDraw() { if (!st.raf && st.visible && prefs().mode !== 'orden') st.raf = requestAnimationFrame(draw); }
  function focusSet() {
    const f = prefs(); const set = new Set();
    if (st.hover) set.add(st.hover);
    if (f.entity && st.appearances.get(f.entity)) st.appearances.get(f.entity).forEach(id => set.add(id));
    if (f.chapter) { const ch = Model.chapter(U.P(), f.chapter); if (ch) ch.blocks.forEach(id => set.add(id)); }
    return set;
  }
  function draw() {
    st.raf = 0;
    const ctx = st.ctx; if (!ctx || !st.data || !st.colors) return;
    ctx.setTransform(st.dpr, 0, 0, st.dpr, 0, 0);
    ctx.clearRect(0, 0, st.w, st.h);
    if (!st.data.reading.length) { ctx.fillStyle = st.colors.muted; ctx.font = '14px "Segoe UI", sans-serif'; ctx.textAlign = 'center'; ctx.fillText('La obra todavía no tiene bloques.', st.w / 2, st.h / 2); return; }
    if (prefs().mode === 'ejes') drawAxes(ctx); else drawArcs(ctx);
  }
  function drawBands(ctx, y, map, ids, h, labels) {
    const p = U.P();
    // fondo por capítulo
    let cur = null, start = 0, last = 0, ci = 0;
    const flush = () => {
      if (cur == null) return;
      const x0 = sx(start), x1 = sx(last);
      if (x1 < 0 || x0 > st.w) return;
      ctx.globalAlpha = 1; ctx.fillStyle = chapterColor(ci, 0.28); ctx.fillRect(x0, y - h / 2, Math.max(1, x1 - x0), h);
      if (labels && x1 - x0 > 46) {
        const ch = Model.chapter(p, cur); const label = ch ? ch.title : '';
        ctx.save(); ctx.beginPath(); ctx.rect(x0 + 2, y - h / 2 - 22, x1 - x0 - 4, 20); ctx.clip();
        ctx.fillStyle = st.colors.ink; ctx.font = '600 11.5px "Segoe UI", sans-serif'; ctx.textAlign = 'left'; ctx.textBaseline = 'bottom';
        ctx.fillText(label, Math.max(x0 + 3, 4), y - h / 2 - 4); ctx.restore();
      }
    };
    for (const id of ids) {
      const chId = st.data.info.get(id).chapterId; const pp = map.get(id);
      if (chId !== cur) { flush(); cur = chId; start = pp.x0; ci = chapterIndex(chId); }
      last = pp.x1;
    }
    flush();
    // separadores de bloque cuando hay lugar
    const px = base() * st.k;
    ctx.strokeStyle = st.colors.sheet; ctx.lineWidth = 1; ctx.globalAlpha = 0.9;
    if (px > 4 || prefs().scale === 'palabras') {
      ctx.beginPath();
      for (const id of ids) { const x = sx(map.get(id).x0); if (x < 0 || x > st.w) continue; if (map.get(id).x1 - map.get(id).x0 < 4 / (base() * st.k)) continue; ctx.moveTo(x, y - h / 2); ctx.lineTo(x, y + h / 2); }
      ctx.stroke();
    }
  }
  function drawArcs(ctx) {
    const y0 = Math.round(st.h * 0.6);
    const up = y0 - 40, down = st.h - y0 - 24;
    const focus = focusSet();
    const hasFocus = focus.size > 0;
    const vis = st.arcs.filter(arcVisible);
    const maxSpan = vis.reduce((m, a) => Math.max(m, a.span), 1);
    const touches = a => focus.has(a.a) || focus.has(a.b);
    const drawOne = (a, strong) => {
      const xa = sx(st.pos.get(a.a).xc), xb = sx(st.pos.get(a.b).xc);
      if ((xa < 0 && xb < 0) || (xa > st.w && xb > st.w)) return;
      const rx = Math.abs(xb - xa) / 2; if (rx < 0.5) return;
      const below = a.kind === 'salto';
      const ry = Math.min(rx, below ? down : up);
      ctx.beginPath(); ctx.ellipse((xa + xb) / 2, y0 + (below ? 7 : -7), rx, ry, 0, below ? 0 : Math.PI, below ? Math.PI : Math.PI * 2);
      ctx.strokeStyle = arcColor(a, maxSpan);
      ctx.globalAlpha = strong ? 0.95 : hasFocus ? 0.07 : (a.kind === 'ficha' && !prefs().entity ? 0.22 : 0.45);
      ctx.lineWidth = strong ? 2 : (a === st.hoverArc ? 2.5 : 1);
      if (a.kind === 'conexion') ctx.setLineDash([5, 4]); else ctx.setLineDash([]);
      ctx.stroke();
    };
    for (const a of vis) if (!(hasFocus && touches(a)) && a !== st.hoverArc) drawOne(a, false);
    for (const a of vis) if ((hasFocus && touches(a)) || a === st.hoverArc) drawOne(a, true);
    ctx.setLineDash([]);
    drawBands(ctx, y0, st.pos, st.data.reading, 14, true);
    // bloques resaltados
    ctx.globalAlpha = 1;
    for (const id of focus) {
      const p = st.pos.get(id); if (!p) continue;
      ctx.fillStyle = st.colors.accent; ctx.fillRect(sx(p.x0), y0 - 9, Math.max(2, sx(p.x1) - sx(p.x0)), 18);
    }
    // marcas de salto en el eje
    ctx.fillStyle = '#e0823d'; ctx.font = '12px "Segoe UI", sans-serif'; ctx.textAlign = 'center'; ctx.textBaseline = 'top';
    if (prefs().salto) for (const j of st.data.jumps) { const x = sx(st.pos.get(j.to).x0); if (x < 0 || x > st.w) continue; ctx.fillText(j.dir === 'atras' ? '↶' : '↷', x, y0 + 9); }
    // leyenda
    ctx.globalAlpha = 0.9; ctx.fillStyle = st.colors.muted; ctx.font = '11px "Segoe UI", sans-serif'; ctx.textAlign = 'left'; ctx.textBaseline = 'alphabetic';
    ctx.fillText('↑ enlaces, conexiones y fichas    ↓ saltos temporales (continuidad de la historia)', 10, st.h - 8);
  }
  function drawAxes(ctx) {
    const y1 = 64, y2 = st.h - 64;
    const focus = focusSet(); const hasFocus = focus.size > 0;
    const jumpIds = new Set(); for (const j of st.data.jumps) { jumpIds.add(j.from); jumpIds.add(j.to); }
    // líneas lectura → historia
    for (const pass of [0, 1]) {
      for (const id of st.data.reading) {
        const a = st.pos.get(id), b = st.spos.get(id);
        const xa = sx(a.xc), xb = sx(b.xc);
        if ((xa < 0 && xb < 0) || (xa > st.w && xb > st.w)) continue;
        const strong = hasFocus ? focus.has(id) : jumpIds.has(id);
        if ((pass === 0) === strong) continue;
        ctx.beginPath(); ctx.moveTo(xa, y1 + 8); ctx.bezierCurveTo(xa, (y1 + y2) / 2, xb, (y1 + y2) / 2, xb, y2 - 8);
        const ci = chapterIndex(st.data.info.get(id).chapterId);
        ctx.strokeStyle = strong && !hasFocus ? '#e0823d' : chapterColor(ci, 1);
        ctx.globalAlpha = strong ? 0.9 : hasFocus ? 0.06 : 0.32; ctx.lineWidth = strong ? 1.8 : 1;
        ctx.stroke();
      }
    }
    drawBands(ctx, y1, st.pos, st.data.reading, 14, true);
    drawBands(ctx, y2, st.spos, st.data.story, 14, false);
    ctx.globalAlpha = 1;
    for (const id of focus) {
      const a = st.pos.get(id), b = st.spos.get(id); if (!a) continue;
      ctx.fillStyle = st.colors.accent;
      ctx.fillRect(sx(a.x0), y1 - 9, Math.max(2, sx(a.x1) - sx(a.x0)), 18);
      ctx.fillRect(sx(b.x0), y2 - 9, Math.max(2, sx(b.x1) - sx(b.x0)), 18);
    }
    // momentos interpretados bajo el eje de la historia (si hay lugar)
    ctx.fillStyle = st.colors.muted; ctx.font = '11px "Segoe UI", sans-serif'; ctx.textAlign = 'center'; ctx.textBaseline = 'top';
    let lastX = -1e9;
    for (const id of st.data.story) {
      const inf = st.data.info.get(id); if (!inf.explicit || !inf.when) continue;
      const x = sx(st.spos.get(id).xc); if (x < 0 || x > st.w || x - lastX < 70) continue;
      ctx.fillText(inf.when.length > 14 ? inf.when.slice(0, 13) + '…' : inf.when, x, y2 + 10); lastX = x;
    }
    ctx.fillStyle = st.colors.ink; ctx.font = '600 12px "Segoe UI", sans-serif'; ctx.textAlign = 'left'; ctx.textBaseline = 'alphabetic';
    ctx.fillText('Orden de lectura', 10, 18);
    ctx.fillText('Orden de la historia' + (st.data.mode === 'manual' ? ' (manual)' : ''), 10, st.h - 10);
  }

  /* ---------- Interacción ---------- */
  function blockAt(px, py) {
    const mode = prefs().mode;
    const lanes = mode === 'ejes' ? [[64, st.pos, st.data.reading], [st.h - 64, st.spos, st.data.story]] : [[Math.round(st.h * 0.6), st.pos, st.data.reading]];
    for (const [y, map, ids] of lanes) {
      if (Math.abs(py - y) > 14) continue;
      const xw = toWorldX(px);
      let lo = 0, hi = ids.length - 1;
      while (lo <= hi) { const mid = (lo + hi) >> 1; const p = map.get(ids[mid]); if (xw < p.x0) hi = mid - 1; else if (xw >= p.x1) lo = mid + 1; else return ids[mid]; }
      // bloques muy finos: el más cercano a menos de 4 px
      const near = ids.find(id => Math.abs(sx(map.get(id).xc) - px) < 4);
      if (near) return near;
    }
    return null;
  }
  function arcAt(px, py) {
    if (prefs().mode !== 'arcos') return null;
    const y0 = Math.round(st.h * 0.6), up = y0 - 40, down = st.h - y0 - 24;
    let best = null, bd = 5;
    for (const a of st.arcs) {
      if (!arcVisible(a)) continue;
      const xa = sx(st.pos.get(a.a).xc), xb = sx(st.pos.get(a.b).xc);
      if (px < Math.min(xa, xb) || px > Math.max(xa, xb)) continue;
      const rx = Math.abs(xb - xa) / 2; if (rx < 1) continue;
      const below = a.kind === 'salto'; const ry = Math.min(rx, below ? down : up);
      const cx = (xa + xb) / 2; const u = (px - cx) / rx;
      const dy = ry * Math.sqrt(Math.max(0, 1 - u * u));
      const y = below ? y0 + 7 + dy : y0 - 7 - dy;
      const d = Math.abs(py - y);
      if (d < bd) { bd = d; best = a; }
    }
    return best;
  }
  function label(id) { const b = U.P().blocks[id]; return b ? Model.blockLabel(b, U.textOf(id)).text : '?'; }
  function chapterTitle(id) { const ch = Model.chapterOf(U.P(), id); return ch ? ch.title : ''; }
  function tip(html, px, py) {
    const t = $('#tlTip'); if (!html) { t.hidden = true; return; }
    t.innerHTML = html; t.hidden = false;
    t.style.left = Math.min(st.w - 260, px + 14) + 'px'; t.style.top = Math.max(4, py - 50) + 'px';
  }
  function blockTip(id) {
    const inf = st.data.info.get(id);
    const j = st.data.jumps.find(x => x.to === id);
    return '<b>' + escapeHTML(label(id)) + '</b><span>' + escapeHTML(chapterTitle(id)) + (inf.when ? ' · ' + escapeHTML(inf.when) : '') + '</span>' +
      (j ? '<span class="tl-tipjump">' + (j.dir === 'atras' ? '↶ salto atrás' : '↷ salto adelante') + (j.dist ? ': ' + escapeHTML(j.dist) : '') + '</span>' : '') +
      '<span>Lectura ' + (st.data.rIndex.get(id) + 1) + ' · Historia ' + (st.data.sIndex.get(id) + 1) + ' · clic: abrir</span>';
  }
  function arcTip(a) {
    const kind = { salto: 'Continuidad temporal', enlace: 'Enlace [[' + (a.label || '') + ']]', conexion: 'Conexión' + (a.label ? ' «' + a.label + '»' : ''), ficha: 'Aparición de ' + ((G.entity(U.P(), a.entityId) || {}).name || 'ficha') }[a.kind];
    return '<b>' + escapeHTML(kind) + '</b><span>' + escapeHTML(label(a.a)) + ' ↔ ' + escapeHTML(label(a.b)) + '</span><span>' + U.plural(a.span, 'bloque', 'bloques') + ' de distancia en la lectura</span>';
  }
  function localXY(e) { const r = st.canvas.getBoundingClientRect(); return [e.clientX - r.left, e.clientY - r.top]; }
  function bindCanvas() {
    const c = st.canvas;
    const ptrs = new Map();
    const pinchInfo = () => { const [a, b] = [...ptrs.values()]; return { d: Math.max(20, Math.abs(a.x - b.x)), cx: (a.x + b.x) / 2 }; };
    c.addEventListener('pointerdown', e => {
      if (e.pointerType === 'touch') {
        const [x, y] = localXY(e); ptrs.set(e.pointerId, { x, y });
        if (ptrs.size === 2) { const i = pinchInfo(); st.drag = { pinch: true, d0: i.d, k0: st.k, xw: toWorldX(i.cx) }; try { c.setPointerCapture(e.pointerId); } catch (_) {} tip(null); return; }
        if (ptrs.size > 2) return;
      }
      if (e.button !== 0) return;
      const [px] = localXY(e);
      try { c.setPointerCapture(e.pointerId); } catch (_) {}
      st.drag = { px, tx0: st.tx, moved: false };
    });
    c.addEventListener('pointermove', e => {
      const [px, py] = localXY(e);
      if (ptrs.has(e.pointerId)) ptrs.set(e.pointerId, { x: px, y: py });
      if (st.drag && st.drag.pinch) {
        if (ptrs.size < 2) return;
        const i = pinchInfo();
        st.k = Math.max(1, Math.min(600, st.drag.k0 * i.d / st.drag.d0));
        st.tx = i.cx - M - st.drag.xw * base() * st.k;
        clampPan(); requestDraw(); return;
      }
      if (st.drag) {
        if (Math.abs(px - st.drag.px) > 3) st.drag.moved = true;
        if (st.drag.moved) { st.tx = st.drag.tx0 + px - st.drag.px; c.style.cursor = 'grabbing'; requestDraw(); }
        return;
      }
      if (e.pointerType === 'touch') return;
      const id = blockAt(px, py);
      const arc = id ? null : arcAt(px, py);
      if (id !== st.hover || arc !== st.hoverArc) { st.hover = id; st.hoverArc = arc; requestDraw(); }
      c.style.cursor = id ? 'pointer' : 'grab';
      tip(id ? blockTip(id) : arc ? arcTip(arc) : null, px, py);
    });
    const end = e => {
      ptrs.delete(e.pointerId);
      if (st.drag && st.drag.pinch) { if (!ptrs.size) st.drag = null; return; }
      const d = st.drag; st.drag = null; if (!d) return;
      c.style.cursor = 'grab';
      if (!d.moved) { const [px, py] = localXY(e); const id = blockAt(px, py); if (id) openBlock(id); }
    };
    c.addEventListener('pointerup', end); c.addEventListener('pointercancel', end);
    c.addEventListener('mouseleave', () => { if (!st.drag) { st.hover = null; st.hoverArc = null; tip(null); requestDraw(); } });
    c.addEventListener('wheel', e => {
      e.preventDefault();
      const [px] = localXY(e);
      const xw = toWorldX(px);
      const f = Math.exp(-(e.deltaY || e.deltaX) * 0.0018);
      st.k = Math.max(1, Math.min(600, st.k * f));
      st.tx = px - M - xw * base() * st.k;
      clampPan(); requestDraw();
    }, { passive: false });
  }
  function clampPan() { const total = st.world * base() * st.k; st.tx = Math.min(st.w * 0.5, Math.max(-(total - st.w * 0.5), st.tx)); }
  function resize() {
    const stage = $('#tlStage'); if (!stage || !st.canvas) return;
    const r = stage.getBoundingClientRect();
    const w = Math.max(200, r.width || stage.clientWidth || 900), h = Math.max(200, r.height || stage.clientHeight || 500);
    const ratio = st.w ? w / st.w : 1;
    st.tx *= ratio; st.w = w; st.h = h; st.dpr = window.devicePixelRatio || 1;
    st.canvas.width = Math.round(w * st.dpr); st.canvas.height = Math.round(h * st.dpr);
    st.canvas.style.width = w + 'px'; st.canvas.style.height = h + 'px';
    requestDraw();
  }
  function openBlock(id) { U.setView(S.prefs.lastTextView && !['mapa', 'tiempo'].includes(S.prefs.lastTextView) ? S.prefs.lastTextView : 'editor'); U.selectBlock(id, { focus: true }); }

  /* ---------- Barra de herramientas ---------- */
  function renderToolbar() {
    const f = prefs(); const p = U.P();
    const counts = {}; for (const a of st.arcs) counts[a.kind] = (counts[a.kind] || 0) + 1;
    const seg = (id, opts, cur) => '<div class="seg" id="' + id + '">' + opts.map(([v, l]) => '<button data-v="' + v + '" class="' + (cur === v ? 'on' : '') + '">' + l + '</button>').join('') + '</div>';
    const ents = p.entities.filter(e => st.appearances.has(e.id)).sort((a, b) => st.appearances.get(b.id).length - st.appearances.get(a.id).length);
    $('#tlToolbar').innerHTML = seg('tlMode', [['arcos', 'Arcos'], ['ejes', 'Dos ejes'], ['orden', 'Orden de la historia']], f.mode) +
      (f.mode !== 'orden' ? '<div class="chips">' + KINDS.map(([k, name, col]) => '<button class="chip' + (f[k] ? ' on' : '') + '" data-k="' + k + '"><i style="background:' + (col || 'var(--accent)') + '"></i>' + name + ' <span>' + fmtNum(counts[k] || 0) + '</span></button>').join('') + '</div>' : '') +
      '<select id="tlChapter" title="Resaltar un capítulo"><option value="">Todos los capítulos</option>' + p.chapters.map(c => '<option value="' + c.id + '"' + (f.chapter === c.id ? ' selected' : '') + '>' + escapeHTML(c.title) + '</option>').join('') + '</select>' +
      '<select id="tlEntity" title="Seguir a un personaje u otra ficha"><option value="">Ninguna ficha</option>' + ents.map(e => '<option value="' + e.id + '"' + (f.entity === e.id ? ' selected' : '') + '>' + escapeHTML(e.name) + ' (' + st.appearances.get(e.id).length + ')</option>').join('') + '</select>' +
      (f.mode === 'arcos' ? seg('tlColor', [['tipo', 'Color por tipo'], ['distancia', 'por distancia']], f.color) : '') +
      (f.mode !== 'orden' ? seg('tlScale', [['bloques', 'Un lugar por bloque'], ['palabras', 'por palabras']], f.scale) + '<button id="tlFit">Encuadrar</button>' : '');
    $$('#tlMode button').forEach(b => b.addEventListener('click', () => { f.mode = b.dataset.v; U.savePrefs(); render(); }));
    $$('#tlToolbar .chip').forEach(b => b.addEventListener('click', () => { f[b.dataset.k] = !f[b.dataset.k]; U.savePrefs(); renderToolbar(); requestDraw(); }));
    $('#tlChapter').addEventListener('change', e => {
      f.chapter = e.target.value; U.savePrefs();
      if (f.mode === 'orden') { renderOrder(); return; }
      if (f.chapter) { const ch = Model.chapter(p, f.chapter); const ids = ch.blocks.filter(id => st.pos.has(id)); if (ids.length) fit([st.pos.get(ids[0]).x0, st.pos.get(ids[ids.length - 1]).x1]); }
      else fit(); requestDraw();
    });
    $('#tlEntity').addEventListener('change', e => { f.entity = e.target.value; U.savePrefs(); if (f.mode === 'orden') renderOrder(); else requestDraw(); });
    const col = $('#tlColor'); if (col) $$('button', col).forEach(b => b.addEventListener('click', () => { f.color = b.dataset.v; U.savePrefs(); renderToolbar(); requestDraw(); }));
    const sc = $('#tlScale'); if (sc) $$('button', sc).forEach(b => b.addEventListener('click', () => { f.scale = b.dataset.v; U.savePrefs(); layout(); renderToolbar(); fit(); }));
    const fb = $('#tlFit'); if (fb) fb.addEventListener('click', () => { f.chapter = ''; U.savePrefs(); renderToolbar(); fit(); });
  }

  /* ---------- Orden de la historia (lista) ---------- */
  function interp(id) {
    const inf = st.data.info.get(id);
    if (!inf.when) return '';
    if (inf.parsed.kind === 'none') return '<span class="tl-warn" title="No reconozco este momento: el bloque se ordena junto al anterior en la lectura">?</span>';
    if (!inf.explicit) return '<span class="tl-warn" title="Es relativo, pero ningún bloque anterior tiene un momento: se ordena junto al anterior">relativo</span>';
    let s = '';
    const key = inf.key;
    if (Math.abs(key) > 50 * 365.25) { const y = Math.floor(key / 365.25); const m = Math.floor((key - y * 365.25) / 30.44); s = (inf.parsed.kind === 'abs' && inf.parsed.year != null && !inf.approx ? ['ene', 'feb', 'mar', 'abr', 'may', 'jun', 'jul', 'ago', 'sep', 'oct', 'nov', 'dic'][Math.max(0, Math.min(11, m))] + ' ' : '') + (y < 0 ? -y + ' a. C.' : y); }
    else s = 'día ' + (Math.round(key * 10) / 10);
    return '<span class="tl-key' + (inf.approx ? ' approx' : '') + '">' + (inf.approx ? '≈ ' : '') + escapeHTML(String(s)) + '</span>';
  }
  function renderOrder() {
    const box = $('#tlOrder'); const p = U.P(); const f = prefs();
    if (st.sortable) { try { st.sortable.destroy(); } catch (_) {} st.sortable = null; }
    const jumpTo = new Map(st.data.jumps.map(j => [j.to, j]));
    const hl = new Set();
    if (f.entity && st.appearances.get(f.entity)) st.appearances.get(f.entity).forEach(id => hl.add(id));
    if (f.chapter) { const ch = Model.chapter(p, f.chapter); if (ch) ch.blocks.forEach(id => hl.add(id)); }
    box.innerHTML = '<div class="tl-order-head"><div><b>Orden de la historia</b> · ' + (st.data.mode === 'manual' ? '<span class="tl-mode manual">manual</span>' : '<span class="tl-mode">automático, según los momentos</span>') + '</div>' +
      '<span class="hint">Escribí cuándo pasa cada bloque: «1987», «marzo de 1987», «día 3», «tres años antes», «al día siguiente», «mientras tanto». Arrastrá las filas para ordenarlas a mano.</span>' +
      (st.data.mode === 'manual' ? '<button id="tlAuto">Volver a ordenar por los momentos</button>' : '') + '</div>' +
      '<div class="tl-order-body"><ol id="tlList" class="tl-list">' + st.data.story.map(id => {
        const b = p.blocks[id]; const inf = st.data.info.get(id); const j = jumpTo.get(id);
        const ci = chapterIndex(inf.chapterId);
        return '<li data-id="' + id + '" class="' + (hl.size && !hl.has(id) ? 'dim' : '') + '"><span class="tl-handle" title="Arrastrar">⋮⋮</span>' +
          '<i style="background:' + chapterColor(ci) + '"></i><span class="tl-ch">' + escapeHTML(chapterTitle(id)) + ' · ' + (st.data.rIndex.get(id) + 1) + '</span>' +
          '<button class="tl-label" data-open="' + id + '">' + escapeHTML(label(id)) + '</button>' +
          '<input class="tl-when" data-when="' + id + '" value="' + escapeHTML((b.story && b.story.when) || '') + '" placeholder="¿cuándo pasa?">' + interp(id) +
          (j ? '<span class="tl-jump ' + j.dir + '" title="Salto en la lectura">' + (j.dir === 'atras' ? '↶' : '↷') + (j.dist ? ' ' + escapeHTML(j.dist) : '') + '</span>' : '') + '</li>';
      }).join('') + '</ol>' +
      '<aside class="tl-jumps"><h4>Saltos en la lectura (' + st.data.jumps.length + ')</h4>' +
      (st.data.jumps.length ? '<ul>' + st.data.jumps.map(j => '<li><button data-open="' + j.to + '"><b>' + (j.dir === 'atras' ? '↶ atrás' : '↷ adelante') + (j.dist ? ' ' + escapeHTML(j.dist) : '') + '</b><span>' + escapeHTML(chapterTitle(j.to)) + ': ' + escapeHTML(label(j.to)) + '</span></button></li>').join('') + '</ul>' : '<p class="hint">La historia se cuenta en orden: no hay saltos. Cuando escribas momentos que van hacia atrás o hacia adelante, aparecen acá.</p>') +
      '</aside></div>';
    $$('[data-open]', box).forEach(b => b.addEventListener('click', () => openBlock(b.dataset.open)));
    $$('.tl-when', box).forEach(inp => {
      inp.addEventListener('keydown', e => { if (e.key === 'Enter') { e.preventDefault(); inp.blur(); } });
      inp.addEventListener('change', () => {
        const b = p.blocks[inp.dataset.when]; if (!b) return;
        b.story = Object.assign({ order: null }, b.story, { when: inp.value.trim() });
        S.saver.markProject();
        if (inp.dataset.when === S.current) $('#blockWhen').value = b.story.when;
        const keepFocusNext = inp.closest('li').nextElementSibling;
        recompute(); renderOrder();
        const next = keepFocusNext && $('.tl-when[data-when="' + keepFocusNext.dataset.id + '"]', box);
        if (next && document.activeElement === document.body) next.focus();
      });
    });
    const auto = $('#tlAuto', box); if (auto) auto.addEventListener('click', () => { T.setAuto(p); S.saver.markProject(); recompute(); renderOrder(); });
    if (window.Sortable) st.sortable = window.Sortable.create($('#tlList', box), {
      handle: '.tl-handle', animation: 150, ghostClass: 'drop-ghost-light',
      onEnd: () => { const order = $$('#tlList li', box).map(li => li.dataset.id); T.setManual(p, order); S.saver.markProject(); setTimeout(() => { recompute(); renderOrder(); }, 0); }
    });
  }

  /* ---------- Mostrar ---------- */
  function render() {
    const f = prefs();
    renderToolbar();
    const orden = f.mode === 'orden';
    $('#tlStage').hidden = orden; $('#tlOrder').hidden = !orden;
    if (orden) renderOrder(); else { resize(); requestDraw(); }
  }
  function show() {
    st.visible = true;
    if (!st.bound) {
      st.canvas = $('#tlCanvas'); st.ctx = st.canvas.getContext ? st.canvas.getContext('2d') : null;
      bindCanvas(); st.bound = true;
      if (window.ResizeObserver) new ResizeObserver(() => { if (st.visible && prefs().mode !== 'orden') resize(); }).observe($('#tlStage'));
    }
    readColors(); recompute(); render();
  }
  function hide() { st.visible = false; tip(null); }
  U.hooks.change.push(() => { if (!st.visible) return; clearTimeout(st.timer); st.timer = setTimeout(() => { recompute(); if (prefs().mode === 'orden') { if (!document.activeElement || !document.activeElement.classList.contains('tl-when')) renderOrder(); } else { renderToolbar(); requestDraw(); } }, 300); });
  U.hooks.close.push(() => { st.data = null; st.arcs = []; st.k = 1; st.tx = 0; hide(); });

  U.timeline = { show, hide, state: st, recompute, render, readColors: () => { if (st.visible) { readColors(); requestDraw(); } }, fit };
})();
