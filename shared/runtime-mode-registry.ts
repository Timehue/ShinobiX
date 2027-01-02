import type { PublicCapabilityId } from './public-capabilities.js';

/**
 * Executable product-mode authority registry.
 *
 * This is deliberately a registry of multiple engines, not an engine-unification
 * layer. `authorityEngine` records the runtime that is mounted today;
 * `intendedAuthorityEngine` is present only when the verified owner boundary is
 * different or an explicitly missing surface already has a selected family.
 */

export const RUNTIME_AUTHORITY_ENGINES = Object.freeze({
    PVP: 'pvp',
    SOLO_PVE: 'solo-pve',
    TOWER: 'tower',
    PET_SHOWDOWN: 'pet-showdown',
    PET_TACTICS: 'pet-tactics',
    PET_WARFRONT: 'pet-warfront',
    CHRONICLE: 'chronicle',
    PET_GAUNTLET_GRID: 'pet-gauntlet-grid',
    PET_CINEMATIC_DUEL: 'pet-cinematic-duel',
    LEGACY_PET_DUEL: 'legacy-pet-duel',
    CLIENT_LOCAL_PET_DUEL: 'client-local-pet-duel',
} as const);

export type RuntimeAuthorityEngineId = typeof RUNTIME_AUTHORITY_ENGINES[keyof typeof RUNTIME_AUTHORITY_ENGINES];

export const RUNTIME_ORCHESTRATORS = Object.freeze({
    SECTOR_WAR: 'sector-war',
    CLAN_WAR: 'clan-war',
    DUNGEON: 'dungeon',
    HOLLOW_GATE: 'hollow-gate',
} as const);

export type RuntimeOrchestratorId = typeof RUNTIME_ORCHESTRATORS[keyof typeof RUNTIME_ORCHESTRATORS];

export type RuntimeModeCategory =
    | 'shinobi-pvp'
    | 'solo-pve'
    | 'tower'
    | 'pet-showdown'
    | 'pet-tactical'
    | 'pet-legacy'
    | 'card';

export type RuntimeMatchStatus = 'match' | 'defect' | 'surface-gap' | 'staged-mismatch' | 'owner-decision';
export type RuntimeParticipantModel = 'solo' | 'two-player' | 'party' | 'solo-or-party' | 'headless' | 'asynchronous-defense';
export type RuntimeRewardPolicy = 'none' | 'server-progression' | 'server-settled' | 'server-capped' | 'parent-mode-settlement';
export type RuntimeRouteRole =
    | 'start'
    | 'action'
    | 'state'
    | 'settlement'
    | 'lifecycle'
    | 'catalog'
    | 'recovery'
    | 'leaderboard'
    | 'communication'
    | 'observation'
    | 'record';
export type RuntimeMigrationStatus = 'keep' | 'complete' | 'migrated';

export type RuntimeRoute = {
    path: `/${string}`;
    handler: string;
    roles: readonly RuntimeRouteRole[];
    /** False only when no shipped client calls the route for this mode: it is
     *  server-internal, or its client was retired while the server still honours
     *  already-issued tokens. */
    clientCallerRequired?: boolean;
};

export type RuntimeTransport = {
    /** Non-HTTP gameplay transport mounted alongside Express. */
    kind: 'socket.io';
    /** Stable event-family marker rather than one event pretending to be a route. */
    channel: `${string}:*`;
    /** Path relative to api/, without the TypeScript extension. */
    serverHandler: string;
    /** Path relative to shinobij.client/src/. */
    clientAdapter: string;
    roles: readonly RuntimeRouteRole[];
    persistence: 'memory-only' | 'durable';
};

export const RUNTIME_COMPATIBILITY_KEYS = Object.freeze([
    'flowDescriptor',
    'combatAuthority',
    'launchContract',
    'settlementContract',
    'settlementRoute',
    'settlementHandler',
    'worldKinds',
    'lifecycleRoute',
    'lifecycleHandler',
    'catalogSelector',
    'battleKind',
    'startProof',
] as const);

export type RuntimeCompatibilityKey = typeof RUNTIME_COMPATIBILITY_KEYS[number];
export type RuntimeCompatibilityMetadata = Readonly<{
    flowDescriptor?: 'world-context' | 'generic-catalog';
    combatAuthority?: 'canonical-solo-pve';
    launchContract?: 'identity-only-server-reconstructed' | 'server-published-catalog-profile';
    settlementContract?: 'sealed-world-context-exact-once' | 'sealed-ai-token-exact-once';
    settlementRoute?: `/${string}`;
    settlementHandler?: string;
    worldKinds?: readonly string[];
    lifecycleRoute?: `/${string}`;
    lifecycleHandler?: string;
    catalogSelector?: string;
    battleKind?: 'explore' | 'raidAi' | 'dungeon' | 'practice';
    startProof?: 'dungeonRunToken';
}>;

type RuntimeModeBase = {
    id: string;
    label: string;
    category: RuntimeModeCategory;
    clientEntries: readonly string[];
    routes: readonly RuntimeRoute[];
    transports?: readonly RuntimeTransport[];
    participantModel: RuntimeParticipantModel;
    rewardPolicy: RuntimeRewardPolicy;
    replayKind: string;
    capabilityKey?: PublicCapabilityId;
    orchestrationOwner?: RuntimeOrchestratorId;
    intentionallySeparateFrom: readonly RuntimeAuthorityEngineId[];
    statusDetail?: string;
    /** Compatibility only for the retired migration-oriented projection. */
    migrationStatus?: RuntimeMigrationStatus;
    compatibility?: RuntimeCompatibilityMetadata;
};

type MountedRuntimeMode = RuntimeModeBase & {
    authorityEngine: RuntimeAuthorityEngineId;
    intendedAuthorityEngine?: RuntimeAuthorityEngineId;
    status: Exclude<RuntimeMatchStatus, 'surface-gap'>;
};

type MissingSurfaceRuntimeMode = RuntimeModeBase & {
    /** A missing product surface has no mounted gameplay owner. */
    authorityEngine: null;
    /** Its selected family is still explicit so the gap cannot become generic. */
    intendedAuthorityEngine: RuntimeAuthorityEngineId;
    status: 'surface-gap';
};

export type RuntimeMode = MountedRuntimeMode | MissingSurfaceRuntimeMode;
type RuntimeModeInput = RuntimeMode extends infer Mode
    ? Mode extends RuntimeMode ? Omit<Mode, 'intentionallySeparateFrom'> : never
    : never;

export const WORLD_MAP_AI_FLOW_CONTRACTS = Object.freeze({
    worldContext: Object.freeze({
        flowDescriptor: 'world-context',
        combatAuthority: 'canonical-solo-pve',
        launchContract: 'identity-only-server-reconstructed',
        settlementContract: 'sealed-world-context-exact-once',
        settlementRoute: '/missions/report-ai-fight',
        settlementHandler: 'missions/report-ai-fight',
    }),
    genericCatalog: Object.freeze({
        flowDescriptor: 'generic-catalog',
        combatAuthority: 'canonical-solo-pve',
        launchContract: 'server-published-catalog-profile',
        settlementContract: 'sealed-ai-token-exact-once',
        settlementRoute: '/missions/report-ai-fight',
        settlementHandler: 'missions/report-ai-fight',
    }),
});

const E = RUNTIME_AUTHORITY_ENGINES;
const O = RUNTIME_ORCHESTRATORS;

export const INTENTIONAL_ENGINE_SEPARATIONS: Readonly<Record<RuntimeAuthorityEngineId, readonly RuntimeAuthorityEngineId[]>> = Object.freeze({
    [E.PET_TACTICS]: Object.freeze([E.PET_SHOWDOWN, E.PET_CINEMATIC_DUEL, E.PET_WARFRONT, E.PET_GAUNTLET_GRID, E.LEGACY_PET_DUEL, E.CLIENT_LOCAL_PET_DUEL]),
    [E.PVP]: Object.freeze([E.SOLO_PVE, E.TOWER]),
    [E.SOLO_PVE]: Object.freeze([E.PVP, E.TOWER]),
    [E.TOWER]: Object.freeze([E.PVP, E.SOLO_PVE]),
    [E.PET_SHOWDOWN]: Object.freeze([E.PET_TACTICS, E.PET_WARFRONT, E.PET_GAUNTLET_GRID, E.PET_CINEMATIC_DUEL, E.LEGACY_PET_DUEL, E.CLIENT_LOCAL_PET_DUEL]),
    [E.PET_WARFRONT]: Object.freeze([E.PET_TACTICS, E.PET_SHOWDOWN, E.PET_GAUNTLET_GRID, E.PET_CINEMATIC_DUEL, E.LEGACY_PET_DUEL, E.CLIENT_LOCAL_PET_DUEL]),
    [E.CHRONICLE]: Object.freeze([E.PVP, E.SOLO_PVE, E.TOWER, E.PET_SHOWDOWN, E.PET_WARFRONT, E.PET_GAUNTLET_GRID]),
    [E.PET_GAUNTLET_GRID]: Object.freeze([E.PET_TACTICS, E.PET_SHOWDOWN, E.PET_WARFRONT, E.CHRONICLE, E.PET_CINEMATIC_DUEL, E.LEGACY_PET_DUEL, E.CLIENT_LOCAL_PET_DUEL]),
    [E.PET_CINEMATIC_DUEL]: Object.freeze([E.PET_TACTICS, E.PET_SHOWDOWN, E.PET_WARFRONT, E.PET_GAUNTLET_GRID, E.LEGACY_PET_DUEL, E.CLIENT_LOCAL_PET_DUEL]),
    [E.LEGACY_PET_DUEL]: Object.freeze([E.PET_TACTICS, E.PET_SHOWDOWN, E.PET_WARFRONT, E.PET_GAUNTLET_GRID, E.PET_CINEMATIC_DUEL, E.CLIENT_LOCAL_PET_DUEL]),
    [E.CLIENT_LOCAL_PET_DUEL]: Object.freeze([E.PET_TACTICS, E.PET_SHOWDOWN, E.PET_WARFRONT, E.PET_GAUNTLET_GRID, E.PET_CINEMATIC_DUEL, E.LEGACY_PET_DUEL]),
});

function mountedRoute(path: `/${string}`, handler: string, roles: readonly RuntimeRouteRole[]): RuntimeRoute {
    return Object.freeze({ path, handler, roles: Object.freeze([...roles]) });
}

function socketTransport(
    channel: `${string}:*`,
    serverHandler: string,
    clientAdapter: string,
    roles: readonly RuntimeRouteRole[],
    persistence: RuntimeTransport['persistence'],
): RuntimeTransport {
    return Object.freeze({
        kind: 'socket.io',
        channel,
        serverHandler,
        clientAdapter,
        roles: Object.freeze([...roles]),
        persistence,
    });
}

function deepFreeze<T>(value: T): T {
    if (value == null || typeof value !== 'object' || Object.isFrozen(value)) return value;
    for (const nested of Object.values(value as Record<string, unknown>)) deepFreeze(nested);
    return Object.freeze(value);
}

function soloRoutes(
    startPath: `/${string}`,
    startHandler: string,
    settlementPath: `/${string}`,
    settlementHandler: string,
): readonly RuntimeRoute[] {
    const startRoles: readonly RuntimeRouteRole[] = startPath === settlementPath ? ['start', 'settlement'] : ['start'];
    return Object.freeze([
        mountedRoute(startPath, startHandler, startRoles),
        mountedRoute('/solo-pve/action', 'solo-pve/action', ['action']),
        mountedRoute('/solo-pve/state', 'solo-pve/state', ['state']),
        ...(startPath === settlementPath ? [] : [mountedRoute(settlementPath, settlementHandler, ['settlement'])]),
    ]);
}

function defineMode(mode: RuntimeModeInput): RuntimeMode {
    // A staged/defective mode records the engine mounted today separately from
    // the owner it is meant to use. Mode-level separation policy therefore
    // follows the intended owner when one is declared; otherwise a defect could
    // claim it is intentionally separate from the very engine selected to fix it.
    const separationOwner = mode.intendedAuthorityEngine ?? mode.authorityEngine;
    if (separationOwner == null) throw new Error(`${mode.id}: a mounted or intended authority engine is required`);
    return deepFreeze({
        ...mode,
        clientEntries: [...mode.clientEntries],
        routes: [...mode.routes],
        transports: [...(mode.transports ?? [])],
        ...(mode.compatibility ? { compatibility: { ...mode.compatibility } } : {}),
        intentionallySeparateFrom: INTENTIONAL_ENGINE_SEPARATIONS[separationOwner],
    });
}

const SOLO_CLIENT = ['lib/solo-pve-api.ts', 'lib/solo-pve-arena-adapter.ts'] as const;
const PVP_CLIENT = ['screens/PvpBattleScreen.tsx', 'lib/pvp-combat-log-api.ts', 'lib/pvp-reward-claim.ts'] as const;

function pvpRuntimeRoutes(sessionRoles: readonly RuntimeRouteRole[] = ['start', 'state']): readonly RuntimeRoute[] {
    return [
        mountedRoute('/pvp/session', 'pvp/session', sessionRoles),
        mountedRoute('/pvp/move', 'pvp/move', ['action']),
        mountedRoute('/pvp/chat', 'pvp/chat', ['communication']),
        mountedRoute('/pvp/spectate', 'pvp/spectate', ['lifecycle', 'observation']),
        mountedRoute('/pvp/stream', 'pvp/stream', ['state', 'observation']),
        mountedRoute('/pvp/combat-log', 'pvp/combat-log', ['record']),
        mountedRoute('/pvp/combat-history', 'pvp/combat-history', ['record']),
        mountedRoute('/pvp/claim-rewards', 'pvp/claim-rewards', ['settlement']),
    ];
}

export const RUNTIME_MODE_REGISTRY: readonly RuntimeMode[] = Object.freeze([
    defineMode({
        id: 'casual-pvp', label: 'Casual PvP', category: 'shinobi-pvp', authorityEngine: E.PVP,
        clientEntries: ['screens/Arena.tsx', ...PVP_CLIENT],
        routes: pvpRuntimeRoutes(),
        participantModel: 'two-player', rewardPolicy: 'none', replayKind: 'durable-pvp-history', status: 'match', migrationStatus: 'keep',
    }),
    defineMode({
        id: 'direct-pvp-challenges', label: 'Player challenges', category: 'shinobi-pvp', authorityEngine: E.PVP,
        clientEntries: ['App.tsx', 'screens/Arena.tsx', ...PVP_CLIENT],
        routes: [
            mountedRoute('/player/challenge', 'player/challenge', ['lifecycle']),
            ...pvpRuntimeRoutes(),
        ],
        participantModel: 'two-player', rewardPolicy: 'none', replayKind: 'durable-pvp-history', status: 'match', migrationStatus: 'keep',
    }),
    defineMode({
        id: 'ranked-shinobi-pvp', label: 'Ranked PvP', category: 'shinobi-pvp', authorityEngine: E.PVP,
        clientEntries: ['screens/Arena.tsx', 'screens/HallOfLegends.tsx', 'lib/player-ranked-authority.ts', 'lib/pvp-reward-claim.ts', 'components/RankedFormatWeaponPicker.tsx', ...PVP_CLIENT],
        routes: [
            mountedRoute('/pvp/ranked-queue', 'pvp/ranked-queue', ['start']),
            mountedRoute('/pvp/ranked-format-weapon', 'pvp/ranked-format-weapon', ['start']),
            mountedRoute('/ranked-season', 'ranked-season', ['leaderboard', 'record']),
            ...pvpRuntimeRoutes(['state']),
        ],
        participantModel: 'two-player', rewardPolicy: 'server-settled', replayKind: 'durable-pvp-history', status: 'match', migrationStatus: 'keep',
    }),
    defineMode({
        id: 'village-guard-pvp-human', label: 'Village Guard human challenge', category: 'shinobi-pvp', authorityEngine: E.PVP,
        clientEntries: ['screens/WorldMap.tsx', ...PVP_CLIENT],
        routes: [
            mountedRoute('/village-guard/challenge', 'village-guard/challenge', ['lifecycle']),
            ...pvpRuntimeRoutes(),
        ],
        participantModel: 'two-player', rewardPolicy: 'server-settled', replayKind: 'durable-pvp-history-plus-expiring-defense-marker', status: 'match',
    }),
    defineMode({
        id: 'kage-succession-pvp', label: 'Kage succession duel', category: 'shinobi-pvp', authorityEngine: E.PVP,
        clientEntries: ['App.tsx', 'screens/TownHall.tsx', ...PVP_CLIENT],
        routes: [
            mountedRoute('/village/kage-challenge', 'village/kage-challenge', ['lifecycle', 'settlement']),
            ...pvpRuntimeRoutes(),
        ],
        participantModel: 'two-player', rewardPolicy: 'server-settled', replayKind: 'durable-pvp-history-plus-succession-record', status: 'match',
    }),
    defineMode({
        id: 'clan-war-pvp-1v1', label: 'Clan War shinobi PvP 1v1', category: 'shinobi-pvp', authorityEngine: E.PVP,
        orchestrationOwner: O.CLAN_WAR,
        clientEntries: ['App.tsx', 'lib/clan-war-api.ts', 'lib/clan-war-actions.ts', 'lib/clan-war-battle-launch.ts', 'components/ClanWarCampaignPanel.tsx', 'features/clanWar/ClanShrineGateway.tsx', ...PVP_CLIENT],
        routes: [
            mountedRoute('/clan/war/challenge', 'clan/war/challenge', ['lifecycle']),
            mountedRoute('/clan/war/queue', 'clan/war/queue', ['lifecycle']),
            ...pvpRuntimeRoutes(),
            mountedRoute('/clan/war/report', 'clan/war/report', ['settlement']),
        ],
        participantModel: 'two-player', rewardPolicy: 'server-settled', replayKind: 'durable-pvp-history', status: 'match',
    }),
    defineMode({
        id: 'clan-war-pvp-2v2', label: 'Clan War shinobi PvP 2v2', category: 'shinobi-pvp', authorityEngine: E.TOWER,
        intendedAuthorityEngine: E.PVP, orchestrationOwner: O.CLAN_WAR,
        clientEntries: [
            'App.tsx', 'lib/clan-war-api.ts', 'lib/clan-war-actions.ts', 'lib/clan-war-battle-launch.ts', 'components/ClanWarCampaignPanel.tsx', 'features/clanWar/ClanShrineGateway.tsx', 'lib/clan-war-2v2-api.ts', 'screens/ClanWar2v2Battle.tsx',
            // The fight itself is issued through the shared Tower MPvP transport.
            'lib/tower-pvp-api.ts',
        ],
        routes: [
            mountedRoute('/clan/war/challenge', 'clan/war/challenge', ['lifecycle']),
            mountedRoute('/clan/war/queue', 'clan/war/queue', ['lifecycle']),
            mountedRoute('/clan/war/pvp-2v2', 'clan/war/pvp-2v2', ['start', 'settlement']),
            mountedRoute('/towers/pvp-action', 'towers/pvp-action', ['action']),
            mountedRoute('/towers/pvp-state', 'towers/pvp-state', ['state']),
        ],
        participantModel: 'party', rewardPolicy: 'server-settled', replayKind: 'bounded-terminal-command-ring', status: 'match',
        statusDetail: 'Runs on the four-player Tower MPvP engine with teams fixed by clan rather than skill-balanced. The engine writes no rewards; api/clan/war/_mpvp-settlement.ts applies the war HP under a durable exactly-once receipt, so the shared open-queue surface stays progression-free. DISABLE_CLAN_WAR_PVP_2V2=1 re-closes progression while leaving cleanup available.',
    }),

    defineMode({
        id: 'generic-catalog-ai', label: 'Generic catalog AI', category: 'solo-pve', authorityEngine: E.SOLO_PVE,
        clientEntries: ['components/AiFightHost.tsx', 'lib/ai-fight-api.ts', ...SOLO_CLIENT],
        routes: soloRoutes('/missions/ai-fight-start', 'missions/ai-fight-start', '/missions/report-ai-fight', 'missions/report-ai-fight'),
        participantModel: 'solo', rewardPolicy: 'server-settled', replayKind: 'expiring-solo-session-log', status: 'match', migrationStatus: 'migrated',
    }),
    defineMode({
        id: 'temporary-creator-ai', label: 'Temporary or creator AI', category: 'solo-pve', authorityEngine: E.SOLO_PVE,
        clientEntries: ['components/AiFightHost.tsx', 'lib/ai-fight-api.ts', ...SOLO_CLIENT],
        routes: soloRoutes('/missions/ai-fight-start', 'missions/ai-fight-start', '/missions/report-ai-fight', 'missions/report-ai-fight'),
        participantModel: 'solo', rewardPolicy: 'none', replayKind: 'expiring-solo-session-log', status: 'match', migrationStatus: 'migrated',
    }),
    defineMode({
        id: 'world-context-hunt-trails', label: 'World-context hunt trails', category: 'solo-pve', authorityEngine: E.SOLO_PVE,
        clientEntries: ['screens/HunterBoard.tsx', 'screens/WorldMap.tsx', 'components/AiFightHost.tsx', 'lib/ai-fight-api.ts', 'lib/world-hunt-api.ts', ...SOLO_CLIENT],
        routes: [...soloRoutes('/missions/ai-fight-start', 'missions/ai-fight-start', '/missions/report-ai-fight', 'missions/report-ai-fight'), mountedRoute('/missions/hunt-trail', 'missions/hunt-trail', ['lifecycle'])],
        participantModel: 'solo', rewardPolicy: 'server-settled', replayKind: 'expiring-solo-session-log', status: 'match', migrationStatus: 'migrated',
        compatibility: { ...WORLD_MAP_AI_FLOW_CONTRACTS.worldContext, worldKinds: ['hunt-pack', 'hunt-target'], lifecycleRoute: '/missions/hunt-trail', lifecycleHandler: 'missions/hunt-trail' },
    }),
    defineMode({
        id: 'world-context-wanderers', label: 'World-context wanderers', category: 'solo-pve', authorityEngine: E.SOLO_PVE,
        clientEntries: ['screens/WorldMap.tsx', 'components/AiFightHost.tsx', 'lib/ai-fight-api.ts', ...SOLO_CLIENT],
        routes: soloRoutes('/missions/ai-fight-start', 'missions/ai-fight-start', '/missions/report-ai-fight', 'missions/report-ai-fight'),
        participantModel: 'solo', rewardPolicy: 'server-settled', replayKind: 'expiring-solo-session-log', status: 'match', migrationStatus: 'migrated',
        compatibility: { ...WORLD_MAP_AI_FLOW_CONTRACTS.worldContext, worldKinds: ['wanderer', 'wanderer-ambush', 'patrol', 'bounty-hunter', 'questbook-boss', 'story-reckoning', 'quest-line', 'coast-garrison', 'coast-patrol', 'coast-rematch', 'tide-run', 'merchant-run', 'smuggler-run', 'manhunt', 'infiltration', 'messenger', 'weekly-op', 'holdout', 'master'] },
    }),
    defineMode({
        id: 'world-context-village-crisis', label: 'World-context village crisis', category: 'solo-pve', authorityEngine: E.SOLO_PVE,
        clientEntries: ['screens/WorldCrisis.tsx', 'lib/world-crisis.ts', 'components/AiFightHost.tsx', 'lib/ai-fight-api.ts', ...SOLO_CLIENT],
        routes: [
            ...soloRoutes('/missions/ai-fight-start', 'missions/ai-fight-start', '/missions/report-ai-fight', 'missions/report-ai-fight'),
            mountedRoute('/world-crisis', 'world-crisis', ['lifecycle', 'observation']),
        ],
        participantModel: 'solo', rewardPolicy: 'server-settled', replayKind: 'expiring-solo-session-log-plus-global-crisis-ledger', status: 'match', migrationStatus: 'migrated',
        compatibility: { ...WORLD_MAP_AI_FLOW_CONTRACTS.worldContext, worldKinds: ['world-crisis'], lifecycleRoute: '/world-crisis', lifecycleHandler: 'world-crisis' },
    }),
    defineMode({
        id: 'world-context-hollow-gate-triad', label: 'Hollow Gate Reckoning shinobi 1v3', category: 'tower', authorityEngine: E.TOWER,
        clientEntries: ['screens/WorldCrisis80.tsx', 'screens/BattleTowerFight.tsx', 'lib/world-crisis-80.ts', 'lib/towers-api.ts'],
        routes: [
            mountedRoute('/world-crisis-80', 'world-crisis-80', ['lifecycle', 'observation']),
            mountedRoute('/world-crisis-80/combat-start', 'world-crisis-80/combat-start', ['start']),
            mountedRoute('/towers/action', 'towers/action', ['action']),
            mountedRoute('/towers/state', 'towers/state', ['state']),
            mountedRoute('/world-crisis-80/combat-settle', 'world-crisis-80/combat-settle', ['settlement']),
        ],
        participantModel: 'solo', rewardPolicy: 'parent-mode-settlement', replayKind: 'expiring-tower-run-plus-global-crisis-proof', status: 'match',
        statusDetail: 'The Tower N-actor engine runs one player against a server-sealed three-role Collection Cell. Terminal Tower outcome is the only input accepted by the exact-once global village ledger; the event pays no duplicate combat rewards.',
    }),
    defineMode({
        id: 'world-context-hollow-gate-pets', label: 'Hollow Gate Reckoning companion 3v3', category: 'pet-showdown', authorityEngine: E.PET_SHOWDOWN,
        clientEntries: ['screens/WorldCrisis80.tsx', 'components/PetShowdownBattle.tsx', 'lib/world-crisis-80.ts'],
        routes: [
            mountedRoute('/world-crisis-80', 'world-crisis-80', ['lifecycle', 'observation']),
            mountedRoute('/pet/showdown', 'pet/showdown', ['start', 'action', 'state', 'settlement']),
        ],
        participantModel: 'party', rewardPolicy: 'parent-mode-settlement', replayKind: 'expiring-showdown-turn-script-plus-global-crisis-proof', status: 'match',
        statusDetail: 'Exactly three ready carried companions face a server-built three-member pursuit pack. Showdown is reward-ineligible here; its terminal session ID is consumed once by the same global village ledger as the shinobi front.',
    }),
    defineMode({
        id: 'generic-apex-hunts', label: 'Generic Apex hunts', category: 'solo-pve', authorityEngine: E.SOLO_PVE,
        clientEntries: ['screens/HunterBoard.tsx', 'components/AiFightHost.tsx', 'lib/ai-fight-api.ts', ...SOLO_CLIENT],
        routes: soloRoutes('/missions/ai-fight-start', 'missions/ai-fight-start', '/missions/report-ai-fight', 'missions/report-ai-fight'),
        participantModel: 'solo', rewardPolicy: 'server-settled', replayKind: 'expiring-solo-session-log', status: 'match', migrationStatus: 'migrated',
        compatibility: { ...WORLD_MAP_AI_FLOW_CONTRACTS.genericCatalog, catalogSelector: 'apex-ai-*' },
    }),
    defineMode({
        id: 'generic-explore-ambushes', label: 'Generic explore ambushes', category: 'solo-pve', authorityEngine: E.SOLO_PVE,
        clientEntries: ['screens/WorldMap.tsx', 'components/AiFightHost.tsx', 'lib/ai-fight-api.ts', ...SOLO_CLIENT],
        routes: soloRoutes('/missions/ai-fight-start', 'missions/ai-fight-start', '/missions/report-ai-fight', 'missions/report-ai-fight'),
        participantModel: 'solo', rewardPolicy: 'server-settled', replayKind: 'expiring-solo-session-log', status: 'match', migrationStatus: 'migrated',
        compatibility: { ...WORLD_MAP_AI_FLOW_CONTRACTS.genericCatalog, battleKind: 'explore' },
    }),
    defineMode({
        id: 'generic-village-guard-raids', label: 'Generic village-guard raids', category: 'solo-pve', authorityEngine: E.SOLO_PVE,
        clientEntries: ['screens/WorldMap.tsx', 'components/AiFightHost.tsx', 'lib/ai-fight-api.ts', 'lib/ai-raid-api.ts', ...SOLO_CLIENT],
        routes: [
            mountedRoute('/missions/raid-start', 'missions/raid-start', ['lifecycle']),
            ...soloRoutes('/missions/ai-fight-start', 'missions/ai-fight-start', '/missions/report-ai-fight', 'missions/report-ai-fight'),
        ],
        participantModel: 'solo', rewardPolicy: 'server-settled', replayKind: 'expiring-solo-session-log', status: 'match', migrationStatus: 'migrated',
        compatibility: { ...WORLD_MAP_AI_FLOW_CONTRACTS.genericCatalog, battleKind: 'raidAi' },
    }),
    defineMode({
        id: 'creator-event-practice', label: 'Creator-event practice fights', category: 'solo-pve', authorityEngine: E.SOLO_PVE,
        clientEntries: ['App.tsx', 'screens/WorldMap.tsx', 'components/AiFightHost.tsx', 'lib/ai-fight-api.ts', ...SOLO_CLIENT],
        routes: soloRoutes('/missions/ai-fight-start', 'missions/ai-fight-start', '/missions/report-ai-fight', 'missions/report-ai-fight'),
        participantModel: 'solo', rewardPolicy: 'none', replayKind: 'expiring-solo-session-log', status: 'match', migrationStatus: 'migrated',
        compatibility: { battleKind: 'practice' },
    }),
    defineMode({
        id: 'combat-missions-ed', label: 'E/D combat missions', category: 'solo-pve', authorityEngine: E.SOLO_PVE,
        clientEntries: ['screens/Missions.tsx', 'screens/MissionArenaFight.tsx', 'lib/mission-combat-claim.ts', 'lib/pve-outcome-api.ts', ...SOLO_CLIENT],
        routes: [
            ...soloRoutes('/missions/combat-start', 'missions/combat-start', '/missions/queue-combat-claim', 'missions/queue-combat-claim'),
            mountedRoute('/pve/fight-outcome', 'pve/fight-outcome', ['settlement']),
        ],
        participantModel: 'solo', rewardPolicy: 'server-settled', replayKind: 'expiring-solo-session-log', status: 'match', migrationStatus: 'migrated',
    }),
    defineMode({
        id: 'combat-missions-cbas', label: 'C/B/A/S combat missions', category: 'solo-pve', authorityEngine: E.SOLO_PVE,
        clientEntries: ['screens/Missions.tsx', 'screens/MissionArenaFight.tsx', 'lib/mission-combat-claim.ts', 'lib/pve-outcome-api.ts', ...SOLO_CLIENT],
        routes: [
            ...soloRoutes('/missions/combat-start', 'missions/combat-start', '/missions/queue-combat-claim', 'missions/queue-combat-claim'),
            mountedRoute('/pve/fight-outcome', 'pve/fight-outcome', ['settlement']),
        ],
        participantModel: 'solo', rewardPolicy: 'server-settled', replayKind: 'expiring-solo-session-log', status: 'match', migrationStatus: 'migrated',
    }),
    defineMode({
        id: 'story-battles', label: 'Story battles and bosses', category: 'solo-pve', authorityEngine: E.SOLO_PVE,
        clientEntries: ['components/StoryBossFightHost.tsx', 'lib/story-combat-api.ts', 'lib/pve-outcome-api.ts', ...SOLO_CLIENT],
        routes: [
            ...soloRoutes('/story/boss-start', 'story/boss-start', '/story/settle', 'story/settle'),
            mountedRoute('/pve/fight-outcome', 'pve/fight-outcome', ['settlement']),
        ],
        participantModel: 'solo', rewardPolicy: 'server-settled', replayKind: 'expiring-solo-session-log', status: 'match', migrationStatus: 'migrated',
    }),
    defineMode({
        id: 'compact-encounters', label: 'Compact rival and hideout encounters', category: 'solo-pve', authorityEngine: E.SOLO_PVE,
        clientEntries: ['features/compact/CompactCasebook.tsx', 'features/compact/CompactFieldContact.tsx', 'features/compact/compact-client.ts', 'screens/MissionArenaFight.tsx', ...SOLO_CLIENT],
        routes: soloRoutes('/story/compact', 'story/compact', '/story/compact', 'story/compact'),
        participantModel: 'solo', rewardPolicy: 'none', replayKind: 'expiring-solo-session-log', status: 'match', migrationStatus: 'migrated',
    }),
    defineMode({
        id: 'academy-spar', label: 'Academy spar', category: 'solo-pve', authorityEngine: E.SOLO_PVE,
        clientEntries: ['components/StoryBossFightHost.tsx', 'lib/story-combat-api.ts', 'lib/pve-outcome-api.ts', ...SOLO_CLIENT],
        routes: [
            ...soloRoutes('/story/spar-start', 'story/spar-start', '/story/settle', 'story/settle'),
            mountedRoute('/pve/fight-outcome', 'pve/fight-outcome', ['settlement']),
        ],
        participantModel: 'solo', rewardPolicy: 'server-settled', replayKind: 'expiring-solo-session-log', status: 'match', migrationStatus: 'migrated',
    }),
    defineMode({
        id: 'dungeon-warden', label: 'Dungeon Warden', category: 'solo-pve', authorityEngine: E.SOLO_PVE,
        orchestrationOwner: O.DUNGEON,
        clientEntries: ['App.tsx', 'components/AiFightHost.tsx', 'lib/ai-fight-api.ts', 'lib/dungeon-api.ts', ...SOLO_CLIENT],
        routes: [...soloRoutes('/missions/ai-fight-start', 'missions/ai-fight-start', '/missions/report-ai-fight', 'missions/report-ai-fight'), mountedRoute('/dungeon/run', 'dungeon/run', ['settlement'])],
        participantModel: 'solo', rewardPolicy: 'parent-mode-settlement', replayKind: 'expiring-solo-session-log', status: 'match', migrationStatus: 'migrated',
        compatibility: { battleKind: 'dungeon', startProof: 'dungeonRunToken' },
    }),
    defineMode({
        id: 'weekly-boss', label: 'Weekly Boss', category: 'solo-pve', authorityEngine: E.SOLO_PVE,
        clientEntries: ['screens/WeeklyBossArena.tsx', 'screens/WeeklyBossFight.tsx', ...SOLO_CLIENT],
        routes: soloRoutes('/weekly-boss', 'weekly-boss', '/weekly-boss', 'weekly-boss'),
        participantModel: 'solo', rewardPolicy: 'server-capped', replayKind: 'expiring-solo-session-log', status: 'match', migrationStatus: 'migrated',
    }),
    defineMode({
        id: 'endless', label: 'Endless', category: 'solo-pve', authorityEngine: E.SOLO_PVE,
        clientEntries: ['lib/endless-api.ts', ...SOLO_CLIENT],
        routes: soloRoutes('/endless/wave-start', 'endless/wave-start', '/endless/run', 'endless/run'),
        participantModel: 'solo', rewardPolicy: 'server-settled', replayKind: 'expiring-run-and-session', status: 'match', migrationStatus: 'migrated',
    }),
    defineMode({
        id: 'hollow-gate-shinobi', label: 'Hollow Gate shinobi', category: 'solo-pve', authorityEngine: E.SOLO_PVE,
        orchestrationOwner: O.HOLLOW_GATE,
        clientEntries: ['lib/hollow-gate-combat-api.ts', ...SOLO_CLIENT, 'screens/Arena.tsx'],
        routes: soloRoutes('/hollow-gate/combat-start', 'hollow-gate/combat-start', '/hollow-gate/combat-settle', 'hollow-gate/combat-settle'),
        participantModel: 'solo', rewardPolicy: 'parent-mode-settlement', replayKind: 'expiring-run-and-session', status: 'match', migrationStatus: 'migrated',
    }),
    defineMode({
        id: 'hush-infiltration', label: 'Anbu infiltration', category: 'solo-pve', authorityEngine: E.SOLO_PVE,
        capabilityKey: 'hushInfiltration',
        clientEntries: ['features/hushInfiltration/HushVaultRaid.tsx', 'lib/hush-infiltration-api.ts', ...SOLO_CLIENT],
        routes: [
            mountedRoute('/village/hush-infiltration', 'village/hush-infiltration', ['start', 'state', 'settlement', 'lifecycle']),
            mountedRoute('/solo-pve/action', 'solo-pve/action', ['action']),
            mountedRoute('/solo-pve/state', 'solo-pve/state', ['state']),
        ],
        participantModel: 'solo', rewardPolicy: 'server-settled', replayKind: 'expiring-run-and-session-with-receipt', status: 'match', migrationStatus: 'migrated',
    }),

    defineMode({
        id: 'battle-towers', label: 'Battle Towers', category: 'tower', authorityEngine: E.TOWER,
        clientEntries: ['lib/towers-api.ts', 'components/TowerReadyRoomPanel.tsx', 'screens/BattleTowerFight.tsx'],
        routes: [
            mountedRoute('/towers/floors', 'towers/floors', ['catalog']),
            mountedRoute('/towers/party', 'towers/party', ['lifecycle']),
            mountedRoute('/towers/join', 'towers/join', ['lifecycle', 'recovery']),
            mountedRoute('/towers/start', 'towers/start', ['start']),
            mountedRoute('/towers/action', 'towers/action', ['action']),
            mountedRoute('/towers/state', 'towers/state', ['state']),
            mountedRoute('/towers/settle', 'towers/settle', ['settlement']),
            mountedRoute('/towers/my-run', 'towers/my-run', ['recovery', 'state']),
        ],
        participantModel: 'solo-or-party', rewardPolicy: 'server-settled', replayKind: 'expiring-tower-run-and-log', status: 'match', migrationStatus: 'keep',
    }),
    defineMode({
        id: 'sunscar-caravan-ambush', label: 'Sunscar Caravan Ambush', category: 'tower', authorityEngine: E.TOWER,
        clientEntries: ['features/sunscar/CaravanRun.tsx', 'features/sunscar/CaravanBattle.tsx', 'screens/BattleTowerFight.tsx', 'lib/sunscar-caravan.ts', 'lib/towers-api.ts'],
        routes: [
            mountedRoute('/festival/caravan', 'festival/caravan', ['start', 'action', 'state', 'settlement']),
            mountedRoute('/towers/action', 'towers/action', ['action']),
            mountedRoute('/towers/state', 'towers/state', ['state']),
            mountedRoute('/towers/my-run', 'towers/my-run', ['recovery', 'state']),
        ],
        participantModel: 'solo', rewardPolicy: 'parent-mode-settlement', replayKind: 'daily-caravan-run-bound-tower-session', status: 'match',
    }),
    defineMode({
        id: 'tower-party', label: 'Tower party', category: 'tower', authorityEngine: E.TOWER,
        clientEntries: ['lib/towers-api.ts', 'components/TowerReadyRoomPanel.tsx', 'screens/BattleTowerFight.tsx'],
        routes: [
            mountedRoute('/towers/floors', 'towers/floors', ['catalog']),
            mountedRoute('/towers/party', 'towers/party', ['lifecycle']),
            mountedRoute('/towers/join', 'towers/join', ['lifecycle', 'recovery']),
            mountedRoute('/towers/start', 'towers/start', ['start']),
            mountedRoute('/towers/action', 'towers/action', ['action']),
            mountedRoute('/towers/state', 'towers/state', ['state']),
            mountedRoute('/towers/settle', 'towers/settle', ['settlement']),
            mountedRoute('/towers/my-run', 'towers/my-run', ['recovery', 'state']),
        ],
        participantModel: 'party', rewardPolicy: 'server-settled', replayKind: 'expiring-tower-run-and-log', status: 'match',
    }),
    defineMode({
        id: 'endless-spire', label: 'Endless Spire', category: 'tower', authorityEngine: E.TOWER,
        clientEntries: ['lib/towers-api.ts', 'components/TowerReadyRoomPanel.tsx', 'screens/BattleTowerFight.tsx'],
        routes: [
            mountedRoute('/towers/party', 'towers/party', ['lifecycle']),
            mountedRoute('/towers/join', 'towers/join', ['lifecycle', 'recovery']),
            mountedRoute('/towers/start', 'towers/start', ['start']),
            mountedRoute('/towers/action', 'towers/action', ['action']),
            mountedRoute('/towers/state', 'towers/state', ['state']),
            mountedRoute('/towers/settle', 'towers/settle', ['settlement']),
            mountedRoute('/towers/my-run', 'towers/my-run', ['recovery', 'state']),
            mountedRoute('/towers/spire-leaderboard', 'towers/spire-leaderboard', ['leaderboard']),
        ],
        participantModel: 'party', rewardPolicy: 'server-capped', replayKind: 'expiring-tower-run-and-log', status: 'match', migrationStatus: 'keep',
    }),
    defineMode({
        id: 'clan-boss', label: 'Clan Boss', category: 'tower', authorityEngine: E.TOWER,
        capabilityKey: 'clanBoss',
        clientEntries: ['screens/ClanBoss.tsx', 'lib/clan-boss-api.ts', 'lib/towers-api.ts'],
        routes: [
            mountedRoute('/clan-boss/get', 'clan-boss/get', ['state', 'leaderboard']),
            mountedRoute('/clan-boss/party', 'clan-boss/party', ['lifecycle', 'communication']),
            mountedRoute('/towers/join', 'towers/join', ['lifecycle', 'recovery']),
            mountedRoute('/clan-boss/assault-start', 'clan-boss/assault-start', ['start']),
            mountedRoute('/towers/action', 'towers/action', ['action']),
            mountedRoute('/towers/state', 'towers/state', ['state']),
            mountedRoute('/towers/my-run', 'towers/my-run', ['recovery', 'state']),
            mountedRoute('/clan-boss/assault-settle', 'clan-boss/assault-settle', ['settlement']),
        ],
        participantModel: 'solo-or-party', rewardPolicy: 'server-settled', replayKind: 'expiring-tower-session-and-aggregate-standings', status: 'match', migrationStatus: 'keep',
    }),
    defineMode({
        id: 'ranked-2v2', label: 'Ranked 2v2', category: 'shinobi-pvp', authorityEngine: E.TOWER,
        intendedAuthorityEngine: E.PVP,
        // You pair with ONE partner, then the pair queues against another pair,
        // so teams are a fact of who chose to play together. Runs the shared
        // four-player session on the canonical PvP grid; the engine writes no
        // rating — api/pvp/_ranked-2v2-settlement.ts owns the ladder, which is
        // what keeps the open Team Arena unrated while sharing the same board.
        clientEntries: [
            'lib/ranked-2v2-api.ts', 'components/Ranked2v2Panel.tsx', 'components/RankedFormatWeaponPicker.tsx',
            'features/arena/components/ArenaDistrictLobby.tsx', 'lib/tower-pvp-api.ts',
        ],
        routes: [
            mountedRoute('/pvp/ranked-2v2', 'pvp/ranked-2v2', ['lifecycle', 'start', 'settlement']),
            mountedRoute('/pvp/ranked-format-weapon', 'pvp/ranked-format-weapon', ['start']),
            mountedRoute('/towers/pvp-action', 'towers/pvp-action', ['action']),
            mountedRoute('/towers/pvp-state', 'towers/pvp-state', ['state']),
        ],
        participantModel: 'party', rewardPolicy: 'server-settled', replayKind: 'bounded-terminal-command-ring', status: 'match',
        statusDetail: 'Duo-queue ladder on its own ranked2v2Rating, separate from solo ranked. Elo is computed once from the two TEAM ratings sealed at match time and applied to both members of each side; a cancelled match rates nobody. Settlement is exactly-once per match via a durable per-save receipt.',
    }),

    defineMode({
        id: 'tower-pvp', label: 'Team Arena 2v2', category: 'tower', authorityEngine: E.TOWER,
        // Lives in the BATTLE ARENA, not the Towers lobby: the Towers are the
        // co-op PvE climb. It keeps the tower engine because that is what puts
        // four fighters on the canonical PvP grid, and keeps its route/mode ids
        // so stored matches and leases stay readable.
        clientEntries: [
            'lib/tower-pvp-api.ts', 'components/TowerPvpPanel.tsx',
            'components/TeamArenaSection.tsx', 'features/arena/components/BattleArenaLobby.tsx',
        ],
        routes: [
            mountedRoute('/towers/pvp-queue', 'towers/pvp-queue', ['start']),
            mountedRoute('/towers/pvp-action', 'towers/pvp-action', ['action']),
            mountedRoute('/towers/pvp-state', 'towers/pvp-state', ['state']),
            mountedRoute('/towers/pvp-settle', 'towers/pvp-settle', ['settlement']),
        ],
        participantModel: 'party', rewardPolicy: 'none', replayKind: 'bounded-terminal-command-ring', status: 'match',
    }),

    // The open-world sector raid: attacking a live player standing in your own
    // wild sector, off the "Players Here" panel. Distinct from
    // sector-war-shinobi-human below, which is the village CONTEST (capabilityKey
    // 'villageWar'); this one needs no war and no clan, and its authority is pure
    // co-located presence — api/pvp/session.ts stamps rewardAuthority 'world' only
    // when the server itself sees both fighters in the claimed sector.
    defineMode({
        id: 'world-sector-player-raid', label: 'Open-world sector raid', category: 'shinobi-pvp', authorityEngine: E.PVP,
        clientEntries: ['App.tsx', 'screens/WorldMap.tsx', 'components/WorldSectorCommandPanel.tsx', 'lib/world-attack-claim.ts', 'lib/village-war-map.ts', ...PVP_CLIENT],
        routes: [
            ...pvpRuntimeRoutes(),
            mountedRoute('/player/attack', 'player/attack', ['lifecycle']),
            mountedRoute('/player/clear-attack', 'player/clear-attack', ['lifecycle']),
            mountedRoute('/player/challenge', 'player/challenge', ['lifecycle']),
        ],
        participantModel: 'two-player', rewardPolicy: 'server-settled', replayKind: 'durable-pvp-history', status: 'match', migrationStatus: 'keep',
    }),
    defineMode({
        id: 'sector-war-shinobi-human', label: 'Sector war shinobi combat', category: 'shinobi-pvp', authorityEngine: E.PVP,
        orchestrationOwner: O.SECTOR_WAR, capabilityKey: 'villageWar',
        clientEntries: ['lib/village-war-map.ts', 'screens/WorldMap.tsx', ...PVP_CLIENT],
        routes: [
            ...pvpRuntimeRoutes(),
            mountedRoute('/village/sector-war', 'village/sector-war', ['lifecycle', 'settlement']),
        ],
        participantModel: 'two-player', rewardPolicy: 'server-settled', replayKind: 'durable-pvp-history-plus-contest-receipt', status: 'match', migrationStatus: 'keep',
    }),
    defineMode({
        id: 'sector-war-shinobi-garrison', label: 'Sector War shinobi garrison fallback', category: 'shinobi-pvp', authorityEngine: E.PVP,
        orchestrationOwner: O.SECTOR_WAR, capabilityKey: 'villageWar',
        clientEntries: ['lib/village-war-map.ts', 'lib/sector-war-garrison-api.ts', 'screens/VillageWarMap.tsx', 'screens/SectorWarGarrisonAssault.tsx', ...SOLO_CLIENT],
        routes: [
            mountedRoute('/village/sector-war', 'village/sector-war', ['start', 'state', 'settlement', 'lifecycle']),
            mountedRoute('/solo-pve/action', 'solo-pve/action', ['action']),
            mountedRoute('/solo-pve/state', 'solo-pve/state', ['state']),
        ],
        participantModel: 'solo', rewardPolicy: 'server-settled', replayKind: 'expiring-solo-session-log-plus-contest-receipt', status: 'match',
        statusDetail: 'The wrong-owner Tower fallback (resolveMercBattle/sealTowerFighter) stays retired. The garrison is resolved on the Solo PvE runtime over a sealed snapshot of the defending village\'s real Anbu (api/_sector-war-garrison-encounter.ts, api/_hush-infiltration-store.ts) — content, not a live second participant — same shape as Anbu Infiltration. Its OUTCOME still feeds the sector-war contest\'s own scored points under api/village/sector-war.ts\'s lock (garrison-start/garrison-resolve), which is why this mode is labeled pvp: sector-war orchestration, not the underlying simulation engine, is what makes it the contest\'s authority.',
    }),
    defineMode({
        id: 'village-war-mercenary', label: 'Village-War mercenary battle', category: 'tower', authorityEngine: E.TOWER,
        orchestrationOwner: O.SECTOR_WAR, capabilityKey: 'villageWar',
        clientEntries: ['lib/village-war-map.ts', 'lib/merc-ai.ts', 'lib/merc-roam-client.ts'],
        routes: [
            mountedRoute('/village/war-merc', 'village/war-merc', ['start', 'state', 'settlement']),
            mountedRoute('/sector/merc-roam', 'sector/merc-roam', ['start', 'state', 'settlement']),
        ],
        participantModel: 'headless', rewardPolicy: 'server-settled', replayKind: 'contest-receipt-only', status: 'match',
    }),
    defineMode({
        id: 'sector-war-card', label: 'Sector war card combat', category: 'card', authorityEngine: E.CHRONICLE,
        orchestrationOwner: O.SECTOR_WAR, capabilityKey: 'villageWar',
        clientEntries: ['screens/SectorWarCardBattle.tsx'],
        routes: [mountedRoute('/village/sector-card', 'village/sector-card', ['start', 'action', 'state', 'settlement'])],
        participantModel: 'two-player', rewardPolicy: 'server-settled', replayKind: 'expiring-chronicle-projection', status: 'match', migrationStatus: 'keep',
    }),
    defineMode({
        id: 'sector-war-pet', label: 'Sector war pet combat', category: 'pet-showdown', authorityEngine: E.PET_SHOWDOWN,
        orchestrationOwner: O.SECTOR_WAR, capabilityKey: 'villageWar',
        clientEntries: ['screens/SectorWarPetBattle.tsx', 'lib/village-war-map.ts'],
        routes: [mountedRoute('/village/sector-pet', 'village/sector-pet', ['start', 'state', 'settlement'])],
        participantModel: 'two-player', rewardPolicy: 'server-settled', replayKind: 'derived-showdown-script', status: 'match',
    }),

    defineMode({
        id: 'clan-war-tilecards', label: 'Clan War Tile Cards', category: 'card', authorityEngine: E.CHRONICLE,
        orchestrationOwner: O.CLAN_WAR,
        clientEntries: ['screens/ClanWarTileCardDuel.tsx', 'lib/clan-war-api.ts', 'lib/clan-war-actions.ts', 'lib/clan-war-battle-launch.ts', 'components/ClanWarCampaignPanel.tsx', 'features/clanWar/ClanShrineGateway.tsx'],
        routes: [
            mountedRoute('/clan/war/challenge', 'clan/war/challenge', ['lifecycle']),
            mountedRoute('/clan/war/queue', 'clan/war/queue', ['lifecycle']),
            mountedRoute('/clan/war/tilecards', 'clan/war/tilecards', ['start', 'action', 'state', 'settlement']),
        ],
        participantModel: 'two-player', rewardPolicy: 'server-settled', replayKind: 'expiring-chronicle-projection', status: 'match',
    }),
    defineMode({
        id: 'clan-war-pet', label: 'Clan War pet 1v1 and 2v2', category: 'pet-showdown', authorityEngine: E.PET_SHOWDOWN,
        orchestrationOwner: O.CLAN_WAR,
        clientEntries: ['App.tsx', 'screens/ClanWarPetBattle.tsx', 'lib/clan-war-pet-api.ts', 'lib/clan-war-api.ts', 'lib/clan-war-actions.ts', 'lib/clan-war-battle-launch.ts', 'components/ClanWarCampaignPanel.tsx', 'features/clanWar/ClanShrineGateway.tsx'],
        routes: [
            mountedRoute('/clan/war/challenge', 'clan/war/challenge', ['lifecycle']),
            mountedRoute('/clan/war/queue', 'clan/war/queue', ['lifecycle']),
            mountedRoute('/clan/war/pet', 'clan/war/pet', ['start', 'state', 'settlement']),
        ],
        participantModel: 'party', rewardPolicy: 'server-settled', replayKind: 'derived-showdown-script', status: 'match',
    }),

    defineMode({
        id: 'pet-showdown-practice', label: 'Pet Showdown practice', category: 'pet-showdown', authorityEngine: E.PET_SHOWDOWN,
        clientEntries: ['screens/PetShowdown.tsx', 'lib/pet-showdown-api.ts'],
        routes: [mountedRoute('/pet/showdown', 'pet/showdown', ['start', 'action', 'state', 'settlement'])],
        participantModel: 'solo', rewardPolicy: 'none', replayKind: 'expiring-showdown-turn-script', status: 'match',
    }),
    defineMode({
        id: 'wild-pet-binding', label: 'Wild pet binding', category: 'pet-showdown', authorityEngine: E.PET_SHOWDOWN,
        clientEntries: ['components/WildPetBinding.tsx', 'lib/wild-binding-api.ts'],
        routes: [mountedRoute('/pet/wild-binding', 'pet/wild-binding', ['start', 'action', 'state', 'settlement'])],
        participantModel: 'solo', rewardPolicy: 'server-settled', replayKind: 'expiring-showdown-turn-script', status: 'match',
        statusDetail: 'A settled Explore pet token starts one server-owned Showdown battle. Turns alter sealed HP and Resolve; a spent Beast Seal settles capture to the roster or Sanctuary.',
    }),
    defineMode({
        id: 'academy-ambush', label: 'Academy Crystal Bear ambush', category: 'pet-showdown', authorityEngine: E.PET_SHOWDOWN,
        clientEntries: ['components/AcademyAmbush.tsx', 'lib/academy-ambush-api.ts'],
        routes: [mountedRoute('/story/academy-ambush', 'story/academy-ambush', ['start', 'action', 'state', 'settlement'])],
        participantModel: 'solo', rewardPolicy: 'none', replayKind: 'expiring-showdown-turn-script', status: 'match',
        statusDetail: 'The first trip out of the Academy starts one server-owned Showdown battle against a detuned Crystal Bear. The player pet cannot fall below 1 HP, the fight always ends as a win, and settling it only latches academyAmbushCleared.',
    }),
    defineMode({
        id: 'pet-wanderer-showdown', label: 'Natural sector pet wanderer', category: 'pet-showdown', authorityEngine: E.PET_SHOWDOWN,
        clientEntries: ['screens/WorldMap.tsx', 'lib/road-beast.ts', 'screens/PetShowdown.tsx', 'lib/pet-showdown-api.ts'],
        routes: [mountedRoute('/pet/showdown', 'pet/showdown', ['start', 'action', 'state'])],
        participantModel: 'solo', rewardPolicy: 'none', replayKind: 'expiring-showdown-turn-script', status: 'match',
        statusDetail: 'The server reconstructs the exact current natural roster slot and presence, leads with the ready pet the beast picked out, and fields the species the World Map showed (shared/wanderer-beast.ts) in an unpaid Colosseum fight, committing the wanderer cooldown. battle-start refuses a wanderer and battle-result retires a leftover wanderer token.',
    }),
    defineMode({
        id: 'pet-coliseum', label: 'Pet Coliseum', category: 'pet-showdown', authorityEngine: E.PET_SHOWDOWN,
        clientEntries: ['screens/PetArena.tsx', 'screens/PetShowdown.tsx', 'lib/pet-showdown-api.ts'],
        routes: [mountedRoute('/pet/showdown', 'pet/showdown', ['start', 'action', 'state', 'settlement'])],
        participantModel: 'solo', rewardPolicy: 'server-capped', replayKind: 'expiring-showdown-turn-script', status: 'match',
    }),
    defineMode({
        id: 'pet-ladder-showdown', label: 'Pet Ladder Showdown', category: 'pet-showdown', authorityEngine: E.PET_SHOWDOWN,
        clientEntries: ['lib/pet-ladder-client.ts', 'screens/HallOfLegends.tsx'],
        routes: [mountedRoute('/pet-ladder', 'pet-ladder/ladder', ['start', 'state', 'settlement'])],
        participantModel: 'asynchronous-defense', rewardPolicy: 'server-settled', replayKind: 'returned-showdown-script', status: 'match',
    }),
    defineMode({
        id: 'pet-warfront', label: 'Beastbound Warfront', category: 'pet-tactical', authorityEngine: E.PET_WARFRONT,
        clientEntries: ['screens/PetArena.tsx'],
        routes: [
            mountedRoute('/pet/warfront-start', 'pet/warfront-start', ['start', 'state']),
            mountedRoute('/pet/battle-result', 'pet/battle-result', ['settlement']),
        ],
        participantModel: 'solo', rewardPolicy: 'server-capped', replayKind: 'sealed-warfront-presentation-replay', status: 'match',
    }),
    defineMode({
        id: 'tactical-arena', label: 'Tactical Arena (retired)', category: 'pet-legacy', authorityEngine: null,
        intendedAuthorityEngine: E.PET_WARFRONT,
        clientEntries: ['screens/PetArena.tsx'], routes: [],
        participantModel: 'solo', rewardPolicy: 'none', replayKind: 'none', status: 'surface-gap',
        statusDetail: 'Retired by the Beastbound Warfront consolidation. This route-less compatibility ID cannot launch; solo, co-op, and offline ranked play use Beastbound Warfront. No standalone Tactical surface is planned.',
    }),
    defineMode({
        id: 'coop-tactical-arena', label: 'Co-op Beastbound Warfront', category: 'pet-tactical', authorityEngine: E.PET_WARFRONT,
        clientEntries: ['components/ArenaCoopLobby.tsx', 'screens/PetArena.tsx'],
        routes: [mountedRoute('/arena/lobby', 'arena/lobby', ['start', 'state', 'lifecycle'])],
        participantModel: 'party', rewardPolicy: 'none', replayKind: 'client-warfront-replay-from-server-sealed-inputs', status: 'match',
    }),
    defineMode({
        id: 'pet-ladder-warfront', label: 'Ranked Beastbound Warfront', category: 'pet-tactical', authorityEngine: E.PET_WARFRONT,
        clientEntries: ['lib/pet-ladder-client.ts', 'screens/PetLadder.tsx', 'screens/HallOfLegends.tsx'],
        routes: [mountedRoute('/pet-ladder', 'pet-ladder/ladder', ['start', 'state', 'settlement'])],
        participantModel: 'asynchronous-defense', rewardPolicy: 'server-settled', replayKind: 'sealed-rite-formations-and-seed', status: 'match',
        statusDetail: 'The server resolves best-of-three 4v4 Rite clashes from saved pet stats and legal owner-chosen deployments. Both sides hold their sealed positions while offline. Historical tactical keys preserve rankings; the retired lane engine is unreachable.',
    }),
    defineMode({
        id: 'pet-gauntlet', label: 'Pet Gauntlet', category: 'pet-tactical', authorityEngine: E.PET_GAUNTLET_GRID,
        clientEntries: ['components/PetGauntlet.tsx', 'lib/pet-gauntlet-api.ts', 'screens/PetArena.tsx'],
        routes: [mountedRoute('/pet/gauntlet', 'pet/gauntlet', ['start', 'state', 'settlement'])],
        participantModel: 'solo', rewardPolicy: 'server-capped', replayKind: 'server-replayed-decision-transcript-and-receipt', status: 'match',
    }),

    defineMode({
        id: 'pet-arena-ai-1v1', label: 'Pet Arena AI 1v1 (retired)', category: 'pet-legacy', authorityEngine: null,
        intendedAuthorityEngine: E.PET_CINEMATIC_DUEL,
        clientEntries: ['screens/PetArena.tsx'], routes: [],
        participantModel: 'solo', rewardPolicy: 'none', replayKind: 'none', status: 'surface-gap',
        statusDetail: 'New user-picked cinematic AI admission is retired fail-closed. The separate issued-token compatibility row owns exact recovery and settlement of an already-active pre-cutover seal; paid Pet Coliseum progression belongs only to Showdown.',
    }),
    defineMode({
        id: 'pet-arena-ai-2v2', label: 'Pet Arena AI 2v2 (retired)', category: 'pet-legacy', authorityEngine: null,
        intendedAuthorityEngine: E.PET_CINEMATIC_DUEL,
        clientEntries: ['screens/PetArena.tsx'], routes: [],
        participantModel: 'solo', rewardPolicy: 'none', replayKind: 'none', status: 'surface-gap',
        statusDetail: 'New user-picked cinematic AI admission is retired fail-closed. The separate issued-token compatibility row owns exact recovery and settlement of an already-active pre-cutover seal; paid Pet Coliseum progression belongs only to Showdown.',
    }),
    defineMode({
        id: 'pet-arena-ai-issued-token-compat', label: 'Pet Arena AI issued-token compatibility', category: 'pet-legacy', authorityEngine: E.PET_CINEMATIC_DUEL,
        clientEntries: ['screens/PetArena.tsx'],
        routes: [
            mountedRoute('/pet/battle-start', 'pet/battle-start', ['recovery']),
            mountedRoute('/pet/battle-result', 'pet/battle-result', ['settlement']),
        ],
        participantModel: 'solo', rewardPolicy: 'server-capped', replayKind: 'server-replayed-cinematic-input-log-with-receipt', status: 'match',
        statusDetail: 'Compatibility only: /pet/battle-start may recover one exact active pre-cutover token whose settlement policy is unmarked, and /pet/battle-result may settle that sealed cinematic replay with exact receipt semantics. There is no new start admission; context-free attempts fail closed.',
    }),
    defineMode({
        id: 'pet-arena-pvp-1v1', label: 'Pet Arena live PvP 1v1', category: 'pet-legacy', authorityEngine: E.PET_CINEMATIC_DUEL,
        clientEntries: [],
        routes: [],
        participantModel: 'two-player', rewardPolicy: 'none', replayKind: 'memory-only-server-replayed-lockstep-cinematic-log', status: 'match', migrationStatus: 'migrated', intendedAuthorityEngine: E.PET_SHOWDOWN,
        statusDetail: 'Retired. Socket challenge admission was closed first; on 2026-10-16 the lockstep client (pet-duel-transport, pet-duel-lockstep) and the petduel:* socket with its in-memory session store were removed, so no route or transport remains. Pet Arena opens the current command room, where each player fights with their own companions.',
    }),
    defineMode({
        id: 'pet-arena-pvp-2v2', label: 'Pet Arena live PvP 2v2', category: 'pet-legacy', authorityEngine: E.PET_CINEMATIC_DUEL,
        clientEntries: [],
        routes: [],
        participantModel: 'two-player', rewardPolicy: 'none', replayKind: 'memory-only-server-replayed-lockstep-cinematic-log', status: 'match', migrationStatus: 'migrated', intendedAuthorityEngine: E.PET_SHOWDOWN,
        statusDetail: 'Retired. Socket challenge admission was closed first; on 2026-10-16 the lockstep client (pet-duel-transport, pet-duel-lockstep) and the petduel:* socket with its in-memory session store were removed, so no route or transport remains. Pet Arena opens the current command room, where each player fights with their own companions.',
    }),
    defineMode({
        id: 'pet-tactics-prototype', label: 'Pet Arena player-controlled sparring', category: 'pet-tactical', authorityEngine: E.PET_SHOWDOWN,
        clientEntries: ['screens/PetArena.tsx', 'components/PetTacticsArena.tsx', 'lib/pet-tactics-api.ts'],
        routes: [mountedRoute('/pet/tactics', 'pet/tactics', ['start', 'action', 'state', 'recovery', 'record', 'lifecycle'])],
        participantModel: 'two-player', rewardPolicy: 'none', replayKind: 'sealed-human-round-transcript', status: 'match',
        statusDetail: 'Each player names four of their own carried companions, sealed from their save on the Coliseum (Showdown) engine with real level, rarity, gear, consumable charges and trait; two fight and two wait on the bench. Both authenticated seats submit private immutable Coliseum commands; persisted rounds resolve under a distributed lock, and a mutual wipe is a draw. Consumables fire but are not spent, and results have no economy or rating effect. Rooms opened before 2026-10-26 finish on the Pet Tactics resolver. Direct challenges also enter this room.',
    }),
    defineMode({
        id: 'pet-ranked-live', label: 'Ranked Pet Colosseum', category: 'pet-showdown', authorityEngine: E.PET_SHOWDOWN,
        clientEntries: [
            'screens/PetLadder.tsx', 'components/PetLadderQueuePanel.tsx',
            'components/PetTacticsArena.tsx', 'lib/pet-tactics-api.ts', 'lib/pet-ranked-queue-api.ts',
            'lib/pet-ranked-watch-api.ts',
        ],
        routes: [
            mountedRoute('/pvp/pet-ranked-queue', 'pvp/pet-ranked-queue', ['start', 'lifecycle']),
            mountedRoute('/pet/tactics', 'pet/tactics', ['action', 'state', 'recovery', 'record', 'lifecycle']),
            mountedRoute('/pet/ranked-watch', 'pet/ranked-watch', ['state', 'observation']),
            mountedRoute('/pet/battle-result', 'pet/battle-result', ['settlement']),
        ],
        participantModel: 'two-player', rewardPolicy: 'server-settled', replayKind: 'sealed-human-round-transcript', status: 'match',
        statusDetail: 'New ranked Pet Colosseum matches pair on rating only and seal each player\'s four chosen carried companions from their save on the Coliseum (Showdown) engine, with real level, rarity, gear, consumable charges and trait (two active, two on the bench), and immutable private player orders. Queue admission seals a durable command room, not an AI verdict; battle-result refuses nonterminal rooms and rates both saves from the committed terminal. Unsettled rooms and proofs have no TTL. The old headless resolver rejects player-control tokens. Historical receipts retain their sealed replay. Beastbound Warfront remains AI-driven on its own resolver and ladder. Existing ranked disable switches still apply.',
    }),
    defineMode({
        id: 'pet-ranked-legacy-compat', label: 'Pet ranked legacy compatibility challenge', category: 'pet-legacy', authorityEngine: E.PET_SHOWDOWN,
        clientEntries: ['screens/Arena.tsx', 'screens/PetArena.tsx'],
        routes: [
            mountedRoute('/player/challenge', 'player/challenge', ['lifecycle']),
            mountedRoute('/pet/ranked-start', 'pet/ranked-start', ['start', 'state']),
            mountedRoute('/pet/ranked-watch', 'pet/ranked-watch', ['state', 'observation']),
            mountedRoute('/pet/battle-result', 'pet/battle-result', ['settlement']),
        ],
        participantModel: 'two-player', rewardPolicy: 'server-settled', replayKind: 'derived-showdown-script', status: 'match',
        statusDetail: 'New rankedPet challenge creation is retired fail-closed. Retained reciprocal one-pet proofs can still start; both the watched 1v1 script and rating settlement derive from the sealed token through resolveRankedPetDuel. Completed receipts retain the replay for 24 hours; a historical receipt whose recorded winner differs from the current derivation is refused instead of displaying a contradictory result. The current Pet Ladder queue uses a separate admission path.',
    }),
    defineMode({
        id: 'hollow-gate-pet-showdown', label: 'Hollow Gate pet', category: 'pet-showdown', authorityEngine: E.PET_SHOWDOWN,
        orchestrationOwner: O.HOLLOW_GATE,
        clientEntries: ['lib/hollow-gate-combat-api.ts', 'components/HollowGatePetFight.tsx', 'lib/pet-showdown-api.ts'],
        routes: [
            mountedRoute('/hollow-gate/combat-start', 'hollow-gate/combat-start', ['lifecycle']),
            mountedRoute('/pet/showdown', 'pet/showdown', ['start', 'action', 'state']),
            mountedRoute('/hollow-gate/combat-settle', 'hollow-gate/combat-settle', ['settlement']),
        ],
        participantModel: 'solo', rewardPolicy: 'parent-mode-settlement', replayKind: 'expiring-showdown-turn-script-plus-parent-run-receipt', status: 'match',
        statusDetail: 'Owner ruling: Send pet fights the road-beast Colosseum duel. The parent binding preselects one Showdown proof, and that proof is the session id. The hollow-gate Showdown entry opens or resumes it under the parent lock with the road draw: a random 1v1, 2v2 or 3v3 capped by the ready carried pets, led by the active pet, against one server-built Hollow Hound per fielded pet. The session is reward-ineligible. Its terminal turn or concession writes the exact versioned receipt, and combat-settle pays the encounter once from the run reward table, or records a pet defeat as withdrawn and unpaid. A duel that never began, or lapsed undecided, falls back to a shinobi fight on the same node. A binding sealed before the cutover keeps its cinematic proof, which the Showdown entry refuses, so that encounter is fought as a shinobi.',
    }),
    defineMode({
        id: 'dungeon-pet-showdown', label: 'Dungeon Rare Beast Pet Arena', category: 'pet-showdown', authorityEngine: E.PET_SHOWDOWN,
        orchestrationOwner: O.DUNGEON,
        clientEntries: ['screens/Dungeon.tsx', 'lib/pet-showdown-api.ts', 'lib/dungeon-api.ts'],
        routes: [
            mountedRoute('/pet/showdown', 'pet/showdown', ['start', 'action', 'state', 'recovery']),
            mountedRoute('/dungeon/run', 'dungeon/run', ['settlement']),
        ],
        participantModel: 'solo', rewardPolicy: 'parent-mode-settlement', replayKind: 'showdown-turn-script-plus-parent-run-proof', status: 'match',
        statusDetail: 'One immutable command session per exact Dungeon run after its authoritative Warden and Card wins. The server builds the fixed Rare Beast; commands and concessions record a parent proof before the client advances. Lost replies resume the same session. The battle awards no currency, progression or witnesses; Dungeon run settlement remains the sole payment owner.',
    }),
    defineMode({
        id: 'dungeon-pet-cinematic', label: 'Dungeon pet historical receipt', category: 'pet-legacy', authorityEngine: E.PET_CINEMATIC_DUEL,
        orchestrationOwner: O.DUNGEON,
        clientEntries: ['lib/dungeon-api.ts'],
        routes: [
            // The cinematic Dungeon client (dungeon-pet-authority.ts) was retired, so no
            // shipped screen posts here for a Dungeon receipt; the server path stays.
            Object.freeze({ ...mountedRoute('/pet/battle-result', 'pet/battle-result', ['settlement']), clientCallerRequired: false }),
            mountedRoute('/dungeon/run', 'dungeon/run', ['settlement']),
        ],
        participantModel: 'solo', rewardPolicy: 'parent-mode-settlement', replayKind: 'server-replayed-cinematic-input-log-and-parent-run-receipt', status: 'match', migrationStatus: 'migrated', intendedAuthorityEngine: E.PET_SHOWDOWN,
        statusDetail: 'Historical receipt settlement only. Fresh cinematic Dungeon admissions return 410, and the cinematic Dungeon client was removed, so no shipped screen posts a Dungeon pet log to /pet/battle-result. The server keeps exact replay, retries and parent-payment semantics for any sealed receipt; /dungeon/run still settles the parent run.',
    }),

    defineMode({
        id: 'card-clash-freeplay', label: 'Card Clash', category: 'card', authorityEngine: E.CHRONICLE,
        clientEntries: ['screens/CardClashFreePlay.tsx', 'screens/CardHall.tsx', 'lib/free-play-queue-client.ts', 'lib/card-spar-challenge-client.ts'],
        routes: [
            mountedRoute('/card-clash/queue', 'card-clash/queue', ['start', 'lifecycle']),
            mountedRoute('/card-clash/challenge', 'card-clash/challenge', ['start', 'lifecycle']),
            mountedRoute('/card-clash/match', 'card-clash/match', ['action', 'state', 'settlement']),
        ],
        participantModel: 'two-player', rewardPolicy: 'server-progression', replayKind: 'expiring-chronicle-projection', status: 'match', migrationStatus: 'keep',
    }),
    defineMode({
        id: 'card-clash-ai', label: 'Card Clash AI', category: 'card', authorityEngine: E.CHRONICLE,
        clientEntries: ['screens/CardClashDuel.tsx', 'lib/chronicle-duel.ts'],
        routes: [
            mountedRoute('/card-clash/ai-start', 'card-clash/ai-start', ['start']),
            mountedRoute('/card-clash/ai-move', 'card-clash/ai-move', ['action', 'state', 'settlement']),
        ],
        participantModel: 'solo', rewardPolicy: 'server-capped', replayKind: 'expiring-chronicle-projection', status: 'match',
    }),
    defineMode({
        id: 'echoes-of-war', label: 'Echoes of War campaign', category: 'card', authorityEngine: E.CHRONICLE,
        clientEntries: ['screens/EchoesOfWar.tsx', 'screens/CardClashDuel.tsx', 'lib/chronicle-duel.ts'],
        routes: [
            mountedRoute('/card-clash/ai-start', 'card-clash/ai-start', ['start']),
            mountedRoute('/card-clash/ai-move', 'card-clash/ai-move', ['action', 'state', 'settlement']),
        ],
        participantModel: 'solo', rewardPolicy: 'server-settled', replayKind: 'expiring-chronicle-projection', status: 'match',
        statusDetail: 'The Celestial Tower Chronicle Showdown story campaign. ai-start seals the encounter (fixed opponent deck + difficulty from api/card-clash/_echoes-catalog.ts) after a floor-unlock check; the ai-move settle mutation pays Chronicle Points from the sealed definition under the standard per-session replay receipt, so duplicate settles and client-supplied rewards are both inert.',
    }),
    defineMode({
        id: 'keeper-path', label: "Keeper's Path card run", category: 'card', authorityEngine: E.CHRONICLE,
        clientEntries: ['components/KeeperPath.tsx', 'screens/CardClashDuel.tsx', 'lib/chronicle-duel.ts'],
        routes: [
            mountedRoute('/card-clash/keeper-run', 'card-clash/keeper-run', ['start', 'state', 'lifecycle']),
            mountedRoute('/card-clash/ai-start', 'card-clash/ai-start', ['start']),
            mountedRoute('/card-clash/ai-move', 'card-clash/ai-move', ['action', 'state', 'settlement']),
        ],
        participantModel: 'solo', rewardPolicy: 'server-settled', replayKind: 'expiring-chronicle-projection', status: 'match',
        statusDetail: "A single-player Chronicle run in the Card Hall: three seeded acts of Keeper duels with boons between them, under an Oath (difficulty tier) the record has unlocked. The run (map, Resolve, boons, Oath, score, sealed deck) lives in the server-owned keeperPath save record; keeper-run moves it by node and boon ids and a range-checked Oath only, ai-start seals the chosen node's opponent and the run's boon and Oath modifiers, and the ai-move settle advances the run, costs Resolve on a loss or forfeit, and pays a completed run's Chronicle Points once per UTC day in the same save write as its replay receipt.",
    }),
    defineMode({
        id: 'hall-ladder', label: 'Card Hall ladder', category: 'card', authorityEngine: E.CHRONICLE,
        clientEntries: ['components/HallLadder.tsx', 'screens/CardHall.tsx', 'lib/chronicle-duel.ts'],
        routes: [
            mountedRoute('/card-clash/ai-start', 'card-clash/ai-start', ['start']),
            mountedRoute('/card-clash/ai-move', 'card-clash/ai-move', ['action', 'state', 'settlement']),
        ],
        participantModel: 'solo', rewardPolicy: 'server-settled', replayKind: 'expiring-chronicle-projection', status: 'match',
        statusDetail: 'Six named Card Hall duelists, three bouts each (shared/hall-ladder-contract.ts). ai-start checks the bout is open against the server-owned hallLadder save record and seals the duelist, deck, difficulty and Health handicap into the session; the ai-move settle moves the record on a counted win of the frontier bout and, in the same write, pays that bout\'s first-win Chronicle Points from the shared table (330 over the whole ladder; a rematch pays nothing).',
    }),
    defineMode({
        id: 'dungeon-card', label: 'Dungeon Card seal', category: 'card', authorityEngine: E.CHRONICLE,
        orchestrationOwner: O.DUNGEON,
        clientEntries: ['screens/Dungeon.tsx', 'screens/CardClashDuel.tsx', 'lib/chronicle-duel.ts', 'lib/dungeon-api.ts'],
        routes: [
            mountedRoute('/card-clash/ai-start', 'card-clash/ai-start', ['start']),
            mountedRoute('/card-clash/ai-move', 'card-clash/ai-move', ['action', 'state', 'settlement']),
            mountedRoute('/dungeon/run', 'dungeon/run', ['settlement']),
        ],
        participantModel: 'solo', rewardPolicy: 'parent-mode-settlement', replayKind: 'expiring-chronicle-projection-and-parent-run-proof-receipt', status: 'match',
    }),
    defineMode({
        id: 'hollow-gate-rift-card', label: 'Hollow Gate rift card ambush', category: 'card', authorityEngine: E.CHRONICLE,
        orchestrationOwner: O.HOLLOW_GATE,
        clientEntries: ['screens/CardClashDuel.tsx', 'lib/chronicle-duel.ts', 'lib/hollow-gate-card-api.ts'],
        routes: [
            mountedRoute('/hollow-gate/card-start', 'hollow-gate/card-start', ['start', 'recovery']),
            mountedRoute('/card-clash/ai-move', 'card-clash/ai-move', ['action', 'state', 'settlement']),
            mountedRoute('/hollow-gate/card-settle', 'hollow-gate/card-settle', ['settlement']),
        ],
        participantModel: 'solo', rewardPolicy: 'parent-mode-settlement', replayKind: 'expiring-chronicle-projection-and-parent-run-proof-receipt', status: 'match',
        statusDetail: 'The first threat ambush in a rift binds a Chronicle AI match to the run token. The Hollow Gate settle route verifies its terminal result, credits normal ambush currency once on a win, applies 20% max HP recoil on a loss or draw, and clears the pending seal through the run recovery proof.',
    }),
    defineMode({
        id: 'celestial-first-pact', label: 'Celestial Tower: The First Pact', category: 'pet-showdown', authorityEngine: E.PET_SHOWDOWN,
        clientEntries: ['screens/FirstPactJourney.tsx', 'screens/first-pact/JourneyMap.tsx', 'lib/first-pact-api.ts', 'lib/pet-showdown-api.ts'],
        routes: [
            mountedRoute('/first-pact/state', 'first-pact/state', ['state', 'lifecycle', 'settlement']),
            mountedRoute('/pet/showdown', 'pet/showdown', ['start', 'action', 'state', 'settlement']),
        ],
        participantModel: 'solo', rewardPolicy: 'server-progression', replayKind: 'durable-campaign-plus-expiring-showdown-turn-script', status: 'match',
        statusDetail: 'Character level 50 opens the historical Sunken Court. The server tracks each tile, refuge and shrine, seals the selected journey companions and resolves Showdown battles. Journey pets grow from level 1 to 100. First completion trains the owned pets in the winning party by up to ten real-world levels.',
    }),
]);

export function runtimeModeById(id: string): RuntimeMode | undefined {
    return RUNTIME_MODE_REGISTRY.find((mode) => mode.id === id);
}
