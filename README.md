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

If a bill comes up short, the app offers to lower spending money for that paycheck.

## Files

- `engine.js`: the allocation rules, pure functions
- `app.js`: screens and storage (localStorage key `cashflow.v1`)
- `sw.js`: offline cache
- `tests/engine.test.js`: run with `node tests/engine.test.js`
