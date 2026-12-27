import { useEffect, useMemo, useRef, useState } from 'react';
import type { Biome } from '../types/core';
import type { Wanderer } from '../../../shared/wanderer-roster';
import { merchantClock } from '../lib/use-merchant-run';
import { smugglerNextStep, useSmugglerRun } from '../lib/use-smuggler-run';
import { requestAiFight } from '../lib/ai-fight-request';
import { SectorWanderer } from './SectorWanderer';
import { Modal } from './ui/Modal';
import { gameToast } from './GameToast';
import { besideTile, fightSettled, firstTelling, useOpenClock, useAfterFight } from './use-sector-mode';
import { landmarkTile } from '../../../shared/sector-landmark';
import './sector-life.css';

const HAZARD_TEXT = { bandits: 'Bandits hold the road here and want a cut of your load.', patrol: 'A border patrol has stopped you and wants to see what you carry.' } as const;
const HAZARD_ROAD = { bandits: 'bandits', patrol: 'a border patrol' } as const;
/** The stop whose choices were last put in front of the player since the page loaded. The map is rebuilt often, and each stop opens by itself once. */
let shownStop = '';

/**
 * The player's own smuggler's run, in the sector it has reached: the lookout
 * who knows the roads, or whoever is blocking this one. The rules and every
 * refusal are the server's (api/world/_smuggler-run.ts); this reports that the
 * player has walked in, draws the run, and sends their choice.
 */
export function SectorSmugglerRun({ sector, player, tile, biome, level }: {
    sector: number; player: string; tile: number; biome: Biome; level: number;
}) {
    const smuggler = useSmugglerRun(player);
    const { run, act, refresh } = smuggler;
    const [open, setOpen] = useState(false);
    const [note, setNote] = useState('');
    const [busy, setBusy] = useState(false);
    const [clock, setClock] = useOpenClock(open);
    const busyRef = useRef(false);
    const arrived = useRef({ key: '', tries: 0 });

    useEffect(() => {
        if (!run || (run.status !== 'delivered' && run.status !== 'lost') || !firstTelling(run.id)) return;
        gameToast(smugglerNextStep(run), { kind: 'info', duration: 9000 });
    }, [run]);

    useAfterFight('smuggler-run', () => { void refresh().then(() => setOpen(true)); });
    // Walking into the sector the run is heading for is reported once the server has the player there.
    const heading = run?.status === 'moving' && run.next === sector ? `${run.id}:${run.cargo}:${sector}` : '';
    useEffect(() => {
        if (!heading) return;
        if (arrived.current.key !== heading) arrived.current = { key: heading, tries: 0 };
        let stopped = false;
        let timer = 0;
        const report = () => {
            if (stopped || arrived.current.tries >= 6) return;
            arrived.current.tries += 1;
            void act('arrive').then(async (reply) => {
                if (reply.ok || stopped) return;
                // The step may have been taken and only its answer lost. Reading the run again shows it, and ends this effect.
                await refresh();
                if (!stopped) timer = window.setTimeout(report, 2500);
            });
        };
        timer = window.setTimeout(report, 600);
        return () => { stopped = true; window.clearTimeout(timer); };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- one report per arrival, not per render's `act`
    }, [heading]);

    const here = !!run && run.sector === sector && (run.status === 'choosing' || run.status === 'crossing');
    // A stop needs the player's choice, so it opens by itself: on walking in, and again after a reload or a lost answer.
    const stop = here && !run.crossing?.fighting ? `${run.id}:${sector}` : '';
    useEffect(() => {
        if (!stop || shownStop === stop) return;
        const timer = window.setTimeout(() => { shownStop = stop; setNote(''); setClock(Date.now()); setOpen(true); }, 0);
        return () => window.clearTimeout(timer);
    }, [stop, setClock]);
    const hazard = here ? run.crossing?.hazard : undefined;
    // The buyer waits in the last sector as the load comes in, and is still there once it is handed over.
    const [met, setMet] = useState('');
    if (run && heading && sector === run.destination && met !== run.id) setMet(run.id);
    const buyer = !!run && met === run.id && sector === run.destination && (run.status === 'moving' || run.status === 'delivered');
    const figure = here ? `${run.id}:${hazard ?? 'lookout'}` : buyer ? `${run.id}:buyer` : '';
    // They stand beside where the player was when they came into view, so a phone's close camera always has them on screen.
    const [anchor, setAnchor] = useState({ figure: '', tile: 0 });
    if (figure && anchor.figure !== figure) setAnchor({ figure, tile });
    const anchorTile = anchor.figure === figure ? anchor.tile : tile;
    const wanderer = useMemo((): Wanderer | null => {
        if (!figure) return null;
        const home = besideTile(sector, anchorTile || landmarkTile(sector));
        const base = { id: `smuggler-run-${figure}`, level: 1, greeting: '', tellTint: '#fbbf24', homeTile: home, waypoints: [home], movement: 'stationary' as const };
        if (buyer) return { ...base, archetype: 'courier', name: 'Buyer', avatarKey: 'courier', verb: 'watch', figure: 'smuggler-buyer' };
        if (hazard === 'bandits') return { ...base, archetype: 'bandit', name: 'Road Bandits', avatarKey: 'bandit', verb: 'watch' };
        if (hazard === 'patrol') return { ...base, archetype: 'patrol', name: 'Border Patrol', avatarKey: 'patrol', verb: 'watch' };
        return { ...base, archetype: 'courier', name: 'Road Lookout', avatarKey: 'courier', verb: 'watch', figure: 'road-lookout' };
    }, [figure, hazard, buyer, sector, anchorTile]);
    if (run && buyer && wanderer) return <SectorWanderer key={wanderer.id} wanderer={wanderer} sector={sector} playerIndex={tile} biome={biome} onEngage={() => gameToast(smugglerNextStep(run), { kind: 'info' })} />;
    if (!run || !here || !wanderer) return null;

    const send = (action: string, input: { sector?: number } = {}) => {
        if (busyRef.current) return;
        busyRef.current = true;
        setBusy(true);
        act(action, input).then((reply) => {
            setNote(reply.ok ? '' : reply.error ?? 'The buyer did not answer. Try again.');
            if (reply.ok && action === 'road') gameToast(`Walk to sector ${input.sector} with the load.`, { kind: 'info', duration: 6000, board: true });
        })
            .finally(() => { busyRef.current = false; setBusy(false); });
    };
    const fight = () => {
        const crossing = run.crossing;
        if (!crossing) return;
        setOpen(false);
        const started = requestAiFight({
            opponentId: crossing.sourceId, opponentLevel: level, opponentName: crossing.name, battleKind: 'world', returnScreen: 'worldMap', sector,
            worldEncounter: { kind: 'smuggler-run', sourceId: crossing.sourceId, sector }, onResolved: () => fightSettled('smuggler-run'),
        });
        if (!started) { setNote('The fight could not start. Try again.'); setOpen(true); }
    };
    const crossing = run.crossing;

    return <>
        <SectorWanderer key={wanderer.id} wanderer={wanderer} sector={sector} playerIndex={tile} biome={biome} onEngage={() => { setNote(''); setClock(Date.now()); setOpen(true); }} />
        <Modal open={open} onClose={() => setOpen(false)} size="sm" title="Smuggler's run">
            <div className="sector-life-dialog" data-smuggler-dialog={run.status}>
                <p className="sector-life-task">Cargo {run.cargo} of {run.startCargo}, worth {run.worth.toLocaleString()} Ryō. The buyer in sector {run.destination} waits {merchantClock(run.leftMs - (clock - smuggler.at))} more.</p>
                {crossing ? <>
                    <p>{HAZARD_TEXT[crossing.hazard]}</p>
                    {crossing.fighting ? <p role="status">Your fight for the road is under way.</p> : <>
                        <button type="button" disabled={busy} onClick={fight}>Fight for the road (lose and they take {crossing.beaten} cargo)</button>
                        <button type="button" disabled={busy} onClick={() => send('bribe')}>Pay them {crossing.bribe} cargo</button>
                        <button type="button" disabled={busy} onClick={() => send('slip')}>Slip past ({crossing.slip} in 100, caught costs {crossing.caught} cargo)</button>
                        <p className="sector-life-help">A fight is fought on your own health and chakra as they stand now.</p>
                    </>}
                </> : <>
                    <p>Choose your next road. {run.roadsLeft} {run.roadsLeft === 1 ? 'road' : 'roads'} to the buyer by the short way.</p>
                    {run.roads.map((road) => <button key={road.sector} type="button" disabled={busy} data-smuggler-road={road.sector} onClick={() => send('road', { sector: road.sector })}>
                        Sector {road.sector}{road.kind === 'detour' ? ', the long way round' : ''}
                        {road.hazard === undefined ? '' : road.hazard ? `: ${HAZARD_ROAD[road.hazard]} on it` : ': clear'}
                    </button>)}
                    <button type="button" disabled={busy || !run.canScout} onClick={() => send('scout')}>
                        {run.roads.some((road) => road.hazard !== undefined) ? 'Roads known' : 'Pay the lookout 4 cargo to learn the roads'}</button>
                </>}
                {note && <p role="status">{note}</p>}
                {run.log.length > 0 && <ul className="sector-life-help">{run.log.map((line, index) => <li key={`${index}:${line}`}>{line}</li>)}</ul>}
            </div>
        </Modal>
    </>;
}
