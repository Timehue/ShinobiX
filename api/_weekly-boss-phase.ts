import { AWAKEN_ROUND, TEMPEST_ROUND, weeklyStyle } from '../shared/weekly-boss-styles.js';
import type { EnemyJutsu } from './towers/_enemy-templates.js';

/** Keep the original id, cooldown, mastery, power and costs through both changes.
 * Matching the technique name leaves older sealed score attacks untouched. */
export function advanceWeeklySignature(kit: unknown, round: number, log: string[]) {
    if (round < AWAKEN_ROUND || !Array.isArray(kit)) return;
    const move = kit.find(j => j?.id?.startsWith('weekly-') && j.id.endsWith('-signature')) as EnemyJutsu | undefined;
    if (!move) return;
    const style = weeklyStyle(move.id.slice('weekly-'.length, -'-signature'.length));
    if (!style) return;
    const awakened = `Awakened ${style.signature}`;
    if (move.name === style.signature) {
        move.name = awakened;
        move.tags = [{ ...style.effect }];
        log.push(`${awakened} now ${style.tell}.`);
    }
    if (round >= TEMPEST_ROUND && move.name === awakened) {
        move.name = `${style.signature} Tempest`;
        move.method = 'AOE_BURST';
        move.burstRadius = style.radius;
        move.range = style.range + 1;
        log.push(`${move.name} reaches ${move.range} tiles and bursts within ${style.radius} of its target.`);
    }
}
