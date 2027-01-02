import type { Pet } from "../types/pet";
import { petCombatModel, showdownFighterIdentity, type PetCombatModelConfig, type ShowdownFighterView } from "./pet-3d-models";
import { preloadPetGlbAtlas } from "./pet-glb-atlas";
import { supportsPetWebGl2 } from "./pet-webgl-capability";
import { preloadPetGltf } from "./pet-gltf-preload";
import { paintedPetUrl } from "./companion-animation";

/** Preloading asks the capability question once per page. It runs on every pet
 *  selection and before every Showdown, and WebKit keeps a released probe context
 *  counted against the page's live-context limit until garbage collection: fifty
 *  back-to-back probes evicted a live WebGL2 context there. The battle still
 *  makes its own check when it mounts. */
let preloadWebGl2: boolean | undefined;
const canDrawPetModels = (): boolean => (preloadWebGl2 ??= supportsPetWebGl2());

/** Begin fetching and parsing every approved matchup model while the player is
 * still on the Coliseum selection screen. Keeping this in a dynamically loaded
 * module preserves the app's cold-start bundle. Completion means the renderer's
 * shared GLTF cache has parsed models and atlas loads have settled; it does not
 * assert Canvas, shader, or GPU readiness.
 *
 * Without WebGL2 nothing here is ever drawn (the battle uses its 2D stage), so
 * nothing is fetched. */
export async function preloadPetColiseumModels(
    pets: readonly Pet[],
    selectModel: (model: PetCombatModelConfig | null) => PetCombatModelConfig | null = (model) => model,
): Promise<void> {
    if (!canDrawPetModels()) return;
    const urls = new Set<string>();
    const loads: Array<Promise<unknown>> = [];
    for (const pet of pets) {
        const config = selectModel(petCombatModel(pet));
        if (!config) continue;
        const url = paintedPetUrl(config.url);
        if (urls.has(url)) continue;
        urls.add(url);
        loads.push(preloadPetGlbAtlas(url), preloadPetGltf(url));
    }
    await Promise.all(loads);
}

/** How long a battle may wait on cold models before it starts anyway. The
 *  fallback is not a worse-looking fight, it is an INVISIBLE fighter (the
 *  renderer suspends with a null fallback), so waiting is the better trade —
 *  but never unboundedly, because a stalled CDN must not strand a player in a
 *  lobby with a dead button. */
const SHOWDOWN_MODEL_WARMUP_TIMEOUT_MS = 8000;

/**
 * Warm every model a Showdown session is about to render — BOTH teams.
 *
 * The opponent half is the one that was missing. A Showdown mounts straight
 * into the fight, and an unwarmed GLB suspends against `fallback={null}`: the
 * enemy is not a placeholder for those seconds, it is absent, while your own
 * preloaded pet stands there alone. That reads as a broken fight rather than an
 * opponent — which is the whole reason a level-matched AI is worth having.
 *
 * `ownPets` is your live roster when the caller has it, so your own fighters
 * resolve through their save record (evolution stage included) exactly as the
 * renderer will resolve them.
 *
 * Never rejects and never waits forever: a warm-up is an optimisation, and a
 * failed one must still let the fight start.
 *
 * Warming follows the same capability probe as mounting. Without WebGL2 the
 * battle draws its 2D stage and never mounts the Canvas these models are for,
 * so fetching and decoding them would only hold that stage back, on exactly
 * the devices least able to spare the work.
 */
export async function warmShowdownModels(
    state: { player: readonly ShowdownFighterView[]; enemy: readonly ShowdownFighterView[] },
    ownPets?: readonly Pet[],
): Promise<void> {
    if (!canDrawPetModels()) return;
    const roster = [...state.player, ...state.enemy].map((view) => showdownFighterIdentity(view, ownPets));
    let timeout: ReturnType<typeof setTimeout> | undefined;
    try {
        await Promise.race([
            preloadPetColiseumModels(roster).catch(() => undefined),
            new Promise<void>((resolve) => {
                timeout = setTimeout(resolve, SHOWDOWN_MODEL_WARMUP_TIMEOUT_MS);
            }),
        ]);
    } finally {
        // A warm reentry should not leave its eight-second fallback scheduled.
        // This only retires the timer; timed-out model loads may still finish.
        clearTimeout(timeout);
    }
}
