import type { VillageProfile } from '../../../prototypes/frostfang/atlas/game.js';
import { completedFirstContractRoutes } from '../../../shared/first-contract';
import type { Character } from '../types/character';
import type { Screen } from '../types/core';
import { buildAcademyHandoff } from './academy-handoff';
import { VILLAGE_FACILITIES } from './facility-presentation';
import { FIRST_CONTRACT_COPY, firstContractPreparation, firstContractVisible } from './first-contract';
import { buildCompanionJourney } from './journey-guide';
import { currentLogbookObjective } from './logbook-objectives';
import { isAcademyOnboardingActive } from './onboarding-step';
import { loadVillageState } from './world-state';

const central: Partial<Record<Screen, string>> = {
    arenaDistrict: 'arena-district', shinobiCouncil: 'council-hall',
    grandMarketplace: 'grand-marketplace', hunting: 'shinobi-outpost',
    hallOfLegends: 'hall-of-legends', petArena: 'pet-colosseum', weeklyBoss: 'world-boss-clearing',
};
const districtScreens = new Map<string, Screen>();
for (const [screen, id] of Object.entries(central)) if (id) districtScreens.set(id, screen as Screen);
export function villageScreen(place: string, id: string): Screen | undefined {
    if (place === 'central') return districtScreens.get(id);
    return VILLAGE_FACILITIES.find(site => site.id === id)?.screen;
}

function dismissedGoal() {
    try { return localStorage.getItem('nextGoalDismissedObjective'); } catch { return null; }
}

// Only point to a reachable door. For example, a loadout or journal step
// stays with the guide that already knows how to open that panel.
function destination(c: Character, place: string, academy: boolean, dismissed: string | null) {
    const capital = place === 'central';
    if (academy) {
        if (capital) return;
        switch (buildCompanionJourney(c)?.current.id) {
            case 'cafeteria': return 'cafeteria';
            case 'training': return 'stat-training';
            case 'jutsu': return 'jutsu-training';
            case 'firstMission': return 'mission-hall';
            case 'sectorReturn': return c.academySectorVisited ? undefined : 'gate';
            default: return;
        }
    }
    let screen: Screen | undefined;
    if (firstContractVisible(c)) {
        const contract = c.firstContract;
        if (!contract?.route || completedFirstContractRoutes(contract).includes(contract.route)) return;
        screen = firstContractPreparation(c, contract.route)?.screen ?? FIRST_CONTRACT_COPY[contract.route].screen;
    } else {
        const handoff = buildAcademyHandoff(c);
        const objective = handoff ? null : currentLogbookObjective(c);
        if (dismissed && (dismissed === handoff?.id || dismissed === objective?.id || dismissed === objective?.title)) return;
        const req = objective?.requirements.find(r => r.progress < r.target);
        if ((handoff?.primary.intent ?? req?.intent) === 'openAwakening') return capital ? 'awakening-stone' : undefined;
        screen = handoff?.primary.screen ?? req?.goScreen;
    }
    if (screen === 'worldMap') return 'gate';
    if (!screen) return;
    if (capital) return central[screen];
    return VILLAGE_FACILITIES.find(site => site.screen === screen)?.id;
}

// Pull a small presentation snapshot only when a greeting or a sign needs
// it. The canvas cannot edit a save, commit a choice or start a request.
export function villageProfile(current: () => Character, place: string) {
    let last: Character | undefined;
    let dismissed: string | null = null;
    let previous: VillageProfile | undefined;
    let expiry = 0;
    return (): VillageProfile => {
        const c = current();
        const now = performance.now();
        if (previous && last === c && now < expiry) return previous;
        const hidden = dismissedGoal();
        const leader = loadVillageState(c.village).seatedKage === c.name;
        expiry = now + 1700;
        if (previous && last === c && hidden === dismissed && leader === previous.leader) return previous;
        const academy = isAcademyOnboardingActive(c.onboardingStep);
        const hurt = c.hospitalized === true || (c.maxHp > 0 && c.hp / c.maxHp < .4);
        let objective: string | undefined;
        try { objective = destination(c, place, academy, hidden); }
        catch { /* Incomplete legacy progress can still enter every door. */ }
        if (!academy && c.hospitalized && place !== 'central') objective = 'hospital';
        last = c;
        dismissed = hidden;
        return previous = {
            leader, academy, hurt, objective, rank: c.rankTitle, level: c.level,
            story: (c.storyProgress > 0 && (!c.storyVillage || c.storyVillage === c.village))
                || Boolean(c.storyEpilogues?.length),
        };
    };
}
