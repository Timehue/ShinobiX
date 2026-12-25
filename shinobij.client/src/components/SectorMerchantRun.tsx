import { useEffect, useMemo, useRef, useState } from 'react';
import type { Biome } from '../types/core';
import type { PlayerRecord } from '../types/character';
import { useLiveSectorPlayers } from '../lib/presence-store';
import { playerSlug } from '../lib/utils';
import type { Wanderer } from '../../../shared/wanderer-roster';
import type { MerchantRunView } from '../../../shared/merchant-run';
import { arrivalStandTile, travelArrivalTile } from '../../../shared/sector-links';
import { merchantClock, merchantPaidText, useMerchantRun } from '../lib/use-merchant-run';
import { requestAiFight } from '../lib/ai-fight-request';
import { SectorWanderer } from './SectorWanderer';
import { Modal } from './ui/Modal';
import { gameToast } from './GameToast';
import { firstTelling, useOpenClock } from './use-sector-mode';
import './sector-life.css';

const BANDITS: Readonly<Record<string, string>> = { beaten: 'The bandits here were driven off.', paid: 'The bandits here were paid off.', struck: 'Bandits have already hit the wagon here.' };

/** How a finished run reads to someone who took part. */
function ending(run: MerchantRunView): string {
    const got = run.paid ? merchantPaidText(run.paid) : '';
    const pay = got ? ` You were paid ${got}.` : '';
    if (run.status === 'robbed') return `The merchant lost all his cargo and turned back.${pay}`;
    return `The merchant reached the gate with ${run.cargo} of 100 cargo.${pay}`;
}

/**
 * The walking merchant, in the sector he is standing in, and what the two
 * villages can do beside him. The rules and every refusal are the server's
 * (api/world/_merchant-run.ts); this draws the run and sends the player's choice.
 */
export function SectorMerchantRun({ sector, player, tile, biome, level, onAttack }: {
    sector: number; player: string; tile: number; biome: Biome; level: number;
    /** The sector's ordinary attack on another player, for a raider sent against a rider. */
    onAttack?: (player: PlayerRecord) => void | Promise<void>;
}) {
    const merchant = useMerchantRun(player);
    const players = useLiveSectorPlayers();
    const { run } = merchant;
    const [open, setOpen] = useState(false);
    const [note, setNote] = useState('');
    const [busy, setBusy] = useState(false);
    const [clock, setClock] = useOpenClock(open);
    const busyRef = useRef(false);
    const here = run?.status === 'travelling' && run.sector === sector;

    useEffect(() => {
        if (!run || run.paid === null || (run.status !== 'arrived' && run.status !== 'robbed') || !firstTelling(run.id)) return;
        gameToast(ending(run), { kind: 'info', duration: 9000 });
    }, [run]);

    const runId = here ? run?.id : undefined;
    const next = here ? run?.next : undefined;
    // He waits where his next road leaves the sector, so both villages can see which way he is going.
    // The painted merchant stands in for the cart until the new sectors are in (owner, 2026-12-24).
    const wanderer = useMemo((): Wanderer | null => {
        if (!runId) return null;
        const home = arrivalStandTile(sector, travelArrivalTile(next ?? sector, sector) ?? 66);
        return {
            id: `merchant-run-${runId}`, archetype: 'merchant', name: 'Merchant\'s Cart', avatarKey: 'merchant', verb: 'merchant', level: 1,
            greeting: '', tellTint: '#fbbf24', homeTile: home, waypoints: [home], movement: 'stationary',
        };
    }, [runId, next, sector]);
    if (!run || !here || !wanderer) return null;

    const left = (ms: number) => merchantClock(ms - (clock - merchant.at));
    const act = (action: string, done: string, road?: number) => {
        if (busyRef.current) return;
        busyRef.current = true;
        setBusy(true);
        merchant.act(action, road).then((reply) => setNote(reply.ok ? done : reply.error ?? 'The merchant did not answer. Try again.'))
            .finally(() => { busyRef.current = false; setBusy(false); });
    };
    const fight = (entry: MerchantRunView['me']['fights'][number]) => {
        setOpen(false);
        const started = requestAiFight({
            opponentId: entry.sourceId, opponentLevel: level, opponentName: entry.name, battleKind: 'world', returnScreen: 'worldMap', sector,
            worldEncounter: { kind: 'merchant-run', sourceId: entry.sourceId, sector }, onResolved: () => { void merchant.refresh(); },
        });
        if (!started) { setNote('The fight could not start. Try again.'); setOpen(true); }
    };
    // The server picks who answers: a caravan guard (a world fight) or a rider (an ordinary attack on them).
    const attack = () => {
        if (busyRef.current) return;
        busyRef.current = true;
        setBusy(true);
        merchant.act('attack').then(async (reply) => {
            const match = reply.match;
            if (!reply.ok) return setNote(reply.error ?? 'The merchant did not answer. Try again.');
            if (!match) return setNote('No defender was left on the cart. It is yours.');
            if (match.kind === 'guard') return fight({ sourceId: match.sourceId, foe: 'guard', name: match.name });
            if (!onAttack) return setNote('The fight could not start. Try again.');
            setOpen(false);
            await onAttack(players.find((entry) => playerSlug(entry.name) === match.slug) ?? ({ name: match.name, village: match.village } as PlayerRecord));
        }).catch(() => setNote('The fight could not start. Try again.'))
            .finally(() => { busyRef.current = false; setBusy(false); });
    };
    const { me, stop } = run;
    const scouted = run.roads.some((road) => road.bandits !== null);
    const banditFight = me.fights.find((entry) => entry.foe === 'bandits');
    const defenders = `${stop.riders} of ${stop.seats} seats taken, ${stop.npcGuards} caravan ${stop.npcGuards === 1 ? 'guard' : 'guards'} free`;

    return <>
        <SectorWanderer key={wanderer.homeTile} wanderer={wanderer} sector={sector} playerIndex={tile} biome={biome} onEngage={() => { setNote(''); setClock(Date.now()); setOpen(true); void merchant.refresh(); }} />
        <Modal open={open} onClose={() => setOpen(false)} size="sm" title="Merchant's cart">
            <div className="sector-life-dialog" data-merchant-run={run.side ?? 'none'}>
                <p className="sector-life-task">Cargo {run.cargo} of 100. {stop.halted ? `The cart is waiting for a fight aboard to end, then leaves for sector ${run.next}.` : `The cart leaves for sector ${run.next} in ${left(run.hopInMs)}.`}</p>
                <p>{run.side === 'guard' ? `${run.guardVillage} is guarding this cart. Riders are paid for the cargo that reaches your village gate in sector ${run.destination}.`
                    : run.side === 'raid' ? `${run.raidVillage} is robbing this cart. You are paid for every defender you beat, and the cart falls when none is left.`
                        : `This run is between ${run.guardVillage}, who guard the cart, and ${run.raidVillage}, who rob it.`}</p>
                {run.stake && <p className="sector-life-help" data-merchant-stake>{run.side === 'guard'
                    ? `As the cargo stands, the delivery pays ${merchantPaidText(run.stake, 'resources')}.`
                    : `Each win pays ${merchantPaidText(run.stake, 'resources')}, when the run ends. Wins so far: ${me.wins}.`}</p>}
                <p className="sector-life-help" data-merchant-cart>On the cart: {defenders}. {stop.exposed} cargo can still spill here.</p>
                {stop.bandits === 'waiting' ? <p className="sector-life-task">Bandits are waiting on the road. They strike in {left(stop.banditsInMs)} unless a guard deals with them.</p>
                    : BANDITS[stop.bandits] && <p className="sector-life-help">{BANDITS[stop.bandits]}</p>}
                {me.out && <p role="status">You were beaten here. You are out until the cart moves on.</p>}

                {run.side === 'guard' && !me.out && (me.aboard ? <>
                    <p className="sector-life-help">You are on the cart. When raiders attack it, one defender aboard is picked at random to fight. When it moves on, you ride with it to the next sector.</p>
                    {me.matched && <p role="status">A raider is attacking the cart and you were picked. The fight is starting.</p>}
                    {me.awayMs > 0 && <p className="sector-life-help">You are scouting the road. Back on the cart in {left(me.awayMs)}.</p>}
                    {banditFight && <button type="button" onClick={() => fight(banditFight)}>Fight the bandits</button>}
                    {stop.bandits === 'waiting' && <button type="button" disabled={busy} onClick={() => act('payoff', 'You paid the bandits to stand aside.')}>Pay them off (6 cargo)</button>}
                    <p className="sector-life-task">His next road</p>
                    {run.roads.map((road) => <button key={road.sector} type="button" aria-pressed={road.chosen} disabled={busy || road.chosen}
                        onClick={() => act('road', `He will take the road to sector ${road.sector}.`, road.sector)}>
                        Sector {road.sector}{road.kind === 'detour' ? ', the long way' : ''}{road.chosen ? ' (chosen)' : ''}
                        {road.bandits === null ? '' : road.bandits ? ': bandits ahead' : ': no bandits'}{road.raiders ? `, ${road.raiders} ${road.raiders === 1 ? 'raider' : 'raiders'} seen` : ''}
                    </button>)}
                    <button type="button" disabled={busy || scouted} onClick={() => act('scout', 'You scouted the roads ahead. You are off the cart until you are back.')}>
                        {scouted ? 'Roads scouted' : 'Scout ahead (45 seconds off the cart)'}</button>
                    <button type="button" disabled={busy} onClick={() => act('push', 'The cart hurries on. Some cargo shook loose.')}>Hurry the cart on (5 cargo)</button>
                    <button type="button" disabled={busy} onClick={() => act('leave', 'You got off the cart.')}>Get off the cart</button>
                </> : <button type="button" disabled={busy || stop.riders >= stop.seats} onClick={() => act('stand', 'You are on the cart. Raiders who attack it may be sent against you.')}>
                    {stop.riders >= stop.seats ? 'The cart is full' : 'Board the cart'}</button>)}

                {run.side === 'raid' && !me.out && <>
                    <button type="button" disabled={busy || !me.canAttack} onClick={attack}>Attack the cart</button>
                    <p className="sector-life-help">You are sent against one defender picked at random: a rider or a caravan guard. Lose and you are out until the cart moves on.</p>
                </>}

                {note && <p role="status">{note}</p>}
                {run.log.length > 0 && <ul className="sector-life-help">{run.log.slice(-4).map((line, index) => <li key={`${index}:${line}`}>{line}</li>)}</ul>}
            </div>
        </Modal>
    </>;
}
