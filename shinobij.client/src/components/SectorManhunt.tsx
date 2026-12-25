import { useEffect, useMemo, useRef, useState } from 'react';
import type { Biome } from '../types/core';
import type { Wanderer } from '../../../shared/wanderer-roster';
import { MANHUNT_OPENINGS } from '../../../shared/manhunt';
import { arrivalStandTile, travelArrivalTile } from '../../../shared/sector-links';
import { merchantClock } from '../lib/use-merchant-run';
import { manhuntNextStep, useManhunt } from '../lib/use-manhunt';
import { requestAiFight } from '../lib/ai-fight-request';
import { SectorWanderer } from './SectorWanderer';
import { Modal } from './ui/Modal';
import { gameToast } from './GameToast';
import { fightSettled, firstTelling, useAfterFight } from './use-sector-mode';
import './sector-life.css';

/**
 * The player's own manhunt, in the sector they stand in: the waymarker where
 * travellers' tracks can be read, or the deserter himself. The rules and every
 * refusal are the server's (api/world/_manhunt.ts); this looks around on
 * walking in, draws what the look found, and sends the hunter's choice.
 */
export function SectorManhunt({ sector, player, tile, biome, level }: {
    sector: number; player: string; tile: number; biome: Biome; level: number;
}) {
    const manhunt = useManhunt(player);
    const { hunt, act, refresh } = manhunt;
    const [open, setOpen] = useState(false);
    const [note, setNote] = useState('');
    const [busy, setBusy] = useState(false);
    const [clock, setClock] = useState(() => Date.now());
    const busyRef = useRef(false);

    const hunting = hunt?.status === 'hunting';
    const here = hunting && hunt.here?.sector === sector ? hunt.here : null;
    // While the hunt is on, time matters on the board too: he may walk in, or a study may finish.
    useEffect(() => {
        if (!hunting) return;
        const timer = window.setInterval(() => setClock(Date.now()), 1000);
        return () => window.clearInterval(timer);
    }, [hunting]);
    useAfterFight('manhunt', () => { void refresh().then(() => setOpen(true)); });
    // Walking into a sector is a look around it. The server needs a moment to place the hunter there.
    const huntId = hunting ? hunt.id : '';
    useEffect(() => {
        if (!huntId) return;
        const timers = [600, 3000].map((delay) => window.setTimeout(() => { void refresh(); }, delay));
        return () => { for (const timer of timers) window.clearTimeout(timer); };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- one look per sector walked into, not per render's `refresh`
    }, [huntId, sector]);
    // Look again the moment something is due: a study finishing, or the man the hunter is waiting for walking in.
    const elapsed = clock - manhunt.at;
    const studyDue = here?.kind === 'sign' && here.sign.studyInMs > 0 && elapsed >= here.sign.studyInMs;
    const arrivalDue = hunting && !!hunt.shadow && hunt.shadow.sector === sector && elapsed >= hunt.shadow.arrivesInMs;
    const due = studyDue || arrivalDue ? manhunt.at : 0;
    useEffect(() => {
        if (due) void refresh();
    // eslint-disable-next-line react-hooks/exhaustive-deps -- one look per thing that fell due
    }, [due]);
    useEffect(() => {
        if (!hunt || (hunt.status !== 'caught' && hunt.status !== 'escaped') || !firstTelling(hunt.id)) return;
        gameToast(manhuntNextStep(hunt), { kind: 'info', duration: 9000 });
    }, [hunt]);

    const target = here?.kind === 'target';
    const figure = here ? `${hunt!.id}:${target ? 'target' : 'marker'}` : '';
    const name = hunt?.name ?? '';
    // He stands beside where the player was when he came into view, so a phone's close camera always has him on screen.
    const [anchor, setAnchor] = useState({ figure: '', tile: 0 });
    if (figure && anchor.figure !== figure) setAnchor({ figure, tile });
    const anchorTile = anchor.figure === figure ? anchor.tile : tile;
    const wanderer = useMemo((): Wanderer | null => {
        if (!figure) return null;
        const home = arrivalStandTile(sector, anchorTile || (travelArrivalTile(sector, sector) ?? 66));
        const base = { id: `manhunt-${figure}`, level: 1, greeting: '', tellTint: '#94a3b8', homeTile: home, waypoints: [home], movement: 'stationary' as const, verb: 'watch' as const };
        return target ? { ...base, archetype: 'bandit', name, avatarKey: 'bandit', figure: 'manhunt-deserter' }
            : { ...base, archetype: 'courier', name: 'Waymarker', avatarKey: 'courier', figure: 'road-waymarker' };
    }, [figure, target, name, sector, anchorTile]);
    if (!hunt || !here || !wanderer) return null;

    const send = (action: string) => {
        if (busyRef.current) return;
        busyRef.current = true;
        setBusy(true);
        act(action).then((reply) => setNote(reply.ok ? '' : reply.error ?? 'Nothing happened. Try again.'))
            .finally(() => { busyRef.current = false; setBusy(false); });
    };
    const fight = () => {
        if (here.kind !== 'target') return;
        setOpen(false);
        const started = requestAiFight({
            opponentId: here.sourceId, opponentLevel: level + 1, opponentName: hunt.name, battleKind: 'world', returnScreen: 'worldMap', sector,
            worldEncounter: { kind: 'manhunt', sourceId: here.sourceId, sector }, onResolved: () => fightSettled('manhunt'),
        });
        if (!started) { setNote('The fight could not start. Try again.'); setOpen(true); }
    };
    const waitingHere = hunt.shadow?.sector === sector;
    const sign = here.kind === 'sign' ? here.sign : null;
    const studyLeft = sign ? sign.studyInMs - elapsed : 0;

    return <>
        <SectorWanderer key={wanderer.id} wanderer={wanderer} sector={sector} playerIndex={tile} biome={biome} onEngage={() => { setNote(''); setClock(Date.now()); setOpen(true); void refresh(); }} />
        <Modal open={open} onClose={() => setOpen(false)} size="sm" title={`Manhunt: ${hunt.name}`}>
            <div className="sector-life-dialog" data-manhunt-dialog={here.kind}>
                <p className="sector-life-task">He {hunt.notice.map((line) => line.text).join(', ')}. He is over the border in {merchantClock(hunt.escapesInMs - elapsed)}.</p>
                {here.kind === 'target' && <>
                    <p>{hunt.name} is here. {MANHUNT_OPENINGS[here.opening].text}</p>
                    {here.fighting ? <p role="status">Your fight with him is under way.</p> : <>
                        <button type="button" disabled={busy} data-manhunt-confront onClick={fight}>Confront him ({hunt.pay[here.opening].toLocaleString()} Ryō)</button>
                        {here.canWatch && <button type="button" disabled={busy} data-manhunt-watch onClick={() => send('watch')}>Hold back and watch which road he takes</button>}
                        {hunt.shadow && <p role="status">He is making ready to leave for sector {hunt.shadow.sector} in {merchantClock(hunt.shadow.arrivesInMs - elapsed)}. Be waiting there when he walks in and you ambush him for {hunt.pay.ambush.toLocaleString()} Ryō.</p>}
                        {here.atBorder && <p className="sector-life-help">This is the border. If he leaves this sector he is gone.</p>}
                        <p className="sector-life-help">The fight is fought on your own health and chakra as they stand now. If he beats you he runs and gains ground.</p>
                    </>}
                </>}
                {sign && <>
                    <p>Tracks leave this sector by {sign.roads.length} {sign.roads.length === 1 ? 'road' : 'roads'}. His are {sign.agoMin < 1 ? 'less than a minute' : `about ${sign.agoMin} ${sign.agoMin === 1 ? 'minute' : 'minutes'}`} old. Walk down the road you believe is his.</p>
                    <ul data-manhunt-roads>{sign.roads.map((road) => <li key={road.sector} data-manhunt-road={road.sector}>
                        <strong>Road to sector {road.sector}:</strong> {road.marks.map((mark) => mark.text).join('; ')}.
                    </li>)}</ul>
                    {sign.studied ? <p className="sector-life-help">You have read everything this ground shows.</p>
                        : studyLeft > 0 ? <p role="status">Studying the ground: {merchantClock(studyLeft)} left.</p>
                            : <button type="button" disabled={busy} data-manhunt-study onClick={() => send('study')}>Study the ground (30 seconds, shows every mark)</button>}
                </>}
                {here.kind === 'unsearched' && (waitingHere
                    ? <p role="status">You are waiting for him here. He walks in in {merchantClock(hunt.shadow!.arrivesInMs - elapsed)}.</p>
                    : <>
                        <p>Travellers' tracks pass this waymarker. If he came through here, his are among them.</p>
                        <button type="button" disabled={busy} data-manhunt-search onClick={() => send('search')}>Search for his trail</button>
                        <p className="sector-life-help">If he never came this way, the search costs you time: he gains ground and learns he is followed.</p>
                    </>)}
                {here.kind === 'cold' && <p>No sign of him here. He did not come this way, or has not yet.</p>}
                {note && <p role="status">{note}</p>}
                {hunt.log.length > 0 && <ul className="sector-life-help">{hunt.log.map((line, index) => <li key={`${index}:${line}`}>{line}</li>)}</ul>}
            </div>
        </Modal>
    </>;
}
