import { useEffect, useRef } from 'react';

/**
 * Someone the player goes with (the merchant's cart, a courier) has moved on:
 * `ride` is the sector to follow them to, or null. Tried at most four times for
 * each step, once per fresh report of the run, and never while the player is held up or in a fight.
 */
export function useCarriedRide(run: { id: string } | null, ride: number | null, held: boolean, fighting: () => boolean, travel: (sector: number) => void) {
    const tried = useRef({ key: '', tries: 0 });
    const go = useRef({ fighting, travel });
    useEffect(() => { go.current = { fighting, travel }; });
    useEffect(() => {
        if (ride === null || held || go.current.fighting()) return;
        const key = `${run?.id}:${ride}`;
        if (tried.current.key !== key) tried.current = { key, tries: 0 };
        if (tried.current.tries >= 4) return;
        tried.current.tries += 1;
        go.current.travel(ride);
    }, [run, ride, held]);
}
