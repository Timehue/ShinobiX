# Save write counter: risk note (audit P5, phase 2)

Written 2026-11-29 for the owner. Nothing here is committed or pushed yet.

## What changed

Every player save now carries a write counter, `_writeSeq`, inside the save
document. No schema or `kv_store` change.

- `commitPlayerSaveRecord` raises the counter on **every** write. No writer has
  to remember to do it. That covers the two writers that leave `_saveVersion`
  alone on purpose: the idle-recovery settle on an owner read
  (`api/_elapsed-state.ts`) and the slim migration
  (`api/admin/slim-player-saves.ts`). `_saveVersion` behaves exactly as before,
  so the client sees no new 409s.
- A save that has a counter is replaced only when the stored `_writeSeq`,
  `_saveVersion` and `_saveAt` are the ones the writer read. The server no
  longer sends the old document back to Postgres to compare it (the P5 cost: a
  63 KB median save, up to 609 KB, sent twice per write).
- A save with no counter (every save today) is compared on the whole document,
  as before. Its first write gives it counter 1.
- A restore writes a counter above both the live row and the backup. The admin
  snapshot restore gets this from the commit. `kv-backup.mjs restore` runs one
  extra statement after its checksum checks.
- The admin content slots (`save:admin1`, `save:admin2`) keep the
  whole-document compare. `api/admin/content-publish.ts` writes them directly,
  outside the commit function, so their counter is not a reliable key.
- The client never sends or reads the counter. The autosave and admin-save
  paths discard any `_writeSeq` in a request body.

## Risks

1. **The Postgres statement is unproven on this machine.** There is no
   Postgres or Docker here. The new tests in
   `api/_storage-compare-set-many.pg-integration.test.ts` only run in the
   `CI / pg-integration` job. The one thing only Postgres can show is that two
   writers racing from the same counter cannot both win. Do not deploy until
   that job is green.
   This already happened once: the first version of the statement let three
   writers win from one counter in CI (PR 173). It tested the fields with a
   subquery, which Postgres does not re-check correctly after waiting for a
   concurrent writer. The statement now uses one plain condition per field,
   and a second test forces that exact wait.
2. **Deploy overlap.** For the minutes when the old build and the new build
   both serve requests, the old build writes saves without raising the counter.
   Matching on `_saveVersion` and `_saveAt` as well covers this: every write
   the old build makes moves one of them. The slim migration is the one writer
   that moves neither. Do not run `/api/admin/slim-player-saves` with
   `dryRun:false` while a deploy is rolling out.
3. **Writes that bypass the commit function.** The counter compare trusts that
   every save write goes through `commitPlayerSaveRecord`. A raw write that
   changes a save without touching the counter, version or write time would no
   longer be caught by the compare. The ratchet test
   (`_versioned-save-writes.test.ts`) blocks this in code, and the runtime
   guard logs it. The same applies to a hand edit of a save in SQL: bump
   `_writeSeq` (or `_saveVersion`) in the same statement.
4. **Rolling back.** Set `SAVE_WRITE_SEQ_COMPARE = false` in
   `api/save/_commit-player-save.ts` to return to whole-document compares.
   Saves keep their counters and nothing needs repair. A full revert is also
   safe: the old code treats `_writeSeq` as an unknown field and keeps it.
5. **Code that compares a stored save with a freshly built one** now sees the
   counter as a difference. The test run found one: the daily NPC village
   rebuild would have rewritten all 30 NPC saves every day. Its fingerprint now
   ignores the counter. Anything similar that has no test would show up as
   extra writes, not as lost data.

## Not fixed here

- **A full-database restore and the client's version.** The counter stops a
  stale *server* write. A browser tab left open across a full-database restore
  is checked on `_saveVersion` only. If the restored save later reaches the
  version that tab holds, its autosave is accepted. The admin snapshot restore
  already avoids this (it raises `_saveVersion` and sends a reload signal).
  `kv-backup.mjs restore` does not. Fix: raise `_saveVersion` in the same
  restore statement. I left it out because it changes what the restore drill's
  evidence means; it needs your OK.
- **A restore made outside this repo's tools** (a Postgres dump, a Railway
  volume or point-in-time restore) puts every save back with its backup
  counter. No code here can see that. It is safe for the server as long as the
  game server is restarted after the restore, which a database swap needs
  anyway: no server write survives the restart. The open-tab case above applies
  to it in the same way.
- The restore drill's evidence still reports the dataset as verified. The
  checksum is taken before the counters are raised, so it proves the copy, and
  the saves then differ from the backup by the counter only.
- Phase 1's detection counter (`observeSaveVersionStep`, uncommitted in the
  `game-audit-optimization-64283b` worktree) edits the same function. It is no
  longer needed once this lands, because a write that keeps its version is now
  safe. Drop it or expect a small merge conflict.
