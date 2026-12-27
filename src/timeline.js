/* ===================================================================
 * Tesela — línea de tiempo (núcleo, sin DOM)
 * Cada bloque tiene b.story.when (texto libre): fecha, «día 3», «años antes»,
 * «al día siguiente»… Se interpreta como una posición en días (aproximada si hace falta).
 * El orden de la historia es automático (por esos momentos) o manual
 * (project.timeline = { mode: 'auto' | 'manual', order: [ids] }).
 * =================================================================== */
(function (global) {
  'use strict';
  const EN = global.EN;
  const { Model } = EN;
  const { norm, wikiLinks } = EN.util;

  const MONTHS = { enero: 1, ene: 1, january: 1, jan: 1, febrero: 2, feb: 2, february: 2, marzo: 3, mar: 3, march: 3, abril: 4, abr: 4, april: 4, apr: 4, mayo: 5, may: 5, junio: 6, jun: 6, june: 6, julio: 7, jul: 7, july: 7, agosto: 8, ago: 8, august: 8, aug: 8, septiembre: 9, setiembre: 9, sep: 9, set: 9, september: 9, sept: 9, octubre: 10, oct: 10, october: 10, noviembre: 11, nov: 11, november: 11, diciembre: 12, dic: 12, december: 12, dec: 12 };
  const NUMS = { un: 1, una: 1, uno: 1, dos: 2, tres: 3, cuatro: 4, cinco: 5, seis: 6, siete: 7, ocho: 8, nueve: 9, diez: 10, once: 11, doce: 12, quince: 15, veinte: 20, treinta: 30, cuarenta: 40, cincuenta: 50, cien: 100 };
  const VAGUE = { unos: 3, unas: 3, varios: 3, varias: 3, algunos: 3, algunas: 3, muchos: 10, muchas: 10, pocos: 2, pocas: 2 };
  const UNITS = { hora: 1 / 24, horas: 1 / 24, dia: 1, dias: 1, noche: 1, noches: 1, semana: 7, semanas: 7, mes: 30.44, meses: 30.44, ano: 365.25, anos: 365.25, decada: 3652.5, decadas: 3652.5, siglo: 36525, siglos: 36525 };
  const Y = 365.25;

  // Interpreta un momento. Devuelve { kind: 'abs'|'idx'|'rel'|'same'|'none', key?, offset?, approx }
  function parseWhen(raw) {
    const t0 = String(raw || '').trim();
    if (!t0) return { kind: 'none', approx: false };
    const t = norm(t0).replace(/[,;]/g, ' ').replace(/\s+/g, ' ');
    const approx = /(\baprox|~|\?|\bc\.|\bcirca\b|\bhacia\b|\balrededor\b|\bunos\b|\bunas\b|\bmas o menos\b)/.test(t);
    const month = name => MONTHS[name];
    let m;
    const abs = (y, mo, d, ap) => ({ kind: 'abs', key: y * Y + ((mo || 1) - 1) * 30.44 + ((d || 1) - 1), approx: approx || !!ap, year: y });
    // 12/03/1987
    if ((m = /\b(\d{1,2})[\/.-](\d{1,2})[\/.-](\d{3,4})\b/.exec(t))) return abs(+m[3], +m[2], +m[1]);
    // 1987-03-12 o 1987-03
    if ((m = /\b(\d{3,4})-(\d{1,2})(?:-(\d{1,2}))?\b/.exec(t))) return abs(+m[1], +m[2], m[3] ? +m[3] : 1, !m[3]);
    // 12 de marzo de 1987 / 12 marzo 1987
    if ((m = /\b(\d{1,2}) (?:de )?([a-z]+)\.? (?:de |del )?(\d{3,4})\b/.exec(t)) && month(m[2])) return abs(+m[3], month(m[2]), +m[1]);
    // marzo de 1987
    if ((m = /\b([a-z]+)\.? (?:de |del )?(\d{3,4})\b/.exec(t)) && month(m[1])) return abs(+m[2], month(m[1]), 1, true);
    // verano/invierno de 1987 (aprox, a mitad de año)
    if ((m = /\b(?:verano|invierno|otono|primavera|principios|mediados|fines|finales) (?:de |del )?(\d{3,4})\b/.exec(t))) {
      const off = /principios/.test(m[0]) ? 1 : /fines|finales/.test(m[0]) ? 11 : 6;
      return abs(+m[1], off, 1, true);
    }
    // año 1987 / 1987 / 300 a. C.
    if ((m = /\b(?:ano )?(\d{3,4})( ?a\.? ?c\.?)?\b/.exec(t))) return abs(m[2] ? -(+m[1]) : +m[1], 1, 1, true);
    // día 3 / año 2 / semana 4 (posición dentro de la historia)
    if ((m = /\b(dia|noche|semana|mes|ano) (\d{1,3})\b/.exec(t))) return { kind: 'idx', key: (+m[2] - (m[1] === 'dia' || m[1] === 'noche' ? 0 : 1)) * (UNITS[m[1]] || 1) + (m[1] === 'noche' ? 0.6 : 0), approx };
    // relativos fijos
    if (/\b(al|el) dia siguiente\b|\bdia siguiente\b|\bal otro dia\b|\bmanana siguiente\b/.test(t)) return { kind: 'rel', offset: 1, approx };
    if (/\b(la|a la) semana siguiente\b/.test(t)) return { kind: 'rel', offset: 7, approx };
    if (/\b(el|al) (mes|ano) siguiente\b/.test(t)) return { kind: 'rel', offset: /mes/.test(t) ? 30.44 : Y, approx };
    // «3 años antes», «unos meses después», «años atrás», «dos semanas más tarde»
    if ((m = /\b(\d+|[a-z]+)? ?(horas?|dias?|noches?|semanas?|mes(?:es)?|anos?|decadas?|siglos?) (antes|atras|despues|mas tarde|luego|mas adelante|previos?)\b/.exec(t))) {
      const w = m[1]; let n = 3, ap = true;
      if (w && /^\d+$/.test(w)) { n = +w; ap = approx; }
      else if (w && NUMS[w] != null) { n = NUMS[w]; ap = approx; }
      else if (w && VAGUE[w] != null) n = VAGUE[w];
      const unit = UNITS[m[2]] || 1;
      const sign = /antes|atras|previo/.test(m[3]) ? -1 : 1;
      return { kind: 'rel', offset: sign * n * unit, approx: ap };
    }
    if (/\b(esa|esa misma) (noche|tarde|manana)\b|\bmas tarde\b|\bhoras despues\b/.test(t) && !/\d/.test(t)) return { kind: 'rel', offset: 0.3, approx: true };
    if (/\b(mismo (dia|momento)|al mismo tiempo|mientras tanto|simultane|en paralelo|ese mismo)\b/.test(t)) return { kind: 'same', approx };
    if (/\b(hace mucho|tiempo atras|antes de todo|al principio|en su infancia|de chic[oa]|de nin[oa])\b/.test(t)) return { kind: 'rel', offset: -10 * Y, approx: true };
    if (/\bantes\b/.test(t)) return { kind: 'rel', offset: -0.5, approx: true };
    if (/\bdespues\b|\bluego\b/.test(t)) return { kind: 'rel', offset: 0.5, approx: true };
    return { kind: 'none', approx: false, unparsed: true };
  }

  function humanDistance(days, approx) {
    const a = Math.abs(days); let s;
    if (a < 0.9) s = 'unas horas';
    else if (a < 13.5) { const n = Math.round(a); s = n + (n === 1 ? ' día' : ' días'); }
    else if (a < 60) { const n = Math.round(a / 7); s = n + (n === 1 ? ' semana' : ' semanas'); }
    else if (a < 700) { const n = Math.round(a / 30.44); s = n + (n === 1 ? ' mes' : ' meses'); }
    else { const n = Math.round(a / Y); s = n + (n === 1 ? ' año' : ' años'); }
    return (approx ? '~' : '') + s;
  }

  function settings(p) {
    if (!p.timeline || typeof p.timeline !== 'object') p.timeline = { mode: 'auto', order: [] };
    if (!Array.isArray(p.timeline.order)) p.timeline.order = [];
    if (p.timeline.mode !== 'manual') p.timeline.mode = 'auto';
    return p.timeline;
  }

  /* ---------- Cálculo ---------- */
  function compute(p) {
    const tl = settings(p);
    const reading = Model.orderedBlockIds(p);
    const rIndex = new Map(reading.map((id, i) => [id, i]));
    const info = new Map(); // id -> { key, approx, explicit, parsed, chapterId }
    let prev = null;
    reading.forEach((id, i) => {
      const b = p.blocks[id];
      const parsed = parseWhen(b.story && b.story.when);
      let key = null, approx = parsed.approx, explicit = false;
      // lo relativo se mide desde el bloque anterior en la lectura (si no tiene momento, vale el que heredó)
      const base = prev && isFinite(prev.sortKey) ? prev.sortKey : null;
      if (parsed.kind === 'abs' || parsed.kind === 'idx') { key = parsed.key; explicit = true; }
      else if (parsed.kind === 'rel' && base != null) { key = base + parsed.offset; explicit = true; approx = approx || prev.approx; }
      else if (parsed.kind === 'same' && base != null) { key = base; explicit = true; approx = approx || prev.approx; }
      const rec = { key, approx, explicit, parsed, when: (b.story && b.story.when) || '', chapterId: (Model.chapterOf(p, id) || {}).id };
      // Sin momento: se queda pegado al bloque anterior (continúa la escena)
      rec.sortKey = key != null ? key : (prev ? prev.sortKey : -Infinity);
      info.set(id, rec);
      prev = rec;
    });
    let story;
    if (tl.mode === 'manual') {
      const known = new Set(reading);
      story = tl.order.filter(id => known.has(id));
      const inStory = new Set(story);
      // bloques nuevos: van justo después de su anterior en lectura
      reading.forEach((id, i) => {
        if (inStory.has(id)) return;
        const pred = reading.slice(0, i).reverse().find(x => inStory.has(x));
        const at = pred ? story.indexOf(pred) + 1 : 0;
        story.splice(at, 0, id); inStory.add(id);
      });
    } else {
      story = reading.slice().sort((a, b) => {
        const A = info.get(a), B = info.get(b);
        if (A.sortKey !== B.sortKey) return A.sortKey < B.sortKey ? -1 : 1;
        return rIndex.get(a) - rIndex.get(b);
      });
    }
    const sIndex = new Map(story.map((id, i) => [id, i]));
    // saltos en el orden de lectura
    const jumps = [];
    for (let i = 0; i + 1 < reading.length; i++) {
      const a = reading[i], b = reading[i + 1];
      const sa = sIndex.get(a), sb = sIndex.get(b);
      if (sb === sa + 1) continue;
      const A = info.get(a), B = info.get(b);
      const dir = sb < sa ? 'atras' : 'adelante';
      let dist = null;
      if (A.key != null && B.key != null && A.explicit && B.explicit && A.key !== B.key) dist = humanDistance(B.key - A.key, A.approx || B.approx);
      jumps.push({ from: a, to: b, dir, dist, readingIndex: i + 1, span: Math.abs(sb - sa) });
    }
    // hilos de continuidad: cada bloque con su anterior en la historia, cuando no es su anterior en lectura
    const threads = [];
    for (let i = 1; i < story.length; i++) {
      const a = story[i - 1], b = story[i];
      if (rIndex.get(b) === rIndex.get(a) + 1) continue;
      threads.push({ a, b });
    }
    return { reading, story, rIndex, sIndex, info, jumps, threads, mode: tl.mode };
  }
  function setManual(p, order) { const tl = settings(p); tl.mode = 'manual'; tl.order = order.slice(); }
  function setAuto(p) { const tl = settings(p); tl.mode = 'auto'; tl.order = []; }

  /* ---------- Arcos (diagrama de referencias cruzadas) ----------
   * kind: 'salto' (hilo de continuidad temporal), 'enlace' ([[bloque o capítulo]]),
   *       'conexion' (conexión manual del mapa), 'ficha' (apariciones consecutivas de una ficha)
   */
  function arcs(p, getText, data) {
    const out = [];
    const rIndex = data.rIndex;
    const firstOf = chId => { const ch = Model.chapter(p, chId); return ch && ch.blocks.find(id => rIndex.has(id)); };
    const asBlock = id => rIndex.has(id) ? id : (p.chapters.some(c => c.id === id) ? firstOf(id) : null);
    const add = (a, b, kind, extra) => {
      if (!a || !b || a === b) return;
      if (rIndex.get(a) > rIndex.get(b)) [a, b] = [b, a];
      out.push(Object.assign({ a, b, kind, span: rIndex.get(b) - rIndex.get(a) }, extra || {}));
    };
    for (const t of data.threads) add(t.a, t.b, 'salto');
    const resolve = EN.Graph.resolver(p);
    const appearances = new Map(); // entityId -> [blockIds en orden de lectura]
    for (const id of data.reading) {
      const seen = new Set();
      for (const l of wikiLinks(getText(id))) {
        const target = resolve(l.target); if (!target || seen.has(target)) continue;
        seen.add(target);
        if (target.startsWith('e_')) { if (!appearances.has(target)) appearances.set(target, []); appearances.get(target).push(id); }
        else add(id, asBlock(target), 'enlace', { label: l.target });
      }
    }
    for (const c of p.connections) {
      const a = asBlock(c.from), b = asBlock(c.to);
      if (a && b) add(a, b, 'conexion', { label: c.label });
    }
    for (const [eid, list] of appearances) for (let i = 1; i < list.length; i++) add(list[i - 1], list[i], 'ficha', { entityId: eid });
    return { arcs: out, appearances };
  }

  EN.Timeline = { parseWhen, humanDistance, compute, setManual, setAuto, arcs, settings };
})(typeof window !== 'undefined' ? window : globalThis);
