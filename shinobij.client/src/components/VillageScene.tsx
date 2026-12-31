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
    place: VillageThumbKey | 'central';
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
    const [status, setStatus] = useState<'loading' | 'ready' | 'error'>('loading');
    useEffect(() => {
        current.current = props;
        controller.current?.pause(paused);
    });
    useEffect(() => {
        const element = host.current!;
        const lifetime = new AbortController();
        const { signal } = lifetime;
        const open = (id: string) => {
            if (signal.aborted || current.current.paused) return;
            const { destinations, setScreen, character: { village } } = current.current;
            if (id === 'settings') return setScreen('settings');
            if (id === 'world-map' || id === 'gate') {
                if (id === 'gate') {
                    // WorldMap consumes this once and runs its normal travel checks.
                    const sector = place === 'central' ? 46 : villageOutskirtsSectorNumber(village);
                    setSectorTravelIntent(player, sector);
                }
                return setScreen('worldMap');
            }
            destinations.find(entry => entry.id === id)?.action();
        };
        async function start() {
            const { mountGameVillage } = await import('../lib/walkable-village');
            if (signal.aborted) return;
            const names = Object.fromEntries(current.current.destinations.map(item => [item.id, item.name]));
            const scene = await mountGameVillage(element, current.current.character, {
                place, names, signal, open,
                // The gate opens straight onto the world, so its map loads on the walk there.
                nearGate: () => {
                    preloadScreen('worldMap');
                    void import('../lib/continuous-world-client').then(world => world.loadContinuousWorld()).catch(() => {});
                },
                reduced: prefersReducedMotion(), lite: isLowEndMobile(),
            });
            if (signal.aborted) return;
            controller.current = scene;
            scene.pause(!!current.current.paused);
            setStatus('ready');
        }
        start().catch(() => {
            if (signal.aborted) return;
            lifetime.abort();
            setStatus('error');
        });
        return () => {
            lifetime.abort();
            controller.current = null;
        };
    }, [place, player]);
    if (status === 'error') return <div className="card" role="alert">
        <p>The village couldn’t load. You can still reach every destination from the menu.</p>
        <button type="button" onClick={() => { setVillageView('menu'); props.fallback(); }}>Use Classic menu</button>
    </div>;
    return <div className="village-walk-frame" aria-busy={status === 'loading'}>
        <div ref={host} className="village-walk-surface" />
        {status === 'loading' && <div className="village-walk-load" role="status">
            <span>Entering {place === 'central' ? 'Central' : props.character.village}…</span>
            <button type="button" onClick={() => { setVillageView('menu'); props.fallback(); }}>Use Classic menu</button>
        </div>}
    </div>;
}
