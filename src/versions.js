/* ===================================================================
 * Tesela — versiones (núcleo, sin DOM)
 * Cada versión es un archivo JSON en .versiones/ :
 *   .versiones/<alcance>__<destino>__<id>.json   alcance = bloque | capitulo | obra
 *   .versiones/indice.json  (lista para mostrar rápido; se reconstruye si falta)
 * Restaurar nunca borra nada: lo que sale queda en la papelera y antes
 * de restaurar se guarda una versión «Antes de restaurar».
 * =================================================================== */
(function (global) {
  'use strict';
  const EN = global.EN;
  const { Model, PATHS, Compile } = EN;
  const { countWords, nowISO } = EN.util;
  const DIR = PATHS.versions;
  const INDEX = DIR + '/indice.json';
  const SCOPES = ['bloque', 'capitulo', 'obra'];

  function hash(str) {
    let h = 0x811c9dc5;
    for (let i = 0; i < str.length; i++) { h ^= str.charCodeAt(i); h = Math.imul(h, 0x01000193); }
    return (h >>> 0).toString(16).padStart(8, '0');
  }
  function newId() {
    const d = new Date(), p = n => String(n).padStart(2, '0');
    return d.getFullYear() + p(d.getMonth() + 1) + p(d.getDate()) + '-' + p(d.getHours()) + p(d.getMinutes()) + p(d.getSeconds()) + '-' + Math.random().toString(36).slice(2, 6);
  }
  const clone = o => JSON.parse(JSON.stringify(o));

  /* ---------- Instantáneas ---------- */
  function snapBlock(project, getText, blockId, opts) {
    const b = project.blocks[blockId]; if (!b) throw new Error('Bloque inexistente');
    const text = getText(blockId) || '';
    const ch = Model.chapterOf(project, blockId);
    return {
      scope: 'bloque', target: blockId, label: (opts && opts.label) || '', kind: (opts && opts.kind) || 'manual',
      title: Model.blockLabel(b, text).text, words: countWords(text),
      hash: hash(JSON.stringify([b.title, b.lang, b.notes, text])),
      chapterId: ch ? ch.id : null, block: clone(b), text
    };
  }
  function snapChapter(project, getText, chId, opts) {
    const ch = Model.chapter(project, chId); if (!ch) throw new Error('Capítulo inexistente');
    const blocks = {}; let words = 0;
    for (const id of ch.blocks) { const t = getText(id) || ''; blocks[id] = { meta: clone(project.blocks[id]), text: t }; words += countWords(t); }
    return {
      scope: 'capitulo', target: chId, label: (opts && opts.label) || '', kind: (opts && opts.kind) || 'manual',
      title: ch.title, words, hash: hash(JSON.stringify([ch, blocks])), chapter: clone(ch), blocks
    };
  }
  function snapWork(project, getText, opts) {
    const texts = {}; let words = 0;
    for (const id of Object.keys(project.blocks)) { const t = getText(id) || ''; texts[id] = t; }
    for (const id of Model.orderedBlockIds(project)) words += countWords(texts[id]);
    const p = clone(project); delete p.modified;
    return {
      scope: 'obra', target: 'obra', label: (opts && opts.label) || '', kind: (opts && opts.kind) || 'manual',
      title: project.title, words, hash: hash(JSON.stringify([p.title, p.chapters, p.blocks, texts])), project: p, texts
    };
  }
  function snapshot(project, getText, scope, target, opts) {
    if (scope === 'bloque') return snapBlock(project, getText, target, opts);
    if (scope === 'capitulo') return snapChapter(project, getText, target, opts);
    return snapWork(project, getText, opts);
  }

  /* ---------- Archivo de versiones ---------- */
  // El índice y las versiones pueden venir de un .zip o de Drive: se validan todos los campos (v8.5).
  const SAFE_VID = /^[A-Za-z0-9_-]{1,80}$/, SAFE_VFILE = /^[A-Za-z0-9_-][A-Za-z0-9_.-]{0,118}\.json$/;
  const str = (x, n) => typeof x === 'string' ? x.slice(0, n) : '';
  function entryFrom(v, file) {
    if (!v || typeof v !== 'object') return null;
    const e = { id: str(v.id, 80), scope: v.scope, target: str(v.target, 80), created: str(v.created, 40), label: str(v.label, 200), kind: ['auto', 'manual', 'restore', 'replace'].includes(v.kind) ? v.kind : 'manual', words: Number.isFinite(+v.words) ? Math.max(0, Math.round(+v.words)) : 0, title: str(v.title, 300), hash: str(v.hash, 40), file: str(file, 120) };
    if (!SAFE_VID.test(e.id) || !SCOPES.includes(e.scope) || !(e.scope === 'obra' ? e.target === 'obra' : SAFE_VID.test(e.target)) || !SAFE_VFILE.test(e.file) || e.file.includes('..') || e.file === 'indice.json' || isNaN(Date.parse(e.created))) return null;
    return e;
  }
  class VersionStore {
    constructor(store) { this.store = store; this.index = { format: 'tesela-versiones', formatVersion: 1, entries: [] }; }
    async load() {
      const raw = await this.store.readText(INDEX);
      if (raw != null) {
        try {
          const idx = EN.util.safeJSON(raw);
          if (idx && Array.isArray(idx.entries)) { this.index = { format: 'tesela-versiones', formatVersion: 1, entries: idx.entries.map(e => entryFrom(e, e && e.file)).filter(Boolean) }; return this; }
        } catch (_) { /* se reconstruye */ }
      }
      await this.rebuild();
      return this;
    }
    async rebuild() {
      const files = (await this.store.list(DIR)).filter(f => f.endsWith('.json') && f !== 'indice.json');
      const entries = [];
      for (const f of files) {
        try { const v = EN.util.safeJSON(await this.store.readText(DIR + '/' + f)); const e = entryFrom(v, f); if (e) entries.push(e); } catch (_) {}
      }
      this.index = { format: 'tesela-versiones', formatVersion: 1, entries };
      if (files.length) await this.save();
    }
    async save() { await this.store.writeText(INDEX, JSON.stringify(this.index, null, 1) + '\n'); }
    list(scope, target) {
      return this.index.entries.filter(e => e.scope === scope && (target == null || e.target === target)).sort((a, b) => b.created.localeCompare(a.created) || b.id.localeCompare(a.id));
    }
    last(scope, target) { return this.list(scope, target)[0] || null; }
    async create(snap) {
      const id = newId();
      const file = snap.scope + '__' + snap.target + '__' + id + '.json';
      const v = Object.assign({ format: 'tesela-version', formatVersion: 1, id, created: nowISO() }, snap);
      await this.store.writeText(DIR + '/' + file, JSON.stringify(v));
      const e = entryFrom(v, file);
      if (!e) throw new Error('Versión inválida');
      this.index.entries.push(e);
      await this.save();
      return e;
    }
    async read(entry) {
      if (!entry || !SAFE_VFILE.test(entry.file || '') || entry.file.includes('..')) throw new Error('Archivo de versión inválido.');
      const raw = await this.store.readText(DIR + '/' + entry.file);
      if (raw == null) throw new Error('Falta el archivo de la versión (' + entry.file + ').');
      return EN.util.safeJSON(raw);
    }
    async setLabel(entry, label) { entry.label = label; await this.save(); }
    // Borra las automáticas más viejas de un mismo destino, dejando «keep».
    async prune(scope, target, keep) {
      const old = this.list(scope, target).filter(e => e.kind === 'auto').slice(keep);
      if (!old.length) return 0;
      for (const e of old) { try { await this.store.remove(DIR + '/' + e.file); } catch (_) {} }
      const ids = new Set(old.map(e => e.id));
      this.index.entries = this.index.entries.filter(e => !ids.has(e.id));
      await this.save();
      return old.length;
    }
  }

  /* ---------- Restaurar (opera sobre el modelo en memoria) ----------
   * Devuelve { changed: [ids con texto nuevo], trashed: [{id, file, text}], revived: [ids sacados de la papelera] }
   * El llamador guarda las copias de papelera ANTES de llamar, y marca todo para guardar.
   */
  function reviveBlock(project, id, meta) {
    project.blocks[id] = { id, title: meta.title || '', file: Model.blockPath(id), lang: meta.lang || 'es', notes: meta.notes || '', created: meta.created || nowISO(), story: meta.story || { when: '', order: null } };
    project.trash = project.trash.filter(t => t.id !== id);
  }
  function restoreBlock(project, texts, v) {
    const b = project.blocks[v.target];
    if (!b) throw new Error('El bloque ya no existe en la obra (está en la papelera o se borró).');
    b.title = v.block.title || ''; b.lang = v.block.lang || 'es'; b.notes = v.block.notes || ''; if (v.block.story) b.story = v.block.story;
    texts.set(b.id, v.text || '');
    return { changed: [b.id], trashed: [], revived: [] };
  }
  // Bloques que saldrían de la obra al restaurar (para guardar sus copias antes).
  function blocksLeaving(project, v) {
    if (v.scope === 'capitulo') { const ch = Model.chapter(project, v.target); return ch ? ch.blocks.filter(id => !v.chapter.blocks.includes(id)) : []; }
    if (v.scope === 'obra') return Object.keys(project.blocks).filter(id => !(id in v.project.blocks));
    return [];
  }
  function restoreChapter(project, texts, v) {
    const out = { changed: [], trashed: [], revived: [] };
    let ch = Model.chapter(project, v.target);
    if (!ch) { ch = { id: v.target, title: v.chapter.title, notes: v.chapter.notes || '', blocks: [] }; project.chapters.push(ch); }
    const wanted = v.chapter.blocks.filter(id => v.blocks[id]);
    for (const id of ch.blocks.slice()) {
      if (!wanted.includes(id)) { const f = project.blocks[id].file; Model.trashBlock(project, id); out.trashed.push({ id, file: f }); texts.delete(id); }
    }
    for (const id of wanted) {
      const data = v.blocks[id];
      if (project.blocks[id]) {
        const other = Model.chapterOf(project, id);
        if (other && other !== ch) other.blocks.splice(other.blocks.indexOf(id), 1);
        Object.assign(project.blocks[id], { title: data.meta.title || '', lang: data.meta.lang || 'es', notes: data.meta.notes || '' }, data.meta.story ? { story: data.meta.story } : {});
      } else { reviveBlock(project, id, data.meta); out.revived.push(id); }
      texts.set(id, data.text || '');
      out.changed.push(id);
    }
    ch.blocks = wanted.slice();
    ch.title = v.chapter.title; ch.notes = v.chapter.notes || '';
    return out;
  }
  function restoreWork(project, texts, v) {
    const out = { changed: [], trashed: [], revived: [] };
    const vp = v.project;
    for (const id of blocksLeaving(project, v)) { const f = project.blocks[id].file; Model.trashBlock(project, id); out.trashed.push({ id, file: f }); texts.delete(id); }
    for (const id of Object.keys(vp.blocks)) if (!project.blocks[id]) out.revived.push(id);
    project.trash = project.trash.filter(t => !(t.id in vp.blocks));
    for (const k of ['title', 'chapters', 'nodes', 'connections', 'characters', 'perspectives', 'settings']) if (k in vp) project[k] = clone(vp[k]);
    project.blocks = {};
    for (const [id, meta] of Object.entries(vp.blocks)) project.blocks[id] = Object.assign(clone(meta), { id, file: Model.blockPath(id) });
    const norm = Model.normalizeProject(project); Object.assign(project, norm);
    for (const id of Object.keys(project.blocks)) { texts.set(id, (v.texts && v.texts[id]) || ''); out.changed.push(id); }
    return out;
  }
  function restore(project, texts, v) {
    if (v.scope === 'bloque') return restoreBlock(project, texts, v);
    if (v.scope === 'capitulo') return restoreChapter(project, texts, v);
    if (v.scope === 'obra') return restoreWork(project, texts, v);
    throw new Error('Versión desconocida');
  }

  /* ---------- Comparación (diff) ----------
   * Primero por párrafos; los párrafos cambiados se comparan palabra por palabra.
   */
  function lcsOps(a, b) {
    let s = 0; while (s < a.length && s < b.length && a[s] === b[s]) s++;
    let e = 0; while (e < a.length - s && e < b.length - s && a[a.length - 1 - e] === b[b.length - 1 - e]) e++;
    const A = a.slice(s, a.length - e), B = b.slice(s, b.length - e);
    const ops = [];
    for (let i = 0; i < s; i++) ops.push([0, a[i]]);
    const n = A.length, m = B.length;
    if (n * m > 4e6) { A.forEach(x => ops.push([-1, x])); B.forEach(x => ops.push([1, x])); }
    else if (n && m) {
      const W = m + 1; const L = (n + 1) * W > 0 ? new Uint32Array((n + 1) * W) : null;
      for (let i = n - 1; i >= 0; i--) for (let j = m - 1; j >= 0; j--)
        L[i * W + j] = A[i] === B[j] ? L[(i + 1) * W + j + 1] + 1 : Math.max(L[(i + 1) * W + j], L[i * W + j + 1]);
      let i = 0, j = 0;
      while (i < n && j < m) {
        if (A[i] === B[j]) { ops.push([0, A[i]]); i++; j++; }
        else if (L[(i + 1) * W + j] >= L[i * W + j + 1]) { ops.push([-1, A[i]]); i++; }
        else { ops.push([1, B[j]]); j++; }
      }
      while (i < n) ops.push([-1, A[i++]]);
      while (j < m) ops.push([1, B[j++]]);
    } else { A.forEach(x => ops.push([-1, x])); B.forEach(x => ops.push([1, x])); }
    for (let i = a.length - e; i < a.length; i++) ops.push([0, a[i]]);
    return ops;
  }
  const TOKEN_RE = /[\p{L}\p{N}]+(?:['’\-][\p{L}\p{N}]+)*|\s+|[^\s\p{L}\p{N}]/gu;
  function wordDiff(a, b) {
    const ops = lcsOps(a.match(TOKEN_RE) || [], b.match(TOKEN_RE) || []);
    const out = [];
    for (const [op, t] of ops) { const last = out[out.length - 1]; if (last && last[0] === op) last[1] += t; else out.push([op, t]); }
    return out;
  }
  function diffParagraphs(aParas, bParas) {
    const ops = lcsOps(aParas, bParas);
    const rows = []; let i = 0;
    while (i < ops.length) {
      if (ops[i][0] === 0) { rows.push({ type: 'eq', text: ops[i][1] }); i++; continue; }
      const dels = [], ins = [];
      while (i < ops.length && ops[i][0] !== 0) { (ops[i][0] < 0 ? dels : ins).push(ops[i][1]); i++; }
      const k = Math.min(dels.length, ins.length);
      for (let j = 0; j < k; j++) {
        const isMarker = dels[j].startsWith('\u0000') || ins[j].startsWith('\u0000');
        const wd = isMarker ? null : wordDiff(dels[j], ins[j]);
        const same = wd ? wd.filter(x => x[0] === 0).reduce((s, x) => s + x[1].length, 0) : 0;
        if (wd && same / Math.max(dels[j].length, ins[j].length, 1) >= 0.3) rows.push({ type: 'mod', parts: wd });
        else { rows.push({ type: 'del', text: dels[j] }); rows.push({ type: 'ins', text: ins[j] }); }
      }
      for (let j = k; j < dels.length; j++) rows.push({ type: 'del', text: dels[j] });
      for (let j = k; j < ins.length; j++) rows.push({ type: 'ins', text: ins[j] });
    }
    return rows;
  }
  function diffStats(rows) {
    let added = 0, removed = 0;
    for (const r of rows) {
      if (r.type === 'ins') added += countWords(r.text.replace(/^\u0000/, ''));
      else if (r.type === 'del') removed += countWords(r.text.replace(/^\u0000/, ''));
      else if (r.type === 'mod') for (const [op, t] of r.parts) { if (op > 0) added += countWords(t); else if (op < 0) removed += countWords(t); }
    }
    return { added, removed };
  }

  // Párrafos de texto (sin marcas) para comparar. Las líneas de estructura empiezan con \u0000.
  function parasOfBlock(text) { return Compile.plainLines(text).map(s => s.replace(/\n/g, ' ')); }
  function parasOfChapter(chapter, blockOf) { // blockOf(id) -> {meta, text}
    const out = [];
    for (const id of chapter.blocks) { const d = blockOf(id); if (!d) continue; out.push('\u0000' + Model.blockLabel(d.meta, d.text).text); out.push(...parasOfBlock(d.text)); }
    return out;
  }
  function parasOfWork(project, textOf) {
    const out = [];
    for (const ch of project.chapters) { out.push('\u0000\u0000' + (ch.title || '')); out.push(...parasOfChapter(ch, id => project.blocks[id] ? { meta: project.blocks[id], text: textOf(id) || '' } : null)); }
    return out;
  }
  // Párrafos de una versión y del estado actual equivalente.
  function parasPair(v, project, getText) {
    if (v.scope === 'bloque') return [parasOfBlock(v.text), project.blocks[v.target] ? parasOfBlock(getText(v.target)) : []];
    if (v.scope === 'capitulo') {
      const cur = Model.chapter(project, v.target);
      return [parasOfChapter(v.chapter, id => v.blocks[id]),
        cur ? parasOfChapter(cur, id => project.blocks[id] ? { meta: project.blocks[id], text: getText(id) || '' } : null) : []];
    }
    return [parasOfWork(v.project, id => v.texts[id]), parasOfWork(project, getText)];
  }

  EN.Versions = {
    DIR, INDEX, hash, snapshot, snapBlock, snapChapter, snapWork, VersionStore,
    restore, blocksLeaving, lcsOps, wordDiff, diffParagraphs, diffStats, parasPair, parasOfBlock
  };
})(typeof window !== 'undefined' ? window : globalThis);
