import { useEffect, useState } from "react";
import { readLandingPlans, type LandingPlan } from "./coast-landing-plans";
import CoastInterior from "./CoastInterior";
import unmoored from "../../assets/village-war/owned-sector-unmoored.webp";
import clan from "../../assets/village-war/owned-sector-clan-neutral.webp";

export default function CoastLandingPlans({ avatar, leave, tier, player }: { player: import('../../types/character').Character; tier?: number; avatar?: string | null; leave: () => void }) {
    const [plans, setPlans] = useState<LandingPlan[]>([]);
    const [failed, setFailed] = useState(false);
    const [attempt, setAttempt] = useState(0);
    const [selection, setSelected] = useState(0);
    const selected = tier === undefined ? selection : tier - 1;
    const [inside, setInside] = useState(false);
    useEffect(() => {
        const controller = new AbortController();
        const signal = AbortSignal.any([controller.signal, AbortSignal.timeout(12_000)]);
        fetch("/coast-landing/plans.json", { signal }).then(response => {
            if (!response.ok) throw Error("Plan request failed");
            return response.json();
        }).then(data => {
            if (!controller.signal.aborted) setPlans(readLandingPlans(data, tier));
        }).catch(() => { if (!controller.signal.aborted) setFailed(true); });
        return () => controller.abort();
    }, [attempt, tier]);
    const plan = plans[selected];
    if (!plan) return <div className="coast-site-body">
        {failed ? <>
            <p role="alert">Could not open the building plans.</p>
            <button type="button" onClick={() => { setFailed(false); setAttempt(value => value + 1); }}>Retry loading plans</button>
        </> : <p role="status">Opening the building plans…</p>}
        <button type="button" onClick={leave}>{tier === undefined ? "Return to the plot" : "Return to town"}</button>
    </div>;
    if (inside || tier !== undefined) return <CoastInterior key={selected} player={player} floors={plan.floors} avatar={avatar} leave={leave} />;
    return <>
        <img className="coast-site-scene" src={plan.scene} alt={plan.name} />
        <div className="coast-site-body">
            <h3>Clan Landing plans</h3>
            <div className="coast-list">{plans.map((entry, index) => <button key={entry.name} type="button" aria-pressed={selected === index}
                onClick={() => setSelected(index)}><img src={entry.sprite} width="44" height="44" alt="" />{entry.name}</button>)}</div>
            <p>{plan.description}</p>
            <button type="button" onClick={() => setInside(true)}>Walk through {plan.name}</button>
            <details><summary>Ownership banners</summary>
                <figure><img src={clan} width="96" height="96" alt="" /><figcaption>Clan-held plot</figcaption></figure>
                <figure><img src={unmoored} width="96" height="96" alt="" /><figcaption>Unmoored-held plot</figcaption></figure>
            </details>
            <button type="button" onClick={leave}>Return to the plot</button>
        </div>
    </>;
}
