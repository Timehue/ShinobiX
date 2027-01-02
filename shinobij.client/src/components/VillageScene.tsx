import { useEffect, useRef, useState } from 'react';
import type { Screen } from '../types/core';
import type { Character } from '../types/character';
import type { VillageThumbKey } from '../lib/facility-thumbs';
import { villageOutskirtsSectorNumber } from '../data/sectors';
import { setSectorTravelIntent } from '../lib/sector-return';
import { preloadScreen } from '../lib/screen-preload';
import { prefersReducedMotion, isLowEndMobile } from '../lib/device-tier';
import { setVillageView } from '../lib/village-view';
import type { WalkController } from '../../../prototypes/frostfang/atlas/game.js';
import '../styles/village-walk.css';

type Destination = { id: string; name: string; action: () => void };
type Props = {
    place: VillageThumbKey | 'central' | 'sunscar';
    character: Character;
    destinations: readonly Destination[];
    setScreen: (screen: Screen) => void;
    paused?: boolean;
    fallback: () => void;
};

// Only the walking view loads the scene, and only the current scene can
// request a destination. Its actions are the existing menu callbacks.
export function VillageScene(props: Props) {
    const { place, character: { name: player }, paused = false } = props;
    const host = useRef<HTMLDivElement>(null);
    const controller = useRef<WalkController | null>(null);
    const current = useRef(props);
    const [arrival, setArrival] = useState<{ terrain: string; landmark: string; subtitle: string } | null>(null);
    const [attempt, setAttempt] = useState(0);
    const [status, setStatus] = useState<'loading' | 'ready' | 'error'>('loading');
    useEffect(() => {
        current.current = props;
        controller.current?.pause(paused);
    });
    useEffect(() => {
        const element = host.current;
        if (!element) return;
        const lifetime = new AbortController();
        const { signal } = lifetime;
        const open = (id: string) => {
            if (signal.aborted || current.current.paused) return;
            const { destinations, setScreen, character: { village } } = current.current;
            if (id === 'settings') return setScreen('settings');
            if (id === 'world-map' || id === 'gate') {
                // The festival occupies a World Map point with no playable outskirts.
                if (id === 'gate' && place !== 'sunscar') {
                    // WorldMap consumes this once and runs its normal travel checks.
                    const sector = place === 'central' ? 46 : villageOutskirtsSectorNumber(village);
                    setSectorTravelIntent(player, sector);
                }
                return setScreen('worldMap');
            }
            destinations.find(entry => entry.id === id)?.action();
        };
        function unavailable() {
            if (signal.aborted) return;
            lifetime.abort();
            controller.current = null;
            setStatus('error');
        }
        async function start() {
            const { mountGameVillage } = await import('../lib/walkable-village');
            if (signal.aborted) return;
            const names = Object.fromEntries(current.current.destinations.map(item => [item.id, item.name]));
            if (!element) return;
            const scene = await mountGameVillage(element, current.current.character, {
                place, names, signal, open,
                onArrival: art => { if (!signal.aborted) setArrival(art); },
                // The gate opens straight onto the world, so its map loads on the walk there.
                nearGate: () => {
                    preloadScreen('worldMap');
                    if (place !== 'sunscar') void import('../lib/continuous-world-client').then(world => world.loadContinuousWorld()).catch(() => {});
                },
                reduced: prefersReducedMotion(), lite: isLowEndMobile(), onError: unavailable,
            }, () => current.current.character);
            if (signal.aborted) return;
            controller.current = scene;
            scene.pause(!!current.current.paused);
            setStatus('ready');
        }
        start().catch(unavailable);
        return () => {
            lifetime.abort();
            controller.current = null;
        };
    }, [place, player, attempt]);
    if (status === 'error') return <div className="card" role="alert">
        <p>The village couldn’t load. You can still reach every destination from the menu.</p>
        <button type="button" onClick={() => { setStatus('loading'); setAttempt(n => n + 1); }}>Retry village</button>
        <button type="button" onClick={() => { setVillageView('menu'); props.fallback(); }}>Use Classic menu</button>
    </div>;
    return <div className="village-walk-frame" aria-busy={status === 'loading'}>
        <div ref={host} className="village-walk-surface" tabIndex={-1} />
        {status === 'loading' && <div className="village-walk-load" role="status" data-place={place}>
            {arrival && <>
                <img className="village-arrival-scenery" src={arrival.terrain} alt="" />
                <img className="village-arrival-seal" src={arrival.landmark} alt="" />
            </>}
            <strong>Entering {place === 'sunscar' ? 'Sunscar Festival' : place === 'central' ? 'Central' : props.character.village}…</strong>
            {arrival && <small>{arrival.subtitle}</small>}
            <span>{place === 'sunscar' ? 'Tap a building to visit or tap the track to follow the pets.' : 'Tap a building or open Destinations to find your way.'}</span>
            <button type="button" onClick={() => { setVillageView('menu'); props.fallback(); }}>Use Classic menu</button>
        </div>}
    </div>;
}
