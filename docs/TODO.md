# TODO — Project Backlog

Track feature development, improvements, and known issues here. Move completed work to **Done**, queue new ideas under **Next**, and record blockers in **Blocked**.

## Done

- **Budget tracker v0.1.0** — all four tabs, OPFS storage with safe saves, export/import (zip and
  prototype JSON), install hint, data-safe updates, unit tests in CI. See `docs/experience.md`.
- **v0.2.0 — signed line items + template** — `RecordModal` is a compact list (± toggle, add/remove
  rows, *Save as template* → `saveTemplate`); `sheet()` sorts by sign; `normalizeSettings` /
  `normalizeRecord` migrate schema 1; tabs Past/Present/Future; `BackupModal` replaces Setup.
- **v0.3.0 — files + averaged projection items** — data is `records/<date>.json` + `projection.json`
  + `template.json` (store `MIGRATIONS[1]`, settings split in `loadFrom`); `evaluateAveraged` (rate /
  amount over a date range, manual override) feeds `project`; `AveragedEditor`, `SignedMoneyInput`.
- **v0.4.0 — editor looks** — `styles/themes.css`, `lib/themes.ts`, `lib/useTheme.ts` copied from
  markdown-editor; app tokens mapped in `styles/vars.css`; look switcher in the `App.vue` header.
- **v0.5.0 — clipboard export/import** — `buildTransferJSON` / `parseImportText` in `useTracker.ts`,
  `lib/clipboard.ts`, `BackupModal` Export (zip / clipboard) and Import (file / paste) sections.
- **v0.6.0 — multiple projections** — `projections/<id>` files, `StartLines`, item union with
  `RecordRange` and `extrapolate`; `FutureView`, `ItemModal`, `ProjectionModal`, `SheetModal`.
- **v0.6.1 — side menu** — `components/SideMenu.vue` (☰ → Records → Import / Export).
- **v0.6.2 — quieter ± and new default rows** — `defaultTemplate`, `isPreviousDefault` in `loadFrom`.
- **v0.6.3 — drag reorder + (negatives)** — `RecordModal` grip/pointer drag, `fmtMoney`/`fmtPlain`/`parseMoney`.
- **v0.9.0 — recurring rework** — `Recurring { value, every, start }`, `occursOn`, `evaluateRecurring`,
  `recordsInWindow` (+ lastRecords), `normalizeItem` migration, `ProjectionPanel` sections.
- **v0.8.0 — forecasts & projections UI** — `FutureView`, `ForecastChart`, `ForecastPanel`,
  `ProjectionPanel`, `LensCarousel`, `DockPanel`; `project().contributions`.
- **v0.12.0 — Past chart: net equity line, owned/owed dots** — `ChartSeries.line: false` (dots only)
  in `LineChart`; `HistoryView` series.
- **v0.10.0 — projections change a line** — optional `target` on items (`targetOf`, `NET_ONLY`);
  `project()` returns `lines` (per line, day by day) + `netOnly`; `forecastLineNames`,
  `forecastSheetOn`; *Changes* select in `ProjectionPanel`; `→ line` in `summarize`. Editor readback
  (`readBack`, `DockPanel` summary slot) with warnings; Average monthly by default, no net equity;
  "income and spending combined" label (`isCombinedDrift`); step-line forecast.
- **v0.7.0 — timestamped records** — `BalanceRecord.at`, `recordId(at)`, `normalizeRecord`/`loadFrom`
  migration, `RecordModal` `editing` prop, Past rows open records.
- **v0.20.0 — merge foundation (device sync step 1)** — change times per item, delete markers in
  the index (`Store.remove` / `syncState`), `lib/sync.ts` `planMerge` (newest wins), Merge import
  uses it, clipboard format 3; a review before Merge shows every change as a coloured diff
  (`lib/review.ts` + jsdiff line diff, `MergeReview.vue`).
- **v0.19.2 — Duplicate forecast** next to Edit / New, as a new draft (`duplicateForecast` in `FutureView`).
- **v0.19.1 — tab or app, install adapter** — `lib/install.ts` (`inApp`, `browserInfo`,
  `installMethod`, `runInstall`); Install app in every tab; footer App / Tab; footer pop-ups fixed.
- **v0.19.0 — money unit + Enter places an amount** — ☰ → Settings → Unit (`lib/useUnit.ts`,
  `unit` / `withUnit` / `fmtAxis` in `money.ts`); Enter blurs a record amount.
- **v0.18.1 — install offer caught at startup** — `lib/installPrompt.ts`; **Install app** in ☰.
- **v0.18.0 — record formulas** — an amount can be `=(1000+500)/2`; the line keeps the formula and
  stores the result (`lib/formula.ts`, ƒ button in `RecordModal`; v0.18.2 shows only the result outside editing).

- **v0.22.0 — itemize a line by hand** — `RecordLine.items` (`lib/itemize.ts`: `normalizeItems`,
  `itemsTotal`, `itemsGap`, `categoryTotals`, `knownCategories`), `ItemizePanel`; Itemize / preview under each name in the
  record sheet; Present's balance sheet shows breakdowns read only. Phase 1 of
  `docs/plans/ai-tools-and-itemization.md`, by hand.
- **v0.23.0 — category statistics + record view** — `categorySeries`, `categoryMix`,
  `recordCategories` in `lib/analysis.ts`; Timeseries legend in Lines / Categories; a categories donut
  in Averages; tapping a past record opens `RecordView` (read only, Edit record); balance sheets
  end with Lines and Categories donuts (`chartColors.ts`).
- **v0.25.0 — projection library + forecast on Present** — projections are their own files
  (`items/<id>`, `lib/library.ts`), forecasts pick them one by one (schema 5 `itemIds`); old forecasts
  split once (`splitForecasts`); transfer format 4. Future: the library list, Add to forecasts,
  ticking in the forecast editor; `ForecastCard` shared with Present's `ForecastPeek` (small bare chart
  under Net equity, expands in place) showing the forecast set On Present (toolbar toggle); Legend / Notes folds;
  recurring end dates.

## Next (Current Sprint)

**Itemizations** (`docs/plans/ai-tools-and-itemization.md`, phase 1):
- [x] By hand (v0.22.0)
- [x] Category statistics (v0.23.0): categories in Timeseries and Averages, record view with donuts
- [ ] Later: categories in Rates; **Project this** from a category average (phase 5 forecasts)
- [ ] From a bank export (decided 2026-12-01: LLM-first, not hand-written rules): parse CSV / PDF text on
      the device; mask digits; the model gets only the header + masked sample rows (layout, once per
      layout) and each unique merchant once with its sign, the bank's label and the user's category list;
      never amounts, dates, balances, account numbers or the card's name. Answers are cached on the device
      as rules, so a merchant is sent once. Totals per category → one line's breakdown, reviewed as a diff.
      Where the model runs: (a) the user's own API key on the device (recommended, to confirm).

**Device sync over the same Wi-Fi** (no cloud copy; decided 2026-11-30):
- [x] Step 1: merge foundation (v0.20.0)
- [x] Steps 2–4 (v0.21.0): pairing with a typed 6-character code, the sealed handshake mailbox
      (`/api/mailbox`, Netlify Blobs, 2-minute notes), WebRTC with local candidates only, catch-up and
      live push. See system-design §3c.
- [x] Checked on real devices (2026-12-01): iPhone + Mac on the same Wi-Fi, from the deploy preview; mailbox live on Netlify
- [ ] Later, if wanted: QR pairing; more than one paired device (per-projection merge came with the
      projection library, v0.25.0)

One-time setup — tick these off as they're done:

- [x] Connect Netlify (finish-setup) — required; gives previews AND the production site
- [x] Protect `main` (finish-setup) — required; this is what makes changes arrive as PRs with
      preview links, instead of going straight to the live site

- [ ] Custom domain on Netlify **before** installing on a phone for real use (the data belongs to the
      origin; changing it later means exporting and re-importing)
- [ ] On-device check: storage spec §7 / app spec §9 items that need a real iPhone — persists across
      force-quit and reboot, `persisted()` true in the installed app, safe areas, export → reinstall →
      import
- [ ] Import data from the prototype artifact (ask Claude to produce the `{ settings, records }` JSON)

## Code

(Features, refactoring, technical debt)

Forecasts (direction agreed 2026-11-27): analysis lives in Past; Future holds only amounts typed in.

- [x] **Past analysis charts** (v0.14.0) — `lib/analysis.ts` (`lineSeries`, `windowMix`,
      `dailyCandles`); Timeseries / Averages (donut) / Rates (daily candles) tabs; `DonutChart`,
      `CandleChart`, `WindowPicker`.
- [x] **Plain-amount projections** (v0.15.0) — recurring `{ name, amount, every, start }` and
      one-time `{ name, amount, date }`, schema 4; computed / target-line / in-record projections
      frozen once into amounts (`lib/legacy.ts` `freezeItems`).
- [x] **Reorder projections** (v0.15.1) — drag by the grip or arrow keys in `FutureView`; saved
      as the forecast's item order.
- [x] **Projections linked live to Past** (v0.16.0) — `Recurring.link` (`PastLink`), `measurePast` /
      `linkedAmount` / `resolveLinks` in `lib/analysis.ts`, `ProjectFromPast.vue` ("Project this" on
      Averages and Rates), locked amount in `ProjectionPanel`, `describeLink` / `describeMeasure` in
      `projectionText.ts`, `normalizeCurrentItem` keeps links. Design as agreed below.
- [ ] Possible follow-ups: Project this from Timeseries (e.g. last value), more measures (median,
      a line's change per month), the mock-data page exporting linked projections.
- Design (2026-11-28): not a new type — a
      **Recurring** projection (name, start, every N unit as usual) whose **amount is locked** to a
      live measure from Past, e.g. "Amex · daily rate · past 90 days" or "Capital One · average ·
      past 90 days", recomputed from records whenever they change. Its card says in one line what
      it's doing (e.g. *Every day: Amex's average daily change over the past 90 days (−$32.10)*).
      One-way and not editable: delete it and set up another to change it. Plain typed amounts stay
      as they are. Created from Past ("Project this").
- [ ] ~~Monthly in / spent / net change in Past~~ — not convinced it's needed (user, 2026-11-28);
      parked.
- [x] Mock-data page: default forecast set up from the user's own layout (paychecks, card
      projections, rent, rounded).
- Dropped: "Use as projection" as a one-off copy of a number (replaced by linked projections, v0.16.0); card payoff as a
  transfer and the per-line balance sheet on a date (PR #9, closed) — both needed projections tied
  to lines.

## Docs

(Documentation gaps, missing help content, outdated instructions)

- [x] **Welcome screen** (v0.17.0) — `WelcomeScreen.vue`: what Ledgerful is + data privacy; first
      open and ☰ → About. Future's Edit / New compact.
- [x] **Renamed to Ledgerful** (v0.16.2) — visible name only; internal ids and the site address
      keep `pocket-master`.
- [x] **Removed unused `LensCarousel`** (v0.16.1).
- [x] **CLAUDE.md refresh** (v0.15.2) — describes the three tabs, plain-amount forecasts and the
      current file map; Help → About and system-design §3b stale projection text fixed.

## UI / UX

(Design improvements, accessibility, mobile issues)

## DevOps / Build

(CI/CD, deployment, build process improvements)

## Known Issues

(Bugs, edge cases, platform-specific quirks)

## Ideas / Backlog (Low Priority)

- **Planned: itemizations, AI tool catalog, changesets with diffs, assistant** — see
  `docs/plans/ai-tools-and-itemization.md` (phases 1–5, decisions recorded there).

- Per-row share % for split cards (dropped in v0.2.0; for now enter your part as the amount)
- Edit the template outside the New record sheet (e.g. reorder rows)
- Cross-device sync (optional linked-folder backup: remoteStorage.js / Drive `drive.file` / Dropbox PKCE)
- CSV export of records; editing a past record in place (category-level logging is now the itemization plan)
- Single-file export/import
