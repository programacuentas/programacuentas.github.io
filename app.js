'use strict';
/* Mis Cuentas — cuentas personales por quincena.
   Sin usuario, todo se guarda solo en este dispositivo (localStorage).
   Con usuario y PIN, además se guarda en Firebase (Firestore) y se sincroniza entre celulares. */

const KEY = 'mis-cuentas.v1';
const VERSION = '2.3.0';

/* ---------- fechas (días enteros en UTC, sin problemas de horario de verano) ---------- */
const DAY = 86400000;
const dayOf = (y, m, d) => Math.round(Date.UTC(y, m - 1, d) / DAY);
const toDay = s => { const [y, m, d] = String(s).split('-').map(Number); return dayOf(y, m, d); };
const fromDay = n => new Date(n * DAY).toISOString().slice(0, 10);
const parts = n => { const t = new Date(n * DAY); return { y: t.getUTCFullYear(), m: t.getUTCMonth() + 1, d: t.getUTCDate(), w: t.getUTCDay() }; };
const dim = (y, m) => new Date(Date.UTC(y, m, 0)).getUTCDate();
const today = () => { const t = new Date(); return dayOf(t.getFullYear(), t.getMonth() + 1, t.getDate()); };
const MONTHS = ['ene', 'feb', 'mar', 'abr', 'may', 'jun', 'jul', 'ago', 'sep', 'oct', 'nov', 'dic'];
const WD = ['dom', 'lun', 'mar', 'mié', 'jue', 'vie', 'sáb'];
const fd = n => { const p = parts(n), ty = parts(today()).y; return `${WD[p.w]} ${p.d} ${MONTHS[p.m - 1]}${p.y !== ty ? ' ' + p.y : ''}`; };
const fds = n => { const p = parts(n); return `${p.d} ${MONTHS[p.m - 1]}`; };

/* ---------- utilidades ---------- */
const $ = (s, el = document) => el.querySelector(s);
const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const round2 = x => Math.round(x * 100) / 100;
function num(v) {
  let s = String(v ?? '').trim().replace(/−/g, '-').replace(/[^\d.,-]/g, '');
  if (!s) return 0;
  if (s.includes(',') && s.includes('.')) {
    s = s.lastIndexOf(',') > s.lastIndexOf('.') ? s.replace(/\./g, '').replace(',', '.') : s.replace(/,/g, '');
  } else if (s.includes(',')) {
    const p = s.split(',');
    s = (p.length > 2 || p[p.length - 1].length === 3) ? s.replace(/,/g, '') : s.replace(',', '.');
  }
  return round2(parseFloat(s) || 0);
}
const CURRENCIES = { USD: 'es-US', CAD: 'en-CA', COP: 'es-CO', MXN: 'es-MX', EUR: 'es-ES' };
function guessCurrency() {
  let tz = '';
  try { tz = Intl.DateTimeFormat().resolvedOptions().timeZone || ''; } catch (e) { /* sin zona */ }
  if (/^America\/(Toronto|Montreal|Vancouver|Edmonton|Winnipeg|Halifax|St_Johns|Regina|Moncton|Whitehorse|Yellowknife|Iqaluit|Glace_Bay|Goose_Bay|Dawson_Creek|Fort_Nelson|Swift_Current)/.test(tz)) return 'CAD';
  if (/Bogota/.test(tz)) return 'COP';
  if (/America\/(Mexico_City|Monterrey|Merida|Cancun|Chihuahua|Tijuana|Hermosillo|Mazatlan)/.test(tz)) return 'MXN';
  if (/^Europe\//.test(tz)) return 'EUR';
  return 'USD';
}
const CUR_NAME = { USD: 'Dólar estadounidense', CAD: 'Dólar canadiense', COP: 'Peso colombiano', MXN: 'Peso mexicano', EUR: 'Euro' };
let _fmt = null, _fmtKey = '';
function money(x, signed = false) {
  const c = S.settings.currency;
  if (_fmtKey !== c) {
    _fmtKey = c;
    _fmt = new Intl.NumberFormat(CURRENCIES[c] || 'es-US', { style: 'currency', currency: c, maximumFractionDigits: c === 'COP' ? 0 : 2, minimumFractionDigits: c === 'COP' ? 0 : 2 });
  }
  const s = _fmt.format(Math.abs(x)).replace('US$', '$').replace('CA$', '$');
  return (x < -0.004 ? '−' : signed && x > 0.004 ? '+' : '') + s;
}
function short(x) {
  const a = Math.abs(x), sign = x < -0.5 ? '−' : '';
  if (a >= 10000) return sign + Math.round(a / 1000) + 'k';
  if (a >= 1000) return sign + (a / 1000).toFixed(1).replace('.0', '') + 'k';
  return sign + Math.round(a);
}
function toast(msg) {
  const t = $('#toast'); t.textContent = msg; t.classList.add('show');
  clearTimeout(toast._t); toast._t = setTimeout(() => t.classList.remove('show'), 2400);
}

/* ---------- catálogos ---------- */
const FREQ = [
  ['once', 'Una sola vez'], ['weekly', 'Cada semana'], ['biweekly', 'Cada 2 semanas'],
  ['semimonthly', 'Dos veces al mes'], ['monthly', 'Cada mes'], ['bimonthly', 'Cada 2 meses'], ['yearly', 'Cada año'],
];
const FREQ_LABEL = Object.fromEntries(FREQ);
const PER_MONTH = { once: 0, weekly: 52 / 12, biweekly: 26 / 12, semimonthly: 2, monthly: 1, bimonthly: 1 / 2, yearly: 1 / 12 };
/* Categorías de pagos y gastos, cada una con sus subcategorías. */
const CATS = [
  ['Casa', '🏠', ['Renta o hipoteca', 'Luz', 'Agua', 'Gas', 'Internet y TV', 'Celular', 'Mantenimiento', 'Muebles y hogar']],
  ['Comida', '🛒', ['Mercado', 'Restaurantes', 'Domicilios', 'Café y antojos']],
  ['Transporte', '🚗', ['Gasolina', 'Mantenimiento', 'Seguro del carro', 'Peajes y parqueo', 'Lavado', 'Registro e impuestos', 'Taxi / Uber', 'Transporte público']],
  ['Créditos', '💳', ['Tarjeta de crédito', 'Préstamo del carro', 'Préstamo personal', 'Préstamo estudiantil', 'Otro crédito']],
  ['Suscripciones', '📺', ['Streaming', 'Música', 'Apps y nube', 'Gimnasio', 'Membresías', 'Otra']],
  ['Seguros', '🛡️', ['Salud', 'Vida', 'Casa', 'Otro']],
  ['Salud', '🩺', ['Médico', 'Farmacia', 'Dentista', 'Óptica']],
  ['Educación', '🎓', ['Colegiatura', 'Útiles', 'Cursos']],
  ['Familia', '👨‍👩‍👧', ['Niños', 'Mascotas', 'Regalos']],
  ['Personal', '👕', ['Ropa', 'Cuidado personal', 'Peluquería']],
  ['Salidas', '🎉', ['Diversión', 'Viajes', 'Hobbies']],
  ['Envíos de dinero', '💸', []],
  ['Otros', '📦', []],
];
const CAT_OUT = CATS.map(c => [c[0], c[1]]);
const SUBS = Object.fromEntries(CATS.map(c => [c[0], c[2]]));
const CAT_IN = [['Salario', '💵'], ['Extra', '💰'], ['Reembolso', '↩️'], ['Otros ingresos', '🪙']];
const EMO = Object.fromEntries([...CAT_OUT, ...CAT_IN]);
const SUB_EMO = {
  Gasolina: '⛽', Mantenimiento: '🔧', 'Peajes y parqueo': '🅿️', Lavado: '🧽', 'Taxi / Uber': '🚕', 'Transporte público': '🚌',
  'Seguro del carro': '🛡️', Luz: '💡', Agua: '🚰', Gas: '🔥', 'Internet y TV': '📡', Celular: '📱', Restaurantes: '🍔',
  Domicilios: '🛵', 'Café y antojos': '☕', Streaming: '📺', Música: '🎧', Gimnasio: '🏋️', Farmacia: '💊', Mascotas: '🐾',
  Regalos: '🎁', Viajes: '✈️', 'Tarjeta de crédito': '💳', Ropa: '👕', Niños: '🧸', Mercado: '🛒',
};
const emo = (c, s) => (s && SUB_EMO[s]) || EMO[c] || '📦';
const catLabel = (c, s) => (c || 'Otros') + (s ? ' · ' + s : '');
/* Nombres de la versión 1.0 → categoría y subcategoría nuevas. */
const OLD_CAT = {
  Vivienda: ['Casa', 'Renta o hipoteca'], Servicios: ['Casa', ''], 'Teléfono e internet': ['Casa', 'Internet y TV'],
  'Deudas y tarjetas': ['Créditos', ''], Mercado: ['Comida', 'Mercado'], 'Comida fuera': ['Comida', 'Restaurantes'], Ahorro: ['Otros', ''],
};
const fixCat = o => { const m = OLD_CAT[o.category]; if (m) { o.category = m[0]; if (!o.sub) o.sub = m[1]; } return o; };
const GOAL_EMO = ['🐷', '🛟', '🏖️', '🚗', '🏠', '🎄', '🎓', '💍', '📱', '✈️', '🎁', '💻'];
const ACC_TYPES = [['banco', 'Banco', '🏦'], ['efectivo', 'Efectivo', '💵'], ['tarjeta', 'Tarjeta de crédito', '💳'], ['ahorro', 'Ahorros', '🐷'], ['otra', 'Otra', '👛']];
const accEmo = t => (ACC_TYPES.find(a => a[0] === t) || ACC_TYPES[4])[2];

/* ---------- estado ---------- */
const DEFAULT = {
  v: 1,
  settings: { currency: 'USD', balance: true, mode: 'smart', split: 2, planStart: null, lastBackup: null, onboarded: false },
  profile: { name: '' },
  accounts: [], items: [], tx: [], done: {}, ov: {}, goals: [], piggy: [],
};
const clone = o => JSON.parse(JSON.stringify(o));
function normalize(s) {
  const d = clone(DEFAULT);
  const n = { ...d, ...s, settings: { ...d.settings, ...(s.settings || {}) }, profile: { ...d.profile, ...(s.profile || {}) },
    done: s.done || {}, ov: s.ov || {}, tx: s.tx || [], items: s.items || [], accounts: s.accounts || [], goals: s.goals || [], piggy: s.piggy || [] };
  n.items.forEach(fixCat); n.tx.forEach(fixCat);
  n.goals.forEach(g => { g.log = g.log || []; });
  return n;
}
/* ---------- nube: Firebase con usuario + PIN ---------- */
/* Configuración pública del proyecto de Firebase (no es secreta: la protección está en las reglas de Firestore).
   Si está vacía, la app funciona solo en el celular, como antes. */
const CLOUD = { apiKey: 'AIzaSyAyVDP6SmyeEqNFRcC78ZVSxUqNrmW8wBY', projectId: 'programacuentas' };
const HAS_CLOUD = !!(CLOUD.apiKey && CLOUD.projectId);
const SESS_KEY = 'mis-cuentas.sesion', LOCAL_FLAG = 'mis-cuentas.local', USER_DOMAIN = 'programacuentas.app';
/* Firebase pide claves de 6+ caracteres: el PIN de 4 números se completa aquí, igual en todos los celulares. */
const pinPass = (user, pin) => `mc:${user}:${pin}`;
const PIN_RE = /^\d{4}$/;
const normUser = u => String(u || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z0-9._-]/g, '');
let SESSION = null;
try { SESSION = HAS_CLOUD ? JSON.parse(localStorage.getItem(SESS_KEY)) || null : null; } catch (e) { SESSION = null; }
const dataKey = () => (SESSION ? KEY + ':' + SESSION.uid : KEY);
const SYNC = { state: 'ok', timer: null, dirty: false, last: null };

function load() {
  try { const s = JSON.parse(localStorage.getItem(dataKey())); if (s && s.v) return normalize(s); } catch (e) { /* datos dañados: empezar de cero */ }
  return clone(DEFAULT);
}
let S = load();
/* Deshacer: copia de cómo estaban los datos antes de cada cambio (hasta 30). */
const UNDO = [];
let LAST_SAVED = JSON.stringify(S);
const resetUndo = () => { UNDO.length = 0; LAST_SAVED = JSON.stringify(S); };
function saveLocal() { localStorage.setItem(dataKey(), JSON.stringify(S)); }
function save(undoable = true) {
  if (undoable && LAST_SAVED) { UNDO.push(LAST_SAVED); if (UNDO.length > 30) UNDO.shift(); }
  S.updatedAt = Date.now(); saveLocal(); LAST_SAVED = JSON.stringify(S);
  if (SESSION) schedulePush();
}
function undo() {
  if (!UNDO.length) return;
  S = normalize(JSON.parse(UNDO.pop()));
  S.updatedAt = Date.now(); saveLocal(); LAST_SAVED = JSON.stringify(S);
  if (SESSION) schedulePush();
  document.querySelectorAll('.sheet-wrap').forEach(w => w.remove());
  render(); toast('↶ Cambio deshecho');
}

async function authCall(path, body) {
  const r = await fetch(`https://identitytoolkit.googleapis.com/v1/accounts:${path}?key=${CLOUD.apiKey}`,
    { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error((j.error && j.error.message) || 'HTTP_' + r.status);
  return j;
}
function setSession(user, j) {
  SESSION = { user, uid: j.localId || (SESSION && SESSION.uid), idToken: j.idToken, refreshToken: j.refreshToken, exp: Date.now() + ((+j.expiresIn || 3600) - 120) * 1000 };
  localStorage.setItem(SESS_KEY, JSON.stringify(SESSION));
}
async function idToken() {
  if (SESSION.exp > Date.now()) return SESSION.idToken;
  const r = await fetch(`https://securetoken.googleapis.com/v1/token?key=${CLOUD.apiKey}`, {
    method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: 'grant_type=refresh_token&refresh_token=' + encodeURIComponent(SESSION.refreshToken) });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) { const e = new Error((j.error && j.error.message) || 'TOKEN'); e.auth = r.status === 400 || r.status === 401 || r.status === 403; throw e; }
  Object.assign(SESSION, { idToken: j.id_token, refreshToken: j.refresh_token, exp: Date.now() + ((+j.expires_in || 3600) - 120) * 1000 });
  localStorage.setItem(SESS_KEY, JSON.stringify(SESSION));
  return SESSION.idToken;
}
const docUrl = path => `https://firestore.googleapis.com/v1/projects/${CLOUD.projectId}/databases/(default)/documents/${path}?key=${CLOUD.apiKey}`;
async function fsGet(path, auth = true) {
  const r = await fetch(docUrl(path), { headers: auth ? { Authorization: 'Bearer ' + await idToken() } : {} });
  if (r.status === 404) return null;
  const j = await r.json().catch(() => ({}));
  if (!r.ok) { const e = new Error((j.error && j.error.status) || 'HTTP_' + r.status); e.auth = r.status === 401 || r.status === 403; throw e; }
  const o = {};
  for (const [k, v] of Object.entries(j.fields || {})) o[k] = 'integerValue' in v ? +v.integerValue : 'stringValue' in v ? v.stringValue : v.booleanValue;
  return o;
}
async function fsSet(path, obj, auth = true) {
  const fields = {};
  for (const [k, v] of Object.entries(obj)) fields[k] = typeof v === 'number' ? { integerValue: String(Math.round(v)) } : { stringValue: String(v) };
  const h = { 'Content-Type': 'application/json' };
  if (auth) h.Authorization = 'Bearer ' + await idToken();
  const r = await fetch(docUrl(path), { method: 'PATCH', headers: h, body: JSON.stringify({ fields }) });
  if (!r.ok) { const j = await r.json().catch(() => ({})); const e = new Error((j.error && j.error.status) || 'HTTP_' + r.status); e.auth = r.status === 401 || r.status === 403; throw e; }
}
function setSync(st) {
  SYNC.state = st;
  if (st === 'ok') SYNC.last = Date.now();
  document.querySelectorAll('.sdot').forEach(d => { d.className = 'sdot ' + st; });
  const t = document.getElementById('syncTxt'); if (t) t.textContent = syncText();
}
function syncText() {
  return { ok: 'Guardado en la nube', sync: 'Sincronizando…', pending: 'Guardando…', offline: 'Sin internet: se sube cuando vuelva la conexión', error: 'No se pudo sincronizar' }[SYNC.state] || '';
}
async function push() {
  if (!SESSION) return;
  clearTimeout(SYNC.timer);
  setSync('pending');
  await fsSet('billeteras/' + SESSION.uid, { data: JSON.stringify(S), updatedAt: S.updatedAt || Date.now(), user: SESSION.user });
  SYNC.dirty = false;
  setSync('ok');
}
function schedulePush() {
  SYNC.dirty = true; setSync('pending');
  clearTimeout(SYNC.timer);
  SYNC.timer = setTimeout(() => push().catch(syncErr), 1200);
}
/* Trae lo de la nube; gana la versión más reciente (la del celular o la de la nube). */
async function pull() {
  if (!SESSION) return;
  setSync('sync');
  try {
    const d = await fsGet('billeteras/' + SESSION.uid);
    const remote = d ? +d.updatedAt || 0 : 0, local = S.updatedAt || 0;
    if (d && d.data && remote > local) {
      S = normalize(JSON.parse(d.data)); S.updatedAt = remote; saveLocal(); resetUndo(); render();
      setSync('ok');
    } else if (!d || local > remote || SYNC.dirty) await push();
    else setSync('ok');
  } catch (e) { syncErr(e); }
}
function syncErr(e) {
  if (e && e.auth) { setSync('error'); toast('Tu sesión venció: vuelve a entrar con tu usuario y PIN'); endSession(true); return; }
  setSync(navigator.onLine === false || e instanceof TypeError ? 'offline' : 'error');
}
function endSession(keepData) {
  navReset();
  if (!keepData) localStorage.removeItem(dataKey());
  localStorage.removeItem(SESS_KEY);
  SESSION = null; S = clone(DEFAULT); SYNC.dirty = false; resetUndo();
  AUTH.mode = 'login'; AUTH.force = true; VIEW = 'start'; SEL = null; render();
}

/* ---------- recurrencias ---------- */
function occurrences(item, from, to) {
  const r = item.rec, out = [];
  const start = toDay(r.date);
  const end = r.end ? toDay(r.end) : Infinity;
  const count = r.count > 0 ? r.count : Infinity;
  const hi = Math.min(to, end);
  let n = 0;
  const push = d => { if (n >= count) return false; n++; if (d >= from && d <= hi) out.push(d); return true; };
  switch (r.type) {
    case 'once':
      if (start >= from && start <= hi) out.push(start);
      break;
    case 'weekly': case 'biweekly': {
      const st = r.type === 'weekly' ? 7 : 14;
      let d = start;
      if (count === Infinity && d < from - st) d += Math.floor((from - d) / st) * st; // saltar al rango
      for (; d <= hi; d += st) if (!push(d)) break;
      break;
    }
    case 'monthly': case 'bimonthly': {
      const dd = r.day || parts(start).d, step = r.type === 'bimonthly' ? 2 : 1;
      let { y, m } = parts(start);
      for (let guard = 0; guard < 2400; guard++) {
        const d = dayOf(y, m, Math.min(dd, dim(y, m)));
        if (d > hi) break;
        if (d >= start && !push(d)) break;
        m += step; if (m > 12) { m -= 12; y++; }
      }
      break;
    }
    case 'semimonthly': {
      const ds = (r.days && r.days.length ? r.days : [1, 15]).map(Number).sort((a, b) => a - b);
      let { y, m } = parts(start);
      outer: for (let guard = 0; guard < 2400; guard++) {
        for (const dd of ds) {
          const d = dayOf(y, m, Math.min(dd, dim(y, m)));
          if (d > hi) break outer;
          if (d >= start && !push(d)) break outer;
        }
        if (++m > 12) { m = 1; y++; }
      }
      break;
    }
    case 'yearly': {
      const s = parts(start);
      for (let y = s.y; y < s.y + 200; y++) {
        const d = dayOf(y, s.m, Math.min(s.d, dim(y, s.m)));
        if (d > hi) break;
        if (!push(d)) break;
      }
      break;
    }
  }
  /* Pausa: no hay pagos desde que se pausó hasta que se reactiva (si tiene fecha). */
  if (item.pause && item.pause.from) {
    const [pf, pu] = pauseRange(item);
    /* Lo que ya se marcó como pagado se sigue viendo aunque después se haya pausado. */
    const marked = d => { const pre = item.id + '|' + fromDay(d) + '@'; for (const k in S.done) if (k.startsWith(pre)) return true; return false; };
    return out.filter(d => d < pf || d >= pu || marked(d));
  }
  return out;
}
/* Rango de la pausa. Una fecha de reactivar igual o anterior al inicio (pasa al tocar el campo de fecha en el iPhone) no cuenta. */
function pauseRange(it) {
  const pf = toDay(it.pause.from), u = it.pause.until ? toDay(it.pause.until) : null;
  return [pf, u != null && u > pf ? u : Infinity];
}
const isPaused = it => { if (!(it.pause && it.pause.from)) return false; const [pf, pu] = pauseRange(it), t = today(); return t >= pf && t < pu; };
const pauseText = it => { const pu = pauseRange(it)[1]; return `Pausado${pu !== Infinity ? ' hasta el ' + fds(pu) : ''}`; };
function setPause(it, on, until = null) {
  it.pause = on ? { from: fromDay(today()), until: until || null } : null;
  save(); render(); toast(on ? `⏸️ ${it.name} pausado` : `▶️ ${it.name} reactivado`);
}
function recText(it) {
  const r = it.rec;
  let t = FREQ_LABEL[r.type] || '';
  const dd = r.day || parts(toDay(r.date)).d, dtx = dd >= 31 ? 'el último día' : `día ${dd}`;
  if (r.type === 'monthly') t = `Cada mes, ${dtx}`;
  if (r.type === 'bimonthly') t = `Cada 2 meses, ${dtx}`;
  if (r.type === 'semimonthly') t = `Días ${(r.days || [1, 15]).join(' y ')} de cada mes`;
  if (r.type === 'once') t = 'Una vez · ' + fd(toDay(r.date));
  if (r.count) t += ` · ${r.count} pagos`;
  else if (r.end) t += ` · hasta ${fds(toDay(r.end))}`;
  return t;
}

/* ---------- quincenas ---------- */
function payItem() {
  const inc = S.items.filter(i => i.kind === 'in' && !i.maybe && i.rec.type !== 'once' && i.rec.type !== 'yearly');
  return inc.find(i => i.primary) || inc[0] || null;
}
function buildPeriods() {
  const t = today();
  const start = S.settings.planStart ? toDay(S.settings.planStart) : t - 14;
  const endLimit = t + 430;
  const inc = payItem();
  let days = [];
  if (inc) {
    const r = inc.rec;
    let anchor = toDay(r.date);
    if (r.type === 'weekly' || r.type === 'biweekly') {
      const st = r.type === 'weekly' ? 7 : 14;
      if (anchor > start - st) anchor -= Math.ceil((anchor - (start - st)) / st) * st;
    } else {
      anchor = Math.min(anchor, start - 62);
    }
    days = occurrences({ rec: { ...r, date: fromDay(anchor), end: null, count: null } }, start - 62, endLimit);
  }
  if (days.length < 2) { days = []; for (let d = start; d <= endLimit; d += 14) days.push(d); }
  const P = [];
  for (let i = 0; i + 1 < days.length; i++) {
    const p = { start: days[i], end: days[i + 1] - 1 };
    if (p.end >= start) P.push(p);
  }
  return P;
}
function alignPlanStart() {
  const t = today();
  S.settings.planStart = fromDay(t - 62);
  const c = buildPeriods().find(p => t >= p.start && t <= p.end);
  S.settings.planStart = fromDay(c ? c.start : t);
}

/* Reparte A entre periodos para que lo libre quede lo más parejo posible (llenado por niveles). */
function waterfill(L, A) {
  const n = L.length, idx = L.map((_, i) => i).sort((a, b) => L[b] - L[a]);
  let sum = 0, t = 0, k;
  for (k = 1; k <= n; k++) {
    sum += L[idx[k - 1]];
    t = (sum - A) / k;
    if (k === n || t >= L[idx[k]]) break;
  }
  const out = new Array(n).fill(0);
  for (let i = 0; i < k; i++) out[idx[i]] = Math.max(0, L[idx[i]] - t);
  return out;
}
function roundAlloc(a, total) {
  const unit = Number.isInteger(total) && total >= 20 ? 1 : 0.01;
  const r = a.map(x => Math.round(x / unit) * unit).map(round2);
  const diff = round2(total - r.reduce((s, x) => s + x, 0));
  if (Math.abs(diff) > 0.001) { let m = 0; r.forEach((x, i) => { if (x > r[m]) m = i; }); r[m] = round2(r[m] + diff); }
  return r;
}

function computePlan() {
  const P = buildPeriods().map(p => ({ ...p, income: 0, out: 0, extra: 0, save: 0, lines: [], gastos: [], saves: [] }));
  GINFO = {};
  if (!P.length) return P;
  const from = P[0].start, to = P[P.length - 1].end;
  const find = d => {
    let lo = 0, hi = P.length - 1;
    while (lo <= hi) { const mid = (lo + hi) >> 1; if (d < P[mid].start) hi = mid - 1; else if (d > P[mid].end) lo = mid + 1; else return mid; }
    return -1;
  };
  const flex = [];
  const payI = payItem(), extraNext = S.settings.extraNext !== false;
  for (const it of S.items) {
    for (const d of occurrences(it, from, to)) {
      const key = it.id + '|' + fromDay(d);
      const ov = S.ov[key] || {};
      let pi = find(d);
      if (pi < 0) continue;
      /* Un ingreso extra que llega entre dos días de pago cuenta en la quincena siguiente (la actual ya estaba presupuestada). */
      if (it.kind === 'in' && it !== payI && extraNext && d !== P[pi].start && pi + 1 < P.length) pi += 1;
      let pk = key + '@' + fromDay(P[pi].start);
      /* Si ya se había marcado en otra quincena, se conserva esa marca. */
      if (it.kind === 'in' && !S.done[pk]) { const old = Object.keys(S.done).find(k => k.startsWith(key + '@')); if (old) pk = old; }
      if (ov.skip) { P[pi].lines.push({ it, due: d, key, pk, kind: it.kind, amount: 0, part: 0, skip: true }); continue; }
      const amount = ov.amount != null ? ov.amount : it.amount;
      if (it.kind === 'in') { if (!it.maybe || S.done[pk]) P[pi].income += amount; P[pi].lines.push({ it, due: d, key, pk, kind: 'in', amount, part: amount, maybe: !!it.maybe, moved: it !== payI && extraNext && find(d) !== pi }); }
      else if (S.settings.balance && it.flexible && !ov.noSplit) flex.push({ it, due: d, key, amount, pi });
      else { P[pi].out += amount; P[pi].lines.push({ it, due: d, key, pk, kind: 'out', amount, part: amount }); }
    }
  }
  /* Pagos que alguien agregó después de empezar a usar la app pero con una fecha anterior (ya pasada):
     salen como vencidos en la quincena actual hasta que se marquen. Los que existían antes no. */
  {
    const t = today(), ci = P.findIndex(p => t >= p.start && t <= p.end), P0 = P[0].start;
    if (ci >= 0) {
      const cp = P[ci];
      for (const it of S.items) {
        if (it.kind !== 'out') continue;
        /* Agregado después de empezar con fecha pasada: hasta 2 meses atrás. Si ya existía: el último mes antes de empezar. */
        const added = it.createdAt && toDay(String(it.createdAt).slice(0, 10)) >= P0;
        for (const d of occurrences(it, P0 - (added ? 62 : 31), P0 - 1)) {
          const key = it.id + '|' + fromDay(d), ov = S.ov[key] || {}, pk = key + '@vencido';
          if (ov.skip || ov.prepaid) continue;
          const txId = S.done[pk], tx = txId && S.tx.find(x => x.id === txId);
          if (txId && (!tx || toDay(tx.date) < cp.start)) continue;
          const amount = ov.amount != null ? ov.amount : it.amount;
          cp.out += amount;
          cp.lines.push({ it, due: d, key, pk, kind: 'out', amount, part: amount, carried: true });
        }
      }
    }
  }
  planGoals(P);
  // Balanceo: cada pago divisible se reparte entre la quincena donde vence y las anteriores.
  flex.sort((a, b) => a.due - b.due || b.amount - a.amount);
  const N = Math.max(1, S.settings.split | 0);
  const tNow = today(), curI = P.findIndex(p => tNow >= p.start && tNow <= p.end);
  for (const f of flex) {
    let lo = Math.max(0, f.pi - N + 1), amount = f.amount;
    /* Si el pago todavía no vence: las partes de quincenas que ya terminaron solo cuentan si se marcaron.
       Lo que no se apartó se acumula en la quincena actual (y las que siguen hasta que vence). */
    const fixed = [];
    if (curI >= 0 && f.pi >= curI && lo < curI) {
      for (let j = lo; j < curI; j++) {
        const txId = S.done[f.key + '@' + fromDay(P[j].start)], tx = txId && S.tx.find(x => x.id === txId);
        if (tx && Math.abs(tx.amount) > 0) { fixed.push({ j, a: Math.abs(tx.amount) }); amount = round2(amount - Math.abs(tx.amount)); }
      }
      lo = curI;
    }
    let ids = [];
    for (let j = lo; j <= f.pi; j++) ids.push(j);
    const man = (S.ov[f.key] || {}).alloc; // reparto que la persona puso a mano
    const withInc = ids.filter(j => P[j].income > 0); // no repartir en quincenas sin ingreso si hay otras con ingreso
    if (!man && withInc.length && withInc.length < ids.length) ids = withInc;
    let used = [];
    if (amount > 0.004 && man) {
      const vals = ids.map(j => Math.max(0, +man[fromDay(P[j].start)] || 0));
      let diff = round2(amount - vals.reduce((s2, v) => s2 + v, 0));
      if (diff > 0) vals[0] = round2(vals[0] + diff); // lo que falte (por ejemplo, lo no apartado) va a la quincena actual
      for (let k = vals.length - 1; diff < 0 && k >= 0; k--) { const take = Math.min(vals[k], -diff); vals[k] = round2(vals[k] - take); diff = round2(diff + take); }
      used = ids.map((j, k) => ({ j, a: vals[k] })).filter(x => x.a > 0.004);
    } else if (amount > 0.004) {
      let alloc = S.settings.mode === 'equal'
        ? ids.map(() => amount / ids.length)
        : waterfill(ids.map(j => P[j].income - P[j].out - P[j].save), amount);
      alloc = roundAlloc(alloc, amount);
      used = ids.map((j, k) => ({ j, a: alloc[k] })).filter(x => x.a > 0.004);
    }
    const all = [...fixed, ...used].sort((a, b) => a.j - b.j);
    all.forEach((x, k) => {
      const p = P[x.j];
      p.out += x.a;
      p.lines.push({ it: f.it, due: f.due, key: f.key, pk: f.key + '@' + fromDay(p.start), kind: 'out', amount: f.amount, part: x.a, split: all.length > 1, partNo: k + 1, parts: all.length, isDue: x.j === f.pi });
    });
  }
  for (const tx of S.tx) {
    if (tx.kind !== 'gasto') continue;
    const pi = find(toDay(tx.date));
    if (pi >= 0) { P[pi].extra += -tx.amount; P[pi].gastos.push(tx); }
  }
  for (const p of P) {
    p.lines.sort((a, b) => a.due - b.due || (a.isDue ? 1 : 0) - (b.isDue ? 1 : 0));
    p.gastos.sort((a, b) => b.date.localeCompare(a.date));
    p.free = round2(p.income - p.out - p.extra - p.save);
  }
  return P;
}

/* ---------- metas de ahorro ---------- */
let GINFO = {};
const goalSaved = g => round2((g.saved0 || 0) + (g.log || []).reduce((s, x) => s + x.amount, 0));
const goalPk = (g, p) => 'goal:' + g.id + '@' + fromDay(p.start);
/* Lo que falta se reparte entre las quincenas que quedan hasta la fecha. Si una se salta, las demás suben. */
function planGoals(P) {
  const t = today();
  let cur = P.findIndex(p => t >= p.start && t <= p.end); if (cur < 0) cur = 0;
  for (const g of S.goals) {
    const saved = goalSaved(g), rem = Math.max(0, round2(g.target - saved));
    const dl = toDay(g.date);
    let last = -1; P.forEach((p, i) => { if (p.start <= dl) last = i; });
    const info = { saved, rem, per: 0, left: 0, pct: g.target > 0 ? Math.min(100, Math.round(saved / g.target * 100)) : 0, late: rem > 0 && last < cur, doneAll: rem <= 0 };
    GINFO[g.id] = info;
    P.forEach((p, i) => {
      const pk = goalPk(g, p), lg = g.log.find(x => x.pk === pk);
      if (lg) { p.save += lg.amount; p.saves.push({ kind: 'save', goal: g, pk, part: lg.amount, amount: g.target, due: p.start }); }
    });
    const open = [];
    for (let i = cur; i <= last; i++) if (!g.log.some(x => x.pk === goalPk(g, P[i]))) open.push(i);
    let left = rem;
    const step = rem >= 20 ? 1 : 0.01;
    open.forEach((i, k) => {
      if (left <= 0.004) return;
      const n = open.length - k;
      const part = round2(n === 1 ? left : Math.min(left, Math.ceil(left / n / step - 1e-9) * step));
      left = round2(left - part);
      const p = P[i];
      p.save += part;
      p.saves.push({ kind: 'save', goal: g, pk: goalPk(g, p), part, amount: g.target, due: p.start });
      if (!info.per) info.per = part;
      info.left++;
    });
  }
  for (const p of P) p.save = round2(p.save);
}
/* Mueve la plata del abono: de la cuenta de origen a la de ahorro (si se eligieron). */
function goalTx(g, amount, note) {
  const from = g.fromId && S.accounts.some(a => a.id === g.fromId) ? g.fromId : null;
  const to = g.toId && S.accounts.some(a => a.id === g.toId) ? g.toId : null;
  const date = fromDay(today()), ids = [];
  if (from && to && from !== to) {
    const grp = uid();
    const a = { id: uid(), group: grp, date, amount: -amount, accountId: from, kind: 'transfer', note: note + ' → ' + accName(to), goalId: g.id };
    const b = { id: uid(), group: grp, date, amount, accountId: to, kind: 'transfer', note: note, goalId: g.id };
    S.tx.push(a, b); ids.push(a.id, b.id);
  } else if (from || to) {
    const x = { id: uid(), date, amount: from ? -amount : amount, accountId: from || to, kind: 'ahorro', note, goalId: g.id };
    S.tx.push(x); ids.push(x.id);
  }
  return ids;
}
function toggleGoal(l) {
  const g = l.goal, i = g.log.findIndex(x => x.pk === l.pk);
  if (i >= 0) {
    const ids = new Set(g.log[i].tx || []);
    S.tx = S.tx.filter(x => !ids.has(x.id));
    g.log.splice(i, 1);
  } else {
    g.log.push({ pk: l.pk, amount: l.part, date: fromDay(today()), tx: goalTx(g, l.part, 'Ahorro: ' + g.name) });
  }
  save(); render();
}

/* ---------- cuentas ---------- */
const balance = id => { const a = S.accounts.find(x => x.id === id); return round2((a ? a.initial : 0) + S.tx.filter(t => t.accountId === id).reduce((s, t) => s + t.amount, 0)); };
const accName = id => (S.accounts.find(a => a.id === id) || {}).name || 'Sin cuenta';
const accOptions = (sel, none = true) => (none ? `<option value="">Sin cuenta</option>` : '') + S.accounts.map(a => `<option value="${a.id}" ${a.id === sel ? 'selected' : ''}>${esc(a.name)}</option>`).join('');

/* Lo marcado de una línea: si después cambió el monto (por ejemplo, al unir las partes), puede quedar a medias. */
const markTx = l => { const id = S.done[l.pk]; return id ? S.tx.find(x => x.id === id) || null : null; };
const markedAmt = l => { if (!S.done[l.pk]) return 0; const tx = markTx(l); return round2(tx ? Math.min(Math.abs(tx.amount), l.part) : l.part); };
const isFull = l => !!S.done[l.pk] && markedAmt(l) >= l.part - 0.004;
const isPartial = l => !!S.done[l.pk] && !isFull(l);
/* Si el pago o ingreso no tiene cuenta, el dinero entra o sale de la cuenta principal (la primera que no es tarjeta). */
const mainAccountId = () => (S.accounts.find(a => a.type !== 'tarjeta') || S.accounts[0] || {}).id || null;
function toggleLine(pk, { unmark = false } = {}) {
  const l = LINES[pk]; if (!l || l.skip) return;
  if (l.kind === 'save') return toggleGoal(l);
  if (!unmark && isPartial(l)) { // completar lo que falta
    const tx = markTx(l); tx.amount = l.kind === 'in' ? l.part : -l.part;
    save(); render(); toast(`Completado: ${money(l.part)}`); return;
  }
  if (S.done[pk]) {
    const id = S.done[pk];
    S.tx = S.tx.filter(t => t.id !== id);
    delete S.done[pk];
  } else {
    const tx = {
      id: uid(), date: fromDay(today()), amount: l.kind === 'in' ? l.part : -l.part,
      accountId: (l.it.accountId && S.accounts.some(a => a.id === l.it.accountId) ? l.it.accountId : mainAccountId()), kind: l.kind === 'in' ? 'ingreso' : 'pago', ref: pk, category: l.it.category, sub: l.it.sub || '',
      note: l.it.name + (l.split ? ` (parte ${l.partNo} de ${l.parts})` : ''),
    };
    S.tx.push(tx); S.done[pk] = tx.id;
  }
  save(); render();
}

/* ---------- vistas ---------- */
const main = $('#main');
let VIEW = 'start', SEL = null, PLAN = [], LINES = {}, HMODE = 'one';
const needsOnboarding = () => !S.settings.onboarded && !S.items.length;
const checkSvg = '<svg viewBox="0 0 24 24" width="16" height="16"><path d="M5 12.5l4.2 4.2L19 7" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"/></svg>';
const chev = d => `<svg viewBox="0 0 24 24" width="20" height="20"><path d="${d === 'l' ? 'M15 5l-7 7 7 7' : 'M9 5l7 7-7 7'}" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"/></svg>`;

const menuSvg = '<svg viewBox="0 0 24 24" width="22" height="22"><path d="M4 7h16M4 12h16M4 17h10" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"/></svg>';
const userSvg = '<svg viewBox="0 0 24 24" width="20" height="20"><circle cx="12" cy="8.5" r="3.6" fill="none" stroke="currentColor" stroke-width="2"/><path d="M5 19.5c1.3-3.3 4-4.8 7-4.8s5.7 1.5 7 4.8" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"/></svg>';
const TOOLS = [
  ['piggy', '🐷', 'Alcancía', 'Lo que tienes guardado y dónde'],
  ['goals', '🎯', 'Metas de ahorro', 'Cuánto guardar cada quincena'],
  ['cats', '📊', 'Gastos por categoría', 'En qué se va la plata cada mes'],
  ['transport', '🚗', 'Transporte', 'Gasolina, mantenimientos y más'],
  ['credits', '💳', 'Créditos', 'Lo que debes y calculadora'],
  ['subs', '📺', 'Suscripciones', 'Lo que pagas cada mes sin darte cuenta'],
];
const TAB_OF = { piggy: 'tools', start: 'start', home: 'home', cal: 'cal', plan: 'plan', accounts: 'accounts', tools: 'tools', goals: 'tools', cats: 'tools', transport: 'tools', credits: 'tools', subs: 'tools' };
const FAB_VIEWS = ['piggy', 'start', 'home', 'cal', 'plan', 'accounts', 'goals', 'transport', 'credits', 'subs'];
const initials = n => String(n || '').trim().split(/\s+/).slice(0, 2).map(w => w[0] || '').join('').toUpperCase();
const USER_EMO = ['😀', '😎', '🤓', '🥳', '😇', '🤠', '🦁', '🐯', '🐱', '🐶', '🦊', '🐼', '🐨', '🐻', '🦄', '🐝', '🌸', '🌻', '🌵', '🍀', '⭐', '🌙', '☀️', '🔥', '💎', '🚀', '🎯', '🎸', '🎧', '⚽', '🏀', '☕', '🌮', '🍕', '🧁', '👑'];
const displayName = () => String(S.profile.name || '').trim() || (SESSION ? cap(SESSION.user) : '');
const firstName = () => displayName().split(/\s+/)[0] || '';
/* Lo que va dentro del círculo del perfil: el emoji elegido, o las iniciales. */
function avatarInner() {
  if (S.profile.emoji) return `<span class="aemo">${esc(S.profile.emoji)}</span>`;
  const n = displayName();
  return n ? esc(initials(n)) : userSvg;
}
function hello() {
  const h = new Date().getHours(), n = firstName();
  if (!n) return 'Quincenas';
  return (h < 12 ? 'Buenos días' : h < 19 ? 'Buenas tardes' : 'Buenas noches') + ', ' + esc(n);
}
const undoSvg = '<svg viewBox="0 0 24 24" width="19" height="19"><path d="M9 14 4 9l5-5M4 9h10.5a5.5 5.5 0 0 1 0 11H11" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"/></svg>';
const refreshSvg = '<svg viewBox="0 0 24 24" width="19" height="19"><path d="M19.5 12a7.5 7.5 0 1 1-2.2-5.3M19.5 4.5v4.2h-4.2" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"/></svg>';
function appbar() {
  return `<div class="appbar">
    <div class="ab-side">
      <button class="icon-btn sm" data-act="menu" aria-label="Abrir menú">${menuSvg}</button>
      <button class="icon-btn sm" data-act="navBack" aria-label="Atrás" ${NAV.back.length ? '' : 'disabled'}>${chev('l')}</button>
      <button class="icon-btn sm" data-act="navFwd" aria-label="Adelante" ${NAV.fwd.length ? '' : 'disabled'}>${chev('r')}</button>
    </div>
    <button class="brand" data-act="view" data-view="start" aria-label="Inicio"><img src="icons/icon.svg" alt=""><span>Mis Cuentas</span></button>
    <div class="ab-side">
      <button class="icon-btn sm" data-act="undo" aria-label="Deshacer" ${UNDO.length ? '' : 'disabled'}>${undoSvg}</button>
      <button class="icon-btn sm" data-act="refresh" aria-label="Actualizar">${refreshSvg}</button>
      <button class="avatar" data-act="profile" aria-label="Mi perfil">${avatarInner()}${SESSION ? `<i class="sdot ${SYNC.state}"></i>` : ''}</button>
    </div></div>`;
}

/* Campos de dinero con el signo puesto ($ o €). El número se lee igual: num() ignora el signo. */
const curSym = () => (S.settings.currency === 'EUR' ? '€' : '$');
const MONEY_SEL = 'input[inputmode="decimal"]:not([data-nomoney])';
function withSym(v) { const sy = curSym(), t = String(v ?? '').trim(); return !t || t.startsWith(sy) ? t : sy + t.replace(/^[$€]\s*/, ''); }
function decorateMoney(root = document) {
  root.querySelectorAll(MONEY_SEL).forEach(inp => {
    if (inp.value) inp.value = withSym(inp.value);
    if (inp.placeholder && !/^[$€]/.test(inp.placeholder) && /^[\d.,]/.test(inp.placeholder)) inp.placeholder = curSym() + inp.placeholder;
  });
}
/* Mientras se escribe el campo queda sin signo (así el cursor no queda antes del $); al salir se muestra con el signo. */
document.addEventListener('focusin', e => { const i = e.target; if (i.matches && i.matches(MONEY_SEL) && i.value) i.value = i.value.replace(/^[$€]\s*/, ''); });
document.addEventListener('focusout', e => { const i = e.target; if (i.matches && i.matches(MONEY_SEL)) i.value = withSym(i.value.replace(/^[$€]\s*$/, '')); });
new MutationObserver(muts => { for (const m of muts) for (const n of m.addedNodes) if (n.nodeType === 1) decorateMoney(n); })
  .observe(document.body, { childList: true, subtree: true });

function render() {
  PLAN = computePlan();
  const auth = needsAuth(), ob = auth || needsOnboarding();
  $('#tabs').hidden = ob;
  $('#fab').hidden = ob || !FAB_VIEWS.includes(VIEW);
  document.querySelectorAll('.tab').forEach(b => b.classList.toggle('on', b.dataset.view === TAB_OF[VIEW]));
  const V = { piggy: vPiggy, start: vStart, home: vHome, cal: vCal, plan: vPlan, accounts: vAccounts, tools: vTools, goals: vGoals, cats: vCats, transport: vTransport, credits: vCredits, subs: vSubs, settings: vSettings };
  /* El emoji se anima cada vez que se llega al Inicio desde otra pantalla (o al abrir la app). */
  const shown = auth ? 'auth' : ob ? 'ob' : VIEW;
  if (shown === 'start' && render.last !== 'start') ANIM_T0 = Date.now();
  render.last = shown;
  main.innerHTML = auth ? vAuth() : ob ? vOnboard() : (V[VIEW] || vHome)();
}

function currentIndex() { const t = today(); return Math.max(0, PLAN.findIndex(p => t >= p.start && t <= p.end)); }

/* ---------- inicio: saludo, resumen de la quincena y menú principal ---------- */
const WD_L = ['domingo', 'lunes', 'martes', 'miércoles', 'jueves', 'viernes', 'sábado'];
const longDate = n => { const p = parts(n); return `${WD_L[p.w]} ${p.d} de ${MONTHS_L[p.m - 1]}`; };
const START_TILES = [
  ['goQ', '', '💵', 'Mi quincena', 'Qué pagar y qué te queda'],
  ['goNext', '', '🔭', 'Próximas quincenas', 'Lo que viene'],
  ['goMonth', '', '🗓️', 'Mi mes', 'Todo el mes de un vistazo'],
  ['quickGasto', '', '🛒', 'Anotar un gasto', 'Mercado, gasolina…'],
  ['view', 'cats', '📊', 'Mis gastos', 'Por categoría, mes a mes'],
  ['view', 'plan', '🧾', 'Mis pagos', 'Renta, servicios, créditos'],
  ['view', 'piggy', '🐷', 'Alcancía', 'Lo que tienes guardado'],
  ['view', 'goals', '🎯', 'Metas de ahorro', 'Cuánto guardar por quincena'],
  ['view', 'cal', '📅', 'Calendario', 'Mes a mes'],
  ['view', 'accounts', '🏦', 'Mis cuentas', 'Saldos y tarjetas'],
  ['view', 'subs', '📺', 'Suscripciones', 'Lo que pagas cada mes'],
  ['view', 'tools', '🧰', 'Herramientas', 'Transporte, créditos…'],
];
/* Animación del emoji al entrar: unos 5 segundos contando plata y después quieto. Solo CSS, sin imágenes. */
let ANIM_T0 = Date.now(), HIDDEN_AT = 0;
const MONEY_FX = [['💵', -78, -58, -28, 0.9], ['💵', 80, -52, 24, 1.35], ['🪙', -60, 22, 0, 1.8], ['💵', -88, -16, -40, 2.2], ['🪙', 66, 26, 0, 2.6], ['💵', 76, -86, 34, 3.0], ['💸', 0, -100, 0, 3.4]];
function heroEmoji() {
  const em = S.profile.emoji;
  if (!em) return `<button class="avatar xl" data-act="profile" aria-label="Elegir mi emoji">${avatarInner()}</button>`;
  const el = (Date.now() - ANIM_T0) / 1000, play = el < 5.2;
  return `<button class="hero-emo ${play ? 'play' : ''}" data-act="replayEmo" style="--d:${(-el).toFixed(2)}s" aria-label="Mi emoji">
    <span class="he-face">${esc(em)}</span><span class="he-hold" aria-hidden="true">💵</span>
    ${MONEY_FX.map(([m, x, y, r, t]) => `<span class="he-m" aria-hidden="true" style="--x:${x}px;--y:${y}px;--r:${r}deg;--s:${t}s">${m}</span>`).join('')}</button>`;
}
function vStart() {
  const t = today(), n = firstName(), h = new Date().getHours();
  const hi = (h < 12 ? 'Buenos días' : h < 19 ? 'Buenas tardes' : 'Buenas noches');
  const cur = currentIndex(), p = PLAN[cur];
  let sum = '';
  if (p) {
    const outs = p.lines.filter(l => l.kind === 'out' && !l.skip && l.part > 0);
    const pending = outs.filter(l => !isFull(l));
    const nextL = pending.slice().sort((a, b) => a.due - b.due)[0];
    sum = `<button class="card start-sum" data-act="goQ">
      <div class="ss-top"><span>Tu quincena · ${fds(p.start)} – ${fds(p.end)}</span>${chev('r')}</div>
      <div class="ss-free"><small>Te queda libre</small><b class="num ${liveP(p).free < 0 ? 'neg' : 'pos'}">${money(liveP(p).free)}</b></div>
      <div class="ss-row"><span>💵 Recibido <b class="num">${money(liveP(p).inc)}</b>${liveP(p).inc < p.income - 0.004 ? ` de ${money(p.income)}` : ''}</span><span>🧾 Pagas <b class="num">${money(p.out)}</b></span>${p.save > 0 ? `<span>🐷 Guardas <b class="num">${money(p.save)}</b></span>` : ''}</div>
      <div class="ss-next">${pending.length ? `Te ${pending.length === 1 ? 'falta 1 pago' : `faltan ${pending.length} pagos`}${nextL ? ` · el próximo: <b>${esc(lineName(nextL))}</b> ${money(nextL.part)}, ${fds(nextL.due)}` : ''}` : outs.length ? '✅ Ya hiciste todos los pagos de esta quincena' : '🎉 No tienes pagos en esta quincena'}</div>
    </button>`;
  }
  /* Ficha del mes en curso */
  const tp = parts(t), md = monthData(tp.y, tp.m);
  const msave = round2(PLAN.filter(p => p.start >= md.a && p.start <= md.b).reduce((s2, p) => s2 + p.save, 0));
  const mfree = round2(md.gotIn - md.tout - md.tg - msave);
  const monthCard = `<button class="card start-sum" data-act="goMonthNow">
      <div class="ss-top"><span>Tu mes · ${cap(MONTHS_L[tp.m - 1])}</span>${chev('r')}</div>
      <div class="ss-free"><small>Te queda en el mes</small><b class="num ${mfree < 0 ? 'neg' : 'pos'}">${money(mfree)}</b></div>
      <div class="ss-row"><span>💵 Recibido <b class="num">${money(md.gotIn)}</b>${md.gotIn < md.tin - 0.004 ? ` de ${money(md.tin)}` : ''}</span><span>🧾 Pagas <b class="num">${money(md.tout)}</b></span><span>🛒 Gastos <b class="num">${money(md.tg)}</b></span></div>
      ${md.nOut ? `<div class="progress"><i style="width:${Math.min(100, Math.round(md.paidOut / (md.paidOut + md.dueOut || 1) * 100))}%"></i></div>
      <div class="progress-l"><span>${md.nDone} de ${md.nOut} pagos hechos</span><span>${md.nLate ? `<b style="color:var(--red)">${md.nLate} vencido${md.nLate > 1 ? 's' : ''}</b> · ` : ''}falta ${money(md.dueOut)}</span></div>` : ''}
    </button>`;
  return `
  ${appbar()}
  <div class="start-hero">
    ${heroEmoji()}
    <div class="sh-hi">${hi}${n ? ', ' + esc(n) : ''}</div>
    <div class="sh-date">${cap(longDate(t))}</div>
  </div>
  ${(() => {
    const t0 = parts(today()), due = S.accounts.filter(a => a.type === 'tarjeta' && a.payDay && cardInfo(a).owe > 0).map(a => {
      let d = dayOf(t0.y, t0.m, Math.min(a.payDay, dim(t0.y, t0.m)));
      if (d < today()) { const nx = shiftMonth(t0.y, t0.m, 1); d = dayOf(nx.y, nx.m, Math.min(a.payDay, dim(nx.y, nx.m))); }
      return { a, d };
    }).filter(x => x.d - today() <= 7);
    return due.map(x => `<button class="note warn" data-act="account" data-id="${x.a.id}" style="margin:0 0 12px"><span>💳</span><span><b>${esc(x.a.name)}</b>: debes ${money(cardInfo(x.a).owe)} · se paga ${x.d === today() ? '<b>hoy</b>' : 'el ' + fd(x.d)}.</span></button>`).join('');
  })()}
  ${(() => { const nb = S.accounts.filter(a => a.needsBalance); return nb.length ? `<button class="note warn" data-act="view" data-view="accounts" style="margin:0 0 12px"><span>🏦</span><span>Pon cuánto tienes hoy en <b>${nb.map(a => esc(a.name)).join('</b> y <b>')}</b>: entra a Cuentas, toca la cuenta y luego <b>Ajustar saldo</b>.</span></button>` : ''; })()}
  ${sum}
  ${monthCard}
  <div class="tools start-tiles">${START_TILES.map(([act, v, e, name, sub]) => `<button class="tool" data-act="${act}" ${v ? `data-view="${v}"` : ''}><span class="ti">${e}</span><b>${name}</b><small>${sub}</small></button>`).join('')}</div>
  <div class="list" style="margin-top:12px">
    <button class="row" data-act="profile"><span class="emo">${S.profile.emoji ? esc(S.profile.emoji) : '👤'}</span><span class="grow"><div class="t">Mis datos</div><div class="s">Nombre, emoji${SESSION ? ' y PIN' : ''}</div></span>${chev('r')}</button>
    <button class="row" data-act="view" data-view="settings"><span class="emo">⚙️</span><span class="grow"><div class="t">Ajustes</div><div class="s">Moneda, balanceo, respaldo</div></span>${chev('r')}</button>
  </div>`;
}

function vHome() {
  const P = PLAN, t = today();
  if (!P.length) return `${appbar()}<div class="top"><h1>Quincenas</h1></div><div class="card empty">Agrega tu ingreso para ver tus quincenas.</div>`;
  const cur = currentIndex();
  if (SEL == null || SEL >= P.length) SEL = cur;
  if (HMODE === 'next') return vUpcoming(cur);
  if (HMODE === 'month') return vMonth();
  const p = P[SEL];
  LINES = {};
  const ins = p.lines.filter(l => l.kind === 'in'), outs = p.lines.filter(l => l.kind === 'out');
  const outTotal = p.out, paid = round2(outs.reduce((s, l) => s + markedAmt(l), 0));
  const pct = outTotal > 0 ? Math.min(100, Math.round(paid / outTotal * 100)) : 0;
  const title = SEL === cur ? 'Quincena actual' : SEL === cur + 1 ? 'Próxima quincena' : SEL < cur ? 'Quincena pasada' : `Dentro de ${SEL - cur} quincenas`;

  // tira de barras
  let a = Math.max(0, cur - 1);
  if (SEL < a) a = SEL;
  if (SEL > a + 7) a = SEL - 7;
  a = Math.max(0, Math.min(a, P.length - 8));
  const win = P.slice(a, a + 8);
  const mx = Math.max(1, ...win.map(x => Math.abs(x.free)));
  const strip = win.map((x, i) => {
    const j = a + i, h = Math.max(4, Math.round(Math.abs(x.free) / mx * 54));
    return `<button class="bar ${j === SEL ? 'on' : ''} ${j === cur ? 'now' : ''}" data-act="sel" data-i="${j}" aria-label="Quincena del ${fds(x.start)}, libre ${money(x.free)}">
      <span class="v num">${short(x.free)}</span><span class="col"><i class="${x.free < 0 ? 'neg' : ''}" style="height:${h}px"></i></span><span class="d">${fds(x.start)}</span></button>`;
  }).join('');

  const backupNote = (() => {
    const lb = S.settings.lastBackup;
    if (SESSION || S.items.length < 2) return ''; // con usuario, todo está en la nube
    if (lb && t - toDay(lb) < 30) return '';
    return `<button class="note warn" data-act="view" data-view="settings"><span>💾</span><span>${lb ? 'Hace más de un mes que no haces respaldo.' : 'Aún no tienes respaldo.'} Los datos viven solo en este celular: <b>exporta una copia</b>.</span></button>`;
  })();

  const LP = liveP(p);
  const daysLeft = p.end - t + 1;
  const perDay = SEL === cur && LP.free > 0 && daysLeft > 1
    ? `<div class="perday">Puedes gastar unos <b class="num">${money(Math.floor(LP.free / daysLeft * 100) / 100)}</b> al día durante ${daysLeft} días</div>` : '';
  return `
  ${appbar()}
  <div class="top"><div><p class="eyebrow">${hello()}</p><h1>${title}</h1></div>
    <div class="chips">${SEL !== cur ? `<button class="chip" data-act="sel" data-i="${cur}">Hoy</button>` : ''}<button class="chip" data-act="brief" data-i="${SEL}">📋 Resumen</button></div></div>
  ${homeSeg()}
  <div class="pnav">
    <button class="icon-btn" data-act="sel" data-i="${SEL - 1}" ${SEL <= 0 ? 'disabled' : ''} aria-label="Quincena anterior">${chev('l')}</button>
    <div class="range">${ins.length ? `<b>Día de pago: ${cap(longDate(ins[0].due))}</b><small>Cubre del ${fds(p.start)} al ${fds(p.end)}</small>`
      : `<b>Del ${fds(p.start)} al ${fds(p.end)}</b><small>Sin ingresos en esta quincena</small>`}</div>
    <button class="icon-btn" data-act="sel" data-i="${SEL + 1}" ${SEL >= P.length - 1 ? 'disabled' : ''} aria-label="Quincena siguiente">${chev('r')}</button>
  </div>
  <div class="card hero">
    <div class="lbl">Te queda libre</div>
    <div class="big num ${LP.free < 0 ? 'neg' : 'pos'}">${money(LP.free)}</div>
    ${perDay}
    ${(() => { const ii = p.lines.filter(l => l.kind === 'in' && !l.skip && (!l.maybe || S.done[l.pk])); const exp = round2(ii.reduce((s2, l) => s2 + l.part, 0)), got = round2(ii.reduce((s2, l) => s2 + markedAmt(l), 0));
      return exp > 0 ? `<div class="recv">💵 Recibido <b class="num">${money(got)}</b> de ${money(exp)}${got >= exp - 0.004 ? ' ✓' : ` · falta recibir <b class="num">${money(round2(exp - got))}</b>`}</div>` : ''; })()}
    <div class="stats ${p.save > 0 ? 'four' : ''}">
      <div class="stat"><span>${LP.live ? 'Recibido' : 'Ingresos'}</span><b class="num">${money(LP.inc)}</b></div>
      <div class="stat"><span>Pagos</span><b class="num">${money(p.out)}</b></div>
      ${p.save > 0 ? `<div class="stat"><span>Ahorro</span><b class="num">${money(p.save)}</b></div>` : ''}
      <div class="stat"><span>Gastos extra</span><b class="num">${money(p.extra)}</b></div>
    </div>
    ${outTotal > 0 ? `<div class="progress"><i style="width:${pct}%"></i></div><div class="progress-l"><span>Pagado ${money(paid)}</span><span>Falta ${money(outTotal - paid)}</span></div>` : ''}
  </div>
  <div class="card strip">${strip}</div>
  ${backupNote}
  ${S.settings.balance ? '' : `<button class="note" data-act="view" data-view="settings"><span>⚖️</span><span>El balanceo está apagado: cada pago cae completo en la quincena donde vence.</span></button>`}

  <div class="sec"><span>Ingresos</span><span class="num">${money(p.income)}</span></div>
  <div class="list">${ins.length ? ins.map(lineRow).join('') : `<div class="empty">No hay ingresos en esta quincena.</div>`}</div>

  <div class="sec"><span>Pagos</span><span class="num">${money(p.out)}</span></div>
  <div class="list">${outs.length ? outs.map(lineRow).join('') : `<div class="empty">Nada que pagar en esta quincena 🎉</div>`}</div>

  ${p.saves.length ? `<div class="sec"><span>Ahorro</span><span class="num">${money(p.save)}</span></div>
  <div class="list">${p.saves.map(lineRow).join('')}</div>` : S.goals.length ? '' : `<button class="note" data-act="view" data-view="goals"><span>🎯</span><span>¿Quieres ahorrar para algo? Crea una <b>meta de ahorro</b> y te digo cuánto guardar cada quincena.</span></button>`}

  <div class="sec"><span>Gastos adicionales</span><span class="num">${money(p.extra)}</span></div>
  <div class="list">
    ${p.gastos.map(g => `<button class="row" data-act="gasto" data-id="${g.id}"><span class="emo">${emo(g.category, g.sub)}</span>
      <span class="grow"><div class="t">${esc(g.note || g.category || 'Gasto')}</div><div class="s">${fd(toDay(g.date))} · ${esc(catLabel(g.category, g.sub))}</div></span>
      <span class="a num">${money(-g.amount)}</span></button>`).join('')}
    <button class="row" data-act="newGasto" data-date="${fromDay(Math.min(Math.max(t, p.start), p.end))}"><span class="emo">＋</span><span class="grow"><div class="t" style="color:var(--accent)">Registrar un gasto</div><div class="s">Algo que ya pagaste (mercado, gasolina…)</div></span></button>
  </div>`;
}

/* Nombre de una línea: si el pago se divide, “Arriendo · parte 1 de 2”. */
/* Quincenas que ya empezaron: "Recibes" y "Te queda" usan solo lo marcado como recibido. Las futuras, lo esperado. */
function liveP(p) {
  if (p.start > today()) return { live: false, inc: p.income, free: p.free };
  const got = round2(p.lines.filter(l => l.kind === 'in' && !l.skip).reduce((s2, l) => s2 + markedAmt(l), 0));
  return { live: true, inc: got, free: round2(got - p.out - p.extra - p.save) };
}
const lineName = l => l.it.name + (l.split ? ` · parte ${l.partNo} de ${l.parts}` : '');
function lineRow(l) {
  LINES[l.pk] = l;
  if (l.kind === 'save') {
    const g = l.goal, done = g.log.some(x => x.pk === l.pk);
    return `<div class="row ${done ? 'done' : ''}" data-act="goal" data-id="${g.id}" role="button" tabindex="0">
      <button class="check" data-act="toggle" data-pk="${esc(l.pk)}" aria-label="${done ? 'Desmarcar' : 'Marcar como guardado'}">${checkSvg}</button>
      <span class="grow"><div class="t">${g.emoji || '🐷'} ${esc(g.name)}</div><div class="s"><span class="tag save">${done ? 'Guardado' : 'Guardar'}</span>Meta ${money(g.target)} · ${fds(toDay(g.date))}</div></span>
      <span class="a num">${money(l.part)}</span></div>`;
  }
  const t = today(), done = isFull(l), half = isPartial(l), mk = markedAmt(l);
  const amt = l.skip ? 0 : l.part;
  let tags = '', sub = '';
  if (l.skip) sub = 'Omitido esta vez';
  else if (l.kind === 'in') sub = (l.maybe && !done ? '<span class="tag maybe">🎯 Si llega</span>' : '') + (done ? 'Recibido · ' : '') + (l.moved ? 'llega el ' : '') + fd(l.due) + (l.maybe && !done ? ' · márcalo si lo recibiste' : l.it.accountId ? ' · ' + esc(accName(l.it.accountId)) : '');
  else {
    if (l.split && !l.isDue) tags = `<span class="tag save">Apartar</span>`;
    else if (l.split) tags = `<span class="tag pay">Pagar</span>`;
    if (half) tags += `<span class="tag save">Marcaste ${money(mk)}</span>`;
    if (!done && l.due < t && (!l.split || l.isDue)) tags += `<span class="tag late">Vencido${l.carried ? ' · de antes' : ''}</span>`;
    sub = `${tags}Vence ${fd(l.due)}`;
  }
  const right = half ? `${money(round2(amt - mk))}<small>falta de ${money(amt)}</small>`
    : l.split ? `${money(amt)}<small>de ${money(l.amount)}</small>` : money(amt, l.kind === 'in');
  return `<div class="row ${done ? 'done' : ''} ${half ? 'half' : ''} ${l.skip ? 'skip' : ''} ${l.maybe && !done ? 'maybe' : ''}" data-act="line" data-pk="${esc(l.pk)}" role="button" tabindex="0">
    ${l.skip ? `<span class="emo">⏭️</span>` : `<button class="check" data-act="toggle" data-pk="${esc(l.pk)}" aria-label="${done ? 'Desmarcar' : half ? 'Completar lo que falta' : 'Marcar como hecho'}">${checkSvg}</button>`}
    <span class="grow"><div class="t">${emo(l.it.category, l.it.sub)} ${esc(lineName(l))}</div><div class="s">${sub}</div></span>
    <span class="a num ${l.kind === 'in' ? 'in' : ''}">${right}</span></div>`;
}

const homeSeg = () => `<div class="seg home-seg">${[['one', 'Quincena'], ['next', 'Próximas'], ['month', 'Mi mes']].map(([m, l]) => `<button data-act="hmode" data-m="${m}" class="${HMODE === m ? 'on' : ''}">${l}</button>`).join('')}</div>`;
/* Mi mes: lo que entra, lo que se paga, lo gastado y lo ahorrado en un mes del calendario. */
/* Todo lo de un mes: ingresos y pagos con su estado (hecho, una parte, pendiente, vencido) y los gastos anotados. */
function monthData(y, m) {
  const a = dayOf(y, m, 1), b = dayOf(y, m, dim(y, m)), t = today(), ev = dayEvents(a, b);
  const byKey = {};
  PLAN.forEach((p, i) => { for (const l of p.lines) (byKey[l.key] = byKey[l.key] || []).push({ l, i }); });
  const info = (it, d) => {
    const k = it.id + '|' + fromDay(d), ls = byKey[k] || [];
    if ((S.ov[k] || {}).prepaid) return { st: 'pre', paid: 0, ls: [] };
    if (!ls.length) return { st: 'old', paid: 0, ls };
    if (ls.some(x => x.l.skip)) return { st: 'skip', paid: 0, ls };
    const paid = round2(ls.reduce((s2, x) => s2 + markedAmt(x.l), 0)), n = ls.filter(x => isFull(x.l)).length;
    return { st: n === ls.length ? 'done' : paid > 0.004 ? 'part' : d < t ? 'late' : 'pend', paid, ls };
  };
  const ins = [], outs = [];
  Object.entries(ev).forEach(([d, e]) => { d = +d; e.ins.forEach(x => ins.push({ ...x, d, ...info(x.it, d) })); e.outs.forEach(x => outs.push({ ...x, d, ...info(x.it, d) })); });
  ins.sort((p, q) => p.d - q.d); outs.sort((p, q) => p.d - q.d);
  const gastos = S.tx.filter(x => x.kind === 'gasto' && toDay(x.date) >= a && toDay(x.date) <= b).sort((p, q) => p.date.localeCompare(q.date));
  const sum = (l, f) => round2(l.reduce((s2, x) => s2 + f(x), 0));
  const tin = sum(ins, x => x.it.maybe && x.st !== 'done' ? 0 : x.amount), tout = sum(outs, x => x.amount), tg = sum(gastos, x => -x.amount);
  const gotIn = sum(ins, x => x.st === 'done' ? x.amount : x.paid), paidOut = sum(outs, x => x.st === 'done' ? x.amount : x.paid);
  /* Lo de antes de empezar a usar la app (o lo omitido) no se puede marcar: no cuenta como pendiente. */
  const off = x => x.st === 'old' || x.st === 'skip' || x.st === 'pre' || (x.it.maybe && x.st !== 'done');
  const dueOut = round2(sum(outs.filter(x => !off(x)), x => x.amount) - paidOut), dueIn = round2(sum(ins.filter(x => !off(x)), x => x.amount) - gotIn);
  const nOut = outs.filter(x => !off(x)).length, nDone = outs.filter(x => x.st === 'done').length, nLate = outs.filter(x => x.st === 'late').length;
  return { a, b, ins, outs, gastos, tin, tout, tg, gotIn, paidOut, dueOut, dueIn, nOut, nDone, nLate };
}
function monthListsHtml(md, { gastosByCat = false } = {}) {
  const tag = (x, kind) => x.it.maybe && x.st !== 'done' ? '<span class="tag maybe">🎯 Si llega</span>' : ({
    done: `<span class="tag ok">${kind === 'in' ? 'Recibido' : 'Pagado'}</span>`,
    part: `<span class="tag save">Pagado ${money(x.paid)}</span>`,
    pre: '<span class="tag ok">Ya estaba pagado</span>',
    late: `<span class="tag late">${kind === 'in' ? 'Sin marcar' : 'Vencido'}</span>`,
    pend: '<span class="tag pay">Pendiente</span>', skip: '<span class="tag">Omitido</span>', old: '<span class="tag">Antes de usar la app</span>' }[x.st]);
  const row = (x, kind) => {
    const one = x.ls.length === 1 && !x.ls[0].l.skip, l = one ? x.ls[0].l : null;
    if (l) LINES[l.pk] = l;
    const open = x.ls.find(y => !S.done[y.l.pk]) || x.ls[0];
    const lead = l ? `<button class="check" data-act="toggle" data-pk="${esc(l.pk)}" aria-label="${x.st === 'done' ? 'Desmarcar' : 'Marcar como hecho'}">${checkSvg}</button>`
      : `<span class="emo">${kind === 'in' ? emo(x.it.category) : emo(x.it.category, x.it.sub)}</span>`;
    const act = l ? `data-act="line" data-pk="${esc(l.pk)}"` : open ? `data-act="openP" data-i="${open.i}"` : `data-act="editItem" data-id="${x.it.id}"`;
    return `<div class="row ${x.st === 'done' ? 'done' : x.st === 'part' && l ? 'half' : ''} ${x.it.maybe && x.st !== 'done' ? 'maybe' : ''}" ${act} role="button" tabindex="0">${lead}
      <span class="grow"><div class="t">${l ? (kind === 'in' ? emo(x.it.category) : emo(x.it.category, x.it.sub)) + ' ' : ''}${esc(x.it.name)}</div><div class="s">${tag(x, kind)}${fd(x.d)}${x.ls.length > 1 ? ` · en ${x.ls.length} partes` : ''}</div></span>
      <span class="a num ${kind === 'in' ? 'in' : ''}">${x.st === 'part' ? `${money(round2(x.amount - x.paid))}<small>falta de ${money(x.amount)}</small>` : money(x.amount, kind === 'in')}</span></div>`;
  };
  const byCat = {};
  md.gastos.forEach(g => { const c = SUBS[g.category] ? g.category : 'Otros'; byCat[c] = round2((byCat[c] || 0) - g.amount); });
  const gastosHtml = !md.gastos.length ? '<div class="empty">Todavía no anotas gastos este mes</div>'
    : gastosByCat ? Object.entries(byCat).sort((p, q) => q[1] - p[1]).map(([c, v]) => `<div class="row"><span class="emo">${EMO[c] || '📦'}</span><span class="grow"><div class="t">${esc(c)}</div></span><span class="a num">${money(v)}</span></div>`).join('')
    : md.gastos.map(g => `<button class="row" data-act="gasto" data-id="${g.id}"><span class="emo">${emo(g.category, g.sub)}</span><span class="grow"><div class="t">${esc(g.note || g.sub || g.category || 'Gasto')}</div><div class="s">${fd(toDay(g.date))} · ${esc(catLabel(g.category, g.sub))}</div></span><span class="a num">${money(-g.amount)}</span></button>`).join('');
  return `
  <div class="sec"><span>Ingresos</span><span class="num">${money(md.tin)}</span></div>
  <div class="list">${md.ins.length ? md.ins.map(x => row(x, 'in')).join('') : '<div class="empty">Sin ingresos este mes</div>'}</div>
  <div class="sec"><span>Pagos</span><span class="num">${money(md.tout)}</span></div>
  <div class="list">${md.outs.length ? md.outs.map(x => row(x, 'out')).join('') : '<div class="empty">Sin pagos este mes</div>'}</div>
  <div class="sec"><span>Gastos anotados</span><span class="num">${money(md.tg)}</span></div>
  <div class="list">${gastosHtml}
    <button class="row" data-act="view" data-view="cats"><span class="emo">📊</span><span class="grow"><div class="t" style="color:var(--accent)">Ver gastos por categoría</div></span>${chev('r')}</button></div>`;
}
/* ---------- balancear los pagos del mes, con vista previa ---------- */
function balanceSheet() {
  const { y, m } = monInit(), a = dayOf(y, m, 1), b = dayOf(y, m, dim(y, m));
  const cands = S.items.filter(i => i.kind === 'out' && ['monthly', 'bimonthly', 'yearly'].includes(i.rec.type) && occurrences(i, today(), today() + 800).length)
    .sort((p, q) => q.amount - p.amount);
  const anyFlex = S.settings.balance && cands.some(i => i.flexible);
  const st = { mode: S.settings.mode || 'smart', flex: Object.fromEntries(cands.map(i => [i.id, anyFlex ? !!i.flexible : i.amount >= 200])) };
  const inMonth = P => P.filter(p => p.end >= a && p.start <= b);
  const before = inMonth(PLAN).map(p => ({ k: p.start, free: p.free, end: p.end }));
  const simulate = () => {
    const keep = S;
    S = clone(keep); S.settings.balance = true; S.settings.mode = st.mode;
    S.items.forEach(i => { if (i.id in st.flex) i.flexible = st.flex[i.id]; });
    const P = inMonth(computePlan()).map(p => ({ k: p.start, free: p.free }));
    S = keep; PLAN = computePlan();
    return P;
  };
  const spread = l => l.length ? Math.max(...l.map(x => x.free)) - Math.min(...l.map(x => x.free)) : 0;
  const preview = () => {
    const after = simulate(), byK = Object.fromEntries(after.map(x => [x.k, x.free]));
    const rows = before.map(p => {
      const nv = byK[p.k] ?? p.free, up = nv - p.free;
      return `<div class="bal-row"><span>${fds(p.k)} – ${fds(p.end)}</span><span class="num muted">${money(p.free)}</span><span class="arrow">→</span><b class="num ${nv < 0 ? 'neg' : ''}">${money(nv)}</b>${Math.abs(up) >= 1 ? `<small class="${up > 0 ? 'up' : 'down'}">${up > 0 ? '+' : '−'}${money(Math.abs(up))}</small>` : '<small></small>'}</div>`;
    }).join('');
    const s0 = spread(before), s1 = spread(after);
    return `<div class="bal-head"><span>Quincena</span><span>Antes</span><span></span><span>Después</span><span></span></div>${rows || '<div class="empty">No hay quincenas en este mes.</div>'}
      ${before.length > 1 ? `<div class="bal-note">${s1 < s0 - 1 ? `✅ La diferencia entre quincenas baja de <b>${money(s0)}</b> a <b>${money(s1)}</b>.` : s1 > s0 + 1 ? `La diferencia entre quincenas sube de ${money(s0)} a ${money(s1)}.` : 'Las quincenas quedan casi igual que antes.'}</div>` : ''}`;
  };
  openSheet('Balancear pagos', `
    <div class="summary"><div class="m" style="margin-top:0">Reparte los pagos grandes entre la quincena en que vencen y la anterior, para que en cada quincena te quede algo parecido. Se vale para ${MONTHS_L[m - 1]} y los meses que siguen.</div></div>
    <div class="seg" style="margin-top:12px"><button type="button" data-mode="smart" class="${st.mode === 'smart' ? 'on' : ''}">Dejar lo libre parejo</button><button type="button" data-mode="equal" class="${st.mode === 'equal' ? 'on' : ''}">Partes iguales</button></div>
    <div class="sec"><span>¿Cuáles repartir?</span></div>
    <div class="group">${cands.length ? cands.map(i => `<label class="toggle"><input type="checkbox" data-flex="${i.id}" ${st.flex[i.id] ? 'checked' : ''}><span><b>${emo(i.category, i.sub)} ${esc(i.name)} · ${money(i.amount)}</b><small>${recText(i)}</small></span></label>`).join('')
      : '<div class="empty">No tienes pagos mensuales para repartir.</div>'}</div>
    <div class="sec"><span>Lo que te queda libre en ${MONTHS_L[m - 1]}</span></div>
    <div class="card bal" id="balPrev">${preview()}</div>
    <button type="button" class="btn primary block" data-sa="apply" style="margin-top:16px">Aplicar</button>
    <button type="button" class="btn block" data-sa="off">Quitar el balanceo (cada pago completo en su quincena)</button>`,
  {
    onMount(f, close) {
      const upd = () => { $('#balPrev', f).innerHTML = preview(); };
      f.addEventListener('change', e => { const id = e.target.dataset && e.target.dataset.flex; if (id) { st.flex[id] = e.target.checked; upd(); } });
      f.addEventListener('click', e => {
        const md = e.target.closest('[data-mode]');
        if (md) { st.mode = md.dataset.mode; f.querySelectorAll('[data-mode]').forEach(x => x.classList.toggle('on', x === md)); upd(); return; }
        const sa = e.target.closest('[data-sa]'); if (!sa) return;
        if (sa.dataset.sa === 'apply') {
          S.settings.balance = true; S.settings.mode = st.mode;
          S.items.forEach(i => { if (i.id in st.flex) i.flexible = st.flex[i.id]; });
          save(); close(); render(); toast('Pagos balanceados ⚖️');
        }
        if (sa.dataset.sa === 'off') { S.settings.balance = false; save(); close(); render(); toast('Balanceo apagado'); }
      });
    },
  });
}
const balanceBtn = () => `<button class="btn soft block bal-btn" data-act="balance">⚖️ Balancear mis pagos del mes</button>`;

function vMonth() {
  const { y, m } = monInit(), md = monthData(y, m);
  LINES = {};
  /* Solo las quincenas cuyo día de pago cae en este mes (así un pago no sale en dos meses). */
  const qs = PLAN.map((p, i) => ({ p, i })).filter(({ p }) => { const pd = payday(p) ?? p.start; return pd >= md.a && pd <= md.b; });
  const tsave = round2(qs.filter(({ p }) => p.start >= md.a).reduce((s2, { p }) => s2 + p.save, 0));
  const mLive = md.a <= today(), mInc = mLive ? md.gotIn : md.tin;
  const free = round2(mInc - md.tout - md.tg - tsave);
  return `
  ${appbar()}
  <div class="top"><div><p class="eyebrow">${hello()}</p><h1>Mi mes</h1></div></div>
  ${homeSeg()}
  ${monthNav()}
  <div class="card hero">
    <div class="lbl">Te queda en el mes</div>
    <div class="big num ${free < 0 ? 'neg' : 'pos'}">${money(free)}</div>
    <div class="stats four">
      <div class="stat"><span>${mLive ? 'Recibido' : 'Recibes'}</span><b class="num" style="color:var(--accent)">${money(mInc)}</b></div>
      <div class="stat"><span>Pagos</span><b class="num">${money(md.tout)}</b></div>
      <div class="stat"><span>Gastos</span><b class="num">${money(md.tg)}</b></div>
      <div class="stat"><span>Ahorro</span><b class="num">${money(tsave)}</b></div>
    </div>
    ${md.tin > 0 ? `<div class="recv" style="margin-top:12px">💵 Recibido <b class="num">${money(md.gotIn)}</b> de ${money(md.tin)}${md.gotIn >= md.tin - 0.004 ? ' ✓' : ` · falta recibir <b class="num">${money(round2(md.tin - md.gotIn))}</b>`}</div>` : ''}
    ${md.nOut ? `<div class="progress"><i style="width:${Math.min(100, Math.round(md.paidOut / (md.paidOut + md.dueOut || 1) * 100))}%"></i></div><div class="progress-l"><span>Pagado ${money(md.paidOut)}</span><span>Falta ${money(md.dueOut)}</span></div>` : ''}
  </div>
  ${balanceBtn()}
  ${qs.length ? `<div class="sec"><span>Quincenas de este mes</span></div><div class="list">${qs.map(({ p, i }) => `<button class="row" data-act="openP" data-i="${i}"><span class="emo">🗓️</span>
    <span class="grow"><div class="t">${payday(p) != null ? 'Pago: ' + fd(payday(p)) : 'Sin día de pago'}</div><div class="s">Cubre del ${fds(p.start)} al ${fds(p.end)} · recibes ${money(p.income)} · pagas ${money(p.out)}</div></span>
    <span class="a num ${p.free < 0 ? '' : 'in'}" style="${p.free < 0 ? 'color:var(--red)' : ''}">${money(p.free)}<small>libre</small></span></button>`).join('')}</div>` : ''}
  ${monthListsHtml(md, { gastosByCat: true })}`;
}
/* Día en que llega el ingreso principal de una quincena (o el primero que haya). */
const payday = p => { const l = p.lines.find(x => x.kind === 'in' && !x.skip && x.it.primary) || p.lines.find(x => x.kind === 'in' && !x.skip); return l ? l.due : null; };
const periodName = (i, cur) => i === cur ? 'Quincena actual' : i === cur + 1 ? 'Próxima quincena' : i < cur ? 'Quincena pasada' : `En ${i - cur} quincenas`;
/* Lo que se recibe, se paga y se guarda en una quincena, listo para mostrar. */
function periodBrief(p) {
  const ins = p.lines.filter(l => l.kind === 'in' && !l.skip && l.part > 0);
  const outs = p.lines.filter(l => l.kind === 'out' && !l.skip && l.part > 0);
  const row = (e, name, sub, amt, done, cls = '') => `<div class="mrow ${done ? 'done' : ''}"><span class="me">${e}</span><span class="grow"><b>${esc(name)}</b><small>${sub}</small></span><span class="num ${cls}">${amt}</span></div>`;
  const inHtml = ins.map(l => row(emo(l.it.category), l.it.name, (l.maybe && !isFull(l) ? '🎯 Si llega · ' : '') + fd(l.due), money(l.part, true), isFull(l), 'in').replace('class="mrow ', l.maybe && !isFull(l) ? 'class="mrow maybe ' : 'class="mrow ')).join('');
  const outHtml = outs.map(l => row(emo(l.it.category, l.it.sub), lineName(l),
    (l.split && !l.isDue ? `<span class="tag save">Apartar</span>` : l.split ? `<span class="tag pay">Pagar</span>` : '') + 'Vence ' + fds(l.due),
    isPartial(l) ? `${money(round2(l.part - markedAmt(l)))} <small>falta</small>` : money(l.part), isFull(l))).join('');
  const saveHtml = p.saves.map(l => row(l.goal.emoji || '🐷', l.goal.name, 'Meta de ahorro', money(l.part), l.goal.log.some(x => x.pk === l.pk))).join('');
  return { ins, outs, inHtml, outHtml, saveHtml };
}
function vUpcoming(cur) {
  const list = PLAN.slice(cur, cur + 6);
  const tot = list.reduce((a, p) => ({ inc: a.inc + p.income, out: a.out + p.out, save: a.save + p.save }), { inc: 0, out: 0, save: 0 });
  const cards = list.map((p, k) => {
    const i = cur + k, b = periodBrief(p);
    return `<div class="qcard card">
      <div class="qh"><div><b>${payday(p) != null ? 'Día de pago: ' + fd(payday(p)) : `Del ${fds(p.start)} al ${fds(p.end)}`}</b><small>${periodName(i, cur)} · cubre del ${fds(p.start)} al ${fds(p.end)}</small></div>
        <div class="qfree"><small>Te queda</small><b class="num ${p.free < 0 ? 'neg' : 'pos'}">${money(p.free)}</b></div></div>
      <div class="qsec"><span>💵 Recibes</span><b class="num in">${money(p.income)}</b></div>
      ${b.inHtml}
      <div class="qsec"><span>🧾 Tienes que pagar</span><b class="num">${money(p.out)}</b></div>
      ${b.outHtml || '<div class="mrow"><span class="grow" style="color:var(--muted)">Nada que pagar 🎉</span></div>'}
      ${b.saveHtml ? `<div class="qsec"><span>🐷 Guardar</span><b class="num">${money(p.save)}</b></div>${b.saveHtml}` : ''}
      ${p.extra > 0 ? `<div class="qsec"><span>🛒 Ya gastaste</span><b class="num">${money(p.extra)}</b></div>` : ''}
      <button class="btn soft block" data-act="openP" data-i="${i}">Ver esta quincena</button>
    </div>`;
  }).join('');
  return `
  ${appbar()}
  <div class="top"><div><p class="eyebrow">${hello()}</p><h1>Próximas quincenas</h1></div></div>
  ${homeSeg()}
  <div class="card hero" style="margin-top:12px">
    <div class="lbl">En las próximas ${list.length} quincenas</div>
    <div class="stats" style="margin-top:10px">
      <div class="stat"><span>Recibes</span><b class="num" style="color:var(--accent)">${money(tot.inc)}</b></div>
      <div class="stat"><span>Pagas</span><b class="num">${money(tot.out)}</b></div>
      <div class="stat"><span>${tot.save > 0 ? 'Ahorras' : 'Te queda'}</span><b class="num">${money(tot.save > 0 ? tot.save : tot.inc - tot.out)}</b></div>
    </div>
  </div>
  <div class="qlist">${cards}</div>`;
}
/* Resumen que sale al abrir la app (una vez por quincena) o con el botón “Resumen”. */
function briefSheet(i) {
  const cur = currentIndex(), p = PLAN[i]; if (!p) return;
  const b = periodBrief(p), n = firstName();
  const firstPay = b.ins[0];
  openSheet(periodName(i, cur), `
    <div class="brief-hero">
      <div class="bh-hi">${i === cur ? (n ? `¡Hola, ${esc(n)}! ` : '¡Hola! ') + 'Así va tu quincena' : 'Así viene esta quincena'}</div>
      <div class="bh-range">${cap(fd(p.start))} – ${fd(p.end)}</div>
      <div class="bh-grid">
        <div><small>Recibes</small><b class="num" style="color:var(--accent)">${money(p.income)}</b></div>
        <div><small>Pagas</small><b class="num">${money(p.out)}</b></div>
        ${p.save > 0 ? `<div><small>Guardas</small><b class="num">${money(p.save)}</b></div>` : ''}
        <div><small>Te queda</small><b class="num ${p.free < 0 ? 'neg' : ''}">${money(p.free)}</b></div>
      </div>
      ${firstPay ? `<div class="bh-note">💵 Te pagan ${money(firstPay.part)} el ${fd(firstPay.due)}.</div>` : ''}
    </div>
    <div class="sec"><span>Tienes que pagar</span><span class="num">${money(p.out)}</span></div>
    <div class="mlist card">${b.outHtml || '<div class="mrow"><span class="grow" style="color:var(--muted)">Nada que pagar esta quincena 🎉</span></div>'}</div>
    ${b.saveHtml ? `<div class="sec"><span>Para tus metas</span><span class="num">${money(p.save)}</span></div><div class="mlist card">${b.saveHtml}</div>` : ''}
    ${b.ins.length > 1 ? `<div class="sec"><span>Recibes</span><span class="num">${money(p.income)}</span></div><div class="mlist card">${b.inHtml}</div>` : ''}
    <button type="button" class="btn primary block" data-close style="margin-top:16px">Entendido</button>
    <button type="button" class="btn block" data-sa="next">Ver las próximas quincenas</button>`,
  {
    onMount(f, close) {
      f.addEventListener('click', e => { if (e.target.closest('[data-sa="next"]')) { close(); navPush(); HMODE = 'next'; VIEW = 'home'; render(); window.scrollTo(0, 0); } });
    },
  });
}
function maybeBrief() {
  if (needsAuth() || needsOnboarding() || document.querySelector('.sheet-wrap') || !S.items.some(i => i.kind === 'out')) return;
  const cur = currentIndex(), p = PLAN[cur]; if (!p) return;
  const k = fromDay(p.start);
  if (S.settings.briefSeen === k) return;
  S.settings.briefSeen = k; save(false);
  briefSheet(cur);
}

/* Pagos: dos fichas grandes (Ingresos y Pagos); dentro de Pagos, una ficha pequeña por categoría. */
const OPEN_CATS = new Set();
const CAT_COLOR = { Casa: '#0e9a6e', Comida: '#e0912b', Transporte: '#2f6fde', 'Créditos': '#cf3434', Suscripciones: '#8b5cf6', Seguros: '#0891b2', Salud: '#db2777',
  'Educación': '#65a30d', Familia: '#f59e0b', Personal: '#a16207', Salidas: '#ec4899', 'Envíos de dinero': '#14b8a6', Otros: '#6b7280' };
function vPlan() {
  const t = today();
  const next = it => occurrences(it, t, t + 800)[0];
  const ins = S.items.filter(i => i.kind === 'in');
  const rec = S.items.filter(i => i.kind === 'out' && i.rec.type !== 'once');
  const once = S.items.filter(i => i.kind === 'out' && i.rec.type === 'once').sort((a, b) => a.rec.date.localeCompare(b.rec.date));
  const onceNext = once.filter(i => toDay(i.rec.date) >= t), oncePast = once.filter(i => toDay(i.rec.date) < t);
  const monthly = list => list.filter(i => next(i) != null).reduce((s, i) => s + i.amount * PER_MONTH[i.rec.type], 0);
  const mi = monthly(ins.filter(i => !i.maybe)), mo = monthly(rec);
  const row = it => {
    const n = next(it);
    return `<button class="row" data-act="editItem" data-id="${it.id}"><span class="emo">${emo(it.category, it.sub)}</span>
      <span class="grow"><div class="t">${esc(it.name)}${it.primary ? ' <span class="tag ok">Quincena</span>' : ''}${isPaused(it) ? ` <span class="tag">⏸️ ${pauseText(it)}</span>` : it.maybe ? ' <span class="tag maybe">🎯 Si llega</span>' : it.kind === 'out' && it.flexible && S.settings.balance ? ' <span class="tag save">Divisible</span>' : ''}</div>
      <div class="s">${it.sub ? esc(it.sub) + ' · ' : ''}${recText(it)}${n != null && it.rec.type !== 'once' ? ' · próximo ' + fds(n) : ''}${n == null && it.rec.type !== 'once' && !isPaused(it) ? ' · terminado' : ''}</div></span>
      <span class="a num ${it.kind === 'in' ? 'in' : ''}">${money(it.amount, it.kind === 'in')}</span></button>`;
  };
  const sortByNext = (a, b) => (next(a) ?? 1e9) - (next(b) ?? 1e9);
  const groups = CAT_OUT.map(([c, e]) => ({ c, e, list: rec.filter(i => (SUBS[i.category] ? i.category : 'Otros') === c) }))
    .filter(g => g.list.length).map(g => ({ ...g, mo: monthly(g.list) })).sort((p, q) => q.mo - p.mo);
  const sub = (key, e, name, count, right, body, color) => `<details class="subcard" data-cat="${esc(key)}" ${OPEN_CATS.has(key) ? 'open' : ''}>
    <summary><span class="sc-dot" style="background:${color || 'var(--faint)'}"></span><span class="emo">${e}</span>
      <span class="grow"><b>${esc(name)}</b><small>${count}</small></span><span class="sc-r num">${right}</span><span class="sc-chev">${chev('r')}</span></summary>
    <div class="sc-body">${body}</div></details>`;
  const bar = mo > 0 ? `<div class="catbar">${groups.map(g => `<i style="width:${g.mo / mo * 100}%;background:${CAT_COLOR[g.c] || '#888'}" title="${esc(g.c)}"></i>`).join('')}</div>
    <div class="catlegend">${groups.slice(0, 6).map(g => `<span><i style="background:${CAT_COLOR[g.c] || '#888'}"></i>${esc(g.c)} ${Math.round(g.mo / mo * 100)}%</span>`).join('')}</div>` : '';
  const n = (k, one, many) => `${k} ${k === 1 ? one : many}`;
  return `
  ${appbar()}
  <div class="top"><h1>Pagos</h1></div>
  <div class="card hero">
    <div class="lbl">Promedio al mes</div>
    <div class="stats" style="grid-template-columns:1fr 1fr 1fr;margin-top:8px">
      <div class="stat"><span>Entra</span><b class="num" style="color:var(--accent)">${money(mi)}</b></div>
      <div class="stat"><span>Fijo sale</span><b class="num">${money(mo)}</b></div>
      <div class="stat"><span>Queda</span><b class="num" style="color:${mi - mo < 0 ? 'var(--red)' : 'var(--accent)'}">${money(mi - mo)}</b></div>
    </div>
  </div>
  ${balanceBtn()}

  <section class="bigcard in">
    <div class="bc-head"><span class="bc-ico">💵</span><span class="bc-title"><b>Ingresos</b><small>${n(ins.length, 'ingreso', 'ingresos')}</small></span>
      <span class="bc-total"><b class="num">${money(mi)}</b><small>al mes</small></span></div>
    <div class="bc-body"><div class="list flat">${ins.length ? ins.sort(sortByNext).map(row).join('') : `<div class="empty">Sin ingresos</div>`}
      <button class="row" data-act="newItem" data-kind="in"><span class="emo">＋</span><span class="grow"><div class="t" style="color:var(--accent)">Agregar ingreso</div></span></button></div></div>
  </section>

  <section class="bigcard out">
    <div class="bc-head"><span class="bc-ico">🧾</span><span class="bc-title"><b>Pagos</b><small>${n(rec.length + onceNext.length, 'pago', 'pagos')} · ${n(groups.length, 'categoría', 'categorías')}</small></span>
      <span class="bc-total"><b class="num">${money(mo)}</b><small>al mes</small></span></div>
    <div class="bc-body">
      ${bar}
      ${groups.map(g => sub(g.c, g.e, g.c, n(g.list.length, 'pago', 'pagos'), `${money(g.mo)}<small>al mes</small>`,
        `<div class="list flat">${g.list.sort(sortByNext).map(row).join('')}
          <button class="row" data-act="newPreset" data-cat="${esc(g.c)}" data-sub=""><span class="emo">＋</span><span class="grow"><div class="t" style="color:var(--accent)">Agregar en ${esc(g.c)}</div></span></button></div>`, CAT_COLOR[g.c])).join('')
        || `<div class="empty">Renta, luz, teléfono, carro, créditos, suscripciones…</div>`}
      ${sub('__once', '📌', 'De una sola vez', onceNext.length ? n(onceNext.length, 'pendiente', 'pendientes') : 'Ninguno pendiente', onceNext.length ? money(onceNext.reduce((s2, i) => s2 + i.amount, 0)) : '',
        `<div class="list flat">${onceNext.map(row).join('')}
          <button class="row" data-act="newItem" data-kind="out" data-once="1"><span class="emo">＋</span><span class="grow"><div class="t" style="color:var(--accent)">Agregar pago único</div></span></button></div>`)}
      ${oncePast.length ? sub('__past', '🗂️', 'Únicos ya pasados', n(oncePast.length, 'pago', 'pagos'), '', `<div class="list flat">${oncePast.slice(-20).reverse().map(row).join('')}</div>`) : ''}
      <button class="btn soft block" data-act="newItem" data-kind="out" style="margin-top:10px">＋ Agregar pago que se repite</button>
    </div>
  </section>`;
}

function cardInfo(a) {
  const owe = Math.max(0, -balance(a.id)), lim = +a.limit || 0;
  return { owe, lim, avail: lim ? round2(lim - owe) : null, pct: lim ? Math.min(100, Math.round(owe / lim * 100)) : 0 };
}
function vAccounts() {
  const cash = S.accounts.filter(a => a.type !== 'tarjeta'), cards = S.accounts.filter(a => a.type === 'tarjeta');
  const have = round2(cash.reduce((s, a) => s + balance(a.id), 0)), owe = round2(cards.reduce((s, a) => s + cardInfo(a).owe, 0));
  const accRow = a => { const b = balance(a.id); return `<button class="row" data-act="account" data-id="${a.id}"><span class="emo">${accEmo(a.type)}</span>
      <span class="grow"><div class="t">${esc(a.name)}</div><div class="s">${a.needsBalance ? '<span class="tag pay">Pon tu saldo</span>' : ''}${(ACC_TYPES.find(x => x[0] === a.type) || ACC_TYPES[4])[1]}</div></span>
      <span class="a num" style="${b < 0 ? 'color:var(--red)' : ''}">${money(b)}</span></button>`; };
  const cardRow = a => { const c = cardInfo(a); return `<button class="row" data-act="account" data-id="${a.id}"><span class="emo">💳</span>
      <span class="grow"><div class="t">${esc(a.name)}</div><div class="s">${a.needsBalance ? '<span class="tag pay">Pon tu deuda</span>' : ''}${c.lim ? `Disponible ${money(c.avail)} de ${money(c.lim)}` : 'Tarjeta de crédito'}${a.payDay ? ` · paga el ${a.payDay}` : ''}</div>
      ${c.lim ? `<div class="hbar card-bar"><i style="width:${c.pct}%"></i></div>` : ''}</span>
      <span class="a num" style="${c.owe > 0 ? 'color:var(--red)' : ''}">${c.owe > 0 ? money(c.owe) : money(0)}<small>${c.owe > 0 ? 'debes' : 'al día'}</small></span></button>`; };
  return `
  ${appbar()}
  <div class="top"><h1>Cuentas</h1></div>
  <div class="card hero"><div class="lbl">Tienes</div><div class="big num ${have < 0 ? 'neg' : ''}" style="margin-bottom:${cards.length ? 12 : 0}px">${money(have)}</div>
    ${cards.length ? `<div class="stats" style="grid-template-columns:1fr 1fr"><div class="stat"><span>Debes en tarjetas</span><b class="num" style="color:${owe > 0 ? 'var(--red)' : 'inherit'}">${money(owe)}</b></div><div class="stat"><span>Te queda neto</span><b class="num">${money(have - owe)}</b></div></div>` : ''}</div>
  <div class="sec"><span>Bancos y efectivo</span></div>
  <div class="list">
    ${cash.map(accRow).join('')}
    <button class="row" data-act="newAccount"><span class="emo">＋</span><span class="grow"><div class="t" style="color:var(--accent)">Agregar cuenta</div></span></button>
  </div>
  <div class="sec"><span>Tarjetas de crédito</span>${cards.length ? `<span class="num">Debes ${money(owe)}</span>` : ''}</div>
  <div class="list">
    ${cards.map(cardRow).join('')}
    <button class="row" data-act="newCard"><span class="emo">＋</span><span class="grow"><div class="t" style="color:var(--accent)">Agregar tarjeta de crédito</div><div class="s">Lo que compras con ella sube la deuda; al pagarla, baja</div></span></button>
  </div>
  ${S.accounts.length > 1 ? `<button class="btn block" data-act="transfer">⇄ Pasar dinero entre cuentas</button>` : ''}
  <p class="hint">El saldo cambia cuando marcas un pago o ingreso como hecho, o cuando registras un gasto. Si no cuadra con el banco, entra a la cuenta y usa “Ajustar saldo”.</p>
  <div class="sec"><span>Últimos movimientos</span></div>
  <div class="list">${txRows(S.tx.slice().sort((a, b) => b.date.localeCompare(a.date) || 0).slice(0, 25), true)}</div>`;
}
function txRows(list, showAcc) {
  if (!list.length) return `<div class="empty">Sin movimientos todavía</div>`;
  const label = { ingreso: 'Ingreso', pago: 'Pago', gasto: 'Gasto', ajuste: 'Ajuste de saldo', transfer: 'Transferencia', ahorro: 'Ahorro' };
  return list.map(t => `<button class="row" data-act="tx" data-id="${t.id}"><span class="emo">${t.kind === 'gasto' ? emo(t.category, t.sub) : t.goalId ? '🐷' : t.kind === 'ajuste' ? '✏️' : t.kind === 'transfer' ? '⇄' : t.amount > 0 ? '💵' : '🧾'}</span>
    <span class="grow"><div class="t">${esc(t.note || label[t.kind])}</div><div class="s">${fd(toDay(t.date))} · ${label[t.kind] || ''}${showAcc ? ' · ' + esc(accName(t.accountId)) : ''}</div></span>
    <span class="a num ${t.amount > 0 ? 'in' : ''}">${money(t.amount, true)}</span></button>`).join('');
}

function vSettings() {
  const st = S.settings, lb = st.lastBackup;
  return `
  ${appbar()}
  <div class="top"><h1>Ajustes</h1></div>
  <div class="sec"><span>Mi perfil</span></div>
  <div class="list"><button class="row" data-act="profile"><span class="avatar lg">${avatarInner()}</span>
    <span class="grow"><div class="t">${displayName() ? esc(displayName()) : 'Ponle tu nombre'}</div><div class="s">Toca para cambiar tu nombre, tu emoji o tu PIN</div></span>${chev('r')}</button></div>
  <div class="sec"><span>Balancear quincenas</span></div>
  <div class="group">
    <label class="toggle"><input type="checkbox" data-set="balance" ${st.balance ? 'checked' : ''}><span><b>Balancear pagos</b><small>Los pagos marcados como “divisibles” (por ejemplo la renta) se reparten entre la quincena donde vencen y las anteriores, para que siempre quede algo libre.</small></span></label>
    <label class="field"><span>Cómo repartir</span><select data-set="mode">
      <option value="smart" ${st.mode === 'smart' ? 'selected' : ''}>Dejar lo libre parejo</option>
      <option value="equal" ${st.mode === 'equal' ? 'selected' : ''}>Partes iguales</option></select></label>
    <label class="field"><span>Dividir hasta en</span><select data-set="split">
      ${[2, 3, 4].map(n => `<option value="${n}" ${st.split == n ? 'selected' : ''}>${n} quincenas</option>`).join('')}</select></label>
  </div>
  <p class="hint">“Dejar lo libre parejo” pone más del pago en la quincena que tiene más plata disponible. “Partes iguales” lo divide en partes del mismo valor.</p>

  <div class="sec"><span>Ingresos extra (bonos, cheques)</span></div>
  <div class="group">
    <label class="field"><span>Cuentan en</span><select data-set="extraNext">
      <option value="next" ${st.extraNext !== false ? 'selected' : ''}>La quincena siguiente</option>
      <option value="same" ${st.extraNext === false ? 'selected' : ''}>La quincena en que llegan</option></select></label>
  </div>
  <p class="hint">Para lo que llega entre dos días de pago. Tu sueldo principal siempre abre su propia quincena, y en Mi mes todo cuenta por la fecha en que llega.</p>

  <div class="sec"><span>General</span></div>
  <div class="group">
    <label class="field"><span>Moneda</span><select data-set="currency">
      ${Object.keys(CURRENCIES).map(c => `<option value="${c}" ${st.currency === c ? 'selected' : ''}>${c} · ${CUR_NAME[c]}</option>`).join('')}</select></label>
  </div>

  <div class="sec"><span>Respaldo</span></div>
  <div class="group" style="padding:14px">
    <div style="font-size:15px">${SESSION ? `Tus datos se guardan <b>en la nube</b> con tu usuario <b>${esc(SESSION.user)}</b> y en este celular. Si quieres, también puedes guardar una copia aparte.`
      : 'Los datos se guardan <b>solo en este celular</b>. Si borras la app o el historial de Safari se pierden, así que exporta una copia de vez en cuando (a Archivos, iCloud Drive, correo…).'}</div>
    <div class="hint" style="margin:8px 0 0">${lb ? 'Último respaldo: ' + fd(toDay(lb)) : 'Todavía no has hecho respaldo.'}</div>
    <div class="btn-row"><button class="btn soft" data-act="export">Exportar</button><button class="btn" data-act="import">Importar</button></div>
  </div>

  <div class="sec"><span>Instalar en el iPhone</span></div>
  <div class="group" style="padding:14px 14px 10px">
    <ol class="steps"><li>Abre esta página en <b>Safari</b>.</li><li>Toca el botón <b>Compartir</b> (cuadro con flecha).</li><li>Elige <b>Agregar a pantalla de inicio</b>.</li><li>Ábrela siempre desde ese ícono: funciona sin internet.</li></ol>
  </div>

  <div class="sec"><span>Borrar</span></div>
  <button class="btn danger block" data-act="wipe">Borrar todos los datos</button>
  <p class="foot">Mis Cuentas ${VERSION}${SESSION ? ' · Usuario ' + esc(SESSION.user) : ' · Solo en este celular'} · Sin anuncios.</p>`;
}

/* ---------- entrar: usuario + PIN, o invitación ya configurada ---------- */
const AUTH = { mode: 'login', force: false, migrate: false, busy: false, err: '', user: '' };
let INVITE = null;
const localOnly = () => localStorage.getItem(LOCAL_FLAG) === '1' || localStorage.getItem(KEY) != null;
const needsAuth = () => HAS_CLOUD && !SESSION && (AUTH.force || AUTH.migrate || !localOnly());
function authMsg(e) {
  const m = String((e && e.message) || '');
  if (/EMAIL_EXISTS/.test(m)) return 'Ese usuario ya existe. Elige otro, o entra con tu PIN.';
  if (/INVALID_LOGIN_CREDENTIALS|INVALID_PASSWORD|EMAIL_NOT_FOUND|INVALID_EMAIL/.test(m)) return 'Usuario o PIN incorrecto.';
  if (/TOO_MANY_ATTEMPTS/.test(m)) return 'Demasiados intentos. Espera unos minutos y vuelve a intentar.';
  if (/WEAK_PASSWORD/.test(m)) return 'El PIN debe tener 4 números.';
  if (/OPERATION_NOT_ALLOWED|CONFIGURATION_NOT_FOUND/.test(m)) return 'Falta activar “Correo y contraseña” en Firebase.';
  if (e instanceof TypeError || /fetch|network|load failed/i.test(m)) return 'Sin conexión: necesitas internet para entrar.';
  return 'No se pudo (' + m + ').';
}
const pinInput = (name, ac, ph = '4 números') => `<input name="${name}" type="password" inputmode="numeric" pattern="[0-9]*" maxlength="4" autocomplete="${ac}" placeholder="${ph}">`;
function vAuth() {
  if (INVITE && INVITE.loading) return `<div class="welcome" style="padding-top:80px"><div class="logo-wrap"><img class="logo" src="icons/icon.svg" alt=""></div><h1>Mis Cuentas</h1><p>Abriendo tu invitación…</p></div>`;
  const inv = INVITE && INVITE.data ? INVITE : null;
  const signup = AUTH.mode === 'signup' || (!!inv && AUTH.mode !== 'login');
  const note = INVITE && INVITE.patch ? 'Te mandaron cambios para tus cuentas. Entra con tu usuario y tu PIN para verlos y aplicarlos.'
    : INVITE && INVITE.claimed ? 'Este link ya se usó. Entra con tu usuario y tu PIN.'
    : INVITE && INVITE.missing ? 'No encontré esa invitación. Revisa que el link esté completo.' : '';
  const intro = inv ? (signup ? 'Tus cuentas ya están listas. Elige un usuario y un PIN de 4 números: con ellos entras desde cualquier celular.' : 'Entra con tu usuario y tu PIN, y te cargo las cuentas de la invitación.')
    : AUTH.migrate ? 'Crea tu usuario y lo que tienes en este celular se guarda en la nube.'
    : signup ? 'Crea tu usuario y un PIN de 4 números para entrar desde cualquier celular.' : 'Entra con tu usuario y tu PIN.';
  return `
  <div class="welcome"><div class="logo-wrap"><img class="logo" src="icons/icon.svg" alt=""></div>
    <h1>${inv && inv.name ? `¡Hola, ${esc(inv.name)}!` : 'Mis Cuentas'}</h1><p>${intro}</p></div>
  ${note ? `<div class="note warn"><span>ℹ️</span><span>${note}</span></div>` : ''}
  <form id="auth" autocomplete="on" novalidate>
    <div class="group" style="margin-top:18px">
      <label class="field"><span>Usuario</span><input name="user" autocapitalize="none" autocorrect="off" spellcheck="false" autocomplete="username" value="${esc(AUTH.user || (inv ? normUser(String(inv.name).split(' ')[0]) : ''))}" placeholder="tu nombre"></label>
      <label class="field"><span>PIN</span>${pinInput('pin', signup ? 'new-password' : 'current-password')}</label>
      ${signup ? `<label class="field"><span>Repite el PIN</span>${pinInput('pin2', 'new-password')}</label>` : ''}
    </div>
    ${AUTH.err ? `<p class="hint" style="color:var(--red);font-weight:600">${esc(AUTH.err)}</p>` : ''}
    <button class="btn primary block" type="submit" ${AUTH.busy ? 'disabled' : ''} style="margin-top:16px">${AUTH.busy ? 'Un momento…' : signup ? 'Crear mi usuario' : 'Entrar'}</button>
    <button class="btn block" type="button" data-act="authMode" data-m="${signup ? 'login' : 'signup'}">${signup ? 'Ya tengo usuario: entrar' : inv ? 'Crear mi usuario' : 'Crear un usuario nuevo'}</button>
    ${AUTH.migrate ? `<button class="link" type="button" data-act="authCancel" style="display:block;margin:14px auto 0">Cancelar</button>`
      : inv ? '' : `<button class="link" type="button" data-act="useLocal" style="display:block;margin:14px auto 0">Usar sin usuario (solo en este celular)</button>`}
  </form>
  <p class="hint" style="text-align:center;margin-top:18px">Anota tu PIN en un lugar seguro: si se te olvida, no se puede recuperar desde la app.</p>`;
}
async function doAuth(f) {
  const raw = fv(f, 'user').trim(), user = normUser(raw), pin = fv(f, 'pin');
  const inv = INVITE && INVITE.data ? INVITE : null, signup = AUTH.mode === 'signup' || (!!inv && AUTH.mode !== 'login');
  AUTH.user = raw;
  const fail = m => { AUTH.err = m; AUTH.busy = false; render(); };
  if (user.length < 3) return fail('El usuario necesita al menos 3 letras o números (sin espacios).');
  if (!PIN_RE.test(pin)) return fail('El PIN debe tener exactamente 4 números.');
  if (signup && pin !== fv(f, 'pin2')) return fail('Los dos PIN no son iguales.');
  AUTH.busy = true; AUTH.err = ''; render();
  const prev = S;
  try {
    const j = await authCall(signup ? 'signUp' : 'signInWithPassword', { email: user + '@' + USER_DOMAIN, password: pinPass(user, pin), returnSecureToken: true });
    setSession(user, j);
    if (signup) {
      S = inv ? normalize(JSON.parse(inv.data)) : AUTH.migrate ? prev : clone(DEFAULT);
      if (inv) S.settings.onboarded = true;
      if (!S.profile.name) S.profile.name = raw;
      S.updatedAt = Date.now(); saveLocal();
      await push().catch(syncErr);
      if (inv) await fsSet('invitaciones/' + inv.code, { name: inv.name || '', claimedBy: SESSION.uid }).catch(() => {});
      if (AUTH.migrate) { localStorage.removeItem(KEY); localStorage.removeItem(LOCAL_FLAG); }
    } else {
      S = load();
      await pull();
      if (inv && (!S.items.length || confirm(`Ya tenías cuentas en este usuario. ¿Reemplazarlas por las de la invitación de ${inv.name || 'tu invitación'}?`))) {
        const keepName = S.profile.name, keepEmo = S.profile.emoji;
        S = normalize(JSON.parse(inv.data)); S.settings.onboarded = true;
        if (!S.profile.name) S.profile.name = keepName || raw;
        if (!S.profile.emoji && keepEmo) S.profile.emoji = keepEmo;
        S.updatedAt = Date.now(); saveLocal();
        await push().catch(syncErr);
        await fsSet('invitaciones/' + inv.code, { name: inv.name || '', claimedBy: SESSION.uid }).catch(() => {});
      }
    }
    const welcome = signup ? `¡Listo, ${esc(user)}! Tu usuario quedó creado` : `¡Hola de nuevo!`;
    const pending = INVITE && INVITE.patch ? INVITE : null;
    if (pending) setTimeout(() => patchSheet(pending), 700);
    Object.assign(AUTH, { mode: 'login', force: false, migrate: false, busy: false, err: '', user: '' });
    INVITE = null;
    if (location.search) history.replaceState(null, '', location.pathname);
    resetUndo(); navReset(); SEL = null; VIEW = 'start'; ANIM_T0 = Date.now(); render(); window.scrollTo(0, 0); toast(welcome);
  } catch (e) { fail(authMsg(e)); }
}
async function loadInvite(code) {
  INVITE = { code, loading: true }; render();
  try {
    const d = await fsGet('invitaciones/' + code, false);
    const P = d && !d.claimedBy ? asPatch(d.data) : null;
    INVITE = !d ? { code, missing: true } : d.claimedBy ? { code, claimed: true } : P ? { code, name: d.name || '', patch: P } : { code, name: d.name || '', data: d.data };
  } catch (e) { INVITE = { code, error: true }; AUTH.err = 'Sin conexión: abre el link cuando tengas internet.'; }
  AUTH.mode = INVITE.data ? 'signup' : 'login';
  render();
}
/* ---------- links de cambios: Claude prepara cambios y la persona los aplica desde su usuario ---------- */
const nameKey = x => String(x ?? '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().trim();
function asPatch(str) { try { const o = JSON.parse(str); return o && Array.isArray(o.ops) ? o : null; } catch (e) { return null; } }
const byName = (list, n) => list.find(x => nameKey(x.name) === nameKey(n));
const accIdByName = n => { const a = n && byName(S.accounts, n); return a ? a.id : null; };
function opText(o) {
  const s0 = o.set || {}, it = o.op === 'item' ? byName(S.items, o.name) : null;
  const what = s0.kind === 'in' || (it && it.kind === 'in') ? 'ingreso' : 'pago';
  const recOf = r => recText({ rec: r });
  if (o.op === 'item' && !it) return `➕ Agregar ${what} <b>${esc(o.name)}</b>: ${money(s0.amount || 0)}${s0.rec ? ', ' + recOf(s0.rec).toLowerCase() : ''}`;
  if (o.op === 'item') {
    const ch = [];
    if (s0.name && s0.name !== it.name) ch.push(`nombre → ${esc(s0.name)}`);
    if (s0.amount != null && s0.amount !== it.amount) ch.push(`monto ${money(it.amount)} → <b>${money(s0.amount)}</b>`);
    if (s0.rec) ch.push(`fecha: ${recOf(it.rec).toLowerCase()} → <b>${recOf(s0.rec).toLowerCase()}</b>`);
    if (s0.category && (s0.category !== it.category || (s0.sub || '') !== (it.sub || ''))) ch.push(`categoría → ${esc(catLabel(s0.category, s0.sub))}`);
    if (s0.flexible != null && s0.flexible !== it.flexible) ch.push(s0.flexible ? 'se divide entre quincenas' : 'ya no se divide');
    if (s0.accountName) ch.push(`cuenta → ${esc(s0.accountName)}`);
    if (s0.notes != null) ch.push('nota');
    return `✏️ Cambiar <b>${esc(it.name)}</b>: ${ch.join(', ') || 'sin cambios'}`;
  }
  if (o.op === 'removeItem') return byName(S.items, o.name) ? `🗑️ Quitar <b>${esc(o.name)}</b>` : `🗑️ Quitar ${esc(o.name)} (no lo tienes: no pasa nada)`;
  if (o.op === 'account') return byName(S.accounts, o.name) ? `✏️ Cambiar la cuenta <b>${esc(o.name)}</b>` : `➕ Agregar ${s0.type === 'tarjeta' ? 'la tarjeta' : 'la cuenta'} <b>${esc(o.name)}</b>`;
  if (o.op === 'goal') return byName(S.goals, o.name) ? `✏️ Cambiar la meta <b>${esc(o.name)}</b>` : `➕ Nueva meta <b>${esc(o.name)}</b>: ${money(s0.target || 0)} para el ${s0.date ? fd(toDay(s0.date)) : '—'}`;
  if (o.op === 'unmark') { const it2 = byName(S.items, o.name), n2 = it2 ? doneFor(it2, o.date) : []; const amt = n2.reduce((s2, x) => s2 + Math.abs(x.tx ? x.tx.amount : 0), 0);
    return n2.length ? `↩️ Quitar la marca de <b>${esc(o.name)}</b> del ${fd(toDay(o.date))}${amt ? ` (te devuelve ${money(amt)} al saldo)` : ''}` : `↩️ ${esc(o.name)} del ${fd(toDay(o.date))} no estaba marcado (no pasa nada)`; }
  if (o.op === 'moveMark') { const it2 = byName(S.items, o.name), n2 = it2 ? doneFor(it2, o.from) : [];
    return n2.length ? `🔁 Lo que ya marcaste de <b>${esc(o.name)}</b> del ${fd(toDay(o.from))} pasa al del ${fd(toDay(o.to))}` : ''; }
  if (o.op === 'prepaid') return `✅ Marcar <b>${esc(o.name)}</b> del ${fd(toDay(o.date))} como <b>ya estaba pagado</b> (sin descontar)`;
  if (o.op === 'settings') return '⚙️ Cambiar ajustes';
  if (o.op === 'profile') return `👤 Cambiar tu perfil${s0.name ? ': ' + esc(s0.name) : ''}${s0.emoji ? ' ' + esc(s0.emoji) : ''}`;
  return '';
}
/* Marcas (y sus movimientos) de un pago en una fecha. */
function doneFor(it, date) {
  const pre = it.id + '|' + date + '@';
  return Object.keys(S.done).filter(k => k.startsWith(pre)).map(pk => ({ pk, tx: S.tx.find(t => t.id === S.done[pk]) }));
}
function applyOps(P) {
  const defAcc = () => (S.accounts.find(a => a.type !== 'tarjeta') || S.accounts[0] || {}).id || null;
  for (const o of P.ops) {
    const s0 = { ...(o.set || {}) };
    if ('accountName' in s0) { s0.accountId = accIdByName(s0.accountName); delete s0.accountName; }
    if (o.op === 'item') {
      const it = byName(S.items, o.name);
      if (it) Object.assign(it, s0);
      else S.items.push({ id: uid(), createdAt: new Date().toISOString(), kind: 'out', name: o.name, amount: 0, category: 'Otros', sub: '', accountId: defAcc(), flexible: false, primary: false, notes: '',
        rec: { type: 'monthly', date: fromDay(today()), day: parts(today()).d, days: null, end: null, count: null }, ...s0 });
    } else if (o.op === 'removeItem') {
      const it = byName(S.items, o.name); if (!it) continue;
      S.items = S.items.filter(x => x !== it);
      for (const k of Object.keys(S.ov)) if (k.startsWith(it.id + '|')) delete S.ov[k];
      for (const k of Object.keys(S.done)) if (k.startsWith(it.id + '|')) delete S.done[k];
    } else if (o.op === 'account') {
      const a = byName(S.accounts, o.name);
      if (a) Object.assign(a, s0); else S.accounts.push({ id: uid(), name: o.name, type: 'banco', initial: 0, needsBalance: !('initial' in s0), ...s0 });
    } else if (o.op === 'goal') {
      const g = byName(S.goals, o.name);
      if (g) Object.assign(g, s0); else S.goals.push({ id: uid(), createdAt: new Date().toISOString(), name: o.name, emoji: '🐷', target: 0, date: fromDay(today() + 180), saved0: 0, fromId: defAcc(), toId: null, log: [], ...s0 });
    } else if (o.op === 'unmark') {
      const it = byName(S.items, o.name); if (!it) continue;
      for (const x of doneFor(it, o.date)) { delete S.done[x.pk]; if (x.tx) S.tx = S.tx.filter(t => t.id !== x.tx.id); }
    } else if (o.op === 'moveMark') {
      const it = byName(S.items, o.name); if (!it) continue;
      for (const x of doneFor(it, o.from)) {
        const npk = it.id + '|' + o.to + x.pk.slice(x.pk.indexOf('@'));
        S.done[npk] = S.done[x.pk]; delete S.done[x.pk];
        if (x.tx) x.tx.ref = npk;
      }
    } else if (o.op === 'prepaid') {
      const it = byName(S.items, o.name); if (!it) continue;
      const key = it.id + '|' + o.date;
      S.ov[key] = { ...(S.ov[key] || {}), prepaid: true };
    } else if (o.op === 'settings') Object.assign(S.settings, s0);
    else if (o.op === 'profile') Object.assign(S.profile, s0);
  }
  S.items.forEach(fixCat);
  if (!S.items.some(i => i.primary)) { const inc = S.items.find(i => i.kind === 'in' && !['once', 'yearly', 'bimonthly'].includes(i.rec.type)); if (inc) inc.primary = true; }
  if (!S.settings.planStart) alignPlanStart();
  S.settings.onboarded = true;
}
function patchSheet(inv) {
  const P = inv.patch, other = P.para && SESSION && normUser(P.para) !== SESSION.user;
  openSheet('Cambios para tus cuentas', `
    <div class="summary"><div class="m" style="margin-top:0">${P.nota ? esc(P.nota) + '<br>' : ''}Solo cambia esto. Tus gastos, movimientos y lo que ya marcaste quedan igual.</div></div>
    ${other ? `<div class="note warn"><span>⚠️</span><span>Estos cambios eran para <b>${esc(P.para)}</b> y tú entraste como <b>${esc(SESSION.user)}</b>.</span></div>` : ''}
    <div class="list ops">${P.ops.map(opText).filter(Boolean).map(t => `<div class="row"><span class="grow">${t}</span></div>`).join('')}</div>
    <button type="button" class="btn primary block" data-sa="apply" style="margin-top:16px">Aplicar ${P.ops.length === 1 ? 'el cambio' : `los ${P.ops.length} cambios`}</button>
    <button type="button" class="btn block" data-close>Ahora no</button>`,
  {
    onMount(f, close) {
      f.addEventListener('click', async e => {
        if (!e.target.closest('[data-sa="apply"]')) return;
        applyOps(P); save(); close(); render(); toast('Cambios aplicados ✅');
        if (SESSION) await fsSet('invitaciones/' + inv.code, { name: inv.name || '', claimedBy: SESSION.uid }).catch(() => {});
      });
    },
  });
}
/* Link abierto con la sesión ya iniciada (o usando la app sin usuario). */
async function openLinkLoggedIn(code) {
  try {
    const d = await fsGet('invitaciones/' + code, false);
    if (!d) return toast('No encontré ese link. Revisa que esté completo.');
    if (d.claimedBy) return toast('Ese link ya se usó.');
    const P = asPatch(d.data);
    if (P) return setTimeout(() => patchSheet({ code, name: d.name, patch: P }), 400);
    if (!SESSION) { INVITE = { code, name: d.name || '', data: d.data }; AUTH.force = true; AUTH.mode = 'signup'; render(); return; }
    setTimeout(async () => {
      if (!confirm(`Este link trae cuentas ya configuradas${d.name ? ' para ' + d.name : ''}. ¿Cargarlas en tu usuario? Reemplaza lo que tienes ahora.`)) return;
      const keepEmo = S.profile.emoji;
      S = normalize(JSON.parse(d.data)); S.settings.onboarded = true;
      if (!S.profile.emoji && keepEmo) S.profile.emoji = keepEmo;
      save(); VIEW = 'start'; render(); toast('Cuentas cargadas');
      await fsSet('invitaciones/' + code, { name: d.name || '', claimedBy: SESSION.uid }).catch(() => {});
    }, 500);
  } catch (e) { toast('Sin conexión: abre el link cuando tengas internet.'); }
}

function pinSheet() {
  let closeIt = null;
  openSheet('Cambiar PIN', `
    <div class="group">
      <label class="field"><span>PIN actual</span>${pinInput('cur', 'current-password')}</label>
      <label class="field"><span>PIN nuevo</span>${pinInput('nu', 'new-password')}</label>
      <label class="field"><span>Repite el nuevo</span>${pinInput('nu2', 'new-password')}</label>
    </div>
    <p class="hint">Necesitas internet para cambiarlo. En tus otros celulares tendrás que entrar con el PIN nuevo.</p>`,
  {
    submitLabel: 'Cambiar',
    onMount(f, close) { closeIt = close; },
    onSubmit(f) {
      const cur = fv(f, 'cur'), nu = fv(f, 'nu');
      if (!PIN_RE.test(nu)) { toast('El PIN nuevo debe tener 4 números'); return false; }
      if (nu !== fv(f, 'nu2')) { toast('Los dos PIN nuevos no son iguales'); return false; }
      (async () => {
        try {
          const j = await authCall('signInWithPassword', { email: SESSION.user + '@' + USER_DOMAIN, password: pinPass(SESSION.user, cur), returnSecureToken: true });
          const k = await authCall('update', { idToken: j.idToken, password: pinPass(SESSION.user, nu), returnSecureToken: true });
          setSession(SESSION.user, { localId: k.localId || j.localId, idToken: k.idToken, refreshToken: k.refreshToken, expiresIn: k.expiresIn });
          closeIt(); toast('PIN cambiado');
        } catch (e) { toast(/incorrecto/.test(authMsg(e)) ? 'El PIN actual no es correcto' : authMsg(e)); }
      })();
      return false;
    },
  });
}
async function signOut() {
  if (SYNC.dirty) {
    try { await push(); } catch (e) {
      if (!confirm('Hay cambios que todavía no se subieron a la nube (no hay internet). Si sales ahora se pierden. ¿Salir igual?')) return;
    }
  }
  endSession(false); toast('Sesión cerrada');
}

function vOnboard() {
  return `
  <div class="welcome"><div class="logo-wrap"><img class="logo" src="icons/icon.svg" alt=""></div><h1>Mis Cuentas</h1>
    <p>Mira qué pagar en cada quincena y cuánto te queda libre. ${SESSION ? 'Todo se guarda en la nube con tu usuario.' : 'Todo se guarda solo en este celular.'}</p></div>
  <form id="ob" autocomplete="off">
    <div class="sec"><span>¿Cómo te llamas?</span></div>
    <div class="group">
      <label class="field"><span>Tu nombre</span><input name="person" autocomplete="given-name" placeholder="Opcional"></label>
    </div>
    <div class="sec"><span>¿Cuándo te pagan?</span></div>
    <div class="group">
      <label class="field"><span>Nombre</span><input name="name" value="Salario"></label>
      <label class="field"><span>Monto por pago</span><input name="amount" inputmode="decimal" placeholder="0.00"></label>
      <label class="field"><span>Frecuencia</span><select name="type">
        ${FREQ.filter(f => !['once', 'yearly', 'bimonthly'].includes(f[0])).map(f => `<option value="${f[0]}" ${f[0] === 'biweekly' ? 'selected' : ''}>${f[1]}</option>`).join('')}</select></label>
      <label class="field"><span>Un día de pago</span><input type="date" name="date" value="${fromDay(today())}"></label>
      <label class="field"><span>Moneda</span><select name="currency">${Object.keys(CURRENCIES).map(c => `<option value="${c}" ${c === guessCurrency() ? 'selected' : ''}>${c} · ${CUR_NAME[c]}</option>`).join('')}</select></label>
    </div>
    <p class="hint">Pon cualquier día en que te pagaron o te van a pagar (por ejemplo, el último viernes de pago). La app calcula los demás.</p>
    <div class="sec"><span>¿Dónde te depositan?</span></div>
    <div class="group">
      <label class="field"><span>Cuenta</span><input name="acc" value="Banco"></label>
      <label class="field"><span>Saldo de hoy</span><input name="bal" inputmode="decimal" placeholder="0.00 (opcional)"></label>
    </div>
    <button class="btn primary block" type="submit" style="margin-top:18px">Empezar</button>
    <div class="btn-row"><button class="btn" type="button" data-act="import">Tengo un respaldo</button><button class="btn" type="button" data-act="skipOb">Saltar</button></div>
  </form>`;
}

/* ---------- calendario ---------- */
const MONTHS_L = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre'];
const cap = s => s.charAt(0).toUpperCase() + s.slice(1);
let MON = null, CALDAY = null;
function monInit() { if (!MON) { const p = parts(today()); MON = { y: p.y, m: p.m }; } return MON; }
function shiftMonth(y, m, n) { const k = y * 12 + (m - 1) + n; return { y: Math.floor(k / 12), m: (k % 12) + 1 }; }
function monthNav(extra = '') {
  const { y, m } = monInit(), p = parts(today()), isNow = y === p.y && m === p.m;
  return `<div class="pnav month-nav">
    <button class="icon-btn" data-act="mnav" data-n="-1" aria-label="Mes anterior">${chev('l')}</button>
    <div class="range"><b>${cap(MONTHS_L[m - 1])} ${y}</b>${extra}</div>
    <button class="icon-btn" data-act="mnav" data-n="1" aria-label="Mes siguiente">${chev('r')}</button></div>
    ${isNow ? '' : `<div class="center"><button class="chip" data-act="mnow">Volver a este mes</button></div>`}`;
}
function dayEvents(from, to) {
  const ev = {};
  const at = d => (ev[d] = ev[d] || { ins: [], outs: [], gastos: [] });
  for (const it of S.items) for (const d of occurrences(it, from, to)) {
    const ov = S.ov[it.id + '|' + fromDay(d)] || {};
    if (ov.skip) continue;
    at(d)[it.kind === 'in' ? 'ins' : 'outs'].push({ it, amount: ov.amount != null ? ov.amount : it.amount });
  }
  for (const t of S.tx) if (t.kind === 'gasto') { const d = toDay(t.date); if (d >= from && d <= to) at(d).gastos.push(t); }
  return ev;
}
const pidx = d => PLAN.findIndex(p => d >= p.start && d <= p.end);
function vCal() {
  const t = today(), { y, m } = monInit();
  const first = dayOf(y, m, 1), last = dayOf(y, m, dim(y, m));
  if (CALDAY == null || CALDAY < first || CALDAY > last) CALDAY = t >= first && t <= last ? t : first;
  const ev = dayEvents(first, last);
  let tin = 0, tout = 0, tg = 0;
  for (const e of Object.values(ev)) {
    tin += e.ins.filter(x => !x.it.maybe).reduce((s, x) => s + x.amount, 0); tout += e.outs.reduce((s, x) => s + x.amount, 0); tg += e.gastos.reduce((s, x) => s - x.amount, 0);
  }
  tin += monthData(y, m).ins.filter(x => x.it.maybe && x.st === 'done').reduce((s, x) => s + x.amount, 0);
  let cells = '';
  for (let i = 0; i < parts(first).w; i++) cells += '<span class="cd blank"></span>';
  for (let d = first; d <= last; d++) {
    const e = ev[d], pi = pidx(d);
    const cls = [pi >= 0 ? 'p' + (pi % 2) : '', d === t ? 'today' : '', d === CALDAY ? 'on' : '', pi >= 0 && PLAN[pi].start === d ? 'payday' : ''].join(' ');
    const dots = e ? (e.ins.length ? '<i class="in"></i>' : '') + (e.outs.length ? '<i class="out"></i>' : '') + (e.gastos.length ? '<i class="g"></i>' : '') : '';
    cells += `<button class="cd ${cls}" data-act="calday" data-d="${d}" aria-label="${fd(d)}"><b>${parts(d).d}</b><span class="dots">${dots}</span></button>`;
  }
  const e = ev[CALDAY] || { ins: [], outs: [], gastos: [] }, pi = pidx(CALDAY);
  const rows = [
    ...e.ins.map(x => `<button class="row" data-act="editItem" data-id="${x.it.id}"><span class="emo">${emo(x.it.category)}</span><span class="grow"><div class="t">${esc(x.it.name)}</div><div class="s">Ingreso</div></span><span class="a num in">${money(x.amount, true)}</span></button>`),
    ...e.outs.map(x => `<button class="row" data-act="editItem" data-id="${x.it.id}"><span class="emo">${emo(x.it.category, x.it.sub)}</span><span class="grow"><div class="t">${esc(x.it.name)}</div><div class="s">Vence · ${esc(catLabel(x.it.category, x.it.sub))}</div></span><span class="a num">${money(x.amount)}</span></button>`),
    ...e.gastos.map(g => `<button class="row" data-act="gasto" data-id="${g.id}"><span class="emo">${emo(g.category, g.sub)}</span><span class="grow"><div class="t">${esc(g.note || 'Gasto')}</div><div class="s">Gasto · ${esc(catLabel(g.category, g.sub))}</div></span><span class="a num">${money(-g.amount)}</span></button>`),
  ].join('');
  return `
  ${appbar()}
  <div class="top"><h1>Calendario</h1></div>
  ${monthNav()}
  <div class="card cal">
    <div class="cw">${['D', 'L', 'M', 'M', 'J', 'V', 'S'].map(x => `<span>${x}</span>`).join('')}</div>
    <div class="cg">${cells}</div>
    <div class="legend"><span><i class="in"></i>Ingreso</span><span><i class="out"></i>Pago</span><span><i class="g"></i>Gasto</span><span><i class="band"></i>Quincena</span></div>
  </div>
  <div class="stats" style="margin-top:12px">
    <div class="stat card"><span>Entra en el mes</span><b class="num" style="color:var(--accent)">${money(tin)}</b></div>
    <div class="stat card"><span>Pagos del mes</span><b class="num">${money(tout)}</b></div>
    <div class="stat card"><span>Gastos</span><b class="num">${money(tg)}</b></div>
  </div>
  <div class="sec"><span>${cap(fd(CALDAY))}</span>${pi >= 0 ? `<button class="chip" data-act="sel" data-i="${pi}" data-go="home">Ver quincena</button>` : ''}</div>
  ${pi >= 0 ? `<p class="hint" style="margin-top:-4px;margin-bottom:8px">Quincena del ${fds(PLAN[pi].start)} al ${fds(PLAN[pi].end)} · te queda libre <b>${money(PLAN[pi].free)}</b></p>` : ''}
  <div class="list">${rows || '<div class="empty">Nada este día</div>'}
    <button class="row" data-act="add" data-date="${fromDay(CALDAY)}"><span class="emo">＋</span><span class="grow"><div class="t" style="color:var(--accent)">Agregar en este día</div></span></button></div>
  ${(() => {
    LINES = {};
    const md = monthData(y, m);
    return `<div class="month-sum"><h2>Resumen de ${MONTHS_L[m - 1]}</h2>
      <div class="stats four">
        <div class="stat card"><span>Pagado</span><b class="num">${money(md.paidOut)}</b></div>
        <div class="stat card"><span>Falta pagar</span><b class="num" style="color:${md.dueOut > 0 ? 'var(--amber)' : 'inherit'}">${money(md.dueOut)}</b></div>
        <div class="stat card"><span>Recibido</span><b class="num" style="color:var(--accent)">${money(md.gotIn)}</b></div>
        <div class="stat card"><span>Por recibir</span><b class="num">${money(md.dueIn)}</b></div>
      </div>
      ${md.nOut ? `<div class="progress"><i style="width:${Math.min(100, Math.round(md.paidOut / (md.paidOut + md.dueOut || 1) * 100))}%"></i></div><div class="progress-l"><span>${md.nDone} de ${md.nOut} pagos hechos</span><span>${md.nLate ? `<b style="color:var(--red)">${md.nLate} vencido${md.nLate > 1 ? 's' : ''}</b>` : ''}</span></div>` : ''}
      ${balanceBtn()}
      ${monthListsHtml(md)}</div>`;
  })()}`;
}

/* ---------- herramientas ---------- */
const monthlyOf = list => { const t = today(); return round2(list.filter(i => occurrences(i, t, t + 800).length).reduce((s, i) => s + i.amount * PER_MONTH[i.rec.type], 0)); };
const activeOut = cat => S.items.filter(i => i.kind === 'out' && i.category === cat && i.rec.type !== 'once');
function monthSpend(y, m) {
  const a = dayOf(y, m, 1), b = dayOf(y, m, dim(y, m)), out = {};
  const add = (c, s, amt) => {
    c = SUBS[c] ? c : 'Otros';
    const o = out[c] = out[c] || { total: 0, subs: {} };
    o.total = round2(o.total + amt);
    const k = s || 'Sin especificar'; o.subs[k] = round2((o.subs[k] || 0) + amt);
  };
  for (const it of S.items) if (it.kind === 'out') for (const d of occurrences(it, a, b)) {
    const ov = S.ov[it.id + '|' + fromDay(d)] || {};
    if (!ov.skip) add(it.category, it.sub, ov.amount != null ? ov.amount : it.amount);
  }
  for (const t of S.tx) if (t.kind === 'gasto') { const d = toDay(t.date); if (d >= a && d <= b) add(t.category, t.sub, -t.amount); }
  return out;
}
const sumObj = o => round2(Object.values(o).reduce((s, x) => s + x.total, 0));

function vTools() {
  const p = parts(today()), sp = monthSpend(p.y, p.m);
  const cur = PLAN[currentIndex()];
  const goalNow = cur ? cur.saves.reduce((s, x) => s + x.part, 0) : 0;
  const cr = activeOut('Créditos'), sb = activeOut('Suscripciones');
  const pt = piggyTotals();
  const stat = {
    piggy: S.piggy.length ? `Tienes ${money(pt.saved)}${pt.owed ? ` · por cobrar ${money(pt.owed)}` : ''}` : 'Anota lo que tienes guardado',
    goals: S.goals.length ? `${S.goals.length} ${S.goals.length === 1 ? 'meta' : 'metas'} · ${money(goalNow)} esta quincena` : 'Crea tu primera meta',
    cats: `Este mes: ${money(sumObj(sp))}`,
    transport: `Este mes: ${money((sp.Transporte || { total: 0 }).total)}`,
    credits: cr.length ? `${cr.length} · ${money(monthlyOf(cr))} al mes` : 'Calculadora de deudas',
    subs: sb.length ? `${sb.length} · ${money(monthlyOf(sb))} al mes` : 'Netflix, Spotify, gimnasio…',
  };
  return `
  ${appbar()}
  <div class="top"><h1>Herramientas</h1></div>
  <div class="tools">${TOOLS.map(([k, e, n]) => `<button class="tool" data-act="view" data-view="${k}"><span class="ti">${e}</span><b>${n}</b><small>${stat[k]}</small></button>`).join('')}
    <button class="tool" data-act="view" data-view="cal"><span class="ti">📅</span><b>Calendario</b><small>Mes a mes, por quincenas</small></button></div>
  <div class="sec"><span>Más</span></div>
  <div class="list">
    <button class="row" data-act="export"><span class="emo">💾</span><span class="grow"><div class="t">Hacer respaldo</div><div class="s">Guarda una copia en Archivos o iCloud</div></span></button>
    <button class="row" data-act="view" data-view="settings"><span class="emo">⚙️</span><span class="grow"><div class="t">Ajustes</div><div class="s">Balanceo, moneda, perfil</div></span></button>
  </div>`;
}

/* Metas de ahorro */
function goalTemplates() {
  const t = today(), p = parts(t), fixed = monthlyOf(S.items.filter(i => i.kind === 'out' && i.rec.type !== 'once'));
  const xmasY = p.m === 12 && p.d > 10 ? p.y + 1 : p.y;
  const plus = n => { const s = shiftMonth(p.y, p.m, n); return fromDay(dayOf(s.y, s.m, Math.min(p.d, dim(s.y, s.m)))); };
  return {
    emerg: { name: 'Fondo de emergencia', emoji: '🛟', target: fixed > 0 ? Math.ceil(fixed * 3 / 50) * 50 : 1000, date: plus(12) },
    trip: { name: 'Vacaciones', emoji: '🏖️', target: 1000, date: plus(6) },
    xmas: { name: 'Navidad', emoji: '🎄', target: 600, date: fromDay(dayOf(xmasY, 12, 10)) },
    car: { name: 'Arreglos del carro', emoji: '🚗', target: 500, date: plus(4) },
  };
}
function vGoals() {
  const tpl = goalTemplates();
  const cards = S.goals.map(g => {
    const i = GINFO[g.id] || { saved: 0, pct: 0 };
    const status = i.doneAll ? '¡Meta cumplida! 🎉' : i.late ? `La fecha ya pasó · faltan ${money(i.rem)}` : i.per ? `${money(i.per)} por quincena` : `Faltan ${money(i.rem)}`;
    return `<button class="goal" data-act="goal" data-id="${g.id}">
      <div class="gh"><span class="emo">${g.emoji || '🐷'}</span><span class="grow"><b>${esc(g.name)}</b><small>Para el ${fd(toDay(g.date))}${i.left ? ` · ${i.left} ${i.left === 1 ? 'quincena' : 'quincenas'}` : ''}</small></span><span class="gp num">${i.pct}%</span></div>
      <div class="progress"><i style="width:${i.pct}%"></i></div>
      <div class="progress-l"><span>${money(i.saved)} de ${money(g.target)}</span><span class="${i.late ? 'warn-t' : ''}">${status}</span></div></button>`;
  }).join('');
  const total = S.goals.reduce((s, g) => s + (GINFO[g.id] ? GINFO[g.id].saved : 0), 0);
  return `
  ${appbar('tools')}
  <div class="top"><div><p class="eyebrow">Herramientas</p><h1>Metas de ahorro</h1></div></div>
  ${S.goals.length ? `<div class="card hero"><div class="lbl">Llevas ahorrado</div><div class="big num pos" style="margin-bottom:0">${money(total)}</div></div>
  <div class="goals">${cards}</div>` : `<div class="card empty" style="text-align:left">
    <b style="color:var(--text)">¿Cómo funciona?</b><br>Dices cuánto necesitas y para cuándo. La app reparte lo que falta entre las quincenas que quedan y te lo pone en cada quincena como un pago más. Si una quincena no guardas, lo que falta se reparte en las siguientes.</div>`}
  <button class="btn primary block" data-act="newGoal">＋ Nueva meta</button>
  <div class="sec"><span>Ideas</span></div>
  ${Object.entries(tpl).map(([k, x]) => `<button class="choice" data-act="goalTpl" data-k="${k}"><span class="emo">${x.emoji}</span><span><b>${x.name}</b><small>${k === 'emerg' ? 'Unos 3 meses de tus pagos fijos' : 'Sugerido: ' + money(x.target)} · para el ${fd(toDay(x.date))}</small></span></button>`).join('')}`;
}
function periodsUntil(date, g) {
  const t = today(), dl = toDay(date);
  return PLAN.filter(p => p.end >= t && p.start <= dl && !(g && g.log.some(x => x.pk === goalPk(g, p)))).length;
}
function goalSheet(g, preset = {}) {
  const isNew = !g;
  const base = g || { name: '', emoji: '🐷', target: '', date: fromDay(today() + 180), saved0: 0, fromId: (S.accounts[0] || {}).id || '', toId: (S.accounts.find(a => a.type === 'ahorro') || {}).id || '', ...preset };
  const info = !isNew && GINFO[g.id];
  const logs = !isNew ? g.log.slice().sort((a, b) => b.date.localeCompare(a.date)) : [];
  openSheet(isNew ? 'Nueva meta' : base.name, `
    ${info ? `<div class="summary"><div class="m">Llevas</div><div class="n num">${money(info.saved)} <span style="color:var(--muted);font-weight:500;font-size:15px">de ${money(g.target)}</span></div>
      <div class="progress"><i style="width:${info.pct}%"></i></div></div>
      <div class="btn-row"><button type="button" class="btn soft" data-sa="dep">＋ Abonar</button><button type="button" class="btn" data-sa="wd">Sacar</button></div>` : ''}
    <div class="group">
      <label class="field"><span>Para qué</span><input name="name" value="${esc(base.name)}" placeholder="Viaje, carro, emergencias…"></label>
      <label class="field"><span>Ícono</span><select name="emoji">${GOAL_EMO.map(e => `<option ${e === base.emoji ? 'selected' : ''}>${e}</option>`).join('')}</select></label>
      <label class="field"><span>Necesito</span><input name="target" inputmode="decimal" value="${base.target}" placeholder="0.00"></label>
      <label class="field"><span>Para el</span><input type="date" name="date" value="${base.date}"></label>
      ${isNew ? `<label class="field"><span>Ya tengo</span><input name="saved0" inputmode="decimal" placeholder="0.00 (opcional)"></label>` : ''}
    </div>
    <div class="calc-out" id="gprev"></div>
    <div class="group">
      <label class="field"><span>Sale de</span><select name="fromId">${accOptions(base.fromId)}</select></label>
      <label class="field"><span>Se guarda en</span><select name="toId">${accOptions(base.toId)}</select></label>
    </div>
    <p class="hint">Cuando marcas el ahorro de una quincena, la plata pasa de una cuenta a la otra. Si no eliges cuentas, solo se lleva la cuenta de lo ahorrado.</p>
    ${logs.length ? `<div class="sec"><span>Abonos</span></div><div class="list">${logs.map(x => `<div class="row"><span class="emo">${x.amount < 0 ? '↩️' : '🐷'}</span><span class="grow"><div class="t">${x.amount < 0 ? 'Sacaste' : x.pk ? 'Ahorro de la quincena' : 'Abono'}</div><div class="s">${fd(toDay(x.date))}</div></span><span class="a num">${money(x.amount, true)}</span></div>`).join('')}</div>` : ''}
    ${!isNew ? `<button type="button" class="btn danger block" data-sa="delete" style="margin-top:18px">Eliminar meta</button>` : ''}`,
  {
    submitLabel: isNew ? 'Crear' : 'Guardar',
    onMount(f, close) {
      const prev = () => {
        const target = num(fv(f, 'target')), date = fv(f, 'date');
        const saved = isNew ? num(fv(f, 'saved0')) : goalSaved(g);
        const el = $('#gprev', f);
        if (!(target > 0) || !date) { el.innerHTML = ''; return; }
        const rem = Math.max(0, target - saved), n = periodsUntil(date, g);
        el.innerHTML = rem <= 0 ? '¡Ya tienes lo que necesitas! 🎉'
          : n <= 0 ? 'Esa fecha ya pasó o es muy pronto: elige una más lejana.'
          : `Guarda unos <b>${money(Math.ceil(rem / n))}</b> por quincena durante <b>${n}</b> ${n === 1 ? 'quincena' : 'quincenas'}.`;
      };
      f.addEventListener('input', prev); f.addEventListener('change', prev); prev();
      f.addEventListener('click', e => {
        const b = e.target.closest('[data-sa]'); if (!b) return;
        if (b.dataset.sa === 'dep' || b.dataset.sa === 'wd') {
          const dep = b.dataset.sa === 'dep';
          const v = prompt(dep ? `¿Cuánto abonas a “${g.name}”?` : `¿Cuánto sacas de “${g.name}”?`);
          const a = num(v); if (!(a > 0)) return;
          const amt = dep ? a : -a;
          g.log.push({ pk: null, amount: amt, date: fromDay(today()), tx: goalTx(g, amt, (dep ? 'Abono: ' : 'Retiro: ') + g.name) });
          save(); close(); render(); toast(dep ? 'Abono guardado' : 'Listo');
        }
        if (b.dataset.sa === 'delete') {
          if (!confirm(`¿Eliminar la meta “${g.name}”? Los movimientos que ya pasaron entre cuentas se quedan.`)) return;
          S.goals = S.goals.filter(x => x.id !== g.id); save(); close(); render(); toast('Meta eliminada');
        }
      });
      if (isNew && !base.name) setTimeout(() => f.elements.name.focus(), 300);
    },
    onSubmit(f) {
      const name = fv(f, 'name').trim(), target = num(fv(f, 'target')), date = fv(f, 'date');
      if (!name) { toast('¿Para qué es la meta?'); return false; }
      if (!(target > 0)) { toast('¿Cuánto necesitas?'); return false; }
      if (!date) { toast('¿Para cuándo?'); return false; }
      const data = { name, emoji: fv(f, 'emoji'), target, date, fromId: fv(f, 'fromId') || null, toId: fv(f, 'toId') || null };
      if (isNew) S.goals.push({ id: uid(), createdAt: new Date().toISOString(), saved0: num(fv(f, 'saved0')), log: [], ...data });
      else Object.assign(S.goals.find(x => x.id === g.id), data);
      S.settings.onboarded = true;
      save(); render(); toast(isNew ? 'Meta creada: mírala en tus quincenas' : 'Cambios guardados');
    },
  });
}

/* Gastos por categoría */
function vCats() {
  const { y, m } = monInit(), sp = monthSpend(y, m), prevM = shiftMonth(y, m, -1), prevT = sumObj(monthSpend(prevM.y, prevM.m));
  const rows = Object.entries(sp).filter(([, o]) => o.total > 0).sort((a, b) => b[1].total - a[1].total);
  const total = sumObj(sp), mx = Math.max(1, ...rows.map(r => r[1].total));
  const diff = total - prevT;
  return `
  ${appbar('tools')}
  <div class="top"><div><p class="eyebrow">Herramientas</p><h1>Gastos por categoría</h1></div></div>
  ${monthNav()}
  <div class="card hero"><div class="lbl">Pagos y gastos del mes</div><div class="big num" style="margin-bottom:4px">${money(total)}</div>
    ${prevT > 0 ? `<div class="perday">${Math.abs(diff) < 1 ? 'Igual que' : diff > 0 ? `<b style="color:var(--red)">${money(diff)} más</b> que` : `<b style="color:var(--accent)">${money(-diff)} menos</b> que`} el mes pasado</div>` : ''}</div>
  <div class="sec"><span>Por categoría</span><span>Toca para ver el detalle</span></div>
  <div class="list">${rows.length ? rows.map(([c, o]) => {
    const subs = Object.entries(o.subs).sort((a, b) => b[1] - a[1]);
    return `<details class="catd"><summary><span class="emo">${EMO[c] || '📦'}</span><span class="grow"><div class="t">${esc(c)}</div><div class="hbar"><i style="width:${Math.max(3, o.total / mx * 100)}%"></i></div></span>
      <span class="a num">${money(o.total)}<small>${total > 0 ? Math.round(o.total / total * 100) : 0}%</small></span></summary>
      ${subs.map(([s, v]) => `<div class="subrow"><span>${emo(c, s === 'Sin especificar' ? '' : s)} ${esc(s)}</span><span class="num">${money(v)}</span></div>`).join('')}</details>`;
  }).join('') : '<div class="empty">No hay pagos ni gastos en este mes.</div>'}</div>
  <p class="hint">Suma los pagos programados que vencen en el mes y los gastos que registraste.</p>`;
}

/* Transporte */
function vTransport() {
  const { y, m } = monInit(), sp = monthSpend(y, m).Transporte || { total: 0, subs: {} };
  const hist = [];
  for (let k = 5; k >= 0; k--) { const s = shiftMonth(y, m, -k), o = monthSpend(s.y, s.m).Transporte || { total: 0, subs: {} }; hist.push({ ...s, total: o.total, gas: o.subs.Gasolina || 0 }); }
  const gas3 = hist.slice(-3), avgGas = round2(gas3.reduce((s, x) => s + x.gas, 0) / 3);
  const a = dayOf(y, m, 1), b = dayOf(y, m, dim(y, m));
  const trx = S.tx.filter(t => t.kind === 'gasto' && t.category === 'Transporte').sort((p, q) => q.date.localeCompare(p.date));
  const fills = trx.filter(t => t.sub === 'Gasolina' && t.gal > 0 && toDay(t.date) >= a && toDay(t.date) <= b);
  const gal = fills.reduce((s, t) => s + t.gal, 0), gasCost = fills.reduce((s, t) => s - t.amount, 0);
  const mx = Math.max(1, ...hist.map(h => h.total));
  const subs = Object.entries(sp.subs).sort((p, q) => q[1] - p[1]);
  const fixed = S.items.filter(i => i.kind === 'out' && (i.category === 'Transporte' || (i.category === 'Créditos' && i.sub === 'Préstamo del carro')));
  return `
  ${appbar('tools')}
  <div class="top"><div><p class="eyebrow">Herramientas</p><h1>Transporte</h1></div></div>
  ${monthNav()}
  <div class="card hero"><div class="lbl">Transporte en el mes</div><div class="big num" style="margin-bottom:12px">${money(sp.total)}</div>
    <div class="stats">
      <div class="stat"><span>⛽ Gasolina</span><b class="num">${money(sp.subs.Gasolina || 0)}</b></div>
      <div class="stat"><span>🔧 Mantenim.</span><b class="num">${money(sp.subs.Mantenimiento || 0)}</b></div>
      <div class="stat"><span>Promedio gas</span><b class="num">${money(avgGas)}</b></div>
    </div>
    ${gal > 0 ? `<div class="perday" style="margin-top:10px">Echaste ${round2(gal)} galones · ${money(gasCost / gal)} por galón</div>` : ''}
  </div>
  <div class="quick big">
    <button data-act="quickT" data-s="Gasolina"><span>⛽</span>Gasolina</button>
    <button data-act="quickT" data-s="Mantenimiento"><span>🔧</span>Mantenimiento</button>
    <button data-act="quickT" data-s=""><span>🚗</span>Otro gasto</button>
  </div>
  <div class="card strip">${hist.map(h => `<div class="bar ${h.y === y && h.m === m ? 'on' : ''}"><span class="v num">${short(h.total)}</span><span class="col"><i style="height:${Math.max(4, Math.round(h.total / mx * 54))}px"></i></span><span class="d">${MONTHS[h.m - 1]}</span></div>`).join('')}</div>
  <p class="hint">Promedio de gasolina: los últimos 3 meses hasta el mes que estás viendo.</p>
  ${subs.length ? `<div class="sec"><span>En qué se fue</span></div><div class="list">${subs.map(([s, v]) => `<div class="row"><span class="emo">${emo('Transporte', s === 'Sin especificar' ? '' : s)}</span><span class="grow"><div class="t">${esc(s)}</div></span><span class="a num">${money(v)}</span></div>`).join('')}</div>` : ''}
  ${fixed.length ? `<div class="sec"><span>Pagos fijos del carro</span></div><div class="list">${fixed.map(i => `<button class="row" data-act="editItem" data-id="${i.id}"><span class="emo">${emo(i.category, i.sub)}</span><span class="grow"><div class="t">${esc(i.name)}</div><div class="s">${recText(i)}</div></span><span class="a num">${money(i.amount)}</span></button>`).join('')}</div>` : ''}
  <button class="btn block" data-act="newPreset" data-cat="Transporte" data-sub="Seguro del carro">＋ Agregar pago fijo (seguro, cuota del carro…)</button>
  <div class="sec"><span>Últimos gastos de transporte</span></div>
  <div class="list">${trx.length ? trx.slice(0, 15).map(g => `<button class="row" data-act="gasto" data-id="${g.id}"><span class="emo">${emo(g.category, g.sub)}</span><span class="grow"><div class="t">${esc(g.note || g.sub || 'Transporte')}</div><div class="s">${fd(toDay(g.date))}${g.gal ? ' · ' + g.gal + ' gal' : ''}</div></span><span class="a num">${money(-g.amount)}</span></button>`).join('') : '<div class="empty">Registra la gasolina cada vez que llenes el tanque.</div>'}</div>`;
}

/* Créditos */
const CALC = { debt: '', apr: '', pay: '' };
function creditLeft(it) {
  const t = today(), r = it.rec;
  if (r.count) { const past = occurrences(it, toDay(r.date), t - 1).length; return Math.max(0, r.count - past); }
  if (r.end) return occurrences(it, t, toDay(r.end)).length;
  return null;
}
function simulate(D, apr, P) {
  const r = apr / 100 / 12; let bal = D, interest = 0, n = 0;
  while (bal > 0.005 && n < 1200) { const i = bal * r; interest += i; bal = bal + i - P; n++; if (n === 1 && bal >= D) return null; }
  return n >= 1200 ? null : { n, interest: round2(interest) };
}
function calcText() {
  const D = num(CALC.debt), apr = num(CALC.apr), P = num(CALC.pay);
  if (!(D > 0) || !(P > 0)) return 'Escribe lo que debes, el interés y cuánto pagas al mes.';
  const s = simulate(D, apr, P);
  if (!s) return `<span style="color:var(--red)">Con ese pago la deuda no baja: los intereses son de unos ${money(D * apr / 1200)} al mes. Necesitas pagar más.</span>`;
  const end = shiftMonth(parts(today()).y, parts(today()).m, s.n);
  let out = `Terminas en <b>${s.n} ${s.n === 1 ? 'mes' : 'meses'}</b> (${MONTHS_L[end.m - 1]} ${end.y}) y pagas <b>${money(s.interest)}</b> de intereses.`;
  const more = Math.ceil(P * 0.25), s2 = simulate(D, apr, P + more);
  if (s2 && s2.n < s.n) out += `<br>Si pagas ${money(more)} más al mes, terminas en ${s2.n} meses y te ahorras ${money(s.interest - s2.interest)}.`;
  return out;
}
function vCredits() {
  const cr = S.items.filter(i => i.kind === 'out' && i.category === 'Créditos'), t = today();
  let owed = 0, open = 0;
  const rows = cr.map(it => {
    const left = creditLeft(it), nx = occurrences(it, t, t + 800)[0];
    if (left != null) { owed += left * it.amount; } else open++;
    return `<button class="row" data-act="editItem" data-id="${it.id}"><span class="emo">${emo(it.category, it.sub)}</span>
      <span class="grow"><div class="t">${esc(it.name)}</div><div class="s">${left == null ? 'Sin fecha de fin' : left === 0 ? 'Terminado 🎉' : `Faltan ${left} ${left === 1 ? 'pago' : 'pagos'} · ${money(left * it.amount)}`}${nx != null ? ' · próximo ' + fds(nx) : ''}</div></span>
      <span class="a num">${money(it.amount)}<small>${FREQ_LABEL[it.rec.type].toLowerCase()}</small></span></button>`;
  }).join('');
  return `
  ${appbar('tools')}
  <div class="top"><div><p class="eyebrow">Herramientas</p><h1>Créditos</h1></div></div>
  <div class="card hero"><div class="lbl">Pagas en créditos al mes</div><div class="big num" style="margin-bottom:${owed > 0 ? 12 : 0}px">${money(monthlyOf(cr.filter(i => i.rec.type !== 'once')))}</div>
    ${owed > 0 ? `<div class="perday">Te faltan unos <b>${money(owed)}</b> en los créditos con fecha de fin${open ? ` (más ${open} sin fecha)` : ''}.</div>` : ''}</div>
  <div class="sec"><span>Mis créditos</span></div>
  <div class="list">${rows || '<div class="empty">Tarjetas, préstamo del carro, préstamos personales…</div>'}
    <button class="row" data-act="newPreset" data-cat="Créditos" data-sub="Préstamo personal"><span class="emo">＋</span><span class="grow"><div class="t" style="color:var(--accent)">Agregar crédito</div><div class="s">Pon “Después de N pagos” para ver cuánto te falta</div></span></button></div>
  <div class="sec"><span>Calculadora de deuda</span></div>
  <div class="group">
    <label class="field"><span>Debo</span><input data-calc="debt" inputmode="decimal" value="${esc(CALC.debt)}" placeholder="0.00"></label>
    <label class="field"><span>Interés anual %</span><input data-calc="apr" data-nomoney inputmode="decimal" value="${esc(CALC.apr)}" placeholder="Ej. 24"></label>
    <label class="field"><span>Pago al mes</span><input data-calc="pay" inputmode="decimal" value="${esc(CALC.pay)}" placeholder="0.00"></label>
  </div>
  <div class="calc-out" id="calcOut">${calcText()}</div>`;
}

/* Suscripciones */
function vSubs() {
  const all = S.items.filter(i => i.kind === 'out' && i.category === 'Suscripciones'), t = today();
  const sb = all.filter(i => !isPaused(i)), paused = all.filter(isPaused);
  const mo = monthlyOf(sb.filter(i => i.rec.type !== 'once'));
  const save1 = round2(paused.reduce((s2, i) => s2 + i.amount * (PER_MONTH[i.rec.type] || 0), 0));
  return `
  ${appbar('tools')}
  <div class="top"><div><p class="eyebrow">Herramientas</p><h1>Suscripciones</h1></div></div>
  <div class="card hero"><div class="lbl">Al mes</div><div class="big num" style="margin-bottom:12px">${money(mo)}</div>
    <div class="stats" style="grid-template-columns:1fr 1fr"><div class="stat"><span>Al año</span><b class="num">${money(mo * 12)}</b></div><div class="stat"><span>Activas</span><b class="num">${sb.length}${paused.length ? ` <small style="font-weight:500;color:var(--muted)">+ ${paused.length} pausada${paused.length > 1 ? 's' : ''}</small>` : ''}</b></div></div></div>
  <div class="sec"><span>Mis suscripciones</span></div>
  <div class="list">${sb.map(it => { const nx = occurrences(it, t, t + 800)[0]; return `<div class="row" data-act="editItem" data-id="${it.id}" role="button" tabindex="0"><span class="emo">${emo(it.category, it.sub)}</span>
    <span class="grow"><div class="t">${esc(it.name)}</div><div class="s">${money(it.amount)} · ${recText(it)}${nx != null ? ' · próximo ' + fds(nx) : ''}</div></span>
    <button class="chip mini" data-act="pause" data-id="${it.id}">⏸️ Pausar</button></div>`; }).join('') || '<div class="empty">Netflix, Spotify, iCloud, gimnasio…</div>'}
    <button class="row" data-act="newPreset" data-cat="Suscripciones" data-sub="Streaming"><span class="emo">＋</span><span class="grow"><div class="t" style="color:var(--accent)">Agregar suscripción</div></span></button></div>
  ${paused.length ? `<div class="sec"><span>Pausadas</span><span class="num">te ahorras ${money(save1)}/mes</span></div>
  <div class="list">${paused.map(it => `<div class="row skip-soft" data-act="editItem" data-id="${it.id}" role="button" tabindex="0"><span class="emo">⏸️</span>
    <span class="grow"><div class="t">${esc(it.name)}</div><div class="s">${money(it.amount)} · ${pauseText(it)}</div></span>
    <button class="chip mini" data-act="unpause" data-id="${it.id}">▶️ Reactivar</button></div>`).join('')}</div>` : ''}
  <p class="hint">Revisa de vez en cuando si todavía usas cada una: es plata que sale sola todos los meses.</p>`;
}

/* ---------- alcancía: lo que ya tienes guardado y dónde está ---------- */
const PIGGY_WHERE = [
  ['alcancia', '🐷', 'Alcancía física'], ['efectivo', '💵', 'Efectivo'], ['banco', '🏦', 'Cuenta de ahorros / savings'],
  ['cobrar', '🧾', 'Pendiente por cobrar'], ['otro', '📦', 'Otro'],
];
const pWhere = k => PIGGY_WHERE.find(w => w[0] === k) || PIGGY_WHERE[4];
function piggyTotals() {
  const saved = round2(S.piggy.filter(x => x.where !== 'cobrar').reduce((s2, x) => s2 + (+x.amount || 0), 0));
  const owed = round2(S.piggy.filter(x => x.where === 'cobrar').reduce((s2, x) => s2 + (+x.amount || 0), 0));
  return { saved, owed, total: round2(saved + owed) };
}
function vPiggy() {
  const T = piggyTotals();
  const groups = PIGGY_WHERE.map(([k, e, n]) => ({ k, e, n, list: S.piggy.filter(x => (x.where || 'otro') === k) })).filter(g => g.list.length);
  const row = x => `<button class="row" data-act="piggy" data-id="${x.id}"><span class="emo">${pWhere(x.where)[1]}</span>
    <span class="grow"><div class="t">${esc(x.name)}</div><div class="s">${x.where === 'cobrar' ? (x.who ? 'Te debe ' + esc(x.who) : 'Por cobrar') + (x.due ? ' · para el ' + fds(toDay(x.due)) : '') : esc(x.note || pWhere(x.where)[2])}</div></span>
    <span class="a num ${x.where === 'cobrar' ? '' : 'in'}">${money(+x.amount || 0)}</span></button>`;
  return `
  ${appbar()}
  <div class="top"><div><p class="eyebrow">Herramientas</p><h1>Alcancía</h1></div></div>
  <div class="card hero">
    <div class="lbl">Tienes guardado</div>
    <div class="big num pos" style="margin-bottom:${T.owed || groups.length ? 12 : 0}px">${money(T.saved)}</div>
    ${T.owed ? `<div class="stats" style="grid-template-columns:1fr 1fr"><div class="stat"><span>🧾 Por cobrar</span><b class="num">${money(T.owed)}</b></div><div class="stat"><span>Total con lo que te deben</span><b class="num">${money(T.total)}</b></div></div>` : ''}
    ${groups.length ? `<div class="piggy-chips">${groups.filter(g => g.k !== 'cobrar').map(g => `<span>${g.e} ${esc(g.n.split(' /')[0])} <b class="num">${money(g.list.reduce((s2, x) => s2 + (+x.amount || 0), 0))}</b></span>`).join('')}</div>` : ''}
  </div>
  ${groups.map(g => `<div class="sec"><span>${g.e} ${esc(g.n)}</span><span class="num">${money(g.list.reduce((s2, x) => s2 + (+x.amount || 0), 0))}</span></div>
    <div class="list">${g.list.map(row).join('')}</div>`).join('') || `<div class="card empty" style="margin-top:12px;text-align:left"><b style="color:var(--text)">¿Para qué sirve?</b><br>Para llevar la cuenta de lo que ya tienes guardado fuera de tus cuentas del día a día: la alcancía de monedas, el efectivo de la casa, una cuenta de ahorros, o plata que alguien te debe.</div>`}
  <button class="btn primary block" data-act="newPiggy" style="margin-top:14px">＋ Agregar a la alcancía</button>
  <div class="quick big">${PIGGY_WHERE.slice(0, 4).map(([k, e, n]) => `<button data-act="newPiggy" data-where="${k}"><span>${e}</span>${esc(n.split(' /')[0].replace('Pendiente por cobrar', 'Por cobrar').replace('Alcancía física', 'Alcancía'))}</button>`).join('')}</div>
  <p class="hint">Es solo un registro: no cambia tus quincenas ni tus cuentas. Para programar cuánto guardar cada quincena usa 🎯 Metas de ahorro.</p>`;
}
function piggySheet(x, preset = {}) {
  const isNew = !x;
  const base = x || { name: '', where: preset.where || 'alcancia', amount: '', note: '', who: '', due: '' };
  const log = isNew ? [] : (x.log || []).slice().reverse();
  openSheet(isNew ? 'Agregar a la alcancía' : base.name, `
    ${!isNew ? `<div class="summary"><div class="m" style="margin-top:0">${pWhere(base.where)[1]} ${esc(pWhere(base.where)[2])}</div><div class="n num">${money(+base.amount || 0)}</div></div>
      <div class="btn-row"><button type="button" class="btn soft" data-sa="add">＋ Agregar</button><button type="button" class="btn" data-sa="take">− Sacar</button></div>
      ${base.where === 'cobrar' ? `<button type="button" class="btn primary block" data-sa="paid">✅ Ya me pagaron</button>` : ''}` : ''}
    <div class="group">
      <label class="field"><span>Nombre</span><input name="name" value="${esc(base.name)}" placeholder="Alcancía de monedas, sobre, préstamo a…"></label>
      <label class="field"><span>Dónde está</span><select name="where">${PIGGY_WHERE.map(([k, e, n]) => `<option value="${k}" ${k === base.where ? 'selected' : ''}>${e} ${n}</option>`).join('')}</select></label>
      <label class="field"><span>${isNew ? 'Cuánto hay' : 'Valor'}</span><input name="amount" inputmode="decimal" value="${base.amount === '' ? '' : base.amount}" placeholder="0.00"></label>
      <label class="field" data-cobrar><span>¿Quién te debe?</span><input name="who" value="${esc(base.who || '')}" placeholder="Opcional"></label>
      <label class="field" data-cobrar><span>¿Para cuándo?</span><input type="date" name="due" value="${base.due || ''}"></label>
      <label class="field"><span>Nota</span><input name="note" value="${esc(base.note || '')}" placeholder="Opcional"></label>
    </div>
    ${log.length ? `<div class="sec"><span>Movimientos</span></div><div class="list">${log.slice(0, 30).map(l => `<div class="row"><span class="emo">${l.amount >= 0 ? '＋' : '−'}</span><span class="grow"><div class="t">${esc(l.note || (l.amount >= 0 ? 'Agregaste' : 'Sacaste'))}</div><div class="s">${fd(toDay(l.date))}</div></span><span class="a num ${l.amount >= 0 ? 'in' : ''}">${money(l.amount, true)}</span></div>`).join('')}</div>` : ''}
    ${!isNew ? `<button type="button" class="btn danger block" data-sa="delete" style="margin-top:18px">Eliminar de la alcancía</button>` : ''}`,
  {
    submitLabel: isNew ? 'Agregar' : 'Guardar',
    onMount(f, close) {
      const sync = () => { const c = f.elements.where.value === 'cobrar'; f.querySelectorAll('[data-cobrar]').forEach(el => { el.hidden = !c; }); };
      f.elements.where.addEventListener('change', sync); sync();
      f.addEventListener('click', e => {
        const b = e.target.closest('[data-sa]'); if (!b) return;
        const it = S.piggy.find(y => y.id === (x && x.id)); if (!it && b.dataset.sa !== 'delete') return;
        if (b.dataset.sa === 'add' || b.dataset.sa === 'take') {
          const add = b.dataset.sa === 'add', v = num(prompt(add ? `¿Cuánto agregas a “${it.name}”?` : `¿Cuánto sacas de “${it.name}”?`) || '');
          if (!(v > 0)) return;
          const amt = add ? v : -Math.min(v, +it.amount || 0);
          it.amount = round2((+it.amount || 0) + amt); (it.log = it.log || []).push({ date: fromDay(today()), amount: amt });
          save(); close(); render(); toast(add ? `＋ ${money(v)} en ${it.name}` : `− ${money(-amt)} de ${it.name}`);
        }
        if (b.dataset.sa === 'paid') {
          it.where = 'efectivo'; (it.log = it.log || []).push({ date: fromDay(today()), amount: 0, note: 'Te pagaron: pasó a efectivo' });
          save(); close(); render(); toast('Listo: quedó como efectivo. Puedes cambiar dónde está.');
        }
        if (b.dataset.sa === 'delete') {
          if (!confirm(`¿Eliminar “${x.name}” de la alcancía?`)) return;
          S.piggy = S.piggy.filter(y => y.id !== x.id); save(); close(); render(); toast('Eliminado de la alcancía');
        }
      });
      if (isNew) setTimeout(() => f.elements.name.focus(), 300);
    },
    onSubmit(f) {
      const name = fv(f, 'name').trim() || pWhere(fv(f, 'where'))[2], where = fv(f, 'where'), amount = num(fv(f, 'amount'));
      const data = { name, where, amount, note: fv(f, 'note').trim(), who: where === 'cobrar' ? fv(f, 'who').trim() : '', due: where === 'cobrar' ? fv(f, 'due') : '' };
      if (isNew) S.piggy.push({ id: uid(), createdAt: new Date().toISOString(), log: amount ? [{ date: fromDay(today()), amount, note: 'Valor inicial' }] : [], ...data });
      else {
        const it = S.piggy.find(y => y.id === x.id), diff = round2(amount - (+it.amount || 0));
        Object.assign(it, data);
        if (Math.abs(diff) >= 0.01) (it.log = it.log || []).push({ date: fromDay(today()), amount: diff, note: 'Ajuste del valor' });
      }
      save(); render(); toast(isNew ? 'Agregado a la alcancía 🐷' : 'Guardado');
    },
  });
}

/* ---------- menú lateral y perfil ---------- */
function openMenu() {
  const w = document.createElement('div');
  w.className = 'drawer-wrap';
  const n = S.profile.name;
  const item = (go, e, label, on) => `<button class="ditem ${on ? 'on' : ''}" data-go="${go}"><span>${e}</span>${label}</button>`;
  w.innerHTML = `<div class="sheet-backdrop" data-close></div><nav class="drawer" aria-label="Menú">
    <div class="dhead"><img src="icons/icon.svg" alt=""><div><b>Mis Cuentas</b><small>Versión ${VERSION}</small></div></div>
    <button class="dprof" data-go="profile"><span class="avatar lg">${avatarInner()}</span><span class="grow"><b>${displayName() ? esc(displayName()) : 'Ponle tu nombre'}</b><small>Mi perfil</small></span>${chev('r')}</button>
    <div class="dsec">Mis cuentas</div>
    ${item('start', '🏠', 'Inicio', VIEW === 'start')}${item('home', '🗓️', 'Quincenas', VIEW === 'home')}${item('cal', '📅', 'Calendario', VIEW === 'cal')}${item('plan', '🧾', 'Pagos', VIEW === 'plan')}${item('accounts', '🏦', 'Cuentas', VIEW === 'accounts')}
    <div class="dsec">Herramientas</div>
    ${TOOLS.map(([k, e, l]) => item(k, e, l, VIEW === k)).join('')}
    <div class="dsec">Más</div>
    ${item('settings', '⚙️', 'Ajustes', VIEW === 'settings')}${item('export', '💾', 'Hacer respaldo')}${item('import', '📂', 'Recuperar un respaldo')}
  </nav>`;
  document.body.appendChild(w);
  requestAnimationFrame(() => requestAnimationFrame(() => w.classList.add('open')));
  const close = () => { w.classList.remove('open'); setTimeout(() => w.remove(), 260); };
  w.addEventListener('click', e => {
    if (e.target.closest('[data-close]')) return close();
    const b = e.target.closest('[data-go]'); if (!b) return;
    const g = b.dataset.go;
    close();
    if (g === 'profile') return setTimeout(profileSheet, 200);
    if (g === 'export') return exportData();
    if (g === 'import') return $('#importFile').click();
    go(g);
  });
}
/* Historial propio de pantallas (en el iPhone instalada no hay botón de atrás del navegador). */
const NAV = { back: [], fwd: [] };
const navState = () => ({ VIEW, SEL, HMODE });
function navPush() {
  const cur = navState(), last = NAV.back[NAV.back.length - 1];
  if (last && last.VIEW === cur.VIEW && last.SEL === cur.SEL && last.HMODE === cur.HMODE) return;
  NAV.back.push(cur); if (NAV.back.length > 60) NAV.back.shift();
  NAV.fwd = [];
}
function navApply(st) { VIEW = st.VIEW; SEL = st.SEL; HMODE = st.HMODE; render(); window.scrollTo(0, 0); }
function navBack() { if (!NAV.back.length) return; NAV.fwd.push(navState()); navApply(NAV.back.pop()); }
function navFwd() { if (!NAV.fwd.length) return; NAV.back.push(navState()); navApply(NAV.fwd.pop()); }
const navReset = () => { NAV.back = []; NAV.fwd = []; };
function go(view) {
  const nextSel = view === 'home' ? null : SEL;
  if (view !== VIEW || nextSel !== SEL) navPush();
  VIEW = view; SEL = nextSel; render(); window.scrollTo(0, 0);
}
function profileSheet() {
  openSheet('Mi perfil', `
    <div class="prof-hero"><span class="avatar xl" id="pav">${avatarInner()}</span></div>
    <input type="hidden" name="emoji" value="${esc(S.profile.emoji || '')}">
    <div class="group"><label class="field"><span>Nombre</span><input name="name" value="${esc(displayName())}" placeholder="¿Cómo te llamas?" autocomplete="given-name"></label></div>
    <div class="sec"><span>Mi emoji</span></div>
    <div class="emogrid">${USER_EMO.map(e => `<button type="button" data-emo="${e}" class="${S.profile.emoji === e ? 'on' : ''}">${e}</button>`).join('')}
      <button type="button" data-emo="" class="txt ${S.profile.emoji ? '' : 'on'}">Sin emoji</button></div>
    ${SESSION ? `<div class="sec"><span>Mi usuario</span></div>
    <div class="group">
      <div class="field"><span>Usuario</span><b style="flex:1;text-align:right">${esc(SESSION.user)}</b></div>
      <div class="field"><span>Nube</span><span id="syncTxt" style="flex:1;text-align:right;font-size:14px">${syncText()}</span></div>
    </div>
    <div class="btn-row"><button type="button" class="btn soft" data-sa="pin">Cambiar PIN</button><button type="button" class="btn" data-sa="out">Cerrar sesión</button></div>`
    : HAS_CLOUD ? `<div class="sec"><span>Guardar en la nube</span></div>
    <button type="button" class="choice" data-sa="migrate"><span class="emo">☁️</span><span><b>Crear usuario y PIN</b><small>Tus datos se guardan en la nube y puedes entrar desde cualquier celular.</small></span></button>` : ''}`,
  {
    onMount(f, close) {
      const paint = () => { const em = f.elements.emoji.value, v = f.elements.name.value.trim(); $('#pav', f).innerHTML = em ? `<span class="aemo">${esc(em)}</span>` : v ? esc(initials(v)) : userSvg; };
      f.elements.name.addEventListener('input', paint);
      f.addEventListener('click', e => {
        const em = e.target.closest('[data-emo]');
        if (em) { f.elements.emoji.value = em.dataset.emo; f.querySelectorAll('[data-emo]').forEach(x => x.classList.toggle('on', x === em)); paint(); return; }
        const b = e.target.closest('[data-sa]'); if (!b) return;
        close();
        if (b.dataset.sa === 'pin') setTimeout(pinSheet, 200);
        if (b.dataset.sa === 'out') setTimeout(() => { if (confirm('¿Cerrar sesión en este celular? Tus datos quedan guardados en la nube.')) signOut(); }, 200);
        if (b.dataset.sa === 'migrate') { AUTH.migrate = true; AUTH.mode = 'signup'; render(); window.scrollTo(0, 0); }
      });
    },
    onSubmit(f) { S.profile.name = fv(f, 'name').trim(); S.profile.emoji = fv(f, 'emoji'); save(); render(); toast(firstName() ? `¡Listo, ${firstName()}!` : 'Listo'); },
  });
}

/* ---------- hojas (formularios) ---------- */
function openSheet(title, body, { onMount, onSubmit, submitLabel } = {}) {
  const w = document.createElement('div');
  w.className = 'sheet-wrap';
  w.innerHTML = `<div class="sheet-backdrop" data-close></div><form class="sheet" novalidate autocomplete="off"><div class="sheet-grab"></div>
    <div class="sheet-head"><button type="button" class="link" data-close>Cancelar</button><h2>${esc(title)}</h2>
    ${onSubmit ? `<button class="link strong" type="submit">${submitLabel || 'Guardar'}</button>` : '<span style="min-width:72px"></span>'}</div>
    <div class="sheet-body">${body}</div></form>`;
  document.body.appendChild(w);
  requestAnimationFrame(() => requestAnimationFrame(() => w.classList.add('open')));
  const form = $('form', w);
  const close = () => { w.classList.remove('open'); setTimeout(() => w.remove(), 260); };
  w.addEventListener('click', e => { if (e.target.closest('[data-close]')) close(); });
  form.addEventListener('submit', e => { e.preventDefault(); if (onSubmit && onSubmit(form) !== false) close(); });
  if (onMount) onMount(form, close);
  return close;
}
const fv = (f, n) => (f.elements[n] ? f.elements[n].value : '');

function addSheet(date) {
  const d = date || fromDay(today());
  const close = openSheet('Agregar', `
    <button type="button" class="choice" data-sa="gasto"><span class="emo">🛒</span><span><b>Gasto que ya hice</b><small>Mercado, gasolina, una salida… baja de lo libre de la quincena.</small></span></button>
    <button type="button" class="choice" data-sa="pago"><span class="emo">🧾</span><span><b>Pago por hacer</b><small>Una vez o que se repite: renta, luz, crédito, suscripción…</small></span></button>
    <button type="button" class="choice" data-sa="ingreso"><span class="emo">💵</span><span><b>Ingreso</b><small>Sueldo, un pago extra, un reembolso…</small></span></button>
    <button type="button" class="choice" data-sa="goal"><span class="emo">🐷</span><span><b>Meta de ahorro</b><small>Junta una cantidad para una fecha, poco a poco cada quincena.</small></span></button>
    ${S.accounts.length > 1 ? `<button type="button" class="choice" data-sa="transfer"><span class="emo">⇄</span><span><b>Pasar entre cuentas</b><small>Del banco al efectivo, a la tarjeta…</small></span></button>` : ''}`,
  {
    onMount(f, close) {
      f.addEventListener('click', e => {
        const b = e.target.closest('[data-sa]'); if (!b) return;
        close();
        setTimeout(() => ({ gasto: () => gastoSheet(null, d), pago: () => itemSheet(null, 'out', { date: d }), ingreso: () => itemSheet(null, 'in', { date: d }), goal: () => goalSheet(null), transfer: () => transferSheet() })[b.dataset.sa](), 180);
      });
    },
  });
  return close;
}

function catOptions(kind, sel) {
  return (kind === 'in' ? CAT_IN : CAT_OUT).map(([c, e]) => `<option value="${c}" ${c === sel ? 'selected' : ''}>${e} ${c}</option>`).join('');
}
function subOptions(cat, sel) {
  const s = SUBS[cat] || [];
  return `<option value="">Sin especificar</option>` + s.map(x => `<option value="${esc(x)}" ${x === sel ? 'selected' : ''}>${emo(cat, x)} ${esc(x)}</option>`).join('');
}
/* Mantiene la lista de subcategorías al día con la categoría elegida. */
function wireSub(f, kindOf = () => 'out') {
  const sync = () => {
    const c = f.elements.category.value, has = kindOf() === 'out' && (SUBS[c] || []).length > 0;
    f.querySelector('[data-subf]').hidden = !has;
  };
  f.elements.category.addEventListener('change', () => { f.elements.sub.innerHTML = subOptions(f.elements.category.value, ''); sync(); f.dispatchEvent(new Event('subchange')); });
  f.elements.sub.addEventListener('change', () => f.dispatchEvent(new Event('subchange')));
  sync();
  return sync;
}

function itemSheet(it, kind = 'out', opts = {}) {
  const isNew = !it;
  const t = today();
  if (!it) {
    const type = opts.once ? 'once' : opts.type || (kind === 'in' ? 'biweekly' : 'monthly');
    const t = opts.date ? toDay(opts.date) : today();
    it = { kind, name: opts.name || '', amount: '', category: kind === 'in' ? 'Salario' : opts.category || 'Casa', sub: opts.sub || '', accountId: S.accounts[0] ? S.accounts[0].id : '',
      rec: { type, date: fromDay(t), day: parts(t).d, days: [1, 15], end: null, count: null }, flexible: false, primary: false, notes: '' };
  }
  const r = it.rec, endMode = r.count ? 'count' : r.end ? 'date' : 'never';
  const days = r.days || [1, 15];
  openSheet(isNew ? (kind === 'in' ? 'Nuevo ingreso' : 'Nuevo pago') : 'Editar', `
    <div class="seg" role="tablist"><button type="button" data-k="out" class="${it.kind === 'out' ? 'on' : ''}">Pago</button><button type="button" data-k="in" class="${it.kind === 'in' ? 'on' : ''}">Ingreso</button></div>
    <input type="hidden" name="kind" value="${it.kind}">
    <div class="group">
      <label class="field"><span>Nombre</span><input name="name" value="${esc(it.name)}" placeholder="Renta, luz, celular…"></label>
      <label class="field"><span>Monto</span><input name="amount" inputmode="decimal" value="${it.amount === '' ? '' : it.amount}" placeholder="0.00"></label>
      <label class="field"><span>Frecuencia</span><select name="type">${FREQ.map(f => `<option value="${f[0]}" ${f[0] === r.type ? 'selected' : ''}>${f[1]}</option>`).join('')}</select></label>
      <label class="field" data-only="monthly bimonthly"><span>Día del mes <small class="fhint">31 = último día</small></span><input name="day" type="number" min="1" max="31" inputmode="numeric" value="${r.day || parts(toDay(r.date)).d}"></label>
      <div class="field" data-only="semimonthly"><span>Días del mes</span><div class="pair"><input name="d1" type="number" min="1" max="31" inputmode="numeric" value="${days[0]}"><input name="d2" type="number" min="1" max="31" inputmode="numeric" value="${days[1]}"></div></div>
      <label class="field"><span data-datelbl>Fecha</span><input type="date" name="date" value="${r.date}"></label>
      <label class="field" data-not="once"><span>Termina</span><select name="endMode">
        <option value="never" ${endMode === 'never' ? 'selected' : ''}>Nunca</option><option value="date" ${endMode === 'date' ? 'selected' : ''}>En una fecha</option><option value="count" ${endMode === 'count' ? 'selected' : ''}>Después de N pagos</option></select></label>
      <label class="field" data-end="date"><span>Último día</span><input type="date" name="end" value="${r.end || ''}"></label>
      <label class="field" data-end="count"><span>Número de pagos</span><input type="number" name="count" min="1" inputmode="numeric" value="${r.count || ''}"></label>
    </div>
    <div class="group">
      <label class="field"><span>Categoría</span><select name="category">${catOptions(it.kind, it.category)}</select></label>
      <label class="field" data-subf><span>Subcategoría</span><select name="sub">${subOptions(it.category, it.sub)}</select></label>
      <label class="field"><span>${it.kind === 'in' ? 'Entra a' : 'Sale de'}</span><select name="accountId">${accOptions(it.accountId)}</select></label>
      <label class="toggle" data-kind="out"><input type="checkbox" name="flexible" ${it.flexible ? 'checked' : ''}><span><b>Se puede dividir entre quincenas</b><small>Para balancear: se aparta una parte en la quincena anterior al vencimiento.</small></span></label>
      <label class="toggle" data-kind="in"><input type="checkbox" name="maybe" ${it.maybe ? 'checked' : ''}><span><b>🎯 Ingreso no seguro</b><small>Bonos, comisiones, propinas: se ve en cada quincena pero no suma hasta que lo marques como recibido, fecha por fecha.</small></span></label>
      <label class="toggle" data-kind="in" data-primf><input type="checkbox" name="primary" ${it.primary ? 'checked' : ''}><span><b>Este ingreso marca mis quincenas</b><small>Cada vez que te pagan empieza una quincena nueva.</small></span></label>
      <label class="field"><span>Notas</span><textarea name="notes" rows="2" placeholder="Opcional">${esc(it.notes || '')}</textarea></label>
    </div>
    <div class="group" data-not="once">
      <label class="toggle"><input type="checkbox" name="paused" ${it.pause && isPaused(it) ? 'checked' : ''}><span><b>⏸️ Pausar</b><small>Mientras esté pausado no aparece en las quincenas ni en los totales. No se borra.</small></span></label>
      <label class="field" data-pausef><span>Reactivar el</span><input type="date" name="pauseUntil" value="${it.pause && it.pause.from && pauseRange(it)[1] !== Infinity ? it.pause.until : ''}" placeholder="Opcional"></label>
    </div>
    ${!isNew ? `<button type="button" class="btn danger block" data-sa="delete">Eliminar</button>` : ''}`,
  {
    onMount(f, close) {
      const syncSub = wireSub(f, () => f.elements.kind.value);
      const sync = () => {
        syncSub();
        const type = f.elements.type.value, k = f.elements.kind.value, em = f.elements.endMode.value;
        f.querySelectorAll('[data-only]').forEach(el => { el.hidden = !el.dataset.only.split(' ').includes(type); });
        { const pf = f.querySelector('[data-pausef]'); if (pf) pf.hidden = !f.elements.paused.checked; }
        f.querySelectorAll('[data-not]').forEach(el => { el.hidden = el.dataset.not === type; });
        f.querySelectorAll('[data-end]').forEach(el => { el.hidden = type === 'once' || el.dataset.end !== em; });
        f.querySelectorAll('[data-kind]').forEach(el => { el.hidden = el.dataset.kind !== k; });
        { const pm = f.querySelector('[data-primf]'); if (pm && k === 'in') pm.hidden = f.elements.maybe.checked; }
        $('[data-datelbl]', f).textContent = { once: 'Fecha', weekly: 'Primera fecha', biweekly: 'Primera fecha', monthly: 'Empieza desde', bimonthly: 'Primer pago', semimonthly: 'Empieza desde', yearly: 'Fecha' }[type];
      };
      f.addEventListener('change', e => {
        if (e.target.name === 'date' && ['monthly', 'bimonthly'].includes(f.elements.type.value)) f.elements.day.value = parts(toDay(e.target.value)).d;
        sync();
      });
      f.addEventListener('click', e => {
        const s = e.target.closest('[data-k]');
        if (s) {
          f.elements.kind.value = s.dataset.k;
          f.querySelectorAll('[data-k]').forEach(b => b.classList.toggle('on', b === s));
          f.elements.category.innerHTML = catOptions(s.dataset.k, s.dataset.k === 'in' ? 'Salario' : 'Casa');
          f.elements.sub.innerHTML = subOptions(f.elements.category.value, '');
          sync();
        }
        if (e.target.closest('[data-sa="delete"]')) {
          if (!confirm(`¿Eliminar “${it.name}”? Se quita de todas las quincenas. Los movimientos ya registrados en las cuentas se quedan.`)) return;
          S.items = S.items.filter(x => x.id !== it.id);
          for (const k of Object.keys(S.ov)) if (k.startsWith(it.id + '|')) delete S.ov[k];
          for (const k of Object.keys(S.done)) if (k.startsWith(it.id + '|')) delete S.done[k];
          save(); close(); render(); toast('Eliminado');
        }
      });
      sync();
      if (isNew) setTimeout(() => f.elements.name.focus(), 300);
    },
    onSubmit(f) {
      const name = fv(f, 'name').trim(), amount = num(fv(f, 'amount')), type = fv(f, 'type'), date = fv(f, 'date');
      if (!name) { toast('Ponle un nombre'); return false; }
      if (!(amount > 0)) { toast('Escribe el monto'); return false; }
      if (!date) { toast('Elige la fecha'); return false; }
      const em = fv(f, 'endMode');
      const rec = { type, date, day: null, days: null, end: null, count: null };
      if (type === 'monthly' || type === 'bimonthly') rec.day = Math.min(31, Math.max(1, parseInt(fv(f, 'day'), 10) || parts(toDay(date)).d));
      if (type === 'semimonthly') rec.days = [fv(f, 'd1'), fv(f, 'd2')].map(x => Math.min(31, Math.max(1, parseInt(x, 10) || 1))).sort((a, b) => a - b);
      if (type !== 'once' && em === 'date') { rec.end = fv(f, 'end') || null; if (!rec.end) { toast('Elige el último día'); return false; } }
      if (type !== 'once' && em === 'count') { rec.count = parseInt(fv(f, 'count'), 10) || null; if (!rec.count) { toast('¿Cuántos pagos?'); return false; } }
      const k = fv(f, 'kind');
      const data = { kind: k, name, amount, category: fv(f, 'category'), sub: k === 'out' ? fv(f, 'sub') : '', accountId: fv(f, 'accountId') || null, rec,
        flexible: k === 'out' && f.elements.flexible.checked, maybe: k === 'in' && f.elements.maybe.checked, primary: k === 'in' && !f.elements.maybe.checked && f.elements.primary.checked, notes: fv(f, 'notes').trim() };
      const wantPause = type !== 'once' && f.elements.paused.checked;
      let until = fv(f, 'pauseUntil') || null;
      if (wantPause && until && toDay(until) <= today()) { toast('La fecha para reactivar tiene que ser después de hoy'); return false; }
      data.pause = wantPause ? { from: (it.pause && isPaused(it) && it.pause.from) || fromDay(today()), until } : null;
      if (isNew) S.items.push({ id: uid(), createdAt: new Date().toISOString(), ...data });
      else Object.assign(S.items.find(x => x.id === it.id), data);
      const target = isNew ? S.items[S.items.length - 1] : S.items.find(x => x.id === it.id);
      if (target.primary) S.items.forEach(x => { if (x !== target) x.primary = false; });
      if (k === 'in' && !S.items.some(x => x.primary) && type !== 'once' && type !== 'yearly') target.primary = true;
      if (!S.settings.planStart) alignPlanStart();
      S.settings.onboarded = true;
      save(); render(); toast(isNew ? 'Guardado' : 'Cambios guardados');
    },
  });
}

/* ⚖️ Balancear carga: repartir a mano un pago dividido entre sus quincenas (el total no cambia). */
function allocInfo(l) {
  if (l.kind !== 'out' || !l.it.flexible || !S.settings.balance || l.carried) return null;
  const N = Math.max(1, S.settings.split | 0), t = today();
  const pi = PLAN.findIndex(p => l.due >= p.start && l.due <= p.end); if (pi < 0) return null;
  const curI = PLAN.findIndex(p => t >= p.start && t <= p.end);
  const lo = Math.max(0, pi - N + 1, curI >= 0 && pi >= curI ? curI : 0);
  if (pi - lo < 1) return null;
  const partIn = j => { const x = PLAN[j].lines.find(y => y.key === l.key && y.kind === 'out'); return x ? x.part : 0; };
  let fixed = 0;
  for (let j = Math.max(0, pi - N + 1); j < lo; j++) fixed += partIn(j);
  const rows = []; for (let j = lo; j <= pi; j++) rows.push({ j, k: fromDay(PLAN[j].start), p: PLAN[j], v: partIn(j) });
  return { rows, total: round2(l.amount - fixed), fixed: round2(fixed), pi, manual: !!(S.ov[l.key] || {}).alloc };
}
function allocBlock(l) {
  const A = allocInfo(l); if (!A) return '';
  return `<details class="alloc" ${A.manual ? 'open' : ''}><summary class="btn soft block">⚖️ Balancear carga de este pago</summary>
    <p class="hint">Si en una quincena te entra más (un bono, horas extra), pon más ahí: la otra parte se ajusta sola. El total sigue siendo ${money(A.total)}${A.fixed ? ` (ya apartaste ${money(A.fixed)} antes)` : ''}.</p>
    <div class="group">${A.rows.map(r => `<label class="field"><span>${r.j === A.pi ? 'Pagar' : 'Apartar'} · ${fds(r.p.start)}<small class="fhint">recibes ${money(r.p.income)}</small></span><input data-alloc="${r.k}" inputmode="decimal" value="${r.v}"></label>`).join('')}</div>
    <div class="alloc-msg" id="allocMsg">Total: <b>${money(A.total)}</b> ✓</div>
    <div class="btn-row"><button type="button" class="btn primary" data-sa="allocSave">Guardar reparto</button>${A.manual ? '<button type="button" class="btn" data-sa="allocAuto">Volver al automático</button>' : ''}</div>
  </details>`;
}
function lineSheet(l) {
  const it = l.it, ov = S.ov[l.key] || {}, done = !!S.done[l.pk], half = isPartial(l);
  const action = l.kind === 'in' ? 'recibido' : l.split && !l.isDue ? 'apartado' : 'pagado';
  const dtx = done && markTx(l), marked = dtx ? Math.abs(dtx.amount) : null;
  const differs = marked != null && Math.abs(marked - l.part) >= 0.01;
  openSheet(lineName(l), `
    <div class="summary">
      <div class="n num">${emo(it.category, it.sub)} ${money(differs ? marked : l.skip ? 0 : l.part)}</div>
      ${differs ? `<div class="m">Marcaste como ${action} <b>${money(marked)}</b> el ${fd(toDay(dtx.date))}. El ${l.kind === 'in' ? 'ingreso' : 'pago'} ahora es de <b>${money(l.part)}</b>${l.split ? ' (esta parte)' : ''}${half ? `: <b>faltan ${money(round2(l.part - marked))}</b>.` : '.'}</div>` : ''}
      <div class="m">${l.kind === 'in' ? 'Fecha' : 'Vence'} ${fd(l.due)}${l.split ? ` · Total ${money(l.amount)} · parte ${l.partNo} de ${l.parts}` : ''}</div>
      ${l.split && !l.isDue ? `<div class="m">En esta quincena <b>apartas</b> esta parte para pagarlo completo el ${fd(l.due)}.</div>` : ''}
      ${it.notes ? `<div class="m">📝 ${esc(it.notes)}</div>` : ''}
    </div>
    ${l.skip ? '' : half ? `<button type="button" class="btn primary block" data-sa="toggle">Marcar lo que falta (${money(round2(l.part - marked))})</button>
      <button type="button" class="btn block" data-sa="unmark">Desmarcar todo</button>`
      : `<button type="button" class="btn ${done ? '' : 'primary'} block" data-sa="toggle">${done ? 'Desmarcar (no está ' + action + ')' : 'Marcar como ' + action}</button>`}
    <button type="button" class="choice edit-choice" data-sa="edit"><span class="emo">✏️</span><span><b>Editar este ${l.kind === 'in' ? 'ingreso' : 'pago'}</b><small>Monto, frecuencia, fecha, categoría o cuenta. El cambio vale para todas las fechas.</small></span>${chev('r')}</button>
    ${l.carried && !done ? `<button type="button" class="btn block" data-sa="prepaid">Ya estaba pagado (no descontar del saldo)</button>
    <p class="hint">Vencía el ${fd(l.due)}, antes de que empezaras a usar la app. Si ya lo habías pagado, toca este botón y desaparece de la quincena.</p>` : ''}
    ${allocBlock(l)}
    <div class="sec"><span>Cambiar solo esta vez (${fds(l.due)})</span></div>
    <div class="group">
      <label class="field"><span>Monto</span><input name="amount" inputmode="decimal" value="${ov.amount != null ? ov.amount : ''}" placeholder="${it.amount}"></label>
      <label class="toggle"><input type="checkbox" name="skip" ${ov.skip ? 'checked' : ''}><span><b>Omitir esta vez</b><small>No cuenta en esta fecha.</small></span></label>
      ${it.kind === 'out' && it.flexible ? `<label class="toggle"><input type="checkbox" name="noSplit" ${ov.noSplit ? 'checked' : ''}><span><b>No dividir esta vez</b><small>Se paga completo en la quincena donde vence.</small></span></label>` : ''}
    </div>
    <p class="hint">Útil para la luz o el gas, que cambian cada mes. Para guardar este cambio toca <b>Guardar</b> arriba.</p>`,
  {
    submitLabel: 'Guardar',
    onMount(f, close) {
      const A = allocInfo(l);
      if (A) {
        const ins = [...f.querySelectorAll('[data-alloc]')], msg = $('#allocMsg', f);
        const check = () => {
          const sum = round2(ins.reduce((s2, x) => s2 + num(x.value), 0)), d = round2(A.total - sum);
          msg.innerHTML = Math.abs(d) < 0.01 ? `Total: <b>${money(A.total)}</b> ✓` : d > 0 ? `<span class="neg">Faltan ${money(d)} para completar ${money(A.total)}</span>` : `<span class="neg">Te pasaste por ${money(-d)}</span>`;
          return Math.abs(d) < 0.01;
        };
        f.addEventListener('input', e => {
          const el = e.target.closest('[data-alloc]'); if (!el) return;
          const others = ins.filter(x => x !== el), target = others[others.length - 1];
          const rest = round2(A.total - num(el.value) - others.filter(x => x !== target).reduce((s2, x) => s2 + num(x.value), 0));
          target.value = withSym(rest >= 0 ? rest : 0);
          check();
        });
        f._allocOk = check;
      }
      f.addEventListener('click', e => {
        const b = e.target.closest('[data-sa]'); if (!b) return;
        if (b.dataset.sa === 'allocSave') {
          if (!f._allocOk()) { toast('El reparto tiene que sumar el total'); return; }
          const alloc = {}; f.querySelectorAll('[data-alloc]').forEach(x => { alloc[x.dataset.alloc] = num(x.value); });
          S.ov[l.key] = { ...(S.ov[l.key] || {}), alloc }; save(); close(); render(); toast('Reparto guardado ⚖️'); return;
        }
        if (b.dataset.sa === 'allocAuto') { const o2 = { ...(S.ov[l.key] || {}) }; delete o2.alloc; if (Object.keys(o2).length) S.ov[l.key] = o2; else delete S.ov[l.key]; save(); close(); render(); toast('Reparto automático'); return; }
        if (b.dataset.sa === 'toggle') { close(); toggleLine(l.pk); }
        if (b.dataset.sa === 'unmark') { close(); toggleLine(l.pk, { unmark: true }); }
        if (b.dataset.sa === 'edit') { close(); setTimeout(() => itemSheet(it), 180); }
        if (b.dataset.sa === 'prepaid') { S.ov[l.key] = { ...(S.ov[l.key] || {}), prepaid: true }; save(); close(); render(); toast('Listo: no se descuenta'); }
      });
    },
    onSubmit(f) {
      const a = fv(f, 'amount').trim();
      const o = {};
      if (a) o.amount = num(a);
      if (f.elements.skip.checked) o.skip = true;
      if (f.elements.noSplit && f.elements.noSplit.checked) o.noSplit = true;
      const prev = S.ov[l.key] || {};
      if (prev.alloc) o.alloc = prev.alloc;
      if (prev.prepaid) o.prepaid = true;
      if (Object.keys(o).length) S.ov[l.key] = o; else delete S.ov[l.key];
      save(); render();
    },
  });
}

function gastoSheet(tx, date, preset = {}) {
  const isNew = !tx;
  tx = tx || { note: '', amount: 0, date: date || fromDay(today()), accountId: S.accounts[0] ? S.accounts[0].id : null, category: 'Comida', sub: 'Mercado', ...preset };
  const quick = [['Comida', 'Mercado'], ['Transporte', 'Gasolina'], ['Comida', 'Restaurantes'], ['Salud', 'Farmacia'], ['Personal', 'Ropa'], ['Salidas', 'Diversión']];
  openSheet(isNew ? 'Registrar gasto' : 'Gasto', `
    ${isNew ? `<div class="quick">${quick.map(([c, s]) => `<button type="button" data-q="${c}|${s}" class="${tx.category === c && tx.sub === s ? 'on' : ''}">${emo(c, s)} ${s}</button>`).join('')}</div>` : ''}
    <div class="group">
      <label class="field"><span>Monto</span><input name="amount" inputmode="decimal" value="${tx.amount ? Math.abs(tx.amount) : ''}" placeholder="0.00"></label>
      <label class="field"><span>Qué fue</span><input name="note" value="${esc(tx.note)}" placeholder="Opcional"></label>
      <label class="field"><span>Fecha</span><input type="date" name="date" value="${tx.date}"></label>
      <label class="field"><span>Categoría</span><select name="category">${catOptions('out', tx.category)}</select></label>
      <label class="field" data-subf><span>Subcategoría</span><select name="sub">${subOptions(tx.category, tx.sub)}</select></label>
      <label class="field" data-gal><span>Galones</span><input name="gal" data-nomoney inputmode="decimal" value="${tx.gal || ''}" placeholder="Opcional"></label>
      <label class="field"><span>Pagado con</span><select name="accountId">${accOptions(tx.accountId)}</select></label>
    </div>
    <p class="hint">Se resta de lo libre de la quincena en esa fecha y del saldo de la cuenta.</p>
    ${!isNew ? `<button type="button" class="btn danger block" data-sa="delete">Eliminar gasto</button>` : ''}`,
  {
    onMount(f, close) {
      const gal = () => { f.querySelector('[data-gal]').hidden = !(f.elements.category.value === 'Transporte' && f.elements.sub.value === 'Gasolina'); };
      wireSub(f);
      f.addEventListener('subchange', gal); gal();
      f.addEventListener('click', e => {
        const q = e.target.closest('[data-q]');
        if (q) {
          const [c, s] = q.dataset.q.split('|');
          f.elements.category.value = c; f.elements.category.dispatchEvent(new Event('change'));
          f.elements.sub.value = s; f.elements.sub.dispatchEvent(new Event('change'));
          f.querySelectorAll('[data-q]').forEach(b => b.classList.toggle('on', b === q));
          f.elements.amount.focus();
          return;
        }
        if (!e.target.closest('[data-sa="delete"]')) return;
        S.tx = S.tx.filter(x => x.id !== tx.id); save(); close(); render(); toast('Gasto eliminado');
      });
      if (isNew) setTimeout(() => f.elements.amount.focus(), 300);
    },
    onSubmit(f) {
      const amount = num(fv(f, 'amount'));
      if (!(amount > 0)) { toast('Escribe el monto'); return false; }
      const cat = fv(f, 'category'), sub = fv(f, 'sub'), g = num(fv(f, 'gal'));
      const data = { note: fv(f, 'note').trim() || sub || cat, amount: -amount, date: fv(f, 'date') || fromDay(today()), category: cat, sub,
        gal: cat === 'Transporte' && sub === 'Gasolina' && g > 0 ? g : null, accountId: fv(f, 'accountId') || null, kind: 'gasto' };
      if (isNew) S.tx.push({ id: uid(), ...data }); else Object.assign(S.tx.find(x => x.id === tx.id), data);
      save(); render(); toast('Gasto guardado');
    },
  });
}

function accountSheet(a, preset = {}) {
  const isNew = !a;
  a = a || { name: '', type: preset.type || 'banco', initial: 0 };
  const isCard = a.type === 'tarjeta', c = !isNew && isCard ? cardInfo(a) : null;
  const list = isNew ? [] : S.tx.filter(t => t.accountId === a.id).sort((x, y) => y.date.localeCompare(x.date));
  openSheet(isNew ? (isCard ? 'Nueva tarjeta' : 'Nueva cuenta') : a.name, `
    ${!isNew ? (c ? `<div class="summary"><div class="m">Debes</div><div class="n num" style="color:${c.owe > 0 ? 'var(--red)' : 'inherit'}">${money(c.owe)}</div>
        ${c.lim ? `<div class="m">Disponible ${money(c.avail)} de ${money(c.lim)}</div><div class="progress"><i style="width:${c.pct}%;background:var(--red)"></i></div>` : ''}</div>`
      : `<div class="summary"><div class="m">Saldo</div><div class="n num">${money(balance(a.id))}</div></div>`) : ''}
    <div class="group">
      <label class="field"><span>Nombre</span><input name="name" value="${esc(a.name)}" placeholder="${isCard ? 'Visa TD, Mastercard…' : 'Banco, efectivo…'}"></label>
      <label class="field"><span>Tipo</span><select name="type">${ACC_TYPES.map(t => `<option value="${t[0]}" ${t[0] === a.type ? 'selected' : ''}>${t[2]} ${t[1]}</option>`).join('')}</select></label>
      ${isNew ? `<label class="field"><span data-initlbl>${isCard ? 'Debes hoy' : 'Saldo de hoy'}</span><input name="initial" inputmode="decimal" placeholder="0.00"></label>` : ''}
      <label class="field" data-cardf><span>Cupo</span><input name="limit" inputmode="decimal" value="${a.limit || ''}" placeholder="Opcional"></label>
      <label class="field" data-cardf><span>Día de pago</span><input name="payDay" type="number" min="1" max="31" inputmode="numeric" value="${a.payDay || ''}" placeholder="Opcional"></label>
    </div>
    ${isNew ? `<p class="hint" data-cardf>Lo que pagues con la tarjeta (al registrar un gasto o un pago) sube la deuda. Cuando la pagues desde el banco, usa “Pagar tarjeta”.</p>` : `
    <div class="btn-row">${c ? `<button type="button" class="btn soft" data-sa="payCard">Pagar tarjeta</button><button type="button" class="btn" data-sa="adjust">Corregir deuda</button>`
      : `<button type="button" class="btn soft" data-sa="adjust">Ajustar saldo</button>${S.accounts.length > 1 ? '<button type="button" class="btn" data-sa="transfer">Pasar dinero</button>' : ''}`}</div>
    <div class="sec"><span>Movimientos</span></div><div class="list">${txRows(list.slice(0, 60), false)}</div>
    <button type="button" class="btn danger block" data-sa="delete" style="margin-top:18px">Eliminar cuenta</button>`}`,
  {
    onMount(f, close) {
      const syncType = () => {
        const card = f.elements.type.value === 'tarjeta';
        f.querySelectorAll('[data-cardf]').forEach(el => { el.hidden = !card; });
        const l = f.querySelector('[data-initlbl]'); if (l) l.textContent = card ? 'Debes hoy' : 'Saldo de hoy';
      };
      f.elements.type.addEventListener('change', syncType); syncType();
      f.addEventListener('click', e => {
        const b = e.target.closest('[data-sa],[data-act="tx"]'); if (!b) return;
        if (b.dataset.act === 'tx') { close(); setTimeout(() => txSheet(S.tx.find(x => x.id === b.dataset.id)), 180); return; }
        if (b.dataset.sa === 'payCard') { close(); setTimeout(() => transferSheet(null, a.id), 180); return; }
        if (b.dataset.sa === 'adjust') {
          const v = prompt(isCard ? `¿Cuánto debes hoy en “${a.name}”?` : `Saldo real de “${a.name}” hoy:`, isCard ? cardInfo(a).owe : balance(a.id));
          if (v == null) return;
          const target = isCard ? -Math.abs(num(v)) : num(v);
          const diff = round2(target - balance(a.id));
          delete a.needsBalance;
          if (Math.abs(diff) >= 0.005) S.tx.push({ id: uid(), date: fromDay(today()), amount: diff, accountId: a.id, kind: 'ajuste', note: 'Ajuste de saldo' });
          save(); close(); render(); toast('Saldo guardado');
        }
        if (b.dataset.sa === 'transfer') { close(); setTimeout(() => transferSheet(a.id), 180); }
        if (b.dataset.sa === 'delete') {
          if (!confirm(`¿Eliminar la cuenta “${a.name}” y sus ${list.length} movimientos?`)) return;
          const gone = new Set(list.map(t => t.id));
          S.tx = S.tx.filter(t => !gone.has(t.id));
          for (const k of Object.keys(S.done)) if (gone.has(S.done[k])) delete S.done[k];
          S.accounts = S.accounts.filter(x => x.id !== a.id);
          S.items.forEach(i => { if (i.accountId === a.id) i.accountId = null; });
          save(); close(); render(); toast('Cuenta eliminada');
        }
      });
    },
    onSubmit(f) {
      const name = fv(f, 'name').trim();
      if (!name) { toast('Ponle un nombre'); return false; }
      const type = fv(f, 'type'), card = type === 'tarjeta';
      const extra = card ? { limit: num(fv(f, 'limit')) || null, payDay: Math.min(31, Math.max(0, parseInt(fv(f, 'payDay'), 10) || 0)) || null } : { limit: null, payDay: null };
      if (isNew) {
        const ini = num(fv(f, 'initial'));
        S.accounts.push({ id: uid(), name, type, initial: card ? -Math.abs(ini) : ini, ...extra });
      } else Object.assign(S.accounts.find(x => x.id === a.id), { name, type, ...extra });
      save(); render(); toast(card ? 'Tarjeta guardada' : 'Cuenta guardada');
    },
  });
}

function transferSheet(fromId, toId) {
  if (S.accounts.length < 2) { toast('Necesitas otra cuenta para pagar la tarjeta'); return; }
  const to = toId || null;
  const from = fromId || (S.accounts.find(a => a.id !== to && a.type !== 'tarjeta') || S.accounts.find(a => a.id !== to)).id;
  const dest = to || (S.accounts.find(a => a.id !== from) || {}).id;
  const card = S.accounts.find(a => a.id === dest && a.type === 'tarjeta'), owe = card ? cardInfo(card).owe : 0;
  openSheet(card && toId ? 'Pagar tarjeta' : 'Pasar dinero', `
    <div class="group">
      <label class="field"><span>Desde</span><select name="from">${accOptions(from, false)}</select></label>
      <label class="field"><span>Hacia</span><select name="to">${accOptions(dest, false)}</select></label>
      <label class="field"><span>Monto</span><input name="amount" inputmode="decimal" value="${card && toId && owe > 0 ? owe : ''}" placeholder="0.00"></label>
      <label class="field"><span>Fecha</span><input type="date" name="date" value="${fromDay(today())}"></label>
    </div>
    <p class="hint">No cuenta como gasto: solo mueve plata de una cuenta a otra (por ejemplo, pagar la tarjeta desde el banco).</p>`,
  {
    onSubmit(f) {
      const a = fv(f, 'from'), b = fv(f, 'to'), amount = num(fv(f, 'amount')), date = fv(f, 'date') || fromDay(today());
      if (a === b) { toast('Elige dos cuentas distintas'); return false; }
      if (!(amount > 0)) { toast('Escribe el monto'); return false; }
      const g = uid();
      S.tx.push({ id: uid(), group: g, date, amount: -amount, accountId: a, kind: 'transfer', note: 'A ' + accName(b) });
      S.tx.push({ id: uid(), group: g, date, amount, accountId: b, kind: 'transfer', note: 'Desde ' + accName(a) });
      save(); render(); toast('Listo');
    },
  });
}

function txSheet(tx) {
  if (!tx) return;
  if (tx.kind === 'gasto') return gastoSheet(tx);
  openSheet('Movimiento', `
    <div class="summary"><div class="n num">${money(tx.amount, true)}</div><div class="m">${esc(tx.note || '')}</div><div class="m">${fd(toDay(tx.date))} · ${esc(accName(tx.accountId))}</div></div>
    <p class="hint">${tx.ref ? 'Se creó al marcar un pago o ingreso. Si lo eliminas, ese pago vuelve a quedar pendiente.' : ''}</p>
    <button type="button" class="btn danger block" data-sa="delete">Eliminar movimiento</button>`,
  {
    onMount(f, close) {
      f.addEventListener('click', e => {
        if (!e.target.closest('[data-sa="delete"]')) return;
        const gone = new Set(S.tx.filter(x => x.id === tx.id || (tx.group && x.group === tx.group)).map(x => x.id));
        S.tx = S.tx.filter(x => !gone.has(x.id));
        for (const k of Object.keys(S.done)) if (gone.has(S.done[k])) delete S.done[k];
        for (const g of S.goals) g.log = g.log.filter(x => !(x.tx || []).some(id => gone.has(id)));
        save(); close(); render(); toast('Movimiento eliminado');
      });
    },
  });
}

/* ---------- respaldo ---------- */
async function exportData() {
  const name = `mis-cuentas-${fromDay(today())}.json`;
  const data = JSON.stringify({ app: 'mis-cuentas', exportedAt: new Date().toISOString(), ...S }, null, 2);
  const file = new File([data], name, { type: 'application/json' });
  const mark = () => { S.settings.lastBackup = fromDay(today()); save(); render(); toast('Respaldo listo'); };
  try {
    if (navigator.canShare && navigator.canShare({ files: [file] })) { await navigator.share({ files: [file], title: 'Respaldo Mis Cuentas' }); mark(); return; }
  } catch (e) { if (e && e.name === 'AbortError') return; }
  const a = document.createElement('a');
  a.href = URL.createObjectURL(file); a.download = name; document.body.appendChild(a); a.click();
  setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 1500);
  mark();
}
$('#importFile').addEventListener('change', async e => {
  const file = e.target.files[0]; e.target.value = '';
  if (!file) return;
  try {
    const obj = JSON.parse(await file.text());
    if (!obj || !Array.isArray(obj.items) || !Array.isArray(obj.accounts)) throw new Error('formato');
    if ((S.items.length || S.accounts.length) && !confirm(`Esto reemplaza lo que tienes ahora por el respaldo (${obj.items.length} pagos/ingresos, ${obj.accounts.length} cuentas). ¿Seguir?`)) return;
    delete obj.app; delete obj.exportedAt;
    S = normalize(obj); S.settings.onboarded = true; save(); SEL = null; VIEW = 'start'; render(); toast('Respaldo importado');
  } catch (err) { toast('Ese archivo no es un respaldo válido'); }
});

/* ---------- eventos ---------- */
document.addEventListener('click', e => {
  if (e.target.closest('.sheet-wrap,.drawer-wrap')) return;
  const el = e.target.closest('[data-act]'); if (!el) return;
  const d = el.dataset;
  switch (d.act) {
    case 'view': go(d.view); break;
    case 'sel': { const i = +d.i; if (i >= 0 && i < PLAN.length) { if (d.go) { navPush(); SEL = i; VIEW = d.go; render(); window.scrollTo(0, 0); } else { SEL = i; render(); } } break; }
    case 'toggle': toggleLine(d.pk); break;
    case 'line': if (LINES[d.pk]) lineSheet(LINES[d.pk]); break;
    case 'add': {
      const byView = {
        accounts: () => accountSheet(null), goals: () => goalSheet(null),
        transport: () => gastoSheet(null, null, { category: 'Transporte', sub: 'Gasolina' }),
        credits: () => itemSheet(null, 'out', { category: 'Créditos', sub: 'Préstamo personal' }),
        subs: () => itemSheet(null, 'out', { category: 'Suscripciones', sub: 'Streaming' }),
        piggy: () => piggySheet(null),
      };
      /* Si se está viendo una quincena, lo nuevo toma una fecha dentro de ella (hoy si es la actual, si no su día de pago). */
      const viewing = VIEW === 'home' && HMODE === 'one' && SEL != null && PLAN[SEL];
      const inView = viewing ? fromDay(Math.min(Math.max(today(), PLAN[SEL].start), PLAN[SEL].end)) : null;
      if (d.date) addSheet(d.date); else if (byView[VIEW]) byView[VIEW](); else addSheet(inView || (VIEW === 'cal' && CALDAY != null ? fromDay(CALDAY) : null));
      break;
    }
    case 'menu': openMenu(); break;
    case 'piggy': piggySheet(S.piggy.find(x => x.id === d.id)); break;
    case 'newPiggy': piggySheet(null, d.where ? { where: d.where } : {}); break;
    case 'pause': { const it = S.items.find(x => x.id === d.id); if (it) setPause(it, true); break; }
    case 'unpause': { const it = S.items.find(x => x.id === d.id); if (it) setPause(it, false); break; }
    case 'balance': balanceSheet(); break;
    case 'goQ': navPush(); HMODE = 'one'; SEL = null; VIEW = 'home'; render(); window.scrollTo(0, 0); break;
    case 'replayEmo': ANIM_T0 = Date.now(); render(); break;
    case 'goNext': navPush(); HMODE = 'next'; VIEW = 'home'; render(); window.scrollTo(0, 0); break;
    case 'goMonth': navPush(); HMODE = 'month'; VIEW = 'home'; render(); window.scrollTo(0, 0); break;
    case 'goMonthNow': navPush(); MON = null; HMODE = 'month'; VIEW = 'home'; render(); window.scrollTo(0, 0); break;
    case 'quickGasto': gastoSheet(null, fromDay(today())); break;
    case 'authMode': AUTH.mode = d.m; AUTH.err = ''; render(); break;
    case 'authCancel': AUTH.migrate = false; AUTH.mode = 'login'; AUTH.err = ''; render(); break;
    case 'useLocal': localStorage.setItem(LOCAL_FLAG, '1'); AUTH.force = false; AUTH.err = ''; render(); break;
    case 'hmode': if (HMODE !== d.m) navPush(); HMODE = d.m; render(); window.scrollTo(0, 0); break;
    case 'openP': navPush(); SEL = +d.i; HMODE = 'one'; VIEW = 'home'; render(); window.scrollTo(0, 0); break;
    case 'navBack': navBack(); break;
    case 'undo': undo(); break;
    case 'navFwd': navFwd(); break;
    case 'refresh':
      sessionStorage.setItem('mc-nav', JSON.stringify({ ...navState(), y: window.scrollY }));
      el.classList.add('spin');
      (SESSION && SYNC.dirty ? push().catch(() => {}) : Promise.resolve()).then(() => location.reload());
      break;
    case 'brief': briefSheet(+d.i); break;
    case 'profile': profileSheet(); break;
    case 'calday': CALDAY = +d.d; render(); break;
    case 'mnav': { const s = shiftMonth(monInit().y, MON.m, +d.n); MON = s; CALDAY = null; render(); break; }
    case 'mnow': MON = null; CALDAY = null; render(); break;
    case 'goal': goalSheet(S.goals.find(x => x.id === d.id)); break;
    case 'newGoal': goalSheet(null); break;
    case 'goalTpl': goalSheet(null, goalTemplates()[d.k]); break;
    case 'quickT': gastoSheet(null, null, { category: 'Transporte', sub: d.s }); break;
    case 'newPreset': itemSheet(null, 'out', { category: d.cat, sub: d.sub }); break;
    case 'newGasto': gastoSheet(null, d.date); break;
    case 'gasto': gastoSheet(S.tx.find(x => x.id === d.id)); break;
    case 'newItem': itemSheet(null, d.kind, { once: !!d.once }); break;
    case 'editItem': itemSheet(S.items.find(x => x.id === d.id)); break;
    case 'account': accountSheet(S.accounts.find(x => x.id === d.id)); break;
    case 'newAccount': accountSheet(null); break;
    case 'newCard': accountSheet(null, { type: 'tarjeta' }); break;
    case 'transfer': transferSheet(); break;
    case 'tx': txSheet(S.tx.find(x => x.id === d.id)); break;
    case 'export': exportData(); break;
    case 'import': $('#importFile').click(); break;
    case 'skipOb': S.settings.onboarded = true; if (!S.settings.planStart) alignPlanStart(); save(); render(); break;
    case 'wipe':
      if (confirm(SESSION ? '¿Borrar TODOS tus datos, también los de la nube? No se puede deshacer.' : '¿Borrar TODOS los datos de este celular? No se puede deshacer (salvo que tengas un respaldo).') && confirm('¿Seguro?')) {
        localStorage.removeItem(dataKey()); S = clone(DEFAULT); if (SESSION) save(); SEL = null; VIEW = 'start'; render(); toast('Datos borrados');
      }
      break;
  }
});
document.addEventListener('toggle', e => {
  const d = e.target; if (!d.matches || !d.matches('details.subcard')) return;
  if (d.open) OPEN_CATS.add(d.dataset.cat); else OPEN_CATS.delete(d.dataset.cat);
}, true);
document.addEventListener('keydown', e => {
  if ((e.key === 'Enter' || e.key === ' ') && e.target.matches('.row[role="button"]')) { e.preventDefault(); e.target.click(); }
});
document.addEventListener('input', e => {
  const k = e.target.dataset && e.target.dataset.calc; if (!k) return;
  CALC[k] = e.target.value;
  const o = $('#calcOut'); if (o) o.innerHTML = calcText();
});
document.addEventListener('change', e => {
  const k = e.target.dataset && e.target.dataset.set; if (!k) return;
  const v = e.target.type === 'checkbox' ? e.target.checked : e.target.value;
  S.settings[k] = k === 'split' ? +v : k === 'extraNext' ? v === 'next' : v;
  save(); render();
});
document.addEventListener('submit', e => {
  if (e.target.id === 'auth') { e.preventDefault(); if (!AUTH.busy) doAuth(e.target); return; }
  if (e.target.id !== 'ob') return;
  e.preventDefault();
  const f = e.target, amount = num(fv(f, 'amount')), type = fv(f, 'type'), date = fv(f, 'date') || fromDay(today());
  if (!(amount > 0)) { toast('Escribe cuánto te pagan'); return; }
  S.profile.name = fv(f, 'person').trim();
  S.settings.currency = fv(f, 'currency') || S.settings.currency;
  let accountId = null;
  const accLabel = fv(f, 'acc').trim();
  if (accLabel) {
    accountId = uid();
    S.accounts.push({ id: accountId, name: accLabel, type: 'banco', initial: num(fv(f, 'bal')) });
  }
  const inc = { id: uid(), createdAt: new Date().toISOString(), kind: 'in', name: fv(f, 'name').trim() || 'Salario', amount, category: 'Salario', accountId,
    rec: { type, date, day: type === 'monthly' ? parts(toDay(date)).d : null, days: type === 'semimonthly' ? [1, 15] : null, end: null, count: null }, flexible: false, primary: true, notes: '' };
  S.items.push(inc);
  alignPlanStart();
  if (toDay(inc.rec.date) > toDay(S.settings.planStart)) inc.rec.date = S.settings.planStart; // que la quincena de hoy tenga su pago
  S.settings.onboarded = true;
  save(); VIEW = 'plan'; render(); window.scrollTo(0, 0);
  toast('Ahora agrega tus pagos: renta, luz, teléfono…');
});
document.addEventListener('visibilitychange', () => { if (document.hidden) { HIDDEN_AT = Date.now(); return; } if (HIDDEN_AT) render.last = null; /* al volver a la app, se anima otra vez */ { render(); maybeBrief(); if (SESSION) pull(); } });
window.addEventListener('online', () => { if (SESSION) (SYNC.dirty ? push().catch(syncErr) : pull()); });

/* ---------- arranque ---------- */
if ('serviceWorker' in navigator && location.protocol !== 'file:') navigator.serviceWorker.register('sw.js').catch(() => {});
if (navigator.storage && navigator.storage.persist) navigator.storage.persist().catch(() => {});
{
  const inv = new URLSearchParams(location.search).get('invitacion');
  if (HAS_CLOUD && inv && !SESSION && !localOnly()) { AUTH.force = true; loadInvite(inv); }
  else if (HAS_CLOUD && inv) { history.replaceState(null, '', location.pathname); openLinkLoggedIn(inv); }
}
{
  let back = null;
  try { back = JSON.parse(sessionStorage.getItem('mc-nav')); } catch (e) { back = null; }
  if (back) {
    sessionStorage.removeItem('mc-nav');
    VIEW = back.VIEW || 'start'; SEL = back.SEL ?? null; HMODE = back.HMODE || 'one';
    setTimeout(() => { window.scrollTo(0, back.y || 0); toast(SESSION ? 'Actualizado con la nube' : 'Actualizado'); }, 60);
  }
}
render();
if (SESSION) pull();
setTimeout(maybeBrief, S.profile.emoji && VIEW === 'start' ? 5300 : 500); // que no tape la animación del emoji
