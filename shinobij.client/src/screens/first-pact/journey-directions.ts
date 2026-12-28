import { JOURNEY_ROADS, JOURNEY_ROUNDS, fenBoutDue, fenFirstDue, fenFirstOpen, fenShrineText, journeyEncounter, journeyHasSeal, type JourneyProgress } from '../../../../shared/first-pact-journey';
import { journeyArea, journeyAreas, journeyDistance, journeyEncounterTiles, journeySiteDistance, journeyWalkMask, siteAvailable, visibleJourneySite, waitingJourneyEncounter, walkingExitTile, type JourneyArea, type JourneySite, type Tile } from '../../../../shared/first-pact-journey-world';
import { journeyPath, localWalkBarrier } from '../../../../shared/first-pact-path';
import { ROAD_WALKS } from '../../../../shared/first-pact-road-walks';
import { HABITATS } from '../../../../shared/first-pact-wildlife';
import { TOWN_ERRANDS } from '../../../../shared/first-pact-town-errands';
import { meadowSlot, WILD_SLOTS } from '../../../../shared/first-pact-meadows';
import { meadowKey } from '../../../../shared/first-pact-sky';
import { wildSlotLevel } from '../../../../shared/first-pact-wild-levels';

type PadDirection = 'left' | 'up' | 'right' | 'down';

/** A small neutral center lets a thumb pause without lifting. Keep the
 * previous axis close to a diagonal, so an uneven swipe can still go straight. */
export function padHeading(dx:number, dy:number, radius:number, held:PadDirection|null):PadDirection|null {
    const distance = Math.hypot(dx,dy);
    if (distance < radius * .29 || distance > radius * 1.65) return null;
    const across = Math.abs(dx), down = Math.abs(dy);
    if (held && Math.abs(across-down) < radius * .13) {
        if (held === 'left' || held === 'right') return dx < 0 ? 'left' : 'right';
        return dy < 0 ? 'up' : 'down';
    }
    return across > down ? dx < 0 ? 'left' : 'right' : dy < 0 ? 'up' : 'down';
}

/** A stretch of road has no `site`. The traveler looks around there instead. */
type Destination = { title: string; action: string; area: string; site?: string };

/** The place where a trainer can be met right now. Fen has two spots on some roads and stands at one of them. */
export function encounterSite(area: JourneyArea | undefined, encounter: string | undefined, j: JourneyProgress) {
    return encounter ? area?.sites.find(site => site.encounter === encounter && visibleJourneySite(site, j)) : undefined;
}

export type AtlasMark = { area: JourneyArea; site?: JourneySite; errandTown?: string; wildlife?: string; animal?: NonNullable<ReturnType<typeof meadowSlot>> };

/** A handler's challenge takes priority. At equal reach, face the person or object you mean. */
export function fieldInteraction(area:JourneyArea,j:JourneyProgress,at:Tile,facing?:Tile) {
    const guard=waitingJourneyEncounter(area,j,at);
    if(guard)return guard;
    let nearest:JourneySite|undefined,best=Infinity;
    for(const site of area.sites){
        if(!visibleJourneySite(site,j))continue;
        const distance=journeySiteDistance(site,at);
        if(distance>1)continue;
        const [x,y]=site.paint??site.tile;
        const ahead=facing&&x===at[0]+Math.sign(facing[0])&&y===at[1]+Math.sign(facing[1]);
        const score=distance*2+(ahead?0:1);
        if(score<best){nearest=site;best=score;}
    }
    return nearest;
}

/** Labels show from three tiles away. E walks up to a labelled site that is not yet within reach. */
export const FIELD_APPROACH_REACH = 3;
export function fieldApproach(area:JourneyArea,j:JourneyProgress,at:Tile) {
    let nearest:JourneySite|undefined,best=Infinity;
    for(const site of area.sites){
        if(!visibleJourneySite(site,j))continue;
        const distance=journeySiteDistance(site,at);
        if(distance<=1||distance>FIELD_APPROACH_REACH||distance>=best)continue;
        nearest=site;best=distance;
    }
    return nearest;
}

export function townErrandLead(journey: JourneyProgress, district: number) {
    const road = JOURNEY_ROADS[district];
    if (!road || !journeyHasSeal(journey, district)) return;
    const town = road.id + '-town';
    if (journey.seenJobs.includes(town)) return;
    const step = journey.townErrands?.[town] ?? 0;
    const stop = TOWN_ERRANDS[road.id][step];
    if (!stop) return;
    const area = journeyArea(stop.area ?? town)!;
    const site = area.sites.find(s => s.kind === 'job' && s.errandStep === step);
    if (site) return { town, area, site, stop, step, invitation: road.returnInvitation };
}

export function wildlifeReferral(j: JourneyProgress, district: string, speaker?: JourneySite) {
    if (!speaker || speaker.kind !== 'person') return;
    const walk = ROAD_WALKS[district], habitat = HABITATS[district];
    const road = district + '-road';
    const onRoad = j.position.area === road;
    if (onRoad ? speaker.id !== walk.cue.id : j.position.area !== habitat.area || speaker.id !== habitat.resident) return;
    const target = onRoad ? habitat.area : road;
    if (!j.wildlife?.[j.position.area] || j.wildlife[target]) return;
    const site = journeyArea(target)?.sites.find(s=>s.kind==='animal');
    if (!site) return;
    return {
        destination: target, site: site.id, question: 'Ask about the ' + habitat.species.toLowerCase(),
        directions: onRoad ? habitat.fromRoad : habitat.fromHabitat, mark: 'Mark ' + site.name,
    };
}

export function wildlifeTrail(journey:JourneyProgress, district:string) {
    const habitat=HABITATS[district], road=district+'-road';
    if(!habitat || journey.cleared.includes(district+'-habitat'))return;
    const roadside=journey.wildlife?.[road];
    if(!roadside && !journey.wildlife?.[habitat.area])return;
    const area=journeyArea(habitat.area)!;
    const site=area.sites.find(s=>s.kind==='animal');
    if(site)return {area,site,wildlife:district};
}

/** Older marks contain only an area id. A retired landmark still leads to its area. */
export function readAtlasMark(value?: string | null, journey?: JourneyProgress): AtlasMark | undefined {
    if (!value) return;
    const [id, siteId] = value.split('/');
    const area = journeyArea(id);
    if (siteId?.startsWith('tracks-')) {
        if (!area || !journey) return;
        const visit = id === journey.position.area ? journey.wildVisit : journey.meadowDay?.areas[meadowKey(id, journey.wildVisit?.night)];
        if (!visit || (id !== journey.position.area && !openItinerary(journey, id))) return;
        const { slots, templates, rareSlots } = visit;
        const slot = Number(siteId.split('-')[1]);
        const animal = meadowSlot(id, slot, rareSlots, templates);
        if (!animal || slots[slot] || siteId !== 'tracks-' + slot + '-' + animal.template) return;
        return { area, animal };
    }
    if(siteId==='wildlife' && area && journey){
        const district=JOURNEY_ROADS[area.district]?.id;
        if(district && HABITATS[district].area===id)return wildlifeTrail(journey,district);
        if(district && id===district+'-road'){
            if(!journey.wildlife?.[HABITATS[district].area] || journey.wildlife[id])return;
            return {area,site:area.sites.find(s=>s.kind==='animal')};
        }
    }
    if (siteId === 'errand' && area?.kind === 'town') {
        const lead = journey && townErrandLead(journey, area.district);
        return lead && { area: lead.area, site: lead.site, errandTown: lead.town };
    }
    if (!area) return;
    const site = siteId ? area.sites.find(place => place.id === siteId) : undefined;
    // Fen moves between the road and his lookout. A mark on him follows.
    const moved = site && journey && !visibleJourneySite(site, journey) && encounterSite(area, site.encounter, journey);
    return { area, site: moved || site };
}

export function rematchDestination(j:JourneyProgress) {
    const result=j.lastResult;
    if (!result || result.won) return;
    const opponent=journeyEncounter(result.encounter);
    if (!opponent || opponent.habitat) return;
    if (opponent.id === 'fen-first') {
        const area=journeyArea('home-bank')!;
        return fenFirstOpen(j) ? {area,site:area.sites.find(s=>s.id==='fen')!} : undefined;
    }
    // Older registrar receipts omitted the replay mode. Cleared keepers and a
    // finished campaign bracket can only be challenged again at the registrar.
    const replay=j.lobbyReturn || result.replay || (j.finalists && opponent.kind==='round')
        || (opponent.kind==='keeper' && j.cleared.includes(opponent.id));
    if (replay || opponent.kind==='round') {
        const area=journeyArea(j.lobbyReturn?'tournament-lobby':'tournament')!;
        const site=area.sites.find(s=>replay?s.kind==='desk':s.id==='rail')!;
        return {area,site};
    }
    for (const area of journeyAreas()) {
        const site=encounterSite(area,opponent.id,j);
        if (site) return {area,site};
    }
}

export function currentDestination(j: JourneyProgress): Destination {
    if (j.lobbyReturn) return { title:'Tournament registrar', action:'The registrar keeps the event book at the north counter. The south threshold returns you to your place on the road.', area:'tournament-lobby', site:'registrar' };
    if (j.closed) {
        const onward: (Destination & { done: boolean })[] = [
            { done:j.scenes.includes('seventh-shrine'), title:'Below the city', action:'A stair behind the court goes down to the Undercourt. Find out who the grey cords belong to.', area:'undercourt-shrine', site:'unbound' },
            { done:j.cleared.includes('stilt-row-fen'), title:'Fen’s big match', action:'Fen is waiting on Stilt Row with six companions and the end of a rope.', area:'stilt-row', site:'fen' },
            { done:!!j.frontier?.visited?.includes('the-unfenced'), title:'The Unfenced', action:'Walk out past the east gate of Tournament City. Nobody has put up a fence there.', area:'the-unfenced', site:'herder' },
        ];
        const next = onward.find(stop => !stop.done && openItinerary(j, stop.area));
        if (next) return { title:next.title, action:next.action, area:next.area, site:next.site };
    }
    if (j.closed) return { title:'The open court', action:'Your crossing is recorded. Visit the registrar for another sitting, or revisit the towns whose seals you carry.', area:'tournament', site:'desk' };
    if (j.finalists) return { title:'Back to the slipway', action:'Bring your winning party home. Look through the window, then close the crossing at the Tower threshold.', area:'home', site:j.scenes.includes('homecoming') ? 'tower' : 'window' };
    if (!j.party.length) return { title:'The slipway bowls', action:'Meet Mara outside the house. Your first companion can join you here.', area:'home-bank', site:'bowls' };
    if (fenFirstDue(j)) return { title:'Fen at the slipway', action:'Fen wants a bout before you leave. Win or lose, you can go on afterwards.', area:'home-bank', site:'fen' };
    const pending = JOURNEY_ROADS.findIndex((_, i) => !journeyHasSeal(j, i));
    const road = JOURNEY_ROADS[pending];
    const here = journeyArea(j.position.area)!;
    const previous = JOURNEY_ROADS[here.district];
    const nextDistrict = pending === -1 ? JOURNEY_ROADS.length : pending;
    if (previous && here.district + 1 === nextDistrict && ['town','shrine','rest'].includes(here.kind)) {
        const town = previous.id+'-town';
        const onward = road ? road.id+'-road' : 'tournament';
        const exit = journeyArea(town)!.sites.find(site => site.target?.area === onward)!;
        return { title:exit.name, action:here.district === 0 ? 'Fen and Mara have taken the boat back down to the water. The ferry to Lamp Walk leaves from Lowbank’s bottom step.' : previous.after, area:town, site:exit.id };
    }
    if (!road) {
        const round = JOURNEY_ROUNDS[j.round];
        return { title:'Tournament sitting · '+(j.round + 1)+' of '+JOURNEY_ROUNDS.length, action:'Meet '+round.name+' at the tournament rail.', area:'tournament', site:'rail' };
    }
    const way = road.id+'-road';
    if (!j.cleared.includes(road.id+'-handler')) {
        // Fen has just handed over three seals. Point at the animals before the bridge until one has been tried.
        if (pending === 0 && j.rival?.firstBout === 'faced' && !j.lastWild && !Object.keys(j.sightings ?? {}).length)
            return { title:'Tracks on '+road.road, action:'Look for the animals in the clearing before the bridge. Tire one out, then throw a Beast Seal. '+road.handlers[0].name+' is waiting on the bridge when you’re ready.', area:way };
        return { title:road.road, action:'Find '+road.handlers[0].name+' on '+road.road+'.', area:way, site:encounterSite(journeyArea(way),road.id+'-handler',j)?.id };
    }
    if (fenBoutDue(j, road.id)) return { title:'Fen on '+road.road, action:fenShrineText(road.id), area:way, site:encounterSite(journeyArea(way),road.id+'-spur-b',j)?.id };
    const lower = !j.cleared.includes(road.id+'-acolyte-a');
    const upper = !j.cleared.includes(road.id+'-acolyte-b');
    const name = lower ? road.handlers[3].name : upper ? road.handlers[4].name : road.keeper;
    const shrine = journeyArea(road.id+'-shrine')!;
    const next = lower ? '-acolyte-a' : upper ? '-acolyte-b' : '-keeper';
    return { title:shrine.name, action:'Face '+name+' at '+shrine.name+', in '+road.town+'.', area:shrine.id, site:encounterSite(shrine,road.id+next,j)?.id };
}

type Leg = { from: JourneyArea; exit: JourneySite };

/** Count a house and its small front yard as one stop. Break ties at the traveler’s feet. */
export function openItinerary(j: JourneyProgress, destination: string): Leg[] | undefined {
    const start = journeyArea(j.position.area);
    if (!start) return;
    const queue = [{from:start, cost:0, firstWalk:0, legs:[] as Leg[]}];
    const visited = new Set<string>();
    while (queue.length) {
        queue.sort((a,b)=>a.cost-b.cost || a.firstWalk-b.firstWalk);
        const {from,cost,firstWalk,legs}=queue.shift()!;
        if(from.id===destination)return legs;
        if(visited.has(from.id))continue;
        visited.add(from.id);
        for (const exit of from.sites) {
            const next = exit.target && journeyArea(exit.target.area);
            if (!next || visited.has(next.id) || !siteAvailable(exit, j)) continue;
            if (from.kind === 'bank' && next.kind === 'road' && (!j.party.length || fenFirstDue(j))) continue;
            const crossing=from.id==='siv-yard'||next.id==='siv-yard'?1:2;
            queue.push({from:next,cost:cost+crossing,firstWalk:legs.length?firstWalk:journeySiteDistance(exit,[j.position.x,j.position.y]),legs:[...legs,{from,exit}]});
        }
    }
}

/** Use the live slots on this road and only confirmed visits elsewhere.
 * The remembered copy of this road doesn't reflect searches until departure. */
export function freshWildTracks(j: JourneyProgress) {
    const tracks: { area: JourneyArea; animal: NonNullable<AtlasMark['animal']>; slot: number; level: number; steps: number; distance: number }[] = [];
    for (const road of JOURNEY_ROADS) {
        const id = road.id + '-road';
        const local = id === j.position.area;
        const visit = local ? j.wildVisit : j.meadowDay?.areas[meadowKey(id, j.wildVisit?.night)];
        if (!visit) continue;
        const steps = local ? 0 : openItinerary(j, id)?.length;
        if (steps === undefined) continue;
        for (let slot = 0; slot < WILD_SLOTS; slot++) {
            if (visit.slots[slot]) continue;
            const animal = meadowSlot(id, slot, visit.rareSlots, visit.templates);
            if (!animal) continue;
            const distance = local ? journeyDistance([j.position.x, j.position.y], [animal.home[0], animal.home[1]]) : 0;
            tracks.push({ area: journeyArea(id)!, animal, slot, level: wildSlotLevel(id, slot, visit)!, steps, distance });
        }
    }
    return tracks.sort((a,b) => a.steps - b.steps || a.distance - b.distance);
}

export function closestWildTrack(j: JourneyProgress, species: string) {
    return freshWildTracks(j).find(track => track.animal.template === species);
}

/** Count open crossings only. A healer just beyond a closed road cannot change the party. */
export function closestPartyBowls(journey: JourneyProgress) {
    const here = journeyArea(journey.position.area);
    if (!here || journey.lobbyReturn) return;
    const district = JOURNEY_ROADS[here.district];
    const areas = new Set([here.id, ...(district ? [district.id + '-rest'] : []), 'home-bank',
        ...JOURNEY_ROADS.map(road=>road.id+'-rest')]);
    let best: { area:string; site:string; distance:number } | undefined;
    for (const area of areas) {
        const site = journeyArea(area)?.sites.find(item=>item.kind==='party' && siteAvailable(item,journey));
        if (!site) continue;
        const path = openItinerary(journey,area);
        if (!path || (best && path.length >= best.distance)) continue;
        best = { area, site:site.id, distance:path.length };
        if (!path.length) break;
    }
    return best;
}

export function nextJourneyStop(journey: JourneyProgress, mark: AtlasMark) {
    return journey.position.area === mark.area.id ? mark.site : openItinerary(journey, mark.area.id)?.[0]?.exit;
}

export function localAtlasMark(journey: JourneyProgress, mark?: AtlasMark) {
    if (!mark) return;
    const here = journeyArea(journey.position.area);
    if (!here) return;
    const arrived = here.id === mark.area.id;
    if (arrived && mark.animal) return {
        tile: [mark.animal.home[0], mark.animal.home[1]] as Tile,
        description: 'Tracking ' + mark.animal.name + '.',
    };
    const site = nextJourneyStop(journey, mark);
    if (!site || !visibleJourneySite(site, journey)) return;
    const destination = mark.animal?.name ?? mark.site?.name ?? mark.area.name;
    return {
        tile: walkingExitTile(here, site) ?? site.approach ?? site.tile,
        description: arrived ? 'Atlas mark: '+destination+'.' : 'To reach '+destination+', use '+site.name+'.',
    };
}

export function heading(from: Tile, to: Tile) {
    if (from[0] !== to[0]) return to[0] < from[0] ? 'west' : 'east';
    return to[1] < from[1] ? 'north' : 'south';
}

export function walkToSite(area: JourneyArea, j: JourneyProgress, from: Tile, site: JourneySite) {
    const mask = journeyWalkMask(area, journeyHasSeal(j, area.district));
    const blocked = localWalkBarrier(area, j, site);
    const index = ([x,y]: Tile) => y * area.width + x;
    const watched = new Map<number,JourneySite>();
    for (const guard of area.sites) {
        if (guard===site) continue;
        for (const tile of journeyEncounterTiles(area,j,guard)) watched.set(index(tile),guard);
    }
    const goal = site.approach ?? site.tile;
    function route(floor: Uint8Array) {
        if (site.kind !== 'animal') {
            const steps = journeyPath(area,floor,from,goal,blocked);
            if (steps.length) {
                // Walk up to residents and objects. Doors, mandatory crossings and
                // authored footprints have their own exact landing tiles.
                if (!site.approach && !site.paint && !site.forced && site.kind !== 'door') steps.pop();
                return steps;
            }
        }
        // A moving animal can be approached anywhere along its feeding run.
        // At a blocked fixture, stay beside the authored interaction point.
        return journeyPath(area,floor,from,tile=>journeySiteDistance(site,tile)<=1 &&
            (site.kind==='animal' || journeyDistance(goal,tile)===1),blocked);
    }
    if (watched.size) {
        const safe = mask.slice();
        for (const cell of watched.keys()) safe[cell] = 0;
        const steps = route(safe);
        if (steps.length) return { steps };
    }
    const steps = route(mask);
    const guard = steps.map(tile => watched.get(index(tile))).find(Boolean);
    return { steps, guard };
}

export function localDirections(j: JourneyProgress, site: JourneySite) {
    const area = journeyArea(j.position.area)!;
    const from: Tile = [j.position.x, j.position.y];
    if (journeySiteDistance(site, from) <= 1) return 'Within reach.';
    const waiting = waitingJourneyEncounter(area, j, from);
    if (waiting) return waiting.name + ' is waiting here. Choose your formation or return to your refuge.';
    const { steps, guard } = walkToSite(area, j, from, site);
    const obstacle = guard ? ' ' + guard.name + ' is waiting on this path.' : '';
    if (!steps.length) return 'There is no open path from here.';
    const direction = heading(from,steps[0]);
    const bend = steps.findIndex((tile,i) => i > 0 && heading(steps[i-1],tile) !== direction);
    if (bend < 0) return 'Follow the path ' + direction + '.' + obstacle;
    const first = bend === 1 ? 'Take one step ' + direction : 'Walk ' + direction + ' for ' + bend + ' paces';
    return first + ', then turn ' + heading(steps[bend-1],steps[bend]) + '.' + obstacle;
}
