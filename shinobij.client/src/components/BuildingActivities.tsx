import { useState } from 'react';
import type { BuildingDetailView, BuildingPoint, BuildingService, BuildingWorkOrder } from '../../../shared/sector-building-types';
import { BuildingResourceDirections } from './BuildingResourceDirections';
import { CraftIngredientChecklist } from './CraftIngredientChecklist';
import { craftChecklistRows } from '../lib/craft-ingredient-checklist';

type ActivityProps = {
    detail: BuildingDetailView; player: string; busy: boolean; order?: BuildingWorkOrder;
    walk: (point: BuildingPoint) => void; open: (tab: BuildingService | 'work') => void;
    craft: (recipe: BuildingDetailView['recipes'][number]) => void;
    canCraft: (recipe: BuildingDetailView['recipes'][number]) => boolean;
    begin: (service: 'tea' | 'festival' | 'watch', practice?: BuildingWorkOrder['practice']) => void;
};

function RecipePlanner({detail, player, walk, craft, canCraft}: ActivityProps) {
    const storageKey = `building-yard-recipe:${player}`;
    const [id, setId] = useState(() => {
        try { return sessionStorage.getItem(storageKey) ?? ''; } catch { return ''; }
    });
    const recipe = detail.recipes.find(r => r.id === id);
    const rows = recipe ? craftChecklistRows(recipe.ingredients, item => recipe.ingredients.flatMap(row => row.owned).find(entry => entry.id === item)?.count ?? 0) : [];
    return <>
        <label>Supply recipe <select value={recipe?.id ?? ''} onChange={event => {
            setId(event.target.value);
            try { sessionStorage.setItem(storageKey, event.target.value); } catch { /* Selection still works for this visit. */ }
        }}><option value="">Choose a recipe</option>{detail.recipes.map(r => <option key={r.id} value={r.id}>{r.name}</option>)}</select></label>
        {recipe && <>
            <p>Level {recipe.level} · {recipe.ryo} ryo{recipe.trust > 0 && ` · ${recipe.trust} local trust`}</p>
            <CraftIngredientChecklist rows={rows}/>
            {recipe.ingredients.map((ingredient, index) => ingredient.ids.some(id => id.startsWith('gather-')) && rows.some(row => row.label === ingredient.label && row.have < row.need)
                ? <BuildingResourceDirections key={recipe.id + index} player={player} building={detail.building} recipe={recipe.id} ingredient={index} label={`Find ${ingredient.label}`} walk={walk}/> : null)}
            <button type="button" disabled={!canCraft(recipe) || rows.some(row => row.have < row.need)} onClick={() => craft(recipe)}>Choose materials for {recipe.name}</button>
        </>}
    </>;
}

export function BuildingActivities(props: ActivityProps) {
    const {detail, player, busy, order, walk, open, begin} = props;
    const {building, standing, services} = detail;
    const title = detail.purpose;
    if (!title) return null;
    const blocked = (service: BuildingService) => services.find(row => row.service === service)?.reason;
    const resume = order?.buildingId === building.id;
    let controls;
    switch (building.id) {
        case 'flower-pickers-shelter':
            controls = <BuildingResourceDirections player={player} building={building} label="Find a patch" walk={walk}/>;
            break;
        case 'south-watch-post': {
            const report = detail.shared.reports.at(-1);
            const marker = building.watchPoints?.[1];
            controls = <>{report ? <><p>{report.text}</p><p>Filed by {report.name} · <time dateTime={new Date(report.at).toISOString()}>{new Date(report.at).toLocaleString()}</time></p>
                {marker && <button type="button" onClick={() => walk(marker)}>Walk to the inspected route marker</button>}</> : <p>The board is empty. Take the first patrol to report on the snow road.</p>}
                <button type="button" disabled={busy || !!blocked('watch')} onClick={() => begin('watch')}>Take a patrol</button>{blocked('watch') && <p>{blocked('watch')}</p>}</>;
            break;
        }
        case 'lower-road-kitchen': {
            const meal = detail.mealRecovery;
            if (!meal) return null;
            const full = !meal.hp && !meal.chakra && !meal.stamina;
            controls = <><p>{full ? 'Gen checks your supplies. Your HP, chakra, and stamina are full.' : `This bowl restores ${meal.hp} HP, ${meal.chakra} chakra, and ${meal.stamina} stamina at your current levels.`}</p>
                <p>30 ryo · served in 15 seconds</p><button type="button" disabled={busy || full || !!blocked('tea')} onClick={() => begin('tea')}>Order a bowl</button>{!full && blocked('tea') && <p>{blocked('tea')}</p>}</>;
            break;
        }
        case 'esplanade-record-house':
            controls = <button type="button" onClick={() => open('survey')}>{detail.survey?.recorded ? 'Read your Chronicle account' : 'Examine the evidence'}</button>;
            break;
        case 'esplanade-work-yard':
            controls = <RecipePlanner {...props}/>;
            break;
        case 'festival-steps-house':
            controls = <><p>Mina demonstrates four beats. Bow, step left, step right, bow. Take each beat at your own pace.</p>
                <button type="button" disabled={busy || !!blocked('festival')} onClick={() => begin('festival')}>Perform the opening routine</button>
                {blocked('festival') && <p>{blocked('festival')}</p>}
                {standing.festivalDay && <div className="building-actions">{(['opening', 'mirror', 'cross'] as const).map(routine =>
                    <button type="button" key={routine} disabled={busy || !!order} onClick={() => begin('festival', routine)}>Practice the {routine} routine</button>)}</div>}</>;
            break;
    }
    return <section className="building-activity"><h3>{title}</h3>{controls}
        {resume && <button type="button" onClick={() => open('work')}>Continue current work</button>}</section>;
}
