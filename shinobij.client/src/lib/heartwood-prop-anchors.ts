// The foot sits above the painted contact shadow inside each transparent cutout.
export const heartwoodPropAnchors = {
    'lean-cedar': [0.502, 0.921],
    'sacred-cedar': [0.505, 0.958],
    'rootbound-ledge': [.448,.91],
    'torii': [0.5, 0.9814],
    'lantern': [0.5, 0.98],
    'stump': [0.399, 0.913],
    'shrine': [0.50, 0.978],
    'watchhouse': [0.5, 0.96],
    'ferns': [0.479, 0.905],
    'cedar': [0.509, 0.921],
    'grove-cedar': [0.358, 0.917],
    // Forest canopy and edge cutouts.
    'pillar-cedar': [0.692, 0.938],
    'storm-cedar': [0.27, 0.939],
    'dome-cedar': [0.505, 0.936],
    'cedar-sapling': [0.417, 0.94],
    'snag': [0.575, 0.937],
    'wood-ferns': [0.394, 0.934],
    'huckleberry': [0.409, 0.94],
} as const;

export const heartwoodToriiPosts = [0.0935, 0.9039] as const;
export const heartwoodShadowPlate = { offset:-14, cells:40, file:'precinct-shadows-v1.webp?v=f5dbb750' } as const;
