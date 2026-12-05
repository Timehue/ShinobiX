import { gameToast } from "../components/GameToast";

/*
 * The reward line for clan objectives (docs/clan-objectives-plan.md): when an
 * activity adds to the clan's objective, its reply carries `clanObjectiveCredit`,
 * and one gold toast names the bars it filled, wherever the player is:
 *
 *     CLAN FESTIVAL
 *     +6 Ingredients · +6 Keep the peace
 *
 * Read from every API reply by the fetch interceptor (authFetch.ts), so no
 * activity screen needs its own code. A replayed request carries no credit, so
 * a retry never repeats the line.
 */
type Credit = { objectiveName?: unknown; bars?: Array<{ label?: unknown; added?: unknown }> };

export function clanObjectiveCreditLine(credit: unknown): string {
    const c = credit as Credit | null;
    const bars = (Array.isArray(c?.bars) ? c!.bars : [])
        .filter((bar) => Number(bar?.added) > 0 && typeof bar?.label === "string")
        .map((bar) => `+${Math.floor(Number(bar.added))} ${bar.label as string}`);
    if (!bars.length || typeof c?.objectiveName !== "string") return "";
    return `${c.objectiveName}\n${bars.join(" · ")}`;
}

export function showClanObjectiveCredit(reply: unknown): void {
    const line = clanObjectiveCreditLine((reply as { clanObjectiveCredit?: unknown } | null)?.clanObjectiveCredit);
    if (line) gameToast(line, { kind: "objective" });
}
