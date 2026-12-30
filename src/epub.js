/* ===================================================================
 * Tesela — exportación EPUB 3 (núcleo, sin DOM)
 * Paquete: mimetype (sin comprimir, primero), META-INF/container.xml, OEBPS/content.opf,
 * nav.xhtml (EPUB 3) + toc.ncx (lectores EPUB 2), un XHTML por capítulo, portada, CSS.
 * =================================================================== */
(function (global) {
  'use strict';
  const EN = global.EN;
  const { Model } = EN;

  function esc(s) {
    return String(s == null ? '' : s).replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\uFFFE\uFFFF]/g, '')
      .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  }
  // UUID estable a partir del proyecto (la misma obra conserva su identificador entre exportaciones)
  function stableUUID(seed) {
    let h1 = 0x811c9dc5, h2 = 0x01000193, h3 = 0x9e3779b9, h4 = 0x7f4a7c15;
    for (let i = 0; i < seed.length; i++) {
      const c = seed.charCodeAt(i);
      h1 = Math.imul(h1 ^ c, 16777619); h2 = Math.imul(h2 + c, 2246822519); h3 = Math.imul(h3 ^ (c << 3), 3266489917); h4 = Math.imul(h4 + h1, 668265263);
    }
    const hex = [h1, h2, h3, h4].map(x => (x >>> 0).toString(16).padStart(8, '0')).join('');
    return hex.slice(0, 8) + '-' + hex.slice(8, 12) + '-4' + hex.slice(13, 16) + '-' + ((parseInt(hex[16], 16) & 3) | 8).toString(16) + hex.slice(17, 20) + '-' + hex.slice(20, 32);
  }
  function mainLang(project) {
    const n = {};
    for (const ch of project.chapters) for (const id of ch.blocks) { const b = project.blocks[id]; if (b) n[b.lang || 'es'] = (n[b.lang || 'es'] || 0) + 1; }
    let best = 'es', max = 0; for (const [k, v] of Object.entries(n)) if (v > max) { best = k; max = v; }
    return best;
  }
  function wrapTitle(title, maxChars) {
    const words = String(title || 'Sin título').split(/\s+/).filter(Boolean); const lines = []; let cur = '';
    for (const w of words) { if ((cur + ' ' + w).trim().length > maxChars && cur) { lines.push(cur); cur = w; } else cur = (cur + ' ' + w).trim(); }
    if (cur) lines.push(cur);
    return lines.slice(0, 6);
  }
  // Portada generada (1600×2560): color de Tesela, mosaico, título y autor.
  function coverSVG(title, author, fontFamily) {
    const fam = esc(fontFamily || 'Georgia') + ', Georgia, serif';
    const lines = wrapTitle(title, 14);
    const size = lines.length > 3 ? 120 : 150;
    const y0 = 1180 - (lines.length - 1) * size * 0.6;
    let tiles = '';
    const colors = ['#6c6d97', '#4a4b6d', '#7d7fa8', '#9ea0c7', '#5f6089'];
    for (let r = 0; r < 4; r++) for (let c = 0; c < 4; c++) {
      const k = (r * 5 + c * 3) % colors.length;
      tiles += '<rect x="' + (560 + c * 124) + '" y="' + (300 + r * 124) + '" width="112" height="112" rx="10" fill="' + colors[k] + '"' + ((r + c) % 5 === 0 ? ' fill-opacity="0.45"' : '') + '/>';
    }
    return '<?xml version="1.0" encoding="UTF-8"?>\n<svg xmlns="http://www.w3.org/2000/svg" width="1600" height="2560" viewBox="0 0 1600 2560">' +
      '<rect width="1600" height="2560" fill="#56577E"/>' + tiles +
      '<rect x="200" y="960" width="1200" height="4" fill="#C9C9DC"/>' +
      lines.map((l, i) => '<text x="800" y="' + Math.round(y0 + 160 + i * size * 1.2) + '" font-family="' + fam + '" font-size="' + size + '" fill="#F4F3FA" text-anchor="middle">' + esc(l) + '</text>').join('') +
      (author ? '<text x="800" y="2200" font-family="' + fam + '" font-size="80" fill="#C9C9DC" text-anchor="middle">' + esc(author) + '</text>' : '') +
      '</svg>';
  }

  function xhtml(lang, title, body, extraHead) {
    return '<?xml version="1.0" encoding="UTF-8"?>\n<!DOCTYPE html>\n<html xmlns="http://www.w3.org/1999/xhtml" xmlns:epub="http://www.idpf.org/2007/ops" xml:lang="' + lang + '" lang="' + lang + '">\n<head><meta charset="UTF-8"/><title>' + esc(title) + '</title><link rel="stylesheet" type="text/css" href="estilo.css"/>' + (extraHead || '') + '</head>\n<body>' + body + '</body>\n</html>';
  }

  function chapterBody(project, ch, getText, md, bookLang) {
    const out = ['<section epub:type="chapter" role="doc-chapter">', '<h1 class="cap">' + esc(ch.title || '') + '</h1>'];
    let first = true;
    for (const id of ch.blocks) {
      const b = project.blocks[id]; if (!b) continue;
      const lang = b.lang || 'es';
      const tokens = md.parse(EN.util.wikiDisplay(getText(id) || ''), {});
      for (const t of tokens) {
        if (t.type === 'heading_open' || t.type === 'heading_close') t.tag = 'h' + Math.min(6, +t.tag.slice(1) + 1);
        if (t.level !== 0 || t.nesting === -1) continue;
        if (t.type === 'paragraph_open') { if (first) t.attrJoin('class', 'first'); first = false; }
        else if (t.type === 'hr') { t.attrJoin('class', 'escena'); first = true; }
        else if (t.type === 'heading_open') first = true;
        else first = false;
      }
      let html = md.renderer.render(tokens, md.options, {});
      html = html.replace(/<hr class="escena" \/>/g, '<p class="escena">* * *</p>');
      out.push(lang !== bookLang ? '<div xml:lang="' + esc(lang) + '" lang="' + esc(lang) + '">' + html + '</div>' : html);
    }
    out.push('</section>');
    return out.join('\n');
  }

  function css(o) {
    const fam = '"' + String(EN.Export.familyName(o.font)).replace(/"/g, '') + '", Georgia, serif';
    const indent = o.para === 'indent';
    return '@charset "UTF-8";\n' +
      'body { font-family: ' + fam + '; line-height: ' + (o.line * 1.2).toFixed(2) + '; margin: 0 5%; ' + (o.justify ? 'text-align: justify; -webkit-hyphens: auto; hyphens: auto;' : '') + ' }\n' +
      'p { margin: 0 0 ' + (indent ? '0' : '0.8em') + '; text-indent: ' + (indent ? '1.5em' : '0') + '; orphans: 2; widows: 2; }\n' +
      'p.first, h1 + p, h2 + p, h3 + p, h4 + p, blockquote p { text-indent: 0; }\n' +
      'h1.cap { font-weight: normal; font-size: 1.6em; text-align: center; margin: 2em 0 1.5em; page-break-before: always; break-before: page; }\n' +
      'h2, h3, h4 { font-weight: normal; margin: 1.4em 0 0.6em; page-break-after: avoid; break-after: avoid; } h2 { font-size: 1.3em; } h3 { font-size: 1.15em; } h4 { font-size: 1em; font-weight: bold; }\n' +
      'p.escena { text-align: center; text-indent: 0; margin: 1em 0; }\n' +
      'blockquote { margin: 0.6em 2em; font-style: italic; }\n' +
      'ul, ol { margin: 0.4em 0 0.4em 1.5em; padding: 0; }\n' +
      'a { color: inherit; }\n' +
      '.portadilla { text-align: center; margin-top: 30%; } .portadilla h1 { font-weight: normal; font-size: 2em; margin: 0 0 0.6em; } .portadilla p { text-indent: 0; font-size: 1.15em; }\n' +
      'div.cover { text-align: center; margin: 0; padding: 0; } div.cover img { max-width: 100%; max-height: 100%; }\n' +
      'nav ol { list-style: none; padding: 0; } nav li { margin: 0.4em 0; }\n';
  }

  /**
   * options: { font, line, para, justify, titlePage, author, cover: {bytes:Uint8Array, mime:'image/png'|'image/jpeg'} | null, date }
   */
  function buildEpub(project, getText, options) {
    const o = Object.assign({}, EN.Export.DEFAULTS, options || {});
    const lib = global.ENLib;
    const md = new lib.MarkdownIt('default', { html: false, linkify: false, typographer: false, xhtmlOut: true });
    md.validateLink = url => /^(https?:\/\/|mailto:)/i.test(String(url).trim());
    md.disable('image'); // las imágenes remotas no son válidas en un EPUB
    const lang = (o.lang || mainLang(project));
    const title = project.title || 'Sin título';
    const author = (o.author || '').trim();
    const uuid = 'urn:uuid:' + stableUUID('tesela|' + (project.created || '') + '|' + title);
    const modified = (o.date ? new Date(o.date) : new Date()).toISOString().replace(/\.\d+Z$/, 'Z');
    const u = lib.strToU8;
    const files = {};
    files['mimetype'] = [u('application/epub+zip'), { level: 0 }];
    files['META-INF/container.xml'] = u('<?xml version="1.0" encoding="UTF-8"?>\n<container version="1.0" xmlns="urn:oasis:names:tc:opendocument:xmlns:container"><rootfiles><rootfile full-path="OEBPS/content.opf" media-type="application/oebps-package+xml"/></rootfiles></container>');

    const manifest = [], spine = [], toc = [];
    // Portada
    let coverItem;
    if (o.cover && o.cover.bytes && /^image\/(png|jpeg)$/.test(o.cover.mime)) {
      const ext = o.cover.mime === 'image/png' ? 'png' : 'jpg';
      files['OEBPS/img/portada.' + ext] = [o.cover.bytes, { level: 0 }];
      coverItem = { href: 'img/portada.' + ext, mime: o.cover.mime };
    } else {
      files['OEBPS/img/portada.svg'] = u(coverSVG(title, author, EN.Export.familyName(o.font)));
      coverItem = { href: 'img/portada.svg', mime: 'image/svg+xml' };
    }
    manifest.push('<item id="cover-image" href="' + coverItem.href + '" media-type="' + coverItem.mime + '" properties="cover-image"/>');
    files['OEBPS/portada.xhtml'] = u(xhtml(lang, title, '<section epub:type="cover"><div class="cover"><img role="doc-cover" src="' + coverItem.href + '" alt="' + esc(title) + '"/></div></section>'));
    manifest.push('<item id="portada" href="portada.xhtml" media-type="application/xhtml+xml"/>');
    spine.push('<itemref idref="portada" linear="yes"/>');

    if (o.titlePage) {
      files['OEBPS/portadilla.xhtml'] = u(xhtml(lang, title, '<section epub:type="titlepage" class="portadilla"><h1>' + esc(title) + '</h1>' + (author ? '<p>' + esc(author) + '</p>' : '') + '</section>'));
      manifest.push('<item id="portadilla" href="portadilla.xhtml" media-type="application/xhtml+xml"/>');
      spine.push('<itemref idref="portadilla"/>');
    }
    manifest.push('<item id="nav" href="nav.xhtml" media-type="application/xhtml+xml" properties="nav"/>');
    manifest.push('<item id="ncx" href="toc.ncx" media-type="application/x-dtbncx+xml"/>');
    manifest.push('<item id="css" href="estilo.css" media-type="text/css"/>');

    project.chapters.forEach((ch, i) => {
      const name = 'cap' + String(i + 1).padStart(3, '0') + '.xhtml';
      files['OEBPS/' + name] = u(xhtml(lang, ch.title || ('Capítulo ' + (i + 1)), chapterBody(project, ch, getText, md, lang)));
      manifest.push('<item id="c' + (i + 1) + '" href="' + name + '" media-type="application/xhtml+xml"/>');
      spine.push('<itemref idref="c' + (i + 1) + '"/>');
      toc.push({ href: name, title: ch.title || ('Capítulo ' + (i + 1)) });
    });
    if (!toc.length) {
      files['OEBPS/vacio.xhtml'] = u(xhtml(lang, title, '<p>La obra todavía no tiene capítulos.</p>'));
      manifest.push('<item id="vacio" href="vacio.xhtml" media-type="application/xhtml+xml"/>');
      spine.push('<itemref idref="vacio"/>');
      toc.push({ href: 'vacio.xhtml', title });
    }

    files['OEBPS/nav.xhtml'] = u(xhtml(lang, 'Índice', '<nav epub:type="toc" id="toc" role="doc-toc"><h1>Índice</h1><ol>' + toc.map(t => '<li><a href="' + t.href + '">' + esc(t.title) + '</a></li>').join('') + '</ol></nav>' +
      '<nav epub:type="landmarks" id="landmarks" hidden="hidden"><ol><li><a epub:type="cover" href="portada.xhtml">Portada</a></li><li><a epub:type="bodymatter" href="' + toc[0].href + '">Comienzo</a></li></ol></nav>'));
    files['OEBPS/toc.ncx'] = u('<?xml version="1.0" encoding="UTF-8"?>\n<ncx xmlns="http://www.daisy.org/z3986/2005/ncx/" version="2005-1" xml:lang="' + lang + '"><head><meta name="dtb:uid" content="' + uuid + '"/><meta name="dtb:depth" content="1"/><meta name="dtb:totalPageCount" content="0"/><meta name="dtb:maxPageNumber" content="0"/></head>' +
      '<docTitle><text>' + esc(title) + '</text></docTitle>' + (author ? '<docAuthor><text>' + esc(author) + '</text></docAuthor>' : '') + '<navMap>' +
      toc.map((t, i) => '<navPoint id="np' + (i + 1) + '" playOrder="' + (i + 1) + '"><navLabel><text>' + esc(t.title) + '</text></navLabel><content src="' + t.href + '"/></navPoint>').join('') + '</navMap></ncx>');
    files['OEBPS/estilo.css'] = u(css(o));
    files['OEBPS/content.opf'] = u('<?xml version="1.0" encoding="UTF-8"?>\n<package xmlns="http://www.idpf.org/2007/opf" version="3.0" unique-identifier="bookid" xml:lang="' + lang + '">' +
      '<metadata xmlns:dc="http://purl.org/dc/elements/1.1/"><dc:identifier id="bookid">' + uuid + '</dc:identifier><dc:title>' + esc(title) + '</dc:title><dc:language>' + lang + '</dc:language>' +
      (author ? '<dc:creator id="autor">' + esc(author) + '</dc:creator><meta refines="#autor" property="role" scheme="marc:relators">aut</meta>' : '') +
      '<dc:date>' + modified.slice(0, 10) + '</dc:date><meta property="dcterms:modified">' + modified + '</meta><meta name="cover" content="cover-image"/><meta name="generator" content="Tesela ' + esc(EN.VERSION || '') + '"/></metadata>' +
      '<manifest>' + manifest.join('') + '</manifest><spine toc="ncx">' + spine.join('') + '</spine></package>');
    return lib.zipSync(files, { level: 6 });
  }

  EN.Epub = { buildEpub, coverSVG, stableUUID, mainLang, wrapTitle };
})(typeof window !== 'undefined' ? window : globalThis);
