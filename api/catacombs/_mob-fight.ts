/**
 * Meeting, fighting and settling a Catacombs mob (owner rulings of 2026-12-03).
 *
 * A mob walks its road by the clock (shared/catacombs-mobs.ts). When a member
 * and a mob touch, the server marks that mob as theirs: it stands still, and
 * the member cannot walk until the fight is settled. The fight is one of three
 * engines the game already has, and the server decides each of them:
 *
 *   combat  one to three opponents on the Tower engine (_mobs.ts); teammates in the room are pulled in. Health carries, as with bosses.
 *   card    a Chronicle duel against the AI, settled outside the card economy.
 *   pet     a Showdown, two companions leading and two on the bench, as ranked plays.
 *
 * A win kills the mob for the whole party and counts one mob kill. A loss is
 * "the same as any loss": knocked out to the floor's stairs for a minute.
 * Nothing here writes to a save, and no reward is paid by any of the three engines.
 */
import { randomBytes, randomInt, randomUUID } from 'node:crypto';
import { kv as realKv } from '../_storage.js';
import { loadAdminCombatContent } from '../_admin-content.js';
import { activeCarriedPets } from '../_entitlements.js';
import { augmentSaveWithForgedDefs } from '../_forged-item-registry.js';
import { buildShowdownAiTeam } from '../_pet-showdown/ai.js';
import { createShowdownSession, type ShowdownSession } from '../_pet-showdown/engine.js';
import type { Pet } from '../_pet-sim/pet-types.js';
import { createAiMatch, type AiMatchSession } from '../card-clash/_ai-engine.js';
import { CARD_CLASH_AI_TOKEN_TTL_SECONDS, cardClashAiTokenKey } from '../card-clash/_ai-reward.js';
import { riftAmbushDeck } from '../hollow-gate/card-start.js';
import { projectCurrentPetSpecies } from '../pet/_owned-pet.js';
import { rankedPetUnavailable } from '../pet/_ranked-eligibility.js';
import { showdownAdmissionKey } from '../pet/_showdown-admission.js';
import { showdownBusyIssue } from '../pet/_showdown-readiness.js';
import { claimTowerBattleLeases, releaseTowerBattleLeases } from '../towers/_battle-lease.js';
import { runAiUntilHuman, startRound } from '../towers/_engine.js';
import { terminalizeLapsedTowerRun } from '../towers/_lapse.js';
import { withTowerSessionMutation } from '../towers/_session-mutation.js';
import { makeRng } from '../towers/_sim.js';
import { stampTurnClock } from '../towers/_tower-mp.js';
import { readSession, writeSession } from '../towers/_tower-store.js';
import {
    CATACOMBS_MOB_LOOKS,
    CATACOMBS_MOB_STEP_MS,
    catacombsChaseTile,
    catacombsMobPoints,
    catacombsMobTile,
    catacombsReturnTile,
    catacombsRoomIds,
    catacombsTilesTouch,
    type CatacombsMobKind,
    type CatacombsMobSpec,
} from '../../shared/catacombs-mobs.js';
import { catacombsAtEntrance } from '../../shared/catacombs.js';
import { catacombsCallHolds, catacombsKnockedOut, sealFighters, type CatacombsBossFailure, type CatacombsBossResult } from './_boss-fight.js';
import { closeCatacombsFightSession } from './_fight-close.js';
import { CATACOMBS_MOB_LEVEL_SPREAD, buildCatacombsMobEncounter, catacombsMobLevel } from './_mobs.js';
import {
    catacombsBossFloorOf,
    catacombsDepsOf,
    catacombsMobChasing,
    catacombsMobDead,
    catacombsMemberHeld,
    catacombsMemberKey,
    editCatacombsMember,
    editCatacombsRun,
    type CatacombsDeps,
    type CatacombsMemberRow,
    type CatacombsMobState,
    type CatacombsRun,
} from './_run.js';

/** Ranked's team: two lead and two wait on the bench. */
export const CATACOMBS_PET_TEAM = 4;
const PET_SESSION_TTL_SEC = 45 * 60;
/**
 * A mob whose fight was never opened, or a fight whose session never appeared, is given up as a
 * loss after this long. A card or pet battle that was opened stays open until it is finished or
 * conceded: the member reopens it with the Fight button.
 */
export const CATACOMBS_MOB_FIGHT_GRACE_MS = 3 * 60_000;
const CATACOMBS_PET_GONE_MS = 10_000;

const refuse = (status: number, code: string, error: string): CatacombsBossFailure => ({ ok: false, status, code, error });

export function catacombsMobSpec(run: CatacombsRun, mobId: string): CatacombsMobSpec | undefined {
    return Object.values(run.mobs?.specs ?? {}).flat().find((mob) => mob.id === mobId);
}

const withState = (run: CatacombsRun, mobId: string, state: CatacombsMobState | null): CatacombsRun => {
    const next = { ...run.mobs!.state };
    if (state) next[mobId] = state; else delete next[mobId];
    return { ...run, mobs: { specs: run.mobs!.specs, state: next } };
};

/** Room ids per floor of a run. Drawn from the seed, so they are kept here rather than read again each step. */
const ROOMS = new Map<string, number[]>();
function roomsOf(run: CatacombsRun, floor: number): number[] {
    const key = `${run.seed}:${floor}`;
    let rooms = ROOMS.get(key);
    if (!rooms) {
        if (ROOMS.size > 200) ROOMS.clear();
        ROOMS.set(key, rooms = catacombsRoomIds(run.seed, floor, run.floorDepth));
    }
    return rooms;
}
const sameRoom = (rooms: number[], a: number, b: number) => rooms[a]! >= 0 && rooms[a] === rooms[b];

/**
 * What the mobs of a member's floor do about that member, now. A mob that
 * touches them catches them: it stands still and they cannot walk until the
 * fight is settled. A mob that shares their room starts to chase them. With no
 * `mobId` this is the check a step makes. With one, the browser saw that mob
 * reach the member, and a tile either side of the clock is allowed for the
 * time the message took. The run row is written only when something changes.
 */
export async function engageCatacombsMob(run: CatacombsRun, slug: string, mobId: string | null, deps: CatacombsDeps = {}): Promise<{ mobId: string | null; changed: boolean }> {
    const { kv, now: clock } = catacombsDepsOf(deps);
    const nothing = { mobId: null, changed: false };
    const member = await kv.get<CatacombsMemberRow>(catacombsMemberKey(run.id, slug));
    if (!member || member.leftAt || catacombsMemberHeld(member, clock())) return nothing;
    const key = String(member.floor);
    const floor = run.floors[key];
    // A member waiting in a boss call is spoken for, but only while that call can still become a fight.
    const called = Object.entries(run.bosses ?? {}).some(([name, boss]) => catacombsBossFloorOf(name, boss) === member.floor && catacombsCallHolds(boss.call, slug, clock()));
    if (!floor || !run.mobs || called) return nothing;
    const here = member.y * floor.width + member.x;
    // The way in is safe ground: no mob catches or chases a member standing there, and one already after them turns back.
    const safe = catacombsAtEntrance(member.floor, floor, member.x, member.y);
    const rooms = roomsOf(run, member.floor);
    type Plan = { catch?: number; chase?: number; back?: number };
    /** What this mob does: catch the member on a tile, set off after them from a tile, or give a chase up. */
    const plan = (mob: CatacombsMobSpec, state: CatacombsMobState | undefined, now: number): Plan | null => {
        if (state?.by || catacombsMobDead(state, now)) return null;
        const chase = state?.chase;
        if (state?.back) {
            // On its way home it still catches a member it walks into, and chases one it sees.
            const tile = catacombsReturnTile(mob, floor.walkable, floor.width, state.back, run.startedAt, now);
            if (tile === null) return roadPlan(mob, now);
            if (safe) return null;
            if (catacombsTilesTouch(here, tile, floor.width)) return { catch: tile };
            return sameRoom(rooms, tile, here) ? { chase: tile } : null;
        }
        if (chase && chase.slug !== slug) return catacombsMobChasing(state, now) ? null : roadPlan(mob, now);
        if (chase) {
            const tile = catacombsChaseTile(floor.walkable, floor.width, chase.tile, here, now - chase.at);
            if (safe) return { back: tile };
            const reach = Math.abs(tile % floor.width - here % floor.width) + Math.abs(Math.floor(tile / floor.width) - Math.floor(here / floor.width));
            if (reach <= (mobId ? 2 : 1)) return { catch: tile };
            if (catacombsMobChasing(state, now)) return null;
            // The chase has run its time: it sets off again if it can still see them, and goes back to its road if not.
            return sameRoom(rooms, tile, here) ? { chase: tile } : { back: tile };
        }
        return roadPlan(mob, now);
    };
    const roadPlan = (mob: CatacombsMobSpec, now: number): Plan | null => {
        if (safe) return null;
        const elapsed = now - run.startedAt;
        const times = mobId ? [elapsed, elapsed - CATACOMBS_MOB_STEP_MS, elapsed + CATACOMBS_MOB_STEP_MS] : [elapsed];
        const touch = times.map((time) => catacombsMobTile(mob, time)).find((at) => catacombsTilesTouch(here, at, floor.width));
        if (touch !== undefined) return { catch: touch };
        const tile = catacombsMobTile(mob, elapsed);
        return sameRoom(rooms, tile, here) ? { chase: tile } : null;
    };
    const mine = (run.mobs.specs[key] ?? []).filter((mob) => !mobId || mob.id === mobId);
    if (!mine.some((mob) => plan(mob, run.mobs!.state[mob.id], clock()))) return nothing;

    const done = await editCatacombsRun<{ mobId: string | null; changed: boolean }>(run.id, (current) => {
        if (!current.mobs) return { run: null, value: nothing };
        const now = clock();
        let next = current;
        let caught: string | null = null;
        for (const mob of mine) {
            const state = current.mobs.state[mob.id];
            const step = plan(mob, state, now);
            if (!step) continue;
            if (step.catch !== undefined && !caught) {
                caught = mob.id;
                next = withState(next, mob.id, { by: slug, tile: step.catch, engagedAt: now, joined: [slug] });
            } else if (step.chase !== undefined) next = withState(next, mob.id, { chase: { slug, tile: step.chase, at: now } });
            else if (step.back !== undefined) next = withState(next, mob.id, { back: { tile: step.back, at: now } });
        }
        return next === current ? { run: null, value: nothing } : { run: next, value: { mobId: caught, changed: true } };
    }, deps);
    if (!done?.mobId) return done ?? nothing;
    const met = done.mobId;
    const held = await editCatacombsMember(run.id, slug, (row) => row.leftAt || catacombsMemberHeld(row, clock()) ? null : { ...row, mobId: met }, deps);
    if (held?.mobId === met) {
        // Owner ruling 2026-12-06: a combat mob that catches a member pulls in every teammate standing in
        // the same room. Each goes through the same checks as a member who asks to join.
        if (catacombsMobSpec(run, met)?.kind === 'combat') {
            for (const mate of run.members) {
                if (mate.slug === slug) continue;
                // The way in is safe ground for a teammate too: nobody standing there is pulled into a fight.
                const row = await kv.get<CatacombsMemberRow>(catacombsMemberKey(run.id, mate.slug));
                const at = row && run.floors[String(row.floor)];
                if (!row || !at || catacombsAtEntrance(row.floor, at, row.x, row.y)) continue;
                await joinCatacombsMobFight(run, mate.slug, met, deps).catch(() => undefined);
            }
        }
        return done;
    }
    // The member could not be held after all: the mob walks on.
    await editCatacombsRun(run.id, (current) => current.mobs?.state[met]?.by === slug && !current.mobs.state[met]!.fight
        ? { run: withState(current, met, null), value: null } : { run: null, value: null }, deps);
    return { mobId: null, changed: true };
}

/**
 * Join the fight with a combat mob that has caught a teammate (owner ruling
 * 2026-12-04: "teammates can join if they are in the same room if its a combat
 * mob"). It is open until the fight starts.
 */
export async function joinCatacombsMobFight(run: CatacombsRun, slug: string, mobId: string, deps: CatacombsDeps = {}): Promise<CatacombsBossResult<{ mobId: string }>> {
    const { kv, now: clock } = catacombsDepsOf(deps);
    const member = await kv.get<CatacombsMemberRow>(catacombsMemberKey(run.id, slug));
    if (!member || member.leftAt) return refuse(409, 'left-run', 'You have left that run.');
    const busy = catacombsMemberHeld(member, clock());
    if (busy) return refuse(409, busy.code, busy.error);
    const spec = catacombsMobSpec(run, mobId);
    const floor = run.floors[String(member.floor)];
    if (!spec || !floor || spec.floor !== member.floor || spec.kind !== 'combat') return refuse(409, 'no-mob', 'There is no fight to join here.');
    // A member waiting in a boss call is spoken for, as they are for a mob that walks into them.
    const called = Object.entries(run.bosses ?? {}).some(([name, boss]) => catacombsBossFloorOf(name, boss) === member.floor && catacombsCallHolds(boss.call, slug, clock()));
    if (called) return refuse(409, 'member-busy', 'You are waiting on a boss call.');
    const here = member.y * floor.width + member.x;
    const rooms = roomsOf(run, member.floor);
    const joined = await editCatacombsRun<CatacombsBossResult<{ mobId: string }>>(run.id, (current) => {
        const state = current.mobs?.state[mobId];
        if (!state?.by || state.tile === undefined || state.fight) return { run: null, value: refuse(409, 'no-mob', 'That fight has already started.') };
        if (!sameRoom(rooms, state.tile, here)) return { run: null, value: refuse(409, 'not-in-room', 'Stand in the same room as the mob to join.') };
        const fighters = state.joined ?? [state.by];
        if (fighters.includes(slug)) return { run: null, value: { ok: true, mobId } };
        return { run: withState(current, mobId, { ...state, joined: [...fighters, slug] }), value: { ok: true, mobId } };
    }, deps);
    if (!joined) return refuse(409, 'run-ended', 'That Catacombs run is over.');
    if (!joined.ok) return joined;
    const held = await editCatacombsMember(run.id, slug, (row) => row.leftAt || catacombsMemberHeld(row, clock()) ? null : { ...row, mobId }, deps);
    if (held?.mobId === mobId) return joined;
    await editCatacombsRun(run.id, (current) => {
        const state = current.mobs?.state[mobId];
        return state?.joined?.includes(slug) && !state.fight
            ? { run: withState(current, mobId, { ...state, joined: state.joined.filter((name) => name !== slug) }), value: null } : { run: null, value: null };
    }, deps);
    return refuse(409, 'member-busy', 'You could not join that fight.');
}

/** Four carried companions that can fight now, the active one first. Fewer than four: no pet battle. */
function petTeam(character: Record<string, unknown>): Pet[] | null {
    const carried = activeCarriedPets<Record<string, unknown>>(character).map(projectCurrentPetSpecies)
        .filter((pet) => pet && !rankedPetUnavailable(character, pet)) as unknown as Pet[];
    const active = String(character.activePetId ?? '');
    const ordered = [...carried.filter((pet) => String(pet.id) === active), ...carried.filter((pet) => String(pet.id) !== active)];
    const ready = ordered.filter((pet) => !showdownBusyIssue(character, [pet]));
    return ready.length >= CATACOMBS_PET_TEAM ? ready.slice(0, CATACOMBS_PET_TEAM) : null;
}

/** The owner's roll: 34% one opponent, 33% two, 33% three. `roll` is a whole number from 0 to 99. */
export const catacombsMobCount = (roll: number) => roll < 34 ? 1 : roll < 67 ? 2 : 3;

export type CatacombsMobFight = { mobId: string; kind: CatacombsMobKind; id: string; name: string };

/**
 * Start the fight with the mob that has caught this member. The reservation is
 * on the run row, so asking again returns the same fight. A pet mob met by a
 * member with fewer than four companions ready is fought as combat instead.
 */
export async function startCatacombsMobFight(run: CatacombsRun, slug: string, deps: CatacombsDeps = {}): Promise<CatacombsBossResult<CatacombsMobFight>> {
    const { kv, now: clock } = catacombsDepsOf(deps);
    const member = await kv.get<CatacombsMemberRow>(catacombsMemberKey(run.id, slug));
    if (!member || member.leftAt) return refuse(409, 'left-run', 'You have left that run.');
    const mobId = member.mobId;
    const spec = mobId ? catacombsMobSpec(run, mobId) : undefined;
    if (!mobId || !spec) return refuse(409, 'no-mob', 'No mob has caught you.');
    const look = CATACOMBS_MOB_LOOKS[spec.look];
    if (!look) return refuse(500, 'mob-missing', 'That mob is not known to the server.');
    const save = await augmentSaveWithForgedDefs(await realKv.get<Record<string, unknown>>(`save:${slug}`));
    const character = save?.character as Record<string, unknown> | undefined;
    if (!save || !character) return refuse(409, 'save-missing', 'Your save could not be read. The mob is still waiting.');
    const pets = spec.kind === 'pet' ? petTeam(character) : null;
    const kind: CatacombsMobKind = spec.kind === 'pet' && !pets ? 'combat' : spec.kind;

    type Fight = NonNullable<CatacombsMobState['fight']>;
    let fighters = [slug];
    const reserved = await editCatacombsRun<CatacombsBossResult<{ fight: Fight }>>(run.id, (current) => {
        const state = current.mobs?.state[mobId];
        if (!state?.by || !(state.joined ?? [state.by]).includes(slug)) return { run: null, value: refuse(409, 'no-mob', 'That mob is no longer yours to fight.') };
        fighters = spec.kind === 'combat' ? state.joined ?? [state.by] : [state.by];
        if (state.fight) return { run: null, value: { ok: true, fight: state.fight } };
        const fight: Fight = {
            kind, seed: randomInt(1, 0x7fffffff), startedAt: clock(),
            id: kind === 'combat' ? `catab-${randomBytes(16).toString('hex')}` : kind === 'card' ? randomUUID() : randomBytes(16).toString('hex'),
            level: catacombsMobLevel(Number(character.level) || 1, randomInt(-CATACOMBS_MOB_LEVEL_SPREAD, CATACOMBS_MOB_LEVEL_SPREAD + 1)),
            // Owner ruling 2026-12-04: a combat mob brings 1, 2 or 3 opponents (34% / 33% / 33%).
            ...(kind === 'combat' ? { count: catacombsMobCount(randomInt(0, 100)) } : {}),
        };
        return { run: withState(current, mobId, { ...state, fight }), value: { ok: true, fight } };
    }, deps);
    if (!reserved) return refuse(409, 'run-ended', 'That Catacombs run is over.');
    if (!reserved.ok) return reserved;
    const { fight } = reserved;
    /** Give the reservation back: the mob still holds the member, who can ask again. */
    const release = () => editCatacombsRun(run.id, (current) => {
        const state = current.mobs?.state[mobId];
        if (state?.fight?.id !== fight.id) return { run: null, value: null };
        const { fight: _fight, ...open } = state;
        return { run: withState(current, mobId, open), value: null };
    }, deps);

    let failure: CatacombsBossFailure | null = null;
    try {
        if (fight.kind === 'combat') {
            failure = await withTowerSessionMutation(fight.id, async (): Promise<CatacombsBossFailure | null> => {
                if (await readSession(fight.id)) return null;
                const admin = await loadAdminCombatContent();
                const rows = await Promise.all(fighters.map((name) => kv.get<CatacombsMemberRow>(catacombsMemberKey(run.id, name))));
                const sealed = await sealFighters(fighters);
                if (!sealed) return refuse(409, 'save-missing', 'A fighter\'s save could not be read. The mob is still waiting.');
                if (sealed.hospitalized !== undefined) return refuse(409, 'hospitalized', `${sealed.hospitalized} must leave the hospital before fighting here.`);
                const lease = await claimTowerBattleLeases({ runId: fight.id, members: fighters });
                if (!lease.ok) return refuse(409, 'member-busy', 'Finish your other battle first.');
                try {
                    const session = buildCatacombsMobEncounter({
                        look: spec.look, mobId, level: fight.level ?? (Number(character.level) || 1), floor: member.floor, catacombsRunId: run.id,
                        squad: sealed.squad, count: fight.count,
                        entryHp: Object.fromEntries(fighters.map((name, index) => [name, rows[index]?.hp])),
                        runId: fight.id, seed: fight.seed, now: fight.startedAt, admin, gapClosingJutsu: sealed.gapClosingJutsu,
                    });
                    startRound(session);
                    runAiUntilHuman(session, session.encounterFloor!, makeRng(session.seed));
                    stampTurnClock(session, clock());
                    await writeSession(session);
                } catch (error) {
                    await releaseTowerBattleLeases(fight.id, fighters).catch(() => undefined);
                    throw error;
                }
                return null;
            });
        } else if (spec.kind !== 'combat' && run.mobs?.state[mobId]?.by !== slug && fighters[0] !== slug) {
            failure = refuse(409, 'no-mob', 'That mob is not yours to fight.');
        } else if (fight.kind === 'card') {
            const key = cardClashAiTokenKey(fight.id);
            if (!(await realKv.get(key))) {
                const { deck } = await riftAmbushDeck(slug, character, false);
                const session = createAiMatch(fight.id, slug, deck, member.floor >= 3 ? 'medium' : 'easy', clock(), Math.random, 'external', undefined, { name: look.name });
                session.catacombsMob = { runId: run.id, mobId };
                await realKv.set(key, session, { ex: CARD_CLASH_AI_TOKEN_TTL_SECONDS });
            }
        } else {
            const key = showdownAdmissionKey(slug, fight.id);
            if (!(await realKv.get(key))) {
                const team = pets ?? petTeam(character);
                if (!team) failure = refuse(409, 'pets-busy', 'Four of your companions must be free to fight.');
                else {
                    const built = buildShowdownAiTeam(team, CATACOMBS_PET_TEAM, 'warrior', fight.seed, { mirrorLevels: true });
                    if (built.pets.length !== CATACOMBS_PET_TEAM) failure = refuse(500, 'pack-missing', 'The pack could not be gathered.');
                    else {
                        const session = createShowdownSession({
                            partnerRules: true, sessionId: fight.id, playerName: slug, format: '2v2', tier: 'warrior', seed: fight.seed,
                            playerPets: team, enemyPets: built.pets, enemyTeamName: look.name, rewardEligible: false,
                        });
                        await realKv.set(key, session, { ex: PET_SESSION_TTL_SEC });
                    }
                }
            }
        }
    } catch (error) {
        await release();
        throw error;
    }
    if (failure) { await release(); return failure; }
    return { ok: true, mobId, kind: fight.kind, id: fight.id, name: look.name };
}

export type CatacombsMobOutcome = 'won' | 'lost' | 'draw' | 'pending' | 'none';

/**
 * Read this member's mob fight and write what it leaves, for everyone in it.
 * Safe to ask again: every write is keyed on the mob a member holds.
 */
export async function settleCatacombsMobFight(run: CatacombsRun, slug: string, deps: CatacombsDeps = {}): Promise<{ outcome: CatacombsMobOutcome; mobId?: string }> {
    const { kv, now: clock } = catacombsDepsOf(deps);
    const member = await kv.get<CatacombsMemberRow>(catacombsMemberKey(run.id, slug));
    const mobId = member?.mobId;
    if (!member || !mobId) return { outcome: 'none' };
    const floor = run.floors[String(member.floor)];
    const state = run.mobs?.state[mobId];
    const fighters = state?.by ? state.joined ?? [state.by] : [];
    const theirs = fighters.includes(slug);
    const fight = theirs ? state!.fight : undefined;
    const owner = state?.by ?? slug;
    const now = clock();
    let outcome: CatacombsMobOutcome = 'pending';
    let session: Awaited<ReturnType<typeof readSession>> = null;
    if (!floor || !state || !theirs) outcome = 'draw';   // the mob is not theirs: let them walk
    else if (!fight) outcome = now - (state.engagedAt ?? now) >= CATACOMBS_MOB_FIGHT_GRACE_MS ? 'lost' : 'pending';
    else {
        const lapsed = now - fight.startedAt >= CATACOMBS_MOB_FIGHT_GRACE_MS;
        if (fight.kind === 'combat') {
            session = await readSession(fight.id);
            if (session && session.status !== 'done') {
                // A fight nobody is playing ends by the Tower's own lapse rule, as a loss.
                const ended = await terminalizeLapsedTowerRun(fight.id).catch(() => null);
                if (ended?.ok && ended.session) session = ended.session;
            }
            if (session?.status === 'done') outcome = session.winner === 'squad' ? 'won' : 'lost';
            else if (!session && lapsed) outcome = 'lost';
        } else if (fight.kind === 'card') {
            const duel = await realKv.get<AiMatchSession>(cardClashAiTokenKey(fight.id));
            const bound = duel?.playerName === owner && duel.catacombsMob?.runId === run.id && duel.catacombsMob.mobId === mobId;
            if (duel && bound && duel.status === 'done' && duel.winner) {
                outcome = duel.winner === 'player' ? 'won' : duel.winner === 'draw' ? 'draw' : 'lost';
            } else if ((!duel || !bound) && lapsed) outcome = 'lost';
        } else {
            const bout = await realKv.get<ShowdownSession>(showdownAdmissionKey(owner, fight.id));
            if (bout?.finished && bout.outcome) outcome = bout.outcome === 'win' ? 'won' : 'lost';
            // A conceded Showdown is deleted by its own endpoint: a fight that is gone was lost.
            // The short wait covers the moment between reserving the fight and writing its session.
            else if (!bout && now - fight.startedAt >= CATACOMBS_PET_GONE_MS) outcome = 'lost';
        }
    }
    if (outcome === 'pending') return { outcome, mobId };
    // The items spent come off the fighters' saves and the session is closed before the run counts the result.
    if (fight?.kind === 'combat' && !(await closeCatacombsFightSession(session, fight.id, fighters).catch(() => false))) return { outcome: 'pending', mobId };

    for (const name of theirs ? fighters : [slug]) {
        const actor = session?.actors.find((candidate) => candidate.side === 'squad' && !candidate.ai && candidate.ownerSlug === name);
        await editCatacombsMember(run.id, name, (row) => {
            if (row.mobId !== mobId) return null;   // settled already
            const { mobId: _mob, ...free } = row;
            const home = run.floors[String(row.floor)] ?? floor;
            if (outcome === 'lost' && home) return catacombsKnockedOut(free, home, now, actor?.maxHp);
            return {
                ...free,
                ...(actor ? { hp: Math.max(1, Math.floor(actor.hp)) } : {}),
                ...(outcome === 'won' ? { mobKills: (row.mobKills ?? 0) + 1, points: (row.points ?? 0) + catacombsMobPoints(row.floor) } : {}),
            };
        }, deps);
    }
    await editCatacombsRun(run.id, (current) => {
        const held = current.mobs?.state[mobId];
        if (!held?.by || held.by !== state?.by || catacombsMobDead(held, now)) return { run: null, value: null };
        // A beaten mob is gone for the whole party until it returns; any other ending sends it back to its road.
        return { run: withState(current, mobId, outcome === 'won' ? { defeatedAt: now, defeatedBy: slug } : null), value: null };
    }, deps);
    return { outcome, mobId };
}
