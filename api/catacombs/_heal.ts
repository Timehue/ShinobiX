/**
 * A Healer heals between fights (owner ruling 2026-12-06): themselves, or a
 * teammate standing in the same room, at 1 chakra for every 5 HP restored.
 *
 * Chakra is the only limit. The run keeps what the Healer has spent this way on
 * their own row (`healChakraSpent`), against the chakra pool on their save, and
 * it does not come back during the run. Fights are not charged from it: every
 * fight still starts with the fighter's chakra full.
 *
 * Nothing here trusts the browser: the profession, the Healer's chakra pool and
 * the target's full health are read from the saves, and the room from the seed.
 */
import { CATACOMBS_HEAL_HP_PER_CHAKRA } from '../../shared/catacombs-professions.js';
import { catacombsRoomIds, catacombsTilesTouch } from '../../shared/catacombs-mobs.js';
import { sealFighters, type CatacombsBossFailure, type CatacombsBossResult } from './_boss-fight.js';
import {
    catacombsDepsOf,
    catacombsMemberHeld,
    catacombsRunHasMember,
    editCatacombsMember,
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

export async function healCatacombsMember(run: CatacombsRun, slug: string, targetSlug: string, deps: CatacombsDeps = {}): Promise<CatacombsBossResult<CatacombsHeal>> {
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
    const missingOf = (row: CatacombsMemberRow) => row.hp === undefined ? 0 : Math.max(0, maxHp - Math.floor(row.hp));

    // The Healer's row is charged first, under its lock, so two requests at once cannot spend the same chakra.
    let reserved = 0, restored = 0, spent = healer.healChakraSpent ?? 0, why = 'busy' as 'full-health' | 'no-chakra' | 'busy';
    await editCatacombsMember(run.id, slug, (row) => {
        if (row.leftAt || catacombsMemberHeld(row, clock())) return null;
        const left = Math.max(0, maxChakra - (row.healChakraSpent ?? 0));
        const missing = missingOf(self ? row : target);
        const restore = Math.min(missing, left * CATACOMBS_HEAL_HP_PER_CHAKRA);
        if (restore <= 0) { why = missing <= 0 ? 'full-health' : 'no-chakra'; return null; }
        reserved = Math.ceil(restore / CATACOMBS_HEAL_HP_PER_CHAKRA);
        spent = (row.healChakraSpent ?? 0) + reserved;
        if (self) restored = restore;
        return { ...(self ? healed(row, restore, maxHp) : row), healChakraSpent: spent };
    }, deps);
    if (!reserved) {
        if (why === 'no-chakra') return refuse(409, 'no-chakra', 'You have no chakra left to heal with in this run.');
        if (why === 'full-health') return refuse(409, 'full-health', self ? 'You are at full health.' : 'They are at full health.');
        return refuse(409, 'busy', 'You cannot heal right now.');
    }
    if (!self) {
        await editCatacombsMember(run.id, targetSlug, (row) => {
            if (row.leftAt || catacombsMemberHeld(row, clock())) return null;
            restored = Math.min(reserved * CATACOMBS_HEAL_HP_PER_CHAKRA, missingOf(row));
            return restored > 0 ? healed(row, restored, maxHp) : null;
        }, deps);
        // The teammate was healed by something else, or walked into a fight, in between: give back what was not used.
        const cost = Math.ceil(restored / CATACOMBS_HEAL_HP_PER_CHAKRA);
        if (cost < reserved) {
            const back = reserved - cost;
            await editCatacombsMember(run.id, slug, (row) => ({ ...row, healChakraSpent: Math.max(0, (row.healChakraSpent ?? 0) - back) }), deps);
            spent -= back;
        }
        if (!restored) return refuse(409, 'target-busy', 'They could not be healed just now. Nothing was spent.');
    }
    return { ok: true, target: targetSlug, restored, cost: Math.ceil(restored / CATACOMBS_HEAL_HP_PER_CHAKRA), chakraLeft: Math.max(0, maxChakra - spent) };
}
