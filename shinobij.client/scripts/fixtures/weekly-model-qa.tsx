import { useState } from 'react';
import { createRoot } from 'react-dom/client';
import '../../src/index.css';
import { SectorWeeklyBossActor } from '../../src/components/SectorWeeklyBossActor';
import { wandererAvatar } from '../../src/lib/wanderer-art';
import { weeklyBossFigure } from '../../src/lib/weekly-boss-art';

const selection = new URLSearchParams(location.search).get('portrait');
const portrait = selection === 'canonical' ? wandererAvatar('hollow-warden')
    : selection === 'public' ? '/portraits/hollow-warden.webp'
    : selection === 'custom' ? '/portraits/weekly-visitor.webp' : undefined;

export function WeeklyEncounter() {
    const [player, move] = useState(9 * 12 + 9);
    const [engagements, count] = useState(0);
    return <>
        <button onClick={() => move(12 + 1)}>Move northwest</button>
        <button onClick={() => move(9 * 12 + 9)}>Move southeast</button>
        <output data-testid="engagements">{engagements}</output>
        <div className="pixel-map" style={{ position: 'relative', width: 'min(92vw, 640px)', aspectRatio: '1', height: 'auto' }}>
            <SectorWeeklyBossActor biome="forest" playerIndex={player} name="Hollow Warden" portrait={portrait}
                figure={weeklyBossFigure(selection ?? '')}
                onEngage={() => count(value => value + 1)} />
        </div>
    </>;
}

createRoot(document.getElementById('root')!).render(<WeeklyEncounter />);
