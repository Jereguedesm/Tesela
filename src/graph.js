/* ===================================================================
 * Tesela — mapa (núcleo, sin DOM): fichas, conexiones y grafo
 * Nodos: capítulos (c_…), bloques (b_…), fichas (e_…) y enlaces sin ficha (g:…)
 * Aristas: estructura (capítulo–bloque), menciones [[…]] y conexiones manuales.
 * =================================================================== */
(function (global) {
  'use strict';
  const EN = global.EN;
  const { Model } = EN;
  const { uid, nowISO, norm, wikiLinks, wikiDisplay, countWords } = EN.util;

  const TYPES = [
    { id: 'personaje', name: 'Personaje', plural: 'Personajes', color: '#d9776a' },
    { id: 'lugar', name: 'Lugar', plural: 'Lugares', color: '#3fa58f' },
    { id: 'objeto', name: 'Objeto', plural: 'Objetos', color: '#c99a2e' },
    { id: 'tema', name: 'Tema', plural: 'Temas', color: '#9b7bd4' },
    { id: 'perspectiva', name: 'Perspectiva', plural: 'Perspectivas', color: '#4f8fd6' }
  ];
  const typeOf = id => TYPES.find(t => t.id === id) || TYPES[0];

  /* ---------- Fichas y conexiones ---------- */
  function addEntity(p, o) {
    const e = { id: uid('e'), type: (o && o.type) || 'personaje', name: String((o && o.name) || 'Sin nombre').trim(), aliases: (o && o.aliases) || [], notes: (o && o.notes) || '', created: nowISO() };
    p.entities.push(e);
    return e;
  }
  function entity(p, id) { return p.entities.find(e => e.id === id) || null; }
  function removeEntity(p, id) {
    const i = p.entities.findIndex(e => e.id === id); if (i < 0) return null;
    const e = p.entities.splice(i, 1)[0];
    p.entitiesTrash.unshift(Object.assign({}, e, { deleted: nowISO() }));
    p.connections = p.connections.filter(c => c.from !== id && c.to !== id);
    delete p.graph.positions[id];
    return e;
  }
  function addConnection(p, from, to, label) {
    if (!from || !to || from === to) return null;
    const c = { id: uid('k'), from, to, label: String(label || '').trim() };
    p.connections.push(c);
    return c;
  }
  function removeConnection(p, id) { const i = p.connections.findIndex(c => c.id === id); return i < 0 ? null : p.connections.splice(i, 1)[0]; }

  /* ---------- Resolución de [[enlaces]] ----------
   * Prioridad: ficha (nombre o alias) > capítulo (título) > bloque (título). Sin acentos ni mayúsculas.
   */
  function resolver(p) {
    const map = new Map();
    const put = (k, id) => { const n = norm(k); if (n && !map.has(n)) map.set(n, id); };
    for (const e of p.entities) { put(e.name, e.id); for (const a of e.aliases) put(a, e.id); }
    for (const c of p.chapters) put(c.title, c.id);
    for (const b of Object.values(p.blocks)) if (b.title) put(b.title, b.id);
    return name => map.get(norm(name)) || null;
  }
  const ghostId = name => 'g:' + norm(name);

  // Cambia [[Viejo]] y [[Viejo|x]] por el nombre nuevo en un texto. Devuelve [texto, cantidad].
  function renameInText(text, oldName, newName) {
    const n = norm(oldName); let count = 0;
    const out = (text || '').replace(EN.util.WIKI_RE, (m, a, b) => {
      const target = a.replace(/\\(.)/g, '$1').trim();
      if (norm(target) !== n) return m;
      count++;
      return '[[' + newName + (b ? '|' + b.replace(/\\(.)/g, '$1').trim() : '') + ']]';
    });
    return [out, count];
  }

  /* ---------- Grafo ---------- */
  function build(p, getText) {
    const resolve = resolver(p);
    const nodes = new Map(); const links = [];
    const add = n => { nodes.set(n.id, n); return n; };
    const chapterOfBlock = {};
    p.chapters.forEach((ch, ci) => {
      add({ id: ch.id, kind: 'chapter', label: ch.title || 'Sin título', index: ci, words: 0 });
      ch.blocks.forEach((id, bi) => {
        const b = p.blocks[id]; if (!b) return;
        const text = getText(id) || '';
        const words = countWords(text);
        nodes.get(ch.id).words += words;
        chapterOfBlock[id] = ch.id;
        add({ id, kind: 'block', label: Model.blockLabel(b, text).text, chapterId: ch.id, chapterIndex: ci, index: bi, words, when: (b.story && b.story.when) || '' });
        links.push({ id: 's:' + ch.id + ':' + id, source: ch.id, target: id, kind: 'structure' });
      });
    });
    for (const e of p.entities) add({ id: e.id, kind: 'entity', type: e.type, label: e.name, words: 0 });
    const mentionKey = new Set();
    const mention = (from, name) => {
      const to = resolve(name) || ghostId(name);
      if (to === from) return;
      if (to.startsWith('g:') && !nodes.has(to)) add({ id: to, kind: 'ghost', label: name.trim(), words: 0 });
      const key = from + '>' + to; if (mentionKey.has(key)) { const l = links.find(x => x.id === 'm:' + key); if (l) l.count++; return; }
      mentionKey.add(key);
      links.push({ id: 'm:' + key, source: from, target: to, kind: 'mention', count: 1 });
    };
    for (const id of Object.keys(chapterOfBlock)) for (const l of wikiLinks(getText(id))) mention(id, l.target);
    for (const e of p.entities) for (const l of wikiLinks(e.notes)) mention(e.id, l.target);
    for (const c of p.connections) if (nodes.has(c.from) && nodes.has(c.to)) links.push({ id: 'k:' + c.id, source: c.from, target: c.to, kind: 'manual', label: c.label, connId: c.id });
    // grado (para el tamaño)
    for (const n of nodes.values()) n.degree = 0;
    for (const l of links) if (l.kind !== 'structure') { nodes.get(l.source).degree++; nodes.get(l.target).degree++; }
    return { nodes: Array.from(nodes.values()), links, resolve };
  }

  // Vecinos y relaciones de un nodo (para la ficha lateral).
  function relations(graph, id) {
    const out = { mentions: [], mentionedBy: [], manual: [], structure: [] };
    for (const l of graph.links) {
      const s = l.source.id || l.source, t = l.target.id || l.target;
      if (l.kind === 'mention') { if (s === id) out.mentions.push(t); else if (t === id) out.mentionedBy.push(s); }
      else if (l.kind === 'manual' && (s === id || t === id)) out.manual.push({ other: s === id ? t : s, label: l.label, connId: l.connId, outgoing: s === id });
      else if (l.kind === 'structure' && (s === id || t === id)) out.structure.push(s === id ? t : s);
    }
    return out;
  }

  /* ---------- Autocompletado de [[ ---------- */
  function suggestions(p, query, limit) {
    const q = norm(query); const out = []; const seen = new Set();
    const consider = (id, label, alias, kind, sub) => {
      const nl = norm(alias || label);
      if (q && !nl.includes(q)) return;
      if (seen.has(id + '|' + (alias || ''))) return;
      seen.add(id + '|' + (alias || ''));
      out.push({ id, kind, label, alias: alias || null, sub, rank: !q ? 2 : nl === q ? 0 : nl.startsWith(q) ? 1 : 2 });
    };
    for (const e of p.entities) { consider(e.id, e.name, null, 'entity', typeOf(e.type).name); for (const a of e.aliases) consider(e.id, e.name, a, 'entity', typeOf(e.type).name + ' · alias de ' + e.name); }
    for (const c of p.chapters) consider(c.id, c.title, null, 'chapter', 'Capítulo');
    for (const b of Object.values(p.blocks)) if (b.title) consider(b.id, b.title, null, 'block', 'Bloque');
    out.sort((a, b) => a.rank - b.rank || (a.kind === 'entity' ? -1 : 0) - (b.kind === 'entity' ? -1 : 0) || (a.alias || a.label).localeCompare(b.alias || b.label, 'es'));
    return out.slice(0, limit || 8);
  }

  EN.Graph = { TYPES, typeOf, addEntity, entity, removeEntity, addConnection, removeConnection, resolver, ghostId, renameInText, build, relations, suggestions, wikiDisplay };
})(typeof window !== 'undefined' ? window : globalThis);
