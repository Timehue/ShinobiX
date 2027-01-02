import type { Pet } from "../types/pet";
import type { CreatorEvent } from "../types/vn";

/** Bind the reusable encounter scene to the animal actually discovered. */
export function buildPetEncounterVn(
    template: CreatorEvent,
    pet: Pick<Pet, "name">,
    petImage: string,
): CreatorEvent {
    const pages: NonNullable<CreatorEvent["vnPages"]> = template.vnPages?.length
        ? template.vnPages
        : [{
            title: template.vnTitle || template.name,
            scene: template.vnScene || "Fresh tracks stop beside your own.",
            speaker: template.vnSpeaker || "Narrator",
            dialogue: template.dialogue,
        }];

    return {
        ...template,
        id: "sys-pet-encounter",
        biome: "forest",
        avatarImage: petImage,
        vnPages: pages.map((page) => ({
            ...page,
            // Published templates may still carry a narrator portrait or a
            // previous animal's name. The encounter owns both actor slots;
            // narration, scenery, direction and choices remain authored.
            leftName: "Player",
            leftImage: undefined,
            rightName: pet.name,
            rightImage: petImage || undefined,
        })),
    };
}

/** Keep the animal out of sight until the first page's last line, where it steps out. */
export function petEncounterAt(event: CreatorEvent, pageIndex: number, lineIndex: number): CreatorEvent {
    const first = event.vnPages?.[0];
    if (!first || pageIndex > 0 || lineIndex >= first.dialogue.length - 1) return event;
    return { ...event, vnPages: [{ ...first, offscreenVoices: true }, ...event.vnPages!.slice(1)] };
}
