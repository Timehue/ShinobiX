import { migrationLastText, useBeastMigration } from '../lib/use-beast-migration';
import { merchantWait } from '../lib/use-merchant-run';
import { MissionArt } from './MissionArt';

/**
 * The Mission Hall's line on the Beast migration: where the herd is, which way
 * it is heading, what is in it, and what this player has left to do. The stalk
 * itself is played from the herd on the sector board
 * (components/SectorBeastMigration.tsx).
 */
export function BeastMigrationCard({ playerName, onOpenMap }: { playerName: string; onOpenMap: () => void }) {
    const { migration } = useBeastMigration(playerName);
    if (!migration) return null;
    const { me, thrown } = migration;
    const last = migrationLastText(migration);
    const waiting = thrown?.open ? `The ${thrown.beast.name} you threw at is waiting for you in sector ${thrown.sector}.` : '';
    if (migration.status !== 'walking') {
        // A herd that has gone is shown only to those who went after it.
        if (!last && !waiting) return null;
        return <div className="mh-fetch-card" data-migration-card={migration.status}>
            <MissionArt name="beast-migration" />
            <div className="mh-fetch-info">
                <strong>Beast migration</strong>
                <span className="mh-fetch-meta">The herd has left the wilds.</span>
            </div>
            <span className="hint">{waiting || last}</span>
            {waiting && <div className="mh-fetch-actions"><button type="button" onClick={onOpenMap}>Open the world map</button></div>}
        </div>;
    }
    return <div className="mh-fetch-card" data-migration-card="walking">
        <MissionArt name="beast-migration" />
        <div className="mh-fetch-info">
            <strong>Beast migration</strong>
            <span className="mh-fetch-meta">
                A herd of wild beasts is in sector {migration.sector} for about {merchantWait(migration.leavesInMs)}.
                {migration.next ? ` It is heading for sector ${migration.next}.` : ' After that it leaves the wilds.'}
            </span>
        </div>
        <div className="mh-fetch-progress-wrap">
            <div className="mh-fetch-progress-label"><span>Sector {migration.stop} of {migration.stops} on its way</span></div>
            <div className="mission-progress"><span style={{ width: `${Math.round(100 * migration.stop / Math.max(1, migration.stops))}%` }} /></div>
        </div>
        <span className="hint">
            In the herd now: {migration.beasts.map((beast) => `${beast.name} (${beast.rarity})`).join(', ')}. Stalk one, and how well you read it decides how the fight to bind it opens.
            {migration.wary > 0 && ' Beasts have been spooked, so the whole herd is on edge.'}
        </span>
        <span className="hint">{waiting || (me.stalksLeft > 0 ? `You have ${me.stalksLeft} ${me.stalksLeft === 1 ? 'stalk' : 'stalks'} left on this migration.` : 'You have used every stalk on this migration.')}{last && ` ${last}`}</span>
        <div className="mh-fetch-actions">
            <button type="button" onClick={onOpenMap}>Open the world map</button>
        </div>
    </div>;
}
