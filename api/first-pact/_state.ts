import { randomInt } from 'node:crypto';
import { FRONTIER_AREAS, RECUT_ROADS } from '../../shared/first-pact-frontier.js';
import { meadowSlot, roadMeadows, WILD_SLOTS } from '../../shared/first-pact-meadows.js';
import { isRestingPlace, rollGreatVisitor, rollMeadowVisit } from './_wild-roster.js';
import { journeySky, meadowKey } from '../../shared/first-pact-sky.js';
import {GROVE_AREA, groveDay, rollGroveVisitor} from '../../shared/first-pact-grove.js';
import type {JourneyProgress} from '../../shared/first-pact-journey.js';
import { kv } from "../_storage.js";
import { withKvLock } from "../_lock.js";
import { JourneyError } from "./_journey-party.js";
import { journeyArea, journeyWalkMask } from "../../shared/first-pact-journey-world.js";
import { journeyHasSeal, type JourneyPoint } from "../../shared/first-pact-journey.js";
import {
    acceptStableQuest,
    recordFirstPactLatticeCompanions,
    recordFirstPactCompanionNames,
    enterFirstPactFinding,
    settleFirstPactStandingCourtRound,
    advanceFirstPactMainBeat,
    createFirstPactProgress,
    normalizeFirstPactProgress as normalizeContract,
    settleFirstPactTournamentEncounter,
    settleFirstPactMainEncounter,
    settleFirstPactWritEncounter,
    settleFirstPactReplay,
    startFirstPactUnbroken,
    type FirstPactReplaySettings,
    type FirstPactMainBeat,
    type FirstPactMainEncounterId,
    type FirstPactProgress,
    type FirstPactTournamentEncounterId,
    type FirstPactWorldPosition,
} from "../../shared/first-pact-contract.js";

export const FIRST_PACT_STATE_TTL_SECONDS = 5 * 365 * 24 * 60 * 60;

export const firstPactStateKey = (playerName: string) => `first-pact:${playerName}`;
export const standingCourtReceiptKey = (playerName: string, proofId: string) =>
    `first-pact-standing-receipt:${playerName}:${proofId}`;

// Older saves used the first blockout coordinates for these three beds.
const oldRefugeTiles: Record<string, readonly [number, number]> = {
    'moth-orchard':[28,29], 'tile-yard':[31,20], tournament:[28,26],
};

// Where each road's handler stood across the 160-tile map, for saves made before that road was recut.
const oldHandlerX: Record<string, number> = {
    'floodbell-road':64, 'lanternwood-road':59, 'reedglass-road':67, 'embervault-road':63, 'saltwake-road':65, 'skyweir-road':67,
};
function normalizeFirstPactProgress(stored:unknown,now:number):FirstPactProgress {
    const progress=normalizeContract(stored,now),j=progress.journey;
    if(!j?.position || !Array.isArray(j.cleared))return progress;
    // An old position means nothing on a new map, even where the tile happens to be floor. Stand the traveler
    // at the end of the road they had reached: the shrine town's gate if they were past a beaten handler.
    const moved=RECUT_ROADS.filter(id=>!j.roadCut?.includes(id));
    function onNewRoad(point:JourneyPoint):JourneyPoint {
        if(!moved.includes(point.area))return point;
        const past=j!.cleared.includes(point.area.replace('-road','-handler')) && point.x>oldHandlerX[point.area];
        const door=FRONTIER_AREAS.get(point.area)!.road!.ends[past?1:0];
        const [x,y]=journeyArea(point.area)!.sites.find(site=>site.id===door)!.tile;
        return {area:point.area,x,y};
    }
    // Current feet, healer respawn and the parked road all use the same seal-dependent floor.
    function landing(point:JourneyPoint, savedRefuge=false){
        const {area,x,y}=point,a=journeyArea(area);
        if(!a||!Number.isInteger(x)||!Number.isInteger(y))return point;
        const old=savedRefuge&&oldRefugeTiles[area];
        if(old&&x===old[0]&&y===old[1]){
            const bed=a.sites.find(site=>site.kind==='refuge');
            if(bed)return {area,x:bed.tile[0],y:bed.tile[1]};
        }
        const walk=journeyWalkMask(a,journeyHasSeal(j!,a.district));
        if(x>=0&&y>=0&&x<a.width&&y<a.height&&walk[y*a.width+x])return point;
        let nearest=-1,best=Infinity;
        for(let i=0;i<walk.length;i++)if(walk[i]){
            const dx=i%a.width-x,dy=Math.floor(i/a.width)-y;
            const distance=dx*dx+dy*dy;
            if(distance<best || distance===best&&dy>0){best=distance;nearest=i;}
        }
        return nearest<0?point:{area,x:nearest%a.width,y:Math.floor(nearest/a.width)};
    }
    const refuge=j.refuge&&landing(j.refuge,true);
    const atOldBed=refuge!==j.refuge && j.lastResult?.won===false && j.refuge && j.position.area===j.refuge.area
        && j.position.x===j.refuge.x && j.position.y===j.refuge.y;
    const position=atOldBed?refuge:landing(onNewRoad(j.position));
    const parked=j.lobbyReturn,road=parked&&landing(onNewRoad(parked.position));
    if(!moved.length && position===j.position && refuge===j.refuge && road===parked?.position)return progress;
    return {...progress,journey:{...j,position,refuge,...(moved.length?{roadCut:[...(j.roadCut??[]),...moved]}:{}),...(parked&&road?{lobbyReturn:{...parked,position:road}}:{})}};
}

export async function readFirstPactProgress(playerName: string, now = Date.now()): Promise<FirstPactProgress> {
    const stored = await kv.get<unknown>(firstPactStateKey(playerName));
    return normalizeFirstPactProgress(stored, now);
}

export function visitGrove(j:JourneyProgress, now:number): JourneyProgress {
    const day=groveDay(now);
    const visitor=j.groveVisitor?.day===day ? j.groveVisitor : {day,template:rollGroveVisitor(randomInt)};
    return {...j,groveVisitor:visitor,wildVisit:{enteredAt:now,slots:visitor.token?{0:visitor.token}:{}}};
}

/** Keep the animals and their spent slots when a traveler leaves and returns today. */
export function arriveInWildArea(previous:JourneyProgress|undefined, next:JourneyProgress, now:number):JourneyProgress {
    const day=groveDay(now);
    const areas={...(previous?.meadowDay?.day===day ? previous.meadowDay.areas : {})};
    const prior=previous?.wildVisit;
    let stayed=false;
    if(previous && roadMeadows(previous.position.area).length){
        const oldArea=previous.position.area;
        const sameDay=previous.meadowDay ? previous.meadowDay.day===day : !prior?.enteredAt || groveDay(prior.enteredAt)===day;
        if(sameDay){
            // Older saves displayed a fixed habitat pair when no species IDs were stored.
            // Materialize exactly what was on screen, including any claimed slot.
            stayed=oldArea===next.position.area;
            areas[meadowKey(oldArea,prior?.night)]={
                ...prior,enteredAt:prior?.enteredAt??0,slots:prior?.slots??{},rareSlots:prior?.rareSlots??[],
                templates:prior?.templates??Array.from({length:WILD_SLOTS},(_,slot)=>meadowSlot(oldArea,slot,prior?.rareSlots)!.template),
            };
        }
    }
    const area=next.position.area;
    let great=previous?.meadowDay?.day===day ? previous.meadowDay.great : undefined;
    const today=()=>({day,areas,...(great&&{great})});
    if(area===GROVE_AREA)return visitGrove({...next,meadowDay:today()},now);
    const sky=journeySky(journeyArea(area)?.district??0,now);
    // Outside a feeding ground the visit still notes the hour, so the field guide reads the right tracks.
    if(!roadMeadows(area).length)return {...next,meadowDay:today(),wildVisit:{enteredAt:now,slots:{},...(sky.night&&{night:true})}};
    // Nobody's animals change around them at dusk. The night set is out the next time the traveler arrives.
    const night=stayed ? !!prior?.night : sky.night;
    const key=meadowKey(area,night);
    if(!areas[key]){
        if(isRestingPlace(area))great??=rollGreatVisitor(randomInt);
        const roll=rollMeadowVisit(area,randomInt,{...sky,night},great,!!next.finalists?.length);
        if(/^(legendary|mythic)-/.test(roll.templates[WILD_SLOTS-1]))great='met';
        areas[key]={enteredAt:now,slots:{},...roll,...(night&&{night})};
    }
    const wildVisit={...areas[key],enteredAt:stayed ? areas[key].enteredAt : now};
    areas[key]=wildVisit;
    return {...next,meadowDay:today(),wildVisit};
}

export async function updateFirstPactProgress(
    playerName: string,
    update: (current: FirstPactProgress) => FirstPactProgress | Promise<FirstPactProgress>,
    now = Date.now(),
): Promise<FirstPactProgress> {
    const key = firstPactStateKey(playerName);
    return withKvLock(key, async () => {
        // A delayed request can outlive the lock lease. Rebase a rejected CAS
        // on the latest progress so checkpoints and other mutations preserve
        // a Standing Court reward/proof committed by the next lock holder.
        // Retry only a definite rejection: a thrown write may have committed,
        // so leave recovery to the operation's normal idempotent retry path.
        for (let attempt = 0; attempt < 5; attempt++) {
            const stored = await kv.get<unknown>(key);
            const current = stored == null
                ? createFirstPactProgress(now)
                : normalizeFirstPactProgress(stored, now);
            const next = normalizeFirstPactProgress(await update(current), now);
            if(next.journey && next.journey.position.area !== current.journey?.position.area) {
                next.journey=arriveInWildArea(current.journey,next.journey,now);
            }
            if (await kv.compareSet(key, stored, next, { ex: FIRST_PACT_STATE_TTL_SECONDS })) {
                return next;
            }
        }
        throw new Error('first-pact-progress-conflict');
    }, { failClosed: true });
}

/** The court campaign's story actions. The Six Shrines replaced it; these are
 *  refused for every account, with or without a journey. */
export const FIRST_PACT_COURT_CAMPAIGN_ACTIONS: ReadonlySet<string> = new Set([
    "enter", "accept-stable-quest", "advance-main", "enter-finding", "visit-aftermath",
]);
export const FIRST_PACT_COURT_CAMPAIGN_CLOSED = "The Court campaign has closed. The First Pact now runs through the Six Shrines.";

/** Check inside the progress lock so a delayed old tab cannot change frozen grant evidence. */
function updateChronicle(playerName: string, update: (current: FirstPactProgress) => FirstPactProgress, now: number) {
    return updateFirstPactProgress(playerName, current => {
        if (current.journey) throw new JourneyError("This Chronicle has closed. Return to the Tower to resume the Six Shrines.");
        return update(current);
    }, now);
}

export function enterFirstPact(playerName: string, now = Date.now()): Promise<FirstPactProgress> {
    return updateChronicle(playerName, (current) => ({
        ...current,
        lastVisitedAt: now,
        mainStep: current.mainStep === "cross-the-threshold" ? "meet-scribe-vey" : current.mainStep,
        flags: [...new Set([...current.flags, "crossed-celestial-threshold"])],
    }), now);
}

export async function advanceFirstPactMain(
    playerName: string,
    beat: FirstPactMainBeat,
    pets: readonly { id?: unknown; name?: unknown; nickname?: unknown }[] = [],
    now = Date.now(),
): Promise<{ progress: FirstPactProgress; advanced: boolean }> {
    let advanced = false;
    const progress = await updateChronicle(playerName, (current) => {
        const result = advanceFirstPactMainBeat(current, beat, now);
        advanced = result.advanced;
        return result.advanced && beat.startsWith("forge-first-pact-")
            ? recordFirstPactCompanionNames(result.progress, pets)
            : result.progress;
    }, now);
    return { progress, advanced };
}

export async function acceptFirstPactStableQuest(
    playerName: string,
    now = Date.now(),
): Promise<{ progress: FirstPactProgress; accepted: boolean }> {
    let accepted = false;
    const progress = await updateChronicle(playerName, (current) => {
        const next = acceptStableQuest(current, now);
        accepted = next !== current;
        return next;
    }, now);
    return { progress, accepted };
}

/**
 * Spend Court Standing to enter one answered writ's finding into the record.
 *
 * No route reaches this any more: "enter-finding" is one of the closed
 * FIRST_PACT_COURT_CAMPAIGN_ACTIONS, which the endpoint refuses with 410. It is
 * kept for the rules tests that still exercise the court's ledger.
 *
 * The browser sends a writ id and nothing else. Price, the reserve that keeps
 * the Balancing gate reachable, and whether that writ was ever answered are all
 * re-derived here from the STORED progress, so a client that lies about its
 * standing buys nothing.
 */
export async function enterFirstPactFindingForPlayer(
    playerName: string,
    writId: string,
    now = Date.now(),
): Promise<{ progress: FirstPactProgress; entered: boolean }> {
    let entered = false;
    const progress = await updateChronicle(playerName, (current) => {
        const next = enterFirstPactFinding(current, writId, now).progress;
        entered = next !== current;
        return next;
    }, now);
    return { progress, entered };
}

/**
 * Settle one sitting of the Standing Court rerun.
 *
 * The only First Pact settlement where a LOSS writes: it ends the run. Passing
 * the outcome straight through is the point, not an oversight.
 */
export async function settleFirstPactStandingCourtBattle(
    playerName: string,
    roundId: string,
    outcome: 'win' | 'loss',
    proofId: string,
    now = Date.now(),
): Promise<{ progress: FirstPactProgress; advanced: boolean }> {
    const key = firstPactStateKey(playerName);
    return withKvLock(key, async () => {
        const stored = await kv.get<unknown>(key);
        const current = normalizeFirstPactProgress(stored, now);
        const safeProof = String(proofId).slice(0, 96);
        if (safeProof && await kv.get(standingCourtReceiptKey(playerName, safeProof))) {
            return { progress: current, advanced: false };
        }
        const settled = settleFirstPactStandingCourtRound(current, roundId, outcome, proofId, now);
        if (!settled.advanced) return settled;

        // The progress write contains the new proof and its reward together.
        // Before its short history drops an ALREADY applied proof, preserve
        // that proof permanently. A failed archive leaves it in the progress
        // record, so retries cannot either repay it or lose an unpaid reward.
        // This also works when the progress write commits but its reply is lost.
        const next = normalizeFirstPactProgress(settled.progress, now);
        for (const oldProof of current.standingCourt.battleProofs) {
            if (!next.standingCourt.battleProofs.includes(oldProof)) {
                await kv.set(standingCourtReceiptKey(playerName, oldProof), { applied: true });
            }
        }
        if (!await kv.compareSet(key, stored, next, { ex: FIRST_PACT_STATE_TTL_SECONDS })) {
            throw new Error('first-pact-standing-settlement-conflict');
        }
        return { progress: next, advanced: true };
    }, { failClosed: true });
}

export async function checkpointFirstPact(
    playerName: string,
    position: FirstPactWorldPosition,
    now = Date.now(),
): Promise<{ progress: FirstPactProgress; checkpointed: boolean }> {
    let checkpointed = false;
    const progress = await updateChronicle(playerName, (current) => {
        checkpointed = current.mainStep !== "cross-the-threshold";
        if (!checkpointed) return current;
        return {
            ...current,
            lastVisitedAt: now,
            lastPosition: position,
        };
    }, now);
    return { progress, checkpointed };
}

export async function settleFirstPactTournamentBattle(
    playerName: string,
    encounterId: FirstPactTournamentEncounterId,
    outcome: "win" | "loss",
    proofId: string,
    now = Date.now(),
): Promise<{ progress: FirstPactProgress; advanced: boolean }> {
    let advanced = false;
    const progress = await updateFirstPactProgress(playerName, (current) => {
        const settled = settleFirstPactTournamentEncounter(current, encounterId, outcome, proofId, now);
        advanced = settled.advanced;
        return settled.progress;
    }, now);
    return { progress, advanced };
}

export async function settleFirstPactWritBattle(
    playerName: string,
    writId: string,
    outcome: "win" | "loss",
    proofId: string,
    now = Date.now(),
): Promise<{ progress: FirstPactProgress; advanced: boolean }> {
    let advanced = false;
    const progress = await updateFirstPactProgress(playerName, (current) => {
        const settled = settleFirstPactWritEncounter(current, writId, outcome, proofId, now);
        advanced = settled.advanced;
        return settled.progress;
    }, now);
    return { progress, advanced };
}

/** Court Replays: a replayed story battle. Writes only the replay record. */
export async function settleFirstPactReplayBattle(
    playerName: string,
    encounterId: string,
    settings: FirstPactReplaySettings,
    outcome: "win" | "loss",
    proofId: string,
    now = Date.now(),
): Promise<{ progress: FirstPactProgress; advanced: boolean }> {
    let advanced = false;
    const progress = await updateFirstPactProgress(playerName, (current) => {
        const settled = settleFirstPactReplay(current, encounterId, settings, outcome, proofId, now);
        advanced = settled.advanced;
        return settled.progress;
    }, now);
    return { progress, advanced };
}

/** Begin (or restart) an Unbroken attempt at the Balancing. */
export function startFirstPactUnbrokenForPlayer(playerName: string, hard: boolean, now = Date.now()): Promise<FirstPactProgress> {
    return updateFirstPactProgress(playerName, (current) => startFirstPactUnbroken(current, hard, now), now);
}

/** Walk away from an Unbroken attempt; the furthest round reached is kept. */
export function abandonFirstPactUnbrokenForPlayer(playerName: string, now = Date.now()): Promise<FirstPactProgress> {
    return updateFirstPactProgress(playerName, (current) => {
        const run = current.replays.run;
        if (!run) return current;
        return { ...current, lastVisitedAt: now, replays: { ...current.replays, run: null, unbrokenBest: Math.max(current.replays.unbrokenBest, run.round) } };
    }, now);
}

export async function settleFirstPactMainBattle(
    playerName: string,
    encounterId: FirstPactMainEncounterId,
    outcome: "win" | "loss",
    proofId: string,
    companionIds: readonly string[] = [],
    now = Date.now(),
): Promise<{ progress: FirstPactProgress; advanced: boolean }> {
    let advanced = false;
    const progress = await updateFirstPactProgress(playerName, (current) => {
        const settled = settleFirstPactMainEncounter(current, encounterId, outcome, proofId, now);
        advanced = settled.advanced;
        return settled.advanced && encounterId === "lattice-guardian"
            ? recordFirstPactLatticeCompanions(settled.progress, companionIds)
            : settled.progress;
    }, now);
    return { progress, advanced };
}
