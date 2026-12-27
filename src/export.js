/* ===================================================================
 * Tesela — exportación (núcleo, sin DOM)
 * DOCX armado a mano (WordprocessingML + zip con fflate), sin internet.
 * El PDF se hace con la impresión del navegador (ver ui-export.js).
 * =================================================================== */
(function (global) {
  'use strict';
  const EN = global.EN;
  const { Model } = EN;

  const LANGS = { es: 'es-AR', en: 'en-US', pt: 'pt-BR', fr: 'fr-FR', it: 'it-IT', de: 'de-DE' };
  const PAGES = { A4: { w: 11906, h: 16838 }, Carta: { w: 12240, h: 15840 }, A5: { w: 8391, h: 11906 } };
  const DEFAULTS = { font: 'Georgia', sizePt: 12, line: 1.5, page: 'A4', marginCm: 2.5, para: 'indent', justify: true, titlePage: true, chapterBreak: true, pageNumbers: true };

  function xmlEsc(s) {
    return String(s).replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\uFFFE\uFFFF]/g, '')
      .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  }
  // Primer nombre de familia de una lista CSS: '"Palatino Linotype", serif' -> Palatino Linotype
  function familyName(css) {
    const first = String(css || 'Georgia').split(',')[0].trim().replace(/^["']|["']$/g, '');
    return first && !/^(serif|sans-serif|monospace|system-ui)$/i.test(first) ? first : 'Georgia';
  }

  // Proyecto reducido para exportar una parte.
  function subset(project, scope, id) {
    if (scope === 'capitulo') {
      const ch = Model.chapter(project, id); if (!ch) throw new Error('No hay capítulo seleccionado.');
      return Object.assign({}, project, { chapters: [ch] });
    }
    if (scope === 'bloque') {
      const b = project.blocks[id]; const ch = Model.chapterOf(project, id); if (!b || !ch) throw new Error('No hay bloque seleccionado.');
      return Object.assign({}, project, { chapters: [Object.assign({}, ch, { blocks: [id] })] });
    }
    return project;
  }

  /* ---------- DOCX ---------- */
  function buildDocx(project, getText, options) {
    const o = Object.assign({}, DEFAULTS, options || {});
    const lib = global.ENLib;
    const md = new lib.MarkdownIt('default', { html: false, linkify: false, typographer: false });
    const font = xmlEsc(familyName(o.font));
    const sz = Math.round(o.sizePt * 2);
    const twPt = o.sizePt * 20; // twips por em
    const links = []; // [{id, href}]
    const body = [];

    const runProps = (st, lang) => {
      let p = '';
      if (st.b) p += '<w:b/>';
      if (st.i) p += '<w:i/>';
      if (st.s) p += '<w:strike/>';
      if (st.link) p += '<w:color w:val="0563C1"/><w:u w:val="single"/>';
      if (lang && lang !== 'es') p += '<w:lang w:val="' + (LANGS[lang] || lang) + '"/>';
      return p ? '<w:rPr>' + p + '</w:rPr>' : '';
    };
    const run = (text, st, lang) => '<w:r>' + runProps(st, lang) + '<w:t xml:space="preserve">' + xmlEsc(text) + '</w:t></w:r>';
    function inlineRuns(children, lang, prefix) {
      const st = { b: 0, i: 0, s: 0, link: null };
      let out = prefix ? run(prefix, st, lang) : '';
      let linkBuf = null;
      const emit = x => { if (linkBuf) linkBuf.push(x); else out += x; };
      for (const t of children) {
        switch (t.type) {
          case 'text': case 'code_inline': if (t.content) emit(run(t.content, st, lang)); break;
          case 'softbreak': emit(run(' ', st, lang)); break;
          case 'hardbreak': emit('<w:r><w:br/></w:r>'); break;
          case 'strong_open': st.b++; break; case 'strong_close': st.b--; break;
          case 'em_open': st.i++; break; case 'em_close': st.i--; break;
          case 's_open': st.s++; break; case 's_close': st.s--; break;
          case 'link_open': {
            const href = t.attrGet('href') || '';
            if (/^(https?:|mailto:)/i.test(href)) { st.link = href; linkBuf = []; } break;
          }
          case 'link_close':
            if (linkBuf) {
              const id = 'rIdL' + (links.length + 1); links.push({ id, href: st.link });
              out += '<w:hyperlink r:id="' + id + '">' + linkBuf.join('') + '</w:hyperlink>';
              linkBuf = null; st.link = null;
            }
            break;
          default: if (t.content && t.type !== 'image') emit(run(t.content, st, lang));
        }
      }
      if (linkBuf) out += linkBuf.join('');
      return out;
    }
    const para = (style, runs, extraPPr) => '<w:p><w:pPr><w:pStyle w:val="' + style + '"/>' + (extraPPr || '') + '</w:pPr>' + runs + '</w:p>';

    if (o.titlePage && project.title) {
      body.push(para('TituloObra', run(project.title, {}, 'es')));
    }
    project.chapters.forEach((ch, ci) => {
      const breakBefore = o.chapterBreak && (ci > 0 || (o.titlePage && project.title));
      body.push(para('TituloCapitulo', run(ch.title || '', {}, 'es'), breakBefore ? '<w:pageBreakBefore/>' : ''));
      let first = true;
      for (const id of ch.blocks) {
        const b = project.blocks[id]; if (!b) continue;
        const lang = b.lang || 'es';
        const tokens = md.parse(EN.util.wikiDisplay(getText(id) || ''), {});
        let quote = 0; const lists = []; let pendingStyle = null; let prefix = '';
        for (const t of tokens) {
          switch (t.type) {
            case 'heading_open': pendingStyle = 'Subtitulo' + Math.min(3, +t.tag.slice(1)); break;
            case 'paragraph_open':
              if (lists.length) { const L = lists[lists.length - 1]; pendingStyle = 'Lista'; prefix = L.ordered ? (L.n++) + '.\t' : '•\t'; }
              else if (quote) pendingStyle = 'Cita';
              else { pendingStyle = first ? 'CuerpoPrimero' : 'Cuerpo'; }
              break;
            case 'inline': {
              const style = pendingStyle || 'Cuerpo';
              const ind = lists.length > 1 ? '<w:ind w:left="' + (360 * lists.length + 360) + '" w:hanging="360"/>' : '';
              body.push(para(style, inlineRuns(t.children || [], lang, prefix), ind));
              if (style.startsWith('Subtitulo')) first = true;
              else if (style === 'Cuerpo' || style === 'CuerpoPrimero') first = false;
              pendingStyle = null; prefix = '';
              break;
            }
            case 'blockquote_open': quote++; break; case 'blockquote_close': quote--; break;
            case 'bullet_list_open': lists.push({ ordered: false }); break;
            case 'ordered_list_open': lists.push({ ordered: true, n: +(t.attrGet('start') || 1) }); break;
            case 'bullet_list_close': case 'ordered_list_close': lists.pop(); break;
            case 'hr': body.push(para('Separador', run('* * *', {}, 'es'))); first = true; break;
            case 'code_block': case 'fence':
              for (const line of t.content.replace(/\n$/, '').split('\n')) body.push(para('Cuerpo', run(line, {}, lang)));
              break;
          }
        }
      }
    });

    const page = PAGES[o.page] || PAGES.A4;
    const margin = Math.round(o.marginCm * 567);
    const sect = '<w:sectPr>' + (o.pageNumbers ? '<w:footerReference w:type="default" r:id="rIdF1"/>' : '') +
      '<w:pgSz w:w="' + page.w + '" w:h="' + page.h + '"/><w:pgMar w:top="' + margin + '" w:right="' + margin + '" w:bottom="' + margin + '" w:left="' + margin + '" w:header="708" w:footer="708" w:gutter="0"/>' +
      (o.titlePage && project.title ? '<w:titlePg/>' : '') + '</w:sectPr>';
    const NS = 'xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"';
    const documentXml = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<w:document ' + NS + '><w:body>' + body.join('') + sect + '</w:body></w:document>';

    const line = Math.round(o.line * 240);
    const jc = o.justify ? '<w:jc w:val="both"/>' : '';
    const indent = o.para === 'indent' ? '<w:ind w:firstLine="' + Math.round(twPt * 1.5) + '"/>' : '';
    const after = o.para === 'indent' ? 0 : Math.round(twPt * 0.8);
    const style = (id, name, pPr, rPr, extra) => '<w:style w:type="paragraph" w:customStyle="1" w:styleId="' + id + '"><w:name w:val="' + name + '"/><w:basedOn w:val="Normal"/><w:next w:val="Cuerpo"/>' + (extra || '') + '<w:qFormat/><w:pPr>' + (pPr || '') + '</w:pPr>' + (rPr ? '<w:rPr>' + rPr + '</w:rPr>' : '') + '</w:style>';
    const stylesXml = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<w:styles xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">' +
      '<w:docDefaults><w:rPrDefault><w:rPr><w:rFonts w:ascii="' + font + '" w:hAnsi="' + font + '" w:eastAsia="' + font + '" w:cs="' + font + '"/><w:sz w:val="' + sz + '"/><w:szCs w:val="' + sz + '"/><w:lang w:val="es-AR"/></w:rPr></w:rPrDefault>' +
      '<w:pPrDefault><w:pPr><w:spacing w:before="0" w:after="0" w:line="' + line + '" w:lineRule="auto"/></w:pPr></w:pPrDefault></w:docDefaults>' +
      '<w:style w:type="paragraph" w:default="1" w:styleId="Normal"><w:name w:val="Normal"/><w:qFormat/></w:style>' +
      style('Cuerpo', 'Cuerpo de texto', '<w:spacing w:after="' + after + '"/>' + indent + jc) +
      style('CuerpoPrimero', 'Cuerpo (primer párrafo)', '<w:spacing w:after="' + after + '"/><w:ind w:firstLine="0"/>' + jc) +
      style('TituloObra', 'Título de la obra', '<w:spacing w:before="' + Math.round(twPt * 12) + '" w:after="' + Math.round(twPt * 2) + '"/><w:jc w:val="center"/>', '<w:sz w:val="' + sz * 2 + '"/><w:szCs w:val="' + sz * 2 + '"/>') +
      style('TituloCapitulo', 'Título de capítulo', '<w:keepNext/><w:spacing w:before="' + Math.round(twPt * 4) + '" w:after="' + Math.round(twPt * 2) + '"/><w:jc w:val="center"/><w:outlineLvl w:val="0"/>', '<w:sz w:val="' + Math.round(sz * 1.5) + '"/><w:szCs w:val="' + Math.round(sz * 1.5) + '"/>') +
      style('Subtitulo1', 'Subtítulo 1', '<w:keepNext/><w:spacing w:before="' + Math.round(twPt * 1.2) + '" w:after="' + Math.round(twPt * 0.6) + '"/><w:outlineLvl w:val="1"/>', '<w:sz w:val="' + Math.round(sz * 1.3) + '"/>') +
      style('Subtitulo2', 'Subtítulo 2', '<w:keepNext/><w:spacing w:before="' + Math.round(twPt * 1.1) + '" w:after="' + Math.round(twPt * 0.5) + '"/><w:outlineLvl w:val="2"/>', '<w:sz w:val="' + Math.round(sz * 1.15) + '"/>') +
      style('Subtitulo3', 'Subtítulo 3', '<w:keepNext/><w:spacing w:before="' + twPt + '" w:after="' + Math.round(twPt * 0.4) + '"/><w:outlineLvl w:val="3"/>', '<w:b/>') +
      style('Cita', 'Cita', '<w:spacing w:before="' + Math.round(twPt * 0.4) + '" w:after="' + Math.round(twPt * 0.4) + '"/><w:ind w:left="720" w:right="720"/>' + jc, '<w:i/>') +
      style('Lista', 'Lista', '<w:ind w:left="720" w:hanging="360"/><w:tabs><w:tab w:val="left" w:pos="720"/></w:tabs>') +
      style('Separador', 'Separador de escena', '<w:spacing w:before="' + Math.round(twPt * 0.8) + '" w:after="' + Math.round(twPt * 0.8) + '"/><w:jc w:val="center"/>') +
      '<w:style w:type="paragraph" w:customStyle="1" w:styleId="Pie"><w:name w:val="Pie de página Tesela"/><w:pPr><w:jc w:val="center"/></w:pPr><w:rPr><w:sz w:val="' + Math.max(16, sz - 4) + '"/></w:rPr></w:style>' +
      '</w:styles>';
    const footerXml = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<w:ftr ' + NS + '><w:p><w:pPr><w:pStyle w:val="Pie"/></w:pPr><w:r><w:fldChar w:fldCharType="begin"/></w:r><w:r><w:instrText xml:space="preserve"> PAGE </w:instrText></w:r><w:r><w:fldChar w:fldCharType="separate"/></w:r><w:r><w:t>1</w:t></w:r><w:r><w:fldChar w:fldCharType="end"/></w:r></w:p></w:ftr>';
    const settingsXml = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<w:settings xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:defaultTabStop w:val="708"/><w:characterSpacingControl w:val="doNotCompress"/><w:compat><w:compatSetting w:name="compatibilityMode" w:uri="http://schemas.microsoft.com/office/word" w:val="15"/></w:compat></w:settings>';
    const rels = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">' +
      '<Relationship Id="rIdS1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/>' +
      '<Relationship Id="rIdS2" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/settings" Target="settings.xml"/>' +
      (o.pageNumbers ? '<Relationship Id="rIdF1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/footer" Target="footer1.xml"/>' : '') +
      links.map(l => '<Relationship Id="' + l.id + '" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/hyperlink" Target="' + xmlEsc(l.href) + '" TargetMode="External"/>').join('') +
      '</Relationships>';
    const now = new Date().toISOString().replace(/\.\d+Z$/, 'Z');
    const core = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<cp:coreProperties xmlns:cp="http://schemas.openxmlformats.org/package/2006/metadata/core-properties" xmlns:dc="http://purl.org/dc/elements/1.1/" xmlns:dcterms="http://purl.org/dc/terms/" xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance">' +
      '<dc:title>' + xmlEsc(project.title || '') + '</dc:title><dc:language>es-AR</dc:language><dcterms:created xsi:type="dcterms:W3CDTF">' + now + '</dcterms:created><dcterms:modified xsi:type="dcterms:W3CDTF">' + now + '</dcterms:modified></cp:coreProperties>';
    const app = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<Properties xmlns="http://schemas.openxmlformats.org/officeDocument/2006/extended-properties"><Application>Tesela</Application></Properties>';
    const types = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">' +
      '<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/>' +
      '<Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/>' +
      '<Override PartName="/word/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.styles+xml"/>' +
      '<Override PartName="/word/settings.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.settings+xml"/>' +
      (o.pageNumbers ? '<Override PartName="/word/footer1.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.footer+xml"/>' : '') +
      '<Override PartName="/docProps/core.xml" ContentType="application/vnd.openxmlformats-package.core-properties+xml"/>' +
      '<Override PartName="/docProps/app.xml" ContentType="application/vnd.openxmlformats-officedocument.extended-properties+xml"/></Types>';
    const rootRels = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">' +
      '<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/>' +
      '<Relationship Id="rId2" Type="http://schemas.openxmlformats.org/package/2006/relationships/metadata/core-properties" Target="docProps/core.xml"/>' +
      '<Relationship Id="rId3" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/extended-properties" Target="docProps/app.xml"/></Relationships>';
    const u = lib.strToU8;
    const files = {
      '[Content_Types].xml': u(types), '_rels/.rels': u(rootRels),
      'word/document.xml': u(documentXml), 'word/styles.xml': u(stylesXml), 'word/settings.xml': u(settingsXml),
      'word/_rels/document.xml.rels': u(rels), 'docProps/core.xml': u(core), 'docProps/app.xml': u(app)
    };
    if (o.pageNumbers) files['word/footer1.xml'] = u(footerXml);
    return lib.zipSync(files, { level: 6 });
  }

  EN.Export = { DEFAULTS, LANGS, PAGES, familyName, subset, buildDocx };
})(typeof window !== 'undefined' ? window : globalThis);
