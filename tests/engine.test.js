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
// ---- phase 3 ----
// $1,000 at 0% with $100/month minimum: 10 months; with $100 extra: 5 months
let ds = E.debtPayoff([{ id: 'a', debtBalance: 1000, rate: 0, amount: 100, repeat: 'monthly' }], 0, false);
assert.strictEqual(ds[0].months, 10); assert.strictEqual(ds[0].interest, 0);
ds = E.debtPayoff([{ id: 'a', debtBalance: 1000, rate: 0, amount: 100, repeat: 'monthly' }], 100, true);
assert.strictEqual(ds[0].months, 5);
// interest: $2,000 at 24% APR, $100/month -> 26 months, about $578 interest (standard amortization)
ds = E.debtPayoff([{ id: 'b', debtBalance: 2000, rate: 24, amount: 100, repeat: 'monthly' }], 0, false);
assert.strictEqual(ds[0].months, 26); assert.ok(Math.abs(ds[0].interest - 578) < 15, 'interest ' + ds[0].interest);
// minimum below interest never pays off
ds = E.debtPayoff([{ id: 'c', debtBalance: 10000, rate: 30, amount: 100, repeat: 'monthly' }], 0, false);
assert.strictEqual(ds[0].never, true);
// snowball: smallest first gets the extra
ds = E.debtPayoff([{ id: 'big', debtBalance: 3000, rate: 20, amount: 60, repeat: 'monthly' }, { id: 'small', debtBalance: 400, rate: 20, amount: 25, repeat: 'monthly' }], 100, true);
assert.ok(ds.find(d => d.id === 'small').months < 5);
// expected payments: $600 owed, $200 monthly
const ex = { expected: [{ id: 'e', name: 'Loan to Sam', total: 600, received: 0, perPayment: 200, repeat: 'monthly', nextDate: E.addDays(d0, 10) }] };
assert.strictEqual(E.expectedDates(ex, d0, E.addMonths(d0, 12)).length, 3);
assert.strictEqual(E.expectedDates({ expected: [{ ...ex.expected[0], received: 400 }] }, d0, E.addMonths(d0, 12)).length, 1);
// look-ahead counts expected money: the tight property-tax case gets better
const sim3 = E.simulate({ ...tight, expected: [{ id: 'e', name: 'Refund', total: 5000, received: 0, perPayment: 5000, repeat: 'once', nextDate: E.addDays(d0, 20) }] }, { from: d0, months: 6 });
assert.ok(sim3.every(r => !r.short.some(x => x.name === 'Property tax')), 'expected payment covers tax');
// income stats
const st = E.incomeStats([{ date: '2026-12-01', amount: 100, sourceName: 'Job' }, { date: '2026-11-01', amount: 50, sourceName: 'Side' }, { date: '2025-12-01', amount: 80, sourceName: 'Job' }], '2026-12-10');
assert.strictEqual(st.thisMonth, 100); assert.strictEqual(st.thisYear, 150); assert.strictEqual(st.lastYear, 80); assert.strictEqual(st.lifetime, 230); assert.strictEqual(st.bySource.Job, 180); assert.strictEqual(st.months[11].lastYear, 80);
console.log('phase 3 tests pass');
// regression: a bill fully covered by savings still gets marked paid and moves to its next date
let pre = { ...state, bills: [{ id: 'r', name: 'Rent', amount: 900, due: E.addDays(d0, 3), repeat: 'monthly' }], setAside: { r: 900 }, balance: 1000 };
let pl = E.buildPlan(pre, { date: d0, amount: 0 }, { alreadyDeposited: true });
const ri = pl.items.find(i => i.ref === 'r'); assert.strictEqual(ri.need, 0);
const after = E.applyItem(pre, ri); assert.strictEqual(after.balance, 100); assert.strictEqual(after.bills[0].due, E.addMonths(E.addDays(d0, 3), 1));
// over 6 months the sample pays about 6 x $1,080 in monthly bills
const sim4 = E.simulate(state, { from: d0, months: 6 });
const paid = sim4.reduce((a, r) => a + r.billsPaid, 0); assert.ok(paid > 6000, 'bills keep cycling: ' + paid);
console.log('regression tests pass');
// ---- phase 5 ----
const csv1 = 'Date,Description,Amount\n12/01/2026,"KROGER #123, CINCINNATI",-54.20\n12/02/2026,STARBUCKS 4455,-6.75\n12/03/2026,PAYROLL ACME,1500.00\n12/04/2026,"AMAZON MKTPLACE","(23.10)"\n';
let rows = E.parseCSV(csv1); assert.strictEqual(rows.length, 5); assert.strictEqual(rows[1][1], 'KROGER #123, CINCINNATI');
let map = E.guessColumns(rows); assert.deepStrictEqual([map.date, map.desc, map.amount, map.hasHeader], [0, 1, 2, true]);
let tx = E.toTransactions(rows, map); assert.strictEqual(tx.length, 4); assert.strictEqual(tx[0].amount, -54.2); assert.strictEqual(tx[3].amount, -23.1); assert.strictEqual(tx[0].date, '2026-12-01');
// debit/credit columns, day-first dates, semicolons
const csv2 = 'Posting Date;Details;Debit;Credit\n25/11/2026;SHELL OIL 5566;40,00;\n26/11/2026;SALARY;;1.200,50\n';
rows = E.parseCSV(csv2); map = E.guessColumns(rows); assert.strictEqual(map.order, 'DMY'); assert.ok(map.debit >= 0 && map.credit >= 0);
tx = E.toTransactions(rows, map); assert.deepStrictEqual(tx.map(t => [t.date, t.amount]), [['2026-11-25', -40], ['2026-11-26', 1200.5]]);
// no header
rows = E.parseCSV('2026-12-05,CHIPOTLE 889,12.50\n2026-12-06,TARGET 0001,45.00\n'); map = E.guessColumns(rows); assert.strictEqual(map.hasHeader, false);
assert.strictEqual(E.toTransactions(rows, map, true)[0].amount, -12.5);
// dedupe
const ex1 = [{ date: '2026-12-01', desc: 'KROGER', amount: -5 }];
assert.strictEqual(E.mergeTransactions(ex1, [{ date: '2026-12-01', desc: 'kroger', amount: -5 }, { date: '2026-12-01', desc: 'KROGER', amount: -5 }]).length, 1);
// categories + learned rules
assert.strictEqual(E.categorize({ desc: 'KROGER #123', amount: -5 }), 'Groceries');
assert.strictEqual(E.categorize({ desc: 'UBER EATS 22', amount: -5 }), 'Dining out');
assert.strictEqual(E.categorize({ desc: 'UBER TRIP 22', amount: -5 }), 'Gas & transport');
assert.strictEqual(E.categorize({ desc: 'PAYROLL', amount: 500 }), 'Income');
assert.strictEqual(E.categorize({ desc: 'JOES PLACE 4411', amount: -5 }, { [E.ruleKey('JOES PLACE 9999')]: 'Dining out' }), 'Dining out');
const sp = E.spendingByCategory([{ date: '2026-12-01', amount: -50, category: 'Groceries' }, { date: '2026-12-02', amount: -20, category: 'Groceries' }, { date: '2026-12-02', amount: -100, category: 'Transfer' }, { date: '2026-11-02', amount: -9, category: 'Other' }], '2026-12-01', '2026-12-31');
assert.strictEqual(sp.total, 70); assert.deepStrictEqual(sp.byCategory, [['Groceries', 70]]);
// goal pace: $100 every 14 days, $600 left -> about 84 days
const gp = E.goalPace({ target: 1000, saved: 400, targetDate: '2027-06-01', history: [{ date: '2026-10-01', saved: 0 }, { date: '2026-11-26', saved: 400 }] }, '2026-12-01');
assert.ok(gp.finish > '2027-02-15' && gp.finish < '2027-03-10', gp.finish); assert.strictEqual(gp.onTrack, true);
console.log('phase 5 tests pass');
// ---- purchases lower the balance ----
const buy = (s, amount, date) => ({ ...s, balance: E.r2(s.balance - amount), transactions: [...(s.transactions || []), { id: 'p' + amount, date, desc: 'x', amount: -amount, category: 'Other', fromBalance: true }] });
const paidIn = { ...state, balance: 1700 }, pay = { id: 'pc', date: d0, amount: 1500, ticked: {} };
pay.plan = E.buildPlan(paidIn, pay, { alreadyDeposited: true });
const live = { ...paidIn, paychecks: [pay] }, bought = buy(live, 50, A(1));
// recalculating after a purchase gives the same plan, not a fresh spending allowance
assert.deepStrictEqual(E.buildPlan(bought, pay, { alreadyDeposited: true }), pay.plan);
// a purchase within the spending money doesn't change the look-ahead
assert.deepStrictEqual(E.simulate(bought, { from: d0 }), E.simulate(live, { from: d0 }));
// unticking keeps purchases made since the tick, and their effect on the balance
const ticked = { ...E.applyItem(live, pay.plan.items.find(i => i.name === 'Rent')), paychecks: live.paychecks };
const back = E.restoreSnapshot(buy(ticked, 50, A(1)), live);
assert.strictEqual(back.balance, 1650); assert.strictEqual(back.transactions.length, 1); assert.strictEqual(back.bills[0].due, A(3));
// imported transactions never count
assert.strictEqual(E.purchasesTaken({ transactions: [{ date: d0, amount: -9 }] }), 0);
console.log('purchase tests pass');
// ---- editable categories ----
const cs = { categories: E.defaultCategories(), catAlias: {}, catRules: { joe: 'Groceries' }, transactions: [{ desc: 'KROGER', amount: -5, category: 'Groceries' }] };
const cat = desc => E.categorize({ desc, amount: -5 }, cs.catRules, cs.catAlias);
E.renameCategory(cs, 'Groceries', '  Food  shop ');
assert.strictEqual(cs.transactions[0].category, 'Food shop'); assert.strictEqual(cs.catRules.joe, 'Food shop'); assert.strictEqual(cat('KROGER'), 'Food shop');
assert.ok(E.categoryError(cs, 'food shop')); assert.ok(E.categoryError(cs, 'transfer')); assert.ok(E.categoryError(cs, ' ')); assert.strictEqual(E.categoryError(cs, 'FOOD SHOP', 'Food shop'), null);
E.deleteCategory(cs, 'Food shop', 'Other');
assert.strictEqual(cs.transactions[0].category, 'Other'); assert.strictEqual(cat('KROGER'), 'Other'); assert.ok(!cs.categories.includes('Food shop'));
E.addCategory(cs, 'Groceries'); assert.strictEqual(cat('KROGER'), 'Groceries');
console.log('category tests pass');
// ---- safe to spend ----
const man = (amount, date) => ({ date, amount: -amount, manual: true });
const safe = transactions => E.safeToSpend({ ...live, transactions });
const full = pay.plan.spendTotal;
assert.deepStrictEqual(safe([]), { total: full, spent: 0, left: full, over: 0 });
assert.strictEqual(safe([man(20, d0), man(5.5, A(2)), man(99, A(-1)), { date: A(1), amount: -900 }]).left, E.r2(full - 25.5)); // not older or imported ones
assert.deepStrictEqual(safe([man(full + 10, A(1))]), { total: full, spent: full + 10, left: 0, over: 10 });
assert.strictEqual(E.safeToSpend({ paychecks: [] }).left, 0);
console.log('safe to spend tests pass');
// ---- imports that lower the balance ----
const imp = { catRules: {}, catAlias: {}, bills: state.bills, transactions: [{ id: 'h', date: '2026-12-12', desc: 'coffee', amount: -6.25, manual: true, fromBalance: true }] };
const T = (date, desc, amount) => ({ date, desc, amount });
const stmt = [T('2026-12-05', 'TARGET', -30), T('2026-12-13', 'STARBUCKS 1', -6.25), T('2026-12-14', 'STARBUCKS 2', -6.25), T('2026-12-14', 'LANDLORD ACH', -900), T('2026-12-15', 'CITY ELECTRIC CO', -112.4), T('2026-12-15', 'PAYROLL', 1500), T('2026-12-16', 'KROGER', -80)];
const pi = E.planImport(imp, stmt, '2026-12-11');
assert.deepStrictEqual(pi.linked.map(l => [l.id, l.importedAs.desc]), [['h', 'STARBUCKS 1']]); // only one of the two is the hand-added coffee
assert.deepStrictEqual(pi.rows.filter(r => r.take).map(r => r.t.desc), ['STARBUCKS 2', 'KROGER']);
assert.deepStrictEqual(pi.rows.filter(r => r.bill).map(r => r.bill), ['Rent', 'Electric']);
// importing the same statement again adds nothing
const after2 = { ...imp, transactions: [{ ...imp.transactions[0], importedAs: pi.linked[0].importedAs }, ...pi.rows.map(r => r.t)] };
const again = E.planImport(after2, stmt, '2026-12-11'); assert.strictEqual(again.rows.length + again.linked.length, 0); assert.strictEqual(again.skipped, 7);
assert.strictEqual(safe([{ date: A(1), amount: -40, fromBalance: true }]).left, E.r2(full - 40));
console.log('import tests pass');
// ---- category budgets ----
const cb = { categories: ['Food', 'Fun', 'Pets'], catAlias: {}, catRules: {}, transactions: [], catBudgets: {} };
E.setCategoryBudget(cb, 'Food', '100'); E.setCategoryBudget(cb, 'Fun', 20); E.setCategoryBudget(cb, 'Pets', 30);
let br = E.budgetRows(cb, [['Food', 60.5], ['Fun', 25], ['Other', 5]]);
assert.deepStrictEqual(br.rows.map(r => [r.name, r.spent, r.left]), [['Food', 60.5, 39.5], ['Fun', 25, -5], ['Other', 5, null], ['Pets', 0, 30]]);
assert.strictEqual(br.budget, 150); assert.strictEqual(br.left, 64.5);
E.renameCategory(cb, 'Food', 'Groceries'); assert.strictEqual(cb.catBudgets.Groceries, 100); assert.ok(!cb.catBudgets.Food);
E.deleteCategory(cb, 'Pets', 'Other'); E.setCategoryBudget(cb, 'Fun', ''); assert.deepStrictEqual(cb.catBudgets, { Groceries: 100 });
console.log('budget tests pass');
