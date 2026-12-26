// One cached sheet for the five rooms. The board supplies each piece's state and color.
export const trialArt = new URL('../assets/elemental-trials.svg', import.meta.url).href + '#';

export const guardians = {
    Fire: {
        name: 'Kiln Keeper', art: '/underground/kiln-keeper-v1.webp',
        alt: 'The Kiln Keeper wearing a gold-mended fox mask between two furnaces',
        story: 'The last smith left two fires burning. One tempered the village bells. The other kept the mountain asleep. When the forge fell silent, a fox curled up in the ashes and took the next watch.',
        figure: 'kiln-record', panel: 'kiln-panel', room: 'forge', back: 'Back to hall', finish: 'Break seal',
    },
    Water: {
        name: 'Bell Heron', art: '/underground/bell-heron-v1.webp',
        alt: 'An ivory heron wearing an indigo mantle and a bronze bell',
        story: 'When the shrine sank, the ferrymen took its bell ashore. Every dawn they found it wet. On the seventh morning they followed a trail of white feathers back to the pier.',
        figure: 'heron-record', panel: 'tide-panel', room: 'shrine', back: 'Back', finish: 'Land at pier',
    },
    Wind: {
        name: 'Gale Abbot', art: '/underground/gale-abbot-v1.webp',
        alt: 'The white-maned Gale Abbot with a feather fan and a flowing red scarf',
        story: 'When the last bridge fell, the novices tied their prayer flags together. The Abbot sat on the far cliff and held his fan still until the youngest had crossed.',
        figure: 'abbot-record', panel: 'gale-panel', room: 'monastery', back: 'Back', finish: 'Seal climb',
    },
    Earth: {
        name: 'Vault Mason', art: '/underground/vault-mason-v1.webp',
        alt: 'A stone tortoise carrying a miniature fortress among the pines on its shell',
        story: 'The three houses argued over who would hold the mountain pass. When the earth shook, the Mason took all three roofs on his back. At dusk you can still hear the supper bells ringing together.',
        figure: 'abbot-record mason-record', panel: 'gale-panel mason-panel', room: 'fortress', back: 'Leave', finish: 'Seal chamber',
    },
    Lightning: {
        name: 'Thunder Lynx', art: '/underground/thunder-lynx-v1.webp',
        alt: 'The white Thunder Lynx crowned with three red drums',
        story: 'During the flood, the valley heard three drums above the rain. Each time a family reached the temple steps, one more drum fell quiet. By dawn the Lynx was asleep and every lantern in the valley had gone out.',
        figure: 'abbot-record lynx-record', panel: 'gale-panel storm-panel', room: 'temple', back: 'Leave', finish: 'Seal circuit',
    },
} as const;
export type TrialElement = keyof typeof guardians;
