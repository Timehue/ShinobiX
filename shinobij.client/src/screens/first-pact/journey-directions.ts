import { JOURNEY_ROADS, JOURNEY_ROUNDS, journeyEncounter, journeyHasSeal, type JourneyProgress } from '../../../../shared/first-pact-journey';
import { journeyArea, journeyAreas, journeyDistance, journeyEncounterTiles, journeySiteDistance, journeyWalkMask, siteAvailable, visibleJourneySite, waitingJourneyEncounter, walkingExitTile, type JourneyArea, type JourneySite, type Tile } from '../../../../shared/first-pact-journey-world';
import { journeyPath, localWalkBarrier } from '../../../../shared/first-pact-path';
import { ROAD_WALKS } from '../../../../shared/first-pact-road-walks';
import { HABITATS } from '../../../../shared/first-pact-wildlife';
import { TOWN_ERRANDS } from '../../../../shared/first-pact-town-errands';

type Destination = { title: string; action: string; area: string; site: string };

export type AtlasMark = { area: JourneyArea; site?: JourneySite; errandTown?: string; wildlife?: string };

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
    if (area) return { area, site: siteId ? area.sites.find(site => site.id === siteId) : undefined };
}

export function rematchDestination(j:JourneyProgress) {
    const result=j.lastResult;
    if (!result || result.won) return;
    const opponent=journeyEncounter(result.encounter);
    if (!opponent || opponent.habitat) return;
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
        const site=area.sites.find(s=>s.encounter===opponent.id);
        if (site) return {area,site};
    }
}

export function currentDestination(j: JourneyProgress): Destination {
    if (j.lobbyReturn) return { title:'Tournament registrar', action:'The registrar keeps the event book at the north counter. The south threshold returns you to your place on the road.', area:'tournament-lobby', site:'registrar' };
    if (j.closed) return { title:'The open court', action:'Your crossing is recorded. Visit the registrar for another sitting, or revisit the towns whose seals you carry.', area:'tournament', site:'desk' };
    if (j.finalists) return { title:'Back to the slipway', action:'Bring your winning party home. Look through the window, then close the crossing at the Tower threshold.', area:'home', site:j.scenes.includes('homecoming') ? 'tower' : 'window' };
    if (!j.party.length) return { title:'Four bowls at the slipway', action:'Meet Mara outside the house and choose the companions who will travel with you.', area:'home-bank', site:'bowls' };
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
    if (!j.cleared.includes(road.id+'-handler')) return { title:road.road, action:'Find '+road.handlers[0].name+' on '+road.road+'.', area:road.id+'-road', site:'stop-2' };
    const lower = !j.cleared.includes(road.id+'-acolyte-a');
    const upper = !j.cleared.includes(road.id+'-acolyte-b');
    const name = lower ? road.handlers[3].name : upper ? road.handlers[4].name : road.keeper;
    const shrine = road.id+'-shrine';
    return { title:journeyArea(shrine)!.name, action:'Face '+name+' at '+journeyArea(shrine)!.name+', in '+road.town+'.', area:shrine, site:lower ? 'lower' : upper ? 'upper' : 'keeper' };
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
            if (from.kind === 'bank' && next.kind === 'road' && !j.party.length) continue;
            const crossing=from.id==='siv-yard'||next.id==='siv-yard'?1:2;
            queue.push({from:next,cost:cost+crossing,firstWalk:legs.length?firstWalk:journeySiteDistance(exit,[j.position.x,j.position.y]),legs:[...legs,{from,exit}]});
        }
    }
}

export function localAtlasMark(journey: JourneyProgress, mark?: AtlasMark) {
    if (!mark) return;
    const here = journeyArea(journey.position.area);
    if (!here) return;
    const arrived = here.id === mark.area.id;
    const site = arrived ? mark.site : openItinerary(journey, mark.area.id)?.[0]?.exit;
    if (!site || !visibleJourneySite(site, journey)) return;
    const destination = mark.site?.name ?? mark.area.name;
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
