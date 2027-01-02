/*
 * ═══════════════════════════════════════════════════════════════════════════
 *  Canonical save state-ownership manifest (P0-1).
 * ═══════════════════════════════════════════════════════════════════════════
 *
 * ONE definition per save field, tagged with the ownership category it has on
 * CURRENT main and the enforcement boundaries that consume it. Every list the
 * save sanitizer / projections used to hold as a separate literal is now
 * DERIVED from this table (see the exports at the bottom), so a field's
 * ownership story lives in exactly one place.
 *
 * This module records the truth as extracted in Phase 0
 * (docs/audits/state-ownership-audit.md) — it does NOT redesign ownership.
 * Behavior parity with the pre-extraction literals is pinned by
 * _ownership-golden-master.test.ts and _state-ownership-parity.test.ts.
 *
 * How to classify a NEW field: docs/architecture/state-ownership-contract.md.
 * The short version — add exactly one entry here; the ratchet test
 * (_state-ownership-ratchet.test.ts) fails if a high-risk field ships without
 * one. Ordering note: only the `public-char` boundary is order-sensitive (it
 * drives HTTP response key order); every other derived list feeds Sets,
 * delete-loops, or copy-loops whose targets persist to Postgres jsonb, where
 * key order is not preserved — membership is the contract there.
 */

/** Who may durably change the field, per current main. */
export type OwnershipCategory =
    /** Balance/rating/progression ledger — only server domain endpoints may raise it; the sanitizer re-asserts or clamps toward stored on generic saves. */
    | 'server-ledger'
    /** Domain state written only by dedicated server endpoints; the sanitizer copies the stored value over anything a generic save sends. */
    | 'server-owned'
    /** Claim stamp / latch / receipt that gates a payout; server writes it in the same save write as the payout. */
    | 'server-payout-stamp'
    /** Client-writable but numerically clamped, floored, or delta-capped by the sanitizer (compat headroom only while the strict ledger is switched off: STRICT_RAW_SAVE_LEDGER=0). */
    | 'server-clamped'
    /** Recomputed server-side from other validated fields; the client-sent value is ignored. */
    | 'derived'
    /** Client-owned gameplay state by design (payouts are guarded elsewhere, server-side). */
    | 'client-state'
    /** Free-form player preference; moderated/normalized but client-owned. */
    | 'client-preference'
    /** Cosmetic reference (preset ids, image refs); allowlisted or entitlement-gated. */
    | 'cosmetic-ref'
    /** Admin-authored global content living on the admin1/admin2 slots. */
    | 'shared-admin-content'
    /** Player-authored personal content (forged gear, saved bloodlines) — clamped/budgeted, never shared. */
    | 'personal-authored'
    /** Retired field kept only as rollback ballast; frozen to stored. */
    | 'deprecated'
    /** Must never exist at this scope on a player save; the sanitizer deletes it outright. */
    | 'forbidden';

/** Where the field lives. `pet` = per-entry fields of character.pets[]. */
export type FieldScope = 'top' | 'character' | 'pet';

/**
 * Enforcement boundaries — each tag corresponds to one derived list consumed
 * by api/save/[name].ts. A field may sit behind several boundaries.
 */
export type SaveBoundary =
    | 'strict-ledger-char'       // copied from stored on first save always; on every save in strict mode (the code default; STRICT_RAW_SAVE_LEDGER=0 turns it off)
    | 'always-ledger-char'       // copied from stored on EVERY save regardless of the flag
    | 'payout-char'              // claim stamps: copied from stored on every save
    | 'ledger-toplevel'          // top-level: stored copy wins on every non-first save
    | 'shared-admin-content'     // published from admin1/admin2 via the shared-content projection
    | 'public-char'              // exposed to any logged-in player (ORDER-SENSITIVE: response key order)
    | 'public-combat-toplevel'   // additionally exposed on a ?combatOnly=1 scouting read
    | 'combat-strip-char'        // removed from the owner's ?combatOnly=1 projection
    | 'combat-strip-toplevel'    // removed from the owner's ?combatOnly=1 projection (top level)
    | 'currency-zero-gain'       // per-save gain cap 0 — decreases pass, increases rejected
    | 'clan-points-char'         // server-issued clan point fields: stored copy wins
    | 'lifetime-counter-char'    // monotonic counter, client delta 0
    | 'server-mirror-char'       // copy-if-defined-else-delete from stored on every save
    | 'progression-entitlement-char' // copy-if-defined-else-delete from stored on non-first saves
    | 'server-array-ledger-char' // copy-if-array-else-delete from stored on every save
    | 'boolean-latch-char'       // kept only if stored === true
    | 'daily-claim-date-char'    // non-empty incoming must equal server UTC today, else reverted
    | 'monotonic-date-char'      // incoming may never move earlier than stored
    | 'forbidden-creator-char'   // deleted from character on every save
    | 'pet-identity';            // per-pet fields forced from the stored roster entry

export interface SaveFieldDef {
    readonly field: string;
    readonly scope: FieldScope;
    readonly category: OwnershipCategory;
    /** Domain label for humans and audits. */
    readonly domain: string;
    readonly boundaries: readonly SaveBoundary[];
    /** Why it is classified this way / which endpoint owns it, when not obvious. */
    readonly note?: string;
}

const f = (
    field: string,
    scope: FieldScope,
    category: OwnershipCategory,
    domain: string,
    boundaries: readonly SaveBoundary[],
    note?: string,
): SaveFieldDef => ({ field, scope, category, domain, boundaries, note });

/**
 * The contract. Sections are ordered so that the one order-sensitive derived
 * list (`public-char`) reads off in exactly its historical order; all other
 * derived lists inherit table order, which is not behavior (see header).
 */
export const SAVE_FIELD_CONTRACT: readonly SaveFieldDef[] = [
    f('starterWorldModel', 'character', 'server-owned', 'avatar-model', ['server-mirror-char', 'combat-strip-char'], 'Starter appearance is derived from the saved preset and survives a portrait change.'),
    f('playerModel', 'character', 'server-owned', 'avatar-model', ['server-mirror-char', 'combat-strip-char'], 'Equipped overworld asset and version are owned by model equip and moderation.'),
    f('playerModelSlots', 'character', 'server-owned', 'avatar-model', ['server-mirror-char', 'combat-strip-char'], 'Saved model slots are managed by model equip and moderation.'),
    f('playerModelOwnerId', 'character', 'server-owned', 'avatar-model', ['server-mirror-char', 'combat-strip-char'], 'Private model ownership survives credential changes and never transfers with a reused player name.'),
    f('sectorBuildings', 'character', 'server-owned', 'sector-buildings', ['server-mirror-char', 'combat-strip-char'], 'Building work escrow, witnessed records, daily caps and reward receipts are committed only by sector/buildings.'),
    f('brokerCertificates', 'character', 'server-owned', 'sunscar-broker', ['server-mirror-char', 'combat-strip-char'], 'Verified Rally and Caravan rewards grant certificates; Broker redemption spends one with its crate payout.'),
    f('brokerCrateLedger', 'character', 'server-owned', 'sunscar-broker', ['server-mirror-char', 'combat-strip-char'], 'Daily pull count and retry receipts commit with the stake/certificate debit and payout.'),
    f('residence', 'character', 'server-owned', 'village-home', ['server-mirror-char', 'combat-strip-char'], 'Private Home training budget, visit, journal and field guide.'),
    f('compactCase', 'character', 'server-owned', 'compact', ['server-mirror-char', 'combat-strip-char'], 'Private authored Compact campaign and operation state.'),
    f('resourceGathering', 'character', 'server-owned', 'resource-gathering', ['server-mirror-char', 'combat-strip-char'], 'Start spends its activity allowance, node charge and tool use; resolution co-writes skill XP, items and receipt.'),
    f('gatheringToolUses', 'character', 'server-owned', 'resource-gathering', ['server-mirror-char', 'combat-strip-char'], 'Only shop grants initialize tools; admitted resource attempts debit durability.'),
    f('sunscarCaravan', 'character', 'server-owned', 'sunscar-caravan', ['server-mirror-char', 'combat-strip-char'], 'Expedition choices, run bindings, daily entry, reputation and payout commit together.'),
    f('sunscarRally', 'character', 'server-owned', 'sunscar-rally', ['server-mirror-char', 'combat-strip-char'], 'Official race checkpoints, daily entry and championship payout commit together.'),
    f('sunscarExchangeReceipts', 'character', 'server-owned', 'sunscar-exchange', ['server-array-ledger-char', 'combat-strip-char'], 'Pending escrow and delivery receipts; cleared only after the permanent listing journal commits.'),
    // ── Identity & public profile (public-char order is load-bearing) ───────
    f('name', 'character', 'server-clamped', 'identity', ['public-char'], 'length-capped display name'),
    f('accountName', 'character', 'server-owned', 'identity', ['public-char', 'server-mirror-char'], 'Mutable public/login name; account-name endpoint only. name remains the stable account ID.'),
    f('level', 'character', 'derived', 'progression', ['public-char', 'strict-ledger-char'], 'recomputed from the validated stat ledger (applyDerivedLevel); client value ignored'),
    f('village', 'character', 'server-owned', 'identity', ['public-char'], 'locked; changes cross-validated (validateClanAndVillageIdentity)'),
    f('rank', 'character', 'server-owned', 'progression', ['public-char']),
    f('avatarImage', 'character', 'cosmetic-ref', 'cosmetics', ['public-char'], 'preset/own-reference free; custom values Patreon-gated'),
    f('specialty', 'character', 'server-owned', 'combat-loadout', ['public-char'], 'chosen at character creation; stored value wins on every later generic save'),
    f('storyProgress', 'character', 'server-owned', 'story', ['public-char'], 'clamped to stored; advanced only by story/settle'),
    f('riftFirstClears', 'character', 'server-owned', 'hollow-gate', ['combat-strip-char', 'server-mirror-char'], 'stamped only by verified rift completion'),
    f('riftQuestBossReceipt', 'character', 'server-owned', 'hollow-gate', ['combat-strip-char', 'server-mirror-char'], 'exact boss-to-completion bridge receipt'),
    f('hp', 'character', 'server-clamped', 'vitals', ['public-char'], 'clamped to maxHp'),
    f('maxHp', 'character', 'derived', 'vitals', ['public-char', 'strict-ledger-char']),
    f('chakra', 'character', 'server-clamped', 'vitals', ['public-char']),
    f('maxChakra', 'character', 'derived', 'vitals', ['public-char', 'strict-ledger-char']),
    f('stamina', 'character', 'server-clamped', 'vitals', ['public-char']),
    f('maxStamina', 'character', 'derived', 'vitals', ['public-char', 'strict-ledger-char']),
    f('customTitle', 'character', 'server-owned', 'titles', ['public-char'], 'moderated on set; non-first saves frozen to stored (profile-title endpoint writes it)'),
    f('hospitalized', 'character', 'server-clamped', 'vitals', ['public-char']),
    f('hospitalizedUntil', 'character', 'server-clamped', 'vitals', ['public-char'], 'timer window validated against stored'),
    f('hospitalizedAt', 'character', 'server-clamped', 'vitals', [], 'hospital timer bookkeeping, window-validated'),
    f('lastDischargeAt', 'character', 'server-clamped', 'vitals', [], 'discharge grace-window stamp'),
    f('pvpShieldUntil', 'character', 'server-owned', 'vitals', [], 'post-defeat raid shield; only PvP settlement and the sleeper KO write it, incoming value always ignored'),
    f('profession', 'character', 'server-owned', 'profession', ['public-char'], 'locked to stored; only /api/profession/choose sets it'),
    f('professionRank', 'character', 'derived', 'profession', ['public-char', 'strict-ledger-char', 'always-ledger-char'], 'recomputed from capped professionXp'),
    f('professionXp', 'character', 'server-ledger', 'profession', ['public-char', 'strict-ledger-char', 'always-ledger-char'], 'gains rejected; only server endpoints raise it'),
    f('professionRespecUsed', 'character', 'server-owned', 'profession', ['strict-ledger-char', 'always-ledger-char', 'combat-strip-char'], 'legacy audit latch from the retired free-change system'),

    // ── Wallet & currencies ─────────────────────────────────────────────────
    f('ryo', 'character', 'server-ledger', 'currency', ['strict-ledger-char', 'combat-strip-char'], 'generic saves re-assert stored (increase → 409); ALLOW_CLIENT_RYO_DECREASE=1 restores decrease-free'),
    f('bankRyo', 'character', 'server-ledger', 'currency', ['strict-ledger-char', 'always-ledger-char', 'combat-strip-char'], 'bank endpoints only'),
    f('lastBankInterestAt', 'character', 'server-payout-stamp', 'currency', ['payout-char', 'combat-strip-char']),
    f('honorSeals', 'character', 'server-ledger', 'currency', ['strict-ledger-char', 'currency-zero-gain', 'combat-strip-char']),
    f('fateShards', 'character', 'server-ledger', 'currency', ['strict-ledger-char', 'currency-zero-gain', 'combat-strip-char'], 'stored balance wins; non-strict legacy full stat reset may debit its server-validated exact cost'),
    f('chroniclePoints', 'character', 'server-ledger', 'currency', ['strict-ledger-char', 'currency-zero-gain', 'combat-strip-char'], 'Chronicle card currency — credited by card-clash/ai-move settle (Echoes of War, the Dungeon Card seal), the card-battle settlements in card-clash/_card-cp.ts (free-play, clan-war and sector-war duels, the sector garrison) and hollow-gate/card-settle, the duplicate-card conversion in card-clash/open-pack + shop/settle and the Ancient Chest duplicate card (world/open-chest), debited by card-clash/open-pack + shop/settle'),
    f('boneCharms', 'character', 'server-ledger', 'currency', ['strict-ledger-char', 'currency-zero-gain', 'combat-strip-char']),
    f('auraStones', 'character', 'server-ledger', 'currency', ['strict-ledger-char', 'currency-zero-gain', 'combat-strip-char']),
    f('auraDust', 'character', 'server-ledger', 'currency', ['strict-ledger-char', 'currency-zero-gain', 'combat-strip-char']),
    f('mythicSeals', 'character', 'server-ledger', 'currency', ['strict-ledger-char', 'currency-zero-gain', 'combat-strip-char']),
    f('hollowShards', 'character', 'server-ledger', 'currency', ['strict-ledger-char', 'currency-zero-gain', 'combat-strip-char']),
    f('tideCoins', 'character', 'server-ledger', 'currency', ['strict-ledger-char', 'currency-zero-gain', 'combat-strip-char'], 'Coast of Exiles faction currency (docs/coast-of-exiles-plan.md); earned and spent only through coast server endpoints'),

    // ── Stats & progression ledger ──────────────────────────────────────────
    f('xp', 'character', 'deprecated', 'progression', ['strict-ledger-char'], 'XP retired game-wide; frozen to stored as rollback ballast'),
    f('experience', 'character', 'deprecated', 'progression', ['strict-ledger-char'], 'legacy alias of xp; frozen to stored'),
    f('stats', 'character', 'server-ledger', 'progression', ['strict-ledger-char'], 'spend-only via preserveStatPointEntitlement'),
    f('unspentStats', 'character', 'server-ledger', 'progression', ['strict-ledger-char'], 'entitlement pool; spend-only'),
    f('totalStatsTrained', 'character', 'server-ledger', 'progression', ['strict-ledger-char', 'lifetime-counter-char', 'combat-strip-char']),
    f('rankTitle', 'character', 'derived', 'progression', ['strict-ledger-char'], 'derived with level'),
    f('auraSphereLevel', 'character', 'server-owned', 'progression', ['strict-ledger-char', 'progression-entitlement-char'], 'aura/feed endpoint'),
    f('hollowGateAttunement', 'character', 'server-owned', 'hollow-gate', ['strict-ledger-char', 'always-ledger-char', 'combat-strip-char'], 'attune endpoint only; ordinary saves preserve purchased ranks under every ledger rollout setting'),
    f('rankedRating', 'character', 'server-ledger', 'pvp', ['strict-ledger-char', 'always-ledger-char'], 'pvp/claim-rewards only; increases via save rejected'),
    f('petRankedRating', 'character', 'server-ledger', 'pets', ['strict-ledger-char', 'always-ledger-char'], 'pet/battle-result only; increases via save rejected'),
    f('rankedSeasonSettlementReceipts', 'character', 'server-payout-stamp', 'pvp', ['strict-ledger-char', 'always-ledger-char', 'combat-strip-char'], 'season reset and podium payout receipt persisted atomically in the ranked rollover save write'),
    f('serverSettlementReceipts', 'character', 'server-payout-stamp', 'receipts', ['always-ledger-char'], 'idempotency receipts written in the payout write'),
    f('playRewardPurchaseReceipts', 'character', 'server-payout-stamp', 'play-rewards', ['server-array-ledger-char', 'combat-strip-char'], 'Permanent purchase-token hashes co-written with repeatable Ryo reward credits and Play reward-box payouts.'),
    f('hollowGateExternalCredits', 'character', 'server-ledger', 'hollow-gate', ['always-ledger-char', 'combat-strip-char'], 'run-scoped external currency credits committed with the trusted wallet write; never accepted from a generic save'),
    f('settledHollowGateEventIds', 'character', 'server-payout-stamp', 'hollow-gate', ['strict-ledger-char', 'always-ledger-char', 'combat-strip-char'], 'applied event receipts co-written with the wallet; generic saves cannot erase or forge them'),
    f('settledHollowGateCombatIds', 'character', 'server-payout-stamp', 'hollow-gate', ['strict-ledger-char', 'always-ledger-char', 'combat-strip-char'], 'applied combat receipts co-written with the wallet; generic saves cannot erase or forge them'),
    f('hollowGatePendingOperation', 'character', 'server-payout-stamp', 'hollow-gate', ['strict-ledger-char', 'always-ledger-char', 'combat-strip-char'], 'co-written run-effect recovery proof; only trusted Hollow Gate handlers may advance it'),
    f('warDeclarationFundingReceipts', 'character', 'server-payout-stamp', 'village-war', ['strict-ledger-char', 'always-ledger-char', 'combat-strip-char'], 'non-evicting exact-once Honor Seal debit receipts co-written by the village-war declaration funding saga'),
    f('warMercenaryHireReceipts', 'character', 'server-payout-stamp', 'village-war', ['strict-ledger-char', 'always-ledger-char', 'combat-strip-char'], 'non-evicting exact-once Honor Seal intents and debit receipts co-written by the village-war mercenary saga'),
    f('pvpRewardSettlementReceipts', 'character', 'server-payout-stamp', 'pvp', ['strict-ledger-char', 'always-ledger-char', 'combat-strip-char'], 'time-retained per-battle PvP credit journal; atomically co-written with credits and preserved across generic saves'),
    f('petRankedSettlementStamp', 'character', 'server-payout-stamp', 'pets', ['strict-ledger-char', 'always-ledger-char', 'combat-strip-char'], 'dedicated per-save ranked rating receipt committed atomically with Elo/counters; generic saves must never add, replace, or clear it'),
    f('playerRankedSettlementStamp', 'character', 'server-payout-stamp', 'pvp', ['strict-ledger-char', 'always-ledger-char', 'combat-strip-char'], 'non-evicting per-match player-ranked settlement map committed atomically with Elo/counters; generic saves must never add, replace, or clear it'),
    f('vanguardRewardSettlementStamp', 'character', 'server-payout-stamp', 'pvp', ['strict-ledger-char', 'always-ledger-char', 'combat-strip-char'], 'single live exact-battle Vanguard outcome marker committed atomically with Seals/XP; replaced only after its external outcome is durable'),
    f('patreon', 'character', 'server-owned', 'entitlements', ['always-ledger-char'], 'signature-verified webhook only'),
    f('weaponElements', 'character', 'server-owned', 'equipment', ['always-ledger-char'], 'apply-elemental-core endpoint only'),
    f('petBreeding', 'character', 'server-owned', 'pets', ['always-ledger-char', 'strict-ledger-char', 'combat-strip-char'], 'public barn/nursery state; breeding endpoints only'),
    f('petBreedingMigrationVersion', 'character', 'server-owned', 'pets', ['always-ledger-char', 'strict-ledger-char', 'combat-strip-char'], 'owned-pet schema migration stamp'),
    f('petBreedingReceipts', 'character', 'server-payout-stamp', 'pets', ['always-ledger-char', 'strict-ledger-char', 'combat-strip-char'], 'durable start/hatch idempotency receipts'),
    f('petBreedingHatchReceipts', 'character', 'server-payout-stamp', 'pets', ['always-ledger-char', 'strict-ledger-char', 'combat-strip-char'], 'session-to-child hatch receipts'),
    f('petBreedingProgressReceipts', 'character', 'server-payout-stamp', 'pets', ['always-ledger-char', 'strict-ledger-char', 'combat-strip-char'], 'authoritative requirement-event dedupe receipts'),
    f('miraaWagerDate', 'character', 'server-payout-stamp', 'festival', ['always-ledger-char', 'strict-ledger-char', 'combat-strip-char'], 'daily Miraa quota date stamped by the wager settlement'),
    f('miraaWagerCount', 'character', 'server-payout-stamp', 'festival', ['always-ledger-char', 'strict-ledger-char', 'combat-strip-char'], 'daily Miraa quota count stamped only after an affordable wager is reserved'),
    f('levelLedgerMigrated', 'character', 'derived', 'progression', [], 'one-time ledger-migration latch, server-managed'),
    f('createdAt', 'character', 'server-owned', 'identity', ['combat-strip-char'], 'server-stamped on the first save, then immutable (anti-alt reference)'),

    // ── Claim stamps & payout latches ───────────────────────────────────────
    f('lastLoginRewardDate', 'character', 'server-payout-stamp', 'daily-login', ['payout-char']),
    f('loginStreak', 'character', 'server-payout-stamp', 'daily-login', ['payout-char']),
    f('academyChecklistClaimed', 'character', 'server-payout-stamp', 'academy', ['payout-char']),
    f('academyTrialClaimed', 'character', 'server-payout-stamp', 'academy', ['payout-char']),
    f('cardClashDailyWinDate', 'character', 'server-payout-stamp', 'card-clash', ['payout-char']),
    f('claimedWarCrateIds', 'character', 'server-payout-stamp', 'village-war', ['payout-char', 'server-array-ledger-char', 'combat-strip-char'], 'listed in BOTH the payout copy and the array-ledger copy — the payout copy (last) wins; duplication preserved from pre-manifest code'),
    f('claimedVillageAgendaDate', 'character', 'server-payout-stamp', 'village', ['payout-char', 'daily-claim-date-char', 'combat-strip-char'], 'date-lock also applies but the later payout copy supersedes it (preserved duplication)'),
    f('claimedMapControlDate', 'character', 'server-payout-stamp', 'village', ['payout-char', 'daily-claim-date-char', 'combat-strip-char'], 'same duplication as claimedVillageAgendaDate'),
    f('warGroundBountyDate', 'character', 'server-payout-stamp', 'village-war', ['payout-char', 'strict-ledger-char', 'always-ledger-char', 'combat-strip-char'], 'claim-rewards only; preserved exactly so clearing the daily stamp cannot reopen the bounty'),
    f('lastExpeditionClaimDate', 'character', 'server-payout-stamp', 'pets', ['payout-char', 'combat-strip-char']),
    f('expeditionsClaimedToday', 'character', 'server-payout-stamp', 'pets', ['payout-char', 'combat-strip-char']),
    f('expeditionStartAllowance', 'character', 'server-payout-stamp', 'pets', ['always-ledger-char', 'strict-ledger-char', 'combat-strip-char'], 'daily start allowance committed atomically with the expedition lease'),
    f('expeditionStartReceipts', 'character', 'server-payout-stamp', 'pets', ['server-array-ledger-char', 'strict-ledger-char', 'combat-strip-char'], 'durable expedition launch idempotency receipts'),
    f('petExpeditionLog', 'character', 'server-payout-stamp', 'pets', ['server-array-ledger-char', 'strict-ledger-char', 'combat-strip-char'], 'bounded server-authored expedition outcomes and exact replay receipts'),
    f('petEscortBonusReady', 'character', 'server-payout-stamp', 'pets', ['payout-char', 'combat-strip-char']),
    f('dailyHonorSealsEarned', 'character', 'server-payout-stamp', 'pvp', ['payout-char', 'combat-strip-char']),
    f('dailyHonorSealsByTarget', 'character', 'server-payout-stamp', 'pvp', ['payout-char', 'combat-strip-char']),
    f('vanguardDailyResetDate', 'character', 'server-payout-stamp', 'pvp', ['payout-char', 'combat-strip-char']),
    f('dailyDonatedSeals', 'character', 'server-payout-stamp', 'clan', ['payout-char', 'combat-strip-char']),
    f('dailyDonationDate', 'character', 'server-payout-stamp', 'clan', ['payout-char', 'combat-strip-char']),
    f('pendingCombatMissionClaims', 'character', 'server-payout-stamp', 'missions', ['payout-char'], 'durable combat-win claims queued by queue-combat-claim'),
    f('battleTowerClaimedRewards', 'character', 'server-payout-stamp', 'towers', ['payout-char', 'combat-strip-char']),
    f('battleTowerAssistRewardsClaimed', 'character', 'server-payout-stamp', 'towers', ['payout-char', 'combat-strip-char']),
    f('battleTowerMilestones', 'character', 'server-payout-stamp', 'towers', ['payout-char', 'combat-strip-char'], 'deduped story-Tower progression badge keys credited only with first-clear settlement; not wearable titles'),
    f('dailyBattleFloors', 'character', 'server-payout-stamp', 'towers', ['payout-char'], 'server-authoritative Battle Tower entry counter'),
    f('dailyBattleDate', 'character', 'server-payout-stamp', 'towers', ['payout-char'], 'server-authoritative Battle Tower entry day'),
    f('lastTaxDate', 'character', 'server-payout-stamp', 'village', ['payout-char']),

    // ── Server-mirrored redemption ledgers & counters (copy-if-defined) ─────
    f('serverExploreDate', 'character', 'server-owned', 'exploration', ['server-mirror-char'], 'world/explore only'),
    f('serverExploresToday', 'character', 'server-owned', 'exploration', ['server-mirror-char']),
    // Relic-survey wanderer quest (wq-relic-survey). `relicSurvey` is the SET of
    // biomes walked since the quest was accepted; `relicSurveyCount` is its length,
    // kept only so the counter-based quest machinery
    // (wandererQuestComplete → char[def.metric]) reads it with no new code path.
    // Both are server-mirrored: world/explore appends, quest accept resets, and a
    // client write is discarded — otherwise the objective could be forged outright.
    f('relicRosterVersion', 'character', 'server-owned', 'inventory', ['server-mirror-char', 'combat-strip-char'], 'one-time retired relic conversion stamp'),
    f('relicRewardLedger', 'character', 'server-owned', 'inventory', ['server-mirror-char', 'combat-strip-char'], 'bounded daily PvP/tower relic rolls and exact outcomes'),
    f('gearTierUnlocks', 'character', 'server-owned', 'inventory', ['server-mirror-char', 'combat-strip-char'], 'highest weapon and armor tier bought or crafted; unlocks that tier\'s gear step drops and only ever rises'),
    f('equippedNamedGear', 'character', 'server-owned', 'inventory', ['combat-strip-char'], 'named weapon and armor ids that have been equipped at least once; rebuilt on every save by api/save/_named-gear-equipped.ts (stored list plus what is worn now), never taken from the client, and the Sunscar Exchange refuses to list them'),
    f('relicSurvey', 'character', 'server-owned', 'exploration', ['server-mirror-char', 'combat-strip-char'], 'biomes surveyed since accept; world/explore appends, wanderer-quest accept resets'),
    f('relicSurveyCount', 'character', 'server-owned', 'exploration', ['server-mirror-char', 'combat-strip-char'], 'length mirror of relicSurvey so the numeric quest completion check needs no survey-specific branch'),
    f('pendingGatherFinds', 'character', 'server-owned', 'exploration', ['server-mirror-char', 'combat-strip-char']),
    f('redeemedGatherFinds', 'character', 'server-owned', 'exploration', ['server-mirror-char', 'combat-strip-char']),
    f('gatherIntroSeen', 'character', 'server-owned', 'exploration', ['server-mirror-char', 'combat-strip-char']),
    f('redeemedSectorExplorations', 'character', 'server-payout-stamp', 'exploration', ['server-mirror-char']),
    f('serverFreeDungeonProbeDate', 'character', 'server-owned', 'exploration', ['server-mirror-char'], 'dungeon/probe-free only'),
    f('serverFreeDungeonProbesToday', 'character', 'server-owned', 'exploration', ['server-mirror-char'], 'dungeon/probe-free only'),
    f('serverFreeDungeonProbeReceipts', 'character', 'server-owned', 'exploration', ['always-ledger-char', 'strict-ledger-char', 'combat-strip-char'], 'exact hit/miss dungeon probe receipts; dungeon/probe-free only'),
    f('serverChestDate', 'character', 'server-owned', 'exploration', ['server-mirror-char'], 'world/open-chest only'),
    f('serverChestsToday', 'character', 'server-owned', 'exploration', ['server-mirror-char']),
    f('redeemedAncientChests', 'character', 'server-payout-stamp', 'exploration', ['server-mirror-char']),
    f('unlockedAchievements', 'character', 'server-owned', 'achievements', ['server-mirror-char', 'combat-strip-char'], 'achievements/sync only'),
    f('achievementUnlockedAt', 'character', 'server-owned', 'achievements', ['server-mirror-char', 'combat-strip-char']),
    f('claimedAchievementRewards', 'character', 'server-payout-stamp', 'achievements', ['server-mirror-char']),
    f('earnedTitles', 'character', 'server-owned', 'titles', ['server-mirror-char'], 'achievement grants; feeds customTitle ownership checks'),
    f('endlessTowerRun', 'character', 'server-owned', 'endless-tower', ['server-mirror-char', 'combat-strip-char'], 'endless/run only'),
    f('endlessTowerBestWave', 'character', 'server-owned', 'endless-tower', ['server-mirror-char', 'combat-strip-char']),
    f('totalEndlessTowerWins', 'character', 'server-owned', 'endless-tower', ['server-mirror-char', 'lifetime-counter-char', 'combat-strip-char'], 'both mirrored and delta-0 clamped (mirror runs first; clamp is then a no-op) — preserved duplication'),
    f('dailyTowerXp', 'character', 'server-owned', 'endless-tower', ['server-mirror-char']),
    f('dailyEndlessRuns', 'character', 'server-owned', 'endless-tower', ['server-mirror-char']),
    f('dailyEndlessDate', 'character', 'server-owned', 'endless-tower', ['server-mirror-char']),
    f('redeemedEndlessActions', 'character', 'server-payout-stamp', 'endless-tower', ['server-mirror-char']),

    // ── Server array ledgers (copy-if-array) ────────────────────────────────
    f('redeemedTrainingTokens', 'character', 'server-payout-stamp', 'training', ['server-array-ledger-char']),
    f('redeemedJutsuTrainingActions', 'character', 'server-payout-stamp', 'training', ['server-array-ledger-char']),
    f('redeemedAiFightRewards', 'character', 'server-payout-stamp', 'missions', ['server-array-ledger-char']),
    f('aiFightRewardSettlements', 'character', 'server-payout-stamp', 'missions', ['always-ledger-char', 'strict-ledger-char', 'combat-strip-char'], 'token-horizon AI-fight settlement receipts and daily counters'),
    f('combatMissionClaimSettlements', 'character', 'server-payout-stamp', 'missions', ['always-ledger-char', 'strict-ledger-char', 'combat-strip-char'], 'run-bound combat mission payout and post-effect receipts'),
    f('worldAiChainWins', 'character', 'server-owned', 'world-combat', ['always-ledger-char', 'strict-ledger-char', 'combat-strip-char'], 'sealed World encounter chain-win proofs; report-ai-fight only'),
    f('worldAiChainHeals', 'character', 'server-owned', 'world-combat', ['always-ledger-char', 'strict-ledger-char', 'combat-strip-char'], 'replay-safe inter-wave heal receipts; ai-fight-start only'),
    f('worldAiContextWins', 'character', 'server-owned', 'world-combat', ['always-ledger-char', 'strict-ledger-char', 'combat-strip-char'], 'boss/target context win proofs prevent duplicate pre-turn-in farming'),
    f('worldAiPendingChain', 'character', 'server-owned', 'world-combat', ['always-ledger-char', 'strict-ledger-char', 'combat-strip-char'], 'durable next-wave instruction for lost-response/reload recovery'),
    f('worldAiPendingOutcome', 'character', 'server-owned', 'world-combat', ['always-ledger-char', 'strict-ledger-char', 'combat-strip-char'], 'durable final World outcome/reward reconciliation instruction'),
    f('serverHuntTrails', 'character', 'server-owned', 'hunter-guild', ['always-ledger-char', 'strict-ledger-char', 'combat-strip-char'], 'authoritative hunt quality/choice/pack lifecycle; hunt-trail and report-ai-fight only'),
    f('serverFieldMissionRuns', 'character', 'server-owned', 'missions', ['always-ledger-char', 'strict-ledger-char', 'combat-strip-char'], 'authoritative field-mission acceptance nonce; field-trail and claim-mission only'),
    f('raidProgressionSettlements', 'character', 'server-payout-stamp', 'missions', ['always-ledger-char', 'strict-ledger-char', 'combat-strip-char'], 'exact raid proof to field/Vanguard/Legacy progression settlement'),
    f('redeemedShopPurchases', 'character', 'server-payout-stamp', 'shop', ['server-array-ledger-char']),
    f('redeemedShopSales', 'character', 'server-payout-stamp', 'shop', ['server-array-ledger-char']),
    f('redeemedCrafts', 'character', 'server-payout-stamp', 'crafting', ['server-array-ledger-char']),
    f('redeemedNamedForges', 'character', 'server-payout-stamp', 'crafting', ['server-array-ledger-char']),
    f('redeemedSchematicBuilds', 'character', 'server-payout-stamp', 'crafting', ['server-array-ledger-char']),
    f('redeemedTebexPurchases', 'character', 'server-payout-stamp', 'shop', ['server-array-ledger-char'], 'Tebex transaction id credited exactly once by the purchase webhook'),
    f('tournamentWinReceipts', 'character', 'server-payout-stamp', 'tournament', ['server-array-ledger-char', 'strict-ledger-char', 'combat-strip-char'], 'official tournament id credited exactly once by full-admin finalization'),
    f('redeemedStoryBattles', 'character', 'server-payout-stamp', 'story', ['server-array-ledger-char']),
    f('redeemedPetEncounters', 'character', 'server-payout-stamp', 'pets', ['server-array-ledger-char']),
    f('claimedCreatorEvents', 'character', 'server-payout-stamp', 'events', ['server-array-ledger-char']),
    f('redeemedCardClashAiSessions', 'character', 'server-payout-stamp', 'card-clash', ['server-array-ledger-char'], 'P0-2: per-session AI-match payout receipts (card-clash/ai-move settle)'),
    f('echoesOfWar', 'character', 'server-owned', 'card-clash', ['server-mirror-char', 'combat-strip-char'], 'Echoes of War campaign record (per-encounter wins + first-clear stamps) — card-clash/ai-move echoes settle only'),
    f('echoesWitnessChoices', 'character', 'server-owned', 'card-clash', ['server-mirror-char', 'combat-strip-char'], 'Echoes of War witness decisions — bounded, first-answer-wins records written only by card-clash/echoes-witness'),
    f('keeperPath', 'character', 'server-owned', 'card-clash', ['server-mirror-char', 'combat-strip-char'], "Keeper's Path run and record (map, Resolve, boons, clears, daily pay stamp) -- card-clash/keeper-run and the ai-move settle only"),
    f('hallLadder', 'character', 'server-owned', 'card-clash', ['server-mirror-char', 'combat-strip-char'], 'Card Hall ladder record (bouts cleared, in order) -- card-clash/ai-move settle only'),
    f('echoesStorySeen', 'character', 'client-state', 'card-clash', [], 'Echoes of War story-seen display flags — cosmetic, client-owned'),
    f('redeemedPetRankedMatchTokens', 'character', 'server-payout-stamp', 'pets', ['server-array-ledger-char'], 'exact-once ranked pet rating and witness settlement'),
    f('chroniclePetWitnesses', 'character', 'server-owned', 'cards', ['server-array-ledger-char'], 'pet arena recognition provenance; grants fixed Living Witness cards'),
    f('chroniclePetArenaProgressReceipts', 'character', 'server-owned', 'cards', ['server-array-ledger-char'], 'bounded server-authored Living Witness progress receipts for exact settlement replay'),

    // ── One-time boolean latches ────────────────────────────────────────────
    f('academySparClaimed', 'character', 'server-payout-stamp', 'academy', ['boolean-latch-char'], 'story/settle'),
    f('firstContract', 'character', 'server-owned', 'academy', ['server-mirror-char', 'combat-strip-char'], 'First independent activity journal; no reward entitlement'),
    f('starterPetClaimed', 'character', 'server-payout-stamp', 'pets', ['boolean-latch-char']),
    f('starterCardsClaimed', 'character', 'server-payout-stamp', 'card-clash', ['boolean-latch-char'], 'card-clash/claim-starter'),

    // ── Progression entitlements (non-first-save stored copy) ───────────────
    f('redeemedAuraFeeds', 'character', 'server-payout-stamp', 'progression', ['progression-entitlement-char']),
    f('battleTowerAscension', 'character', 'server-owned', 'towers', ['progression-entitlement-char']),
    f('rankedSeasonsWon', 'character', 'server-owned', 'pvp', ['progression-entitlement-char']),
    f('weeklyBossKills', 'character', 'server-owned', 'weekly-boss', ['progression-entitlement-char', 'combat-strip-char']),
    f('defeatedAiIds', 'character', 'server-owned', 'missions', ['progression-entitlement-char', 'combat-strip-char']),
    f('hunterRank', 'character', 'server-owned', 'hunter-guild', ['progression-entitlement-char', 'combat-strip-char'], 'hunter/rank-up only'),
    f('redeemedHunterRanks', 'character', 'server-payout-stamp', 'hunter-guild', ['progression-entitlement-char']),
    f('apexWeekClaimed', 'character', 'server-payout-stamp', 'hunter-guild', ['progression-entitlement-char'], 'latest paid week on the Apex contract'),
    f('element', 'character', 'server-owned', 'progression', ['progression-entitlement-char'], 'awakening rolls only'),
    f('elements', 'character', 'server-owned', 'progression', ['progression-entitlement-char']),
    f('claimedAwakenings', 'character', 'server-payout-stamp', 'progression', ['progression-entitlement-char']),
    f('redeemedAwakeningActions', 'character', 'server-payout-stamp', 'progression', ['progression-entitlement-char']),
    f('elderFocus', 'character', 'server-owned', 'village', ['progression-entitlement-char', 'combat-strip-char']),
    f('activeDungeonRun', 'character', 'server-owned', 'hollow-gate', ['progression-entitlement-char']),
    f('redeemedDungeonRuns', 'character', 'server-payout-stamp', 'hollow-gate', ['progression-entitlement-char']),
    f('redeemedHollowGateRuns', 'character', 'server-payout-stamp', 'hollow-gate', ['progression-entitlement-char']),
    f('redeemedPetBattleTokens', 'character', 'server-payout-stamp', 'pets', ['progression-entitlement-char']),
    f('petShowdownAdmission', 'character', 'server-owned', 'pets', ['strict-ledger-char', 'always-ledger-char', 'combat-strip-char'], 'server-owned pending paid arena session; committed with its sealed combat and one-use item spend'),
    f('redeemedPetExpeditionTokens', 'character', 'server-payout-stamp', 'pets', ['progression-entitlement-char']),
    f('claimedServerMissions', 'character', 'server-payout-stamp', 'missions', ['progression-entitlement-char'], 'mission receipts including the two payable Apex weeks'),
    f('boneCharmClaimDays', 'character', 'server-payout-stamp', 'missions', ['progression-entitlement-char'], 'UTC day Bone Charms were last paid, per claim type (owner ruling 2026-11-29)'),
    f('petTrainingDustBoosts', 'character', 'server-payout-stamp', 'pets', ['progression-entitlement-char'], 'Aura Dust training hastes used today (owner ruling 2026-11-29)'),
    f('redeemedPetGauntletRuns', 'character', 'server-payout-stamp', 'pets', ['progression-entitlement-char']),
    f('petGauntletRewardDate', 'character', 'server-payout-stamp', 'pets', ['progression-entitlement-char']),
    f('petGauntletRewardCount', 'character', 'server-payout-stamp', 'pets', ['progression-entitlement-char']),
    f('petGauntletPremiumDate', 'character', 'server-payout-stamp', 'pets', ['progression-entitlement-char']),
    f('petGauntletFateClaimed', 'character', 'server-payout-stamp', 'pets', ['progression-entitlement-char']),
    f('petGauntletBoneClaimed', 'character', 'server-payout-stamp', 'pets', ['progression-entitlement-char']),
    f('petGauntletEntryDate', 'character', 'server-payout-stamp', 'pets', ['progression-entitlement-char']),
    f('petGauntletEntryCount', 'character', 'server-payout-stamp', 'pets', ['progression-entitlement-char']),
    f('redeemedWandererQuests', 'character', 'server-payout-stamp', 'wanderers', ['progression-entitlement-char']),
    f('redeemedWandererAmbushes', 'character', 'server-payout-stamp', 'wanderers', ['progression-entitlement-char']),
    f('wandererAmbushRewardDate', 'character', 'server-payout-stamp', 'wanderers', ['progression-entitlement-char']),
    f('wandererAmbushRewardCount', 'character', 'server-payout-stamp', 'wanderers', ['progression-entitlement-char']),
    f('redeemedQuestbookRuns', 'character', 'server-payout-stamp', 'wanderers', ['progression-entitlement-char']),
    f('storyReckoningRewardDate', 'character', 'server-payout-stamp', 'story', ['progression-entitlement-char']),
    f('storyReckoningRewardCount', 'character', 'server-payout-stamp', 'story', ['progression-entitlement-char']),
    f('redeemedStoryReckonings', 'character', 'server-payout-stamp', 'story', ['progression-entitlement-char']),
    f('storyFieldRecords', 'character', 'server-owned', 'story', ['progression-entitlement-char', 'combat-strip-char'], 'bounded field-route decisions; sector/story-reckoning only'),
    f('activeStoryReckoning', 'character', 'server-owned', 'story', ['progression-entitlement-char', 'combat-strip-char'], 'active mirror of the sealed reckoning; preserved through stale or partial autosaves'),
    f('storyVillage', 'character', 'server-owned', 'story', [], 'the home village on the first save; stored value (else the stored home village) wins afterwards. Gates own-village story reckonings (sector/_story-reckoning.ts) and seeds interlude/road story records'),
    f('villageUpgrades', 'character', 'server-clamped', 'village', [], 'MIRROR of the SHARED village-state .upgrades (village upgrades are village-wide infrastructure bought from the treasury seal pool, api/village/_upgrade.ts); cross-validated against game:village-state:<slug> whenever it changes. Drives bank interest, mission rewards, shop discount, training rate and more'),

    // ── Lifetime / leaderboard counters (client delta 0) ────────────────────
    f('elderWinDays', 'character', 'server-owned', 'village', ['server-mirror-char', 'combat-strip-char'], 'Verified combat wins by UTC day and village; council elections use the completed 30-day term'),
    f('elderRankedWinReceipts', 'character', 'server-owned', 'village', ['server-mirror-char', 'combat-strip-char'], 'Ranked win election credit replay protection'),
    f('villageMerit', 'character', 'server-owned', 'village', ['server-mirror-char', 'combat-strip-char'], 'Kage-challenge gate (KAGE_MIN_MERIT); credited only by the daily agenda, map control, village treasury donations, Anbu cache turn-ins and war crates, and reset by a village transfer; never accepted from a generic save'),
    f('totalPvpKills', 'character', 'server-owned', 'counters', ['lifetime-counter-char', 'combat-strip-char']),
    f('totalAiKills', 'character', 'server-owned', 'counters', ['lifetime-counter-char', 'combat-strip-char']),
    f('totalVillageRaids', 'character', 'server-owned', 'counters', ['lifetime-counter-char', 'combat-strip-char']),
    f('warsWon', 'character', 'server-owned', 'counters', ['lifetime-counter-char']),
    f('warMvpCount', 'character', 'server-owned', 'counters', ['lifetime-counter-char']),
    f('lifetimeWarDamage', 'character', 'server-owned', 'counters', ['lifetime-counter-char']),
    f('monthlyPvpKills', 'character', 'server-owned', 'counters', ['lifetime-counter-char', 'combat-strip-char']),
    f('dailyAiKills', 'character', 'server-owned', 'counters', ['lifetime-counter-char', 'combat-strip-char']),
    f('totalPetWins', 'character', 'server-owned', 'counters', ['lifetime-counter-char', 'combat-strip-char']),
    f('battleTowerRecords', 'character', 'server-owned', 'towers', ['server-mirror-char', 'combat-strip-char'], 'towers/settle only'),
    f('battleTowerBestFloor', 'character', 'server-owned', 'towers', ['server-mirror-char', 'lifetime-counter-char', 'combat-strip-char'], 'towers/settle only; mirror before the numeric clamp so malformed client values cannot erase confirmed progress'),
    f('battleTowerRating', 'character', 'server-owned', 'towers', ['server-mirror-char', 'lifetime-counter-char', 'combat-strip-char'], 'mirror before the numeric clamp so malformed client values cannot erase the stored rating'),
    f('battleTowerClearedFloors', 'character', 'server-owned', 'towers', ['server-mirror-char', 'combat-strip-char'], 'towers/settle only; confirmed clears also authorize free Story replays'),
    f('totalTournamentsCompleted', 'character', 'server-owned', 'counters', ['lifetime-counter-char', 'combat-strip-char']),
    f('totalTilesExplored', 'character', 'server-owned', 'exploration', ['lifetime-counter-char', 'combat-strip-char']),
    f('hollowGateWardenKills', 'character', 'server-owned', 'hollow-gate', ['lifetime-counter-char', 'combat-strip-char']),
    f('hollowGateDeepestFloor', 'character', 'server-owned', 'hollow-gate', ['server-mirror-char', 'lifetime-counter-char', 'combat-strip-char'], 'hollow-gate/descend only; the Deepest Floor record and its leaderboard'),
    f('hollowGateDepthMilestones', 'character', 'server-owned', 'hollow-gate', ['server-mirror-char', 'combat-strip-char'], 'hollow-gate/descend only; receipts for the one-time floor 10/15/20 rewards'),
    f('rankedWins', 'character', 'server-owned', 'pvp', ['lifetime-counter-char', 'combat-strip-char']),
    f('rankedLosses', 'character', 'server-owned', 'pvp', ['lifetime-counter-char', 'combat-strip-char']),
    f('villageWarMissionsCompleted', 'character', 'server-owned', 'village-war', ['lifetime-counter-char', 'combat-strip-char']),
    // Every war mission ever claimed. villageWarMissionsCompleted above is a
    // DAILY count (2 a day at most), so the War Veteran achievement reads this.
    f('villageWarMissionsLifetime', 'character', 'server-owned', 'village-war', ['lifetime-counter-char', 'combat-strip-char']),
    f('totalMissionsCompleted', 'character', 'server-owned', 'counters', ['lifetime-counter-char', 'combat-strip-char']),
    f('cardClashWins', 'character', 'server-owned', 'card-clash', ['lifetime-counter-char']),
    f('cardClashLosses', 'character', 'server-owned', 'card-clash', ['lifetime-counter-char']),
    f('cardClashDraws', 'character', 'server-owned', 'card-clash', ['lifetime-counter-char']),

    // ── Clan ────────────────────────────────────────────────────────────────
    f('clanPoints', 'character', 'server-owned', 'clan', ['clan-points-char', 'combat-strip-char']),
    f('weeklyClanPoints', 'character', 'server-owned', 'clan', ['clan-points-char', 'combat-strip-char']),
    f('weeklyClanPointsWeek', 'character', 'server-owned', 'clan', ['clan-points-char', 'combat-strip-char']),
    f('lifetimeClanPoints', 'character', 'server-owned', 'clan', ['clan-points-char', 'combat-strip-char']),
    f('clanPointHistory', 'character', 'server-owned', 'clan', ['clan-points-char', 'combat-strip-char']),
    f('clanExchangePurchases', 'character', 'server-payout-stamp', 'clan', ['clan-points-char', 'combat-strip-char']),
    // Clan scroll uses spent per clan win (api/clan/_clan-scroll-uses.ts): only the
    // tower action endpoint writes it, so the stored copy wins over any client save.
    f('clanScrollUses', 'character', 'server-owned', 'clan', ['clan-points-char', 'combat-strip-char']),
    // The ISO week a clan objective last paid this member Fate Shards
    // (api/clan/_objective-payout.ts, owner ruling D2: at most once a week).
    f('clanObjectiveShardWeek', 'character', 'server-owned', 'clan', ['clan-points-char', 'combat-strip-char']),
    f('clanExchangeSettlements', 'character', 'server-payout-stamp', 'clan', ['always-ledger-char', 'strict-ledger-char', 'combat-strip-char'], 'time-retained co-written Clan Exchange debit evidence'),
    f('clanMissionPointReceipts', 'character', 'server-payout-stamp', 'clan', ['always-ledger-char', 'strict-ledger-char', 'combat-strip-char'], 'weekly clan mission credit evidence independent of the short display history'),
    f('clanWarRewardReceipts', 'character', 'server-payout-stamp', 'clan', ['always-ledger-char', 'strict-ledger-char', 'combat-strip-char'], 'campaign match and victory rewards co-written with personal credit; independent of display history'),
    f('mentorRewardReceipts', 'character', 'server-payout-stamp', 'clan', ['always-ledger-char', 'strict-ledger-char', 'combat-strip-char'], 'co-written mentor milestone payout receipts (api/clan/_mentor-settlement.ts); kept until the sensei record finalizes the batch'),
    f('clanDonationXp', 'character', 'server-payout-stamp', 'clan', ['always-ledger-char', 'strict-ledger-char', 'combat-strip-char'], 'UTC day (non-ryo) and ISO week (every kind) donation XP reserved atomically with a clan donation debit; pending credits consume quota too'),
    f('clan', 'character', 'server-clamped', 'clan', [], 'cross-validated against save:clan-<slug> (validateClanAndVillageIdentity)'),
    f('clanUpgradeLevels', 'character', 'server-clamped', 'clan', [], 'mirror of the canonical clan record .upgrades; cross-validated against save:clan-<slug> whenever it changes (validateClanAndVillageIdentity). Server reads it for shop/card-pack/hospital discounts AND the sealed training stat gain, so a client-authored value would mint progression'),
    f('clanDoctrine', 'character', 'server-clamped', 'clan', [], 'mirror of the canonical clan record .doctrine; same cross-validation and the same reason — it feeds trainingBonusPct'),
    f('clanBeastBoost', 'character', 'server-clamped', 'clan', [], 'mirror of the canonical clan record .beastSeal ({tails, until}); same cross-validation as clanUpgradeLevels. It raises every built clan building by its tails in the same server reads, so a client-authored value would mint progression'),
    f('clanFounder', 'character', 'server-clamped', 'clan', [], 'cross-validated; gates seal-pool distribution'),
    f('clanBattleContrib', 'character', 'server-clamped', 'clan', ['combat-strip-char'], 'monthly counter: absMax+delta caps (MONTHLY_CLAN_CONTRIB_CAPS)'),
    f('clanEventContrib', 'character', 'server-clamped', 'clan', ['combat-strip-char'], 'monthly counter caps'),
    f('clanMissionContrib', 'character', 'server-clamped', 'clan', ['combat-strip-char'], 'monthly counter caps'),
    f('clanContribMonth', 'character', 'server-owned', 'clan', ['server-mirror-char', 'combat-strip-char'], 'the server writers (api/_clan-contrib-month.ts) own the month paired with the clan counters; a client-written stamp relabelled last month\'s totals as this month\'s and paid the clan missions again'),

    // ── Daily reset stamps & daily counters ─────────────────────────────────
    f('lastDailyReset', 'character', 'server-clamped', 'dailies', ['monotonic-date-char', 'combat-strip-char'], 'monotonic-forward; gates same-day floors'),
    f('lastHuntReset', 'character', 'server-clamped', 'dailies', ['monotonic-date-char'], 'monotonic-forward'),
    f('dailyMissionsCompleted', 'character', 'server-clamped', 'dailies', ['combat-strip-char'], 'floored at stored within the same UTC day'),
    f('dailyHuntsCompleted', 'character', 'server-clamped', 'dailies', [], 'floored at stored within the same UTC day'),
    f('dailyHollowGateRuns', 'character', 'server-clamped', 'hollow-gate', [], 'floored at stored within the same UTC day'),
    f('dailyPetWins', 'character', 'server-clamped', 'dailies', ['combat-strip-char'], 'floored at stored within the same UTC day; bounds the pet-arena ryo faucet'),
    f('dailyTilesExplored', 'character', 'client-state', 'dailies', ['combat-strip-char']),
    f('dailyFateSpins', 'character', 'server-clamped', 'dailies', ['combat-strip-char'], 'floored at stored within the same UTC day; bounds the free Sunscar Fate Dice (api/festival/sunscar.ts)'),
    f('pvpKillMonth', 'character', 'server-owned', 'pvp', ['server-mirror-char', 'combat-strip-char'], 'PvP settlement owns the month paired with monthlyPvpKills; clients cannot roll old kills into a new Anbu month'),
    f('villageWarMissionDate', 'character', 'server-payout-stamp', 'village-war', ['strict-ledger-char', 'always-ledger-char', 'combat-strip-char'], 'server-owned daily war-ground progress day; claim-rewards and village war-mission only'),
    f('villageWarRaidProgress', 'character', 'server-payout-stamp', 'village-war', ['strict-ledger-char', 'always-ledger-char', 'combat-strip-char'], 'server-owned war-ground progress; cannot be forged through generic save'),
    f('professionChosenAt', 'character', 'server-owned', 'profession', ['server-mirror-char', 'combat-strip-char'], 'profession choice generation; only /api/profession/choose advances it, including scroll changes'),
    // Village Stores per-player daily counters (api/_village-stores.ts): written
    // only by the cafeteria cook + treasury donate endpoints under the save lock.
    f('rationsCookedDate', 'character', 'server-owned', 'village-stores', ['server-mirror-char', 'combat-strip-char'], 'UTC day of the cook counter'),
    f('rationsCookedToday', 'character', 'server-owned', 'village-stores', ['server-mirror-char', 'combat-strip-char'], 'rations cooked today (cap 40)'),
    f('storesDonatedDate', 'character', 'server-owned', 'village-stores', ['server-mirror-char', 'combat-strip-char'], 'UTC day of the donation counters'),
    f('rationsDonatedToday', 'character', 'server-owned', 'village-stores', ['server-mirror-char', 'combat-strip-char'], 'rations donated today (cap 40)'),
    f('craftPointsDonatedToday', 'character', 'server-owned', 'village-stores', ['server-mirror-char', 'combat-strip-char'], 'craft points donated today (cap 1,500)'),
    // Seal and charm donation value counted toward Village Merit today
    // (shared/treasury-donation-split.ts); written only by the village treasury donate.
    f('villageRareMeritDate', 'character', 'server-owned', 'village', ['server-mirror-char', 'combat-strip-char'], 'UTC day of the seal/charm merit allowance'),
    f('villageRareMeritToday', 'character', 'server-owned', 'village', ['server-mirror-char', 'combat-strip-char'], 'seal/charm ryo-value counted toward Village Merit today (cap 10,000)'),

    // ── Inventory, equipment, jutsu, pets ───────────────────────────────────
    f('inventory', 'character', 'server-clamped', 'inventory', ['combat-strip-char'], 'all modes conserve stored inventory + stack entitlement; net-new items require an authoritative endpoint'),
    f('itemStacks', 'character', 'server-clamped', 'inventory', ['combat-strip-char'], 'same regime as inventory'),
    f('equipment', 'character', 'server-clamped', 'equipment', [], 'enforceEquipmentOwnership on every save: slot whitelist, ownership, slot-kind'),
    f('equippedJutsuIds', 'character', 'server-clamped', 'combat-loadout', [], 'capped at maxLoadout; strict: must be learned'),
    f('rankedFormatWeaponId', 'character', 'server-owned', 'combat-loadout', [], 'locked to stored; only api/pvp/ranked-format-weapon.ts sets it (must be one of RANKED_FORMAT_LEGENDARY_WEAPON_IDS)'),
    f('jutsuMastery', 'character', 'server-owned', 'jutsu', [], 'training and PvP settlement only'),
    f('jutsu', 'character', 'deprecated', 'jutsu', ['strict-ledger-char', 'always-ledger-char'], 'legacy loadout snapshot: frozen to the stored copy for migration only; new clients persist equippedJutsuIds'),
    f('pets', 'character', 'server-owned', 'pets', [], 'roster additions only via the dedicated pet endpoints (starter, wild binding, breeding hatch, befriend, Exchange); a generic save never adds a pet (I-2); identity forced per pet-identity boundary'),
    f('activePetId', 'character', 'server-clamped', 'pets', [], 'must reference an owned pet (strict branch)'),
    f('activePetId2v2', 'character', 'server-clamped', 'pets', [], 'must reference an owned pet (strict branch)'),
    f('tileCards', 'character', 'server-owned', 'cards', ['combat-strip-char'], 'ordinary saves retain the stored collection, including packs and settled trades'),
    f('savedTileDeck', 'character', 'client-state', 'cards', ['combat-strip-char']),
    f('cardClashDeck', 'character', 'server-clamped', 'card-clash', [], 'validated against owned cards'),
    f('cardClashTutorialVersion', 'character', 'client-preference', 'card-clash', [], 'tutorial-seen marker'),
    f('savedBloodlines', 'character', 'personal-authored', 'bloodlines', [], 'legacy character-scope mirror seeded by the first-save baseline; the live copy is the TOP-LEVEL savedBloodlines'),
    f('battleHistory', 'character', 'client-state', 'combat', ['combat-strip-char'], 'size-capped'),
    f('hollowGateRun', 'character', 'server-clamped', 'hollow-gate', ['combat-strip-char'], 'presentation is shape-bounded; an active stored server token cannot be cleared, replaced or marked completed by generic save'),
    f('lastHollowGateStart', 'character', 'server-owned', 'hollow-gate', ['combat-strip-char'], 'idempotency marker for lost start responses'),
    f('hollowGateIntroSeen', 'character', 'client-preference', 'hollow-gate', ['combat-strip-char']),

    // ── Titles / legacy / server vaults ─────────────────────────────────────
    f('eraJourneys', 'character', 'server-owned', 'eras', ['server-mirror-char', 'combat-strip-char'], 'Permanent campaigns and chapters; journey admission/completion and mission, Gate, Tower settlements write server proof.'),
    f('serverTitles', 'character', 'server-owned', 'titles', [], 'era grants; stored copy always wins'),
    f('coastBadges', 'character', 'server-owned', 'quest-lines', [], 'achievement ids earned by finishing a Rounds tier; written at the quest-line claim (api/quests/_engine.ts) and with a Warlord trial title (api/coast/_warlord.ts); the coast achievement rules read nothing else'),
    f('firstPactAuraPaid', 'character', 'server-payout-stamp', 'first-pact', ['server-mirror-char', 'combat-strip-char'], 'which First Pact Aura Stone parts (crossing, every writ, Vale Stable) first-pact/state has paid; written with the payout'),
    f('firstPactSealGift', 'character', 'server-payout-stamp', 'first-pact', ['server-mirror-char', 'combat-strip-char'], 'Fen has given this account its three Worn Beast Seals; first-pact/state writes it with the seals'),
    f('firstPactJourneyTraining', 'character', 'server-payout-stamp', 'first-pact', ['server-mirror-char', 'combat-strip-char'], 'Winning owned companions, deferred Sanctuary training, and settled per-pet level receipts.'),
    f('firstPactHospitalReturn', 'character', 'server-owned', 'first-pact', ['server-mirror-char', 'combat-strip-char'], 'Admitting road battle and its matching hospital discharge.'),
    f('legacy', 'character', 'server-owned', 'legacy', [], 'legacy endpoints only; stored copy always wins'),
    f('avatarBanner', 'character', 'server-owned', 'titles', ['server-mirror-char'], 'free banner selection via player/profile-title against verified achievements'),
    f('customTitleStyle', 'character', 'cosmetic-ref', 'titles', [], 'allowlisted when legacy live; non-first saves frozen to stored'),
    f('customTitleIcon', 'character', 'cosmetic-ref', 'titles', [], 'same as customTitleStyle'),
    f('masterySpec', 'character', 'server-owned', 'profession', [], 'non-first saves frozen to stored'),
    f('examsPassed', 'character', 'server-owned', 'exams', ['combat-strip-char'], 'non-first saves replaced with stored verbatim; exams/pass advances'),

    // ── Preferences & cosmetics ─────────────────────────────────────────────
    f('masteryFocus', 'character', 'client-preference', 'recommendations', [], 'allowlisted Activity Spine focus; unknown values normalize to Auto'),
    f('warfrontLoadout', 'character', 'client-preference', 'pet-arena', [], 'Warfront stance/doctrine/auto-buy picks (account-level, was per-device localStorage); client validates on read, never affects rewards'),
    f('petTutorialProgress', 'character', 'client-preference', 'pet-arena', ['combat-strip-char'], 'bounded chapter completion for Tamer Tomoe field guide; presentation only'),
    f('nindo', 'character', 'client-preference', 'profile', [], 'moderated BBCode creed'),
    f('nindoBg', 'character', 'cosmetic-ref', 'profile', [], 'allowlisted preset id'),
    f('bloodline', 'character', 'client-state', 'bloodlines', [], 'starter bloodline choice; gates the first-save starter jutsu kit'),
    f('missions', 'character', 'client-state', 'missions', ['combat-strip-char']),
    f('missionLog', 'character', 'client-state', 'missions', ['combat-strip-char']),
    f('completedMissions', 'character', 'client-state', 'missions', ['combat-strip-char']),
    f('activeMissions', 'character', 'client-state', 'missions', ['combat-strip-char']),
    f('questLog', 'character', 'client-state', 'missions', ['combat-strip-char']),
    f('bankLog', 'character', 'client-state', 'currency', ['combat-strip-char']),
    f('storyTraits', 'character', 'client-state', 'story', ['combat-strip-char']),
    f('storyChoices', 'character', 'client-state', 'story', ['combat-strip-char'], 'bounded immutable narrative decisions; never reward proof'),
    f('storyScene', 'character', 'client-state', 'story', ['combat-strip-char'], 'bounded unfinished VN cursor/history'),
    f('pendingStoryReports', 'character', 'client-state', 'story', ['combat-strip-char'], 'bounded interlude/road reconciliation queue'),
    f('storyEpilogues', 'character', 'client-state', 'story', ['combat-strip-char'], 'bounded pending/seen finale aftermath receipts; never combat proof'),
    f('storyTitle', 'character', 'server-owned', 'story', ['combat-strip-char'], 'story/_settle + village/kage grant it; generic saves keep the stored copy (audit 2026-11-29)'),
    f('onboardingStep', 'character', 'client-state', 'academy', ['combat-strip-char']),
    f('academySectorVisited', 'character', 'server-owned', 'academy', ['combat-strip-char'], 'academy-narrative trace sets it; generic saves keep the stored flag (audit 2026-11-29)'),
    f('academyVow', 'character', 'client-preference', 'academy', ['combat-strip-char'], 'narrative-only authored enum; never affects rewards or power'),
    f('academyIncidentSeen', 'character', 'server-owned', 'academy', ['combat-strip-char'], 'academy-narrative incident sets it; generic saves keep the stored flag (audit 2026-11-29)'),
    f('academyTraceSector', 'character', 'client-state', 'academy', ['combat-strip-char'], 'bounded presentation record of the first trace'),
    f('academyFieldSeal', 'character', 'server-owned', 'academy', ['combat-strip-char'], 'academy-narrative seal sets it; gates the graduation floor, so generic saves keep the stored flag (audit 2026-11-29)'),
    f('academyAmbushCleared', 'character', 'server-owned', 'academy', ['combat-strip-char'], 'story/academy-ambush latches it when the first-sector bear fight ends; pays nothing; generic saves keep the stored flag'),

    // ── Classified 2026-11-30 when unknown fields stopped passing through ───
    // Until then these rode the generic save unclassified. The server-owned ones
    // are written by their own endpoints (the client only mirrors the reply), so
    // the stored copy now wins; the client-owned ones keep today's behaviour.
    f('activeQuestbook', 'character', 'server-owned', 'wanderers', ['server-mirror-char'], 'mirror of activeQuestbookSeal; sector/questbook and the World fight settlement write it'),
    f('activeRiftQuest', 'character', 'server-owned', 'hollow-gate', ['server-mirror-char'], 'mirror of activeRiftQuestSeal; sector/rift-quest writes it'),
    f('activeTrackerTrail', 'character', 'server-owned', 'wanderers', ['server-mirror-char'], 'sector/wanderer-service only'),
    f('activeWandererFavor', 'character', 'server-owned', 'wanderers', ['server-mirror-char'], 'mirror of the favor record; sector/wanderer-service only'),
    f('activeWandererQuest', 'character', 'server-owned', 'wanderers', ['server-mirror-char'], 'mirror of activeWandererQuestSeal; sector/wanderer-quest writes it'),
    f('aiKills', 'character', 'server-owned', 'counters', ['server-mirror-char'], 'per-AI kill counts; missions/claim-mission only'),
    f('battleTowerSpireWeekKey', 'character', 'server-owned', 'towers', ['server-mirror-char'], 'towers/_tower-store only'),
    f('battleTowerSpireWeeklyBest', 'character', 'server-owned', 'towers', ['server-mirror-char'], 'towers/_tower-store only'),
    f('petRankedWins', 'character', 'server-owned', 'pets', ['server-mirror-char'], 'pet ranked settlement only (api/_ranked-rating.ts)'),
    f('petRankedLosses', 'character', 'server-owned', 'pets', ['server-mirror-char'], 'pet ranked settlement only (api/_ranked-rating.ts)'),
    f('ranked2v2Rating', 'character', 'server-owned', 'pvp', ['server-mirror-char'], '2v2 ranked settlement only'),
    f('ranked2v2Wins', 'character', 'server-owned', 'pvp', ['server-mirror-char'], '2v2 ranked settlement only'),
    f('ranked2v2Losses', 'character', 'server-owned', 'pvp', ['server-mirror-char'], '2v2 ranked settlement only'),
    f('questStandings', 'character', 'server-owned', 'quest-lines', ['server-mirror-char'], 'quest-line and questbook standings; api/quests/_engine.ts and sector/questbook write them'),
    f('questTitles', 'character', 'server-owned', 'titles', ['server-mirror-char'], 'titles earned from questbooks and story reckonings; those endpoints write them'),
    f('coastStanding', 'character', 'server-owned', 'coast-factions', ['server-mirror-char'], 'Coast of Exiles standing per faction (shared/coast-factions.ts); written only by coast server endpoints'),
    f('coastPledge', 'character', 'server-owned', 'coast-factions', ['server-mirror-char'], 'the Coast of Exiles faction the player pledged to; written only by the broker pledge endpoint'),
    f('coastGoods', 'character', 'server-owned', 'coast-factions', ['server-mirror-char'], 'Coast of Exiles specialty goods kept until used (shared/coast-broker-catalog.ts); written only by the broker shop, the expedition, the named forge (Fate Cord) and breeding (Trait Cord)'),
    f('riftCooldownUntil', 'character', 'server-owned', 'hollow-gate', ['server-mirror-char'], 'sector/rift-quest only'),
    f('robberStreak', 'character', 'server-owned', 'wanderers', ['server-mirror-char'], 'World fight settlement only'),
    f('wandererNemesis', 'character', 'server-owned', 'wanderers', ['server-mirror-char'], 'World fight settlement and sector/questbook only'),
    f('warMercs', 'character', 'server-owned', 'village-war', ['server-mirror-char'], 'village/hire-mercenary only'),
    f('dailyBlackMarketCrates', 'character', 'deprecated', 'shop', ['server-mirror-char'], 'retired; nothing writes or reads it, kept frozen to stored'),
    f('dailyBlackMarketCratesDay', 'character', 'deprecated', 'shop', ['server-mirror-char'], 'retired; nothing writes or reads it, kept frozen to stored'),
    f('equippedDiscipline', 'character', 'derived', 'bloodlines', [], 'stamped on every save from the equipped bloodline (api/save/_equipped-discipline.ts)'),
    f('publicBloodline', 'character', 'derived', 'bloodlines', ['server-mirror-char'], 'roster-only display built from the equipped bloodline (api/player/roster.ts); never stored, so a save that carries it has it removed'),
    f('equippedBloodlineId', 'character', 'client-state', 'bloodlines', [], 'the bloodline the player wears; validated against the owned roster (preserveEquippedBloodline)'),
    f('guardQueued', 'character', 'client-state', 'village', [], 'Village Guard queue flag the client sets after the guard queue call succeeds'),
    f('wandererCooldowns', 'character', 'client-state', 'wanderers', [], 'anti-spam cooldowns; the client and the encounter endpoints both write them'),
    f('wandererMoves', 'character', 'client-state', 'wanderers', [], 'where a wanderer walked off to; written with wandererCooldowns'),
    f('wandererMemories', 'character', 'client-state', 'wanderers', [], 'bounded per-wanderer meeting counts; dialogue flavour only'),
    f('seenHints', 'character', 'client-preference', 'onboarding', [], 'screen hints already shown'),
    f('cardClashTutorialSeen', 'character', 'client-preference', 'card-clash', [], 'tutorial-seen flag'),
    f('geninCeremonySeen', 'character', 'client-preference', 'academy', [], 'ceremony-seen flag'),

    // ── Forbidden at character scope ────────────────────────────────────────
    f('creatorJutsus', 'character', 'forbidden', 'authored-content', ['forbidden-creator-char'], 'authored content lives on save:admin1/2, never on a player character'),
    f('creatorItems', 'character', 'forbidden', 'authored-content', ['forbidden-creator-char']),
    f('creatorAis', 'character', 'forbidden', 'authored-content', ['forbidden-creator-char']),
    f('creatorMissions', 'character', 'forbidden', 'authored-content', ['forbidden-creator-char']),
    f('creatorEvents', 'character', 'forbidden', 'authored-content', ['forbidden-creator-char']),
    f('creatorCards', 'character', 'forbidden', 'authored-content', ['forbidden-creator-char']),
    f('creatorRaids', 'character', 'forbidden', 'authored-content', ['forbidden-creator-char']),

    // ── Top-level fields ────────────────────────────────────────────────────
    f('_trainingReceipts', 'top', 'server-payout-stamp', 'training', ['ledger-toplevel']),
    f('activeTraining', 'top', 'server-owned', 'training', ['ledger-toplevel', 'combat-strip-toplevel'], 'ALSO frozen by an inline `?? null` line the list copy supersedes — preserved duplication'),
    f('activeJutsuTraining', 'top', 'server-owned', 'training', ['combat-strip-toplevel'], 'frozen inline (`existing?.activeJutsuTraining ?? null`) — deliberately NOT in ledger-toplevel; the inline rule keeps an always-present null'),
    f('activeWandererQuestSeal', 'top', 'server-payout-stamp', 'wanderers', ['ledger-toplevel']),
    f('activeStoryReckoningSeal', 'top', 'server-payout-stamp', 'story', ['ledger-toplevel']),
    f('activeRiftQuestSeal', 'top', 'server-payout-stamp', 'hollow-gate', ['ledger-toplevel']),
    f('activeQuestbookSeal', 'top', 'server-payout-stamp', 'wanderers', ['ledger-toplevel']),
    f('questLines', 'top', 'server-payout-stamp', 'quest-lines', ['ledger-toplevel'], 'Active quest-line stages and permanent completion receipts (api/quests/_record.ts); written only by quests/lines and the quest fight settlement, in the same save write as the reward.'),
    f('banditTollReceipts', 'top', 'server-payout-stamp', 'wanderers', ['ledger-toplevel', 'combat-strip-toplevel']),
    f('creatorJutsus', 'top', 'shared-admin-content', 'authored-content', ['ledger-toplevel', 'shared-admin-content', 'public-combat-toplevel'], 'players: frozen to stored (mirror); admin slots: published content'),
    f('creatorAis', 'top', 'shared-admin-content', 'authored-content', ['ledger-toplevel', 'shared-admin-content', 'combat-strip-toplevel']),
    f('creatorMissions', 'top', 'shared-admin-content', 'authored-content', ['ledger-toplevel', 'shared-admin-content', 'combat-strip-toplevel']),
    f('creatorEvents', 'top', 'shared-admin-content', 'authored-content', ['ledger-toplevel', 'shared-admin-content', 'combat-strip-toplevel']),
    f('creatorCards', 'top', 'shared-admin-content', 'authored-content', ['ledger-toplevel', 'shared-admin-content', 'combat-strip-toplevel']),
    f('creatorRaids', 'top', 'shared-admin-content', 'authored-content', ['ledger-toplevel', 'shared-admin-content', 'combat-strip-toplevel']),
    f('creatorItems', 'top', 'personal-authored', 'authored-content', ['shared-admin-content', 'public-combat-toplevel'], 'players: admin mirror + personal forged gear (budgeted, forged revived); admin slots: published content with forged gear stripped both inbound and outbound; strict mode freezes to stored'),
    f('savedBloodlines', 'top', 'personal-authored', 'bloodlines', ['public-combat-toplevel'], 'content client-authored, budget/rank-entitlement clamped (normalizeBloodlineArray)'),
    f('pendingBloodlineForges', 'top', 'server-payout-stamp', 'bloodlines', [], 'server-owned single-use purchase ledger, rebuilt each save'),
    f('editablePets', 'top', 'shared-admin-content', 'authored-content', ['shared-admin-content', 'combat-strip-toplevel'], 'admin slots only; unvalidated on the ordinary admin-slot path (P0-4 hardening target)'),
    f('petEncounterVn', 'top', 'shared-admin-content', 'authored-content', ['shared-admin-content', 'combat-strip-toplevel']),
    f('ancientChestVn', 'top', 'shared-admin-content', 'authored-content', ['shared-admin-content', 'combat-strip-toplevel']),
    f('hollowGateEventConfig', 'top', 'shared-admin-content', 'authored-content', ['shared-admin-content'], 'recency-merged across slots by consumers'),
    f('acceptedMissionIds', 'top', 'client-state', 'missions', ['combat-strip-toplevel'], 'client-owned by design; payouts guarded server-side'),
    f('missionProgress', 'top', 'client-state', 'missions', ['combat-strip-toplevel']),
    f('currentSector', 'top', 'server-owned', 'world', ['combat-strip-toplevel', 'ledger-toplevel'], 'server travel and safe-zone arrivals only; autosaves cannot move a player'),
    f('currentTile', 'top', 'server-owned', 'world', ['ledger-toplevel'], 'server-issued arrival tile; owner reads and cold presence project the walked-tile checkpoint over it'),
    f('worldPosition', 'top', 'server-owned', 'world', ['combat-strip-toplevel', 'ledger-toplevel'], 'server-accepted cursor on the versioned continuous world graph; never client-autosave authority'),
    f('worldTravelReceipt', 'top', 'server-owned', 'world', ['combat-strip-toplevel', 'ledger-toplevel'], 'co-written arrival receipt prevents duplicate settlement after cleanup failure'),
    f('pendingTravel', 'top', 'server-owned', 'world', ['ledger-toplevel'], 'owner reads project the durable travel lease; client loading masks cannot authorize arrival'),
    f('currentBiome', 'top', 'client-state', 'world', ['combat-strip-toplevel']),
    f('triggeredEvents', 'top', 'client-state', 'events', ['combat-strip-toplevel']),
    f('pendingAiProfileId', 'top', 'client-state', 'combat', ['combat-strip-toplevel']),
    f('worldGeoV', 'top', 'server-owned', 'world', [], 'world-geo migration stamp; stored wins, new saves stamped current'),
    f('_saveVersion', 'top', 'server-owned', 'save-meta', [], 'optimistic-concurrency stamp (_save-version.ts); never client-writable'),
    f('_saveAt', 'top', 'server-owned', 'save-meta', [], 'write timestamp'),
    f('_writeSeq', 'top', 'server-owned', 'save-meta', [], 'write counter (_save-write-seq.ts): raised by every commit, the compare-and-set key; the client never sends or reads it'),
    f('_regenAt', 'top', 'server-owned', 'save-meta', [], 'regeneration cursor (api/_elapsed-state.ts settleVitalsRegen); fenced by every write, advanced by whole ticks on settle'),

    // ── Per-pet identity/progression (character.pets[] entries) ─────────────
    f('id', 'pet', 'server-owned', 'pets', ['pet-identity']),
    f('rarity', 'pet', 'server-owned', 'pets', ['pet-identity']),
    f('maxLevel', 'pet', 'server-owned', 'pets', ['pet-identity']),
    f('jutsus', 'pet', 'server-owned', 'pets', ['pet-identity']),
    f('unlockedForPve', 'pet', 'server-owned', 'pets', ['pet-identity']),
    f('trait', 'pet', 'server-owned', 'pets', ['pet-identity']),
    f('element', 'pet', 'server-owned', 'pets', ['pet-identity']),
    f('evolutionStage', 'pet', 'server-owned', 'pets', ['pet-identity']),
    f('wildSpawnable', 'pet', 'server-owned', 'pets', ['pet-identity']),
    f('role', 'pet', 'server-owned', 'pets', ['pet-identity']),
    f('subRole', 'pet', 'server-owned', 'pets', ['pet-identity']),
    f('updatedAt', 'pet', 'server-owned', 'pets', ['pet-identity']),
    f('level', 'pet', 'server-owned', 'pets', ['pet-identity'], 'pet progression: dedicated pet endpoints only'),
    f('xp', 'pet', 'server-owned', 'pets', ['pet-identity']),
    f('hp', 'pet', 'server-owned', 'pets', ['pet-identity'], 'additionally ceiling-clamped by petStatCeil'),
    f('attack', 'pet', 'server-owned', 'pets', ['pet-identity']),
    f('defense', 'pet', 'server-owned', 'pets', ['pet-identity']),
    f('speed', 'pet', 'server-owned', 'pets', ['pet-identity']),
    f('growthVersion', 'pet', 'server-owned', 'pets', ['pet-identity']),
    f('speciesBalanceVersion', 'pet', 'server-owned', 'pets', ['pet-identity'], 'one-time species stat and jutsu rebalance stamp'),
    f('growthBaseStats', 'pet', 'server-owned', 'pets', ['pet-identity'], 'immutable species stats used by authoritative level growth'),
    f('growthAllocation', 'pet', 'server-owned', 'pets', ['pet-identity']),
    f('growthPoints', 'pet', 'server-owned', 'pets', ['pet-identity'], 'derived from level minus committed allocation'),
    f('happiness', 'pet', 'server-owned', 'pets', ['pet-identity']),
    f('foodXpDay', 'pet', 'server-owned', 'pets', ['pet-identity'], 'UTC day of the food XP allowance'),
    f('foodXpUsed', 'pet', 'server-owned', 'pets', ['pet-identity'], 'food XP committed with consumption under the save lock'),
    f('happinessDay', 'pet', 'server-owned', 'pets', ['pet-identity'], 'UTC day index of the last bond-decay settle (shared/pet-happiness.ts)'),
    f('happinessPets', 'pet', 'server-owned', 'pets', ['pet-identity'], 'free petting points already spent on happinessDay'),
    f('training', 'pet', 'server-owned', 'pets', ['pet-identity']),
    f('expedition', 'pet', 'server-owned', 'pets', ['pet-identity']),
    f('nickname', 'pet', 'server-owned', 'pets', ['pet-identity'], 'renames go through the pet endpoints'),
    f('loadout', 'pet', 'server-owned', 'pets', ['pet-identity']),
    f('rankedBuild', 'pet', 'server-owned', 'pets', ['pet-identity'], 'validated competitive techniques, allocation and item; dedicated pet progress endpoint'),
    f('templateId', 'pet', 'server-owned', 'pets', ['pet-identity']),
    f('origin', 'pet', 'server-owned', 'pets', ['pet-identity']),
    f('breedingUsesMax', 'pet', 'server-owned', 'pets', ['pet-identity']),
    f('breedingUsesRemaining', 'pet', 'server-owned', 'pets', ['pet-identity']),
    f('paletteVariantId', 'pet', 'server-owned', 'pets', ['pet-identity']),
    f('generation', 'pet', 'server-owned', 'pets', ['pet-identity']),
    f('parentInstanceIds', 'pet', 'server-owned', 'pets', ['pet-identity']),
    f('parentTemplateIds', 'pet', 'server-owned', 'pets', ['pet-identity']),
    f('hatchedAt', 'pet', 'server-owned', 'pets', ['pet-identity']),
    f('breedable', 'pet', 'server-owned', 'pets', ['pet-identity']),
    f('chronicleArenaWins', 'pet', 'server-owned', 'cards', ['pet-identity']),
    f('breedingSessionId', 'pet', 'server-owned', 'pets', ['pet-identity']),
];

// ── Derivation ──────────────────────────────────────────────────────────────

function fieldsFor(boundary: SaveBoundary, scope?: FieldScope): readonly string[] {
    return SAVE_FIELD_CONTRACT
        .filter((d) => d.boundaries.includes(boundary) && (scope === undefined || d.scope === scope))
        .map((d) => d.field);
}

const zeroRecord = (fields: readonly string[]): Record<string, number> =>
    Object.fromEntries(fields.map((field) => [field, 0]));

// Derived lists — same names and membership as the pre-manifest literals in
// api/save/[name].ts (parity pinned by _state-ownership-parity.test.ts).

/** ORDER-SENSITIVE: drives public-DTO response key order. */
export const PUBLIC_CHAR_FIELDS: ReadonlySet<string> = new Set(fieldsFor('public-char', 'character'));
export const PUBLIC_TOPLEVEL_FIELDS: readonly string[] = [];
export const PUBLIC_COMBAT_TOPLEVEL_FIELDS: readonly string[] = fieldsFor('public-combat-toplevel', 'top');
export const SHARED_ADMIN_CONTENT_FIELDS: readonly string[] = fieldsFor('shared-admin-content', 'top');
export const COMBAT_STRIP_CHAR_FIELDS: readonly string[] = fieldsFor('combat-strip-char', 'character');
export const COMBAT_STRIP_TOPLEVEL_FIELDS: readonly string[] = fieldsFor('combat-strip-toplevel', 'top');
export const STRICT_SERVER_LEDGER_CHARACTER_FIELDS: readonly string[] = fieldsFor('strict-ledger-char', 'character');
export const ALWAYS_SERVER_LEDGER_CHARACTER_FIELDS: readonly string[] = fieldsFor('always-ledger-char', 'character');
export const SERVER_PAYOUT_CHARACTER_FIELDS: readonly string[] = fieldsFor('payout-char', 'character');
export const SERVER_LEDGER_TOPLEVEL_FIELDS: readonly string[] = fieldsFor('ledger-toplevel', 'top');
export const SERVER_OWNED_CLAN_POINT_FIELDS: readonly string[] = fieldsFor('clan-points-char', 'character');
export const CURRENCY_CAPS: Record<string, number> = zeroRecord(fieldsFor('currency-zero-gain', 'character'));
export const LIFETIME_COUNTERS: Record<string, number> = zeroRecord(fieldsFor('lifetime-counter-char', 'character'));
export const SERVER_MIRRORED_CHARACTER_FIELDS: readonly string[] = fieldsFor('server-mirror-char', 'character');
export const PROGRESSION_ENTITLEMENT_CHARACTER_FIELDS: readonly string[] = fieldsFor('progression-entitlement-char', 'character');
export const SERVER_ARRAY_LEDGER_CHARACTER_FIELDS: readonly string[] = fieldsFor('server-array-ledger-char', 'character');
export const BOOLEAN_LATCH_CHARACTER_FIELDS: readonly string[] = fieldsFor('boolean-latch-char', 'character');
export const DAILY_CLAIM_DATE_FIELDS: readonly string[] = fieldsFor('daily-claim-date-char', 'character');
export const MONOTONIC_DATE_CHARACTER_FIELDS: readonly string[] = fieldsFor('monotonic-date-char', 'character');
export const FORBIDDEN_CREATOR_CHARACTER_FIELDS: readonly string[] = fieldsFor('forbidden-creator-char', 'character');
export const PET_IDENTITY_FIELDS: readonly string[] = fieldsFor('pet-identity', 'pet');

/** Every classified (scope, field) pair — the ratchet test's ground truth. */
export function classifiedFieldSet(scope: FieldScope): ReadonlySet<string> {
    return new Set(SAVE_FIELD_CONTRACT.filter((d) => d.scope === scope).map((d) => d.field));
}

/**
 * Every classified field per scope, built once. A generic save keeps the stored
 * copy of any field outside these sets (api/save/_unknown-fields.ts).
 */
export const CLASSIFIED_CHARACTER_FIELDS: ReadonlySet<string> = classifiedFieldSet('character');
export const CLASSIFIED_TOPLEVEL_FIELDS: ReadonlySet<string> = classifiedFieldSet('top');

/** Look up a field's definitions (a name may exist at several scopes). */
export function definitionsFor(field: string): readonly SaveFieldDef[] {
    return SAVE_FIELD_CONTRACT.filter((d) => d.field === field);
}
