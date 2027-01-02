import { useEffect, useRef, useState } from "react";
import type { BeginCharacterSync, Character, VersionedCharacterCommit } from "../types/character";
import { HOME_TIMEOUT_MS, HOME_UNIT, homeProgress, homeRate, homeRemaining, latestHome, sameTarget, type HomeProgress, type HomeTarget } from "../../../shared/residence";

type Action = "start" | "pulse" | "stop" | "pause" | "resume" | "wake";
type Visit = { key: string; live: boolean; needsResume: boolean; due: number };
const slot = (name: string) => "residence.visit." + name;
function remember(name: string, key?: string) {
    try {
        if (key) sessionStorage.setItem(slot(name), key);
        else sessionStorage.removeItem(slot(name));
    } catch { /* A private session still works until the document closes. */ }
}
function restore(name: string): Visit {
    let saved = "";
    const navigation = performance.getEntriesByType("navigation")[0] as PerformanceNavigationTiming | undefined;
    try { if (navigation?.type === "reload") saved = sessionStorage.getItem(slot(name)) || ""; } catch { /* unavailable */ }
    return { key: saved || crypto.randomUUID(), live: !!saved, needsResume: !!saved, due: 0 };
}

// Mounted across the courtyard, both social tabs and the Home spectator view.
// Serialize transitions so a late response cannot put the previous station back.
export function useResidence(character: Character, syncing: BeginCharacterSync, commit: VersionedCharacterCommit) {
    const name = character.name;
    const [visit] = useState(() => restore(name));
    const [clock, setClock] = useState(() => Date.now());
    // Returning from a suspended spectator screen may restart subscriptions.
    // Keep the last authoritative clock offset for the entire visit.
    const serverOffset = useRef(0);
    const [message, setMessage] = useState("");
    const [busy, setBusy] = useState(false);
    const [connected, setConnected] = useState(false);
    // The last Home reply. Any other save refresh replaces the character with
    // the stored save, which does not hold a visit that has earned nothing yet.
    const [reply, setReply] = useState<HomeProgress>();
    const send = useRef<(action: Action, target?: HomeTarget) => void>(() => {});
    const sync = useRef({ syncing, commit });
    useEffect(() => { sync.current = { syncing, commit }; }, [syncing, commit]);

    useEffect(() => {
        let disposed = false, leavingPage = false, pending = 0;
        let queue = Promise.resolve();
        let stopping = false;
        let sleeping = document.hidden;
        const tick = () => setClock(Date.now() + serverOffset.current);
        // Background tabs can coalesce timers into minute-long intervals. Use
        // the same clock for UI and settlement, independent of chat and presence.
        const timer = window.setInterval(() => {
            tick();
            // No background polls. The server accounts for sleep on unlock.
            if (!visit.live || pending || leavingPage || document.hidden || !navigator.onLine || Date.now() < visit.due) return;
            run(stopping ? "stop" : sleeping ? "wake" : visit.needsResume ? "resume" : "pulse");
        }, 1000);
        function run(action: Action, target?: HomeTarget) {
            if (action === "stop") {
                stopping = true;
                remember(name);
                if (!disposed) setConnected(false);
            } else if (action === "start") stopping = false;
            else if (stopping) return;
            const hidden = document.hidden;
            if (visit.needsResume && action === "pause") return;
            pending++;
            if (!disposed && (action === "start" || action === "stop")) setBusy(true);
            queue = queue.then(async () => {
                if (!visit.live && action !== "start") return;
                if (disposed && action !== "stop" && action !== "pause") return;
                const scope = await sync.current.syncing(name);
                if (!scope.isCurrent()) return;
                const response = await fetch("/api/village/home", {
                    method: "POST", headers: { "Content-Type": "application/json" },
                    body: JSON.stringify({ playerName: name, action, visit: visit.key, hidden, ...target, interrupted: visit.needsResume }),
                    keepalive: hidden || action === "stop" || action === "pause",
                    signal: AbortSignal.timeout(12000),
                });
                const data = await response.json();
                if (!scope.isCurrent()) return;
                if (!response.ok) {
                    if (response.status >= 500 || response.status === 429) throw new Error();
                    if (action !== "start" || !visit.live) {
                        visit.live = false;
                        remember(name);
                        if (!disposed) {
                            setConnected(false);
                            setReply(last => last && { ...last, active: null });
                        }
                    }
                    if (!disposed) setMessage(data.error || "Unable to practice here.");
                    return;
                }
                // An immediate first visit can precede the owner's initial baseline.
                // Both paths reject stale snapshots and changes of account.
                if (!scope.commit(data.character, data._saveVersion) && scope.isCurrent()) {
                    sync.current.commit(data.character, data._saveVersion);
                }
                const confirmed = homeProgress(data.character.residence, data.serverNow);
                const lease = confirmed.active;
                visit.live = !!lease;
                if (lease) {
                    const fraction = confirmed.rows.find(r => sameTarget(r, lease))?.fraction ?? 0;
                    const nextXp = Math.ceil((HOME_UNIT - fraction) / homeRate(lease.hidden));
                    visit.due = Date.now() + Math.min(55_000, homeRemaining(confirmed), nextXp);
                }
                visit.needsResume = action === "pause";
                if (!hidden && !document.hidden) sleeping = false;
                remember(name, visit.live && !disposed && !stopping ? visit.key : undefined);
                if (!disposed) {
                    serverOffset.current = data.serverNow - Date.now();
                    setReply(confirmed);
                    setConnected(!stopping && visit.live && !visit.needsResume);
                    setMessage(data.message || "");
                    tick();
                }
            }).catch(() => {
                if (action === "start") visit.live = true;
                if (!sleeping || stopping) visit.needsResume = true;
                visit.due = Date.now() + 15_000;
                if (!disposed) {
                    setConnected(false);
                    setMessage(stopping ? "Practice stopped. Waiting to sync." : "Practice paused while reconnecting.");
                }
            }).finally(() => {
                pending--;
                if (!pending && !disposed) setBusy(false);
            });
        }
        send.current = run;
        function visibility() {
            if (document.hidden) sleeping = true;
            if ((visit.live || pending) && !leavingPage) {
                run(visit.needsResume ? "resume" : !document.hidden && sleeping ? "wake" : "pulse");
            }
        }
        function lost() {
            if (!visit.live || sleeping) return;
            visit.needsResume = true;
            setConnected(false);
            setMessage("Offline • Practice paused");
        }
        function online() {
            if (visit.live && !pending && !leavingPage && !document.hidden) run(stopping ? "stop" : sleeping ? "wake" : "resume");
        }
        function hide() {
            leavingPage = true;
            if (visit.live) run("pause");
        }
        function show() {
            if (!leavingPage) return;
            leavingPage = false;
            if (visit.live) run("resume");
        }
        if (visit.live && visit.needsResume) run("resume");
        document.addEventListener("visibilitychange", visibility);
        window.addEventListener("online", online);
        window.addEventListener("offline", lost);
        window.addEventListener("pagehide", hide);
        window.addEventListener("pageshow", show);
        return () => {
            disposed = true;
            window.clearInterval(timer);
            document.removeEventListener("visibilitychange", visibility);
            window.removeEventListener("online", online);
            window.removeEventListener("offline", lost);
            window.removeEventListener("pagehide", hide);
            window.removeEventListener("pageshow", show);
            // StrictMode remounts before this microtask. Real navigation releases
            // the visit even if a start request is still in flight.
            queueMicrotask(() => {
                if (send.current !== run || leavingPage) return;
                remember(name);
                if (visit.live || pending) run("stop");
            });
        };
    }, [name, visit]);
    const home = homeProgress(latestHome(character.residence, reply), clock);
    const active = connected && home.active && (home.active.hidden || clock - home.active.cursor <= HOME_TIMEOUT_MS) ? home.active : null;
    return { home, active, busy, message, clock,
        train: (target: HomeTarget) => send.current("start", target),
        stop: () => send.current("stop") };
}
