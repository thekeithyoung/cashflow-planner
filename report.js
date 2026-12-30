/* Monthly budget report: the numbers, a spreadsheet (CSV) version and a PDF version.
   Pure functions, no network, no libraries. Everything is made on the device. */
(function (root) {
  'use strict';
  const E = typeof module !== 'undefined' && module.exports ? require('./engine.js') : root.CashflowEngine;
  const { r2, addDays, addMonths } = E;
  const KEEP = 26; // the app keeps this many paychecks
  const sum = (list, f) => r2(list.reduce((a, x) => a + f(x), 0));
  const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
  const monthTitle = ym => `${MONTHS[Number(ym.slice(5)) - 1]} ${ym.slice(0, 4)}`;
  const day = d => `${MONTHS[Number(d.slice(5, 7)) - 1].slice(0, 3)} ${Number(d.slice(8))}`;
  const money = n => (n < 0 ? '-$' : '$') + Math.abs(n).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });

  /* What was actually paid from one paycheck: its ticked items, plus any kept from before a shortfall fix rebuilt the plan.
     A bill's payment includes money saved for it earlier, which the snapshot taken before the tick still holds. */
  function payments(pc) {
    const now = Object.keys(pc.ticked || {}).filter(i => pc.ticked[i] && pc.plan.items[i]).map(i => {
      const it = pc.plan.items[i], before = ((pc.undo || {})[i] || {}).setAside || {}, bill = it.kind === 'bill' || it.kind === 'catchup';
      return { kind: it.kind, name: it.name, due: it.due, amount: r2(it.gets + (bill ? before[it.ref] || 0 : 0)) };
    });
    return [...(pc.paidLog || []), ...now].filter(p => p.amount > 0);
  }

  function build(state, ym, today) {
    const from = `${ym}-01`, to = addDays(addMonths(from, 1, 1), -1), current = ym === today.slice(0, 7);
    const inMonth = x => x.date >= from && x.date <= to;
    const bySource = new Map();
    for (const x of (state.incomeLog || []).filter(inMonth)) bySource.set(x.sourceName || 'Other', r2((bySource.get(x.sourceName || 'Other') || 0) + x.amount));
    const paid = (state.paychecks || []).filter(p => inMonth(p) && p.plan).flatMap(payments);
    const bills = paid.filter(p => ['bill', 'catchup', 'debt'].includes(p.kind)), saved = paid.filter(p => p.kind === 'goal');
    const sp = E.spendingByCategory(state.transactions || [], from, to), b = E.budgetRows(state, sp.byCategory);
    const tx = (state.transactions || []).filter(t => inMonth(t) && t.amount < 0 && !['Transfer', 'Income'].includes(t.category)).sort((a, c) => a.date.localeCompare(c.date));
    // a bill ticked in Plan can also be on an imported statement: count it once
    const open = bills.slice(), twice = [];
    for (const t of tx.filter(t => !E.isPurchase(t))) { const hit = E.matchBill(t, open); if (hit) { open.splice(open.indexOf(hit), 1); twice.push({ name: hit.name, amount: r2(-t.amount) }); } }
    const goals = (state.goals || []).filter(g => g.active !== false).map(g => {
      const h = (g.history || []).filter(x => x.date <= to).at(-1);
      return h && { name: g.name, saved: current ? g.saved || 0 : h.saved, target: g.target };
    }).filter(Boolean);
    // due by the end of the month and not ticked off yet, including anything still overdue from before it
    const due = E.occurrences(state, from, to).map(o => ({ name: o.bill.name, due: o.due, amount: o.amount, overdue: o.due < today, debt: !!o.bill.isDebt }));
    // only today's balance is known, so this is the same whichever month is open
    const debts = (state.bills || []).filter(x => x.active !== false && x.isDebt && x.debtBalance > 0).map(x => ({ name: x.name, balance: x.debtBalance, rate: x.rate || 0 })).sort((a, c) => a.balance - c.balance);
    const income = [...bySource].map(([name, amount]) => ({ name, amount })).sort((a, c) => c.amount - a.amount);
    const t = { income: sum(income, x => x.amount), bills: sum(bills, x => x.amount), spending: sp.total, twice: sum(twice, x => x.amount), saved: sum(saved, x => x.amount), due: sum(due, x => x.amount), debts: sum(debts, x => x.balance) };
    const pcs = state.paychecks || [];
    return {
      ym, title: monthTitle(ym), current, made: today, income, bills, categories: b.rows, budget: b.budget, budgetLeft: b.left, due, debts, goals, tx, twice, totals: t,
      left: r2(t.income - t.bills - t.spending + t.twice - t.saved),
      missingBills: pcs.length >= KEEP && from < pcs[0].date,
      empty: !income.length && !bills.length && !tx.length && !saved.length && !due.length
    };
  }
  /* The lines that add up to what's left. */
  const summary = r => [
    ['Money in', r.totals.income], ['Bills and debts paid', -r.totals.bills], ['Spending', -r.totals.spending],
    ...(r.totals.twice ? [[`Bills also counted in spending (${[...new Set(r.twice.map(x => x.name))].join(', ')})`, r.totals.twice]] : []),
    ...(r.totals.saved ? [['Put toward goals', -r.totals.saved]] : [])];
  const leftLabel = r => (r.left < 0 ? 'Over what came in' : 'Left over') + (r.current ? ' so far' : '');
  const debtTitle = r => `Debts remaining on ${day(r.made)}`;
  const fileName = (r, ext) => `cashflow-report-${r.ym}.${ext}`;

  /* ---------- spreadsheet ---------- */
  function toCSV(r, opts = {}) {
    // text starting with = + - @ would run as a formula in a spreadsheet
    const cell = v => { if (typeof v === 'number') return v.toFixed(2); let s = String(v ?? ''); if (/^[=+\-@\t\r]/.test(s)) s = "'" + s; return /[",\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s; };
    const out = [['Budget report', r.title], ['Made on', r.made], []];
    const add = (head, rows) => { if (rows.length) out.push(head, ...rows, []); };
    add(['Summary', 'Amount'], [...summary(r), [leftLabel(r), r.left]]);
    add(['Unpaid bills and debt payments', 'Amount', 'Due'], r.due.length ? [...r.due.map(b => [b.name, b.amount, b.due]), ['Total unpaid', r.totals.due]] : []);
    add([debtTitle(r), 'Balance', 'Rate %'], r.debts.length ? [...r.debts.map(d => [d.name, d.balance, d.rate]), ['Total debt', r.totals.debts]] : []);
    add(['Spending by category', 'Spent', 'Budget', 'Left'], r.categories.map(c => [c.name, c.spent, c.budget ?? '', c.left ?? '']));
    add(['Bills and debts paid', 'Amount', 'Due'], r.bills.map(b => [b.name, b.amount, b.due || '']));
    add(['Money in', 'Amount'], r.income.map(x => [x.name, x.amount]));
    add(['Goals', 'Saved', 'Target'], r.goals.map(g => [g.name, g.saved, g.target]));
    if (opts.purchases) add(['Purchases', 'Amount', 'Date', 'Category'], r.tx.map(t => [t.desc, -t.amount, t.date, t.category || 'Other']));
    return '\ufeff' + out.map(row => row.map(cell).join(',')).join('\r\n');
  }

  /* ---------- PDF ---------- */
  // Helvetica character widths for codes 32 to 126, in thousandths of the font size
  const W = [278,278,355,556,556,889,667,191,333,333,389,584,278,333,278,278,556,556,556,556,556,556,556,556,556,556,278,278,584,584,584,556,1015,667,667,722,722,667,611,778,722,278,500,667,556,833,722,778,667,778,722,667,611,722,667,944,667,667,611,278,278,278,469,556,333,556,556,500,556,556,278,556,556,222,222,500,222,833,556,556,556,556,333,500,278,556,500,722,500,500,500,334,260,334,584];
  const width = (s, size, bold) => [...s].reduce((a, c) => a + (W[c.charCodeAt(0) - 32] ?? 600) * (bold && !/[\d$.,-]/.test(c) ? 1.08 : 1), 0) * size / 1000;
  // the built-in PDF fonts only cover Western European letters
  const plain = s => String(s ?? '').replace(/[\u2018\u2019]/g, "'").replace(/[\u201c\u201d]/g, '"').replace(/[\u2013\u2014]/g, '-').replace(/\u2026/g, '...').normalize('NFC')
    .replace(/[^\x20-\x7e\xa1-\xff]/gu, c => c.normalize('NFKD').replace(/[^\x20-\x7e]/g, '') || (/\p{L}/u.test(c) ? '?' : '')).replace(/\s+/g, ' ').trim();
  const fit = (s, max, size, bold) => { s = plain(s); if (width(s, size, bold) <= max) return s; while (s && width(s + '...', size, bold) > max) s = s.slice(0, -1); return s.trimEnd() + '...'; };

  function toPDF(r, opts = {}) {
    const PW = 612, PH = 792, L = 48, R = PW - 48, BOTTOM = 64;
    const INK = '.063 .094 .157', MUTE = '.4 .439 .522', TEAL = '.059 .463 .431', RED = '.753 .149 .176', LINE = '.918 .925 .941';
    const pages = []; let ops, y;
    const n = v => v.toFixed(2);
    const text = (s, x, yy, { size = 10.5, bold, color = INK, right } = {}) => { s = plain(s); ops.push(`BT /${bold ? 'B' : 'F'} ${size} Tf ${color} rg ${n(right ? x - width(s, size, bold) : x)} ${n(yy)} Td (${s.replace(/[\\()]/g, '\\$&')}) Tj ET`); };
    const rect = (x, yy, w, h, color) => ops.push(`${color} rg ${n(x)} ${n(yy)} ${n(w)} ${n(h)} re f`);
    const page = () => { ops = []; pages.push(ops); y = PH - 56; };
    const room = h => { if (y - h < BOTTOM) { page(); return true; } return false; };
    const heading = (title, cols) => { text(title, L, y, { size: 13, bold: true }); for (const [label, x] of cols) text(label, x, y, { size: 9, color: MUTE, right: true }); y -= 8; rect(L, y, R - L, .8, LINE); y -= 17; };
    const section = (title, cols, rows, draw, h = 20) => {
      if (!rows.length) return;
      room(26 + h * Math.min(2, rows.length)); heading(title, cols);
      for (const row of rows) { if (room(h)) heading(`${title}, continued`, cols); draw(row); y -= h; }
      y -= 14;
    };

    page();
    rect(0, PH - 128, PW, 128, TEAL);
    const W1 = '1 1 1';
    text('Budget report', L, PH - 50, { size: 11, color: W1 });
    text(r.title, L, PH - 78, { size: 24, bold: true, color: W1 });
    text(`${r.current ? 'Month in progress. ' : ''}Made ${day(r.made)}, ${r.made.slice(0, 4)} with Cashflow`, L, PH - 100, { size: 9.5, color: W1 });
    text(leftLabel(r), R, PH - 50, { size: 11, color: W1, right: true });
    text(money(Math.abs(r.left)), R, PH - 78, { size: 24, bold: true, color: W1, right: true });
    if (r.due.length) text(`${money(r.totals.due)} still unpaid`, R, PH - 100, { size: 9.5, color: W1, right: true });
    y = PH - 162;

    section('Summary', [], summary(r), ([k, v]) => { text(fit(k, 380, 10.5), L, y); text(money(v), R, y, { right: true }); });
    y += 14; rect(L, y + 14, R - L, .8, LINE); text(leftLabel(r), L, y - 2, { bold: true }); text(money(Math.abs(r.left)), R, y - 2, { bold: true, right: true, color: r.left < 0 ? RED : TEAL }); y -= 36;

    const dated = b => { const f = { bold: b.total }; text(fit(b.name, 290, 10.5, b.total), L, y, f); if (b.due) text(`${b.overdue ? 'Overdue since' : 'Due'} ${day(b.due)}`, 454, y, { size: 9.5, color: b.overdue ? RED : MUTE, right: true }); text(money(b.amount), R, y, { ...f, right: true }); };
    section('Unpaid bills and debt payments', [], r.due.length ? [...r.due, { name: 'Total unpaid', amount: r.totals.due, total: true }] : [], dated);
    section(debtTitle(r), [['Rate', 454], ['Balance', R]], r.debts.length ? [...r.debts, { name: 'Total debt', balance: r.totals.debts, total: true }] : [], d => {
      text(fit(d.name, 290, 10.5, d.total), L, y, { bold: d.total }); if (!d.total) text(`${d.rate}%`, 454, y, { color: MUTE, right: true }); text(money(d.balance), R, y, { bold: d.total, right: true });
    });
    section('Spending by category', [['Spent', 372], ['Budget', 454], ['Left', R]], r.categories, c => {
      const over = c.left !== null && c.left < 0;
      text(fit(c.name, 240, 10.5), L, y); text(money(c.spent), 372, y, { right: true });
      text(c.budget ? money(c.budget) : '-', 454, y, { right: true, color: MUTE });
      text(c.budget ? (over ? `${money(-c.left)} over` : money(c.left)) : '-', R, y, { right: true, color: over ? RED : c.budget ? INK : MUTE });
      if (c.budget) { rect(L, y - 7, 240, 3, LINE); rect(L, y - 7, 240 * Math.min(1, c.spent / c.budget), 3, over ? RED : TEAL); }
    }, 26);
    section('Bills and debts paid', [], r.bills, dated);
    section('Money in', [], r.income, x => { text(fit(x.name, 380, 10.5), L, y); text(money(x.amount), R, y, { right: true }); });
    section('Goals', [['Saved', 454], ['Target', R]], r.goals, g => { text(fit(g.name, 290, 10.5), L, y); text(money(g.saved), 454, y, { right: true }); text(money(g.target), R, y, { right: true, color: MUTE }); });
    if (opts.purchases) section('Purchases', [], r.tx, t => { text(day(t.date), L, y, { size: 9.5, color: MUTE }); text(fit(t.desc, 230, 10.5), 96, y); text(fit(t.category || 'Other', 110, 9.5), 340, y, { size: 9.5, color: MUTE }); text(money(-t.amount), R, y, { right: true }); }, 18);
    pages.forEach((p, i) => { ops = p; text(`${r.title} budget report`, L, 36, { size: 8.5, color: MUTE }); text(`Page ${i + 1} of ${pages.length}`, R, 36, { size: 8.5, color: MUTE, right: true }); });

    const objs = ['<< /Type /Catalog /Pages 2 0 R >>', `<< /Type /Pages /Count ${pages.length} /Kids [${pages.map((_, i) => `${6 + i * 2} 0 R`).join(' ')}] >>`,
      '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>', '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold /Encoding /WinAnsiEncoding >>',
      `<< /Title (${r.title} budget report) /Producer (Cashflow) >>`];
    for (const p of pages) { const s = p.join('\n'); objs.push(`<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${PW} ${PH}] /Resources << /Font << /F 3 0 R /B 4 0 R >> >> /Contents ${objs.length + 2} 0 R >>`, `<< /Length ${s.length} >>\nstream\n${s}\nendstream`); }
    let out = '%PDF-1.4\n%\xe2\xe3\xcf\xd3\n'; const at = [];
    objs.forEach((o, i) => { at.push(out.length); out += `${i + 1} 0 obj\n${o}\nendobj\n`; });
    const xref = out.length;
    out += `xref\n0 ${objs.length + 1}\n0000000000 65535 f \n${at.map(a => `${String(a).padStart(10, '0')} 00000 n \n`).join('')}trailer\n<< /Size ${objs.length + 1} /Root 1 0 R /Info 5 0 R >>\nstartxref\n${xref}\n%%EOF\n`;
    return Uint8Array.from(out, c => c.charCodeAt(0));
  }

  const api = { build, payments, summary, leftLabel, debtTitle, monthTitle, fileName, toCSV, toPDF };
  if (typeof module !== 'undefined' && module.exports) module.exports = api; else root.CashflowReport = api;
})(typeof window !== 'undefined' ? window : this);
