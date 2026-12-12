import type { Character } from "../types/character";
import {
    PET_TUTORIAL_UNLOCKS,
    normalizePetTutorialProgress,
} from "../../../shared/pet-tutorial";
import type { Wanderer } from "./wanderers";
import { sectorWandererHomeTile } from "./wanderer-placement";

export const PET_MENTOR_WANDERER_ID = "pet-mentor-tomoe";
export const PET_MENTOR_SECTOR = 11;
export const PET_MENTOR_NAME = "Tamer Tomoe";

export function fieldLessonFor(
    character: Pick<Character, "level" | "pets" | "petTutorialProgress">,
) {
    const completed = new Set(normalizePetTutorialProgress(character.petTutorialProgress).completedLessonIds);
    return PET_TUTORIAL_UNLOCKS.find((entry) => (
        character.level >= entry.minLevel
        && character.pets.length >= entry.minPets
        && !completed.has(entry.id)
    ));
}

export function petMentorWandererFor(
    character: Pick<Character, "level" | "pets" | "petTutorialProgress">,
    sector: number | null,
): Wanderer[] {
    if (sector !== PET_MENTOR_SECTOR) return [];
    const lesson = fieldLessonFor(character);
    if (!lesson) return [];
    const home = sectorWandererHomeTile(PET_MENTOR_WANDERER_ID, sector);
    const greeting = lesson.id === "bond"
        ? "I'm Tomoe, a companion trainer. This is Kuro; he grew his second tail through years of working with me, a change called Bondwake. My first lesson covers your pet's role, element, and readiness for battle."
        : `Kuro picked up your scent at the edge of the grove. The next field note covers ${lesson.shortTitle.toLowerCase()}, if you're willing to work through it.`;
    return [{
        id: PET_MENTOR_WANDERER_ID,
        name: PET_MENTOR_NAME,
        archetype: "tracker",
        verb: "quest",
        level: Math.max(15, lesson.minLevel),
        homeTile: home,
        waypoints: [home],
        movement: "stationary",
        greeting,
        tellTint: "#f4b860",
        avatarKey: "tracker",
    }];
}
