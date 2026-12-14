import { ExpeditionMeter } from '../../components/underground/ExpeditionUI';
import { GameArtIcon } from '../../components/GameArtIcon';
import type { CoastFloor } from '../../../../shared/coast-world-rules';
import { coastWalkLabel } from '../../lib/coast-run-floor';
import type { CoastExpeditionRunView } from '../../lib/coast-expedition-api';

/** The same approach can feel very different depending on the ground.
 * Tell the party what its first choice actually changed. */
const outcomes: Record<string, [string, string]> = {
    'emptied-garrison': ['The signal stayed dark. The alarm squad is still in the barracks.', 'The signal is burning. The alarm squad has mustered.'],
    'relay-ford': ['You have the pouch. The convoy has no warning.', 'The courier got through. The crew has laid tripwires.'],
    'antler-run': ['The shrine key opens a path around the snares.', 'The hunters have strung the approach with snares.'],
    'horned-rim-climb': ['You secured the ropes before the crew could rig the ledge.', 'The crew is waiting to cut the ropes on the ledge.'],
    'keelroot-descent': ['The lantern never arrived. The watch cannot see you.', 'The lantern reached the hollow. The watch can see you.'],
    'shattered-standard': ['You have a gap in the ranks. Move before the line closes.', 'The marshal has had time to form a line across the breach.'],
    'nameless-hunt': ['The pack has lost the trail.', 'The bell has called the pack down to the verge.'],
    'black-covenant': ['The broken oath leaves the pool unguarded.', 'The oath binds a guard to the shelf above the pool.'],
    'throne-of-exiles': ['You reached the crown wall ahead of the guard.', 'The cistern bought you a way in. It cost you surprise.'],
};

export function CoastRunBrief({ floor, run, title, minutes, hp, bankWorth, here, target }: {
    floor: CoastFloor; run: CoastExpeditionRunView; title: string; minutes: number; hp: number;
    bankWorth: string; here: boolean; target?: string;
}) {
    const place = run.stage === 'champion' ? '/coast/bosses/coast-boss-' + run.expedition + '.webp'
        : floor.art && (floor.art.startsWith('/') ? floor.art : '/coast-map/' + floor.art);
    const forecast = run.stage === 'check1' || run.stage === 'shrine' || (run.stage === 'act2' && run.fightIndex === 0);
    return <>
        <header className="cr-mast" data-master={run.stage === 'champion' || undefined}>
            {place && <img src={place} alt="" draggable={false} />}
            <small>Infamy {run.infamy} · Enemies Lv. {run.level}</small>
            <h3>{title}</h3>
        </header>
        <div className="cr-status">
            <ExpeditionMeter kind="health" label="Health" value={Math.round(hp)} max={100} percent />
            <span>Spoils <b>{run.spoils.toLocaleString()}</b></span>
            <span data-urgent={minutes <= 5 || undefined}>Time left <b>{minutes} min</b></span>
        </div>
        {run.stage === 'champion' ? <p className="hint">{run.trial ? 'Defeat the champion to complete the trial.'
            : 'Victory banks your Spoils. Defeat costs your unbanked haul.'}</p>
            : run.trial ? <p className="hint">Spend Spoils before the last fight. Trials have no bank.</p>
            : run.spoils > 0 && <p className="hint">At the next checkpoint you can bank {bankWorth}.</p>}
        {!here && !run.fightId && target && <p className="cr-task" role="status"><strong>{coastWalkLabel(run.stage, run.trial, target, run.nextFight?.name)}</strong>.</p>}
        {run.nextFight && <section className="cr-watch">
            <h4><GameArtIcon kind={run.stage === 'champion' ? 'crown' : 'attack'} size={24} /> {run.nextFight.name}{run.nextFight.count > 1 ? ' × ' + run.nextFight.count : ''}</h4>
            {!!run.nextFight.extra && <p className="cr-result">+{run.nextFight.extra} reinforcement from Infamy</p>}
            <p>{run.nextFight.situation}</p>
        </section>}
        {forecast && run.route && <p className="cr-intel">{outcomes[run.expedition]?.[run.bypass ? 0 : 1]}</p>}
    </>;
}
