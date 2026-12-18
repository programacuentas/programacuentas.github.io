'use strict';
/* Mis Cuentas — cuentas personales por quincena.
   Todo se guarda en localStorage de este dispositivo. Nada sale a internet. */

const KEY = 'mis-cuentas.v1';
const VERSION = '1.0.0';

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
const CURRENCIES = { USD: 'es-US', COP: 'es-CO', MXN: 'es-MX', EUR: 'es-ES' };
let _fmt = null, _fmtKey = '';
function money(x, signed = false) {
  const c = S.settings.currency;
  if (_fmtKey !== c) {
    _fmtKey = c;
    _fmt = new Intl.NumberFormat(CURRENCIES[c] || 'es-US', { style: 'currency', currency: c, maximumFractionDigits: c === 'COP' ? 0 : 2, minimumFractionDigits: c === 'COP' ? 0 : 2 });
  }
  const s = _fmt.format(Math.abs(x)).replace('US$', '$');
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
  ['semimonthly', 'Dos veces al mes'], ['monthly', 'Cada mes'], ['yearly', 'Cada año'],
];
const FREQ_LABEL = Object.fromEntries(FREQ);
const PER_MONTH = { once: 0, weekly: 52 / 12, biweekly: 26 / 12, semimonthly: 2, monthly: 1, yearly: 1 / 12 };
const CAT_OUT = [
  ['Vivienda', '🏠'], ['Servicios', '💡'], ['Teléfono e internet', '📱'], ['Transporte', '🚗'], ['Seguros', '🛡️'],
  ['Deudas y tarjetas', '💳'], ['Mercado', '🛒'], ['Comida fuera', '🍔'], ['Salud', '🩺'], ['Educación', '🎓'],
  ['Suscripciones', '📺'], ['Familia', '👨‍👩‍👧'], ['Envíos de dinero', '💸'], ['Ahorro', '🐷'], ['Otros', '📦'],
];
const CAT_IN = [['Salario', '💵'], ['Extra', '💰'], ['Reembolso', '↩️'], ['Otros ingresos', '🪙']];
const EMO = Object.fromEntries([...CAT_OUT, ...CAT_IN]);
const emo = c => EMO[c] || '📦';
const ACC_TYPES = [['banco', 'Banco', '🏦'], ['efectivo', 'Efectivo', '💵'], ['tarjeta', 'Tarjeta de crédito', '💳'], ['ahorro', 'Ahorros', '🐷'], ['otra', 'Otra', '👛']];
const accEmo = t => (ACC_TYPES.find(a => a[0] === t) || ACC_TYPES[4])[2];

/* ---------- estado ---------- */
const DEFAULT = {
  v: 1,
  settings: { currency: 'USD', balance: true, mode: 'smart', split: 2, planStart: null, lastBackup: null, onboarded: false },
  accounts: [], items: [], tx: [], done: {}, ov: {},
};
const clone = o => JSON.parse(JSON.stringify(o));
function normalize(s) {
  const d = clone(DEFAULT);
  return { ...d, ...s, settings: { ...d.settings, ...(s.settings || {}) }, done: s.done || {}, ov: s.ov || {}, tx: s.tx || [], items: s.items || [], accounts: s.accounts || [] };
}
function load() {
  try { const s = JSON.parse(localStorage.getItem(KEY)); if (s && s.v) return normalize(s); } catch (e) { /* datos dañados: empezar de cero */ }
  return clone(DEFAULT);
}
let S = load();
function save() { localStorage.setItem(KEY, JSON.stringify(S)); }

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
    case 'monthly': {
      const dd = r.day || parts(start).d;
      let { y, m } = parts(start);
      for (let guard = 0; guard < 2400; guard++) {
        const d = dayOf(y, m, Math.min(dd, dim(y, m)));
        if (d > hi) break;
        if (d >= start && !push(d)) break;
        if (++m > 12) { m = 1; y++; }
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
  return out;
}
function recText(it) {
  const r = it.rec;
  let t = FREQ_LABEL[r.type] || '';
  if (r.type === 'monthly') t = `Cada mes, día ${r.day || parts(toDay(r.date)).d}`;
  if (r.type === 'semimonthly') t = `Días ${(r.days || [1, 15]).join(' y ')} de cada mes`;
  if (r.type === 'once') t = 'Una vez · ' + fd(toDay(r.date));
  if (r.count) t += ` · ${r.count} pagos`;
  else if (r.end) t += ` · hasta ${fds(toDay(r.end))}`;
  return t;
}

/* ---------- quincenas ---------- */
function payItem() {
  const inc = S.items.filter(i => i.kind === 'in' && i.rec.type !== 'once' && i.rec.type !== 'yearly');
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
  const P = buildPeriods().map(p => ({ ...p, income: 0, out: 0, extra: 0, lines: [], gastos: [] }));
  if (!P.length) return P;
  const from = P[0].start, to = P[P.length - 1].end;
  const find = d => {
    let lo = 0, hi = P.length - 1;
    while (lo <= hi) { const mid = (lo + hi) >> 1; if (d < P[mid].start) hi = mid - 1; else if (d > P[mid].end) lo = mid + 1; else return mid; }
    return -1;
  };
  const flex = [];
  for (const it of S.items) {
    for (const d of occurrences(it, from, to)) {
      const key = it.id + '|' + fromDay(d);
      const ov = S.ov[key] || {};
      const pi = find(d);
      if (pi < 0) continue;
      const pk = key + '@' + fromDay(P[pi].start);
      if (ov.skip) { P[pi].lines.push({ it, due: d, key, pk, kind: it.kind, amount: 0, part: 0, skip: true }); continue; }
      const amount = ov.amount != null ? ov.amount : it.amount;
      if (it.kind === 'in') { P[pi].income += amount; P[pi].lines.push({ it, due: d, key, pk, kind: 'in', amount, part: amount }); }
      else if (S.settings.balance && it.flexible && !ov.noSplit) flex.push({ it, due: d, key, amount, pi });
      else { P[pi].out += amount; P[pi].lines.push({ it, due: d, key, pk, kind: 'out', amount, part: amount }); }
    }
  }
  // Balanceo: cada pago divisible se reparte entre la quincena donde vence y las anteriores.
  flex.sort((a, b) => a.due - b.due || b.amount - a.amount);
  const N = Math.max(1, S.settings.split | 0);
  for (const f of flex) {
    const ids = [];
    for (let j = Math.max(0, f.pi - N + 1); j <= f.pi; j++) ids.push(j);
    let alloc = S.settings.mode === 'equal'
      ? ids.map(() => f.amount / ids.length)
      : waterfill(ids.map(j => P[j].income - P[j].out), f.amount);
    alloc = roundAlloc(alloc, f.amount);
    const used = ids.map((j, k) => ({ j, a: alloc[k] })).filter(x => x.a > 0.004);
    used.forEach((x, k) => {
      const p = P[x.j];
      p.out += x.a;
      p.lines.push({ it: f.it, due: f.due, key: f.key, pk: f.key + '@' + fromDay(p.start), kind: 'out', amount: f.amount, part: x.a, split: used.length > 1, partNo: k + 1, parts: used.length, isDue: x.j === f.pi });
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
    p.free = round2(p.income - p.out - p.extra);
  }
  return P;
}

/* ---------- cuentas ---------- */
const balance = id => { const a = S.accounts.find(x => x.id === id); return round2((a ? a.initial : 0) + S.tx.filter(t => t.accountId === id).reduce((s, t) => s + t.amount, 0)); };
const accName = id => (S.accounts.find(a => a.id === id) || {}).name || 'Sin cuenta';
const accOptions = (sel, none = true) => (none ? `<option value="">Sin cuenta</option>` : '') + S.accounts.map(a => `<option value="${a.id}" ${a.id === sel ? 'selected' : ''}>${esc(a.name)}</option>`).join('');

function toggleLine(pk) {
  const l = LINES[pk]; if (!l || l.skip) return;
  if (S.done[pk]) {
    const id = S.done[pk];
    S.tx = S.tx.filter(t => t.id !== id);
    delete S.done[pk];
  } else {
    const tx = {
      id: uid(), date: fromDay(today()), amount: l.kind === 'in' ? l.part : -l.part,
      accountId: l.it.accountId || null, kind: l.kind === 'in' ? 'ingreso' : 'pago', ref: pk,
      note: l.it.name + (l.split ? ` (parte ${l.partNo} de ${l.parts})` : ''),
    };
    S.tx.push(tx); S.done[pk] = tx.id;
  }
  save(); render();
}

/* ---------- vistas ---------- */
const main = $('#main');
let VIEW = 'home', SEL = null, PLAN = [], LINES = {};
const needsOnboarding = () => !S.settings.onboarded && !S.items.length;
const checkSvg = '<svg viewBox="0 0 24 24" width="16" height="16"><path d="M5 12.5l4.2 4.2L19 7" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"/></svg>';
const chev = d => `<svg viewBox="0 0 24 24" width="20" height="20"><path d="${d === 'l' ? 'M15 5l-7 7 7 7' : 'M9 5l7 7-7 7'}" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"/></svg>`;

function render() {
  PLAN = computePlan();
  const ob = needsOnboarding();
  $('#tabs').hidden = ob;
  $('#fab').hidden = ob || !(VIEW === 'home' || VIEW === 'plan' || VIEW === 'accounts');
  document.querySelectorAll('.tab').forEach(b => b.classList.toggle('on', b.dataset.view === VIEW));
  main.innerHTML = ob ? vOnboard() : ({ home: vHome, plan: vPlan, accounts: vAccounts, settings: vSettings }[VIEW])();
}

function currentIndex() { const t = today(); return Math.max(0, PLAN.findIndex(p => t >= p.start && t <= p.end)); }

function vHome() {
  const P = PLAN, t = today();
  if (!P.length) return `<div class="top"><h1>Quincenas</h1></div><div class="card empty">Agrega tu ingreso para ver tus quincenas.</div>`;
  const cur = currentIndex();
  if (SEL == null || SEL >= P.length) SEL = cur;
  const p = P[SEL];
  LINES = {};
  const ins = p.lines.filter(l => l.kind === 'in'), outs = p.lines.filter(l => l.kind === 'out');
  const outTotal = p.out, paid = outs.filter(l => S.done[l.pk]).reduce((s, l) => s + l.part, 0);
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
    if (S.items.length < 2) return '';
    if (lb && t - toDay(lb) < 30) return '';
    return `<button class="note warn" data-act="view" data-view="settings"><span>💾</span><span>${lb ? 'Hace más de un mes que no haces respaldo.' : 'Aún no tienes respaldo.'} Los datos viven solo en este celular: <b>exporta una copia</b>.</span></button>`;
  })();

  return `
  <div class="top"><div><p class="eyebrow">Quincenas</p><h1>${title}</h1></div>
    ${SEL !== cur ? `<button class="chip" data-act="sel" data-i="${cur}">Hoy</button>` : ''}</div>
  <div class="pnav">
    <button class="icon-btn" data-act="sel" data-i="${SEL - 1}" ${SEL <= 0 ? 'disabled' : ''} aria-label="Quincena anterior">${chev('l')}</button>
    <div class="range"><b>${fd(p.start)} – ${fd(p.end)}</b><small>${ins.length ? 'Día de pago ' + fd(p.start) : 'Sin ingresos en esta quincena'}</small></div>
    <button class="icon-btn" data-act="sel" data-i="${SEL + 1}" ${SEL >= P.length - 1 ? 'disabled' : ''} aria-label="Quincena siguiente">${chev('r')}</button>
  </div>
  <div class="card hero">
    <div class="lbl">Te queda libre</div>
    <div class="big num ${p.free < 0 ? 'neg' : 'pos'}">${money(p.free)}</div>
    <div class="stats">
      <div class="stat"><span>Ingresos</span><b class="num">${money(p.income)}</b></div>
      <div class="stat"><span>Pagos</span><b class="num">${money(p.out)}</b></div>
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

  <div class="sec"><span>Gastos adicionales</span><span class="num">${money(p.extra)}</span></div>
  <div class="list">
    ${p.gastos.map(g => `<button class="row" data-act="gasto" data-id="${g.id}"><span class="emo">${emo(g.category)}</span>
      <span class="grow"><div class="t">${esc(g.note || g.category || 'Gasto')}</div><div class="s">${fd(toDay(g.date))} · ${esc(accName(g.accountId))}</div></span>
      <span class="a num">${money(-g.amount)}</span></button>`).join('')}
    <button class="row" data-act="newGasto" data-date="${fromDay(Math.min(Math.max(t, p.start), p.end))}"><span class="emo">＋</span><span class="grow"><div class="t" style="color:var(--accent)">Registrar un gasto</div><div class="s">Algo que ya pagaste (mercado, gasolina…)</div></span></button>
  </div>`;
}

function lineRow(l) {
  LINES[l.pk] = l;
  const t = today(), done = !!S.done[l.pk];
  const tx = done && S.tx.find(x => x.id === S.done[l.pk]);
  const amt = l.skip ? 0 : tx ? Math.abs(tx.amount) : l.part;
  let tags = '', sub = '';
  if (l.skip) sub = 'Omitido esta vez';
  else if (l.kind === 'in') sub = (done ? 'Recibido · ' : '') + fd(l.due) + (l.it.accountId ? ' · ' + esc(accName(l.it.accountId)) : '');
  else {
    if (l.split && !l.isDue) tags = `<span class="tag save">Apartar ${l.partNo}/${l.parts}</span>`;
    else if (l.split) tags = `<span class="tag pay">Pagar · parte ${l.partNo}/${l.parts}</span>`;
    if (!done && l.due < t && (!l.split || l.isDue)) tags += `<span class="tag late">Vencido</span>`;
    sub = `${tags}Vence ${fd(l.due)}`;
  }
  const right = l.split ? `${money(amt)}<small>de ${money(l.amount)}</small>` : money(amt, l.kind === 'in');
  return `<div class="row ${done ? 'done' : ''} ${l.skip ? 'skip' : ''}" data-act="line" data-pk="${esc(l.pk)}" role="button" tabindex="0">
    ${l.skip ? `<span class="emo">⏭️</span>` : `<button class="check" data-act="toggle" data-pk="${esc(l.pk)}" aria-label="${done ? 'Desmarcar' : 'Marcar como hecho'}">${checkSvg}</button>`}
    <span class="grow"><div class="t">${emo(l.it.category)} ${esc(l.it.name)}</div><div class="s">${sub}</div></span>
    <span class="a num ${l.kind === 'in' ? 'in' : ''}">${right}</span></div>`;
}

function vPlan() {
  const t = today();
  const next = it => occurrences(it, t, t + 800)[0];
  const ins = S.items.filter(i => i.kind === 'in');
  const rec = S.items.filter(i => i.kind === 'out' && i.rec.type !== 'once');
  const once = S.items.filter(i => i.kind === 'out' && i.rec.type === 'once').sort((a, b) => a.rec.date.localeCompare(b.rec.date));
  const onceNext = once.filter(i => toDay(i.rec.date) >= t), oncePast = once.filter(i => toDay(i.rec.date) < t);
  const monthly = list => list.filter(i => next(i) != null).reduce((s, i) => s + i.amount * PER_MONTH[i.rec.type], 0);
  const mi = monthly(ins), mo = monthly(rec);
  const row = it => {
    const n = next(it);
    return `<button class="row" data-act="editItem" data-id="${it.id}"><span class="emo">${emo(it.category)}</span>
      <span class="grow"><div class="t">${esc(it.name)}${it.primary ? ' <span class="tag ok">Quincena</span>' : ''}${it.kind === 'out' && it.flexible ? ' <span class="tag save">Divisible</span>' : ''}</div>
      <div class="s">${recText(it)}${n != null && it.rec.type !== 'once' ? ' · próximo ' + fds(n) : ''}${n == null && it.rec.type !== 'once' ? ' · terminado' : ''}</div></span>
      <span class="a num ${it.kind === 'in' ? 'in' : ''}">${money(it.amount, it.kind === 'in')}</span></button>`;
  };
  const sortByNext = (a, b) => (next(a) ?? 1e9) - (next(b) ?? 1e9);
  return `
  <div class="top"><h1>Pagos</h1></div>
  <div class="card hero">
    <div class="lbl">Promedio al mes</div>
    <div class="stats" style="grid-template-columns:1fr 1fr 1fr;margin-top:8px">
      <div class="stat"><span>Entra</span><b class="num">${money(mi)}</b></div>
      <div class="stat"><span>Fijo sale</span><b class="num">${money(mo)}</b></div>
      <div class="stat"><span>Queda</span><b class="num" style="color:${mi - mo < 0 ? 'var(--red)' : 'var(--accent)'}">${money(mi - mo)}</b></div>
    </div>
  </div>
  <div class="sec"><span>Ingresos</span></div>
  <div class="list">${ins.length ? ins.sort(sortByNext).map(row).join('') : `<div class="empty">Sin ingresos</div>`}
    <button class="row" data-act="newItem" data-kind="in"><span class="emo">＋</span><span class="grow"><div class="t" style="color:var(--accent)">Agregar ingreso</div></span></button></div>
  <div class="sec"><span>Pagos que se repiten</span></div>
  <div class="list">${rec.length ? rec.sort(sortByNext).map(row).join('') : `<div class="empty">Renta, luz, teléfono, carro, seguros…</div>`}
    <button class="row" data-act="newItem" data-kind="out"><span class="emo">＋</span><span class="grow"><div class="t" style="color:var(--accent)">Agregar pago</div></span></button></div>
  <div class="sec"><span>Pagos de una sola vez</span></div>
  <div class="list">${onceNext.length ? onceNext.map(row).join('') : `<div class="empty">Ninguno pendiente</div>`}
    <button class="row" data-act="newItem" data-kind="out" data-once="1"><span class="emo">＋</span><span class="grow"><div class="t" style="color:var(--accent)">Agregar pago único</div></span></button></div>
  ${oncePast.length ? `<div class="sec"><span>Únicos ya pasados</span></div><div class="list">${oncePast.slice(-20).reverse().map(row).join('')}</div>` : ''}`;
}

function vAccounts() {
  const total = S.accounts.reduce((s, a) => s + balance(a.id), 0);
  return `
  <div class="top"><h1>Cuentas</h1></div>
  <div class="card hero"><div class="lbl">Total disponible</div><div class="big num ${total < 0 ? 'neg' : ''}" style="margin-bottom:0">${money(total)}</div></div>
  <div class="sec"><span>Mis cuentas</span></div>
  <div class="list">
    ${S.accounts.map(a => { const b = balance(a.id); return `<button class="row" data-act="account" data-id="${a.id}"><span class="emo">${accEmo(a.type)}</span>
      <span class="grow"><div class="t">${esc(a.name)}</div><div class="s">${(ACC_TYPES.find(x => x[0] === a.type) || ACC_TYPES[4])[1]}</div></span>
      <span class="a num" style="${b < 0 ? 'color:var(--red)' : ''}">${money(b)}</span></button>`; }).join('')}
    <button class="row" data-act="newAccount"><span class="emo">＋</span><span class="grow"><div class="t" style="color:var(--accent)">Agregar cuenta</div></span></button>
  </div>
  ${S.accounts.length > 1 ? `<button class="btn block" data-act="transfer">⇄ Pasar dinero entre cuentas</button>` : ''}
  <p class="hint">El saldo cambia cuando marcas un pago o ingreso como hecho, o cuando registras un gasto. Si no cuadra con el banco, entra a la cuenta y usa “Ajustar saldo”.</p>
  <div class="sec"><span>Últimos movimientos</span></div>
  <div class="list">${txRows(S.tx.slice().sort((a, b) => b.date.localeCompare(a.date) || 0).slice(0, 25), true)}</div>`;
}
function txRows(list, showAcc) {
  if (!list.length) return `<div class="empty">Sin movimientos todavía</div>`;
  const label = { ingreso: 'Ingreso', pago: 'Pago', gasto: 'Gasto', ajuste: 'Ajuste de saldo', transfer: 'Transferencia' };
  return list.map(t => `<button class="row" data-act="tx" data-id="${t.id}"><span class="emo">${t.kind === 'gasto' ? emo(t.category) : t.kind === 'ajuste' ? '✏️' : t.kind === 'transfer' ? '⇄' : t.amount > 0 ? '💵' : '🧾'}</span>
    <span class="grow"><div class="t">${esc(t.note || label[t.kind])}</div><div class="s">${fd(toDay(t.date))} · ${label[t.kind] || ''}${showAcc ? ' · ' + esc(accName(t.accountId)) : ''}</div></span>
    <span class="a num ${t.amount > 0 ? 'in' : ''}">${money(t.amount, true)}</span></button>`).join('');
}

function vSettings() {
  const st = S.settings, lb = st.lastBackup;
  return `
  <div class="top"><h1>Ajustes</h1></div>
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

  <div class="sec"><span>General</span></div>
  <div class="group">
    <label class="field"><span>Moneda</span><select data-set="currency">
      ${Object.keys(CURRENCIES).map(c => `<option ${st.currency === c ? 'selected' : ''}>${c}</option>`).join('')}</select></label>
  </div>

  <div class="sec"><span>Respaldo</span></div>
  <div class="group" style="padding:14px">
    <div style="font-size:15px">Los datos se guardan <b>solo en este celular</b>. Si borras la app o el historial de Safari se pierden, así que exporta una copia de vez en cuando (a Archivos, iCloud Drive, correo…).</div>
    <div class="hint" style="margin:8px 0 0">${lb ? 'Último respaldo: ' + fd(toDay(lb)) : 'Todavía no has hecho respaldo.'}</div>
    <div class="btn-row"><button class="btn soft" data-act="export">Exportar</button><button class="btn" data-act="import">Importar</button></div>
  </div>

  <div class="sec"><span>Instalar en el iPhone</span></div>
  <div class="group" style="padding:14px 14px 10px">
    <ol class="steps"><li>Abre esta página en <b>Safari</b>.</li><li>Toca el botón <b>Compartir</b> (cuadro con flecha).</li><li>Elige <b>Agregar a pantalla de inicio</b>.</li><li>Ábrela siempre desde ese ícono: funciona sin internet.</li></ol>
  </div>

  <div class="sec"><span>Borrar</span></div>
  <button class="btn danger block" data-act="wipe">Borrar todos los datos</button>
  <p class="foot">Mis Cuentas ${VERSION} · Sin servidor, sin cuentas, sin anuncios.</p>`;
}

function vOnboard() {
  return `
  <div class="welcome"><img class="logo" src="icons/icon.svg" alt=""><h1>Mis Cuentas</h1>
    <p>Mira qué pagar en cada quincena y cuánto te queda libre. Todo se guarda solo en este celular.</p></div>
  <form id="ob" autocomplete="off">
    <div class="sec"><span>¿Cuándo te pagan?</span></div>
    <div class="group">
      <label class="field"><span>Nombre</span><input name="name" value="Salario"></label>
      <label class="field"><span>Monto por pago</span><input name="amount" inputmode="decimal" placeholder="0.00"></label>
      <label class="field"><span>Frecuencia</span><select name="type">
        ${FREQ.filter(f => f[0] !== 'once' && f[0] !== 'yearly').map(f => `<option value="${f[0]}" ${f[0] === 'biweekly' ? 'selected' : ''}>${f[1]}</option>`).join('')}</select></label>
      <label class="field"><span>Un día de pago</span><input type="date" name="date" value="${fromDay(today())}"></label>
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

function addSheet() {
  const close = openSheet('Agregar', `
    <button type="button" class="choice" data-sa="gasto"><span class="emo">🛒</span><span><b>Gasto que ya hice</b><small>Mercado, gasolina, una salida… baja de lo libre de la quincena.</small></span></button>
    <button type="button" class="choice" data-sa="pago"><span class="emo">🧾</span><span><b>Pago por hacer</b><small>Una vez o que se repite: renta, luz, tarjeta, seguro…</small></span></button>
    <button type="button" class="choice" data-sa="ingreso"><span class="emo">💵</span><span><b>Ingreso</b><small>Sueldo, un pago extra, un reembolso…</small></span></button>
    ${S.accounts.length > 1 ? `<button type="button" class="choice" data-sa="transfer"><span class="emo">⇄</span><span><b>Pasar entre cuentas</b><small>Del banco al efectivo, a la tarjeta…</small></span></button>` : ''}`,
  {
    onMount(f, close) {
      f.addEventListener('click', e => {
        const b = e.target.closest('[data-sa]'); if (!b) return;
        close();
        setTimeout(() => ({ gasto: () => gastoSheet(null, fromDay(today())), pago: () => itemSheet(null, 'out'), ingreso: () => itemSheet(null, 'in'), transfer: transferSheet })[b.dataset.sa](), 180);
      });
    },
  });
  return close;
}

function catOptions(kind, sel) {
  return (kind === 'in' ? CAT_IN : CAT_OUT).map(([c, e]) => `<option value="${c}" ${c === sel ? 'selected' : ''}>${e} ${c}</option>`).join('');
}

function itemSheet(it, kind = 'out', opts = {}) {
  const isNew = !it;
  const t = today();
  if (!it) {
    const type = opts.once ? 'once' : kind === 'in' ? 'biweekly' : 'monthly';
    it = { kind, name: '', amount: '', category: kind === 'in' ? 'Salario' : 'Vivienda', accountId: S.accounts[0] ? S.accounts[0].id : '',
      rec: { type, date: fromDay(t), day: parts(t).d, days: [1, 15], end: null, count: null }, flexible: kind !== 'in' && type === 'monthly', primary: false, notes: '' };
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
      <label class="field" data-only="monthly"><span>Día del mes</span><input name="day" type="number" min="1" max="31" inputmode="numeric" value="${r.day || parts(toDay(r.date)).d}"></label>
      <div class="field" data-only="semimonthly"><span>Días del mes</span><div class="pair"><input name="d1" type="number" min="1" max="31" inputmode="numeric" value="${days[0]}"><input name="d2" type="number" min="1" max="31" inputmode="numeric" value="${days[1]}"></div></div>
      <label class="field"><span data-datelbl>Fecha</span><input type="date" name="date" value="${r.date}"></label>
      <label class="field" data-not="once"><span>Termina</span><select name="endMode">
        <option value="never" ${endMode === 'never' ? 'selected' : ''}>Nunca</option><option value="date" ${endMode === 'date' ? 'selected' : ''}>En una fecha</option><option value="count" ${endMode === 'count' ? 'selected' : ''}>Después de N pagos</option></select></label>
      <label class="field" data-end="date"><span>Último día</span><input type="date" name="end" value="${r.end || ''}"></label>
      <label class="field" data-end="count"><span>Número de pagos</span><input type="number" name="count" min="1" inputmode="numeric" value="${r.count || ''}"></label>
    </div>
    <div class="group">
      <label class="field"><span>Categoría</span><select name="category">${catOptions(it.kind, it.category)}</select></label>
      <label class="field"><span>${it.kind === 'in' ? 'Entra a' : 'Sale de'}</span><select name="accountId">${accOptions(it.accountId)}</select></label>
      <label class="toggle" data-kind="out"><input type="checkbox" name="flexible" ${it.flexible ? 'checked' : ''}><span><b>Se puede dividir entre quincenas</b><small>Para balancear: se aparta una parte en la quincena anterior al vencimiento.</small></span></label>
      <label class="toggle" data-kind="in"><input type="checkbox" name="primary" ${it.primary ? 'checked' : ''}><span><b>Este ingreso marca mis quincenas</b><small>Cada vez que te pagan empieza una quincena nueva.</small></span></label>
      <label class="field"><span>Notas</span><textarea name="notes" rows="2" placeholder="Opcional">${esc(it.notes || '')}</textarea></label>
    </div>
    ${!isNew ? `<button type="button" class="btn danger block" data-sa="delete">Eliminar</button>` : ''}`,
  {
    onMount(f, close) {
      const sync = () => {
        const type = f.elements.type.value, k = f.elements.kind.value, em = f.elements.endMode.value;
        f.querySelectorAll('[data-only]').forEach(el => { el.hidden = el.dataset.only !== type; });
        f.querySelectorAll('[data-not]').forEach(el => { el.hidden = el.dataset.not === type; });
        f.querySelectorAll('[data-end]').forEach(el => { el.hidden = type === 'once' || el.dataset.end !== em; });
        f.querySelectorAll('[data-kind]').forEach(el => { el.hidden = el.dataset.kind !== k; });
        $('[data-datelbl]', f).textContent = { once: 'Fecha', weekly: 'Primera fecha', biweekly: 'Primera fecha', monthly: 'Empieza desde', semimonthly: 'Empieza desde', yearly: 'Fecha' }[type];
      };
      f.addEventListener('change', e => {
        if (e.target.name === 'type' && isNew && f.elements.kind.value === 'out') f.elements.flexible.checked = ['monthly', 'yearly'].includes(e.target.value);
        if (e.target.name === 'date' && f.elements.type.value === 'monthly' && isNew) f.elements.day.value = parts(toDay(e.target.value)).d;
        sync();
      });
      f.addEventListener('click', e => {
        const s = e.target.closest('[data-k]');
        if (s) {
          f.elements.kind.value = s.dataset.k;
          f.querySelectorAll('[data-k]').forEach(b => b.classList.toggle('on', b === s));
          f.elements.category.innerHTML = catOptions(s.dataset.k, s.dataset.k === 'in' ? 'Salario' : 'Vivienda');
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
      if (type === 'monthly') rec.day = Math.min(31, Math.max(1, parseInt(fv(f, 'day'), 10) || parts(toDay(date)).d));
      if (type === 'semimonthly') rec.days = [fv(f, 'd1'), fv(f, 'd2')].map(x => Math.min(31, Math.max(1, parseInt(x, 10) || 1))).sort((a, b) => a - b);
      if (type !== 'once' && em === 'date') { rec.end = fv(f, 'end') || null; if (!rec.end) { toast('Elige el último día'); return false; } }
      if (type !== 'once' && em === 'count') { rec.count = parseInt(fv(f, 'count'), 10) || null; if (!rec.count) { toast('¿Cuántos pagos?'); return false; } }
      const k = fv(f, 'kind');
      const data = { kind: k, name, amount, category: fv(f, 'category'), accountId: fv(f, 'accountId') || null, rec,
        flexible: k === 'out' && f.elements.flexible.checked, primary: k === 'in' && f.elements.primary.checked, notes: fv(f, 'notes').trim() };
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

function lineSheet(l) {
  const it = l.it, ov = S.ov[l.key] || {}, done = !!S.done[l.pk];
  const action = l.kind === 'in' ? 'recibido' : l.split && !l.isDue ? 'apartado' : 'pagado';
  openSheet(it.name, `
    <div class="summary">
      <div class="n num">${emo(it.category)} ${money(l.skip ? 0 : l.part)}</div>
      <div class="m">${l.kind === 'in' ? 'Fecha' : 'Vence'} ${fd(l.due)}${l.split ? ` · Total ${money(l.amount)} · parte ${l.partNo} de ${l.parts}` : ''}</div>
      ${l.split && !l.isDue ? `<div class="m">En esta quincena <b>apartas</b> esta parte para pagarlo completo el ${fd(l.due)}.</div>` : ''}
      ${it.notes ? `<div class="m">📝 ${esc(it.notes)}</div>` : ''}
    </div>
    ${l.skip ? '' : `<button type="button" class="btn ${done ? '' : 'primary'} block" data-sa="toggle">${done ? 'Desmarcar (no está ' + action + ')' : 'Marcar como ' + action}</button>`}
    <div class="sec"><span>Solo esta vez</span></div>
    <div class="group">
      <label class="field"><span>Monto</span><input name="amount" inputmode="decimal" value="${ov.amount != null ? ov.amount : ''}" placeholder="${it.amount}"></label>
      <label class="toggle"><input type="checkbox" name="skip" ${ov.skip ? 'checked' : ''}><span><b>Omitir esta vez</b><small>No cuenta en esta fecha.</small></span></label>
      ${it.kind === 'out' && it.flexible ? `<label class="toggle"><input type="checkbox" name="noSplit" ${ov.noSplit ? 'checked' : ''}><span><b>No dividir esta vez</b><small>Se paga completo en la quincena donde vence.</small></span></label>` : ''}
    </div>
    <p class="hint">Útil para la luz o el gas, que cambian cada mes.</p>
    <button type="button" class="btn block" data-sa="edit">Editar “${esc(it.name)}” para todas las fechas</button>`,
  {
    submitLabel: 'Guardar',
    onMount(f, close) {
      f.addEventListener('click', e => {
        const b = e.target.closest('[data-sa]'); if (!b) return;
        if (b.dataset.sa === 'toggle') { close(); toggleLine(l.pk); }
        if (b.dataset.sa === 'edit') { close(); setTimeout(() => itemSheet(it), 180); }
      });
    },
    onSubmit(f) {
      const a = fv(f, 'amount').trim();
      const o = {};
      if (a) o.amount = num(a);
      if (f.elements.skip.checked) o.skip = true;
      if (f.elements.noSplit && f.elements.noSplit.checked) o.noSplit = true;
      if (Object.keys(o).length) S.ov[l.key] = o; else delete S.ov[l.key];
      save(); render();
    },
  });
}

function gastoSheet(tx, date) {
  const isNew = !tx;
  tx = tx || { note: '', amount: 0, date, accountId: S.accounts[0] ? S.accounts[0].id : null, category: 'Mercado' };
  openSheet(isNew ? 'Registrar gasto' : 'Gasto', `
    <div class="group">
      <label class="field"><span>Qué fue</span><input name="note" value="${esc(tx.note)}" placeholder="Mercado, gasolina…"></label>
      <label class="field"><span>Monto</span><input name="amount" inputmode="decimal" value="${tx.amount ? Math.abs(tx.amount) : ''}" placeholder="0.00"></label>
      <label class="field"><span>Fecha</span><input type="date" name="date" value="${tx.date}"></label>
      <label class="field"><span>Categoría</span><select name="category">${catOptions('out', tx.category)}</select></label>
      <label class="field"><span>Pagado con</span><select name="accountId">${accOptions(tx.accountId)}</select></label>
    </div>
    <p class="hint">Se resta de lo libre de la quincena en esa fecha y del saldo de la cuenta.</p>
    ${!isNew ? `<button type="button" class="btn danger block" data-sa="delete">Eliminar gasto</button>` : ''}`,
  {
    onMount(f, close) {
      f.addEventListener('click', e => {
        if (!e.target.closest('[data-sa="delete"]')) return;
        S.tx = S.tx.filter(x => x.id !== tx.id); save(); close(); render(); toast('Gasto eliminado');
      });
      if (isNew) setTimeout(() => f.elements.amount.focus(), 300);
    },
    onSubmit(f) {
      const amount = num(fv(f, 'amount'));
      if (!(amount > 0)) { toast('Escribe el monto'); return false; }
      const data = { note: fv(f, 'note').trim() || fv(f, 'category'), amount: -amount, date: fv(f, 'date') || fromDay(today()), category: fv(f, 'category'), accountId: fv(f, 'accountId') || null, kind: 'gasto' };
      if (isNew) S.tx.push({ id: uid(), ...data }); else Object.assign(S.tx.find(x => x.id === tx.id), data);
      save(); render(); toast('Gasto guardado');
    },
  });
}

function accountSheet(a) {
  const isNew = !a;
  a = a || { name: '', type: 'banco', initial: 0 };
  const list = isNew ? [] : S.tx.filter(t => t.accountId === a.id).sort((x, y) => y.date.localeCompare(x.date));
  openSheet(isNew ? 'Nueva cuenta' : a.name, `
    ${!isNew ? `<div class="summary"><div class="m">Saldo</div><div class="n num">${money(balance(a.id))}</div></div>` : ''}
    <div class="group">
      <label class="field"><span>Nombre</span><input name="name" value="${esc(a.name)}" placeholder="Banco, efectivo, Visa…"></label>
      <label class="field"><span>Tipo</span><select name="type">${ACC_TYPES.map(t => `<option value="${t[0]}" ${t[0] === a.type ? 'selected' : ''}>${t[2]} ${t[1]}</option>`).join('')}</select></label>
      ${isNew ? `<label class="field"><span>Saldo de hoy</span><input name="initial" inputmode="decimal" placeholder="0.00"></label>` : ''}
    </div>
    ${isNew ? '<p class="hint">Para tarjetas de crédito escribe la deuda en negativo, por ejemplo −350.</p>' : `
    <div class="btn-row"><button type="button" class="btn soft" data-sa="adjust">Ajustar saldo</button>${S.accounts.length > 1 ? '<button type="button" class="btn" data-sa="transfer">Pasar dinero</button>' : ''}</div>
    <div class="sec"><span>Movimientos</span></div><div class="list">${txRows(list.slice(0, 60), false)}</div>
    <button type="button" class="btn danger block" data-sa="delete" style="margin-top:18px">Eliminar cuenta</button>`}`,
  {
    onMount(f, close) {
      f.addEventListener('click', e => {
        const b = e.target.closest('[data-sa],[data-act="tx"]'); if (!b) return;
        if (b.dataset.act === 'tx') { close(); setTimeout(() => txSheet(S.tx.find(x => x.id === b.dataset.id)), 180); return; }
        if (b.dataset.sa === 'adjust') {
          const v = prompt(`Saldo real de “${a.name}” hoy:`, balance(a.id));
          if (v == null) return;
          const diff = round2(num(v) - balance(a.id));
          if (Math.abs(diff) < 0.005) return;
          S.tx.push({ id: uid(), date: fromDay(today()), amount: diff, accountId: a.id, kind: 'ajuste', note: 'Ajuste de saldo' });
          save(); close(); render(); toast('Saldo ajustado');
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
      if (isNew) {
        S.accounts.push({ id: uid(), name, type: fv(f, 'type'), initial: num(fv(f, 'initial')) });
      } else Object.assign(S.accounts.find(x => x.id === a.id), { name, type: fv(f, 'type') });
      save(); render(); toast('Cuenta guardada');
    },
  });
}

function transferSheet(fromId) {
  if (S.accounts.length < 2) { toast('Necesitas dos cuentas'); return; }
  const from = fromId || S.accounts[0].id, to = (S.accounts.find(a => a.id !== from) || {}).id;
  openSheet('Pasar dinero', `
    <div class="group">
      <label class="field"><span>Desde</span><select name="from">${accOptions(from, false)}</select></label>
      <label class="field"><span>Hacia</span><select name="to">${accOptions(to, false)}</select></label>
      <label class="field"><span>Monto</span><input name="amount" inputmode="decimal" placeholder="0.00"></label>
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
        S.tx = S.tx.filter(x => x.id !== tx.id && !(tx.group && x.group === tx.group));
        for (const k of Object.keys(S.done)) if (S.done[k] === tx.id) delete S.done[k];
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
    S = normalize(obj); S.settings.onboarded = true; save(); SEL = null; VIEW = 'home'; render(); toast('Respaldo importado');
  } catch (err) { toast('Ese archivo no es un respaldo válido'); }
});

/* ---------- eventos ---------- */
document.addEventListener('click', e => {
  if (e.target.closest('.sheet-wrap')) return;
  const el = e.target.closest('[data-act]'); if (!el) return;
  const d = el.dataset;
  switch (d.act) {
    case 'view': VIEW = d.view; if (VIEW === 'home') SEL = null; render(); window.scrollTo(0, 0); break;
    case 'sel': { const i = +d.i; if (i >= 0 && i < PLAN.length) { SEL = i; render(); } break; }
    case 'toggle': toggleLine(d.pk); break;
    case 'line': if (LINES[d.pk]) lineSheet(LINES[d.pk]); break;
    case 'add': VIEW === 'accounts' ? accountSheet(null) : addSheet(); break;
    case 'newGasto': gastoSheet(null, d.date); break;
    case 'gasto': gastoSheet(S.tx.find(x => x.id === d.id)); break;
    case 'newItem': itemSheet(null, d.kind, { once: !!d.once }); break;
    case 'editItem': itemSheet(S.items.find(x => x.id === d.id)); break;
    case 'account': accountSheet(S.accounts.find(x => x.id === d.id)); break;
    case 'newAccount': accountSheet(null); break;
    case 'transfer': transferSheet(); break;
    case 'tx': txSheet(S.tx.find(x => x.id === d.id)); break;
    case 'export': exportData(); break;
    case 'import': $('#importFile').click(); break;
    case 'skipOb': S.settings.onboarded = true; if (!S.settings.planStart) alignPlanStart(); save(); render(); break;
    case 'wipe':
      if (confirm('¿Borrar TODOS los datos de este celular? No se puede deshacer (salvo que tengas un respaldo).') && confirm('¿Seguro?')) {
        localStorage.removeItem(KEY); S = clone(DEFAULT); SEL = null; VIEW = 'home'; render(); toast('Datos borrados');
      }
      break;
  }
});
document.addEventListener('keydown', e => {
  if ((e.key === 'Enter' || e.key === ' ') && e.target.matches('.row[role="button"]')) { e.preventDefault(); e.target.click(); }
});
document.addEventListener('change', e => {
  const k = e.target.dataset && e.target.dataset.set; if (!k) return;
  const v = e.target.type === 'checkbox' ? e.target.checked : e.target.value;
  S.settings[k] = k === 'split' ? +v : v;
  save(); render();
});
document.addEventListener('submit', e => {
  if (e.target.id !== 'ob') return;
  e.preventDefault();
  const f = e.target, amount = num(fv(f, 'amount')), type = fv(f, 'type'), date = fv(f, 'date') || fromDay(today());
  if (!(amount > 0)) { toast('Escribe cuánto te pagan'); return; }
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
document.addEventListener('visibilitychange', () => { if (!document.hidden) render(); });

/* ---------- arranque ---------- */
if ('serviceWorker' in navigator && location.protocol !== 'file:') navigator.serviceWorker.register('sw.js').catch(() => {});
if (navigator.storage && navigator.storage.persist) navigator.storage.persist().catch(() => {});
render();
