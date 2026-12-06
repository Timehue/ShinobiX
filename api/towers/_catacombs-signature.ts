import type { TowerActor, TowerSession } from './_tower-session.js';
import { hexDistance } from '../combat-core/grid.js';
import { activeCombatStatuses } from '../combat-core/statuses.js';
import { canonicalTagName } from '../pvp/_tags.js';

/**
 * Catacombs boss signature moves.
 *
 * Each Catacombs boss carries one move on `session.catacombs.signature`. It is
 * announced at round start (`primeCatacombsSignature`) and lands at round end
 * (`resolveCatacombsSignature`), so the squad always has a full round to answer
 * it. Both calls return at once for a session with no signature, which is every
 * session outside the Catacombs.
 *
 * Nothing here is random: every pick breaks ties by actor id, or by tile index.
 */

// ─── DRAFT, not owner-approved ───────────────────────────────────────────────
// Every number below is a first draft. Change them here and nowhere else.
/** Muster the Dead: percent of max HP a fallen guard returns with. */
export const CATACOMBS_MUSTER_REVIVE_PCT = 40;
/** Snuff the Lamps: fighters farther than this from the boss are hit. */
export const CATACOMBS_SNUFF_SAFE_RANGE = 3;
export const CATACOMBS_SNUFF_PCT = 8;
/** Grave Chain: a chained pair farther apart than this is hit. */
export const CATACOMBS_SHACKLE_PAIR_RANGE = 3;
/** Grave Chain: a lone fighter farther than this from their starting tile is hit. */
export const CATACOMBS_SHACKLE_LONE_RANGE = 2;
export const CATACOMBS_SHACKLE_PCT = 8;
/** Death Mark: extra damage the marked fighter takes for the round. */
export const CATACOMBS_DEATH_MARK_TAKEN_PCT = 25;
/** Death Mark: the marked fighter is hit when this close to the boss. */
export const CATACOMBS_DEATH_MARK_RANGE = 1;
export const CATACOMBS_DEATH_MARK_PCT = 10;
/** Ash Palm (the leech move): fighters within this range each feed the boss. */
export const CATACOMBS_LEECH_RANGE = 2;
export const CATACOMBS_LEECH_PCT_PER_FIGHTER = 2;
export const CATACOMBS_LEECH_PCT_MAX = 6;
/** Grave Exchange: the move needs a fighter farther than this from the boss. */
export const CATACOMBS_EXCHANGE_MIN_DISTANCE = 1;
/** The Toll: percent added by each toll, and the most one toll can deal. */
export const CATACOMBS_TOLL_PCT_STEP = 4;
export const CATACOMBS_TOLL_PCT_MAX = 12;
export const CATACOMBS_SUNDER_PCT = 5;
/** Entomb: the chosen fighter is stunned when this close to the boss. */
export const CATACOMBS_ENTOMB_RANGE = 2;

export type CatacombsSignatureKind =
    | 'muster' | 'snuff' | 'shackle' | 'death-mark' | 'leech'
    | 'exchange' | 'toll' | 'sunder' | 'entomb';

export type CatacombsSignature = {
    kind: CatacombsSignatureKind;
    /** Shown to the player, for example "Grave Chain". */
    name: string;
    everyRounds: number;
    firstRound: number;
};

export type CatacombsSignatureState = {
    /** The round a move was announced for. Absent when nothing is pending. */
    primedRound?: number;
    /** Fighters the pending move chose at round start. */
    targetIds?: string[];
    /** Grave Chain on a lone fighter: the tile they stood on at round start. */
    anchorTile?: number;
    /** How many times The Toll has landed in this fight. */
    tolls?: number;
};

/** One plain sentence per move telling the player how to answer it. */
export const CATACOMBS_SIGNATURE_COUNTERS: Record<CatacombsSignatureKind, string> = {
    muster: 'Kill it before its guards rise, or strike the guards down last.',
    snuff: 'End the round within three tiles of it.',
    shackle: 'The chained must end the round close together.',
    'death-mark': 'The marked one must get away from it.',
    leech: 'Step back out of its reach this round.',
    exchange: 'Whoever stands farthest is pulled to where it stood.',
    toll: 'Each toll hits the weakest harder. Keep them healed and end it soon.',
    sunder: 'Do not raise a shield this round.',
    entomb: 'The one it reaches for must be more than two tiles away at the round\'s end.',
};

/** Grave Chain against a single fighter has no partner to stand beside. */
export const CATACOMBS_SHACKLE_LONE_COUNTER = 'They must end the round within two tiles of where they stand now.';

const DEATH_MARK_SOURCE = 'Death Mark';
const ENTOMB_SOURCE = 'Entomb';
const TOWER_BARRIER_SOURCE_PREFIX = 'tower-grid:';

const byId = (a: TowerActor, b: TowerActor) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0);

function livingBoss(session: TowerSession): TowerActor | undefined {
    const id = session.phaseState.bossId;
    return id ? session.actors.find(a => a.id === id && a.hp > 0) : undefined;
}

/** Living squad actors, in id order so every "first one wins" pick is stable. */
function fighters(session: TowerSession): TowerActor[] {
    return session.actors.filter(a => a.side === 'squad' && a.hp > 0).sort(byId);
}

function isDue(signature: CatacombsSignature, round: number): boolean {
    const every = Math.max(1, Math.floor(Number(signature.everyRounds)) || 1);
    const first = Math.max(1, Math.floor(Number(signature.firstRound)) || 1);
    return round >= first && (round - first) % every === 0;
}

function chip(session: TowerSession, victim: TowerActor, pct: number, moveName: string): void {
    if (victim.hp <= 0 || victim.side !== 'squad') return;
    const dmg = Math.max(1, Math.floor((victim.maxHp * pct) / 100));
    victim.hp = Math.max(0, victim.hp - dmg);
    session.log.push(`${victim.name} is caught by ${moveName} for ${dmg} damage (${victim.hp}/${victim.maxHp} HP remaining).`);
}

/** The first of `list` with the highest `score`. `list` is already in id order. */
function pickMax(list: TowerActor[], score: (a: TowerActor) => number): TowerActor | undefined {
    let best: TowerActor | undefined;
    let bestScore = -Infinity;
    for (const a of list) {
        const s = score(a);
        if (s > bestScore) { bestScore = s; best = a; }
    }
    return best;
}

/** Same rule as the engine's `isTileBlocked`, copied so this module does not import the engine. */
function freeTiles(session: TowerSession): number[] {
    const limit = session.map.width * session.map.height;
    const taken = new Set<number>(session.map.blockedTiles);
    for (const actor of session.actors) {
        if (actor.hp > 0) taken.add(actor.pos);
        for (const s of activeCombatStatuses(actor.statuses, session.round)) {
            const tile = s.amount;
            if (s.rounds > 0 && canonicalTagName(s.name) === 'Barrier' && s.source?.startsWith(TOWER_BARRIER_SOURCE_PREFIX)
                && Number.isInteger(tile) && tile! >= 0 && tile! < limit) taken.add(tile!);
        }
    }
    const out: number[] = [];
    for (let t = 0; t < limit; t++) if (!taken.has(t)) out.push(t);
    return out;
}

function fallenGuards(session: TowerSession): TowerActor[] {
    const bossId = session.phaseState.bossId;
    return session.actors.filter(a => a.side === 'enemy' && a.id !== bossId && a.hp <= 0).sort(byId);
}

/** Round start: announce the move when its cadence hits, and record what it chose. */
export function primeCatacombsSignature(session: TowerSession): void {
    const catacombs = session.catacombs;
    const signature = catacombs?.signature;
    if (!catacombs || !signature) return;
    const boss = livingBoss(session);
    if (!boss || !isDue(signature, session.round)) return;

    const squad = fighters(session);
    const w = session.map.width;
    const primed: CatacombsSignatureState = { primedRound: session.round };
    let counter = CATACOMBS_SIGNATURE_COUNTERS[signature.kind];

    if (signature.kind === 'muster') {
        if (fallenGuards(session).length === 0) return;
    } else if (squad.length === 0) {
        return;
    }

    switch (signature.kind) {
        case 'shackle': {
            if (squad.length === 1) {
                const lone = squad[0]!;
                primed.targetIds = [lone.id];
                primed.anchorTile = lone.pos;
                counter = `${lone.name} is chained to the spot. ${CATACOMBS_SHACKLE_LONE_COUNTER}`;
                break;
            }
            let pair: [TowerActor, TowerActor] = [squad[0]!, squad[1]!];
            let far = -1;
            for (let i = 0; i < squad.length; i++) {
                for (let j = i + 1; j < squad.length; j++) {
                    const d = hexDistance(squad[i]!.pos, squad[j]!.pos, w);
                    if (d > far) { far = d; pair = [squad[i]!, squad[j]!]; }
                }
            }
            primed.targetIds = [pair[0].id, pair[1].id];
            counter = `${pair[0].name} and ${pair[1].name} are chained. ${counter}`;
            break;
        }
        case 'death-mark': {
            const marked = pickMax(squad, a => a.hp)!;
            primed.targetIds = [marked.id];
            marked.statuses = marked.statuses.filter(s => s.source !== DEATH_MARK_SOURCE);
            marked.statuses.push({
                name: 'Increase Damage Taken', percent: CATACOMBS_DEATH_MARK_TAKEN_PCT, rounds: 1,
                activeRound: session.round, kind: 'negative', source: DEATH_MARK_SOURCE,
            });
            counter = `${marked.name} is marked. ${counter}`;
            break;
        }
        case 'exchange':
            if (!squad.some(a => hexDistance(a.pos, boss.pos, w) > CATACOMBS_EXCHANGE_MIN_DISTANCE)) return;
            break;
        case 'entomb': {
            const reached = pickMax(squad, a => -hexDistance(a.pos, boss.pos, w))!;
            primed.targetIds = [reached.id];
            counter = `It reaches for ${reached.name}. ${counter}`;
            break;
        }
        default:
            break;
    }

    const tolls = catacombs.signatureState?.tolls;
    catacombs.signatureState = tolls === undefined ? primed : { ...primed, tolls };
    session.log.push(`⚠ ${boss.name}: ${signature.name}. ${counter}`);
}

/** Round end: land the move announced this round, then forget it. */
export function resolveCatacombsSignature(session: TowerSession): void {
    const catacombs = session.catacombs;
    const signature = catacombs?.signature;
    const state = catacombs?.signatureState;
    if (!catacombs || !signature || !state || state.primedRound === undefined) return;

    const primedRound = state.primedRound;
    const targetIds = state.targetIds ?? [];
    const anchorTile = state.anchorTile;
    delete state.primedRound;
    delete state.targetIds;
    delete state.anchorTile;
    if (primedRound !== session.round) return;

    const boss = livingBoss(session);
    if (!boss) return;
    const squad = fighters(session);
    const w = session.map.width;
    const fromBoss = (a: TowerActor) => hexDistance(a.pos, boss.pos, w);
    const target = (index: number) => squad.find(a => a.id === targetIds[index]);

    switch (signature.kind) {
        case 'muster': {
            const guard = fallenGuards(session)[0];
            if (!guard) return;
            const free = freeTiles(session);
            let tile: number | undefined;
            if (free.includes(guard.pos)) tile = guard.pos;
            else {
                let best = Infinity;
                for (const t of free) {
                    const d = hexDistance(t, guard.pos, w);
                    if (d < best) { best = d; tile = t; }
                }
            }
            if (tile === undefined) return;
            guard.pos = tile;
            guard.hp = Math.max(1, Math.floor((guard.maxHp * CATACOMBS_MUSTER_REVIVE_PCT) / 100));
            session.log.push(`${guard.name} rises again.`);
            return;
        }
        case 'snuff':
            for (const a of squad) if (fromBoss(a) > CATACOMBS_SNUFF_SAFE_RANGE) chip(session, a, CATACOMBS_SNUFF_PCT, signature.name);
            return;
        case 'shackle': {
            if (targetIds.length >= 2) {
                const a = target(0), b = target(1);
                if (!a || !b || hexDistance(a.pos, b.pos, w) <= CATACOMBS_SHACKLE_PAIR_RANGE) return;
                chip(session, a, CATACOMBS_SHACKLE_PCT, signature.name);
                chip(session, b, CATACOMBS_SHACKLE_PCT, signature.name);
                return;
            }
            const lone = target(0);
            if (!lone || anchorTile === undefined) return;
            if (hexDistance(lone.pos, anchorTile, w) > CATACOMBS_SHACKLE_LONE_RANGE) chip(session, lone, CATACOMBS_SHACKLE_PCT, signature.name);
            return;
        }
        case 'death-mark': {
            const marked = target(0);
            if (marked && fromBoss(marked) <= CATACOMBS_DEATH_MARK_RANGE) chip(session, marked, CATACOMBS_DEATH_MARK_PCT, signature.name);
            return;
        }
        case 'leech': {
            const feeding = squad.filter(a => fromBoss(a) <= CATACOMBS_LEECH_RANGE).length;
            if (feeding === 0) return;
            const pct = Math.min(CATACOMBS_LEECH_PCT_MAX, CATACOMBS_LEECH_PCT_PER_FIGHTER * feeding);
            const before = boss.hp;
            boss.hp = Math.min(boss.maxHp, boss.hp + Math.max(1, Math.floor((boss.maxHp * pct) / 100)));
            const healed = boss.hp - before;
            if (healed > 0) session.log.push(`${boss.name} feeds on those within reach and recovers ${healed} HP (${boss.hp}/${boss.maxHp} HP).`);
            return;
        }
        case 'exchange': {
            const pulled = pickMax(squad, fromBoss);
            if (!pulled || pulled.pos === boss.pos) return;
            const bossTile = boss.pos;
            boss.pos = pulled.pos;
            pulled.pos = bossTile;
            session.log.push(`${boss.name} trades places with ${pulled.name}.`);
            return;
        }
        case 'toll': {
            const tolls = (state.tolls ?? 0) + 1;
            state.tolls = tolls;
            const weakest = pickMax(squad, a => -a.hp);
            if (weakest) chip(session, weakest, Math.min(CATACOMBS_TOLL_PCT_MAX, CATACOMBS_TOLL_PCT_STEP * tolls), signature.name);
            return;
        }
        case 'sunder':
            for (const a of squad) {
                if (!(a.shield > 0)) continue;
                a.shield = 0;
                delete a.shieldExpiresAtRound;
                session.log.push(`${a.name}'s shield is torn away.`);
                chip(session, a, CATACOMBS_SUNDER_PCT, signature.name);
            }
            return;
        case 'entomb': {
            const reached = target(0);
            if (!reached || fromBoss(reached) > CATACOMBS_ENTOMB_RANGE) return;
            // Same shape as the Tower's own one-round Stun (`_combat-tactics.ts`, 'Pillar collision').
            reached.statuses = reached.statuses.filter(s => s.source !== ENTOMB_SOURCE);
            reached.statuses.push({ name: 'Stun', percent: 0, rounds: 1, activeRound: session.round + 1, kind: 'negative', source: ENTOMB_SOURCE });
            session.log.push(`${reached.name} is entombed and cannot act next round.`);
            return;
        }
    }
}
