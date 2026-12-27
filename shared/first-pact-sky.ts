import { isWorldNight } from './world-phase.js';
import { resolveSectorWeather, WEATHER_ELEMENTS, type SectorWeather, type SectorWeatherBiome } from './sector-weather.js';
import { isNightOnlyWildPet, NIGHT_PET_NIGHT_WEIGHT } from './night-pets.js';

/**
 * The sky over the six roads. The hour and the weather come from the same world
 * clock as the rest of the game, so the server and the map always agree.
 */
const climates: readonly SectorWeatherBiome[] = ['forest', 'forest', 'central', 'volcano', 'central', 'snow', 'central'];
/** Outside the numbered world sectors, so no clan's weather reaches the old roads. */
const SKY_SECTOR = 9_000;

export type JourneySky = { night: boolean; weather: SectorWeather; name: string; favors?: string };

const names: Record<SectorWeather, string> = {
    clear: 'Clear sky', rain: 'Rain', ashfall: 'Ashfall', thunderstorm: 'Thunderstorm', tornado: 'High wind', desertHaze: 'Heat haze',
};

export const journeyClimate = (district: number) => climates[Math.max(0, Math.min(climates.length - 1, district))];

export function journeySky(district: number, now: number): JourneySky {
    const at = Math.max(0, Math.min(climates.length - 1, district));
    const weather = resolveSectorWeather(climates[at], SKY_SECTOR + at, now);
    const snow = climates[at] === 'snow' && weather === 'rain';
    return { night: isWorldNight(now), weather, name: snow ? 'Snowfall' : names[weather],
        favors: WEATHER_ELEMENTS[weather].positiveElement || undefined };
}

/** Animals out in rain, wind or ash are this many times likelier to be the one you meet. */
export const WEATHER_PET_WEIGHT = 2;

/**
 * Who is about under this sky. Rarity is already drawn; the sky only decides
 * which species of that rarity shows up. Night animals sleep through the day
 * unless the ground is a cave, or nothing else lives there.
 */
export function speciesUnderSky<T extends { id: string; element?: string }>(pool: readonly T[], sky: JourneySky, cave: boolean): T[] {
    const awake = sky.night || cave ? pool : pool.filter(pet => !isNightOnlyWildPet(pet.id));
    return (awake.length ? awake : pool).flatMap(pet => {
        const weight = (sky.night && isNightOnlyWildPet(pet.id) ? NIGHT_PET_NIGHT_WEIGHT : 1)
            * (!cave && sky.favors && pet.element === sky.favors ? WEATHER_PET_WEIGHT : 1);
        return Array.from({ length: weight }, () => pet);
    });
}

/** Elders are larger, older animals of the same species. They stand three levels above their ground, and pay for it. */
export const ELDER_PERCENT = 3;
export const ELDER_LEVELS = 3;
export const ELDER_SCALE = 1.32;

type SkyVisit = { elders?: readonly number[]; colors?: readonly number[] };
/** What to call the animal in this slot: an elder, a chromatic one, or simply its species. */
export function wildTitle(name: string, slot: number, visit?: SkyVisit) {
    return (visit?.colors?.includes(slot) ? 'Chromatic ' : '') + (visit?.elders?.includes(slot) ? 'Elder ' : '') + name;
}

/** Each meadow keeps a separate set of animals for the day and for the night. */
export const meadowKey = (area: string, night?: boolean) => night ? area + '@night' : area;
