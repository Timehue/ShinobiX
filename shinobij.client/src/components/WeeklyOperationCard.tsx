import { useRef, useState } from 'react';
import { WKOP_CAPTAIN_TRIES_PER_DAY } from '../../../shared/weekly-operation';
import { useWeeklyOperation, weeklyOpPayText, weeklyOpTimeLeft } from '../lib/use-weekly-operation';
import { SharedClockLeaf } from './SharedClockLeaf';
import { MissionArt } from './MissionArt';

const STATE_LABEL = { locked: 'Not open yet', open: 'To do', done: 'Done' } as const;
const STAGE_ART = ['infiltration', 'manhunt', 'weekly-operation'] as const;

/**
 * The Weekly tab's Operation: this week's crew, its three parts, what each
 * finished part changed in the next, the time left and the pay. Parts 1 and 2
 * are the Field tab's daily infiltration and manhunt; part 3 is fought at the
 * captain's camp in the world (components/SectorWeeklyOperation.tsx).
 */
export function WeeklyOperationCard({ playerName, onOpenMap }: { playerName: string; onOpenMap: () => void }) {
    const { op, act } = useWeeklyOperation(playerName);
    const [note, setNote] = useState('');
    const [busy, setBusy] = useState(false);
    const busyRef = useRef(false);
    if (!op) return null;
    const collect = () => {
        if (busyRef.current) return;
        busyRef.current = true;
        setBusy(true);
        act('claim').then((reply) => setNote(reply.ok ? 'The week is paid.' : reply.error ?? 'Nothing happened. Try again.'))
            .finally(() => { busyRef.current = false; setBusy(false); });
    };
    const camp = op.camp;

    return <section className="mh-section" data-weekly-op={op.stage === 4 ? 'done' : String(op.stage)}>
        <h3 className="mh-section-title">Weekly Operation: break {op.crew}</h3>
        <p className="hint">
            One operation a week, in three parts. How each part goes changes the next. This week the lieutenant is {op.lieutenant} and the captain is {op.captain}.
            {' '}A new crew is named in <SharedClockLeaf>{() => weeklyOpTimeLeft(op.endsAt)}</SharedClockLeaf>, and an unfinished operation is lost then.
        </p>
        <div className="mh-fetch-grid">
            {op.stages.map((stage) => <div key={stage.n} className={`mh-fetch-card${stage.state === 'done' ? ' mh-fetch-complete' : ''}`} data-weekly-op-stage={stage.n} data-weekly-op-state={stage.state} data-weekly-op-result={stage.result ?? ''}>
                <MissionArt name={STAGE_ART[stage.n - 1] ?? 'weekly-operation'} />
                <div className="mh-fetch-info">
                    <strong>Part {stage.n}: {stage.title}</strong>
                    <span className="mh-fetch-meta">{STATE_LABEL[stage.state]}</span>
                </div>
                <span className="hint">{stage.text}</span>
                {stage.carry && <span className="hint" role="status" data-weekly-op-carry>{stage.carry}</span>}
                {stage.n === 3 && camp && <span className="hint" data-weekly-op-camp>
                    You hold {camp.writs} {camp.writs === 1 ? 'writ' : 'writs'}; a writ is spent when you use it, and you are given one more if you arrive with none.
                    {' '}He changes form {camp.forms === 1 ? 'once' : 'twice'} as his health falls.
                    {' '}Fights with the captain left today: {camp.triesLeft} of {WKOP_CAPTAIN_TRIES_PER_DAY}. Losing costs the attempt and nothing else.
                </span>}
                {stage.n === 3 && camp && <div className="mh-fetch-actions">
                    <button type="button" onClick={onOpenMap}>Open the world map</button>
                </div>}
            </div>)}
        </div>
        <p className="hint" data-weekly-op-pay>
            {op.paid ? `Paid this week: ${weeklyOpPayText(op.paid)}.`
                : `Pay when the captain falls, once this week: ${weeklyOpPayText(op.pay, `${op.pay.resourceDraws} draws of gathered resources`)}, with a chance of a weapon medallion.`}
        </p>
        {op.stage === 4 && !op.paid && <div className="mh-fetch-actions">
            <button type="button" className="mh-claim-btn" disabled={busy} data-weekly-op-claim onClick={collect}>Collect the pay</button>
        </div>}
        {note && <p className="hint" role="status">{note}</p>}
    </section>;
}
