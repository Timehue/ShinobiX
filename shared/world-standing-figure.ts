import revision from './world-standing-revision.json';

/** Standing poses are cached on the game origin for a week. */
export function worldStandingFigureUrl(kind: string) {
    return '/world-figures/v1/' + kind + '.webp?v=' + revision;
}
