import { useEffect, type ReactNode } from 'react';
import { playPetSfx } from '../../lib/pet-sfx';
import type { JourneyExperience } from '../../../../shared/first-pact-experience';
import { JourneyExperienceBar } from './JourneyExperience';
import type { JourneyChoice, JourneyLevelGain, JourneyProgress, JourneyTrainingGrant, JourneyTrainingReceipt, JourneyWildTraining } from '../../../../shared/first-pact-journey';
import { petGrowthPointsEarned } from '../../lib/pet-balance';
import { fieldCompanionHome } from '../../../../shared/first-pact-journey-world';

function useLevelChime(leveled: boolean) {
    useEffect(() => {
        if (!leveled) return;
        // Sound once as the meter fills, even when the entire party levels.
        const timer = window.setTimeout(() => playPetSfx('buff'), 500);
        return () => window.clearTimeout(timer);
    }, [leveled]);
}

function TrainingStats({gains}:{gains: NonNullable<JourneyTrainingReceipt['statGains']>}) {
    const stats = [['HP', gains.hp], ['Attack', gains.attack], ['Defense', gains.defense], ['Speed', gains.speed]] as const;
    const summary = stats.filter(([,value]) => value)
        .map(([label,value]) => label + (value < 0 ? ' ' : ' +') + value).join(' · ');
    return summary ? <small>{summary}</small> : null;
}

function NewArts({ learned }: Pick<JourneyWildTraining, 'learned'>) {
    return learned?.map(art => <details className="journey-new-art" key={art.level+'-'+art.name}>
        <summary>{art.mastery ? 'Mastered' : art.signature ? 'Learned signature' : 'Learned'} {art.name}</summary>
        <small>{art.effect}</small>
    </details>);
}

function TrainingStep({from,to}: Pick<JourneyLevelGain, 'from' | 'to'>) {
    return <><svg className="pact-level-mark" role="img" aria-label="Level up" width="14" height="16" viewBox="0 0 14 16">
        <path fill="currentColor" d="M0 6 7 0l7 6v4L7 5 0 10Zm0 6 7-5 7 5v4l-7-4-7 4Z"/>
    </svg>Lv {from} → {to} · +{petGrowthPointsEarned(to) - petGrowthPointsEarned(from)} Growth Points</>;
}

export function JourneyWildGrowth({ training }: { training: JourneyWildTraining }) {
    const { name, gain, learned, statGains } = training;
    useLevelChime(!!gain && gain.to > gain.from);
    if (!gain) return <p>{name} has reached this route’s training limit.</p>;
    return <section className="pact-wild-xp" aria-label="Wild battle experience">
        <div className="pact-gain-heading">
            <strong>{name}</strong>
            <b>+{gain.gained.toLocaleString('en-US')} XP</b>
        </div>
        {gain.to > gain.from && <strong><TrainingStep from={gain.from} to={gain.to}/></strong>}
        <JourneyExperienceBar level={gain.to} xp={gain.after} limit={gain.limit} gain={gain}/>
        {statGains && <TrainingStats gains={statGains}/>}
        <NewArts learned={learned}/>
    </section>;
}

export function JourneyBattleGrowth({levels,experience,choices,portrait}:{
    levels:JourneyLevelGain[]; experience?:JourneyExperience[];
    choices:JourneyChoice[]; portrait:(choice:JourneyChoice|undefined)=>string|undefined;
}) {
    const gains:JourneyLevelGain[]=experience?.map(row=>levels.find(gain=>gain.key===row.key)??row)
        ?? levels.filter(row=>row.to>row.from);
    useLevelChime(gains.some(row => row.to > row.from));
    if(!gains.length)return null;
    return <section className="journey-training-record journey-battle-growth" aria-label="Companion growth">
        <ul>{gains.map(row=>{
            const choice=choices.find(option=>option.key===row.key);
            const image=portrait(choice);
            const gain=experience?.find(item=>item.key===row.key);
            return <li key={row.key} data-leveled={row.from<row.to || undefined}>
                {image && <img src={image} alt="" width="56" height="56"/>}
                <div>
                    <div className="pact-gain-heading"><strong>{row.name??choice?.name??'Traveling companion'}</strong>
                        {gain && <b>+{gain.gained.toLocaleString('en-US')} XP</b>}
                    </div>
                    {row.to>row.from && <span><TrainingStep from={row.from} to={row.to}/></span>}
                    {gain && <JourneyExperienceBar level={row.to} xp={gain.after} limit={gain.limit} gain={gain}/>}
                    {gain && gain.bonus>0 && gain.gained!==gain.bonus && <small>Includes {gain.bonus.toLocaleString('en-US')} XP for fighting</small>}
                    {row.statGains&&<TrainingStats gains={row.statGains}/>}
                    <NewArts learned={row.learned}/>
                    {row.upcoming && <small>At Lv {row.upcoming.level} · {row.upcoming.name}</small>}
                </div>
            </li>;
        })}</ul>
    </section>;
}

export function JourneyTrainingLevels({training}:{training:Pick<JourneyTrainingReceipt,'from'|'to'|'points'>}) {
    return <>Real-world Lv {training.from}{training.from===training.to
        ? ' · At cap'
        : ' → '+training.to+' · +'+training.points+' Growth Points'}</>;
}

type Props = {
    journey: JourneyProgress;
    grant?: JourneyTrainingGrant;
    choices: JourneyChoice[];
    portrait: (choice: JourneyChoice | undefined) => string | undefined;
};

export function JourneyTrainingRecord({journey, grant, choices, portrait}:Props) {
    const training = journey.finalProof === grant?.proof ? grant : undefined;
    return <section className="journey-training-record" aria-label="Real-world training">
        <h3>Real-world training</h3>
        <ul>{journey.finalists?.map((key,index)=>{
            const choice=choices.find(option=>option.key===key);
            const image=portrait(choice);
            const name=journey.finalistNames?.[key] || choice?.name || 'Finalist '+(index+1);
            const id=key.slice(6);
            const receipt=training?.receipts.find(row=>row.petId===id);
            const gains=receipt?.statGains;
            let outcome:ReactNode='Training receipt pending';
            const home=fieldCompanionHome(key);
            if(home) outcome='Field companion · '+home;
            else if(key.startsWith('loan:')) outcome='Borrowed companion · Returned to the stable';
            else if(receipt) outcome=<JourneyTrainingLevels training={receipt}/>;
            else if(training?.owed.includes(id)) outcome='Training reserved · Bring this companion back from Sanctuary';
            return <li key={key}>
                {image&&<img src={image} alt="" width="44" height="44"/>}
                <div><strong>{name}</strong><span>{outcome}</span>
                    {gains&&receipt&&receipt.to>receipt.from&&<TrainingStats gains={gains}/>}
                </div>
            </li>;
        })}</ul>
    </section>;
}
