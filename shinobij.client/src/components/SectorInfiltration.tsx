import { useEffect, useRef, useState } from 'react';
import type { Biome } from '../types/core';
import type { Character } from '../types/character';
import { INFIL_RATINGS } from '../../../shared/infiltration';
import { merchantClock } from '../lib/use-merchant-run';
import { infilNextStep, useInfiltration } from '../lib/use-infiltration';
import { requestAiFight } from '../lib/ai-fight-request';
import { SectorWanderer } from './SectorWanderer';
import { InfiltrationBoard } from './InfiltrationBoard';
import { Modal } from './ui/Modal';
import { gameToast } from './GameToast';
import { fightSettled, firstTelling, useLandmark, useOpenClock, useAfterFight } from './use-sector-mode';
import './sector-life.css';

/**
 * The player's own infiltration, in the sector the storehouse stands in: its
 * cellar hatch on the board, and behind it the cellars. The rules and every
 * refusal are the server's (api/world/_infiltration.ts).
 */
export function SectorInfiltration({ sector, player, tile, biome, level, character }: {
    sector: number; player: string; tile: number; biome: Biome; level: number; character?: Character;
}) {
    const job = useInfiltration(player);
    const { run, act, refresh } = job;
    const [open, setOpen] = useState(false);
    const [note, setNote] = useState('');
    const [busy, setBusy] = useState(false);
    const [clock, setClock] = useOpenClock(open);
    const busyRef = useRef(false);

    useEffect(() => {
        if (!run || (run.status !== 'done' && run.status !== 'failed') || !firstTelling(run.id)) return;
        gameToast(infilNextStep(run), { kind: 'info', duration: 9000 });
    }, [run]);

    useAfterFight('infiltration', () => { void refresh().then(() => setOpen(true)); });
    const here = !!run && run.sector === sector && (run.status === 'briefed' || run.status === 'inside' || run.status === 'fight');
    const figure = here ? run.id : '';
    const wanderer = useLandmark(sector, figure && `infiltration-${figure}`, 'storehouse-hatch', 'Storehouse Hatch', '#94a3b8', 'The storehouse hatch is in the middle of this sector.');
    if (!run || !here || !wanderer) return null;

    const send = (action: string, input: { dx?: number; dy?: number } = {}) => {
        if (busyRef.current) return;
        busyRef.current = true;
        setBusy(true);
        act(action, input).then((reply) => setNote(reply.ok ? '' : reply.error ?? 'Nothing happened. Try again.'))
            .finally(() => { busyRef.current = false; setBusy(false); });
    };
    const fight = () => {
        const caught = run.fight;
        if (!caught) return;
        setOpen(false);
        const started = requestAiFight({
            opponentId: caught.sourceId, opponentLevel: level, opponentName: caught.guard, battleKind: 'world', returnScreen: 'worldMap', sector,
            worldEncounter: { kind: 'infiltration', sourceId: caught.sourceId, sector }, onResolved: () => fightSettled('infiltration'),
        });
        if (!started) { setNote('The fight could not start. Try again.'); setOpen(true); }
    };

    return <>
        <SectorWanderer key={wanderer.id} wanderer={wanderer} sector={sector} playerIndex={tile} biome={biome} onEngage={() => { setNote(''); setClock(Date.now()); setOpen(true); void refresh(); }} />
        <Modal open={open} onClose={() => setOpen(false)} size={run.status === 'briefed' ? 'sm' : 'lg'} title="Infiltration: the crew's ledger">
            <div className="sector-life-dialog" data-infiltration-dialog={run.status}>
                <p className="sector-life-task">The crew moves the ledger in {merchantClock(run.leftMs - (clock - job.at))}. Unseen pays {run.pay.ghost.toLocaleString()} Ryō and a Bone Charm, seen {run.pay.quiet.toLocaleString()}, after a fight {run.pay.loud.toLocaleString()}.</p>
                {run.status === 'briefed' ? <>
                    <p>A hatch behind the old storehouse leads down to the cellars. Four sentries walk them. The ledger is in the strongroom, and the key to it hangs in another room.</p>
                    <button type="button" disabled={busy} data-infiltration-enter onClick={() => send('enter')}>Slip inside</button>
                    <p className="sector-life-help">Every step you take, the sentries take one too. {INFIL_RATINGS.ghost.text.replace('Nobody saw you.', 'Get in and out without being seen for the best pay.')} Touch a sentry and you fight him on your own health and chakra as they stand now.</p>
                </> : <InfiltrationBoard run={run} character={character} busy={busy} step={(dx, dy) => send('step', { dx, dy })} throwStone={(dx, dy) => send('throw', { dx, dy })} extract={() => send('extract')} fight={fight} />}
                {note && <p role="status">{note}</p>}
                {run.log.length > 0 && <ul className="sector-life-help">{run.log.map((line, index) => <li key={`${index}:${line}`}>{line}</li>)}</ul>}
            </div>
        </Modal>
    </>;
}
