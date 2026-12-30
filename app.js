{
const E = window.CashflowEngine;
const KEY = 'cashflow.v1';
const C = window.CashflowCrypto;
const R = window.CashflowReport;

const $ = s => document.querySelector(s);
const esc = v => String(v ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const fmt = n => (n < 0 ? '-$' : '$') + Math.abs(n).toLocaleString('en-US', { minimumFractionDigits: n % 1 ? 2 : 0, maximumFractionDigits: 2 });
const nice = d => { if (!d) return ''; const [y, m, dd] = d.split('-').map(Number); return new Date(y, m - 1, dd).toLocaleDateString('en-US', { month: 'short', day: 'numeric' }); };
const uid = () => Math.random().toString(36).slice(2, 9);
const today = E.todayLocal;
const blank = () => ({ version: 1, expected: [], incomeLog: [], balance: 0, settings: { minSpend: 200, cushion: 100, extraDebt: 0 }, incomes: [], bills: [], goals: [], setAside: {}, paychecks: [], lastBackup: null });

let lockKey = null, lockSalt = null, locked = false, hiddenAt = 0;
let state = migrate(load());
function migrate(s) {
  if (!s) return s;
  s.expected = s.expected || []; s.transactions = s.transactions || []; s.catRules = s.catRules || {};
  s.categories = s.categories || E.defaultCategories(); s.catAlias = s.catAlias || {}; s.catBudgets = s.catBudgets || {};
  for (const g of s.goals || []) if (!g.history) g.history = [{ date: E.todayLocal(), saved: g.saved || 0 }];
  if (!s.incomeLog) s.incomeLog = (s.paychecks || []).map(p => ({ id: p.id, date: p.date, amount: p.amount, source: p.source, sourceName: (s.incomes.find(i => i.id === p.source) || {}).name || 'Paycheck' }));
  return s;
}
function load() { try { const s = JSON.parse(localStorage.getItem(KEY)); if (C.isBox(s)) { locked = true; return null; } return s && s.version ? s : null; } catch { return null; } }
let saving = Promise.resolve();
function save() {
  if (!state) return;
  const text = JSON.stringify(state);
  if (!lockKey) { try { localStorage.setItem(KEY, text); } catch {} return; }
  const key = lockKey, salt = lockSalt; // encrypt in order so a slow save never overwrites a newer one
  saving = saving.then(() => C.encryptWithKey(key, salt, text)).then(box => { if (lockKey === key) localStorage.setItem(KEY, JSON.stringify(box)); }).catch(() => {});
}
function set(fn) {
  fn(state);
  if (state) for (const g of state.goals) { // remember savings over time for goal charts
    g.history = g.history || []; const last = g.history.at(-1), t = today();
    if (!last || last.saved !== (g.saved || 0)) { if (last && last.date === t) last.saved = g.saved || 0; else g.history.push({ date: t, saved: g.saved || 0 }); }
  }
  save(); render();
}

const KIND = { spend: 'Spending money', bill: 'Bill due before next payday', catchup: 'Overdue, catching up', setaside: 'Saving ahead', goal: 'Goal', debt: 'Extra debt payment', extra: 'Left over' };
const REPEAT = { monthly: 'Monthly', weekly: 'Weekly', biweekly: 'Every 2 weeks', quarterly: 'Every 3 months', yearly: 'Yearly', once: 'One time' };
const SCHED = { biweekly: 'Every 2 weeks', weekly: 'Weekly', semimonthly: 'Twice a month', monthly: 'Monthly', irregular: 'Irregular' };
const SVG = p => `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${p}</svg>`;
const IC = {
  home: SVG('<path d="M3 11l9-7 9 7"/><path d="M5 10v10h14V10"/>'),
  plan: SVG('<rect x="3" y="6" width="18" height="13" rx="3"/><path d="M3 10h18M7 15h3"/>'),
  bills: SVG('<path d="M6 3h12v18l-3-2-3 2-3-2-3 2z"/><path d="M9 8h6M9 12h6"/>'),
  goals: SVG('<circle cx="12" cy="12" r="9"/><circle cx="12" cy="12" r="5"/><circle cx="12" cy="12" r="1"/>'),
  ahead: SVG('<path d="M3 17l6-6 4 4 8-8"/><path d="M15 7h6v6"/>'),
  spending: SVG('<path d="M5 8h14l1 12H4z"/><path d="M8.5 8V7a3.5 3.5 0 0 1 7 0v1"/>'),
  income: SVG('<path d="M12 19V5M5 12l7-7 7 7"/>'),
  more: SVG('<circle cx="5" cy="12" r="1.5"/><circle cx="12" cy="12" r="1.5"/><circle cx="19" cy="12" r="1.5"/>'),
  spend: SVG('<rect x="3" y="6" width="18" height="12" rx="3"/><circle cx="12" cy="12" r="2.5"/>'),
  bill: SVG('<path d="M6 3h12v18l-3-2-3 2-3-2-3 2z"/><path d="M9 8h6M9 12h6"/>'),
  catchup: SVG('<path d="M12 8v5l3 2"/><circle cx="12" cy="12" r="9"/>'),
  setaside: SVG('<path d="M4 7h16v12H4z"/><path d="M8 7V5h8v2M4 12h16"/>'),
  goal: SVG('<circle cx="12" cy="12" r="9"/><circle cx="12" cy="12" r="4"/>'),
  debt: SVG('<rect x="3" y="5" width="18" height="14" rx="3"/><path d="M3 10h18M7 15h4"/>'),
  extra: SVG('<path d="M12 3l2.5 5.5L20 9l-4 4 1 6-5-3-5 3 1-6-4-4 5.5-.5z"/>')
};
const ico = k => `<span class="ico k-${k}">${IC[k]}</span>`;
const TABS = [['home', 'Home'], ['plan', 'Plan'], ['ahead', 'Ahead'], ['bills', 'Bills'], ['spending', 'Spending'], ['more', 'More']];

function sampleTx(A) {
  const list = [['KROGER #412', -86.4, 1], ['STARBUCKS 1182', -6.25, 1], ['SHELL OIL 5521', -41.1, 2], ['CHIPOTLE 0921', -13.8, 3], ['AMAZON MKTPLACE', -29.99, 4], ['NETFLIX.COM', -15.49, 5], ['KROGER #412', -64.15, 7], ['CVS PHARMACY 22', -18.6, 8], ['AMC THEATRES', -24, 9], ['TRADER JOES 118', -52.3, 10], ['UBER EATS', -27.4, 12], ['SHELL OIL 5521', -38.9, 13], ['TARGET 0044', -47.25, 15], ['KROGER #412', -91.05, 17], ['GREAT CLIPS', -22, 19], ['STARBUCKS 1182', -5.75, 20], ['DOORDASH', -31.2, 23], ['SHELL OIL 5521', -44, 26], ['KROGER #412', -73.4, 28], ['PETSMART 77', -35.6, 31], ['TARGET 0044', -21.8, 33], ['STARBUCKS 1182', -6.25, 35], ['KROGER #412', -68.9, 38], ['PIZZA HUT 441', -24.5, 40]];
  return list.map(([desc, amount, ago]) => { const t = { id: uid(), date: A(-ago), desc, amount }; t.category = E.categorize(t); return t; });
}
function sample() {
  const d = today(), A = n => E.addDays(d, n);
  const st = { ...blank(), balance: 200,
    incomes: [{ id: 'job', name: 'Main job', amount: 1500, schedule: { type: 'biweekly', anchor: d } }],
    bills: [
      { id: uid(), name: 'Rent', amount: 900, due: A(3), repeat: 'monthly' },
      { id: uid(), name: 'Electric', amount: 120, due: A(5), repeat: 'monthly' },
      { id: uid(), name: 'Phone', amount: 60, due: A(8), repeat: 'monthly' },
      { id: uid(), name: 'Car insurance', amount: 600, due: A(84), repeat: 'quarterly' }],
    goals: [{ id: uid(), name: 'Emergency fund', target: 1000, saved: 0, targetDate: A(140) },
            { id: uid(), name: 'Vacation', target: 2000, saved: 0, fixed: 50 }], sample: true,
    expected: [{ id: uid(), name: 'Tax refund', total: 800, received: 0, perPayment: 0, repeat: 'once', nextDate: A(21) }],
    transactions: sampleTx(A), catBudgets: { Groceries: 400, 'Dining out': 90, 'Gas & transport': 150 },
    incomeLog: Array.from({ length: 52 }, (_, i) => ({ id: uid(), date: A(-14 * (i + 1)), amount: i < 26 ? 1500 : 1400, source: 'job', sourceName: 'Main job' })) };
  st.bills.push({ id: uid(), name: 'Store card', amount: 25, due: A(18), repeat: 'monthly', isDebt: true, debtBalance: 450, rate: 26 },
    { id: uid(), name: 'Credit card', amount: 75, due: A(22), repeat: 'monthly', isDebt: true, debtBalance: 2400, rate: 22.9 });
  st.settings.extraDebt = 20;
  st.goals[0].saved = 300; st.goals[0].history = [{ date: A(-70), saved: 0 }, { date: A(-56), saved: 50 }, { date: A(-42), saved: 120 }, { date: A(-28), saved: 180 }, { date: A(-14), saved: 240 }, { date: A(-1), saved: 300 }];
  st.goals[1].saved = 250; st.goals[1].history = [{ date: A(-56), saved: 50 }, { date: A(-28), saved: 150 }, { date: A(-1), saved: 250 }];
  return st;
}

/* ---------- screens ---------- */
function welcome() {
  return `<div class="welcome"><img class="logo" src="icon.svg" alt=""><h1>Plan every paycheck</h1>
  <p class="mute">Cashflow tells you how much of each paycheck goes to each bill and goal. Everything stays on this device. Nothing connects to a bank.</p>
  <ol class="steps"><li>Enter your current balance</li><li>Add your income and how often it arrives</li><li>Add your bills in priority order, and any goals</li><li>Log each paycheck and follow the plan</li></ol>
  <div class="actions"><button data-act="start">Set up my own</button><button class="ghost" data-act="sample">Try with sample data</button></div></div>`;
}

function home() {
  const safe = E.safeToSpend(state);
  const cur = state.paychecks.at(-1);
  const npd = E.nextPayday(state, today());
  const t0 = E.toDay(today());
  const occ = [];
  for (const b of state.bills.filter(b => b.active !== false)) {
    let d = b.due;
    for (let k = 0; d && k < 40 && E.toDay(d) <= t0 + 30; k++) { occ.push({ b, due: d, amount: k ? (b.partialOf || b.amount) : b.amount }); d = E.nextDue({ ...b, due: d }); }
  }
  occ.sort((a, b) => a.due.localeCompare(b.due));
  const band = (lo, hi) => occ.filter(o => { const n = E.toDay(o.due) - t0; return n > lo && n <= hi; });
  const held = Object.values(state.setAside).reduce((a, b) => a + b, 0);
  let h = `<div class="tophead"><h1>Home</h1><button class="add" data-act="addtx" aria-label="Add a transaction">${SVG('<path d="M12 5v14M5 12h14"/>')}</button></div>`;
  if (state.sample) h += `<div class="alert ok small">You're looking at sample data. Erase it under More when you're ready for your own.</div>`;
  h += backupNudge();
  h += `<section class="hero"><div class="label">Safe to spend</div><div class="big">${fmt(safe.left)}</div>
    <div class="sub">${cur ? (safe.over ? `${fmt(safe.over)} over the ${fmt(safe.total)} from your ${nice(cur.date)} paycheck` : safe.spent ? `${fmt(safe.spent)} spent of ${fmt(safe.total)} from your ${nice(cur.date)} paycheck` : `From your ${nice(cur.date)} paycheck`) : 'Log a paycheck to get your plan'}</div>
    <div class="actions"><button data-act="log">+ Log paycheck</button><button class="ghost" data-act="balance">Update balance</button></div></section>`;
  if (cur && cur.plan.shortBy > 0) h += shortAlert(cur);
  const warn = lookAhead().find(r => r.shortBy > 0);
  if (warn) h += `<div class="alert"><b>Heads up: ${nice(warn.date)} paycheck</b>Looks ${fmt(warn.shortBy)} short for ${warn.short.map(x => esc(x.name)).join(', ')}.<div class="actions"><a class="btn" href="#ahead" style="display:inline-flex;align-items:center;text-decoration:none;background:var(--card);color:var(--red);border-color:var(--card)">See the look-ahead</a></div></div>`;
  h += `<div class="stats"><div class="stat"><span>Balance</span><b class="money">${fmt(state.balance)}</b></div><div class="stat"><span>Next payday</span><b>${nice(npd)}</b></div><div class="stat"><span>Saved for later bills</span><b class="money">${fmt(held)}</b></div><div class="stat"><span>Cushion</span><b class="money">${fmt(state.settings.cushion)}</b></div></div>
`;
  const row = o => { const late = E.toDay(o.due) < t0; return `<div class="row${late ? ' short' : ''}">${ico(late ? 'catchup' : o.b.isDebt ? 'debt' : 'bill')}<div class="grow"><b>${esc(o.b.name)}</b><span class="tag">${late ? 'Overdue since ' : 'Due '}${nice(o.due)}${late ? '' : ` · in ${E.toDay(o.due) - t0 === 0 ? 'today' : (E.toDay(o.due) - t0) + ' day' + (E.toDay(o.due) - t0 === 1 ? '' : 's')}`.replace('in today', 'today')}</span></div><span class="money">${fmt(o.amount)}</span></div>`; };
  const section = (title, list, empty) => `<div class="sechead"><h2>${title}</h2>${list.length ? `<span class="money mute">${fmt(E.r2(list.reduce((a, o) => a + o.amount, 0)))}</span>` : ''}</div>` +
    (list.length ? `<div class="card list">${list.map(row).join('')}</div>` : `<div class="card"><p class="mute small" style="margin:0">${empty}</p></div>`);
  h += spendCard();
  h += section('Next 7 days', band(-Infinity, 7), 'Nothing due this week.');
  h += section('In 8 to 14 days', band(7, 14), 'Nothing due next week.');
  h += section('In 15 to 30 days', band(14, 30), 'Nothing due in this stretch.');
  return h;
}

function shortAlert(cur) {
  const names = cur.plan.items.filter(i => (i.kind === 'bill' || i.kind === 'catchup') && i.gets < i.need).map(i => esc(i.name)).join(', ');
  return `<div class="alert"><b>Short by ${fmt(cur.plan.shortBy)}</b>${names} can't be fully covered after your spending money.
  <div class="actions"><button class="danger" style="background:var(--card)" data-act="fixes">See ways to fix it</button></div></div>`;
}

function plan() {
  const cur = state.paychecks.at(-1);
  if (!cur) return `<h1>Paycheck plan</h1><div class="card"><p class="mute">Log a paycheck to see where each dollar should go.</p><button data-act="log">+ Log paycheck</button></div>`;
  const p = cur.plan, ticked = cur.ticked || {};
  let h = `<p class="mute small" style="margin:8px 4px 0">${nice(cur.date)} paycheck</p><h1 style="margin-top:0">${fmt(cur.amount)}</h1><p class="mute small">${fmt(p.available)} available after the ${fmt(state.settings.cushion)} cushion and money already saved. Next payday ${nice(p.nextPayday)}. Tick each item once you've paid or moved it.</p>`;
  if (p.shortBy > 0) h += shortAlert(cur);
  h += `<div class="card list">` + p.items.map((it, i) => {
    const pct = it.need > 0 ? Math.round(100 * it.gets / it.need) : 100;
    const isShort = it.gets < it.need, tickable = !['spend', 'extra'].includes(it.kind) && (it.gets > 0 || it.kind === 'bill' || it.kind === 'catchup');
    const isBill = it.kind === 'bill' || it.kind === 'catchup';
    const pill = it.kind === 'extra' || !isShort ? '' : it.gets === 0 && !isBill ? '<span class="pill paused">Paused</span>' : `<span class="pill">Short ${fmt(it.need - it.gets)}</span>`;
    const cls = !isShort || it.kind === 'extra' ? '' : (isBill || it.gets > 0) ? ' short' : ' paused';
    return `<div class="row${cls}${ticked[i] ? ' ticked' : ''}">${ico(it.kind)}
      <div class="grow"><b>${esc(it.name)}</b>${pill}<span class="tag">${KIND[it.kind]}${it.due ? ' · due ' + nice(it.due) : ''}${it.note ? ' · ' + esc(it.note) : ''}</span>${it.kind === 'extra' ? '' : `<div class="bar"><i style="width:${pct}%"></i></div>`}</div>
      <span class="money">${fmt(it.gets)}</span>
      ${tickable ? `<input type="checkbox" aria-label="Done: ${esc(it.name)}" data-tick="${i}" ${ticked[i] ? 'checked' : ''}>` : '<span style="width:26px;flex:none"></span>'}</div>`;
  }).join('') + `</div><div class="total"><span>Total to spend</span><span class="money">${fmt(p.spendTotal)}</span></div>`;
  if (!Object.keys(ticked).length) h += `<div class="actions"><button class="ghost" data-act="replan">Recalculate</button><button class="danger" data-act="unlog">Remove this paycheck</button></div>`;
  return h;
}

let simCache = null;
function lookAhead() { const k = JSON.stringify(state) + today(); if (!simCache || simCache.k !== k) simCache = { k, rows: E.simulate(state, { months: 6 }) }; return simCache.rows; }
const monthName = d => { const [y, m] = d.split('-').map(Number); return new Date(y, m - 1, 1).toLocaleDateString('en-US', { month: 'short', year: '2-digit' }).replace(' ', " '"); };
function ahead() {
  const rows = lookAhead(), bad = rows.filter(r => r.shortBy > 0), thin = rows.filter(r => !r.shortBy && r.spendBelowMin > 0);
  const irregular = state.incomes.some(i => i.schedule.type === 'irregular');
  const seg = `<div class="seg" role="tablist"><button role="tab" aria-selected="${aheadView === 'outlook'}" data-aview="outlook">Outlook</button><button role="tab" aria-selected="${aheadView === 'calendar'}" data-aview="calendar">Calendar</button></div>`;
  if (aheadView === 'calendar') return `<h1>Looking ahead</h1>${seg}${calendar()}`;
  let h = `<h1>Looking ahead</h1>${seg}<p class="mute small">The next 6 months, paycheck by paycheck, if each income arrives at its usual amount and you follow each plan.${irregular ? ' Irregular income isn’t counted, since its timing is unknown.' : ''}</p>`;
  if (!rows.length) return h + `<div class="card"><p class="mute" style="margin:0">Add income with a regular schedule to see the look-ahead.</p></div>`;
  h += bad.length ? `<div class="alert"><b>${bad.length} paycheck${bad.length > 1 ? 's' : ''} coming up short</b>First on ${nice(bad[0].date)}: ${bad[0].short.map(x => `${esc(x.name)} short ${fmt(x.by)}`).join(', ')}. Adding money or moving a due date now gives you time.</div>`
    : `<div class="alert ok"><b>All bills covered for 6 months</b>${thin.length ? `${thin.length} paycheck${thin.length > 1 ? 's' : ''} leave less than your minimum spending money.` : 'Every paycheck also covers your minimum spending money.'}</div>`;
  h += `<div class="card list">` + rows.map(r => `<div class="row${r.shortBy ? ' short' : ''}"><div class="ico k-${r.shortBy ? 'catchup' : 'spend'}" style="font-weight:700;font-size:12px;line-height:1.1;text-align:center">${nice(r.date).replace(' ', '<br>')}</div>
    <div class="grow"><b>${fmt(r.amount)} in</b>${r.shortBy ? `<span class="pill">Short ${fmt(r.shortBy)}</span>` : r.paused.length ? '<span class="pill paused">Savings paused</span>' : ''}
    <span class="tag">${fmt(r.billsPaid)} to bills${r.short.length ? ' · short: ' + r.short.map(x => esc(x.name)).join(', ') : ''}${r.paused.length ? ' · paused: ' + r.paused.map(esc).join(', ') : ''}</span></div>
    <div style="text-align:right"><span class="money">${fmt(r.spendTotal)}</span><span class="tag">to spend</span></div></div>`).join('') + `</div>`;
  // 12-month bill view
  const from = today(), occ = E.occurrences(state, from, E.addMonths(from, 12));
  const months = []; for (let i = 0; i < 12; i++) { const d = E.addMonths(from, i, 1).slice(0, 7); months.push({ key: d, total: 0, big: [] }); }
  for (const o of occ) { const m = months.find(x => x.key === (o.overdue ? from.slice(0, 7) : o.due.slice(0, 7))); if (!m) continue; m.total += o.amount; if (['quarterly', 'yearly', 'once'].includes(o.bill.repeat)) m.big.push(o); }
  const max = Math.max(1, ...months.map(m => m.total));
  h += `<h2>Bills over the next 12 months</h2><div class="card list">` + months.map(m => `<div class="row"><div style="width:58px;flex:none;font-weight:600">${monthName(m.key + '-01')}</div>
    <div class="grow"><div class="bar" style="margin:0 0 4px;height:10px"><i style="width:${Math.round(100 * m.total / max)}%"></i></div>${m.big.length ? `<span class="tag">Includes ${m.big.map(o => `${esc(o.bill.name)} ${fmt(o.amount)}`).join(', ')}</span>` : ''}</div>
    <span class="money">${fmt(E.r2(m.total))}</span></div>`).join('') + `</div><p class="small mute" style="margin:8px 4px">Quarterly and yearly bills are named so you can see the big months coming. Cashflow already saves toward them each paycheck.</p>`;
  return h;
}

function fixesForm() {
  const c = state.paychecks.at(-1), p = c.plan;
  const shortItems = p.items.filter(i => (i.kind === 'bill' || i.kind === 'catchup') && i.gets < i.need);
  const goalsWith = state.goals.filter(g => g.active !== false && (g.saved || 0) > 0);
  const spend = p.items.find(i => i.kind === 'spend');
  let f = `<p class="mute small">Short by ${fmt(p.shortBy)}. Pick any of these. The plan recalculates after each one.</p>`;
  if (spend.gets > 0) f += `<div class="card"><b>Lower spending money this time</b><p class="small mute">Spend ${fmt(p.suggestedSpend)} instead of ${fmt(spend.gets)} from this paycheck.</p><button type="button" data-fix="lower">Lower to ${fmt(p.suggestedSpend)}</button></div>`;
  for (const g of goalsWith) { const amt = Math.min(g.saved, p.shortBy); f += `<div class="card"><b>Use ${esc(g.name)} savings</b><p class="small mute">${fmt(g.saved)} saved. Move ${fmt(amt)} back to cover bills.</p><button type="button" class="ghost" data-fix="goal:${g.id}">Use ${fmt(amt)}</button></div>`; }
  for (const it of shortItems) {
    const b = state.bills.find(x => x.id === it.ref); if (!b) continue;
    f += `<div class="card"><b>${esc(b.name)}</b><p class="small mute">${it.kind === 'catchup' ? 'It\u2019s overdue. Spread what\u2019s left over a few paychecks:' : 'Pay part now and the rest over the next few paychecks, or update the date if the company gave you more time:'}</p><div class="actions" style="margin-top:0">` +
      '<span class="small" style="align-self:center;font-weight:600">Spread over</span>' + [2, 3, 4].map(n => `<button type="button" class="ghost" style="padding:0 16px" data-fix="spread:${b.id}:${n}" aria-label="Spread over ${n} paychecks">${n}</button>`).join('') + '<span class="small mute" style="align-self:center">paychecks</span>' +
      `</div><div class="actions" style="margin-top:8px"><button type="button" class="ghost" data-fix="due:${b.id}">The due date moved</button></div></div>`;
  }
  f += `<p class="small mute">You can also tick a bill that is only partly covered. Cashflow records what you paid and keeps the rest as a catch-up.</p>`;
  sheet('Ways to fix the shortfall', f, () => {});
  $('#sheet form .actions:last-child button[type=submit], #sheet form > .actions > button:not([type])')?.remove();
  $('#sheet form').addEventListener('click', e => {
    const fx = e.target.closest('[data-fix]')?.dataset.fix; if (!fx) return;
    const [kind, id, n] = fx.split(':');
    if (kind === 'due') { const b = state.bills.find(x => x.id === id); close(); return billForm(b); }
    set(s => {
      const c = s.paychecks.at(-1);
      c.paidLog = R.payments(c); // the plan is rebuilt below, so keep what was already paid from it
      if (kind === 'lower') { c.plan = E.buildPlan(s, c, { alreadyDeposited: true, minSpend: c.plan.suggestedSpend }); c.lowered = true; c.ticked = {}; c.undo = {}; c.order = []; return; }
      if (kind === 'goal') { const g = s.goals.find(x => x.id === id); const amt = Math.min(g.saved, c.plan.shortBy); g.saved = E.r2(g.saved - amt); s.balance = E.r2(s.balance + amt); }
      if (kind === 'spread') { const b = s.bills.find(x => x.id === id); b.spreadOver = Number(n); if (E.toDay(b.due) >= E.toDay(c.date)) b.due = E.addDays(c.date, -1); }
      c.plan = E.buildPlan(s, c, { alreadyDeposited: true }); c.ticked = {}; c.undo = {}; c.order = [];
    });
    close();
  });
}

function listScreen(title, intro, items, rowFn, addLabel, addAct) {
  return `<h1>${title}</h1><p class="mute small">${intro}</p>${items.length ? `<div class="card list">${items.map(rowFn).join('')}</div>` : '<div class="card"><p class="mute" style="margin:0">Nothing here yet.</p></div>'}<div class="actions"><button data-act="${addAct}">+ ${addLabel}</button></div>`;
}
const bills = () => debtCard() + listScreen('Bills', 'Top of the list is paid first when money is tight. Use the arrows to change the order.',
  state.bills.filter(b => b.active !== false), (b, i, arr) => `<div class="row edit">${ico(b.isDebt ? 'debt' : 'bill')}<div class="grow"><b>${i + 1}. ${esc(b.name)}</b><span class="tag">${REPEAT[b.repeat] || ''}, next due ${nice(b.due)}${b.isDebt ? `, debt balance ${fmt(b.debtBalance || 0)}` : ''}${state.setAside[b.id] ? `, ${fmt(state.setAside[b.id])} saved` : ''}</span></div><span class="money">${fmt(b.amount)}</span>
  <button class="icon" aria-label="Move ${esc(b.name)} up" data-up="${b.id}" ${i ? '' : 'disabled'}>↑</button><button class="icon" aria-label="Move ${esc(b.name)} down" data-down="${b.id}" ${i < arr.length - 1 ? '' : 'disabled'}>↓</button><button class="icon" aria-label="Edit ${esc(b.name)}" data-edit-bill="${b.id}">✎</button></div>`, 'Add bill or debt', 'addbill');
const backToMore = `<p class="small" style="margin:8px 4px 0"><a href="#more" style="color:var(--brand);font-weight:600;text-decoration:none">‹ More</a></p>`;
function goals() {
  const list = state.goals.filter(g => g.active !== false);
  let h = `${backToMore}<h1>Goals</h1><p class="mute small">Goals get money after spending money and bills. Top of the list goes first.</p>`;
  if (!list.length) return h + `<div class="card"><p class="mute" style="margin:0">Nothing here yet.</p></div><div class="actions"><button data-act="addgoal">+ Add goal</button></div>`;
  const tot = list.reduce((a, g) => a + (g.saved || 0), 0), totT = list.reduce((a, g) => a + g.target, 0);
  h += `<div class="stats"><div class="stat"><span>Saved toward goals</span><b class="money">${fmt(E.r2(tot))}</b></div><div class="stat"><span>Still to go</span><b class="money">${fmt(E.r2(Math.max(0, totT - tot)))}</b></div></div>`;
  h += list.map((g, i) => {
    const pct = Math.min(100, Math.round(100 * (g.saved || 0) / g.target)), pace = E.goalPace(g, today());
    const paceText = pace.done ? 'Reached. Nice work.' : pace.finish ? `At this pace: ${monYr(pace.finish)}${pace.onTrack === true ? ' · on track' : pace.onTrack === false ? ` · behind target (${nice(g.targetDate)})` : ''}` : 'Your pace shows once you’ve saved over a few weeks.';
    return `<div class="card goal"><div class="row" style="border:0;padding:0">${ring(pct)}<div class="grow"><b style="font-size:17px">${esc(g.name)}</b><span class="tag">${fmt(g.saved || 0)} of ${fmt(g.target)}${g.targetDate ? ' by ' + nice(g.targetDate) + ', ' + g.targetDate.slice(0, 4) : `, ${fmt(g.fixed || 0)} per paycheck`}</span>
      <span class="tag" style="color:${pace.onTrack === false ? 'var(--red)' : 'var(--brand)'};font-weight:600">${paceText}</span></div>
      <button class="icon" aria-label="Move ${esc(g.name)} up" data-gup="${g.id}" ${i ? '' : 'disabled'}>↑</button><button class="icon" aria-label="Edit ${esc(g.name)}" data-edit-goal="${g.id}">✎</button></div>${goalChart(g, pace)}</div>`;
  }).join('');
  return h + `<div class="actions"><button data-act="addgoal">+ Add goal</button></div>`;
}
function ring(pct) {
  const r = 26, c = 2 * Math.PI * r;
  return `<svg class="ring" viewBox="0 0 64 64" width="64" height="64" role="img" aria-label="${pct}% saved"><circle cx="32" cy="32" r="${r}" fill="none" stroke="var(--line)" stroke-width="7"/><circle cx="32" cy="32" r="${r}" fill="none" stroke="var(--brand)" stroke-width="7" stroke-linecap="round" stroke-dasharray="${(c * pct / 100).toFixed(1)} ${c.toFixed(1)}" transform="rotate(-90 32 32)"/><text x="32" y="37" text-anchor="middle" font-size="14" font-weight="700" fill="currentColor">${pct}%</text></svg>`;
}
function goalChart(g, pace) {
  const h = (g.history || []).filter(x => x.date <= today()); if (h.length < 2) return '';
  const end = pace.finish && !pace.done ? pace.finish : (g.targetDate && g.targetDate > h.at(-1).date ? g.targetDate : h.at(-1).date);
  const x0 = E.toDay(h[0].date), x1 = Math.max(E.toDay(end), x0 + 1), W = 300, H = 90, P = 6;
  const X = d => P + (E.toDay(d) - x0) / (x1 - x0) * (W - 2 * P), Y = v => H - P - v / g.target * (H - 2 * P);
  const pts = h.map(p => `${X(p.date).toFixed(1)},${Y(Math.min(p.saved, g.target)).toFixed(1)}`).join(' ');
  const last = h.at(-1);
  const proj = pace.finish && !pace.done ? `<line x1="${X(last.date)}" y1="${Y(last.saved)}" x2="${X(pace.finish)}" y2="${Y(g.target)}" stroke="var(--brand)" stroke-width="2" stroke-dasharray="4 4" opacity=".6"/>` : '';
  const tgt = g.targetDate && E.toDay(g.targetDate) <= x1 ? `<line x1="${X(g.targetDate)}" x2="${X(g.targetDate)}" y1="${P}" y2="${H - P}" stroke="var(--mute)" stroke-width="1" stroke-dasharray="2 3"/>` : '';
  return `<svg class="gchart" viewBox="0 0 ${W} ${H}" preserveAspectRatio="none" role="img" aria-label="${esc(g.name)} saved over time"><line x1="${P}" x2="${W - P}" y1="${Y(g.target)}" y2="${Y(g.target)}" stroke="var(--line)" stroke-width="1"/>${tgt}<polygon points="${X(h[0].date)},${H - P} ${pts} ${X(last.date)},${H - P}" fill="var(--brand)" opacity=".1"/><polyline points="${pts}" fill="none" stroke="var(--brand)" stroke-width="2.5" stroke-linejoin="round" stroke-linecap="round"/>${proj}<circle cx="${X(last.date)}" cy="${Y(last.saved)}" r="4" fill="var(--brand)"/></svg>
  <div class="gaxis small mute"><span>${nice(h[0].date)}</span><span>${pace.finish && !pace.done ? 'Goal ' + monYr(pace.finish) : 'Today'}</span></div>`;
}
const incomeCard = () => (state.incomes.length ? `<div class="card list">${state.incomes.map(incRow).join('')}</div>` : '<div class="card"><p class="mute" style="margin:0">Add each source of money and how often it arrives.</p></div>') + '<div class="actions"><button data-act="addinc">+ Add income</button></div>';
const income = () => listScreen('Income', 'Add each source of money and how often it arrives. Cashflow uses this to find your next payday.',
  state.incomes, i => incRow(i));
const incRow = i => (`<div class="row">${ico('spend')}<div class="grow"><b>${esc(i.name)}</b><span class="tag">${SCHED[i.schedule.type]}${i.variable ? ', amount varies' : ''}</span></div><span class="money">${fmt(i.amount)}</span><button class="icon" aria-label="Edit ${esc(i.name)}" data-edit-inc="${i.id}">✎</button></div>`);

function more() {
  const gl = state.goals.filter(g => g.active !== false);
  const s = state.settings, age = state.lastBackup ? Math.floor(E.toDay(today()) - E.toDay(state.lastBackup)) : null;
  return `<h1>More</h1><h2>Income</h2>${incomeCard()}
  <a class="card row" href="#history" style="text-decoration:none;color:inherit;padding:14px 18px">${ico('extra')}<div class="grow"><b>Income history</b><span class="tag">This month ${fmt(E.incomeStats(state.incomeLog, today()).thisMonth)} · this year ${fmt(E.incomeStats(state.incomeLog, today()).thisYear)}</span></div><span class="mute" aria-hidden="true">›</span></a>
  <h2>Money owed to you</h2>${expectedCard()}
  <h2>Goals</h2><a class="card row" href="#goals" style="text-decoration:none;color:inherit;padding:14px 18px">${ico('goal')}<div class="grow"><b>Savings goals</b><span class="tag">${gl.length ? `${fmt(E.r2(gl.reduce((a, g) => a + (g.saved || 0), 0)))} saved toward ${gl.length} goal${gl.length === 1 ? '' : 's'}` : 'Add something to save for'}</span></div><span class="mute" aria-hidden="true">›</span></a>
  <h2>Reports</h2><a class="card row" href="#report" style="text-decoration:none;color:inherit;padding:14px 18px">${ico('bill')}<div class="grow"><b>Budget report</b><span class="tag">Money in, bills, spending and budgets by month, to share or save</span></div><span class="mute" aria-hidden="true">›</span></a>
  <h2>Backup</h2>
  <div class="card"><p class="small mute">${age === null ? '<b style="color:var(--red)">No backup yet.</b> ' : `Last backup ${nice(state.lastBackup)}${age ? ` (${age} day${age === 1 ? '' : 's'} ago)` : ', today'}. `}Your data lives only on this device. Keep a backup file somewhere safe, like iCloud Drive or Google Drive. You can protect it with a password.</p><div class="actions" style="margin-top:4px"><button data-act="backup">Back up now</button><button class="ghost" data-act="import">Restore</button></div></div>
  <h2>App lock</h2><div class="card">${lockKey ? `<p class="small mute"><b style="color:var(--brand)">On.</b> A PIN is needed to open Cashflow, and your data is stored encrypted on this device. It locks again after a minute in the background.</p><div class="actions" style="margin-top:4px"><button class="ghost" data-act="locknow">Lock now</button><button class="danger" data-act="lockoff">Turn off</button></div>` : `<p class="small mute">Ask for a PIN when Cashflow opens, and keep your data encrypted on this device.</p><button data-act="lockon">Set a PIN</button>`}</div>
  <h2>Settings</h2><form id="settings" class="card grid2">
  <div><label for="s-min">Minimum spending money per paycheck ($)</label><input id="s-min" type="number" step="0.01" min="0" value="${s.minSpend}"></div>
  <div><label for="s-cush">Cushion never handed out ($)</label><input id="s-cush" type="number" step="0.01" min="0" value="${s.cushion}"></div>
  <div><label for="s-debt">Extra toward debts per paycheck ($)</label><input id="s-debt" type="number" step="0.01" min="0" value="${s.extraDebt || 0}"></div>
  <div><label for="s-bk">Remind me to back up</label><select id="s-bk">${[[7, 'Every week'], [14, 'Every 2 weeks'], [30, 'Every month'], [0, 'Never']].map(([v, l]) => `<option value="${v}" ${Number(s.backupEvery ?? 7) === v ? 'selected' : ''}>${l}</option>`).join('')}</select></div>
  <div style="align-self:end;padding-top:14px"><button>Save settings</button></div></form>
  <h2>Start over</h2><div class="card"><p class="mute small">Erases everything on this device. Save a backup first if you might want it back.</p><button class="danger" data-act="erase">Erase all data</button></div>`;
}


/* ---------- phase 3: debts, money owed to you, income history ---------- */
const monthsText = m => m === null ? 'never at this rate' : m < 12 ? `${m} month${m === 1 ? '' : 's'}` : `${Math.floor(m / 12)} yr${m >= 24 ? 's' : ''}${m % 12 ? ` ${m % 12} mo` : ''}`;
const monYr = d => d ? (([y, m]) => new Date(y, m - 1, 1).toLocaleDateString('en-US', { month: 'short', year: 'numeric' }))(d.split('-').map(Number)) : '';
function debtCard() {
  const sum = E.debtSummary(state, today());
  if (!sum.debts.length) return '';
  const hasExtra = sum.extraMonthly > 0, saved = E.r2(sum.totalInterestMin - sum.totalInterestExtra);
  let h = `<h1>Debts</h1><section class="hero" style="padding:20px"><div class="label">Debt-free by</div><div class="big" style="font-size:clamp(34px,10vw,44px)">${sum.debtFree[hasExtra ? 'withExtra' : 'minOnly'] ? monYr(sum.debtFree[hasExtra ? 'withExtra' : 'minOnly']) : 'Not yet'}</div>
    <div class="sub">${hasExtra ? `Paying ${fmt(state.settings.extraDebt)} extra per paycheck, smallest balance first. Saves ${fmt(saved)} in interest vs minimums only.` : 'Paying minimums only. Set an extra amount per paycheck under More to see how much sooner.'}</div></section>`;
  h += `<div class="card list">` + sum.debts.map(d => {
    const w = hasExtra ? d.withExtra : d.minOnly;
    return `<div class="row${w.never ? ' short' : ''}">${ico('debt')}<div class="grow"><b>${esc(d.name)}</b><span class="tag">${fmt(d.balance)} at ${d.rate}% · about ${fmt(d.monthlyMin)}/month minimum</span>
      <span class="tag">${w.never ? 'The minimum doesn’t cover the interest, so this never gets paid off.' : `Paid off ${monYr(w.payoff)} (${monthsText(w.months)}), ${fmt(w.interest)} interest`}${hasExtra && !d.minOnly.never && d.minOnly.months !== w.months ? ` · minimums only: ${monYr(d.minOnly.payoff)}` : ''}${hasExtra && d.minOnly.never ? ' · never on minimums only' : ''}</span></div></div>`;
  }).join('') + `</div><p class="small mute" style="margin:8px 4px 0">Estimates assume the rate and minimum stay the same. Update each balance from your statement now and then.</p>`;
  return h;
}

const REP_EXP = { once: 'One payment', weekly: 'Weekly', biweekly: 'Every 2 weeks', monthly: 'Monthly' };
function expectedCard() {
  const list = state.expected.filter(e => e.active !== false);
  return (list.length ? `<div class="card list">${list.map(e => { const left = E.r2(e.total - (e.received || 0)); return `<div class="row">${ico('setaside')}<div class="grow"><b>${esc(e.name)}</b><span class="tag">${fmt(e.received || 0)} of ${fmt(e.total)} received · ${left > 0 ? `next ${fmt(Math.min(e.perPayment || left, left))} ${nice(e.nextDate)}` : 'paid in full'}</span><div class="bar"><i style="width:${Math.round(100 * (e.received || 0) / e.total)}%"></i></div></div>
    ${left > 0 ? `<button class="ghost" style="min-height:38px;padding:0 14px;font-size:14px" data-recv="${e.id}">Got it</button>` : ''}<button class="icon" aria-label="Edit ${esc(e.name)}" data-edit-exp="${e.id}">✎</button></div>`; }).join('')}</div>`
    : '<div class="card"><p class="mute" style="margin:0">Track money people owe you, like a loan you made, a reimbursement or contract work. It counts toward the look-ahead until it arrives.</p></div>') + '<div class="actions"><button data-act="addexp">+ Add money owed to you</button></div>';
}
function expForm(e) {
  e = e || { name: '', total: '', received: 0, perPayment: '', repeat: 'once', nextDate: E.addDays(today(), 7) };
  sheet(e.id ? 'Edit money owed to you' : 'Money owed to you', field('name', 'Who or what', e.name, 'text', 'required placeholder="Loan to Sam"') +
    `<div class="grid2"><div>${field('total', 'Total owed ($)', e.total, 'number', 'required')}</div><div>${field('received', 'Already received ($)', e.received || 0, 'number')}</div></div>` +
    select('repeat', 'How it arrives', REP_EXP, e.repeat) + `<div class="grid2"><div>${field('perPayment', 'Each payment ($)', e.perPayment || '', 'number')}</div><div>${field('nextDate', 'Next payment expected', e.nextDate, 'date', 'required')}</div></div>`,
    v => set(s => { const ne = { ...e, name: v.name.trim(), total: num(v.total), received: num(v.received), repeat: v.repeat, perPayment: v.repeat === 'once' ? 0 : num(v.perPayment), nextDate: v.nextDate }; if (e.id) s.expected[s.expected.findIndex(x => x.id === e.id)] = ne; else s.expected.push({ ...ne, id: uid() }); }),
    e.id && (() => set(s => { s.expected = s.expected.filter(x => x.id !== e.id); })));
}
function recvForm(e) {
  const left = E.r2(e.total - (e.received || 0));
  sheet(`Payment from ${e.name}`, field('amount', 'Amount received ($)', Math.min(e.perPayment || left, left), 'number', 'required') + field('date', 'Date received', today(), 'date', 'required') + '<p class="small mute">This adds it to your balance and your income history.</p>',
    v => set(s => { const x = s.expected.find(y => y.id === e.id), amt = num(v.amount); x.received = E.r2((x.received || 0) + amt); s.balance = E.r2(s.balance + amt);
      const step = { weekly: 7, biweekly: 14 }[x.repeat]; x.nextDate = step ? E.addDays(x.nextDate, step) : x.repeat === 'monthly' ? E.addMonths(x.nextDate, 1) : x.nextDate;
      s.incomeLog.push({ id: uid(), date: v.date, amount: amt, source: 'exp:' + x.id, sourceName: x.name }); }));
}

function history() {
  const st = E.incomeStats(state.incomeLog, today()), max = Math.max(1, ...st.months.flatMap(m => [m.thisYear, m.lastYear]));
  const yoy = st.lastYearToDate > 0 ? Math.round(100 * (st.thisYear - st.lastYearToDate) / st.lastYearToDate) : null;
  const srcMax = Math.max(1, ...Object.values(st.bySource));
  let h = `${backToMore}<h1>Income history</h1>
  <div class="stats"><div class="stat"><span>This month</span><b class="money">${fmt(st.thisMonth)}</b></div><div class="stat"><span>This year</span><b class="money">${fmt(st.thisYear)}</b>${yoy !== null ? `<span style="color:${yoy >= 0 ? 'var(--brand)' : 'var(--red)'};font-weight:600">${yoy >= 0 ? '+' : ''}${yoy}% vs last year</span>` : ''}</div>
  <div class="stat"><span>Last year</span><b class="money">${fmt(st.lastYear)}</b></div><div class="stat"><span>All time</span><b class="money">${fmt(st.lifetime)}</b></div></div>`;
  if (!state.incomeLog.length) return h + '<div class="card"><p class="mute" style="margin:0">Your history builds as you log paychecks and payments.</p></div>';
  h += `<h2>By source</h2><div class="card list">${Object.entries(st.bySource).sort((a, b) => b[1] - a[1]).map(([k, v]) => `<div class="row"><div class="grow"><b>${esc(k)}</b><div class="bar"><i style="width:${Math.round(100 * v / srcMax)}%"></i></div></div><span class="money">${fmt(v)}</span></div>`).join('')}</div>`;
  h += `<div class="sechead"><h2>${st.year} vs ${st.year - 1}, by month</h2></div><div class="card list"><p class="small mute" style="margin:10px 0 2px"><span style="display:inline-block;width:10px;height:10px;border-radius:3px;background:var(--brand)"></span> ${st.year} &nbsp; <span style="display:inline-block;width:10px;height:10px;border-radius:3px;background:var(--mute);opacity:.45"></span> ${st.year - 1}</p>` +
    st.months.map(m => `<div class="row" style="padding:8px 0"><div style="width:36px;flex:none;font-weight:600;font-size:14px">${new Date(2000, m.m - 1, 1).toLocaleDateString('en-US', { month: 'short' })}</div><div class="grow"><div class="bar" style="margin:0 0 3px"><i style="width:${Math.round(100 * m.thisYear / max)}%"></i></div><div class="bar" style="margin:0"><i style="width:${Math.round(100 * m.lastYear / max)}%;background:var(--mute);opacity:.45"></i></div></div><span class="money small" style="width:76px;text-align:right">${m.thisYear ? fmt(m.thisYear) : '<span class="mute">–</span>'}</span></div>`).join('') + `</div>`;
  h += `<h2>Recent</h2><div class="card list">${[...state.incomeLog].sort((a, b) => b.date.localeCompare(a.date)).slice(0, 15).map(x => `<div class="row">${ico('spend')}<div class="grow"><b>${esc(x.sourceName)}</b><span class="tag">${nice(x.date)}, ${x.date.slice(0, 4)}</span></div><span class="money">${fmt(x.amount)}</span></div>`).join('')}</div>
  <div class="actions"><button class="ghost" data-act="addpast">+ Add past income</button></div><p class="small mute" style="margin:8px 4px">Add past income to fill in last year for the comparison. It doesn’t change your balance.</p>`;
  return h;
}
function pastForm() {
  sheet('Add past income', field('name', 'Source', state.incomes[0]?.name || '', 'text', 'required') + `<div class="grid2"><div>${field('amount', 'Amount ($)', '', 'number', 'required')}</div><div>${field('date', 'Date', '', 'date', 'required')}</div></div>`,
    v => set(s => { s.incomeLog.push({ id: uid(), date: v.date, amount: num(v.amount), source: 'past', sourceName: v.name.trim() || 'Other' }); }));
}


/* ---------- phase 4: backup, app lock, reminders ---------- */
function backupNudge() {
  const every = Number(state.settings.backupEvery ?? 7), hasData = state.bills.length || state.incomes.length;
  if (!every || !hasData || state.sample) return '';
  const age = state.lastBackup ? E.toDay(today()) - E.toDay(state.lastBackup) : null;
  if (age !== null && age < every) return '';
  if (state.backupSnooze && E.toDay(today()) < E.toDay(state.backupSnooze)) return '';
  return `<div class="alert ok"><b>${age === null ? 'Back up your data' : `Last backup was ${age} days ago`}</b>Everything lives only on this device. A backup file keeps it safe if your phone is lost or replaced.<div class="actions"><button data-act="backup">Back up now</button><button class="ghost" style="background:transparent;border-color:transparent;color:inherit" data-act="snooze">Remind me later</button></div></div>`;
}
function download(data, name, type = 'application/json') { const url = URL.createObjectURL(new Blob([data], { type })); const a = Object.assign(document.createElement('a'), { href: url, download: name }); document.body.append(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(url), 2000); }
function backupForm() {
  sheet('Back up your data', `<p class="small mute">Save the file somewhere other than this device, like iCloud Drive, Google Drive or an email to yourself.</p>
    <label class="check"><input type="checkbox" name="usepw" id="f-usepw"> Protect it with a password</label>
    <div id="pw-fields" hidden><div class="grid2"><div>${field('pw', 'Password', '', 'password', 'autocomplete="new-password"')}</div><div>${field('pw2', 'Same password again', '', 'password', 'autocomplete="new-password"')}</div></div><p class="small mute">Without this password the backup can't be opened, not even by you. Write it down somewhere safe.</p></div>
    <p id="bk-msg" class="small" style="color:var(--red)"></p>
    <div class="actions"><button type="button" data-bk="file">Save backup file</button><button type="button" class="ghost" data-bk="copy">Copy backup text</button></div>`, () => false);
  const f = $('#sheet form'); f.querySelector('button:not([type])')?.remove();
  $('#f-usepw').onchange = e => { $('#pw-fields').hidden = !e.target.checked; };
  f.addEventListener('click', async e => {
    const how = e.target.closest('[data-bk]')?.dataset.bk; if (!how) return;
    const usepw = $('#f-usepw').checked, pw = f.pw.value, msg = t => { $('#bk-msg').textContent = t; };
    if (usepw && pw.length < 6) return msg('Use a password of at least 6 characters.');
    if (usepw && pw !== f.pw2.value) return msg('The two passwords don’t match.');
    state.lastBackup = today(); delete state.backupSnooze; save();
    let text = JSON.stringify(state, null, 1);
    try { if (usepw) { msg('Encrypting…'); text = JSON.stringify(await C.encryptText(pw, text)); } } catch { return msg('Encryption isn’t available in this browser.'); }
    if (how === 'file') { download(text, `cashflow-backup-${today()}${usepw ? '-locked' : ''}.json`); close(); }
    else { try { await navigator.clipboard.writeText(text); e.target.textContent = 'Copied'; msg(''); } catch { msg('Copying is blocked here. Use Save backup file instead.'); } }
  });
}
function lockOnForm() {
  sheet('Set a PIN', `${field('pin', 'PIN (4 to 8 digits)', '', 'password', 'inputmode="numeric" pattern="[0-9]{4,8}" required autocomplete="new-password"')}${field('pin2', 'Same PIN again', '', 'password', 'inputmode="numeric" required autocomplete="new-password"')}
    <p class="small mute">Your data will be encrypted with this PIN. If you forget it, the only way back in is to erase and restore a backup file, so back up first.</p><p id="pin-err" class="small" style="color:var(--red)"></p>`,
    v => {
      if (!/^\d{4,8}$/.test(v.pin)) { $('#pin-err').textContent = 'Use 4 to 8 digits.'; return false; }
      if (v.pin !== v.pin2) { $('#pin-err').textContent = 'The two PINs don’t match.'; return false; }
      $('#pin-err').textContent = 'Setting up…';
      const salt = C.newSalt();
      C.deriveKey(v.pin, salt).then(k => { lockKey = k; lockSalt = salt; save(); close(); }).catch(() => { $('#pin-err').textContent = 'Encryption isn’t available in this browser.'; });
      return false;
    });
}
function lockScreen() {
  return `<div class="welcome"><img class="logo" src="icon.svg" alt=""><h1>Cashflow is locked</h1><p class="mute">Enter your PIN.</p>
  <form id="unlock" class="card" style="max-width:320px;margin:16px auto"><label for="u-pin" class="small mute" style="font-weight:500">PIN</label><input id="u-pin" type="password" inputmode="numeric" autocomplete="current-password" style="text-align:center;font-size:24px;letter-spacing:.4em">
  <p id="u-err" class="small" style="color:var(--red);min-height:1.4em;margin:8px 0 0"></p><button style="width:100%">Unlock</button></form>
  <details class="small mute" style="max-width:320px;margin:0 auto;text-align:left"><summary>Forgot your PIN?</summary><p style="margin-top:8px">Your data is encrypted with the PIN, so it can't be recovered without it. You can erase this device's data and restore a backup file.</p><button class="danger" data-act="erase">Erase and start over</button></details></div>`;
}
async function unlock(pin) {
  const err = $('#u-err');
  try {
    const box = JSON.parse(localStorage.getItem(KEY)), salt = C.unb64(box.salt);
    err.textContent = 'Unlocking…';
    const key = await C.deriveKey(pin, salt);
    const s = JSON.parse(await C.decryptWithKey(key, box));
    lockKey = key; lockSalt = salt; locked = false; state = migrate(s); render();
  } catch { err.textContent = 'That PIN didn’t work.'; $('#u-pin').value = ''; $('#u-pin').focus(); }
}
function lockNow() { if (!lockKey) return; save(); saving.then(() => { state = null; lockKey = null; locked = true; $('#sheet').innerHTML = ''; render(); }); }
document.addEventListener('visibilitychange', () => {
  if (document.hidden) hiddenAt = Date.now();
  else if (lockKey && Date.now() - hiddenAt > 60000) lockNow();
});

/* ---------- phase 4: calendar ---------- */
let aheadView = 'outlook', calMonth = null, calDay = null;
function calendar() {
  const t = today(); calMonth = calMonth || t.slice(0, 7); calDay = calDay || t;
  const [y, m] = calMonth.split('-').map(Number), first = `${calMonth}-01`, days = new Date(Date.UTC(y, m, 0)).getUTCDate(), last = `${calMonth}-${String(days).padStart(2, '0')}`;
  const ev = {}; const add = (d, e) => (ev[d] = ev[d] || []).push(e);
  for (const o of E.occurrences(state, first, last)) if (!o.overdue) add(o.due, { k: o.bill.isDebt ? 'debt' : 'bill', name: o.bill.name, amount: o.amount });
  for (const d of E.allPaydays(state, E.addDays(first, -1), last)) for (const inc of state.incomes) if (E.payDates(inc, E.addDays(d, -1), d).length) add(d, { k: 'pay', name: inc.name, amount: inc.amount });
  for (const x of E.expectedDates(state, E.addDays(first, -1), last)) add(x.date, { k: 'exp', name: x.name, amount: x.amount });
  // tight stretches: from a short payday until the next payday
  const sim = lookAhead(), tight = new Set();
  sim.forEach((r, i) => { if (r.shortBy > 0) { const end = sim[i + 1] ? sim[i + 1].date : E.addDays(r.date, 14); for (let d = r.date; E.toDay(d) < E.toDay(end); d = E.addDays(d, 1)) tight.add(d); } });
  const lead = (new Date(y, m - 1, 1).getDay() + 6) % 7; // weeks start Monday
  const cells = Array.from({ length: lead }, () => '<div></div>').concat(Array.from({ length: days }, (_, i) => {
    const d = `${calMonth}-${String(i + 1).padStart(2, '0')}`, list = ev[d] || [];
    const dots = ['pay', 'exp', 'bill', 'debt'].filter(k => list.some(e => e.k === k)).map(k => `<i class="dot d-${k}"></i>`).join('');
    return `<button class="day${d === t ? ' today' : ''}${d === calDay ? ' sel' : ''}${tight.has(d) ? ' tight' : ''}" data-day="${d}" aria-label="${nice(d)}${list.length ? `, ${list.length} item${list.length > 1 ? 's' : ''}` : ''}"><span>${i + 1}</span><span class="dots">${dots}</span></button>`;
  })).join('');
  const sel = (ev[calDay] || []), billTotal = Object.entries(ev).reduce((a, [, l]) => a + l.filter(e => e.k === 'bill' || e.k === 'debt').reduce((x, e) => x + e.amount, 0), 0);
  const label = { pay: 'Payday', exp: 'Money owed to you', bill: 'Bill due', debt: 'Debt payment due' };
  return `<div class="card" style="padding:14px"><div class="calhead"><button class="icon" data-cal="-1" aria-label="Previous month">‹</button><b>${new Date(y, m - 1, 1).toLocaleDateString('en-US', { month: 'long', year: 'numeric' })}</b><button class="icon" data-cal="1" aria-label="Next month">›</button></div>
    <div class="cal">${['M', 'T', 'W', 'T', 'F', 'S', 'S'].map(w => `<div class="wd">${w}</div>`).join('')}${cells}</div>
    <p class="small mute legend"><span><i class="dot d-pay"></i>Payday</span><span><i class="dot d-bill"></i>Bill</span><span><i class="dot d-debt"></i>Debt</span><span><i class="dot d-exp"></i>Owed to you</span><span><i class="swatch"></i>Tight stretch</span></p></div>
  <p class="small mute" style="margin:0 4px">Bills this month: <b class="money" style="color:var(--ink)">${fmt(E.r2(billTotal))}</b></p>
  <div class="sechead"><h2>${nice(calDay)}${tight.has(calDay) ? ' <span class="pill">Tight</span>' : ''}</h2></div>
  ${sel.length ? `<div class="card list">${sel.map(e => `<div class="row">${ico({ pay: 'spend', exp: 'setaside', bill: 'bill', debt: 'debt' }[e.k])}<div class="grow"><b>${esc(e.name)}</b><span class="tag">${label[e.k]}</span></div><span class="money"${e.k === 'pay' || e.k === 'exp' ? ' style="color:var(--brand)"' : ''}>${e.k === 'pay' || e.k === 'exp' ? '+' : ''}${fmt(e.amount)}</span></div>`).join('')}</div>` : '<div class="card"><p class="mute small" style="margin:0">Nothing on this day.</p></div>'}`;
}


/* ---------- phase 5: spending, categories, CSV import ---------- */
let spendMonth = null;
function spendCard() {
  const cur = state.paychecks.at(-1);
  if (!state.transactions.length) return `<a class="card row" href="#spending" style="text-decoration:none;color:inherit;padding:14px 18px">${ico('debt')}<div class="grow"><b>Track your spending</b><span class="tag">Add purchases by hand or import a statement file</span></div><span class="mute" aria-hidden="true">›</span></a>`;
  const from = cur ? cur.date : E.addDays(today(), -13), sp = E.spendingByCategory(cur ? state.transactions.filter(E.isPurchase) : state.transactions, from, today());
  const budget = cur ? cur.plan.spendTotal : null, pct = budget ? Math.min(100, Math.round(100 * sp.total / Math.max(1, budget))) : 0, over = budget !== null && sp.total > budget;
  return `<a class="card" href="#spending" style="display:block;text-decoration:none;color:inherit"><div style="display:flex;justify-content:space-between;align-items:baseline"><b>Spent since ${cur ? 'payday' : 'two weeks ago'}</b><span class="money" style="${over ? 'color:var(--red)' : ''}">${fmt(sp.total)}${budget !== null ? `<span class="mute" style="font-weight:500"> of ${fmt(budget)}</span>` : ''}</span></div>
    ${budget !== null ? `<div class="bar${over ? ' over' : ''}" style="height:8px"><i style="width:${pct}%${over ? ';background:var(--red)' : ''}"></i></div>` : ''}
    <span class="tag" style="margin-top:6px">${sp.byCategory.slice(0, 3).map(([c, v]) => `${esc(c)} ${fmt(v)}`).join(' · ') || 'No spending yet'}</span></a>`;
}
const CAT_COLORS = ['#0f766e', '#0e7490', '#2e90fa', '#7a5af8', '#ee46bc', '#f79009', '#12b76a', '#e5484d', '#667085', '#a15c07', '#475467'];
function spending() {
  spendMonth = spendMonth || today().slice(0, 7);
  const [y, m] = spendMonth.split('-').map(Number), from = `${spendMonth}-01`, to = E.addDays(E.addMonths(from, 1, 1), -1);
  const sp = E.spendingByCategory(state.transactions, from, to);
  const prev = E.spendingByCategory(state.transactions, E.addMonths(from, -1, 1), E.addDays(from, -1)).total;
  let h = `<h1>Spending</h1>
  <div class="actions" style="margin-top:6px"><button data-act="addtx">+ Add spending</button><button class="ghost" data-act="importcsv">Import CSV</button><button class="ghost" data-act="editcats">Edit categories</button></div>
  <div class="card" style="padding:14px"><div class="calhead"><button class="icon" data-smonth="-1" aria-label="Previous month">‹</button><b>${new Date(y, m - 1, 1).toLocaleDateString('en-US', { month: 'long', year: 'numeric' })}</b><button class="icon" data-smonth="1" aria-label="Next month">›</button></div>
  <div style="text-align:center;margin:6px 0 4px"><div class="big" style="font-size:40px;color:var(--ink)">${fmt(sp.total)}</div><span class="small mute">${prev ? `${sp.total <= prev ? fmt(E.r2(prev - sp.total)) + ' less' : fmt(E.r2(sp.total - prev)) + ' more'} than last month` : 'spent this month'}</span></div>`;
  const b = E.budgetRows(state, sp.byCategory), color = i => CAT_COLORS[i % CAT_COLORS.length];
  if (b.budget) h += `<p class="small" style="text-align:center;margin:0;font-weight:600;color:${b.left < 0 ? 'var(--red)' : 'var(--brand)'}">${b.left < 0 ? `${fmt(-b.left)} over the ${fmt(b.budget)} budgeted` : `${fmt(b.left)} left of ${fmt(b.budget)} budgeted`}</p>`;
  if (sp.byCategory.length) h += `<div class="stackbar">${sp.byCategory.map(([c, v], i) => `<i style="width:${(100 * v / sp.total).toFixed(2)}%;background:${color(i)}" title="${esc(c)}"></i>`).join('')}</div>`;
  else h += `<p class="mute small" style="text-align:center">No spending recorded this month.</p>`;
  h += b.rows.map((r, i) => {
    const over = r.left !== null && r.left < 0;
    return `<div class="row catrow"><i class="dot" style="width:10px;height:10px;background:${color(i)}"></i><div class="grow"><b>${esc(r.name)}</b>
      ${r.budget ? `<div class="bar"><i style="width:${Math.min(100, Math.round(100 * r.spent / r.budget))}%;background:${over ? 'var(--red)' : color(i)}"></i></div>` : ''}
      <div class="catline"><span><b class="money">${fmt(r.spent)}</b> spent</span><button class="link${over ? ' over' : ''}" data-budget="${esc(r.name)}" aria-label="${r.budget ? 'Change' : 'Set'} budget for ${esc(r.name)}">${!r.budget ? 'Set budget' : over ? `<b class="money">${fmt(-r.left)}</b> over ${fmt(r.budget)}` : `<b class="money">${fmt(r.left)}</b> left of ${fmt(r.budget)}`}</button></div></div></div>`;
  }).join('');
  h += `</div>`;
  const tx = state.transactions.filter(t => t.date >= from && t.date <= to).sort((a, b) => b.date.localeCompare(a.date) || 0);
  if (tx.length) h += `<h2>Transactions</h2><p class="small mute" style="margin:0 4px 8px">Change a category and Cashflow remembers it for that store next time.</p><div class="card list">${tx.map(t => `<div class="row"><div class="grow"><b style="font-size:15px">${esc(t.desc)}</b><span class="tag">${nice(t.date)}</span>
    <select class="catsel" data-txcat="${t.id}" aria-label="Category for ${esc(t.desc)}">${[...state.categories, 'Other', 'Income', 'Transfer'].map(c => `<option ${c === t.category ? 'selected' : ''}>${esc(c)}</option>`).join('')}</select></div><span class="money"${t.amount > 0 ? ' style="color:var(--brand)"' : ''}>${t.amount > 0 ? '+' : ''}${fmt(Math.abs(t.amount))}</span><button class="icon" aria-label="Delete ${esc(t.desc)}" data-deltx="${t.id}">×</button></div>`).join('')}</div>`;
  return h + `<p class="small mute" style="margin:12px 4px">Purchases you add, and imported ones you tick, lower your balance and safe to spend. Deleting one puts the money back.</p>`;
}
const catOptions = skip => Object.fromEntries([...state.categories, 'Other'].filter(c => c !== skip).map(c => [c, c]));
function categories() {
  const count = c => state.transactions.filter(t => t.category === c).length, used = n => n ? `${n} transaction${n === 1 ? '' : 's'}` : 'Not used yet';
  const budget = c => state.catBudgets[c] ? ` · ${fmt(state.catBudgets[c])} a month` : '';
  return `<p class="small" style="margin:8px 4px 0"><a href="#spending" style="color:var(--brand);font-weight:600;text-decoration:none">‹ Spending</a></p><h1>Categories</h1>
  <p class="mute small">Renaming a category updates everything already in it. Budgets are per month. Other, Income and Transfer are always there.</p>
  <div class="card list">${state.categories.map((c, i) => `<div class="row"><div class="grow"><b>${esc(c)}</b><span class="tag">${used(count(c))}${budget(c)}</span></div><button class="icon" aria-label="Edit ${esc(c)}" data-edit-cat="${i}">✎</button><button class="icon" aria-label="Delete ${esc(c)}" data-del-cat="${i}">×</button></div>`).join('') || '<p class="mute" style="margin:12px 0">No categories of your own yet.</p>'}<div class="row"><div class="grow"><b>Other</b><span class="tag">${used(count('Other'))}${budget('Other')}</span></div><button class="icon" aria-label="Edit budget for Other" data-budget="Other">✎</button></div></div>
  <div class="actions"><button data-act="addcat">+ Add category</button></div>`;
}
const budgetField = c => field('budget', 'Monthly budget ($), optional', state.catBudgets[c] || '', 'number', 'inputmode="decimal" placeholder="No budget"');
function budgetForm(c) {
  sheet(`${c} budget`, budgetField(c) + '<p class="small mute" style="margin-top:8px">Applies to every month. Leave it blank for no budget.</p>', v => set(s => E.setCategoryBudget(s, c, v.budget)));
}
function catForm(old) {
  const at = state.categories.indexOf(old);
  sheet(old ? 'Edit category' : 'Add category', field('name', 'Name', old || '', 'text', 'required maxlength="30"') + budgetField(old) + '<p id="cat-err" class="small" style="color:var(--red);margin-top:8px"></p>', v => {
    const err = E.categoryError(state, v.name, old); if (err) { $('#cat-err').textContent = err; return false; }
    set(s => { if (old) E.renameCategory(s, old, v.name); else E.addCategory(s, v.name); E.setCategoryBudget(s, old ? s.categories[at] : s.categories.at(-1), v.budget); });
  });
}
function delCatForm(name) {
  const n = state.transactions.filter(t => t.category === name).length;
  sheet(`Delete ${name}?`, select('to', n ? `Move its ${n} transaction${n === 1 ? '' : 's'} to` : 'Put future matches in', catOptions(name), 'Other') + '<p class="small mute" style="margin-top:8px">Your purchases stay. Only the category goes away.</p>',
    v => set(s => E.deleteCategory(s, name, v.to)));
  $('#sheet form button:not([type])').textContent = 'Delete';
}
function txForm() {
  sheet('Add spending', `<div class="grid2"><div>${field('amount', 'Amount ($)', '', 'number', 'required inputmode="decimal"')}</div><div>${field('date', 'Date', today(), 'date', 'required')}</div></div>${field('desc', 'What for', '', 'text', 'required placeholder="Groceries at Kroger"')}` +
    select('category', 'Category', catOptions(), 'Other') +
    `<p class="small mute">This lowers your balance (now ${fmt(state.balance)}) and your safe to spend.</p>`,
    v => set(s => { const amt = E.r2(num(v.amount)); s.balance = E.r2(s.balance - amt); s.transactions.push({ id: uid(), date: v.date, desc: v.desc.trim(), amount: -amt, category: v.category, manual: true, fromBalance: true }); }));
  $('#f-desc').addEventListener('input', e => { const c = E.categorize({ desc: e.target.value, amount: -1 }, state.catRules, state.catAlias); if (c !== 'Other') $('#f-category').value = c; });
}
function csvForm() {
  let rows = null, map = null, inc = null;
  // a balance typed in on a given day already includes that day's purchases
  let since = state.balanceAsOf ? E.addDays(state.balanceAsOf, 1) : state.paychecks.at(-1)?.date || today();
  sheet('Import a statement (CSV)', `<p class="small mute">Download a CSV file of transactions from your bank’s website, then choose it here. The file is read on this device and never uploaded.</p>
    <label for="f-csv">CSV file</label><input id="f-csv" type="file" accept=".csv,text/csv,text/plain"><div id="csv-map"></div><p id="csv-msg" class="small" style="color:var(--red)"></p>`, () => {
      if (!rows) { $('#csv-msg').textContent = 'Choose a file first.'; return false; }
      if (!inc) return false;
      set(s => {
        for (const { t, take } of inc.rows) {
          t.id = uid(); t.category = E.categorize(t, s.catRules, s.catAlias);
          if (take) { t.fromBalance = true; s.balance = E.r2(s.balance + t.amount); }
          s.transactions.push(t);
        }
        for (const l of inc.linked) s.transactions.find(t => t.id === l.id).importedAs = l.importedAs;
        s.lastImport = { date: today(), added: inc.rows.length, skipped: inc.skipped + inc.linked.length };
      });
      spendMonth = inc.rows.length ? inc.rows.map(r => r.t.date).sort().at(-1).slice(0, 7) : spendMonth; location.hash = 'spending';
    });
  const f = $('#sheet form'), saveBtn = f.querySelector('button:not([type])'); saveBtn.textContent = 'Import'; saveBtn.disabled = true;
  const colSel = (name, label, val, allowNone) => `<div><label for="m-${name}">${label}</label><select id="m-${name}" data-m="${name}">${allowNone ? `<option value="-1" ${val < 0 ? 'selected' : ''}>(none)</option>` : ''}${rows[0].map((h, i) => `<option value="${i}" ${i === val ? 'selected' : ''}>${map.hasHeader ? esc(h || `Column ${i + 1}`) : `Column ${i + 1} (e.g. ${esc(String(h).slice(0, 18))})`}</option>`).join('')}</select></div>`;
  function preview() {
    const flip = $('#m-sign')?.value === 'positive', all = E.toTransactions(rows, map, flip), box = $('#csv-prev'); inc = null; if (!box) return;
    if (!all.length) { box.innerHTML = '<p class="small" style="color:var(--red)">No transactions found with these columns. Try different choices above.</p>'; saveBtn.disabled = true; return; }
    inc = E.planImport(state, all, since);
    inc.rows.sort((a, b) => b.t.date.localeCompare(a.t.date));
    saveBtn.disabled = !inc.rows.length && !inc.linked.length;
    const n = inc.rows.length, notes = [inc.skipped && `${inc.skipped} already imported`, inc.linked.length && `${inc.linked.length} you already added by hand`].filter(Boolean);
    box.innerHTML = `<p class="small" style="margin-top:14px"><b>${n}</b> new transaction${n === 1 ? '' : 's'}${notes.length ? `. Skipping ${notes.join(' and ')}` : ''}.</p>
      ${inc.rows.some(r => r.purchase) ? `<label for="m-since">Take purchases off my balance from</label><input id="m-since" type="date" value="${since}">
      <p class="small mute" style="margin-top:6px">Pick the first day your balance in Cashflow doesn’t include yet. Ticked purchases come off your balance and safe to spend.</p>` : ''}
      <div class="card list" style="margin:8px 0">${inc.rows.map((r, i) => `<label class="row" for="m-t${i}" style="padding:8px 0;margin:0;font-weight:400"><div class="grow"><b style="font-size:14px">${esc(r.t.desc)}</b><span class="tag">${nice(r.t.date)}, ${r.t.date.slice(0, 4)} · ${r.bill ? `Looks like your ${esc(r.bill)} bill. Tick that in Plan instead` : esc(E.categorize(r.t, state.catRules, state.catAlias))}</span></div><span class="money" style="font-size:14px">${r.t.amount > 0 ? '+' : ''}${fmt(r.t.amount)}</span>${r.purchase ? `<input type="checkbox" id="m-t${i}" data-take="${i}" aria-label="Take ${esc(r.t.desc)} off my balance" ${r.take ? 'checked' : ''}>` : '<span style="width:26px;flex:none"></span>'}</label>`).join('')}</div>
      <p class="small" id="csv-total"></p><p class="small mute">Check that purchases show as minus amounts. If they don’t, change “Purchases show as”.</p>`;
    total();
  }
  function total() {
    const taken = E.r2(inc.rows.reduce((a, r) => a - (r.take ? r.t.amount : 0), 0));
    $('#csv-total').innerHTML = taken ? `<b>${fmt(taken)}</b> comes off your balance: ${fmt(state.balance)} becomes <b>${fmt(E.r2(state.balance - taken))}</b>.` : 'Your balance stays the same.';
  }
  function draw() {
    const split = map.amount < 0;
    $('#csv-map').innerHTML = `<div class="grid2">${colSel('date', 'Date column', map.date)}${colSel('desc', 'Description column', map.desc)}${split ? colSel('debit', 'Money out column', map.debit) + colSel('credit', 'Money in column', map.credit, true) : colSel('amount', 'Amount column', map.amount)}
      <div><label for="m-order">Date style</label><select id="m-order" data-m="order"><option value="MDY" ${map.order === 'MDY' ? 'selected' : ''}>Month first (12/31)</option><option value="DMY" ${map.order === 'DMY' ? 'selected' : ''}>Day first (31/12)</option></select></div>
      ${split ? '' : `<div><label for="m-sign">Purchases show as</label><select id="m-sign"><option value="negative">Minus amounts (-25.00)</option><option value="positive">Plus amounts (25.00)</option></select></div>`}</div>
      <label class="check" style="margin-top:10px"><input type="checkbox" id="m-split" ${split ? 'checked' : ''}> Money in and out are in separate columns</label><div id="csv-prev"></div>`;
    $('#csv-map').onchange = e => {
      const k = e.target.dataset.m, i = e.target.dataset.take;
      if (i !== undefined) { inc.rows[i].take = e.target.checked; return total(); }
      if (e.target.id === 'm-since') since = e.target.value || since;
      if (e.target.id === 'm-split') { if (e.target.checked) { map.debit = map.amount >= 0 ? map.amount : 0; map.credit = -1; map.amount = -1; } else { map.amount = map.debit >= 0 ? map.debit : 0; map.debit = map.credit = -1; } return draw(); }
      if (k) map[k] = k === 'order' ? e.target.value : Number(e.target.value);
      preview();
    };
    preview();
  }
  $('#f-csv').onchange = async e => {
    const file = e.target.files[0]; if (!file) return; $('#csv-msg').textContent = '';
    try { rows = E.parseCSV(await file.text()); if (rows.length < 1 || rows[0].length < 2) throw 0; map = E.guessColumns(rows); draw(); }
    catch { rows = null; $('#csv-map').innerHTML = ''; $('#csv-msg').textContent = 'That file doesn’t look like a CSV statement.'; }
  };
}

/* ---------- budget report ---------- */
let reportMonth = null, reportPurchases = false;
const reportNow = () => R.build(state, reportMonth, today());
function reportFile(kind) {
  const r = reportNow(), opts = { purchases: reportPurchases }, type = kind === 'pdf' ? 'application/pdf' : 'text/csv';
  return new File([kind === 'pdf' ? R.toPDF(r, opts) : R.toCSV(r, opts)], R.fileName(r, kind), { type });
}
function saveReport(kind) { const f = reportFile(kind); download(f, f.name, f.type); }
const canShareFiles = () => { try { return !!navigator.canShare?.({ files: [new File(['x'], 'x.pdf', { type: 'application/pdf' })] }); } catch { return false; } };
async function shareReport() {
  const f = reportFile('pdf');
  try { await navigator.share({ files: [f], title: `${R.monthTitle(reportMonth)} budget report` }); }
  catch (e) { if (e.name !== 'AbortError') download(f, f.name, f.type); } // closing the share menu isn't an error
}
function report() {
  reportMonth = reportMonth || today().slice(0, 7);
  const r = reportNow(), share = canShareFiles();
  const line = (name, amount, tag = '', style = '') => `<div class="row"><div class="grow"><b>${esc(name)}</b>${tag ? `<span class="tag">${tag}</span>` : ''}</div><span class="money"${style ? ` style="${style}"` : ''}>${fmt(amount)}</span></div>`;
  const section = (title, total, rows) => rows.length ? `<div class="sechead"><h2>${title}</h2>${total !== null ? `<span class="money mute">${fmt(total)}</span>` : ''}</div><div class="card list">${rows.join('')}</div>` : '';
  let h = `${backToMore}<h1>Budget report</h1>
  <div class="card" style="padding:14px"><div class="calhead" style="margin:0"><button class="icon" data-rmonth="-1" aria-label="Previous month">‹</button><b>${r.title}</b><button class="icon" data-rmonth="1" aria-label="Next month" ${r.current ? 'disabled' : ''}>›</button></div></div>`;
  if (r.empty) h += `<div class="card"><p class="mute" style="margin:0">Nothing recorded this month${r.current ? ' yet. Log a paycheck or add spending and it shows up here' : ''}.</p></div>`;
  else h += `<section class="hero"><div class="label">${R.leftLabel(r)}</div><div class="big" style="font-size:clamp(36px,11vw,50px)">${fmt(Math.abs(r.left))}</div><div class="sub">${fmt(r.totals.income)} came in${r.due.length ? ` · ${fmt(r.totals.due)} still unpaid` : ''}</div></section>
  <div class="card"><div class="actions" style="margin-top:0">${share ? '<button data-act="sharereport">Share PDF</button>' : ''}<button${share ? ' class="ghost"' : ''} data-act="savepdf">Save PDF</button><button class="ghost" data-act="savecsv">Save spreadsheet</button></div>
    <label class="check" style="margin-bottom:0"><input type="checkbox" id="rp-tx" ${reportPurchases ? 'checked' : ''}> List every purchase in the report</label>
    <p class="small mute" style="margin:10px 0 0">The report is made on this device. It only leaves if you share it, and the file isn’t password-protected.</p></div>`;
  if (!r.empty) h += section('Summary', null, R.summary(r).map(([k, v]) => line(k, v)));
  // one card per section, with a labelled subtotal above each group
  const grouped = (title, groups, extra = '') => groups.length ? `<div class="sechead"><h2>${title}</h2></div><div class="card list">${groups.map(g => `<div class="row" style="padding:14px 0 4px;border:0"><div class="grow small mute" style="font-weight:600">${esc(g.title)}</div><span class="money">${fmt(g.total)}</span></div>` +
    g.rows.map(x => `<div class="row" style="padding:10px 0 10px 12px"><div class="grow"><b style="font-size:15px">${esc(x.name)}</b>${x.note ? `<span class="tag"${x.late ? ' style="color:var(--red)"' : ''}>${esc(x.note)}</span>` : ''}</div><span class="money" style="font-weight:500">${fmt(x.amount)}</span></div>`).join('')).join('')}${extra}</div>` : '';
  h += grouped('Money in', R.incomeGroups(r));
  h += grouped('Bills and debts', R.billGroups(r), !r.empty && !r.due.length ? '<p class="small mute" style="margin:12px 0">Nothing left to pay for this month.</p>' : '');
  if (r.missingBills) h += '<p class="small mute" style="margin:8px 4px">Cashflow keeps your last 26 paychecks, so some bills paid this month may be missing.</p>';
  h += section('Spending by category', r.totals.spending, r.categories.map(c => {
    const over = c.left !== null && c.left < 0;
    return `<div class="row"><div class="grow"><b>${esc(c.name)}</b>${c.budget ? `<div class="bar"><i style="width:${Math.min(100, Math.round(100 * c.spent / c.budget))}%${over ? ';background:var(--red)' : ''}"></i></div><span class="tag" style="margin-top:4px${over ? ';color:var(--red)' : ''}">${over ? `${fmt(-c.left)} over` : `${fmt(c.left)} left of`} ${fmt(c.budget)}</span>` : ''}</div><span class="money">${fmt(c.spent)}</span></div>`;
  }));
  h += section('Goals', null, r.goals.map(g => line(g.name, g.saved, `of ${fmt(g.target)}`)));
  if (reportPurchases) h += section('Purchases', r.totals.spending, r.tx.map(t => line(t.desc, E.r2(-t.amount), `${nice(t.date)} · ${esc(t.category || 'Other')}`)));
  return h + `<p class="small mute" style="margin:12px 4px">Bills count in the month of the paycheck you ticked them off in. Expected income uses each source’s usual amount and leaves out irregular pay. It isn’t part of what’s left over until you log it.</p>`;
}

/* ---------- forms in a bottom sheet ---------- */
function sheet(title, fields, onSave, onDelete) {
  $('#sheet').innerHTML = `<div class="sheet"><form><h2 style="margin-top:0">${esc(title)}</h2>${fields}<div class="actions"><button>Save</button><button type="button" class="ghost" data-close>Cancel</button>${onDelete ? '<button type="button" class="danger" data-del>Delete</button>' : ''}</div></form></div>`;
  const f = $('#sheet form');
  f.onsubmit = e => { e.preventDefault(); const v = Object.fromEntries([...f.elements].filter(x => x.name).map(x => [x.name, x.type === 'checkbox' ? x.checked : x.value])); if (onSave(v) !== false) close(); };
  f.querySelector('[data-close]').onclick = close;
  if (onDelete) f.querySelector('[data-del]').onclick = () => { onDelete(); close(); };
  f.querySelector('input,select,textarea')?.focus();
}
const close = () => { $('#sheet').innerHTML = ''; render(); };
const field = (name, label, value = '', type = 'text', extra = '') => `<label for="f-${name}">${label}</label><input id="f-${name}" name="${name}" type="${type}" value="${esc(value)}" ${type === 'number' ? 'step="0.01" min="0"' : ''} ${extra}>`;
const select = (name, label, opts, value) => `<label for="f-${name}">${label}</label><select id="f-${name}" name="${name}">${Object.entries(opts).map(([k, v]) => `<option value="${esc(k)}" ${k === value ? 'selected' : ''}>${esc(v)}</option>`).join('')}</select>`;
const num = v => Math.max(0, Number(v) || 0);

function billForm(b) {
  b = b || { name: '', amount: '', due: today(), repeat: 'monthly' };
  sheet(b.id ? 'Edit bill' : 'Add a bill or debt',
    field('name', 'Name', b.name, 'text', 'required') + `<div class="grid2"><div>${field('amount', 'Amount ($)', b.amount, 'number', 'required')}</div><div>${field('due', 'Next due date', b.due, 'date', 'required')}</div></div>` + select('repeat', 'Repeats', REPEAT, b.repeat) +
    `<label class="check"><input type="checkbox" name="isDebt" ${b.isDebt ? 'checked' : ''}> This is a debt (credit card or loan)</label><div class="grid2"><div>${field('debtBalance', 'Debt balance ($), if a debt', b.debtBalance || '', 'number')}</div><div>${field('rate', 'Interest rate (%), if a debt', b.rate || '', 'number')}</div></div>`,
    v => set(s => { const nb = { ...b, name: v.name.trim(), amount: num(v.amount), due: v.due, dueDay: Number(v.due.slice(8)), repeat: v.repeat, isDebt: v.isDebt, debtBalance: num(v.debtBalance), rate: num(v.rate) }; if (b.id) s.bills[s.bills.findIndex(x => x.id === b.id)] = nb; else s.bills.push({ ...nb, id: uid() }); }),
    b.id && (() => set(s => { s.bills = s.bills.filter(x => x.id !== b.id); delete s.setAside[b.id]; })));
}
function goalForm(g) {
  g = g || { name: '', target: '', saved: 0 };
  sheet(g.id ? 'Edit goal' : 'Add a goal',
    field('name', 'Name', g.name, 'text', 'required') + `<div class="grid2"><div>${field('target', 'Target ($)', g.target, 'number', 'required')}</div><div>${field('saved', 'Already saved ($)', g.saved, 'number')}</div></div>` +
    `<div class="grid2"><div>${field('targetDate', 'Reach it by (optional)', g.targetDate || '', 'date')}</div><div>${field('fixed', 'Or a fixed amount per paycheck ($)', g.fixed || '', 'number')}</div></div>`,
    v => set(s => { const ng = { ...g, name: v.name.trim(), target: num(v.target), saved: num(v.saved), targetDate: v.targetDate || null, fixed: num(v.fixed) }; if (g.id) s.goals[s.goals.findIndex(x => x.id === g.id)] = ng; else s.goals.push({ ...ng, id: uid() }); }),
    g.id && (() => set(s => { s.goals = s.goals.filter(x => x.id !== g.id); })));
}
function incForm(i) {
  i = i || { name: '', amount: '', schedule: { type: 'biweekly', anchor: today(), days: [1, 15], day: 1 } };
  const sc = i.schedule;
  sheet(i.id ? 'Edit income' : 'Add income',
    field('name', 'Name', i.name, 'text', 'required placeholder="Main job"') + field('amount', 'Usual amount ($)', i.amount, 'number', 'required') +
    `<label class="check"><input type="checkbox" name="variable" ${i.variable ? 'checked' : ''}> The amount varies</label>` + select('type', 'How often', SCHED, sc.type) +
    `<p class="small mute">Weekly or every 2 weeks: give one recent or upcoming payday. Twice a month: the two days. Monthly: the day.</p>` +
    field('anchor', 'A payday (weekly or every 2 weeks)', sc.anchor || today(), 'date') + `<div class="grid2"><div>${field('d1', 'Day of month (monthly, or first of two)', (sc.days || [sc.day || 1])[0], 'number', 'max="31"')}</div><div>${field('d2', 'Second day (twice a month)', (sc.days || [1, 15])[1] || 15, 'number', 'max="31"')}</div></div>`,
    v => set(s => { const ni = { ...i, name: v.name.trim(), amount: num(v.amount), variable: v.variable, schedule: { type: v.type, anchor: v.anchor || today(), day: Number(v.d1) || 1, days: [Number(v.d1) || 1, Number(v.d2) || 15] } }; if (i.id) s.incomes[s.incomes.findIndex(x => x.id === i.id)] = ni; else s.incomes.push({ ...ni, id: uid() }); }),
    i.id && (() => set(s => { s.incomes = s.incomes.filter(x => x.id !== i.id); })));
}
function logForm() {
  const inc = state.incomes[0];
  sheet('Log a paycheck', (state.incomes.length ? select('src', 'From', Object.fromEntries(state.incomes.map(i => [i.id, i.name])), inc.id) : '') +
    field('amount', 'Amount received ($)', inc ? inc.amount : '', 'number', 'required') + field('date', 'Date received', today(), 'date', 'required') +
    `<p class="small mute">This adds the paycheck to your balance and builds the plan.</p>`,
    v => set(s => {
      const amount = num(v.amount);
      s.balance = E.r2(s.balance + amount);
      const pc = { id: uid(), date: v.date, amount, source: v.src, ticked: {}, undo: {} };
      pc.plan = E.buildPlan(s, pc, { alreadyDeposited: true });
      s.paychecks.push(pc); s.paychecks = s.paychecks.slice(-26); s.incomeLog.push({ id: pc.id, date: pc.date, amount, source: v.src, sourceName: (s.incomes.find(i => i.id === v.src) || {}).name || 'Paycheck' }); location.hash = 'plan';
    }));
}
function importForm() {
  sheet('Restore a backup', `<label for="f-file">Choose a backup file</label><input id="f-file" type="file" accept=".json,application/json"><label for="f-text">Or paste the backup text</label><textarea id="f-text" name="text" rows="5"></textarea><div id="pw-wrap" hidden><label for="f-pw">Backup password</label><input id="f-pw" name="pw" type="password" autocomplete="off"></div><p class="small mute">This replaces everything currently on this device.</p><p id="imp-err" class="small" style="color:var(--red)"></p>`,
    v => {
      const err = m => { $('#imp-err').textContent = m; };
      let d; try { d = JSON.parse(v.text); } catch { err('That does not look like a Cashflow backup.'); return false; }
      const finish = obj => { if (!obj || !obj.version || !Array.isArray(obj.bills)) return err('That does not look like a Cashflow backup.'); state = migrate(obj); save(); close(); };
      if (C.isBox(d)) {
        if (!v.pw) { $('#pw-wrap').hidden = false; $('#f-pw').focus(); err('This backup has a password. Enter it to restore.'); return false; }
        err('Unlocking…');
        C.decryptText(v.pw, d).then(t => finish(JSON.parse(t))).catch(() => err('That password didn\u2019t work.'));
        return false;
      }
      finish(d); return false;
    });
  $('#f-text').addEventListener('input', () => { try { if (C.isBox(JSON.parse($('#f-text').value))) $('#pw-wrap').hidden = false; } catch {} });
  $('#f-file').onchange = async e => { const f = e.target.files[0]; if (f) { $('#f-text').value = await f.text(); $('#f-text').dispatchEvent(new Event('input')); } };
}

/* ---------- actions ---------- */
function backupText() { state.lastBackup = today(); save(); return JSON.stringify(state, null, 1); }
const ACT = {
  start: () => { state = migrate(blank()); save(); location.hash = 'income'; render(); },
  sample: () => { state = migrate(sample()); save(); render(); },
  log: logForm, addtx: () => txForm(), addcat: () => catForm(), editcats: () => { location.hash = 'categories'; }, importcsv: () => csvForm(), fixes: fixesForm, backup: backupForm, lockon: lockOnForm, locknow: lockNow,
  lockoff: () => sheet('Turn off app lock?', '<p class="small mute">Cashflow will open without a PIN, and your data will be stored on this device without encryption.</p>', () => { lockKey = null; lockSalt = null; save(); }),
  snooze: () => set(s => { s.backupSnooze = E.addDays(today(), 3); }),
  balance: () => sheet('Update balance', field('bal', 'Total across your accounts right now ($)', state.balance, 'text', 'required inputmode="decimal"'), v => set(s => { s.balance = Number(v.bal) || 0; s.balanceAsOf = today(); })),
  addbill: () => billForm(), addgoal: () => goalForm(), addinc: () => incForm(),
  lower: () => set(s => { const c = s.paychecks.at(-1); const ns = c.plan.suggestedSpend; c.plan = E.buildPlan(s, c, { alreadyDeposited: true, minSpend: ns }); c.lowered = true; }),
  replan: () => set(s => { const c = s.paychecks.at(-1); c.plan = E.buildPlan(s, c, { alreadyDeposited: true }); c.lowered = false; }),
  unlog: () => set(s => { const c = s.paychecks.pop(); s.balance = E.r2(s.balance - c.amount); s.incomeLog = s.incomeLog.filter(x => x.id !== c.id); }),
  sharereport: shareReport, savepdf: () => saveReport('pdf'), savecsv: () => saveReport('csv'),
  addexp: () => expForm(), addpast: () => pastForm(),
  export_old: () => { const url = URL.createObjectURL(new Blob([backupText()], { type: 'application/json' })); const a = Object.assign(document.createElement('a'), { href: url, download: `cashflow-backup-${today()}.json` }); document.body.append(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(url), 2000); render(); },
  copy: async e => { try { await navigator.clipboard.writeText(backupText()); e.target.textContent = 'Copied'; } catch { e.target.textContent = 'Copy blocked here'; } },
  import: importForm,
  erase: () => sheet('Erase all data?', '<p>This removes every bill, goal, paycheck and setting from this device. It cannot be undone without a backup file.</p>', () => { try { localStorage.removeItem(KEY); } catch {} state = null; lockKey = null; lockSalt = null; locked = false; location.hash = 'home'; })
};
function move(list, id, dir) { const i = list.findIndex(x => x.id === id), j = i + dir; if (j < 0 || j >= list.length) return; [list[i], list[j]] = [list[j], list[i]]; }

document.addEventListener('click', e => {
  const t = e.target.closest('button,[data-act]'); if (!t || t.closest('#sheet')) return;
  const d = t.dataset;
  if (d.act && ACT[d.act]) return ACT[d.act](e);
  if (d.smonth) { spendMonth = E.addMonths(`${spendMonth}-01`, Number(d.smonth), 1).slice(0, 7); return render(); }
  if (d.rmonth) { reportMonth = E.addMonths(`${reportMonth}-01`, Number(d.rmonth), 1).slice(0, 7); return render(); }
  if (d.deltx) return set(s => { const t = s.transactions.find(t => t.id === d.deltx); if (t?.fromBalance) s.balance = E.r2(s.balance - t.amount); s.transactions = s.transactions.filter(x => x !== t); });
  if (d.aview) { aheadView = d.aview; return render(); }
  if (d.cal) { const [y, m] = (calMonth || today().slice(0, 7)).split('-').map(Number); calMonth = E.addMonths(`${y}-${String(m).padStart(2, '0')}-01`, Number(d.cal), 1).slice(0, 7); calDay = `${calMonth}-01`; return render(); }
  if (d.day) { calDay = d.day; return render(); }
  if (d.up) return set(s => move(s.bills, d.up, -1));
  if (d.down) return set(s => move(s.bills, d.down, 1));
  if (d.editCat) return catForm(state.categories[d.editCat]);
  if (d.budget) return budgetForm(d.budget);
  if (d.delCat) return delCatForm(state.categories[d.delCat]);
  if (d.gup) return set(s => move(s.goals, d.gup, -1));
  if (d.editBill) return billForm(state.bills.find(b => b.id === d.editBill));
  if (d.editGoal) return goalForm(state.goals.find(g => g.id === d.editGoal));
  if (d.recv) return recvForm(state.expected.find(e => e.id === d.recv));
  if (d.editExp) return expForm(state.expected.find(e => e.id === d.editExp));
  if (d.editInc) return incForm(state.incomes.find(i => i.id === d.editInc));
});
document.addEventListener('change', e => {
  if (e.target.id === 'rp-tx') { reportPurchases = e.target.checked; return render(); }
  const tc = e.target.dataset?.txcat;
  if (tc) return set(s => { const t = s.transactions.find(x => x.id === tc), k = E.ruleKey(t.desc), cat = e.target.value; s.catRules[k] = cat; for (const x of s.transactions) if (E.ruleKey(x.desc) === k) x.category = cat; });
  const i = e.target.dataset?.tick; if (i === undefined) return;
  set(s => {
    const c = s.paychecks.at(-1), it = c.plan.items[i];
    c.order = c.order || [];
    if (e.target.checked) { c.undo[i] = JSON.parse(JSON.stringify({ ...s, paychecks: [] })); Object.assign(s, E.applyItem(s, it), { paychecks: s.paychecks }); c.ticked[i] = true; c.order.push(i); }
    else if (c.undo[i]) { /* undo this tick and any made after it */
      const pos = c.order.indexOf(i), prev = c.undo[i];
      for (const k of c.order.splice(pos)) { delete c.undo[k]; delete c.ticked[k]; }
      Object.assign(s, E.restoreSnapshot(s, prev));
    }
  });
});
document.addEventListener('submit', e => {
  if (e.target.id === 'unlock') { e.preventDefault(); return unlock($('#u-pin').value); }
  if (e.target.id !== 'settings') return; e.preventDefault();
  set(s => { s.settings.minSpend = num($('#s-min').value); s.settings.cushion = num($('#s-cush').value); s.settings.extraDebt = num($('#s-debt').value); s.settings.backupEvery = Number($('#s-bk').value); });
});

function render() {
  const tab = (location.hash.slice(1) || 'home');
  $('#nav').innerHTML = state ? TABS.map(([k, v]) => `<a href="#${k}" class="${k === ({ history: 'more', income: 'more', goals: 'more', report: 'more', categories: 'spending' }[tab] || tab) ? 'on' : ''}">${IC[k]}${v}</a>`).join('') : '';
  if (locked) { $('#nav').innerHTML = ''; $('#app').innerHTML = lockScreen(); setTimeout(() => $('#u-pin')?.focus(), 0); return; }
  if (!state) { $('#app').innerHTML = welcome(); return; }
  const view = { home, plan, ahead, bills, goals, income, more, history, report, spending, categories }[tab] || home;
  $('#app').innerHTML = view();
}
addEventListener('hashchange', render);
render();
if ('serviceWorker' in navigator && location.protocol === 'https:') navigator.serviceWorker.register('sw.js').catch(() => {});
}
