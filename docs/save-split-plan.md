# Plan: split the player save into smaller rows (for owner approval)

Status: **the owner approved phase 0 and the phase 1 design in principle (2026-11-29).**
- **Phase 0 is built.** On one committed save write in 20, `api/save/_save-field-metrics.ts` records field sizes and which writer changed which fields. The numbers are read as `saveFields` from `/health/runtime`.
- **Phase 1 is not built.** Its code waits for a week of phase 0 numbers, and it ships behind its own sign-off.

This plan follows the phased, sign-off-per-phase model of `docs/SHARED_HASH_ROW_SPLIT_PLAN.md`.

## The problem

Each player is one JSON row, `save:<name>`, in `kv_store`.

- **Size.** The median save is about 63 KB stored, and the largest is 609 KB (measured 11-04). The per-row growth cap is 4 MB (`api/_row-growth-cap.ts`).
- **Write cost.** Every write sends the whole document and matches the whole document as its compare-and-set predecessor (`compareSetMany` checks `value = $2::jsonb`). That is two full copies per autosave. Autosave was 44–62% of database time (11-04 audit).
- **Frequency.** Writes come from the client autosave (at most 20 a minute, about 4 when idle), the owner-GET settle, travel arrivals, and event writers: missions, training, pets, PvP and more, across 204 API files.
- **Contention.** Every write competes for the same row and lock. A vitals tick, a travel arrival and a mission claim all conflict with each other, though they touch unrelated fields.
- **Bloat.** Fields that only grow with play (`redeemed*`, `*Receipts`, `*Settlements`, logs, `achievement*`) ride along on every write and every read, including the public roster.

## What already exists to build on

- **Atomic multi-row writes.** `kv.compareSetMany`: one Postgres transaction, rows locked in key order, all-or-nothing. The currency ledger `ledger:currency:<name>` already commits beside the save this way (`api/save/_commit-player-save.ts`).
- **Side rows that already live outside the save.** Travel leases, `walked-tile:`, battle locks and battle state, receipts (`receipt:battle:`, `economy-tx:`, `economy-settlement:`), and `auth-session:`.
- **Partial reads.** `mgetProjected` reads chosen paths without loading the row into memory or the cache (used by the roster).
- **One write path.** Every write goes through `commitPlayerSaveRecord`, enforced by a ratchet test and a runtime guard. So a split can be made in one place.
- **The write counter (PR #173, in review).** Comparing on a counter instead of the whole document removes most of the compare cost without any split. **It should land first**; it may make phases 2 and 3 below unnecessary.

## Proposed phases (each one ships alone, behind a sign-off)

**Phase 0: measure, no change.** Add per-field byte sizes and per-writer field-touch counts to the live game metrics (`api/_game-metrics.ts`, read through `/health/runtime`). Run for a week. That decides which fields are worth moving. Nothing should move on a guess.

**Phase 1: move the append-only ledgers out.**
- What moves: `redeemed*`, `*Receipts`, `*Settlements`, `petExpeditionLog` and the mission and quest logs, into `save-log:<name>`.
- How:
  - The commit path writes both rows in the same `compareSetMany`, as it already does for the ledger.
  - Readers that need a ledger read the side row.
  - The generic client save never carries these fields; all of them are already server-owned.
- Why this one first: it is the lowest-risk part. The fields are server-written and server-read, the client never edits them, and they are most of the growth.

**Phase 2: move the hot, small state out.** Vitals (`hp`, `chakra`, `stamina` and the regen cursor) and the world position go to `save-live:<name>`. A vitals tick or a travel arrival then writes a row of about 200 bytes instead of the document. This only pays off if phase 0 shows that these writes dominate after the write counter.

**Phase 3: reassemble for whole-save readers.** A `readPlayerSave(name)` helper `mget`s the parts and merges them. Every whole-save reader moves to it. There are 299 direct `kv.get('save:…')` calls in 183 files, so the move is ratcheted like the raw-write ratchet. Until a reader moves, the dual-write keeps the main row complete.

## Hazards that need a plan before any phase ships

| Hazard | What must be true |
|---|---|
| **Backups** (`scripts/kv-backup.mjs` classifies by the `save:` prefix) | Backup and restore must carry every part of a save, and a restore must write all parts together. Restoring an old monolithic backup must still work, so the reader falls back to the main row. |
| **Server reset** (preserve-list model in `api/admin/server-reset.ts`) | A new prefix is wiped by default. Each new part prefix must be added to the per-player side-car list, as `ledger:currency:` is. |
| **Nightly snapshots** (`save-snapshot:<name>:<ts>`) | A snapshot must capture all parts in the same instant, or a restore can mix days. |
| **Account deletion and renames** | Deleting or renaming a player must touch every part. |
| **Disk** (8 GB cap; two past outages from heavy SQL) | The backfill must run in small batches with WAL budgeted, as the shared-split plan did. Never one big `UPDATE`. |
| **Proof** | Each phase gets real-Postgres tests in `api/_storage-compare-set-many.pg-integration.test.ts`, the storage file `CI / pg-integration` runs (beside `scripts/kv-backup.pg-integration.test.mjs`), before it ships. |

## Recommendation

1. Merge the write counter (PR #173) once its Postgres tests pass.
2. Ship phase 0 (measurement only) right after.
3. Decide on phase 1 with a week of numbers. Leave phases 2 and 3 until phase 1's numbers say they are worth it.

## Decisions needed from the owner

- Approve phase 0 (measurement only, no storage change).
- Approve the phase 1 design in principle, which means a new `save-log:` prefix in `kv_store`, before any code is written.
