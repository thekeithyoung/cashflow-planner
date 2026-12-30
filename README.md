# Cashflow

An offline paycheck planner. You type in your balance, income, bills and goals; each payday it tells you how much to put toward each one. No bank connections, no accounts, no server. Your data stays in your browser on your device.

## Use it

Open the GitHub Pages link once while online, then add it to your home screen (Safari: Share > Add to Home Screen; Chrome: menu > Install app). After that it works offline.

Back up regularly from the Backup tab: your data exists only on the device you use.

## How a paycheck is split

1. A cushion you set (default $100) is never handed out.
2. Minimum spending money (default $200) is funded first.
3. Bills due before the next payday, in your priority order.
4. Overdue bills, catching up.
5. Saving ahead for bills due later, an even share per paycheck. Pauses when money is tight.
6. Goals, then extra debt payments (smallest balance first).
7. Whatever is left is extra spending money.

If a bill comes up short, the app offers fixes: lower spending money this once, use goal savings, spread the bill over 2 to 4 paychecks, or record a moved due date.

## Looking ahead

The Ahead tab plays out the next 6 months of paychecks (regular income at its usual amount, every plan followed) and flags any payday that will come up short. Home shows a heads-up for the first one. It also shows bill totals for each of the next 12 months, naming quarterly and yearly bills.

## Files

- `engine.js`: the allocation rules, pure functions
- `app.js`: screens and storage (localStorage key `cashflow.v1`)
- `report.js`: the monthly budget report, as numbers, PDF and CSV
- `sw.js`: offline cache
- `tests/engine.test.js`: run with `node tests/engine.test.js`

## Debts, money owed to you, income history

- **Debts** (Bills tab): payoff date and interest for each debt, minimums only versus with your extra amount per paycheck going to the smallest balance first.
- **Money owed to you** (More tab): loans you made, refunds, contract payments. Counted in the look-ahead until received; "Got it" adds a payment to your balance.
- **Income history** (More tab): this month, this year versus last year, all time, by source, and month by month.

## Calendar, app lock and backups

- **Calendar** (Ahead tab): paydays, bills, debt payments and money owed to you by month. Stretches after a payday that the look-ahead expects to come up short are shaded.
- **App lock** (More tab): a 4 to 8 digit PIN. With it on, data is stored encrypted on the device (AES-GCM, key from the PIN via PBKDF2) and the app locks after a minute in the background. A forgotten PIN can't be recovered; restore a backup instead.
- **Backups**: optionally password-protected with the same encryption. Home reminds you to back up on the interval you choose (weekly by default).

## Spending and goals

- **Spending** (Spending tab, or + on Home): add purchases by hand, or import a CSV statement you downloaded from your bank yourself. The file is read on the device; nothing connects to a bank. Columns are guessed (date, description, amount, or separate money in/out) and can be changed; repeat imports skip duplicates. Purchases are sorted into categories by keywords, and changing a category teaches it for that store. Add, rename or delete categories with Edit categories, and give each an optional monthly budget: Spending shows what's spent and what's left. Purchases lower your balance and safe to spend, and deleting one restores it. For imports you pick the first day your balance doesn't include yet; purchases you already added by hand are skipped, and ones that look like a bill start unticked because ticking the bill in the plan already lowers the balance.
- **Goal charts** (More > Goals): a progress ring, saved over time, and a projected finish date at your current pace, compared with the target date.

## Budget report

More > Budget report: one month's money in (received and still expected), bills and debts (paid, still unpaid, and balances left), spending against category budgets, and goals. Share it as a PDF through the phone's share menu, or save a PDF or spreadsheet (CSV). Files are made on the device. Individual purchases are left out unless you tick the box. A bill that was ticked in Plan and also imported from a statement is counted once in what's left over.

Run all tests: `for t in tests/*.test.js; do node $t || exit 1; done`
