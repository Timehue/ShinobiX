/** Keep the newest valid server-issued save version from an API mutation. */
export function adoptSaveVersion(current: number, incoming: unknown): number {
    return typeof incoming === "number" && Number.isFinite(incoming)
        ? Math.max(current, incoming)
        : current;
}

/** A mutation can replace local state only with a versioned save for its player. */
export function hasPlayerSave<T extends { character?: unknown; _saveVersion?: unknown }>(
    reply: T, playerName: string,
): reply is T & { character: { name: string }; _saveVersion: number } {
    const name = (reply.character as { name?: unknown } | null)?.name;
    return typeof name === "string" && name.trim().length > 0 && name.trim().toLowerCase() === playerName.trim().toLowerCase()
        && Number.isSafeInteger(reply._saveVersion) && Number(reply._saveVersion) >= 0;
}
