import { useEffect, useLayoutEffect, useRef, useState, type Dispatch, type SetStateAction } from "react";
import type { Character } from "../types/character";
import type { CreatorEvent } from "../types/vn";
import { loadStoryTrigger } from "./story-trigger-loader";
import { nextNarrativeDelivery } from "./story-history";
import { acknowledgeStoryReport, nextPendingStoryReport, recordStoryReportConflict } from "./story-history-mutations";

/**
 * Retry narrative bookkeeping and recover a pending zero-reward aftermath.
 *
 * The 6 s retries below do real work for a report the server refused or never
 * received (both report functions turn a network error into `{ ok: false }`),
 * and for a story or epilogue content download that failed (both content
 * loaders forget a failed fetch, so the next attempt requests it again).
 *
 * They cannot recover a CODE chunk that failed to load: story-trigger,
 * story-road-events, story-epilogue-loader or hollow-rifts. The browser caches
 * that failure for the page, so each retry rejects at once without a request
 * (see ./lazyWithRetry), and all it costs is a timer and an empty render every
 * 6 s. Nothing is lost: the pending work is saved on the character
 * (pendingStoryReports, storyEpilogues, riftFirstClears), and the next page
 * load picks it up. Forcing a reload from this background effect would
 * interrupt whatever the player is doing, for bookkeeping they never see.
 * Note that WorldMap imports story-road-events and hollow-rifts statically
 * (Missions imports hollow-rifts too), so a failure here also breaks those
 * screens for the page, as world-state's nudgeVillageIntel documents for
 * village-intel.
 */
/** Wait before re-sending a refused story report: 6 s, doubling, at most 10 min. */
export function storyReportRetryDelay(failuresInARow: number): number {
    const steps = Math.max(0, Math.min(10, Math.floor(failuresInARow) - 1));
    return Math.min(10 * 60_000, 6_000 * 2 ** steps);
}

export function useStoryDelivery({
    character,
    activeEvent,
    blocked,
    triggeredEvents,
    accountIsCurrent,
    setCharacter,
    openEpilogue,
}: {
    character: Character | null;
    activeEvent: CreatorEvent | null;
    blocked: boolean;
    triggeredEvents: string[];
    accountIsCurrent: (name: string) => boolean;
    setCharacter: Dispatch<SetStateAction<Character | null>>;
    openEpilogue: (event: CreatorEvent) => void;
}) {
    const inFlight = useRef(new Set<string>());
    // Reports that just failed, held until their 6 s retry fires. Without this
    // the effect re-POSTed on every character change (about once a second
    // during idle regen) instead of once per retry.
    const backingOff = useRef(new Set<string>());
    // Failures in a row per report. A refusal that cannot clear until the
    // player changes something (a level or progress gate, an unknown event)
    // used to be re-sent every 6 s for the whole session; each failure now
    // doubles the wait, up to 10 minutes, and a success forgets the count.
    const failures = useRef(new Map<string, number>());
    const [retry, setRetry] = useState(0);
    const accountIsCurrentRef = useRef(accountIsCurrent);
    const openEpilogueRef = useRef(openEpilogue);
    useLayoutEffect(() => {
        accountIsCurrentRef.current = accountIsCurrent;
        openEpilogueRef.current = openEpilogue;
    }, [accountIsCurrent, openEpilogue]);

    useEffect(() => {
        if (!character) return;
        const report = nextPendingStoryReport(character);
        if (!report) return;
        const account = character.name.trim().toLowerCase();
        const key = `${account}:${report.kind}:${report.eventId}:${report.trait}`;
        if (inFlight.current.has(key) || backingOff.current.has(key)) return;
        inFlight.current.add(key);
        const retryLater = () => {
            const count = (failures.current.get(key) ?? 0) + 1;
            failures.current.set(key, count);
            backingOff.current.add(key);
            window.setTimeout(() => {
                backingOff.current.delete(key);
                setRetry((value) => value + 1);
            }, storyReportRetryDelay(count));
        };
        const send = report.kind === "interlude"
            ? loadStoryTrigger().then(({ reportStoryInterlude }) => reportStoryInterlude(character, report.eventId, report.trait))
            : import("./story-road-events").then(({ reportStoryRoadEvent }) => reportStoryRoadEvent(character.name, report.eventId, report.trait));
        void send.then((result) => {
            if (result.ok && result.trait === report.trait) {
                failures.current.delete(key);
                setCharacter((current) => current?.name.trim().toLowerCase() === account
                    ? acknowledgeStoryReport(current, report)
                    : current);
            } else if (result.reason === "conflict") {
                setCharacter((current) => current?.name.trim().toLowerCase() === account
                    ? recordStoryReportConflict(current, report, result.recordedTrait)
                    : current);
            } else {
                retryLater();
            }
        }).catch(retryLater)
            .finally(() => inFlight.current.delete(key));
    }, [character, retry, setCharacter]);

    useEffect(() => {
        if (!character || activeEvent || blocked) return;
        const pending = nextNarrativeDelivery(character, triggeredEvents);
        if (!pending) return;
        let stale = false;
        const eventPromise = pending.kind === "epilogue"
            ? loadStoryTrigger().then(({ selectStoryEpilogueEvent }) => selectStoryEpilogueEvent(
                character, pending.receipt.lane, pending.receipt.presentationTraits,
            ))
            : import("./hollow-rifts").then(({ riftFirstClearEvent }) => riftFirstClearEvent(pending.riftId, "shadow"));
        void eventPromise.then((event) => {
            if (stale || !accountIsCurrentRef.current(character.name)) return;
            if (event) openEpilogueRef.current(event);
        }).catch(() => window.setTimeout(() => setRetry((value) => value + 1), 6_000));
        return () => { stale = true; };
    }, [activeEvent, blocked, character, retry, triggeredEvents]);
}

export function StoryDeliveryHost(props: Parameters<typeof useStoryDelivery>[0]) {
    useStoryDelivery(props);
    return null;
}
