import { sharedAvatarFor } from "../lib/shared-avatar";
import "../styles/pet-battle-theme.css";
import { useState, useCallback, useRef, useEffect, useLayoutEffect, lazy, Suspense } from "react";
import type { Character } from "../types/character";
import type { Pet } from "../types/pet";
import { activeCarriedPets } from "../lib/entitlements";
import { CardClashDuel } from "./CardClashDuel";
import { PetArenaCard } from "../components/PetBattleAvatar";
import { ExpeditionHeading } from '../components/underground/ExpeditionUI';
import { type TileCard } from "../data/tile-cards";
import { petDisplayName } from "../lib/pet";
import { primePetSfx } from "../lib/pet-sfx";
import { applyVnTextVars, vnTextVarsFor, defaultVnScene, hidePlayerPortraitDuringNarration, splitDialogueLine, vnSceneCaption } from "../lib/vn";
import { rewardSummary } from "../lib/currency";
import { hiddenDungeonVnEvent } from "../data/vn-events";
import { CinematicVisualNovelStage } from "../components/CinematicVisualNovelStage";
import { dungeonPetResumeId, petChallengeChoices } from "../lib/dungeon-pet-entry";
import { useBreedingParentIds } from "../lib/use-breeding-parents";
import { dungeonRunIsElemental, dungeonStagePage, resolveDungeonStage } from "../lib/dungeon-stage";
import { resolveDungeonSpeakerPortrait } from "../lib/ai-fight-art";
import { useVerifiedSharedArt, useVnArtwork } from '../lib/useVnArtwork';
import { overlayVnImages } from '../lib/vn-shared-artwork';
import { resolveVnPresentation } from '../lib/vn-presentation';
import { isLowEndMobile, prefersReducedMotion } from '../lib/device-tier';
import { claimVnAction } from '../lib/vn-action-gate';
import {
    startAuthoredEncounter,
    savedDungeonPetOutcome,
    submitShowdownTurn,
    forfeitShowdown,
    type ShowdownCommand,
    type ShowdownEncounterRef,
    type ShowdownStateView,
} from "../lib/pet-showdown-api";
import { type CreatorEvent } from "../App";

// The turn-based battle. Lazy so three/r3f only load when a fight actually
// mounts — the same deal the continuous-duel renderer had before it.
const PetShowdownBattle = lazy(() => import("../components/PetShowdownBattle").then((m) => ({ default: m.PetShowdownBattle })));
const DungeonMap = lazy(() => import("./DungeonMap"));

export function DungeonEncounter({
    event: sourceEvent,
    character,
    creatorCards,
    dungeonRunToken,
    onVersionedCharacter,
    lineIndex,
    setLineIndex,
    onStartAiFight,
    onTileWin,
    onPetWin,
    onClaimReward,
    pendingAction,
    onLeave,
    sharedImages = {},
}: {
    event: CreatorEvent;
    character: Character;
    creatorCards: TileCard[];
    /** The server-minted dungeon run token. Seal 3's opponent is derived from
     *  it server-side, so this is the whole identity of the encounter. */
    dungeonRunToken: string;
    onVersionedCharacter: (character: Character, saveVersion: number) => boolean;
    // No `stage` / `pageIndex` props: both are derived below from
    // `character.activeDungeonRun` via resolveDungeonStage, which reads the run
    // itself rather than trusting a caller to say which seal you are on.
    lineIndex: number;
    setLineIndex: (index: number | ((index: number) => number)) => void;
    onStartAiFight: () => void;
    onTileWin: () => void;
    onPetWin: () => void | Promise<void>;
    onClaimReward: () => void | Promise<void>;
    pendingAction?: "abandon" | "settle";
    onLeave: () => void | Promise<void>;
    sharedImages?: Record<string, string>;
}) {
    const event = useVnArtwork(overlayVnImages(sourceEvent, sourceEvent.id, sharedImages));
    // Page portraits have already been hydrated and verified above. Feeding raw
    // positional slots back to the resolver would resurrect a retired image.
    const dedicatedImages = Object.fromEntries(Object.entries(sharedImages).filter(([id]) => !id.startsWith(`vn:${event.id}:page:`)));
    const stage = resolveDungeonStage(character.activeDungeonRun);
    const elemental = dungeonRunIsElemental(character.activeDungeonRun);
    const pages = event.vnPages && event.vnPages.length > 0 ? event.vnPages : hiddenDungeonVnEvent.vnPages!;
    const stagePage = dungeonStagePage(stage, elemental);
    const page = pages[Math.min(stagePage, pages.length - 1)];
    const pageDialogue = page.dialogue.length > 0 ? page.dialogue : event.dialogue;
    const activeLine = pageDialogue[lineIndex] ?? pageDialogue[0] ?? (vnSceneCaption(page.scene) || "The dungeon waits.");
    const textVars = vnTextVarsFor(character);
    const parsedLine = page.lines?.[lineIndex] ?? splitDialogueLine(activeLine, page.speaker || event.vnSpeaker || "Narrator");
    const speaker = applyVnTextVars(parsedLine.speaker, textVars);
    const spoken = applyVnTextVars(parsedLine.text, textVars);
    const playerAvatar = sharedAvatarFor(sharedImages, character.name) || character.avatarImage || '';
    const speakerKey = speaker.trim().toLowerCase();
    const playerSpeaking = ['player', character.name.trim().toLowerCase()].includes(speakerKey);
    const pageActor = page.rightName?.toLowerCase() === 'player' ? page.leftName : page.rightName;
    const actorName = playerSpeaking || speakerKey === 'narrator' ? pageActor || page.speaker || 'Narrator' : speaker;
    const actorImage = resolveDungeonSpeakerPortrait(event, actorName, dedicatedImages, page) || '';
    // Admin-uploaded dungeon art (managed via the Relic Dungeons admin tab)
    // overlays the static event/page fallbacks. Each dungeon has 4 slots:
    // backdrop (VN scene), warden (boss portrait), tilescene (seal 2
    // banner), pet (seal 3 rare-beast portrait). Keys piggyback on the
    // existing `event:` category so no server prefix change is needed.
    const adminBackdrop = useVerifiedSharedArt(event.id, sharedImages[`event:${event.id}:backdrop`]);
    const adminTileScene = sharedImages[`event:${event.id}:tilescene`];
    const adminPet = sharedImages[`event:${event.id}:pet`];
    const presentation = resolveVnPresentation({ event, page, pageIndex: stagePage, lineIndex, speaker,
        speakingSide: playerSpeaking ? 'left' : speakerKey === 'narrator' ? null : 'right',
        pageImage: page.image || event.image || defaultVnScene(event.id, event.biome),
        reducedMotion: prefersReducedMotion(), liteFx: isLowEndMobile() });
    // Seal two has its own authored altar. The entrance backdrop must not replace
    // every room; dedicated tile art also stays consistent with the card battle.
    const stageBackdrop = stage === 'tile' ? adminTileScene : stage === 'intro' || stage === 'boss' ? adminBackdrop : undefined;
    const canBack = lineIndex > 0;
    const isLastLine = lineIndex >= pageDialogue.length - 1;
    const actionLabel = elemental
        ? stage === "tile" ? "Duel the Card Guardian" : stage === "pet" ? "Fight the Beast Guardian" : "Enter the Sanctum"
        : stage === "intro" ? "Challenge Seal One" : stage === "tile" ? "Start Chronicle Seal" : "Challenge rare pet";
    const [encounter, setEncounter] = useState<{ token: string; stage: string } | null>(null);
    // An elemental run walks its floor to the room of the next fight first.
    const [arrived, setArrived] = useState("");
    const actionLocked = useRef(false);
    useEffect(() => { actionLocked.current = false; }, [dungeonRunToken, stage, lineIndex]);
    function nextLine() {
        if (!isLastLine && claimVnAction(actionLocked)) setLineIndex((line) => Math.min(pageDialogue.length - 1, line + 1));
    }
    function startSeal() {
        if (!isLastLine || !claimVnAction(actionLocked)) return;
        // The Warden (or an Elemental run's Sanctum boss) is the server arena fight.
        if (stage === 'intro' || stage === 'boss') onStartAiFight();
        else setEncounter({ token: dungeonRunToken, stage });
    }
    // A server proof can arrive before the battle replay/result has finished.
    // Keep its host mounted until the player exits it, then open the next seal
    // at its first line. The proof still exclusively determines that next seal.
    if (encounter?.token === dungeonRunToken && encounter.stage === 'tile') {
        return <CardClashDuel character={character} creatorCards={creatorCards} dungeonRunToken={dungeonRunToken}
            onVersionedCharacter={onVersionedCharacter} onDungeonWin={() => {
                setEncounter(null); setLineIndex(0); onTileWin();
            }} onDungeonLeave={onLeave} dungeonSceneImage={adminTileScene} />;
    }
    if (encounter?.token === dungeonRunToken && encounter.stage === 'pet') {
        return <DungeonRareBeastBattle key={dungeonRunToken} character={character} dungeonRunToken={dungeonRunToken}
            onVersionedCharacter={onVersionedCharacter} onWin={() => {
                setEncounter(null); setLineIndex(0); return onPetWin();
            }} onLeave={onLeave} sharedImages={sharedImages} dungeonPetImage={adminPet} />;
    }
    if (stage === "complete") {
        return (
            <div className="card expedition-ui expedition-sheet">
                <ExpeditionHeading icon="reward" label={elemental ? `${character.activeDungeonRun?.element ?? ''} Relic Dungeon` : 'Hidden dungeon'}>
                    All three trials complete
                </ExpeditionHeading>
                <p>{elemental
                    ? "You beat the Card Guardian and the Beast Guardian, broke both Holds, and defeated the Warden."
                    : "You defeated the Warden, won the Chronicle Showdown, and beat the Rare Beast."} Reopen this dungeon if your claim is interrupted.</p>
                {pendingAction && <p role="status">{pendingAction === "settle" ? "Collecting your reward…" : "Leaving the dungeon…"}</p>}
                <div className="expedition-actions" aria-busy={!!pendingAction}>
                    <button className="danger-button" disabled={!!pendingAction} onClick={onLeave}>Abandon dungeon</button>
                    <button className="admin-button" disabled={!!pendingAction} onClick={onClaimReward}>Claim dungeon reward</button>
                </div>
            </div>
        );
    }
    if (elemental && arrived !== `${dungeonRunToken}:${stage}`) {
        return <Suspense fallback={<p className="hint">Opening the dungeon…</p>}>
            <DungeonMap character={character} runToken={dungeonRunToken} element={character.activeDungeonRun?.element} target={stage === "tile" ? "card" : stage === "pet" ? "beast" : "sanctum"}
                actionLabel={actionLabel} onArrive={() => { setLineIndex(0); setArrived(`${dungeonRunToken}:${stage}`); }} onLeave={onLeave} />
        </Suspense>;
    }
    return (
        <CinematicVisualNovelStage
            eventId={event.id}
            eventLabel={elemental ? `${character.activeDungeonRun?.element ?? ""} Relic Dungeon`.trim() : `Hidden relic vault · ${event.biome}`}
            pageTitle={page.title || event.vnTitle || event.name}
            scene={vnSceneCaption(page.scene, event.vnScene) || 'A hidden dungeon opens underfoot.'}
            speaker={speaker} spoken={spoken}
            pageIndex={stagePage} pageCount={3} progressLabel="Seal"
            lineIndex={lineIndex} lineCount={Math.max(1, pageDialogue.length)}
            left={{ name: 'Player', image: playerAvatar, initials: character.name.slice(0, 2).toUpperCase(),
                player: true, speaking: playerSpeaking, hidden: !playerAvatar || hidePlayerPortraitDuringNarration(speaker, 'Player') }}
            right={{ name: actorName, image: actorImage, initials: actorName.split(' ').map(part => part[0]).join('').slice(0, 2),
                speaking: speakerKey === actorName.trim().toLowerCase(), hidden: !actorImage }}
            presentation={{ ...presentation, ...(stageBackdrop ? { backgroundImage: stageBackdrop } : {}) }}
            allowStageAdvance={!isLastLine}
            onAdvance={nextLine} onCancel={onLeave} cancelLabel="Leave"
            renderFooter={(typingDone) => <div className="cvn-dungeon-footer">
                <p className="cvn-dungeon-reward">Level {event.levelReq} · Clear all 3 seals: {rewardSummary(event.ryoReward, event.staminaReward, event.currencyRewards)}</p>
                {typingDone && <div className="vn-controls">
                    <button disabled={!canBack} onClick={() => {
                        if (claimVnAction(actionLocked)) setLineIndex(line => Math.max(0, line - 1));
                    }}>Back</button>
                    {!isLastLine ? <button onClick={nextLine}>Next</button> : <button onClick={startSeal}>{actionLabel}</button>}
                </div>}
            </div>}
        />
    );
}

/** Rare Beast combat uses the server command arena and its exact parent receipt. */
export function DungeonRareBeastBattle({ character, dungeonRunToken, onVersionedCharacter, onWin, onLeave, sharedImages = {}, dungeonPetImage }: {
    character: Character; dungeonRunToken: string;
    onVersionedCharacter: (character: Character, saveVersion: number) => boolean;
    onWin: () => void | Promise<void>; onLeave: () => void | Promise<void>;
    sharedImages?: Record<string, string>; dungeonPetImage?: string;
}) {
    return <DungeonPetBattle character={character} encounter={{ kind: "dungeon-seal", runToken: dungeonRunToken }}
        onVersionedCharacter={onVersionedCharacter} onWin={onWin} onLeave={onLeave}
        sharedImages={sharedImages} dungeonPetImage={dungeonPetImage} />;
}
/**
 * Every admin-authored VN pet encounter.
 *
 * These were among the last fights running a client-local duel sim. They now run
 * the same server-authoritative Showdown engine as the Coliseum, entered through
 * /api/pet/showdown's AUTHORED entry: the client sends a selector — the event id
 * plus the authored (petId, difficulty) pair naming the choice — and the SERVER
 * builds the opponent from its own copy of the authored content. Nothing about
 * the beast is decided here anymore, which is exactly why the port was possible.
 *
 * The Rare Beast Seal uses this renderer with an exact server-bound Dungeon
 * command session. Its terminal response commits the parent proof before the
 * client can advance the seal; ordinary story encounters remain unpaid.
 *
 * The reward contract is unchanged, deliberately. The bout pays nothing; it
 * decides an OUTCOME, and `onWin` still advances the seal / completes the event
 * so the dungeon run's own settle endpoint and the event's completion stay the
 * only things that grant anything.
 */
type DungeonPetBattleProps = {
    character: Character; onWin: () => void | Promise<void>; onLeave: () => void | Promise<void>; onCancel?: () => void;
    onVersionedCharacter?: (character: Character, saveVersion: number) => boolean; sharedImages?: Record<string, string>;
    encounter: ShowdownEncounterRef; enemyOwner?: string; dungeonPetImage?: string;
};

export function DungeonPetBattle(props: DungeonPetBattleProps) {
    const { encounter } = props;
    const key = encounter.kind === "dungeon-seal"
        ? [props.character.name, encounter.kind, encounter.runToken, encounter.slot]
        : [props.character.name, encounter.kind, encounter.eventId, encounter.petId, encounter.difficulty];
    return <DungeonPetBattleSession key={JSON.stringify(key)} {...props} />;
}

function DungeonPetBattleSession({ character, onWin, onLeave, onCancel, onVersionedCharacter, sharedImages = {}, encounter, enemyOwner = "Dungeon Beast", dungeonPetImage }: DungeonPetBattleProps) {
    const breedingParents = useBreedingParentIds(character);
    const eligiblePets = activeCarriedPets<Pet>(character);
    const choices = petChallengeChoices(eligiblePets, breedingParents);
    const resumeSessionId = dungeonPetResumeId(character.activeDungeonRun, encounter);
    const [chosenPetId, setChosenPetId] = useState("");
    const selected = choices.find(({ pet }) => pet.id === chosenPetId)
        ?? choices.find(choice => !choice.reason) ?? choices[0];
    const selectedPet = selected?.pet;
    const locked = !resumeSessionId && (!selected || !!selected.reason);
    const storyEvent = encounter.kind === "story-event";
    const hold = encounter.kind === "dungeon-seal" && encounter.slot === "hold";
    const [starting, setStarting] = useState(false);
    const [error, setError] = useState<string | null>(null);
    const [battle, setBattle] = useState<{ state: ShowdownStateView; key: number } | null>(null);
    const battleKey = useRef(0);
    const opening = useRef(false);
    const conceding = useRef(false);
    const [forfeiting, setForfeiting] = useState(false);
    const mounted = useRef(false);
    useLayoutEffect(() => {
        mounted.current = true;
        return () => { mounted.current = false; };
    }, []);
    // A ref, not state: onExit can fire in the same tick as onFinished (an
    // exit-forfeit settles then leaves), so a state write would still be stale
    // when it is read.
    const outcome = useRef<"win" | "loss" | null>(null);

    async function startBattle() {
        if (opening.current || locked || !mounted.current) return;
        opening.current = true;
        try { await openBattle(); }
        finally {
            opening.current = false;
            if (mounted.current) setStarting(false);
        }
    }

    async function openBattle() {
        primePetSfx(); // unlock the audio context inside the click gesture
        // The mounted showdown starts its own score after the encounter is confirmed.
        setStarting(true);
        setError(null);
        const request = encounter.kind === "dungeon-seal" && resumeSessionId
            ? { ...encounter, resumeSessionId } : encounter;
        const result = await startAuthoredEncounter(character.name, selectedPet?.id ?? "", request);
        if (!mounted.current) return;
        if ("error" in result) {
            setError(result.error);
            return;
        }
        if (result.character && result._saveVersion !== undefined
            && onVersionedCharacter && !onVersionedCharacter(result.character as Character, result._saveVersion)) {
            setError("Reopen the Dungeon to recover its recorded battle."); return;
        }
        if ('completed' in result) { outcome.current = 'win'; void onWin(); return; }
        // A resumed fighter can have moved to the Sanctuary. The sealed view
        // supplies its identity if the roster no longer contains it.
        // The sealed beast is only named by the response, so its model can only
        // be warmed here — and the renderer suspends an unwarmed one into
        // nothing rather than a placeholder. Imported dynamically to match the
        // lazy PetShowdownBattle above: this screen keeps three/drei out of its
        // eager chunk, and a static import here would undo that.
        await import("../lib/pet-model-preload")
            .then((m) => m.warmShowdownModels(result.state, eligiblePets))
            .catch(() => undefined);
        if (!mounted.current) return;
        outcome.current = result.state.outcome ?? null;
        setBattle({ state: result.state, key: ++battleKey.current });
    }

    const submitTurn = useCallback(
        async (commands: ShowdownCommand[], expectedRound: number) => {
            if (!mounted.current || !battle || battle.key !== battleKey.current || conceding.current) return null;
            const { sessionId, player } = battle.state;
            const result = await submitShowdownTurn(character.name, sessionId, commands, expectedRound);
            if (!mounted.current || battle.key !== battleKey.current) return null;
            if (!result || !('state' in result)) return result;
            if (result.state.finished && encounter.kind === "dungeon-seal") {
                const recorded = savedDungeonPetOutcome(result.character, encounter, sessionId, player[0].id);
                if (!recorded || recorded !== result.state.outcome || result.state.player[0].id !== player[0].id) return null;
            }
            if (result.character && result._saveVersion !== undefined
                && onVersionedCharacter && !onVersionedCharacter(result.character as Character, result._saveVersion)) return null;
            return result;
        },
        [character.name, battle, encounter, onVersionedCharacter],
    );

    function exitBattle() {
        if (!mounted.current || !battle || battle.key !== battleKey.current) return;
        battleKey.current++;
        setBattle(null);
        void (outcome.current === "win" ? onWin() : onLeave());
    }

    // A finishing turn may have reached the server before the concession.
    async function forfeit() {
        if (!mounted.current || !battle || battle.key !== battleKey.current || conceding.current) return;
        conceding.current = true;
        setForfeiting(true);
        setError(null);
        const { sessionId, player } = battle.state;
        try {
            const confirmed = await forfeitShowdown(character.name, sessionId, storyEvent ? undefined : (snapshot, version) => {
                if (!mounted.current || battle.key !== battleKey.current) return false;
                const recorded = savedDungeonPetOutcome(snapshot, encounter, sessionId, player[0].id);
                if (!recorded || (onVersionedCharacter && !onVersionedCharacter(snapshot as Character, version))) return false;
                outcome.current = recorded;
                return true;
            });
            if (!mounted.current || battle.key !== battleKey.current) return;
            if (!confirmed) { setError("The concession could not be recorded. Retry before leaving."); return; }
            exitBattle();
        } finally {
            conceding.current = false;
            if (mounted.current) setForfeiting(false);
        }
    }

    if (!battle) {
        return (
            <div className="card expedition-ui expedition-sheet pet-battle-theme pet-battle-lobby" data-encounter={storyEvent ? "story" : "seal"}>
                <ExpeditionHeading icon="petTamer" label={enemyOwner}>{storyEvent ? "Companion Challenge" : hold ? "Beast Hold" : "Rare Beast Seal"}</ExpeditionHeading>
                {!resumeSessionId && choices.length > 1 && (
                    <label className="expedition-pick">Choose your pet
                        <select disabled={starting} value={selectedPet?.id} onChange={e => { setChosenPetId(e.target.value); setError(null); }}>
                            {choices.map(({ pet, reason }) => (
                                <option key={pet.id} value={pet.id}>{petDisplayName(pet)} (Lv {pet.level} · {pet.rarity}){reason && ` · ${reason}`}</option>
                            ))}
                        </select>
                    </label>
                )}
                {resumeSessionId ? <p>Resume the battle with the companion already on the field.</p>
                    : !selectedPet ? <p>{storyEvent ? "Bring a companion to face this challenge." : "You need at least one pet to complete this seal."}</p>
                    : selected.reason ? <p>{petDisplayName(selectedPet)} · {selected.reason}</p>
                    : <div className="pet-arena-grid">
                        <PetArenaCard owner="You" pet={selectedPet} sharedImages={sharedImages} />
                        {/* The server reveals the beast and its stats when this seal opens. */}
                        <div className="pet-arena-card">
                            <div className="pet-arena-avatar">
                                {dungeonPetImage
                                    ? <img src={dungeonPetImage} alt={enemyOwner} onError={(e) => { (e.currentTarget as HTMLImageElement).style.display = "none"; }} />
                                    : <img src="/ui/icon-96/key.webp" alt="" />}
                            </div>
                            <div>
                                <strong>{enemyOwner}</strong>
                                <p>{storyEvent ? "Your opponent reveals their companion when the battle begins." : "The seal keeps its beast hidden until it breaks."}</p>
                            </div>
                        </div>
                    </div>}
                {error && <p role="alert">{error}</p>}
                <div className="expedition-actions">
                    <button className="danger-button" disabled={starting} onClick={onCancel ?? onLeave}>{storyEvent ? "Leave encounter" : hold ? "Back to the Hold" : "Leave dungeon"}</button>
                    {!locked && <button disabled={starting} onClick={() => void startBattle()}>
                        {starting ? "Preparing battle…" : resumeSessionId ? "Resume pet battle" : "Start pet battle"}
                    </button>}
                </div>
            </div>
        );
    }
    // The session is live. Exiting after a win advances the seal (onWin),
    // otherwise it leaves the dungeon — and the outcome comes from the server's
    // finishing turn, never from anything decided here.
    return (
        <Suspense fallback={<div className="summary-box" style={{ padding: "2rem", textAlign: "center", color: "var(--sj-text-secondary)" }}>Loading the arena…</div>}>
            <PetShowdownBattle
                key={battle.key}
                initialState={battle.state}
                playerPets={eligiblePets}
                // Admin-uploaded dungeon art still dresses the boss: the server
                // names the species it built, so the portrait is overlaid onto
                // that species' art key for this fight only.
                sharedImages={dungeonPetImage && battle.state.enemy[0]?.templateId
                    ? { ...sharedImages, [`petbody:${battle.state.enemy[0].templateId}`]: dungeonPetImage }
                    : sharedImages}
                submitTurn={submitTurn}
                onForfeit={forfeit}
                forfeitStatus={{ pending: forfeiting, error }}
                onFinished={(result) => { if (battle.key === battleKey.current) outcome.current = result; }}
                onExit={exitBattle}
                hideRematch
                exitLabel={storyEvent ? "Return to story" : hold ? "Return to boss" : "Continue dungeon"}
                onRematch={() => {}}
            />
        </Suspense>
    );
}

// Pets must reach this level before expeditions unlock. Training (and the
// loadout scaffold) stay available from level 1.
