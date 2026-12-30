const E = require('../engine.js'), R = require('../report.js'), assert = require('assert');
const snap = setAside => ({ setAside });
const s = {
  catBudgets: { Food: 100, Fun: 50 }, categories: ['Food', 'Fun', 'Home'],
  incomeLog: [{ date: '2026-12-04', amount: 1500, sourceName: 'Job' }, { date: '2026-12-18', amount: 1500, sourceName: 'Job' }, { date: '2026-11-20', amount: 999, sourceName: 'Job' }],
  bills: [{ id: 'rent', name: 'Rent', amount: 900, due: '2027-01-01', repeat: 'monthly' }, { id: 'ph', name: 'Phone', amount: 60, due: '2026-12-30', repeat: 'monthly' }],
  goals: [{ id: 'g', name: 'Trip', target: 500, saved: 80, history: [{ date: '2026-11-10', saved: 30 }, { date: '2026-12-04', saved: 80 }] }],
  paychecks: [{ date: '2026-12-04', ticked: { 1: true, 2: true, 3: true, 4: true }, undo: { 1: snap({ rent: 300 }), 2: snap({}), 3: snap({}), 4: snap({}) },
    paidLog: [{ kind: 'bill', name: 'Water', amount: 40 }],
    plan: { items: [{ kind: 'spend', gets: 200 }, { kind: 'bill', ref: 'rent', name: 'Rent', due: '2026-12-05', gets: 600 }, { kind: 'goal', ref: 'g', name: 'Trip', gets: 50 }, { kind: 'setaside', ref: 'ph', name: 'Phone', gets: 20 }, { kind: 'debt', ref: 'c', name: 'Extra on Card', gets: 25 }, { kind: 'bill', ref: 'ph', name: 'Unticked', gets: 60 }] } }],
  transactions: [{ date: '2026-12-05', desc: 'LANDLORD', amount: -900, category: 'Home' }, { date: '2026-12-06', desc: '=HYPERLINK("x"), Café (😀) \\', amount: -120.5, category: 'Food', manual: true, fromBalance: true },
    { date: '2026-12-07', desc: 'hand 900', amount: -900, category: 'Fun', manual: true, fromBalance: true }, { date: '2026-12-08', desc: 'XFER', amount: -70, category: 'Transfer' }, { date: '2026-11-30', desc: 'old', amount: -5, category: 'Food' }]
};
let r = R.build(s, '2026-12', '2026-12-28');
assert.deepStrictEqual(r.bills.map(b => [b.name, b.amount]), [['Water', 40], ['Rent', 900], ['Extra on Card', 25]]); // rent includes the $300 saved earlier; set-asides aren't payments
assert.deepStrictEqual(r.totals, { expected: 0, income: 3000, bills: 965, spending: 1920.5, twice: 900, saved: 50, due: 60, debts: 0 }); // only the imported rent is a double, not the hand-added $900
assert.strictEqual(r.left, 964.5);
assert.strictEqual(E.r2(R.summary(r).reduce((a, x) => a + x[1], 0)), r.left); // the lines add up
assert.strictEqual(r.categories.find(c => c.name === 'Food').left, -20.5);
assert.deepStrictEqual(r.due.map(d => d.name), ['Phone']);
// unpaid: missed weekly payments each count, older overdue bills carry in, next month's don't
const u = { ...s, bills: [{ id: 'w', name: 'Card', amount: 10, due: '2026-12-15', repeat: 'weekly', isDebt: true, debtBalance: 300, rate: 20 }, { id: 'o', name: 'Old', amount: 7, due: '2026-10-02', repeat: 'once' }, ...s.bills] };
const ur = R.build(u, '2026-12', '2026-12-28');
assert.deepStrictEqual(ur.due.map(d => [d.name, d.due, d.overdue]), [['Old', '2026-10-02', true], ['Card', '2026-12-15', true], ['Card', '2026-12-22', true], ['Card', '2026-12-29', false], ['Phone', '2026-12-30', false]]);
assert.deepStrictEqual([ur.totals.due, ur.totals.debts], [97, 300]);
assert.ok(R.toCSV(ur).includes('Total: Still unpaid,97.00') && R.toCSV(ur).includes('Card,300.00,Debt balances on Dec 28,,20% interest'));
assert.ok(Buffer.from(R.toPDF(ur)).toString('latin1').includes('($97.00 still unpaid)'));
// expected income: logged paydays are received even when a few days off; missed ones and money owed still show
const job = { id: 'j', name: 'Job', amount: 700, schedule: { type: 'weekly', anchor: '2026-12-04' } }, L = d => ({ date: d, amount: 700, source: 'j', sourceName: 'Job' });
const xs = { ...s, incomes: [job, { id: 'n', name: 'New', amount: 50, schedule: { type: 'monthly', day: 2 } }, { id: 'q', name: 'Gigs', amount: 90, schedule: { type: 'irregular' } }],
  incomeLog: [L('2026-12-04'), L('2026-12-10')], expected: [{ name: 'Refund', total: 80, received: 0, repeat: 'once', nextDate: '2026-11-30' }, { name: 'Later', total: 5, repeat: 'once', nextDate: '2027-01-02' }] };
const xr = R.build(xs, '2026-12', '2026-12-22');
assert.deepStrictEqual(xr.expected.map(x => [x.name, x.date, x.late]), [['Refund', '2026-11-30', true], ['Job', '2026-12-18', true], ['Job', '2026-12-25', false]]);
assert.deepStrictEqual([xr.totals.income, xr.totals.expected], [1400, 1480]);
assert.strictEqual(xr.left, E.r2(1400 - 965 - 1920.5 + 900 - 50)); // expected money isn't counted until it arrives
assert.deepStrictEqual(R.build(xs, '2026-11', '2026-12-22').expected.map(x => x.name), ['Refund']); // no old paydays in past months
const old = R.build(s, '2026-11', '2026-12-28');
assert.deepStrictEqual([old.totals.income, old.totals.spending, old.goals[0].saved, old.due.length, old.left], [999, 5, 30, 0, 994]);
assert.ok(R.build(s, '2026-09', '2026-12-28').empty);
// spreadsheet: private by default, quotes and formulas made safe
const csv = R.toCSV(r, { purchases: true });
assert.ok(!R.toCSV(r).includes('Café')); assert.ok(csv.includes(`"'=HYPERLINK(""x""), Café (😀) \\",120.50,2026-12-06,Food`));
// PDF: every offset in the cross-reference table points at its object, and long lists flow onto more pages
const many = { ...r, tx: Array.from({ length: 120 }, () => r.tx[1]) };
for (const pdf of [R.toPDF(r), R.toPDF(r, { purchases: true }), R.toPDF(many, { purchases: true }), R.toPDF(R.build({ categories: [] }, '2026-09', '2026-12-28'))]) {
  const t = Buffer.from(pdf).toString('latin1'), x = Number(t.match(/startxref\n(\d+)/)[1]);
  assert.ok(t.startsWith('%PDF-1.4')); assert.strictEqual(t.slice(x, x + 4), 'xref');
  [...t.slice(x).matchAll(/(\d{10}) 00000 n/g)].forEach((m, i) => assert.ok(t.startsWith(`${i + 1} 0 obj`, Number(m[1]))));
}
assert.ok(!Buffer.from(R.toPDF(r)).toString('latin1').includes('HYPERLINK'));
assert.ok(Number(Buffer.from(R.toPDF(many, { purchases: true })).toString('latin1').match(/\/Count (\d+)/)[1]) >= 3);
console.log('report tests pass');
