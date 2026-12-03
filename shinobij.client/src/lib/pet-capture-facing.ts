// Some authored idle poses turn the head relative to the body's combat heading.
// Both the reveal camera and its baked artwork use the same portrait adjustment.
const IDLE_FACE_DEGREES: Readonly<Record<string, number>> = {
    'legendary-0': 12, 'legendary-1': 32, 'legendary-2': 8, 'legendary-5': -6,
    'legendary-6': 16, 'legendary-10': 25, 'legendary-11': -15, 'legendary-12': 32,
    'legendary-14': 15, 'legendary-15': 7, 'mythic-5': 8, 'mythic-11': 8,
    'rare-17': 34, 'rare-43': 12, 'rare-46': 8, 'rare-47': -22, 'rare-49': 17,
    'starter-fire': 22, 'starter-water-l': 14, 'starter-wind-l': 6, 'starter-wind-r': -22,
};

export function petCaptureFacing(visualId: string): number {
    return (IDLE_FACE_DEGREES[visualId] ?? 0) * Math.PI / 180;
}
