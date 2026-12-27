/* ===================================================================
 * Tesela — diccionario y sinónimos (núcleo, sin DOM)
 * Datos: tesela-dic-<lang>.json.gz (ver tools/build_dicts.py), embebidos en el HTML.
 *   en: WordNet 3.0 (definiciones, sinónimos por sentido, excepciones morfológicas)
 *   es: OpenThesaurus-es (sinónimos) + MCR 3.0 (palabras por sentido, glosa de WordNet en inglés)
 * =================================================================== */
(function (global) {
  'use strict';
  const EN = global.EN;
  const cache = {};
  let loader = null; // (lang) => objeto del diccionario o null

  function setLoader(fn) { loader = fn; }
  function get(lang) {
    if (lang in cache) return cache[lang];
    let d = null;
    try { d = loader ? loader(lang) : null; } catch (e) { console.warn('diccionario', lang, e); d = null; }
    if (d) cache[lang] = d; // si todavía no está instalado, se vuelve a intentar después
    return d;
  }
  function set(lang, obj) { cache[lang] = obj; }
  function has(lang) { return !!get(lang); }

  /* ---------- Formas base ---------- */
  const EN_RULES = [['ies', 'y'], ['ses', 's'], ['xes', 'x'], ['zes', 'z'], ['ches', 'ch'], ['shes', 'sh'], ['men', 'man'], ['s', ''], ['es', 'e'], ['es', ''], ['ed', 'e'], ['ed', ''], ['ing', 'e'], ['ing', ''], ['er', ''], ['est', ''], ['er', 'e'], ['est', 'e']];
  const ES_AR = ['o', 'as', 'a', 'amos', 'áis', 'an', 'é', 'aste', 'ó', 'asteis', 'aron', 'aba', 'abas', 'ábamos', 'abais', 'aban', 'ando', 'ado', 'ada', 'ados', 'adas', 'aré', 'arás', 'ará', 'aremos', 'aréis', 'arán', 'aría', 'arías', 'aríamos', 'aríais', 'arían', 'e', 'es', 'emos', 'éis', 'en', 'ara', 'aras', 'áramos', 'arais', 'aran', 'ase', 'ases', 'ate', 'ándose', 'arse'];
  const ES_ER = ['o', 'es', 'e', 'emos', 'imos', 'éis', 'ís', 'en', 'í', 'iste', 'ió', 'isteis', 'ieron', 'ía', 'ías', 'íamos', 'íais', 'ían', 'iendo', 'ido', 'ida', 'idos', 'idas', 'eré', 'erás', 'erá', 'eremos', 'erán', 'iré', 'irás', 'irá', 'iremos', 'irán', 'ería', 'erías', 'erían', 'iría', 'irías', 'irían', 'a', 'as', 'amos', 'an', 'iera', 'ieras', 'ieran', 'iese', 'yó', 'yeron', 'yendo', 'erse', 'irse'];
  function candidates(lang, word, dic) {
    const w = word.toLowerCase().trim();
    const out = [w];
    const add = x => { if (x && x.length > 1 && !out.includes(x)) out.push(x); };
    if (lang === 'en') {
      if (dic && dic.exc && dic.exc[w]) add(dic.exc[w]);
      for (const [suf, rep] of EN_RULES) if (w.endsWith(suf) && w.length > suf.length + 1) add(w.slice(0, -suf.length) + rep);
      if (/'s$/.test(w)) add(w.slice(0, -2));
      return out;
    }
    // español: plural, femenino, diminutivo, adverbio en -mente, verbos regulares
    const deacc = s => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').normalize('NFC');
    if (w.endsWith('mente')) { const adj = w.slice(0, -5); add(adj); if (adj.endsWith('a')) add(adj.slice(0, -1) + 'o'); }
    if (w.endsWith('ces')) add(w.slice(0, -3) + 'z');
    if (w.endsWith('es')) add(w.slice(0, -2));
    if (w.endsWith('s')) add(w.slice(0, -1));
    for (const base of out.slice()) { if (base.endsWith('a')) add(base.slice(0, -1) + 'o'); }
    for (const [suf, rep] of [['ito', 'o'], ['ita', 'a'], ['itos', 'o'], ['itas', 'a'], ['cito', ''], ['cita', '']]) if (w.endsWith(suf)) add(w.slice(0, -suf.length) + rep);
    const verbs = [];
    for (const e of ES_AR) if (w.endsWith(e) && w.length > e.length + 1) verbs.push(w.slice(0, -e.length) + 'ar');
    for (const e of ES_ER) if (w.endsWith(e) && w.length > e.length + 1) { const st = w.slice(0, -e.length); verbs.push(st + 'er', st + 'ir'); }
    verbs.forEach(add);
    // pronombres pegados: dámelo, decirle
    const m = /^(.+?)(?:me|te|se|le|les|lo|la|los|las|nos)$/.exec(w);
    if (m && /(ar|er|ir)$/.test(m[1])) add(m[1]);
    for (const c of out.slice()) add(deacc(c));
    return out;
  }

  /* ---------- Consulta ---------- */
  function splitGloss(g) {
    const ex = []; let def = g;
    const i = g.search(/;\s*"/);
    if (i >= 0) { def = g.slice(0, i); (g.slice(i).match(/"([^"]+)"/g) || []).forEach(x => ex.push(x.slice(1, -1))); }
    return { def: def.trim(), examples: ex };
  }
  function lookup(lang, word) {
    lang = (lang || 'es').slice(0, 2);
    const dic = get(lang);
    const res = { lang, query: word, lemma: null, senses: [], groups: [], available: !!dic };
    if (!dic || !word || !word.trim()) return res;
    for (const c of candidates(lang, word, dic)) {
      const e = dic.words[c];
      if (!e) continue;
      res.lemma = c;
      if (lang === 'en') {
        for (const i of e) { const s = dic.synsets[i]; const g = splitGloss(s[1]); res.senses.push({ pos: s[0], def: g.def, examples: g.examples, syns: s[2].filter(x => x.toLowerCase() !== c) }); }
      } else {
        for (const i of (e.m || [])) { const s = dic.synsets[i]; const g = splitGloss(s[1]); res.senses.push({ pos: s[0], def: g.def, examples: g.examples, syns: s[2].filter(x => x.toLowerCase() !== c) }); }
        res.groups = (e.t || []).map(g => g.slice());
      }
      break;
    }
    return res;
  }
  // Lista única de sinónimos (para el reemplazo rápido)
  function synonyms(res) {
    const seen = new Set(); const out = [];
    const push = x => { const k = x.toLowerCase(); if (!seen.has(k) && k !== (res.lemma || '')) { seen.add(k); out.push(x); } };
    res.groups.forEach(g => g.forEach(push));
    res.senses.forEach(s => s.syns.forEach(push));
    return out;
  }
  function info(lang) { const d = get(lang); return d ? { sources: d.sources, license: d.license, words: Object.keys(d.words).length } : null; }

  EN.Dict = { setLoader, get, set, has, candidates, lookup, synonyms, info, splitGloss };
})(typeof window !== 'undefined' ? window : globalThis);
