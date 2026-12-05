/*
 * The Hold: a quest boss that cannot fall until the player uses the one tool
 * that breaks it (the tool their quest had them make or win).
 *
 * It changes no damage formula, cooldown or AP cost. Damage lands as usual and
 * the boss's HP drops as usual; the only rule is that a blow which would end
 * the fight leaves the boss on 1 HP while the Hold stands. It works the same
 * way as the boss-form guard (guardBossFormLethal), which already keeps a boss
 * alive for a pending transformation.
 *
 * It is not a status. Statuses can be cleared by the player's own jutsu, and a
 * Hold must only ever be broken by its tool.
 *
 * A **proof Hold** (Elemental Relic Dungeons, docs/elemental-relic-dungeons-plan.md)
 * is broken by a duel instead of a tool. It stands at a share of the boss's
 * health (`thresholdPct`) rather than at its last point: no blow takes the boss
 * below that floor while it stands. When the boss reaches it, the Hold is
 * **raised** and the fight pauses: the player can take no action but flee
 * until they win the run's Card or beast hold duel (`proof`), which the action
 * service and the state read check against the run (`_boss-hold-proof.ts`).
 * The boss fight stays parked meanwhile and picks up where it stopped.
 */
import type { SoloPveSession } from './_session.js';

export type BossHoldProof = 'card' | 'pet';

export type SoloPveBossHold = {
    /** The quest tool that breaks it. Empty for a proof Hold: no item does. */
    breakerItemId: string;
    /** What the player sees it called, such as "Smoke Hold". */
    name: string;
    broken: boolean;
    /** The last round the "cannot fall" line was logged, so it reads once a round. */
    heldRound?: number;
    /**
     * Holds in sequence (owner ruling 2026-11-19): the Holds that rise, in this
     * order, as each one before them breaks. The fight always has one Hold
     * standing at a time, the one named above, and each answers only to its
     * own tool. The boss can fall once the last has broken.
     */
    next?: BossHoldLink[];
    /** The share of the boss's maximum health it stands at. Absent: its last point. */
    thresholdPct?: number;
    /** The run duel that breaks it, for a proof Hold. */
    proof?: BossHoldProof;
    /** The Dungeon run whose proof breaks it. */
    runToken?: string;
    /** The boss has reached the floor: the fight waits for the duel. */
    raised?: boolean;
    /**
     * How many of the run's lost duels of this kind the fight has already
     * charged for (owner ruling 2026-12-04: each lost hold duel costs 20% of
     * max HP). Sealed from the run when the fight starts, so losses from an
     * earlier fight on the same run are never charged again.
     */
    charged?: number;
};

export type BossHoldLink = {
    breakerItemId: string;
    name: string;
    thresholdPct?: number;
    proof?: BossHoldProof;
    runToken?: string;
    charged?: number;
};

function holdFromLink(link: BossHoldLink): SoloPveBossHold {
    return {
        breakerItemId: link.breakerItemId,
        name: link.name,
        broken: false,
        ...(link.thresholdPct !== undefined ? { thresholdPct: link.thresholdPct } : {}),
        ...(link.proof ? { proof: link.proof } : {}),
        ...(link.runToken ? { runToken: link.runToken } : {}),
        ...(link.charged !== undefined ? { charged: link.charged } : {}),
    };
}

function copyLink(link: BossHoldLink): BossHoldLink {
    const { breakerItemId, name, thresholdPct, proof, runToken, charged } = link;
    return {
        breakerItemId, name,
        ...(thresholdPct !== undefined ? { thresholdPct } : {}),
        ...(proof ? { proof } : {}),
        ...(runToken ? { runToken } : {}),
        ...(charged !== undefined ? { charged } : {}),
    };
}

/** Seal a Hold onto a fight as it starts, with any that rise after it. */
export function sealBossHold(session: SoloPveSession, hold: BossHoldLink, next: readonly BossHoldLink[] = []): void {
    session.bossHold = {
        ...holdFromLink(hold),
        ...(next.length ? { next: next.map(copyLink) } : {}),
    };
}

/** The lowest health the boss can be brought to while this Hold stands. */
export function bossHoldFloor(session: SoloPveSession): number {
    const hold = session.bossHold;
    if (!hold || hold.broken) return 0;
    if (hold.thresholdPct === undefined) return 1;
    const pct = Math.max(0, Math.min(100, hold.thresholdPct));
    return Math.max(1, Math.ceil(Math.max(1, session.enemy.maxHp) * pct / 100));
}

/** True while a proof Hold has been reached and the fight waits on its duel. */
export function bossHoldRaised(session: SoloPveSession): boolean {
    const hold = session.bossHold;
    return !!hold && !hold.broken && !!hold.proof && hold.raised === true;
}

/** The duel the fight waits on, or null when it waits on nothing. */
export function raisedBossHoldProof(session: SoloPveSession): { proof: BossHoldProof; runToken: string; name: string } | null {
    const hold = session.bossHold;
    if (!bossHoldRaised(session) || !hold?.proof || !hold.runToken) return null;
    return { proof: hold.proof, runToken: hold.runToken, name: hold.name };
}

/** True for the tool of the Hold that stands, or of any Hold still to rise. */
export function isBossHoldBreaker(session: SoloPveSession, itemId: string | undefined): boolean {
    const hold = session.bossHold;
    if (!hold || !itemId) return false;
    return hold.breakerItemId === itemId || !!hold.next?.some(link => link.breakerItemId === itemId);
}

/** True while the fight has a Hold the player has not broken yet. */
export function bossHoldStands(session: SoloPveSession): boolean {
    return !!session.bossHold && !session.bossHold.broken;
}

/**
 * Inside checkWinner: while the Hold stands, a killing blow leaves the boss on
 * 1 HP. A double knockout stays a draw, exactly as the boss-form guard rules.
 */
export function guardBossHoldLethal(session: SoloPveSession): void {
    const hold = session.bossHold;
    if (!hold || hold.broken || session.status !== 'active') return;
    if (session.enemy.unlimitedHealth) return;
    if (session.player.hp <= 0) return;
    if (hold.thresholdPct !== undefined) {
        // A threshold Hold: no blow takes the boss below its floor, and
        // reaching the floor raises it (once; the fight then waits).
        const floor = bossHoldFloor(session);
        if (session.enemy.hp > floor) return;
        if (session.enemy.hp < floor) session.enemy = { ...session.enemy, hp: floor };
        if (hold.proof && !hold.raised) {
            hold.raised = true;
            hold.heldRound = session.round;
            session.log.push(`The ${hold.name} rises around ${session.enemy.name}. The fight waits until the ${hold.proof === 'card' ? 'Card duel' : 'beast duel'} is won.`);
        }
        return;
    }
    if (session.enemy.hp > 0) return;
    session.enemy = { ...session.enemy, hp: 1 };
    if (hold.heldRound !== session.round) {
        hold.heldRound = session.round;
        session.log.push(`${session.enemy.name} will not fall while the ${hold.name} stands.`);
    }
}

/**
 * The run's duel for the standing proof Hold has been won: break it. The next
 * Hold rises un-raised, so the fight resumes at once and pauses again only
 * when the boss reaches that one's floor. Returns true when a Hold broke.
 */
export function breakBossHoldByProof(session: SoloPveSession, proof: BossHoldProof): boolean {
    const hold = session.bossHold;
    if (!hold || hold.broken || hold.proof !== proof || session.status !== 'active') return false;
    const [rising, ...rest] = hold.next ?? [];
    if (rising) {
        session.bossHold = { ...holdFromLink(rising), ...(rest.length ? { next: rest } : {}) };
        session.log.push(`The ${hold.name} breaks, and the fight goes on.`);
        return true;
    }
    hold.broken = true;
    delete hold.raised;
    session.log.push(`The ${hold.name} breaks.`);
    return true;
}

/**
 * The player used an item. If it is the tool this Hold answers to, the Hold
 * breaks now, before the item's own hit is resolved, so that hit can finish
 * the fight. Any other item, and anything the enemy uses, leaves it standing.
 *
 * When another Hold is waiting behind it, that one rises in the same moment,
 * so the hit that broke the first cannot end the fight. A later Hold's tool
 * does nothing to the one that stands: they are broken in order.
 */
export function breakBossHold(session: SoloPveSession, side: 'player' | 'enemy', itemId: string | undefined): boolean {
    const hold = session.bossHold;
    if (side !== 'player' || !hold || hold.broken || !itemId || itemId !== hold.breakerItemId) return false;
    const [rising, ...rest] = hold.next ?? [];
    if (rising) {
        session.bossHold = { ...holdFromLink(rising), ...(rest.length ? { next: rest } : {}) };
        session.log.push(`The ${hold.name} breaks. The ${rising.name} rises.`);
        return true;
    }
    hold.broken = true;
    session.log.push(`The ${hold.name} breaks.`);
    return true;
}
