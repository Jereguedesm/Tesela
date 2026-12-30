/* ===================================================================
 * Tesela — importar DOCX (Word, Google Docs exportado), Markdown y texto (núcleo)
 * parse*() -> lista de piezas: {t:'h', level, text, md} | {t:'p', md} | {t:'sep'} | {t:'break'}
 * segment(piezas, opciones) -> [{ title, blocks: [{ title, md }] }]
 * Conserva cursiva, negrita, tachado, rayas y comillas tal cual.
 * =================================================================== */
(function (global) {
  'use strict';
  const EN = global.EN;
  const W = 'http://schemas.openxmlformats.org/wordprocessingml/2006/main';
  const SEP_RE = /^\s*(?:(?:[*·•~#]\s*){1,5}|(?:[-–—_=]\s*){3,}|◊|§|\*\s?\*\s?\*)\s*$/u;

  /* ---------- Markdown en línea ---------- */
  function escMd(s) { return s.replace(/([\\`*_\[\]<~])/g, '\\$1'); }
  function escLineStart(s) { return s.replace(/^(\s*)([#>+])/, '$1\\$2').replace(/^(\s*)-(\s)/, '$1\\-$2').replace(/^(\s*\d+)([.)])(\s)/, '$1\\$2$3'); }
  // segs: [{text, b, i, s}] -> Markdown
  function segsToMd(segs) {
    const merged = [];
    for (const g of segs) {
      if (!g.text) continue;
      const last = merged[merged.length - 1];
      if (last && last.b === g.b && last.i === g.i && last.s === g.s) last.text += g.text;
      else merged.push(Object.assign({}, g));
    }
    let out = '';
    for (const g of merged) {
      if (g.text === '\n') { out = out.replace(/ +$/, '') + '  \n'; continue; }
      const parts = g.text.split('\n');
      parts.forEach((piece, k) => {
        if (k > 0) out = out.replace(/ +$/, '') + '  \n';
        const m = /^(\s*)([\s\S]*?)(\s*)$/.exec(piece);
        const core = m[2];
        if (!core) { out += piece; return; }
        let open = '', close = '';
        if (g.s) { open += '~~'; close = '~~' + close; }
        if (g.b) { open += '**'; close = '**' + close; }
        if (g.i) { open += '*'; close = '*' + close; }
        out += m[1] + open + escMd(core) + close + m[3];
      });
    }
    return escLineStart(out.replace(/\t/g, ' ').replace(/ {2,}(?!\n)/g, ' ').trim());
  }
  const plain = md => md.replace(/\\([\\`*_\[\]<~#>+\-.)])/g, '$1').replace(/(\*\*|~~|\*)/g, '').trim();

  /* ---------- DOCX ---------- */
  function onFlag(el) {
    if (!el) return false;
    const v = el.getAttributeNS(W, 'val') || el.getAttribute('w:val');
    return !(v === '0' || v === 'false' || v === 'none');
  }
  const child = (el, name) => { if (!el) return null; for (const c of el.childNodes) if (c.localName === name) return c; return null; };
  const attr = (el, name) => el ? (el.getAttributeNS(W, name) || el.getAttribute('w:' + name)) : null;

  function readStyles(xml) {
    const map = {};
    if (!xml) return map;
    if (/<!(DOCTYPE|ENTITY)/i.test(xml)) return map; // un DOCX real no trae DOCTYPE: se ignora (evita bombas de entidades)
    const doc = new global.DOMParser().parseFromString(xml, 'application/xml');
    for (const s of doc.getElementsByTagNameNS(W, 'style')) {
      const id = attr(s, 'styleId'); if (!id) continue;
      const name = attr(child(s, 'name'), 'val') || '';
      const pPr = child(s, 'pPr'); const rPr = child(s, 'rPr');
      const ol = attr(child(pPr, 'outlineLvl'), 'val');
      map[id] = { name, basedOn: attr(child(s, 'basedOn'), 'val'), outline: ol != null ? +ol : null, b: rPr ? onFlag(child(rPr, 'b')) && !!child(rPr, 'b') : false, i: rPr ? !!child(rPr, 'i') && onFlag(child(rPr, 'i')) : false };
    }
    return map;
  }
  function styleInfo(styles, id) {
    let level = null, quote = false, title = false, b = false, i = false, cur = id, guard = 0;
    while (cur && styles[cur] && guard++ < 10) {
      const s = styles[cur]; const n = (s.name || '').toLowerCase();
      if (level == null) {
        let m;
        if ((m = /^(?:heading|t[ií]tulo|titulo|encabezado)\s*(\d)$/.exec(n)) || (m = /^(?:heading|ttulo|titulo|t[ií]tulo)(\d)$/i.exec(cur))) level = +m[1];
        else if (s.outline != null && s.outline < 9) level = s.outline + 1;
        else if (/^(title|t[ií]tulo|t[ií]tulo de la obra)$/.test(n) || /^(Title|Ttulo|Titulo|TituloObra)$/.test(cur)) title = true;
      }
      if (/quote|cita/.test(n)) quote = true;
      b = b || s.b; i = i || s.i;
      cur = s.basedOn;
    }
    if (!id) { // sin estilo: Normal
      const s = styles.Normal; if (s) { b = s.b; i = s.i; }
    }
    return { level, quote, title, b, i };
  }
  function parseDocx(bytes) {
    const lib = global.ENLib;
    let files;
    try { files = EN.util.safeUnzip(bytes); } catch (e) { if (e && e.name === 'UnsafeArchive') throw e; throw new Error('El archivo no es un DOCX válido.'); }
    const docXml = files['word/document.xml'];
    if (!docXml) throw new Error('El DOCX no tiene word/document.xml.');
    const styles = readStyles(files['word/styles.xml'] ? lib.strFromU8(files['word/styles.xml']) : '');
    const docText = lib.strFromU8(docXml);
    if (/<!(DOCTYPE|ENTITY)/i.test(docText)) throw new Error('El DOCX trae declaraciones XML que Tesela no acepta (DOCTYPE/ENTITY).');
    const doc = new global.DOMParser().parseFromString(docText, 'application/xml');
    if (doc.getElementsByTagName('parsererror').length) throw new Error('No pude leer el contenido del DOCX.');
    const body = doc.getElementsByTagNameNS(W, 'body')[0];
    const items = [];
    const paras = [];
    for (const el of body.childNodes) {
      if (el.localName === 'p') paras.push(el);
      else if (el.localName === 'tbl' || el.localName === 'sdt') for (const p of el.getElementsByTagNameNS(W, 'p')) paras.push(p);
    }
    for (const p of paras) {
      const pPr = child(p, 'pPr');
      const sid = attr(child(pPr, 'pStyle'), 'val');
      const info = styleInfo(styles, sid);
      const ol = attr(child(pPr, 'outlineLvl'), 'val');
      if (ol != null && +ol < 9 && info.level == null) info.level = +ol + 1;
      if (pPr && child(pPr, 'pageBreakBefore') && onFlag(child(pPr, 'pageBreakBefore'))) items.push({ t: 'break' });
      const segs = []; let pageBreak = false;
      for (const r of p.getElementsByTagNameNS(W, 'r')) {
        let anc = r.parentNode, deleted = false;
        while (anc && anc !== p) { if (anc.localName === 'del' || anc.localName === 'moveFrom') { deleted = true; break; } anc = anc.parentNode; }
        if (deleted) continue;
        const rPr = child(r, 'rPr');
        const rs = attr(child(rPr, 'rStyle'), 'val');
        const cs = rs ? styleInfo(styles, rs) : { b: false, i: false };
        const bEl = child(rPr, 'b'), iEl = child(rPr, 'i'), sEl = child(rPr, 'strike') || child(rPr, 'dstrike');
        const fl = { b: bEl ? onFlag(bEl) : (cs.b || info.b), i: iEl ? onFlag(iEl) : (cs.i || info.i), s: sEl ? onFlag(sEl) : false };
        if (info.level != null || info.title) { fl.b = false; } // los títulos ya son títulos
        for (const c of r.childNodes) {
          if (c.localName === 't') segs.push(Object.assign({ text: c.textContent }, fl));
          else if (c.localName === 'tab') segs.push(Object.assign({ text: ' ' }, fl));
          else if (c.localName === 'noBreakHyphen') segs.push(Object.assign({ text: '\u2011' }, fl));
          else if (c.localName === 'br') { if (attr(c, 'type') === 'page') pageBreak = true; else segs.push({ text: '\n' }); }
          else if (c.localName === 'cr') segs.push({ text: '\n' });
        }
      }
      const md = segsToMd(segs);
      const text = segs.map(g => g.text).join('').replace(/\s+/g, ' ').trim();
      if (text) {
        if (info.title) items.push({ t: 'title', text });
        else if (info.level != null) items.push({ t: 'h', level: info.level, text, md });
        else if (SEP_RE.test(text)) items.push({ t: 'sep' });
        else {
          const list = pPr && child(pPr, 'numPr');
          items.push({ t: 'p', md: (info.quote ? '> ' : list ? '- ' : '') + md });
        }
      }
      if (pageBreak) items.push({ t: 'break' });
      if (pPr && child(pPr, 'sectPr')) items.push({ t: 'break' });
    }
    return items;
  }

  /* ---------- Markdown ---------- */
  function parseMarkdown(text) {
    const items = []; let buf = [];
    const flush = () => { if (buf.length) { const md = buf.join('\n').trim(); if (md) items.push({ t: 'p', md }); buf = []; } };
    for (const raw of String(text).replace(/\r\n?/g, '\n').split('\n')) {
      const line = raw.replace(/\s+$/, '');
      let m;
      if (!line.trim()) { flush(); continue; }
      if ((m = /^(#{1,6})\s+(.*?)\s*#*$/.exec(line))) { flush(); items.push({ t: 'h', level: m[1].length, text: plain(m[2]), md: m[2] }); continue; }
      if (/^\s*(?:\*\s*){3,}$|^\s*(?:-\s*){3,}$|^\s*(?:_\s*){3,}$/.test(line) || (SEP_RE.test(line) && !buf.length)) { flush(); items.push({ t: 'sep' }); continue; }
      buf.push(line);
    }
    flush();
    return items;
  }

  /* ---------- Texto plano ---------- */
  const CH_RE = /^\s*(?:(?:cap[ií]tulo|chapter|parte|part|libro|book)\b.{0,60}|pr[oó]logo|ep[ií]logo|prologue|epilogue|interludio|[IVXLCDM]{1,7}\.?|\d{1,3}\.?)\s*$/iu;
  function parseText(text) {
    const src = String(text).replace(/\r\n?/g, '\n');
    const blankSep = /\n\s*\n/.test(src);
    const chunks = blankSep ? src.split(/\n\s*\n/) : src.split('\n');
    const items = [];
    for (const c of chunks) {
      const t = c.trim(); if (!t) continue;
      if (SEP_RE.test(t)) { items.push({ t: 'sep' }); continue; }
      if (!/\n/.test(t) && t.length <= 70 && CH_RE.test(t)) { items.push({ t: 'h', level: 1, text: t, md: escMd(t) }); continue; }
      items.push({ t: 'p', md: escLineStart(t.split('\n').map(escMd).join('  \n')) });
    }
    return items;
  }

  /* ---------- Partir en capítulos y bloques ---------- */
  function headingLevels(items) { const s = new Set(); items.forEach(i => { if (i.t === 'h') s.add(i.level); }); return [...s].sort((a, b) => a - b); }
  function defaultOptions(items) {
    const lv = headingLevels(items);
    const chapterLevel = lv.length ? lv[0] : 0;
    return { chapterLevel, splitHeading: true, splitSep: true, splitBreak: true, keepHeadings: false };
  }
  function segment(items, o) {
    o = Object.assign({ chapterLevel: 1, splitHeading: true, splitSep: true, splitBreak: true, keepHeadings: false }, o || {});
    const L = o.chapterLevel; // 0 = sin capítulos por títulos
    const chapters = []; let ch = null, bl = null;
    const newChapter = title => { ch = { title, blocks: [] }; chapters.push(ch); bl = null; };
    const newBlock = title => { if (!ch) newChapter(''); bl = { title: title || '', md: [] }; ch.blocks.push(bl); };
    const push = md => { if (!bl) newBlock(''); bl.md.push(md); };
    for (const it of items) {
      if (it.t === 'title') continue;
      if (it.t === 'h' && L && it.level === L) { newChapter(it.text); continue; }
      if (it.t === 'h' && L && it.level < L) { newChapter(it.text); continue; }
      if (it.t === 'h' && (L ? it.level === L + 1 : it.level === 1) && o.splitHeading) {
        newBlock(it.text);
        if (o.keepHeadings) push('## ' + it.md);
        continue;
      }
      if (it.t === 'h') { push('#'.repeat(Math.min(3, Math.max(2, L ? it.level - L + 1 : it.level))) + ' ' + it.md); continue; }
      if (it.t === 'sep') { if (o.splitSep) { if (bl && bl.md.length) bl = null; } else if (bl && bl.md.length) push('---'); continue; }
      if (it.t === 'break') { if (o.splitBreak && bl && bl.md.length) bl = null; continue; }
      push(it.md);
    }
    const out = chapters.map(c => ({ title: c.title, blocks: c.blocks.map(b => ({ title: b.title, md: b.md.join('\n\n').replace(/\n\n---$/, '') })).filter(b => b.md.trim() || b.title) })).filter(c => c.blocks.length || c.title);
    out.forEach((c, i) => { if (!c.title) c.title = i === 0 ? 'Inicio' : 'Capítulo ' + (i + 1); if (!c.blocks.length) c.blocks.push({ title: '', md: '' }); });
    return out;
  }
  function parseFile(name, bytes) {
    const lower = String(name || '').toLowerCase();
    const lib = global.ENLib;
    if (/\.docx$/.test(lower)) return parseDocx(bytes);
    const text = lib.strFromU8(bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes)).replace(/^\uFEFF/, '');
    if (/\.(md|markdown)$/.test(lower)) return parseMarkdown(text);
    if (/\.(txt|text)$/.test(lower)) return parseText(text);
    if (bytes[0] === 0x50 && bytes[1] === 0x4b) return parseDocx(bytes);
    throw new Error('Formato no reconocido: ' + name + '. Usá .docx, .md o .txt.');
  }

  /* Arma los archivos de un proyecto nuevo a partir de capítulos ya cortados (segment).
   * Devuelve { ruta: texto } listo para guardar en cualquier almacenamiento. */
  async function buildProjectFiles(title, chapters, lang, settings) {
    const store = new EN.MemoryStore(title);
    const p = await EN.Persist.init(store, title);
    const first = p.chapters[0]; const firstId = first.blocks[0];
    const texts = {};
    chapters.forEach((c, ci) => {
      const ch = ci === 0 ? first : EN.Model.addChapter(p, c.title);
      if (ci === 0) ch.title = c.title;
      c.blocks.forEach((b, bi) => {
        const blk = ci === 0 && bi === 0 ? p.blocks[firstId] : EN.Model.addBlock(p, ch.id, null, {});
        blk.title = b.title || ''; blk.lang = lang || 'es';
        texts[blk.file] = b.md || '';
      });
    });
    Object.assign(p.settings, settings || {});
    for (const [f, t] of Object.entries(texts)) await store.writeText(f, t);
    await store.writeText('project.json', EN.Model.serializeProject(p));
    const out = {};
    for (const k of await store.listAll()) out[k] = await store.readText(k);
    return out;
  }

  EN.Importer = { buildProjectFiles, parseDocx, parseMarkdown, parseText, parseFile, segment, defaultOptions, headingLevels, segsToMd, SEP_RE };
})(typeof window !== 'undefined' ? window : globalThis);
