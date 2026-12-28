import { journeyDistance, type JourneyArea, type Tile } from '../../../../shared/first-pact-journey-world';
import { walkingDirections } from '../../../../shared/first-pact-path';
import { scaleByName, wildSpeciesName } from '../../../../shared/first-pact-meadows';
import { PET_TACTICS_IDENTITIES } from '../../../../shared/pet-tactics-catalog';
import { SHOWDOWN_ELEMENT_BEATS } from '../../../../shared/pet-showdown-contract';
import type { JourneyChoice } from '../../../../shared/first-pact-journey';
import type { Pet } from '../../types/pet';

/** Use the same species and affinity chart as the battle, including for loans. */
export function journeySpecies(template: string) {
    const row = PET_TACTICS_IDENTITIES.find(([id]) => id === template);
    if (!row) return;
    const [, name, element, rarity, role] = row;
    const weakTo = Object.keys(SHOWDOWN_ELEMENT_BEATS).find(key => SHOWDOWN_ELEMENT_BEATS[key] === element);
    return { name, element, rarity, role, weakTo, strongAgainst: SHOWDOWN_ELEMENT_BEATS[element] };
}

/** Carried pets plus the Sanctuary companions the server named. A carried pet wins over its stored copy.
 * A stored one brings only its looks and levels, enough for a portrait and a battle model. */
export function journeyPets(carried: readonly Pet[] | undefined, choices: readonly JourneyChoice[] = []): Pet[] {
    const pets = new Map((carried ?? []).map(pet => [pet.id, pet]));
    for (const { look, realLevel = 1, cap = 100 } of choices) if (look && !pets.has(look.id)) {
        pets.set(look.id, { rarity: 'standard', level: realLevel, xp: 0, maxLevel: cap, hp: 0, attack: 0, defense: 0, speed: 0,
            jutsus: [], unlockedForPve: false, ...look } as Pet);
    }
    return [...pets.values()];
}

// Use the server's catalog species even for a legacy instance ID. A starter's
// explicit stage takes precedence over rarity on both the road and the 3D view.
export function journeyPetArt(choice: JourneyChoice, pets?: readonly Pick<Pet,'id'|'rarity'|'evolutionStage'>[]) {
    const owned = choice.owned ? pets?.find(p => 'owned:' + p.id === choice.key) : undefined;
    const rarity: Pet['rarity'] = owned?.rarity ?? (choice.rarity === 'mythic' || choice.rarity === 'legendary' || choice.rarity === 'rare' ? choice.rarity : 'standard');
    return { id: choice.species, templateId: choice.species, name: choice.name, rarity, evolutionStage: owned?.evolutionStage };
}

export function companionSize(species: string) {
    return Math.min(.82, Math.max(.46, scaleByName[wildSpeciesName(species) ?? ''] ?? .68));
}

function beside(area: JourneyArea, mask: Uint8Array, [x,y]: Tile, avoid?: Tile): Tile {
    // Prefer a free shoulder at a doorway. Never put paws on the other side
    // of a wall or over a resident when there is room on the near side.
    for (const [dx,dy] of [walkingDirections.left, walkingDirections.right, walkingDirections.up, walkingDirections.down]) {
        const tile: Tile = [x + dx, y + dy];
        if (tile[0] < 0 || tile[0] >= area.width || !mask[tile[1] * area.width + tile[0]]) continue;
        if (avoid && !journeyDistance(avoid, tile)) continue;
        if (!area.sites.some(s => !journeyDistance(s.paint ?? s.tile, tile))) return tile;
    }
    return [x, y];
}

/** One stride behind, using the traveler's actual route around corners. A
 * blocked step or a canceled tap never advances the companion independently. */
export function journeyFollower() {
    let last: { area: string; species: string; player: Tile; start: Tile; end: Tile; angle: number } | undefined;
    return function pose(area: JourneyArea, mask: Uint8Array, species: string, player: Tile,
        from: Tile | undefined, phase: number) {
        if (!last || last.area !== area.id || last.species !== species ||
            (journeyDistance(last.player, player) && (!from || journeyDistance(last.player, from)))) {
            const spawn = beside(area, mask, from ?? player, from ? player : undefined);
            last = { area: area.id, species, player: from ?? player, start: spawn, end: spawn,
                angle: Math.atan2(player[0] - spawn[0], player[1] - spawn[1]) };
        }
        if (journeyDistance(last.player, player)) {
            last.start = last.end;
            last.end = last.player;
            last.player = player;
            last.angle = Math.atan2(last.end[0] - last.start[0], last.end[1] - last.start[1]);
        }
        const t = from ? phase : 1;
        const [x, y] = last.start;
        const dx = last.end[0] - x, dy = last.end[1] - y;
        const passing = !journeyDistance(last.start, player);
        const offset = passing ? Math.sin(t * Math.PI) * .36 : 0;
        return {
            x: x + dx * t - dy * offset, y: y + dy * t + dx * offset,
            moving: t < 1 && !!(dx || dy), angle: last.angle,
        };
    };
}
