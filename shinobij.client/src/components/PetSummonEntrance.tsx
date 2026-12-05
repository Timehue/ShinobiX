import { useState, type CSSProperties, type ReactNode } from 'react';

/**
 * DOM counterpart of the Colosseum's Beast Seal release. A clan spirit passes
 * its own painted arrival `plate` (painted on black, screen-blended), which
 * replaces the Beast Seal card and the ring and pillar.
 */
export function PetSummonEntrance({ children, enabled = true, color = '#f0c463', plate }: { children: ReactNode; enabled?: boolean; color?: string; plate?: string }) {
    const [settled, setSettled] = useState(!enabled);
    return <span className={`pet-summon-entrance${settled ? '' : ' is-summoning'}${plate ? ' has-plate' : ''}`} style={{ '--pet-summon-color': color } as CSSProperties}
        onAnimationEnd={event => { if (event.animationName === 'pet-summon-rise') setSettled(true); }}>
        <span className="pet-summon-body">{children}</span>
        {!settled && (plate
            ? <img className="pet-summon-plate" src={plate} alt="" aria-hidden="true" />
            : <img className="pet-summon-card" src="/items/beast-seal-reinforced.webp" alt="" aria-hidden="true" />)}
    </span>;
}
