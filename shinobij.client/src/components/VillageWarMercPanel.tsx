import { useCallback, useEffect, useRef, useState } from "react";
import type { Character } from "../types/character";
import { visiblePoll } from "../lib/poll";
import { useSharedNow } from "../lib/use-shared-now";
import {
    deployMerc,
    hireMerc,
    listMercs,
    WarMapRequestError,
    type MercContextView,
    type MercLeaseView,
    type MercListView,
    type WrMercTierView,
} from "../lib/village-war-map";
import { busyLabel, treasuryAffordability, wrAffordability } from "../lib/village-war-map-ui";
import {
    MERC_RULES_LINES,
    confirmClosedHires,
    groupMercBands,
    mercAllowanceLine,
    mercBandLine,
    mercContextTime,
    mercContextTitle,
    mercHiredToast,
    mercTierCost,
    mercTierTreasuryRyo,
    mercTreasuryRuleLine,
    withMercRetry,
} from "../lib/village-war-merc-panel";
import { economyIntentSettled, pendingEconomyIntent, readPendingEconomyIntent } from "../lib/economy-request-intent";
import { mercPortrait } from "../lib/merc-ai";
import { artBackdropStyle } from "../lib/card-art-backdrop";
import "../styles/art-backdrop.css";
import { mercTierName } from "../lib/merc-roam-client";
import { gameToast } from "./GameToast";
import { GameArtIcon } from "./GameArtIcon";

// ─── War Map mercenaries (owner redesign 2026-10-08) ────────────────────────
// Moved out of screens/VillageWarMap.tsx. A band is hired FOR one war — the
// village's all-out village war (Kage seat 3 hires, each Elder seat 1) or a
// Combat sector war the village DEFENDS (3 hires per contest) — and fights only
// there. Everything shown comes from /api/village/war-merc `list`, including
// the price the server will actually charge and the hires left; the server
// re-checks every rule on hire and deploy.

const LIST_POLL_MS = 30_000;

type Props = { character: Character; onChanged?: () => unknown };

export function VillageWarMercPanel(props: Props) {
    return <VillageHires key={JSON.stringify([props.character.name, props.character.village])} {...props} />;
}

function VillageHires({ character, onChanged }: Props) {
    const village = (character.village ?? "").trim();
    const [data, setData] = useState<MercListView | null>(null);
    const [busy, setBusy] = useState("");
    const [error, setError] = useState("");
    const [targets, setTargets] = useState<Record<string, string>>({});
    const now = useSharedNow();

    const latest = useRef(0);
    const mounted = useRef(false);
    const [confirmed, setConfirmed] = useState(false);
    const load = useCallback(async () => {
        const sequence = ++latest.current;
        try {
            const result = await listMercs(character.name, village);
            if (!mounted.current || sequence !== latest.current) return;
            if (confirmClosedHires(result.closedHires, character.name, village)) {
                setConfirmed(true);
                setError("");
            }
            setData(result);
        } catch { /* mercs are best-effort (feature off / not a war village / not a member) */ }
    }, [character.name, village]);

    useEffect(() => {
        mounted.current = true;
        const stop = visiblePoll(load, LIST_POLL_MS, 0.1, { immediate: true });
        return () => { mounted.current = false; stop(); };
    }, [load]);

    const act = useCallback(async (label: string, fn: () => Promise<void>) => {
        setConfirmed(false);
        setBusy(label);
        setError("");
        try {
            await fn();
            if (mounted.current) await load();
            if (mounted.current) await onChanged?.();
        } catch (e) {
            if (!mounted.current) return;
            setError(String((e as Error).message || e));
            await load();
        } finally {
            setBusy("");
        }
    }, [load, onChanged]);

    if (!data) return null;
    const tiers = data.tiers ?? [];
    const contexts = data.contexts ?? [];
    const canHire = data.viewer?.canHire === true;
    // Only the seated Kage spends the treasury (an older server sends no flag: let it answer).
    const canSpendTreasury = data.viewer?.canSpendTreasury !== false;
    const pool = data.warResources ?? 0;
    const groups = groupMercBands(data.leases ?? [], contexts, now);
    const treasuryRule = mercTreasuryRuleLine(data.ryoPerWr);

    // The same band can be requested from Town Hall or the War Map. Its
    // receipt must remain reachable after reload, even on the last hire.
    const orderKey = (c: MercContextView, t: WrMercTierView) => [character.name.trim().toLowerCase(), village, c.key, t.id];
    const hire = (c: MercContextView, t: WrMercTierView) => act(`hire-${c.key}-${t.id}`, async () => {
        const key = orderKey(c, t);
        const intent = readPendingEconomyIntent("merc-hire", key) ?? (c.endsAt > Date.now() ? pendingEconomyIntent("merc-hire", key) : null);
        if (!intent) return;
        const context = c.kind === "sector" && c.contestId ? { kind: "sector" as const, contestId: c.contestId } : { kind: "village" as const };
        const quote = { key: c.key, cost: mercTierCost(t), treasuryRyo: mercTierTreasuryRyo(t, data.ryoPerWr) };
        try {
            const r = await withMercRetry(() => {
                if (!mounted.current) throw new Error("Hire interrupted");
                return hireMerc(character.name, village, t.id, context, intent.requestId, quote);
            });
            intent.complete();
            if (mounted.current) gameToast(mercHiredToast(mercTierName(t.id), mercContextTitle(c), r));
        } catch (error) {
            if (error instanceof WarMapRequestError && economyIntentSettled(error.status, error.data)) {
                intent.complete();
                throw error;
            }
            throw new Error("Hire unconfirmed. Check your bands or retry the same hire to avoid a second charge.", { cause: error });
        }
    });

    const deploy = (band: MercLeaseView) => act(`deploy-${band.id}`, async () => {
        if (band.expiresAt <= Date.now()) return;
        const target = (targets[band.id ?? ""] ?? "").trim();
        const r = await deployMerc(character.name, village, band.id ?? "", target);
        if (!mounted.current) return;
        const outcome = r.winner === "merc" ? "the band won" : r.winner === "player" ? `${target} cut the mercenary down` : "neither side fell";
        gameToast(`Sector ${band.sector ?? "?"}: ${outcome}. War score ${r.attackerPoints ?? "?"} : ${r.defenderPoints ?? "?"}, ${r.mercsRemaining ?? 0} merc(s) left.`);
    });

    return (
        <div className="card vwm-mercs">
            <h3>Mercenaries</h3>
            {confirmed && <p role="status">The war ended. Your previous mercenary hire was confirmed.</p>}
            {MERC_RULES_LINES.map((line) => <p key={line} className="hint">{line}</p>)}
            {treasuryRule && (
                <p className="hint">
                    {treasuryRule}
                    {data.treasuryRyo !== undefined ? ` The treasury holds ${data.treasuryRyo.toLocaleString()} ryo.` : ""}
                </p>
            )}
            {!canHire && (
                <p className="hint" style={{ color: "#e6c477" }}><GameArtIcon kind="crown" size={16} /> Only your seated Kage or a current Elder can hire and send mercenaries.</p>
            )}
            {contexts.length === 0 && (
                <p className="hint">No Combat sector defense to hire for right now. Bands become available when an enemy attacks one of your Combat sectors.</p>
            )}
            {(data.attacking ?? []).map((a) => (
                <p key={a.contestId} className="hint">Your village is attacking Sector {a.sector}. Only {a.enemy}, the defender, can field mercenaries there.</p>
            ))}
            {contexts.map((c) => (
                <div key={c.key} className="vwm-merc-context">
                    <h4>{mercContextTitle(c)} · {mercContextTime(c, now)}</h4>
                    <p className="hint">{mercAllowanceLine(c, canHire)}</p>
                    <div className="vwm-merc-tiers">
                        {(c.tiers ?? tiers).map((t) => {
                            const id = `hire-${c.key}-${t.id}`;
                            const portrait = mercPortrait(t.id);
                            const retry = !!readPendingEconomyIntent("merc-hire", orderKey(c, t));
                            const afford = wrAffordability(mercTierCost(t), pool, { verb: "Hire" });
                            // The treasury share sits beside the WR check (2026-10 rebalance).
                            const tierRyo = mercTierTreasuryRyo(t, data.ryoPerWr);
                            const treasury = treasuryAffordability(tierRyo, data.treasuryRyo, "ryo");
                            const kageOnly = tierRyo > 0 && !canSpendTreasury;
                            const outOfHires = canHire && c.callerHiresLeft <= 0;
                            return (
                                <div key={t.id} className="vwm-merc-tier">
                                    {portrait && <span className="vwm-merc-portrait-frame art-backdrop" style={artBackdropStyle(portrait)}><img className="vwm-merc-portrait" src={portrait} alt={t.id} /></span>}
                                    <div className="vwm-merc-name">{mercTierName(t.id)} · L{t.level}</div>
                                    <button
                                        disabled={!!busy || (!retry && (c.endsAt <= now || !canHire || outOfHires || !afford.affordable || !treasury.affordable || kageOnly))}
                                        title={retry ? "Check or retry this hire with its original order number" : !canHire ? "Only the seated Kage or a current Elder can hire mercenaries" : kageOnly ? "Only the seated Kage can spend the treasury" : undefined}
                                        onClick={() => void hire(c, t)}
                                    >
                                        {busyLabel(busy, id, "Hiring…", retry ? `Retry hire · ${mercTierCost(t).toLocaleString()} WR` : c.endsAt <= now ? "War ended" : outOfHires ? "No hires left" : !treasury.affordable && afford.affordable ? treasury.label : afford.label)}
                                    </button>
                                    {tierRyo > 0 ? <div className="vwm-merc-band">+ {tierRyo.toLocaleString()} treasury ryo{kageOnly ? " · Kage only" : ""}</div> : null}
                                    {t.band ? <div className="vwm-merc-band">{t.band} mercs · up to 2 days</div> : null}
                                </div>
                            );
                        })}
                    </div>
                </div>
            ))}
            {groups.length > 0 && (
                <div className="vwm-merc-bands">
                    <h4>Your bands</h4>
                    {groups.map((g) => (
                        <div key={g.key} className="vwm-contest-row">
                            <b>{g.title}</b>
                            {g.bands.map((band) => (
                                <div key={band.id ?? `${band.tierId}:${band.player}`}>
                                    <span className="vwm-merc-band">{mercBandLine(band, mercTierName(band.tierId), now)}</span>
                                    {band.deployable && band.id && (
                                        <div className="vwm-merc-deploy">
                                            <input
                                                placeholder="attacking player"
                                                aria-label={`Send a ${mercTierName(band.tierId)} at`}
                                                value={targets[band.id] ?? ""}
                                                disabled={!!busy}
                                                onChange={(e) => setTargets((s) => ({ ...s, [band.id as string]: e.target.value }))}
                                            />
                                            <button
                                                disabled={!!busy || !(targets[band.id] ?? "").trim()}
                                                onClick={() => void deploy(band)}
                                            >{busyLabel(busy, `deploy-${band.id}`, "Deploying…", "Send a merc")}</button>
                                        </div>
                                    )}
                                </div>
                            ))}
                        </div>
                    ))}
                </div>
            )}
            {error && (
                <p className="vwm-error" role="alert">
                    <span>{error}</span>
                    <button type="button" className="vwm-error-dismiss" onClick={() => setError("")} aria-label="Dismiss this message">Dismiss</button>
                </p>
            )}
        </div>
    );
}
