/* ===================================================================
 * Tesela — vista Mapa (grafo de fuerzas en canvas, estilo Obsidian) y fichas
 * =================================================================== */
(function () {
  'use strict';
  const EN = window.EN, U = EN.ui, G = EN.Graph, d3 = window.ENLib.d3;
  const { Model } = EN;
  const { escapeHTML, fmtNum, norm, countWords } = EN.util;
  const S = U.S, $ = U.$, $$ = U.$$;

  const FILTERS = [['chapter', 'Capítulos'], ['block', 'Bloques']].concat(G.TYPES.map(t => [t.id, t.plural])).concat([['ghost', 'Sin ficha']]);
  const st = {
    graph: null, nodes: [], links: [], byId: new Map(), neighbors: new Map(), sim: null,
    k: 1, tx: 0, ty: 0, w: 0, h: 0, dpr: 1, ctx: null, colors: null,
    hover: null, selected: null, query: '', matches: null, drag: null, raf: 0, visible: false,
    rebuildTimer: null, fitted: false
  };
  function filters() {
    if (!S.prefs.graph) S.prefs.graph = {};
    const f = S.prefs.graph;
    for (const [k] of FILTERS) if (!(k in f)) f[k] = true;
    if (!('structure' in f)) f.structure = true;
    return f;
  }

  /* ---------- Datos del grafo ---------- */
  function passes(n) {
    const f = filters();
    if (n.kind === 'entity') return f[n.type] !== false;
    return f[n.kind] !== false;
  }
  function radius(n) {
    if (n.kind === 'chapter') return 10;
    if (n.kind === 'block') return Math.min(9, 3.5 + Math.sqrt(n.words || 0) / 9);
    if (n.kind === 'entity') return Math.min(13, 6 + n.degree * 0.6);
    return 4;
  }
  function seed(n) {
    const pos = U.P().graph.positions[n.id];
    if (pos) { n.x = pos.x; n.y = pos.y; if (pos.pin) { n.fx = pos.x; n.fy = pos.y; } return; }
    const ch = n.chapterId && st.byId.get(n.chapterId);
    if (ch && ch.x != null) { n.x = ch.x + (Math.random() - .5) * 60; n.y = ch.y + (Math.random() - .5) * 60; return; }
    const a = Math.random() * Math.PI * 2, r = 80 + Math.random() * 260;
    n.x = Math.cos(a) * r; n.y = Math.sin(a) * r;
  }
  function rebuild(reheat) {
    if (!U.P()) return;
    const old = st.byId;
    st.graph = G.build(U.P(), U.textOf);
    const nodes = []; const byId = new Map();
    for (const n of st.graph.nodes) {
      if (!passes(n)) continue;
      let node = old.get(n.id);
      const isNew = !node;
      node = Object.assign(node || {}, n);
      node.r = radius(node);
      byId.set(node.id, node); nodes.push(node);
      node._new = isNew;
    }
    st.byId = byId;
    // primero capítulos (para ubicar bloques nuevos cerca de su capítulo)
    nodes.filter(n => n._new && n.kind === 'chapter').forEach(seed);
    nodes.filter(n => n._new && n.kind !== 'chapter').forEach(seed);
    const anyNew = nodes.some(n => n._new && !U.P().graph.positions[n.id]);
    st.nodes = nodes;
    st.links = st.graph.links.filter(l => byId.has(l.source) && byId.has(l.target)).map(l => Object.assign({}, l));
    st.neighbors = new Map(nodes.map(n => [n.id, new Set()]));
    for (const l of st.links) { if (l.kind === 'structure' && !filters().structure) continue; st.neighbors.get(l.source).add(l.target); st.neighbors.get(l.target).add(l.source); }
    if (st.selected) st.selected = byId.get(st.selected.id) || null;
    if (st.hover) st.hover = byId.get(st.hover.id) || null;
    updateMatches();
    ensureSim();
    st.sim.nodes(nodes);
    st.sim.force('link').links(st.links);
    st.sim.force('collide').radius(n => n.r + 3);
    const hasSaved = nodes.length && nodes.every(n => U.P().graph.positions[n.id]);
    st.sim.alpha(anyNew ? (hasSaved ? 0.5 : 1) : (reheat ? 0.3 : Math.max(st.sim.alpha(), 0.05))).restart();
    renderChips();
    requestDraw();
  }
  function ensureSim() {
    if (st.sim) return;
    st.sim = d3.forceSimulation()
      .alphaDecay(0.035).velocityDecay(0.38)
      .force('link', d3.forceLink().id(d => d.id)
        .distance(l => l.kind === 'structure' ? 32 : l.kind === 'manual' ? 90 : 70)
        .strength(l => l.kind === 'structure' ? (filters().structure ? 0.55 : 0.35) : l.kind === 'manual' ? 0.2 : Math.min(0.4, 0.1 + 0.05 * (l.count || 1))))
      .force('charge', d3.forceManyBody().strength(n => n.kind === 'chapter' ? -240 : n.kind === 'entity' ? -90 - n.degree * 5 : -45).theta(0.9).distanceMax(650))
      .force('x', d3.forceX(0).strength(0.03))
      .force('y', d3.forceY(0).strength(0.03))
      .force('collide', d3.forceCollide(n => n.r + 3).iterations(1))
      .on('tick', requestDraw)
      .on('end', savePositions);
    if (!st.visible) st.sim.stop();
  }
  function savePositions() {
    const p = U.P(); if (!p || !st.nodes.length) return;
    const pos = p.graph.positions; let changed = false;
    for (const n of st.nodes) {
      const v = { x: Math.round(n.x), y: Math.round(n.y) }; if (n.fx != null) v.pin = 1;
      const o = pos[n.id];
      if (!o || Math.abs(o.x - v.x) > 1 || Math.abs(o.y - v.y) > 1 || !!o.pin !== !!v.pin) { pos[n.id] = v; changed = true; }
    }
    const ghosts = new Set(st.graph.nodes.filter(n => n.kind === 'ghost').map(n => n.id));
    for (const id of Object.keys(pos)) {
      const alive = p.blocks[id] || p.chapters.some(c => c.id === id) || p.entities.some(e => e.id === id) || ghosts.has(id);
      if (!alive) { delete pos[id]; changed = true; }
    }
    if (changed) S.saver.markProject();
  }
  function scheduleRebuild() {
    if (!st.visible) { st.stale = true; return; }
    clearTimeout(st.rebuildTimer); st.rebuildTimer = setTimeout(() => { rebuild(false); if (st.selected) renderPanel(); }, 400);
  }
  U.hooks.change.push(() => { S.resolver = null; scheduleRebuild(); refreshEditorDecorations(); });
  U.hooks.close.push(() => { if (st.sim) st.sim.stop(); st.sim = null; st.byId = new Map(); st.nodes = []; st.links = []; st.selected = null; st.hover = null; st.fitted = false; closePanel(); });

  /* ---------- Colores ---------- */
  function readColors() {
    const cs = getComputedStyle(document.documentElement);
    const v = k => (cs.getPropertyValue(k) || '').trim();
    st.colors = { sheet: v('--sheet') || '#fff', ink: v('--ink') || '#222', muted: v('--ink-muted') || '#888', accent: v('--accent') || '#56577E', line: v('--line') || '#ddd' };
  }
  function nodeColor(n) {
    if (n.kind === 'chapter') return st.colors.accent;
    if (n.kind === 'block') return st.colors.muted;
    if (n.kind === 'entity') return G.typeOf(n.type).color;
    return st.colors.muted;
  }

  /* ---------- Dibujo (canvas, en coordenadas de pantalla) ---------- */
  function requestDraw() { if (!st.raf && st.visible) st.raf = requestAnimationFrame(draw); }
  const sx = x => x * st.k + st.tx, sy = y => y * st.k + st.ty;
  function draw() {
    st.raf = 0;
    const ctx = st.ctx; if (!ctx || !st.colors) return;
    ctx.setTransform(st.dpr, 0, 0, st.dpr, 0, 0);
    ctx.clearRect(0, 0, st.w, st.h);
    const focus = st.drag && st.drag.mode === 'node' && st.drag.moved ? st.drag.node : (st.hover || st.selected);
    const nb = focus ? st.neighbors.get(focus.id) : null;
    const isDim = n => (nb && n !== focus && !nb.has(n.id)) || (st.matches && !st.matches.has(n.id));
    const showStructure = filters().structure;
    const k = st.k;
    // aristas
    const groups = [['structure', st.colors.line, 1, []], ['mention', st.colors.muted, 1, []], ['manual', st.colors.accent, 1.6, []]];
    const active = [];
    for (const l of st.links) {
      if (l.kind === 'structure' && !showStructure) continue;
      const a = l.source, b = l.target; if (a.x == null || b.x == null) continue;
      const on = focus && (a === focus || b === focus);
      if (on) { active.push(l); continue; }
      const g = groups.find(x => x[0] === l.kind);
      g[3].push(l, isDim(a) || isDim(b));
    }
    for (const [kind, color, width, arr] of groups) {
      for (const pass of [true, false]) {
        ctx.beginPath();
        for (let i = 0; i < arr.length; i += 2) { if (arr[i + 1] !== pass) continue; const l = arr[i]; ctx.moveTo(sx(l.source.x), sy(l.source.y)); ctx.lineTo(sx(l.target.x), sy(l.target.y)); }
        ctx.strokeStyle = color; ctx.globalAlpha = pass ? 0.08 : (kind === 'structure' ? 0.55 : kind === 'mention' ? 0.45 : 0.75);
        ctx.lineWidth = width; ctx.setLineDash(kind === 'manual' ? [5, 4] : []); ctx.stroke();
      }
    }
    ctx.setLineDash([]);
    for (const l of active) {
      ctx.beginPath(); ctx.moveTo(sx(l.source.x), sy(l.source.y)); ctx.lineTo(sx(l.target.x), sy(l.target.y));
      ctx.strokeStyle = l.kind === 'manual' ? st.colors.accent : nodeColor(focus === l.source ? l.target : l.source);
      ctx.globalAlpha = 0.95; ctx.lineWidth = l.kind === 'manual' ? 2.2 : 1.8; ctx.setLineDash(l.kind === 'manual' ? [5, 4] : []); ctx.stroke();
    }
    ctx.setLineDash([]);
    // flechas de las conexiones manuales y sus etiquetas
    ctx.font = '11px "Segoe UI", system-ui, sans-serif'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    for (const l of st.links) {
      if (l.kind !== 'manual' || !l.label) continue;
      const on = focus && (l.source === focus || l.target === focus);
      if (!on && k < 0.85) continue;
      if (!on && (isDim(l.source) || isDim(l.target))) continue;
      const mx = (sx(l.source.x) + sx(l.target.x)) / 2, my = (sy(l.source.y) + sy(l.target.y)) / 2;
      ctx.globalAlpha = 1; ctx.lineWidth = 3; ctx.strokeStyle = st.colors.sheet; ctx.strokeText(l.label, mx, my);
      ctx.fillStyle = st.colors.accent; ctx.fillText(l.label, mx, my);
    }
    // nodos
    for (const n of st.nodes) {
      if (n.x == null) continue;
      const x = sx(n.x), y = sy(n.y);
      if (x < -40 || y < -40 || x > st.w + 40 || y > st.h + 40) continue;
      const r = Math.max(2.5, n.r * Math.min(1.6, Math.max(0.55, k)));
      ctx.globalAlpha = isDim(n) ? 0.15 : 1;
      ctx.beginPath(); ctx.arc(x, y, r, 0, Math.PI * 2);
      if (n.kind === 'ghost') { ctx.strokeStyle = st.colors.muted; ctx.lineWidth = 1.4; ctx.setLineDash([2, 2]); ctx.stroke(); ctx.setLineDash([]); }
      else { ctx.fillStyle = nodeColor(n); ctx.fill(); }
      if (n === st.selected || (st.matches && st.matches.has(n.id))) { ctx.beginPath(); ctx.arc(x, y, r + 3.5, 0, Math.PI * 2); ctx.strokeStyle = st.colors.accent; ctx.lineWidth = 2; ctx.stroke(); }
      if (n.fx != null && k > 0.6) { ctx.fillStyle = st.colors.sheet; ctx.beginPath(); ctx.arc(x, y, Math.max(1.2, r * 0.3), 0, Math.PI * 2); ctx.fill(); }
    }
    // etiquetas
    ctx.textAlign = 'center'; ctx.textBaseline = 'top';
    for (const n of st.nodes) {
      if (n.x == null) continue;
      const on = n === focus || (nb && nb.has(n.id)) || n === st.selected || (st.matches && st.matches.has(n.id));
      const show = on || (n.kind === 'chapter' && k > 0.3) || (n.kind === 'entity' && k > 0.5) || (n.kind === 'ghost' && k > 0.9) || (n.kind === 'block' && k > 1.4);
      if (!show) continue;
      if (!on && isDim(n)) continue;
      const x = sx(n.x), y = sy(n.y) + Math.max(2.5, n.r * Math.min(1.6, Math.max(0.55, k))) + 3;
      const label = n.label.length > 42 ? n.label.slice(0, 40) + '…' : n.label;
      ctx.font = (n.kind === 'chapter' ? '600 12.5px' : n === focus ? '600 12px' : '12px') + ' "Segoe UI", system-ui, sans-serif';
      ctx.globalAlpha = 1; ctx.lineWidth = 3.5; ctx.strokeStyle = st.colors.sheet; ctx.strokeText(label, x, y);
      ctx.fillStyle = n.kind === 'ghost' ? st.colors.muted : st.colors.ink; ctx.fillText(label, x, y);
    }
    // línea mientras se conecta con Shift+arrastrar
    if (st.drag && st.drag.mode === 'connect') {
      ctx.globalAlpha = 0.9; ctx.strokeStyle = st.colors.accent; ctx.lineWidth = 2; ctx.setLineDash([5, 4]);
      ctx.beginPath(); ctx.moveTo(sx(st.drag.from.x), sy(st.drag.from.y)); ctx.lineTo(st.drag.x, st.drag.y); ctx.stroke(); ctx.setLineDash([]);
    }
    ctx.globalAlpha = 1;
  }

  /* ---------- Interacción ---------- */
  function toWorld(px, py) { return [(px - st.tx) / st.k, (py - st.ty) / st.k]; }
  function nodeAt(px, py) {
    let best = null, bd = Infinity;
    for (let i = st.nodes.length - 1; i >= 0; i--) {
      const n = st.nodes[i]; if (n.x == null) continue;
      const r = Math.max(2.5, n.r * Math.min(1.6, Math.max(0.55, st.k))) + 4;
      const dx = sx(n.x) - px, dy = sy(n.y) - py, d = dx * dx + dy * dy;
      if (d <= r * r && d < bd) { best = n; bd = d; }
    }
    return best;
  }
  function localXY(e) { const r = st.canvas.getBoundingClientRect(); return [e.clientX - r.left, e.clientY - r.top]; }
  function tip(n, px, py) {
    const t = $('#gTip');
    if (!n) { t.hidden = true; return; }
    const kind = n.kind === 'chapter' ? 'Capítulo' : n.kind === 'block' ? 'Bloque' : n.kind === 'entity' ? G.typeOf(n.type).name : 'Sin ficha todavía';
    const extra = n.kind === 'block' || n.kind === 'chapter' ? ' · ' + U.plural(n.words || 0, 'palabra', 'palabras') : n.degree ? ' · ' + U.plural(n.degree, 'conexión', 'conexiones') : '';
    t.innerHTML = '<b>' + escapeHTML(n.label) + '</b><span>' + kind + extra + '</span>';
    t.hidden = false;
    t.style.left = Math.min(st.w - 220, px + 14) + 'px'; t.style.top = (py + 14) + 'px';
  }
  function bindCanvas() {
    const c = st.canvas;
    const ptrs = new Map(); // dedos apoyados: pellizco = zoom
    const pinchInfo = () => { const [a, b] = [...ptrs.values()]; return { d: Math.hypot(a.x - b.x, a.y - b.y) || 1, cx: (a.x + b.x) / 2, cy: (a.y + b.y) / 2 }; };
    c.addEventListener('pointerdown', e => {
      if (e.pointerType === 'touch') {
        const [x, y] = localXY(e); ptrs.set(e.pointerId, { x, y });
        if (ptrs.size === 2) {
          const d0 = st.drag; if (d0 && d0.mode === 'node' && d0.moved) { st.sim.alphaTarget(0); d0.node.pinned = true; savePositions(); }
          const i = pinchInfo(); st.drag = { mode: 'pinch', d0: i.d, k0: st.k, wx: (i.cx - st.tx) / st.k, wy: (i.cy - st.ty) / st.k };
          try { c.setPointerCapture(e.pointerId); } catch (_) {}
          tip(null); return;
        }
        if (ptrs.size > 2) return;
      }
      if (e.button !== 0) return;
      const [px, py] = localXY(e); const n = nodeAt(px, py);
      try { c.setPointerCapture(e.pointerId); } catch (_) {}
      if (n && e.shiftKey) st.drag = { mode: 'connect', from: n, x: px, y: py };
      else if (n) st.drag = { mode: 'node', node: n, px, py, moved: false, wasPinned: n.fx != null };
      else st.drag = { mode: 'pan', px, py, tx0: st.tx, ty0: st.ty, moved: false };
      tip(null);
    });
    c.addEventListener('pointermove', e => {
      const [px, py] = localXY(e);
      if (ptrs.has(e.pointerId)) ptrs.set(e.pointerId, { x: px, y: py });
      const d = st.drag;
      if (d && d.mode === 'pinch') {
        if (ptrs.size < 2) return;
        const i = pinchInfo();
        const k = Math.max(0.06, Math.min(4, d.k0 * i.d / d.d0));
        st.k = k; st.tx = i.cx - d.wx * k; st.ty = i.cy - d.wy * k;
        requestDraw(); return;
      }
      if (!d) {
        if (e.pointerType === 'touch') return;
        const n = nodeAt(px, py);
        if (n !== st.hover) { st.hover = n; requestDraw(); }
        c.style.cursor = n ? 'pointer' : 'grab';
        tip(n, px, py);
        return;
      }
      if (d.mode === 'pan') { st.tx = d.tx0 + px - d.px; st.ty = d.ty0 + py - d.py; d.moved = d.moved || Math.abs(px - d.px) + Math.abs(py - d.py) > 3; c.style.cursor = 'grabbing'; requestDraw(); }
      else if (d.mode === 'node') {
        if (!d.moved && Math.abs(px - d.px) + Math.abs(py - d.py) < 4) return;
        d.moved = true;
        const [wx, wy] = toWorld(px, py); d.node.fx = wx; d.node.fy = wy;
        st.sim.alphaTarget(0.2).restart();
      } else if (d.mode === 'connect') { d.x = px; d.y = py; st.hover = nodeAt(px, py); requestDraw(); }
    });
    const end = e => {
      ptrs.delete(e.pointerId);
      if (st.drag && st.drag.mode === 'pinch') { if (!ptrs.size) st.drag = null; return; }
      const d = st.drag; st.drag = null; if (!d) return;
      const [px, py] = localXY(e);
      if (d.mode === 'node') {
        st.sim.alphaTarget(0);
        if (!d.moved) { select(d.node); }
        else { d.node.pinned = true; savePositions(); st.sim.alpha(Math.max(st.sim.alpha(), 0.05)).restart(); }
      } else if (d.mode === 'pan' && !d.moved) { select(null); }
      else if (d.mode === 'connect') {
        const to = nodeAt(px, py);
        if (to && to !== d.from) connectDialog(d.from.id, to.id);
      }
      requestDraw();
    };
    c.addEventListener('pointerup', end);
    c.addEventListener('pointercancel', end);
    c.addEventListener('mouseleave', () => { if (!st.drag) { st.hover = null; tip(null); requestDraw(); } });
    c.addEventListener('dblclick', e => {
      const [px, py] = localXY(e); const n = nodeAt(px, py); if (!n) return;
      if (n.kind === 'block') openBlock(n.id);
      else if (n.kind === 'chapter') { const ch = Model.chapter(U.P(), n.id); if (ch && ch.blocks[0]) openBlock(ch.blocks[0]); }
    });
    c.addEventListener('wheel', e => {
      e.preventDefault();
      const [px, py] = localXY(e);
      const f = Math.exp(-e.deltaY * (e.ctrlKey ? 0.01 : 0.0016));
      const k = Math.max(0.06, Math.min(4, st.k * f));
      st.tx = px - (px - st.tx) * (k / st.k); st.ty = py - (py - st.ty) * (k / st.k); st.k = k;
      requestDraw();
    }, { passive: false });
  }
  function resize() {
    const stage = $('#gStage'); if (!stage || !st.canvas) return;
    const r = stage.getBoundingClientRect();
    const w = Math.max(100, r.width || stage.clientWidth || 800), h = Math.max(100, r.height || stage.clientHeight || 600);
    const wasEmpty = !st.w;
    if (st.w && !st.fitted) { st.tx += (w - st.w) / 2; st.ty += (h - st.h) / 2; }
    st.w = w; st.h = h; st.dpr = window.devicePixelRatio || 1;
    st.canvas.width = Math.round(w * st.dpr); st.canvas.height = Math.round(h * st.dpr);
    st.canvas.style.width = w + 'px'; st.canvas.style.height = h + 'px';
    if (wasEmpty) { st.tx = w / 2; st.ty = h / 2; }
    requestDraw();
  }
  function fit(animate) {
    const ns = st.nodes.filter(n => n.x != null); if (!ns.length) return;
    let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
    for (const n of ns) { x0 = Math.min(x0, n.x); y0 = Math.min(y0, n.y); x1 = Math.max(x1, n.x); y1 = Math.max(y1, n.y); }
    const k = Math.max(0.06, Math.min(2, Math.min(st.w / (x1 - x0 + 120), st.h / (y1 - y0 + 120))));
    st.k = k; st.tx = st.w / 2 - (x0 + x1) / 2 * k; st.ty = st.h / 2 - (y0 + y1) / 2 * k;
    st.fitted = true;
    requestDraw();
  }
  function centerOn(n) {
    if (!n || n.x == null) return;
    if (st.k < 0.7) st.k = 1;
    st.tx = st.w / 2 - n.x * st.k - (st.selected && !$('#gPanel').hidden ? 0 : 0); st.ty = st.h / 2 - n.y * st.k;
    requestDraw();
  }

  /* ---------- Búsqueda y filtros ---------- */
  function updateMatches() {
    const q = norm(st.query);
    st.matches = q ? new Set(st.nodes.filter(n => norm(n.label).includes(q)).map(n => n.id)) : null;
  }
  function renderChips() {
    const box = $('#gFilters'); if (!box || !st.graph) return;
    const counts = {};
    for (const n of st.graph.nodes) { const key = n.kind === 'entity' ? n.type : n.kind; counts[key] = (counts[key] || 0) + 1; }
    const f = filters();
    const color = key => key === 'chapter' ? 'var(--accent)' : key === 'block' ? 'var(--ink-muted)' : key === 'ghost' ? 'transparent' : G.typeOf(key).color;
    box.innerHTML = FILTERS.filter(([k]) => counts[k] || ['chapter', 'block'].includes(k)).map(([k, name]) =>
      '<button class="chip' + (f[k] !== false ? ' on' : '') + '" data-f="' + k + '"><i style="background:' + color(k) + (k === 'ghost' ? ';border:1px dashed var(--ink-muted)' : '') + '"></i>' + name + ' <span>' + fmtNum(counts[k] || 0) + '</span></button>').join('') +
      '<button class="chip' + (f.structure ? ' on' : '') + '" data-f="structure" title="Líneas entre cada capítulo y sus bloques">Estructura</button>';
    $$('button', box).forEach(b => b.addEventListener('click', () => { f[b.dataset.f] = !(f[b.dataset.f] !== false); U.savePrefs(); rebuild(true); }));
  }

  /* ---------- Selección y ficha lateral ---------- */
  function select(n) {
    st.selected = n; requestDraw();
    if (n) renderPanel(); else closePanel();
  }
  function closePanel() { const p = $('#gPanel'); if (p) { p.hidden = true; p.innerHTML = ''; } }
  function nodeName(id) {
    const n = st.graph && st.graph.nodes.find(x => x.id === id);
    return n ? n.label : id.startsWith('g:') ? id.slice(2) : '?';
  }
  function nodeKindLabel(id) {
    const n = st.graph && st.graph.nodes.find(x => x.id === id); if (!n) return '';
    return n.kind === 'chapter' ? 'Capítulo' : n.kind === 'block' ? 'Bloque' : n.kind === 'entity' ? G.typeOf(n.type).name : 'Sin ficha';
  }
  function chipList(ids) {
    if (!ids.length) return '<span class="muted">—</span>';
    return ids.map(id => {
      const n = st.graph.nodes.find(x => x.id === id);
      const col = !n ? 'var(--ink-muted)' : n.kind === 'entity' ? G.typeOf(n.type).color : n.kind === 'chapter' ? 'var(--accent)' : 'var(--ink-muted)';
      return '<button class="gp-link" data-go="' + escapeHTML(id) + '"><i style="background:' + col + '"></i>' + escapeHTML(nodeName(id)) + '</button>';
    }).join('');
  }
  function connectionsHTML(rel) {
    const rows = rel.manual.map(m => '<li><span class="gp-arrow">' + (m.outgoing ? '→' : '←') + '</span><button class="gp-link" data-go="' + escapeHTML(m.other) + '">' + escapeHTML(nodeName(m.other)) + '</button>' + (m.label ? ' <span class="gp-label">' + escapeHTML(m.label) + '</span>' : '') + '<button class="gp-x" data-delconn="' + m.connId + '" title="Quitar conexión">×</button></li>').join('');
    return '<ul class="gp-conns">' + (rows || '<li class="muted">Sin conexiones manuales.</li>') + '</ul>' +
      '<div class="gp-add"><input id="gpTarget" list="gpTargets" placeholder="Conectar con…"><input id="gpLabel" placeholder="Etiqueta (opcional)"><button id="gpConnect">Conectar</button></div>' +
      '<datalist id="gpTargets">' + st.graph.nodes.filter(n => n.kind !== 'ghost').map(n => '<option value="' + escapeHTML(n.label + ' · ' + nodeKindLabel(n.id)) + '"></option>').join('') + '</datalist>' +
      '<p class="hint gp-tip">También: Shift + arrastrar de un nodo a otro.</p>';
  }
  function renderPanel() {
    const n = st.selected; const panel = $('#gPanel'); if (!n || !panel) return;
    const p = U.P();
    const rel = G.relations(st.graph, n.id);
    let html = '<button class="gp-close" title="Cerrar (Esc)">×</button>';
    if (n.kind === 'block') {
      const b = p.blocks[n.id]; const ch = Model.chapterOf(p, n.id);
      const excerpt = EN.util.wikiDisplay(U.textOf(n.id)).replace(/[#>*_~`\\]/g, '').replace(/\n+/g, ' ').trim();
      html += '<div class="gp-kind">Bloque</div><h3>' + escapeHTML(n.label) + '</h3>' +
        '<div class="gp-meta">' + escapeHTML(ch ? ch.title : '') + ' · ' + U.plural(n.words, 'palabra', 'palabras') + (b.story && b.story.when ? ' · ' + escapeHTML(b.story.when) : '') + '</div>' +
        '<p class="gp-excerpt">' + escapeHTML(excerpt.slice(0, 320)) + (excerpt.length > 320 ? '…' : '') + '</p>' +
        '<button class="primary" id="gpOpen">Abrir en el editor</button>' +
        '<h4>Menciona</h4><div class="gp-chips">' + chipList(rel.mentions) + '</div>' +
        '<h4>Lo mencionan</h4><div class="gp-chips">' + chipList(rel.mentionedBy) + '</div>' +
        '<h4>Conexiones</h4>' + connectionsHTML(rel);
    } else if (n.kind === 'chapter') {
      const ch = Model.chapter(p, n.id);
      html += '<div class="gp-kind">Capítulo</div><h3>' + escapeHTML(n.label) + '</h3><div class="gp-meta">' + U.plural(ch.blocks.length, 'bloque', 'bloques') + ' · ' + U.plural(n.words, 'palabra', 'palabras') + '</div>' +
        '<h4>Bloques</h4><div class="gp-chips">' + chipList(ch.blocks) + '</div>' +
        '<h4>Lo mencionan</h4><div class="gp-chips">' + chipList(rel.mentionedBy) + '</div>' +
        '<h4>Conexiones</h4>' + connectionsHTML(rel);
    } else if (n.kind === 'entity') {
      const e = G.entity(p, n.id);
      const appears = rel.mentionedBy.filter(id => p.blocks[id]);
      const words = appears.length;
      html += '<div class="gp-kind" style="color:' + G.typeOf(e.type).color + '">Ficha · ' + G.typeOf(e.type).name + '</div>' +
        '<input id="gpName" class="gp-name" value="' + escapeHTML(e.name) + '" title="Nombre (al cambiarlo se actualizan sus menciones [[…]])">' +
        '<div class="gp-row"><select id="gpType">' + G.TYPES.map(t => '<option value="' + t.id + '"' + (t.id === e.type ? ' selected' : '') + '>' + t.name + '</option>').join('') + '</select>' +
        '<input id="gpAliases" placeholder="Otros nombres, separados por coma" value="' + escapeHTML(e.aliases.join(', ')) + '" title="Un [[alias]] también enlaza a esta ficha"></div>' +
        '<textarea id="gpNotes" placeholder="Notas de la ficha: rasgos, historia, dudas… También acepta [[enlaces]].">' + escapeHTML(e.notes) + '</textarea>' +
        '<h4>Aparece en ' + (words ? '(' + words + ')' : '') + '</h4><div class="gp-chips">' + chipList(appears) + '</div>' +
        '<h4>Menciona</h4><div class="gp-chips">' + chipList(rel.mentions) + '</div>' +
        (rel.mentionedBy.some(id => !p.blocks[id]) ? '<h4>Otras fichas que la mencionan</h4><div class="gp-chips">' + chipList(rel.mentionedBy.filter(id => !p.blocks[id])) + '</div>' : '') +
        '<h4>Conexiones</h4>' + connectionsHTML(rel) +
        '<div class="gp-danger"><button id="gpDelete" class="danger">Borrar ficha</button></div>';
    } else {
      html += '<div class="gp-kind">Enlace sin ficha</div><h3>' + escapeHTML(n.label) + '</h3>' +
        '<p class="hint">Aparece escrito como [[' + escapeHTML(n.label) + ']] pero todavía no hay una ficha con ese nombre.</p>' +
        '<div class="gp-row gp-create">' + G.TYPES.map(t => '<button data-create="' + t.id + '"><i style="background:' + t.color + '"></i>' + t.name + '</button>').join('') + '</div>' +
        '<h4>Lo mencionan</h4><div class="gp-chips">' + chipList(rel.mentionedBy) + '</div>';
    }
    panel.innerHTML = html; panel.hidden = false;
    $('.gp-close', panel).addEventListener('click', () => select(null));
    $$('[data-go]', panel).forEach(b => b.addEventListener('click', () => {
      const id = b.dataset.go;
      const target = st.byId.get(id);
      if (target) { select(target); centerOn(target); }
      else if (U.P().blocks[id]) openBlock(id);
    }));
    $$('[data-delconn]', panel).forEach(b => b.addEventListener('click', () => { G.removeConnection(U.P(), b.dataset.delconn); changed(); }));
    const conn = $('#gpConnect', panel);
    if (conn) {
      const go = () => {
        const v = $('#gpTarget', panel).value.trim(); if (!v) return;
        const target = st.graph.nodes.find(x => x.kind !== 'ghost' && (x.label + ' · ' + nodeKindLabel(x.id)) === v) || st.graph.nodes.find(x => x.kind !== 'ghost' && norm(x.label) === norm(v.split(' · ')[0]));
        if (!target) { U.toast('No encontré «' + v + '» en el mapa'); return; }
        G.addConnection(U.P(), n.id, target.id, $('#gpLabel', panel).value); changed();
      };
      conn.addEventListener('click', go);
      $('#gpLabel', panel).addEventListener('keydown', e => { if (e.key === 'Enter') go(); });
    }
    const open = $('#gpOpen', panel); if (open) open.addEventListener('click', () => openBlock(n.id));
    if (n.kind === 'entity') {
      const e = G.entity(p, n.id);
      const nameEl = $('#gpName', panel);
      const commitName = () => { const v = nameEl.value.trim(); if (v && v !== e.name) renameEntity(e, v); else nameEl.value = e.name; };
      nameEl.addEventListener('keydown', ev => { if (ev.key === 'Enter') { ev.preventDefault(); nameEl.blur(); } });
      nameEl.addEventListener('blur', commitName);
      $('#gpType', panel).addEventListener('change', ev => { e.type = ev.target.value; changed(); });
      $('#gpAliases', panel).addEventListener('change', ev => { e.aliases = ev.target.value.split(',').map(x => x.trim()).filter(Boolean); changed(); });
      $('#gpNotes', panel).addEventListener('input', ev => { e.notes = ev.target.value; S.saver.markProject(); });
      $('#gpNotes', panel).addEventListener('change', () => changed());
      $('#gpDelete', panel).addEventListener('click', async () => {
        const ok = await U.confirmModal({ title: 'Borrar ficha', body: '¿Borrar la ficha «' + escapeHTML(e.name) + '»? Sus conexiones manuales se quitan; las menciones [[' + escapeHTML(e.name) + ']] en el texto quedan como enlaces sin ficha. Las notas se conservan en project.json.', ok: 'Borrar', danger: true });
        if (!ok) return;
        G.removeEntity(U.P(), e.id); st.selected = null; closePanel(); changed();
      });
    }
    $$('[data-create]', panel).forEach(b => b.addEventListener('click', () => {
      const e = G.addEntity(U.P(), { name: n.label, type: b.dataset.create });
      const ghostPos = U.P().graph.positions[n.id]; if (ghostPos) U.P().graph.positions[e.id] = { x: ghostPos.x, y: ghostPos.y };
      const gnode = st.byId.get(n.id); if (gnode) { st.byId.set(e.id, Object.assign({}, gnode, { id: e.id })); }
      changed(true);
      setTimeout(() => { const t = st.byId.get(e.id); if (t) select(t); }, 0);
    }));
  }
  // Cambios en fichas o conexiones: guardar y redibujar ya.
  function changed() { S.saver.markProject(); S.resolver = null; rebuild(true); if (st.selected) renderPanel(); refreshEditorDecorations(); }

  function renameEntity(e, newName) {
    U.syncEditorNow();
    const p = U.P(); let total = 0; const touched = [];
    const names = [e.name];
    for (const id of Object.keys(p.blocks)) {
      let t = U.textOf(id), c = 0;
      for (const nm of names) { const r = G.renameInText(t, nm, newName); t = r[0]; c += r[1]; }
      if (c) { S.texts.set(id, t); touched.push(id); total += c; }
    }
    for (const other of p.entities) { const r = G.renameInText(other.notes, e.name, newName); if (r[1]) { other.notes = r[0]; total += r[1]; } }
    const cur = S.current;
    if (touched.includes(cur)) { U.destroyEditor(); S.current = null; }
    for (const id of touched) S.saver.markBlock(id);
    e.name = newName;
    U.recountAll(); U.structureChanged();
    if (touched.includes(cur)) U.selectBlock(cur);
    changed();
    if (total) U.toast('Se actualizaron ' + U.plural(total, 'mención', 'menciones') + ' en el texto');
  }

  function connectDialog(from, to) {
    U.openModal('<h2>Nueva conexión</h2><p><b>' + escapeHTML(nodeName(from)) + '</b> → <b>' + escapeHTML(nodeName(to)) + '</b></p>' +
      '<p><input id="cdLabel" type="text" placeholder="Etiqueta (opcional): «es hermana de», «presagia», «vuelve a»…" autofocus></p>' +
      '<div class="modal-actions"><button data-close="cancel">Cancelar</button><button class="primary" id="cdOk">Conectar</button></div>', (box, close) => {
      const ok = () => { G.addConnection(U.P(), from, to, $('#cdLabel', box).value); close(true); changed(); };
      $('#cdOk', box).addEventListener('click', ok);
      $('#cdLabel', box).addEventListener('keydown', e => { if (e.key === 'Enter') { e.preventDefault(); ok(); } });
    });
  }
  // Ficha nueva (también la usa el autocompletado de [[ en el editor). Devuelve la ficha o null.
  function newEntityDialog(name) {
    return new Promise(resolve => {
      let created = null;
      U.openModal('<h2>Nueva ficha</h2><p><input id="neName" type="text" placeholder="Nombre" value="' + escapeHTML(name || '') + '" autofocus></p>' +
        '<div class="gp-row gp-create" id="neTypes">' + G.TYPES.map((t, i) => '<button data-t="' + t.id + '" class="' + (i === 0 ? 'on' : '') + '"><i style="background:' + t.color + '"></i>' + t.name + '</button>').join('') + '</div>' +
        '<div class="modal-actions"><button data-close="cancel">Cancelar</button><button class="primary" id="neOk">Crear</button></div>', (box, close) => {
        let type = 'personaje';
        $$('#neTypes button', box).forEach(b => b.addEventListener('click', () => { type = b.dataset.t; $$('#neTypes button', box).forEach(x => x.classList.toggle('on', x === b)); }));
        const ok = () => {
          const nm = $('#neName', box).value.trim(); if (!nm) return;
          const exists = U.P().entities.find(x => norm(x.name) === norm(nm));
          created = exists || G.addEntity(U.P(), { name: nm, type });
          close(true); changed();
        };
        $('#neOk', box).addEventListener('click', ok);
        $('#neName', box).addEventListener('keydown', e => { if (e.key === 'Enter') { e.preventDefault(); ok(); } });
      }).then(() => resolve(created));
    });
  }

  function openBlock(id) { U.setView(S.prefs.lastTextView && S.prefs.lastTextView !== 'mapa' ? S.prefs.lastTextView : 'editor'); U.selectBlock(id, { focus: true }); }
  function refreshEditorDecorations() {
    const ed = S.editor; if (!ed || ed.isDestroyed) return;
    try { ed.view.dispatch(ed.state.tr.setMeta('wikiRefresh', true)); } catch (_) {}
  }

  /* ---------- Mostrar / ocultar la vista ---------- */
  function show() {
    st.visible = true;
    if (!st.ctx) {
      st.canvas = $('#gCanvas');
      st.ctx = st.canvas.getContext ? st.canvas.getContext('2d') : null;
      bindCanvas();
      if (window.ResizeObserver) new ResizeObserver(resize).observe($('#gStage'));
      $('#gSearch').addEventListener('input', e => { st.query = e.target.value; updateMatches(); requestDraw(); });
      $('#gSearch').addEventListener('keydown', e => {
        if (e.key === 'Enter' && st.matches && st.matches.size) { const n = st.byId.get(st.matches.values().next().value); select(n); centerOn(n); }
        if (e.key === 'Escape') { e.target.value = ''; st.query = ''; updateMatches(); requestDraw(); }
      });
      $('#gNewEntity').addEventListener('click', async () => { const e = await newEntityDialog(''); if (e) { setTimeout(() => { const n = st.byId.get(e.id); if (n) { select(n); centerOn(n); } }, 30); } });
      $('#gFit').addEventListener('click', () => fit());
      $('#gRelayout').addEventListener('click', () => {
        const pos = U.P().graph.positions;
        for (const n of st.nodes) { delete pos[n.id]; n.fx = null; n.fy = null; const a = Math.random() * 6.28; n.x = Math.cos(a) * 200 * Math.random(); n.y = Math.sin(a) * 200 * Math.random(); }
        S.saver.markProject(); st.fitted = false;
        st.sim.alpha(1).restart(); setTimeout(() => fit(), 1600);
      });
    }
    readColors();
    resize();
    rebuild(false);
    if (!st.fitted) setTimeout(() => fit(), U.P().graph && Object.keys(U.P().graph.positions).length ? 30 : 900);
    st.stale = false;
  }
  function hide() { st.visible = false; if (st.sim) st.sim.stop(); tip(null); }

  document.addEventListener('keydown', e => {
    if (!st.visible || S.modalClose) return;
    if (e.key === 'Escape' && st.selected && !e.target.closest('input, textarea')) { select(null); }
  });

  U.graph = {
    show, hide, rebuild, fit, select: id => { const n = st.byId.get(id); if (n) { select(n); centerOn(n); } return !!n; },
    newEntityDialog, readColors: () => { if (st.visible) { readColors(); requestDraw(); } }, state: st, savePositions
  };
  // Abrir el mapa en un nodo (Ctrl+clic en un [[enlace]] del editor)
  U.openMapAt = id => {
    U.setView('mapa');
    setTimeout(() => { if (!U.graph.select(id) && id.startsWith('g:')) U.toast('«' + id.slice(2) + '» no tiene ficha todavía'); }, 60);
  };
})();
