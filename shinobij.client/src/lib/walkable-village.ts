import { mountVillage, type WalkOptions, type VillageFigure } from '../../../prototypes/frostfang/atlas/game.js';
import type { Character } from '../types/character';
import { isPlayerModel, starterModel } from './player-model';
import { terrainStarter } from './terrain-starter';
import { loadSectorModel } from './sector-model-manifest';
import { sectorPlayerGaitsOn, worldModelArtBase } from './sector-obstacles';
import { courtModel } from './residence-model';
import { villageAudioBus } from './game-audio';
import { villageProfile, villageScreen } from './village-guidance';
import { preloadScreen } from './screen-preload';
import { takeVillageEntrance } from './village-view';

// Streets and interiors share one figure. As in Home, an equipped travel
// sheet can arrive later without resetting the walk or delaying a visit.
async function villageFigure(character: Character): Promise<VillageFigure | undefined> {
    const equipped = character.playerModel;
    const base = worldModelArtBase();
    const outfit = base && sectorPlayerGaitsOn() && isPlayerModel(equipped)
        ? courtModel(base, equipped.assetId, equipped.version)('travel').then(page => page?.image).catch(() => undefined)
        : undefined;
    const starter = starterModel(character.avatarImage || '', character.starterWorldModel);
    const art = terrainStarter(starter, character.name);
    if (!art) return;
    const { banks } = await loadSectorModel(art.folder, art.revision, 'high');
    return { banks, sheet: banks[0].idle.url, outfit };
}

export function mountGameVillage(
    host: HTMLElement,
    character: Character,
    options: Omit<WalkOptions, 'player' | 'figure' | 'audio' | 'profile' | 'nearDoor'>,
    current: () => Character = () => character,
) {
    return mountVillage(host, {
        ...options, player: character.name,
        entering: takeVillageEntrance(character.name, options.place === 'central' || options.place === 'sunscar' ? options.place : character.village),
        profile: options.place === 'sunscar' ? undefined : villageProfile(current, options.place),
        audio: villageAudioBus,
        nearDoor(id) {
            const screen = villageScreen(options.place, id);
            const c = current();
            if (screen && !options.signal.aborted) preloadScreen(screen, c.storyVillage || c.village);
        },
        // An unavailable model must not prevent entry to a village.
        figure: villageFigure(character).catch(() => undefined),
    });
}
