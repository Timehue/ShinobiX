/*
 * The Beast migration (shared/beast-migration.ts has the rules): the shared
 * row, each player's own row, where they really are, the rolls, and the hand
 * over to the wild capture.
 *
 *   migration:current         the herd: its route, the beasts in each sector,
 *                             and how wary it has been made.
 *   migration-stalk:<slug>    one player's stalk, and the throw it ended in.
 *
 * A player's row is the first word on what they did; the shared row counts the
 * beasts they made bolt. That count only grows, so counting the same row twice
 * changes nothing, and a lost count is made good on the player's next read. The
 * two rows are never locked at once.
 *
 * Nothing here trusts the browser:
 *   - every action but walking away is refused unless the server's own presence
 *     record puts the player in the beast's sector;
 *   - every beat is played by the server from its own row, and names the beat it
 *     answers, so a request sent twice plays once;
 *   - the opening a throw earns is sealed on the player's row under a request id
 *     only that throw has. /api/pet/encounter-start mints the beast for that id
 *     and /api/pet/wild-binding reads the opening back from here.
 *
 * Nothing a player must work out can be worked out from what they are sent. The
 * rules ship in the browser bundle and every id is public, so a stalk's temper
 * and signs are drawn from a random key made when the stalk starts. The key, the
 * temper and the signs still to come stay on the player's row and are in no
 * reply.
 */
import { createHash, randomBytes, randomInt, randomUUID } from 'node:crypto';
import { kv } from '../_storage.js';
import { withKvLock } from '../_lock.js';
import { safeName } from '../_utils.js';
import { postVillageHerald } from '../_announce.js';
import { isIncapacitated } from '../_elapsed-state.js';
import { onlineStore } from '../_realtime/online-store.js';
import { fieldActionBlockedByClaimedBattle } from '../_sector-presence-gate.js';
import { unresolvedFreeDungeonMiss } from '../dungeon/_run.js';
import { readActivePetEncounter } from '../pet/_active-encounter.js';
import { PET_CATALOG } from '../pet/_catalog.js';
import { wildEncounterLimitReached } from '../pet/_encounter-quota.js';
import { cleanPetAttemptReceipt, cleanPetEncounterPointer, petEncounterPointerIsResolved, petEncounterRequestKey, PET_ENCOUNTER_POINTER_TTL_SECONDS } from '../pet/_encounter-pointer.js';
import { sealCount } from '../pet/_wild-binding-seal.js';
import { WILD_BINDING_SEALS } from '../../shared/wild-binding.js';
import { isNightOnlyWildPet } from '../../shared/night-pets.js';
import { MERCHANT_VILLAGES } from '../../shared/merchant-run.js';
import {
    MIGRATION_GROWN_RARE_CHANCE, MIGRATION_STOPS, isMigrationMove, isMigrationRequestId, migrationBeat, migrationCredit, migrationEndsAt, migrationLeave, migrationPlayerSettle,
    migrationSector, migrationStalkStart, migrationStatus, migrationThrowNow, migrationView, newMigration, newMigrationPlayer,
    type Migration, type MigrationBeast, type MigrationHerd, type MigrationOpening, type MigrationPlayer, type MigrationResult, type MigrationStalk, type MigrationThrow, type MigrationView,
} from '../../shared/beast-migration.js';

export const MIGRATION_KEY = 'migration:current';
/** Both rows outlive the capture fight a throw can leave open. */
const ROW_TTL_SEC = PET_ENCOUNTER_POINTER_TTL_SECONDS + 2 * 24 * 60 * 60;
/** A presence beat older than this no longer counts as standing in the sector. */
const PRESENT_MS = 45_000;
const lockOptions = { failClosed: true, maxAttempts: 10, baseBackoffMs: 30 } as const;
const playerKey = (slug: string) => `migration-stalk:${slug}`;

type Save = { character?: Record<string, unknown> } | null | undefined;
type Random = () => number;
const secureRandom: Random = () => randomInt(1_000_000_000) / 1_000_000_000;

/** A stalk's dice. A roll can be made only by someone who holds the key. */
function stalkDice(): { key: string; roll: (label: string) => number } {
    const key = randomBytes(16).toString('hex');
    return { key, roll: (label) => createHash('sha256').update(`${key}:${label}`).digest().readUInt32BE(0) / 2 ** 32 };
}

// ─── the rows ───────────────────────────────────────────────────────────────

async function readMigration(): Promise<Migration | null> {
    const raw = await kv.get<Migration>(MIGRATION_KEY);
    return raw && typeof raw === 'object' && raw.version === 1 && typeof raw.id === 'string' && Array.isArray(raw.route) && Array.isArray(raw.herds) && !!raw.bolts ? raw : null;
}
const writeMigration = (migration: Migration) => kv.set(MIGRATION_KEY, migration, { ex: ROW_TTL_SEC });

async function readPlayerRow(slug: string): Promise<MigrationPlayer | null> {
    const raw = await kv.get<MigrationPlayer>(playerKey(slug));
    return raw && typeof raw === 'object' && raw.version === 1 && typeof raw.migrationId === 'string' && Array.isArray(raw.gone) ? raw : null;
}
/** A player's row for this migration. From an earlier one only the throw is kept. */
async function readPlayer(slug: string, migration: Migration): Promise<MigrationPlayer> {
    const stored = await readPlayerRow(slug);
    return stored?.migrationId === migration.id ? stored : newMigrationPlayer(migration.id, stored?.thrown ?? null);
}

/** Change a player's row under its lock. `change` sees the row brought up to now. */
async function changePlayer<T>(slug: string, migration: Migration, now: number, change: (player: MigrationPlayer) => { player: MigrationPlayer; value: T }): Promise<T> {
    return withKvLock(playerKey(slug), async () => {
        const seen = await readPlayer(slug, migration);
        const { player, value } = change(migrationPlayerSettle(seen, migration, now));
        // A row nobody has touched yet is not written until something happens on it.
        if (player !== seen) await kv.set(playerKey(slug), player, { ex: ROW_TTL_SEC });
        return value;
    }, lockOptions);
}

/**
 * How the capture a throw led to has ended, or null while it is open. The wild
 * encounter's own receipt is the record; nothing has to report back here.
 */
async function throwResult(slug: string, thrown: MigrationThrow, now: number): Promise<MigrationThrow['result']> {
    if (thrown.result || thrown.metAt === null) return thrown.result;
    const receipt = cleanPetAttemptReceipt(await kv.get(petEncounterRequestKey(slug, thrown.requestId)));
    if (receipt?.resolvedAt) return receipt.resolution === 'befriended' ? 'bound' : 'lost';
    // Met, but the encounter was never minted and its time is up.
    return !receipt && now >= thrown.until ? 'lost' : null;
}

/** A player's row as it stands now. Takes the lock only when something has moved it. */
async function currentPlayer(slug: string, migration: Migration, now: number): Promise<MigrationPlayer> {
    const player = await readPlayer(slug, migration);
    const result = player.thrown ? await throwResult(slug, player.thrown, now) : null;
    if (migrationPlayerSettle(player, migration, now) === player && result === (player.thrown?.result ?? null)) return player;
    return changePlayer(slug, migration, now, (fresh) => {
        const settled = result && fresh.thrown && !fresh.thrown.result && fresh.thrown.requestId === player.thrown?.requestId ? { ...fresh, thrown: { ...fresh.thrown, result } } : fresh;
        return { player: settled, value: settled };
    });
}

/** Count the beasts a player has made bolt on the shared row. Takes the lock only when there is something new. */
async function credit(slug: string, player: MigrationPlayer, seen: Migration, now: number): Promise<Migration> {
    if (migrationCredit(seen, slug, player.bolts, now) === seen) return seen;
    return withKvLock(MIGRATION_KEY, async () => {
        const fresh = await readMigration();
        if (!fresh || fresh.id !== seen.id) return seen;
        const counted = migrationCredit(fresh, slug, player.bolts, now);
        if (counted !== fresh) await writeMigration(counted);
        return counted;
    }, lockOptions);
}

/** The server's own word on whether this player is standing in that sector now. */
function presentIn(slug: string, sector: number, now: number): boolean {
    const presence = onlineStore.get(slug);
    return !!presence && presence.sector === sector && now - presence.lastSeenAt < PRESENT_MS && !(presence.travelingUntil && presence.travelingUntil > now);
}

// ─── what the player sees and does ──────────────────────────────────────────

export type BeastMigrationState = { migration: MigrationView | null };

const stateOf = (slug: string, migration: Migration, player: MigrationPlayer, character: Record<string, unknown>, now: number): BeastMigrationState => ({
    migration: migrationView(migration, player, {
        here: (sector) => presentIn(slug, sector, now), seals: WILD_BINDING_SEALS.reduce((sum, seal) => sum + sealCount(character, seal.id), 0),
    }, now),
});

/** The migration as this player sees it now, or `migration: null` when none is out. */
export async function beastMigrationFor(slug: string, save: Save, now = Date.now()): Promise<BeastMigrationState | null> {
    const character = save?.character;
    if (!character) return null;
    const seen = await readMigration();
    if (!seen) return { migration: null };
    const player = await currentPlayer(slug, seen, now);
    // A count that was lost between the two rows is made good here.
    return stateOf(slug, await credit(slug, player, seen, now), player, character, now);
}

type Refusal = { status: number; error: string };
/** Whether the capture at the end of a stalk could be opened now. Asked before the stalk starts, and again at the throw. */
async function captureBlocked(slug: string, character: Record<string, unknown>, now: number, before: string): Promise<Refusal | null> {
    const active = cleanPetEncounterPointer(await readActivePetEncounter(slug));
    if (active && !petEncounterPointerIsResolved(active, await kv.get(petEncounterRequestKey(slug, active.requestId)))) return { status: 409, error: `Finish the wild encounter you are in before you ${before}.` };
    if (unresolvedFreeDungeonMiss(character)) return { status: 409, error: `Finish exploring what you found on the road before you ${before}.` };
    if (await wildEncounterLimitReached(slug, new Date(now).toISOString().slice(0, 10))) return { status: 429, error: 'You have used every wild pet search today, so you could not face the beast. Searches reset at midnight UTC.' };
    return null;
}

export const MIGRATION_ACTIONS = ['stalk', 'beat', 'throw', 'leave'] as const;
export type MigrationAction = (typeof MIGRATION_ACTIONS)[number];
export type MigrationActResult = { ok: true; state: BeastMigrationState } | { ok: false; status: number; error: string };

/** One thing the player does. `stalk` names the beast, `beat` the answer and the beat it answers, `throw` the beat. */
export async function beastMigrationAct(slug: string, save: Save, action: MigrationAction, input: { kind?: unknown; move?: unknown; beat?: unknown }, now = Date.now()): Promise<MigrationActResult> {
    const character = save?.character;
    if (!character) return { ok: false, status: 404, error: 'No character.' };
    if (action !== 'leave' && isIncapacitated(character, now)) return { ok: false, status: 409, error: 'You are in the hospital.' };
    const migration = await readMigration();
    if (!migration) return { ok: false, status: 409, error: 'No herd is on the move.' };
    if (action !== 'leave') {
        const fighting = fieldActionBlockedByClaimedBattle(slug);
        if (fighting) return { ok: false, status: fighting.status, error: fighting.error };
    }
    const { move } = input;
    if (action === 'beat' && !isMigrationMove(move)) return { ok: false, status: 400, error: 'Choose what to do.' };
    // An earlier throw is settled first, so a capture that has ended does not hold up a new stalk.
    const before = await currentPlayer(slug, migration, now);
    const sector = action === 'stalk' ? migrationSector(migration, now) : before.stalk?.sector ?? migrationSector(migration, now);
    if (action !== 'leave' && !presentIn(slug, sector, now)) return { ok: false, status: 409, error: action === 'stalk' ? `The herd is in sector ${sector}. Go there first.` : `The beast is in sector ${sector}. Go back there first.` };
    if (action === 'stalk' || action === 'throw') {
        const blocked = await captureBlocked(slug, character, now, action === 'stalk' ? 'stalk a beast' : 'throw');
        if (blocked) return { ok: false, ...blocked };
    }
    const result = await changePlayer<MigrationResult>(slug, migration, now, (player) => {
        const done = action === 'stalk' ? migrationStalkStart(player, migration, input.kind, stalkDice(), now)
            : action === 'beat' && isMigrationMove(move) ? migrationBeat(player, move, input.beat)
                : action === 'throw' ? migrationThrowNow(player, `herd_${randomBytes(12).toString('hex')}`, input.beat, now)
                    : migrationLeave(player);
        return { player: done.ok ? done.player : player, value: done };
    });
    if (!result.ok) return { ok: false, status: 409, error: result.error };
    return { ok: true, state: stateOf(slug, await credit(slug, result.player, migration, now), result.player, character, now) };
}

// ─── the capture (api/pet/encounter-start.ts and api/pet/wild-binding.ts) ───

const thrownFor = async (slug: string, requestId: unknown): Promise<MigrationThrow | null> => {
    if (!isMigrationRequestId(requestId)) return null;
    const thrown = (await readPlayerRow(slug))?.thrown;
    return thrown?.requestId === requestId ? thrown : null;
};

/** The throw this request id belongs to, when its beast may be faced in this sector now. Otherwise null. */
export async function loadMigrationThrow(slug: string, requestId: string, sector: number, now = Date.now()): Promise<MigrationThrow | null> {
    const thrown = await thrownFor(slug, requestId);
    return thrown && thrown.sector === sector && !thrown.result && (thrown.metAt !== null || now < thrown.until) ? thrown : null;
}

/**
 * Stamp the throw as met. encounter-start calls it BEFORE it mints the beast: a
 * crash between the two leaves a met throw that mints on the retry, never a
 * minted beast whose fight cannot prove where it came from.
 */
export async function meetMigrationThrow(slug: string, requestId: string, now: number): Promise<void> {
    await withKvLock(playerKey(slug), async () => {
        const player = await readPlayerRow(slug);
        if (player?.thrown?.requestId !== requestId) throw new Error('The throw is no longer on the row.');
        if (player.thrown.metAt === null) await kv.set(playerKey(slug), { ...player, thrown: { ...player.thrown, metAt: now } }, { ex: ROW_TTL_SEC });
    }, lockOptions);
}

/** Whether a minted wild encounter came from a throw this player made. wild-binding's proof of discovery. */
export async function beastMigrationDiscovery(slug: string, requestId: unknown): Promise<boolean> {
    return ((await thrownFor(slug, requestId))?.metAt ?? null) !== null;
}

/** The opening a capture fight was earned with, or null for every encounter that is not from a migration. */
export async function beastMigrationOpening(slug: string, requestId: unknown): Promise<MigrationOpening | null> {
    return (await thrownFor(slug, requestId))?.opening ?? null;
}

// ─── the herd's beasts ──────────────────────────────────────────────────────

const POOLS = Object.fromEntries((['standard', 'rare'] as const).map((rarity) => [rarity, Object.values(PET_CATALOG)
    .filter((pet) => pet.rarity === rarity && pet.wildSpawnable !== false && !isNightOnlyWildPet(String(pet.id)))])) as Record<'standard' | 'rare', Array<(typeof PET_CATALOG)[string]>>;

/** The three beasts of one sector, from the game's own wild pets. No two are the same species. */
export function rollMigrationHerd(random: Random = secureRandom): MigrationHerd {
    const taken = new Set<string>();
    const beast = (rarity: 'standard' | 'rare'): MigrationBeast => {
        const pool = POOLS[rarity].filter((pet) => !taken.has(String(pet.id)));
        const pet = pool[Math.min(pool.length - 1, Math.floor(random() * pool.length))]!;
        taken.add(String(pet.id));
        return { species: String(pet.id), name: String(pet.name), rarity };
    };
    return { straggler: beast('standard'), grown: beast(random() < MIGRATION_GROWN_RARE_CHANCE ? 'rare' : 'standard'), leader: beast('rare') };
}

// ─── starting and stopping (admin) ──────────────────────────────────────────

export const readMigrationRow = readMigration;
/** For tests: a player's row as stored, key and all. Never hand it to a reply. */
export const readMigrationPlayerRow = readPlayerRow;
/** A named player's stalk under way as the server holds it. For the admin endpoint alone: the play-through test reads the right answers from it. */
export async function readMigrationStalk(playerName: string, now = Date.now()): Promise<MigrationStalk | null> {
    const slug = safeName(playerName), migration = await readMigration();
    if (!slug || !migration) return null;
    const { stalk } = await currentPlayer(slug, migration, now);
    return stalk?.status === 'stalking' ? stalk : null;
}

/** Set a herd walking and tell every village. `hopMs` is its stay in each sector and `sector` where it sets out from. */
export async function startMigration(input: { hopMs?: unknown; sector?: unknown } = {}, now = Date.now()): Promise<{ ok: true; migration: Migration } | { ok: false; error: string }> {
    const started = await withKvLock(MIGRATION_KEY, async () => {
        const current = await readMigration();
        if (current && migrationStatus(current, now) === 'walking') return { ok: false as const, error: 'A herd is already on the move.' };
        const migration = newMigration({ id: randomUUID().replace(/-/g, '').slice(0, 16), now, herds: Array.from({ length: MIGRATION_STOPS }, () => rollMigrationHerd()), hopMs: input.hopMs, sector: input.sector });
        if (!migration) return { ok: false as const, error: 'A herd cannot set out from that sector.' };
        if ((await writeMigration(migration)) === null) throw new Error('Migration write rejected.');
        return { ok: true as const, migration };
    }, lockOptions);
    if (started.ok) {
        const { migration } = started, minutes = Math.max(1, Math.round((migrationEndsAt(migration) - now) / 60_000));
        const message = `A herd of wild beasts is crossing the wilds. It is in sector ${migration.route[0]} now and heading for sector ${migration.route[1]}. It will be gone in ${minutes} minutes. Find it, pick a beast and stalk it: the better you read it, the easier it is to bind.`;
        await Promise.all(MERCHANT_VILLAGES.map((village) => postVillageHerald(village, 'A herd is on the move', message, { receiptId: `migration:${migration.id}:${village}` })))
            .catch((error) => console.warn('[beast-migration] herald failed', error instanceof Error ? error.message : String(error)));
    }
    return started;
}

export async function stopMigration(now = Date.now()): Promise<boolean> {
    return withKvLock(MIGRATION_KEY, async () => {
        const migration = await readMigration();
        if (!migration || migrationStatus(migration, now) !== 'walking') return false;
        await writeMigration({ ...migration, stopped: true });
        return true;
    }, lockOptions);
}
