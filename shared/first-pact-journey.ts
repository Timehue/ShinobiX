import { FIRST_PACT_TEAM_SIZE } from './first-pact-contract.js';
import roads from './first-pact-roads.json';
import sittings from './first-pact-sittings.json';
import { HABITATS } from './first-pact-wildlife.js';

export const JOURNEY_ROADS = roads;
export const WICK_HOLLOW_COPY = roads.find(road => road.hollow)!.hollow!;
export const JOURNEY_LOANS = ['rare-24', 'rare-10', 'rare-33', 'rare-35'] as const;
export const JOURNEY_STANDARD_BASE_BONUS_PERCENT = 15;
export function courtPartyKeys(journey:JourneyProgress):string[] {
    return journey.veteran && !journey.closed && journey.lobbyReturn
        ? JOURNEY_LOANS.map(species=>'loan:'+species) : journey.party;
}
export const JOURNEY_ROLES = ['defender', 'tracker', 'assassin', 'sage'] as const;
export type JourneyTier = 'scrapper' | 'warrior' | 'champion';
export type JourneyEncounter = {
    id: string; district: number; kind: 'road' | 'spur' | 'wild' | 'acolyte' | 'keeper' | 'round';
    name: string; tier: JourneyTier; level: number; award: number; roles: string[]; habitat?: string;
    growthShareBonus: number; intro: string; win: string; loss: string;
    reunion?: { after: string; intro: string };
};
const keeperPairs = [
    ['defender', 'assassin'], ['tracker', 'assassin'], ['defender', 'tracker'],
    ['defender', 'assassin'], ['tracker', 'sage'], ['defender', 'assassin'],
];
function fillRoles(pair: string[]): string[] {
    return [...pair, ...JOURNEY_ROLES.filter(role => !pair.includes(role))];
}
export const JOURNEY_ROUNDS: JourneyEncounter[] = sittings.map((sitting, round) => ({
    ...sitting, id: 'sitting-' + (round + 1), district: 6, kind: 'round', tier: 'champion',
    level: [91, 93, 95, 97][round], award: [2, 2, 2, 3][round],
    roles: fillRoles([keeperPairs[0], keeperPairs[1], keeperPairs[4], keeperPairs[5]][round]),
    growthShareBonus: [0.12, 0.18, 0.24, 0.35][round],
}));
export function encounterGreeting(e:JourneyEncounter,j:JourneyProgress){
    if(e.kind==='spur' && j.cleared.includes(e.id))return e.win;
    if(e.kind==='road' && j.roadDefeats?.includes(e.id) && !j.cleared.includes(e.id))
        return roads[e.district].handlers[0].retry ?? e.intro;
    const r=e.reunion;
    return r&&(j.cleared.includes(r.after)||j.scenes.includes(r.after))?r.intro:e.intro;
}
export const JOURNEY_ENCOUNTERS: JourneyEncounter[] = [
    ...roads.flatMap((road, district): JourneyEncounter[] => {
        const base = 1 + district * 15;
        const handlers = road.handlers.map((handler, index): JourneyEncounter => ({
            id: road.id + '-' + ['handler', 'spur-a', 'spur-b', 'acolyte-a', 'acolyte-b'][index],
            district, kind: index === 0 ? 'road' : index < 3 ? 'spur' : 'acolyte',
            name: handler.name, tier: index < 3 ? 'scrapper' : 'warrior',
            level: base + [0, 3, 6, 3, 6][index], award: index === 1 || index === 2 ? 1 : 3,
            roles: fillRoles(handler.leads), growthShareBonus: 0, intro: handler.intro, win: handler.win, loss: handler.loss,
        }));
        const habitat=HABITATS[road.id];
        return [...handlers, {
            id:road.id+'-habitat', district, kind:'wild', habitat:road.id, name:habitat.partner,
            tier:'scrapper', level:base+2, award:1, roles:[], growthShareBonus:0,
            intro:habitat.invitation, win:habitat.welcome, loss:'Your companion takes a breather. You can try the bout again here.',
        }, {
            id: road.id + '-keeper', district, kind: 'keeper', name: road.keeper, tier: district === 0 ? 'warrior' : 'champion',
            level: base + 9, award: 6, roles: fillRoles(keeperPairs[district]),
            growthShareBonus: [0.05, 0.08, 0.12, 0.16, 0.20, 0.24][district],
            intro: road.before, win: road.after, loss: road.keeperLoss,
        }];
    }),
    {id:'wick-hollow-guardian',district:1,kind:'wild',name:'Ironback Turtle',tier:'warrior',level:16,award:1,
        roles:fillRoles(['tracker','defender']),growthShareBonus:0,
        ...WICK_HOLLOW_COPY.fight},
    ...JOURNEY_ROUNDS,
];
const byId = new Map(JOURNEY_ENCOUNTERS.map(e => [e.id, e]));
export function journeyBattleFormat(encounter:JourneyEncounter) {
    return encounter.habitat || encounter.id==='reedglass-spur-a' ? '1v1' : '2v2';
}
export function journeyEncounter(id: string) { return byId.get(id); }
export type JourneyPoint = { area: string; x: number; y: number };
export const JOURNEY_BED: JourneyPoint = { area: 'home', x: 3, y: 4 };
export type JourneyMember = { key: string; level: number; allocation?: Record<string, number> };
export type JourneyChoice = { key: string; species: string; name: string; image?: string; rarity?:string; battleStyle?:string; owned: boolean; disabled?: string; realLevel?: number; cap?: number; training?:Pick<JourneyTrainingReceipt,'from'|'to'|'points'> };
export function validJourneyPartySize(size:number) {
    return size >= 1 && size <= FIRST_PACT_TEAM_SIZE;
}
export function resolveJourneyParty(keys: unknown, choices: JourneyChoice[]): JourneyChoice[] | string {
    if (!Array.isArray(keys) || !validJourneyPartySize(keys.length) || new Set(keys).size !== keys.length) return 'Choose one to four different companions.';
    const selected: JourneyChoice[] = [];
    for (const key of keys) {
        const choice = choices.find(option => option.key === key && !option.disabled);
        if (!choice) return 'Remove the unavailable companion to continue.';
        selected.push(choice);
    }
    return selected;
}
export type JourneyArtGain = {name:string; level:number; mastery:boolean; signature:boolean; effect:string};
export type JourneyCompanionRecord = {
    key:string; name:string; level:number; element:string; role:string;
    hp:number; attack:number; defense:number; speed:number; arts:JourneyArtGain[]; next?:JourneyArtGain;
};
export type JourneyTrainingNews = {learned?:JourneyArtGain[]; upcoming?:JourneyArtGain; statGains?:JourneyTrainingReceipt['statGains']};
export type JourneyLevelGain = JourneyTrainingNews & {key:string; from:number; to:number; name?:string};
export type JourneyFight = { sessionId: string; encounter: string; party: string[]; partyNames?:Record<string,string>; arts?:Record<string,JourneyTrainingNews>; replay?: 'hard'|'unbroken' };
export type JourneyTrainingReceipt = {
    petId:string; from:number; to:number; points:number;
    statGains?:Record<'hp'|'attack'|'defense'|'speed',number>;
};
export type JourneyTrainingGrant = { proof:string; owed:string[]; receipts:JourneyTrainingReceipt[] };
export const JOURNEY_REPLAYS=[...roads.map(r=>r.id+'-keeper'),'sitting-4'];
export type JourneyResult = { sessionId: string; encounter: string; won: boolean; levels: JourneyLevelGain[]; habitatRematch?:boolean; keeperMemory?:boolean; replay?:JourneyFight['replay'] };
export type KeeperMoment = {petId:string; name:string; line:string; priority:number; reply?:string};
export type WickMoment = KeeperMoment & {
    kind?:'withdraw'|'guard'|'knockout'|'hit'|'order';
};
export type JourneyProgress = {
    /** Area to the companion that watched there first. */
    wildlife?: Record<string, string>;
    /** Names as recorded at each sighting, including companions that later leave the roster. */
    observerNames?: Record<string,string>;
    /** The companion admitted to the first winning solo bout in each habitat. */
    habitatFriends?: Record<string,{key:string;name:string}>;
    /** Passage to the traveling companion that first opened it. */
    passages?: Partial<Record<'pear-gate'|'tile-hoist',{key:string;name:string}>>;
    sawKitchenWindow?:boolean; wickMoment?:WickMoment;
    orchardCellarOpen?:boolean;
    keeperMoments?:Record<string,KeeperMoment>;
    roadNotes?: Record<string,'before'|'after'|'both'>;
    wildVisit?: {enteredAt:number; slots:Record<string,string>; rareSlots?:number[]; templates?:string[]};
    meadowDay?: {day:string; areas:Record<string,NonNullable<JourneyProgress['wildVisit']>>};
    groveVisitor?: {day:string; template:string; token?:string};
    revision: number; position: JourneyPoint; refuge: JourneyPoint; party: string[]; members: JourneyMember[];
    cleared: string[]; notes: string[]; scenes: string[]; scene: { id: string; page: number } | null;
    round: number; fight: JourneyFight | null; lastResult: JourneyResult | null;
    finalists: string[] | null; finalProof?: string; finalistNames?:Record<string,string>; closed: boolean; travelCreditAt: number; seenJobs: string[];
    /** Next stop for each accepted town errand. Completed errands remain in seenJobs. */
    townErrands?: Record<string, number>;
    lastKeeperDefeat?: string;
    roadDefeats?: string[];
    hardWins?: string[]; unbrokenRound?: number; unbrokenClears?: number; veteran?: boolean;
    veteranEntryChosen?: boolean;
    returnedFromHospital?:string;
    lobbyReturn?: { position: JourneyPoint; scene: JourneyProgress['scene']; lastResult?: JourneyResult|null };
    drill?: { sessionId:string; area:string };
    drillsWon?: string[];
    drillResult?: {sessionId:string; area:string; outcome:'win'|'loss'|'draw'|'fled'|'expired'};
    spar?: {room:string; rival:string}; sparResult?: {room:string; rival:string; outcome:'win'|'loss'|'draw'};
};
export function newJourney(): JourneyProgress {
    return {
        revision: 0, position: { ...JOURNEY_BED }, refuge: { ...JOURNEY_BED }, party: [], members: [],
        cleared: [], notes: [], scenes: [], scene: { id: 'wake', page: 0 }, round: 0, fight: null,
        lastResult: null, finalists: null, closed: false, travelCreditAt: 0, seenJobs: [],
    };
}
export function journeyHasSeal(journey: JourneyProgress, district: number) {
    return Boolean(roads[district] && journey.cleared.includes(roads[district].id + '-keeper'));
}
export function keeperMemory(j:JourneyProgress,id:string){
    return id==='lanternwood-keeper'?j.wickMoment:j.keeperMoments?.[id];
}
export function hasAllJourneyNotes(journey: JourneyProgress) {
    return JOURNEY_ROADS.every(road => journey.notes.includes(road.id));
}
export function journeyRoadNote(journey: JourneyProgress, district: string) {
    // Old roads always showed their original observation, even after a win.
    // A cave wave also counted, so it alone cannot prove a roadside visit.
    return journey.roadNotes?.[district] ?? (journey.notes.includes(district) &&
        (district!=='lanternwood'||!journey.sawKitchenWindow) ? 'before' : undefined);
}
export function journeyMayFight(j: JourneyProgress, e: JourneyEncounter) {
    if (!validJourneyPartySize(j.party.length) || j.fight || j.scene) return false;
    if (e.kind === 'round') return !j.finalists && journeyHasSeal(j, 5) && JOURNEY_ROUNDS[j.round]?.id === e.id;
    if (e.district > 0 && !journeyHasSeal(j, e.district - 1)) return false;
    if (e.habitat) {
        const home=HABITATS[e.habitat].area;
        return j.position.area===home && !!j.wildlife?.[home];
    }
    if (e.kind === 'wild') return !j.cleared.includes(e.id);
    if (e.id === 'floodbell-spur-b' && !journeyHasSeal(j, 0)) return false;
    if (e.kind === 'road') return true;
    const prefix = roads[e.district].id;
    if (e.kind === 'spur') return true;
    if (!j.cleared.includes(prefix + '-handler')) return false;
    if (e.id === prefix + '-acolyte-a') return true;
    if (!j.cleared.includes(prefix + '-acolyte-a')) return false;
    return e.kind !== 'keeper' || j.cleared.includes(prefix + '-acolyte-b');
}
/** Why `journeyMayFight` refuses, in words a player can act on. Empty when the
 *  fight is open, or when something else on screen (a battle, a scene) already
 *  explains the wait. Kept beside `journeyMayFight` so the two stay in step. */
export function journeyFightLockReason(j: JourneyProgress, e: JourneyEncounter): string {
    if (j.fight || j.scene || journeyMayFight(j, e)) return '';
    if (!validJourneyPartySize(j.party.length)) return 'Choose your companions at the bowls before you battle.';
    const beat = (id: string) => 'Win against ' + (journeyEncounter(id)?.name ?? 'the earlier challenger') + ' first.';
    if (e.kind === 'round') {
        if (j.finalists) return 'The tournament is already decided.';
        if (!journeyHasSeal(j, 5)) return 'The rail opens once all six shrines are restored.';
        const next = JOURNEY_ROUNDS[j.round];
        return next ? 'The sittings run in order. ' + next.name + ' is next at the rail.' : '';
    }
    if (e.district > 0 && !journeyHasSeal(j, e.district - 1)) return 'Restore the previous shrine before you take this on.';
    if (e.habitat) return 'Come back when its animals are out in this area.';
    if (e.id === 'floodbell-spur-b') return 'Restore the Floodbell shrine before you take this on.';
    const prefix = roads[e.district].id;
    if (!j.cleared.includes(prefix + '-handler')) return beat(prefix + '-handler');
    if (!j.cleared.includes(prefix + '-acolyte-a')) return beat(prefix + '-acolyte-a');
    return beat(prefix + '-acolyte-b');
}
export function earnedJourneyLevel(j: JourneyProgress): number {
    return j.cleared.reduce((level, id) => {
        const previous = journeyEncounter(id);
        return level + (previous && previous.kind !== 'spur' && previous.kind !== 'wild' ? previous.award : 0);
    }, 1);
}
export function winningJourneyLevels(j: JourneyProgress, encounter: JourneyEncounter, party: readonly string[]): JourneyLevelGain[] {
    const first = !j.cleared.includes(encounter.id);
    if (!first && encounter.kind !== 'road') return [];
    const earned = earnedJourneyLevel(j);
    const cap = encounter.id === 'sitting-4' || j.finalists ? 100 : 99;
    return j.members.flatMap(member=>{
        if(!party.includes(member.key))return [];
        const to=Math.min(cap,Math.max(member.level,earned)+(first?encounter.award:0));
        return to>member.level ? [{key:member.key,from:member.level,to}] : [];
    });
}

export function recordJourneyResult(j: JourneyProgress, sessionId: string, won: boolean, moment?:WickMoment): JourneyProgress {
    const fight = j.fight;
    if (!fight || fight.sessionId !== sessionId) return j;
    const encounter = journeyEncounter(fight.encounter);
    if (!encounter) throw new Error('Unknown sealed encounter.');
    if(fight.replay){
        const unbroken=fight.replay==='unbroken',last=encounter.id===JOURNEY_REPLAYS.at(-1);
        return {...j,revision:j.revision+1,fight:null,position:won||j.lobbyReturn?j.position:{...j.refuge},
            hardWins:won?[...new Set([...(j.hardWins??[]),encounter.id])]:j.hardWins,
            unbrokenRound:unbroken?(won&&!last?(j.unbrokenRound??0)+1:0):j.unbrokenRound,
            unbrokenClears:(j.unbrokenClears??0)+(unbroken&&won&&last?1:0),
            lastResult:{sessionId,encounter:encounter.id,won,levels:[],replay:fight.replay}};
    }
    const first = won && !j.cleared.includes(encounter.id);
    const memory=first && encounter.kind==='keeper' && moment && fight.party.includes(moment.petId) ? moment : undefined;
    const entrant=fight.party[0];
    const entrantName=fight.partyNames?.[entrant];
    const finale = won && encounter.id === 'sitting-4';
    const levels = won ? winningJourneyLevels(j,encounter,fight.party).map(row=>({
        ...row, ...(fight.partyNames?.[row.key] && {name:fight.partyNames[row.key]}), ...fight.arts?.[row.key],
    })) : [];
    const members = j.members.map(p => {
        const gain=levels.find(row=>row.key===p.key);
        return gain ? {...p,level:gain.to} : p;
    });
    let scene = j.scene;
    if (first && encounter.kind === 'keeper') scene = { id: roads[encounter.district].id + '-restored', page: 0 };
    if (won && encounter.id === 'sitting-3' && !j.scenes.includes('avatar-challenge')) scene = { id: 'avatar-challenge', page: 0 };
    if (finale) scene = { id: 'avatar-restored', page: 0 };
    return { ...j, revision: j.revision + 1, fight: null, members, scene,
        ...(first && encounter.habitat && fight.party.length===1 && entrantName ? {
            habitatFriends:{...j.habitatFriends,[encounter.habitat]:{key:entrant,name:entrantName}},
        } : {}),
        ...(memory && (encounter.id==='lanternwood-keeper'?{wickMoment:memory}:{keeperMoments:{...j.keeperMoments,[encounter.id]:memory}})),
        lastKeeperDefeat: encounter.kind === 'keeper' ? (won ? undefined : encounter.id) : j.lastKeeperDefeat,
        ...(!won && encounter.kind==='road' && !j.cleared.includes(encounter.id) && !j.roadDefeats?.includes(encounter.id)
            && {roadDefeats:[...(j.roadDefeats??[]),encounter.id]}),
        position: won || encounter.habitat ? j.position : { ...j.refuge },
        cleared: first ? [...j.cleared, encounter.id] : j.cleared,
        round: encounter.kind === 'round' ? (won ? Math.min(4, j.round + 1) : 0) : j.round,
        finalists: finale ? [...fight.party] : j.finalists,
        ...(finale ? { finalProof:sessionId,finalistNames:fight.partyNames } : {}),
        lastResult: { sessionId, encounter: encounter.id, won, levels,
            ...(memory && {keeperMemory:true}),
            ...(encounter.habitat && j.cleared.includes(encounter.id) ? {habitatRematch:true} : {}) },
    };
}
