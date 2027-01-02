// Selection belongs to this tab. When storage is full, a failed write must
// never send the player into the previous sector's battle.
const temporary = new Map<string, string | null>();

export function readSectorSelection(key: string): string | null {
    if (temporary.has(key)) return temporary.get(key) ?? null;
    try { return sessionStorage.getItem(key); } catch { return null; }
}

export function writeSectorSelection(key: string, value: string | null): void {
    try {
        if (value === null) sessionStorage.removeItem(key);
        else sessionStorage.setItem(key, value);
        temporary.delete(key);
    } catch {
        temporary.set(key, value);
    }
}

export function clearSectorSelection(key: string, expected: string): void {
    if (readSectorSelection(key) === expected) writeSectorSelection(key, null);
}
