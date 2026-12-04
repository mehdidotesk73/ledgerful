# System Design — Architecture & Patterns

Developer-facing documentation of how the app is structured, how data flows, and design decisions.

## §1 — System Overview

The app is **Ledgerful** (formerly Pocket Master). Backups are tagged `app: 'ledgerful'` (`APP_ID` in
`store.ts` for zips, `TRANSFER_APP` in `useTracker.ts` for clipboard JSON) and import with either
that or the old `pocket-master` (`APP_IDS` / `TRANSFER_APPS`). localStorage keys keep the
`pocket-master:` prefix on purpose.

This is a Vue 3 + TypeScript + Vite single-page app (SPA) that works as a progressive web app (PWA). It provides:

- **Header/footer shell** — app title, Help modal, build/version info, reload affordance, debug panel
- **Service-worker caching** — offline capability, smart update detection
- **Mobile-first UX** — responsive, touch-optimized, no hover-only interactions
- **Pure computation layer** (`src/lib/`) — reusable logic separated from UI
- **Hot reload in dev** — instant feedback on code changes
- **Netlify** — production site and a live preview on every branch/PR, one host

### Architecture Diagram

```
┌─────────────────────────────────────────┐
│           Browser (PWA)                 │
│  ┌───────────────────────────────────┐  │
│  │  Service Worker (cache, updates)  │  │
│  └───────────────────────────────────┘  │
│  ┌───────────────────────────────────┐  │
│  │  App.vue (header/footer shell)    │  │
│  │  ├─ HelpModal                     │  │
│  │  ├─ DebugPanel                    │  │
│  │  ├─ UpdateAvailablePrompt         │  │
│  │  └─ <your content here>           │  │
│  └───────────────────────────────────┘  │
│  ┌───────────────────────────────────┐  │
│  │  lib/ (pure functions)            │  │
│  │  ├─ Data fetch & cache            │  │
│  │  ├─ Computation logic             │  │
│  │  └─ Utilities                     │  │
│  └───────────────────────────────────┘  │
│  ┌───────────────────────────────────┐  │
│  │  External APIs (if needed)        │  │
│  └───────────────────────────────────┘  │
└─────────────────────────────────────────┘
```

## §2 — Header/Footer Wrapper Template

This is the shell that wraps every page/tab. It provides version checking, update affordances, Help modal, and debug logging. See `src/App.vue` for the full implementation.

### Key Features

1. **Top bar** (one sticky row, since v0.17.3) — ☰ menu (left; an accent dot on it when a new version is detected, and an **Update** pill in the side menu's header between the name and the look controls), the Past · Present · Future tabs, Help (right). The side menu has no ✕: a tap outside it or Esc closes it. The app title is a visually hidden `h1`; the look controls (dark/light + ▾ list of looks) sit in the side menu's header, next to ✕. The side menu's sections are always open (no collapsing).
2. **Footer** — docked to the bottom of the screen (`position: fixed`; `.app` keeps bottom padding for it; the footer itself never clips, so the `TapTip` pop-ups can open above it; the log opens upward and scrolls in its own box, max 55dvh). One row of two groups, thin dividers (`.foot-sep`) between their items. Left, about this build: the build commit (a `TapTip`: build date + version status) · **Reload latest**. Right, about this device: **View logs** · **App** or **Tab** (preceded by "Saving…" or "Save failed" only while that's true; a `TapTip`: app or which browser's tab, persistent or not in plain words, data size, sync). The buttons are compact ghost pills (`.btn .btn-sm .btn-pill .btn-ghost`; Reload turns `.btn-prominent` when an update is ready)
3. **Debug panel** — collapsible log of on-screen messages (no console on mobile)
4. **Help modal** — renders markdown docs from `docs/concepts/*.md`
5. **Update detection** — background check against live origin, prompts user when new build is available

### Version Checking Logic

- **Build identity.** `vite.config.ts` resolves a build id (`VITE_BUILD_ID`, else Netlify's
  `COMMIT_REF`, else `git rev-parse --short HEAD`, else `dev`), bakes it into the bundle as
  `__BUILD_ID__`/`__BUILD_TIME__`, and emits `version.json` (`{ commit, builtAt }`) into the build
  root. Workbox doesn't precache `.json`, so that file always comes from the origin.
- **`useVersionCheck()`** (`src/lib/useVersionCheck.ts`) fetches `version.json` with `no-store` on
  mount and every 60 s, and compares its `commit` to `__BUILD_ID__`. States: `current`,
  `update-ready`, `unknown` (no answer yet, offline, or `vite dev`, which has no `version.json`).
  Fetch failures are logged only when reachability changes.
- **Footer:** `build <id> · <time>`, then `· up to date` or `· <commit> is live`.
- **Header:** "Update available" shows when the status is `update-ready`; its popover lists the
  running build and the live one.
- **"Reload latest"** checks again first. If `current`, it says "Up to date ✓" and
  stops. Otherwise it calls `reloadLatest()` from `src/pwa.ts`, which unregisters the service
  worker, deletes every Cache Storage entry, and `location.replace`s with `?fresh=<ts>` (stripped
  again in `main.ts`). A polite `updateServiceWorker(true)` + reload often replays the old bundle on
  iOS, which is why the manual path is heavy-handed. It also drops any runtime caches an app adds;
  an app that caches data for offline use should delete only Workbox's precache there.
- **Background updates:** `setupPWAUpdates()` (called from `App.vue`, since `useRegisterSW` is a
  composable) registers the worker and calls `reg.update()` every 60 s. A ready worker is applied
  only when the app is quiet — see §8.

### Styling

**Looks are shared with the Markdown Lab editor** (github.com/mehdidotesk73/markdown-editor).
`src/styles/themes.css` is a copy of that repo's theme token blocks: Navy & Brass (default), Graphite
and Midnight & Champagne (dark); Porcelain and Fog (light). Update looks there and re-copy rather than
editing here. `src/lib/themes.ts` / `useTheme.ts` are copied too: `data-theme` on `<html>`, a chosen
dark and a chosen light look per device (localStorage `pocket-master:theme`), Dark/Light flips
between them, and ▾ in the side menu's header picks one. `src/styles/vars.css` maps the app's tokens
onto the look's: `--accent` (interaction) = `--accent-blue`, `--pos` (money in, records line) =
`--accent-green`, `--negative` = `--danger`, `--projection` = `--accent-amber`, `--assets` =
`--alert-note`. Buttons are matte from the `--btn-*` tokens (kept 44px tall for phones). Display
font is Fraunces (bundled); body text is the system font. Components never use colour literals.

## §3 — Storage (device-local files, OPFS)

No network data. Everything lives in the Origin Private File System of the production origin.

```
OPFS root
├── index.<seq>.json            manifest: schemaVersion + each file's current {id, ext, rev, size, updatedAt}
│                               + deleted: { id → deletedAt } (delete markers)
├── files/
│   ├── records/<YYYY-MM-DDTHH-MM-SS>.<rev>.json   one BalanceRecord per moment
│   ├── projections/<id>.<rev>.json one forecast (ProjectionFile, schema 5: picks projections by id)
│   ├── items/<id>.<rev>.json       one projection of the library (ProjectionItemFile)
│   └── template.<rev>.json         TemplateFile
└── tmp/                        scratch, emptied on start
```

- **Stored data is exactly three kinds of file**, by store id: `records/<YYYY-MM-DDTHH-MM-SS>`,
  `projections/<id>`, `template`. Every '/' in an id is a real folder; each part is URL-encoded with '.' escaped (the dot
  separates name, revision and extension). Totals, averages and the projection are computed in the
  app and never stored. Which projection is on screen is a per-device preference in localStorage.
- **Store schema 2** (`STORE_SCHEMA`); `MIGRATIONS[1]` moves schema-1 flat names
  (`files/records%2F<date>.<rev>.json`) into folders, and is safe to re-run after a crash.
- **App-data migration** (`useTracker.ts` `loadFrom`): the v0.2 combined `settings` file and the
  v0.3–v0.5 single `projection` file each become `projections/everything` (+ `template`) and are
  deleted; "set it myself" figures become monthly items; `normalizeProjection` / `normalizeTemplate` /
  `normalizeRecord` also accept the first version's shapes (kinds, `dir` in/out, `everyday`) and the
  prototype's (`covered`→`inRecord`, `variable`→ everyday item).
- **Safe save** (`store.ts`): write the new revision → write `index.<seq+1>.json` → delete the old
  revision and old index. On load the highest index that parses wins; unreferenced revisions, older
  indexes and `tmp/` are deleted. A killed save always leaves the last complete version. (The index is
  versioned by filename instead of rename-swapped because OPFS has no portable atomic rename.)
- **Writes** go through one promise queue in `Store`; `storeState.saveState` is `idle | saving | error`.
- **Merging, item by item** (foundation for device sync): each file is one item. `updatedAt` is
  when it last changed: `write(id, text, ext, { updatedAt })` keeps a time from elsewhere (imports,
  and `loadFrom`'s tidy-up rewrites, so a migration never looks like a fresh edit). `remove(id)`
  leaves a delete marker in `index.deleted` (`{ deletedAt }` keeps one from elsewhere;
  `{ marker: false }` for renames, which aren't deletes); a later write of that id clears it. The
  field is optional, so no schema bump; an older build rewriting the index drops the markers.
  `Store.syncState()` gives `{ files: id → updatedAt, deleted }`; `lib/sync.ts` `planMerge(local,
  incoming)` decides per item: the newest change wins, edit or delete; a tie keeps the local copy;
  an incoming file with no time counts as now (old backups and hand-made imports still win, as Merge
  always did); deletes of items not here are kept as markers so they travel on.
- **Worker** (`worker.ts`) does every OPFS op; writes use `createSyncAccessHandle()` (Safari's
  dependable path). If OPFS or the worker isn't available the app falls back to memory and shows an
  error banner saying nothing will be kept.
- **Persistence:** `navigator.storage.persist()` on start; the footer shows installed / persistent /
  **your data** (`storeState.data`: count and UTF-8 byte total of the index's current files, kept in
  step on every index write). Persistent is a health detail only (footer pop-up, Export sheet): it
  doesn't decide install prompts. The footer adds a warning only for the installed app that isn't
  persistent; a tab has the install banner. The Export sheet
  also shows `estimate().quota` as "space allowed". `estimate().usage` is not shown: iOS Safari
  reported ~100 MB for ~3 KB of data (offline caches, padding).
- **Export/import** (`BackupModal` with `section: 'export' | 'import'`, opened from the side menu
  ☰ → Data → Import / Export (`components/SideMenu.vue`), and Export from Present's backup nudge):
  - *Zip file*: fflate zip of `index.json` (with each file's `updatedAt` and the `deleted` markers) + `<id>.<ext>` (`records/<date>.json`, `projection.json`,
    `template.json`); zips in the old `files/<flat id>.<ext>` layout still import. iOS → share sheet
    ("Save to Files"); desktop Chromium → save dialog; else download.
  - *Clipboard*: `buildTransferJSON` → one JSON document `{ app: 'ledgerful' (older: 'pocket-master'), format: 1,
    exportedAt, projections[], template, records[], updated: { id → updatedAt }, deleted: { id → deletedAt } }`
    (format 3; formats 1–2 still import, their items counting as changed now) (records newest first). Refused above
    `CLIPBOARD_LIMIT_BYTES` (500 KB) so a paste can't stall a phone; a few years of weekly records is
    well under. `lib/clipboard.ts` falls back to `execCommand('copy')`.
  - *Import*: a zip, a JSON file or a paste all become an `ImportBundle` (`readImport` /
    `parseImportText`, which also accepts the prototype's `{ settings, records }`), validated and
    normalized before the Merge / Replace choice. **Merge** applies `planMerge` through
    `Store.importFiles(files, 'merge', deleted)` and reports `{ written, removed, kept }`
    ("Merged: 3 added or updated, 1 deleted, 30 already up to date here"); **Replace** makes this copy
    the bundle (files not in it are deleted, with markers).
  - *Review before Merge* (the diff document): as soon as an import is read, `reviewImport` runs the
    same `planMerge`, parses the affected items on both sides, and `lib/review.ts` writes each as
    plain JSON-like text, one entry per line (`itemLines`: a record's lines and net equity, a
    forecast's settings and one line per projection, the template's rows; bookkeeping such as
    `savedAt` left out). Old and new texts are compared line by line with **jsdiff** (`diff`,
    `diffArrays`): a changed value is its old line deleted and its new line added. `MergeReview.vue`
    shows the whole document in a monospace panel about 12 lines tall that scrolls: "+" lines green,
    "−" lines red, unchanged lines as context, and a `// kept yours: …` note for each item kept
    because this copy is newer. Identical items only count. Merge stays disabled until the review is
    ready. The same document is meant for AI changesets (docs/plans). Paste uses `navigator.clipboard.readText()`
    (iOS shows its Paste bubble) and falls back to a textarea when refused.
- `localStorage` holds only UI prefs: selected tab, last export time, install-banner dismissal, and the
  device-sync pairing (`pocket-master:sync`: this device's id and name, the paired device, the secret).

## §3c — Device sync (same Wi-Fi, no cloud copy) (`src/lib/peer/`)

- **Pairing, once** (`usePeerSync.ts` `hostPairing` / `joinPairing`, `SyncModal.vue`): one device
  shows a 6-character code (`crypto.ts` `randomCode`: 31 unambiguous characters, shown `K7M-4QP`),
  the other types it. Both derive an AES-GCM key from it (`keyFromCode`, PBKDF2 200k) and meet in the
  mailbox `pairBox(code)` (a SHA-256 hash). The joiner posts a sealed `join` {id, name}; the shower
  answers with a sealed `welcome` carrying a fresh 32-byte secret. Each keeps {id, name, secret} of
  the other in localStorage (never in backups). The code only lives for the 3-minute handshake.
- **Mailbox** (`mailboxCore.ts`, served by `netlify/functions/mailbox.mts` at `/api/mailbox`, storing
  in Netlify Blobs store `ledgerful-mailbox`): POST `{box, from, data}` / GET `?box&not`. Box names
  are hashes, notes are sealed (`seal`/`open`: AES-GCM), notes expire after 2 minutes, at most 24 per
  box, 16 KB each. It never holds records or keys. The site's only server-side code.
- **Finding each other, each session** (`startLooking`): while paired, both poll the session
  mailbox (`sessionBox(secret)`) every 2 s for up to 3 minutes. The device with the lower id offers
  (`RTCPeerConnection({ iceServers: [] })`, complete ICE gathering, then a sealed offer, waiting
  `ATTEMPT_MS` 14 s for an answer); the other answers. **No STUN/TURN**: host candidates only, so it
  connects on the same network or not at all, and nothing is relayed. "Sync now" restarts the search.
- **Which offer to answer** (`protocol.ts` `offerToAnswer`): the newest one that is under 9 s old by
  the mailbox's clock (the GET returns `now`), not answered before, newer than the last one answered,
  and not retired. The offering device retires an offer with a sealed `taken` (it connected) or
  `closed` (search stopped, page hidden on a phone, page closing via `pagehide` + `keepalive`). While
  an answer waits to open, the answerer gives up early if that offer is closed or a newer one
  appears. Without these, on device it fell into a loop of answering offers already given up on.
- **Staying connected / looking again**: a drop (data channel closes, ICE `failed`/`closed`, or
  `disconnected` for 6 s) → `dropped()` → both sides look again after 2 s, no tap needed. Phones (iOS,
  Android) stop when the page is hidden and look again when it's shown; computers keep the connection
  and keep looking while the app is behind other windows. Coming back online (`online`) looks again.
- **Syncing over the data channel** (`protocol.ts`): on open each side sends `state` (`syncState()`);
  the receiver sends what the sender is missing (`whatTheyNeed` = `planMerge` from the other side:
  newer files, newer deletes), then `done`; the receiver applies the batch with
  `importFiles(…, 'merge', deleted)` and reloads the screens (`reloadTracker`). Live: `Store.onChange`
  → 800 ms later a `state` with `reply: true` → one round trip pushes the change. Writes made while
  applying a batch aren't echoed back.
- **Defaults never win**: the default template (and, before v0.26, a starting forecast) are written with
  `DEFAULT_TIME` (1970), so a fresh device's defaults can't replace real data on the other device
  (and a fresh device's export can't either). Found by the two-browser test.
- **Status**: `syncState` {status: unpaired / idle / looking / connected, note, lastResult}; the
  footer shows "· ⇄" while connected, and the details in its pop-up; ☰ → Sync shows a line and opens
  `SyncModal`.
- **Tests**: `src/lib/peer/peer.test.ts` (codes, sealing, mailbox expiry / limits / validation,
  `whatTheyNeed`). End to end: two Playwright browser contexts with separate storage, the mailbox
  routed to an in-test store, Chromium flag `--disable-features=WebRtcHideLocalIpsWithMdns`: pair,
  connect, catch up, live push. Real devices on real Wi-Fi are the user's check.

## §3b — Screens

Three tabs, **Past · Present · Future** (default Present), a segmented control with Lucide icons in
`App.vue` (one pill whose `left` / `right` are set from `--i`; the edge on the side of travel
transitions faster than the back edge, so it stretches and catches up; the page
content enters through a `page-fwd` / `page-back` `<Transition>`): `HistoryView`, `TodayView`,
`FutureView`. **Naming in the UI:** a stored `ProjectionFile` is a *forecast*; its items are
*projections*: Recurring or One-time.
Past's Averages and Rates views have **Project this** → `ProjectFromPast` (a `DockPanel`. Fixed, from
the chart: Averages → the lines left in (the donut's Total) and its window; Rates → the line and
Both / Rising / Falling. Layout: the forecast to add to, then the projection as `ProjectionPanel`
shows it — name · Linked, every · unit · starting, the locked amount box holding the fixed values
and (Rates only) the window — and `readBack` worked out in that forecast; shows the
amount now and how it's worked out; adds a linked Recurring item and offers *See it in Future*,
which `HistoryView` emits as `open-future` to `App.vue`). The **welcome screen** (`components/WelcomeScreen.vue`) is a full-screen overlay shown once on first
open (localStorage `pocket-master:welcomed`) and from ☰ → About Ledgerful. On first open it's a
three-step stepper docked to the bottom of the screen (three equal columns, a tile at the start of
each and a chevron on the column edges, so nothing moves from step to step; each tile has a thin "Step n"
under its title, which shows (bold) once the step is done and ticked green; later steps are just tiles; tap a reached tile to go back): 1 Ledgerful (the page), 2 Install (`InstallBody`, the banner's words and steps; Later, or
Next once installed / in the app), 3 Tutorial (Walk me through = the welcome tour in text mode, Talk me
through = voice mode, Skip). It emits `close(choice)`; Esc is Skip. Opened in the installed app it starts on step 3, with 1 and 2 ticked. From the menu it's
just page 1. Its privacy claims must
stay true: the app's only network request is its own `version.json` / service-worker update.
The **tour** (`features/tutorial/`): `useTutorial.ts` holds the steps (`STEPS`: title, a short body,
the tab it happens on, `targets` — CSS selectors on `data-tour="…"` attributes, the first one on
screen wins — `hints` that replace the body while something is on screen, and `done(start, now)` to
move on by itself, given counts of records / projections / forecast picks taken when the step
began) and the open step in localStorage `pocket-master:tutorial` (a reload carries on).
`TutorialGuide.vue` (in `App.vue`) runs a requestAnimationFrame loop while the tour is on: find
the target, draw a fixed ring over it — a `conic-gradient` from an animated `@property
--tour-angle`, masked to a 3px border, `pointer-events: none` so the target still takes taps — and
check `done`. A step whose tab isn't open points at that tab first. The ring is teleported to
`<body>` and placed in page coordinates (`position: absolute`), so it scrolls with the page in step
with its target. Its top / left are the target's rect minus the rect of an invisible marker at the
page's top left in the same containing block: right whatever the scroll, the pinch zoom or the
engine (with a pinch zoom, iOS Safari's rects and `position: fixed` don't line up with
`rect + scrollY`, which put the ring beside its target). The dialog sits at the bottom left, above the footer, always (the least used part of the screen;
moving it out of the ring's way made it jump about); its fold button (SquareArrowDownLeftEnter) turns it into a floating "N of M"
button with the same ring as its border (gradient `border-box` under a `padding-box` fill), which
opens it again. Started by the first-run
welcome's last step, Walk me through / Talk me through (`closeWelcome`) and Help → Tutorials (`TutorialsPanel`). Steps are defined
once and played by **tutorials** (`TUTORIALS` in `useTutorial.ts`: Welcome = welcome page + Present 101
+ Past 101 + Forecast 101 + end; each 101 alone ends with `module-end`; a tutorial with no steps is
listed as coming; Data Transfer & Backup, Syncing Devices and Past-driven Forecasts point at the
menu, Export / Import / Pair a device, the backup and sync panels, Averages and Project this). A run entry can carry its own `skip` (Past 101 asks for a first record only if there
is none). "N of M" counts the step `group`s in the running tutorial, leaving out steps passed over as it
started. Titles and one-line descriptions are under `tutorials` in tour-text.json. localStorage keeps
`{t, i}` (an older plain index reads as the welcome tour). New targets: add a `data-tour`
attribute where the element is rendered, not a class or text selector.

**Tour voice.** The tour's words are in `features/tutorial/tour-text.json`: per step (and per hint,
and "open <tab> to carry on") a `body` shown in the note and a `speech` script written to be heard,
with `|` for a deliberate pause. Each script has a recorded MP3 in `public/tour-voice/<key>.mp3`,
`<key>` = FNV-1a 64 of the voice settings + the script (`lib/voice/key.ts`, mirrored in
`scripts/tour-voice.mjs`; `voice.test.ts` checks both agree via `voice-manifest.json`). So a changed
script means a new clip, found by the app with no list to update. `scripts/tour-voice.mjs` (`npm run
voice`) records missing clips with Kokoro-82M (a `[word](/IPA/)` in a script says that word exactly so —
Kokoro reads live, project, copied wrong by default; those parts go to Kokoro as phonemes;
`--sample "text" out.mp3` records one line to listen to) (Apache-2.0; run with kokoro-js in Node, q8 model,
voice `af_heart`; its phonemizer is GPL espeak-ng, build-time only, and the audio isn't covered),
joining the `|` parts with 450 ms of silence and encoding 48 kbps mono MP3 in JS (lamejs, so no
ffmpeg), and removes clips no script uses. kokoro-js is not a dependency of the app: the script
installs it into `.voice-cache/kokoro` (git-ignored, with `--onnxruntime-node-install-cuda=skip`) and
fetches the 92 MB model with curl (Node's own fetch ignores the session proxy), only when a clip is
missing. Clips are committed; the Netlify build plugin
`netlify/plugins/tour-voice` only checks, and records any missing ones using `.voice-cache` from
Netlify's build cache, never failing the deploy. In the app, `lib/voice/voice.ts` plays clips through
one reused `<audio>` (the mode button's tap starts it, which phones require) with a mode in
localStorage `pocket-master:voice`: text / voice (voice keeps the note folded; an old stored `both` reads as voice). The ring is
part of its target: `TutorialGuide` puts the class `tour-target` on it and the ring is the target's own
`::after` (4px outside its edge, `--tour-r` = its corner radius + 4), so the browser carries it along
with every scroll, stretched overscroll, sliding sheet and zoom, and boxes that clip the target clip
the ring. A ring placed from script lagged on iPhone: iOS moves fixed panels itself while the screen
stretches. A target that clips its own content (a sheet or dialog with `overflow`) gets
`tour-target-edge` instead: its border becomes the ring (3px, a gradient border-box under its own
background, `--tour-fill`). A static target also gets `tour-target-rel` (`position: relative`). Vue
rewriting a target's `class` takes the ring off; the next frame puts it back. The blur panels are
still placed from script (fixed, in screen coordinates, around a focus inside a fixed panel). While a line plays
(`speaking`), `TutorialGuide` blurs everything but the part in focus (the step's `focus` selectors,
else the ring's target; the tab bar for "open <tab>"): four absolutely placed panels in page
coordinates (z 149, under the ring and the tour's own controls; `backdrop-filter: blur(2px)` +
15% of `--bg`, picked by eye) that take taps while drags still scroll the page. `html.tour-holding`
disables elements marked `data-tour-hold` (Save, Cancel, ✕, New record, Edit, the tabs, record
rows, Add / New): typing and ± inside the focused editor still work. When the line ends the panels
fade (0.45 s). New moving-on buttons a step points at need `data-tour-hold`. Folded, a step without `done`
shows a small Next (Start / Done) above the floating button once its line is heard (`lineHeard`). The
floating button drags up and down the left edge (pointer capture from the press; a move under 6px is a
tap) and stays where it's let go: its distance from the bottom is kept in localStorage
`pocket-master:tour-fab`.
Replacing a playing line doesn't count as finishing it (`replacing` in voice.ts). Clips are
precached (`globPatterns` includes mp3). It's the place to add a live engine (speak any text on the
device) and listening later, behind `say()`.
Explanations (each Past chart's note, the linked-amount note) sit behind `components/InfoTip.vue`, an ⓘ
button whose text takes its own line in a wrapping flex row. A linked item's type shows as a fixed
"Recurring" tag; its amount label reads "Amount each time · linked to Past".
**Record view** (v0.23.0): tapping a record in Past's table opens `RecordView` (read only:
`BalanceSheet` in a full-screen sheet, no footer; the sheet's **Edit** → `RecordModal`). `BalanceSheet` takes `editable` (shows **Edit** in its top-right corner, emits `edit`); Present uses it in place of the old Edit latest button. `BalanceSheet` (Present and
`RecordView`) ends with a **Lines** donut (each non-zero line, signed, sized by |amount|) and, if
itemized, a **Categories** donut (`recordCategories`) with the not-itemized amount under it.
**Itemizing** (v0.22.0): edited **only in the record sheet** (`RecordModal`); Present's
`BalanceSheet` is read only: an itemized line ("N items") is a button that opens to `categoryTotals`
and the gap, other lines aren't tappable. `ItemizePanel` is a
`DockPanel` draft (`draftKey: 'itemize'`): category (a `datalist` of `knownCategories`, most used
first) + `SignedMoneyInput` (sign defaults to the line's) per row, and line / itemized / not
itemized in the summary. In `RecordModal`, each row has a small button under its name: **Itemize**
(muted) or, once itemized, a preview (`itemPreview`: the 3 biggest categories, "+N more", the gap);
either opens `ItemizePanel`, and Save in the panel only changes the draft row. Editing a record
keeps its rows' `items`; `fill` for a new record drops them (each statement is its own breakdown).
Future's list marks linked items
"Recurring · linked to Past" with a `describeLink` line; `ProjectionPanel` shows their amount locked.
Future = one container (`.forecast-box`) holding the forecast picker + **Edit** / **New** / **Duplicate** / **On Present**
(icons dropped under 420px so they keep one row) and the chart (`ForecastCard` `flat`: no border of its own) →
`ForecastPanel` (name; a **Records** box and a **Projections** box, each a checklist with select-all / select-none
(`SquareCheck` / `SquareDashed`); all lines = `{ mode: 'all' }`, unticking one from there picks the rest; days ahead; Duplicate opens a new draft picking the same projections, "… copy"; stored on Create);
the forecast itself is `ForecastCard` (the name as title — not in `flat` mode on Future, under the **Forecasts** `SectionHead` and the picker —, `ForecastChart` with `legend` off — no day presets: days ahead is set in
`ForecastPanel` only — then
two folds closed by default and remembered in localStorage: **Legend**, a two-row grid flowing in columns that scrolls sideways
(`grid-auto-flow: column`, `min-width: 0` on the card so it can't widen the page), and **Notes**: the finding — reaches / dips
below zero, a red dot on the fold when it does —, the from-line and "A guide, not a promise"), shared with Present's
`ForecastPeek` (under Net equity: `presentForecast` — the forecast with `onPresent`, else "Everything", else the first A–Z, or none; with none, the records' net equity alone, no expand, and hidden with fewer than two records —
at its own `horizonDays`, as `ForecastChart` `bare` — lines only, range from the lines,
no axes / bars / legend / readout — expanding in place into `ForecastCard`; open state in localStorage
`pocket-master:present-forecast`); `ForecastChart` (on each day any projection changes the total —
day-over-day differences of `project().contributions` — one-day-wide bars that don't depend on the
projection: the day's money in summed as one green bar up from zero, its money out as one red bar down;
a slim track under the plot (`components/ScrubTrack.vue`, ticks at the stops, `touch-action: none`, pointer capture) is dragged to pick a month-end point (ticks at the points), so a finger never covers the readout (the forecast at that point; its stretch — the day after the previous point through it, inclusive — with the value before; each projection in it, dated, by `periodRows` in `lib/finance.ts`, which folds one landing more than twice into a count and total; bars outside the stretch dim; the readout sits under the track, not over the plot, in whole dollars with a list that scrolls past five and a half rows; it stays after letting go until a tap outside; a mouse can hover the plot instead; ← / → on the focused track). The forecast is a
line, starting balance included, through the end of each month and the last day (`monthEndIndexes` in
`lib/finance.ts`), with a dot at each; past records lead in. `bare` draws the same month-end line and dots); the **projection library** list (every projection; ones the forecast on screen doesn't
pick are dimmed; "In <forecasts>" under each; drag reorders the library; colours by library index, the same in every
forecast) + **Add** → `ProjectionPanel` (also **Add to forecasts**: forecast chips, several at once; Delete names the
forecasts that lose it)
(name with the type beside it; Recurring: Every · Unit · Starting, then the amount; One-time: Amount ·
Date — with type and Unit as `WheelPicker`s (ported from the bitcoin-explorer metric
panel: one row at rest, a 3D drum overlay while touched, native scroll-snap; it changes only on
the user's own gesture, so layout scrolls can't flip it);
and a pinned, collapsed readback (one line plus a "N to check" pill; tap for the rest) from
`readBack()` in `projectionText.ts`: the projection as one sentence; for a recurring one, how many
times it lands and what that adds up to, from the forecast's first day (the day after the latest
record) through its last, both counted; and a warning for a one-time date outside the forecast. A
one-time amount has no second line, so its readback doesn't open); `FutureView` passes the
draft's `project()` result in as `result`. Both panels are `DockPanel`s (mid-height, bottom, page stays
visible; set apart by a grab handle and a light dim over the page that doesn't take taps;
compact 36px footer buttons) editing drafts that drive the chart live; Save writes, Cancel discards. The header's ☰ (top left) opens `SideMenu`, a drawer from the left with collapsible
sections (start collapsed); Records holds the Import / Export tag buttons. Backup (export/import + storage health) is `BackupModal`, opened from the side menu
and from Present's backup nudge. The New record sheet (`RecordModal`) is a compact list: name · ±
toggle · amount · ✕, with a drag grip on the left (pointer events; a row swaps with its neighbour
once the gap it leaves exceeds the neighbour's still-visible height, i.e. past its midpoint; the
finger is followed at the window with `followPointer` (`lib/followPointer.ts`), not by pointer
capture on the grip, because the rows move under it — Future's library list does the same). New
records take the latest record's row order. Negative money displays as ($1.00) everywhere
(`fmtMoney`, `fmtPlain`; fields show it only when not focused). **Enter** in an amount blurs it
(`enterkeyhint="done"`), which places the value. **Unit:** `fmtMoney` and `fmtAxis` (chart
labels) put the unit from `money.ts`'s reactive `unit` (`{ symbol, after }`, default `$` before)
on a plain en-US number: one-character symbols hug the number (`€1,234.56`), longer ones get a
space (`CHF 1,234.56`), `after` puts it behind (`1,234.56 kr`). `parseMoney` strips the unit (and
`$ € £ ¥`) unless the unit could be part of a number. `lib/useUnit.ts` keeps it in localStorage
(`pocket-master:unit`, like the look), loaded from `main.ts` before mount, and lists the presets
for ☰ → Settings. A display label only: stored amounts and backups have no unit, nothing converts. The sign is a button because the iPhone decimal keypad has no minus key; typing a
leading `-` on a keyboard also flips it. An amount can be a **formula** (`=` first, e.g.
`=(1000+500)/2`): `lib/formula.ts` (`evalFormula`) is a small recursive-descent parser for numbers,
`+ − × ÷`, brackets and unary minus, nothing else (no `eval`), rounded to cents. The row's ± applies
to the result. The decimal keypad has no `=`, so while an amount is focused its ✕ slot shows **ƒ**,
which prefixes `=` (or turns a formula back into its result). iOS chooses the keyboard only when a
field gains focus, and only lets script move focus synchronously inside the tap, so the click
handler sets `inputMode` on the element directly, focuses a hidden text input (`kb-proxy`) and then
the field again, all in the same tick (a `nextTick` refocus left the number keypad up). ƒ stays
600 ms after blur because a phone tap blurs the field before the click. ƒ sits right-aligned in a
40px column, clear of the field: iOS gives a focused field a tap area wider than its box, which
swallowed taps on ƒ's left half.

## §4a — History analysis (`src/lib/analysis.ts`)

**Categories** (v0.23.0, from itemized lines): one category spans all lines (items matched
case-insensitively and added up across lines). A category **missing from a record is unknown there,
not $0**: its value runs in a straight line between the records around it; only an entered 0 is 0.
- `categorySeries(records)`: a point at each record that has the category → Timeseries (dashed, after
  the lines; `LineChart` joins the points, which draws the straight-line gaps).
- `categoryMix(records, window)`: average over the window's records, a missing one counted at its
  interpolated value (`categoryAtRecords`, by `atNum`); records before the first or after the last
  known value don't count → Averages' second donut. Rates: lines only.
- `recordCategories(record)`: one record's categories merged across lines (`categoryTotals`) and the
  not-itemized gap of its itemized lines → the balance sheet's categories donut.
- `DonutChart`: two columns, each a header row then its body: `title` ("Lines", "Categories") over
  the donut, the collapse button at the left of the legend's header (a divider runs the legend column's full height;
  the legend is as tall as the donut, scrolls; two lines per row:
  name, then amount · share). Collapsed, only the button stays (localStorage `pocket-master:donut-legend`).
- Colours: `features/tracker/chartColors.ts` (`useChartColors`): lines take `colorFor(i)`, categories
  the colours after them, the same in every chart.

Pure functions over records for the Past tab's chart card (tabs: Totals, Timeseries, Averages, Rates) (tests in `analysis.test.ts`). A line missing
from a record counts as $0 there.
- `lineSeries(records)`: each line (by `lineNames`) valued at every record → *Timeseries* (`LineChart`,
  its own legend off; toggle chips instead).
- `windowMix(records, window)`: each line's signed average over `recordsInWindow` → *Averages*
  (`DonutChart`: slices sized by |average|; its legend rows toggle lines out; the centre is the
  signed sum of the lines left in; `WindowPicker` for the window).
- `dailyCandles(records, line | LEFT_SOURCE)`: one OHLC candle per day, **by date**, from the first
  record's day to the last's. A record day closes at its last record (open = previous day's close,
  high/low include that day's records). Between record days the value moves evenly from the earlier
  day's last record to the later day's first record, so days with no record carry
  `between { from, to, perDay }`. Daily changes sum to the whole change. → *Rates*
  (`CandleChart`; record-less days drawn lighter; Rising / Falling filter hides candles without
  rescaling).
- **Reading the charts:** Totals, Timeseries and Rates (like the forecast chart) are read by dragging
  `ScrubTrack` under the plot; the box under it (`.readout-box` in `styles/vars.css`, shared) shows the
  stop. `LineChart` stops at each x a series has a point at (or `stops`) and takes a `readout` slot
  (`{ index, x, rows }`): Totals fills it with the record's balance sheet in short, Timeseries with its
  time and each line on show. `CandleChart` stops at each candle on show, with ticks only on record
  days; its box gives "Δ <line>" with = (a record day) or ≈ (between records) before the change, then "date: open → close", and the day's records or its stretch.
  Whole dollars throughout. Touch on the plot itself does nothing; a mouse hovers.
- `measurePast(records, link)`: the measure a linked projection is locked to, over `recordsInWindow`,
  of the sum of `link.lines` (`valueCents` and `dailyCandles` take a list): `average` = mean value; `rate` = Σ daily-candle changes (`close − open`) for dates in
  (first window record date, last], counting all, only rising or only falling days, ÷ the days in
  between (0 with records on one date only). `linkedAmount(item, records)` = average, or rate ×
  `periodDays(every)`, in cents. `resolveLinks(forecast, records)` returns the forecast with every
  linked amount filled in; `useTracker.projectFor`/`resolve` and `saveProjection` use it, so the
  chart, list and readback always show the current value and the stored `amount` is the last one.
Colours per line come from `colorFor(index in lineNames)`, the same in every view.

## §4 — Calculations (`src/lib/finance.ts`)

All sums in integer cents.

- **Records** (schema 3) carry `at`, a local date-time `YYYY-MM-DDTHH:MM:SS`, plus its `date` part.
  Several per day; ordered and identified by `at` (`byAt`, `upsertRecord`); all day-based math
  uses `date`. Pre-v0.7 date-only records take their savedAt local time when it's the same day,
  else noon, and their files are renamed on load (`loadFrom`). Charts place records at `atNum(at)`.
- **Records** are lists of line items `{ id, name, amount }` with a **signed** amount: positive =
  asset, negative = liability. No line kinds. A line may carry `formula?: string` (as typed, `=…`);
  `amount` is still the stored truth (its result with the row's sign), so totals, charts and
  forecasts never evaluate formulas. `normalizeRecord` keeps `formula` only if it starts with `=`.
  A line may also carry **`items?: LineItem[]`** (`{ id, category, amount, note? }`, `lib/itemize.ts`):
  its breakdown by category, signed like the line (a refund the other way). The line amount stays
  the truth; `itemsGap` = amount − Σ items is shown as "Not itemized". `normalizeItems` keeps items
  with a category and a finite amount (rounded to cents) and drops the rest; no items → no key.
  Items live in the record file, so they merge, sync and export with it, and the merge review lists
  each one (`    "· Groceries": -210.00,`).
  No schema bump: older builds just ignore the field. (Schema 1 had kinds and card share %; `normalizeRecord`
  converts those on load, cards at their share.)
- **Sheet** (shown as Total owned / Total owed / Net equity): assets = Σ positive lines; liabilities = Σ |negative lines|; left = assets − liabilities.
- **Template** (`template.json`): the rows every new record starts with, `{ id, name, negative,
  amount? }`. The New record sheet fills amounts from the latest record by row id; *Save as template*
  replaces it with the sheet's current rows. Rows can be added/removed per record; records keep their
  own copy, so template edits never change history.
- **`scheduledCents(s0, s1)`**, window (s0, s1]: signed recurring items on their clamped day (day 31 →
  last day); `inRecord` items count once at the start of each month after s0's month; signed one-time
  items on their date.
- **Projection library** (v0.25.0, `lib/library.ts`): each projection is its own file `items/<id>`
  (`{ schema: 1, order, ...item }`); a **forecast** (`ProjectionFile`, schema 5) is `{ id, name, start,
  horizonDays, itemIds[] }`, picking projections one by one (no "all"); its file is written as `schema: 4`
  with an empty `items` plus `itemIds` (`forecastFile`), so an older build reads an empty forecast and doesn't
  rewrite it; this build recognises the shape by `itemIds`. In memory `useTracker` keeps the
  forecast files and the library apart and exposes each forecast with `items` filled in
  (`resolveForecast`, library order), so `project()` and the charts are unchanged. `onPresent?: true` marks the forecast Present shows; `saveProjection`
  takes it off the others, so there's one (**On Present**, a toggle in Future's toolbar next to Duplicate: lit for the current one, which can't be switched
  off, only replaced; Duplicate drops `onPresent` from the copy) Writes: `saveItem(item,
  forecastIds?)` (+ `setMembership`), `deleteItem` (out of every forecast too), `reorderItems`.
  **Migration:** a forecast of schema ≤ 4 holds its items; loading splits them into the library once
  (`splitForecasts`: identical projections across forecasts become one, `itemKey` = everything but the id;
  ids kept unless taken), rewriting the forecast as schema 5, both with the old file's change time.
  Backups: transfer **format 4** adds `items` and writes forecasts with `itemIds`; older formats import as
  schema-4 forecasts, split on load. The merge review shows each projection on its own line
  (`"projection" "Rent": "…"`) and a forecast's `"projections picked": N`. Before v0.25.0:
- **Forecasts** (`ProjectionFile`, schema 4): `{ id, name, start, horizonDays, items[] }`. `start` is
  `{ mode: 'all' }` (net equity) or `{ mode: 'lines', names }`: the starting total is the sum of
  those lines in the latest record (`startValueCents`). Items (*projections*) are **plain amounts**:
  - `recurring`: `{ name, amount, every { n, unit: day|week|month|year }, start, end? }`
    (`occursOn`: months/years use start's day, clamped to month end; nothing after `end`, which
    `normalizeCurrentItem` keeps only if it's on or after `start`);
  - `oneTime`: `{ name, amount, date }`.
  A recurring item may carry `link?: PastLink` (`{ measure: 'average', lines, window }` or
  `{ measure: 'rate', lines, window, direction: both|rising|falling }`; `lines` are added up, '' = net
  equity; a single `line` from the first preview is read as `[line]`): its
  amount is then locked to `measurePast` and worked out again on every records change (see §4a).
  It's made once from Past ("Project this", `ProjectFromPast.vue`); the editor locks the amount and
  the type, leaving name / every / start. Nothing targets a line. Schema-4 files load through
  `normalizeCurrentItem` (keeps `link`; an unreadable link is dropped), not the legacy freeze path.
- **`project(proj, records, startIfEmpty = today)`** (never null): from (latest.date, starting total),
  or ($0, today) with no records, each day adds every projection that falls on it and tracks each
  one's running `contributions` (for the stacked bars), for `horizonDays` (≤ 1830).
- **Old projections** (schema ≤ 3: Average / Rate of change of a line over a window, start points,
  target lines, "in my records until paid", and every older shape) are read by `normalizeItem` into
  `LegacyItem`s and frozen by `freezeItems` (`src/lib/legacy.ts`, tests in `legacy.test.ts`): fixed
  amounts keep their amount; computed ones take the value they come to with the records loaded now
  (`evaluateRecurring`, unchanged); ones that come to $0 are dropped; each conversion is logged.
  `loadFrom` loads records **before** projections for this, and rewrites converted files once.
  Imports freeze against the import's own records.

## §5 — Composables

Vue reactive wrappers around data fetches. Example:

```typescript
// src/lib/useMyData.ts
export const useMyData = () => {
  const data = ref([])
  onMounted(async () => {
    data.value = await fetch(...)
  })
  return { data }
}
```

Use these in components to stay reactive without fetch boilerplate.

## §6 — Components

Organized by feature. Keep them thin — mostly templating, logic lives in `lib/` and composables.

```
src/components/
  HelpModal.vue      (provided)
  <FeatureA>.vue
  <FeatureB>.vue
```

## §7 — Build, Deploy & Conventions

**Local dev:** `npm run dev` (hot reload at http://localhost:5173)

**Build before commit:** `npm run build` (catches TS errors + template parse errors)

**Production and preview, both via Netlify** (see `netlify.toml`): `main` pushes build production; every other branch/PR gets its own Deploy Preview.

**PR build check:** `.github/workflows/ci.yml` runs `npm run build` on every PR — this is the `build` status check the branch ruleset requires. It doesn't deploy anything.

**Conventions:**
- Components: PascalCase, one per file
- Functions/vars: camelCase
- CSS: BEM or utility classes (avoid specificity wars)
- Types: keep in component file or `types/` folder

## §8 — PWA & Service Worker

`main.ts` bootstraps the Vue app, fonts and error capture; `App.vue` calls `setupPWAUpdates()`.

Service worker is generated by Vite + `vite-plugin-pwa` with `registerType: 'prompt'`; it precaches
js/css/html/svg/png/woff2 (fonts work offline), never `.json` (so `version.json` hits the network).

**Update flow (data-safe):** a new worker waits. `pwa.ts` applies it only when `isQuiet()` — no
pending writes and no open drafts (`markUnsaved`). Otherwise the header shows *Update available* and
the update goes in after the next save, or when the user taps it. `visibilitychange` → version check
+ `reg.update()` (iOS freezes timers in the background). `reloadLatest()` flushes the store first and
only ever clears the service worker + Cache Storage — never OPFS, IndexedDB or localStorage.
`applyUpdate()` calls `updateServiceWorker(true)`, which reloads only on the new worker's
`controlling` event; installed iOS apps often never fire it. So after ~4.5 s still on the page it
falls back to `reloadLatest()`, and its "applying" flag is always released. The header/footer button
tries a waiting worker first (`applyUpdate`), then the version check (`useVersionCheck`, 6 s timeout),
then the forced reload.

**Home Screen install:** manifest has real name/colours, `start_url`/`scope` `/`, 192/512 icons plus a
180×180 opaque `apple-touch-icon.png`; `index.html` has the `apple-mobile-web-app-*` meta tags.
Safe-area insets pad the shell, tab bar, modal header/footer and draft bars.

**Tab or app, and installing** (`lib/install.ts`, the one place that knows browsers differ):
- `isAppWindow()` / reactive `inApp`: iOS's `navigator.standalone`, else a tab whenever
  `display-mode: browser` matches (it wins: an Edge tab also reported an app mode), else the app if
  any app mode matches (standalone, minimal-ui, window-controls-overlay). Not `fullscreen`: a
  browser window in full screen reports it for an ordinary tab (seen in Edge on a Mac).
  `windowReport()` logs what the browser said once at start-up (View logs), for when App / Tab
  looks wrong on a device.
  `health.installed` is this (`store.isStandalone` = `isAppWindow`).
- `browserInfo()`: family (`ios` for any browser on iPhone / iPad, `mac-safari`, `chromium`,
  `firefox`, `other`), a display name, and `separateData`: true where the installed app keeps its
  own files apart from the tab's (iOS, Mac Safari's Add to Dock); Chromium's tab and app share them.
- `installMethod`: `prompt` (Chromium's `beforeinstallprompt` offer, caught at import time since it
  fires once, early, before the banner mounts), else `ios-share`, `mac-dock`, `chromium-menu`
  (address-bar icon / menu, or "Open in app" when already installed) or `none` (Firefox on a
  computer). `runInstall()` shows the dialog or returns `'steps'`.
- **☰ → App → Install app** shows whenever `!inApp`; with no dialog it sets `showSteps`, which opens
  the banner with this browser's steps.
- **Install banner** (`InstallHint.vue`) whenever `!inApp`: one thin line ("Data in a browser tab can be
  erased", or "Records in this tab can be erased" when it can't be dismissed) that opens on a tap to
  `InstallBody` (what installing means here, Install or this browser's steps; also the welcome's
  Install step). Shared data (Chromium): a
  suggestion with Install / Not now (hidden for the visit). Separate data: says the app keeps its own
  files; with records already in the tab it can't be dismissed and says to Export, then Import in
  the app. Persistent doesn't affect it.
- **Checked on devices (v0.19.1), re-check after changing any of this:** Edge and Chrome on a Mac,
  each as a tab and as the installed app, each windowed and full screen (tab → Tab, app → App);
  Safari on a Mac, as a tab and added to the Dock (File → Add to Dock); Safari and Chrome on
  iPhone, each as a tab and added to the Home Screen.

## §9 — Glossary

- **SPA** — Single-Page App (no server-side rendering, runs entirely in the browser)
- **PWA** — Progressive Web App (works offline, installable like a native app)
- **Service Worker** — Background script that handles caching and network requests
- **Deploy Preview** — Netlify's term for a per-branch temporary deploy
- **Build ID** — Git commit SHA, shown in footer for debugging
- **Reload latest** — Force-refresh service worker cache and reload the page

---

**When you change architecture or add a major feature, update the relevant section above + the diagram.**
