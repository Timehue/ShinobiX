import { mountVillage, type WalkOptions, type VillageFigure } from '../../../prototypes/frostfang/atlas/game.js';
import type { Character } from '../types/character';
import { isPlayerModel, starterModel } from './player-model';
import { terrainStarter } from './terrain-starter';
import { loadSectorModel } from './sector-model-manifest';
import { prefetchSectorPresentation, sectorPlayerGaitsOn, worldModelArtBase } from './sector-presentation';
import { villageOutfit } from './village-outfit';
import { villageAudioBus } from './game-audio';
import { villageProfile, villageScreen } from './village-guidance';
import { preloadScreen } from './screen-preload';
import { takeVillageEntrance } from './village-view';

async function equippedFigure(character: Character, signal: AbortSignal, lite: boolean) {
    const equipped = character.playerModel;
    if (!isPlayerModel(equipped)) return;
    // A direct visit can arrive before the shared world flags have resolved.
    if (!worldModelArtBase() || !sectorPlayerGaitsOn()) await prefetchSectorPresentation();
    const base = worldModelArtBase();
    if (base && sectorPlayerGaitsOn() && !signal.aborted) return villageOutfit(base, equipped, signal, lite);
}

// Streets, interiors and foreground outlines switch together once the
// equipped model is ready in every direction. Movement never waits for it.
async function villageFigure(character: Character, signal: AbortSignal, lite: boolean): Promise<VillageFigure | undefined> {
    const outfit = equippedFigure(character, signal, lite).catch(() => undefined);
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
        figure: villageFigure(character, options.signal, !!options.lite).catch(() => undefined),
    });
}
