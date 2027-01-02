import { displayPlayerName } from "../../../shared/player-name";
import { bountyPlacementFee } from "../../../shared/pvp-bounty-fee";
import { useEffect, useState } from "react";
import { GameArtIcon } from "./GameArtIcon";
import { gameToast } from "./GameToast";
import type { Character } from "../types/character";
import { fetchBountyBoard, hasPendingBountyPlacement, placeBounty, type BountyEntry } from "../lib/pvp-bounty";
import { bountyBackerLabel, formatBountyAge, formatBountyExpiry, formatReputationNumber, sortBountiesByAmount } from "../lib/reputation-profile";
import { rankFromLevel } from "../lib/stats";

/**
 * Self-contained PvP bounty board — view active contracts + stake ryo on a
 * player's head. Extracted so the Battle Arena hub can host it (the Hall of
 * Legends "Bounties" tab keeps its own richly-styled copy). Styled with the
 * generic arena-lobby classes (`summary-box` / `hint` / `menu` / `jutsu-list`)
 * so it looks at home wherever it's dropped, no screen-specific CSS required.
 *
 * The server is authoritative for the ryo escrow (see api/pvp/bounty.ts); this
 * only reflects the debit locally so the autosave converges.
 */
export function BountyBoardPanel({
    character,
    updateCharacter,
    playerRoster,
}: {
    character: Character;
    updateCharacter: (character: Character) => void;
    playerRoster: { name: string }[];
}) {
    const [bounties, setBounties] = useState<BountyEntry[] | null>(null);
    const [bountyTarget, setBountyTarget] = useState("");
    const [bountyAmount, setBountyAmount] = useState(5000);
    const bountyFee = bountyPlacementFee(bountyAmount);

    useEffect(() => {
        let alive = true;
        void fetchBountyBoard().then((list) => { if (alive) setBounties(list); });
        return () => { alive = false; };
    }, []);

    async function submitBounty() {
        const target = bountyTarget.trim();
        if (!target) return alert("Choose a player to put a bounty on.");
        if (target.toLowerCase() === character.name.toLowerCase()) return alert("You can't bounty yourself.");
        if (bountyAmount < 1000) return alert("Minimum bounty is 1,000 ryo.");
        // An unconfirmed earlier placement may already be charged; its retry
        // finishes it without charging again, so do not refuse it here. The
        // placer pays the stake plus the burned posting fee.
        if ((character.ryo ?? 0) - bountyFee < bountyAmount && !hasPendingBountyPlacement(character.name, target, bountyAmount)) {
            return alert(`You need ${(bountyAmount + bountyFee).toLocaleString()} ryo: the stake plus a ${bountyFee.toLocaleString()} ryo posting fee.`);
        }
        const res = await placeBounty(character.name, target, bountyAmount);
        if (!res.ok) return alert(res.error || "Could not place the bounty.");
        // Adopt the server-committed balance (escrow is server-authoritative) —
        // never client-math the debit. See api/pvp/bounty.ts (returns balances).
        updateCharacter({ ...character, ryo: res.balances?.ryo ?? character.ryo });
        if (res.bounties) setBounties(res.bounties);
        setBountyTarget("");
        gameToast(`Bounty placed: ${bountyAmount.toLocaleString()} ryo on ${displayPlayerName(target)}'s head.`);
    }

    const me = character.name.toLowerCase();
    const rank = rankFromLevel(character.level);
    const canPlaceBounty = rank === "Jonin" || rank === "Special Jonin"
        || (character.examsPassed ?? []).some((exam) => exam.toLowerCase() === "jonin");

    return (
        <section className="summary-box">
            <h3><GameArtIcon kind="ryo" size={19} /> Bounty Board</h3>
            <p className="hint">
                Stake ryo on a player's head; whoever beats them in a duel claims the pool.
                Your ryo: {(character.ryo ?? 0).toLocaleString()}.
            </p>

            {!canPlaceBounty && <p className="hint">Placing bounties unlocks at Jonin rank. You can still view the board.</p>}

            <label htmlFor="bounty-target">Target Player</label>
            <input id="bounty-target"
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

            <label htmlFor="bounty-ryo">Bounty (ryo)</label>
            <input id="bounty-ryo"
                type="number"
                min={1000}
                step={1000}
                value={bountyAmount}
                onChange={(e) => setBountyAmount(Math.max(0, Math.floor(Number(e.target.value) || 0)))}
            />
            <p className="hint">Posting fee: {bountyFee.toLocaleString()} ryo (15%, burned). The full stake goes on the head. If nobody claims it, the bounty comes down 14 days after it was first posted and every backer gets their stake back. The fee is not returned.</p>
            <div className="menu"><button onClick={() => void submitBounty()} disabled={!canPlaceBounty} title={!canPlaceBounty ? "Jonin rank is required to place a bounty." : undefined}>Place bounty</button></div>

            <p className="hint" style={{ marginTop: 10 }}>
                Active bounties. Defeat the target in a duel to claim the pool.
            </p>
            {bounties === null ? (
                <p className="hint">Loading bounties…</p>
            ) : bounties.length === 0 ? (
                <p className="hint">No active bounties are posted.</p>
            ) : (
                <div className="jutsu-list">
                    {sortBountiesByAmount(bounties).map((b, i) => {
                        const isMe = b.target.toLowerCase() === me;
                        const expiry = formatBountyExpiry(b.expiresAt);
                        return (
                            <div
                                className="summary-box"
                                key={b.target}
                                style={isMe ? { borderColor: "rgba(248,113,113,0.6)" } : undefined}
                            >
                                <strong>#{i + 1} {displayPlayerName(b.target)}{isMe ? " (you)" : ""}</strong>
                                <p className="hint">{bountyBackerLabel(b)} · updated {formatBountyAge(b.updatedAt)}{expiry ? ` · ${expiry}` : ""}</p>
                                <span>{formatReputationNumber(b.amount)} ryo</span>
                            </div>
                        );
                    })}
                </div>
            )}
        </section>
    );
}
