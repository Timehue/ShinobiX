import { woodlandPlant as plant } from './deepwood-scenery';

export const canopyToHeadlandWoodland = [
    // Sheltered cedars behind the bend still belong to the giant wood.
    plant('dome-cedar', -11.45, -3.17, 3.30),
    plant('cedar-sapling', -11.73, -1.40, 1.78),
    plant('grove-cedar', -10.57, -0.19, 3.64),
    plant('wood-ferns', -11.56, 0.52, 0.61),
    plant('lean-cedar', -11.62, 1.60, 3.31),
    plant('storm-cedar', -14.43, 8.59, 3.26),
    plant('huckleberry', -13.23, 8.24, 0.58),
    plant('pillar-cedar', -12.54, 9.28, 3.88),
    // The shoulders open between two projecting spurs on the way to the headland.
    plant('grove-cedar', -8.58, 1.23, 3.29),
    plant('cedar-sapling', -7.57, 2.32, 1.52),
    plant('lean-cedar', -4.75, 1.84, 3.36),
    plant('storm-cedar', -10.36, 8.64, 3.45),
    plant('wood-ferns', -9.45, 8.42, 0.57),
    plant('grove-cedar', -5.25, 9.25, 3.11),
    plant('lean-cedar', -3.65, 8.67, 2.96),
];

export const plateauToHeadlandWoodland = [
    // Short trees cling to the headland shoulder. The exposed crest between them stays open.
    plant('lean-cedar', 6.48, 18.86, 2.92),
    plant('wood-ferns', 5.58, 18.22, 0.56),
    plant('grove-cedar', 12.46, 19.82, 3.05),
    plant('cedar-sapling', 13.11, 21.52, 1.51),
    plant('storm-cedar', 5.51, 23.23, 3.30),
    plant('huckleberry', 6.36, 24.07, 0.62),
    plant('lean-cedar', 12.39, 24.78, 3.08),
    // On the long descent, the north wind leaves breaks in each roadside stand.
    plant('dome-cedar', 13.55, 28.32, 3.16),
    plant('grove-cedar', 6.30, 28.43, 3.33),
    plant('wood-ferns', 6.53, 29.77, 0.62),
    plant('lean-cedar', 4.63, 30.55, 3.14),
    plant('storm-cedar', 12.68, 33.48, 3.35),
    plant('cedar-sapling', 13.28, 34.54, 1.52),
    plant('huckleberry', 12.21, 34.83, 0.59),
    plant('grove-cedar', 6.52, 35.16, 3.27),
    plant('lean-cedar', 5.44, 37.72, 2.86),
    // Sunlit stone takes over near the summit and the old road from Heartwood.
    plant('storm-cedar', 13.52, 38.59, 3.04),
    plant('huckleberry', 12.67, 40.16, 0.58),
    plant('lean-cedar', 12.89, 42.47, 2.92),
    plant('cedar-sapling', 6.25, 42.82, 1.44),
];
