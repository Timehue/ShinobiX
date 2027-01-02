import type { Character } from "../../types/character";

/** Creator presets have permanent, save-safe paths. The shared copy is for other players. */
export function keepsPresetPath(chosen: string): boolean {
    return chosen.startsWith("/starter-avatar-");
}

/** A registered player must reach the first save even if storing the shared portrait fails. */
export async function characterForFirstSave(character: Character, upload: Promise<Character>): Promise<Character> {
    const published = upload.catch(error => {
        console.warn("[createPlayerAccount] starter avatar publish failed", error);
        return character;
    });
    if (keepsPresetPath(character.avatarImage ?? "")) return character;

    // A custom portrait can provide a compact image for the character itself.
    let timer: ReturnType<typeof setTimeout> | undefined;
    try {
        return await Promise.race([
            published,
            new Promise<Character>(resolve => { timer = setTimeout(() => resolve(character), 12_000); }),
        ]);
    } finally {
        clearTimeout(timer);
    }
}
