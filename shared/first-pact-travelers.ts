import type { PlayerModel, StarterWorldModel } from './player-model-ref.js';

export type RoadTraveler = {
    name: string; x: number; y: number; busy: boolean;
    facing: 'left'|'right'|'up'|'down'; playerModel?: PlayerModel; starterWorldModel?: StarterWorldModel;
};
export type RoadRoster = { area: string; travelers: RoadTraveler[] };
