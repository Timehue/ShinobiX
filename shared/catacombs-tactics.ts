// Both the encounter builder and the briefing read the same cadence.
export const catacombsTactics = {
    'ossuary-warden': { signature: { kind: 'muster', name: 'Muster the Dead', everyRounds: 4, firstRound: 4 }, warning: 'Defeat the warden before the guards rise, or save the guards for last.' },
    'gravedigger': { signature: { kind: 'entomb', name: 'Entomb', everyRounds: 4, firstRound: 3 }, warning: 'The chosen fighter must end the round more than two tiles from the boss.' },
    'shackled-abbot': { signature: { kind: 'shackle', name: 'Grave Chain', everyRounds: 3, firstRound: 2 }, warning: 'Stay within three tiles of your chained partner. Alone, finish within two tiles of your starting point.' },
    'lamp-eater': { signature: { kind: 'snuff', name: 'Snuff the Lamps', everyRounds: 3, firstRound: 2 }, warning: 'Finish within three tiles of the boss.' },
    'ash-palm-shinobi': { signature: { kind: 'leech', name: 'Ash Palm', everyRounds: 3, firstRound: 3 }, warning: 'End the round more than two tiles away to deny the boss healing.' },
    'hollow-choir': { signature: { kind: 'sunder', name: 'Sunder the Wards', everyRounds: 3, firstRound: 3 }, warning: 'Keep shields down during the song.' },
    'first-interred': { signature: { kind: 'toll', name: 'The Toll', everyRounds: 3, firstRound: 4 }, warning: 'Protect the weakest fighter. Each toll deals more damage.' },
    'pale-regent': { signature: { kind: 'death-mark', name: 'Death Mark', everyRounds: 3, firstRound: 2 }, warning: 'The marked fighter takes more damage. Move at least two tiles away from the boss.' },
    'doorless-king': { signature: { kind: 'exchange', name: 'Grave Exchange', everyRounds: 4, firstRound: 3 }, warning: 'The farthest fighter swaps places with the king. Choose who will take that position.' },
} as const;

export function catacombsBriefing(id: string) {
    return Object.hasOwn(catacombsTactics, id) ? catacombsTactics[id as keyof typeof catacombsTactics] : undefined;
}
