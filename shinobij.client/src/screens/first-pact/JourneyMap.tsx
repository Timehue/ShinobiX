import { worldStandingFigureUrl } from '../../../../shared/world-standing-figure';
import {journeyDisplayProfile} from './journey-display-profile';
import {clearJourneyPlates,drawJourneyPlate} from './journey-plates';
import {paintedRooms} from './journey-room-paint';
import { useCallback, useEffect, useLayoutEffect, useRef, useState, type ComponentPropsWithoutRef } from 'react';
import { journeyPath as pathTo, localWalkBarrier, walkingDirections as vectors } from '../../../../shared/first-pact-path';
import { JOURNEY_ROADS, journeyHasSeal, type JourneyProgress } from '../../../../shared/first-pact-journey';
import {drawFingerlings} from './journey-shores';
import { fieldScenery, journeyArea, journeyWalkMask, journeyDistance, journeySiteDistance, journeyWindowScene, visibleJourneySite, entersWalkingExit, waitingJourneyEncounter, walkingExitTile, siteAvailable, type JourneySite, type Tile } from '../../../../shared/first-pact-journey-world';
import { drawRiverGround, floodbellFlock, paintPet, floodbellLight } from './journey-floodbell';
import { landscape } from './journey-landscape';
import { drawFieldGround } from './journey-terrain';
import { drawLunchShed, drawQuarrySteps } from './journey-lunch-shed';
import { drawFerryLines, drawHarborChain } from './journey-quay-ground';
import { drawCellarHatch } from './journey-cave';
import { journeySitePlan } from '../../../../shared/first-pact-site-tiles';
import { drawMailGangway, fixtureFrames, isJourneyShore, passageSizes, shoreMargin, siteTerrain } from './journey-sites';
import { WICK_GUARDIAN_TEMPLATE, WICK_LAMPS, WICK_ROCK_LEDGES } from '../../../../shared/wick-hollow';
import { SectorModelFigure, type SectorModelHandle } from '../../components/SectorModelFigure';
import { isPlayerModel, starterModel, useSprintStyle } from '../../lib/player-model';
import { usePlayerGaits, useWorldModelArtBase } from '../../lib/sector-obstacles';
import { sharedAvatarFor } from '../../lib/shared-avatar';
import { journeyFigure, journeyStepMs, paintFacingNpc, pennFigure } from './journey-figures';
import { npcIdleUrl, npcStage, paintedNpcKind } from '../../lib/painted-npc';

import { journeyArt,wildlifeDirectory } from './journey-art';
import { HABITATS } from '../../../../shared/first-pact-wildlife';
import { foragingAnimal, wildPose } from './journey-wild-motion';
import { fieldApproach, fieldInteraction, walkToSite, type localAtlasMark } from './journey-directions';
import { doorTitle, fieldType, figureAt, paintNameplates, siteSubject, type FigureBounds, type JourneyCaption } from './journey-nameplates';
import { inside, minimapBounds, type Bounds, type Offset } from './journey-label-layout';
import { spriteInk } from './journey-sprite-ink';

const images=new Map<string,HTMLImageElement>();
const finishedErrandFrames: Record<number, number> = {1:14, 7:15, 12:13};
// Cell extents in tiles, including transparent space. A carried basket, a well and a door have different silhouettes.
const errandSizes=[2.9,2.3,1.02,2.95,1.42,3.05,2.15,2.75,1.25,1.6,2.75,2.55,2.85,2.85,2.3,2.75];
const animalSizes=[1.05,1.22,1.35,1.52,1.88,1.05];
// World scale and opaque extents of the paired observation frames, in road order.
const fieldNotes=[
    {size:1.48,width:.73,height:.96}, // tide gauge
    {size:1.72,width:.96,height:.79}, // lamps under the rock
    {size:1.92,width:.96,height:.84}, // village dispatches
    {size:2.22,width:.96,height:.73,rise:.84}, // set the boards into the south face of the cut
    {size:1.75,width:.96,height:.77}, // mooring bollard
    {size:1.78,width:.75,height:.96}, // scouts’ report stand
];
function loadArtwork(key:string){
    if(!images.has(key)){
        const img=new Image(); img.src=journeyArt[key]??key; images.set(key,img);
    }
    return images.get(key)!;
}
function artwork(key:string){
    const img=loadArtwork(key);
    return img.complete && img.naturalWidth ? img : null;
}
import {canApproachWild,meadowSlot,wildSheetName,wildSpeciesName,WILD_ARRIVAL_GRACE_MS} from '../../../../shared/first-pact-meadows';
import {GROVE_AREA} from '../../../../shared/first-pact-grove';
import {paintGroveVisitor} from './journey-grove';

type View={area:string;left:number;top:number;size:number;stepX:number};
type Facing='up'|'down'|'left'|'right';
const keyHoldMs=350;
type Stride=JourneyProgress['position'] & {from:Tile;start:number;duration:number;release?:()=>void};

function stridePhase(stride:Stride,now:number){
    const t=Math.min(1,Math.max(0,(now-stride.start)/stride.duration));
    return stride.duration>journeyStepMs?t*(.35+.65*t):t;
}

function finishStride(stride:Stride){
    return new Promise<void>(resolve=>{
        const finish=()=>{stride.release=undefined;resolve();};
        let timer=window.setTimeout(finish,Math.max(0,stride.start+stride.duration-performance.now()));
        if(stride.duration>journeyStepMs)stride.release=()=>{
            // Releasing an isolated tap finishes it at road speed. A held key
            // uses this first stride to accelerate while its repeat is arming.
            const now=performance.now(),phase=stridePhase(stride,now);
            stride.start=now-phase*journeyStepMs;stride.duration=journeyStepMs;
            stride.release=undefined;clearTimeout(timer);
            timer=window.setTimeout(finish,(1-phase)*journeyStepMs);
        };
    });
}
function noise(x:number,y:number){
    const n=Math.imul(x+587,374761393)^Math.imul(y+109,668265263);
    return (Math.imul(n^(n>>>13),1274126177)>>>0)/4294967296;
}
type JourneyPeer=import('../../../../shared/first-pact-travelers').RoadTraveler;
type Appearance=Pick<JourneyPeer,'name'|'playerModel'|'starterWorldModel'>;
function JourneyModel({actor,register,...props}:ComponentPropsWithoutRef<typeof SectorModelFigure>&{
    actor:string;register:(key:string,model:SectorModelHandle|null)=>void;
}){
    const attach=useCallback((model:SectorModelHandle|null)=>register(actor,model),[actor,register]);
    return <SectorModelFigure {...props} canvasFrames ref={attach}/>;
}
type Props={journey:JourneyProgress;mark?:ReturnType<typeof localAtlasMark>;speaker?:JourneySite;locked:boolean;self:Appearance & {avatarImage?:string};sharedImages:Record<string,string>;peers?:JourneyPeer[];
    onWild:(slot:number)=>void;onWalk:(tiles:Tile[])=>Promise<JourneyProgress|null>;onSite:(site:JourneySite,through?:boolean)=>void;onPeer:(peer:JourneyPeer)=>void};
export default function JourneyMap(props:Props){
    const canvas=useRef<HTMLCanvasElement>(null),live=useRef(props),view=useRef<View>({area:'',left:0,top:0,size:32,stepX:32});
    const modelBase=useWorldModelArtBase(),gaits=usePlayerGaits(),style=useSprintStyle();
    const models=useRef(new Map<string,SectorModelHandle>());
    const nearbyWild=useRef<number|undefined>(undefined);
    const selectedWild=useRef<number|undefined>(undefined);
    const [wildHint,setWildHint]=useState('');
    const [callout,setCallout]=useState('');
    const [focusSite,setFocusSite]=useState<JourneySite>();
    const registerModel=useCallback((key:string,figure:SectorModelHandle|null)=>{
        if(figure)models.current.set(key,figure);else models.current.delete(key);
    },[]);
    const paintedFigures=useRef<FigureBounds[]>([]);
    const controls=useRef<Bounds[]>([]);
    const minimap=useRef<Bounds|undefined>(undefined);
    // Measure only on layout changes. Reserve the buttons individually so the
    // corners of the directional pad remain available on small phones.
    useLayoutEffect(()=>{
        const field=canvas.current!;
        const parts=field.parentElement!.querySelectorAll<HTMLElement>(
            '.journey-pad button,.journey-talk,.journey-scale,.journey-key-hint,.journey-field-reply');
        const read=()=>{
            const origin=field.getBoundingClientRect();
            if(!origin.width||!origin.height)return;
            const sx=field.clientWidth/origin.width,sy=field.clientHeight/origin.height;
            controls.current=Array.from(parts,node=>node.getBoundingClientRect())
                .filter(r=>r.width&&r.height)
                .map(r=>({left:(r.left-origin.left)*sx,right:(r.right-origin.left)*sx,
                    top:(r.top-origin.top)*sy,bottom:(r.bottom-origin.top)*sy}));
        };
        read();
        const observer=new ResizeObserver(read);
        observer.observe(field);
        parts.forEach(node=>observer.observe(node));
        return ()=>observer.disconnect();
    },[callout]);
    function overControls(x:number,y:number){
        return (minimap.current && inside(minimap.current,x,y)) || controls.current.some(box=>inside(box,x,y));
    }
    const offsets=useRef(new Map<string,number>());
    useEffect(()=>{
        // A shared doorstep has one collision tile. Give people standing there
        // separate foot anchors so the last arrival doesn't cover the first.
        const groups=new Map<string,string[]>();
        function add(name:string,x:number,y:number){
            const tile=x+','+y,group=groups.get(tile);
            if(group)group.push(name);else groups.set(tile,[name]);
        }
        add(props.self.name,props.journey.position.x,props.journey.position.y);
        for(const peer of props.peers??[])add(peer.name,peer.x,peer.y);
        const next=new Map<string,number>();
        for(const group of groups.values())if(group.length>1)group.sort().forEach((name,i)=>
            next.set(name,(i/(group.length-1)-.5)*1.12));
        offsets.current=next;
    },[props.self.name,props.journey.position,props.peers]);
    const rendered=useRef({area:'',x:0,y:0});
    const footstep=useRef<Stride|null>(null);
    const selfLook=useRef<Tile|undefined>(undefined);
    // A tap on a door goes through it on arrival. Interact (E) beside one asks first.
    const tapped=useRef(false);
    const meeting=useRef<{site:JourneySite;at:Tile;start:number;steps:number} | null>(null);
    const faceHandler=useCallback((site:JourneySite|undefined,at:Tile,start:number)=>{
        if(!site?.watch){meeting.current=null;selfLook.current=undefined;return 0;}
        const [dx,dy]=site.watch;
        selfLook.current=[-dx,-dy];
        const steps=window.matchMedia('(prefers-reduced-motion: reduce)').matches?0:Math.max(0,journeyDistance(site.tile,at)-1);
        meeting.current={site,at,start,steps};
        return steps;
    },[]);
    const held=useRef<Facing|null>(null),walking=useRef(false),pending=useRef<Tile[]>([]),destination=useRef<JourneySite|null>(null);
    const pressedSteps=useRef<Facing[]>([]);
    const padPointer=useRef<number|null>(null);
    const mounted=useRef(false),repeatTimer=useRef(0);
    // The wild animal a tap is walking toward. Reaching its clearing opens the approach.
    const wildGoal=useRef<number|undefined>(undefined);
    const stopWalking=useCallback(()=>{
        clearTimeout(repeatTimer.current);
        held.current=null;pressedSteps.current=[];pending.current=[];destination.current=null;wildGoal.current=undefined;
    },[]);
    const [wide,setWide]=useState(()=>{try{return localStorage.getItem('firstPact.wideView')!=='off';}catch{return true;}});
    const wideView=useRef(wide);
    useEffect(()=>{wideView.current=wide;try{localStorage.setItem('firstPact.wideView',wide?'on':'off');}catch{/* Keep this session's view. */}},[wide]);
    // A sheet can close and expose the walking controls before passive effects run.
    useLayoutEffect(()=>{live.current=props;if(props.locked)stopWalking();},[props,stopWalking]);
    useLayoutEffect(()=>{mounted.current=true;return()=>{mounted.current=false;stopWalking();};},[stopWalking]);
    const step=useCallback(async()=>{
        if(walking.current||live.current.locked)return;
        walking.current=true;
        try{
            let j=live.current.journey,nextStart=performance.now(),first=true;
            while(mounted.current&&!live.current.locked){
                const area=journeyArea(j.position.area)!;
                let current:Tile=[j.position.x,j.position.y];
                const mask=journeyWalkMask(area,journeyHasSeal(j,area.district));
                const waiting=waitingJourneyEncounter(area,j,current);
                let exit:JourneySite|undefined;
                const batch:Tile[]=[];
                let acknowledgement:ReturnType<Props['onWalk']>|undefined;
                while(!waiting&&batch.length<4&&mounted.current&&!live.current.locked){
                    const tap=pressedSteps.current.shift(),direction=tap??held.current;
                    const delta=direction?vectors[direction]:null;
                    const next:Tile|undefined=delta?[current[0]+delta[0],current[1]+delta[1]]:pending.current.shift();
                    if(!next||journeyDistance(next,current)!==1)break;
                    const inside=next[0]>=0&&next[1]>=0&&next[0]<area.width&&next[1]<area.height;
                    exit=inside?area.sites.find(s=>entersWalkingExit(area,s,current,next)&&siteAvailable(s,j)):undefined;
                    if(!inside||!mask[next[1]*area.width+next[0]]){
                        if(delta)selfLook.current=delta;
                        if(!exit?.workSide)exit=undefined;
                        // Sliding a thumb around a corner can press into the wall first.
                        if(!exit&&tap&&pressedSteps.current.length)continue;
                        break;
                    }
                    const stride:Stride={area:area.id,x:next[0],y:next[1],from:current,
                        start:Math.max(nextStart,performance.now()-20),duration:first&&tap&&!held.current?keyHoldMs+16:journeyStepMs};
                    first=false;footstep.current=stride;
                    selfLook.current=[next[0]-current[0],next[1]-current[1]];
                    batch.push(next);current=next;
                    const threshold=exit||waitingJourneyEncounter(area,j,next);
                    const send=batch.length===4||threshold||(!held.current&&!pressedSteps.current.length&&!pending.current.length);
                    // Use the last stride to acknowledge the batch. An ordinary
                    // round trip then takes place while the feet are in motion.
                    if(send)acknowledgement=live.current.onWalk(batch);
                    await finishStride(stride);
                    nextStart=stride.start+stride.duration;
                    if(send)break;
                }
                if((!batch.length&&!exit&&!waiting)||!mounted.current)break;
                const updated:JourneyProgress|null=batch.length?await (acknowledgement??live.current.onWalk(batch)):j;
                if(!mounted.current)break;
                if(!updated||live.current.locked||live.current.journey.position.area!==area.id||
                    updated.position.area!==area.id||updated.position.x!==current[0]||updated.position.y!==current[1]){
                    stopWalking();break;
                }
                // A second key can arrive before React paints the acknowledged step.
                j=updated;live.current={...live.current,journey:j};footstep.current=null;
                const encounter=waiting??waitingJourneyEncounter(area,j,current);
                const arrival=encounter??(exit&&siteAvailable(exit,j)?exit:undefined);
                if(arrival){
                    stopWalking();
                    if(arrival.watch){
                        const previous=meeting.current;
                        if(previous?.site!==arrival || journeyDistance(previous.at,current)!==0){
                            const steps=faceHandler(arrival,current,performance.now());
                            setCallout(arrival.name+' spotted you!');
                            await new Promise(resolve=>setTimeout(resolve,650+steps*220));
                            if(!mounted.current)break;
                            setCallout('');
                        }
                        if(live.current.locked||live.current.journey.position.area!==area.id)break;
                        stopWalking();
                    }
                    live.current.onSite(arrival,arrival===exit);break;
                }
            }
            const arrived=destination.current;
            if(mounted.current&&!live.current.locked&&arrived&&journeyArea(j.position.area)?.sites.includes(arrived)&&
                visibleJourneySite(arrived,j)&&journeySiteDistance(arrived,[j.position.x,j.position.y])<=1)live.current.onSite(arrived,tapped.current);
            const wanted=wildGoal.current;
            const animal=wanted===undefined?undefined:meadowSlot(j.position.area,wanted,j.wildVisit?.rareSlots,j.wildVisit?.templates);
            if(mounted.current&&!live.current.locked&&animal&&!j.wildVisit?.slots?.[animal.slot]&&
                canApproachWild(animal,j.position.x,j.position.y))live.current.onWild(animal.slot);
        }finally{destination.current=null;wildGoal.current=undefined;footstep.current=null;walking.current=false;}
    },[faceHandler,stopWalking]);
    const approachPosition=useCallback(()=>{
        const saved=live.current.journey.position,stride=footstep.current;
        const p=stride?.area===saved.area?stride:saved;
        return [p.x,p.y] as Tile;
    },[]);
    const inspectNearbySite=useCallback((site:JourneySite,through=false)=>{
        if(live.current.locked)return;
        tapped.current=through;
        if(!walking.current){live.current.onSite(site,through);return;}
        // Stop at this stride. The confirmed landing decides whether the site opens.
        stopWalking();
        destination.current=site;footstep.current?.release?.();
    },[stopWalking]);
    const nearest=useCallback(()=>{
        const {journey:j,locked}=live.current;
        if(locked)return;
        const a=journeyArea(j.position.area)!,position=approachPosition();
        const site=fieldInteraction(a,j,position,selfLook.current);
        if(site)inspectNearbySite(site);
        else if(nearbyWild.current!==undefined && !walking.current)live.current.onWild(nearbyWild.current);
        else{
            // A label in view answers E: walk up to it the way a tap does, then open it on arrival.
            const ahead=fieldApproach(a,j,position);
            if(!ahead)return;
            const route=walkToSite(a,j,position,ahead).steps;
            if(!route.length)return;
            stopWalking();tapped.current=false;destination.current=ahead;pending.current=route;void step();
        }
    },[approachPosition,inspectNearbySite,step,stopWalking]);
    useLayoutEffect(()=>{
        const keys:Record<string,Facing>={ArrowDown:'down',s:'down',ArrowLeft:'left',a:'left',ArrowUp:'up',w:'up',ArrowRight:'right',d:'right'};
        let pressed='';
        function down(event:KeyboardEvent){
            if(callout||live.current.locked || event.altKey||event.ctrlKey||event.metaKey||/^(INPUT|SELECT|TEXTAREA)$/.test((event.target as HTMLElement)?.tagName))return;
            const dir=keys[event.key];
            if(dir){
                event.preventDefault();
                if(event.repeat || pressed===event.key)return;
                footstep.current?.release?.();
                pressed=event.key;clearTimeout(repeatTimer.current);held.current=null;
                pending.current=[];destination.current=null;wildGoal.current=undefined;pressedSteps.current.push(dir);void step();
                // Keep a deliberate tap to one stride even when a frame runs late.
                repeatTimer.current=window.setTimeout(()=>{if(!live.current.locked){held.current=dir;void step();}},keyHoldMs);
            }
            else if(event.key.toLowerCase()==='e'&&!event.repeat){event.preventDefault();nearest();}
        }
        function up(event:KeyboardEvent){if(event.key===pressed){clearTimeout(repeatTimer.current);pressed='';held.current=null;footstep.current?.release?.();}}
        function stop(){pressed='';stopWalking();footstep.current?.release?.();}
        window.addEventListener('keydown',down);window.addEventListener('keyup',up);window.addEventListener('blur',stop);
        return()=>{stop();window.removeEventListener('keydown',down);window.removeEventListener('keyup',up);window.removeEventListener('blur',stop);};
    },[nearest,step,stopWalking,callout,props.locked,props.journey.position.area]);
    useEffect(()=>{
        const el=canvas.current!,ctx=el.getContext('2d');if(!ctx)return;
        const nameType=fieldType(el);
        const labelOffsets=new Map<string,Offset>();
        const motion=window.matchMedia('(prefers-reduced-motion: reduce)');
        let frame=0,last=0,bridgeStep=0,spinnerStep=0,workStep=0,workTime=0;
        let animal=foragingAnimal();
        const flock=floodbellFlock();
        // Only decode sheets encountered on this visit. Each actor supplies its own pose.
        const fieldAtlases=new Map<string,HTMLImageElement>();
        function fieldAtlas(template:string){
            let image=fieldAtlases.get(template);
            if(!image){
                // Five wild slots plus a grove visitor. Headroom keeps a sheet on screen from being evicted.
                if(fieldAtlases.size>=8)fieldAtlases.delete(fieldAtlases.keys().next().value!);
                image=new Image();image.src=template.startsWith('/')?template:journeyArt[template]??wildlifeDirectory+template+'.webp';fieldAtlases.set(template,image);
            }
            return image.complete&&image.naturalWidth?image:null;
        }
        let previousWildHint='';
        let arrived=performance.now(),attemptAt=-Infinity;
        let previousPassages=live.current.journey.passages, passageStarted=-Infinity;
        let cameraX=0,cameraY=0,previousScale=0;
        let focusJourney:JourneyProgress|undefined,focusAt:JourneyProgress['position']|undefined,focusLook:Tile|undefined;
        let activeSite:JourneySite|undefined;
        const groundPatches=new Map<string,HTMLCanvasElement>();
        const peerFeet=new Map<string,{x:number;y:number;goal:Tile;route:Tile[]}>();
        function paint(now:number){
            frame=requestAnimationFrame(paint);
            if(document.hidden || motion.matches&&now-last<32)return;
            const dt=Math.min(100,now-last);last=now;
            const {journey:j,peers,self}=live.current,a=journeyArea(j.position.area)!;
            const w=el.clientWidth,h=el.clientHeight,dpr=journeyDisplayProfile(w,window.devicePixelRatio).dpr;
            if(w<1||h<1)return;
            const resized=el.width!==Math.round(w*dpr)||el.height!==Math.round(h*dpr);
            if(resized){el.width=Math.round(w*dpr);el.height=Math.round(h*dpr);}
            ctx!.setTransform(dpr,0,0,dpr,0,0);
            const stride=footstep.current?.area===a.id?footstep.current:null;
            const target=stride??j.position, c=ctx!,p=rendered.current;
            const changedArea=p.area!==a.id;
            const passage=a.id==='tile-yard'?'tile-hoist':a.id==='moth-orchard'?'pear-gate':null;
            if(changedArea){
                clearJourneyPlates();fieldAtlases.clear();
                arrived=now;attemptAt=-Infinity;selectedWild.current=undefined;
                const at:Tile=[j.position.x,j.position.y];
                // The saved halt tile restores the meeting, even if the page closed mid-stride.
                faceHandler(waitingJourneyEncounter(a,j,at),at,-Infinity);
                animal=foragingAnimal();passageStarted=-Infinity;
                peerFeet.clear();bridgeStep=0;spinnerStep=0;workStep=0;workTime=0;
            }else if(passage&&!previousPassages?.[passage]&&j.passages?.[passage])passageStarted=now;
            previousPassages=j.passages;
            if(!live.current.locked&&(focusJourney!==j||focusAt!==target||focusLook!==selfLook.current)){
                focusJourney=j;focusAt=target;focusLook=selfLook.current;
                const at:Tile=[target.x,target.y];
                // E prefers an animal in reach over walking to a farther label.
                activeSite=fieldInteraction(a,j,at,focusLook)??(nearbyWild.current===undefined?fieldApproach(a,j,at):undefined);
                setFocusSite(activeSite);
            }
            const teleport=changedArea||!stride&&(p.x!==target.x||p.y!==target.y)&&Math.hypot(target.x-p.x,target.y-p.y)>1;
            const phase=stride&&!motion.matches?stridePhase(stride,now):1;
            const px=stride?stride.from[0]+(target.x-stride.from[0])*phase:target.x;
            const py=stride?stride.from[1]+(target.y-stride.from[1])*phase:target.y;
            const selfMoving=!!stride&&(px!==p.x||py!==p.y);
            p.x=px;p.y=py;p.area=a.id;
            const cave=a.id==='wick-hollow',restored=journeyHasSeal(j,a.district);
            const plan=journeySitePlan(a.id,restored),room=Boolean(cave||plan);
            const fieldSize=wideView.current?(w<600?23:30):(w<600?32:42);
            const aboard=a.id==='rescue-skiff';
            // A short furnished room can pan across the doorway and cot on a portrait phone.
            // Keep the wider view in caves and on long outdoor tile maps.
            const compactRoom=plan && a.height<=12;
            const roomSize=aboard?Math.max(w/a.width,h/a.height):Math.max(compactRoom?44:w<600?26:38,Math.min(w/(a.width+1),h/(a.height+1),68));
            const meadow=a.id==='floodbell-road',lowbank=a.id==='floodbell-town',lampWalk=a.id==='lanternwood-road', fieldKit=journeyArt[a.id+'-soil']?a.id:undefined;
            const fittedField=meadow||lowbank||lampWalk||fieldKit;
            const paintedRoom=paintedRooms[a.id],roomLeft=paintedRoom?.left??-1.5,roomWidth=paintedRoom?.width??15;
            const wharf=a.id==='floodbell-shrine'?(artwork('floodbell-wharf')??artwork('floodbell-wharf-preview')):null;
            const inset=fieldScenery[a.id]?.groundInset;
            const pad=shoreMargin(a.id);
            const overscan=room&&inset&&inset[1]<0&&inset[2]<0&&inset[3]>a.width&&inset[4]>a.height;
            // A painting that covers the whole map also fills the screen. Fitting Gull Rock's edge-to-edge
            // painting inside a wide or tall screen left bare bands beside the sea. Its tile layer
            // still draws underneath: it carries the pier and the water behind the feathered edges.
            const cover=overscan||room&&inset&&inset[1]<=0&&inset[2]<=0&&inset[1]+inset[3]>=a.width&&inset[2]+inset[4]>=a.height;
            const grove=a.id===GROVE_AREA;
            const baseStep=room?Math.max(roomSize*(wideView.current?1:1.4),cover&&inset?w/inset[3]:0,cover&&inset?h/inset[4]:0,pad?w/(a.width+2*pad):0,pad?h/(a.height+2*pad):0):grove?Math.max(fieldSize,w/a.width,h/(a.height*.77)):fieldSize;
            const stepX=paintedRoom?Math.max(baseStep,w/roomWidth,h/(paintedRoom.height*.76)):wharf?Math.max(baseStep,w/31,h/(25*.77)):fieldKit&&a.kind==='wayside'?Math.max(baseStep,w/a.width,h/(a.height*.77)):baseStep;
            const size=paintedRoom?stepX*.76:fittedField||wharf||grove?stepX*.77:stepX;
            const camera=(position:number,tiles:number,extent:number,step:number)=>tiles*step<=extent?(tiles-extent/step)/2:Math.min(tiles-extent/step,Math.max(0,position+.5-extent/step/2));
            const aimX=camera(p.x,a.width,w,stepX);
            // On entering the garden, keep the roof and the person at the gate in the same shot.
            let focusY=a.id==='siv-yard'?Math.max(p.y-h/size*.38,Math.min(p.y,14)):p.y;
            if(a.id==='moth-orchard'){
                // Let the roof come into view as the player turns down the lane.
                const approach=Math.max(0,1-Math.max(0,Math.hypot(p.x-3,p.y-24)-2)/8);
                const clippedRoof=Math.max(0,p.y+.5-h/(2*size)-13);
                focusY-=approach*Math.min(clippedRoof,h/size*.34);
            }
            const aimY=camera(focusY,a.height,h,size);
            const zoomChanged=previousScale!==size;
            const follow=room||motion.matches||teleport||resized||zoomChanged?1:1-Math.exp(-dt/55);
            cameraX+=(aimX-cameraX)*follow;cameraY+=(aimY-cameraY)*follow;previousScale=size;
            const left=paintedRoom?Math.max(roomLeft,Math.min(roomLeft+roomWidth-w/stepX,compactRoom?cameraX:p.x+.5-w/stepX/2)):wharf?Math.max(-4,Math.min(27-w/stepX,cameraX)):cameraX;
            const top=paintedRoom?Math.max(paintedRoom.top,Math.min(paintedRoom.top+paintedRoom.height-h/size,p.y+.5-h/size*(compactRoom?.77:.59))):wharf?Math.max(-4,Math.min(21-h/size,cameraY)):cameraY;
            view.current={area:a.id,left,top,size,stepX};
            const sx=(x:number)=>(x-left+.5)*stepX,sy=(y:number)=>(y-top+.5)*size;
            // Measure the visible person from the ground contact to the crown.
            // Furnished rooms use a closer camera than the routes and town streets.
            const figureHeight=stepX*(compactRoom?1.75:2.16);
            const lights=paintedRoom||fittedField||wharf||grove?artwork('slipway-light'):null;
            const shade=(x:number,y:number,width:number,height:number)=>{if(lights)floodbellLight(c,lights,0,x-width*.2,y-height*.16,width,height,.68);};
            const figures:FigureBounds[]=[];
            const captions:JourneyCaption[]=[];
            const mask=journeyWalkMask(a,restored);
            const ridge=plan&&(plan.rows[0].includes('*')||a.id==='west-shaft');
            const terrain=cave?null:artwork(room&&!ridge&&!aboard?'terrain':'field-ground');
            const district=a.kind==='city'?0:Math.min(a.district,5),field=landscape(a,restored);
            function sprite(image:HTMLImageElement|null,index:number,x:number,y:number,width:number,height:number,rows=4){
                if(!image)return;
                const cw=image.naturalWidth/4,ch=image.naturalHeight/rows;
                c.drawImage(image,index%4*cw,Math.floor(index/4)*ch,cw,ch,x-width/2,y-height,width,height);
            }
            function drawFigure(key:string,kind:string,x:number,y:number,xx:number,yy:number,moving:boolean,snap:boolean,portrait?:string,look?:Tile){
                shade(xx,yy,figureHeight*.69,figureHeight*.23);
                const model=models.current.get(key),npc=paintedNpcKind(kind);
                if(model){
                    // The model sees ground travel in its own units. Zoom changes only the final paint.
                    if(snap)model.snap(x*30,y*30,1080,look);
                    else model.place(x*30,y*30,1080,moving&&!motion.matches,'walk',true,look);
                    c.save();c.translate(xx,yy);
                    // Fit the moving figure below the same name anchor as its still pose.
                    const magnification=figureHeight/(npc ? npcStage.body*1080/npcStage.mapWidth : 54*1.18);
                    c.scale(magnification,magnification);
                    const painted=model.paintAt?.(c,0,0);
                    c.restore();
                    if(painted)return;
                }
                if(npc&&look){
                    const sheet=loadArtwork(npcIdleUrl(npc));
                    // Only fall back to the front portrait if the directional sheet fails.
                    if(!sheet.complete)return;
                    if(sheet.naturalWidth){
                        paintFacingNpc(c,npc,look,xx,yy,figureHeight,sheet);
                        return;
                    }
                }
                const standing=kind?artwork(worldStandingFigureUrl(kind)):null;
                if(standing){
                    const width=figureHeight*standing.naturalWidth/standing.naturalHeight;
                    c.drawImage(standing,xx-width/2,yy-figureHeight,width,figureHeight);
                    return spriteInk(standing,xx,yy,width,figureHeight);
                }else if(!kind){
                    // While a custom model loads, identify its owner with their portrait or initial.
                    const r=figureHeight*.28, cy=yy-r;
                    c.save();c.beginPath();c.arc(xx,cy,r,0,Math.PI*2);c.clip();
                    c.fillStyle='#182034';c.fillRect(xx-r,cy-r,2*r,2*r);
                    const image=portrait?artwork(portrait):null;
                    if(image)c.drawImage(image,xx-r,cy-r,2*r,2*r);
                    else{c.fillStyle='#f5e6bb';c.font='bold '+Math.round(r)+'px system-ui';c.textAlign='center';c.textBaseline='middle';c.fillText(key.slice(0,1),xx,cy);}
                    c.restore();
                    return {left:xx-r,right:xx+r,top:cy-r,bottom:yy};
                }
            }
            function traveler(person:Appearance,x:number,y:number,anchor:number,moving:boolean,snap:boolean){
                const xx=sx(x)+size*(offsets.current.get(person.name)??0),yy=sy(y)+size*anchor;
                const custom=isPlayerModel(person.playerModel);
                const portrait=custom?((person===self&&self.avatarImage)||sharedAvatarFor(live.current.sharedImages,person.name)):undefined;
                const ink=drawFigure(person.name,custom?'':starterModel('',person.starterWorldModel),x,y,xx,yy,moving,snap,portrait,person===self?selfLook.current:undefined);
                figures.push({left:xx-figureHeight*.27,right:xx+figureHeight*.27,top:yy-figureHeight,bottom:yy,ink,
                    peer:person.name===self.name?undefined:person.name,self:person.name===self.name});
            }
            function prop(key:string,x:number,y:number,width:number,height:number,flip=false){
                if(lights&&!key.endsWith('-bridge'))shade(x,y,width*.85,Math.max(height*.22,width*.22));
                if(key==='quarry-steps'){
                    const shelf=artwork('echo-cut-bench'),shaft=artwork('west-shaft-cut'),mouth=artwork('wick-mouth');
                    if(shelf&&shaft&&mouth)drawQuarrySteps(c,shelf,shaft,mouth,restored,x,y,width,height);
                    return;
                }
                if(key==='lunch-shed'){
                    const roof=artwork('workshop'),kitchen=artwork('embervault-market'),shutters=artwork('town-errands');
                    if(roof&&kitchen&&shutters)drawLunchShed(c,roof,kitchen,shutters,j.seenJobs.includes(a.id),x,y,width,height);
                    return;
                }
                const closed=key==='shuttered-lamp';
                const image=artwork(meadow&&key==='hatchery-bridge'?'slipway-bridge':closed?'lamp':key);if(!image)return;
                if(flip){c.save();c.translate(2*x,0);c.scale(-1,1);}
                c.drawImage(image,x-width/2,y-height,width,height);
                if(flip)c.restore();
                if(closed){
                    c.fillStyle='#383630';c.fillRect(x-width*.18,y-height*.627,width*.36,height*.177);
                    c.fillStyle='#60594b';c.fillRect(x-width*.18,y-height*.485,width*.36,height*.025);
                }
            }
            c.fillStyle='#080d19';c.fillRect(0,0,w,h);
            const objects:{depth:number;draw:()=>void}[]=[];
            const sites=a.sites.filter(s=>visibleJourneySite(s,j));
            const minX=Math.max(0,Math.floor(left)-3),maxX=Math.min(a.width-1,Math.ceil(left+w/stepX)+3);
            const minY=Math.max(0,Math.floor(top)-2),maxY=Math.min(a.height-1,Math.ceil(top+h/size)+6);
            function paintPieces(){
                for(const [art,x,y,width,height] of fieldScenery[a.id]?.groundPieces??[]){
                    drawJourneyPlate(c,artwork,art,(x-left)*stepX,(y-top)*size,width*stepX,height*size);
                }
            }
            function paintInset(){
                if(!inset)return;
                const [art,x,y,width,height]=inset;
                drawJourneyPlate(c,artwork,art,(x-left)*stepX,(y-top)*size,width*stepX,height*size);
            }
            if(fittedField){
                drawRiverGround(c,artwork,restored&&(!fieldKit||!!journeyArt[fieldKit+'-open']),left,top,stepX,size,w,h,a,fieldKit);
            }else if(terrain&&!room){
                c.save();c.scale(stepX/size,1);
                drawFieldGround(groundPatches,c,terrain,a,restored,left,top,size,w*size/stepX,h,
                a.kind==='city'||grove?artwork('wickbridge-ground')??undefined:undefined);
                c.restore();
            }
            if(!room){
                paintInset();
                if(a.id==='reedglass-town'&&restored){
                    const x=sx(32),y=sy(49)+size*.44;
                    c.save();c.translate(x,y);c.scale(stepX,size*.29);
                    const wet=c.createRadialGradient(0,0,.3,0,0,1.8);
                    wet.addColorStop(0,'#31484399');wet.addColorStop(1,'#47534900');
                    c.fillStyle=wet;c.fillRect(-2,-2,4,4);c.restore();
                }
                paintPieces();
            }
            for(let y=minY;!room&&y<=maxY;y++)for(let x=minX;x<=maxX;x++){
                const walk=mask[y*a.width+x]===1,n=noise(x,y);
                const surface=field.material[y*a.width+x];
                if(!grove&&!walk&&surface==='ground'&&!(inset&&x>inset[1]+1&&x<inset[1]+inset[3]-1&&y>inset[2]+1&&y<inset[2]+inset[4]-1)&&n>(district===1?.91:.955)){
                    const rocky=district>=3&&n<.981;
                    const key=rocky?'hatchery-stones':district===5?'snow-pine':district===2?(n>.98?'hatchery-willow':'hatchery-sedge'):
                        n>.981?'hatchery-alder':district===0&&noise(y+11,x)>.68?'hatchery-willow':'hatchery-cedar';
                    const height=stepX*(rocky?1.1:key==='hatchery-sedge'?1.25:3.9)*(1+noise(y,x)*.35);
                    objects.push({depth:y+.35,draw:()=>{
                        if(Math.abs(x-p.x)*size<height*.46&&y>=p.y&&(y-p.y)*size<height)c.globalAlpha=.48;
                        const img=artwork(key);
                        if(img)prop(key,sx(x),sy(y)+size*.35,height*img.naturalWidth/img.naturalHeight,height,noise(y+17,x)>.5);
                        c.globalAlpha=1;
                    }});
                }
            }
            if(cave){
                paintInset();
                prop('/underground/cavern-prop-exit-v1.webp',sx(1),sy(15)+size*.4,size*2.3,size*2.8);
                for(const [x,y] of WICK_ROCK_LEDGES){
                    const height=size*(.85+noise(x,y)*.22);
                    prop('/underground/cavern-stalagmites-v1.webp',sx(x),sy(y)+size*.4,height*.9,height);
                }
                for(const [x,y] of WICK_LAMPS){
                    const lampX=sx(x),lampY=sy(y);
                    const glow=c.createRadialGradient(lampX,lampY,0,lampX,lampY,size*1.8);
                    glow.addColorStop(0,'#f5b74f48');glow.addColorStop(1,'transparent');
                    c.fillStyle=glow;c.fillRect(lampX-2*size,lampY-2*size,4*size,4*size);
                    prop('lamp',lampX,lampY,size*.65,size);
                }
            }else if(plan){
                const materials=aboard?terrain:artwork('site-tiles');
                const surface=isJourneyShore(a.id)?'hatchery-ground':plan.ridgeDetail??(restored&&plan.cartRoute?a.id+'-tracks':null);
                const interior=paintedRoom&&artwork(paintedRoom.art);
                if(interior&&paintedRoom){
                    drawJourneyPlate(c,artwork,paintedRoom.art,(roomLeft-left)*stepX,(paintedRoom.top-top)*size,roomWidth*stepX,paintedRoom.height*size);
                    const overlay=paintedRoom.overlay;
                    if(overlay&&overlay[5]===restored){
                        const [art,x,y,width,height]=overlay;
                        drawJourneyPlate(c,artwork,art,(x-left)*stepX,(y-top)*size,width*stepX,height*size);
                    }
                }else if(wharf){
                    // The fitted painting carries the street, full-height walls and canal.
                    // Keep the existing stair mouths and working gangway at their saved tiles.
                    const x=(-4-left)*stepX,y=(-4-top)*size,ww=31*stepX,hh=25*size;
                    c.drawImage(wharf,x,y,ww,hh);
                    if(materials&&terrain){
                        c.save();c.translate(-left*stepX,-top*size);c.scale(stepX/32,size/32);
                        drawMailGangway(c,terrain,restored);c.restore();
                    }
                }else if(!overscan&&materials&&terrain){
                    const ground=siteTerrain(a,restored,materials,terrain,surface?artwork(surface):null);
                    c.drawImage(ground,(-pad-left)*size,(-pad-top)*size,ground.width*size/32,ground.height*size/32);
                }
                paintInset();
                paintPieces();
                if(a.id==='fry-pools'){
                    c.save();c.translate(-left*stepX,-top*size);c.scale(stepX,size);
                    drawFingerlings(c,restored,motion.matches?0:performance.now());c.restore();
                }
                if(inset&&restored&&plan.cartRoute){
                    const tracks=artwork(a.id+'-tracks');
                    if(tracks)c.drawImage(tracks,-left*stepX,-top*size,a.width*stepX,a.height*size);
                }
                for(const [art,x,y,width,height,state] of plan.props){
                    if(inset?.[0]==='shaft-speaking-gallery'&&(art==='hoist'||art==='shaft-lamp'))continue;
                    if(interior&&paintedRoom?.fixtures?.[art]===null)continue;
                    if(state && (state==='won')!==restored)continue;
                    if(x+width<minX||x-width>maxX||y<minY||y-height>maxY)continue;
                    const bridge=art==='hatchery-bridge';
                    if(plan.ridgeDetail&&(bridge||art==='shaft-lamp')&&artwork(plan.ridgeDetail))continue;
                    // A fixture is solid floor, so the traveler is never on its tile. Someone
                    // beside it on the same row stands in front: the slipway bed is wider than
                    // its tile, and the first spawn is the floor next to it.
                    objects.push({depth:bridge?-1:y-.05,draw:()=>{
                        const frame=fixtureFrames.indexOf(art),xx=sx(x),yy=sy(y)+size*.4;
                        const local=paintedRoom?.fixtures?.[art],image=local&&artwork(local);
                        if(local&&image){
                            const w=width*stepX;prop(local,xx,yy,w,w*image.naturalHeight/image.naturalWidth);
                        }else if(bridge){
                            prop(art,xx+size*.5,yy+size*.65,width*size,height*size);
                        }else if(frame>=0){
                            shade(xx,yy,width*stepX*.85,height*stepX*.25);
                            const inset=a.id==='embervault-shrine'?(art==='cart'?.15:art==='hoist'?.073:0):0;
                            sprite(artwork('site-fixtures'),frame,xx,yy+height*stepX*inset,width*stepX,height*stepX);
                            if(wharf&&lights&&art==='lantern')floodbellLight(c,lights,1,xx-stepX*.55,yy-height*stepX*.87,stepX*1.1,stepX*1.1,.56);
                        }
                        else prop(art,xx,yy,width*stepX,height*stepX);
                    }});
                }
            }
            if(a.id==='saltwake-town')drawHarborChain(c,sx(75.5),sy(59.85),size,restored);
            for(const object of field.props){
                if(room)break;
                if(lowbank&&object.art==='site-fixtures')continue; // The fitted landing carries its own coils and baskets.
                if(object.x+object.width/2<minX||object.x-object.width/2>maxX||object.y+1<minY||object.y-object.height>maxY)continue;
                if(object.boarding&&!siteAvailable(object.boarding,j))continue;
                const bridge=object.art.endsWith('-bridge');
                objects.push({depth:bridge?-1:object.y+.1,draw:()=>{
                    const x=sx(object.x),y=sy(object.y)+size*.38;
                    const moored=object.boarding||object.art==='ferry-boat'&&restored&&(a.id==='floodbell-town'||a.id==='saltwake-town');
                    if(moored){
                        c.save();c.translate(x,y);c.scale(size,size);
                        c.beginPath();c.ellipse(.08,-1.68,2.32,.72,-.72,0,Math.PI*2);
                        c.fillStyle='#203d3b66';c.fill();c.restore();
                    }
                    if(object.building){
                        c.save();c.translate(x+size*.26,y-size*.12);c.scale(size*object.width*.55,size*.58);
                        const contact=c.createRadialGradient(0,0,.12,0,0,1);
                        contact.addColorStop(0,'#30291f80');contact.addColorStop(1,'#30291f00');
                        c.fillStyle=contact;c.fillRect(-1,-1,2,2);c.restore();
                    }
                    if(object.building&&Math.abs(p.x-object.x)<object.width/2+.25&&p.y<object.y+.1&&p.y>object.y-object.height-.4)c.globalAlpha=.5;
                    if(lowbank&&(object.art==='floodbell-market'||object.art==='rope-shed')){
                        const stall=object.art==='floodbell-market';
                        prop(stall?'lowbank-weigh-house':'lowbank-rope-loft',x,y,stepX*object.width,stepX*(stall?5.70:7.35));
                    }else if(object.frame===undefined)prop(object.art,x,y,stepX*object.width,(bridge?size:stepX)*object.height);
                    else {
                        shade(x,y,stepX*object.width*.82,stepX*object.height*.25);
                        sprite(artwork(object.art),object.frame,x,y,stepX*object.width,stepX*object.height);
                    }
                    if(object.entrance){
                        const sill=sx(object.entrance.tile[0]),radius=size*object.width*.145;
                        figures.push({site:object.entrance,left:sill-radius,right:sill+radius,top:y-size*object.height*.40,bottom:y});
                    }
                    if(object.boarding||object.art==='ferry-boat'&&a.id==='saltwake-town'&&!restored){
                        // The gunwale hides the standing crew's legs.
                        const crew=object.boarding?[['angler',-.54]] as const:[['merchant',.56],['angler',-.72]] as const;
                        for(const [person,offset] of crew){
                            const figure=artwork(worldStandingFigureUrl(person));
                            if(!figure)continue;
                            const foot=y-size*(1.85+offset*.75),height=figureHeight*.72;
                            const width=figureHeight*figure.naturalWidth/figure.naturalHeight;
                            c.drawImage(figure,0,0,figure.naturalWidth,figure.naturalHeight*.72,x+size*offset-width/2,foot-height,width,height);
                        }
                    }
                    if(moored){
                        drawFerryLines(c,x,y,size,terrain,object.boarding||a.district===4?-1.72:undefined);
                        const crossing=object.boarding??a.sites.find(s=>s.target?.area===(a.district===4?'rescue-skiff':'lanternwood-road'));
                        if(crossing){
                            figures.push({left:x-size*2.85,right:x-size*1.15,top:y-size*2.14,bottom:y-size*1.41,site:crossing});
                            // The diagonal hull leaves water in two corners of its image.
                            for(const t of [.12,.36,.60,.84]){
                                const center=x+(t-.5)*object.width*size*.84,base=y-t*object.height*size*.83;
                                figures.push({left:center-size*.62,right:center+size*.62,top:base-size*.94,bottom:base,site:crossing});
                            }
                        }
                    }
                    c.globalAlpha=1;
                }});
            }
            for(const s of a.sites){
                const active=visibleJourneySite(s,j);
                const guardian=s.style==='turtle', swimming=guardian&&!active;
                if(!active&&!swimming&&!(restored&&s.kind==='job'))continue;
                const [x,y]=swimming?[19.8,31]:s.paint??s.tile;if(x<minX-3||x>maxX+3||y<minY-3||y>maxY+3)continue;
                let actorX=x,actorY=y,npcMoving=false;
                if(s.style==='grove-keeper'&&siteAvailable(s,j))actorX+=1.35;
                const home=s.kind==='animal'?HABITATS[JOURNEY_ROADS[district].id]:undefined;
                let animalFacing=0,animalWalking=false;
                if(swimming){
                    // Deep water beside the south stones. Keep the whole shell off the crossing.
                    const phase=motion.matches?0:now/4200;
                    actorX+=.21*Math.cos(phase);actorY+=.75*Math.sin(phase);
                    animalFacing=Math.atan2(-.21*Math.sin(phase),.75*Math.cos(phase));
                    animalWalking=!motion.matches;
                }else if(guardian)animalFacing=p.x<x?-Math.PI/2:Math.PI/2;
                else if(home){
                    const pose=wildPose(animal,home,p,motion.matches||live.current.locked?0:dt,
                        j.cleared.includes(JOURNEY_ROADS[district].id+'-habitat'),a.kind==='road'?s.paint:undefined);
                    actorX=pose.x;actorY=pose.y;
                    animalFacing=pose.facing;animalWalking=pose.moving;
                }
                const observation=(a.kind==='road'&&s.id==='field-note'||s.id==='water-notch')?fieldNotes[district]:undefined;
                if(observation&&s.approach){
                    // Keep the whole rack or lamp curb on its side of the footpath.
                    actorX+=Math.sign(x-s.approach[0])*Math.max(0,(observation.size*observation.width-1)/2);
                }
                const sightline=s.watch&&!j.cleared.includes(s.encounter!)?s.watch:undefined;
                const halt=meeting.current, watch=j.party.length?sightline:undefined;
                if(halt?.site===s && watch &&
                    halt.at[0]===p.x && halt.at[1]===p.y){
                    const walked=motion.matches?0:Math.min(halt.steps,Math.max(0,(now-halt.start-200)/220));
                    actorX+=watch[0]*walked;actorY+=watch[1]*walked;
                    npcMoving=walked>0 && walked<halt.steps;
                }else if(s.encounter==='floodbell-handler'&&j.cleared.includes(s.encounter)){
                    // The bridge has a single crossing tile. Tovin gives it to the
                    // arriving traveler while staying within speaking distance.
                    const side=p.x<=x?1:-1;
                    const freeSide=Math.abs(p.x-x)+Math.abs(p.y-y)<=2
                        ? [side,-side].find(dx=>mask[y*a.width+x+dx]&&!(target.x===x+dx&&target.y===y)
                            &&!peers?.some(peer=>peer.x===x+dx&&peer.y===y))??0
                        : 0;
                    const before=bridgeStep;
                    bridgeStep+=Math.sign(freeSide-before)*Math.min(Math.abs(freeSide-before),motion.matches?2:dt/260);
                    npcMoving=bridgeStep!==before;
                    actorX+=bridgeStep;
                }else if(s.id==='spinner'){
                    // Work one pace along the rope, then pause. Stop when a visitor approaches.
                    const next=Math.floor(now/3200)%2;
                    const before=spinnerStep;
                    if(!live.current.locked&&Math.hypot(x-p.x,y-p.y)>2&&!motion.matches)
                        spinnerStep+=Math.sign(next-before)*Math.min(Math.abs(next-before),dt/360);
                    npcMoving=spinnerStep!==before;actorX+=spinnerStep;
                }else if(s.workTo){
                    const [endX,endY]=!restored&&s.workBefore?s.workBefore:s.workTo;
                    const dx=endX-x,dy=endY-y,length=Math.abs(dx)+Math.abs(dy);
                    const before=workStep;
                    if(motion.matches){workStep=0;workTime=0;}
                    else if(!live.current.locked){
                        // Meet a visitor at the same service tile used by taps, keys and the server.
                        const near=Math.hypot(p.x-x,p.y-y)<=3;
                        workTime=near?0:(workTime+dt)%(6000+district*400);
                        const goal=workTime>=1300&&workTime<4000+district*200?length:0;
                        workStep+=Math.sign(goal-before)*Math.min(Math.abs(goal-before),dt/420);
                    }
                    actorX+=Math.sign(dx)*workStep;actorY+=Math.sign(dy)*workStep;
                    npcMoving=!motion.matches&&workStep!==before;
                }
                const kitchenTable=a.id==='siv-kitchen' && s.kind==='job';
                let towardTraveler:Tile|undefined=sightline;
                if(s===live.current.speaker && journeyFigure(s) && (actorX!==p.x||actorY!==p.y)){
                    selfLook.current=[actorX-p.x,actorY-p.y];
                    towardTraveler=[p.x-actorX,p.y-actorY];
                }
                objects.push({depth:kitchenTable?y+.06:actorY-.1,draw:()=>{
                    const xx=sx(actorX),yy=sy(actorY)+size*(.35-(observation?.rise??0));
                    let ink:Bounds|undefined;
                    function hit(halfWidth:number,height:number,center=xx){
                        figures.push({left:center-halfWidth,right:center+halfWidth,top:yy-height,bottom:yy,site:s,ink});
                    }
                    function post(){prop('waypost',xx,yy,size*.83,size*1.5);hit(size*.415,size*1.5);}
                    let caption=s.name;
                    let captionY=yy-size*1.48;
                    const distance=Math.min(journeySiteDistance(s,[p.x,p.y]),journeyDistance([actorX,actorY],[p.x,p.y]));
                    if(s.kind==='door'){
                        const to=journeyArea(s.target!.area)!;
                        caption=doorTitle(s.name,to.name);
                        // A south exit sits in the floor, just beyond the approaching traveler's feet.
                        if(room && y===a.height-2)captionY=yy-size*.5;
                        if(s.style==='grove-keeper'){
                            ink=drawFigure(a.id+'/'+s.id,'patrol',actorX,actorY,xx,yy,false,changedArea,undefined,[p.x-actorX,p.y-actorY]);
                            hit(figureHeight*.35,figureHeight);caption='Cedar House keeper';captionY=yy-figureHeight-8;
                        }else if(s.style==='packet-berth'){
                            if(!siteAvailable(s,j)){
                                caption='Packet landing';
                                if(lowbank){
                                    // Tie the notice to the actual mooring head on the right edge of the narrow jetty.
                                    prop('waypost',xx-stepX*.70,yy-size*.08,size*.68,size*1.28);
                                    hit(size*.85,size*1.42);
                                }else post();
                            }
                        }else if((s.workSide||s.style==='yard-gate')&&s.passage){
                            const open=!!j.passages?.[s.passage];
                            const progress=open?(motion.matches?1:Math.min(1,(now-passageStarted)/700)):0;
                            const [tilesWide,tilesHigh]=passageSizes[s.passage];
                            const width=size*tilesWide,height=size*tilesHigh;
                            if(s.passage==='pear-gate'){
                                caption=open?s.name:'Pear gate';
                                const swing=open?artwork('pear-gate-open'):null;
                                // All eight poses share the same post footings. A return visit starts fully open.
                                if(swing)sprite(swing,Math.round(progress*7),xx,yy,width,height,2);
                                else prop('pear-gate-shut',xx,yy,width,height);
                                captionY=yy-height*(open?.90:.59)-size*.1;
                            }else{
                                c.beginPath();c.ellipse(xx,yy-height*.07,width*.39,size*.12,0,0,Math.PI*2);c.fillStyle='#302b2352';c.fill();
                                sprite(artwork('site-fixtures'),7,xx,yy,width,height);
                                sprite(artwork('road-landmarks'),3,xx,yy-size*(1.05-.97*progress),size*1.24,size*.93);
                                captionY=yy-height-size*.08;
                            }
                            hit(width/2,yy-captionY);
                        }else if(s.style==='cellar-hatch'||s.style==='cellar-stairs'){
                            const tiles=artwork('site-tiles'),below=s.style==='cellar-stairs';
                            if(tiles)drawCellarHatch(c,tiles,xx,yy-(below?size*.57:0),size,!!j.orchardCellarOpen);
                            if(!below&&!j.orchardCellarOpen)caption='Bolted cellar hatch';
                            hit(size*.83,size*1.45);captionY=yy-size*(below?2:1.45);
                        }else if(s.style==='house-door'&&a.id==='siv-yard'){
                            captionY=yy-size*2.9;
                        }else if(to.id==='rescue-skiff'&&!restored){
                            caption='Empty berth';
                        }else if(aboard&&to.id==='salt-pans'){
                            hit(size*.42,size*.55);
                        }else if(to.id==='west-shaft'&&a.id==='embervault-town'){
                            hit(size*1.45,size*2.15);
                        }else if(to.id==='rag-mill'&&a.id==='reedglass-town'){
                            // The opening is left of the waterwheel. Select just the
                            // doorway to approach the sill from either side of the yard.
                            figures.push({left:xx-size*.77,right:xx+size*1.48,top:yy-size*3.55,bottom:yy-size*.48,site:s});
                        }else if(to.id==='wick-hollow'){
                            const mouth=a.buildings.find(building=>building.art==='wick-mouth');
                            if(mouth){hit(size*mouth.width*.32,size*mouth.height*.8);captionY=sy(mouth.y)+size*(.2-mouth.height);}
                        }else if(s.name.includes('Cross to Lamp')||s.name.includes('Ferry')){
                            if(!siteAvailable(s,j))caption='Boat on rollers';
                            if(s.paint)post();
                        }
                        else if(!room && s.style!=='shelter-door' && to.kind!=='rest' && to.kind!=='shrine' && to.kind!=='home' &&
                            !['rag-mill','siv-kitchen','rescue-skiff','wick-hollow'].includes(to.id))post();
                    }else if(grove&&s.id==='visitor'){
                        const visit=j.groveVisitor;
                        if(visit&&!visit.token){
                            shade(xx,yy,figureHeight*.65,figureHeight*.2);
                            const visitor=paintGroveVisitor(c,visit.template,xx,yy,figureHeight,motion.matches?0:now,Math.atan2(p.x-x,p.y-y),fieldAtlas);
                            ink=visitor.ink;
                            hit(visitor.size*.55,visitor.size);caption=wildSpeciesName(visit.template)??s.name;captionY=yy-visitor.size-10;
                        }else caption='Quiet clearing';
                    }else if(a.id==='siv-yard'&&s.id==='sill'){
                        hit(size*.8,size*2.5);captionY=yy-size*2.5;
                    }else if(s.style==='fixture'){
                        // The painted fitting on the verge is also the touch target.
                        hit(size,size*1.85);captionY=yy-size*2;
                    }else if(s.id==='rail'){
                        // The interactive anchor is the knotted post at the open end.
                        prop('blue-splice',xx-size,yy,size*3.2,size*1.34);
                        hit(size*1.6,size*1.34,xx-size);
                    }else if(s.style==='practice-post'&&a.id==='skyweir-town'&&restored){
                        sprite(artwork('site-fixtures'),fixtureFrames.indexOf('windsocks'),xx,yy,size*1.55,size*1.8);
                        hit(size*.77,size*1.8);
                    }else if(observation){
                        const extent=size*observation.size;
                        sprite(artwork('field-observations'),district*2+Number(restored),xx,yy,extent,extent,3);
                        hit(extent*observation.width/2,extent*observation.height);
                        captionY=yy-extent*observation.height-size*.2;
                    }else if(s.id==='shutter'){
                        const width=size*2.15,height=size*1.55;
                        c.save();c.beginPath();
                        c.roundRect(xx-width/2,yy-height,width,height,[size*.57,size*.57,0,0]);
                        c.strokeStyle='#37332c';c.lineWidth=size*.22;c.stroke();c.clip();
                        prop('wick-window',xx,yy,width,height);c.restore();
                        c.fillStyle='#847763';c.fillRect(xx-width*.58,yy,width*1.16,size*.13);
                        hit(width/2,height);
                        captionY=yy-height-size*.3;
                    }else if(s.id==='lamp-tag'){
                        // The paper is tied below the lamp, within reach from the first chamber.
                        c.save();c.translate(xx,yy-size*.42);c.rotate(-.12);
                        c.scale(size,size);
                        c.fillStyle='#d5b98b';c.fillRect(-.17,0,.34,.39);
                        c.fillStyle='#66513d';c.fillRect(-.025,-.19,.05,.23);
                        c.fillRect(-.11,.1,.22,.035);c.fillRect(-.11,.19,.15,.035);
                        c.restore();
                        hit(size*.45,size*1.4);
                    }else if(s.style==='windsocks'){
                        const atlas=artwork('site-fixtures'),signal=journeyWindowScene(s,j),raised=!!signal&&j.scenes.includes(signal);
                        if(atlas){
                            // The two sleeves share one mast. Keep the mast and its stone footing
                            // full size while the cloth at the right of each tie is furled.
                            const cell=atlas.naturalWidth/4,w=size*2,h=size*3;
                            const strip=(x:number,y:number,width:number,height:number,spread=1)=>
                                c.drawImage(atlas,cell*(1+x),cell*(2+y),cell*width,cell*height,
                                    xx+w*(x-.5),yy+h*(y-1),w*width*spread,h*height);
                            strip(0,0,.4,.65);strip(0,.65,1,.35);
                            strip(.4,0,.6,.34,raised&&s.seal!==undefined?1:.23);
                            strip(.4,.34,.6,.31,raised&&s.seal===undefined?1:.23);
                        }
                        hit(size,size*3);captionY=yy-size*3;
                    }else if(s.style==='cart'){
                        sprite(artwork('site-fixtures'),fixtureFrames.indexOf('cart'),xx,yy,size*3,size*2.15);
                        hit(size*1.5,size*2.15);captionY=yy-size*2.15;
                    }else if(a.id==='home'&&s.kind==='window'){
                        figures.push({site:s,left:sx(2.3),right:sx(6.9),top:sy(-2.8),bottom:sy(.9)});
                        captionY=sy(.65);
                    }else if(s.kind==='note'||s.kind==='window'||s.kind==='tower'){
                        if(!room)post();
                    }
                    else if(kitchenTable){
                        const bowls=artwork('siv-place-settings');
                        if(bowls){
                            const cell=bowls.naturalWidth/2,bw=stepX*.48,bh=bw*bowls.naturalHeight/cell;
                            const first=j.seenJobs.includes('lanternwood-town')?0:1;
                            for(let i=first;i<2;i++)c.drawImage(bowls,i*cell,0,cell,bowls.naturalHeight,
                                xx+(i-.5)*stepX*.72-bw/2,yy-size*1.10-bh,bw,bh);
                        }
                        if(active)hit(size, size*1.3);
                    }
                    else if(s.kind==='job' && s.errandStep !== undefined){
                        const frame = district * 2 + s.errandStep;
                        const painted = j.seenJobs.includes(a.id) ? finishedErrandFrames[frame] ?? frame : frame;
                        const extent=size*errandSizes[painted];
                        if(frame===7){
                            if(active)figures.push({left:xx-size*1.13,right:xx+size*1.13,top:yy-size*2.8,bottom:yy-size*.55,site:s});
                        }else{
                            sprite(artwork('town-errands'),painted,xx,yy,extent,extent);
                            if(active)hit(extent/2,extent);
                        }
                    }
                    else if(s.kind==='party'){
                        if(!room){prop('bowl-table',xx,yy,figureHeight*.9,figureHeight*.7);hit(figureHeight*.45,figureHeight*.7);}
                        else if(a.kind==='rest')hit(size*.85,size*1.3);
                    }
                    else if(guardian||s.kind==='animal'){
                        const extent=figureHeight*(guardian ? .88 : animalSizes[district]/2.16);
                        if(xx < -extent || xx>w+extent || yy < -extent || yy>h+2*extent)return;
                        const species=guardian?WICK_GUARDIAN_TEMPLATE:home!.template;
                        const image=fieldAtlas(wildSheetName(species));
                        const wading=guardian?swimming:field.material[Math.round(actorY)*a.width+Math.round(actorX)]==='water';
                        const lift=wading?extent*(swimming ? .29 : .18):0;
                        if(wading){
                            c.save();c.beginPath();c.rect(xx-extent,yy-2*extent,2*extent,2*extent);c.clip();
                            c.translate(0,lift);
                        }
                        if(image){
                            shade(xx,yy,extent*.74,extent*.22);
                            ink=paintPet(c,image,xx,yy,extent,animalFacing,animalWalking&&!motion.matches,motion.matches?0:now,species);
                            if(wading){ink.top+=lift;ink.bottom=Math.min(yy,ink.bottom+lift);}
                        }else prop(guardian?'turtle':['hare','hawk','turtle','fox','heron','hare'][district],xx,yy,extent,extent);
                        if(wading)c.restore();
                        if(active)hit(extent*.65,extent);
                    }
                    else if(s.style==='cot'){
                        const peg=paintedRoom?.peg;
                        const bowls=peg&&j.refuge.area===a.id&&artwork('siv-place-settings');
                        if(peg&&bowls){
                            const cell=bowls.naturalWidth/2,bw=stepX*.43,bh=bw*bowls.height/cell;
                            c.drawImage(bowls,cell,0,cell,bowls.height,sx(peg[0])-bw/2,sy(peg[1])-bh,bw,bh);
                        }
                        hit(size*1.08,size*2.45);captionY=yy-size*2.6;
                    }
                    else if(s.id==='bed'){caption='Rest at home';}
                    else{
                        const kind=journeyFigure(s);
                        if(kind){
                            const pair=s.name==='Adra and Penn', reach=pair?size*.58:0;
                            const body=drawFigure(a.id+'/'+s.id,kind,actorX,actorY,xx-reach,yy,npcMoving,changedArea,undefined,towardTraveler);
                            if(!pair)ink=body;
                            if(pair)drawFigure(a.id+'/penn',pennFigure,x,y,xx+reach,yy,false,changedArea,undefined,towardTraveler);
                            hit(reach+figureHeight*.34,figureHeight);
                            captionY=yy-figureHeight-8;
                        }else if(!room)post();
                    }
                    if(!active)return;
                    const kitchenLane=a.id==='lanternwood-town' && (s.target?.area==='siv-kitchen'||s.target?.area==='lanternwood-rest');
                    const lockedLanding=a.id==='floodbell-town' && s.kind==='door' && !siteAvailable(s,j);
                    const workDoor=s.target?.area==='rescue-skiff'||a.id==='reedglass-town'&&s.target?.area==='rag-mill'||a.id==='embervault-town'&&s.target?.area==='west-shaft';
                    // A room's way out, and a window or notice with no figure to tap, is named
                    // from as far as E reaches for it. Its label is then the touch target.
                    const bare=s.kind==='door'||!figures.some(f=>f.site===s);
                    if(distance<(watch?7.1:room&&!bare?1.4:3.1) ||!room&&s.kind==='door'&&!kitchenLane&&!lockedLanding&&!workDoor){
                        const visitor=grove&&s.id==='visitor'&&j.groveVisitor&&!j.groveVisitor.token;
                        const subject=visitor ? {role:'wildlife' as const} : siteSubject(s,j.cleared);
                        captions.push({...subject,text:caption,x:xx,y:captionY,distance,site:s});
                    }
                }});
            }
            nearbyWild.current=undefined;
            if(a.kind==='road'){
                const clock=motion.matches?0:now;
                let visible=0;
                const awake=!live.current.locked && now-arrived>WILD_ARRIVAL_GRACE_MS && !document.hidden;
                const animals=flock(p.x,p.y,live.current.locked?0:dt,mask,a,awake,j.wildVisit?.slots??{},j.wildVisit?.rareSlots,j.wildVisit?.enteredAt,j.wildVisit?.templates);
                let closest=Infinity;
                for(const pet of animals){
                    const swimming=pet.terrain==='water',near=Math.hypot(pet.x-p.x,pet.y-p.y);
                    if(awake && canApproachWild(pet,j.position.x,j.position.y) && (swimming||near<=1.6) && near<closest){
                        nearbyWild.current=pet.slot;closest=near;
                    }
                    if(pet.contact && walking.current)stopWalking();
                    if(pet.contact&&!walking.current&&!stride&&now-attemptAt>3500){
                        attemptAt=now;stopWalking();live.current.onWild(pet.slot);
                    }
                    const xx=sx(pet.x),yy=sy(pet.y)+size*.34;
                    const extent=figureHeight*pet.scale;
                    if(xx < -extent || xx>w+extent || yy<0 || yy>h+extent)continue;
                    const sheet=fieldAtlas(pet.sheet);
                    if(!sheet)continue;
                    if(xx>=0&&xx<=w&&yy>=extent&&yy<=h)visible++;
                    objects.push({depth:pet.y,draw:()=>{
                        c.save();
                        if(swimming){
                            c.beginPath();c.rect(xx-extent,yy-extent*2,extent*2,extent*2);c.clip();
                        }else shade(xx,yy,extent*.65,extent*.22);
                        const feet=yy+(swimming?extent*(pet.wades?.12:.28):0);
                        const ink=paintPet(c,sheet,xx,feet,extent,pet.angle,pet.moving&&!motion.matches,motion.matches?0:clock+pet.slot*184,pet.template);
                        if(swimming)ink.bottom=Math.min(ink.bottom,yy);
                        c.restore();
                        figures.push({wild:pet.slot,ink,left:xx-extent*.5,right:xx+extent*.5,top:yy-extent,bottom:yy+3});
                        // All companions use the same focus and range rules before an encounter.
                        if((selectedWild.current??nearbyWild.current)===pet.slot){
                            captions.push({role:'wildlife',wild:pet.slot,text:pet.name,x:xx,y:yy-extent-8,distance:0});
                        }
                    }});
                }
                if(el.dataset.wildCount!==String(visible))el.dataset.wildCount=String(visible);
                if(meadow&&lights)for(let n=0;n<12;n++){
                    const x=sx(32+n*3.73)+Math.sin(clock/2600+n)*11,y=sy(30+n%8)+Math.cos(clock/2300+n)*9;
                    floodbellLight(c,lights,2,x,y,10,10,.65);
                }
            }else if(el.dataset.wildCount)delete el.dataset.wildCount;
            for(const name of peerFeet.keys())if(!peers?.some(peer=>peer.name===name))peerFeet.delete(name);
            for(const peer of peers??[]){
                const goal:Tile=[peer.x,peer.y];
                const feet=peerFeet.get(peer.name)??{x:peer.x,y:peer.y,goal,route:[]};
                let snapped=!peerFeet.has(peer.name);
                if(journeyDistance(feet.goal,goal)){
                    const path=journeyDistance(feet.goal,goal)<=4?pathTo(a,mask,feet.goal,goal):[];
                    if(path.length&&path.length+feet.route.length<=8)feet.route.push(...path);
                    else snapped=true;
                    feet.goal=goal;
                }
                if(snapped||motion.matches){feet.route=[];feet.x=peer.x;feet.y=peer.y;}
                const moving=feet.route.length>0;
                let budget=dt/journeyStepMs;
                while(feet.route.length&&budget>0){
                    const [tx,ty]=feet.route[0],dx=tx-feet.x,dy=ty-feet.y,dist=Math.abs(dx)+Math.abs(dy);
                    if(budget>=dist){feet.x=tx;feet.y=ty;feet.route.shift();budget-=dist;}
                    else{feet.x+=dx*budget/dist;feet.y+=dy*budget/dist;break;}
                }
                peerFeet.set(peer.name,feet);
                objects.push({depth:feet.y,draw:()=>{
                    traveler(peer,feet.x,feet.y,.35,moving,snapped);
                    captions.push({role:'traveler',text:peer.name,busy:peer.busy,x:sx(feet.x)+size*(offsets.current.get(peer.name)??0),
                        y:sy(feet.y)+size*.35-figureHeight-8,distance:journeyDistance([p.x,p.y],[feet.x,feet.y])});
                }});
            }
            objects.push({depth:p.y,draw:()=>{
                const xx=sx(p.x)+size*(offsets.current.get(self.name)??0),yy=sy(p.y)+size*.42;
                c.beginPath();c.ellipse(xx,yy-2,figureHeight*.21,figureHeight*.055,0,0,Math.PI*2);c.fillStyle='#14261b88';c.fill();
                traveler(self,p.x,p.y,.42,selfMoving,teleport);
            }});
            objects.sort((a,b)=>a.depth-b.depth).forEach(o=>o.draw());
            const nearby=nearbyWild.current===undefined?undefined:meadowSlot(a.id,nearbyWild.current,j.wildVisit?.rareSlots,j.wildVisit?.templates);
            const hint=nearby?.name??'';
            if(hint!==previousWildHint){previousWildHint=hint;setWildHint(hint);}
            const insetMap=live.current.mark || !['home','rest','shrine'].includes(a.kind)
                ? minimapBounds(w,a.width,a.height) : undefined;
            minimap.current=insetMap;
            if(resized||teleport||zoomChanged)labelOffsets.clear();
            const reserved=insetMap?[...controls.current,insetMap]:controls.current;
            paintNameplates(c,nameType,captions,figures,reserved,w,h,labelOffsets,
                live.current.speaker??destination.current??meeting.current?.site??activeSite);
            paintedFigures.current=figures;
            if(insetMap){
                const mw=insetMap.right-insetMap.left-6,mh=insetMap.bottom-insetMap.top-6;
                const ox=insetMap.left+3,oy=insetMap.top+3,scale=mw/a.width;
                c.fillStyle='#0a1020de';c.fillRect(ox-3,oy-3,mw+6,mh+6);
                c.strokeStyle='#bba474';c.strokeRect(ox-3,oy-3,mw+6,mh+6);
                c.save();c.translate(ox,oy);c.scale(scale,scale);
                if(room){
                    c.fillStyle='#c5b89f';
                    for(let i=0;i<mask.length;i++)if(mask[i])c.fillRect(i%a.width,Math.floor(i/a.width),1,1);
                }
                if(!room)for(const t of a.trails){
                    if(t.seal!==undefined&&!restored)continue;
                    c.beginPath();t.tiles.forEach(([x,y],i)=>i?c.lineTo(x,y):c.moveTo(x,y));
                    c.strokeStyle='#d5c499';c.lineWidth=t.radius*2+1;c.stroke();
                }
                for(const s of sites.filter(s=>s.kind==='door')){
                    c.fillStyle=siteAvailable(s,j)?'#fae9ad':'#bf826e';
                    const radius=Math.min(2,5/scale);
                    c.fillRect(s.tile[0]-radius,s.tile[1]-radius,2*radius,2*radius);
                }
                const mark=live.current.mark;
                if(mark){
                    c.save();
                    c.translate(mark.tile[0],mark.tile[1]);c.scale(1/scale,1/scale);
                    c.beginPath();c.moveTo(0,-6);c.lineTo(6,0);c.lineTo(0,6);c.lineTo(-6,0);c.closePath();
                    c.lineJoin='round';c.strokeStyle='#171322';c.lineWidth=4;c.stroke();
                    c.strokeStyle='#ffce69';c.lineWidth=2;c.stroke();c.restore();
                }
                c.fillStyle='#c6e6ff';c.beginPath();c.arc(p.x,p.y,3/scale,0,Math.PI*2);c.fill();
                c.restore();
            }
        }
        frame=requestAnimationFrame(paint);return()=>{cancelAnimationFrame(frame);clearJourneyPlates();};
    },[faceHandler,stopWalking]);
    const {journey:j}=props,a=journeyArea(j.position.area)!;
    const focus=focusSite&&a.sites.includes(focusSite)?focusSite:undefined;
    const challenger=waitingJourneyEncounter(a,j,[j.position.x,j.position.y]);
    return <div className="journey-field">
        {modelBase&&<div hidden aria-hidden="true">{gaits&&[props.self,...(props.peers??[])].map(person=><span data-traveler={person.name} key={person.name+':'+(person.playerModel?.version??person.starterWorldModel??'')}>
            <JourneyModel actor={person.name} register={registerModel} kind={starterModel('',person.starterWorldModel)}
                equipped={isPlayerModel(person.playerModel)?person.playerModel:undefined}
                artBase={modelBase} self={person===props.self} style={person===props.self?style:'A'}/>
        </span>)}{a.sites.filter(s=>visibleJourneySite(s,j)&&journeyDistance(s.tile,[j.position.x,j.position.y])<40).flatMap(s=>{
            const kind=journeyFigure(s);
            const figures=kind?[[s.id,kind]]:[];
            if(s.name==='Adra and Penn')figures.push(['penn',pennFigure]);
            return figures.map(([id,figureKind])=>{
                const key=a.id+'/'+id;
                return <span key={key} data-resident={key}><JourneyModel actor={key} register={registerModel} kind={figureKind} artBase={modelBase}/></span>;
            });
        })}</div>}
        <canvas ref={canvas} tabIndex={0} aria-label={a.name+'. Use arrows or WASD to walk. E interacts.'} aria-description={props.mark?.description}
            onPointerLeave={()=>{selectedWild.current=undefined;}}
            onPointerMove={e=>{
                if(e.pointerType!=='mouse'||a.kind!=='road')return;
                const field=e.currentTarget,r=field.getBoundingClientRect();
                const x=(e.clientX-r.left)*field.clientWidth/r.width,y=(e.clientY-r.top)*field.clientHeight/r.height;
                selectedWild.current=overControls(x,y)?undefined:figureAt(paintedFigures.current,x,y)?.wild;
            }} onPointerDown={e=>{
            if(props.locked||callout)return;const box=e.currentTarget.getBoundingClientRect(),v=view.current;
            if(v.area!==a.id)return;
            // Keep the pointer's default focus change from stealing focus back
            // from the conversation this press can open.
            e.preventDefault();
            e.currentTarget.focus({preventScroll:true});
            const x=(e.clientX-box.left)*e.currentTarget.clientWidth/box.width;
            const y=(e.clientY-box.top)*e.currentTarget.clientHeight/box.height;
            if(overControls(x,y))return;
            if(challenger?.watch){inspectNearbySite(challenger);return;}
            const tile:Tile=[Math.floor(x/v.stepX+v.left),Math.floor(y/v.size+v.top)];
            const body=figureAt(paintedFigures.current,x,y);
            const peer=body?.peer?props.peers?.find(p=>p.name===body.peer):!body&&props.peers?.find(p=>p.x===tile[0]&&p.y===tile[1]);
            if(peer){props.onPeer(peer);return;}
            const site=body?.wild!==undefined?undefined:body?.site??a.sites.find(s=>visibleJourneySite(s,j)&&journeyDistance(s.tile,tile)===0)
                ??a.sites.find(s=>{const sill=walkingExitTile(a,s);return sill&&siteAvailable(s,j)&&journeyDistance(sill,tile)===0;});
            selectedWild.current=body?.wild;
            if(body?.wild!==undefined){
                const pet=meadowSlot(a.id,body.wild,j.wildVisit?.rareSlots,j.wildVisit?.templates);
                if(!pet)return;
                if(canApproachWild(pet,j.position.x,j.position.y)){props.onWild(body.wild);return;}
                // Too far to approach: walk to the nearest spot in reach, and open the
                // approach on arrival. This used to show a notice that never cleared,
                // and a notice on screen switches off every walking control.
                stopWalking();
                pending.current=pathTo(a,journeyWalkMask(a,journeyHasSeal(j,a.district)),approachPosition(),
                    ([x,y])=>canApproachWild(pet,x,y),localWalkBarrier(a,j));
                // An empty walk mid-stride means the stride in progress already lands in reach.
                if(pending.current.length||walking.current){wildGoal.current=pet.slot;void step();}
                return;
            }
            const from=approachPosition();
            if(site&&journeySiteDistance(site,from)<=1){inspectNearbySite(site,true);return;}
            stopWalking();tapped.current=true;destination.current=site??null;
            pending.current=site?walkToSite(a,j,from,site).steps:
                pathTo(a,journeyWalkMask(a,journeyHasSeal(j,a.district)),from,tile,localWalkBarrier(a,j));
            void step();
        }}/>
        {callout&&<strong className="journey-field-reply" role="status">{callout}</strong>}
        <span className="journey-key-hint">WASD or arrow keys to walk</span>
        <div className="journey-pad" aria-label="Walking controls"
            onTouchEnd={event=>{
                // Movement starts on pointerdown. A formation can open before
                // the finger lifts, directly over a different action button.
                event.preventDefault();
            }}>{(['up','left','down','right'] as const).map(dir=><button key={dir} aria-label={'Walk '+dir} disabled={props.locked||!!callout}
            onPointerDown={e=>{
                e.preventDefault();e.currentTarget.setPointerCapture(e.pointerId);padPointer.current=e.pointerId;
                clearTimeout(repeatTimer.current);destination.current=null;pending.current=[];wildGoal.current=undefined;
                pressedSteps.current.push(dir);held.current=dir;void step();
            }}
            onLostPointerCapture={e=>{if(padPointer.current===e.pointerId){padPointer.current=null;held.current=null;}}}
            onClick={e=>{if(e.detail===0){clearTimeout(repeatTimer.current);held.current=null;destination.current=null;pending.current=[];wildGoal.current=undefined;pressedSteps.current.push(dir);void step();}}}>
            {{up:'↑',down:'↓',left:'←',right:'→'}[dir]}</button>)}</div>
        <button className="journey-talk" onClick={nearest} disabled={props.locked||!!callout}>
            {focus&&!challenger?.watch&&siteAvailable(focus,j)&&<strong>{focus.name}</strong>}
            {!focus&&!challenger&&wildHint&&<strong>{wildHint}</strong>}
            <span>{challenger?.watch?'Face '+challenger.name:'Interact'} <kbd>E</kbd></span>
        </button>
        <button className="journey-scale" aria-label={wide?'Zoom in on the road':'Show a wider view of the road'} onClick={()=>setWide(!wide)}>{wide?'＋':'−'}</button>
    </div>;
}
