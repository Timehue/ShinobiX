import type { GauntletRun } from "./pet-gauntlet";

export const gauntletDrawLabel = {
    shop: (round: number, rerolls: number) => `shop:${round}:${rerolls}`,
    relic: (round: number, rerolls: number) => `relic:${round}:${rerolls}`,
    enemy: (round: number) => `enemy:${round}`,
    fight: (round: number, hearts: number) => `fight:${round}:${hearts}`,
};

export function validGauntletDraw(value: unknown): value is number {
    return typeof value === "number" && Number.isSafeInteger(value) && value >= 0 && value <= 0xffffffff;
}

export function hasGauntletRound(draws: Record<string, number> | undefined, round: number, rerolls = 0): boolean {
    return validGauntletDraw(draws?.[gauntletDrawLabel.shop(round, rerolls)])
        && validGauntletDraw(draws?.[gauntletDrawLabel.relic(round, rerolls)])
        && validGauntletDraw(draws?.[gauntletDrawLabel.enemy(round)]);
}

/** Accept only the roll for this choice. A retry cannot change a previously revealed value. */
export function revealedGauntletRun(run: GauntletRun, kind: "reroll" | "fight", incoming: Record<string, number>): GauntletRun | null {
    for (const [label, value] of Object.entries(incoming)) {
        if (!validGauntletDraw(value) || (run.draws?.[label] !== undefined && run.draws[label] !== value)) return null;
    }
    const draws = { ...run.draws, ...incoming };
    const ready = kind === "reroll"
        ? hasGauntletRound(draws, run.round, run.rerolls + 1)
        : validGauntletDraw(draws[gauntletDrawLabel.fight(run.round, run.hearts)]);
    return ready ? { ...run, draws } : null;
}

/** A victory also opens the next shop. Keep the current move retryable if that part of the reply was lost. */
export function gauntletFightReady(run: GauntletRun, won: boolean): boolean {
    return typeof run.seed === "number" || !won || run.round >= run.maxRounds || hasGauntletRound(run.draws, run.round + 1);
}
