/*
 * The weekly Operation: one three-part job per player per week.
 *
 * Each week a bandit crew is named, with its lieutenant, its captain and the
 * wild sector the captain camps in. The two daily Field assignments are its
 * first two parts, and how each one goes changes the part after it:
 *
 *   1  Take the crew's ledger    Finish an infiltration job. Its rating decides
 *                                how many outer guards are at the camp: none if
 *                                nobody saw the player, one if they were seen,
 *                                two if it came to a fight.
 *   2  Run down the lieutenant   Finish a manhunt after the ledger is taken. He
 *                                gives up a stand-down writ. Caught cornered or
 *                                from ambush he gives up two, and the captain
 *                                changes form once in the fight, not twice.
 *   3  Break the captain         Beat the outer guards who are there, then the
 *                                captain. His Oath Guard keeps him standing
 *                                until the writ is shown in the fight.
 *
 * This file is the rules: pure, no storage and no clock of its own, safe to
 * import on the client. api/world/_weekly-operation.ts holds each player's row,
 * hands out and takes back the writ, and pays.
 */
import type { InfilRating } from './infiltration.js';
import type { ManhuntOpening } from './manhunt.js';
import type { BossPhaseDef, BossTransformationPlan } from './boss-transformations.js';
import { merchantHash, merchantNeighbours, merchantWalks } from './merchant-run.js';
import { VILLAGE_OUTSKIRTS, WILD_SECTOR_IDS } from './sector-geo.js';

// EVERY NUMBER BELOW IS A PLACEHOLDER that needs the owner's ruling.
/** Outer guards at the camp for each way the ledger job went. */
export const WKOP_GUARDS: Readonly<Record<InfilRating, number>> = { ghost: 0, quiet: 1, loud: 2 };
/** Writs the lieutenant gives up: when he saw the hunter coming, and when he was cornered or ambushed. */
export const WKOP_WRITS = { ready: 1, cornered: 2 } as const;
/** Forms the captain takes in the fight: when the lieutenant saw the hunter coming, and when he was cornered or ambushed. */
export const WKOP_FORMS = { ready: 2, cornered: 1 } as const;
/** Fights with the captain a player can start in one day (UTC). Fights with his outer guards are not counted. */
export const WKOP_CAPTAIN_TRIES_PER_DAY = 3;
/** A started fight holds the camp this long if no result ever arrives; after that it counts as lost. As long as a world fight can stay open. */
export const WKOP_FIGHT_MS = 30 * 60_000;
/** An outer guard, against the player's level. */
export const WKOP_GUARD = { levelOffset: 0, statBonus: 4 } as const;
/** The captain, against the player's level. */
export const WKOP_CAPTAIN = { levelOffset: 2, statBonus: 6 } as const;
/** The captain's first form: he takes less, except from two kinds of attack. */
export const WKOP_STANCE = { atHpPct: 66, taken: 0.85, weak: 1.3, weakness: ['Fire', 'Taijutsu'] as const } as const;
/** The captain's last form: he takes more and gathers a blow that can be broken. */
export const WKOP_CHARGE = { atHpPct: 33, taken: 1.2, damagePct: 7, breakPct: 4, everyRounds: 3, stagger: 1.3 } as const;
/** Ryō for the week, in daily-login purses of Ryō for the player's level. */
export const WKOP_RYO_LOGIN_PURSES = 3; // raised by half, owner ruling 2026-12-25
export const WKOP_BONE_CHARMS = 3;
export const WKOP_FATE_SHARDS = 2;
export const WKOP_RESOURCE_DRAWS = 6;
// End of the placeholders.

/** The tool that breaks the captain's Hold (shared/quest-items.ts). */
export const WKOP_WRIT_ID = 'quest-lieutenants-writ';
export const WKOP_WRIT_NAME = "the lieutenant's stand-down writ";
export const WKOP_HOLD_NAME = 'Oath Guard';

export const WKOP_CREWS = ['Ash Ledger', 'Split Coin', 'Rust Lantern', 'Nine Knots', 'Black Reed', 'Hollow Purse'] as const;
export const WKOP_LIEUTENANTS = ['Jiro Half-Ear', 'Tetsu the Tally', 'Okaru Redsleeve', 'Banzo Quickknife', 'Shima the Counter', 'Rokuro Longroad'] as const;
export const WKOP_CAPTAINS = ['Gendo Ironpurse', 'Mura the Unpaid', 'Saiga Blackreed', 'Hagane Twice-Sworn', 'Doro Ninefinger', 'Isamu Coldfire'] as const;

export type WeeklyOpNames = { crew: string; lieutenant: string; captain: string; guard: string };

/** This week's crew: the same for every player, from the week key alone. */
export function wkopNames(week: string): WeeklyOpNames {
    const pick = <T>(list: readonly T[], salt: string): T => list[merchantHash(`weekly-op:${week}:${salt}`) % list.length]!;
    const crew = pick(WKOP_CREWS, 'crew');
    return { crew: `the ${crew} crew`, lieutenant: pick(WKOP_LIEUTENANTS, 'lieutenant'), captain: `Captain ${pick(WKOP_CAPTAINS, 'captain')}`, guard: `${crew} Outer Guard` };
}

/** Open wild land with a road into it: not a village gate, not the castle city, not Cinderhold. */
export const WKOP_CAMP_SECTORS: readonly number[] = (() => {
    const gates = new Set(Object.values(VILLAGE_OUTSKIRTS));
    return WILD_SECTOR_IDS.filter((sector) => merchantWalks(sector) && !gates.has(sector) && merchantNeighbours(sector).length > 0);
})();

/** The sector the captain camps in this week. */
export function wkopCampSector(week: string): number {
    return WKOP_CAMP_SECTORS[merchantHash(`weekly-op:${week}:camp`) % WKOP_CAMP_SECTORS.length]!;
}

// ─── the state ──────────────────────────────────────────────────────────────

export type WkopFightStage = 'guard' | 'captain';

export type WeeklyOp = {
    version: 1;
    week: string;
    /** Part 1: how the first infiltration job finished this week went, and when it was finished. */
    ledger: { rating: InfilRating; at: number } | null;
    /** Part 2: how the first manhunt finished after the ledger was taken opened, and when it ended. */
    lieutenant: { opening: ManhuntOpening; at: number } | null;
    /** Outer guards beaten. They stay beaten. */
    guardsDown: number;
    /** Camp fights that have ended: won, lost, or never reported. The next fight's number. */
    fights: number;
    fight: { stage: WkopFightStage; attempt: number; until: number } | null;
    /** The UTC day `captainTries` counts. */
    day: string;
    captainTries: number;
    captainDownAt: number | null;
};

export type WeeklyOpResult = { ok: true; op: WeeklyOp } | { ok: false; error: string };
const refuse = (error: string): WeeklyOpResult => ({ ok: false, error });

export function newWeeklyOp(week: string): WeeklyOp {
    return { version: 1, week, ledger: null, lieutenant: null, guardsDown: 0, fights: 0, fight: null, day: '', captainTries: 0, captainDownAt: null };
}

/** The part the player is on: 1, 2 or 3, or 4 once the captain is beaten. */
export const wkopStage = (op: WeeklyOp): 1 | 2 | 3 | 4 => op.captainDownAt !== null ? 4 : !op.ledger ? 1 : !op.lieutenant ? 2 : 3;

/** A cornered or ambushed lieutenant: the best a hunt can do. */
export const wkopCornered = (opening: ManhuntOpening): boolean => opening !== 'alert';

/** An infiltration job was finished. The first one of the week is the ledger; later ones change nothing. Returns the same operation when nothing changed. */
export function wkopLedgerTaken(op: WeeklyOp, rating: InfilRating, at: number): WeeklyOp {
    if (op.ledger || !(rating in WKOP_GUARDS)) return op;
    return { ...op, ledger: { rating, at } };
}

/** A manhunt ended with the target caught at `at`. It counts only when it ended after the ledger was taken. Returns the same operation when nothing changed. */
export function wkopLieutenantCaught(op: WeeklyOp, opening: ManhuntOpening, at: number): WeeklyOp {
    if (!op.ledger || op.lieutenant || at < op.ledger.at || (opening !== 'ambush' && opening !== 'cornered' && opening !== 'alert')) return op;
    return { ...op, lieutenant: { opening, at } };
}

export type WeeklyOpPlan = {
    /** Outer guards at the camp, and how many are still standing. */
    guards: number; guardsLeft: number;
    /** Forms the captain takes. */
    forms: number;
    /** Writs the lieutenant gave up. */
    writs: number;
    /** The next fight at the camp, or null when there is none to start. */
    next: WkopFightStage | null;
};

/** What the first two parts made of the third. Before a part is done, its worst case stands in. */
export function wkopPlan(op: WeeklyOp): WeeklyOpPlan {
    const guards = WKOP_GUARDS[op.ledger?.rating ?? 'loud'];
    const guardsLeft = Math.max(0, guards - op.guardsDown);
    const cornered = !!op.lieutenant && wkopCornered(op.lieutenant.opening);
    return {
        guards, guardsLeft, forms: cornered ? WKOP_FORMS.cornered : WKOP_FORMS.ready, writs: cornered ? WKOP_WRITS.cornered : WKOP_WRITS.ready,
        next: wkopStage(op) !== 3 ? null : guardsLeft > 0 ? 'guard' : 'captain',
    };
}

// ─── the fights ─────────────────────────────────────────────────────────────

/** The fight ids the server seals: `wkop-<week key>:<camp fights ended so far>`. */
export const wkopFightSource = (op: WeeklyOp): string => `wkop-${op.week}:${op.fights}`;
export function parseWkopFightSource(sourceId: string): { week: string; attempt: number } | null {
    const match = /^wkop-(w\d{1,6}):(\d{1,3})$/.exec(sourceId);
    return match ? { week: match[1]!, attempt: Number(match[2]) } : null;
}

/** A fight that never reported back is a lost one. Returns the same operation when nothing changed. */
export function wkopTimedOut(op: WeeklyOp, now: number): WeeklyOp {
    if (!op.fight || op.fight.until > now) return op;
    return { ...op, fight: null, fights: op.fights + 1 };
}

/** Captain fights the player can still start on `day`. */
export const wkopTriesLeft = (op: WeeklyOp, day: string): number => Math.max(0, WKOP_CAPTAIN_TRIES_PER_DAY - (op.day === day ? op.captainTries : 0));

/** The player starts the next fight at the camp. `day` is the UTC day of `now`. */
export function wkopFightStarted(input: WeeklyOp, sector: number, attempt: number, now: number, day: string): WeeklyOpResult {
    const op = wkopTimedOut(input, now);
    const stage = wkopStage(op);
    if (stage === 4) return refuse('The captain is already beaten.');
    if (stage === 1) return refuse("Take the crew's ledger first.");
    if (stage === 2) return refuse('Run down the lieutenant first.');
    if (sector !== wkopCampSector(op.week)) return refuse(`The captain's camp is in sector ${wkopCampSector(op.week)}.`);
    // Asking again for the fight already started (a start that was retried) gives the same fight and costs nothing more.
    if (op.fight) return op.fight.attempt === attempt ? { ok: true, op } : refuse('Finish your fight first.');
    if (attempt !== op.fights) return refuse('That fight is over.');
    const next = wkopPlan(op).next!;
    if (next === 'guard') return { ok: true, op: { ...op, fight: { stage: next, attempt, until: now + WKOP_FIGHT_MS } } };
    if (wkopTriesLeft(op, day) <= 0) return refuse('The camp is on its guard for the rest of today. Come back tomorrow.');
    return { ok: true, op: { ...op, day, captainTries: (op.day === day ? op.captainTries : 0) + 1, fight: { stage: next, attempt, until: now + WKOP_FIGHT_MS } } };
}

/** A fight the server has settled. Returns the same operation when it is not this operation's fight. */
export function wkopFightSettled(op: WeeklyOp, attempt: number, won: boolean, now: number): WeeklyOp {
    if (!op.fight || op.fight.attempt !== attempt || op.captainDownAt !== null) return op;
    const next: WeeklyOp = { ...op, fight: null, fights: op.fights + 1 };
    if (!won) return next;
    return op.fight.stage === 'guard' ? { ...next, guardsDown: next.guardsDown + 1 } : { ...next, captainDownAt: now };
}

const share = (multiplier: number) => `${Math.round(Math.abs(multiplier - 1) * 100)}%`;

/** The captain's forms: two, or only the first when the lieutenant was cornered. */
export function wkopCaptainForms(week: string, forms: number): BossTransformationPlan {
    const { captain } = wkopNames(week);
    const stance: BossPhaseDef = {
        id: 'closed-ranks', atHpPct: WKOP_STANCE.atHpPct, formName: 'Closed Ranks', aura: 'obsidian',
        cutscene: { speaker: captain, lines: ['You took my ledger, and then you took my lieutenant.', 'You will find the rest of me harder to carry off.'] },
        summary: `${captain} stops giving ground. He takes ${share(WKOP_STANCE.taken)} less damage, but ${WKOP_STANCE.weakness[0]} techniques and ${WKOP_STANCE.weakness[1]} break through.`,
        damageTakenMult: WKOP_STANCE.taken,
        mechanic: { kind: 'guard-stance', name: 'Closed Ranks', weakness: WKOP_STANCE.weakness, weaknessMult: WKOP_STANCE.weak,
            tell: `He turns most attacks aside. ${WKOP_STANCE.weakness[0]} techniques and ${WKOP_STANCE.weakness[1]} hit him ${share(WKOP_STANCE.weak)} harder.` },
    };
    const charge: BossPhaseDef = {
        id: 'captains-due', atHpPct: WKOP_CHARGE.atHpPct, formName: "The Captain's Due", aura: 'eclipse',
        cutscene: { speaker: captain, lines: ['Every crew pays its captain in the end.', 'Stand there, and I will collect from you.'] },
        summary: `${captain} drops his guard to end it. He takes ${share(WKOP_CHARGE.taken)} more damage and begins gathering one heavy blow.`,
        damageTakenMult: WKOP_CHARGE.taken,
        mechanic: { kind: 'charged-strike', name: 'Collected in Full', damagePct: WKOP_CHARGE.damagePct, breakPct: WKOP_CHARGE.breakPct, everyRounds: WKOP_CHARGE.everyRounds, staggerDamageTakenMult: WKOP_CHARGE.stagger,
            tell: `Every third round he gathers a blow worth ${WKOP_CHARGE.damagePct}% of your health. Deal ${WKOP_CHARGE.breakPct}% of his health before his next turn, or land a stun, and it breaks and leaves him staggered.` },
    };
    return { id: `weekly-op-captain-${forms >= 2 ? 'two' : 'one'}`, phases: forms >= 2 ? [stance, charge] : [stance] };
}

export type WeeklyOpFightSpec = {
    stage: WkopFightStage; name: string; levelOffset: number; statBonus: number;
    /** The loadout the world fight builds (api/missions/_world-ai-fight.ts). */
    archetype: 'bruiser' | 'boss';
    forms?: BossTransformationPlan;
    /** The Hold's name, when the fight has one. The server adds the tool and how many the player holds. */
    holdName?: string;
};

/** The fight a stage is, from what the first two parts made of it. */
export function wkopFightSpec(op: WeeklyOp, stage: WkopFightStage): WeeklyOpFightSpec {
    const names = wkopNames(op.week);
    if (stage === 'guard') return { stage, name: names.guard, levelOffset: WKOP_GUARD.levelOffset, statBonus: WKOP_GUARD.statBonus, archetype: 'bruiser' };
    return { stage, name: names.captain, levelOffset: WKOP_CAPTAIN.levelOffset, statBonus: WKOP_CAPTAIN.statBonus, archetype: 'boss', forms: wkopCaptainForms(op.week, wkopPlan(op).forms), holdName: WKOP_HOLD_NAME };
}

// ─── pay and the view ───────────────────────────────────────────────────────

export type WeeklyOpPay = { ryo: number; boneCharms: number; fateShards: number };
export type WeeklyOpPaid = WeeklyOpPay & { items: Array<{ itemId: string; name: string; count: number }> };

/** The week's pay. `loginRyo` is the server's daily-login Ryō for the player's level. */
export const wkopPay = (loginRyo: number): WeeklyOpPay => ({ ryo: Math.max(0, Math.round(loginRyo * WKOP_RYO_LOGIN_PURSES)), boneCharms: WKOP_BONE_CHARMS, fateShards: WKOP_FATE_SHARDS });

export type WeeklyOpStageView = {
    n: 1 | 2 | 3; title: string;
    state: 'locked' | 'open' | 'done';
    /** What to do, or what was done. */
    text: string;
    /** What this part's result changed in the next one. Empty until the part is done. */
    carry: string;
    /** The recorded result: the ledger job's rating or the hunt's opening. */
    result: string | null;
};

export type WeeklyOpView = {
    week: string;
    /** When the week ends and a new crew is named. */
    endsAt: number;
    crew: string; lieutenant: string; captain: string; campSector: number;
    stage: 1 | 2 | 3 | 4;
    stages: [WeeklyOpStageView, WeeklyOpStageView, WeeklyOpStageView];
    /** The camp, once the lieutenant is run down and until the captain is beaten. */
    camp: {
        sector: number; guards: number; guardsLeft: number; forms: number;
        /** Writs the player holds now. */
        writs: number;
        triesLeft: number;
        next: { stage: WkopFightStage; name: string; sourceId: string; fighting: boolean };
    } | null;
    pay: WeeklyOpPay & { resourceDraws: number };
    paid: WeeklyOpPaid | null;
};

const count = (n: number, one: string, many: string) => n === 1 ? one : many;

/** What the ledger job's rating did to the camp, in a sentence. */
export function wkopLedgerCarry(rating: InfilRating): string {
    if (rating === 'ghost') return "Nobody saw you take the ledger, so the camp's two outer guards are away looking for it. You go straight to the captain.";
    if (rating === 'quiet') return 'You were seen taking the ledger, so one outer guard stayed at the camp. Beat him before you reach the captain.';
    return 'Taking the ledger came to a fight, so both outer guards are at the camp. Beat them before you reach the captain.';
}

/** What the hunt's opening did to the captain's fight, in a sentence. */
export function wkopLieutenantCarry(opening: ManhuntOpening, captain: string): string {
    return wkopCornered(opening)
        ? `The lieutenant had nowhere to run. He wrote out two stand-down writs and gave up the captain's last trick, so ${captain} changes form once in the fight, not twice.`
        : `The lieutenant saw you coming. He gave up one stand-down writ and nothing more, so ${captain} changes form twice in the fight.`;
}

/** The operation as the player sees it. `writs` is how many writs the player holds; `day` the UTC day of `now`. */
export function weeklyOpView(input: WeeklyOp, ctx: { endsAt: number; loginRyo: number; writs: number; day: string; now: number; paid?: WeeklyOpPaid | null }): WeeklyOpView {
    const op = wkopTimedOut(input, ctx.now);
    const names = wkopNames(op.week), campSector = wkopCampSector(op.week), stage = wkopStage(op), plan = wkopPlan(op);
    const guardLine = plan.guardsLeft > 0
        ? `${count(plan.guardsLeft, 'One outer guard stands', 'Two outer guards stand')} in the way and must be beaten first.`
        : plan.guards > 0 ? 'The outer guards are beaten.' : 'No outer guard is at the camp.';
    const stages: WeeklyOpView['stages'] = [
        {
            n: 1, title: "Take the crew's ledger", state: op.ledger ? 'done' : 'open', result: op.ledger?.rating ?? null,
            text: op.ledger ? `You took the ledger of ${names.crew}.` : `Finish an infiltration job from the Field tab this week. The first one you finish counts. Unseen, the captain's camp has no outer guards; seen, it has one; after a fight, it has two.`,
            carry: op.ledger ? wkopLedgerCarry(op.ledger.rating) : '',
        },
        {
            n: 2, title: 'Run down the lieutenant', state: op.lieutenant ? 'done' : op.ledger ? 'open' : 'locked', result: op.lieutenant?.opening ?? null,
            text: op.lieutenant ? `You ran down ${names.lieutenant}.`
                : op.ledger ? `Finish a manhunt from the Field tab this week. The ledger names ${names.lieutenant} as the man the crew's deserters answer to, and the one you catch leads you to him. Catch your man cornered or from ambush and the lieutenant gives up two writs and the captain's last trick.`
                    : `Take the ledger first. A manhunt finished before then does not count.`,
            carry: op.lieutenant ? wkopLieutenantCarry(op.lieutenant.opening, names.captain) : '',
        },
        {
            n: 3, title: 'Break the captain', state: stage === 4 ? 'done' : stage === 3 ? 'open' : 'locked', result: stage === 4 ? 'beaten' : null,
            text: stage === 4 ? `${names.captain} is beaten and ${names.crew} is broken.`
                : stage === 3 ? `${names.captain} is camped in sector ${campSector}. ${guardLine} His ${WKOP_HOLD_NAME} keeps him standing until you show ${WKOP_WRIT_NAME} in the fight.`
                    : 'Run down the lieutenant first. He knows where the captain camps.',
            carry: '',
        },
    ];
    return {
        week: op.week, endsAt: ctx.endsAt, crew: names.crew, lieutenant: names.lieutenant, captain: names.captain, campSector, stage, stages,
        camp: stage === 3 && plan.next ? {
            sector: campSector, guards: plan.guards, guardsLeft: plan.guardsLeft, forms: plan.forms, writs: Math.max(0, Math.floor(ctx.writs)), triesLeft: wkopTriesLeft(op, ctx.day),
            next: { stage: plan.next, name: plan.next === 'guard' ? names.guard : names.captain, sourceId: wkopFightSource(op), fighting: !!op.fight },
        } : null,
        pay: { ...wkopPay(ctx.loginRyo), resourceDraws: WKOP_RESOURCE_DRAWS },
        paid: ctx.paid ?? null,
    };
}
