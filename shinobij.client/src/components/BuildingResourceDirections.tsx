import { useEffect, useRef, useState } from 'react';
import type { BuildingPoint, BuildingResourceLead, SectorBuilding } from '../../../shared/sector-building-types';

type Props = {
    player: string; building: SectorBuilding; recipe?: string; ingredient?: number; label: string;
    walk: (target: BuildingPoint) => void;
};

export function BuildingResourceDirections({player, building, recipe, ingredient, label, walk}: Props) {
    const [lead, setLead] = useState<BuildingResourceLead>();
    const [message, setMessage] = useState('');
    const [busy, setBusy] = useState(false);
    const pending = useRef<AbortController | undefined>(undefined);
    useEffect(() => () => pending.current?.abort(), []);

    async function ask(depart = false) {
        pending.current?.abort();
        const request = new AbortController();
        pending.current = request;
        setBusy(true);
        try {
            const query = new URLSearchParams({playerName: player, sector: String(building.sector), guide: building.id});
            if (recipe && ingredient !== undefined) {
                query.set('recipeId', recipe);
                query.set('ingredient', String(ingredient));
            }
            const response = await fetch(`/api/sector/buildings?${query}`, {signal: request.signal});
            if (!response.ok) throw new Error();
            const {lead: fresh} = await response.json() as {lead: BuildingResourceLead | null};
            if (request.signal.aborted) return;
            setLead(fresh ?? undefined);
            if (!fresh) {
                setMessage(recipe ? 'Rin knows of no open gathering site for that ingredient right now.' : 'Ume checked the nearby meadows. No patch is ready to harvest right now.');
            } else if (depart && lead?.target.sector === fresh.target.sector && lead.target.tile === fresh.target.tile && lead.material === fresh.material) {
                walk(fresh.target);
            } else {
                setMessage(depart ? 'The gathering conditions changed. Here is the current route.' : '');
            }
        } catch {
            if (!request.signal.aborted) { setLead(undefined); setMessage('The keeper could not check the gathering sites. Ask again.'); }
        } finally {
            if (!request.signal.aborted) setBusy(false);
        }
    }
    return <div>
        <button type="button" disabled={busy} onClick={() => void ask()}>{label}</button>
        <div role="status">{busy ? 'Checking the gathering sites…' : message}</div>
        {lead && <p><strong>{lead.target.label}</strong> · {lead.target.description} (S{lead.target.sector})<br/>
            {lead.incidental ? 'Possible additional find' : 'Gather here'} · {lead.material}<br/>
            <button type="button" disabled={busy} onClick={() => void ask(true)}>Walk to the gathering site</button></p>}
    </div>;
}
