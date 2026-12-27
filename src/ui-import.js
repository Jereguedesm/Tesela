/* ===================================================================
 * Tesela — importar DOCX / Markdown / texto con vista previa del corte
 * =================================================================== */
(function () {
  'use strict';
  const EN = window.EN, U = EN.ui, I = EN.Importer;
  const { Model } = EN;
  const { escapeHTML, fmtNum, countWords } = EN.util;
  const S = U.S, $ = U.$, $$ = U.$$;
  const LANG_OPTS = [['es', 'Español'], ['en', 'English'], ['pt', 'Português'], ['fr', 'Français'], ['it', 'Italiano'], ['de', 'Deutsch']];

  function pickFile() {
    const inp = document.createElement('input');
    inp.type = 'file'; inp.accept = '.docx,.md,.markdown,.txt,application/vnd.openxmlformats-officedocument.wordprocessingml.document,text/markdown,text/plain';
    inp.addEventListener('change', async () => {
      const f = inp.files && inp.files[0]; if (!f) return;
      try { await preview(f.name, new Uint8Array(await f.arrayBuffer())); }
      catch (e) { U.alertModal('No se pudo importar', escapeHTML(e.message)); }
    });
    inp.click();
  }

  function applyMerges(chapters, merges) {
    return chapters.map((c, ci) => {
      const blocks = [];
      c.blocks.forEach((b, bi) => {
        if (bi > 0 && merges.has(ci + ':' + bi) && blocks.length) { const last = blocks[blocks.length - 1]; last.md = [last.md, b.title && !last.keepTitle ? '## ' + b.title : '', b.md].filter(Boolean).join('\n\n'); }
        else blocks.push(Object.assign({}, b));
      });
      return { title: c.title, blocks };
    });
  }

  async function preview(name, bytes) {
    const items = I.parseFile(name, bytes);
    if (!items.some(i => i.t === 'p' || i.t === 'h')) throw new Error('El archivo no tiene texto.');
    const o = Object.assign(I.defaultOptions(items), { lang: 'es' });
    const levels = I.headingLevels(items);
    let merges = new Set();
    const levelName = l => l === 1 ? 'Título 1' : 'Título ' + l;
    const chOpts = levels.slice(0, 3).map(l => '<option value="' + l + '">' + levelName(l) + '</option>').join('') + '<option value="0">No partir en capítulos</option>';
    return U.openModal('<h2>Importar «' + escapeHTML(name) + '»</h2><div class="settings-grid import-grid">' +
      '<label for="imCh">Capítulos por</label><div><select id="imCh">' + chOpts + '</select></div>' +
      '<label>Bloques por</label><div class="checks"><label><input id="imH" type="checkbox" checked> el título del nivel siguiente</label><label><input id="imSep" type="checkbox" checked> separadores (* * *, ---, #)</label><label><input id="imBr" type="checkbox" checked> saltos de página o de sección</label></div>' +
      '<label>Subtítulos</label><div><label><input id="imKeep" type="checkbox"> conservarlos también en el texto (si no, quedan como título del bloque, que no sale en el texto final)</label></div>' +
      '<label for="imLang">Idioma</label><div><select id="imLang">' + LANG_OPTS.map(([k, n]) => '<option value="' + k + '">' + n + '</option>').join('') + '</select></div>' +
      '</div><p class="hint" id="imSum"></p><div class="im-preview" id="imPrev"></div>' +
      '<div class="modal-actions"><button data-close="cancel">Cancelar</button><button class="primary" id="imGo">Importar</button></div>', (box, close) => {
      box.closest('.modal') && box.closest('.modal').classList.add('wide');
      $('#imCh', box).value = String(o.chapterLevel);
      let chapters = [];
      const compute = () => {
        o.chapterLevel = +$('#imCh', box).value; o.splitHeading = $('#imH', box).checked; o.splitSep = $('#imSep', box).checked; o.splitBreak = $('#imBr', box).checked; o.keepHeadings = $('#imKeep', box).checked; o.lang = $('#imLang', box).value;
        chapters = applyMerges(I.segment(items, o), merges);
        const nb = chapters.reduce((s, c) => s + c.blocks.length, 0);
        const nw = chapters.reduce((s, c) => s + c.blocks.reduce((t, b) => t + countWords(b.md), 0), 0);
        $('#imSum', box).textContent = chapters.length + (chapters.length === 1 ? ' capítulo, ' : ' capítulos, ') + nb + (nb === 1 ? ' bloque, ' : ' bloques, ') + fmtNum(nw) + ' palabras. Se agregan al final de la obra. «Unir» junta un bloque con el anterior.';
        const raw = I.segment(items, o);
        $('#imPrev', box).innerHTML = raw.map((c, ci) => '<div class="im-ch"><div class="im-ch-title">' + escapeHTML(c.title) + '</div>' +
          c.blocks.map((b, bi) => {
            const merged = bi > 0 && merges.has(ci + ':' + bi);
            const first = EN.Compile.plainLines(b.md)[0] || '';
            return '<div class="im-b' + (merged ? ' merged' : '') + '">' + (bi > 0 ? '<button class="im-merge" data-k="' + ci + ':' + bi + '" title="' + (merged ? 'Separar de nuevo' : 'Unir con el bloque anterior') + '">' + (merged ? '↧ separar' : '↥ unir') + '</button>' : '<span class="im-merge-ph"></span>') +
              '<span class="im-b-t">' + (b.title ? '<b>' + escapeHTML(b.title) + '</b> · ' : '') + escapeHTML(first.slice(0, 110)) + (first.length > 110 ? '…' : '') + '</span><span class="wc">' + fmtNum(countWords(b.md)) + '</span></div>';
          }).join('') + '</div>').join('');
      };
      box.addEventListener('change', e => { if (e.target.closest('.import-grid')) { merges = new Set(); compute(); } });
      $('#imPrev', box).addEventListener('click', e => { const b = e.target.closest('.im-merge'); if (!b) return; const k = b.dataset.k; if (merges.has(k)) merges.delete(k); else merges.add(k); compute(); });
      compute();
      $('#imGo', box).addEventListener('click', () => { const ids = addToProject(chapters, o.lang); close(true); U.toast('Importado: ' + chapters.length + (chapters.length === 1 ? ' capítulo' : ' capítulos') + ', ' + ids.length + ' bloques.'); });
    });
  }

  function pristine(P) {
    if (P.chapters.length !== 1 || P.chapters[0].blocks.length !== 1) return false;
    const id = P.chapters[0].blocks[0];
    return !(U.textOf(id) || '').trim() && !P.blocks[id].title;
  }
  function addToProject(chapters, lang) {
    U.syncEditorNow();
    const P = U.P(); const ids = [];
    let reuse = pristine(P) ? { ch: P.chapters[0], id: P.chapters[0].blocks[0] } : null;
    if (reuse && S.editorBlock === reuse.id) { U.destroyEditor(); S.current = null; }
    for (const c of chapters) {
      let ch;
      if (reuse) { ch = reuse.ch; ch.title = c.title; }
      else ch = Model.addChapter(P, c.title);
      for (const b of c.blocks) {
        let blk;
        if (reuse) { blk = P.blocks[reuse.id]; blk.title = b.title || ''; blk.lang = lang; reuse = null; }
        else blk = Model.addBlock(P, ch.id, null, { title: b.title || '', lang });
        S.texts.set(blk.id, b.md); S.counts.set(blk.id, countWords(b.md));
        S.saver.markBlock(blk.id); ids.push(blk.id);
      }
      reuse = null;
    }
    S.saver.markProject();
    U.recountAll(); U.structureChanged();
    if (ids.length) U.selectBlock(ids[0]);
    return ids;
  }

  $('#btnImport').addEventListener('click', pickFile);
  EN.ui.importer = { preview, addToProject, applyMerges, pickFile };
})();
