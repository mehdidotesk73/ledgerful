# Experience — Lessons & History

Record what you learn as you build: patterns that work, ideas that didn't pan out, and a version history of major changes.

## What Didn't Work (Gotchas & Dead Ends)

### `navigator.storage.estimate().usage` Is Not Your Data Size

On iOS Safari it reported 101.8 MB for ~3 KB of records (it counts the whole site: offline caches,
padding, rounding), and it grew with each preview deploy. Show the app's own measure of its files
instead; `quota` is fine as a rough "space allowed".

### Mobile-First Design Constraints

Touch targets need to be at least 44×44px. Avoid hover-only interactions — users on mobile have no hover. Rethink interactions like "expand on hover" as "toggle on tap" or always-expanded. Test regularly on actual mobile devices, not just the browser's responsive mode.

### Service-Worker Caching & Stale Builds

A PWA caches aggressively to work offline. If a user opens your app, then you deploy a new version, the old bundle may keep serving until they:
- Manually tap "Reload latest" (we surface this in the footer)
- Force-refresh (Cmd+Shift+R on Mac, Ctrl+Shift+R on Windows)
- Open in a private/incognito tab
- Wait for the service worker to auto-update (can take hours)

Always surface a visual "update ready" affordance so users know to reload. See `App.vue` for the implementation.

Two things learned the hard way, both built into the scaffold (`docs/system-design.md` §2):

- **You can't tell current from stale without a published version to compare against.** Service-worker
  state doesn't answer "is a newer build live?". The build emits `version.json`, and the app polls it
  and compares with its own baked-in id. If the footer ever reads `build dev` on a deployed site, the
  build id isn't resolving — Netlify provides `COMMIT_REF`; nothing sets `VITE_BUILD_ID` by default.
- **On iOS, a polite service-worker update plus `location.reload()` often replays the old bundle** —
  the old worker keeps control and serves the precached `index.html`. Installed PWAs also stay alive
  long enough to miss deploys without a periodic `reg.update()`. The manual "Reload latest"
  therefore unregisters the worker and clears caches before reloading, and only does so after
  `version.json` confirms something newer is live.

### ECharts Gotchas (if using charts)

On a **category x-axis**, `visualMap` (color ranges) and per-segment `lineStyle` colors do **not** bind as expected. If you need per-point coloring on a category axis, use a series with per-point `itemStyle` instead. Register new chart types explicitly with `echarts.use([LineChart, ...])` — ECharts doesn't auto-register components.

### Pure Logic vs. Components

Logic lives in `src/lib/` as plain functions over already-fetched arrays. They recompute instantly with no API refetch. Keep components thin — they should mostly render. This separation makes logic testable and reusable without rebuild cycles.

### Don't Hand-Write a Static `public/manifest.json`

`vite-plugin-pwa` generates `manifest.webmanifest` and injects its own `<link rel="manifest">`. A second static `public/manifest.json` linked from `index.html` produces two competing manifest links in the built HTML, and the static one wins in some browsers — pointing at icons the build never processed. Define the manifest once, in the `VitePWA({ manifest: ... })` block.

### Database Support Is for Live Apps, Not "Stateful" Apps

Recorded as posed. The examples carry the distinction better than any taxonomy built on top of them would:

> I think the database support is for live apps not stateful apps. Depends on what defines a state. But there can be an app that accesses a database to create some sort of coherencey between different running instances of the app. Another form of state is an app that links to a resource and loads into app states for example an accounting app that sets up connection to a text file on web or a csv local file that it has read and write access to, and allow reading the state, modifying the state and saving the state. The latter is a lower level of statefulness. And another level is like a flappy bird app game that does not keep highscores or anything. The app runs, you click play, you play the game, when you die your score is displayed and button for play again. No external state at all just an endless loop of internal states.
>
> Different forms of state might need different infrastructure.

### Realtime Statefulness — a Variation With No Stored State

A further form, alongside the ones above: **state that is live between running instances and stored nowhere.** Four players in a game, a shared cursor, a live drawing surface. Separate copies must agree — but the agreement is only about *now*, and a value that's 200ms old is worthless rather than merely stale.

That is not what a database is for, and Supabase serves it with a different primitive. `postgres_changes` (what a shared shopping list uses) is a real row write replicated off the WAL and then fanned out — correct when the data must persist, far too heavy when it must not. **Broadcast** is plain pub/sub over the same WebSocket and never touches Postgres.

How the connection actually works, since the obvious guesses are both wrong — instances neither share a socket nor join one that a host opens:

- Every client opens **its own** WebSocket to the Realtime server and subscribes to a **topic name**. The server relays between whoever named the same string. It's rendezvous by string, like a chat room name.
- **Nobody creates or owns a channel.** The first subscriber doesn't set it up; the last to leave doesn't tear it down. If the app needs an authoritative host, that's an election the app runs — the transport has no such concept.
- **One socket per client, multiplexed.** Several `.channel()` calls share it.
- **Nothing is stored, and there is no replay.** A message sent before you subscribed is gone, so a late joiner arrives blind and must be handed a snapshot explicitly.
- **Traffic always goes to the region and back.** Two devices on the same wifi still round-trip to Supabase. That's the latency floor; WebRTC is the only way under it.
- The **channel name is the entire access control** on a public channel — so a random room code, for the same reason list ids are random.
- **Presence** rides the same channel and gives the roster (join/leave) without building it.

### Netlify Doesn't Rebuild When You Change an Environment Variable

The database worked on branch previews, then didn't, and a fresh rebuild fixed it with no code change and no config change. The variables had been set on all scopes from the start, so the configuration screen gave no hint anything was wrong.

The root cause was never pinned down, and it's recorded here as an open case rather than a solved one. The leading candidate is build-time staleness: **Vite inlines `VITE_*` into the bundle at build time**, and **Netlify does not trigger a deploy when an environment variable is edited** — so a build can predate its own configuration and serve `undefined` while the dashboard shows everything set correctly. That fits "a rebuild fixed it" without any code change. The service worker serving a stale bundle fits too, and the two aren't exclusive.

The useful part isn't the diagnosis. It's that **a rebuild is cheap and rules out a whole class of cause**, so it's worth trying early rather than after reading the code. And that when a value is compiled in rather than read at runtime, every configuration screen can look correct while the served artifact disagrees — the tell is the deploy's timestamp, not the value.

Worth noting the graceful `supabase = url && key ? createClient(...) : null` guard makes this harder to see. It's the right pattern — it keeps the required `build` check green in CI, where no variables are set — but it converts the failure into a feature that silently does nothing. Pairing it with `logDebug('Supabase not configured — sharing disabled', 'warn')` is what would have turned "sharing is broken" into a log line naming the cause, which is also how we'd know which candidate above was right.

### `using (true)` Is Not "Anyone With the Link"

A Supabase walkthrough that otherwise went well described its RLS policies as making rows "readable/writable by anyone with a list's id — that's what link-only sharing means at the database level," and compared it to a Google Docs anyone-with-the-link share. The SQL was `create policy ... for all using (true)`, and that claim is wrong in a way worth keeping.

`using (true)` grants the anon role **the entire table**. The client can `select *` and enumerate every row; it never has to know an id. Both values needed to do it — project URL and publishable key — are readable in the shipped JavaScript bundle, because that is what those values are for. The unguessable `gen_random_uuid()` stops someone *guessing* a link; it does nothing once they can just list the table. Google Docs actually enforces link-sharing server-side, so the analogy claims a property the database does not have.

It's usually an acceptable trade-off — a shopping list between two people does not need more — and the fix is not always harder SQL. The fix is describing it accurately: *"keeps it away from anyone who wasn't sent the link, and off search engines; not private in a bank-account sense."* Real link-only enforcement needs table access revoked and `security definer` functions taking the id as an argument, which is a bigger piece of work and should be scoped as one.

Same family as the disabled ruleset and the blank Netlify project name: **a setup that looks configured and enforces less than it appears to.** The difference here is that the gap lands in what Claude *tells* the user, not in what they clicked — which makes it harder to catch, since nothing ever fails.

### A Multi-Select Gate Without a Recommendation Is a Quiz the User Can't Pass

The pre-merge doc gate listed its four surfaces neutrally and asked which to update. But the user is non-technical and did not read the diff — they have no basis for judging whether a branch touched "architecture" or made a help page wrong. Asking anyway pushes a decision onto the person least equipped to make it, and the rational responses are to tick everything or tick nothing, neither of which is a judgement.

Claude is the only participant who knows what changed, so the recommendation has to be worked out *before* the question is posed and carried in the options themselves: recommended ones first with **(Recommended)**, and each description naming the specific thing in *this* branch that triggers it. "The Browse page got a category filter, so its help page now describes the old behaviour" is a fact they can accept or reject. "If UI changed, update the help doc" is homework.

**The failure mode to avoid is recommending all four defensively.** If everything is always recommended the recommendation carries no information, and it's the neutral list again with more words. Actively clearing a surface — "nothing here changed the architecture" — is worth as much as flagging one.

Generalizes past this gate: whenever a question is posed to someone who can't see what you can see, the options have to carry your reading of the situation, not just the choices. The user still decides; they just shouldn't have to reconstruct the evidence first.

### A Log Panel Nobody Writes To Is Just an Empty Box

The scaffold shipped the *display* half of on-device debugging — a reactive buffer, a log panel, a **Copy log** button, an error-count dot — and none of the *capture* half. `main.ts` was three lines with no `errorHandler`, no `window.error` listener, no `unhandledrejection` handler. The only entries that ever appeared were ones someone had hand-written a `logDebug()` call for, which means the panel could only report failures that had already been anticipated. The user opens it after a button misbehaves and reads "No log entries yet."

**The case that matters is not the white screen — it's the button that does nothing.** And that one has a specific trap: **Vue catches throws inside event handlers itself.** A handler that throws never reaches `window.onerror`; Vue routes it to `app.config.errorHandler`, and if that's unset the error is logged to a console the phone user cannot open. So the single most common user-visible failure was the one path a naive `window.onerror` would have missed.

Four sources are needed, and each catches something the others don't: `app.config.errorHandler` (handlers, hooks, watchers), patched `console.error`/`warn` (library output, Vue's own warnings), `window.error` **in the capture phase** (plain script errors, plus failed image/script/stylesheet loads, which don't bubble), and `unhandledrejection` (the un-awaited `fetch` in an async handler). Patching the console needs care: bind the native methods *before* patching and have `logDebug` use those, or writing to the panel re-enters the patch and records itself.

Two things that only matter because the user is non-technical: **repeated identical errors collapse to `×N`**, since a handler that throws on every tap would otherwise flush the one useful message out of a 100-entry buffer with copies of itself; and **`copyLog` has an `execCommand` fallback**, because `navigator.clipboard` needs a secure context and this is the only channel from the phone back to Claude — a silent failure there loses the entire bug report.

Verified with Playwright against the built app rather than argued from the code: a throwing handler, a `console.error`, a rejected promise, a 404 image and five repeats all land in the panel, the footer badge turns red with the count, and **Copy log** sits inside the opened window. Worth doing because all four handlers were unverifiable by reading, and the sandbox can drive a real browser.

### Mobile Autocapitalization Silently Breaks Exact-Match Identifiers

Told to add a required status check named `build`, a user on iOS typed it into GitHub's search box and got `Build` — the keyboard capitalized the first letter, as mobile keyboards do by default in text fields. GitHub duly offered **+ Add Build · Any source**.

Adding that would have been a full lockout. Check names match literally, so a rule requiring `Build` waits forever on a check reporting as `build`; combined with an empty bypass list, every PR the user ever opened would be unmergeable — on a ruleset that reads as correctly configured, Active, with all the right boxes ticked. Exactly the failure **Required approvals: 0** was chosen to prevent, arriving through a completely different door.

Two things follow:

**This audience types on phones, so any instruction to enter an identifier needs its casing stated.** "Type `build`" is insufficient; "type `build`, all lowercase — your phone will try to capitalize it" is the instruction. Applies to anything matched literally: check names, branch patterns, project names.

**Better still, don't have them type it at all.** Both of the above are mitigations for an input step that turned out to be avoidable — see the entry below on triggering CI early, which makes `build` a listed option the user selects instead of an identifier they transcribe. Casing guidance and readbacks remain as the fallback, but the durable fix was removing the keystroke, not perfecting the instruction around it.

**And where a readback is still needed, it matters more than the instruction.** The user can follow "type `build`" perfectly and still end up with `Build`, because the corruption happens after they act, not during. That's what makes it different from a misread instruction — no amount of clarity in the telling prevents it. The only reliable catch is asking what's actually in the field before they commit, which is the same reason the confirmation gates restate the expected result rather than just asking "done?".

### Don't Schedule a Check-In for a Two-Minute Deploy

Waiting on a deploy (this happened with the GitHub Pages build the template used to have) by scheduling a background check-in produced the worst available shape: the turn ended on "I'll check back in a couple of minutes", the conversation stalled, and the user — sitting right there — got bored and checked manually. The deploy had already succeeded. The automation added latency and dead air to something that takes ninety seconds.

Poll it in-turn instead, or hand the check to the user as an ordinary confirmation gate ("takes about two minutes, tell me when the run goes green"). Both beat a promise that parks the conversation. Background scheduling earns its place on long or unattended waits; during an interactive setup the user is a faster and more reliable signal than a timer. Still applies to Netlify's own builds now that they're the only deploy pipeline.

### Netlify Site Names Are a Global Namespace

Every Netlify site lives under `*.netlify.app`, one pool shared across the platform, so plain names like `grocery-assistant` are long gone. Propose a distinguished name (username, initials, an extra word), keep alternates in reserve, and warn the user it may be taken — then a rejection is a ten-second retry instead of a failure.

The subtler failure is **doc rot**: the name is chosen at intake and committed into the scaffold (README URLs, the deploy-preview pattern in the project's `CLAUDE.md`), but isn't tested against reality until Netlify setup several steps later. If it changes there and the docs aren't updated, the project's documentation points at a stranger's live site — a wrong link, not a broken one, so nothing surfaces it. Any value committed before external validation needs a write-back once the real value is known.

### A Guided Step Needs a Link and a Value for Every Required Field

The branch-protection step told the user "Go to your repo on GitHub → Settings → Rules → Rulesets" and then listed seven instructions that never supplied a **Ruleset Name** — a field GitHub requires and leaves blank. Two failures in one message, and both had already been fixed once, elsewhere:

**A navigation path is not a link.** Four hops through a settings menu someone has never opened, on a phone, is work the message could have done for them. Deep links exist: `https://github.com/<owner>/<repo>/settings/rules`. Give the URL and keep the click-path as a one-line fallback for when it doesn't resolve.

**Every field the form requires needs a value in the message.** This is the same bug as Netlify's blank Project name, one page later. The instruction covered what to tick and what to leave alone, and simply had nothing to say about the field at the top — so the user stops, mid-step, holding a decision the instructions implied wouldn't come up. If the value genuinely doesn't matter, that's still a reason to supply one (`protect main`) rather than to omit it; "any name works" is a thing to know, not a thing to have to invent.

The general form: **walk the actual form, field by field, and check the message accounts for each one** — including the ones that don't matter. Steps get written from the interesting parts (which rules, which checks) and the boring required field at the top is what gets dropped.

**Follow-up: the link then shipped in backticks and rendered as dead text.** Code formatting suppresses auto-linking, so `https://github.com/.../settings/rules` arrived as a string the user couldn't tap — leaving them to select and copy a long URL on a phone, which is worse than the four-hop click-path the link was supposed to replace. The habit comes from treating every literal the same way; URLs are the exception. Backticks are for values the user **types** (names, branches, check names, where exact characters matter and a link would be wrong). URLs are for **tapping** and go bare in running text. Worth noticing that `ship-feature`'s three hand-off links were already bare and had been working the whole time — the inconsistency is what hid the bug.

### `npm ci` Needs a Committed Lockfile

The CI workflow runs `npm ci`, which fails outright ("can only install packages when your package.json and package-lock.json are in sync") if `package-lock.json` isn't committed. It's tempting to gitignore lockfiles; don't. Commit it whenever dependencies change.

### `declaration: true` in an App's tsconfig

Emitting declarations for an *app* makes `vue-tsc` demand exported names for every type used in a component's public surface — a `defineProps` interface that isn't exported fails with `TS4082: Default export of the module has or is using private name 'Props'`. Declarations matter for libraries, not apps. Dropping `declaration`/`declarationMap` is the fix, not exporting every internal interface.

### Ambient Types for Build-Time Constants

`__BUILD_ID__` and `__BUILD_TIME__` are injected by Vite's `define`, and `virtual:pwa-register` only exists at build time. TypeScript knows about none of them without an `src/env.d.ts` declaring the constants and referencing `vite/client` and `vite-plugin-pwa/client`. Without it the build fails with `TS2304: Cannot find name '__BUILD_ID__'`.

### Every projection is a change, never a level
On-device testing showed "Average of Capital One, every 30 days, changes Discover" being read as
"Discover will sit around Capital One's typical balance". The engine adds it each time, so Discover
grew by $1,250 a month forever. Every projection is a *change*. A balance that sits at a level (a card
paid off monthly) needs spending plus a payoff, not a different meaning for Average. The fix was to say
what a setup does (the readback sentence, "It keeps adding …") rather than add modes. The point-to-point
line (v0.9.4) made it worse: it spread a lump months away into a gentle slope from today. Every
projection is a sudden change on its day, so the line is drawn as steps.

### Past chart: designs tried before the dots
Sketched on the phone with mock data and dropped: up/down bars (owned above $0, owed below), a shaded
gap between owned and net, owed stacked on top of owned (its top edge, owned + owed, means nothing),
per-account stacked areas, owned and net as lines with owed as a bar between them, and a candlestick
(it shows one series only, so the owned/owed relation is lost; kept as an idea for a monthly view).
Kept: net equity as the one line, owned and owed as dots. Three full lines read as clutter.

### `updateServiceWorker(true)` can hang forever in an installed iOS app
It reloads only when the new worker fires `controlling`, which installed iOS apps (and pages with no
controlling worker) often never do. `applyUpdate()` set an "applying" flag first and never released it,
so after one silent automatic attempt every tap on *Update ready — Reload* returned early: the button
did nothing. Reproduced with two local builds and a draft open. Fix: race the call against a timeout,
fall back to the forced reload (`reloadLatest()`), and release the flag in `finally`.

### A scroll-snap picker can pick by itself
The first `WheelPicker` chose whatever sat under its lens when a scroll settled, including scrolls
the browser made while the dock panel slid in. On the phone that flipped a Rate projection to
another mode as the editor opened, which reset its line and repeat ("Every month on the 1st, add
Checking…" on a Discover pace). Now a settled scroll changes the value only within 1.5 s of the
user's own touch, pointer or wheel; otherwise it re-centres on the current value.

### Computed projections were too hard to reason about
v0.8–v0.12 let a projection be the average or rate of change of a record line, over a window, from
an optional start point, aimed at a line, with a readback and warnings to explain it. On the phone
each new option needed another explanation, and real mistakes kept slipping through (a rate across
whole card cycles flipping a card positive; an average added daily). What worked: show history
plainly in Past (timeseries, averages, daily rate candles) and let the user type the amounts they
expect. The old maths lives on in `legacy.ts` only to convert old files at the same values.
PR #9, "Balance sheet on [date]" (each line's forecast on a chosen day, End of month by default),
was closed unmerged for the same reason: it needed every projection tied to a line, and its
month-end card balances kept building with no payoff, so they didn't match how the user reads a
month. With plain amounts, the forecast total on any day is on the Future chart.

- **Pointer capture doesn't survive moving the element (Safari).** Drag-to-reorder captured the
  pointer on the grip and listened there. Each swap moves rows in the DOM, and on iPhone a drag up
  and down without lifting sometimes froze mid-air: the grip stopped getting the finger's events
  (Chromium keeps capture through the move, so it never showed here). Now the drag listens at the
  window (`followPointer`), filtered by pointer id, and ends on up, cancel, blur or the page hiding.

- **A GitHub Actions / webhooks incident looked like a broken PR (2026-12-02).** After one good run,
  pushes and two reopens of PR #38 started no `build` check, a re-run sat in "Queued" (cancel: "has
  not yet queued"), Netlify's preview stayed on the old commit and the PR list showed 0 open. A run
  started by hand passed but didn't count for the required check, and a fresh branch and PR (#39) was
  stuck the same way. Nothing in the repo was wrong: githubstatus.com showed Actions in major outage
  and webhooks / pull requests degraded. Check there first (see CLAUDE.md, Deploys).

## Patterns Worth Reusing

- **Signaling through a polled mailbox needs offers that can be retired.** A note outlives the
  connection attempt behind it; an answerer that picks "the newest offer" will keep answering dead
  ones in lockstep with the offerer's retry timer. Track answered ids, require freshness by the
  server's clock, and have the offerer post `taken` / `closed`. Log every step: the device logs were
  what showed the loop.

- **Things the app creates by itself get the oldest change time.** With newest-wins merging, a default
  written "now" on a fresh device beats real data written earlier elsewhere. Stamp defaults with the
  epoch so any real edit wins.
- **Test WebRTC sync with two Playwright browser contexts** (separate storage), the signaling endpoint
  routed to an in-test store (`context.route`), and Chromium's
  `--disable-features=WebRtcHideLocalIpsWithMdns` so host candidates connect without STUN.

- **Tab vs app: `display-mode: browser` means tab, and it wins** (plus iOS `navigator.standalone`
  first). Otherwise standalone, minimal-ui or window-controls-overlay means app. **Never
  `fullscreen`:** a full-screen browser window reports it for an ordinary tab (Edge on a Mac
  showed only `fullscreen`). Log what `matchMedia` says once at start-up; that log found it.
  Checking only `standalone` misses app windows that report `minimal-ui` or
  `window-controls-overlay`. And `persisted()` says nothing about tab vs app: Chrome grants it to
  busy tabs too, and closing a tab never deletes a site's storage.
- **A fixed footer with `overflow: auto` clips its own pop-ups.** Keep the scroll on the inner
  panel that needs it, so tooltips can open above the footer.

- **Catch `beforeinstallprompt` at startup, not in a component.** It fires once, early, and isn't
  replayed. A component that mounts after async work (here, loading the store) misses it, while
  Chrome still shows its own Install chip in the address bar. Keep the event in a module imported
  by `main.ts`, and let any button read it.

### Two-Party Link Apps: the URL Fragment as Credential, and the Join Race

Two people share one thing via a link, with no accounts — a chat, a 1:1 handoff, an approval between
two roles. Two pieces here are worth reusing **whether or not anything is encrypted**, which is why
they sit outside the encryption pattern below.

**The URL fragment is a credential store you already have.** Everything after `#` is never sent in
an HTTP request — not to the host, not to the database, not in a `Referer` header, not into server
access logs. So `#/chat/<id>/<role>/<packedKey>` hands someone a real secret with no login, no
password, and nothing server-side to store. Pack it by exporting the key as JWK →
`JSON.stringify` → base64 → URL-safe alphabet (`+/` → `-_`, strip `=`).

That's a complete answer to *"how do we give someone a real credential without building a login
system"*, and it's the most transferable idea here. What it is **not** is secret from everything:

- **Any JavaScript on the page can read `location.hash`.** Add an analytics snippet, a chat widget,
  any third-party tag, and it can exfiltrate every user's private key. This is the failure that
  matters most, because it arrives later, innocently, in an unrelated PR.
- It lands in **browser history**, which may sync across a user's devices.
- It's **on screen** — in screenshots, screen shares, and over a shoulder.
- **The link is the account.** Whoever holds it *is* that party, and losing it loses everything with
  no reset. Say that to the user in those words.

**Guard the join with a conditional update, not a plain one.** When the second person to open an
invite claims a role, do it as:

```sql
update sessions set joiner_public_key = $1
where id = $2 and joiner_public_key is null
```

Then **check the affected row count** rather than trusting that the update "succeeded" — zero rows
means somebody else got there first, and the app should say so instead of silently continuing as a
participant it isn't. Without this, a third visitor to a shared link quietly overwrites the real
joiner and takes over the session.

Be honest about its reach: with a permissive `using (true)` policy this stops the *accidental*
second joiner, which is the realistic case. It does not stop someone determined, who can issue the
same update themselves. It's cheap, it fixes the failure that actually happens, and it isn't
authentication.

### End-to-End Encryption Over a Database You Don't Trust

For a messaging app, or anything where the rows live in a database but their contents shouldn't be readable by whoever can read the database. The server stores ciphertext and public keys; it never sees plaintext or any private key.

**Key agreement is Diffie–Hellman (ECDH).** Each side has a keypair and publishes only the public half. The trick is that combining *your private key with their public key* produces the same value as combining *their private key with your public key* — so both ends arrive at one shared secret that never crosses the wire. On elliptic curves the combining step is scalar multiplication, not hashing. Hashing comes one step later: run the raw shared secret through HKDF to get the actual symmetric key.

Then AES-GCM with that key, **a fresh random IV per message**. Reusing an IV under the same key breaks GCM badly — it's the one implementation mistake that turns this from real encryption into none.

The browser does all of it natively; no library:

```ts
// once per identity — publish publicKey, keep privateKey off the server
const kp = await crypto.subtle.generateKey(
  { name: 'ECDH', namedCurve: 'P-256' }, true, ['deriveKey'])

// per conversation — both sides compute the identical key
const key = await crypto.subtle.deriveKey(
  { name: 'ECDH', public: theirPublicKey }, myPrivateKey,
  { name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt'])

// per message
const iv = crypto.getRandomValues(new Uint8Array(12))
const ciphertext = await crypto.subtle.encrypt(
  { name: 'AES-GCM', iv }, key, new TextEncoder().encode(text))
```

**Storage shape: pairwise, not user-keyed.** Built for real, this wants no `profiles`/`users` table
at all — there is no identity beyond "the two people in this row", so the role is an enum and the
public keys are slots on the shared row:

```sql
create table sessions (
  id uuid primary key default gen_random_uuid(),
  starter_public_key text not null,
  joiner_public_key  text,            -- null until the second party arrives
  created_at timestamptz not null default now()
);

create table messages (
  id uuid primary key default gen_random_uuid(),
  session_id uuid not null references sessions(id) on delete cascade,
  sender text not null check (sender in ('starter', 'joiner')),
  ciphertext text not null,
  iv text not null,
  created_at timestamptz not null default now()
);
```

The IV is stored beside the ciphertext and is not secret. `sender` as a role check rather than a
foreign key is the part that generalizes to any small fixed-N arrangement.

**Two realtime subscriptions, not one:** an UPDATE on the session row, so "waiting for the other
person" becomes a live transition rather than a poll, and a session-filtered INSERT on messages.
Letting your own sends round-trip through that same INSERT subscription instead of rendering
optimistically avoids a duplicate-render race, and the added latency isn't noticeable.

**Key custody, when the user holds it.** Simplest workable version: the user enters a passphrase at the start of a session, and it never leaves memory. Two ways to get from a passphrase to a keypair — wrapping is the one to prefer:

- **Wrap** (recommended): generate a random keypair once, encrypt the private key under a PBKDF2/Argon2-derived AES key, store that wrapped blob in the DB. The passphrase unwraps it. Safe to store because it's useless without the passphrase, and it works on any device.
- **Derive deterministically**: turn the passphrase directly into the private scalar. No blob to store, but importing a raw scalar as a P-256 key via JWK is fiddly and easy to get subtly wrong.

Either way the passphrase is the whole system: **lose it and every past message is permanently unreadable.** There is no reset. Say that to the user in those words before they pick one.

**Be precise about what this protects, and what it doesn't.** Same discipline as not calling `using (true)` "link-only":

- **The server can still MITM you** if it's the one telling you the recipient's public key — it can substitute its own and read everything. Closing that needs an out-of-band fingerprint check, which is what Signal's "safety numbers" are.
- **No forward secrecy** with static keypairs: one compromised private key decrypts every message ever sent. Rotating per message (Double Ratchet) is a much larger build.
- **Metadata stays plaintext.** Who talked to whom, when, and how often are ordinary readable columns. Encryption hides content, not the social graph.
- **Group chat breaks the pairwise model.** Encrypt the message once under a random key, then wrap that key separately for each recipient.

One good side effect, worth stating the right way round: `using (true)` still means anyone with the URL and publishable key can list the whole table — **the encryption is what makes that normally-too-permissive default acceptable here**, since what they enumerate is ciphertext. It is not that the policy became safe.

### Chained-Scenario E2E Tests for Step-Triggered State Machines

For an app whose state changes only in response to an explicit user action — no scheduler, no NPC loop, no second user acting concurrently. Within that, some behaviour only appears across a *sequence* of dependent steps: create a thing, act on it as a second actor, respond as the first, then check both sides. Unit tests can't reach it — it needs a real trigger, a real round trip, and real settled state before the next step is even valid. A single "does the feature work" E2E test misses it too, because the bug lives in the interaction between steps. In practice this caught a UI bug that only appeared on the *second* modal opened in a sequence, which no single-step test or manual happy path had surfaced.

**Test against the live backend, when the access model makes that safe.** If RLS is `using (true)` everywhere, a test-created row is no more exposed than any row already there, and testing the real thing catches what a mock cannot: actual query shapes, actual constraint violations, actual realtime propagation delay. Simulate separate devices with separate browser contexts (`browser.newContext()`) — anything kept in `localStorage` is shared inside one context and isolated across them, which is the guarantee two real phones would give you.

**Clean up by manifest, not by tagging.** When primary keys are generated UUIDs and lookup columns are hashed rather than plain, there is nothing free to prefix with a "test data" marker without changing the schema. Instead have the harness track what it creates, using the identifier it already holds, and at teardown re-derive the same lookup the app uses and delete directly:

```ts
export interface TestManifest {
  track(identity: GeneratedIdentity): void
}

async function cleanupIdentity(identity: GeneratedIdentity): Promise<void> {
  const lookupTag = deriveLookupTag(identity) // the app's own derivation — import it, don't copy it
  await supabase.from('main_table').delete().eq('owner_tag', lookupTag)
  await supabase.from('accounts_table').delete().eq('public_key', identity.publicKey)
}
```

**Chain steps on positive, waitable signals — never a fixed sleep.** Each step fires only once there's proof the previous one propagated: a value changing, an element appearing, a count moving. When the thing you care about has no signal of its own — "the fetch that would have populated an empty list finished" produces no marker when the list stays empty — wait on an *adjacent* signal known to complete alongside it, then assert the silent thing.

**Poll and read as one operation when a value passes through an intermediate state.** If a field shows "Generating…" on its way to a real value, checking "did it change?" and then reading it separately can land the read inside the placeholder window — the placeholder satisfies "changed" without being the answer. Re-read inside the assertion on every attempt so only a settled value passes:

```ts
let value = ''
await expect(async () => {
  value = await input.inputValue()
  expect(value).not.toBe(previousValue)
  expect(value).not.toBe('Generating…')
}).toPass({ timeout: NETWORK_TIMEOUT })
```

**Read the app's own debug log from the test.** The on-screen error capture built for phones with no console is a far better CI diagnostic than an assertion message: it holds the real thrown exception rather than "the click had no visible effect". Dumping it into the thrown error turns a silent timeout into a stack trace without a repro machine.

**What it does not do:**

- **It does not handle live background processes.** NPCs ticking, a scheduled job, another real user acting at the same time — there may be no stable settled state to wait for. That needs seeded randomness, a controllable clock, or a fake behind the nondeterministic part.
- **Live-database testing is only safe under the access-control condition above.** Against a backend with real per-user isolation, a cleanup bug or a mid-suite crash leaves residue exposed to real users.
- **It does not replace unit tests of pure logic.** It's for what unit tests structurally cannot reach, and it's far slower per assertion.
- **Manifest cleanup has no built-in proof it deleted anything.**

Two additions from reviewing it here, beyond what the originating project reported:

- **Exposure and pollution are different risks.** "No more exposed than any other row" is true, and separate from the fact that test rows are *live data*: if the app lists rows rather than fetching by id, test sessions appear in real users' UI. Check whether any screen enumerates before pointing a suite at production.
- **Fix cleanup drift by importing, not by verifying.** The stated gap — the harness's copy of the app's derivation silently going out of sync — can't be closed by re-querying after delete, since the check would use the same stale derivation and report success. **Import the derivation from the app's own source.** If it genuinely can't be imported, pin the two together with a unit test asserting both produce the same output for a fixed input; that fails loudly on the next change instead of orphaning rows in silence.

### `registerType: 'autoUpdate'` Reloads Mid-Edit

With `autoUpdate`, vite-plugin-pwa's register code reloads the page itself as soon as a new worker
takes control — the template's `watch(needRefresh)` never even fires. For an app holding unsaved
drafts or in-flight writes that's data loss. Use `registerType: 'prompt'` and call
`updateServiceWorker(true)` yourself once the app is quiet (see `src/pwa.ts`).

### OPFS Has No Portable Atomic Rename

"Write a new index, then swap" can't rely on `FileSystemHandle.move()` across Safari versions.
Versioning the index by filename (`index.<seq>.json`, highest readable wins) gives the same crash
safety with only create/write/delete.

### The iPhone Decimal Keypad Has No Minus Key

`inputmode="decimal"` is the right keypad for money, but on iOS it has digits and a decimal point
only. Any field that needs a sign needs its own control. Records use a +/− toggle per row and keep the
typed number positive.

### Editing Fields That Reformat on Focus

A field that shows "(300.00)" and switches to "300.00" on focus can leave the caret after the old
text, so typing appends ("300.00650") and rounding hides it as 300.01. Select the field's contents
on focus, and reject more than two decimals instead of rounding them away.

## Version History

### v0.33.0 — 2026-12-04
- **Changed:** the first-open welcome is a three-step stepper: Ledgerful (the page) → Install (the
  install banner's words and steps; Later moves on) → Tutorial (Walk me through, Talk me through, or
  Skip). Get started used to start the tour read aloud straight away. The stepper is docked to the
  bottom of the screen in three equal columns, so the tiles don't move as you step through; in the installed app it opens on Tutorial, with the
  first two ticked; each tile has a thin "Step n", and its title shows above it once the step is done (ticked green).
- **Changed:** the install banner is one thin line, "Data in a browser tab can be erased", that
  opens on a tap to what it said before (`InstallBody`, shared with the welcome).

### v0.32.0 — 2026-12-03
- **Changed:** Past's Totals, Timeseries and Rates read like the forecast chart: drag a slim track
  under the chart (`ScrubTrack`, shared by all four charts) and a box under it shows the point. Totals:
  the record's balance sheet in short. Timeseries: the record's time and each line on show. Rates: the
  day's change (≈ between records), from and to, and its records or the stretch it sits in. Whole
  dollars, a list that scrolls. Averages has none. Touching the chart no longer opens a readout; a
  mouse can still hover.

### v0.31.0 — 2026-12-03
- **Changed:** the forecast chart's bars no longer use each projection's colour: each day's money in
  is one green bar, its money out one red bar, so projections landing on the same day add up. Tapping
  a bar lists the projections behind it and the day's net. The forecast line goes through each month's
  end (dots) instead of stepping on every event, and Present's glance draws the same line. The
  legend reads Forecast, month ends · Records · Money in · Money out.
- **Changed:** to read a day, drag along a slim track under the forecast chart, not on the chart:
  a finger on the chart covered the readout it brought up. Present's glance shows the month-end dots.
  The track steps between month-end points, and the readout reads the line: the forecast at that
  month end, its stretch (from the day after the last point, end inclusive) and each projection in it
  with its date. The readout sits under the track rather than over the chart, in whole dollars
  (no + on money in), and its list scrolls past five and a half rows.

### v0.30.0 — 2026-12-02
- **Fixed:** the tour's ring slid off its target on iPhone when the screen was stretched (overscroll)
  or scrolled under a fixed panel (☰ menu, bottom sheets). A fixed ring wasn't enough: iOS moves fixed
  panels itself during overscroll, and a ring placed from script each frame lags. The ring is now
  part of its target (its `::after`, or its border when it clips its own content), so the browser
  moves them together. The Pair a device / Export / Import steps focus their whole menu section.
- **Added:** the folded tour button drags up and down the left edge and stays where it's let go.
  Pointer capture has to start on the press: a quick drag leaves the button before a 6px threshold.
- **Changed:** the tour's note and folded button stay at the bottom left; moving them to the top when
  the ring was low made them jump between corners. The fold icon is SquareArrowDownLeftEnter.
- **Added:** three more tutorials: Data Transfer & Backup (Export, the two ways to export, Import,
  Merge or Replace), Syncing Devices (pairing once, then automatic on the same Wi-Fi) and Past-driven
  Forecasts (Averages → Project this → a linked projection in Future; asks for two records first if
  needed). Scripts reviewed by ear before wiring.
- **Added:** `[word](/IPA/)` in a spoken script, for words Kokoro says wrong: "live" (read as the
  adjective), "Project" (read as the noun), "copied". Bug on the way: a global regex's `lastIndex`
  survived a `.test()` and made `matchAll` skip the mark, so Kokoro read "slash l stress…" aloud; and
  espeak trims spaces, so marked words ran into their neighbours. A wrong mark now fails the recording.
- **Fixed:** Project this with no forecast said "Pick a forecast." and added nothing (forecasts became
  optional in v0.26). It now adds the projection to Projections only.

### v0.29.0 — 2026-12-02
- **Changed:** the tour is split into tutorials. Help's "Take the tour" is now **Tutorials**, a list:
  Welcome to Ledgerful (the three 101s in a row, as before), Present 101, Past 101 and Forecast 101 on
  their own (each ends with a short "that's the end of this tutorial"), and Data Transfer & Backup,
  Syncing Devices and Past-driven Forecasts as coming soon. "N of M" counts within the running
  tutorial, leaving out steps it passes over.
- **Changed:** Get started starts the welcome tour in Voice (the tap lets the phone play sound); the
  tour's note and folded button sit at the bottom left, moving to the top left when the ring is down there.

### v0.28.0 — 2026-12-02
- **Added:** the tour reads itself aloud. A speaker button on the note switches Text ↔ Voice (note
  folded; a middle "text and voice" mode was dropped as one choice too many). Each step has a spoken script beside its on-screen text (`tour-text.json`),
  written to be heard, with `|` pauses; reading the on-screen text itself sounded stilted.
- **How:** clips are recorded ahead with Kokoro-82M, voice Heart (Apache-2.0), 48 kbps mono MP3,
  about 1.1 MB for 23 lines, precached. A clip's name is a hash of its script, so new wording means a
  new clip; `npm run voice` records only what's missing and Netlify's build plugin does it if one
  isn't committed.
- **Tried first:** Piper with LJSpeech (public domain) at 32 kbps: smaller (570 KB) but scratchy and
  robotic on the phone. Kokoro Heart was clearly better by ear. Piper voices Lessac, Amy, HiFi-Captain
  and Ryan are research or non-commercial only.
- **Also:** the tour gained a part (8): a second record before Past, so its charts have a line to
  draw (passed over, forward and back, with two records already; a step's `skip`), and adding
  projections is two steps, so the second says "That's one. Now, add one more." 
- **Added:** while a line plays, everything but the part it's about is under a light blur (2px, 15%
  darken, picked with a slider page) that takes taps, and the buttons that move on are held, so a
  hurried user can't click ahead of the voice; scrolling and typing in the focused editor still work.
  A first try with a full-screen pause sign read as a pause button and blocked even the part being
  explained. Folded,
  a look-only step gets a small Next under the floating button once its line ends.
- **Testing gotcha:** Playwright's `locator.innerText()` waits up to 30 s for the element, so a "state
  snapshot" read the lock now and the Next button ~14 s later, after the clip ended. Read state in one
  `page.evaluate` instead.
- **Network:** Hugging Face serves models from `huggingface.co` but the bytes from a CDN host by
  redirect (`us.aws.cdn.hf.co` here); a session needs both allowed. `www.huggingface.co` isn't used.
  Node's fetch doesn't use the session proxy (it resolved the CDN host itself and failed), so the
  model is fetched with curl and loaded from disk.

### v0.27.0 — 2026-12-02
- **Added:** a guided tour (`features/tutorial/`). Seven parts: save a record, the balance sheet,
  Past and its charts, open and edit a record, Future, add two projections, put them in a forecast.
  A ring with a rotating gradient border (conic gradient on an animated `@property`, masked to a
  border, no pointer events) follows the part to look at; a small dialog at the top right says what
  to do, and folds into a floating "N of 7" button with the same ring. The ring lives in page
  coordinates, so it scrolls with its target instead of trailing it (a fixed ring moved every frame,
  with a 0.2s transition, lagged visibly on the phone). A pinch zoom on iPhone still shifted it, so
  it's measured against a marker at the page's top left instead of adding the scroll. Steps that ask for something move on when it happens. Starts on the
  first Get started; Help → Take the tour starts it again; Exit tutorial or ✕ leaves it.

### v0.26.0 — 2026-12-02
- **Changed:** forecasts are optional. The last one can be deleted, and a new install starts with none
  (no default "Everything" is made). Future then says so and offers New; the projection library still
  shows. Present's chart shows the records' net equity alone when there's no forecast (nothing to
  expand), and doesn't show with no forecast and a single record.
- **Changed:** ☰ → Records is now **Data**, with **Erase** next to Import / Export: two taps, removes
  every file on this device without delete markers (so a later import or pairing brings data back
  rather than erasing the other side), and unpairs sync first so a live sync can't refill it at once.
  Settings (unit, look) stay.
- **Changed:** one section header everywhere (`SectionHead`): title, ⓘ just right of it, the action on
  the right. Explanations sit behind ⓘ, empty states are one short line. Present with no record shows
  a **Balance sheet** card with **+ New record** in the corner; the balance sheet's date moves under its
  title. Future's forecast box is titled **Forecasts** with **New** in the corner (the chart no longer
  repeats the forecast's name under the picker); Projections keeps **Add**. Past's "All records" is
  **Records**.

### v0.25.1 — 2026-12-02
- **Changed:** a recurring projection's readback names the forecast's days, both counted ("365 times
  from Nov 30, 2026 through Nov 29, 2027, ($1,825.00) in all"). A one-time projection has no second line
  (it only repeated the amount); its out-of-range warning stays.
- **Fixed:** dragging a projection (or a record row) up and down without lifting could freeze the row
  mid-air on iPhone. The drag now follows the finger at the window (`lib/followPointer.ts`).

### v0.25.0 — 2026-12-01
- **Changed:** projections are a library (their own files, `items/<id>`); a forecast picks them one by
  one (schema 5, `itemIds`). Future lists the whole library (dimmed when not in the forecast on screen,
  "In …" under each); the projection editor has **Add to forecasts**; the forecast editor ticks
  projections. Duplicate picks the same projections instead of copying them.
- **Added:** Present shows the forecast set **On Present** (one at a time, a toggle in Future's toolbar)
  as a small chart under Net equity (`ForecastPeek`, `ForecastChart` `bare`), at its own days ahead,
  expanding in place into the full card (`ForecastCard`, shared with Future). The card's title is the
  forecast's name; Legend (two rows, scrolls sideways) and Notes (the finding) are folds, closed at first.
  Days ahead is set in the forecast editor only (no presets on the chart). The editor's Records and
  Projections are separate boxes with select-all / select-none; Future's forecast picker, actions and
  chart share one container.
- **Added:** recurring projections can have an end date (`Recurring.end`).
- **Fixed before merge:** the open legend's two-row grid widened the whole page on a phone (a grid
  item's default `min-width: auto`); the card and the legend now have `min-width: 0`.
- **Data:** old forecasts are split into the library once on load; identical projections across
  forecasts become one. Backups are transfer format 4; older formats still import. Projections now merge
  and sync one by one.
- **Mixed versions:** forecast files are written as schema 4 with an empty `items` plus `itemIds`, so a
  device still on an older build (synced before it updates) reads them as empty forecasts and leaves
  the files alone. A real schema 5 there would have been rewritten with a made-up default projection,
  losing the picks once that device updated. This build tells the shapes apart by `itemIds`. Lesson:
  when a synced file's shape changes, check what the *previous* build does with the new shape.

### v0.24.0 — 2026-12-01
- **Changed:** one button system (`styles/vars.css`): size (regular / `.btn-sm` / `.btn-lg`), shape
  (square / `.btn-pill`), look (tag / `.btn-prominent` / `.btn-ghost` / `.btn-plain`), width (fit /
  `.btn-fill`). Tag and ghost tints are mixed from the text colour. Every button moved onto it: the
  old `.btn.primary`, `.ghost`, `.icon-btn`, `.foot-pill`, chart `.chip`s and `.tog`s, ✕ buttons,
  panel buttons and the menu's buttons. Compact buttons are 28px, like the reference the user sent.
- **Removed:** per-component button styles (each screen had its own sizes and borders).
- **Changed:** + New record is compact (still prominent, full width).
- **Fixed:** the top bar didn't match the page in Fog, Graphite, Navy and the default dark look: it was
  painted with `--bg`, but the page is `--bg-image` over `--bg`, and those looks' images tint or
  lighten the top of the page. Each look now has `--bar-bg`, the page's colour at the top of the
  screen (measured within 1–2 steps in every look); the bar stays solid so it still hides the pattern.

### v0.23.0 — 2026-12-01
- **Added:** itemization categories in Past: Timeseries shows them (dashed) under a **Categories**
  legend section; Averages adds a categories donut. Balance sheets (Present and a past record) end
  with a Lines donut and, if itemized, a Categories donut.
- **Changed:** tapping a record in Past opens it read only (`RecordView`); **Edit** on its balance
  sheet opens the editor. Present: **Edit latest** is gone (the balance sheet's **Edit** does it),
  **+ New record** is a full-width bar, and Net equity is one card with its "as of / change" in a
  right-hand column; tapping it shows Total owned + Total owed on one row (hidden by default).
- **Changed:** the footer is one row: build · Reload latest on the left, View logs · App/Tab on the
  right, with thin dividers. Donuts: title and collapse button share a header row; the divider runs
  the widget's full height, collapsed too. Donut legends sit in a scrolling panel beside the donut, as tall as it, and can be tucked
  away (`pocket-master:donut-legend` remembers it as the default for new donuts).
- **Fixed:** with a record open (view or editor), the page behind scrolled instead of the record:
  `<html>` is the page's scroller (it has `overflow-x: hidden`), so locking only `<body>` didn't stop
  it, and the sheet's body needed `min-height: 0` to shrink and scroll inside the flex column.
- **Fixed (from the user's iPhone and Mac screenshots):** the record view still cut off the donuts
  and showed a sideways scrollbar. Its panel was class `.sheet`, and Vue's scoped styles also reach a
  child component's root, which for `BalanceSheet` is `.card.sheet`, so the card itself became a
  full-height, clipped flex box. Renamed the panel `.panel`. The test now checks that the last donut
  can be scrolled into view, the card isn't clipped and nothing scrolls sideways, at iPhone and
  desktop sizes. **Lesson:** don't reuse a class name a child component uses on its root.
- **Rules (user, 2026-12-01):** a category is one series across all lines; a record without it is
  interpolated (straight line), not $0; only an entered 0 is 0. A "last itemized record per month"
  rule was proposed first and rejected: a mid-month breakdown is the spending up to that date, just
  like the balance. A payoff record with no items doesn't reset categories to 0 either (chosen:
  always interpolate). Rates stays lines only for now.

### v0.22.0 — 2026-12-01
- **Added:** itemize a record line by category (`RecordLine.items`, `lib/itemize.ts`,
  `ItemizePanel.vue`), in the record sheet: **Itemize** under each name, or a preview of the
  breakdown to tap. Present's balance sheet only shows breakdowns (tap an itemized line).
- **Changed before merge (user):** the first cut also had Itemize on Present and a ≡ that appeared
  only while a name was focused. Editing moved to the record sheet alone, with the button always
  visible under each name.
  The line amount stays the truth; what the items don't cover shows as Not itemized.
- **Defaults:** a new record starts without breakdowns; editing a record keeps them. Categories you've
  used are suggested, most used first.
- **Data:** optional field, no schema bump; older builds ignore it. Items merge and sync with their
  record, and show one per line in the merge review.

### v0.21.0 — 2026-12-01
- **Fixed (before merge, from on-device logs):** reconnecting. After a drop the other device now
  looks again by itself; a computer stays connected behind other windows; a device never answers an
  offer twice or one its device gave up on (`taken` / `closed` notes, 9 s freshness by the mailbox's
  clock), and stops waiting early when a newer offer appears. Two-browser test (one with an iPhone
  user agent): phone locked and unlocked, flicked on/off, either page reloaded, Sync now on each side,
  every case back within ~5 s.
- **Added:** device sync over the same Wi-Fi, no cloud copy (`src/lib/peer/`, `SyncModal.vue`,
  ☰ → Sync). Pair once with a 6-character code; afterwards both devices find each other whenever the
  app is open on both on the same network, catch up item by item (newest change wins, deletes carry
  over) and push every save live. Records go device to device over WebRTC with local addresses only
  (no STUN/TURN); the site's new mailbox function (`netlify/functions/mailbox.mts`, Netlify Blobs)
  only passes sealed, expiring hellos. Footer shows "· ⇄" while connected.
- **Fixed:** defaults created on first open (starting forecast, default template) now carry the
  oldest change time, so a fresh device's defaults can't win a merge or sync against real data.
- **Changed:** the welcome screen's privacy line mentions the sync hello.

### v0.20.0 — 2026-11-30
- **Added:** the merge foundation for device sync. Each stored file (record, forecast, template) is
  an item with a change time; deletes leave a delete marker in the store index. `lib/sync.ts`
  `planMerge` decides per item: the newest change wins, edit or delete.
- **Changed:** Import → **Merge** uses it: newer items come in, newer ones here stay, deletes made
  there later are applied here, and an older backup no longer brings back deleted records. It
  reports what changed ("Merged: 3 added or updated, 1 deleted, 30 already up to date here").
  Imports keep each item's own change time instead of stamping "now".
- **Added:** a review before Merge, the diff document: every item Merge would add, change or delete,
  written as JSON-like text (one record line, projection or template row per line) and compared line
  by line with **jsdiff** (`lib/review.ts`); `MergeReview.vue` shows it in a short scrolling panel,
  added lines green, deleted red, kept items as notes. Merge waits for it.
- **Didn't work:** a structured diff (jsondiffpatch) rendered as cards of "path: old → new" read as
  noise on a phone (comma-joined lines, nested labels). A plain line diff of a one-entry-per-line
  text is clearer, and a changed value as delete + add is enough.
- **Changed:** exports carry change times and delete markers: the zip's `index.json`, and clipboard
  JSON **format 3** (`updated`, `deleted`). Formats 1–2 still import; their items count as changed now.

### v0.19.2 — 2026-11-30
- **Changed:** **Duplicate** forecast sits next to Edit / New (it was a button inside the Edit panel
  that saved a copy straight away). It opens the New forecast panel filled from the selected
  forecast, projections included, named "… copy"; nothing is stored until Create. On a phone the
  picker takes its own row with Edit / New / Duplicate below it.

### v0.19.1 — 2026-11-29
- **Changed:** one signal for **tab or app**: any app window counts (standalone, minimal-ui,
  window-controls-overlay, iOS Home Screen), not only `standalone`; never `fullscreen`. Persistent is now a
  health detail and no longer decides install prompts.
- **Changed:** **☰ → App → Install app** shows in every tab. It opens the browser's install dialog
  where there is one, otherwise the banner with this browser's steps (iPhone / iPad Share → Add to
  Home Screen, Mac Safari File → Add to Dock, Chrome / Edge address-bar icon or Open in app, or a
  note that Firefox can't install). The banner shows in every tab; it's a small dismissable
  suggestion where tab and app share data (Chrome / Edge) and a firmer note where the app keeps its
  own (Safari, iPhone). `lib/install.ts` replaces `lib/installPrompt.ts`.
- **Changed:** the footer's right side is **App** or **Tab**, with "Saving…" / "Save failed" only
  while true. Persistent, the browser and the data size moved into its pop-up. The Export sheet says
  "Running as: the installed app / a Chrome tab".
- **Fixed:** an Edge tab on a Mac reported itself as the app. The log showed `display-mode:
  fullscreen` and nothing else: the Edge window was in full screen, which ordinary tabs report too.
  `fullscreen` no longer counts as an app window; `browser` still wins over any app mode, and the
  start-up log records what the browser said (`windowReport()`).
- **Changed:** the iPhone install banner sits at the top like the others, no longer pinned over the
  docked footer (which hid the App / Tab status).
- **Fixed:** the footer pop-ups were invisible: the docked footer clipped (`overflow-y: auto`)
  anything opening above it. The log now scrolls in its own box instead.

### v0.19.0 — 2026-11-29
- **Added:** a money unit in **☰ → Settings**: Dollar ($), Euro (€), or Custom (any symbol or word,
  typed or pasted, before or after the number). Every amount, chart label and typed field follows
  it; it's a display label only, so nothing is converted and backups don't carry it. Kept on the
  device like the look (`lib/useUnit.ts`); formatting in `money.ts` (`unit`, `withUnit`, `fmtAxis`,
  which replaces the three charts' copies). Hard-coded `$0` texts now use `fmtMoney(0)`.
- **Added:** **Enter** in a record amount places it (the field lets go, the phone keyboard closes).

### v0.18.2 — 2026-11-29
- **Changed:** a formula amount reads as its plain result, like any other amount, both in the record
  sheet (no "ƒ" prefix) and on the balance sheet (no ƒ marker). The formula only shows while editing
  that field. The amount column is a little wider, so (12,177.20)-sized values aren't clipped.

### v0.18.1 — 2026-11-29
- **Fixed:** the Install button never appeared in desktop Chrome (and stopped appearing in Edge).
  Chromium's `beforeinstallprompt` fires once, early in the load; `InstallHint` only listened once
  mounted, after the store loaded, so the offer usually went unheard. It's now caught at startup in
  `lib/installPrompt.ts`.
- **Added:** **Install app** in its own **App** section of the ☰ menu, shown whenever the browser offers to install.
- **Changed:** the install banner follows storage health: it shows whenever the app runs in a browser
  tab whose storage isn't persistent, with the same Install as the menu (or the iOS steps, or a
  pointer to the browser's own Install). "Not now" hides it for the visit, not a week.

### v0.18.0 — 2026-11-29
- **Added:** record amounts can be formulas, e.g. `=(1000+500)/2`. The line keeps the formula
  (`RecordLine.formula`) and saves its result as the amount; reopening a record brings the formula
  back. A **ƒ** button (in the ✕ slot while an amount is focused) switches a field to a formula with
  the full keyboard, since the iPhone decimal keypad has no `=`. The balance sheet marks such lines
  with ƒ. Safe parser in `lib/formula.ts` (arithmetic only), with tests.
- **Gotcha:** changing `inputmode` and refocusing in `nextTick` kept the iPhone number keypad up. iOS
  picks the keyboard on focus and ignores focus moves outside the tap's own call stack, so ƒ now
  switches the mode and hops focus through a hidden text field synchronously.
- **Gotcha:** a button right next to a focused input loses taps on its near side on iOS (the focused
  field's hit area extends past its edge). Keep a gap: ƒ is right-aligned in a 40px column.

### v0.17.5 — 2026-11-29
- **Changed:** the welcome screen's privacy points are now three, in this order: **Nothing is sent
  anywhere** (no servers, no cloud copy; your data is a file in this app's private storage on this
  device, the only copy), **No account, no tracking**, **Works offline**. "Every record is a file"
  was folded into the first point.

### v0.17.4 — 2026-11-28
- **Changed:** Present shows three stacked `StatCard`s (new, `components/StatCard.vue`: an optional
  title, the label = the figure, large, and an optional one-line description): Net equity ("as of …
  · change since the record before"), Total owned, Total owed. The forecast card is gone from
  Present; it lives on Future. `FigureRow` is now only used by Past. (Tried first and dropped: a
  description beside the value; three mockups — one card of rows, a hero + pair, slim cards with a
  change chip. The user wanted one plain, reusable card.)

### v0.17.3 — 2026-11-28
- **Fixed:** in the installed app on iPhone the header (title, menu, theme, help) looked blurred and
  faded even unscrolled. With `apple-mobile-web-app-status-bar-style: black-translucent` the page ran
  under the status bar, inside iOS's own soft "scroll edge" blur, which nothing in the app can turn
  off. Now `black`: iOS draws a solid status bar and the page starts below it. (v0.17.1's
  `.status-shade` strip stays as a guard; its height is 0 now.) iOS may only pick the new style up
  after the Home Screen app is re-added. The page also keeps a 0.75rem gap below the top safe
  area (it used to start right at it), since the blur reaches a little past the status bar.
- **Changed:** one compact top bar, ☰ · Past · Present · Future · ?, instead of a title row plus a
  tab row (about 55pt back). The app name is now in the menu, the welcome screen and under the icon;
  the look controls moved into the side menu's header (dark/light + ▾ list of looks, next to ✕), and
  the menu's sections are always open. The footer is one row: build commit on the left and
  Saved · installed · persistent on the right, each tapping open its details (`TapTip`).
- **Changed:** the footer is docked to the bottom of the screen, with View logs / Reload latest as
  small pills; an update shows as an accent dot on ☰ and an **Update** pill in the side menu's header;
  the side menu has no ✕ (tap outside or Esc). Gotcha hit on the way: naming the footer buttons
  `.pill` made them absolutely positioned, because the tab bar's slider already uses `.pill`.
- **Added:** a shared `.icon-btn` (icon only, no outline or background, soft tint on hover) in
  `styles/vars.css`; ☰ and Help use it.

### v0.17.2 — 2026-11-28
- **Changed:** new backups (zip `index.json` and clipboard JSON) are tagged `app: 'ledgerful'`;
  imports accept `ledgerful` or the old `pocket-master`, so every earlier backup still loads.
  localStorage keys keep `pocket-master:*` (renaming them needs a migration for no visible gain).
### v0.17.1 — 2026-11-28
- **Fixed:** installed full-screen on iPhone (`black-translucent` status bar), content scrolled under
  the clock and battery and the sticky tab bar stuck behind them. A fixed `.status-shade` strip
  (height `env(safe-area-inset-top)`, page colour) now covers that area, and the tab bar sticks
  just below it. No change in a browser tab (the inset is 0 there).

### v0.17.0 — 2026-11-28
- **Added:** a welcome screen (`components/WelcomeScreen.vue`), shown once on first open
  (localStorage `pocket-master:welcomed`) and from ☰ → **About Ledgerful**. It's there to earn
  trust, not to advise: every record is a file on this device, nothing is sent anywhere, no account
  or tracking (the only request is the app's own update check), works offline; then Past · Present
  · Future in a line each.
- **Changed:** Future's forecast picker, Edit and New are compact (36px).
- **Changed:** Present's "Start with your first record" card folds its explanation (what a
  record is) into an ⓘ; the welcome tagline ends "Forecast what's ahead."

### v0.16.3 — 2026-11-28
- **Moved:** the Netlify site is now `ledgerful.netlify.app` and the repo `mehdidotesk73/ledgerful`
  (both renamed from `pocket-master`; GitHub redirects the old repo URL). Data is per address, so
  the installed app has to be re-added from the new address and a backup imported.
- **Docs:** `CLAUDE.md` (addresses, linked projections no longer "planned"), README rewritten for
  the current app.

### v0.16.2 — 2026-11-28
- **Changed:** the app is now called **Ledgerful**: header, side menu, browser title, Home Screen
  name (manifest `name` / `short_name`), backup file name and share title, README and Help.
- **Kept on purpose (at the time):** the site address (`pocket-master.netlify.app`; moved in v0.16.3),
  localStorage keys `pocket-master:*`, the store's `APP_ID`, the transfer format's
  `app: 'pocket-master'` and the package name, so existing data, settings and backups still work.
- **To see the new name under the icon:** export, delete the Home Screen app, re-add it from
  Safari, import (deleting the app deletes its data).

### v0.16.1 — 2026-11-28
- **Changed:** the Past · Present · Future tabs are a segmented control with icons (History, Wallet,
  TrendingUp), after ui-layouts' Animated Tabs: a neutral track with a card-coloured pill that slides
  to the open tab, stretching as it goes (its leading edge moves first and its back edge follows, so
  there's one outline; a second trailing pill was tried first but showed two outlines), the open tab's icon
  and label in the accent colour; the page fades in
  from the side of travel. Replaces the underline accent. (Tried first and dropped: DaisyUI-style
  lifted tabs, which the user didn't like.)
- **Removed:** `LensCarousel.vue`, unused since the type and unit pickers became `WheelPicker`s.
  No change in the app.

### v0.16.0 — 2026-11-28
- **Added:** projections linked to Past. **Project this** under Past's Averages and Rates makes a
  Recurring projection whose amount is the Averages Total (the lines left in, added up), or a line's
  average daily change (every day, rising or falling days), over a window of records. What was
  picked on the chart shows as fixed values in the panel; only the Rates window is picked there. It's worked out again whenever records change. Its
  card says what it's measured from; in the editor the amount (and type) are locked, while the
  name, repeat and start can still change. To change the measure, remove it and make another.
- **Defaults:** Daily change repeats every day, Average every month; from Rates the window starts
  at the past 90 days and the Rising / Falling filter carries over; from Averages the window and
  the lines left in carry over, fixed. Weekly / monthly repeats of a rate
  multiply it by 7 / 30.44 days.
- **Docs:** Help (Past, Future), system-design §3b / §4 / §4a, TODO.

### v0.15.2 — 2026-11-28
- **Docs only, no app change:** `CLAUDE.md` rewritten for the app as it is (Past · Present ·
  Future, typed-amount forecasts, current file map and tests); Help → About no longer mentions
  average / rate projections; `system-design.md` §3b drops the old `ProjectionModal` / `ItemModal`
  text.

### v0.15.1 — 2026-11-28
- **Added:** projections can be reordered: drag by the grip, or arrow keys on the grip. The order
  is saved; colours follow the order.
- **Fixed:** Import said "1 projection" for one forecast holding six. It now says "1 forecast with
  6 projections" (before importing and after).

### v0.15.0 — 2026-11-28
- **Changed:** projections are **plain amounts**. Recurring: name, amount, start date, every N
  days / weeks / months / years. One-time: name, amount, date.
- **Removed:** Average and Rate of change of a line, record windows, start points, the line a
  projection changes, "already in my records until paid", and the readback warnings about them.
- **Data:** forecasts move to schema 4. Old projections are converted once: fixed amounts keep
  their amount; computed ones become a fixed amount at the value they had (logged), and ones that
  came to $0 are dropped. New forecasts start empty.

### v0.14.0 — 2026-11-27
- **Added:** Past has a chart card with four views: Totals, **Timeseries** (each line over time,
  hide/show chips), **Averages** (each line's average over a window as a donut; tap a line in its
  list to leave it out, the centre adds up the rest; an Owned / Owed switch was tried and dropped
  as confusing), and **Rates** (one candle per day: the even rate between records on days without
  one, the actual record-to-record jumps on record days; Rising / Falling). A first version drew
  one bar per record interval; replaced with daily candles after looking at it on the phone. The
  candles first ran on time of day, so a day whose 8 AM and 8 PM records matched still showed a
  change (the hours before and after them came from the neighbouring stretches); they now run by
  date: a record day closes at its last record, and the even rate runs between record days.
- **Direction:** projections computed from records (Average, Rate of change, start points) were
  hard to reason about on the phone. Analysis moves to Past; Future holds only amounts typed in
  (v0.15.0).

### v0.12.2 — 2026-11-27
- **Changed:** the projection editor is compact: name with the type beside it, then Every · Unit ·
  Starting, then Changes · Value · Line (or Amount); type, Value and Unit are drum wheels (one row at
  rest, opening over the page while touched), ported from the bitcoin-explorer metric panel. The readback is
  one line until tapped; warnings show as a "to check" count. Switching to Amount keeps the line the
  projection changes.

### v0.12.1 — 2026-11-27
- **Fixed:** the *Update ready — Reload* button did nothing in the installed iPhone app. Applying an
  update now falls back to a forced reload when the new worker never takes over, and the button can
  always be tapped again.

### v0.12.0 — 2026-11-27
- **Changed:** the Past chart keeps net equity as a line (now in ink, with a dot per record) and shows
  total owned and total owed as dots only, no lines. The tap readout lists all three.

### v0.11.0 — 2026-11-27
- **Added:** Rate of change can **start from a known value**, on a day of each month (rolls with the
  latest record) or a date, e.g. a card at $0 on the 1st. One record then gives the cycle's pace;
  records before the point are left out and the 28-day minimum doesn't apply.
- **Changed:** the readback says what a rate was measured between ("from $0.00 on Nov 1 (your start
  point) to ($1,500.00) on Nov 26").
- Optional field, so no migration.

### v0.10.0 — 2026-11-27
- **Added:** each projection names the **line it changes** (*Changes* in the editor; `→ line` in the
  list). The forecast is now worked out per line as well as in total — the base for a forecast
  balance sheet (e.g. end of month).
- **Added:** the projection editor reads its settings back as a sentence, with the total by the
  forecast's end, the changed line's start → end, and amber warnings for setups that look unintended.
- **Changed:** Average is for bill lines: no net equity, switches the repeat to monthly. The default
  everyday spending is labelled *income and spending combined* until pay is listed. The forecast line
  is a step line again: flat between events, a vertical jump on each (point to point, v0.9.4, is gone).
- **Defaults:** an average or rate of a line changes that line; amounts and net-equity rates are net
  only. Existing forecasts open unchanged (the field is optional).

### v0.9.5 — 2026-11-27
- **Changed:** storage shown as **your data** (exact size and file count) instead of the browser's
  site-wide usage estimate; Export sheet adds "space allowed" (quota)

### v0.9.4 — 2026-11-27
- **Changed:** the forecast line joins the totals on event days point to point instead of stepping

### v0.9.3 — 2026-11-27
- **Changed:** forecast bars show each projection's amount on the day it happens (one bar per event
  day, one day wide) instead of running totals; the starting balance lives only in the forecast line.
  Fixed-width period buckets were tried first and dropped: two occurrences landing in one bucket
  made bars look doubled or uneven

### v0.9.2 — 2026-11-27
- **Changed:** with no records yet, a forecast still runs: it starts at $0 today, record-based values
  count as 0, and nothing is skipped as "already in my records"

### v0.9.1 — 2026-11-27
- **Changed:** record totals are named **Total owned**, **Total owed** and **Net equity** (was
  assets, liabilities and "left so far") everywhere: record sheet, Present, balance sheet, Past
  table and chart, Future labels, help. Stored fields (`assets`, `liabilities`, `left`) unchanged

### v0.9.0 — 2026-11-27
- **Changed:** two projection types. **Recurring** = a value (amount | average | rate of change of a
  line over a window: all / past N days / past N records / between) repeating every N
  days/weeks/months/years from a start date; **One-time** = an amount on a date. Forecast schema 3
- **Removed:** Cyclical (extrapolate to month end; existing ones are dropped) and Cumulative as a
  separate type (now Recurring with rate of change, every 1 day)

### v0.8.0 — 2026-11-27
- **Changed:** Future speaks of *forecasts* (a set) and *projections* (its items: Recurring,
  One-time, Cyclical, Cumulative). Forecast bar with labelled **Edit** / **New**; small **Add**
- **Added:** stacked-bar forecast chart (start + each projection's running contribution, total as a
  line); docked edit panels that preview live on the chart; lens-carousel type selector
- **Fixed:** amount fields select their contents on focus; >2 decimals is flagged, not rounded

### v0.7.0 — 2026-11-26
- **Changed:** each record has a date and time (`at`), its own file
  `records/<YYYY-MM-DDTHH-MM-SS>.json`; any number per day. Old date-only records get their saved
  time (or noon) and are renamed on load
- **Added:** one native date-and-time field (`datetime-local`) in the record sheet — separate date
  and time inputs rendered as mismatched boxes on iOS, and the time box overflowed; "Edit latest" on Present; tap a Past row to open,
  update (including date/time) or delete a record

### v0.6.3 — 2026-11-26
- **Added:** drag to reorder rows in the New record sheet (grip on the left; swaps when the gap left
  behind is larger than the covered neighbour's visible part; arrow keys on the grip too). New records
  follow the latest record's row order
- **Changed:** negative money shows in parentheses everywhere — ($730.48) — including amount fields
  when not being edited; `parseMoney` accepts the parenthesis form

### v0.6.2 — 2026-11-26
- **Changed:** the +/− toggle in the New record sheet is quieter (muted sign, no ring)
- **Changed:** default record rows are Checking, Discover, Capital One, Amex, Macy's, Saving; a
  template still on the old default is updated on load (a saved, customised one is left alone)

### v0.6.1 — 2026-11-26
- **Changed:** Import / Export moved into a side menu (☰ top left → Records, collapsed by default),
  each opening only its own half of the sheet; removed from the Present tab and the footer

### v0.6.0 — 2026-11-26
- **Changed:** several projections, each `projections/<id>.json` with its own name, starting lines
  (all, or picked lines of the latest record), days ahead and items; the old single projection
  becomes "Everything"
- **Changed:** items are a compact list with an "+ Add" menu (Every month, One time, Average from
  records, Extrapolate to month end), each edited in its own sheet; saved immediately
- **Added:** record ranges (all / past N days / between dates) and Extrapolate to month end (with an
  Outdated tag when the latest record is from an earlier month)
- **Removed:** "Set it myself" (existing figures became monthly items)

### v0.5.0 — 2026-11-26
- **Added:** export to clipboard as one JSON document (500 KB cap) and import by pasting (clipboard
  read, or a paste box when the browser refuses); zip export/import unchanged
- **Added:** Export / Import buttons on the Present tab (and Import on the empty state); the footer
  button is now "Export / Import"

### v0.4.0 — 2026-11-26
- **Changed:** styling and themes now come from the Markdown Lab editor: five looks (Navy & Brass
  default, Graphite, Midnight & Champagne, Porcelain, Fog), Dark/Light switch + look menu in the
  header, matte buttons, Fraunces headings; icons and manifest colours follow Navy & Brass
- **Removed:** the original navy/teal palette and the Red Hat fonts

### v0.3.0 — 2026-11-26
- **Changed:** storage is `records/<date>.json` files (real folders) + `projection.json` +
  `template.json`; everything else computed. Store schema 2 migrates the flat layout; the old
  settings file is split on load; backup zips mirror the folders
- **Changed:** projection items are signed (+/− toggle) instead of In/Out
- **Added:** "From your records" items: average a source (left so far or a line) over a date range
  as a rate of change or a monthly average amount, with an optional manual figure. Everyday spending
  is now one of these
- **Changed:** horizon is a per-device preference

### v0.2.0 — 2026-11-26
- **Changed:** records are signed line items (no kinds; positive = asset, negative = liability);
  schema 1 data converts on load
- **Added:** compact New record list with ± toggle, add/remove rows, *Save as template*
- **Changed:** tabs are Past / Present / Future; Setup removed, backup moved to a footer sheet
- **Removed:** per-card share % (enter your part as the amount)
- **Fixed:** Home Screen name is "Pocket Master" (manifest `short_name`)

### v0.1.0 — 2026-11-26
- **Added:** Budget tracker — Today (balance sheet + new-record sheet), Projection (recurring,
  one-time, everyday spending, chart), History (chart + table), Setup (lines, export/import)
- **Storage:** OPFS file store in a worker with safe saves, migrations, zip export/import,
  persistence request and health indicator; prototype JSON import
- **PWA:** Home Screen manifest/icons/meta, install hint, data-safe update flow, resume checks
- **Tests:** Vitest — finance §4.5 cases and store crash-recovery/export tests, run in CI

---

*Tip: When you abandon a branch or realize something didn't work, add a short "What didn't work" entry above so future-you (or a teammate) doesn't re-walk the same dead end.*
