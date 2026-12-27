/* ===================================================================
 * Tesela — lector en voz alta (Web Speech API, speechSynthesis)
 * Lee el texto final (sin marcas, [[enlaces]] como su nombre visible), frase por frase,
 * con la voz del idioma de cada bloque. Pausar = cortar y recordar la frase (más confiable
 * que pause() en Chrome y Edge). Resalta con la CSS Custom Highlight API (no toca el DOM).
 * =================================================================== */
(function () {
  'use strict';
  const EN = window.EN, U = EN.ui;
  const { Model, Compile } = EN;
  const { escapeHTML } = EN.util;
  const S = U.S, $ = U.$, $$ = U.$$;
  const LANG_NAMES = { es: 'Español', en: 'Inglés', pt: 'Portugués', fr: 'Francés', it: 'Italiano', de: 'Alemán' };
  const REGION_PREF = { es: ['es-AR', 'es-419', 'es-US', 'es-MX', 'es-ES'], en: ['en-US', 'en-GB'], pt: ['pt-BR', 'pt-PT'] };
  const ABBR = /(?:\b(?:Sr|Sra|Srta|Dr|Dra|Lic|Ing|Prof|etc|pág|cap|vol|núm|aprox|Mr|Mrs|Ms|St|vs|p\. ej)|\b[A-ZÁÉÍÓÚÑ])\.$/;

  const st = {
    units: [], i: 0, playing: false, gen: 0, voices: [], warnedOffline: false, open: false,
    scope: null, lastBlock: null, override: {}
  };
  function prefs() {
    if (!S.prefs.reader) S.prefs.reader = {};
    const p = S.prefs.reader;
    if (!p.voices) p.voices = {};
    if (!p.rate) p.rate = 1; if (!p.pitch) p.pitch = 1; if (!p.scope) p.scope = 'capitulo';
    return p;
  }
  const supported = () => typeof window.speechSynthesis !== 'undefined' && typeof window.SpeechSynthesisUtterance !== 'undefined';

  /* ---------- Frases ---------- */
  function sentences(text) {
    const parts = text.match(/[^.!?…]+(?:[.!?…]+["»”’)\]]*|$)\s*/g) || [text];
    const out = [];
    for (const raw of parts) {
      const s = raw.trim(); if (!s) continue;
      // no cortar después de abreviaturas (Sr., Dr., A. Gómez) ni antes de minúscula
      if (out.length && (ABBR.test(out[out.length - 1]) || /^[a-záéíóúñ]/.test(s))) out[out.length - 1] += ' ' + s;
      else out.push(s);
    }
    // frases muy largas: se parten en comas para que el navegador no las corte
    const final = [];
    for (const s of out) {
      if (s.length <= 260) { final.push(s); continue; }
      let rest = s;
      while (rest.length > 260) {
        let cut = Math.max(rest.lastIndexOf(', ', 240), rest.lastIndexOf('; ', 240), rest.lastIndexOf(' — ', 240));
        if (cut < 80) cut = rest.lastIndexOf(' ', 240);
        if (cut < 40) cut = 240;
        final.push(rest.slice(0, cut + 1).trim()); rest = rest.slice(cut + 1).trim();
      }
      if (rest) final.push(rest);
    }
    return final;
  }

  /* ---------- Qué leer ---------- */
  function cursorIdx(blockId) {
    const e = S.editor;
    if (!e || S.editorBlock !== blockId) return 0;
    try { return e.state.selection.$from.index(0); } catch (_) { return 0; }
  }
  function buildUnits(scope) {
    const p = U.P(); const cur = S.current || Model.orderedBlockIds(p)[0];
    if (!cur) return [];
    const ch = Model.chapterOf(p, cur);
    let ids;
    if (scope === 'bloque') ids = [cur];
    else if (scope === 'capitulo') ids = ch.blocks.slice(ch.blocks.indexOf(cur));
    else { const all = Model.orderedBlockIds(p); ids = all.slice(all.indexOf(cur)); }
    const startIdx = cursorIdx(cur);
    const units = [];
    let lastCh = null;
    for (const id of ids) {
      const b = p.blocks[id]; if (!b) continue;
      const bch = Model.chapterOf(p, id);
      // al entrar a otro capítulo (leyendo la obra) se lee su título
      if (scope === 'obra' && bch !== lastCh && bch && id !== cur && bch.blocks[0] === id) units.push({ blockId: id, idx: -1, text: bch.title, lang: 'es', para: 'ch:' + bch.id, chapter: true });
      lastCh = bch;
      for (const u of Compile.readingUnits(U.textOf(id))) {
        if (id === cur && u.idx < startIdx) continue;
        sentences(u.text).forEach((s, k) => units.push({ blockId: id, idx: u.idx, text: s, lang: b.lang || 'es', para: id + ':' + u.idx, k, heading: u.kind === 'heading' }));
      }
    }
    return units;
  }

  /* ---------- Voces ---------- */
  function loadVoices() { st.voices = supported() ? window.speechSynthesis.getVoices() : []; return st.voices; }
  function voicesFor(code) { return st.voices.filter(v => (v.lang || '').toLowerCase().replace('_', '-').startsWith(code)); }
  function autoVoice(code) {
    const list = voicesFor(code); if (!list.length) return null;
    const local = list.filter(v => v.localService);
    const pool = local.length ? local : list;
    for (const reg of REGION_PREF[code] || []) { const v = pool.find(x => x.lang.replace('_', '-') === reg); if (v) return v; }
    return pool.find(v => v.default) || pool[0];
  }
  function voiceFor(code) {
    const want = st.override[code] || prefs().voices[code];
    let v = want && st.voices.find(x => x.voiceURI === want);
    if (v && !v.localService && navigator.onLine === false) {
      const local = autoVoice(code);
      if (local && local.localService) { noteOffline(v, local); v = local; }
    }
    return v || autoVoice(code);
  }
  function noteOffline(online, local) {
    if (st.warnedOffline) return; st.warnedOffline = true;
    U.toast('Sin internet: «' + online.name + '» es una voz en línea; leo con «' + local.name + '».');
  }

  /* ---------- Reproducción ---------- */
  function speakCurrent() {
    const gen = ++st.gen;
    const u = st.units[st.i];
    if (!u) { finish(); return; }
    highlight(u);
    updatePos();
    const code = (u.lang || 'es').slice(0, 2);
    const ut = new window.SpeechSynthesisUtterance(u.text);
    const v = voiceFor(code);
    if (v) { ut.voice = v; ut.lang = v.lang; } else ut.lang = (EN.Export.LANGS[code] || code);
    ut.rate = prefs().rate; ut.pitch = prefs().pitch;
    ut.onend = () => {
      if (gen !== st.gen || !st.playing) return;
      st.i++;
      const next = st.units[st.i];
      // pausa breve entre párrafos y después de títulos
      const pause = next && (next.para !== u.para) ? (u.heading || u.chapter ? 450 : 220) : 0;
      if (pause) setTimeout(() => { if (gen === st.gen && st.playing) speakCurrent(); }, pause); else speakCurrent();
    };
    ut.onerror = ev => {
      if (gen !== st.gen) return;
      const err = ev && ev.error;
      if (err === 'interrupted' || err === 'canceled') return;
      // voz en línea sin conexión u otro error de síntesis: se prueba con una voz local
      if (v && !v.localService) {
        const local = voicesFor(code).find(x => x.localService);
        if (local) { st.override[code] = local.voiceURI; noteOffline(v, local); speakCurrent(); return; }
      }
      st.playing = false; renderControls();
      U.toast('No se pudo leer en voz alta' + (err ? ' (' + err + ')' : '') + '.');
    };
    // cancelar solo si algo sigue sonando: en Chrome, cancel() justo antes de speak() a veces deja mudo
    try { if (window.speechSynthesis.speaking || window.speechSynthesis.pending) window.speechSynthesis.cancel(); } catch (_) {}
    st.utt = ut; // referencia viva: Chrome puede perder el evento onend si la frase se recolecta
    window.speechSynthesis.speak(ut);
  }
  function play() {
    if (!supported()) { U.alertModal('Lector no disponible', 'Este navegador no tiene síntesis de voz. Usá Edge o Chrome de escritorio.'); return; }
    U.syncEditorNow();
    loadVoices();
    if (!st.units.length || st.i >= st.units.length) { st.units = buildUnits(prefs().scope); st.i = 0; st.scope = prefs().scope; }
    if (!st.units.length) { U.toast('No hay texto para leer desde acá.'); return; }
    if (['mapa', 'tiempo'].includes(S.prefs.view)) U.setView(S.prefs.lastTextView || 'editor');
    st.playing = true; renderControls(); speakCurrent();
  }
  function pause() { st.playing = false; st.gen++; try { window.speechSynthesis.cancel(); } catch (_) {} renderControls(); }
  function stop() { pause(); st.units = []; st.i = 0; clearHighlight(); updatePos(); }
  function finish() { st.playing = false; st.units = []; st.i = 0; clearHighlight(); renderControls(); updatePos(); }
  function toggle() { if (st.playing) pause(); else play(); }
  function jumpPara(dir) {
    if (!st.units.length) { if (dir > 0) play(); return; }
    const u = st.units[st.i] || st.units[st.units.length - 1];
    const firstOf = i => { const para = st.units[i].para; while (i > 0 && st.units[i - 1].para === para) i--; return i; };
    let j;
    if (dir < 0) {
      const start = firstOf(Math.min(st.i, st.units.length - 1));
      j = st.i > start ? start : (start > 0 ? firstOf(start - 1) : 0);
    } else {
      j = st.i; while (j < st.units.length && st.units[j].para === u.para) j++;
      if (j >= st.units.length) { stop(); return; }
    }
    st.i = j;
    if (st.playing) speakCurrent(); else { highlight(st.units[st.i]); updatePos(); }
  }

  /* ---------- Resaltado y seguimiento ---------- */
  const HL = window.CSS && CSS.highlights && typeof window.Highlight === 'function';
  function clearHighlight() {
    if (HL) { CSS.highlights.delete('tesela-reading'); CSS.highlights.delete('tesela-reading-para'); }
    $$('.reading-para').forEach(el => el.classList.remove('reading-para'));
  }
  function textRange(el, needle) {
    const walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
    const nodes = []; let full = '';
    for (let n = walker.nextNode(); n; n = walker.nextNode()) { nodes.push([n, full.length]); full += n.data; }
    const norm = s => s.replace(/\s+/g, ' ');
    const hay = norm(full); let at = hay.indexOf(norm(needle));
    if (at < 0) return null;
    // mapear índices del texto normalizado al original
    const map = []; let j = 0;
    for (let i = 0; i < full.length; i++) { if (/\s/.test(full[i]) && i > 0 && /\s/.test(full[i - 1])) continue; map[j++] = i; }
    const startO = map[at], endO = (map[at + norm(needle).length - 1] || full.length - 1) + 1;
    const pos = off => { for (let k = nodes.length - 1; k >= 0; k--) if (off >= nodes[k][1]) return [nodes[k][0], off - nodes[k][1]]; return [nodes[0][0], 0]; };
    const r = document.createRange();
    const [sn, so] = pos(startO), [en, eo] = pos(endO);
    r.setStart(sn, Math.min(so, sn.data.length)); r.setEnd(en, Math.min(eo, en.data.length));
    return r;
  }
  function targets(u) {
    const out = [];
    const cb = $('#compiled .c-block[data-block="' + u.blockId + '"]');
    if (cb && !$('#compiledPane').hidden && getComputedStyle($('#compiledPane')).display !== 'none') {
      const el = u.idx < 0 ? cb.closest('section') && cb.closest('section').querySelector('h2') : cb.querySelector(':scope > [data-idx="' + u.idx + '"]');
      if (el) out.push([el, $('#compiledScroller')]);
    }
    if (S.editor && S.editorBlock === u.blockId && u.idx >= 0 && getComputedStyle($('#editorPane')).display !== 'none') {
      const el = S.editor.view.dom.children[u.idx];
      if (el) out.push([el, $('#editorScroller')]);
    }
    return out;
  }
  function follow(u) {
    // en Editor o Dividida, el editor sigue al bloque que se lee (si no estás escribiendo)
    if (u.blockId === S.current) return;
    const typing = S.editor && S.editor.isFocused;
    if (!typing && ['editor', 'split'].includes(S.prefs.view)) U.selectBlock(u.blockId);
  }
  function highlight(u) {
    clearHighlight();
    if (!u) return;
    follow(u);
    const ranges = [], paras = [];
    for (const [el, scroller] of targets(u)) {
      if (HL) {
        const pr = document.createRange(); pr.selectNodeContents(el); paras.push(pr);
        const r = textRange(el, u.text); if (r) ranges.push(r);
      } else el.classList.add('reading-para');
      if (scroller && el.getBoundingClientRect) {
        const er = el.getBoundingClientRect(), sr = scroller.getBoundingClientRect();
        if (er.top < sr.top + 40 || er.bottom > sr.bottom - 60) scroller.scrollTop += er.top - sr.top - sr.height / 3;
      }
    }
    if (HL) {
      if (paras.length) CSS.highlights.set('tesela-reading-para', new Highlight(...paras));
      if (ranges.length) CSS.highlights.set('tesela-reading', new Highlight(...ranges));
    }
  }

  /* ---------- Controles ---------- */
  const ICON = {
    play: '<svg viewBox="0 0 24 24"><path d="M7 5l12 7-12 7z" fill="currentColor" stroke="none"/></svg>',
    pause: '<svg viewBox="0 0 24 24"><path d="M7 5h3v14H7zM14 5h3v14h-3z" fill="currentColor" stroke="none"/></svg>',
    stop: '<svg viewBox="0 0 24 24"><rect x="6" y="6" width="12" height="12" rx="1.5" fill="currentColor" stroke="none"/></svg>',
    prev: '<svg viewBox="0 0 24 24"><path d="M6 5v14M19 5L9 12l10 7z"/></svg>',
    next: '<svg viewBox="0 0 24 24"><path d="M18 5v14M5 5l10 7-10 7z"/></svg>',
    gear: '<svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.7 1.7 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.8-.3 1.7 1.7 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.1a1.7 1.7 0 0 0-1.1-1.5 1.7 1.7 0 0 0-1.8.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.8 1.7 1.7 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.1a1.7 1.7 0 0 0 1.5-1.1 1.7 1.7 0 0 0-.3-1.8l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.8.3H9a1.7 1.7 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.8-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.8V9a1.7 1.7 0 0 0 1.5 1H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1z"/></svg>'
  };
  function openPlayer() {
    st.open = true;
    const box = $('#reader'); box.hidden = false;
    box.innerHTML = '<button data-r="prev" title="Párrafo anterior (Alt+,)">' + ICON.prev + '</button>' +
      '<button data-r="play" class="rd-play" title="Leer o pausar (Alt+L)"></button>' +
      '<button data-r="stop" title="Detener (Alt+Shift+L)">' + ICON.stop + '</button>' +
      '<button data-r="next" title="Párrafo siguiente (Alt+.)">' + ICON.next + '</button>' +
      '<select id="rdScope" title="Qué leer, desde el cursor"><option value="bloque">Este bloque</option><option value="capitulo">Este capítulo</option><option value="obra">La obra hasta el final</option></select>' +
      '<span id="rdPos" class="rd-pos"></span>' +
      '<button data-r="settings" title="Voz, velocidad y tono">' + ICON.gear + '</button>' +
      '<button data-r="close" class="rd-close" title="Cerrar el lector">×</button>' +
      '<div id="rdSettings" class="rd-settings" hidden></div>';
    $('#rdScope').value = prefs().scope;
    $('#rdScope').addEventListener('change', e => {
      prefs().scope = e.target.value; U.savePrefs();
      const was = st.playing; pause(); st.units = []; st.i = 0; if (was) play();
    });
    $$('#reader [data-r]').forEach(b => b.addEventListener('click', () => {
      const a = b.dataset.r;
      if (a === 'play') toggle(); else if (a === 'stop') stop(); else if (a === 'prev') jumpPara(-1); else if (a === 'next') jumpPara(1);
      else if (a === 'settings') toggleSettings(); else if (a === 'close') closePlayer();
    }));
    renderControls(); updatePos();
  }
  function closePlayer() { stop(); st.open = false; $('#reader').hidden = true; }
  function renderControls() {
    const b = $('#reader .rd-play'); if (b) { b.innerHTML = st.playing ? ICON.pause : ICON.play; b.classList.toggle('on', st.playing); }
    const t = $('#btnRead'); if (t) t.classList.toggle('on', st.playing);
  }
  function updatePos() {
    const el = $('#rdPos'); if (!el) return;
    const u = st.units[st.i];
    if (!u) { el.textContent = st.open ? 'Desde el cursor' : ''; return; }
    const p = U.P(); const b = p.blocks[u.blockId]; const ch = Model.chapterOf(p, u.blockId);
    el.textContent = (ch ? ch.title + ' · ' : '') + (b ? Model.blockLabel(b, U.textOf(u.blockId)).text : '') + ' · ' + (st.i + 1) + '/' + st.units.length;
    el.title = u.text;
  }
  function langsInUse() {
    const set = new Set(['es']);
    for (const b of Object.values(U.P().blocks)) set.add((b.lang || 'es').slice(0, 2));
    return Array.from(set);
  }
  function toggleSettings() {
    const box = $('#rdSettings'); if (!box.hidden) { box.hidden = true; return; }
    loadVoices();
    const pr = prefs();
    const anyOnline = st.voices.some(v => !v.localService);
    box.innerHTML = langsInUse().map(code => {
      const list = voicesFor(code);
      const cur = (voiceFor(code) || {}).voiceURI;
      return '<label>Voz en ' + (LANG_NAMES[code] || code) + '<select data-lang="' + code + '">' +
        (list.length ? list.map(v => '<option value="' + escapeHTML(v.voiceURI) + '"' + (v.voiceURI === cur ? ' selected' : '') + '>' + escapeHTML(v.name) + (v.localService ? '' : ' · en línea') + '</option>').join('') : '<option value="">No hay voces instaladas para este idioma</option>') +
        '</select></label>';
    }).join('') +
      '<label>Velocidad <input id="rdRate" type="range" min="0.6" max="1.8" step="0.05" value="' + pr.rate + '"><span id="rdRateV"></span></label>' +
      '<label>Tono <input id="rdPitch" type="range" min="0.6" max="1.5" step="0.05" value="' + pr.pitch + '"><span id="rdPitchV"></span></label>' +
      '<div class="rd-row"><button id="rdTest">Probar</button></div>' +
      '<p class="hint">' + (anyOnline ? 'Las voces marcadas «en línea» (en Edge, las «Natural») suenan mejor pero necesitan internet; sin conexión, Tesela lee con una voz instalada en Windows. ' : '') +
      'Para sumar voces locales: Configuración de Windows → Hora e idioma → Voz → Agregar voces.</p>';
    box.hidden = false;
    const showV = () => { $('#rdRateV').textContent = '×' + (+pr.rate).toFixed(2); $('#rdPitchV').textContent = (+pr.pitch).toFixed(2); };
    showV();
    $$('select[data-lang]', box).forEach(s => s.addEventListener('change', () => { pr.voices[s.dataset.lang] = s.value; st.override[s.dataset.lang] = null; U.savePrefs(); }));
    $('#rdRate').addEventListener('input', e => { pr.rate = +e.target.value; showV(); U.savePrefs(); });
    $('#rdPitch').addEventListener('input', e => { pr.pitch = +e.target.value; showV(); U.savePrefs(); });
    $('#rdTest').addEventListener('click', () => {
      if (!supported()) return;
      const was = st.playing; if (was) pause();
      const code = langsInUse()[0];
      const ut = new window.SpeechSynthesisUtterance(code === 'en' ? 'This is how this voice sounds.' : 'Así suena esta voz leyendo tu novela.');
      const v = voiceFor(code); if (v) { ut.voice = v; ut.lang = v.lang; }
      ut.rate = pr.rate; ut.pitch = pr.pitch;
      window.speechSynthesis.cancel(); window.speechSynthesis.speak(ut);
    });
  }

  /* ---------- Enganches ---------- */
  if (supported()) { loadVoices(); try { window.speechSynthesis.addEventListener('voiceschanged', loadVoices); } catch (_) { window.speechSynthesis.onvoiceschanged = loadVoices; } }
  U.hooks.close.push(() => { if (st.open) closePlayer(); });
  document.addEventListener('keydown', e => {
    if (!S.project || S.modalClose) return;
    const alt = e.altKey && !e.ctrlKey && !e.metaKey;
    if (!alt) return;
    if (e.code === 'KeyL' && !e.shiftKey) { e.preventDefault(); if (!st.open) openPlayer(); toggle(); }
    else if (e.code === 'KeyL' && e.shiftKey) { e.preventDefault(); stop(); }
    else if (e.code === 'Comma' && st.open) { e.preventDefault(); jumpPara(-1); }
    else if (e.code === 'Period' && st.open) { e.preventDefault(); jumpPara(1); }
  }, true);
  window.addEventListener('beforeunload', () => { try { if (st.playing) window.speechSynthesis.cancel(); } catch (_) {} });

  U.reader = { open: () => { if (st.open) closePlayer(); else openPlayer(); }, play, pause, stop, toggle, jumpPara, state: st, sentences, buildUnits, voiceFor, loadVoices };
})();
