{
const E = window.CashflowEngine;
const KEY = 'cashflow.v1';
const C = window.CashflowCrypto;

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
  s.expected = s.expected || [];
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
function set(fn) { fn(state); save(); render(); }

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
const TABS = [['home', 'Home'], ['plan', 'Plan'], ['ahead', 'Ahead'], ['bills', 'Bills'], ['goals', 'Goals'], ['more', 'More']];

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
    incomeLog: Array.from({ length: 52 }, (_, i) => ({ id: uid(), date: A(-14 * (i + 1)), amount: i < 26 ? 1500 : 1400, source: 'job', sourceName: 'Main job' })) };
  st.bills.push({ id: uid(), name: 'Store card', amount: 25, due: A(18), repeat: 'monthly', isDebt: true, debtBalance: 450, rate: 26 },
    { id: uid(), name: 'Credit card', amount: 75, due: A(22), repeat: 'monthly', isDebt: true, debtBalance: 2400, rate: 22.9 });
  st.settings.extraDebt = 20;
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
  let h = state.sample ? `<div class="alert ok small">You're looking at sample data. Erase it under More when you're ready for your own.</div>` : '';
  h += backupNudge();
  h += `<section class="hero"><div class="label">Safe to spend</div><div class="big">${fmt(cur ? cur.plan.spendTotal : 0)}</div>
    <div class="sub">${cur ? `From your ${nice(cur.date)} paycheck` : 'Log a paycheck to get your plan'}</div>
    <div class="actions"><button data-act="log">+ Log paycheck</button><button class="ghost" data-act="balance">Update balance</button></div></section>`;
  if (cur && cur.plan.shortBy > 0) h += shortAlert(cur);
  const warn = lookAhead().find(r => r.shortBy > 0);
  if (warn) h += `<div class="alert"><b>Heads up: ${nice(warn.date)} paycheck</b>Looks ${fmt(warn.shortBy)} short for ${warn.short.map(x => esc(x.name)).join(', ')}.<div class="actions"><a class="btn" href="#ahead" style="display:inline-flex;align-items:center;text-decoration:none;background:var(--card);color:var(--red);border-color:var(--card)">See the look-ahead</a></div></div>`;
  h += `<div class="stats"><div class="stat"><span>Balance</span><b class="money">${fmt(state.balance)}</b></div><div class="stat"><span>Next payday</span><b>${nice(npd)}</b></div><div class="stat"><span>Saved for later bills</span><b class="money">${fmt(held)}</b></div><div class="stat"><span>Cushion</span><b class="money">${fmt(state.settings.cushion)}</b></div></div>
`;
  const row = o => { const late = E.toDay(o.due) < t0; return `<div class="row${late ? ' short' : ''}">${ico(late ? 'catchup' : o.b.isDebt ? 'debt' : 'bill')}<div class="grow"><b>${esc(o.b.name)}</b><span class="tag">${late ? 'Overdue since ' : 'Due '}${nice(o.due)}${late ? '' : ` · in ${E.toDay(o.due) - t0 === 0 ? 'today' : (E.toDay(o.due) - t0) + ' day' + (E.toDay(o.due) - t0 === 1 ? '' : 's')}`.replace('in today', 'today')}</span></div><span class="money">${fmt(o.amount)}</span></div>`; };
  const section = (title, list, empty) => `<div class="sechead"><h2>${title}</h2>${list.length ? `<span class="money mute">${fmt(E.r2(list.reduce((a, o) => a + o.amount, 0)))}</span>` : ''}</div>` +
    (list.length ? `<div class="card list">${list.map(row).join('')}</div>` : `<div class="card"><p class="mute small" style="margin:0">${empty}</p></div>`);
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
      if (kind === 'lower') { c.plan = E.buildPlan(s, c, { alreadyDeposited: true, minSpend: c.plan.suggestedSpend }); c.lowered = true; return; }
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
const goals = () => listScreen('Goals', 'Goals get money after spending money and bills. Top of the list goes first.',
  state.goals.filter(g => g.active !== false), (g, i, arr) => `<div class="row">${ico('goal')}<div class="grow"><b>${esc(g.name)}</b><span class="tag">${fmt(g.saved || 0)} of ${fmt(g.target)}${g.targetDate ? ', by ' + nice(g.targetDate) : `, ${fmt(g.fixed || 0)} per paycheck`}</span><div class="bar"><i style="width:${Math.min(100, Math.round(100 * (g.saved || 0) / g.target))}%"></i></div></div>
  <button class="icon" aria-label="Move ${esc(g.name)} up" data-gup="${g.id}" ${i ? '' : 'disabled'}>↑</button><button class="icon" aria-label="Edit ${esc(g.name)}" data-edit-goal="${g.id}">✎</button></div>`, 'Add goal', 'addgoal');
const incomeCard = () => (state.incomes.length ? `<div class="card list">${state.incomes.map(incRow).join('')}</div>` : '<div class="card"><p class="mute" style="margin:0">Add each source of money and how often it arrives.</p></div>') + '<div class="actions"><button data-act="addinc">+ Add income</button></div>';
const income = () => listScreen('Income', 'Add each source of money and how often it arrives. Cashflow uses this to find your next payday.',
  state.incomes, i => incRow(i));
const incRow = i => (`<div class="row">${ico('spend')}<div class="grow"><b>${esc(i.name)}</b><span class="tag">${SCHED[i.schedule.type]}${i.variable ? ', amount varies' : ''}</span></div><span class="money">${fmt(i.amount)}</span><button class="icon" aria-label="Edit ${esc(i.name)}" data-edit-inc="${i.id}">✎</button></div>`);

function more() {
  const s = state.settings, age = state.lastBackup ? Math.floor(E.toDay(today()) - E.toDay(state.lastBackup)) : null;
  return `<h1>More</h1><h2>Income</h2>${incomeCard()}
  <a class="card row" href="#history" style="text-decoration:none;color:inherit;padding:14px 18px">${ico('extra')}<div class="grow"><b>Income history</b><span class="tag">This month ${fmt(E.incomeStats(state.incomeLog, today()).thisMonth)} · this year ${fmt(E.incomeStats(state.incomeLog, today()).thisYear)}</span></div><span class="mute" aria-hidden="true">›</span></a>
  <h2>Money owed to you</h2>${expectedCard()}<h2>Backup</h2>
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
  let h = `<p class="small" style="margin:8px 4px 0"><a href="#more" style="color:var(--brand);font-weight:600;text-decoration:none">‹ More</a></p><h1>Income history</h1>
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
function download(text, name) { const url = URL.createObjectURL(new Blob([text], { type: 'application/json' })); const a = Object.assign(document.createElement('a'), { href: url, download: name }); document.body.append(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(url), 2000); }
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
const select = (name, label, opts, value) => `<label for="f-${name}">${label}</label><select id="f-${name}" name="${name}">${Object.entries(opts).map(([k, v]) => `<option value="${k}" ${k === value ? 'selected' : ''}>${v}</option>`).join('')}</select>`;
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
  start: () => { state = blank(); save(); location.hash = 'income'; render(); },
  sample: () => { state = migrate(sample()); save(); render(); },
  log: logForm, fixes: fixesForm, backup: backupForm, lockon: lockOnForm, locknow: lockNow,
  lockoff: () => sheet('Turn off app lock?', '<p class="small mute">Cashflow will open without a PIN, and your data will be stored on this device without encryption.</p>', () => { lockKey = null; lockSalt = null; save(); }),
  snooze: () => set(s => { s.backupSnooze = E.addDays(today(), 3); }),
  balance: () => sheet('Update balance', field('bal', 'Total across your accounts right now ($)', state.balance, 'text', 'required inputmode="decimal"'), v => set(s => { s.balance = Number(v.bal) || 0; })),
  addbill: () => billForm(), addgoal: () => goalForm(), addinc: () => incForm(),
  lower: () => set(s => { const c = s.paychecks.at(-1); const ns = c.plan.suggestedSpend; c.plan = E.buildPlan(s, c, { alreadyDeposited: true, minSpend: ns }); c.lowered = true; }),
  replan: () => set(s => { const c = s.paychecks.at(-1); c.plan = E.buildPlan(s, c, { alreadyDeposited: true }); c.lowered = false; }),
  unlog: () => set(s => { const c = s.paychecks.pop(); s.balance = E.r2(s.balance - c.amount); s.incomeLog = s.incomeLog.filter(x => x.id !== c.id); }),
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
  if (d.aview) { aheadView = d.aview; return render(); }
  if (d.cal) { const [y, m] = (calMonth || today().slice(0, 7)).split('-').map(Number); calMonth = E.addMonths(`${y}-${String(m).padStart(2, '0')}-01`, Number(d.cal), 1).slice(0, 7); calDay = `${calMonth}-01`; return render(); }
  if (d.day) { calDay = d.day; return render(); }
  if (d.up) return set(s => move(s.bills, d.up, -1));
  if (d.down) return set(s => move(s.bills, d.down, 1));
  if (d.gup) return set(s => move(s.goals, d.gup, -1));
  if (d.editBill) return billForm(state.bills.find(b => b.id === d.editBill));
  if (d.editGoal) return goalForm(state.goals.find(g => g.id === d.editGoal));
  if (d.recv) return recvForm(state.expected.find(e => e.id === d.recv));
  if (d.editExp) return expForm(state.expected.find(e => e.id === d.editExp));
  if (d.editInc) return incForm(state.incomes.find(i => i.id === d.editInc));
});
document.addEventListener('change', e => {
  const i = e.target.dataset?.tick; if (i === undefined) return;
  set(s => {
    const c = s.paychecks.at(-1), it = c.plan.items[i];
    c.order = c.order || [];
    if (e.target.checked) { c.undo[i] = JSON.parse(JSON.stringify({ ...s, paychecks: [] })); Object.assign(s, E.applyItem(s, it), { paychecks: s.paychecks }); c.ticked[i] = true; c.order.push(i); }
    else if (c.undo[i]) { /* undo this tick and any made after it */
      const pos = c.order.indexOf(i), prev = c.undo[i];
      for (const k of c.order.splice(pos)) { delete c.undo[k]; delete c.ticked[k]; }
      Object.assign(s, prev, { paychecks: s.paychecks });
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
  $('#nav').innerHTML = state ? TABS.map(([k, v]) => `<a href="#${k}" class="${k === ({ history: 'more', income: 'more' }[tab] || tab) ? 'on' : ''}">${IC[k]}${v}</a>`).join('') : '';
  if (locked) { $('#nav').innerHTML = ''; $('#app').innerHTML = lockScreen(); setTimeout(() => $('#u-pin')?.focus(), 0); return; }
  if (!state) { $('#app').innerHTML = welcome(); return; }
  const navTab = { history: 'more', income: 'more' }[tab] || tab;
  const view = { home, plan, ahead, bills, goals, income, more, history }[tab] || home;
  $('#app').innerHTML = view();
}
addEventListener('hashchange', render);
render();
if ('serviceWorker' in navigator && location.protocol === 'https:') navigator.serviceWorker.register('sw.js').catch(() => {});
}
