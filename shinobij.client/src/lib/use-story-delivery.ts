import { useEffect, useEffectEvent, useLayoutEffect, useRef, useState, type Dispatch, type SetStateAction } from "react";
import type { Character, PendingStoryReport } from "../types/character";
import { reportChosenInterlude, reportStoryRoadEvent } from "./story-report";
import type { CreatorEvent } from "../types/vn";
import { loadStoryTrigger } from "./story-trigger-loader";
import { nextNarrativeDelivery } from "./story-history";
import { acknowledgeStoryReport, nextPendingStoryReport, recordStoryReportConflict } from "./story-history-mutations";

/** Wait before re-sending a refused story report: 6 s, doubling, at most 10 min. */
export function storyReportRetryDelay(failuresInARow: number): number {
    const steps = Math.max(0, Math.min(10, Math.floor(failuresInARow) - 1));
    return Math.min(10 * 60_000, 6_000 * 2 ** steps);
}

function deliveryQueue() {
    return {
        owner: new AbortController(), sending: false,
        failures: new Map<string, number>(), timers: new Map<string, number>(),
    };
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
    // One write at a time per session. A refused report waits independently
    // so a level gate on one event does not block the rest of the journal.
    const queue = useRef<ReturnType<typeof deliveryQueue> | null>(null);
    useLayoutEffect(() => {
        const current = deliveryQueue();
        queue.current = current;
        return () => {
            current.owner.abort();
            for (const timer of current.timers.values()) window.clearTimeout(timer);
            queue.current = null;
        };
    }, [character?.name]);
    const [retry, setRetry] = useState(0);
    const accountIsCurrentRef = useRef(accountIsCurrent);
    useLayoutEffect(() => {
        accountIsCurrentRef.current = accountIsCurrent;
    }, [accountIsCurrent]);

    useEffect(() => {
        const current = queue.current;
        if (!character || !current || current.sending || !accountIsCurrentRef.current(character.name)) return;
        const keyFor = (report: PendingStoryReport) => `${report.kind}:${report.eventId}:${report.trait}`;
        const report = nextPendingStoryReport(character, row => !current.timers.has(keyFor(row)));
        if (!report) return;
        const key = keyFor(report);
        const signal = current.owner.signal;
        const isCurrent = () => !signal.aborted && accountIsCurrentRef.current(character.name);
        const retryLater = () => {
            if (!isCurrent()) return;
            const count = (current.failures.get(key) ?? 0) + 1;
            current.failures.set(key, count);
            current.timers.set(key, window.setTimeout(() => {
                current.timers.delete(key);
                setRetry(value => value + 1);
            }, storyReportRetryDelay(count)));
        };
        current.sending = true;
        const send = report.kind === "interlude" ? reportChosenInterlude : reportStoryRoadEvent;
        void send(character.name, report.eventId, report.trait, signal).then(result => {
            if (!isCurrent()) return;
            if (!result.ok && result.reason !== "conflict") return retryLater();
            current.failures.delete(key);
            setCharacter(latest => {
                if (signal.aborted || latest?.name !== character.name) return latest;
                return result.ok ? acknowledgeStoryReport(latest, report)
                    : recordStoryReportConflict(latest, report, result.recordedTrait);
            });
        }).catch(retryLater).finally(() => {
            current.sending = false;
            if (isCurrent() && current.timers.has(key)) setRetry(value => value + 1);
        });
    }, [character, retry, setCharacter]);

    // Ordinary save and roster updates may replace the character object many
    // times during one download. Only the pending scene owns its retry timer.
    const pending = character && !blocked && !activeEvent ? nextNarrativeDelivery(character, triggeredEvents) : undefined;
    const sceneKey = pending && JSON.stringify([character?.name, character?.storyVillage || character?.village, pending]);
    const loadScene = useEffectEvent(async (key: string) => {
        if (key !== sceneKey || !character || !pending) return;
        if (pending.kind === "epilogue") {
            const { selectStoryEpilogueEvent } = await loadStoryTrigger();
            return selectStoryEpilogueEvent(character, pending.receipt.lane, pending.receipt.presentationTraits);
        }
        const { riftFirstClearEvent } = await import("./hollow-rifts");
        return riftFirstClearEvent(pending.riftId, "shadow");
    });
    const showScene = useEffectEvent((key: string, event: CreatorEvent) => {
        if (key === sceneKey && character && accountIsCurrent(character.name)) openEpilogue(event);
    });

    useEffect(() => {
        if (!sceneKey) return;
        let stopped = false;
        let timer: number | undefined;
        const request = () => {
            void loadScene(sceneKey).then(event => {
                if (!stopped && event) showScene(sceneKey, event);
            }, () => {
                if (!stopped) timer = window.setTimeout(request, 6_000);
            });
        };
        request();
        return () => {
            stopped = true;
            window.clearTimeout(timer);
        };
    }, [sceneKey]);
}

export function StoryDeliveryHost(props: Parameters<typeof useStoryDelivery>[0]) {
    useStoryDelivery(props);
    return null;
}
