/**
 * Catacombs boss fights (step C-2): the call, the fight and what it leaves.
 *
 * Each floor holds two bosses (owner ruling 2026-12-04), so a party can split
 * up. A member standing on a boss's tile opens a 20-second call. Teammates
 * on that floor may join it, and whoever joined fights. A lone member may skip
 * the wait and fight alone. The fight is a Tower-engine session the server
 * builds from the fighters' saves, so the Tower's own turn endpoints drive it.
 *
 * The run owns the result. A win kills the boss for the whole party and each
 * fighter keeps the health they finished on. A loss knocks every fighter out
 * for a minute; they wake at that floor's stairs and the boss is whole again.
 * Nothing here touches a save (owner ruling C7: no hospital).
 *
 * Shared state (the boss, the call) is on the run row under the run's lock.
 * Each fighter's health and knockout is on their own row under its own lock.
 */
import { randomBytes, randomInt, randomUUID } from 'node:crypto';
import { kv as realKv } from '../_storage.js';
import { loadAdminCombatContent } from '../_admin-content.js';
import { resolvePveGapClosingJutsu } from '../_ai-opponent-loadout.js';
import { augmentSaveWithForgedDefs } from '../_forged-item-registry.js';
import { isIncapacitated } from '../_elapsed-state.js';
import { creditClanObjective } from '../clan/_objective-credit.js';
import { claimTowerBattleLeases, releaseTowerBattleLeases } from '../towers/_battle-lease.js';
import { closeCatacombsFightSession } from './_fight-close.js';
import { sealCatacombsProfession } from './_professions.js';
import type { SquadMemberInput } from '../towers/_encounter.js';
import { runAiUntilHuman, startRound } from '../towers/_engine.js';
import { terminalizeLapsedTowerRun } from '../towers/_lapse.js';
import { sealTowerFighter, sealTowerItemCharges } from '../towers/_seal.js';
import { withTowerSessionMutation } from '../towers/_session-mutation.js';
import { makeRng } from '../towers/_sim.js';
import { stampTurnClock } from '../towers/_tower-mp.js';
import { clearTowerInvite, readSession, setTowerInvite, writeSession, TOWER_SESSION_TTL } from '../towers/_tower-store.js';
import type { TowerSession } from '../towers/_tower-session.js';
import { CATACOMBS_PARTY_MAX, catacombsBoard, type CatacombsFloor } from '../../shared/catacombs.js';
import { catacombsBossTiles } from '../../shared/catacombs-boss.js';
import { CATACOMBS_KNOCKOUT_POINT_LOSS, catacombsBossPoints } from '../../shared/catacombs-mobs.js';
import { buildCatacombsBossEncounter, catacombsBossById, catacombsBossesForFloor, CATACOMBS_BOSSES_PER_FLOOR } from './_bosses.js';
import {
    catacombsBossFloorOf,
    catacombsDepsOf,
    catacombsMemberHeld,
    catacombsMemberKey,
    catacombsRunKey,
    catacombsStandOn,
    editCatacombsMember,
    editCatacombsRun,
    type CatacombsBossCall,
    type CatacombsBossState,
    type CatacombsDeps,
    type CatacombsMemberRow,
    type CatacombsRun,
} from './_run.js';

/** Plan, section 6: "stepping onto a boss tile opens a 20-second call". */
export const CATACOMBS_BOSS_CALL_MS = 20_000;
/** Owner ruling C7: a knocked-out fighter wakes at the stairs 60 seconds later. */
export const CATACOMBS_KNOCKOUT_MS = 60_000;
/** DRAFT, not owner-approved: the share of full health a knocked-out fighter wakes with. */
export const CATACOMBS_WAKE_HP_SHARE = 0.5;
/** A reserved fight whose session never appeared is given up after this long. */
const FIGHT_PUBLISH_GRACE_MS = 2 * 60_000;

export const CATACOMBS_FIGHT_ID = /^catab-[a-f0-9]{32}$/;

export type CatacombsBossFailure = { ok: false; status: number; code: string; error: string };
export type CatacombsBossResult<T> = ({ ok: true } & T) | CatacombsBossFailure;
const refuse = (status: number, code: string, error: string): CatacombsBossFailure => ({ ok: false, status, code, error });

/**
 * The bosses of a new run: two per floor, drawn from the seed out of that
 * depth's bosses, in rooms far from the stairs and from each other. A floor's
 * first is keyed "<floor>" and its second "<floor>b".
 */
export function catacombsBossesFor(seed: string, depth: number): Record<string, CatacombsBossState> {
    const bosses: Record<string, CatacombsBossState> = {};
    for (let floor = 1; floor <= depth; floor += 1) {
        const tiles = catacombsBossTiles(catacombsBoard(seed, floor, depth), CATACOMBS_BOSSES_PER_FLOOR);
        const drawn = catacombsBossesForFloor(seed, floor, depth, tiles.length);
        tiles.forEach((tile, index) => {
            const boss = drawn[index];
            if (boss) bosses[`${floor}${index ? String.fromCharCode(97 + index) : ''}`] = { bossId: boss.id, name: boss.name, floor, tile };
        });
    }
    return bosses;
}

/** The run's bosses on one floor, with the key each is stored under. */
export function catacombsBossesOn(run: CatacombsRun, floor: number): Array<[string, CatacombsBossState]> {
    return Object.entries(run.bosses ?? {}).filter(([key, boss]) => catacombsBossFloorOf(key, boss) === floor);
}

const tileOf = (member: CatacombsMemberRow, floor: CatacombsFloor) => member.y * floor.width + member.x;
const callOpen = (call: CatacombsBossCall | undefined, now: number) => !!call && !call.fightRunId && now < call.closesAt;
/** A call that closed with no fight reserved, or whose fight never got a session, is over. */
const callSpent = (call: CatacombsBossCall, now: number) => !call.fightRunId && now >= call.closesAt + FIGHT_PUBLISH_GRACE_MS;
/** How long after a call closes its fighters are still left alone by mobs, while the fight is started. */
const CALL_START_GRACE_MS = 10_000;
/**
 * Whether a call keeps this member out of a mob's reach: while it is open, for
 * a moment after it closes, and while its fight is being published. A call
 * nobody turned into a fight protects no one.
 */
export const catacombsCallHolds = (call: CatacombsBossCall | undefined, slug: string, now: number) =>
    !!call && call.joined.includes(slug) && (call.fightRunId ? now < (call.fightStartedAt ?? 0) + FIGHT_PUBLISH_GRACE_MS : now < call.closesAt + CALL_START_GRACE_MS);

async function fitMember(run: CatacombsRun, slug: string, deps: CatacombsDeps): Promise<CatacombsBossResult<{ member: CatacombsMemberRow }>> {
    const { kv, now } = catacombsDepsOf(deps);
    const member = await kv.get<CatacombsMemberRow>(catacombsMemberKey(run.id, slug));
    if (!member || member.leftAt) return refuse(409, 'left-run', 'You have left that run.');
    const held = catacombsMemberHeld(member, now());
    if (held) return refuse(409, held.code, held.error);
    return { ok: true, member };
}

/**
 * Open the call from the boss tile. `solo` skips the wait: nobody else may
 * join, and the fight can start at once. Asking again returns the open call.
 */
export async function openCatacombsBossCall(run: CatacombsRun, slug: string, solo: boolean, deps: CatacombsDeps = {}): Promise<CatacombsBossResult<{ floor: number; call: CatacombsBossCall }>> {
    const { now: clock } = catacombsDepsOf(deps);
    const fit = await fitMember(run, slug, deps);
    if (!fit.ok) return fit;
    const floor = run.floors[String(fit.member.floor)];
    const key = floor && catacombsBossesOn(run, fit.member.floor).find(([, boss]) => boss.tile === tileOf(fit.member, floor))?.[0];
    if (!floor || !key) return refuse(409, 'no-boss', 'Stand on the boss tile first.');
    const result = await editCatacombsRun<CatacombsBossResult<{ floor: number; call: CatacombsBossCall }>>(run.id, (current) => {
        const now = clock();
        const boss = current.bosses?.[key];
        if (!boss) return { run: null, value: refuse(409, 'no-boss', 'There is no boss here.') };
        if (boss.defeatedAt) return { run: null, value: refuse(409, 'boss-dead', 'That boss is already dead.') };
        if (boss.call && !callSpent(boss.call, now)) {
            if (boss.call.fightRunId) return { run: null, value: refuse(409, 'fight-running', 'A fight with this boss is under way.') };
            if (boss.call.joined.includes(slug)) return { run: null, value: { ok: true, floor: floor.floor, call: boss.call } };
            return { run: null, value: refuse(409, 'call-open', 'A teammate has already called this fight. Join it.') };
        }
        const call: CatacombsBossCall = { id: randomUUID(), by: slug, openedAt: now, closesAt: solo ? now : now + CATACOMBS_BOSS_CALL_MS, joined: [slug] };
        return { run: { ...current, bosses: { ...current.bosses, [key]: { ...boss, call } } }, value: { ok: true, floor: floor.floor, call } };
    }, deps);
    return result ?? refuse(409, 'run-ended', 'That Catacombs run is over.');
}

/**
 * Join an open call on the floor this member is on: the call of the boss
 * `bossKey` names, or the first open one when it names none.
 */
export async function joinCatacombsBossCall(run: CatacombsRun, slug: string, deps: CatacombsDeps = {}, bossKey?: string): Promise<CatacombsBossResult<{ floor: number; call: CatacombsBossCall }>> {
    const { now: clock } = catacombsDepsOf(deps);
    const fit = await fitMember(run, slug, deps);
    if (!fit.ok) return fit;
    const result = await editCatacombsRun<CatacombsBossResult<{ floor: number; call: CatacombsBossCall }>>(run.id, (current) => {
        const [key, boss] = catacombsBossesOn(current, fit.member.floor)
            .find(([name, state]) => (!bossKey || name === bossKey) && callOpen(state.call, clock())) ?? [];
        const call = boss?.call;
        if (!key || !boss || !call) return { run: null, value: refuse(409, 'no-call', 'There is no open call on this floor.') };
        if (call.joined.includes(slug)) return { run: null, value: { ok: true, floor: fit.member.floor, call } };
        if (call.joined.length >= CATACOMBS_PARTY_MAX) return { run: null, value: refuse(409, 'call-full', 'That fight is full.') };
        const next = { ...call, joined: [...call.joined, slug] };
        return { run: { ...current, bosses: { ...current.bosses, [key]: { ...boss, call: next } } }, value: { ok: true, floor: fit.member.floor, call: next } };
    }, deps);
    return result ?? refuse(409, 'run-ended', 'That Catacombs run is over.');
}

/**
 * Read each fighter's save and seal them for the Tower engine. A fighter who
 * was put in hospital by another mode since the run began fights nowhere, here
 * included: their name comes back instead.
 */
export async function sealFighters(slugs: readonly string[]): Promise<{ squad: SquadMemberInput[]; gapClosingJutsu: ReturnType<typeof resolvePveGapClosingJutsu>; hospitalized?: undefined } | { hospitalized: string } | null> {
    const [admin, saves] = await Promise.all([
        loadAdminCombatContent(),
        realKv.mget<Record<string, unknown>[]>(...slugs.map((slug) => `save:${slug}`)),
    ]);
    const squad: SquadMemberInput[] = [];
    for (const [index, slug] of slugs.entries()) {
        const record = await augmentSaveWithForgedDefs(saves[index] ?? null);
        const character = record?.character as Record<string, unknown> | undefined;
        if (!record || !character) return null;
        if (isIncapacitated(character)) return { hospitalized: String(character.name ?? slug) };
        const sealed = sealTowerFighter(character, record, {}, admin);
        sealCatacombsProfession(sealed, character);
        squad.push({
            id: `sq-${squad.length}`, name: String(character.name ?? slug), ownerSlug: slug, ai: false,
            character: sealed, itemCharges: sealTowerItemCharges(character),
        });
    }
    return { squad, gapClosingJutsu: resolvePveGapClosingJutsu(admin) };
}

/**
 * Start the fight for everyone who joined. Any of them may ask, once the call
 * has closed (a solo call closes as it opens). The reservation is on the run
 * row, so asking again returns the same fight and can never start a second.
 */
export async function startCatacombsBossFight(run: CatacombsRun, slug: string, deps: CatacombsDeps = {}): Promise<CatacombsBossResult<{ floor: number; fightRunId: string; fighters: string[] }>> {
    const { kv, now: clock } = catacombsDepsOf(deps);
    const mine = await kv.get<CatacombsMemberRow>(catacombsMemberKey(run.id, slug));
    if (!mine || mine.leftAt) return refuse(409, 'left-run', 'You have left that run.');
    const latest = await kv.get<CatacombsRun>(catacombsRunKey(run.id));
    // The boss on this floor whose call this member joined (a floor holds two).
    const key = (latest ? catacombsBossesOn(latest, mine.floor) : []).find(([, boss]) => boss.call?.joined.includes(slug))?.[0];
    if (!key) return refuse(409, 'no-call', 'Call the fight from the boss tile first.');
    // Since joining the call a member may have walked to another floor, left, or been caught or
    // knocked out by a mob. Only those still free on this floor are seated.
    const free = (row: CatacombsMemberRow | null) => !!row && !row.leftAt && row.floor === mine.floor && !row.fightRunId && !catacombsMemberHeld(row, clock());
    if (!mine.fightRunId) {
        const held = catacombsMemberHeld(mine, clock());
        if (held) return refuse(409, held.code, held.error);
    }
    const open = latest?.bosses?.[key]?.call;
    const seated = new Set<string>();
    if (open && !open.fightRunId) {
        for (const name of open.joined) if (name === slug || free(await kv.get<CatacombsMemberRow>(catacombsMemberKey(run.id, name)))) seated.add(name);
    }
    type Reserved = CatacombsBossResult<{ call: CatacombsBossCall; boss: CatacombsBossState }>;
    const reserved = await editCatacombsRun<Reserved>(run.id, (current) => {
        const now = clock();
        const boss = current.bosses?.[key];
        const call = boss?.call;
        if (!boss || !call || !call.joined.includes(slug)) return { run: null, value: refuse(409, 'no-call', 'Call the fight from the boss tile first.') };
        if (boss.defeatedAt) return { run: null, value: refuse(409, 'boss-dead', 'That boss is already dead.') };
        if (call.fightRunId) return { run: null, value: { ok: true, call, boss } };
        if (callSpent(call, now)) return { run: null, value: refuse(409, 'no-call', 'That call has lapsed. Call the fight again.') };
        if (now < call.closesAt) return { run: null, value: refuse(409, 'call-waiting', 'The call is still open for teammates.') };
        const joined = open?.id === call.id ? call.joined.filter((name) => seated.has(name)) : call.joined;
        const next: CatacombsBossCall = { ...call, joined, fightRunId: `catab-${randomBytes(16).toString('hex')}`, fightSeed: randomInt(1, 0x7fffffff), fightStartedAt: now };
        return { run: { ...current, bosses: { ...current.bosses, [key]: { ...boss, call: next } } }, value: { ok: true, call: next, boss } };
    }, deps);
    if (!reserved) return refuse(409, 'run-ended', 'That Catacombs run is over.');
    if (!reserved.ok) return reserved;
    const { call, boss } = reserved;
    const fightRunId = call.fightRunId!;
    const definition = catacombsBossById(boss.bossId);
    if (!definition) return refuse(500, 'boss-missing', 'That boss is not known to the server.');

    /** Give the reservation back: the call stays, so the fighters can try again. */
    const release = () => editCatacombsRun(run.id, (current) => {
        const state = current.bosses?.[key];
        if (state?.call?.fightRunId !== fightRunId) return { run: null, value: null };
        const { fightRunId: _id, fightSeed: _seed, fightStartedAt: _at, ...open } = state.call;
        return { run: { ...current, bosses: { ...current.bosses, [key]: { ...state, call: open } } }, value: null };
    }, deps);

    const published = await withTowerSessionMutation(fightRunId, async (): Promise<CatacombsBossFailure | null> => {
        if (await readSession(fightRunId)) return null;
        const rows = await Promise.all(call.joined.map((name) => kv.get<CatacombsMemberRow>(catacombsMemberKey(run.id, name))));
        const sealed = await sealFighters(call.joined);
        if (!sealed) return refuse(409, 'save-missing', 'A fighter\'s save could not be read. Nobody was knocked out.');
        if (sealed.hospitalized !== undefined) return refuse(409, 'hospitalized', `${sealed.hospitalized} must leave the hospital before fighting here.`);
        const lease = await claimTowerBattleLeases({ runId: fightRunId, members: call.joined });
        if (!lease.ok) return refuse(409, 'member-busy', 'A fighter is already in another battle.');
        try {
            const session = buildCatacombsBossEncounter({
                boss: definition, floor: mine.floor, catacombsRunId: run.id, squad: sealed.squad,
                entryHp: Object.fromEntries(call.joined.map((name, index) => [name, rows[index]?.hp])),
                runId: fightRunId, seed: call.fightSeed!, now: call.fightStartedAt!, gapClosingJutsu: sealed.gapClosingJutsu,
            });
            startRound(session);
            runAiUntilHuman(session, session.encounterFloor!, makeRng(session.seed));
            stampTurnClock(session, clock());
            await writeSession(session);
        } catch (error) {
            await releaseTowerBattleLeases(fightRunId, call.joined).catch(() => undefined);
            throw error;
        }
        return null;
    });
    if (published) { await release(); return published; }
    for (const name of call.joined) {
        await editCatacombsMember(run.id, name, (member) => member.fightRunId === fightRunId ? null : { ...member, fightRunId }, deps);
        await setTowerInvite(name, fightRunId).catch(() => undefined);
    }
    return { ok: true, floor: mine.floor, fightRunId, fighters: call.joined };
}

/**
 * Owner ruling C7, for any lost fight: the member wakes at the floor's stairs a
 * minute later. `fullHp` is their full health when the fight was a combat; a
 * lost card or pet battle leaves their health as it was.
 */
export function catacombsKnockedOut(member: CatacombsMemberRow, floor: CatacombsFloor, now: number, fullHp?: number): CatacombsMemberRow {
    return {
        ...catacombsStandOn(member, floor, floor.ups[0]!),
        ...(fullHp ? { hp: Math.max(1, Math.ceil(fullHp * CATACOMBS_WAKE_HP_SHARE)) } : {}),
        // Owner ruling 2026-12-04: a knockout takes a quarter of the points earned so far.
        points: (member.points ?? 0) - Math.floor((member.points ?? 0) * CATACOMBS_KNOCKOUT_POINT_LOSS),
        knockedOutUntil: now + CATACOMBS_KNOCKOUT_MS,
        knockouts: (member.knockouts ?? 0) + 1,
        stepVersion: member.stepVersion + 1,
    };
}

export type CatacombsBossOutcome ='won' | 'lost' | 'pending' | 'none';

/**
 * Read a finished fight and write what it leaves. Safe to ask again, and safe
 * for anyone in the run to ask: every write is keyed on the fight's own id.
 */
export async function settleCatacombsBossFight(run: CatacombsRun, key: string, deps: CatacombsDeps = {}): Promise<{ outcome: CatacombsBossOutcome; fighters: string[] }> {
    const { now: clock } = catacombsDepsOf(deps);
    const state = run.bosses?.[key];
    const floorNumber = state ? catacombsBossFloorOf(key, state) : 0;
    const floor = run.floors[String(floorNumber)];
    const call = state?.call;
    const fightRunId = call?.fightRunId;
    if (!floor || !call || !fightRunId) return { outcome: 'none', fighters: [] };

    let session: TowerSession | null = await readSession(fightRunId);
    if (session && session.status !== 'done') {
        // A fight nobody is playing ends by the Tower's own lapse rule, as a loss.
        const lapsed = await terminalizeLapsedTowerRun(fightRunId).catch(() => null);
        if (lapsed?.ok && lapsed.session) session = lapsed.session;
    }
    if (session && session.status !== 'done') return { outcome: 'pending', fighters: call.joined };
    // No session: the fight is still being published, or its row is long gone.
    const age = clock() - (call.fightStartedAt ?? 0);
    if (!session && age < Math.max(FIGHT_PUBLISH_GRACE_MS, TOWER_SESSION_TTL * 1000)) return { outcome: 'pending', fighters: call.joined };

    // The items spent come off the fighters' saves and the session is closed before the run
    // counts the result, so a busy save only delays the count to the next poll.
    if (!(await closeCatacombsFightSession(session, fightRunId, call.joined).catch(() => false))) return { outcome: 'pending', fighters: call.joined };
    const won = session?.winner === 'squad';
    const now = clock();
    for (const name of call.joined) {
        const actor = session?.actors.find((candidate) => candidate.side === 'squad' && !candidate.ai && candidate.ownerSlug === name);
        await editCatacombsMember(run.id, name, (member) => {
            if (member.fightRunId !== fightRunId) return null;   // settled already
            const { fightRunId: _fight, ...free } = member;
            if (won) return { ...free, hp: Math.max(1, Math.floor(actor?.hp ?? 1)), points: (member.points ?? 0) + catacombsBossPoints(floorNumber) };
            return catacombsKnockedOut(free, floor, now, actor?.maxHp);
        }, deps);
        await clearTowerInvite(name).catch(() => undefined);
        // A boss kill fills the clan's objective bars (12 points, capped per day by the
        // clan side). Keyed on the boss, so a settle asked twice credits once. It never
        // throws and never changes what the run pays. The clan is read from the save, so
        // a member who left the clan mid-run fills no bar for it.
        if (!won) continue;
        const credit = await creditClanObjective({ player: name, activity: 'catacombsBoss', eventId: `catacombs:${run.id}:boss:${key}`, now });
        const added = credit?.bars.reduce((sum, bar) => sum + bar.added, 0) ?? 0;
        // What the kill added is kept on the member's row for the run summary. A
        // repeated settle is credited nothing by the clan side, so it adds nothing here.
        if (credit && added > 0) {
            await editCatacombsMember(run.id, name, (member) => ({
                ...member, clanCredit: { objective: credit.objectiveName, points: (member.clanCredit?.points ?? 0) + added },
            }), deps);
        }
    }
    await editCatacombsRun(run.id, (current) => {
        const boss = current.bosses?.[key];
        if (!boss || boss.call?.fightRunId !== fightRunId) return { run: null, value: null };
        const { call: _call, ...rest } = boss;
        const next: CatacombsBossState = won ? { ...rest, defeatedAt: now, defeatedBy: call.joined } : rest;
        return { run: { ...current, bosses: { ...current.bosses, [key]: next } }, value: null };
    }, deps);
    return { outcome: won ? 'won' : 'lost', fighters: call.joined };
}

/** Settle every fight of the run that has finished. Cheap when none is under way. */
export async function settleFinishedCatacombsFights(run: CatacombsRun, deps: CatacombsDeps = {}): Promise<Array<{ floor: number; outcome: CatacombsBossOutcome; fighters: string[] }>> {
    const settled: Array<{ floor: number; outcome: CatacombsBossOutcome; fighters: string[] }> = [];
    for (const [key, boss] of Object.entries(run.bosses ?? {})) {
        if (!boss.call?.fightRunId) continue;
        const result = await settleCatacombsBossFight(run, key, deps);
        if (result.outcome === 'won' || result.outcome === 'lost') settled.push({ floor: catacombsBossFloorOf(key, boss), ...result });
    }
    return settled;
}
