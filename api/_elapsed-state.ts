import { migrateRelicRoster } from '../shared/relics.js';
import { reconcileElderFocus } from './village/_elders.js';
import { kv } from './_storage.js';
import { withKvLock } from './_lock.js';
import { mergePreservingImages, safeName } from './_utils.js';
import { hollowGateRunKey } from './hollow-gate/_run-token.js';
import { bumpSaveVersion, unversionedSettledRecord } from './save/_save-version.js';
import { commitPlayerSave } from './save/_commit-player-save.js';
import { remapLegacySector, sectorBiomeOf, WORLD_GEO_VERSION } from '../shared/sector-geo.js';
import { migrateCharacterOwnedPets } from './pet/_owned-pet.js';
import { settlePetBreedingSession } from './pet/_breeding-requirements.js';
import { settleCharacterPetHappiness } from './pet/_happiness.js';
import { pooledVitalRegenEnabled } from './_release-flags.js';

const AURA_SPHERE_ITEM_ID = 'aura-sphere';
export const VITAL_REGEN_MS = 1000;
const BATTLE_LOCK_PREFIX = 'battle-lock:';
export const soloBattleStateKey = (slug: string): string => `battle-state:${slug}`;

/** Solo fights publish a battle projection, not the legacy battle lock.
 * A lapsed projection still excludes recovery until its outcome is settled. */
export function blocksSoloIdleRecovery(value: unknown): boolean {
    const state = value as { version?: unknown; kind?: unknown; sessionId?: unknown; expiresAt?: unknown } | null;
    return state?.version === 1 && state.kind === 'solo-pve'
        && typeof state.sessionId === 'string' && state.sessionId.length > 0
        && Number(state.expiresAt) > 0;
}

export type SaveRecord = Record<string, unknown>;
export type PendingTravel = { destinationSector: number; arrivalAt: number };
export type SettleResult<T extends SaveRecord = SaveRecord> = {
    record: T;
    changed: boolean;
    vitalsChanged: boolean;
    travelChanged: boolean;
    hollowGateRunCleared: boolean;
    /** The world-geo migration stamp advanced — a later read cannot re-derive it for free. */
    geoChanged: boolean;
};

function num(value: unknown, fallback = 0): number {
    const n = Number(value);
    return Number.isFinite(n) ? n : fallback;
}

function floorEpoch(value: unknown): number {
    const n = Math.floor(num(value, 0));
    return n > 0 ? n : 0;
}

function cloneRecord<T extends SaveRecord>(record: T): T {
    return { ...record } as T;
}

function cloneCharacter(character: Record<string, unknown>): Record<string, unknown> {
    return { ...character };
}

export function biomeForSettledSector(sector: number): string {
    return sectorBiomeOf(sector);
}

/**
 * One-time 2026-07 world renumbering (shared/sector-geo.ts). Records without
 * `worldGeoV` were written before the reorg and carry OLD sector numbers —
 * remap them exactly once, then stamp the version. Every save WRITE after the
 * reorg stamps `worldGeoV` (api/save/[name].ts), so only pre-reorg records
 * ever take this path. The rift seal migrates separately at parse time
 * (api/sector/_rift-quest.ts parseRiftQuestSeal — it also lives in its own KV
 * key, which this save-level pass cannot see).
 */
function migrateWorldGeo<T extends SaveRecord>(record: T): { record: T; changed: boolean } {
    if (num(record.worldGeoV, 0) >= WORLD_GEO_VERSION) return { record, changed: false };
    // Nothing sector-shaped to remap → leave the record untouched (keeps this a
    // true no-op for partial records; real saves always carry currentSector, and
    // every post-reorg WRITE stamps the version at the save POST).
    const charRaw = record.character;
    const charQuest = charRaw && typeof charRaw === 'object'
        ? (charRaw as Record<string, unknown>).activeRiftQuest
        : undefined;
    const charSectorPresent = charRaw && typeof charRaw === 'object'
        && Number.isFinite(Number((charRaw as Record<string, unknown>).currentSector));
    if (!Number.isFinite(Number(record.currentSector))
        && !pendingTravelFrom(record.pendingTravel)
        && !charQuest && !charSectorPresent) {
        return { record, changed: false };
    }
    const next = cloneRecord(record);
    const writable = next as Record<string, unknown>;
    writable.worldGeoV = WORLD_GEO_VERSION;
    const sector = Math.floor(num(record.currentSector, Number.NaN));
    if (Number.isFinite(sector)) {
        const remapped = remapLegacySector(sector);
        writable.currentSector = remapped;
        if (typeof record.currentBiome === 'string') writable.currentBiome = sectorBiomeOf(remapped);
    }
    const travel = pendingTravelFrom(record.pendingTravel);
    if (travel) {
        writable.pendingTravel = {
            ...(record.pendingTravel as Record<string, unknown>),
            destinationSector: remapLegacySector(travel.destinationSector),
        };
    }
    const char = record.character;
    if (char && typeof char === 'object') {
        const c = { ...(char as Record<string, unknown>) };
        let charChanged = false;
        const charSector = Math.floor(num(c.currentSector, Number.NaN));
        if (Number.isFinite(charSector)) {
            c.currentSector = remapLegacySector(charSector);
            charChanged = true;
        }
        const quest = c.activeRiftQuest;
        if (quest && typeof quest === 'object' && !Array.isArray(quest)) {
            const target = Math.floor(num((quest as Record<string, unknown>).targetSector, Number.NaN));
            if (Number.isFinite(target)) {
                c.activeRiftQuest = { ...(quest as Record<string, unknown>), targetSector: remapLegacySector(target) };
                charChanged = true;
            }
        }
        if (charChanged) writable.character = c;
    }
    return { record: next, changed: true };
}

function pendingTravelFrom(value: unknown): PendingTravel | null {
    if (!value || typeof value !== 'object') return null;
    const raw = value as Record<string, unknown>;
    const destinationSector = Math.floor(num(raw.destinationSector ?? raw.sector, NaN));
    const arrivalAt = floorEpoch(raw.arrivalAt);
    if (!Number.isFinite(destinationSector) || destinationSector < 0 || destinationSector > 999 || !arrivalAt) return null;
    return { destinationSector, arrivalAt };
}

/** True while a dive is open: an unfinished run, live or lapsed. It earns no
 *  idle recovery (canRegenVitals below). Exported so the save sanitizer's
 *  vitals-gain cap (api/save/_sanitize-progression.ts) grants no allowance on
 *  exactly the same records — the two must never drift apart. */
export function hasActiveHollowGateRun(character: Record<string, unknown>): boolean {
    const run = character.hollowGateRun;
    return Boolean(run && typeof run === 'object' && !(run as Record<string, unknown>).completed);
}

/** The server run token a persisted dive is bound to, if any. A run without one
 *  predates the server-authoritative loop; its liveness is unknowable from KV, so
 *  the self-heal below leaves it alone. */
export function hollowGateRunTokenOf(record: SaveRecord): string | null {
    const char = record.character;
    if (!char || typeof char !== 'object') return null;
    const run = (char as Record<string, unknown>).hollowGateRun;
    if (!run || typeof run !== 'object') return null;
    const token = (run as Record<string, unknown>).runToken;
    return typeof token === 'string' && token ? token : null;
}

function hasEquippedAuraSphere(character: Record<string, unknown>): boolean {
    const equipment = character.equipment;
    if (!equipment || typeof equipment !== 'object') return false;
    const eq = equipment as Record<string, unknown>;
    return eq.aura === AURA_SPHERE_ITEM_ID || eq.accessory === AURA_SPHERE_ITEM_ID;
}

/** Extra vitals per regen tick from an equipped Aura Sphere. Exported so the
 *  save sanitizer's vitals-gain cap (api/save/[name].ts) allows exactly the
 *  rate this file settles — the two must never drift apart. */
export function auraRegenBonus(character: Record<string, unknown>): number {
    if (!hasEquippedAuraSphere(character)) return 0;
    const level = Math.max(1, Math.floor(num(character.auraSphereLevel, 1)));
    if (level >= 300) return 5;
    if (level >= 150) return 2;
    if (level >= 100) return 2;
    if (level >= 1) return 1;
    return 0;
}

/**
 * True when a character is too hurt to start something new — the ONE definition
 * of "hospitalized" that every activity gate reads, so the rule cannot drift
 * between handlers the way it had by 2026-09 (enforced in four handlers, absent
 * from ranked queue, tower entry, dive start and guard signup).
 *
 * The predicate matches what `api/hollow-gate/combat-start.ts` had already
 * settled on: the admission flag, an admission timer that has not run out, or
 * authoritative zero HP. A KO'd character can be carrying `hospitalized:false`
 * for a beat while a settlement lands, so HP is checked too.
 *
 * Fails OPEN on a missing character or a missing `hp` (defaults to alive): a
 * record that predates a field must never lose the ability to play, which is
 * the same call `presence-gating.ts` makes for an unknown level.
 *
 * ⚠ Deliberately NOT reused inside `canRegenVitals` below. That function must
 * keep regenerating a character sitting at 0 HP who was never admitted —
 * folding the `hp <= 0` clause into it would strand them at zero forever.
 */
export function isIncapacitated(character: unknown, now: number = Date.now()): boolean {
    if (!character || typeof character !== 'object') return false;
    const char = character as Record<string, unknown>;
    if (char.hospitalized === true) return true;
    const hospitalizedUntil = floorEpoch(char.hospitalizedUntil);
    if (hospitalizedUntil && now < hospitalizedUntil) return true;
    return num(char.hp, 1) <= 0;
}

function canRegenVitals(character: Record<string, unknown>, battleLocked: boolean, now: number): boolean {
    if (battleLocked) return false;
    if (hasActiveHollowGateRun(character)) return false;
    if (character.hospitalized === true) return false;
    const hospitalizedUntil = floorEpoch(character.hospitalizedUntil);
    if (hospitalizedUntil && now < hospitalizedUntil) return false;
    return true;
}

/** Seconds an EMPTY pool takes to refill by idle recovery alone, at any level. */
export const REGEN_FULL_BAR_SEC = 1800;

/**
 * Idle recovery per tick for one vital, as a share of that vital's own pool.
 *
 * The old rule was a flat 1 point per second shared by all three vitals. It
 * predates the v2 pool curve (COMBAT_RESOURCES_V2), which raised every pool by
 * roughly 5-100x — level 1 holds 500 HP / 1000 chakra and level 100 holds
 * 10,000 of each. Against a flat 1/sec that made a full bar 2h46m at level 100,
 * so resting was dead content across most of the level range. It is the same
 * flat-number drift the owner corrected for cafeteria meals on 2026-07-31
 * (api/player/_cafeteria.ts, whose "~100-HP pools" note refers to the PRE-v2
 * era — do not read it as a current pool size).
 *
 * Measured effect, HP bar from empty: L1 8.3m (unchanged), L20 40m -> 20m,
 * L50 90m -> 30m, L100 2h46m -> 27.8m. Floored at 1, so this can only ever be
 * a speed-up — levels 1-19 keep exactly the rate they had, because their pools
 * are already under REGEN_FULL_BAR_SEC. The Aura Sphere bonus adds on top,
 * unchanged.
 *
 * ⚠ Two mirrors must move with this or vitals appear to FALL on save:
 * the autosave gain ceiling in api/save/[name].ts, and the client's own idle
 * clock in shinobij.client/src/lib/loaded-vitals.ts. `vitalRegenPerTick` is
 * exported so both read this function rather than restating the arithmetic.
 */
export function vitalRegenPerTick(maxPool: unknown, auraBonus = 0, pooled = true): number {
    if (!pooled) return 1 + auraBonus;
    const max = Math.max(0, Math.floor(num(maxPool, 0)));
    return Math.max(1, Math.ceil(max / REGEN_FULL_BAR_SEC)) + auraBonus;
}

function regenVital(character: Record<string, unknown>, key: 'hp' | 'chakra' | 'stamina', maxKey: 'maxHp' | 'maxChakra' | 'maxStamina', amount: number): number {
    const max = Math.max(0, Math.floor(num(character[maxKey], 0)));
    const current = Math.max(0, Math.floor(num(character[key], max)));
    return Math.min(max, current + amount);
}

/**
 * The regeneration cursor: the instant up to which idle recovery has been
 * credited. `_regenAt` is server-owned and carries the sub-second remainder
 * (`cursor + ticks * VITAL_REGEN_MS`, never `now`); a record that predates it
 * falls back to `_saveAt`, exactly the clock regen used before — so migration
 * grants nothing.
 */
export function regenCursorOf(record: SaveRecord): number {
    return floorEpoch(record._regenAt) || floorEpoch(record._saveAt);
}

export type VitalsRegenSettlement<T extends SaveRecord = SaveRecord> = {
    record: T;
    changed: boolean;
    /** Recovery was not eligible (battle lock, Hollow Gate run, hospital). */
    excluded: boolean;
    /** The cursor a follow-up write should carry to keep the remainder; 0 when the record has no clock yet. */
    cursor: number;
};

/**
 * Credit the idle recovery that elapsed since the cursor. Pure.
 *
 * Why a cursor and not `_saveAt` (F13): `_saveAt` is the general mutation
 * timestamp — every server write and every autosave moves it — so a mutation
 * that landed without an owner read first silently discarded all the recovery
 * earned since the last settle, and each settle floored the elapsed seconds
 * and then reset the clock to `now`, dropping up to a second every time. The
 * cursor advances by whole ticks only, so equal elapsed time yields the same
 * recovery whether it is settled in one read or many.
 *
 * Exclusions read real state: a battle lock, an open Hollow Gate run, or an
 * admission. Recovery after a stay counts from `hospitalizedUntil`, never from
 * the admission.
 */
export function settleVitalsRegen<T extends SaveRecord>(
    record: T,
    opts: { now: number; battleLocked: boolean },
): VitalsRegenSettlement<T> {
    const now = Math.max(0, Math.floor(opts.now));
    const char = record.character && typeof record.character === 'object'
        ? record.character as Record<string, unknown>
        : null;
    const stored = regenCursorOf(record);
    if (!char) return { record, changed: false, excluded: false, cursor: stored };
    if (!canRegenVitals(char, Boolean(opts.battleLocked), now)) return { record, changed: false, excluded: true, cursor: stored };
    if (!stored) return { record, changed: false, excluded: false, cursor: 0 };
    const hospitalizedUntil = floorEpoch(char.hospitalizedUntil);
    const cursor = hospitalizedUntil > stored ? hospitalizedUntil : stored;
    const ticks = Math.floor(Math.max(0, now - cursor) / VITAL_REGEN_MS);
    if (ticks <= 0) return { record, changed: false, excluded: false, cursor };
    const nextCursor = cursor + ticks * VITAL_REGEN_MS;
    // Per-pool, so a large pool is not left crawling at the early-game rate.
    const aura = auraRegenBonus(char);
    const pooled = pooledVitalRegenEnabled();
    const hp = regenVital(char, 'hp', 'maxHp', ticks * vitalRegenPerTick(char.maxHp, aura, pooled));
    const chakra = regenVital(char, 'chakra', 'maxChakra', ticks * vitalRegenPerTick(char.maxChakra, aura, pooled));
    const stamina = regenVital(char, 'stamina', 'maxStamina', ticks * vitalRegenPerTick(char.maxStamina, aura, pooled));
    if (hp === num(char.hp, hp) && chakra === num(char.chakra, chakra) && stamina === num(char.stamina, stamina)) {
        // Already full: nothing to write, but the cursor a caller carries forward
        // still advances — recovery is never banked while capped.
        return { record, changed: false, excluded: false, cursor: nextCursor };
    }
    const next = cloneRecord(record);
    const nextChar = cloneCharacter(char);
    nextChar.hp = hp;
    nextChar.chakra = chakra;
    nextChar.stamina = stamina;
    const writable = next as Record<string, unknown>;
    writable.character = nextChar;
    // `_saveAt` stays the write timestamp the autosave gain-cap anchors on;
    // `_regenAt` keeps the remainder.
    writable._saveAt = now;
    writable._regenAt = nextCursor;
    return { record: next, changed: true, excluded: false, cursor: nextCursor };
}

export function settleSaveRecord<T extends SaveRecord>(
    record: T,
    opts: { now?: number; battleLocked?: boolean; hollowGateRunExpired?: boolean } = {},
): SettleResult<T> {
    const now = Math.max(0, Math.floor(opts.now ?? Date.now()));
    const battleLocked = Boolean(opts.battleLocked);
    const geo = migrateWorldGeo(record);
    const base: T = geo.record;
    let next: T = base;
    let changed = geo.changed;
    let vitalsChanged = false;
    let travelChanged = false;
    let hollowGateRunCleared = false;

    let char = base.character && typeof base.character === 'object'
        ? base.character as Record<string, unknown>
        : null;

    // ─── Expired Hollow Gate run self-heal ────────────────────────────────────
    // The shrine is deliberately no-retreat (lib/screen-guards.ts) and the run
    // lives on the SAVE, so once the server token lapses the player is restored
    // into a gate where every action 409s — a permanent trap that previously
    // needed a manual Postgres edit to undo. Dropping the dead run here is the
    // backstop that frees them on the next read even if their client never
    // manages to post the clear.
    //
    // This grants nothing: an expired token can no longer settle, and the in-run
    // haul was never credited (the HG currencies are server-ledger fields that
    // sanitizeCharacterSave freezes for generic saves), so there is nothing to
    // pay out or claw back — only the dead run pointer goes away.
    //
    // `= undefined`, NEVER `delete`: settleSaveRecordForRead persists through
    // mergePreservingImages, which seeds from the STORED record and only
    // overrides keys present on the incoming one. A deleted key is absent, so the
    // stored run would be resurrected right back onto the save; an explicit
    // undefined is an own key that overrides, and JSON drops it on write.
    if (char && opts.hollowGateRunExpired && char.hollowGateRun != null) {
        next = changed ? next : cloneRecord(base);
        char = cloneCharacter(char);
        char.hollowGateRun = undefined;
        char.lastHollowGateStart = undefined;
        (next as Record<string, unknown>).character = char;
        changed = true;
        hollowGateRunCleared = true;
    }

    // Old saves carried a client-authored loading mask here. It is not proof
    // of a journey, even after its deadline. Only travel-lease.ts can commit
    // an arrival; owner reads project its durable lease for the loading UI.
    if (base.pendingTravel != null) {
        next = changed ? next : cloneRecord(base);
        (next as Record<string, unknown>).pendingTravel = null;
        changed = true;
        travelChanged = true;
    }

    if (char) {
        // `next.character` is `char` on every path above (a cleared run assigns
        // its clone; otherwise next === base and char === base.character).
        const regen = settleVitalsRegen(next, { now, battleLocked });
        if (regen.changed) {
            next = regen.record;
            changed = true;
            vitalsChanged = true;
        }
    }

    return { record: next, changed, vitalsChanged, travelChanged, hollowGateRunCleared, geoChanged: geo.changed };
}

/**
 * Whether ONE player holds a legacy battle lock or a solo combat projection.
 * Individual reads also work with mutation stores that do not implement mget.
 */
export async function battleLockedFor(name: string): Promise<boolean> {
    const slug = safeName(name);
    if (!slug) return false;
    const [lock, solo] = await Promise.all([kv.get(battleLockKey(slug)), kv.get(soloBattleStateKey(slug))]);
    return Boolean(lock) || blocksSoloIdleRecovery(solo);
}

/**
 * The key whose presence excludes a player from idle recovery. For a writer
 * that reads through its own injected store instead of `kv`, which
 * battleLockedFor uses.
 */
export function battleLockKey(slug: string): string {
    return `${BATTLE_LOCK_PREFIX}${slug}`;
}

export async function battleLockFlagsForPlayers(names: string[]): Promise<Map<string, boolean>> {
    const slugs = [...new Set(names.map((name) => safeName(name)).filter(Boolean))];
    const flags = new Map<string, boolean>();
    if (!slugs.length) return flags;
    const locks = await kv.mget(...slugs.flatMap(slug => [battleLockKey(slug), soloBattleStateKey(slug)]));
    slugs.forEach((slug, index) => flags.set(slug, Boolean(locks[index * 2]) || blocksSoloIdleRecovery(locks[index * 2 + 1])));
    return flags;
}

/** True when a persisted dive names a server run token that KV no longer holds —
 *  i.e. the run was settled, lost, or its 24h TTL lapsed, and every endpoint will
 *  now 409 it as expired. Costs one KV read, and only for a save that is actually
 *  mid-dive: a player with no open run never pays for this probe. A token-less
 *  legacy run returns false (unknowable — left for the player to walk out of). */
export async function hollowGateRunExpiredFor<T extends SaveRecord>(slug: string, record: T): Promise<boolean> {
    const token = hollowGateRunTokenOf(record);
    if (!slug || !token) return false;
    try {
        return (await kv.get(hollowGateRunKey(slug, token))) == null;
    } catch {
        // Fail toward KEEPING the run: a KV blip is not evidence that a dive
        // expired, and this read must never be the thing that voids a live one
        // (or 500s the save GET of a player who is merely mid-dive).
        return false;
    }
}

export async function settleSaveRecordForRead<T extends SaveRecord>(
    playerName: string,
    record: T,
    opts: { persist?: boolean; now?: number } = {},
): Promise<SettleResult<T>> {
    const slug = safeName(playerName);
    if (!slug) return { record, changed: false, vitalsChanged: false, travelChanged: false, hollowGateRunCleared: false, geoChanged: false };
    const now = Math.max(0, Math.floor(opts.now ?? Date.now()));
    const [lockFlags, hollowGateRunExpired] = await Promise.all([
        battleLockFlagsForPlayers([slug]),
        hollowGateRunExpiredFor(slug, record),
    ]);
    let projected = settleSaveRecord(record, { now, battleLocked: lockFlags.get(slug) === true, hollowGateRunExpired });
    if (projected.record.character && typeof projected.record.character === 'object') {
        const character = await reconcileElderFocus(projected.record.character as Record<string, unknown>);
        if (character !== projected.record.character) projected = { ...projected, record: { ...projected.record, character }, changed: true };
    }
    if (opts.persist && projected.record.character && typeof projected.record.character === 'object') {
        const migrated = migrateCharacterOwnedPets(slug, projected.record.character as Record<string, unknown>);
        const breeding = settlePetBreedingSession(migrated.character, now);
        // Pet bond decay ticks here — the owner's own save read is the once-a-day
        // seam that durably applies it (shared/pet-happiness.ts). It is
        // deliberately owner-only: a foreign profile read must never write.
        const bond = settleCharacterPetHappiness(breeding.character, now);
        const relics = migrateRelicRoster(bond.character);
        if (migrated.changed || breeding.changed || bond.changed || relics.changed) {
            projected = {
                ...projected,
                record: { ...projected.record, character: relics.character },
                changed: true,
            };
        }
    }
    if (!opts.persist || !projected.changed) return projected;

    const saveKey = `save:${slug}`;
    const persisted = await withKvLock<SettleResult<T>>(saveKey, async () => {
        let petStateChanged = false;
        let elderFocusChanged = false;
        const fresh = await kv.get<T>(saveKey);
        if (!fresh) return projected;
        // Re-probe under the lock against the FRESH record: the run token it names
        // may differ from the one we read outside the lock (a dive that just
        // started, or a fresh run minted between the two reads). Re-deriving the
        // flag here keeps a live run from being cleared by a stale observation.
        const [freshFlags, freshExpired] = await Promise.all([
            battleLockFlagsForPlayers([slug]),
            hollowGateRunExpiredFor(slug, fresh),
        ]);
        let next = settleSaveRecord(fresh, { now, battleLocked: freshFlags.get(slug) === true, hollowGateRunExpired: freshExpired });
        if (next.record.character && typeof next.record.character === 'object') {
            const character = await reconcileElderFocus(next.record.character as Record<string, unknown>);
            elderFocusChanged = character !== next.record.character;
            if (elderFocusChanged) next = { ...next, record: { ...next.record, character }, changed: true };
        }
        if (next.record.character && typeof next.record.character === 'object') {
            const migrated = migrateCharacterOwnedPets(slug, next.record.character as Record<string, unknown>);
            const breeding = settlePetBreedingSession(migrated.character, now);
            const bond = settleCharacterPetHappiness(breeding.character, now);
            const relics = migrateRelicRoster(bond.character);
            if (migrated.changed || breeding.changed || bond.changed || relics.changed) {
                next = { ...next, record: { ...next.record, character: relics.character }, changed: true };
                petStateChanged = true;
            }
        }
        if (!next.changed) return next;

        // WRITE always; PUBLISH A VERSION only for a settle a later read could
        // not recompute for itself. These are two different questions, and
        // conflating them is what has broken this function twice.
        //
        // The write is unconditional because server-authoritative admissions
        // (`training/start.ts`, the Weekly Boss, combat starts) read the raw
        // `save:` row under their own lock and debit from exactly what they find
        // there. If an owner GET only projected regeneration, those mutations
        // would keep seeing pre-regeneration stamina/HP forever and could refuse
        // an action the player's own authoritative read had just shown as ready.
        // `api/save/_elapsed-vital-consumers.test.ts` pins that end-to-end.
        //
        // The BUMP is what must not happen for a projection-only settle. Vitals
        // regen is re-derived from `_saveAt` on every read, so it tells the
        // owner's open client nothing it cannot compute itself — but bumping
        // declared that client's base version stale. With VITAL_REGEN_MS = 1s
        // that fired on essentially every owner read below full vitals, so the
        // next autosave echoed a stale `_baseSaveVersion`, took a 409, and the
        // conflict recovery captured a "device draft" for a divergence that never
        // existed. Travel arrival, an expired Hollow Gate run, the geo migration
        // and pet breeding/bond decay DO carry state no reader can re-derive, so
        // they still publish a version the client is required to adopt.
        //
        // ⛔ History: this guard was added in `d453f9257`, then silently dropped
        // by the merge `d9ef64aa9` ("integrate upstream save recovery into Phase
        // 2"), which put the 409 loop straight back into production. `git log -S`
        // does not surface a loss inside a merge. The four discriminators below
        // exist for nothing else — if they ever go unread again, this regressed.
        const durable = next.travelChanged || next.hollowGateRunCleared || next.geoChanged || petStateChanged || elderFocusChanged;
        // A projection-only settle already carries `_saveAt = now` (set by the
        // vitals branch of settleSaveRecord), so the next read still measures
        // elapsed time from this write even though the version stands still.
        // A durable settle touches no vital, so it carries the regen cursor the
        // settle computed (or the stored one) instead of fencing it to now.
        const settled = durable
            ? bumpSaveVersion(next.record, { regenAt: regenCursorOf(next.record) || undefined })
            : unversionedSettledRecord(next.record);
        // Commit only over the exact row read above. This lock is not failClosed
        // (contention falls through to an unlocked run) and its TTL is not renewed,
        // while the reads above can stall on the pool — so another writer (a
        // reward, a claim, an autosave) can commit in between. A plain set would
        // revert that commit. Losing the race costs nothing: every owner read
        // re-derives this settle, so return the unpersisted projection instead.
        // Versioned or not, the commit raises the row's write counter
        // (`_writeSeq`, api/save/_save-write-seq.ts): the unversioned settle
        // keeps the client's version, never the server's compare key.
        const committed = await commitPlayerSave(kv, saveKey, fresh, mergePreservingImages(settled, fresh) as Record<string, unknown>);
        if (!committed) return projected;
        return { ...next, record: settled };
    });
    return persisted;
}
