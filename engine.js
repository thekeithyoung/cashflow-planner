/* Cashflow allocation engine. Pure functions, no network, no storage.
   Dates are 'YYYY-MM-DD' strings, handled as whole UTC days so time zones never shift them. */
(function (root) {
  'use strict';
  const DAY = 864e5;
  const toDay = s => { const [y, m, d] = s.split('-').map(Number); return Date.UTC(y, m - 1, d) / DAY; };
  const fromDay = n => new Date(n * DAY).toISOString().slice(0, 10);
  const addDays = (s, n) => fromDay(toDay(s) + n);
  const daysInMonth = (y, m) => new Date(Date.UTC(y, m, 0)).getUTCDate(); // m is 1-12
  const addMonths = (s, n, wantDay) => {
    let [y, m, d] = s.split('-').map(Number);
    m += n; y += Math.floor((m - 1) / 12); m = ((m - 1) % 12 + 12) % 12 + 1;
    d = Math.min(wantDay || d, daysInMonth(y, m));
    return `${y}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
  };
  const r2 = x => Math.round(x * 100) / 100;
  const todayLocal = () => { const t = new Date(); return `${t.getFullYear()}-${String(t.getMonth() + 1).padStart(2, '0')}-${String(t.getDate()).padStart(2, '0')}`; };

  /* Pay dates of one income source strictly after `after`, up to and including `until`. */
  function payDates(inc, after, until) {
    const out = [], s = inc.schedule || {}, a = toDay(after), u = toDay(until);
    if (s.type === 'weekly' || s.type === 'biweekly') {
      const step = s.type === 'weekly' ? 7 : 14, anchor = toDay(s.anchor);
      let k = Math.floor((a - anchor) / step) + 1, d = anchor + k * step;
      for (; d <= u; d += step) if (d > a) out.push(fromDay(d));
    } else if (s.type === 'semimonthly' || s.type === 'monthly') {
      const days = s.type === 'monthly' ? [s.day || 1] : (s.days || [1, 15]);
      let cur = addMonths(after, 0, 1);
      for (let i = 0; i < 400; i++) {
        const [y, m] = cur.split('-').map(Number);
        for (const dd of days) {
          const ds = `${y}-${String(m).padStart(2, '0')}-${String(Math.min(dd, daysInMonth(y, m))).padStart(2, '0')}`;
          const n = toDay(ds); if (n > a && n <= u) out.push(ds);
        }
        cur = addMonths(cur, 1, 1); if (toDay(cur) > u) break;
      }
    }
    return out.sort();
  }

  /* All paydays across every scheduled income, strictly after `after`, up to `until`. */
  function allPaydays(state, after, until) {
    const set = new Set();
    for (const inc of state.incomes || []) for (const d of payDates(inc, after, until)) set.add(d);
    return [...set].sort();
  }
  function nextPayday(state, date) {
    const list = allPaydays(state, date, addDays(date, 70));
    return list.length ? list[0] : addDays(date, 14); // irregular only: assume two weeks
  }
  /* How many paychecks, counting this one, arrive before `due`. */
  function paychecksBefore(state, date, due) {
    if (toDay(due) <= toDay(date)) return 1;
    return 1 + allPaydays(state, date, addDays(due, -1)).length;
  }

  function nextDue(bill) {
    switch (bill.repeat) {
      case 'weekly': return addDays(bill.due, 7);
      case 'biweekly': return addDays(bill.due, 14);
      case 'monthly': return addMonths(bill.due, 1, bill.dueDay);
      case 'quarterly': return addMonths(bill.due, 3, bill.dueDay);
      case 'yearly': return addMonths(bill.due, 12, bill.dueDay);
      default: return null; // one-time
    }
  }

  /* Build the plan for one paycheck. Order (decided by the person):
     1 cushion held back, 2 minimum spending, 3 bills due before next payday by priority,
     4 overdue catch-up by priority, 5 set-asides for later bills, 6 goals, 7 extra debt payoff
     (smallest balance first), 8 the rest is extra spending. */
  /* Purchases marked fromBalance have already lowered the balance.
     Total of those dated on or after `from` (all of them without it). */
  const purchasesTaken = (state, from) => r2((state.transactions || [])
    .filter(t => t.fromBalance && (!from || toDay(t.date) >= toDay(from))).reduce((a, t) => a - t.amount, 0));

  /* A purchase that uses up spending money: added by hand, or imported and taken off the balance. */
  const isPurchase = t => !!(t.manual || t.fromBalance);
  /* What's left of the latest paycheck's spending money after purchases since it. */
  function safeToSpend(state) {
    const cur = (state.paychecks || []).at(-1); if (!cur || !cur.plan) return { total: 0, spent: 0, left: 0, over: 0 };
    const total = cur.plan.spendTotal, spent = r2((state.transactions || [])
      .filter(t => isPurchase(t) && toDay(t.date) >= toDay(cur.date)).reduce((a, t) => a - t.amount, 0));
    return { total, spent, left: r2(Math.max(0, total - spent)), over: r2(Math.max(0, spent - total)) };
  }

  function buildPlan(state, paycheck, opts = {}) {
    const st = state.settings || {};
    const date = paycheck.date;
    const npd = nextPayday(state, date);
    const held = Object.values(state.setAside || {}).reduce((a, b) => a + b, 0);
    const cushion = st.cushion ?? 100;
    const minSpend = opts.minSpend ?? (st.minSpend ?? 200);
    const balance = (state.balance || 0) + (opts.alreadyDeposited
      ? purchasesTaken(state, date) // already spent out of this paycheck's spending money
      : paycheck.amount);
    let left = r2(balance - held - cushion);
    const available = Math.max(0, left);
    left = available;
    const items = [];
    const give = (item, need) => {
      need = r2(Math.max(0, need));
      const gets = r2(Math.min(need, left)); left = r2(left - gets);
      items.push({ ...item, need, gets, status: gets >= need ? 'full' : gets > 0 ? 'partial' : 'unfunded' });
    };

    give({ kind: 'spend', name: 'Minimum spending' }, minSpend);

    const bills = (state.bills || []).filter(b => b.active !== false);
    const dueSoon = bills.filter(b => toDay(b.due) >= toDay(date) && toDay(b.due) < toDay(npd));
    const overdue = bills.filter(b => toDay(b.due) < toDay(date));
    const later = bills.filter(b => toDay(b.due) >= toDay(npd));
    const aside = id => (state.setAside || {})[id] || 0;

    for (const b of dueSoon) give({ kind: 'bill', ref: b.id, name: b.name, due: b.due }, b.amount - aside(b.id));
    for (const b of overdue) {
      const n = Math.max(1, b.spreadOver || 1);
      give({ kind: 'catchup', ref: b.id, name: b.name, due: b.due, note: n > 1 ? `spread over ${n} paychecks` : '' }, (b.amount - aside(b.id)) / n);
    }
    for (const b of later) {
      const n = paychecksBefore(state, date, b.due);
      give({ kind: 'setaside', ref: b.id, name: b.name, due: b.due, note: `${n} paychecks until due` }, (b.amount - aside(b.id)) / n);
    }
    for (const g of (state.goals || []).filter(g => g.active !== false && (g.saved || 0) < g.target)) {
      const remaining = g.target - (g.saved || 0);
      const need = g.targetDate ? remaining / paychecksBefore(state, date, g.targetDate) : Math.min(g.fixed || 0, remaining);
      give({ kind: 'goal', ref: g.id, name: g.name }, need);
    }
    const debts = bills.filter(b => b.isDebt && (b.debtBalance || 0) > 0).sort((a, b) => a.debtBalance - b.debtBalance);
    if (debts.length && (st.extraDebt || 0) > 0) {
      const d = debts[0];
      give({ kind: 'debt', ref: d.id, name: `Extra on ${d.name}`, note: 'smallest balance first' }, Math.min(st.extraDebt, d.debtBalance));
    }
    const extra = r2(left);
    items.push({ kind: 'extra', name: 'Extra spending', need: extra, gets: extra, status: 'full' });

    const billShort = items.filter(i => (i.kind === 'bill' || i.kind === 'catchup') && i.gets < i.need)
      .reduce((a, i) => a + i.need - i.gets, 0);
    const spend = items.find(i => i.kind === 'spend');
    return {
      date, nextPayday: npd, available, items,
      spendTotal: r2(spend.gets + extra),
      shortBy: r2(billShort),
      /* the one-time fix the app offers: lower spending money to cover short bills */
      suggestedSpend: billShort > 0 ? r2(Math.max(0, spend.gets - billShort)) : null
    };
  }

  /* Go back to a snapshot taken before a tick, keeping changes to purchases and categories since. */
  function restoreSnapshot(state, prev) {
    return { ...state, ...prev, paychecks: state.paychecks, transactions: state.transactions, catRules: state.catRules, categories: state.categories, catAlias: state.catAlias, catBudgets: state.catBudgets,
      balance: r2((prev.balance || 0) + purchasesTaken(prev) - purchasesTaken(state)) };
  }

  /* Apply a ticked plan item to the state (returns a new state). */
  function applyItem(state, item) {
    const s = JSON.parse(JSON.stringify(state));
    s.setAside = s.setAside || {};
    const amt = item.gets;
    if (item.kind === 'bill' || item.kind === 'catchup') {
      const b = s.bills.find(x => x.id === item.ref); if (!b) return s;
      const paid = r2(amt + (s.setAside[b.id] || 0));
      s.balance = r2((s.balance || 0) - paid); delete s.setAside[b.id];
      if (b.isDebt) b.debtBalance = r2(Math.max(0, (b.debtBalance || 0) - paid));
      if (paid >= b.amount - 0.005) {
        if (b.partialOf) { b.amount = b.partialOf; delete b.partialOf; }
        delete b.spreadOver;
        const nd = nextDue(b); if (nd) b.due = nd; else b.active = false;
      } else {
        b.partialOf = b.partialOf || b.amount; b.amount = r2(b.amount - paid);
        if (item.kind === 'catchup' && b.spreadOver > 1) b.spreadOver -= 1;
      }
    } else if (item.kind === 'setaside') {
      s.setAside[item.ref] = r2((s.setAside[item.ref] || 0) + amt);
    } else if (item.kind === 'goal') {
      const g = s.goals.find(x => x.id === item.ref); if (g) g.saved = r2((g.saved || 0) + amt);
      s.balance = r2((s.balance || 0) - amt);
    } else if (item.kind === 'debt') {
      const b = s.bills.find(x => x.id === item.ref); if (b) b.debtBalance = r2(Math.max(0, b.debtBalance - amt));
      s.balance = r2((s.balance || 0) - amt);
    }
    return s;
  }
  /* Every due date of every active bill between from and to (inclusive), overdue ones included. */
  function occurrences(state, from, to) {
    const out = [];
    for (const b of (state.bills || []).filter(b => b.active !== false)) {
      let d = b.due;
      for (let k = 0; d && k < 400 && toDay(d) <= toDay(to); k++) {
        if (toDay(d) >= toDay(from) || k === 0) out.push({ bill: b, due: d, amount: k ? (b.partialOf || b.amount) : b.amount, overdue: toDay(d) < toDay(from) });
        d = nextDue({ ...b, due: d });
      }
    }
    return out.sort((a, b) => a.due.localeCompare(b.due));
  }

  /* Look ahead: play out future paychecks, assuming each income arrives at its usual amount,
     every planned amount is paid or moved, and spending money is spent. */
  function simulate(state, opts = {}) {
    const from = opts.from || todayLocal(), until = addMonths(from, opts.months || 6);
    let s = JSON.parse(JSON.stringify(state));
    s.setAside = s.setAside || {};
    const cur = (s.paychecks || []).at(-1);
    if (cur && cur.plan) { // finish the current paycheck's plan first
      // only the spending money that purchases haven't used yet is still to leave the balance
      s.balance = r2(s.balance - Math.max(0, cur.plan.spendTotal - purchasesTaken(s, cur.date)));
      cur.plan.items.forEach((it, i) => {
        if (it.kind === 'spend' || it.kind === 'extra') return;
        if (!(cur.ticked || {})[i] && (it.gets > 0 || it.kind === 'bill' || it.kind === 'catchup')) s = applyItem(s, it);
      });
    }
    s.paychecks = [];
    const rows = [];
    const exp = expectedDates(s, from, until); let ei = 0;
    for (const date of allPaydays(s, from, until)) {
      while (ei < exp.length && toDay(exp[ei].date) <= toDay(date)) { s.balance = r2(s.balance + exp[ei].amount); ei++; }
      const amount = r2((s.incomes || []).filter(inc => payDates(inc, addDays(date, -1), date).length).reduce((a, inc) => a + (inc.amount || 0), 0));
      const p = buildPlan(s, { date, amount });
      s.balance = r2((s.balance || 0) + amount);
      for (const it of p.items) {
        if (it.kind === 'spend' || it.kind === 'extra') s.balance = r2(s.balance - it.gets);
        else if (it.gets > 0 || it.kind === 'bill' || it.kind === 'catchup') s = applyItem(s, it);
      }
      const short = p.items.filter(i => (i.kind === 'bill' || i.kind === 'catchup') && i.gets < i.need).map(i => ({ name: i.name, by: r2(i.need - i.gets) }));
      const paused = p.items.filter(i => (i.kind === 'setaside' || i.kind === 'goal') && i.gets < i.need).map(i => i.name);
      const spend = p.items.find(i => i.kind === 'spend');
      rows.push({ date, amount, spendTotal: p.spendTotal, shortBy: p.shortBy, short, paused, spendBelowMin: r2(Math.max(0, spend.need - spend.gets)), billsPaid: r2(p.items.filter(i => ['bill', 'catchup', 'setaside'].includes(i.kind)).reduce((a, i) => a + i.gets, 0)) });
    }
    return rows;
  }


  /* ---------- Phase 3 ---------- */
  const PER_MONTH = { weekly: 52 / 12, biweekly: 26 / 12, monthly: 1, quarterly: 1 / 3, yearly: 1 / 12, once: 0 };
  const monthlyMin = b => (b.amount || 0) * (PER_MONTH[b.repeat] ?? 1);
  function paychecksPerMonth(state, from) {
    const n = allPaydays(state, from || todayLocal(), addDays(from || todayLocal(), 365)).length;
    return n / 12;
  }
  /* Month-by-month payoff of every debt. extraMonthly goes to the smallest balance first,
     and a paid-off debt's payment rolls into the next one (snowball). */
  function debtPayoff(debts, extraMonthly, snowball) {
    const ds = debts.filter(d => (d.debtBalance || 0) > 0).map(d => ({ id: d.id, bal: d.debtBalance, rate: (d.rate || 0) / 1200, min: monthlyMin(d), interest: 0, months: null }));
    let freed = 0, m = 0;
    while (ds.some(d => d.bal > 0.005) && m < 600) {
      m++;
      for (const d of ds) if (d.bal > 0) { const i = d.bal * d.rate; d.bal += i; d.interest += i; }
      let pool = extraMonthly + (snowball ? freed : 0);
      for (const d of ds) if (d.bal > 0) { const p = Math.min(d.min, d.bal); d.bal -= p; if (d.bal <= 0.005) { d.bal = 0; d.months = m; if (snowball) pool += d.min - p; freed += d.min; } }
      for (const d of [...ds].filter(d => d.bal > 0).sort((a, b) => a.bal - b.bal)) {
        if (pool <= 0) break;
        const p = Math.min(pool, d.bal); d.bal -= p; pool -= p;
        if (d.bal <= 0.005) { d.bal = 0; d.months = m; freed += d.min; }
      }
    }
    return ds.map(d => ({ id: d.id, months: d.months, interest: r2(d.interest), never: d.months === null }));
  }
  function debtSummary(state, from) {
    from = from || todayLocal();
    const debts = (state.bills || []).filter(b => b.active !== false && b.isDebt && (b.debtBalance || 0) > 0);
    const extra = ((state.settings || {}).extraDebt || 0) * paychecksPerMonth(state, from);
    const base = debtPayoff(debts, 0, false), plus = debtPayoff(debts, extra, true);
    const date = mo => mo === null ? null : addMonths(from, mo);
    return {
      extraMonthly: r2(extra),
      debts: debts.sort((a, b) => a.debtBalance - b.debtBalance).map(d => {
        const a = base.find(x => x.id === d.id), b = plus.find(x => x.id === d.id);
        return { id: d.id, name: d.name, balance: d.debtBalance, rate: d.rate || 0, monthlyMin: r2(monthlyMin(d)),
          minOnly: { payoff: date(a.months), months: a.months, interest: a.interest, never: a.never },
          withExtra: { payoff: date(b.months), months: b.months, interest: b.interest, never: b.never } };
      }),
      totalInterestMin: r2(base.reduce((x, d) => x + d.interest, 0)),
      totalInterestExtra: r2(plus.reduce((x, d) => x + d.interest, 0)),
      debtFree: { minOnly: base.some(d => d.never) ? null : date(Math.max(0, ...base.map(d => d.months))), withExtra: plus.some(d => d.never) ? null : date(Math.max(0, ...plus.map(d => d.months))) }
    };
  }
  /* Money owed to you: upcoming expected payments between from and to. */
  const STEP = { weekly: d => addDays(d, 7), biweekly: d => addDays(d, 14), monthly: d => addMonths(d, 1) };
  function expectedDates(state, from, to) {
    const out = [];
    for (const e of (state.expected || []).filter(e => e.active !== false)) {
      let left = r2(e.total - (e.received || 0)), d = e.nextDate;
      for (let k = 0; d && left > 0.005 && k < 400 && toDay(d) <= toDay(to); k++) {
        const amt = r2(Math.min(e.perPayment || left, left));
        if (toDay(d) > toDay(from)) out.push({ ref: e.id, name: e.name, date: d, amount: amt });
        left = r2(left - amt); d = STEP[e.repeat] ? STEP[e.repeat](d) : null;
      }
    }
    return out.sort((a, b) => a.date.localeCompare(b.date));
  }
  /* Income totals from the income log. */
  function incomeStats(log, now) {
    now = now || todayLocal();
    const y = now.slice(0, 4), ym = now.slice(0, 7), ly = String(Number(y) - 1);
    const sum = f => r2(log.filter(f).reduce((a, x) => a + x.amount, 0));
    const bySource = {};
    for (const x of log) { const k = x.sourceName || 'Other'; bySource[k] = r2((bySource[k] || 0) + x.amount); }
    const months = Array.from({ length: 12 }, (_, i) => { const mm = String(i + 1).padStart(2, '0'); return { m: i + 1, thisYear: sum(x => x.date.startsWith(`${y}-${mm}`)), lastYear: sum(x => x.date.startsWith(`${ly}-${mm}`)) }; });
    return { thisMonth: sum(x => x.date.startsWith(ym)), thisYear: sum(x => x.date.startsWith(y)), lastYear: sum(x => x.date.startsWith(ly)), lastYearToDate: sum(x => x.date.startsWith(ly) && x.date.slice(5) <= now.slice(5)), lifetime: sum(() => true), bySource, months, year: y };
  }

  /* ---------- Phase 5: CSV import, categories, goal pace ---------- */
  function parseCSV(text) {
    text = String(text || '').replace(/^﻿/, '');
    const delim = (text.split('\n')[0].match(/;/g) || []).length > (text.split('\n')[0].match(/,/g) || []).length ? ';' : ',';
    const rows = []; let row = [], cell = '', q = false;
    for (let i = 0; i < text.length; i++) {
      const c = text[i];
      if (q) { if (c === '"' && text[i + 1] === '"') { cell += '"'; i++; } else if (c === '"') q = false; else cell += c; }
      else if (c === '"') q = true;
      else if (c === delim) { row.push(cell.trim()); cell = ''; }
      else if (c === '\n' || c === '\r') { if (c === '\r' && text[i + 1] === '\n') i++; row.push(cell.trim()); if (row.some(x => x !== '')) rows.push(row); row = []; cell = ''; }
      else cell += c;
    }
    row.push(cell.trim()); if (row.some(x => x !== '')) rows.push(row);
    return rows;
  }
  function parseAmount(v) {
    if (v == null) return null; let s = String(v).trim(); if (!s) return null;
    let neg = /^\(.*\)$/.test(s) || /^-/.test(s) || /-$/.test(s) || /\bDR\b/i.test(s);
    s = s.replace(/[^0-9.,]/g, '');
    if (/,\d{2}$/.test(s) && !/\.\d{2}$/.test(s)) s = s.replace(/\./g, '').replace(',', '.'); else s = s.replace(/,/g, '');
    const n = parseFloat(s); return isNaN(n) ? null : (neg ? -n : n);
  }
  function parseDate(v, order) {
    const s = String(v || '').trim(); let m;
    if ((m = s.match(/^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})/))) return `${m[1]}-${m[2].padStart(2, '0')}-${m[3].padStart(2, '0')}`;
    if ((m = s.match(/^(\d{1,2})[-/.](\d{1,2})[-/.](\d{2,4})/))) {
      let [a, b, y] = [m[1], m[2], m[3]]; if (y.length === 2) y = '20' + y;
      const [mo, d] = order === 'DMY' ? [b, a] : [a, b];
      if (+mo < 1 || +mo > 12 || +d < 1 || +d > 31) return null;
      return `${y}-${mo.padStart(2, '0')}-${d.padStart(2, '0')}`;
    }
    const t = Date.parse(s); if (!isNaN(t)) { const x = new Date(t); return `${x.getFullYear()}-${String(x.getMonth() + 1).padStart(2, '0')}-${String(x.getDate()).padStart(2, '0')}`; }
    return null;
  }
  /* Guess which column is which from the header names and the values. */
  function guessColumns(rows) {
    const head = rows[0].map(h => h.toLowerCase());
    const hasHeader = head.some(h => /date|desc|amount|debit|credit|memo|payee|details|withdraw|deposit/.test(h));
    const body = hasHeader ? rows.slice(1) : rows;
    const find = re => head.findIndex(h => re.test(h));
    const map = { hasHeader, date: -1, desc: -1, amount: -1, debit: -1, credit: -1, order: 'MDY' };
    if (hasHeader) {
      map.date = find(/date/); map.desc = find(/desc|payee|merchant|details|memo|narrative|name/);
      map.amount = find(/^amount|amount$|^amt/); map.debit = find(/debit|withdraw|money out|paid out/); map.credit = find(/credit|deposit|money in|paid in/);
      if (map.amount >= 0) { map.debit = -1; map.credit = -1; }
    }
    const cols = (rows[0] || []).length, sample = body.slice(0, 20);
    if (map.date < 0) map.date = [...Array(cols).keys()].find(i => sample.filter(r => parseDate(r[i])).length >= sample.length * 0.8) ?? -1;
    if (map.amount < 0 && map.debit < 0) map.amount = [...Array(cols).keys()].reverse().find(i => i !== map.date && sample.filter(r => parseAmount(r[i]) !== null && /\d/.test(r[i])).length >= sample.length * 0.8) ?? -1;
    if (map.desc < 0) { let best = -1, len = 0; for (let i = 0; i < cols; i++) { if (i === map.date || i === map.amount) continue; const l = sample.reduce((a, r) => a + String(r[i] || '').replace(/[\d.,$-]/g, '').length, 0); if (l > len) { len = l; best = i; } } map.desc = best; }
    if (map.date >= 0 && sample.some(r => { const p = String(r[map.date]).match(/^(\d{1,2})[-/.](\d{1,2})[-/.]/); return p && +p[1] > 12; })) map.order = 'DMY';
    return map;
  }
  /* Turn CSV rows into transactions. Money out is negative. */
  function toTransactions(rows, map, flipSign) {
    const body = map.hasHeader ? rows.slice(1) : rows, out = [];
    for (const r of body) {
      const date = parseDate(r[map.date], map.order); if (!date) continue;
      let amount = null;
      if (map.amount >= 0) amount = parseAmount(r[map.amount]);
      else { const d = parseAmount(r[map.debit]), c = parseAmount(r[map.credit]); if (d) amount = -Math.abs(d); else if (c) amount = Math.abs(c); }
      if (amount === null || amount === 0) continue;
      if (flipSign) amount = -amount;
      out.push({ date, desc: String(r[map.desc] ?? '').replace(/\s+/g, ' ').trim() || 'Transaction', amount: r2(amount) });
    }
    return out;
  }
  const txKey = t => `${t.date}|${r2(t.amount)}|${(t.desc || '').toLowerCase()}`;
  /* Add new transactions, skipping ones already there (same date, amount and description). */
  function mergeTransactions(existing, incoming) {
    const seen = new Map(); for (const t of existing) seen.set(txKey(t), (seen.get(txKey(t)) || 0) + 1);
    const added = [];
    for (const t of incoming) { const k = txKey(t); if (seen.get(k)) { seen.set(k, seen.get(k) - 1); continue; } added.push(t); }
    return added;
  }
  /* A bill this transaction probably paid: the same amount, or a matching name and a close amount. */
  function matchBill(t, bills) {
    const amt = -t.amount, desc = t.desc.toLowerCase().split(/[^a-z]+/);
    return (bills || []).find(b => {
      const full = b.partialOf || b.amount;
      if (Math.abs(b.amount - amt) < 0.005 || Math.abs(full - amt) < 0.005) return true;
      return Math.abs(full - amt) <= full * 0.25 && b.name.toLowerCase().split(/[^a-z]+/).some(w => w.length > 3 && desc.includes(w));
    }) || null;
  }
  /* Sort a statement into new transactions, ones already imported, and ones already added by hand
     (same amount, posted from a day before to 5 days after). Each new row says whether to take it off the
     balance: purchases dated `since` or later that don't look like a bill. */
  function planImport(state, incoming, since) {
    const existing = state.transactions, exact = new Set(incoming.map(txKey));
    const fresh = mergeTransactions([...existing, ...existing.filter(t => t.importedAs).map(t => t.importedAs)], incoming);
    const hand = existing.filter(t => t.manual && !t.importedAs && !exact.has(txKey(t))), rows = [], linked = [];
    for (const t of fresh) {
      const gap = h => toDay(t.date) - toDay(h.date);
      const h = hand.filter(h => Math.abs(h.amount - t.amount) < 0.005 && gap(h) >= -1 && gap(h) <= 5).sort((a, b) => Math.abs(gap(a)) - Math.abs(gap(b)))[0];
      if (h) { hand.splice(hand.indexOf(h), 1); linked.push({ id: h.id, importedAs: { date: t.date, desc: t.desc, amount: t.amount } }); continue; }
      const purchase = t.amount < 0 && categorize(t, state.catRules, state.catAlias) !== 'Transfer';
      const bill = purchase ? matchBill(t, state.bills) : null;
      rows.push({ t, purchase, bill: bill && bill.name, take: purchase && !bill && toDay(t.date) >= toDay(since) });
    }
    return { rows, linked, skipped: incoming.length - fresh.length };
  }
  const CATEGORIES = ['Groceries', 'Dining out', 'Gas & transport', 'Shopping', 'Bills & utilities', 'Health', 'Entertainment', 'Personal care', 'Kids & pets', 'Gifts & giving', 'Other', 'Income', 'Transfer'];
  const KEYWORDS = [
    ['Groceries', /grocer|supermarket|kroger|safeway|aldi|whole foods|trader joe|publix|wegmans|heb\b|food lion|costco|sam'?s club|market/i],
    ['Dining out', /restaurant|cafe|coffee|starbucks|dunkin|mcdonald|burger|pizza|taco|chipotle|subway|grill|bar\b|diner|doordash|uber ?eats|grubhub|kitchen|bakery/i],
    ['Gas & transport', /shell|exxon|chevron|\bbp\b|mobil|gas|fuel|uber(?! ?eats)|lyft|parking|toll|transit|metro|airline|delta|united|southwest/i],
    ['Bills & utilities', /electric|energy|power|water|utility|comcast|xfinity|verizon|at&t|t-mobile|spectrum|internet|insurance|rent|mortgage|netflix|spotify|hulu|disney\+?|subscription/i],
    ['Health', /pharmacy|cvs|walgreens|rite aid|doctor|clinic|dental|hospital|medical|vision|health/i],
    ['Shopping', /amazon|target|walmart|best buy|ebay|etsy|home depot|lowe'?s|ikea|store|shop|mall/i],
    ['Entertainment', /movie|cinema|theat|steam|playstation|xbox|nintendo|ticket|concert|museum|game/i],
    ['Personal care', /salon|barber|spa|nail|beauty|gym|fitness/i],
    ['Kids & pets', /petco|petsmart|vet\b|veterinar|daycare|school|toys/i],
    ['Gifts & giving', /donat|charity|church|gift/i],
    ['Transfer', /transfer|xfer|zelle|venmo|paypal|cash app|atm|withdrawal|payment thank you|autopay/i]
  ];
  const ruleKey = d => String(d || '').toLowerCase().replace(/[#*]?\d[\d\s#*-]*/g, ' ').replace(/[^a-z& ]/g, ' ').replace(/\s+/g, ' ').trim().split(' ').slice(0, 3).join(' ');
  /* The user's own category list. Other, Income and Transfer always exist.
     catAlias says where the built-in store matching goes once a built-in category is renamed or deleted. */
  const FIXED = ['Other', 'Income', 'Transfer'];
  const defaultCategories = () => CATEGORIES.filter(c => !FIXED.includes(c));
  const cleanName = n => String(n || '').replace(/\s+/g, ' ').trim();
  function categoryError(state, name, except) {
    const n = cleanName(name).toLowerCase();
    if (!n) return 'Enter a name.';
    return [...state.categories, ...FIXED].some(c => c !== except && c.toLowerCase() === n) ? 'You already have a category with that name.' : null;
  }
  function addCategory(state, name) {
    const n = cleanName(name); state.categories.push(n); delete state.catAlias[n];
  }
  function repoint(state, from, to) {
    for (const t of state.transactions) if (t.category === from) t.category = to;
    for (const k of Object.keys(state.catRules)) if (state.catRules[k] === from) state.catRules[k] = to;
    for (const k of Object.keys(state.catAlias)) if (state.catAlias[k] === from) state.catAlias[k] = to;
    if (CATEGORIES.includes(from) && !state.catAlias[from]) state.catAlias[from] = to;
    delete state.catAlias[to];
  }
  function renameCategory(state, from, name) {
    const to = cleanName(name); if (to === from) return;
    state.categories = state.categories.map(c => c === from ? to : c); repoint(state, from, to);
    const b = (state.catBudgets || {})[from]; if (b) { delete state.catBudgets[from]; state.catBudgets[to] = b; }
  }
  function deleteCategory(state, name, moveTo) {
    state.categories = state.categories.filter(c => c !== name); repoint(state, name, moveTo);
    if (state.catBudgets) delete state.catBudgets[name];
  }
  /* A category's monthly budget; blank or 0 removes it. */
  function setCategoryBudget(state, name, amount) {
    const n = r2(Math.max(0, Number(amount) || 0));
    if (n) state.catBudgets[name] = n; else delete state.catBudgets[name];
  }
  /* Spending by category (largest first), plus budgeted categories with nothing spent yet.
     left is null without a budget and negative when over it. */
  function budgetRows(state, byCategory) {
    const budgets = state.catBudgets || {}, spent = new Map(byCategory);
    for (const c of [...state.categories, 'Other']) if (budgets[c] && !spent.has(c)) spent.set(c, 0);
    const rows = [...spent].map(([name, v]) => { const budget = budgets[name] || null; return { name, spent: v, budget, left: budget ? r2(budget - v) : null }; });
    const withB = rows.filter(r => r.budget), sum = k => r2(withB.reduce((a, r) => a + r[k], 0));
    return { rows, budget: sum('budget'), left: sum('left') };
  }
  function categorize(t, rules, alias) {
    const k = ruleKey(t.desc); if (rules && rules[k]) return rules[k];
    if (t.amount > 0) return /transfer|xfer|zelle|venmo|refund/i.test(t.desc) ? 'Transfer' : 'Income';
    for (const [c, re] of KEYWORDS) if (re.test(t.desc)) return (alias && alias[c]) || c;
    return 'Other';
  }
  function spendingByCategory(txns, from, to) {
    const out = Object.create(null); let total = 0;
    for (const t of txns) {
      if (t.amount >= 0 || t.category === 'Transfer' || t.category === 'Income') continue;
      if (toDay(t.date) < toDay(from) || toDay(t.date) > toDay(to)) continue;
      out[t.category || 'Other'] = r2((out[t.category || 'Other'] || 0) - t.amount); total -= t.amount;
    }
    return { byCategory: Object.entries(out).sort((a, b) => b[1] - a[1]), total: r2(total) };
  }
  /* Goal pace from its saved-over-time history: average per day, projected finish date. */
  function goalPace(goal, now) {
    now = now || todayLocal();
    const h = (goal.history || []).filter(x => x.date <= now).sort((a, b) => a.date.localeCompare(b.date));
    const saved = goal.saved || 0, left = Math.max(0, goal.target - saved);
    if (left === 0) return { done: true, finish: h.length ? h.at(-1).date : now };
    if (h.length < 2) return { done: false, finish: null };
    const days = toDay(h.at(-1).date) - toDay(h[0].date), gained = h.at(-1).saved - h[0].saved;
    if (days < 7 || gained <= 0) return { done: false, finish: null };
    const perDay = gained / days, finish = addDays(now, Math.ceil(left / perDay));
    return { done: false, perMonth: r2(perDay * 30.44), finish, onTrack: goal.targetDate ? toDay(finish) <= toDay(goal.targetDate) : null };
  }

  const api = { parseCSV, parseAmount, parseDate, guessColumns, toTransactions, mergeTransactions, planImport, matchBill, isPurchase, categorize, ruleKey, spendingByCategory, goalPace, CATEGORIES, defaultCategories, categoryError, addCategory, renameCategory, deleteCategory, setCategoryBudget, budgetRows, debtSummary, debtPayoff, expectedDates, incomeStats, paychecksPerMonth, monthlyMin, occurrences, simulate, purchasesTaken, safeToSpend, restoreSnapshot, buildPlan, applyItem, nextPayday, payDates, allPaydays, paychecksBefore, nextDue, addDays, addMonths, toDay, todayLocal, r2 };
  if (typeof module !== 'undefined' && module.exports) module.exports = api; else root.CashflowEngine = api;
})(typeof window !== 'undefined' ? window : this);
