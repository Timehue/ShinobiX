/*
 * SectorTraces — the "world remembers you" layer of a wild sector:
 *
 *   • <SectorTraceMarkers>  — small wooden trail-sign markers pinned to the tiles
 *     players left notes on (tap to read), drawn over the board like wanderers.
 *   • <SectorShrineStandee> — the sector's shrine as a 2.5D standee on the board
 *     (shrine sectors only, shared/shrines.ts), glowing brighter with its tier.
 *   • <SectorTracesCard>    — command-panel card: today's footfall, sign count,
 *     shrine tier + weekly top offerer at a glance.
 *   • <SectorTracesModal>   — portaled reader: browse/spark signs, leave your own,
 *     and make shrine offerings (a pure ryo sink for prestige).
 *
 * All data is server-authoritative (api/sector/traces + trail-sign + shrine-offer);
 * this file only renders and calls. Feature-gated by sectorTraces.v1 (default ON).
 */
import { useEffect, useMemo, useRef, useState } from "react";
import type { BeginWalletReceipt } from "../types/character";
import { createPortal } from "react-dom";
import { nearestWalkableTile } from "../../../shared/sector-walk-mask";
import { useSectorObstacles } from "../lib/sector-obstacles";
import { GameArtIcon } from "./GameArtIcon";
import { gameConfirm } from "./GameAlert";
import { SHRINE_MAX_OFFERING, SHRINE_MIN_OFFERING, SHRINE_TIERS, shrineForSector, type ShrineDef } from "../../../shared/shrines";
import { parseScars, pruneScars, scarAgeLabel, scarLine } from "../../../shared/sector-scars";
import {
    hasPendingShrineOffering,
    leaveTrailSign,
    offerAtShrine,
    sparkTrailSign,
    type SectorTracesView,
    type TraceChange,
    type TrailSignView,
} from "../lib/sector-traces";

const GRID = 12;
const SIGN_TEXT_MAX = 120;
const OFFER_PRESETS = [100, 1_000, 10_000] as const;

function timeAgo(at: number, now = Date.now()): string {
    const mins = Math.max(0, Math.floor((now - at) / 60_000));
    if (mins < 1) return "just now";
    if (mins < 60) return `${mins}m ago`;
    const hours = Math.floor(mins / 60);
    if (hours < 24) return `${hours}h ago`;
    return `${Math.floor(hours / 24)}d ago`;
}

function tierName(tier: number): string {
    return SHRINE_TIERS[Math.max(0, Math.min(SHRINE_TIERS.length - 1, tier))].name;
}

/* ————— board markers ————— */

export function SectorTraceMarkers({ signs, onOpen, sector }: {
    signs: TrailSignView[];
    sector?: number;
    onOpen: (signId: string) => void;
}) {
    const obstacles = useSectorObstacles();
    // Preserve stored sign coordinates; group their safe visual locations.
    const byTile = useMemo(() => {
        const map = new Map<number, TrailSignView[]>();
        for (const sign of signs) {
            const tile = sector === undefined ? sign.tile : nearestWalkableTile(sector, sign.tile, obstacles);
            map.set(tile, [...(map.get(tile) ?? []), sign]);
        }
        return [...map.entries()];
    }, [signs, sector, obstacles]);
    if (byTile.length === 0) return null;

    return (
        <div className="sector-trace-overlay" aria-hidden={false}>
            {byTile.map(([tile, tileSigns]) => {
                const col = tile % GRID;
                const row = Math.floor(tile / GRID);
                const left = ((col + 0.5) / GRID) * 100;
                const top = ((row + 0.5) / GRID) * 100;
                const newest = tileSigns[tileSigns.length - 1];
                return (
                    <button
                        type="button"
                        key={tile}
                        className="sector-trace-sign"
                        style={{ left: `${left}%`, top: `${top}%` }}
                        title={`${newest.name}: “${newest.text}”`}
                        aria-label={`Read trail sign by ${newest.name}`}
                        onClick={() => onOpen(newest.id)}
                    >
                        {/* The global image guard retries a failed image and shows it
                            again once it loads, so the fallback must step back down
                            or the sign renders twice. */}
                        <img src="/landmarks/trail-sign.webp" alt="" draggable={false}
                            onLoad={(e) => { (e.currentTarget.nextElementSibling as HTMLElement | null)?.classList.remove("is-visible"); }}
                            onError={(e) => { e.currentTarget.style.display = "none"; (e.currentTarget.nextElementSibling as HTMLElement | null)?.classList.add("is-visible"); }} />
                        <span className="sector-trace-sign-fallback"><GameArtIcon kind="scroll" size={20} /></span>
                        {tileSigns.length > 1 && <b className="sector-trace-sign-count">{tileSigns.length}</b>}
                    </button>
                );
            })}
        </div>
    );
}

// Deliberately NOT .atlas-landmark: that is the world atlas' label-card chrome,
// and the standee is a painted object standing on the terrain. Borrowing the card
// class only to undo its background/border/shadow left the standee one skin pass
// away from wearing a dark panel again — which is exactly what happened.
export function SectorShrineStandee({ shrine, tier, onOpen }: {
    shrine: ShrineDef;
    tier: number;
    onOpen: () => void;
}) {
    return (
        <button
            type="button"
            className={`sector-shrine-standee shrine-tier-${tier} shrine-theme-${shrine.theme}`}
            style={{ left: `${shrine.left}%`, top: `${shrine.top}%` }}
            onClick={onOpen}
            title={`${shrine.name} (${tierName(tier)}). Make an offering?`}
        >
            <img src={`/landmarks/shrine-${shrine.id}.webp`} alt="" draggable={false} />
            <span className="sector-shrine-standee-name">{shrine.name.replace(/ Shrine$/, "")}</span>
        </button>
    );
}

/* ————— command-panel card ————— */

export function SectorTracesCard({ traces, onOpenSigns, onOpenShrine }: {
    traces: SectorTracesView | null;
    onOpenSigns: () => void;
    onOpenShrine: () => void;
}) {
    if (!traces) return null;
    const top = traces.shrine?.topWeek[0];
    // PARSE the payload, do not trust its type. `traces.scars` is whatever came
    // down the wire, and a row with no victor renders as "stood over Nobody" —
    // caught exactly that way in a fixture. parseScars is the same validation
    // the server applies on read, so both ends drop the same junk.
    //
    // The clock lives in the helpers' defaults, not here: reading it in a
    // component body is impure (and the same reason this file's own `timeAgo`
    // takes a defaulted `now`). Labels are coarse, so one read per render is fine.
    const scars = pruneScars(parseScars(traces.scars));
    return (
        <section className="summary-box sector-panel-card sector-traces-card">
            <div className="sector-panel-card-head">
                <h4>Traces</h4>
                <span className="sector-footfall-pill" title="Shinobi who arrived in this sector today">
                    {traces.footfallToday > 0 ? `${traces.footfallToday} passed today` : "quiet today"}
                </span>
            </div>
            {scars.length > 0 && (
                <ul className="sector-scar-list" aria-label="Duels fought here recently">
                    {scars.map((scar) => (
                        <li key={`${scar.victor}:${scar.at}`}>
                            <GameArtIcon kind="attack" size={15} />
                            <strong>{scarLine(scar)}</strong>
                            <small>{scarAgeLabel(scar)}</small>
                        </li>
                    ))}
                </ul>
            )}
            <button type="button" className="sector-action-btn sector-trace-btn" onClick={onOpenSigns}>
                <GameArtIcon kind="scroll" size={16} />
                <span>{traces.signs.length > 0 ? `Trail signs (${traces.signs.length})` : "Leave a trail sign"}</span>
            </button>
            {traces.shrine && (
                <button type="button" className="sector-action-btn sector-trace-btn" onClick={onOpenShrine}>
                    <img src="/landmarks/forgotten-shrine.webp" alt="" width={17} height={17} />
                    <span>{traces.shrine.name} · {tierName(traces.shrine.tier)}{top ? ` · ${top.name} leads` : ""}</span>
                </button>
            )}
        </section>
    );
}

/* ————— portaled reader / composer / shrine ————— */

export type TracesModalState = { view: "signs" | "shrine"; focusSignId?: string };

export function SectorTracesModal({ state, traces, playerName, playerRyo, sectorIsCurrent, playerTile, onClose, onTraces, beginWalletReceipt }: {
    state: TracesModalState;
    traces: SectorTracesView;
    playerName: string;
    playerRyo: number;
    sectorIsCurrent: boolean;
    playerTile: number;
    onClose: () => void;
    onTraces: (change: TraceChange) => void;
    beginWalletReceipt: BeginWalletReceipt;
}) {
    const [draft, setDraft] = useState("");
    const [busy, setBusy] = useState(false);
    const [note, setNote] = useState<string | null>(null);
    const [customOffer, setCustomOffer] = useState("");
    const focusRef = useRef<HTMLDivElement | null>(null);
    const sheetRef = useRef<HTMLDivElement | null>(null);
    const closeRef = useRef(onClose);
    const shrine = traces.shrine;
    const def = shrineForSector(traces.sector);

    useEffect(() => {
        focusRef.current?.scrollIntoView({ block: "center" });
    }, [state.focusSignId]);

    // The host map re-renders every frame, so Escape reads onClose through a ref
    // and binds once. Focus moves into the sheet and returns to its opener.
    useEffect(() => { closeRef.current = onClose; }, [onClose]);
    useEffect(() => {
        const restoreTo = document.activeElement as HTMLElement | null;
        sheetRef.current?.focus({ preventScroll: true });
        function onKeyDown(event: KeyboardEvent) {
            if (event.key !== "Escape" || event.defaultPrevented) return;
            // A confirm or notice stacked above this sheet keeps its own Escape.
            if (document.querySelector(".game-alert-backdrop")) return;
            event.stopPropagation();
            closeRef.current();
        }
        window.addEventListener("keydown", onKeyDown);
        return () => {
            window.removeEventListener("keydown", onKeyDown);
            if (restoreTo && document.contains(restoreTo)) restoreTo.focus();
        };
    }, []);

    async function submitSign() {
        const text = draft.trim();
        if (!text || busy) return;
        setBusy(true); setNote(null);
        const result = await leaveTrailSign(playerName, traces.sector, playerTile, text);
        setBusy(false);
        if (result.ok === true) {
            setDraft("");
            setNote("Your sign is planted on the trail.");
            onTraces({ signs: result.signs, playerName });
        } else {
            setNote(result.message);
        }
    }

    async function spark(sign: TrailSignView) {
        if (busy || sign.name === playerName || traces.mySparked.includes(sign.id)) return;
        setBusy(true);
        const result = await sparkTrailSign(playerName, traces.sector, sign.id);
        setBusy(false);
        if (result.ok) {
            onTraces({ sparkId: sign.id, sparks: result.sparks ?? sign.sparks + 1 });
        }
    }

    async function offer(amount: number) {
        if (!shrine || busy) return;
        if (!sectorIsCurrent) { setNote("Travel to this sector to make an offering."); return; }
        // An unconfirmed earlier offering may already be charged; its retry
        // finishes it without charging again, so do not refuse it here.
        if (amount > playerRyo && !hasPendingShrineOffering(playerName, shrine.id, amount)) { setNote("Not enough ryo on hand."); return; }
        setBusy(true); setNote(null);
        const commitWallet = beginWalletReceipt(playerName);
        const result = await offerAtShrine(playerName, shrine.id, amount);
        setBusy(false);
        if (result.ok === true) {
            commitWallet({ ryo: result.ryo }, result._saveVersion);
            onTraces({ shrine: result.shrine });
            setNote(`${def?.blessing ?? "The shrine accepts your offering."}`);
        } else {
            setNote(result.message);
        }
    }

    // A typed amount is clamped to what the shrine accepts and to the ryo on
    // hand, so a stray extra zero cannot offer more than meant. The one
    // exception is an unconfirmed earlier offering of that exact amount: its
    // retry must keep the amount so it finishes without charging again.
    function customOfferAmount(): number {
        const typed = Math.floor(Number(customOffer));
        if (!Number.isFinite(typed)) return SHRINE_MIN_OFFERING;
        if (shrine && hasPendingShrineOffering(playerName, shrine.id, typed)) return typed;
        return Math.max(SHRINE_MIN_OFFERING, Math.min(SHRINE_MAX_OFFERING, playerRyo, typed));
    }

    async function offerCustom() {
        if (!shrine || busy) return;
        const amount = customOfferAmount();
        setCustomOffer(String(amount));
        // Refuse before asking, rather than confirming a spend offer() will refuse.
        if (amount > playerRyo && !hasPendingShrineOffering(playerName, shrine.id, amount)) { setNote("Not enough ryo on hand."); return; }
        if (!(await gameConfirm(`Offer ${amount.toLocaleString()} ryo to ${shrine.name}? An offering cannot be taken back.`, { confirmLabel: "Offer" }))) return;
        await offer(amount);
    }

    const nextTier = shrine && shrine.tier < SHRINE_TIERS.length - 1 ? SHRINE_TIERS[shrine.tier + 1] : null;
    const tierFloor = shrine ? SHRINE_TIERS[shrine.tier].at : 0;
    const tierProgress = shrine && nextTier
        ? Math.min(100, Math.round(((shrine.total - tierFloor) / (nextTier.at - tierFloor)) * 100))
        : 100;

    return createPortal(
        <div className="sector-traces-scrim" onClick={onClose}>
            <div ref={sheetRef} tabIndex={-1} className="sector-traces-sheet card" role="dialog" aria-modal="true" aria-label={state.view === "shrine" ? shrine?.name : "Trail signs"} onClick={(e) => e.stopPropagation()}>
                {state.view === "shrine" && shrine && def ? (
                    <>
                        <header className="sector-traces-head">
                            <img className="sector-traces-shrine-art" src={`/landmarks/shrine-${shrine.id}.webp`} alt="" />
                            <div>
                                <h3>{shrine.name}</h3>
                                <p className="sector-traces-sub">
                                    {shrine.village ? `${shrine.village} · ` : ""}{shrine.region} · <b className={`shrine-tier-label shrine-tier-${shrine.tier}`}>{tierName(shrine.tier)}</b>
                                </p>
                                <p className="sector-traces-blessing">“{shrine.blessing}”</p>
                            </div>
                        </header>
                        <p className={`sector-traces-lore is-${shrine.theme}`}>{shrine.lore}</p>
                        <div className="sector-meter-block">
                            <div className="sector-meter-row">
                                <span>{nextTier ? `Toward ${nextTier.name}` : "Fully awakened"}</span>
                                <strong>{shrine.total.toLocaleString()} ryo offered all-time</strong>
                            </div>
                            <div className="sector-meter sector-meter-control"><span style={{ width: `${tierProgress}%` }} /></div>
                        </div>
                        <div className="sector-traces-board">
                            <h4>This week's offerings · {shrine.weekTotal.toLocaleString()} ryo</h4>
                            {shrine.topWeek.length === 0
                                ? <p className="sector-empty-note">No offerings yet this week.</p>
                                : shrine.topWeek.map((o, i) => (
                                    <p key={o.name} className="sector-traces-board-row">
                                        <span>{i < 3 ? <GameArtIcon kind="crown" size={16} /> : "·"} {o.name}</span>
                                        <b>{o.amount.toLocaleString()}</b>
                                    </p>
                                ))}
                            {shrine.lastWeek?.topWeek[0] && (
                                <p className="sector-traces-lastweek">Last week's patron: <b>{shrine.lastWeek.topWeek[0].name}</b> ({shrine.lastWeek.topWeek[0].amount.toLocaleString()} ryo)</p>
                            )}
                        </div>
                        <div className="sector-traces-offer">
                            {OFFER_PRESETS.map(amount => {
                                const pending = hasPendingShrineOffering(playerName, shrine.id, amount);
                                return (
                                    <button type="button" key={amount} className="sector-action-btn"
                                        disabled={busy || !sectorIsCurrent || (!pending && amount > playerRyo)} onClick={() => offer(amount)}>
                                        {pending ? "Retry" : "Offer"} {amount.toLocaleString()}
                                    </button>
                                );
                            })}
                            <div className="sector-traces-custom">
                                <input
                                    type="number" min={SHRINE_MIN_OFFERING} max={Math.max(SHRINE_MIN_OFFERING, Math.min(SHRINE_MAX_OFFERING, playerRyo))} placeholder="custom"
                                    value={customOffer} onChange={(e) => setCustomOffer(e.target.value)}
                                    aria-label="Custom offering amount"
                                />
                                <button type="button" className="sector-action-btn" disabled={busy || !sectorIsCurrent || !(Number(customOffer) >= SHRINE_MIN_OFFERING)} onClick={() => { void offerCustom(); }}>
                                    Offer
                                </button>
                            </div>
                        </div>
                        {!sectorIsCurrent && <p className="sector-empty-note">You are scouting from afar. Travel here to make an offering.</p>}
                        <p className="sector-traces-ryo">On hand: {playerRyo.toLocaleString()} ryo</p>
                    </>
                ) : (
                    <>
                        <header className="sector-traces-head">
                            <div>
                                <h3>Trail signs in Sector {traces.sector}</h3>
                                <p className="sector-traces-sub">{traces.footfallToday > 0 ? `${traces.footfallToday} shinobi passed through today.` : "No arrivals logged today."} Signs fade after three days.</p>
                            </div>
                        </header>
                        <div className="sector-traces-list">
                            {traces.signs.length === 0 && <p className="sector-empty-note">No signs on this trail yet. Leave the first one.</p>}
                            {[...traces.signs].reverse().map((sign) => {
                                const mine = sign.name === playerName;
                                const sparked = traces.mySparked.includes(sign.id);
                                const focused = state.focusSignId === sign.id;
                                return (
                                    <div key={sign.id} ref={focused ? focusRef : undefined} className={`sector-traces-sign-row${focused ? " is-focused" : ""}`}>
                                        <p className="sector-traces-sign-text">“{sign.text}”</p>
                                        <p className="sector-traces-sign-meta">
                                            <span>— {sign.name}{mine ? " (you)" : ""} · {timeAgo(sign.at)}</span>
                                            <button
                                                type="button"
                                                className={`sector-traces-spark${sparked ? " is-sparked" : ""}`}
                                                disabled={busy || mine || sparked}
                                                title={mine ? "Your own sign" : sparked ? "You appreciated this" : "Appreciate this sign"}
                                                onClick={() => spark(sign)}
                                            >
                                                <GameArtIcon kind="fateShard" size={15} /> {sign.sparks}
                                            </button>
                                        </p>
                                    </div>
                                );
                            })}
                        </div>
                        <div className="sector-traces-compose">
                            <textarea
                                aria-label="Note for travelers"
                                value={draft}
                                maxLength={SIGN_TEXT_MAX}
                                placeholder={sectorIsCurrent ? "Carve a note for travelers who pass this way…" : "Travel here to leave a sign."}
                                disabled={!sectorIsCurrent || busy}
                                onChange={(e) => setDraft(e.target.value)}
                            />
                            <div className="sector-traces-compose-row">
                                <small>{draft.length}/{SIGN_TEXT_MAX} · plants at your tile</small>
                                <button type="button" className="sector-action-btn" disabled={!sectorIsCurrent || busy || !draft.trim()} onClick={submitSign}>
                                    Plant sign
                                </button>
                            </div>
                        </div>
                    </>
                )}
                {note && <p className="sector-traces-note">{note}</p>}
                <button type="button" className="sector-traces-close" onClick={onClose} aria-label="Close">✕</button>
            </div>
        </div>,
        document.body,
    );
}
