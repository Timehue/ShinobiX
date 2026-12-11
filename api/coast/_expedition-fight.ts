/**
 * The fights of a coast expedition (docs/coast-of-exiles-plan.md, section 9).
 *
 * Each fight is a Tower-engine session the server builds: the party against
 * the stage's next foe, at the run's sealed level, with the run's Infamy and
 * boons applied. It is played with the Tower's own action endpoints and read
 * back here. It writes nothing to a save, the same as a Catacombs fight: the
 * run owns the outcome, carries each fighter's health, and pays only on a bank.
 *
 * The session carries the `catacombs` marker, which is how the Tower engine
 * knows a party fight is owned by an outer run: its battle leases, its lapse
 * rule, its live updates, and that its outcome settles nothing to a save
 * (api/pve/_fight-outcome-settlement.ts). `mobId` names the expedition's foe,
 * and `coastExpedition` says whose run it is.
 */
import { randomBytes, randomInt } from 'node:crypto';
import { loadAdminCombatContent, type AdminCombatContent } from '../_admin-content.js';
import { isIncapacitated } from '../_elapsed-state.js';
import { kv } from '../_storage.js';
import { relevelAiProfile, type RelevelableProfile } from '../_ai-level-curves.js';
import { resolveAiProfileJutsu, type AiOpponentJutsu } from '../_ai-opponent-loadout.js';
import { builtinAiProfile } from '../_ai-profile-catalog.js';
import { applyAiMasteryToActor } from '../_pve-ai-mastery.js';
import { sealPveDifficultyBand } from '../_pve-band-seal.js';
import { pveAiItemCharges } from '../combat-core/ai-items.js';
import { initializeTowerTactics } from '../towers/_combat-tactics.js';
import { buildTowerEncounter, sealSquadBossArea, sealSquadStrikes, type SquadMemberInput } from '../towers/_encounter.js';
import type { EnemyTemplate } from '../towers/_enemy-templates.js';
import { towerArenaMap, type TowerFloor } from '../towers/_floor-catalog.js';
import type { TowerSession } from '../towers/_tower-session.js';
import { claimTowerBattleLeases, releaseTowerBattleLeases } from '../towers/_battle-lease.js';
import { runAiUntilHuman, startRound } from '../towers/_engine.js';
import { terminalizeLapsedTowerRun } from '../towers/_lapse.js';
import { withTowerSessionMutation } from '../towers/_session-mutation.js';
import { makeRng } from '../towers/_sim.js';
import { stampTurnClock } from '../towers/_tower-mp.js';
import { readSession, writeSession } from '../towers/_tower-store.js';
import { sealFighters } from '../catacombs/_boss-fight.js';
import { abandonCatacombsFight, closeCatacombsFightSession } from '../catacombs/_fight-close.js';
import { COMBAT_MAX_ROUNDS } from '../../shared/combat-limits.js';
import {
    COAST_BOON_PCT,
    COAST_ELITE_STAT_PCT,
    COAST_HARDENED_HP_PCT,
    COAST_NEXT_STAGE,
    COAST_REINFORCEMENT_EXTRA,
    COAST_REINFORCEMENT_HP_PCT,
    COAST_REINFORCEMENT_STAT_PCT,
    COAST_SCHOOL_FAVOUR_PCT,
    COAST_SNARE_HP_PCT,
    coastExpeditionFoes,
    coastInfamySpoilsPct,
    coastPartyHpPct,
    type CoastBoonId,
    type CoastExpeditionFoe,
    type CoastExpeditionStage,
    type CoastInfamyId,
} from '../../shared/coast-expeditions.js';
import {
    coastExpDepsOf,
    coastExpeditionDef,
    coastExpRunLive,
    editCoastExpRun,
    endCoastExpRun,
    refuse,
    type CoastExpRefusal,
    type CoastExpeditionDeps,
    type CoastExpeditionRun,
} from './_expedition.js';
import { sealCoastWarlordForms, sealCoastWarlordKit } from './_warlord-forms.js';

/** Reserved beside the Catacombs (9600+). Never in the public catalog. */
export const COAST_EXPEDITION_FLOOR_ID = 9_700;
export const COAST_EXPEDITION_TOWER_ID = 'coast-expedition';
/** A fight reserved whose session never appeared is given up as a loss after this long. */
export const COAST_EXP_FIGHT_GRACE_MS = 3 * 60_000;

const SPECIALTIES = ['Taijutsu', 'Bukijutsu', 'Genjutsu', 'Ninjutsu'] as const;
const OFFENSE = ['taijutsuOffense', 'bukijutsuOffense', 'genjutsuOffense', 'ninjutsuOffense'] as const;
const DEFENSE = ['taijutsuDefense', 'bukijutsuDefense', 'genjutsuDefense', 'ninjutsuDefense'] as const;

/** The offense stat a fighting school's favour raises. */
export function coastFavourStat(specialty: unknown): typeof OFFENSE[number] {
    const school = SPECIALTIES.find((name) => name === String(specialty)) ?? 'Taijutsu';
    return `${school.toLowerCase()}Offense` as typeof OFFENSE[number];
}

const scaled = (value: unknown, pct: number) => Math.max(1, Math.floor((Number(value) || 0) * (100 + pct) / 100));

/** Raise a sealed fighter's stats by the run's boons and their own favour. */
export function applyCoastBoons(character: Record<string, unknown>, boons: readonly CoastBoonId[], favour?: string): Record<string, unknown> {
    const stats = { ...(character.stats as Record<string, unknown> ?? {}) };
    if (boons.includes('reed-edge')) for (const key of OFFENSE) if (key in stats) stats[key] = scaled(stats[key], COAST_BOON_PCT.edgeOffense);
    if (boons.includes('salt-skin')) for (const key of DEFENSE) if (key in stats) stats[key] = scaled(stats[key], COAST_BOON_PCT.skinDefense);
    if (boons.includes('ford-runner') && 'speed' in stats) stats.speed = scaled(stats.speed, COAST_BOON_PCT.runnerSpeed);
    if (favour && (OFFENSE as readonly string[]).includes(favour) && favour in stats) stats[favour] = scaled(stats[favour], COAST_SCHOOL_FAVOUR_PCT);
    return { ...character, stats };
}

/**
 * Build the sealed fight: the party against one stage foe. The caller starts
 * the first round and writes the session.
 */
export function buildCoastExpeditionEncounter(input: {
    foe: CoastExpeditionFoe;
    expeditionName: string;
    stageTitle: string;
    level: number;
    infamyIds: readonly CoastInfamyId[];
    boons: readonly CoastBoonId[];
    favours?: Record<string, string>;
    expeditionRunId: string;
    squad: SquadMemberInput[];
    /** Health each fighter carries, as a percent of their maximum, by slug. */
    entryHpPct: Record<string, number | undefined>;
    runId: string;
    seed: number;
    now: number;
    admin: AdminCombatContent | null;
    gapClosingJutsu?: readonly AiOpponentJutsu[];
    /** The freight's back-road fight: losing it costs the freight, not the run. */
    detour?: boolean;
}): TowerSession {
    const { foe } = input;
    const base = builtinAiProfile(foe.profile);
    if (!base) throw new Error(`Coast expedition kit is missing: ${foe.profile}`);
    const loadout = resolveAiProfileJutsu(base.jutsuIds, input.admin);
    const profile = relevelAiProfile(structuredClone(base) as unknown as RelevelableProfile, input.level, 0, 0, loadout);
    const specialty = SPECIALTIES.find((name) => name === String(profile.specialty)) ?? 'Ninjutsu';
    const elite = input.infamyIds.includes('elites') ? COAST_ELITE_STAT_PCT : 0;
    const hardened = input.infamyIds.includes('hardened') ? COAST_HARDENED_HP_PCT : 0;
    // A party meets slightly sturdier foes, never as much as one per member (COAST_PARTY_HP_PCT).
    const party = coastPartyHpPct(input.squad.filter((member) => !member.ai).length);
    const template: EnemyTemplate = {
        name: foe.name,
        specialty,
        level: profile.level,
        hp: Math.max(200, Math.floor(Number(profile.hp) * foe.hpPct / 100 * (100 + hardened) / 100 * (100 + party) / 100)),
        maxChakra: Math.max(60, Math.floor(Number(profile.chakra) * 0.7)),
        maxStamina: Math.max(60, Math.floor(Number(profile.stamina) * 0.7)),
        stats: Object.fromEntries(Object.entries(profile.stats).map(([key, value]) => [key, Math.max(1, Math.floor(Number(value) * foe.statPct / 100 * (100 + elite) / 100))])),
        visual: foe.visual,
        role: foe.role,
        targetMode: 'lowest-hp',
        jutsu: resolveAiProfileJutsu(profile.jutsuIds, input.admin),
    } as EnemyTemplate;
    const aiId = `coast-exp-${foe.key}`;
    const count = Math.max(1, Math.min(3, foe.count));
    // Reinforcements add lighter fighters, up to three in all (COAST_REINFORCEMENT_HP_PCT).
    const extra = input.infamyIds.includes('reinforcements') ? Math.max(0, Math.min(3, count + COAST_REINFORCEMENT_EXTRA) - count) : 0;
    const reinforcementId = `${aiId}-reinforcement`;
    const reinforcement: EnemyTemplate = {
        ...template,
        name: `${foe.name}'s Reinforcement`,
        hp: Math.max(200, Math.floor(template.hp * COAST_REINFORCEMENT_HP_PCT / 100)),
        stats: Object.fromEntries(Object.entries(template.stats).map(([key, value]) => [key, Math.max(1, Math.floor(Number(value) * COAST_REINFORCEMENT_STAT_PCT / 100))])),
        role: foe.role === 'boss' ? 'bruiser' : foe.role,
    } as EnemyTemplate;
    const floor: TowerFloor = {
        id: COAST_EXPEDITION_FLOOR_ID,
        name: foe.name,
        biome: 'central',
        objective: 'defeat-all',
        roundBudget: COMBAT_MAX_ROUNDS,
        map: towerArenaMap('compact'),
        fieldRule: { kind: 'none' },
        enemies: extra ? [{ aiId, count }, { aiId: reinforcementId, count: extra }] : [{ aiId, count }],
        terrainPillars: 4,
        balanceFor: input.squad.length,
        firstClearReward: {},
        chapter: 0,
        chapterTitle: input.expeditionName,
        chapterSubtitle: input.stageTitle,
        chapterSummary: foe.situation,
        briefing: {
            situation: `${foe.situation} (level ${profile.level})`,
            tactics: ['Health you lose here stays lost until you rest or heal.'],
            warnings: [input.detour ? 'Lose, and the freight is lost. The expedition goes on.' : 'Lose, and the expedition ends. Anything not banked is lost.'],
        },
    } as TowerFloor;
    const squad = input.squad.map((member) => ({
        ...member,
        character: applyCoastBoons(member.character, input.boons, input.favours?.[member.ownerSlug]),
    }));
    const session = buildTowerEncounter({
        floor, squad, runId: input.runId, seed: input.seed, partySize: squad.length, now: input.now,
        // The coast's own party curve sizes the foes' HP, not one pool per member.
        bodyHpPlayers: (100 + party) / 100,
        towerId: COAST_EXPEDITION_TOWER_ID, embedFloor: true, enemyTemplates: extra ? { [aiId]: template, [reinforcementId]: reinforcement } : { [aiId]: template },
        gapClosingJutsu: input.gapClosingJutsu ? [...input.gapClosingJutsu] : undefined,
    });
    initializeTowerTactics(session);
    delete session.towerTactics!.signature;
    const fighters = input.squad.filter((member) => !member.ai).length;
    sealCoastWarlordKit(session, foe.visual, foe.name, fighters);
    // The expedition's champion (and a Warlord) faces the whole party: it gets area moves.
    if (foe.key === 'champion' || session.phaseState.bossId) {
        const champion = session.actors.find((actor) => actor.side === 'enemy'
            && (actor.id === session.phaseState.bossId || actor.name === foe.name));
        if (champion) {
            sealSquadBossArea(champion, squad.length);
            sealSquadStrikes(champion, squad.length);
        }
    }
    const snare = input.infamyIds.includes('snares') ? COAST_SNARE_HP_PCT : 100;
    for (const actor of session.actors) {
        if (actor.side === 'enemy') {
            applyAiMasteryToActor(actor);
            actor.itemCharges = session.phaseState.bossId === actor.id ? {} : pveAiItemCharges(actor.character);
            continue;
        }
        if (actor.ai || !actor.ownerSlug) continue;
        if (input.boons.includes('tidewater-vigor')) actor.maxHp = scaled(actor.maxHp, COAST_BOON_PCT.vigorHp);
        if (input.boons.includes('deep-breath')) {
            actor.maxChakra = scaled(actor.maxChakra, COAST_BOON_PCT.breathPools);
            actor.maxStamina = scaled(actor.maxStamina, COAST_BOON_PCT.breathPools);
            actor.chakra = actor.maxChakra;
            actor.stamina = actor.maxStamina;
        }
        const pct = Math.max(1, Math.min(100, input.entryHpPct[actor.ownerSlug] ?? 100)) * snare / 100;
        actor.hp = Math.max(1, Math.min(actor.maxHp, Math.floor(actor.maxHp * pct / 100)));
    }
    sealPveDifficultyBand(session, { mode: 'TOWER', scaleHp: false, scaleStats: false });
    session.catacombs = { runId: input.expeditionRunId, floor: 0, mobId: `coast-exp:${foe.key}` };
    session.coastExpedition = { runId: input.expeditionRunId, foeKey: foe.key };
    // A Warlord boss changes as its health falls (_warlord-forms.ts); sealed after the tactics, so it gains no Tower signature.
    sealCoastWarlordForms(session, foe.visual, foe.name, fighters);
    return session;
}

/** The foe the party fights next, or null when the stage has no fight left. */
export function coastExpNextFoe(run: CoastExpeditionRun): CoastExpeditionFoe | null {
    const foes = coastExpeditionFoes(coastExpeditionDef(run), run.stage, run.route);
    return foes[run.fightIndex] ?? null;
}

const STAGE_TITLES: Partial<Record<CoastExpeditionStage, string>> = { detour: 'The back road', act1: 'Act I', act2: 'Act II', act3: 'Act III', champion: 'The champion' };

export type CoastExpFight = { id: string; foe: string; fighters: string[] };

/**
 * Start the stage's next fight for the whole party. The reservation is on the
 * run row, so asking again returns the same fight and never starts a second.
 */
export async function startCoastExpFight(run: CoastExpeditionRun, slug: string, deps: CoastExpeditionDeps = {}): Promise<({ ok: true } & CoastExpFight) | CoastExpRefusal> {
    const { now: clock } = coastExpDepsOf(deps);
    if (!run.members.some((member) => member.slug === slug)) return refuse(403, 'not-member', 'You are not in that expedition.');
    // A member hurt elsewhere since the run began (PvP, a road ambush) fights nothing until they recover.
    const saves = await kv.mget<{ character?: unknown }[]>(...run.members.map((member) => `save:${member.slug}`));
    if (saves.some((save) => isIncapacitated(save?.character, clock()))) {
        return refuse(409, 'hospitalized', 'A member of the party is in the hospital. The expedition waits until they recover.');
    }
    type Fight = NonNullable<CoastExpeditionRun['fight']>;
    const reserved = await editCoastExpRun<({ ok: true; fight: Fight; foe: CoastExpeditionFoe; run: CoastExpeditionRun }) | CoastExpRefusal>(run.id, (current) => {
        if (!coastExpRunLive(current, clock())) return { run: null, value: refuse(409, 'run-over', 'That expedition is over.') };
        const foe = coastExpNextFoe(current);
        if (current.fight) {
            const held = coastExpeditionFoes(coastExpeditionDef(current), current.fight.stage, current.route).find((entry) => entry.key === current.fight!.foeKey);
            return { run: null, value: held ? { ok: true, fight: current.fight, foe: held, run: current } : refuse(500, 'foe-missing', 'That fight is not known.') };
        }
        if (!foe) return { run: null, value: refuse(409, 'no-fight', 'There is no fight here.') };
        const fight: Fight = { id: `cexpf-${randomBytes(16).toString('hex')}`, seed: randomInt(1, 0x7fffffff), startedAt: clock(), stage: current.stage, foeKey: foe.key };
        const next = { ...current, fight };
        return { run: next, value: { ok: true, fight, foe, run: next } };
    }, deps);
    if (!reserved) return refuse(409, 'run-ended', 'That expedition is over.');
    if (!reserved.ok) return reserved;
    const { fight, foe } = reserved;
    const fighters = reserved.run.members.map((member) => member.slug);
    const def = coastExpeditionDef(reserved.run);
    const release = () => editCoastExpRun(run.id, (current) => current.fight?.id === fight.id
        ? { run: (({ fight: _fight, ...rest }) => rest)(current), value: null } : { run: null, value: null }, deps);

    let failure: CoastExpRefusal | null = null;
    try {
        failure = await withTowerSessionMutation(fight.id, async (): Promise<CoastExpRefusal | null> => {
            if (await readSession(fight.id)) return null;
            const admin = await loadAdminCombatContent();
            const sealed = await sealFighters(fighters);
            if (!sealed) return refuse(409, 'save-missing', 'A fighter\'s save could not be read.');
            if (sealed.hospitalized !== undefined) return refuse(409, 'hospitalized', `${sealed.hospitalized} must leave the hospital before fighting here.`);
            const lease = await claimTowerBattleLeases({ runId: fight.id, members: fighters });
            if (!lease.ok) return refuse(409, 'member-busy', 'Finish your other battle first.');
            try {
                const session = buildCoastExpeditionEncounter({
                    foe, expeditionName: def.name, stageTitle: STAGE_TITLES[fight.stage] ?? def.name, level: reserved.run.level,
                    infamyIds: reserved.run.infamyIds, boons: reserved.run.boons, favours: reserved.run.favours,
                    expeditionRunId: run.id, squad: sealed.squad, entryHpPct: reserved.run.hpPct,
                    runId: fight.id, seed: fight.seed, now: fight.startedAt, admin, gapClosingJutsu: sealed.gapClosingJutsu,
                    detour: fight.stage === 'detour',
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
    } catch (error) {
        await release();
        throw error;
    }
    if (failure) { await release(); return failure; }
    return { ok: true, id: fight.id, foe: foe.name, fighters };
}

export type CoastExpFightOutcome = 'won' | 'lost' | 'pending' | 'none';

/**
 * Read the run's fight and write what it leaves. Safe to ask again: the run
 * changes only while it still holds that fight.
 */
export async function settleCoastExpFight(run: CoastExpeditionRun, deps: CoastExpeditionDeps = {}): Promise<{ outcome: CoastExpFightOutcome; run: CoastExpeditionRun }> {
    const { now: clock } = coastExpDepsOf(deps);
    const fight = run.fight;
    if (!fight) return { outcome: 'none', run };
    const fighters = run.members.map((member) => member.slug);
    const now = clock();
    let session = await readSession(fight.id);
    if (session && session.status !== 'done') {
        // A fight nobody is playing ends by the Tower's own lapse rule, as a loss.
        const ended = await terminalizeLapsedTowerRun(fight.id).catch(() => null);
        if (ended?.ok && ended.session) session = ended.session;
    }
    let outcome: CoastExpFightOutcome = 'pending';
    if (session?.status === 'done') outcome = session.winner === 'squad' ? 'won' : 'lost';
    else if (!session && now - fight.startedAt >= COAST_EXP_FIGHT_GRACE_MS) outcome = 'lost';
    else if (session && now >= run.endsAt) {
        // The run ran out of time with the fight still being played: it ends as a loss.
        await abandonCatacombsFight(fight.id, fighters);
        outcome = 'lost';
        session = await readSession(fight.id);
    }
    if (outcome === 'pending') return { outcome, run };
    // The items spent come off the fighters' saves and the session is closed before the run counts the result.
    if (session && !(await closeCatacombsFightSession(session, fight.id, fighters).catch(() => false))) return { outcome: 'pending', run };

    const hpAfter: Record<string, number> = {};
    for (const actor of session?.actors ?? []) {
        if (actor.side !== 'squad' || actor.ai || !actor.ownerSlug) continue;
        hpAfter[actor.ownerSlug] = Math.max(1, Math.min(100, Math.round(actor.hp / Math.max(1, actor.maxHp) * 1000) / 10));
    }
    const settled = await editCoastExpRun<CoastExpeditionRun>(run.id, (current) => {
        if (current.fight?.id !== fight.id) return { run: null, value: current };
        const { fight: _fight, ...rest } = current;
        if (fight.stage === 'detour') {
            // The back road decides only the freight: won, it is delivered; lost, it is gone and the
            // party limps back to the checkpoint with the health it has left. The run goes on either way.
            const freight = current.freight ? { ...current.freight, result: outcome === 'won' ? 'delivered' as const : 'lost' as const } : current.freight;
            const next: CoastExpeditionRun = {
                ...(rest as CoastExpeditionRun), freight, stage: 'check1', fightIndex: 0,
                hpPct: { ...current.hpPct, ...hpAfter }, beaten: outcome === 'won' ? [...current.beaten, fight.foeKey] : current.beaten,
            };
            return { run: next, value: next };
        }
        if (outcome === 'lost') {
            const lost = endCoastExpRun(rest as CoastExpeditionRun, 'lost', now);
            return { run: lost, value: lost };
        }
        const def = coastExpeditionDef(current);
        const foes = coastExpeditionFoes(def, fight.stage, current.route);
        const foe = foes.find((entry) => entry.key === fight.foeKey);
        const pct = coastInfamySpoilsPct(current.infamy);
        let spoils = current.spoils + Math.floor((foe?.spoils ?? 0) * pct / 100);
        const fightIndex = current.fightIndex + 1;
        let stage = current.stage;
        let index = fightIndex;
        if (fightIndex >= foes.length) {
            stage = COAST_NEXT_STAGE[current.stage] ?? current.stage;
            index = 0;
            // The route's cache is opened once its last fight is won.
            if (current.stage === 'act1' && current.route) spoils += Math.floor((def.routes[current.route].bonusSpoils ?? 0) * pct / 100);
        }
        const next: CoastExpeditionRun = {
            ...(rest as CoastExpeditionRun), spoils, stage, fightIndex: index,
            hpPct: { ...current.hpPct, ...hpAfter }, beaten: [...current.beaten, fight.foeKey],
        };
        // The champion beaten: the run banks itself.
        const after = stage === 'over' ? endCoastExpRun({ ...next, stage: 'champion' }, 'banked', now) : next;
        return { run: after, value: after };
    }, deps);
    return { outcome, run: settled ?? run };
}
