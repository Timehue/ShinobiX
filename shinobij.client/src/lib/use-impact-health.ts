import { useCallback, useState } from "react";
import { healthBeforeContact, type CombatHitEvent } from "./combat-presentation";

type Pending = { scope: string; hits: readonly CombatHitEvent[] };

/** Keep the bars on the same frame as the hit numbers. The authoritative
 * session stays current for controls, targeting, and turn resolution. */
export function useImpactHealth(scope: string) {
    const [pending, setPending] = useState<Pending[]>([]);

    const holdHealth = useCallback((hits: readonly CombatHitEvent[]) => {
        if (!hits.some(hit => hit.kind === "damage" || hit.kind === "heal")) return;
        const batch = { scope, hits };
        setPending(rows => [...rows, batch]);
        return () => setPending(rows => rows.filter(row => row !== batch));
    }, [scope]);

    const waiting = pending.flatMap(row => row.scope === scope ? row.hits : []);
    const visibleHp = (id: string, hp: number, maxHp: number) =>
        waiting.length ? healthBeforeContact(id, hp, maxHp, waiting) : hp;

    return { holdHealth, visibleHp };
}
