import { creditElderWins } from '../../shared/elder-elections.js';
import { safeLogValue } from '../_safe-log.js';
import { randomUUID } from 'node:crypto';
import type { VercelRequest, VercelResponse } from '../_vercel.js';
import { kv } from '../_storage.js';
import { cors, safeName } from '../_utils.js';
import { authedPlayerOrAdmin } from '../_auth.js';
import { enforceRateLimitKv } from '../_ratelimit.js';
import { recordEconomyTxn } from '../_economy.js';
import { creditClanObjective } from '../clan/_objective-credit.js';
import { mutatePlayerSave } from '../save/_mutate-player-save.js';
import { readSoloPveSession, writeSoloPveSession } from '../solo-pve/_store.js';
import { applySoloPveUsageCosts, withSoloPveSettlementReceipt } from '../solo-pve/_settlement.js';
import type { SoloPveSession } from '../solo-pve/_session.js';
import {
    applyPveOutcomeBodyOnce,
    markPveOutcomeSettled,
    pveOutcomeBodyWritten,
    readPveOutcomeMarker,
    stampPveOutcomeBody,
} from '../pve/_fight-outcome-settlement.js';
import { cashOutEndless, recordEndlessWin, startEndlessRun, type EndlessRun } from './_run.js';
import {
    endlessWaveBindingKey,
    readEndlessWaveForCashout,
    unsettledWaveVerdict,
    endlessWaveVitals,
    settleEndlessWaveBinding,
    validateTerminalEndlessWave,
    ENDLESS_WAVE_TTL_SECONDS,
    type EndlessWaveBinding,
} from './_wave-session.js';

const cleanToken = (value: unknown) => typeof value === 'string' && /^[A-Za-z0-9]{16,96}$/.test(value) ? value : '';
const cleanWaveRunId = (value: unknown) => typeof value === 'string' && /^endlesswave-[a-f0-9]{32}$/.test(value) ? value : '';
const dayKey = () => new Date().toISOString().slice(0, 10);

type EndlessReceipt = {
    key: string;
    action: 'settle' | 'cashout' | 'abandon';
    outcome?: 'win' | 'loss' | 'fled' | 'draw';
    reward?: { ryo: number; xp: number };
    milestone?: { boneCharms: number; fateShards: number };
    creditedXp?: number;
    creditedRyo?: number;
};
type EndlessAction = 'start' | EndlessReceipt['action'];
type EndlessEconomyTxn = { txnId: string; currency: 'ryo' | 'boneCharms' | 'fateShards'; delta: number; source: string };

const receiptsOf = (character: Record<string, unknown>): EndlessReceipt[] => Array.isArray(character.redeemedEndlessActions)
    ? (character.redeemedEndlessActions as EndlessReceipt[]).filter((entry) => entry && typeof entry.key === 'string').slice(-128)
    : [];

export default async function handler(req: VercelRequest, res: VercelResponse) {
    cors(res, req);
    if (req.method === 'OPTIONS') return res.status(200).end();
    if (req.method !== 'POST') return res.status(405).end();
    try {
        const body = typeof req.body === 'string' ? JSON.parse(req.body) : (req.body ?? {});
        const playerName = safeName(String(body.playerName ?? ''));
        const actionRaw = String(body.action ?? '');
        if (!playerName || !['start', 'settle', 'cashout', 'abandon'].includes(actionRaw)) {
            return res.status(400).json({ error: 'Invalid Endless Tower request.' });
        }
        const action = actionRaw as EndlessAction;
        const identity = await authedPlayerOrAdmin(req, playerName);
        if (!identity) return res.status(401).json({ error: 'Authentication required.' });
        if (!identity.admin && identity.name !== playerName) return res.status(403).json({ error: 'Not your tower run.' });
        if (!identity.admin && !(await enforceRateLimitKv(req, res, 'endless-run', 40, 60_000, identity.name))) return;

        const runToken = cleanToken(body.runToken);
        const waveRunId = cleanWaveRunId(body.waveRunId);
        // The wave whose HP this settle wrote, so its run marker can be set once
        // the save write commits (see the note in api/pve/_fight-outcome-settlement.ts).
        let wroteWaveBody = null as SoloPveSession | null;
        // Currency deltas of the attempt that commits (reset per attempt, empty
        // on a replayed receipt), logged once the save write succeeds.
        let economyTxns: EndlessEconomyTxn[] = [];
        const result = await mutatePlayerSave<Record<string, unknown>>(playerName, async ({ character }) => {
            wroteWaveBody = null;
            economyTxns = [];
            if (action === 'start') {
                const started = startEndlessRun(character, randomUUID().replace(/-/g, ''), dayKey());
                if (!started.ok) return { ok: false as const, status: 409, error: started.reason };
                if (!started.resumed && started.cost > 0) {
                    economyTxns = [{ txnId: `endless:entry:${started.run.runToken}`, currency: 'ryo', delta: -started.cost, source: 'endless.entry' }];
                }
                return {
                    ok: true as const,
                    character: started.character,
                    value: { run: started.run, resumed: started.resumed, cost: started.cost },
                };
            }

            const receipts = receiptsOf(character);
            const requestedKey = action === 'settle' ? waveRunId : runToken;
            const replay = requestedKey
                ? receipts.find((entry) => entry.key === requestedKey && entry.action === action)
                : undefined;
            if (replay) {
                const replayRun = character.endlessTowerRun && typeof character.endlessTowerRun === 'object'
                    ? character.endlessTowerRun as Record<string, unknown>
                    : null;
                return {
                    ok: true as const,
                    character,
                    write: false,
                    value: action === 'settle'
                        ? { outcome: replay.outcome, reward: replay.reward, milestone: replay.milestone, run: replayRun, replayed: true }
                        : { creditedXp: replay.creditedXp, creditedRyo: replay.creditedRyo, abandoned: action === 'abandon', replayed: true },
                };
            }

            const run = character.endlessTowerRun && typeof character.endlessTowerRun === 'object'
                ? character.endlessTowerRun as EndlessRun
                : null;
            if (!run || !runToken || run.runToken !== runToken) {
                return { ok: false as const, status: 409, error: 'invalid-or-spent-endless-run' };
            }

            if (action === 'cashout') {
                // A wave sealed but never settled decides the bank first: a live
                // or won wave must be settled, and a lost (or walked-away) wave
                // ends the run unpaid — the same as settling that loss would.
                const runWave = Math.max(1, Math.floor(Number(run.wave) || 1));
                const sealed = await readEndlessWaveForCashout(kv, playerName, runToken, runWave);
                const verdict = sealed?.runId
                    ? unsettledWaveVerdict(sealed, runWave, await readSoloPveSession(sealed.runId))
                    : 'none';
                if (verdict === 'in-progress' || verdict === 'won-unsettled') {
                    return { ok: false as const, status: 409, error: 'Finish your current wave before banking this run.' };
                }
                if (verdict === 'lost') {
                    const receipt: EndlessReceipt = { key: runToken, action, creditedXp: 0, creditedRyo: 0 };
                    return {
                        ok: true as const,
                        character: { ...character, endlessTowerRun: null, redeemedEndlessActions: [...receipts, receipt].slice(-128) },
                        value: { creditedXp: 0, creditedRyo: 0, forfeitedWave: runWave },
                    };
                }
                const paid = cashOutEndless(character, run, dayKey());
                if (paid.creditedRyo > 0) {
                    economyTxns = [{ txnId: `endless:cashout:${runToken}`, currency: 'ryo', delta: paid.creditedRyo, source: 'endless.cashout' }];
                }
                const receipt: EndlessReceipt = {
                    key: runToken,
                    action,
                    creditedXp: paid.creditedXp,
                    creditedRyo: paid.creditedRyo,
                };
                return {
                    ok: true as const,
                    character: { ...paid.character, redeemedEndlessActions: [...receipts, receipt].slice(-128) },
                    value: { creditedXp: paid.creditedXp, creditedRyo: paid.creditedRyo },
                };
            }

            if (action === 'abandon') {
                const receipt: EndlessReceipt = { key: runToken, action };
                return {
                    ok: true as const,
                    character: { ...character, endlessTowerRun: null, redeemedEndlessActions: [...receipts, receipt].slice(-128) },
                    value: { abandoned: true },
                };
            }

            if (!waveRunId) return { ok: false as const, status: 409, error: 'missing-endless-wave-session' };
            const binding = await kv.get<EndlessWaveBinding>(endlessWaveBindingKey(waveRunId));
            const session = await readSoloPveSession(waveRunId);
            const validation = validateTerminalEndlessWave({
                binding,
                session,
                playerName,
                runToken,
                expectedWave: Math.max(1, Math.floor(Number(run.wave) || 1)),
            });
            if (!validation.ok) {
                return { ok: false as const, status: 409, error: `invalid-endless-settlement (${validation.reason})` };
            }

            const chargedCharacter = applySoloPveUsageCosts(character, session!);
            const now = Date.now();
            // The wave's HP lands ONCE across this settle and the generic
            // pve-outcome path, which writes it from the same session (the lapse
            // reconciler, /api/pve/fight-outcome). Both used to write it, so a
            // late second write set HP back up to the wave's end value.
            const markedSettled = await readPveOutcomeMarker(session!, playerName);
            if (validation.outcome === 'win') {
                const bodyWritten = markedSettled || pveOutcomeBodyWritten(chargedCharacter, session!, playerName);
                const vitals = endlessWaveVitals(session!, playerName);
                const won = recordEndlessWin(
                    chargedCharacter,
                    run,
                    validation.binding.wave,
                    // HP the generic path already wrote stays as it is. Chakra and
                    // stamina still settle (decrease-only), and so does the
                    // every-tenth-wave heal, which is this run's reward.
                    bodyWritten ? { ...vitals, hp: undefined } : vitals,
                );
                if (!won) return { ok: false as const, status: 409, error: 'unexpected-endless-wave' };
                // A lifetime-first Fate Shard milestone is a bounded first-ascent
                // grant (at most 100 per account), so it gets its own source and
                // can be kept out of the repeatable-FS alarms.
                economyTxns = (['boneCharms', 'fateShards'] as const)
                    .filter((currency) => won.milestone[currency] > 0)
                    .map((currency) => ({
                        txnId: `endless:milestone:${waveRunId}:${currency}`,
                        currency,
                        delta: won.milestone[currency],
                        source: currency === 'fateShards' && won.lifetimeFirst ? 'endless.milestone.first' : 'endless.milestone',
                    }));
                const receipt: EndlessReceipt = {
                    key: waveRunId,
                    action,
                    outcome: 'win',
                    reward: won.reward,
                    milestone: won.milestone,
                };
                const settledCharacter = bodyWritten
                    ? won.character
                    : stampPveOutcomeBody(won.character, session!, playerName, now) as typeof won.character;
                if (!bodyWritten) wroteWaveBody = session!;
                const committed = { ...creditElderWins(settledCharacter, 0, 1), redeemedEndlessActions: [...receipts, receipt].slice(-128) };
                return {
                    ok: true as const,
                    character: committed,
                    value: { outcome: 'win' as const, reward: won.reward, milestone: won.milestone, run: committed.endlessTowerRun as Record<string, unknown>, replayed: false },
                };
            }

            const physical = applyPveOutcomeBodyOnce({
                character: chargedCharacter,
                session: session!,
                playerName,
                now,
                outcome: validation.outcome === 'fled' ? 'forfeit' : validation.outcome,
                markedSettled,
            });
            if (physical.bodyWritten) wroteWaveBody = session!;
            const ended = physical.character;
            const receipt: EndlessReceipt = { key: waveRunId, action, outcome: validation.outcome };
            return {
                ok: true as const,
                character: { ...ended, endlessTowerRun: null, redeemedEndlessActions: [...receipts, receipt].slice(-128) },
                value: { outcome: validation.outcome, run: null, ended: true, replayed: false },
            };
        });

        if (!result.ok) return res.status(result.status).json({ error: result.error });
        if (wroteWaveBody) await markPveOutcomeSettled(wroteWaveBody, playerName, Date.now());
        // Economy telemetry (I-19). Best-effort: recordEconomyTxn never throws into the reward path.
        await Promise.allSettled(economyTxns.map((txn) => recordEconomyTxn({ ...txn, player: playerName })));

        if (action === 'settle' && waveRunId) {
            const binding = await kv.get<EndlessWaveBinding>(endlessWaveBindingKey(waveRunId)).catch(() => null);
            const session = await readSoloPveSession(waveRunId).catch(() => null);
            if (binding && session
                && binding.playerName === playerName
                && binding.runToken === runToken
                && session.ownerSlug === playerName
                && session.status === 'done') {
                if (session.settlementState !== 'settled') {
                    await writeSoloPveSession(withSoloPveSettlementReceipt(session, {
                        kind: 'endless-wave',
                        id: waveRunId,
                        settledAt: Date.now(),
                        rewards: { outcome: String((result.value as { outcome?: string }).outcome ?? session.outcome ?? 'unknown') },
                    }));
                }
                if (!binding.settledAt && binding.status === 'active') {
                    await kv.set(
                        endlessWaveBindingKey(waveRunId),
                        settleEndlessWaveBinding(binding, Date.now(), session.outcome === 'win'),
                        { ex: ENDLESS_WAVE_TTL_SECONDS },
                    );
                }
            }
        }

        // Clan objective bars: a run banked with something in it counts once, at
        // cash-out rather than per wave, so waves cannot be farmed. The run token
        // dedupes a replayed cash-out, which returns the same credited amounts.
        const banked = result.value as { creditedXp?: number; creditedRyo?: number };
        const clanObjectiveCredit = action === 'cashout' && runToken
            && ((Number(banked.creditedXp) || 0) > 0 || (Number(banked.creditedRyo) || 0) > 0)
            ? await creditClanObjective({ player: playerName, activity: 'endlessRun', eventId: `endless:${runToken}` })
            : null;

        return res.status(200).json({
            ok: true,
            ...result.value,
            ...(clanObjectiveCredit ? { clanObjectiveCredit } : {}),
            character: result.character,
            _saveVersion: result._saveVersion,
        });
    } catch (error) {
        console.error('[endless/run]', safeLogValue(error));
        return res.status(500).json({ error: 'Internal server error.' });
    }
}
