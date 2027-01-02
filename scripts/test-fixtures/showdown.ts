import { createShowdownSession, showdownStateView } from "../../api/_pet-showdown/engine.js";
import type { Pet } from "../../api/_pet-sim/pet-types.js";
import { showdownTeamSize, type ShowdownStateView } from "../../shared/pet-showdown-contract.js";

/** Build the server's actual wire shape for browser API tests. */
export function showdownFixture(overrides: Partial<ShowdownStateView> = {}): ShowdownStateView {
    const format = overrides.format ?? "1v1";
    const roster = (prefix: string) => Array.from({ length: showdownTeamSize(format) }, (_, i): Pet => {
        const id = prefix + (i ? "-" + i : "");
        return {
            id, name: id, rarity: "standard", level: 30, xp: 0, maxLevel: 100, hp: 800,
            attack: 120, defense: 90, speed: 60, unlockedForPve: true, element: "Fire", role: "tracker", jutsus: [],
        };
    });
    const session = createShowdownSession({
        sessionId: "sealed", playerName: "Rin", format, tier: "warrior", seed: 41,
        playerPets: roster("owned-pet"), enemyPets: roster("rival-pet"),
        enemyTeamName: "East Road", rewardEligible: false,
    });
    return JSON.parse(JSON.stringify({ ...showdownStateView(session), ...overrides }));
}
