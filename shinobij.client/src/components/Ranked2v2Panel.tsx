import { useCallback, useEffect, useRef, useState } from "react";
import type { Character, VersionedCharacterCommit } from "../types/character";
import { BattleTowerFight } from "../screens/BattleTowerFight";
import {
    fetchTowerPvpSession,
    submitTowerPvpActionWithLostResponseRetry,
    type TowerPvpMatch,
} from "../lib/tower-pvp-api";
import {
    ranked2v2,
    settleRanked2v2,
    type Ranked2v2Action,
    type Ranked2v2State,
} from "../lib/ranked-2v2-api";
import { setTowerPvpMatchId } from "../lib/screen-guards";
import { useMatchFoundSfx } from "../lib/match-alert-sfx";
import { ArenaQueueRequests } from "../lib/arena-queue-requests";
import { visiblePoll } from "../lib/poll";
import { gameConfirm } from "./GameAlert";
import { rankedLevelEligible, RANKED_LEVEL_WARNING } from "../../../shared/ranked-eligibility";

/*
 * Ranked 2v2 — pair up, queue together, climb your own ladder.
 *
 * The flow is deliberately explicit rather than automatic: you choose a partner,
 * they accept, and only then can the pair queue. Teams are therefore never a
 * matchmaking shuffle — your result belongs to the two of you.
 *
 * The board is the shared four-player session on the canonical PvP grid, so a
 * ranked 2v2 plays by exactly the rules 1v1 ranked does. Rating is applied by
 * the server from ratings sealed at match time; this panel reports nothing it
 * decided itself.
 */
export function Ranked2v2Panel({ character, sharedImages, onVersionedCharacter }: {
    character: Character;
    sharedImages?: Record<string, string>;
    onVersionedCharacter: VersionedCharacterCommit;
}) {
    const me = character.name;
    const [state, setState] = useState<Ranked2v2State>({ duo: null, queue: { state: "idle" }, match: null });
    const [partner, setPartner] = useState("");
    const [busy, setBusy] = useState<Ranked2v2Action | null>(null);
    const [error, setError] = useState<string | null>(null);
    const mountedRef = useRef(true);
    const requestsRef = useRef(new ArenaQueueRequests());

    const refresh = useCallback(async () => {
        const requests = requestsRef.current;
        const signal = requests.beginPoll();
        if (!signal) return;
        try {
            const next = await ranked2v2("status", me, {}, signal);
            if (mountedRef.current && !signal.aborted) setState(next);
        } catch { /* Keep the last confirmed state until the next tick. */ }
        finally { requests.finishPoll(signal); }
    }, [me]);

    const exitMatch = useCallback(() => {
        setTowerPvpMatchId(null);
        // Settlement already released the server match. Reopen the queue even
        // if its first refresh fails, so the normal lobby poll can retry.
        setState(current => ({ ...current, match: null, queue: { state: "idle" } }));
        void refresh();
    }, [refresh]);

    useEffect(() => {
        mountedRef.current = true;
        const requests = requestsRef.current;
        void refresh();
        return () => {
            mountedRef.current = false;
            requests.cancelPoll();
        };
    }, [refresh]);

    // An unpaired player must keep polling to discover an invitation from
    // another account. The live board polls through the fight screen instead.
    const phase = state.match ? state.match.status === "ready" ? "readyCheck" : "match" : state.queue.state === "queued" ? "queued" : state.duo?.status ?? "idle";
    // A match can start without this tab acting once we are queued, or once we
    // are an accepted duo member (either member may queue the pair). Those
    // phases keep a raw interval so a match found while the tab is hidden still
    // plays the match-found sound. The rest (no duo, an invitation awaiting OUR
    // accept, a closed duo) need this player to act anyway, so they pause while
    // hidden and catch up once on return.
    const acceptedMember = Boolean(state.duo?.members.some(member => member.slug.toLowerCase() === me.toLowerCase() && member.accepted));
    const matchCanStartUnattended = phase === "queued" || (acceptedMember && phase !== "closed");
    useEffect(() => {
        if (phase === "match") return;
        if (matchCanStartUnattended) {
            const id = window.setInterval(() => { void refresh(); }, phase === "queued" ? 2_000 : 4_000);
            return () => window.clearInterval(id);
        }
        return visiblePoll(refresh, 4_000);
    }, [phase, matchCanStartUnattended, refresh]);

    useMatchFoundSfx(Boolean(state.match), state.queue.state === "queued" || busy === "queue");

    // Mirror the live match into the nav lock so the shell knows a fight is on.
    useEffect(() => {
        setTowerPvpMatchId(state.match ? state.match.matchId : null);
    }, [state.match]);

    const act = useCallback(async (action: Ranked2v2Action, extra: Record<string, unknown> = {}) => {
        if ((action === "invite" || action === "accept" || action === "queue") && !rankedLevelEligible(character.level)) {
            setError(RANKED_LEVEL_WARNING);
            return;
        }
        const requests = requestsRef.current;
        if (!requests.beginAction()) return;
        setBusy(action);
        setError(null);
        try {
            const next = await ranked2v2(action, me, extra);
            if (mountedRef.current) setState(next);
        } catch (actionError) {
            if (mountedRef.current) setError(String((actionError as Error)?.message ?? actionError));
        } finally {
            requests.finishAction();
            if (mountedRef.current) setBusy(null);
        }
    }, [me, character.level]);

    const duo = state.duo;
    const mine = duo?.members.find(member => member.slug.toLowerCase() === me.toLowerCase());
    const other = duo?.members.find(member => member.slug.toLowerCase() !== me.toLowerCase());
    const pendingInvite = Boolean(duo && mine && !mine.accepted);
    const ready = Boolean(duo && duo.members.length === 2 && duo.members.every(member => member.accepted));
    const rating = character.ranked2v2Rating ?? 1000;

    if (state.match?.status === "ready") {
        const match = state.match;
        const viewer = match.roster.find(member => member.slug.toLowerCase() === me.toLowerCase());
        return <section className="summary-box" data-testid="ranked-2v2-ready">
            <h3>Ranked 2v2 ready check</h3>
            <p>Confirm you are ready. The battle starts when all four players are ready.</p>
            <ul aria-live="polite">{match.roster.map(member => <li key={member.slug}>
                {member.displayName}: {member.ready ? "Ready" : "Waiting"}
            </li>)}</ul>
            {error && <p role="alert">{error}</p>}
            <button type="button" disabled={Boolean(busy)} onClick={() => void act("ready", {
                matchId: match.matchId, expectedVersion: match.version,
                requestId: crypto.randomUUID(), ready: !viewer?.ready,
            })}>{busy === "ready" ? "Saving…" : viewer?.ready ? "Mark not ready" : "Ready up"}</button>
        </section>;
    }

    if (state.match?.status === "cancelled") {
        return <section className="summary-box" data-testid="ranked-2v2-panel">
            <h3>Ranked 2v2</h3>
            <p className="hint">The ready check expired. No rating changed.</p>
            {error && <p role="alert">{error}</p>}
            <button type="button" disabled={Boolean(busy)} onClick={() => { void (async () => {
                setBusy("queue"); setError(null);
                try {
                    await settleRanked2v2(me)(state.match!.matchId, me);
                    exitMatch();
                } catch (cause) { setError(String((cause as Error)?.message ?? cause)); }
                finally { setBusy(null); }
            })(); }}>Return to duo queue</button>
        </section>;
    }

    if (state.match) {
        return (
            <BattleTowerFight
                character={character}
                sharedImages={sharedImages}
                runId={state.match.matchId}
                initialSession={(state.match as TowerPvpMatch).combat}
                stateFn={fetchTowerPvpSession}
                actionRetryFn={submitTowerPvpActionWithLostResponseRetry}
                // Ranked settlement, not the zero-reward Team Arena acknowledgement.
                // /api/towers/pvp-settle refuses this match outright, so the ladder
                // can only ever move through here.
                settleFn={settleRanked2v2(me)}
                onVersionedCharacter={onVersionedCharacter}
                settleOnAnyDone
                variant="team-pvp"
                pvpContextLabel="Ranked 2v2"
                // The Ranked Format seals its neutral kunai, pills, smoke bomb and potion.
                teamPvpConsumables={(state.match as TowerPvpMatch).rules?.consumables === "enabled"}
                onExit={exitMatch}
            />
        );
    }

    return (
        <section className="summary-box" data-testid="ranked-2v2-panel">
            <h3>Ranked 2v2</h3>
            <p>
                Rating: <strong>{rating}</strong> Elo | Wins {character.ranked2v2Wins ?? 0} | Losses {character.ranked2v2Losses ?? 0}
            </p>
            <p className="hint">
                Pair with one partner, then queue together against another pair. Duos have their own ladder,
                separate from solo ranked, because a duo result says nothing about solo skill. Like solo ranked, this is the Ranked
                Format: maxed stats and identical neutral legendary gear for every fighter.
            </p>
            {error && <p className="hint" role="alert" style={{ color: "var(--red-400)" }}>{error}</p>}
            {!rankedLevelEligible(character.level) && <p className="hint" role="alert">{RANKED_LEVEL_WARNING}</p>}

            {!duo && (
                <form
                    onSubmit={event => { event.preventDefault(); if (partner.trim()) void act("invite", { target: partner.trim() }); }}
                >
                    <label htmlFor="ranked-2v2-partner">Invite a partner</label>
                    <div style={{ display: "flex", gap: 8, marginTop: 4 }}>
                        <input
                            id="ranked-2v2-partner"
                            value={partner}
                            maxLength={32}
                            autoComplete="off"
                            spellCheck={false}
                            placeholder="Player name"
                            onChange={event => setPartner(event.target.value)}
                        />
                        <button type="submit" disabled={Boolean(busy) || !partner.trim() || !rankedLevelEligible(character.level)}>
                            {busy === "invite" ? "Inviting…" : "Invite"}
                        </button>
                    </div>
                </form>
            )}

            {pendingInvite && other && (
                <div role="status">
                    <p><strong>{other.displayName}</strong> invited you to a ranked duo.</p>
                    <div style={{ display: "flex", gap: 8 }}>
                        <button type="button" disabled={Boolean(busy) || !rankedLevelEligible(character.level)} onClick={() => void act("accept")}>
                            {busy === "accept" ? "Accepting…" : "Accept"}
                        </button>
                        <button type="button" className="danger-button" disabled={Boolean(busy)} onClick={() => void act("leave")}>
                            Decline
                        </button>
                    </div>
                </div>
            )}

            {duo && !pendingInvite && other && (
                <div>
                    <p>
                        Duo with <strong>{other.displayName}</strong> ({other.rating} Elo)
                        {other.accepted ? "" : " (waiting for them to accept…)"}
                    </p>
                    {state.queue.state === "queued" ? (
                        <div role="status">
                            <p className="hint">
                                Searching for a pair near {state.queue.rating} Elo · position {state.queue.position} of {state.queue.waiting}.
                            </p>
                            <button type="button" disabled={Boolean(busy)} onClick={() => void act("unqueue")}>
                                {busy === "unqueue" ? "Leaving…" : "Cancel search"}
                            </button>
                        </div>
                    ) : (
                        <div style={{ display: "flex", gap: 8 }}>
                            <button type="button" disabled={Boolean(busy) || !ready || !rankedLevelEligible(character.level)} onClick={() => void act("queue")}>
                                {busy === "queue" ? "Queueing…" : "Find ranked match"}
                            </button>
                            <button
                                type="button"
                                className="danger-button"
                                disabled={Boolean(busy)}
                                onClick={() => { void (async () => {
                                    if (await gameConfirm("Leave this ranked duo? Your partner will be freed to pair again.")) {
                                        await act("leave");
                                    }
                                })(); }}
                            >
                                Leave duo
                            </button>
                        </div>
                    )}
                </div>
            )}
        </section>
    );
}
