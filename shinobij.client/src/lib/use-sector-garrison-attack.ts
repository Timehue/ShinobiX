import { useLayoutEffect, useRef, useState } from 'react';
import type { Screen } from '../types/core';
import { gameToast } from '../components/GameToast';
import { beginSectorContest, sectorContestEntryFor, sectorContestGarrisonReady, viewerSectorContest, type SectorWarContestView } from './sector-war-engagement';
import { garrisonSectorPet } from './village-war-map';
import { serverNow } from './server-clock';

/** Only an explicit attack can submit a pet team. Reopening the resulting
 * screen reads the replay. Card garrisons deal on the board's normal join. */
export function useSectorGarrisonAttack(name: string, village: string, back: 'worldMap' | 'villageWarMap', setScreen: (screen: Screen) => void) {
    const [busy, setBusy] = useState(false);
    const pending = useRef(false);
    const owner = useRef<symbol | null>(null);
    useLayoutEffect(() => {
        owner.current = Symbol();
        return () => {
            owner.current = null;
            pending.current = false;
            setBusy(false);
        };
    }, [name, village]);

    async function attack(contest: SectorWarContestView, stillHere = () => true) {
        const scope = owner.current;
        if (!scope || pending.current || !stillHere()) return;
        const now = serverNow();
        const entry = viewerSectorContest(contest, contest.sector, village, now);
        if (!entry || entry.attackerVillage !== village || !sectorContestGarrisonReady(entry, now)) {
            gameToast('This garrison is no longer available.', { kind: 'info' });
            return;
        }
        pending.current = true;
        setBusy(true);
        try {
            if (entry.winCondition === 'pet') {
                // No choice was made here. Omit the lead so the server seals the
                // current eligible team. An explicit empty ID is an invalid pick.
                await garrisonSectorPet(name, entry.id);
            }
            if (scope !== owner.current || !stillHere()) return;
            const screen = beginSectorContest(sectorContestEntryFor(entry, entry.sector, village, now), back, { garrison: true });
            if (screen) setScreen(screen);
        } catch (reason) {
            if (scope === owner.current && stillHere()) gameToast(reason instanceof Error ? reason.message : 'Could not reach the garrison. Try again.', { kind: 'info' });
        } finally {
            if (scope === owner.current) { pending.current = false; setBusy(false); }
        }
    }
    return { attack, busy };
}
