import { useState } from 'react';
import { orderProp, propLabel } from './order-guide';
import { silentEntryWindow, STRONGHOLD_ROOMS, type StrongholdVisit } from '../../../../shared/sector-stronghold';
import { orderClue, orderObjective, orderOffers, ORDERS } from '../../../../shared/stronghold-siege';

export function FieldOrders({ visit, room, busy, act }: {
    visit: StrongholdVisit; room: number | null | undefined; busy: boolean;
    act: (input: Record<string, unknown>) => void;
}) {
    const [confirm, setConfirm] = useState('');
    const { siege, order } = visit;
    if (!siege || siege.until) return null;
    if (!order) return <section className="siege-orders">
        <img className="siege-orders-art" src="/underground/briefing-siege-v1.webp" width={840} height={414} alt="" />
        <h3>Infiltration orders <span>{siege.count}/{siege.target}</span></h3>
        <p>Complete {siege.target - siege.count} more {siege.target - siege.count === 1 ? 'assignment' : 'assignments'} together to expose the Anbu for up to 12 hours. The window closes when the war ends.</p>
        <p>Pick an assignment and a way in. Follow the arrows. Inspect the marked object or open Orders in each chamber.</p>
        {orderOffers(siege.instance, siege.cycle, visit.orderSerial ?? 0).map(kind => {
            const spec = ORDERS[kind]!;
            return <div key={kind} className="siege-offer"><strong>{spec.name}</strong><p>{spec.finish}.</p>
                {spec.start.map((r, route) => <button key={r} disabled={busy} onClick={() => act({ kind, route })}>
                    Via {STRONGHOLD_ROOMS[r]!.name}
                </button>)}
            </div>;
        })}
    </section>;
    const { task, room: goal } = orderObjective(order, siege.instance);
    const challenge = orderClue(order);
    const here = room === goal;
    const prop = orderProp(order);
    const step = order.id + '/' + order.stage;
    const alarm = order.kind === 5 && (order.stage === 2 || (order.stage === 1 && here)) ? silentEntryWindow(visit) : undefined;
    const fail = order.stage === 2 && order.alarm;
    const captain = order.kind === 3 && order.stage === 2 && !order.patrolWon;
    return <section className="siege-orders">
        <header>
            {!fail && !captain && <img src={'/underground/war-' + prop + '-v1.webp'} width={66} height={66} alt={propLabel(prop)} />}
            <h3>{ORDERS[order.kind]!.name} · {order.stage + 1}/3</h3>
        </header>
        {fail ? <p>The watch spotted you. Regroup and claim a new assignment.</p> : <>
            <strong>{STRONGHOLD_ROOMS[goal]!.name}</strong>
            <p>{task}.</p>
            {order.alarm && <p>The watch caught the mistake. Gather fresh intel.</p>}
            {alarm && <p className="siege-clock" data-urgent={!alarm.safe || undefined}>
                {alarm.distance} steps to the archives · {alarm.quiet} quiet steps left.
                {!alarm.safe && (order.stage === 1 ? ' Defeat the next patrol before silencing the bell.' : ' The watch will reach you first. Regroup in Orders.')}
            </p>}
            {order.stage === 1 ? <>
                <p>{challenge.clue}</p>
                <p>{challenge.evidence}</p>
                <div className="siege-marks">
                    {challenge.options.map((name, mark) => <button key={name} disabled={busy || !here || alarm?.safe === false} onClick={() => act({ id: order.id, mark })}>
                        {order.kind !== 2 && <img src={`/underground/seal-${name.toLowerCase()}-v1.webp`} alt="" width={36} height={36} />}
                        {name}
                    </button>)}
                </div>
            </> : <button disabled={busy || !here || captain} onClick={() => act({ id: order.id })}>{order.stage ? 'Report success' : 'Investigate'}</button>}
            {captain && <p>Defeat the next patrol before reporting back.</p>}
            {!here && !captain && <p>Reach the chamber to act.</p>}
        </>}
        {confirm === step && !fail ? <div>
            <p>Give up this assignment and lose its progress?</p>
            <button disabled={busy} onClick={() => setConfirm('')}>Keep order</button>
            <button className="danger-button" disabled={busy} onClick={() => act({ id: order.id, abandon: true })}>Give up order</button>
        </div> : <button className="siege-abandon" disabled={busy}
            onClick={() => fail ? act({ id: order.id, abandon: true }) : setConfirm(step)}>{fail ? 'Regroup' : 'Abandon order'}</button>}
    </section>;
}
