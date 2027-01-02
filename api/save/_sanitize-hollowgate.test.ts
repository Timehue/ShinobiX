import { after, before, mock, test } from 'node:test';
import assert from 'node:assert/strict';
import { sanitizeCharacterSave } from './[name].js';
import { WEAPON_EP_CEILING } from '../combat-core/formulas.js';

// These tests pin the bounded legacy sanitizer itself. Release mode defaults
// to the stricter receipt-backed raw-save boundary and is covered separately.
process.env.STRICT_RAW_SAVE_LEDGER = '0';

// Anti-tamper coverage for the HollowGate save-sanitizer clamps (forged-save only;
// a legitimate save must pass through unchanged). The sanitizer takes/returns the
// { character, ... } wrapper and returns { ...incoming, character: <sanitized> }.

type Char = Record<string, unknown>;
const wrap = (character: Char) => ({ character });
const sanitize = (incoming: Char, existing: Char | null) =>
    sanitizeCharacterSave(wrap(incoming), existing ? wrap(existing) : null).character as Record<string, any>;

// Fixed clock, so the sanitizer's own `new Date()` and TODAY below can never
// straddle UTC midnight and fail the daily-counter floors for the calendar.
// The hospital tests at the end read the same held clock, and every window
// they check still holds.
const FIXED_NOW = Date.UTC(2026, 8, 14, 12, 0, 0);
before(() => mock.timers.enable({ apis: ['Date'], now: FIXED_NOW }));
after(() => mock.timers.reset());

test('attunement: forged upgrades cannot replace the authoritative purchased ranks', () => {
    const out = sanitize(
        { hollowGateAttunement: { 'extra-dive': 3, 'seasoned-delver': 9, 'key-forge': 2, 'made-up-node': 5 } },
        { hollowGateAttunement: {} },
    );
    assert.deepEqual(out.hollowGateAttunement, {}, 'clamping to catalog ranks must not grant unpaid upgrades');
});

test('hollowGateRun: a spendable-currency entry above current is preserved (legit mid-run spend not over-penalised)', () => {
    // Hollow Shards are spendable mid-run, so the entry snapshot can legitimately
    // exceed the current balance. The sanitizer must NOT clamp entry down to current
    // (that would over-claw-back on a later reload-path death). floor/keys ARE bounded.
    const out = sanitize(
        { hollowShards: 70, hollowGateRun: { floor: 9999, keys: 9999, entryCurrencies: { hollowShards: 100 } } },
        { hollowShards: 70 },
    );
    assert.equal((out.hollowGateRun as any).entryCurrencies.hollowShards, 100, 'entry shards preserved above current');
    assert.ok((out.hollowGateRun as any).floor <= 50, 'floor bounded');
    assert.ok((out.hollowGateRun as any).keys <= 99, 'keys bounded');
});

test('hollowGateRun: absurd floor / keys clamped to sane ceilings', () => {
    const out = sanitize({ hollowGateRun: { floor: 9999, keys: 9999, entryCurrencies: {} } }, {});
    assert.ok((out.hollowGateRun as any).floor <= 50, 'floor clamped');
    assert.ok((out.hollowGateRun as any).keys <= 99, 'keys clamped');
});

test('hollowGateRun: server-layer fields (runToken/serverSeed/augmentOffers) shape-bounded so they cannot bloat KV', () => {
    const out = sanitize(
        {
            hollowGateRun: {
                floor: 3, keys: 1, entryCurrencies: {},
                runToken: 'a'.repeat(500),
                serverSeed: 'b'.repeat(500),
                augmentOffers: Array.from({ length: 50 }, (_v, i) => ({ id: `x${i}` })),
            },
        },
        {},
    );
    const run = out.hollowGateRun as any;
    assert.equal(run.runToken.length, 64, 'runToken capped to 64 chars');
    assert.equal(run.serverSeed.length, 64, 'serverSeed capped to 64 chars');
    assert.ok(run.augmentOffers.length <= 8, 'augmentOffers length capped');
});

test('hollowGateRun: HG currency gains wait for authoritative settlement', () => {
    // Load-bearing invariant (docs/hollow-gate-augments.md): the shipped settle is
    // reconcile-DOWN — settleCurrency returns min(current, entry+credit), so it NEEDS
    // the live haul present in the save. If a future change "freezes" HG-currency
    // increases while a run token is open, `current` pins to entry and every payout
    // becomes zero. This test fails if that freeze is ever introduced.
    const out = sanitize(
        // runToken open + a legit in-run accrual (within the +200 hollowShards / +1M ryo per-save caps).
        { hollowShards: 170, ryo: 9000, hollowGateRun: { floor: 3, keys: 1, runToken: 'live-token', entryCurrencies: { hollowShards: 70, ryo: 5000 } } },
        { hollowShards: 70, ryo: 5000 },
    );
    assert.equal(out.hollowShards, 70, 'generic saves cannot pre-credit server-settled shards');
    assert.equal(out.ryo, 5000, 'generic saves cannot pre-credit server-settled ryo');
});

test('hollowGateRun: a legit short token + 3 offers pass through unchanged', () => {
    const out = sanitize(
        { hollowGateRun: { floor: 2, keys: 0, entryCurrencies: {}, runToken: 'abc123', augmentOffers: [{ id: 'keen-edge' }, { id: 'greedy-pact' }, { id: 'warded-step' }] } },
        {},
    );
    const run = out.hollowGateRun as any;
    assert.equal(run.runToken, 'abc123', 'short token untouched');
    assert.equal(run.augmentOffers.length, 3, 'three offers untouched');
});

test('hollowGateRun: generic saves cannot clear or replace an active server token', () => {
    const storedRun = {
        floor: 2,
        runToken: 'server-token',
        serverSeed: 'server-seed',
        keys: 2,
        torch: 7,
        threat: 12,
        entryCurrencies: { ryo: 5000 },
        chosenAugment: { id: 'keen-edge' },
    };
    const cleared = sanitize({ hollowGateRun: null }, { hollowGateRun: storedRun });
    assert.deepEqual(cleared.hollowGateRun, storedRun);

    const replaced = sanitize({
        hollowGateRun: {
            floor: 3,
            runToken: 'attacker-token',
            serverSeed: 'forged',
            keys: 99,
            torch: 10,
            threat: 0,
            entryCurrencies: { ryo: 999999 },
        },
    }, { hollowGateRun: storedRun });
    assert.deepEqual(replaced.hollowGateRun, storedRun);
});

test('hollowGateRun: generic saves cannot forge or clear the idempotent start marker', () => {
    const marker = { requestId: 'hg-start-legit', token: 'server-token', at: 1234 };
    const forged = sanitize(
        { lastHollowGateStart: { requestId: 'attacker', token: 'attacker-token', at: 9999 } },
        { lastHollowGateStart: marker },
    );
    assert.deepEqual(forged.lastHollowGateStart, marker);

    const cleared = sanitize({}, { lastHollowGateStart: marker });
    assert.deepEqual(cleared.lastHollowGateStart, marker);

    const originated = sanitize(
        { lastHollowGateStart: { requestId: 'attacker', token: 'attacker-token', at: 9999 } },
        {},
    );
    assert.equal(originated.lastHollowGateStart, undefined);
});

test('hollowGateRun: matching-token autosave may update presentation but not server resources', () => {
    const out = sanitize({
        hollowGateRun: {
            floor: 3,
            runToken: 'server-token',
            serverSeed: 'forged',
            keys: 99,
            torch: 10,
            threat: 0,
            entryCurrencies: { ryo: 999999 },
        },
    }, {
        hollowGateRun: {
            floor: 2,
            runToken: 'server-token',
            serverSeed: 'server-seed',
            keys: 1,
            torch: 4,
            threat: 40,
            entryCurrencies: { ryo: 5000 },
        },
    });
    assert.equal((out.hollowGateRun as any).floor, 2);
    assert.equal((out.hollowGateRun as any).serverSeed, 'server-seed');
    assert.equal((out.hollowGateRun as any).keys, 1);
    assert.equal((out.hollowGateRun as any).torch, 4);
    assert.equal((out.hollowGateRun as any).threat, 40);
    assert.deepEqual((out.hollowGateRun as any).entryCurrencies, { ryo: 5000 });
});

test('hollowGateRun: a matching-token save cannot mark its own live dive completed', () => {
    // A dive that reads as completed earns idle recovery again and escapes the
    // vitals-gain cap, and no server path ever sets the flag (extraction and
    // death null the run), so for a token-bound dive the stored value wins.
    const storedRun = { floor: 2, runToken: 'server-token', serverSeed: 'server-seed', keys: 1, torch: 4, threat: 40, entryCurrencies: {} };
    const forged = sanitize({ hollowGateRun: { ...storedRun, completed: true } }, { hollowGateRun: storedRun });
    assert.equal('completed' in (forged.hollowGateRun as any), false, 'the forged flag is dropped');

    const finished = sanitize(
        { hollowGateRun: { ...storedRun, completed: false } },
        { hollowGateRun: { ...storedRun, completed: true } },
    );
    assert.equal((finished.hollowGateRun as any).completed, true, 'a stored flag is not cleared either');

    const legacy = sanitize({ hollowGateRun: { floor: 4, keys: 0, completed: true } }, { hollowGateRun: { floor: 4, keys: 0 } });
    assert.equal((legacy.hollowGateRun as any).completed, true, 'a legacy token-less run is still the client\'s to finish');
});

test('hollowGateRun: active server combat resume pointer is shape-bounded', () => {
    const out = sanitize({
        hollowGateRun: {
            floor: 2,
            keys: 0,
            entryCurrencies: {},
            runToken: 'abc123',
            activeCombat: {
                runId: 'r'.repeat(500),
                nodeId: 'n'.repeat(500),
                floor: 999,
                kind: 'forged-kind',
                session: { huge: 'client must not persist a session here' },
            },
        },
    }, {});
    const active = (out.hollowGateRun as any).activeCombat;
    assert.equal(active.runId.length, 96);
    assert.equal(active.nodeId.length, 96);
    assert.equal(active.floor, 50);
    assert.equal(active.kind, 'battle');
    assert.equal(active.session, undefined);
});

test('hollow-gate-key: generic saves cannot mint keys', () => {
    const out = sanitize(
        { itemStacks: [{ itemId: 'hollow-gate-key', count: 9999 }] },
        { itemStacks: [{ itemId: 'hollow-gate-key', count: 2 }] },
    );
    const keys = (out.itemStacks as Array<{ itemId: string; count: number }>).find(s => s.itemId === 'hollow-gate-key');
    assert.equal(keys?.count, 2, 'stored key entitlement is preserved exactly');
});

test('legit HollowGate save passes through unchanged', () => {
    const out = sanitize(
        {
            ryo: 5000,
            hollowGateAttunement: { 'greedy-hands': 2 },
            hollowGateRun: { floor: 3, keys: 1, entryCurrencies: { ryo: 4000 } },
            itemStacks: [{ itemId: 'hollow-gate-key', count: 3 }],
        },
        { ryo: 4000, hollowGateAttunement: { 'greedy-hands': 2 }, itemStacks: [{ itemId: 'hollow-gate-key', count: 1 }] },
    );
    assert.equal(out.hollowGateAttunement['greedy-hands'], 2, 'legit rank (<= maxRank 3) untouched');
    assert.equal((out.hollowGateRun as any).entryCurrencies.ryo, 4000, 'legit entry snapshot untouched');
    const keys = (out.itemStacks as Array<{ itemId: string; count: number }>).find(s => s.itemId === 'hollow-gate-key');
    assert.equal(keys?.count, 1, 'key gains require the authoritative forge endpoint');
});

const TODAY = new Date(FIXED_NOW).toISOString().slice(0, 10); // matches the sanitizer's SERVER_UTC_DATE

test('dailyHollowGateRuns: a forged reset to 0 within the same UTC day is floored to the server count', () => {
    const out = sanitize(
        { lastDailyReset: TODAY, dailyHollowGateRuns: 0 },   // forged: zero the counter to farm more runs
        { lastDailyReset: TODAY, dailyHollowGateRuns: 2 },   // server-stored: already 2 runs today
    );
    assert.equal(out.dailyHollowGateRuns, 2, 'cannot drop below the server-recorded count for today');
});

test('dailyHollowGateRuns: legit same-day increment kept; genuine new-day reset untouched', () => {
    const inc = sanitize(
        { lastDailyReset: TODAY, dailyHollowGateRuns: 3 },
        { lastDailyReset: TODAY, dailyHollowGateRuns: 2 },
    );
    assert.equal(inc.dailyHollowGateRuns, 3, 'legit increment 2->3 kept');
    // existing save was last written on a prior day -> floor is 0, reset is allowed
    const reset = sanitize(
        { lastDailyReset: TODAY, dailyHollowGateRuns: 0 },
        { lastDailyReset: '2000-01-01', dailyHollowGateRuns: 2 },
    );
    assert.equal(reset.dailyHollowGateRuns, 0, 'new-day reset is not clamped');
});

// ── Core anti-tamper clamps ─────────────────────────────────────────────────
// The broadest reward surface in the repo — EVERY player save POST flows through
// sanitizeCharacterSave. These lock the level/ryo/currency caps so a future
// refactor that drops a floor or loosens a cap fails the build, not in prod.

test('level: cannot regress below the existing level (anti-rollback)', () => {
    assert.equal(sanitize({ level: 40 }, { level: 50 }).level, 50, 'a save reporting a lower level is floored to existing');
});

test('level: generic saves cannot originate a gain', () => {
    assert.equal(sanitize({ level: 999 }, { level: 50 }).level, 50);
    assert.equal(sanitize({ level: 999 }, { level: 98 }).level, 98);
});

test('ryo: generic saves can neither originate a gain nor lower the stored balance', () => {
    assert.equal(sanitize({ ryo: 9_999_999 }, { ryo: 1000 }).ryo, 1000);
    // Every ryo spend settles through a server endpoint; a lower value here is
    // a stale client, and accepting it would erase a server credit.
    assert.equal(sanitize({ ryo: 900 }, { ryo: 1000 }).ryo, 1000);
});

test('soft currencies: generic saves may spend but cannot originate gains', () => {
    assert.equal(sanitize({ fateShards: 9999 }, { fateShards: 10 }).fateShards, 10);
    assert.equal(sanitize({ honorSeals: 9999 }, { honorSeals: 5 }).honorSeals, 5);
});

// ── audit #1: mission/hunt daily-cap flooring + reset monotonicity + academy latch ──
// claim-mission writes ryo + premium currency under the save lock (bypassing the
// per-save ryo/currency caps), so the daily counter is the ONLY payout bound. These
// lock it server-side the way dailyHollowGateRuns already is.

test('dailyMissionsCompleted: a forged reset to 0 within the same UTC day is floored to the server count', () => {
    const out = sanitize(
        { lastDailyReset: TODAY, dailyMissionsCompleted: 0 },   // forged: zero the counter to re-claim
        { lastDailyReset: TODAY, dailyMissionsCompleted: 12 },  // server-stored
    );
    assert.equal(out.dailyMissionsCompleted, 12, 'cannot drop below the server mission count for today');
});

test('dailyMissionsCompleted: legit same-day increment kept; genuine new-day reset untouched', () => {
    assert.equal(
        sanitize({ lastDailyReset: TODAY, dailyMissionsCompleted: 5 }, { lastDailyReset: TODAY, dailyMissionsCompleted: 4 }).dailyMissionsCompleted,
        5, 'legit increment 4->5 kept');
    assert.equal(
        sanitize({ lastDailyReset: TODAY, dailyMissionsCompleted: 0 }, { lastDailyReset: '2000-01-01', dailyMissionsCompleted: 19 }).dailyMissionsCompleted,
        0, 'new-day reset (stored stamp is a prior day) is not clamped');
});

test('dailyHuntsCompleted: floored to the server count within the same UTC day (own lastHuntReset key)', () => {
    assert.equal(
        sanitize({ lastHuntReset: TODAY, dailyHuntsCompleted: 0 }, { lastHuntReset: TODAY, dailyHuntsCompleted: 8 }).dailyHuntsCompleted,
        8, 'cannot drop below the server hunt count for today');
});

test('lastDailyReset/lastHuntReset: a backdated stamp is reverted (monotonic-forward), defeating the counter-reset vector', () => {
    const out = sanitize(
        { lastDailyReset: '2000-01-01', dailyMissionsCompleted: 0, lastHuntReset: '2000-01-01', dailyHuntsCompleted: 0 },
        { lastDailyReset: TODAY, dailyMissionsCompleted: 15, lastHuntReset: TODAY, dailyHuntsCompleted: 9 },
    );
    assert.equal(out.lastDailyReset, TODAY, 'backdated lastDailyReset reverted to stored');
    assert.equal(out.lastHuntReset, TODAY, 'backdated lastHuntReset reverted to stored');
    assert.equal(out.dailyMissionsCompleted, 15, 'mission counter still floored after backdate attempt');
    assert.equal(out.dailyHuntsCompleted, 9, 'hunt counter still floored after backdate attempt');
});

test('academyTrialClaimed: latched true — a forged save cannot un-claim the one-time onboarding reward', () => {
    assert.equal(sanitize({ academyTrialClaimed: false }, { academyTrialClaimed: true }).academyTrialClaimed, true, 'cannot revert to false');
    assert.equal(sanitize({ academyTrialClaimed: false }, { academyTrialClaimed: false }).academyTrialClaimed, false, 'not-yet-claimed stays false');
});

test('Mythic Seals: generic saves may spend but cannot mint server-issued seals', () => {
    assert.equal(sanitize({ mythicSeals: 9999 }, { mythicSeals: 7 }).mythicSeals, 7, 'client increase is rejected');
    assert.equal(sanitize({ mythicSeals: 3 }, { mythicSeals: 7 }).mythicSeals, 3, 'legitimate client-side crafting spend remains allowed');
});

test('creator items: persisted weapon EP matches the authoritative combat ceiling', () => {
    const out = sanitizeCharacterSave(
        {
            character: { name: 'Audit' },
            creatorItems: [
                { id: 'forged-weapon', slot: 'hand', weaponEp: 999_999 },
                { id: 'legit-named-weapon', slot: 'hand', weaponEp: 35 },
            ],
        },
        { character: { name: 'Audit' }, creatorItems: [] },
        { adminContentSlot: true },
    ) as Record<string, any>;
    assert.equal(out.creatorItems[0].weaponEp, 60, 'forged EP clamps to the PvP ceiling');
    assert.equal(out.creatorItems[1].weaponEp, 35, 'legitimate named-weapon EP is unchanged');
});

test('creator items: a player save clamps weapon EP to the weapon ceiling, so no weapon out-hits a maxed 60-AP jutsu', () => {
    // A swing resolves at its wielder's rank mastery (api/pvp/move.ts), so a
    // player's own weapon above WEAPON_EP_CEILING would out-hit a fully maxed 60-AP
    // jutsu. The admin content slot above keeps 60 for the owner's custom items.
    const out = sanitizeCharacterSave(
        {
            character: { name: 'Audit' },
            creatorItems: [
                { id: 'forged-weapon', slot: 'hand', weaponEp: 999_999 },
                { id: 'named-at-ceiling', slot: 'hand', weaponEp: WEAPON_EP_CEILING },
                { id: 'older-named-weapon', slot: 'hand', weaponEp: 34 },
            ],
        },
        { character: { name: 'Audit' }, creatorItems: [] },
    ) as Record<string, any>;
    assert.equal(out.creatorItems[0].weaponEp, WEAPON_EP_CEILING, 'a hand-edited EP clamps to the ceiling');
    assert.equal(out.creatorItems[1].weaponEp, WEAPON_EP_CEILING, 'a named forge on the ceiling is unchanged');
    assert.equal(out.creatorItems[2].weaponEp, 34, 'an older forge below the ceiling is unchanged');
});

test('pendingCombatMissionClaims: client saves preserve server-owned claims but cannot mint or clear them', () => {
    const minted = sanitize(
        { level: 50, pendingCombatMissionClaims: ['combat-d-errand'] },
        { level: 50, pendingCombatMissionClaims: [] },
    );
    assert.deepEqual(minted.pendingCombatMissionClaims, [], 'client cannot add a combat claim flag');

    const preserved = sanitize(
        { level: 50, pendingCombatMissionClaims: [] },
        { level: 50, pendingCombatMissionClaims: ['combat-d-errand'] },
    );
    assert.deepEqual(preserved.pendingCombatMissionClaims, ['combat-d-errand'], 'client cannot clear a server-queued flag');
});

test('hollowGateWardenKills: generic saves cannot advance the weekly-board counter', () => {
    assert.equal(sanitize({ hollowGateWardenKills: 9999 }, { hollowGateWardenKills: 4 }).hollowGateWardenKills, 4, 'frozen to the stored server value');
});

// ── audit #3 / #14: bloodline jutsu effectPower clamped to the legit ceiling (50), AP floored at 40 ──
// Legit bloodline effectPower is always {0, 40, 50} (lib/bloodline-templates.ts:87)
// and AP is 40/60/80 — so the clamp neutralizes a forged ~4x nuke while leaving every
// honest bloodline untouched.

const sanitizeGrandfatheredBloodline = (bloodline: Record<string, unknown>) => sanitize(
    { savedBloodlines: [bloodline] },
    { savedBloodlines: [{ id: bloodline.id, rank: bloodline.rank, jutsus: [] }] },
);

test('savedBloodlines: an out-of-schema AP value becomes a zero-damage 40 AP utility', () => {
    const out = sanitizeGrandfatheredBloodline({ id: 'existing-forged', rank: 'A Rank', jutsus: [{ id: 'bl-1', effectPower: 200, ap: 1 }] });
    const j = (out.savedBloodlines as any)[0].jutsus[0];
    assert.equal(j.effectPower, 0, '40 AP player utility cannot retain damage power');
    assert.equal(j.ap, 40, 'out-of-schema AP is normalized to the safe utility tier');
    assert.equal(j.isUtility, true, 'utility behavior is derived by the server');
});

test('savedBloodlines: legit jutsu (nuke 50@60, standard 40@60, utility 0@40, 40@80) pass through unchanged', () => {
    const out = sanitizeGrandfatheredBloodline({ id: 'existing-legit', rank: 'S Rank', jutsus: [
        { id: 'n', effectPower: 50, ap: 60 },
        { id: 's', effectPower: 40, ap: 60 },
        { id: 'u', effectPower: 0, ap: 40 },
        { id: 'big', effectPower: 40, ap: 80 },
    ] });
    const js = (out.savedBloodlines as any)[0].jutsus;
    assert.deepEqual([js[0].effectPower, js[0].ap], [50, 60], 'nuke untouched');
    assert.deepEqual([js[1].effectPower, js[1].ap], [40, 60], 'standard untouched');
    assert.deepEqual([js[2].effectPower, js[2].ap], [0, 40], 'utility untouched');
    assert.deepEqual([js[3].effectPower, js[3].ap], [40, 80], '80-AP jutsu untouched (not nerfed)');
});

// ── audit #16: bloodline name/lore + jutsu name/battleDescription go through text moderation ──

test('savedBloodlines: name/lore + jutsu name/battleDescription run through the text sanitizer + length caps', () => {
    const out = sanitizeGrandfatheredBloodline({ id: 'existing-text', rank: 'B Rank',
        name: 'X'.repeat(200), lore: 'Y'.repeat(900),
        jutsus: [{ id: 'j', name: 'Z'.repeat(200), battleDescription: 'W'.repeat(900) }] });
    const bl = (out.savedBloodlines as any)[0];
    assert.ok(bl.name.length <= 80, 'bloodline name capped to storyName limit (80)');
    assert.ok(bl.lore.length <= 600, 'bloodline lore capped to description limit (600)');
    assert.ok(bl.jutsus[0].name.length <= 80, 'jutsu name capped');
    assert.ok(bl.jutsus[0].battleDescription.length <= 600, 'jutsu battleDescription capped');
});

test('savedBloodlines: a clean short bloodline name/lore is preserved verbatim', () => {
    const out = sanitizeGrandfatheredBloodline({ id: 'existing-clean', rank: 'A Rank', name: 'Crimson Veil', lore: 'An old desert clan technique.', jutsus: [] });
    const bl = (out.savedBloodlines as any)[0];
    assert.equal(bl.name, 'Crimson Veil', 'clean name untouched');
    assert.equal(bl.lore, 'An old desert clan technique.', 'clean lore untouched');
});

// ── audit #17: bankRyo clamped to a depositable ceiling (can't conjure bank principal) ──

test('bankRyo and interest timestamp are immutable through generic saves', () => {
    const out = sanitize(
        { bankRyo: 999_000_000, lastBankInterestAt: 9_999_999, ryo: 0 },
        { bankRyo: 5_000, lastBankInterestAt: 123_456, ryo: 5_000 },
    );
    assert.equal(out.bankRyo, 5_000);
    assert.equal(out.lastBankInterestAt, 123_456);
});

// ── Hospital discharge-race guard ───────────────────────────────────────────
// A paid discharge / Healer heal / free checkout clears `hospitalized` server-
// side (api/player/heal.ts) and stamps `lastDischargeAt`. A client autosave that
// was still in flight with the pre-discharge `hospitalized:true` state must NOT
// re-admit the just-released player (which would reset the 60s timer and make
// paid discharge appear broken — "can't leave until the free timer expires").

test('hospital: a stale hospitalized:true save within the discharge grace window does NOT re-admit', () => {
    const out = sanitize(
        { hospitalized: true, hospitalizedUntil: 0 },                                // stale pre-discharge autosave
        { hospitalized: false, hospitalizedUntil: 0, lastDischargeAt: Date.now() },   // server: just discharged via /api/player/heal
    );
    assert.equal(out.hospitalized, false, 'discharge honored — player not re-hospitalized by the stale save');
    assert.equal(out.hospitalizedUntil, 0, 'no fresh hospital timer stamped');
});

test('hospital: a genuine fresh KO (no recent discharge) is hospitalized with a ~60s timer', () => {
    const before = Date.now();
    const out = sanitize({ hospitalized: true }, { hospitalized: false });
    assert.equal(out.hospitalized, true, 'KO hospitalizes the player');
    assert.ok(
        (out.hospitalizedUntil as number) >= before + 60_000 && (out.hospitalizedUntil as number) <= Date.now() + 60_000,
        'a fresh ~60s timer is stamped',
    );
});

test('hospital: an admitted player cannot autosave regenerated HP', () => {
    const hospitalizedUntil = Date.now() + 45_000;
    const hospitalizedAt = Date.now() - 15_000;
    const out = sanitize(
        { hp: 29, maxHp: 500, hospitalized: true, hospitalizedUntil, hospitalizedAt },
        { hp: 0, maxHp: 500, hospitalized: true, hospitalizedUntil, hospitalizedAt },
    );
    assert.equal(out.hospitalized, true);
    assert.equal(out.hp, 0, 'HP stays at zero until a server-authoritative discharge');
    assert.equal(out.hospitalizedUntil, hospitalizedUntil);
    assert.equal(out.hospitalizedAt, hospitalizedAt);
});

test('hospital: a discharge older than the grace window does NOT suppress a later genuine KO', () => {
    const out = sanitize(
        { hospitalized: true },
        { hospitalized: false, lastDischargeAt: Date.now() - 60_000 },   // discharged a minute ago — marker is stale
    );
    assert.equal(out.hospitalized, true, 'an old discharge marker no longer blocks a new hospitalization');
    assert.ok((out.hospitalizedUntil as number) > Date.now(), 'fresh timer stamped for the new KO');
});

test('a split key balance survives an unchanged save and a higher incoming count grants nothing', () => {
    const itemId = 'hollow-gate-key';
    const parts = [{ itemId, count: 3 }, { itemId, count: 20 }];
    for (const original of [
        { itemStacks: parts },
        { itemStacks: [{ itemId, count: 'broken' }, ...parts] },
        { inventory: [itemId], itemStacks: [{ itemId, count: 22 }] },
    ]) for (const count of [23, 100]) {
        const saved = sanitize({ itemStacks: [{ itemId, count }] }, original);
        const total = (saved.itemStacks as Array<{ itemId: string; count: number }>)
            .reduce((sum, row) => sum + (row.itemId === itemId ? row.count : 0), 0);
        assert.equal(total, 23);
    }
});
