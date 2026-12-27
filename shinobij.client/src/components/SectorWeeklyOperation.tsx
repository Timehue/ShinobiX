import { useMemo, useState } from 'react';
import type { Biome } from '../types/core';
import { WKOP_CAPTAIN, WKOP_CAPTAIN_TRIES_PER_DAY, WKOP_GUARD, WKOP_HOLD_NAME, WKOP_WRIT_NAME } from '../../../shared/weekly-operation';
import { useWeeklyOperation, weeklyOpNow, weeklyOpPayText } from '../lib/use-weekly-operation';
import { requestAiFight } from '../lib/ai-fight-request';
import { SectorWanderer } from './SectorWanderer';
import { Modal } from './ui/Modal';
import { gameToast } from './GameToast';
import { besideTile, fightSettled, useLandmark, useAfterFight } from './use-sector-mode';
import './sector-life.css';

/**
 * The weekly Operation's last part, in the sector the captain camps in: his
 * camp on the board once the lieutenant is run down, and behind it the plan of
 * the fight and the next fight to start. The rules and every refusal are the
 * server's (api/world/_weekly-operation.ts).
 */
export function SectorWeeklyOperation({ sector, player, tile, biome, level }: {
    sector: number; player: string; tile: number; biome: Biome; level: number;
}) {
    const { op, refresh } = useWeeklyOperation(player);
    const [open, setOpen] = useState(false);
    const [note, setNote] = useState('');


    const camp = op?.camp && op.camp.sector === sector ? op.camp : null;
    const week = camp ? op!.week : '';
    const captain = op?.captain ?? '';
    const tent = useLandmark(sector, week && `weekly-op-${week}`, 'weekly-camp', `${captain}'s Camp`, '#ef4444', `${captain}'s camp is in the middle of this sector.`, 'bandit');
    // He stands beside his tent.
    const chief = useMemo(() => {
        if (!tent) return null;
        const home = besideTile(sector, tent.homeTile);
        return { ...tent, id: `${tent.id}-captain`, name: captain, figure: 'weekly-captain', homeTile: home, waypoints: [home] };
    }, [tent, captain, sector]);
    useAfterFight('weekly-op', () => {
        void refresh().then(() => {
            const seen = weeklyOpNow();
            if (seen?.stage === 4) gameToast(seen.paid ? `${seen.captain} is beaten. You were paid ${weeklyOpPayText(seen.paid)}.` : `${seen.captain} is beaten. Collect the pay on the Mission Hall's Weekly tab.`, { kind: 'info', duration: 9000 });
            else setOpen(true);
        });
    });
    if (!op || !camp || !tent || !chief) return null;

    const next = camp.next;
    const fight = () => {
        setOpen(false);
        const offset = next.stage === 'guard' ? WKOP_GUARD.levelOffset : WKOP_CAPTAIN.levelOffset;
        const started = requestAiFight({
            opponentId: next.sourceId, opponentLevel: level + offset, opponentName: next.name, battleKind: 'world', returnScreen: 'worldMap', sector,
            worldEncounter: { kind: 'weekly-op', sourceId: next.sourceId, sector },
            onResolved: () => fightSettled('weekly-op'),
        });
        if (!started) { setNote('The fight could not start. Try again.'); setOpen(true); }
    };
    const outOfTries = next.stage === 'captain' && camp.triesLeft <= 0;

    return <>
        {[tent, chief].map((figure) => <SectorWanderer key={figure.id} wanderer={figure} sector={sector} playerIndex={tile} biome={biome} onEngage={() => { setNote(''); setOpen(true); void refresh(); }} />)}
        <Modal open={open} onClose={() => setOpen(false)} size="sm" title={`Weekly Operation: ${captain}'s camp`}>
            <div className="sector-life-dialog" data-weekly-op-dialog={next.stage}>
                <p className="sector-life-task">{op.stages[2].text}</p>
                <ul data-weekly-op-plan>
                    <li>{op.stages[0].carry}</li>
                    <li>{op.stages[1].carry}</li>
                    <li>You hold {camp.writs} {camp.writs === 1 ? 'writ' : 'writs'}. If you arrive at the captain with none, you are given one.</li>
                </ul>
                {next.fighting ? <p role="status">Your fight at the camp is under way.</p> : <>
                    {next.stage === 'guard'
                        ? <p>{camp.guardsLeft === 1 ? 'One outer guard is' : `${camp.guardsLeft} outer guards are`} between you and the captain. Guard fights do not count against the day.</p>
                        : <p>{captain} stands alone. He will not fall while his {WKOP_HOLD_NAME} stands: use {WKOP_WRIT_NAME} from your items in the fight to break it. He changes form {camp.forms === 1 ? 'once' : 'twice'} as his health falls. Fights with him left today: {camp.triesLeft} of {WKOP_CAPTAIN_TRIES_PER_DAY}.</p>}
                    <button type="button" disabled={outOfTries} data-weekly-op-fight={next.stage} onClick={fight}>{next.stage === 'guard' ? 'Fight the outer guard' : 'Fight the captain'}</button>
                    {outOfTries && <p role="status">The camp is on its guard for the rest of today. Come back tomorrow.</p>}
                    <p className="sector-life-help">The fight is fought on your own health and chakra as they stand now. Losing costs the attempt and nothing else. The week pays {weeklyOpPayText(op.pay)} once the captain falls.</p>
                </>}
                {note && <p role="status">{note}</p>}
            </div>
        </Modal>
    </>;
}
