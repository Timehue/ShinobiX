import { cacheDynamicImport } from './lazyWithRetry';
import type * as Models from './pet-model-preload';

// Both the view and the GLTF cache import Three.js. Keep both out of team
// selection, queue discovery and empty lobbies. Reuse the same module promises
// for the real mount so a failed stylesheet is visible to the retry boundary.
export const loadShowdownBattle = cacheDynamicImport(() => import('../components/PetShowdownBattle'));
const loadModels = cacheDynamicImport(() => import('./pet-model-preload'));

export function prepareShowdown() {
    void loadShowdownBattle().catch(() => undefined);
    void loadModels().catch(() => undefined);
}

export const preloadPetColiseumModels: typeof Models.preloadPetColiseumModels = async (...args) => {
    prepareShowdown();
    return (await loadModels()).preloadPetColiseumModels(...args);
};

/** Start the field and both teams together. The existing eight-second model
 * limit must also cover an import stalled before its own timer can start. */
export const warmShowdownModels: typeof Models.warmShowdownModels = async (...args) => {
    prepareShowdown();
    let timer: ReturnType<typeof setTimeout> | undefined;
    try {
        await Promise.race([
            loadModels().then(models => models.warmShowdownModels(...args)).catch(() => undefined),
            new Promise<void>(resolve => { timer = setTimeout(resolve, 8_000); }),
        ]);
    } finally {
        clearTimeout(timer);
    }
};
