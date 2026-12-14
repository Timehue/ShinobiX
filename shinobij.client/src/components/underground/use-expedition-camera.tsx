import { useMemo, useState } from 'react';
import { exploredCenter, followCamera, frameEncounter } from './projection';
import type { ScenePlan } from './architecture';

/** Both zoom levels keep the character and their next step in reach. */
export function useExpeditionCamera(view: { width: number; height: number }, plan: Pick<ScenePlan, 'tiles' | 'width' | 'rooms' | 'known'>,
    x: number, y: number, landmark?: { x: number; y: number }, hall = false, boss = -1) {
    const [wide, setWide] = useState(false);
    const { tiles, width, known, rooms } = plan;
    const center = useMemo(() => wide ? exploredCenter(tiles, width, known) : undefined, [wide, tiles, width, known]);
    const id = tiles[y * width + x]?.roomId;
    const room = id == null ? undefined : rooms.get(id);
    const camera = useMemo(() => {
        const viewCamera = followCamera({ w: view.width, h: view.height }, x, y, room, wide, center, landmark, hall);
        return wide ? viewCamera : frameEncounter(viewCamera, x, y, width, boss, hall);
    }, [view.width, view.height, x, y, room, wide, center, landmark, hall, width, boss]);
    const zoom = <button type="button" className="scene-zoom" aria-label={wide ? 'Zoom in on chamber' : 'Zoom out to explored rooms'}
        title={wide ? 'Zoom in' : 'Zoom out'} onClick={() => setWide(prev => !prev)}>
        <svg viewBox="0 0 24 24" width="22" height="22" stroke="currentColor" strokeWidth="1.8" fill="none" aria-hidden="true">
            <circle cx="10" cy="10" r="7" /><path d="m15 15 6 6M6 10h8" />{wide && <path d="M10 6v8" />}
        </svg>
    </button>;
    return { camera, zoom };
}
