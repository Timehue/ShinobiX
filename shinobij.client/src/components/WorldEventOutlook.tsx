import { useState } from 'react';
import { worldEventOutlook, type WorldEventKind } from '../../../shared/world-event-calendar';
import { merchantWait } from '../lib/use-merchant-run';

const NAMES: Record<WorldEventKind, string> = {
    holdout: 'a bandit holdout', messenger: 'the sealed messenger', surge: 'a rift surge', master: 'a wandering master', migration: 'a beast migration',
};

/** The World tab's line on the event calendar: what is on today, and what tomorrow brings. */
export function WorldEventOutlook() {
    const [now] = useState(() => Date.now());
    const { today, tomorrow } = worldEventOutlook(now);
    return <p className="hint" data-world-event-today={today}>
        Today's event is <strong>{NAMES[today]}</strong>. In {merchantWait(tomorrow.at - now)} it is {NAMES[tomorrow.kind]}.
    </p>;
}
