import { useState } from 'react';
import { createRoot } from 'react-dom/client';
import '../../src/index.css';
import { SectorWeeklyBossActor } from '../../src/components/SectorWeeklyBossActor';
import { wandererAvatar } from '../../src/lib/wanderer-art';

const mode = new URLSearchParams(location.search).get('portrait');
const portrait = mode === 'canonical' ? wandererAvatar('hollow-warden')
    : mode === 'public' ? '/portraits/hollow-warden.webp'
    : mode === 'custom' ? '/api/img?id=ai%3Aweekly-guest' : undefined;

export function WeeklyEncounter() {
    const [playerIndex, setPlayerIndex] = useState(53);
    const [engagements, setEngagements] = useState(0);
    return (
        <main>
            <button onClick={() => setPlayerIndex(13)}>Move northwest</button>
            <button onClick={() => setPlayerIndex(130)}>Move southeast</button>
            <output data-testid="engagements">{engagements}</output>
            <div className="pixel-map" style={{ position: 'relative', width: 'min(95vw, 75vh)', aspectRatio: '1', padding: 8 }}>
                <SectorWeeklyBossActor name="Hollow Warden" biome="shadow" portrait={portrait}
                    playerIndex={playerIndex} onEngage={() => setEngagements(count => count + 1)} />
            </div>
        </main>
    );
}

createRoot(document.getElementById('root')!).render(<WeeklyEncounter />);
