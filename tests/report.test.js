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
assert.deepStrictEqual(r.totals, { income: 3000, bills: 965, spending: 1920.5, twice: 900, saved: 50, due: 60 }); // only the imported rent is a double, not the hand-added $900
assert.strictEqual(r.left, 964.5);
assert.strictEqual(E.r2(R.summary(r).reduce((a, x) => a + x[1], 0)), r.left); // the lines add up
assert.strictEqual(r.categories.find(c => c.name === 'Food').left, -20.5);
assert.deepStrictEqual(r.due.map(d => d.name), ['Phone']);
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
