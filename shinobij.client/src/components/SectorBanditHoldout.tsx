import { useEffect, useRef, useState } from 'react';
import type { Biome } from '../types/core';
import type { Character } from '../types/character';
import type { HoldoutDefenceId, HoldoutView } from '../../../shared/bandit-holdout';
import { merchantClock, merchantWait } from '../lib/use-merchant-run';
import { holdoutEndText, holdoutMyPart, useBanditHoldout, type HoldoutActInput } from '../lib/use-bandit-holdout';
import { requestAiFight } from '../lib/ai-fight-request';
import { SectorWanderer } from './SectorWanderer';
import { InfiltrationBoard } from './InfiltrationBoard';
import { Modal } from './ui/Modal';
import { gameToast } from './GameToast';
import { fightSettled, firstTelling, useLandmark, useOpenClock, useAfterFight } from './use-sector-mode';
import './sector-life.css';

/** The stockade as the raids have left it: whole, its tower down, stripped once all three defences are gone, burned out once it has fallen. */
function stockade({ status, defences }: HoldoutView): string {
    if (status === 'fallen') return 'bandit-holdout-ruin';
    if (defences.every((defence) => !defence.standing)) return 'bandit-holdout-wrecked';
    return defences.some((defence) => defence.id === 'tower' && !defence.standing) ? 'bandit-holdout-tower-down' : 'bandit-holdout';
}

/**
 * The Bandit Holdout in the sector it stands in: the stockade on the board,
 * and behind it the state of its three defences, the sabotage in its cellars
 * and the assault on its gate. The rules and every refusal are the server's
 * (api/world/_bandit-holdout.ts); this draws what the server sent and sends
 * what the player chose.
 */
export function SectorBanditHoldout({ sector, player, tile, biome, level, character }: {
    sector: number; player: string; tile: number; biome: Biome; level: number; character?: Character;
}) {
    const store = useBanditHoldout(player);
    const { holdout, act, refresh } = store;
    const [open, setOpen] = useState(false);
    const [note, setNote] = useState('');
    const [busy, setBusy] = useState(false);
    const [clock, setClock] = useOpenClock(open);
    const busyRef = useRef(false);

    useAfterFight('holdout', () => { void refresh().then(() => setOpen(true)); });
    // Tell the player once when a holdout they had a part in is over.
    useEffect(() => {
        if (!holdout || holdout.status === 'standing' || !firstTelling(holdout.id)) return;
        if (holdout.paid || holdout.me.jobs > 0 || holdout.me.stages > 0) gameToast(holdoutEndText(holdout), { kind: 'info', duration: 9000 });
    }, [holdout]);

    const fallen = holdout?.status === 'fallen' && holdout.leftMs > 0;
    const here = !!holdout && (holdout.status === 'standing' || fallen) && holdout.sector === sector;
    const figure = here ? holdout.id : '';
    const wanderer = useLandmark(sector, figure && `bandit-holdout-${figure}`, here ? stockade(holdout) : 'bandit-holdout', fallen ? 'Fallen Stockade' : 'Bandit Stockade', '#b45309', fallen ? 'The bandit stockade in the middle of this sector has fallen.' : 'The bandit stockade stands in the middle of this sector.');
    if (!holdout || !here || !wanderer) return null;
    if (fallen) return <SectorWanderer key={wanderer.id} wanderer={wanderer} sector={sector} playerIndex={tile} biome={biome} onEngage={() => gameToast(holdoutEndText(holdout), { kind: 'info' })} />;

    const send = (action: string, input: HoldoutActInput = {}) => {
        if (busyRef.current) return;
        busyRef.current = true;
        setBusy(true);
        act(action, input).then((reply) => setNote(reply.ok ? '' : reply.error ?? 'Nothing happened. Try again.'))
            .finally(() => { busyRef.current = false; setBusy(false); });
    };
    const startFight = (sourceId: string, name: string) => {
        setOpen(false);
        const started = requestAiFight({
            opponentId: sourceId, opponentLevel: level, opponentName: name, battleKind: 'world', returnScreen: 'worldMap', sector,
            worldEncounter: { kind: 'holdout', sourceId, sector }, onResolved: () => fightSettled('holdout'),
        });
        if (!started) { setNote('The fight could not start. Try again.'); setOpen(true); }
    };

    const { me, sneak, assault, plan } = holdout;
    const elapsed = clock - store.at;
    const job = sneak?.live ? sneak : null;
    const inCellars = !!job && job.run.status !== 'briefed';
    const sneakWait = me.sneakLockedMs - elapsed, assaultWait = me.assaultLockedMs - elapsed;
    const defenceName = (id: HoldoutDefenceId) => holdout.defences.find((defence) => defence.id === id)?.name.toLowerCase() ?? id;
    const lastJob = sneak && !sneak.live ? sneak : null;

    return <>
        <SectorWanderer key={wanderer.id} wanderer={wanderer} sector={sector} playerIndex={tile} biome={biome} onEngage={() => { setNote(''); setClock(Date.now()); setOpen(true); void refresh(); }} />
        <Modal open={open} onClose={() => setOpen(false)} size={inCellars ? 'lg' : 'md'} title="Bandit holdout">
            <div className="sector-life-dialog" data-holdout-dialog={job ? `sneak-${job.run.status}` : assault ? 'assault' : 'standing'}>
                <p className="sector-life-task" data-holdout-left>The stockade stands for another {merchantWait(holdout.leftMs - elapsed)}. The chief has been beaten {holdout.bossDefeats} of {holdout.bossNeeded} times. It falls for everyone at {holdout.bossNeeded}.</p>

                {inCellars && job ? <>
                    <p>You are in the cellars after the {job.ledger}. Carry it out and the {defenceName(job.defence)} is sabotaged. You have {merchantClock(job.run.leftMs - elapsed)} left.</p>
                    <InfiltrationBoard run={job.run} place="Holdout cellars" prize={job.ledger} character={character} busy={busy} step={(dx, dy) => send('step', { dx, dy })} throwStone={(dx, dy) => send('throw', { dx, dy })}
                        extract={() => send('extract')} fight={() => { if (job.run.fight) startFight(job.run.fight.sourceId, job.run.fight.guard); }} />
                    {job.run.status === 'inside' && <button type="button" disabled={busy} data-holdout-abandon onClick={() => send('abandon')}>Give up this sabotage</button>}
                </> : <>
                    <ul className="sector-life-help" aria-label="The holdout's defences">
                        {holdout.defences.map((defence) => <li key={defence.id} data-holdout-defence={defence.id} data-standing={defence.standing ? 'yes' : 'no'} data-points={defence.points}>
                            <strong>{defence.name}:</strong> {defence.standing ? `standing, ${defence.points} of ${defence.needed} sabotage.` : 'fallen.'} {defence.effect}
                            {me.sabotage[defence.id] > 0 && ` ${me.sabotage[defence.id]} of that sabotage is yours.`}
                        </li>)}
                    </ul>
                    <p data-holdout-plan>An assault now is {plan.stages.length} fights in a row: {plan.stages.map((stage) => stage.name).join(', ')}. The chief has {plan.bossForms} forms{plan.hungry ? ', and every bandit is going hungry and has less health' : ''}.</p>
                    <p data-holdout-mine>{holdoutMyPart(me)}{me.share > 0 ? ` That pays ${me.ryoIfFallen.toLocaleString()} Ryō, resources and a chance of a weapon medallion if the holdout falls, or ${me.ryoIfExpired.toLocaleString()} Ryō if its time runs out.` : ' Sabotage and fights won are paid when the holdout falls, and at a reduced share if its time runs out.'}</p>

                    {job ? <>
                        <p>A hatch behind the stockade leads down to its cellars. Four sentries walk them. The {job.ledger} is in the strongroom, and the key to it hangs in another room. Carry it out and the {defenceName(job.defence)} is sabotaged.</p>
                        <button type="button" disabled={busy} data-holdout-enter onClick={() => send('enter')}>Slip inside</button>{' '}
                        <button type="button" disabled={busy} data-holdout-abandon onClick={() => send('abandon')}>Leave it for now</button>
                        <p className="sector-life-help">Going in uses one of your attempts. Every step you take, the sentries take one too. Getting out unseen counts as 2 sabotage, and getting out after being seen counts as 1. Touch a sentry and you fight him on your own health and chakra as they stand now. If you lose that fight, the cellars are shut to you for a while.</p>
                    </> : assault ? <>
                        <p data-holdout-assault-state>Your assault is at fight {assault.index + 1} of {assault.total}. You fight on your own health and chakra as they stand now. Lose a fight and the assault is over.</p>
                        <button type="button" disabled={busy} data-holdout-fight onClick={() => startFight(assault.next.sourceId, assault.next.name)}>Fight {assault.next.name}</button>
                        <p className="sector-life-help">The assault breaks off if you leave it for {merchantClock(assault.leftMs - elapsed)}.</p>
                    </> : <>
                        {holdout.defences.filter((defence) => defence.standing).map((defence) =>
                            <button key={defence.id} type="button" disabled={busy || me.attemptsLeft <= 0 || sneakWait > 0} data-holdout-sabotage={defence.id} onClick={() => send('accept', { defence: defence.id })}>Sabotage the {defence.name.toLowerCase()}</button>)}
                        <button type="button" disabled={busy || assaultWait > 0} data-holdout-assault onClick={() => send('assault')}>Assault the gate</button>
                        <p className="sector-life-help" data-holdout-attempts>
                            {me.attemptsLeft > 0 ? `You have ${me.attemptsLeft} ${me.attemptsLeft === 1 ? 'attempt' : 'attempts'} at sabotage left on this holdout.` : 'You have used every sabotage attempt on this holdout.'}
                            {sneakWait > 0 && ` The cellars are on alert for another ${merchantClock(sneakWait)}.`}
                            {assaultWait > 0 && ` You can assault the gate again in ${merchantClock(assaultWait)}.`}
                            {' '}A sabotage counts for every player, and so does a fallen defence.
                        </p>
                        {lastJob && lastJob.run.log.length > 0 && <p className="sector-life-help" role="status">Your last sabotage: {lastJob.run.log[lastJob.run.log.length - 1]}</p>}
                    </>}
                </>}

                {note && <p role="status">{note}</p>}
                {!me.here && <p role="status">You have to be standing in sector {holdout.sector} to act here.</p>}
                {inCellars && job && job.run.log.length > 0 && <ul className="sector-life-help">{job.run.log.map((line, index) => <li key={`${index}:${line}`}>{line}</li>)}</ul>}
                {!inCellars && (me.log.length > 0 || holdout.log.length > 0) && <ul className="sector-life-help" data-holdout-log>
                    {holdout.log.map((line, index) => <li key={`h${index}:${line}`}>{line}</li>)}
                    {me.log.map((line, index) => <li key={`m${index}:${line}`}>{line}</li>)}
                </ul>}
            </div>
        </Modal>
    </>;
}
