# Export and Import

Your records live only on this device, inside this app. Open the menu (**☰**, top left), tap **Records**, then **Import** or **Export**.

## Export

- **Zip file**: everything as files (`records/<date>.json`, `projection.json`, `template.json`). On iPhone, choose **Save to Files** in the share sheet.
- **Copy to clipboard**: everything as one JSON text. Paste it into a note, a message or an email to keep it. It's limited to 500 KB so the paste doesn't stall your phone; if your data is bigger, use the zip file.

## Import

- **Zip or JSON file**: pick a zip you exported, or a JSON file (this app's or the earlier prototype's).
- **Paste from clipboard**: reads the copied JSON. iPhone asks you to tap **Paste** first. If the app can't read the clipboard, a box appears: paste the text into it and tap **Read it**.

Either way, you then choose **Merge** or **Replace everything**. Nothing changes until you choose.

- **Before you choose**, Ledgerful shows what Merge would change in a short scrolling panel: each record, forecast or template it touches, one line per entry. Lines it would add are green with **+**, lines it would remove are red with **−**; a changed amount shows as its old line removed and the new one added. Items where your copy is newer are noted at the end. Nothing is written until you tap **Merge**.
- **Merge** goes item by item (each record, each forecast, the template) and keeps whichever version was changed last. Newer ones come in, anything newer here stays, and something deleted on the other copy after its last change here is deleted here too. Backups remember what you deleted, so merging an older backup won't bring deleted records back. Afterwards it tells you what changed, like "3 added or updated, 1 deleted, 30 already up to date here".
- **Replace everything** makes this copy exactly the backup: anything not in it is deleted.

**Your data** is the exact size of your files, measured by the app (e.g. 3.3 KB in 6 files). **Space allowed** is roughly how much the browser lets this app store. The browser's own "used" figure isn't shown: it counts the app's offline copy and padding, not your data, and can read 100 MB for a few KB of records.

**Protected from clean-up** shows whether the browser has agreed not to delete your data when space runs low. The installed app usually says Yes. The Present tab reminds you if you haven't exported in two weeks.

## Sync between your devices

Keep your phone and laptop (or any two devices) in step, with no cloud copy.

1. On both devices open **☰ → Sync → Pair a device**, and give each a name.
2. On one, tap **Show a code**. On the other, tap **Enter a code** and type it (like **K7M-4QP**). The code works for 3 minutes.
3. That's it: they're paired for good.

From then on, whenever Ledgerful is open on both **on the same Wi-Fi**, they find each other within a few seconds and catch up: for each record, forecast and the template, the newest change wins, and deletions carry over. While both stay open, every save on one shows up on the other a second later. The footer shows **⇄** while they're connected. If the connection drops (Wi-Fi blip, phone locked), they look for each other again by themselves; on a computer, Ledgerful keeps syncing while it's behind other windows.

- **Away from home?** Keep using the app as normal. Changes wait on each device and sync the next time both are open on the same Wi-Fi.
- **Where does my data go?** Straight from one device to the other over your own network. Ledgerful's site only passes a short encrypted hello so the two can find each other; it can't read it, and it's gone within two minutes. Your records never go through it.
- **Not finding the other device?** Open Ledgerful on both, check they're on the same Wi-Fi (guest or hotel networks often keep devices apart), then tap **☰ → Sync → Sync now**.
- **Unpair** in **☰ → Sync**. Pairing is kept per device and isn't part of backups.
