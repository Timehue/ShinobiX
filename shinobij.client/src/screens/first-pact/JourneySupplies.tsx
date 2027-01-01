import { useEffect, useRef, useState } from 'react';
import type { Character } from '../../types/character';
import { journeySupplies, journeyTreat, supplyUse, treatXp } from './journey-supplies';
import type { useJourneyOrder } from './use-journey-order';

const money = (n: number) => n.toLocaleString('en-US') + ' ryo';

type Props = {
    character: Character;
    shop: boolean;
    order: ReturnType<typeof useJourneyOrder>;
    openShop: () => void;
    openBag: () => void;
    sealsOnly?: boolean;
    party?: string[];
    /** What this pedlar sells besides the everyday stock. */
    shelf?: readonly string[];
};

function GiveTreat({ character, party, order }: Pick<Props, 'character' | 'party' | 'order'>) {
    const pets = (party ?? []).flatMap(key=>character.pets?.filter(pet=>'owned:'+pet.id===key) ?? []);
    const [who, choosePet] = useState('');
    const [now, setNow] = useState(Date.now);
    const pet = pets.find(pet=>pet.id===who) ?? pets[0];
    const allowance = pet && journeyTreat(pet, now);
    const resetsAt = allowance?.resetsAt;
    useEffect(()=>{
        if (!resetsAt) return;
        const timer = window.setTimeout(()=>setNow(Date.now()),Math.max(0,resetsAt-Date.now()+100));
        return ()=>window.clearTimeout(timer);
    },[resetsAt]);
    if (!pet) return <p>Treats are for companions in your carried roster. Bring one along to share a Treat on the road.</p>;
    return <div className="pact-feed" hidden={!!order.pendingTreat}>
        <label>Give a Treat to
            <select data-gamepad-horizontal-select="true" value={pet.id} onChange={e=>{order.clear();choosePet(e.target.value);}} disabled={order.busy}>
                {pets.map(p=><option key={p.id} value={p.id}>{p.nickname || p.name} · Lv {p.level}</option>)}
            </select>
        </label>
        <small>{allowance.remaining.toLocaleString('en-US')} food XP left today</small>
        <button type="button" className="pact-action" disabled={order.busy || !!allowance.reason}
            onClick={()=>void order.feed(pet)}>{allowance.reason || 'Give 1 Treat · +'+treatXp+' XP'}</button>
    </div>;
}

export function JourneySupplies({ character, shop, order, openShop, openBag, sealsOnly, party, shelf }: Props) {
    const { items, discount, wallet } = journeySupplies(character, shelf);
    const rows = items.filter(line => (!sealsOnly || line.seal) && (shop ? line.stocked : line.count > 0));
    const [selected, select] = useState('');
    const [qty, changeQty] = useState<number | ''>(1);
    const shelves = useRef<HTMLDivElement>(null);
    const { busy, unconfirmed, receipt, error, clear, given, pendingTreat } = order;
    const line = rows.find(row => row.item.id === (unconfirmed?.itemId ?? selected)) ?? rows[0];
    const confirmed = receipt && items.find(row => row.item.id === receipt.id);
    const pending = unconfirmed && items.find(row => row.item.id === unconfirmed.itemId);
    const amount = Math.min(qty || 1, line?.maximum || 1);
    const total = amount * (line?.unit ?? 0);
    const locked = busy || !!unconfirmed;
    useEffect(() => {
        // Disabled actions can lose focus. Return to the item or the empty
        // bag's shop link, never a second purchase or another feeding.
        if (busy || !(error || (shop ? receipt || unconfirmed : given || pendingTreat))) return;
        const root = shelves.current?.closest('section');
        if (!root || (document.activeElement !== document.body && !root.contains(document.activeElement))) return;
        const retry = shop ? unconfirmed : pendingTreat;
        root.querySelector<HTMLElement>(retry ? '[data-pact-start]' : '[aria-pressed=true]:enabled, .pact-shop-link')?.focus({preventScroll:true});
        root.querySelector<HTMLElement>('[role=status], [role=alert]')?.scrollIntoView({block:'nearest'});
    }, [busy, shop, receipt, unconfirmed, error, given, pendingTreat]);
    function choose(id: string) {
        if (locked || selected === id) return;
        clear();
        select(id);
        changeQty(1);
    }
    function adjust(next: number | '') {
        clear();
        changeQty(next === '' || !Number.isFinite(next) ? '' : Math.min(line.maximum, Math.max(1, Math.floor(next))));
    }
    function inspect(id: string, fromKeys: boolean) {
        choose(id);
        requestAnimationFrame(() => {
            const details = shelves.current?.querySelector<HTMLElement>('.pact-item');
            if (fromKeys) details?.querySelector<HTMLElement>('.pact-action:enabled')?.focus({preventScroll:true});
            details?.scrollIntoView({ block:'nearest' });
        });
    }
    return <section className="pact-pack" aria-label={shop ? 'Road shop' : 'Journey bag'}>
        <header className="pact-heading">
            <span>{shop ? 'Supplies' : 'Inventory'}</span>
            <h2>{shop ? 'Road shop' : 'Your bag'}</h2>
            <strong><img src="/ui/icon-96/ryo.webp" alt=""/>{money(wallet)}</strong>
        </header>
        <p className="pact-pack-caption">{shop
            ? 'Paid from your regular purse.' + (discount ? ' Includes your ' + discount + '% discount.' : '')
            : 'Beast Seals and supplies carried between journeys.'}</p>
        {!shop && order.pendingTreat && <div role="alert">
            <p>Check whether {order.pendingTreat.name} received the Treat. This repeats the same request.</p>
            <button data-pact-start disabled={busy || !!unconfirmed} type="button" onClick={()=>void order.feed()}>Check Treat</button>
        </div>}
        {!shop && order.given && <p className="pact-given" role="status">{order.given}</p>}
        {!shop && error && <p role="alert">{error}</p>}
        <div className="pact-shelves" ref={shelves}>
            <div className="pact-lines" role="group" aria-label={shop ? 'Shop stock' : 'Carried supplies'}>
                {rows.map(row => <button key={row.item.id} type="button" aria-pressed={line === row}
                    disabled={locked} onFocus={event => {
                        if (line !== row && event.currentTarget.matches(':focus-visible')) choose(row.item.id);
                    }} onClick={event => inspect(row.item.id, event.detail === 0)}>
                    <img src={row.item.image} width="42" height="42" alt="" />
                    <span><strong>{row.item.name}</strong><small>{shop ? money(row.unit) : row.seal ? 'Binding' : row.item.slot === 'potion' ? 'Recovery' : row.item.id.startsWith('consum-') ? 'Pet battle' : 'Pet food'}</small></span>
                    <b>×{row.count}<span className="ui-sr-only"> in bag</span></b>
                </button>)}
                {!rows.length && <p>No Beast Seals or supplies yet. Pick up a seal before you meet a wild companion.</p>}
                {!sealsOnly && <button className="pact-shop-link" type="button" onClick={shop ? openBag : openShop}>
                    <img src={'/ui/icon-96/' + (shop ? 'supply' : 'shop') + '.webp'} width="28" height="28" alt=""/>
                    {shop ? 'Check bag' : 'Visit road shop'} <b aria-hidden="true">›</b>
                </button>}
            </div>
            {line && <div className="pact-item" role="group" aria-label="Item details">
                <div className="pact-item-top">
                    <img src={line.item.image} alt="" width="74" height="74"/>
                    <div><h3>{line.item.name}</h3>
                        <small>In bag {line.count} / {line.cap}</small>
                        {line.seal && <strong>Binding power ×{line.seal.power}</strong>}
                    </div>
                </div>
                <p>{supplyUse(line)}</p>
                {shop && (pending && unconfirmed ? <div role="alert">
                    <p>Waiting for a receipt for {pending.item.name} ×{unconfirmed.qty}. Retrying sends the same order.</p>
                    <button data-pact-start className="pact-action" disabled={busy} onClick={() => void order.buy(pending, unconfirmed.qty)}>Retry same order</button>
                </div> : line.reason ? <p className="pact-stock-limit">{line.reason}</p> : <>
                    <div className="pact-quantity" role="group" aria-label="Quantity">
                        <button type="button" aria-label="Buy one fewer" disabled={busy || amount <= 1} onClick={() => adjust(amount - 1)}>−</button>
                        <input type="number" inputMode="numeric" min="1" max={line.maximum} aria-label="Quantity" disabled={busy}
                            data-gamepad-stepper="true"
                            value={qty === '' ? '' : amount} onChange={event => adjust(event.target.value === '' ? '' : event.target.valueAsNumber)}
                            onBlur={() => { if (qty === '') changeQty(1); }}/>
                        <button type="button" aria-label="Buy one more" disabled={busy || amount >= line.maximum} onClick={() => adjust(amount + 1)}>+</button>
                        <button type="button" disabled={busy || amount === line.maximum} onClick={() => adjust(line.maximum)}>Max</button>
                    </div>
                    <div className="pact-total"><span>Ryo left</span><b>{(wallet - total).toLocaleString('en-US')}</b></div>
                    <button type="button" className="pact-action" disabled={busy || !qty} onClick={() => {
                        void order.buy(line, amount).then(() => changeQty(1));
                    }}>{busy ? 'Buying…' : 'Buy ×' + amount + ' for ' + money(total)}</button>
                </>)}
                {!shop && line.item.id === 'pet-treat' && !unconfirmed &&
                    <GiveTreat character={character} party={party} order={order}/>}
                {!shop && line.stocked && <button className="pact-action" disabled={busy} onClick={() => { select(line.item.id); openShop(); }}>Buy more</button>}
                {shop && error && <p role="alert">{error}</p>}
                {confirmed && receipt && <p role="status" className="pact-receipt">Packed {confirmed.item.name} ×{receipt.quantity} for {money(receipt.total)}.</p>}
            </div>}
        </div>
    </section>;
}
