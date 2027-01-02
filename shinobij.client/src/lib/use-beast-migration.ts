import type { MigrationKind, MigrationMove, MigrationView } from '../../../shared/beast-migration';
import { createModeStore, shaped, type ModeReply } from './world-mode-store';

/*
 * The Beast migration as this player sees it (api/world/beast-migration.ts),
 * read again every half minute and as soon as the herd walks on.
 */

export type MigrationReply = ModeReply & { migration?: MigrationView | null };
export type MigrationActInput = { kind?: MigrationKind; move?: MigrationMove; beat?: number };

export const { useMode: useBeastMigration } = createModeStore({
    path: 'beast-migration',
    empty: { migration: null as MigrationView | null },
    read: (data) => ({ migration: shaped<MigrationView>(data.migration, (m) => typeof m.status === 'string' && typeof m.sector === 'number' && Array.isArray(m.beasts) && !!m.me) }),
    extra: (_data, view) => ({ migration: view.migration ?? null }),
    wait: ({ migration }) => migration?.status === 'walking' ? Math.min(30_000, migration.leavesInMs + 500) : 30_000,
    // Back from a capture fight: what was last read still says the beast is waiting.
    stale: ({ migration }) => !!migration?.thrown?.open,
});

/** How the last throw or stalk ended, in one sentence. Empty while one is under way, or before the first. */
export function migrationLastText(migration: MigrationView): string {
    const { stalk, thrown } = migration;
    if (!stalk || stalk.status === 'stalking' || thrown?.open) return '';
    const name = stalk.beast.name;
    if (stalk.status === 'bolted') return `The ${name} bolted, and the rest of the herd is warier for it.`;
    if (stalk.status === 'lost') return `The ${name} moved off after the herd before you threw.`;
    if (stalk.status === 'left') return `You let the ${name} go.`;
    return thrown?.result === 'bound' ? `You bound the ${name}.` : `The ${name} got away.`;
}
