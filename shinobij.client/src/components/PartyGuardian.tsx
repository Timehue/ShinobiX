import { guardianIntent, guardianLimit, guardianMasks, guardianMoves, type GuardianBattle } from '../../../shared/party-guardian';
import type { RelayView } from '../../../shared/seal-relay';
import { ExpeditionActor } from './underground/ExpeditionActor';

export function PartyGuardian({ battle, members, pending, send }: {
    battle: GuardianBattle; members: RelayView['members']; pending: boolean;
    send: (op: string, sign?: number) => void;
}) {
    const me = members.findIndex(m => m.self);
    const [name, figure] = guardianMasks[battle.mask]!;
    const { target, kind, furious, hit } = guardianIntent(battle);
    const mark = members[target]!.name;
    const intent = {
        rush: ['Rush', 'A teammate must Cover ' + mark + ' or lose ' + hit + ' bond. A protected Strike from ' + mark + ' deals double.'],
        chant: ['Binding chant', 'Anyone except ' + mark + ' can Sever for 5 bonus damage. Otherwise lose ' + hit + ' bond and deal no damage.'],
        mirror: ['Mirror', 'If ' + mark + ' attacks, their blow fails and costs ' + hit + ' bond. Cover or Focus is safe.'],
        opening: ['Exposed', 'No incoming attack. Strike deals 5 this turn.'],
    }[kind];
    return <section className="party-guardian" aria-label="Guardian battle">
        <header>
            <div className="guardian-portrait" data-intent={kind}>
                <img alt="" src={'/underground/catacombs-' + figure + '.webp'} />
                <ExpeditionActor kind={'catacombs-' + figure} seed={name} right />
            </div>
            <div>
                <small>Turn {battle.turn} of {guardianLimit}{furious && ' · Enraged'}</small>
                <h3>{name}</h3>
                <label>Guardian {battle.hp}/{battle.max}<progress value={battle.hp} max={battle.max} /></label>
                <label>Party bond {battle.bond}/9<progress value={battle.bond} max={9} /></label>
            </div>
        </header>
        <div className="guardian-intent" aria-live="polite" key={battle.turn}>
            {battle.report && <small>{battle.report}</small>}
            <strong>{intent[0]}</strong> {intent[1]}
        </div>
        <ul>{members.map((m, i) => <li key={m.name}>
            <b>{m.name}{m.self ? ' (you)' : ''}</b>
            <span>{battle.chakra[i]}/4 chakra</span>
            <strong>{battle.moves[i] == null ? 'Choosing' : guardianMoves[battle.moves[i]!]![0]}</strong>
        </li>)}</ul>
        {battle.moves[me] == null ? <div className="guardian-moves">
            {guardianMoves.map(([label, hint, cost], i) => <button key={label} disabled={pending || battle.chakra[me]! < cost}
                onClick={() => send('move', i)}>{label} {cost > 0 ? '−' + cost : '+' + (-cost)}<small>{hint}</small></button>)}
        </div> : <p role="status">Move locked. Waiting for the party.</p>}
        <small>Defeat the guardian in eight turns with bond remaining. A loss lets you retry for free.</small>
        {me === 0 && <button disabled={pending} onClick={() => send('retreat')}>Withdraw party</button>}
    </section>;
}
