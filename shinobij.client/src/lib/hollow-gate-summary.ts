import type { Character, HollowGateShrineRun } from '../types/character';
import { hollowGateRunMaxFloor } from './hollow-gate-variant';

export function hollowGateRunSummary(character: Character | null, run: HollowGateShrineRun | null, fatalTrapIndex?: number): string {
    if (!character || !run) return '';
    const count = (...kinds: string[]) => run.tiles.filter((t, i) => i !== fatalTrapIndex && t.resolved && kinds.includes(t.kind)).length;
    const rift = run.variant?.id.startsWith("rift-");
    const prison = run.wanderers?.[0]?.sluices;
    const device = run.wanderers?.[0]?.device;
    const hunters = run.wanderers?.filter(n => n.spent && ['bandit', 'night-ninja', 'patrol'].includes(n.role)).length ?? 0;
    return [
        `Floor reached: ${run.floor} / ${hollowGateRunMaxFloor(run)}`,
        `Offering chests opened: ${count('chest')}`,
        `${rift ? 'Rift sentries' : device ? 'Sentries' : prison ? 'Spirits' : 'Hollow Hounds'} defeated: ${Math.max(0, count('battle', 'elite') - hunters)}`,
        ...(run.wanderers ? [`Hunters defeated: ${hunters}`, `Traveler gifts: ${run.wanderers.filter(n => n.spent && ['medic', 'wayfarer'].includes(n.role)).length}`] : []),
        device ? `Devices used: ${device.used.length} / ${device.sites.length}` : prison ? `Floodgates opened: ${prison.opened.length} / ${prison.wheels.length}` : `${rift ? 'Companion encounters cleared' : 'Pet-duel Hounds defeated'}: ${count('pet_battle')}`,
        `Tile Seals claimed: ${count('tile_game')}`,
        `Hidden Chambers: ${count('shrine')}`,
        `Keeper blessings: ${count('npc')}`,
        `Traps survived: ${count('trap')}`,
        `HP remaining: ${fatalTrapIndex === undefined ? character.hp : 0} / ${character.maxHp}`,
    ].join('\n');
}
