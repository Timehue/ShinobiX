import { useState, type ComponentProps } from 'react';
import { HunterBoard } from './HunterBoard';
import { resourceAttemptsToday, DAILY_RESOURCE_ATTEMPT_LIMIT, type ResourceActivity } from '../../../shared/resource-gathering';
import { OutpostResourcePanel } from '../components/OutpostResourcePanel';
import { useSharedNow } from '../lib/use-shared-now';
import { serverNow } from '../lib/server-clock';
import { handleHorizontalTabKeyDown } from '../lib/tab-keyboard';
import '../components/resource-gathering.css';

export function ShinobiOutpost(props: ComponentProps<typeof HunterBoard>) {
    useSharedNow();
    const now = serverNow();
    const [tab, setTab] = useState<'hunting' | ResourceActivity>(() => {
        try { const saved = sessionStorage.getItem('shinobiOutpost.tab'); return saved === 'fishing' || saved === 'mining' || saved === 'harvesting' || saved === 'woodcutting' ? saved : 'hunting'; } catch { return 'hunting'; }
    });
    function selectTab(value: 'hunting' | ResourceActivity) {
        setTab(value); try { sessionStorage.setItem('shinobiOutpost.tab', value); } catch { /* optional navigation preference */ }
    }
    function visitWorkshop() {
        const crafter = tab === 'mining' || tab === 'harvesting' || tab === 'woodcutting';
        if (crafter) {
            try { sessionStorage.setItem('centralHub.initialPanel', 'crafter'); } catch { /* Central still provides the Crafter entrance */ }
        }
        props.setScreen(crafter ? 'centralHub' : 'cafeteria');
    }
    const panel = { commit: props.onVersionedCharacter, onBack: () => props.setScreen('centralHub'), onMap: () => props.setScreen('worldMap'), onWorkshop: visitWorkshop };
    return <div className="shinobi-outpost">
        <header className="outpost-header"><div><p className="resource-kicker">Central · Field command</p><h1>Shinobi Outpost</h1><p>Track the wilds. Read the water. Follow the fault. Reap the meadow. Split the timber.</p></div><div className="outpost-daily-attempts">{(['mining', 'fishing', 'harvesting', 'woodcutting'] as const).map(activity => <strong key={activity}>{Math.max(0, DAILY_RESOURCE_ATTEMPT_LIMIT - resourceAttemptsToday(props.character, activity, now))}<small> / {DAILY_RESOURCE_ATTEMPT_LIMIT} {activity} attempts left</small></strong>)}</div></header>
        <div role="tablist" aria-label="Outpost activities" className="outpost-tabs">
            {/* Five tabs must fit a phone, so woodcutting takes the short name its loadout slot uses. */}
            {(['hunting', 'fishing', 'mining', 'harvesting', 'woodcutting'] as const).map(value => <button type="button" key={value} role="tab" id={`outpost-tab-${value}`} onKeyDown={handleHorizontalTabKeyDown}
                aria-selected={tab === value} aria-controls={`outpost-panel-${value}`} tabIndex={tab === value ? 0 : -1} onClick={() => selectTab(value)}>{value === 'woodcutting' ? 'Felling' : value[0].toUpperCase() + value.slice(1)}</button>)}
        </div>
        <div role="tabpanel" id={`outpost-panel-${tab}`} aria-labelledby={`outpost-tab-${tab}`}>
            {tab === 'hunting' ? <HunterBoard {...props} />
                : <OutpostResourcePanel activity={tab} character={props.character} {...panel} />}
        </div>
    </div>;
}
