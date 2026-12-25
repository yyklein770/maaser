/* My Maaser: keeps the records in a private Google Sheet and answers only with the password.
   First time: run setup once, then set PASSWORD (12+ characters) in Project Settings > Script properties. */
const COLS = ['entries', 'recurring', 'questions', 'todos', 'settings'];
const HEAD = ['Date', 'Type', 'Name', 'Amount', 'Counts', 'Note', 'Data (used by the app, please don’t edit)'];
const DAYS = 180, TRIES = 8;
const props = () => PropertiesService.getScriptProperties();

function setup() {
  let id = props().getProperty('SHEET_ID');
  if (!id) {
    const ss = SpreadsheetApp.create('My Maaser records');
    id = ss.getId();
    props().setProperty('SHEET_ID', id);
  }
  const ss = SpreadsheetApp.openById(id);
  COLS.forEach(c => tab_(ss, c));
  const extra = ss.getSheetByName('Sheet1');
  if (extra && extra.getLastRow() === 0) ss.deleteSheet(extra);
  if (!props().getProperty('PASSWORD')) props().setProperty('PASSWORD', 'change-me');
}

function doGet() { return out_({ ok: true, app: 'maaser' }); }

function doPost(e) {
  try {
    const q = JSON.parse(e.postData.contents);
    if (q.a === 'login') return out_(login_(String(q.p || '')));
    if (!valid_(String(q.t || ''))) return out_({ err: 'auth' });
    if (q.a === 'all') return out_({ ok: true, docs: all_() });
    if (q.a === 'ops') return out_({ ok: true, docs: ops_(q.ops) });
    if (q.a === 'logout') { drop_(String(q.t)); return out_({ ok: true }); }
    return out_({ err: 'bad' });
  } catch (x) {
    console.error(x);
    return out_({ err: x && x.code || 'server' });
  }
}
const out_ = o => ContentService.createTextOutput(JSON.stringify(o)).setMimeType(ContentService.MimeType.JSON);
const fail_ = code => { const e = new Error(code); e.code = code; throw e; };
const hash_ = s => Utilities.base64Encode(Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, s, Utilities.Charset.UTF_8));

/* ---- sign-in ---- */
const tokens_ = () => JSON.parse(props().getProperty('TOKENS') || '[]').filter(t => t.until > Date.now());
function locked_(fn) {
  const l = LockService.getScriptLock();
  if (!l.tryLock(20000)) fail_('busy');
  try { return fn(); } finally { l.releaseLock(); }
}
function login_(p) {
  return locked_(() => {
    const cache = CacheService.getScriptCache(), n = Number(cache.get('fails') || 0), pw = props().getProperty('PASSWORD') || '';
    if (n >= TRIES) return { err: 'locked' };
    if (pw.length < 12) return { err: 'nopass' };
    if (hash_(p) !== hash_(pw)) { cache.put('fails', String(n + 1), 900); return { err: 'wrong' }; }
    cache.remove('fails');
    const t = Utilities.getUuid() + Utilities.getUuid();
    props().setProperty('TOKENS', JSON.stringify([...tokens_(), { h: hash_(t), pw: hash_(pw), until: Date.now() + DAYS * 864e5 }].slice(-10)));
    return { ok: true, t: t };
  });
}
/* A changed password signs every device out. */
function valid_(t) {
  const h = hash_(t), pw = hash_(props().getProperty('PASSWORD') || '');
  return !!t && tokens_().some(x => x.h === h && x.pw === pw);
}
function drop_(t) { const h = hash_(t); locked_(() => props().setProperty('TOKENS', JSON.stringify(tokens_().filter(x => x.h !== h)))); }

/* ---- records ---- */
function tab_(ss, name) {
  let s = ss.getSheetByName(name);
  if (!s) {
    s = ss.insertSheet(name);
    s.getRange(1, 1, 1, HEAD.length).setValues([HEAD]).setFontWeight('bold');
    s.setFrozenRows(1);
  }
  return s;
}
const book_ = () => SpreadsheetApp.openById(props().getProperty('SHEET_ID') || fail_('setup'));
function read_(ss, c) {
  const s = tab_(ss, c), n = s.getLastRow() - 1;
  if (n < 1) return [];
  return s.getRange(2, HEAD.length, n, 1).getValues().map(r => r[0]).filter(String).map(j => {
    try { const d = JSON.parse(j); if (d && d.id) return d; } catch (x) {}
    return fail_('damaged');
  });
}
function all_() { const ss = book_(), o = {}; COLS.forEach(c => { o[c] = read_(ss, c); }); return o; }
const text_ = v => { const s = String(v == null ? '' : v); return /^[=+\-@]/.test(s) ? "'" + s : s; };
function row_(c, d) {
  const last = d.steps && d.steps[d.steps.length - 1], cents = last ? last.cents : d.cents;
  return [d.date || (d.steps ? d.steps[0].from + (d.end ? ' to ' + d.end : ' on') : ''),
    text_({ give: 'Tzedakah', income: 'Income', deduct: 'Deduction' }[d.kind] || (c === 'todos' ? (d.done ? 'Done' : 'To do') : '')) + (d.cat ? ': ' + text_(d.cat) : ''),
    text_(d.name || d.text), cents ? cents / 100 : '', d.status === 'ask' ? 'Ask the rabbi' : d.status || '', text_(d.note || d.answer), JSON.stringify(d)];
}
function ops_(ops) {
  if (!Array.isArray(ops) || !ops.length || ops.length > 500) fail_('bad');
  ops.forEach(o => {
    const p = String(o.path).split('/');
    if (p.length !== 2 || COLS.indexOf(p[0]) < 0 || !/^[A-Za-z0-9_-]{1,100}$/.test(p[1])) fail_('bad');
    if (o.op !== 'delete' && (o.op !== 'set' || !o.data || typeof o.data !== 'object' || Array.isArray(o.data) || JSON.stringify(o.data).length > 40000)) fail_('bad');
  });
  return locked_(() => {
    const ss = book_(), docs = all_(), touched = {};
    ops.forEach(o => {
      const p = o.path.split('/'), l = docs[p[0]], i = l.findIndex(d => d.id === p[1]);
      touched[p[0]] = 1;
      if (o.op === 'delete') { if (i >= 0) l.splice(i, 1); }
      else { const d = Object.assign({}, o.data, { id: p[1] }); if (i >= 0) l[i] = d; else l.push(d); }
    });
    Object.keys(touched).forEach(c => {
      const s = tab_(ss, c), rows = docs[c].map(d => row_(c, d)), had = s.getLastRow() - 1;
      if (rows.length) s.getRange(2, 1, rows.length, HEAD.length).setValues(rows);
      if (had > rows.length) s.getRange(2 + rows.length, 1, had - rows.length, HEAD.length).clearContent();
    });
    SpreadsheetApp.flush();
    return docs;
  });
}
