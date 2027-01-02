import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import { setSharedBoostEvent } from "../lib/boost-event-state";
import { serverNow } from "../lib/server-clock";
import {
    BOOST_MAX_HOURS,
    BOOST_MIN_HOURS,
    BOOST_MULTIPLIER_OPTIONS,
    BOOST_TARGETS,
    BOOST_TARGET_INFO,
    defaultBoostTitle,
    formatBoostMultiplier,
    formatBoostTimeLeft,
    isBoostEventActive,
    sanitizeBoostEvent,
    type BoostEvent,
    type BoostTarget,
} from "../../../shared/boost-event";
import "./AdminBoostEventPanel.css";

const API = "/api/admin/boost-event";
const DURATION_PRESETS = [1, 3, 6, 12, 24, 48, 72];

type EventChange =
    | { action: "start"; multiplier: number; targets: BoostTarget[]; hours: number; title?: string }
    | { action: "stop"; eventId: string };

async function call(credential: string, signal: AbortSignal, change?: EventChange): Promise<BoostEvent | null> {
    const response = await fetch(API, {
        headers: { "Content-Type": "application/json", "x-admin-password": credential },
        ...(change && { method: "POST", body: JSON.stringify(change) }),
        signal,
    });
    const data = await response.json().catch(() => null);
    if (!response.ok || data?.error) throw new Error(typeof data?.error === "string" ? data.error : "The event is unavailable.");
    const invalid = new Error("The server did not confirm the event. Check its status before trying again.");
    if (change && data?.ok !== true) throw invalid;
    if (change?.action === "stop") {
        // A replay after the first stop sees an empty slot.
        if (data.stopped !== null && data.stopped?.id !== change.eventId) throw invalid;
        return null;
    }
    const current = sanitizeBoostEvent(data?.event);
    if (change) {
        if (!current || !data.event.id || current.multiplier !== change.multiplier
            || current.endsAt - current.startsAt !== change.hours * 3_600_000
            || change.targets.length !== current.targets.length || change.targets.some(t => !current.targets.includes(t))
            || (change.title && change.title !== current.title)) throw invalid;
        return current;
    }
    if (typeof data?.active !== "boolean" || (data.event !== null && !current) || (data.active && !current)) throw invalid;
    return data.active ? current : null;
}

/**
 * World Events → Boost Event. Start a timed multiplier (training gains, battle
 * and mission growth, jutsu lesson speed) for a set number of hours, or end
 * the running one early. The server announces the start to every village.
 */
export function AdminBoostEventPanel({ credential }: { credential: string }) {
    return <BoostEditor key={credential} credential={credential} />;
}

function BoostEditor({ credential }: { credential: string }) {
    const [event, setEvent] = useState<BoostEvent | null>(null);
    const [loaded, setLoaded] = useState(false);
    const [busy, setBusy] = useState(false);
    const [error, setError] = useState("");
    // Server-synced clock: an event's startsAt is the SERVER's time, so a local
    // clock that runs behind would call a just-started event "not yet running".
    const [now, setNow] = useState(() => serverNow());
    const [multiplier, setMultiplier] = useState<number>(2);
    const [hours, setHours] = useState(6);
    const [targets, setTargets] = useState<BoostTarget[]>(["training"]);
    const [title, setTitle] = useState("");
    const [confirmStop, setConfirmStop] = useState<string | null>(null);
    const pending = useRef<AbortController | null>(null);
    useLayoutEffect(() => () => {
        pending.current?.abort();
        pending.current = null;
    }, []);

    const sync = useCallback(async (change?: EventChange) => {
        if (pending.current) return;
        const request = new AbortController();
        pending.current = request;
        const timeout = window.setTimeout(() => request.abort(), 20_000);
        setBusy(true);
        setError("");
        try {
            const current = await call(credential, request.signal, change);
            if (pending.current !== request) return;
            setNow(Math.max(serverNow(), current?.startsAt ?? 0));
            setEvent(current);
            setSharedBoostEvent(current);
            setLoaded(true);
            setConfirmStop(null);
        } catch (e) {
            if (pending.current !== request) return;
            setError(e instanceof Error && !request.signal.aborted ? e.message : "Unable to verify the boost. Refresh to check its status.");
            setLoaded(false);
            setConfirmStop(null);
        } finally {
            window.clearTimeout(timeout);
            if (pending.current === request) {
                pending.current = null;
                setBusy(false);
            }
        }
    }, [credential]);

    // eslint-disable-next-line react-hooks/set-state-in-effect
    useEffect(() => { void sync(); }, [sync]);
    useEffect(() => {
        const id = window.setInterval(() => setNow(Math.max(serverNow(), event?.startsAt ?? 0)), 30_000);
        return () => window.clearInterval(id);
    }, [event]);

    const active = isBoostEventActive(event, now) ? event : null;

    const toggleTarget = (target: BoostTarget) => setTargets((current) => (
        current.includes(target) ? current.filter((t) => t !== target) : [...current, target]
    ));

    function start() {
        if (loaded && !active && targets.length) {
            void sync({ action: "start", multiplier, targets, hours, title: title.trim() || undefined });
        }
    }

    return (
        <section className="boost-admin" aria-label="Boost event administration">
            <header>
                <span>WORLD EVENT OPERATIONS</span>
                <h3>Boost Event</h3>
                <p>Turn on a timed multiplier for every player. It ends by itself when the time runs out.</p>
            </header>
            {error && <p role="alert" className="boost-admin__error">{error} <button type="button" onClick={() => { void sync(); }}>Retry</button></p>}
            {!loaded ? !error && <p>Loading…</p> : active ? (
                <div className="boost-admin__live">
                    <strong>{active.title.startsWith(formatBoostMultiplier(active.multiplier)) ? active.title : `${formatBoostMultiplier(active.multiplier)} · ${active.title}`}</strong>
                    <p>{active.targets.map((t) => BOOST_TARGET_INFO[t].label).join(" · ")}</p>
                    <p>Ends {new Date(active.endsAt).toLocaleString()} ({formatBoostTimeLeft(active.endsAt, now)})</p>
                    {confirmStop === active.id ? (
                        <div className="boost-admin__confirm">
                            <p>End it now? Training sessions and lessons already started keep their boost.</p>
                            <button type="button" className="danger-button" disabled={busy} onClick={() => { void sync({ action: "stop", eventId: active.id }); }}>End event now</button>
                            <button type="button" disabled={busy} onClick={() => setConfirmStop(null)}>Keep it running</button>
                        </div>
                    ) : (
                        <button type="button" className="danger-button" disabled={busy} onClick={() => setConfirmStop(active.id)}>End event early</button>
                    )}
                </div>
            ) : (
                <form onSubmit={(e) => { e.preventDefault(); start(); }}>
                    <fieldset disabled={busy}>
                        <legend>What gets boosted</legend>
                        {BOOST_TARGETS.map((target) => (
                            <label key={target} className="boost-admin__target">
                                <input type="checkbox" checked={targets.includes(target)} onChange={() => toggleTarget(target)} />
                                <span><strong>{BOOST_TARGET_INFO[target].label}</strong><small>{BOOST_TARGET_INFO[target].detail}</small></span>
                            </label>
                        ))}
                    </fieldset>
                    <div className="boost-admin__fields">
                        <label>Multiplier
                            <select disabled={busy} value={multiplier} onChange={(e) => setMultiplier(Number(e.target.value))}>
                                {BOOST_MULTIPLIER_OPTIONS.map((m) => <option key={m} value={m}>{formatBoostMultiplier(m)}</option>)}
                            </select>
                        </label>
                        <label>How long
                            <select disabled={busy} value={hours} onChange={(e) => setHours(Number(e.target.value))}>
                                {DURATION_PRESETS.filter((h) => h >= BOOST_MIN_HOURS && h <= BOOST_MAX_HOURS).map((h) => (
                                    <option key={h} value={h}>{h} hour{h === 1 ? "" : "s"}</option>
                                ))}
                            </select>
                        </label>
                        <label>Title (optional)
                            <input disabled={busy} maxLength={60} value={title} placeholder={targets.length ? defaultBoostTitle(multiplier, targets) : "Pick a target"} onChange={(e) => setTitle(e.target.value)} />
                        </label>
                    </div>
                    <p>Starting it posts an announcement to every village chat.</p>
                    <button type="submit" disabled={busy || targets.length === 0}>{busy ? "Starting…" : `Start ${formatBoostMultiplier(multiplier)} for ${hours}h`}</button>
                </form>
            )}
        </section>
    );
}
