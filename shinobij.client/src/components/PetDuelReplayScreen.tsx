import { Suspense, useState, useEffect, useCallback, useRef } from "react";
import type { Pet } from "../types/pet";
import { colosseumBlocker } from "../lib/pet";
import { visiblePoll } from "../lib/poll";
import { lazyWithRetry } from "../lib/lazyWithRetry";
import { LoadingState } from "./ui/LoadingState";
import { PetArtwork } from "./PetArtwork";
import type { ShowdownReplayScript } from "../../../shared/pet-showdown-contract";

const PetShowdownReplay = lazyWithRetry(() => import("./PetShowdownReplay").then(m => ({ default: m.PetShowdownReplay })));

/*
 * Shared shell for a SERVER-RESOLVED pet duel.
 *
 * Both the Sector War "Pet" win-condition and the Clan War pet challenge work the
 * same way: you field a pet, the server runs a DETERMINISTIC duel the moment the
 * other side answers, and this screen REPLAYS the identical (pets, seed, params)
 * so the fight you watch is byte-identical to what the server recorded. Neither
 * screen ever reports a winner.
 *
 * Only the wording, the endpoints and the engine call differ, so those are config
 * and the shell — picker, submit, poll, replay mount — lives here once. Same
 * pattern as CardClashDuelScreen, which backs both card duels.
 */
/* The resolved branch used to lazy-load PetColiseumDuel and RE-RUN the fight
 * locally through the mirrored legacy sim. On Showdown there is no client
 * mirror: the server re-derives the decided match into a script and this
 * screen only plays it. The fight a viewer watches is the fight the war
 * record settled on, byte for byte, because both came from the same inputs. */

export type PetDuelReplayConfig<S> = {
    title: string;
    /** Shown above the pet picker. */
    intro: string;
    /** Shown when the screen has no duel to work with (missing ids). */
    missingText: string;
    backLabel: string;
    onBack: () => void;
    /** False when the ids are missing — renders `missingText` instead. */
    ready: boolean;
    /** Read the current session; resolves null when none exists yet. */
    fetchState: () => Promise<S | null>;
    /** Field a pet. */
    submit: (petId: string) => Promise<{ session?: S; error?: string }>;
    /** True once the server has decided the duel. */
    resolved: (session: S) => boolean;
    /** Fetch the watchable script for a decided duel. Null = not watchable
     *  (e.g. the session was decided by the retired engine before the cutover);
     *  the banner still tells the result. */
    watch: (session: S) => Promise<ShowdownReplayScript | null>;
    /** Result banner shown above the replay. */
    banner: (session: S) => string;
    /** Non-null once THIS player has fielded their pets: the waiting-room copy. */
    waiting: (session: S) => { headline: string; detail: string } | null;
    /** A public sector table can open, expire or be withdrawn while a viewer is here. */
    table?: { canWithdraw: (session: S) => boolean; withdraw: (session: S) => Promise<unknown> };
    submitLabel: string;
    submitErrorText: string;
    /**
     * Optional: the label of a control that leaves a DECIDED duel for the next
     * one (back to the picker), or null when this viewer has none. A screen
     * that sets it shows a duel that was already decided when the viewer
     * arrived as a result card (watch it, or move on) rather than replaying
     * it on every visit — the server keeps a decided Sector War duel for half
     * an hour and accepts the next one over it, but the screen only replayed
     * it, so the table read as locked. Absent → the shell behaves as it always
     * has (the Clan War pet challenge leaves it unset).
     */
    nextDuel?: (session: S) => string | null;
    /**
     * Optional: the duel was fought before this screen opened (an open-world
     * Sector War pet battle, decided by both sides' sealed teams the moment one
     * attacked the other), so there is no pet to pick. The screen never shows
     * the picker: `loading` until the session arrives, `missing` if it cannot.
     */
    pickerless?: { loading: string; missing: string };
};

export function PetDuelReplayScreen<S>({ pets, config, sharedImages, parents }: {
    pets: Pet[]; config: PetDuelReplayConfig<S>; sharedImages?: Record<string, string>; parents?: ReadonlySet<string>;
}) {
    const { ready, fetchState, submit, resolved: isResolved, watch, banner, waiting, onBack, nextDuel, pickerless } = config;
    const choices = pets.map(pet => ({ pet, reason: parents ? colosseumBlocker(pet, parents) : null }));
    const [selectedPetId, setSelectedPetId] = useState(() => choices.find(choice => !choice.reason)?.pet.id ?? "");
    const selection = choices.find(choice => choice.pet.id === selectedPetId);
    const selected = selection?.pet;
    const availablePetId = selection && !selection.reason ? selection.pet.id : "";
    const [session, setSession] = useState<S | null>(null);
    /** The mount read found no session (only shown for a `pickerless` screen). */
    const [sessionMissing, setSessionMissing] = useState(false);
    const [error, setError] = useState("");
    const [loadError, setLoadError] = useState("");
    const [loadAttempt, setLoadAttempt] = useState(0);
    const [loadedAttempt, setLoadedAttempt] = useState(-1);
    const [replayError, setReplayError] = useState("");
    const [watchAttempt, setWatchAttempt] = useState(0);
    const submitting = useRef(false);
    const revision = useRef(0);
    const [busy, setBusy] = useState(false);
    /** undefined = not fetched yet · null = decided but unwatchable · script = play it */
    const [script, setScript] = useState<ShowdownReplayScript | null | undefined>(undefined);
    /** The duel was ALREADY decided when this screen opened (only tracked when
     *  `nextDuel` is configured): show its result card, not an automatic replay. */
    const [arrivedDecided, setArrivedDecided] = useState(false);
    /** The replay on screen was opened from that result card: leaving it goes
     *  back to the card, not off the screen. */
    const [replayFromCard, setReplayFromCard] = useState(false);

    const resolved = session ? isResolved(session) : false;

    // Fetch the script ONCE per decided duel. The server re-derives it
    // deterministically from the stored inputs, so there is nothing to poll.
    useEffect(() => {
        if (!session || !resolved || script !== undefined) return;
        let alive = true;
        void watch(session)
            .then((s) => { if (alive) setScript(s); })
            .catch((reason: unknown) => {
                if (alive) setReplayError(reason instanceof Error ? reason.message : "The battle could not be loaded. Please retry.");
            });
        return () => { alive = false; };
    }, [resolved, script, watchAttempt]); // eslint-disable-line react-hooks/exhaustive-deps

    // Adopt an already-open session on mount, so a refresh mid-duel (or the second
    // player arriving after the first has fielded a pet) lands in the right state
    // instead of back on the picker.
    useEffect(() => {
        if (!ready) return;
        let alive = true;
        void fetchState().then((s) => {
            if (!alive) return;
            if (!s) return void setSessionMissing(true);
            setSession(s);
            if (nextDuel && isResolved(s) && nextDuel(s)) setArrivedDecided(true);
        }).catch((reason: unknown) => {
            if (alive) setLoadError(reason instanceof Error ? reason.message : "The battle could not be loaded. Please retry.");
        }).finally(() => { if (alive) setLoadedAttempt(loadAttempt); });
        return () => { alive = false; };
    }, [ready, loadAttempt]); // eslint-disable-line react-hooks/exhaustive-deps

    // Poll until the duel resolves. The server settles the instant the last pet is
    // in — the sim is deterministic, so there are no turns to wait through. Keyed
    // on `resolved` (not the whole session) so the interval isn't rebuilt per tick.
    useEffect(() => {
        if (!ready || resolved || (!session && (!config.table || loadedAttempt !== loadAttempt || loadError))) return;
        let alive = true;
        const stop = visiblePoll(() => {
            if (submitting.current) return;
            const captured = revision.current;
            return fetchState().then((s) => {
                if (!alive || captured !== revision.current) return;
                if (config.table && !s) {
                    setSession(null);
                    return;
                }
                // Going back to the picker intentionally leaves the previous replay behind.
                if (s && (session || !isResolved(s))) setSession(current => current && isResolved(current) ? current : s);
            }).catch(() => { /* best-effort */ });
        }, 4000);
        return () => { alive = false; stop(); };
    }, [ready, !!session, !!resolved, loadedAttempt, loadAttempt, loadError]); // eslint-disable-line react-hooks/exhaustive-deps

    const send = useCallback(async () => {
        if (!ready || !availablePetId || submitting.current) return;
        submitting.current = true; revision.current++;
        setBusy(true); setError("");
        try {
            const d = await submit(availablePetId);
            if (d.session) setSession(d.session); else setError(d.error ?? config.submitErrorText);
        } catch (e) { setError(String((e as Error).message || e)); }
        finally { submitting.current = false; setBusy(false); }
    }, [ready, availablePetId, submit, config.submitErrorText]);

    async function withdraw() {
        if (!session || !config.table?.canWithdraw(session) || submitting.current) return;
        submitting.current = true; revision.current++;
        setBusy(true); setError("");
        try {
            await config.table.withdraw(session);
            setSession(null);
        } catch (reason) {
            setError(reason instanceof Error ? reason.message : "Could not withdraw this duel. Try again.");
        } finally { submitting.current = false; setBusy(false); }
    }

    // Leave a decided duel for the next one: back to the picker. The decided
    // session is dropped locally; the server replaces it when the next duel
    // opens (or, for a defender, answers one an attacker has opened).
    const startNextDuel = useCallback(() => {
        setSession(null);
        setScript(undefined);
        setArrivedDecided(false);
        setReplayFromCard(false);
        setError("");
        setReplayError("");
    }, []);

    const card = (body: React.ReactNode) => (
        <section className="card duel-briefing pet-duel-briefing">
            <h2>{config.title}</h2>
            {body}
        </section>
    );

    if (!ready) {
        return card(<><p role="status">{config.missingText}</p><button onClick={onBack}>{config.backLabel}</button></>);
    }

    if (!session && loadedAttempt !== loadAttempt) {
        return card(<><p role="status">Loading the battle…</p><button onClick={onBack}>{config.backLabel}</button></>);
    }
    if (!session && loadError) {
        return card(<><p role="alert">{loadError}</p><button onClick={() => { setLoadError(""); setSessionMissing(false); setLoadAttempt(n => n + 1); }}>Retry loading battle</button><button onClick={onBack}>{config.backLabel}</button></>);
    }

    // Resolved → play the server's own script through the Showdown arena.
    if (session && resolved) {
        const nextLabel = nextDuel ? nextDuel(session) : null;
        if (replayError) {
            return card(<><p>{banner(session)}</p><p role="alert">{replayError}</p><button onClick={() => { setReplayError(""); setWatchAttempt(n => n + 1); }}>Retry loading replay</button>{nextLabel && <button onClick={startNextDuel}>{nextLabel}</button>}<button onClick={onBack}>{config.backLabel}</button></>);
        }
        // A configured screen shows a duel that was decided before the viewer
        // arrived (or one that cannot be replayed) as a result card with a way
        // on to the next duel. One decided while the viewer watched still plays.
        if (nextLabel && (arrivedDecided || script === null)) {
            return card(
                <>
                    <p style={{ fontWeight: 700 }}>{banner(session)}</p>
                    {script === null && <p className="hint">This battle cannot be replayed, but its result is recorded above.</p>}
                    <div style={{ display: "flex", gap: 8, justifyContent: "center", flexWrap: "wrap" }}>
                        {script !== null && (
                            <button onClick={() => { setArrivedDecided(false); setReplayFromCard(true); }} disabled={script === undefined}>
                                {script === undefined ? "Loading the duel…" : "Watch the duel"}
                            </button>
                        )}
                        <button onClick={startNextDuel}>{nextLabel}</button>
                        <button onClick={onBack}>{config.backLabel}</button>
                    </div>
                </>,
            );
        }
        if (script === undefined) {
            return card(<><p className="hint" role="status">Recovering the battle…</p></>);
        }
        if (script === null) {
            // Decided, but not watchable (a session from before the engine
            // cutover). A failed fetch stays retryable above. The verdict still stands.
            return card(
                <>
                    <p style={{ fontWeight: 700 }}>{banner(session)}</p>
                    <p className="hint">This battle cannot be replayed, but its result is recorded above.</p>
                    <button onClick={onBack}>{config.backLabel}</button>
                </>,
            );
        }
        return (
            <div>
                <div style={{ textAlign: "center", padding: 8, fontWeight: 700 }}>{banner(session)}</div>
                <Suspense fallback={<LoadingState>Preparing the replay…</LoadingState>}>
                    <PetShowdownReplay script={script} playerPets={pets} sharedImages={sharedImages} onExit={replayFromCard ? () => setArrivedDecided(true) : onBack}
                        exitLabel={replayFromCard ? 'Back to battle result' : config.backLabel} />
                </Suspense>
            </div>
        );
    }

    // A battle fought before the screen opened has no picker to fall back to:
    // until its decided session arrives, there is nothing else to show.
    if (pickerless) {
        return card(<><p className="hint">{sessionMissing ? pickerless.missing : pickerless.loading}</p><button onClick={() => { setSessionMissing(false); setLoadAttempt(n => n + 1); }}>Retry loading battle</button><button onClick={onBack}>{config.backLabel}</button></>);
    }

    // My pets are in; waiting on the other side.
    const wait = session ? waiting(session) : null;
    if (wait) {
        return card(
            <>
                <p className="hint" role="status">{wait.headline}</p>
                <p style={{ fontSize: ".85rem" }}>{wait.detail}</p>
                {session && config.table?.canWithdraw(session) && <>
                    <p className="hint">You can leave this screen and keep your pet in the queue.</p>
                    <button disabled={busy} onClick={() => void withdraw()}>Withdraw pet</button>
                </>}
                {error && <p role="alert">{error}</p>}
                <button onClick={onBack}>{config.backLabel}</button>
            </>,
        );
    }

    // Pet selection.
    return card(
        <>
            <p className="hint">{config.intro}</p>
            {pets.length === 0 ? <p>You have no pets to send into battle.</p> : (
                <>
                    <label className="duel-companion">
                        {selected && <PetArtwork pet={selected} sharedImages={sharedImages} />}
                        <span>Choose your companion
                            <select value={selected?.id ?? ""} onChange={(e) => setSelectedPetId(e.target.value)} disabled={busy}>
                                {!selected && <option value="" disabled>Choose an available companion</option>}
                                {choices.map(({ pet, reason }) => <option key={pet.id} value={pet.id} disabled={!!reason}>
                                    {pet.name} · Lv {pet.level}{pet.element && ` · ${pet.element}`}{reason && ` · ${reason}`}
                                </option>)}
                            </select>
                        </span>
                    </label>
                    {!availablePetId && <p className="hint" role="status">
                        {choices.some(choice => !choice.reason) ? "Choose an available companion." : "Collect expedition results or wait for Hatchery parents to return."}
                    </p>}
                    <div><button onClick={send} disabled={busy || !availablePetId}>{busy ? "Sending…" : config.submitLabel}</button></div>
                </>
            )}
            {error && <p role="alert" style={{ color: "var(--red-400)" }}>{error}</p>}
            <div style={{ marginTop: 10 }}><button onClick={onBack}>{config.backLabel}</button></div>
        </>,
    );
}
