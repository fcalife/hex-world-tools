# Map Game Tools

A static page that helps run the map game. No build step, no backend, no logins.

- **Initiative**: puts the Round's participants in random order, then tracks the turns on the Dice tab. Whoever rolled stays selected until the GM picks a name or presses Next action. Finishing the Round downloads its log as a text file.
- **Dice**: d100 rolls with Stats, Best of / Worst of, Nat 1 cancelling, DCs, EXP and Cycle Points. Picking a Common Action shows its outcome table and the rolled result.
- **Notables**: rolls retirement, death and Magnum Opus for every Notable, then updates the lists for the next Round.
- **Population**: weighted random Population Actions.
- **Trade**: extraction shares, route cuts and joins, and embargoes.
- **Roster**: optional bonuses that fill in the dice form, plus backup export and import.

Everything is saved in the browser that entered it (`localStorage`). Use Export and Import on the Roster tab to back it up or move it.

## Randomness

`src/rng.js` fetches true random numbers from [random.org](https://www.random.org) in batches. If random.org can't be reached or the daily quota runs out, it uses the browser's cryptographic generator and marks those rolls in the history.

## Code

- `src/rules.js`: the rulebook tables and formulas. Change rules here.
- `src/actions.js`: the Common Action outcome tables. Edit outcomes here.
- `src/rng.js`: the random source.
- `src/app.js`: the page.

## Run

```bash
npm run dev
```

Then open http://localhost:8000. Run the tests with `npm test`.

Pushes to `main` deploy to https://hexworld.vercel.app through Vercel.

The hex-map tool from the previous game is in the git history, up to commit `b01a7ad`.
