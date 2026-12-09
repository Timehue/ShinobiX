/*
 * The forms the four Warlord bosses take as their health falls (owner ruling
 * 2026-12-09: these make the bosses harder, not an even trade). The rules are
 * the shared ones (shared/boss-transformations.ts). The Throne's champion
 * changes twice, the three trial bosses once.
 *
 * Each form has its own painted portrait and battle sprite
 * (public/coast/bosses/forms), shown with its aura. Keyed by the champion's sprite, which is what tells one
 * Warlord boss from another when a fight is built.
 *
 * A plan is sealed into the fight's session, so editing a number here never
 * changes a fight already running.
 *
 * DRAFT numbers. Measure with scripts/coast-expedition-balance-sim.ts.
 */
import type { EnemyJutsu } from '../towers/_enemy-templates.js';
import { createBossTransformationState, validateBossTransformationPlan, type BossTransformationPlan } from '../../shared/boss-transformations.js';
import type { TowerSession } from '../towers/_tower-session.js';

/** DRAFT: the share of each shinobi's health a Warlord strike takes (owner picked 30% on 2026-12-09). */
export const COAST_WARLORD_STRIKE_PCT = 30;
/** Damage dealt into a gathering strike, as a share of the boss's health, that breaks it. */
const STRIKE_BREAK_PCT = 10;
const strikeTell = (windUp: string, breakPct: number, noun: string) =>
    `${windUp} for ${COAST_WARLORD_STRIKE_PCT}% of their health. Deal ${breakPct}% of its health or stun it first to break the ${noun}.`;

/**
 * DRAFT strength by party size: [alone, two, three or more]. The owner asked on
 * 2026-12-09 for about 30% of fights won alone, 50% by two and 60% by three.
 * One fighter cannot deal 10% in a round, so a lone fighter's break is lower.
 */
export const COAST_WARLORD_BLAST_POWER: Readonly<Record<string, readonly [number, number, number]>> = {
    'coast-boss-shattered-standard': [51, 73, 92],
    'coast-boss-nameless-hunt': [57, 79, 97],
    'coast-boss-black-covenant': [56, 73, 92],
    'coast-boss-throne-of-exiles': [53, 59, 82],
};
export const COAST_WARLORD_BREAK_PCT: readonly [number, number, number] = [4, STRIKE_BREAK_PCT, STRIKE_BREAK_PCT];
const sizeIndex = (partySize: number) => Math.max(1, Math.min(3, Math.floor(partySize) || 1)) - 1;

const strike = (name: string, windUp: string, noun: string): NonNullable<BossTransformationPlan['phases'][number]['mechanic']> => ({
    kind: 'charged-strike', name, damagePct: COAST_WARLORD_STRIKE_PCT, breakPct: STRIKE_BREAK_PCT, everyRounds: 3, staggerDamageTakenMult: 1.25,
    tell: strikeTell(windUp, STRIKE_BREAK_PCT, noun),
});

const art = (name: string) => ({ portrait: `/coast/bosses/forms/${name}.webp`, sprite: `/coast/bosses/forms/${name}-idle.webp` });

export const COAST_WARLORD_FORMS: Readonly<Record<string, BossTransformationPlan>> = {
    'coast-boss-shattered-standard': {
        id: 'coast-trial-shattered-standard',
        lethalGuard: false,
        phases: [{
            id: 'raised-standard', atHpPct: 50, formName: 'Standard Raised', aura: 'obsidian',
            ...art('coast-boss-shattered-standard-raised-standard'),
            cutscene: { speaker: 'The Iron Marshal', lines: ['You have broken my line. You have not broken what it stood for.', 'Come and take the standard from my own hands.'] },
            summary: 'The Marshal plants the standard. He hits 40% harder, takes 20% less damage and gathers an advance the party can break.',
            damageMult: 1.4, damageTakenMult: 0.8,
            mechanic: strike('Marshal\'s Advance', 'The Marshal sets the standard for a full round, then drives it through every shinobi', 'advance'),
        }],
    },
    'coast-boss-nameless-hunt': {
        id: 'coast-trial-nameless-hunt',
        lethalGuard: false,
        phases: [{
            id: 'bell-answered', atHpPct: 50, formName: 'The Bell Answers', aura: 'moon',
            ...art('coast-boss-nameless-hunt-bell-answered'),
            cutscene: { speaker: 'The Phantom Fang', lines: ['Hear that? It rang your name a second time.'] },
            summary: 'The Fang hits 40% harder and gathers a pouncing strike the party can break.',
            damageMult: 1.4,
            mechanic: strike('Bell Pounce', 'The Fang crouches for a full round, then strikes every shinobi', 'pounce'),
        }],
    },
    'coast-boss-black-covenant': {
        id: 'coast-trial-black-covenant',
        lethalGuard: false,
        phases: [{
            id: 'sworn-dusk', atHpPct: 50, formName: 'Sworn to Dusk', aura: 'eclipse',
            ...art('coast-boss-black-covenant-sworn-dusk'),
            cutscene: { speaker: 'The Dusk Arbiter', lines: ['The oath was sworn with or without you.', 'Now it collects.'] },
            summary: 'The Arbiter recovers 15% of its health, hits 40% harder and gathers a judgment the party can break.',
            healPct: 15, damageMult: 1.4,
            mechanic: strike('Dusk Judgment', 'The Arbiter weighs you for a full round, then strikes every shinobi', 'judgment'),
        }],
    },
    'coast-boss-throne-of-exiles': {
        id: 'coast-throne-of-exiles',
        lethalGuard: false,
        phases: [{
            id: 'throne-guard', atHpPct: 66, formName: 'Guard of the Throne', aura: 'storm',
            ...art('coast-boss-throne-of-exiles-throne-guard'),
            cutscene: { speaker: 'The Warlord\'s Champion', lines: ['No exile has stood this long before the throne.'] },
            summary: 'The Champion hits 40% harder, takes 20% less damage and gathers a sweep the party can break.',
            damageMult: 1.4, damageTakenMult: 0.8,
            mechanic: strike('Throne Sweep', 'The Champion draws back for a full round, then sweeps every shinobi', 'sweep'),
        }, {
            id: 'last-champion', atHpPct: 33, formName: 'Last Champion', aura: 'tempest',
            ...art('coast-boss-throne-of-exiles-last-champion'),
            cutscene: { speaker: 'The Warlord\'s Champion', lines: ['Then I stop guarding it.', 'I will bury you in front of it.'] },
            summary: 'The Champion drops its guard, hits 40% harder and gathers a strike the party can break.',
            damageMult: 1.4,
            mechanic: strike('Exile\'s End', 'The Champion raises its blade for a full round, then strikes every shinobi', 'strike'),
        }],
    },
};

type Spec = { id: string; name: string; element: string; tag?: { name: string; percent: number } };
const blast = (type: string, spec: Spec): EnemyJutsu => ({
    id: spec.id, name: spec.name, type, element: spec.element, ap: 60, range: 8, effectPower: 0,
    method: 'AOE_BURST', burstRadius: 5, target: 'OPPONENT', cooldown: 0, tags: spec.tag ? [spec.tag] : [], aiPriority: 90,
});
const buff = (type: string, id: string, name: string, tag: 'Increase Damage Given' | 'Decrease Damage Taken'): EnemyJutsu => ({
    id, name, type, element: 'None', ap: 40, range: 0, effectPower: 0, target: 'SELF', isUtility: true, cooldown: 0,
    tags: [{ name: tag, percent: tag === 'Increase Damage Given' ? 25 : 20 }], aiPriority: tag === 'Increase Damage Given' ? 95 : 94,
});
const kit = (type: string, first: Spec, second: Spec, rise: [string, string], guard: [string, string]): readonly EnemyJutsu[] => [
    blast(type, first), blast(type, second), buff(type, rise[0], rise[1], 'Increase Damage Given'), buff(type, guard[0], guard[1], 'Decrease Damage Taken'),
];

/**
 * What each Warlord boss casts (owner 2026-12-09: harder, with attacks that hit
 * every player and a turn that spends all 100 AP). Every turn is a 40 AP buff,
 * then a 60 AP blast that reaches the whole party (the engine's fixed rotation). They carry no weapon or items, which
 * would take the AP the blast needs.
 */
export const COAST_WARLORD_KITS: Readonly<Record<string, readonly EnemyJutsu[]>> = {
    'coast-boss-shattered-standard': kit('Taijutsu',
        { id: 'warlord-marshal-volley', name: 'Breaker Volley', element: 'Earth', tag: { name: 'Wound', percent: 15 } },
        { id: 'warlord-marshal-fall', name: 'Falling Standard', element: 'Fire' },
        ['warlord-marshal-raise', 'Raise the Standard'], ['warlord-marshal-ranks', 'Close Ranks']),
    'coast-boss-nameless-hunt': kit('Ninjutsu',
        { id: 'warlord-fang-toll', name: 'Tolling Bell', element: 'Wind', tag: { name: 'Wound', percent: 15 } },
        { id: 'warlord-fang-rush', name: 'Pack Rush', element: 'Lightning' },
        ['warlord-fang-scent', 'Scent of Blood'], ['warlord-fang-crouch', 'Low Crouch']),
    'coast-boss-black-covenant': kit('Genjutsu',
        { id: 'warlord-arbiter-verdict', name: 'Storm Verdict', element: 'Lightning', tag: { name: 'Wound', percent: 15 } },
        { id: 'warlord-arbiter-flood', name: 'Oath Flood', element: 'Water' },
        ['warlord-arbiter-weight', 'Sworn Weight'], ['warlord-arbiter-pool', 'Still Pool']),
    'coast-boss-throne-of-exiles': kit('Bukijutsu',
        { id: 'warlord-champion-breaker', name: 'Crown Breaker', element: 'Fire', tag: { name: 'Wound', percent: 15 } },
        { id: 'warlord-champion-quake', name: 'Throne Quake', element: 'Earth' },
        ['warlord-champion-command', "Warlord's Command"], ['warlord-champion-oath', 'Iron Oath']),
};

/** Give a Warlord boss its kit. Called before the AI's mastery is applied. Any other foe is left alone. */
export function sealCoastWarlordKit(session: TowerSession, visual: string, bossName: string, partySize: number): void {
    const moves = COAST_WARLORD_KITS[visual];
    const boss = moves && session.actors.find((actor) => actor.side === 'enemy' && actor.name === bossName);
    if (!moves || !boss) return;
    session.phaseState.bossId = boss.id;
    boss.character = { ...boss.character, jutsu: moves.map((move) => ({ ...structuredClone(move), effectPower: move.isUtility ? 0 : COAST_WARLORD_BLAST_POWER[visual]![sizeIndex(partySize)] })), pvpItems: [], fixedApRotation: true };
}

/** Give a Warlord boss its forms. Any other foe, and a boss's reinforcement, is left alone. */
export function sealCoastWarlordForms(session: TowerSession, visual: string, bossName: string, partySize: number): void {
    const plan = structuredClone(COAST_WARLORD_FORMS[visual]);
    const boss = plan && session.actors.find((actor) => actor.side === 'enemy' && actor.name === bossName);
    if (!plan || !boss) return;
    const breakPct = COAST_WARLORD_BREAK_PCT[sizeIndex(partySize)]!;
    for (const { mechanic } of plan.phases) {
        if (mechanic?.kind !== 'charged-strike') continue;
        mechanic.tell = mechanic.tell.replace(`Deal ${mechanic.breakPct}%`, `Deal ${breakPct}%`);
        mechanic.breakPct = breakPct;
    }
    const problems = validateBossTransformationPlan(plan);
    if (problems.length) throw new Error(`Invalid Warlord transformation: ${problems[0]}`);
    session.phaseState.bossId = boss.id;
    session.bossForms = createBossTransformationState(plan);
    session.bossFormKit = { jutsu: {}, summons: {} };
}
