/*
 * PetShowdown — the flagship pet battle mode's host screen.
 *
 * Lobby (format + difficulty tier + team picker) → server-minted session
 * (/api/pet/showdown, engine lives server-side only) → fullscreen cinematic
 * playback via PetShowdownBattle. Rewards are server-owned: the finishing turn's
 * response carries the settled character snapshot, which this screen ADOPTS via
 * updateCharacter (the same pattern as /api/pet/battle-result callers).
 *
 * The two lifted battle signals are deliberately separate (project rule):
 * onFullscreenActiveChange drives chrome hiding only; onBattleActiveChange
 * drives the nav lock/presence and clears the moment the outcome is decided.
 */

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { rememberedCircuitTrial } from '../features/dojo-circuit/client';
import { GameIcon, type GameIconName } from "../components/icons/GameIcon";
import { GameLettering } from "../components/GameLettering";
import "./PetShowdown.css";
import type { Character } from "../types/character";
import type { Pet } from "../types/pet";
import type { Screen } from "../types/core";
import type { PetArenaOpponent } from "../data/pet-arena-opponents";
import { colosseumBlocker, isPetAvailableForColosseum } from "../lib/pet";
import { activeCarriedPetIds } from "../lib/entitlements";
import { adoptShowdownEntrySnapshot, showdownEntryRoster } from "../lib/showdown-entry-roster";
import { petScenicPortraitImage as petCardImage } from "../lib/pet-scenic-portrait";
import { petPvpGearById } from "../data/pet-config";
import { clearPetColosseumPetHint, readPetColosseumPetHint } from "../lib/pet-arena-navigation";
import { useBreedingParentIds } from "../lib/use-breeding-parents";
import { useDailyPetWins } from "../lib/use-daily-pet-wins";
import { SHOWDOWN_ATTRITION_START, SHOWDOWN_DAILY_WIN_CAP, SHOWDOWN_TURN_CAP } from "../../../shared/pet-showdown-contract";
import { prepareShowdown, preloadPetColiseumModels, warmShowdownModels } from "../lib/showdown-entry";
import {
    startShowdown,
    startWandererShowdown,
    submitShowdownTurn,
    forfeitShowdown,
    recoverShowdownSession,
    SHOWDOWN_BENCH_SIZE,
    SHOWDOWN_FORMAT_SIZE,
    showdownTeamSize,
    showdownPartnerLines,
    startArenaBout,
    type ShowdownCommand,
    type ShowdownFormat,
    type ShowdownOpposition,
    type ShowdownStateView,
    type ShowdownTurnResponse,
} from "../lib/pet-showdown-api";
import { PetShowdownBattle } from "../components/LobbyShowdownBattle";
import "../styles/pet-battle-theme.css";

/*
 * Refresh-resume breadcrumb: the server session outlives the tab (45-min KV
 * TTL), so a reload mid-battle picks the fight back up via action:"state".
 *
 * It lives in localStorage, alongside every other resume pointer in the client
 * (`arena.battle.v3.*`, `shinobix:towerRunId`, `storyBoss.battle.v1.*`).
 * sessionStorage dies with the tab, which is precisely the case the breadcrumb
 * exists for — a crash or a closed tab left a live server fight with nothing
 * pointing at it. The stamp bounds the crumb to the session's own TTL and the
 * name binds it to one account, so a shared device never inherits a pointer.
 */
const SESSION_BREADCRUMB_KEY = "showdown.session.v1";
// Mirrors SESSION_TTL_SECONDS in api/pet/showdown.ts: past it the session is
// gone from KV and the crumb is noise.
const SESSION_BREADCRUMB_TTL_MS = 45 * 60 * 1000;

type SessionBreadcrumb = { sessionId: string; petIds: string[]; playerName: string; roadChallenge?: boolean; bout?: "practice" | "arena" };

function readSessionBreadcrumb(playerName: string): SessionBreadcrumb | null {
    try {
        const raw = localStorage.getItem(SESSION_BREADCRUMB_KEY);
        if (!raw) return null;
        const parsed = JSON.parse(raw) as { sessionId?: unknown; petIds?: unknown; playerName?: unknown; roadChallenge?: unknown; bout?: unknown; savedAt?: unknown };
        if (typeof parsed.sessionId !== "string" || !Array.isArray(parsed.petIds)) return null;
        if (parsed.playerName !== playerName) return null;
        if (Date.now() - (Number(parsed.savedAt) || 0) > SESSION_BREADCRUMB_TTL_MS) return null;
        return { sessionId: parsed.sessionId, petIds: parsed.petIds.map(String), playerName,
            roadChallenge: parsed.roadChallenge === true,
            ...(parsed.bout === "practice" || parsed.bout === "arena" ? { bout: parsed.bout } : {}) };
    } catch {
        return null;
    }
}

function writeSessionBreadcrumb(value: SessionBreadcrumb | null): void {
    try {
        if (value) localStorage.setItem(SESSION_BREADCRUMB_KEY, JSON.stringify({ ...value, savedAt: Date.now() }));
        else localStorage.removeItem(SESSION_BREADCRUMB_KEY);
    } catch { /* storage disabled — resume simply won't survive a refresh */ }
}

// Field and bench sizes come from the shared contract — the server validates
// against the same numbers, so the picker can never offer a team the start
// endpoint will reject. Every format carries the same bench.
const FORMATS: { id: ShowdownFormat; label: string; size: number; blurb: string }[] = [
    { id: "1v1", label: "1v1 Duel", size: SHOWDOWN_FORMAT_SIZE["1v1"], blurb: "One pet on the field and two in reserve, so switching matters most." },
    { id: "2v2", label: "2v2 Showdown", size: SHOWDOWN_FORMAT_SIZE["2v2"], blurb: "Two pets on the field and two in reserve. Pairs can combo and focus one target." },
    { id: "3v3", label: "3v3 Rumble", size: SHOWDOWN_FORMAT_SIZE["3v3"], blurb: "Three pets on the field and two in reserve." },
];

// GameIcon is already on the entry path (MobileNav), so reusing it from this
// lazy screen costs nothing new — and it keeps the lobby in the same drawn
// language as the battle HUD instead of three OS emoji.
//
// SPARRING leads, and is the default, because it is the answer to the question
// a player actually arrives with: give me a fight worth practising against, now.
// The three tiers below it are the deliberate choice — rarity-matched opponents,
// held level after level — and they stay for the player drilling one matchup.
const TIERS: { id: ShowdownOpposition; label: string; icon: GameIconName; blurb: string }[] = [
    { id: "sparring", label: "Sparring", icon: "dice", blurb: "Random rivals matched to your pets’ levels, rarities, Growth Points and traits." },
    { id: "scrapper", label: "Scrapper", icon: "paw", blurb: "Rarity-matched rivals with lighter training and impulsive tactics." },
    { id: "warrior", label: "Warrior", icon: "sword", blurb: "Rarity-matched rivals with trained tactics and a combat trait." },
    { id: "champion", label: "Champion", icon: "medal", blurb: "Rarity-matched rivals with expert tactics, traits and battle gear." },
];

export function PetShowdown({ character, updateCharacter, setScreen, sharedImages, onBattleActiveChange, onFullscreenActiveChange, bout = "practice", pendingWanderer, onPendingWandererStarted, onVersionedCharacter }: {
    character: Character;
    /** Which kind of bout this screen opens.
     *
     *  "practice" — you pick the tier and fight without limit. Pays nothing.
     *  "arena"    — the Coliseum's reward loop: the ARENA matches you, the
     *               daily win cap applies, and a win pays. No tier picker,
     *               because a chosen tier on a paying path is a difficulty
     *               slider bolted to a faucet (the server derives it and would
     *               ignore one anyway). */
    bout?: "practice" | "arena";
    pendingWanderer?: PetArenaOpponent | null;
    onPendingWandererStarted?: () => void;
    onVersionedCharacter?: (next: Character, version: number) => boolean;
    updateCharacter: (next: Character) => void;
    setScreen: (screen: Screen) => void;
    sharedImages: Record<string, string>;
    onBattleActiveChange?: (active: boolean) => void;
    onFullscreenActiveChange?: (active: boolean) => void;
}) {
    const breedingPetIds = useBreedingParentIds(character);
    const paidWins = useDailyPetWins(character);
    const atLimit = bout === "arena" && paidWins >= SHOWDOWN_DAILY_WIN_CAP;
    const carriedPetIds = useMemo(() => new Set(activeCarriedPetIds(character)), [character]);
    // Default to a format the roster can actually FIELD. The starter grants
    // exactly one pet, so an unconditional "2v2" default meant a brand-new
    // player's first frame of the flagship mode was a gold button that did
    // nothing when pressed, with nothing on screen saying why.
    const [format, setFormat] = useState<ShowdownFormat>(() => {
        const ready = (character.pets ?? []).filter((pet) => (
            carriedPetIds.has(pet.id) && isPetAvailableForColosseum(pet, breedingPetIds)
        )).length;
        return ready >= 2 ? "2v2" : "1v1";
    });
    const [tier, setTier] = useState<ShowdownOpposition>("sparring");
    const [rosterIds, setSelected] = useState<string[]>(() => {
        if (bout !== "arena") return [];
        const hintedPetId = readPetColosseumPetHint();
        const hintedPet = character.pets.find((pet) => pet.id === hintedPetId);
        if (!hintedPet
            || !carriedPetIds.has(hintedPet.id)
            || !isPetAvailableForColosseum(hintedPet, breedingPetIds)) return [];
        return [hintedPet.id];
    });
    useEffect(() => {
        if (bout === "arena") clearPetColosseumPetHint();
    }, [bout]);
    /* Two beats, because the wait now has two causes and they fail differently:
     * "matching" is the server picking your opposition, "taking-the-field" is
     * their models loading. A single spinner across both makes the second look
     * like the first has hung. */
    const [starting, setStarting] = useState<false | "matching" | "fielding">(false);
    const launching = useRef(false);
    const [error, setError] = useState<string | null>(null);
    const [battle, setBattle] = useState<{ state: ShowdownStateView; key: number } | null>(null);
    const [recovery, setRecovery] = useState<true | string | null>(() => !pendingWanderer?.wanderer && readSessionBreadcrumb(character.name) ? true : null);
    const [recoveryAttempt, setRecoveryAttempt] = useState(0);
    const [recoveryNotice, setRecoveryNotice] = useState<string | null>(null);
    const [forfeitStatus, setForfeitStatus] = useState({ pending: false, error: null as string | null });
    const battleKey = useRef(1);
    const [roadChallenge, setRoadChallenge] = useState(() => Boolean(
        pendingWanderer?.wanderer || (bout === "arena" && readSessionBreadcrumb(character.name)?.roadChallenge),
    ));
    const roadLaunchId = useRef<string | null>(null);
    const mounted = useRef(false);
    useEffect(() => {
        mounted.current = true;
        return () => { mounted.current = false; };
    }, []);

    const size = FORMATS.find((f) => f.id === format)?.size ?? 2;
    const maxTeam = showdownTeamSize(format);
    const pets = useMemo(() => character.pets ?? [], [character.pets]);

    const busyReason = useCallback((pet: Pet): string | null => {
        if (!carriedPetIds.has(pet.id)) return "Resting in Sanctuary";
        return colosseumBlocker(pet, breedingPetIds);
    }, [breedingPetIds, carriedPetIds]);

    /** Pets available for combat; training continues while they fight. */
    const available = useMemo(() => pets.filter((p) => !busyReason(p)), [pets, busyReason]);

    // Only the picker follows current availability. A sealed battle must keep
    // its own lineup, including when a fresh save changes the carried roster.
    const selected = useMemo(() => battle || starting
        ? rosterIds
        : rosterIds.filter(id => available.some(pet => pet.id === id)).slice(0, maxTeam),
    [available, battle, maxTeam, rosterIds, starting]);

    const selectedPets = useMemo(
        () => selected.map((id) => pets.find((p) => p.id === id)).filter(Boolean) as Pet[],
        [selected, pets],
    );

    // Pairs that power each other up when fielded together (partner bonds).
    const partnerLines = useMemo(
        () => showdownPartnerLines(selectedPets.map((p) => ({ name: p.nickname || p.name, role: p.role, element: p.element }))),
        [selectedPets],
    );

    // Warm the GLB + atlas caches while the player is still picking.
    useEffect(() => {
        // A failed warm-up only means the battle loads the model itself.
        if (selectedPets.length) void preloadPetColiseumModels(selectedPets).catch(() => undefined);
    }, [selectedPets]);

    // Lifted-signal lifecycle: fullscreen while the battle overlay is mounted;
    // "unresolved battle" only until the outcome lands (or the player concedes).
    const setSignals = useCallback((fullscreen: boolean, unresolved: boolean) => {
        onFullscreenActiveChange?.(fullscreen);
        onBattleActiveChange?.(unresolved);
    }, [onFullscreenActiveChange, onBattleActiveChange]);
    useEffect(() => () => setSignals(false, false), [setSignals]);

    const adoptSettlement = useCallback((settlement?: ShowdownTurnResponse | null) => {
        const next = settlement?.character as Character | undefined;
        if (!next || typeof next !== "object") return;
        if (onVersionedCharacter && Number.isSafeInteger(settlement?._saveVersion)) {
            onVersionedCharacter(next, settlement!._saveVersion!);
        } else updateCharacter(next);
    }, [onVersionedCharacter, updateCharacter]);

    // Retain the pointer until the server confirms expiry or a terminal receipt.
    // An unavailable state endpoint must never look like an abandoned fight.
    useEffect(() => {
        if (pendingWanderer?.wanderer) return;
        const crumb = readSessionBreadcrumb(character.name);
        if (!crumb) return;
        let cancelled = false;
        void (async () => {
            if (crumb.bout && crumb.bout !== bout) {
                setScreen(crumb.bout === "arena" ? "petColiseum" : "petShowdown");
                return;
            }
            prepareShowdown();
            const recovered = await recoverShowdownSession(character.name, crumb.sessionId);
            if (cancelled) return;
            if ("error" in recovered) { setRecovery(recovered.error); return; }
            if ("expired" in recovered) {
                writeSessionBreadcrumb(null);
                setRecovery(null);
                setError("Your saved pet battle has expired.");
                if (crumb.roadChallenge) setScreen("worldMap");
                return;
            }
            const { state, settlement } = recovered;
            if (!state.finished) {
                if (crumb.roadChallenge) setRoadChallenge(true);
                const sealedRoster = showdownEntryRoster(state, character.pets);
                setSignals(true, true);
                await warmShowdownModels(state, sealedRoster.pets);
                if (cancelled) return;
                setFormat(state.format);
                setSelected(sealedRoster.petIds);
                writeSessionBreadcrumb({ ...crumb, petIds: sealedRoster.petIds });
                setBattle({ state, key: battleKey.current++ });
                setRecovery(null);
                return;
            }
            adoptSettlement(settlement);
            writeSessionBreadcrumb(null);
            setRecovery(null);
            setSignals(false, false);
            setRecoveryNotice(`Your pet battle ${state.outcome === "win" ? "victory" : "defeat"} is saved.`);
            if (crumb.roadChallenge) setScreen("worldMap");
        })();
        return () => { cancelled = true; };
        // Restore on mount or explicit retry, never on a character refresh.
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [recoveryAttempt]);

    const togglePet = (pet: Pet) => {
        if (starting || launching.current || busyReason(pet)) return;
        setError(null);
        if (selected.includes(pet.id)) setSelected(selected.filter(id => id !== pet.id));
        else if (selected.length < maxTeam) setSelected([...selected, pet.id]);
    };

    const launch = useCallback(async () => {
        if (launching.current || starting || selected.length < size) return;
        if (selected.some(id => !available.some(pet => pet.id === id))) {
            setError("A teammate is unavailable. Check your roster before the next bout.");
            return;
        }
        launching.current = true;
        try {
            prepareShowdown();
            setStarting("matching");
            setError(null);
            const result = bout === "arena"
                ? await startArenaBout(character.name, format, selected)
                : await startShowdown(character.name, format, tier, selected);
            if ("error" in result) {
                if (!mounted.current) return;
                setError(result.error);
                return;
            }
            // Preserve a real session for resume if navigation wins the request,
            // but do not warm/mount its arena or reactivate fullscreen after exit.
            const sealedRoster = showdownEntryRoster(result.state, character.pets);
            writeSessionBreadcrumb({ sessionId: result.state.sessionId, petIds: sealedRoster.petIds, playerName: character.name, bout });
            // Admission can consume a one-use item. Adopt its committed save before
            // model loading or another autosave can display the pre-entry loadout.
            if ('character' in result) adoptShowdownEntrySnapshot(result, onVersionedCharacter);
            if (!mounted.current) return;
            setSelected(sealedRoster.petIds);
            setFormat(result.state.format);
            // The opponent is only known now, so its models can only be warmed now.
            // Hold the lobby rather than mount into a fight whose other side has no
            // body yet — the CTA names this beat, so the wait is legible.
            setStarting("fielding");
            // A paid retry can recover an older sealed roster. Warm the pets in
            // that response rather than the lobby's new selection.
            await warmShowdownModels(result.state, sealedRoster.pets);
            if (!mounted.current) return;
            setForfeitStatus({ pending: false, error: null });
            setRecoveryNotice(null);
            setBattle({ state: result.state, key: battleKey.current++ });
            setSignals(true, true);
        } finally {
            launching.current = false;
            if (mounted.current) setStarting(false);
        }
    }, [starting, selected, available, size, character.name, character.pets, format, tier, bout, setSignals, onVersionedCharacter]);

    const launchRoadChallenge = async () => {
        const ref = pendingWanderer?.wanderer;
        if (!ref || roadLaunchId.current === ref.id) return;
        roadLaunchId.current = ref.id;
        prepareShowdown();
        setStarting("matching");
        setError(null);
        const result = await startWandererShowdown(character.name, ref);
        if ("error" in result) {
            roadLaunchId.current = null;
            if (mounted.current) { setStarting(false); setError(result.error); }
            return;
        }
        // The kickoff spent this exact road encounter. Adopt its versioned save
        // before another autosave can restore the old cooldown or location.
        onVersionedCharacter?.(result.character as Character, result.saveVersion);
        writeSessionBreadcrumb({ sessionId: result.state.sessionId, petIds: result.petIds, playerName: character.name,
            roadChallenge: true, bout: "arena" });
        // The server has committed the fight. Hold the navigation lock during
        // model loading too, before the fullscreen battle renderer mounts.
        setSignals(true, true);
        onPendingWandererStarted?.();
        if (!mounted.current) return;
        setFormat(result.state.format);
        setSelected(result.petIds);
        setStarting("fielding");
        await warmShowdownModels(result.state, result.petIds
            .map((id) => character.pets.find((pet) => pet.id === id))
            .filter((pet): pet is Pet => Boolean(pet)));
        if (!mounted.current) return;
        setStarting(false);
        setBattle({ state: result.state, key: battleKey.current++ });
    };

    useEffect(() => {
        if (pendingWanderer?.wanderer) void launchRoadChallenge();
        // The pending encounter is one-shot. The server resumes the same session
        // if React mounts this screen twice while its first request is in flight.
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [pendingWanderer?.wanderer?.id, pendingWanderer?.wanderer?.sector]);

    const activeSession = battle?.state.sessionId ?? null;

    const handleSubmitTurn = useCallback(async (commands: ShowdownCommand[], expectedRound: number) => {
        if (!activeSession) return null;
        const response = await submitShowdownTurn(character.name, activeSession, commands, expectedRound);
        if (response && "state" in response) {
            // The server renews its 45-minute session lease on each round.
            // Keep the refresh pointer on the same lease while this fight runs.
            writeSessionBreadcrumb({ sessionId: activeSession, petIds: selected, playerName: character.name,
                bout, ...(roadChallenge ? { roadChallenge: true } : {}) });
        }
        return response;
    }, [character.name, activeSession, selected, roadChallenge, bout]);

    const handleFinished = useCallback((outcome: "win" | "loss", settlement: ShowdownTurnResponse | null) => {
        // Decided: release the nav lock; the fullscreen result panel stays up.
        setSignals(true, false);
        writeSessionBreadcrumb(null);
        void outcome;
        adoptSettlement(settlement);
    }, [setSignals, adoptSettlement]);

    const handleForfeit = useCallback(async () => {
        if (!activeSession || forfeitStatus.pending) return;
        setForfeitStatus({ pending: true, error: null });
        const confirmed = await forfeitShowdown(character.name, activeSession);
        if (!mounted.current) return;
        if (!confirmed) {
            // The last turn may have won even if its reply never reached us.
            const recovered = await recoverShowdownSession(character.name, activeSession);
            if (!mounted.current) return;
            if ("error" in recovered || ("state" in recovered && !recovered.state.finished)) {
                setForfeitStatus({ pending: false, error: "The concession could not be confirmed. Your battle is still saved. Try again." });
                return;
            }
            if ("state" in recovered) {
                adoptSettlement(recovered.settlement);
                setRecoveryNotice(`Your pet battle ${recovered.state.outcome === "win" ? "victory" : "defeat"} is saved.`);
            }
        }
        setForfeitStatus({ pending: false, error: null });
        writeSessionBreadcrumb(null);
        setBattle(null);
        setSignals(false, false);
        if (roadChallenge) setScreen("worldMap");
    }, [activeSession, character.name, setSignals, setScreen, roadChallenge, forfeitStatus.pending, adoptSettlement]);

    const handleExit = useCallback(() => {
        writeSessionBreadcrumb(null);
        setBattle(null);
        setSignals(false, false);
        if (roadChallenge) setScreen("worldMap");
    }, [setSignals, setScreen, roadChallenge]);

    const handleRematch = useCallback(() => {
        setBattle(null);
        setSignals(false, false);
        void launch();
    }, [launch, setSignals]);

    if (recovery) {
        return <div className="showdown-screen pet-battle-theme pet-battle-lobby">
            <div className="showdown-header"><h1>Recovering your pet battle</h1></div>
            {recovery === true ? <p role="status">Checking your saved battle…</p> : <>
                <p className="showdown-error" role="alert">{recovery}</p>
                <button type="button" className="showdown-cta" onClick={() => { setRecovery(true); setRecoveryAttempt((value) => value + 1); }}>Retry battle recovery</button>
                <button type="button" className="showdown-chip" onClick={() => setScreen(roadChallenge ? "worldMap" : "petArena")}>{roadChallenge ? "Return to the road" : "Return to Pet Arena"}</button>
            </>}
        </div>;
    }

    if (roadChallenge && !battle) {
        return <div className="showdown-screen pet-battle-theme pet-battle-lobby">
            <div className="showdown-header">
                <h1>Pet Colosseum Challenge</h1>
                <p className="showdown-tagline">{starting ? "Sending out your pets to meet the beast…" : "The road beast is ready to fight."}</p>
            </div>
            {error && <div className="showdown-error" role="alert">{error}</div>}
            {error && <div className="showdown-launch">
                <button type="button" className="showdown-cta" onClick={() => void launchRoadChallenge()}>Retry challenge</button>
                <button type="button" className="showdown-chip" onClick={() => { onPendingWandererStarted?.(); setScreen("worldMap"); }}>Return to the road</button>
            </div>}
        </div>;
    }

    return (
        <div className="showdown-screen pet-battle-theme pet-battle-lobby">
            <header className="showdown-header menu-painting" data-bout={bout}>
                <button type="button" className="showdown-chip" onClick={() => setScreen("petArena")}>← Pet Arena</button>
                {/* Name the door the player walked through. Both bouts are the
                    same engine, but arriving at a screen headed "Pet Showdown"
                    after pressing "Training Grounds" reads as having landed
                    somewhere else. */}
                <h1><GameLettering text={bout === "arena" ? "The Colosseum" : "Training Grounds"} /></h1>
                <p className="showdown-tagline">{bout === "arena"
                    ? `The arena picks your opponent. Equipped battle items are used up when the bout begins. Paid wins today ${paidWins}/${SHOWDOWN_DAILY_WIN_CAP}.`
                    : "Practice with your companions as often as you like. Sparring has no entry cost or rewards."}</p>
            </header>

            <div className="showdown-config">
                <div className="showdown-config-block">
                    <h2>Format</h2>
                    <div className="showdown-choice-row">
                        {FORMATS.map((f) => (
                            <button
                                key={f.id}
                                type="button"
                                disabled={!!starting}
                                aria-pressed={format === f.id}
                                className={`showdown-choice ${format === f.id ? "active" : ""}`}
                                onClick={() => {
                                    setFormat(f.id);
                                    setSelected(selected.slice(0, showdownTeamSize(f.id)));
                                }}
                            >
                                <span className="showdown-choice-label">{f.label}</span>
                                <span className="showdown-choice-blurb">{f.blurb}</span>
                            </button>
                        ))}
                    </div>
                </div>
                {/* The tier picker is PRACTICE-only. On the paying path the arena
                    matches you — the server derives the tier from the team you
                    bring and ignores anything sent — so offering the control
                    here would promise a choice that does not exist. */}
                {bout === "practice" && <div className="showdown-config-block">
                    <h2>Opposition</h2>
                    <div className="showdown-choice-row">
                        {TIERS.map((t) => (
                            <button
                                key={t.id}
                                type="button"
                                disabled={!!starting}
                                aria-pressed={tier === t.id}
                                className={`showdown-choice ${t.id === "sparring" ? "featured" : ""} ${tier === t.id ? "active" : ""}`}
                                onClick={() => setTier(t.id)}
                            >
                                <span className="showdown-choice-label"><GameIcon name={t.icon} size={15} /> {t.label}</span>
                                <span className="showdown-choice-blurb">{t.blurb}</span>
                            </button>
                        ))}
                    </div>
                    {/* Say what a level-matched draw actually means, because the
                        roster it matches is right below and the player can see
                        the numbers being promised. */}
                    {tier === "sparring" && (
                        <p className="showdown-choice-note">
                            Each opponent matches the level of the pet it faces, across the {SHOWDOWN_FORMAT_SIZE[format]} active pets and their reserves.
                            Training Grounds is free, has no daily limit, and awards no rewards.
                        </p>
                    )}
                </div>}
            </div>

            {/* The rules the battle never gets a chance to teach — especially
                attrition, which closes long fights and is never stated in the
                battle UI until its banner is already up. */}
            <details className="showdown-rules">
                <summary>How a Showdown works</summary>
                <ul>
                    <li><b>Elements:</b> Fire &gt; Wind &gt; Lightning &gt; Earth &gt; Water &gt; Fire.
                        Attacking the element you beat deals <b>×1.5</b>; attacking the one that
                        beats you deals <b>×0.75</b>. Your own-element techniques carry a
                        <b> same-type bonus</b>; the neutral Tackle skips the wheel both
                        ways, so it is the safe hit in a bad matchup.</li>
                    <li><b>Physical &amp; Special:</b> contact techniques roll Attack against
                        Defense; elemental casts roll the pet's Special side, which follows its
                        role. <b>Synergy</b>: elemental techniques name a partner element, and a
                        fielded ally of it empowers the cast.</li>
                    <li><b>Conditions:</b> a pet holds two at a time; a third pushes the oldest
                        off. Fire thaws freeze, frost smothers burn. Shields sit outside the
                        limit.</li>
                    <li><b>Progression:</b> start with Tackle and a restrained species attack.
                        Role utility unlocks at 5, advanced offense at 10, and the signature at 20.
                        Species upgrades at 30, 50 and 75 replace earlier variants.
                        Levels 76–100 continue stat growth.</li>
                    <li><b>Stamina:</b> your role sets the visible pool, with a small bounded
                        contribution from Guard investment. Strong attacks and sustain cost more;
                        Rest recovers stamina and heals no HP. Healing and shielding have reuse
                        windows, shown on each move.</li>
                    <li><b>Overdraft:</b> you may cast a move you cannot afford: it still fires,
                        but the pet <b>bleeds HP</b> for the shortfall and <b>loses its next
                        action</b>.</li>
                    <li><b>Hold:</b> the heaviest techniques and signatures need a round or two in
                        battle before they come online.</li>
                    <li><b>Response window:</b> extreme direct hits are softened after offense,
                        defense and battle effects are applied. Guard, shields and switching offer
                        counterplay. Focus fire and lingering damage can still finish a wounded pet.</li>
                    <li><b>Turn order:</b> switches happen first, then Guard and protection.
                        Other actions use speed × move priority; haymakers and signatures swing late.</li>
                    <li><b>Signature:</b> unlocked at level 20, with meter and battle readiness
                        required before casting. Dealing and taking damage build charge. Casting
                        spends the full bar. Mark, Empower or favorable weather visibly prepare a
                        stronger hit; level 75 mastery rewards that preparation. Guard and shields
                        reduce the hit further.</li>
                    <li><b>Sealed rules:</b> your roster, level, equipment and earned moves are
                        fixed when you enter. Happiness affects adventure summons and training,
                        while Colosseum stats do not use it.</li>
                    <li><b>Judging after {SHOWDOWN_TURN_CAP} rounds.</b> From round {SHOWDOWN_ATTRITION_START},
                        fielded pets lose HP each round and healing fades. Reserves avoid this damage.
                        Judges count surviving pets first, then add up their remaining HP percentages,
                        then their stamina percentages. If still tied, the judges draw lots to pick the winner.</li>
                </ul>
            </details>

            <div className="showdown-roster-block">
                <h2>
                    Your team: pick {size} (plus up to {SHOWDOWN_BENCH_SIZE} bench)
                    {selected.length ? ` · ${selected.length}/${maxTeam}` : ""}
                </h2>
                {pets.length === 0 && (
                    <p className="showdown-empty">You have no companions yet. Befriend a wild pet out in the world first!</p>
                )}
                <div className="showdown-roster">
                    {pets.map((pet) => {
                        const busy = busyReason(pet);
                        const order = selected.indexOf(pet.id);
                        return (
                            <button
                                key={pet.id}
                                type="button"
                                disabled={!!starting || !!busy || (order < 0 && selected.length >= maxTeam)}
                                aria-pressed={order >= 0}
                                className={`showdown-roster-card ${order >= 0 ? "picked" : ""} ${busy ? "busy" : ""}`}
                                onClick={() => togglePet(pet)}
                            >
                                {order >= 0 && (
                                    <span className="showdown-roster-order">
                                        {order < size ? order + 1 : "B"}
                                    </span>
                                )}
                                <img src={petCardImage(pet, sharedImages)} alt="" loading="lazy" />
                                <span className="showdown-roster-name">{pet.nickname || pet.name}</span>
                                <span className="showdown-roster-sub">Lv {pet.level}{pet.element && pet.element !== "None" ? ` · ${pet.element}` : ""}</span>
                                {/* Team-building happens HERE, so the trait and
                                    gear that decide a fight belong on the picker. */}
                                {(pet.trait || pet.loadout?.pvp) && (
                                    <span className="showdown-roster-kit">
                                        {pet.trait && <em title="Trait">{pet.trait}</em>}
                                        {petPvpGearById(pet.loadout?.pvp) && (
                                            <em className="gear" title={petPvpGearById(pet.loadout?.pvp)?.desc}>
                                                {petPvpGearById(pet.loadout?.pvp)?.name}
                                            </em>
                                        )}
                                    </span>
                                )}
                                {busy && <span className="showdown-roster-busy">{busy}</span>}
                            </button>
                        );
                    })}
                </div>
                {size > 1 && partnerLines.length > 0 && (
                    <p className="showdown-launch-hint" role="note">
                        <strong>Partners when fielded together:</strong> {partnerLines.join(" ")}
                    </p>
                )}
            </div>

            {atLimit && (
                <p className="showdown-launch-hint" role="status">
                    Paid wins reset at 00:00 UTC. You can resume an existing bout or{" "}
                    <button type="button" disabled={!!starting} className="showdown-linkish" onClick={() => setScreen("petShowdown")}>
                        practice in Training Grounds
                    </button>.
                </p>
            )}
            {error && <div className="showdown-error" role="alert">{error}</div>}
            {recoveryNotice && <p role="status">{recoveryNotice}</p>}

            <div className="showdown-launch">
                <button
                    type="button"
                    className="showdown-cta"
                    disabled={selected.length < size || starting !== false}
                    onClick={() => void launch()}
                >
                    {starting === "matching" ? "Summoning your opponents…"
                        : starting === "fielding" ? "Taking the field…"
                            : `Enter the ${format} Showdown`}
                </button>
                {/* A disabled CTA must always say what would enable it. */}
                {!starting && selected.length < size && (
                    <p className="showdown-launch-hint">
                        {available.length < size
                            ? <>You need {size} ready {size === 1 ? "companion" : "companions"} for {format}
                                {available.length > 0 && FORMATS.some((f) => f.size <= available.length) && (
                                    <> — <button
                                        type="button"
                                        className="showdown-linkish"
                                        onClick={() => setFormat(FORMATS.filter((f) => f.size <= available.length).slice(-1)[0].id)}
                                    >switch to {FORMATS.filter((f) => f.size <= available.length).slice(-1)[0].label}</button></>
                                )}.</>
                            : <>Pick {size - selected.length} more from your roster to begin.</>}
                    </p>
                )}
            </div>

            {battle && (
                <PetShowdownBattle
                    key={battle.key}
                    initialState={battle.state}
                    playerPets={selectedPets}
                    sharedImages={sharedImages}
                    submitTurn={handleSubmitTurn}
                    onForfeit={handleForfeit}
                    forfeitStatus={forfeitStatus}
                    inputLocked={forfeitStatus.pending}
                    onFinished={handleFinished}
                    onExit={handleExit}
                    onRematch={handleRematch}
                    hideRematch={roadChallenge}
                    exitLabel={roadChallenge ? "Return to the road" : undefined}
                    eventLabel={!roadChallenge && rememberedCircuitTrial(character.name) === 'pets' ? 'Dojo Circuit' : undefined}
                    resultNote={!roadChallenge && rememberedCircuitTrial(character.name) === 'pets' ? outcome => outcome === 'win' ? 'Return to the Circuit scribe to record a qualifying rewarded victory.' : 'Your Circuit trial remains open. Try again when you are ready.' : undefined}
                />
            )}
        </div>
    );
}
