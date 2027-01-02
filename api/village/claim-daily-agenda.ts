import { safeLogValue } from '../_safe-log.js';
import type { VercelRequest, VercelResponse } from '../_vercel.js';
import { kv } from '../_storage.js';
import { readKvProjection } from '../_storage-projection.js';
import { currencyLedgerAtomicDisabled } from '../save/_commit-player-save.js';
import { TRANSFER_VILLAGES } from '../../shared/village-transfer.js';
import { cors, safeName } from '../_utils.js';
import { authedPlayerOrAdmin } from '../_auth.js';
import { enforceRateLimitKv } from '../_ratelimit.js';
import { withKvLock } from '../_lock.js';
import { invalidateProcCache } from '../_proc-cache.js';
import { agendaRallies, rallyDoneToday, seededVillageAgenda, verifyAgendaCompletion } from '../_village-agenda.js';
import { mutatePlayerSave } from '../save/_mutate-player-save.js';
import { retryOnSaveVersionConflict } from '../save/_projected-write.js';
import { MERIT_DAILY_AGENDA, meritNum } from './_village-merit.js';
import { CONTRIBUTION_POINTS, withContributionPoints } from './_contribution-points.js';
import { heldSectorsForVillage } from '../_war-held-sectors.js';
import { assessVillageTax } from '../_war-tax-apply.js';
import { villageTaxEcho } from './_village-tax-echo.js';
import { recordEconomyTxn } from '../_economy.js';
import { readSaveMembership } from '../_save-membership.js';

/*
 * /api/village/claim-daily-agenda  — POST only
 *
 * Server-authoritative VILLAGE-TREASURY half of the daily-agenda reward. The old
 * flow credited the shared village treasury (+15 honorSeals / +1500 ryo / +2
 * boneCharms) via the save blob, which the village-state validator could only
 * cap, not verify — a crafted client could credit arbitrary amounts or claim
 * repeatedly (#17 credit-without-debit on the shared pool).
 *
 * This endpoint credits the FIXED treasury amounts under the village-state lock,
 * at most once per player per UTC day. The claim receipt is committed in the
 * same village-state write as the credit, so an interrupted request can retry
 * without burning the reward or applying it twice.
 *
 * It ALSO credits the player's own fixed PERSONAL reward (audit #7 / Stage 3
 * Phase 2): +750 ryo, +1 boneCharm, +8 honorSeals (Vanguard only). That credit
 * commits through mutatePlayerSave (lock:save:<name>, the same lock the autosave
 * takes, and an exact compare-and-set) with its OWN in-save day receipt
 * committed with the reward — exactly-once, failClosed → 503/retry, and the
 * idle recovery earned since the last save settled rather than discarded — so
 * the player save can no longer be raced and a crafted client
 * can no longer repeat the personal reward. On transactional storage the
 * village receipt, treasury, ledger and save commit in the same write.
 * Task COMPLETION is re-verified server-side: the current agenda pool only
 * contains "control" (sectors held, from world:territory:*, written solely by
 * server endpoints). Client-incremented daily counters are excluded from the
 * rewardable pool until server-side ledgers exist for them.
 *
 * Body: { playerName, village }. Caller MUST be the player (or admin) and a
 * member of `village`. Rate-limited 30/min per actor.
 */

const VILLAGE_STATE_PREFIX = 'game:village-state:';
const AGENDA_TREASURY = { honorSeals: 15, ryo: 1500, boneCharms: 2 } as const;
// Vanguard village tithe (owner ruling 2026-08-17). Village upgrades are shared
// infrastructure funded from this pool, and the Vanguard's whole purpose is to
// be the best at PvP FOR THEIR VILLAGE — but the base agenda credit is
// profession-agnostic, so a Vanguard capping 150 Honor Seals a day funded their
// village exactly as much as someone who never fights. This is the seam that
// makes the role's contribution real: a Vanguard's daily claim pays the
// treasury 50 seals instead of 15.
//
// It lives HERE rather than at the PvP grant on purpose. This path already
// takes the village-state lock, already writes the treasury, and is already
// receipt-guarded one-claim-per-player-per-UTC-day — so the tithe inherits all
// of that. Splitting the seal grant inside api/pvp/claim-rewards.ts would have
// added a brand-new cross-key currency write to the most safety-critical path
// in the game for the same effect.
const AGENDA_TREASURY_VANGUARD_SEALS = 50;
// Personal reward (audit #7 / Stage 3 Phase 2). VERBATIM port of the client
// (App.tsx claimVillageAgenda): flat ryo + boneCharm for everyone; honorSeals
// only for the Vanguard profession (vanguardOnlyHonorSeals). The client's
// fateShards line is nonVanguardShardSubstitute(8) = floor(8/25) = 0, so there
// is no fateShard grant here — omitting it is a zero-balance change.
const AGENDA_PERSONAL = { ryo: 750, boneCharms: 1, honorSeals: 8 } as const;
const AUDIT_LOG_PREFIX = 'audit:village-agenda-claim:';

function villageSlug(name: string): string {
    return name.toLowerCase().replace(/[^a-z0-9]/g, '');
}
function num(v: unknown): number {
    const n = Number(v);
    return Number.isFinite(n) ? n : 0;
}
function utcDate(): string {
    return new Date().toISOString().slice(0, 10);
}

export function applyAgendaPersonalReward(char: Record<string, unknown>, date: string) {
    if (char.claimedVillageAgendaDate === date) {
        return {
            character: char,
            alreadyClaimed: true,
            granted: { ryo: 0, boneCharms: 0, honorSeals: 0 },
        };
    }
    const granted = {
        ryo: AGENDA_PERSONAL.ryo,
        boneCharms: AGENDA_PERSONAL.boneCharms,
        honorSeals: char.profession === 'vanguard' ? AGENDA_PERSONAL.honorSeals : 0,
    };
    return {
        character: {
            ...char,
            ryo: num(char.ryo) + granted.ryo,
            boneCharms: num(char.boneCharms) + granted.boneCharms,
            honorSeals: num(char.honorSeals) + granted.honorSeals,
            claimedVillageAgendaDate: date,
            villageMerit: meritNum(char.villageMerit) + MERIT_DAILY_AGENDA,
        },
        alreadyClaimed: false,
        granted,
    };
}

function agendaGrant(vanguard: boolean) {
    return { ...AGENDA_TREASURY, honorSeals: vanguard ? AGENDA_TREASURY_VANGUARD_SEALS : AGENDA_TREASURY.honorSeals };
}

// Only a personal receipt without a matching treasury receipt needs this
// check. Moving villages after a complete claim cannot start another deposit.
async function receivedElsewhere(key: string, claimId: string) {
    const keys = TRANSFER_VILLAGES.map(name => VILLAGE_STATE_PREFIX + villageSlug(name)).filter(k => k !== key);
    const rows = await readKvProjection(kv, keys, { receipts: ['agendaClaimReceipts'] });
    return rows.some(row => Array.isArray(row?.receipts) && row.receipts.includes(claimId));
}

export function applyAgendaTreasuryReward(state: Record<string, unknown>, claimId: string, isVanguard = false) {
    const claimDate = claimId.slice(0, 10);
    const receipts = Array.isArray(state.agendaClaimReceipts)
        ? (state.agendaClaimReceipts as unknown[]).filter((value): value is string =>
            typeof value === 'string' && value.startsWith(`${claimDate}:`))
        : [];
    const treasury = (state.treasury ?? {}) as Record<string, unknown>;
    if (receipts.includes(claimId)) return { state, treasury, alreadyClaimed: true };
    const grant = agendaGrant(isVanguard);
    const nextTreasury = {
        ...treasury,
        honorSeals: num(treasury.honorSeals) + grant.honorSeals,
        ryo: num(treasury.ryo) + grant.ryo,
        boneCharms: num(treasury.boneCharms) + grant.boneCharms,
    };
    return {
        state: { ...state, treasury: nextTreasury, agendaClaimReceipts: [...receipts, claimId] },
        treasury: nextTreasury,
        alreadyClaimed: false,
    };
}

export default async function handler(req: VercelRequest, res: VercelResponse) {
    cors(res, req);
    if (req.method === 'OPTIONS') return res.status(200).end();
    if (req.method !== 'POST') return res.status(405).end();

    try {
        const body = (typeof req.body === 'string' ? JSON.parse(req.body) : (req.body ?? {})) as Record<string, unknown>;
        const playerName = safeName(String(body.playerName ?? ''));
        const village = typeof body.village === 'string' ? body.village.trim() : '';
        if (!playerName || !village) return res.status(400).json({ error: 'Missing playerName or village.' });

        const identity = await authedPlayerOrAdmin(req, playerName);
        if (!identity) return res.status(401).json({ error: 'Authentication required.' });
        if (!identity.admin && identity.name !== playerName) {
            return res.status(403).json({ error: 'You can only claim for yourself.' });
        }
        if (!identity.admin && !(await enforceRateLimitKv(req, res, 'village-agenda-claim', 30, 60_000, identity.name))) return;

        const slug = villageSlug(village);
        if (!slug) return res.status(400).json({ error: 'Invalid village name.' });
        const villageStateKey = `${VILLAGE_STATE_PREFIX}${slug}`;

        // Membership: the caller's character must belong to this village (admin exempt).
        if (!identity.admin) {
            const donorRec = await readSaveMembership(playerName);
            const donorChar = (donorRec?.character ?? null) as Record<string, unknown> | null;
            if (!donorChar) return res.status(404).json({ error: 'Your save was not found.' });
            if (String(donorChar.village ?? '').trim() !== village) {
                return res.status(403).json({ error: 'You are not a member of this village.' });
            }
        }

        const date = utcDate();
        const reset = 'The daily reset passed. Check today’s Town Hall before claiming.';
        if (body.claimDate !== undefined && body.claimDate !== date) return res.status(409).json({ error: reset });

        // ── Server-side task-completion check (verifiable subset) ──────────────
        // Re-derive today's seeded agenda and verify it BEFORE crediting or
        // placing any NX marker. The current pool only contains "control"
        // (sectors held): world:territory:* is written by server endpoints, so
        // the count cannot be faked. A village holding none rallies instead:
        // the claimer must have helped the village today, which is checked on
        // the full save inside the personal credit below. A refusal (no marker
        // placed) lets the player re-claim once they meet it. Admins skip -
        // they may test without holding territory.
        let needsRally = false;
        if (!identity.admin) {
            const seededKinds = seededVillageAgenda(village, date).map((task) => task.kind);
            let heldSectors = 0;
            if (seededKinds.includes('control')) {
                // The held WAR sectors (api/_war-held-sectors.ts), the count map
                // control pays on: a stray ownerVillage stamp on a non-war
                // sector no longer completes the task (2026-10 rebalance, I-10).
                try {
                    heldSectors = await heldSectorsForVillage(village);
                } catch (e) {
                    console.error('[village/claim-daily-agenda] territory scan failed', safeLogValue(e));
                    return res.status(503).json({ error: 'Could not read territory. Please retry.' });
                }
            }
            needsRally = seededKinds.includes('control') && agendaRallies(heldSectors);
            if (!needsRally) {
                const gate = verifyAgendaCompletion(seededKinds, heldSectors);
                if (!gate.ok) return res.status(403).json({ error: gate.error });
            }
        }

        // The occupation tax, assessed by the server on a path every member
        // takes daily (2026-10 rebalance, I-11): it used to run only when the
        // client called /api/village/tax. After every refusal above, before the
        // save lock (the tax takes its own locks). Idempotent per day; never throws.
        if (utcDate() !== date) return res.status(409).json({ error: reset });
        const villageTax = await assessVillageTax(playerName);

        // Use the same village-before-save lock order as donations. A failed
        // compare-and-set never overwrites a newer village record.
        const claimId = `${date}:${playerName}`;
        const paired = !!kv.compareSetMany && !currencyLedgerAtomicDisabled();
        type Personal = {
            alreadyClaimed: boolean; granted: { ryo: number; boneCharms: number; honorSeals: number };
            isVanguard: boolean; villageMerit: number;
            award: ReturnType<typeof applyAgendaTreasuryReward>;
            balances: { ryo: number; boneCharms: number; honorSeals: number };
        };
        const result = await withKvLock(villageStateKey, async () => {
            const stored = await kv.get<Record<string, unknown>>(villageStateKey);
            const state = stored ?? {};
            const out = await retryOnSaveVersionConflict(() => mutatePlayerSave<Personal>(playerName, ({ character: char }) => {
                if (utcDate() !== date) return { ok: false, status: 409, error: reset };
                if (!identity.admin && String(char.village ?? '').trim() !== village)
                    return { ok: false, status: 409, error: 'Your village changed. Reopen the Town Hall.' };
                if (needsRally && char.claimedVillageAgendaDate !== date) {
                    const gate = verifyAgendaCompletion(['control'], 0, rallyDoneToday(char, date));
                    if (!gate.ok) return { ok: false, status: 403, error: gate.error };
                }
                const applied = applyAgendaPersonalReward(char, date);
                const next = applied.character;
                const isVanguardClaimer = char.profession === 'vanguard';
                const award = applyAgendaTreasuryReward(state, claimId, isVanguardClaimer);
                return {
                    ok: true, write: !applied.alreadyClaimed, character: next,
                    ...(paired && !applied.alreadyClaimed && !award.alreadyClaimed ? {
                        atomicProof: { key: villageStateKey, expected: stored, value: withContributionPoints(award.state, CONTRIBUTION_POINTS.dailyAgenda) },
                    } : {}),
                    value: {
                        alreadyClaimed: applied.alreadyClaimed,
                        granted: applied.granted, award,
                        isVanguard: char.profession === 'vanguard',
                        villageMerit: meritNum(next.villageMerit),
                        balances: { ryo: num(next.ryo), boneCharms: num(next.boneCharms), honorSeals: num(next.honorSeals) },
                    },
                };
            }));
            if (!out.ok) return out;
            const { award: applied, ...details } = out.value;
            const personal = { ...details, saveVersion: out._saveVersion };
            if (!applied.alreadyClaimed) {
                // An older interrupted payment or a single-key store may need
                // just the village half. Never reissue it after a transfer.
                if (personal.alreadyClaimed && await receivedElsewhere(villageStateKey, claimId)) {
                    return { ok: true as const, personal, treasuryOutcome: { alreadyClaimed: true, treasury: state.treasury ?? {} } };
                }
                if (!paired || personal.alreadyClaimed) {
                    const credit = withContributionPoints(applied.state, CONTRIBUTION_POINTS.dailyAgenda);
                    if (utcDate() !== date || !await kv.compareSet(villageStateKey, stored, credit))
                        throw new Error('Village agenda changed before settlement');
                }
                invalidateProcCache('game-state:frame');
            }
            return {
                ok: true as const, personal,
                treasuryOutcome: { alreadyClaimed: applied.alreadyClaimed, treasury: applied.treasury },
            };
        }, { failClosed: true }).catch(e => {
            console.error('[village/claim-daily-agenda] credit failed', safeLogValue(e));
            return { ok: false as const, status: 503, error: 'Could not confirm the agenda reward. Please retry.' };
        });
        if (!result.ok) return res.status(result.status).json({ error: result.error, ...villageTaxEcho(villageTax) });
        const { personal, treasuryOutcome } = result;
        const treasury = treasuryOutcome.treasury;
        const granted = treasuryOutcome.alreadyClaimed ? { honorSeals: 0, ryo: 0, boneCharms: 0 } : agendaGrant(personal.isVanguard);
        if (!personal.alreadyClaimed) {
            for (const currency of ['ryo', 'boneCharms', 'honorSeals'] as const) {
                const delta = Number(personal.granted[currency]) || 0;
                if (delta > 0) void recordEconomyTxn({ txnId: `village-agenda:${playerName}:${date}:${currency}`, player: playerName, currency, delta, source: 'village.agenda' });
            }
        }

        await kv.set(`${AUDIT_LOG_PREFIX}${slug}:${Date.now()}`, {
            ts: Date.now(),
            actor: identity.admin ? 'admin' : identity.name,
            village,
            player: playerName,
            granted,
        }, { ex: 30 * 24 * 60 * 60 }).catch(() => undefined);

        return res.status(200).json({
            ok: true, playerName, village, claimDate: date, villageMerit: personal.villageMerit,
            alreadyClaimed: treasuryOutcome.alreadyClaimed && personal.alreadyClaimed,
            treasuryAlreadyClaimed: treasuryOutcome.alreadyClaimed,
            personalAlreadyClaimed: personal.alreadyClaimed,
            treasury,
            granted,
            personal,
            _saveVersion: personal.saveVersion,
            ...villageTaxEcho(villageTax),
        });
    } catch (err) {
        console.error('[village/claim-daily-agenda]', safeLogValue(err));
        return res.status(500).json({ error: 'Internal server error.' });
    }
}
