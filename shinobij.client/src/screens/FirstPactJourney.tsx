import { HABITATS, habitatHomecoming, hasCompleteWildlifeJournal } from '../../../shared/first-pact-wildlife';
import {journeyTab} from '../lib/journey-tab';
import { lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { lazyWithRetry, retryDynamicImport } from '../lib/lazyWithRetry';
import type { Character } from '../types/character';
import { readStarterWorldModel } from '../../../shared/player-model-ref';
import type { CreatorEvent } from '../types/vn';
import { TriggeredVisualNovel } from '../components/TriggeredVisualNovel';
import { recoverShowdownSession, submitShowdownTurn, forfeitFirstPactShowdown, type ShowdownStateView } from '../lib/pet-showdown-api';
import { FIRST_PACT_TEAM_SIZE, type FirstPactProgress } from '../../../shared/first-pact-contract';
import { FIRST_PACT_MIN_LEVEL } from '../../../shared/first-pact-entry';
import { journeyDrill } from '../../../shared/first-pact-drills';
import { sivKitchenGreeting, TOWN_ERRANDS, TOWN_WORKERS } from '../../../shared/first-pact-town-errands';
import { petScenicPortraitImage } from '../lib/pet-scenic-portrait';
import { journeyBattlePlace } from '../lib/journey-battle-place';
import { PET_SCENIC_PORTRAITS } from '../lib/pet-portrait-assets.generated';
import { JOURNEY_ROADS, JOURNEY_ROUNDS, JOURNEY_STANDARD_BASE_BONUS_PERCENT, WICK_HOLLOW_COPY, earnedJourneyLevel, encounterGreeting, hasAllJourneyNotes, journeyBattleFormat, journeyEncounter, journeyHasSeal, validJourneyPartySize, journeyMayFight, journeyFightLockReason, journeyRoadNote, keeperMemory, resolveJourneyParty, winningJourneyLevels, type JourneyChoice, type JourneyProgress } from '../../../shared/first-pact-journey';
import { fieldCompanionHome, journeyArea, journeyWindowScene, offeredJourneyDrill, siteAvailable, siteEncounter, siteLockText, waitingFieldRecruit, openSill, walkingExitTile, type JourneySite } from '../../../shared/first-pact-journey-world';
import sceneBookUrl from '../../../shared/first-pact-scenes.json?url&no-inline';
import JourneyMap from './first-pact/JourneyMap';
import { JourneyAtlas } from './first-pact/JourneyAtlas';
import { localAtlasMark, readAtlasMark, rematchDestination, townErrandLead, wildlifeReferral } from './first-pact/journey-directions';
import { JourneyErrandLead, JourneyPartnerAtBowls, JourneyPartnerOffer, JourneyRouteBook } from './first-pact/JourneyRouteBook';
import { JourneyFieldKeepsake } from './first-pact/JourneyFieldNotes';
import { FenWildlifeJournal, JourneyHabitatVisit } from './first-pact/JourneyHabitatVisit';
import { JourneyDesk } from './first-pact/JourneyDesk';
import { JourneyBattleGrowth, JourneyTrainingLevels, JourneyTrainingRecord } from './first-pact/JourneyTrainingRecord';
import { JourneyTrainingBench } from './first-pact/JourneyTrainingBench';
import { JourneyCompanions } from './first-pact/JourneyCompanions';
import type { JourneyCompanionRecord } from '../../../shared/first-pact-journey';
import { exhibitionOf, hasPactProgress, type FirstPactExhibitionView } from '../lib/first-pact-api';
import { timedJsonPostInit } from '../lib/json-post-init';
import { hasBattle, hasPlayerSave } from '../lib/showdown-response';
import { isRealtimeConnected, onRoadRoster } from '../lib/presence-socket';
import { playGameSfx, primeGameAudio, startGameAmbience, stopGameAmbience, type GameAmbienceCue } from '../lib/game-audio';
import type { RoadRoster } from '../../../shared/first-pact-travelers';
import { usePriorityNativeModal } from '../lib/use-priority-native-modal';
import './first-pact/Journey.css';

const Showdown=lazyWithRetry(()=>import('../components/PetShowdownBattle').then(m=>({default:m.PetShowdownBattle})));
const LowbankSealShop=lazy(()=>import('../components/Shop').then(m=>({default:m.LowbankSealShop})));
const LiveArena=lazy(()=>import('../components/PetTacticsArena').then(m=>({default:m.PetTacticsArena})));
const DrillArena=lazyWithRetry(()=>import('./first-pact/JourneyDrill'));
type Props={character:Character;sharedImages:Record<string,string>;onExit:()=>void;onHospital?:()=>void;onWorldOpponent?:(name:string)=>Promise<void>;onBattleActiveChange?:(active:boolean)=>void;
    onFullscreenActiveChange?:(active:boolean)=>void;onVersionedCharacter?:(c:Character,version:number)=>boolean};
type FieldBinding={token:string;pet:import('../types/pet').Pet};
import {WildPetBinding} from '../lib/wild-pet-binding-loader';
import {GROVE_AREA} from '../../../shared/first-pact-grove';
import {wildSpeciesName} from '../../../shared/first-pact-meadows';
type Reply={binding?:FieldBinding|null;progress:FirstPactProgress;journeyChoices:JourneyChoice[];character?:Character;_saveVersion?:number;roster?:RoadRoster;exhibition?:FirstPactExhibitionView;previousBattle?:string;
    invitation?:{from:string;expires:number}|null;sparRoom?:string|null;groveDay?:string;meadowDay?:string};
type Panel='seal-shop'|'world'|'atlas'|'journal'|'keepsake'|'companions'|'party'|'formation'|'talk'|'rest'|'desk'|'growth'|'exit'|'traveler';
const titleCase=(s:string)=>s[0].toUpperCase()+s.slice(1);
async function loadSceneBook(){
    const response=await fetch(sceneBookUrl,{signal:AbortSignal.timeout(30_000)});
    if(!response.ok)throw new Error('The journey conversations could not be loaded.');
    const scenes:CreatorEvent[]=await response.json();
    if(!Array.isArray(scenes)||!scenes.length||scenes.some(s=>!s?.id?.startsWith('first-pact-')||!s.vnPages?.length))
        throw new Error('The journey conversations could not be loaded.');
    return new Map(scenes.map(source=>{
        const s={...source,vnPages:source.vnPages?.map(p=>({...p,cinematic:{
            backgroundMotion:'none' as const,cue:'none' as const,...p.cinematic,
        }}))};
        return [s.id.slice(11),s] as const;
    }));
}
let sceneBook:ReturnType<typeof loadSceneBook>|undefined;
function readSceneBook(){
    return sceneBook??=loadSceneBook().catch(error=>{sceneBook=undefined;throw error;});
}
function currentTravelers(roster:RoadRoster|undefined,area:string|undefined):roster is RoadRoster{
    if(!roster||roster.area!==area||!Array.isArray(roster.travelers))return false;
    const map=journeyArea(roster.area);
    return !!map&&roster.travelers.every(t=>typeof t?.name==='string'&&!!t.name.trim()&&typeof t.busy==='boolean'
        &&Number.isInteger(t.x)&&t.x>=0&&t.x<map.width&&Number.isInteger(t.y)&&t.y>=0&&t.y<map.height);
}
function validInvitation(invite:Reply['invitation']){
    return invite===null||!!invite&&typeof invite.from==='string'&&!!invite.from.trim()&&Number.isSafeInteger(invite.expires);
}
async function request<T>(url:string,body:Record<string,unknown>):Promise<T>{
    const r=await fetch(url,timedJsonPostInit(body));
    const data=await r.json().catch(()=>null);
    const action=body.action;
    if(!r.ok||!data||data.ok===false||data.error)throw new Error(typeof data?.error==='string' ? data.error : 'The crossing could not be reached. Try again.');
    if(action==='first-pact'){
        if(!hasBattle(data)||(body.journey===true&&data.state.journeyEncounterId!==body.encounterId))throw new Error('The arena did not confirm the teams. Try again.');
    }else if(action!=='journey-leave'&&action!=='journey-heartbeat'&&action!=='journey-companions'){
        const j=data.progress?.journey;
        const map=journeyArea(j?.position?.area);
        if(action==='journey-answer'&&!validInvitation(data.invitation))throw new Error('The challenge reply could not be confirmed.');
        if(!hasPactProgress(data.progress)||(j&&(!map||j.position.x>=map.width||j.position.y>=map.height))
            ||(data.previousBattle!=null&&(typeof data.previousBattle!=='string'||!data.previousBattle.trim()))
            ||(data.binding!=null&&(!data.binding.token||typeof data.binding.token!=='string'||typeof data.binding.pet?.name!=='string'))
            ||(data.journeyChoices!=null&&(!Array.isArray(data.journeyChoices)||data.journeyChoices.some((o:JourneyChoice)=>typeof o?.key!=='string'||!o.key||typeof o.name!=='string')))
            ||(!j&&action==='journey-enter'&&!data.previousBattle)
            ||(data.exhibition!=null&&!exhibitionOf(data.exhibition)))throw new Error('The crossing record was incomplete. Try again.');
        if(!Array.isArray(data.journeyChoices))data.journeyChoices=[];
    }
    return data as T;
}
export function FirstPact(props:Props){
    useEffect(()=>{
        const shell=document.getElementById('root');
        if(!shell)return;
        const previouslyInert=shell.inert;
        const opener=document.activeElement;
        shell.inert=true;
        return ()=>{
            shell.inert=previouslyInert;
            if(opener instanceof HTMLElement&&opener.isConnected)opener.focus({preventScroll:true});
        };
    },[]);
    return createPortal(<Journey key={props.character.name} {...props}/>,document.body);
}
export default FirstPact;
function JourneySheet({label,kind,onDismiss,children}:{
    label:string;kind?:Panel;onDismiss?:()=>void;children:ReactNode;
}){
    const ref=useRef<HTMLDialogElement>(null);
    useEffect(()=>{
        const field=ref.current?.closest('main')?.querySelector<HTMLCanvasElement>('.journey-field canvas');
        const opener=document.activeElement;
        return ()=>{requestAnimationFrame(()=>{
            if(document.activeElement!==document.body || !field?.isConnected)return;
            const target=opener instanceof HTMLElement&&opener!==document.body&&opener.isConnected&&!opener.matches(':disabled')?opener:field;
            target.focus({preventScroll:true});
        });};
    },[]);
    usePriorityNativeModal(ref);
    return <dialog ref={ref} className={'journey-sheet'+(kind?' journey-'+kind:'')} aria-label={label}
        onCancel={event=>{event.preventDefault();onDismiss?.();}}>{children}</dialog>;
}
function Journey(props:Props){
    const {character,sharedImages,onExit,onBattleActiveChange,onVersionedCharacter}=props;
    const atlasKey='firstPact.atlasMark.'+character.name.toLowerCase();
    const savedMark=useMemo(()=>{
        try{return localStorage.getItem(atlasKey);}catch{return undefined;}
    },[atlasKey]);
    const [atlasSelection,setAtlasSelection]=useState<{key:string;id?:string}>();
    function markPlace(areaId?:string,siteId?:string){
        const id=areaId&&siteId?areaId+'/'+siteId:areaId;
        setAtlasSelection({key:atlasKey,id});
        try{
            if(id)localStorage.setItem(atlasKey,id);
            else localStorage.removeItem(atlasKey);
        }catch{/* Keep the traveler's mark for this visit. */}
    }
    const [reply,setReply]=useState<Reply|null>(null),latest=useRef<Reply|null>(null);
    const [events,setEvents]=useState<Awaited<ReturnType<typeof loadSceneBook>>>();
    const [error,setError]=useState(''),[busy,setBusy]=useState(false),lock=useRef(false),alive=useRef(false);
    const [panel,setPanel]=useState<Panel>('world'),[site,setSite]=useState<JourneySite|null>(null),[order,setOrder]=useState<string[]>([]);
    const [fieldReply,setFieldReply]=useState('');
    const loadCompanions=useCallback(async()=>{
        const data=await request<{companions:JourneyCompanionRecord[]}>('/api/first-pact/state',{playerName:character.name,action:'journey-companions'});
        return data.companions;
    },[character.name]);
    const [openedBattle,setBattle]=useState<{state:ShowdownStateView;resumed:boolean}|null>(null);
    const battle=openedBattle?.state;
    const [replay,setReplay]=useState<{id:string;page:number}|null>(null);
    const conceding=useRef(false),[concession,setConcession]=useState<{pending:boolean;error:string|null}>({pending:false,error:null});
    const [retry,setRetry]=useState(0),[line,setLine]=useState(0);
    const [binding,setBinding]=useState<FieldBinding|null>(null);
    const apply=useRef(onVersionedCharacter);
    const carriedPets=useRef(character.pets);
    useEffect(()=>{carriedPets.current=character.pets;},[character.pets]);
    const openShowdown=useCallback(async(state:ShowdownStateView,stillCurrent:()=>boolean=()=>true,resumed=false)=>{
        const warm=await retryDynamicImport(()=>import('../lib/pet-model-preload'),0,0,8_000).catch(()=>null);
        const pets=carriedPets.current??[];
        await warm?.warmShowdownModels(state,state.journeyEncounterId?pets.map(p=>({...p,id:'owned:'+p.id})):pets).catch(()=>undefined);
        if(alive.current&&stillCurrent()){setConcession({pending:false,error:null});setBattle({state,resumed});}
    },[]);
    const tab=journeyTab('firstPact'),[roster,setRoster]=useState<RoadRoster|null>(null);
    const enteredFor=useRef('');
    const [peer,setPeer]=useState(''),[invitation,setInvitation]=useState<Reply['invitation']>(null),[inviteSent,setInviteSent]=useState('');
    useEffect(()=>{apply.current=onVersionedCharacter;},[onVersionedCharacter]);
    const adopt=useCallback((data:Reply)=>{
        if(!alive.current)return false;
        if(hasPlayerSave(data,character.name)&&data._saveVersion>0)apply.current?.(data.character,data._saveVersion);
        // A reconnect read may finish after a move. Save receipts and road
        // revisions advance independently, even on the same response.
        if((data.progress.journey?.revision??-1)<(latest.current?.progress.journey?.revision??-1))return false;
        // A concession can reuse the current road and choices, never a previous save receipt.
        const {character: _character,_saveVersion: _version,...road}=data;
        if(road.binding!==undefined)setBinding(road.binding);
        latest.current=road;setReply(road);
        if(currentTravelers(road.roster,road.progress.journey?.position.area))setRoster(road.roster);
        if(validInvitation(road.invitation))setInvitation(road.invitation);
        return true;
    },[character.name]);
    const post=useCallback((action:string,extra:Record<string,unknown>={})=>request<Reply>('/api/first-pact/state',{
        playerName:character.name,tab,action:'journey-'+action,revision:latest.current?.progress.journey?.revision,...extra,
    }),[character.name,tab]);
    useEffect(()=>{
        let active=true;
        const cancel=onRoadRoster(snapshot=>{if(active&&currentTravelers(snapshot,latest.current?.progress.journey?.position.area))setRoster(snapshot);});
        let timer:ReturnType<typeof setTimeout>;
        async function heartbeat(){
            try{
                if(!document.hidden && latest.current?.progress.journey){
                    const before=latest.current;
                    const result=await post('heartbeat');
                    if(active&&latest.current===before&&!lock.current){
                        const j=before.progress.journey;
                        if(currentTravelers(result.roster,j?.position.area))setRoster(result.roster);
                        if(validInvitation(result.invitation))setInvitation(result.invitation);
                        if(((result.groveDay && j?.position.area===GROVE_AREA && j.groveVisitor?.day!==result.groveDay)
                            || (result.meadowDay && j?.wildVisit?.templates && j.meadowDay?.day!==result.meadowDay))
                            && !before.binding)setRetry(n=>n+1);
                        if((result.sparRoom===null||typeof result.sparRoom==='string'&&result.sparRoom.trim())
                            &&result.sparRoom!==(j?.spar?.room??null))setRetry(n=>n+1);
                    }
                }
            }catch{/* The next heartbeat reconciles presence. */}
            if(active)timer=setTimeout(heartbeat,isRealtimeConnected()?12_000:2500);
        }
        timer=setTimeout(heartbeat,2500);
        const resume=()=>{if(!document.hidden && latest.current?.progress.journey && !lock.current){
            enteredFor.current='';setRetry(n=>n+1);
        }};
        document.addEventListener('visibilitychange',resume);
        window.addEventListener('online',resume);
        return()=>{active=false;clearTimeout(timer);cancel();document.removeEventListener('visibilitychange',resume);window.removeEventListener('online',resume);
            if(latest.current?.progress.journey)void post('leave').catch(()=>{});};
    },[post]);
    useEffect(()=>{
        alive.current=true;let current=true;
        if(character.level>=FIRST_PACT_MIN_LEVEL)void readSceneBook().then(book=>{
            if(current)setEvents(book);
        },()=>{if(current)setError('The journey conversations could not be loaded.');});
        if(character.level>=FIRST_PACT_MIN_LEVEL)void (async()=>{
            async function arrive(){
                const stored=await post('state');
                if(!current||stored.previousBattle||
                    (stored.progress.journey&&(document.hidden||enteredFor.current===character.name)))return stored;
                const arrival=await post('enter');
                if(!current)return stored;
                enteredFor.current=character.name;
                // Another device may have moved on since the state read.
                // Preserve any repaired save from that read, even if entry has no grant.
                return stored.progress.journey&&!arrival.previousBattle&&
                    (arrival.progress.journey?.revision??-1)<=stored.progress.journey.revision
                    ?{...stored,roster:arrival.roster}
                    :{...stored,...arrival};
            }
            try{
                // Recheck the road once after a terminal result. A stale Court
                // reference must not start a loop of lookups or settlements.
                let cleared:string|undefined;
                for(let pass=0;pass<2;pass++){
                    const data=await arrive();
                    if(!current||!adopt(data))return;
                    const id=data.previousBattle??data.progress.journey?.fight?.sessionId;
                    if(!id)return;
                    if(id===cleared)break;
                    const stillHere=()=>current&&(latest.current?.previousBattle??latest.current?.progress.journey?.fight?.sessionId)===id;
                    const recovered=await recoverShowdownSession(character.name,id);
                    if(!stillHere())return;
                    if('error' in recovered)throw new Error(recovered.error);
                    if('state' in recovered&&!recovered.state.finished){
                        await openShowdown(recovered.state,stillHere,true);
                        return;
                    }
                    cleared=id;
                }
                throw new Error('The previous battle is still being cleared. Try again in a moment.');
            }catch(e){if(current)setError((e as Error).message);}
        })();
        return()=>{current=false;alive.current=false;};
    },[adopt,character.level,character.name,openShowdown,post,retry]);
    const sparRoom=reply?.progress.journey?.spar?.room;
    const drill=reply?.progress.journey?.drill;
    const showingHospital=Boolean(character.hospitalized&&props.onHospital);
    useEffect(()=>{onBattleActiveChange?.(!showingHospital&&Boolean(binding||battle||sparRoom||drill));return()=>onBattleActiveChange?.(false);},[showingHospital,binding,battle,sparRoom,drill,onBattleActiveChange]);
    const act=useCallback(async(action:string,extra:Record<string,unknown>={}):Promise<JourneyProgress|null>=>{
        if(!alive.current||lock.current)return null;
        setFieldReply('');
        lock.current=true;setBusy(true);setError('');
        try{
            const data=await post(action,extra);
            if(!alive.current)return null;
            if(!adopt(data))throw new Error('Your journey changed. Check your position and try again.');
            return data.progress.journey??null;
        }
        catch(e){
            if(alive.current){
                setError((e as Error).message);
                try{adopt(await post('state'));}catch{/* Surface the original failure. */}
            }
            return null;
        }
        finally{lock.current=false;if(alive.current)setBusy(false);}
    },[post,adopt]);
    const j=reply?.progress.journey, options=reply?.journeyChoices??[],area=j?journeyArea(j.position.area):undefined;
    const marked=readAtlasMark(atlasSelection?.key===atlasKey?atlasSelection.id:savedMark,j);
    const atOpeningHouse=area?.kind==='home' && !j?.scenes.includes('doorstep');
    const narration=replay??j?.scene;
    const doorstep=narration?.id==='doorstep', pageIndex=narration?.page;
    const foot=j?.position;
    const boardedCut=area?.id==='embervault-road'&&j&&!journeyHasSeal(j,area.district)
        ?area.sites.find(s=>s.id==='field-note')?.paint:undefined;
    const withinEarshot=Boolean(foot&&boardedCut&&Math.abs(foot.x-boardedCut[0])+Math.abs(foot.y-boardedCut[1])<=6);
    const atLunchBench=foot?.area==='embervault-town'&&j?.townErrands?.['embervault-town']===1&&
        Math.abs(foot.x-62)+Math.abs(foot.y-49)<=5;
    useEffect(()=>{
        if(boardedCut||foot?.area==='embervault-town')primeGameAudio(['quarry-knocks']);
    },[boardedCut,foot?.area]);
    useEffect(()=>{
        if(withinEarshot)playGameSfx('quarry-knocks',{pan:-.24});
        else if(atLunchBench)playGameSfx('quarry-knocks',{pan:.55});
    },[withinEarshot,atLunchBench]);
    const bowlCue=foot?.area==='lanternwood-road'&&Math.abs(foot.x-31)+Math.abs(foot.y-38)<=4
        ? WICK_HOLLOW_COPY.lamp
        :foot?.area==='wick-hollow'&&foot.x>=26&&foot.y<=8?WICK_HOLLOW_COPY.ravine:'';
    const poolCue=foot?.area==='wick-hollow'&&foot.y>=26&&Math.abs(foot.x-18)<=6
        ? j?.cleared.includes('wick-hollow-guardian')?WICK_HOLLOW_COPY.cleared
        :foot.x===18&&foot.y===29?WICK_HOLLOW_COPY.blocked:WICK_HOLLOW_COPY.approach : '';
    useEffect(()=>{
        if(!bowlCue)return;
        const tap=()=>playGameSfx('refuge-bowl',{gain:.45,playbackRate:1.35,pan:.25});
        tap();
        const echo=window.setTimeout(tap,620);
        return ()=>window.clearTimeout(echo);
    },[bowlCue]);
    const heardDoorstep=useRef(false);
    useEffect(()=>{
        if(!doorstep || pageIndex!==0){
            heardDoorstep.current=doorstep;
            return;
        }
        if(heardDoorstep.current)return;
        const page=new AbortController();
        // Let a Strict Mode cleanup cancel the first attempt before it uses the cue.
        queueMicrotask(()=>{
            if(page.signal.aborted)return;
            heardDoorstep.current=true;
            playGameSfx('floodbell',{pan:-.18,signal:page.signal});
        });
        return ()=>page.abort();
    },[doorstep,pageIndex]);
    const ambience:GameAmbienceCue|null=!area||battle||sparRoom||drill?null:
        j?.lobbyReturn||area.kind==='home'||area.kind==='rest'||['wick-hollow','siv-kitchen','rag-mill','sheet-loft','west-shaft','picking-shed','kiln-hut'].includes(area.id)?'ambience-interior':
        area.kind==='shrine'?'ambience-shrine':area.kind==='road'||area.kind==='bank'?'ambience-road':'ambience-village';
    useEffect(()=>{
        if(!ambience)return;
        startGameAmbience(ambience,{gain:0.06});
        const prime=()=>primeGameAudio(atOpeningHouse ? [ambience,'paper','battle-transition','chapter-seal','floodbell'] :
            [ambience,'paper','battle-transition','chapter-seal']);
        window.addEventListener('pointerdown',prime,{once:true});
        window.addEventListener('keydown',prime,{once:true});
        return ()=>{
            window.removeEventListener('pointerdown',prime);
            window.removeEventListener('keydown',prime);
            stopGameAmbience(280);
        };
    },[ambience,atOpeningHouse]);
    const atRefuge=site?.kind==='party'||site?.kind==='refuge';
    const siteMarked=!!site&&marked?.area.id===area?.id&&marked?.site?.id===site.id;
    const candidate=site&&j?journeyEncounter(siteEncounter(site,j)??''):undefined;
    const signal=site?.kind==='window'&&j?journeyWindowScene(site,j):undefined;
    const recordedSignal=signal&&j?.scenes.includes(signal)?signal:undefined;
    const result=j?.lastResult,recap=result&&!j?.scene&&panel==='world';
    function prepareParty(p:JourneyProgress){
        const available=latest.current?.journeyChoices?.filter(o=>!o.disabled)??[];
        const defaults=available.filter(o=>o.owned).slice(0,FIRST_PACT_TEAM_SIZE).map(o=>o.key);
        setOrder(p.party.length?p.party:defaults);setPanel('party');
    }
    async function inspect(s:JourneySite,through=false){
        const current=latest.current?.progress.journey;if(!current||lock.current)return;
        setSite(s);setError('');
        if(s.kind==='door'){
            // Walking into a wall door, or tapping it, goes through. Interact beside one still asks.
            const here=journeyArea(current.position.area)!;
            if((through?walkingExitTile(here,s):openSill(here,s))&&siteAvailable(s,current)){
                await act('interact',{site:s.id});
            }else setPanel('talk');
            return;
        }
        if(s.kind==='party'){prepareParty(current);return;}
        if(s.kind==='refuge'){
            if(area?.kind==='rest')primeGameAudio(['refuge-bowl']);
            setPanel('rest');return;
        }
        if(s.kind==='battle'){
            const e=journeyEncounter(siteEncounter(s,current)??'');
            if(!e || !journeyMayFight(current,e) || (current.cleared.includes(e.id)&&!['road','spur','round'].includes(e.kind))){setPanel('talk');return;}
            if(s.scene&&!current.scenes.includes(s.scene)){
                await act('interact',{site:s.id});return;
            }
            setOrder(current.party);setPanel('formation');return;
        }
        if(s.kind==='person'&&s.scene&&!current.scenes.includes(s.scene)){
            await act('interact',{site:s.id});return;
        }
        if(s.kind==='tower'){setPanel('exit');return;}
        if(s.kind==='desk'){if(await act('interact',{site:s.id}))setPanel('desk');return;}
        setPanel('talk');
    }
    async function startBattle(){
        if(lock.current||!candidate||!site)return;
        lock.current=true;setBusy(true);setError('');
        try{
            const data=await request<{state:ShowdownStateView}>('/api/pet/showdown',{action:'first-pact',journey:true,playerName:character.name,
                site:site.id,encounterId:candidate.id,revision:latest.current?.progress.journey?.revision,petIds:order});
            if(!alive.current)return;
            playGameSfx('battle-transition');await openShowdown(data.state);if(alive.current)setPanel('world');
        }catch(e){
            if(alive.current){
                setError((e as Error).message);
                try{adopt(await post('state'));}catch{/* Retain the retry. */}
            }
        }
        finally{lock.current=false;if(alive.current)setBusy(false);}
    }
    async function leaveBattle(){
        if(battle&&!battle.journeyEncounterId){setBattle(null);setPanel(latest.current?.previousBattle&&!latest.current.progress.journey?'world':'desk');setRetry(n=>n+1);return;}
        const updated=await act('state');
        if(updated&&!updated.fight){setBattle(null);setPanel('world');}
    }
    async function concedeBattle(){
        if(!battle||conceding.current)return;
        conceding.current=true;
        setConcession({pending:true,error:null});
        try{
            const result=await forfeitFirstPactShowdown(character.name,battle.sessionId);
            if(!alive.current)return;
            if('error' in result)throw new Error(result.error);
            if(battle.journeyEncounterId && result.progress.journey && !result.progress.journey.fight && latest.current){
                adopt({...latest.current,...result,exhibition:result.exhibition===undefined?latest.current.exhibition:result.exhibition??undefined});
                setBattle(null);
                setPanel('world');
            }else{
                if(result.character && result._saveVersion)apply.current?.(result.character,result._saveVersion);
                await leaveBattle();
            }
        }catch(cause){
            if(alive.current)setConcession({pending:false,error:cause instanceof Error?cause.message:'The concession could not be recorded. Try again.'});
        }finally{
            conceding.current=false;
            if(alive.current)setConcession(current=>({...current,pending:false}));
        }
    }
    async function deskAction(action:string,extra:Record<string,unknown>={}){
        if(lock.current)return false;
        lock.current=true;setBusy(true);setError('');
        try{
            const r=await request<Reply>('/api/first-pact/state',{playerName:character.name,action,...extra});
            if(!alive.current)return false;
            if(action==='exhibition-order'){
                const run=r.exhibition, order=extra.petIds;
                if(!run || run.runId!==extra.runId || run.status!=='active' || !run.nextRoundId
                    || run.nextRoundId!==latest.current?.exhibition?.nextRoundId || !Array.isArray(order)
                    || run.team.length!==order.length || run.team.some((pet,index)=>pet.id!==order[index])){
                    throw new Error('The Exhibition changed. Check your rental order before starting the round.');
                }
            }
            if(!adopt({...r,journeyChoices:latest.current?.journeyChoices??[]}))
                throw new Error('Your journey changed. Check the current round before starting.');
            return true;
        }catch(e){
            if(alive.current){
                setError((e as Error).message);
                try{adopt(await post('state'));}catch{/* Retain the retry. */}
            }
            return false;
        }
        finally{lock.current=false;if(alive.current)setBusy(false);}
    }
    async function deskFight(id:string,team:string[],replayMode?:'hard'|'unbroken'|'chronicle',runId?:string){
        if(!alive.current||lock.current)return;
        lock.current=true;setBusy(true);setError('');
        try{
            const r=await request<{state:ShowdownStateView}>('/api/pet/showdown',{playerName:character.name,action:'first-pact',encounterId:id,
                ...(runId?{runId,rentalOrder:team}:{petIds:team}),
                ...(replayMode==='chronicle'?{replay:{unbroken:true,hard:latest.current?.progress.replays.run?.hard===true}}:
                    replayMode?{journey:true,replayMode,revision:latest.current?.progress.journey?.revision}:{})});
            if(alive.current){await openShowdown(r.state);if(alive.current)setPanel('world');}
        }catch(e){
            if(alive.current){
                setError((e as Error).message);
                try{adopt(await post('state'));}catch{/* Retain the retry. */}
            }
        }
        finally{lock.current=false;if(alive.current)setBusy(false);}
    }
    if(character.level<FIRST_PACT_MIN_LEVEL)return (
        <main className="journey-screen journey-admission">
            <section className="journey-sheet">
                <small>Celestial Tower</small>
                <h1>The Six Shrines</h1>
                <p>Opens at character level {FIRST_PACT_MIN_LEVEL}.</p>
                <button onClick={onExit}>Return to the Tower</button>
            </section>
        </main>
    );
    if(character.hospitalized&&props.onHospital)return <main className="journey-screen journey-admission journey-infirmary"><section className="journey-sheet">
        <h1>Hospital recovery</h1><p>The ward has your admission. The medic can tell you when you can leave.</p>
        <button onClick={props.onHospital}>Go to the hospital</button></section></main>;
    const loadingPlace=journeyBattlePlace(battle?.journeyEncounterId);
    const arena=battle&&<Suspense fallback={<div className="journey-arena-loading" role="status"
        style={loadingPlace?{backgroundImage:`linear-gradient(transparent 58%,#090d17),url("${loadingPlace.bg}")`}:undefined}>
        <strong>{battle.enemyTeamName}</strong><span>Opening the arena…</span></div>}><Showdown key={battle.sessionId} initialState={battle} resumed={openedBattle?.resumed}
        playerPets={(character.pets??[]).map(p=>battle.journeyEncounterId?{...p,id:'owned:'+p.id}:p)}
        sharedImages={sharedImages} submitTurn={(commands,round)=>submitShowdownTurn(character.name,battle.sessionId,commands,round)}
        onForfeit={()=>void concedeBattle()} forfeitStatus={concession}
        onFinished={()=>{}} onExit={()=>void leaveBattle()} onRematch={()=>void leaveBattle()} hideRematch exitLabel="Return to the road"
        resultNote={outcome=>{const e=journeyEncounter(battle.journeyEncounterId??'');return outcome==='win'?e?.win:e?.loss;}}/></Suspense>;
    if(arena||drill||sparRoom)return <main className="journey-screen journey-combat">
        {arena}
        {drill&&<Suspense fallback={<p role="status">Opening the field drill…</p>}><DrillArena key={drill.sessionId}
            sessionId={drill.sessionId} name={journeyDrill(drill.area)?.name??'Instructor'} character={character} sharedImages={sharedImages}
            settle={async()=>{const updated=await act('state');if(!updated||updated.drill)throw new Error('The drill result is still being recorded.');}}/></Suspense>}
        {sparRoom&&<Suspense fallback={<p role="status">Opening your paired arena…</p>}><LiveArena journeyRoom={sparRoom} journeyAreaName={area?.name} playerName={character.name} character={character} sharedImages={sharedImages}
            onExit={()=>{setRetry(n=>n+1);setPanel('world');}} onFullscreenChange={props.onFullscreenActiveChange}/></Suspense>}
        {error&&<p role="alert" className="journey-error">{error}</p>}
    </main>;
    if(!j||!area||!reply||reply.previousBattle||!events)return <main className="journey-screen journey-loading"><h1>The Six Shrines</h1><p role="status">{error||'Crossing into the past…'}</p>{error&&<button onClick={()=>{setError('');setRetry(n=>n+1);}}>Retry crossing</button>}<button onClick={onExit}>Return to the Tower</button></main>;
    if(j.veteran&&!j.veteranEntryChosen&&j.scene?.id==='wake'&&!battle)return <main className="journey-screen journey-admission">
        <section className="journey-sheet" aria-label="Court admission"><small>Celestial Tower</small><h1>The Six Shrines</h1>
            <p>The registrar kept your place in Tournament City. The ferry family’s road begins at the slipway house.</p>
            <div className="journey-options"><button disabled={busy} onClick={()=>void act('begin-road')}>Begin the six shrines</button>
                <button disabled={busy} onClick={()=>void act('visit-lobby')}>Tournament postgame</button></div>
            {error&&<p role="alert">{error}</p>}<button onClick={onExit}>Return to the Tower</button></section>
    </main>;
    const activeScene=replay??j.scene,ev=activeScene?events.get(activeScene.id):undefined;
    const seals=JOURNEY_ROADS.filter((_,i)=>journeyHasSeal(j,i)).length, district=JOURNEY_ROADS[Math.min(area.district,5)];
    const refuge=journeyArea(j.refuge.area);
    const returnLabel=refuge?'Return to saved refuge · '+refuge.name:'Return to saved refuge';
    const townWorker=area.kind==='town'&&site?.id==='worker'&&journeyHasSeal(j,area.district)?TOWN_WORKERS[district.id]:undefined;
    const referral=townWorker??wildlifeReferral(j,district.id,site??undefined);
    const witnessErrand=area.kind==='town'&&site?.id==='witness'?townErrandLead(j,area.district):undefined;
    const referralMarked=!!referral&&marked?.area.id===referral.destination&&marked.site?.id===referral.site;
    const choice=(key:string)=>options.find(o=>o.key===key),member=(key:string)=>j.members.find(p=>p.key===key);
    const companionOrigin=(key:string)=>{
        const home=fieldCompanionHome(key);
        return home?'Field companion · '+home:key.startsWith('loan:')?'Borrowed':'Owned';
    };
    const partyDraft=panel==='party'?resolveJourneyParty(order,options):null;
    const soloBout=panel==='formation'&&!!candidate?.habitat;
    const leadCount=panel==='formation' && candidate && journeyBattleFormat(candidate)==='1v1'?1:2;
    const projectedLevels=panel==='formation'&&candidate
        ? winningJourneyLevels(j,candidate,soloBout?order.slice(0,1):order) : [];
    const battleBackdrop=panel==='formation' && journeyBattlePlace(candidate?.id);
    const roadPractice=panel==='formation' && candidate?.kind==='road' && j.cleared.includes(candidate.id);
    const practiceLevel=roadPractice || panel==='rest' || panel==='party' || panel==='companions' ? Math.min(j.finalists?100:99,earnedJourneyLevel(j)) : 0;
    const needsPractice=(panel==='party'?order:j.party).some(key=>(member(key)?.level??1)<practiceLevel);
    const beaten=(road:typeof district)=>j.cleared.includes(road.id+'-handler');
    const practiceRoad=needsPractice && (beaten(district)?district:JOURNEY_ROADS.slice().reverse().find(beaten));
    function findPractice(){
        if(!practiceRoad)return;
        markPlace(practiceRoad.id+'-road','stop-2');
        setPanel('atlas');
    }
    const practiceHint=needsPractice&&<p>A practice win with a road handler you’ve beaten brings your lower-level companions up to journey level {practiceLevel}.</p>;
    const practiceLink=practiceRoad&&<button onClick={findPractice}>Find {practiceRoad.handlers[0].name} on {practiceRoad.road}</button>;
    const firstFinal=candidate?.id==='sitting-4'&&!j.finalists&&!j.closed;
    const formationNeedsRefuge=panel==='formation'&&order.some(key=>{
        const selected=choice(key);
        return !selected||!!selected.disabled;
    });
    function companionPortrait(option: JourneyChoice | undefined) {
        if (!option) return undefined;
        const owned = option.owned ? character.pets?.find(p => 'owned:' + p.id === option.key) : undefined;
        return owned ? petScenicPortraitImage(owned,sharedImages)
            : sharedImages['petcard:' + option.species] || PET_SCENIC_PORTRAITS[option.species] || option.image;
    }
    const close=()=>{setPanel('world');setError('');};
    const watchers=site?.kind==='animal'?j.party.map(choice).filter((o):o is JourneyChoice=>!!o&&!o.disabled):[];
    const host=candidate?.habitat?watchers.find(o=>o.key==='loan:habitat-'+candidate.habitat):undefined;
    const challengers=j.party.filter(key=>key!==host?.key);
    const familiar=watchers.find(o=>o.key!==host?.key&&o.key===j.habitatFriends?.[district.id]?.key)
        ?? watchers.find(o=>o.key!==host?.key&&o.key===j.wildlife?.[area.id]);
    const chooseSolo=(key:string)=>setOrder([key,...j.party.filter(id=>id!==key)]);
    async function commitAction(action:string, extra?:Record<string,unknown>) {
        const updated=await act(action,extra);
        if(!updated)return;
        close();
        if(action==='open-passage'&&site?.passage){
            const helper=updated.passages?.[site.passage];
            if(helper)setFieldReply(helper.name+(site.passage==='pear-gate'
                ? ' pulls the loop. You lift the latch and swing the gate open.':' holds the brake. You lower the tiles onto their blocks.'));
        }
        if(action==='interact'&&site?.kind==='note'&&j&&area){
            if(!hasAllJourneyNotes(j)&&hasAllJourneyNotes(updated)){
                setPanel('keepsake');
                playGameSfx('paper');
            }else{
                const road=JOURNEY_ROADS[area.district];
                const wave=site.id==='shutter'?'You wave across the ravine. Siv’s brother lifts the bowl to show he’s seen you. ':'';
                const found=JOURNEY_ROADS.filter(r=>updated.notes.includes(r.id)).length;
                setFieldReply(wave+road.fieldNote+' · '+found+' of '+JOURNEY_ROADS.length+' field notes in your journal.');
            }
        }
        if(action==='party'&&area?.id==='home-bank'&&!j?.party.length&&site?.after)setFieldReply('Mara · '+site.after);
        if(action==='interact'&&site?.kind==='refuge'&&area){
            if(area.kind==='rest')playGameSfx('refuge-bowl');
            const location=area.kind==='rest'?JOURNEY_ROADS[area.district].town:area.name;
            setFieldReply((site.after ? site.name+' · '+site.after+' ' : '')+'Rest point saved · '+location);
        }
        return updated;
    }
    const drillResult=j.drillResult, instructor=site&&offeredJourneyDrill(j,site);
    const repeatDrill=j.drillsWon?.includes(area.id);
    const drillRecap=drillResult&&!drill&&!battle&&panel==='world'&&!activeScene;
    function reorder(i:number,delta:number){
        const next=[...order];[next[i],next[i+delta]]=[next[i+delta],next[i]];setOrder(next);
    }
    async function advanceScene(previous=false,skip=false){
        if(!activeScene||!ev)return;
        if(replay){
            if(skip || (!previous&&replay.page===ev.vnPages!.length-1))setReplay(null);
            else setReplay({...replay,page:Math.max(0,replay.page+(previous?-1:1))});return;
        }
        const next=await act('page',{scene:activeScene.id,page:activeScene.page,previous,skip});
        if(next)playGameSfx(!next.scene&&activeScene.id.endsWith('-restored')?'chapter-seal':'paper');
        if(!next || next.scene)return;
        if(activeScene.id==='doorstep'&&!next.party.length){
            const bowls=journeyArea(next.position.area)?.sites.find(s=>s.id==='bowls');
            if(bowls && Math.abs(next.position.x-bowls.tile[0])+Math.abs(next.position.y-bowls.tile[1])<=1){setSite(bowls);prepareParty(next);}
        }else if(activeScene.id.endsWith('-challenge')&&site?.kind==='battle'){setOrder(next.party);setPanel('formation');}
        else if(activeScene.id==='tower-return'){setPanel('exit');}
    }
    const errandTown = district.id+'-town';
    const nextErrandStep = j.townErrands?.[errandTown] ?? 0;
    const errand = site?.kind === 'job' ? TOWN_ERRANDS[district.id]?.[nextErrandStep] : undefined;
    const canHelp = !!errand && !!site && siteAvailable(site,j) && !j.seenJobs.includes(errandTown) && site.errandStep === nextErrandStep;
    const keeperOpening = candidate?.id === 'floodbell-keeper'
        ? j.lastKeeperDefeat === candidate.id ? '“The water’s at the same step. Shall we try again?”' : '“My near one will brace. Watch the other one.”'
        : candidate && encounterGreeting(candidate,j);
    const revisitLine = site?.after ?? candidate?.win;
    const remembered=candidate?.kind==='keeper'&&keeperMemory(j,candidate.id);
    const habitat = HABITATS[district.id];
    const visitor=habitat?.visitingPartner;
    const practiceGreeting=visitor&&visitor.key===order[0]?visitor.greeting:habitat?.homePractice;
    const lastOpponent = result && journeyEncounter(result.encounter);
    const rematch=rematchDestination(j);
    const partnerDistrict = result?.won && !result.habitatRematch ? lastOpponent?.habitat : undefined;
    const newPartner=partnerDistrict?choice('loan:habitat-'+partnerDistrict):undefined;
    async function takeFieldPartner(restingKey?:string) {
        if(!newPartner||!result)return;
        const updated=await act('ack-result',{sessionId:result.sessionId,...(restingKey?{restingKey}:{addPartner:true})});
        const seat=updated?.party.indexOf(newPartner.key)??-1;
        if(seat<0)return;
        const place=seat<2?'Lead '+(seat+1):'Reserve '+(seat-1);
        const resting=restingKey?' '+(choice(restingKey)?.name??'Your companion')+' is resting at the bowls.':'';
        setFieldReply(newPartner.name+' joined you in '+place+'.'+resting);
    }
    const newFieldPartner = partnerDistrict && HABITATS[partnerDistrict];
    const fieldResident = newFieldPartner && journeyArea(newFieldPartner.area)?.sites.find(s=>s.id===newFieldPartner.resident);
    const homeVisit = habitat && area.id===habitat.area && site?.id===habitat.resident
        ? habitatHomecoming(j,district.id,options) : undefined;
    const roadRecord=site?.id==='field-note'?journeyRoadNote(j,district.id):undefined;
    const clearing=area.id===GROVE_AREA && site?.id==='visitor';
    const grovePet=clearing?j.groveVisitor:undefined;
    const recordedHere=roadRecord==='both'||roadRecord===(journeyHasSeal(j,area.district)?'after':'before');
    const message=site&&(site.kind==='battle'&&candidate?j.cleared.includes(candidate.id)?revisitLine:keeperOpening
        :clearing ? grovePet&&!grovePet.token ? 'The '+wildSpeciesName(grovePet.template)+' is resting in the moss until midnight UTC. Approaching uses one of your daily wild encounters, shared with the world. Bring a Beast Seal if you want to catch it.'
            : 'The visitor has gone. Another pet comes to this clearing at midnight UTC.'
        :site.kind==='animal'&&j.wildlife?.[area.id]?(area.kind==='road'?HABITATS[district.id].trail:HABITATS[district.id].sighting)
        :site.returnLine&&j.scenes.includes(site.returnLine[0])?site.returnLine[1]
        :area.id==='moth-orchard'&&site.id==='fruit'&&j.passages?.['pear-gate']?'The grower wipes flour off the latch. “Siv’s been through again. There were three cakes here when I left.”'
        :area.id==='tile-yard'&&site.id==='potter'&&j.passages?.['tile-hoist']?'“There goes my last load.” The tile maker shades his eyes. “First time in a week I can see the steps.”'
        :townWorker&&j.seenJobs.includes(area.id)?townWorker.finished
        :site.kind==='job'?j.seenJobs.includes(errandTown)?site.after:canHelp?site.text:errand?.directions
        :area.id==='lanternwood-town'&&site.id==='witness'&&j.sawKitchenWindow&&!journeyHasSeal(j,1)?'“He showed you the pear? He’s been saving that one since breakfast. Come with me to see Leth.”'
        :area.id==='siv-kitchen'&&site.id==='brother'&&j.sawKitchenWindow?'“I saw you at the cave window!” He taps the bowl twice. “Sounds different from this side, doesn’t it?”'
        :area.id==='siv-kitchen'&&site.id==='siv'&&j.wickMoment?sivKitchenGreeting(j.wickMoment)
        :site.kind==='window'&&site.scene?(recordedSignal?site.after:site.text)
        :journeyHasSeal(j,area.district)?site.after??site.text:site.text);
    const sparResult=panel==='world'&&!activeScene&&!sparRoom?j.sparResult:undefined;
    const showInvitation=!!invitation&&!sparRoom&&!activeScene&&!sparResult;
    const errorNotice=error&&<div className="journey-error" role="alert">{error}<button onClick={()=>setError('')}>Dismiss</button></div>;
    const worldNotice=panel==='world'&&!recap&&!drillRecap&&!sparResult&&!j.fight&&!showInvitation;
    const roadCue=fieldReply||bowlCue||poolCue||(withinEarshot?'Three knocks come from behind the boards.':
        atLunchBench?'Three knocks from the serving hatch, east of the bench.':'');
    if(panel==='seal-shop'&&area.id==='floodbell-town')return <main className="journey-screen journey-combat"><Suspense fallback={<p role="status">Opening the seal box…</p>}>
        <LowbankSealShop character={character} onBack={()=>setPanel('world')}
            onVersionedCharacter={(next,version)=>onVersionedCharacter?.(next,Number(version))??false}/></Suspense></main>;
    if(binding)return <main className="journey-screen journey-combat"><Suspense fallback={<p role="status">Preparing the encounter…</p>}><WildPetBinding character={character}
            sharedImages={sharedImages} pet={binding.pet} token={binding.token}
            onVersionedCharacter={(next,version)=>onVersionedCharacter?.(next,Number(version))??false}
            onResolved={()=>{setBinding(null);void act('state');}}/></Suspense></main>;
    return <main className="journey-screen">
        <header className="journey-header"><div><small>The Six Shrines</small><h1>{area.name}</h1></div>
            <nav aria-label="Journey"><button onClick={()=>setPanel('atlas')}><img src="/ui/icon-96/map.webp" alt=""/>Atlas</button>
            <button onClick={()=>setPanel('journal')}><img src="/ui/icon-96/scroll.webp" alt=""/>Journal</button>
            <button onClick={()=>setPanel('exit')}><img src="/ui/icon-96/gate.webp" alt=""/>Tower</button></nav></header>
        <JourneyMap journey={j} mark={localAtlasMark(j,marked)} onWild={slot=>{if(!lock.current&&!binding)void act('wild',{slot,area:area.id});}} locked={Boolean(binding||j.scene||replay||battle||drill||drillRecap||sparResult||sparRoom||invitation||panel!=='world'||recap||j.fight)}
            speaker={panel==='talk'||panel==='rest'||panel==='formation'?site??undefined:undefined}
            sharedImages={sharedImages} self={{name:character.name,avatarImage:character.avatarImage,playerModel:character.playerModel,starterWorldModel:readStarterWorldModel(character.starterWorldModel,character.avatarImage)}}
            peers={roster?.area===area.id?roster.travelers:[]}
            onWalk={tiles=>act('walk',{tiles})} onSite={(s,through)=>void inspect(s,through)} onPeer={p=>{setPeer(p.name);setInviteSent('');setPanel('traveler');}}/>
        {roadCue&&worldNotice&&!activeScene&&<p className="journey-field-reply" role="status">{roadCue}</p>}
        <div className="journey-status"><span>{seals} / 6 seals</span>{j.party.length&&!j.lobbyReturn
            ?<button type="button" className="journey-party-link" onClick={event=>{
                event.currentTarget.focus({preventScroll:true});setPanel('companions');
            }} aria-label="Your companions">
                <strong>Companions</strong><span>{j.party.map(key=>choice(key)?.name??j.finalistNames?.[key]??'Away').join(' · ')}</span><b aria-hidden="true">›</b></button>
            :<span>{j.lobbyReturn?'The registrar is at the north counter.':'Mara and Fen are at the slipway.'}</span>}</div>
        {worldNotice&&errorNotice}
        {sparResult&&<JourneySheet label="Spar result"><h2>{sparResult.outcome==='draw'?'Your spar ended in a draw':sparResult.outcome==='win'?'You won the spar':'You lost the spar'}</h2>
            <p>{sparResult.outcome==='loss'?`After your bout with ${sparResult.rival}, your party returned to ${area.name}.`:`Your bout with ${sparResult.rival} is over. Your party is ready to travel.`}</p>
            <button disabled={busy} onClick={()=>void act('ack-result',{sessionId:sparResult.room})}>Continue</button>{errorNotice}</JourneySheet>}
        {j.fight&&!battle&&<JourneySheet label="Battle in progress"><p>Your companions are in a battle.</p><button onClick={()=>setRetry(n=>n+1)}>Resume battle</button>{errorNotice}</JourneySheet>}
        {drillRecap&&!sparResult&&!showInvitation&&<JourneySheet label="Field drill result"><h2>{journeyDrill(drillResult.area)?.name}</h2>
            <p>{drillResult.outcome==='win'?journeyDrill(drillResult.area)?.win:drillResult.outcome==='loss'?journeyDrill(drillResult.area)?.loss:'The drill ended. Your refuge is ready.'}</p>
            {character.hospitalized&&props.onHospital?<button onClick={props.onHospital}>Go to the hospital</button>:
                <button disabled={busy} onClick={()=>void act('ack-result',{sessionId:drillResult.sessionId})}>Continue</button>}{errorNotice}</JourneySheet>}
        {recap&&!sparResult&&!drillRecap&&!drill&&!showInvitation&&<JourneySheet label="Battle result">
            {newPartner?<header className="journey-wildlife-heading journey-recruit-heading">
                <img src={companionPortrait(newPartner)} width="88" height="88" alt=""/>
                <div><small>New field partner</small><h2>{newPartner.name}</h2>
                    <span>{newPartner.battleStyle} · Journey Lv {member(newPartner.key)?.level??1}</span></div>
            </header>:<><small>{result.won?'Victory':lastOpponent?.habitat?'Bout finished':j.lobbyReturn?'Tournament lobby':'Back at the refuge'}</small><h2>{lastOpponent?.name}</h2></>}
            <p>{result.won ? result.habitatRematch?'The practice bout is over. Both companions take a breather.':lastOpponent?.win : lastOpponent?.loss}</p>
            {rematch?.site.id==='rail'&&<p>Your next sitting starts with {JOURNEY_ROUNDS[0].name} at the rail. You keep all six seals.</p>}
            {partnerDistrict&&<JourneyPartnerOffer key={result.sessionId} district={partnerDistrict} journey={j} choices={options} marked={marked} markPlace={markPlace}
                busy={busy} takeAlong={waitingFieldRecruit(j)?takeFieldPartner:undefined}/>}
            {fieldResident&&<p>Stop by the {fieldResident.name.toLowerCase()} with your companion before you leave.</p>}
            {(result.keeperMemory||result.levels.length>0&&result.encounter==='lanternwood-keeper')&&<p>{keeperMemory(j,result.encounter)?.line}</p>}
            {!result.won && result.encounter === 'floodbell-keeper' && j.lastKeeperDefeat === result.encounter && area.id === 'home' &&
                <p><strong>Mara</strong> “I put your bowls out to dry.”</p>}
            {!result.won&&area.kind==='rest'&&j.refuge.area===area.id&&<p><strong>{district.healer.name}</strong> “{district.healer.returning}”</p>}
            <JourneyBattleGrowth levels={result.levels} choices={options} portrait={companionPortrait}/>
            {result.encounter==='floodbell-handler' && result.levels.some(row=>row.upcoming) && <p>Spend Growth Points at a healer house.</p>}
            <button disabled={busy} onClick={()=>void act('ack-result',{sessionId:result.sessionId})}>
                {partnerDistrict&&!j.party.includes('loan:habitat-'+partnerDistrict)?'Meet at the bowls later':'Continue'}</button>
            {rematch && <button disabled={busy} onClick={async()=>{
                if(await act('ack-result',{sessionId:result.sessionId}))markPlace(rematch.area.id,rematch.site.id);
            }}>Mark {rematch.site.name} {rematch.area.kind==='road'?'on':'at'} {rematch.area.name}</button>}{errorNotice}</JourneySheet>}
        {panel!=='world'&&!activeScene&&!showInvitation&&!j.fight && <JourneySheet key={panel==='keepsake'?'foldout':'sheet'} kind={panel} label={panel==='keepsake'?'Illustrated route page':titleCase(panel)} onDismiss={close}>
            <button className="journey-back" onClick={close}>Back to the road</button>
            {panel==='traveler'&&<><h2>{peer}</h2>{area.kind==='road'&&roster?.travelers.some(p=>p.name===peer&&!p.busy)?
                <><button disabled={busy||!!inviteSent} onClick={async()=>{if(await act('invite',{target:peer}))setInviteSent('Invitation sent');}}>{inviteSent||'Challenge companions'}</button>
                {props.onWorldOpponent&&<button disabled={busy} onClick={()=>void props.onWorldOpponent?.(peer)}>Challenge to shinobi combat</button>}</>
                :<p>This traveler is unavailable for a challenge here.</p>}</>}
            {panel==='atlas'&&<JourneyAtlas journey={j} marked={marked} mark={markPlace}/>}
            {panel==='companions'&&<JourneyCompanions journey={j} choices={options} portrait={companionPortrait} load={loadCompanions}
                busy={busy} swap={async(first,second)=>!!await act('swap',{first,second})}>{practiceHint}{practiceLink}</JourneyCompanions>}
            {panel==='keepsake'&&hasAllJourneyNotes(j)&&<><JourneyFieldKeepsake journey={j}/><button onClick={()=>setPanel('journal')}>Return to journal</button></>}
            {panel==='journal'&&<><h2>Journey journal</h2><JourneyRouteBook journey={j} marked={marked} markPlace={markPlace} choices={options} unfoldNotes={()=>setPanel('keepsake')}/>
                {!!reply.progress.mainQuest.pactCompanionNames?.length&&<><h3>Companions named in the Court record</h3><p>{reply.progress.mainQuest.pactCompanionNames.join(' · ')}</p></>}
                {j.finalists&&<><h3>Tournament finalists</h3><ul>{j.finalists.map(key=>{
                    const owned=character.pets?.find(p=>'owned:'+p.id===key);
                    return <li key={key}>{owned?.nickname||owned?.name||j.finalistNames?.[key]||choice(key)?.name||key}{owned?' · Real-world Lv '+owned.level:' · '+companionOrigin(key)}</li>;
                })}</ul></>}
                {!!j.drillsWon?.length&&<><h3>Completed field drills</h3>{j.drillsWon.map(id=>{
                    const drill=journeyDrill(id);
                    return drill&&<button key={id} onClick={()=>{markPlace(id,drill.host);setPanel('atlas');}}>
                        Find {drill.name} · {journeyArea(id)?.name}</button>;
                })}</>}
                {roster?.area===area.id&&roster.travelers.length>0&&<><h3>Travelers here</h3>{roster.travelers.map(traveler=><button key={traveler.name}
                    onClick={()=>{setPeer(traveler.name);setInviteSent('');setPanel('traveler');}}>{traveler.name}{traveler.busy?' · Busy':''}</button>)}</>}
                {!j.lobbyReturn&&<button onClick={()=>void commitAction('refuge')}>{returnLabel}</button>}
                <h3>Conversations</h3>{j.scenes.map(id=><button key={id} onClick={()=>setReplay({id,page:0})}>{events.get(id)?.name??id}</button>)}</>}
            {panel==='exit'&&<><h2>{j.closed?'Back at the Tower':'The Celestial Tower'}</h2>
                {j.closed&&j.finalists&&<JourneyTrainingRecord journey={j} grant={character.firstPactJourneyTraining} choices={options}/>}
                {j.finalists&&!j.closed&&(area.id==='home'&&site?.kind==='tower'?<button onClick={async()=>{if(await act('interact',{site:'tower'}))close();}}>Close the crossing</button>:<p>The return threshold is inside the slipway house.</p>)}
                {j.veteran&&!j.lobbyReturn&&<button onClick={async()=>{if(await act('visit-lobby'))close();}}>Tournament postgame</button>}
                {j.lobbyReturn&&<button onClick={async()=>{if(await act('resume-road'))close();}}>Return to your journey</button>}
                <button onClick={onExit}>Leave the journey</button></>}
            {panel==='desk'&&(j.closed||j.veteran||reply.progress.mainStep==='complete'?<JourneyDesk progress={reply.progress} character={character} choices={options} exhibition={reply.exhibition}
                busy={busy} manage={deskAction} fight={deskFight}/>:<><h2>Tournament registrar</h2><p>{j.finalists
                    ? '“I’ve recorded the result. Go on home. Your family’s waiting at the slipway.”'
                    : seals===6 && JOURNEY_ROUNDS[j.round]
                        ? '“You’re up against '+JOURNEY_ROUNDS[j.round].name+'. See the rail west of here? That’s where you meet.”'
                        : '“You need all six seals to take a place at the rail.”'}</p></>)}
            {panel==='talk'&&site&&<><small>{area.name}</small><h2>{site.name}</h2><p>{!siteAvailable(site,j)?(area.id==='floodbell-town'&&site.seal===0?'The boat is still uphill. Fen waits for Eda to let a tide pass.':siteLockText(site,j)):message??(site.kind==='door'?'The road continues here.':district.landmark)}</p>
                {site.kind==='battle'&&candidate&&siteAvailable(site,j)&&!j.cleared.includes(candidate.id)&&journeyFightLockReason(j,candidate)&&
                    <p className="journey-lock-reason" role="note">{journeyFightLockReason(j,candidate)}</p>}
                {grovePet&&!grovePet.token&&<button disabled={busy} onClick={()=>void commitAction('wild',{area:GROVE_AREA,slot:0})}>Approach {wildSpeciesName(grovePet.template)}</button>}
                {remembered&&<details className="journey-directions"><summary>Remember our first match?</summary><p>{remembered.reply??remembered.line}</p></details>}
                {witnessErrand&&<details className="journey-directions">
                    <summary>{witnessErrand.step===0?'Can I give you a hand?':'Where do I go next?'}</summary>
                    <JourneyErrandLead lead={witnessErrand} marked={marked} markPlace={markPlace}/>
                </details>}
                {homeVisit && <JourneyHabitatVisit key={area.id} district={district.id} greeting={homeVisit}
                    traveling={j.party.includes('loan:habitat-'+district.id)}/>}
                {area.id==='home-bank' && site.id==='fen' && hasCompleteWildlifeJournal(j) && <FenWildlifeJournal journey={j} choices={options}/>}
                {referral&&<details className="journey-directions"><summary>{referral.question}</summary>
                    <p>{referral.directions}</p><button type="button" aria-pressed={referralMarked}
                        onClick={()=>{
                            if(referralMarked)markPlace();
                            else if(townWorker)markPlace(referral.destination,referral.site);
                            else markPlace(referral.destination,'wildlife');
                        }}>
                        {referralMarked?'Remove destination mark':referral.mark}
                    </button></details>}
                {site.workSide&&site.passage&&site.seal!==undefined&&journeyHasSeal(j,site.seal)&&!j.passages?.[site.passage]&&
                    <fieldset className="journey-options"><legend>{site.passage==='pear-gate'?'Who will pull the loop while you lift the latch?':'Who will hold the brake while you lower the tiles?'}</legend>
                        {j.party.map(key=><button key={key} disabled={busy||!choice(key)||!!choice(key)?.disabled}
                            onClick={()=>void commitAction('open-passage',{site:site.id,helper:key})}>{choice(key)?.name??'Unavailable companion'}</button>)}
                    </fieldset>}
                {site.kind==='animal' && (j.wildlife?.[area.id]
                    ? <small role="status">Recorded in your wildlife journal</small>
                    : <>{watchers.length?<button disabled={busy} onClick={()=>void act('interact',{site:site.id,companion:watchers[0].key})}>Watch with {watchers[0].name}</button>
                        :<p>Bring a ready companion from the bowls.</p>}
                        {watchers.length>1&&<details className="journey-directions"><summary>Bring another companion</summary>
                            {watchers.slice(1).map(o=><button key={o.key} disabled={busy} onClick={()=>void act('interact',{site:site.id,companion:o.key})}>Watch with {o.name}</button>)}
                        </details>}</>)}
                {site.kind==='animal'&&candidate?.habitat&&journeyMayFight(j,candidate)&&<>
                    {!j.cleared.includes(candidate.id)&&<p>Win the bout to recruit the {habitat.partner}. It can travel with you right away or wait at a healer house.</p>}
                    <button disabled={busy||!challengers.length} onClick={()=>{chooseSolo(familiar?.key??challengers[0]);setPanel('formation');}}>{host?'Practice with '+host.name:j.cleared.includes(candidate.id)?'Spar again':'Try a friendly bout'}</button></>}
                {area.id==='floodbell-town'&&site.id==='worker'&&<>
                    <p>“Going up Lamp Walk? I sell Beast Seals. Want a look?”</p>
                    <button onClick={()=>setPanel('seal-shop')}>Browse Beast Seals</button></>}
                {canHelp && <button disabled={busy} onClick={()=>void act('interact',{site:site.id})}>{errand.action}</button>}
                {recordedHere
                    ? <small role="status">Recorded in your field journal</small>
                    : ['door','note','window'].includes(site.kind)&&siteAvailable(site,j)&&<button disabled={busy}
                        onClick={()=>recordedSignal?setReplay({id:recordedSignal,page:0}):void commitAction('interact',{site:site.id})}>
                        {recordedSignal?'Read this entry again':site.scene||site.kind==='door'?site.name:site.id==='shutter'?'Wave across the ravine':site.kind==='note'?(roadRecord?'Add a return entry':'Record field note'):'Look outside'}</button>}</>}
            {(panel==='talk'||panel==='desk')&&site&&instructor&&<>
                {site.style!=='practice-post'&&<p>{repeatDrill?instructor.again:instructor.offer}</p>}<p>You fight with your shinobi loadout. A defeat sends you to the hospital.</p>
                <button disabled={busy} onClick={()=>void commitAction('drill',{site:site.id})}>{repeatDrill?'Repeat field drill':'Begin field drill'}</button></>}
            {panel==='rest'&&site&&<><h2>{site.name}</h2><p>{(j.refuge.area===area.id&&(area.kind==='rest'?district.healer.returning:site.after))||site.text||'You can rest here.'}</p>
                <button onClick={()=>void commitAction('interact',{site:site.id})}>Rest here</button>
                {practiceLink}
                <button onClick={()=>prepareParty(j)}>Change party</button><button disabled={!j.party.length} onClick={()=>setPanel('growth')}>Spend Growth Points</button></>}
            {panel==='growth'&&atRefuge&&<JourneyTrainingBench journey={j} choices={options} busy={busy}
                save={async(key,allocation)=>Boolean(await act('growth',{site:site?.id,key,allocation}))}/>}
            {site&&(panel==='rest'||panel==='talk'&&['person','animal','door','note','drill','window','sign'].includes(site.kind))&&
                <button type="button" aria-pressed={siteMarked}
                    onClick={()=>siteMarked?markPlace():markPlace(area.id,site.id)}>
                    {siteMarked?'Remove atlas mark':'Mark in atlas'}
                </button>}
            {battleBackdrop && <link rel="preload" as="image" href={battleBackdrop.bg} />}
            {(panel==='party'||panel==='formation')&&<><small>{panel==='party'?'At the bowls':soloBout?'Opponent Lv '+(host?(member(host.key)?.level??1):candidate.level):'Before the fight'}</small><h2>{panel==='party'?'Choose your companions':candidate?.name}</h2>
                <p className={soloBout&&host?'journey-wildlife-heading':undefined}>{soloBout&&host&&<img src={companionPortrait(host)} width="60" height="60" alt=""/>}{panel==='party'?'Bring up to four companions. The first pet leads in singles and the first two lead in doubles. The others wait in reserve. You can leave with one.':roadPractice
                    ? district.handlers[0][journeyHasSeal(j,area.district)?'restoredPractice':'practice']
                    : soloBout&&host?practiceGreeting:soloBout&&familiar&&order[0]===familiar.key?habitat.recognition.replace('{companion}',()=>familiar.name):keeperOpening}</p>
                {roadPractice&&<p>{needsPractice?'These companions can catch up to journey level '+practiceLevel+' on a win.':'Your companions are caught up. You can still try another formation.'}</p>}
                {panel==='party'&&<div className="journey-party-confirm"><span>{order.length} of {FIRST_PACT_TEAM_SIZE} selected</span>
                    <button disabled={busy||typeof partyDraft==='string'} onClick={()=>void commitAction('party',{site:site?.id,party:order})}>Confirm companions</button>
                </div>}
                {panel==='party'&&practiceHint}
                {panel==='formation'&&!soloBout&&<p>{leadCount===1?'Singles · One pet fights at a time. Switch with a reserve between attacks.':'Doubles · Two opposing leads and two reserves.'} {leadCount===2&&order.length===1?'Your companion will face both leads alone.':''}</p>}
                {panel==='formation'&&candidate?.kind==='round'&&j.cleared.includes(candidate.id)&&<p>You’ve won this round before. Win again to advance.</p>}
                {panel === 'formation' && candidate && ['floodbell-handler','floodbell-keeper'].includes(candidate.id) &&
                    <section className="journey-keeper-opening" aria-label={candidate.name+'’s opening pair'}>
                        <h3>{candidate.name}’s opening pair</h3>
                        <dl>
                            <div><dt>Near · {titleCase(candidate.roles[0])}</dt><dd>Braces on the first order.</dd></div>
                            <div><dt>Far · {titleCase(candidate.roles[1])}</dt><dd aria-live="polite">Watches {choice(order[0])?.name ?? 'your first lead'}.</dd></div>
                        </dl>
                    </section>}
                {panel==='party'&&area.id===district.id+'-rest'&&<JourneyPartnerAtBowls district={district.id}
                    journey={j} choices={options} order={order} setOrder={setOrder} busy={busy}/>}
                {panel==='party'&&<details className="journey-roster-picker"><summary>Change companions</summary>
                    <p>Select the companions you want to bring. Select one again to leave it at the bowls.</p>
                    {!options.some(o=>!o.disabled)&&<p>Carry an available pet to get started. You can return to the Tower from the slipway house.</p>}
                    {options.some(o=>o.rarity==='standard')&&<p>Standard companions start with {JOURNEY_STANDARD_BASE_BONUS_PERCENT}% more base HP, attack, defense and speed.</p>}
                    <div className="journey-options" role="group" aria-label="Available companions">{options.map(o=>{
                    const selected=order.includes(o.key);
                    const ownership=o.realLevel===undefined?'Owned':'Owned · Real-world Lv '+o.realLevel;
                    return <button key={o.key} disabled={!selected&&(!!o.disabled||order.length>=FIRST_PACT_TEAM_SIZE)} aria-pressed={selected}
                        onClick={()=>setOrder(selected?order.filter(k=>k!==o.key):[...order,o.key])}>
                        <strong>{o.name}</strong><small>{o.disabled??(o.owned?ownership:companionOrigin(o.key))}</small>
                        {!o.disabled&&<small>{o.battleStyle && o.battleStyle+' · '}Journey Lv {member(o.key)?.level??1}</small>}
                    </button>;
                })}</div></details>}
                {soloBout ? <fieldset><legend>{host?'Choose a sparring partner':'Choose one companion'}</legend>
                    <div className="journey-companion-picker">{challengers.map(key=>{
                        const pet=choice(key),portrait=companionPortrait(pet);
                        return <button key={key} disabled={busy||!pet||!!pet.disabled} aria-pressed={order[0]===key} onClick={()=>chooseSolo(key)}>
                            {portrait&&<img src={portrait} alt="" width="42" height="42"/>}
                            <span><strong>{pet?.name??'Unavailable companion'}</strong><br/><small>{pet?.battleStyle}<br/>Lv {member(key)?.level??1}</small></span>
                        </button>;
                    })}</div>
                    {projectedLevels[0]&&<small role="status">{choice(projectedLevels[0].key)?.name} on a win · Lv {projectedLevels[0].to}</small>}
                </fieldset> : <ol className="journey-team" aria-label="Your formation">{order.map((key,i)=>{const o=choice(key),portrait=companionPortrait(o),gain=projectedLevels.find(row=>row.key===key);return <li key={key}>{portrait&&<img src={portrait} alt=""/>}<div><strong>{o?.name??'Unavailable companion'}</strong><small>{i<leadCount?'Lead '+(i+1):'Reserve '+(i-leadCount+1)} · Journey Lv {member(key)?.level??1} · {o?companionOrigin(key):'Unavailable'}</small>
                {o?.battleStyle&&<small>{o.battleStyle}</small>}
                {gain&&<small>On a win · Lv {gain.to}</small>}
                {panel==='party'&&o?.owned&&o.realLevel!==undefined&&<small>Real-world Lv {o.realLevel}</small>}
                {panel==='party'&&o?.disabled&&<small>{o.disabled}</small>}
                {firstFinal&&o&&<small>{!o.owned?'Journey only':o.training?<JourneyTrainingLevels training={o.training}/>:o.realLevel!==undefined?'Real-world Lv '+o.realLevel:'Owned companion'}</small>}</div>
                {panel==='party'&&(!o||o.disabled)?<button aria-label={'Remove '+(o?.name??'unavailable companion')} onClick={()=>setOrder(order.filter(k=>k!==key))}>Remove</button>:
                    <><button aria-label={'Move '+o?.name+' earlier'} disabled={!i} onClick={()=>reorder(i,-1)}>↑</button><button aria-label={'Move '+o?.name+' later'} disabled={i===order.length-1} onClick={()=>reorder(i,1)}>↓</button></>}</li>;})}</ol>}
                {((panel==='party'&&!j.closed&&!j.finalists)||firstFinal)&&<p>First completion trains the owned pets in your winning party by up to ten real-world levels.</p>}
                {typeof partyDraft==='string'&&<p role="status">{options.some(o=>!o.disabled)?partyDraft:'Carry an available pet, then return to the bowls.'}</p>}
                {formationNeedsRefuge&&<p role="status">A companion is unavailable. Return to your refuge to change party.</p>}
                {panel==='formation'&&<button disabled={busy||!validJourneyPartySize(order.length)||formationNeedsRefuge} onClick={()=>void startBattle()}>{soloBout?'Begin bout':roadPractice?'Begin practice':'Begin battle'}</button>}
                {panel==='party'&&practiceRoad&&typeof partyDraft!=='string'&&<button disabled={busy} onClick={async()=>{
                    if(await commitAction('party',{site:site?.id,party:order}))findPractice();
                }}>Confirm and find {practiceRoad.handlers[0].name}</button>}
                {(formationNeedsRefuge||(panel==='formation'&&(site?.forced||site?.watch)&&candidate&&!j.cleared.includes(candidate.id)))&&
                    <button disabled={busy} onClick={()=>void commitAction('refuge')}>{returnLabel}</button>}</>}
            {errorNotice}
        </JourneySheet>}
        {activeScene&&ev&&<TriggeredVisualNovel finishOnLastLine key={ev.id} event={ev} character={character} sharedImages={sharedImages} pageIndex={activeScene.page} lineIndex={line}
            setPageIndex={n=>{const v=typeof n==='function'?n(activeScene.page):n;if(v!==activeScene.page)void advanceScene(v<activeScene.page);}} setLineIndex={setLine}
            onCancel={()=>void advanceScene(false,true)} onComplete={()=>void advanceScene(false,true)} onBattle={()=>{}}/>}
        {activeScene&&!ev&&<JourneySheet label="Conversation unavailable"><h2>This conversation is no longer in the story book</h2>
            <p>It may have been rewritten since you last played. Skip it to carry on with your journey.</p>
            <button disabled={busy} onClick={()=>{if(replay){setReplay(null);return;}
                void act('page',{scene:activeScene.id,page:activeScene.page,previous:false,skip:true});}}>Skip conversation</button>
            {errorNotice}</JourneySheet>}
        {showInvitation&&invitation&&<JourneySheet label="Companion challenge"><h2>{invitation.from} challenges your party</h2>
            <p>An unrated companion match. A defeat returns you to your refuge.</p>{[true,false].map(accept=><button disabled={busy} key={String(accept)} onClick={async()=>{
                if(await act('answer',{from:invitation.from,expires:invitation.expires,accept}))setPanel('world');
            }}>{accept?'Accept challenge':'Decline'}</button>)}{errorNotice}</JourneySheet>}
    </main>;
}
