/* ===================================================================
 * Tesela — exportar a DOCX y EPUB (archivos armados acá) y PDF (impresión del navegador)
 * =================================================================== */
(function () {
  'use strict';
  const EN = window.EN, U = EN.ui, X = EN.Export;
  const { Model, Compile } = EN;
  const { escapeHTML } = EN.util;
  const S = U.S, $ = U.$, $$ = U.$$;

  function exportPrefs() {
    const pr = S.prefs;
    if (!pr.export) {
      const editorFont = pr.font === 'custom' ? (pr.fontCustom || 'Georgia') : X.familyName(pr.font);
      pr.export = Object.assign({}, X.DEFAULTS, { font: editorFont, para: pr.para === 'indent' ? 'indent' : 'space', format: 'docx', scope: 'obra' });
    }
    return pr.export;
  }
  function safeName(s) { return String(s || 'novela').replace(/[\\/:*?"<>|]+/g, '_').trim().slice(0, 120) || 'novela'; }
  function fileBase(scope) {
    const P = U.P(); let n = P.title || 'novela';
    if (scope === 'capitulo') { const ch = Model.chapterOf(P, S.current); if (ch) n += ' - ' + ch.title; }
    if (scope === 'bloque') { const b = P.blocks[S.current]; if (b) n += ' - ' + Model.blockLabel(b, U.textOf(b.id)).text; }
    return safeName(n);
  }
  function targetProject(scope) {
    const P = U.P();
    if (scope === 'capitulo') { const ch = Model.chapterOf(P, S.current); return X.subset(P, 'capitulo', ch && ch.id); }
    if (scope === 'bloque') return X.subset(P, 'bloque', S.current);
    return P;
  }

  async function saveBytes(bytes, name, mime, ext, desc) {
    const blob = new Blob([bytes], { type: mime });
    if (window.showSaveFilePicker) {
      try {
        const opts = { suggestedName: name, types: [{ description: desc, accept: { [mime]: [ext] } }] };
        if (S.fsa && S.store && S.store.root) opts.startIn = S.store.root;
        const fh = await window.showSaveFilePicker(opts);
        const w = await fh.createWritable(); await w.write(blob); await w.close();
        return fh.name;
      } catch (e) { if (e && e.name === 'AbortError') return null; /* si falla, se descarga */ }
    }
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob); a.download = name;
    document.body.appendChild(a); a.click(); a.parentNode.removeChild(a);
    setTimeout(() => URL.revokeObjectURL(a.href), 8000);
    return name + ' (en Descargas)';
  }

  function exportDocx(o) {
    U.syncEditorNow();
    const bytes = X.buildDocx(targetProject(o.scope), U.textOf, o);
    return saveBytes(bytes, fileBase(o.scope) + '.docx', 'application/vnd.openxmlformats-officedocument.wordprocessingml.document', '.docx', 'Documento de Word');
  }

  // Portada PNG a partir del SVG generado (si el navegador no puede, queda la SVG)
  function svgToPng(svg) {
    return new Promise(resolve => {
      try {
        const img = new Image();
        const done = v => { clearTimeout(t); resolve(v); };
        const t = setTimeout(() => resolve(null), 4000);
        img.onload = () => {
          try {
            const c = document.createElement('canvas'); c.width = 1600; c.height = 2560;
            const ctx = c.getContext('2d'); if (!ctx) return done(null);
            ctx.drawImage(img, 0, 0, 1600, 2560);
            if (!c.toBlob) return done(null);
            c.toBlob(b => { if (!b) return done(null); b.arrayBuffer().then(ab => done({ bytes: new Uint8Array(ab), mime: 'image/png' }), () => done(null)); }, 'image/png');
          } catch (_) { done(null); }
        };
        img.onerror = () => done(null);
        img.src = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(svg);
      } catch (_) { resolve(null); }
    });
  }
  async function exportEpub(o, coverFile) {
    U.syncEditorNow();
    const proj = targetProject(o.scope);
    let cover = null;
    if (o.coverMode === 'imagen' && coverFile) {
      const mime = /png$/i.test(coverFile.type) ? 'image/png' : 'image/jpeg';
      cover = { bytes: new Uint8Array(await coverFile.arrayBuffer()), mime };
    } else cover = await svgToPng(EN.Epub.coverSVG(proj.title, o.author, X.familyName(o.font)));
    const bytes = EN.Epub.buildEpub(proj, U.textOf, Object.assign({}, o, { cover }));
    return saveBytes(bytes, fileBase(o.scope) + '.epub', 'application/epub+zip', '.epub', 'Libro electrónico EPUB');
  }

  // PDF: se arma una vista de impresión y se abre el diálogo del navegador («Guardar como PDF»).
  function printCSS(o) {
    const size = o.page === 'Carta' ? 'letter' : (o.page === 'A5' ? 'A5' : 'A4');
    const fam = '"' + X.familyName(o.font).replace(/"/g, '') + '", Georgia, serif';
    const num = o.pageNumbers ? '@bottom-center { content: counter(page); font-family: ' + fam + '; font-size: ' + Math.max(8, o.sizePt - 2) + 'pt; }' : '';
    return '@page { size: ' + size + '; margin: ' + o.marginCm + 'cm; ' + num + ' }' +
      (o.titlePage && o.pageNumbers ? '@page :first { @bottom-center { content: none; } }' : '') +
      '#printArea { font-family: ' + fam + '; font-size: ' + o.sizePt + 'pt; line-height: ' + (o.line * 1.2).toFixed(2) + '; ' + (o.justify ? 'text-align: justify; hyphens: auto;' : '') + ' }';
  }
  function exportPdf(o) {
    U.syncEditorNow();
    const proj = targetProject(o.scope);
    const old = $('#printArea'); if (old) old.parentNode.removeChild(old);
    const area = document.createElement('div');
    area.id = 'printArea';
    area.className = 'print-' + (o.para === 'indent' ? 'indent' : 'space') + (o.chapterBreak ? ' print-breaks' : '') + (o.titlePage && proj.title ? ' print-titlepage' : '');
    area.innerHTML = Compile.toHTML(proj, U.textOf, { withTitle: !!(o.titlePage && proj.title) });
    const st = document.createElement('style'); st.id = 'printStyle'; st.textContent = printCSS(o);
    document.head.appendChild(st);
    document.body.appendChild(area);
    document.body.classList.add('printing');
    const prevTitle = document.title; document.title = fileBase(o.scope);
    const cleanup = () => {
      document.body.classList.remove('printing');
      if (area.parentNode) area.parentNode.removeChild(area);
      if (st.parentNode) st.parentNode.removeChild(st);
      document.title = prevTitle;
      window.removeEventListener('afterprint', cleanup);
    };
    window.addEventListener('afterprint', cleanup);
    setTimeout(() => { try { window.print(); } catch (_) { cleanup(); } }, 50);
    return area;
  }

  function openExport() {
    if (!U.P()) return;
    U.syncEditorNow();
    const o = exportPrefs();
    const P = U.P();
    const ch = S.current ? Model.chapterOf(P, S.current) : null;
    if (o.scope !== 'obra' && !S.current) o.scope = 'obra';
    const fonts = U.FONTS.filter(f => f[1] !== 'custom').map(f => X.familyName(f[1]));
    if (!fonts.includes(o.font)) fonts.unshift(o.font);
    const radio = (name, val, label, cur) => '<label class="opt"><input type="radio" name="' + name + '" value="' + val + '"' + (cur === val ? ' checked' : '') + '> ' + label + '</label>';
    const driveOn = !!(EN.ui.drive && EN.ui.drive.enabled());
    if (!driveOn && o.format === 'gdocs') o.format = 'docx';
    if (driveOn) EN.ui.drive.Auth.preload();
    U.openModal('<h2>Exportar</h2><div class="settings-grid export-grid">' +
      '<label>Qué</label><div>' + radio('xScope', 'obra', 'Obra completa', o.scope) + (ch ? radio('xScope', 'capitulo', 'Capítulo «' + escapeHTML(ch.title) + '»', o.scope) + radio('xScope', 'bloque', 'Bloque actual', o.scope) : '') + '</div>' +
      '<label>Formato</label><div>' + radio('xFormat', 'docx', 'Word (DOCX)', o.format) + radio('xFormat', 'pdf', 'PDF', o.format) + radio('xFormat', 'epub', 'EPUB (libro electrónico)', o.format) + (driveOn ? radio('xFormat', 'gdocs', 'Google Docs', o.format) : '') + radio('xFormat', 'zip', 'Proyecto completo (.zip)', o.format) + '</div>' +
      '<label class="x-epub" for="xAuthor">Autor</label><div class="x-epub"><input id="xAuthor" type="text" placeholder="Nombre que figura en el libro" value="' + escapeHTML(o.author || '') + '"></div>' +
      '<label class="x-epub">Portada</label><div class="x-epub">' + radio('xCover', 'generada', 'Generada con el título', o.coverMode || 'generada') + radio('xCover', 'imagen', 'Imagen propia (JPG o PNG)', o.coverMode) + ' <input id="xCoverFile" type="file" accept="image/jpeg,image/png"></div>' +
      '<label for="xFont">Tipografía</label><div><select id="xFont">' + fonts.map(f => '<option' + (f === o.font ? ' selected' : '') + '>' + escapeHTML(f) + '</option>').join('') + '</select> <input id="xSize" type="number" min="8" max="24" step="0.5" value="' + o.sizePt + '" style="width:70px"> pt</div>' +
      '<label for="xLine">Interlineado</label><div><select id="xLine">' + [1, 1.15, 1.5, 2].map(v => '<option value="' + v + '"' + (+o.line === v ? ' selected' : '') + '>' + String(v).replace('.', ',') + '</option>').join('') + '</select></div>' +
      '<label for="xPage">Página</label><div><select id="xPage">' + ['A4', 'Carta', 'A5'].map(v => '<option' + (o.page === v ? ' selected' : '') + '>' + v + '</option>').join('') + '</select> márgenes <input id="xMargin" type="number" min="1" max="5" step="0.5" value="' + o.marginCm + '" style="width:60px"> cm</div>' +
      '<label for="xPara">Párrafos</label><div><select id="xPara"><option value="indent"' + (o.para === 'indent' ? ' selected' : '') + '>Con sangría</option><option value="space"' + (o.para !== 'indent' ? ' selected' : '') + '>Separados por espacio</option></select> <label><input id="xJustify" type="checkbox"' + (o.justify ? ' checked' : '') + '> justificado</label></div>' +
      '<label>Incluir</label><div class="checks"><label><input id="xTitle" type="checkbox"' + (o.titlePage ? ' checked' : '') + '> portada con el título</label><label><input id="xBreak" type="checkbox"' + (o.chapterBreak ? ' checked' : '') + '> cada capítulo en página nueva</label><label><input id="xNum" type="checkbox"' + (o.pageNumbers ? ' checked' : '') + '> números de página</label></div>' +
      '</div><p class="hint" id="xHint"></p>' +
      '<div class="modal-actions"><button data-close="cancel">Cancelar</button><button class="primary" id="xGo">Exportar</button></div>', (box, close) => {
      const read = () => {
        o.scope = (box.querySelector('input[name="xScope"]:checked') || {}).value || 'obra';
        o.format = (box.querySelector('input[name="xFormat"]:checked') || {}).value || 'docx';
        o.font = $('#xFont', box).value; o.sizePt = Math.max(8, Math.min(24, +$('#xSize', box).value || 12));
        o.line = +$('#xLine', box).value; o.page = $('#xPage', box).value; o.marginCm = Math.max(1, Math.min(5, +$('#xMargin', box).value || 2.5));
        o.para = $('#xPara', box).value; o.justify = $('#xJustify', box).checked;
        o.author = $('#xAuthor', box).value; o.coverMode = (box.querySelector('input[name="xCover"]:checked') || {}).value || 'generada';
        $$('.x-epub', box).forEach(el => { el.hidden = o.format !== 'epub'; });
        $('#xCoverFile', box).hidden = o.coverMode !== 'imagen';
        o.titlePage = $('#xTitle', box).checked; o.chapterBreak = $('#xBreak', box).checked; o.pageNumbers = $('#xNum', box).checked;
        U.savePrefs();
        $$('.export-grid > label, .export-grid > div', box).forEach((el, i) => { if (i > 3 && !el.classList.contains('x-epub')) el.hidden = o.format === 'zip'; });
        $('#xHint', box).innerHTML = o.format === 'zip'
          ? 'Un .zip con la carpeta entera del proyecto (bloques, versiones, fichas, papelera). Sirve para pasarlo del celular a la PC o al revés: en el otro equipo, en el inicio, «Importar un proyecto (.zip)».'
          : o.format === 'epub'
          ? 'EPUB 3 con índice, un archivo por capítulo, portada, metadatos e idioma de cada bloque. La tipografía se declara, pero muchos lectores usan la suya o dejan elegirla. Página, márgenes y números de página no se aplican. Para Kindle: mandalo con «Send to Kindle» (acepta EPUB).'
          : o.format === 'gdocs'
          ? 'Se sube a tu Google Drive (carpeta «Tesela (proyectos)») como documento de Google, con los mismos estilos que el DOCX. Va en un solo sentido: lo que edites en Docs no vuelve a Tesela; para traer texto de Docs, descargalo como DOCX y usá «Importar». La primera vez pide conectar con Google.'
          : o.format === 'pdf'
          ? 'Se abre el diálogo de impresión: en «Destino» elegí <b>Guardar como PDF</b> y, en «Más opciones», desactivá <b>Encabezados y pies de página</b> del navegador. Los números de página que pone Tesela necesitan Chrome o Edge recientes.'
          : 'Se arma un .docx que abre en Word, LibreOffice o Google Docs, con estilos editables (Cuerpo, Título de capítulo, Cita) y el idioma de cada bloque para el corrector.';
      };
      box.addEventListener('change', read); box.addEventListener('input', read); read();
      $('#xGo', box).addEventListener('click', async () => {
        read(); close(true);
        try {
          if (o.format === 'zip') { await EN.ui.saveProjectZip(); return; }
          if (o.format === 'gdocs') { await EN.ui.drive.exportDocs(o); return; }
          if (o.format === 'pdf') exportPdf(o);
          else if (o.format === 'epub') {
            const f = $('#xCoverFile', box).files && $('#xCoverFile', box).files[0];
            if (o.coverMode === 'imagen' && !f) U.toast('No elegiste imagen: uso la portada generada.');
            const name = await exportEpub(o, f); if (name) U.toast('Exportado: ' + name);
          }
          else { const name = await exportDocx(o); if (name) U.toast('Exportado: ' + name); }
        } catch (e) { U.alertModal('No se pudo exportar', escapeHTML(e.message)); }
      });
    });
  }

  U.openExport = openExport;
  U.saveBytes = saveBytes;
  EN.app.exportDocxBytes = o => X.buildDocx(targetProject(o.scope || 'obra'), U.textOf, Object.assign({}, X.DEFAULTS, o));
  EN.app.exportEpubBytes = o => EN.Epub.buildEpub(targetProject(o.scope || 'obra'), U.textOf, Object.assign({}, X.DEFAULTS, o));
  EN.app.exportEpub = (o, f) => exportEpub(Object.assign({}, X.DEFAULTS, o), f);
  EN.app.exportPdf = o => exportPdf(Object.assign({}, X.DEFAULTS, o));
})();
