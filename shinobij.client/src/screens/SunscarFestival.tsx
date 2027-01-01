import { GameLettering } from '../components/GameLettering';
import { VillageScene } from '../components/VillageScene';
import { getVillageView } from '../lib/village-view';
import { lazy, Suspense, useEffect, useLayoutEffect, useRef, useState, type Dispatch, type ReactNode, type SetStateAction } from 'react';
import type { GameItem } from '../types/combat';
import type { Character, VersionedCharacterCommit } from '../types/character';
import type { CaravanCombatCatalogs } from '../features/sunscar/CaravanBattle';
import { SunscarExchange, SunscarExchangeEntrance } from '../components/SunscarExchange';
import { BlackMarketCrate } from '../components/BlackMarketCrate';
import { brokerCertificateCount, type BrokerPayment } from '../../../shared/sunscar/broker-certificates';
import { pendingBrokerPullIntent } from '../lib/black-market-intent';
import { pullBlackMarket, describeReward, useBlackMarketUsage, BLACK_MARKET_COST, BLACK_MARKET_CERTIFICATE_COST, BLACK_MARKET_DAILY_CAP, type BlackMarketReward } from '../lib/black-market';
import { rallyActive as activeRally, rallyRank } from '../../../shared/sunscar/rally-championship';
import { caravanRank } from '../../../shared/sunscar/caravan-types';
import { serverNow } from '../lib/server-clock';
import festBg from '../assets/festival/sunscar-festival-v2.webp';
import '../styles/sunscar-modes.css';
import '../styles/sunscar-caravan.css';
import '../styles/sunscar-responsive.css';
import '../styles/sunscar-hub.css';
import '../styles/broker-certificates.css';
import type { Screen } from '../types/core';
import { peekExchangeReturnContext } from '../lib/exchange-return';

const PetRally = lazy(() => import('../features/sunscar/PetRally'));
const CaravanRun = lazy(() => import('../features/sunscar/CaravanRun'));
// Mount inside Suspense so navigation waits for the destination, not its loader.
function FestivalDestination({ children }: { children: ReactNode }) {
    useLayoutEffect(() => {
        const center = document.querySelector('.center-game.screen-sunscarFestival');
        const heading = center?.querySelector<HTMLElement>('h1');
        heading?.setAttribute('tabindex', '-1');
        heading?.focus({ preventScroll: true });
        document.scrollingElement?.scrollTo({ top: 0, behavior: 'instant' });
        center?.scrollTo({ top: 0, behavior: 'instant' });
    }, []);
    return children;
}
export function SunscarFestival({ character, onVersionedCharacter, setCreatorItems, setScreen, fromFirstPact, ...catalogs }: CaravanCombatCatalogs & {
    fromFirstPact?:boolean;
    character: Character; onVersionedCharacter: VersionedCharacterCommit; setCreatorItems: Dispatch<SetStateAction<GameItem[]>>;
    setScreen: (screen: Screen) => void;
}) {
    const [walk, setWalk] = useState(() => getVillageView() === 'walk');
    const [mode, setMode] = useState<'hub' | 'rally' | 'caravan' | 'exchange' | 'broker'>(() =>
        fromFirstPact || peekExchangeReturnContext(character.name) ? 'exchange' : walk && pendingBrokerPullIntent(character.name) ? 'broker' : 'hub');
    const [hubPosition, setHubPosition] = useState<{ document: number; center: number; selector: string } | null>(null);
    function openDestination(destination: 'rally' | 'caravan' | 'exchange' | 'broker', onFoot = false) {
        setHubPosition({
            document: document.scrollingElement?.scrollTop ?? 0,
            center: document.querySelector('.center-game.screen-sunscarFestival')?.scrollTop ?? 0,
            selector: onFoot ? '.sunscar-street .village-walk-surface' : walk ? '[data-festival="' + destination + '"]' :
                destination === 'exchange' ? '.sunscar-exchange-entrance button' : `.sunscar-attraction-${destination} button`,
        });
        setMode(destination);
    }
    useLayoutEffect(() => {
        if (mode !== 'hub' || !hubPosition) return;
        const position = hubPosition;
        document.scrollingElement?.scrollTo({ top: position.document, behavior: 'instant' });
        document.querySelector('.center-game.screen-sunscarFestival')?.scrollTo({ top: position.center, behavior: 'instant' });
        document.querySelector<HTMLElement>(position.selector)?.focus({ preventScroll: true });
    }, [mode, hubPosition]);
    const [today, setToday] = useState(() => new Date(serverNow()).toISOString().slice(0, 10));
    useEffect(() => { const timer = window.setInterval(() => setToday(new Date(serverNow()).toISOString().slice(0, 10)), 60_000); return () => window.clearInterval(timer); }, []);
    const [bmBusy, setBmBusy] = useState(false);
    const bmBusyRef = useRef(false);
    const [brokerPayment, setBrokerPayment] = useState<BrokerPayment>('ryo');
    const pendingPull = pendingBrokerPullIntent(character.name);
    const selectedPayment = pendingPull?.payment ?? brokerPayment;
    const certificates = brokerCertificateCount(character);
    const brokerButtonRef = useRef<HTMLButtonElement>(null);
    // Shared with the player card's Sealed Crates cell; every pull's reply updates both.
    const bmUsed = useBlackMarketUsage(character.name, today);
    const bmAtCap = bmUsed !== null && bmUsed >= BLACK_MARKET_DAILY_CAP;
    // A certificate covers half the stake; the purse pays the other half.
    const bmPrice = selectedPayment === 'certificate' ? BLACK_MARKET_CERTIFICATE_COST : BLACK_MARKET_COST;
    const bmCanPay = (selectedPayment !== 'certificate' || certificates > 0) && character.ryo >= bmPrice;
    const bmActionLabel = bmBusy ? 'Preparing crate…' : pendingPull ? 'Recover pending crate' : bmAtCap ? 'Daily crates claimed'
        : selectedPayment === 'certificate' && certificates < 1 ? 'No certificates remaining'
        : !bmCanPay ? 'More ryo required'
        : selectedPayment === 'certificate' ? 'Redeem certificate · Half-price crate' : 'Buy a sealed crate';
    const [bmReveal, setBmReveal] = useState<BlackMarketReward | null>(null);
    const [brokerLog, setBrokerLog] = useState('A sealed crate. A closely guarded secret. Take your chances with the Broker’s collection.');
    async function buyCrate() {
        if (bmBusyRef.current) return;
        bmBusyRef.current = true; setBmBusy(true);
        try {
            const res = await pullBlackMarket(character.name, selectedPayment);
            // Paid even if a newer save was adopted first and this commit is refused
            // as stale (the coordinator then reads the stored save back).
            // A declined purchase can also correct a stale certificate balance.
            if (res.character) onVersionedCharacter(res.character, res._saveVersion);
            if (!res.ok || !res.reward || !res.character) { setBrokerLog(res.error ?? 'The Broker is unavailable.'); return; }
            setBmReveal(res.reward);
            setBrokerLog(res.reward.label + '. ' + describeReward(res.reward) + '.');
        } finally { bmBusyRef.current = false; setBmBusy(false); }
    }
    if (mode === 'exchange') return <FestivalDestination key="exchange"><SunscarExchange key={character.name} character={character} onVersionedCharacter={onVersionedCharacter} setCreatorItems={setCreatorItems} onNavigate={setScreen}
        fromFirstPact={fromFirstPact} onBack={() => fromFirstPact?setScreen('firstPact'):setMode('hub')}/></FestivalDestination>;
    if (mode === 'rally' || mode === 'caravan') return <Suspense fallback={<div className="sunscar-mode sunscar-loading" role="status">Opening the festival grounds…</div>}><FestivalDestination key={mode}>{mode === 'rally'
        ? <PetRally key={character.name} character={character} onVersionedCharacter={onVersionedCharacter} onBack={() => setMode('hub')}/>
        : <CaravanRun {...catalogs} key={character.name} character={character} onVersionedCharacter={onVersionedCharacter} onBack={() => setMode('hub')}/>}</FestivalDestination></Suspense>;
    const rally = character.sunscarRally, caravan = character.sunscarCaravan;
    const rallyActive = activeRally(rally?.current, today);
    const caravanActive = caravan?.current && !caravan.current.result;
    const rallyUsed = rally?.lastEntryDay === today;
    const caravanUsed = caravan?.lastEntryDay === today;
    const crate = <BlackMarketCrate reward={bmReveal} onClose={() => setBmReveal(null)} returnFocusRef={brokerButtonRef}/>;
    const broker = <section className="sunscar-broker sunscar-poster"><div className="sunscar-broker-art sunscar-poster-art"><img className="sunscar-broker-market-art" src="/ui/menu-v1/market.webp" loading="lazy" decoding="async" alt="The Broker guarding a sealed treasure chest in Sunscar’s lantern-lit black market"/></div><div className="sunscar-broker-copy sunscar-poster-copy"><p className="sunscar-eyebrow">The Black Market</p><h2>The Broker</h2><p role="status">{brokerLog}</p>
            <div className="sunscar-crate-price sunscar-poster-meta">
                <strong>{bmPrice.toLocaleString()} <small>{selectedPayment === 'certificate' ? 'Ryo + certificate' : 'Ryo / crate'}</small></strong>
                <span>{bmUsed !== null ? `${bmUsed}/${BLACK_MARKET_DAILY_CAP} claimed today` : `${BLACK_MARKET_DAILY_CAP} crates per day`}</span>
            </div>
            <div className="broker-purchase-actions">
                <div className="broker-payment-option"><img src="/ui/menu-v1/certificate.webp" loading="lazy" alt="" width={46} height={46}/><label>Pay with
                    <select aria-label="Sealed crate payment" value={selectedPayment} disabled={bmBusy || !!pendingPull} onChange={event => setBrokerPayment(event.target.value as BrokerPayment)}>
                        <option value="ryo">{BLACK_MARKET_COST.toLocaleString()} Ryo</option>
                        <option value="certificate" disabled={certificates < 1}>Certificate ({certificates})</option>
                    </select>
                </label></div>
                <button ref={brokerButtonRef} onClick={() => void buyCrate()} disabled={bmBusy || !pendingPull && (!bmCanPay || bmAtCap)}>{bmActionLabel}</button>
            </div>
            <small>Your purse: {character.ryo.toLocaleString()} Ryo · {certificates} certificate{certificates === 1 ? '' : 's'}<span className="broker-payment-note">Paid and certificate crates share the 10-crate daily limit.</span></small>
        </div></section>;
    if (mode === 'broker') return <FestivalDestination key="broker">
        <div className="sunscar-mode sunscar-hub-refined sunscar-broker-visit">
            {crate}
            <button type="button" className="sunscar-back" disabled={bmBusy} onClick={() => setMode('hub')}>← Sunscar Festival</button>
            <h1>The Black Market</h1>
            <div className="sunscar-market-row">{broker}</div>
        </div>
    </FestivalDestination>;
    if (walk) {
        const tents = [
            { id: 'rally', name: 'Pet Rally', label: rallyActive ? 'Resume Grand Prix' : 'Pet Rally', status: rallyActive ? 'In progress' : rallyUsed ? 'Practice open' : 'Entry available' },
            { id: 'caravan', name: 'Caravan Run', label: caravanActive ? 'Rejoin your caravan' : 'Caravan Run', status: caravanActive ? 'On the road' : caravanUsed ? 'Complete today' : 'Ready to depart' },
            { id: 'exchange', name: 'Exchange', label: 'Enter the Exchange', status: 'Trade with players' },
            { id: 'broker', name: 'The Broker', label: 'The Broker', status: pendingPull ? 'Recover pending crate' : bmUsed === null ? 'Black Market' : bmUsed + '/' + BLACK_MARKET_DAILY_CAP + ' crates today' },
        ] as const;
        return <section className="sunscar-street" aria-label="Sunscar Festival">
            <VillageScene place="sunscar" character={character} setScreen={setScreen} fallback={() => setWalk(false)}
                destinations={tents.map(({ id, name }) => ({ id, name, action: () => openDestination(id, true) }))}/>
            <nav aria-label="Today at Sunscar">
                {tents.map(({ id, label, status }) => <button key={id} type="button" data-festival={id}
                    aria-label={label} aria-describedby={'sunscar-' + id} onClick={() => openDestination(id)}>
                    {label}<small id={'sunscar-' + id}>{status}</small>
                </button>)}
            </nav>
        </section>;
    }
    return <div className="sunscar-mode sunscar-festival-hub sunscar-hub-refined">
        {crate}
        <header className="sunscar-new-hero" style={{ backgroundImage: 'linear-gradient(90deg, #090f16e8, #090f1620 85%), linear-gradient(0deg, var(--sj-background), transparent 65%), url(' + festBg + ')' }}>
            <span className="sunscar-location">The Land of Wind / Sector 54</span>
            <div className="sunscar-hero-copy"><p className="sunscar-eyebrow">Cactus Flats</p><h1><GameLettering text="Sunscar Festival" /></h1><p>Where the desert gathers.</p><span>Race beneath the pennants. Find your fortune beyond the dunes.</span></div>
        </header>
        <div className="sunscar-daily-ledger" role="group" aria-label="Today at Sunscar"><span><small>Grand Prix</small><strong>{rallyActive ? 'In progress' : rallyUsed ? 'Complete for today' : 'Entry available'}</strong></span><span><small>Caravan</small><strong>{caravanActive ? 'On the road' : caravanUsed ? 'Complete for today' : 'Departure available'}</strong></span><span><small>Race practice</small><strong>Always open</strong></span></div>
        <div className="sunscar-hub-heading"><p className="sunscar-eyebrow">Beyond the gates</p><h2>Choose your adventure</h2></div>
        <div className="sunscar-attractions">
            <section className="sunscar-attraction sunscar-attraction-rally sunscar-poster"><div className="sunscar-attraction-art sunscar-poster-art"><img src={festBg} className="sunscar-racing-art" alt="The racing court beneath Sunscar’s pennants"/></div><div className="sunscar-attraction-copy sunscar-poster-copy">
                <p className="sunscar-eyebrow">01 / Kael’s race grounds</p><h2>Pet Rally</h2><p>Race your companion through desert circuits. Master every leap, turn and burst.</p>
                <div className="sunscar-attraction-status sunscar-poster-meta">{rallyActive ? 'Grand Prix in progress · ' + rally!.current!.results.length + '/3 races' : rallyUsed ? 'Grand Prix complete · ' + (rally?.current?.reward?.ryo ?? 0).toLocaleString() + ' Ryo' : 'Entry available · ' + rallyRank(rally?.reputation ?? 0).name}<span>{rally?.reputation ?? 0} reputation</span></div>
                <button onClick={() => openDestination('rally')}>{rallyActive ? 'Resume Grand Prix' : 'Visit the race grounds'} <span aria-hidden="true">↗</span></button><small>Bring your own companion · Skill-based racing</small>
            </div></section>
            <section className="sunscar-attraction sunscar-attraction-caravan sunscar-poster"><div className="sunscar-attraction-art sunscar-poster-art"><img src={festBg} className="sunscar-dispatch-art" alt="A caravan leaving the Sunscar gate"/></div><div className="sunscar-attraction-copy sunscar-poster-copy">
                <p className="sunscar-eyebrow">02 / Miraa’s shinobi dispatch</p><h2>Caravan Run</h2><p>Take point on a shinobi escort mission. Scout the dunes, guard sealed cargo, and face rogue ninja beyond the village gates.</p>
                <div className="sunscar-attraction-status sunscar-poster-meta">{caravanActive ? 'On the road · ' + caravan.current!.visited.length + '/' + caravan.current!.contract.nodes + ' legs' : caravanUsed ? 'Manifest closed · ' + (caravan?.current?.result?.ryo ?? 0).toLocaleString() + ' Ryo' : 'Departure available · ' + caravanRank(caravan?.reputation ?? 0).name}<span>{caravan?.reputation ?? 0} reputation</span></div>
                <button onClick={() => openDestination('caravan')}>{caravanActive ? 'Rejoin your caravan' : 'Read today’s contracts'} <span aria-hidden="true">↗</span></button><small>Shinobi escort missions · Your real combat loadout</small>
            </div></section>
        </div>
        <div className="sunscar-hub-heading"><p className="sunscar-eyebrow">Under the lanterns</p><h2>The trading quarter</h2></div>
        <div className="sunscar-market-row"><SunscarExchangeEntrance onOpen={() => openDestination('exchange')}/>{broker}</div><footer className="sunscar-hub-footer">The lanterns stay lit. Daily entries renew at 00:00 UTC.</footer>
    </div>;
}
