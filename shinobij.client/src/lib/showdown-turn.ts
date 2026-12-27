/*
 * Who the command deck may ask for an order.
 *
 * Extracted from PetShowdownBattle so it can be tested: living inline, its
 * empty-result case produced an unrecoverable soft-lock (blank command bar, no
 * way to advance the round, Forfeit the only remaining control) and no test
 * could see it, because the filter was a local const in a 2,300-line component.
 */
import type { ShowdownPetView } from "../../../shared/pet-showdown-contract";

/** The pets the deck should prompt this round.
 *
 *  A pet that will lose its next action is not asked for one — it used to get
 *  the full deck for a command the engine discards before ever reading it. A
 *  STUNNED pet is still prompted, because it may still rotate out; an
 *  overdraft-WINDED pet may not rotate away, so it is skipped entirely.
 *
 *  This can legitimately return EMPTY — every living pet winded, or stunned
 *  with no bench — and callers MUST handle that by resolving the round rather
 *  than waiting for an order that can never be given. */
export function promptablePets(
    living: readonly ShowdownPetView[],
    livingBenchCount: number,
): ShowdownPetView[] {
    return living.filter(
        (p) => !p.skipsNextAction || (p.canSwitchOut && livingBenchCount > 0),
    );
}

/** Whether one fielded pet can be given an order. The server keeps its own copy
 *  of this rule, so both sides test against this table. */
export const PROMPT_CASES: readonly {
    name: string; skipsNextAction: boolean; canSwitchOut: boolean; livingBench: number; promptable: boolean;
}[] = [
    { name: "ready, alone", skipsNextAction: false, canSwitchOut: true, livingBench: 0, promptable: true },
    { name: "ready, with a reserve", skipsNextAction: false, canSwitchOut: true, livingBench: 1, promptable: true },
    { name: "trapped but able to act", skipsNextAction: false, canSwitchOut: false, livingBench: 1, promptable: true },
    { name: "stunned, with a reserve", skipsNextAction: true, canSwitchOut: true, livingBench: 1, promptable: true },
    { name: "stunned, alone", skipsNextAction: true, canSwitchOut: true, livingBench: 0, promptable: false },
    { name: "winded or trapped, with a reserve", skipsNextAction: true, canSwitchOut: false, livingBench: 1, promptable: false },
    { name: "winded, alone", skipsNextAction: true, canSwitchOut: false, livingBench: 0, promptable: false },
];

/** The fallen companion whose place is still empty. One that has already been
 *  replaced is both `ko` and `benched`, so it is never named again. */
export function companionToReplace(player: readonly ShowdownPetView[]): ShowdownPetView | undefined {
    return player.find((p) => p.ko && !p.benched);
}

/** The companions a party recap should list: everyone who stood on the field,
 *  the replaced ones included, but not a reserve that was never needed.
 *  `fought` starts again when a fight is reopened, so wounds count as well. */
export function companionsWhoFought(
    player: readonly ShowdownPetView[],
    fought: ReadonlySet<string>,
): ShowdownPetView[] {
    return player.filter((p) => !p.benched || p.ko || p.hp < p.maxHp || fought.has(p.id));
}

/** How long an entrance card stays up on its own: long enough to read the line. */
export function entranceHoldMs(line = ""): number {
    return Math.min(16_000, Math.max(3200, 1400 + 45 * line.length));
}
