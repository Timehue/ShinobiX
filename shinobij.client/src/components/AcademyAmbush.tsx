/*
 * The Academy ambush (owner, 2026-12-07): on a new player's first step into a
 * numbered sector, a wild Crystal Bear charges. Their companion fights it 1v1
 * and talks them through the pet battle while it does. The server makes the
 * fight unlosable (api/story/_academy-ambush.ts) and pays nothing. Afterwards
 * the companion tells them to press Explore, and the existing trace beat runs.
 *
 * Three stages: the charge (one card), the fight (the real Showdown renderer
 * with a coaching bubble on top), and the aftermath (one card).
 */
import { useLayoutEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import type { Character, VersionedCharacterCommit } from "../types/character";
import type { Pet } from "../types/pet";
import type { ShowdownCommand, ShowdownStateView, ShowdownTurnResponse } from "../../../shared/pet-showdown-contract";
import { PetShowdownBattle } from "./PetShowdownBattle";
import { activeCarriedPets } from "../lib/entitlements";
import { petPoseImage } from "../lib/pet-battle-anim";
import { petScenicPortraitImage } from "../lib/pet-scenic-portrait";
import { warmShowdownModels } from "../lib/pet-model-preload";
import { useBodyScrollLock } from "../lib/useBodyScrollLock";
import { leaveAcademyAmbush, startAcademyAmbush, turnAcademyAmbush, type AcademyAmbushResponse } from "../lib/academy-ambush-api";
import { academyAmbushCoachLine, ACADEMY_AMBUSH_BEAR } from "../lib/academy-ambush";
import "./academy-story-moments.css";
import "./academy-ambush.css";

type Stage = "charge" | "fight" | "aftermath";

type AmbushProps = {
    character: Character;
    guidePet: Pet | null;
    sharedImages: Record<string, string>;
    onVersionedCharacter?: VersionedCharacterCommit;
    /** The aftermath card was closed; the Explore beat takes over. */
    onDone: () => void;
};

export function AcademyAmbush(props: AmbushProps) {
    return <AmbushEncounter key={props.character.name} {...props} />;
}

function AmbushEncounter({ character, guidePet, sharedImages, onVersionedCharacter, onDone }: AmbushProps) {
    const roster = useMemo(() => activeCarriedPets<Pet>(character), [character]);
    const companion = guidePet ?? roster[0] ?? null;
    const petName = companion?.name ?? "Your companion";
    const [stage, setStage] = useState<Stage>("charge");
    const [battle, setBattle] = useState<ShowdownStateView | null>(null);
    const [busy, setBusy] = useState(false);
    const [error, setError] = useState("");
    const [round, setRound] = useState(0);
    const [commandReady, setCommandReady] = useState(false);
    // The round the player tucked the tip away on; a new round brings it back.
    const [hiddenRound, setHiddenRound] = useState<number | null>(null);
    const coachHidden = hiddenRound === round;
    const mounted = useRef(false);
    const requesting = useRef(false);
    const cleared = useRef(false);
    const closed = useRef(false);
    useLayoutEffect(() => {
        mounted.current = true;
        return () => { mounted.current = false; };
    }, []);
    useBodyScrollLock(stage !== "fight");

    const commit = (response: AcademyAmbushResponse) => {
        if (!response.character || !mounted.current) return;
        cleared.current = true;
        onVersionedCharacter?.(response.character, response._saveVersion);
    };

    async function begin() {
        if (requesting.current) return;
        requesting.current = true;
        setBusy(true);
        setError("");
        try {
            const response = await startAcademyAmbush(character.name);
            if (!mounted.current) return;
            if ("error" in response) { setError(response.error); return; }
            if (!response.state || response.state.finished) {
                commit(response);
                setStage("aftermath");
                return;
            }
            await warmShowdownModels(response.state, roster);
            if (!mounted.current) return;
            setRound(response.state.round);
            setBattle(response.state);
            setStage("fight");
        } finally {
            requesting.current = false;
            if (mounted.current) setBusy(false);
        }
    }

    async function submitTurn(commands: ShowdownCommand[], expectedRound: number):
        Promise<ShowdownTurnResponse | { expired: true } | null> {
        if (!battle || requesting.current || !mounted.current) return null;
        const response = await turnAcademyAmbush(character.name, commands, expectedRound, battle.sessionId);
        if (!mounted.current || requesting.current) return null;
        if ("error" in response && response.expired) return { expired: true };
        if ("error" in response || !response.state) {
            setError("error" in response ? response.error : "The fight could not be reached.");
            return null;
        }
        setError("");
        commit(response);
        return { ok: true, events: response.events ?? [], state: response.state };
    }

    /** Leave the bear behind. It never traps the player: if the server cannot
     *  be reached, the cards still close and Explore takes over. */
    async function walkAway() {
        if (requesting.current || closed.current) return;
        requesting.current = true;
        setBusy(true);
        const response = await leaveAcademyAmbush(character.name, battle?.sessionId);
        if (!mounted.current) return;
        requesting.current = false;
        setBusy(false);
        if ("error" in response) { closed.current = true; onDone(); return; }
        commit(response);
        setError("");
        setStage("aftermath");
    }

    function finish() {
        if (closed.current) return;
        closed.current = true;
        // Expiry can reach this card before the clear has been recorded.
        if (!cleared.current && !character.academyAmbushCleared) {
            void leaveAcademyAmbush(character.name, battle?.sessionId).then(response => {
                if (!("error" in response)) commit(response);
            });
        }
        onDone();
    }

    if (stage === "fight" && battle) {
        const line = academyAmbushCoachLine(round);
        return <>
            <PetShowdownBattle
                initialState={battle}
                playerPets={roster}
                sharedImages={sharedImages}
                submitTurn={submitTurn}
                onForfeit={() => { void walkAway(); }}
                forfeitStatus={{ pending: busy, error: null }}
                onCommandReady={setCommandReady}
                onRoundPresented={setRound}
                onFinished={() => setCommandReady(false)}
                onExit={() => setStage("aftermath")}
                onRematch={() => setStage("aftermath")}
                hideRematch
                eventLabel="Ambush"
                exitLabel="Continue"
                resultTitle={(outcome) => outcome === "win" ? "The bear runs off" : "The bear breaks off"}
                resultNote={() => `${petName} drove the ${ACADEMY_AMBUSH_BEAR} back into the trees.`}
            />
            {commandReady && !coachHidden && createPortal(
                <aside className="academy-ambush-coach" role="status" aria-live="polite" ref={(el) => {
                    // On a phone the tip sits just above the command deck, clear of both fighters.
                    const deck = el && document.querySelector(".pet-native-console");
                    if (el && deck) el.style.setProperty("--ambush-deck-top", `${Math.round(deck.getBoundingClientRect().top)}px`);
                }}>
                    {companion && <img src={petPoseImage(companion, sharedImages)} alt="" />}
                    <div>
                        <strong>{petName}</strong>
                        <p>{line}</p>
                        {error && <p className="academy-ambush-error" role="alert">{error}</p>}
                    </div>
                    <button type="button" onClick={() => setHiddenRound(round)} aria-label="Hide the tip">Got it</button>
                </aside>, document.body,
            )}
        </>;
    }

    const bearArt = petScenicPortraitImage({ id: "legendary-9", templateId: "legendary-9", name: ACADEMY_AMBUSH_BEAR } as Pet, sharedImages);
    const charge = stage === "charge";
    return createPortal(
        <section className={`asm-root academy-ambush is-${stage}`} role="dialog" aria-modal="true" aria-labelledby="academy-ambush-title">
            <img className="asm-bg" src={bearArt} alt={`A ${ACADEMY_AMBUSH_BEAR} charging out of the trees`} />
            <div className="asm-grade" />
            {companion && <img className="asm-pet" src={petPoseImage(companion, sharedImages)} alt={`${petName}, your companion`} />}
            <article className="asm-card">
                <p className="asm-kicker">{charge ? "Ambush" : "After the fight"}</p>
                <h2 id="academy-ambush-title">{charge ? `A ${ACADEMY_AMBUSH_BEAR} charges you!` : "The bear runs back into the trees."}</h2>
                <strong className="asm-speaker">{petName}</strong>
                <p className="asm-body">{charge
                    ? "Stay behind me! I'll fight it. Tell me what to do, and I'll tell you how this works."
                    : "That bear wasn't hunting us. Something scared it out of the woods. Press Explore, and let's find out what's out here."}</p>
                {error && <p className="asm-body" role="alert">{error}</p>}
                <div className="asm-actions">
                    {charge
                        ? <>
                            <button type="button" className="asm-primary" autoFocus disabled={busy} onClick={() => { void begin(); }}>{busy ? "Getting ready…" : error ? "Try again" : "Fight it together"}</button>
                            {error && <button type="button" className="asm-skip" disabled={busy} onClick={() => { void walkAway(); }}>Slip past it</button>}
                        </>
                        : <button type="button" className="asm-primary" autoFocus onClick={finish}>Let's look around</button>}
                </div>
            </article>
        </section>, document.body,
    );
}
