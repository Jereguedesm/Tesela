/* ===================================================================
 * Tesela — revisor tipográfico y de estilo (núcleo, sin DOM, sin IA)
 * check(paragraphs, lang, opts) -> [{ p, from, to, type, msg }]
 *   paragraphs: textos planos de los párrafos de un bloque (en orden)
 *   p: índice del párrafo; from/to: posiciones dentro del párrafo
 * No corrige nada: solo señala.
 * =================================================================== */
(function (global) {
  'use strict';
  const EN = global.EN;

  const TYPES = {
    raya: 'Raya de diálogo e incisos',
    comillas: 'Comillas mezcladas',
    espacios: 'Espacios',
    repeticion: 'Repeticiones cercanas',
    mente: 'Adverbios en -mente / -ly',
    rara: 'Palabras poco frecuentes'
  };
  const deacc = s => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').normalize('NFC');
  const STOP = {
    es: new Set(('para pero como este esta esto estos estas ese esa eso esos esas aquel aquella aquello cual cuales cuando donde quien quienes porque pues sino aunque desde hasta entre sobre bajo ante tras contra hacia segun sin con mientras durante mediante ' +
      'todo toda todos todas otro otra otros otras mucho mucha muchos muchas poco poca pocos pocas tanto tanta tantos tantas mismo misma mismos mismas algo nada nadie alguien cada siempre nunca ahora entonces luego antes despues tambien tampoco solo aqui alli ahi ' +
      'muy mas menos bien tan casi ya aun asi ella ellos ellas ustedes nosotros nosotras vosotros usted suyo suya suyos suyas nuestro nuestra mio mia tuyo tuya ' +
      'ser soy eres somos son era eras eran fue fui fueron sido siendo sera seria estar estoy esta estas estamos estan estaba estaban estuvo estado haber habia habian hubo habra habria tener tiene tienen tenia tenian tuvo hacer hace hacen hacia hizo ' +
      'puede pueden podia pudo poder decir dice dijo dijeron dicho cosa vez veces aunque donde quiza').split(' ')),
    en: new Set(('that this these those with from have has had were been being would could should will shall about into over under after before while when where which what there their them they then than your yours some such only also very just much many more most ' +
      'said says like even ever never always back down here upon each other another does doing done make made know knew thing things time times well still because through').split(' '))
  };
  const MENTE_NO = new Set(['mente', 'demente', 'clemente', 'vehemente', 'inclemente', 'simiente', 'dementemente']);

  function wordsOf(text) {
    const out = []; const re = /[\p{L}\p{M}]+(?:['’][\p{L}\p{M}]+)*/gu; let m;
    while ((m = re.exec(text))) out.push({ w: m[0], from: m.index, to: m.index + m[0].length });
    return out;
  }
  function isSentenceStart(text, i) {
    const before = text.slice(0, i).replace(/[\s—–\-«“"'(¿¡]+$/u, '');
    return !before || /[.!?…:]$/.test(before);
  }

  function check(paragraphs, lang, opts) {
    lang = lang === 'en' ? 'en' : (lang === 'es' ? 'es' : lang);
    opts = opts || {};
    const on = Object.assign({ raya: true, comillas: true, espacios: true, repeticion: true, mente: true, rara: true }, opts.types || {});
    const freq = opts.freq || null; // Set de palabras frecuentes (minúsculas) o null
    const isAdvEn = opts.isAdvEn || null; // (palabra) -> bool, con el diccionario inglés si está
    const out = [];
    const add = (p, from, to, type, msg) => { if (on[type]) out.push({ p, from, to, type, msg }); };
    const es = lang === 'es';

    // comillas: familias usadas en el bloque
    const fam = { recta: 0, curva: 0, angular: 0 };
    paragraphs.forEach(t => { fam.recta += (t.match(/"/g) || []).length; fam.curva += (t.match(/[“”]/g) || []).length; fam.angular += (t.match(/[«»]/g) || []).length; });
    const used = Object.keys(fam).filter(k => fam[k] > 0);
    const main = used.sort((a, b) => fam[b] - fam[a])[0];
    const famName = { recta: 'rectas (" ")', curva: 'inglesas (“ ”)', angular: 'latinas (« »)' };
    const famRe = { recta: /"/g, curva: /[“”]/g, angular: /[«»]/g };

    const rep = []; // flujo de palabras del bloque, para repeticiones
    paragraphs.forEach((t, p) => {
      if (!t) return;
      /* ---- raya ---- */
      if (es) {
        let m;
        if ((m = /^(\s*)([-–])(\s?)(?=[\p{L}¿¡«"“])/u.exec(t))) add(p, m[1].length, m[1].length + m[2].length + m[3].length, 'raya', 'El diálogo se abre con raya (—), no con guion.');
        if ((m = /^(\s*)—(\s+)/u.exec(t))) add(p, m[1].length, m[1].length + 1 + m[2].length, 'raya', 'Sin espacio entre la raya de diálogo y el texto.');
        const reSp = /(\S)\s+-\s+(?=\S)/g; while ((m = reSp.exec(t))) add(p, m.index + 1, m.index + m[0].length, 'raya', 'Guion con espacios: si es un inciso, va con raya (—).');
        const reEn = /\s–\s/g; while ((m = reEn.exec(t))) add(p, m.index, m.index + m[0].length, 'raya', 'Guion medio con espacios: en español, los incisos van con raya (—).');
        const rePunct = /([\p{L}\p{M}])([.,;:])—/gu; while ((m = rePunct.exec(t))) if (m.index > 0) add(p, m.index + 1, m.index + 3, 'raya', 'El punto o la coma van después de la raya de cierre: «—dijo—.»');
        const reClose = /\s—(?=[.,;:!?)»”]|$)/g; while ((m = reClose.exec(t))) if (m.index > 0) add(p, m.index, m.index + m[0].length, 'raya', 'Sin espacio antes de la raya de cierre.');
        const reBoth = /\s—\s+(?=[\p{L}¿¡])/gu; while ((m = reBoth.exec(t))) if (m.index > 0) add(p, m.index, m.index + m[0].length, 'raya', 'Raya con espacio a los dos lados: la de apertura va pegada a lo que sigue («—dijo»); la de cierre, a lo que precede («Ana—»).');
      } else {
        let m; const reSp = /(\S)\s+-\s+(?=\S)/g; while ((m = reSp.exec(t))) add(p, m.index + 1, m.index + m[0].length, 'raya', 'Spaced hyphen: use an em dash (—) or en dash (–).');
      }
      if (/--/.test(t)) { const re = /--+/g; let m; while ((m = re.exec(t))) add(p, m.index, m.index + m[0].length, 'raya', 'Dos guiones: ¿querías una raya (—)?'); }

      /* ---- comillas ---- */
      if (used.length > 1) for (const f of Object.keys(famRe)) if (f !== main && fam[f] > 0) {
        const re = new RegExp(famRe[f].source, 'g'); let m;
        while ((m = re.exec(t))) add(p, m.index, m.index + 1, 'comillas', 'Comillas ' + famName[f] + ' en un bloque que usa sobre todo ' + famName[main] + '.');
      }

      /* ---- espacios ---- */
      { let m;
        const reD = /(\S) {2,}(?=\S)/g; while ((m = reD.exec(t))) add(p, m.index + 1, m.index + m[0].length, 'espacios', 'Espacio doble.');
        const reB = / +(?=[,.;:!?)\]»”…])/g; while ((m = reB.exec(t))) if (lang !== 'fr') add(p, m.index, m.index + m[0].length, 'espacios', 'Espacio antes del signo de puntuación.');
        const reA = /[¿¡(\[«“] +/g; while ((m = reA.exec(t))) add(p, m.index + 1, m.index + m[0].length, 'espacios', 'Espacio después del signo de apertura.');
        const reC = /[,;](?=[\p{L}])/gu; while ((m = reC.exec(t))) add(p, m.index, m.index + 1, 'espacios', 'Falta espacio después de la coma o el punto y coma.');
      }

      /* ---- palabras ---- */
      for (const x of wordsOf(t)) {
        const low = x.w.toLowerCase();
        const cap = x.w[0] !== x.w[0].toLowerCase();
        const proper = cap && !isSentenceStart(t, x.from);
        if (es && low.length >= 7 && low.endsWith('mente') && !MENTE_NO.has(low)) add(p, x.from, x.to, 'mente', 'Adverbio en -mente.');
        if (lang === 'en' && low.length >= 5 && low.endsWith('ly') && isAdvEn && isAdvEn(low)) add(p, x.from, x.to, 'mente', 'Adverb in -ly.');
        if (freq && !proper && low.length >= 4 && !freq.has(low) && !freq.has(deacc(low))) add(p, x.from, x.to, 'rara', 'Palabra poco frecuente.');
        if (!proper && low.length >= 4 && !(STOP[lang] && STOP[lang].has(deacc(low)))) rep.push({ p, from: x.from, to: x.to, key: deacc(low) });
      }
    });

    /* ---- repeticiones: la misma palabra dentro de ~40 palabras ---- */
    if (on.repeticion) {
      const WINDOW = opts.window || 40;
      const last = new Map(); const flagged = new Set();
      rep.forEach((x, i) => {
        const j = last.get(x.key);
        if (j != null && i - j <= WINDOW) {
          for (const k of [j, i]) if (!flagged.has(k)) { flagged.add(k); const y = rep[k]; out.push({ p: y.p, from: y.from, to: y.to, type: 'repeticion', msg: '«' + paragraphs[y.p].slice(y.from, y.to) + '» se repite cerca.' }); }
        }
        last.set(x.key, i);
      });
    }
    out.sort((a, b) => a.p - b.p || a.from - b.from || a.to - b.to);
    return out;
  }
  function counts(issues) { const c = {}; for (const k of Object.keys(TYPES)) c[k] = 0; issues.forEach(i => c[i.type]++); return c; }

  EN.Review = { TYPES, check, counts, wordsOf, deacc };
})(typeof window !== 'undefined' ? window : globalThis);
