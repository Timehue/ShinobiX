import React from "react";

export type PvpBattleOutcome = "victory" | "defeat" | "draw" | "escaped" | "spectator" | "cancelled";
export type PvpSettlementState = "idle" | "claiming" | "failed" | "confirmed";

type Props = {
    outcome: PvpBattleOutcome;
    round: number;
    combatants: string;
    isSpectator: boolean;
    settlementState: PvpSettlementState;
    settlementNotice: string;
    impactLines: readonly string[];
    settlementError: string;
    onRetrySettlement: () => void;
    onViewBattleLog: () => void;
    returnLabel: string;
    onReturnToBattlefield: () => void;
    /** Why a fight with a Cinderhold shinobi paid nothing (the claim reply's `npcPay`). */
    npcPayReason?: string;
};

/** The one line that says why a win over a Cinderhold shinobi paid nothing. */
function npcPayNotice(reason: string | undefined): string {
    return reason === "npc-campaign" ? "Village war objective fights score for the war and pay no purse."
        : reason === "npc-repeat" || reason === "npc-daily-cap" ? "Only your first win against each Cinderhold shinobi pays each day, up to 5 a day."
            : reason === "npc-loss-repeat" || reason === "npc-loss-daily-cap" ? "Only your first loss to each Cinderhold shinobi pays each day, up to 5 a day."
                : "";
}

export function PvpBattleResultPanel(p: Props) {
    const result = React.useRef<HTMLDivElement>(null);
    React.useEffect(() => {
        // Returning and finishing players can tab straight to the result
        // actions. Leave an ongoing chat or another open panel in focus.
        if (document.activeElement === document.body) result.current?.focus({ preventScroll: true });
    }, []);
    const npcLine = npcPayNotice(p.npcPayReason);
    const cancelled = p.outcome === "cancelled";
    const title = cancelled ? "Duel Cancelled" : p.outcome === "victory" ? "Victory"
        : p.outcome === "defeat" ? "Defeat"
            : p.outcome === "draw" ? "Draw"
                : p.outcome === "escaped" ? "Escaped" : "Battle Over";
    const failed = p.settlementState === "failed";
    const confirmed = p.isSpectator || p.settlementState === "confirmed";
    // Failed claims have a durable receipt and pending-session recovery, so an
    // outage must not become another permanent PvP trap.
    const exitsEnabled = confirmed || failed;
    return (
        <div className={"battle-ended-overlay battle-ended-overlay--stage pvp-result-overlay pvp-result-" + p.outcome}
            ref={result} tabIndex={-1} role="dialog" aria-labelledby="pvp-battle-result-title">
            <article className="card battle-ended-card pvp-result-card">
                <header>
                    <small>{cancelled ? "Duel ended before combat" : `Duel complete · Round ${p.round}`}</small>
                    <h2 id="pvp-battle-result-title" className={p.outcome === "victory" ? "battle-result-win" : p.outcome === "defeat" ? "battle-result-loss" : ""}>{title}</h2>
                    <strong>{p.combatants}</strong>
                </header>

                {cancelled ? <p>No rewards or penalties.</p> : <section className="pvp-result-rewards" aria-label="Battle rewards">
                    <header><b>Battle Rewards</b>{!confirmed && <small>Awaiting confirmation</small>}</header>
                    <p>{p.isSpectator ? "Spectators receive no rewards."
                        : confirmed ? p.settlementNotice || npcLine || "No personal payout for this result."
                            : failed ? "Reward details will appear after your result is recorded."
                                : "Calculating official rewards…"}</p>
                    {confirmed && !p.isSpectator && p.settlementNotice && npcLine ? <p>{npcLine}</p> : null}
                </section>}

                {confirmed && !cancelled && !p.isSpectator && p.impactLines.length > 0 ? (
                    <section className="pvp-result-impact" aria-label="Battle impact">
                        <b>What changed</b>
                        {p.impactLines.map((line) => <p key={line}>{line}</p>)}
                    </section>
                ) : null}

                <div className={"pvp-result-settlement" + (failed ? " is-failed" : "")}
                    role={failed ? "alert" : "status"}>
                    <span>{confirmed ? cancelled ? "✓ Cancellation confirmed." : "✓ Result secured by the server."
                        : failed ? "! " + (p.settlementError || "Your result is not recorded yet. Press Retry.")
                            : cancelled ? "Confirming cancellation…" : "Securing the official result…"}</span>
                    {failed ? <button type="button" onClick={p.onRetrySettlement}>Retry</button> : null}
                </div>

                <div className="menu pvp-result-actions">
                    <button type="button" onClick={p.onReturnToBattlefield} disabled={!exitsEnabled}>{p.returnLabel}</button>
                    <button type="button" onClick={p.onViewBattleLog}>Battle log</button>
                </div>
            </article>
        </div>
    );
}
