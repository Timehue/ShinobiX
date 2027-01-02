import { useMemo, useSyncExternalStore } from "react";
import type { Character } from "../types/character";
import { activeBreedingParents } from "./pet";
import { subscribeSharedNow } from "./shared-now-store";

const idle = () => () => undefined;

/** The session keeps the same pair until release. Only a change of that pair
 * or crossing its deadline needs to render an open roster again. */
export function useBreedingParentIds(character?: Character): Set<string> {
    const session = character?.petBreeding;
    const read = () => activeBreedingParents(session);
    const parents = useSyncExternalStore(session?.state === "breeding" ? subscribeSharedNow : idle, read, read);
    return useMemo(() => new Set<string>(parents), [parents]);
}
