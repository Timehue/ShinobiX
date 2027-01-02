import {expect,type Page} from '@playwright/test';
import {createShowdownSession,resolveShowdownRound,sendShowdownReserve,showdownNeedsReserve,showdownStateView} from '../../../api/_pet-showdown/engine';
import type {createOwnedPet} from '../../../api/pet/_owned-pet';
import {createJourneyShowdown,journeyCompanionRecords,journeyOrderPlan} from '../../../api/first-pact/_journey-battle';
import {journeyOptions,journeyTeam} from '../../../api/first-pact/_journey-party';
import {createFirstPactProgress,type FirstPactProgress} from '../../../shared/first-pact-contract';
import {wildJourneyExperience} from '../../../shared/first-pact-experience';
import {JOURNEY_LOANS,journeyEncounter,journeyHasSeal,newJourney,recordJourneyResult,type JourneyChoice,type JourneyProgress} from '../../../shared/first-pact-journey';
import {entersWalkingExit,journeyArea,journeyDistance,journeyEncounterTiles,journeyWalkMask,siteAvailable,siteLockText,walkingExitTile,type JourneySite,type Tile} from '../../../shared/first-pact-journey-world';
import {canApproachWild,meadowSlot} from '../../../shared/first-pact-meadows';
import {applyFrontierTouch,openFrontierWay} from '../../../shared/first-pact-requests';
import type {ShowdownCommand,ShowdownStateView} from '../../../shared/pet-showdown-contract';
import {WILD_BINDING_SEALS} from '../../../shared/wild-binding';
import {fieldInteraction,walkToSite} from '../../src/screens/first-pact/journey-directions';
import {installUiAuditRuntime,uiAuditSave} from './ui-audit-runtime';

type Pets=Parameters<typeof createShowdownSession>[0]['playerPets'];
type Owned=ReturnType<typeof createOwnedPet>;
type Post=Record<string,unknown>&{action:string};

/** The answer to `journey-storage` when nobody is resting in the Sanctuary. */
export const EMPTY_SANCTUARY={stored:[],total:0,nextCursor:null};
export const BORROWED_PARTY=JOURNEY_LOANS.map(id=>'loan:'+id);

/** The roads are drawn again from time to time, so a spec names a site and looks up where it stands. */
export function areaSite(area:string,id:string):JourneySite{
    const site=journeyArea(area)?.sites.find(s=>s.id===id);
    if(!site)throw Error('No '+id+' in '+area);
    return site;
}
/** Where a tap would bring the traveler for this site. */
export function siteSpot(area:string,id:string){
    const site=areaSite(area,id),[x,y]=site.approach??site.tile;
    return {area,x,y};
}
/** A place to stand where Interact answers for this site and no trainer is watching. */
export function standBy(j:JourneyProgress,area:string,id:string){
    const place=journeyArea(area)!,site=areaSite(area,id),mask=journeyWalkMask(place,journeyHasSeal(j,place.district));
    const [sx,sy]=site.approach??site.tile;
    const around:Tile[]=[[sx,sy],[sx,sy+1],[sx-1,sy],[sx+1,sy],[sx,sy-1]];
    const spot=around.find(([x,y])=>x>=0&&y>=0&&x<place.width&&y<place.height&&mask[y*place.width+x]
        &&fieldInteraction(place,{...j,position:{area,x,y}},[x,y])?.id===id);
    if(!spot)throw Error('Nowhere to stand by '+id+' in '+area);
    return {area,x:spot[0],y:spot[1]};
}
/** The lane a trainer watches, nearest tile first, without the tile the trainer stands on. */
export function watchedLane(j:JourneyProgress,area:string,id:string):Tile[]{
    return journeyEncounterTiles(journeyArea(area)!,{...j,position:{...j.position,area}},areaSite(area,id)).slice(1);
}
/** A step from open ground into a watched lane. */
export function stepIntoLane(j:JourneyProgress,area:string,id:string){
    const place=journeyArea(area)!,mask=journeyWalkMask(place,journeyHasSeal(j,place.district));
    const ways={up:[0,-1],down:[0,1],left:[-1,0],right:[1,0]} as const;
    const watched=new Set(place.sites.flatMap(s=>journeyEncounterTiles(place,j,s)).map(String));
    for(const [x,y] of watchedLane(j,area,id).reverse())for(const [direction,[dx,dy]] of Object.entries(ways)){
        const from:Tile=[x-dx,y-dy];
        if(from[0]<0||from[1]<0||from[0]>=place.width||from[1]>=place.height)continue;
        if(!mask[from[1]*place.width+from[0]]||watched.has(String(from)))continue;
        return {direction:direction as keyof typeof ways,from:{area,x:from[0],y:from[1]},lands:{area,x,y}};
    }
    throw Error('No way into the lane of '+id);
}

/** The first tile that suits a test, going by the walking map. `open` is true for ground nobody watches. */
export function findGround(j:JourneyProgress,area:string,suits:(x:number,y:number,open:(x:number,y:number)=>boolean)=>boolean){
    const place=journeyArea(area)!,mask=journeyWalkMask(place,journeyHasSeal(j,place.district));
    const watched=new Set(place.sites.flatMap(s=>journeyEncounterTiles(place,j,s)).map(String));
    const doors=new Set(place.sites.filter(s=>s.kind==='door').map(s=>String(s.tile)));
    const open=(x:number,y:number)=>x>=0&&y>=0&&x<place.width&&y<place.height&&!!mask[y*place.width+x]
        &&!watched.has(String([x,y]))&&!doors.has(String([x,y]));
    for(let y=0;y<place.height;y++)for(let x=0;x<place.width;x++)if(open(x,y)&&suits(x,y,open))return {area,x,y};
    throw Error('No ground in '+area+' suits this test');
}
/** A few steps short of a feeding ground, with room to turn right and then down. */
export function nearGrass(j:JourneyProgress,area:string,slot=0){
    const animal=meadowSlot(area,slot)!,[hx,hy]=animal.home;
    return findGround(j,area,(x,y,open)=>Math.abs(x-hx)<=4&&Math.abs(y-hy)<=4&&!canApproachWild(animal,x,y)
        &&open(x+1,y)&&open(x,y+1)&&open(x+1,y+1));
}
/** One step short of a site: the site answers Interact only after the step. */
export function stepTowards(j:JourneyProgress,area:string,id:string){
    const place=journeyArea(area)!;
    const answers=(x:number,y:number)=>fieldInteraction(place,{...j,position:{area,x,y}},[x,y])?.id===id;
    const ways=[['Up',0,-1],['Down',0,1],['Left',-1,0],['Right',1,0]] as const;
    let way:typeof ways[number]=ways[0];
    const from=findGround(j,area,(x,y,open)=>ways.some(each=>{
        const [,dx,dy]=each;
        if(answers(x,y)||!open(x+dx,y+dy)||!answers(x+dx,y+dy))return false;
        way=each;return true;
    }));
    return {from,direction:way[0],lands:{area,x:from.x+way[1],y:from.y+way[2]}};
}

/** One step from walking out through a door, a gate or the end of a road. */
export function stepOut(j:JourneyProgress,area:string,id:string){
    const place=journeyArea(area)!,site=areaSite(area,id),sill=walkingExitTile(place,site);
    if(!sill)throw Error(id+' in '+area+' is not crossed on foot');
    const [sx,sy]=sill;
    for(const [direction,dx,dy] of [['Up',0,-1],['Down',0,1],['Left',-1,0],['Right',1,0]] as const){
        const x=sx-dx,y=sy-dy;
        if(!entersWalkingExit(place,site,[x,y],sill))continue;
        try{
            const from=findGround(j,area,(fx,fy)=>fx===x&&fy===y);
            return {from,direction};
        }catch{/* That side is a wall or a watched tile. */}
    }
    throw Error('No open step out through '+id+' in '+area);
}
/** Open ground a short walk from a site, close enough to see it on a phone. */
export function shortWalkFrom(j:JourneyProgress,area:string,id:string){
    const place=journeyArea(area)!,site=areaSite(area,id);
    return findGround(j,area,(x,y)=>{
        if(journeyDistance([x,y],site.approach??site.tile)>5)return false;
        const {length}=walkToSite(place,{...j,position:{area,x,y}},[x,y],site).steps;
        return length>=3&&length<=5;
    });
}

/** One standard controller. `press` holds a button for a single frame. */
export async function installPad(page:Page){
    await page.addInitScript(()=>{
        let pressed:number|undefined;
        window.addEventListener('journey-test-button',event=>{pressed=(event as CustomEvent<number>).detail;});
        Object.defineProperty(navigator,'getGamepads',{configurable:true,value:()=>{
            const buttons=Array.from({length:16},(_,i)=>({pressed:i===pressed}));
            pressed=undefined;
            return [{id:'Field pad',index:0,mapping:'standard',connected:true,axes:[0,0],buttons}];
        }});
    });
    return (button:number)=>page.evaluate(index=>new Promise<void>(resolve=>{
        window.dispatchEvent(new CustomEvent('journey-test-button',{detail:index}));
        requestAnimationFrame(()=>requestAnimationFrame(()=>resolve()));
    }),button);
}

export type JourneyServer={
    journey:JourneyProgress;
    progress:FirstPactProgress;
    /** What the server would answer now, with anything extra it has to say. */
    reply(extra?:Record<string,unknown>):Record<string,unknown>;
    /** Everything the screen asked for, oldest first. */
    requests:Post[];
    /** The open wild encounter, if there is one. */
    binding:{pet:unknown;token:string}|null;
    runtime:Awaited<ReturnType<typeof installUiAuditRuntime>>;
    /** What the screen asked for apart from reads and presence. */
    acts():string[];
};
type Answer={status?:number;json:unknown}|void;

/** The road with a small server behind it. Doors, walking, requests and cleared ways follow the shared rules.
 * `answer` sees each request first. What it returns is sent as it is, and nothing changes. */
export async function openJourney(page:Page,options:{
    journey?:Partial<JourneyProgress>;
    character?:Record<string,unknown>;
    choices?:(j:JourneyProgress)=>JourneyChoice[];
    binding?:JourneyServer['binding'];
    answer?:(body:Post,server:JourneyServer)=>Answer|Promise<Answer>;
    /** Set up routes or storage before the page loads. */
    before?:(server:JourneyServer)=>Promise<void>|void;
}={}){
    const save=uiAuditSave();
    save.character={...save.character,level:50,...options.character};
    const runtime=await installUiAuditRuntime(page,save);
    await page.addInitScript(()=>localStorage.setItem('lastScreen.v1','firstPact'));
    const progress=createFirstPactProgress(),party=options.journey?.party??BORROWED_PARTY;
    progress.journey={...newJourney(),scene:null,scenes:['wake','doorstep'],party,
        members:party.map(key=>({key,level:10})),...options.journey};
    const requests:Post[]=[];
    const server:JourneyServer={runtime,requests,progress,binding:options.binding??null,
        get journey(){return progress.journey!;},set journey(next){progress.journey=next;},
        reply:extra=>({ok:true,progress,binding:server.binding,
            journeyChoices:options.choices?.(server.journey)??journeyOptions(runtime.serverSave().character??{},server.journey),...extra}),
        acts:()=>requests.map(r=>r.action).filter(action=>!['journey-state','journey-enter','journey-heartbeat','journey-leave','journey-storage'].includes(action))};
    const elements=()=>journeyTeam(server.journey,server.journey.party,runtime.serverSave().character??{}).map(p=>String(p.element));
    const refuse=(error:string)=>({status:409,json:{error}});
    function act(body:Post):Answer{
        const j=server.journey,area=journeyArea(j.position.area)!,site=area.sites.find(s=>s.id===body.site);
        if(body.action==='journey-storage')return {json:EMPTY_SANCTUARY};
        if(body.action==='journey-companions')return {json:{companions:journeyCompanionRecords(j,runtime.serverSave().character??{})}};
        if(['journey-state','journey-enter','journey-heartbeat','journey-leave'].includes(body.action))return;
        if(body.revision!==j.revision)return refuse('Your journey was updated. Restoring your latest position.');
        let next=j;
        if(body.action==='journey-walk'){
            let at:Tile=[j.position.x,j.position.y];
            const mask=journeyWalkMask(area,journeyHasSeal(j,area.district));
            for(const tile of body.tiles as Tile[]){
                if(journeyDistance(at,tile)!==1||!mask[tile[1]*area.width+tile[0]])return refuse('The path is blocked here.');
                at=tile;
            }
            next={...j,position:{area:area.id,x:at[0],y:at[1]}};
        }else if(body.action==='journey-frontier-open'&&site){
            const opened=openFrontierWay(j,site,elements());
            if(typeof opened==='string')return refuse(opened);
            next=opened;
        }else if(body.action==='journey-interact'&&site){
            if(!siteAvailable(site,j))return refuse(siteLockText(site,j));
            next=body.rest&&site.kind==='refuge'?j:applyFrontierTouch(j,area.id,site,elements());
            if(next===j&&site.kind==='door'&&site.target)next={...j,position:{...site.target}};
            else if(next===j&&site.kind==='refuge')next={...j,refuge:{area:area.id,x:site.tile[0],y:site.tile[1]}};
        }else if(body.action==='journey-refuge')next={...j,position:{...j.refuge}};
        else if(body.action==='journey-party')next={...j,party:body.party as string[]};
        else if(body.action==='journey-ack-result')next={...j,lastResult:null};
        if(next!==j)server.journey={...next,revision:j.revision+1};
    }
    await page.route('**/api/first-pact/state',async route=>{
        const body=route.request().postDataJSON() as Post;
        requests.push(body);
        const sent=await options.answer?.(body,server)??act(body);
        if(sent)return route.fulfill({status:sent.status??200,json:sent.json});
        return route.fulfill({json:server.reply()});
    });
    await options.before?.(server);
    await page.goto('/',{waitUntil:'domcontentloaded'});
    return server;
}
export const fieldCanvas=(page:Page)=>page.locator('.journey-field > canvas');
export const waitForRoad=(page:Page)=>expect(fieldCanvas(page)).toBeVisible({timeout:30_000});

type TrainerSession=ReturnType<typeof createJourneyShowdown>;
/** The other side's plainest order: its first move, at whoever is standing. */
export function strike(session:Pick<TrainerSession,'player'|'enemy'>):ShowdownCommand[]{
    const target=session.player.find(pet=>!pet.benched&&!pet.ko);
    return target?session.enemy.filter(pet=>!pet.benched&&!pet.ko)
        .map(pet=>({kind:'move',petId:pet.id,moveIndex:0,targetId:target.id})):[];
}
/** Trainer fights answered by the real battle engine. The result is recorded by the shared rules. */
export async function routeTrainerFight(page:Page,server:JourneyServer,options:{
    /** Weaken someone before the first order. */
    prepare?:(session:TrainerSession)=>void;
    /** The other side's orders. They wait when this is left out. */
    enemyOrders?:(session:TrainerSession)=>ShowdownCommand[];
    /** Refuse, hold or replace an answer. Nothing changes in the fight. */
    answer?:(body:Post)=>Answer|Promise<Answer>;
}={}){
    const requests:Post[]=[];
    let session:TrainerSession|undefined;
    const settle=(won:boolean)=>{server.journey=recordJourneyResult(server.journey,session!.sessionId,won,undefined,session!.participationIds);};
    await page.route('**/api/pet/showdown',async route=>{
        const body=route.request().postDataJSON() as Post;
        requests.push(body);
        const sent=await options.answer?.(body);
        if(sent)return route.fulfill({status:sent.status??200,json:sent.json});
        let events:unknown[]=[];
        if(body.action==='first-pact'){
            const j=server.journey,party=body.petIds as string[],encounter=journeyEncounter(String(body.encounterId))!;
            if(body.revision!==j.revision)return route.fulfill({status:409,json:{error:'Your journey was updated. Restoring your latest position.'}});
            session=createJourneyShowdown(encounter,journeyTeam({...j,party},party,server.runtime.serverSave().character??{}),
                'AuditNinja','road-'+encounter.id+'-'+requests.length,103);
            options.prepare?.(session);
            server.journey={...j,revision:j.revision+1,fight:{encounter:encounter.id,sessionId:session.sessionId,party}};
        }else if(!session)return route.fulfill({status:404,json:{error:'No battle is open.'}});
        else if(body.action==='turn'&&!session.finished){
            events=resolveShowdownRound(session,body.commands as ShowdownCommand[],options.enemyOrders?.(session)??[]);
            if(session.finished)settle(session.outcome==='win');
        }else if(body.action==='forfeit'){
            settle(false);
            return route.fulfill({json:{ok:true,firstPact:{progress:server.progress}}});
        }
        return route.fulfill({json:{ok:true,events,state:{...showdownStateView(session),
            journeyEncounterId:session.journeyEncounterId,journeyTell:journeyOrderPlan(session)?.tell}}});
    });
    return {requests,starts:()=>requests.filter(r=>r.action==='first-pact')};
}

/** A wild fight answered by the real battle engine. */
export async function routeWildFight(page:Page,options:{
    playerName:string;
    /** Battle pets by their plain ids. The first one leads. */
    team:(Pets[number]|Owned)[];
    enemy:Pets[number]|Owned;
    area:string;
    token?:string;
    tutorial?:boolean;
    /** Weaken someone or move the clock before the first order. */
    prepare?:(session:ReturnType<typeof createShowdownSession>)=>void;
    /** The wild pet's own orders. It waits when this is left out. */
    enemyOrders?:(session:ReturnType<typeof createShowdownSession>)=>ShowdownCommand[];
    seals?:()=>Partial<Record<string,number>>;
    /** Refuse or replace an answer. Nothing changes in the fight. */
    answer?:(body:Post)=>Answer;
    training?:(session:ReturnType<typeof createShowdownSession>)=>unknown;
    /** What the thrown seal did. */
    capture?:(body:Post)=>Record<string,unknown>;
    /** The save a throw leaves behind. The real reply always carries it, and the screen waits for it. */
    save?:(body:Post)=>{character:unknown;_saveVersion:number};
}){
    const session=createShowdownSession({sessionId:options.token??'field-wild',playerName:options.playerName,format:'1v1',tier:'warrior',
        seed:124,playerPets:options.team as Pets,enemyPets:[options.enemy] as Pets,enemyTeamName:String(options.enemy.name),rewardEligible:false,
        rulesetVersion:'progression-v3',partnerRules:true,journeyPartySize:6,playerChoosesReserve:true,animalSlipsAway:true});
    options.prepare?.(session);
    const requests:Post[]=[];
    const view=():{state:ShowdownStateView;wild:Record<string,unknown>}=>{
        const [enemy]=session.enemy,counts=options.seals?.()??{};
        const winPreviews=Object.fromEntries(session.player.flatMap(pet=>{
            const gain=wildJourneyExperience({key:pet.id,level:pet.level},Math.min(99,pet.level+3),enemy.level,false);
            return gain?[[pet.id,gain]]:[];
        }));
        return {state:{...showdownStateView(session),journeyWildPlace:{area:options.area,habitat:'meadow'}},
            wild:{name:enemy.name,rarity:enemy.rarity,hpPercent:Math.ceil(100*enemy.hp/enemy.maxHp),resolvePercent:100,tutorial:!!options.tutorial,
                winPreviews,training:session.finished?options.training?.(session):undefined,
                seals:WILD_BINDING_SEALS.map(seal=>{
                    const count=counts[seal.id]??0;
                    return {...seal,count,chance:20,available:count>0&&!session.finished,opportunity:count?'Difficult':'No seal owned'};
                })}};
    };
    await page.route('**/api/pet/wild-binding',route=>{
        const body=route.request().postDataJSON() as Post;
        requests.push(body);
        const sent=options.answer?.(body);
        if(sent)return route.fulfill({status:sent.status??200,json:sent.json});
        let events:unknown[]=[];
        if(body.action==='start'&&session.round===0){
            // The companion marked for this trail takes the first place.
            const lead=session.player.find(pet=>pet.id===body.petId),first=session.player.find(pet=>!pet.benched);
            if(lead?.benched&&first){first.benched=true;lead.benched=false;}
        }
        if(body.action==='turn'){
            const commands=body.commands as ShowdownCommand[];
            if(body.expectedRound!==session.round)return route.fulfill({status:409,json:{error:'That order was for an earlier round.'}});
            if(showdownNeedsReserve(session)){
                const [order]=commands;
                events=order?.kind==='switch'?sendShowdownReserve(session,order.benchPetId):[];
                if(!events.length)return route.fulfill({status:409,json:{error:'Choose who goes in next.'}});
            }else events=resolveShowdownRound(session,commands,options.enemyOrders?.(session)??[]);
        }
        // Running ends the fight on the server, and the screen leaves only once it has.
        if(body.action==='forfeit'&&!session.finished){session.finished=true;session.outcome='loss';}
        const thrown=body.action==='capture'&&options.capture?{capture:options.capture(body),...options.save?.(body)}:{};
        return route.fulfill({json:{ok:true,events,...view(),...thrown}});
    });
    return {session,requests,orders:()=>requests.filter(r=>r.action==='turn')};
}
