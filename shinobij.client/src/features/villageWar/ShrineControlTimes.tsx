import type { CampaignObjective } from '../../../../shared/village-war-campaign';
import './shrine-control-times.css';

function duration(ms: number) {
    const seconds = Math.max(0, Math.floor(ms / 1000));
    return `${Math.floor(seconds / 3600)}h ${Math.floor(seconds / 60) % 60}m ${seconds % 60}s`;
}
export function ShrineControlTimes({ objective, villages }: { objective: CampaignObjective; villages: string[] }) {
    const times = villages.map(village => Math.max(0, objective.controlTimeMs?.[village] ?? 0));
    const total = times.reduce((sum, ms) => sum + ms, 0);
    return <div className="shrine-control-times" role="group" aria-label="Uncontested control time">
        {villages.map((village, index) => <span key={village}>
            <strong>{village}</strong> {duration(times[index])}
            <i aria-hidden="true"><b style={{ width: `${total ? 100 * times[index] / total : 0}%` }} /></i>
        </span>)}
    </div>;
}
