import { safeLogValue } from '../_safe-log.js';
import type { VercelRequest, VercelResponse } from '../_vercel.js';
import { kv } from '../_storage.js';
import { cors, safeName } from '../_utils.js';
import { authedPlayerOrAdmin } from '../_auth.js';
import { enforceRateLimitKv } from '../_ratelimit.js';
import { withKvLock } from '../_lock.js';
import { invalidateProcCache } from '../_proc-cache.js';
import { isWarVillage } from '../_war-map-sectors.js';
import {
    normalizeVillageWarRecord,
    villageWarKey,
    villageWarSlug,
    STRUCTURE_KEYS,
} from '../_war-state.js';
import { applyStructureUpgrade, isPerWarStructure, STRUCTURE_DEFS } from '../_war-structures.js';
import { upgradeWarPreparation } from '../_war-preparations.js';
import { recordWarEcoEvent } from '../_war-telemetry.js';
import { villageWarMapEnabled, villageStoresEnabled } from '../_release-flags.js';
import { appendStoresLedger, readStores, structureMaterialsCost, STRUCTURE_HERALD_MIN_LEVEL } from '../_village-stores.js';
import { announce } from '../_announce.js';
import { completeEconomyTx, economyTxKey, failEconomyTx, markEconomyTx, reserveEconomyTx, type EconomyTxRecord, type EconomyTxState } from '../_economy-tx.js';
import { inspectStructurePayment, withStructurePayment, STRUCTURE_PAYMENT_RECEIPT_LIMIT } from '../_war-structure-payment.js';
import { receiptAbsenceProvable } from '../_save-debit-saga.js';
import { VILLAGE_STRUCTURE_MAX_LEVEL } from '../_war-economy.js';
import { readSaveMembership } from '../_save-membership.js';

/*
 * /api/village/war-structure — POST only
 *
 * Server-authoritative upgrade of a SHARED village-level war structure (§7, §17.4).
 * Only the seated Kage (or admin) may upgrade; the cost is Honor Seals taken from
 * the village TREASURY (not the player), recomputed server-side from the sealed
 * cost curve. The treasury debit and the structure level-up happen together under
 * locks (treasury outer, war-record inner, both failClosed), and the debit is
 * COMMITTED FIRST behind an _economy-tx journal row, so a failure between the two
 * writes can never grant a free structure — only leave a payment the reconciler
 * can see (api/admin/economy-reconcile.ts).
 *
 * Server-gated: returns 404 when the default-on Sector Map campaign is disabled.
 *
 * Body: { playerName, village, structure }.
 *
 * Village Stores materials gate: raising a PERMANENT structure to L6..L10
 * additionally debits treasury.materialPoints (400 / 700 / 1,100 / 1,600 /
 * 2,400); short → 402 { error: 'materials-required', need, have }. Seal cost
 * unchanged; levels ≤ 5 unchanged. L8+ heralds 'high'. Off with the stores switch.
 *
 * Every refusal carries BOTH `error` (the machine code, unchanged) and `message`
 * (the sentence the clients render) — see structureUpgradeErrorMessage.
 *
 * Per-war preparations (2026-10 rebalance, #6) also cost treasury ryo and Bone
 * Charms per WR (api/_war-preparations.ts upgradeWarPreparation): short →
 * 402 'insufficient-treasury-ryo' / 'insufficient-treasury-bc' { need, have };
 * a treasury row that moved mid-commit → 503 'treasury-busy', nothing spent.
 */

const VILLAGE_STATE_PREFIX = 'game:village-state:';
function villageStateKey(village: string): string {
    return `${VILLAGE_STATE_PREFIX}${villageWarSlug(village)}`;
}
// Kage seat key — note the seat uses a DIFFERENT slug (spaces→dashes), matching
// api/village/kage.ts.
function kageKey(village: string): string {
    return `village:kage:${village.toLowerCase().replace(/\s+/g, '-')}`;
}
function num(v: unknown): number {
    const n = Number(v);
    return Number.isFinite(n) ? n : 0;
}

/**
 * Player-facing sentence for an upgrade refusal.
 *
 * The `error` field stays the MACHINE CODE (callers and the endpoint contract
 * tests key off it); `message` is what a Kage actually reads. Before this, the
 * War Map and the Town Hall both printed the raw code, so a short treasury
 * literally said "insufficient-seals".
 *
 * CANONICAL TERMINOLOGY: Materials, counted in "materials" — never "material
 * points", "craft points" or "pts".
 */
export function structureUpgradeErrorMessage(
    code: string,
    opts: { structure?: string; cost?: number; need?: number; have?: number; level?: number } = {},
): string {
    const amount = (v: unknown) => Math.max(0, Math.floor(Number(v) || 0)).toLocaleString('en-US');
    const structureName = STRUCTURE_DEFS[opts.structure as keyof typeof STRUCTURE_DEFS]?.name ?? 'That structure';
    switch (code) {
        case 'insufficient-seals':
            return `The treasury is short: ${amount(opts.cost)} Honor Seals needed.`;
        case 'insufficient-wr':
            return `The war pool is short: ${amount(opts.cost)} War Resources needed.`;
        case 'insufficient-treasury-ryo':
            return `The treasury is short: ${amount(opts.need)} ryo needed.`;
        case 'insufficient-treasury-bc':
            return `The treasury is short: ${amount(opts.need)} Bone Charms needed.`;
        case 'treasury-busy':
            return 'The treasury is busy. Nothing was spent; try again in a moment.';
        case 'materials-required':
            return `The stores are short: ${amount(opts.need)} materials needed, and ${amount(opts.have)} are stocked.`;
        case 'max-level':
            return `${structureName} is already at its maximum level.`;
        case 'level-changed':
            return `${structureName} is already at level ${amount(opts.level)}, so nothing was spent. Check the level before raising it again.`;
        case 'retired-structure':
            return 'Ramparts have been retired because village wars are decided by War Points. No resources were spent.';
        case 'purchase-reconcile-required':
            return 'An earlier payment cannot be safely verified. No more resources were spent; an administrator must reconcile this purchase.';
        case 'war-required': return 'Choose an active war and the tier to purchase. No resources were spent.';
        case 'war-ended': return 'That war has ended or changed. No resources were spent; refresh the war room.';
        case 'preparation-limit': return 'Too many preparations are active. No resources were spent.';
        case 'unknown-structure':
        case 'not-per-war':
            return `${structureName} cannot be raised here.`;
        default:
            return `${structureName} could not be raised right now. Try again in a moment.`;
    }
}

export default async function handler(req: VercelRequest, res: VercelResponse) {
    cors(res, req);
    if (req.method === 'OPTIONS') return res.status(200).end();
    if (req.method !== 'POST') return res.status(405).end();
    if (!villageWarMapEnabled()) return res.status(404).json({ error: 'Not found.' });

    // Journal for the seals path (see the debit-before-grant note below).
    let txId = '';
    let txState: EconomyTxState | '' = '';
    try {
        const body = (typeof req.body === 'string' ? JSON.parse(req.body) : (req.body ?? {})) as Record<string, unknown>;
        const playerName = safeName(String(body.playerName ?? ''));
        const village = typeof body.village === 'string' ? body.village.trim() : '';
        const structure = String(body.structure ?? '');
        if (!playerName || !village) return res.status(400).json({ error: 'Missing playerName or village.' });
        if (!isWarVillage(village)) return res.status(400).json({ error: 'Not a war village.' });
        if (!(STRUCTURE_KEYS as readonly string[]).includes(structure)) return res.status(400).json({ error: 'Unknown structure.' });
        // The level the Kage means to buy. Without it, pressing again after a
        // lost answer bought (and charged for) the NEXT level. A client that
        // sends none keeps the old behaviour.
        const rawToLevel = Number(body.toLevel);
        const toLevel = Number.isSafeInteger(rawToLevel) && rawToLevel > 0 ? rawToLevel : null;

        const identity = await authedPlayerOrAdmin(req, playerName);
        if (!identity) return res.status(401).json({ error: 'Authentication required.' });
        if (!identity.admin && identity.name !== playerName) {
            return res.status(403).json({ error: 'You can only act as yourself.' });
        }
        if (!identity.admin && !(await enforceRateLimitKv(req, res, 'village-war-structure', 20, 60_000, identity.name))) return;

        // Only the seated Kage (or admin) may upgrade.
        if (!identity.admin) {
            const kageState = await kv.get<{ seatedKage?: string }>(kageKey(village));
            const actor = await readSaveMembership(playerName);
            if (actor?.character?.village !== village || safeName(kageState?.seatedKage ?? '') !== playerName) {
                return res.status(403).json({ error: 'Only the seated Kage can upgrade village structures.' });
            }
        }

        const stateKey = villageStateKey(village);
        const warKey = villageWarKey(village);

        // Two funding paths: PER-WAR structures (Ramparts/Watchtower) are bought with
        // WR from the war pool (under the war-record lock only — WR lives on the
        // record); PERMANENT structures are bought with treasury Honor Seals (treasury
        // lock outer, war-record inner, debit-before-credit). Both failClosed.
        const result = isPerWarStructure(structure)
            ? await upgradeWarPreparation(village, structure, String(body.warInstance ?? ''), toLevel)
            : await withKvLock(stateKey, async () => {
                const state = (await kv.get<Record<string, unknown>>(stateKey)) ?? {};
                const treasury = (state.treasury ?? {}) as Record<string, unknown>;
                const seals = num(treasury.honorSeals);
                return await withKvLock(warKey, async () => {
                    const record = normalizeVillageWarRecord(village, (await kv.get<Record<string, unknown>>(warKey)) ?? undefined);
                    const currentLevel = record.structures[structure as keyof typeof record.structures];
                    const intendedLevel = toLevel ?? currentLevel + 1;
                    const payment = inspectStructurePayment(state, village, structure, intendedLevel);
                    if (payment.status === 'invalid') return { ok: false as const, error: 'purchase-reconcile-required' as const };
                    const previousTx = await kv.get<EconomyTxRecord>(economyTxKey(payment.id));
                    if (previousTx?.state === 'refunded') return { ok: false as const, error: 'purchase-reconcile-required' as const };
                    if (payment.status === 'paid') {
                        if (currentLevel >= intendedLevel && previousTx?.state === 'complete') {
                            return { ok: false as const, error: 'level-changed' as const, cost: payment.payment.cost, currentLevel };
                        }
                        if (intendedLevel > VILLAGE_STRUCTURE_MAX_LEVEL || intendedLevel < 1 || (currentLevel < intendedLevel && intendedLevel !== currentLevel + 1)) {
                            return { ok: false as const, error: 'purchase-reconcile-required' as const };
                        }
                        txId = payment.id;
                        txState = 'debit-applied';
                        if (currentLevel < intendedLevel) {
                            const { materials } = payment.payment;
                            await kv.set(warKey, { ...record, structures: { ...record.structures, [structure]: intendedLevel },
                                ...(materials > 0 ? { storesLedger: appendStoresLedger(record.storesLedger, [{ at: Date.now(), kind: 'structure' as const, amount: materials, by: playerName, ref: `${structure}:${intendedLevel}` }]) } : {}) });
                        }
                        txState = 'complete';
                        await completeEconomyTx(txId).catch(error => console.warn('[village/war-structure] recovered journal completion deferred', txId, safeLogValue(error)));
                        return { ok: true as const, structure, newLevel: Math.max(currentLevel, intendedLevel), cost: payment.payment.cost,
                            currency: 'seals' as const, remainingSeals: seals, materialsSpent: payment.payment.materials,
                            remainingMaterialPoints: readStores(treasury).materialPoints, replayed: true };
                    }
                    if (previousTx && (previousTx.state === 'complete' || !receiptAbsenceProvable(
                        Array.isArray(state.settlementReceipts) ? state.settlementReceipts : [], STRUCTURE_PAYMENT_RECEIPT_LIMIT, 'appliedAt', previousTx.createdAt))) {
                        return { ok: false as const, error: 'purchase-reconcile-required' as const };
                    }
                    const up = applyStructureUpgrade(record, seals, structure);
                    if (!up.ok) return { ok: false as const, error: up.error, cost: up.cost };
                    if (toLevel !== null && up.newLevel !== toLevel) {
                        return { ok: false as const, error: 'level-changed' as const, cost: up.cost, currentLevel: (up.newLevel ?? 1) - 1 };
                    }
                    // Village Stores materials gate (L6..L10).
                    const storesOn = villageStoresEnabled();
                    const need = storesOn ? structureMaterialsCost(up.newLevel!) : 0;
                    const { materialPoints: have } = readStores(treasury);
                    if (need > have) return { ok: false as const, error: 'materials-required' as const, cost: up.cost, need, have };
                    const nextRecord = need > 0
                        ? { ...up.record!, storesLedger: appendStoresLedger(up.record!.storesLedger, [{ at: Date.now(), kind: 'structure' as const, amount: need, by: playerName, ref: `${structure}:${up.newLevel}` }]) }
                        : up.record!;
                    // DEBIT BEFORE GRANT, journalled (the shape api/village/treasury/donate.ts
                    // uses). The treasury write used to come SECOND, so a failure between the
                    // two writes minted a free L6..L10 structure — up to 2,400 materials plus
                    // its seal cost — out of nothing. Now the only thing a mid-way failure can
                    // cost is the payment (recoverable, and visible to the economy reconciler
                    // as a `needs-reconcile` row), never a free structure.
                    txId = payment.id;
                    await reserveEconomyTx({
                        id: txId,
                        kind: 'village-war-structure',
                        debitKey: stateKey,
                        creditKey: warKey,
                        resource: 'honorSeals',
                        amount: up.cost ?? 0,
                        meta: { village, structure, level: up.newLevel, materials: need, by: playerName },
                    });
                    txState = 'reserved';
                    await kv.set(stateKey, withStructurePayment(
                        { ...state, treasury: { ...treasury, honorSeals: up.nextSeals, ...(need > 0 ? { materialPoints: have - need } : {}) } },
                        { village, structure, level: up.newLevel!, cost: up.cost!, materials: need },
                    ));
                    invalidateProcCache('game-state:frame');
                    await markEconomyTx(txId, 'debit-applied');
                    txState = 'debit-applied';
                    await kv.set(warKey, nextRecord);
                    // The level is granted: nothing below may report otherwise.
                    // A failed journal completion used to fall into the catch,
                    // which marked the purchase "structure level NOT granted"
                    // and answered 500, so the Kage paid again for the next level.
                    txState = 'complete';
                    await completeEconomyTx(txId).catch((error) => {
                        console.warn('[village/war-structure] journal completion deferred', txId, error instanceof Error ? error.message : String(error));
                    });
                    return { ok: true as const, structure, newLevel: up.newLevel, cost: up.cost, currency: 'seals' as const, remainingSeals: up.nextSeals, materialsSpent: need, remainingMaterialPoints: have - need };
                }, { failClosed: true });
            }, { failClosed: true });

        if (!result.ok) {
            const status = (result.error === 'insufficient-seals' || result.error === 'insufficient-wr' || result.error === 'materials-required'
                || result.error === 'insufficient-treasury-ryo' || result.error === 'insufficient-treasury-bc') ? 402
                : result.error === 'treasury-busy' ? 503
                : (result.error === 'max-level' || result.error === 'level-changed' || result.error === 'retired-structure' || result.error === 'purchase-reconcile-required' || result.error === 'war-ended') ? 409 : 400;
            if (result.error === 'insufficient-treasury-ryo' || result.error === 'insufficient-treasury-bc') {
                void recordWarEcoEvent({ eventId: `treasury-short:prep:${villageWarSlug(village)}:${String(body.warInstance ?? '')}:${structure}:${toLevel ?? 0}:${Date.now()}`, village, kind: 'treasury.short', amount: 1, meta: `prep:${structure}` });
            }
            const need = 'need' in result ? result.need : undefined;
            const have = 'have' in result ? result.have : undefined;
            const level = 'currentLevel' in result ? result.currentLevel : undefined;
            const cost = 'cost' in result ? result.cost : undefined;
            return res.status(status).json({
                error: result.error,
                // Humanised twin of `error` — the clients render this, so a refusal
                // never surfaces a machine code to the Kage. `error` is unchanged so
                // machine callers and the endpoint contract tests keep working.
                message: structureUpgradeErrorMessage(String(result.error ?? ''), { structure, cost, need, have, level }),
                cost,
                ...('need' in result ? { need: result.need, have: result.have } : {}),
                ...(level !== undefined ? { currentLevel: level } : {}),
            });
        }
        // World Herald for a major (L8+) permanent structure. Receipt = village/structure/level.
        if (!isPerWarStructure(structure) && (result.newLevel ?? 0) >= STRUCTURE_HERALD_MIN_LEVEL) {
            const name = STRUCTURE_DEFS[structure as keyof typeof STRUCTURE_DEFS]?.name ?? structure;
            void announce({
                type: 'village_structure_raised', importance: 'high',
                title: `${village} raised its ${name} to level ${result.newLevel}`,
                message: `${village}'s quartermasters finished the ${name} at level ${result.newLevel}.`,
                village, meta: { structure, level: result.newLevel },
            }, { receiptId: `structure-raised:${villageWarSlug(village)}:${structure}:${result.newLevel}` });
        }
        // Telemetry (best-effort): the currency spent upgrading a war structure.
        // The id is unique per PURCHASE: Ramparts and Watchtower reset at peace and
        // are bought again in the next war, and an id of village/structure/level
        // alone made that second purchase read as a replay and dropped its spend.
        void recordWarEcoEvent({ eventId: isPerWarStructure(structure) ? `structure:${villageWarSlug(village)}:${String(body.warInstance ?? "")}:${structure}:${result.newLevel}` : txId, village, kind: isPerWarStructure(structure) ? 'wr.spend.structure' : 'seals.spend.structure', amount: result.cost ?? 0, meta: structure });
        // The treasury share of a preparation tier (2026-10 rebalance, #6). A
        // replay reports what was paid but spends nothing, so it records nothing.
        if (isPerWarStructure(structure) && !('replayed' in result && result.replayed)) {
            const prepEventId = `prep-treasury:${villageWarSlug(village)}:${String(body.warInstance ?? '')}:${structure}:${result.newLevel}`;
            const paidRyo = 'treasuryRyo' in result ? Number(result.treasuryRyo) || 0 : 0;
            const paidCharms = 'treasuryBoneCharms' in result ? Number(result.treasuryBoneCharms) || 0 : 0;
            if (paidRyo > 0 || paidCharms > 0) invalidateProcCache('game-state:frame');
            if (paidRyo > 0) void recordWarEcoEvent({ eventId: `${prepEventId}:ryo`, village, kind: 'treasury.ryo.spend.prep', amount: paidRyo, meta: structure });
            if (paidCharms > 0) void recordWarEcoEvent({ eventId: `${prepEventId}:bc`, village, kind: 'treasury.bc.spend.prep', amount: paidCharms, meta: structure });
        }
        return res.status(200).json(result);
    } catch (err) {
        // A reserved/debited-but-unfinished purchase is parked for the economy
        // reconciler rather than silently swallowed.
        if (txId && txState && txState !== 'complete') {
            await failEconomyTx(txId, err, { note: 'seals/materials debited; structure level NOT granted' }).catch(() => undefined);
        }
        console.error('[village/war-structure]', safeLogValue(err));
        return res.status(500).json({ error: 'Internal server error.' });
    }
}
