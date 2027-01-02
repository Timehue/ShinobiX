import { createContext, useState } from 'react';

// Battle controls and the stage render through portals, including paired duels.
export const JourneySpriteView = createContext(false);

const keys = {
    running: 'firstPact.pace', wide: 'firstPact.wideView', companion: 'firstPact.follower',
    trail: 'firstPact.trail', hints: 'firstPact.hints', sprites: 'firstPact.sprites',
};
type Option = keyof typeof keys;

function preferences() {
    const read = (name:Option) => {
        try { return localStorage.getItem(keys[name]); }
        catch { return null; }
    };
    return { running:read('running') === 'run', wide:read('wide') !== 'off', sprites:read('sprites') === 'on',
        companion:read('companion') !== 'off', trail:read('trail') !== 'off', hints:read('hints') !== 'off' };
}

export function useJourneyOptions() {
    const [options, set] = useState(preferences);
    function toggle(name:Option) {
        const value = !options[name];
        set(previous => ({ ...previous, [name]:value }));
        try {
            localStorage.setItem(keys[name], name === 'running' ? value ? 'run' : 'walk' : value ? 'on' : 'off');
        } catch { /* Settings still apply to this visit. */ }
    }
    return { ...options, toggle };
}
export type FieldOptions = ReturnType<typeof useJourneyOptions>;
