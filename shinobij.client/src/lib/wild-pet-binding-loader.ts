import { useEffect } from "react";
import type { Pet } from "../types/pet";
import { cacheDynamicImport, lazyWithRetry } from "./lazyWithRetry";

const loadWildPetBinding = cacheDynamicImport(() => import("../components/WildPetBinding").then(m => ({ default: m.WildPetBinding })));
export const WildPetBinding = lazyWithRetry(loadWildPetBinding);

// Share the in-flight screen code with the eventual encounter. No battle
// request or model loading takes place until the player commits.
export function warmWildPetBinding() {
    void loadWildPetBinding().catch(() => undefined);
}

export function useWarmWildPetBinding(activePetEncounter: Pet | null) {
    useEffect(() => {
        if (activePetEncounter) warmWildPetBinding();
    }, [activePetEncounter]);
}
