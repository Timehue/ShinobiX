import { GameLettering } from "../components/GameLettering";
import { useCallback, useEffect, useEffectEvent, useLayoutEffect, useMemo, useRef, useState, type CSSProperties } from "react";
import type { BattleHistoryEntry, Character, VersionedCharacterCommit } from "../types/character";
import { visiblePoll } from "../lib/poll";
import type { Pet } from "../types/pet";
import type { Screen } from "../types/core";
import { BattleTowerFight } from "./BattleTowerFight";
import { PetShowdownBattle } from "../components/LobbyShowdownBattle";
import { activeCarriedPetIds } from "../lib/entitlements";
import { useBreedingParentIds } from "../lib/use-breeding-parents";
import { isPetAvailableForColosseum } from "../lib/pet";
import { petScenicPortraitImage as petCardImage } from "../lib/pet-scenic-portrait";
import { prepareShowdown, warmShowdownModels } from "../lib/showdown-entry";
import { recoverShowdownSession, forfeitShowdown, submitShowdownTurn, type ShowdownCommand, type ShowdownStateView, type ShowdownTurnResponse } from "../lib/pet-showdown-api";
import { fetchTowerState, TowerStateApiError, type TowerHostLoadout, type TowerSession } from "../lib/towers-api";
import { setTowerFightRunId, towerFightRunKey } from "../lib/screen-guards";
import {
    confirmedPursuitTurn,
    fetchWorldCrisis80,
    isPursuitPack,
    isReckoningDefense,
    settleWorldCrisis80Combat,
    startWorldCrisis80Combat,
    startWorldCrisis80PetBattle,
} from "../lib/world-crisis-80";
import {
    WORLD_CRISIS_80_TITLE,
    WORLD_CRISIS_80_VILLAGES,
    isWorldCrisis80Village,
    worldCrisis80EncounterForVillage,
    worldCrisis80PhaseLabel,
    type WorldCrisis80Projection,
    type WorldCrisis80Village,
} from "../../../shared/world-crisis-80";
import stormveilArt from "../assets/map-landmarks/stormveil.webp";
import ashenLeafArt from "../assets/map-landmarks/ashen-leaf.webp";
import frostfangArt from "../assets/map-landmarks/frostfang.webp";
import moonshadowArt from "../assets/map-landmarks/moonshadow.webp";
import hollowGateMark from "../assets/map-landmarks/hollow-gate.webp";
import reckoningOutskirtsArt from "../assets/world-crisis-80/reckoning-outskirts.webp";
import collectionCellArt from "../assets/world-crisis-80/collection-cell-lineup.webp";
import pursuitPackArt from "../assets/world-crisis-80/pursuit-pack.webp";
import { artBackdropStyle } from "../lib/card-art-backdrop";
import "../styles/art-backdrop.css";
import "./WorldCrisisTabs.css";
import "./WorldCrisis80.css";

const VILLAGE_ART: Record<WorldCrisis80Village, string> = {
    "Stormveil Village": stormveilArt,
    "Ashen Leaf Village": ashenLeafArt,
    "Frostfang Village": frostfangArt,
    "Moonshadow Village": moonshadowArt,
};
const towerCrumbKey = (name: string) => `worldCrisis80.tower.v1.${name.trim().toLowerCase()}`;
const petCrumbKey = (name: string) => `worldCrisis80.pet.v1.${name.trim().toLowerCase()}`;
const enemyRoleLabel = (role: "vanguard" | "skirmisher" | "controller") => role === "skirmisher" ? "hunter" : role === "controller" ? "assessor" : role;

function readCrumb(key: string): { id: string; petIds?: string[] } | null {
    try {
        const parsed = JSON.parse(localStorage.getItem(key) ?? "null") as { id?: unknown; petIds?: unknown } | null;
        return parsed && typeof parsed.id === "string" && parsed.id.trim()
            ? { id: parsed.id, petIds: Array.isArray(parsed.petIds) ? parsed.petIds.map(String) : undefined }
            : null;
    } catch { return null; }
}
function writeCrumb(key: string, value: { id: string; petIds?: string[] } | null) {
    try { if (value) localStorage.setItem(key, JSON.stringify(value)); else localStorage.removeItem(key); } catch { /* best effort */ }
}
function requestId(): string {
    try { return `crisis_${crypto.randomUUID().replace(/-/g, "")}`; }
    catch { return `crisis_${Date.now()}_${Math.random().toString(36).slice(2)}`; }
}
function openWorldNews(setScreen: (screen: Screen) => void) {
    try { sessionStorage.setItem("hall.initialTab", "news"); } catch { /* best effort */ }
    setScreen("hallOfLegends");
}

export function WorldCrisis80({
    character,
    setScreen,
    sharedImages,
    hostLoadout,
    onVersionedCharacter,
    onRecordBattle,
    onSwitch,
}: {
    character: Character;
    setScreen: (screen: Screen) => void;
    sharedImages: Record<string, string>;
    hostLoadout?: TowerHostLoadout;
    onVersionedCharacter?: VersionedCharacterCommit;
    onRecordBattle?: (entry: BattleHistoryEntry) => void;
    onSwitch: () => void;
}) {
    const village = isWorldCrisis80Village(character.village) ? character.village : "Stormveil Village";
    const encounter = worldCrisis80EncounterForVillage(village);
    const [crisis, setCrisis] = useState<WorldCrisis80Projection | null>(null);
    const [towerSession, setTowerSession] = useState<TowerSession | null>(null);
    const [towerRecovery, setTowerRecovery] = useState(() => readCrumb(towerCrumbKey(character.name))?.id ?? "");
    const [petSession, setPetSession] = useState<ShowdownStateView | null>(null);
    const [petTeamIds, setPetTeamIds] = useState<string[]>(() => readCrumb(petCrumbKey(character.name))?.petIds ?? []);
    const [petRecovery, setPetRecovery] = useState(() => readCrumb(petCrumbKey(character.name)));
    const [selectedPets, setSelectedPets] = useState<string[]>([]);
    const [launching, setLaunching] = useState<"shinobi" | "companion" | "">("");
    const [error, setError] = useState("");
    const [offline, setOffline] = useState(false);
    const [forfeitStatus, setForfeitStatus] = useState<{ pending: boolean; error: string | null }>({ pending: false, error: null });
    const mounted = useRef(false);
    const command = useRef(false);
    const boardRead = useRef(0);
    const deploymentId = useRef("");
    const owner = character.name;
    useLayoutEffect(() => {
        mounted.current = true;
        boardRead.current++;
        return () => { mounted.current = false; };
    }, []);

    const refresh = useCallback(async (fresh = false) => {
        const id = ++boardRead.current;
        const next = await fetchWorldCrisis80({ fresh });
        if (!mounted.current || id !== boardRead.current) return;
        setOffline(!next);
        if (next) setCrisis(old => old && old.runId === next.runId && old.revision > next.revision ? old : next);
    }, []);
    useEffect(() => {
        const start = window.setTimeout(() => { void refresh(true); }, 0);
        const stop = visiblePoll(() => { void refresh(); }, 12_000);
        return () => { window.clearTimeout(start); stop(); };
    }, [refresh]);

    const breeding = useBreedingParentIds(character);
    const carried = useMemo(() => new Set(activeCarriedPetIds(character)), [character]);
    const availablePets = useMemo(() => character.pets.filter((pet) => carried.has(pet.id) && isPetAvailableForColosseum(pet, breeding)), [character.pets, carried, breeding]);
    const battlePets = useMemo(() => petTeamIds.map((id) => character.pets.find((pet) => pet.id === id)).filter(Boolean) as Pet[], [petTeamIds, character.pets]);
    const local = crisis?.villages[village];
    const active = crisis?.status === "active" && local?.attackersActive === true;

    const readyTeam = selectedPets.filter(id => availablePets.some(pet => pet.id === id));

    async function deploy(front: "shinobi" | "companion", request: () => Promise<void>) {
        if (!mounted.current || command.current) return;
        command.current = true;
        setLaunching(front);
        setError("");
        try { await request(); }
        catch (cause) {
            if (mounted.current) setError(cause instanceof Error ? cause.message : "The deployment could not be confirmed. Please retry.");
        } finally {
            command.current = false;
            if (mounted.current) setLaunching("");
        }
    }
    function showShinobi(session: TowerSession) {
        if (!mounted.current) return;
        setTowerRecovery(session.runId);
        setTowerFightRunId(session.runId);
        setTowerSession(session);
    }
    function launchShinobi() {
        if (!active || towerRecovery) return;
        return deploy("shinobi", async () => {
            deploymentId.current ||= requestId();
            const started = await startWorldCrisis80Combat({
                playerName: owner, sourceId: encounter.sourceId, requestId: deploymentId.current, hostLoadout,
            });
            deploymentId.current = "";
            writeCrumb(towerCrumbKey(owner), { id: started.runId });
            showShinobi(started.session);
        });
    }
    function resumeShinobi() {
        if (!towerRecovery) return;
        return deploy("shinobi", async () => {
            try {
                const session = await fetchTowerState(towerRecovery, owner);
                if (!isReckoningDefense(session, towerRecovery, owner)) throw new Error("That battlefield is not a ledger defense.");
                showShinobi(session);
            } catch (cause) {
                // A 404 can also mean the arena is still being published.
                if (mounted.current && cause instanceof TowerStateApiError && cause.status === 404 && cause.errorCode === "run-unavailable") {
                    clearTowerResult();
                }
                throw cause;
            }
        });
    }
    async function showPack(state: ShowdownStateView) {
        const ids = state.player.map(pet => pet.id);
        const team = character.pets.filter(pet => ids.includes(pet.id));
        if (!state.finished) await warmShowdownModels(state, team);
        if (!mounted.current) return;
        setPetTeamIds(ids);
        setForfeitStatus({ pending: false, error: null });
        if (!state.finished) setTowerFightRunId(`wcr80pet:${state.sessionId}`);
        setPetSession(state);
    }
    function launchCompanions() {
        if (!active || readyTeam.length !== 3 || petRecovery) return;
        return deploy("companion", async () => {
            prepareShowdown();
            const started = await startWorldCrisis80PetBattle({ playerName: owner, sourceId: encounter.petSourceId, petIds: readyTeam });
            const saved = { id: started.state.sessionId, petIds: readyTeam };
            writeCrumb(petCrumbKey(owner), saved);
            if (!mounted.current) return;
            setPetRecovery(saved);
            await showPack(started.state);
        });
    }
    function applyTurn(result: ShowdownTurnResponse, team: string[]) {
        if (!confirmedPursuitTurn(result, team)) return false;
        if (result.character && onVersionedCharacter && !onVersionedCharacter(result.character as Character, result._saveVersion)) return false;
        return true;
    }
    async function submitTurn(commands: ShowdownCommand[], expectedRound: number) {
        if (!petSession || command.current) return null;
        const result = await submitShowdownTurn(owner, petSession.sessionId, commands, expectedRound);
        if (!mounted.current || (result && "state" in result && !applyTurn(result, petTeamIds))) return null;
        return result;
    }
    function clearTowerResult() {
        if (!mounted.current) return;
        if (readCrumb(towerCrumbKey(owner))?.id === towerRecovery) writeCrumb(towerCrumbKey(owner), null);
        if (towerFightRunKey() === towerRecovery) setTowerFightRunId(null);
        setTowerRecovery("");
        setTowerSession(null);
        void refresh(true);
    }
    function recordPackResult(id: string) {
        if (!mounted.current) return;
        if (readCrumb(petCrumbKey(owner))?.id === id) writeCrumb(petCrumbKey(owner), null);
        if (towerFightRunKey() === `wcr80pet:${id}`) setTowerFightRunId(null);
        setPetRecovery(null);
        void refresh(true);
    }
    function clearPetResult() {
        if (!mounted.current) return;
        const id = petSession?.sessionId ?? petRecovery?.id;
        if (id) recordPackResult(id);
        setPetSession(null);
        setPetTeamIds([]);
    }
    async function restorePack(id: string, ids: string[] | undefined, afterConcession = false) {
        const restored = await recoverShowdownSession(owner, id, state => isPursuitPack(state, ids));
        if (!mounted.current) return;
        if ("error" in restored) throw new Error(restored.error);
        if ("expired" in restored) {
            clearPetResult();
            setError("That pursuit pack battle has expired.");
            return;
        }
        if (restored.settlement) {
            if (!applyTurn(restored.settlement, ids ?? [])) throw new Error("The companion defense result could not be confirmed. Please retry.");
            recordPackResult(id);
        } else if (afterConcession) {
            throw new Error("The concession could not be recorded. Retry or keep fighting.");
        }
        await showPack(restored.state);
    }
    function resumeCompanions() {
        if (!petRecovery) return;
        return deploy("companion", async () => {
            prepareShowdown();
            await restorePack(petRecovery.id, petRecovery.petIds);
        });
    }
    async function concede() {
        if (!petSession || command.current) return;
        command.current = true;
        setForfeitStatus({ pending: true, error: null });
        try {
            const confirmed = await forfeitShowdown(owner, petSession.sessionId);
            if (!mounted.current) return;
            if (confirmed) clearPetResult();
            else await restorePack(petSession.sessionId, petTeamIds, true);
        } catch (cause) {
            if (mounted.current) setForfeitStatus({ pending: false, error: cause instanceof Error ? cause.message : "Please retry the concession." });
        } finally { command.current = false; }
    }

    // A new save can replace character.pets during a turn. Recover on screen entry
    // only, or that update could reopen the previous round over the current one.
    const resumeOnEntry = useEffectEvent(() => {
        if (towerRecovery) void resumeShinobi();
        else if (petRecovery) void resumeCompanions();
    });
    useEffect(() => {
        const timer = window.setTimeout(() => resumeOnEntry(), 0);
        return () => window.clearTimeout(timer);
    }, [owner]);

    if (towerSession) return (
        <BattleTowerFight
            character={character}
            onVersionedCharacter={onVersionedCharacter}
            sharedImages={sharedImages}
            hostLoadout={hostLoadout}
            runId={towerSession.runId}
            initialSession={towerSession}
            onRecordBattle={onRecordBattle}
            settleFn={settleWorldCrisis80Combat}
            settleOnAnyDone
            onLeaveActive={() => {
                if (towerFightRunKey() === towerSession.runId) setTowerFightRunId(null);
                setTowerSession(null);
            }}
            onExit={clearTowerResult}
        />
    );
    if (petSession) return (
        <PetShowdownBattle
            key={petSession.sessionId + (petSession.finished ? "-result" : "")}
            initialState={petSession}
            playerPets={battlePets}
            sharedImages={sharedImages}
            submitTurn={submitTurn}
            onForfeit={concede}
            forfeitStatus={forfeitStatus}
            onFinished={() => recordPackResult(petSession.sessionId)}
            hideRematch
            onExit={clearPetResult}
            onRematch={clearPetResult}
        />
    );

    const locked = crisis?.status === "armed" || crisis?.status === "dormant";
    const resolved = crisis?.status === "resolved";
    return (
        <section className={`reckoning reckoning--${crisis?.status ?? "loading"}`} aria-labelledby="reckoning-title">
            <nav className="crisis-chronicle-tabs" aria-label="World crisis chronicle">
                <button type="button" onClick={onSwitch}>Level 37 · Fourfold Breach</button>
                <button type="button" className="is-active" aria-current="page">Level 80 · Hollow Gate Reckoning</button>
            </nav>
            <header className="reckoning__header">
                <button type="button" className="reckoning__back" onClick={() => setScreen("village")}>← Village</button>
                <div><span>Server-wide reckoning · Four witness ledgers</span><h1 id="reckoning-title"><GameLettering text={WORLD_CRISIS_80_TITLE} /></h1><p>Harrow traced four village bargains to one Sunken Court lattice. The first new level-80 record made those reports agree, and Hollow Gate’s human agents moved to collect the evidence.</p></div>
                <button type="button" className="reckoning__news" onClick={() => openWorldNews(setScreen)}>Watch world news</button>
            </header>
            <div className="reckoning__status" role="status" aria-live="polite">
                <span>{crisis ? worldCrisis80PhaseLabel(crisis.phase) : "Reconciling witnesses"}</span>
                <strong>{crisis ? `${crisis.globalProgressPercent}% CLAIMS BROKEN` : "CONNECTING"}</strong>
                {crisis?.awakenedBy && <small>{crisis.awakenedBy} became the first level-{crisis.triggerLevel} witness</small>}
            </div>
            {offline && <div className="reckoning__error" role="alert">The four witness relays could not be reached. <button type="button" onClick={() => void refresh(true)}>Retry signal</button></div>}
            {error && <div className="reckoning__error" role="alert">{error}</div>}

            <div className="reckoning__layout">
                <div className="reckoning__outskirts" style={{ "--reckoning-art": `url(${reckoningOutskirtsArt})`, "--collection-art": `url(${collectionCellArt})` } as CSSProperties}>
                    <div className="reckoning__ledger">
                        <span aria-hidden="true">四</span><div className="reckoning__ledger-marks" aria-hidden="true"><img src={hollowGateMark} alt="" /><img src={VILLAGE_ART[village]} alt="" /></div><strong>{encounter.ledgerName}</strong><small>{local?.integrityPercent ?? 24}% WITNESS INTEGRITY</small>
                    </div>
                    {encounter.triad.map((enemy, index) => <article key={enemy.name} className={`reckoning__enemy reckoning__enemy--${index + 1}`} style={{ "--portrait-position": `${index * 50}%` } as CSSProperties}><i aria-hidden="true" /><div className="reckoning__enemy-portrait" aria-hidden="true" /><small>{enemyRoleLabel(enemy.role)}</small><strong>{enemy.name}</strong><span>{enemy.specialty}</span></article>)}
                    <div className="reckoning__integrity"><span><b>{village}</b><em>{local?.defenses ?? 0} / {local?.target ?? "?"}</em></span><div><i style={{ width: `${local?.progressPercent ?? 0}%` }} /></div></div>
                </div>

                <aside className="reckoning__operations">
                    <span className="reckoning__eyebrow">Choose your front</span>
                    {towerRecovery && <button type="button" className="reckoning__resume" disabled={!!launching} onClick={() => void resumeShinobi()}>Resume sealed ledger defense</button>}
                    {petRecovery && <button type="button" className="reckoning__resume" disabled={!!launching} onClick={() => void resumeCompanions()}>Resume companion defense</button>}
                    <article className="reckoning__operation reckoning__operation--shinobi">
                        <div className="reckoning__operation-media art-backdrop" style={artBackdropStyle(collectionCellArt)}><img className="reckoning__operation-art art-backdrop-feather" src={collectionCellArt} alt="" /></div>
                        <small>ELITE SHINOBI OPERATION · 1 VS 3</small><h2>Break the Collection Cell</h2><p>Face the vanguard, hunter, and assessor together on a contracting tactical field.</p>
                        <ul><li>Three simultaneous enemy turns</li><li>Separate roles and focus policies</li><li>1 verified win advances the ledger</li></ul>
                        <button type="button" onClick={() => void launchShinobi()} disabled={!active || !!launching || !!towerRecovery || !!petRecovery}>{launching === "shinobi" ? "Sealing three combatants…" : resolved ? "Claims broken" : locked ? "Awaiting the first witness" : "Deploy against all three"}</button>
                    </article>
                    <article className="reckoning__operation reckoning__operation--pets">
                        <div className="reckoning__operation-media art-backdrop" style={artBackdropStyle(pursuitPackArt)}><img className="reckoning__operation-art art-backdrop-feather" src={pursuitPackArt} alt="" /></div>
                        <small>COMPANION OPERATION · 3 VS 3</small><h2>Hunt the Pursuit Pack</h2><p>Field exactly three carried companions against {encounter.petPackName}. This is a separate front, not an easier copy.</p>
                        <div className="reckoning__pet-grid">
                            {availablePets.map((pet) => { const picked = readyTeam.includes(pet.id); const art = petCardImage(pet, sharedImages); return <button key={pet.id} type="button" className={picked ? "is-picked" : ""} disabled={!!launching || !!petRecovery} onClick={() => setSelectedPets(picked ? readyTeam.filter(id => id !== pet.id) : readyTeam.length < 3 ? [...readyTeam, pet.id] : readyTeam)} aria-pressed={picked}>{art ? <img src={art} alt="" /> : <span aria-hidden="true">{pet.name.slice(0, 1)}</span>}<strong>{pet.name}</strong><small>Lv {pet.level}</small></button>; })}
                        </div>
                        <button type="button" onClick={() => void launchCompanions()} disabled={!active || readyTeam.length !== 3 || !!launching || !!petRecovery || !!towerRecovery}>{launching === "companion" ? "Calling the pack…" : availablePets.length < 3 ? "Three ready companions required" : `Send companion team (${readyTeam.length}/3)`}</button>
                    </article>
                    <small className="reckoning__authority">Both fronts share one village target. Fights and contribution proofs are resolved by the server. A won deployment pays a small ryo purse by time in the fight; no ranked season is involved.</small>
                </aside>
            </div>

            <section className="reckoning__fronts" aria-labelledby="reckoning-fronts-title">
                <header><div><span>Four reports, one case</span><h2 id="reckoning-fronts-title">Every ledger must remain in village hands</h2></div><strong>{crisis?.totalDefenses ?? 0} / {crisis?.totalTarget ?? "?"} verified operations</strong></header>
                <div>{WORLD_CRISIS_80_VILLAGES.map((frontVillage) => { const front = crisis?.villages[frontVillage]; return <article key={frontVillage} className={frontVillage === village ? "is-home" : ""}><img src={VILLAGE_ART[frontVillage]} alt="" /><strong>{frontVillage}</strong><small>{front?.remaining ?? "?"} claims remain</small><span><i style={{ width: `${front?.progressPercent ?? 0}%` }} /></span><em>{front?.shinobiDefenses ?? 0} shinobi · {front?.companionDefenses ?? 0} companion</em></article>; })}</div>
            </section>
        </section>
    );
}
