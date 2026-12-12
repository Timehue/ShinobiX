import { kv } from './_storage.js';
import { withKvLock } from './_lock.js';
import { loadAdminCombatContent } from './_admin-content.js';
import { loadAdminAiObjects } from './_admin-ai-catalog.js';
import { augmentSaveWithForgedDefs } from './_forged-item-registry.js';
import { isIncapacitated } from './_elapsed-state.js';
import { applyAiMasteryToActor } from './_pve-ai-mastery.js';
import { findTowerBattleStartConflict } from './_tower-battle-guard.js';
import { weeklyBossChallengeProfile } from './_weekly-boss-profile.js';
import { WEEKLY_BOSS_STATE_KEY, weeklyBossSpawnIdentity, type WeeklyBossState } from './weekly-boss.js';
import { buildTowerEncounter, type SquadMemberInput } from './towers/_encounter.js';
import { CLAN_BOSS_FLOORS, type TowerFloor } from './towers/_floor-catalog.js';
import { makeRng } from './towers/_sim.js';
import { startRound, runAiUntilHuman } from './towers/_engine.js';
import { stampTurnClock } from './towers/_tower-mp.js';
import { isTowerRunLapsed, readSession, writeSession, type TowerKv } from './towers/_tower-store.js';
import { sealTowerFighter } from './towers/_seal.js';
import { activateTowerPartyLaunch, prepareTowerPartyLaunch, reopenTowerPartyLaunch,
    towerPartyHumanMembers, type TowerPartyDeps, type StoredTowerParty } from './towers/_party.js';

export const practiceBinding = { mode: 'story', floor: 9801 } as const;

export async function liveWeeklySpawn() {
    const boss = await kv.get<WeeklyBossState>(WEEKLY_BOSS_STATE_KEY);
    const now = Date.now();
    return boss && boss.startedAt <= now && now < boss.expiresAt && !boss.rewardsDistributed ? boss : null;
}

// Room codes, memberships and lock targets belong only to this spawn. The
// shared fight transport still reads the canonical, participant-only session.
export function practiceRoom(spawnId: string): TowerPartyDeps {
    const key = (k: string) => `weekly-practice:${spawnId}:${k}`;
    const storage: TowerKv = kv;
    return {
        kv: {
            get: k => storage.get(key(k)),
            set: (k, v, opts) => storage.set(key(k), v, opts),
            del: (...keys) => storage.del(...keys.map(key)),
            delIfEqual: (k, v) => kv.delIfEqual(key(k), v),
            incr: (k, opts) => storage.incr(key(k), opts),
        },
        lock: (k, fn, opts) => withKvLock(key(k), fn, opts),
        maxMembers: 3,
        runState: async id => {
            const run = await readSession(id);
            return !run ? 'missing' : run.status === 'done' || isTowerRunLapsed(run) ? 'settled' : 'live';
        },
    };
}

export async function buildPracticeFight(boss: WeeklyBossState, party: StoredTowerParty) {
    const members = towerPartyHumanMembers(party);
    const conflict = await findTowerBattleStartConflict(members.map(m => m.slug));
    if (conflict) return { error: 'Finish current battles before starting practice.' };
    const [admin, profiles, saves] = await Promise.all([
        loadAdminCombatContent(), loadAdminAiObjects(),
        Promise.all(members.map(async m => augmentSaveWithForgedDefs(await kv.get<Record<string, unknown>>(`save:${m.slug}`)))),
    ]);
    const squad: SquadMemberInput[] = [];
    for (const [i, member] of members.entries()) {
        const record = saves[i];
        const character = record?.character as Record<string, unknown> | undefined;
        if (!record || !character || isIncapacitated(character)) return { error: `${member.displayName} is unavailable for practice.` };
        squad.push({ id: `sq-${i}`, ownerSlug: member.slug, name: member.displayName, ai: false,
            character: sealTowerFighter(character, record, {}, admin), itemCharges: {} });
    }
    const template = weeklyBossChallengeProfile(profiles.get(boss.aiId), { id: boss.aiId, name: boss.bossName });
    const floor: TowerFloor = {
        id: practiceBinding.floor, name: `${template.name} · Weekly practice`,
        biome: boss.aiId === 'ashen-dragon' ? 'volcano' : boss.aiId === 'frostfang-warlord' ? 'snow' : 'shadow',
        objective: 'defeat-boss', map: { ...CLAN_BOSS_FLOORS[0].map }, fieldRule: { kind: 'none' },
        enemies: [], features: [], boss: { aiId: boss.aiId, phases: [], targetMode: 'lowest-hp' },
        roundBudget: 20, balanceFor: squad.length, firstClearReward: {}, chapterTitle: 'Weekly practice',
    };
    const { runId, seed } = party.launch!;
    const now = Date.now();
    // The encounter builder scales the single enemy to the team's finite HP budget.
    const session = buildTowerEncounter({ floor, squad, runId, seed, now, partySize: squad.length,
        bossTemplate: template, towerId: 'weekly-practice', embedFloor: true });
    session.roundCap = floor.roundBudget;
    for (const actor of session.actors) if (actor.side === 'enemy') applyAiMasteryToActor(actor);
    startRound(session);
    runAiUntilHuman(session, floor, makeRng(seed));
    stampTurnClock(session, now);
    return { session };
}

export async function launchPractice(boss: WeeklyBossState, partyId: string, hostSlug: string,
    requestId: string, expectedVersion: number, deps: TowerPartyDeps) {
    // Serialize retries around publication so a delayed double click can never
    // replace a fight that has already received moves.
    return withKvLock(`weekly-launch:${partyId}`, async () => {
        const result = await prepareTowerPartyLaunch({ partyId, hostSlug, requestId, expectedVersion,
            binding: practiceBinding, enforceStartCap: false }, deps);
        if (!result.ok) return result;
        const { runId } = result.party.launch!;
        try {
            if (!await readSession(runId)) {
                const fight = await buildPracticeFight(boss, result.party);
                const current = await liveWeeklySpawn();
                if (!fight.session || !current || weeklyBossSpawnIdentity(current) !== weeklyBossSpawnIdentity(boss)) {
                    await reopenTowerPartyLaunch(partyId, requestId, deps);
                    return { ok: false as const, status: 409, error: fight.error ?? 'The weekly boss has changed.' };
                }
                await writeSession(fight.session);
            }
            await activateTowerPartyLaunch(partyId, requestId, runId, deps);
            return result;
        } catch (error) {
            if (!await readSession(runId)) await reopenTowerPartyLaunch(partyId, requestId, deps);
            throw error;
        }
    }, { failClosed: true });
}
