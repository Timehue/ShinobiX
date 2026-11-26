import { useState } from 'react';
import { emptyPetGrowthAllocation, petGrowthPointsEarned, petSpecializationGrowth, type GrowthAttribute } from '../../lib/pet-balance';
import type { JourneyChoice, JourneyProgress } from '../../../../shared/first-pact-journey';

const attributes = [
    ['vitality','Vitality','HP'], ['power','Power','attack'], ['guard','Guard','defense'], ['agility','Agility','speed'],
] as const;
type Draft = Partial<Record<GrowthAttribute, string>>;
type Allocation = ReturnType<typeof emptyPetGrowthAllocation>;
type Props = { journey: JourneyProgress; choices: JourneyChoice[]; busy: boolean; save: (key: string, points: Allocation) => Promise<boolean> };

export function JourneyTrainingBench({ journey, choices, busy, save }: Props) {
    const [key, select] = useState(journey.party[0]);
    const [drafts, setDrafts] = useState<Record<string,Draft>>({});
    const [receipt, setReceipt] = useState('');
    const member = journey.members.find(p => p.key === key);
    const companion = choices.find(p => p.key === key);
    const saved = member?.allocation ?? {};
    const earned = petGrowthPointsEarned(member?.level ?? 1);
    const allocation = emptyPetGrowthAllocation();
    const draft = drafts[key] ?? {};
    let changed = false;
    let error = '';
    for (const [stat, label] of attributes) {
        const floor = saved[stat] ?? 0;
        const value = Number(draft[stat] ?? floor);
        allocation[stat] = value;
        changed ||= value !== floor;
        if (!Number.isSafeInteger(value) || value < floor)
            error ||= label+' must be a whole number of '+floor+' or more.';
    }
    const left = earned - Object.values(allocation).reduce((sum, n) => sum + n, 0);
    if (left < 0) error ||= 'Remove '+(-left)+' points to fit this companion’s budget.';
    const unavailable = !member || !companion || !!companion.disabled;
    function edit(stat: GrowthAttribute, value: string) {
        setReceipt('');
        setDrafts(previous => ({ ...previous, [key]:{ ...previous[key], [stat]:value } }));
    }
    function clearDraft() { setDrafts(previous => { const next = {...previous}; delete next[key]; return next; }); }
    async function commit() {
        if (unavailable || busy || error || !changed) return;
        if (await save(key, allocation)) {
            clearDraft();
            setReceipt('Training saved for '+companion!.name+'.');
        }
    }
    return <>
        <h2>Journey Growth Points</h2>
        <label>Companion <select value={key} disabled={busy} onChange={e=>{select(e.target.value);setReceipt('');}}>
            {journey.party.map(id=><option value={id} key={id}>{choices.find(p=>p.key===id)?.name ?? journey.finalistNames?.[id] ?? 'Away'}</option>)}
        </select></label>
        <p>Each journey level earns three points. Saving commits them to this companion for the crossing.</p>
        <fieldset className="journey-training-stats" disabled={busy || unavailable}><legend>Journey level {member?.level ?? 1}</legend>
            {attributes.map(([stat, label, effect]) => {
                const value = allocation[stat], floor = saved[stat] ?? 0;
                const percent = petSpecializationGrowth(value, stat === 'agility') * 100;
                return <div key={stat} className="journey-training-stat">
                    <div><label htmlFor={'journey-points-'+stat}>{label}</label><small>{Number.isSafeInteger(value) && value >= floor && value <= earned ? '+'+Number(percent.toFixed(3))+'% of base '+effect : 'Base '+effect}</small></div>
                    <button aria-label={'Remove one '+label+' point'} disabled={value<=floor} onClick={()=>edit(stat,String(Math.max(floor,Math.floor(value)-1)))}>−</button>
                    <input id={'journey-points-'+stat} type="number" inputMode="numeric" min={floor} max={earned} step={1} value={draft[stat] ?? floor} onChange={e=>edit(stat,e.target.value)}/>
                    <button aria-label={'Add one '+label+' point'} disabled={left<=0} onClick={()=>edit(stat,String(Math.max(floor,Math.floor(value)+1)))}>+</button>
                </div>;
            })}
        </fieldset>
        <p role="status" className={error ? 'journey-training-warning' : undefined}>{unavailable ? 'This companion is unavailable. Change your party at the bowls.' : error || receipt || left+' points available'}</p>
        <button disabled={!changed || busy} onClick={()=>{clearDraft();setReceipt('');}}>Undo edits</button>
        <button disabled={unavailable || !changed || busy || !!error} onClick={()=>void commit()}>Save training</button>
    </>;
}
