import { displayPlayerName } from "../../../shared/player-name";
import { useCallback, useEffect, useRef, useState } from "react";
import { serverNow } from "../lib/server-clock";
import { visiblePoll } from "../lib/poll";
import { playerSlug } from "../lib/utils";
import {
    changeClanEscort, hasPendingSealDistribution, hasPendingSealDonation, postSealDistribution, postSealDonation,
    readClanEscorts, readSealPool, type SealPoolView,
} from "../lib/clan-seal-pool-api";
import { GameArtIcon } from "../components/GameArtIcon";
import type { BeginWalletReceipt, Character } from "../types/character";

export function ClanSealPool({
    character,
    beginWalletReceipt,
}: {
    character: Character;
    beginWalletReceipt: BeginWalletReceipt;
}) {
    const [pool, setPool] = useState<SealPoolView | null>();
    // Names the pool action in flight, so only its own button shows a busy verb.
    const [busy, setBusy] = useState<"" | "donate" | "give">("");
    const busyRef = useRef(false);
    const [msg, setMsg] = useState<string | null>(null);
    const [donateField, setDonateField] = useState("10");
    const donateAmount = Number(donateField);
    const [distributeField, setDistributeField] = useState("10");
    const distributeAmount = Number(distributeField);
    const [recipient, setRecipient] = useState("");
    const [escorters, setEscorters] = useState<string[] | null>();
    const [escortBusy, setEscortBusy] = useState(false);
    const escortBusyRef = useRef(false);

    const isVanguard = character.profession === "vanguard";
    const isPetTamer = character.profession === "petTamer";
    const isLeader = !!character.clanFounder;
    // Daily-cumulative cap: 50% of (balance + already-donated-today). Resets
    // at UTC midnight. Lazy reset — if dailyDonationDate isn't today, count is 0.
    const todayUtc = new Date(serverNow()).toISOString().slice(0, 10);
    const donatedToday = character.dailyDonationDate === todayUtc ? (character.dailyDonatedSeals ?? 0) : 0;
    const dailyCap = Math.floor(((character.honorSeals ?? 0) + donatedToday) * 0.5);
    const remainingToday = Math.max(0, dailyCap - donatedToday);
    const iAmEscorting = !!escorters?.some(n => playerSlug(n) === playerSlug(character.name));
    // An unconfirmed identical request may already have moved Seals; pressing
    // again finishes it without moving them twice (lib/clan-seal-pool-api), so
    // the local balance checks must not block that retry.
    const donationPending = hasPendingSealDonation(character.name, character.clan ?? "", donateAmount);
    const distributionPending = hasPendingSealDistribution(character.name, character.clan ?? "", recipient, distributeAmount);

    const reads = useRef({ pool: 0, escort: 0 });
    const fetchPool = useCallback(async () => {
        if (!character.clan) return;
        const request = ++reads.current.pool;
        const next = await readSealPool(character.clan);
        if (request === reads.current.pool) setPool(next);
    }, [character.clan]);

    const fetchEscorters = useCallback(async () => {
        if (!character.clan) return;
        const request = ++reads.current.escort;
        const next = await readClanEscorts(character.clan);
        if (request === reads.current.escort) setEscorters(next);
    }, [character.clan]);

    useEffect(() => {
        const active = reads.current;
        const stop = visiblePoll(() => Promise.all([fetchPool(), fetchEscorters()]), 30_000, 0.1, { immediate: true });
        return () => { ++active.pool; ++active.escort; stop(); };
    }, [fetchPool, fetchEscorters]);

    async function toggleEscortOffer() {
        if (escortBusyRef.current || !isPetTamer || !escorters || !character.clan) return;
        escortBusyRef.current = true;
        setEscortBusy(true); setMsg(null);
        try {
            const confirmed = await changeClanEscort(character.name, character.clan, iAmEscorting);
            if (!confirmed.ok) setMsg(`Error: ${confirmed.error ?? "The escort change was not confirmed. Check the refreshed list."}`);
            else setMsg(iAmEscorting ? 'Success: Escort offer canceled' : 'Success: Escort offer active for 1 hour');
        } catch { setMsg("Error: Escort change unconfirmed. Check the refreshed list before trying again."); }
        finally { await fetchEscorters(); escortBusyRef.current = false; setEscortBusy(false); }
    }

    const canDonate = Number.isSafeInteger(donateAmount) && donateAmount >= 1 && donateAmount <= 200
        && (donationPending || donateAmount <= remainingToday);
    const canGive = Number.isSafeInteger(distributeAmount) && distributeAmount >= 1 && distributeAmount <= 500
        && (distributionPending || distributeAmount <= (pool?.balance ?? 0)) && !!playerSlug(recipient);

    async function donate() {
        if (busyRef.current || !isVanguard || !canDonate) return;
        busyRef.current = true;
        setBusy("donate"); setMsg(null);
        try {
            const commitWallet = beginWalletReceipt(character.name);
            const { ok, data } = await postSealDonation(character.name, character.clan ?? "", donateAmount);
            if (!ok) {
                setMsg(`Error: ${data.error ?? 'The Seal Pool refused that. Refresh the pool and try again.'}`);
            } else {
                commitWallet({
                    honorSeals: data.honorSealsRemaining,
                    dailyDonatedSeals: data.dailyDonatedToday,
                    dailyDonationDate: data.dailyDonationDate,
                }, data._saveVersion);
                setMsg(`Success: Donated ${data.donated} Seals`);
                void fetchPool();
            }
        } catch { setMsg('Error: Donation unconfirmed. Refresh before retrying.'); }
        finally { busyRef.current = false; setBusy(""); }
    }

    async function distribute() {
        if (busyRef.current || !isLeader || !canGive) return;
        busyRef.current = true;
        setBusy("give"); setMsg(null);
        try {
            const { ok, data } = await postSealDistribution(character.name, character.clan ?? "", recipient.trim(), distributeAmount);
            if (!ok) {
                setMsg(`Error: ${data.error ?? 'The Seal Pool refused that. Refresh the pool and try again.'}`);
            } else {
                setMsg(`Success: Gave ${data.distributed} Seals to ${displayPlayerName(data.recipient)}`);
                setRecipient("");
                void fetchPool();
            }
        } catch { setMsg('Error: Distribution unconfirmed. Refresh before retrying.'); }
        finally { busyRef.current = false; setBusy(""); }
    }

    if (!character.clan) return null;

    return (
        <div className="summary-box" style={{ background: "var(--sj-surface-high)", border: "1px solid rgba(230, 196, 119, 0.45)", marginTop: "0.75rem" }}>
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: 8 }}>
                <strong style={{ display: "inline-flex", alignItems: "center", gap: 5, color: "var(--gold)" }}><GameArtIcon kind="crown" size={20} /> Clan Honor Seal Pool</strong>
                <span style={{ color: "var(--gold)", fontWeight: 600 }}>
                    {pool?.balance.toLocaleString() ?? "—"} Seals
                </span>
            </div>
            {(pool === null || (escorters === null && isPetTamer)) && (
                <p role="status" className="hint">
                    {pool === null && "Seal Pool balance unavailable. "}
                    <button type="button" onClick={() => { void fetchPool(); void fetchEscorters(); }}>Retry</button>
                </p>
            )}
            <p className="hint" style={{ margin: "6px 0 8px", fontSize: "0.78rem" }}>
                Vanguards may donate 1–200 whole Seals at once. The daily limit is half the sum of your current balance and today’s donations, rounded down. The clan founder distributes the pool to clan-mates,
                who can spend Seals on jutsu Seal training and timer speedups.
            </p>

            {isVanguard && (
                <div style={{ display: "flex", gap: 8, alignItems: "center", flexWrap: "wrap", marginBottom: 8 }}>
                    <span className="hint">Donate</span>
                    <input
                        aria-label="Honor Seals to donate"
                        type="number"
                        min={1}
                        max={200}
                        value={donateField}
                        onChange={(e) => setDonateField(e.target.value)}
                        style={{ flex: "0 1 100px", minWidth: 70, maxWidth: 120 }}
                    />
                    <button
                        onClick={() => void donate()}
                        disabled={busy !== "" || !canDonate}
                        style={{ background: "var(--sj-surface-high)", borderColor: "var(--gold)" }}
                    >
                        {busy === "donate" ? "Donating…" : donateField ? `Donate ${donateAmount} Seals` : "Donate"}
                    </button>
                    <span className="hint" style={{ fontSize: "0.75rem" }}>
                        Today: {donatedToday}/{dailyCap} (resets midnight UTC) · {remainingToday} left
                    </span>
                </div>
            )}
            {!isVanguard && (
                <p className="hint" style={{ margin: "0 0 8px", fontSize: "0.78rem", color: "var(--text-dim)" }}>
                    Only Vanguards can donate to the pool.
                </p>
            )}

            {isLeader && (
                <div style={{ display: "flex", gap: 8, alignItems: "center", flexWrap: "wrap", marginBottom: 8 }}>
                    <span className="hint">Distribute 1–500 whole Seals</span>
                    <input
                        aria-label="Honor Seals to distribute"
                        type="number"
                        min={1}
                        max={500}
                        value={distributeField}
                        onChange={(e) => setDistributeField(e.target.value)}
                        style={{ flex: "0 1 100px", minWidth: 70, maxWidth: 120 }}
                    />
                    <span className="hint">to</span>
                    <input
                        aria-label="Clan member receiving seals"
                        type="text"
                        placeholder="Clan-mate name"
                        value={recipient}
                        onChange={(e) => setRecipient(e.target.value)}
                        style={{ flex: "1 1 160px", minWidth: 140 }}
                    />
                    <button
                        onClick={() => void distribute()}
                        disabled={busy !== "" || !canGive}
                        style={{ background: "var(--sj-surface-high)", borderColor: "var(--gold)" }}
                    >
                        {busy === "give" ? "Giving…" : "Give"}
                    </button>
                </div>
            )}

            {(isPetTamer || isVanguard || !!escorters?.length) && (
                <div style={{ marginTop: 10, paddingTop: 10, borderTop: "1px solid rgba(132,204,22,0.25)" }}>
                    <strong style={{ display: "inline-flex", alignItems: "center", gap: 5, color: "#98b892" }}><GameArtIcon kind="petTamer" size={20} /> Pet Escort</strong>
                    <p className="hint" style={{ margin: "4px 0 8px", fontSize: "0.78rem" }}>
                        Pet Tamers can offer escort to their clan. Vanguard clan-mates raiding with an
                        active pet get +5% Honor Seals, and the offering Pet Tamer earns +20% Tamer XP
                        on their next expedition.
                    </p>
                    {escorters?.length ? (
                        <p className="hint" style={{ margin: "0 0 6px", fontSize: "0.78rem" }}>
                            Active escorts: <strong style={{ color: "#98b892" }}>{escorters.join(", ")}</strong>
                        </p>
                    ) : (
                        <p className="hint" style={{ margin: "0 0 6px", fontSize: "0.78rem", color: "var(--text-dim)" }}>
                            {escorters ? "No active escort offers in your clan." : escorters === null ? "Escort list unavailable." : "Checking escorts…"}
                        </p>
                    )}
                    {isPetTamer && (
                        <button
                            onClick={() => void toggleEscortOffer()}
                            disabled={escortBusy || !escorters}
                            style={{ background: "#374835", borderColor: "#98b892" }}
                        >
                            {escortBusy ? (iAmEscorting ? "Cancelling…" : "Offering…") : iAmEscorting ? "Cancel escort offer" : "Offer escort (1h)"}
                        </button>
                    )}
                    {character.petEscortBonusReady && (
                        <p className="hint" style={{ margin: "6px 0 0", fontSize: "0.78rem", color: "#98b892" }}>
                            <GameArtIcon kind="vanguard" size={17} /> +20% Tamer XP ready for your next expedition.
                        </p>
                    )}
                </div>
            )}

            {msg && <p role="status" className="hint" style={{ display: "flex", alignItems: "center", gap: 5, margin: "8px 0 6px", color: msg.startsWith("Success:") ? "var(--gold)" : "var(--red-400)" }}><GameArtIcon kind={msg.startsWith("Success:") ? "crown" : "warning"} size={16} /> {msg.replace(/^(Success|Error):\s*/, "")}</p>}

            {pool && pool.log.length > 0 && (
                <details>
                    <summary className="hint" style={{ cursor: "pointer", fontSize: "0.78rem" }}>Recent activity ({pool.log.length})</summary>
                    <div style={{ marginTop: 6, fontSize: "0.75rem", maxHeight: 180, overflowY: "auto" }}>
                        {pool.log.map((e, i) => (
                            <div key={i} style={{ padding: "3px 0", borderBottom: "1px solid rgba(148,163,184,0.15)" }}>
                                {e.kind === "war-refund" ? `War declaration refunded · ${e.amount} Seals returned to the pool`
                                    : e.kind === "war-declare" ? `${displayPlayerName(e.by)} funded a war against ${e.to ?? 'a rival'}` : e.kind === "donate"
                                    ? <><GameArtIcon kind="crown" size={15} /> {displayPlayerName(e.by)} donated <strong>{e.amount}</strong> Seals</>
                                    : e.kind === "distribute-refund"
                                        ? <><GameArtIcon kind="warning" size={15} /> <strong>{e.amount}</strong> Seals returned to the pool ({displayPlayerName(e.to)} could not be credited)</>
                                        : <><GameArtIcon kind="crown" size={15} /> {displayPlayerName(e.by)} gave <strong>{e.amount}</strong> Seals to {displayPlayerName(e.to)}</>}
                                <span className="hint" style={{ marginLeft: 6, fontSize: "0.72rem" }}>
                                    {new Date(e.at).toLocaleString()}
                                </span>
                            </div>
                        ))}
                    </div>
                </details>
            )}
        </div>
    );
}
