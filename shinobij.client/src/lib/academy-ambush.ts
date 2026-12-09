import type { Character } from "../types/character";
import type { Wanderer } from "../../../shared/wanderer-roster";
import { normalizeOnboardingStep } from "./onboarding-step";

/** Must match ACADEMY_AMBUSH_NAME in api/story/_academy-ambush.ts. */
export const ACADEMY_AMBUSH_BEAR = "Crystal Bear";

/** The bear charges on the first step into a numbered sector during the
 *  Academy's world beat, once, and only with a companion along. The server
 *  checks the same conditions before it builds the fight. */
export function academyAmbushDue(input: {
    character: Pick<Character, "onboardingStep" | "academySectorVisited" | "academyAmbushCleared">;
    screen: string;
    currentSector: number;
    hasCompanion: boolean;
}): boolean {
    return normalizeOnboardingStep(input.character.onboardingStep) === "sectorReturn"
        && input.screen === "worldMap"
        && input.currentSector >= 1
        && input.hasCompanion
        && input.character.academySectorVisited !== true
        && input.character.academyAmbushCleared !== true;
}

export const ACADEMY_BEAR_WANDERER_ID = "academy-ambush-bear";
/** How long the charge may take before the fight opens anyway (a blocked path,
 *  a sector view that draws no ground actors). */
export const ACADEMY_BEAR_CHARGE_FALLBACK_MS = 9000;

/** The bear as a ground actor: it spawns a few tiles from the player, inside a
 *  pursuer's spotting range, and the existing road-beast pipeline runs it at
 *  them. Client-only and scripted; the fight itself is built on the server. */
export function academyBearWanderer(playerTile: number): Wanderer {
    const tile = Math.max(0, Math.min(143, Math.floor(Number(playerTile) || 0)));
    const col = tile % 12;
    const row = Math.floor(tile / 12);
    // Come from the roomier side, four tiles off, one row up or down.
    const bearCol = col >= 6 ? col - 4 : col + 4;
    const bearRow = row >= 6 ? row - 1 : row + 1;
    const homeTile = bearRow * 12 + bearCol;
    return {
        id: ACADEMY_BEAR_WANDERER_ID,
        name: ACADEMY_AMBUSH_BEAR,
        archetype: "beast",
        avatarKey: "beast",
        verb: "petDuel",
        movement: "pursue",
        level: 1,
        homeTile,
        waypoints: [homeTile],
        greeting: "It lowers its head and charges.",
        tellTint: "#ff8a6b",
        roadBeastArt: {
            speciesId: "legendary-9",
            pose: "/pet-poses/legendary-9-idle.webp",
            atlas: "/pet-models/warfront-impostors/roster/legendary-9.webp",
            // Bigger than a road beast, so the charge reads as a threat.
            scale: 1.7,
        },
    };
}

/** What the companion says while you pick orders, one line per round. Each
 *  line names a button the player can see on the command deck. */
const COACH_LINES = [
    "It's coming at us! Pick one of my moves, and I'll hit it.",
    "Nice hit! Every move costs stamina. If I run low, pick Rest so I can catch my breath.",
    "If it's winding up a big swing, pick Guard. I'll take less damage.",
    "Getting hit fills my signature meter. When it reads READY, use my signature move!",
    "We've got it on the run. Keep hitting it!",
] as const;

export function academyAmbushCoachLine(round: number): string {
    const index = Math.max(0, Math.min(COACH_LINES.length - 1, Math.floor(Number(round) || 0)));
    return COACH_LINES[index];
}
