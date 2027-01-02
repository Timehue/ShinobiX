import { mountVillage, type WalkOptions, type VillageFigure } from '../../../prototypes/frostfang/atlas/game.js';
import type { Character } from '../types/character';
import { isPlayerModel, starterModel } from './player-model';
import { terrainStarter } from './terrain-starter';
import { loadSectorModel } from './sector-model-manifest';
import { sectorPlayerGaitsOn, worldModelArtBase } from './sector-obstacles';
import { courtModel } from './residence-model';

// Streets and interiors share one figure. As in Home, an equipped travel
// sheet can arrive later without resetting the walk or delaying a visit.
async function villageFigure(character: Character): Promise<VillageFigure | undefined> {
    const equipped = character.playerModel;
    const base = worldModelArtBase();
    const outfit = base && sectorPlayerGaitsOn() && isPlayerModel(equipped)
        ? courtModel(base, equipped.assetId, equipped.version)('travel').then(page => page?.image)
        : undefined;
    const starter = starterModel(character.avatarImage || '', character.starterWorldModel);
    const art = terrainStarter(starter, character.name);
    if (!art) return;
    const { banks } = await loadSectorModel(art.folder, art.revision, 'high');
    return { banks, sheet: banks[0].idle.url, outfit };
}

export function mountGameVillage(host: HTMLElement, character: Character, options: Omit<WalkOptions, 'player' | 'figure'>) {
    return mountVillage(host, {
        ...options, player: character.name,
        // An unavailable model must not prevent entry to a village.
        figure: villageFigure(character).catch(() => undefined),
    });
}
