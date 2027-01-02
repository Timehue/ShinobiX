import { useEffect, useLayoutEffect, useRef } from 'react';
import { createTravelPresentationScope } from './travel-presentation';
import { requestWorldTravel } from './player-travel';

/** The shell's Village shortcut owns its journey across WorldMap mounts. */
export function useHomeVillageTravel(options: {
    name: string | undefined;
    onStart: (arrivalAt: number) => void;
    onArrival: () => void;
    onError: (message: string) => void;
}) {
    const latest = useRef(options);
    useLayoutEffect(() => { latest.current = options; });
    const scope = useRef(createTravelPresentationScope());
    const busy = useRef(false);
    useEffect(() => {
        const active = createTravelPresentationScope();
        scope.current = active;
        busy.current = false;
        return () => active.dispose();
    }, [options.name]);

    return {
        isBusy: () => busy.current,
        async start() {
            if (!latest.current.name || busy.current) return;
            busy.current = true;
            const active = scope.current;
            const owner = latest.current.name;
            const isCurrent = () => active.isCurrent() && latest.current.name === owner;
            try {
                const data = await requestWorldTravel({ destinationSector: 0 });
                if (!isCurrent()) return;
                if (!data.ok) {
                    busy.current = false;
                    latest.current.onError(data.error);
                    return;
                }
                const ms = data.travelMs;
                const arrive = () => {
                    if (!isCurrent()) return;
                    busy.current = false;
                    latest.current.onArrival();
                };
                if (ms === 0) { arrive(); return; }
                latest.current.onStart(Date.now() + ms);
                active.scheduleArrival(arrive, ms);
            } catch {
                if (!isCurrent()) return;
                busy.current = false;
                latest.current.onError('Could not reach the travel server. Please try again.');
            }
        },
    };
}
