import { displayPlayerName } from "../../../shared/player-name";
import { BOUNTY_MAX_PLACE, BOUNTY_MIN_PLACE, bountyPlacementFee } from "../../../shared/pvp-bounty-fee";
import { serverNow } from "../lib/server-clock";
import { usePublicBounties } from "../lib/use-public-bounties";
import { useLayoutEffect, useRef, useState } from "react";
import { GameArtIcon } from "./GameArtIcon";
import { gameToast } from "./GameToast";
import type { BeginWalletReceipt, Character } from "../types/character";
import { hasPendingBountyPlacement, pendingBountyPlacements, placeBounty } from "../lib/pvp-bounty";
import { bountyBackerLabel, formatBountyAge, formatBountyExpiry, formatReputationNumber, sortBountiesByAmount } from "../lib/reputation-profile";
import { rankFromLevel } from "../lib/stats";

/** The server confirms escrow and the resulting wallet together. */
export function BountyBoardPanel({
    character,
    beginWalletReceipt,
    playerRoster,
}: {
    character: Character;
    beginWalletReceipt: BeginWalletReceipt;
    playerRoster: { name: string }[];
}) {
    const { bounties, setBounties, retry } = usePublicBounties();
    const [orders, setOrders] = useState(() => pendingBountyPlacements(character.name));
    const inFlight = useRef(false);
    const [bountyTarget, setBountyTarget] = useState("");
    const [bountyAmount, setBountyAmount] = useState(5000);
    const [posting, setPosting] = useState(false);
    const mounted = useRef(false);
    const bountyFee = bountyPlacementFee(bountyAmount);

    useLayoutEffect(() => {
        mounted.current = true;
        return () => { mounted.current = false; };
    }, []);

    async function submitBounty() {
        if (inFlight.current) return;
        const target = bountyTarget.trim();
        if (!target) return alert("Choose a player to put a bounty on.");
        if (target.toLowerCase() === character.name.toLowerCase()) return alert("You can't bounty yourself.");
        if (!Number.isSafeInteger(bountyAmount) || bountyAmount < BOUNTY_MIN_PLACE || bountyAmount > BOUNTY_MAX_PLACE) {
            return alert(`Choose a stake from ${BOUNTY_MIN_PLACE.toLocaleString()} to ${BOUNTY_MAX_PLACE.toLocaleString()} ryo.`);
        }
        // An unconfirmed earlier placement may already be charged; its retry
        // finishes it without charging again, so do not refuse it here. The
        // placer pays the stake plus the burned posting fee.
        if ((character.ryo ?? 0) - bountyFee < bountyAmount && !hasPendingBountyPlacement(character.name, target, bountyAmount)) {
            return alert(`You need ${(bountyAmount + bountyFee).toLocaleString()} ryo: the stake plus a ${bountyFee.toLocaleString()} ryo posting fee.`);
        }
        const commitWallet = beginWalletReceipt(character.name);
        inFlight.current = true;
        setPosting(true);
        const res = await placeBounty(character.name, target, bountyAmount);
        inFlight.current = false;
        const current = res.ok && commitWallet(res.balances, res._saveVersion);
        if (!mounted.current) return;
        setPosting(false);
        setOrders(pendingBountyPlacements(character.name));
        if (!res.ok) return alert(res.error);
        setBounties(res.bounties);
        setBountyTarget("");
        if (!current) return alert("Your stake was recorded. Refresh to check your current balance.");
        gameToast(`Bounty of ${bountyAmount.toLocaleString()} ryo confirmed for ${displayPlayerName(target)}.`);
    }

    const me = character.name.toLowerCase();
    const now = serverNow();
    const rank = rankFromLevel(character.level);
    const canPlaceBounty = rank === "Jonin" || rank === "Special Jonin"
        || (character.examsPassed ?? []).some((exam) => exam.toLowerCase() === "jonin");

    return (
        <section className="summary-box">
            <h3><GameArtIcon kind="ryo" size={19} /> Bounty Board</h3>
            <p className="hint">
                Stake ryo on a player. Whoever defeats them in a duel claims the pool.
                Your ryo: {(character.ryo ?? 0).toLocaleString()}.
            </p>

            {!canPlaceBounty && <p className="hint">Placing bounties unlocks at Jonin rank. You can still view the board.</p>}

            {orders.length > 0 && <div className="summary-box">
                <strong>Unconfirmed stakes</strong>
                <p className="hint">Select a stake to restore the details. Posting the same stake again uses its original request.</p>
                <div className="menu">{orders.map(order => <button key={order.requestId} disabled={posting} onClick={() => {
                    setBountyTarget(order.target);
                    setBountyAmount(order.stake);
                }}>Restore {order.stake.toLocaleString()} ryo on {displayPlayerName(order.target)}</button>)}</div>
            </div>}

            <label htmlFor="arena-bounty-target">Target player</label>
            <input
                id="arena-bounty-target"
                disabled={!canPlaceBounty || posting}
                list="arena-bounty-target-options"
                value={bountyTarget}
                onChange={(e) => setBountyTarget(e.target.value)}
                placeholder="Player name"
            />
            <datalist id="arena-bounty-target-options">
                {playerRoster
                    .filter((p) => p.name.toLowerCase() !== me)
                    .map((p) => <option key={p.name} value={p.name} />)}
            </datalist>

            <label htmlFor="arena-bounty-amount">Bounty (ryo)</label>
            <input
                id="arena-bounty-amount"
                disabled={!canPlaceBounty || posting}
                type="number"
                min={BOUNTY_MIN_PLACE}
                max={BOUNTY_MAX_PLACE}
                step={1}
                value={bountyAmount}
                onChange={(e) => setBountyAmount(Math.max(0, Math.floor(Number(e.target.value) || 0)))}
            />
            <p className="hint">Total cost {(bountyAmount + bountyFee).toLocaleString()} ryo, including a 15% posting fee of {bountyFee.toLocaleString()} ryo. The full stake goes on the head. If nobody claims it, the bounty comes down 14 days after it was first posted and every backer gets their stake back. The fee is not returned.</p>
            <div className="menu"><button onClick={() => void submitBounty()} disabled={!canPlaceBounty || posting} title={!canPlaceBounty ? "Jonin rank is required to place a bounty." : undefined}>{posting ? "Posting…" : "Place bounty"}</button></div>

            <p className="hint" style={{ marginTop: 10 }}>
                Active bounties. Defeat the target in a duel to claim the pool.
            </p>
            {bounties === null ? (
                <p className="hint">Loading bounties…</p>
            ) : bounties === "error" ? (
                <div className="menu"><span role="status">Couldn’t load the board.</span>
                    <button onClick={retry}>Retry board</button>
                </div>
            ) : bounties.length === 0 ? (
                <p className="hint">No active bounties are posted.</p>
            ) : (
                <div className="jutsu-list">
                    {sortBountiesByAmount(bounties).map((b, i) => {
                        const isMe = b.target.toLowerCase() === me;
                        const expiry = formatBountyExpiry(b.expiresAt, now);
                        return (
                            <div
                                className="summary-box"
                                key={b.target}
                                style={isMe ? { borderColor: "rgba(248,113,113,0.6)" } : undefined}
                            >
                                <strong>#{i + 1} {displayPlayerName(b.target)}{isMe ? " (you)" : ""}</strong>
                                <p className="hint">{bountyBackerLabel(b)} · updated {formatBountyAge(b.updatedAt, now)}{expiry ? ` · ${expiry}` : ""}</p>
                                <span>{formatReputationNumber(b.amount)} ryo</span>
                            </div>
                        );
                    })}
                </div>
            )}
        </section>
    );
}
