/*
 * The forms the four Warlord bosses take as their health falls (owner ruling
 * 2026-12-09: these make the bosses harder, not an even trade). The rules are
 * the shared ones (shared/boss-transformations.ts). The Throne's champion
 * changes twice, the three trial bosses once.
 *
 * No form has its own portrait or battle sprite: the client paints the aura
 * over the boss's art. Keyed by the champion's sprite, which is what tells one
 * Warlord boss from another when a fight is built.
 *
 * A plan is sealed into the fight's session, so editing a number here never
 * changes a fight already running.
 *
 * DRAFT numbers. Measure with scripts/coast-expedition-balance-sim.ts.
 */
import { createBossTransformationState, validateBossTransformationPlan, type BossTransformationPlan } from '../../shared/boss-transformations.js';
import type { TowerSession } from '../towers/_tower-session.js';

export const COAST_WARLORD_FORMS: Readonly<Record<string, BossTransformationPlan>> = {
    'coast-boss-shattered-standard': {
        id: 'coast-trial-shattered-standard',
        lethalGuard: false,
        phases: [{
            id: 'raised-standard', atHpPct: 50, formName: 'Standard Raised', aura: 'obsidian',
            cutscene: { speaker: 'The Iron Marshal', lines: ['You have broken my line. You have not broken what it stood for.', 'Come and take the standard from my own hands.'] },
            summary: 'The Marshal plants the standard. He hits 15% harder and takes 20% less damage, but Earth techniques and Taijutsu get under his guard.',
            damageMult: 1.15, damageTakenMult: 0.8,
            mechanic: { kind: 'guard-stance', name: 'Behind the Standard', weakness: ['Earth', 'Taijutsu'], weaknessMult: 1.25, tell: 'The standard turns most attacks aside. Earth techniques and Taijutsu hit him 25% harder.' },
        }],
    },
    'coast-boss-nameless-hunt': {
        id: 'coast-trial-nameless-hunt',
        lethalGuard: false,
        phases: [{
            id: 'bell-answered', atHpPct: 50, formName: 'The Bell Answers', aura: 'moon',
            cutscene: { speaker: 'The Phantom Fang', lines: ['Hear that? It rang your name a second time.'] },
            summary: 'The Fang hits 15% harder and gathers a pouncing strike the party can break.',
            damageMult: 1.15,
            mechanic: { kind: 'charged-strike', name: 'Bell Pounce', damagePct: 12, breakPct: 4, everyRounds: 3, staggerDamageTakenMult: 1.25, tell: 'The Fang crouches for a full round, then strikes every shinobi for 12% of their health. Deal 4% of its health or stun it first to break the pounce.' },
        }],
    },
    'coast-boss-black-covenant': {
        id: 'coast-trial-black-covenant',
        lethalGuard: false,
        phases: [{
            id: 'sworn-dusk', atHpPct: 50, formName: 'Sworn to Dusk', aura: 'eclipse',
            cutscene: { speaker: 'The Dusk Arbiter', lines: ['The oath was sworn with or without you.', 'Now it collects.'] },
            summary: 'The Arbiter recovers 15% of its health, hits 10% harder and gathers a judgment the party can break.',
            healPct: 15, damageMult: 1.1,
            mechanic: { kind: 'charged-strike', name: 'Dusk Judgment', damagePct: 10, breakPct: 4, everyRounds: 3, staggerDamageTakenMult: 1.25, tell: 'The Arbiter weighs you for a full round, then strikes every shinobi for 10% of their health. Deal 4% of its health or stun it first to break the judgment.' },
        }],
    },
    'coast-boss-throne-of-exiles': {
        id: 'coast-throne-of-exiles',
        lethalGuard: false,
        phases: [{
            id: 'throne-guard', atHpPct: 66, formName: 'Guard of the Throne', aura: 'storm',
            cutscene: { speaker: 'The Warlord\'s Champion', lines: ['No exile has stood this long before the throne.'] },
            summary: 'The Champion hits 10% harder and takes 20% less damage, but Fire techniques and Bukijutsu get through.',
            damageMult: 1.1, damageTakenMult: 0.8,
            mechanic: { kind: 'guard-stance', name: 'Throne Guard', weakness: ['Fire', 'Bukijutsu'], weaknessMult: 1.25, tell: 'The guard turns most attacks aside. Fire techniques and Bukijutsu hit it 25% harder.' },
        }, {
            id: 'last-champion', atHpPct: 33, formName: 'Last Champion', aura: 'tempest',
            cutscene: { speaker: 'The Warlord\'s Champion', lines: ['Then I stop guarding it.', 'I will bury you in front of it.'] },
            summary: 'The Champion drops its guard, hits 20% harder and gathers a strike the party can break.',
            damageMult: 1.2,
            mechanic: { kind: 'charged-strike', name: 'Exile\'s End', damagePct: 12, breakPct: 4, everyRounds: 3, staggerDamageTakenMult: 1.25, tell: 'The Champion raises its blade for a full round, then strikes every shinobi for 12% of their health. Deal 4% of its health or stun it first to break the strike.' },
        }],
    },
};

/** Give a Warlord boss its forms. Any other foe, and a boss's reinforcement, is left alone. */
export function sealCoastWarlordForms(session: TowerSession, visual: string, bossName: string): void {
    const plan = COAST_WARLORD_FORMS[visual];
    const boss = plan && session.actors.find((actor) => actor.side === 'enemy' && actor.name === bossName);
    if (!plan || !boss) return;
    const problems = validateBossTransformationPlan(plan);
    if (problems.length) throw new Error(`Invalid Warlord transformation: ${problems[0]}`);
    session.phaseState.bossId = boss.id;
    session.bossForms = createBossTransformationState(plan);
    session.bossFormKit = { jutsu: {}, summons: {} };
}
