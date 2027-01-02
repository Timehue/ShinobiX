import { Suspense, lazy, useRef, useState } from 'react';
import type { Biome } from '../types/core';
import type { Character } from '../types/character';
import type { MasterTable } from '../../../shared/wandering-master';
import { merchantClock, merchantWait } from '../lib/use-merchant-run';
import { masterBoutText, useWanderingMaster } from '../lib/use-wandering-master';
import { requestAiFight } from '../lib/ai-fight-request';
import { SectorWanderer } from './SectorWanderer';
import { Modal } from './ui/Modal';
import { gameToast } from './GameToast';
import { fightSettled, useLandmark, useOpenClock, useAfterFight } from './use-sector-mode';
import './sector-life.css';

const WanderingMasterMatch = lazy(() => import('./WanderingMasterMatch'));

const TABLE_LABEL: Readonly<Record<MasterTable, string>> = { cards: 'Play him at cards', pets: 'Match your companions against his' };

/**
 * The Wandering Master in the sector he stands in: his figure on the board,
 * the talk with him, and the way into each of the three kinds of match. The
 * rules and every refusal are the server's (api/world/_wandering-master.ts);
 * this draws what the server sent and sends what the player chose.
 */
export function SectorWanderingMaster({ sector, player, tile, biome, level, character, sharedImages }: {
    sector: number; player: string; tile: number; biome: Biome; level: number; character?: Character; sharedImages?: Record<string, string>;
}) {
    const store = useWanderingMaster(player);
    const { master, refresh, act } = store;
    const [open, setOpen] = useState(false);
    const [note, setNote] = useState('');
    const [busy, setBusy] = useState(false);
    const [clock, setClock] = useOpenClock(open);
    // Held apart from what the server last said: he may move on while the match is played.
    const [match, setMatch] = useState<{ id: string; table: MasterTable; name: string } | null>(null);
    const busyRef = useRef(false);


    const here = !!master && master.status === 'walking' && master.sector === sector;
    const figure = here ? master.id : '';
    const name = master?.name ?? '';
    const wanderer = useLandmark(sector, figure && `wandering-master-${figure}`, !master || master.short === 'Genzo' ? 'wandering-master' : `wandering-master-${master.short.toLowerCase()}`, name, '#0f766e', `${name} is waiting in the middle of this sector.`);

    /** Back from a fight or a match: hear how it went, then talk again, or say where he went. */
    const back = async () => {
        const reply = await refresh();
        const now = reply.master;
        if (now && now.status === 'walking' && now.sector === sector) { setClock(Date.now()); setOpen(true); return; }
        if (now) gameToast(now.status === 'walking' ? `${masterBoutText(now)} He has walked on to sector ${now.sector}.` : masterBoutText(now), { kind: 'info', duration: 9000 });
    };

    useAfterFight('master', () => { void back(); });

    // Outside the check on where he stands, so that his moving on never closes a match being played.
    const table = match && character ? <Suspense fallback={null}>
        <WanderingMasterMatch key={match.id} character={character} sharedImages={sharedImages ?? {}} match={match} onSettle={refresh} onClose={() => { setMatch(null); void back(); }} />
    </Suspense> : null;
    if (!master || !here || !wanderer) return table;

    const { me, short } = master;
    const run = async (work: () => ReturnType<typeof act>) => {
        if (busyRef.current) return null;
        busyRef.current = true;
        setBusy(true);
        try {
            const reply = await work();
            setNote(reply.ok ? '' : reply.error ?? 'Nothing happened. Try again.');
            return reply;
        } finally { busyRef.current = false; setBusy(false); }
    };
    const sit = async (at: MasterTable) => {
        const reply = await run(() => act('sit', { table: at }));
        const begun = reply?.ok ? reply.master?.me.match : null;
        if (!begun) return;
        setOpen(false);
        setMatch({ id: begun.id, table: begun.table, name: reply!.master!.name });
    };
    const startFight = () => {
        if (!me.fight) return;
        setNote('');
        setOpen(false);
        const { sourceId } = me.fight;
        const started = requestAiFight({
            opponentId: sourceId, opponentLevel: level, opponentName: master.name, battleKind: 'world', returnScreen: 'worldMap', sector,
            worldEncounter: { kind: 'master', sourceId, sector }, onResolved: () => fightSettled('master'),
        });
        if (!started) { setNote('The fight could not start. Try again.'); setOpen(true); }
    };
    const elapsed = Math.max(0, clock - store.at);

    return <>
        {table}
        <SectorWanderer key={wanderer.id} wanderer={wanderer} sector={sector} playerIndex={tile} biome={biome} onEngage={() => { setNote(''); setClock(Date.now()); setOpen(true); void refresh(); }} />
        <Modal open={open} onClose={() => setOpen(false)} size="md" title={master.name}>
            <div className="sector-life-dialog" data-master-dialog={me.stage} data-master-health={me.healthPct}>
                {me.stage === 'road' && <>
                    <p className="sector-life-task">“{master.greeting}”</p>
                    <p>{master.style}</p>
                    <p>He will fight until he has {master.haltPct}% of his health left and then call a halt. He keeps every wound you give him, so a fight you lose still counts.</p>
                </>}
                {me.stage === 'halt' && <p className="sector-life-task">“{master.halt}”</p>}
                <p data-master-bout>{masterBoutText(master)}</p>

                {me.fight && <>
                    {me.stage === 'last' && <p data-master-forms={me.fight.forms.length}>
                        {me.settled?.strong
                            ? `You beat him where he is strongest. He is worn down, and he has only ${me.fight.forms[0]} left to show you.`
                            : `You beat him where he does not mind losing. He is rested, and he has both ${me.fight.forms.join(' and ')} to show you.`}
                    </p>}
                    <button type="button" disabled={busy || (me.fightsLeft <= 0 && !me.fight.underWay)} data-master-fight onClick={startFight}>{me.fight.underWay ? 'Go back to the fight' : me.stage === 'last' ? 'Finish it' : `Fight ${short}`}</button>
                    <p className="sector-life-help" data-master-fights>
                        {me.fightsLeft > 0 ? `You can start ${me.fightsLeft} more ${me.fightsLeft === 1 ? 'fight' : 'fights'} with him today.` : 'He has had enough of you for today. Come back tomorrow.'}
                        {' '}You fight on your own health and chakra as they stand now.
                    </p>
                </>}

                {me.match ? <>
                    <p>You have a match with him {me.match.table === 'cards' ? 'at cards' : 'with companions'} under way. Finish it within {merchantClock(me.match.leftMs - elapsed)}, or it counts as lost.</p>
                    <button type="button" disabled={busy} data-master-sit={me.match.table} onClick={() => void sit(me.match!.table)}>Go back to the match</button>{' '}
                    <button type="button" disabled={busy} data-master-concede onClick={() => void run(() => act('concede'))}>Give the match up</button>
                </> : me.tables && <>
                    <p>He is strong at one of these and careless at the other. Beat him where he is strong and he gets up badly worn, without his last form. Beat him at the other and he gets up almost as fresh as he is now. If you lose, he rests and gets some health back.</p>
                    {me.tables.map((entry) => {
                        const missing = entry.table === 'pets' && !store.petsReady;
                        return <div key={entry.table} data-master-table={entry.table}>
                            <p>{entry.hint}</p>
                            <button type="button" disabled={busy || me.matchesLeft <= 0 || missing} data-master-sit={entry.table} onClick={() => void sit(entry.table)}>{TABLE_LABEL[entry.table]}</button>
                            {missing && <p className="sector-life-help">You need four companions with you who are free to fight.</p>}
                        </div>;
                    })}
                    <p className="sector-life-help" data-master-matches>
                        {me.matchesLeft > 0 ? `You can start ${me.matchesLeft} more ${me.matchesLeft === 1 ? 'match' : 'matches'} with him today.` : 'He has put his things away for today. Come back tomorrow.'}
                    </p>
                </>}

                {me.stage !== 'beaten' && <p className="sector-life-help" data-master-pay>{me.settled
                    ? `Beating him now pays ${(me.settled.strong ? me.ryoStrong : me.ryoWeak).toLocaleString()} Ryō and resources.`
                    : `Beating him pays ${me.ryoStrong.toLocaleString()} Ryō and resources if you win at his strong table, or ${me.ryoWeak.toLocaleString()} Ryō and fewer resources if you win at the other.`} Every fight or match you lose takes a little off that.</p>}
                <p className="sector-life-help" data-master-left>He walks on in {merchantWait(master.movesInMs - elapsed)}. Your bout goes with him.</p>
                {note && <p role="status">{note}</p>}
                {!me.here && <p role="status">You have to be standing in sector {master.sector} to face him.</p>}
                {me.log.length > 0 && <ul className="sector-life-help" data-master-log>{me.log.map((line, index) => <li key={`${index}:${line}`}>{line}</li>)}</ul>}
            </div>
        </Modal>
    </>;
}
