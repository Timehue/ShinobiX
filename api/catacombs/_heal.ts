/**
 * A Healer can restore up to half or all of their own or a nearby clanmate's
 * maximum health between fights. The server quotes and charges the same price.
 *
 * Chakra is the only limit. The run keeps what the Healer has spent this way on
 * their own row (`healChakraSpent`), against the chakra pool on their save, and
 * it does not come back during the run. Fights are not charged from it: every
 * fight still starts with the fighter's chakra full.
 *
 * Nothing here trusts the browser: the profession, the Healer's chakra pool and
 * the target's full health are read from the saves, and the room from the seed.
 */
import type { KvCasOp } from '../_storage.js';
import {
    catacombsHealAmount, catacombsHealChoices,
    type CatacombsHealPercent, type CatacombsHealPreview,
} from '../../shared/catacombs-professions.js';
import { catacombsRoomIds, catacombsTilesTouch } from '../../shared/catacombs-mobs.js';
import { sealFighters, type CatacombsBossFailure, type CatacombsBossResult } from './_boss-fight.js';
import {
    catacombsDepsOf,
    catacombsMemberHeld,
    catacombsRunHasMember,
    catacombsMemberKey, catacombsRunKey, catacombsRunLive, CATACOMBS_ROW_TTL_SEC,
    loadCatacombsMember,
    type CatacombsDeps,
    type CatacombsMemberRow,
    type CatacombsRun,
} from './_run.js';

const refuse = (status: number, code: string, error: string): CatacombsBossFailure => ({ ok: false, status, code, error });

export type CatacombsHeal = { target: string; restored: number; cost: number; chakraLeft: number };

/** `hp` after `restore` more, with full health written as an absent `hp` (as the Shrine Keeper leaves it). */
function healed(row: CatacombsMemberRow, restore: number, maxHp: number): CatacombsMemberRow {
    const hp = Math.min(maxHp, Math.floor(row.hp ?? maxHp) + restore);
    if (hp < maxHp) return { ...row, hp };
    const { hp: _hp, ...whole } = row;
    return whole;
}

type Healing = { healer: CatacombsMemberRow; target: CatacombsMemberRow; maxChakra: number; maxHp: number };
type Selection = { percent: CatacombsHealPercent; expectedHp?: number; expectedChakra?: number; expectedMaxHp?: number };

async function inspectHeal(run: CatacombsRun, slug: string, targetSlug: string, deps: CatacombsDeps): Promise<CatacombsBossResult<Healing>> {
    const { now: clock } = catacombsDepsOf(deps);
    const self = targetSlug === slug;
    if (!catacombsRunHasMember(run, targetSlug)) return refuse(400, 'no-target', 'That player is not in this run.');
    const healer = await loadCatacombsMember(run.id, slug, deps);
    if (!healer || healer.leftAt) return refuse(409, 'left-run', 'You have left that run.');
    const held = catacombsMemberHeld(healer, clock());
    if (held) return refuse(409, held.code, held.error);
    const target = self ? healer : await loadCatacombsMember(run.id, targetSlug, deps);
    if (!target || target.leftAt) return refuse(409, 'no-target', 'That teammate has left the run.');
    if (!self) {
        if (catacombsMemberHeld(target, clock())) return refuse(409, 'target-busy', 'They are in a fight or knocked out.');
        const floor = run.floors[String(healer.floor)];
        const at = (row: CatacombsMemberRow) => row.y * (floor?.width ?? 0) + row.x;
        const rooms = floor && target.floor === healer.floor ? catacombsRoomIds(run.seed, healer.floor, run.floorDepth) : null;
        const together = !!floor && !!rooms && ((rooms[at(healer)]! >= 0 && rooms[at(healer)] === rooms[at(target)]) || catacombsTilesTouch(at(healer), at(target), floor.width));
        if (!together) return refuse(409, 'not-in-room', 'Stand in the same room as them to heal.');
    }
    if (target.hp === undefined) return refuse(409, 'full-health', self ? 'You are at full health.' : 'They are at full health.');

    const sealed = await sealFighters(self ? [slug] : [slug, targetSlug]);
    if (!sealed) return refuse(409, 'save-missing', 'A save could not be read. Nothing was spent.');
    if (sealed.hospitalized !== undefined) return refuse(409, 'hospitalized', `${sealed.hospitalized} must leave the hospital first.`);
    const mine = sealed.squad[0]!.character as Record<string, unknown>;
    if (mine.catacombsHealer !== true) return refuse(403, 'not-healer', 'Only a Healer can heal here.');
    const maxChakra = Math.max(0, Math.floor(Number(mine.maxChakra) || 0));
    const maxHp = Math.max(1, Math.floor(Number((sealed.squad[self ? 0 : 1]!.character as Record<string, unknown>).maxHp) || 1));
    if (target.hp >= maxHp) return refuse(409, 'full-health', self ? 'You are at full health.' : 'They are at full health.');
    return { ok: true, healer, target, maxChakra, maxHp };
}

/** This lookup never reserves chakra, edits a member or notifies the party. */
export async function previewCatacombsHeal(run: CatacombsRun, slug: string, targetSlug: string, deps: CatacombsDeps = {}): Promise<CatacombsBossResult<CatacombsHealPreview>> {
    const context = await inspectHeal(run, slug, targetSlug, deps);
    if (!context.ok) return context;
    const { healer, target, maxChakra, maxHp } = context;
    const chakraLeft = Math.max(0, maxChakra - (healer.healChakraSpent ?? 0));
    const hp = Math.floor(target.hp ?? maxHp);
    return { ok: true, target: targetSlug, hp, maxHp, chakraLeft, choices: catacombsHealChoices(hp, maxHp, chakraLeft) };
}

const changed = () => refuse(409, 'heal-changed', 'Health, position or chakra changed. Choose a heal again.');

export async function healCatacombsMember(run: CatacombsRun, slug: string, targetSlug: string, deps: CatacombsDeps = {},
    selection: Selection = { percent: 100 }): Promise<CatacombsBossResult<CatacombsHeal>> {
    const context = await inspectHeal(run, slug, targetSlug, deps);
    if (!context.ok) return context;
    const { healer, target, maxChakra, maxHp } = context;
    const { kv, lock, now } = catacombsDepsOf(deps);
    const self = targetSlug === slug;
    const { expectedHp, expectedChakra, expectedMaxHp, percent } = selection;
    const hp = Math.floor(target.hp ?? maxHp);
    const spent = healer.healChakraSpent ?? 0;
    const left = Math.max(0, maxChakra - spent);
    if ((expectedMaxHp !== undefined && expectedMaxHp !== maxHp)
        || (expectedHp !== undefined && expectedHp !== hp)
        || (expectedChakra !== undefined && expectedChakra !== left)) return changed();
    const { restored, cost } = catacombsHealAmount(hp, maxHp, left, percent);
    if (!restored) return refuse(409, 'no-chakra', 'You have no chakra left to heal with in this run.');

    // Movement and combat also use the member locks. Order the pair so two
    // Healers treating each other cannot deadlock. Compare the exact snapshots
    // the price was based on, including location, combat holds and run status.
    const payerKey = catacombsMemberKey(run.id, slug);
    const patientKey = catacombsMemberKey(run.id, targetSlug);
    const ex = CATACOMBS_ROW_TTL_SEC;
    const patient = healed(target, restored, maxHp);
    const ops: KvCasOp[] = [
        { op: 'assert', key: catacombsRunKey(run.id), expected: run },
        { op: 'cas', key: payerKey, expected: healer, ex, value: { ...(self ? patient : healer), healChakraSpent: spent + cost } },
    ];
    if (!self) ops.push({ op: 'cas', key: patientKey, expected: target, ex, value: patient });
    async function commit(): Promise<CatacombsBossResult<CatacombsHeal>> {
        if (!kv.compareSetMany) return refuse(503, 'unavailable', 'Healing is unavailable. No chakra was spent.');
        if (!catacombsRunLive(run, now()) || !await kv.compareSetMany(ops)) return changed();
        return { ok: true, target: targetSlug, restored, cost, chakraLeft: left - cost };
    }
    const strict = { failClosed: true };
    if (self) return lock(payerKey, commit, strict);
    const [first, second] = payerKey < patientKey ? [payerKey, patientKey] : [patientKey, payerKey];
    return lock(first, () => lock(second, commit, strict), strict);
}
