import dragon from "../assets/combat-actors/creatures/apex-ai-ember-drake-idle.webp";
import beast from "../assets/combat-actors/creatures/apex-ai-ancient-chakra-beast-idle.webp";
import revenant from "../assets/combat-actors/bosses/tower-spectral-boss-idle.webp";
import warlord from "../assets/combat-actors/bosses/tower-armored-boss-idle.webp";
import oni from "../assets/combat-actors/bosses/clan-boss-oni-idle.webp";

// The hub's clearing needs a full figure even when custom artwork is missing.
export const weeklyBossCardFallback = oni;

// Only these transparent, full-length paintings can stand directly on the floor.
// A custom portrait may be a headshot and needs its own fitted model.
const figures = new Map([
    ["ashen-dragon", dragon],
    ["moonshadow-oni", oni],
    ["frostfang-warlord", warlord],
    ["stormveil-beast", beast],
    ["deathsgate-revenant", revenant],
]);

export function weeklyBossFigure(id: string) {
    return figures.get(id);
}

export function isWeeklyBossFigure(url: string) {
    return [...figures.values()].includes(url);
}
