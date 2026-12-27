import { useRef, useState } from 'react';
import { emptyPetGrowthAllocation, petGrowthPointsEarned, petSpecializationGrowth, type GrowthAttribute } from '../../lib/pet-balance';
import { earnedJourneyLevel, type JourneyChoice, type JourneyProgress } from '../../../../shared/first-pact-journey';
import { journeyMemberXp, journeyTrainingLimit } from '../../../../shared/first-pact-experience';
import { JourneyExperienceBar } from './JourneyExperience';
import { journeyPointsLeft, planJourneyTraining, trainingPlans } from './journey-training-plan';

const attributes = [
    ['vitality','Vitality','HP'], ['power','Power','attack'], ['guard','Guard','defense'], ['agility','Agility','speed'],
] as const;
type Draft = Partial<Record<GrowthAttribute, string>>;
type Allocation = ReturnType<typeof emptyPetGrowthAllocation>;
type Props = { journey: JourneyProgress; choices: JourneyChoice[]; portrait: (choice: JourneyChoice | undefined) => string | undefined; busy: boolean; save: (key: string, points: Allocation) => Promise<boolean> };

export function JourneyTrainingBench({ journey, choices, portrait, busy, save }: Props) {
    const [key, select] = useState(journey.party[0]);
    const [drafts, setDrafts] = useState<Record<string,Draft>>({});
    const [receipt, setReceipt] = useState('');
    const picker = useRef<HTMLSelectElement>(null);
    const trainee = (id: string) => {
        select(id);
        setReceipt('');
        picker.current?.focus();
    };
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
    const image = portrait(companion);
    const unspent = journeyPointsLeft(member);
    const trainees = journey.party.map(id => {
        const choice = choices.find(row => row.key === id);
        const points = journeyPointsLeft(journey.members.find(row => row.key === id));
        return { id, name: choice?.name ?? journey.finalistNames?.[id] ?? 'Away', points, available: choice && !choice.disabled };
    });
    const position = journey.party.indexOf(key);
    const next = !changed && unspent === 0
        ? [...trainees.slice(position + 1), ...trainees.slice(0, position)].find(row => row.available && row.points > 0)
        : undefined;
    function preview(plan: typeof trainingPlans[number]) {
        if (!member || unavailable || busy || unspent <= 0) return;
        const next = planJourneyTraining(member, plan);
        const draft = Object.fromEntries(attributes.map(([stat])=>[stat, String(next[stat])]));
        setDrafts(previous => ({ ...previous, [key]:draft }));
        setReceipt('');
    }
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
        <h2>Growth Points</h2>
        <div className="pact-training-pet">
            {image && <img src={image} alt="" width="64" height="64"/>}
            <div>
                <label>Companion <select ref={picker} data-gamepad-horizontal-select="true" value={key} disabled={busy} onChange={e=>trainee(e.target.value)}>
                    {trainees.map(row=><option value={row.id} key={row.id}>
                        {row.name}{row.id === key ? (changed ? ' · Draft' : '') : !row.available ? ' · Away'
                            : drafts[row.id] ? ' · Draft' : ' · ' + row.points + (row.points === 1 ? ' point' : ' points')}
                    </option>)}
                </select></label>
                {member && <JourneyExperienceBar level={member.level} xp={journeyMemberXp(member)}
                    limit={journeyTrainingLimit(earnedJourneyLevel(journey), !!journey.finalists)}/>}
            </div>
        </div>
        {unspent > 0 && <div className="pact-training-plans" role="group" aria-label="Preview a training plan">
            {trainingPlans.map(plan=><button type="button" key={plan.name} disabled={busy || unavailable}
                onClick={()=>preview(plan)}>
                <img width="25" height="25" src={'/ui/icon-96/'+plan.icon+'.webp'} alt=""/>{plan.name}
            </button>)}
        </div>}
        <p>{unspent > 0 ? 'Try a plan or assign points by hand. Saved points stay fixed for this crossing.' :
            'Each journey level earns three points. Saved points stay fixed for this crossing.'}</p>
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
        <div className="pact-training-save">
            <p role="status" className={error ? 'journey-training-warning' : undefined}>{unavailable ? 'This companion is unavailable. Change your party at the bowls.' : error || receipt || left+' points available'}</p>
            {next ? <button type="button" disabled={busy} aria-label={'Next pet, '+next.name}
                onClick={()=>trainee(next.id)}>Next pet</button> :
                <button disabled={!changed || busy} onClick={()=>{clearDraft();setReceipt('');}}>Undo edits</button>}
            <button disabled={unavailable || !changed || busy || !!error} onClick={()=>void commit()}>Save training</button>
        </div>
    </>;
}
