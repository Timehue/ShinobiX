export type UsageCounts = { equipped: number; used: number; win: number; loss: number; draw: number; fled: number };

const fields = ["equipped", "used", "win", "loss", "draw", "fled"] as const;

/** Each fighter contributes one outcome per distinct piece of equipment. */
export function isUsageCounts(value: unknown): value is UsageCounts {
    if (!value || typeof value !== "object" || Array.isArray(value)) return false;
    const row = value as UsageCounts;
    return fields.every(key => Object.hasOwn(row, key) && Number.isSafeInteger(row[key]) && row[key] >= 0)
        && row.used <= row.equipped && row.win + row.loss + row.draw + row.fled === row.equipped;
}
