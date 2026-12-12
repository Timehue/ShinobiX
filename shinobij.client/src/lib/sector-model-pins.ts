import { useSyncExternalStore } from "react";
import { revisions, residentAssets, portraitModels, subscribe, snapshot } from "virtual:sector-model-pins";

export function useSectorModelPins() {
    useSyncExternalStore(subscribe, snapshot, snapshot);
    return {revisions, residentAssets, portraitModels};
}
