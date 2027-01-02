export const JOURNEY_PARTY_SIZE = 6;
export const FIELD_ARTS = {
    Fire: ['Kindle','Light the old signal lamp','The warm glass reveals a map etched inside the lamp.'],
    Water: ['Undertow','Draw water from the old channel','A lost ferry token glints in the silt.'],
    Earth: ['Excavate','Lift the buried marker','A courier’s seal is still pressed into the clay.'],
    Wind: ['Gust','Sweep the leaves off the trail','A second set of tracks winds around the shrine.'],
    Lightning: ['Spark','Wake the signal wire','Three answering taps come back from the next village.'],
} as const;
export type FieldElement = keyof typeof FIELD_ARTS;
export function fieldArt(element:string) {
    return Object.hasOwn(FIELD_ARTS,element) ? FIELD_ARTS[element as FieldElement] : undefined;
}
import roads from './first-pact-roads.json';
import sittings from './first-pact-sittings.json';
import { HABITATS } from './first-pact-wildlife.js';
import { FRONTIER_ENCOUNTERS, RECUT_ROADS, frontierMeets, type FrontierElement, type FrontierState } from './first-pact-frontier.js';
import { applyJourneyExperience, earnJourneyExperience, journeyLevelXp, journeyMemberXp, journeyNextXp, journeyTrainingLimit, type JourneyExperience } from './first-pact-experience.js';
import { friendlyJourneyBout, healJourney, restoresJourneyHealth, settleJourneyHealth, type JourneyVitals } from './first-pact-health.js';

export const JOURNEY_ROADS = roads;
export function fieldNoteProgress(j: JourneyProgress, area: string) {
    const elements = Object.keys(FIELD_ARTS) as FieldElement[];
    const remaining = elements.filter(element => !j.fieldFinds?.[area+'/field-note/'+element]);
    return { remaining, found: elements.length - remaining.length, total: elements.length };
}

export function fieldNoteRewards(j: JourneyProgress, area: string, helper: string) {
    const complete = fieldNoteProgress(j,area).remaining.length === 1;
    const limit = journeyTrainingLimit(earnedJourneyLevel(j),!!j.finalists);
    return j.members.flatMap(member => {
        if (!j.party.includes(member.key)) return [];
        const quarter = journeyNextXp(member.level) / 4;
        const gain = earnJourneyExperience(member,limit,complete ? quarter : 0,member.key === helper ? quarter : 0);
        return gain ? [gain] : [];
    });
}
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
    id: string; district: number; kind: 'road' | 'spur' | 'wild' | 'acolyte' | 'keeper' | 'round' | 'trail';
    name: string; tier: JourneyTier; level: number; award: number; roles: string[]; habitat?: string;
    growthShareBonus: number; intro: string; win: string; loss: string;
    reunion?: { after: string; intro: string };
    /** Frontier trainers. `after` lists wins that must come first. */
    format?: '1v1' | '2v2'; size?: number; elements?: FrontierElement[]; /** The element a shrine keeper favors. */ element?: FieldElement; lead?: string; after?: string[]; winScene?: string; area?: string;
};
const keeperPairs = [
    ['defender', 'assassin'], ['tracker', 'assassin'], ['defender', 'tracker'],
    ['defender', 'assassin'], ['tracker', 'sage'], ['defender', 'assassin'],
];
const keeperElements: FieldElement[] = ['Water', 'Fire', 'Lightning', 'Earth', 'Water', 'Wind'];
function fillRoles(pair: string[]): string[] {
    return [...pair, ...JOURNEY_ROLES.filter(role => !pair.includes(role))];
}
export const JOURNEY_ROUNDS: JourneyEncounter[] = sittings.map((sitting, round) => ({
    ...sitting, id: 'sitting-' + (round + 1), district: 6, kind: 'round', tier: 'champion',
    level: [91, 93, 95, 97][round], award: [2, 2, 2, 3][round],
    roles: fillRoles([keeperPairs[0], keeperPairs[1], keeperPairs[4], keeperPairs[5]][round]),
    growthShareBonus: [0.12, 0.18, 0.24, 0.35][round],
}));
const FEN_ACES: Record<FieldElement, [first: string, grown: string]> = {
    Fire: ['Red Fox', 'Crimson Fox'], Wind: ['Forest Hawk', 'Cyclone Harrier'], Lightning: ['Spark Shrew', 'Volt Polecat'],
    Earth: ['Rock Badger', 'Granite Badger'], Water: ['River Otter', 'Tide Otter'],
};
/** Fen talks about his first companion by its species. It grows up on the way to Reedglass. */
export function nameFenAce(line: string, district: number, element?: FieldElement) {
    const names = element && Object.hasOwn(FEN_ACES, element) ? FEN_ACES[element] : undefined;
    return line.replaceAll('{ace}', names ? names[district < 2 ? 0 : 1] : 'partner');
}
export function encounterGreeting(e:JourneyEncounter,j:JourneyProgress){
    return nameFenAce(greetingLine(e,j),e.district,j.rival?.element);
}
function greetingLine(e:JourneyEncounter,j:JourneyProgress){
    if(e.id==='fen-first'){
        const met=j.cleared.includes(e.id),lines=encounterLines(e,met||j.rival?.firstBout==='faced');
        return met?lines.win:lines.intro;
    }
    if((e.kind==='spur' || e.kind==='trail') && j.cleared.includes(e.id))return e.win;
    if (e.id === 'sitting-1' && roads.every(road => j.cleared.includes(road.id+'-spur-b')))
        return 'Six knots in this rope, one for every time you beat me. Mum tied the last one. Today she’s in my corner.';
    if (e.kind === 'spur' && e.district > 0 && e.id === roads[e.district].id+'-spur-b' &&
        j.cleared.includes(roads[e.district-1].id+'-spur-b')) {
        const handler = roads[e.district].handlers[2];
        if ('rematch' in handler && handler.rematch) return handler.rematch;
    }
    if(e.kind==='road' && j.roadDefeats?.includes(e.id) && !j.cleared.includes(e.id))
        return roads[e.district].handlers[0].retry ?? e.intro;
    const r=e.reunion;
    return r&&(j.cleared.includes(r.after)||j.scenes.includes(r.after))?r.intro:e.intro;
}
export const JOURNEY_ENCOUNTERS: JourneyEncounter[] = [
    ...roads.flatMap((road, district): JourneyEncounter[] => {
        const base = 1 + district * 15;
        const handlers = road.handlers.map((handler, index): JourneyEncounter => {
            // Written on a row only where it differs from a pair with four companions.
            const { format, size, level }: { format?: string; size?: number; level?: number } = handler;
            return {
                id: road.id + '-' + ['handler', 'spur-a', 'spur-b', 'acolyte-a', 'acolyte-b'][index],
                district, kind: index === 0 ? 'road' : index < 3 ? 'spur' : 'acolyte',
                name: handler.name, tier: index < 3 ? 'scrapper' : 'warrior',
                level: base + (level ?? [0, 3, 6, 3, 6][index]), award: index === 1 || index === 2 ? 1 : 3,
                roles: fillRoles(handler.leads), growthShareBonus: 0, intro: handler.intro, win: handler.win, loss: handler.loss,
                ...(format && { format: format as JourneyEncounter['format'] }), ...(size && { size }),
            };
        });
        const habitat=HABITATS[road.id];
        return [...handlers, {
            id:road.id+'-habitat', district, kind:'wild', habitat:road.id, name:habitat.partner,
            tier:'scrapper', level:base+2, award:1, roles:[], growthShareBonus:0,
            intro:habitat.invitation, win:habitat.welcome, loss:'Your companion takes a breather. You can try the bout again here.',
        }, {
            id: road.id + '-keeper', district, kind: 'keeper', name: road.keeper, tier: district === 0 ? 'warrior' : 'champion',
            level: base + 9, award: 6, roles: fillRoles(keeperPairs[district]), element: keeperElements[district],
            growthShareBonus: [0.05, 0.08, 0.12, 0.16, 0.20, 0.24][district],
            intro: road.before, win: road.after, loss: road.keeperLoss,
        }];
    }),
    {id:'wick-hollow-guardian',district:1,kind:'wild',name:'Ironback Turtle',tier:'warrior',level:16,award:1,
        roles:fillRoles(['tracker','defender']),growthShareBonus:0,
        ...WICK_HOLLOW_COPY.fight},
    ...JOURNEY_ROUNDS,
];
/** The friendly bout on Home Bank, before the first road. */
export const FEN_FIRST: JourneyEncounter = {
    id: 'fen-first', district: 0, kind: 'trail', name: 'Fen', tier: 'scrapper', level: 1, award: 2,
    roles: ['defender'], growthShareBonus: 0, format: '1v1', size: 1,
    intro: 'Can my {ace} and your partner have a quick bout before you go? I’ve been up since dawn waiting to ask.',
    win: 'You got us! Here, Mum put three Beast Seals in a bag for you. We saw tracks off the road just before Tovin’s bridge.',
    loss: 'We won! These are still yours. Mum put three Beast Seals in a bag for you, and we saw tracks off the road just before Tovin’s bridge.',
};
// The bag of seals is handed over once, so a second try has its own lines.
const FEN_AGAIN = {
    intro: 'Ready for another go? My {ace} hasn’t sat down since the last one.',
    win: 'You got us! Go on, I’ll catch up with you on the road.',
    loss: 'We won again! Have a rest, and come and find us when you want another go.',
};
export function encounterLines(e: JourneyEncounter, again?: boolean): JourneyEncounter {
    return again && e.id === 'fen-first' ? { ...e, ...FEN_AGAIN } : e;
}
// Frontier trainers and Fen's first bout are looked up by id but kept off the main
// list. The road order, the route book and the level plan all count that list.
const byId = new Map([...JOURNEY_ENCOUNTERS, FEN_FIRST, ...FRONTIER_ENCOUNTERS].map(e => [e.id, e]));
/** How many companions the other side brings. The fight and the team sheet both read this. */
export function journeyOpponentCount(e: JourneyEncounter, partySize = 4): number {
    if (e.habitat) return 1;
    if (e.kind === 'keeper') return Math.min(6, Math.max(e.id === 'floodbell-keeper' ? 3 : 4, partySize));
    return e.size ?? (e.kind === 'trail' ? 3 : 4);
}
export function journeyBattleFormat(encounter:JourneyEncounter) {
    return encounter.format ?? (encounter.habitat || encounter.id==='reedglass-spur-a' ? '1v1' : '2v2');
}
export function journeyEncounter(id: string) { return byId.get(id); }
export type JourneyPoint = { area: string; x: number; y: number };
export const JOURNEY_BED: JourneyPoint = { area: 'home', x: 3, y: 4 };
export type JourneyMember = { key: string; level: number; xp?: number; roadWins?: number; allocation?: Record<string, number>;
    useGear?:boolean; useTrait?:boolean;
    /** Set when points were first spent, or taken back, after agility began to give critical hits. */
    pointRules?: 2 };
export function journeyPointsSpent(member: JourneyMember | undefined): number {
    return Object.values(member?.allocation ?? {}).reduce((sum, points) => sum + points, 0);
}
/** Points saved before critical hits existed may be taken back once. */
export function canResetJourneyPoints(member: JourneyMember | undefined): boolean {
    return member?.pointRules !== 2 && journeyPointsSpent(member) > 0;
}
export function journeyBond({roadWins = 0}: JourneyMember) {
    if (roadWins >= 20) return { title: 'Sworn', bonus: 15, next: 0 };
    if (roadWins >= 10) return { title: 'Devoted', bonus: 10, next: 20 };
    if (roadWins >= 3) return { title: 'Trusted', bonus: 5, next: 10 };
    return { title: 'New friends', bonus: 0, next: 3 };
}
/** What a companion resting in the Sanctuary needs for its portrait and battle model. `id` is the raw pet id. */
export type JourneyLook = { id: string; templateId?: string; name: string; nickname?: string; rarity?: string;
    element?: string; image?: string; spriteImage?: string; paletteVariantId?: string;
    evolutionStage?: 0 | 1 | 2; evolutionForm?: string };
export type JourneyStoragePage = { stored: JourneyChoice[]; total: number; nextCursor: string | null };
export type JourneyChoice = { /** Resting in the Sanctuary. Only these carry a `look`. */ stored?: true; look?: JourneyLook; key: string; species: string; name: string; image?: string; rarity?:string; battleStyle?:string; owned: boolean; disabled?: string; realLevel?: number; cap?: number; training?:Pick<JourneyTrainingReceipt,'from'|'to'|'points'> };
export function validJourneyPartySize(size:number) {
    return size >= 1 && Number.isInteger(size) && size <= JOURNEY_PARTY_SIZE;
}
export function resolveJourneyParty(keys: unknown, choices: JourneyChoice[]): JourneyChoice[] | string {
    if (!Array.isArray(keys) || !validJourneyPartySize(keys.length) || new Set(keys).size !== keys.length) return 'Choose one to six different companions.';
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
    gear?:string; gearEffect?:string; talent?:string;
    key:string; name:string; level:number; element:string; role:string;
    hp:number; attack:number; defense:number; speed:number; arts:JourneyArtGain[]; next?:JourneyArtGain;
};
export type JourneyTrainingNews = {learned?:JourneyArtGain[]; upcoming?:JourneyArtGain; statGains?:JourneyTrainingReceipt['statGains']};
export type JourneyLevelGain = JourneyTrainingNews & {key:string; from:number; to:number; name?:string};
export type JourneyWildTraining = JourneyTrainingNews & { name:string; gain?:JourneyExperience; wildLevel?:number;
    /** Everyone who entered the fight, in the order they came out. Absent on older results. */
    team?:(JourneyTrainingNews & { key:string; name:string; gain?:JourneyExperience })[] };
export type JourneyWildResult = JourneyWildTraining & { token:string; recruit?:string };
/** Records kept before first meetings were written down have no `first`. */
export type JourneySighting = { name:string; seen:number; bound:number; defeated:number;
    first?:{area:string;at:number}; elders?:number; colors?:number };
export type JourneyFight = { sessionId: string; encounter: string; party: string[]; partyNames?:Record<string,string>; arts?:Record<string,JourneyTrainingNews>; activeArts?:Record<string,JourneyTrainingNews>; replay?: 'hard'|'unbroken'|'weekly';
    /** The week a weekly sitting was drawn for. A bout that runs past Sunday still counts for it. */
    week?:number;
    /** The health each companion entered with, in thousandths. Only a fight that carries health between fights has it. */
    health?:Record<string,number> };
export type JourneyTrainingReceipt = {
    petId:string; from:number; to:number; points:number;
    statGains?:Record<'hp'|'attack'|'defense'|'speed',number>;
};
export type JourneyTrainingGrant = { proof:string; owed:string[]; receipts:JourneyTrainingReceipt[] };
export const JOURNEY_REPLAYS=[...roads.map(r=>r.id+'-keeper'),'sitting-4'];
export type CourtLeg = { encounter:string; rounds:number; fallen:number; team:string[] };
export type CourtRun = { difficulty:number; legs:CourtLeg[] };
/** One line in the Hall. The first championship is written once; full Unbroken clears follow it. */
export type HallEntry = { kind:'champion'|'unbroken'; at:number; team:string[]; difficulty?:number; rounds?:number; fallen?:number };
const HALL_LIMIT = 24;
export function hallEntry(j:JourneyProgress, entry:HallEntry):HallEntry[] {
    const all = [...(j.hall ?? []), entry];
    return all.length <= HALL_LIMIT ? all : [all[0], ...all.slice(1 - HALL_LIMIT)];
}
const WEEK_ELEMENTS = ['Water','Fire','Wind','Earth','Lightning'] as const;
/** The registrar draws one sitting a week, the same for everyone. Weeks begin on Monday, UTC. */
export function weeklySitting(now:number) {
    const week = Math.floor((now / 86_400_000 + 3) / 7);
    return { week, encounter: JOURNEY_REPLAYS[week % JOURNEY_REPLAYS.length], element: WEEK_ELEMENTS[week % WEEK_ELEMENTS.length],
        endsAt: ((week + 1) * 7 - 3) * 86_400_000 };
}
export type WeeklyRecord = { week:number; rounds:number; fallen:number; weeks:number };
export function courtTotals(legs:CourtLeg[]) {
    return legs.reduce((total,leg)=>({rounds:total.rounds+leg.rounds,fallen:total.fallen+leg.fallen}),{rounds:0,fallen:0});
}
export type JourneyResult = { sessionId: string; encounter: string; won: boolean; levels: JourneyLevelGain[]; experience?: JourneyExperience[]; habitatRematch?:boolean; /** Another try at Fen's first bout. */ rematch?:boolean; keeperMemory?:boolean; replay?:JourneyFight['replay'] };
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
    wildVisit?: {enteredAt:number; slots:Record<string,string>; rareSlots?:number[]; templates?:string[];
        /** Slots holding a larger, older animal, and slots holding a differently colored one. */
        elders?:number[]; colors?:number[]; night?:boolean;
        /** Five, by slot. Absent on sets drawn before levels belonged to the place. */
        levels?:number[]};
    sightings?: Record<string,JourneySighting>;
    lastWild?: JourneyWildResult;
    /** `great` is the day's one draw for a great companion. It is shared by every resting place. */
    meadowDay?: {day:string; areas:Record<string,NonNullable<JourneyProgress['wildVisit']>>; great?:'none'|'legendary'|'mythic'|'met'};
    groveVisitor?: {day:string; template:string; token?:string};
    /** Fen's team. `element` is sealed once. `firstBout` starts on journeys begun after his first bout was added. */
    rival?: { element?: FieldElement; firstBout?: 'due' | 'faced' };
    revision: number; position: JourneyPoint; refuge: JourneyPoint; party: string[]; members: JourneyMember[];
    /** Hurt companions only, by member key, in whole thousandths from 1 to 999. See first-pact-health.ts. */
    health?: Record<string,number>;
    cleared: string[]; notes: string[]; scenes: string[]; scene: { id: string; page: number } | null;
    round: number; fight: JourneyFight | null; lastResult: JourneyResult | null;
    finalists: string[] | null; finalProof?: string; finalistNames?:Record<string,string>; closed: boolean; travelCreditAt: number; seenJobs: string[];
    /** Next stop for each accepted town errand. Completed errands remain in seenJobs. */
    townErrands?: Record<string, number>;
    lastKeeperDefeat?: string;
    roadDefeats?: string[];
    hardWins?: string[]; unbrokenRound?: number; unbrokenClears?: number; veteran?: boolean;
    courtTrail?: CourtLeg[]; lastCourtRun?:CourtRun; fastestCourtRun?:CourtRun; flawlessClears?:number;
    fieldFinds?: Record<string,{element:FieldElement;name:string;xp:number}>;
    hall?: HallEntry[];
    /** Best result of the last week won, and how many different weeks were won in all. */
    weekly?: WeeklyRecord;
    /** Time spent on the road. `at` is the last saved action. */
    clock?: { ms:number; at:number };
    camp?: import('./first-pact-camp.js').JourneyCamp;
    /** Byways, caves and hamlets: requests, finds, opened ways and places seen. */
    frontier?: FrontierState;
    /** Main roads whose saved positions are on the current map. A road missing here was last walked on its old one. */
    roadCut?: string[];
    artOrder?: Record<string,string[]>;
    veteranEntryChosen?: boolean;
    returnedFromHospital?:string;
    lobbyReturn?: { position: JourneyPoint; scene: JourneyProgress['scene']; lastResult?: JourneyResult|null };
    drill?: { sessionId:string; area:string };
    drillsWon?: string[];
    drillResult?: {sessionId:string; area:string; outcome:'win'|'loss'|'draw'|'fled'|'expired'};
    spar?: {room:string; rival:string}; sparResult?: {room:string; rival:string; outcome:'win'|'loss'|'draw'};
    sparRecord?: {win:number;loss:number;draw:number;streak:number;best:number;
        recent:{rival:string;outcome:'win'|'loss'|'draw';area:string}[]};
};
export function newJourney(): JourneyProgress {
    return {
        revision: 0, position: { ...JOURNEY_BED }, refuge: { ...JOURNEY_BED }, party: [], members: [],
        cleared: [], notes: [], scenes: [], scene: { id: 'wake', page: 0 }, round: 0, fight: null,
        lastResult: null, finalists: null, closed: false, travelCreditAt: 0, seenJobs: [],
        rival: { firstBout: 'due' }, roadCut: [...RECUT_ROADS],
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
/** Fen asks for a first bout until the player has beaten him or Tovin. */
export const fenFirstOpen = (j: JourneyProgress) =>
    j.scenes.includes('doorstep') && !j.cleared.includes('fen-first') && !j.cleared.includes('floodbell-handler');
/** Fen is still owed his first bout, so the road waits. Never true for a journey begun before it existed. */
export const fenFirstDue = (j: JourneyProgress) =>
    j.rival?.firstBout === 'due' && j.party.length > 0 && !j.cleared.includes('floodbell-handler');
const FEN_WAITS: Record<string, string> = {
    reedglass: 'Fen is waiting on Millrace, past the footbridge.',
    saltwake: 'Fen is waiting on Chain Coast, past Jori.',
};
/** Fen stands on the main road until he is beaten. A shrine already entered never waits for him. */
export function fenBoutDue(j: JourneyProgress, road: string): boolean {
    return Object.hasOwn(FEN_WAITS, road)
        && !['spur-b', 'acolyte-a', 'acolyte-b', 'keeper'].some(stop => j.cleared.includes(road + '-' + stop))
        && !j.scenes.includes(road + '-entry') && j.scene?.id !== road + '-entry';
}
/** Where Fen is standing while his bout is due. */
export const fenWaitsText = (road: string) => FEN_WAITS[road] ?? '';
/** Said at the shrine door and by the first acolyte's lock. */
export const fenShrineText = (road: string) => FEN_WAITS[road] + ' Win your bout with him before you go up to the shrine.';
export function journeyMayFight(j: JourneyProgress, e: JourneyEncounter) {
    if (!validJourneyPartySize(j.party.length) || j.fight || j.scene) return false;
    if (e.kind === 'round') return !j.finalists && journeyHasSeal(j, 5) && JOURNEY_ROUNDS[j.round]?.id === e.id;
    if (e.district > 0 && !journeyHasSeal(j, e.district - 1)) return false;
    if (e.habitat) {
        const home=HABITATS[e.habitat].area;
        return j.position.area===home && !!j.wildlife?.[home];
    }
    if (e.kind === 'wild') return !j.cleared.includes(e.id);
    if (e.id === 'fen-first') return fenFirstOpen(j);
    if (e.kind === 'trail') return frontierMeets(j, { cleared: e.after }, roads);
    if (e.id === 'floodbell-spur-b' && !journeyHasSeal(j, 0)) return false;
    if (e.kind === 'road') return true;
    const prefix = roads[e.district].id;
    if (e.kind === 'spur') return true;
    if (!j.cleared.includes(prefix + '-handler')) return false;
    if (e.id === prefix + '-acolyte-a') return !fenBoutDue(j, prefix);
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
    if (e.id === 'fen-first') return 'Fen is ready to move on.';
    if (e.kind === 'trail') {
        const first = e.after?.find(id => !j.cleared.includes(id));
        return first ? beat(first) : '';
    }
    if (e.id === 'floodbell-spur-b') return 'Restore the Floodbell shrine before you take this on.';
    const prefix = roads[e.district].id;
    if (!j.cleared.includes(prefix + '-handler')) return beat(prefix + '-handler');
    if (fenBoutDue(j, prefix)) return fenShrineText(prefix);
    if (!j.cleared.includes(prefix + '-acolyte-a')) return beat(prefix + '-acolyte-a');
    return beat(prefix + '-acolyte-b');
}
export function earnedJourneyLevel(j: JourneyProgress): number {
    return j.cleared.reduce((level, id) => {
        const previous = journeyEncounter(id);
        return level + (previous && previous.kind !== 'spur' && previous.kind !== 'wild' && previous.kind !== 'trail' ? previous.award : 0);
    }, 1);
}
/** Sealed participants earn extra XP once per victory, including on a switch.
 * The whole party earns the story award. A newly admitted companion can
 * catch up in one road match. Rematches otherwise train only the fighters. */
export function winningJourneyExperience(j: JourneyProgress, encounter: JourneyEncounter, party: readonly string[],
    participants: readonly string[] = []): JourneyExperience[] {
    const first = !j.cleared.includes(encounter.id);
    const trail = encounter.kind === 'trail';
    const practice = !first && (encounter.kind === 'road' || encounter.kind === 'spur' || trail);
    if (!first && !practice) return [];
    const side = encounter.kind === 'spur' || encounter.kind === 'wild' || trail;
    const route = earnedJourneyLevel(j);
    const champion = encounter.id === 'sitting-4' || !!j.finalists;
    return j.members.flatMap(member => {
        if (!party.includes(member.key)) return [];
        const base = Math.max(member.level, route);
        const catchUp = first || encounter.kind === 'road'
            ? Math.max(0, journeyLevelXp(route) - journeyLevelXp(member.level) - journeyMemberXp(member)) : 0;
        // A returning party may have a higher-level opponent but no earlier
        // stops on record. Keep its earned levels and first-clear milestones.
        const start = first && !side && encounter.level > route ? base : route;
        const target = start + (first && !side ? encounter.award : 0);
        // A habitat or side trail has a one-time level reward even for a
        // veteran returning to an early district. Practice keeps the road cap.
        const limit = Math.max(journeyTrainingLimit(target, champion),
            // A frontier trainer pays experience but never lifts the limit. There are
            // over a hundred of them, and a keeper must still be a fair fight.
            first && side && !trail ? Math.min(champion ? 100 : 99, base + encounter.award) : 0);
        // An early practice lead should help in the next match without
        // keeping the fighter at the training limit for the rest of the road.
        const ahead = Math.min(3, base - start);
        const storyXp = journeyLevelXp(target) - journeyLevelXp(start);
        const award = first && side ? Math.round(journeyNextXp(base) * encounter.award * (trail ? .5 : 1))
            : Math.round(storyXp * (1 - ahead * .1));
        const shared = catchUp + award;
        // A familiar route can train a recruit, but higher-level companions
        // earn more fighting an opponent close to their own level.
        const pace = Math.min(base, encounter.level + 3);
        const fighting = participants.includes(member.key)
            ? Math.round(journeyNextXp(pace) * (practice ? .65 : .3) * (1 + journeyBond(member).bonus / 100)) : 0;
        const gain = earnJourneyExperience(member, limit, shared, fighting);
        return gain ? [gain] : [];
    });
}

export function winningJourneyLevels(j: JourneyProgress, encounter: JourneyEncounter, party: readonly string[],
    participants: readonly string[] = []): JourneyLevelGain[] {
    return winningJourneyExperience(j, encounter, party, participants)
        .filter(row => row.to > row.from).map(({ key, from, to }) => ({ key, from, to }));
}

/** `pets` is how the party stood at the end, for the health it carries on. */
export type JourneyPerformance = Pick<CourtLeg,'rounds'|'fallen'> & { pets?: readonly JourneyVitals[] };
export function recordJourneyResult(j: JourneyProgress, sessionId: string, won: boolean, moment?:WickMoment, participants: readonly string[] = [],
    performance?:JourneyPerformance, now = Date.now()): JourneyProgress {
    const fight = j.fight;
    if (!fight || fight.sessionId !== sessionId) return j;
    const encounter = journeyEncounter(fight.encounter);
    if (!encounter) throw new Error('Unknown sealed encounter.');
    const next = journeyResult(j,fight,encounter,won,moment,participants,performance,now);
    // A replay is fought at full health and never writes to the record. Losing one on the road still
    // sends the party back to its refuge, and the refuge restores everyone, as it always does.
    if (!won && (fight.replay ? !j.lobbyReturn : !friendlyJourneyBout(encounter))) return healJourney(next);
    if (fight.replay || friendlyJourneyBout(encounter)) return next;
    return restoresJourneyHealth(encounter) ? healJourney(next) : settleJourneyHealth(next,fight.health,performance?.pets);
}
function journeyResult(j: JourneyProgress, fight: JourneyFight, encounter: JourneyEncounter, won: boolean, moment: WickMoment|undefined,
    participants: readonly string[], performance: JourneyPerformance|undefined, now: number): JourneyProgress {
    const { sessionId } = fight;
    if(fight.replay==='weekly'){
        const week=fight.week ?? weeklySitting(now).week, old=j.weekly, rounds=performance?.rounds ?? 0, fallen=performance?.fallen ?? 0;
        const same=old?.week===week;
        const better=!same || rounds<old.rounds || (rounds===old.rounds && fallen<old.fallen);
        return {...j,revision:j.revision+1,fight:null,position:won||j.lobbyReturn?j.position:{...j.refuge},
            ...(won && {weekly:{week,...(better?{rounds,fallen}:{rounds:old!.rounds,fallen:old!.fallen}),weeks:(old?.weeks??0)+(same?0:1)}}),
            lastResult:{sessionId,encounter:encounter.id,won,levels:[],replay:'weekly'}};
    }
    if(fight.replay){
        const unbroken=fight.replay==='unbroken',last=encounter.id===JOURNEY_REPLAYS.at(-1);
        const legs=unbroken && won && performance ? [...(j.courtTrail??[]),{
            encounter:encounter.id,rounds:performance.rounds,fallen:performance.fallen,
            team:fight.party.map(key=>fight.partyNames?.[key]??j.finalistNames?.[key]??'Companion'),
        }] : [];
        // A legacy run already in progress may lack the opening battles.
        const full=legs.length===JOURNEY_REPLAYS.length && legs.every((leg,i)=>leg.encounter===JOURNEY_REPLAYS[i] && leg.rounds>0);
        const run={difficulty:(j.unbrokenClears??0)+1,legs};
        const totals=courtTotals(legs);
        const best=j.fastestCourtRun && courtTotals(j.fastestCourtRun.legs);
        const faster=!best || totals.rounds<best.rounds || (totals.rounds===best.rounds && totals.fallen<best.fallen);
        return {...j,revision:j.revision+1,fight:null,position:won||j.lobbyReturn?j.position:{...j.refuge},
            ...(unbroken && {courtTrail:last?[]:legs}),
            ...(full && {lastCourtRun:run,fastestCourtRun:faster?run:j.fastestCourtRun,
                flawlessClears:(j.flawlessClears??0)+(totals.fallen===0?1:0),
                hall:hallEntry(j,{kind:'unbroken',at:now,team:legs[legs.length-1].team,difficulty:run.difficulty,...totals})}),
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
    const experience = won ? winningJourneyExperience(j, encounter, fight.party, participants) : [];
    const levels = experience.filter(row => row.to > row.from).map(({key,from,to})=>({
        key,from,to, ...(fight.partyNames?.[key] && {name:fight.partyNames[key]}),
        ...(participants.includes(key) ? fight.activeArts?.[key] ?? fight.arts?.[key] : fight.arts?.[key]),
    }));
    const members = applyJourneyExperience(j.members,experience).map(member =>
        won && (first || !encounter.habitat) && participants.includes(member.key) && fight.party.includes(member.key)
            ? {...member, roadWins: (member.roadWins ?? 0) + 1} : member);
    let scene = j.scene;
    if (first && encounter.kind === 'keeper') scene = { id: roads[encounter.district].id + '-restored', page: 0 };
    if (first && encounter.winScene && !j.scenes.includes(encounter.winScene)) scene = { id: encounter.winScene, page: 0 };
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
        // Fen's first bout is friendly. Win or lose, the party stays on Home Bank and the road opens.
        ...(encounter.id === 'fen-first' && { rival: { ...j.rival, firstBout: 'faced' as const } }),
        position: won || encounter.habitat || encounter.id === 'fen-first' ? j.position : { ...j.refuge },
        cleared: first ? [...j.cleared, encounter.id] : j.cleared,
        round: encounter.kind === 'round' ? (won ? Math.min(4, j.round + 1) : 0) : j.round,
        finalists: finale ? [...fight.party] : j.finalists,
        ...(finale ? { finalProof:sessionId,finalistNames:fight.partyNames,
            ...(!j.hall?.some(row=>row.kind==='champion') && {hall:hallEntry(j,{kind:'champion',at:now,
                team:fight.party.map(key=>fight.partyNames?.[key]??'Companion'),
                ...(performance && {rounds:performance.rounds,fallen:performance.fallen})})}) } : {}),
        lastResult: { sessionId, encounter: encounter.id, won, levels, ...(experience.length && {experience}),
            ...(memory && {keeperMemory:true}),
            ...(encounter.id==='fen-first' && j.rival?.firstBout==='faced' && {rematch:true}),
            ...(encounter.habitat && j.cleared.includes(encounter.id) ? {habitatRematch:true} : {}) },
    };
}
