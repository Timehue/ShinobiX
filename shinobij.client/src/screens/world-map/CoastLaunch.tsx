import { useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { coastInfamySpoilsPct, coastRunDurationMs, COAST_INFAMY_MAX } from '../../../../shared/coast-expeditions';
import type { CoastRunBriefing } from '../../../../shared/coast-run-brief';
import type { CoastFloor } from '../../../../shared/coast-world-rules';
import type { CoastExpeditionState, CoastExpPartyState } from '../../lib/coast-expedition-api';
import { GameArtIcon } from '../../components/GameArtIcon';
import '../../components/underground/expedition-ui.css';
import CoastExpeditionParty from './CoastExpeditionParty';
import './coast-launch.css';

type Props = {
    def: CoastRunBriefing; floors?: CoastFloor[]; state: CoastExpeditionState;
    me: string; level: number; busy: boolean; note: string; room: CoastExpPartyState | null | undefined;
    roomAct: (action: string, extra?: Record<string, unknown>) => void;
    start: (picked: string[], party: CoastExpPartyState['party']) => void;
    leave: () => void;
};

export function CoastGateBanner({ expedition, children }: { expedition: string; children: ReactNode }) {
    const banner = useRef<HTMLElement>(null);
    useLayoutEffect(() => {
        const node = banner.current!;
        const sheet = node.closest('.coast-site-sheet');
        if (sheet) sheet.scrollTop = 0;
        node.focus({ preventScroll: true });
    }, []);
    return <header className="cr-banner" ref={banner} tabIndex={-1}>
        <img alt="" src={'/coast/bosses/coast-boss-' + expedition + '.webp'} />
        {children}
    </header>;
}

function Crossing({ def }: { def: CoastRunBriefing }) {
    if (!def.trial) return <>
        <p>Bank your Spoils at a checkpoint to end the expedition. Press on to the champion for a bigger haul. Defeat or an expired clock costs everything unbanked.</p>
        {def.quest && <p className="hint">Complete {def.quest} to enter.</p>}
    </>;
    return <>
        <p>Spend Spoils on supplies or at the shrine. There is no banking here. Defeat {def.champion} to earn <strong>{def.title}</strong>{!!def.firstClearRyo && <> and {def.firstClearRyo.toLocaleString()} ryo</>} on your first clear.</p>
        <p className="hint">{def.throne ? 'Requires all three trials' : 'Requires all five territory stamps'}{def.quest && ' and ' + def.quest}. You can retry immediately.</p>
    </>;
}

export function CoastLaunch({ def, floors, state, me, level, room, busy, note, roomAct, start, leave }: Props) {
    const [picked, setPicked] = useState<string[]>([]);
    const infamy = state.infamy.reduce((sum, option) => sum + (picked.includes(option.id) ? option.cost : 0), 0);
    const party = room?.party ?? null;
    const host = !party || party.hostSlug === me;
    const minutes = coastRunDurationMs(picked) / 60_000;
    const percent = coastInfamySpoilsPct(infamy);
    const exhausted = !def.trial && state.runsLeft < 1;
    const underLevel = (room?.entry.level ?? level) < def.level;
    const toggle = (id: string) => setPicked(current => current.includes(id) ? current.filter(entry => entry !== id) : [...current, id]);
    const allowance = def.trial ? 'No daily run required' : exhausted ? 'No runs left today' : state.runsLeft === 1 ? '1 run left today' : state.runsLeft + ' runs left today';
    return <div className="coast-site-body cr-depart expedition-ui">
        <CoastGateBanner expedition={def.id}>
            <small>{def.throne ? 'Warlord throne' : def.trial ? 'Warlord trial' : 'Expedition'} · Sector {def.sector} · Lv. {def.level}+</small>
            <h3>{def.name}</h3>
            <p>{def.trial ? 'Master' : 'Champion'} · {def.champion}</p>
        </CoastGateBanner>
        <div className="cr-prep expedition-menu">
            <section>
                <h4><GameArtIcon kind="map" size={26} /> Three acts</h4>
                {floors?.length === 3 && <ol className="cr-itinerary">
                    {floors.map((floor, index) => <li key={floor.title}>
                        {floor.art && <img src={'/coast-map/' + floor.art} alt="" />}
                        <span><small>Act {['I', 'II', 'III'][index]}</small>{floor.title}</span>
                    </li>)}
                </ol>}
                <Crossing def={def} />
                {room === undefined ? <p role="status">Checking your party…</p>
                    : room ? <CoastExpeditionParty me={me} state={room} busy={busy} trial={def.trial} act={roomAct} />
                    : <section className="coast-room-duty">
                        <p role="alert">Your party and invitations could not be loaded.</p>
                        <button type="button" disabled={busy} onClick={() => roomAct("state")}>Retry party check</button>
                    </section>}
            </section>
            <section>
                {host ? <>
                    <div className="cr-odds" role="status" aria-atomic="true">
                        <div>Infamy<strong>{infamy} / {COAST_INFAMY_MAX}</strong></div>
                        <div>Time limit<strong>{minutes} min</strong></div>
                        <div>Spoils<strong>{percent}%</strong></div>
                    </div>
                    <fieldset disabled={busy}>
                        <legend><GameArtIcon kind="reward" size={26} /> Raise Infamy for more Spoils</legend>
                        {state.infamy.map(option => {
                            const on = picked.includes(option.id);
                            return <label key={option.id}>
                                <input type="checkbox" checked={on} disabled={!on && infamy + option.cost > COAST_INFAMY_MAX}
                                    onChange={() => toggle(option.id)} />
                                <span><strong>{option.name} <b>+{option.cost}</b></strong>{option.detail}</span>
                            </label>;
                        })}
                    </fieldset>
                </> : <p>Your host chooses the destination and Infamy. Mark yourself ready when you agree to set out.</p>}
                <div className="cr-sail">
                    <strong>{allowance}</strong>
                    {exhausted && <p className="hint">Return tomorrow, or explore the grounds for free.</p>}
                    {underLevel && <p className="hint">Reach level {def.level} to enter.</p>}
                    {note && <p role="alert">{note}</p>}
                    {host && <button type="button" className="cr-start" disabled={busy || room === undefined || exhausted || underLevel || !!party && !party.canStart}
                        onClick={() => start(picked, party)}>
                        {!party ? 'Set out alone' : party.canStart ? 'Set out with the party'
                            : party.members.length < party.min ? 'Invite at least one ally' : 'Waiting for everyone to ready up'}
                    </button>}
                    <button type="button" className="secondary" onClick={leave}>Back</button>
                </div>
            </section>
        </div>
    </div>;
}
