# Data Retention Policy — Shinobi Journey

**Status:** Internal operational policy. Not user-facing legal advice.
**Owner:** Tyler Rill — Operator, Shinobi Journey · support@shinobijourney.com; see [Security Program](SECURITY_PROGRAM.md).
**Version:** 1.3 · **Last reviewed:** 2026-11-10 · **Review cadence:** at least annually and after any material change to what is collected.

This policy satisfies the written data-retention-policy requirement of the amended
US COPPA Rule (in full effect 22 Apr 2026) and supports GDPR/UK-GDPR storage-limitation
(Art. 5(1)(e)). The user-facing description of what is collected and why lives in the
[Privacy Policy](../shinobij.client/src/screens/LegalPage.tsx) (`/privacy`); this document
is the operational retention schedule and deletion process behind it.

## 1. Principles

- **Data minimization.** Collect only what the game needs to run, be fair, and stay secure.
- **Purpose limitation.** Each category below has a stated purpose; data is not repurposed (e.g. security signals are not fed into advertising — there is none).
- **Storage limitation.** Nothing personal is retained indefinitely "just in case." Ephemeral data self-expires via TTL; account data is deleted on account deletion; shared records that cannot be deleted are anonymized.
- **No advertising/tracking retention.** The client loads no analytics or ad trackers, so there is no behavioral profile to retain.

## 2. Where data lives

One Supabase Postgres table (`kv_store`, key→JSONB) is the system of record, reached only
by the server (`api/_storage.ts`). Hosted on Railway (compute) behind Cloudflare (TLS/CDN/WAF).
Sub-processors: Supabase, Railway, Cloudflare, and, when their features are enabled, OpenAI
(image generation and Make Model), Modal (Make Model compute) and Sentry (error reporting). See the
[Security Program](SECURITY_PROGRAM.md) §7 for the sub-processor list.

## 3. Retention schedule

Retention periods below reflect the TTLs and caps actually enforced in code (cited), not
aspirations. "While account active" means the data is kept as long as the account exists
and is removed by the deletion process in §5.

| Data | Purpose | Retention (enforced) |
| --- | --- | --- |
| Account credentials — scrypt password hash, session-revocation epoch (`auth:*`, `auth-session:*`) | Authentication | While account active; removed on deletion |
| Player session tokens (`x-player-token`) | Auth without re-running scrypt each request | **24h** TTL, self-expiring; revoked immediately on credential change (`api/_auth.ts`) |
| Admin session tokens | Admin auth | **12h** TTL (`api/_auth.ts`) |
| Character save (`save:<name>`) | Core gameplay/progression | While account active; removed on deletion |
| Player save snapshots — daily cron + manual (`save-snapshot:*`) | Corruption/rollback recovery | **90-day** TTL, auto-expiring (`api/cron/snapshot-saves.ts`, `api/admin/save-snapshot.ts`). A copy that still equals the live save has its TTL renewed nightly instead of being duplicated, so a past state is gone within 90 days of being superseded |
| Snapshot success marker | Backup-health monitoring | **180-day** TTL |
| Battle receipts (`receipt:*`) | Reward-dispute / debugging | **90-day** TTL (`api/_receipts.ts`) |
| Mission progress receipts | Anti-replay of reward claims | **14-day** TTL (`api/missions/record-progress.ts`) |
| Server-authoritative flow tokens — raid / expedition / combat-claim / arena lobby / story session / trade nonce / Google OAuth state | Anti-cheat sealed-reward flows | Short TTL: 5 min → 7 days depending on flow (see each `*-start` handler) |
| Player-trade settlement journals and recovery pointers (`economy-tx:player-trade:*`, `trade:pending:*`) — sender and recipient names, currency, amounts | Finishing an interrupted transfer exactly once; admin reconciliation | **90-day** TTL (`api/_economy-tx.ts`); a pointer is deleted as soon as its trade finishes (`api/player/_trade-settlement.ts`) |
| Moderation records — bans, silences, IP/fingerprint linkage (`mod:*`) | Safety, ban enforcement, repeat-abuse detection | Bans/silences expire at their set `until`. IP/fingerprint linkage rows (`mod:ip-v2:*`, `mod:by-ip-v2:*`, `mod:fp:*`, `mod:by-fp:*`) carry a **90-day** TTL, renewed each time the account is seen on that IP/fingerprint, so linkage ages out 90 days after last use (`api/admin/moderation.ts`). Rows written before 2026-10-15 have no expiry until that account is next seen and the row is rewritten; a dormant account's older rows stay until a one-off, throttled expiry backfill is run (not yet done). Legacy `mod:ip:*` / `mod:by-ip:*` rows are no longer written or read for linkage; they are removed by account deletion and the guest sweep rather than a bulk delete |
| Moderation audit log (`mod:audit`) | Staff accountability | Rolling **last 5,000** entries (`api/admin/moderation.ts`) |
| Domain audit logs (`audit:<domain>`) | Integrity/accountability (content, reward, sector, combat, legacy) | Rolling **last 5,000** per domain (`api/_audit.ts`) |
| Player abuse reports (`reports:queue`) | Safety triage (DSA/OSA) | Until resolved/removed by staff (`api/report.ts`); reporter identity retained with the report |
| Presence / online status (`presence:*`) | Show who is online | **~90s** TTL |
| Rate-limit counters (`ratelimit:*`) | Abuse/DoS prevention | ~2× the window (minutes), self-expiring (`api/_ratelimit.ts`) |
| Follows list (`friends:*`) | Social follow | **365-day** TTL, refreshed on use |
| Uploaded / AI-generated images (`shared:img:*`, `shared:imgfields:*`) | Display player/creator content | While referenced by a save/record; first-writer-wins ownership |
| Make Model private portrait copies, fitted descriptors and sheets | Screen, render and maintain an opted-in world model | The initial screening request expires after 15 minutes, and a sealed fit expires 10 minutes after it is issued if unused. After verified publication, cleanup releases the generation portrait copy and superseded fits and keeps the final fitted descriptor and sheet for maintenance. Revocation or account deletion releases those final inputs. Cleanup protects shared references and retries failed erasure (`api/avatar-model/read.ts`, `api/avatar-model/_private-cleanup.ts`). The profile portrait follows its own avatar lifecycle. |
| Make Model public sprite files and publication records | Deliver equipped models and reconcile provider work | Revocation or account deletion queues public file erasure and CDN purge. After the account is deleted, its files are confirmed erased and all provider costs are settled, the scheduled sweep removes ownership links and linked publication and model removal records. It retains a minimal erasure receipt and fields needed for billing reconciliation and aggregate operations metrics. The hosted erasure path and final record-retention schedule require release verification. |
| IP address + device fingerprint (security context) | Anti-sock-puppet, abuse investigation, rate-limit fairness | Treated as **security data**. Moderation linkage: **90 days** after last seen (see `mod:*` row). Per-player recent-IP stamps: **7-day** TTL (`api/_player-ips.ts`) |
| Client error diagnostics (Sentry, only if enabled) | Reliability | Per Sentry project retention (default ~90 days); `dataCollection` turns off player and request data (`shinobij.client/src/lib/sentry-runtime.ts`) |

## 4. Backups

- **Managed database backups:** provided by Supabase per the active plan (point-in-time / daily). These are Supabase's infrastructure backups; deletion requests are reconciled against them over the normal backup rotation rather than by reaching into a backup.
- **Operator exports (`scripts/kv-backup.mjs`):** a full `kv_store` dump, so it holds credentials hashes and IP linkage. It is encrypted at rest (AES-256-GCM, scrypt-derived key) whenever `KV_BACKUP_PASSPHRASE` is set, written owner-only (0600), and prints a loud warning when written unencrypted. Keep the passphrase out of the backup's storage location.
- **Application snapshot layer:** the 90-day `save-snapshot:*` copies above, for player-specific rollback.
- A record deleted from live storage may persist in a backup until that backup naturally rotates out; this is disclosed to users in the Privacy/Privacy-Request pages ("backups" caveat).

## 5. Deletion & data-subject requests

Process is described to users on the [Privacy Request](../shinobij.client/src/screens/LegalPage.tsx) page (`/privacy-request`). Operationally, a completed account deletion reviews and removes/anonymizes:

1. Credentials (`auth:*`) and the session epoch (`auth-session:*`) — revokes all tokens.
2. The character save (`save:<name>`) and any per-player side stores (follows, presence, receipts).
3. Public projections / roster references so the player stops appearing to others.
4. Uploaded content and generation prompts the player owns.
5. Security linkage indexes (`mod:ip`, `mod:fp`) — retained only where a lawful safety/fraud need exists, otherwise removed.
6. Shared records that cannot be deleted without corrupting other players' history (e.g. a battle both fought, clan-war logs) are **anonymized** (the departing name is scrubbed) rather than deleted.

Snapshots (`save-snapshot:*`) self-expire within 90 days of the deletion: the nightly renewal only touches copies that equal a live save, and a deleted account has none. Managed DB backups reconcile on their own rotation.

## 6. Children's data (COPPA)

The service is **not directed to children under 13** and states a 13+ minimum at sign-up and in the Terms. We do not knowingly collect personal information from under-13 users. **On discovering a under-13 account**, delete the account and its personal information promptly using §5, and record the action in the moderation audit log. Do not retain a under-13 account's data beyond what is needed to complete deletion.

## 7. Known gaps / roadmap (be honest here)

These are current limitations to close, not claims of compliance:

- **Deletion is request-based, not self-serve.** There is no one-click "delete my account" button yet; requests go through staff (`/privacy-request`). Consider adding a self-serve flow.
- **No automated inactivity purge.** Accounts persist while they exist; there is no job that deletes long-dormant accounts. Decide on (and document) an inactivity horizon if desired.
- **Sentry retention is config-dependent.** If Sentry is enabled in production, confirm/lower its retention and scrubbing settings to match this policy.
- **Sub-processor DPAs** must be in place (Security Program §7) for the transfers above to be covered.

_When any of these is resolved, update the relevant row above and bump the version + review date._
