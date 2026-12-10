const E = require('../engine.js');
const assert = require('assert');
const d0 = '2026-12-11', A = n => E.addDays(d0, n);
const state = { balance: 200, settings: { minSpend: 200, cushion: 100 },
  incomes: [{ id: 'i1', name: 'Job', amount: 1500, schedule: { type: 'biweekly', anchor: d0 } }],
  bills: [
    { id: 'rent', name: 'Rent', amount: 900, due: A(3), repeat: 'monthly' },
    { id: 'elec', name: 'Electric', amount: 120, due: A(5), repeat: 'monthly' },
    { id: 'phone', name: 'Phone', amount: 60, due: A(8), repeat: 'monthly' },
    { id: 'car', name: 'Car insurance', amount: 600, due: A(84), repeat: 'quarterly' } ],
  goals: [ { id: 'em', name: 'Emergency fund', target: 1000, saved: 0, targetDate: A(140) },
           { id: 'vac', name: 'Vacation', target: 2000, saved: 0, fixed: 50 } ] };
const g = p => Object.fromEntries(p.items.map(i => [i.name, i.gets]));
let p = E.buildPlan(state, { date: d0, amount: 1500 });
console.log(g(p), p.spendTotal, p.shortBy);
assert.deepStrictEqual(g(p), { 'Minimum spending': 200, Rent: 900, Electric: 120, Phone: 60, 'Car insurance': 100, 'Emergency fund': 100, Vacation: 50, 'Extra spending': 70 });
assert.strictEqual(p.spendTotal, 270);
p = E.buildPlan(state, { date: d0, amount: 1000 });
console.log(g(p), p.shortBy, p.suggestedSpend);
assert.strictEqual(g(p).Rent, 900); assert.strictEqual(g(p).Electric, 0); assert.strictEqual(p.shortBy, 180); assert.strictEqual(p.suggestedSpend, 20);
p = E.buildPlan(state, { date: d0, amount: 1000 }, { minSpend: 20 });
assert.strictEqual(g(p).Electric, 120); assert.strictEqual(g(p).Phone, 60); assert.strictEqual(p.shortBy, 0);
// tick rent: balance drops, due moves a month
let s2 = E.applyItem({ ...state, balance: 1700 }, p.items.find(i => i.name === 'Rent'));
assert.strictEqual(s2.balance, 800); assert.strictEqual(s2.bills[0].due, E.addMonths(A(3), 1));
// set-aside reserves money and reduces future share
let s3 = E.applyItem(state, { kind: 'setaside', ref: 'car', gets: 100 });
assert.strictEqual(s3.setAside.car, 100);
// semimonthly + monthly schedules
assert.deepStrictEqual(E.payDates({ schedule: { type: 'semimonthly', days: [15, 31] } }, '2026-02-01', '2026-03-31'), ['2026-02-15','2026-02-28','2026-03-15','2026-03-31']);
assert.deepStrictEqual(E.payDates({ schedule: { type: 'monthly', day: 1 } }, '2026-01-01', '2026-03-01'), ['2026-02-01','2026-03-01']);
// smallest-balance debt extra
const s4 = { ...state, settings: { ...state.settings, extraDebt: 50 }, bills: [...state.bills,
  { id: 'cc1', name: 'Card A', amount: 25, due: A(30), repeat: 'monthly', isDebt: true, debtBalance: 3000 },
  { id: 'cc2', name: 'Card B', amount: 25, due: A(30), repeat: 'monthly', isDebt: true, debtBalance: 400 } ] };
p = E.buildPlan(s4, { date: d0, amount: 3000 });
assert.ok(p.items.find(i => i.kind === 'debt').name.includes('Card B'));
console.log('all tests pass');
// ---- phase 2 ----
const sim = E.simulate(state, { from: d0, months: 6 });
assert.ok(sim.length >= 12 && sim.length <= 14, 'biweekly paydays in 6 months: ' + sim.length);
assert.ok(sim.every(r => r.shortBy === 0), 'sample budget never short');
// a big yearly bill that the income cannot cover shows up as a warning
const tight = { ...state, bills: [...state.bills, { id: 'tax', name: 'Property tax', amount: 5000, due: E.addDays(d0, 40), repeat: 'yearly' }] };
const sim2 = E.simulate(tight, { from: d0, months: 6 });
assert.ok(sim2.some(r => r.short.some(x => x.name === 'Property tax')), 'shortfall flagged ahead');
// spreading an overdue bill
const od = { ...state, bills: [{ id: 'x', name: 'Water', amount: 300, due: E.addDays(d0, -5), repeat: 'monthly', spreadOver: 3 }] };
let pp = E.buildPlan(od, { date: d0, amount: 1500 });
const ci = pp.items.find(i => i.kind === 'catchup'); assert.strictEqual(ci.gets, 100);
let od2 = E.applyItem({ ...od, balance: 1700 }, ci);
assert.strictEqual(od2.bills[0].amount, 200); assert.strictEqual(od2.bills[0].spreadOver, 2);
assert.strictEqual(E.buildPlan(od2, { date: d0, amount: 1500 }).items.find(i => i.kind === 'catchup').gets, 100);
// occurrences repeat
const occ = E.occurrences(state, d0, E.addMonths(d0, 12));
assert.strictEqual(occ.filter(o => o.bill.id === 'rent').length, 12);
console.log('phase 2 tests pass');
