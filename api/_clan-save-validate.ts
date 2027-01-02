import { isDeepStrictEqual } from 'node:util';
import { isCleanText as isCleanClanText, sanitizeUserText, TEXT_LIMITS } from './_text-moderation.js';
import { cleanTreasuryItems } from './_treasury-donate.js';
import { safeName } from './_utils.js';
import { hallTierIndex } from '../shared/clan-hall-tier.js';

// Per-field validator for clan-* saves written via /api/save/clan-<slug>.
//
// Before this layer the writer only checked that the caller's
// `character.clan` matched the clan slug — meaning any rank-and-file
// member could rewrite the entire blob: kick everyone, promote themselves
// to Founder via roleOverrides, fabricate `activeWar: { ourScore: 99999,
// endsAt: past }` and immediately mint legendary war crates.
//
// This module audit-validates per field. Suppressed mutations fall back
// to the existing value — we don't reject the whole write (would break
// legitimate concurrent edits) but log what was suppressed.

// Loose shape so we don't depend on the client's union of nested types.
type ClanBlob = {
    name?: string;
    village?: string;
    founderName?: string;
    image?: string;
    createdAt?: number;
    serverCreatedAt?: number;
    memberJoinedAt?: Record<string, number>;
    level?: number;
    xp?: number;
    members?: Array<Record<string, unknown>>;
    treasury?: Record<string, unknown>;
    upgrades?: Record<string, number>;
    warHistory?: Array<Record<string, unknown>>;
    activeWar?: Record<string, unknown>;
    roleOverrides?: Record<string, string>;
    joinRequests?: Array<Record<string, unknown>>;
    notices?: Array<Record<string, unknown>>;
    [k: string]: unknown;
};

type ClanContext = {
    callerName: string;          // lowercase, or '' for admin
    isAdmin: boolean;
    /** The caller's STORED character — the server-clamped source of their own roster row's numbers. */
    callerCharacter?: Record<string, unknown> | null;
};

// Roster numbers clan missions are paid from (api/clan/_mission-catalog.ts).
// A player may only refresh their OWN row, and only from their server-clamped
// character counters; every other row keeps its stored numbers.
const MEMBER_COUNTER_FIELDS = [
    ['battleContrib', 'clanBattleContrib'],
    ['eventContrib', 'clanEventContrib'],
    ['missionContrib', 'clanMissionContrib'],
] as const;

/** Show the member the credits committed after membership offsets and raid awards. */
export function clanSyncReceipt(committed: unknown, owner: string | null) {
    const members = (committed as ClanBlob | null)?.members;
    const row = owner && Array.isArray(members)
        ? members.find(member => safeName(String(member?.name ?? '')) === owner) : null;
    if (!row || typeof row.month !== 'string'
        || !MEMBER_COUNTER_FIELDS.every(([key]) => Number.isSafeInteger(row[key]) && Number(row[key]) >= 0)) {
        return { ok: true };
    }
    return { ok: true, memberCounts: {
        name: owner, month: row.month, battleContrib: row.battleContrib,
        eventContrib: row.eventContrib, missionContrib: row.missionContrib,
    } };
}

function pinMemberCounters(
    incomingMembers: Record<string, unknown>[],
    prevByName: Map<string, unknown>,
    callerName: string,
    callerCharacter: Record<string, unknown> | null | undefined,
): Record<string, unknown>[] {
    const month = new Date().toISOString().slice(0, 7);
    return incomingMembers.map((raw) => {
        if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return raw;
        const member: Record<string, unknown> = { ...raw };
        const key = lower(member.name);
        const stored = prevByName.get(key) as Record<string, unknown> | undefined;
        const storedSameMonth = !!stored && stored.month === month;
        // Roster rows carry display names; the authenticated caller is a slug.
        const own = !!key && safeName(String(member.name ?? '')) === callerName && !!callerCharacter;
        const has = (row: Record<string, unknown> | undefined, field: string) => !!row && Object.prototype.hasOwnProperty.call(row, field);
        for (const [rowField, charField] of MEMBER_COUNTER_FIELDS) {
            // Only rows that carry a counter are rewritten; a row without one
            // stays without one (clan missions read a missing counter as 0).
            if (!has(member, rowField) && !has(stored, rowField)) continue;
            if (own) {
                // Server writers (Anbu raids) credit the row directly, so keep
                // the larger of this month's stored value and the character's.
                const storedValue = storedSameMonth ? Math.max(0, Number(stored![rowField]) || 0) : 0;
                const charValue = callerCharacter!.clanContribMonth === month ? Math.max(0, Number(callerCharacter![charField]) || 0) : 0;
                member[rowField] = Math.max(storedValue, charValue);
            } else {
                member[rowField] = has(stored, rowField) ? Math.max(0, Number(stored![rowField]) || 0) : 0;
            }
        }
        if (own) {
            if (has(member, 'level') || has(stored, 'level')) member.level = Math.max(0, Number(callerCharacter!.level) || 0);
            if (has(member, 'month') || has(stored, 'month')) member.month = month;
        } else {
            if (has(stored, 'level')) member.level = stored!.level;
            else delete member.level;
            // A row someone else adds carries no month: only the member's own
            // write stamps it (applyOwnContribBase reads it as "refreshed").
            if (has(stored, 'month')) member.month = stored!.month;
            else delete member.month;
        }
        return member;
    });
}

function isUnsafeKey(key: string): boolean {
    return key === '__proto__' || key === 'constructor' || key === 'prototype';
}

/** Memberships stamped before this instant predate the counter offsets below. */
const CONTRIB_BASE_CUTOVER = Date.parse('2026-12-02T00:00:00.000Z');
type ContribBaseEntry = { since: number; month: string; battle: number; event: number; mission: number };
const BASE_FIELD: Record<typeof MEMBER_COUNTER_FIELDS[number][0], keyof Pick<ContribBaseEntry, 'battle' | 'event' | 'mission'>> = {
    battleContrib: 'battle', eventContrib: 'event', missionContrib: 'mission',
};

/**
 * The character's monthly counters belong to the PLAYER, not to a clan, so
 * copying them straight onto a roster row let one busy month be counted by
 * every clan the player passed through: join clan B, B claims the counter
 * mission, move on to C. The roster row now counts only what the player did
 * since this membership began.
 *
 * `memberContribBase[slug]` holds the character counters already accounted
 * for, tied to the server-stamped join time (`since`). The first time a member
 * writes their own row in a membership, the offset is whatever the character
 * has that the stored row does not, so a row already on the roster keeps its
 * value and a newcomer starts at 0. A rejoin gets a new join stamp, so it is a
 * new membership. A new month resets both sides to 0. Server-owned: the client
 * blob's copy is discarded with the other journals above.
 */
function applyOwnContribBase(next: ClanBlob, prev: ClanBlob, ctx: ClanContext): void {
    const members = Array.isArray(next.members) ? next.members : [];
    const joined = (next.memberJoinedAt ?? {}) as Record<string, number>;
    const prior = (prev.memberContribBase && typeof prev.memberContribBase === 'object' && !Array.isArray(prev.memberContribBase)
        ? prev.memberContribBase : {}) as Record<string, ContribBaseEntry>;
    // Only current members keep an entry, so the map stays roster-sized.
    // safeName keeps underscores, so a slug can spell `__proto__`: such keys are
    // skipped, and the map is built as a Map so no player-named key is written
    // onto a plain object.
    const base = new Map<string, ContribBaseEntry>();
    for (const member of members) {
        const slug = safeName(String(member?.name ?? ''));
        if (!slug || isUnsafeKey(slug) || !Object.prototype.hasOwnProperty.call(prior, slug)) continue;
        const entry = prior[slug];
        if (entry && typeof entry === 'object') base.set(slug, entry);
    }

    const character = ctx.callerCharacter;
    const ownIndex = ctx.callerName && character
        ? members.findIndex((member) => member && typeof member === 'object' && safeName(String(member.name ?? '')) === ctx.callerName)
        : -1;
    if (ownIndex >= 0 && character && !isUnsafeKey(ctx.callerName)) {
        // A copy: `next.members` can still be the stored array itself.
        const own: Record<string, unknown> = { ...members[ownIndex] };
        next.members = members.map((member, index) => index === ownIndex ? own : member);
        const month = new Date().toISOString().slice(0, 7);
        const since = Number(joined[ctx.callerName]) || 0;
        const prevRow = (Array.isArray(prev.members) ? prev.members : [])
            .find((member) => safeName(String(member?.name ?? '')) === ctx.callerName) as Record<string, unknown> | undefined;
        const storedSameMonth = !!prevRow && prevRow.month === month;
        const charSameMonth = character.clanContribMonth === month;
        let entry = base.get(ctx.callerName);
        if (!entry || entry.since !== since) {
            // First own write in this membership. The month's counters already
            // belong to this clan when the member was here before the month began,
            // or when they refreshed their own row this month before offsets
            // existed. Otherwise the membership began this month and nothing
            // they did before it counts here.
            // "Refreshed this month" is read from the row's month stamp, which a
            // server writer (an Anbu raid credit) can also set, so it is trusted
            // only for memberships that began before offsets shipped.
            const monthStart = Date.parse(`${month}-01T00:00:00.000Z`);
            const owned = (since > 0 && since < monthStart) || (since < CONTRIB_BASE_CUTOVER && storedSameMonth);
            const before = (charField: string) => owned || !charSameMonth ? 0 : Math.max(0, Number(character[charField]) || 0);
            entry = {
                since, month,
                battle: before('clanBattleContrib'),
                event: before('clanEventContrib'),
                mission: before('clanMissionContrib'),
            };
        } else if (entry.month !== month) {
            // A continuing member in a new month: both sides restart at 0.
            entry = { since, month, battle: 0, event: 0, mission: 0 };
        }
        base.set(ctx.callerName, entry);
        for (const [rowField, charField] of MEMBER_COUNTER_FIELDS) {
            if (!Object.prototype.hasOwnProperty.call(own, rowField)) continue;
            const storedValue = storedSameMonth ? Math.max(0, Number(prevRow![rowField]) || 0) : 0;
            const charValue = charSameMonth ? Math.max(0, Number(character[charField]) || 0) : 0;
            own[rowField] = Math.max(storedValue, charValue - (Number(entry[BASE_FIELD[rowField]]) || 0));
        }
    }
    if (base.size) next.memberContribBase = Object.fromEntries(base);
    else delete next.memberContribBase;
}

// provisions = the clan mirror of Village Stores rations (ration-pack donations
// via /api/clan/treasury/donate; burned by the daily clan-war pass).
const TREASURY_KEYS = ['ryo', 'fateShards', 'boneCharms', 'auraStones', 'mythicSeals', 'warSupply', 'provisions'] as const;
// #17 — clan-treasury currencies move ONLY through server endpoints, never the
// save blob: the donatable currencies (ryo/fateShards/boneCharms/auraStones/
// mythicSeals) via /api/clan/treasury/donate, warSupply via
// /api/clan/territory/collect-supply, and leadership gifts via
// /api/clan/treasury/transfer. Each moves source and treasury atomically, so a
// blob delta in either direction is rejected below (admin bypasses): an increase
// is credit-without-debit, a decrease is a stale re-assert. Honor Seals use the
// /api/clan/seal-pool/donate endpoint.
// Auto-finalize stale clan wars. A war whose endsAt is more than 24h
// in the past is treated as abandoned on the next write — moved into
// warHistory as a draw and cleared from activeWar so the clan can
// declare a new one. Without this, an abandoned war leaves activeWar
// set forever, blocking new declarations.
const ACTIVE_WAR_GRACE_MS = 24 * 60 * 60 * 1000;
const MAX_MEMBERS = 50;
const MAX_NOTICES = 24;
const MAX_JOIN_REQUESTS = 30;
const MAX_WAR_HISTORY = 100;

// Roles that can mutate other-people fields (members, roleOverrides,
// activeWar, warHistory). Founder always counts.
const ADMIN_ROLES = new Set(['Founder', 'Leader', 'Officer']);

function num(v: unknown, fallback = 0): number {
    const n = Number(v);
    return Number.isFinite(n) ? n : fallback;
}
function lower(v: unknown): string {
    return String(v ?? '').trim().toLowerCase();
}

function callerRole(blob: ClanBlob | null, callerName: string): string {
    if (!blob || !callerName) return '';
    // callerName is a safeName() slug ([a-z0-9_-]); founderName + override keys
    // are stored DISPLAY names, so canonicalize them through safeName() before
    // comparing. A plain lower() left a multi-word founder (e.g. "Aka Ito" →
    // "aka ito" ≠ slug "akaito") unrecognized as their own clan's Founder.
    if (safeName(String(blob.founderName ?? '')) === callerName) return 'Founder';
    const overrides = (blob.roleOverrides ?? {}) as Record<string, string>;
    // roleOverrides may be keyed by display name OR slug — canonicalize both.
    for (const [k, v] of Object.entries(overrides)) {
        if (safeName(k) === callerName || lower(k) === callerName) {
            // Founder authority comes only from founderName above. An old or
            // forged override must never create a second founder.
            return v === 'Leader' || v === 'Officer' ? v : '';
        }
    }
    return ''; // ordinary member
}

// A hall refresh must use the roster under the clan lock. In particular, a
// founder reading before a kick must never replay that member on refresh.
// These request fields are consumed here and never become save fields.
const HALL_FIELDS = ['members', 'joinRequests', 'notices', 'roleOverrides', 'recruitment'] as const;
export function prepareClanEdit(
    stored: ClanBlob | null, request: ClanBlob, ctx: ClanContext,
): { update: ClanBlob; checked: boolean } | { error: string } {
    const sync = Object.hasOwn(request, '_syncMember');
    if (!sync && !Object.hasOwn(request, '_clanBase')) return { update: request, checked: false };
    if (!stored) return { error: 'This clan no longer exists.' };
    const update: ClanBlob = { name: stored.name, village: stored.village, founderName: stored.founderName };
    const members = Array.isArray(stored.members) ? stored.members : [];
    const changed = { error: 'The clan changed. Reopen the hall and review the latest entries.' };
    if (sync) {
        const row = request._syncMember as Record<string, unknown> | null;
        const owner = safeName(String(row?.name ?? ''));
        const self = members.find(m => safeName(String(m?.name ?? '')) === owner);
        if (!self || !owner || owner !== ctx.callerName || !ctx.callerCharacter
            || typeof row?.specialty !== 'string' || members.length > MAX_MEMBERS) return changed;
        // pinMemberCounters replaces the level, month and counters with the
        // caller's stored values. Preserve fields managed by other endpoints.
        update.members = members.map(m => m !== self ? m : {
            ...self, village: ctx.callerCharacter!.village, specialty: row.specialty,
            isFounder: safeName(String(stored.founderName ?? '')) === owner,
            level: 0, month: '', battleContrib: 0, eventContrib: 0, missionContrib: 0,
        });
    } else {
        const base = request._clanBase as Record<string, unknown> | null;
        if (!base || base.createdAt !== (stored.createdAt ?? null)) return changed;
        for (const field of HALL_FIELDS) {
            if (!Object.hasOwn(request, field)) continue;
            if (!isDeepStrictEqual(base[field], stored[field] ?? null)) return changed;
            update[field as string] = request[field];
        }
        if (request.roleOverrides && !isDeepStrictEqual(base.members, stored.members ?? null)) return changed;
        if (Array.isArray(request.members) && request.members.length > MAX_MEMBERS) return { error: 'The clan roster is full.' };
        if (Array.isArray(request.joinRequests) && request.joinRequests.length > MAX_JOIN_REQUESTS) return { error: 'The clan request list is full.' };
        if (Array.isArray(request.notices) && request.notices.length > MAX_NOTICES) return { error: 'The notice board is full.' };
    }
    return { update, checked: true };
}

/**
 * Audit-validate an incoming clan-save write against the existing blob.
 * Returns the merged next-state and any suppressed-field reasons.
 */
export function validateClanSaveWrite(
    existing: ClanBlob | null,
    incoming: ClanBlob,
    ctx: ClanContext,
): { next: ClanBlob; suppressed: string[]; blocked: boolean } {
    const suppressed: string[] = [];
    const prev: ClanBlob = existing ?? {};
    const next: ClanBlob = { ...prev, ...incoming };
    // Each guarded block below only runs when its field arrives with the
    // expected shape, so `treasury: null` (or `members: "x"`) used to skip
    // the guard and overwrite the stored value — a null treasury wiped the
    // clan's pool. A wrongly-typed field keeps its stored value instead.
    for (const [field, isArray] of [['members', true], ['warHistory', true], ['treasury', false], ['joinRequests', true], ['notices', true]] as const) {
        if (!Object.prototype.hasOwnProperty.call(incoming, field)) continue;
        const value = incoming[field];
        const shaped = isArray ? Array.isArray(value) : !!value && typeof value === 'object' && !Array.isArray(value);
        if (shaped) continue;
        const nextRecord = next as Record<string, unknown>;
        if (prev[field] !== undefined) nextRecord[field] = prev[field];
        else delete nextRecord[field];
        suppressed.push(`${field}: wrong type`);
    }
    // Server-owned journals: recovery trusts these as proof that the XP grant
    // or treasury debit was co-written. A client clan save cannot forge, clear,
    // or replace that evidence, including on the first write.
    // clanBossRewardReceipts is the weekly Clan Boss settlement's pay-once ledger.
    // memberContribBase is the per-member counter offset applyOwnContribBase keeps.
    for (const field of ['pvpWarXpReceipts', 'settlementReceipts', 'clanMissionSettlements', 'clanExchangeSettlements', 'clanBossRewardReceipts','campaignHistory','campaignPrestige','program','memberContribBase','clanObjectiveSettlements','trophies','clanBlade','clanBlade2','clanJutsu','beastSeal','clanSpirits','coastBanner','coastBannerAt']) {
        if (prev[field] !== undefined) next[field] = prev[field];
        else delete next[field];
    }
    // The earned hall tier (docs/clan-objectives-plan.md, ruling D1) is server-owned:
    // only a Claim New Ground win raises it. A clan without one is stamped with its
    // level's tier on its first write, which grandfathers clans made before it.
    // Only a real number counts: `Number(null)`, `Number(true)` and `Number('3')`
    // would otherwise pass as tiers. A brand-new clan (no prev) starts at the Camp.
    const storedTier = prev.hallTier;
    if (ctx.isAdmin && typeof incoming.hallTier === 'number' && Number.isInteger(incoming.hallTier)) next.hallTier = Math.max(0, Math.min(4, incoming.hallTier));
    else next.hallTier = typeof storedTier === 'number' && Number.isInteger(storedTier) ? storedTier : hallTierIndex(prev.level ?? 1);

    const role = callerRole(prev, ctx.callerName);

    // ── Bootstrap (first clan write) ─────────────────────────────────
    // `existing === null` means this is the very first write of the clan
    // record. The save handler only reaches the validator with a null
    // existing after it has already verified (its `allowCreate` gate) that
    // the caller is the declared founder of a not-yet-existing clan, so we
    // trust the creator to seed the clan's identity + their own membership
    // here. Without this, the founder/roster fields below get stripped
    // against the empty `prev`, producing an ownerless clan that breaks
    // founder-only delete + seal-pool distribution auth. Treasury / activeWar
    // / warHistory are deliberately NOT relaxed (a fresh clan has none, and
    // relaxing them would let a creator mint a war crate on the first write).
    const bootstrapping = !existing && !prev.founderName && !prev.name;
    const callerClaimsFounder = safeName(String(incoming.founderName ?? '')) === ctx.callerName;
    const bootstrapFounder = bootstrapping && (ctx.isAdmin || callerClaimsFounder);

    const callerIsFounder = ctx.isAdmin || role === 'Founder' || bootstrapFounder;
    const callerIsAdminRole = ctx.isAdmin || ADMIN_ROLES.has(role);
    // Roster/social fields — also writable by the founder creating the clan.
    const callerCanManageRoster = callerIsAdminRole || bootstrapFounder;

    // ── founderName ─────────────────────────────────────────────────
    // Never change unless admin (or the founder claiming a brand-new clan).
    // Hard-pin to the existing value otherwise.
    if (lower(incoming.founderName) !== lower(prev.founderName)) {
        if (!ctx.isAdmin && !bootstrapFounder) {
            next.founderName = prev.founderName;
            suppressed.push('founderName change (admin only)');
        }
    }

    // ── name / createdAt / village ──────────────────────────────────
    // Treat as immutable post-creation.
    if (prev.name && lower(incoming.name) !== lower(prev.name)) {
        if (!ctx.isAdmin) { next.name = prev.name; suppressed.push('name change (admin only)'); }
    }
    // On clan creation (no prev.name), gate the incoming name through the
    // strict moderation check. We reject rather than asterisk-mask because
    // the clan slug is derived from the name and slug routing keys can't
    // include `*`. Existing clans (prev.name present) are immutable above.
    if (!prev.name && incoming.name && !ctx.isAdmin) {
        if (!isCleanClanText(String(incoming.name))) {
            // Strip the name from the incoming blob — the save endpoint's
            // upstream check rejects clan saves without a usable name.
            delete next.name;
            suppressed.push('clan name failed content moderation');
        }
    }
    if (prev.createdAt && incoming.createdAt && Number(incoming.createdAt) !== Number(prev.createdAt)) {
        if (!ctx.isAdmin) { next.createdAt = prev.createdAt; suppressed.push('createdAt change (admin only)'); }
    }
    if (prev.village && lower(incoming.village) !== lower(prev.village)) {
        if (!ctx.isAdmin) { next.village = prev.village; suppressed.push('village change (admin only)'); }
    }

    // ── doctrine ─────────────────────────────────────────────────────
    // The clan's identity perk, chosen at creation. Only the founder (or admin)
    // may change it afterward, and only to a known value — otherwise pin to the
    // previous doctrine so a tampered member write can't swap perks or inject junk.
    if (incoming.doctrine !== undefined) {
        const KNOWN_DOCTRINES = new Set(['none', 'warmonger', 'merchant', 'scholars', 'medics']);
        const inDoc = String(incoming.doctrine);
        const changed = lower(inDoc) !== lower(prev.doctrine);
        if (changed && !callerIsFounder && prev.doctrine !== undefined) {
            next.doctrine = prev.doctrine;
            suppressed.push('doctrine change (founder only)');
        } else if (!KNOWN_DOCTRINES.has(inDoc)) {
            next.doctrine = prev.doctrine ?? 'none';
            suppressed.push('unknown doctrine value rejected');
        }
    }

    // ── recruitment pitch ────────────────────────────────────────────
    // Leader-written blurb shown to clan-seekers in the browse. Leadership-only;
    // length-capped (300) + content-moderated; otherwise pinned to the previous
    // value so a rank-and-file member can't rewrite the clan's pitch or post junk.
    if (incoming.recruitment !== undefined) {
        const inText = String(incoming.recruitment).slice(0, 300);
        const changed = inText !== String(prev.recruitment ?? '');
        if (changed && !callerIsAdminRole) {
            next.recruitment = prev.recruitment;
            suppressed.push('recruitment change (leadership only)');
        } else if (changed && !ctx.isAdmin && inText && !isCleanClanText(inText)) {
            next.recruitment = prev.recruitment ?? '';
            suppressed.push('recruitment failed content moderation');
        } else {
            next.recruitment = inText;
        }
    }

    // ── members ─────────────────────────────────────────────────────
    // A regular member can only add/remove themselves. Admin-role
    // members can add/remove anyone (legitimate kicks + accept-joins).
    if (Array.isArray(incoming.members)) {
        const prevMembers = Array.isArray(prev.members) ? prev.members : [];
        const prevByName = new Map(prevMembers.map((m) => [lower((m as Record<string, unknown>).name), m]));
        const incomingMembers = incoming.members.slice(0, MAX_MEMBERS);
        const incomingByName = new Map(incomingMembers.map((m) => [lower((m as Record<string, unknown>).name), m]));

        const added: string[] = [];
        const removed: string[] = [];
        for (const n of incomingByName.keys()) if (n && !prevByName.has(n)) added.push(n);
        for (const n of prevByName.keys()) if (n && !incomingByName.has(n)) removed.push(n);

        if (!callerCanManageRoster) {
            // Only self-membership changes are allowed.
            const illegalAdds = added.filter((n) => n !== ctx.callerName);
            const illegalRemoves = removed.filter((n) => n !== ctx.callerName);
            if (illegalAdds.length > 0 || illegalRemoves.length > 0) {
                // Revert the whole members array to its prior state — too
                // risky to partially apply (could create dupes or holes).
                next.members = prevMembers;
                if (illegalAdds.length > 0) suppressed.push(`members illegal add: ${illegalAdds.join(',')}`);
                if (illegalRemoves.length > 0) suppressed.push(`members illegal remove: ${illegalRemoves.join(',')}`);
            } else {
                next.members = pinMemberCounters(incomingMembers, prevByName, ctx.callerName, ctx.callerCharacter);
            }
        } else {
            // An authenticated admin edits rosters by hand (corrections); only
            // player writes are held to the server counters.
            next.members = ctx.isAdmin ? incomingMembers : pinMemberCounters(incomingMembers, prevByName, ctx.callerName, ctx.callerCharacter);
        }
    } else if (Object.prototype.hasOwnProperty.call(incoming, 'members')) {
        next.members = prev.members;
        suppressed.push('invalid members roster');
    }

    // Eligibility dates belong to the server. Keep the original display date
    // for compatibility, but a newly created clan cannot backdate its war age.
    // Pre-cutover rosters are grandfathered from the existing stored clan date;
    // every genuinely new membership is stamped now, including a rejoin.
    const now = Date.now();
    const validDate = (raw: unknown): number | undefined => {
        const date = Number(raw);
        return Number.isSafeInteger(date) && date > 0 && date <= now ? date : undefined;
    };
    const establishedAt = validDate(prev.serverCreatedAt)
        ?? (existing ? validDate(prev.createdAt) ?? now - 7 * 86_400_000 : now);
    next.serverCreatedAt = establishedAt;
    const previousMembers = new Set((Array.isArray(prev.members) ? prev.members : [])
        .map(member => safeName(String(member?.name ?? ''))).filter(Boolean));
    const priorJoined = prev.memberJoinedAt && typeof prev.memberJoinedAt === 'object' ? prev.memberJoinedAt : {};
    next.memberJoinedAt = Object.fromEntries((Array.isArray(next.members) ? next.members : []).flatMap(member => {
        const slug = safeName(String(member?.name ?? ''));
        if (!slug) return [];
        const joinedAt = previousMembers.has(slug) ? validDate(priorJoined[slug]) ?? establishedAt : now;
        return [[slug, joinedAt]];
    }));
    applyOwnContribBase(next, prev, ctx);

    // ── roleOverrides ───────────────────────────────────────────────
    // Only Founder (or admin) can appoint or change roles. A non-Founder
    // may clear their own appointment, but cannot add or promote it. Inspect
    // null/scalar payloads too: the initial spread must not let them erase
    // everyone else's appointments by skipping this guard.
    if (Object.prototype.hasOwnProperty.call(incoming, 'roleOverrides')) {
        const prevOverrides = (prev.roleOverrides ?? {}) as Record<string, string>;
        const incomingOverrides = incoming.roleOverrides as Record<string, string>;
        if (callerIsFounder) {
            next.roleOverrides = incomingOverrides;
        } else {
            const merged: Record<string, string> = { ...prevOverrides };
            if (incomingOverrides && typeof incomingOverrides === 'object' && !Array.isArray(incomingOverrides)) {
                for (const k of Object.keys(prevOverrides)) {
                    if (safeName(k) === ctx.callerName && incomingOverrides[k] == null) delete merged[k];
                }
                const changedKeys = Object.keys(incomingOverrides).filter((k) =>
                    incomingOverrides[k] !== prevOverrides[k]
                    && !(safeName(k) === ctx.callerName && incomingOverrides[k] == null),
                );
                const removedKeys = Object.keys(prevOverrides).filter((k) => !(k in incomingOverrides) && safeName(k) !== ctx.callerName);
                if (changedKeys.length > 0) suppressed.push(`roleOverrides change for [${changedKeys.join(',')}] (Founder only)`);
                if (removedKeys.length > 0) suppressed.push(`roleOverrides remove [${removedKeys.join(',')}] (Founder only)`);
            } else {
                suppressed.push('roleOverrides replacement (Founder only)');
            }
            next.roleOverrides = merged;
        }
    }

    // ── activeWar + warHistory: SERVER-OWNED ────────────────────────
    // The legacy point war on the clan row. Wars are declared, fought and
    // settled through /api/clan/war/* on the `clan-war:*` records, and war
    // crates are claimed against those records too, so nothing on the server
    // reads these two fields for a reward. Leadership could still raise the
    // scores by up to 100 a write and append a history entry of its own
    // making, so a non-admin blob may no longer change either one: stored
    // always wins (the client re-sends what it read on every clan write). The
    // only server change to them is the stale-war finalize at the end of this
    // function. Admin bypasses.
    for (const field of ['activeWar', 'warHistory'] as const) {
        if (ctx.isAdmin) {
            if (field === 'activeWar' && incoming.activeWar === null) delete next.activeWar;
            if (field === 'warHistory' && Array.isArray(incoming.warHistory)) next.warHistory = incoming.warHistory.slice(0, MAX_WAR_HISTORY);
            continue;
        }
        if (incoming[field] !== undefined && JSON.stringify(incoming[field]) !== JSON.stringify(prev[field] ?? null)) {
            // A re-sent empty history on a clan that has none is no edit.
            const emptyEcho = field === 'warHistory' && Array.isArray(incoming.warHistory) && incoming.warHistory.length === 0 && !prev.warHistory;
            if (!emptyEcho) suppressed.push(`${field} change via save blob blocked (server-owned; clan wars run on /api/clan/war)`);
        }
        if (prev[field] !== undefined) (next as Record<string, unknown>)[field] = prev[field];
        else delete next[field];
    }

    // ── treasury: SERVER-OWNED ──────────────────────────────────────
    // Every treasury movement has its own server endpoint: donations
    // (/api/clan/treasury/donate), leadership gifts of currency AND items
    // (/api/clan/treasury/transfer), upgrades (/api/clan/upgrade/purchase),
    // War Supply (/api/clan/territory/collect-supply), Coast contests
    // (api/coast), and the daily clan-war rations pass.
    // The save blob only ever RE-ASSERTS a treasury the client read, and the
    // Clan Hall saves from a copy loaded when the hall opened, which can be
    // minutes old. So the blob may not move the treasury in EITHER direction. A
    // stale LOWER figure used to be accepted from leadership roles (the retired
    // blob-withdrawal path) and, for items, from any member, which erased
    // donations made after that copy was loaded. Stored always wins; admin
    // bypasses. Same rule as the village treasury (api/_village-state-validate.ts).
    if (incoming.treasury && typeof incoming.treasury === 'object') {
        const prevTreasury = (prev.treasury ?? {}) as Record<string, unknown>;
        const inTreasury = incoming.treasury as Record<string, unknown>;
        const outTreasury: Record<string, unknown> = { ...prevTreasury };
        for (const key of TREASURY_KEYS) {
            const before = num(prevTreasury[key], 0);
            const after = num(inTreasury[key], before);
            if (ctx.isAdmin) {
                outTreasury[key] = Math.max(0, after);
            } else {
                outTreasury[key] = before;
                if (after > before) suppressed.push(`clan treasury.${key} increase via save blob blocked — use the server endpoint`);
                else if (after < before) suppressed.push(`clan treasury.${key} decrease via save blob blocked — use the server endpoint`);
            }
        }
        // items: additions come from the atomic donate endpoint (which verifies
        // the donor owned the item) and removals from the transfer endpoint, so a
        // non-admin blob may only re-assert them. A rising count or a brand-new
        // itemId is a mint (audit item #16); a falling or missing one is a stale
        // list that would delete another member's donation.
        const prevRawItems = Array.isArray(prevTreasury.items) ? prevTreasury.items : [];
        if (Array.isArray(inTreasury.items) && ctx.isAdmin) {
            outTreasury.items = cleanTreasuryItems(inTreasury.items).slice(0, 200);
        } else {
            outTreasury.items = prevRawItems.slice(0, 200);
            if (Array.isArray(inTreasury.items)) {
                const prevStacks = cleanTreasuryItems(prevRawItems);
                const incomingStacks = cleanTreasuryItems(inTreasury.items);
                const prevCounts = new Map(prevStacks.map((s) => [s.itemId, s.count]));
                const incomingCounts = new Map(incomingStacks.map((s) => [s.itemId, s.count]));
                const minted = incomingStacks.filter((s) => s.count > (prevCounts.get(s.itemId) ?? 0));
                const dropped = prevStacks.filter((s) => s.count > (incomingCounts.get(s.itemId) ?? 0));
                if (minted.length > 0) suppressed.push(`clan treasury.items net-new [${minted.map((s) => s.itemId).join(',')}] blocked — donate via /api/clan/treasury/donate`);
                if (dropped.length > 0) suppressed.push(`clan treasury.items removal [${dropped.map((s) => s.itemId).join(',')}] blocked — send via /api/clan/treasury/transfer`);
            }
        }
        next.treasury = outTreasury;
    }

    // ── upgrades ────────────────────────────────────────────────────
    // Purchases debit the treasury and increment buildings under this same
    // clan lock in clan/upgrade/purchase. Generic saves may only echo that
    // committed state: forged levels and stale snapshots must both preserve
    // it. A new clan has no purchased levels; readers already default to 0.
    if (!ctx.isAdmin) {
        if (Object.prototype.hasOwnProperty.call(incoming, 'upgrades')
            && JSON.stringify(incoming.upgrades) !== JSON.stringify(prev.upgrades)) {
            suppressed.push('clan upgrades change via save blob blocked — purchase through the server endpoint');
        }
        if (prev.upgrades !== undefined) next.upgrades = prev.upgrades;
        else delete next.upgrades;
    }

    // ── xp / level ──────────────────────────────────────────────────
    // Clan XP + level are CREDITED ONLY by server endpoints (clan mission
    // claim, war settle, weekly clan boss, and treasury donation), which
    // persist them directly under the clan lock. The client re-reads and
    // re-asserts them at a zero delta — so ANY change via the save blob is a
    // forge attempt (a crafted client could otherwise jump straight to
    // level 100 to unlock the Citadel-tier Clan Exchange shelves, or grind
    // levels without the member-scaled server faucets). Pin to prev; admin
    // bypasses (the { ...prev, ...incoming } spread above already applied the
    // admin's incoming value). Same shape as the #17 treasury lockdown.
    if (incoming.xp !== undefined && !ctx.isAdmin) {
        const beforeXp = Math.max(0, num(prev.xp, 0));
        if (num(incoming.xp, beforeXp) !== beforeXp) {
            next.xp = beforeXp;
            suppressed.push('clan xp change via save blob blocked — credited by server endpoints only');
        }
    }
    if (incoming.level !== undefined && !ctx.isAdmin) {
        const beforeLevel = Math.max(1, num(prev.level, 1));
        if (num(incoming.level, beforeLevel) !== beforeLevel) {
            next.level = beforeLevel;
            suppressed.push('clan level change via save blob blocked — credited by server endpoints only');
        }
    }

    // ── joinRequests ────────────────────────────────────────────────
    // Anyone can add a request for themselves. Removing requests is
    // admin-role only (accept/deny flow). Names are canonicalized through
    // safeName() — the same form as ctx.callerName — so a multi-word player
    // (e.g. "Aka Ito" → "akaito") is recognized as adding their OWN request
    // instead of being mistaken for someone else's (which would suppress the
    // self-add and silently drop the join request).
    if (Array.isArray(incoming.joinRequests)) {
        const prevReqs = Array.isArray(prev.joinRequests) ? prev.joinRequests : [];
        const prevNames = new Set(prevReqs.map((r) => safeName(String((r as Record<string, unknown>).name ?? ''))));
        const incomingReqs = incoming.joinRequests.slice(0, MAX_JOIN_REQUESTS);
        const incomingNames = new Set(incomingReqs.map((r) => safeName(String((r as Record<string, unknown>).name ?? ''))));
        const added = [...incomingNames].filter((n) => n && !prevNames.has(n));
        const removed = [...prevNames].filter((n) => n && !incomingNames.has(n));
        const badAdds = ctx.isAdmin ? [] : added.filter((n) => n !== ctx.callerName);
        const badRemoves = (callerIsAdminRole) ? [] : removed.filter((n) => n !== ctx.callerName);
        if (badAdds.length > 0 || badRemoves.length > 0) {
            next.joinRequests = prevReqs;
            if (badAdds.length > 0) suppressed.push(`joinRequest illegal add: ${badAdds.join(',')}`);
            if (badRemoves.length > 0) suppressed.push(`joinRequest illegal remove: ${badRemoves.join(',')}`);
        } else {
            next.joinRequests = incomingReqs;
        }
    }

    // ── notices (clan notice board) ─────────────────────────────────
    // Adds: author must match caller (or admin); admin-role can add for
    // anyone. Removes: admin-role only.
    if (Array.isArray(incoming.notices)) {
        const prevNotices = Array.isArray(prev.notices) ? prev.notices : [];
        const prevIds = new Set(prevNotices.map((n) => String((n as Record<string, unknown>).id ?? '')).filter(Boolean));
        const incomingNotices = incoming.notices.slice(0, MAX_NOTICES);
        const incomingIds = new Set(incomingNotices.map((n) => String((n as Record<string, unknown>).id ?? '')).filter(Boolean));
        const removed = [...prevIds].filter((id) => !incomingIds.has(id));
        if (removed.length > 0 && !callerIsAdminRole) {
            next.notices = prevNotices;
            suppressed.push(`clan notices remove ${removed.length} (admin role only)`);
        } else {
            const cleaned: typeof incomingNotices = [];
            for (const raw of incomingNotices) {
                const post = (raw ?? {}) as Record<string, unknown>;
                const id = String(post.id ?? '');
                if (ctx.isAdmin) { cleaned.push(post); continue; }
                if (id && prevIds.has(id)) {
                    // Existing IDs are references, not authority to replace a
                    // post. The board lets leadership or the stored author
                    // change pin state; submitted authorship grants nothing.
                    const stored = prevNotices.find(n => String((n as Record<string, unknown>).id ?? '') === id) as Record<string, unknown>;
                    const callerIsAuthor = !!ctx.callerName && safeName(String(stored.author ?? '')) === ctx.callerName;
                    cleaned.push((callerIsAdminRole || callerIsAuthor) && typeof post.pinned === 'boolean'
                        ? { ...stored, pinned: post.pinned } : stored);
                    continue;
                }
                // A new post needs its author to be the caller. An EMPTY author
                // used to skip this check, so any writer could post anonymously.
                if (!ctx.callerName || safeName(String(post.author ?? '')) !== ctx.callerName) {
                    suppressed.push(`clan notice rejected (author "${lower(post.author)}" ≠ caller)`);
                    continue;
                }
                // Moderate and cap the text the way village orders are
                // (api/_village-state-validate.ts); clan notices had neither.
                const moderated: Record<string, unknown> = { ...post };
                if (typeof moderated.title === 'string') moderated.title = sanitizeUserText(moderated.title, TEXT_LIMITS.noticeTitle);
                if (typeof moderated.body === 'string') moderated.body = sanitizeUserText(moderated.body, TEXT_LIMITS.noticeBody);
                if (!String(moderated.title ?? '').trim() && !String(moderated.body ?? '').trim()) {
                    suppressed.push('clan notice rejected (empty after moderation)');
                    continue;
                }
                cleaned.push(moderated as typeof post);
            }
            next.notices = cleaned;
        }
    }

    // A stale war can finish on a successful edit. Keep that diagnostic
    // separate from refused fields when acknowledging the write.
    const blocked = suppressed.length > 0;
    // ── Lazy-finalize stale activeWar ───────────────────────────────
    // Independent of the write: if the resulting blob has an activeWar
    // whose endsAt is > ACTIVE_WAR_GRACE_MS in the past, move it into
    // warHistory as a draw and clear activeWar. Idempotent — once
    // moved, the next write sees no activeWar to expire.
    const finalWar = next.activeWar as Record<string, unknown> | undefined;
    if (finalWar && typeof finalWar === 'object') {
        const endsAt = num(finalWar.endsAt, 0);
        const now = Date.now();
        if (endsAt > 0 && now - endsAt > ACTIVE_WAR_GRACE_MS) {
            const ourScore = num(finalWar.ourScore, 0);
            const enemyScore = num(finalWar.enemyScore, 0);
            const result: 'Won' | 'Lost' | 'Draw' =
                ourScore > enemyScore ? 'Won' :
                ourScore < enemyScore ? 'Lost' :
                'Draw';
            const archived = {
                opponent: String(finalWar.opponentClan ?? 'Unknown'),
                result,
                finalScore: `${ourScore} - ${enemyScore}`,
                topAttacker: '',
                topDefender: '',
                mvpClan: '',
                reward: 'Auto-finalized (no activity)',
                date: new Date().toISOString().slice(0, 10),
                endedAt: now,
            };
            const prevHistory = Array.isArray(next.warHistory) ? next.warHistory : [];
            next.warHistory = [archived, ...prevHistory].slice(0, MAX_WAR_HISTORY);
            delete next.activeWar;
            suppressed.push('activeWar auto-finalized (stale: endsAt > 24h past)');
        }
    }

    return { next, suppressed, blocked };
}
