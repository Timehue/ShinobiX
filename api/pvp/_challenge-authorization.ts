import { kv } from '../_storage.js';
import { withKvLock } from '../_lock.js';
import { safeName } from '../_utils.js';

export const PLAYER_CHALLENGE_MODES = [
    'standard',
    'ranked',
    'clanWar1v1',
    'clanWar2v2',
    'clanWarPet',
    'rankedPet',
] as const;

export type PlayerChallengeMode = (typeof PLAYER_CHALLENGE_MODES)[number];
export type ChallengeRecordStatus =
    | 'pending'
    | 'session-started'
    | 'accepted'
    | 'declined'
    | 'cancelled';

export type AuthoritativeChallengeRecord = {
    id: string;
    from: string;
    to: string;
    mode: PlayerChallengeMode;
    status: ChallengeRecordStatus;
    createdAt: number;
    challenge: Record<string, unknown>;
    battleId?: string;
    resolvedAt?: number;
};

// Keep the result longer than the invitation so a lost reply can be recovered.
// Rewriting the whole inbox on another delivery must not extend an open spar.
export const CHALLENGE_TTL = 180;
const CHALLENGE_RECORD_TTL_SECONDS = 10 * 60;

export function expiredInvitation(entry: unknown, issuedAt?: number): boolean {
    if (!entry || typeof entry !== 'object') return false;
    const notice = entry as Record<string, unknown>;
    // Responses and battle notices are receipts. Kage and campaign invitations
    // have their own clocks and are validated against the active event.
    if (notice.accepted || notice.declined || notice.battleId || notice.kageChallengeId || notice.villageWarObjective) return false;
    const createdAt = issuedAt ?? notice.createdAt;
    return typeof createdAt === 'number' && Date.now() >= createdAt + CHALLENGE_TTL * 1000;
}

export function expiredPendingChallenge(record: AuthoritativeChallengeRecord): boolean {
    return record.status === 'pending' && expiredInvitation(record.challenge, record.createdAt);
}

export function challengeRecordKey(id: string): string {
    return `challenges:record:${id}`;
}

export function isChallengeId(value: unknown): value is string {
    return typeof value === 'string'
        && value.length >= 8
        && value.length <= 80
        && /^[A-Za-z0-9_-]+$/.test(value);
}

export function isPlayerChallengeMode(value: unknown): value is PlayerChallengeMode {
    return typeof value === 'string'
        && (PLAYER_CHALLENGE_MODES as readonly string[]).includes(value);
}

export async function loadChallengeRecord(id: string): Promise<AuthoritativeChallengeRecord | null> {
    if (!isChallengeId(id)) return null;
    return await kv.get<AuthoritativeChallengeRecord>(challengeRecordKey(id));
}

export async function saveChallengeRecord(record: AuthoritativeChallengeRecord): Promise<boolean> {
    return !!(await kv.set(challengeRecordKey(record.id), record, { nx: true, ex: CHALLENGE_RECORD_TTL_SECONDS }));
}

/** Political duel notices are tied to the exact incumbent/challenger pair.
 * Social blocks cannot make an active seat challenge impossible to answer. */
export async function isCurrentKageInvitation(
    record: Pick<AuthoritativeChallengeRecord, 'from' | 'to' | 'mode' | 'challenge'>,
    allowSealed = false,
): Promise<boolean> {
    const village = record.challenge.kageVillage;
    const challengeId = record.challenge.kageChallengeId;
    if (record.mode !== 'standard' || typeof village !== 'string' || typeof challengeId !== 'string'
        || !village || !challengeId || record.challenge.sectorAttack === true
        || record.challenge.battleId || record.challenge.arenaMatch === true
        || Number(record.challenge.clanWarPoints ?? 0) !== 0) return false;
    const { kageKey } = await import('../village/_kage-settle.js');
    const [state, sender, recipient] = await Promise.all([
        kv.get<import('../village/_kage-challenge.js').KageStateLike>(kageKey(village)),
        kv.get<{ character?: { village?: string } }>(`save:${record.from}`),
        kv.get<{ character?: { village?: string } }>(`save:${record.to}`),
    ]);
    return state?.kageSystemUnlocked === true && !!state.challenge
        && state.challenge.challengeId === challengeId
        && (allowSealed || state.challenge.status === 'pending')
        && safeName(state.seatedKage ?? '') === record.from
        && safeName(state.challenge.challenger) === record.to
        && sender?.character?.village === village && recipient?.character?.village === village;
}

export type ChallengeSessionReservation = {
    villageWarObjective?: { warId: string; generation: number; objectiveId: string; runId: string };
    id: string;
    from: string;
    to: string;
    mode: PlayerChallengeMode;
    battleId: string;
    kageDuelAuthority?: {
        version: 1;
        village: string;
        challengeId: string;
    };
};

/**
 * Atomically bind one pending, server-recorded challenge to one PvP battle.
 * The responder (record.to) must create the session, and the fighter order must
 * remain challenger=p1 / responder=p2. A replay or a made-up challenge id gets
 * no reservation and therefore no reward authority.
 */
export async function reserveChallengeForPvpSession(args: {
    challengeId: string;
    creator: string;
    p1: string;
    p2: string;
    mode: unknown;
    battleId: string;
}): Promise<ChallengeSessionReservation | null> {
    if (!isChallengeId(args.challengeId)) return null;
    const key = challengeRecordKey(args.challengeId);
    return withKvLock(key, async () => {
        const record = await kv.get<AuthoritativeChallengeRecord>(key);
        if (!record || record.status !== 'pending' || expiredPendingChallenge(record)) return null;
        const creator = safeName(args.creator);
        const p1 = safeName(args.p1);
        const p2 = safeName(args.p2);
        const campaignDispatch = !!record.challenge.villageWarObjective;
        if (!creator || (creator !== record.to && !(campaignDispatch && creator === record.from))
            || p1 !== record.from || p2 !== record.to) return null;
        if (isPlayerChallengeMode(args.mode) && args.mode !== record.mode) return null;
        // Pet-only protocols do not create the hex-grid PvP session.
        if (record.mode === 'clanWarPet' || record.mode === 'rankedPet') return null;
        if (campaignDispatch) {
            const binding = record.challenge.villageWarObjective as ChallengeSessionReservation['villageWarObjective'];
            if (!binding || typeof binding.warId !== 'string' || typeof binding.runId !== 'string') return null;
            const [war, run] = await Promise.all([
                kv.get<import('../_village-war-campaign.js').CampaignWarRow>(`world:war:${binding.warId}`),
                kv.get<{ attacker: string; defender: string; npc: boolean; battleId?: string; generation: number; objectiveId?: string }>(`village-campaign-run:${binding.runId}`),
            ]);
            const objective = war?.campaign && [...war.campaign.shrine, ...war.campaign.strongholds].find(o => o.id === binding.objectiveId);
            if (!war?.campaign || war.endedAt || war.declarationGeneration !== binding.generation
                || (war.declarationFunding && war.declarationFunding.status !== 'active')
                || !war.campaign.admissions[binding.runId] || !run || run.npc
                || run.attacker !== p1 || run.defender !== p2 || run.battleId !== args.battleId
                || run.generation !== binding.generation || run.objectiveId !== binding.objectiveId
                || !objective || objective.mode !== 'combat' || Date.now() < objective.opensAt || Date.now() >= objective.closesAt) return null;
        }

        const kageVillage = typeof record.challenge.kageVillage === 'string'
            ? record.challenge.kageVillage.trim()
            : '';
        const kageChallengeId = typeof record.challenge.kageChallengeId === 'string'
            ? record.challenge.kageChallengeId.trim()
            : '';
        if (!!kageVillage !== !!kageChallengeId) {
            throw new Error('kage-duel-challenge-authority-incomplete');
        }
        if (kageVillage && kageChallengeId) {
            const { advanceKageChallengeClock } = await import('../village/_kage-clock.js');
            const { state } = await advanceKageChallengeClock(kageVillage);
            const councilChallenge = state?.challenge;
            if (!await isCurrentKageInvitation(record) || !councilChallenge || councilChallenge.status !== 'pending'
                || councilChallenge.challengeId !== kageChallengeId || councilChallenge.kageAcceptedAt === undefined
                || record.from !== safeName(state?.seatedKage ?? '') || record.to !== safeName(councilChallenge.challenger)) {
                throw new Error('kage-duel-requires-kage-invitation-and-challenger-acceptance');
            }
        }
        const next: AuthoritativeChallengeRecord = {
            ...record,
            status: 'session-started',
            battleId: args.battleId,
            resolvedAt: Date.now(),
        };
        await kv.set(key, next, { ex: CHALLENGE_RECORD_TTL_SECONDS });
        // This field cannot be submitted through the social challenge endpoint;
        // only the village campaign dispatcher places it on a server record.
        const villageWarObjective = record.challenge.villageWarObjective as ChallengeSessionReservation['villageWarObjective'];
        return {
            id: record.id,
            from: record.from,
            to: record.to,
            mode: record.mode,
            battleId: args.battleId,
            ...(villageWarObjective ? { villageWarObjective } : {}),
            ...(kageVillage && kageChallengeId ? {
                kageDuelAuthority: {
                    version: 1 as const,
                    village: kageVillage,
                    challengeId: kageChallengeId,
                },
            } : {}),
        };
    }, { failClosed: true });
}

/** Release only our own failed reservation, allowing the responder to retry. */
export async function releaseChallengePvpReservation(challengeId: string, battleId: string): Promise<void> {
    if (!isChallengeId(challengeId) || !battleId) return;
    const key = challengeRecordKey(challengeId);
    await withKvLock(key, async () => {
        const record = await kv.get<AuthoritativeChallengeRecord>(key);
        if (!record || record.status !== 'session-started' || record.battleId !== battleId) return;
        await kv.set(key, {
            ...record,
            status: 'pending',
            battleId: undefined,
            resolvedAt: undefined,
        }, { ex: CHALLENGE_RECORD_TTL_SECONDS });
    });
}

export async function resolveChallengeRecord(args: {
    id: string;
    responder: string;
    target: string;
    resolution: 'accepted' | 'declined';
    battleId?: string;
    /** Only the public, server-projected values used by both Warfront participants. */
    warfront?: { challenger: unknown; responderTeam: unknown; responderWarfrontPlan: unknown };
}): Promise<{ record: AuthoritativeChallengeRecord; replay: boolean } | null> {
    if (!isChallengeId(args.id)) return null;
    const key = challengeRecordKey(args.id);
    return withKvLock(key, async () => {
        const record = await kv.get<AuthoritativeChallengeRecord>(key);
        if (!record || expiredPendingChallenge(record)) return null;
        if (safeName(args.responder) !== record.to || safeName(args.target) !== record.from) return null;

        const wantedStatus = args.resolution;
        if (record.status === wantedStatus) {
            const sameBattle = wantedStatus === 'declined' || record.battleId === args.battleId;
            return sameBattle ? { record, replay: true } : null;
        }
        if (wantedStatus === 'accepted') {
            const isPetProtocol = record.mode === 'clanWarPet' || record.mode === 'rankedPet';
            if (isPetProtocol) {
                if (record.status !== 'pending' || args.battleId) return null;
            } else if (record.status !== 'session-started' || !args.battleId || record.battleId !== args.battleId) {
                return null;
            }
        } else if (record.status !== 'pending') {
            return null;
        }

        // Freeze the accepted bands in the existing challenge payload in the
        // same locked write as the status. A racing or repeated acceptance
        // returns the first snapshot above, even if the live rosters changed.
        const warfront = wantedStatus === 'accepted' && record.challenge.arenaMatch === true;
        if (warfront && (!args.warfront || record.mode !== 'clanWarPet')) return null;
        const next: AuthoritativeChallengeRecord = {
            ...record,
            ...(warfront && args.warfront ? { challenge: { ...record.challenge,
                challenger: args.warfront.challenger, responderTeam: args.warfront.responderTeam,
                responderWarfrontPlan: args.warfront.responderWarfrontPlan,
            } } : {}),
            status: wantedStatus,
            ...(args.battleId ? { battleId: args.battleId } : {}),
            resolvedAt: Date.now(),
        };
        await kv.set(key, next, { ex: CHALLENGE_RECORD_TTL_SECONDS });
        return { record: next, replay: false };
    }, { failClosed: true });
}

export async function cancelChallengeRecord(id: string, actor: string): Promise<AuthoritativeChallengeRecord | null> {
    if (!isChallengeId(id)) return null;
    const key = challengeRecordKey(id);
    return withKvLock(key, async () => {
        const record = await kv.get<AuthoritativeChallengeRecord>(key);
        if (!record) return null;
        const who = safeName(actor);
        if (who !== record.from && who !== record.to) return null;
        if (record.status === 'pending') {
            const next: AuthoritativeChallengeRecord = {
                ...record,
                status: 'cancelled',
                resolvedAt: Date.now(),
            };
            await kv.set(key, next, { ex: CHALLENGE_RECORD_TTL_SECONDS });
            return next;
        }
        return record;
    }, { failClosed: true });
}
