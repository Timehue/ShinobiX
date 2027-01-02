// Wing tips, head plumes and the tail fan work together as a single
// silhouette. Values are in feather lengths and head-paint units. None of
// these changes move the wrist, talons, beak hinge or the base of the tail.
// Each row gives breast girth, sweep of the outer primaries, tip upturn,
// crown height, spread of the two temple vanes, middle and outer tail reach.
const shapes = {
    "standard-3":     [1.00,  .03,  .12,  29, 20,  .89,  .88], // Forest Hawk
    "rare-3":         [ .93,  .19,  .41,  18, 23, 1.12,  .84], // Sky Falcon
    "rare-27":        [ .96, -.07, -.12,  86, 19, 1.39,  .91], // Pyre Kestrel
    "rare-35":        [ .93,  .07,  .46, 122, 24,  .88, 1.23], // Cyclone Harrier
    "rare-36":        [1.04, -.03,  .03,  31, 51,  .91, 1.09], // Zephyr Osprey
    "rare-44":        [1.14, -.13,  .03,   9, 60,  .83,  .86], // Arc Buzzard
    "legendary-1":    [1.06,  .18,  .47,  85, 62, 1.08, 1.31], // Tempest Hawk
    "legendary-21":   [1.16, -.04,  .29, 113, 44, 1.24,  .78], // Storm Roc
    "starter-wind":   [1.09, -.13, -.03,  28, 12,  .79,  .68],
    "starter-wind-r": [1.03,  .03,  .32,  55, 34, 1.04, 1.08],
    "starter-wind-l": [1.18,  .12,  .54, 100, 73, 1.23, 1.34],
    "standard-7":     [ .99,  .01,  .07,  46, 22, 1.03,  .91], // Ashen Crow
    "rare-7":         [1.08, -.09,  .07,  15, 42, 1.21,  .91], // Ashwing Raven
    "legendary-10":   [1.11,  .12,  .33,  74, 70,  .91, 1.34], // Void Raven
    "standard-38":    [ .93, -.03,  .22,   0,  0, 1.62,  .91], // Kite Magpie
    "standard-10":    [1.12, -.14, -.13,   0,  0,  .75,  .81], // Pine Owl
    "rare-10":        [1.06, -.06,  .23,   0,  0,  .91,  .87], // Silver Owl
    "standard-44":    [1.14, -.14,  .21,   0,  0,  .81,  .72], // Zap Quail
    "standard-43":    [ .96, -.02,  .08,  64, 18, 1.09,  .72], // Storm Shrike
    "standard-35":    [1.13, -.16,  .19,  45, 31,  .82,  .97], // Breeze Finch
    "standard-36":    [ .93,  .16,  .46,  21, 11,  .88, 1.17], // Dust Swift
    "standard-37":    [ .95,  .11,  .05,  24, 27,  .82, 1.32], // Cliff Swallow
    "standard-39":    [1.07, -.08,  .16,   8, 16, 1.16,  .79], // Glide Sparrow
    "standard-14":    [1.01,  .03,  .18,  21, 18,  .94,  .92], // White Crane
    "rare-14":        [ .95, -.12, -.14,  51, 28, 1.24, 1.08], // Pearl Crane
    "legendary-14":   [1.12,  .14,  .43,  83, 49, 1.11, 1.29], // Ancient Crane
    "standard-33":    [ .93,  .01, -.17,  -8, 14, 1.08,  .86], // Reed Heron
    "standard-17":    [ .97,  .08,  .08,  46, 32,  .93, 1.07], // Storm Gull
    "rare-17":        [1.03, -.04, -.06,  65, 36, 1.23,  .86], // Stormfin Gull
    "rare-33":        [ .92,  .09,  .04,  18, 17, 1.24,  .94], // Brine Cormorant
    "rare-37":        [ .92,  .16,  .28,  21, 28,  .91, 1.29], // Gust Tern
    "rare-38":        [1.11, -.23,  .02,  79, 14,  .72,  .68], // Squall Plover
    "rare-39":        [1.08,  .25,  .28,  15, 46,  .84,  .91], // Drift Albatross
    "legendary-6":    [1.04,  .11,  .29,   0,  0, 1.00, 1.00],
    "legendary-16":   [1.17, -.04,  .13,   0,  0, 1.00, 1.00],
    "mythic-5":       [1.09,  .09,  .47,   0,  0, 1.00, 1.00],
    "mythic-10":      [1.08,  .16,  .56,   0,  0, 1.00, 1.00],
};

export function plumage(id) {
    const [breast, sweep, upturn, height, spread, middle, outer] = shapes[id];
    return { breast, sweep, upturn, height, spread, middle, outer };
}
