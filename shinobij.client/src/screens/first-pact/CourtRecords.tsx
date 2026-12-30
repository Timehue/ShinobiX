import { courtTotals, journeyEncounter, JOURNEY_REPLAYS, type JourneyProgress } from '../../../../shared/first-pact-journey';

export function CourtRecords({journey:j}:{journey:JourneyProgress}) {
    const current=j.courtTrail??[], tally=courtTotals(current);
    const best=j.fastestCourtRun;
    const last=j.lastCourtRun;
    return <section aria-label="Court records">
        {!!j.hall?.length && <>
            <h3>Hall record</h3>
            <ol className="pact-regions">{j.hall.map((row,index)=><li key={row.kind+row.at+index}>
                <strong>{row.kind==='champion'?'Tournament champion':'Unbroken · Difficulty '+row.difficulty}</strong>
                <span>{new Date(row.at).toLocaleDateString('en-US',{month:'short',day:'numeric',year:'numeric'})}
                    {row.rounds!==undefined&&' · '+row.rounds+' rounds'}{row.fallen!==undefined&&' · '+row.fallen+' fallen'}</span>
                <span>{row.team.join(' · ')}</span>
            </li>)}</ol>
        </>}
        <h3>Unbroken records</h3>
        <p>{j.flawlessClears??0} flawless clears · Win all seven bouts without a companion falling.</p>
        {!!current.length && <p>In progress · {current.length}/{JOURNEY_REPLAYS.length} wins · {tally.rounds} rounds · {tally.fallen} fallen</p>}
        {best && <p><strong>Best time · {courtTotals(best.legs).rounds} rounds</strong> · Difficulty {best.difficulty}</p>}
        {[last,best].map((run,index)=>run && (!index || run.difficulty!==last?.difficulty) &&
            <details key={run.difficulty} className="pact-sightings">
                <summary>{index?'Fastest':'Latest'} clear · Difficulty {run.difficulty} · {courtTotals(run.legs).rounds} rounds</summary>
                <ol>{run.legs.map(leg=><li key={leg.encounter}>
                    <strong>{journeyEncounter(leg.encounter)?.name}</strong> · {leg.rounds} rounds · {leg.fallen} fallen
                    <p>{leg.team.join(' · ')}</p>
                </li>)}</ol>
            </details>)}
    </section>;
}
