import { GameLettering } from "../components/GameLettering";
import { BannerRewards } from "../components/BannerRewards";
import { Suspense, lazy, useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { Character } from "../types/character";
import type { Pet } from "../types/pet";
import type { Screen } from "../types/core";
import {
    TACTICAL_ARENA_PET_REQUIREMENT,
    isPetAvailableForWarfront,
    petDisplayName,
} from "../lib/pet";
import { derivePetRole, ROLE_META } from "../lib/pet-roles";
import { LoadingState } from "../components/ui/LoadingState";
import { Modal } from "../components/ui/Modal";
import { readPublicBoards } from "../lib/public-leaderboard";
import { readPetLadderMode, rememberPetLadderMode } from "../lib/pet-ladder-mode";
import { EmptyState } from "../components/ui/EmptyState";
// Keep both battle renderers out of the ladder's initial load.
const PetWarfrontRite = lazy(() => import("../components/PetWarfrontRite").then((m) => ({ default: m.PetWarfrontRite })));
const PetShowdownReplay = lazy(() => import("../components/PetShowdownReplay").then((m) => ({ default: m.PetShowdownReplay })));
// Static: the queue panel defers its own replay, so it paints and starts its
// discovery poll with the ladder instead of behind a chunk of its own.
import { PetLadderQueuePanel } from "../components/PetLadderQueuePanel";
import { defaultWarfrontLadderPlan, parseWarfrontLadderPlan, type WarfrontLadderPlan } from "../lib/pet-ladder-setup";
import { WarfrontLadderFormation } from "../components/WarfrontLadderFormation";
import { GameArtIcon } from "../components/GameArtIcon";
import { petScenicPortraitImage as petCardImage } from "../lib/pet-scenic-portrait";
import { petVisualVariantClass } from "../lib/pet-visual-variant";
import { activeCarriedPets } from "../lib/entitlements";
import { useBreedingParentIds } from "../lib/use-breeding-parents";
import type { ArenaSlot } from "../lib/pet-arena-sim";
import {
    type Mode, type LadderView, type OfferOpponent, type ChallengeResult, type ChallengeReplay, type PetLite,
    fetchLadder, setLadderDefense, getLadderOffer, challengeLadder, clearLadderNotify, toClientPet, toClientWarfrontSlot,
} from "../lib/pet-ladder-client";
import coliseumHero from "../assets/coliseum/coliseum-bg.webp";   // the real in-battle coliseum (matches the Coliseum duel backdrop)
import tacticalHero from "../assets/warfront-rite/warfront-rite-keyart.webp";
import arenaModeColosseum from "../assets/menu/arena-mode-colosseum.webp";
import arenaModeWarfront from "../assets/menu/warfront-rite-card.webp";
import { GameIcon } from "../components/icons/GameIcon";
import { GiChatBubble } from "../components/icons/LightweightGameIcons";
import "./PetLadder.css";

/*
 * Pet Colosseum uses live matchmaking and the pet Elo leaderboard. Beastbound
 * Warfront uses an offline positional ladder with sealed four-pet defenses.
 */

const MODE_LABEL: Record<Mode, string> = { coliseum: "Pet Colosseum", tactical: "Beastbound Warfront" };
const MODE_SUB: Record<Mode, string> = { coliseum: "Player-controlled 2v2 · two reserves · Pet Elo", tactical: "AI-driven 4v4 offline ladder · best of three clashes" };
/* Painted mode emblems shared with the Pet Arena activity tiles — the ladder
   and the arena must read as the same two destinations. */
const MODE_ART: Record<Mode, string> = { coliseum: arenaModeColosseum, tactical: arenaModeWarfront };
const HERO: Record<Mode, string> = { coliseum: coliseumHero, tactical: tacticalHero };

const MEDAL: Record<number, { bg: string; ring: string }> = {
    1: { bg: "#d1a758", ring: "#fff3c4" },
    2: { bg: "#b8b6ae", ring: "#e8eef6" },
    3: { bg: "#bf8455", ring: "#ffd9a8" },
};
function RankBadge({ rank }: { rank: number }) {
    const m = MEDAL[rank];
    if (!m) return <div className="pl-medal plain">{rank}</div>;
    return <div className="pl-medal" title={`Rank ${rank}`} style={{ background: m.bg, boxShadow: `0 0 0 2px ${m.ring}, 0 2px 8px rgba(0,0,0,.55)` }}>{rank}</div>;
}

const summaryChips = (pets: PetLite[]) => (
    <span className="pl-chips">
        {pets.map((p, i) => (
            <span key={i} className="pl-chip">
                <b style={{ color: ROLE_META[p.role ?? "tracker"]?.color }}>{p.name}</b>
                <span className="dim"> L{p.level} {p.element}</span>
            </span>
        ))}
    </span>
);

/** Parent refreshes must not restart a resolved replay's worker or playback. */
function RankedWarfrontReplay({ replay, sharedImages, onExit }: {
    replay: Extract<ChallengeReplay, { kind: "warfront" }>;
    sharedImages: Record<string, string>;
    onExit: () => void;
}) {
    const blue = useMemo<ArenaSlot[]>(() => replay.blue.map(toClientWarfrontSlot), [replay]);
    const red = useMemo<ArenaSlot[]>(() => replay.red.map(toClientWarfrontSlot), [replay]);
    const sealedReplay = useMemo(() => ({ bluePlan: replay.bluePlan, redPlan: replay.redPlan }), [replay]);
    return <Suspense fallback={<div className="pl-empty">Loading Beastbound Warfront…</div>}>
        <PetWarfrontRite blue={blue} red={red} seed={replay.seed} sharedImages={sharedImages}
            sealedReplay={sealedReplay} spectator onExit={onExit} />
    </Suspense>;
}

type PetLadderProps = {
    character: Character;
    setScreen: (s: Screen) => void;
    sharedImages: Record<string, string>;
    onVersionedCharacter: (character: Character, version: number) => boolean;
    onBattleActiveChange?: (active: boolean) => void; onFullscreenActiveChange?: (active: boolean) => void;
};

/** An account change must discard the previous account's edits and replay. */
export function PetLadder(props: PetLadderProps) {
    return <PetLadderSession key={props.character.name} {...props} />;
}

function PetLadderSession({ character, setScreen, sharedImages, onVersionedCharacter, onBattleActiveChange, onFullscreenActiveChange }: PetLadderProps) {
    const breedingPetIds = useBreedingParentIds(character);
    const [mode, setMode] = useState<Mode>(readPetLadderMode);
    const [readStatus, setReadStatus] = useState<"loading" | "ready" | "failed">("loading");
    const acting = useRef(false);
    const challengeButton = useRef<HTMLButtonElement>(null);
    const [view, setView] = useState<LadderView | null>(null);
    const [err, setErr] = useState<string | null>(null);
    const [busy, setBusy] = useState(false);
    const [picksEdit, setPicks] = useState<string[] | null>(null);
    const [offer, setOffer] = useState<OfferOpponent[] | null>(null);
    const [replay, setReplay] = useState<ChallengeResult | null>(null);
    const [outcome, setOutcome] = useState<{ won: boolean; rank: number | null } | null>(null);
    const [planEdit, setPlanEdit] = useState<WarfrontLadderPlan | null>(null);
    const defPlan = planEdit ?? parseWarfrontLadderPlan(view?.you?.warfrontPlan) ?? defaultWarfrontLadderPlan();
    const refreshId = useRef(0);
    const mounted = useRef(false);

    useEffect(() => {
        mounted.current = true;
        return () => { mounted.current = false; refreshId.current += 1; };
    }, []);

    const name = character.name;
    const teamSize = TACTICAL_ARENA_PET_REQUIREMENT;
    // Admin-comped entitlements can expire while this screen remains mounted.
    const carried = activeCarriedPets<Pet>(character);
    const available = carried.filter((pet) => isPetAvailableForWarfront(pet, breedingPetIds));
    const tacticalReady = available.length >= TACTICAL_ARENA_PET_REQUIREMENT;
    const selection = picksEdit ?? view?.you.defensePetIds ?? available.slice(0, teamSize).map(pet => pet.id);
    const picks = selection.filter(id => available.some(pet => pet.id === id));
    const you = view?.you;
    const defenseReady = !!you?.defensePetIds && you.defensePetIds.length === teamSize
        && you.defensePetIds.every(id => available.some(pet => pet.id === id));
    const stillCarried = defenseReady || !!you?.defensePetIds?.every(id => carried.some(pet => pet.id === id));
    const hasUnsavedDefense = !!you?.hasDefense && (
        JSON.stringify(picks) !== JSON.stringify(you.defensePetIds)
        || JSON.stringify(defPlan) !== JSON.stringify(parseWarfrontLadderPlan(you.warfrontPlan) ?? defaultWarfrontLadderPlan())
    );
    const ready = readStatus === "ready" && !!view;
    const canSave = ready && picks.length === teamSize && new Set(picks).size === teamSize;
    const canChallenge = ready && !!you?.hasDefense && defenseReady && !hasUnsavedDefense && you.challengesLeft > 0;
    // The roster can change during an offer request or while the dialog is open.
    if (offer && !canChallenge) setOffer(null);

    const refresh = useCallback(async () => {
        if (mode === "coliseum") return false;
        const id = ++refreshId.current;
        setReadStatus("loading");
        try {
            const nextView = await fetchLadder(name, mode);
            if (id !== refreshId.current) return false;
            setErr(null);
            setView(nextView);
            setReadStatus("ready");
            return true;
        } catch (e) {
            if (id === refreshId.current) {
                setErr((e as Error).message);
                setReadStatus("failed");
            }
            return false;
        }
    }, [name, mode]);

    const selectMode = (nextMode: Mode) => {
        if (nextMode === mode || acting.current) return;
        refreshId.current += 1;
        setView(null); setErr(null); setMode(nextMode); setReadStatus("loading");
        setPicks(null); setPlanEdit(null); setOffer(null); setOutcome(null);
        rememberPetLadderMode(nextMode);
    };

    useEffect(() => { void refresh(); }, [refresh]); // eslint-disable-line react-hooks/set-state-in-effect

    const togglePick = (id: string) => {
        if (!ready || acting.current) return;
        setPicks(picks.includes(id) ? picks.filter(x => x !== id) : picks.length >= teamSize ? picks : [...picks, id]);
    };

    // A second activation can arrive before React disables the action. Never
    // repeat a write automatically, especially one that spends a challenge.
    const act = async (operation: () => Promise<void>, reloadOnFailure = false) => {
        if (!ready || acting.current) return;
        acting.current = true;
        setBusy(true);
        setErr(null);
        try { await operation(); }
        catch (e) {
            if (mounted.current) {
                setOffer(null);
                setErr((e as Error).message);
                if (reloadOnFailure) setReadStatus("failed");
            }
        } finally {
            acting.current = false;
            if (mounted.current) setBusy(false);
        }
    };

    const saveDefense = () => {
        if (!canSave) return;
        void act(async () => {
            await setLadderDefense(name, mode, picks, { warfrontPlan: defPlan });
            if (mounted.current && await refresh()) { setPicks(null); setPlanEdit(null); }
        }, true);
    };
    const clearNotices = () => void act(async () => {
        await clearLadderNotify(name);
        if (mounted.current) await refresh();
    });
    const openOffer = () => {
        if (!canChallenge) return;
        void act(async () => {
            const next = await getLadderOffer(name, mode);
            if (mounted.current) setOffer(next.offer);
        });
    };
    const doChallenge = (targetId: string) => {
        if (!canChallenge || !offer?.some(o => o.id === targetId)) return;
        void act(async () => {
            setOutcome(null);
            const r = await challengeLadder(name, mode, targetId);
            if (!mounted.current) return;
            setOffer(null); setReplay(r); setOutcome({ won: r.won, rank: r.rank });
        }, true);
    };
    const exitCinematic = () => { setReplay(null); void refresh(); };

    // ── Cinematic replay of the sealed challenge (items applied) ───────────────
    if (replay) {
        const r = replay.replay;
        if (r.kind === "showdown") {
            // The server derived this script from the same inputs it scored the
            // challenge with, so the fight on screen IS the fight that moved the
            // rank. Played through the normal Showdown arena in spectator mode.
            return <Suspense fallback={<LoadingState />}><PetShowdownReplay script={r.script} playerPets={[toClientPet(r.player)]} sharedImages={sharedImages} onExit={exitCinematic} /></Suspense>;
        }
        if (r.kind === "coliseum" || r.kind === "tactical" || r.kind === "unavailable") {
            // A historical or incomplete replay must never replace the scored result.
            return (
                <div className="card" style={{ maxWidth: 480, margin: "2rem auto", textAlign: "center" }}>
                    <p>{r.kind === "unavailable" ? "Result recorded. The replay could not be loaded." : "This challenge predates the new arena and cannot be replayed."}</p>
                    <button onClick={exitCinematic}>← Back to the ladder</button>
                </div>
            );
        }
        return <RankedWarfrontReplay replay={r} sharedImages={sharedImages} onExit={exitCinematic} />;
    }

    if (mode === "coliseum") {
        return <div className="pl-screen">
            <button className="pl-back" onClick={() => setScreen("arenaDistrict")}>← Arena District</button>
            <div className="pl-hero">
                <span className="pl-hero-badge">Ranked Battle</span>
                <img src={HERO.coliseum} alt="" />
                <div className="pl-hero-body">
                    <h2 className="pl-hero-title"><img className="pl-mode-art" src={MODE_ART.coliseum} alt="" /> <GameLettering text="Pet Colosseum" /></h2>
                    <div className="pl-hero-sub">{MODE_SUB.coliseum}</div>
                </div>
            </div>
            <div className="pl-tabs" role="group" aria-label="Pet Ladder mode">
                <button className="pl-tab is-active" aria-pressed="true"><img className="pl-mode-art pl-mode-art-tab" src={MODE_ART.coliseum} alt="" /> Pet Colosseum</button>
                <button className="pl-tab" aria-pressed="false" disabled={busy}
                    onClick={() => selectMode("tactical")}><img className="pl-mode-art pl-mode-art-tab" src={MODE_ART.tactical} alt="" /> Beastbound Warfront{!tacticalReady ? " · View ladder" : ""}</button>
            </div>
            <div className="pl-panel pl-standing">
                <div className="pl-rank-big"><div className="pl-rank-num">{character.petRankedRating ?? 1000}</div><div className="pl-rank-lbl">Your Pet Elo</div></div>
                <div className="pl-stats">
                    <div className="pl-stat"><div className="pl-stat-n">{character.petRankedWins ?? 0}</div><div className="pl-stat-l">Wins</div></div>
                    <div className="pl-stat"><div className="pl-stat-n">{character.petRankedLosses ?? 0}</div><div className="pl-stat-l">Losses</div></div>
                </div>
            </div>
            <BannerRewards ids={["wild", "crown"]} character={character} navigate={setScreen} />
            <PetLadderQueuePanel character={character} sharedImages={sharedImages} onVersionedCharacter={onVersionedCharacter}
                onBattleActiveChange={onBattleActiveChange} onFullscreenActiveChange={onFullscreenActiveChange} />
            <ColosseumRatingBoard rating={character.petRankedRating ?? 1000} />
        </div>;
    }

    return (
        <div className="pl-screen">
            <button className="pl-back" disabled={busy} onClick={() => setScreen("arenaDistrict")}>← Arena District</button>

            {/* Hero banner */}
            <div className="pl-hero">
                <span className="pl-hero-badge">Ranked Ladder</span>
                <img src={HERO[mode]} alt="" />
                <div className="pl-hero-body">
                    <h2 className="pl-hero-title"><img className="pl-mode-art" src={MODE_ART[mode]} alt="" /> <GameLettering text={MODE_LABEL[mode]} /></h2>
                    <div className="pl-hero-sub">{MODE_SUB[mode]} · climb by beating the rival above you</div>
                </div>
            </div>

            {/* Mode tabs */}
            <div className="pl-tabs" role="group" aria-label="Pet Ladder mode">
                {(["coliseum", "tactical"] as Mode[]).map((m) => (
                    <button key={m} className={`pl-tab${mode === m ? " is-active" : ""}`}
                        aria-pressed={mode === m}
                        disabled={busy}
                        onClick={() => selectMode(m)}>
                        <img className="pl-mode-art pl-mode-art-tab" src={MODE_ART[m]} alt="" /> {MODE_LABEL[m]}
                        {m === "tactical" && !tacticalReady ? " · View ladder" : ""}
                    </button>
                ))}
            </div>

            {err && <div role="alert" className="pl-err"><GameArtIcon kind="warning" size={16} /> {err} <button className="pl-btn" disabled={busy || readStatus === "loading"} onClick={() => void refresh()}>Retry</button></div>}

            {/* Your standing (full width) */}
            <div className="pl-panel pl-standing">
                <div className="pl-rank-big">
                    <div className="pl-rank-num">{you?.rank ? `#${you.rank}` : "—"}</div>
                    <div className="pl-rank-lbl">{you?.rank ? "Your rank" : "Unranked"}</div>
                </div>
                <div className="pl-stats">
                    <div className="pl-stat"><div className="pl-stat-n">{recordOf(view, "wins")}</div><div className="pl-stat-l">Wins</div></div>
                    <div className="pl-stat"><div className="pl-stat-n">{recordOf(view, "losses")}</div><div className="pl-stat-l">Losses</div></div>
                    <div className="pl-stat"><div className="pl-stat-n">{recordOf(view, "defended")}</div><div className="pl-stat-l">Held</div></div>
                    <div className="pl-stat"><div className="pl-stat-n">{view?.total ?? "—"}</div><div className="pl-stat-l">Ranked</div></div>
                </div>
                <div className="pl-charges">
                    <div className="pl-charges-n">{you?.challengesLeft ?? "—"}<span style={{ fontSize: 13, opacity: .6 }}>/10</span></div>
                    <div className="pl-charges-l"><GameIcon name="bolt" size={12} /> Challenges left</div>
                </div>
            </div>

            {/* Notifications */}
            {!!view?.notifications.length && (
                <div className="pl-notify">
                    <div className="pl-notify-head">
                        <b><GiChatBubble size={13} style={{ color: "var(--sj-gold)" }} /> While you were away</b>
                        <button className="pl-link" disabled={busy || !ready} onClick={clearNotices}>Clear</button>
                    </div>
                    {view.notifications.slice().reverse().map((n, i) => (
                        <div key={i} className="pl-notify-row"><GameIcon name={n.won ? "hazard" : "shield"} size={13} style={{ color: n.won ? "var(--sj-danger)" : "var(--sj-success)" }} /> <b>{n.from}</b> {n.won ? "took your rank" : "failed to take your rank"} in {MODE_LABEL[n.mode]}.</div>
                    ))}
                </div>
            )}

            {outcome && (
                <div role="status" className={`pl-outcome ${outcome.won ? "win" : "loss"}`}>
                    <GameArtIcon kind={outcome.won ? "crown" : "warning"} size={18} /> {outcome.won ? "Victory!" : "Defeated."} {outcome.rank ? `You're now rank #${outcome.rank}.` : "Keep climbing."}
                </div>
            )}

            {/* Two columns: defense + challenge (left) | the ladder (right) */}
            <div className="pl-cols">
                <div>
                    {/* Set defense */}
                    <div className="pl-panel">
                        <h3 className="pl-h"><GameIcon name="shield" size={15} /> Your defense team</h3>
                        <p className="pl-sub">
                            Pick 4 pets to defend your rank, even while you're offline. Trained stats, roles and formation count. Warfront uses no gear or consumables.
                        </p>
                        {available.length < teamSize
                            ? <div className="pl-empty">You need {teamSize} available pet{teamSize > 1 ? "s" : ""} (not breeding or on expeditions) to set a defense.</div>
                            : <>
                                <div className="pl-pet-grid">
                                    {available.map((pet) => {
                                        const sel = picks.includes(pet.id);
                                        const order = picks.indexOf(pet.id);
                                        const { role } = pet.role ? { role: pet.role } : derivePetRole(pet);
                                        const rm = ROLE_META[role];
                                        const img = petCardImage(pet, sharedImages);
                                        return (
                                            <button key={pet.id} type="button" className={`pl-pet${sel ? " sel" : ""} ${petVisualVariantClass(pet)}`} aria-pressed={sel} onClick={() => togglePick(pet.id)} disabled={busy || !ready} title={petDisplayName(pet)}>
                                                {sel && <span className="pl-pet-order">{order + 1}</span>}
                                                {img ? <img className="pl-pet-img" src={img} alt="" /> : <div className="pl-pet-img" />}
                                                <div className="pl-pet-body">
                                                    <div className="pl-pet-name">{petDisplayName(pet)}</div>
                                                    {rm && <div className="pl-pet-role" style={{ color: rm.color }}>{rm.label}</div>}
                                                    <div className="pl-pet-stat">Lv {pet.level} · {pet.hp}hp · {pet.attack}atk{pet.element && pet.element !== "None" ? ` · ${pet.element}` : ""}</div>
                                                </div>
                                            </button>
                                        );
                                    })}
                                </div>
                                <WarfrontLadderFormation pets={picks.map((id) => available.find((pet) => pet.id === id))}
                                    plan={defPlan} onChange={setPlanEdit} disabled={busy || !ready} />
                                <button className="pl-btn pl-btn-gold" style={{ marginTop: 12 }} onClick={saveDefense} disabled={busy || !canSave}>
                                    {you?.hasDefense ? "Update defense" : "Set defense"} ({picks.length}/{teamSize})
                                </button>
                            </>}
                    </div>

                    <div className="pl-panel">
                        <button ref={challengeButton} className="pl-btn pl-btn-gold pl-cta" onClick={openOffer} disabled={busy || !canChallenge}><GameArtIcon kind="attack" size={17} /> Challenge for rank</button>
                        {you && !you.hasDefense && <p className="pl-sub" style={{ textAlign: "center", margin: "9px 0 0" }}>Set a defense first to enter the ladder.</p>}
                        {you?.hasDefense && !defenseReady && stillCarried && <p className="pl-sub" style={{ textAlign: "center", margin: "9px 0 0" }}>Your sealed defense can still be challenged while its pets train or travel. Bring your four pets back or save a new team to challenge.</p>}
                        {you?.hasDefense && !stillCarried && <p className="pl-sub">You no longer carry every pet in your saved defense. Choose a replacement and save to defend your rank again.</p>}
                        {defenseReady && hasUnsavedDefense && <p className="pl-sub" style={{ textAlign: "center", margin: "9px 0 0" }}>Save your changed team and formation before challenging.</p>}
                        {you?.hasDefense && (you?.challengesLeft ?? 0) <= 0 && <p className="pl-sub" style={{ textAlign: "center", margin: "9px 0 0" }}>You're out of challenges today. Come back tomorrow.</p>}
                    </div>
                </div>

                {/* Ladder list */}
                <div className="pl-panel">
                    <h3 className="pl-h"><GameIcon name="medal" size={15} /> The ladder{view ? ` · ${view.total} ranked` : ""}</h3>
                    {!view ? (err ? <EmptyState icon={<GameIcon name="hazard" size={28} style={{ color: "var(--sj-warning)" }} />}>The ladder could not be loaded.</EmptyState> : <LoadingState />)
                        : view.ladder.length === 0 ? <EmptyState icon={<img className="pl-empty-art" src={MODE_ART[mode]} alt="" />}>No one is ranked yet. Set a defense and beat the AI to claim the first rung!</EmptyState>
                            : <div className="pl-list">
                                {view.ladder.map((e) => (
                                    <div key={e.slug} className={`pl-row${e.rank === you?.rank ? " is-you" : ""}`}>
                                        <RankBadge rank={e.rank} />
                                        <div className="pl-row-main">
                                            <div className="pl-row-name">{e.name}{e.village ? <span className="pl-row-vil"> · {e.village}</span> : null}</div>
                                            {summaryChips(e.summary)}
                                        </div>
                                        <div className="pl-row-rec">{e.record.wins}W {e.record.losses}L<br /><GameIcon name="shield" size={11} /> {e.record.defended}</div>
                                    </div>
                                ))}
                            </div>}
                </div>
            </div>

            {offer && canChallenge && (
                <Modal open bare size="lg" ariaLabel="Choose your opponent" returnFocusRef={challengeButton}
                    onClose={() => { if (!acting.current) setOffer(null); }} disableEscapeClose={busy} disableBackdropClose={busy}>
                    <div className="pl-modal">
                        <h3 className="pl-h" style={{ fontSize: 18 }}>Choose your opponent</h3>
                        <p className="pl-sub">Each fight costs one daily challenge. Beat a ranked player to take their spot. {you?.rank ? "AI fights change your record only." : "Beat an AI to join at the bottom of the ladder."}</p>
                        <div className="pl-offer-grid">
                            {offer.map((o) => (
                                <button key={o.id} className="pl-opp" onClick={() => doChallenge(o.id)} disabled={busy}>
                                    <div className="pl-opp-top">
                                        <span className="pl-opp-name">{o.name}</span>
                                        <span className={o.kind === "ai" ? "pl-opp-ai" : "pl-opp-rank"}>{o.kind === "ai" ? "AI" : o.rank ? `#${o.rank}` : ""}</span>
                                    </div>
                                    {o.village && <div className="pl-opp-vil">{o.village}</div>}
                                    <div style={{ marginTop: 8 }}>{summaryChips(o.summary)}</div>
                                </button>
                            ))}
                        </div>
                        <button className="pl-btn" style={{ marginTop: 14 }} disabled={busy} onClick={() => setOffer(null)}>Cancel</button>
                    </div>
                </Modal>
            )}
        </div>
    );
}

function recordOf(view: LadderView | null, key: "wins" | "losses" | "defended" | "defeated"): number {
    if (!view || view.you.rank == null) return 0;
    if (view.you.record) return view.you.record[key];
    const me = view.ladder[view.you.rank - 1];
    return me ? me.record[key] : 0;
}

type PetRatingRow = { rank: number; name: string; value: number; village?: string };

function ColosseumRatingBoard({ rating }: { rating: number }) {
    const [rows, setRows] = useState<PetRatingRow[] | null>(null);
    const [error, setError] = useState<string | null>(null);
    const [attempt, setAttempt] = useState(0);
    useEffect(() => {
        const controller = new AbortController();
        const signal = AbortSignal.any([controller.signal, AbortSignal.timeout(15000)]);
        void fetch("/api/player/leaderboards?limit=100", { signal })
            .then(async response => {
                if (!response.ok) throw new Error();
                const board = readPublicBoards(await response.json()).get("petRanked");
                if (!board) throw new Error();
                if (!controller.signal.aborted) { setRows(board.rows); setError(null); }
            })
            .catch(() => { if (!controller.signal.aborted) setError("Pet ratings could not be loaded."); });
        return () => controller.abort();
    }, [rating, attempt]);
    const retry = () => { setRows(null); setError(null); setAttempt(n => n + 1); };
    return <div className="pl-panel">
        <h3 className="pl-h"><GameIcon name="medal" size={15} /> Pet Colosseum Elo leaderboard</h3>
        {error ? <p role="alert" className="pl-err">{error} <button type="button" className="pl-btn" onClick={retry}>Retry</button></p>
            : rows === null ? <LoadingState />
                : rows.length === 0 ? <p className="pl-empty">No rated tamers yet.</p>
                    : <div className="pl-list">{rows.map((row) => <div key={row.name} className="pl-row">
                        <RankBadge rank={row.rank} />
                        <div className="pl-row-main"><div className="pl-row-name">{row.name}{row.village ? <span className="pl-row-vil"> · {row.village}</span> : null}</div></div>
                        <div className="pl-row-rec">{row.value} Elo</div>
                    </div>)}</div>}
    </div>;
}
