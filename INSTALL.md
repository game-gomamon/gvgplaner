# Buff + Season — install

Copy these over your repo, keeping the same folder layout:

```
index.html        (replaces yours — Buff line under the Defence Team week picker, script tags ?v=20261129)
js/data.js        (replaces yours — reads Buff and Season from Record_Date)
js/defence.js     (replaces yours — shows the Buff for the chosen week)
js/app.js         (replaces yours — Overall range is now by Season)
css/styles.css    (replaces yours — styles for the Buff line)
```

`js/config.js`, `js/charts.js`, `js/planner.js`, `css/planner.css` and both
scripts are untouched — keep your copies.

No workbook change is needed: `data/player_stat.xlsx` already has the columns.

---

## Record_Date sheet (data/player_stat.xlsx)

| Data | Date         | Result | Buff                        | Season   |
|------|--------------|--------|-----------------------------|----------|
| W02  | 14 June 2026 | Win    | #N/A                        | Season 1 |
| W019 | 11 Oct 2026  | Lose   | Buff: Increase Turn Meter   | Season 6 |

- Columns are found by **header name**, so their order doesn't matter.
- Weeks are matched by **number**: a `W11` row still describes the `W011` sheet.
- `#N/A` in Buff is shown as `#N/A`, exactly as Excel shows it.
- A leading `Buff:` in the cell is optional — `Buff: Heal` and `Heal` both
  display as **Buff: Heal**.

### Adding a week

Add the weekly sheet, then one row to `Record_Date` with its Date, Result,
Buff and Season. A new season name (e.g. `Season 7`) appears in the Overall
range picker on its own.

---

## Defence Team tab

Under the **Weeks** picker:

```
Weeks  W019
Buff:  Increase Turn Meter
```

- Shown for a single week only; hidden on **Overall** (each week has its own buff).
- The buff is read from `player_stat.xlsx`, which the statistics tabs already
  download — it is fetched once and shared, never twice.
- If `player_stat.xlsx` is missing, the Buff line is hidden and the tab works as
  before. A week with no row on `Record_Date` shows `Buff: —`.

## Overall tab

The **Range** picker now lists **All time**, then every season, newest first
(`Season 6`, `Season 2`, `Season 1`). The note under the heading says which
weeks are counted, e.g. `Season 2 · 8 weeks · W011–W018.`

- A week with no Season is counted in **All time** only, and the note names it.
- If no week has a Season at all, the old *Last 4 / Last 8 / All time* options
  are kept.
