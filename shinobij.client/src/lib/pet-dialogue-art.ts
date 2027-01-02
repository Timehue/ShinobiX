import type { Pet } from '../types/pet';
import { petVisualId } from '../data/pet-evolutions';
import { petPoseImage } from './pet-battle-anim';
import { petStripVariant } from './pet-presentation-keys';

// Keep the Academy's ink drawings independent of battle pose exports.
const starterDialogue = new Map([
    ['starter-earth', '/academy-companions/starter-earth.webp?v=01a5b6026f12'],
    ['starter-fire', '/academy-companions/starter-fire.webp?v=a3753c4f5869'],
    ['starter-lightning', '/academy-companions/starter-lightning.webp?v=92c4ff4aaf33'],
    ['starter-water', '/academy-companions/starter-water.webp?v=6636c3a16093'],
    ['starter-wind', '/academy-companions/starter-wind.webp?v=9bf9d58e9f03'],
]);

export function petDialogueImage(pet: Pet, sharedImages: Record<string, string> = {}): string {
    const templateId = pet.templateId?.trim() || petStripVariant(pet.id.split(':', 1)[0]);
    const speaker = { ...pet, templateId };
    return starterDialogue.get(petVisualId(speaker)) ?? petPoseImage(speaker, sharedImages);
}
