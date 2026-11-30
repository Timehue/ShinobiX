# Retire the legacy image rows (shared-row split, Phase 3)

Every shared image has had its own row, `shared:img:<id>`, since the split on
2026-10-13 (`docs/SHARED_HASH_ROW_SPLIT_PLAN.md`). The old rows still hold a
second copy of most of them:

- `shared:imgfields:<category>`: one hash per category;
- `shared:images:<category>`: one older blob per category;
- `shared:images`: the oldest single blob. No code reads it.

Nothing writes image bytes to them. They are read only as a fallback for an id
with no row of its own. They cost disk and backup size, and a single admin
delete still rewrites a whole one. This runbook deletes them.

**Deleting them cannot be undone.** It needs the owner's sign-off on the plan
report (step 2) every time, on production.

## Production dry run, 2026-11-30

Read-only. Sizes are `pg_column_size(value)`. Coverage is the app's own key-list
statement plus one key lookup per id, one row at a time; the database's temp
counter did not move.

| | |
|---|---|
| Legacy rows | **19** (11 hashes, 7 blobs, the single blob) |
| Stored size | **83.7 MB** (largest: `shared:imgfields:pet`, 16.0 MB) |
| Per-image rows | 1,345 rows, 83.5 MB; none empty, none expiring |
| Images only a legacy row holds, to copy first | **0** |
| Ids with no row of their own | 1: `petbody:deploy-probe`, in the misc hash |
| Database / WAL on disk | 2.05 GB / 1.02 GB of the 8 GB cap |

`petbody:deploy-probe` is a junk test entry. It sits in the misc hash, where no
reader looks for a `petbody:` id, so no player can load it today. The owner
ruled on 2026-10-13 that it goes with the row.

| Row | Stored |
|---|---:|
| `shared:imgfields:pet` | 16.00 MB |
| `shared:imgfields:jutsu` | 11.92 MB |
| `shared:imgfields:bloodline` | 11.57 MB |
| `shared:images` | 10.47 MB |
| `shared:imgfields:avatar` | 9.03 MB |
| `shared:imgfields:card` | 5.14 MB |
| `shared:images:jutsu` | 3.73 MB |
| `shared:images:item` | 3.40 MB |
| `shared:images:card` | 2.69 MB |
| `shared:images:ai` | 2.34 MB |
| `shared:imgfields:shrine` | 2.25 MB |
| `shared:images:pet` | 1.29 MB |
| `shared:imgfields:item` | 1.10 MB |
| `shared:imgfields:event` | 1.09 MB |
| `shared:images:misc` | 0.61 MB |
| `shared:imgfields:misc` | 0.50 MB |
| `shared:imgfields:ai` | 0.48 MB |
| `shared:images:avatar` | 0.04 MB |
| `shared:imgfields:landmark` | 0.03 MB |

The dry run checked that each id has a row. The tool checks more at delete
time: that the row holds a usable image, by reading it.

## What the owner signs off

1. Deleting the 19 rows above, for good.
2. `petbody:deploy-probe` going with the misc row.
3. **A change to the October plan.** Plan §3.5 allowed a drop only for a
   category whose legacy copy matches every image's own row. This run drops a
   row even when some copies differ. A differing legacy copy is the older
   picture of an image that was replaced later; players are served the own row
   and always were. The plan report names each such image per row, and the
   backup keeps the older copy. On 2026-10-13 there were 19 such shrine images
   and 6 in misc; the report gives today's list.
4. **The Deploy 2 rollback is retired once the first row is dropped.**
   `mode=write-back` copies new images into a category's hash. With the hash
   gone it would have to store the whole category in one row write (about
   17 MB for pet), so it now refuses when the hash row does not exist. After
   the first drop there is no way back to the pre-split code, and none is
   needed: the split has been live since 2026-10-13.

## What changes

- 83.7 MB of row data inside `kv_store` becomes dead. The table file does not
  shrink, and the space is reused only after autovacuum has processed it. That
  may be a long time: 84 MB is about 4% of the table, under the usual 20%
  trigger (production's settings were not checked). Do not count on freed disk.
  **Never run `VACUUM FULL`**: it copies the 2 GB table.
- A logical backup (`scripts/kv-backup.mjs`) gets about 84 MB smaller.
- An admin image delete stops rewriting a multi-MB row.
- The image id lists stop reading the 9 to 16 MB rows once an hour.

## Disk and WAL budget

A delete does not store a new copy of the row. It marks the row's pages dead,
and its WAL is at worst one page image per page: about the row's own size.
(`api/_storage-compare-set-many.pg-integration.test.ts` measures this on a real
Postgres.) That is very different from the 2026-09-19 outage, where each call
*rewrote* a 10 MB row.

| | Expected at most | Stop line |
|---|---:|---:|
| The deletes, whole run | 84 MB | 168 MB |
| Largest step (`shared:imgfields:pet`) | 16 MB | 32 MB |
| Copy step | 0 (nothing to copy) | 8 MB per call |
| Autovacuum, whenever it later cleans the dead rows | up to 84 MB more | inside the 168 MB |

One row every five minutes, which is the checkpoint interval, so WAL from one
row can be recycled before the next. Normal play writes about 780 MB of WAL a
day, about 2.7 MB per five minutes, so a small row's WAL cannot be told apart
from play. The checkpoints in the steps below are placed where a row is large
enough to show.

Before starting, the Supabase dashboard must show **at least 2.5 GB free**.

## Steps

All commands run from the repository root. The script asks for the admin
password with hidden typing (or reads `ADMIN_TOKEN` / `ADMIN_PASSWORD`).

1. **Deploy** the change that adds the tool. It changes nothing for players.
2. **Plan.** Read-only.
   ```powershell
   node --import tsx scripts/retire-legacy-image-rows.mts plan
   ```
   It writes `plan-<time>.json` and a text report to
   `Documents\legacy-image-retire\` in your user profile, outside the checkout.
   The owner reads the report. Expect 19 rows, 0 uncovered, 1 stray, every row
   "ready". **If it shows anything else, stop**: the sign-off does not cover it.
   The plan makes 13 calls and the endpoint allows 30 an hour, so a drop
   started in the same hour pauses by itself part way, for up to an hour.
3. **Copy**, only if the report shows uncovered images.
   ```powershell
   node --import tsx scripts/retire-legacy-image-rows.mts copy --plan <plan file>
   ```
   Then plan again and review the new report.
4. **Back up.**
   - Confirm on the Supabase dashboard that a platform backup from the last 24
     hours exists.
   - The drop step also downloads each row to
     `Documents\legacy-image-retire\backup\` and checks it against the plan
     before deleting that row. Keep that folder until the reset.
5. **Record the two counters**, read-only SQL:
   ```sql
   select (select wal_bytes from pg_stat_wal) as wal_bytes,
          (select temp_bytes from pg_stat_database where datname = current_database()) as temp_bytes;
   ```
6. **Drop**, after the owner's sign-off on the report from step 2 or 3.
   ```powershell
   node --import tsx scripts/retire-legacy-image-rows.mts drop --plan <plan file> --confirm-delete
   ```
   Smallest row first. Read the two counters again at these points, each just
   after the script prints "deleted" for that row:
   - **`shared:imgfields:shrine` (2.25 MB), row 9 of 19, about 40 minutes in.**
     It is the first row over 2 MB. WAL since the previous row should have
     grown by at most about 5 MB above normal play.
   - **`shared:imgfields:avatar` (9.03 MB), row 15, about 70 minutes in.** The
     first row over 9 MB. At most about 18 MB above normal play.
   - **After the last row.** The whole run: at most 168 MB above normal play.

   `temp_bytes` may rise from ordinary play, but not by hundreds of MB. Stop
   the script (Ctrl+C) if a step is past twice its row's size, or temp jumps;
   nothing is left half done, and the next run carries on.
7. **Check.**
   ```powershell
   node --import tsx scripts/retire-legacy-image-rows.mts status
   ```
   It must list 0 rows. Then load a pet, a jutsu icon, an avatar, a card and a
   village leader portrait in the game.
8. **Follow-up change:** remove the code that only served the legacy rows (see
   below). Only after step 7 passes on production.

## What stops a wrong delete

- A row is deleted only with the token from the plan the owner reviewed. If the
  row changed since (an admin deleted an image), the server refuses and asks
  for a new plan.
- The server plans the row again inside the delete call. If any image a reader
  could be sent to that row for has no usable row of its own, it refuses.
- Only the three key shapes above can be named. A per-image row
  (`shared:img:…`) or a version row (`shared:imgver:…`) is refused.
- With the rollback lever `IMAGE_LEGACY_HASH_WRITE=1` set, it refuses: the next
  upload would write the row back.
- One row per call, and the server refuses a second delete within five minutes.
- The copy step never replaces an image's own row, and writes nothing a second
  time.
- `status` finds legacy rows by key prefix, so a row with an unexpected name is
  still listed and still has to be dropped before it reports 0.

## Stopping and resuming

Stop at any point. The state is the database: a copied image has its row, a
deleted row is gone. Run the same command again; rows already gone are skipped.

## If a row must come back

It should not be needed: every image is served from its own row, before and
after. The backup files hold each row exactly as stored. Putting one back is
one write of the whole row (up to 16 MB of WAL), so do it only with the owner's
say, one row at a time.

## Code to remove afterwards

Once `status` shows 0 rows on production:

- `api/img.ts`: the fallback read of the hash, blob and misc hash. A miss is a
  plain 404.
- `api/images.ts`: `legacyImageValue`, `legacyManifestIds`,
  `buildLegacyManifestIds`, `servedByLegacyRows`, the memoised legacy id list
  and its TTL, the fallback in `readImageValuesReport`, the legacy `hdel` and
  blob rewrite in both delete paths, and the `IMAGE_LEGACY_HASH_WRITE` lever.
  The manifest becomes the key scan alone.
- `api/_image-store.ts`, `api/_image-retire.ts`, `api/admin/image-store.ts` and
  its route: the audit, the write-back and this tool have nothing left to
  compare.
- This removal overlaps the `legacyRowsMayHold` guard added to `/api/img` on
  2026-11-29: it deletes that guard together with the fallback it protects.
- `api/admin/server-reset.ts`: the lever's `hset`, and `shared:images*` on the
  preserve list.
- `api/_storage.ts`: the 60 s read-cache rule for the two prefixes.
- `scripts/check-images.mjs`, the lever's entry in `.env.example`, and this
  script.
- Keep `OVERLAY_PATTERNS` in `scripts/kv-backup.mjs`: it describes the format of
  older backup files.
