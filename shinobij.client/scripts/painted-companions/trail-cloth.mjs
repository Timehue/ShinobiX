// Some profile paintings show only the narrow edge of the scarf, or a
// toe with the claw already painted on it. Unfold a matching cloth study
// over the knot and pleats. Use separate hair and horn on sculpted digits.
// Values are the scarf, coat, toe, nail and (optional) ankle binding tiles.
const outfit = new Map(Object.entries({
    "legendary-24": [8],
    "standard-24": [7], "legendary-0": [6], "standard-25": [4], "standard-29": [0],
    "rare-25": [1], "standard-0": [4], "rare-0": [8], "legendary-2": [9],
    "standard-2": [6], "rare-12": [9], "rare-2": [7], "legendary-12": [8], "legendary-8": [1],
    "rare-32": [6], "legendary-23": [6], "legendary-26": [9], "mythic-15": [11],
    "legendary-5": [6], "mythic-12": [9], "mythic-13": [3],
    "standard-9": [0, 3], "rare-9": [2, 2], "rare-46": [1, 1, 11], "legendary-22": [7],
    "standard-21": [4, 6, 6, 11], "rare-21": [9, 7, 6, 11],
    "legendary-9": [11, 2, 5, 11], "legendary-13": [2, 6, 6, 11],
    "standard-4": [4, 0, 0, null, 0], "rare-4": [8, 8, 1, null, 3],
    "rare-30": [3, 2, 0, null, 1], "rare-34": [7, 5, 2, null, 0],
    "standard-12": [9, 5, 2, null, 1], "rare-15": [0, 3, 0, null, 2],
    "rare-40": [1, 0, 0, null, 2], "rare-41": [11, 6, 2, null, 3],
    "standard-23": [2, 1, 2, 10, 0], "rare-23": [6, 1, 2, 10, 3],
    "rare-28": [3, 3, 0, null, 1], "rare-43": [10, 4, 5, null, 2],
    "rare-45": [3, 2, 2, 10], "standard-49": [11, 5, 5, 10],
    "rare-49": [5, 0, 0, 11], "rare-47": [1, 9, 2, 10],
    "standard-46": [0, 5, 5, 11, 2], "rare-48": [9, 0, 0, 10, 3],
    "standard-47": [6, 5, 2, 10, 1], "standard-48": [10, 5, 5, 11, 1],
    "standard-15": [1, 3, 5, 10], "standard-40": [7, 2, 5, 10],
    "standard-41": [2, 4, 5, 10], "standard-42": [9, 2, 5, 10],
    "standard-26": [2, 2, 2, 10],
    "standard-1": [7, 6], "rare-1": [8, 5], "rare-42": [1, 5],
    "legendary-19": [8], "legendary-25": [2],
    "legendary-11": [8], "mythic-1": [9], "mythic-6": [6],
    "legendary-17": [2], "mythic-14": [4],
}));

export function trailCloth(id) {
    const info = outfit.get(id);
    if (!info) return;
    const [scarf, coat, toes, nail, binding] = info;
    return { scarf, coat, toes, nail, binding };
}
