import type { ReactNode } from 'react';
import type { JourneyChoice, JourneyLevelGain, JourneyProgress, JourneyTrainingGrant, JourneyTrainingReceipt } from '../../../../shared/first-pact-journey';
import { fieldCompanionHome } from '../../../../shared/first-pact-journey-world';

function TrainingStats({gains}:{gains:NonNullable<JourneyTrainingReceipt['statGains']>}) {
    return <small>HP +{gains.hp} · Attack +{gains.attack} · Defense +{gains.defense} · Speed +{gains.speed}</small>;
}
export function JourneyBattleGrowth({levels,choices,portrait}:{levels:JourneyLevelGain[];choices:JourneyChoice[];portrait:(choice:JourneyChoice|undefined)=>string|undefined}) {
    const gains=levels.filter(row=>row.to>row.from);
    if(!gains.length)return null;
    return <section className="journey-training-record journey-battle-growth" aria-label="Companion growth">
        <ul>{gains.map(row=>{
            const choice=choices.find(option=>option.key===row.key);
            const image=portrait(choice);
            return <li key={row.key}>
                {image && <img src={image} alt="" width="48" height="48"/>}
                <div><strong>{row.name??choice?.name??'Traveling companion'}</strong>
                    <span>Lv {row.from} → {row.to} · +{(row.to-row.from)*3} Growth Points</span>
                    {row.statGains&&<TrainingStats gains={row.statGains}/>}
                    {row.learned?.map(art=><details className="journey-new-art" key={art.level+'-'+art.name}>
                        <summary>{art.mastery?'Mastered':art.signature?'Learned signature':'Learned'} {art.name}</summary>
                        <small>{art.effect}</small>
                    </details>)}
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
};

export function JourneyTrainingRecord({journey, grant, choices}:Props) {
    const training = journey.finalProof === grant?.proof ? grant : undefined;
    return <section className="journey-training-record" aria-label="Real-world training">
        <h3>Real-world training</h3>
        <ul>{journey.finalists?.map((key,index)=>{
            const choice=choices.find(option=>option.key===key);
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
                {choice?.image&&<img src={choice.image} alt="" width="44" height="44"/>}
                <div><strong>{name}</strong><span>{outcome}</span>
                    {gains&&receipt&&receipt.to>receipt.from&&<TrainingStats gains={gains}/>}
                </div>
            </li>;
        })}</ul>
    </section>;
}
