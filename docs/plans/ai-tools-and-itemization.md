# Plan: itemizations, AI tool catalog, changesets, assistant

Status: **planned** (agreed 2026-11-30). Nothing here is built yet. Each phase ships through
`ship-feature` as its own PR; update this file as phases land or decisions change.

Device sync (same Wi-Fi, no cloud copy) is a separate plan, tracked in `docs/TODO.md`; its step 1,
the item-by-item merge (`lib/sync.ts`), is what changesets will apply through.

## Goals

1. **Itemizations:** any owned or owed line in a record can carry a breakdown by category
   (e.g. Capital One = Groceries + Dining + Gas …), filled by hand, from a bank export, or later by AI.
2. **AI tool catalog:** plain functions an AI can call to read what the app shows and to make targeted
   edits to records, forecasts, projections and the template.
3. **Changesets:** every AI edit is staged, shown as a colour-highlighted diff document, and only
   stored when the user taps **Apply**; one **Undo** restores the snapshot taken before.
4. **Assistant:** a basic assistant that knows its tools, then takes the user's statements and
   prompts to clean data into records, itemizations and projections.

## Decisions

| Topic | Decision |
|---|---|
| Read mechanics | **The UI's own functions** (approach 3): shared view-model functions in `src/lib/` used by both the screens and the tools. Exact, cheap, testable, no drift. |
| Text renders of the UI | **Deferred option**, only if a decision depends on what is *displayed* (a line toggled off, a chosen window) rather than the data. Built from the same view-models if ever needed. |
| Screenshots / images | Not planned. Possibly an optional chart-to-image later. |
| AI writes | **Staged in a changeset**, never written directly. Diff document → Apply / Discard; Undo after Apply. Deletes are highlighted. |
| Diff format | **A plain line diff** (built for Merge in v0.20.0, `lib/review.ts`): each item written as JSON-like text, one entry per line, compared with **jsdiff**; a changed value is its old line deleted and its new line added. Shown in a short scrolling panel, + green, − red. (A structured jsondiffpatch view was tried first and read as noise on a phone.) |
| Itemization vs line total | **(b) The line keeps its own amount; items explain it.** If they don't add up, the gap shows as "Not itemized: $123.40". Fits partial breakdowns and statements that don't match the balance to the cent. |
| Categories | Free text with suggestions from categories used before (no fixed list). |
| Where the AI runs | **Open.** Options: in-app with the user's own API key (records go to the AI provider only when the assistant is used; privacy wording must change), a function on the Netlify site holding a key (data passes through the site; API cost on the owner), or outside the app (export → AI → changeset import). Decide in phase 4. |

## Phase 1: itemizations

- **Data:** `RecordLine.items?: { id, category, amount, note? }[]`. Optional, like `formula`: no schema
  bump; `normalizeRecord` keeps valid items and drops malformed ones; old builds ignore the field.
  Item amounts are signed like the line (a refund on a card is the opposite sign). Lives inside the
  record file, so it merges and syncs with the record.
- **Pure logic** (`src/lib/itemize.ts`, with tests): sum of items, the not-itemized gap, category
  totals, known categories across records (for suggestions).
- **Record sheet:** an **Itemize** action on a line opens a breakdown editor (a `DockPanel` draft that
  registers with `markUnsaved`): category + amount rows, the line total, the gap.
- **Balance sheet:** an itemized line expands to its categories and the gap.
- **From a bank export:** reuse the transactions tool's approach (redacted phrases → mapping →
  categories) to produce a breakdown for one line of one record.
- Itemizations do **not** carry into the next record (each statement is its own breakdown).

## Phase 2: read tools (view-models)

Move the screens' calculations behind shared view functions; components draw them, tools return them.

| Tool | Returns |
|---|---|
| `describeApp()` | What exists (line names, record count and date range, forecasts, categories) and what each tool does: the assistant's manual of itself. |
| `presentView()` | Latest record as the balance sheet: lines (with itemizations), owned / owed / net, change since the previous record. |
| `listRecords(range?)` / `getRecord(at)` | Records with lines, formulas and itemizations. |
| `pastView(view, options)` | `totals`, `timeseries`, `averages` (window, lines left out), `rates` (window, line, direction): the same options as the Past tab. |
| `listForecasts()` / `forecastView(id, days?)` | Start, projections in words, running-total summary (low point, end, crossing $0). |

Money values come back as numbers plus the formatted string the UI would show (`fmtMoney`, in the
user's unit).

## Phase 3: write tools + changesets

- **Records:** `createRecord(at, lines)`, `editRecord(at, { setLines?, removeLines?, moveTo? })`,
  `deleteRecord(at)`, `setItemization(at, line, items)`.
- **Forecasts:** `createForecast`, `editForecast`, `duplicateForecast`, `deleteForecast`.
- **Projections:** `addProjection(forecastId, item)`, `editProjection`, `removeProjection`.
- **Template:** `setTemplate(rows)`.
- Every write tool validates with the app's own normalizers and adds to one **changeset** (a draft).
  `previewChanges()` returns the diff plus how totals and forecasts would change.
- **Diff document:** the Merge review's (`MergeReview.vue`): a summary on top ("+12 records,
  3 changed, 1 deleted"), then the line diff: additions green, deletions red, context muted.
- **Apply** writes through the store in one batch (change times from the merge foundation), after a
  snapshot; **Undo** restores it. **Discard** drops the draft.

## Phase 4: the assistant

- Decide where it runs (see Decisions); update the welcome screen's privacy wording to match.
- System prompt built from `describeApp()`; tool definitions generated from the catalog.
- First jobs: turn uploaded statements and tables into records and itemizations; set up projections
  from history. Every result arrives as a changeset for the user to review.

## Phase 5: itemization statistics and forecasts

- **Past:** category history over a window (averages, rates per category), alongside lines.
- **Future:** category-based projections (e.g. Groceries linked to their Past average).
