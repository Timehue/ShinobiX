import type { ExpeditionVictory } from '../../../shared/expedition-combat';

export function PartyVictory({ result }: { result: ExpeditionVictory }) {
    return <section className="party-victory" aria-label="Party victory">
        <img src="/underground/seal-crane-v1.webp" alt="" width="48" height="48" />
        <div>
            <strong>Party victory</strong>
            <span>{result.finisher} landed the finishing blow.</span>
            <small>{result.members.join(' · ')}</small>
        </div>
    </section>;
}
