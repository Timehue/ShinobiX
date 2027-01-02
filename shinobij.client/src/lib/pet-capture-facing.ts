// All painted rigs share the same forward axis and the portrait lens
// sees both eyes at this angle. Keep the ID parameter for older callers.
export function petCaptureFacing(_visualId: string): number {
    return 32 * Math.PI / 180;
}
