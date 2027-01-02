import { retryDynamicImport } from "./lazyWithRetry";

/** Load player requests on demand with the shared chunk retry and timeout. */
export function loadPlayerApi() {
    return retryDynamicImport(() => import("./player-api"));
}
