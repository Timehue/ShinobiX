import { useEffect, useState } from 'react';
import { HOLLOW_GATE_FISSURE_BEAT_MS } from './hollow-gate-arena';

/** Render the current beat immediately on return. Wall time keeps advancing
 * while the map is hidden, so there are no missed eruptions to replay. */
export function useFissureClock(inSight: boolean) {
    const [now, setNow] = useState(() => Date.now());
    useEffect(() => {
        if (!inSight) return;
        let timer = 0;
        let cached = false;
        const tick = () => {
            window.clearTimeout(timer);
            if (document.hidden || cached) return;
            const time = Date.now();
            setNow(time);
            timer = window.setTimeout(tick, HOLLOW_GATE_FISSURE_BEAT_MS - time % HOLLOW_GATE_FISSURE_BEAT_MS + 5);
        };
        const hide = () => { cached = true; window.clearTimeout(timer); };
        const show = () => { cached = false; tick(); };
        document.addEventListener('visibilitychange', tick);
        window.addEventListener('pagehide', hide);
        window.addEventListener('pageshow', show);
        tick();
        return () => {
            window.clearTimeout(timer);
            document.removeEventListener('visibilitychange', tick);
            window.removeEventListener('pagehide', hide);
            window.removeEventListener('pageshow', show);
        };
    }, [inSight]);
    return now;
}
