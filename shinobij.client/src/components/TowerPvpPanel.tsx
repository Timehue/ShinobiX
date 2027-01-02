import { type RefObject, useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import { ArenaQueueRequests } from "../lib/arena-queue-requests";
import { visiblePoll } from "../lib/poll";
import { serverNow } from "../lib/server-clock";
import { isRealtimeConnected, onStatus, onTowerKick } from "../lib/presence-socket";
import {
    fetchTowerPvpPresence,
    joinTowerPvpQueue,
    leaveTowerPvp,
    setTowerPvpReady,
    TowerPvpApiError,
    type TowerPvpMatch,
    type TowerPvpPresence,
} from "../lib/tower-pvp-api";
import { towerPlayerSlug } from "../lib/towers-api";
import { gameConfirm } from "./GameAlert";
import { useMatchFoundSfx } from "../lib/match-alert-sfx";

type PvpSyncState = "checking" | "live" | "reconnecting";

function sameExitChoice(a: TowerPvpPresence, b: TowerPvpPresence): boolean {
    if (a.state === "queued" && b.state === "queued") {
        return a.queueRequestId === b.queueRequestId && (a.queueRequestId !== undefined || a.queuedAt === b.queuedAt);
    }
    return a.state === "matched" && b.state === "matched" && b.match.status === "ready"
        && a.match.matchId === b.match.matchId && a.match.version === b.match.version;
}

function readyTimeLeft(deadline: number): number {
    return Math.max(0, Math.ceil((deadline - serverNow()) / 1_000));
}

function ReadyCheck({ match, meSlug, busy, readyButtonRef, onReady, onExpire, leave }: {
    match: TowerPvpMatch;
    meSlug: string;
    busy: "join" | "ready" | "leave" | null;
    readyButtonRef: RefObject<HTMLButtonElement | null>;
    onReady: (ready: boolean) => void;
    onExpire: () => void;
    leave: () => void;
}) {
    const deadline = match.readyDeadlineAt;
    const [seconds, setSeconds] = useState(() => readyTimeLeft(deadline));
    useEffect(() => {
        const timer = window.setInterval(() => setSeconds(readyTimeLeft(deadline)), 1_000);
        return () => window.clearInterval(timer);
    }, [deadline]);
    const expired = seconds <= 0;
    useEffect(() => { if (expired) onExpire(); }, [expired, onExpire]);
    const me = match.roster.find(member => member.slug === meSlug);
    const myTeam = match.viewer.teamId;
    const amber = match.roster.filter(member => member.teamId === "amber");
    const violet = match.roster.filter(member => member.teamId === "violet");
    return (
        <div className="tower-pvp-ready">
            <div className="tower-pvp-ready-banner">
                <strong>Match found</strong>
                <span className={seconds <= 20 ? "is-warning" : undefined} role="timer"
                    aria-label={seconds > 0 ? `${seconds} seconds remain in the ready check` : "Ready check expired"}>
                    {seconds > 0 ? `Ready check · ${seconds}s` : "Ready check expired"}
                </span>
            </div>
            <div className="tower-pvp-teams">
                {([amber, violet] as const).map((team, teamIndex) => {
                    const teamId = teamIndex === 0 ? "amber" : "violet";
                    return (
                        <div key={teamId} className={`tower-pvp-team tower-pvp-team--${teamId}${myTeam === teamId ? " is-mine" : ""}`}
                            role="group" aria-label={myTeam === teamId ? "Your Team" : "Rival Team"}>
                            <span>{myTeam === teamId ? "Your team" : "Rival team"}</span>
                            {team.map(member => (
                                <div key={member.slug} className={member.ready ? "is-ready" : undefined} role="group"
                                    aria-label={`${member.displayName}, ${member.slug === meSlug ? "you, " : ""}${member.ready ? "ready" : "waiting"}`}>
                                    <strong>{member.displayName}</strong>
                                    <small>{member.slug === meSlug ? "you · " : ""}{member.ready ? "ready" : "waiting"}</small>
                                </div>
                            ))}
                        </div>
                    );
                })}
            </div>
            <div className="tower-pvp-actions">
                <span role="status" aria-live="polite" aria-atomic="true">
                    {expired
                        ? "Ready check expired · refreshing match status"
                        : `${match.roster.filter(member => member.ready).length}/${match.roster.length} ready · the fight starts automatically`}
                </span>
                <div>
                    <button ref={readyButtonRef} type="button" className="tower-pvp-ready-button"
                        aria-pressed={Boolean(me?.ready)} disabled={!me || Boolean(busy) || expired} onClick={() => {
                        if (!me) return;
                        if (!readyTimeLeft(deadline)) { setSeconds(0); return; }
                        onReady(!me.ready);
                    }}>{busy === "ready" ? "Updating…" : me?.ready ? "Mark not ready" : "Ready up"}</button>
                    <button type="button" disabled={Boolean(busy)} onClick={() => void leave()}>Leave match</button>
                </div>
            </div>
        </div>
    );
}

function errorText(error: unknown): string {
    if (error instanceof TowerPvpApiError) {
        if (error.errorCode === "member-busy") return "Finish your current battle before entering the Team Arena queue.";
        if (error.errorCode === "version-conflict") return "The match changed. The latest ready check has been restored.";
        if (error.errorCode === "ready-timeout") return "The ready check expired. Queue again when your team is available.";
        return error.message;
    }
    return String((error as Error)?.message ?? error);
}

export function TowerPvpPanel({
    playerName,
    unlocked,
    blockedReason,
    onMatchLockChange,
    onEnter,
}: {
    playerName: string;
    unlocked: boolean;
    blockedReason?: string | null;
    onMatchLockChange: (matchId: string | null) => void;
    onEnter: (match: TowerPvpMatch) => void;
}) {
    const meSlug = towerPlayerSlug(playerName);
    const [presence, setPresence] = useState<TowerPvpPresence>({ state: "idle", match: null, queuePosition: null });
    const [syncState, setSyncState] = useState<PvpSyncState>("checking");
    const [realtimeConnected, setRealtimeConnected] = useState(() => isRealtimeConnected());
    const [busy, setBusy] = useState<"join" | "ready" | "leave" | null>(null);
    const [error, setError] = useState<string | null>(null);
    const presenceRef = useRef<TowerPvpPresence>(presence);
    const mountedRef = useRef(true);
    const pendingExit = useRef<{ choice: TowerPvpPresence; controller: AbortController } | null>(null);
    const requestsRef = useRef(new ArenaQueueRequests());
    const refreshRef = useRef<() => void>(() => {});
    const enteringRef = useRef<string | null>(null);
    const panelRef = useRef<HTMLElement | null>(null);
    const joinButtonRef = useRef<HTMLButtonElement | null>(null);
    const queueCancelButtonRef = useRef<HTMLButtonElement | null>(null);
    const readyButtonRef = useRef<HTMLButtonElement | null>(null);
    const cancelledButtonRef = useRef<HTMLButtonElement | null>(null);
    const transferFocusRef = useRef(false);
    const matchId = presence.state === "matched" ? presence.match.matchId : null;

    useLayoutEffect(() => {
        mountedRef.current = true;
        return () => {
            mountedRef.current = false;
            pendingExit.current?.controller.abort();
        };
    }, []);

    useEffect(() => {
        return onStatus(setRealtimeConnected);
    }, []);

    useMatchFoundSfx(presence.state === "matched", presence.state === "queued" || busy === "join");

    const adoptPresence = useCallback((next: TowerPvpPresence) => {
        const current = presenceRef.current;
        if (current.state === "matched" && next.state === "matched" && current.match.matchId === next.match.matchId
            && current.match.version > next.match.version) return false;
        const currentView = current.state === "matched" ? current.match.status : current.state;
        const nextView = next.state === "matched" ? next.match.status : next.state;
        if (currentView !== nextView && panelRef.current?.contains(document.activeElement)) transferFocusRef.current = true;
        if (pendingExit.current && !sameExitChoice(pendingExit.current.choice, next)) {
            pendingExit.current.controller.abort();
            pendingExit.current = null;
        }
        presenceRef.current = next;
        setPresence(next);
        const nextMatch = next.state === "matched" ? next.match : null;
        onMatchLockChange(nextMatch && nextMatch.status !== "cancelled" ? nextMatch.matchId : null);
        if (nextMatch && (nextMatch.status === "active" || nextMatch.status === "done")) {
            const enterKey = `${nextMatch.matchId}:${nextMatch.status}`;
            if (enteringRef.current !== enterKey) {
                enteringRef.current = enterKey;
                onEnter(nextMatch);
            }
        } else {
            enteringRef.current = null;
        }
        return true;
    }, [onEnter, onMatchLockChange]);

    useEffect(() => {
        let alive = true;
        const requests = requestsRef.current;
        let refreshPending = false;
        const refresh = () => {
            if (!alive) return;
            const signal = requests.beginPoll();
            if (!signal) {
                refreshPending = true;
                return;
            }
            refreshPending = false;
            fetchTowerPvpPresence(playerName, signal).then(next => {
                if (!alive || signal.aborted) return;
                adoptPresence(next);
                setSyncState("live");
            }).catch(_fetchError => {
                if (alive && !signal.aborted) setSyncState("reconnecting");
            }).finally(() => {
                if (requests.finishPoll(signal) && alive && refreshPending) queueMicrotask(refresh);
            });
        };
        refreshRef.current = refresh;
        refresh();
        const stopPush = onTowerKick(kick => {
            if (kick.channel === "reconcile"
                || (kick.channel === "pvp" && (!kick.matchId || !matchId || kick.matchId === matchId))) refresh();
        });
        const stopFallback = visiblePoll(refresh, realtimeConnected ? 20_000 : 2_500, 0.08);
        return () => {
            alive = false;
            requests.cancelPoll();
            stopPush();
            stopFallback();
            if (refreshRef.current === refresh) refreshRef.current = () => {};
        };
    }, [adoptPresence, matchId, playerName, realtimeConnected]);

    async function mutate(label: "join" | "ready" | "leave", request: () => Promise<TowerPvpPresence>) {
        const requests = requestsRef.current;
        if (!requests.beginAction()) return;
        setBusy(label);
        setError(null);
        try {
            const next = await request();
            if (mountedRef.current) adoptPresence(next);
        } catch (requestError) {
            if (!mountedRef.current) return;
            if (requestError instanceof TowerPvpApiError && requestError.match) {
                adoptPresence({ state: "matched", match: requestError.match, queuePosition: null });
            }
            setError(errorText(requestError));
        } finally {
            requests.finishAction();
            if (mountedRef.current) {
                setBusy(null);
                refreshRef.current();
            }
        }
    }

    const match = presence.state === "matched" ? presence.match : null;
    const handleReadyExpiry = useCallback(() => refreshRef.current(), []);

    useEffect(() => {
        if (!transferFocusRef.current) return;
        const target = presence.state === "idle" ? joinButtonRef.current
            : presence.state === "queued" ? queueCancelButtonRef.current
            : match?.status === "ready" ? readyButtonRef.current
            : match?.status === "cancelled" ? cancelledButtonRef.current
            : null;
        if (!target) {
            transferFocusRef.current = false;
            return;
        }
        transferFocusRef.current = false;
        const frame = window.requestAnimationFrame(() => target.focus({ preventScroll: true }));
        return () => window.cancelAnimationFrame(frame);
    }, [match?.status, presence.state]);

    const leave = async () => {
        if (pendingExit.current || (match ? match.status !== "ready" : presence.state !== "queued")) return;
        const controller = new AbortController();
        pendingExit.current = { choice: presence, controller };
        try {
            const confirmed = await gameConfirm(match
                ? "Leave this 2v2 ready check? All four players will need to queue again."
                : "Leave the Team Arena queue?", { signal: controller.signal });
            if (!confirmed || controller.signal.aborted || !mountedRef.current || !sameExitChoice(presence, presenceRef.current)) return;
            const seat = presence.state === "queued" ? presence.queueRequestId : undefined;
            void mutate("leave", async () => (await leaveTowerPvp(playerName, match, seat)).presence);
        } finally {
            if (pendingExit.current?.controller === controller) pendingExit.current = null;
        }
    };

    return (
        <section ref={panelRef} className="tower-pvp-panel" aria-labelledby="tower-pvp-title" aria-busy={Boolean(busy || syncState === "checking")}>
            <header className="tower-pvp-head">
                <div>
                    <span className="tower-pvp-kicker">Public multiplayer · exact 2v2</span>
                    <h2 id="tower-pvp-title">Team Arena</h2>
                </div>
                <div className="tower-pvp-network" role="status" aria-live="polite">
                    <strong>{syncState === "checking" ? "Checking…" : syncState === "reconnecting" ? "Reconnecting…" : presence.state === "queued" ? "Matchmaking" : presence.state === "matched" ? "Match found" : "Open"}</strong>
                    <small>{realtimeConnected ? "Realtime channel connected" : "HTTP recovery mode"}</small>
                </div>
            </header>
            <p className="tower-pvp-intro">Queue solo for a balanced 2v2 on the Tower board. Consumables are off and your rating stays the same. Eligible fights count toward clan objectives. Winners can earn ryo for time fought. With the same four fighters each UTC day, the third qualifying fight pays half, the fourth pays a quarter and later fights pay nothing. Short fights can pay less or nothing.</p>
            {error && <div className="tower-pvp-error" role="alert">{error}</div>}

            {presence.state === "idle" && (
                <div className="tower-pvp-idle">
                    <div><strong>Queue solo</strong><span>{blockedReason ?? "The server forms and owns both teams. Every fighter controls only their own shinobi."}</span></div>
                    <button ref={joinButtonRef} type="button" disabled={!unlocked || Boolean(blockedReason) || Boolean(busy) || syncState !== "live"} onClick={() => {
                        void mutate("join", async () => (await joinTowerPvpQueue(playerName)).presence);
                    }}>{busy === "join" ? "Joining…" : "Find 2v2 match"}</button>
                </div>
            )}

            {presence.state === "queued" && (
                <div className="tower-pvp-queued" role="status">
                    <div className="tower-pvp-search-orb" aria-hidden="true" />
                    <div><strong>Searching for three fighters</strong><span>Queue position {presence.queuePosition} · you can keep this panel open while matchmaking.</span></div>
                    <button ref={queueCancelButtonRef} type="button" disabled={Boolean(busy)} onClick={() => void leave()}>{busy === "leave" ? "Leaving…" : "Cancel"}</button>
                </div>
            )}

            {match?.status === "ready" && (
                <ReadyCheck key={match.matchId + ":" + match.readyDeadlineAt} match={match}
                    meSlug={meSlug} busy={busy} readyButtonRef={readyButtonRef} onExpire={handleReadyExpiry}
                    leave={leave} onReady={ready => {
                        void mutate("ready", async () => {
                            const response = await setTowerPvpReady(playerName, match, ready);
                            return { state: "matched", match: response.match, queuePosition: null };
                        });
                    }} />
            )}

            {match?.status === "cancelled" && (
                <div className="tower-pvp-cancelled" role="status">
                    <strong>Ready check closed</strong>
                    <span>{match.cancellationReason?.replace(/-/g, " ") ?? "A fighter left before the match began."}</span>
                    <button ref={cancelledButtonRef} type="button" disabled={Boolean(busy)} onClick={() => void mutate("leave", async () => (await leaveTowerPvp(playerName, match)).presence)}>Return to lobby</button>
                </div>
            )}
        </section>
    );
}
