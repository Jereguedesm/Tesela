// Drive v3 falso, en memoria, para las pruebas (solo lo que usa src/drive.js).
// createFakeDrive() -> { fetch(url, init), handle(req,res) para node:http, files, state }
export function createFakeDrive(opts = {}) {
  const files = new Map(); // id -> { id, name, mimeType, parents, appProperties, trashed, version, content(Buffer), createdTime, modifiedTime }
  const state = { log: [], offline: false, expired: false, token: opts.token || 'tok', calls: 0, seq: 0, clock: Date.parse('2026-12-29T12:00:00Z'), fail500: 0 };
  const now = () => new Date(state.clock += 1000).toISOString();
  const newId = () => 'f' + (++state.seq).toString(36) + Math.random().toString(36).slice(2, 6);
  const bump = f => { f.version = String(++state.seq * 3); f.modifiedTime = now(); };
  const pick = (f, fields) => {
    const out = { id: f.id, name: f.name, mimeType: f.mimeType, version: f.version, modifiedTime: f.modifiedTime, createdTime: f.createdTime, parents: f.parents, appProperties: f.appProperties, trashed: f.trashed };
    if (fields && !/files\(/.test(fields)) { const keep = fields.split(','); for (const k of Object.keys(out)) if (!keep.includes(k)) delete out[k]; }
    return out;
  };
  const resp = (status, body, raw) => ({
    ok: status >= 200 && status < 300, status,
    async json() { return typeof body === 'string' ? JSON.parse(body) : body; },
    async text() { return raw != null ? (Buffer.isBuffer(raw) ? raw.toString('utf8') : raw) : body == null ? '' : typeof body === 'string' ? body : JSON.stringify(body); },
    async arrayBuffer() { const b = Buffer.isBuffer(raw) ? raw : Buffer.from(raw != null ? raw : typeof body === 'string' ? body : JSON.stringify(body)); return b.buffer.slice(b.byteOffset, b.byteOffset + b.length); }
  });
  const err = (status, message) => resp(status, { error: { code: status, message } });
  function matches(f, q) {
    let rest = q;
    const aps = [];
    rest = rest.replace(/appProperties has \{ key='([^']*)' and value='([^']*)' \}/g, (m, k, v) => { aps.push([k, v]); return 'TRUE'; });
    for (const [k, v] of aps) if (!f.appProperties || f.appProperties[k] !== v) return false;
    for (const c of rest.split(' and ').map(s => s.trim())) {
      if (!c || c === 'TRUE') continue;
      let m;
      if ((m = c.match(/^'((?:[^'\\]|\\.)*)' in parents$/))) { if (!(f.parents || []).includes(m[1])) return false; }
      else if (c === 'trashed=false') { if (f.trashed) return false; }
      else if ((m = c.match(/^mimeType='([^']*)'$/))) { if (f.mimeType !== m[1]) return false; }
      else if ((m = c.match(/^name='((?:[^'\\]|\\.)*)'$/))) { if (f.name !== m[1].replace(/\\(.)/g, '$1')) return false; }
      else throw new Error('consulta no soportada: ' + c);
    }
    return true;
  }
  async function bodyBuf(body) {
    if (body == null) return Buffer.alloc(0);
    if (typeof body === 'string') return Buffer.from(body, 'utf8');
    if (Buffer.isBuffer(body)) return body;
    if (body.arrayBuffer) return Buffer.from(await body.arrayBuffer());
    return Buffer.from(String(body));
  }
  function parseMultipart(buf, ctype) {
    const b = (ctype.match(/boundary=(.+)$/) || [])[1];
    const s = buf.toString('latin1');
    const parts = s.split('--' + b).slice(1, -1).map(p => p.replace(/^\r\n/, '').replace(/\r\n$/, ''));
    const [mh, mbody] = [parts[0].indexOf('\r\n\r\n'), null];
    const meta = JSON.parse(Buffer.from(parts[0].slice(mh + 4), 'latin1').toString('utf8'));
    const ch = parts[1].indexOf('\r\n\r\n');
    const mediaType = (parts[1].slice(0, ch).match(/Content-Type: (.+)/i) || [])[1];
    return { meta, content: Buffer.from(parts[1].slice(ch + 4), 'latin1'), mediaType, _: mbody };
  }
  function applyMeta(f, meta) {
    if (meta.name != null) f.name = meta.name;
    if (meta.trashed != null) f.trashed = !!meta.trashed;
    if (meta.appProperties) { f.appProperties = Object.assign({}, f.appProperties || {}); for (const [k, v] of Object.entries(meta.appProperties)) { if (v == null) delete f.appProperties[k]; else f.appProperties[k] = String(v); } }
  }
  async function fetchFn(url, init = {}) {
    state.calls++;
    if (state.offline) throw new TypeError('Failed to fetch');
    if (state.fail500 > 0) { state.fail500--; return err(503, 'Backend Error'); }
    const auth = (init.headers && (init.headers.Authorization || init.headers.authorization)) || '';
    if (state.expired || auth !== 'Bearer ' + state.token) return err(401, 'Invalid Credentials');
    const u = new URL(url); const method = (init.method || 'GET').toUpperCase();
    const q = Object.fromEntries(u.searchParams);
    const upload = u.pathname.startsWith('/upload/');
    if (u.pathname === '/drive/v3/about' && method === 'GET') { state.log.push({ method, id: null, upload, path: u.pathname }); return resp(200, { user: { emailAddress: state.email || 'jere@example.com', displayName: 'Jere' } }); }
    const m = u.pathname.match(/\/drive\/v3\/files(?:\/([^/]+))?(\/export)?$/);
    if (!m) return err(404, 'Not found');
    const id = m[1] ? decodeURIComponent(m[1]) : null;
    state.log.push({ method, id, upload, path: u.pathname });
    const ctype = (init.headers && (init.headers['Content-Type'] || init.headers['content-type'])) || '';
    if (!id && method === 'GET') {
      const list = [...files.values()].filter(f => matches(f, q.q || '')).sort((a, b) => a.createdTime.localeCompare(b.createdTime));
      return resp(200, { files: list.map(f => pick(f)) });
    }
    if (!id && method === 'POST') {
      const buf = await bodyBuf(init.body);
      let meta, content = null, mediaType = null;
      if (upload) ({ meta, content, mediaType } = parseMultipart(buf, ctype)); else meta = JSON.parse(buf.toString('utf8'));
      for (const p of meta.parents || []) if (!files.has(p) && p !== 'root') return err(404, 'File not found: ' + p);
      const t = now();
      const f = { id: newId(), name: meta.name, mimeType: meta.mimeType || mediaType || 'application/octet-stream', parents: meta.parents || ['root'], appProperties: Object.assign({}, meta.appProperties || {}), trashed: false, version: '1', createdTime: t, modifiedTime: t, content, sourceType: mediaType };
      bump(f); files.set(f.id, f);
      return resp(200, pick(f, q.fields));
    }
    const f = files.get(id);
    if (!f) return err(404, 'File not found: ' + id);
    if (method === 'GET' && m[2]) {
      if (!/google-apps\.document/.test(f.mimeType)) return err(403, 'Export only supports Docs Editors files.');
      return resp(200, null, f.content || Buffer.alloc(0));
    }
    if (method === 'GET') {
      if (q.alt === 'media' && /google-apps/.test(f.mimeType)) return err(403, 'Only files with binary content can be downloaded');
      if (q.alt === 'media') return resp(200, null, f.content || Buffer.alloc(0));
      return resp(200, pick(f, q.fields));
    }
    if (method === 'PATCH') {
      const buf = await bodyBuf(init.body);
      if (upload && q.uploadType === 'multipart') { const mp = parseMultipart(buf, ctype); applyMeta(f, mp.meta); f.content = mp.content; f.sourceType = mp.mediaType; }
      else if (upload) { f.content = buf; f.sourceType = ctype; }
      else applyMeta(f, JSON.parse(buf.toString('utf8')));
      bump(f);
      return resp(200, pick(f, q.fields));
    }
    return err(405, 'Method not allowed');
  }
  // Adaptador para node:http (pruebas en Chrome real): la página llama a este servidor como si fuera googleapis.com
  async function handle(req, res) {
    const chunks = []; for await (const c of req) chunks.push(c);
    const body = Buffer.concat(chunks);
    const r = await fetchFn('http://fake' + req.url, { method: req.method, headers: { Authorization: req.headers.authorization, 'Content-Type': req.headers['content-type'] }, body: body.length ? body : null }).catch(e => err(599, e.message));
    res.writeHead(r.status, { 'Content-Type': 'application/octet-stream', 'Access-Control-Allow-Origin': '*' });
    res.end(Buffer.from(await r.arrayBuffer()));
  }
  const byPath = (folderId, path) => { let cur = folderId; for (const seg of path.split('/')) { const f = [...files.values()].find(x => !x.trashed && x.name === seg && (x.parents || []).includes(cur)); if (!f) return null; cur = f.id; } return files.get(cur); };
  // Archivo «del usuario» fuera de la carpeta de Tesela (lo crea otra app)
  function addUserFile(name, mimeType, content, parent = 'root') {
    const t = now();
    const f = { id: newId(), name, mimeType, parents: [parent], appProperties: {}, trashed: false, version: '1', createdTime: t, modifiedTime: t, content: Buffer.isBuffer(content) ? content : Buffer.from(content), sourceType: null };
    bump(f); files.set(f.id, f); return f;
  }
  // Drive sube la «version» por procesos internos (miniaturas, indexado) sin que nadie guarde
  const touch = id => { const f = files.get(id); if (f) bump(f); return f; };
  return { touch, addUserFile, fetch: fetchFn, handle, files, state, byPath, text: f => f && f.content ? f.content.toString('utf8') : null };
}
